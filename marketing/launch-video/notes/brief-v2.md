# Briefing v2: Dado Player Launch-Video, Neuplanung

Stand 19.12.2026. Ersetzt die Vorgaben aus [brief.md](brief.md), wo sie sich widersprechen. Bisherige Fassungen v1–v5 und alle Kritikrunden liegen in `notes/`.

## Tariks Vorgaben (verbindlich, wörtlich zusammengefasst)

1. Höchstens 30 Sekunden. Die 23-s-Fassung hat sich **viel zu schnell** angefühlt. Das Video soll ruhiger sein, jede Station muss man sehen und lesen können. Hauptsache frische Animationen, Inhalt passend zur Musik, alles vernünftig repräsentiert.
2. Unten bzw. als Claims Wörter wie **„Schneller.“ / „Effizienter.“**, weil der Kern in Rust gebaut ist. Zielgruppe ist die breite Masse, nicht Entwickler. Stilvorbild: moderne Apple-Produktfilme.
3. **Smart-TVs** müssen sichtbar vorkommen, nicht nur Windows, iOS und Android.
4. **Multiview geht nur mit bis zu 2 Sendern gleichzeitig.** Nirgends vier zeigen oder behaupten.
5. **In allen Screenshots den klassischen Modus verwenden.** Zusätzlich ein eigener Abschnitt, in dem klassischer und moderner Modus kurz gegenübergestellt werden, sinngemäß: „Such dir aus, wie es für dich am besten aussieht.“
6. **Keine komisch abgeschnittenen Screenshots.** Screens vollständig zeigen oder sauber und erkennbar absichtlich gerahmt. Keine halben Seitenleisten, keine angeschnittenen Listen am Rand.
7. Endkarte: einfach **„7 Tage kostenlos testen“**, keine Plattformen in diesem Angebot nennen.
8. Zwei Fassungen mit demselben Konzept: 16:9 (1920×1080) und 9:16 (1080×1920, Reels/TikTok/Shorts), jeweils passend angepasst.
9. Claude und ChatGPT (Codex) sollen viel miteinander diskutieren, bis der Plan ausgereift ist.

## Produktfakten (nichts erfinden)

- IPTV-Player für die eigene M3U-Playlist bzw. Xtream-Zugang. Enthält **keine Sender**. Die Screenshots zeigen erfundene Demo-Sender und -Titel.
- Live-TV mit Vorschau und EPG (jetzt/danach), Filme mit Postern, Serien mit Staffeln und Folgen, Favoriten, Profile, Elternsperre.
- Multiview: bis zu zwei Sender gleichzeitig, Ton folgt dem gewählten Fenster. Je nach Gerät.
- Zwei Oberflächen: **Klassisch** (große Kacheln, sofatauglich) und **Modern** (Seitenleiste, Begrüßung, Weiterschauen).
- Plattformen: Windows, Android, iPhone/iPad, Google TV, Fire TV, Samsung, LG.
- Windows, Android und iOS teilen einen nativen Rust-Kern. Die TV-Fassung ist eine eigene Web-App. Rust also nur für Windows, Android und iOS behaupten.
- Keine Leistungszahlen.
- Website: dadoplayer.netlify.app
- Marke: Navy #12283f, Panel #1b3854, Akzent #91c9ff, Text #edf4ff, Schrift Source Sans 3, Logo `public/d7.svg`.

## Material (`public/shots/`, Übersicht in `frames/assets/assets.jpg`)

Klassisch: `05-classic-1920-home.png` (Windows-Startseite, enthält „Buy me a coffee“ und Versionszeile), `classic-home-tv.png` (TV-Startseite), `classic-live.png` (Senderliste, Vorschau zeigt ein Testbild, EPG), `classic-movies.png` (Kategorien + Posterraster), `classic-series.png`, `classic-series-detail.png` („Leuchtturm“, Staffel, Folgen), `phone-home.png` (Android, klassisch).
Modern (nur für den Vergleichsabschnitt): `01-modern-1920-home.png`, `02-modern-1920-live.png`, `03-modern-1920-movies.png`, `04-modern-1920-series-detail.png`.
Multiview-Illustrationen: `mv1.png`–`mv4.png` (Bergnacht, Mond über Meer, Stadt bei Nacht, Planet über Wüste).
Ton: wird mit `scripts/score.py` synthetisiert (120 BPM, ein Schlag = 15 Frames bei 30 fps), alle Akzente sind frei auf Frames setzbar.

## Was aus v1–v5 bleiben kann

- Remotion-Projekt, Marke, Logo-Intro, Fokusrahmen als „Fernbedienungs“-Sprache, harte Schnitte auf dem Schlag, synchroner Wechsel von Fokus/Titel/Vorschau in Live-TV, Fernseher, der in die Gerätegruppe übergeht, Endkarte steht auf dem Schnitt.
- Ehrlichkeit: „Für deine eigene TV-Playlist“, „LIVE · DEMO“, „Keine Sender enthalten. Eigene Playlist erforderlich.“
