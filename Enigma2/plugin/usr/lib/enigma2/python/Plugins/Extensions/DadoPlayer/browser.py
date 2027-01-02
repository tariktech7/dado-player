# -*- coding: utf-8 -*-
"""The library: profiles, pages, settings and what the remote control does on them."""
from __future__ import division, unicode_literals

import glob
import os
import random
import time
import uuid
from itertools import islice

from enigma import eServiceReference, iPlayableService
from Components.ActionMap import ActionMap
from Components.ServiceEventTracker import ServiceEventTracker
try:
    from Screens.VirtualKeyBoard import VirtualKeyboard
except ImportError:
    from Screens.VirtualKeyBoard import VirtualKeyBoard as VirtualKeyboard

from . import install_update, sport as sport_mod, updater
from .artwork import ImageFiles
from .canvas_ui import VideoHole, native
from .catalog_ui import AREAS, END_MARGIN, Catalogue, epg_summary, resume_episode, search_text, seasons
from .cinema import TABS, cinema_rows, featured_item, row as cinema_row
from .client import IptvClient, normalize_host_url, normalize_http_url, parse_access_file, sized_art
from .compat import to_text
from .models import KIND_EPISODE, KIND_LIVE, KIND_SERIES, KIND_VOD, PLAYER_AUTO, PLAYER_EXTEPLAYER3, PLAYER_GSTPLAYER
from .models import PLAYER_GSTREAMER, PROFILE_M3U, PROFILE_XTREAM, ProviderError, custom_profile_name, item_key, make_profile
from .multiview import Multiview
from .pages import compose
from .presentation import AUDIO_LANGUAGES, LANGUAGES, NAV, play_time
from .stage import Stage

PLAYERS = ((PLAYER_GSTREAMER, "GStreamer (4097)"), (PLAYER_GSTPLAYER, "GstPlayer (5001)"),
           (PLAYER_EXTEPLAYER3, "exteplayer3 (5002)"))
TITLES = {key: (de, en) for key, de, en in NAV}
RESUME_FROM = 60  # Seconds a title must have run before it asks where to go on.
EPG_FRESH = 1800
EPG_PARALLEL = 3
SPORT_FRESH = 1800
SPORT_PARALLEL = 2
SPORT_STEP = 60
SPORT_EPG_LIMIT = 40
SPORT_CARDS = 30
SPORT_REDRAW_INTERVAL = 2.0
SEARCH_LIMIT = 120
PICTURES = 342, 780, 1280  # Widths in which TMDB delivers.


