# -*- coding: utf-8 -*-
"""The Kino style: a stage that shows the focused title, and rows that slide under a standing frame."""
from __future__ import division, unicode_literals

import re
import time

from .models import KIND_EPISODE, KIND_LIVE, KIND_SERIES, KIND_VOD, item_key
from .pages import Pages, edge
from .scene import BOLD, REGULAR, SEMIBOLD, Flow

ROW_LIMIT = 40
GAP, TITLE, SPACE, HERO_SHIFT = 16, 56, 36, 196
SIZES = {"poster": (208, 312, 0), "top": (336, 312, 0), "wide": (328, 184, 72), "chips": (208, 64, 0)}
ADULT = re.compile(r"\b(xxx|x-rated|adults?|erotik|erotic|porno?|18\s?\+)|\+\s?18\b", re.I)
YEAR = re.compile(r"[(\[](19\d\d|20\d\d)[)\]]")
QUALITY = re.compile(r"\b(4K|UHD|HDR10\+?|HDR|DV|3D)\b", re.I)
PREFIX = re.compile(r"^\s*[|\[(]?\s*[A-Z]{2,3}\s*(?:[|\])]\s*[-:]?|\s[-–]\s)\s*")
CUT_YEAR = re.compile(r"\s*[(\[](?:19|20)\d\d[)\]]\s*")
CUT_QUALITY = re.compile(r"\s*[(\[]?\b(?:4K|UHD|HDR10\+?|HDR|DV|FHD|HEVC|H\.?265|1080p|2160p)\b[)\]]?\s*", re.I)


def title_parts(name):
    """"DE - Film (2024) 4K" is the title "Film" with year and quality as separate facts."""
    year, quality = YEAR.search(name), QUALITY.search(name)
    title = CUT_QUALITY.sub(" ", CUT_YEAR.sub(" ", PREFIX.sub("", name)))
    quality = quality.group(1).upper() if quality else ""
    return " ".join(title.split()) or name, year.group(1) if year else "", "4K" if quality == "UHD" else quality


def facts(item, info, t):
    info = info or {}
    _, year, quality = title_parts(item["name"])
    rating = info.get("rating") or item.get("rating")
    result = [info.get("year") or year, info.get("genre"),
              t("{count} Min.", "{count} min").format(count=info["minutes"]) if info.get("minutes") else "", quality,
              "★ %.1f" % rating if rating and 0 < rating <= 10 else ""]
    return [text for text in result if text]


def adult_categories(section):
    return set(row["id"] for row in section.categories if ADULT.search(row["name"]))


def recent_items(section, count, skip):
    """The newest titles. Playlists carry no dates, their own order is all there is."""
    result = []
    for item in section.newest or section.items:
        if not skip(item):
            result.append(item)
            if len(result) == count:
                break
    return result


def top_rated(section, skip):
    """Best rated among the newest titles, so the ranking moves with the provider."""
    rated = [item for item in recent_items(section, 400, skip) if item.get("logo") is not None and
             0 < (item.get("rating") or 0) <= 10]
    rated.sort(key=lambda item: (-item["rating"], -(item.get("added") or 0)))
    names, top = set(), []
    for item in rated:
        name = title_parts(item["name"])[0].lower()
        if name not in names:
            names.add(name)
            top.append(item)
            if len(top) == 10:
                return top
    return []


def row(key, title, kind, items, **options):
    return dict(options, id=key, title=title, kind=kind, items=items)


