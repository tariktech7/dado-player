# Gemeinsamer Produktstand

`release.json` ist die Versionsquelle für Windows, Android, iOS, Samsung, Google TV und LG webOS.
Die TV-APK übernimmt die Android-Buildnummer. Größere Beta-Stände erhalten
eine eigene GitHub-Veröffentlichung wie `v0.8.0-beta.2`. Nach Änderungen
`python scripts/release_version.py` ausführen; alle Build-Einstiege prüfen auf Abweichungen.

Kleine Korrektur-Releases verwenden optional `revision` von 1 bis 9 in `release.json`.
Damit entsteht ein stabiler GitHub-Tag wie `v0.8.5.1`. Die vier Plattform-Buildnummern
steigen auch bei diesen Releases. Cargo, iOS-Manifest und Widget behalten die Basisversion.
0.8.5 ist die erste Version, deren Updater vierteilige GitHub-Tags erkennt.

## Verbindliche Abläufe

| Funktion | Gemeinsamer Vertrag |
| --- | --- |
| Anmeldung | Gespeichertes Profil beim Neustart wieder öffnen, explizites Abmelden beachten. |
| Oberfläche | Klassisch ist der Standard. Es bietet eine eigene Übersicht, kompakte Live-Zeilen mit Programmliste und größere Poster mit Suche und Sortierung. „Kino“ zeigt Filme und Serien mit Titelbühne, Top 10 und Posterreihen, Live-TV bleibt dort die schnelle Senderliste. Regeln für Reihen, Titelnamen und Suche in `cinema-data.ts` und `src/ui/kino/data.rs` gleich halten. Die gespeicherte Auswahl bleibt beim Neustart erhalten. |
| Daten je Anbieter | Favoriten, Verlauf, Positionen und Laufzeiten je Profil isolieren. Gleiche Sender-/Film-IDs anderer Anbieter dürfen nicht kollidieren. Alte native Dateien werden einmal dem bisherigen Standardprofil zugeordnet und als Sicherung erhalten. |
| Startseite | Fortsetzen mit Artwork, kompakte Senderlogos, unabhängiges aktuelles Favoritenprogramm. |
| Favoriten / Fortsetzen | Live-TV, Filme und Serien getrennt anzeigen. |
| Kataloge | Filme und Serien beginnen mit Favoriten. Die Titelauswahl öffnet eine eigene Detailseite. Zurück stellt Raster, Scrollposition und Fokus wieder her. Bei Live-TV stehen zuerst alle Sender, dann die Favoriten. Die Live-Vorschau bleibt sichtbar. |
| Seitenleiste (Windows und Samsung) | Öffnet sich beim Überfahren mit der Maus. Ohne Auswahl klappt sie 700 ms nach dem Verlassen ein. Ein Klick auf einen Menüpunkt lässt sie geöffnet. |
| Player-Overlay (Windows und Samsung) | Abgesetzte, abgerundete Playerleisten mit Bild hinter der Oberfläche, gemeinsamen Farben und vier Elementen in der Hauptleiste. Ton, Untertitel, Bildformat und Beenden stehen unter Optionen. Windows behält die native Vollbild- und Lautstärkesteuerung. |
| Live-Vorschau | 712 Einheiten bei 1920 × 1080, auf schmaleren oder kürzeren Flächen entsprechend begrenzt. 16:9-Fläche mit vollständigem Streambild. Programmdetails bleiben separat scrollbar. |
| Favoritenstatus | Gefüllter Stern für gemerkte Inhalte, leerer Stern für andere. In Live-Zeilen, Film- und Serienpostern und im Player anzeigen. Titeldetails verwenden ein Herz. |
| Liste aktualisieren | Sender, Filme und Serien des aktiven Profils neu laden. Bei einem Teilfehler bleiben die bisherigen Einträge des betroffenen Bereichs verfügbar. |
| Serien | Poster im Hintergrund, horizontale Reihen für Staffeln und Episodenvorschauen. Abspielen folgt dem Wiedergabefortschritt. Zufällige Folge speichert keinen Fortschritt oder Verlauf. |
| Fortsetzen | Startseite und Fortsetzen zeigen die zuletzt angesehene Folge pro Serie. Beim Starten bei höchstens 60 Sekunden Rest zur nächsten Folge wechseln. Fertige Filme beginnen erneut. Fehlende Episodendaten werden asynchron geladen. |
| Farbtasten | Live-TV zeigt über der Vorschau Elternsperre, Kategorien, Favorit und Vollbild. Filme und Serien zeigen oben rechts Elternsperre, Suche, Favorit und Sortierung. Im Live-Player öffnen Grün/F2 die Senderliste und Blau/F4 ändert das Bildformat. |
| Player | Beide Layouts verwenden denselben Player. Live-TV zeigt Sender und Programm in einer unteren Leiste. OK führt zur Senderliste und zum laufenden Sender. Hoch/Runter schaltet den Sender und 0 ruft den vorherigen Sender auf. Filme und Folgen haben Play/Pause neben der Timeline und Direktzugriff auf Ton und vorhandene nächste Folgen. Bei Filmen und Folgen spult Links/Rechts in Zehn-Sekunden-Schritten. Hoch/Runter fokussiert zuerst Play/Pause. |
| Ton / Untertitel | Bevorzugte Sprachen mit gemeinsamen ISO-Aliasen, Untertitel automatisch ein/aus. Manuelle Auswahl bleibt während des Streams erhalten. Verfügbare Spuren kommen vom Stream/Player. |
| Verlauf | Maximal 150 Einträge. Automatischer Start des letzten Streams bei neuen Installationen aus; vorhandene bewusste Einstellung erhalten. |

