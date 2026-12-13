# Gemeinsame Aufgaben

Codex und Claude nutzen diese Datei als Übergabe. Zu Beginn den Auftrag und den aktuellen Git-Stand prüfen. Pro Auftrag genügen Ziel, überprüfte Teilaufgaben und der nächste konkrete Schritt. Datum, Branch und Beleg helfen beim Weiterarbeiten. Ein Häkchen steht für eine tatsächlich erledigte Teilaufgabe. Veröffentlichungen zählen erst nach Prüfung der öffentlichen Ausgabe.

## In Arbeit


### Multiview · Tonwechsel lädt laufenden Sender neu · Claude

- [ ] In der 2er-Ansicht zwei funktionierende Live-Sender bis zur laufenden Wiedergabe laden. Ohne Vollbild mit OK den Ton von Fenster 1 auf 2 und zurück schalten, auch mehrmals hintereinander. Tariks Beobachtung nach Beta 8: kurze bis mehrsekündige Hänger und ein Sender lädt neu. TV-Modell und Engine der Reproduktion festhalten.
- [ ] Samsung Tizen als Erstes untersuchen. `SmartTV/client/src/multiview-samsung.tsx` und `multiview.tsx`: Audioübergabe und Player-Lebenszyklus voneinander trennen. Prüfen, ob AVPlay beim Audio-Wechsel selbst stockt oder der Stall-Watchdog bzw. Buffering-Callback einen Neustart auslöst. Den HTML-Pfad für ältere Tizen und die mobilen/nativen Pfade als Vergleich nutzen.
- [ ] Regression prüfen. Bei zwei laufenden Sendern ändert OK nur die Tonquelle. Beide Bilder laufen weiter, der Stream wird nicht neu geöffnet, keine Ladeanzeige und keine längere Stille. Ein echter Streamausfall bleibt erkennbar. Simulation und Test auf einem echten Samsung getrennt ausweisen.
- [x] Kandidat `5e47beb` im separaten Branch. Codex reproduzierte zusätzliche Player-Starts mit dem alten Code und prüfte den Kandidaten dreimal gegen dieselbe 3,5-s-AVPlay-Pause. Der Code schützt vor einem vorschnellen Reconnect, ist noch kein Beleg für nahtlosen Ton.
- [ ] Neuer Hardware-Befund von Tarik: Beim Wechsel der Tonquelle springt der gewählte Sender exakt zu der Stelle zurück, an der er ursprünglich gestartet wurde. Bei laufenden Streams müssen Bild und Ton ab der aktuellen Stelle weiterlaufen. Je Fenster Zeit und API-Ereignisse vor und nach dem OK vergleichen. Unterscheiden, ob die App `open` auslöst oder AVPlay intern zurückspringt. Keine selbst ausgelösten Seeks als Standard für Live-TV.
- Stand `fix/claude-multiview-audio`. Die Kamera-Beta 9 enthält den Kandidaten nicht. Nächster Schritt: Zeitkontinuität ausdrücklich testen und Ursache des Sprungs auf Samsung-Hardware belegen.

### Multiview · TV wird bei laufendem Bild inaktiv · Claude

