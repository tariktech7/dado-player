# Dado Player für Enigma2

Eigenständiges Plugin für OpenATV 8.1 und ähnliche Enigma2-Receiver. Aufbau, Bezeichnungen, Farben, Schrift
und Bedienung folgen der TV-App in `SmartTV/client`. Es gibt dieselben drei Oberflächen: Modern, Klassisch
und Kino.

## Installieren und aktualisieren

- OpenATV und OpenPLi verwenden `enigma2-plugin-extensions-dadoplayer_<Version>-r0_all.ipk`. Die Version ist dieselbe wie bei den anderen Apps.
- Für DreamOS gibt es ein DEB. Die Installation auf DreamOS ist noch nicht getestet.
- Installiere die neue Version über der vorhandenen Version und starte die Bedienoberfläche neu. Profile, Favoriten,
  Verlauf und Elternsperre bleiben in `/etc/enigma2/dado_player.json` erhalten.
- Öffne Dado Player aus dem Hauptmenü, dem Pluginbrowser unter **Erweiterungen** oder der Erweiterungsliste der
  blauen Taste.
- Die LAN-/USB-Anleitung für OpenATV steht in [ANLEITUNG.txt](dist/ANLEITUNG.txt).

Unter Einstellungen > App-Updates sucht das Plugin höchstens einmal täglich nach einer neuen Version. Installiert
wird erst nach Bestätigung. Auf OpenATV prüft es Paketgröße und SHA-256 von GitHub und installiert per opkg.

## Bedienung

| Taste | In der Oberfläche | Im Player |
| --- | --- | --- |
| Pfeile | Fokus bewegen. In langen Listen bleibt er ungefähr in Zeile 7 stehen und die Liste läuft weiter | Live: hoch und runter wechseln den Sender. Film: links und rechts spulen, hoch und runter führen zu den Knöpfen |
| OK | Öffnen. Bei Sendern startet das erste OK die Vorschau, das zweite das Vollbild | Live: zurück zur Senderliste. Film: Pause und Knöpfe |
| Zurück | Eine Ebene zurück, am Ende die Frage vor dem Beenden | Zurück zur Ansicht |
| Menü | Einstellungen | Live: Tonspuren. Film: Knöpfe |
| Rot | Elternsperre | Elternsperre |
| Grün | Kategorien in Live-TV, Suche oder Sortierung bei Filmen und Serien | Senderliste oder Live-TV |
| Gelb | Favorit | Favorit |
| Blau | Vollbild in Live-TV, Sortierung bei Filmen und Serien | Bildformat |
| Kanal +/− | Seite blättern, bei laufender Vorschau Sender wechseln | Sender wechseln |
| 0 | Zum vorherigen Sender | Zum vorherigen Sender |
| Info / EPG | Programm oder Beschreibung | Tonspuren / Programm |

## Multiview

Multiview zeigt zwei Sender nebeneinander, mehr sind auf Enigma2 nicht vorgesehen. Du öffnest es auf der Startseite,
in Kino in der oberen Leiste. OK auf einem leeren Fenster öffnet die Senderauswahl. Der Ton gehört zum Fenster mit dem
Punkt, OK holt ihn in das andere, ein weiteres OK öffnet das Vollbild. Beim Tonwechsel starten beide Streams neu.

Zwei Bilder gleichzeitig brauchen einen zweiten Videodecoder. Hat die Box nur einen, läuft der ausgewählte Sender und
der andere bleibt gespeichert.

## Sport

Die Sportansicht wertet den Programmführer und eindeutige Spielnamen in Sendernamen aus und bündelt Wiederholungen sowie
mehrere Qualitätsstufen (HD/FHD/4K) auf einer Karte.

- Reiter: **Fußball**, **Basketball**, **MMA / UFC**, **Meine Teams**; Gruppen: **Jetzt**, **Beginnt bald**, **Demnächst**.
- Einstieg in Klassisch als kleiner Knopf in der unteren Reihe, in Modern und Kino direkt nach **Favoriten**.
- Hintergrundabruf nur bei offener Sportansicht, nur für Sportsender mit `epg_id`, eine Abfrage je `epg_id`, höchstens
  2 gleichzeitig, 60 Sender je Schritt und 30 Minuten Cache.
- Gesperrte Sender werden weder abgefragt noch angezeigt; die Wiedergabe prüft weiterhin die Eltern-PIN.
- Gefolgte Teams werden je Profil in `/etc/enigma2/dado_player.json` gespeichert.
- Für M3U-Profile ohne XMLTV-Lader werden nur eindeutige Spielnamen im Sendernamen erkannt.
- Auf einer echten Enigma2-Box und unter DreamOS (Python 2.7) ist die Sportansicht noch nicht getestet.

## Unterschiede zur TV-App

- Multiview ist auf zwei statt vier Fenster begrenzt.
- Lizenz und Gerät, Synchronisierung, Dado Connect, Beta-Updates und die Versionsliste brauchen Dienste
  der anderen Apps und fehlen.
- Untertitel, Testvideo, Expertenmodus und eine eigene XMLTV-Adresse gibt es nicht. Das Programm kommt vom Anbieter.
- Modern und Klassisch öffnen zum Schreiben die Bildschirmtastatur der Box.
- Die Oberfläche zeichnet ohne Animationen. Hinter Dialogen werden Poster ausgeblendet statt abgedunkelt.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `browser.py`, `player.py`, `stage.py` | Bildschirme: Anmeldung, Seiten, Tasten, Wiedergabe |
| `multiview.py` | Zwei Sender nebeneinander |
| `pages.py`, `cinema.py` | Aufbau der Seiten für Modern und Klassisch bzw. Kino |
| `scene.py` | Zeichenbefehle in den Maßen der TV-App (1920 × 1080), Fokuswege |
| `canvas_ui.py` | Zeichnen auf der Box. Es werden nur geänderte Flächen neu gemalt |
| `client.py`, `catalog_ui.py`, `storage.py`, `sport.py` | Anbieter, Listen, Speicher, Sporterkennung |

Nach der Anmeldung lädt zuerst Live-TV und die App ist bedienbar, Filme und Serien kommen im Hintergrund nach.

## Prüfen und bauen

```powershell
python Enigma2/check_syntax.py
python -m unittest discover -s Enigma2/tests
python Enigma2/build_packages.py --out Enigma2/dist
```

- `update_texts.py` übernimmt die Übersetzungen aus `shared/` und zeigt Texte, die von der TV-App abweichen.
- `render_icons.cjs` zeichnet die Symbole aus den Vektoren der TV-App (Playwright und Edge nötig),
  `render_fonts.py` misst die Schrift.
- [devtools](devtools/README.md) startet das Plugin im echten Enigma2 unter WSL und misst die Ladezeit.

Der Bild-Cache auf der Box hält höchstens 24 MiB und 240 Dateien.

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

Die Quellprüfung bezieht sich auf den öffentlich zugänglichen OpenATV-Stand. Oberfläche und Tasten sind im echten
Enigma2 unter WSL geprüft. Dort gibt es kein Videobild. Bild, Vorschau, Multiview und Tempo auf einer Box stehen noch aus.
