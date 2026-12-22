# -*- coding: utf-8 -*-
"""Xtream Codes and M3U client for Dado Player on Enigma2 (no Enigma imports).

Supports Python 2.7 (DreamOS) and Python 3.x (OpenATV/OpenPLi).
Credentials and full URLs are never logged or leaked into error messages.
"""
from __future__ import unicode_literals

import json
import re

from .artwork import ImageUrls
from .catalog_ui import epg_timestamp
from .compat import (
    HTTPError,
    Request,
    URLError,
    decode_b64_text,
    parse_qs,
    safe_error_text,
    safe_quote,
    stable_hash,
    to_text,
    urlencode,
    urlopen,
    urlparse,
)
from .models import (
    KIND_EPISODE,
    KIND_LIVE,
    KIND_SERIES,
    KIND_VOD,
    PROFILE_M3U,
    PROFILE_XTREAM,
    ProviderError,
    empty_catalog,
    make_category,
    make_item,
    make_profile,
)

VIDEO_EXT_RE = re.compile(r"\.(mp4|mkv|avi|mov|m4v|webm|wmv|flv|mpg|mpeg)$", re.IGNORECASE)
SERIES_EP_RE = re.compile(r"\bS(\d{1,2})\s*E(\d{1,3})\b", re.IGNORECASE)
ATTR_RE_CACHE = {}
MAX_FALLBACK_CATEGORIES = 40
DEFAULT_PAGE_SIZE = 200
USER_AGENT = "DadoPlayer-Enigma2/0.1"


def normalize_http_url(value):
    text = to_text(value).strip()
    if not text:
        raise ProviderError(u"Adresse fehlt.")
    parsed = urlparse(text)
    if parsed.scheme.lower() not in (u"http", u"https") or not parsed.netloc:
        raise ProviderError(u"Nur HTTP- oder HTTPS-Adressen sind möglich.")
    return text


def normalize_host_url(value):
    text = to_text(value).strip()
    if not text:
        raise ProviderError(u"Server-Adresse fehlt.")
    if u"://" not in text:
        text = u"http://" + text
    return normalize_http_url(text).rstrip(u"/")


def normalize_extension(value, fallback=u"mp4"):
    clean = to_text(value).strip().lstrip(u".").lower()
    if re.match(r"^[a-z0-9]{1,8}$", clean):
        return clean
    return fallback


def parse_xtream_from_m3u_url(raw_url):
    """Detect .../get.php?username=...&password=... regardless of parameter order."""
    try:
        url = normalize_http_url(raw_url)
        parsed = urlparse(url)
        if not parsed.path.lower().endswith(u"/get.php"):
            return None
        query = parse_qs(parsed.query)
        username = (query.get("username") or query.get(u"username") or [u""])[0].strip()
        password = (query.get("password") or query.get(u"password") or [u""])[0].strip()
        if not username or not password:
            return None
        subpath = parsed.path[:-len(u"/get.php")].rstrip(u"/")
        host = u"%s://%s%s" % (parsed.scheme.lower(), parsed.netloc, subpath)
        return host, username, password
    except Exception:
        return None


def parse_access_file(raw):
    """Read dado.txt: one playlist link, or server, user name and password per line."""
    text = to_text(raw).lstrip(u"\ufeff")
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if len(lines) == 1:
        return {"name": u"", "kind": PROFILE_M3U, "m3u_url": normalize_http_url(lines[0])}
    if len(lines) == 3:
        host = normalize_host_url(lines[0])
        return {"name": u"", "kind": PROFILE_XTREAM, "host": host, "username": lines[1], "password": lines[2]}
    raise ProviderError(
        u"dado.txt muss den M3U-Link in einer Zeile enthalten oder Server, Benutzername und Passwort in drei Zeilen."
    )


def _get_attr(meta, key):
    regex = ATTR_RE_CACHE.get(key)
    if regex is None:
        regex = re.compile(r'%s="([^"]*)"' % re.escape(key))
        ATTR_RE_CACHE[key] = regex
    match = regex.search(meta)
    return match.group(1) if match else u""


