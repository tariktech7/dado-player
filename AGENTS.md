# Arbeitsrichtlinien für Dado Player

## Schnell-Übernahme, hat Vorrang vor allem anderen

Schreibt Tarik sinngemäß „Claude-Kontingent ist fertig, übernimm“ oder „Gemini-Kontingent ist fertig, übernimm“, dann sofort:

1. `python scripts/takeover.py claude` bzw. `python scripts/takeover.py gemini` ausführen. Die Ausgabe ersetzt das Lesen von TASKS.md, Handbuch und Sitzungslogs.
2. In einem Satz sagen, was du fortsetzt, und im genannten Arbeitszweig direkt weiterarbeiten. Uncommittete Änderungen dort gehören zur Aufgabe. Keine Rückfrage, kein Plan, keine Zusammenfassung vorab.
3. Für die Aufgabe gelten Tariks letzte Aufträge aus der Ausgabe, einschließlich Build und Veröffentlichung, wenn er sie dort verlangt hat. Nur Dateien lesen, die der nächste Schritt braucht.
4. Nach jeder fertigen Teilaufgabe den Eintrag in TASKS.md auf einen Satz Stand und einen Satz nächster Schritt bringen und committen.

## Pflicht für alle Assistenten

- Jede Aufgabe wird vor Beginn in TASKS.md notiert und nach Prüfung abgehakt, mit einem Satz Stand und einem Satz nächster Schritt. Ohne Eintrag keine Arbeit, ohne Haken keine Fertigmeldung.
- Aufträge an eine andere KI laufen über `ki claude|gpt|antigravity "Auftrag"` aus dem Projektordner. Das Ergebnis steht dann im Chat „Claude Work“, „GPT Work“ bzw. „Antigravity Work“ dieses Projekts. Die globalen Regeln dazu stehen in `~/.ki/REGELN.md`.

## Sonst

Lies zu Beginn [TASKS.md](TASKS.md) und das [Projekthandbuch](docs/PROJECT-HANDBOOK.md).
Erfasse neue Aufträge in TASKS.md und aktualisiere den Eintrag bei Zwischenstand, Blockade oder
Abschluss. Claude, Codex und Gemini arbeiten mit derselben Liste. Bei paralleler Arbeit verschiedene
Dateien oder Worktrees verwenden und gleichzeitig laufende Veröffentlichungen vermeiden.
Wenn Tarik einen Auftrag an Claude delegiert, den Abschnitt „Aufträge direkt an Claude
übergeben“ im Projekthandbuch nutzen und den Rücklauf in TASKS.md eintragen.

Produktversionen ausschließlich in release.json erhöhen, danach python scripts/release_version.py ausführen.
python scripts/release_version.py --check gehört zu jedem Release. Gemeinsame Ablaufwerte stehen in
shared/product-policy.json; Sprachkürzel in shared/language-aliases.json. Plattformgrenzen und
Abnahmeumfang stehen in docs/PLATFORM-PARITY.md. iOS behält bis zur IAP-Einführung
die Ausnahme von der Gerätesperre. Windows ist kostenlos ohne Lizenzabfrage und zeigt als einzige Plattform „Buy me a coffee“ (PayPal-Link). Android und die TV-Apps behalten die siebentägige Testphase.

