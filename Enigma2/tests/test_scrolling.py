# -*- coding: utf-8 -*-
"""A slow box: keys pile up while it draws, and shrinking a picture holds up the remote."""
from __future__ import unicode_literals

import unittest

import enigma_double as double
from support import LAYOUTS, PluginCase
from DadoPlayer import stage


class ScrollingTests(PluginCase):
    def slow_list(self, layout="modern", page="live"):
        screen = self.sign_in(layout)
        screen.go(page)
        self.settle()
        self.press("right")
        self.replace(stage.Stage, "PAUSE", (60, 60))  # No second picture before the timer runs.
        self.pictures = 0
        draw = screen._show

        def show(scene):
            self.pictures += 1
            draw(scene)
        screen._show = show
        return screen

    def test_keys_that_pile_up_share_one_picture(self):
        for layout in LAYOUTS:
            screen = self.slow_list(layout)
            self.press("down")  # Draws at once and starts the pause.
            start, self.pictures = screen.held[1], 0
            self.press(*["down"] * 20)
            self.assertEqual((self.pictures, screen.held), (0, ("titles", start + 20)))
            screen.catch_up()
            self.assertEqual(self.pictures, 1)
            self.assertIn(("titles", start + 20), screen.scene.targets)
            screen.catch_up()
            self.assertEqual(self.pictures, 1)
            self.replace(stage.Stage, "PAUSE", (0, 0))
            self.setUp()

    def test_other_keys_act_on_the_card_that_has_the_focus(self):
        screen = self.slow_list(page="vod")
        self.press("down", "down", "down")
        item = screen.titles("vod")[screen.held[1]]
        self.press("ok")
        self.assertEqual(screen.opened["item"], item)

    def test_leaving_a_list_that_runs_ahead_finds_the_neighbour(self):
        screen = self.slow_list()
        self.press(*["down"] * 25)
        self.press("left")
        self.assertEqual(screen.held[0], "categories")
        self.press("down", "right")
        screen.catch_up()
        self.assertEqual(screen.held, ("titles", 25))

    def test_pictures_wait_until_the_list_rests(self):
        screen = self.sign_in()
        screen.go("live")
        self.settle()
        self.press("right")
        self.settle()
        asked = []
        screen.art._fetch = asked.append
        self.press(*["down"] * 15)
        self.assertEqual(asked, [])
        double.tick()
        self.assertTrue(asked)
        self.assertLessEqual(set(asked), set(screen.art.wanted))


if __name__ == "__main__":
    unittest.main()