def _parse_series_title(name):
    match = SERIES_EP_RE.search(name)
    if not match:
        return None
    season = int(match.group(1)) or 1
    episode = int(match.group(2)) or 1
    base = name[:match.start()].rstrip(u" -–—.:|_([")
    return (base or name.strip()), season, episode


def parse_m3u_with_episodes(raw_text):
    """Parse an M3U playlist into live channels, movies and series/episodes."""
    text = to_text(raw_text)
    if not text.lstrip().startswith(u"#EXTM3U"):
        raise ProviderError(u"Keine gültige M3U-Wiedergabeliste.")
    catalog = empty_catalog()
    live_cats = {}
    vod_cats = {}
    series_cats = {}
    series_map = {}
    episodes = {}
    meta = u""
    ordinal = 0

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith(u"#EXTINF:"):
            meta = line
            continue
        if line.startswith(u"#"):
            continue
        try:
            url = normalize_http_url(line)
            pathname = urlparse(url).path
        except ProviderError:
            meta = u""
            continue
        ordinal += 1
        comma = meta.rfind(u",")
        name = meta[comma + 1:].strip() if comma >= 0 else u""
        if not name:
            name = u"Sender %d" % ordinal
        group_raw = _get_attr(meta, u"group-title")
        logo = _get_attr(meta, u"tvg-logo")
        epg_id = _get_attr(meta, u"tvg-id")
        meta = u""

        lower_path = pathname.lower()
        parsed_ep = _parse_series_title(name)
        is_series = (u"/series/" in lower_path) or (parsed_ep is not None)
        is_movie = (u"/movie/" in lower_path) or bool(VIDEO_EXT_RE.search(lower_path))

        if is_series:
            group = group_raw or u"Alle Serien"
            series_cats[group] = make_category(group, group)
            series_name = parsed_ep[0] if parsed_ep else name
            sid = u"m3u-s-" + stable_hash(u"%s\x00%s" % (group, series_name.lower()))
            if sid not in series_map:
                s_item = make_item(sid, KIND_SERIES, series_name, category=group, logo=logo)
                series_map[sid] = s_item
                catalog["series"].append(s_item)
                episodes[sid] = []
            season = parsed_ep[1] if parsed_ep else 1
            ep_num = parsed_ep[2] if parsed_ep else (len(episodes[sid]) + 1)
            ep_id = u"m3u-e-" + stable_hash(url)
            ep_name = u"Staffel %d · Folge %d" % (season, ep_num)
            episodes[sid].append(make_item(
                ep_id,
                KIND_EPISODE,
                ep_name,
                category=group,
                url=url,
                logo=logo,
                season=season,
                episode=ep_num,
                series_id=sid,
            ))
        elif is_movie:
            group = group_raw or u"Alle Filme"
            vod_cats[group] = make_category(group, group)
            catalog["vod"].append(make_item(
                u"m3u-" + stable_hash(url),
                KIND_VOD,
                name,
                category=group,
                url=url,
                logo=logo,
            ))
        else:
            group = group_raw or u"Alle Sender"
            live_cats[group] = make_category(group, group)
            catalog["live"].append(make_item(
                u"m3u-" + stable_hash(url),
                KIND_LIVE,
                name,
                category=group,
                url=url,
                logo=logo,
                epg_id=epg_id,
            ))

    for ep_list in episodes.values():
        ep_list.sort(key=lambda e: (e.get("season", 1), e.get("episode", 1)))

    catalog["categories"]["live"] = list(live_cats.values())
    catalog["categories"]["vod"] = list(vod_cats.values())
    catalog["categories"]["series"] = list(series_cats.values())
    return catalog, episodes


def check_list_response(data):
    if isinstance(data, list):
        return None
    if data is False:
        return u"Anbieter hat mit false geantwortet."
    if isinstance(data, dict):
        if data.get("error"):
            return safe_error_text(data.get("error"))
        if "user_info" in data:
            return u"Anbieter lieferte Kontodaten statt einer Liste."
        if data.get("message"):
            return safe_error_text(data.get("message"))
    return u"Ungültige Antwort statt einer Liste."


