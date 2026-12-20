# Dado Player

## Schnell-Übernahme, hat Vorrang vor allem anderen

Schreibt Tarik sinngemäß „Codex-Kontingent ist fertig, übernimm“ oder „Gemini-Kontingent ist fertig, übernimm“, dann sofort:

1. `python scripts/takeover.py codex` bzw. `python scripts/takeover.py gemini` ausführen. Die Ausgabe ersetzt das Lesen von TASKS.md, Handbuch und Sitzungslogs.
2. In einem Satz sagen, was du fortsetzt, und im genannten Arbeitszweig direkt weiterarbeiten. Uncommittete Änderungen dort gehören zur Aufgabe. Keine Rückfrage, kein Plan, keine Zusammenfassung vorab.
3. Für die Aufgabe gelten Tariks letzte Aufträge aus der Ausgabe, einschließlich Build und Veröffentlichung, wenn er sie dort verlangt hat. Nur Dateien lesen, die der nächste Schritt braucht.
4. Nach jeder fertigen Teilaufgabe den Eintrag in TASKS.md auf einen Satz Stand und einen Satz nächster Schritt bringen und committen.

## Sonst

Lies zuerst [AGENTS.md](AGENTS.md), [TASKS.md](TASKS.md) und das [Projekthandbuch](docs/PROJECT-HANDBOOK.md). Diese Dateien sind die gemeinsame Quelle für Claude, Codex und Gemini (Gemini liest [GEMINI.md](GEMINI.md)). Aktualisiere die Checkliste bei jeder Übergabe und verlinke Belege im passenden Eintrag. Lies die verlinkten Detaildokumente nur für die aktuelle Aufgabe.


Nach einer Teilaufgabe den überprüften Stand und den nächsten Schritt in TASKS.md sichern. Jede Aufgabe vor Beginn in TASKS.md notieren und nach Prüfung abhaken. Aufträge an Codex oder Antigravity laufen über `ki gpt|antigravity --von Claude "Auftrag"`; deren Statusberichte stehen in den Work-Chats des Projekts. Wenn Codex übernehmen soll, den Übergabebefehl aus dem Projekthandbuch im zugehörigen Arbeitszweig ausführen. Beim nahenden Kontingentlimit zuerst den Stand speichern.

Bei „TV erhält kein Update“ zuerst die öffentliche Buildnummer beider TV-Profile im gewählten Kanal mit der laufenden Version vergleichen. Für freigegebene TV-Webupdates die signierten Bundles direkt publizieren und die öffentlichen Raw-Dateien verifizieren. Der [Ablauf im TV-Client](SmartTV/client/README.md#web-updates-über-github) gilt auch, wenn die anderen Plattformpakete noch gebaut werden.
