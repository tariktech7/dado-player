# -*- coding: utf-8 -*-
"""Sign-in, pages, focus and settings of the library, driven by the remote control."""
from __future__ import unicode_literals

import os
import threading
import time
import unittest
import xml.etree.ElementTree as ElementTree
from unittest.mock import patch

import enigma_double as double
from support import LAYOUTS, PluginCase
from DadoPlayer import client, install_update, plugin, skins, storage, updater
from DadoPlayer.catalog_ui import Section
from DadoPlayer.models import make_item, make_profile
from DadoPlayer.presentation import NAV


class SignInTests(PluginCase):
    def test_home_opens_with_the_channels_while_films_still_load(self):
        gate = threading.Event()
        load = client.IptvClient.load_section

        def slow(this, kind):
            if kind != "live":
                gate.wait(5)
            return load(this, kind)

        with patch.object(client.IptvClient, "load_section", slow):
            screen = self.open_plugin()
            screen.connect(make_profile("one", "Wohnzimmer", "Xtream", "http://tv.example", "u", "p"))
            self.assertEqual(screen.page, "loading")
            end = time.time() + 5
            while screen.page != "home":
                self.assertLess(time.time(), end)
                double.tick()
            try:
                self.assertEqual(len(screen.catalogue.items("live")), 60)
                self.assertEqual(len(screen.catalogue.items("vod")), 0)
                screen.go("vod")
                self.assertEqual(screen.page, "vod")
                screen.go("live")
                self.press("right")
                self.assertEqual(screen.held[0], "titles")
            finally:
                gate.set()
            self.settle()
        self.assertEqual(screen.held, ("titles", 0))
        self.assertEqual(len(screen.catalogue.items("vod")), 80)

    def test_failed_sign_in_returns_to_the_form_with_what_was_typed(self):
        self.online = False
        screen = self.open_plugin()
        screen.new_profile()
        for field, text in (("host", "tv.example:8080"), ("username", "u"), ("password", "wrong")):
            screen.edit_field(field)
            self.assertIsInstance(self.top, double.Keyboard)
            self.top.close(text)
        screen.save_form()
        self.settle()
        self.assertEqual(screen.page, "form")
        self.shows("Anmeldung fehlgeschlagen")
        screen.edit_field("host")
        self.assertIn("tv.example:8080", self.top.kwargs["text"])

    def test_start_without_network_keeps_the_profile(self):
        self.session.close(self.sign_in())
        self.online = False
        screen = self.open_plugin()
        self.assertEqual((screen.page, len(screen.store.state["profiles"])), ("profiles", 1))
        self.shows("Anmeldung fehlgeschlagen")
        self.online = True
        self.focus("profiles", 0)
        self.press("ok")
        self.settle()
        self.assertEqual(screen.page, "home")

    def test_cancelled_sign_in_never_opens_the_library(self):
        screen = self.open_plugin()
        screen.connect(make_profile("one", "", "Xtream", "http://tv.example", "u", "p"))
        self.press("cancel")
        self.settle()
        self.assertEqual((screen.page, screen.profile), ("profiles", None))

    def test_access_file_formats(self):
        parsed = client.parse_access_file(b"tv.example:80\nuser\npw\n")
        self.assertEqual((parsed["host"], parsed["username"]), ("http://tv.example:80", "user"))
        self.assertRaises(client.ProviderError, client.parse_access_file, b"a\nb")

    def test_sign_out_keeps_and_removal_deletes_the_login(self):
        screen = self.sign_in()
        screen.sign_out()
        self.assertEqual((screen.page, len(screen.store.state["profiles"])), ("profiles", 1))
        self.press("ok")
        self.settle()
        self.assertEqual(screen.page, "home")
        screen.ask_remove(screen.profile)
        self.click("Abbrechen")
        self.assertEqual(len(screen.store.state["profiles"]), 1)
        screen.ask_remove(screen.profile)
        self.click("Entfernen")
        self.assertEqual(screen.page, "profiles")
        with open(self.path, "rb") as handle:
            self.assertNotIn(b"tv.example", handle.read())

    def test_profiles_have_neutral_names_and_keep_their_own(self):
        screen = self.sign_in()
        self.assertEqual(screen.profile_name(), "Mein Profil")
        legacy = make_profile("legacy", "https://legacy.invalid/", "Xtream", "https://legacy.invalid", "u", "p")
        named = make_profile("named", "Wohnzimmer", "Xtream", "https://other.invalid", "u", "p")
        for profile in (legacy, named, screen.profile):
            screen.store.upsert_profile(profile)
        self.assertEqual([screen.name_of(row) for row in (screen.profile, legacy, named)],
                         ["Mein Profil 1", "Mein Profil 2", "Wohnzimmer"])
        for profile, greeting in ((legacy, "Guten Tag."), (named, "Guten Tag, Wohnzimmer.")):
            screen.connect(profile)
            self.settle()
            self.assertIn(greeting, self.texts())
        screen.ask_remove(legacy)
        self.shows("Mein Profil 2")
        self.assertNotIn("legacy.invalid", " ".join(self.texts()))


