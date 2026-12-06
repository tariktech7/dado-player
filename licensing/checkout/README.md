# DadoPay

[Öffentliche Vorschau](https://dadopay.pages.dev/) und [separater Stripe-Testzweig](https://stripe-test.dadopay.pages.dev/). Die Vorschau verwendet ein fiktives Fire-TV-Gerät. Eine echte Zahlungsannahme ist im Worker gesperrt. Die App enthält keine Zahlungsverknüpfung.

## Prüfen und bereitstellen

Vom Repository-Stamm aus `npm ci --prefix licensing`, `npm test --prefix licensing` und `npm run checkout:build --prefix licensing` ausführen. In `licensing/checkout` stellt Wrangler den Ordner `dist` im Pages-Projekt `dadopay` bereit. `--branch main` verwendet den öffentlichen Demomodus. `--branch stripe-test` verwendet die isolierte D1-Datenbank für Tests. `schema.sql` muss vor der ersten Nutzung in dieser Datenbank ausgeführt sein.

Für den Stripe-Testzweig sind ein Stripe-Testschlüssel, das Geheimnis des Test-Webhooks und ein eigener Test-Lizenzschlüssel erforderlich. Der Webhook unter `/api/stripe/webhook` verarbeitet Checkout-Abschlüsse, asynchrone Erfolgs- und Fehlerereignisse, Ablauf, Erstattungen und Streitfälle. Die Variablen heißen `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PAYMENT_SIGNING_JWK`, `PAYMENT_KEY_ID` und `ENROLLMENT_SECRET`. Für den privaten Adminbereich müssen `ACCESS_TEAM`, `ACCESS_AUD` und `ADMIN_EMAIL` gesetzt und die Access-Regeln für `/admin*` und `/api/admin/*` eingerichtet sein. Geheimnisse gehören in die Preview-Konfiguration von Cloudflare.

DadoPay verwendet für die einmalige Gerätefreischaltung Standard-Stripe-Checkout mit 10,00 EUR als Basispreis. Zugelassen sind Karten, Link und Amazon Pay. Kartenbasierte Wallets wie Apple Pay und Google Pay zeigt Stripe auf unterstützten Geräten und bei passender Konto-Konfiguration an. Stripe Managed Payments ist in der Session explizit deaktiviert. PayPal erfordert eine separat verfügbare und aktivierte Stripe-PayPal-Verbindung.

Die Cloudflare-Vorschau verwendet über `STRIPE_DEVICE_PRICE_ID` den festen Katalogpreis des Stripe-Sandbox-Produkts. Vor einer neuen Session prüft der Worker, dass der Preis aktiv, einmalig und exakt 1.000 EUR-Cent ist. Das Produkt enthält das Dado-Player-Logo. Die Sandbox-Einrichtung nimmt die steuerliche Konfiguration für den späteren Livebetrieb nicht vorweg.

Für den USD-Test kann die D7-ID eines fiktiven Geräts im Preview-Secret `STRIPE_TEST_US_DEVICE` hinterlegt werden. Nur für diese Kennung übergibt der Worker Stripe eine fiktive E-Mail mit dem Sandbox-Länderzusatz `+location_US`. Die Einstellung gehört ausschließlich in die Vorschau.

## Gerätekennung und Wiederherstellung

- Android, Google TV und Fire TV verwenden die Systemkennung, wenn das Gerät sie liefert. Kurze Hexwerte werden auf 16 Stellen aufgefüllt. Von älteren Clients gespeicherte TV-Kennungen bleiben als Lizenzkandidaten erhalten. Windows verwendet die Systemkennung, Samsung die DUID. iOS bleibt von der Gerätesperre ausgenommen.
- MAC-Adressen sind Suchmerkmale. Bei mehreren Treffern muss der Nutzer die D7-ID eingeben. Die MAC-Adresse allein berechtigt zur Abfrage der Geräteübersicht, jedoch weder zum Abruf einer bestehenden Lizenz noch zum Wechsel der gebundenen Geräte-ID.
- Bei gleichbleibender Kennung kann der spätere vertrauenswürdige Registrierungsdienst verloren gegangene Zugangsdaten über `/api/device/recover` erneuern. Bestellnummer, Lizenzkennung und Testzeit bleiben dabei erhalten. Der Dienst muss den Gerätebesitz vor der Erneuerung prüfen. Die öffentliche D7-ID reicht dafür nicht.
- Wenn sich die Kennung ändert, prüft der Support zuerst den Zahlungsbeleg in Stripe. Im Adminbereich kann er den bezahlten Kauf mit der Stripe-Zahlungsreferenz, der alten und der neuen D7-ID sowie einem Grund neu zuordnen. Das Ziel muss registriert sein und darf keine offene oder aktive Bestellung haben. Die alte Geräte-ID erhält ab diesem Zeitpunkt keinen neuen Lizenznachweis. Ein bereits ausgegebener Offline-Nachweis läuft spätestens nach sieben Tagen ab. Eine spätere Rückerstattung betrifft weiterhin dieselbe Bestellung.
- LG verwendet derzeit eine Installationskennung. Der LGUDID-Zugriff erfordert laut Hersteller eine vorherige Einwilligung und ist auf Hardware zu prüfen. Auch Fire-TV-Geräte ohne nutzbare Systemkennung können nach Neuinstallation eine neue D7-ID bekommen. Für diese Fälle ist die Wiederherstellung anhand der Bestellung vorgesehen.

Der Test prüft Preise in Basis- und Präsentationswährung, Gerätebestätigung, QR-Einlösung, doppelte und verspätete Webhooks, Rückbuchungen, Erstattungen, Neuinstallation bei stabiler Kennung und Wiederherstellung bei geänderter Kennung. Vor dem Livebetrieb müssen die Geräte-Registrierung mit Besitznachweis, die App-Anbindung, der vollständige Stripe-Test mit EUR und USD und die rechtlichen Checkout-Angaben abgenommen sein.
