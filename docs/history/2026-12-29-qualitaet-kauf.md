# Kauf, Lizenz und Gerätesync · 29.12.2026

Ausgangsstand `1bb593a` auf `feature/gpt-qualitaet`. Zeilenangaben im Bericht beziehen sich auf diesen Stand. Alle Versuche verwenden lokale Attrappen, synthetische Daten und für die Tests erzeugte Schlüssel.

## Behobene Fehler

### Parallele Kaufbestätigungen · mittel

Zwei verschiedene Webhooks für denselben bezahlten Auftrag trafen während des Mailversands ein. Beide verschickten die Bestätigung. In `licensing/checkout/confirmation.mjs:43–56` war der Versand zwischen Lesen und Schreiben ungeschützt. Eine atomare Reservierung in der bestehenden D1-Tabelle `checkout_limits` lässt einen Versand zu. Bei einem Fehler wird die Reservierung freigegeben, nach einem Abbruch nach 60 Sekunden. Der zweite Aufruf erhält bis dahin 503 und kann wiederholt werden. `parallel payment notifications deliver one confirmation per order` zählte vorher zwei Sendungen, jetzt eine. Der Ausfalltest mit erneutem Versand bleibt grün.

### Abweichende Belastung · hoch

Die Testbestellung über 1.000 Cent wurde mit einer Belastung über 500 Cent als bezahlt verbucht. `licensing/checkout/worker.mjs:181–193` verglich die Bestellsumme mit der Checkout-Sitzung, die Belastung selbst wurde übernommen. Der Worker prüft jetzt auch Betrag, Währung und gegebenenfalls den eingezogenen Betrag. Der ausgewiesene Betrag in Kundenwährung bleibt getrennt. `the settled charge must match the order before granting access` erhielt zuvor 200 und jetzt 400 für die inkonsistenten Daten. Eine korrigierte Zustellung funktioniert. Die Attrappe prüft den Datenvertrag, sie belegt keinen solchen Vorgang bei Stripe.

### Google Play und verknüpfte Geräte · hoch

Bei vorhandener Sperre des Hauptgeräts erhielt das verknüpfte Gerät noch eine Kauflizenz. `licensing/google-play.mjs:73` prüfte nur die direkte Geräte-ID. Die Prüfung umfasst jetzt auch die zugeordnete Haupt-ID. Zudem scheiterte die Wiederherstellung ohne das optionale Checkout-Schema in Zeilen 64–66 an der fehlenden Tabelle `checkout_limits`. Der Google-Endpunkt nutzt jetzt wie Amazon die Lizenz-Tabelle `rate_limits` mit eigenem Namensbereich und unverändertem Grenzwert. `Google Play restores with only licensing migrations and respects linked revocation` reproduzierte beide Fälle und besteht.

### Gerätesync bei voller Gruppe · mittel

Bei 8.000 Schlüsseln antwortete der Dienst für einen neuen Favoriten mit Erfolg, obwohl der Eintrag fehlte. `connect/device-sync.mjs:173–183` ignorierte ausgebliebene Einfügungen, `src/device_sync.rs:299–305` entfernte die bestätigte Änderung. Der Dienst prüft nach übersprungenen Schreibvorgängen, ob die Schlüssel gespeichert sind. Bei fehlenden Schlüsseln bleibt der Auftrag mit HTTP 409 wiederholbar. `a full sync group never acknowledges an unsaved favorite` prüft Überlauf, erneuten Versand nach Freigabe und Duplikate.

### Speicherausfall bei Kauf oder Sperre · hoch

Der Server bestätigt einen Kauf, aber das Gerät kann die Lizenzdatei nicht ersetzen oder der TV-Speicher ist voll. In `src/licensing.rs:435–443` und `SmartTV/client/src/licensing.ts:631–648` verhinderte der Speicherfehler das Anwenden der geprüften Antwort. Das betraf auch eine Sperre. Beide Clients wenden die verifizierten Angaben in der Sitzung an und zeigen den Speicherfehler. In `SmartTV/client/src/amazon-license.ts:164–170` gilt das auch für Fire TV. Die Bestätigung an Amazon erfolgt weiterhin erst nach dauerhafter Speicherung. Die eigentliche Logik liegt in dieser Datei, `amazon-store.ts` definiert die Schnittstelle.

