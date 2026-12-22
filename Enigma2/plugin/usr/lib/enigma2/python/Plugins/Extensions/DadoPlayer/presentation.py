# -*- coding: utf-8 -*-
"""Modern layout shared by the Enigma2 screen and the offline renderer."""
from __future__ import unicode_literals

import json
import os
import textwrap

from . import __version__ as VERSION

ROOT = os.path.dirname(__file__)
NAV = (
    ("home", "home", "Startseite", "Home"),
    ("live", "live", "Live TV", "Live TV"),
    ("vod", "vod", "Filme", "Movies"),
    ("series", "series", "Serien", "Series"),
    ("history", "history", "Fortsetzen", "Continue watching"),
    ("favorites", "favorites", "Favoriten", "Favorites"),
    ("search", "search", "Suche", "Search"),
    ("settings", "settings", "Einstellungen", "Settings"),
    ("profiles", "profiles", "Profile", "Profiles"),
)
LANGUAGES = (("de", "Deutsch"), ("en", "English"), ("tr", "Türkçe"),
             ("fr", "Français"), ("it", "Italiano"))


def _read(name):
    with open(os.path.join(ROOT, name), "rb") as handle:
        return json.loads(handle.read().decode("utf-8"))


PALETTE = _read("palette.json")
STRINGS = _read("translations.json")
SECTIONS = _read("settings-sections.json")


def translate(language, de, en):
    if language == "de":
        return de
    return STRINGS.get(en, {}).get(language) or en


