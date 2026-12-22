# -*- coding: utf-8 -*-
"""Small navigation and catalogue helpers shared by the UI and tests."""
from __future__ import unicode_literals

import time
from collections import OrderedDict

from .compat import integer_types, to_text
from .models import KIND_EPISODE, KIND_LIVE, KIND_SERIES, KIND_VOD, item_key

AREAS = KIND_LIVE, KIND_VOD, KIND_SERIES
START_VIEWS = ("home", "live", "vod", "series", "history", "favorites")


class Catalogue(object):
    def __init__(self, data):
        self.data = data
        self.index = {}
        self.categories = {}
        self.category_counts = {}
        self.channel_numbers = {item["id"]: index for index, item in enumerate(data[KIND_LIVE], 1)}
        self.episode_art = OrderedDict()
        for kind in AREAS:
            grouped = {}
            for item in data[kind]:
                self.index[item_key(item)] = item
                grouped.setdefault(item["category"], []).append(item)
            self.categories[kind] = grouped
            self.category_counts[kind] = {key: len(rows) for key, rows in grouped.items()}

    def resolve(self, item):
        return self.index.get(item_key(item), item)

    def series_for(self, item):
        return self.index.get("series:" + to_text(item.get("series_id")))

    def logo_for(self, item):
        logo = item.get("logo")
        if not logo and item["kind"] == KIND_EPISODE:
            logo = self.episode_art.get(item.get("series_id"), {}).get(item["id"])
            if not logo:
                logo = (self.series_for(item) or {}).get("logo")
        if isinstance(logo, integer_types):
            return self.data["image_urls"].get(logo)
        return logo

    def remember_episode_art(self, series_id, episodes):
        self.episode_art.pop(series_id, None)
        self.episode_art[series_id] = {row["id"]: row["logo"] for row in episodes if row.get("logo")}
        while len(self.episode_art) > 16:
            self.episode_art.popitem(last=False)

    def select(self, kinds, category, hidden, query, source=None):
        if source is None and len(kinds) == 1 and not query:
            kind = kinds[0]
            if category != "all":
                return self.categories[kind].get(category, [])
            if not hidden.get(kind):
                return self.data[kind]
        if source is None:
            source = (item for kind in kinds for item in self.data.get(kind, ()))
        query = query.strip().lower()
        return [item for item in source if item["kind"] in kinds
                and item.get("category") not in hidden.get(item["kind"], ())
                and (category == "all" or item.get("category") == category)
                and (not query or query in item["name"].lower())]


def adjacent(targets, current, dx, dy):
    """Prefer a target in the same row/column before a diagonal jump."""
    boxes = dict(targets)
    if current not in boxes:
        return targets[0][0] if targets else None
    x, y, w, h = boxes[current]
    best = None
    for key, (xx, yy, ww, hh) in targets:
        along = (xx + ww/2 - x - w/2)*dx + (yy + hh/2 - y - h/2)*dy
        if along <= 0:
            continue
        cross = abs((xx + ww/2 - x - w/2)*dy + (yy + hh/2 - y - h/2)*dx)
        overlap = (yy < y+h and y < yy+hh) if dx else (xx < x+w and x < xx+ww)
        score = (not overlap, along + 2.5*cross)
        if best is None or score < best[0]:
            best = score, key
    return best[1] if best else current


def page(items, number, size):
    last = max(0, (len(items)-1)//size)
    number = max(0, min(last, number))
    return items[number*size:(number+1)*size], number, last+1


def epg_summary(rows, now=None):
    now = time.time() if now is None else now
    current, following, fraction = None, None, None
    for row in rows:
        start, end = row.get("start_epoch"), row.get("end_epoch")
        if start is None or end is None:
            continue
        if start <= now < end:
            current = row
            fraction = (now - start) / max(1.0, end - start)
        elif start > now and (following is None or start < following["start_epoch"]):
            following = row
    if current is None and following is None and rows:
        current = rows[0]
        following = rows[1] if len(rows) > 1 else None
    return current, following, fraction


def epg_timestamp(entry, key):
    try:
        value = int(entry.get(key + "_timestamp") or entry.get("stop_timestamp" if key == "end" else "start_timestamp"))
        return value if 0 < value < 4102444800 else None
    except (ValueError, TypeError):
        pass
    try:
        value = int(time.mktime(time.strptime(to_text(entry.get(key)), "%Y-%m-%d %H:%M:%S")))
        return value if 0 < value < 4102444800 else None
    except (ValueError, TypeError, OverflowError):
        return None


def seasons(episodes):
    result = {}
    for item in episodes:
        result.setdefault(item.get("season", 1), []).append(item)
    return result
