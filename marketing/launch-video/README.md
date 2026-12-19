# Dado Player · Launch-Video

29,5-Sekunden-Produktfilm (Fassung v8) in zwei Fassungen aus demselben Code: 16:9 (1920×1080) für YouTube, Website und PC, 9:16 (1080×1920) für Reels, TikTok, Shorts und Status.

Gebaut mit [Remotion](https://www.remotion.dev/) (React rendert jeden Frame, Ausgabe als MP4). Das ist der Weg, den die meisten auf X für „Videos komplett mit Claude Code“ zeigen; daneben verbreitet sind HeyGens HyperFrames (HTML → MP4) und GSAP-Timelines. Der Ton wird von einem eigenen Python-Skript synthetisiert, es gibt keine fremden Samples.

## Bauen

```powershell
npm install
python scripts/score.py public/audio/score.wav
npm run render:landscape
npm run render:portrait
```

Vorschau im Browser: `npm run studio`. Kontrollbilder: `node scripts/stills.mjs frames/x "40,120,300"`, Prüfbögen aus einem Video: `bash scripts/review_frames.sh out/datei.mp4 frames/v L`.

## Aufbau

- `src/Film.tsx`: alle Szenen, Schnittplan `S`, harte Schnitte `CUTS` (60, 165, 270, 375, 510, 630, 765; Raster 120 BPM). 9:16 hält Text in der sicheren Zone x 65–1015, y 269–1248. `src/FilmV5.tsx` ist die alte 23-s-Fassung und wird nicht gerendert.
- `scripts/score.py`: Musikbett, Schläge, Klicks und Riser, synchron zu `CUTS`, Klick- und Wortzeiten.
- `public/shots/`: Store-Screenshots mit erfundenen Sendern und Titeln.
- `notes/`: Briefing (`brief-v2.md`), gemeinsamer Plan (`storyboard-v6.md`), Kritiken von Claude und Codex und der Abgleich je Runde (`critique-exchange-v6.md`).
