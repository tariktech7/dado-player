Du bist ein strenger Creative Director (Apple-Produktfilme) und Motion Designer. Prüfe Version 5 (Endkandidat, auf 23 s gekürzt) des Dado-Player-Videos. Tarik: maximal 30 s, kürzer ist gut, wenn es sich sonst zieht; Hauptsache frische Animationen, Inhalt passend zur Musik, alles vernünftig repräsentiert. Laufzeit jetzt 23,0 s (690 Frames, Schnitte 60, 150, 240, 330, 420, 510, 585). Deine Kritik an v4 steht in notes/codex-review-v4.md, Claudes Entscheidungen in notes/critique-exchange-v4.md. Bewerte, ob v5 veröffentlichungsreif ist, und nenne höchstens 5 Änderungen, die den Film sichtbar verbessern und in 30 Minuten umsetzbar sind. Melde ausdrücklich, wenn etwas falsch, abgeschnitten oder irreführend ist. Tariks Wörter „Schneller.“ und „Effizienter.“ sind gesetzt. Die Schnittbögen zeigen je 8 Frames ab 8 Frames vor der Schnittmitte. Prüfe
unabhängig und ohne Rücksicht. Kontext: notes/brief.md und notes/storyboard.md. Der Code liegt in src/Film.tsx
(Remotion, 30 fps, 690 Frames), der Ton wird von scripts/score.py synthetisiert.

Angehängt sind Kontaktbögen: Zeitleiste alle 0,5 s für 16:9 und 9:16, Bildfolgen um jeden Schnitt
(jeder 2. Frame) und ein Spektrogramm mit Pegelkurve des Tons.

Bewerte konkret und mit Zeitangabe:
1. Gesamteindruck 1–10 und was fehlt, damit es wie ein Apple-Film wirkt.
2. Lesbarkeit: Textgrößen, Kontrast, Zeit zum Lesen, sichere Zonen für Reels/TikTok im 9:16.
3. Komposition je Szene in beiden Formaten (Leerraum, Ränder, abgeschnittene Inhalte, Gewicht).
4. Bewegung und Übergänge (Rhythmus, Easing, Sprünge, Unruhe).
5. Botschaft für die breite Masse: Verständlich? Schneller/Effizienter klar? Irreführendes?
6. Ton: Dynamik, Aufbau, Passung zu den Schnitten (nur aus dem Spektrogramm ableitbar).
7. Eine priorisierte Liste mit höchstens 12 konkreten Änderungen, jeweils mit Ort im Code
   (Komponente/Wert in src/Film.tsx oder scripts/score.py) und dem neuen Wert.

Antworte auf Deutsch als Markdown. Schreibe keine Dateien.
