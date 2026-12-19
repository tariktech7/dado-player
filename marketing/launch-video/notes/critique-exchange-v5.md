# Kritikaustausch v5 → Endfassung

Grundlage: [codex-review-v5.md](codex-review-v5.md) (7,5/10, 16:9 8/10, 9:16 7/10) und Claudes Prüfung der Schnittbögen in `frames/v5`.

Claude: Alle sieben Schnitte sind sauber, kein Doppelbild, kein Schwarzbild. Der Fernseher geht in beiden Formaten nahtlos in die Gerätegruppe über. Die Länge von 23 s trägt.

| Codex v5 | Entscheidung |
|---|---|
| 1 · Handy zeigt zugeschnittenen Desktop-Screenshot | **Übernommen, besser gelöst.** Statt Logo zeigt das Handy jetzt den echten Android-Startbildschirm aus dem Play-Store-Eintrag (`public/shots/phone-home.png`, aus `Releases/Tests/Play/listing/phone-01-home.png`, Profilname und Versionszeile entfernt). |
| 2 · Orange Kachel springt beim Schnitt ins Multiview | **Übernommen.** Die Kachel startet bei lokal 6 exakt auf dem Rechteck der Live-Vorschau und fährt bis 18 mit `INOUT` in ihre Zelle. Übrige Kacheln ab 12/15/18. Hochformat-Raster `ox=90`, rechte Kante bei x=920. |
| 3 · Rust-Zeile durch Bedienweg ersetzen | **Abgelehnt.** Die Rust-Botschaft ist Tariks Vorgabe. |
| 4 · Senderliste wirkt wie enthaltenes Angebot | **Übernommen.** Badge „LIVE · DEMO“, 28 px. |
| 5 · Endkarte über Reveal-Maske kurz angeschnitten | **Übernommen.** Ab lokal 6 steht die ganze Karte, nur ein leichtes Setzen (8 px) und der Glow bauen sich auf. |
| Ton: mittlere Schnitte wenig abgestuft | Nicht geändert. Bei 3 s pro Szene trägt der gleichmäßige Puls; die Akzente liegen auf jedem Schnitt. |
