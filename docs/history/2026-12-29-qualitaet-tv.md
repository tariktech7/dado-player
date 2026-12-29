# TV-Client · Qualitätsprüfung 29.12.2026

Ausgangsstand `7b22b34`. Alle Pfade mit `src/` und `tests/` beziehen sich auf `SmartTV/client`. Die Prüfung verwendet ausschließlich lokale Testdaten. Die mitgelieferten Playwright-Browser konnten nicht gestartet werden. Der installierte Chromium-Browser Microsoft Edge ließ sich starten.

## Messung

Modern, 1920 × 1080, 20.000 Sender, 30.000 Filme und 8.000 Serien. Gebautes Bundle, Edge 159 mit sechsmal gedrosselter CPU, fünf frische Seiten pro Stand im Wechsel. Lokale Antworten mit synthetischen Daten. Für den Vergleich wurden die sechs geänderten App-Module einmal direkt aus `7b22b34` und einmal aus dem Worktree gebündelt. Gleicher Testaufbau für beide Varianten. Reproduktion pro Stand im TV-Client mit `node scripts/measure-remote.mjs --quality --fixture` und `DADO_BROWSER_CHANNEL=msedge`.

| Median | Vorher | Nachher |
|---|---:|---:|
| Start bis erste Startseitenkarte | 4.906,7 ms | 3.531,9 ms |
| Live-Kategorie wechseln | 248,5 ms | 198,3 ms |
| Senderliste, 12 × Pfeil ab | 374,1 ms | 378,5 ms |
| Filmraster, 12 × Pfeil ab | 454,4 ms | 436,6 ms |
| Suche nach Serie 7999 | 225,5 ms | 224,7 ms |
| Zehn Wechsel Live ↔ Filme | 4.907,6 ms | 4.863,7 ms |
| JS-Heap vor Wechseln | 22,397 MiB | 13,223 MiB |
| Zuwachs nach Wechseln | 0,126 MiB | 0,134 MiB |

Die Zeiten enthalten zwei Animationsframes nach der Aktion bzw. dem Erscheinen des Ziels. Die Pfeiltaste blieb bis zum zwölften Tastendruck unten. Heap jeweils nach erzwungener Speicherbereinigung, ohne Grafik- und Decoder-Speicher. Der Start dauerte im Median 28 % kürzer, der belegte Heap sank um 41 %. Alle fünf Starts nach der Änderung waren schneller als der jeweils zugehörige Ausgangslauf. Bei Navigation und Suche streuen die Werte, insbesondere ein Durchlauf mit 9,22 s für zehn Wechsel. Dort lässt sich kein verlässlicher Vorteil ableiten.

**Kontrollmessung zum Speicher.** Die anfänglichen 2,3 MiB Zuwachs je zehn Wechsel ließen sich auf die Elementreferenzen aus Playwright `waitForSelector` zurückführen. Nach 10/20/30 Wechseln zählte CDP 6.577/11.487/16.397 DOM-Knoten. Mit `locator.waitFor` am selben App-Stand waren es 1.225/1.765/1.765, nach 1,4 Sekunden Ruhe noch 1.225. Der korrigierte Vergleich wartet vor beiden Heap-Messungen diese Zeit ab. Kein belegtes fortlaufendes Speicherleck der App in diesem Ablauf.

## Befunde

### Zugriff auf den Gerätespeicher verweigert

Wirft bereits der Zugriff auf `window.localStorage`, bricht der Start ab. Die Standardargumente in `src/store.ts:43,78` und `src/parental.ts:31` wurden vor den Fehlerbehandlungen ausgewertet. Jetzt wird erst innerhalb der geschützten Zugriffe aufgelöst. Die Kindersicherung bleibt bei Lesefehlern gesperrt. Der Test `denied localStorage getter` in `tests/core.test.ts` scheiterte zuvor mit `Error: denied`.

### Multiview öffnet einen Stream im Hintergrund erneut