Die Werte für Zeitgrenzen, Verlaufslimit und den Standard für automatischen Start kommen aus
`shared/product-policy.json`. Native Konstanten werden erzeugt, der Web-TV-Client importiert die Datei.

## Bewusste Plattformunterschiede

| Bereich | Windows / Android | iOS | Samsung |
| --- | --- | --- | --- |
| Player | libmpv | AVPlayerLayer mit Dado-Overlay; Apple-Steuerung optional | AVPlay |
| Eingabe | Maus/Tastatur bzw. Touch und Android-TV-Fernbedienung | Touch, native Inline-Tastatur | Fernbedienung, Tastatur erst nach Aktivierung |
| Layout | Android ausschließlich Querformat. Gleiches Raster wie Windows, auf Android TV mit Fernbedienungsfokus. | Ausschließlich Querformat, mit sicheren Rändern und nativer Tastatur. | Gleiches Raster mit Tizen-Fokuszonen und virtuellen Listen. |
| Lizenz | Windows: kostenlos, ohne Lizenzabfrage, mit freiwilligem „Buy me a coffee“. Android: 7 Tage Testzeit mit manueller Dauerfreigabe | Keine Kaufsperre bis IAP | 7 Tage Testzeit mit manueller Dauerfreigabe. Bereits freigeschaltete Geräte behalten ihre Bindung, wenn der Host seine Kennung vorübergehend nicht liefert. |
| Updates | Portable ersetzt eigene EXE; Android öffnet den Systeminstaller | IPA herunterladen und mit eigener Apple-ID installieren | Signierte kompatible Oberflächenupdates aus GitHub. Änderungen am Startloader oder an Berechtigungen erfordern eine neue WGT mit passender Gerätesignatur. |
| Puffer/Timeout | libmpv-Netzwerkoptionen | Automatisch AVPlayer für HLS / VLC für Dateien, begrenzter Fallback; Puffer und Lade-Watchdog | AVPlay-Optionen nach Geräteunterstützung |

Tizen, Tizen 5, Google TV und LG webOS teilen Layout, Ansichten und Fokuslogik. Google TV spielt über
Android Media3 oder HTML-Video ab, verwendet die gemeinsame siebentägige TV-Testphase mit manueller Freischaltung und wird als APK installiert.
LG verwendet HTML5-Video und den gemeinsamen Lizenzablauf. Die App wird für Developer Mode als IPK gebaut.
Ein User-Agent erweitert keine Codec-Unterstützung. Samsung-USB-Demo-Lizenzen sind unabhängig
von der Dado-Dauerlizenz und können selbst zeitlich oder auf Geräte beschränkt sein.

