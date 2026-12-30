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

## Runde 2 (Antigravity, 30.12.2026)

### Teil A: Hinweise an GPT und offene Bedienlücken

- `src/ui/mobile/focus.rs`: `queued_id` hält `focus::request_id(id)` über das nächste `begin()` hinweg, auch wenn das Element im Vorframe noch nicht registriert war; sobald `register_click` dieselbe ID bereits im selben Frame auflöst, wird `queued_id` wieder geleert (verhindert, dass ein späteres `ArrowRight` in `terms.rs` überschrieben wird). Test: `ui::mobile::focus::tests::request_id_survives_next_begin_even_before_control_existed` sowie `ui::terms::tests::remote_navigation_reaches_accept_and_decline_without_accidental_accept`.
- `src/app.rs`: `cloud_profiles_entry` nutzt `shared_remote_navigation()` (und auf abgemeldetem Bildschirm bei aktivem `focus::active()` ebenfalls den Remote-Pfad); `TEXT_FOCUS` und `ui::settings::editing(ctx)` werden im Android-Zurück-Handler und in der Pfeil-/Enter-Synthese außerhalb von Login/Einstellungen berücksichtigt; `dismiss_menus` beim `Escape`-Druck läuft nicht mehr nur unter Windows. Tests: `app::cloud_profiles_entry_uses_shared_remote_navigation`, `app::escape_dismisses_player_menu_before_stopping_playback`.
- `src/fonts.rs`: Lizenz-Bereiche (`license_section` via `CollapsingState`) und Lizenz-Links (`license_link` via `egui::Link`) nutzen `mobile::focus::clicked`, auf Android mindestens `44 dp` hoch, Links öffnen über `crate::platform::open_url`. Test: `fonts::tests::license_sections_and_links_register_with_remote_focus`.
- `src/platform/mod.rs`, `src/platform/android/jni_bridge.rs`, `android/app/src/main/java/com/tarik/dadoplayer/GameActivity.java`, `src/licensing.rs`: `platform::open_url` ruft auf Android per JNI `GameActivity.openUrl(String)` auf (`http://`/`https://`, `ACTION_VIEW`, `FLAG_ACTIVITY_NEW_TASK`, `Exception`-Schutz). Lizenz-Links in `licensing.rs` umgestellt.
- `src/ui/mod.rs`: `fav_button` (44 dp auf Android, `shared_remote_navigation()`), `browse_tab` (44 dp auf Android), `browse_channel_row` (`remember_favorite_target`), `pager` und `segmented` (44 dp auf Android, durchgehende `mobile::focus`-Registrierung). Test: `ui::image_tests::shared_controls_register_with_remote_focus_and_favorite_targets`.
- `src/ui/player_desktop.rs`: VOD-Spulleiste auf Android `44 dp` hoch und `Sense::click_and_drag()` statt `Sense::drag()`.
- `src/ui/desktop.rs`: Fußzeilen-Knöpfe („Abmelden“, „⌕“) in der nicht-handheld Seitenleiste auf Android als `Button` mit `44 dp` Mindesthöhe bzw. `44×44 dp`.
- `src/ui/live.rs`: 44 dp Mindesthöhe auf Android für EPG-Erneut-laden, Vorschau-Aktionen, Vorschau-Favorit, `live_q` (inkl. `edit_option` bei `shared_remote_navigation()`) und `tv_row_h`.
- `src/ui/palette.rs`: Zeilenhöhe `46 dp` (Trefferfläche `44 dp`) auf Android, Sucheingabe `44 dp` mit `super::settings::edit_option`.

### Teil B: Schriftmessung und Android-Systemschrift

**Prüfung ohne Raten:** 14 Vergleichsbilder (echte `epaint 0.27.2`/`ab_glyph`-Rasterung und bilineares Hochskalieren) wurden erzeugt, behalten wurde das wichtigste unter [`docs/history/bilder-schrift/`](bilder-schrift/). Auf diesem Windows-Build-Host liegt keine vollständige `Roboto*.ttf` (kein Netzzugriff in der Sandbox); als statische Vergleichsreferenz ähnlicher Humanist-Sans-Klasse ist `Segoe UI` (`segoeui.ttf`, `seguisb.ttf`, `segoeuib.ttf`) ausdrücklich als Windows-Ersatz gerendert.

