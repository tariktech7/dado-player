# Dado Player für Enigma2 · 0.4.0

Eigenständiges Plugin für OpenATV 8.1 und ähnliche Enigma2-Receiver. Die Oberfläche
verwendet die Modern-Menüreihenfolge und die Blaupalette der TV-App. Die
Startseite führt zu Fortsetzen, Favoriten, zuletzt gesehenen Sendern und den
drei Katalogen. Live-TV zeigt Senderlogos sowie Jetzt/Danach mit Fortschritt,
wenn der Anbieter Zeitangaben liefert. Filme und Serien haben Poster, Details
und Wiedergabeaktionen. Serien lassen sich nach Staffel und Folge öffnen.
Seit 0.3.1 übernimmt das Plugin Xtream-Poster, Senderlogos und Folgenbilder. Auf einer frischen
Startseite erscheinen die ersten sichtbaren Sender und eine Posterreihe aus dem Katalog.
Profile ohne eigenen Namen heißen „Mein Profil“. Die Startseite zeigt in diesem Fall „Guten Tag.“.

## Installieren und aktualisieren

- OpenATV und OpenPLi verwenden das [IPK](dist/enigma2-plugin-extensions-dadoplayer_0.4.0-r0_all.ipk).
- Für DreamOS ist das [DEB](dist/enigma2-plugin-extensions-dadoplayer_0.4.0-r0_all.deb) lokal gebaut. Die Installation auf DreamOS ist offen.
- Installiere 0.4.0 über dem vorhandenen 0.3.1 oder 0.2.0 und starte die Bedienoberfläche
  neu. Das Plugin nutzt weiter `/etc/enigma2/dado_player.json`. Profile,
  Favoriten und Wiedergabeverlauf bleiben erhalten.
- Öffne Dado Player aus dem Hauptmenü, dem Pluginbrowser unter **Erweiterungen**
  oder der Erweiterungsliste der blauen Taste. Der Pluginbrowser zeigt das
  Dado-Logo. Die blaue Liste verwendet in OpenATV einen eigenen Text-Eintrag,
  der das Plugin-Icon nicht ausliest.
- Die LAN-/USB-Anleitung für OpenATV steht in [ANLEITUNG.txt](dist/ANLEITUNG.txt).

## Bedienung

| Taste | In der Oberfläche | Im Player |
| --- | --- | --- |
| Pfeile und OK | Fokus bewegen, Bereich oder Titel öffnen | Kanal wechseln oder 30 Sekunden spulen. OK zeigt bei Live-TV die Leiste und pausiert bzw. setzt Filme fort |
| Zurück / Exit | Vorherige Ansicht mit Auswahl. Auf der Startseite fragt die App vor dem Beenden | Zurück zur vorherigen Ansicht |
| Menü | Optionen des Bereichs oder Titels | Programm, Favorit und je nach Medium Wiedergabe und Spulen |
| Rot | Titel sperren oder entsperren. Ohne Titel zurück | Zurück |
| Grün | Live-TV-Kategorien oder Suche. Auf der Anmeldeseite Xtream hinzufügen | Player-Leiste anzeigen |
| Gelb | Favorit umschalten | Favorit umschalten |
| Blau | In Live-TV Vollbild öffnen, sonst Optionen | Player-Leiste anzeigen |
| Kanal +/− | Seiten wechseln | Live-Sender wechseln |
| EPG / Info | Programm oder Titelbeschreibung | Titel und Programm oder Zeit anzeigen |

Unter **Einstellungen** lassen sich Sprache, Startansicht, Kategorien,
Live-Format für Xtream und der Player wählen. GStreamer (4097) ist der Standard.
GstPlayer (5001) und exteplayer3 (5002) erscheinen, wenn das zugehörige
Programm und ServiceApp auf der Box installiert sind. Profile können
hinzugefügt, gewechselt und entfernt werden. Abmelden behält die Zugangsdaten.
Ein gespeichertes Profil meldet dich mit OK erneut an. Unter **Elternsperre**
wird die PIN verwaltet. Über Rot oder das Titelmenü lässt sich ein Titel sperren.
Die App kann den Verlauf des aktiven Profils und den Bild-Cache leeren.
**Info** zeigt die Plugin-Version. Die App-Sprache lässt sich auf Deutsch,
Englisch, Türkisch, Französisch oder Italienisch umstellen. Die Systemdialoge
der Box behalten deren Sprache.

### Unterschiede zur Web-TV-App

- Die Box nutzt den Enigma2-Dienst für Vollbild. Die Live-Ansicht zeigt
  Senderlogo und EPG, eine laufende Videovorschau oder Multiview gibt es dort
  nicht.
- Modern und die Blaupalette sind fest. Klassisch, Farbschema,
  Senderdichte, Zeitformat, Bildformat, automatischer Wiedergabestart und
  der Schalter zum Pausieren der Verlaufserfassung sind nicht als
  Plugin-Einstellungen umgesetzt.
- Audio-/Untertitelpräferenzen sowie Expertenregler für Puffer und Timeout
  sind nicht integriert. Dafür wäre eine einheitliche Anbindung für die
  jeweiligen Enigma2-Wiedergabedienste nötig.
- Web-Updates, Beta-Kanal, Lizenz/Geräteverwaltung und Geräteabgleich
  verwenden Dienste der anderen Dado-Apps. Das Enigma2-Plugin wird lokal
  per Paketmanager aktualisiert und nutzt lokalen Profilspeicher.

