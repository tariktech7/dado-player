# -*- coding: utf-8 -*-
"""Plain data structures for Dado Player on Enigma2 (no Enigma imports)."""
from __future__ import unicode_literals

from .compat import to_text

KIND_LIVE = u"live"
KIND_VOD = u"vod"
KIND_SERIES = u"series"
KIND_EPISODE = u"episode"

PROFILE_XTREAM = u"Xtream"
PROFILE_M3U = u"M3u"

PLAYER_AUTO = 0  # The first one that can play the title.
PLAYER_GSTREAMER = 4097
PLAYER_GSTPLAYER = 5001
PLAYER_EXTEPLAYER3 = 5002


class ProviderError(Exception):
    """Honest, credential-free error suitable for direct UI display."""

    def __init__(self, message):
        Exception.__init__(self, to_text(message))
        self.message = to_text(message)


def item_key(item):
    return u"%s:%s" % (to_text(item.get("kind")), to_text(item.get("id")))


def custom_profile_name(profile):
    name = to_text(profile.get("name")).strip()
    if name.lower() in (
        u"", u"profil", u"profile", u"m3u", u"m3u-liste", u"mein profil",
        u"my profile", u"mon profil", u"il mio profilo", u"profilim",
    ):
        return u""
    # Older builds derived names from the address, sometimes before adding the
    # protocol. Never put a server address or a playlist link into a greeting.
    address = to_text(profile.get("host")).strip().rstrip(u"/")
    if u"://" in name or (address and name.rstrip(u"/").lower() == address.split(u"://")[-1].lower()):
        return u""
    return name


def make_profile(
    profile_id,
    name,
    kind,
    host=u"",
    username=u"",
    password=u"",
    m3u_url=u"",
    epg_url=u"",
):
    return {
        "id": to_text(profile_id),
        "name": to_text(name).strip(),
        "kind": PROFILE_M3U if to_text(kind).lower() == u"m3u" else PROFILE_XTREAM,
        "host": to_text(host).strip().rstrip(u"/"),
        "username": to_text(username),
        "password": to_text(password),
        "m3u_url": to_text(m3u_url).strip(),
        "epg_url": to_text(epg_url).strip(),
    }


def make_category(cat_id, name):
    return {
        "id": to_text(cat_id),
        "name": to_text(name) or u"Ohne Kategorie",
    }


def make_item(
    item_id,
    kind,
    name,
    category=u"",
    url=u"",
    logo=u"",
    epg_id=u"",
    description=u"",
    season=None,
    episode=None,
    series_id=u"",
    ext=u"",
):
    entry = {
        "id": to_text(item_id),
        "kind": to_text(kind),
        "name": to_text(name) or u"Ohne Titel",
        "category": to_text(category),
        "url": to_text(url),
    }
    if logo:
        entry["logo"] = to_text(logo)
    if epg_id:
        entry["epg_id"] = to_text(epg_id)
    if description:
        entry["description"] = to_text(description)
    if season is not None:
        entry["season"] = int(season)
    if episode is not None:
        entry["episode"] = int(episode)
    if series_id:
        entry["series_id"] = to_text(series_id)
    if ext:
        entry["ext"] = to_text(ext)
    return entry


def episode_name(season, episode):
    return u"Staffel %d · Folge %d" % (season, episode)


def empty_catalog():
    return {
        "live": [],
        "vod": [],
        "series": [],
        "categories": {
            "live": [],
            "vod": [],
            "series": [],
        },
        "image_urls": {},
        "issues": [],
    }