- [ ] Hardware: Zwei Live-Sender im Raster laufen lassen und jede Eingabe für das vom TV konfigurierte Leerlauffenster unterlassen. Festhalten, ob Bildschirmschoner, Ambient-Modus oder echter Standby (Samsung-Hinweis „Automatisch ausschalten“) auftritt, mit TV-Modell und Tizen-Version.
- [x] Quellcodeanalyse 13.12.2026, Branch `fix/claude-multiview-standby`. Befunde: (1) `AppCommon.setScreenSaver` wurde nur einmal beim Start des Schutzes gesendet, der Fehler-Callback war leer. Lehnte der TV ab, blieb der Leerlauftimer für die ganze Sitzung aktiv. (2) Nach dem Wiederöffnen von AVPlay- oder Video-Kacheln (Reconnect, Rückkehr aus dem Vollbild) wurde der Zustand nicht erneut gesendet. (3) Der Schutz hing an `audible !== null`, also an der Auswahl statt an echter Wiedergabe. Ein ausgefallener Sender hielt den Bildschirm wach. Audio-Wechsel, Vollbild und Overlay heben den Schutz nicht auf. Visibility gibt korrekt frei.
- [x] Fix: `platform.ts` wiederholt abgelehnte AppCommon-Anfragen bis zu 3× im Sekundenabstand, solange der Zustand noch gewünscht ist. Neu ist `refreshScreenAwake()`, die Freigabe ist idempotent. Kacheln melden `loading/ready/failed` an `multiview.tsx`. Der Schutz gilt, solange mindestens eine Kachel spielt oder sich nach Wiedergabe neu verbindet. Bei jeder erneut gestarteten Kachel wird der Zustand neu gesendet. Freigabe beim Schließen, wenn alle Kacheln ausgefallen sind, und im Hintergrund.
- [x] Abgrenzung: Gesteuert wird nur der Bildschirmschoner (Display-Idle) über AppCommon bzw. die Google-TV-Bridge. Geräte-Abschaltung durch „Automatisch ausschalten“/Eco-Timer bleibt eine Nutzereinstellung und wird nicht umgangen. `tizen.power` ist bewusst nicht verwendet. Samsung schreibt für TV AppCommon vor, die Nutzung bräuchte das Privileg `http://tizen.org/privilege/power` in `config.xml`, und das kommt nur über eine Paketneuinstallation, nicht über das signierte Webupdate (`boot.ts`). LG webOS ist unverändert.
- [x] Regressionstest `multiview keeps the screen awake only while a tile plays …` in `SmartTV/client/tests/ui/app.spec.ts`: Bei ausgefallenem Stream wird kein OFF gesendet. Ein abgelehntes OFF wird wiederholt. Schließen setzt ON. Der bestehende Samsung-Multiview-Test deckt Hintergrund und Vollbild-Rückkehr ab. Claude hat die Tests nicht ausgeführt (keine Shell in dieser Sitzung).
- [x] Codex-Review umgesetzt: Veraltete AppCommon-Callbacks werden ignoriert. Jede Anfrage bekommt eine Nummer, nur die neueste darf Retry-Zähler und -Timer setzen. Ein neuer Wunschzustand setzt das Budget zurück. Ein Retry sendet nie einen überholten Zustand, sondern den aktuellen. Test `stale AppCommon callbacks do not drive screensaver retries` deckt OFF → ON (Hintergrund) → OFF, späte Fehler und das Retry-Limit ab. Reconnect-Prüfung: Der HTML-Pfad ist begrenzt (Watchdog, max. 2 Versuche). Im AVPlay-Pfad hatte ein Reconnect, der im Hintergrund gestartet wurde, nach der Rückkehr keinen Watchdog. Ein hängendes `prepareAsync` hätte die Kachel dann dauerhaft auf „loading“ gelassen und den TV wach gehalten. Behoben in `multiview-samsung.tsx` (Watchdog bei Rückkehr nachrüsten). Tests nicht ausgeführt, in dieser Sitzung gab es keine Shell.
- Nächster Schritt: Codex prüft Diff, `tsc`, UI-Tests und Builds. Danach Hardware-Abnahme auf Samsung: Ergebnis aus Punkt 1, zusätzlich Reconnect und Vollbild-Rückkehr ohne Eingabe. Steht der TV trotz Fix nach der Zeit von „Automatisch ausschalten“ ab, ist das die Nutzereinstellung und kein App-Fehler.

### Multiview-Tonwechsel und Gerätesync im Release · 13.12.2026 · Codex

- [x] Samsung-Tonwechsel mit einmaliger Audioübergabe und kurzem Wiederholungsversuch im Browser geprüft. Beide Streams bleiben geöffnet.
- [x] Gerätesync in den Release-Branch übernommen. Worker-Tests und UI-Test für Opt-in und Wiedergabefortschritt bestanden.
- [x] Cloudflare-Migrationen und Worker veröffentlicht. Kopplung, Bestätigung und Übertragung eines Folgenfortschritts produktiv mit zwei synthetischen Geräten geprüft und Testgeräte entfernt.
- [x] Signierte TV-Webupdates für modern und legacy auf Build 52 veröffentlicht und öffentlich geprüft.
- [x] Beta 7 mit sieben geprüften GitHub-Paketen veröffentlicht.
- Quelle `900ce79`, Builds 47/80/73/52. [Beta 7](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.7)

### Hardware-Abnahme für Beta 7

- [ ] Tonwechsel auf Samsung und Kopplung zwischen zwei physischen Geräten prüfen.

## Zurückgestellt

- Store-Veröffentlichungen, einschließlich der Prüfung, welche Voraussetzungen und Kontobestätigungen noch offen sind. GitHub-Verteilung bleibt der separate Releaseweg.
- Wiedergabe-Abnahme für Beta 6 auf echten TVs und Handys steht aus. Für Installationen auf Nutzers Hardware gilt die aktuelle Anweisung im Auftrag.

## Erledigt

