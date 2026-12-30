# Android-Eingabe · 30.12.2026

Arbeitsstand für die native App mit GameActivity. Die getrennte Web-TV-App ist nicht Gegenstand. Auf Android führt `App::draw` über `ui/desktop.rs::show` zur gemeinsamen Oberfläche. Die beiden mobilen Anmeldungen werden je nach Gerätemerkmal gewählt. Die alten eigenständigen mobilen Katalogseiten sind daher keine zusätzlichen Android-Bildschirme.

## Bedieninventar

M steht für Modern, K für Klassisch, C für Kino. Ist kein Stil genannt, gilt die Zeile für alle drei. Die Aussagen gelten jeweils für die aufgeführten Elemente. G bedeutet im egui-Demotest als registrierte Gruppe durchlaufener Pfeilgraph, P bedeutet im Quelltext vorhandener Eingabepfad, S eine eigene Steuerung außerhalb des allgemeinen Graphen, ? eine offene Prüfung. Keine dieser Angaben ist eine Geräteabnahme. Bei G ist die Zuordnung aller gezeichneten Schaltflächen zum Graphen noch nicht bewiesen.

| Ansicht und Elemente | Fernbedienung | Maus | Touch | Beleg unter src/ |
|---|---|---|---|---|
| Erststart, Sprache, Text scrollen, Zustimmung nach Scrollende, Ablehnen | S, Ablehnen über Zurück | P | P | ui/terms.rs Gate::show |
| Sperre, Test starten, Kauf, Wiederherstellen, Geräteangaben kopieren, QR und Freischaltung | P, Kaufwege separat prüfen | P | P | licensing.rs blocked_screen |
| Anmeldung beider Varianten, Profil wählen oder löschen, Xtream/M3U, Host, Profilname, Benutzername, Passwort, Auge, Playlist, EPG-Adresse, Anmelden | P | P | P | ui/mobile/login.rs und login_landscape.rs |
| Gerät und Profile, Cloud abrufen, Ausprobieren, Testvideo, Demo | P | P | P | connect.rs und login_landscape.rs |
| Löschen bestätigen oder abbrechen, Hintergrund abbrechen | P, Zurück | P | P | login.rs confirm_delete |
| M Seitenleiste, Logo ein-/ausklappen, Bereichswahl, Abmelden, Schnellsuche | G, Fußzeile abhängig von Breite | P | P | ui/desktop.rs navigation |
| K Bibliothekskacheln und Kopfzeile, Zurück | G | P | P | ui/classic.rs |
| M/K Startseite, Startaktion, Weiterschauen, Favoriten, Sender, Film- und Serienreihen | G | P | P | ui/home.rs |
| C Bühne, Abspielen, Details, Reihen, Mehr, Kategorien, Raster | G, Detail separat prüfen | P | P | ui/kino/mod.rs |
| Live, Aktualisieren, Suche, Kategorien, Sender, Favoritenstern, Vorschau, Vollbild | G | P | P | ui/live.rs |
| Programm jetzt und danach, EPG-Einträge, längerer Text | ? | P | P | ui/live.rs |
| Filme und Serien, Kategorie, Sortierung, Suchfeld, Ergebnisraster, Leermeldung und Neuladen | G | P | P | ui/library.rs und ui/mod.rs |
| Detailseite, Zurück, Abspielen, Fortsetzen, Favorit, Beschreibung, Staffel, Episode, erneut versuchen | P | P | P | ui/library.rs |
| Favoriten, Typen, Eintrag, Entfernen | G | P | P | ui/favorites.rs |
| Verlauf, Typen, Weiterschauen, Entfernen, Fortsetzen oder von vorne, Abbruch | G, Dialog P | P | P | ui/continue_watching.rs |
| Suche, Eingabe, Leeren, Treffer und Titel öffnen | G, Leeren ? | P | P | ui/search.rs |
| Schnellsuche, Eingabe, Ergebnis, Schließen | P | P | P | ui/palette.rs |
| Einstellungen, Bereichsauswahl, Suche, Zurück, Speichern | G | P | P | ui/settings.rs show |
| Allgemein, Sprache, Design, Stil | G | P | P | settings.rs panel |
| Streamformat, Zeitformat, Player-Auswahl und jeweilige Auswahloptionen | G, Dropdown S | P | P | settings.rs select, dropdown_keys |
| Wiedergabe, Autostart, Verlauf, Ton und Untertitel, Sprachen und Schriftgröße | G | P | P | settings.rs panel, language_field |
| Profile, Wechsel, Hinzufügen, Formular, Speichern, Abbruch, Abmelden, Entfernen | G, Formular P | P | P | settings.rs profiles, profile_form |
| Elternsperre, PIN setzen, ändern, eingeben, Ziffern, Löschen, Freigaben, Schließen | G, Dialog P | P | P | ui/parental.rs |
| Cache leeren, Updates, Version, automatische Suche, Beta, manuelle Prüfung | G, abhängig vom Vertrieb | P | P | settings.rs update_actions |
| Lizenz und Gerät, Test, Kauf, Wiederherstellen, Bedingungen und Lizenztexte | G, externe Dialoge ? | P | P | licensing.rs und fonts.rs |
| Erweitert, Vorgaben, Schalter, Textfelder, Minus/Plus für Zahlen | G | P | P | settings.rs expert, expert_stepper |
| Gerätesync, Gruppe, Speichern, Einladen, Code, QR, Koppeln, Abbrechen | G, zustandsabhängige Aktionen ? | P | P | device_sync.rs |
| Player, Zurück, Wiedergabe/Pause, Sprünge, Fortschritt, nächste Folge, Ton, Bildformat, Live-Liste und Farbtasten | P, Spulen per Taste | P | P | app.rs android_controls und ui/player_desktop.rs |
| Player-Menüs, Bildformat, Ton/Untertitel, Aus, Spurliste, Lautstärkeregler, Schließen | P | P | P | player_desktop.rs popup_row, track_menu |
| Multiview, Hinweis, 2/4 Fenster, Kachel, Senderwechsel, Kategorien, Sender, Ton, Vollbild und Zurück | S | P | P | ui/multiview.rs key, draw_picker |
| Beenden, Weitersehen, Beenden bestätigen | P | P | P | ui/desktop.rs exit_prompt |