Nach einem Abbruch und erfolgreichem Neustart der ersten Kachel kommt im Standby ein weiterer Fehler. In `src/multiview-google.tsx:38–79` blieb der Wiederholungs-Timer aktiv, obwohl der Lade-Timer bereits pausierte. Der Test `Fire TV multiview plays its windows in the app` in `tests/ui/amazon.spec.ts` zählte fünf statt vier Öffnungsbefehle. Der Client merkt sich nun die ausstehende Verbindung, hält die Timer im Hintergrund an und öffnet die Kachel erst bei Rückkehr. Beim Schließen verwirft er die Anforderung.

### Einzelne beschädigte Einträge verhindern die Anzeige der ganzen Liste

Ein `null` zwischen gültigen Folgen ließ `Provider.episodes` in `src/api.ts:480` beim Lesen der ID abbrechen. Eine fehlende ID erzeugte zudem eine unbrauchbare Streamadresse. `Provider.epg` las bei `null` das Feld `title`. Beide Pfade prüfen jetzt die Zeilen vor der Umwandlung. Der Test `broken provider rows` in `tests/core.test.ts` scheiterte vorher mit einem TypeError und prüft die verbleibende Folge und Sendung.

### Ein verspäteter Fehler öffnet eine verlassene Serie

Im Kino-Layout bei der empfohlenen Serie auf Abspielen drücken, während der Anfrage zu Filmen wechseln und erst dann einen HTTP-Fehler liefern. Der Playwright-Test `Kino: a late series error` in `tests/ui/app.spec.ts` fand zuvor die Serienansicht über den Filmen. `playSeries` in `src/app.tsx:1110–1122` prüfte im Fehlerfall lediglich den letzten Fortsetzungsauftrag. Jetzt gelten für Erfolg und Fehler dieselben Prüfungen auf aktuellen Auftrag, Wiedergabe und Detailauswahl.

### HTML-Multiview versucht einen ausgefallenen Sender unbegrenzt zu öffnen

Nach mindestens 30 Sekunden Wiedergabe bricht die Verbindung ab. Auch jeder gescheiterte Neustart bezog sich in `src/multiview.tsx:62` noch auf den alten Wiedergabebeginn und setzte den Zähler zurück. Die Kachel blieb beim Laden hängen. Jetzt wird der alte Zeitpunkt nach dem ersten Ausfall verworfen. Der erweiterte UI-Test `multiview opens channel selection` simuliert 31 Sekunden, lehnt alle Neustarts ab und erreicht nach zwei Versuchen wieder die manuelle Senderwahl. Vorher blieb die Fehlermeldung aus.

### Multiview hängt bei nachträglich gesperrtem Speicher

Wird der Speicher nach der Anmeldung gesperrt, scheiterte die Anzeige bereits beim Lesen des einmaligen Hinweises in `src/multiview.tsx:174–177`. Bei einem Lesefehler erscheint nun der Hinweis erneut. Das Schließen funktioniert ohne Schreibzugriff. Der zuvor fehlgeschlagene Test `multiview can open and close if storage access is revoked` prüft Startfokus, OK und Zurück.

### Katalogaufbau erzeugt für jeden Stream denselben Adressanfang erneut

`Provider.stream` in `src/api.ts:274–310` normalisierte die Serveradresse und kodierte die Profilfelder für jeden der 50.000 Live- und Filmeinträge erneut. In einem getrennten CPU-Profil war der URL-Konstruktor der meistgetroffene JavaScript-Aufruf. Die Instrumentierung zählte 108.255 Konstruktionen im gesamten Ablauf. Mit einem gemeinsamen Präfix pro Antwort waren es 58.233. Der Wert umfasst auch Bildadressen und andere Anfragen. Es gibt keinen profilübergreifenden Cache.

## Gegenprüfung

