# Dado Player · Projekthandbuch

Einstieg für Codex und Claude. Der aktuelle Arbeitsstand steht in [TASKS.md](../TASKS.md). Regeln für Änderungen, Abnahme und Ablage stehen in [AGENTS.md](../AGENTS.md). `release.json` bezeichnet den Quellstand. Ein GitHub-Release, ein veröffentlichter TV-Updatebranch und ein Store-Stand sind eigene Prüfobjekte.

## Produkt und Entscheidungen

Dado Player spielt vom Nutzer bereitgestellte Xtream- oder M3U-Quellen mit Live-TV, EPG, Filmen und Serien. Der Katalog, Anbieterzugänge, Profile, Favoriten und Wiedergabeverlauf stammen aus der jeweiligen Verbindung. Klassische Ansicht nutzt Startkacheln. Moderne Ansicht nutzt eine Seitenleiste. „Kino“ nutzt eine obere Leiste, eine Titelbühne und Posterreihen. TV-Fernbedienung und Tastatur teilen Fokus- und Zurücklogik. Mobile Player nutzen Querformat und berücksichtigen Kameraränder und Systemleisten.

- Lesbarkeit aus TV-Abstand, konzentrierte Menüs, gleich hohe Controls, erkennbare Fokusrahmen und sinnvolle Flächennutzung haben Priorität. Menüpositionen, Schriften und Verhalten der TV-Plattformen über den gemeinsamen Client zusammenhalten.
- „Fortsetzen und Wiedergabeverlauf“ liegt unter Allgemein. Deaktivierung blendet Fortsetzen aus und unterbindet das Erfassen neuer Wiedergabedaten.
- Multiview beginnt mit leeren Fenstern und nutzt die Senderkategorien samt Live-TV-Favoriten. Ton kommt vom aktiven Fenster. Auf Samsung führt Multiview direkt zu zwei Fenstern. Auf anderen geeigneten Clients bleiben zwei oder vier Zuordnungen wählbar. LG hält die Zuordnungen und spielt den gewählten Sender. Tatsächliche Mehrfachwiedergabe hängt auch an Decoder und Quelle.
- In GitHub verteilte Apps und Store-Apps haben getrennte Paket-, Kauf- und Updatewege. Releases nie allein anhand eines lokalen Versionslabels als veröffentlicht markieren.

## Funktionskarte

```mermaid
flowchart TD
    app[Dado Player] --> native[Rust-Client]
    app --> tv[Gemeinsamer Web-TV-Client]
    native --> win[Windows Portable]
    native --> android[Android]
    native --> ios[iOS]
    tv --> samsung[Tizen und Tizen 5]
    tv --> tvapk[Google TV und kompatible Android-TVs]
    tv --> lg[LG webOS]
    native --> source[Xtream und M3U]
    tv --> source
    native --> release[GitHub Releases]
    tv --> signed[Signierter TV-Updatekanal]
    ios --> altstore[AltStore-Quelle]
    native --> license[Lizenzdienst]
    tv --> license
    pay[DadoPay und Stripe] --> license
    connect[Dado Connect] --> native
    connect --> tv
```

### Einstieg, UI und Wiedergabe