class Scene(object):
    def __init__(self, fhd):
        self.scale = 1.5 if fhd else 1.0
        self.commands = []
        self.targets = []

    def bounds(self, box):
        return tuple(int(round(value * self.scale)) for value in box)

    def fill(self, box, color):
        self.commands.append(("fill", self.bounds(box), PALETTE.get(color, color)))

    def text(self, box, text, size=20, color="text", background="background", align="left"):
        text = " ".join(text.split())
        limit = max(1, int(box[2] / (size * .52)))
        if len(text) > limit:
            text = text[:limit-1].rstrip() + "…"
        self.commands.append(("text", self.bounds(box), text, int(round(size * self.scale)),
                              PALETTE.get(color, color), PALETTE.get(background, background), align))

    def wrapped(self, box, text, size, background):
        x, y, width, height = box
        lines = textwrap.wrap(" ".join(text.split()), max(8, int(width / (size * 0.63))))
        step = size + 6
        for index, line in enumerate(lines[:height // step]):
            self.text((x, y + index * step, width, step), line, size, background=background)

    def art(self, box, path, background="panel"):
        if path:
            self.commands.append(("art", self.bounds(box), path, PALETTE[background]))

    def icon(self, x, y, name):
        self.commands.append(("icon", self.bounds((x, y, 24, 24)), name))

    def target(self, key, box, label=None, active=False, size=20, icon=None):
        self.targets.append((key, box))
        if label is not None or icon:
            self.fill(box, "selection" if active else "card")
            x, y, width, height = box
            inset = 8
            if icon:
                self.icon(x + 8 if label else x + (width-24)//2, y + (height-24)//2, icon)
                inset = 36
            if label:
                self.text((x + inset, y, width - inset - 8, height), label, size,
                          background="selection" if active else "card")

    def outline(self, box):
        x, y, w, h = box
        for line in ((x, y, w, 2), (x, y+h-2, w, 2), (x, y, 2, h), (x+w-2, y, 2, h)):
            self.fill(line, "accent")

    def progress(self, box, fraction):
        x, y, width, height = box
        self.fill(box, "line")
        used = int(width * max(0, min(1, fraction)))
        if used:
            self.fill((x, y, used, height), "accent")


def _shell(scene, state, t):
    scene.fill((0, 0, 1280, 720), "background")
    signed_in = state.get("signed_in")
    current = state["view"]
    scene.fill((24, 21, 166 if signed_in else 54, 654), "panel")
    scene.art((32, 27, 38, 38), "brand")
    scene.fill((200, 21, 1056, 50), "panel")
    scene.text((214, 21, 450, 50), "Dado Player", 24, background="panel")
    scene.text((474, 21, 490 if signed_in else 762, 50), state.get("status", ""), 16, "muted", "panel", "right")
    if signed_in and current not in ("detail", "context"):
        scene.target(("global", "search"), (977, 28, 180, 36), t("Suchen", "Search"), size=17, icon="search")
        scene.target(("global", "reload"), (1166, 28, 74, 36), icon="refresh")
        for index, (key, icon, de, en) in enumerate(NAV):
            scene.target(("nav", key), (30, 82 + 61*index, 154, 48),
                         t(de, en), key == current, 16, icon=icon)
    scene.text((210, 681, 1030, 28), state.get("hints", ""), 16, "muted")


def _cards(scene, entries, x, y, w, h, columns, key="item", artwork=True, landscape=False):
    for index, item in enumerate(entries):
        xx, yy = x + index % columns * (w + 10), y + index // columns * (h + 10)
        scene.target((key, index), (xx, yy, w, h))
        scene.fill((xx, yy, w, h), "card")
        if artwork:
            aw = w - 8 if landscape else min(w - 8, (h - 35) * 2 // 3)
            box = (xx + (w - aw)//2, yy + 4, aw, h - 34)
            scene.fill(box, "panel")
            scene.text(box, item.get("name", "?")[:1], 29, "accent", "panel", "center")
            scene.art(box, item.get("logo"))
            if "favorite" in item:
                scene.icon(xx+w-28, yy+7, "favorite-filled" if item["favorite"] else "favorites")
        scene.text((xx + 6, yy + (h - 30 if artwork else 0), w - 12, 30 if artwork else h),
                   item.get("name", ""), 17, background="card")


def compose(state, fhd):
    s = Scene(fhd)
    t = state["translate"]
    _shell(s, state, t)
    view = state["view"]
    if view == "home":
        s.text((214, 88, 736, 26), t("Dein Programm", "Your programming"), 18, "accent")
        s.text((214, 116, 736, 52), state.get("welcome", ""), 36)
        item = state.get("hero")
        rails = state.get("rails", ())
        fresh = not item and len(rails) == 1 and rails[0][0] == 4
        s.fill((214, 181, 736, 80 if fresh else 203), "panel")
        s.text((232, 190, 414, 32), t("Weiter ansehen", "Continue watching"), 20, "accent", "panel")
        if item:
            s.text((232, 226, 416, 40), item["name"], 26, background="panel")
            s.art((660, 186, 282, 193), item.get("logo"))
            s.target(("hero", 0), (232, 279, 240, 46), t("Fortsetzen", "Continue"), icon="play")
            s.progress((232, 351, 410, 4), state.get("progress", 0))
        else:
            s.wrapped((232, 228, 490, 85), t("Starte einen Sender oder Titel.", "Play a channel or title."), 19, "panel")
        for index, rail in enumerate(rails):
            number, title, items = rail
            y = 275 if fresh else 391 + index * 117
            s.text((214, y, 736, 27), title, 19)
            height = 280 if fresh else (200 if len(rails) == 1 else 85)
            _cards(s, items, 214, y+27, 176, height, 4, "rail%d" % number, landscape=number == 0 or height < 100)
        s.fill((966, 88, 276, 536), "panel")
        s.text((980, 101, 249, 30), t("Deine Sender", "Your channels"), 23, background="panel")
        for index, item in enumerate(state.get("channels", [])):
            y = 144 + index*65
            s.target(("channel", index), (980, y, 248, 55))
            s.fill((980, y, 248, 55), "card")
            s.text((986, y+5, 43, 45), item["name"][:1], 23, "accent", "card", "center")
            s.art((986, y+5, 43, 45), item.get("logo"), "card")
            s.text((1037, y, 183, 55), item["name"], 17, background="card")
        for index, (key, label) in enumerate(state["shortcuts"]):
            s.target(("shortcut", key), (214 + index * 244, 629, 232, 42), label, size=18)
    elif view in ("live", "vod", "series", "favorites", "history", "search"):
        live = view == "live"
        s.text((213, 82, 205, 38), t("Kategorien", "Categories"), 24)
        for index, label in enumerate(state["categories"]):
            s.target(("category", index), (214, 132 + index * 41, 202, 37), label,
                     index == state.get("category"), 17)
        x = 432
        s.text((x, 82, 778, 41), state["title"], 27)
        entries = state["items"]
        if live:
            for index, item in enumerate(entries):
                y = 132 + index * 60
                s.target(("item", index), (x, y, 398, 54))
                s.fill((x, y, 398, 54), "card")
                s.text((x+5, y+6, 45, 42), item["name"][:1], 24, "accent", "card", "center")
                s.art((x+5, y+6, 45, 42), item.get("logo"), "card")
                s.icon(x+365, y+15, "favorite-filled" if item.get("favorite") else "favorites")
                s.text((x+57, y+2, 302, 26), item["name"], 19, background="card")
                s.text((x+57, y+27, 302, 24), item.get("programme", ""), 15, "muted", "card")
            s.fill((846, 127, 396, 500), "panel")
            s.text((862, 140, 368, 35), t("Programm", "Programme"), 24, background="panel")
            s.fill((862, 183, 364, 148), "background")
            s.art((862, 183, 364, 148), state.get("selected_art"), "background")
            for index, line in enumerate(state.get("programme", [])[:5]):
                s.text((862, 347 + index * 37, 364, 33), line, 18, background="panel")
            if state.get("programme_progress") is not None:
                s.progress((862, 546, 364, 5), state["programme_progress"])
        else:
            _cards(s, entries, x, 132, 124, 225, 6)
        if not entries:
            s.wrapped((x, 143, 390, 175), state["empty"], 20, "background")
        s.text((x, 628, 810, 39), state.get("page", ""), 17, "muted")
    elif view == "detail":
        s.fill((26, 82, 1220, 582), "panel")
        s.target(("back", 0), (44, 94, 146, 40), t("Zurück", "Back"), size=18, icon="back")
        s.text((44, 138, 770, 56), state["title"], 39, background="panel")
        s.wrapped((46, 203, 700, 88), state.get("description", ""), 20, "panel")
        s.art((1038, 96, 166, 249), state.get("logo"), "panel")
        for index, (icon, label) in enumerate(state["actions"]):
            s.target(("action", index), (44 + index * 226, 298, 216, 43), label, size=17, icon=icon)
        for index, label in enumerate(state.get("seasons", [])):
            s.target(("season", index), (44 + index * 238, 356, 228, 42), label,
                     index == state.get("season"), 17)
        _cards(s, state.get("episodes", []), 44, 416, 227, 184, 5, "episode", landscape=True)
        s.text((44, 612, 1146, 38), state.get("page", ""), 17, "muted", "panel")
    else:
        s.text((221, 88, 954, 52), state["title"], 33)
        for index, row in enumerate(state.get("rows", [])):
            marked = row.endswith("  ✓")
            s.target(("row", index), (221, 148 + index * 51, 1003, 43),
                     row[:-3] if marked else row, size=20, icon="selected" if marked else None)
        s.text((221, 620, 1003, 40), state.get("page", ""), 17, "muted")
    focus = state.get("focus")
    for key, box in s.targets:
        if key == focus:
            s.outline(box)
    return s


def player_scene(fhd, title, status, fraction, hints):
    s = Scene(fhd)
    s.fill((0, 0, 1280, 160), "#ff000000")
    s.fill((35, 40, 1210, 100), "background")
    s.text((51, 44, 1178, 34), title, 24)
    s.text((51, 79, 1178, 25), status, 17, "muted")
    if fraction is not None:
        s.progress((51, 106, 1178, 5), fraction)
    s.text((51, 112, 1178, 25), hints, 15, "muted")
    return s
