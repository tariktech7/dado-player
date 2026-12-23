# Store-Freischaltung für Dado Player

Store-Käufe sind einmalige, nicht verbrauchbare Freischaltungen. Das Ziel für den deutschen Store ist 12,00 €. Angezeigt wird der im jeweiligen Store konfigurierte lokale Endpreis. DadoPay bleibt separat bei 10,00 € pro unterstütztem Gerät. App-Store- und Play-Store-Käufe werden über das jeweilige Store-Konto wiederhergestellt. Eine Lizenz wird nicht automatisch in den jeweils anderen Store oder auf einen Fernseher übertragen.

## App Store

Das Produkt im App Store Connect als nicht verbrauchbaren In-App-Kauf unter der ID com.tarik.dadoplayer.unlock zur Bundle-ID com.tarik.dadoplayer anlegen. Den deutschen Preis im verfügbaren Preisraster kontrollieren sowie Beschreibungen und Review-Screenshot für den Kauf bereitstellen. Die Kauf-ID muss exakt übereinstimmen.

ios/build.sh --app-store erzeugt ein getrenntes, noch zu signierendes IPA für iOS 15 oder neuer. Der normale IPA-Build bleibt die AltStore-Variante. Vor der Freigabe mit einem Sandbox-Apple-Account einen Kauf, einen ausstehenden Kauf, eine Wiederherstellung nach Neuinstallation und eine Rückerstattung testen. StoreKit prüft die Transaktion. Die kostenlose Testphase ist ein zweites, nicht verbrauchbares Produkt com.tarik.dadoplayer.trial7 (7-Day Trial), das in App Store Connect mit dem kostenlosen Preis eingestellt wird. Die sieben Tage beginnen mit der von StoreKit verifizierten ursprünglichen Testtransaktion.

## Google Play

Das einmalige Produkt com.tarik.dadoplayer.unlock für das Paket com.tarik.dadoplayer anlegen. Die Kaufoption darf nicht verbraucht werden. Preis, Verfügbarkeit und Lizenztester im internen Test-Track prüfen. Das signierbare Store-Bundle entsteht mit android/gradlew :app:bundleRelease -PdadoPlayStore=true. Der bisherige APK-Build bleibt separat. Bei einer Migration bestehender Store-Installationen muss die Signierlinie zur App im Play Console passen.

Die Android Publisher API für den Play-Console-Dienstaccount freigeben. Google-Zugangsdaten als GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL und GOOGLE_PLAY_SERVICE_ACCOUNT_KEY im Cloudflare-Secret-Speicher des Lizenz-API-Workers hinterlegen. PLAY_STORE_PURCHASES erst auf enabled stellen, wenn der Dienstaccount den Kauf im Test-Track tatsächlich abrufen und bestätigen kann. Zahlungsstatus, Storno und Produktzuordnung prüft der Lizenzserver über Google; er gibt einen auf das Android-Gerät signierten Lizenznachweis aus. Zur Wiederherstellung auf einem neuen Gerät muss Google Play den Kauf für das angemeldete Store-Konto melden.

## Amazon Appstore auf Fire TV

1. In der Amazon Developer Console für `com.tarik.dadoplayer.tv` das Entitlement `com.tarik.dadoplayer.tv.unlock` anlegen. Den deutschen Preis auf 12,00 € setzen und die gewünschten Marktplätze freigeben. Die App zeigt den formatierten Preis des Stores.
2. Den öffentlichen App-Schlüssel aus dem APK-Bereich der Konsole herunterladen und als `android/google-tv/src/amazon/assets/AppstoreAuthenticationKey.pem` ablegen. `android/build-tv.ps1 -AmazonStore` baut die eigene APK `Dado-Player-Fire-TV.apk`. Der Gradle-Aufruf nach dem Web-Build mit `DADO_AMAZON_STORE=true` lautet `gradlew :google-tv:assembleAmazonRelease -PdadoAmazonStore=true`.
3. Migration `0007_amazon_purchases.sql` auf der D1-Datenbank für Lizenz-API und Verwaltung anwenden. Den Amazon Shared Key ausschließlich als Cloudflare-Secret `AMAZON_IAP_SHARED_SECRET` der Lizenz-API setzen. Für den Live-Worker `AMAZON_IAP_RVS_ENV=production` verwenden. `AMAZON_STORE_PURCHASES` erst nach der Abnahme auf `enabled` setzen. Der Standard ist `disabled`. Request-URLs der Amazon-Belegprüfung dürfen wegen des Shared Key im Pfad nicht protokolliert werden.
4. Für den App Tester einen getrennten Lizenz-Worker mit eigener D1-Datenbank und eigenem Lizenzschlüssel verwenden. Dort `AMAZON_IAP_RVS_ENV=sandbox` und `AMAZON_STORE_PURCHASES=enabled` setzen. Eine lokale Client-Testkonfiguration mit der Sandbox-API und ihrem öffentlichen Lizenzschlüssel über `DADO_LICENSE_TEST_CONFIG` angeben, dann `android/build-tv.ps1 -AmazonStore -Configuration Debug -UiLicenseFixture` ausführen. Die Debug-APK auf dem Testgerät installieren, App Tester installieren, die IAP-Produkt-JSON aus der Konsole importieren und den Testmodus mit `adb shell setprop debug.amazon.sandboxmode debug` aktivieren.
5. Kauf per Fernbedienung, ausstehenden Kauf mit Genehmigung, Neustart, Neuinstallation, Wiederherstellung mit demselben Amazon-Konto und Storno im App Tester prüfen. Beim simulierten Lizenzserver-Ausfall muss der neue Beleg sichtbar bleiben und nach Wiederkehr des Servers automatisch freischalten. Ein auf dem Gerät bestätigter Amazon-Kauf bleibt offline nutzbar. Storno und Sperre werden bei erreichbarem Store beziehungsweise Lizenzserver übernommen. Eine bestehende manuelle Freischaltung bleibt bei Storno eines einzelnen Kaufs gültig.

Lokale Prüfung mit `npm run test:ui:amazon` im TV-Client und `npm test` im Lizenzserver. Die Fire-TV-APK verwendet ausschließlich die mitgelieferte Weboberfläche und erhält App-Updates über den Amazon Appstore. [SDK einrichten](https://developer.amazon.com/docs/appstore-sdk/integrate-appstore-sdk) · [Receipt Verification Service](https://developer.amazon.com/docs/in-app-purchasing/iap-rvs-for-android-apps) · [App Tester](https://developer.amazon.com/docs/in-app-purchasing/iap-app-tester-user-guide)

## DadoPay und TV

Die DadoPay-Adresse und der QR-Code erscheinen nur für Geräte mit Identität ohne aktive Freischaltung und nur, wenn der Web-Checkout und der Lizenzserver einsatzbereit sind. Store-Builds zeigen ihren jeweiligen Store-Kauf. DadoPay kann Geräte vor Beginn einer Testphase registrieren. Die Registrierung startet die sieben Tage nicht.

Vor der Live-Freigabe die Lizenzmigrationen, die Store-Tests sowie einen DadoPay-Kauf mit Lizenzabruf und eine Erstattung auf einem echten Gerät abschließen. Für die TV-Wiedergabe dieselben betroffenen Sender vor und nach dem Update auf einem aktuellen Samsung und einem Tizen-5-Gerät vergleichen. Jeweils Startzeit, Standbilder und Abbrüche getrennt festhalten. Browser-Tests ersetzen weder die Prüfung auf Hardware noch einen Test mit echten Anbieterdaten.