Jede neue Produktversion (zum Beispiel 0.8.1 oder 0.8.2) als reguläres GitHub-Release
mit dem Tag v<VERSION> veröffentlichen. Dafür in release.json den Kanal auf stable setzen.
Stabile Korrekturen nach der Basisversion verwenden revision von 1 bis 9, zum Beispiel
v0.8.5.1. Die Plattform-Buildnummern auch dabei erhöhen. Cargo, das iOS-Manifest und
die Tizen-Widgetversion verwenden die dreiteilige Basisversion.
Reihenfolge, immer gültig (Tarik, 13.12.2026): Nach Beta 9 folgt die nächste Version, danach
deren Beta 1. Also 1.0.0 Beta 9, 1.0.1, 1.0.1 Beta 1 bis 1.0.1 Beta 9, 1.0.2. Kein Beta 10 mehr.
python scripts/release_beta.py bump setzt das automatisch um. Version nicht von Hand anders zählen.
Das iPhone-Paket immer lokal bauen (Tarik, 24.12.2026): python scripts/release_beta.py build-ios. Nie auf einen GitHub-Mac warten.
Nach jedem Release den Microsoft Store nachziehen (Tarik, 24.12.2026): python scripts/release_store.py.
Danach das Paket für den Amazon Appstore mit python scripts/release_amazon.py vorbereiten.
Das Paket für Google Play mit python scripts/release_play.py v<VERSION> vorbereiten.
Größere Beta-Änderungen erhöhen betaNumber und werden als eigene GitHub-Prereleases veröffentlicht.
Abgenommene Release-Stände direkt nach origin/main pushen und beide Kanäle mit
python scripts/publish_release.py <Release-Notizen> veröffentlichen.
Bei kompatiblen Tizen-Änderungen die signierten Web-Updates für beide Profile
gemeinsam veröffentlichen. Vorhandene Releases und deren Assets erhalten.
Für öffentliche GitHub-Downloads beide WGT-Varianten unsigniert bereitstellen.
Mit TV-Geräte-IDs signierte Entwicklerpakete bleiben lokal.

Diese Regeln gelten vom Repository-Stamm aus für Windows, Android und iOS.

Tizen, Tizen 5, Google TV und LG webOS teilen einen Web-TV-Client unter SmartTV/client.
Änderungen an der Oberfläche gelten für alle vier TV-Ziele. Plattform-APIs in der Geräteanbindung kapseln.
Bei Web-TV-Änderungen npm run check, npm run test:ui und npm run package ausführen.
Browser-API-Simulation, gültige Gerätesignierung und echte TV-Wiedergabe getrennt dokumentieren.
Build- und Installationswege stehen in SmartTV/client/README.md und SmartTV/webos/README.md.
Den Bytevergleich des LG-Pakets mit dem modernen WGT und den Hardware-Prüfstand getrennt dokumentieren.

