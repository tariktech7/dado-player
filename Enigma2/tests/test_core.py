# -*- coding: utf-8 -*-
"""Unit tests for the Enigma2 Dado Player core modules (no Enigma2 needed)."""
from __future__ import unicode_literals

import base64
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest

try:
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from urllib.parse import parse_qs, urlparse
except ImportError:
    from BaseHTTPServer import BaseHTTPRequestHandler, HTTPServer
    from urlparse import parse_qs, urlparse

PLUGIN_PARENT = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "plugin",
    "usr",
    "lib",
    "enigma2",
    "python",
    "Plugins",
    "Extensions",
)
if PLUGIN_PARENT not in sys.path:
    sys.path.insert(0, PLUGIN_PARENT)

from DadoPlayer.async_jobs import AsyncJobs, Workers
from DadoPlayer.catalog_ui import Catalogue, follow, nearest, resume_episode
from DadoPlayer.client import (
    IptvClient,
    parse_m3u_with_episodes,
    parse_xtream_from_m3u_url,
)
from DadoPlayer.compat import safe_error_text
from DadoPlayer.models import PROFILE_M3U, PROFILE_XTREAM, ProviderError, make_profile
from DadoPlayer.storage import Store


def _start_server(handler_cls):
    server = HTTPServer(("127.0.0.1", 0), handler_cls)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever)
    thread.daemon = True
    thread.start()
    return server, "http://127.0.0.1:%d" % port