- `src/app.tsx:827–941,953–982,993–1007,1175–1196` verwirft überholte Katalog-, EPG- und Detailantworten mit den vorhandenen Zählern. `src/player.ts:757–788` verwirft anstehende Start-, Suchlauf- und Wiederverbindungsaufträge beim Stoppen. Die globale Tastatur- und Sichtbarkeitsbehandlung wird in `src/app.tsx:1619–1641` abgebaut.
- `src/google-tv.ts:77–88,115–118` entfernt die Zuordnung geschlossener Kacheln und räumt den Nachrichtenempfänger auf. `GoogleTvActivity.java:217–240` meldet Hintergrund und Rückkehr und schließt die Kacheln beim Beenden. `TvTiles.java:37,67,92–107,205–206,223–227` begrenzt auf vier Fenster, pausiert die Player, schaltet die Lautstärke um und gibt Player und Videoansichten frei. Diese Java-Pfade wurden gelesen. Die Tests simulieren die Schnittstelle im Browser.

## Prüfungen

- Die gezielten Regressionstests schlugen vor der jeweiligen Änderung fehl und bestanden danach.
- `npm run check` bestand einschließlich TypeScript-Prüfung, 77 Tests und Bundle-Bau.
- `npm run test:ui -- --workers=4` bestand in 6,2 Minuten mit 141 erfolgreichen Tests und 9 übersprungenen Amazon-Fällen. Playwright nutzte für die zwei Dateien zwei Worker.
- `npm run test:ui:amazon` bestand mit 9 von 9 Tests, darunter vier Kacheln, Tonwechsel, Vollbild, Wiederverbindung nach Standby, Schließen und die ältere HTML-Variante.
- `npm run package` und `scripts/verify-package.mjs` liefen lokal für das moderne und das Tizen-5-Profil durch. Beide unsignierten Widgets hatten je 15 Dateien. Der Bytevergleich der gemeinsamen App-Dateien bestand. Beide Builds verwenden das Ziel `chrome63`.
- Für die Sandbox war der Worktree vorübergehend als Laufwerk Q eingebunden. Ein temporärer Node-Helfer ersetzte bei fehlgeschlagener Betriebssystemabfrage nur die Nutzerangabe für das Testwerkzeug. Der lokale Testserver lief unter 127.0.0.1. Die Tests änderten keine produktiven Zugangsdaten.

## Nicht behobene Funde und Empfehlungen

Kein weiterer bestätigter Defekt in den geprüften Abläufen. Bei einem Gerätemesslauf besonders auf die Dauer von Bereichswechseln und den Speicher der vier Decoder achten.

## Nicht geprüft

Kein echter Fernseher, kein Android-Build oder Hardwaredecoder, kein physischer Standby, keine echte Fernbedienung und kein realer Anbieter. Chromium 63 wurde nicht ausgeführt. Die Drosselung bildet GPU, RAM-Limit und Decoder einer TV-Box nur teilweise ab.

## Nachprüfung durch Claude

- Diff gelesen, keine Korrektur nötig.
- Eigene Messung mit Chromium, fünf Läufe je Stand nacheinander: Start 5.032 → 3.544 ms, JS-Heap 22,2 → 13,1 MiB. Bereichswechsel streuen von 8,1 bis 14,9 s, daraus folgt weder Vorteil noch Nachteil.
- TypeScript, 77 Tests und 9 Fire-TV-Tests grün. UI-Suite 138 bestanden, 11 übersprungen, ein Ausfall: `Kino: search types with the key grid`, Fokus auf `BODY` statt in den Treffern. Je 20 Wiederholungen unter Last ergaben im alten und im neuen Stand je einen Ausfall, die Änderungen sind also nicht die Ursache. Der Aussetzer ist noch nicht behoben.
- Zweitprüfung durch Antigravity: keine Regression. Sein Hinweis auf einen möglichen doppelten Verbindungs-Timer im Fire-TV-Multiview ist abgesichert, `open()` löscht den alten Timer jetzt selbst.
