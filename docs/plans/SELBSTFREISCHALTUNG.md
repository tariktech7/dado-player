# Dado Player selbst freischalten

Entwurf für einen Einmalkauf pro Gerät zu **10,00 €**. Stripe Checkout bietet für geeignete Käufer den umgerechneten Betrag in US-Dollar an. Die [Vorschau unter dadopay.pages.dev](https://dadopay.pages.dev/) und die getrennte Cloudflare-Testumgebung stehen bereit. Der [technische Betrieb](../../licensing/checkout/README.md) beschreibt Stripe-Test, Gerätekennung und Wiederherstellung.

## Kaufablauf

1. Solange das Gerät keine aktive Freischaltung hat, steht unten rechts **Freischalten: dadopay.pages.dev**. Der Hinweis bleibt an einer festen Stelle in der App-Oberfläche und in **Lizenz & Gerät**. Beim Abspielen ohne eingeblendete Steuerung bleibt das Video frei. Sobald die App eine bestehende oder neu erworbene Freischaltung verifiziert, blendet sie den Link und den Kauf-QR sofort aus. Das gilt auch beim Offline-Start mit gültigem Lizenznachweis. Die Geräteangaben bleiben in **Lizenz & Gerät** abrufbar.
2. Der Kurzlink und der QR-Code öffnen dasselbe mobile Formular. Bei manueller Eingabe akzeptiert es eine D7-Geräte-ID oder eine MAC-Adresse. Liefert eine MAC-Adresse mehrere passende Geräte oder ist sie unbekannt, fragt das Formular nach der D7-ID. Vor dem Checkout zeigt es Plattform, Ende der Gerätekennung und den Verlauf der Testzeit. Der Käufer bestätigt ausdrücklich, dass es sein Gerät ist. Ist für dieses Gerät bereits ein Kauf vorhanden, zeigt das Portal den vorhandenen Status.
3. Der QR-Code aus **Lizenz & Gerät** öffnet das Formular mit vorausgewähltem Gerät. Die App fordert dafür einen kurzlebigen Zufallscode an. Der QR-Code übergibt ihn im URL-Fragment, das Formular tauscht ihn per POST ein. Geräte-ID und MAC stehen dadurch weder in der QR-Adresse noch in Referrer-Headern. Die Seite entfernt das Fragment nach dem Einlösen. Bei fehlender Verbindung bleibt der Kurzlink sichtbar.
4. Das Gerät kann sich vor dem ersten Kauf registrieren, ohne die siebentägige Testzeit zu starten. Bei vorhandenen Geräten bleiben bisherige D7-Bindungen und bekannte MAC-Aliasse erhalten. Wenn das Gerät im Notzugang weder eine verlässliche ID noch eine MAC-Adresse hat, bietet die Seite Hilfe zur Gerätezuordnung an. Ein Checkout setzt ein eindeutig zugeordnetes Gerät voraus.
5. Der Cloudflare Worker legt die Bestellung mit Preis, Währung und Gerätebezug an und öffnet Stripe Checkout. Der Kunde sieht nach der Rückkehr den Bestellstatus. Die App kann die Freischaltung über ihren bestehenden Abruf nachladen. Ist der Lizenzbildschirm geöffnet, kann die App während eines begonnenen Kaufs kurz auf Bestätigung prüfen. Nach erfolgreicher Freigabe verschwinden Hinweis und Kauf-QR.

Cloudflare Pages stellt das Formular auf seiner kostenlosen Projektadresse direkt auf der Startseite bereit. Die Zahlung läuft auf der gehosteten Stripe-Seite. [Cloudflare Pages](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/) · [Cloudflare-Free-Kontingente](https://developers.cloudflare.com/pages/platform/limits/) · [Stripe Checkout](https://stripe.com/de/payments/checkout)

## Zahlungsgebühren

| Zahlungsweg | Gebühr im Standardtarif | Auszahlung vor Steuern bei 10,00 € |
| --- | ---: | ---: |
| Stripe Checkout, EWR-Standardkarte | 1,5 % + 0,25 € | ca. 9,60 € |
| Mollie, EWR-Verbraucherkarte | 1,8 % + 0,25 € | ca. 9,57 € |
| Mollie, SEPA-Überweisung | 0,25 € | 9,75 € nach Zahlungseingang |

Bei Karten hängen die Kosten von Kartentyp und Herkunft ab. Die Tabelle zeigt Auszahlungen nach Zahlungsgebühren und vor Steuern, Rückbuchungen und optionalen Zusatzleistungen. Für den Start ist **Stripe Checkout mit Karten und verfügbaren Wallets** vorgesehen. [Stripe-Preise](https://stripe.com/de/pricing) · [Mollie-Kartenpreise](https://www.mollie.com/de/payments/credit-card) · [Mollie-Preise](https://www.mollie.com/de/pricing)

Der Basispreis wird als 1.000 EUR-Cent geführt. Für die US-Dollar-Zahlung soll Stripe Adaptive Pricing den konkreten Betrag im Checkout anzeigen. Stripe rechnet seine Wechselkursgebühr von 2–4 % in den angezeigten lokalen Betrag ein. Der USD-Betrag kann sich mit dem Wechselkurs ändern. Die Abnahme prüft einen US-Checkout im Testmodus. [Stripe Adaptive Pricing](https://support.stripe.com/questions/adaptive-pricing)

## Bestellung und Freigabe

- D1 speichert die interne Bestellreferenz, Gerätebindung, den EUR-Basispreis und den tatsächlich gezahlten Betrag mit Währung getrennt. Hinzu kommen Status, Zeitpunkte und Zahlungsreferenzen. Stripe erhält die interne Bestellreferenz zur Zuordnung. Kartenangaben bleiben im Checkout des Zahlungsanbieters.
- Der Worker prüft die Webhook-Signatur am unveränderten Request-Body und gleicht Bestellreferenz, Betrag, Währung und bestätigten Zahlungsstatus ab. Die Rückkehrseite zeigt nur den gespeicherten Stand. Ausstehende Zahlungen lösen erst nach Bestätigung eine Freigabe aus.
- Der Worker verbucht Webhook und Zustandswechsel zusammen. Eindeutige Event- und Zahlungsreferenzen verhindern Doppelfreigaben bei Wiederholungen. Bei verspäteten oder widersprüchlichen Events entscheidet der aktuelle Status beim Zahlungsanbieter. Ein altes Zahlungsereignis darf eine gesperrte Lizenz nicht reaktivieren. Doppelte Checkouts für dasselbe Gerät werden vermieden. Gehen dennoch zwei Zahlungen ein, erscheinen beide im Adminbereich zur Klärung.
- Der private Adminbereich hinter dem vorhandenen Cloudflare Access bekommt eine Suche nach D7-ID, MAC, Bestellnummer und Zahlungsreferenz. Die Ansicht zeigt Betrag, Gebühren und Nettoerlös, soweit vom Anbieter verfügbar, Plattform, Zahlungseingang, Erstattung oder Rückbuchung sowie den letzten erfolgreichen Lizenzabruf. MAC-Suche verwendet die vorhandenen Hash-Aliasse. D7 bleibt die Support-Referenz. Jede manuelle Freigabe, Sperre oder Wiederfreigabe erhält einen Zeitstempel und einen Grund.

[Stripe-Zahlungsbestätigung für Checkout](https://docs.stripe.com/checkout/fulfillment) · [Stripe-Rückbuchungen](https://docs.stripe.com/disputes/how-disputes-work)

## Rückerstattung und Entzug

Die heutigen Dauerlizenzen sind unbefristet und funktionieren offline. Ein bereits ausgegebenes Zertifikat kann der Server auf einer alten App nicht zurückholen. Bestehende manuelle Freischaltungen behalten deshalb ihre bisherige Offline-Regel. Neue Käufe erhalten ein eigenes signiertes Lizenzformat mit zeitlich begrenztem Offline-Nachweis. Alte API-Versionen dürfen dafür kein unbefristetes Zertifikat ausstellen. Der Kauf wird für ein Gerät erst angeboten, wenn dessen App das neue Format unterstützt.

| Ereignis | Verhalten |
| --- | --- |
| Zahlung bestätigt | Bestellung bezahlt, gekaufte Lizenz aktiv |
| Checkout abgebrochen | Bestellung offen oder abgelaufen, kein Zugriff aus dieser Bestellung |
| Vollständige Rückerstattung bestätigt | Lizenz aus dieser Bestellung entziehen |
| Teilrückerstattung | Im Adminbereich vermerken, Entscheidung über Zugriff manuell |
| Rückbuchung eröffnet | Lizenz aus dieser Bestellung vorläufig sperren |
| Rückbuchung verloren | Entzug bestätigen |
| Rückbuchung zugunsten des Händlers geschlossen | Lizenz wieder aktivieren, sofern keine vollständige Erstattung oder manuelle Sperre besteht |

Vorschlag für neue Käufe: Die App fragt beim nächsten fälligen Online-Start, beim Wiederöffnen nach längerer Pause und während längerer Nutzung spätestens nach 24 Stunden erneut nach. Der signierte Nachweis erlaubt bis zu sieben Tage offline seit der letzten erfolgreichen Prüfung. Ein ausdrücklicher Serverentzug greift bei der nächsten erfolgreichen Prüfung. Ohne Verbindung endet die Nutzung neuer Kauflizenzen spätestens mit Ablauf des Nachweises. Vorübergehende Server- und Netzfehler lassen einen noch gültigen Nachweis bestehen. Die App zeigt verständlich, wann wieder eine Verbindung nötig ist.

Ein Entzug gilt für die betreffende Bestellung. Eine andere gültige Zahlung oder eine unabhängige manuelle Freischaltung desselben Geräts wird dabei berücksichtigt. Gesetzlicher Widerruf, Erstattung und Zahlungsstreit erhalten getrennte Einträge. Für den Verbraucher-Checkout sind Preisangaben, eindeutige Bestellschaltfläche, Bestätigung und die Anwendbarkeit der Online-Widerrufsfunktion zu klären. Steuer- und Rechnungseinstellungen folgen vor dem Livebetrieb. [§ 312j BGB](https://www.gesetze-im-internet.juris.de/bgb/__312j.html) · [§ 356 BGB](https://www.gesetze-im-internet.de/bgb/__356.html?trk=article-ssr-frontend-pulse_little-text-block) · [§ 356a BGB](https://www.gesetze-im-internet.de/bgb/__356a.html)

## Reihenfolge der Umsetzung

1. D1-Migration, Test-Checkout, signierte Ereignisse, Bestellübersicht und Lizenzentzug in einer getrennten Testumgebung umsetzen. Testfälle umfassen doppelte und verspätete Events, ausstehende Zahlung, Erstattung, Rückbuchung und unklare MAC-Zuordnung.
2. Neues Lizenzformat in den betroffenen Clients prüfen. Dazu gehören alte Offline-Lizenzen, ein Gerät mit wechselnder Kennung, Netzausfall, Entzug, Wiederfreigabe und Wiederherstellung nach einer Neuinstallation. Die iOS-Ausnahme wird separat betrachtet.
3. Projektadresse bei Cloudflare bestätigen. Kaufablauf auf Telefon und TV mit EUR- und USD-Zahlungen im Testmodus vollständig durchspielen. Auch prüfen, dass ein verifiziert freigeschaltetes Gerät beim nächsten Start weder Kauflink noch Kauf-QR anzeigt. Danach Kurzlink und QR-Code für unterstützte App-Versionen freigeben.
