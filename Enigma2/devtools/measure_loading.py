"""Misst den Start nach dem Anmelden mit gedrosselter CPU gegen den Testserver.

python3 measure_loading.py [Plugin-Ordner]   (Vorgabe: der Ordner im Repository)
Als Box: systemd-run --scope -q -p CPUQuota=10% python3 measure_loading.py
"""
import os
import resource
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGINS = "plugin/usr/lib/enigma2/python/Plugins/Extensions"
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", PLUGINS))
from DadoPlayer import client as module  # noqa: E402
from DadoPlayer.catalog_ui import Catalogue  # noqa: E402

PROFILE = {"id": "p", "name": "", "kind": "Xtream", "host": "http://127.0.0.1:8098", "username": "test",
           "password": "test"}
start = time.time()


def note(text):
    print("%-34s %6.2f s" % (text, time.time() - start), flush=True)


longest, stop = [0], threading.Event()


def ticker():
    """Stands for the interface: how long does loading keep it from running?"""
    while not stop.is_set():
        before = time.time()
        time.sleep(.02)
        longest[0] = max(longest[0], time.time() - before - .02)


threading.Thread(target=ticker, daemon=True).start()
client = module.IptvClient(PROFILE)
if hasattr(client, "load_section"):
    parts = {}
    threads = [threading.Thread(target=lambda k=kind: (client.signed_in.wait(), parts.update({k: client.load_section(k)}),
                                                       note(k + " fertig"))) for kind in ("vod", "series")]
    for thread in threads:
        thread.start()
    client.sign_in()
    note("angemeldet")
    parts["live"] = client.load_section("live")
    note("App bedienbar (Live-TV da)")
    for thread in threads:
        thread.join()
    total = sum(len(part.items) for part in parts.values())
else:
    catalogue = Catalogue(client.load_catalog())
    note("App bedienbar (alles da)")
    total = len(catalogue.index)
stop.set()
usage = resource.getrusage(resource.RUSAGE_SELF)
print("%d Titel, CPU %.2f s, Speicherspitze %d MB, längste Blockade der Oberfläche %.2f s" % (
    total, usage.ru_utime + usage.ru_stime, usage.ru_maxrss // 1024, longest[0]))
