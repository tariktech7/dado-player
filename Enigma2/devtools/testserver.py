"""Xtream-Testserver mit erfundenen Daten: python3 testserver.py (Port 8098, test/test).

BEDENKZEIT=1.0 lässt jede Liste eine Sekunde warten, TEMPO=2000000 begrenzt auf 2 MB/s je Verbindung.
"""
import base64, gzip, io, json, os, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
from PIL import Image, ImageDraw

HOST = "http://127.0.0.1:8098"
b64 = lambda s: base64.b64encode(s.encode()).decode()
CATS = {k: [{"category_id": str(i), "category_name": "%s %d" % (n, i), "parent_id": 0} for i in range(1, 16)]
        for k, n in (("live", "Senderpaket"), ("vod", "Genre Ü"), ("series", "Serienwelt"))}
LIVE = [{"num": i, "name": "Kanal %d HD" % i, "stream_type": "live", "stream_id": i, "stream_icon": HOST + "/img/l%d.png" % i,
         "epg_channel_id": "k%d" % i, "category_id": str(i % 15 + 1), "tv_archive": 0} for i in range(1, 8001)]
GAMES = {2: "Fußball: FC Nordstadt - SV Hafen", 3: "Fußball: Real Küste - Athletic Berg", 4: "Basketball: Nordstadt Bears - Hafen Lions"}
for i in GAMES: LIVE[i - 1]["name"] = "Arena Sport %d HD" % i
VOD = [{"num": i, "name": "Der lange Film mit Umlauten äöü %d" % i if i % 5 == 0 else "Film %d" % i, "stream_id": 100000 + i, "stream_icon": HOST + "/img/v%d.jpg" % i,
        "rating": "7.4", "category_id": str(i % 15 + 1), "container_extension": "mp4", "added": str(1700000000 + i)} for i in range(1, 12001)]
SERIES = [{"num": i, "name": "Serie %d" % i, "series_id": i, "cover": HOST + "/img/s%d.jpg" % i, "plot": "Eine erfundene Serie.",
           "genre": "Drama", "releaseDate": "2024-01-01", "rating": "8", "category_id": str(i % 15 + 1)} for i in range(1, 3001)]

DELAY = float(os.environ.get("BEDENKZEIT", 0)); RATE = int(os.environ.get("TEMPO", 0)); PACKED = {}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def out(self, body, kind="application/json"):
        self.send_response(200); self.send_header("Content-Type", kind)
        if len(body) > 1000 and "gzip" in self.headers.get("Accept-Encoding", ""):
            if body not in PACKED: PACKED[body] = gzip.compress(body, 5)
            body = PACKED[body]; self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body))); self.end_headers()
        step = RATE // 20 or len(body) or 1
        for at in range(0, len(body), step):
            self.wfile.write(body[at:at + step])
            if RATE: time.sleep(.05)

    def do_GET(self):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path.startswith("/img/"):
            n = sum(map(ord, u.path)); wide = u.path[5] == "l"
            im = Image.new("RGB", (400, 240) if wide else (600, 900), (n * 37 % 200, n * 71 % 200, n * 13 % 200))
            ImageDraw.Draw(im).ellipse((100, 40, 300, 200), fill=(250, 220, 150)); b = io.BytesIO()
            im.save(b, "PNG" if u.path.endswith("png") else "JPEG"); return self.out(b.getvalue(), "image/png" if u.path.endswith("png") else "image/jpeg")
        if u.path != "/player_api.php" or q.get("username") != "test" or q.get("password") != "test":
            self.send_response(403); self.end_headers(); return
        a = q.get("action"); cat = q.get("category_id"); f = lambda x: [i for i in x if not cat or i["category_id"] == cat]
        now = int(time.time()); t = lambda s: time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(s))
        epg = {"epg_listings": [{"id": str(i), "title": b64(n), "description": b64("Erfundene Beschreibung zur Sendung %s." % n), "start": t(s), "end": t(s + 3600),
               "start_timestamp": str(s), "stop_timestamp": str(s + 3600)} for i, (n, s) in enumerate((("Küstenwege", now - 1500), ("Der Wetterblick", now + 2100), ("Spätfilm", now + 5700)))]}
        if int(q.get("stream_id") or 0) in GAMES: epg["epg_listings"][1]["title"] = b64(GAMES[int(q["stream_id"])]); epg["epg_listings"][0]["title"] = b64("Fußball: TSV Wald - FC Insel")
        info = lambda n: {"name": n, "plot": "Eine erfundene Beschreibung, die über mehrere Zeilen läuft und zeigt, wie lange Texte umbrechen. " * 3, "genre": "Drama", "releasedate": "2024-05-01", "duration": "01:42:00", "duration_secs": 6120, "rating": "7.4", "cast": "A. Muster, B. Beispiel", "director": "C. Test"}
        r = {None: {"user_info": {"username": "test", "auth": 1, "status": "Active", "exp_date": str(now + 9000000), "max_connections": "2", "allowed_output_formats": ["ts", "m3u8"]}, "server_info": {"url": "127.0.0.1", "port": "8098", "server_protocol": "http", "timestamp_now": now}},
             "get_live_categories": CATS["live"], "get_vod_categories": CATS["vod"], "get_series_categories": CATS["series"],
             "get_live_streams": f(LIVE), "get_vod_streams": f(VOD), "get_series": f(SERIES), "get_short_epg": epg, "get_simple_data_table": epg}.get(a)
        if a == "get_vod_info":
            i = int(q["vod_id"]) - 100000; r = {"info": dict(info(VOD[i - 1]["name"]), movie_image=VOD[i - 1]["stream_icon"]), "movie_data": VOD[i - 1]}
        if a == "get_series_info":
            i = int(q["series_id"]); r = {"info": dict(info("Serie %d" % i), cover=SERIES[i - 1]["cover"]), "seasons": [{"season_number": s, "name": "Staffel %d" % s} for s in (1, 2, 3)],
                "episodes": {str(s): [{"id": str(500000 + i * 100 + s * 20 + e), "episode_num": e, "title": "Folge %d: Ein Titel" % e, "container_extension": "mp4", "season": s, "info": {"plot": "Folgentext", "duration_secs": 2700}} for e in range(1, 13)] for s in (1, 2, 3)}}
        if a and "info" not in a and "epg" not in a: time.sleep(DELAY)
        self.out(json.dumps(r if r is not None else []).encode())


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8098), H).serve_forever()
