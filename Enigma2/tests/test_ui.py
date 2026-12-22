# -*- coding: utf-8 -*-
"""Drive the real plugin screens against a small Enigma2 double.

The session double enforces OpenATV's rule that a dialog may only be opened
from the screen in front; breaking it crashes a real receiver.
"""
from __future__ import unicode_literals

import os
import shutil
import sys
import tempfile
import time
import types
import unittest
import xml.etree.ElementTree as ElementTree

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN_PARENT = os.path.join(
    os.path.dirname(HERE), "plugin", "usr", "lib", "enigma2", "python", "Plugins", "Extensions"
)
if PLUGIN_PARENT not in sys.path:
    sys.path.insert(0, PLUGIN_PARENT)

TIMERS = []


class Timer(object):
    def __init__(self):
        self.callback = []
        self.active = False
        self.once = False
        TIMERS.append(self)

    def start(self, _ms, once=False):
        self.active = True
        self.once = once

    def stop(self):
        self.active = False


def tick():
    for timer in list(TIMERS):
        if timer.active:
            if timer.once:
                timer.active = False
            for callback in list(timer.callback):
                callback()


class Seek(object):
    def __init__(self, service):
        self.service = service

    def getLength(self):
        return [0, self.service.length]

    def getPlayPosition(self):
        return [0, self.service.position]

    def seekTo(self, value):
        self.service.position = value


class Service(object):
    length = 0
    position = 0

    def seek(self):
        return Seek(self)

    def pause(self):
        return self

    def unpause(self):
        pass


class Nav(object):
    def __init__(self):
        self.played = []
        self.service = None

    def getCurrentlyPlayingServiceReference(self):
        return "satellite"

    def playService(self, ref):
        self.played.append(ref)
        self.service = Service()

    def stopService(self):
        self.service = None

    def getCurrentService(self):
        return self.service


class Reference(object):
    def __init__(self, kind, _flags, path):
        self.kind, self.path = kind, path

    def setName(self, name):
        self.name = name


class Widget(object):
    def __init__(self, text=""):
        self.text, self.visible = text, True

    def setText(self, text):
        self.text = text

    def show(self):
        self.visible = True

    def hide(self):
        self.visible = False


class Component(Widget):
    instance = None


class ActionMap(object):
    def __init__(self, _contexts, actions, _prio=0):
        self.actions = actions


class Screen(dict):
    def __init__(self, session):
        dict.__init__(self)
        self.session = session
        self.execing = False
        self.onFirstExecBegin = []
        self.onShown = []
        self.onClose = []

    def __setattr__(self, name, value):
        # A real Screen is a dict and calls items() while closing.
        if name in dir(Screen):
            raise AttributeError("a screen must not replace dict." + name)
        dict.__setattr__(self, name, value)

    def close(self, *result):
        self.session.close(self, *result)


class Dialog(Screen):
    TYPE_YESNO, TYPE_INFO, TYPE_WARNING, TYPE_ERROR = 1, 2, 3, 4

    def __init__(self, session, *args, **kwargs):
        Screen.__init__(self, session)
        self.args, self.kwargs = args, kwargs


class Keyboard(Dialog):
    pass


class Session(object):
    def __init__(self):
        self.nav = Nav()
        self.stack = []

    @property
    def top(self):
        return self.stack[-1]

    def open(self, screen, *args, **kwargs):
        if self.stack and not self.top.execing:
            raise RuntimeError("Modal open are allowed only from a screen which is modal!")
        if self.stack:
            self.top.execing = False
        dialog = screen(self, *args, **kwargs)
        dialog.callback = None
        self.stack.append(dialog)
        for method in dialog.onFirstExecBegin:
            method()
        dialog.execing = True
        for method in dialog.onShown:
            method()
        return dialog

    def openWithCallback(self, callback, screen, *args, **kwargs):
        dialog = self.open(screen, *args, **kwargs)
        dialog.callback = callback
        return dialog

    def close(self, screen, *result):
        assert screen is self.top, "Attempt to close non-current screen!"
        screen.execing = False
        self.stack.pop()
        for method in screen.onClose:
            method()
        if self.stack:
            self.top.execing = True
            for method in self.top.onShown:
                method()
        if screen.callback:
            screen.callback(*result)

    def press(self, key):
        self.top["actions"].actions[key]()