def paginate_items(items, page_index=0, page_size=DEFAULT_PAGE_SIZE):
    """Return a bounded slice for low-RAM Enigma2 receivers (e.g. 15,000 movies)."""
    total = len(items)
    if total == 0:
        return [], 0, 1
    size = max(1, int(page_size))
    pages = (total + size - 1) // size
    index = max(0, min(int(page_index), pages - 1))
    start = index * size
    return items[start:start + size], index, pages


def filter_items(items, category_id=u"all", query=u""):
    needle = to_text(query).strip().lower()
    use_cat = category_id and category_id != u"all"
    if not use_cat and not needle:
        return items
    result = []
    for row in items:
        if use_cat and row.get("category") != category_id:
            continue
        if needle and needle not in row.get("name", u"").lower():
            continue
        result.append(row)
    return result


class IptvClient(object):
    """Synchronous HTTP client meant to be called from AsyncJobs worker threads."""

    def __init__(self, profile, timeout_seconds=15, live_format=u"ts"):
        self.profile = dict(profile)
        self.timeout_seconds = max(3, int(timeout_seconds))
        self.live_format = normalize_extension(live_format, u"ts")
        self.upgraded_profile = None
        self._m3u_episodes = {}

    def _fetch_raw(self, url):
        safe_url = normalize_http_url(url)
        req = Request(safe_url, headers={"User-Agent": USER_AGENT})
        try:
            resp = urlopen(req, timeout=self.timeout_seconds)
            try:
                data = resp.read()
            finally:
                try:
                    resp.close()
                except Exception:
                    pass
            return data
        except HTTPError as exc:
            raise ProviderError(u"HTTP-Fehler %s vom Anbieter." % exc.code)
        except URLError as exc:
            raise ProviderError(u"Anbieter nicht erreichbar: %s" % safe_error_text(exc.reason))
        except Exception as exc:
            raise ProviderError(u"Verbindungsfehler: %s" % safe_error_text(exc))

    def _fetch_json(self, url):
        raw = self._fetch_raw(url)
        try:
            return json.loads(raw.decode("utf-8", "replace"))
        except Exception:
            raise ProviderError(u"Ungültige JSON-Antwort vom Anbieter.")

    def _fetch_text(self, url):
        return self._fetch_raw(url).decode("utf-8", "replace")

    def endpoint(self, action=u"", category_id=u""):
        host = normalize_host_url(self.profile.get("host", u""))
        params = [
            ("username", to_text(self.profile.get("username", u"")).encode("utf-8")),
            ("password", to_text(self.profile.get("password", u"")).encode("utf-8")),
        ]
        if action:
            params.append(("action", to_text(action).encode("utf-8")))
        if category_id:
            params.append(("category_id", to_text(category_id).encode("utf-8")))
        return u"%s/player_api.php?%s" % (host, urlencode(params))

    def stream_url(self, kind, item_id, ext):
        host = normalize_host_url(self.profile.get("host", u""))
        user = safe_quote(self.profile.get("username", u""))
        pw = safe_quote(self.profile.get("password", u""))
        sid = safe_quote(item_id)
        return u"%s/%s/%s/%s/%s.%s" % (host, kind, user, pw, sid, normalize_extension(ext))

    def _map_xtream_rows(self, kind, rows, images=None):
        """Convert Xtream API JSON into compact item dicts without keeping unused fields."""
        items = []
        append = items.append
        for row in rows:
            if not isinstance(row, dict):
                continue
            raw_id = row.get("series_id") if kind == KIND_SERIES else row.get("stream_id")
            if raw_id is None or to_text(raw_id) == u"0":
                continue
            row_type = to_text(row.get("stream_type", u"")).lower()
            if kind == KIND_VOD and row_type in (u"series", u"live"):
                continue
            if kind == KIND_SERIES and row_type in (u"movie", u"vod", u"live"):
                continue
            item_id = to_text(raw_id)
            if kind == KIND_SERIES:
                url = u""
                ext = u""
            elif kind == KIND_LIVE:
                ext = self.live_format
                url = self.stream_url(u"live", item_id, ext)
            else:
                ext = normalize_extension(row.get("container_extension"), u"mp4")
                url = self.stream_url(u"movie", item_id, ext)
            # Keep memory small for 15,000+ movies: omit empty description/logo fields.
            entry = {
                "id": item_id,
                "kind": kind,
                "name": to_text(row.get("name") or u"Ohne Titel"),
                "category": to_text(row.get("category_id") if row.get("category_id") is not None else u""),
                "url": url,
            }
            if kind == KIND_SERIES and row.get("plot"):
                entry["description"] = to_text(row.get("plot"))
            logo = row.get("stream_icon")
            if kind == KIND_SERIES:
                logo = row.get("cover") or logo
            if logo:
                address = images.add(logo) if images is not None else to_text(logo).strip()
                if address:
                    entry["logo"] = address
            append(entry)
        return items

    def _load_xtream(self):
        auth = self._fetch_json(self.endpoint())
        if not isinstance(auth, dict):
            raise ProviderError(u"Anmeldung fehlgeschlagen: ungültige Antwort.")
        user_info = auth.get("user_info")
        if not isinstance(user_info, dict) or to_text(user_info.get("auth")) != u"1":
            raise ProviderError(u"Anmeldung abgelehnt. Zugangsdaten prüfen.")

        catalog = empty_catalog()
        images = catalog["image_urls"] = ImageUrls()
        for kind, cat_action, list_action in (
            (KIND_LIVE, u"get_live_categories", u"get_live_streams"),
            (KIND_VOD, u"get_vod_categories", u"get_vod_streams"),
            (KIND_SERIES, u"get_series_categories", u"get_series"),
        ):
            cat_error = None
            list_error = None
            try:
                raw_cats = self._fetch_json(self.endpoint(cat_action))
                bad = check_list_response(raw_cats)
                if bad:
                    raise ProviderError(bad)
                catalog["categories"][kind] = [
                    make_category(c.get("category_id"), c.get("category_name"))
                    for c in raw_cats if isinstance(c, dict)
                ]
            except ProviderError as exc:
                cat_error = exc.message

            try:
                raw_items = self._fetch_json(self.endpoint(list_action))
                bad = check_list_response(raw_items)
                if bad:
                    raise ProviderError(bad)
                catalog[kind] = self._map_xtream_rows(kind, raw_items, images)
            except ProviderError as exc:
                list_error = exc.message

            if kind in (KIND_VOD, KIND_SERIES) and not list_error:
                if not catalog[kind] and catalog["categories"][kind]:
                    # Retry bulk endpoint once, then fall back per category (bounded).
                    try:
                        retry_rows = self._fetch_json(self.endpoint(list_action))
                        if isinstance(retry_rows, list):
                            catalog[kind] = self._map_xtream_rows(kind, retry_rows, images)
                    except ProviderError:
                        pass
                    if not catalog[kind]:
                        seen = set()
                        collected = []
                        for cat in catalog["categories"][kind][:MAX_FALLBACK_CATEGORIES]:
                            try:
                                cat_rows = self._fetch_json(self.endpoint(list_action, cat["id"]))
                                if not isinstance(cat_rows, list):
                                    continue
                                for item in self._map_xtream_rows(kind, cat_rows):
                                    if item["id"] not in seen:
                                        seen.add(item["id"])
                                        if item.get("logo"):
                                            item["logo"] = images.add(item["logo"])
                                        collected.append(item)
                            except ProviderError:
                                continue
                        catalog[kind] = collected

            if cat_error:
                catalog["issues"].append(u"%s: %s" % (kind, cat_error))
            if list_error:
                catalog["issues"].append(u"%s: %s" % (kind, list_error))
        return catalog

    def load_catalog(self):
        self.upgraded_profile = None
        if self.profile.get("kind") == PROFILE_M3U:
            m3u_url = self.profile.get("m3u_url", u"")
            derived = parse_xtream_from_m3u_url(m3u_url)
            if derived:
                original = dict(self.profile)
                candidate = make_profile(
                    original.get("id", u"m3u"),
                    original.get("name", u"Profil"),
                    PROFILE_XTREAM,
                    host=derived[0],
                    username=derived[1],
                    password=derived[2],
                )
                try:
                    self.profile = candidate
                    catalog = self._load_xtream()
                    self.upgraded_profile = candidate
                    return catalog
                except ProviderError:
                    self.profile = original
            raw = self._fetch_text(m3u_url)
            catalog, episodes = parse_m3u_with_episodes(raw)
            self._m3u_episodes = episodes
            return catalog
        return self._load_xtream()

    def load_short_epg(self, item, limit=4):
        if self.profile.get("kind") == PROFILE_M3U:
            return []
        url = self.endpoint(u"get_short_epg") + u"&stream_id=%s&limit=%d" % (
            safe_quote(item.get("id", u"")), int(limit)
        )
        data = self._fetch_json(url)
        if not isinstance(data, dict):
            return []
        listings = data.get("epg_listings")
        if not isinstance(listings, list):
            return []
        out = []
        for entry in listings:
            if not isinstance(entry, dict):
                continue
            out.append({
                "title": decode_b64_text(entry.get("title")),
                "description": decode_b64_text(entry.get("description")),
                "start": to_text(entry.get("start", u"")),
                "end": to_text(entry.get("end", u"")),
                "start_epoch": epg_timestamp(entry, "start"),
                "end_epoch": epg_timestamp(entry, "end"),
            })
        return out

    def load_vod_detail(self, item):
        if self.profile.get("kind") == PROFILE_M3U:
            return {}
        data = self._fetch_json(self.endpoint("get_vod_info") + "&vod_id=" + safe_quote(item["id"]))
        info = data.get("info") if isinstance(data, dict) else None
        if not isinstance(info, dict):
            return {}
        return {"description": to_text(info.get("plot") or info.get("description")),
                "logo": to_text(info.get("movie_image") or info.get("cover_big"))}

    def load_episodes(self, series_item, details=None):
        sid = to_text(series_item.get("id", u""))
        if self.profile.get("kind") == PROFILE_M3U:
            return list(self._m3u_episodes.get(sid, []))
        url = self.endpoint(u"get_series_info") + u"&series_id=%s" % safe_quote(sid)
        data = self._fetch_json(url)
        if not isinstance(data, dict):
            raise ProviderError(u"Serieninfos konnten nicht geladen werden.")
        if details is not None and isinstance(data.get("info"), dict):
            info = data["info"]
            details.update(description=to_text(info.get("plot") or info.get("description")),
                           logo=to_text(info.get("cover") or info.get("cover_big")))
        ep_map = data.get("episodes")
        if isinstance(ep_map, list):
            # Some panels send a list of seasons instead of a map.
            ep_map = dict((str(n + 1), rows) for n, rows in enumerate(ep_map))
        if not isinstance(ep_map, dict):
            return []
        result = []
        for season_key in sorted(ep_map.keys(), key=lambda k: int(k) if to_text(k).isdigit() else 999):
            rows = ep_map.get(season_key)
            if not isinstance(rows, list):
                continue
            for entry in rows:
                if not isinstance(entry, dict):
                    continue
                ep_id = to_text(entry.get("id", u""))
                if not ep_id:
                    continue
                try:
                    season = int(entry.get("season") or season_key or 1)
                except Exception:
                    season = 1
                try:
                    ep_num = int(entry.get("episode_num") or 1)
                except Exception:
                    ep_num = 1
                ext = normalize_extension(entry.get("container_extension"), u"mp4")
                ep_title = to_text(entry.get("title") or (u"Staffel %d · Folge %d" % (season, ep_num)))
                info = entry.get("info") if isinstance(entry.get("info"), dict) else {}
                result.append(make_item(
                    ep_id,
                    KIND_EPISODE,
                    ep_title,
                    category=series_item.get("category", u""),
                    url=self.stream_url(u"series", ep_id, ext),
                    logo=info.get("movie_image") or series_item.get("logo", ""),
                    description=info.get("plot", ""),
                    season=season,
                    episode=ep_num,
                    series_id=sid,
                    ext=ext,
                ))
        result.sort(key=lambda e: (e.get("season", 1), e.get("episode", 1)))
        return result