| Bereich | Wo anfangen | Was dort passiert |
|---|---|---|
| Nativer App-Zustand | [src/app.rs](../src/app.rs), [src/types.rs](../src/types.rs) | Profile, Ansichten, Wiedergabe, parallele Aufgaben, Einstellungen, Zurücklogik. |
| Windows und geteilte UI | [src/ui/desktop.rs](../src/ui/desktop.rs), [src/ui/classic.rs](../src/ui/classic.rs), [src/ui/settings.rs](../src/ui/settings.rs) | Moderne Navigation, klassische Startseite, Einstellungsmenüs, Fokus und Dropdowns. |
| Stil „Kino“ | [src/ui/kino/mod.rs](../src/ui/kino/mod.rs), [src/ui/kino/data.rs](../src/ui/kino/data.rs), [TV cinema.tsx](../SmartTV/client/src/cinema.tsx), [cinema-data.ts](../SmartTV/client/src/cinema-data.ts), [cinema.css](../SmartTV/client/src/cinema.css) | Titelbühne, Top 10, Reihen, Titelseite und Suche. Nur sichtbare Karten werden gezeichnet. |
| Mobile Oberfläche | [src/ui/mobile/mod.rs](../src/ui/mobile/mod.rs), [src/ui/mobile/player.rs](../src/ui/mobile/player.rs), [src/ui/player_gestures.rs](../src/ui/player_gestures.rs) | Mobile Einstellungen und Katalogseiten, Touchbedienung, Scrubbing, Sprünge, Haltegesten. |
| Live, Filme, Serien | [src/ui/live.rs](../src/ui/live.rs), [src/ui/library.rs](../src/ui/library.rs), [src/ui/series.rs](../src/ui/series.rs), [src/ui/vod.rs](../src/ui/vod.rs) | Listen, Vorschau, Titelansichten, Staffeln und Folgen. Mobil ergänzend `src/ui/mobile/`. |
| Nativer Multiview | [src/ui/multiview.rs](../src/ui/multiview.rs), [src/platform/multiview.rs](../src/platform/multiview.rs) | Auswahl, 16:9-Raster, aktiver Ton, Wiederanlauf, plattformspezifische Videooberflächen. |
| Native Player | [src/playback.rs](../src/playback.rs), [src/mpv.rs](../src/mpv.rs), [src/platform/vlc.rs](../src/platform/vlc.rs), [src/platform/ios](../src/platform/ios) | mpv/VLC/AVPlayer, Audiotracks, Untertitel, Watchdog. iOS hat einen Swift-Host unter `ios/Sources/DadoPlayer`. |
| Gemeinsamer TV-Client | [SmartTV/client/src/app.tsx](../SmartTV/client/src/app.tsx), [style.css](../SmartTV/client/src/style.css), [platform.ts](../SmartTV/client/src/platform.ts) | Gemeinsames Preact-UI für Samsung, Google TV und LG. Anpassungen für ältere WebViews werden zentral gebaut. |
| TV-Katalog und Navigation | [library.tsx](../SmartTV/client/src/library.tsx), [home.tsx](../SmartTV/client/src/home.tsx), [input.tsx](../SmartTV/client/src/input.tsx), [select.tsx](../SmartTV/client/src/select.tsx), [scroll-motion.ts](../SmartTV/client/src/scroll-motion.ts) | Katalog, Startkacheln, Fernbedienung, Dropdowns, Eingabemodus sowie sichtbarer Fokus beim Scrollen. |
| TV-Wiedergabe und Multiview | [player.ts](../SmartTV/client/src/player.ts), [multiview.tsx](../SmartTV/client/src/multiview.tsx), [multiview-samsung.tsx](../SmartTV/client/src/multiview-samsung.tsx), [multiview.css](../SmartTV/client/src/multiview.css) | Web-, Samsung- und Media3-Brücke, Audio, Vollbild, Wiederanlauf, Auswahl. AVPlay und HTML5-Video auf Samsung getrennt halten. |
| Provider und Nutzerdaten | [src/client.rs](../src/client.rs), [src/store.rs](../src/store.rs), [TV api.ts](../SmartTV/client/src/api.ts), [TV store.ts](../SmartTV/client/src/store.ts) | Provider-Kataloge, M3U und Xtream, lokaler profilbezogener Speicher. Titel und Passwörter nie aus privaten Testprofilen dokumentieren. |
| Gemeinsame UI-Regeln | [shared](../shared), [PLATFORM-PARITY.md](PLATFORM-PARITY.md) | Produktwerte, Menüs, Sprachzuordnungen, Palette, Layout und Abnahmekriterien. |
| Elternsperre | [src/parental.rs](../src/parental.rs), [TV parental.ts](../SmartTV/client/src/parental.ts), [PARENTAL-CONTROLS.md](PARENTAL-CONTROLS.md) | Schutz je Profil, PIN und gezielte Freigaben. |

### Lizenz, Checkout und Dado Connect