Der Dado-Player auf iOS und Android zeigt beim Ziehen der Timeline die Zielzeit.
Ein Doppeltipp beginnt eine Folge von Zehn-Sekunden-Schritten und die Wiedergabe
springt am Ende der Tippfolge. Gedrückthalten beschleunigt Filme und Folgen
bis zum Loslassen auf 1,5×. Bei Live-TV wechselt ein horizontaler Wisch den Sender.

System-Bild-in-Bild übernimmt laufende Videos aus dem Vollbild auf unterstützten
iOS-Geräten und ab Android 8. Das Fenster folgt den Systemeinstellungen.
Auf Android bleibt das Renderfenster bis `onStop` aktiv. VLC liefert auf iOS
dieselben Videobilder an die App und an das Systemfenster.

## Release-Abnahme

- Rust: Formatierung, Tests aller Targets, Clippy; Android zusätzlich echter NDK-/Gradle-Build.
- iOS: echter Apple-SDK-Gerätebuild und ABI-Prüfung. Eine unsigned IPA ist noch keine Gerätesignatur.
- Web-TV: Typecheck, Unit-Tests, Browser-Fernbedienungstests, Paket-/Signaturprüfung.
- Google TV: APK im Google-TV-Emulator prüfen. Android-Tasten für Richtung, OK und Zurück verwenden und ein Testangebot mit Live-TV, Filmen und Serien abspielen. Das Release prüft die gemeinsamen Webdateien gegen das Samsung-WGT.
- LG webOS: IPK gegen das moderne WGT verifizieren. LG-Erkennung, Zurücktaste, Lizenz und HTML5-Wiedergabe im Browser prüfen. Unterstützte Geräte und Streams auf einem LG-Fernseher separat abnehmen.
- Android-Emulator mit Testanbieter für Tabs, Details, Scrollen, Eingabe und Rotation; echte Hardware separat ausweisen.
- Echte iPhone-/TV-Wiedergabe, Overscan und Fernbedienung erst nach Gerätetest als bestätigt bezeichnen.
- Alte Pakete archivieren. Windows aktuell ausschließlich Releases/Dado-Player.exe.
- Die fertige Portable starten und die geänderten Ansichten mit derselben
  Demo-Bibliothek wie auf den anderen Plattformen prüfen. Die Prüfroutine
  vergleicht entpackte Windows-Dateien anhand ihrer SHA-256 mit dem Build.
- Eine WGT niemals als USB-installierbar ausgeben. Dafür müssen von Samsung erzeugte TMG- und Lizenzdateien vorliegen.

## Öffentliche Verteilung

- Download und Update-Kanal mit einem Konto ohne Entwicklerrechte prüfen. Für eine öffentliche Downloadquelle einen ersten Abruf und ein Update ohne persönliches GitHub-Token testen.
- Windows-Paket mit Herausgebersignatur prüfen und auf einem sauberen Windows-10-/11-Gerät starten. Unter Android die APK vom vorgesehenen öffentlichen Kanal über eine vorhandene Installation aktualisieren.
- iOS vor öffentlicher Freigabe auf einem iPhone mit Live-TV, Film und Serienfolge prüfen. Die aktuelle IPA verwendet die Installation über AltStore/Sideloadly.
- Das Samsung-Entwicklerpaket ist gerätegebunden. Für allgemein verfügbare Installationen wird ein von Samsung freigegebener Verteilweg benötigt.

## Eingabefelder und Einstellungs-Untermenüs

- Platzhalter und Eingabetext nutzen dieselbe optische Mitte, dieselbe
  Schriftgröße und denselben Innenabstand. Bezeichnungen für Profil- und
  Zugangsdaten stehen außerhalb der Felder. Passwortfelder behalten ihre
  Maskierung und den eigenen Platz für die Sichtbarkeitstaste.
