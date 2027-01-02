# -*- coding: utf-8 -*-
"""The pages of the Modern and Classic styles, and dialogs for all three. No Enigma imports.

Every number is the size or place of the same element in the other Dado Players.
"""
from __future__ import division, unicode_literals

from .catalog_ui import AREAS, follow
from .models import KIND_EPISODE, KIND_LIVE, KIND_SERIES, KIND_VOD, item_key
from .presentation import NAV, SETTINGS, VERSION, clock, long_date, play_time
from .scene import BOLD, CLEAR, REGULAR, SEMIBOLD, THEMES, Flow, Rows, Scene, mix


def edge(offset, index, visible, total):
    """Scroll only when the focused card would leave the picture."""
    return max(0, min(max(min(offset, index), index - visible + 1), total - visible))


def second_row(offset, index, visible, total):
    """Poster rows: the focused one is the second on screen."""
    return max(0, min(index - 1, total - visible))


class Pages(object):
    def __init__(self, ui, scene):
        self.ui, self.s, self.t = ui, scene, ui.t
        self.modern = ui.layout == "modern"
        self.cinema = ui.layout == "cinema"
        # The menu of the modern style unfolds while it has the focus.
        self.shift = 246 if self.modern and ui.held[0] == "nav" and ui.page not in ("profiles", "form", "loading") else 0
        self.lift = -8 if self.cinema else 0
        theme = scene.theme
        if self.cinema:
            self.sheen = theme["panel"], theme["panel"]
        else:
            self.sheen = mix(theme["card"], 0xFFFFFF, .11), mix(theme["panel"], 0xFFFFFF, .02)

    # Building blocks

    def focused(self, *key):
        return self.ui.held == key and not self.ui.modal

    def cursor(self, zone, total, visible, columns=1, page=None, start=0, rule=follow):
        """Register a group of cards. Returns the focused card and the first visible row or column."""
        held = self.ui.held
        cursor = self.ui.cursor(zone, start)
        if held[0] == zone and isinstance(held[1], int):
            cursor[0] = held[1]
        cursor[0] = max(0, min(cursor[0], total - 1))
        if held[0] == zone:
            self.ui.held = zone, cursor[0]
        if columns > 1 and rule is not edge:
            cursor[1] = rule(cursor[1], cursor[0] // columns, visible, (total + columns - 1) // columns)
        else:
            cursor[1] = rule(cursor[1], cursor[0], visible, total)
        self.s.flows[zone] = Flow(total, columns, page or visible * (columns if rule is not edge else 1))
        return cursor

    def glass(self, box, radius, line="header_line"):
        # The light falls in steeply: down a high box, along a wide one.
        self.s.round(box, radius, self.sheen[0], line, 1, self.sheen[1], box[2] > box[3] * 3.7)

    def on_glass(self, box, x, y=0):
        share = (x - box[0]) / float(box[2]) if box[2] > box[3] * 3.7 else (y - box[1]) / float(box[3])
        return mix(self.sheen[0], self.sheen[1], max(0, min(1, share)))

    def surface(self, key, box, radius, color="tile", line="edge", inverted=False):
        """Background of a button. Returns its colour for the text on it."""
        s, focused = self.s, self.focused(*key)
        if focused and self.cinema and inverted:
            s.round(box, radius, "focus")
            return s.color("focus")
        color = s.color(color)
        # White on white: the main button of the cinema style takes the accent colour as frame.
        ring = "focus" if color != s.color("focus") else "accent"
        s.round(box, 8 if self.cinema and radius in (14, 15, 18) else radius, color, ring if focused else line, 4 if focused else 1)
        return color

    def button(self, key, box, label, action, size=28, weight=REGULAR, primary=False, selected=False, radius=18,
               align="center", pad=21, enabled=True, item=None, color=None):
        s = self.s
        ink = 0xFFFFFF if color == "back" else "primary_text" if primary else "select_text" if selected else "text"
        on = self.surface(key, box, radius, color or ("primary" if primary else "select" if selected else "tile"),
                          None if primary or selected else "edge")
        x, y, width, height = box
        if not enabled:
            ink = mix(on, s.color(ink), .45)
        s.text((x + pad, y, width - 2 * pad, height), label, size, ink, weight, align, on)
        if enabled:
            s.target(key, box, action, item)

    def text_button(self, key, x, y, height, label, action, size=28, pad=22, **options):
        """A button as wide as its text. Returns its right edge."""
        width = self.s.measure(label, size, options.get("weight", REGULAR)) + 2 * pad
        self.button(key, (x, y, width, height), label, action, size, pad=0, **options)
        return x + width

    def logo(self, box, item, radius=10, back="panel"):
        """A channel logo or a small cover, never cut."""
        self.s.round(box, radius, back)
        self.s.art(box, self.ui.picture(item, box[2]), radius, "contain", back)

    def star(self, x, y, item, on_art=False):
        marked = item_key(item) in self.ui.favorite_keys
        if on_art:
            self.s.icon((x, y, 32, 47), "badge-on" if marked else "badge-off")
        else:
            self.s.icon((x, y, 22, 22), "star" if marked else "star-open", "star" if marked else "muted")

    def bar(self, box, share):
        """Progress on top of a picture."""
        x, y, width, height = box
        self.s.icon(box, "bar-track", None, 600)
        if share > 0:
            self.s.icon((x, y, max(4, width * min(1, share)), height), "bar", "accent", 600)

    def heading(self, text, x, y, width, size=32, weight=BOLD, height=60, **options):
        self.s.text((x, y, width, height), text, size, "text", weight, **options)

    def legend(self, right, y, labels, gap=18, frame=False):
        """The four colour keys. Laid out from the right edge."""
        s = self.s
        widths = [18 + s.measure(label, 19) for label in labels]
        x = right - sum(widths) - gap * (len(labels) - 1)
        on = None
        if frame:
            box = (x - 13, y - 9, right - x + 26, 42)
            s.round(box, 12, "panel", "line")
            on = "panel"
        for label, width, color in zip(labels, widths, s.theme["shortcuts"]):
            s.round((x, y + 7, 10, 10), 5, color)
            s.text((x + 18, y, width, 24), label, 19, "muted", on=on)
            x += width + gap

    # Frame around the pages

    def draw(self):
        ui = self.ui
        if ui.page in ("profiles", "form", "loading"):
            getattr(self, "page_" + ui.page)()
            return
        if ui.opened:
            self.detail(ui.opened)
            return
        self.frame()
        if ui.page in (KIND_VOD, KIND_SERIES):
            self.catalogue(ui.page)
        else:
            getattr(self, "page_" + ui.page)()

    def frame(self):
        if self.modern:
            self.rail()
        self.header()

    def header(self):
        s, ui, t = self.s, self.ui, self.t
        section = ui.page == "settings" and ui.section
        s.exits["header"] = {"down": "options" if section else "~categories" if ui.page in AREAS else
                             "~library" if ui.page == "home" and not self.modern else "*"}
        if self.modern:
            box, top = (140 + self.shift, 36, 1748 - self.shift, 80), 50
            time = 1802
        else:
            box, top = (34, 22, 1852, 80), 36
            time = 1800
        # The refresh button grows with its label, the search moves aside for it.
        renew = t("Liste aktualisieren", "Refresh library")
        wide = s.measure(renew, 24) + 82
        refresh = time - 16 - wide
        search, field = refresh - 400, refresh - 338
        self.glass(box, 18)
        x = box[0] + 15 + (8 if self.modern else 0)
        if section or not self.modern and ui.page != "home":
            label = t("‹ Alle Einstellungen", "‹ All settings") if section and not ui.from_home else t("‹ Zurück", "‹ Back")
            x = 15 + self.text_button(("header", "back"), x, top, 52, label, ui.back, 24, 22, weight=SEMIBOLD, radius=14,
                                      color="back")
        if not self.modern:
            s.icon((x, top + 5, 42, 42), "brand")
            s.text((x + 58, top, 300, 52), "Dado Player", 28, "text", BOLD, on=self.on_glass(box, x + 58))
        elif not section:
            s.text((x, top, 700, 52), long_date(ui.settings["language"]), 28, "muted", on=self.on_glass(box, x))
        s.round((search, top, 52, 52), 14, "tile", "edge")
        s.icon((search + 12, top + 12, 28, 28), "search", "text")
        on = self.surface(("header", "field"), (field, top, 322, 52), 14, "input", "line")
        query = ui.query if ui.page != "home" else ""
        s.text((field + 18, top, 286, 52), query or t("Suchen", "Search"), 28, "text" if query else "muted", on=on)
        s.target(("header", "field"), (field, top, 322, 52), ui.search)
        button = (refresh, top, wide, 52)
        on = self.surface(("header", "refresh"), button, 14)
        s.icon((refresh + 21, top + 12, 28, 28), ui.refresh_icon, ui.refresh_tint)
        s.text((refresh + 61, top, wide - 61, 52), renew, 24, on=on)
        s.target(("header", "refresh"), button, ui.refresh)
        s.text((time, top, 1880 - time, 52), ui.clock(), 28, on=self.on_glass(box, time))

    def rail(self):
        s, ui = self.s, self.ui
        wide = bool(self.shift)
        s.veil((36, 36, 326 if wide else 80, 1012), .12)
        s.icon((36 if wide else 49, 49, 55, 55), "brand")
        entries = ui.navigation()
        self.cursor("nav", len(entries), len(entries), start=ui.nav_index())
        s.exits["nav"] = {"right": "main"}
        if wide:
            s.text((124, 49, 230, 55), "Dado Player", 36, "text", BOLD)
        for index, (key, de, en) in enumerate(entries):
            y = 132 + 76 * index
            selected = key == ui.page
            box = (36, y, 326 if wide else 80, 68)
            on = s.color("select") if selected else s.ground(60, y)
            if selected or self.focused("nav", index):
                self.surface(("nav", index), box, 18, on, None)
            ink = "select_text" if selected else "text"
            name, tint = (ui.refresh_icon, ui.refresh_tint) if key == "refresh" else (
                key,
                "accent" if selected else "text",
            )
            s.icon((55 if wide else 60, y + 18, 32, 32), name, tint)
            if wide:
                s.text((126, y, 236, 68), self.t(de, en), 30, ink, on=on)
            s.target(("nav", index), box, lambda key=key: ui.press(key))
        if wide:
            s.text((36, 976, 326, 32), ui.profile_name(), 24, "muted")
            s.text((36, 1016, 326, 32), "Enigma2 " + VERSION, 24, "muted")

    # Live TV

    def categories(self, kind, top, bottom, exits):
        """The left list. The focus stays two thirds down while a long list moves on."""
        s, ui = self.s, self.ui
        live = kind == KIND_LIVE
        x, width = (148 + self.shift, 304) if self.modern else (42, 391 if live else 428)
        self.heading(self.t("Kategorien", "Categories"), x - 8, (130 if self.modern else 116) + self.lift, width)
        rows = ui.categories(kind)
        chosen = ui.memory(kind)["category"]
        start = next((index for index, row in enumerate(rows) if row[0] == chosen), 0)
        visible = max(1, int((bottom - top + 8) // 66))
        index, offset = self.cursor("categories", len(rows), visible, start=start)
        s.exits["categories"] = exits
        s.clip = s.bounds((0, top - 2, 1920, bottom - top + 2))
        for place in range(offset, min(len(rows), offset + visible + 1)):
            key, name, count = rows[place]
            y = top + 66 * (place - offset)
            box, focused = (x, y, width, 58), self.focused("categories", place)
            selected = key == chosen
            if self.modern:
                on = self.surface(("categories", place), box, 20, "select" if selected else "tile", None)
                color, size = "select_text" if selected else "text", 22
            elif self.cinema:
                on = self.surface(("categories", place), box, 20, "select" if selected else "panel", None, True)
                color, size = "ink" if focused else "text", 25
            else:
                upper, lower = ("select", "card") if selected else ("card", "panel")
                line = "focus" if focused else "select_text" if selected else "line"
                s.round(box, 20, upper, line, 4 if focused else 1, lower)
                on = mix(s.color(upper), s.color(lower), .5)
                color, size = "select_text" if selected else "text", 25
            space = width - 34
            if count is not None and not self.modern:
                space -= s.measure(str(count), 20, SEMIBOLD) + 16
                s.text((x, y, width - 15, 58), str(count), 20, "ink_muted" if self.cinema and focused else "muted",
                       SEMIBOLD, "right", on)
            s.text((x + 17, y, space, 58), name, size, color, SEMIBOLD, on=on)
            if place < offset + visible:
                s.target(("categories", place), box, lambda key=key: ui.choose_category(kind, key))
        s.clip = None

    def page_live(self):
        s, ui, t = self.s, self.ui, self.t
        if self.modern:
            top, bottom, x, width = 214, 1048, 492 + self.shift, 642 - self.shift
            s.veil((460 + self.shift, 130, 692 - self.shift, 918), .12)
        else:
            top, bottom, x, width = 200 + self.lift, 1054, 463, 687
            s.veil((445, 116 + self.lift, 723, 938 - self.lift), .12)
        s.first = "categories"
        self.categories(KIND_LIVE, top, bottom, {
            "left": "nav" if self.modern else None, "right": "titles", "up": "~header"})
        items = ui.titles(KIND_LIVE)
        self.heading(ui.category_name(KIND_LIVE), x - 8, (130 if self.modern else 116) + self.lift, width, 36)
        loose = ui.settings["density"] == "comfortable"
        height, pitch = (90, 96) if loose else (72, 78)
        visible = int((bottom - top + pitch - height) // pitch)
        s.exits["titles"] = {"left": "categories", "right": "details", "up": "~header"}
        if items:
            _, offset = self.cursor("titles", len(items), visible)
            s.clip = s.bounds((0, top - 2, 1920, bottom - top + 2))
            for place in range(offset, min(len(items), offset + visible + 1)):
                self.channel(place, items[place], (x, top + pitch * (place - offset), width, height), place < offset + visible)
            s.clip = None
        else:
            self.empty(KIND_LIVE, (x, top, width, 300))
        self.preview(1176 if self.modern else 1184, (130 if self.modern else 116) + self.lift)

    def channel(self, place, item, box, whole):
        s, ui, t = self.s, self.ui, self.t
        x, y, width, height = box
        middle = y + (height - 72) / 2.0
        focused = self.focused("titles", place)
        active = ui.preview and item_key(ui.preview) == item_key(item)
        muted, ink = "muted", "text"
        if self.modern or self.cinema:
            on = self.surface(("titles", place), box, 22, "select" if active else "panel" if self.cinema else "card",
                              None, True)
            if self.cinema and focused:
                muted, ink = "ink_muted", "ink"
        else:
            upper, lower = ("select", "card") if active else ("card", "panel")
            s.round(box, 22, upper, "focus" if focused else "select_text" if active else "line", 4 if focused else 1, lower)
            on = mix(s.color(upper), s.color(lower), .5)
        if self.modern:
            self.logo((x + 12, middle + 12, 48, 48), item)
            left, title, below, size, column = x + 78, 6, 38, 26, (width - 178) / 2.0
        else:
            number = ui.catalogue.number(item)
            s.text((x + 13, middle, 56, 72), str(number or ""), 20, muted, on=on)
            self.logo((x + 71, middle + 10, 52, 52), item, back="panel")
            left, title, below, size, column = x + 133, 6, 41, 29, 243
        s.text((left, middle + title, width - (left - x) - 60, 34), item["name"], size, ink, on=on)
        lines = ui.programme(item)
        if lines is not None:
            now, later = lines
            gap = 48 if self.modern else 25
            s.text((left, middle + below, column, 26), t("Jetzt", "Now") + ": " + now["title"] if now else
                   t("Keine Programmdaten", "No programme data"), 20, muted, on=on)
            if later:
                s.text((left + column + gap, middle + below, column, 26), t("Danach", "Next") + ": " + later["title"], 20,
                       muted, on=on)
        self.star(x + width - 34, middle + 25, item)
        if whole:
            s.target(("titles", place), box, lambda: ui.watch(item), item)

    def preview(self, x, top):
        s, ui, t = self.s, self.ui, self.t
        item, width = ui.preview, 712 if self.modern else 700
        tall = 401 if self.modern else 394
        self.heading(t("Vorschau", "Preview"), x, top, 260)
        labels = (t("Elternsperre", "Parental lock"), t("Kategorien", "Categories"), t("Favorit", "Favorite"),
                  t("Vollbild", "Fullscreen"))
        right = 1888 if self.modern else 1815
        self.legend(right - (62 if item and self.modern else 0), top + 18, labels, 18 if self.modern else 14, not self.modern)
        y = top + 72
        box = (x, y, width, tall)
        s.round(box, 14, "black")
        s.exits["details"] = {"left": "titles", "up": "~header"}
        if not item:
            s.text(box, "▷", 64, mix(0, s.color("muted"), .5), align="center", on="black")
            y += tall + 22
            self.heading(t("Sender auswählen", "Choose a channel"), x, y, width, height=38)
            s.text((x, y + 52, width, 78), t("Hier erscheinen Vorschau, Programm und Senderinformationen.",
                                            "The preview, schedule and channel information will appear here."), 28,
                   lines=2, leading=39.2, middle=False)
            return
        s.round(box, 14, CLEAR)
        s.video = box
        key = ("details", 0)
        self.star(x + width - (42 if self.modern else 23), top + 22, item)
        if self.focused(*key):
            s.round((x + width - (56 if self.modern else 37), top + 7, 50, 50), 14, s.ground(x + width, top), "focus", 4)
        s.target(key, (x + width - 56, top + 7, 50, 50), lambda: ui.favorite(item), item)
        y += tall + 10
        key, line = ("details", 1), (x - 8, y, width + 16, 42)
        if self.focused(*key):
            s.round(line, 12, s.ground(x, y), "focus", 4)
        s.text((x, y, width - 40, 42), t("Vollbild öffnen", "Open fullscreen"), 24, "muted")
        s.text((x, y, width, 42), "↗", 24, "muted", align="right")
        s.target(key, line, ui.fullscreen, item)
        y += 50
        if ui.preview_error:
            y += 8 + s.text((x, y + 4, width, 80), ui.preview_error, 28, "danger", lines=2, leading=39.2, middle=False)
        self.heading(item["name"], x, y + 8, width, height=38)
        rows = ui.schedule(item)
        y += 52
        if not rows:
            if rows is not None:
                s.text((x, y + 8, width, 40), t("Keine aktuellen Programmdaten.", "No current programme data.") if self.modern
                       else t("Keine Programmdaten verfügbar.", "No programme data available."), 28)
            return
        for index, row in enumerate(rows[:4]):
            time = "%s – %s" % (ui.clock(row["start_epoch"]), ui.clock(row["end_epoch"]))
            if self.modern:
                if index > 1 or y + 60 > 1040:
                    break
                if index:
                    s.fill((x, y + 12, width - 10, 1), "line")
                    y += 40
                time = (t("Danach", "Next") if index else t("Jetzt", "Now")) + " · " + time.replace("–", "—")
                s.text((x, y, width, 33), time, 24, "muted")
                s.text((x, y + 33, width, 36), row["title"], 28, "text", BOLD)
                y += 78
                room = int((1040 - y) // 34)
                if row["description"] and room > 0:
                    y += 8 + s.text((x, y, width, 34), row["description"], 24, lines=min(4, room), leading=34, middle=False)
            else:
                if y + 118 > 1054:
                    break
                s.round((x, y, width - 10, 118), 10, "panel")
                s.text((x + 12, y + 6, width - 40, 28), time, 22, "accent", on="panel")
                s.text((x + 12, y + 35, width - 40, 34), row["title"], 26, "text", BOLD, on="panel")
                s.text((x + 12, y + 74, width - 40, 32), row["description"], 23, "muted", on="panel")
                y += 126

    def empty(self, kind, box):
        """Say why a list is empty."""
        s, ui, t = self.s, self.ui, self.t
        x, y, width, height = box
        if kind in ui.catalogue.loading:
            text = {KIND_VOD: t("Filme werden geladen …", "Loading movies…"),
                    KIND_SERIES: t("Serien werden geladen …", "Loading series…")}.get(kind, "")
            s.text((x, y + 60, width, 40), text, 28, align="center")
            return
        whole = not ui.query and ui.memory(kind)["category"] == "all" and not ui.catalogue.items(kind)
        text = t("Keine passenden Titel.", "No matching titles.")
        if whole:
            text = {KIND_VOD: t("Dein Anbieter hat keine Filme geliefert.", "Your provider did not return any movies."),
                    KIND_SERIES: t("Dein Anbieter hat keine Serien geliefert.", "Your provider did not return any series."),
                    }.get(kind, t("Dein Anbieter hat keine Sender geliefert.", "Your provider did not return any channels."))
        s.text((x, y + 60, width, 80), text, 28, align="center", lines=2, leading=39.2)
        if whole:
            label = t("Erneut laden", "Reload")
            wide = s.measure(label, 28) + 44
            self.button(("titles", 0), (x + (width - wide) / 2.0, y + 160, wide, 59), label, ui.refresh)

    # Films and series

    def catalogue(self, kind):
        s, ui, t = self.s, self.ui, self.t
        memory = ui.memory(kind)
        order = t("Sortierung: A–Z", "Sort: A–Z") if memory["alphabetic"] else t("Sortierung: Anbieter", "Sort: Provider")
        labels = (t("Elternsperre", "Parental lock"), t("Suche", "Search"), t("Favorit", "Favorite"), t("Sortierung", "Sort"))
        s.first = "categories"
        exits = {"left": "nav" if self.modern else None, "right": "titles", "up": "~header" if self.modern else "sort"}
        if self.modern:
            left, top, bottom = 460 + self.shift, 208, 1048
            s.veil((left, 130, 1428 - self.shift, 918), .12)
            self.categories(kind, 214, bottom, exits)
            width = s.measure(order, 22) + 36
            self.button(("sort", 0), (1870 - width, 136, width, 48), order, lambda: ui.toggle_order(kind), 22, pad=0)
            self.legend(1870 - width - 24, 148, labels)
            title = t("Serien", "Series") if kind == KIND_SERIES else t("Filme", "Movies")
            self.heading(title, left + 18, 130, 700)
            start = left + 26
        else:
            top, bottom = 194 + self.lift, 1054
            s.veil((492, 116 + self.lift, 1394, 938 - self.lift), .12)
            self.categories(kind, 270 + self.lift, bottom, exits)
            self.button(("sort", 0), (42, 200 + self.lift, 428, 58), order, lambda: ui.toggle_order(kind), 25, radius=20,
                        align="left", pad=17, color="card" if self.cinema else None)
            self.legend(1868, 134 + self.lift, labels)
            self.heading(ui.category_name(kind), 510, 116 + self.lift, 900)
            start = 518
        s.exits["sort"] = {"down": "titles" if self.modern else "categories", "up": "~header", "right": "titles",
                           "left": "titles" if self.modern else None}
        s.exits["titles"] = {"left": "categories", "up": "sort" if self.modern else "~header"}
        items = ui.titles(kind)
        if not items:
            self.empty(kind, (start, top, 1360 - self.shift, 300))
            return
        # Two full rows and a quarter of the next, names included.
        columns, gap = 4, 14
        _, offset = self.cursor("titles", len(items), 2, columns, rule=second_row)
        s.clip = s.bounds((0, top - 2, 1920, bottom - top + 2))
        card, height = (1868 - start - 3 * gap) / 4.0, (bottom - top - 2 * gap) / 2.25
        for place in range(offset * columns, min(len(items), (offset + 3) * columns)):
            row, column = divmod(place - offset * columns, columns)
            self.poster(place, items[place], (start + (card + gap) * column, top + (height + gap) * row, card, height), row < 2)
        s.clip = None

    def poster(self, place, item, box, whole):
        s, ui = self.s, self.ui
        x, y, width, height = box
        inset = 6 if self.modern else 4
        art = (x + inset, y + 6 if self.modern else y + 4, width - 2 * inset, height - 74)
        on = None
        if self.modern:
            if self.focused("titles", place):
                s.round(box, 18, s.ground(x, y), "focus", 4)
        elif self.cinema:
            on = self.surface(("titles", place), box, 18, "panel", None)
        else:
            focused = self.focused("titles", place)
            s.round(box, 18, "card", "focus" if focused else "line", 4 if focused else 1, "panel")
            on = "panel"
        picture = ui.picture(item, art[2])
        s.round(art, 12, "shade")
        if not picture:
            s.text(art, "▷", 40, "muted", align="center", on="shade")
        s.art(art, picture, 12, "contain", "shade")
        self.star(art[0] + art[2] - 39, y + 13 if self.modern else y + 11, item, True)
        s.text((x + 8, y + height - 62, width - 16, 54), item["name"], 21, on=on, align="center", lines=2, leading=25.2,
               middle=False)
        if whole:
            s.target(("titles", place), box, lambda: ui.open(item), item)

    # One film or series

    def detail(self, title):
        s, ui, t = self.s, self.ui, self.t
        item, series = title["item"], title["item"]["kind"] == KIND_SERIES
        # A film shows its cover as a poster, never stretched over the page.
        picture = title.get("backdrop") or (ui.picture(item, 1280) if series else None)
        shade = s.color("shade")
        s.fill((0, 0, 1920, 1080), shade)
        s.veils.append(((0, 0, 1920, 1080), 0))
        if picture:
            s.backdrop = (picture, (s.px(1920), s.px(1080)), "backdrop", shade), (0, 0, .38)
            if ui.art.ready(s.backdrop[0]):
                s.shade("detail", shade)
        elif not series and "backdrop" in title:
            s.art((1360, 130, 440, 660), ui.picture(item, 440), 12, "contain", shade)
        text = 0xF5F8FE
        s.first = "actions"
        s.exits["back"] = {"down": "actions"}
        self.button(("back", 0), (52, 36, 139, 59), t("‹ Zurück", "‹ Back"), ui.back, 28, SEMIBOLD, color="back", pad=0)
        used = s.text((52, 115, 960, 130), item["name"], 60, text, BOLD, on=shade, lines=2, leading=63.6, middle=False)
        s.text((52, 133 + used, 960, 300), item.get("description", ""), 29, text, on=shade, lines=4 if series else 6,
               leading=39.44, middle=False)
        s.exits["actions"] = {"up": "back", "down": "seasons" if series else None}
        if not series:
            self.button(("actions", 0), (52, 948, 280, 96), t("▶ Abspielen", "▶ Play"), lambda: ui.play_title(item), 38, BOLD, True,
                        pad=0, item=item)
            self.heart(("actions", 1), (350, 960, 72, 72), item)
            return
        failed, episodes = title.get("failed"), title.get("episodes")
        label = t("Folgen erneut laden", "Reload episodes") if failed else t("▶ Abspielen", "▶ Play")
        x = 14 + self.text_button(("actions", 0), 52, 499, 62, label, ui.reload_episodes if failed else ui.play_series, 25, 26,
                                  weight=BOLD, primary=True, radius=15, enabled=bool(failed or episodes), item=item)
        if episodes:
            x = 14 + self.text_button(("actions", 1), x, 499, 62, t("Zufällige Folge", "Random episode"), ui.play_random, 25, 20,
                                      radius=15, item=item)
        self.heart(("actions", 2), (x, 499, 62, 62), item)
        if item.get("description"):
            self.text_button(("actions", 3), x + 76, 499, 62, t("Mehr lesen", "Read more"),
                             lambda: ui.read(item["description"]), 25, 20, radius=15, item=item)
        if not episodes:
            if not failed:
                s.text((52, 580, 900, 40), t("Keine Folgen verfügbar.", "No episodes available.") if episodes is not None else
                       t("Folgen werden geladen …", "Loading episodes…"), 28, text, on=shade)
            return
        s.text((52, 580, 900, 32), t("Staffeln", "Seasons"), 27, text, BOLD, on=shade)
        seasons = sorted(episodes)
        season = title["season"]
        _, offset = self.cursor("seasons", len(seasons), 4, len(seasons), start=seasons.index(season), rule=edge)
        s.exits["seasons"] = {"up": "actions", "down": "episodes"}
        for place in range(offset, min(len(seasons), offset + 5)):
            number = seasons[place]
            box = (52 + 458.5 * (place - offset), 623, 441, 62)
            self.button(("seasons", place), box, "%s %d" % (t("Staffel", "Season"), number),
                        lambda number=number: ui.choose_season(number), 25, selected=number == season, radius=15,
                        enabled=True, item=item)
            if place >= offset + 4:
                del s.targets[("seasons", place)]
        rows = episodes[season]
        current = title.get("current")
        start = next((index for index, row in enumerate(rows) if current and row["id"] == current["id"]), 0)
        _, offset = self.cursor("episodes", len(rows), 3, len(rows), start=start, rule=edge)
        s.exits["episodes"] = {"up": "seasons"}
        for place in range(offset, min(len(rows), offset + 4)):
            episode = rows[place]
            x = 52 + 588.5 * (place - offset)
            box, focused = (x, 709, 570, 331), self.focused("episodes", place)
            marked = place == start and current is not None
            on = "select" if marked else "tile"
            s.round(box, 18, on, "focus" if focused else "select_text" if marked else "edge", 4 if focused else 1)
            art = (x + 5, 714, 560, 282)
            s.round(art, 8, "shade")
            if x < 1920 - 300:
                s.text(art, "▷", 24, "muted", align="center", on="shade")
            s.clip = s.bounds((0, 0, 1920, 1080))
            s.art(art, ui.picture(episode, 560), 8, "cover", "shade")
            share = ui.progress(episode)
            if share:
                self.bar((x + 27, 986, 515, 5), share)
            s.text((x + 12, 1001, 540, 34), "%s %d" % (t("Folge", "Episode"), episode.get("episode", 1)), 23, "text", BOLD,
                   on=on)
            s.clip = None
            if place < offset + 3:
                s.target(("episodes", place), box, lambda episode=episode: ui.play_episode(episode), episode)

    def heart(self, key, box, item):
        marked = item_key(item) in self.ui.favorite_keys
        self.surface(key, box, 18, 0x20384F, 0x7592B5)
        inset = (box[2] - 32) / 2.0
        self.s.icon((box[0] + inset, box[1] + inset, 32, 32), "heart-filled" if marked else "heart",
                    0xFF879D if marked else 0xF5F8FE)
        self.s.target(key, box, lambda: self.ui.favorite(item), item)

    # Continue watching, favourites and search

    def tabs(self, y, page):
        t, ui = self.t, self.ui
        kinds = (KIND_LIVE, t("Live-TV", "Live TV")), (KIND_SERIES, t("Serien", "Series")), (KIND_VOD, t("Filme", "Movies"))
        x = (762 if self.modern else 708) + (123 if self.shift else 0)
        chosen = ui.memory(page)["kind"]
        self.cursor("tabs", 3, 3, 3, start=[kind for kind, _ in kinds].index(chosen), rule=edge)
        self.s.exits["tabs"] = {"down": "list", "up": "~header", "left": "nav" if self.modern else None}
        for index, (kind, label) in enumerate(kinds):
            self.button(("tabs", index), (x + 172 * index, y, 160, 59), label,
                        lambda kind=kind: ui.choose_tab(page, kind), selected=kind == chosen, pad=0)

    def note(self, text, y):
        self.s.text((144 if self.modern else 40, y, 1740, 40), text, 28, align="center")

    def page_history(self):
        s, ui, t = self.s, self.ui, self.t
        up = 0 if self.modern else -42
        left, width = (144 + self.shift, 1740 - self.shift) if self.modern else (40, 1840)
        s.first = "tabs"
        s.text((left, 158 + up, width, 48), t("Fortsetzen", "Continue watching"), 44, "text", BOLD, "center")
        self.tabs(244 + up, "history")
        rows = ui.history_rows()
        s.exits["list"] = {"up": "tabs", "left": "nav" if self.modern else None}
        if not rows:
            self.note(t("Keine passenden Titel.", "No matching titles.") if ui.query else
                      t("Noch nichts angesehen.", "Nothing watched yet."), 340 + up)
            return
        top = 333 + up
        visible = int((1048 - top + 12) // 109)
        index, offset = self.cursor("list", len(rows) * 2, visible, 2)
        s.clip = s.bounds((0, top - 4, 1920, 1054 - top))
        for place in range(offset, min(len(rows), offset + visible + 1)):
            entry, y = rows[place], top + 109 * (place - offset)
            item = entry["item"]
            box = (left, y, width - 173, 97)
            on = self.surface(("list", place * 2), box, 18)
            self.logo((left + 21, y + 25, 48, 48), item)
            subject = ui.subject(item)
            s.text((left + 89, y + 11, width - 320, 37), ui.item_name(subject), 28, "text", BOLD, on=on)
            s.text((left + 89, y + 54, width - 320, 32), t("Live-TV", "Live TV") if item["kind"] == KIND_LIVE else
                   ("" if subject is item else ui.item_name(item) + " · ") + t("Bei {pos} · {dur}", "At {pos} · {dur}").format(pos=play_time(entry["position"]),
                                                                    dur=play_time(entry["duration"])), 24, "muted", on=on)
            s.text((left, y, width - 194, 97), "▷", 28, align="right", on=on)
            whole = place < offset + visible
            if whole:
                s.target(("list", place * 2), box, lambda entry=entry: ui.resume(entry["item"]), item)
            self.button(("list", place * 2 + 1), (left + width - 157, y + 19, 157, 59), t("Entfernen", "Remove"),
                        lambda item=item: ui.forget(item), pad=0, enabled=True, item=item)
            if not whole:
                del s.targets[("list", place * 2 + 1)]
        s.clip = None

    def page_favorites(self):
        s, ui, t = self.s, self.ui, self.t
        up = 0 if self.modern else -42
        left, width = (144 + self.shift, 1740 - self.shift) if self.modern else (34, 1852)
        s.first = "tabs"
        s.text((left, 158 + up, width, 48), t("Favoriten", "Favorites"), 44, "text", BOLD, "center")
        self.tabs(244 + up, "favorites")
        items = ui.favorite_rows(ui.memory("favorites")["kind"])
        s.exits["list"] = {"up": "tabs", "left": "nav" if self.modern else None}
        if items:
            self.cards(items, 339 + up)
        else:
            self.note(t("Keine passenden Favoriten.", "No matching favorites.") if ui.query else
                      t("Hier sind noch keine Favoriten gespeichert.", "No favorites here yet."), 340 + up)

    def page_sport(self):
        """Sports overview (tabs, Now / Soon / Coming up) and match detail view."""
        import time as _time
        from . import sport as sport_mod
        from .presentation import DAYS, MONTHS

        s, ui, t = self.s, self.ui, self.t
        now = _time.time()
        lang = ui.settings["language"]
        if lang not in DAYS:
            lang = "en"

        def sport_name(kind):
            if kind == "football":
                return t("Fußball", "Football")
            if kind == "basketball":
                return t("Basketball", "Basketball")
            return u"MMA / UFC"

        def variant_name(variant):
            parts = []
            for part in (variant or u"").split(u"-"):
                if not part:
                    continue
                if part == u"women":
                    parts.append(t("Frauen", "Women"))
                elif part == u"youth":
                    parts.append(t("Jugend", "Youth"))
                else:
                    parts.append(part.upper())
            return u" \u00b7 ".join(parts)

        def day_label(at):
            loc = _time.localtime(at)
            cur = _time.localtime(now)
            if (loc.tm_year, loc.tm_yday) == (cur.tm_year, cur.tm_yday):
                return t("Heute", "Today")
            nxt = _time.localtime(now + 86400)
            if (loc.tm_year, loc.tm_yday) == (nxt.tm_year, nxt.tm_yday):
                return t("Morgen", "Tomorrow")
            weekday = DAYS[lang].split()[loc.tm_wday][:3]
            month = MONTHS[lang].split()[loc.tm_mon - 1][:3]
            return u"%s %d. %s" % (weekday, loc.tm_mday, month)

        def when_text(start, end):
            if start <= now:
                return t("Läuft laut TV-Plan · bis {time}", "On now according to the TV guide · until {time}").format(
                    time=ui.clock(end)
                )
            return u"%s, %s" % (day_label(start), ui.clock(start))

        events = ui.sport_events(now)
        info = ui.sport_info(now)
        teams = ui.sport_teams()

        def as_followed(side):
            return {"id": side["id"], "name": side["name"], "sport": side["sport"], "variant": side["variant"]}

        if ui.sport_event_id:
            opened = next((ev for ev in events if ev["id"] == ui.sport_event_id), None)
            if opened is None:
                ui.sport_event_id = ""
            else:
                left = 144 + self.shift if self.modern else 42
                width = (1740 - self.shift) if self.modern else 1836
                y = (146 if self.modern else 128) + self.lift
                s.first = "channels"
                s.exits["back"] = {"down": "channels", "up": "~header", "left": "nav" if self.modern else None}
                self.text_button(("back", 0), left, y, 52, t("‹ Zurück", "‹ Back"), ui.close_sport_detail, 24, 22,
                                 weight=SEMIBOLD, radius=14, color="back")
                y += 66
                self.heading(opened["title"], left, y, width, 40, BOLD, 52)
                y += 54
                variant = opened["teams"][0]["variant"] if opened["teams"] else u""
                meta = [when_text(opened["start"], opened["end"]), sport_name(opened["sport"]),
                        opened["competition"], variant_name(variant)]
                s.text((left, y, width, 34), u" \u00b7 ".join(p for p in meta if p), 24, "muted")
                y += 38
                if opened["repeat"]:
                    s.text((left, y, width, 32), t("Wiederholung laut Programmführer", "Repeat according to the TV guide"),
                           22, "accent")
                    y += 34
                if opened["sport"] == "mma":
                    s.text((left, y, width, 48), t(
                        "Die Zeit gilt für die Sendung. Wann ein einzelner Kampf beginnt, steht nicht im Programmführer.",
                        "The time is for the broadcast. The guide does not say when a single fight starts.",
                    ), 22, "muted", lines=2, leading=28, middle=False)
                    y += 54
                y += 8
                s.text((left, y, width, 36), t("Sender in deiner Liste", "Channels in your list"), 28, "text", BOLD)
                y += 44
                channels = opened["broadcasts"]
                ch_vis = min(len(channels), 4)
                _, ch_offset = self.cursor("channels", len(channels), ch_vis, rule=edge)
                s.exits["channels"] = {
                    "up": "back",
                    "down": "later" if opened["later"] else ("teams" if opened["teams"] else None),
                    "left": "nav" if self.modern else None,
                }
                ch_h = 74
                if len(channels) > ch_vis:
                    s.text((left + width - 160, y - 40, 160, 32), "%d–%d / %d" % (
                        ch_offset + 1, min(len(channels), ch_offset + ch_vis), len(channels)), 20, "muted", align="right")
                for idx in range(ch_offset, min(len(channels), ch_offset + ch_vis)):
                    br = channels[idx]
                    ch = br["channel"]
                    box = (left, y, width, ch_h)
                    on = self.surface(("channels", idx), box, 16, "card", "line")
                    s.text((left + 20, y + 8, width - 260, 30), u"\u25b6 " + ch["name"], 26, "text", BOLD, on=on)
                    sub = u"%s \u2013 %s \u00b7 %s" % (ui.clock(br["start"]), ui.clock(br["end"]), br["title"])
                    s.text((left + 20, y + 40, width - 260, 26), sub, 20, "muted", on=on)
                    if br["start"] > now:
                        s.text((left + width - 240, y, 220, ch_h), t("Sender jetzt öffnen", "Open channel now"),
                               20, "accent", SEMIBOLD, "right", on)
                    s.target(("channels", idx), box, lambda ch=ch: ui.play(ch), ch)
                    y += ch_h + 10
                later_all = opened["later"]
                if later_all and y + 120 < 1030:
                    y += 10
                    s.text((left, y, width, 34), t("Weitere Sendezeiten", "More times"), 26, "text", BOLD)
                    later_vis = min(len(later_all), max(1, min(4, int((1000 - (y + 38) - (90 if opened["teams"] else 0)) // 56))))
                    _, later_offset = self.cursor("later", len(later_all), later_vis, rule=edge)
                    if len(later_all) > later_vis:
                        s.text((left + width - 160, y + 2, 160, 30), "%d–%d / %d" % (
                            later_offset + 1, min(len(later_all), later_offset + later_vis), len(later_all)), 20, "muted", align="right")
                    y += 38
                    s.exits["later"] = {
                        "up": "channels",
                        "down": "teams" if opened["teams"] else None,
                        "left": "nav" if self.modern else None,
                    }
                    for idx in range(later_offset, min(len(later_all), later_offset + later_vis)):
                        br = later_all[idx]
                        ch = br["channel"]
                        box = (left, y, width, 48)
                        on = self.surface(("later", idx), box, 14, "panel", "line")
                        label = u"%s \u00b7 %s, %s \u2013 %s" % (
                            ch["name"], day_label(br["start"]), ui.clock(br["start"]), ui.clock(br["end"]),
                        )
                        if br["repeat"]:
                            label += u" \u00b7 " + t("Wiederholung", "Repeat")
                        s.text((left + 18, y, width - 36, 48), label, 22, "muted", on=on)
                        s.target(("later", idx), box, lambda ch=ch: ui.play(ch), ch)
                        y += 54
                if opened["teams"] and y + 70 < 1048:
                    y += 10
                    s.text((left, y, width, 32), t("Teams", "Teams"), 24, "text", BOLD)
                    y += 36
                    s.exits["teams"] = {
                        "up": "later" if later_all else "channels",
                        "left": "nav" if self.modern else None,
                    }
                    s.flows["teams"] = Flow(len(opened["teams"]), len(opened["teams"]), len(opened["teams"]))
                    tx = left
                    for idx, side in enumerate(opened["teams"]):
                        on_flag = ui.is_team_followed(side)
                        badge = t("✓ Gemerkt", "✓ Following") if on_flag else t("+ Folgen", "+ Follow")
                        label = u"%s  %s" % (side["name"], badge)
                        tw = min(width / 2.0 - 12, max(260, s.measure(label, 22) + 48))
                        self.button(("teams", idx), (tx, y, tw, 52), label,
                                    lambda side=side: ui.toggle_team(as_followed(side)), 22, selected=on_flag, pad=16)
                        tx += tw + 14
                return

        # Overview
        left = 144 + self.shift if self.modern else 42
        width = (1740 - self.shift) if self.modern else 1836
        y = (140 if self.modern else 124) + self.lift
        s.first = "tabs"
        self.heading(t("Sport", "Sports"), left, y, width, 42, BOLD, 50)
        y += 58
        tabs = (
            ("football", sport_name("football")),
            ("basketball", sport_name("basketball")),
            ("mma", sport_name("mma")),
            ("teams", t("Meine Teams", "My teams")),
        )
        search = ui.query.strip()
        known = sport_mod.teams_of(events)

        def event_text(ev):
            return u"%s %s %s" % (ev["title"], ev["competition"], u" ".join(side["name"] for side in ev["teams"]))

        visible = [
            ev for ev in events
            if (sport_mod.matches_query(event_text(ev), search) if search
                else ui.sport_follows(ev) if ui.sport_tab == "teams"
                else ev["sport"] == ui.sport_tab)
        ]
        sections = sport_mod.sport_sections(visible, now)
        flat = []
        for title, items in (
            (t("Jetzt", "Now"), sections["now"]),
            (t("Beginnt bald", "Starting soon"), sections["soon"]),
            (t("Demnächst", "Coming up"), sections["later"]),
        ):
            if items:
                shown = items if ui.sport_show_all else items[:30]
                flat.append((title, shown, len(items)))

        team_buttons = []
        if search:
            found = [side for side in known if sport_mod.matches_query(side["name"], search)][:6]
            if found:
                team_buttons = [as_followed(side) for side in found]
            else:
                team_buttons = [{"id": u"term:%s" % search.lower(), "name": search, "term": True}]
        elif ui.sport_tab == "teams" and teams:
            team_buttons = teams[:6]

        self.cursor("tabs", len(tabs), len(tabs), len(tabs), start=next(
            (i for i, row in enumerate(tabs) if row[0] == ui.sport_tab), 0), rule=edge)
        s.exits["tabs"] = {
            "up": "~header",
            "left": "nav" if self.modern else None,
            "down": "teams" if team_buttons else ("cards" if flat else ("foot" if ui.sport_state == "error" or info["searched"] < info["channels"] else None)),
        }
        tx = left
        for idx, (tab_key, label) in enumerate(tabs):
            selected = not search and ui.sport_tab == tab_key
            tx = 12 + self.text_button(("tabs", idx), tx, y, 52, label,
                                       lambda tab_key=tab_key: ui.choose_sport_tab(tab_key),
                                       24, 24, selected=selected, radius=14)
        y += 66

        if team_buttons:
            s.exits["teams"] = {
                "up": "tabs",
                "left": "nav" if self.modern else None,
                "down": "cards" if flat else ("foot" if ui.sport_state == "error" or info["searched"] < info["channels"] else None),
            }
            s.flows["teams"] = Flow(len(team_buttons), len(team_buttons), len(team_buttons))
            bx = left
            for idx, entry in enumerate(team_buttons):
                on_flag = ui.is_team_followed(entry)
                badge = t("✓ Gemerkt", "✓ Following") if on_flag else t("+ Folgen", "+ Follow")
                label = u"%s  %s" % (entry["name"], badge)
                bw = min(380, max(180, s.measure(label, 20) + 36))
                if bx + bw > left + width:
                    break
                self.button(("teams", idx), (bx, y, bw, 46), label,
                            lambda entry=entry: ui.toggle_team(entry), 20, selected=on_flag, radius=14, pad=12)
                bx += bw + 10
            y += 60

        foot_top = 986
        footer_actions = []
        if ui.sport_state == "error":
            footer_actions.append((t("Erneut versuchen", "Try again"), ui.sport_retry))
        elif ui.sport_state == "ready" and info["searched"] < info["channels"]:
            footer_actions.append((
                t("Weitere Sportsender durchsuchen ({count} von {total})",
                  "Search more sports channels ({count} of {total})").format(
                    count=info["searched"], total=info["channels"]
                ),
                ui.sport_more,
            ))

        cols = 3
        all_cards, rows, headings = [], [], {}
        for title, shown, _ in flat:
            for start in range(0, len(shown), cols):
                headings[len(rows)] = title, start == 0
                rows.append(list(range(len(all_cards) + start, len(all_cards) + min(start + cols, len(shown)))))
            all_cards += shown

        if all_cards:
            gap = 16
            card_w = (width - gap * (cols - 1)) / float(cols)
            card_h = 152
            pitch = card_h + 14
            avail_h = foot_top - y - 16
            vis_rows = max(1, int(avail_h // (pitch + 40)))
            flow = Rows(rows, vis_rows * cols)
            _, offset = self.cursor("cards", len(all_cards), vis_rows, rule=lambda offset, index, visible, _: follow(
                offset, flow.row_of(index), visible, len(rows)))
            s.flows["cards"] = flow
            s.exits["cards"] = {
                "up": "teams" if team_buttons else "tabs",
                "left": "nav" if self.modern else None,
                "down": "foot" if footer_actions else None,
            }
            s.clip = s.bounds((left - 4, y - 4, width + 8, foot_top - y))
            top, drawn = y, []
            for number in range(offset, len(rows)):
                title, first = headings[number]
                head = 40 if first or number == offset else 0
                if top + head + card_h > foot_top:
                    break
                if head:
                    s.text((left, top, width, 34), title, 26, "text", BOLD)
                drawn += [(place, column, top + head) for column, place in enumerate(rows[number])]
                top += head + pitch
            for place, column, cy in drawn:
                ev = all_cards[place]
                cx = left + column * (card_w + gap)
                box = (cx, cy, card_w, card_h)
                on = self.surface(("cards", place), box, 18, "card", "line")
                when = when_text(ev["start"], ev["end"])
                if ev["repeat"]:
                    when += u" \u00b7 " + t("Wiederholung", "Repeat")
                s.text((cx + 18, cy + 14, card_w - 36, 26), when, 19, "accent", on=on)
                s.text((cx + 18, cy + 44, card_w - 36, 52), ev["title"], 24, "text", BOLD,
                       on=on, lines=2, leading=26, middle=False)
                variant = ev["teams"][0]["variant"] if ev["teams"] else u""
                sub = u" \u00b7 ".join(p for p in (ev["competition"] or sport_name(ev["sport"]), variant_name(variant)) if p)
                s.text((cx + 18, cy + 98, card_w - 36, 22), sub, 19, "muted", on=on)
                ch_label = ev["broadcasts"][0]["channel"]["name"] if len(ev["broadcasts"]) == 1 else t(
                    "{count} Sender", "{count} channels").format(count=len(ev["broadcasts"]))
                s.text((cx + 18, cy + 122, card_w - 36, 22), ch_label, 19, "muted", on=on)
                focus_key = ("cards", place)
                s.target(focus_key, box, lambda eid=ev["id"], fk=focus_key: ui.open_sport_event(eid, fk))
            s.clip = None
        else:
            if ui.sport_state == "missing":
                empty_text = t("Zu dieser Playlist fehlt ein Programmführer. Trage im Profil eine XMLTV-Adresse ein.",
                               "This playlist has no TV guide. Add an XMLTV address to the profile.")
            elif not info["channels"] and not info["named"]:
                empty_text = t("In deiner Senderliste wurden keine Sportsender gefunden.",
                               "No sports channels were found in your list.")
            elif ui.sport_state == "error" and not info["filled"]:
                empty_text = t("Dein Anbieter ist gerade nicht erreichbar.",
                               "Your provider cannot be reached right now.")
            elif ui.sport_state in ("idle", "loading"):
                empty_text = t("Programmführer wird durchsucht …", "Searching the TV guide…")
            elif not info["filled"] and not info["named"]:
                empty_text = t("Dein Anbieter liefert für diese Sender keinen Programmführer.",
                               "Your provider has no TV guide for these channels.")
            elif ui.sport_tab == "teams" and not search and not teams:
                empty_text = t("Suche ein Team und folge ihm. Seine nächsten bekannten Spiele stehen dann hier.",
                               "Search for a team and follow it. Its next known matches will appear here.")
            else:
                empty_text = t("Keine Spiele im bekannten Zeitraum.", "No matches in the known period.")
            s.text((left, y + 60, width, 88), empty_text, 26, "muted", align="center", lines=2, leading=36)

        # Footer
        fx = left
        if footer_actions:
            s.exits["foot"] = {
                "up": "cards" if all_cards else ("teams" if team_buttons else "tabs"),
                "left": "nav" if self.modern else None,
            }
            s.flows["foot"] = Flow(len(footer_actions), len(footer_actions), len(footer_actions))
            for idx, (label, action) in enumerate(footer_actions):
                fx = 14 + self.text_button(("foot", idx), fx, foot_top, 48, label, action, 20, 20, radius=14)
        status = u""
        if info["at"] > 0 and info["until"] > 0:
            status = t("Quelle: Programmführer deines Anbieters, Stand {time}. Bekannt bis {day}.",
                       "Source: your provider's TV guide, as of {time}. Known until {day}.").format(
                time=ui.clock(info["at"]), day=u"%s, %s" % (day_label(info["until"]), ui.clock(info["until"])))
        elif ui.sport_state == "loading" and all_cards:
            status = t("Weitere Sender werden durchsucht …", "Searching more channels…")
        if status:
            s.text((fx, foot_top, max(200, left + width - fx), 48), status, 20, "muted",
                   align="right" if footer_actions else "left")

    def page_search(self):
        s, ui, t = self.s, self.ui, self.t
        up = 0 if self.modern else -42
        s.first = "list"
        s.exits["list"] = {"up": "~header", "left": "nav" if self.modern else None}
        items = ui.search_results()
        if items:
            s.text((144 if self.modern else 34, 158 + up, 1740, 48), t("Suchergebnisse", "Search results"), 44, "text", BOLD,
                   "center")
            self.cards(items, 252 + up)
            return
        s.first = "header"
        found = len(ui.query) >= 2
        x = 144 + self.shift if self.modern else 34
        s.text((x, 540, 1886 - x, 48), t("Keine passenden Titel", "No matching titles") if found else
               t("Wonach suchst du?", "What are you looking for?"), 44, "text", BOLD, "center")
        s.text((x, 602, 1886 - x, 39), t("Versuche einen anderen Suchbegriff.", "Try a different search term.") if found else
               t("Mindestens zwei Zeichen eingeben.", "Enter at least two characters."), 28, "muted", align="center")

    def cards(self, items, top):
        """Channels in five columns, posters in seven."""
        s = self.s
        live = any(item["kind"] == KIND_LIVE for item in items)
        posters = any(item["kind"] != KIND_LIVE for item in items)
        left = 150 + self.shift if self.modern else 40
        step, width, columns = (350, 328, 5) if live else (249, 231, 7)
        if live and not self.modern:
            step, width = 372, 350
        if self.shift:
            columns -= 1
        pitch = 344 if posters else 172
        visible = max(1, int((1048 - top + 18) // pitch))
        _, offset = self.cursor("list", len(items), visible, columns, rule=follow)
        s.clip = s.bounds((0, top - 8, 1920, 1056 - top))
        for place in range(offset * columns, min(len(items), (offset + visible + 1) * columns)):
            row, column = divmod(place - offset * columns, columns)
            self.card(("list", place), (left + step * column, top + pitch * row, width), items[place], row < visible)
        s.clip = None

    def card(self, key, place, item, whole=True, action=None):
        """A channel with its programme, or a cover with its name."""
        s, ui = self.s, self.ui
        x, y, width = place
        live = item["kind"] == KIND_LIVE
        height = (136 if key[0] != "list" else 150) if live else 326
        box = (x, y, width, height)
        on = self.surface(key, box, 22, "tile", "line")
        if live:
            top = y + (20 if key[0] == "list" else 16)
            self.logo((x + 17, top, 64, 64), item, 16)
            s.text((x + 97, top, width - 114, 64), item["name"], 25, "text", BOLD, on=on)
            lines = ui.programme(item)
            s.text((x + 17, y + height - 48, width - 34, 29), lines[0]["title"] if lines and lines[0] else
                   self.t("Live-TV", "Live TV"), 22, "muted", on=on)
        else:
            art = (x + 11, y + 11, width - 22, 260)
            s.round(art, 16, "panel")
            s.art(art, ui.picture(item, art[2]), 16, "contain", "panel")
            s.text((x + 13, y + 278, width - 26, 38), ui.item_name(ui.subject(item)), 25, "text", BOLD, on=on)
        if whole:
            s.target(key, box, action or (lambda: ui.open(item)), item)

    # Home

    def page_home(self):
        if self.modern:
            self.modern_home()
        else:
            self.classic_home()

    def eyebrow(self, x, y, text, on=None):
        self.s.spaced(x, y, text, 23, 3, on=on)

    def modern_home(self):
        s, ui, t = self.s, self.ui, self.t
        x = 144 + self.shift
        favorites = ui.favorite_rows(None)
        width = (1352 if favorites else 1740) - self.shift
        rails = ui.home_rails()
        s.first = "hero"
        held = ui.held[0]
        active = next((index for index, (key, _, _) in enumerate(rails) if key == held), -1)
        featured, entry = ui.featured()
        # The box grows by its progress bar.
        high = 306 if entry and entry["duration"] else 282
        tops, y = [154], 341 + high
        for _, _, items in rails:
            tops.append(y)
            y += 226 if items[0]["kind"] == KIND_LIVE else 416
        ends = [316 + high] + [top + (188 if items[0]["kind"] == KIND_LIVE else 378) for top, (_, _, items) in zip(tops[1:], rails)]
        first = ui.cursor("scroll", 0)
        if held in ("hero",) + tuple(row[0] for row in rails):
            first[0] = min(first[0], active + 1)
            while ends[active + 1] - tops[first[0]] + 154 > 1044 and first[0] < active + 1:
                first[0] += 1
        if active == 0 and not featured:
            first[0] = 0
        first[0] = min(first[0], len(tops) - 1)
        s.exits["hero"] = {"left": "nav", "right": "now" if favorites else None, "down": rails[0][0] if rails else None,
                           "up": "~header"}
        if featured:
            s.flows["hero"] = Flow(1)
        moved = tops[first[0]] - 154
        s.clip = s.bounds((x - 8, 130, width + 8, 918))
        right = "now" if favorites else None
        if not first[0]:
            self.hero(x, width, high, rails[0][0] if rails else "header")
        for index, (key, title, items) in enumerate(rails):
            top = tops[index + 1] - moved
            if top < 130 or top > 1048:
                s.flows[key] = Flow(len(items), len(items), 1)
                continue
            live = items[0]["kind"] == KIND_LIVE
            step, card = (340, 320) if live else (256, 236)
            visible = max(1, int((width + step - card - 6) // step))
            s.text((x, top, width, 36), title, 30, "text", SEMIBOLD)
            _, offset = self.cursor(key, len(items), visible, len(items), visible, rule=edge)
            s.exits[key] = {"up": rails[index - 1][0] if index else "hero", "left": "nav", "right": right,
                            "down": rails[index + 1][0] if index + 1 < len(rails) else None}
            for place in range(offset, min(len(items), offset + visible + 1)):
                left = x + 6 + step * (place - offset)
                whole = place < offset + visible
                action = ui.resume if key in ("rail/episode", "rail/vod") else ui.open
                self.card((key, place), (left, top + 52, card), items[place], whole,
                          lambda item=items[place], action=action: action(item))
        s.clip = None
        if favorites:
            self.now_on(favorites)

    def hero(self, x, width, high, below):
        s, ui, t = self.s, self.ui, self.t
        self.eyebrow(x + 4, 154, t("DEIN PROGRAMM", "YOUR PROGRAMME"))
        name = ui.profile_name(True)
        s.text((x + 4, 194, width - 253, 51), t("Guten Tag, {name}.", "Hello, {name}.").format(name=name) if name else
               t("Guten Tag.", "Hello."), 46, "text", SEMIBOLD)
        s.text((x + 4, 253, width - 253, 39), t("Alles an einem Ort. Einfach weiterschauen.",
                                              "Everything in one place. Just keep watching."), 28, "muted")
        wide = s.measure("Multiview", 28) + 100
        box = (x + width - wide, 195, wide, 72)
        on = self.surface(("multiview", 0), box, 18)
        s.icon((box[0] + 29, 215, 32, 32), "multiview", "text")
        s.text((box[0] + 71, 195, wide - 71, 72), "Multiview", 28, on=on)
        s.target(("multiview", 0), box, ui.open_multiview)
        s.exits["multiview"] = {"up": "~header", "left": "nav", "down": "hero" if ui.featured()[0] else below,
                                "right": "now" if width < 1500 - self.shift else None}
        s.exits["hero"]["up"] = "multiview"
        box = (x, 316, width, high)
        s.round(box, 24, mix(s.color("panel"), 0xFFFFFF, .05), "line", 1, "panel", True)
        on = "panel"
        art = (x + width * .63, 317, width * .37 - 1, high - 2)
        copy = art[0] - x - 70
        item, entry = ui.featured()
        if not item:
            self.eyebrow(x + 35, 347, t("WILLKOMMEN ZUHAUSE", "WELCOME HOME"), on)
            s.text((x + 35, 393, copy, 44), t("Dein Programm. Dein Moment.", "Your programme. Your moment."), 38, "text", BOLD, on=on)
            s.text((x + 35, 450, copy, 80), t("Starte einen Sender oder Titel. Hier kannst du später direkt weiterschauen.",
                                            "Start a channel or title. You can pick up right where you left off later."),
                   25, "muted", on=on, lines=2, leading=35, middle=False)
            s.icon((art[0] + art[2] / 2 - 109, 360, 218, 218), "brand")
            s.first = below
            return
        running = entry and entry["position"] > 1
        self.eyebrow(x + 35, 347, t("WEITER ANSEHEN", "CONTINUE WATCHING") if running else t("FÜR DICH", "FOR YOU"), on)
        subject = ui.subject(item)
        s.text((x + 35, 393, copy, 44), ui.item_name(subject), 38, "text", BOLD, on=on)
        place = [] if subject is item else [ui.item_name(item)]
        if running and entry["position"] >= 60:
            place.append(t("Bei {minutes} Minuten", "At {minutes} minutes").format(minutes=entry["position"] // 60))
        s.text((x + 35, 450, copy, 35), " · ".join(place) if running else t("Dein nächster Film wartet schon.", "Your next movie is waiting."),
            25, "muted", on=on)
        self.text_button(("hero", 0), x + 35, 509, 59, "▶ " + (t("Fortsetzen", "Resume") if running else t("Abspielen", "Play")),
                         lambda: ui.resume(item), 28, 20, primary=True, item=item)
        if entry and entry["duration"]:
            s.progress((x + 35, 587, copy, 4), float(entry["position"]) / entry["duration"], "accent", "line")
        picture = ui.picture(item, 500)
        s.art(art, picture, 0, "cover", "panel")
        if picture:
            # The picture is larger than its box, so its corners are covered instead.
            for name, y in (("corner-top", 316), ("corner-bottom", 292 + high)):
                s.icon((x + width - 24, y, 24, 24), name, s.ground(x + width, y))

    def now_on(self, favorites):
        """The panel with everything that runs on the favourite channels."""
        s, ui, t = self.s, self.ui, self.t
        s.clip = s.bounds((1500, 130, 420, 918))
        s.round((1524, 154, 360, 1007), 24, mix(s.color("panel"), 0xFFFFFF, .05), "line", 1, "panel", True)
        self.eyebrow(1541, 179, t("DEINE SENDER · JETZT", "YOUR CHANNELS · NOW"), "panel")
        s.text((1549, 225, 310, 65), t("Das läuft auf deinen Favoriten", "Now on your favorites"), 26, "text", BOLD, on="panel",
               lines=2, leading=32.5, middle=False)
        _, offset = self.cursor("now", len(favorites), 7)
        s.exits["now"] = {"left": "hero", "up": "~header"}
        for place in range(offset, min(len(favorites), offset + 8)):
            item, y = favorites[place], 318 + 103 * (place - offset)
            box = (1545, y, 318, 93)
            on = self.surface(("now", place), box, 14, "card")
            self.logo((1556, y + 23, 48, 48), item)
            s.text((1616, y + 15, 207, 30), ui.item_name(item), 23, "text", BOLD, on=on)
            lines = ui.programme(item) if item["kind"] == KIND_LIVE else None
            s.text((1616, y + 51, 207, 27), lines[0]["title"] if lines and lines[0] else
                   t("Keine Programmdaten verfügbar", "No programme data available"), 20, "muted", on=on)
            s.text((1816, y, 36, 93), "▷", 28, align="right", on=on)
            if place < offset + 7:
                s.target(("now", place), box, lambda item=item: ui.resume(item), item)
        s.clip = None

    def classic_home(self):
        s, ui, t = self.s, self.ui, self.t
        s.first = "library"
        self.heading(t("Bibliothek", "Library"), 99, 144, 700, 46, height=51)
        s.text((1200, 160, 621, 32), ui.profile_name(), 24, "muted", align="right")
        tiles = ((KIND_LIVE, t("Live-TV", "Live TV"), 99, 596, 0x347AC4, 0x103971),
                 (KIND_VOD, t("Filme", "Movies"), 728, 529, 0xC57728, 0x7A390F),
                 (KIND_SERIES, t("Serien", "Series"), 1292, 529, 0xB63F4E, 0x631624))
        self.cursor("library", 3, 3, 3, rule=edge)
        s.exits["library"] = {"up": "~header", "down": "~actions"}
        for index, (kind, label, x, width, upper, lower) in enumerate(tiles):
            focused = self.focused("library", index)
            box = (x, 236, width, 530)
            s.round(box, 22, upper, "focus" if focused else mix(upper, 0xECF8FF, .36), 5 if focused else 1, lower)
            middle = x + width / 2.0
            ring = [mix(mix(upper, lower, share), 0xFFFFFF, .03) for share in (.2, .66)]
            s.round((middle - 121.5, 341.5, 243, 243), 121.5, ring[0], mix(mix(upper, lower, .43), 0xFFFFFF, .17), 1, ring[1])
            s.icon((middle - 77, 386, 154, 154), "tile-" + kind)
            s.text((x, 605, width, 58), label, 52, 0xFFFFFF, BOLD, "center", mix(upper, lower, .75))
            s.target(("library", index), box, lambda kind=kind: ui.go(kind))
        actions = [("history", "play", t("Fortsetzen", "Continue"))] if ui.settings["watch_history"] else []
        actions += [("favorites", "action-favorites", t("Favoriten", "Favorites")), ("multiview", "multiview", "Multiview"),
                    ("sport", "play", t("Sport", "Sports")),
                    ("profiles", "action-profiles", t("Profile", "Profiles")),
                    ("settings", "settings", t("Einstellungen", "Settings"))]
        step = (1722 + 22) / float(len(actions))
        s.exits["actions"] = {"up": "~library"}
        self.cursor("actions", len(actions), len(actions), len(actions), rule=edge)
        for index, (key, icon, label) in enumerate(actions):
            box = (99 + step * index, 832, step - 22, 134)
            on = self.surface(("actions", index), box, 18)
            s.icon((box[0] + box[2] / 2 - 22, 855, 45, 45), icon, "accent")
            s.text((box[0], 902, box[2], 42), label, 32, "text", SEMIBOLD, "center", on)
            s.target(("actions", index), box, lambda key=key: ui.shortcut(key))
        s.text((99, 1007, 1722, 28), "Version " + VERSION, 22, "muted")

    # Settings

    def page_settings(self):
        if self.ui.section:
            self.settings_section()
        else:
            self.settings_tiles()

    def settings_tiles(self):
        s, ui, t = self.s, self.ui, self.t
        left, width, step, up = (197, 394, 413.5, 0) if self.modern else (87, 422, 441.5, -4 + self.lift / 2)
        if self.shift:
            left, step, width = 412, 367, 348
        s.first = "tiles"
        s.text((left, 178 + up, 4 * step - 19, 70), t("Einstellungen", "Settings"), 49.7, "text", BOLD, "center")
        self.cursor("tiles", len(SETTINGS), 5, 4, rule=lambda *_: 0)
        s.exits["tiles"] = {"left": "nav" if self.modern else None, "up": "~header"}
        for index, group in enumerate(SETTINGS):
            row, column = divmod(index, 4)
            box = (left + step * column, 275 + up + 182.6 * row, width, 164)
            if self.focused("tiles", index):
                s.round(box, 18, "select", "focus", 4)
                on = "select"
            else:
                self.glass(box, 18)
                on = self.on_glass(box, box[0], box[1] + 110)
            s.icon((box[0] + 36, box[1] + 31, 50, 50), "settings" if group["id"] == "general" else "section-" + group["id"], "accent")
            s.text((box[0] + 36, box[1] + 98, width - 50, 36), t(group["de"], group["en"]), 33.5, "text", BOLD, on=on)
            s.target(("tiles", index), box, lambda key=group["id"]: ui.open_section(key))

    def settings_section(self):
        s, ui, t = self.s, self.ui, self.t
        group = next(row for row in SETTINGS if row["id"] == ui.section)
        rows = ui.settings_rows()
        narrow = ui.section in ("profiles", "updates")
        width = 900 if ui.section == "profiles" else 860 if narrow else 1440
        x = (1014 if self.modern else 960) - width / 2.0 + self.shift / 2
        inner, pad = width - (110 if width != 860 else 70), 55 if width != 860 else 35
        updates = ui.section == "updates"
        sizes = {"field": 85, "check": 90, "choice": 86, "button": 72, "primary": 72, "text": 39, "profile": 86}
        if updates:
            sizes["check"] = 72
        elif narrow:
            sizes["button"] = 86
        gap = 18 if updates else 39
        heights = [sizes[row["type"]] if row["type"] != "text" else 39.2 * max(1, len(row.get("lines", ())) or row.get("rows", 1))
                   for row in rows]
        for index, row in enumerate(rows):
            if row["type"] == "text":
                size = 24 if row.get("small") else 28
                count = 1
                while count < 6 and s.measure(row["text"], size) > inner * count * .94:
                    count += 1
                heights[index] = count * size * 1.4
        head = 31 if updates else 39
        # The remark below the profiles belongs to the button above it.
        gaps = [6 if row.get("small") and narrow else gap for row in rows]
        total = head + 88 + (8 if updates else 16) + sum(heights) + sum(gaps[1:]) + head
        room = 1048 - 130
        top = 130 + (room - min(total, room)) / 2.0 - (0 if self.modern else 4) + (0 if self.modern else 0)
        active, places, y = 0, [], head + (96 if updates else 104) - gap
        for index, height in enumerate(heights):
            y += gaps[index] if index else gap
            places.append(y)
            y += height
            if ui.held[0] == "options" and ui.held[1] in rows[index].get("keys", (rows[index].get("key"),)):
                active = index
        scroll = 0
        if total > room:
            scroll = max(0, min(places[active] + heights[active] / 2.0 - room / 2.0, total - room))
            # Never cut a line at the upper edge.
            scroll = min([place - 40 for place in places if place - 40 >= scroll] or [scroll])
        box = (x, top, width, min(total, room))
        self.glass(box, 26)
        s.first = "options"
        s.exits["options"] = {"up": ("header", "back") if not self.cinema else "nav", "left": "nav" if self.modern else None}
        s.clip = s.bounds((x, top + 2, width, box[3] - 4))
        s.text((x, top + head - scroll, width, 52), t(group["de"], group["en"]), 43.2, "text", SEMIBOLD, "center",
               self.on_glass(box, x, top + head + 26 - scroll))
        for row, height, place in zip(rows, heights, places):
            y = top + place - scroll
            if y + height > top + box[3] or y < top:
                # Out of sight, but the arrow keys still find it.
                for key in row.get("keys", (row["key"],) if row.get("action") else ()):
                    s.target(("options", key), (x + pad, y, inner, height))
                continue
            self.setting(row, (x + pad, y, inner, height), self.on_glass(box, x, y + height / 2.0))
        s.clip = None
        if updates:
            s.text((192 + self.shift, 1005, 800, 28) if self.modern else (82, 1011, 800, 28), "Version " + VERSION, 22, "muted")

    def setting(self, row, box, ground):
        s, ui, t = self.s, self.ui, self.t
        x, y, width, height = box
        kind, size = row["type"], 34
        if kind == "text":
            small = row.get("small")
            text = 24 if small else 28
            s.text(box, row["text"], text, "danger" if row.get("error") else "muted" if row.get("muted") else "text", on=ground,
                   lines=6, leading=text * 1.4, align="center", middle=False)
            return
        if kind == "profile":
            s.round(box, 12, ground, "line")
            s.text((x + 21, y, width - 420, height), row["label"], size, "text", BOLD, on=ground)
            self.button(("options", row["keys"][0]), (x + width - 401, y + 10, 195, 66), t("Auswählen", "Select"), row["select"],
                        33.5, pad=0, enabled=row["select"] is not None)
            self.button(("options", row["keys"][1]), (x + width - 195, y + 10, 180, 66), t("Entfernen", "Remove"), row["remove"],
                        33.5, pad=0)
            return
        key = ("options", row["key"])
        if kind in ("button", "primary"):
            whole = ui.section in ("profiles", "updates")
            wide = width if whole else 825
            self.button(key, (x + (width - wide) / 2.0, y, wide, height), row["label"], row["action"], size, primary=kind == "primary",
                        align="left", pad=22)
            return
        if kind == "choice":
            on = self.surface(key, box, 18, "tile", "accent" if row["current"] else "edge")
            weight = BOLD if row["chosen"] else REGULAR
            if row["current"]:
                s.text((x + 239, y, 40, height), "✓", size, "accent", BOLD, on=on)
            s.text((x + 294, y, 743, height), row["label"], size, "text", weight, "center", on)
            if row["chosen"] and not row["current"]:
                s.text((x + width - 330, y, 310, height), t("Noch nicht gespeichert", "Not saved yet"), 22,
                       "muted", align="right", on=on)
            s.target(key, box, row["action"])
            return
        if ui.section == "updates":
            # Here the whole line is the switch.
            on = self.surface(key, box, 18, "select" if self.focused(*key) else "card", "line")
        else:
            on = "card"
            s.round(box, 18, on, "line")
        s.text((x + 23, y, width - 620 if kind == "field" else width - 130, height), row["label"], size, on=on)
        if kind == "check":
            mark = (x + width - 65, y + (height - 42) / 2.0, 42, 42)
            focused = self.focused(*key) and ui.section != "updates"
            s.round(mark, 11, "accent" if row["on"] else "card", "focus" if focused else "edge", 4 if focused else 1)
            if row["on"]:
                s.icon((mark[0] + 6, mark[1] + 6, 30, 30), "check", "background")
            if row["action"]:
                s.target(key, box, row["action"])
            return
        select = (x + width - 577, y + 9, 554, 67)
        on = self.surface(key, select, 18)
        s.text((select[0] + 44, y + 9, 466, 67), row["value"], size, align="center", on=on)
        s.icon((select[0] + 517, select[1] + 26, 16, 16), "chevron", "text")
        s.target(key, select, row["action"])

    # Before the library is there

    def panel(self, box):
        self.s.round(box, 28, mix(self.s.color("panel"), 0xFFFFFF, .05), "line", 1, "panel", True)

    def page_profiles(self):
        s, ui, t = self.s, self.ui, self.t
        profiles = ui.store.saved_profiles()
        visible = min(6, len(profiles))
        height = 287 + 98 * max(1, visible) + 84
        top = (1080 - height) / 2.0
        self.panel((400, top, 1120, height))
        s.icon((445, top + 50, 78, 78), "brand")
        s.text((545, top + 45, 900, 53), t("Deine Profile", "Your profiles") if profiles else
               t("Willkommen bei Dado Player", "Welcome to Dado Player"), 48, "text", BOLD, on="panel")
        s.text((545, top + 102, 900, 31), "Enigma2 · " + VERSION, 22, "muted", on="panel")
        y = top + 162
        s.first = "profiles" if profiles else "below"
        if profiles:
            _, offset = self.cursor("profiles", len(profiles) * 3, visible, 3)
            s.exits["profiles"] = {"down": "below"}
            for place in range(offset, min(len(profiles), offset + visible)):
                profile = profiles[place]
                box = (445, y, 779, 91)
                on = self.surface(("profiles", place * 3), box, 18)
                s.text((466, y + 11, 737, 37), ui.name_of(profile), 28, "text", BOLD, on=on)
                s.text((466, y + 48, 737, 32), "Xtream" if profile["kind"] != "M3u" else "M3U", 24,
                       "muted", on=on)
                s.target(("profiles", place * 3), box, lambda profile=profile: ui.connect(profile))
                self.button(("profiles", place * 3 + 1), (1232, y, 123, 91), t("Bearbeiten", "Edit"),
                            lambda profile=profile: ui.edit_profile(profile), 22, pad=0)
                self.button(("profiles", place * 3 + 2), (1362, y, 113, 91), t("Entfernen", "Remove"),
                            lambda profile=profile: ui.ask_remove(profile), 22, pad=0)
                y += 98
        y += 21
        s.exits["below"] = {"up": "profiles" if profiles else None}
        x = 12 + self.text_button(("below", 0), 445, y, 59, t("Neues Profil", "New profile"), ui.new_profile, primary=True)
        x = 12 + self.text_button(("below", 1), x, y, 59, t("Zugang aus dado.txt laden", "Load sign-in details from dado.txt"),
                                  ui.read_access)
        self.text_button(("below", 2), x, y, 59, t("Einstellungen", "Settings"), ui.start_settings)
        if ui.message:
            s.text((445, y + 76, 1030, 62), ui.message, 24, "danger" if ui.failed else "muted", on="panel", lines=2, middle=False)

    def page_form(self):
        """The same fields as on the other devices. OK opens the keyboard of the box."""
        s, ui, t = self.s, self.ui, self.t
        self.panel((400, 173, 1120, 734))
        s.icon((445, 223, 78, 78), "brand")
        adding, others = ui.form_from == "settings", bool(ui.store.state["profiles"])
        s.text((545, 218, 900, 53), t("Profil hinzufügen", "Add profile") if adding else
               t("Profil verbinden", "Connect profile") if others else
               t("Willkommen bei Dado Player", "Welcome to Dado Player"), 48, "text", BOLD, on="panel")
        s.text((545, 275, 900, 31), "Enigma2 · " + VERSION, 22, "muted", on="panel")
        s.first = "form"
        form, m3u = ui.form, ui.form["kind"] == "M3u"
        fields = [("name", t("Profilname", "Profile name"), (445, 376, 502, 64)),
                  ("kind", t("Anmeldemethode", "Sign-in method"), (973, 376, 502, 64))]
        if m3u:
            fields.append(("m3u_url", t("M3U-Adresse", "M3U address"), (445, 502, 1030, 64)))
        else:
            fields += [("host", t("Server-Adresse", "Server address"), (445, 502, 1030, 64)),
                       ("username", t("Benutzername", "Username"), (445, 628, 502, 64)),
                       ("password", t("Passwort", "Password"), (973, 628, 502, 64))]
        for key, label, box in fields:
            s.text((box[0], box[1] - 40, box[2], 32), label, 24, "muted", on="panel")
            value = form.get(key, "")
            if key == "kind":
                on = self.surface(("form", key), box, 18)
                s.text((box[0] + 21, box[1], 420, 64), t("M3U-Wiedergabeliste", "M3U playlist") if m3u else "Xtream Codes", 28, on=on)
                s.icon((box[0] + 465, box[1] + 24, 16, 16), "chevron", "text")
            else:
                on = self.surface(("form", key), box, 18, "input", "line")
                s.text((box[0] + 21, box[1], box[2] - 42, 64), "●" * min(24, len(value)) if key == "password" else value, 28, on=on)
            s.target(("form", key), box, lambda key=key: ui.edit_field(key))
        y = 714 if not m3u else 588
        self.button(("form", "save"), (445, y, 500, 65), t("Profil speichern", "Save profile") if adding else
                    t("Verbinden & speichern", "Connect & save"), ui.save_form, 25, primary=True)
        if adding or others:
            self.button(("form", "back"), (975, y, 500, 65), t("Abbrechen", "Cancel") if adding else
                        t("Zurück zu Profilen", "Back to profiles"), ui.close_form, 25)
        else:
            self.button(("form", "file"), (975, y, 500, 65), t("Zugang aus dado.txt laden", "Load sign-in details from dado.txt"),
                        ui.read_access, 25)
        y += 103
        s.text((445, y, 1030, 62), ui.message or t("Zugangsdaten werden auf diesem Gerät gespeichert.",
                                                  "Credentials are stored on this device."), 22,
               "danger" if ui.message and ui.failed else "muted", on="panel", lines=2, middle=False)

    def page_loading(self):
        s, ui, t = self.s, self.ui, self.t
        s.icon((840, 330, 240, 240), "ring-%d" % ui.ring)
        s.text((400, 594, 1120, 84), "Dado Player", 72, "text", BOLD, "center")
        s.text((400, 690, 1120, 46), t("Deine Bibliothek wird geladen", "Loading your library"), 34, align="center")
        s.first = "loading"
        label = t("Abbrechen", "Cancel")
        width = s.measure(label, 28) + 44
        self.button(("loading", 0), (960 - width / 2, 860, width, 59), label, ui.cancel_loading, pad=0)

    # Dialogs

    def modal(self, modal):
        s = self.s
        s.first = "modal"
        getattr(self, "modal_" + modal["kind"])(modal)

    def window(self, width, height, radius=22):
        box = ((1920 - width) / 2.0, (1080 - height) / 2.0, width, height)
        upper = mix(self.sheen[0], self.s.color("panel"), .35)
        self.s.cover(box)
        self.s.round(box, radius, upper, "edge", 1, mix(self.sheen[1], self.s.color("shade"), .1), width > height * 3.7)
        self.paper = mix(upper, self.sheen[1], .4)
        return box

    def modal_button(self, key, box, label, action, **options):
        """Dialog buttons react although the page below is out of reach."""
        modal, held = self.ui.modal, self.ui.held
        self.ui.held, self.ui.modal = self.ui.focus, None
        try:
            self.button(key, box, label, action, **options)
        finally:
            self.ui.modal, self.ui.held = modal, held

    def modal_list(self, modal):
        """Choose one entry, or switch several on and off."""
        s, ui, t = self.s, self.ui, self.t
        total = modal["total"]
        visible = min(total, 8)
        shown = min(visible, 8)
        width = modal.get("width", 800)
        x, y, _, _ = self.window(width, 284 + 72 * shown)
        s.text((x + 45, y + 45, width - 90, 41), modal["title"], 34, "text", BOLD, on=self.paper)
        s.text((x + 45, y + 106, width - 90, 34), modal.get("hint") or t(
            "Mit Pfeilen auswählen · OK bestätigen · Zurück abbrechen", "Select with arrows · OK confirm · Back cancel"),
            24, "muted", on=self.paper)
        zone, index = ui.focus
        index = index if zone == "modal" else 0
        modal["offset"] = follow(modal.get("offset", 0), min(index, total - 1), shown, total) if total else 0
        s.flows["modal"] = Flow(total + 1, 1, shown)
        top = y + 165
        for place in range(modal["offset"], min(total, modal["offset"] + shown)):
            label, marked = modal["row"](place)
            box = (x + 51, top + 72 * (place - modal["offset"]), width - 102, 60)
            self.modal_button(("modal", place), box, label, lambda place=place: modal["pick"](place), selected=marked,
                              align="left", pad=21)
            if marked:
                s.text((box[0], box[1], box[2] - 21, 60), "✓", 28, "select_text", align="right", on="select")
        self.modal_button(("modal", total), (x + 51, top + 72 * shown + 14, width - 102, 60),
                          modal.get("cancel") or t("Abbrechen", "Cancel"), ui.close_modal)

    def modal_dialog(self, modal):
        s, ui = self.s, self.ui
        lines = 0
        for part in modal["text"]:
            lines += max(1, int(s.measure(part, 28) / 900) + 1)
        buttons = modal["buttons"]
        columns = len(buttons) if len(buttons) < 4 else 2
        below = 78 * ((len(buttons) - 1) // columns)
        height = 250 + 39.2 * max(1, lines) + modal.get("room", 0) + below
        x, y, width, _ = self.window(1040, height)
        s.text((x + 45, y + 45, 950, 48), modal["title"], 44, "text", BOLD, on=self.paper)
        top = y + 114
        for part in modal["text"]:
            top += s.text((x + 45, top, 950, 39), part, 28, on=self.paper, lines=4, leading=39.2, middle=False)
        step = (950 + 16) / float(columns)
        s.flows["modal"] = Flow(len(buttons), columns)
        for index, (label, action, primary) in enumerate(buttons):
            self.modal_button(("modal", index), (x + 45 + step * (index % columns), y + height - 107 - below + 78 * (index // columns),
                                                  step - 16, 62), label,
                              lambda action=action: ui.answer(action), primary=primary, pad=8)

    def modal_text(self, modal):
        """A long description, moved by the arrow keys."""
        s, ui = self.s, self.ui
        from .scene import wrap
        rows = wrap(" ".join(modal["text"].split()), REGULAR, s.px(28), s.px(930), 400)
        shown = min(len(rows), 16)
        height = 260 + 39.2 * shown
        x, y, _, _ = self.window(1040, height)
        s.text((x + 45, y + 45, 950, 41), modal["title"], 34, "text", BOLD, on=self.paper)
        modal["line"] = max(0, min(modal["line"], len(rows) - shown))
        for index, row in enumerate(rows[modal["line"]:modal["line"] + shown]):
            s.text((x + 45, y + 106 + 39.2 * index, 960, 39.2), row, 28, on=self.paper)
        s.flows["modal"] = Flow(1)
        self.modal_button(("modal", 0), (x + 45, y + height - 107, 950, 62), self.t("Schließen", "Close"), ui.close_modal)

    def modal_pin(self, modal):
        s, ui, t = self.s, self.ui, self.t
        extra = (44 if modal.get("error") else 0) + (52 if modal.get("name") else 0)
        x, y, width, height = self.window(620, 625 + extra)
        s.text((x, y + 45, width, 52), t("Elternsperre", "Parental lock"), 44, "text", BOLD, "center", self.paper)
        y += 108
        if modal.get("error"):
            s.text((x + 20, y, width - 40, 36), modal["error"], 24, "danger", align="center", on=self.paper)
            y += 44
        s.text((x + 20, y, width - 40, 40), modal["prompt"], 28, align="center", on=self.paper)
        y += 48
        if modal.get("name"):
            s.text((x + 20, y, width - 40, 44), modal["name"], 32, "text", BOLD, "center", self.paper)
            y += 52
        count = len(modal["pin"])
        s.text((x, y, width, 48), "●" * count + "○" * (4 - count), 36, align="center", on=self.paper)
        y += 66
        keys = "1234567890"
        left = x + 130
        for index, digit in enumerate(keys):
            row, column = divmod(index if digit != "0" else 10, 3)
            self.modal_button(("modal", index), (left + 122.6 * column, y + 70 * row, 114.6, 62), digit,
                              lambda digit=digit: ui.pin_digit(digit), pad=4)
        self.modal_button(("modal", 10), (left + 245.3, y + 210, 114.6, 62), "", ui.pin_delete, pad=4)
        s.icon((left + 287.6, y + 226, 30, 30), "delete", "text")
        y += 296
        self.modal_button(("modal", 11), (left, y, 176, 62), modal["accept"], ui.pin_accept, primary=True, size=26, pad=4,
                          enabled=count == 4)
        self.modal_button(("modal", 12), (left + 184, y, 176, 62), t("Abbrechen", "Cancel"), ui.close_modal, size=26, pad=4)


def compose(ui):
    """Draw the current page. Returns the finished picture."""
    from .cinema import CinemaPages
    scene = Scene(ui.factor, THEMES[ui.theme])
    page = (CinemaPages if ui.layout == "cinema" else Pages)(ui, scene)
    page.draw()
    if ui.modal:
        scene.dim()
        scene.backdrop = None
        page.modal(ui.modal)
    return scene