| Bereich | Wo anfangen | Was dort passiert |
|---|---|---|
| Gerätelizenz in der App | [src/licensing.rs](../src/licensing.rs), [TV licensing.ts](../SmartTV/client/src/licensing.ts), [licensing/public-config.json](../licensing/public-config.json) | Siebentägige Testphase für die vorgesehenen Plattformen, signierte Lizenz lokal prüfen, Wiederherstellung und Widerruf prüfen. |
| Lizenz-Autorität | [licensing/worker.mjs](../licensing/worker.mjs), [licensing/migrations](../licensing/migrations), [licensing/README.md](../licensing/README.md) | Cloudflare Worker und D1, Geräte-ID, bestätigte MAC-Aliasse, manuelle Lizenz, Kaufstatus, Sperre. Für ältere Geräte ohne beide Kennungen gilt die im Client implementierte Ausnahme. Eine MAC allein ist kein Geheimnis oder Kaufnachweis. |
| Lizenzverwaltung | [licensing/admin.mjs](../licensing/admin.mjs), [licensing/overview.mjs](../licensing/overview.mjs) | Geschützte Suche, Freischaltung, Widerruf und Übersicht. Doppelte Kennungen am Server nachvollziehen. Nur eindeutig zugeordnete Datensätze automatisch verbinden. |
| DadoPay | [licensing/checkout/worker.mjs](../licensing/checkout/worker.mjs), [stripe.mjs](../licensing/checkout/stripe.mjs), [checkout/public](../licensing/checkout/public), [Betriebsdoku](../licensing/checkout/README.md) | Einmalig 10 € als Basispreis. Gerät und Plattform vor Zahlung zeigen. Stripe-Bestätigung im Backend auswerten, bei Erstattung oder Rückbuchung abgleichen. QR und Freischaltlink nur zeigen, solange relevant. |
| Store-Käufe | [STORE-PURCHASES.md](STORE-PURCHASES.md), [Android-Kaufbrücke](../src/platform/android/purchase.rs), [iOS-Kaufbrücke](../src/platform/ios/purchase.rs), [Google-Serverprüfung](../licensing/google-play.mjs) | Nicht verbrauchbarer Kauf je Store, Zielpreis 12 € in Deutschland. Store-Konfiguration, Test und Veröffentlichung separat nachweisen. |
| Dado Connect | [connect/worker.mjs](../connect/worker.mjs), [connect/admin.mjs](../connect/admin.mjs), [src/connect.rs](../src/connect.rs), [TV connect.tsx](../SmartTV/client/src/connect.tsx), [connect/README.md](../connect/README.md) | Browserportal, genehmigte Sender, Gerätetoken, verschlüsselter Profilversand, Abruf und Bestätigung nach dauerhaftem Speichern. Eigener D1-Bestand neben dem Lizenzsystem. |
| Gerätesync | [src/device_sync.rs](../src/device_sync.rs), [TV device-sync.ts](../SmartTV/client/src/device-sync.ts), [TV sync-settings.tsx](../SmartTV/client/src/sync-settings.tsx), [connect/device-sync.mjs](../connect/device-sync.mjs) | Ab Beta 7 unter „Synchronisierung zwischen Geräten“. Opt-in per QR oder Kurzcode. Bis zu zwölf benennbare Geräte, fünf automatische Zwischenstände pro UTC-Tag. Start und Handoff separat. Favoriten und Verlauf für dasselbe Anbieterprofil. Anbieterpasswörter, PINs und Lizenzen bleiben getrennt. |

## Veröffentlichung und Links

