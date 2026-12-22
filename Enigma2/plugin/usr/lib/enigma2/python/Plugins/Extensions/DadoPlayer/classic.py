# -*- coding: utf-8 -*-
"""Classic layout (no sidebar) for the Enigma2 plugin (Py 2.7 & 3.14)."""
from __future__ import unicode_literals

from .presentation import NAV, PALETTE, Scene, _cards

LIVE_ROWS = 9
GRID_COLUMNS = 6
GRID_ROWS = 2
CATEGORY_ROWS = 12

_TILE_COLORS = {
    "live": ("#2169BA", "#10376F"),
    "vod": ("#C5711B", "#79370E"),
    "series": ("#B43242", "#611523"),
}
_NAV_BY_KEY = dict((key, (icon, de, en)) for key, icon, de, en in NAV)
_BIG_KEYS = ("live", "vod", "series")
_ACTION_KEYS = ("history", "favorites", "profiles", "settings")


def _rgb(color):
    value = PALETTE.get(color, color).lstrip("#")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


def _mix_hex(top_color, bottom_color, ratio):
    top = _rgb(top_color)
    bottom = _rgb(bottom_color)
    return "#%02x%02x%02x" % tuple(
        int(round(top[c] + (bottom[c] - top[c]) * ratio)) for c in range(3)
    )


def _gradient(scene, box, top_color, bottom_color, steps=16):
    x, y, width, height = box
    count = max(1, min(16, steps, height))
    for index in range(count):
        y0 = y + (height * index) // count
        # Paint to the bottom edge so FHD 1.5x rounding never leaves 1 px seams.
        ratio = float(index) / float(max(1, count - 1))
        scene.fill((x, y0, width, y + height - y0), _mix_hex(top_color, bottom_color, ratio))


def _thick_outline(scene, box, thickness=4):
    x, y, w, h = box
    for line in (
        (x, y, w, thickness),
        (x, y + h - thickness, w, thickness),
        (x, y, thickness, h),
        (x + w - thickness, y, thickness, h),
    ):
        scene.fill(line, "accent")


def _header(scene, state, t):
    scene.fill((0, 0, 1280, 720), "background")
    scene.fill((24, 24, 1232, 54), "panel")
    signed_in = bool(state.get("signed_in"))
    view = state["view"]
    show_back = signed_in and view != "home"
    show_tools = signed_in and view not in ("detail", "context")
    if show_back:
        scene.target(("back", 0), (32, 31, 124, 40), t("Zurück", "Back"), size=17, icon="back")
        scene.art((166, 33, 36, 36), "brand")
        scene.text((210, 24, 250, 54), "Dado Player", 22, background="panel")
    else:
        scene.art((34, 33, 36, 36), "brand")
        scene.text((78, 24, 280, 54), "Dado Player", 22, background="panel")
    clock = state.get("clock") or ""
    status = state.get("status") or ""
    if show_tools:
        scene.text((466, 24, 412, 54), status, 15, "muted", "panel", "right")
        scene.target(("global", "search"), (888, 32, 186, 38), t("Suchen", "Search"), size=16, icon="search")
        scene.target(("global", "reload"), (1084, 32, 56, 38), icon="refresh")
        if clock:
            scene.text((1150, 24, 96, 54), clock, 19, background="panel", align="right")
    else:
        right = 1142 if clock else 1246
        scene.text((466, 24, max(80, right - 466), 54), status, 15, "muted", "panel", "right")
        if clock:
            scene.text((1150, 24, 96, 54), clock, 19, background="panel", align="right")
    scene.text((24, 672, 1232, 24), state.get("hints", ""), 15, "muted")


def _categories(scene, state, t):
    scene.text((24, 92, 260, 34), t("Kategorien", "Categories"), 22)
    counts = state.get("category_counts") or []
    active_index = state.get("category")
    for index, label in enumerate(state.get("categories", [])[:CATEGORY_ROWS]):
        y = 134 + index * 42
        box = (24, y, 260, 38)
        active = index == active_index
        bg = "selection" if active else "card"
        scene.target(("category", index), box)
        scene.fill(box, bg)
        count = counts[index] if index < len(counts) else None
        if count is not None:
            scene.text((34, y, 194, 38), label, 16, background=bg)
            scene.text((230, y, 44, 38), "%s" % count, 15, "muted", bg, "right")
        else:
            scene.text((34, y, 240, 38), label, 16, background=bg)


