# Dado Player bis zur Store-Freigabe

Arbeitsplan von Claude und Codex vom 13. Dezember 2026. Aktive Änderungen und die Übergabe stehen in [TASKS.md](../../TASKS.md). Die Store-Reihenfolge und die Anmeldewege stehen im [Vertriebsplan](APP-STORES.md).

## Reihenfolge und Verantwortung

| Schritt | Claude | Codex | Beleg vor dem nächsten Schritt |
| --- | --- | --- | --- |
| 1. TV-Beta und Wiedergabe | Browser-Regression für Standby, Google-TV-Emulator und Bedienung | Release-Bundles, Signatur, CI, versionsgenaue Prüfung der öffentlichen Downloads | Neuer TV-Build auf dem Kanal, zwei Samsung-Profile, APK und IPK verifiziert. Gerätetest getrennt dokumentiert. |
| 2. Gemeinsame Bedienung | Fehler nach Feature und Eingabegerät nachstellen, testen und korrigieren | Review über beide Implementierungen, Testdaten und kritische Zustandsübergänge prüfen | Für jeden Punkt der Abnahmetabelle gibt es einen automatisierten Test oder einen festgehaltenen Gerätetest. |
| 3. Store-Pakete | Store-Kauf- und Updatewege vom Direktvertrieb trennen, Layout und Review-Zugang prüfen | Medienbibliotheken, Store-Regeln, signierbare Paketvarianten, Datenschutzinventar und Release-Gates | Pakete mit überprüfbaren Abhängigkeiten, Store-Kaufweg und gültigem Review-Zugang. |
| 4. Einreichung | Store-Texte, Screenshots und Prüfanleitung auf Englisch und Deutsch abgleichen | Prüfumgebung, Test-Track und veröffentlichte Store-Artefakte verifizieren | Freigaben, Gerätebefunde und Kontoschritte sind je Store protokolliert. |

Claude übernimmt abgegrenzte Code- und UX-Aufgaben im Arbeitszweig. Codex prüft die Änderungen, übernimmt Build, Signatur und Veröffentlichung für freigegebene Stände und untersucht Infrastrukturfehler. Vor einem Agentenwechsel reichen aktueller Commit, Testbeleg und ein nächster Schritt in TASKS.md. In **GPT Work** stehen Rolle, gemessene Laufzeit und tatsächlich verfügbare Nutzungsdaten. Die Prozentanzeige eines Abokontingents wird nur dokumentiert, wenn beide Grenzen des Messintervalls sichtbar sind.

## Abnahme nach Funktion

| Funktion | Nachweis |
| --- | --- |
| Erststart, Profile und Listen | Frische Installation, ein und mehrere Profile, Offline-Start, M3U und Xtream, fehlerhafte Eingaben, ablaufende oder langsame Quellen. Aktualisieren bei Teilfehlern behält den letzten brauchbaren Katalog. |
| Bedienung und Layout | Klassisch und Modern. TV-Fernbedienung mit Links, Rechts, OK und Zurück, Tastatur und Touch. Wiederholte Tastendrücke in großen Listen, sichtbarer Fokus, Scrollposition nach Rückkehr, sichere Ränder und kein Überlappen. |
| Live, Filme und Serien | Vorschau und Vollbild, schnelles Umschalten, eigener Wiedergabefortschritt pro Profil, Ton und Untertitel, Fehler bei fehlender Quelle, kontrollierter Reconnect, Unterschiede je Decoder. Live-TV ohne Seek. |
| Multiview | Zwei tatsächlich abspielbare Quellen und zusätzlich ein Anbieter mit nur einer Verbindung. Tonwechsel, Vollbild und Rückkehr. Nach Unterbrechung müssen laufende und fehlgeschlagene Kacheln unterscheidbar bleiben. Bildschirm nach mindestens dem üblichen Leerlaufintervall beurteilen. Bildschirmschoner, Ambient-Modus und Ausschalten separat erfassen. |
| Mobile Player | Scrubbing mit Zielzeit, kumulierter Doppeltipp, Gedrückthalten, App-Wechsel mit PiP, Rückkehr und Gerätewechsel. QR-Kamera mit kleiner und großer Zoomstufe. |
| Favoriten, Verlauf und Datenfreigabe | Fortsetzen je Profil und Serie. Deaktivierter Verlauf unterbindet neue Einträge. Sync ist Opt-in. Kopplung, Wiederverbindung, Fortschrittskonflikt, Entkopplung, Dado Connect und Elternsperre separat prüfen. |
| Lizenz und Kauf | Testphase und Ablauf, stabile Identität, Offline-Start mit bestätigter Lizenz, Wiederherstellen, ausstehende Zahlung und Rückerstattung. Pro Store das passende Sandbox-Produkt. DadoPay bleibt der separate Direktvertriebsweg. |
| Updates und Wiederherstellung | Direktvertrieb mit Stable/Beta-Auswahl, neuerem kompatiblen Build, Rate-Limit, abgebrochenem Download und Rollback. Store-Pakete über den jeweiligen Store aktualisieren. Kein Fenster oder Store-Link, der Pakete des anderen Vertriebskanals installiert. |

