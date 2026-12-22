# -*- coding: utf-8 -*-
"""Layout invariants for the classic Enigma2 mode across all views (HD & FHD)."""
from __future__ import unicode_literals

import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN_PARENT = os.path.join(
    os.path.dirname(HERE), "plugin", "usr", "lib", "enigma2", "python", "Plugins", "Extensions"
)
if PLUGIN_PARENT not in sys.path:
    sys.path.insert(0, PLUGIN_PARENT)

from DadoPlayer import classic  # noqa: E402
from DadoPlayer.presentation import translate  # noqa: E402
from DadoPlayer.skins import ART_SLOTS  # noqa: E402

MARGIN = 24
WIDTH = 1280
HEIGHT = 720


def _t(de, en):
    return translate("de", de, en)


def _base_state(view, signed_in=True, focus=None):
    return {
        "view": view,
        "signed_in": signed_in,
        "translate": _t,
        "clock": "18:09",
        "profile": "Demo",
        "status": "Verbunden" if signed_in else "Nicht angemeldet",
        "hints": "OK öffnen  •  Zurück",
        "title": "Titel %s" % view,
        "page": "Seite 1 von 2",
        "empty": "Keine Einträge",
        "focus": focus,
    }


def _sample_states():
    cats = ["Kategorie %d" % i for i in range(classic.CATEGORY_ROWS)]
    cat_counts = [i * 3 if i % 2 == 0 else None for i in range(classic.CATEGORY_ROWS)]
    live_items = [
        {
            "name": "Sender %d" % (i + 1),
            "logo": "http://127.0.0.1/logo%d.png" % i,
            "programme": "Jetzt: Sendung %d" % (i + 1),
            "favorite": i % 2 == 0,
        }
        for i in range(classic.LIVE_ROWS)
    ]
    grid_items = [
        {
            "name": "Film %d" % (i + 1),
            "logo": "http://127.0.0.1/poster%d.png" % i,
            "favorite": True,
        }
        for i in range(classic.GRID_COLUMNS * classic.GRID_ROWS)
    ]
    states = [
        ("home", dict(_base_state("home", focus=("nav", "live")))),
        (
            "live",
            dict(
                _base_state("live", focus=("item", 0)),
                categories=cats,
                category=0,
                category_counts=cat_counts,
                items=live_items,
                numbers=[i + 1 for i in range(classic.LIVE_ROWS)],
                selected_art="http://127.0.0.1/preview.png",
                programme=["18:00 Tagesschau", "Nachrichten", "18:15 Wetter", "Heute"],
                programme_progress=0.45,
            ),
        ),
    ]
    for view in ("vod", "series", "favorites", "history", "search"):
        states.append(
            (
                view,
                dict(
                    _base_state(view, focus=("item", 0)),
                    categories=cats,
                    category=2,
                    category_counts=cat_counts,
                    items=grid_items,
                ),
            )
        )
    states.append(
        (
            "detail",
            dict(
                _base_state("detail", focus=("action", 0)),
                description="Eine spannende Testbeschreibung über mehrere Zeilen für die Detailansicht.",
                logo="http://127.0.0.1/detail.png",
                actions=[("play", "Abspielen"), ("favorites", "Favorit")],
                seasons=["Staffel 1", "Staffel 2", "Staffel 3"],
                season=0,
                episodes=[
                    {"name": "Folge %d" % (i + 1), "logo": "http://127.0.0.1/ep%d.png" % i}
                    for i in range(5)
                ],
            ),
        )
    )
    for view in ("settings", "setting", "profiles", "context", "visibility"):
        states.append(
            (
                view,
                dict(
                    _base_state(view, focus=("row", 0)),
                    rows=["Eintrag %d%s" % (i + 1, "  \u2713" if i == 1 else "") for i in range(8)],
                ),
            )
        )
    states.append(
        (
            "login",
            dict(
                _base_state("login", signed_in=False, focus=("row", 0)),
                rows=["Xtream-Anmeldung", "M3U-Link hinzufügen", "Profil laden"],
            ),
        )
    )
    return states


def _overlaps(a, b):
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    return ax < bx + bw and ax + aw > bx and ay < by + bh and ay + ah > by