def cinema_rows(page, catalogue, history, favorites, hidden, locked, t):
    rows = []
    kinds = [kind for kind in (KIND_VOD, KIND_SERIES) if page in ("home", kind)]
    wants = lambda item: (KIND_SERIES if item["kind"] == KIND_EPISODE else item["kind"]) in kinds
    rows.append(row("continue", t("Weiterschauen", "Continue watching"), "poster",
                    [item for item in history if item["kind"] != KIND_LIVE and wants(item)][:ROW_LIMIT], play=True))
    if page == "home":
        channels = [item for item in favorites if item["kind"] == KIND_LIVE]
        seen = set(item_key(item) for item in channels)
        recent = [item for item in history if item["kind"] == KIND_LIVE and item_key(item) not in seen][:20]
        rows.append(row("channels", t("Deine Sender", "Your channels"), "wide", channels[:ROW_LIMIT]))
        rows.append(row("recent-channels", t("Zuletzt gesehene Sender", "Recently watched channels"), "wide", recent))
        if not channels and not recent:
            section = catalogue.section(KIND_LIVE)
            rows.append(row("live", t("Live-TV entdecken", "Discover Live TV"), "wide", recent_items(
                section, 20, lambda item: item["category"] in hidden[KIND_LIVE])))
    names = {KIND_VOD: (t("Top 10 Filme nach Bewertung", "Top 10 movies by rating"), t("Neue Filme", "New movies")),
             KIND_SERIES: (t("Top 10 Serien nach Bewertung", "Top 10 series by rating"), t("Neue Serien", "New series"))}
    for kind in kinds:
        section = catalogue.section(kind)
        skip = unwanted(section, hidden[kind], locked)
        rows.append(row("top-" + kind, names[kind][0], "top", top_rated(section, skip)))
        rows.append(row("new-" + kind, names[kind][1], "poster", recent_items(section, ROW_LIMIT, skip),
                        more="recent" if page == kind else None))
    rows.append(row("mine", t("Meine Liste", "My list"), "poster",
                    [item for item in favorites if item["kind"] != KIND_LIVE and wants(item)][:ROW_LIMIT]))
    for kind in kinds:
        section = catalogue.section(kind)
        closed = hidden[kind] | (adult_categories(section) if page == "home" else set())
        categories = [entry for entry in section.categories if entry["id"] in section.groups and entry["id"] not in closed]
        for entry in categories[:6] if page == "home" else categories:
            items = section.groups[entry["id"]]
            rows.append(row("%s:%s" % (kind, entry["id"]), entry["name"], "poster", items[:ROW_LIMIT],
                            more=entry["id"] if page == kind and len(items) > ROW_LIMIT else None))
    return [entry for entry in rows if entry["items"]]


def unwanted(section, hidden, locked):
    """Titles the app must not put on the stage or into a ranking by itself."""
    closed = hidden | adult_categories(section)
    return lambda item: item["category"] in closed or locked(item)