def _home(scene, state, t):
    scene.text((24, 94, 600, 42), t("Bibliothek", "Library"), 28)
    profile = state.get("profile") or ""
    if profile:
        scene.text((760, 100, 496, 32), profile, 18, "muted", align="right")
    big_specs = (
        ("live", 24, 436),
        ("vod", 484, 374),
        ("series", 882, 374),
    )
    for key, x, width in big_specs:
        box = (x, 150, width, 358)
        _, de, en = _NAV_BY_KEY[key]
        top_c, bot_c = _TILE_COLORS[key]
        scene.target(("nav", key), box)
        _gradient(scene, box, top_c, bot_c, 16)
        icon_size = 96
        scene.commands.append(("icon", scene.bounds((x + (width - icon_size) // 2, 240, icon_size, icon_size)),
                               "classic-%s" % key))
        label_ratio = float(400 - 150) / float(358)
        label_bg = _mix_hex(top_c, bot_c, label_ratio)
        scene.text((x + 16, 376, width - 32, 48), t(de, en), 32, "text", label_bg, "center")
    for index, key in enumerate(_ACTION_KEYS):
        icon, de, en = _NAV_BY_KEY[key]
        x = 24 + index * 313
        box = (x, 538, 293, 98)
        scene.target(("nav", key), box)
        scene.fill(box, "card")
        scene.icon(x + (293 - 24) // 2, 558, icon)
        scene.text((x + 10, 594, 273, 30), t(de, en), 19, "text", "card", "center")


def _live(scene, state, t):
    _categories(scene, state, t)
    scene.text((304, 92, 512, 34), state.get("title", ""), 24)
    entries = state.get("items", [])[:LIVE_ROWS]
    numbers = state.get("numbers") or []
    for index, item in enumerate(entries):
        y = 134 + index * 56
        box = (304, y, 512, 50)
        scene.target(("item", index), box)
        scene.fill(box, "card")
        number = numbers[index] if index < len(numbers) else None
        if number is not None and number != "":
            scene.text((310, y, 36, 50), "%s" % number, 15, "muted", "card", "right")
        logo_box = (354, y + 5, 40, 40)
        scene.fill(logo_box, "panel")
        scene.text(logo_box, (item.get("name") or "?")[:1], 21, "accent", "panel", "center")
        scene.art(logo_box, item.get("logo"), "card")
        scene.text((404, y + 3, 368, 24), item.get("name", ""), 18, background="card")
        scene.text((404, y + 27, 368, 19), item.get("programme", ""), 14, "muted", "card")
        scene.icon(782, y + 13, "favorite-filled" if item.get("favorite") else "favorites")
    if not entries:
        scene.wrapped((304, 144, 512, 160), state.get("empty", ""), 19, "background")
    scene.text((304, 636, 512, 26), state.get("page", ""), 15, "muted")

    scene.text((836, 92, 420, 34), t("Vorschau", "Preview"), 22)
    scene.fill((836, 134, 420, 500), "panel")
    scene.fill((848, 146, 396, 222), "background")
    scene.art((848, 146, 396, 222), state.get("selected_art"), "background")
    for index, line in enumerate((state.get("programme") or [])[:6]):
        scene.text((848, 382 + index * 35, 396, 30), line, 17, background="panel")
    if state.get("programme_progress") is not None:
        scene.progress((848, 608, 396, 6), state["programme_progress"])


def _grid(scene, state, t):
    _categories(scene, state, t)
    scene.text((304, 92, 952, 34), state.get("title", ""), 24)
    entries = state.get("items", [])[:GRID_COLUMNS * GRID_ROWS]
    _cards(scene, entries, 304, 134, 150, 240, GRID_COLUMNS)
    if not entries:
        scene.wrapped((304, 144, 560, 160), state.get("empty", ""), 19, "background")
    scene.text((304, 634, 952, 28), state.get("page", ""), 15, "muted")


def _detail(scene, state):
    scene.fill((24, 92, 1232, 570), "panel")
    scene.text((48, 112, 920, 50), state.get("title", ""), 34, background="panel")
    scene.wrapped((48, 170, 910, 96), state.get("description", ""), 19, "panel")
    scene.art((1016, 108, 212, 240), state.get("logo"), "panel")
    for index, (icon, label) in enumerate((state.get("actions") or [])[:4]):
        scene.target(("action", index), (48 + index * 230, 282, 216, 44), label, size=17, icon=icon)
    for index, label in enumerate((state.get("seasons") or [])[:5]):
        scene.target(("season", index), (48 + index * 234, 344, 222, 42), label,
                     index == state.get("season"), 17)
    _cards(scene, (state.get("episodes") or [])[:5], 48, 404, 228, 198, 5, "episode", landscape=True)
    scene.text((48, 616, 1180, 32), state.get("page", ""), 16, "muted", "panel")


def _rows(scene, state):
    scene.fill((24, 92, 1232, 570), "panel")
    scene.text((52, 110, 1176, 44), state.get("title", ""), 28, background="panel")
    rows = state.get("rows") or []
    if rows:
        step = min(44, max(28, 444 // len(rows)))
        height = max(24, step - 6)
        size = 19 if height >= 34 else 16
        for index, row in enumerate(rows[:15]):
            marked = row.endswith("  \u2713")
            scene.target(("row", index), (52, 166 + index * step, 1176, height),
                         row[:-3] if marked else row, size=size,
                         icon="selected" if marked else None)
    scene.text((52, 622, 1176, 30), state.get("page", ""), 16, "muted", "panel")


def compose_classic(state, fhd):
    s = Scene(fhd)
    t = state["translate"]
    _header(s, state, t)
    view = state["view"]
    if view == "home":
        _home(s, state, t)
    elif view == "live":
        _live(s, state, t)
    elif view in ("vod", "series", "favorites", "history", "search"):
        _grid(s, state, t)
    elif view == "detail":
        _detail(s, state)
    else:
        _rows(s, state)
    focus = state.get("focus")
    for key, box in s.targets:
        if key == focus:
            if key[0] == "nav" and key[1] in _BIG_KEYS:
                _thick_outline(s, box, 4)
            else:
                s.outline(box)
    return s
