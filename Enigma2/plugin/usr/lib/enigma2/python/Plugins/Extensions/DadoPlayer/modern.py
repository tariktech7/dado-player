# -*- coding: utf-8 -*-
"""Remote-controlled fullscreen Enigma2 browser."""
from __future__ import unicode_literals

import glob
import os
import time
import uuid
from itertools import islice

from enigma import eTimer
from Components.ActionMap import ActionMap
from Components.Input import Input
from Screens.InputBox import InputBox
from Screens.MessageBox import MessageBox
from Screens.Screen import Screen
try:
    from Screens.VirtualKeyBoard import VirtualKeyboard
except ImportError:
    from Screens.VirtualKeyBoard import VirtualKeyBoard as VirtualKeyboard

from .artwork import ImageFiles
from . import install_update, updater
from .async_jobs import AsyncJobs
from .canvas_ui import Artwork, Canvas
from .catalog_ui import AREAS, START_VIEWS, Catalogue, adjacent, epg_summary, page, seasons
from .client import IptvClient, normalize_host_url, normalize_http_url, parse_access_file
from .compat import to_text
from .models import KIND_EPISODE, KIND_LIVE, KIND_SERIES, KIND_VOD, PLAYER_GSTREAMER
from .models import PLAYER_EXTEPLAYER3, PLAYER_GSTPLAYER, PROFILE_M3U, PROFILE_XTREAM
from .models import ProviderError, custom_profile_name, item_key, make_profile
from .presentation import LANGUAGES, NAV, SECTIONS, VERSION, compose, translate
from .skins import skin

PLAYER_TYPES = ((PLAYER_GSTREAMER, "GStreamer (4097)"), (PLAYER_GSTPLAYER, "GstPlayer (5001)"),
                (PLAYER_EXTEPLAYER3, "exteplayer3 (5002)"))
SETTINGS = ("general", "stream", "player", "playback", "profiles", "parental", "cache", "updates")
TITLES = {key: (de, en) for key, _, de, en in NAV}
LIST_VIEWS = AREAS + ("history", "favorites", "search")

try:
    from . import classic
except ImportError:
    classic = None


