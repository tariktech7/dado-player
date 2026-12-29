# Manuelle Dado-Freischaltungen

Android, Windows, Samsung, LG, Google TV und Fire TV verwenden eine siebentägige Testversion mit manueller Freischaltung. iOS behält die Ausnahme.

## Bedienung

1. Kunde öffnet Einstellungen und startet die Testversion einmal online. Der Server speichert den Beginn; eine Neuinstallation desselben erkannten Geräts beginnt keine neue Frist.
2. Kunde nennt die angezeigte Geräte-ID oder eine registrierte MAC-Adresse. Rohkennungen bleiben am Gerät; der Dienst speichert Fingerabdrücke und MAC-Hashes. Windows kann mehrere Netzwerkadressen anzeigen.
3. Zahlung selbst prüfen. Preis und Zahlungsabwicklung sind außerhalb dieses Systems.
4. [Private Verwaltung öffnen](https://dado-admin.dado-licensing.workers.dev/admin), mit dem für „Nur Tarik“ zugelassenen Konto anmelden, Gerätekennung suchen, Ziel prüfen und dauerhaft freischalten. Eine kurze Referenz ist optional.
5. Zeigt die Suche nach der MAC-Adresse zwei IDs desselben physischen Geräts, beim zweiten Eintrag „Mit … zusammenführen“ auswählen und die Kennungen bestätigen. Das funktioniert auch bei zwei freigeschalteten IDs. Beide verwenden danach die Freischaltung und die Testzeit des Haupteintrags. Die ursprünglichen Einträge und Zahlungsreferenzen bleiben gespeichert.
6. Im Notfall unter „Weitere IDs“ die betreffende Verknüpfung lösen. Damit gilt wieder der ursprüngliche Status dieser ID. Der Lizenzserver verbindet dieses Paar danach nicht mehr automatisch. Eine ausdrückliche Korrektur über die Verwaltung ist weiter möglich.
7. Mit „Freischaltung sperren“ eine manuelle Sperre für den Haupteintrag und seine verknüpften IDs setzen. „Sperre aufheben“ entfernt diese Sperre. Eine Stripe-Erstattung oder separat gesetzte Zahlungssperre bleibt wirksam. Die Geräteübersicht zeigt die freigeschalteten, gesperrten und bisher nur getesteten Geräte. Neue Clients prüfen manuelle Sperren beim Start und ungefähr stündlich, wenn sie online sind. Eine bereits gespeicherte Dauerlizenz in einem alten Offline-Build benötigt einen aktualisierten Client, um Sperren zu übernehmen.
5. Kunde wählt „Freischaltung abrufen“. Erst nach erfolgreicher Signaturprüfung und Speicherung zeigt die App „Unlimited“. Danach keine automatischen Lizenz-Serveraufrufe. Auf dem Fernseher wird die gespeicherte Freischaltung bei Bedarf beim Start abgerufen.

## Verhalten der Apps

- Ohne gespeicherte Lizenz erscheint vor Anmeldung und Katalog ein eigener Startbildschirm. Windows 0.5.8 und Samsung 0.1.8 trennen „7 Tage kostenlos testen“ und „Freischaltung abrufen“ auch technisch. Nur der Teststart darf einen Trial anlegen. Ohne genehmigte Dauerlizenz meldet der Freischaltabruf „Noch keine Freischaltung vorhanden“ und startet keinen Trial. Beide Clients lehnen bei dieser Aktion auch eine gültig signierte Trial-Antwort ab. Bereits gestartete Testfristen bleiben erhalten.
- Während einer Testversion zeigt die Navigation unter dem App-Namen die verbleibenden Tage. Eingeklappt bleibt eine Kurzform sichtbar. Die Anzeige aktualisiert sich lokal; sie verursacht keine zusätzlichen Serverabfragen. Bei Dauerfreigabe entfällt der Trial-Hinweis.
- Ab Windows 0.5.7: kompakte, bei kleinen Fenstern scrollbar bleibende Karte mit D7-Logo. Angezeigt und als MAC-Suchalias registriert wird derselbe bevorzugte Netzwerkadapter; virtuelle Wi-Fi-Direct-/VPN-Duplikate werden ausgefiltert. Die Gerätebindung bleibt unverändert.
- Nach genau 7 × 24 Stunden erscheint „Deine Testzeit ist abgelaufen“. Katalog und Wiedergabe bleiben gesperrt, auch im Windows-TV-Modus. Laufende Wiedergabe wird beendet. MAC-Adresse (sofern verfügbar), Geräte-ID, Fehlermeldungen und „Freischaltung abrufen“ bleiben erreichbar. Das ist unabhängig vom IPTV-Anbieterlogin. Es werden keine Profile oder Favoriten gelöscht.
- Google TV und Fire TV verwenden die Android-Gerätekennung oder eine im Android-Host gespeicherte Ersatzkennung. Der Host liefert eine bereits verwendete Ersatzkennung auch dann für die Lizenzprüfung mit, wenn Android später wieder eine Gerätekennung meldet. Bei einer verspäteten Host-Antwort verwendet die App die letzte bekannte Bindung oder eine lokal gespeicherte vorläufige Kennung. Ist die MAC-Adresse nicht verfügbar, erfolgt die Freischaltung über die angezeigte Geräte-ID.
- Eine gültige gespeicherte Lizenz hat Vorrang. Der TV-Client berücksichtigt frühere Fire-TV- und Google-TV-Bindungen mit der Plattform `samsung` sowie eine gespeicherte Samsung-DUID bei vorübergehendem Ausfall der Geräte-API. Fehlt das lokale Lizenzzertifikat, darf der Freischaltabruf bekannte Kennungen beim Lizenzdienst prüfen. Beim ausdrücklichen Teststart wird eine vorhandene Testfrist übernommen, bevor eine neue angelegt werden kann. Sind sämtliche früheren Kennungen nach dem Löschen der App-Daten verloren, ist eine Freischaltung über die neue Geräte-ID nötig.
- TV-Apps prüfen bei jedem Start einmal auf eine Freischaltung, solange lokal keine gültige Dauerlizenz vorliegt. Windows und Android prüfen den Teststatus nach ihrem bestehenden Zeitplan. Die Abfragen starten oder verlängern keine Testphase. Eine abgelaufene Testphase sperrt die Wiedergabe lokal.
- Fehlen auf einem TV sowohl eine verlässliche Geräte-ID als auch die MAC-Adresse, erscheint „Ohne Gerätekennung fortfahren“. Die Ausnahme gilt für die laufende Sitzung. Sie speichert keine Lizenz und startet keine Testzeit. Beim nächsten App-Start prüft die App die Kennungen erneut.
- Netzfehler entziehen keine noch gültige Test- oder Dauerlizenz. Eine abgelaufene Testversion bleibt auch bei Netzfehler gesperrt. Eine fehlende/beschädigte lokale Lizenz kann über denselben Knopf wiederhergestellt werden; ein bereits abgelaufener Server-Trial beginnt dadurch nicht erneut.
- Eine gespeicherte Dauerlizenz wird beim Start lokal kryptografisch und auf Gerätebindung geprüft. Sie hat kein Ablaufdatum. Weder Neustart noch Standby lösen automatische Serverabfragen aus. Der ausdrücklich gewählte Wiederherstellungsabruf benötigt weiterhin Internet.

Der öffentliche Dienst ist https://dado-license.dado-licensing.workers.dev. Er stellt keine Verwaltungsoberfläche bereit. `dado-licensing.workers.dev` allein ist keine Website.

## Cloudflare Access

Die Anwendung schützt den Worker `dado-admin`. Ihr öffentlicher Hostname lautet **dado-admin.dado-licensing.workers.dev**, Pfad `admin*`. In der Dashboard-Eingabe: Subdomain `dado-admin`, Domain `dado-licensing.workers.dev`. Ein leerer Subdomain-Eintrag leitete nach erfolgreichem Login auf die nicht existierende Basisadresse zurück (NXDOMAIN); am 14.11. korrigiert und angemeldete Suche im Browser geprüft.

`Nur Tarik` bleibt eine Allow-Regel für die Eigentümer-E-Mail. Kein Everyone, kein Bypass. Der Worker prüft zusätzlich die authentisierte Identität. `dado-license` bleibt für Geräte ohne Admin-Login erreichbar. Den öffentlichen API-Worker nicht zur privaten Access-Anwendung hinzufügen.

## Öffentliche API: strikt getrennte Aktionen

Alle drei Aktionen verwenden POST und dieselbe Gerätebindung:

| Pfad | Verhalten |
| --- | --- |
| `/v1/trial/start` | Einziger Einstieg zum Anlegen eines Trials. Wiederholung behält den bisherigen Beginn und Ablauf; eine bestehende Dauerfreigabe bleibt dauerhaft. |
| `/v1/license` | Nur vorhandenen Lizenzstatus abrufen, z. B. während eines bestehenden Trials. Unbekanntes Gerät: HTTP 404, kein neuer Trial. |
| `/v1/license/activation` | Ausschließlich genehmigte Dauerlizenz. Ohne Freigabe HTTP 404/409 mit `NOT_APPROVED`; kein Trial-Dokument und kein neuer Geräteeintrag. |

Ältere Lizenz-Betas benötigen zum erstmaligen Teststart ein Update: Der bisherige allgemeine Abruf darf seit dieser Korrektur keinen Trial mehr erzeugen. Vorhandene signierte Trials und Dauerlizenzen bleiben gültig. Eine Freigabe setzt weiterhin einen bereits registrierten Gerätedatensatz voraus.

## Lokaler Verwaltungsweg

`Freischalten.cmd` in diesem Ordner öffnen. Das Werkzeug verwendet die vorhandene Wrangler-Anmeldung und fragt Gerätekennung, ausdrückliche Bestätigung und Referenz ab. Node.js und die Abhängigkeiten dieses Ordners sind nötig (`npm ci`). Bei abgelaufener Anmeldung selbst `npx wrangler login` ausführen.

Für technische Nutzung: `node admin-cli.mjs lookup <Geräte-ID>`; zum Genehmigen `node admin-cli.mjs approve <Geräte-ID> --confirm <dieselbe-Geräte-ID> --reference <Referenz>`.

## Betrieb und Grenzen

- Öffentliches Vertrauen: `public-config.json` enthält nur URL und öffentlichen ES256-Schlüssel. Private Schlüssel niemals ins Repository, in Pakete oder Kundenbrowser schreiben.
- `SIGNING_JWK` liegt ausschließlich als Cloudflare-Secret im API-Worker. Die lokale Sicherung `.local/signing-key.dpapi` ist an den Windows-Benutzer und dessen Entschlüsselungsmöglichkeit gebunden. Das ist noch keine portable Notfallsicherung für einen anderen PC. Vor produktivem Verkauf zusätzlich sichere, getestete Schlüsselsicherung und Datenbankexport einrichten.
- Dauerlizenzen sind absichtlich offline und unbefristet. Bereits ausgegebene Dokumente lassen sich ohne erneute Prüfung nicht aus der Ferne sperren. Geräte-/Plattform-Reset kann Wiederherstellung oder manuelle Zuordnung erfordern.
- Der Trial verwendet Serverbeginn, signierte Zeit, gespeicherten Höchststand und monotone Laufzeit. Ein manipulationssicherer Offline-Client wird nicht versprochen.
- Free-Kontingente sind begrenzt. Kein kostenpflichtiger Tarif wird durch die Deploy-Skripte ausgewählt. Nutzung im Cloudflare-Dashboard überwachen.
- Web-Verwaltung bietet derzeit Suche und Einzelgenehmigung mit Audit-Protokoll; CSV-Import, Exportoberfläche und vollständige Protokollansicht sind noch offen.

## Bestehende Nutzer beim Update schützen

Pflicht bei jeder Änderung am Lizenzserver (Tariks Vorgabe vom 29.12.2026). Alle Befehle in `licensing/`:

1. `node scripts/check-users.mjs backup` speichert die Live-Datenbank in `licensing/.local/backups/` des Haupt-Checkouts und liest sie zur Probe zurück. Die Dateien enthalten Kundendaten und gehören nicht in Git.
2. `node scripts/check-users.mjs replay BACKUP ALTER_COMMIT` fragt lokal jedes Gerät mit dem laufenden und dem neuen Code ab. Jede Abweichung muss gewollt sein, sonst nicht ausrollen.
3. Direkt vor dem Ausrollen erneut sichern, dann bereitstellen.
4. Noch einmal sichern und `node scripts/check-users.mjs compare BACKUP NEUES_BACKUP` ausführen. Das meldet fehlende oder geänderte Zeilen und jedes Gerät mit anderer Lizenz. Echte Käufe in der Zwischenzeit erscheinen dort ebenfalls.

Zurück zum alten Code: `npx wrangler rollback VERSION --config wrangler.jsonc`, für `dadopay` den alten Commit neu bereitstellen. Datenbank: Backup oder `npx wrangler d1 time-travel`, nur nach Tariks Ja, weil neuere Käufe sonst verloren gehen. Der Probelauf deckt Stripe-Webhooks und die Kaufprüfung bei Amazon nicht ab, dafür gelten die Tests.

## Prüfen und bereitstellen

`npm test` prüft mit SQLite und separaten Testschlüsseln Trial, Gerätebindung, manuelle Genehmigung, Rollen, Zeitgrenzen, Origin-Prüfung und Limits. Vor dem Deployment beide Dienste auf dasselbe Schema bringen: `npx wrangler d1 migrations apply dado-licenses --remote --config wrangler.jsonc`. Danach beide Dienste mit `npx wrangler deploy --config wrangler.jsonc` und `npx wrangler deploy --config wrangler.admin.jsonc` bereitstellen. Vor einer Neuinstallation Datenbank und bestehende Schlüssel erhalten; keine neue Signieridentität über eine vorhandene schreiben.

Samsung: `npm run check`, `npm run test:ui`, Paket signieren und `verify:package` mit dem tatsächlichen Paketpfad aufrufen. UI-Tests erzeugen eigene Testschlüssel; Testbundles dürfen nicht verteilt werden. Paketprüfung ersetzt keinen Installationstest auf dem TV.

## Separates Dado Connect ab 0.7.0

Senderkonten und Profilversand verwenden getrennten Worker und Datenbank. Kontogenehmigung verleiht KEINE Unlimited-Lizenz. Zusätzliche geschützte Kontoverwaltung unter /admin/connect. Siehe ../connect/README.md.