- Gemeinsame Funktionen in src/ entwickeln. Betriebssystem-Aufrufe in src/platform/windows, android oder ios kapseln. Native Hosts, Signierung und Paketierung gehören zum jeweiligen Ziel. Die gemeinsamen Benutzerabläufe über die Plattform-Fassade anbinden.
- Ab 0.8.0 verwenden alle Builds die gleiche Spaltenordnung und Player-Bedienung. Android und iOS unterstützen beide Querformat-Ausrichtungen ohne Hochformat-Ansicht. Handys und Tablets nutzen die verfügbare Fläche einschließlich sicherer Ränder. Android TV verwendet automatisch TV-Fokus und Skalierung für die Fernbedienung.
- Ein Build-Einstieg pro Ziel gemäß README.md. Bestehende Aufrufe unter probe/ sind Weiterleitungen für ältere Werkzeuge. Bei Änderungen an Pfaden, SDKs, Artefakten oder Voraussetzungen im selben Änderungssatz README, CI und aufrufende Skripte abgleichen.
- Gemeinsame Rust-Änderungen mit cargo fmt --all -- --check und cargo test --locked --all-targets auf Windows prüfen. Für Android den Gradle-/NDK-Build, für iOS den Geräte-Build mit Apple-SDK prüfen. cargo check --features ios-check --lib deckt nur einen Teil des iOS-Codes ab.
- Bei iOS-ABI-Änderungen Header, Rust-Bridge und Swift-Host zusammen ändern. Einen erfolgreichen Paketbuild, eine gültige Gerätesignatur und einen Wiedergabetest auf Hardware getrennt protokollieren.
- Vor Umstrukturierungen den Git-Stand prüfen. Bestehende APKs, portable Pakete, lokale Signierschlüssel und Referenzdaten erhalten. Zugangsdaten, Schlüssel und generierte Pakete nicht committen. Historische Prüfberichte mit ihrem ursprünglichen Stand aufbewahren.
- Lizenzserver (`licensing/`) nur mit Backup vorher und Nutzervergleich nachher ändern: [Ablauf](licensing/README.md#bestehende-nutzer-beim-update-schützen).
- Die aktuelle Windows-Portable im Release-Ordner heißt immer Releases/Dado-Player.exe, ohne Versionsnummer im Dateinamen. Vor Ersetzen alte Pakete unter Releases/Archiv erhalten. windows/package.ps1 und packaging/organize_releases.py müssen diese Regel gemeinsam einhalten; bei gesperrter EXE klar abbrechen, keine zusätzliche versionierte aktuelle EXE anlegen.

- Scroll-Änderungen mit großem Katalog und wiederholten Richtungstasten prüfen, nicht
  nur durch eine einzelne langsame Fokusbewegung. Arbeit pro Frame muss vom sichtbaren
  Bereich abhängen; native Bilddekodierung/RGBA-Konvertierung außerhalb des UI-Threads.
  Builds und Browser-Tests allein bestätigen keine physische Hardware-Framerate.

- Dado Connect: Vertrag in connect/README.md auf Rust und Web-TV synchron halten. Dauerhaft speichern vor Empfangsbestätigung, stabile Nachrichten-IDs, ausschließlich manuell abrufen. Keine Zugangsdaten protokollieren. Senderkontogenehmigung nicht mit Kauflizenz vermischen. Private Geräteadresse auf Mobile klar benennen.

- Ab 0.7.2: MAC-Zuordnung ohne Kopplungscode, nur für genehmigte Sender und registrierte Geräte; mehrere freigegebene Sender pro Gerät, Verknüpfungen und Warteschlangen je Sender getrennt. Endnutzer-UI nur Geräteangaben und Profile aktualisieren. Einmalige Registrierung ist kein Profil-Polling. Dauerhafte Vorlagen nur ausdrücklich speichern, verschlüsseln und kontogebunden prüfen; deren stabile importierte IDs dürfen nur den zugehörigen Cloud-Eintrag aktualisieren.

- Windows breite Standardoberfläche: src/ui/desktop.rs (native Wiedergabe beibehalten).
  Windows und Samsung bei gemeinsamen UI-Änderungen zusammen bearbeiten und prüfen.
  Geometrie und Nav-Bewegung aus shared/shell-appearance.json mit Samsung synchron halten.
  Blaupalette in shared/normal-palette.json; Dunkel ebenfalls blau, Hell weiß. Logo-Raster
  aus assets/d7.svg bzw. d7-dark.svg erzeugen, keine unabhängigen Raster-Neuzeichnungen.
- Einstellungen: Karten pro Reihe gleich hoch und Beschriftungen/Controls ausrichten.
  Live-Preview muss lange ungetrennte Metadaten umbrechen, Video behält 16:9 und nutzbare Höhe.
- Isolierte native Sichtprüfung: IPTV_DEMO=1 plus absoluter DADO_QA_DATA_DIR. Windows-APPDATA
  überschreibt KnownFolder-Auflösung nicht. Demo registriert kein Dado-Connect-Gerät.

- Nach abgeschlossenen Builds/Testläufen temporäre Debug-Ausgaben, entpackte
  Testkopien und Testmedien entfernen. Release-Dateien vor dem Aufräumen
  verifizieren. SDKs, Reproduktionsarchive, Quellcode und Signiermaterial erhalten.
  Die Debugprofile verwenden Zeilentabellen statt vollständiger Debugsymbole
  und erzeugen keine inkrementellen Zwischenstände.

- Windows, Android, iOS und die vier TV-Ziele sind ein gemeinsamer Release. UI-, Geometrie-,
  Bedienungs- und Player-Änderungen in den gemeinsamen Clients umsetzen, prüfen und
  gemeinsam veröffentlichen. Plattformausnahmen gelten auf ausdrücklichen Wunsch von Tarik.
  Die Windows-Abnahme mit der fertigen `Releases/Dado-Player.exe` wiederholen
  und die betroffenen Ansichten tatsächlich öffnen. Den gemeinsamen Download
  über den nummerierten Release-Tag verlinken.

- Nach einem Samsung-Build für Tarik das signierte Paket auf dem Haupt-TV aus
  SmartTV/client/tizen.local.json installieren und die Installation prüfen.
  Die App auf dem Fernseher nur auf ausdrücklichen Wunsch von Tarik starten.
  Eine neuere Anweisung, den Fernseher in Ruhe zu lassen, hat Vorrang.