class ModernScreen(Screen):
    def __init__(self, session, store, fhd, services, player, access_files):
        self.skin = skin(fhd)
        Screen.__init__(self, session)
        self.store = store
        self.store.load()
        self.fhd = fhd
        self.services = services
        self.player_screen = player
        self.access_files = access_files
        self.jobs = AsyncJobs()
        self.detail_jobs = AsyncJobs()
        self.epg_jobs = AsyncJobs()
        self.art_jobs = AsyncJobs()
        self.episode_art_jobs = AsyncJobs()
        self.update_jobs = AsyncJobs()
        self.update_offer = None
        self.update_note = ""
        self.update_download = None
        self.update_install = None
        self.update_restart_prompted = False
        self.update_start_checked = False
        self["canvas"] = Canvas()
        self.art = Artwork(self, ImageFiles(os.path.join(os.path.dirname(store.path), "dado_player_art")))
        self.timer = eTimer()
        self.epg_timer = eTimer()
        self.connection = self._timer(self.timer, self._drain)
        self.epg_connection = self._timer(self.epg_timer, self._fetch_epg)
        self.onFirstExecBegin.append(self._start)
        self.onShown.append(self._on_shown)
        self.onClose.append(self._close)
        self.profile = None
        self.client = None
        self.catalogue = None
        self.stack = []
        self.view = "login"
        self.payload = None
        self.focus = ("row", 0)
        self.number = 0
        self.home_rail_offset = 0
        self.cat_number = 0
        self.category = "all"
        self.query = ""
        self.status = ""
        self.rows = []
        self.targets = []
        self.slice = []
        self.selection_cache = (None, [])
        self.favorite_cache = (None, set())
        self.home_cache = (None, None)
        self.filter_revision = 0
        self.epg = {}
        self.epg_key = None
        self.episode_groups = {}
        self.season = None
        self.draft = {}
        self.pin_tries = 0
        self.pin_after = 0
        self.busy = False
        self.connecting_id = None
        self["actions"] = ActionMap(
            ["OkCancelActions", "DirectionActions", "ColorActions", "MenuActions",
             "ChannelSelectEPGActions", "InfoActions"],
            {"ok": self.activate, "cancel": self.back, "close": self.back, "menu": self.context,
             "left": lambda: self.move(-1, 0), "right": lambda: self.move(1, 0),
             "up": lambda: self.move(0, -1), "down": lambda: self.move(0, 1),
             "red": self.red, "green": self.green, "yellow": self.yellow, "blue": self.blue,
             "chplus": lambda: self.turn_page(1), "chminus": lambda: self.turn_page(-1),
             "info": self.info, "showEPGList": self.info}, -2)

    @staticmethod
    def _timer(timer, callback):
        if hasattr(timer, "timeout") and hasattr(timer.timeout, "connect"):
            return timer.timeout.connect(callback)
        timer.callback.append(callback)
        return None

    @property
    def settings(self):
        return self.store.state["settings"]

    @property
    def pid(self):
        return self.profile["id"] if self.profile else None

    @property
    def classic_layout(self):
        return classic is not None and self.settings.get("layout") == "classic"

    def t(self, de, en):
        return translate(self.settings["language"], de, en)

    def title(self, key):
        return self.t(*TITLES[key])

    def _start(self):
        profile = self.store.startup_profile()
        if profile:
            self.connect(profile)
        else:
            self.render()

    def _on_shown(self):
        if self.epg_key not in self.epg:
            self.epg_key = None
        self._refresh_focus()
        self._prompt_update_restart()
        if not self.update_start_checked and self.execing:
            self.update_start_checked = True
            if install_update.opkg_path() and updater.auto_due(self.settings, time.time()):
                self._check_update(automatic=True)

    def _close(self):
        self._cancel_download()
        if self.update_install:
            self.update_install.notify = None
        self.timer.stop()
        self.epg_timer.stop()
        self.art.close()
        for jobs in (self.jobs, self.detail_jobs, self.epg_jobs, self.art_jobs, self.episode_art_jobs, self.update_jobs):
            jobs.cancel_all()

    def _submit(self, jobs, work, done, failed):
        jobs.submit(work, done, failed)
        self.timer.start(100, False)

    def _submit_art(self, work, done, failed):
        self._submit(self.art_jobs, work, done, failed)

    def _drain(self):
        # A callback may open a dialog. Leave the remaining jobs queued until
        # the parent is executing again, including jobs from the same timer tick.
        if not self.execing:
            return
        jobs = (self.jobs, self.detail_jobs, self.epg_jobs, self.art_jobs, self.episode_art_jobs, self.update_jobs)
        for queue in jobs:
            queue.drain(lambda: self.execing)
        if not any(queue.has_pending() for queue in jobs):
            self.timer.stop()

    def message(self, text, error=False):
        if self.execing:
            self.session.open(MessageBox, text, MessageBox.TYPE_ERROR if error else MessageBox.TYPE_INFO)

    def confirm(self, text, accepted, label=None, default=False):
        if self.execing:
            choices = {"list": [(label, True), (self.t("Abbrechen", "Cancel"), False)]} if label else {}
            self.session.openWithCallback(lambda ok: accepted() if ok else None,
                                          MessageBox, text, MessageBox.TYPE_YESNO, default=default, **choices)

    def _change(self, view, payload=None, remember=True):
        self._cancel_download()
        if remember:
            self.stack.append((self.view, self.payload, self.focus, self.number, self.cat_number,
                               self.category, self.query, self.season, self.episode_groups, self.home_rail_offset))
        self.view, self.payload = view, payload
        if view == "detail":
            self.focus = ("action", 0)
        elif view not in LIST_VIEWS + ("home",):
            self.focus = ("row", 0)
        elif self.classic_layout:
            self.focus = ("nav", "live") if view == "home" else ("item", 0)
        else:
            self.focus = ("nav", view)
        self.number = self.cat_number = 0
        self.category, self.query = "all", ""
        self.season, self.episode_groups = None, {}
        self.home_rail_offset = 0
        self.status = ""
        self._refresh_focus()

    def back(self):
        self._cancel_download()
        if self.view == "detail":
            self.detail_jobs.cancel_all()
        if self.stack:
            (self.view, self.payload, self.focus, self.number, self.cat_number,
             self.category, self.query, self.season, self.episode_groups, self.home_rail_offset) = self.stack.pop()
            self.status = ""
            self._refresh_focus()
        elif self.profile and self.view != "home":
            previous = self.view
            self._change("home", remember=False)
            if self.classic_layout and ("nav", previous) in dict(self.targets):
                self.focus = ("nav", previous)
                self.render()
        else:
            self.confirm(self.t("Dado Player beenden?", "Quit Dado Player?"), self.close, default=True)

    def connect(self, profile):
        self.jobs.cancel_all()
        self.status = self.t("Verbinde…", "Connecting…")
        self.busy = True
        self.connecting_id = profile["id"]
        self.render()
        client = IptvClient(profile, timeout_seconds=self.settings["timeout_seconds"],
                            live_format=self.settings["live_format"])

        def work():
            return Catalogue(client.load_catalog())

        def done(catalogue):
            self.busy = False
            self.connecting_id = None
            current = client.upgraded_profile or profile
            if not self._save(lambda: self.store.upsert_profile(current)):
                return
            self.profile, self.client, self.catalogue = current, client, catalogue
            self.epg_jobs.cancel_all()
            self.detail_jobs.cancel_all()
            self.episode_art_jobs.cancel_all()
            self.epg.clear()
            self.epg_key = None
            self.filter_revision += 1
            self.draft.clear()
            start = self.settings["start_view"]
            self.stack = []
            self._change(start if start in START_VIEWS else "home", remember=False)
            if catalogue.data["issues"]:
                self.status = self.t("Einige Bereiche konnten nicht geladen werden.",
                                     "Some sections could not be loaded.")
                self.render()

        def fail(_exc):
            self.busy = False
            self.connecting_id = None
            self.status = self.t("Anmeldung fehlgeschlagen. Prüfe deine Eingaben und versuche es erneut.",
                                 "Sign-in failed. Check your details and try again.")
            self.render()

        self._submit(self.jobs, work, done, fail)

    def _save(self, action):
        try:
            action()
        except (IOError, OSError):
            self.store.load()
            self.status = self.t("Speichern fehlgeschlagen.", "Could not save.")
            self.render()
            return False
        return True

    def _sign_out(self, persist=True):
        if persist and not self._save(self.store.sign_out):
            return
        for jobs in (self.jobs, self.detail_jobs, self.epg_jobs, self.episode_art_jobs):
            jobs.cancel_all()
        self.epg_timer.stop()
        self.epg_key = None
        self.epg.clear()
        self.profile = self.client = self.catalogue = None
        self.busy = False
        self.connecting_id = None
        self.draft.clear()
        self.stack = []
        self.filter_revision += 1
        self._change("login", remember=False)

    def _remove(self, profile):
        name = self._profile_name(profile)
        def remove():
            active = self.pid == profile["id"]
            if self._save(lambda: self.store.remove_profile(profile["id"])):
                if self.connecting_id == profile["id"]:
                    self.jobs.cancel_all()
                    self.connecting_id = None
                    self.busy = False
                if active or self.view == "login":
                    self._sign_out(False)
                else:
                    self.render()
        self.confirm(self.t("Profil {name} entfernen?", "Remove profile {name}?").format(name=name) +
                     "\n" + self.t("Die Zugangsdaten werden von diesem Gerät gelöscht. Du musst sie danach neu eingeben.",
                                    "The sign-in details will be deleted from this device. You’ll need to enter them again."),
                     lambda: self._authorize(remove), self.t("Entfernen", "Remove"))

    def _keyboard(self, callback, title, initial=""):
        if self.execing:
            self.session.openWithCallback(callback, VirtualKeyboard, title=title, text=initial)

    def _new_profile(self, kind):
        if kind == PROFILE_M3U:
            def got_url(value):
                if not value:
                    return
                self.draft["m3u"] = value
                try:
                    url = normalize_http_url(value)
                except ProviderError:
                    self.message(self.t("Ungültige Adresse.", "Invalid address."), True)
                    return
                self.connect(make_profile(uuid.uuid4().hex, "", kind, m3u_url=url))
            self._keyboard(got_url, self.t("M3U-Adresse", "M3U address"), self.draft.get("m3u", ""))
            return

        def got_host(value):
            if not value:
                return
            self.draft["host"] = value
            try:
                host = normalize_host_url(value)
            except ProviderError:
                self.message(self.t("Ungültige Adresse.", "Invalid address."), True)
                return

            def got_user(user):
                if not user:
                    return
                self.draft["user"] = user

                def got_password(password):
                    if not password:
                        return
                    self.draft["pass"] = password
                    self.connect(make_profile(uuid.uuid4().hex, "", kind, host, user, password))
                self._keyboard(got_password, self.t("Passwort", "Password"), self.draft.get("pass", ""))
            self._keyboard(got_user, self.t("Benutzername", "Username"), self.draft.get("user", ""))
        self._keyboard(got_host, self.t("Serveradresse", "Server address"), self.draft.get("host", ""))

    def _read_access(self):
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
                self.message(self.t("Keine Datei dado.txt gefunden.", "No dado.txt file found."))
        self._submit(self.jobs, work, done,
                     lambda _: self.message(self.t("dado.txt konnte nicht gelesen werden.", "Could not read dado.txt."), True))

    def _profiles(self):
        rows = []
        for profile in self.store.saved_profiles():
            name = self._profile_name(profile)
            if self.pid != profile["id"]:
                rows.append((name + "  ›", lambda p=profile: self.connect(p)))
            else:
                rows.append((name + "  ✓", None))
            rows.append((self.t("Entfernen", "Remove") + " · " + name,
                         lambda p=profile: self._remove(p)))
        if self.profile:
            rows.append((self.t("Abmelden", "Sign out") + " · " +
                         self.t("Deine Zugangsdaten bleiben gespeichert.", "Your sign-in details stay saved."),
                         self._sign_out))
        return rows + [
            (self.t("Xtream-Profil hinzufügen", "Add Xtream profile"), lambda: self._authorize(lambda: self._new_profile(PROFILE_XTREAM))),
            (self.t("M3U-Profil hinzufügen", "Add M3U profile"), lambda: self._authorize(lambda: self._new_profile(PROFILE_M3U))),
            (self.t("Zugang aus dado.txt laden", "Load sign-in details from dado.txt"), lambda: self._authorize(self._read_access)),
        ]

    def _profile_name(self, profile):
        label = custom_profile_name(profile)
        if label:
            return label
        label = self.t("Mein Profil", "My profile")
        saved = self.store.state["profiles"]
        if len(saved) > 1:
            number = next((index for index, row in enumerate(saved, 1) if row["id"] == profile["id"]), len(saved)+1)
            label += " %d" % number
        return label

    def _setting(self, key, value):
        if self._save(lambda: self.store.set_setting(key, value)):
            self.status = ""
            if key == "layout":
                self.focus = ("row", 0)
            self.render()

    def _option(self, label, setting, values):
        def apply(value):
            self.back()
            self._setting(setting, value)
        current = self.settings[setting]
        self._change("context", (label, [(name + ("  ✓" if current == value else ""),
                                          lambda v=value: apply(v)) for value, name in values]))

    def _group(self, key):
        for section in SECTIONS:
            if section["id"] == key:
                return self.t(section["de"], section["en"])
        return self.t("Info", "About")

    def _update_rows(self):
        rows = [(self.t("Installierte Version", "Installed version") + " · " + VERSION, None)]
        if not install_update.opkg_path():
            return rows + [(self.t("Updates findest du auf GitHub.", "Updates are available on GitHub.") +
                            " · " + updater.RELEASES_PAGE, None)]
        rows.append((self.t("Nach Updates suchen", "Check for updates"), self._check_update))
        automatic = self.settings["auto_update_check"]
        rows.append((self.t("Automatisch suchen", "Check automatically") + " · " +
                     (self.t("An", "On") if automatic else self.t("Aus", "Off")),
                     lambda: self._setting("auto_update_check", not automatic)))
        if self.update_offer and not install_update.active and not install_update.restart_needed and not self.update_download:
            rows.append((self.t("Update {version} installieren", "Install update {version}").format(
                version=self.update_offer["version"]), self._confirm_update))
        if self.update_note:
            rows.append((self.update_note, None))
        return rows

    def _check_update(self, automatic=False):
        if self.update_jobs.has_pending() or install_update.active or install_update.restart_needed or not self.execing:
            return
        if automatic:
            try:
                self.store.set_setting("last_update_check", int(time.time()))
            except (IOError, OSError):
                return
        else:
            self.update_note = self.t("Suche nach Updates…", "Checking for updates…")
            self.render()

        def loaded(offer):
            self.update_offer = offer
            if offer:
                self.update_note = self.t("Update {version} verfügbar.", "Update {version} available.").format(
                    version=offer["version"])
            elif not automatic:
                self.update_note = self.t("Dado Player ist aktuell.", "Dado Player is up to date.")
            self.render()

        def failed(error):
            if not automatic:
                self.update_note = self._update_error(error)
                self.render()
        self._submit(self.update_jobs, updater.check, loaded, failed)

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

    def _confirm_update(self):
        if self.update_offer:
            self.confirm(self.t("Update herunterladen und installieren?", "Download and install update?"),
                         self._download_update)

    def _download_update(self):
        if not self.execing or self.view != "setting" or self.payload != "updates" or self.update_download:
            return
        job = updater.DownloadJob(self.update_offer)
        self.update_download = job
        self.update_note = self.t("Lade Update…", "Downloading update…")
        self.render()

        def downloaded(_result):
            if self.update_download is not job:
                job.cancel()
                return
            self.update_download = None
            path = job.take()
            executable = install_update.opkg_path()
            if not path or not executable or install_update.active:
                updater.discard(path)
                self.update_note = self.t("Installation konnte nicht gestartet werden.", "Could not start installation.")
                self.render()
                return
            self.update_note = self.t("Installiere Update…", "Installing update…")
            self.update_install = install_update.Installation(path, self._update_installed)
            self.render()
            self.update_install.start(executable)

        def failed(error):
            if self.update_download is job:
                self.update_download = None
                self.update_note = self._update_error(error)
                self.render()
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
        if self.execing:
            self.render()
            self._prompt_update_restart()

    def _prompt_update_restart(self):
        if self.execing and install_update.restart_needed and not self.update_restart_prompted:
            self.update_restart_prompted = True
            self.confirm(self.t("Update installiert. Bedienoberfläche jetzt neu starten?",
                                "Update installed. Restart the interface now?"), self._restart_gui, default=True)

    def _restart_gui(self):
        from Screens.Standby import TryQuitMainloop
        self.session.open(TryQuitMainloop, 3)

    def _settings_rows(self, section):
        if section == "general":
            rows = [
                (self.t("Sprache", "Language"), lambda: self._option(self.t("Sprache", "Language"), "language", LANGUAGES)),
                (self.t("Startansicht", "Start view"), lambda: self._option(self.t("Startansicht", "Start view"),
                    "start_view", [(key, self.title(key)) for key in START_VIEWS])),
            ]
            if classic is not None:
                rows.append((self.t("Layout", "Layout"), lambda: self._option(
                    self.t("Layout", "Layout"), "layout",
                    (("modern", "Modern"), ("classic", self.t("Klassisch", "Classic"))))))
            if self.profile:
                rows.append((self.t("Kategorien ausblenden", "Hide categories"), self._pick_hidden))
            return rows
        if section == "stream":
            return [(self.t("Live-Format", "Live format") + " · " + self.settings["live_format"].upper(),
                     lambda: self._option(self.t("Live-Format", "Live format"), "live_format",
                                          (("ts", "MPEG-TS"), ("m3u8", "HLS"))))]
        if section == "player":
            types = self.services()
            return [(self.t("Player / Dienstart", "Player / service type"),
                     lambda: self._option(self.t("Player / Dienstart", "Player / service type"),
                                          "player_type", [(value, name) for value, name in PLAYER_TYPES if value in types]))]
        if section == "playback":
            return [(self.t("Verlauf leeren", "Clear watch history"), self._clear_history)] if self.profile else []
        if section == "parental":
            rows = [(self.t("PIN ändern", "Change PIN") if self.store.has_pin() else
                     self.t("PIN festlegen", "Set PIN"), self._change_pin)]
            if self.store.has_pin():
                rows.append((self.t("PIN entfernen", "Remove PIN"), lambda: self._authorize(
                    lambda: self.confirm(self.t("PIN entfernen?", "Remove PIN?"), self._remove_pin))))
            return rows
        if section == "cache":
            return [(self.t("Bild-Zwischenspeicher leeren", "Clear image cache"),
                     lambda: self.confirm(self.t("Bild-Zwischenspeicher leeren?", "Clear image cache?"),
                                          self._clear_images))]
        if section == "updates":
            return self._update_rows()
        return [("Dado Player " + VERSION, lambda: self.info())]

    def _settings_main(self):
        rows = []
        for key in SETTINGS:
            if key == "playback" and not self.profile:
                continue
            action = (lambda: self._change("profiles")) if key == "profiles" else (
                lambda group=key: self._change("setting", group))
            rows.append((self._group(key), action))
        return rows + [(self._group("about"), lambda: self._change("setting", "about"))]

    def _pick_hidden(self):
        if not self.catalogue:
            self.message(self.t("Melde dich zuerst an.", "Sign in first."))
            return
        self._change("context", (self.t("Kategorien ausblenden", "Hide categories"),
                                [(self.title(kind), lambda value=kind: self._edit_hidden(value)) for kind in AREAS]))

    def _edit_hidden(self, kind):
        self._change("visibility", kind)

    def _hidden_rows(self, kind, categories):
        hidden = self.store.hidden(self.pid, kind)
        rows = []
        for category in categories:
            key = category["id"]
            status = self.t("Ausgeblendet", "Hidden") if key in hidden else self.t("Sichtbar", "Visible")
            rows.append((category["name"] + " · " + status, lambda value=key: self._toggle_hidden(kind, value)))
        return rows

    def _toggle_hidden(self, kind, key):
        if self._save(lambda: self.store.toggle_category(self.pid, kind, key)):
            self.filter_revision += 1
            self.render()

    def _clear_history(self):
        def clear():
            if self._save(lambda: self.store.clear_history(self.pid)):
                self.filter_revision += 1
                self.status = self.t("Verlauf geleert.", "Watch history cleared.")
                self.render()
        self.confirm(self.t("Verlauf leeren?", "Clear watch history?"), clear)

    def _clear_images(self):
        def done(ok):
            self.status = (self.t("Bild-Zwischenspeicher geleert.", "Image cache cleared.") if ok else
                           self.t("Bild-Zwischenspeicher konnte nicht geleert werden.", "Could not clear the image cache."))
            self.render()
        self.art.clear(done)

    def _pin_input(self, title, callback):
        if self.execing:
            self.session.openWithCallback(callback, InputBox, title=title, text="    ",
                                          maxSize=True, type=Input.PIN)

    def _authorize(self, callback):
        if not self.store.has_pin():
            callback()
            return
        if time.time() < self.pin_after:
            self.message(self.t("Warte 30 Sekunden und versuche es erneut.", "Wait 30 seconds and try again."))
            return

        def check(value):
            if value is None:
                return
            if self.store.verify_pin(value):
                self.pin_tries = 0
                callback()
            else:
                self.pin_tries += 1
                if self.pin_tries >= 3:
                    self.pin_after = time.time() + 30
                    self.pin_tries = 0
                self.message(self.t("Falsche PIN.", "Incorrect PIN."), True)
        self._pin_input(self.t("PIN eingeben", "Enter PIN"), check)

    def _change_pin(self):
        def ask():
            def entered(value):
                if value is None:
                    return
                if len(value) != 4 or any(ch not in "0123456789" for ch in value):
                    self.message(self.t("Gib vier Ziffern ein.", "Enter four digits."), True)
                    return

                def again(check):
                    if check is None:
                        return
                    if value == check:
                        self._save(lambda: self.store.set_pin(value))
                        self.render()
                    else:
                        self.message(self.t("Die PINs stimmen nicht überein.", "The PINs do not match."), True)
                self._pin_input(self.t("PIN wiederholen", "Repeat PIN"), again)
            self._pin_input(self.t("Neue PIN", "New PIN"), entered)
        self._authorize(ask)

    def _remove_pin(self):
        def remove():
            self.settings.pop("locks", None)
            self.store.set_setting("pin", {})
        self._save(remove)
        self.render()

    def _toggle_lock(self, item):
        if not self.store.has_pin():
            self.message(self.t("Lege zuerst eine PIN fest.", "Set a PIN first."))
            return
        self._authorize(lambda: self._lock_authorized(item))

    def _lock_authorized(self, item):
        self._save(lambda: self.store.toggle_lock(self.pid, item))
        self.render()

    def _hidden(self):
        return {kind: self.store.hidden(self.pid, kind) for kind in AREAS}

    def _available(self, item, hidden):
        kind = KIND_SERIES if item["kind"] == KIND_EPISODE else item["kind"]
        return item.get("category") not in hidden.get(kind, ())

    def _saved_items(self, name):
        if name == "favorites":
            return [self.catalogue.resolve(item) for item in self.store.favorites_for(self.pid)]
        return [self.catalogue.resolve(row["item"]) for row in self.store.history_for(self.pid) if row.get("item")]

    def _browse_data(self):
        view = self.view
        if view in AREAS and self.category in self.store.hidden(self.pid, view):
            self.category = "all"
        selected = self.category
        key = (view, selected, self.query, self.filter_revision, self.settings["language"])
        if key == self.selection_cache[0]:
            return self.selection_cache[1]
        hidden = self._hidden()
        categories = [("all", self.t("Alle Sender", "All channels") if view == KIND_LIVE else
                       self.t("Alle Titel", "All titles"))]
        source = None
        kinds = AREAS + (KIND_EPISODE,)
        if view in AREAS:
            kinds = (view,)
            categories.append(("favorites", self.title("favorites")))
            categories += [(row["id"], row["name"]) for row in self.catalogue.data["categories"][view]
                           if row["id"] not in hidden[view] and row["id"] not in ("all", "favorites")]
        else:
            categories += [(kind, self.title(kind)) for kind in AREAS]
        filtering = selected
        if view in ("favorites", "history") or selected == "favorites":
            source = self._saved_items("favorites" if selected == "favorites" else view)
            source = [item for item in source if self._available(item, hidden)]
            filtering = "all"
        if view not in AREAS and selected in AREAS:
            kinds = (selected, KIND_EPISODE) if selected == KIND_SERIES else (selected,)
            filtering = "all"
        data = categories, self.catalogue.select(kinds, filtering, hidden, self.query, source)
        self.selection_cache = key, data
        return data

    def _home(self, state):
        if self.home_cache[0] != self.filter_revision:
            hidden = self._hidden()
            history = [row for row in self.store.history_for(self.pid)
                       if row.get("item") and self._available(self.catalogue.resolve(row["item"]), hidden)]
            saved = self._saved_items("favorites")
            favorites = [item for item in saved if self._available(item, hidden)]
            recent = [self.catalogue.resolve(row["item"]) for row in history]
            watching = next((row for row in history if row["item"]["kind"] != KIND_LIVE and row.get("position")), None)
            hero = self.catalogue.resolve(watching["item"]) if watching else None
            progress = float(watching["position"])/watching["duration"] if watching and watching["duration"] else 0
            rails = [[item for item in recent if item["kind"] == kind][:4]
                     for kind in (KIND_LIVE, KIND_EPISODE, KIND_VOD)] + [favorites[:4]]
            channels = [item for item in favorites if item["kind"] == KIND_LIVE][:6]
            if not channels:
                channels = list(islice((item for item in self.catalogue.data[KIND_LIVE]
                                        if self._available(item, hidden)), 6))
            if not rails[2]:
                rails.append(list(islice((item for item in self.catalogue.data[KIND_VOD]
                                          if self._available(item, hidden)), 4)))
            self.home_cache = self.filter_revision, (hero, progress, rails, channels)
        self.hero, progress, self.rails, self.channels = self.home_cache[1]
        rail_titles = (self.t("Zuletzt gesehene Sender", "Recently watched channels"),
                       self.t("Weiter ansehen · Serien", "Continue watching · Series"),
                       self.t("Weiter ansehen · Filme", "Continue watching · Movies"), self.title("favorites"),
                       self.t("Filme entdecken", "Discover movies"))
        self.visible_rails = [index for index, items in enumerate(self.rails) if items]
        rails = [(index, rail_titles[index], self.rails[index]) for index in self.visible_rails]
        rail_count = 2 if self.classic_layout else 1
        offset = min(self.home_rail_offset, max(0, len(rails)-rail_count))
        self.home_rail_offset = offset
        name = custom_profile_name(self.profile)
        welcome = (self.t("Guten Tag, {name}.", "Hello, {name}.").format(name=name) if name else
                   self.t("Guten Tag.", "Hello."))
        state.update(welcome=welcome, hero=self._with_art(self.hero) if self.hero else None,
                     rails=[(idx, label, [self._with_art(item) for item in items])
                            for idx, label, items in rails[offset:offset+rail_count]],
                     shortcuts=[(kind, self.title(kind)) for kind in AREAS],
                     channels=[self._with_art(item) for item in self.channels],
                     progress=progress)

    def _with_art(self, item, **fields):
        if item["kind"] == KIND_EPISODE and not item.get("logo"):
            series = self.catalogue.series_for(item)
            if series and series["id"] not in self.catalogue.episode_art and series["id"] not in self.art_series:
                self.art_series.append(series["id"])
        return dict(item, logo=self.catalogue.logo_for(item), **fields)

    def _load_visible_episode_art(self):
        if not self.art_series or not self.execing or self.episode_art_jobs.has_pending():
            return
        catalogue, client, series_id = self.catalogue, self.client, self.art_series[0]
        raw = catalogue.index["series:" + series_id]
        series = dict(raw, logo=catalogue.logo_for(raw))

        def loaded(rows):
            if self.catalogue is catalogue:
                catalogue.remember_episode_art(series_id, rows)
                self.render()
        self._submit(self.episode_art_jobs, lambda: client.load_episodes(series), loaded, lambda _: loaded([]))

    def _programme(self, item):
        rows = self.epg.get(item_key(item))
        if rows is None:
            return [item["name"], self.t("Lade Programm…", "Loading programme…")], None
        now, following, progress = epg_summary(rows)
        text = [item["name"]]
        for label, row in ((self.t("Jetzt", "Now"), now), (self.t("Danach", "Next"), following)):
            if row:
                start = row.get("start_epoch")
                end = row.get("end_epoch")
                timerange = ""
                if start is not None and end is not None:
                    timerange = " " + time.strftime("%H:%M", time.localtime(start)) + "–" + time.strftime("%H:%M", time.localtime(end))
                text.append(label + timerange + " · " + row["title"])
                if row.get("description"):
                    text.append(row["description"])
        if len(text) == 1:
            text.append(self.t("Keine Programmdaten.", "No programme data."))
        return text, progress

    def _list(self, state):
        categories, items = self._browse_data()
        # Screen is a dict: self.items must stay its method, Enigma2 calls it on close.
        self.listing = items
        cat_size = classic.CATEGORY_ROWS if self.classic_layout else 12
        item_size = (classic.LIVE_ROWS if self.view == KIND_LIVE else classic.GRID_COLUMNS * classic.GRID_ROWS
                     ) if self.classic_layout else (8 if self.view == KIND_LIVE else 12)
        self.cats, self.cat_number, _ = page(categories, self.cat_number, cat_size)
        self.slice, self.number, pages = page(items, self.number, item_size)
        if self.view in AREAS:
            counts = self.catalogue.category_counts[self.view]
            hidden = self.store.hidden(self.pid, self.view)
            total = len(self.catalogue.data[self.view]) - sum(counts.get(key, 0) for key in hidden)
            state["category_counts"] = [total if key == "all" else None if key == "favorites" else counts.get(key, 0)
                                        for key, _ in self.cats]
        else:
            state["category_counts"] = [None] * len(self.cats)
        if self.view == KIND_LIVE:
            state["numbers"] = [self.catalogue.channel_numbers.get(row["id"]) for row in self.slice]
        rows = self.slice
        if self.favorite_cache[0] != self.filter_revision:
            self.favorite_cache = self.filter_revision, set(item_key(row) for row in self.store.favorites_for(self.pid))
        favorite_keys = self.favorite_cache[1]
        if self.view == KIND_LIVE:
            rows = []
            for item in self.slice:
                info = self.epg.get(item_key(item))
                current, following, _ = epg_summary(info or [])
                subtitle = "  ·  ".join(row["title"] for row in (current, following) if row)
                rows.append(self._with_art(item, programme=subtitle, favorite=item_key(item) in favorite_keys))
            selected = self.selected() or (self.slice[0] if self.slice else None)
            if selected:
                state["programme"], state["programme_progress"] = self._programme(selected)
                state["selected_art"] = self.catalogue.logo_for(selected)
        issue = any(text.startswith(self.view + ":") for text in self.catalogue.data["issues"])
        empty = self.t("Keine Einträge vorhanden.", "No items available.")
        if not self.query and self.view in AREAS and not self.catalogue.data[self.view]:
            empty = self.t("Dein Anbieter hat keine Titel geliefert.", "Your provider did not return any titles.")
            if issue:
                empty += " " + self.t("Drücke Menü und lade den Katalog erneut.", "Press Menu and reload the catalogue.")
        if self.query:
            empty = self.t("Keine passenden Titel", "No matching titles")
        if self.view != KIND_LIVE:
            rows = [self._with_art(row, favorite=item_key(row) in favorite_keys) for row in rows]
        state.update(categories=[label for _, label in self.cats], items=rows, empty=empty,
                     category=next((i for i, (k, _) in enumerate(self.cats) if k == self.category), None),
                     title=self.title(self.view) + (" · " + self.query if self.query else ""),
                     page="%d / %d   ·   %d" % (self.number+1, pages, len(items)))

    def _detail_state(self, state):
        item = self.payload
        if "_episodes" in item:
            self.episode_groups = item["_episodes"]
        is_series = item["kind"] == KIND_SERIES
        episode = self._resume_episode() if is_series else item
        resume = episode and self.store.position_for(self.pid, episode)
        play = self.t("Fortsetzen", "Continue watching") if resume else self.t("Abspielen", "Play")
        favorite = self.store.is_favorite(self.pid, item)
        actions = [("play", play),
                   ("favorite-filled" if favorite else "favorites", self.t("Favorit", "Favorite"))]
        if resume:
            actions.append((None, self.t("Von Anfang an", "From the beginning")))
        keys = sorted(self.episode_groups)
        if self.season not in self.episode_groups and keys:
            self.season = keys[0]
        self.season_slice, self.cat_number, _ = page(keys, self.cat_number, 5)
        self.episodes, self.number, pages = page(self.episode_groups.get(self.season, []), self.number, 5)
        if self.episodes:
            note = "%d / %d" % (self.number+1, pages)
        elif is_series:
            note = self.status or item.get("_series_error") or self.t("Keine Folgen verfügbar.", "No episodes available.")
        else:
            note = ""
        state.update(title=item["name"], description=item.get("description", ""), logo=item.get("logo"),
                     actions=actions, seasons=[self.t("Staffel {number}", "Season {number}").format(number=key)
                                               for key in self.season_slice],
                     season=self.season_slice.index(self.season) if self.season in self.season_slice else None,
                     episodes=self.episodes, page=note)

    def _row_state(self, state):
        rows = []
        if self.view in ("profiles", "login"):
            state["title"] = self.title("profiles") if self.profile else self.t("Anmelden", "Sign in")
            rows = self._profiles()
            if self.view == "login":
                rows.append((self.title("settings"), lambda: self._change("settings")))
        elif self.view == "settings":
            state["title"], rows = self.title("settings"), self._settings_main()
        elif self.view == "setting":
            state["title"], rows = self._group(self.payload), self._settings_rows(self.payload)
        elif self.view == "context":
            state["title"], rows = self.payload
        elif self.view == "visibility":
            state["title"] = self.title(self.payload)
            categories, self.number, pages = page(self.catalogue.data["categories"][self.payload], self.number, 9)
            self.rows = self._hidden_rows(self.payload, categories)
            state.update(rows=[label for label, _ in self.rows] or
                         [self.t("Keine Einträge vorhanden.", "No items available.")],
                         page="%d / %d" % (self.number+1, pages) if pages > 1 else "")
            return
        if not rows:
            rows = [(self.t("Keine Einträge vorhanden.", "No items available."), None)]
        self.rows, self.number, pages = page(rows, self.number, 9)
        state.update(rows=[label for label, _ in self.rows],
                     page="%d / %d" % (self.number+1, pages) if pages > 1 else "")

    def render(self):
        self.art_series = []
        state = {"view": self.view, "translate": self.t, "focus": self.focus,
                 "status": self.status or self.update_note, "signed_in": bool(self.profile),
                 "clock": time.strftime("%H:%M"),
                 "profile": custom_profile_name(self.profile) if self.profile else "",
                 "category_counts": [], "numbers": [],
                 "hints": self.t("OK  Auswählen   ·   Menü  Optionen   ·   CH ±  Seite   ·   Zurück",
                                 "OK  Select   ·   Menu  Options   ·   CH ±  Page   ·   Back")}
        if self.view == "home":
            self._home(state)
        elif self.view in AREAS + ("history", "favorites", "search"):
            self._list(state)
        elif self.view == "detail":
            self._detail_state(state)
        else:
            self._row_state(state)
        compositor = classic.compose_classic if self.classic_layout else compose
        scene = compositor(state, self.fhd)
        self.targets = scene.targets
        if self.focus not in dict(self.targets):
            self.focus = self.targets[0][0] if self.targets else None
            state["focus"] = self.focus
            scene = compositor(state, self.fhd)
        self.scene = scene
        self["canvas"].draw(scene, 1920 if self.fhd else 1280, 1080 if self.fhd else 720)
        self.art.render(scene)
        self._load_visible_episode_art()

    def _refresh_focus(self):
        self.render()
        item = self.selected() if self.view == KIND_LIVE else None
        if not item and self.view == KIND_LIVE and self.slice:
            item = self.slice[0]
        if not item:
            self.epg_timer.stop()
            self.epg_key = None
            return
        key = item_key(item)
        if self.epg_key != key:
            self.epg_key = key
            self.epg_timer.stop()
            if key not in self.epg:
                self.epg_timer.start(500, True)

    def _fetch_epg(self):
        if not self.execing or self.view != KIND_LIVE or self.epg_jobs.has_pending():
            return
        item = self.selected() or (self.slice[0] if self.slice else None)
        if not item:
            return
        key = item_key(item)
        if key in self.epg:
            return
        client = self.client
        def done(rows):
            if len(self.epg) >= 128:
                self.epg.pop(next(iter(self.epg)))
            self.epg[key] = rows
            self.render()
            if self.epg_key and self.epg_key not in self.epg:
                self.epg_timer.start(500, True)
        self._submit(self.epg_jobs, lambda: client.load_short_epg(item), done, lambda _: done([]))

    def move(self, dx, dy):
        old = self.focus
        if old is None:
            return
        kind, index = old
        if self.classic_layout:
            self.focus = adjacent(self.targets, old, dx, dy)
            if self.focus != old:
                self._refresh_focus()
            elif dy and kind in ("category", "row", "item", "episode"):
                self.turn_page(dy)
            return
        if self.view == "home" and kind.startswith("rail") and dy:
            position = self.visible_rails.index(int(kind[-1])) + dy
            if 0 <= position < len(self.visible_rails):
                destination = self.visible_rails[position]
                if position < self.home_rail_offset:
                    self.home_rail_offset = position
                elif position > self.home_rail_offset:
                    self.home_rail_offset = position
                self.focus = ("rail%d" % destination, min(index, len(self.rails[destination])-1))
                self.render()
                return
        if kind == "nav":
            if dy and index in TITLES:
                position = [key for key, _, _, _ in NAV].index(index) + dy
                if 0 <= position < len(NAV):
                    self.focus = ("nav", NAV[position][0])
            elif dx > 0:
                choices = [key for key, _ in self.targets if key[0] not in ("nav", "global")]
                if choices:
                    self.focus = choices[0]
        elif kind == "category" and dy:
            if 0 <= index + dy < len(self.cats):
                self.focus = ("category", index + dy)
            else:
                self.turn_page(dy)
                return
        else:
            scoped = [(key, box) for key, box in self.targets if key[0] != "nav"]
            if dx < 0 and kind == "category":
                self.focus = ("nav", self.view)
            elif self.view == KIND_LIVE and kind == "item" and dx < 0:
                self.focus = ("category", max(0, min(index, len(self.cats)-1)))
            else:
                self.focus = adjacent(scoped, old, dx, dy)
                if self.focus == old and dy and kind in ("row", "item", "episode"):
                    self.turn_page(dy)
                    return
                if self.focus == old and dx < 0 and self.profile:
                    self.focus = ("nav", self.view if self.view in TITLES else "settings")
        if self.focus != old:
            self._refresh_focus()

    def turn_page(self, step):
        if self.view == "home":
            self.home_rail_offset = max(0, min(len(self.visible_rails)-(2 if self.classic_layout else 1),
                                              self.home_rail_offset + step))
            if not self.classic_layout and self.focus and self.focus[0].startswith("rail") and self.visible_rails:
                destination = self.visible_rails[self.home_rail_offset]
                self.focus = ("rail%d" % destination, min(self.focus[1], len(self.rails[destination])-1))
            self.render()
            return
        key, index = self.focus or ("row", 0)
        if key in ("category", "season"):
            before = self.cat_number
            self.cat_number += step
            self.render()
            if key == "season" and self.cat_number != before:
                self.focus = ("season", 0 if step > 0 else len(self.season_slice)-1)
            elif key == "category" and self.cat_number != before:
                self.focus = ("category", 0 if step > 0 else len(self.cats)-1)
        else:
            before = self.number
            self.number += step
            self.render()
            if self.number != before:
                if self.view == "detail":
                    self.focus = ("episode", 0 if step > 0 else len(self.episodes)-1)
                elif self.view in AREAS + ("favorites", "history", "search"):
                    self.focus = ("item", 0 if step > 0 else len(self.slice)-1)
                else:
                    self.focus = ("row", 0 if step > 0 else len(self.rows)-1)
        self._refresh_focus()

    def selected(self):
        if not self.focus:
            return None
        key, index = self.focus
        if key == "item" and index < len(self.slice):
            return self.slice[index]
        if key == "episode" and index < len(self.episodes):
            return self.episodes[index]
        if key == "hero":
            return self.hero
        if key == "channel":
            return self.channels[index]
        if key.startswith("rail"):
            return self.rails[int(key[-1])][index]
        return self.payload if self.view == "detail" else None

    def activate(self):
        if not self.focus:
            return
        key, index = self.focus
        if key == "back":
            self.back()
        elif key == "global":
            if index == "search":
                self._search()
            elif self.profile:
                self.connect(self.profile)
        elif key in ("nav", "shortcut"):
            if index != self.view:
                # Back leads home from every section instead of replaying each menu change.
                self.stack = []
                self._change(index, remember=False)
                if index == "search":
                    self.green()
            else:
                choices = [target for target, _ in self.targets if target[0] not in ("nav", "global")]
                if choices:
                    self.focus = choices[0]
                    self._refresh_focus()
        elif key == "row":
            action = self.rows[index][1] if index < len(self.rows) else None
            if action:
                action()
        elif key == "category":
            self.category = self.cats[index][0]
            self.number = 0
            self.focus = ("item", 0)
            self._refresh_focus()
        elif key == "season":
            self.season = self.season_slice[index]
            self.number = 0
            self.focus = ("episode", 0)
            self.render()
        elif key == "action":
            if index == 1:
                self._favorite(self.payload)
            else:
                item = self._resume_episode() if self.payload["kind"] == KIND_SERIES else self.payload
                if item:
                    self._play(item, resume=index == 0)
        else:
            item = self.selected()
            if item and item["kind"] in (KIND_SERIES, KIND_VOD) and not (key == "hero" and item["kind"] == KIND_VOD):
                self._detail(item)
            elif item:
                self._play(item)

    def _resume_episode(self):
        episodes = [item for key in sorted(self.episode_groups) for item in self.episode_groups[key]]
        if not episodes:
            return None
        indexed = {item_key(item): item for item in episodes}
        for row in self.store.history_for(self.pid):
            entry = indexed.get(item_key(row["item"]))
            if entry and row.get("position"):
                return entry
        return episodes[0]

    def _detail(self, item):
        selected = dict(item, logo=self.catalogue.logo_for(item))
        self.detail_jobs.cancel_all()
        self._change("detail", selected)
        client = self.client
        if item["kind"] == KIND_SERIES:
            self.status = self.t("Lade Staffeln und Folgen…", "Loading seasons and episodes…")
            self.render()

            def work():
                details = {}
                return client.load_episodes(selected, details), details

            def done(result):
                episodes, details = result
                self.catalogue.remember_episode_art(selected["id"], episodes)
                selected["_episodes"] = seasons(episodes)
                selected.update((key, value) for key, value in details.items() if value)
                if self.payload is selected:
                    self.status = ""
                    self.render()

            def fail(_exc):
                selected["_series_error"] = self.t("Folgen konnten nicht geladen werden.", "Could not load episodes.")
                if self.payload is selected:
                    self.status = selected["_series_error"]
                    self.render()
            self._submit(self.detail_jobs, work, done, fail)
        elif not item.get("description"):
            def done(info):
                selected.update((key, value) for key, value in info.items() if value)
                if self.payload is selected:
                    self.render()
            self._submit(self.detail_jobs, lambda: client.load_vod_detail(item), done, lambda _: None)

    def _play(self, item, resume=True):
        authorized_item = self.payload if self.view == "detail" and self.payload["kind"] == KIND_SERIES else item
        if self.store.locked(self.pid, authorized_item) or self.store.locked(self.pid, item):
            self._authorize(lambda: self._open_player(item, resume))
        else:
            self._open_player(item, resume)

    def _stream(self, item):
        item = self.catalogue.resolve(item)
        if self.profile["kind"] == PROFILE_XTREAM and item["kind"] == KIND_LIVE:
            return dict(item, url=self.client.stream_url(KIND_LIVE, item["id"], self.settings["live_format"]))
        return item

    def _open_player(self, item, resume):
        item = self._stream(item)
        if item["kind"] == KIND_EPISODE and not item.get("url"):
            sid = item.get("series_id")
            series = self.catalogue.index.get("series:" + to_text(sid))
            if series:
                client = self.client
                def done(rows):
                    match = next((row for row in rows if item_key(row) == item_key(item)), None)
                    if match:
                        self._open_player(match, resume)
                    else:
                        self.message(self.t("Diese Folge ist nicht mehr verfügbar.", "This episode is no longer available."))
                series = dict(series, logo=self.catalogue.logo_for(series))
                self._submit(self.detail_jobs, lambda: client.load_episodes(series), done,
                             lambda _: self.message(self.t("Folgen konnten nicht geladen werden.", "Could not load episodes."), True))
                return
        if not item.get("url"):
            self.message(self.t("Keine Stream-Adresse vorhanden.", "No stream address available."))
            return
        playlist = []
        if item["kind"] == KIND_LIVE:
            hidden = self._hidden()
            source = self.listing if self.view == KIND_LIVE else self.catalogue.data[KIND_LIVE]
            playlist = [self._stream(row) for row in source
                        if self._available(row, hidden) and (item_key(row) == item_key(item) or not self.store.locked(self.pid, row))]
        self.session.openWithCallback(self._player_closed, self.player_screen, item, self.store, self.pid,
                                      playlist=playlist, resume=self.store.position_for(self.pid, item) if resume else 0,
                                      client=self.client, epg_rows=self.epg.get(item_key(item)), services=self.services)

    def _player_closed(self, *_result):
        self.filter_revision += 1
        self.render()

    def _favorite(self, item):
        if self._save(lambda: self.store.toggle_favorite(self.pid, item)):
            self.filter_revision += 1
            self._refresh_focus()

    def red(self):
        item = self.selected()
        if item and self.profile:
            self._toggle_lock(item)
        else:
            self.back()

    def green(self):
        if not self.profile:
            self._authorize(lambda: self._new_profile(PROFILE_XTREAM))
            return
        if self.view == KIND_LIVE:
            self.focus = ("category", 0)
            self.render()
        else:
            self._search()

    def yellow(self):
        item = self.selected()
        if item and self.profile:
            self._favorite(item)

    def blue(self):
        item = self.selected()
        if self.view == KIND_LIVE and item:
            self._play(item)
        else:
            self.context()

    def _search(self):
        def applied(text):
            if text is not None:
                if self.view not in AREAS + ("favorites", "history", "search"):
                    self._change("search")
                self.query = to_text(text).strip()
                self.category = "all"
                self.number = 0
                self.focus = ("item", 0)
                self._refresh_focus()
        self._keyboard(applied, self.t("Suchen", "Search"), self.query)

    def info(self):
        item = self.selected()
        if item and item["kind"] == KIND_LIVE:
            self.message("\n".join(self._programme(item)[0]))
        elif item:
            self.message(item["name"] + "\n\n" + item.get("description", ""))
        else:
            self.message("Dado Player " + VERSION)

    def context(self):
        if self.view == "context":
            self.back()
            return
        item = self.selected()
        rows = []
        if item and self.profile:
            rows += [(self.t("Info", "About"), self.info),
                     (self.t("Favorit", "Favorite"), lambda: self._favorite(item)),
                     (self.t("Elternsperre", "Parental controls"), lambda: self._toggle_lock(item))]
        if self.profile:
            rows += [(self.title("search"), self._search),
                     (self.t("Katalog neu laden", "Reload catalogue"), lambda: self.connect(self.profile))]
        rows += [(self.title("settings"), lambda: self._change("settings")),
                 (self.title("profiles"), lambda: self._change("profiles"))]
        def close_and_run(action):
            self.back()
            action()
        self._change("context", (self.t("Optionen", "Options"),
                                [(name, lambda fn=action: close_and_run(fn)) for name, action in rows]))
