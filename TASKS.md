# Gemeinsame Aufgaben

Codex und Claude nutzen diese Datei als Übergabe. Zu Beginn den Auftrag und den aktuellen Git-Stand prüfen. Pro Auftrag genügen Ziel, überprüfte Teilaufgaben und der nächste konkrete Schritt. Datum, Branch und Beleg helfen beim Weiterarbeiten. Ein Häkchen steht für eine tatsächlich erledigte Teilaufgabe. Veröffentlichungen zählen erst nach Prüfung der öffentlichen Ausgabe.

## In Arbeit


### Multiview · Tonwechsel lädt laufenden Sender neu · Claude

- [ ] In der 2er-Ansicht zwei funktionierende Live-Sender bis zur laufenden Wiedergabe laden. Ohne Vollbild mit OK den Ton von Fenster 1 auf 2 und zurück schalten, auch mehrmals hintereinander. Tariks Beobachtung nach Beta 8: kurze bis mehrsekündige Hänger und ein Sender lädt neu. TV-Modell und Engine der Reproduktion festhalten.
- [ ] Samsung Tizen als Erstes untersuchen. `SmartTV/client/src/multiview-samsung.tsx` und `multiview.tsx`: Audioübergabe und Player-Lebenszyklus voneinander trennen. Prüfen, ob AVPlay beim Audio-Wechsel selbst stockt oder der Stall-Watchdog bzw. Buffering-Callback einen Neustart auslöst. Den HTML-Pfad für ältere Tizen und die mobilen/nativen Pfade als Vergleich nutzen.
- [ ] Regression prüfen. Bei zwei laufenden Sendern ändert OK nur die Tonquelle. Beide Bilder laufen weiter, der Stream wird nicht neu geöffnet, keine Ladeanzeige und keine längere Stille. Ein echter Streamausfall bleibt erkennbar. Simulation und Test auf einem echten Samsung getrennt ausweisen.
- Stand `fix/claude-multiview-audio`. Beta 7 reduzierte den AVPlay-Wechsel auf einen Audio-Aufruf. Die Simulation war grün, der Fehler bleibt auf dem Gerät. Nächster Schritt: tatsächliche AVPlay-Ereignisse und Ursache des Reconnects erfassen. Release erst nach Rückmeldung und Codex-Review.
- 13.12.2026 Claude, Quellanalyse: Wahrscheinliche Ursache ist der Stillstand-Watchdog in `SamsungTile`, nicht der Audio-Aufruf. `policy.liveStallMs` beträgt 2000 ms. Hält AVPlay beim Wechsel der Tonquelle die Wiedergabeuhr länger als 2 s an oder meldet `onbufferingstart`, rufen `progressWatch` bzw. der Puffer-Watchdog `failed()` auf. Das schließt den Player, öffnet ihn neu und zeigt die Ladeanzeige. Die bisherige Simulation lief mit `getCurrentTime() = Date.now()` und bildete diese Pause nicht ab. Der HTML-Pfad schaltet nur `muted` um und ist nicht betroffen.
- [ ] Korrektur umgesetzt, aber noch nicht ausgeführt: `SmartTV/client/src/multiview-samsung.tsx` öffnet bei jedem Tonwechsel für beide Kacheln ein Fenster von `AUDIO_SWITCH_STALL_MS` (8000 ms). In diesem Fenster gilt eine stehende Uhr nicht als Ausfall, und ein laufender Puffer-Watchdog wird bis zum Fensterende verlängert. Danach gilt wieder die 2-s-Grenze, sodass ein echter Ausfall spätestens etwa 8 s nach dem Wechsel erkannt wird. Neuer UI-Test „Samsung multiview audio switch tolerates the AVPlay clock pause without reopening“ in `SmartTV/client/tests/ui/app.spec.ts`: vier Wechsel mit 3,5 s Uhrpause und Buffering-Ereignissen ohne Neuöffnen, danach ein dauerhafter Ausfall mit Reconnect nach Fensterende. In dieser Sitzung stand keine Shell zur Verfügung. `npm run check`, `npm run test:ui` und `npm run package` sind **nicht ausgeführt**.
- [ ] Hardware offen: Auf dem Samsung (Tizen ≥ 7, AVPlay-Multiview) die Repro oben mit Beta-8-Sendern wiederholen. Dabei mit Logausgabe festhalten, wie lange `getCurrentTime` nach `enableAudioStream` steht und ob `onbufferingstart` kommt. Reichen 8 s nicht oder bleibt ein sichtbarer Hänger ohne Reconnect, liegt die Ursache in AVPlay selbst.
- Codex hat den UI-Test mit 3,5-s-AVPlay-Pause am Kandidaten dreimal bestanden. Die Baseline öffnete dabei die Player neu. Beta 9 enthält den Kandidaten nicht.
- 13.12.2026 Claude, Folgebefund „springt beim Tonwechsel exakt an den ursprünglichen Startpunkt zurück“: Die Quellanalyse ergibt keinen Seek-Aufruf im Multiview (`seekTo`, `jumpForward` und `jumpBackward` werden nirgends verwendet). Zurückspringen kann die App nur durch ein neues `open()` auf einer frischen AVPlay-Instanz. Dazu führen diese Pfade: (1) Stillstand- bzw. Puffer-Watchdog → `failed()` → `close()` + `open()`. Auf Beta 9 löst er das bei jedem Wechsel mit mehr als 2 s Uhrpause aus, im Kandidaten ist das abgedeckt. (2) Remount der Kachel über `key={item.revision}`, nur bei neuer Senderwahl. (3) Effekt-Abhängigkeiten `item.url`, `index` und `timeout`, die sich beim Tonwechsel nicht ändern. (4) Parken der verdeckten Kachel im Vollbild, das nur beim OK auf die bereits hörbare Kachel greift. (5) Wechsel `SamsungTile` ↔ `TileVideo`, wenn `canUseSamsungTiles()` zwischen zwei Renderings ein anderes Ergebnis liefert. Pfad (5) ist jetzt in `multiview.tsx` per `useState` einmalig festgelegt. (6) webOS rendert nur die hörbare Kachel, das betrifft Samsung nicht. Xtream-Live-URLs laufen als `m3u8`. Liefert der Server pro Sitzung eine wachsende Playlist im EVENT-Stil, startet AVPlay nach einem neuen `open()` beim ersten Segment, also genau am ursprünglichen Startpunkt. Das passt zum Watchdog-Reopen auf Beta 9.
- [ ] Neuer UI-Test „Samsung multiview audio handoff keeps the running position without reopen or seek“: Die Mock-Position zählt pro Instanz ab 0. Nach vier Wechseln mit 3,5 s Pause muss die Position beider Kacheln monoton steigen und nach jedem Wechsel weiterlaufen. Pro Player darf es genau ein `open`/`prepareAsync`/`play` geben, dazu kein `stop`, `close`, `seekTo`, `jumpForward` oder `jumpBackward`. **Nicht ausgeführt**, in dieser Sitzung gab es keine Shell.
- [ ] Hardware: Unterscheiden, ob die App neu öffnet oder AVPlay selbst zurückspringt. Für den Kandidaten-Build mit Log je Kachel `open`, `prepareAsync`, `getCurrentTime` vor und nach `enableAudioStream`, `onbufferingstart/complete` sowie `getStreamingProperty("CURRENT_BANDWIDTH")` bzw. Playlist-Typ festhalten. Springt die Zeit zurück, **ohne** dass ein zweites `open` geloggt wird, setzt AVPlay die Audioumschaltung durch internes Re-Prepare auf den Playlist-Anfang zurück. Dann ist das ein Firmwarethema. Weder einen blinden Seek zur Live-Kante noch einen Engine-Wechsel erzwingen, sondern Modell, Firmware und Playlist-Typ (`#EXT-X-PLAYLIST-TYPE`, Fensterlänge) dokumentieren und danach entscheiden.
- Nächster Schritt: In `SmartTV/client` `npm run check`, `npm run test:ui` und `npm run package` ausführen. Der neue Test muss auf der Baseline fehlschlagen (dritte Instanz bzw. Position zurück auf 0) und mit dem Kandidaten bestehen. Danach Codex-Review, dann Kandidaten-Build mit Log auf dem Samsung.

### QR-Scanner · Kamerazoom für Android und iOS · Codex

- [ ] Zoom im vorhandenen Scanner ergänzen und Builds prüfen.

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
