# -*- coding: utf-8 -*-
"""Package payloads, layout bounds and 0.2.0 data migration."""
import ast
import io
import json
import struct
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "plugin/usr/lib/enigma2/python/Plugins/Extensions"
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(PACKAGE))

import build_packages
import preview_scenes
from DadoPlayer import __version__, artwork
from DadoPlayer.catalog_ui import Catalogue
from DadoPlayer.client import IptvClient, parse_access_file, parse_m3u_with_episodes
from DadoPlayer.models import make_item, make_profile
from DadoPlayer.presentation import NAV, STRINGS, SECTIONS
from DadoPlayer.skins import ART_SLOTS
from DadoPlayer.storage import Store


def ar_members(path):
    with open(path, "rb") as stream:
        if stream.read(8) != b"!<arch>\n":
            raise ValueError("Invalid archive")
        result = {}
        while True:
            header = stream.read(60)
            if not header:
                return result
            if len(header) != 60 or not header.endswith(b"`\n"):
                raise ValueError("Invalid member")
            size = int(header[48:58])
            result[header[:16].decode("ascii").strip().rstrip("/")] = stream.read(size)
            stream.read(size % 2)


class DeliveryTests(unittest.TestCase):
    def test_xtream_artwork_fields_and_shared_origin_roundtrip(self):
        prefix = "https://images.invalid"
        urls = artwork.ImageUrls()
        client = IptvClient(make_profile("sample", "", "Xtream", "https://local.invalid"))
        raw = {
            "live": [{"stream_id": 1, "name": "Sender", "stream_icon": prefix + "/logo.png"}],
            "vod": [{"stream_id": 2, "name": "Film", "stream_icon": prefix + "/ö.jpg?next=https://assets.invalid/x"}],
            "series": [{"series_id": 3, "name": "Serie", "cover": prefix + "/cover.jpg", "stream_icon": "ignored"}],
        }
        data = {kind: client._map_xtream_rows(kind, rows, urls) for kind, rows in raw.items()}
        data["image_urls"] = urls
        catalogue = Catalogue(data)
        self.assertEqual(urls.origins, [prefix])
        for kind, rows in raw.items():
            fixture = rows[0]
            row = data[kind][0]
            self.assertIsInstance(row["logo"], int)
            self.assertEqual(catalogue.logo_for(row), fixture.get("cover") or fixture.get("stream_icon"))
        self.assertIsNone(urls.add("file:///ignored.png"))
        self.assertEqual(urls.get(urls.add(prefix + "?x=42")), prefix + "?x=42")

    def test_m3u_tvg_logo_and_anonymous_access_file(self):
        raw = """#EXTM3U
#EXTINF:-1 tvg-logo="https://images.invalid/stream.png",Sender
https://local.invalid/live.ts
#EXTINF:-1 tvg-logo="https://images.invalid/movie.png",Film
https://local.invalid/movie.mp4
#EXTINF:-1 tvg-logo="https://images.invalid/episode.png",Serie S01E01
https://local.invalid/episode.mp4
"""
        data, grouped = parse_m3u_with_episodes(raw)
        catalogue = Catalogue(data)
        self.assertEqual(catalogue.logo_for(data["live"][0]), "https://images.invalid/stream.png")
        self.assertEqual(catalogue.logo_for(data["vod"][0]), "https://images.invalid/movie.png")
        self.assertEqual(catalogue.logo_for(next(iter(grouped.values()))[0]), "https://images.invalid/episode.png")
        self.assertEqual(parse_access_file(b"https://local.invalid/list.m3u")["name"], "")
        self.assertEqual(parse_access_file(b"https://local.invalid\nplaceholder\nplaceholder")["name"], "")

    def test_packages_contain_icons_and_correct_version(self):
        sizes = {"plugin.png": (100, 40), "plugin-fhd.png": (150, 60), "brand.png": (60, 60)}
        for icon in {row[1] for row in NAV} | {"refresh", "favorite-filled", "play", "back", "selected"}:
            sizes[icon + "-hd.png"] = (24, 24)
            sizes[icon + "-fhd.png"] = (36, 36)
        self.assertEqual(__version__ + "-r0", build_packages.DEFAULT_VERSION)
        with tempfile.TemporaryDirectory() as temp:
            paths = build_packages.build(temp, build_packages.DEFAULT_VERSION, "all")
            for path in paths:
                parts = ar_members(path)
                self.assertEqual(parts["debian-binary"], b"2.0\n")
                with tarfile.open(fileobj=io.BytesIO(parts["control.tar.gz"])) as archive:
                    self.assertIn(b"Version: 0.3.1-r0\n", archive.extractfile("./control").read())
                with tarfile.open(fileobj=io.BytesIO(parts["data.tar.gz"])) as archive:
                    files = {Path(p.name).name: p for p in archive.getmembers() if p.isfile()}
                    self.assertIn("modern.py", files)
                    self.assertIn("settings-sections.json", files)
                    for name, size in sizes.items():
                        png = archive.extractfile(files[name]).read(24)
                        self.assertEqual(artwork.image_dimensions(png), ("png", size))
                    self.assertFalse(any(name.endswith(".pyc") for name in files))

    def test_02_profiles_history_and_favorites_survive_upgrade(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp, "dado_player.json")
            profile = make_profile("old", "Wohnzimmer", "Xtream", "http://local.invalid")
            movie = make_item("9", "vod", "Testfilm", url="http://local.invalid/movie")
            history = [{"item": movie, "position": 325, "duration": 1200, "at": 100}]
            old = {"version": 1, "profiles": [profile], "active_profile": "old", "signed_out": False,
                   "settings": {"player_type": 4097, "live_format": "ts", "timeout_seconds": 15},
                   "favorites": {"old": [movie]}, "history": {"old": history}}
            path.write_text(json.dumps(old), encoding="utf-8")
            store = Store(str(path))
            new = store.load()
            self.assertEqual(store.startup_profile(), profile)
            self.assertEqual(new["settings"]["language"], "de")
            self.assertEqual(store.favorites_for("old"), [movie])
            self.assertEqual(store.history_for("old"), history)
            store.set_setting("language", "tr")
            restarted = Store(str(path))
            restarted.load()
            self.assertEqual(restarted.startup_profile(), profile)
            self.assertTrue(restarted.is_favorite("old", movie))
            self.assertEqual(restarted.position_for("old", movie), 325)
            scratch = Path(temp, "dado_player.json.tmp")
            scratch.write_text(json.dumps(old), encoding="utf-8")
            restarted.remove_profile("old")
            self.assertFalse(scratch.exists())
            self.assertNotIn("local.invalid", path.read_text(encoding="utf-8"))
            self.assertEqual(restarted.position_for("old", movie), 325)

    def test_all_preview_frames_fit_the_real_skinned_canvas(self):
        frames = list(preview_scenes.frames())
        self.assertEqual(len(frames), 52)
        for frame in frames:
            expected = (1920, 1080) if frame["name"].endswith("-fhd") else (1280, 720)
            self.assertEqual(frame["size"], expected)
            self.assertLessEqual(len([op for op in frame["commands"] if op[0] in ("art", "icon")]), ART_SLOTS)

    def test_every_visible_translation_has_three_localizations_and_matching_placeholders(self):
        import string
        keys = {row[-1] for row in NAV} | {row["en"] for row in SECTIONS}
        for name in ("modern.py", "plugin.py", "presentation.py"):
            tree = ast.parse((PACKAGE / "DadoPlayer" / name).read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                fn = node.func if isinstance(node, ast.Call) else None
                if (getattr(fn, "id", None) == "t" or getattr(fn, "attr", None) == "t") and len(node.args) == 2:
                    if all(isinstance(part, ast.Constant) for part in node.args):
                        keys.add(node.args[1].value)
        formatter = string.Formatter()
        def fields(value):
            return {field for _, field, _, _ in formatter.parse(value) if field}
        for key in keys:
            for locale in ("tr", "fr", "it"):
                value = STRINGS.get(key, {}).get(locale, "")
                self.assertTrue(value.strip(), (key, locale))
                self.assertEqual(fields(key), fields(value), (key, locale))

    def test_image_cache_bounds_downloads_and_keeps_urls_out_of_filenames(self):
        header = b"\x89PNG\r\n\x1a\n" + b"\0\0\0\rIHDR" + struct.pack(">II", 20, 10)
        large_header = header[:-8] + struct.pack(">II", 60000, 60000)
        with tempfile.TemporaryDirectory() as temp:
            cache = artwork.ImageFiles(temp)
            with patch.object(artwork, "urlopen", side_effect=[io.BytesIO(header), io.BytesIO(large_header),
                                                               io.BytesIO(b"x" * (artwork.MAX_FILE+1))]) as request:
                got = cache.get("http://local.invalid/one")
                self.assertTrue(Path(got).is_file())
                self.assertEqual(len(Path(got).stem), 64)
                self.assertEqual(cache.get("http://local.invalid/one"), got)
                self.assertIsNone(cache.get("http://local.invalid/oversized"))
                self.assertIsNone(cache.get("http://local.invalid/too-much-data"))
                self.assertIsNone(cache.get("file:///ignored.png"))
                self.assertEqual(request.call_count, 3)
            cache.clear()
            self.assertEqual(list(Path(temp).iterdir()), [])
