# Gemeinsamer Plan v6 (Claude + Codex)

Grundlage: [brief-v2.md](brief-v2.md), [claude-storyboard-v2.md](claude-storyboard-v2.md), [codex-storyboard-v2.md](codex-storyboard-v2.md), [Claudes Kritik](claude-critique-of-codex-storyboard-v2.md), [Codex' Kritik und Mischplan](codex-storyboard-exchange-v2.md).

**29,5 s · 885 Frames · 30 fps · 120 BPM.** Alle Schnitte hart und auf dem Schlag: **60, 165, 270, 375, 510, 630, 765**. Lokale Frames zählen ab dem Schnitt. Aktionen liegen auf dem 15-Frame-Raster und sind mindestens 1 s auseinander. Jeder UI-Screen erscheint **vollständig** im 16:9-Fenster; kein Push in Screens, kein Ausschnitt.

| # | Frames | Aktionen (lokal) | Text | Rahmung 16:9 | Rahmung 9:16 |
|---|---|---|---|---|---|
| 1 Marke | 0–60 | 0 Ring zeichnet sich in 12 Frames, Name steht; 15 Playlist-Zeile | Dado Player · Für deine eigene TV-Playlist. | zentriert | Gruppe um y 700 |
| 2 Bibliothek | 60–165 | 0 `classic-home.png`, Fokus auf Filme; 30 Fokus gleitet zu Live-TV; 75 Bestätigungspuls | **Einfach.** Live-TV, Filme und Serien aus deiner Playlist. · klein: Keine Sender enthalten. | Screen 1248×702 @ 336/150, Text unten | Screen 904×508 @ 88/470, Headline y 270, Text ab 1010 |
| 3 Live-TV | 165–270 | 0 Dado News 24 (Vorschau `mv2`); 45 Fokus, Vorschau, Programmfeld und große Unterzeile wechseln im selben Frame auf Arena Sport HD (`mv4`) | **Live-TV.** Badge LIVE · DEMO · groß: Dado News 24 / Jetzt: Abendjournal → Arena Sport HD / Jetzt: Fußball live | Screen 1248×702 @ 336/130, Sender + Jetzt-Zeile darunter | Screen 904×508, Sender + Jetzt ab 1010 |
| 4 Zwei Sender | 270–375 | 0 orange Vorschau startet exakt im Vorschau-Rechteck und fährt (15 Frames, INOUT) ins erste Fenster; 15 Mondfenster kommt dazu (12 Frames); 60 Fokus + Lautsprecher wechseln | **Mehr im Blick.** Zwei Sender gleichzeitig. Je nach Gerät. · Namen unter den Fenstern | Fenster 840×473 nebeneinander | Fenster 704×396 übereinander |
| 5 Dein Stil | 375–510 | 0 Klassisch allein (voll); 30 Klassisch fährt als Ganzes auf seine Vergleichsposition, Modern kommt als vollständiger Screen dazu (15 Frames); ab 45 3 s Ruhe; 75 Auswahlrahmen auf Klassisch, 105 auf Modern | **Wähle deinen Stil.** Labels: Klassisch · Modern | je 840×473 nebeneinander | je 760×428 übereinander |
| 6 Tempo | 510–630 | 0 klassische Startseite, Fokus auf Filme, „Schneller.“; 45 Klick öffnet den klassischen Filmkatalog, „Effizienter.“ kommt dazu, Rust-Zeile; 75 Fokus auf das erste Poster | **Schneller. Effizienter.** · Nativ gebaut. Mit einem Rust-Kern für Windows, Android und iOS. | Wörter links, Screen 1120×630 rechts | Wörter oben, Screen 904×508, Rust darunter |
| 7 TV → Geräte | 630–765 | 0 TV mit `classic-home-tv.png`; 30 Wechsel zu `classic-series-detail.png`; 60 TV fährt in die Gruppe; 75 Laptop und Handy kommen dazu, Headline wechselt | **Am Fernseher.** Samsung · LG · Google TV · Fire TV → **Überall.** + Windows · Android · iPhone & iPad | TV solo 1240 breit; Gruppe ohne Überdeckung der Displays | TV solo 904; Gruppe gestapelt |
| 8 Endkarte | 765–885 | 0 Karte steht vollständig; Glow baut sich auf | Logo · **Dado Player** · **7 Tage kostenlos testen** · dadoplayer.netlify.app | zentriert | zentriert |

## Entscheidungen aus der Diskussion

- **Vergleich als Gegenüberstellung** zweier ganzer Screens (Codex), kein Wischregler (Claude zurückgezogen: halbe Screens).
- **Eine Aktion bis zwei Aktionen pro Szene** (Codex), aber jede Szene hat sichtbare Bewegung (Claude): Fokusweg in der Bibliothek, Auswahlrahmen im Vergleich, TV-Screenwechsel.
- **Kein Push in die Kachel**: er beschneidet den Screen.
- **Headline-Kette** (Claude): Einfach. · Live-TV. · Mehr im Blick. · Wähle deinen Stil. · Schneller. Effizienter. · Am Fernseher. · Überall. Kein doppeltes „Schneller.“, kein „Sofort da.“ (klingt nach Ladezeitversprechen, Codex).
- **Endkarte**: Codex wollte nur „7 Tage kostenlos testen“. Claude behält Logo, Name und URL, weil ein Werbefilm ohne Absender und Ziel nicht funktioniert; das Angebot ist die größte Zeile nach dem Namen. Hinweis „Keine Sender enthalten“ steht schon in der Bibliothek.
- **Große Filmtypografie** für Sendernamen und Programm im Hochformat (Codex).