## Prüfen, Vorschauen erzeugen, bauen

```powershell
python Enigma2/check_syntax.py
python -m unittest discover -s Enigma2/tests
python Enigma2/measure_catalog_images.py
powershell -NoProfile -ExecutionPolicy RemoteSigned -File Enigma2/render_preview.ps1
python Enigma2/build_packages.py --out Enigma2/dist
```

Der Windows-Vorschaurenderer liest die Canvas-Größe aus den produktiven
HD- und FHD-Skins und zeichnet dieselben Befehle wie das Plugin, mit
erfundenen Bildern und Daten. Die Ausgabe liegt in [preview](preview/).
Die Box verwendet `eCanvas` und ihre Schrift. Die PNGs zeigen Layout
und Platzbedarf ohne Enigma2-Hardware.

Die Listen zeichnen höchstens zwölf Medienkarten pro Seite. Das Bildladen
läuft seriell im Hintergrund. `ePicLoad` dekodiert asynchron auf Zielgröße.
Der Festplatten-Cache hält höchstens 24 MiB und 240 Bilddateien. Die
Pixmap-Historie ist auf 32 Einträge und ein RAM-Budget von 6 MiB begrenzt.
Die Datenmodule nutzen nur die Python-Standardbibliothek.

Die PNG-Symbole sind in 24 × 24 (HD) und 36 × 36 (FHD) enthalten. Sie lassen sich
mit `node Enigma2/render_icons.cjs` aus den Symbolformen der TV-App neu rendern.
Dieser Schritt benötigt Playwright und Chromium auf dem Entwicklungsrechner.
Der Betrieb auf der Box nutzt die mitgelieferten PNGs.

Mit 8.000 Sendern, 12.000 Filmen und 3.000 Serien belegten die Bildadressen
zusätzlich **3,30 MiB** dauerhaft im Python-Heap bei drei fiktiven Bild-Hosts.
Volle URL-Strings führten im selben Versuch zu **4,01 MiB** Mehrbedarf.
Gemessen wurde per `tracemalloc` unter Python 3.15 auf Windows, ohne Dekodierung
und ohne die Pixmaps, die separat begrenzt sind.

## OpenATV-Quelltext

- `WHERE_PLUGINMENU` und relative Dateinamen für `PluginDescriptor.icon`.
  Der Standardbrowser zeichnet das Icon skaliert in 100 × 40. Das Paket
  bringt 100 × 40 und 150 × 60 mit und wählt die FHD-Datei im Plugin.
  [PluginDescriptor](https://github.com/openatv/enigma2/blob/master/lib/python/Plugins/Plugin.py) · [PluginBrowser](https://github.com/openatv/enigma2/blob/master/lib/python/Screens/PluginBrowser.py)
- Hauptmenü mit `WHERE_MENU` und dem Menüschlüssel `mainmenu`. Die InfoBar-Liste
  liest für `WHERE_EXTENSIONSMENU` den Namen, ohne das Icon an die Auswahl zu
  übergeben. [Menüdefinition](https://github.com/openatv/enigma2/blob/master/data/menu.xml) · [InfoBarPlugins](https://github.com/openatv/enigma2/blob/master/lib/python/Screens/InfoBarGenerics.py)
- Native Zeichenfläche und Pixmaps für die sichtbaren Karten. Der
  Pluginbrowser verwendet MultiContent für seine eigene Liste.
  [Canvas](https://github.com/openatv/enigma2/blob/master/lib/gui/ecanvas.h) · [ePicLoad](https://github.com/openatv/enigma2/blob/master/lib/gdi/picload.h) · [LoadPixmap](https://github.com/openatv/enigma2/blob/master/lib/python/Tools/LoadPixmap.py) · [MultiContent](https://github.com/openatv/enigma2/blob/master/lib/python/Components/MultiContent.py)
- Tastenbelegung und Dialoglebenszyklus. [OpenATV-Keymap](https://github.com/openatv/enigma2/blob/master/data/keymap.xml) · [Screen](https://github.com/openatv/enigma2/blob/master/lib/python/Screens/Screen.py) · [Skin-Parser](https://github.com/openatv/enigma2/blob/master/lib/python/skin.py)

Die Quellprüfung bezieht sich auf den öffentlich zugänglichen OpenATV-Stand.
Die Archive und simulierten Tests sind lokal prüfbar. Die Installation,
OSD- und Fernbedienungsdarstellung sowie native Wiedergabe auf einer Box
stehen für 0.4.0 aus. Die Pakete bleiben lokal bis zur separaten Freigabe.

## Layout und Updates

Unter Einstellungen > Allgemein wechselt Layout zwischen Modern und Klassisch.
Unter Einstellungen > Updates steht die installierte Version. Automatisch
sucht das Plugin höchstens einmal täglich beim Start nach einem Update. Der
Schalter ist standardmäßig an. Die Installation beginnt erst nach Bestätigung.
Auf OpenATV prüft das Plugin Paketgröße und SHA-256 von GitHub und installiert
per opkg. Ohne opkg führt die GitHub-Seite zum Paket für die Box.
Beim Verlassen des Update-Menüs wird ein laufender Download verworfen. Eine
bereits gestartete Installation läuft zu Ende. Danach fragt die Box nach dem
Neustart der Bedienoberfläche.
