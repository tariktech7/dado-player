# Gemeinsame Aufgaben

Codex und Claude nutzen diese Datei als Übergabe. Zu Beginn den Auftrag und den aktuellen Git-Stand prüfen. Pro Auftrag genügen Ziel, überprüfte Teilaufgaben und der nächste konkrete Schritt. Datum, Branch und Beleg helfen beim Weiterarbeiten. Ein Häkchen steht für eine tatsächlich erledigte Teilaufgabe. Veröffentlichungen zählen erst nach Prüfung der öffentlichen Ausgabe.

## In Arbeit

- [ ] **Logo lädt statt Ladebalken, 1.1.0 für alle · 02.01.2027 · Claude · `release/v1.1.0`:** Tarik: Beim Start soll der Balken weg, Name und Text zentriert, der blaue Kreis im Logo lädt sich im Kreis auf, in allen Farben und Designs, Logo und Schrift größer. Danach als 1.1.0 für alle Versionen veröffentlichen. Stand: veröffentlicht, auf Tariks Fernseher geprüft. Nächster Schritt: Tarik schaut auf Handy und PC.
  - [x] Samsung, LG, Google TV, Fire TV: alle vier Farben angesehen, 175 UI-Tests (ein wackliger Multiview-Test einzeln 5 von 5 grün), 101 Unit-Tests
  - [x] Windows, Linux, Android, iPhone: gemeinsamer Startbildschirm, am PC angesehen, 256 Tests grün
  - [x] Enigma2: 16 Bilder für den Ring, im echten Enigma2 am PC angesehen, 110 Tests grün
  - [x] 1.1.0 auf GitHub, TV-Updates, Enigma2
  - [x] Microsoft Store (1.1.0 live); Google Play hat 1.1.0 übersprungen und bekommt 1.1.1
  - [ ] Auf echten Geräten angesehen

- [ ] **Hoch/Runter springt über Zeilen · 02.01.2027 · Claude:** Tarik: Auf der Sportseite springt Runter von einem Filter (z. B. MMA/UFC, Meine Teams) mehrere Reihen weiter zum nächsten Objekt in derselben Spalte. Runter soll immer zur nächsten Zeile darunter gehen, auch wenn dort weniger Objekte stehen; in jedem Menü prüfen. Stand: behoben und als 1.1.1 veröffentlicht. Nächster Schritt: Nachtrag mit der nächsten Version ausliefern.
  - [x] Samsung, LG, Google TV, Fire TV
  - [x] Windows, Android, iPhone
  - [x] Enigma2
  - [x] Veröffentlicht als 1.1.1 auf GitHub und allen TVs (Build 88, öffentlich geprüft, auf Tariks Fernseher angekommen); Microsoft 1.1.85.0 in Zertifizierung
  - [x] Nachtrag: Auf dem zweispaltigen Login von Windows, Android und iPhone führte Runter in 1.1.1 zur rechten Spalte. Behoben, in Google Play ab Build 114
  - [ ] Nachtrag in Windows, APK und iPhone mit der nächsten Version ausliefern

- [ ] **Menüs logischer und schneller · 02.01.2027 · Claude · `feature/vertical-focus`:** Tarik (nicht mehr erreichbar): Fernseher frei steuern, alle Menüs, Designs und Farben ausprobieren, kleine Verbesserungen an Logik, Tempo und Bedienung machen, Update veröffentlichen, danach Fernseher und Laptop ausschalten. Stand: 1.1.1 veröffentlicht, bei Microsoft und Google in Prüfung. Nächster Schritt: Amazon, sobald dort nichts mehr geprüft wird.
  - [x] Alle Menüs in allen Designs durchgegangen
  - [x] Auf Tariks Fernseher ausprobiert
  - [x] Veröffentlicht; Google Play Build 114 und Microsoft 1.1.85.0 am 02.01. eingereicht
  - [x] Fernseher und Laptop aus

- [x] **Spulen hängt, Serien fragen nach der Folge · 02.01.2027 · Claude · `feature/vertical-focus`:** Tarik: Vor- und Zurückspulen bei Filmen und Serien hat gehangen und die App zum Absturz gebracht. Außerdem soll „Abspielen“ bei einer angefangenen Serie fragen: „Folge … anschauen“ oder „Folge … noch … Minuten anschauen“. Stand: behoben und als 1.1.1 veröffentlicht. Nächster Schritt: keiner.
  - [x] Auf dem echten Fernseher nachgestellt und behoben: jeder Tastendruck löste einen eigenen Sprung aus (Stillstand 4,6 s). Jetzt ein Sprung beim Loslassen, längster Stillstand 0,07 s, mit HTML-Player und AVPlay geprüft. Zusätzlich setzte jedes Zeichnen die Seitensprache neu; eine Taste kostet jetzt 20 statt 145 ms
  - [x] Auswahl beim Abspielen einer angefangenen Serie (TV), auf dem Fernseher geprüft
  - [x] Auswahl in Windows, Android, iPhone und Enigma2 eingebaut, nur mit Tests geprüft
  - [x] Veröffentlicht als 1.1.1

- [ ] **LG antwortet nicht · 02.01.2027 · Claude:** Tarik: nachsehen, warum LG die App noch nicht freigegeben hat, und nachfragen. Stand: eingereicht am 18.12., Status „QA Processing“, keine Rückfrage von LG. Nächster Schritt: Antwort per E-Mail oder unter 1:1 Q&A abwarten.
  - [x] Anfrage über 1:1 Q&A geschickt (Kategorie App QA Schedule Check), Status „Inquiry Received“
  - [ ] Antwort von LG

- [ ] **Tizen: Logo fehlt, App hängt · 02.01.2027 · Claude:** Tarik: Im Hauptmenü ist das Logo weg; die App hing einmal im Leerlauf und einmal nach mehrmaligem Vor und Zurück im Sportmenü. Schnelles Update gewünscht. Mit Logo ist das App-Symbol auf dem Samsung-Startbildschirm gemeint. Stand: TV-Webupdate Build 86 (1.0.10) ist online, das Symbol ist offen. Paket 1.0.10 (Build 86) am 02.01. mit Tariks Freigabe neu auf dem Fernseher installiert, App nicht gestartet. Nächster Schritt: Tarik schaut nach Symbol, Profilen und Sportseite.
  - [ ] App-Symbol auf dem Startbildschirm wieder da (kommt aus dem installierten Paket, nicht aus dem Webupdate; Ursache offen)
  - [x] Hänger im Sportmenü behoben: Vergleich des Programmführers läuft in Häppchen und nur bei neuen Daten; im 10-fach gebremsten Test fünfmal raus und rein von über 60 s auf 8 s
  - [x] Hänger im Leerlauf auf der Sportseite behoben: alle 30 s 6,1 s Stillstand, jetzt höchstens 0,4 s. Auf anderen Seiten ließ sich kein Hänger nachstellen
  - [x] TV-Update veröffentlicht und öffentlich geprüft (Build 86, beide Profile, beide Kanäle)
  - [ ] Auf Tariks Fernseher geprüft

- [ ] **Enigma2 scrollt langsam · 02.01.2027 · Claude:** Tarik: Das Bild auf der Box ist gut, aber jedes Scrollen ruckelt; fixen wie bei den anderen Apps und nur das Plugin als 1.0.11 Beta 1 veröffentlichen. Stand: behoben und veröffentlicht. Nächster Schritt: Tarik prüft auf der Box.
  - [x] Gemessen im echten Enigma2: 70 % der Zeit im Hauptthread verkleinerten Logos, dazu wurde jede gestaute Taste einzeln gezeichnet
  - [x] Bilder warten, bis die Liste 250 ms ruht; gestaute Tasten teilen sich ein Bild; verdeckte Flächen werden nicht mehr gezeichnet (Live-TV 228 auf 13 je Taste)
  - [x] Gebremst auf 10 % Rechenzeit: Nachlauf in Live-TV von 5,2 auf 0,2 s, bei Filmen von 2,6 auf 0 s; 110 Tests grün
  - [x] Eigene Betas für das Plugin: `release_beta.py bump --enigma2`, dann `publish-enigma2`. Nummer `1.0.011` heißt 1.0.11 Beta 1, damit auch 1.0.10 sie als Update erkennt; der nächste gemeinsame `bump` entfernt sie
  - [ ] Auf Tariks Box geprüft

