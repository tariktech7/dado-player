#!/usr/bin/env python
"""Reproduce the retained Python heap measurement with a fictional Xtream catalogue."""
import gc
import statistics
import sys
import tracemalloc
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "plugin/usr/lib/enigma2/python/Plugins/Extensions"))
from DadoPlayer.artwork import ImageUrls
from DadoPlayer.catalog_ui import Catalogue
from DadoPlayer.client import IptvClient
from DadoPlayer.models import make_profile

COUNTS = {"live": 8000, "vod": 12000, "series": 3000}


def build(mode):
    data = {}
    client = IptvClient(make_profile("sample", "", "Xtream", "https://catalogue.invalid"))
    pool = ImageUrls() if mode == "compact" else None
    for kind, count in COUNTS.items():
        id_field = "series_id" if kind == "series" else "stream_id"
        logo_field = "cover" if kind == "series" else "stream_icon"
        rows = []
        for pos in range(1, count+1):
            item = {id_field: pos, "name": "Demo %s %d" % (kind, pos), "category_id": pos % 16}
            if mode != "without":
                item[logo_field] = "https://images-%d.example.invalid/art/%s/%08d.jpg" % (pos % 3, kind, pos)
            rows.append(item)
        data[kind] = client._map_xtream_rows(kind, rows, pool)
    if pool is not None:
        data["image_urls"] = pool
    return Catalogue(data)


def measure(mode):
    gc.collect()
    tracemalloc.start()
    catalogue = build(mode)
    gc.collect()
    current, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert len(catalogue.index) == sum(COUNTS.values())
    return current, peak


if __name__ == "__main__":
    build("without")
    readings = {mode: [] for mode in ("without", "plain", "compact")}
    for repeat in range(3):
        for mode in readings:
            readings[mode].append(measure(mode))
    for mode, samples in readings.items():
        current, peak = (statistics.median(values) for values in zip(*samples))
        print("%-8s retained=%8d bytes, peak=%8d bytes" % (mode, current, peak))
    baseline = statistics.median(reading[0] for reading in readings["without"])
    for mode in ("plain", "compact"):
        retained = statistics.median(reading[0] for reading in readings[mode])
        print("%-8s artwork overhead=%d bytes (%d bytes/item)" %
              (mode, retained-baseline, (retained-baseline)//sum(COUNTS.values())))
