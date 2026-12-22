# Echtes Enigma2 zum Testen

Läuft in WSL (Ubuntu-24.04) aus dem öffentlichen OpenATV-Quelltext unter `~/enigma2-test`. Es gibt weder Tuner noch Videobild, Menüs und Tasten sind echt.

- `1-bauen.sh`: Konfiguration und Platzhalter für Videotext; danach `make -j4`, `foto_patch.py`, `make install`, `boxinfo.py`.
- `start.sh <Ordner> <fhd|hd> <Schritte>`: Plugin aus `plugin/` (oder `IPK=<Datei>`) einspielen, Tasten drücken, Bilder ablegen.