- [ ] **Enigma2 zeigt kein Update · 01.01.2027 · Claude:** Tarik: Auf der Box erscheint kein Update. Ursache: Seit 0.6.1 (27.12.) wurde kein Plugin veröffentlicht, die Update-Suche selbst ist in Ordnung. Stand: Plugin hat auf Tariks Wunsch dieselbe Nummer wie die anderen Apps (1.0.10). Nächster Schritt: Tarik oder sein Vater prüfen das Update auf der Box.
  - [x] `release_version.py` setzt die Plugin-Version, `release_beta.py publish` veröffentlicht das Plugin bei stabilen Versionen mit (einzeln: `publish-enigma2`)
  - [x] Sport: eigenes Symbol in der Leiste, jeder Abschnitt in eigenen Zeilen; 105 Tests grün, im echten Enigma2 am PC bedient
  - [x] [enigma2-v1.0.10](https://github.com/tariktech7/dado-player/releases/tag/enigma2-v1.0.10) veröffentlicht
  - [ ] Auf einer echten Box geprüft

- [ ] **Gerätesync nimmt Sport mit · 01.01.2027 · Claude:** Tarik: „Meine Teams“ und der Liga-Filter sollen zwischen gekoppelten Geräten abgeglichen werden, am liebsten ohne neue Version. Bisher gingen nur Favoriten und Fortschritt mit. Stand: 1.0.10 ist auf GitHub und als TV-Update online, bei Microsoft und Google in Prüfung. Nächster Schritt: Amazon, sobald dort nichts mehr geprüft wird.
  - [x] Server überträgt Teams und Ligen, online seit 01.01.; Apps bis 1.0.9 bekommen sie nicht geschickt
  - [x] TV-Client und native App senden und übernehmen Teams und Ligen, Texte und Datenschutz angepasst, Tests grün
  - [x] 1.0.10 auf GitHub und als TV-Update, alle vier Raw-Dateien stimmen überein
  - [x] 1.0.10 bei Microsoft (1.0.83.0) und Google (Build 111) am 01.01. eingereicht, die freigegebene 1.0.8 im Play Store veröffentlicht
  - [ ] 1.0.10 im Play Store: erscheint nach Googles Freigabe von selbst, verwaltete Veröffentlichung am 01.01. auf Tariks Wunsch ausgeschaltet
  - [ ] 1.0.10 bei Amazon, sobald dort nichts mehr geprüft wird
  - [ ] Abgleich von Teams und Ligen zwischen zwei echten Geräten testen

- [ ] **Webseite und GitHub auffrischen · 01.01.2027 · Antigravity, GPT, Prüfung Claude:** Tarik: Die Webseite soll zu den Stores verlinken (Android direkt in den Play Store), und alle GitHub-Seiten samt Profil, Beschreibungen und Bildern sind veraltet. Erst nach der Veröffentlichung von 1.0.9, umgesetzt von den anderen KIs. Stand: alles online. Nächster Schritt: Amazon-Knopf, sobald der Link vorliegt.
  - [x] Webseite: Knöpfe und direkte Weiterleitung für Microsoft Store und Google Play, Texte auf 1.0.9, live seit 01.01. (umgesetzt von Antigravity, geprüft von Claude)
  - [x] Webseite: Startseite zeigt nur den Store des erkannten Geräts, alle unter „Alle Geräte“; mit Windows, Android, iPhone und Mac geprüft
  - [x] Webseite und GitHub zeigen Klassisch, Modern und Kino mit neuen Bildern (Antigravity, geprüft von Claude)
  - [ ] Webseite: Amazon-Knopf, sobald der öffentliche Link vorliegt
  - [x] GitHub-Profil: Beschreibung und Projektliste aktuell
  - [x] Dado Player auf GitHub: README, Bilder, Funktionen, Beschreibung, Themen, Links
  - [x] Übrige öffentliche Projekte prüfen und veraltete Angaben berichtigen
  - [x] Ergebnisse geprüft und veröffentlicht

- [ ] **Tempo und Aufräumen · 01.01.2027 · Claude:** Tarik: Im Hauptmenü dauert ein Tastendruck rund eine halbe Sekunde, alles soll sofort reagieren. Kommt noch in 1.0.9.
  - [x] Verzögerung am echten Fernseher gemessen und behoben: Fokus nach 9 bis 22 ms, Senderliste hält 50 Bilder je Sekunde, Plakate 24 bis 35 während des Ladens
  - [x] Ohne Folgenbild überall die Folgennummer, Standbilder aus Folgen auf allen Plattformen entfernt
  - [x] Toter Code in TV-Client, Rust, Java und Swift gesucht, belegt und entfernt
  - [x] Startbild in allen Oberflächen, ohne aufblitzende Anmeldung oder Lizenzseite
  - [x] Farbe „Schwarz“, dunkle Kachelfarben mit Verlauf in „Dunkel“, einheitliche Farben in allen Menüs (TV am Gerät, Windows an Bildern geprüft)
  - [x] „Modern“: Szenenbild oder schräges Plakat auf der Startseite, Reihen unter den Favoriten über die volle Breite
  - [x] Reihen sprangen beim Rollen nach unten: Samsung schreibt Dezimalzahlen mit Komma, die App las sie als Trennzeichen. Am Gerät gemessen, Test ergänzt
  - [x] Kacheln in „Dunkel“ wieder etwas heller (Tarik, 01.01.)
  - [x] „Kino“: „Gerade beliebt“ und „Top 10 auf IMDb“ für Serien und Filme. Dado Connect liefert die Ranglisten täglich über `/charts.json` mit Namen in allen Sprachen der App, gezeigt wird, was der Anbieter hat. Ohne Antwort zählt wieder die Bewertung des Anbieters
  - [x] „Sport“: „Jetzt“ erst ab Anpfiff und nur bis zum Spielende, „Demnächst“ für die nächsten 3 Stunden mit Countdown, „Heute“ mit allen Spielen des Tages. Vorher galt das Ende aus dem Programmführer („bis 6 Uhr“)
  - [x] Alles neu gebaut und 1.0.9 veröffentlicht: [GitHub](https://github.com/tariktech7/dado-player/releases/tag/v1.0.9), TV-Updates Build 84 öffentlich geprüft, Datenschutzseiten online
  - [x] Microsoft Store: 1.0.82.0 mit Neuerungen am 01.01. zur Zertifizierung eingereicht
  - [ ] Google Play mit Build 110, danach Amazon
- [ ] **Serienseite wie die Filmseite · 01.01.2027 · Claude:** Tarik: Aussehen passt, aber der Hintergrund ist noch das vergrößerte Plakat. Stand: TV-Client, native App und Server fertig. Nächster Schritt: 1.0.9 damit veröffentlichen, danach die Stores.
  - [x] Standbilder aus Folgen wieder entfernt: langsam und oft unpassend, stattdessen steht dort die Folgennummer
  - [x] Tariks Korrekturen (01.01.): Titel, Knöpfe und Schauspieler stehen am Fernseher unten auf den Staffeln, gleicher Abstand über und unter den Schauspielern. Samsung gibt Videobilder nicht an Apps heraus, ohne IMDb-Bild steht dort die Folgennummer. Auf dem Gerät geprüft
  - [x] Echtes Szenenbild als Hintergrund, nie das vergrößerte Plakat. Serien haben beim Anbieter keine TMDB-Nummer, deshalb sucht Dado Connect nach Titel, Jahr und Schauspielern (Stichprobe: 33 von 40 gefunden, 31 mit Szenenbild, 26 mit Trailer). 4K-Bilder scheiterten in der nativen App an der Speichergrenze
  - [x] Trailer neben Abspielen, zufälliger Folge und Mehr lesen
  - [x] IMDb-Bewertung, Jahr und weitere Angaben
  - [x] Schauspieler in der Lücke zwischen den Knöpfen und den Staffeln, auf niedrigen Bildschirmen ausgeblendet
  - [x] Manche Folgen haben keine richtige Vorschau: Der Anbieter liefert meist kein Bild, sonst oft nur 154 × 87 Pixel oder einen toten Link. Reihenfolge jetzt TMDB, IMDb (`/episodes.json`), Anbieter, Folgennummer
  - [ ] TV-Client und native App, danach veröffentlichen und Stores beliefern

- [ ] **TV-Fehler nach 1.0.8 und Sport-Spielplan · 01.01.2027 · Claude, GPT, Antigravity:** Tarik hat auf Tizen 5 und Tizen 9 getestet. Stand: TV-Client und native App fertig. Nächster Schritt: 1.0.9 auf allen Plattformen veröffentlichen.
  - [x] Trailer: Ton ohne Bild. Das Trailerfenster rutschte mit dem Fokus unter den Bildschirmrand (`[tabindex]:focus` setzte `position: relative`). Auf Tariks Tizen 9 nachgemessen: 1920 × 1080, Bild läuft. Fremde Seiten brauchen außerdem `allow-navigation` im installierten Paket, deshalb auf Tizen 5 und älteren Installationen das neue WGT nötig. Gesperrte Trailer (YouTube-Fehler 150) zeigen den QR-Code
  - [x] Falsche Trailer (Tarik, 01.01.): Der Anbieter verlinkt teils Interviews oder Werbung. Dado Connect liefert über `/trailer.json` den offiziellen Trailer von KinoCheck (Deutsch zuerst), sonst den Link des Anbieters nur, wenn der Videotitel ihn als Trailer ausweist. Stichprobe: 30 von 60 Filmen mit Trailer, alle 30 echt. Bedienelemente von YouTube aus, in den ersten Sekunden erscheinen Titel und Logo
  - [x] Quellen ohne YouTube geprüft: Apples Film-Vorschauen sind direkte Videodateien, die Bedingungen erlauben sie aber nur neben einem Kaufhinweis und nicht als eigenes Angebot. MovieGlu (MP4) und Internet Video Archive nur mit Vertrag, Preise auf Anfrage
  - [x] Trailer von IMDb im eigenen Player (Tariks Entscheidung, 01.01., Hinweis auf die Bedingungen gegeben: IMDb erlaubt öffentliche oder kommerzielle Nutzung nicht ohne Zustimmung). `/title.json` liefert MP4, Szenenbild, Bewertung und Darsteller mit Rolle und Foto; kein YouTube mehr. Stichprobe: 39 von 60 Filmen mit Trailer, englisch. Am Fernseher mit HTML-Player und AVPlay geprüft
  - [x] Bilder von IMDb, wo der Anbieter keine hat; Beschreibungen bleiben vom Anbieter. Am Fernseher an drei Filmen geprüft
  - [x] Spielplan und freie Darstellerfotos in der nativen App (GPT, von Claude geprüft)
  - [x] TV-Build 83 auf beiden Kanälen veröffentlicht, alle vier Raw-Dateien stimmen überein (167 + 158 + 9 Oberflächentests grün)
  - [x] IMDb-Trailer und Bilder in der nativen App (GPT, von Claude geprüft), Liga-Filter (Claude), 249 Tests grün
  - [x] Multiview vor Tizen 7: Fenster 1 über AVPlay, Fenster 2 über HTML-Video, bei Fehler zurück auf ein Bild. Diese Geräte haben einen Videodecoder, Tariks Anbieter erlaubt zudem nur eine Verbindung. Zwei Bilder sind dort nicht zugesichert
  - [x] Zurück aus einem Sender führt dorthin, wo man war, auch ins Sportmenü
  - [x] Darsteller-Fotos: Wikidata/Wikimedia Commons über Dado Connect mit Urheberangabe. Zu weniger bekannten Namen gibt es kein Foto
  - [x] Sportsender: Die Kurzabfrage des Anbieters endete bei 210 von 317 Sportsendern zu früh oder war veraltet. Jetzt volle Tabelle für alle 828 Sender mit Programmführer, Sender in der App-Sprache zuerst
  - [x] Falsche Tage: Wiederholungen werden am Saisonplan, an früheren Ausstrahlungen und an Dauerschleifen erkannt und getrennt gezeigt. Premier League und Eredivisie aus OpenLigaDB (Premier League 380 von 380 Terminen gleich mit einer zweiten Quelle), Die übrigen Ligen siehe nächster Punkt
  - [x] Genaue Termine für alle großen Wettbewerbe (Tarik, 01.01.): `scripts/wiki_fixtures.py` liest Anstoßzeiten aus Wikipedia-Saisonseiten (La Liga, Serie A, Ligue 1, Primeira, Süper Lig, Championship, Serie B, Saudi, Österreich, Schweiz, Belgien, Griechenland, Schottland), dazu Europapokale, nationale Pokale, Nations League, EM-Qualifikation, WM und Kontinentalturniere. Gegen eine unabhängige Quelle waren 54 von 55 Terminen gleich
  - [x] `scripts/sport_announced.json`: von den Ligen angekündigte Termine aus Presseberichten (Süper Lig 17 bis 19, Ligue 1 16 bis 18, Primeira 17 und 18). Ohne Pflege liefern danach nur Wikipedia und der Programmführer Uhrzeiten
  - [x] Sportseite nach Datum: Jetzt, Beginnt bald, Heute, Morgen, Übermorgen, dann Wochentag mit Datum, Später, Wiederholungen. Nationalteams in der App-Sprache (`shared/nations.json`), verlegte Spiele am Programmführer erkannt. Auf Tariks Tizen 9 mit echtem Programmführer geprüft
  - [x] Filter für Ligen (Tarik, 01.01.): Knopf neben „Meine Teams“, Pop-up mit 30 Wettbewerben plus „Weitere“, oben „Alle abwählen“, Pfeil rechts führt zu „Speichern“, Auswahl je Profil. Auf Tariks Tizen 9 geprüft
  - [x] FotMob und LiveOnSat erlauben kein automatisches Auslesen und werden nicht benutzt
  - [x] Filter in der nativen App
  - [x] Native App auf denselben Stand gebracht
  - [x] TV-Webupdate 1.0.9 (Build 82) für beide Profile veröffentlicht und öffentlich geprüft
  - [ ] Übrige Plattformen und Stores
  - [ ] Später: Spielplan im Enigma2-Plugin

- [ ] **Film- und Serienraster, neue Filmseite · 01.01.2027 · Claude, GPT · `feature/filme-und-sport`:** [Designauftrag und Abnahme](docs/plans/VOD-FILM-DESIGN.md), dazu Tariks Referenzfoto (privat, nicht im Repo). Trailer müssen direkt in Dado Player laufen, es darf sich keine YouTube-App öffnen (Tarik, 01.01.).
  - [x] TV-Client: vier Spalten, zwei volle Reihen und ein Viertel; Filmseite mit Szenenbild, Sternen, Jahr, Laufzeit, Trailer und Cast in allen drei Stilen. Trailer mit echtem YouTube-Player im Browser geprüft, nicht auf einem Fernseher
  - [x] Trailerseite am 01.01. mit Tariks Ja auf Dado Connect veröffentlicht, spielt dort einen echten Trailer; alle übrigen Seiten unverändert. `deploy.py` veröffentlicht dabei immer auch `dado-admin` neu (nur der Code, der im Lizenzdienst schon läuft)
  - [x] Google TV/Fire TV: eigenes Trailerfenster `TrailerActivity`, CI-Bau grün
  - [x] Native App: Raster und Filmseite (GPT), Korrektur nach Tariks Foto und Trailer in der App (Claude, `src/trailer.rs`): Windows über WebView2, Android und iPhone im System-Webfenster, Linux und jeder Fehlschlag mit Handy-Code. Unter Windows mit echtem und falschem Trailer geprüft
  - [x] TV-Test „a late series error“ repariert: Die Startseite kannte die Serie manchmal schon
  - [x] Enigma2: gleiches Raster, Cover nie als Filmhintergrund, 86 Tests grün. Abweichung: kein Trailer, kein Cast; Bild auf einer Box nicht geprüft

- [ ] **Sport im Hauptmenü · 31.12.2026 · Claude · `feature/filme-und-sport`:** [Machbarkeit, Quellen und Abnahmeliste](docs/plans/SPORT-LIVE.md).
  - [x] TV-Client: Spiele aus dem eigenen Programmführer erkennen (Fußball, Basketball, MMA/UFC), mehrere Sender je Spiel, normaler Player, zurück zum Spiel, Teams je Profil, PIN-Sperre, fünf Sprachen. Keine fremden Sportdienste
  - [x] Tariks Wunsch vom 01.01.: in Klassisch ist Sport ein kleiner Knopf in der unteren Reihe, keine große Kachel. In Modern und Kino steht er hinter den Favoriten
  - [x] 01.01.: Erkennung am echten Programmführer geprüft und neu geschrieben (vorher 0, jetzt rund 270 Spiele). Spiele aus Sendernamen mit Uhrzeit, Wiederholungen auf einer Karte, polnische, türkische und englische Programmtexte
  - [x] Native App (Windows, Android-Handy, iPhone, Linux): GPT, Korrekturen von Claude. Senderwahl je Spiel, Teams folgen, zurück zum Spiel. Bei M3U-Playlists nur Spiele mit Datum im Sendernamen, XMLTV wird dort nicht ausgewertet
  - [x] Enigma2: Antigravity, nach Review nachgebessert (alle Sender erreichbar, Programmführer wird erneuert, Suche im Hintergrund), 104 Tests. Auf einer echten Box nicht geprüft
  - [x] Trailer der nativen App im eigenen Fenster statt im Browser, Porträts und Sterne wie auf Tariks Foto (Claude)
  - [x] [1.0.8](https://github.com/tariktech7/dado-player/releases/tag/v1.0.8) am 01.01. auf GitHub und für beide TV-Profile veröffentlicht, Datenschutzhinweise auf Webseite und Dado Connect ergänzt
  - [x] Microsoft Store: 1.0.81 am 01.01. eingereicht (Übermittlung 14, Zertifizierung läuft). Amazon: Build 109 am 01.01. eingereicht, laut Amazon live bis 06.01.2027
  - [x] Google Play: Build 109 am 01.01. zur Überprüfung gesendet, [Starttest](https://github.com/tariktech7/dado-player/actions/runs/53144328683) in 64 und 32 Bit grün
  - [x] Nach Googles Freigabe am 01.01. in der Play Console veröffentlicht
  - [x] Mit einem echten Programmführer geprüft: TV-Client, native App und Enigma2 finden dieselben 265 Spiele
  - [x] Android-Emulator mit 1.0.8: Sportknopf, Filmseite, Trailer in der App und Zurück geprüft. Der Trailer brauchte dort 14 Sekunden, deshalb gilt überall eine Frist von 30 statt 15 Sekunden
  - [ ] Später: Lädt Android bei offener App sein Farbschema neu (beobachtet direkt nach dem Hochfahren), baut das System die Activity neu auf und die App beendet sich. Älteres Verhalten, nicht durch 1.0.8 entstanden

### Android: Fernbedienung, Maus und Touch überall, Schrift auf dem Beamer · 30.12.2026 · GPT (Umsetzung), Claude (Prüfung) · `feature/android-eingabe`, Worktree `../dado-eingabe`

Tariks Auftrag: In der Android-App aus Google Play (`com.tarik.dadoplayer`) muss jedes Menü und jeder Button per Fernbedienung, Maus und Touchscreen erreichbar sein. Die Schrift sah auf seinem Android-Beamer sehr komisch aus; prüfen, ob eine Android-eigene Schrift besser ist.

- [x] Ursachen und Liste aller Menüs: [Bericht](docs/history/2026-12-30-android-eingabe.md). Beamer ohne TV-Merkmal galten als Handy, Mausrad und Zeiger kamen nicht an
- [x] Fernbedienung: Fokus immer sichtbar, alles erreichbar, Zurück und OK überall richtig, auch Dialoge, Textfelder, Player
- [x] Maus (Zeiger, Mausrad, Rechtsklick) und Touch (Tippen, Wischen, lange drücken) überall
- [x] Schrift: im Beamer-Bild (1080p, 160 dpi) passten die Größen nicht zusammen; jetzt einheitlich skaliert, dazu Androids Systemschrift. Am echten Beamer noch nicht bestätigt
- [x] 204 Rust-Tests und [Emulatorlauf](https://github.com/tariktech7/dado-player/actions/runs/52790481379) mit Fernbedienung, Maus und Touch in 1080p und 720p, 64 und 32 Bit, grün
- [x] [1.0.7](https://github.com/tariktech7/dado-player/releases/tag/v1.0.7) am 30.12. auf GitHub und für beide TV-Profile veröffentlicht, Build 108 mit `release_play.py` bei Google Play zur Überprüfung eingereicht
- [x] iPhone-Simulatortest war einmal rot („did not report advancing video“), für den [veröffentlichten Stand](https://github.com/tariktech7/dado-player/actions/runs/52795638124) grün
- [x] TV-Test „Kino: a late series error…“ am 01.01. repariert (`feature/filme-und-sport`)
- [x] Microsoft Store: 1.0.80 am 30.12. eingereicht (Übermittlung 13, „Vorverarbeiten“), 202 Tests grün, Fenster öffnet und schließt
- [ ] Tarik prüft auf dem Beamer

### Google Play: Dado Player veröffentlichen · 30.12.2026 · Claude · `release/v1.0.6-beta.1`

Tariks Auftrag vom 30.12.: Google hat die App genehmigt, Claude soll sie veröffentlichen.

- [x] 1.0.3 (Build 96) am 30.12. um 14:39 Uhr in 177 Ländern und „Rest der Welt“ veröffentlicht
- [x] Produktion ist aktiv, der [Store-Eintrag](https://play.google.com/store/apps/details?id=com.tarik.dadoplayer) ist ohne Anmeldung erreichbar; Installation auf einem Gerät noch nicht geprüft
- [x] Update 1.0.6 (Build 106) am 30.12. in der Produktion eingereicht (Tariks Ja): Paket aus dem [CI-Lauf zum Tag](https://github.com/tariktech7/dado-player/actions/runs/52495688633), Bibliotheken und Signatur geprüft, laut Google 3.531 Telefonmodelle mehr und keines weniger
- [x] 1.0.6 am 30.12. freigegeben und veröffentlicht
- [x] 1.0.7 am 30.12. freigegeben und veröffentlicht, der öffentliche Store-Eintrag zeigt 1.0.7. Die verwaltete Veröffentlichung bleibt an
- Skript `release_play.py` baut der Chat „Skripte für Amazon und Google Play“ (30.12.), siehe „Store-Skripte“. Upload klappt ohne Computer Use: Paket über einen lokalen Server per `fetch` ins Feld `input[type=file][accept=".aab"]` legen

### Qualitätsrunde mit GPT auf Ultra · 29.12.2026 · GPT (Umsetzung), Claude (Auswahl, Prüfung) · `feature/gpt-qualitaet`, Worktree `../dado-qualitaet`

Tariks Auftrag: Restkontingent von GPT sinnvoll für Verbesserungen am Projekt nutzen. Nur belegte Fehler und messbare Gewinne, keine Umbauten um des Umbaus willen. OpenAI setzt das Kontingent in der Nacht zum 30.12. zurück, bis dahin darf alles verbraucht werden. Nichts veröffentlichen oder ausrollen.

- [x] 1. Native App (`src/`, `android/`): Abstürze, Hänger, Datenverlust. Bekannt: Die Filmposition geht verloren, wenn Android die App während der Wiedergabe beendet. 13 Fehlergruppen behoben, dazu eine Korrektur von Claude, Tests grün ([Bericht](docs/history/2026-12-29-qualitaet-nativ.md)). [Android mit Emulator-Tests](https://github.com/tariktech7/dado-player/actions/runs/52508881723) und [iPhone](https://github.com/tariktech7/dado-player/actions/runs/52508882155) grün. Nächster Schritt: Filmposition auf einem echten Handy prüfen
- [x] 2. Kauf, Lizenz und Gerätesync (`licensing/`, `connect/`, Client-Teile): Sicherheit und verlorene Käufe. Sechs Fehler behoben, einen Umbau zurückgenommen, Tests grün ([Bericht](docs/history/2026-12-29-qualitaet-kauf.md)). Nächster Schritt: Lizenzserver erst nach Tariks Ja aktualisieren, vor den Apps
- [x] 3. TV-Client (`SmartTV/client`): Hänger, Speicher und Tempo mit großen Listen. Sechs Fehler behoben, Start mit 58.000 Einträgen 5,0 → 3,5 s und Speicher 22 → 13 MB von Claude nachgemessen, Tests grün ([Bericht](docs/history/2026-12-29-qualitaet-tv.md)). Offen: Kino-Suche verliert unter hoher Last selten den Fokus, 1 von 20 Testläufen, auch im alten Stand. Nächster Schritt: vier Multiview-Fenster und Standby auf echtem Fire TV prüfen
- [x] Claude prüft jeden Diff, lässt alle Tests laufen und führt Gutes zusammen: alles auf `feature/gpt-qualitaet`, Builds für [Android](https://github.com/tariktech7/dado-player/actions/runs/52618158169), [Google TV](https://github.com/tariktech7/dado-player/actions/runs/52618164219), [Samsung/LG](https://github.com/tariktech7/dado-player/actions/runs/52619919414) und [iPhone](https://github.com/tariktech7/dado-player/actions/runs/52618128989) grün, iPhone-Simulator beim [selben nativen Stand](https://github.com/tariktech7/dado-player/actions/runs/52561688708) grün. Nächster Schritt: Tarik entscheidet über Lizenzserver und neue Version

### 1.0.6 Beta 1 veröffentlichen · 29.12.2026 · Claude · `release/v1.0.6-beta.1`

Tariks Ja vom 29.12.2026: Verbesserungen der Qualitätsrunde als Beta auf GitHub.

- [x] Alle Pakete gebaut (Windows 79, Android/Google TV 107, iOS 98, TV 79). CI für Rust, Android, Google TV und TV grün, 139 Oberflächentests grün, Windows startet und schließt mit Code 0. iPhone lokal gebaut, der zusätzliche GitHub-Lauf wartete noch auf einen Mac
- [x] [1.0.6 Beta 1](https://github.com/tariktech7/dado-player/releases/tag/v1.0.6-beta) veröffentlicht. Prüfsummen, TV-Beta-Kanal und AltStore-Quelle stimmen, stabiler Kanal unverändert
- [x] Tarik bestätigt am 29.12.: Auf dem iPhone bleibt die Filmposition nach dem Schließen der App erhalten
- [ ] Offen: dasselbe auf einem Android-Handy, dazu vier Multiview-Fenster und Standby auf dem Fire TV

### Lizenzserver aktualisieren, mit Backup und Nutzervergleich · 29.12.2026 · Claude

Tariks Ja vom 29.12.2026, solange bei vorhandenen Nutzern nichts kaputt geht: vorher Backup, danach vergleichen. Künftig bei jeder größeren Änderung am Lizenzserver genauso.

- [x] Backup, dann alter und neuer Code mit allen 90 Geräten im Probelauf: 362 Anfragen, keine Abweichung
- [x] `dado-license` (Version `f3468035`, davor `21cafb2e`) und `dadopay` (`fb4fe7fc`, davor `8d0b89b3`) aktualisiert
- [x] Alle Nutzer mit dem Backup verglichen: nichts fehlt, nichts geändert. 24 Geräte zusätzlich am echten Server geprüft. Offen: echte Zahlung nach dem Update
- [x] Ablauf in AGENTS.md und `licensing/README.md` festgehalten. Beta veröffentlicht

### iOS-Skill mit Codex-Cloud-Vorschau · 29.12.2026 · Claude

- [x] Skill `ios-builder` für alle drei KIs angelegt (`~/.ki/skills`): Vorschau in Codex Cloud, Simulator auf GitHub, Paket fürs Gerät
- [x] Vorschau in Tariks Konto gestartet: SwiftUI läuft als WebAssembly im Browser, kein echter Simulator
- [x] Test beendet: Codex bedient die Vorschau selbst. Metal, Video, Netzwerk, Swift-Pakete und C gehen nicht, Dado Player läuft dort also nicht. Skill ergänzt. Nächster Schritt: bei der nächsten SwiftUI-App nutzen

### Kein Ton bei manchen Sendern auf Fire TV · 28.12.2026 · Claude · `release/v1.0.5`

Tariks Auftrag (dringend): Manche Sender haben auf dem Fire TV Cube keinen Ton, vor allem „24/7 Kino DE“. Ursache finden, für alle Builds prüfen, beheben, sofort bei Amazon und auf GitHub veröffentlichen.

- [x] Ursache: 15 von 22 gemessenen deutschen 24/7-Sendern senden Dolby AC-3. Die Fire-TV-/Google-TV-App hatte dafür keinen eigenen Dekoder und reichte den Ton nur durch
- [x] Eigener Dekoder für Dolby, DTS und MP2 (LGPL, `.github/workflows/media3-ffmpeg.yml`). Der Tontest im Emulator (`android/tests/tv_audio.sh`) zeigt: ohne ihn bleiben AC-3, E-AC-3, MP2 und DTS stumm, mit ihm haben alle Ton
- [x] Andere Plattformen: Windows, Android-Handy, Linux und iPhone (VLC) dekodieren selbst. Samsung und LG hängen vom Dekoder des Fernsehers ab, dort ist kein Fall gemeldet
- [x] [1.0.5](https://github.com/tariktech7/dado-player/releases/tag/v1.0.5) veröffentlicht (Windows 77, Android/Google TV 105, iOS 96, TV 77). Prüfsummen und TV-Update-Dateien stimmen
- [x] Fire-TV-Build 105 am 28.12. mit `scripts/release_amazon.py` eingereicht, laut Amazon spätestens am 02.01.2027 live
- [ ] Offen: Ton auf einem echten Fire TV Cube bestätigen. Multiview folgt im nächsten Eintrag

### Android-App startet manchmal nicht · 28.12.2026 · Claude

Meldung von Tariks Vater, danach „geht wieder“. Auftrag: Ursache suchen.

- [x] Paket 1.0.5 geprüft: Signatur, Download und Inhalt in Ordnung, zu 1.0.4 nur die Versionsnummer geändert
- [x] Mit dem veröffentlichten 1.0.5 im Emulator (Android 11) nachgestellt: Beendet Android die `GameActivity` im Hintergrund und der Prozess lebt weiter, wartet `android_app_free` in `onDestroy` endlos, weil winit 0.29 `MainEvent::Destroy` ignoriert. Der nächste Start hängt ohne Fenster, bis der Prozess beendet ist. Wird die Activity im Vordergrund neu angelegt, stürzt die App ab (`ndk-context`). Ob das beim Vater die Ursache war, ist ohne Protokoll seines Geräts nicht belegt
- [x] Behoben (`feature/tv-multiview-sound`): Der Prozess endet mit der Activity, HDR-, Dock- und SIM-Wechsel legen sie nicht mehr neu an. `android/tests/android_relaunch.sh` hängt mit 1.0.5 und besteht mit dem neuen Paket, 64 und 32 Bit ([Lauf](https://github.com/tariktech7/dado-player/actions/runs/52382703626))
- [x] [1.0.6](https://github.com/tariktech7/dado-player/releases/tag/v1.0.6) am 29.12. auf GitHub veröffentlicht (Windows 78, Android/Google TV 106, iOS 97, TV 78)
- [ ] Rückmeldung vom Vater mit 1.0.6

### Dolby-Ton in Multiview auf Fire TV und Google TV · 28.12.2026 · Claude · `feature/tv-multiview-sound`

Tariks Auftrag: Auch in Multiview sollen Dolby-Sender Ton haben. Bisher spielte es dort über das HTML-Video ohne Dolby-Dekoder.

- [x] Eigene Media3-Fenster (`TvTiles.java`, `multiview-google.tsx`), ältere APKs behalten nach einem Web-Update das HTML-Video
- [x] Oberflächentest und Emulator-Prüfung mit Dolby-Sendern: Raster, Tonwechsel, Vollbild
- [x] [1.0.6](https://github.com/tariktech7/dado-player/releases/tag/v1.0.6) auf GitHub veröffentlicht
- [x] 1.0.6 bei Amazon: durch Build 109 (1.0.8) ersetzt, am 01.01. eingereicht
- [ ] Auf einem echten Fire TV testen, auch mit vier Fenstern

### Stabile Version 1.0.4 · 27.12.2026 · Claude · `release/v1.0.4`

Tariks Auftrag: Beta 5 auch als stabile Version veröffentlichen. Inhalt wie 1.0.3 Beta 5, nach der Zählregel als 1.0.4.

- [x] Windows 76, Android/Google TV 104, iOS 95, TV 76 gebaut. CI für App, Android, Google TV und TV grün, Windows startet und schließt
- [x] [1.0.4](https://github.com/tariktech7/dado-player/releases/tag/v1.0.4) ist die aktuelle stabile Version. Prüfsummen, TV-Updates in beiden Kanälen und AltStore-Quelle stimmen
- [x] Amazon: durch Build 105 (1.0.5) ersetzt. Microsoft Store: 1.0.75 ist live und inhaltlich gleich, nächster Upload mit der nächsten Windows-Änderung

### Neue Standards und ruhiger Design-Wechsel · 27.12.2026 · Claude · `feature/defaults-dark-ts`

Tariks Auftrag: In jeder Version 24 h, Live-Format TS und Farbschema Dunkel als Standard. Der Wechsel zwischen Modern, Klassisch und Kino ändert nur die Optik. Danach alle Plattformen bauen und auf GitHub, im Microsoft Store und bei Amazon veröffentlichen.

- [x] Standards gesetzt, eigene Auswahl bleibt erhalten. 159 App-, 71 TV-, 86 Enigma2-Tests und die TV-Oberflächentests grün
- [x] Beim Design-Wechsel wurde nichts überschrieben, aber Kino blendete das Farbschema aus. Es bleibt jetzt sichtbar, mit Hinweis und Test je Plattform
- [x] [1.0.3 Beta 5](https://github.com/tariktech7/dado-player/releases/tag/v1.0.3-beta.5) (Windows 75, Android/Google TV 103, iOS 94, TV 75) und [Enigma2 0.6.1](https://github.com/tariktech7/dado-player/releases/tag/enigma2-v0.6.1) veröffentlicht. Prüfsummen, TV-Update-Dateien und AltStore-Quelle stimmen
- [x] Microsoft Store: 1.0.75 am 27.12. eingereicht (Übermittlung 12, „Vorverarbeiten“), 157 Tests grün, Fenster öffnet und schließt. Freigabe prüfen mit `python scripts/release_store.py status`
- [x] Amazon: Build 103 am 27.12. eingereicht, laut Amazon spätestens am 01.01.2027 live. Startet im Android-Emulator, alle drei Fire-TV-Cube-Generationen sind freigegeben, nur drei Sticks mit Vega OS nicht
- [ ] Offen: MPEG-TS als Standard auf echten TVs (vor allem LG und HTML-Player) und auf dem iPhone (Bild-in-Bild, AirPlay) prüfen
- [ ] Offen: Lokales Android-SDK in `%TEMP%/android-build/sdkroot` ist unvollständig (Plattform 34 fehlt). Fire-TV-Pakete so lange über den Workflow `google-tv.yml` bauen und lokal signieren

### Store-Skripte für Amazon und Google Play · 28.12.2026 · Claude · `release/v1.0.4`

Tariks Auftrag: wie `scripts/release_store.py` für Microsoft auch je ein Skript für Amazon und Google Play. Erst auf die Liste, Tarik bald daran erinnern.

- [x] Tarik erinnert (28.12.): Amazon jetzt einrichten, Google Play erst nach der Veröffentlichung dort
- [x] `scripts/release_amazon.py`: Fire-TV-APK testen, auf GitHub bauen und starten, lokal signieren, prüfen, Upload-Schritte zeigen. Mit Build 104 in fünf Minuten ganz durchlaufen ([Lauf](https://github.com/tariktech7/dado-player/actions/runs/52291275702)), falsche Pakete werden abgelehnt. Build 105 damit am 28.12. eingereicht
- [x] `scripts/release_play.py` (Tarik, 30.12.; Zweig `feature/release-play`): Play-Paket von GitHub holen, signieren, prüfen, an die Play Console übergeben. Mit 1.0.6 (Build 106) in 45 Sekunden durchlaufen ([Lauf](https://github.com/tariktech7/dado-player/actions/runs/52495776451)), falsche und unsignierte Pakete werden abgelehnt, Übergabe lokal geprüft
- [ ] Build 106 war am 30.12. schon von Hand hochgeladen (gleicher Weg per `fetch`, klappt in der echten Play Console). Nächster Schritt: `serve` beim nächsten Play-Update zum ersten Mal echt nutzen

### Microsoft Store aktuell halten · 24.12.2026 · Claude · `feature/store-release-script`

Tariks Auftrag: Store-Version regelmäßig nachziehen, am besten mit einem Skript, das Zeit und Kontingent spart. Stand: Store hat 1.0.70, das Projekt 1.0.74 (1.0.3 Beta 4).

- [x] `scripts/release_store.py`: Store-Stand vergleichen, testen, bauen, prüfen, für den Upload bereitstellen. Mit 1.0.74 einmal ganz durchlaufen
- [x] Store-Update 1.0.74 (1.0.3 Beta 4) am 24.12. eingereicht (Übermittlung 11, „Vorverarbeiten“), 156 Tests grün, Fenster öffnet und schließt, SHA-256 `40b8dc92…17d1e2`
- [x] 1.0.74 freigegeben und am 27.12. öffentlich im Store

### Multiview auf Samsung vor Tizen 7 · 24.12.2026 · Claude · `fix/tizen5-multiview`

Befund von Tarik: Multiview geht auf Tizen 5 mit keinem Player und keiner Einstellung.

- [x] Ursache im Code: Vor Tizen 7 liefen zwei HTML-Videos, unabhängig vom eingestellten Player. Samsung dokumentiert zwei gleichzeitige Bilder (`IN_APP_MULTIVIEW`) erst ab Tizen 7
- [x] Tizen 5 bis 6.5: ein Bild zur Zeit über den normalen Live-TV-Player samt dessen Einstellungen, der zweite Sender bleibt gespeichert, Hinweis in fünf Sprachen, neuer UI-Test
- [x] Mit Tariks Auftrag vom 24.12. als [1.0.3 Beta 4](https://github.com/tariktech7/dado-player/releases/tag/v1.0.3-beta.4) veröffentlicht (Windows 74, Android 102, iOS 93, TV 74). Dabei behoben: Das Windows-Paketskript übernahm bei umgeleitetem Cargo-Ordner das Programm der Vorversion und bricht jetzt bei falscher Version ab
- [ ] Multiview auf dem Tizen-5-Fernseher prüfen (Tarik)

### Enigma2: Multiview und mehr Tempo · 24.12.2026 · Claude · `feature/enigma2-multiview`

Tariks Auftrag vom 24.12.: Der nächste Build bekommt Multiview, hier auf höchstens zwei Bilder begrenzt. Außerdem ist die App etwas langsam und soll schneller werden, wo es noch geht.

- [x] Multiview mit zwei Fenstern wie im Original, erreichbar aus Modern, Klassisch und Kino (`multiview.py`). 12 neue Tests grün, im echten Enigma2 bedient. Ton liegt auf dem Hauptdecoder, das zweite Bild läuft stumm auf dem zweiten; beim Tonwechsel starten beide Streams neu
- [x] Logo im Pluginbrowser mit blauem Hintergrund statt durchsichtiger Ecken (Tariks Wunsch vom 24.12.), im Pluginbrowser des echten Enigma2 gesehen
- [x] Tempo: Rechenzeit je Taste beim Scrollen der Senderliste im echten Enigma2 am PC in Modern von rund 10 auf 6 ms, in Klassisch von 20 auf 10,5 ms (Median aus 40 Tasten). Runde Formen, Verläufe und Hintergrund werden gemerkt, `damage` rechnet mit Kanten, Threads für Bilder werden wiederverwendet. 984 gezeichnete Bereiche pixelgleich mit vorher. Das Zeichnen in Enigma2 selbst (rund 14 ms im eigenen Thread) ist unverändert
- [x] 0.6.0 gebaut: 86 Tests grün, Rundgang mit dem fertigen IPK in Modern, Klassisch (HD) und Kino ohne Fehler, opkg aktualisiert 0.5.0 auf 0.6.0. Pakete in `Enigma2/dist`
- [x] 0.6.0 nach Tariks Ja ohne Box-Test veröffentlicht und in `main` übernommen: [enigma2-v0.6.0](https://github.com/tariktech7/dado-player/releases/tag/enigma2-v0.6.0) als Vorabversion, neuestes Release bleibt v1.0.3
- [ ] Test auf der Box (zwei Bilder gleichzeitig, Tempo)

### Enigma2-Plugin an die Original-Builds angleichen · 24.12.2026 · Claude · `fix/enigma2-parity`

Tariks Meldung vom 24.12.: Der Enigma2-Build lädt nach dem Anmelden sehr lange im Profil-Bildschirm, das Scrollen ist falsch (Seitensprung, am letzten Kanal springt der Fokus nach links in die Kategorien) und die App weicht zu stark von den echten Builds ab. Maßstab ist der TV-Client: Der Fokus bleibt bei Zeile 6 bis 7 stehen und die Liste läuft weiter. Prüfung im echten Enigma2 (WSL, gedrosselt auf Box-Tempo).

- [x] Ladezeit: Ursache war das Warten auf den ganzen Katalog. Jetzt öffnet die App, sobald die Sender da sind (gemessen mit 10 % CPU und 23.000 Titeln: 1,8 bis 2,7 s statt 7,7 bis 9,7 s), Filme und Serien laden nach
- [x] Scrollen wie im Original: Fokus bleibt bei Zeile 7 stehen, am Listenende kein Sprung nach links. Tests gehen in allen drei Oberflächen eine Liste ganz durch
- [x] Bezeichnungen, Menüs, Abläufe und Aufbau von Modern und Klassisch wie im Original (Tariks Ergänzung: „viele Sachen sind plötzlich umbenannt“), Bild für Bild mit dem TV-Client verglichen; `Enigma2/update_texts.py` meldet abweichende Texte
- [x] Kino als dritte Oberfläche neben Modern und Klassisch (Tariks Ergänzung)
- [x] 71 Tests grün, im echten Enigma2 (HD und Full HD) geprüft, Pakete 0.5.0 gebaut und mit opkg installiert
- [x] Mit Tariks Ja vom 24.12. ohne vorherigen Boxtest als [enigma2-v0.5.0](https://github.com/tariktech7/dado-player/releases/tag/enigma2-v0.5.0) veröffentlicht (Beta, 1cb38d6). Geprüft: Der Updater von 0.4.0 findet, lädt und prüft das öffentliche Paket, opkg aktualisiert von 0.4.0 auf 0.5.0
- [x] Tariks Auftrag vom 24.12.: Knopf „Liste aktualisieren“ mit Text wie in 1.0.3 Beta 3, in allen Oberflächen und fünf Sprachen. Bilder mit dem Original verglichen, 72 Tests grün
- [x] Stand ohne neues Release nach `main` übernommen (b0b590c)
- [ ] Rückmeldung von der Box: Videobild, Vorschau und Tempo. Nächster Schritt: Vater aktualisiert im Plugin unter Einstellungen → Updates

### Knopf „Liste aktualisieren“ und mittige Knöpfe · 24.12.2026 · Claude · `feature/refresh-label`

Tariks Auftrag: Der Aktualisieren-Knopf oben rechts trägt in allen Builds und Sprachen den Text „Liste aktualisieren“; Symbole und Texte sitzen in allen Knöpfen mittig (auf Tizen 5 saß die Lupe daneben).

- [x] Text in Klassisch, Modern und Kino, TV-App und native App, fünf Sprachen. In sehr schmalen Fenstern bleibt das Symbol
- [x] Lupe auf Samsung 2019 bis 2021: Chromium vor 83 ignoriert `grid` auf Knöpfen, jetzt `flex`. Neuer Test prüft alle Knöpfe auf allen Seiten
- [x] Als [1.0.3 Beta 3](https://github.com/tariktech7/dado-player/releases/tag/v1.0.3-beta.3) veröffentlicht (Windows 73, Android 101, iOS 92, TV 73)
- [x] iPhone-Paket wird immer lokal gebaut: `python scripts/release_beta.py build-ios`, 4,5 Minuten statt Warten auf GitHub
- [ ] Lokal gebautes iPhone-Paket (jetzt Build 93) auf einem echten iPhone öffnen (Tarik)

### Klarname, Privatadresse und Handynummer aus der Öffentlichkeit · 24.12.2026 · Claude

Tariks Auftrag: überall nur „Dado IT Solutions“, wo es rechtlich geht.

- [x] Fundstellen: Google Play (Organisationsname, Adresse, Nummer), Microsoft Store (Copyright-Zeile), Impressum, Datenschutzseiten, Dado Connect, PayPal-Link in der Windows-App
- [x] Datenschutzseiten, Dado Connect und Dokumente im Repository geändert. Das Impressum behält den Namen (Pflicht bei Einzelunternehmen)
- [x] Website und Dado Connect mit den neuen Texten veröffentlicht und öffentlich geprüft
- [x] Microsoft Store: Copyright-Zeile in beiden Sprachen auf „© 2026 Dado IT Solutions“ geändert, wird mit Übermittlung 11 sichtbar
- [ ] Tarik: geschäftliche Nummer und Geschäftsadresse besorgen, danach bei Google, D&B und im Impressum ändern; PayPal-Link auf ein Geschäftskonto umstellen
- [ ] Amazon, LG und Samsung: öffentliche Anbieterangaben ansehen

### 1.0.3 Beta 2 veröffentlichen · 24.12.2026 · Claude · `release/v1.0.3-beta.2`

Tariks Auftrag vom 24.12.: die neuen Top-10-Zahlen für alle Plattformen veröffentlichen. Windows Build 72, Android und Google TV Build 100, iOS Build 91, TV Build 72. Stabil bleibt 1.0.3, laufende Store-Prüfungen bleiben unberührt.

- [x] Version gesetzt. Der rote iPhone-Lauf zu 032c9db lag nur an einem fehlenden Mac bei GitHub, der Wiedergabetest im Simulator war grün
- [x] Alle sieben Pakete gebaut, Tests und CI grün
- [x] [GitHub-Release](https://github.com/tariktech7/dado-player/releases/tag/v1.0.3-beta.2) und TV-Updates Build 72 veröffentlicht und öffentlich geprüft, AltStore-Quelle aktualisiert

### Kino: Top-10-Zahlen nicht mehr hinter den Postern · Claude

Tariks Rückmeldung vom 24.12.: „Kino“ sieht auf den ersten Blick super aus, aber bei den Top 10 stecken die Zahlen hinter den Postern.
- [x] TV-Client (Samsung, LG, Google TV, Fire TV): Zahl vollständig neben dem Poster, auch die „10“
- [x] App (Windows, Android, iPhone, Linux): Zahl vollständig neben dem Poster, auch die „10“
- [x] Vorher-Nachher-Bilder geprüft; 158 Rust-, 132 TV-Oberflächen- und 70 TV-Tests grün. Neuer Test meldet verdeckte Zahlen
- [x] Tariks Ja zur Veröffentlichung am 24.12.
- [x] Tariks Wunsch, DadoPay unten rechts in der Amazon-App zu zeigen (24.12.): nicht umgesetzt. Amazon hat 1.0.1 genau deshalb abgelehnt und verbietet den Hinweis im Vertrag. Weg für Käufer ohne Amazon ist die Website

### Builds prüfen, Fehler beheben, Last beim Abspielen senken · 23.12.2026 · Claude · `perf/playback-load`

Tariks Auftrag: alle Builds und Fehler prüfen, App so schnell und sparsam wie möglich machen, damit Streams flüssig laufen. Maßstab: gemessene CPU-/GPU-Last beim Abspielen und im Leerlauf, vorher und nachher; Aussehen und Funktionen bleiben gleich.

- [x] Alle CI-Läufe geprüft: Android, Google TV, Tizen/LG und Rust grün; iOS war nur ohne freien Mac bei GitHub, Neustart 51436190926 grün. Ein wackliger TV-Test (PersonalGrid) entwackelt.
- [x] Gemessen (Windows, 1080p50): Leerlauf 0 % CPU/GPU, Wiedergabe 86 % GPU-3D und 19 bis 22 % CPU
- [x] Ursache: die Oberfläche zeichnete beim Abspielen mit voller Bildrate mit. Behoben (1f80e87): GPU 45 %, CPU 15 %. Android nicht nachgemessen.
- [x] Volle Tests am 24.12. grün: 158 Rust-, 131 TV-Oberflächentests, CI für Android, Google TV, iOS (mit Wiedergabe im Simulator), Samsung/LG und Rust. Android-App im Emulator: 3 % eines Kerns im Leerlauf, 4 % bei 1080p50 (Debug-Build, Dekodierung im Systemprozess).

### Samsung-Streams ruckeln · 23.12.2026 · Claude · `perf/playback-load`

Tariks Meldung: auf Windows und Handy laufen die Streams fast nie ruckelig, auf Samsung (Tizen) schon. Ziel: Ursache im Player finden und beheben oder einen besseren Player einbauen, der alles Bisherige kann.

- [x] Ursache eingegrenzt: Tarik sieht das Ruckeln auf Samsung in jeder IPTV-App. AVPlay setzt nach einer Lücke mit wenig Puffer wieder an; unsere App hat zusätzlich nach 2 s Stillstand den Stream neu geöffnet und den Puffer verworfen. AVPlay bleibt der beste Player (Hardware-Decoder, alle Tonformate); hls.js/mpegts.js kosten Rechenzeit und können MP2 nicht.
- [x] Behoben (1f80e87, 233b758): Lücken abwarten, Nachfüllen 8 s, bei unruhiger Leitung 12 s, gestaffelt neu verbinden, nach drei Lücken einmal HLS/MPEG-TS wechseln, Zähler „Aussetzer“ in der Vorschau. Tests mit simuliertem AVPlay grün.
- [ ] Bestätigung am echten Samsung-TV durch Tarik (Format und „Aussetzer“ unter der Vorschau ablesen, WLAN gegen Kabel vergleichen)

### Dritter Stil „Kino“ neben Klassisch und Modern · 23.12.2026 · Claude · `feature/kino-style`

Tariks Auftrag: dritter Stil, sehr stark an Netflix angelehnt, besonders am TV. Filme, Serien und Suche im Netflix-Stil, Live-TV bleibt schnell und übersichtlich. Name frei wählbar, aber ohne Markenrisiko: „Kino“ (Englisch „Cinema“). Eigene Farben, eigenes Logo, keine fremden Marken oder Grafiken.

- [x] Entwurf: obere Navigation, Titelbühne mit großem Bild, die dem Fokus folgt, Reihen mit stehendem Rahmen, Top 10 nach Bewertung, Kategorien als Reihen, Titelseite mit Staffeln und ähnlichen Titeln, Suche mit Tastenfeld links und Treffern rechts, Live-TV bleibt die schnelle Liste. Immer nur sichtbare Karten im Speicher.
- [x] TV-App (Samsung, LG, Google TV, Fire TV; b0b1346): 6 eigene UI-Tests, mit 30.000 Filmen so schnell wie „Modern“ bei halb so vielen Elementen. Pakete für 2020+ und 2019 bauen.
- [x] Windows, Android, iPhone (d184424, e8e20c1): Reihen, Titelbühne, Titelseite, Suche, Maus, Fernbedienung. Release-App unter Windows im Leerlauf 0,3 % CPU, mit 30.000 Filmen rund 2 ms pro Bild im Debug-Build.
- [x] Alle Sprachen (DE, EN, TR, FR, IT) und Tests: 158 Rust-Tests, 70 TV-Tests
- [ ] Sichtprüfung auf echtem TV, Handy und iPhone durch Tarik (Einstellungen → Allgemein → Oberfläche → Kino)

### 1.0.3 Beta 1 veröffentlichen, danach Laptop aus · 23.12.2026 · Claude · `release/v1.0.3-beta.1`

Tariks Auftrag (23:35 Uhr): „wenn du fertig mit allem bist und alles getestet und hochgeladen hast zum updaten usw. dann schalte bitte den laptop aus.“ Nach der festen Reihenfolge ist das 1.0.3 Beta 1. Laufende Prüfungen bei Google, Amazon und LG bleiben unberührt.

- [x] Volle Tests und CI auf allen Plattformen grün (b71f1be). Dabei im Emulator gefunden und behoben: umbrochener Freischalten-Link und „Zurück“ über dem Serientitel auf Handys.
- [x] [GitHub-Release 1.0.3 Beta 1](https://github.com/tariktech7/dado-player/releases/tag/v1.0.3-beta) und TV-Updates Build 71 (beide Samsung-Profile), AltStore-Quelle Build 90; öffentliche Dateien am 24.12. mit den lokalen verglichen. Stabil bleibt 1.0.3.
- [x] Build 99 seit 24.12., 00:17 Uhr im internen Test bei Google Play; die Prüfung von Build 96 läuft unverändert weiter.
- [x] Signiertes Paket auf dem Haupt-TV installiert (Version 1.0.3, Build 71), App nicht gestartet.
- [x] Rust-Prüfung auf `main` war seit dem 21.12. rot, weil der Test für die Menübilder den Kaffee-Button auf Englisch erwartete. Test korrigiert, App unverändert.
- [x] Laptop herunterfahren (letzter Schritt nach diesem Eintrag)
- [ ] Nächster Schritt: Rückmeldung von Tarik zu „Kino“ und zu den Samsung-Streams, danach stabile Version mit Bildern von „Kino“ für README und Website

### Google Play: App für alle Android-Geräte (wichtig, nächstes Update)

Ziel (Tarik, 23.12.): Die App lässt sich auf möglichst allen Android-Geräten installieren. Heute enthält das Play-Paket nur `arm64-v8a`; auf Tariks Beamer meldet der Play Store „Your device isn't compatible with this version“ (vermutlich 32-Bit, am Gerät noch nicht geprüft).

- [x] 23.12. mpv, LibVLC (LGPL, NDK 21) und Rust-Bibliothek für `armeabi-v7a` gebaut und in `play-libs.json` festgeschrieben (Zweig `feature/play-32bit` in `../dado-play`).
- [x] 23.12. Gemeinsames App Bundle, Prüfskripte und CI erweitert; [CI-Lauf 51389993572](https://github.com/tariktech7/dado-player/actions/runs/51389993572) grün, Testvideo läuft auch als 32-Bit-App.
- [x] 23.12. Build 97 (1.0.3) im internen Test veröffentlicht. Unterstützte Modelle laut Google: Telefon 9.183 auf 12.732, Tablet 5.098 auf 6.986, TV 11 auf 3.128, keines entfällt.
- [ ] Tarik: Build 99 auf dem Beamer installieren und Wiedergabe prüfen.
- [x] Ersetzt durch 1.0.6 (Build 106, 30.12.): Danach Build 98 in Produktion einreichen, sobald Google Build 96 freigegeben hat (vorher nicht, sonst beginnt die Prüfung neu).
- [ ] Bedienung per Fernbedienung und TV-Eintrag im Play Store klären.
- [ ] `feature/play-32bit` später zusammen mit `feature/amazon-iap` zusammenführen; direkte APK ist weiterhin nur 64 Bit.


### Google Play: abgebrochener Kauf, Fernbedienung, Zweige zusammenführen · 23.12.2026 · Claude · `fix/play-purchase-recovery`

Ziel: Ein vom Play Store unterbrochener Kauf schaltet von selbst frei, TVs und Beamer kaufen über Google Play und sind per Fernbedienung bedienbar.

- [x] Ursachen gefunden: leere Kaufliste direkt nach dem Kauf galt als endgültig, Fehler wurden vom Preis überdeckt, auf TV-Geräten war Google Play Billing aus (stattdessen DadoPay), der Sperrbildschirm reagierte nicht auf Fernbedienungen.
- [x] Behoben; Kaufablauf gegen simuliertes Google Play geprüft (`android/tests/store-billing/run.sh`, 18 Prüfungen, auch in CI).
- [x] `feature/play-32bit`, `feature/amazon-iap` und `release/v1.0.3` ohne Konflikte zusammengeführt; 146 Rust-, 63 TV-, 7 Fire-TV- und 29 Lizenztests bestanden.
- [x] Build 98: [CI-Lauf 51436190230](https://github.com/tariktech7/dado-player/actions/runs/51436190230) grün, Bedingungen, Sperrbildschirm und Wiederherstellen im Emulator nur mit Fernbedienungstasten bedient, am 23.12. um 22:18 im internen Test veröffentlicht.
- [x] Verwaltung zeigte trotz Google-Kauf „Testphase“: Käufe wurden geprüft, aber nie gespeichert. Migration 0008 und beide Worker am 23.12. ausgeliefert, 30 Servertests bestanden, echter Testkauf aus dem Emulator gespeichert.
- [x] Gerät des Vaters (D7-52DA…): Testkauf vom 23.12. einmalig von Hand nachgetragen (`backfill-2026-12-23`, mit Audit-Eintrag). Beim nächsten Öffnen der App ersetzt der echte Google-Nachweis den Eintrag.
- [x] DadoPay-Käufe in der Verwaltung am 23.12. eingeschaltet (`CHECKOUT_PURCHASES` in `wrangler.admin.jsonc`); bisher keine bezahlte Bestellung, eine offene.
- [ ] Auf echtem TV oder Beamer prüfen: Google-Kauf statt DadoPay, Bedienung per Fernbedienung.
- [x] Ersetzt durch 1.0.6 (Build 106, 30.12.): Build 98 statt 97 für die Produktion einreichen, sobald Build 96 freigegeben ist.

### Dringend: Nutzungsbedingungen lassen sich nicht annehmen · GPT (Umsetzung), Antigravity (Recherche), Claude (Ursache, Prüfung, Auslieferung)

Tariks Auftrag vom 23.12.: Ein Nutzer der Windows-Store-Version sieht beim Zustimmen nur „Speichern fehlgeschlagen. Versuche es erneut.“ und kommt nicht in die App. Schnellstmöglich beheben und direkt ausliefern; alle Plattformen prüfen.
- [x] Plattformen: Die TV-Clients (Samsung, LG) lassen Nutzer auch bei Speicherfehlern hinein. Die native App (Windows, Android, iOS, Linux) sperrt sie aus, `src/ui/terms.rs`
- [x] Im echten Store-Paket nachgestellt: Eine schreibgeschützte `settings.json` lässt das Ersetzen dauerhaft mit Fehler 5 scheitern. Ob es beim meldenden Nutzer genau das ist, ist unbekannt; deshalb darf kein Speicherfehler mehr sperren
- [x] Speichern übersteht Schreibschutz, blockierte Zwischendateien und kurze Sperren; ein Speicherfehler sperrt niemanden mehr aus, auch neue Profile bleiben für die Sitzung nutzbar (GPT, von Claude ergänzt; 146 und 144 Tests grün, Clippy sauber)
- [x] Stabile 1.0.3 am 23.12. für Windows, Android, Google TV, LG, Samsung und iOS veröffentlicht (Windows 70, Android 96, iOS 89, TV 70), TV-Updates in beiden Kanälen, https://github.com/tariktech7/dado-player/releases/tag/v1.0.3. Die IPA kam wegen Mac-Engpass bei GitHub von einem Intel-Runner, Quellstand gleich
- [x] Store-Paket 1.0.70 (Submission 10) ist freigegeben und im Microsoft Store verfügbar (Partner Center, 23.12.)

### Google Play: neueste Android-Version mit Kauf veröffentlichen · Claude (Play Console), GPT/Antigravity (Zuarbeit)

Tariks Auftrag vom 23.12.: Das Play-Konto ist jetzt offiziell ein Unternehmenskonto. Neueste Android-Version bauen, hochladen, in den Store bringen und den Kauf wie besprochen einrichten (Einmalkauf 12,00 € in Deutschland, `com.tarik.dadoplayer.unlock`, 7 Tage Testzeit).
- [x] 23.12.: Konto ist ein Organisationskonto, Produktion ist ohne 12 Tester frei. Für das Kaufprodukt fehlt noch das Google-Händlerkonto (Tarik)
- [x] Play-Paket 1.0.3 (Build 96, CI-Lauf 51345886849) geprüft, signiert und am 23.12. im internen Test veröffentlicht
- [x] 23.12.: Google-Händlerkonto angelegt, Einmalkauf `com.tarik.dadoplayer.unlock` aktiv (12,00 € in Deutschland, 174 Länder), Servicegebühr 15 % angemeldet (alles mit Tariks Zustimmung)
- [x] 23.12.: Cloud-Projekt `dado-player-kauf`, Play-API und Dienstkonto `play-purchase-check` angelegt (Rechte nur für diese App: ansehen, Finanzdaten, Bestellungen); Lizenzserver vorbereitet, Tests 29/29; Liste „Test1“ als Lizenztester gewählt
- [x] 23.12.: Produktion mit 96 (1.0.3) in allen Ländern zur Prüfung an Google gesendet; verwaltete Veröffentlichung ist an, live geht sie nur per Klick
- [x] 23.12.: Tarik hat den Schlüssel in den Worker-Secrets gespeichert; `/v1/store/google/ready` meldet 200, Schlüsseldatei ist gelöscht
- [x] Virtuelles Android-Handy mit Play Store für den Testkauf läuft (`C:\Users\Tarik\Android-Test`, AVD `playtest`); nach dem Test wieder löschen
- [x] 23.12. Testkauf mit Googles Testkarte in der Play-Version 1.0.3 (Build 96) bestanden: „In Google Play freigeschaltet“, auch nach Unterbrechung durch einen Play-Store-Neustart und nach App-Neustart; Bestellung in der Play Console „Verarbeitet“.
- [x] 30.12. erledigt: Nach Googles Freigabe in der Play Console unter „Veröffentlichungen – Übersicht“ veröffentlichen (Stand 23.12., 17:20: wird überprüft).
- [x] 23.12. Auftrag von Tarik: persönlicher Name aus den Nutzungsbedingungen entfernt (5 Sprachen, `shared/terms.json`). Impressum und Datenschutz behalten ihn. Kommt mit dem nächsten Update in die Apps.
- [ ] Bankkonto in der Play Console am 23.12. eingetragen (Angabe von Tarik). Nächster Schritt: Tarik bestätigt den Betrag der Testüberweisung im Zahlungsprofil
- [ ] Kaufprodukt anlegen, Kaufprüfung im Lizenzserver einrichten und einen Testkauf prüfen
- [x] `feature/play-lgpl`: mpv/FFmpeg und LibVLC (Lauf 51342347841) ohne GPL-Teile gebaut, Quellen geprüft, fest eingetragen
- [ ] Produktion einreichen und Ergebnis prüfen

### Amazon Fire TV: Ablehnung beheben, Kauf über Amazon IAP · GPT (Umsetzung), Claude (Prüfung, Konsole, Einreichung)

Tariks Auftrag vom 23.12.: Amazon hat 1.0.1 abgelehnt, weil die Freischaltung nicht über Amazon In-App Purchasing läuft (Funktionsprüfung bestanden). Amazon-Kauf einbauen, DadoPay in der Amazon-Version ausschalten, Preis wie bei Google Play höher als 10,00 € (12,00 €), Käufer müssen sicher freigeschaltet werden, danach neue Version hochladen und neu einreichen.
- [x] `feature/amazon-iap` (Ordner `../dado-amazon`): Kauf, Wiederherstellung und Erstattung über Amazon IAP, keine Links oder QR-Codes zu DadoPay (GPT, von Claude geprüft; Tests grün, Start und Fernbedienung im Emulator geprüft)
- [x] Belegprüfung im Lizenzserver samt Migration 0007 am 23.12. eingespielt, noch ausgeschaltet (`AMAZON_STORE_PURCHASES=disabled`)
- [x] Dauerkauf `com.tarik.dadoplayer.tv.unlock` angelegt (12,00 €, „Ready to Submit“); Antrag 1.0.3 (Version 96) samt Texten und 103 Fire-TV-Geräten als Entwurf gespeichert
- [x] Shared Key hinterlegt, Bankdaten bei Amazon gespeichert (Tarik), Kaufprüfung eingeschaltet. Dabei Fehler behoben: Cloudflare kennt `redirect: "error"` nicht, jede Prüfung wäre gescheitert
- [x] 23.12.: Steuerformulare USA und Kanada fertig (Tarik), Kaufprodukt für 12,00 € von Amazon genehmigt, Fire-TV-Version 1.0.3 (Build 96, 103 Modelle) eingereicht, Status „Submitted“
- [x] Von Amazon freigegeben und im Appstore für Fire TV veröffentlicht (laut Tarik, 24.12.2026). Damit vor der Frist 31.12.2026 für 80 % Umsatzanteil
- [ ] Kauf auf dem Fire TV mit dem Amazon App Tester prüfen
- [ ] Neue Version einreichen und Status prüfen
- [x] DadoPay in der Amazon-App geprüft (24.12.): bleibt aus. Amazons Vertrag verbietet in der App jeden anderen Zahlungsweg und jeden Hinweis darauf, auch nachträglich per Update. Eine über DadoPay gekaufte Lizenz nimmt die Amazon-Version aber an (7 Fire-TV- und 30 Lizenztests grün)
- [x] Tarik: „Ja, freischalten“ (24.12.). Geräte aus dem Amazon Appstore können auf der DadoPay-Website mit ihrer Geräte-ID kaufen, die App bleibt unverändert. Doppelkauf gesperrt, wenn bei Amazon oder Google schon bezahlt wurde. 31 Tests grün, live mit einem erfundenen Fernseher bis zur Kaufauswahl geprüft (Testgerät danach gelöscht)
- [x] Amazon-Konsole angesehen (24.12., 14:18 Uhr): App „Live on Appstore“ seit 12:25 Uhr, 100 %. Kein Verkauf im Bericht. Alle fünf Geräte mit bestätigtem Amazon-Kauf waren schon vor 12:25 Uhr registriert, stammen also sehr wahrscheinlich von Amazons Prüfern. Seit der Veröffentlichung noch kein neues TV-Gerät
- [ ] Verkaufsbericht ab 25.12. erneut ansehen (Amazon zeigt Zahlen verzögert)

### Plugins, Graphify, Motion Design und Opus 5.6 für alle Projekte · Claude (Plan, Einrichtung), Antigravity (Bewertung)

Tariks Auftrag vom 22.12.: die besten Plugins aus vier Quellen global für alle drei KIs einrichten, besonders Graphify. Nur Benutzer-Ebene, kein Produktcode betroffen.
- [x] Vier Quellen samt PDF und verlinktem Artikel gelesen (Ausnahme: Installationsanleitung zu den 30 Plugins verlangt eine E-Mail-Adresse; Original-Repos stattdessen direkt geprüft)
- [x] 30 Plugins bewertet, Code und Hooks der Auswahl gelesen; Tabelle mit Gründen in `~/.ki/skills/QUELLEN.md`
- [x] Graphify und sechs Skills in Claude, GPT und Antigravity geladen und je einmal real benutzt (`aso`, `humanizer`, `diagnosing-bugs` und `projekt-check` nur als geladen geprüft). Graphify liegt unter `~/.local/share/uv`, weil GPTs Sandbox `%APPDATA%` nicht lesen darf
- [ ] Claude-CLI nutzt noch Opus 5.5: winget bietet erst 2.1.352, Opus 5.6 ist dort noch unbekannt. Nächster Schritt: `winget upgrade Anthropic.ClaudeCode`, sobald 2.1.354 oder neuer da ist, dann das Modell prüfen
- [x] Graphify 0.9.132 für Dado Player (5.444 Knoten, ohne `vendor/`) und png2svg-local (2.152) eingerichtet, nur Code, über `.git/info/exclude` aus Git gehalten; aktualisieren mit `python ~/.ki/graph.py` (11 s). ripgrep dazu installiert, weil der Graph sonst Rust-Aufrufe über Dateigrenzen übersieht
- [x] Eigene Skills `motion-design` und `projekt-check`, Regeln 10 bis 12 in `~/.ki/REGELN.md`, in alle drei Regeldateien und Skill-Ordner synchronisiert

### W-IdNr. und USt-IdNr. trennen · Claude

Tariks Auftrag vom 22.12.: Laut Brief sind beide Nummern verschieden; überall die richtige verwenden und alle Nummern lokal merken.
- [x] Nummern samt Status in `~/.ki/firmendaten.json`, Hinweis in den globalen Regeln aller drei KIs
- [x] Fundstellen geprüft: im Projekt nur das Impressum der Website (`website/.local/impressum.json`)
- [x] USt-IdNr. am 22.12. geklärt (Tarik hatte sich verschrieben): Die im Impressum veröffentlichte ist richtig und im EU-Register gültig, keine Änderung nötig
- [ ] Genaue W-IdNr. aus dem Brief fehlt noch; Steuerangaben in den Stores bei nächster Gelegenheit gegenprüfen

### Linux-Version und Dreambox-Plugin · Claude (Plan, Prüfung), Antigravity (Enigma2), GPT (Linux) · eigene Zweige

Tariks Wunsch vom 21.12.: Version für Box-Geräte wie Dreambox und generell für Linux. Das sind zwei getrennte Produkte: Dreambox, VU+ und ähnliche Boxen laufen mit Enigma2 (Plugin in Python, Player der Box), Linux-PCs bekommen die vorhandene Rust-App. Beginn nach den laufenden Fehlerbehebungen.
- [x] Antigravity: Recherche und Prototyp 0.1.0 in `Enigma2/` (nur lokal, nicht im öffentlichen Git, bis die GPL-Frage geklärt ist), `.ipk` und `.deb` gebaut, 7 Tests grün. Nächster Schritt: Claude prüft, Test auf der Box des Vaters
- [ ] Antigravity (GPT hatte nur noch 6 % im 5-Stunden-Fenster): Rust-App unter Linux x86_64 bauen und starten, Paket und CI, ARM-Machbarkeit. Stand: Zweig `feature/linux` im Worktree `../dado-linux` (dd4e48c, nicht gepusht), `.deb` unter `../dado-linux/Releases/Linux`; Sender, Player und Bedienleiste laufen in WSL, Multiview ist unter Linux aus (Versuche im Git-Stash). Nächster Schritt: auf einem echten Linux-PC mit Grafikkarte testen, dort Multiview weiter untersuchen
- [x] Claude: Plugin 0.2.0 für OpenATV 8.1 geprüft: Absturz bei offenen Dialogen behoben, Spulen, Weiterschauen, Umschalten, Anmeldung per dado.txt; 17 Tests grün, Installation mit echtem opkg geprüft
- [x] Vater hat `.ipk` 0.2.0 am 22.12. auf der Box (OpenATV 8.1) installiert und gestartet. Rückmeldung: kein Logo im Menü bei Dado Player; Oberfläche und Bedienung ganz anders als in der bisherigen App; keine Einstellungen und keine Menüs
- [ ] GPT: Plugin 0.3.0 mit Logo im Plugin-Menü, Oberfläche und Bedienung wie die TV-App (Startseite, Menüleiste, Kacheln und Poster), Einstellungen und Profile. Nur `Enigma2/`, ohne `Enigma2/devtools/`
- [x] Antigravity: Linux-Zweig auf 1.0.2 Beta 3, Windows-Optionen ausgeblendet, `.deb`- und `.tar.gz`-Skripte, CI ohne Veröffentlichung, `docs/LINUX.md` (a5b254b bis 35be1bf, nicht gepusht); Claude hat den Diff geprüft
- [x] Claude: Linux 1.0.2 Beta 3 in WSL gebaut (127 Tests grün, clippy sauber), `.deb` und `.tar.gz` installiert, gestartet und entfernt, Bild und Bedienleiste im Player geprüft; Pakete unter `../dado-linux/Releases/Linux`. Multiview bleibt aus (Versuch im Stash). WSL-Befehle führt Claude aus, weil Antigravitys Rechteprüfung sie ablehnt. Nächster Schritt: Tariks Ja zum Veröffentlichen und ob Linux kostenlos bleibt
- [x] Claude: echtes Enigma2 (OpenATV-Quelle) läuft in WSL; `Enigma2/devtools/start.sh` spielt das Plugin ein, drückt Tasten, macht Bilder; `testserver.py` liefert erfundene Daten
- [x] Claude: Plugin 0.3.0 im echten Enigma2 geprüft: Logo, Hauptmenü, Anmeldung, Navigation, Einstellungen, Profile, Detailseiten und Player-Leiste laufen
- [x] GPT: 0.3.1 mit Postern, Senderlogos, Symbolen, neutralem Profilnamen und gefüllter Startseite. Claude: 33 Tests grün, Update von 0.2.0 mit opkg, Anmeldung, Blättern, Favoriten, Abmelden und Wiederanmelden im echten Enigma2 geprüft; Paket am 22.12. an Tarik
- [x] Rückmeldung vom Vater (GigaBlue UE 4K, OpenATV 8.1): Absturz beim Beenden, Zurück wirkt manchmal nicht, klassischer Modus fehlt. Absturz in WSL mit gleicher Meldung nachgestellt: `self.items` überschrieb `dict.items` des Bildschirms, sobald eine Liste offen war. Behoben, Test verhindert Wiederholung; Zurück führt jetzt direkt zur Startseite, die Beenden-Frage steht auf „Ja“
- [x] Antigravity: klassischer Modus als `classic.py` (nur diese Datei, Symbole und Test)
- [x] GPT: In-App-Update über GitHub-Releases (`updater.py`), Einstellung Layout und Einbau in `modern.py`, danach Version 0.4.0
- [x] Claude: beides im echten Enigma2 geprüft (Update mit echtem opkg) und als [enigma2-v0.4.0](https://github.com/tariktech7/dado-player/releases/tag/enigma2-v0.4.0) veröffentlicht; Updater findet und prüft das öffentliche Paket. Nächster Schritt: Rückmeldung von der Box
- [x] Claude: [Linux-Beta](https://github.com/tariktech7/dado-player/releases/tag/v1.0.2-beta.3-linux) am 22.12. veröffentlicht (35be1bf, Pakete aus der CI, glibc 2.35, kostenlos ohne Lizenzprüfung); Installation, Start und öffentliche Prüfsummen geprüft. Eigener Tag, damit die übrigen Beta-3-Pakete `v1.0.2-beta.3` behalten. Nächster Schritt: Test auf echtem Linux-PC mit Grafikkarte
- [ ] Claude: beide Ergebnisse prüfen, Paket 0.3.0 an Tarik. Veröffentlichung von Plugin und Linux nach Tariks Ja; beim Plugin vorher die GPL-Frage klären

### Abmelden und Profile entfernen im Menü „Profile“, alle Versionen · Claude (Plan, Prüfung), GPT/Antigravity (Umsetzung) · `fix/tv-home-scroll`

Wunsch von Tarik und seinem Vater vom 21.12.: Im Menü „Profile“ abmelden können, auch so, dass kein Profil mehr übrig ist. Stand im Code: `App::logout` gibt es, ist aber im Profilmenü nicht erreichbar; `App::delete_profile` nur auf der Anmeldeseite, die man angemeldet nicht erreicht; die TV-App hat weder Abmelden noch Entfernen.
- Vorgabe des Vaters: Nach dem Abmelden genügt ein Klick auf das gespeicherte Profil, ohne neue Eingabe. Nach dem Entfernen muss alles neu eingegeben werden. Beides im Menü „Profile“.
- [x] Windows, Store, Android, iPhone (GPT, geprüft von Claude): Abmelden behält die Daten und meldet mit einem Klick wieder an; Entfernen fragt nach und löscht die Zugangsdaten samt Sicherungskopien; Favoriten, Verlauf und PIN-Sperren kommen bei Neuanmeldung mit demselben Zugang zurück. Standard 140, Store 138 Tests grün, Android- und iOS-Check grün, Bildprüfung Windows ok
- [x] Samsung, LG, Google TV: dasselbe (Antigravity, geprüft von Claude); 61 Unit-Tests und alle UI-Tests grün, Web-Update-Hashes unverändert
- [x] Claude: geprüft und committet; in 1.0.2 Beta 2 veröffentlicht und als Store-Update 1.0.68 eingereicht

### Store unter Windows 10: Filme und Serien bleiben leer · Claude (Diagnose, Prüfung), GPT (Umsetzung) · `fix/tv-home-scroll`

Tariks Meldung vom 21.12.: Bei seinem Vater (Windows 10, Store-Version) stehen Filme und Serien auf 0, Anzeige „Keine passenden Titel“, keine Fehlermeldung.
- [x] Claude: drei stille Ursachen im Code gefunden (`src/client.rs`): M3U-Link legt alles unter Live-TV ab; Antworten wie `{"user_info":…}`, `{"error":…}`, `false` gelten als leere Liste; leere Filmliste trotz vorhandener Kategorien wird weder wiederholt noch pro Kategorie geladen noch gemeldet
- [x] GPT: alle drei behoben, M3U-Links werden zu Xtream-Profilen, ehrliche Anzeige mit Neuladen
- [x] Claude: geprüft; gefundener Fehler behoben (Einträge mit `name` und `title` zugleich wären alle verworfen worden). Standard 138, Store 136 Tests grün, Android- und iOS-Check grün
- [x] Dieselben Fälle in der TV-App behoben (Antigravity). Claude: Sperren der Kindersicherung gingen beim Umstellen auf Xtream verloren und Folgen konnten einer fremden Serie zugeordnet werden, beides behoben und getestet
- [ ] Store-Update 1.0.68 am 21.12. eingereicht und laut öffentlichem Store-Katalog live (geprüft 22.12.). Nächster Schritt: beim Vater mit dem M3U-Link bestätigen (**Ursache bestätigt am 21.12.:** Der Vater war doch per M3U-Link angemeldet; mit Xtream-Daten sind Filme und Serien da. Es war also Ursache 1. Nächster Schritt: Link-Erkennung in App und TV-App ausliefern)

### Startseite Modern scrollt am Samsung-TV ruckelig · Claude (Koordination), GPT · `fix/tv-home-scroll`

Tariks Meldung vom 21.12. zu 1.0.2 Beta 1: Startseite in Modern ist beim Scrollen sehr langsam und ruckelig, alle anderen Ansichten sind schnell und flüssig.
- [x] Verdacht im Code: `scroll-motion.ts` begrenzt nur auf der Startseite die Zeit pro Bild auf 34 ms und den Schritt auf 2,6 px/ms; unter 30 Bildern pro Sekunde wird daraus Zeitlupe
- [x] GPT: Verdacht belegt und behoben; Scrollende bei gehaltener Taste 633 → 259 ms (6× Drosselung) und 2.104 → 360 ms (12×), Raster pro Taste 117 → 67 ms, 52 Unit- und alle UI-Tests grün, Web-Update-Hashes unverändert
- [x] Claude: Diff und Messwerte geprüft, committet. Nächster Schritt: Antigravity geht die übrigen Menüs durch
- [x] Antigravity, alle übrigen Menüs in Klassisch und Modern gemessen und optimiert: Raster pro Taste Favoriten 228 → 50 ms, Suche 140 → 11 ms, Einstellungskacheln 92 → 54 ms, Weiterschauen 27 → 13 ms; Live-TV, Filmraster und übrige Ansichten im Rahmen der Messschwankung unverändert. Claude: Diff geprüft, veraltete Programmtexte auf Senderkarten verhindert. In Windows/Android/iPhone keine solche Zeitbremse gefunden. Nächster Schritt: UI-Tests mit langer Favoritenliste (Antigravity)
- [ ] [1.0.2 Beta 2](https://github.com/tariktech7/dado-player/releases/tag/v1.0.2-beta.2) am 21.12. veröffentlicht, Pakete und TV-Update Build 68 öffentlich geprüft. Nächster Schritt: Tarik bestätigt das Scrollen am Samsung-TV
- [x] Tariks Meldung vom 21.12. abends: Animation hängt weiter, etwa 2 Bilder/s. Nachgestellt mit 20× Drosselung (alt 2 Bilder/s). Ursache: rund 200 Karten ohne eigene Ebene, jedes Animationsbild rechnete und zeichnete die ganze Seite neu; Filme und Sender halten nur sichtbare Karten vor
- [x] Behoben: Bewegung läuft im Compositor (ein Scrollschritt pro Taste), Reihen laden Karten nach, Senderliste, Kategorien und Einstellungen haben eine eigene Ebene. 20×: 2 → 28–37 Bilder/s, 6×: 17–25 → 48–59
- [x] TV-Update Build 69 (1.0.2 Beta 3, e9390ef) auf `tizen-updates` (a3c7047) veröffentlicht, beide Profile öffentlich identisch
- [ ] Tarik bestätigt das Scrollen am Samsung-TV. Die übrigen Beta-3-Pakete sind noch nicht veröffentlicht; dort ändert sich nur die Version

### 1.0.2 Beta 1 · schnellere Bedienung und toter Code raus · Claude (nur Koordination), GPT, Antigravity · `release/v1.0.2-beta.1`

Tariks Auftrag vom 21.12.: Die App reagiert, zumindest am TV mit der Fernbedienung, verzögert; vor ein paar Wochen war sie viel schneller. Ursache finden, alle Versionen beschleunigen, toten Code entfernen, daraus 1.0.2 Beta 1. Aussehen und Funktionen bleiben gleich.
- [x] GPT: Live-TV baute bei jeder Taste alle Zeilen neu auf; jetzt 84 → 37 ms (Klassisch) und 86 → 56 ms (Modern) bei 6-facher CPU-Drosselung, 121 UI-Tests grün (`f6cc625`)
- [x] Antigravity statt GPT (5-Stunden-Limit leer): Filmraster Klassisch rund 110 → 74 ms, Modern ohne messbaren Gewinn bis zum sichtbaren Bild, Zeichenaufwand laut Trace auf rund ein Drittel gesenkt (`6681c22`). Schatten und Verläufe kosten nichts Messbares
- [x] Antigravity: Favoriten, Startseite, Suche und Kataloglisten werden zwischengespeichert statt pro Bild neu gefiltert (Startseite 3,9 → 0,3 ms), Handy-Senderliste virtualisiert, `sidebar.rs` entfernt; alle Rust-Prüfungen grün (`30da2fc`)
- [x] Claude: alle Diffs geprüft und committet, 121 UI-Tests und Rust-Tests grün
- [x] Version 1.0.2 Beta 1 gesetzt (Windows 67, Android 93, iOS 86, Tizen 67), alle sieben Pakete gebaut und geprüft
- [ ] Gefühl auf Tariks echtem Fernseher prüfen, besonders das Filmraster in Modern
- [x] Nach Tariks Ja vom 21.12. veröffentlicht: [1.0.2 Beta 1](https://github.com/tariktech7/dado-player/releases/tag/v1.0.2-beta), TV-Beta-Kanal auf Build 67; stabil bleibt 1.0.2. Nächster Schritt: Tariks Eindruck am Fernseher abwarten

### Store 1.0.61 · Fehler, Auto-Update, Gleichstand mit Portable · Claude (Koordination), Antigravity, GPT

Ziel: Store-Version verhält sich wie die portable Version. Tariks Auftrag vom 20.12.: Filme/Serien werden nicht bei allen Nutzern korrekt geladen; im Multiview laufen beide Töne statt nur der gewählte; neu: Auto-Update aus dem Microsoft Store beim Start, abschaltbar in den Einstellungen (wie bei der GitHub-Version).
- [x] 20.12. Antigravity: Vergleich Portable vs. Store (Basis `4879fc9`, inkl. `7481f2a`) samt Ursachenanalyse für Filme/Serien (20 s Gesamt-Timeout, paralleler Abruf, fehlender API-UA/TLS-Bypass, strenges `episodes`-JSON, fehlendes Fehlerbanner in Filme/Serien; `runFullTrust` nicht durch Manifest-Capabilities blockiert) und Multiview-Ton (geteilte Windows-WASAPI-`mmdevice`-Session bei LibVLC 3) in [docs/analysen/store-vs-portable-2.md](docs/analysen/store-vs-portable-2.md) dokumentiert. Nächster Schritt: GPT behebt den Filme/Serien-Abruf und den Multiview-Ton anhand der priorisierten Fix-Liste.
- [x] 20.12. GPT: Store-Multiview startet Kacheln stumm, hält je VLC-Player eine eigene DirectSound-Lautstärke und wendet die aktuelle Tonzuordnung beim Playing-Ereignis erneut an, geprüft durch Regressionstest und zwei native VLC-Player. Nächster Schritt: Claude prüft den Diff und Tarik bestätigt den Tonwechsel mit seinen Streams.
- [x] 20.12. GPT: Store-Updates prüfen beim Start asynchron, installieren bei aktivierter Automatik und passender Store-Richtlinie im Leerlauf oder per manueller Aktion mit Microsoft-Dialog, geprüft mit 125 normalen und 123 Store-Tests sowie Store-Release-Build. Nächster Schritt: Claude prüft und committet den Diff, die Update-Abnahme folgt mit einer installierten Store-Version und einem verfügbaren Update.
- [x] Filme/Serien-Fix und P0/P1-Punkte aus Antigravitys Analyse von Claude selbst umgesetzt (siehe unten); übrige Abweichungen sind gewollt oder P2/P3.
- [x] 20.12. Claude: Katalogabruf robuster gemacht (`src/client.rs`): Timeout gilt pro Verbindung/Lesepause statt für den ganzen Download großer Film-/Serienlisten, User-Agent gesetzt, selbstsignierte Zertifikate wie beim Abspielen akzeptiert (folgt `tls_verify`), Listen als Objekt/`null`/mit BOM oder PHP-Hinweis werden gelesen, kaputte Einzeleinträge übersprungen statt ganze Liste verwerfen, Staffeln als Array, `stream_type` ohne Groß/Klein, Serien-Cover/Datum-Fallbacks. 15 Client-Tests grün. Nächster Schritt: `client::set_tls_verify` beim Laden der Einstellungen aufrufen und Fehlerbanner auf Filme/Serien zeigen (nach GPTs Runde, weil `app.rs`).
- [x] 20.12. Claude: Nachgezogen: Fehlerbanner mit Grund (z. B. „Zeitüberschreitung“, „HTTP 403“) auch auf Filme/Serien, Zertifikats-Einstellung gilt für den Katalog, fehlgeschlagene große Liste wird einmal einzeln wiederholt, VLC verbindet bei Abbruch neu (`:http-reconnect`). GPTs Diff geprüft (Multiview: DirectSound pro Kachel + Mute nach `Playing`; Store-Update über `StoreContext`). 125 Standard- und 123 Store-Tests grün, Store-Release-Build grün. Nächster Schritt: Nach Tariks Ja `bump --store` auf 1.0.61, MSIX bauen, selbst hochladen und einreichen.

### 1.0.2 · voller Release für alle Plattformen und Store-Update · Claude · `release/v1.0.2`

Tariks Ja vom 21.12.: beides veröffentlichen, als voller Release statt Beta.
- [x] Version 1.0.2 stabil (Windows 66, Android 92, iOS 85, Tizen 66), `bump --stable` ergänzt
- [x] Alle sieben Pakete gebaut; 121 TV-UI-Tests, Rust-Tests und die CI für iOS, Android, Google TV, Samsung und LG sind grün
- [x] [1.0.2](https://github.com/tariktech7/dado-player/releases/tag/v1.0.2) ist als Latest veröffentlicht; beide TV-Kanäle liefern Build 66, öffentliche Downloads sind identisch mit den geprüften Paketen
- [x] Store-Paket 1.0.66 gebaut, Start geprüft und am 21.12. eingereicht (Submission 8), inzwischen freigegeben und im Store

### Nutzungsbedingungen beim ersten Start und Türkisch, Französisch, Italienisch · alle Versionen · Claude

Tarik 21.12.: Beim ersten Start scrollbarer Text, der gelesen und bestätigt werden muss (nur Player, keine Inhalte, Haftung, weitere wichtige Punkte); drei neue Sprachen; beides für ALLE Builds (Windows, Store, Android, iOS, Google TV, Samsung, LG).
- [x] Bedingungen in Deutsch, Englisch, Türkisch, Französisch, Italienisch schreiben (`shared/terms.json`)
- [x] TV-Client (Samsung, LG, Google TV): Bestätigung, fünf Sprachen, Eintrag in den Einstellungen; `check` grün, UI-Tests 121 bestanden, 2 übersprungen (0783187)
- [x] Rust-App (Windows, Store, Android, iOS): Bestätigungsbildschirm im App-Design, fünf Sprachen, Eintrag in den Einstellungen; Tests 131 (Standard) und 129 (Store) bestanden, `cargo ndk check` und `ios-check` ohne Fehler
- [x] Gemeinsame Übersetzungsdatei für beide Codebasen, Test auf fehlende Übersetzungen
- [x] Sichtprüfung Windows portable: Sperre bis Textende, Ablehnen beendet, Zustimmung gespeichert, Oberfläche Türkisch
- [x] Echter iOS-Build in der CI, Pakete mit 1.0.2 veröffentlicht; Bedingungen im Google-TV-Emulator per Fernbedienung gelesen und bestätigt
- [ ] Sichtprüfung auf echtem Handy und echtem Fernseher. Nächster Schritt: Tarik schaut beim nächsten Start auf seinen Geräten

### 1.0.1 Beta 6 · LGPL-mpv für die portable Windows-Version · Claude · `release/v1.0.1-beta.6`

Tariks Ja vom 21.12. („Ja, veröffentlichen“).
- [x] Version 1.0.1 Beta 6 (Windows 65, Android 91, iOS 84, Tizen 65), CI grün. Der iOS-Build war durch die mpv-Umstellung (c2ab92b) kaputt und ist mit 3fa3b40 behoben.
- [x] TV-Client: `check` grün, UI-Tests 119 bestanden, 2 übersprungen; `build` und `collect` vollständig
- [x] Windows-Portable aus dem Paket mit Tariks Profil: mpv (LGPL-DLL) spielt Sender und Film
- [x] Veröffentlicht, 8 Dateien und beide TV-Profile gegen GitHub geprüft (v1.0.1-beta.6)

### mpv lizenzkonform in den Store · Claude

Tarik 21.12.: mpv-Lizenz ansehen, alles Notwendige machen, Update hochladen.
- [x] Lizenz gelesen: mpv ist standardmäßig GPLv2+, LGPLv2.1+ nur ohne die GPL-Dateien (`-Dgpl=false`). Unsere `dist/libmpv-2.dll` hat keinen LGPL-Nachweis. Fertiger LGPL-Build: `mpv-dev-lgpl-x86_64-20261221-git-af4a2cd749.7z` von zhongfly/mpv-winbuild (von mpv.io verlinkt; mpv LGPLv2.1+, FFmpeg LGPLv3; ohne Garantie des Erstellers; Builds werden nur 30 Tage aufbewahrt).
- [x] 21.12. Tarik: Ja. DLL mit passender Prüfsumme getauscht, Lizenztexte im Paket, Hinweis unter Einstellungen > Erweitert, Quellen verlinkt und lokal gesichert ([Nachweis](docs/THIRD-PARTY-DOWNLOADS.md)).
- [x] Paket 1.0.64 (SHA-256 `9d7398df…5b5c`) gebaut und mit Tariks Profil getestet: VLC mit Sender; mpv mit Sender, Film, Spulen und Multiview (2 Sender). Tests 126 und 124 grün. Ton nicht per Gehör geprüft.
- [x] 21.12. 1.0.64 eingereicht (Übermittlung 7, Status „Vorverarbeiten“); 1.0.63 war vorher schon live. Nächster Schritt: nach der Freigabe Auto-Update und mpv in der echten Store-App prüfen.
- [x] Portable GitHub-Version: LGPL-DLL mit Lizenztexten, veröffentlicht mit 1.0.1 Beta 6

### Store: mpv wieder als Option · Antigravity (Umsetzung), Claude (Prüfung, Einreichung)

Tarik 20.12. nachts: mpv als wählbarer Player zurück in die Store-Version, VLC bleibt Standard; danach selbstständig einreichen.
- [x] 20.12. Antigravity: Store-Build (`windows-store`) bietet `mpv` und `VLC` über `settings.effective_player_backend()` an (Standard bleibt `VLC`, automatischer Rückfall auf `VLC` bei fehlendem/defektem `libmpv`, `Store`-Auto-Update/`%TEMP%`-Log/`http`-Basis unverändert; Expertenoptionen, Codec-/Pufferanzeige, Episoden-Standbilder, `preferred_track` und Multiview folgen der gewählten Engine). `cargo fmt --check`, 126 normale Tests, 124 Store-Tests und Store-Release-Build grün; MSIX `Releases/Tests/Dado-Store/Dado-Player-1.0.63.0-x64.msix` (123.591.040 Byte, SHA-256 `a86c3a0e6877d62a421d40fd383b2c40a8120ff033534a0ecf050c55c059810e`, 379 Einträge, inkl. `libmpv-2.dll` + VLC 3.0.24 mit 360 Plugins; altes Paket als `…-ohne-mpv.msix` gesichert). Nächster Schritt: Claude prüft Diff und Paket, testet mpv und VLC mit Tariks Profil und reicht nach Versions-Bump ein.
- [x] 20.12. Claude: Code von Antigravity (c2ab92b) geprüft: mpv wird dynamisch geladen, fehlt `libmpv-2.dll`, bietet die Store-Version nur VLC an und startet normal. Store-Tests 124 grün, Format sauber. Lokal ohne mpv mit Tariks Profil: Sender (Das Erste HD) und Film laufen über VLC.
- [x] Damals nicht eingereicht, weil die alte DLL keinen LGPL-Nachweis hatte; gelöst im Abschnitt „mpv lizenzkonform in den Store“.

### Store 1.0.63 · Sender starten nicht · Claude

Tarik 20.12.: In der Store-Version 1.0.61 läuft kein Sender.
- [x] Ursache: Nach dem Login stellt die App Streams auf den TLS-Port des Anbieters um (`https://…:8443`). Dessen Zertifikat ist abgelaufen, unbekannt und für einen anderen Namen; mpv spielt mit `tls-verify=no`, VLC bricht den Handshake ab (`gnutls: Certificate verification failure`). Über die http-Adresse spielt VLC denselben Sender (mit libvlc direkt geprüft).
- [x] Fix in `src/client.rs`: Store-Build bleibt wie iOS auf der http-Basis der API. Lokaler Store-Build mit Tariks Profil: Das Erste HD läuft in der Vorschau. 15 Client-Tests grün. mpv muss dafür nicht zurück in die Store-Version.
- [x] Paket `Releases/Tests/Dado-Store/Dado-Player-1.0.63.0-x64.msix` (SHA-256 `f8b5b03a3c49acd207eb054da1ae36d211250cbe4ccc1b10ddfb1f77dc5e958d`, Manifest 1.0.63.0, 378 Einträge, kein mpv). Nächster Schritt: Zertifizierung abwarten, dann Sender und Filme in der Store-App prüfen.
- [x] 20.12. Übermittlung 6 mit 1.0.63 selbst hochgeladen, Paket validiert, 1.0.61 ersetzt, sonst unverändert, zur Zertifizierung eingereicht; Status „Vorverarbeitung“.

### 1.0.1 Beta 5 · Filme/Serien-Fix für alle GitHub-Versionen · Claude · `release/v1.0.1-beta.5`

Tariks Ja vom 20.12. Enthält den robusteren Katalogabruf (dbc78c0, ab0041e) für Windows, Android und iOS.
- [x] Version 1.0.1 Beta 5 (Windows 62, Android 90, iOS 83, Tizen 64) gesetzt, committet (1a4d649), gepusht; CI hat Android, Google TV und iOS gebaut.
- [x] TV-Client geprüft: `npm run check` grün, `npm run test:ui` 119 bestanden, 2 übersprungen.
- [x] `build` und `collect` vollständig; Windows-Portable startet im Demo-Modus.
- [x] 20.12. [GitHub-Vorabrelease v1.0.1-beta.5](https://github.com/tariktech7/dado-player/releases/tag/v1.0.1-beta.5) mit 8 Dateien veröffentlicht und vom Skript gegen GitHub verifiziert; beide TV-Profile auf `tizen-updates` (Build 64). Danach `cargo fmt` für die CI-Formatprüfung. Nächster Schritt: Tarik bzw. Nutzer melden, ob Filme/Serien jetzt laden.

### Store-Einreichung 1.0.61 · Claude

- [x] 20.12. Paket gebaut: `Releases/Tests/Dado-Store/Dado-Player-1.0.61.0-x64.msix` (74.811.907 Byte, SHA-256 `164565fbad79103f72815bb1af52e5507d65dfaeea2cb237503f5a30a5a9813e`, Manifest 1.0.61.0, 378 Einträge, kein mpv, VLC vorhanden). Commit cc78e9e.
- [x] 20.12. Übermittlung 5 mit 1.0.61 selbst hochgeladen (lokaler CORS-Server + XMLHttpRequest), Paket validiert, 1.0.60-Paket ersetzt, sonst unverändert, zur Zertifizierung eingereicht; Status „Vorverarbeitung“. 1.0.60 war vorher schon zertifiziert und live. Nächster Schritt: Nach Freigabe Multiview-Ton und Filme/Serien mit Tariks Anbieter prüfen; Auto-Update greift ab dem nächsten Store-Update.

### Store-Einreichung 1.0.60 · Claude

- [x] 20.12. Übermittlung 4 mit `Dado-Player-1.0.60.0-x64.msix` (Paket validiert, 1.0.59-Paket ersetzt, sonst unverändert) zur Zertifizierung eingereicht; Status „Vorverarbeitung“. 1.0.59 war vorher schon zertifiziert und live. Nächster Schritt: Zertifizierung abwarten, dann Filme/Serien mit Tariks Anbieter prüfen.

### Store-Version 1.0.60 bauen · GPT (Build), Claude (Prüfung)

- [x] 20.12. GPT: Mit `release_beta.py bump --store` Windows-Build 60 erzeugt und die Store-Korrekturen aus `7481f2a` als `Releases/Tests/Dado-Store/Dado-Player-1.0.60.0-x64.msix` gebaut (74.831.746 Byte, SHA-256 `c7f5955e952d2208b2f7194b716b8491e403df15a9f60320304df18e9da4fa8e`, Manifest 1.0.60.0, kein libmpv, VLC 3.0.24 mit 360 Plugins bytegleich zu 1.0.59, entpackte EXE im isolierten Demo-Modus gestartet und normal geschlossen). Nächster Schritt: Claude prüft das Paket, committet die Versionsänderungen und gibt Tarik den lokalen Kandidaten zum Testen.
- [x] Claude: Paket geprüft (Manifest 1.0.60.0, 378 Einträge, kein mpv, VLC vorhanden, SHA-256 c7f5955e…a4fa8e, 74,8 MB) und Tarik zum Testen gegeben. Nächster Schritt: Tarik testet mit seinem Anbieter, danach Einreichung nur nach seinem Ja.

### Store-Unterschiede beheben · GPT (Umsetzung), Claude (Koordination)

- [x] 20.12. GPT: Die VLC-Korrekturen für den [Windows-Store-Quellstand](docs/analysen/windows-store-unterschiede.md) sind umgesetzt und mit 123 Standardtests, 126 Store-Tests, nativer VLC-Medienprobe, Store-Release-Build und [Excel-Abgleich](docs/Funktionsmatrix.xlsx) geprüft. Nächster Schritt: Die Änderungen bei verfügbarem Git-Schreibzugriff lokal committen und nach Tariks Freigabe den späteren Store-Kandidaten mit Tariks Anbieter abnehmen.
- [x] Claude: `ki` postet Berichte selbstständig per CLI in die Work-Chats (Claude-App per `claude --resume`, Antigravity-App über ihre lokale Schnittstelle, ChatGPT-App per `codex exec resume`, solange die App den Chat nicht offen hält; sonst Warteschlange). Mit GPTs Bericht getestet. Nächster Schritt: ChatGPT-Zustellung bei geschlossener App bestätigen.

### Funktionsmatrix aller Versionen · Claude (Koordination), GPT, Antigravity

Ziel: Für jede Version jede Funktion erfassen, unerwünschte Unterschiede der Store-Version 1.0.59 finden. Ergebnis: `docs/FUNKTIONSMATRIX.md` (für die KIs) und `docs/Funktionsmatrix.xlsx` (für Tarik, Kreuze und Farben).
- [x] 20.12. Antigravity: Funktionsmatrix aller 10 Varianten in [docs/FUNKTIONSMATRIX.md](docs/FUNKTIONSMATRIX.md) erstellt (15 Bereiche, 106 Funktionen mit Code `G`/`O`/`R`/`B`/`?` und Quellbelegen, inkl. Store-1.0.59-Befunde wie defekte Episoden-Vorschau ohne `libmpv` und sichtbare mpv-Optionen). Nächster Schritt: Claude prüft `docs/FUNKTIONSMATRIX.md` gegen GPTs Store-Analyse und erzeugt `docs/Funktionsmatrix.xlsx`.
- [x] 20.12. GPT: Store-Version 1.0.59 [geprüft und mit der Matrix abgeglichen](docs/analysen/windows-store-unterschiede.md), beide Rust-Läufe mit je 123 bestandenen Tests und [Excel-Export](scripts/funktionsmatrix_excel.py) anhand einer Beispielmatrix und der [fertigen Arbeitsmappe](docs/Funktionsmatrix.xlsx) mit 1.060 überprüften Statuszellen bestätigt. Nächster Schritt: Nach der Store-Zertifizierung Filme und Serien mit Tariks Anbieter prüfen und die Matrixbefunde zur automatischen Spurwahl und zum Seek dort nachvollziehen.
- [x] Claude: Ergebnisse geprüft (Excel lässt sich neu erzeugen, 15 Bereiche, 10 Varianten), committet, Berichte in die Work-Chats. Nächster Schritt: Tarik entscheidet, welche ungewollten Store-Unterschiede behoben werden.

### Gemini als dritter Assistent · Claude

- [x] 20.12. Globale Zusammenarbeit für alle Projekte: Befehl `ki` (`~/.ki/ki.py`, im PATH) beauftragt Claude, GPT und Antigravity und führt pro Projekt die Chats „Claude Work“, „GPT Work“, „Antigravity Work“; `ki kontingent` zeigt das Restkontingent. Globale Regeln mit Stärkenverteilung in `~/.ki/REGELN.md`, verteilt nach `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`. Alle drei mit `ki` im Projekt und in einem leeren Ordner getestet. Antigravity IDE durch die einfache Antigravity-App 2.42 ersetzt.
- [x] 20.12. Oberflächen eingerichtet: In der Claude-App gibt es im Dado-Player-Projekt die Protokoll-Chats „GPT Work“ und „Antigravity Work“ (Regel in REGELN.md). In ChatGPT/Codex Projekte Dado Player, Balatro Trinity, Memory Poker, LifeXP, Baby Reveal angelegt und Chats einsortiert; Antigravity gruppiert nach Projektordner. CLI-Chats (`codex exec`, `agy -p`) erscheinen in ChatGPT- und Antigravity-App nicht; dort bleibt das Protokoll in der Claude-App.
- [ ] Nächster Schritt: Beim nächsten „sag GPT/Antigravity …“ prüfen, dass der Bericht im passenden Work-Chat der Claude-App landet.
- [x] 20.12. Gemini arbeitet über Antigravity (CLI `agy` 1.6.1 und Antigravity IDE 2.10.0 per winget von Google, Tarik angemeldet); die alte Gemini CLI nimmt Privatkonten nicht mehr an und ist entfernt. `GEMINI.md` bindet AGENTS.md ein, `takeover.py gemini` liest die Antigravity-Transkripte aus `~/.gemini/antigravity-cli/brain` und `~/.gemini/antigravity/brain`. Test mit `agy -p` im Repo erfolgreich, eine kleine Leseaufgabe kostete 1 % des 5-Stunden- und 1 % des Wochenkontingents. Ein Gruppenchat (agentchattr) wurde getestet und auf Tariks Wunsch wieder vollständig entfernt; Tarik dirigiert die Assistenten selbst über ihre Oberflächen und CLIs.

### DadoPay · öffentlicher Checkout · Codex

- [x] [TV-Beta 4](https://github.com/tariktech7/dado-player/releases/tag/v1.0.1-beta.4) mit größerem DadoPay-Hinweis und verbleibenden Testtagen im Hauptmenü. Der Sperrbildschirm zeigt QR-Code und DadoPay-Link. Beide Zustände im modernen und im Tizen-5-Browserbuild geprüft. Vier TV-Pakete und beide öffentlichen Samsung-Updateprofile, Build 63, verifiziert.
- [x] Windows-Einstellungen „Unterstützen“ zeigen nur den PayPal-Button. Konto und URL werden im App-Menü und im Tooltip nicht angezeigt. Screenshot-Test bestanden. Das lokale MSIX `Releases/Tests/Dado-Store/Dado-Player-1.0.58.0-x64.msix` wurde gebaut und auf Paketidentität, EXE und VLC-Inhalt geprüft. Eine neue Store-Einreichung steht aus.
- [x] [1.0.1 Beta 3 für TV](https://github.com/tariktech7/dado-player/releases/tag/v1.0.1-beta.3) veröffentlicht. Hinweis auf der Startseite während aktiver Testzeit. QR-Code in den Lizenzeinstellungen füllt vorhandene MAC voraus, die Geräte-ID bestimmt die Zuordnung. Öffentliche DadoPay-Seite, vier TV-Pakete und beide Samsung-Kanäle (Build 62, `f5be208`) verifiziert. 119 UI-Tests bestanden, zwei lokale Codec-Fälle übersprungen. DadoPay-Browsertest zusätzlich mit Tizen-5-Paket bestanden.
- [ ] Native Kandidaten lokal unter `Releases/Tests/V1.0.1-Beta-3`, Android Build 88 signiert, iOS Build 81 ohne Signatur, Windows Build 57. Windows und iOS haben keine DadoPay-Testphase. Öffentliche Android-/Windows-Portable-Pakete warten auf geklärte Verteilung der eingebauten Medienbibliotheken. [Paketbefund](docs/THIRD-PARTY-DOWNLOADS.md)
- [x] Stripe-Live-Preis und unbezahlte Checkout-Sitzung geprüft, Gmail-Testmail angenommen, Vertragsinformationen einschließlich veröffentlichter Telefonnummer und Widerrufsformular bereitgestellt. [DadoPay](https://dadopay.pages.dev/) · [Vertragsinformationen](https://dadopay.pages.dev/vertragsinformationen.txt)
- [x] D1-Migration 0006, Lizenz-Worker und Live-Pages veröffentlicht. Aktive Schalter für Checkout, Widerruf und Wiederherstellung verifiziert. Produktionslauf mit synthetischer TV-Kennung prüfte signierte Testzeit, Grenze für alte Apps, App-Registrierung und Geräteauswahl ohne Bestellung. Synthetisches Gerät wieder entfernt. 25 Backend-Tests grün.
- [ ] Ersten echten Kauf am Fernseher mit Kaufmail, Lizenzabruf und Abgleich in der Verwaltung nachvollziehen. Erst hier zählt physische Hardware als abgenommen.

### Launch-Video 16:9 und 9:16 · 19.12.2026 · Claude mit Codex · `main`

- [x] Recherche auf X: Claude-Code-Videos entstehen meist mit Remotion (React → MP4) bzw. HyperFrames/GSAP. Remotion-Projekt unter [marketing/launch-video](marketing/launch-video/README.md), 28 s, beide Formate aus einem Code, Ton selbst synthetisiert.
- [x] 20.12. Endfassung v8 (29,5 s, klassischer Modus, Vergleich Klassisch/Modern, Multiview mit zwei Sendern, Smart-TV, Endkarte „7 Tage kostenlos testen“) nach neuem gemeinsamem Plan und zwei Prüfrunden mit Codex gerendert, in `marketing/launch-video/out/` und `Releases/Marketing/`. [Plan](marketing/launch-video/notes/storyboard-v6.md) · [Kritik](marketing/launch-video/notes/critique-exchange-v6.md)
- [ ] Nächster Schritt: Tariks Rückmeldung zur Endfassung einarbeiten.

### Dado Player · weitere Stores · Claude

- [x] 18.12. Reihenfolge festgelegt: Amazon Fire TV, LG, Google Play, Apple, Samsung TV (Galaxy Store am 19.12. gestrichen, Apple wegen der Jahresgebühr zurückgestellt; als Nächstes Samsung TV). Zuerst überall die normale Version mit Testzeit; bei Ablehnung eine kostenlose Store-Variante (Tarik). [Plan](docs/plans/APP-STORES.md)
- [x] Amazon-Unterlagen fertig: APK 1.0.1 Beta 2 (Build 87), Icons, Fire-TV-Symbol, Hintergrund, fünf TV-Screenshots mit erfundener Bibliothek, Texte DE/EN und Prüfhinweise. Screenshot-Skript `SmartTV/client/scripts/store-screenshots.mjs`. [Amazon](docs/plans/STORE-AMAZON.md)
- [x] 18.12. Amazon-Konsole ausgefüllt (Claude über Edge): App Setup vollständig (englische Texte für alle Marktplätze, Icons, Tablet- und Fire-TV-Bilder, kostenlos, alle Länder, Zielgruppe 16+, Altersfreigabe, Datenschutz-Fragebogen: Geräte-ID, Kaufstatus, App-Interaktionen, nichts an Dritte). APK Build 87 hochgeladen, nur Fire TV (102 Geräte), DRM aus, Prüfhinweise eingetragen. App-ID `amzn1.devportal.mobileapp.41f194f662704451836051681b505e02`.
- [ ] 18.12. Bei Amazon eingereicht (Tarik bestätigte Export, Status „Submitted“, Build 87, nur Fire TV). Stand 22.12.: „In Review“, Amazon nennt 23.12., 19 Uhr deutscher Zeit als spätesten Termin. Nächster Schritt: Prüfergebnis abwarten, bei Ablehnung wegen IAP/Updates die kostenlose Store-Variante bauen, danach LG Content Store vorbereiten; Kontolöschlink zeigt vorerst auf die deutsche Dado-Connect-Datenschutzseite, eine englische Seite zu App-Daten und Löschung wäre besser.

- [x] 18.12. LG-Unterlagen vorbereitet: IPK 1.0.1 Beta 2, Icon 400×400, Screenshots 1280/1920, Startbild, Kachelfarbe, UX-Szenario-Entwurf und Risiken. [LG](docs/plans/STORE-LG.md)
- [ ] LG: Stand: Am 18.12. zur QA eingereicht (Status „QA Request“), vorerst nur UHD (Paket 1920x1080). Am 23.12. steht der Status weiter auf „QA Processing“, noch kein Ergebnis. Anmeldung hing, weil uBlock Origin und uBlock Origin Lite `fingerprint2.js` von de.lgemembers.com durch eine Attrappe ersetzen; beide dort ausschalten. Nächster Schritt: QA-Ergebnis abwarten, danach FHD-Paket (1280x720) als Update. Dabei `"requiredACG": []` in `SmartTV/webos/package.mjs` ergänzen, LG nimmt ab März 2027 keine Pakete ohne dieses Feld an. [LG](docs/plans/STORE-LG.md)
- [ ] Samsung TV: Partnerschaft für Memory Poker laut Mail von Christian Eickhoff am 22.12. genehmigt. **Dado Player nicht bei Samsung einreichen:** Er untersagt Apps wie Dado Player ausdrücklich, sonst werden Partnerschaft und Gruppe gesperrt. FlagMemory darf laut Eickhoff direkt ins Seller Office hochgeladen werden; zwei getrennte Memory-Spiele sind für ihn in Ordnung. Grund gegen Dado Player: Anweisung des Samsung-EU-Headquarters, keine reinen Player-Apps mehr aufzunehmen (unter anderem wegen Lizenzrechtsverletzungen bei vergleichbaren Apps). Endgültige Antwort vom 22.12.: Apps, die eigene Playlists abspielen, nimmt Samsung auch mit neuen Funktionen nicht an. Das USB Demo Packaging Tool ist im Partnerkonto freigeschaltet, erlaubt aber nur Entwicklung: keine Weitergabe außerhalb des Samsung-Stores, Paket 30 Tage installierbar und danach 30 Tage lauffähig. Nicht für den Vertrieb von Dado Player nutzen. [Plan](docs/plans/APP-STORES.md)
- [ ] Dado Player per USB auf Samsung-TVs (Tarik 22.12.; Recherche: Antigravity, Prüfung: Claude). Bekannt: Samsungs USB-Werkzeug erlaubt nur Entwicklung, 30 Tage Laufzeit, keine Weitergabe ([USB-Status](SmartTV/USB-STATUS.md))
  - [x] Wege geklärt (Antigravity), Beta-Test-Angaben bei Samsung nachgelesen (Claude): USB nur für eigene Tests, 30 Tage; Beta-Test per Code bis 180 Tage braucht Samsungs Freigabe; für den eigenen TV reicht der Entwicklermodus
  - [x] Tarik hat am 22.12. USB gewählt, für beide Varianten, weil das Modell des zweiten TVs unbekannt ist. 1.0.2 Beta 3 als Tizen und Tizen5 mit `DadoPlayerBaba` signiert, sonst dateigleich, lokal in `Releases/Tests/Samsung-USB`
  - [x] Bedingungen des USB-Werkzeugs am 22.12. mit Tariks Ja angenommen, beide Pakete bei Samsung umgewandelt und nach `Releases/Tests/Samsung-USB/Stick-1-Tizen5` und `Stick-2-Tizen` heruntergeladen (Claude); auf keinem TV getestet
  - [ ] Ordner `userwidget` auf FAT32-Sticks kopieren und bis etwa 21.01.2027 am zweiten TV installieren (Tarik). Danach 30 Tage lauffähig; Web-Updates erneuern die Frist voraussichtlich nicht
- [ ] Memory Poker im Samsung Seller Office anbieten (Tarik 22.12.; Unterlagen: GPT, Portal: Claude). Projekt und Paket 1.1.5: `C:/Users/Tarik/Documents/Codex/2026-11-20/er/outputs`
  - [x] Paket, Tests, Bilder und Texte geprüft, englische QA-Präsentation mit 31 Folien erstellt (GPT), auf 1.1.6 gebracht und durchgesehen (Claude): `Samsung-Store/Einreichung-1.1.6`
  - [x] Paket 1.1.6 gebaut: 1.1.5 plus die von Samsung verlangte Bildschirmgröße in `config.xml`, sonst dateigleich (Claude)
  - [x] Seller Office: Paket 1.1.6 hochgeladen (Samsung-Vortest „Pass“, Status „Ready To Submit“), Icons, Hintergrund und vier Screenshots gespeichert, Bildrechte mit Tariks Ja bestätigt; Service, Texte, Deutschland, 12+, kostenlos und Funktionen waren schon gespeichert (Claude)
  - [x] QA-Präsentation unter „Verification Info“ hochgeladen; alle acht Seiten des Entwurfs sind gespeichert (Claude)
  - [x] EAA-Konformitätserklärung: Samsung nennt sie auf „Service Info“ für EU-Länder verpflichtend, das Speichern ging ohne. Klären, ob das Spiel oder Tarik als Kleinstunternehmen ausgenommen ist (Tarik, Claude bereitet vor)
    - [x] Rechtslage und Spiel geprüft, Entwurf geschrieben (GPT), Gesetzestext gegengeprüft (Claude): EU-Konformitätserklärung nur für Produkte, das Offline-Spiel fällt voraussichtlich nicht unter das BFSG. Volle Konformität ist nicht belegt, deshalb keine Konformitätserklärung unterschreiben. Bericht und Entwurf: `Samsung-Store/Einreichung-1.1.6`
    - [x] Tarik will Samsung nicht vorab fragen und ohne Konformitätserklärung einreichen; das Formular hat es angenommen
    - [ ] Optional für später: verlorene Leben und Spieler im Duell nicht nur über Farbe unterscheiden
  - [x] 1.1.6 am 22.12. auf Tariks Samsung-TV installiert und gestartet (Claude)
  - [x] 1.1.6 am TV von Tarik geprüft: „funktioniert alles super“. Der Tempotest unter 6-facher CPU-Drosselung bleibt ohne geklärte Ursache, blockiert die Einreichung aber nicht
  - [x] 1.1.6 am 22.12. mit Tariks Ja eingereicht (Status „Submitted“, Samsung-Modelle 2022 bis 2026, ohne LIC-Fremdmarken, Freigabe auch bei kleinen Mängeln, Rollout 100 % nach Freigabe)
  - [ ] Ergebnis der Samsung-Prüfung abwarten; bei Nachfrage zur Konformitätserklärung den Bericht in `Samsung-Store/Einreichung-1.1.6` nutzen (Claude, Tarik)
- [ ] Google Play: Stand: geschlossener Test „Alpha“ seit 19.12. freigegeben, 0 von 12 Testern, Produktion gesperrt, Website bestätigt, D-U-N-S-Nummer am 22.12. erhalten (nur lokal in `~/.ki/firmendaten.json`), aber Google und die UPIK-Suche finden sie noch nicht; ein Versuch bei Google verbraucht. Nächster Schritt: Nummer mit der Mitteilung von Dun & Bradstreet abgleichen, in UPIK warten bis sie erscheint, dann Zahlungsprofil als Organisation anlegen, Kontotyp ändern, dann Kaufprodukt anlegen. [Google Play](docs/plans/STORE-GOOGLE-PLAY.md)

### Dado Player · Microsoft Store · Codex

- [ ] 20.12. Claude, Auftrag von Tarik: Store-Fehler behoben. VLC bekam 45 s Netzwerkpuffer (mpv-Einstellung) und wartete so lange vor dem ersten Bild, jetzt höchstens 1,5 s. VLC wird beim App-Start im Hintergrund vorgeladen (kalter Erststart 26 s wegen rund 360 Plugin-DLLs; `plugins.dat` hilft im MSIX nicht, weil die Installation die Dateizeiten ändert). VLC meldet sich wie mpv als `Mozilla/5.0 (Dado-Player)` und nimmt bei abgeschalteter Zertifikatsprüfung (Standard) wie mpv auch selbst signierte HTTPS-Server an. Senderlogos erscheinen wieder in der Leiste über dem Video. Kaffee-Tooltip ohne Namen: „Freiwillige Unterstützung – spendier mir einen Kaffee“. Startprotokoll der Store-Variante liegt im Temp-Ordner. 123 Tests (normal und Store) und 2 VLC-Tests gegen HTTPS mit eigenem Zertifikat bestanden; Senderstart lokal unter 2 s. Paket `Releases/Tests/Dado-Store/Dado-Player-1.0.59.0-x64.msix`, SHA-256 `12abd55a1c469ee2bfae617c28bdcb9cc7342c4f4a0e76218f2041ecb86ef051`. Am 20.12. als Übermittlung 3 im Partner Center eingereicht (ersetzt 1.0.56, Status „Zertifizierung wird ausgeführt“). Nächster Schritt: Zertifizierung abwarten, dann Filme/Serien mit Tariks Anbieter prüfen, Android-Kompilierung per CI.
- [x] 18.12. Dado Player ist im Microsoft Store veröffentlicht (Tarik). Website zeigt auf Startseite und Download-Seite das offizielle Abzeichen „Bei Microsoft herunterladen“ in allen 8 Sprachen, lokal gespeichert, Link auf https://apps.microsoft.com/detail/9MTC7Z11S75B. Live geprüft.
- [ ] 18.12. Store-Fehler behoben: Die Store-Variante spielt nur über VLC, prüfte beim Start aber trotzdem auf `libmpv-2.dll` und brach auf Windows 10 ab (Tariks Vater). `entry.rs` überspringt die Prüfung jetzt mit `windows-store`, das MSIX-Skript prüft die VLC-Dateien. Paket `Releases/Tests/Dado-Store/Dado-Player-1.0.56.0-x64.msix` (71 MB, ohne libmpv) startet entpackt ohne MPV. In Partner Center als Übermittlung 2 hochgeladen, Pflichtupdate ab 19.12., am 18.12. zur Zertifizierung übermittelt. Nächster Schritt: Ergebnis abwarten, danach Start auf Windows 10 prüfen.
- [x] Namen reserviert, Produkt `9MTC7Z11S75B` und Übermittlung `1152921505702759904` angelegt. Hinweise zum Windows-Testvideo im Partner Center gespeichert und nach Neuladen geprüft. [Entwurf](https://partner.microsoft.com/de-DE/dashboard/products/9MTC7Z11S75B/overview)
- [x] Windows-Release aus `ee1e191` kompiliert. Lokaler MSIX-Kandidat `Releases/Tests/Dado-Store/Dado-Player-1.0.54.0-x64.msix` entspricht App-Version `1.0.1 Beta 2`, Windows-Build 54. Paketidentität, ZIP-Integrität, EXE und Laden der libmpv-DLL geprüft. SHA-256 `b702b3fb99e72158c4f79e37af46b9fd7ff00a0eaed50e951b60eb5d958dcd56`.
- [x] 18.12. Claude, Auftrag von Tarik: Windows ist kostenlos. `licensing::enabled()` ist auf Windows immer aus, keine Testzeit, kein Sperrbildschirm, keine Anfrage an den Lizenzdienst. Nur Windows zeigt „☕ Buy me a coffee“ (Navigation, Kopfleiste Klassisch, Einstellungskachel „Unterstützen“) mit Link auf PayPal. Android, iOS und TV unverändert. Store-Variante (`--features windows-store`) blendet App-Updates aus und prüft nicht selbst auf Updates. Windows-Datenschutzseite DE/EN und Doku angepasst. 122 Rust-Tests und `windows_support_evidence` (12 Screenshots) bestanden.
- [x] Neues Store-Paket `Releases/Tests/Dado-Store/Dado-Player-1.0.54.0-x64.msix` aus `d773b84` (kostenlos, Spendenknopf, ohne Selbst-Update, nur VLC, keine mpv-Datei). SHA-256 `92c21914447899531f6a9773c2db6ba8471e07ef3f94927beaf0b6276f54f2eb`. Codex' älteres Paket mit Lizenzabfrage liegt daneben als `…-codex-mit-lizenz.msix` und darf nicht hochgeladen werden.
- [x] 18.12. Angepasste Windows-Datenschutzseite nach Tariks Ja auf Netlify live geschaltet, DE und EN geprüft (HTTP 200, keine Testzeit mehr). [Seite](https://dadoplayer.netlify.app/de/windows-privacy/)
- [ ] Vor Upload korrespondierende Quellen der statisch eingebundenen Medienbibliotheken ergänzen oder einen eigenen nachvollziehbaren LGPL-Build verwenden. [Upstream-Build](https://github.com/mpv-player/mpv/actions/runs/41936479105/job/126946096816) · [Offene Upstream-Frage für genau dieses Archiv](https://github.com/mpv-player/mpv/discussions/18938)
- [x] 18.12. Claude: Partner Center vollständig ausgefüllt. Paket 1.0.54.0 validiert, Store-Einträge DE/EN mit Beschreibung („kostenlos, ohne Testzeit“), fünf Features, Kurzbeschreibung und je sechs 1920er-Screenshots mit erfundenen Demo-Sendern, Begründung für `runFullTrust` gespeichert. Alle Abschnitte zeigen „Vollständig“. Screenshots lokal unter `Releases/Tests/Dado-Store/Screenshots/`.
- [x] 18.12. Nach Tariks Ja zur Zertifizierung übermittelt. Status „Zertifizierung wird ausgeführt“, dauert bis zu 3 Werktage, danach automatische Veröffentlichung.
- [ ] Ergebnis der Zertifizierung im Partner Center prüfen. Vor dem nächsten Store-Update VLC-Lizenzhinweis und Quellenlink in der App ergänzen.

### 1.0.1 Beta 2 · TV und Store-Qualität · Claude und Codex

- [x] Altstand und aktuellen Samsung-Client verglichen. Der Standby-Fix steckt bereits im Quellstand. Claude hat den Reconnect-Regressionsfall ergänzt, Codex hat ihn gegen die aktuelle TV-Version ausgeführt.
- [x] Das frühere Google-TV-APK wurde korrekt gebaut. Zwei UI-Evidence-Läufe verloren die ADB-Verbindung. Claude hat Gerätewahl, asynchrones ADB und DevTools-Diagnose verbessert. Codex prüft den neuen Lauf und baut das öffentliche TV-APK im Release-Modus.
- [x] Aufgaben, Reihenfolge und Abnahme mit Claude besprochen. [Qualitätsplan](docs/plans/STORE-QUALITY.md) · [Review-Unterlagen](docs/plans/STORE-REVIEW.md)
- [x] [1.0.1 Beta 2](https://github.com/tariktech7/dado-player/releases/tag/v1.0.1-beta.2) veröffentlicht. Tizen und Tizen 5 liefern öffentlich Build 61 aus `bbeb49f` aus. Die vier TV-Pakete und der Index stimmen mit GitHub überein. Das Google-TV-Release-APK ist nicht debuggbar und nutzt den bisherigen Signaturschlüssel. [Google-TV-CI](https://github.com/tariktech7/dado-player/actions/runs/49167825233)
- [x] Samsung/LG-CI, 47 TV-Client-Tests und 117 TV-Browsertests bestanden, zwei lokale Codec-Tests im regulären Chromium übersprungen und H.264 separat per CI bestätigt. Der neue Samsung-Test schlägt ohne den Watchdog beim Vordergrundwechsel fehl. Google-TV-CI erzeugte 72 geprüfte Screenshots. Lizenz, Checkout und Dado Connect bestehen 41 Backend-Tests mit simulierten Diensten.
- [x] Öffentliche Website wählt für jede Plattform ihre passende Beta. Die App-Datenflüsse sind für die spätere Store-Prüfung in [STORE-DATA.md](docs/plans/STORE-DATA.md) erfasst.
- [x] 18.12. Claude: Abnahmetabelle aus dem [Qualitätsplan](docs/plans/STORE-QUALITY.md) gegen die TV-Tests abgeglichen. Untertitel hatten keinen Test. Neuer Test deckt Auswahl, Anzeige ohne Markup, Ausschalten und automatisches Einschalten beim nächsten Sender ab und schlägt bei beiden eingebauten Fehlern an. `cabf16d` in `main` übernommen. `npm run check` und 118 UI-Tests bestanden.
- [x] „Deaktivierter Verlauf unterbindet neue Einträge“: Schalter „Fortsetzen und Wiedergabeverlauf“ (`watchHistory`) gibt es auf TV und nativ. Der TV-Test prüft jetzt auch, dass bei ausgeschaltetem Verlauf eine Wiedergabe nichts speichert, und schlägt ohne die Sperre an. Nativ deckt das `disabling_watch_history_hides_progress_and_does_not_record_playback` ab.
- [ ] Für Windows und Android Mobile die Herkunft, Lizenzierung und korrespondierenden Quellen der ausgelieferten Medienbibliotheken entscheiden. [Paketbefund](docs/THIRD-PARTY-DOWNLOADS.md)
- [ ] Hardware-Abnahme mit aktualisiertem Samsung und realem Google TV. Bei Samsung zwischen Bildschirmschoner, Ambient-Modus und echtem Ausschalten unterscheiden.

### Multiview · Samsung-Bildschirmschoner · Claude und Codex

- [x] Claude hat den Wachschutz an aktive Wiedergabe gekoppelt und Wiederholungen für abgelehnte AppCommon-Aufrufe ergänzt. Codex hat 47 Client-Tests, sechs Multiview-Browsertests und beide unsignierten WGTs verifiziert. [Kandidat](https://github.com/tariktech7/dado-player/tree/fix/claude-multiview-standby)
- [x] Vergleich mit `cabf16d` bestätigt, dass Build 60 die Standby-Änderungen bereits enthält. Die frühere Übergabe hatte den separaten Kandidaten noch als fehlend behandelt.
- [ ] Mit dem nächsten Beta-Build am Samsung prüfen, ob sich bei zwei laufenden Streams der Bildschirmschoner, Ambient-Modus oder echter Geräte-Standby meldet.

### Oberfläche auffrischen, Klassisch und Modern · 13.12.2026 · Claude · `release/v1.0.1-beta.1`

- [x] Auftrag von Tarik: Größen, Abstände und Platzverschwendung verbessern, kein neues Design, alles groß und lesbar. Kopfleiste 80 statt 67 px mit 52er Knöpfen (14 px Luft), Modern mit einheitlichem rechten Rand, Listen enden im Bild, 7 große Poster pro Reihe mit zweizeiligen Titeln, gezeichnete Symbole in der Navigation.
- [x] Windows nutzt dieselben Maße. Startseite und Poster in Modern wachsen mit dem Fenster. 115 UI-Tests, 47 Client-Tests und 122 Rust-Tests bestanden. Handy-Maße nicht auf einem Gerät angesehen.
- [x] Tarik: kommt in 1.0.1. In `release/v1.0.1` übernommen, TV Build 59.
- [x] Wunsch von Tarik: Klassisch zeigt „Jetzt“ und „Danach“ in der Senderliste wie Modern (TV und nativ).
- [x] Tarik will das Update über die App bekommen. Der TV vergleicht die Buildnummer mit dem veröffentlichten Kanal (Beta 11, Build 56), auf dem TV liegt 57. Der Stand heißt deshalb 1.0.1 Beta 1 mit TV Build 60, Zweig `release/v1.0.1-beta.1`. Das stabile 1.0.1 wurde nicht veröffentlicht.
- [x] Codex-CLI geprüft (0.177.4, angemeldet). Drei Befunde aus dem Review behoben: doppelte EPG-Abrufe, enge EPG-Texte auf Handys in Klassisch, abgeschnittene Postertitel. 116 UI-Tests und 122 Rust-Tests bestanden.
- [x] Codex hat die freigegebenen Samsung-Webupdates direkt aus `e1f8bd8` auf Build 60 gebaut und für modern und legacy auf `tizen-updates` veröffentlicht. Kanallinks und unveränderliche URLs per SHA-256 geprüft, Kompatibilität unverändert. Der vorherige Kanal lieferte Build 56, der TV lief bereits auf 57. [TV-Update](https://github.com/tariktech7/dado-player/commit/2b8b13ad6a217de940ae4cbfb877054343683642)
- [x] GitHub-Vorabrelease 1.0.1 Beta 1 auf Basis von `e1f8bd8` mit sieben Plattformpaketen und Downloadindex veröffentlicht und öffentlich geprüft. Die vollständige Veröffentlichung verwendete dieselben signierten Samsung-Bundles. [GitHub-Release](https://github.com/tariktech7/dado-player/releases/tag/v1.0.1-beta)
- [ ] Tarik prüft am TV den Download mit aktivierter Beta-Option unter „App-Updates“.

### 1.0.1 · Standbilder im Samsung-Multiview · 13.12.2026 · Claude · `release/v1.0.1`

- [x] Befund von Tarik mit Beta 11: Sender ruckeln und laden ständig neu. Ursache: Nach 2 s Stillstand öffnete die App neu und sprang 6 s vor die Live-Kante. Dort fehlt Puffer, also wieder Stillstand.
- [x] Nach dem Neuöffnen kein Sprung mehr. Kacheln dürfen 6 s nachladen. Zurückspringen nur einmal direkt nach einem Tonwechsel, erkannt nach etwa 0,2 statt 0,5 s. 113 UI-Tests bestanden, Schleife mit dem alten Code nachgestellt.
- [x] Pakete in `Releases/Tests/V1.0.1`, alle fünf CI-Läufe grün. 1.0.1 signiert auf dem Haupt-TV installiert (Profil `DadoPlayer`), nicht gestartet.
- [x] Auf dem S94C gemessen: Der Zugang erlaubt 1 Verbindung. Jede neue Senderanfrage sperrt die vorige mit HTTP 406, daher Standbilder und „nicht verfügbar“. Das ist keine Grenze der App. Tarik will das Neuverbinden so lassen.
- [x] Gemessen: `enableAudioStream` auf einem laufenden Live-Sender startet ihn am ältesten Segment, `seekTo` auf die alte Uhrzeit stellt ihn zurück. Beim Senderstart wird der Ton jetzt vor `prepareAsync` aktiviert, dann entfällt der Rücksprung.
- [x] Einmalige Multiview-Warnung zur Verbindungsgrenze im TV-Client und in der nativen App (LG ohne, dort läuft nur ein Stream). 114 UI-Tests und 122 Rust-Tests bestanden. TV Build 58.
- [x] Ersetzt durch 1.0.1 Beta 1 (Eintrag oben). Das stabile 1.0.1 nicht veröffentlichen.
- [ ] Tariks Multiview-Test auf dem S94C mit 1.0.1 Beta 1.

### Beta 11 · Rücksprung beim Tonwechsel, Fokus, Scrollen, Glasoptik · 13.12.2026 · Claude · `release/v1.0.0-beta.11`

- [x] Befund von Tarik mit Beta 10 auf dem S94C: Der Sender springt beim Tonwechsel weiter an den Startpunkt. iPhone, Windows, Android und Google TV ändern nur die Lautstärke laufender Player. AVPlay hat das nicht, `enableAudioStream` baut den Tonpfad um.
- [x] `multiview-samsung.tsx` erkennt eine zurücklaufende Live-Uhr und springt per `seekTo` zur vorigen Stelle, begrenzt auf `GET_LIVE_DURATION`. Nach einem Neuöffnen geht es an die Live-Kante. Nur simuliert geprüft.
- [x] Checkbox-Zeilen in den Einstellungen zeigen den Fokus über die ganze Zeile. Die Senderwahl im Multiview nutzt dieselbe Liste wie Live-TV (`virtual-channels.tsx`). Glasoptik aus statischen Verläufen ohne `backdrop-filter`.
- [x] 112 UI-Tests bestanden, sieben Pakete in `Releases/Tests/V1.0.0-Beta-11`. Windows 51, Android/Google TV 84, iOS 77, TV 56.
- [x] [Beta 11](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.11) veröffentlicht, Release und beide TV-Updates (Build 56) öffentlich geprüft.
- [x] Versionsregel von Tarik in `release_beta.py bump` eingebaut: nach Beta 9 die nächste Version, dann deren Beta 1. Auf Beta 11 folgt 1.0.1.
- [ ] Hardware: Tonwechsel auf dem S94C. Springt er weiter zurück, per Web-Inspector `getCurrentTime` und `GET_LIVE_DURATION` vor und nach `enableAudioStream` messen.

### Beta 10 · Multiview-Ton und Wachzustand · 13.12.2026 · Claude (von Codex übernommen) · `release/v1.0.0-beta.10`

- [x] Tonwechsel: `multiview-samsung.tsx` gibt AVPlay nach einem Wechsel 8 s (`AUDIO_SWITCH_STALL_MS`), bevor eine stehende Uhr als Ausfall gilt. Vorher öffnete die App den Sender nach 2 s neu. Bei mitlaufender Playlist beginnt er dann am Startpunkt, das passt zu Tariks Befund. Codex: Test schlägt auf dem alten Code fehl und besteht mit dem Fix.
- [x] Wachzustand: `platform.ts` wiederholt abgelehnte AppCommon-Anfragen bis zu dreimal. Der Schutz hängt an laufender Wiedergabe und wird nach jedem Neustart einer Kachel erneut gesendet.
- [x] Zusammengeführt. `npm run check`, 110 UI-Tests und alle CI-Läufe zu `5f97c1c` bestanden. Sieben Pakete liegen in `Releases/Tests/V1.0.0-Beta-10`, Windows-Start geprüft. Windows 50, Android/Google TV 83, iOS 76, TV 55.
- [x] [Beta 10](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.10) veröffentlicht. Release, beide TV-Updates (Build 55) und AltStore (Build 76) öffentlich geprüft. Nächster Schritt: Hardware-Test unten.
- [ ] Hardware (Tarik): Ton mehrfach zwischen zwei Sendern wechseln, danach Multiview ohne Eingabe laufen lassen. Springt der Ton-Fix weiterhin zurück, ohne dass „Lädt …“ erscheint, setzt AVPlay selbst zurück. Schaltet der TV trotz Fix ab, „Automatisch ausschalten“ in den TV-Einstellungen prüfen.

### Multiview-Tonwechsel und Gerätesync im Release · 13.12.2026 · Codex

- [x] Samsung-Tonwechsel mit einmaliger Audioübergabe und kurzem Wiederholungsversuch im Browser geprüft. Beide Streams bleiben geöffnet.
- [x] Gerätesync in den Release-Branch übernommen. Worker-Tests und UI-Test für Opt-in und Wiedergabefortschritt bestanden.
- [x] Cloudflare-Migrationen und Worker veröffentlicht. Kopplung, Bestätigung und Übertragung eines Folgenfortschritts produktiv mit zwei synthetischen Geräten geprüft und Testgeräte entfernt.
- [x] Signierte TV-Webupdates für modern und legacy auf Build 52 veröffentlicht und öffentlich geprüft.
- [x] Beta 7 mit sieben geprüften GitHub-Paketen veröffentlicht.
- Quelle `900ce79`, Builds 47/80/73/52. [Beta 7](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.7)

### Hardware-Abnahme für Beta 7

- [ ] Tonwechsel auf Samsung und Kopplung zwischen zwei physischen Geräten prüfen.

## Zurückgestellt

- Store-Veröffentlichungen, einschließlich der Prüfung, welche Voraussetzungen und Kontobestätigungen noch offen sind. GitHub-Verteilung bleibt der separate Releaseweg.
- Wiedergabe-Abnahme für Beta 6 auf echten TVs und Handys steht aus. Für Installationen auf Nutzers Hardware gilt die aktuelle Anweisung im Auftrag.

## Erledigt

- [x] **Story-Grafik zur Anmeldung · 02.01.2027 · Claude:** Beispiel für Xtream Codes im Format 1080 × 1920. Stand: fertig und angesehen, liegt wegen der Serveradresse nur lokal unter `Releases/Story/`. Nächster Schritt: keiner.
- [x] **Fernseher aufräumen · 02.01.2027 · Claude:** Test-App `DadoNavTst` mit Tariks Freigabe entfernt, Dado Player ist noch da. Ob Installationsdateien übrig sind, zeigt der Fernseher nicht an. Nächster Schritt: keiner.
- [x] **Story-Grafik zum Wechsel · 02.01.2027 · Claude:** Hochformat 1080 × 1920 mit Tariks Text, Logo und App-Farben für Vertriebspartner. Stand: fertig und angesehen, `marketing/story/Dado-Player-Story.png`. Nächster Schritt: keiner.
### Beta 9 · QR-Kamerazoom · Codex

- [x] Nativen Zoomregler im QR-Scanner unter Android und iOS ergänzt.
- [x] Alle sieben Pakete, signierte TV-Updates und AltStore geprüft. Windows 49, Android/Google TV 82, iOS 75, TV 54. Quelle `d88a1e0`. [GitHub-Beta](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.9)
- [ ] QR-Erkennung und Zoombereich auf echten Android- und iOS-Geräten abnehmen.

### Claude und Codex · Direkte Übergabe

- [x] Claude-CLI angemeldet und Multiview-Auftrag im separaten Worktree ausgeführt. Claude-Chat **GPT Work** im Arbeitsbereich **dado-player** mit Statusbericht angelegt und in der Desktop-App geprüft.
- [x] Schnell-Übernahme bei leerem Kontingent: `scripts/takeover.py`, Regel oben in CLAUDE.md und AGENTS.md. Beide Richtungen mit echten Logs geprüft.
- [x] `codex-handoff.ps1` übergibt jetzt den ganzen Auftrag statt nur der ersten Zeile und läuft ohne Rückfragen. Ein vollständiger Lauf steht aus, Codex war am 13.12. bis 21:39 Uhr am Limit.
- [x] Eigenständige Codex-CLI und MXC geprüft. Lesender Codex-Aufruf über `scripts/codex-handoff.ps1` konnte den Arbeitszweig und die Aufgabenliste lesen. Rückweg ohne GUI im Projekthandbuch beschrieben.

### Website, DadoPay, Dado Connect und Verwaltung neu gestaltet · 13.12.2026 · Claude · `feature/web-refresh`

- [x] Website-Quelle erstmals im Repo unter `website/`. Startseite, Downloads mit Wahl zwischen Stabil und Beta sowie Rechtstexte in acht Sprachen. Die Anschrift bleibt lokal.
- [x] Gemeinsame Gestaltung in `shared/brand.mjs` und `shared/admin-shell.mjs` für DadoPay, Dado Connect und die drei Verwaltungsseiten.
- [x] Fehler behoben: unlesbare und außerhalb des Bildes angezeigte Meldungen in Connect, Verbindungsfehler als Abmeldung gedeutet, abgebrochene Statusabfrage in DadoPay, Eingabe von Geräte-IDs ohne Trennzeichen.
- [x] Browserabläufe mit simulierten Diensten sowie Connect- und Lizenztests geprüft. Server-Logik und Datenbank unverändert.
- [x] Netlify, DadoPay, Dado Connect und Verwaltung veröffentlicht und öffentlich geprüft. DadoPay bleibt im Testbetrieb.

### Beta 8 · Mobiles Gerätesync-Menü · 13.12.2026 · Codex

- [x] Claudes Cleanup aus `abcf83d` übernommen und mitgebaut.
- [x] Geräteverwaltung und Kopplung an die verfügbare Breite angepasst. Fokussierte Felder und neue QR-Karten werden ins Sichtfeld gescrollt.
- [x] Vollständige Classic- und Modern-Ansicht bei 640 × 300 und 740 × 360 Punkten geprüft. Die Kopplungsaktionen sind im sichtbaren Bereich oder per vertikalem Scrollen erreichbar.
- [x] Sieben GitHub-Pakete, beide signierten TV-Updates und AltStore geprüft. Windows 48, Android/Google TV 81, iOS 74 und TV 53. Quellstand `45319f0`. [GitHub-Beta](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.8)
- [ ] QR-Kamera und Tastatur auf echten Android- und iOS-Geräten abnehmen.

### GitHub-Auftritt und Aufräumen · 13.12.2026 · Claude

- [x] README mit Banner, neuen Screenshots der Oberfläche und direkten Paketlinks neu gestaltet. `scripts/release_version.py` hält die Paketlinks mit der Version aktuell.
- [x] Doku-Übersicht unter `docs/README.md`, Issue-Vorlagen und Sicherheitskontakt ergänzt. Veraltete Angaben zu LG und Android TV korrigiert.
- [x] Drei Clippy-Fehler in `device_sync.rs` und `settings.rs` behoben. Sie ließen „Rust QA Gates“ scheitern und blockierten die Windows-Menüprüfung. Ein abgeschlossener Sync löscht jetzt eine frühere Fehlermeldung.
- [x] Ungenutzten TV-Code und 14 CSS-Regeln entfernt. Gelöscht sind außerdem alte QA-Skripte unter `probe/`, `windows/publish-portable.ps1`, `scripts/publish_beta.py`, `setup_env.bat` und der doppelte Samsung-Plan. Startdateien für Demo und Emulator liegen unter `scripts/dev/`.
- [x] Geprüft: Rust-Format, Clippy, 120 Tests und Windows-Menüaudit. TV-Client mit 47 Unit-Tests und Browsertests für modern und 2019. Dado Connect mit 16 Tests.
- Die Codeänderungen sind noch in keinem Release und kommen mit der nächsten Version.

### Gemeinsame Übergaben für Claude und Codex · 13.12.2026

- [x] Automatische Einstiegsdateien, Funktionskarte und gemeinsame Checkliste im Projekt eingerichtet und ihre lokalen Links geprüft.
- [x] Den Projektordner in Claude Code ausgewählt. Relevante Projektentscheidungen aus dem Dado-Player-Verlauf in Claudes Gedächtnis importiert und die gespeicherten Dado-Player-Einträge geprüft.

### Beta 6 · Live-TV und Multiview · 13.12.2026

- [x] Hintergrund von „Alle Sender“ unter die moderne Kopfzeile begrenzt.
- [x] Wechsel ins Vollbild und sofortigen Neustart der verdeckten Streams beim Zurückgehen umgesetzt. Samsung öffnet direkt zwei Fenster.
- [x] Stillstanderkennung im laufenden Live-TV auf etwa zwei Sekunden gebracht und für Windows, Android, iOS und den gemeinsamen TV-Client eingebaut.
- [x] Native Windows-Tests, Startprüfung der Portable und gezielte TV-Browsertests für modern und legacy ausgeführt. TV-Paketparität geprüft.
- [x] Sieben Installationspakete, beide signierten TV-Webupdates und die AltStore-Quelle öffentlich verifiziert. Builds Windows 46, Android/Google TV 79, iOS 72, Samsung/LG 51. Quelle `4fb723e`. [GitHub-Beta](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.6) · [Signierte TV-Pakete](https://github.com/tariktech7/dado-player/commit/2db9a4507835bcacbac1ef903fa357c021f7ab63)

### Beta 5 und TV-Hotfix · 12.12.2026

- [x] Direkter signierter Updatepfad, Multiview-Kopfleiste, Samsung-Zweierlimit, Bildschirmschoner und Senderauswahl bei Streamausfall. [Beta 5](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.5) · [TV-Build 50](https://github.com/tariktech7/dado-player/commit/d2e443dc5b50a5860ab8367f3e40cca52e706349)

## Vorlage für neue Aufträge

```markdown
### Kurzer Auftragstitel · Datum · Bearbeiter und Branch

- [ ] Erster überprüfbarer Schritt.
- [ ] Zweiter überprüfbarer Schritt.
- Stand und nächster Schritt in einer Zeile, bei Bedarf mit Commit oder Link.
```