| Schrift | Rendergröße | ppp | `desktop::scale` | Atlas | `22*s` (px) | `14 pt` fest (px) | `mean_cov` | `mid_gray_ratio` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Source Sans 3 | 1920×1080 | 1.000 | 1.000 | 2048×128 | 22.0 | 14.0 | 0.201 | 0.494 |
| Segoe UI (Ersatz) | 1920×1080 | 1.000 | 1.000 | 2048×128 | 22.0 | 14.0 | 0.207 | 0.492 |
| Source Sans 3 | 1920×1080 | 1.331 | 0.751 | 2048×128 | 22.0 | 18.6 | 0.216 | 0.519 |
| Source Sans 3 | 1920×1080 | 1.500 | 0.667 | 2048×128 | 22.0 | 21.0 | 0.229 | 0.543 |
| Source Sans 3 | 1920×1080 | 2.000 | 0.500 | 2048×256 | 22.0 | 28.0 | 0.297 | 0.761 |
| Source Sans 3 | 1280×720 → 1080p | 1.000 | 0.667 | 2048×64 | 14.7 | 14.0 | 0.212 | 0.563 |
| Source Sans 3 | 960×540 → 1080p | 1.000 | 0.500 | 2048×64 | 11.0 | 14.0 | 0.258 | 0.772 |
| Source Sans 3 (Body=Semibold) | 1920×1080 | 1.000 | 1.000 | 2048×128 | 22.0 | 14.0 | 0.209 | 0.491 |

**Befunde (belegt in Quelltext und Bildern):**
1. **Größensprung bei `ppp > 1.0` (stärkster sichtbarer Defekt):** `desktop::scale` skaliert `style.text_styles` (`22*s`, `20*s`, `32*s`) bei 1080p zurück auf `22/20/32 px`, während fest verdrahtete `FontId::proportional(11..16)` (u. a. in `src/ui/palette.rs:328,333,356` und `src/ui/mod.rs:397,432,441,451,714`) mit `ppp` wachsen. Bei `ppp = 2.0` (`source-sans-3-1080p-ppp2.00.png`) ist `16 pt` (`32 px`) größer als der Fließtext `22*s` (`22 px`).
2. **Framebuffer-Upscaling (stärkster Unschärfefaktor):** Bei `720p→1080p` steigt `mid_gray_ratio` von `0.494` auf `0.563`, bei `540p→1080p` auf `0.772` (`vergleich-2x-lupe.png` unten links), zugleich schrumpft `22*s` auf `11 px`.
3. **Rasterung & Schrifttausch:** `epaint 0.27.2` rastert mit `ab_glyph` ohne Hinting (`scale_in_pixels.round()`, `glyph.pos.x` auf Ganzpixel gerundet). `Source Sans 3 Regular` und `Segoe UI` (Ersatz) sind bei 1080p `ppp = 1.0` fast gleich scharf (`mid_gray_ratio 0.494` vs. `0.492`). `Source Sans 3` `Body=Semibold` hebt `mean_cov` leicht (`0.201 → 0.209`).
4. **Ausgeschlossen:** `glutin-0.31.3/src/config.rs:330` fordert bereits `RGBA8888` an (kein stilles `RGB565`). Der Font-Atlas bleibt mit `2048×128` (`ppp 1.0–1.5`) bzw. `2048×256` (`ppp 2.0`) weit unter üblichen `GL_MAX_TEXTURE_SIZE`-Grenzen.
5. **Variable Schriften / Panics:** `epaint-0.27.2/src/text/fonts.rs:192-204` bricht bei defekten Fonts mit `panic!` ab und unterstützt keine `wght`-Achsen (`fvar`).

