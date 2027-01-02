# -*- coding: utf-8 -*-
"""Catalogue, focus and scroll helpers shared by the UI and tests. No Enigma imports."""
from __future__ import division, unicode_literals

import time
import unicodedata
from heapq import nlargest

from .compat import integer_types, to_text
from .models import KIND_EPISODE, KIND_LIVE, KIND_SERIES, KIND_VOD, item_key

AREAS = KIND_LIVE, KIND_VOD, KIND_SERIES
NEWEST = 600


class Section(object):
    """Live TV, films or series: grouped once, in the worker thread that loaded them."""

    def __init__(self, kind, items=(), categories=(), images=None, issues=()):
        self.kind = kind
        self.items = items
        self.categories = categories
        self.images = images
        self.issues = list(issues)
        self.names = None
        self.by_id = {}
        self.groups = {}
        self.places = {}
        groups = self.groups
        for item in items:
            self.by_id[item["id"]] = item
            category = item["category"]
            if category in groups:
                groups[category].append(item)
            else:
                groups[category] = [item]
        if kind == KIND_LIVE:
            self.places = {item["id"]: index for index, item in enumerate(items, 1)}
        self.newest = nlargest(NEWEST, (item for item in items if item.get("added")), key=lambda item: item["added"])


    def index(self):
        if self.names is None:
            self.names = [search_text(item["name"]) for item in self.items]
        return self.names

    def search(self, query, limit=None, hidden=(), ranked=False):
        """Titles that contain the query. Ranked puts hits at the start of a word first."""
        wanted = search_text(query).strip()
        first, later = [], []
        if not wanted:
            return first
        items = self.items
        for place, name in enumerate(self.index()):
            found = name.find(wanted)
            if found < 0 or items[place]["category"] in hidden:
                continue
            if not ranked or not found or not name[found - 1].isalnum():
                first.append(items[place])
                if limit and len(first) >= limit:
                    break
            elif len(later) < limit:
                later.append(items[place])
        return (first + later)[:limit]


FOLD = {ord("ı"): "i", ord("ß"): "ss", ord("ø"): "o", ord("æ"): "ae"}


def search_text(value):
    """Lower case without accents, so that plain letters find "Köln" and "Şehir"."""
    value = value.lower()
    try:
        value.encode("ascii")
        return value
    except UnicodeError:
        value = unicodedata.normalize("NFD", value)
        return "".join(char for char in value if not unicodedata.combining(char)).translate(FOLD)


class Catalogue(object):
    def __init__(self, sections=()):
        self.sections = {}
        self.loading = set()
        self.empty = {kind: Section(kind) for kind in AREAS}
        for section in sections:
            self.put(section)

    @classmethod
    def from_data(cls, data):
        """Wrap a plain catalogue dict, as a playlist delivers it."""
        issues = {kind: [text for text in data["issues"] if text.startswith(kind + ":")] for kind in AREAS}
        return cls(Section(kind, data[kind], data["categories"][kind], data["image_urls"].get(kind), issues[kind])
                   for kind in AREAS)

    def put(self, section):
        self.sections[section.kind] = section
        self.loading.discard(section.kind)

    def section(self, kind):
        return self.sections.get(kind) or self.empty[kind]

    def items(self, kind):
        return self.section(kind).items

    def categories(self, kind):
        return self.section(kind).categories

    def issues(self):
        return [text for section in self.sections.values() for text in section.issues]

    def number(self, item):
        """Channel number of the provider, else the place in the list."""
        return item.get("number") or self.section(KIND_LIVE).places.get(item["id"])

    def get(self, kind, item_id):
        return self.section(kind).by_id.get(to_text(item_id))

    def resolve(self, item):
        if item["kind"] == KIND_EPISODE:
            return item
        return self.get(item["kind"], item["id"]) or item

    def series_for(self, item):
        return self.get(KIND_SERIES, item.get("series_id"))

    def logo_for(self, item):
        logo = item.get("logo")
        kind = item["kind"]
        if not logo and kind == KIND_EPISODE:
            kind = KIND_SERIES
            logo = (self.series_for(item) or {}).get("logo")
        if isinstance(logo, integer_types):
            return self.section(kind).images.get(logo)
        return logo


def follow(offset, index, visible, total):
    """First visible row for a focused row.

    The focus walks to a quarter before the edge and stays there while the list
    moves underneath, like in every other Dado Player. At both ends it walks on.
    """
    margin = min((visible + 3) // 4, (visible - 1) // 2)
    offset = min(offset, index - margin)
    offset = max(offset, index + margin - visible + 1)
    return max(0, min(offset, total - visible))


def nearest(box, targets, dx, dy, in_zone=True):
    """The next box in one direction. Inside a zone left and right never change the row.

    Up and down always take the next row. Only within that row the column decides.
    """
    x, y, width, height = box
    found = []
    for key, (left, top, wide, tall) in targets:
        across, down = left + wide / 2.0 - x - width / 2.0, top + tall / 2.0 - y - height / 2.0
        along = across * dx + down * dy
        if along <= 2:
            continue
        rows = min(y + height, top + tall) - max(y, top)
        same_row = rows >= min(height, tall) / 2.0
        if (dx and in_zone and not same_row) or (dy and same_row):
            continue
        overlap = rows if dx else min(x + width, left + wide) - max(x, left)
        aside = abs(down if dx else across)
        # A field above two columns belongs to both of them.
        if dy and overlap >= min(width, wide) - 1:
            aside = min(aside, 1)
        near, far = (top, top + tall) if dy > 0 else (-top - tall, -top)
        found.append((along + aside * (1 if overlap > 0 else 3), near, far, key))
    if dy and found:
        end = min(found, key=lambda entry: entry[1])[2]
        found = [entry for entry in found if entry[1] < end - 2]
    return min(found, key=lambda entry: entry[0])[3] if found else None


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
    if current is None and following is None and rows and all(row.get("end_epoch") is None for row in rows):
        current = rows[0]  # Without times the order is all there is.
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


END_MARGIN = 60  # Seconds before the end of a title that count as watched.


def resume_episode(episodes, history):
    """The episode that is due with its position: the last one seen, or the one after it."""
    if not episodes:
        return None, 0
    places = {item_key(item): place for place, item in enumerate(episodes)}
    for row in history:
        place = places.get(item_key(row["item"]))
        if place is not None:
            if 0 < row["duration"] - END_MARGIN <= row["position"]:
                return episodes[(place + 1) % len(episodes)], 0
            return episodes[place], row["position"]
    return episodes[0], 0
