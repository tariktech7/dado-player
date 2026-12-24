# -*- coding: utf-8 -*-
"""Two channels side by side: decoders, sound, full screen and choosing a channel."""
from __future__ import unicode_literals

import unittest

import enigma_double as double
from support import LAYOUTS, PluginCase
from DadoPlayer import multiview

LIVE = "http://tv.example/live/u/p/%s.ts"


class MultiviewTests(PluginCase):
    def setUp(self):
        PluginCase.setUp(self)
        del double.ServiceCenter.opened[:]

    def open_multiview(self, layout="modern"):
        self.library = self.sign_in(layout)
        self.library.open_multiview()
        self.assertIsInstance(self.top, multiview.Multiview)
        if self.top.modal:
            self.press("ok")
        return self.top

    def pick(self, down=0):
        self.press("ok", "ok", *["down"] * down)
        self.press("ok")

    def running(self):
        return [service.ref.path for service in double.ServiceCenter.opened if service.running]

    def both(self, layout="modern"):
        view = self.open_multiview(layout)
        self.pick()
        self.press("right")
        self.pick(1)
        return view

    def test_every_style_offers_it_and_the_notice_comes_once(self):
        for layout in LAYOUTS:
            screen = self.sign_in(layout)
            key = next(key for key in (("multiview", 0), ("actions", 2), ("nav", 6)) if key in screen.scene.targets and
                       key[0] == {"modern": "multiview", "classic": "actions", "cinema": "nav"}[layout])
            self.focus(*key)
            self.press("ok")
            self.assertIsInstance(self.top, multiview.Multiview, layout)
            self.assertEqual(bool(self.top.modal), layout == LAYOUTS[0])
            self.press(*["cancel"] * (2 if self.top.modal else 1))
            self.assertIs(self.top, screen)
            self.assertEqual(screen.held, key)
            self.session.close(screen)

    def test_the_button_on_the_home_page_is_reached_with_the_arrows(self):
        screen = self.sign_in()
        self.assertEqual(screen.held[0], "hero")
        self.press("up")
        self.assertEqual(screen.held, ("multiview", 0))
        self.press("up")
        self.assertEqual(screen.held[0], "header")
        self.press("down")
        self.assertEqual(screen.held, ("multiview", 0))
        self.press("down")
        self.assertEqual(screen.held[0], "hero")

    def test_the_sound_plays_on_the_main_decoder_and_moves_with_ok(self):
        for layout in LAYOUTS:
            view = self.both(layout)
            nav = self.session.nav
            self.assertEqual((view.audible, nav.played[-1].path, self.running()), (1, LIVE % 2, [LIVE % 1]))
            other = double.ServiceCenter.opened[-1]
            self.assertEqual((other.ref.kind, other.target), (1, (1, True)))
            self.press("left", "ok")
            self.assertEqual((view.audible, nav.played[-1].path, self.running()), (0, LIVE % 1, [LIVE % 2]))
            self.press("cancel")
            self.assertIs(self.top, self.library)
            self.assertEqual((self.running(), nav.service), ([], None))
            self.session.close(self.library)

    def test_never_more_than_two_pictures(self):
        view = self.both()
        self.assertEqual(len(view.windows), 2)
        self.press("left")
        for _ in range(3):
            self.press("up", "right", "ok")
            self.assertEqual(view.held[0], "pick")
            self.press("ok", "down", "down", "ok")
            self.assertLessEqual(len(self.running()), 1)

    def test_full_screen_stops_the_other_stream_until_return(self):
        view = self.both()
        played = len(self.session.nav.played)
        self.press("ok")
        self.assertTrue(view.full)
        self.assertEqual(self.running(), [])
        self.assertEqual(view.scene.targets, {})
        self.press("up")
        self.shows("‹ Zurück")
        view._hide_controls()
        self.assertEqual(view.scene.targets, {})
        self.press("cancel")
        self.assertEqual((view.full, view.held, self.running()), (False, ("window", 1), [LIVE % 1]))
        self.assertEqual(len(self.session.nav.played), played, "the picture in front goes on")

    def test_a_dead_stream_is_retried_and_then_replaced(self):
        view = self.open_multiview()
        self.pick()
        for _ in range(3):
            self.assertEqual(view.main.state, "loading")
            view._main_failed()
        self.assertEqual(view.main.state, "failed")
        self.shows("Stream nicht verfügbar")
        self.press("ok")
        self.assertEqual(view.held[0], "pick")

    def test_the_silent_window_reports_its_picture_and_restarts_after_a_standstill(self):
        view = self.both()
        service = double.ServiceCenter.opened[-1]
        self.assertEqual(view.other.state, "loading")
        service.position = 90000
        view._watch()
        self.assertEqual(view.other.state, "ready")
        for _ in range(multiview.STALLED + 1):
            view._watch()
        self.assertFalse(service.running)
        self.assertEqual((len(self.running()), view.other.state), (1, "loading"))

    def test_one_decoder_keeps_the_other_channel_for_later(self):
        self.replace(multiview, "decoders", lambda: 1)
        view = self.both()
        self.assertEqual(double.ServiceCenter.opened, [])
        self.shows("Zum Abspielen auswählen")
        self.press("left", "ok")
        self.assertEqual((view.audible, self.session.nav.played[-1].path), (0, LIVE % 1))

    def test_a_box_that_refuses_the_second_picture_says_so(self):
        self.replace(double.SilentService, "refuses", True)
        view = self.both()
        self.assertEqual((view.main.state, view.windows[0].state), ("loading", "failed"))
        self.shows("Stream nicht verfügbar")

    def test_back_goes_one_step_at_a_time_and_locked_channels_ask(self):
        view = self.open_multiview()
        self.press("ok", "down", "ok")
        self.shows("Favoriten")
        self.shows("Keine Sender in dieser Kategorie.")
        self.press("cancel")
        self.assertEqual(view.held, ("pick", 1))
        self.press("cancel")
        self.assertEqual((view.picker, view.held), (None, ("window", 0)))
        self.replace(view.store, "locked", lambda _pid, _item: True)
        self.replace(view.store, "has_pin", lambda: True)
        self.press("ok", "ok", "ok")
        self.assertEqual((view.modal["kind"], view.windows), ("pin", [None, None]))
        self.press("cancel")
        self.assertEqual(view.held, ("pick", 0))

    def test_long_lists_scroll_to_their_end(self):
        view = self.open_multiview()
        self.press("ok", "ok")
        self.press(*["down"] * 80)
        self.assertEqual(view.held, ("pick", 59))
        self.shows("Kanal 60")

    def test_the_second_decoder_gets_transport_streams(self):
        self.assertEqual(multiview.plain_stream("http://a:80/live/u/p/7.m3u8"), "http://a:80/live/u/p/7.ts")
        self.assertEqual(multiview.plain_stream("http://a/tv/index.m3u8"), "http://a/tv/index.m3u8")


if __name__ == "__main__":
    unittest.main()