**Umsetzung (`src/fonts.rs`):**
- Auf Android versucht `install()` statische Systemschriften in der Reihenfolge `RobotoStatic-{Regular,Medium,Bold}.ttf` → `Roboto-{Regular,Medium,Bold}.ttf` → `NotoSans-{Regular,Medium,Bold}.ttf` (nur Regular+Bold komplett statisch; Medium mit Fallback auf Bold).
- Jede Datei wird mit `validate_static_sfnt` (Größenlimit 16 MiB, kein `ttcf`, kein `fvar`, Pflicht-Tabellen inkl. `head`-Magic, passende `OS/2 usWeightClass`) und `probe_font_bytes` (`epaint::text::Fonts::new` + Glyphen-/Layout-Test in `catch_unwind`) geprüft.
- `Source Sans 3` bleibt in jeder Familie direkt hinter dem Systemfont als Rückfall je Glyphe und als vollständiger Ersatz bei fehlenden/variablen/defekten Systemdateien.
- Auf Android loggt `fonts::install()` einmalig `dado: fonts=... ppp=...`.
- Test: `fonts::tests::corrupt_and_variable_fonts_are_rejected_without_panicking` (inkl. echtem variablem `SegUIVar.ttf` auf Windows).

### Verifikation (Runde 2)

- `cargo fmt --all -- --check`: sauber (0 Diffs).
- `cargo clippy --locked --all-targets -- -D warnings`: sauber (0 Fehler, 0 Warnungen).
- `cargo test --locked --all-targets`: **201 bestanden, 0 fehlgeschlagen, 7 ignoriert** (davon `fonts::tests::` nach finaler `as_chunks`-Anpassung erneut grün: 4 bestanden, 0 fehlgeschlagen).
- `cargo ndk -t arm64-v8a -t armeabi-v7a check --locked --lib`: **beide Ziele erfolgreich** (nur 10 vorbestehende Android-Warnungen außerhalb der geänderten Dateien).
- Vergleichsbild: `docs/history/bilder-schrift/vergleich-2x-lupe.png`.

### Offen / Hinweise an GPT

- Echte `Roboto`/`RobotoStatic`-Dateien waren auf dem Windows-Host nicht vorhanden (kein Netz); Vorher/Nachher-Abnahme auf Tariks Android-Beamer (inkl. Logcat-Zeile `dado: fonts=... ppp=...` und tatsächlicher Surface-Auflösung) steht aus.
- Die fest verdrahteten `FontId::proportional(11..16)`-Stellen (`src/ui/palette.rs:328,333,356`, `src/ui/mod.rs:397,432,441,451,714`) wurden bewusst noch nicht pauschal skaliert, um Handheld-Größen ohne Gerätecheck nicht zu schrumpfen; nach Vorliegen von `ppp` vom Beamer gezielt für `!handheld()` bzw. `desktop::scale` nachziehen.
- `vendor/winit-0.29.15/src/platform_impl/android/mod.rs:252-265` (doppeltes `scale_factor()`-Lesen in `ConfigChanged`) unverändert gelassen, da der Effekt rein redundant ist.
- Kein Java-/Gradle-Build und kein Emulator-/Beamer-Test in dieser Runde ausgeführt (`GameActivity.openUrl` wurde nur gegen seine JNI-Signatur geprüft).

## Ergebnis zur Schrift und zu Beamern

Im Emulator bei 1920x1080 und 160 dpi ohne TV-Merkmal passten die Größen nicht zusammen: Seitenmenü und Überschriften wurden skaliert, Filmtitel, "Multiview" und die Anmeldung blieben bei 11 bis 13 Pixeln. Die Schriftart war nicht die Ursache. Anzeigen ohne Touchscreen oder mit mehr als 820 dp kurzer Seite arbeiten jetzt mit rund 960x540 logischen Punkten und der TV-Aufteilung. Handys und übliche Tablets bleiben unverändert. Zusätzlich nutzt Android die Systemschrift (Roboto), mit Source Sans 3 als Rückfall. Auf einem echten Beamer ist das noch nicht geprüft.
