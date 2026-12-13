# Gemeinsame Aufgaben

Codex und Claude nutzen diese Datei als Übergabe. Zu Beginn den Auftrag und den aktuellen Git-Stand prüfen. Pro Auftrag genügen Ziel, überprüfte Teilaufgaben und der nächste konkrete Schritt. Datum, Branch und Beleg helfen beim Weiterarbeiten. Ein Häkchen steht für eine tatsächlich erledigte Teilaufgabe. Veröffentlichungen zählen erst nach Prüfung der öffentlichen Ausgabe.

## In Arbeit

### Multiview-Tonwechsel und Gerätesync im Release · 13.12.2026 · Codex

- [x] Samsung-Tonwechsel mit einmaliger Audioübergabe und kurzem Wiederholungsversuch im Browser geprüft. Beide Streams bleiben geöffnet.
- [x] Gerätesync in den Release-Branch übernommen. Worker-Tests und UI-Test für Opt-in und Wiedergabefortschritt bestanden.
- [ ] Cloudflare-Migrationen und Worker veröffentlichen.
- [ ] Beta 7 bauen, bereitstellen und öffentliche Pakete verifizieren.
- Stand `release/v1.0.0-beta.7`. Beta 6 enthält den separaten Sync-Branch noch nicht.

### Gerätesynchronisierung · Feature-Branch · noch ohne öffentliche Freigabe

- [x] Opt-in, Codes/QR, Gerätenamen, Favoriten und Wiedergabefortschritt, aktives Gerät und fünf Zwischenstände pro UTC-Tag implementiert. Backend und TV-Simulation geprüft. Android- und iOS-Pakete gebaut.
- [ ] Abnahme mit echten Handys und TVs. Branch mit aktuellem `main` zusammenführen, verifizieren und Cloudflare- sowie App-Freigabe gemeinsam vornehmen.
- Stand `4397a8b` auf [feature/device-sync](https://github.com/tariktech7/dado-player/tree/feature/device-sync). Details im dortigen `connect/README.md`. Öffentliche Worker- und App-Stände getrennt prüfen.

## Zurückgestellt

- Store-Veröffentlichungen, einschließlich der Prüfung, welche Voraussetzungen und Kontobestätigungen noch offen sind. GitHub-Verteilung bleibt der separate Releaseweg.
- Wiedergabe-Abnahme für Beta 6 auf echten TVs und Handys steht aus. Für Installationen auf Nutzers Hardware gilt die aktuelle Anweisung im Auftrag.

## Erledigt

### Gemeinsame Übergaben für Claude und Codex · 13.12.2026

- [x] Automatische Einstiegsdateien, Funktionskarte und gemeinsame Checkliste im Projekt eingerichtet und ihre lokalen Links geprüft.
- [x] Den Projektordner in Claude Code ausgewählt. Relevante Projektentscheidungen aus dem Dado-Player-Verlauf in Claudes Gedächtnis importiert und die gespeicherten Dado-Player-Einträge geprüft.

### Beta 6 · Live-TV und Multiview · 13.12.2026

- [x] Hintergrund von „Alle Sender“ unter die moderne Kopfzeile begrenzt.
- [x] Wechsel ins Vollbild und sofortigen Neustart der verdeckten Streams beim Zurückgehen umgesetzt. Samsung öffnet direkt zwei Fenster.
- [x] Stillstanderkennung im laufenden Live-TV auf etwa zwei Sekunden gebracht und für Windows, Android, iOS und den gemeinsamen TV-Client eingebaut.
- [x] Native Windows-Tests, Startprüfung der Portable und gezielte TV-Browsertests für modern und legacy ausgeführt. TV-Paketparität geprüft.
- [x] Sieben Installationspakete, beide signierten TV-Webupdates und die AltStore-Quelle öffentlich verifiziert. Builds Windows 46, Android/Google TV 79, iOS 72, Samsung/LG 51. Quelle `4fb723e`. [GitHub-Beta](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.6) · [Signierte TV-Pakete](https://github.com/tariktech7/dado-player/commit/2db9a4507835bcacbac1ef903fa357c021f7ab63)

### Beta 5 und TV-Hotfix · 12.12.2026

- [x] Direkter signierter Updatepfad, Multiview-Kopfleiste, Samsung-Zweierlimit, Bildschirmschoner und Senderauswahl bei Streamausfall. [Beta 5](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.5) · [TV-Build 50](https://github.com/tariktech7/dado-player/commit/d2e443dc5b50a5860ab8367f3e40cca52e706349)

## Vorlage für neue Aufträge

```markdown
### Kurzer Auftragstitel · Datum · Bearbeiter und Branch

- [ ] Erster überprüfbarer Schritt.
- [ ] Zweiter überprüfbarer Schritt.
- Stand und nächster Schritt in einer Zeile, bei Bedarf mit Commit oder Link.
```
