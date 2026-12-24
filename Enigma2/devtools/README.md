# Echtes Enigma2 zum Testen

Läuft in WSL (Ubuntu-24.04) aus dem öffentlichen OpenATV-Quelltext unter `~/enigma2-test`. Es gibt weder Tuner noch Videobild, Menüs und Tasten sind echt.

- `1-bauen.sh`: Konfiguration und Platzhalter für Videotext; danach `make -j4`, `foto_patch.py`, `make install`, `boxinfo.py`.
- `start.sh <Ordner> <fhd|hd> <Schritte>`: Plugin aus `plugin/` (oder `IPK=<Datei>`) einspielen, Tasten drücken, Bilder ablegen.
  Mit `cpu:<Name>` gibt es zwischendurch die verbrauchte Rechenzeit aus, mit `PAUSE=0.2` drückt es schneller.
- `measure_loading.py`: misst die Zeit bis zur bedienbaren App gegen `testserver.py`, als Box mit gedrosselter CPU:
  `systemd-run --scope -q -p CPUQuota=10% python3 measure_loading.py`. `BEDENKZEIT=0.5` lässt den Testserver warten.
