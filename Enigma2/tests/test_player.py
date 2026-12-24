# -*- coding: utf-8 -*-
"""Preview, full screen, seeking, resume and the next episode."""
from __future__ import unicode_literals

import unittest

import enigma_double as double
from support import LAYOUTS, PluginCase
from DadoPlayer import plugin, storage
from DadoPlayer.player import PTS


class PlayerTests(PluginCase):
    def start_film(self, position=0, length=6000):
        """The box plays and reports where it is."""
        service = self.session.nav.service
        service.length, service.position = length * PTS, position * PTS
        double.tick()
        double.tick()
        return service

    def test_first_ok_previews_the_channel_and_the_second_opens_it(self):
        screen = self.sign_in()
        screen.go("live")
        nav = self.session.nav
        self.press("right", "ok")
        self.assertIs(self.top, screen)
        self.assertEqual((len(nav.played), nav.played[-1].path), (1, "http://tv.example/live/u/p/1.ts"))
        self.press("ok")
        self.assertIsInstance(self.top, plugin.Player)
        self.assertEqual(len(nav.played), 1, "the running picture goes on without a restart")
        self.press("up")
        self.assertEqual(nav.played[-1].path, "http://tv.example/live/u/p/2.ts")
        self.press("down", "down")
        self.assertEqual(nav.played[-1].path, "http://tv.example/live/u/p/60.ts")
        self.press("0")
        self.assertEqual(self.top.item["id"], "1")
        self.press("ok")
        self.assertIs(self.top, screen)
        self.assertEqual((screen.preview["id"], screen.held), ("1", ("titles", 0)))
        self.assertEqual(nav.played[-1].path, "http://tv.example/live/u/p/1.ts")

    def test_the_satellite_channel_returns_when_the_plugin_closes(self):
        screen = self.sign_in()
        screen.play(screen.catalogue.items("live")[0])
        self.press("cancel")
        self.session.close(screen)
        self.assertEqual(self.session.nav.played[-1], "satellite")

    def test_programme_is_asked_once_while_zapping(self):
        screen = self.sign_in()
        self.settle()
        self.requests[:] = []
        screen.play(screen.catalogue.items("live")[20])
        self.press(*["chplus"] * 10)
        self.assertEqual(self.requests.count("get_short_epg"), 0)
        self.settle()
        self.assertEqual(self.requests.count("get_short_epg"), 1)
        self.assertEqual(self.top.item["id"], "31")
        self.shows("Nachrichten")

    def test_film_seeks_pauses_and_resumes(self):
        screen = self.sign_in()
        film = screen.catalogue.items("vod")[0]
        screen.play(film)
        player = self.top
        service = self.start_film(600)
        self.assertEqual((player.state, player.position, player.duration), ("playing", 600, 6000))
        self.press("right")
        self.assertEqual(service.position, player.position * PTS)
        self.assertGreater(player.position, 600)
        position = player.position
        self.press("ok")
        self.assertTrue(service.paused)
        self.press("cancel")
        self.assertEqual(screen.watched(film)["position"], position)
        screen.play_title(film)
        self.shows("Wiedergabe fortsetzen?")
        self.press("ok")
        # Leaving before the stream reports its length keeps the saved spot.
        self.press("cancel")
        self.assertEqual(screen.watched(film)["position"], position)
        screen.play(film, position)
        self.assertEqual(self.start_film().position, position * PTS)
        self.press("cancel")
        store = storage.Store(self.path)
        store.load()
        self.assertEqual(store.position_for(screen.pid, film), position)

    def test_a_finished_episode_offers_the_next_one(self):
        screen = self.sign_in()
        series = screen.catalogue.items("series")[0]
        screen.open(series)
        self.settle()
        self.focus("episodes", 0)
        self.press("ok")
        self.settle()
        player = self.top
        self.assertEqual(player.following["name"], screen.opened["episodes"][1][1]["name"])
        self.start_film(2690, 2700)
        player.eventmap[1]()
        self.assertEqual((player.state, player.held), ("ended", ("bar", "next")))
        self.press("ok")
        self.assertEqual(player.item["name"], screen.opened["episodes"][1][1]["name"])
        self.press("cancel")
        self.assertEqual(screen.opened["current"]["name"], player.item["name"])

    def test_a_broken_stream_tries_every_player_and_then_says_so(self):
        self.replace(plugin, "service_types", lambda: [4097, 5002])
        screen = self.sign_in()
        screen.play(screen.catalogue.items("vod")[0])
        player = self.top
        self.assertEqual(self.session.nav.played[-1].kind, 4097)
        player.eventmap[112]()
        self.assertEqual((self.session.nav.played[-1].kind, player.state), (5002, "loading"))
        player.eventmap[112]()
        self.assertEqual(player.state, "error")
        self.shows("Video kann nicht abgespielt werden.")

    def test_sound_tracks_can_be_changed(self):
        screen = self.sign_in()
        screen._setting("audio_language", "en")
        screen.play(screen.catalogue.items("vod")[0])
        service = self.session.nav.service
        service.languages = "deu", "eng", "fra"
        self.start_film(100)
        self.assertEqual(service.track, 1)
        self.press("info", "down", "ok")
        self.assertEqual(service.track, 2)

    def test_controls_disappear_and_come_back_in_every_style(self):
        screen = self.sign_in()
        for layout in LAYOUTS:
            screen._setting("layout", layout)
            screen.play(screen.catalogue.items("vod")[1])
            self.start_film(60)
            self.top.wake()
            self.shows("Film 2")
            self.top._hide()
            self.assertEqual(self.texts(), [])
            self.press("ok")
            self.shows("Film 2")
            for key in ("left", "right", "right", "right", "right", "up", "down", "blue", "cancel"):
                self.press(key)
                self.assertIn(self.top.held, self.top.scene.targets, (layout, key))
            self.press("cancel")
            self.assertIs(self.top, screen)


if __name__ == "__main__":
    unittest.main()