def featured_item(page, catalogue, hidden, locked, day=None):
    """A new title of the day for the stage: the same all day long, never without a picture."""
    day = int(time.time() // 86400) if day is None else day
    pools = []
    for kind in (KIND_VOD, KIND_SERIES):
        if page in ("home", kind):
            section = catalogue.section(kind)
            pool = [item for item in recent_items(section, 30, unwanted(section, hidden[kind], locked))
                    if item.get("logo") is not None]
            if pool:
                pools.append(pool)
    if not pools:
        return None
    pool = pools[day % len(pools)]
    choice = [item for item in pool if (item.get("rating") or 0) >= 6] or pool
    return choice[day % len(choice)]


def width_of(entry):
    return SIZES[entry["kind"]][0] + GAP


def height_of(entry):
    _, height, below = SIZES[entry["kind"]]
    return TITLE + height + (below or (44 if entry.get("captions") else 0)) + SPACE


def count_of(entry):
    return len(entry["items"]) + (1 if entry.get("more") else 0)


KEYS = "abcdefghijklmnopqrstuvwxyz1234567890"
TABS = (("search", None, None), ("home", "Startseite", "Home"), ("series", "Serien", "Series"), ("vod", "Filme", "Movies"),
        ("live", "Live TV", "Live TV"), ("favorites", "Meine Liste", "My list"), ("sport", "Sport", "Sports"))
TOOLS = (("multiview", None, None), ("refresh", "Liste aktualisieren", "Refresh library"), ("settings", None, None))
TABS += TOOLS


class Pad(Flow):
    """The search field, three wide keys below it and six columns of letters and digits."""

    def __init__(self):
        Flow.__init__(self, len(KEYS) + 4)
        self.keys = ["field", " ", "delete", "clear"] + list(KEYS)

    def step(self, index, dx, dy):
        if index < 4:
            if dx:
                return index + dx if index and 0 < index + dx < 4 else None
            if dy < 0:
                return 0 if index else None
            return 4 + (index - 1) * 2 if index else 1
        column = (index - 4) % 6
        if dx:
            return index + dx if 0 <= column + dx < 6 and index + dx < self.total else None
        if dy < 0:
            return index - 6 if index > 9 else 1 + column // 2
        return index + 6 if index + 6 < self.total else None


class CinemaPages(Pages):
    def draw(self):
        ui = self.ui
        if ui.opened:
            self.title_page(ui.opened)
        elif ui.page in ("home", KIND_VOD, KIND_SERIES) and not ui.memory(ui.page).get("open"):
            self.front(ui.page)
            self.navigation()
        else:
            Pages.draw(self)

    def frame(self):
        self.navigation()

    def navigation(self):
        s, ui = self.s, self.ui
        s.icon((96, 32, 44, 44), "brand")
        s.text((154, 26, 300, 56), "Dado Player", 28, "text", BOLD)
        self.cursor("nav", len(TABS), len(TABS), len(TABS), start=ui.nav_index(), rule=edge)
        s.exits["nav"] = {"down": "main"}
        widths = [56 if not de else s.measure(self.t(de, en), 24, SEMIBOLD) + 78 if key == "refresh" else
                  s.measure(self.t(de, en), 28, SEMIBOLD) + 40 for key, de, en in TABS]
        # The tools end before the clock. The pages stand in the middle of what is left beside the name.
        tabs = len(TABS) - len(TOOLS)
        tools = 1783 - sum(widths[tabs:]) - 8 * len(TOOLS)
        tab_span = sum(widths[:tabs]) + 8 * (tabs - 1)
        start = 500 if tab_span <= min(tools, 1460) - 500 else 430
        x = start + max(0, (min(tools, 1460) - start - tab_span) / 2.0)
        for index, (key, de, en) in enumerate(TABS):
            width = widths[index]
            if index == tabs:
                x = tools
            box = (x, 26, width, 56)
            focused = self.focused("nav", index)
            selected = key == ui.page or key == "favorites" and ui.page == "history"
            on, ink = s.theme["background"], 0xC9CDD6
            if focused:
                on, ink = s.color("focus"), "ink"
            elif selected:
                on, ink = self.s.tint(0, 0, 0xFFFFFF, .16), 0xFFFFFF
            if focused or selected:
                s.round(box, 28, on)
            if key == "refresh":
                s.icon((x + 18, 39, 30, 30), ui.refresh_icon, ink if focused or ui.refresh_tint == "text" else ui.refresh_tint)
                s.text((x + 60, 26, width - 60, 56), self.t(de, en), 24, ink, SEMIBOLD, on=on)
            elif de:
                s.text(box, self.t(de, en), 28, ink, SEMIBOLD, "center", on)
            else:
                s.icon((x + 13, 39, 30, 30), key, ink)
            s.target(("nav", index), box, lambda key=key: ui.press(key))
            x += width + 8
        s.text((1797, 26, 123, 56), ui.clock(), 28)

    # The stage

    def front(self, page):
        ui, t = self.ui, self.t
        feature = ui.cinema_feature(page)
        actions = []
        if feature:
            actions.append(("▶ " + t("Abspielen", "Play"), "", lambda: ui.play_feature(feature)))
            actions.append((t("Mehr Infos", "More info"), "", lambda: ui.open(feature)))
            headline = {"eyebrow": t("NEUER FILM", "NEW MOVIE") if feature["kind"] == KIND_VOD else t("NEUE SERIE", "NEW SERIES")}
        else:
            headline = {"eyebrow": t("WILLKOMMEN ZUHAUSE", "WELCOME HOME"),
                        "title": t("Dein Programm. Dein Moment.", "Your programme. Your moment."),
                        "text": t("Starte einen Sender oder Titel. Hier kannst du später direkt weiterschauen.",
                                  "Start a channel or title. You can pick up right where you left off later.")}
        if page != "home":
            actions.append((t("Alle Kategorien", "All categories"), "", lambda: ui.open_categories(page, "all")))
        elif not feature:
            actions.append((t("Live TV", "Live TV"), "", lambda: ui.go(KIND_LIVE)))
        self.stage(ui.cinema_sections(page), feature, headline, actions)

    def page_favorites(self):
        ui, t = self.ui, self.t
        rows = ui.cinema_list()
        actions = []
        if ui.settings["watch_history"]:
            actions.append((t("Verlauf bearbeiten", "Edit history"), "", lambda: ui.go("history")))
        elif not rows:
            actions.append((t("Filme", "Movies"), "", lambda: ui.go(KIND_VOD)))
        self.stage(rows, None, {"title": t("Meine Liste", "My list"), "text": t(
            "Alles, was du dir gemerkt oder angefangen hast.", "Everything you saved or started watching.") if rows else t(
            "Merke dir Filme, Serien und Sender mit der gelben Taste. Sie erscheinen dann hier.",
            "Save movies, series and channels with the yellow button. They will appear here.")}, actions)

    def title_page(self, title):
        ui, t = self.ui, self.t
        item, series = title["item"], title["item"]["kind"] == KIND_SERIES
        episodes, season = title.get("episodes"), title.get("season")
        target, position = ui.next_up(title)
        resuming = position >= 30
        actions = []
        if series and not episodes:
            label = (t("Folgen erneut laden", "Reload episodes") if title.get("failed") else
                     t("Folgen werden geladen …", "Loading episodes…") if episodes is None else
                     t("Keine Folgen verfügbar.", "No episodes available."))
            actions.append((label, "", ui.reload_episodes if title.get("failed") else lambda: None))
        else:
            actions.append(("▶ " + (t("Fortsetzen", "Resume") if resuming else t("Abspielen", "Play")),
                            ui.item_name(target) if series else "", lambda: ui.play(target, position if resuming else 0)))
            if resuming:
                actions.append((t("Von vorne", "From the start"), "", lambda: ui.play(target, 0)))
        actions.append((("✓ " if item_key(item) in ui.favorite_keys else "+ ") + t("Meine Liste", "My list"), "",
                        lambda: ui.favorite(item)))
        rows, words = [], []
        if episodes:
            seasons = sorted(episodes)
            if sum(len(rows) for rows in episodes.values()) > 1:
                actions.append((t("Zufällige Folge", "Random episode"), "", ui.play_random))
            words = [t("1 Staffel", "1 season") if len(seasons) == 1 else
                     t("{count} Staffeln", "{count} seasons").format(count=len(seasons))]
            if len(seasons) > 1:
                rows.append(row("seasons", t("Staffeln", "Seasons"), "chips",
                                [{"id": "season-%d" % number, "kind": "season", "name": "%s %d" % (t("Staffel", "Season"), number),
                                  "number": number, "category": ""} for number in seasons],
                                chosen=season, start=seasons.index(season)))
            start = next((place for place, entry in enumerate(episodes[season]) if target and entry["id"] == target["id"]), 0)
            rows.append(row("episodes-%d" % season, t("Folgen", "Episodes") + (
                " · %s %d" % (t("Staffel", "Season"), season) if len(seasons) > 1 else ""), "wide", episodes[season], start=start))
        related = ui.related(item)
        if related:
            rows.append(row("related", t("Mehr davon", "More like this"), "poster", related))
        self.stage(rows, item, {"facts": words}, actions)

    def stage(self, rows, feature, headline, actions, compact=False):
        s, ui = self.s, self.ui
        inset, right, area = (648, 1920, 140) if compact else (96, 1920, 596)
        ids = [entry["id"] for entry in rows]
        held = ui.held[0] or ""
        if held == "stage":
            ui.places[ui.place] = None
        elif held.startswith("row/"):
            ui.places[ui.place] = held[4:]
        chosen = ui.places.get(ui.place)
        current = ids.index(chosen) if chosen in ids else -1 if actions else 0
        if held.startswith("row/") and chosen not in ids:
            # The row went away under the focus, for example with the last favourite.
            ui.held = ("row/" + ids[0], 0) if rows and not actions else ("stage", 0)
        s.first = "row/" + ids[current] if rows and current >= 0 else "stage"
        s.main = s.first
        if actions:
            s.flows["stage"] = Flow(len(actions), len(actions))
        cursors = []
        for index, entry in enumerate(rows):
            zone, visible = "row/" + entry["id"], int((right - inset - 24 + GAP) // width_of(entry))
            cursors.append(self.cursor(zone, count_of(entry), visible, count_of(entry), visible, entry.get("start", 0),
                                       lambda _, place, room, total: max(0, min(place, total - room))))
            s.exits[zone] = {"up": "row/" + ids[index - 1] if index else "stage" if actions else "nav",
                             "down": "row/" + ids[index + 1] if index + 1 < len(rows) else None,
                             "left": "pad" if compact else None}
        if not compact:
            focused = rows[current] if rows and current >= 0 else None
            rested = None
            if focused:
                place = cursors[current][0]
                wanted = focused["id"], place
                if ui.rested is None or ui.rested[0] != ui.place:
                    ui.rested = ui.place, wanted
                key, place = ui.rested[1]
                entry = next((entry for entry in rows if entry["id"] == key), None)
                if entry and place < len(entry["items"]) and entry["kind"] != "chips":
                    rested = entry, entry["items"][place]
            else:
                ui.rested = None
            self.billboard(feature, headline, rested)
            if actions and current < 0:
                self.actions(actions, "row/" + ids[0] if rows else None)
        s.clip = s.bounds((inset - 28 if compact else 0, area, right - (inset - 28 if compact else 0), 1080 - area))
        y = area + (HERO_SHIFT if current < 0 else 0)
        for index in range(max(0, current), len(rows)):
            if y >= 1080:
                break
            self.strip(rows[index], cursors[index], inset, y, index == current)
            y += height_of(rows[index])
        s.clip = None

    def actions(self, actions, below):
        s = self.s
        self.cursor("stage", len(actions), len(actions), len(actions), rule=edge)
        s.exits["stage"] = {"up": None if self.ui.opened else "nav", "down": below}
        x = 96
        for index, (label, small, action) in enumerate(actions):
            wide = s.measure(label, 30, SEMIBOLD)
            extra = 14 + s.measure(small, 23) if small else 0
            box, focused = (x, 640, wide + extra + 68, 72), self.focused("stage", index)
            on = s.color("focus") if focused else self.s.tint(0, 0, 0xFFFFFF, .17)
            ink = "ink" if focused else 0xFFFFFF
            s.round(box, 8, on)
            s.text((x + 34, 640, wide + 20, 72), label, 30, ink, SEMIBOLD, on=on)
            if small:
                s.text((x + 48 + wide, 642, extra + 10, 72), small, 23, "ink_muted" if focused else 0xD6D7DA, on=on)
            s.target(("stage", index), box, action, self.ui.opened["item"] if self.ui.opened else None)
            x += box[2] + 18

    def billboard(self, feature, headline, rested):
        """Picture and text of the focused title."""
        s, ui, t = self.s, self.ui, self.t
        entry, item = rested or (None, None)
        episode = bool(item) and item["kind"] == KIND_EPISODE and entry["kind"] == "wide"
        title = ui.subject(item) if item and not episode else feature
        live = bool(item) and item["kind"] == KIND_LIVE
        info = ui.info(title) if title and not live else None
        words = title_parts(title["name"])[0] if title else ""
        parts = []
        if episode:
            eyebrow, name, text = words, ui.item_name(item), item.get("description", "")
        elif live:
            eyebrow, name, text = t("LIVE-TV", "LIVE TV"), item["name"], ""
            programme = ui.programme(item)
            if programme and programme[0]:
                now = programme[0]
                parts = [now["title"]]
                if now.get("start_epoch") and now.get("end_epoch"):
                    parts.insert(0, "%s – %s" % (ui.clock(now["start_epoch"]), ui.clock(now["end_epoch"])))
                text = now["description"]
        elif title and (item or not headline.get("title")):
            if item and item["kind"] == KIND_EPISODE:
                eyebrow = "%s · %s" % (t("WEITERSCHAUEN", "CONTINUE WATCHING"), ui.item_name(item))
            elif headline.get("eyebrow") and not item:
                eyebrow = headline["eyebrow"]
            else:
                eyebrow = t("SERIE", "SERIES") if title["kind"] == KIND_SERIES else t("FILM", "MOVIE")
            name, text = words, (info or {}).get("description") or title.get("description", "")
            parts = facts(title, info, t) + ([] if item else headline.get("facts", []))
        else:
            eyebrow, name, text = headline.get("eyebrow", ""), headline["title"], headline.get("text", "")
        if live:
            s.round((1180, 150, 620, 349), 12, "panel")
            s.art((1270, 210, 440, 229), ui.picture(item, 440), 0, "contain", "panel")
        elif title:
            backdrop = (info or {}).get("backdrop")
            if backdrop:
                size = s.px(1360), s.px(765)
                s.backdrop = (ui.sized(backdrop, 1280), size, "backdrop", s.color("background")), (s.px(560), 0, .2)
                if ui.art.ready(s.backdrop[0]):
                    s.shade("stage", s.color("background"))
            elif info is not None:
                s.art((1464, 118, 306, 459), ui.picture(title, 780), 10, "cover", "background")
        y = 146
        if eyebrow:
            s.spaced(96, y, eyebrow.upper()[:52], 24, 1.44, weight=BOLD)
            y += 38
        y += s.text((96, y, 900, 80), name, 68, "text", BOLD, lines=2, leading=73.44, middle=False)
        if parts:
            y += 16
            x = 96
            for index, fact in enumerate(parts):
                if index:
                    s.text((x + 12, y, 20, 38), "·", 27, "muted", SEMIBOLD)
                    x += 31
                if fact.startswith("★ "):
                    s.icon((x, y + 7, 24, 24), "star", "text")
                    x += 31
                    fact = fact[2:]
                wide = s.measure(fact, 27, SEMIBOLD)
                if x + 40 > 980:
                    break
                s.text((x, y, min(wide + 14, 996 - x), 38), fact, 27, 0xDFE2E8, SEMIBOLD)
                x += wide
            y += 38
        if text:
            s.text((96, y + 16, 860, 41), text, 29, 0xD3D7DF, lines=3, leading=40.6, middle=False)

    def strip(self, entry, cursor, inset, y, current):
        """One row of cards."""
        s, ui = self.s, self.ui
        kind, (width, height, below) = entry["kind"], SIZES[entry["kind"]]
        step, zone = width_of(entry), "row/" + entry["id"]
        s.text((inset, y, 1920 - inset, 44), entry["title"], 30, 0xFFFFFF if current else "muted", SEMIBOLD)
        top = y + TITLE
        total, visible = count_of(entry), s.flows[zone].page
        for place in range(cursor[1], min(total, cursor[1] + visible + 1)):
            x = inset + step * (place - cursor[1])
            item = entry["items"][place] if place < len(entry["items"]) else None
            key, whole = (zone, place), place < cursor[1] + visible and current
            focused = self.focused(*key)
            box = (x, top, width, height)
            if kind == "chips":
                on = s.color("focus") if focused else s.tint(0, 0, 0xFFFFFF, .3 if item["number"] == entry["chosen"] else .13)
                s.round(box, 32, on)
                s.text(box, item["name"], 27, "ink" if focused else 0xFFFFFF, SEMIBOLD, "center", on)
                if whole:
                    s.target(key, box, lambda item=item: ui.choose_season(item["number"]))
                continue
            art = (x + 128, top, width - 128, height) if kind == "top" else box
            if focused:
                s.round((art[0] - 7, art[1] - 7, art[2] + 14, art[3] + 14), 13, "background", "focus", 4)
            if item is None:
                s.round(art, 8, "card")
                s.text(art, self.t("Alle anzeigen", "Show all"), 27, 0xE6E8EC, SEMIBOLD, "center", "card")
                if whole:
                    s.target(key, box, lambda: ui.open_categories(ui.page, entry["more"]))
                continue
            self.picture_card(entry, item, art, place)
            if kind == "top":
                s.icon((x - (16 if place < 9 else 18), top + 111, 144, 228), "rank-%d" % (place + 1))
            if below or entry.get("captions"):
                name = title_parts(item["name"])[0] if item["kind"] in (KIND_VOD, KIND_SERIES) else ui.item_name(item)
                s.text((x + 2, top + height + 10, width - 4, 30), name, 24, 0xE6E8EC, SEMIBOLD)
                if item["kind"] == KIND_LIVE:
                    lines = ui.programme(item)
                    s.text((x + 2, top + height + 40, width - 4, 28), lines[0]["title"] if lines and lines[0] else
                           self.t("Live-TV", "Live TV"), 22, "muted")
            if whole:
                s.target(key, box, lambda item=item: ui.open_card(item, entry), item)

    def picture_card(self, entry, item, art, place):
        s, ui = self.s, self.ui
        x, y, width, height = art
        subject = ui.subject(item)
        if item["kind"] == KIND_LIVE:
            s.round(art, 8, 0x22262F)
            s.text((x + 14, y, width - 28, height), item["name"], 24, 0xD3D7DF, SEMIBOLD, "center", 0x22262F, 2, 29)
            s.art((x + 44, y + 26, 240, 132), ui.picture(item, 240), 0, "contain", 0x22262F)
            return
        s.round(art, 8, 0x2B303B, end=0x16181E)
        s.text((x + 14, y, width - 28, height), title_parts(subject["name"])[0], 24, 0xD3D7DF, SEMIBOLD, "center", 0x20242C, 3, 29)
        picture = ui.picture(item, width) if entry["kind"] == "wide" and item["kind"] == KIND_EPISODE else ui.picture(subject, width)
        s.art(art, picture, 8, "cover", 0x20242C)
        share = ui.progress(item)
        if share:
            self.bar((x + 10, y + height - 16, width - 20, 6), share)

    # Search with a grid of keys

    def page_search(self):
        s, ui, t = self.s, self.ui, self.t
        s.first = "pad"
        s.exits["pad"] = {"up": "nav"}
        query = ui.query
        s.flows["pad"] = Pad()
        box = (96, 140, 480, 76)
        focused = self.focused("pad", "field")
        s.round(box, 8, "card", "focus" if focused else None, 3)
        s.text((118, 140, 436, 76), query or t("Filme, Serien, Sender", "Movies, series, channels"), 31,
               "text" if query else "muted", on="card")
        s.target(("pad", "field"), box, ui.search)
        for key, label, x, width in ((" ", t("Leerzeichen", "Space"), 96, 211), ("delete", "", 315, 105),
                                     ("clear", t("Leeren", "Clear"), 428, 148)):
            self.key(key, label, (x, 232, width, 60), 25)
        for index, char in enumerate(KEYS):
            line, column = divmod(index, 6)
            self.key(char, char, (96 + 81.4 * column, 300 + 82 * line, 73, 74), 32)
        rows = ui.cinema_search()
        if rows:
            self.stage(rows, None, {}, [], True)
            s.first = "pad"
            s.exits["pad"]["right"] = s.main
        else:
            s.text((700, 300, 1100, 60), t("Keine passenden Titel", "No matching titles"), 46, "text", BOLD)
            s.text((700, 372, 1100, 40), t("Versuche einen anderen Suchbegriff.", "Try a different search term."), 29, "muted")
        s.main = "pad"

    def key(self, key, label, box, size):
        s, focused = self.s, self.focused("pad", key)
        on = s.color("focus") if focused else 0x1A1D23
        s.round(box, 8, on)
        if key == "delete":
            s.icon((box[0] + 38, box[1] + 15, 30, 30), "delete", "ink" if focused else "text")
        else:
            s.text(box, label, size, "ink" if focused else 0xE6E8EC, REGULAR, "center", on)
        s.target(("pad", key), box, lambda: self.ui.type(key))