Für Wiedergabe und Eingabe sind Builds und Browser-Simulation getrennt von Gerätebefunden. Die Gerätematrix umfasst Samsung aktuell, Tizen 5, LG webOS, Google TV, Fire OS, Android-Handy, iPhone und Windows. Pro Eintrag reichen Modell, Betriebssystem, Build, Testfall und Ergebnis. [Review-Unterlagen](STORE-REVIEW.md) · [Dateninventar für Store-Angaben](STORE-DATA.md)

## Prioritäten nach Vertriebskanal

- **Fire OS, LG und Samsung zuerst vorbereiten.** Fire OS verwendet das Android-TV-Paket, Vega OS braucht ein eigenes VPKG. Bei LG und Samsung reale Fernseher prüfen und den vorgesehenen Lizenz- und Zahlungsweg vorab abstimmen. Der Samsung-Antrag für Memory Poker bleibt unabhängig vom Dado Player. [Amazon Appstore](https://developer.amazon.com/docs/app-submission/submitting-apps-to-amazon-appstore) · [LG-Zulassungsprozess](https://webostv.developer.lge.com/distribute/app-approval-process) · [Samsung Seller Office](https://developer.samsung.com/tizen/Smart-TV/Quickstarts/Publishing-an-application.html)
- **Google Play aufteilen.** Die aktuelle Ziel-API 34 erfüllt die veröffentlichte Mindestanforderung für Android-TV-Einreichungen. Der mobile Store-Build zielt auf API 36. TV braucht einen eigenen AAB- und Zahlungsweg für seine Paket-ID und einen Geräte-/Fernbedienungsnachweis. Die TV-Vorgaben für 64 Bit und 16-KB-Seitengrößen am Paket prüfen. Bei einem neuen Privatkonto sind die Bestätigung eines echten Android-Geräts und gegebenenfalls 12 durchgehend teilnehmende Tester über 14 Tage erforderlich. [Ziel-API](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en) · [TV-Anforderungen](https://developer.android.com/training/tv/publishing/distribute) · [Gerätebestätigung](https://support.google.com/googleplay/android-developer/answer/14316361) · [Testvorgaben](https://support.google.com/googleplay/android-developer/answer/14151465)
- **Windows und Android Mobile brauchen die Freigabe der Medienkette.** Für konkrete DLLs und native Bibliotheken Herkunft, Buildoptionen, Lizenztexte und korrespondierende Quellen klären. Der [Paketbefund](../THIRD-PARTY-DOWNLOADS.md) zeigt den offenen Punkt. Für Microsoft Partner Center prüfen, welcher Geschäftskontotyp für Dado IT Solutions gilt. Anschließend MSIX und Installation in einer frischen Windows-Umgebung prüfen. [Microsoft-Vertrag](https://learn.microsoft.com/en-us/legal/windows/agreements/app-developer-agreement) · [FFmpeg-Lizenzhinweise](https://ffmpeg.org/legal.html)
- **iOS über TestFlight vorbereiten.** Apple-SDK und Xcode auf Einreichungsstand prüfen. StoreKit-Produkte, Rückerstattung und Wiederherstellung in der Sandbox testen. App-Datenschutz, Datenschutzlink in der App, Altersfreigabe und Demo für Review abgleichen. [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) · [Build-Anforderungen](https://developer.apple.com/support/upcoming-requirements/)
- **Spätere Kanäle.** Galaxy Store und AppGallery nach der mobilen Paket- und Lizenzprüfung. Roku, tvOS und Vega sind eigene Portierungen mit eigenem Kauf- und Reviewweg.
