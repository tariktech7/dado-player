# -*- coding: utf-8 -*-
"""Xtream Codes and M3U client for Dado Player on Enigma2 (no Enigma imports).

Supports Python 2.7 (DreamOS) and Python 3.x (OpenATV/OpenPLi).
Credentials and full URLs are never logged or leaked into error messages.
"""
from __future__ import division, unicode_literals

import codecs
import json
import re
import threading
import zlib

from .artwork import ImageUrls
from .catalog_ui import Section, epg_timestamp
from .compat import (
    HTTPError,
    Request,
    URLError,
    decode_b64_text,
    parse_qs,
    safe_error_text,
    safe_quote,
    stable_hash,
    text_type,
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
    episode_name,
    make_category,
    make_item,
    make_profile,
)

VIDEO_EXT_RE = re.compile(r"\.(mp4|mkv|avi|mov|m4v|webm|wmv|flv|mpg|mpeg)$", re.IGNORECASE)
SERIES_EP_RE = re.compile(r"\bS(\d{1,2})\s*E(\d{1,3})\b", re.IGNORECASE)
ATTR_RE_CACHE = {}
MAX_FALLBACK_CATEGORIES = 40
USER_AGENT = "DadoPlayer-Enigma2/0.5"
CHUNK = 65536
MAX_ROW = 1024 * 1024
LIVE_FIRST_SECONDS = 15
SECTIONS = {
    KIND_LIVE: (u"get_live_categories", u"get_live_streams", "stream_id", ()),
    KIND_VOD: (u"get_vod_categories", u"get_vod_streams", "stream_id", (u"series", u"live")),
    KIND_SERIES: (u"get_series_categories", u"get_series", "series_id", (u"movie", u"vod", u"live")),
}
TMDB_RE = re.compile(r"(//image\.tmdb\.org/t/p/)[^/]+/", re.IGNORECASE)
YEAR_RE = re.compile(r"\b(?:19|20)\d\d\b")
GENRE_RE = re.compile(r"\s*[,/|]\s*")
SEPARATORS = re.compile(r"[\s,]*")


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
        lower_path = line.lower()
        if not lower_path.startswith((u"http://", u"https://")):
            meta = u""
            continue
        url = line
        lower_path = lower_path.partition(u"?")[0].partition(u"#")[0]
        ordinal += 1
        comma = meta.rfind(u",")
        name = meta[comma + 1:].strip() if comma >= 0 else u""
        if not name:
            name = u"Sender %d" % ordinal
        group_raw = _get_attr(meta, u"group-title")
        logo = _get_attr(meta, u"tvg-logo")
        epg_id = _get_attr(meta, u"tvg-id")
        meta = u""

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
            episodes[sid].append(make_item(
                ep_id,
                KIND_EPISODE,
                episode_name(season, ep_num),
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


def sized_art(url, width):
    """TMDB serves the same picture in fixed widths. A box should not decode 4K posters."""
    return TMDB_RE.sub(r"\g<1>w%d/" % width, url)


def title_info(raw):
    """Panels name the same fact differently and mix texts, numbers and lists."""
    info = raw if isinstance(raw, dict) else {}
    result = {}
    year = YEAR_RE.search(to_text(info.get("releasedate") or info.get("releaseDate") or
                                  info.get("release_date") or info.get("year")))
    genres = [part for part in GENRE_RE.split(to_text(info.get("genre"))) if part]
    backdrops = info.get("backdrop_path")
    backdrops = backdrops if isinstance(backdrops, list) else [backdrops]
    minutes = _amount(info.get("duration_secs")) / 60
    if not minutes:
        parts = to_text(info.get("duration")).split(u":")
        minutes = (_amount(parts[0]) * 60 + _amount(parts[1]) if len(parts) > 1 else 0) or _amount(
            info.get("episode_run_time"))
    backdrop = next((to_text(url) for url in backdrops if to_text(url).startswith((u"http://", u"https://"))), u"")
    for key, value in (
        ("year", year.group(0) if year else u""),
        ("genre", u", ".join(genres[:2])),
        ("minutes", int(round(minutes))),
        ("rating", _amount(info.get("rating"))),
        ("description", to_text(info.get("plot") or info.get("description")).strip()),
        ("backdrop", sized_art(backdrop, 1280)),
        ("logo", to_text(info.get("movie_image") or info.get("cover") or info.get("cover_big"))),
    ):
        if value:
            result[key] = value
    return result


def _amount(value):
    try:
        return max(0, float(value))
    except (TypeError, ValueError):
        return 0


class IptvClient(object):
    """Synchronous HTTP client meant to be called from AsyncJobs worker threads."""

    def __init__(self, profile, timeout_seconds=15, live_format=u"ts"):
        self.profile = dict(profile)
        self.timeout_seconds = max(3, int(timeout_seconds))
        self.live_format = normalize_extension(live_format, u"ts")
        self.upgraded_profile = None
        self.cancelled = False
        self.signed_in = threading.Event()
        self.live_done = threading.Event()
        self._m3u_episodes = {}
        self._stream_base = None

    def cancel(self):
        """Give up all transfers. Waiting sections wake up and end."""
        self.cancelled = True
        self.signed_in.set()
        self.live_done.set()

    def _chunks(self, url):
        """Yield the unpacked answer piece by piece. Panels pack lists to about a tenth."""
        request = Request(normalize_http_url(url), headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"})
        try:
            response = urlopen(request, timeout=self.timeout_seconds)
            try:
                data = response.read(CHUNK)
                yield b""  # The answer has started: callers may wait before they read on.
                unpack = zlib.decompressobj(16 + zlib.MAX_WBITS).decompress if data[:2] == b"\x1f\x8b" else None
                while data:
                    if self.cancelled:
                        raise ProviderError(u"Abgebrochen.")
                    yield unpack(data) if unpack else data
                    data = response.read(CHUNK)
            finally:
                response.close()
        except ProviderError:
            raise
        except HTTPError as exc:
            raise ProviderError(u"HTTP-Fehler %s vom Anbieter." % exc.code)
        except URLError as exc:
            raise ProviderError(u"Anbieter nicht erreichbar: %s" % safe_error_text(exc.reason))
        except Exception as exc:
            raise ProviderError(u"Verbindungsfehler: %s" % safe_error_text(exc))

    def _fetch_text(self, url):
        return b"".join(self._chunks(url)).decode("utf-8", "replace")

    def _fetch_json(self, url):
        try:
            return json.loads(self._fetch_text(url))
        except ValueError:
            raise ProviderError(u"Ungültige JSON-Antwort vom Anbieter.")

    def _rows(self, url, started=None):
        """Read a JSON list entry by entry, so a weak box never holds it whole."""
        decode = codecs.getincrementaldecoder("utf-8")("replace").decode
        scan = json.JSONDecoder().raw_decode
        skip = SEPARATORS.match
        buffer, position, opened = u"", 0, False
        for chunk in self._chunks(url):
            if not chunk:
                if started:
                    started()
                continue
            buffer = buffer[position:] + decode(chunk)
            position = 0
            if opened is False:
                buffer = buffer.lstrip(u"\ufeff \t\r\n")
                if not buffer:
                    continue
                opened = buffer[0] == u"["
                position = 1
            if not opened:
                opened, position = None, 0  # Not a list. Keep the answer for the error text.
                continue
            while True:
                position = skip(buffer, position).end()
                if position >= len(buffer):
                    break
                if buffer[position] == u"]":
                    return
                try:
                    row, position = scan(buffer, position)
                except ValueError:
                    if len(buffer) - position > MAX_ROW:
                        raise ProviderError(u"Ungültige JSON-Antwort vom Anbieter.")
                    break
                yield row
        if opened:
            raise ProviderError(u"Die Antwort vom Anbieter ist unvollständig.")
        try:
            raise ProviderError(check_list_response(json.loads(buffer)))
        except ValueError:
            raise ProviderError(u"Ungültige JSON-Antwort vom Anbieter.")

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
        if self._stream_base is None:
            self._stream_base = u"%s/%%s/%s/%s/" % tuple(part.replace(u"%", u"%%") for part in (
                normalize_host_url(self.profile.get("host", u"")), safe_quote(self.profile.get("username", u"")),
                safe_quote(self.profile.get("password", u""))))
        return self._stream_base % kind + safe_quote(item_id) + u"." + normalize_extension(ext)

    def item_url(self, item):
        """Address of a channel or film. The catalogue stores none, they repeat the sign-in."""
        if item.get("url") or self.profile.get("kind") == PROFILE_M3U:
            return item.get("url", u"")
        if item["kind"] == KIND_LIVE:
            return self.stream_url(u"live", item["id"], self.live_format)
        if item["kind"] == KIND_VOD:
            return self.stream_url(u"movie", item["id"], item.get("ext", u"mp4"))
        return u""

    def _map_xtream_rows(self, kind, rows, images=None):
        """Convert Xtream API JSON into compact item dicts without keeping unused fields."""
        items = []
        append = items.append
        try:
            for entry in self._map_rows(kind, rows, images):
                append(entry)
        except ProviderError as exc:
            exc.items = items  # A list that breaks off still has usable entries.
            raise
        return items

    def _map_rows(self, kind, rows, images):
        _, _, id_key, foreign = SECTIONS[kind]
        categories = {}
        for row in rows:
            if not isinstance(row, dict):
                continue
            get = row.get
            item_id = get(id_key)
            if type(item_id) is not text_type:
                item_id = to_text(item_id)
            if not item_id or item_id == u"0":
                continue
            if foreign and to_text(get("stream_type")).lower() in foreign:
                continue
            raw = get("category_id")
            category = categories.get(raw) if not isinstance(raw, (list, dict)) else u""
            if category is None:
                category = categories[raw] = to_text(raw)
            name = get("name")
            entry = {
                "id": item_id,
                "kind": kind,
                "name": name if type(name) is text_type and name else to_text(name) or u"Ohne Titel",
                "category": category,
            }
            if kind == KIND_LIVE:
                self._number(entry, "number", get("num"), int)
                epg_id = get("epg_channel_id")
                if epg_id:
                    epg_id = to_text(epg_id).strip()
                    if epg_id:
                        entry["epg_id"] = epg_id
            else:
                self._number(entry, "added", get("added") or get("last_modified"), int)
                self._number(entry, "rating", get("rating"), float)
                if kind == KIND_VOD:
                    ext = get("container_extension")
                    if ext and ext != u"mp4":
                        entry["ext"] = normalize_extension(ext)
                elif get("plot"):
                    entry["description"] = to_text(get("plot"))
            logo = get("cover") or get("stream_icon")
            if logo:
                address = images.add(logo) if images is not None else to_text(logo).strip()
                if address:
                    entry["logo"] = address
            yield entry

    @staticmethod
    def _number(entry, key, value, kind):
        if value:
            try:
                value = kind(value)
            except (TypeError, ValueError, OverflowError):
                return
            if value > 0:
                entry[key] = value

    def sign_in(self):
        """Check the account. A plain playlist is complete afterwards and comes back."""
        self.upgraded_profile = None
        try:
            if self.profile.get("kind") != PROFILE_M3U:
                self._check_account()
                return None
            address = self.profile.get("m3u_url", u"")
            derived = parse_xtream_from_m3u_url(address)
            if derived:
                original = self.profile
                self.profile = make_profile(
                    original.get("id", u"m3u"), original.get("name", u"Profil"), PROFILE_XTREAM,
                    host=derived[0], username=derived[1], password=derived[2])
                self._stream_base = None
                try:
                    self._check_account()
                    self.upgraded_profile = self.profile
                    return None
                except ProviderError:
                    self.profile = original
            catalog, self._m3u_episodes = parse_m3u_with_episodes(self._fetch_text(address))
            return catalog
        except Exception:
            self.cancel()
            raise
        finally:
            self.signed_in.set()

    def _check_account(self):
        auth = self._fetch_json(self.endpoint())
        if not isinstance(auth, dict):
            raise ProviderError(u"Anmeldung fehlgeschlagen: ungültige Antwort.")
        user_info = auth.get("user_info")
        if not isinstance(user_info, dict) or to_text(user_info.get("auth")) != u"1":
            raise ProviderError(u"Anmeldung abgelehnt. Zugangsdaten prüfen.")

    def load_section(self, kind):
        """Load one area with its categories. Live TV is read first, the others wait for it."""
        images, issues, categories = ImageUrls(), [], []
        category_action, list_action, _, _ = SECTIONS[kind]

        def load_categories():
            try:
                categories.extend(make_category(row.get("category_id"), row.get("category_name"))
                                  for row in self._rows(self.endpoint(category_action)) if isinstance(row, dict))
            except ProviderError as exc:
                issues.append(u"%s: %s" % (kind, exc.message))
        worker = threading.Thread(target=load_categories)
        worker.daemon = True
        worker.start()
        started = None if kind == KIND_LIVE else lambda: self.live_done.wait(LIVE_FIRST_SECONDS)
        try:
            items = self._map_xtream_rows(kind, self._rows(self.endpoint(list_action), started), images)
            worker.join()
            if not items and categories and kind != KIND_LIVE:
                items = self._recover(kind, list_action, categories, images)
        except ProviderError as exc:
            items = getattr(exc, "items", [])
            issues.append(u"%s: %s" % (kind, exc.message))
            worker.join()
        finally:
            if kind == KIND_LIVE:
                self.live_done.set()
        return Section(kind, items, categories, images, issues)

    def _recover(self, kind, action, categories, images):
        """Ask once more, then category by category: some panels refuse the whole list."""
        try:
            items = self._map_xtream_rows(kind, self._rows(self.endpoint(action)), images)
            if items:
                return items
        except ProviderError:
            pass
        found, seen = [], set()
        for category in categories[:MAX_FALLBACK_CATEGORIES]:
            if self.cancelled:
                break
            try:
                rows = self._map_xtream_rows(kind, self._rows(self.endpoint(action, category["id"])), images)
            except ProviderError:
                continue
            for item in rows:
                if item["id"] not in seen:
                    seen.add(item["id"])
                    found.append(item)
        return found

    def load_catalog(self):
        """Everything at once, for tools and tests."""
        catalog = self.sign_in()
        if catalog is None:
            catalog = empty_catalog()
            for kind in (KIND_LIVE, KIND_VOD, KIND_SERIES):
                section = self.load_section(kind)
                catalog[kind] = section.items
                catalog["categories"][kind] = section.categories
                catalog["image_urls"][kind] = section.images
                catalog["issues"] += section.issues
        return catalog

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
        return title_info(data.get("info")) if isinstance(data, dict) else {}

    def load_episodes(self, series_item, details=None):
        sid = to_text(series_item.get("id", u""))
        if self.profile.get("kind") == PROFILE_M3U:
            return list(self._m3u_episodes.get(sid, []))
        url = self.endpoint(u"get_series_info") + u"&series_id=%s" % safe_quote(sid)
        data = self._fetch_json(url)
        if not isinstance(data, dict):
            raise ProviderError(u"Serieninfos konnten nicht geladen werden.")
        if details is not None:
            details.update(title_info(data.get("info")))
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
                info = entry.get("info") if isinstance(entry.get("info"), dict) else {}
                result.append(make_item(
                    ep_id,
                    KIND_EPISODE,
                    episode_name(season, ep_num),
                    category=series_item.get("category", u""),
                    url=self.stream_url(u"series", ep_id, ext),
                    logo=info.get("movie_image"),
                    description=info.get("plot", ""),
                    season=season,
                    episode=ep_num,
                    series_id=sid,
                    ext=ext,
                ))
        result.sort(key=lambda e: (e.get("season", 1), e.get("episode", 1)))
        return result