### Beta 9 · QR-Kamerazoom · Codex

- [x] Nativen Zoomregler im QR-Scanner unter Android und iOS ergänzt.
- [x] Alle sieben Pakete, signierte TV-Updates und AltStore geprüft. Windows 49, Android/Google TV 82, iOS 75, TV 54. Quelle `d88a1e0`. [GitHub-Beta](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.9)
- [ ] QR-Erkennung und Zoombereich auf echten Android- und iOS-Geräten abnehmen.

### Claude und Codex · Direkte Übergabe

- [x] Claude-CLI angemeldet und Multiview-Auftrag im separaten Worktree ausgeführt. Claude-Chat **GPT Work** im Arbeitsbereich **dado-player** mit Statusbericht angelegt und in der Desktop-App geprüft.
- [x] Eigenständige Codex-CLI und MXC geprüft. Lesender Codex-Aufruf über `scripts/codex-handoff.ps1` konnte den Arbeitszweig und die Aufgabenliste lesen. Rückweg ohne GUI im Projekthandbuch beschrieben.

### Website, DadoPay, Dado Connect und Verwaltung neu gestaltet · 13.12.2026 · Claude · `feature/web-refresh`

- [x] Website-Quelle erstmals im Repo unter `website/`. Startseite, Downloads mit Wahl zwischen Stabil und Beta sowie Rechtstexte in acht Sprachen. Die Anschrift bleibt lokal.
- [x] Gemeinsame Gestaltung in `shared/brand.mjs` und `shared/admin-shell.mjs` für DadoPay, Dado Connect und die drei Verwaltungsseiten.
- [x] Fehler behoben: unlesbare und außerhalb des Bildes angezeigte Meldungen in Connect, Verbindungsfehler als Abmeldung gedeutet, abgebrochene Statusabfrage in DadoPay, Eingabe von Geräte-IDs ohne Trennzeichen.
- [x] Browserabläufe mit simulierten Diensten sowie Connect- und Lizenztests geprüft. Server-Logik und Datenbank unverändert.
- [x] Netlify, DadoPay, Dado Connect und Verwaltung veröffentlicht und öffentlich geprüft. DadoPay bleibt im Testbetrieb.

### Beta 8 · Mobiles Gerätesync-Menü · 13.12.2026 · Codex

- [x] Claudes Cleanup aus `abcf83d` übernommen und mitgebaut.
- [x] Geräteverwaltung und Kopplung an die verfügbare Breite angepasst. Fokussierte Felder und neue QR-Karten werden ins Sichtfeld gescrollt.
- [x] Vollständige Classic- und Modern-Ansicht bei 640 × 300 und 740 × 360 Punkten geprüft. Die Kopplungsaktionen sind im sichtbaren Bereich oder per vertikalem Scrollen erreichbar.
- [x] Sieben GitHub-Pakete, beide signierten TV-Updates und AltStore geprüft. Windows 48, Android/Google TV 81, iOS 74 und TV 53. Quellstand `45319f0`. [GitHub-Beta](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.8)
- [ ] QR-Kamera und Tastatur auf echten Android- und iOS-Geräten abnehmen.

### GitHub-Auftritt und Aufräumen · 13.12.2026 · Claude

- [x] README mit Banner, neuen Screenshots der Oberfläche und direkten Paketlinks neu gestaltet. `scripts/release_version.py` hält die Paketlinks mit der Version aktuell.
- [x] Doku-Übersicht unter `docs/README.md`, Issue-Vorlagen und Sicherheitskontakt ergänzt. Veraltete Angaben zu LG und Android TV korrigiert.
- [x] Drei Clippy-Fehler in `device_sync.rs` und `settings.rs` behoben. Sie ließen „Rust QA Gates“ scheitern und blockierten die Windows-Menüprüfung. Ein abgeschlossener Sync löscht jetzt eine frühere Fehlermeldung.
- [x] Ungenutzten TV-Code und 14 CSS-Regeln entfernt. Gelöscht sind außerdem alte QA-Skripte unter `probe/`, `windows/publish-portable.ps1`, `scripts/publish_beta.py`, `setup_env.bat` und der doppelte Samsung-Plan. Startdateien für Demo und Emulator liegen unter `scripts/dev/`.
- [x] Geprüft: Rust-Format, Clippy, 120 Tests und Windows-Menüaudit. TV-Client mit 47 Unit-Tests und Browsertests für modern und 2019. Dado Connect mit 16 Tests.
- Die Codeänderungen sind noch in keinem Release und kommen mit der nächsten Version.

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