class Browser(Stage):
    QUEUES = ("jobs", "refresh_jobs", "detail_jobs", "epg_jobs", "sport_jobs", "art_jobs", "update_jobs")

    def __init__(self, session, store, fhd, services, player, access_files):
        store.load()
        Stage.__init__(self, session, store, fhd, ImageFiles(os.path.join(os.path.dirname(store.path), "dado_player_art")))
        self["video"] = VideoHole(self.factor)
        self.services = services
        self.player_screen = player
        self.access_files = access_files
        self.profile = self.client = None
        self.catalogue = Catalogue()
        self.connecting = None
        self.page = "profiles"
        self.section = None
        self.from_home = False
        self.opened = None
        self.trail = []
        self.origin = None
        self.message, self.failed = "", False
        self.form, self.form_from = {}, "profiles"
        self.draft = None
        self.cache_cleared = False
        self.refresh_state = "idle"
        self.reset_views()
        self.preview, self.preview_error = None, ""
        self.fallbacks = []  # Players that may still try the preview.
        self.latest_live = self.previous_live = None
        self.box_service = None
        self.epg, self.epg_active, self.epg_wanted = {}, set(), []
        self.infos, self.info_active, self.info_wanted = {}, set(), None
        self.sport_tab = "football"
        self.sport_event_id = ""
        self.sport_return = None
        self.sport_show_all = False
        self.sport_state = "idle"
        self.sport_guide = {}
        self.sport_order = []
        self.sport_named = []
        self.sport_active = set()
        self.sport_cursor = 0
        self.sport_limit = SPORT_STEP
        self.sport_failed = 0
        self.sport_failed_at = {}
        self.sport_at = 0
        self.sport_version = 0
        self.sport_index_rev = -1
        self.sport_index_busy = False
        self.sport_events_busy = False
        self.sport_events_pending = False
        self.sport_ready_events = []
        self.sport_ready_meta = {"channels": 0, "searched": 0, "filled": 0, "named": 0, "at": 0, "until": 0}
        self.sport_ready_rev = -1
        self.sport_last_rebuild = 0.0
        self.sport_rebuild_waiting = False
        self.sport_events_cache = None
        self.sport_meta = dict(self.sport_ready_meta)
        self.clock_text = ""
        self.update_offer = self.update_download = self.update_install = None
        self.update_note = ""
        self.update_restart_prompted = self.update_start_checked = False
        self.epg_timer = self._timer(self._fetch_epg)
        self.sport_timer = self._timer(self._fetch_sport)
        self.sport_rebuild_timer = self._timer(self._on_sport_rebuild_timer)
        self.info_timer = self._timer(self._fetch_info)
        self.rest_timer = self._timer(self._rest)
        self.icon_timer = self._timer(self._refresh_idle)
        self.clock_timer = self._timer(self._tick)
        self.ring_timer = self._timer(self._turn_ring)
        self.ring = 0  # Step of the logo on the loading page.
        actions = {
            "ok": self.activate, "cancel": self.back, "close": self.back, "menu": lambda: self.shortcut("settings"),
            "left": lambda: self.move(-1, 0), "right": lambda: self.move(1, 0),
            "up": lambda: self.move(0, -1), "down": lambda: self.move(0, 1),
            "red": self.red, "green": self.green, "yellow": self.yellow, "blue": self.blue,
            "chplus": lambda: self.channel_key(1), "chminus": lambda: self.channel_key(-1),
            "info": self.info_key, "showEPGList": self.info_key}
        actions.update((digit, lambda digit=digit: self.digit(digit)) for digit in "0123456789")
        self["actions"] = ActionMap(["OkCancelActions", "DirectionActions", "ColorActions", "MenuActions",
                                     "ChannelSelectEPGActions", "InfoActions", "NumberActions"],
                                    self.key_map(actions), -2)
        self.events = ServiceEventTracker(screen=self, eventmap={
            iPlayableService.evTuneFailed: self._preview_failed, iPlayableService.evUser + 12: self._preview_failed})
        self.onFirstExecBegin.append(self._start)
        self.onShown.append(self._on_shown)
        self.onClose.append(self._close)

    def reset_views(self):
        """Forget what the pages looked like, for example after another sign-in."""
        self.memories = {}
        self.cursors = {}
        self.places = {}
        self.returns = {}
        self.rested = None
        self.revision = getattr(self, "revision", 0) + 1
        self.cached = {}
        self.cached_for = None

    # Life of the screen

    def _start(self):
        nav = self.session.nav
        self.box_service = nav.getCurrentlyPlayingServiceReference()
        # The library is silent on every device, and the box has the decoder free for the preview.
        nav.stopService()
        self.clock_timer.start(5000, False)
        profile = self.store.startup_profile()
        if profile:
            self.connect(profile, automatic=True)
        else:
            self.render()

    def _on_shown(self):
        if not self.execing:
            return
        self.render()
        self._prompt_update_restart()
        if not self.update_start_checked:
            self.update_start_checked = True
            if install_update.opkg_path() and updater.auto_due(self.settings, time.time()):
                self._check_update(automatic=True)

    def _close(self):
        self._cancel_download()
        self._stop_sport()
        if self.update_install:
            self.update_install.notify = None
        if self.connecting:
            self.connecting.cancel()
        nav = self.session.nav
        if self.box_service:
            nav.playService(self.box_service)
        else:
            nav.stopService()

    def _tick(self):
        if not self.execing:
            return
        if self.page == "sport" and not self.opened and self.profile:
            if self.sport_index_rev != self.revision:
                self._schedule_sport_index()
            elif self.sport_state == "ready" and self._sport_has_stale():
                self._fetch_sport()
        if self.clock() != self.clock_text:
            self.render()

    def invalidate(self):
        """Something in the lists changed."""
        self.revision += 1

    def memo(self, key, make):
        """Keep a list until the store, the catalogue or the language changes."""
        state = self.revision, self.settings["language"], self.layout
        if state != self.cached_for:
            self.cached_for = state
            self.cached = {}
        if key not in self.cached:
            self.cached[key] = make()
        return self.cached[key]

    def compose(self):
        self.epg_wanted, self.info_wanted = [], None
        self.clock_text = self.clock()
        return compose(self)

    def _show(self, scene):
        Stage._show(self, scene)
        self["video"].place(scene.video)
        if self.epg_wanted:
            self.epg_timer.start(250, True)
        if self.page == "sport" and not self.opened and self.profile and (
            self.sport_state == "idle"
            or self.sport_index_rev != self.revision
            or (self.sport_state == "ready" and self._sport_has_stale())
        ):
            self.sport_timer.start(50, True)
        if self.info_wanted:
            self.info_timer.start(250, True)
        if self._resting() is not None:
            self.rest_timer.start(200, True)

    # Where the focus is

    @property
    def place(self):
        if self.opened:
            return "title/" + item_key(self.opened["item"])
        if self.page == "sport" and self.sport_event_id:
            return "sport/" + self.sport_event_id
        return self.page + ("/open" if self.memory(self.page)["open"] else "")

    def memory(self, page):
        return self.memories.setdefault(page, {"category": "all", "query": "", "alphabetic": False, "open": False,
                                               "kind": KIND_LIVE})

    def cursor(self, zone, start=0):
        return self.cursors.setdefault((self.place, zone), [start, 0])

    @property
    def query(self):
        return self.memory(self.page)["query"]

    def nav_index(self):
        if self.layout == "cinema":
            page = "favorites" if self.page == "history" else self.page
            return next(index for index, tab in enumerate(TABS) if tab[0] == page)
        return next((index for index, entry in enumerate(self.navigation()) if entry[0] == self.page), 0)

    def navigation(self):
        return [entry for entry in NAV if entry[0] != "history" or self.settings["watch_history"]] + [
            ("refresh", "Liste aktualisieren", "Refresh library")]

    def enter(self, target, dx=0, dy=0):
        scene = self.scene
        if target == "~header" and self.layout == "cinema":
            target = "nav"
        if target == "nav":
            if self.held[0] != "nav":
                self.returns[self.place] = self.held[0]
            self.cursors.pop((self.place, "nav"), None)
        elif target == "main":
            target = self.returns.get(self.place)
            if target not in scene.flows and not any(key[0] == target for key in scene.targets):
                target = scene.main or scene.first
        elif target == "*":
            return self._reach(None, dx, dy, tuple(set(key[0] for key in scene.targets) - {"nav", "header"}))
        return Stage.enter(self, target, dx, dy)

    def moved(self, before):
        if self.opened:
            self.opened["waiting"] = False

    def _resting(self):
        """The Kino card that has the focus but is not on the stage yet."""
        zone, index = self.held
        if self.modal or not self.rested or not to_text(zone).startswith("row/"):
            return None
        wanted = zone[4:], index
        return wanted if self.rested[1] != wanted else None

    def _rest(self):
        wanted = self._resting()
        if wanted is None or not self.execing:
            return
        self.rested = self.place, wanted
        if wanted[0] == "seasons" and self.opened and self.opened["episodes"]:
            self.opened["season"] = sorted(self.opened["episodes"])[wanted[1]]
        self.render()

    def go(self, page):
        """Open a page of the menu."""
        if page == "history" and not self.settings["watch_history"]:
            return
        if not self.profile and page != "settings":
            self.show_profiles()
            return
        same = page == self.page and not self.opened
        opened = self.memory(page)["open"]
        if same and self.layout == "cinema" and not opened:
            if page == "settings":
                self.section = None
            self.enter("main")
            self.render()
            return
        if page != KIND_LIVE:
            self.stop_preview()
        if page != "sport":
            self._stop_sport()
        in_menu = self.held[0] == "nav"
        self._leave_title()
        self._cancel_download()
        self.page, self.section, self.from_home = page, None, False
        self.memory(page)["open"] = False
        if page == "sport":
            self.sport_event_id = ""
            self.sport_return = None
            self.sport_show_all = False
            if self.sport_state == "ready" and self._sport_has_stale():
                self.sport_state = "idle"
        zone = {KIND_LIVE: "categories", KIND_VOD: "categories", KIND_SERIES: "categories", "settings": "tiles",
                "history": "tabs", "favorites": "tabs", "sport": "tabs", "search": "header"}.get(page)
        if self.layout == "cinema" and page in (KIND_VOD, KIND_SERIES, "favorites", "search"):
            zone = "pad" if page == "search" else None
        elif page in ("home", "sport") and self.layout == "modern" and in_menu:
            zone = "nav"
        self.cursors.pop((self.place, "categories"), None)
        self.held = (zone, None) if zone != "header" else ("header", "field")
        if page == "search":
            self._prepare_search()
        self.changed()

    def press(self, key):
        """An entry of the menu, or one of the buttons beside it."""
        if key == "refresh":
            self.refresh()
        elif key == "multiview":
            self.open_multiview()
        else:
            self.go(key)

    def open_multiview(self):
        if self.profile and not self.modal:
            self.stop_preview()
            self["video"].place(None)
            self.session.open(Multiview, self)

    def channels(self, category):
        """The channels of one category, whatever the live page shows."""
        section, hidden = self.catalogue.section(KIND_LIVE), self.hidden()[KIND_LIVE]
        if category == "favorites":
            return self.favorite_rows(KIND_LIVE) if self.page != "favorites" else [
                item for item in self.favorites() if item["kind"] == KIND_LIVE]
        if category != "all":
            return section.groups.get(category, [])
        return self.memo("all channels", lambda: [item for item in section.items if item["category"] not in hidden]
                         if hidden else section.items)

    def shortcut(self, page):
        """The buttons of the classic home page and the colour keys."""
        if self.modal or self.page in ("loading", "form", "profiles"):
            if page == "settings" and self.page == "profiles" and not self.modal:
                self.start_settings()
            return
        if page == "profiles":
            self.go("settings")
            self.section, self.from_home = "profiles", True
            self.held = ("options", None)
            self.changed()
        else:
            self.press(page)

    def back(self):
        if self.modal:
            self.close_modal()
        elif self.page == "loading":
            self.cancel_loading()
        elif self.page == "form":
            self.close_form()
        elif self.page == "profiles":
            self.ask_exit()
        elif self.opened:
            self.close_title()
        elif self.page == "sport" and self.sport_event_id:
            self.close_sport_detail()
        elif self.section:
            self.close_section()
        elif not self.profile:
            self.show_profiles()
        elif self.layout == "cinema":
            if self.memory(self.page)["open"]:
                self.memory(self.page)["open"] = False
                self.held = (None, None)
            elif self.held[0] != "nav":
                self.enter("nav")
            elif self.page == "home":
                return self.ask_exit()
            else:
                self.go("home")
                self.held = ("nav", None)
            self.changed()
        elif self.layout == "classic":
            if self.page == "home":
                self.ask_exit()
            else:
                self._back_home(self.page)
        elif self.held[0] != "nav":
            self.enter("nav")
            self.changed()
        else:
            self.ask_exit()

    def _back_home(self, page):
        self.go("home")
        if page in (KIND_LIVE, KIND_VOD, KIND_SERIES):
            self.held = "library", (KIND_LIVE, KIND_VOD, KIND_SERIES).index(page)
        else:
            actions = (["history"] if self.settings["watch_history"] else []) + [
                "favorites", "multiview", "sport", "profiles", "settings"]
            self.held = ("actions", actions.index(page)) if page in actions else ("library", None)
        self.changed()

    def ask_exit(self):
        self.dialog(self.t("Dado Player beenden?", "Close Dado Player?"),
                    self.t("Profile und Wiedergabefortschritt bleiben gespeichert.", "Profiles and watch progress remain saved."),
                    [(self.t("Weitersehen", "Keep watching"), None, False), (self.t("Beenden", "Quit"), self.close, False)])

    # Keys

    def red(self):
        if self.profile and not self.modal and self.page not in ("loading", "form", "profiles"):
            item = self.selected() or self.preview
            self.stop_preview()
            self.manage_locks(item)

    def green(self):
        if self.modal or not self.profile or self.page in ("loading", "form"):
            return
        if self.page == KIND_LIVE and not self.opened:
            self.cursors.pop((self.place, "categories"), None)
            self.held = ("categories", None)
        elif self._in_grid():
            self.held = ("header", "field") if self.layout != "cinema" else ("sort", 0)
        else:
            self.go("search" if self.layout == "cinema" and self.page not in ("settings", "history") else KIND_LIVE)
            return
        self.changed()

    def _in_grid(self):
        return self.page in (KIND_VOD, KIND_SERIES) and not self.opened and (
            self.layout != "cinema" or self.memory(self.page)["open"])

    def yellow(self):
        if self.profile and not self.modal:
            item = self.selected() or (self.opened["item"] if self.opened else self.preview if self.page == KIND_LIVE else None)
            if item:
                self.favorite(item)

    def blue(self):
        if self.modal or not self.profile or self.page in ("loading", "form"):
            return
        if self._in_grid():
            self.toggle_order(self.page)
        elif self.page == KIND_LIVE and not self.opened:
            if self.preview:
                self.fullscreen()
        else:
            self.shortcut("settings")

    def channel_key(self, step):
        """Next channel while a preview runs, otherwise a page of the list."""
        if self.page == KIND_LIVE and self.preview and not self.modal:
            items = self.titles(KIND_LIVE)
            keys = [item_key(item) for item in items]
            if items:
                key = item_key(self.preview)
                place = (keys.index(key) + step) % len(items) if key in keys else 0
                self.held = "titles", place
                self.watch(items[place])
        else:
            self.turn_page(-step)

    def digit(self, digit):
        if self.modal:
            if self.modal["kind"] == "pin":
                self.pin_digit(digit)
        elif self.page == "search" and self.layout == "cinema":
            self.type(digit)
        elif digit == "0" and self.page == KIND_LIVE and not self.opened:
            item = self.previous_live or (None if self.preview else self.latest_live)
            if item and (not self.preview or item["id"] != self.preview["id"]):
                self.play(item, fullscreen=False)

    def info_key(self):
        """What is on, or what the title is about."""
        item = self.selected() or (self.opened["item"] if self.opened else self.preview)
        if not item or self.modal:
            return
        text = item.get("description", "")
        if item["kind"] == KIND_LIVE:
            parts = []
            for row, name in zip(self.programme(item) or (None, None), (self.t("Jetzt", "Now"), self.t("Danach", "Next"))):
                if row:
                    parts.append("%s: %s. %s" % (name, row["title"], row["description"]))
            text = " ".join(parts) or self.t("Keine Programmdaten verfügbar.", "No programme data available.")
        elif item["kind"] in (KIND_VOD, KIND_SERIES):
            info = self.infos.get(item_key(item))
            text = info and info[0].get("description") or text
        self.read(text or self.t("Informationen werden vom Anbieter bereitgestellt.", "Information is provided by the provider."),
                  self.item_name(item))

    # Sign-in and catalogue

    def connect(self, profile, automatic=False):
        """Sign in and open the library as soon as the channels are there. The rest follows in the background."""
        self._cancel_connect()
        self._cancel_download()
        self.stop_preview()
        client = IptvClient(profile, timeout_seconds=self.settings["timeout_seconds"], live_format=self._live_format())
        self.connecting = client
        self.page_before = self.page
        self.page, self.opened, self.modal, self.message = "loading", None, None, ""
        self.held = ("loading", 0)
        self.ring = 0
        self.ring_timer.start(150, False)
        self.render()
        early = {}

        def sign_in():
            data = client.sign_in()
            return Catalogue.from_data(data) if data is not None else client.load_section(KIND_LIVE)

        def signed_in(result):
            if self.connecting is not client:
                return
            current = client.upgraded_profile or profile
            if not self._save(lambda: self.store.upsert_profile(current)):
                self.connecting = None
                self.show_profiles(self.message, True)
                return
            if not isinstance(result, Catalogue):
                catalogue = Catalogue([result])
                catalogue.loading.update((KIND_VOD, KIND_SERIES))
                for section in early.values():
                    catalogue.put(section)
                result = catalogue
            self.connecting = None
            self._enter(current, client, result, automatic)

        def failed(_error):
            if self.connecting is not client:
                return
            self.connecting = None
            text = self.t("Anmeldung fehlgeschlagen. Prüfe deine Eingaben und versuche es erneut.",
                          "Sign-in failed. Check your details and try again.")
            if automatic or self.profile:
                self.show_profiles(text, True)
            else:
                self.edit_profile(profile)
                self.message, self.failed = text, True
                self.changed()

        self._submit(self.jobs, sign_in, signed_in, failed)
        for kind in (KIND_VOD, KIND_SERIES):
            self._load_later(client, kind, early)

    def _load_later(self, client, kind, early):
        def load():
            client.signed_in.wait()
            if client.cancelled or client.profile["kind"] == PROFILE_M3U:
                return None
            return client.load_section(kind)

        def loaded(section):
            if section is None:
                return
            if self.client is client:
                self.catalogue.put(section)
                self.invalidate()
                self.changed()
            else:
                early[kind] = section
        self._submit(self.jobs, load, loaded, lambda _: None)

    def _enter(self, profile, client, catalogue, automatic):
        for jobs in (self.refresh_jobs, self.detail_jobs, self.epg_jobs, self.sport_jobs):
            jobs.cancel_all()
        self.profile, self.client, self.catalogue = profile, client, catalogue
        self.refresh_state = "idle"
        self._clear_programme()
        self.reset_views()
        self.previous_live = self.latest_live = None
        self.page, self.section, self.opened, self.message = "home", None, None, ""
        self.held = (None, None)
        self.changed()
        if automatic and self.settings["autoplay_last"]:
            row = next(iter(self.history()), None)
            if row:
                self.play(row["item"], row["position"])

    def _clear_programme(self):
        self._stop_sport()
        self.epg, self.infos = {}, {}
        self.epg_active, self.info_active = set(), set()
        self.sport_guide, self.sport_order, self.sport_named = {}, [], []
        self.sport_cursor, self.sport_limit, self.sport_failed, self.sport_at = 0, SPORT_STEP, 0, 0
        self.sport_failed_at = {}
        self.sport_state, self.sport_event_id, self.sport_return = "idle", "", None
        self.sport_index_rev = self.sport_ready_rev = -1
        self.sport_ready_events = []
        self.sport_ready_meta = {"channels": 0, "searched": 0, "filled": 0, "named": 0, "at": 0, "until": 0}
        self.sport_last_rebuild = 0.0
        self.sport_events_cache = None
        self.sport_version += 1
        self.sport_meta = dict(self.sport_ready_meta)

    def _cancel_connect(self):
        if self.connecting:
            self.connecting.cancel()
            self.connecting = None
        self.jobs.cancel_all()

    def _turn_ring(self):
        if self.page != "loading":
            self.ring_timer.stop()
        elif self.execing:
            self.ring = (self.ring + 1) % 16
            self.changed()

    def cancel_loading(self):
        self._cancel_connect()
        if self.profile:
            # Its films and series may have been on their way as well.
            for kind in list(self.catalogue.loading):
                self._load_later(self.client, kind, {})
            self.page = "home"
            self.held = (None, None)
            self.changed()
        else:
            self.show_profiles()

    def _live_format(self):
        value = self.settings["live_format"]
        return value if value in ("ts", "m3u8") else "ts"

    refresh_icon = property(lambda self: {"success": "success", "error": "error"}.get(self.refresh_state, "refresh"))
    refresh_tint = property(lambda self: {"loading": "accent", "success": "accent", "error": "danger"}.get(
        self.refresh_state, "text"))

    def refresh(self):
        """Load the lists again while the old ones stay on screen."""
        if not self.profile or self.refresh_state == "loading":
            return
        client = IptvClient(self.profile, timeout_seconds=self.settings["timeout_seconds"], live_format=self._live_format())
        self.refresh_state = "loading"
        self.icon_timer.stop()
        self.changed()

        def load():
            data = client.sign_in()
            if data is not None:
                return Catalogue.from_data(data)
            return Catalogue([client.load_section(kind) for kind in AREAS])

        def loaded(catalogue):
            for kind in AREAS:
                section = catalogue.section(kind)
                if section.issues and not section.items:
                    catalogue.put(self.catalogue.section(kind))
            self.client, issues = client, catalogue.issues()
            self.catalogue = catalogue
            self._clear_programme()
            self.invalidate()
            self._refreshed("error" if issues else "success")
        self._submit(self.refresh_jobs, load, loaded, lambda _: self._refreshed("error"))

    def _refreshed(self, state):
        self.refresh_state = state
        self.icon_timer.start(2000, True)
        self.changed()

    def _refresh_idle(self):
        self.refresh_state = "idle"
        self.changed()

    def _save(self, action):
        try:
            action()
        except (IOError, OSError):
            self.store.load()
            self.message, self.failed = self.t("Speichern fehlgeschlagen.", "Could not save."), True
            if self.page not in ("form", "profiles", "loading"):
                self.notice(self.message)
            return False
        self.invalidate()
        return True

    # Profiles

    def show_profiles(self, message="", failed=False):
        self.page, self.section, self.opened, self.modal = "profiles", None, None, None
        self.message, self.failed = message, failed
        self.held = ("profiles", 0) if self.store.state["profiles"] else (None, None)
        self.changed()

    def name_of(self, profile):
        label = custom_profile_name(profile)
        if label:
            return label
        label = self.t("Mein Profil", "My profile")
        saved = self.store.state["profiles"]
        if len(saved) > 1:
            label += " %d" % next((index for index, row in enumerate(saved, 1) if row["id"] == profile["id"]), len(saved) + 1)
        return label

    def profile_name(self, own=False):
        """The name on the page. Own leaves out the stand-in for profiles without one."""
        if not self.profile:
            return ""
        return custom_profile_name(self.profile) if own else self.name_of(self.profile)

    def new_profile(self):
        self.authorize(lambda: self._open_form({"kind": PROFILE_XTREAM}))

    def edit_profile(self, profile):
        self._open_form(dict(profile))

    def _open_form(self, form):
        self.form_from = "settings" if self.page == "settings" else "profiles"
        self.form = form
        self.page, self.message, self.failed = "form", "", False
        self.held = (None, None)
        self.changed()

    def close_form(self):
        if self.form_from == "settings":
            self.page, self.section, self.message = "settings", "profiles", ""
            self.held = ("options", "add")
            self.changed()
        elif self.store.state["profiles"]:
            self.show_profiles()
        else:
            self.ask_exit()

    def edit_field(self, key):
        t = self.t
        if key == "kind":
            def apply(kind):
                self.form["kind"] = kind
            self.choose(t("Anmeldemethode", "Sign-in method"), [
                (PROFILE_XTREAM, "Xtream Codes"), (PROFILE_M3U, t("M3U-Wiedergabeliste", "M3U playlist"))], self.form["kind"], apply)
            return
        names = {"name": t("Profilname", "Profile name"), "host": t("Server-Adresse", "Server address"),
                 "username": t("Benutzername", "Username"), "password": t("Passwort", "Password"),
                 "m3u_url": t("M3U-Adresse", "M3U address")}

        def done(value):
            if value is not None:
                self.form[key] = to_text(value).strip() if key != "password" else to_text(value)
                self.render()
        self._keyboard(done, names[key], self.form.get(key, ""))

    def _keyboard(self, callback, title, text=""):
        if self.execing:
            self.session.openWithCallback(callback, VirtualKeyboard, title=native(title), text=native(text))

    def save_form(self):
        form, t = self.form, self.t
        try:
            if form["kind"] == PROFILE_M3U:
                profile = make_profile(form.get("id") or uuid.uuid4().hex, form.get("name", ""), PROFILE_M3U,
                                       m3u_url=normalize_http_url(form.get("m3u_url", "")))
            else:
                profile = make_profile(form.get("id") or uuid.uuid4().hex, form.get("name", ""), PROFILE_XTREAM,
                                       normalize_host_url(form.get("host", "")), form.get("username", ""), form.get("password", ""))
        except ProviderError:
            self.message, self.failed = t("Ungültige Adresse.", "Invalid address."), True
            self.render()
            return
        if profile["kind"] == PROFILE_XTREAM and not (profile["username"] and profile["password"]):
            self.message, self.failed = t("Benutzername und Passwort fehlen.", "Username and password are required."), True
            self.render()
        elif self.form_from == "settings":
            if self._save(lambda: self.store.upsert_profile(profile, activate=False)):
                self.close_form()
        else:
            self.connect(profile)

    def read_access(self):
        def work():
            for pattern in self.access_files:
                for path in sorted(glob.glob(pattern)):
                    try:
                        with open(path, "rb") as handle:
                            return parse_access_file(handle.read(65536))
                    except (IOError, OSError):
                        continue
            return None

        def done(access):
            if access:
                self.connect(make_profile(uuid.uuid4().hex, **access))
            else:
                self.message, self.failed = self.t("Keine Datei dado.txt gefunden.", "No dado.txt file found."), True
                self.changed()

        def failed(_error):
            self.message, self.failed = self.t("dado.txt konnte nicht gelesen werden.", "Could not read dado.txt."), True
            self.changed()
        self.authorize(lambda: self._submit(self.jobs, work, done, failed))

    def ask_remove(self, profile):
        t = self.t

        def remove():
            if not self._save(lambda: self.store.remove_profile(profile["id"])):
                return
            if self.profile and self.profile["id"] == profile["id"]:
                self._signed_out()
            elif self.page == "profiles":
                self.show_profiles()
            else:
                self.held = ("options", None)
                self.changed()
        self.dialog(t("Profil {name} entfernen?", "Remove profile {name}?").format(name=self.name_of(profile)),
                    t("Die Zugangsdaten werden auf diesem Gerät gelöscht. Du musst sie danach neu eingeben.",
                      "The credentials will be deleted on this device. You will need to enter them again afterwards."),
                    [(t("Abbrechen", "Cancel"), None, False),
                     (t("Entfernen", "Remove"), lambda: self.authorize(remove, self.name_of(profile)), False)])

    def sign_out(self):
        if self._save(self.store.sign_out):
            self._signed_out()

    def _signed_out(self):
        self._cancel_connect()
        self.stop_preview()
        for jobs in (self.refresh_jobs, self.detail_jobs, self.epg_jobs, self.sport_jobs):
            jobs.cancel_all()
        self.profile = self.client = None
        self.catalogue = Catalogue()
        self._clear_programme()
        self.reset_views()
        self.show_profiles()

    def start_settings(self):
        """Settings before the first sign-in."""
        self.page, self.section, self.message = "settings", None, ""
        self.held = ("tiles", None)
        self.changed()

    # Lists

    def hidden(self):
        """Categories that were switched off, by kind."""
        return self.memo("hidden", lambda: {kind: self.store.hidden(self.pid, kind) for kind in AREAS})

    @property
    def pid(self):
        return self.profile["id"] if self.profile else ""

    def _open_to(self, item):
        kind = KIND_SERIES if item["kind"] == KIND_EPISODE else item["kind"]
        return item.get("category") not in self.hidden()[kind]

    @property
    def favorite_keys(self):
        return self.memo("favorite keys", lambda: set(item_key(item) for item in self.store.favorites_for(self.pid)))

    def favorites(self):
        return self.memo("favorites", lambda: [item for item in map(self.catalogue.resolve, self.store.favorites_for(self.pid))
                                               if self._open_to(item)])

    def favorite_rows(self, kind):
        """Saved channels, films or series. Without a kind the first ones of all."""
        if kind is None:
            return self.favorites()[:30]
        query = search_text(self.query) if self.page == "favorites" else ""
        return self.memo(("favorites", kind, query), lambda: [
            item for item in self.favorites() if (KIND_SERIES if item["kind"] == KIND_EPISODE else item["kind"]) == kind and
            query in search_text(item["name"])])

    def history(self):
        """What was watched, newest first, with position and length."""
        def make():
            if not self.settings["watch_history"]:
                return []
            rows = []
            for row in self.store.history_for(self.pid):
                if row.get("item"):
                    item = self.catalogue.resolve(row["item"])
                    if self._open_to(item):
                        rows.append({"item": item, "position": row.get("position") or 0, "duration": row.get("duration") or 0})
            return rows
        return self.memo("history", make)

    def watched(self, item):
        rows = self.memo("watched", lambda: {item_key(row["item"]): row for row in self.history()})
        return rows.get(item_key(item))

    def progress(self, item):
        row = self.watched(item) if item["kind"] != KIND_LIVE else None
        return min(1, float(row["position"]) / row["duration"]) if row and row["duration"] else 0

    def history_rows(self):
        kind, query = self.memory("history")["kind"], search_text(self.query)
        kinds = (KIND_SERIES, KIND_EPISODE) if kind == KIND_SERIES else (kind,)
        return self.memo(("history", kind, query), lambda: [
            row for row in self.history() if row["item"]["kind"] in kinds and query in search_text(row["item"]["name"])])

    def categories(self, kind):
        """Rows of the left list as (key, name, number of titles)."""
        def make():
            section, hidden, t = self.catalogue.section(kind), self.hidden()[kind], self.t
            total = len(section.items) - sum(len(section.groups.get(key, ())) for key in hidden)
            favorites = "favorites", t("Favoriten", "Favorites"), sum(item["kind"] == kind for item in self.favorites())
            if kind == KIND_LIVE:
                rows = [("all", t("Alle Sender", "All channels"), total), favorites]
            else:
                rows = [favorites, ("all", t("Alle Titel", "All titles"), total)]
                if self.layout != "modern":
                    rows.append(("recent", t("Neu hinzugefügt", "Recently added"), None))
                    if self.settings["watch_history"]:
                        rows.append(("continue", t("Fortsetzen", "Continue watching"), None))
            return rows + [(row["id"], row["name"], len(section.groups.get(row["id"], ()))) for row in section.categories
                           if row["id"] not in hidden]
        return self.memo(("categories", kind), make)

    def _category(self, kind):
        """The chosen category, or everything if it is gone."""
        memory = self.memory(kind)
        if all(row[0] != memory["category"] for row in self.categories(kind)):
            memory["category"] = "all"
        return memory["category"]

    def category_name(self, kind):
        chosen = self._category(kind)
        return next(row[1] for row in self.categories(kind) if row[0] == chosen)

    def titles(self, kind):
        """The list beside the categories. A search looks into all of them."""
        memory, category = self.memory(kind), self._category(kind)
        query, alphabetic = memory["query"].strip(), memory["alphabetic"]

        def make():
            section, hidden = self.catalogue.section(kind), self.hidden()[kind]
            if query:
                items = section.search(query, hidden=hidden)
            elif category == "favorites":
                items = [item for item in self.favorites() if item["kind"] == kind]
            elif category == "continue":
                seen = [row["item"] for row in self.history()]
                keys = set(to_text(item.get("series_id")) if item["kind"] == KIND_EPISODE else item["id"] for item in seen
                           if item["kind"] == (KIND_EPISODE if kind == KIND_SERIES else kind))
                items = [item for item in section.items if item["id"] in keys]
            elif category in ("all", "recent"):
                items = [item for item in section.items if item["category"] not in hidden] if hidden else section.items
                if category == "recent":
                    items = sorted(items, key=lambda item: -(item.get("added") or 0))
            else:
                items = section.groups.get(category, [])
            return sorted(items, key=lambda item: search_text(item["name"])) if alphabetic else items
        return self.memo(("titles", kind, category, query, alphabetic), make)

    def _to_top(self, *zones):
        for zone in zones:
            self.cursors.pop((self.place, zone), None)

    def choose_category(self, kind, key):
        self.memory(kind).update(category=key, query="")
        self._to_top("titles")
        self.changed()

    def open_categories(self, kind, key):
        """The Kino style opens a whole category like the other two show it."""
        self.memory(kind).update(category=key, query="", open=True)
        self._to_top("titles", "categories")
        self.held = ("categories", None)
        self.changed()

    def toggle_order(self, kind):
        self.memory(kind)["alphabetic"] = not self.memory(kind)["alphabetic"]
        self._to_top("titles")
        self.changed()

    def choose_tab(self, page, kind):
        self.memory(page)["kind"] = kind
        self._to_top("list")
        self.changed()

    def issue(self, kind):
        """Why a list is empty, in the words of the client."""
        return " ".join(text.split(":", 1)[1].strip() for text in self.catalogue.section(kind).issues)

    def search(self):
        """The search field opens the keyboard of the box."""
        def done(text):
            if text is None:
                return
            if self.page in ("home", "settings") or self.opened:
                self.go("search")
            self.memory(self.page)["query"] = to_text(text).strip()
            self._to_top("titles", "list")
            if self.layout == "cinema" and self.page == "search":
                self._reset_rows()
            elif text:
                self.held = ("titles" if self.page in AREAS else "list", 0)
            self.render()
        self._keyboard(done, self.t("Suchen", "Search"), self.query if self.page != "home" else "")

    def type(self, key):
        """The small key grid of the Kino style."""
        memory = self.memory("search")
        text = memory["query"]
        memory["query"] = "" if key == "clear" else text[:-1] if key == "delete" else text + key
        self._reset_rows()
        self.changed()

    def _reset_rows(self):
        self.places.pop("search", None)
        for key in [key for key in self.cursors if key[0] == "search" and key[1].startswith("row/")]:
            del self.cursors[key]

    def _prepare_search(self):
        sections = [self.catalogue.section(kind) for kind in AREAS]
        self._submit(self.detail_jobs, lambda: [section.index() for section in sections], lambda _: None, lambda _: None)

    def search_results(self):
        query = self.query.strip()

        def make():
            found = []
            for kind in AREAS if len(query) >= 2 else ():
                found += self.catalogue.section(kind).search(query, SEARCH_LIMIT - len(found), self.hidden()[kind])
                if len(found) >= SEARCH_LIMIT:
                    break
            return found
        return self.memo(("search", query), make)

    # Home and Kino

    def home_rails(self):
        def make():
            t, items = self.t, [row["item"] for row in self.history()]

            def seen(kind):
                return [item for item in items if item["kind"] == kind][:30]

            def discover(kind):
                hidden = self.hidden()[kind]
                return list(islice((item for item in self.catalogue.items(kind) if item["category"] not in hidden), 20))
            rows = [("rail/live", t("Zuletzt gesehene Sender", "Recently watched channels"), seen(KIND_LIVE)),
                    ("rail/episode", t("Weiter ansehen · Serien", "Continue watching · Series"), seen(KIND_EPISODE)),
                    ("rail/vod", t("Weiter ansehen · Filme", "Continue watching · Movies"), seen(KIND_VOD)),
                    ("rail/more-live", t("Live-TV entdecken", "Discover Live TV"), discover(KIND_LIVE)),
                    ("rail/more-vod", t("Filme entdecken", "Discover movies"), discover(KIND_VOD)),
                    ("rail/more-series", t("Serien entdecken", "Discover series"), discover(KIND_SERIES))]
            return [row for row in rows if row[2]]
        return self.memo("rails", make)

    def featured(self):
        """The title in the large box, with its place in the history."""
        def make():
            row = next((row for row in self.history() if row["item"]["kind"] != KIND_LIVE), None)
            if row:
                return row["item"], row
            hidden = self.hidden()[KIND_VOD]
            item = next((item for item in self.catalogue.items(KIND_VOD) if item["category"] not in hidden), None)
            return item, None
        return self.memo("featured", make)

    def _locked(self, item):
        return self.store.locked(self.pid, item)

    def cinema_sections(self, page):
        return self.memo(("rows", page), lambda: cinema_rows(
            page, self.catalogue, [row["item"] for row in self.history()], self.favorites(), self.hidden(), self._locked, self.t))

    def cinema_feature(self, page):
        return self.memo(("feature", page), lambda: featured_item(page, self.catalogue, self.hidden(), self._locked))

    def cinema_list(self):
        t = self.t

        def make():
            seen = [row["item"] for row in self.history() if row["item"]["kind"] != KIND_LIVE]
            kinds = {kind: [item for item in self.favorites() if item["kind"] == kind] for kind in AREAS}
            return [row for row in (
                cinema_row("continue", t("Weiterschauen", "Continue watching"), "poster", seen, play=True),
                cinema_row("vod", t("Filme", "Movies"), "poster", kinds[KIND_VOD]),
                cinema_row("series", t("Serien", "Series"), "poster", kinds[KIND_SERIES]),
                cinema_row("live", t("Sender", "Channels"), "wide", kinds[KIND_LIVE])) if row["items"]]
        return self.memo("list", make)

    def cinema_search(self):
        query, t = self.query.strip(), self.t

        def make():
            if not query:
                return [dict(row, more=None, captions=True) for row in self.cinema_sections("home")
                        if row["id"].startswith(("top-", "new-"))]
            rows = [cinema_row("found-" + kind, name, "wide" if kind == KIND_LIVE else "poster",
                               self.catalogue.section(kind).search(query, 40, self.hidden()[kind], ranked=True),
                               captions=kind != KIND_LIVE)
                    for kind, name in ((KIND_VOD, t("Filme", "Movies")), (KIND_SERIES, t("Serien", "Series")),
                                       (KIND_LIVE, t("Sender", "Channels")))]
            rows = [row for row in rows if row["items"]]
            wanted = search_text(query)
            return sorted(rows, key=lambda row: not search_text(row["items"][0]["name"]).startswith(wanted))
        return self.memo(("found", query), make)

    # Facts about a title

    def item_name(self, item):
        if item["kind"] == KIND_EPISODE and item.get("season") is not None and item.get("episode") is not None:
            return self.t("Staffel {season} · Folge {episode}", "Season {season} · Episode {episode}").format(
                season=item["season"], episode=item["episode"])
        return item["name"]

    def subject(self, item):
        """The series an episode belongs to, otherwise the title itself."""
        return (self.catalogue.series_for(item) or item) if item["kind"] == KIND_EPISODE else item

    def sized(self, url, width):
        return sized_art(url, next((size for size in PICTURES if width * self.factor <= size), PICTURES[-1])) if url else None

    def picture(self, item, width):
        return self.sized(self.catalogue.logo_for(item), width)

    def info(self, item):
        """Description, year and more. None while they are on their way."""
        info = self.infos.get(item_key(item))
        if info is None and self.client:
            self.info_wanted = item
        return info[0] if info else None

    def _fetch_info(self):
        if self.info_wanted and self.execing:
            self._load_info(self.info_wanted)

    def _load_info(self, item):
        key, client, series = item_key(item), self.client, item["kind"] == KIND_SERIES
        if key in self.info_active or not client:
            return
        active = self.info_active
        active.add(key)

        def work():
            if not series:
                return client.load_vod_detail(item), None
            details = {}
            episodes = client.load_episodes(item, details)
            return details, episodes

        def loaded(result, failed=False):
            active.discard(key)
            if active is not self.info_active:
                return
            if len(self.infos) >= 64:
                self.infos.pop(next(iter(self.infos)))
            self.infos[key] = result
            title = self.opened
            if title and item_key(title["item"]) == key:
                self._fill_title(title, failed)
            self.changed()
        self._submit(self.detail_jobs, work, loaded, lambda _: loaded(({}, None), True))

    def programme(self, item):
        """What is on now and next. None while it is on its way."""
        rows = self._programme_rows(item)
        return None if rows is None else epg_summary(rows)[:2]

    def schedule(self, item):
        rows = self._programme_rows(item)
        if not rows:
            return rows
        now = time.time()
        return [row for row in rows if row.get("start_epoch") and row.get("end_epoch") and row["end_epoch"] > now]

    def _programme_rows(self, item):
        if not self.client or self.client.profile["kind"] == PROFILE_M3U:
            return []
        now = time.time()
        loaded, rows = self.epg.get(item["id"], (0, None))
        if rows is None or now - loaded > EPG_FRESH or rows and rows[-1].get("end_epoch") and rows[-1]["end_epoch"] < now:
            self.epg_wanted.append(item)
        return rows

    def _fetch_epg(self):
        """The channels on screen, a few at a time and not while the list is moving."""
        if not self.execing:
            return
        client, active = self.client, self.epg_active
        for item in self.epg_wanted:
            if len(active) >= EPG_PARALLEL:
                return
            key = item["id"]
            if key in active:
                continue
            active.add(key)

            def loaded(rows, key=key):
                active.discard(key)
                if active is not self.epg_active:
                    return
                if len(self.epg) >= 400:
                    self.epg.pop(next(iter(self.epg)))
                self.epg[key] = time.time(), rows
                self.changed()
            self._submit(self.epg_jobs, lambda item=item: client.load_short_epg(item), loaded, lambda _, done=loaded: done([]))

    # Sports

    def _stop_sport(self):
        self.sport_timer.stop()
        self.sport_rebuild_timer.stop()
        self.sport_rebuild_waiting = False
        self.sport_jobs.cancel_all()
        self.sport_active = set()
        self.sport_index_busy = False
        self.sport_events_busy = False
        self.sport_events_pending = False
        self.sport_cursor = 0
        if self.sport_state == "loading":
            self.sport_state = "idle"

    def _sport_guide_key(self, channel):
        epg_id = channel.get("epg_id") or channel.get("epgId")
        return u"epg:%s" % to_text(epg_id) if epg_id else u"id:%s" % to_text(channel.get("id", u""))

    def _group_state(self, group, now):
        gkey = self._sport_guide_key(group[0])
        cached = self.sport_guide.get(gkey)
        if cached is not None and now - cached[0] < SPORT_FRESH:
            return "fresh"
        failed = self.sport_failed_at.get(gkey)
        if failed is not None and now - failed < SPORT_FRESH:
            return "failed"
        return "needed"

    def _sport_has_stale(self, now=None):
        if now is None:
            now = time.time()
        if not self.sport_order:
            return False
        limit = min(len(self.sport_order), self.sport_limit)
        for group in self.sport_order[:limit]:
            if self._group_state(group, now) == "needed":
                return True
        return False

    def sport_channels(self):
        """Visible and unlocked live channels that Sports may inspect."""
        if not self.profile:
            return []
        hidden = self.hidden()[KIND_LIVE]
        return [item for item in self.catalogue.items(KIND_LIVE)
                if item.get("category") not in hidden and not self._locked(item)]

    def sport_guide_groups(self):
        """Sports channels with an EPG ID, grouped so one request serves HD/FHD/4K."""
        section = self.catalogue.section(KIND_LIVE)
        names = {row["id"]: row["name"] for row in section.categories}
        candidates = [
            ch for ch in self.sport_channels()
            if (ch.get("epg_id") or ch.get("epgId"))
            and sport_mod.sport_channel(ch.get("name", u""), names.get(ch.get("category"), u""))
        ]
        return sport_mod.guide_groups(candidates)

    def _filter_sport_events(self, events):
        """Never leak a channel that was locked or hidden after the last background build."""
        if not events or self.sport_ready_rev == self.revision:
            return events
        hidden = self.hidden()[KIND_LIVE]
        filtered = []
        for ev in events:
            b_keep = [br for br in ev["broadcasts"]
                      if br["channel"].get("category") not in hidden and not self._locked(br["channel"])]
            l_keep = [br for br in ev["later"]
                      if br["channel"].get("category") not in hidden and not self._locked(br["channel"])]
            if not b_keep and not l_keep:
                continue
            if len(b_keep) == len(ev["broadcasts"]) and len(l_keep) == len(ev["later"]):
                filtered.append(ev)
            else:
                copy_ev = dict(ev)
                if not b_keep:
                    copy_ev["broadcasts"] = l_keep[:1]
                    copy_ev["later"] = l_keep[1:]
                else:
                    copy_ev["broadcasts"] = b_keep
                    copy_ev["later"] = l_keep
                filtered.append(copy_ev)
        return filtered

    def sport_events(self, now):
        return self._filter_sport_events(self.sport_ready_events)

    def sport_info(self, now):
        meta = dict(self.sport_ready_meta)
        meta["at"] = self.sport_at
        return meta

    def sport_teams(self):
        return self.store.teams_for(self.pid)

    def is_team_followed(self, side):
        """True if this team or search term is followed (uses same_side for teams)."""
        followed = self.store.teams_for(self.pid)
        if not followed:
            return False
        sid = to_text(side.get("id", u""))
        is_term = bool(side.get("term")) or sid.startswith(u"term:")
        for entry in followed:
            eid = to_text(entry.get("id", u""))
            if is_term or entry.get("term") or eid.startswith(u"term:"):
                if eid == sid:
                    return True
            elif sport_mod.same_side(eid, sid):
                return True
        return False

    def sport_follows(self, event):
        followed = self.store.teams_for(self.pid)
        if not followed:
            return False
        for side in event["teams"]:
            if self.is_team_followed(side):
                return True
        terms = [entry["name"] for entry in followed if entry.get("term")]
        if terms:
            haystack = u"%s %s %s" % (event["title"], event["competition"], u" ".join(side["name"] for side in event["teams"]))
            for term in terms:
                if sport_mod.matches_query(haystack, term):
                    return True
        return False

    def toggle_team(self, team):
        if self._save(lambda: self.store.toggle_team(self.pid, team, same=sport_mod.same_side)):
            self.changed()

    def choose_sport_tab(self, tab_key):
        self.sport_tab = tab_key
        self.sport_event_id = ""
        self.sport_show_all = False
        self.memory("sport")["query"] = ""
        self._to_top("cards")
        self.changed()

    def open_sport_event(self, event_id, focus_key=None):
        self.sport_return = focus_key or self.held
        self.sport_event_id = event_id
        self.held = ("channels", 0)
        self.changed()

    def close_sport_detail(self):
        self.sport_event_id = ""
        self.held = self.sport_return or ("cards", 0)
        self.sport_return = None
        self.changed()

    def sport_more(self):
        if self.sport_state == "loading":
            return
        self.sport_limit += SPORT_STEP
        self.sport_cursor = 0
        self.sport_state = "loading"
        if self.sport_index_rev != self.revision:
            self._schedule_sport_index()
        else:
            self._pump_sport()
        self.changed()

    def sport_retry(self):
        self.sport_failed = 0
        self.sport_failed_at = {}
        self.sport_cursor = 0
        self.sport_state = "loading"
        if self.sport_index_rev != self.revision:
            self._schedule_sport_index()
        else:
            self._pump_sport()
        self.changed()

    def _on_sport_rebuild_timer(self):
        self.sport_rebuild_waiting = False
        if self.execing and self.page == "sport" and not self.opened and self.profile:
            self._schedule_sport_events(force=True)

    def _schedule_sport_index(self):
        """Scan live channels, build guide groups and named events in a background thread."""
        if self.sport_index_busy or not self.profile or not self.client:
            return
        client = self.client
        active = self.sport_active
        rev = self.revision
        pid = self.pid
        now = time.time()
        section = self.catalogue.section(KIND_LIVE)
        items = list(section.items)
        names = {row["id"]: row["name"] for row in section.categories}
        hidden = set(self.hidden()[KIND_LIVE])
        has_pin = self.store.has_pin()
        locks = set(self.store.state["settings"].get("locks", {}).get(pid, [])) if has_pin else set()
        self.sport_index_busy = True

        def work():
            candidates = []
            named = []
            for ch in items:
                cat = ch.get("category")
                if cat in hidden:
                    continue
                if has_pin:
                    key = item_key(ch)
                    series_key = u"series:%s" % ch.get("series_id") if ch.get("series_id") else key
                    if key in locks or series_key in locks:
                        continue
                cname = ch.get("name", u"")
                cat_name = names.get(cat, u"")
                if (ch.get("epg_id") or ch.get("epgId")) and sport_mod.sport_channel(cname, cat_name):
                    candidates.append(ch)
                row = sport_mod.event_row(cname, cat_name, now)
                if row:
                    named.append({"channel": ch, "rows": [row]})
            groups = sport_mod.guide_groups(candidates)
            return groups, named

        def done(result):
            if active is not self.sport_active or self.client is not client:
                return
            self.sport_index_busy = False
            groups, named = result
            self.sport_order = groups
            self.sport_named = named
            self.sport_index_rev = rev
            self.sport_cursor = 0
            if self.revision != rev:
                self._schedule_sport_index()
                return
            if self.page != "sport" or self.opened:
                return
            if self.client.profile["kind"] == PROFILE_M3U:
                self.sport_state = "missing"
                self._schedule_sport_events(force=True)
                return
            if not groups:
                self.sport_state = "ready"
                self.sport_at = int(time.time())
                self._schedule_sport_events(force=True)
                return
            if self.sport_state in ("idle", "loading") or self._sport_has_stale():
                self.sport_state = "loading"
                self._pump_sport()
            if named or self.sport_guide:
                self._schedule_sport_events(force=True)

        def failed(_error):
            if active is not self.sport_active or self.client is not client:
                return
            self.sport_index_busy = False
            self.sport_state = "error"
            self.changed()

        self._submit(self.sport_jobs, work, done, failed)

    def _schedule_sport_events(self, force=False):
        """Group cached guide rows into SportEvents on the background thread (throttled)."""
        if not self.profile or not self.client:
            return
        now = time.time()
        if not force:
            elapsed = now - self.sport_last_rebuild
            if elapsed < SPORT_REDRAW_INTERVAL:
                if not self.sport_rebuild_waiting:
                    self.sport_rebuild_waiting = True
                    delay = max(50, int((SPORT_REDRAW_INTERVAL - elapsed) * 1000))
                    self.sport_rebuild_timer.start(delay, True)
                return
        if self.sport_events_busy:
            self.sport_events_pending = True
            return
        self.sport_rebuild_timer.stop()
        self.sport_rebuild_waiting = False
        self.sport_events_busy = True
        self.sport_events_pending = False
        client = self.client
        active = self.sport_active
        rev = self.revision
        groups = list(self.sport_order)
        named = list(self.sport_named)
        at = self.sport_at
        guide_snap = {}
        done_count = 0
        for group in groups:
            gkey = self._sport_guide_key(group[0])
            entry = self.sport_guide.get(gkey)
            if entry is not None:
                guide_snap[gkey] = entry[1] or []
                if now - entry[0] < SPORT_FRESH:
                    done_count += 1
            else:
                failed_ts = self.sport_failed_at.get(gkey)
                if failed_ts is not None and now - failed_ts < SPORT_FRESH:
                    done_count += 1

        def work():
            guide = []
            filled = 0
            until = 0
            for group in groups:
                epg_id = group[0].get("epg_id") or group[0].get("epgId")
                gkey = u"epg:%s" % to_text(epg_id) if epg_id else u"id:%s" % to_text(group[0].get("id", u""))
                rows = guide_snap.get(gkey)
                if not rows:
                    continue
                filled += 1
                for row in rows:
                    end = row.get("end_epoch") or row.get("end") or 0
                    if end > until:
                        until = end
                for ch in group:
                    guide.append({"channel": ch, "rows": rows})
            if named:
                guide.extend(named)
            events = sport_mod.sport_events(guide, now)
            meta = {
                "channels": len(groups),
                "searched": done_count,
                "filled": filled,
                "named": len(named),
                "at": at,
                "until": until if until > now else 0,
            }
            return events, meta

        def done(result):
            if active is not self.sport_active or self.client is not client:
                return
            self.sport_events_busy = False
            events, meta = result
            self.sport_ready_events = events
            self.sport_ready_meta = meta
            self.sport_meta = meta
            self.sport_ready_rev = rev
            self.sport_last_rebuild = time.time()
            if self.sport_events_pending:
                self.sport_events_pending = False
                self._schedule_sport_events(force=True)
            self.changed()

        def failed(_error):
            if active is not self.sport_active or self.client is not client:
                return
            self.sport_events_busy = False
            self.sport_events_pending = False

        self._submit(self.sport_jobs, work, done, failed)

    def _fetch_sport(self):
        if not self.execing or self.page != "sport" or self.opened or not self.profile or not self.client:
            return
        if self.client.profile["kind"] == PROFILE_M3U:
            self.sport_state = "missing"
            if self.sport_index_rev != self.revision:
                self._schedule_sport_index()
            else:
                self._schedule_sport_events(force=True)
            return
        if self.sport_index_rev != self.revision:
            self.sport_state = "loading"
            self._schedule_sport_index()
            return
        if not self.sport_order:
            self.sport_state = "ready"
            self.sport_at = int(time.time())
            self._schedule_sport_events(force=True)
            return
        self.sport_cursor = 0
        self.sport_state = "loading"
        self._pump_sport()

    def _pump_sport(self):
        if not self.execing or self.page != "sport" or self.opened or not self.client:
            return
        client, active = self.client, self.sport_active
        limit = min(len(self.sport_order), self.sport_limit)
        hidden = self.hidden()[KIND_LIVE]
        now = time.time()
        while len(active) < SPORT_PARALLEL and self.sport_cursor < limit:
            group = self.sport_order[self.sport_cursor]
            self.sport_cursor += 1
            visible = [ch for ch in group if ch.get("category") not in hidden and not self._locked(ch)]
            if not visible:
                continue
            gkey = self._sport_guide_key(group[0])
            if gkey in active:
                continue
            if self._group_state(group, now) != "needed":
                continue
            active.add(gkey)
            rep = visible[0]

            def finish(gkey=gkey, active=active, client=client):
                active.discard(gkey)
                if active is not self.sport_active or self.client is not client:
                    return
                self.sport_version += 1
                self._pump_sport()
                if not active:
                    self._schedule_sport_events(force=True)
                else:
                    self._schedule_sport_events(force=False)

            def loaded(rows, gkey=gkey, active=active, client=client, finish=finish):
                if active is not self.sport_active or self.client is not client:
                    return
                if len(self.sport_guide) >= 600:
                    self.sport_guide.pop(next(iter(self.sport_guide)))
                self.sport_guide[gkey] = (time.time(), rows)
                self.sport_failed_at.pop(gkey, None)
                finish()

            def failed(_error, gkey=gkey, active=active, client=client, finish=finish):
                if active is not self.sport_active or self.client is not client:
                    return
                self.sport_failed_at[gkey] = time.time()
                self.sport_failed += 1
                finish()

            self._submit(self.sport_jobs, lambda rep=rep: client.load_short_epg(rep, limit=SPORT_EPG_LIMIT), loaded, failed)

        if not active:
            self.sport_at = int(time.time())
            has_any = any(entry[1] for entry in self.sport_guide.values())
            self.sport_state = "error" if self.sport_failed and not has_any else "ready"
            self._schedule_sport_events(force=True)

    # The page of one title

    def open(self, item, ask=True):
        """What OK does on a card."""
        if item["kind"] == KIND_LIVE:
            self.play(item)
        elif item["kind"] == KIND_EPISODE:
            self.play_episode(item)
        else:
            if self.opened and self.layout == "cinema":
                self.trail.append((self.opened, self.held))
            elif not self.opened:
                self.origin = self.held
            self.opened = {"item": dict(item), "episodes": None, "season": None, "current": None, "failed": False,
                          "ask": ask and self.layout != "cinema", "waiting": True}
            self.held = (None, None)
            info = self.infos.get(item_key(item))
            if info and (item["kind"] == KIND_VOD or info[1] is not None):
                self._fill_title(self.opened)
            else:
                self._load_info(item)
            if item["kind"] == KIND_VOD and self.opened["ask"]:
                self.offer_resume(item)
            self.changed()

    def open_card(self, item, row):
        if row.get("play") or item["kind"] == KIND_EPISODE:
            self.resume(item)
        else:
            self.open(item)

    def _fill_title(self, title, failed=False):
        """Put the answer of the provider on the page."""
        item = title["item"]
        info, episodes = self.infos[item_key(item)]
        if info.get("description"):
            item["description"] = info["description"]
        title["backdrop"] = info.get("backdrop")
        if item["kind"] != KIND_SERIES:
            return
        title["failed"] = failed
        if failed:
            del self.infos[item_key(item)]
            title["episodes"] = None
        else:
            title["episodes"] = seasons(self._own_pictures(item, episodes or []))
            self._find_current(title)
            if title["ask"] and title["current"]:
                target, position = self.next_up(title)
                self.offer_resume(target, position)
            title["ask"] = False
        if title["waiting"]:
            title["waiting"] = False
            self.held = ("actions" if self.layout != "cinema" else "stage", 0)

    def _own_pictures(self, series, episodes):
        """Drop pictures that only repeat the cover of the series."""
        cover, seen = self.catalogue.logo_for(series), {}
        for item in episodes:
            seen[item.get("logo")] = seen.get(item.get("logo"), 0) + 1
        for item in episodes:
            if item.get("logo") and (item["logo"] == cover or seen[item["logo"]] > 1 and len(episodes) > 1):
                del item["logo"]
        return episodes

    def _find_current(self, title):
        """The episode to watch next, after opening the page and after each playback."""
        if not title or not title["episodes"]:
            return
        target, _ = self.next_up(title)
        before, title["current"] = title["current"], target
        if title["season"] not in title["episodes"] or before is not None and before["id"] != target["id"]:
            title["season"] = target.get("season", 1)
            self._to_top("episodes", "seasons")

    def next_up(self, title):
        item = title["item"]
        if item["kind"] != KIND_SERIES:
            row = self.watched(item)
            return item, row["position"] if row else 0
        groups = title["episodes"] or {}
        return resume_episode([episode for key in sorted(groups) for episode in groups[key]], self.history())

    def related(self, item):
        hidden, section = self.hidden()[item["kind"]], self.catalogue.section(item["kind"])
        if item["category"] in hidden:
            return []
        return self.memo(("related", item_key(item)), lambda: [
            row for row in section.groups.get(item["category"], [])[:31] if row["id"] != item["id"]][:30])

    def choose_season(self, number):
        self.opened["season"] = number
        self._to_top("episodes", "row/episodes-%d" % number)
        self.changed()

    def reload_episodes(self):
        self.opened.update(failed=False, waiting=True, ask=self.layout != "cinema")
        self._load_info(self.opened["item"])
        self.changed()

    def _leave_title(self):
        for title in [self.opened] + [title for title, _ in self.trail]:
            if title:
                self._forget_place("title/" + item_key(title["item"]))
        self.opened, self.trail = None, []

    def _forget_place(self, place):
        self.places.pop(place, None)
        self.returns.pop(place, None)
        for key in [key for key in self.cursors if key[0] == place]:
            del self.cursors[key]

    def close_title(self):
        self._forget_place(self.place)
        if self.trail:
            self.opened, self.held = self.trail.pop()
        else:
            self.opened, self.held = None, self.origin or (None, None)
        self.changed()

    # Playback

    def offer_resume(self, item, position=None):
        """Ask where to go on. False when there is nothing to go on with."""
        row, t = self.watched(item), self.t
        position = position if position is not None else row["position"] if row else 0
        if position < RESUME_FROM or row and row["duration"] and row["duration"] - position <= END_MARGIN:
            return False
        self.dialog(t("Wiedergabe fortsetzen?", "Resume playback?"), "%s · %s %s" % (
            self.item_name(item), t("Zuletzt gesehen bei", "Last watched at"), play_time(position)),
            [(self._resume_text(item, position, row), lambda: self.play(item, position), True)] + self._next_choice(item) + [
                (t("Von vorne anfangen", "Start from beginning"), lambda: self.play(item, 0), False),
                (t("Abbrechen", "Cancel"), None, False)])
        return True

    def _resume_text(self, item, position, row):
        t = self.t
        if item["kind"] != KIND_EPISODE or item.get("episode") is None:
            return t("Fortsetzen", "Resume")
        if row and row["duration"] > position:
            return t("Folge {episode} noch {minutes} Minuten anschauen", "Continue episode {episode}, {minutes} minutes left").format(
                episode=item["episode"], minutes=int((row["duration"] - position + 59) // 60))
        return t("Folge {episode} weiter anschauen", "Continue episode {episode}").format(episode=item["episode"])

    def _next_choice(self, item):
        """The button for the episode after this one, where there is one."""
        series, t = self.catalogue.series_for(item) if item["kind"] == KIND_EPISODE else None, self.t
        rows = series and self.episodes_of(series) or []
        place = next((place for place, row in enumerate(rows) if item_key(row) == item_key(item)), len(rows))
        if place + 1 >= len(rows):
            return []
        after = rows[place + 1]
        text = t("Folge {episode} anschauen", "Watch episode {episode}") if after.get("season") == item.get("season") else t(
            "Staffel {season} · Folge {episode} anschauen", "Watch season {season} · episode {episode}")
        return [(text.format(season=after.get("season", 1), episode=after.get("episode", 1)), lambda: self.play(after), False)]

    def play_title(self, item):
        if not self.offer_resume(item):
            self.play(item)

    play_episode = play_title

    def play_series(self):
        target, position = self.next_up(self.opened)
        if target and not self.offer_resume(target, position):
            self.play(target, position)

    def play_random(self):
        rows = [episode for group in self.opened["episodes"].values() for episode in group]
        self.play(random.choice(rows), untracked=True)

    def play_feature(self, item):
        if item["kind"] == KIND_VOD:
            self.play_title(item)
            return
        self._with_episodes(item, lambda rows: self._play_next(item, rows), lambda: self.open(item))

    def _play_next(self, series, rows):
        target, position = resume_episode(rows, self.history())
        if not target:
            self.open(series)
        elif not self.offer_resume(target, position):
            self.play(target, position)

    def episodes_of(self, series):
        """Episodes that were loaded before."""
        info = self.infos.get(item_key(series))
        return info[1] if info else None

    def _with_episodes(self, series, done, failed):
        rows = self.episodes_of(series)
        if rows:
            done(rows)
            return
        client = self.client
        self._submit(self.detail_jobs, lambda: client.load_episodes(series), done, lambda _: failed())

    def resume(self, item):
        """Go on with a title from the history. One that is finished leads to the next episode."""
        row = self.watched(item)
        position = row["position"] if row else 0
        finished = bool(position and row["duration"] and row["duration"] - position <= END_MARGIN)
        if finished and item["kind"] == KIND_EPISODE:
            series = self.catalogue.series_for(item)
            if series:
                self._with_episodes(series, lambda rows: self._play_next(series, rows), lambda: self.notice(self.t(
                    "Die nächste Folge konnte nicht geladen werden. Bitte erneut versuchen.",
                    "The next episode could not be loaded. Please try again.")))
                return
        if item["kind"] == KIND_SERIES:
            self.open(item)
        else:
            self.play(item, 0 if finished else position)

    def watch(self, item):
        """A channel first plays in the preview, a second OK opens it."""
        if self.preview and item_key(self.preview) == item_key(item) and not self.preview_error:
            self.fullscreen()
        else:
            self.play(item, fullscreen=False)

    def play(self, item, position=0, untracked=False, fullscreen=True):
        item = self.catalogue.resolve(item)
        if self._locked(item):
            self.stop_preview()
            self.authorize(lambda: self._play(item, position, untracked, fullscreen), item["name"])
        else:
            self._play(item, position, untracked, fullscreen)

    def _play(self, item, position, untracked, fullscreen):
        if item["kind"] == KIND_EPISODE and not item.get("url"):
            self._find_episode(item, position, untracked)
            return
        if not self.address(item):
            self.notice(self.t("Keine Stream-Adresse vorhanden.", "No stream address available."))
            return
        if item["kind"] == KIND_LIVE:
            self.note_live(item)
            if fullscreen:
                running = bool(self.preview) and item_key(self.preview) == item_key(item)
                self._open_player(item, 0, running, False)
                return
            self.preview, self.preview_error = item, ""
            types = self.player_types()
            self.fallbacks = types[1:]
            if self.start_service(item, types[0]):
                self.remember(item)
            else:
                self._preview_failed()
            self.changed()
        else:
            self.stop_preview()
            self._open_player(item, position if position >= RESUME_FROM else 0, False, untracked)

    def _find_episode(self, item, position, untracked):
        """The history keeps no addresses. Ask the provider for this episode again."""
        series = self.catalogue.series_for(item)

        def failed():
            self.notice(self.t("Folgen konnten nicht geladen werden.", "Could not load episodes."))

        def done(rows):
            match = next((row for row in rows if row["id"] == item["id"]), None)
            if match and match.get("url"):
                self._play(match, position, untracked, True)
            else:
                self.notice(self.t("Diese Folge ist nicht mehr verfügbar.", "This episode is no longer available."))
        if series:
            self._with_episodes(series, done, failed)
        else:
            done([])

    def note_live(self, item):
        """Key 0 returns to the channel before this one."""
        if not self.latest_live or self.latest_live["id"] != item["id"]:
            self.previous_live, self.latest_live = self.latest_live, item

    def remember(self, item, position=0, duration=0):
        try:
            self.store.remember(self.pid, item, position, duration)
        except (IOError, OSError):
            pass  # A full flash must not stop playback.
        self.invalidate()

    def address(self, item):
        return self.client.item_url(item) if self.client else ""

    def player_types(self):
        """The chosen player, and in automatic mode all others that may step in."""
        available = self.services()
        chosen = self.settings["player_type"]
        return [chosen] if chosen in available else available

    def start_service(self, item, player_type):
        try:
            reference = eServiceReference(player_type, 0, native(self.address(item)))
            reference.setName(native(item["name"]))
            self.session.nav.playService(reference)
            return True
        except Exception:
            return False

    def _preview_failed(self):
        if self.preview and self.execing:
            if self.fallbacks:
                self.start_service(self.preview, self.fallbacks.pop(0))
                return
            self.preview_error = self.t("Video kann nicht abgespielt werden. Codec, Format oder Netzwerkzugriff prüfen.",
                                        "Video cannot be played. Check codec, format, or network access.")
            self.changed()

    def stop_preview(self):
        if self.preview:
            self.preview, self.preview_error = None, ""
            self.session.nav.stopService()

    def fullscreen(self):
        if self.preview:
            self._open_player(self.preview, 0, not self.preview_error, False)

    def zap_list(self, item):
        """The channels that up and down go through. Locked ones are left out."""
        rows = self.titles(KIND_LIVE) if self.page == KIND_LIVE and not self.opened else []
        if not any(row["id"] == item["id"] for row in rows):
            hidden = self.hidden()[KIND_LIVE]
            rows = [row for row in self.catalogue.items(KIND_LIVE) if row["category"] not in hidden]
        return [row for row in rows if row["id"] == item["id"] or not self._locked(row)]

    def _open_player(self, item, position, running, untracked):
        self["video"].place(None)
        self.session.openWithCallback(self._player_closed, self.player_screen, self, item, position, running, untracked)

    def _player_closed(self, result=None):
        """result is (what to do, last title). Asked for are "list", "leave", "lock" or "live"."""
        action, item = result or (None, None)
        self.invalidate()
        live = item is not None and item["kind"] == KIND_LIVE
        if live and (action == "list" or action == "leave" and self.page == KIND_LIVE and not self.opened):
            if self.page != KIND_LIVE or self.opened or all(row["id"] != item["id"] for row in self.titles(KIND_LIVE)):
                self._leave_title()
                self.page, self.section = KIND_LIVE, None
                self.memory(KIND_LIVE).update(category="all", query="")
            self.preview, self.preview_error = item, ""
            places = [row["id"] for row in self.titles(KIND_LIVE)]
            self.held = ("titles", places.index(item["id"])) if item["id"] in places else ("categories", None)
        else:
            self.preview, self.preview_error = None, ""
            self.session.nav.stopService()
        self._find_current(self.opened)
        if action == "lock":
            self.manage_locks(item)
        elif action == "live":
            self.go(KIND_LIVE)
        self.render()

    def favorite(self, item):
        self._save(lambda: self.store.toggle_favorite(self.pid, item))
        self.changed()

    def forget(self, item):
        self._save(lambda: self.store.forget(self.pid, item))
        self.changed()

    # Parental lock

    def manage_locks(self, item=None):
        """Choose what needs the PIN. The first visit sets one."""
        if not self.store.has_pin():
            self.set_pin(lambda: self.show_locks(item))
        else:
            self.authorize(lambda: self.show_locks(item))

    def set_pin(self, done):
        def first(pin):
            def second(again):
                if again != pin:
                    self.ask_pin("new", first, error=self.t("PINs stimmen nicht überein. Bitte erneut einrichten.",
                                                            "PINs do not match. Please try again."))
                elif self._save(lambda: self.store.set_pin(pin)):
                    done()
            self.ask_pin("repeat", second)
        self.ask_pin("new", first)

    def show_locks(self, item=None, kind=None, query="", index=0):
        t = self.t
        if item and item["kind"] == KIND_EPISODE:
            item = self.subject(item)
        kind = kind or (item["kind"] if item and item["kind"] in AREAS else KIND_LIVE)
        names = {KIND_LIVE: t("Sender", "Channels"), KIND_VOD: t("Filme", "Movies"), KIND_SERIES: t("Serien", "Series")}
        section = self.catalogue.section(kind)
        rows = section.search(query) if query else section.items
        if item and item["kind"] == kind and not query:
            rows = [item] + [row for row in rows if row["id"] != item["id"]]

        def again(**changes):
            state = dict(item=item, kind=kind, query=query, index=self.modal["index"] if self.modal else index)
            state.update(changes)
            self.show_locks(**state)

        def turn_off():
            self.settings.pop("locks", None)
            self.store.set_setting("pin", {})

        def pick(place):
            if place == 0:
                self.modal = None
                self.set_pin(again)
            elif place == 1:
                if self._save(turn_off):
                    self.close_modal()
            elif place == 2:
                again(kind=AREAS[(AREAS.index(kind) + 1) % 3], query="")
            elif place == 3:
                self._keyboard(lambda text: again(query=to_text(text).strip(), index=4 if text else 3) if text is not None else None,
                               t("Inhalte suchen", "Search content"), query)
            elif self._save(lambda: self.store.toggle_lock(self.pid, rows[place - 4])):
                self.changed()

        def show(place):
            if place < 4:
                return (t("PIN ändern", "Change PIN"), t("Elternsperre ausschalten", "Turn off parental lock"),
                        names[kind] + "  ›", query or t("Inhalte suchen …", "Search content …"))[place], False
            locked = self._locked(rows[place - 4])
            return (t("Gesperrt · ", "Locked · ") if locked else t("Freigegeben · ", "Allowed · ")) + rows[place - 4]["name"], locked
        self.open_modal("list", title=t("Elternsperre", "Parental lock"), total=len(rows) + 4, row=show, pick=pick, index=index,
                        hint=t("Gesperrte Serien schützen alle Staffeln und Folgen.",
                               "Locked series protect all seasons and episodes."), width=1040,
                        cancel=t("Zurück / Abbrechen", "Back / Cancel"))

    # Settings

    def open_section(self, key):
        self.section, self.from_home = key, False
        self.draft, self.cache_cleared, self.update_note = None, False, ""
        self.tile = self.held
        self.held = ("options", None)
        self.changed()

    def close_section(self):
        self._cancel_download()
        self.section, self.draft = None, None
        if self.from_home:
            self.from_home = False
            if self.layout == "classic":
                self._back_home("profiles")
                return
        self.held = getattr(self, "tile", None) or ("tiles", None)
        self.changed()

    def _setting(self, key, value):
        if self._save(lambda: self.store.set_setting(key, value)):
            if key == "live_format" and self.client:
                self.client.live_format = self._live_format()
            if key == "layout":
                self.cursors, self.places, self.returns = {}, {}, {}
        self.changed()

    def _field(self, key, label, options, current=None, name=None):
        value = self.settings[key]
        shown = name or next((text for option, text in options if option == value), to_text(value))
        return {"type": "field", "key": key, "label": label, "value": shown,
                "action": lambda: self.choose(label, options, value, lambda chosen: self._setting(key, chosen))}

    def _check(self, key, label, enabled=True):
        on = bool(self.settings[key]) and enabled
        return {"type": "check", "key": key, "label": label, "on": on,
                "action": (lambda: self._setting(key, not on)) if enabled else None}

    def _choices(self, key, options):
        """Pick first, save afterwards."""
        current = self.settings[key]
        chosen = self.draft if self.draft is not None else current

        def pick(value):
            self.draft = value
            self.changed()

        def save():
            self._setting(key, chosen)
            self.close_section()
        rows = [{"type": "choice", "key": "choice/%s" % value, "label": label, "current": value == current,
                 "chosen": value == chosen, "action": lambda value=value: pick(value)} for value, label in options]
        return rows + [{"type": "primary", "key": "save", "label": self.t("Änderungen speichern", "Save changes"), "action": save}]

    def settings_rows(self):
        return getattr(self, "_section_" + self.section)()

    def _section_general(self):
        t = self.t
        rows = [
            self._field("layout", t("Oberfläche", "Interface layout"),
                        [("modern", "Modern"), ("classic", t("Klassisch", "Classic")), ("cinema", t("Kino", "Cinema"))]),
            self._field("language", t("App-Sprache", "App language"), LANGUAGES),
            self._check("watch_history", t("Fortsetzen und Wiedergabeverlauf", "Continue watching and watch history"))]
        rows.append(self._field("theme", t("Farbschema", "Appearance"),
                                [("blue", t("Blau", "Blue")), ("dark", t("Dunkel", "Dark")), ("light", t("Hell", "Light"))]))
        if self.layout == "cinema":
            rows.append({"type": "text", "muted": True, "text": t(
                "„Kino“ ist immer dunkel. Das Farbschema gilt für Modern und Klassisch.", "Cinema is always dark. The colour scheme applies to Modern and Classic.")})
        rows.append(self._field("density", t("Senderdichte", "Channel density"), [
            ("compact", t("Kompakt · 10 Sender", "Compact · 10 channels")),
            ("comfortable", t("Komfortabel · 8 Sender", "Comfortable · 8 channels"))]))
        return rows

    def _section_stream(self):
        t = self.t
        return [{"type": "text", "text": t("Gilt für Xtream-Live-TV. M3U verwendet das Format der Wiedergabeliste.",
                                           "Applies to Xtream live TV. M3U uses the playlist's stream format.")}] + self._choices(
            "live_format", [("ts", "MPEG-TS (.ts)"), ("m3u8", "HLS (.m3u8)")])

    def _section_clock(self):
        return self._choices("clock_format", [("H24", "24 h · 18:30"), ("H12", "12 h · 06:30 PM")])

    def _section_player(self):
        available = self.services()
        return self._choices("player_type", [(PLAYER_AUTO, self.t("Automatisch · empfohlen", "Automatic · recommended"))] + [
            row for row in PLAYERS if row[0] in available])

    def _section_playback(self):
        t = self.t
        return [
            self._field("aspect", t("Bildformat", "Aspect ratio"), [
                ("fit", t("Originalformat · einpassen", "Original · fit")),
                ("fill", t("Automatisches Seitenverhältnis", "Automatic aspect ratio")),
                ("stretch", t("Bildschirm ausfüllen · strecken", "Fill screen · stretch"))]),
            self._check("autoplay_last", t("Letzten Titel beim Start abspielen", "Open the last channel at startup"),
                        self.settings["watch_history"])]

    def _section_audio(self):
        t = self.t
        return [
            self._field("audio_language", t("Bevorzugte Audiosprache", "Preferred audio language"),
                        [(row["code"], t(row["de"], row["en"])) for row in AUDIO_LANGUAGES]),
            {"type": "text", "muted": True, "text": t(
                "Spuren hängen vom Stream ab und sind im Player auswählbar.", "Tracks depend on the stream and can be chosen in the player.")}]

    def _section_profiles(self):
        t, rows = self.t, []
        for profile in self.store.state["profiles"]:
            own = self.profile is not None and self.profile["id"] == profile["id"]
            rows.append({"type": "profile", "keys": ("select/" + profile["id"], "remove/" + profile["id"]),
                         "label": self.name_of(profile), "select": None if own else lambda profile=profile: self.connect(profile),
                         "remove": lambda profile=profile: self.ask_remove(profile)})
        rows.append({"type": "button", "key": "add", "label": t("Profil hinzufügen", "Add profile"), "action": self.new_profile})
        if self.profile:
            rows += [{"type": "button", "key": "sign-out", "label": t("Abmelden", "Sign out"), "action": self.sign_out},
                     {"type": "text", "small": True, "muted": True,
                      "text": t("Deine Zugangsdaten bleiben gespeichert.", "Your credentials stay saved.")}]
        return rows

    def _section_parental(self):
        t, active = self.t, self.store.has_pin()
        return [{"type": "text", "text": t("Aktiv · gesperrte Inhalte benötigen die Eltern-PIN",
                                           "Active · locked content requires the parental PIN") if active else
                 t("Vierstellige PIN für Sender, Filme und Serien einrichten",
                   "Set up a four-digit PIN for channels, movies and series")},
                {"type": "button", "key": "locks", "label": t("Elternsperre verwalten", "Manage parental lock") if active else
                 t("Eltern-PIN einrichten", "Set up parental PIN"), "action": self.manage_locks}]

    def _section_cache(self):
        t = self.t
        rows = [{"type": "text", "text": t("Temporäre Programmdaten und Episodeninfos leeren?",
                                           "Clear temporary programme data and episode details?")},
                {"type": "text", "muted": True, "text": t("Profile, Favoriten und Verlauf bleiben erhalten.",
                                                          "Profiles, favourites and history are kept.")},
                {"type": "button", "key": "clear", "label": t("Jetzt leeren", "Clear now"), "action": self._clear_cache}]
        if self.cache_cleared:
            rows.append({"type": "text", "text": self.cache_cleared})
        return rows

    def _clear_cache(self):
        self._clear_programme()

        def done(ok):
            self.cache_cleared = self.t("Cache geleert.", "Cache cleared.") if ok else self.t(
                "Bild-Zwischenspeicher konnte nicht geleert werden.", "Could not clear the image cache.")
            self.changed()
        self.art.clear(done)

    def _section_advanced(self):
        t = self.t
        seconds = [(value, t("{n} Sekunden", "{n} seconds").format(n=value)) for value in (10, 20, 40, 60)]
        value = self.settings["timeout_seconds"]
        rows = [self._field("timeout_seconds", t("Zeitlimit", "Timeout"), seconds,
                            name=t("{n} Sekunden", "{n} seconds").format(n=value))]
        if self.profile:
            rows.append({"type": "button", "key": "hide", "label": t("Kategorien ausblenden", "Hide categories"),
                         "action": self._pick_hidden})
        return rows

    def _pick_hidden(self):
        self.choose(self.t("Kategorien ausblenden", "Hide categories"),
                    [(kind, self.t(*TITLES[kind])) for kind in AREAS], None, self._edit_hidden)

    def _edit_hidden(self, kind):
        rows = self.catalogue.categories(kind)

        def pick(place):
            self._save(lambda: self.store.toggle_category(self.pid, kind, rows[place]["id"]))
            self.changed()
        self.open_modal("list", title=self.t(*TITLES[kind]), total=len(rows), pick=pick,
                        row=lambda place: (rows[place]["name"], rows[place]["id"] not in self.hidden()[kind]),
                        hint=self.t("✓ Sichtbar · OK blendet die Kategorie ein oder aus", "✓ Visible · OK shows or hides the category"),
                        cancel=self.t("Fertig", "Done"))

    # Updates

    def _section_updates(self):
        t = self.t
        rows = []
        if install_update.opkg_path():
            rows += [self._check("auto_update_check", t("Automatische Updates", "Automatic updates")),
                     {"type": "button", "key": "check", "label": t("App-Update prüfen und installieren",
                                                                    "Check for and install app update"), "action": self._check_update}]
        else:
            rows.append({"type": "text", "text": t("Updates findest du auf GitHub.", "Updates are available on GitHub.") +
                         " " + updater.RELEASES_PAGE})
        if self.update_note:
            rows.append({"type": "text", "text": self.update_note})
        return rows

    def _note(self, text):
        self.update_note = text
        self.changed()

    def _check_update(self, automatic=False):
        t = self.t
        if self.update_jobs.has_pending() or install_update.active or install_update.restart_needed or self.update_download:
            return
        if automatic:
            try:
                self.store.set_setting("last_update_check", int(time.time()))
            except (IOError, OSError):
                return
        else:
            self._note(t("Version wird geprüft …", "Checking version …"))

        def loaded(offer):
            self.update_offer = offer
            if offer:
                self._offer_update(offer)
            elif not automatic:
                self._note(t("Du verwendest die aktuelle Version.", "You are using the current version."))

        def failed(error):
            if not automatic:
                self._note(self._update_error(error))
        self._submit(self.update_jobs, updater.check, loaded, failed)

    def _offer_update(self, offer):
        """Ask before anything is installed. A film or an open dialog is not interrupted."""
        t = self.t
        self.update_note = t("Update {version} verfügbar.", "Update {version} available.").format(
            version=updater.version_label(offer["version"]))
        if not self.modal and self.page not in ("loading", "form"):
            self.dialog(self.update_note, t("Update herunterladen und installieren?", "Download and install update?"), [
                (t("Installieren", "Install"), self._download_update, True), (t("Später", "Later"), None, False)])

    def _update_error(self, error):
        messages = {
            "network": self.t("GitHub ist nicht erreichbar.", "GitHub is unreachable."),
            "limit": self.t("GitHub-Abfragegrenze erreicht. Versuche es später erneut.", "GitHub rate limit reached. Try again later."),
            "size": self.t("Die Paketgröße stimmt nicht.", "The package size does not match."),
            "checksum": self.t("Die Prüfsumme stimmt nicht.", "The checksum does not match."),
            "digest": self.t("GitHub liefert keine gültige Prüfsumme.", "GitHub did not provide a valid checksum."),
            "space": self.t("Zu wenig Speicherplatz für das Update.", "Not enough space for the update."),
            "url": self.t("Die Download-Adresse ist ungültig.", "The download address is invalid."),
        }
        return messages.get(getattr(error, "code", None),
                            self.t("Das Update konnte nicht gelesen werden.", "Could not read the update."))

    def _download_update(self):
        if self.update_download or not self.update_offer:
            return
        if self.section != "updates":
            if self.page not in ("home", "settings"):
                self.go("settings")
            self.page = "settings"
            self.open_section("updates")
        job = self.update_download = updater.DownloadJob(self.update_offer)
        self._note(self.t("Lade Update …", "Downloading update …"))

        def downloaded(_result):
            if self.update_download is not job:
                job.cancel()
                return
            self.update_download = None
            path, executable = job.take(), install_update.opkg_path()
            if not path or not executable or install_update.active:
                updater.discard(path)
                self._note(self.t("Installation konnte nicht gestartet werden.", "Could not start installation."))
                return
            self.update_install = install_update.Installation(path, self._update_installed)
            self._note(self.t("Installiere Update …", "Installing update …"))
            self.update_install.start(executable)

        def failed(error):
            if self.update_download is job:
                self.update_download = None
                self._note(self._update_error(error))
        self._submit(self.update_jobs, job.work, downloaded, failed)

    def _cancel_download(self):
        if self.update_download:
            self.update_download.cancel()
            self.update_download = None
            self.update_note = ""

    def _update_installed(self, result):
        self.update_install = None
        if result == 0:
            self.update_offer = None
            self.update_note = self.t("Update installiert.", "Update installed.")
        else:
            self.update_note = self.t("Installation fehlgeschlagen (opkg: {code}).",
                                      "Installation failed (opkg: {code}).").format(code=result)
        self.changed()
        self._prompt_update_restart()

    def _prompt_update_restart(self):
        if self.execing and install_update.restart_needed and not self.update_restart_prompted:
            self.update_restart_prompted = True
            self.dialog(self.t("Update installiert.", "Update installed."),
                        self.t("Bedienoberfläche jetzt neu starten?", "Restart the interface now?"), [
                            (self.t("Neu starten", "Restart"), self._restart_gui, True),
                            (self.t("Später", "Later"), None, False)])

    def _restart_gui(self):
        from Screens.Standby import TryQuitMainloop
        self.session.open(TryQuitMainloop, 3)