class Enigma2CoreTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="dado-e2-test-")

    def tearDown(self):
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_parse_xtream_from_m3u_url(self):
        self.assertEqual(
            parse_xtream_from_m3u_url("https://srv.example:8443/sub/get.php?password=pw%21&username=alice&type=m3u"),
            ("https://srv.example:8443/sub", "alice", "pw!"),
        )
        self.assertIsNone(parse_xtream_from_m3u_url("https://srv.example/list.m3u?username=u&password=p"))
        self.assertIsNone(parse_xtream_from_m3u_url("https://srv.example/get.php?username=u"))

    def test_safe_error_text_strips_credentials_and_urls(self):
        cleaned = safe_error_text("Failed https://secret.example/get.php?username=alice&password=pwvalue")
        self.assertNotIn("alice", cleaned)
        self.assertNotIn("pwvalue", cleaned)
        self.assertNotIn("secret.example", cleaned)

    def test_m3u_classification_and_local_episodes(self):
        playlist = "\n".join([
            "#EXTM3U",
            '#EXTINF:-1 group-title="News",ARD',
            "http://cdn.example/live/ard.m3u8",
            '#EXTINF:-1 group-title="Kino",Gross',
            "http://cdn.example/movie/gross.mkv",
            '#EXTINF:-1 group-title="Serien",Dark S01E02',
            "http://cdn.example/series/dark-2.mkv",
            '#EXTINF:-1 group-title="Serien",Dark S01E01',
            "http://cdn.example/series/dark-1.mkv",
        ])
        cat, eps = parse_m3u_with_episodes(playlist)
        self.assertEqual(len(cat["live"]), 1)
        self.assertEqual(len(cat["vod"]), 1)
        self.assertEqual(len(cat["series"]), 1)
        series_id = cat["series"][0]["id"]
        self.assertEqual([e["episode"] for e in eps[series_id]], [1, 2])

    def test_xtream_local_server_epg_episodes_and_15000_movies(self):
        movies = [
            {"stream_id": i + 1, "name": "Film %05d" % (i + 1), "category_id": str(1 + (i % 3)), "container_extension": "mp4"}
            for i in range(15000)
        ]
        b64_title = base64.b64encode(u"Tagesschau".encode("utf-8")).decode("ascii")

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, _fmt, *_args):
                pass

            def do_GET(self):
                parsed = urlparse(self.path)
                qs = parse_qs(parsed.query)
                action = (qs.get("action") or [""])[0]
                if parsed.path != "/player_api.php":
                    self.send_response(404)
                    self.end_headers()
                    return
                if not action:
                    payload = {"user_info": {"auth": 1}}
                elif action == "get_live_categories":
                    payload = [{"category_id": "1", "category_name": "DE"}]
                elif action == "get_live_streams":
                    payload = [{"stream_id": 10, "name": "Das Erste", "category_id": "1"}]
                elif action == "get_vod_categories":
                    payload = [{"category_id": "1", "category_name": "Action"}]
                elif action == "get_vod_streams":
                    payload = movies
                elif action == "get_series_categories":
                    payload = [{"category_id": "1", "category_name": "Drama"}]
                elif action == "get_series":
                    payload = [{"series_id": 77, "name": "Demo Serie", "category_id": "1"}]
                elif action == "get_short_epg":
                    payload = {"epg_listings": [{"title": b64_title, "description": "", "start": "2026-01-01 20:00:00", "end": "2026-01-01 20:15:00"}]}
                elif action == "get_series_info":
                    payload = {"episodes": {"1": [{"id": 501, "season": 1, "episode_num": 1, "container_extension": "mkv"}]}}
                else:
                    payload = []
                body = json.dumps(payload).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        server, base_url = _start_server(Handler)
        try:
            # Test automatic Xtream upgrade from M3U get.php link.
            profile = make_profile(
                "p1", "Box Test", PROFILE_M3U,
                m3u_url="%s/get.php?password=pw&username=u" % base_url,
            )
            client = IptvClient(profile)
            catalog = client.load_catalog()
            self.assertIsNotNone(client.upgraded_profile)
            self.assertEqual(client.upgraded_profile["kind"], PROFILE_XTREAM)
            self.assertEqual(len(catalog["live"]), 1)
            self.assertEqual(len(catalog["vod"]), 15000)
            films = Catalogue.from_data(catalog).section("vod")
            self.assertEqual([item["name"] for item in films.search("14999")], ["Film 14999"])
            self.assertEqual(len(films.groups["1"]), 5000)
            epg = client.load_short_epg(catalog["live"][0])
            self.assertEqual(epg[0]["title"], u"Tagesschau")
            eps = client.load_episodes(catalog["series"][0])
            self.assertEqual(len(eps), 1)
            self.assertTrue(eps[0]["url"].endswith(".mkv"))
        finally:
            server.shutdown()
            server.server_close()

    def test_honest_errors_and_empty_vod_category_fallback(self):
        calls = {"vod_bulk": 0}

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, _fmt, *_args):
                pass

            def do_GET(self):
                qs = parse_qs(urlparse(self.path).query)
                action = (qs.get("action") or [""])[0]
                cat = (qs.get("category_id") or [""])[0]
                if not action:
                    payload = {"user_info": {"auth": 1}}
                elif action == "get_live_streams":
                    payload = {"error": "Rate limit https://secret/u/p"}
                elif action == "get_series":
                    payload = False
                elif action == "get_vod_categories":
                    payload = [{"category_id": "9", "category_name": "Kino"}]
                elif action == "get_vod_streams" and not cat:
                    calls["vod_bulk"] += 1
                    payload = []
                elif action == "get_vod_streams" and cat == "9":
                    payload = [{"stream_id": 42, "name": "Recovered", "category_id": "9"}]
                else:
                    payload = []
                body = json.dumps(payload).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        server, base_url = _start_server(Handler)
        try:
            profile = make_profile("x1", "X", PROFILE_XTREAM, base_url, "topsecret", "pwsecret")
            catalog = IptvClient(profile).load_catalog()
            joined = "\n".join(catalog["issues"])
            self.assertIn("live:", joined)
            self.assertIn("series:", joined)
            self.assertNotIn("topsecret", joined)
            self.assertNotIn("pwsecret", joined)
            self.assertNotIn("secret/u/p", joined)
            self.assertEqual(calls["vod_bulk"], 2)
            self.assertEqual(len(catalog["vod"]), 1)
            self.assertEqual(catalog["vod"][0]["name"], "Recovered")
        finally:
            server.shutdown()
            server.server_close()

    def test_storage_favorites_history_sign_out_and_remove(self):
        path = os.path.join(self.tmpdir, "dado_player.json")
        store = Store(path)
        p = make_profile("p1", "Dreambox", PROFILE_XTREAM, "http://srv", "u", "p")
        store.upsert_profile(p)
        item = {"id": "10", "kind": "vod", "name": "Testfilm", "category": "1", "url": "http://srv/movie/u/p/10.mp4"}
        self.assertTrue(store.toggle_favorite("p1", item))
        self.assertTrue(store.is_favorite("p1", item))
        store.remember("p1", item, 120, 3600, now=1000)
        store.sign_out()

        reloaded = Store(path)
        reloaded.load()
        self.assertIsNone(reloaded.startup_profile())
        self.assertEqual(len(reloaded.favorites_for("p1")), 1)
        self.assertEqual(reloaded.history_for("p1")[0]["position"], 120)

        reloaded.remove_profile("p1")
        self.assertEqual(reloaded.state["profiles"], [])
        self.assertEqual(len(reloaded.favorites_for("p1")), 1)

    def test_a_list_scrolls_under_the_focus_and_walks_on_at_both_ends(self):
        offset, shown = 0, []
        for index in range(100):
            offset = follow(offset, index, 9, 100)
            shown.append(index - offset)
        self.assertEqual(shown[:7], [0, 1, 2, 3, 4, 5, 5])
        self.assertEqual(set(shown[5:97]), {5})
        self.assertEqual(shown[-3:], [6, 7, 8])
        self.assertEqual([follow(4, index, 9, 6) for index in range(6)], [0] * 6)

    def test_a_short_row_is_not_skipped_for_the_same_column_further_down(self):
        boxes = [((0, x), (x * 100, 0, 90, 40)) for x in range(4)] + [((1, 0), (0, 60, 90, 40))] + [
            ((2, x), (x * 100, 120, 90, 40)) for x in range(4)]
        for column in range(4):
            self.assertEqual(nearest((column * 100, 0, 90, 40), boxes, 0, 1), (1, 0))
            self.assertEqual(nearest((column * 100, 120, 90, 40), boxes, 0, -1), (1, 0))

    def test_the_next_box_lies_in_the_direction_of_the_key(self):
        boxes = [("above", (0, 0, 100, 40)), ("beside", (120, 100, 100, 40)), ("below", (0, 200, 100, 40))]
        here = 0, 100, 100, 40
        self.assertEqual([nearest(here, boxes, *step) for step in ((0, -1), (1, 0), (0, 1), (-1, 0))],
                         ["above", "beside", "below", None])

    def test_a_series_goes_on_where_it_stopped(self):
        rows = [{"id": str(n), "kind": "episode", "series_id": "1"} for n in range(3)]
        self.assertEqual(resume_episode(rows, []), (rows[0], 0))
        self.assertEqual(resume_episode(rows, [{"item": rows[1], "position": 300, "duration": 2700}]), (rows[1], 300))
        self.assertEqual(resume_episode(rows, [{"item": rows[1], "position": 2690, "duration": 2700}]), (rows[2], 0))
        self.assertEqual(resume_episode([], []), (None, 0))

    def test_async_jobs_runs_off_calling_thread(self):
        jobs = AsyncJobs()
        seen = []
        done_event = threading.Event()

        def work():
            return threading.current_thread().ident

        def on_done(tid):
            seen.append(tid)
            done_event.set()

        jobs.submit(work, on_done)
        deadline = time.time() + 3.0
        while not done_event.is_set() and time.time() < deadline:
            jobs.drain()
            time.sleep(0.02)
        self.assertTrue(done_event.is_set())
        self.assertNotEqual(seen[0], threading.current_thread().ident)

    def test_threads_are_used_again_and_no_job_gets_lost(self):
        workers = Workers()
        workers.REST = .002
        lock, seen = threading.Lock(), []

        def job():
            with lock:
                seen.append(threading.current_thread().ident)
        for index in range(600):
            workers.run(job)
            if index % 7 == 0:
                time.sleep(.003)
        deadline = time.time() + 3
        while len(seen) < 600 and time.time() < deadline:
            time.sleep(.01)
        self.assertEqual(len(seen), 600)

    def test_a_blocked_job_does_not_hold_up_the_next(self):
        workers, gate, done = Workers(), threading.Event(), threading.Event()
        workers.run(gate.wait)
        workers.run(done.set)
        self.assertTrue(done.wait(3))
        gate.set()


if __name__ == "__main__":
    unittest.main()
