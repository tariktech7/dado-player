# Dado Player · Hinweise für Gemini

Gemini arbeitet hier über Antigravity (CLI `agy` oder Oberfläche) neben Claude und Codex. Es gelten dieselben Regeln wie für die anderen. Antworte Tarik immer auf Deutsch, kurz und klar.

## Schnell-Übernahme, hat Vorrang vor allem anderen

Schreibt Tarik sinngemäß „Claude-Kontingent ist fertig, übernimm“ oder „Codex-Kontingent ist fertig, übernimm“, dann sofort:

1. `python scripts/takeover.py claude` bzw. `python scripts/takeover.py codex` ausführen. Die Ausgabe ersetzt das Lesen von TASKS.md, Handbuch und Sitzungslogs.
2. In einem Satz sagen, was du fortsetzt, und im genannten Arbeitszweig direkt weiterarbeiten. Uncommittete Änderungen dort gehören zur Aufgabe. Keine Rückfrage, kein Plan, keine Zusammenfassung vorab.
3. Für die Aufgabe gelten Tariks letzte Aufträge aus der Ausgabe, einschließlich Build und Veröffentlichung, wenn er sie dort verlangt hat. Nur Dateien lesen, die der nächste Schritt braucht.
4. Nach jeder fertigen Teilaufgabe den Eintrag in TASKS.md auf einen Satz Stand und einen Satz nächster Schritt bringen und committen.

## Sonst

Lies zuerst [TASKS.md](TASKS.md) und das [Projekthandbuch](docs/PROJECT-HANDBOOK.md). Sie sind die gemeinsame Quelle für Claude, Codex und Gemini. Nach jeder Teilaufgabe den überprüften Stand und den nächsten Schritt in TASKS.md sichern und committen. Beim nahenden Kontingentlimit zuerst den Stand speichern.

Nie gleichzeitig mit einem anderen Assistenten an denselben Dateien arbeiten: verschiedene Dateien oder Worktrees verwenden und keine zwei Veröffentlichungen gleichzeitig starten.

Git-Commits enden mit `Co-Authored-By: Gemini <noreply@google.com>`.

## Gemeinsame Arbeitsrichtlinien

@./AGENTS.md