def install_double():
    def module(name, **members):
        mod = types.ModuleType(str(name))
        for key, value in members.items():
            setattr(mod, key, value)
        sys.modules[str(name)] = mod

    size = type(str("Size"), (), {"width": lambda self: 1920})()
    desktop = type(str("Desktop"), (), {"size": lambda self: size})()
    playable = type(str("iPlayableService"), (), {"evEOF": 1, "evTuneFailed": 2, "evUser": 100})
    descriptor = type(str("PluginDescriptor"), (), {
        "WHERE_PLUGINMENU": 3, "WHERE_EXTENSIONSMENU": 1, "WHERE_MENU": 5,
        "__init__": lambda self, **kwargs: self.__dict__.update(kwargs),
    })

    class Tracker(object):
        def __init__(self, screen, eventmap):
            screen.eventmap = eventmap

    module("enigma", eServiceReference=Reference, eTimer=Timer, iPlayableService=playable,
           getDesktop=lambda _n: desktop, eCanvas=object, ePicLoad=object, ePoint=tuple,
           eRect=tuple, eSize=tuple, gFont=tuple, gRGB=int, RT_HALIGN_CENTER=0,
           RT_HALIGN_LEFT=1, RT_HALIGN_RIGHT=2, RT_VALIGN_CENTER=4)
    for package in ("Plugins", "Screens", "Components", "Tools"):
        module(package)
    module("Plugins.Plugin", PluginDescriptor=descriptor)
    module("Screens.MessageBox", MessageBox=Dialog)
    module("Screens.Screen", Screen=Screen)
    module("Screens.VirtualKeyBoard", VirtualKeyBoard=Keyboard)
    module("Screens.ChoiceBox", ChoiceBox=Dialog)
    module("Screens.InputBox", InputBox=Keyboard)
    module("Components.ActionMap", ActionMap=ActionMap)
    module("Components.Label", Label=Widget)
    module("Components.GUIComponent", GUIComponent=Component)
    module("Components.Pixmap", Pixmap=Component)
    module("Components.Input", Input=type("Input", (), {"PIN": 1}))
    module("Components.ServiceEventTracker", ServiceEventTracker=Tracker)
    module("Tools.LoadPixmap", LoadPixmap=lambda path: None)


install_double()
from DadoPlayer import client as client_mod  # noqa: E402
from DadoPlayer import artwork, plugin, skins, storage  # noqa: E402
from DadoPlayer.catalog_ui import Catalogue  # noqa: E402
from DadoPlayer.models import ProviderError, empty_catalog, make_item, make_profile  # noqa: E402
from DadoPlayer.presentation import NAV  # noqa: E402

ANSWERS = {
    "": {"user_info": {"auth": 1}},
    "get_live_categories": [{"category_id": "1", "category_name": "News"}],
    "get_live_streams": [
        {"stream_id": n, "name": "Sender %d" % n, "category_id": "1",
         "stream_icon": "https://images.invalid/live/%d.png" % n} for n in range(1, 31)
    ],
    "get_vod_categories": [{"category_id": "2", "category_name": "Kino"}],
    "get_vod_streams": [{"stream_id": 7, "name": "Film", "category_id": "2", "container_extension": "mkv",
                         "stream_icon": "https://images.invalid/vod/7.jpg"}],
    "get_series_categories": [{"category_id": "3", "category_name": "Drama"}],
    "get_series": [{"series_id": 9, "name": "Serie", "category_id": "3", "cover": "https://images.invalid/series/9.jpg"}],
    "get_series_info": {"episodes": [[{"id": 91, "title": "Folge 1", "container_extension": "mp4",
                                       "info": {"movie_image": "https://images.invalid/episodes/91.jpg"}}]]},
    "get_short_epg": {"epg_listings": [{"title": "Nachrichten"}]},
}


class PluginScreenTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="dado-e2-ui-")
        self.path = os.path.join(self.tmpdir, "state.json")
        self.requests = []
        self.accept = True
        del TIMERS[:]
        test = self

        def fetch(_client, url):
            query = client_mod.parse_qs(client_mod.urlparse(url).query)
            action = query.get("action", [""])[0]
            test.requests.append(action)
            if not test.accept:
                raise ProviderError("Anbieter nicht erreichbar")
            return ANSWERS[action]

        self.saved = (client_mod.IptvClient._fetch_json, plugin.Store, plugin.ACCESS_FILES)
        fetch_art = artwork.ImageFiles.get
        artwork.ImageFiles.get = lambda _cache, _url: None
        self.addCleanup(setattr, artwork.ImageFiles, "get", fetch_art)
        client_mod.IptvClient._fetch_json = fetch
        plugin.Store = lambda: storage.Store(self.path)
        plugin.ACCESS_FILES = (os.path.join(self.tmpdir, "*.txt"),)
        self.session = Session()

    def tearDown(self):
        client_mod.IptvClient._fetch_json, plugin.Store, plugin.ACCESS_FILES = self.saved
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def settle(self, screen):
        queues = (screen.jobs, screen.detail_jobs, screen.epg_jobs, screen.art_jobs, screen.episode_art_jobs,
                  screen.update_jobs)
        end = time.time() + 5
        while any(queue.has_pending() for queue in queues) and time.time() < end:
            tick()
            time.sleep(0.01)
        self.assertFalse(any(queue.has_pending() for queue in queues))

    def choose(self, label):
        screen = self.session.top
        screen.focus = ("row", next(i for i, row in enumerate(screen.rows) if row[0].startswith(label)))
        self.session.press("ok")

    def sign_in(self):
        with open(os.path.join(self.tmpdir, "dado.txt"), "wb") as handle:
            handle.write(b"\xef\xbb\xbfhttp://tv.example/get.php?username=u&password=p&type=m3u_plus\r\n")
        main = self.session.open(plugin.DadoMainScreen)
        self.choose("Zugang aus dado.txt laden")
        self.settle(main)
        self.assertIs(self.session.top, main)
        self.assertEqual(main.view, "home")
        self.assertEqual(len(main.catalogue.data["live"]), 30)
        return main

    def open_first(self, action):
        screen = self.session.top
        screen.focus = ("nav", action)
        self.session.press("ok")
        screen.focus = ("category", 0)
        self.session.press("ok")
        self.assertEqual(screen.focus, ("item", 0))
        return screen

    def test_series_result_waits_while_another_dialog_is_open(self):
        self.sign_in()
        browser = self.open_first("series")
        self.session.press("ok")
        self.session.press("green")
        self.assertIsInstance(self.session.top, Keyboard)
        time.sleep(0.1)
        tick()
        self.assertIsInstance(self.session.top, Keyboard)
        self.session.top.close(None)
        self.settle(browser)
        self.assertEqual(self.session.top.episodes[0]["name"], "Folge 1")
        self.assertEqual(self.requests.count("get_series_info"), 1)
        self.session.press("cancel")
        self.assertIs(self.session.top, browser)
        self.assertEqual(browser.view, "series")

    def test_leaving_during_a_request_is_safe(self):
        main = self.sign_in()
        self.open_first("series")
        self.session.press("ok")
        self.session.press("cancel")
        time.sleep(0.1)
        tick()
        self.session.press("cancel")
        self.assertIs(self.session.top, main)
        self.assertEqual(main.view, "home")

    def test_epg_is_requested_only_where_the_cursor_rests(self):
        self.sign_in()
        browser = self.open_first("live")
        for _ in range(20):
            self.session.press("down")
        self.assertEqual(self.requests.count("get_short_epg"), 0)
        tick()
        self.settle(browser)
        self.assertEqual(self.requests.count("get_short_epg"), 1)
        self.assertIn("Nachrichten", str(browser.scene.commands))

    def test_channels_zap_and_satellite_returns(self):
        self.sign_in()
        self.open_first("live")
        self.session.press("ok")
        nav = self.session.nav
        self.assertEqual(nav.played[-1].path, "http://tv.example/live/u/p/1.ts")
        self.session.press("chplus")
        self.assertEqual(nav.played[-1].path, "http://tv.example/live/u/p/2.ts")
        self.session.press("down")
        self.session.press("down")
        self.assertEqual(nav.played[-1].path, "http://tv.example/live/u/p/30.ts")
        self.session.press("cancel")
        self.assertEqual(nav.played[-1], "satellite")

    def test_player_debounces_epg_while_zapping(self):
        self.sign_in()
        self.open_first("live")
        self.session.press("ok")
        player = self.session.top
        for _ in range(10):
            self.session.press("chplus")
        self.assertEqual(self.requests.count("get_short_epg"), 0)
        tick()
        end = time.time() + 2
        while player.epg_jobs.has_pending() and time.time() < end:
            tick()
            time.sleep(.01)
        self.assertEqual(self.requests.count("get_short_epg"), 1)
        self.assertEqual(player.item["id"], "11")

    def test_film_seeks_pauses_and_resumes(self):
        self.sign_in()
        self.open_first("vod")
        self.session.press("ok")
        self.session.press("ok")
        nav = self.session.nav
        nav.service.length = 6000 * plugin.PTS
        nav.service.position = 600 * plugin.PTS
        tick()
        self.session.press("right")
        self.assertEqual(nav.service.position, 630 * plugin.PTS)
        self.session.press("ok")
        self.assertIn("0:10:30 / 1:40:00", self.session.top.status)
        self.session.press("cancel")
        # Leaving before the stream reports its length keeps the saved spot.
        self.session.press("ok")
        self.session.press("cancel")
        self.session.press("ok")
        nav.service.length = 6000 * plugin.PTS
        tick()
        self.assertEqual(nav.service.position, 630 * plugin.PTS)
        self.session.top.eventmap[1]()
        self.assertEqual(storage.Store(self.path).load()["history"].popitem()[1][0]["position"], 0)

    def test_broken_stream_says_so(self):
        self.sign_in()
        self.open_first("vod")
        self.session.press("ok")
        self.session.press("ok")
        self.session.top.eventmap[112]()
        tick()
        self.assertTrue(self.session.top.status_visible)
        self.assertIn("nicht abspielen", self.session.top.status)

    def test_sign_out_keeps_and_removal_deletes_the_login(self):
        main = self.sign_in()
        main.focus = ("nav", "profiles")
        self.session.press("ok")
        self.choose("Abmelden")
        self.session.press("ok")
        self.settle(main)
        self.assertEqual(main.view, "home")
        main.focus = ("nav", "profiles")
        self.session.press("ok")
        self.choose("Entfernen")
        self.session.top.close(True)
        with open(self.path, "rb") as handle:
            self.assertNotIn(b"tv.example", handle.read())

    def test_failed_sign_in_keeps_the_typed_server(self):
        self.accept = False
        main = self.session.open(plugin.DadoMainScreen)
        self.choose("Xtream-Profil hinzufügen")
        for text in ("tv.example:8080", "u", "wrong"):
            self.session.top.close(text)
        self.settle(main)
        self.assertIn("Anmeldung fehlgeschlagen", main.status)
        self.choose("Xtream-Profil hinzufügen")
        self.assertEqual(self.session.top.kwargs["text"], "tv.example:8080")

    def test_access_file_formats(self):
        parsed = client_mod.parse_access_file(b"tv.example:80\nuser\npw\n")
        self.assertEqual((parsed["host"], parsed["username"]), ("http://tv.example:80", "user"))
        self.assertRaises(ProviderError, client_mod.parse_access_file, b"a\nb")

    def test_skins_are_valid_and_name_every_widget(self):
        for fhd in (True, False):
            for player in (False, True):
                names = {"canvas"} if player else {"canvas"} | {"art%d" % i for i in range(skins.ART_SLOTS)}
                root = ElementTree.fromstring(skins.skin(fhd, player).strip().encode("utf-8"))
                self.assertEqual({w.get("name") for w in root.iter("widget")}, names)
                self.assertEqual(root.get("size"), "1920,1080" if fhd else "1280,720")

    def test_openatv_menu_descriptors_and_icon_for_each_resolution(self):
        for fhd, icon in ((True, "plugin-fhd.png"), (False, "plugin.png")):
            from unittest.mock import patch
            with patch.object(plugin, "_is_fhd", return_value=fhd):
                launch, primary = plugin.Plugins()
                self.assertEqual(launch.where, [3, 1])
                self.assertEqual(launch.icon, icon)
                self.assertEqual(primary.where, 5)
                self.assertEqual(primary.fnc("mainmenu")[0][2], "dado_player")
                self.assertEqual(primary.fnc("setup"), [])

    def test_sidebar_context_and_back_across_all_views(self):
        screen = self.sign_in()
        self.assertEqual([key[1] for key, _ in screen.targets if key[0] == "nav"], [row[0] for row in NAV])
        self.session.press("down")
        self.assertEqual(screen.focus, ("nav", "live"))
        self.session.press("ok")
        self.assertEqual(screen.view, "live")
        self.session.press("right")
        self.assertEqual(screen.focus, ("category", 0))
        self.session.press("ok")
        self.assertEqual(screen.focus, ("item", 0))
        self.session.press("chplus")
        self.assertEqual(screen.slice[0]["id"], "9")
        self.session.press("menu")
        self.assertEqual(screen.view, "context")
        self.assertTrue(any(label == "Favorit" for label, _ in screen.rows))
        self.session.press("cancel")
        self.assertEqual((screen.view, screen.number), ("live", 1))
        self.session.press("cancel")
        for key in ("vod", "series", "history", "favorites", "search", "settings", "profiles"):
            screen.focus = ("nav", key)
            self.session.press("ok")
            if key == "search":
                self.assertIsInstance(self.session.top, Keyboard)
                self.session.top.close("Film")
                self.assertEqual([item["name"] for item in screen.slice], ["Film"])
            self.assertEqual(screen.view, key)
            self.session.press("menu")
            self.assertEqual(screen.view, "context")
            self.session.press("cancel")
            self.session.press("cancel")
            self.assertEqual(screen.view, "home")
        self.session.press("cancel")
        self.assertEqual(self.session.top.kwargs["default"], True)
        self.session.top.close(False)
        self.assertIs(self.session.top, screen)

    def test_all_settings_actions_and_persistence(self):
        providers = plugin.service_types
        plugin.service_types = lambda: [4097, 5002]
        self.addCleanup(setattr, plugin, "service_types", providers)
        screen = self.sign_in()

        def enter_settings():
            screen.focus = ("nav", "settings")
            self.session.press("ok")

        enter_settings()
        self.choose("Allgemein")
        self.choose("Startansicht")
        self.choose("Live TV")
        self.choose("Kategorien ausblenden")
        self.choose("Live TV")
        self.choose("News")
        self.assertEqual(screen.store.hidden(screen.pid, "live"), {"1"})
        self.choose("News")
        self.session.press("cancel")
        self.session.press("cancel")
        self.session.press("cancel")

        self.choose("Streamformat")
        self.choose("Live-Format")
        self.choose("HLS")
        self.session.press("cancel")
        self.choose("Player-Auswahl")
        self.choose("Player / Dienstart")
        self.choose("exteplayer3")
        self.session.press("cancel")

        fixture = make_item("8", "vod", "Kurzfilm")
        screen.store.remember(screen.pid, fixture, 30, 600)
        self.choose("Wiedergabe")
        self.choose("Verlauf leeren")
        self.session.top.close(True)
        self.assertEqual(screen.store.history_for(screen.pid), [])
        self.session.press("cancel")

        self.choose("Elternsperre")
        self.choose("PIN festlegen")
        self.session.top.close("4837")
        self.session.top.close("4837")
        self.assertTrue(screen.store.has_pin())
        self.choose("PIN ändern")
        self.session.top.close("4837")
        self.session.top.close("5938")
        self.session.top.close("5938")
        self.assertTrue(screen.store.verify_pin("5938"))
        self.session.press("cancel")

        self.choose("Cache leeren")
        cache = screen.art.files.path
        os.makedirs(cache)
        cache_entry = os.path.join(cache, "b" * 64 + ".png")
        with open(cache_entry, "wb") as target:
            target.write(b"synthetic cache entry")
        self.choose("Bild-Zwischenspeicher leeren")
        self.session.top.close(True)
        self.settle(screen)
        self.assertFalse(os.path.exists(cache_entry))
        self.session.press("cancel")
        self.choose("Info")
        self.assertIn("0.4.0", screen.rows[0][0])
        self.session.press("cancel")
        self.choose("Profile")
        self.assertEqual(screen.view, "profiles")
        self.session.press("cancel")

        self.choose("Allgemein")
        self.choose("Kategorien ausblenden")
        self.choose("Filme")
        self.choose("Kino")
        for _ in range(3):
            self.session.press("cancel")
        self.choose("Allgemein")
        self.choose("Sprache")
        self.choose("Français")
        self.assertEqual(screen.rows[0][0], "Langue")
        restored = storage.Store(self.path)
        settings = restored.load()["settings"]
        self.assertEqual((settings["language"], settings["start_view"], settings["live_format"],
                          settings["player_type"]), ("fr", "live", "m3u8", 5002))
        self.assertEqual(restored.hidden(screen.pid, "vod"), {"2"})
        self.assertEqual(restored.history_for(screen.pid), [])
        self.assertTrue(restored.verify_pin("5938"))
        self.session.close(screen)
        restarted = self.session.open(plugin.DadoMainScreen)
        self.settle(restarted)
        self.assertEqual(restarted.view, "live")
        restarted.focus = ("item", 0)
        self.session.press("ok")
        self.assertTrue(self.session.nav.played[-1].path.endswith(".m3u8"))
        self.assertEqual(self.session.nav.played[-1].kind, 5002)

    def test_parental_lock_blocks_the_player_and_survives_reload(self):
        screen = self.sign_in()
        self.open_first("vod")
        screen.store.set_pin("4837")
        self.session.press("red")
        self.assertIsInstance(self.session.top, Keyboard)
        self.session.top.close("4837")
        self.assertTrue(screen.store.locked(screen.pid, screen.selected()))
        self.session.press("ok")
        self.session.press("ok")
        self.session.top.close("0317")
        self.assertIsInstance(self.session.top, Dialog)
        self.assertEqual(self.session.nav.played, [])
        self.session.top.close()
        self.session.press("ok")
        self.session.top.close("4837")
        self.assertIsInstance(self.session.top, plugin.DadoPlayerScreen)
        self.session.press("cancel")
        store = storage.Store(self.path)
        store.load()
        self.assertTrue(store.locked(screen.pid, screen.payload))

    def test_20000_items_only_draw_one_page_and_empty_list_can_go_back(self):
        screen = self.sign_in()
        data = empty_catalog()
        data["vod"] = [make_item(n, "vod", "Titel %d" % n) for n in range(20000)]
        screen.catalogue = Catalogue(data)
        screen.filter_revision += 1
        self.open_first("vod")
        self.assertEqual(len(screen.slice), 12)
        self.assertLess(len(screen.scene.commands), 120)
        screen.number = 9999
        screen.render()
        self.assertEqual(len(screen.slice), 8)
        self.assertEqual(screen.slice[-1]["name"], "Titel 19999")
        self.session.press("chminus")
        self.assertEqual(len(screen.slice), 12)
        self.session.press("cancel")
        screen.focus = ("nav", "series")
        self.session.press("ok")
        self.assertEqual(screen.slice, [])
        messages = " ".join(entry[2] for entry in screen.scene.commands if entry[0] == "text")
        self.assertIn("keine Titel geliefert", messages)
        self.session.press("cancel")
        self.assertEqual(screen.view, "home")

    def test_profiles_switch_cancel_remove_and_resume_after_restart(self):
        screen = self.sign_in()
        active = screen.pid
        other = make_profile("extra", "Gästezimmer", "Xtream", "http://tv.example")
        screen.store.upsert_profile(other)
        screen.store.upsert_profile(screen.profile)
        screen.focus = ("nav", "profiles")
        self.session.press("ok")
        self.choose("Entfernen · Gästezimmer")
        self.assertFalse(self.session.top.kwargs["default"])
        self.session.top.close(False)
        self.choose("Gästezimmer")
        self.settle(screen)
        self.assertEqual(screen.pid, "extra")
        screen.focus = ("nav", "profiles")
        self.session.press("ok")
        self.choose("Entfernen · ")
        self.session.top.close(True)
        self.assertEqual(screen.view, "login")
        self.session.press("ok")
        self.settle(screen)
        self.assertEqual(screen.pid, active)
        screen.focus = ("nav", "profiles")
        self.session.press("ok")
        self.choose("Abmelden")
        self.session.close(screen)
        screen = self.session.open(plugin.DadoMainScreen)
        self.assertEqual((screen.view, screen.focus), ("login", ("row", 0)))
        self.session.press("ok")
        self.settle(screen)
        self.assertEqual(screen.pid, active)

    def test_artwork_roundtrip_for_new_home_and_saved_views(self):
        screen = self.sign_in()

        def art_urls():
            return {op[2] for op in screen.scene.commands if op[0] == "art"}

        self.assertTrue({"https://images.invalid/live/1.png", "https://images.invalid/vod/7.jpg"} <= art_urls())
        self.assertIn("Guten Tag.", [op[2] for op in screen.scene.commands if op[0] == "text"])
        self.open_first("series")
        self.assertIn("https://images.invalid/series/9.jpg", art_urls())
        self.session.press("ok")
        self.settle(screen)
        poster = next(op for op in screen.scene.commands if op[0] == "art" and op[2].endswith("/series/9.jpg"))
        self.assertLess(poster[1][2], poster[1][3])
        self.assertIn("https://images.invalid/episodes/91.jpg", art_urls())
        episode = screen.episodes[0]
        screen.store.toggle_favorite(screen.pid, screen.catalogue.data["vod"][0])
        screen.store.toggle_favorite(screen.pid, episode)
        screen.store.remember(screen.pid, episode, 90, 1800)
        self.assertNotIn("logo", screen.store.favorites_for(screen.pid)[-1])
        self.assertNotIn("logo", screen.store.history_for(screen.pid)[0]["item"])
        self.session.close(screen)
        screen = self.session.open(plugin.DadoMainScreen)
        self.settle(screen)
        for view in ("favorites", "history"):
            screen.focus = ("nav", view)
            self.session.press("ok")
            self.settle(screen)
            self.assertIn("https://images.invalid/episodes/91.jpg", art_urls())
            if view == "favorites":
                self.assertIn("https://images.invalid/vod/7.jpg", art_urls())
        screen.focus = ("nav", "search")
        self.session.press("ok")
        self.session.top.close("Film")
        self.assertIn("https://images.invalid/vod/7.jpg", art_urls())

    def test_address_profiles_have_neutral_labels_and_custom_names_are_preserved(self):
        screen = self.sign_in()
        active = screen.profile
        self.assertEqual(active["name"], "")
        self.assertEqual(screen._profile_name(active), "Mein Profil")
        legacy = make_profile("legacy", "https://legacy.invalid/", "Xtream", "https://legacy.invalid")
        named = make_profile("named", "Wohnzimmer", "Xtream", "https://other.invalid")
        screen.store.upsert_profile(legacy)
        screen.store.upsert_profile(named)
        screen.store.upsert_profile(active)
        self.assertEqual(screen._profile_name(active), "Mein Profil 1")
        self.assertEqual(screen._profile_name(legacy), "Mein Profil 2")
        self.assertEqual(screen._profile_name(named), "Wohnzimmer")
        for profile in (legacy, named):
            screen.connect(profile)
            self.settle(screen)
            header = [op[2] for op in screen.scene.commands if op[0] == "text"]
            self.assertIn("Guten Tag." if profile is legacy else "Guten Tag, Wohnzimmer.", header)
        screen._change("profiles")
        self.choose("Entfernen · Mein Profil 2")
        self.assertIn("Profil Mein Profil 2 entfernen?", self.session.top.args[0])
        self.assertNotIn("legacy.invalid", self.session.top.args[0])
        self.session.top.close(False)

    def test_layout_switch_navigation_and_restart(self):
        from DadoPlayer import modern
        if modern.classic is None:
            from DadoPlayer.presentation import Scene
            def placeholder(state, fhd):
                scene = Scene(fhd)
                if state["view"] == "home":
                    scene.target(("nav", "live"), (10, 10, 100, 40))
                    scene.target(("nav", "settings"), (130, 10, 100, 40))
                else:
                    scene.target(("back", 0), (10, 10, 100, 40))
                    for index, _ in enumerate(state.get("items", state.get("rows", []))):
                        scene.target(("item" if "items" in state else "row", index), (10, 60 + index*45, 100, 40))
                return scene
            modern.classic = types.SimpleNamespace(LIVE_ROWS=9, CATEGORY_ROWS=12, GRID_ROWS=2, GRID_COLUMNS=6,
                                                   compose_classic=placeholder)
            self.addCleanup(setattr, modern, "classic", None)
        screen = self.sign_in()
        screen.focus = ("nav", "settings")
        self.session.press("ok")
        self.choose("Allgemein")
        self.choose("Layout")
        self.choose("Klassisch")
        self.assertEqual(screen.settings["layout"], "classic")
        screen.back()
        screen.back()
        self.assertEqual(screen.focus, ("nav", "settings"))
        screen.focus = ("nav", "live")
        self.session.press("ok")
        self.assertEqual((screen.view, screen.focus), ("live", ("item", 0)))
        self.assertFalse(any(key[0] == "nav" for key, _ in screen.targets))
        self.session.press("chplus")
        self.assertEqual(screen.slice[0]["id"], "10")
        self.session.press("cancel")
        self.assertEqual((screen.view, screen.focus), ("home", ("nav", "live")))
        self.session.close(screen)
        screen = self.session.open(plugin.DadoMainScreen)
        self.settle(screen)
        self.assertEqual(screen.settings["layout"], "classic")
        self.assertEqual(screen.focus, ("nav", "live"))

    def test_leaving_updates_before_background_result_never_installs(self):
        import threading
        from unittest.mock import patch
        from DadoPlayer import install_update, updater
        screen = self.sign_in()
        screen._change("setting", "updates")
        screen.update_offer = {"version": "0.5.0"}
        directory = os.path.join(self.tmpdir, "private")
        os.mkdir(directory)
        path = os.path.join(directory, "fixture.ipk")
        ready = threading.Event()
        finish = threading.Event()

        def delayed(*_args):
            ready.set()
            finish.wait(3)
            with open(path, "wb") as target:
                target.write(b"synthetic")
            return path

        with (
            patch.object(updater, "download", side_effect=delayed),
            patch.object(install_update, "opkg_path", return_value="/usr/bin/opkg"),
            patch.object(install_update.Installation, "start") as install,
        ):
            screen._confirm_update()
            self.session.top.close(True)
            self.assertTrue(ready.wait(1))
            self.session.press("cancel")
            finish.set()
            self.settle(screen)
            install.assert_not_called()
        self.assertFalse(os.path.exists(directory))

    def test_auto_check_only_once_across_restart_and_offline_stays_quiet(self):
        from unittest.mock import patch
        from DadoPlayer import install_update, updater
        with (
            patch.object(install_update, "opkg_path", return_value="/usr/bin/opkg"),
            patch.object(updater, "check", side_effect=updater.UpdateError("network")) as check,
        ):
            first = self.session.open(plugin.DadoMainScreen)
            self.settle(first)
            self.assertEqual(first.update_note, "")
            self.session.close(first)
            second = self.session.open(plugin.DadoMainScreen)
            self.settle(second)
            self.assertEqual(check.call_count, 1)
            self.assertGreater(second.settings["last_update_check"], 0)


if __name__ == "__main__":
    unittest.main()