## Nachvollziehbare Fehler und Änderungen

- In `vendor/winit-0.29.15/src/platform_impl/android/mod.rs` behandelt der MotionEvent-Zweig Bewegungen und Drücken als Touch. Hover und Mausrad fallen durch. GameActivity fängt Mausquellen nun vor der SurfaceView ab. `android_input.rs` rechnet Pixel in egui-Punkte um, unterscheidet Tasten und sammelt Radbewegungen. BACK einer Maus schließt die App nicht.
- Anmelden und Ausprobieren im zweispaltigen Login, Fußzeile, Reload, Titelsuche, Lautstärke und Spurwahl verwendeten direkte Klickabfragen. Sie melden sich nun beim Fokus an. Der Dialog merkt sich sein Ausgangselement. Für getrennte räumliche Teilgraphen bleibt ein Weg über Hoch/Runter in Registrierungsreihenfolge.
- OK wird für kurze Tastendrücke beim Loslassen gesendet. Langes OK und Menü führen im Player zu den Bedienelementen und bei einem fokussierten Favoritenziel zum Umschalten. Maus rechts verwendet dieselbe Favoritenzuordnung. Medien- und Kanaltasten werden außerhalb gesperrter Dialoge ausgewertet. Ziffern nutzen die vorhandene Sendersuche, Null allein bleibt der Rücksprung.

## Schrift und ausstehende Abnahme

Die gebündelten statischen Source-Sans-3-Schnitte Regular, Semibold und Bold sind in `src/fonts.rs` registriert. Die Glyphenprüfung umfasst Türkisch, Französisch und Italienisch. Die Oberfläche verwendet logische egui-Punkte, zusätzlich berechnet `desktop::scale` aus Breite und Höhe einen Layoutfaktor. Die Geräteerkennung beeinflusst über `handheld_type` auch bei identischer Auflösung die Schriftgröße. Ohne einen Vergleich am betroffenen Gerät ist keine Ursache für Tariks Beobachtung bewiesen. Eine ungeprüfte feste Roboto-Datei würde weder Herstellerzuordnung noch variable Gewichte zuverlässig abbilden. Die Systemschrift wurde nicht aktiviert.

Offen sind der Vergleich der echten Rasterung, Hinting, Atlasgröße, Dichte und Ablesbarkeit am Beamer sowie Vorher/Nachher-Bilder. Ebenso fehlen der vollständige Abgleich ungezeichneter bzw. unregistrierter Interaktionen, jeder Dialogzustand, die Kontrolle aller 44–48-dp-Ziele, langer Touch und die Geräteprüfung von Bildschirmtastatur, Zeigermodus und horizontalem Wischen. Die CI-Erweiterung erzeugt Bilder auf dem Emulator, sie wurde lokal nicht ausgeführt.

## Tests

Die gezielten Tests für Maus, Dialog und den Demo-Pfeilgraphen bestanden. Der Demo-Test rendert acht Bereiche einschließlich der 13 Einstellungsabschnitte in drei Stilen. Die Konfiguration des Testhosts unterscheidet sich von Android. Die native Java-Ereigniskette ist damit nicht ausgeführt.