- Die Kopfzeile hat eine Achse für Suche, Eingabefeld, Aktualisieren und Uhr.
  Untermenüs bilden eine mittige Gruppe mit eigener Überschrift und
  linksbündigen Optionen. Kurze Gruppen stehen mittig, lange bleiben scrollbar.
- Bedienelemente verwenden einen kleineren Radius als Inhaltskarten.
  Überschriften, Optionen, gespeicherte Auswahl und Fernbedienungsfokus
  erhalten jeweils eine erkennbare Darstellung. Die gemeinsamen Abmessungen
  liegen in `shared/shell-appearance.json`.

[Apple HIG · Layout](https://developer.apple.com/design/human-interface-guidelines/layout),
[Text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields),
[Typography](https://developer.apple.com/design/human-interface-guidelines/typography).

## Automatik und Experten (0.6.1)

Standard ist integrierte Wiedergabe mit Dado-Steuerung. Android benötigt keine
externe Player-App. iOS verwendet AVPlayer für HLS und den eingebetteten
VLC-Decoder für Dateicontainer; ein AVPlayer-Fehler kann einmal auf VLC wechseln.
Der optionale Apple-Player erzwingt AVPlayer und dessen Formatgrenzen.
Samsung verwendet im Automatikmodus AVPlay mit einmaliger HTML-Alternative bei
Fehlern. Diese Alternative erweitert nicht die Hardware-Codecs des Fernsehers.
Windows und Android bieten im Player-Untermenü MPV und eingebettetes VLC. Auf Samsung stehen AVPlay und HTML5 zur Wahl.
Filme/Folgen behalten die tatsächliche Anbieter-Dateiendung auf allen Plattformen.

Samsung: Einstellungen haben eigene Fokuszonen pro Bereich. Links/Rechts bewegt
sich durch die benachbarten Spalten, Hoch/Runter erreicht weitere Bereiche der
aktuellen Spalte. Zurück schließt zunächst offene Dialoge/Player-Stufen und führt
anschließend zur Hauptnavigation desselben Menüs. Dort öffnet Zurück die
Beenden-Abfrage. Die schmale Leiste ändert ihr Raster nur einmal pro Wechsel;
Animationen verwenden transform/opacity und respektieren reduzierte Bewegung.
Ein Browser-Test der Mechanik ersetzt keine Messung der Framerate auf dem TV.

## Wiedergabe und Bildtakt (0.6.3)

Samsung serialisiert asynchrone Spulvorgänge. Ein abgelehnter Spulpunkt ist eine
Hinweismeldung; ein fataler Fehler beendet den Decoder vollständig. Zurück aus
einem Film/einer Folge stoppt die Wiedergabe, Live-TV darf zur Vorschau wechseln.
Alte Callbacks dürfen nach Stop oder Quellenwechsel keine Wiedergabe reaktivieren.

iOS legt Video in ein eigenes nicht interaktives Hintergrundfenster unter dem
winit/Metal-Eingabefenster. Apple Player bleibt optional. Die neue Fensteranordnung
ist kompiliert, ihre Sichtprüfung auf einem iPhone übernimmt der Nutzer.
Native Bild-Uploads werden pro Frame begrenzt. iOS/Android melden dem Betriebssystem
den bevorzugten Displaytakt; iOS pausiert den Timing-Hinweis bei ruhender UI.
Diese Hinweise garantieren keine bestimmte reale Framerate oder Decoderfähigkeit.

## Scroll-Arbeit pro Frame (0.7.2)

Samsung navigiert Posterreihen anhand stabiler Rasterindizes; laufende Scrollbewegungen
werden mit einem einzigen requestAnimationFrame-Takt weitergeführt und neu ausgerichtet.
Keine globale Vermessung aller Kategorien pro Richtungstaste. Virtuelle Listen verwalten
ihre Spacer selbst (overflow-anchor: none); der erste montierte Eintrag ist nicht zwingend
der Listenanfang. Verminderte Bewegung bleibt sofort, direkte Benutzerbewegung unterbricht
die automatische Bewegung. Der Takt verwendet verstrichene Zeit statt einer festen Framezahl.

Der gemeinsame native Katalog verarbeitet nur sichtbare Kategorien plus Nachbarn. Bilder
werden begrenzt dekodiert, auf höchstens 640 Pixel Kantenlänge für Poster/Detail-Miniaturen
und 1280 für übrige Artwork-Flächen verkleinert und im Hintergrund in ColorImage umgewandelt.
Der UI-Thread erhält fertige Pixel; vier laufende Bildanforderungen und zusammen acht
Anforderungen/fertige Bilder begrenzen die Warteschlange. Der volle Cache darf neue Bilder
nicht blockieren, und fertige Bilder dürfen vor dem GPU-Upload nicht erneut geladen werden.
Die begrenzten Uploads pro Frame und vorhandene VSync-/Displaytakt-Anbindung bleiben erhalten.

## Dado Connect

Alle aktuellen Clients: genehmigte Senderkonten, MAC-/Geräteadresse ohne Kopplungscode, M3U-URL/Xtream und manueller Aktualisieren-Abruf. Dauerhaft speichern vor Bestätigung; stabile Nachrichten-IDs verhindern Duplikate. Kein automatisches Login oder Überschreiben bestehender Profile. Mobile zeigt private Geräteadresse statt Hardware-MAC. LG verwendet denselben Ablauf und registriert sich mit einer App-Geräteadresse. Siehe connect/README.md.

## Elternsperre ab 0.7.3

Windows, Android/Android TV, iOS und Samsung: vierstellige Eltern-PIN unter Einstellungen,
einzelne Sender/Filme/Serien pro Anbieterprofil sperren. Alle Folgen einer gesperrten
Serie geschützt; Wiedergabe, Vorschau, Favoriten und Fortsetzen prüfen zentral. PIN
für Änderungen und jeden neuen gesperrten Wiedergabestart. Lokale Speicherung, keine
Cloud-Abhängigkeit. Vertrag und Grenzen: [PARENTAL-CONTROLS.md](PARENTAL-CONTROLS.md).

## Gemeinsame Darstellung 0.7.4
Windows nutzt `src/ui/desktop.rs` als normale breite Oberfläche; Samsung bleibt Web-TV.
Beide lesen Spaltenmaße und Bewegung aus `shared/shell-appearance.json`.
Normale steel-blue Palette in `shared/normal-palette.json`; Dunkel ist weiches Mitternachtsblau,
Hell weiß mit blauen Akzenten. Kein Lavendel-Modus. Alte gespeicherte `Warm`/`warm`-Werte
bleiben lesbar und wählen nun Blau. Mobile Tabs und volle Detailseiten bleiben eigenständig.


## Einstellungen und Player ab 0.7.5

Die Reihenfolge der Bereiche stammt aus `shared/settings-sections.json`. Die Liste
der Ton- und Untertitelsprachen kommt aus `shared/playback-languages.json`; vorhandene
eigene Sprachcodes bleiben verfügbar. UI-Sprache und 12/24-Stunden-Anzeige werden
je Gerät gespeichert. Bestehende Einstellungen starten mit Deutsch und 24 Stunden.
EPG-Uhrzeiten verwenden lokale Gerätezeit, Laufzeiten bleiben Minuten und Sekunden.

Windows und Samsung teilen Maße der Playerleisten und die Sprungweite von zehn
Sekunden. Windows verwendet libmpv und Windows-spezifische Audio- und Vollbildregler;
Samsung verwendet AVPlay und die Tizen-Steuerung für Bildformat und Fernbedienung.


Beim Wechsel der Live-Kategorie bleibt der Stream in der Vorschau aktiv,
auch wenn der Sender zu einer anderen Kategorie gehört. Die 0-Taste wechselt
zwischen den letzten beiden Live-Sendern im aktuellen Profil, in der Vorschau
und im Vollbild. Beim Auswählen eines Films oder einer Serie springt der
Fernbedienungsfokus in die Details und auf die Wiedergabe, sobald sie bereit ist.