| Link | Zweck |
|---|---|
| [Dado Player Website](https://dadoplayer.netlify.app/) | Öffentliche Produktseite, Downloads, Freischalt-Einstieg und Rechtstexte. Quelle und Veröffentlichung stehen in [website](../website/README.md). Gemeinsame Gestaltung aller Webseiten in [shared/brand.mjs](../shared/brand.mjs). |
| [GitHub-Repository](https://github.com/tariktech7/dado-player) · [Releases](https://github.com/tariktech7/dado-player/releases) | Quellcode, Build-Workflows und nummerierte Downloads. Volle Produktversion als reguläres Release, Beta als Vorabrelease. |
| [TV-Updates Beta](https://github.com/tariktech7/dado-player/tree/tizen-updates) · [TV-Updates stabil](https://github.com/tariktech7/dado-player/tree/tizen-updates-stable) | Zwei signierte JSON-Bündel für moderne und ältere TV-Profile. Der Raw-Download ist der normale Pfad. GitHub-REST dient als Ausweichweg. |
| [AltStore-Quelle](https://raw.githubusercontent.com/tariktech7/dado-player/altstore/altstore.json) | Klassische AltStore-Quelle für die öffentliche iOS-IPA. Workflow `.github/workflows/altstore.yml` aktualisiert sie. |
| [DadoPay](https://dadopay.pages.dev/) · [Stripe-Vorschau](https://stripe-test.dadopay.pages.dev/) | Öffentlicher Checkout und getrennte Testumgebung. Live-Status am laufenden Dienst prüfen. Historische README-Angaben können einen älteren Bereitstellungsstand beschreiben. |
| [Lizenz-API](https://dado-license.dado-licensing.workers.dev/) · [Lizenzverwaltung](https://dado-admin.dado-licensing.workers.dev/admin) | Geräteprüfung durch Apps und geschützte Betreiberoberfläche. |
| [Dado Connect](https://dado-connect.dado-licensing.workers.dev/) · [Connect-Verwaltung](https://dado-admin.dado-licensing.workers.dev/admin/connect) | Anbieterprofile vom Browser ans Gerät senden und freigegebene Konten verwalten. |

### So kommt ein Build zu den Nutzern

Jede Version läuft auf einem sauberen Zweig `release/v…` über [release_beta.py](../scripts/release_beta.py). Nach Beta 9 kommt die nächste Version als stabiles Release, danach deren Beta 1 (1.0.0 Beta 9, 1.0.1, 1.0.1 Beta 1):

1. `python scripts/release_beta.py bump` setzt die nächste Version, dann committen und pushen. Die CI baut Android und Google TV; ihr iOS-Lauf ist nur eine Zusatzprüfung.
2. In `SmartTV/client` `npm run check` und danach `npm run test:ui`. Währenddessen keinen weiteren Build im selben Ordner starten, sonst überschreibt er den Test-Build.
3. `python scripts/release_beta.py build` für Windows, Samsung, LG und die signierten TV-Updates, dazu `python scripts/release_beta.py build-ios` für das iPhone-Paket (lokal über WSL, [Einrichtung](history/2026-11-14-local-ios-build-setup.md)). Nie auf einen GitHub-Mac warten.
4. `python scripts/release_beta.py collect` wartet auf die CI, signiert die APKs und schreibt den Downloadindex.
5. `python scripts/release_beta.py publish <Notizen.md>` pusht nach `main` und veröffentlicht GitHub-Release und TV-Updates.
6. `python scripts/release_store.py` vergleicht den Microsoft Store mit `release.json`. Ist er veraltet, testet, baut und prüft es das MSIX und stellt es für die Paketseite im Partner Center bereit (JavaScript steht in der Ausgabe). Danach dort speichern und zur Zertifizierung übermitteln. Zuerst sicherstellen, dass keine Übermittlung läuft.
7. `python scripts/release_amazon.py` macht dasselbe für den Amazon Appstore: Kauftests lokal, Build und Starttest auf GitHub, Signatur und Prüfung hier, danach zeigt es die Schritte in der Amazon-Konsole. Amazon verrät die öffentliche Buildnummer nur dort. Erst einreichen, wenn keine Version mehr in Prüfung ist.
8. `python scripts/release_play.py v<Version>` bereitet Google Play vor: Es holt das Paket, das GitHub gebaut und auf zwei Emulatoren gestartet hat, signiert es mit dem Upload-Schlüssel, prüft es und übergibt es an die Play Console (JavaScript steht in der Ausgabe). Ohne Versionsangabe gilt der aktuelle Stand. Buildnummer und Prüfstatus stehen nur in der Play Console.

Auf den Haupt-TV kommt das Paket mit `./SmartTV/client/deploy.ps1 -SigningProfile DadoPlayer`. Ein unbekannter Profilname ergibt ein unsigniertes Paket und auf dem TV „Check certificate error“.

Die einzelnen Anforderungen dahinter:

1. Version in [release.json](../release.json) setzen und `python scripts/release_version.py` ausführen. `--check` muss erfolgreich sein. Metadaten und native Buildnummern gehören zum Paket.
2. Gemeinsamen Client und jedes Paket bauen. [BUILD.md](BUILD.md), [TV-Anleitung](../SmartTV/client/README.md), [Android](../android/README.md), [iOS](../ios/README.md) und [LG](../SmartTV/webos/README.md) enthalten die Einstiegspunkte. Google TV baut mit `android/build-tv.ps1`. Es benötigt denselben TV-Client wie das moderne WGT.
3. Änderungen testen. Native Rust-Tests, TV-Typprüfung und Browsertests für modern und 2019, Windows-Portable starten, Android-Paket und signierte APK prüfen, iOS mit Apple-SDK bauen. UI-Simulation, Paketsignatur und Test auf einem echten Gerät separat festhalten.
4. Öffentliche Samsung-WGTs bleiben unsigniert. Signierte TV-Webupdates mit bestehendem P-256-Schlüssel erzeugen, beide Varianten verifizieren und gemeinsam veröffentlichen. Eine geänderte Kompatibilitätskennung kann eine Neuinstallation des WGT erfordern.
5. Windows-Portable `Dado-Player.exe`, Android-APK, Google-TV-APK, LG-IPK, iOS-IPA, beide WGTs und Downloadindex prüfen. Belege in TASKS.md eintragen. [Release-Skript](../scripts/publish_release.py) gleicht die Dateien, Versionslabels, Prüfsummen, gemeinsamen TV-Inhalt und den Quellstand mit GitHub ab.
6. Nach Veröffentlichung öffentliche Dateien sowie gegebenenfalls AltStore abrufen und den erledigten Status eintragen. Temporäre Build-Kopien anschließend gezielt aufräumen. Vorhandene Releases, SDKs und tatsächliches Signiermaterial erhalten.

## Wo Entscheidungen und Geschichte liegen

- [Plattform-Parität](PLATFORM-PARITY.md) ist die längere technische Entscheidungsliste.
- Die lokale Übergabe `docs/handover/2026-12-05-0.8.7.5-TV-Kennung.md` (nicht in Git) dokumentiert den historischen Fix für wechselnde Kennungen. Zeitbezug beachten.
- [History](history), [Reports](reports), [Plans](plans) und [GitHub-Releaseverlauf](https://github.com/tariktech7/dado-player/releases) enthalten frühere Builds, Screenshots und Entscheidungen. Datierte Berichte erklären damaliges Verhalten. Gegenwärtiges Verhalten zuerst im Code und am ausgelieferten Build überprüfen.
- Wichtige Meilensteine waren gemeinsames TV-UI, stabile Gerätekennungen und Checkout, GitHub- und AltStore-Updates, Mobile-Gesten und PiP, Multiview und schnelle Wiederverbindung. Die Gerätesynchronisierung ist ab Beta 7 enthalten. Die plattformübergreifende Abnahme auf Hardware bleibt separat dokumentiert.
- Memory Poker ist ein eigenständiges Tizen-Spiel und eine eigenständige Samsung-Partneranfrage. Den Kontext bei Partnerkommunikation am jeweiligen Auftrag ausrichten.

## Wenn ein Kontingent leer ist

Tarik schreibt einem anderen Assistenten „Codex-Kontingent ist fertig, übernimm“, „Claude-Kontingent ist fertig, übernimm“ oder „Gemini-Kontingent ist fertig, übernimm“. Der Ablauf steht oben in [CLAUDE.md](../CLAUDE.md), [AGENTS.md](../AGENTS.md) und [GEMINI.md](../GEMINI.md). Gemini arbeitet über Antigravity: die CLI `agy` im Repo-Ordner starten oder die Antigravity-Oberfläche nutzen, Anmeldung mit Tariks Google-Konto mit AI Pro. Die alte Gemini CLI nimmt Privatkonten seit Dezember 2026 nicht mehr an. [takeover.py](../scripts/takeover.py) liest die lokalen Sitzungslogs von Codex, Claude Code und Antigravity und zeigt die letzten Aufträge, Meldungen, Schritte, den Abbruchgrund, offene Punkte und uncommittete Arbeit. Das funktioniert auch, wenn der andere vor dem Limit nichts mehr notieren konnte. Zugangsdaten werden aus der Ausgabe gefiltert.

## Aufträge an andere Assistenten

Alle drei Assistenten beauftragen einander mit `ki claude|gpt|antigravity "Auftrag"` aus dem Projektordner. `ki` setzt pro Projekt den Chat „Claude Work“, „GPT Work“ bzw. „Antigravity Work“ fort oder legt ihn an, `ki kontingent` zeigt das Restkontingent aller drei. Stärken und Regeln stehen in `~/.ki/REGELN.md` (lokal, für alle Projekte).

## Aufträge direkt an Claude übergeben

Wenn Tarik sagt, dass Claude eine Teilaufgabe übernehmen soll, übernimmt Codex die Koordination. Den Titel, Repro und die Abnahmekriterien in TASKS.md festhalten. Claude bekommt dafür einen eigenen Git-Worktree mit dem eingetragenen Branch. Späteren Stand und Bericht in die gemeinsame Liste zurückschreiben.

Claude Code ist unter Windows installiert. Der einmalige CLI-Login läuft über `claude auth login`, sein Status über `claude auth status`. Die Desktop-Anmeldung ist davon getrennt. Aus dem Arbeitsordner des Auftrags starten:

```powershell
claude -p --no-session-persistence --restricted --permission-mode acceptEdits --permission-prompts none --tools "Read,Glob,Grep,Edit,Write" --allowedTools "Read,Glob,Grep,Edit,Write" "<konkreter Eintrag aus TASKS.md und erwartetes Ergebnis>"
```

Der Lauf braucht weder Desktop-Bedienung noch einen gespeicherten Chat. Codex prüft danach den Diff, führt die passenden Tests aus und übernimmt die Änderungen nach Bedarf. Claude bearbeitet nur den genannten Auftrag im Arbeitszweig. Zugangsdaten, private Profile, Produktionsdienste, Veröffentlichungen und Geräteinstallationen bleiben außerhalb des Auftrags. [Claude Code CLI](https://code.claude.com/docs/en/cli-reference)

### Arbeitsjournal und Übergabe zurück an Codex

**GPT Work** ist die feste Claude-Code-Sitzung unter **dado-player**. Neue Statusberichte im selben Chat ergänzen. Kurzformat je Aufgabe **Erledigt · Geprüft · Offen · Nächster Schritt**. Die Dateiliste, der Arbeitszweig und die Prüfbelege stehen in TASKS.md. Vom Projektstamm aus kann Claude Code einen Bericht direkt in die gespeicherte Sitzung schreiben:

```powershell
claude -p --resume "GPT Work" --restricted --tools "" --permission-prompts none "<Statusbericht aus TASKS.md>"
```

Wenn Claude eine Teilaufgabe an Codex übergeben soll, zuerst den Stand und nächsten konkreten Schritt in TASKS.md sichern. Aus dem Arbeitszweig das Skript [codex-handoff.ps1](../scripts/codex-handoff.ps1) aus dem Projektstamm aufrufen. Es nutzt die angemeldete Codex-CLI und die Windows-MXC-Sandbox. Codex darf im jeweiligen Arbeitszweig arbeiten und gibt seinen Stand an den Aufrufer zurück. `-ReadOnly` eignet sich für Diagnose und Review. Wenn das Claude-Kontingent bereits erschöpft ist, kann der laufende Codex-Aufruf anhand der letzten Notiz übernehmen, sobald der Claude-Lauf das Limit meldet. [Codex CLI](https://learn.chatgpt.com/docs/non-interactive-mode)

## Gemeinsame Arbeitsweise

1. TASKS.md lesen, aktuellen Branch und Änderungen prüfen. Den Auftrag knapp aufteilen. Bei zwei gleichzeitig arbeitenden Assistenten den laufenden Eintrag mit Slot oder Branch kennzeichnen.
2. Nur die betroffenen Pfade lesen. Bei Plattformübergreifendem zuerst den gemeinsamen Client bestimmen, dann plattformspezifische Grenzen prüfen.
3. In TASKS.md nach einem abgeschlossenen Teil oder vor einer Unterbrechung einen kurzen Stand schreiben. Ein falscher Versuch braucht nur dann eine Zeile, wenn er den nächsten Schritt beeinflusst.
4. Greifbare Übergabe in einer Zeile hinterlassen. Beispiel `Geprüft: Browser modern/legacy. Offen: iOS und Upload. Nächster Schritt: Actions-Artefakt der Commit-ID abrufen.`
5. Keine API-Schlüssel, Ausweisdaten, privaten Providerdaten, Zahlungsdaten, privaten Adressen, Hardware-IDs, Screenshots mit solchen Daten oder rohe Chat-Exporte in Git, Aufgabenlisten oder Assistentenübergaben übernehmen. Secrets verbleiben in den vorgesehenen lokalen Speichern und Betreiberkonten. Öffentliche Konfigurationsdateien zeigen die öffentlichen Endpunkte und die für Prüfschlüssel vorgesehenen Felder.