Die Tests `verified_purchase_and_revocation_survive_a_local_write_error_in_session`, `verified checkout and refund take effect even if local storage is full` und `Fire TV applies a verified purchase in memory when the cache is full and defers fulfillment` scheiterten vor der Änderung. Sie prüfen den gesperrten Dateipfad, das Speicherlimit, Sperre oder Rückzahlung und die nachgeholte Amazon-Bestätigung.

### Unerwarteter Wechsel von Kauf auf Testzeit · hoch

Der Client startet mit einem noch gültigen Kauf. Bei einer erneuten Prüfung liefert der Dienst nur eine Testlizenz, etwa wenn die Kaufabfrage in `licensing/worker.mjs:293–308` nicht aktiv ist. Die bisherige Lizenz wurde in `SmartTV/client/src/licensing.ts:631–648` und `src/licensing.rs:435–443` ersetzt. Der Test `a signed purchase remains active during a 500 and ignores a trial fallback` zeigte nach dem Neustart den Wechsel auf Trial. Jetzt bleibt der Kauf bis zu seinem signierten Ende erhalten. Eine signierte Rückzahlung oder Sperre wirkt weiterhin unmittelbar. Der TV-Test umfasst HTTP 500, Neustart und Testantwort. Der entsprechende Rust-Pfad wurde gegen den TV-Pfad gelesen.

### Offline abgelaufene Testzeit · mittel

Beim Start ohne Netz bemerkte die App den Ablauf, speicherte ihn aber erst bei einer erfolgreichen Antwort oder einem späteren Fokuswechsel. Nach einer Uhrkorrektur konnte sie beim nächsten Start wieder Testzeit anzeigen. `src/licensing.rs:312–329,435–445` und `SmartTV/client/src/licensing.ts:183–218,422–493` speichern den beobachteten Ablauf jetzt auch ohne Netz. Der Zeitwert für eine Testlizenz wird auf ihr signiertes Ende begrenzt. `offline_trial_expiry_persists_without_a_successful_refresh` und `a trial already expired at offline startup stays expired after clock correction` scheiterten vorher.

## Prüfergebnisse

| Prüfung | Ergebnis |
|---|---|
| `licensing/ npm test` | 34 bestanden, 0 Fehler |
| `connect/ npm test` | 17 bestanden, 0 Fehler |
| `SmartTV/client npm run check` | Typprüfung, 75 Tests und Build bestanden |
| `cargo test --locked --all-targets` | 183 bestanden, 0 Fehler, 6 regulär ignoriert |
| `cargo fmt --all -- --check` und `git diff --check` | bestanden |

Die Windows-Sandbox verweigerte esbuild den Zugriff auf einen übergeordneten Ordner. Der TV-Check lief deshalb mit demselben Worktree als temporärem Laufwerk Q. Für den temporären Ordner von tsx ersetzte ein lokaler Node-Vorlader den fehlgeschlagenen Aufruf `os.userInfo()` bei `uv_os_get_passwd` durch eine Testkennung. Die Tests und der Produktbuild verwenden keine geänderten Abhängigkeiten. Laufwerkszuordnung und Vorlader wurden entfernt.

## Gegenprüfung und Ausrollreihenfolge

