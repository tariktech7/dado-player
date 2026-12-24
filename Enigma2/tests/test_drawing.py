# -*- coding: utf-8 -*-
"""What reaches the canvas: only the changes, always the same picture, never outside the page."""
from __future__ import unicode_literals

import json
import os
import re
import struct
import unittest
import zlib
from array import array

import enigma_double as double
from support import LAYOUTS, MAIN_PAGES, PluginCase
from DadoPlayer import artwork, scene, skins

ICONS = os.path.join(double.PLUGIN_PARENT, "DadoPlayer", "icons")


class Paper(object):
    """A canvas that keeps its pixels."""

    def __init__(self, factor):
        self.factor = factor
        self.width, self.height = int(round(1920 * factor)), int(round(1080 * factor))
        self.rows = [array("L", [0]) * self.width for _ in range(self.height)]
        self.painted = 0

    def fill(self, box, color):
        x, y, width, height = box
        assert x >= 0 and y >= 0 and x + width <= self.width and y + height <= self.height, box
        assert width > 0 and height > 0, box
        line = array("L", [color]) * width
        for row in range(y, y + height):
            self.rows[row][x:x + width] = line
        self.painted += width * height

    def text(self, command):
        # The box cuts a line that hangs over the edge of the page.
        self.fill(scene.intersect(command[1], (0, 0, self.width, self.height)), zlib.crc32(repr(command).encode("utf-8")))

    def paint(self, commands, areas=None):
        for area in [(0, 0, self.width, self.height)] if areas is None else areas:
            scene.paint(commands, area, self.fill, self.text, self.factor)


class DrawingTests(PluginCase):
    KEYS = "down", "right", "down", "right", "down", "down", "left", "chminus", "up", "right"

    def walk(self, layout, factor):
        screen = self.sign_in(layout)
        screen.factor = factor
        screen.render()
        paper, shown = Paper(factor), None
        for page in MAIN_PAGES:
            screen.go(page)
            self.settle()
            for count, key in enumerate(("",) + self.KEYS):
                if key:
                    self.press(key)
                commands = screen.scene.commands
                paper.paint(commands, scene.damage(shown, commands) if shown else None)
                shown = commands
                self.check_slots(screen.scene)
                if count % 4 == 2:
                    fresh = Paper(factor)
                    fresh.paint(commands)
                    self.assertEqual(paper.rows, fresh.rows, (layout, page, count, key))

    def check_slots(self, page):
        self.assertLessEqual(len(page.pictures), skins.ART_SLOTS)
        self.assertLessEqual(len(page.icons), skins.ICON_SLOTS)
        for (name, _tint), size, _, _, _, _, _ in page.icons:
            self.assertTrue(os.path.isfile(os.path.join(ICONS, name + ".png")), name)

    def test_drawing_the_changes_gives_the_whole_picture_modern(self):
        self.walk("modern", 1.0)

    def test_drawing_the_changes_gives_the_whole_picture_classic(self):
        self.walk("classic", 2 / 3.0)

    def test_drawing_the_changes_gives_the_whole_picture_cinema(self):
        self.walk("cinema", 2 / 3.0)

    def test_every_icon_exists_for_both_resolutions(self):
        for layout in LAYOUTS:
            for factor in (1.0, 2 / 3.0):
                double.TIMERS[:] = []
                self.session = double.Session()
                screen = self.sign_in(layout)
                screen.factor = factor
                screen.open(screen.catalogue.items("series")[0])
                self.settle()
                self.check_slots(screen.scene)
                screen.play(screen.catalogue.items("live")[0])
                self.check_slots(self.top.scene)
                self.press("cancel")
                screen.play(screen.catalogue.items("vod")[0])
                self.check_slots(self.top.scene)
                self.press("cancel")

    def test_one_step_in_a_list_paints_little(self):
        screen = self.sign_in()
        screen.go("live")
        self.press("right", *["down"] * 15)
        self.settle()
        before = screen.scene.commands
        self.press("down")
        paper = Paper(1.0)
        paper.paint(screen.scene.commands, scene.damage(before, screen.scene.commands))
        self.assertLess(paper.painted, 1920 * 1080 // 4)

    def test_dialogs_hide_what_lies_below(self):
        screen = self.sign_in()
        targets = set(screen.scene.targets)
        screen.ask_exit()
        self.assertFalse(targets & set(screen.scene.targets))
        self.assertEqual(screen.scene.pictures, [])


class TextTests(unittest.TestCase):
    def test_long_text_is_wrapped_and_cut(self):
        lines = scene.wrap("Eine lange Beschreibung mit vielen Wörtern " * 5, 0, 28, 400, 3)
        self.assertEqual(len(lines), 3)
        self.assertTrue(lines[-1].endswith("…"))
        for line in lines:
            self.assertLessEqual(scene.text_width(line, 0, 28), 400)
        self.assertEqual(scene.shorten("Kurz", 0, 28, 400), "Kurz")

    def test_letters_of_five_languages_have_a_width(self):
        known = scene.WIDTHS[0]
        with open(os.path.join(double.PLUGIN_PARENT, "DadoPlayer", "translations.json"), "rb") as handle:
            letters = set(re.sub(r"\s", "", "".join(text for row in json.loads(handle.read().decode("utf-8")).values()
                                                    for text in row.values())))
        self.assertEqual(sorted(letter for letter in letters if letter.isalpha() and letter not in known), [])


class IconTests(unittest.TestCase):
    def test_icons_take_the_colour_of_the_text(self):
        with open(os.path.join(ICONS, "heart-32.png"), "rb") as handle:
            data = artwork.tinted(handle.read(), 0xFF8000)
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        place, kinds = 8, []
        while place < len(data):
            size, kind = struct.unpack(">I4s", data[place:place + 8])
            body = data[place + 8:place + 8 + size]
            self.assertEqual(struct.unpack(">I", data[place + 8 + size:place + 12 + size])[0], zlib.crc32(kind + body) & 0xFFFFFFFF)
            if kind == b"PLTE":
                self.assertEqual(set(body[index:index + 3] for index in range(0, size, 3)), {b"\xff\x80\x00"})
            kinds.append(kind)
            place += size + 12
        self.assertEqual((kinds[0], kinds[-1]), (b"IHDR", b"IEND"))
        self.assertIn(b"PLTE", kinds)


if __name__ == "__main__":
    unittest.main()
