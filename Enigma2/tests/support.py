# -*- coding: utf-8 -*-
"""The real plugin screens on the Enigma2 double, with an invented provider."""
from __future__ import unicode_literals

import base64
import json
import os
import shutil
import tempfile
import time
import unittest

import enigma_double as double
from DadoPlayer import artwork, client, plugin, stage, storage
from DadoPlayer.models import ProviderError

SIZES = {"live": 60, "vod": 80, "series": 40}
MAIN_PAGES = "live", "vod", "series", "history", "favorites", "search", "settings", "home"
LAYOUTS = "modern", "classic", "cinema"


def coded(text):
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


def answer(query, sizes=SIZES):
    action = query.get("action", [""])[0]
    now = int(time.time())
    if not action:
        return {"user_info": {"auth": 1}}
    if action.endswith("categories"):
        return [{"category_id": str(n), "category_name": "Gruppe %d" % n} for n in range(1, 16)]
    if action == "get_live_streams":
        return [{"num": n, "stream_id": n, "name": "Kanal %d" % n, "category_id": str(n % 15 + 1),
                 "stream_icon": "https://images.invalid/live/%d.png" % n} for n in range(1, sizes["live"] + 1)]
    if action == "get_vod_streams":
        return [{"stream_id": 1000 + n, "name": "Film %d" % n, "category_id": str(n % 5 + 1), "added": str(1700000000 + n),
                 "stream_icon": "https://images.invalid/vod/%d.jpg" % n, "container_extension": "mp4", "rating": "7.4"}
                for n in range(1, sizes["vod"] + 1)]
    if action == "get_series":
        return [{"series_id": n, "name": "Serie %d" % n, "category_id": str(n % 15 + 1), "plot": "Text",
                 "cover": "https://images.invalid/series/%d.jpg" % n} for n in range(1, sizes["series"] + 1)]
    if action == "get_vod_info":
        return {"info": {"plot": "Beschreibung " * 40, "genre": "Drama", "duration_secs": 6000}, "movie_data": {}}
    if action == "get_series_info":
        number = int(query["series_id"][0])
        return {"info": {"plot": "Serientext " * 30}, "episodes": {str(season): [
            {"id": str(5000 + number * 100 + season * 20 + n), "episode_num": n, "title": "Folge %d" % n, "season": season,
             "container_extension": "mp4", "info": {}} for n in range(1, 13)] for season in (1, 2, 3)}}
    if action == "get_short_epg":
        return {"epg_listings": [
            {"title": coded(title), "description": coded("Zur Sendung"), "start_timestamp": str(now + start),
             "stop_timestamp": str(now + start + 1200)} for title, start in (("Nachrichten", -600), ("Wetter", 600))]}
    raise AssertionError(action)


class PluginCase(unittest.TestCase):
    sizes = SIZES

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="dado-e2-")
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.path = os.path.join(self.folder, "state.json")
        self.requests = []
        self.online = True
        del double.TIMERS[:]
        case = self

        def chunks(_client, url):
            query = client.parse_qs(client.urlparse(url).query)
            case.requests.append(query.get("action", [""])[0])
            if not case.online:
                raise ProviderError("offline")
            return iter([json.dumps(answer(query, case.sizes)).encode("utf-8")])

        self.replace(client.IptvClient, "_chunks", chunks)
        self.replace(artwork.ImageFiles, "get", lambda _files, _url: None)
        self.replace(stage.Stage, "PAUSE", (0, 0))  # Every key draws at once.
        self.replace(plugin, "Store", lambda: storage.Store(self.path))
        self.replace(plugin, "ACCESS_FILES", (os.path.join(self.folder, "*.txt"),))
        self.session = double.Session()

    def replace(self, owner, name, value):
        self.addCleanup(setattr, owner, name, getattr(owner, name))
        setattr(owner, name, value)

    @property
    def top(self):
        return self.session.top

    def press(self, *keys):
        for key in keys:
            self.session.press(key)

    def pending(self):
        return any(getattr(self.top, name).has_pending() for name in getattr(self.top, "QUEUES", ()))

    def settle(self):
        """Let the timers run until every request has its answer."""
        calm, end = 0, time.time() + 5
        while calm < 5:
            self.assertLess(time.time(), end, "still loading")
            double.tick()
            time.sleep(.001)
            calm = 0 if self.pending() else calm + 1

    def open_plugin(self, layout=None):
        screen = self.session.open(plugin.DadoMainScreen)
        if layout:
            screen._setting("layout", layout)
        self.settle()
        return screen

    def sign_in(self, layout="modern"):
        with open(os.path.join(self.folder, "dado.txt"), "wb") as handle:
            handle.write(b"\xef\xbb\xbfhttp://tv.example/get.php?username=u&password=p&type=m3u_plus\r\n")
        screen = self.open_plugin(layout)
        screen.read_access()
        self.settle()
        self.assertEqual(screen.page, "home")
        self.assertEqual([len(screen.catalogue.items(kind)) for kind in ("live", "vod", "series")],
                         [self.sizes[kind] for kind in ("live", "vod", "series")])
        return screen

    def texts(self, screen=None):
        return [command[2] for command in (screen or self.top).scene.commands if command[0] == "text"]

    def shows(self, text):
        self.assertIn(text, " ".join(self.texts()))

    def focus(self, zone, index=None):
        """Put the focus on a target of the page and draw it."""
        self.top.held = zone, index
        self.top.render()
        self.assertEqual(self.top.held[0], zone)

    def click(self, label):
        """OK on the target that shows this text."""
        screen = self.top
        boxes = [command[1] for command in screen.scene.commands if command[0] == "text" and command[2].startswith(label)]
        self.assertTrue(boxes, "%s is not among %s" % (label, self.texts()))
        px = screen.scene.bounds
        for x, y, width, height in reversed(boxes):
            for key, row in screen.scene.targets.items():
                left, top, wide, high = px(row[0])
                if left <= x + width / 2 <= left + wide and top <= y + height / 2 <= top + high:
                    if screen.modal:
                        screen.modal["index"] = key[1]
                    else:
                        screen.held = key
                    self.press("ok")
                    return
        self.fail(label + " cannot be selected")
