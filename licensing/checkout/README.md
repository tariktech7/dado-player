# DadoPay

[Öffentliche Vorschau](https://dadopay.pages.dev/) und [separater Stripe-Testzweig](https://stripe-test.dadopay.pages.dev/). Die Vorschau verwendet ein fiktives Fire-TV-Gerät. Die Produktionskonfiguration bleibt im Demomodus. Die App enthält keine Zahlungsverknüpfung.

## Prüfen und bereitstellen

Vom Repository-Stamm aus `npm ci --prefix licensing`, `npm test --prefix licensing` und `npm run checkout:build --prefix licensing` ausführen. In `licensing/checkout` stellt Wrangler den Ordner `dist` im Pages-Projekt `dadopay` bereit. `--branch main` verwendet den öffentlichen Demomodus. `--branch stripe-test` verwendet die isolierte D1-Datenbank für Tests. `schema.sql` muss vor der ersten Nutzung in dieser Datenbank ausgeführt sein.

Für den Stripe-Testzweig sind ein Stripe-Testschlüssel, das Geheimnis des Test-Webhooks und ein eigener Test-Lizenzschlüssel erforderlich. Der Webhook unter `/api/stripe/webhook` verarbeitet Checkout-Abschlüsse, asynchrone Erfolgs- und Fehlerereignisse, Ablauf, Erstattungen und Streitfälle. Die Variablen heißen `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PAYMENT_SIGNING_JWK`, `PAYMENT_KEY_ID` und `ENROLLMENT_SECRET`. Für den privaten Adminbereich müssen `ACCESS_TEAM`, `ACCESS_AUD` und `ADMIN_EMAIL` gesetzt und die Access-Regeln für `/admin*` und `/api/admin/*` eingerichtet sein. Geheimnisse gehören in die Preview-Konfiguration von Cloudflare.

DadoPay verwendet für die einmalige Gerätefreischaltung Standard-Stripe-Checkout mit 10,00 EUR als Basispreis. Zugelassen sind Karten, Link und Amazon Pay. Kartenbasierte Wallets wie Apple Pay und Google Pay zeigt Stripe auf unterstützten Geräten und bei passender Konto-Konfiguration an. Stripe Managed Payments ist in der Session explizit deaktiviert. PayPal erfordert eine separat verfügbare und aktivierte Stripe-PayPal-Verbindung.

Die Cloudflare-Vorschau verwendet über `STRIPE_DEVICE_PRICE_ID` den festen Katalogpreis des Stripe-Sandbox-Produkts. Vor einer neuen Session prüft der Worker, dass der Preis aktiv, einmalig und exakt 1.000 EUR-Cent ist. Das Produkt enthält das Dado-Player-Logo. Die Sandbox-Einrichtung nimmt die steuerliche Konfiguration für den späteren Livebetrieb nicht vorweg.

Für den USD-Test kann die D7-ID eines fiktiven Geräts im Preview-Secret `STRIPE_TEST_US_DEVICE` hinterlegt werden. Nur für diese Kennung übergibt der Worker Stripe eine fiktive E-Mail mit dem Sandbox-Länderzusatz `+location_US`. Die Einstellung gehört ausschließlich in die Vorschau.

## Gerätekennung und Wiederherstellung

- Android, Google TV und Fire TV verwenden die Systemkennung, wenn das Gerät sie liefert. Kurze Hexwerte werden auf 16 Stellen aufgefüllt. Von älteren Clients gespeicherte TV-Kennungen bleiben als Lizenzkandidaten erhalten. Windows verwendet die Systemkennung, Samsung die DUID. iOS bleibt von der Gerätesperre ausgenommen.
- MAC-Adressen sind Suchmerkmale. Bei mehreren Treffern muss der Nutzer die D7-ID eingeben. Stimmen Plattform und registrierte MAC-Adresse überein und liegt das lokal gespeicherte, signierte Zertifikat noch vor, ordnet der Lizenzdienst die neue ID automatisch zu. Ein fremder Kauf lässt sich durch Eingabe seiner MAC-Adresse nicht übernehmen.
- Nach Verlust des lokalen Zertifikats kann der Käufer seine Bestellnummer, seine Kauf-E-Mail und die neue D7-ID eingeben. DadoPay prüft die bezahlte Bestellung in Stripe und sendet einen 15 Minuten gültigen Einmal-Link an die dort hinterlegte E-Mail-Adresse. Die Lizenz wird beim Bestätigen umgebunden. Ein späterer Refund betrifft dieselbe Bestellung. Alte Kaufnachweise verlieren spätestens nach sieben Tagen ihre Gültigkeit. Historische manuelle Freischaltungen ohne Kaufbeleg und ohne lokales Zertifikat können weiterhin über die private Lizenzverwaltung verbunden werden.
- Bei gleichbleibender Kennung kann der spätere vertrauenswürdige Registrierungsdienst verloren gegangene Zugangsdaten über `/api/device/recover` erneuern. Bestellnummer, Lizenzkennung und Testzeit bleiben dabei erhalten. Der Dienst muss den Gerätebesitz vor der Erneuerung prüfen. Die öffentliche D7-ID reicht dafür nicht.
- Wenn sich die Kennung ändert, prüft der Support zuerst den Zahlungsbeleg in Stripe. Im Adminbereich kann er den bezahlten Kauf mit der Stripe-Zahlungsreferenz, der alten und der neuen D7-ID sowie einem Grund neu zuordnen. Das Ziel muss registriert sein und darf keine offene oder aktive Bestellung haben. Die alte Geräte-ID erhält ab diesem Zeitpunkt keinen neuen Lizenznachweis. Ein bereits ausgegebener Offline-Nachweis läuft spätestens nach sieben Tagen ab. Eine spätere Rückerstattung betrifft weiterhin dieselbe Bestellung.
- LG verwendet derzeit eine Installationskennung. Der LGUDID-Zugriff erfordert laut Hersteller eine vorherige Einwilligung und ist auf Hardware zu prüfen. Auch Fire-TV-Geräte ohne nutzbare Systemkennung können nach Neuinstallation eine neue D7-ID bekommen. Für diese Fälle ist die Wiederherstellung anhand der Bestellung vorgesehen.

Für den Versand von Wiederherstellungslinks verwendet die Sandbox `RESEND_API_KEY`, `RECOVERY_FROM` und `RECOVERY_TEST_EMAIL`. Die Sandbox sendet ausschließlich an die freigegebene Testadresse.

## Widerruf in der Sandbox

Die öffentlichen Seiten verlinken Impressum, Datenschutz, Kaufinfo und Widerruf. Der öffentliche Demo-Worker nimmt keine Widerrufsdaten an. Der Test-Worker speichert einen bestätigten Testwiderruf mit Eingangszeit und zeigt ihn im privaten Adminbereich. Eine Eingangsbestätigung löst keine Rückerstattung aus.

Der Versand wird erst bei gesetzten Preview-Secrets `RESEND_API_KEY`, `WITHDRAWAL_FROM` und `WITHDRAWAL_TEST_EMAIL` angeboten. Der Absender muss beim E-Mail-Dienst verifiziert sein. Nur die freigegebene Testadresse darf im Testformular verwendet werden. Die Datenbank speichert den ursprünglichen Eingangszeitpunkt vor dem Versand. Bei einem vorübergehenden E-Mail-Fehler kann die Bestätigung mit denselben Angaben wiederholt werden. [Resend E-Mail senden](https://resend.com/docs/api-reference/emails/send-email) · [Idempotenz](https://resend.com/docs/dashboard/emails/idempotency-keys)

## Übergang in den Livebetrieb

Live-Pages und Lizenz-Worker müssen dieselbe Produktionsdatenbank verwenden. Dort zuerst `schema.sql` zusätzlich zu den Lizenzmigrationen anwenden. Der Lizenz-Worker stellt mit `CHECKOUT_PURCHASES=enabled` an v2-fähige Apps zeitlich begrenzte, signierte Kauflizenzen aus. Die Clients prüfen beim Start und ungefähr stündlich, solange sie laufen. Ein bestätigter Refund, eine Rückbuchung oder manuelle Sperre führt beim nächsten erfolgreichen Check zu einer signierten Ablaufantwort. Bestehende manuelle Dauerlizenzen bleiben gültig.

Neue Käufe speichern die D7-ID beim Checkout als Stripe-Referenz und in DadoPay. Nach einer Wiederherstellung kann die Bestellverwaltung über die ursprüngliche D7-ID und über die aktuelle Zuordnung suchen. Eine MAC-Adresse wird dazu nicht an Stripe gesendet.

Der Live-Checkout setzt `CHECKOUT_MODE=live`, `CHECKOUT_LIVE_APPROVED=true`, den ausschließlich live gültigen Stripe-Schlüssel und Webhook-Secret, eine aktive Live-Preis-ID für einmalig 10 EUR sowie die Live-Zahlungsmethoden-Konfiguration voraus. Produktion verwendet Gmail mit Sendeberechtigung für Kaufbestätigung, Wiederherstellung und Widerruf. Produktions-Secrets bleiben in Cloudflare. Der Sandbox-Preis, Testschlüssel und Sandbox-Ereignisse werden im Livebetrieb abgelehnt.

Der Produktions-Webhook kann bereits im Demomodus signierte Live-Ereignisse empfangen. Dabei bleiben Bestellungen deaktiviert. Der Stripe-Webhook „DadoPay Live“ empfängt acht Ereignisse zu Checkout, Erstattungen und Rückbuchungen. Preview und Produktion verwenden getrennte Signatur-Secrets und Datenbanken.

Vor dem Umschalten müssen ein öffentlicher v2-fähiger App-Stand, ein vollständiger Test auf einem realen Gerät, die Freigabe der Verbraucherinformationen, der automatische Versand der Vertragsbestätigung und der überwachte Widerrufsversand vorliegen.

Für Kaufbestätigungen den verifizierten Absender als `PURCHASE_FROM` und die freigegebene Vertragsbestätigung einschließlich Verbraucherinformationen als `PURCHASE_CONTRACT_TEXT` in Cloudflare hinterlegen. Die isolierte Vorschau sendet ausschließlich an `PURCHASE_TEST_EMAIL`. DadoPay legt die konkrete Nachricht beim ersten bestätigten Zahlungsereignis ab. Solange der E-Mail-Anbieter den Versand nicht annimmt, beantwortet DadoPay Stripe mit einem wiederholbaren Fehler und der Lizenzserver hält die Freischaltung zurück. Fehlt im Livebetrieb die vollständige Versandkonfiguration, bleibt das Zahlungsereignis unverarbeitet und Stripe kann es erneut zustellen. Die Bestellverwaltung zeigt ausstehende Bestätigungen an. Sobald die Versandstelle eine Referenz zurückmeldet, wird sie gespeichert. Automatische Wiederholungsversuche enden nach 23 Stunden, damit ein abgelaufener Idempotenzschlüssel nicht zu doppelten Bestätigungen führt.

### Gmail als Absender

Die Checkout-Adresse bleibt bei Cloudflare Pages. Wenn von dado7player@gmail.com versendet werden soll, Gmail per Google OAuth mit dem Scope gmail.send verbinden. Die drei OAuth-Werte GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET und GMAIL_REFRESH_TOKEN in der jeweiligen Cloudflare-Umgebung hinterlegen. DADO_MAIL_PROVIDER auf gmail und PURCHASE_FROM, RECOVERY_FROM sowie WITHDRAWAL_FROM auf dado7player@gmail.com setzen. In der Sandbox gelten weiterhin die drei freigegebenen Testempfänger.

Google-OAuth-Projekte im Status Testing stellen für diesen Scope Refresh-Tokens mit einer Gültigkeit von sieben Tagen aus. Das Produktionskonto ist über Googles persönlichen OAuth-Modus verbunden. Gmail bietet hier keinen serverseitigen Idempotenzschlüssel. Nach einer unklaren Versandantwort kann bei einem späteren Versuch dieselbe Bestätigung erneut versendet werden. Die gespeicherte Bestellnummer und Lizenz bleiben dabei identisch.