class ClassicLayoutTests(unittest.TestCase):
    def test_constants_and_icon_assets(self):
        self.assertLessEqual(classic.CATEGORY_ROWS, 12)
        self.assertGreater(classic.LIVE_ROWS, 0)
        self.assertGreater(classic.GRID_COLUMNS, 0)
        self.assertGreater(classic.GRID_ROWS, 0)
        icon_dir = os.path.join(os.path.dirname(classic.__file__), "icons")
        for kind in ("live", "vod", "series"):
            for suffix in ("hd", "fhd"):
                path = os.path.join(icon_dir, "classic-%s-%s.png" % (kind, suffix))
                self.assertTrue(os.path.isfile(path), "missing icon: %s" % path)

    def test_all_views_hd_and_fhd(self):
        for fhd in (False, True):
            scale = 1.5 if fhd else 1.0
            screen_w = int(round(WIDTH * scale))
            screen_h = int(round(HEIGHT * scale))
            for name, state in _sample_states():
                scene = classic.compose_classic(state, fhd)
                keys = [key for key, _ in scene.targets]
                boxes = scene.targets

                # 1. Required targets and forbidden controls
                if name == "home":
                    for expected in (
                        ("nav", "live"),
                        ("nav", "vod"),
                        ("nav", "series"),
                        ("nav", "history"),
                        ("nav", "favorites"),
                        ("nav", "profiles"),
                        ("nav", "settings"),
                        ("global", "search"),
                        ("global", "reload"),
                    ):
                        self.assertIn(expected, keys, "%s missing %r" % (name, expected))
                    self.assertNotIn(("nav", "multiview"), keys)
                    self.assertNotIn(("back", 0), keys)
                elif name == "login":
                    self.assertNotIn(("back", 0), keys)
                    self.assertNotIn(("global", "search"), keys)
                    self.assertNotIn(("global", "reload"), keys)
                else:
                    self.assertIn(("back", 0), keys, "%s missing back" % name)
                    if name in ("detail", "context"):
                        self.assertNotIn(("global", "search"), keys)
                        self.assertNotIn(("global", "reload"), keys)
                    else:
                        self.assertIn(("global", "search"), keys)
                        self.assertIn(("global", "reload"), keys)

                if name == "live":
                    self.assertIn(("category", 0), keys)
                    self.assertIn(("item", 0), keys)
                elif name in ("vod", "series", "favorites", "history", "search"):
                    self.assertIn(("category", 0), keys)
                    self.assertIn(("item", classic.GRID_COLUMNS * classic.GRID_ROWS - 1), keys)
                elif name == "detail":
                    self.assertIn(("action", 0), keys)
                    self.assertIn(("season", 0), keys)
                    self.assertIn(("episode", 0), keys)
                elif name != "home":
                    self.assertIn(("row", 0), keys)

                # 2. All targets inside 24 px margin and non-overlapping
                for i, (key_a, box_a) in enumerate(boxes):
                    x, y, w, h = box_a
                    self.assertGreaterEqual(x, MARGIN, "%s %r x=%d" % (name, key_a, x))
                    self.assertGreaterEqual(y, MARGIN, "%s %r y=%d" % (name, key_a, y))
                    self.assertLessEqual(x + w, WIDTH - MARGIN, "%s %r right=%d" % (name, key_a, x + w))
                    self.assertLessEqual(y + h, HEIGHT - MARGIN, "%s %r bottom=%d" % (name, key_a, y + h))
                    for key_b, box_b in boxes[i + 1:]:
                        self.assertFalse(
                            _overlaps(box_a, box_b),
                            "%s overlap %r %r vs %r %r" % (name, key_a, box_a, key_b, box_b),
                        )

                # 3. Every draw command inside scaled screen
                for cmd in scene.commands:
                    bx, by, bw, bh = cmd[1]
                    self.assertGreaterEqual(bx, 0, "%s %r" % (name, cmd))
                    self.assertGreaterEqual(by, 0, "%s %r" % (name, cmd))
                    self.assertLessEqual(bx + bw, screen_w, "%s %r" % (name, cmd))
                    self.assertLessEqual(by + bh, screen_h, "%s %r" % (name, cmd))

                # 4. Art + icon slot limit
                slots = sum(1 for cmd in scene.commands if cmd[0] in ("art", "icon"))
                self.assertLessEqual(slots, ART_SLOTS, "%s uses %d slots > %d" % (name, slots, ART_SLOTS))

                # 5. Focus outline actually emitted
                if state.get("focus") in keys:
                    fills = [cmd for cmd in scene.commands if cmd[0] == "fill"]
                    self.assertGreater(len(fills), 0)

    def test_home_gradient_fill_budget(self):
        scene = classic.compose_classic(_base_state("home", focus=("nav", "live")), False)
        # 3 big tiles * max 16 strips = 48 gradient strips + shell/cards/outline
        fills = [cmd for cmd in scene.commands if cmd[0] == "fill"]
        self.assertLessEqual(len(fills), 70)


if __name__ == "__main__":
    unittest.main()
