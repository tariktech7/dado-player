# Native Filmansicht und Katalog · 01.01.2027

## Raster

Modern, Klassisch und das Kino-Katalograster verwenden in `src/ui/library.rs` dieselben Maße für Filme und Serien. Im Querformat der breiten Oberfläche ab 480 × 300 verfügbaren egui-Punkten beträgt die Kartenbreite (W − 3 × 8) / 4 und die Höhe (H − 2 × Zeilenabstand) / 2,25 inklusive 38 Punkten für die Beschriftung. W und H stammen aus der Posterfläche unter der Überschrift. Schmale Flächen behalten eine responsive Aufteilung. Das vorhandene `thumb` passt das Bild proportional ein.

Die virtuelle Liste und die Rückkehr zum Titel rechnen mit derselben Zeilenhöhe samt Abstand. Beim Zurückkehren bleibt die gespeicherte Scrollposition erhalten, sofern die Karte vollständig sichtbar ist. Die Pfeilnavigation scrollt nur bis zur ganzen Karte.

- [x] Maßtests für 1280 × 720 und 1920 × 1080, mit und ohne seitlichen Platzabzug, 0/1/8/9 Karten und schmalen Flächen. Der egui-Test mit vollständiger Desktop-Oberfläche öffnet in allen drei Stilen für Filme und Serien nach fünf Schritten abwärts Karte 22 von Startkarte 2 aus. Er prüft die Rückkehr zur selben Position und fünf Schritte aufwärts. Die vorhandene Prüfung mit 20.000 Filmen läuft ebenfalls durch.
- [x] Vorher und nachher lokal per `cinema_evidence` mit künstlichem Katalog auf der Windows-GPU gerendert. Der FHD-Querschnitt bei y = 265 ergibt im Kino-Katalog vorher sieben und jetzt vier Spalten. Vorher begann die dritte Bildfläche bei y = 852, jetzt bei 965. Bis y = 1054 sind 90 Pixel der dritten Bildfläche sichtbar, rund ein Viertel einer etwa 365 Pixel hohen Karte. Der Testkatalog befüllt jetzt auch die Texturen des Posterrasters.

## Filmseite

- [x] Nur die Filmseite erhält in allen Stilen das neue Layout. Der Hintergrund verwendet ausschließlich ein separates, tatsächlich querformatiges Szenenbild. Während des Ladens oder ohne geeignetes Bild bleibt das Poster rechts proportional eingepasst. Der Bildtest kontrolliert Fläche, Seitenverhältnis und vollständige Texturkoordinaten. Die Kino-Seriendetailseite ergab vor und nach der Änderung bytegleiche PNGs in 768 × 384 und 1920 × 1080.
- [x] Titel, Bewertung auf der Zehnerskala des vorhandenen Kino-Parsers, Jahr, Minuten, Genre und Handlung erscheinen nach Datenlage. „Mehr lesen“ öffnet den vorhandenen Dialog. Die Filmhandlung lässt sich mit Auf/Ab scrollen. Abspielen und Fortsetzen nutzen weiterhin `play_selected`. Die vorhandenen Favoriten-, PIN-, Lizenz- und Playerwege bleiben erhalten.
- [x] `movie_info` liest aus den Filmdaten höchstens 20 eindeutige Namen, Rollen und optionale HTTP(S)-Fotos. Die Besetzung belegt bei vorhandenen Daten 31 % der Inhaltshöhe, höchstens 310 Punkte. Nur sichtbare Porträts werden angefordert. Während des Ladens oder ohne Foto stehen Initialen im Kreis. Die Maße und Zeichnung der Filmtexte und Besetzung stehen in `src/ui/library/movie.rs`.
- [x] Nur eine geprüfte YouTube-ID oder eine unterstützte HTTPS-Adresse ergibt eine kanonische Wiedergabe-URL. Die App öffnet den Systemhandler erst nach Betätigung. Windows wertet `ShellExecuteW` aus. Bei gemeldetem Fehler erscheint ein lokalisierter Dialog. Androids Activity und egui unter iOS bestätigen nur die Übergabe. Dort erscheint bei weiterhin sichtbarer Filmseite ein vorübergehender Hilfehinweis. Eine Wiedergabe im fremden Player kann die App nicht bestätigen.
- [x] Veraltete Profilantworten und Antworten für einen anderen geöffneten Film werden verworfen. Der Test mit `focus::assert_reachable` prüft alle Aktionen, das Nachladen von Trailer und Handlung ohne Fokusverlust, die 20. Person und den Rückweg zur Aktion. Neue Texte sind lokal in DE, EN, TR, FR und IT hinterlegt.

## Prüfstand

- [x] 21 gezielte Tests und anschließend einmal `cargo test --locked` mit 211 bestandenen, 0 fehlgeschlagenen und 7 regulär ignorierten Tests. Den ignorierten Screenshot-Test `cinema_evidence` zusätzlich separat ausgeführt.
- [x] `cargo fmt --all --check`, `cargo clippy --locked --all-targets -- -D warnings` und `git diff --check` sind grün.
- [x] `cargo ndk -t arm64-v8a check --locked --lib` und `cargo check --locked --features ios-check --lib` sind durchgelaufen. Die Plattformprüfungen und vendorten Bibliotheken melden Warnungen.

## Offen und nächster Schritt

Es gab keinen Gerätebuild für iOS, keinen Android-Paketbau und keine Hardwareprüfung mit echter Fernbedienung. Keine echten Anbieterdaten, externen Trailer oder Käufe verwendet. Die Bildprüfung nutzte den lokalen Windows-Renderer mit synthetischen Testdaten. Die Bilddateien sind reproduzierbare Testausgaben.

Als Nächstes auf Beamer, Telefon und iOS den externen Aufruf mit und ohne installierten Handler sowie die Rückkehr zum Film prüfen. Sobald Tariks Foto vorliegt, Abstände und Schriftgrößen damit vergleichen. Claude übernimmt die Zusammenführung.