class FocusTests(PluginCase):
    def test_the_focus_stays_on_one_row_and_the_list_scrolls_to_its_end(self):
        """No jump into the categories at the last visible channel, in any style."""
        for layout in LAYOUTS:
            with self.subTest(layout):
                double.TIMERS[:] = []
                self.session = double.Session()
                screen = self.sign_in(layout)
                screen.go("live")
                if screen.held[0] != "titles":
                    self.press("right")
                self.assertEqual(screen.held, ("titles", 0))
                heights = []
                for place in range(1, 60):
                    self.press("down")
                    self.assertEqual(screen.held, ("titles", place))
                    self.assertIn(screen.held, screen.scene.targets)
                    heights.append(screen.scene.targets[screen.held][0][1])
                step = heights[1] - heights[0]
                parked = [height for height in heights if height == heights[20]]
                row = int(round((heights[20] - heights[0]) / float(step))) + 2
                self.assertIn(row, (6, 7, 8), "row of the resting focus")
                self.assertGreater(len(parked), 40)
                self.press("down")
                self.assertEqual(screen.held, ("titles", 59))
                self.press("up")
                self.assertEqual(screen.held, ("titles", 58))

    def test_long_category_lists_scroll_as_well(self):
        screen = self.sign_in()
        screen.go("live")
        self.assertEqual(screen.held[0], "categories")
        seen = []
        for _ in range(30):
            self.press("down")
            self.assertEqual(screen.held[0], "categories")
            seen.append(screen.held[1])
        self.assertEqual(seen, list(range(1, 17)) + [16] * 14)
        self.shows("Gruppe 15")

    def test_down_in_a_film_grid_never_leaves_it(self):
        screen = self.sign_in()
        screen.go("vod")
        self.press("right")
        columns = screen.scene.flows["titles"].columns
        for row in range(1, 80 // columns):
            self.press("down")
            self.assertEqual(screen.held, ("titles", row * columns))
        for _ in range(3):
            self.press("down")
        self.assertEqual(screen.held[0], "titles")
        self.press("left")
        self.assertIn(screen.held[0], ("titles", "categories"))

    def test_menu_follows_the_order_of_the_other_players(self):
        screen = self.sign_in()
        self.press("left")
        self.assertEqual(screen.held[0], "nav")
        for place, row in enumerate(NAV):
            self.focus("nav", place)
            self.press("ok")
            self.assertEqual(screen.page, row[0])
        self.assertEqual([row[1] for row in NAV], ["Startseite", "Live TV", "Filme", "Serien", "Fortsetzen", "Favoriten",
                                                   "Sport", "Suche", "Einstellungen"])

    def test_no_page_loses_the_focus(self):
        keys = ("down", "right", "down", "down", "right", "up", "left", "left", "left", "down", "chminus", "right", "right",
                "up", "up", "up", "up", "down", "chplus")
        for layout in LAYOUTS:
            double.TIMERS[:] = []
            self.session = double.Session()
            screen = self.sign_in(layout)
            for page in ("live", "vod", "series", "history", "favorites", "sport", "search", "settings", "home"):
                screen.go(page)
                self.settle()
                for key in keys:
                    self.press(key)
                    self.assertIn(screen.held, screen.scene.targets, (layout, page, key))
                self.assertIs(self.top, screen)

    def test_back_leads_home_and_asks_before_leaving(self):
        for layout in LAYOUTS:
            double.TIMERS[:] = []
            self.session = double.Session()
            screen = self.sign_in(layout)
            screen.go("vod")
            for _ in range(5):
                self.press("cancel")
                if screen.modal:
                    break
            self.shows("Dado Player beenden?")
            self.press("ok")
            self.assertFalse(screen.modal)
            self.assertIs(self.top, screen)
            if layout != "modern":
                self.assertEqual(screen.page, "home")

    def test_home_is_the_same_in_the_whole_family(self):
        screen = self.sign_in()
        for text in ("Guten Tag.", "Alles an einem Ort. Einfach weiterschauen.", "Live-TV entdecken", "D E I N"):
            self.shows(text)
        screen._setting("layout", "classic")
        screen.go("home")
        for text in ("Live-TV", "Filme", "Serien"):
            self.shows(text)
        screen._setting("layout", "cinema")
        screen.go("home")
        self.shows("Kanal 1")


class PageTests(PluginCase):
    def test_the_refresh_button_says_what_it_does_in_every_language(self):
        labels = {"de": "Liste aktualisieren", "en": "Refresh library", "tr": "Listeyi yenile",
                  "fr": "Actualiser la liste", "it": "Aggiorna elenco"}
        for layout in LAYOUTS:
            screen = self.sign_in(layout)
            for language, label in labels.items():
                screen._setting("language", language)
                screen.render()
                key = ("nav", 8) if layout == "cinema" else ("header", "refresh")
                box = screen.scene.targets[key][0]
                self.shows(label)
                # Nothing in the same row covers it, and it ends before the clock.
                row = sorted(target[0] for name, target in screen.scene.targets.items() if name[0] == key[0] and target[0][1] == box[1])
                for left, right in zip(row, row[1:]):
                    self.assertLessEqual(left[0] + left[2], right[0], (layout, language))
                self.assertLess(box[0] + box[2], 1797)
            self.session.close(screen)

    def test_programme_is_requested_for_visible_channels_after_a_pause(self):
        screen = self.sign_in()
        screen.go("live")
        self.settle()
        self.requests[:] = []
        self.press("right", *["down"] * 20)
        self.assertEqual(self.requests.count("get_short_epg"), 0)
        self.settle()
        self.shows("Nachrichten")
        self.assertLessEqual(self.requests.count("get_short_epg"), 14)

    def test_series_page_plays_the_chosen_episode_and_returns_to_it(self):
        screen = self.sign_in()
        screen.go("series")
        self.press("right", "ok")
        self.settle()
        self.shows("Serientext")
        self.assertEqual(sorted(screen.opened["episodes"]), [1, 2, 3])
        screen.choose_season(2)
        self.focus("episodes", 3)
        name = screen.selected()["name"]
        self.press("ok")
        self.assertIsInstance(self.top, plugin.Player)
        self.assertEqual(self.top.item["name"], name)
        self.press("cancel")
        self.assertIs(self.top, screen)
        self.assertEqual((screen.opened["season"], screen.held), (2, ("episodes", 3)))
        self.press("cancel")
        self.assertEqual((screen.page, screen.opened, screen.held), ("series", None, ("titles", 0)))

    def test_playing_a_series_that_was_begun_asks_which_episode(self):
        screen = self.sign_in()
        screen.go("series")
        self.press("right", "ok")
        self.settle()
        first, second = screen.opened["episodes"][1][:2]
        screen.remember(first, 600, 1800)
        screen.play_series()
        self.settle()
        self.shows("Folge %d noch 20 Minuten anschauen" % first["episode"])
        self.shows("Folge %d anschauen" % second["episode"])
        self.press("down")
        self.assertEqual(screen.modal["index"], 2)
        self.press("up", "right", "ok")
        self.assertIsInstance(self.top, plugin.Player)
        self.assertEqual(self.top.item["id"], second["id"])

    def test_leaving_a_series_that_still_loads_is_safe(self):
        screen = self.sign_in()
        screen.go("series")
        self.press("right", "ok", "cancel")
        self.settle()
        self.assertEqual((screen.page, screen.opened), ("series", None))

    def test_favourites_history_and_search_use_the_titles_of_the_catalogue(self):
        screen = self.sign_in()
        film = screen.catalogue.items("vod")[0]
        channel = screen.catalogue.items("live")[4]
        screen.favorite(film)
        screen.favorite(channel)
        screen.remember(film, 600, 6000)
        self.assertNotIn("logo", screen.store.favorites_for(screen.pid)[0])
        screen.go("favorites")
        self.settle()
        self.shows("Kanal")
        self.assertIn("https://images.invalid/", str(screen.scene.pictures))
        screen.go("history")
        screen.choose_tab("history", "vod")
        self.settle()
        self.shows(film["name"])
        screen.go("search")
        screen.search()
        self.top.close("Film 7")
        self.settle()
        self.shows("Film 7")
        self.assertNotIn("Film 8", self.texts())

    def test_colour_keys(self):
        screen = self.sign_in()
        screen.go("live")
        self.press("right", "down", "yellow")
        self.assertEqual([row["id"] for row in screen.store.favorites_for(screen.pid)], ["2"])
        self.press("green")
        self.assertEqual(screen.held[0], "categories")
        self.press("right", "ok")
        self.assertIsNotNone(screen.preview)
        self.press("blue")
        self.assertIsInstance(self.top, plugin.Player)
        self.press("cancel")
        screen.go("vod")
        self.assertEqual(screen.titles("vod")[1]["name"], "Film 2")
        self.press("blue")
        self.assertEqual(screen.titles("vod")[1]["name"], "Film 10")
        self.press("green")
        self.assertEqual(screen.held, ("header", "field"))

    def test_large_catalogues_only_draw_what_is_visible(self):
        screen = self.sign_in()
        section = Section("vod")
        section.items = [make_item(n, "vod", "Titel %d" % n) for n in range(20000)]
        screen.catalogue.put(section)
        screen.invalidate()
        screen.go("vod")
        self.press("right")
        started = time.time()
        for _ in range(200):
            self.press("down")
        self.assertLess(time.time() - started, 4)
        self.assertLess(len(screen.scene.commands), 250)
        self.press("chminus")
        self.assertEqual(screen.held[0], "titles")

    def test_empty_library_says_so(self):
        self.sizes = {"live": 0, "vod": 0, "series": 0}
        screen = self.sign_in()
        for page in ("live", "vod", "series", "history", "favorites", "home"):
            screen.go(page)
            self.settle()
            self.assertIn(screen.held, screen.scene.targets, page)
            self.press("down", "right", "left", "up")
        self.assertIs(self.top, screen)


class SettingsTests(PluginCase):
    def test_every_section_opens_and_returns_to_its_tile(self):
        for layout in LAYOUTS:
            double.TIMERS[:] = []
            self.session = double.Session()
            screen = self.sign_in(layout)
            screen.go("settings")
            tiles = [key for key in screen.scene.targets if key[0] == "tiles"]
            self.assertGreaterEqual(len(tiles), 9)
            for tile in tiles:
                self.focus(*tile)
                self.press("ok")
                self.settle()
                self.assertTrue(screen.section, tile)
                self.assertIn(screen.held, screen.scene.targets)
                self.press("down", "down", "up")
                self.press("cancel")
                self.assertEqual((screen.section, screen.held), (None, tile))

    def test_choices_are_saved_for_the_next_start(self):
        screen = self.sign_in()
        self.assertEqual(screen.layout, "modern")
        for key, value in (("layout", "cinema"), ("language", "fr"), ("live_format", "m3u8"), ("player_type", 4097)):
            screen._setting(key, value)
        self.session.close(screen)
        screen = self.open_plugin()
        self.assertEqual((screen.page, screen.layout, screen.settings["language"]), ("home", "cinema", "fr"))
        self.shows("Accueil")
        screen.play(screen.catalogue.items("live")[0])
        self.assertTrue(self.session.nav.played[-1].path.endswith(".m3u8"))

    def test_three_styles_can_be_chosen(self):
        screen = self.sign_in()
        screen.open_section("general")
        screen.go("settings")
        screen.open_section("general")
        self.assertEqual([screen.settings[key] for key in ("theme", "live_format", "clock_format")], ["dark", "ts", "H24"])
        screen._setting("theme", "light")
        before = dict(screen.settings)
        for name, value in (("Klassisch", "classic"), ("Kino", "cinema"), ("Modern", "modern")):
            self.focus("options", "layout")
            self.press("ok")
            self.click(name)
            self.assertEqual(screen.layout, value)
            self.assertEqual(screen.held, ("options", "layout"))
            self.assertEqual(dict(screen.settings), dict(before, layout=value))
            self.shows("Farbschema")
            self.shows("Hell")

    def test_hidden_categories_disappear_everywhere(self):
        screen = self.sign_in()
        screen.store.toggle_category(screen.pid, "live", "2")
        screen.invalidate()
        screen.go("live")
        self.assertNotIn("Gruppe 2", self.texts())
        self.assertEqual(len(screen.titles("live")), 56)

    def test_parental_lock_blocks_the_player_and_survives_a_restart(self):
        screen = self.sign_in()
        screen.go("vod")
        self.press("right", "red")
        for digits in ("4837", "4830", "4837", "4837"):
            for digit in digits:
                self.press(digit)
            self.press("ok")
        self.assertEqual(screen.modal["kind"], "list")
        self.press("down", "down", "down", "down", "ok", "cancel")
        film = screen.titles("vod")[0]
        self.assertTrue(screen.store.locked(screen.pid, film))
        for digits in ("0317", "4837"):
            if digits == "0317":
                screen.play(film)
            self.assertEqual(self.session.nav.played, [])
            self.press(*digits)
            self.press("ok")
        self.assertIsInstance(self.top, plugin.Player)
        self.press("cancel")
        store = storage.Store(self.path)
        store.load()
        self.assertTrue(store.locked(screen.pid, film))
        with open(self.path, "rb") as handle:
            self.assertNotIn(b"4837", handle.read())

    def test_three_wrong_pins_cost_half_a_minute(self):
        screen = self.sign_in()
        screen.store.set_pin("4837")
        done = []
        screen.authorize(lambda: done.append(True))
        for _ in range(3):
            self.press(*"1111")
            self.press("ok")
        self.press(*"4837")
        self.press("ok")
        self.shows("Zu viele Versuche. Bitte 30 Sekunden warten.")
        self.assertEqual(done, [])
        screen.store.pin_after = 0
        self.press(*"4837")
        self.press("ok")
        self.assertEqual(done, [True])


class UpdateTests(PluginCase):
    def test_leaving_updates_before_the_download_ends_never_installs(self):
        screen = self.sign_in()
        screen.go("settings")
        screen.open_section("updates")
        directory = os.path.join(self.folder, "private")
        os.mkdir(directory)
        path = os.path.join(directory, "fixture.ipk")
        ready, finish = threading.Event(), threading.Event()

        def delayed(*_args):
            ready.set()
            finish.wait(3)
            with open(path, "wb") as target:
                target.write(b"synthetic")
            return path

        with patch.object(updater, "download", side_effect=delayed), \
                patch.object(install_update, "opkg_path", return_value="/usr/bin/opkg"), \
                patch.object(install_update.Installation, "start") as install:
            screen.update_offer = {"version": "9.0.0"}
            screen._download_update()
            self.assertTrue(ready.wait(1))
            self.press("cancel")
            finish.set()
            self.settle()
            install.assert_not_called()
        self.assertFalse(os.path.exists(directory))

    def test_automatic_check_runs_once_and_stays_quiet_offline(self):
        with patch.object(install_update, "opkg_path", return_value="/usr/bin/opkg"), \
                patch.object(updater, "check", side_effect=updater.UpdateError("network")) as check:
            first = self.open_plugin()
            self.assertEqual((first.update_note, first.modal), ("", None))
            self.session.close(first)
            second = self.open_plugin()
            self.assertEqual(check.call_count, 1)
            self.assertGreater(second.settings["last_update_check"], 0)


class EntryTests(unittest.TestCase):
    def test_skins_are_valid_and_name_every_widget(self):
        for fhd in (True, False):
            for player in (False, True):
                art, icons = skins.PLAYER_SLOTS if player else (skins.ART_SLOTS, skins.ICON_SLOTS)
                names = {"canvas"} | {"art%d" % n for n in range(art)} | {"icon%d" % n for n in range(icons)}
                if not player:
                    names |= {"video", "backdrop"}
                root = ElementTree.fromstring(skins.skin(fhd, player).strip().encode("utf-8"))
                self.assertEqual({widget.get("name") for widget in root.iter("widget")}, names)
                self.assertEqual(root.get("size"), "1920,1080" if fhd else "1280,720")

    def test_menu_entries_and_icon_for_each_resolution(self):
        for fhd, icon in ((True, "plugin-fhd.png"), (False, "plugin.png")):
            with patch.object(plugin, "_is_fhd", return_value=fhd):
                launch, primary = plugin.Plugins()
                self.assertEqual((launch.where, launch.icon), ([3, 1], icon))
                self.assertEqual(primary.fnc("mainmenu")[0][2], "dado_player")
                self.assertEqual(primary.fnc("setup"), [])


if __name__ == "__main__":
    unittest.main()