- Keine Datenbankänderung und keine Migration. Die vorhandenen Tabellen und Antwortformate reichen aus. Empfehlung für eine spätere Freigabe durch Tarik ist zuerst die Worker und danach die Clients zu aktualisieren. Es wurde nichts ausgerollt.
- Die vorhandenen Tests prüfen unter anderem ungültige Signaturen, mehrfach eintreffende Webhooks, Rückzahlungen vor verspäteten Erfolgsmeldungen, Teilrückzahlung, Streitfall, Übertragung an ein Ersatzgerät, manuelle Sperren und abweichende Store-Produkte. Für ein bestätigtes Teilrefund gilt weiterhin das bisherige Verhalten.
- Verwaltung und Datenzugriff wurden anhand der vorhandenen Tests und Codepfade geprüft. Dazu gehören die Bindung an die freigegebene Identität, Origin-Prüfungen, SQL-Parameter, Textausgabe, Mailadressprüfung, Fehlermeldungen und Ratenlimits. Die lokalen Tests ersetzen keine Abnahme der produktiven Access-Konfiguration.
- Connect verschlüsselt gespeicherte Vorlagen und Nachrichten mit ihrem Zuordnungskontext (`connect/worker.mjs:97,137,178`). In `connect/device-sync.mjs:12–29,64–111` entstehen Codes mit Systemzufall und zehn Minuten Laufzeit. Die Zuordnung erfordert Zustimmung. `connect/worker.mjs:163–165` begrenzt Anfragen pro IP und Gerät. Die Tests prüfen unter anderem einmalige Verwendung, Ablauf, fremde Konten, fehlende Freigabe und die Bestätigung erst nach lokalem Speichern. Der Abgleich überträgt Favoriten und Verlauf unter einer Anbieterkennung.

## Nicht behoben und Empfehlungen

- **Langer Dienstausfall.** DadoPay und Google Play verwenden zeitlich begrenzte signierte Nachweise. Eine gültige gespeicherte Lizenz bleibt bei Netzfehlern nutzbar. Über das signierte Ende hinaus ist das für diese Varianten nicht garantiert. Die vorhandene Ablaufregel und die Widerrufswirkung bleiben erhalten. Eine längere Offlinefrist muss mit dem Aussteller abgestimmt werden. Fire TV besitzt eine eigene Offline-Regel.
- **Lokaler Speicher dauerhaft unbeschreibbar.** Nach Neustart kann die zuletzt geschriebene Lizenz veraltet sein. Das betrifft auch eine Sperre. Nach Speicherreparatur online erneut prüfen. Ohne verlässliche Uhr und ohne Server ist die verstrichene Zeit zwischen abgeschalteten Sitzungen nicht vollständig belegbar.
- **Versandgrenzen.** Ein Prozessabbruch nach Annahme der Mail beim Anbieter und vor Speicherung des Versandbelegs lässt eine Restunsicherheit. Die Reservierung verhindert parallele Sendungen, garantiert aber keine einmalige externe Zustellung. Nach der bestehenden 23-Stunden-Grenze in `licensing/checkout/confirmation.mjs:4,47` sind offene Bestätigungen manuell zu prüfen.

## Nicht geprüft

Keine echten Zahlungen, Webhooks, Store-Konten, Live-Dienste, produktiven Schlüssel, E-Mail-Zustellungen oder D1-Regionen. Lokales SQLite simuliert die D1-Abfragen und Transaktionen. Kein Penetrationstest. Android-Java samt `StoreBilling.java` und `TvStore.java` sowie die JNI-Übergänge wurden gelesen, auf einem Gerät weder ausgeführt noch kompiliert. Für die spätere Geräteprüfung Kauf, verzögerte Meldung, Neuinstallation, Kontowechsel, Rückzahlung und einen Ausfall während der Bestätigung getrennt prüfen.

## Nachprüfung durch Claude

- **Abweichende Belastung:** Die Prüfung vergleicht jetzt `payment_intent.amount_received` und `currency` statt der Werte der Belastung. [Stripe sichert zu](https://docs.stripe.com/payments/currencies/localize-prices/adaptive-pricing), dass Sitzung und PaymentIntent bei Fremdwährungen in der Bestellwährung bleiben. So kann kein Käufer mit anderer Währung an der neuen Prüfung scheitern.
- **Gerätesync bei voller Gruppe zurückgenommen:** Die Antwort 409 hätte bei 8.000 Einträgen den gesamten Abgleich dauerhaft verhindert, auch das Empfangen und Änderungen an vorhandenen Einträgen. Der ursprüngliche Fehler bleibt offen: Ein neuer Eintrag geht dann nicht an andere Geräte. Empfehlung: abgelehnte Schlüssel in der Antwort nennen und in den Apps vormerken, oder alten Verlauf verdrängen.
- `connect/` ist damit unverändert (16 Tests).
