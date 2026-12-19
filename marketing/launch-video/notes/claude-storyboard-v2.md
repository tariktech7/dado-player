# Claude-Storyboard v2 (unabhängig von Codex)

30,0 s, 900 Frames, 120 BPM. Produktszenen 8 Schläge (4 s), Aktionen im Abstand von 2 Schlägen (1 s), damit jede Station steht. Schnitte auf dem Schlag: **60, 180, 300, 405, 525, 645, 795**. Lokale Frames: Szene beginnt 6 Frames vor ihrem Schnitt, Schläge liegen lokal bei 6 + 15k.

Rahmung: Jeder Screenshot erscheint **vollständig** als 16:9-Fenster mit Radius 26 und Lichtkante. 16:9: Breite 1440 (810 hoch), mittig, oben 90. 9:16: Breite 940 (529 hoch), x 70, oben 470; Headline oben y 300, Erklärung unter dem Bild ab y ≈ 1040. Kein Ausschnitt, kein Zoom über 1,04 außer dem Auswahl-Push.

| # | Frames | Bild und Bewegung | Text | Ton |
|---|---|---|---|---|
| 1 Intro | 0–60 | Ring zeichnet sich (0–12), Wortmarke, Zeile ab 6. Leichtes Driften. Überblendung in die Startseite. | Dado Player · Für deine eigene TV-Playlist. | weicher Anstieg, Glocke |
| 2 Einfach | 60–180 | Klassische Startseite (Badge „Buy me a coffee“ und Versionszeile retuschiert) steigt weich auf. Fokus ruht auf Live-TV (lokal 14–51), dann Filme 51, Serien 66, Live-TV 81, Auswahlpuls 96, Push in die Kachel 100–126. | **Einfach.** Live-TV, Filme und Serien aus deiner Playlist. | Klicks 51/66/81, Auswahl 96, Sog |
| 3 Live | 180–300 | Klassische Senderliste, ganzer Screen. Vorschau zeigt Illustrationen statt Testbild, Badge LIVE · DEMO. Fokus springt bei 36, 66, 96; Fokus, Vorschau und Programmfeld (Name, Jetzt, Danach) wechseln im selben Frame. | **Sofort da.** Sender wechseln, Vorschau läuft mit. | Klick je Wechsel |
| 4 Multiview | 300–405 | Die Vorschau löst sich aus dem Live-Screen (Rechteck 1:1 übernommen) und wird linkes Fenster, zweites Fenster gleitet von rechts dazu (12–30). Fokus und Lautsprecher wechseln bei 51 und 81. | **Mehr im Blick.** Zwei Sender gleichzeitig. *Je nach Gerät.* | Klicks 51/81 |
| 5 Tempo | 405–525 | Links groß „Schneller.“ (6) „Effizienter.“ (36). Rechts klassische Startseite, Fokus auf Filme (18), bei 36 Wechsel in den klassischen Filmkatalog, Poster-Fokus 66, 96. Rust-Zeile ab 56. | Schneller. Effizienter. · Nativ gebaut. Mit einem Rust-Kern für Windows, Android und iOS. | Wort-Schläge 6/36 |
| 6 Dein Stil | 525–645 | Ein Fenster, darin Klassisch und Modern übereinander. Ein heller Trennstrich mit Griff fährt von rechts in die Mitte (21–40, SOFT), Etiketten „Klassisch“ / „Modern“ blenden ein. Bei 66–84 fährt er nach links (nur Modern), bei 96–114 zurück auf 50 %. | **Dein Stil.** Klassisch oder modern. Wie es dir gefällt. | Whoosh je Fahrt |
| 7 TV → überall | 645–795 | Fernseher groß mit klassischer TV-Startseite, Wechsel zu Filmen (36) und Serie (66) auf dem Schlag. Ab 81 fährt der TV zurück in die Gruppe, Laptop und Android-Handy kommen dazu (87–110). Titel wechselt von „Am Fernseher.“ zu „Überall.“ bei 84, Plattformzeile ab 96. | **Am Fernseher.** Samsung, LG, Google TV und Fire TV. → **Überall.** Windows · Android · iPhone & iPad · Google TV · Fire TV · Samsung · LG | Ticks 36/66, Swell 81 |
| 8 Endkarte | 795–900 | Harter Schnitt, Karte steht sofort. | Dado Player · Live-TV, Filme und Serien. Einfach abspielen. · dadoplayer.netlify.app · **7 Tage kostenlos testen** · Keine Sender enthalten. Eigene Playlist erforderlich. | Schlussakkord |

Warum ruhiger: Jede Fokusstation steht 1 s, jede Headline mindestens 3 s, die Erklärzeilen 2,5 s. Die 23-s-Fassung hatte Stationen von 0,5 s.

Risiken: Testbild in der Live-Vorschau → Illustration + LIVE · DEMO. „Buy me a coffee“ → retuschieren. Hochformat-Schrift → Erklärzeilen 50 px, keine Zeile unter 40 px. Zwei „Schneller.“ → Live-Szene heißt „Sofort da.“.
