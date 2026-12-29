# Dado Player · Native App · 29.12.2026

Ausgangsstand `66238aa` auf `feature/gpt-qualitaet`. Prüfung mit isolierten Daten und lokalen Testservern.

## Behobene Fehler

Zeilenangaben beziehen sich auf den Ausgangsstand.

### Fortsetzen nach Prozessende

- **Schaden und Ablauf.** Ein Film läuft nach dem letzten Speichern weiter. Wird die App beendet, fehlen bis zu 15 Sekunden. Während der Wiedergabe konnte die Sicherung außerdem die Oberfläche anhalten.
- **Ursache.** `src/app.rs:1382,1457,4687` aktualisierte pro Sekunde die Zeit im Speicher und schrieb alle 15 Sekunden synchron alle Nutzerdaten. In `android/app/src/main/java/com/tarik/dadoplayer/GameActivity.java:411,491` fehlte vor `killProcess` die Übergabe der letzten Zeit.
- **Korrektur.** Pro Profil wird der letzte geänderte Stand eines Films oder einer Folge vorgemerkt. Ein Hintergrundauftrag schreibt ihn im Drei-Sekunden-Takt in die vorhandene Profildatei. Vollständiges Speichern verwirft überholte Aufträge. Android fordert bei Pause und Stopp eine Sicherung an und wartet beim endgültigen Beenden höchstens 300 ms auf den Abschluss. iOS nutzt den vorhandenen Aufruf bei Fokusverlust, Windows das Schließen des Fensters.
- **Test.** `movie_position_survives_without_stop_within_three_seconds` las vorher keine Zeit, danach 123 Sekunden mit Dauer und Verlauf. Tests für deaktivierten Verlauf und ungetrackte Folgen bestehen.
- **Gegenprüfung.** Bei einer exklusiven Windows-Sperre während der neuen Sicherung ging die letzte Probe zunächst verloren. `background_save_retries_the_last_sample_after_a_temporary_lock` las nach dem Entsperren keine Zeit und jetzt die letzten 76 Sekunden. Fehlgeschlagene Proben bleiben für den nächsten Versuch vorgemerkt, sofern keine neuere Probe vorliegt. `explicit_save_supersedes_a_pending_episode_checkpoint` prüft, dass ein Neustart der Folge bei null durch einen alten Auftrag nicht rückgängig wird.

### Stopp während des Ladens

- **Schaden und Ablauf.** Beim Fortsetzen eines Films wird vor dem ersten Zeitwert auf Zurück gedrückt. Die gespeicherte Position geht verloren.
- **Ursache.** `src/mpv.rs:524` liefert bei fehlendem Zeitwert null. `src/app.rs:4157` speicherte diesen Wert beim Stopp ungeprüft.
- **Korrektur und Test.** Der Stopp übernimmt nur bestätigte, positive und endliche Zeiten. `stop_during_loading_preserves_the_previous_resume_position` reproduzierte die Null und prüft jetzt auch ungültige Zeiten und eine unbestätigte VLC-Suche.

### Überschreiben nach Lesefehlern

- **Schaden und Ablauf.** Windows sperrt eine Profildatei bei der Anmeldung kurz exklusiv. Nach Freigabe und Profilwechsel verschwinden die Favoriten. Auch ein leerer oder abgebrochener JSON-Text bei Profilen und Einstellungen konnte beim nächsten Speichern durch Standardwerte ersetzt werden.
- **Ursache.** `src/store.rs:212,431,492,633` unterschied Lesefehler teilweise nicht von fehlenden Dateien. `src/app.rs:4831` aktivierte nach einem Ladefehler leere Daten. Die zuvor versuchte Sicherungskopie konnte an derselben Sperre scheitern.
- **Korrektur.** Nach fehlgeschlagenem Laden bleiben Profildaten nur in der Sitzung. Speichern, Migration aus dem leeren Zustand und Geräteabgleich werden dafür ausgesetzt. Die nächste Auswahl lädt die Originaldatei erneut. Beschädigte Profil- und Einstellungsdateien sind bis zum erfolgreichen Neuladen vor Überschreiben geschützt.
- **Tests.** `temporary_read_lock_does_not_destroy_favorites_on_profile_switch` und `interrupted_profile_reads_do_not_replace_credentials_or_settings_with_defaults` scheiterten vor der Änderung und bestehen danach.

### Fehler bei der Übernahme älterer Daten

- **Schaden und Ablauf.** Bei beschädigter Besitzerdatei bekam ein neues Profil den Verlauf eines anderen. Eine halb geschriebene Verlaufsdatei führte zur dauerhaften Übernahme leerer Daten.
- **Ursache.** `src/store.rs:646–662` setzte bei jedem Lesefehler Besitzer und Daten auf Ersatzwerte.
- **Korrektur und Tests.** Nur tatsächlich fehlende Dateien führen zu Erststartwerten. `broken_legacy_owner_never_gives_a_new_profile_another_profiles_history` und `corrupt_legacy_history_can_be_repaired_before_the_first_migration` prüfen vor und nach Reparatur der Quelldateien. Beide waren vorher rot und sind jetzt grün.

### Gleichzeitige Schreibvorgänge

- **Schaden und Ablauf.** Vier Schreiber sichern je 16 Fassungen derselben Datei. Mehrere Umbenennungen scheiterten mit Windows-Fehler 2.
- **Ursache.** `src/store.rs:294–320` löschte beim Start jedes Schreibvorgangs die gemeinsame temporäre Datei, die noch einem anderen Schreiber gehören konnte.
- **Korrektur und Test.** Jeder Vorgang verwendet Prozessnummer und Zähler mit exklusiver Neuanlage. `concurrent_json_writes_do_not_steal_another_writers_temporary_file` besteht. Der erweiterte Profilentfernungstest deckte zusätzlich zurückgebliebene nummerierte Zwischendateien auf.

### Alte Antworten beim Profilwechsel

- **Schaden und Ablauf.** Während der Anmeldung bei B ist A noch aktiv. Eine dabei angefragte Folge oder EPG-Zeile von A trifft nach dem Wechsel ein und landet unter derselben Nummer bei B. Die alte Wiedergabe konnte weiterlaufen. Scheiterte die Anmeldung, blieben noch vor dem Wechsel angefragte Folgen, Bilder und EPG-Einträge dauerhaft als ausstehend markiert.
- **Ursache.** `src/ui/settings.rs:999`, `src/app.rs:1984–2027,2139,2196,2224–2240`. Die Anmeldenummer wechselte nur zu Beginn. Später eintreffende Antworten wurden entweder fälschlich akzeptiert oder vor der Freigabe des Anfrageplatzes verworfen.
- **Korrektur.** Beim Start werden ausstehende Anfragen freigegeben. Nach erfolgreicher Anmeldung wird die Nummer erneut gewechselt und der bisherige Player vor dem Wechsel der Profildaten gestoppt.
- **Tests.** `profile_change_invalidates_requests_started_while_signing_in` und `failed_profile_change_allows_retrying_previous_detail_requests` spielen beide Reihenfolgen nach. Beide scheiterten vorher und bestehen jetzt.

### Sonderzeichen beim Wechsel von M3U zu Xtream

- **Schaden und Ablauf.** Eine Playlist enthält dasselbe Konto mit unmaskiertem @, Plus oder kleinen Hexziffern in der Prozentkodierung. Die alten Favoriten und Zeitmarken werden nicht zugeordnet.
- **Ursache.** `src/client.rs:1687` verglich kodierte Zeichenketten wörtlich. `src/profile_migration.rs:32` ließ solche Zuordnungen aus.
- **Korrektur und Test.** Die beiden Pfadsegmente werden genau einmal dekodiert und byteweise mit dem Konto verglichen. `migration_matches_equivalent_escaped_path_segments_without_mixing_accounts` lieferte vorher keine Zuordnung und jetzt ID 77. Leerzeichen, doppelte Kodierung und unvollständige Escapes bleiben ausgeschlossen.

### Falsche Filme und Folgen durch ungültige IDs

- **Schaden und Ablauf.** Ein Anbieter liefert die IDs 1 und 4294967297. Beide verweisen auf Film 1. Ungültige Folgen wurden mit ID 0 angeboten.
- **Ursache.** `src/client.rs:80,738–740,1128` kürzte Zahlen auf die unteren 32 Bit und übernahm ungültige Folgen.
- **Korrektur und Test.** Nur darstellbare IDs kommen durch die Konvertierung. Folgen ohne gültige ID entfallen wie Filme. `out_of_range_provider_ids_never_alias_an_existing_movie_or_episode` zählte vorher zwei Filme mit ID 1, jetzt einen und genau eine gültige Folge.

### HTML als Playlist

- **Schaden und Ablauf.** Die Loginseite eines Anbieters enthält Links und wird als Senderliste angezeigt. Ein UTF-8-BOM vor dem ersten EXTINF verdeckt außerdem den Sendernamen.
- **Ursache.** `src/client.rs:1319,1512` akzeptierte bei einer Zeile ohne Metadaten das URL-Trennzeichen an beliebiger Position.
- **Korrektur und Test.** Einträge ohne EXTINF brauchen ein gültiges Schema am Zeilenanfang. Ein führendes BOM wird entfernt. `html_links_are_not_streams_and_playlist_bom_does_not_hide_the_first_title` scheiterte mit Scheinsendern und besteht jetzt.

### Endlose Wiederverbindung und fehlender neuer Versuch

- **Schaden und Ablauf.** Ein zuvor aktiver Live-Stream friert ein. Trotz zweier Fehlversuche startet der Player immer wieder neu. Bei einem gemeldeten Vorschaufehler öffnet OK unter Windows und Android nur das defekte Bild im Vollbild.
- **Ursache.** `src/app.rs:1349–1366` gab nach 30 Sekunden auch ohne Fortschritt neue Versuche frei. `src/app.rs:3223–3235,3260` erlaubte einen manuellen Versuch nur auf iOS.
- **Korrektur und Tests.** Zwei automatische Versuche, danach eine vorhandene Fehlermeldung. Neue Versuche werden erst wieder bei fortschreitender Uhr nach der Wartezeit freigegeben. Die vorhandene Aktion zum manuellen Neuladen gilt auch auf Windows und Android. `a_frozen_live_clock_gets_two_retries_until_playback_recovers` zählte in 95 simulierten Sekunden vorher sechs, jetzt zwei Versuche und nach Erholung wieder zwei. `failed_preview_can_be_retried_without_promoting_it_to_fullscreen` scheiterte vorher und besteht jetzt.

### Datenverlust beim Zweitstart

- **Schaden und Ablauf.** Zwei App-Zustände laden dasselbe Profil. Fenster A speichert einen Favoriten. Der bloße Profilwechsel in Fenster B entfernte ihn wieder.
- **Ursache.** `src/platform/windows/entry.rs:43,110` startet pro Aufruf einen Prozess. `src/app.rs:2783,4687,4835` schrieb auch beim Verlassen eines unveränderten Profils den kompletten Stand zurück.
- **Korrektur und Test.** Die App vergleicht beim Verlassen den lokalen Stand mit dem zuletzt geladenen oder vollständig gespeicherten Stand. Unveränderte Daten werden nicht zurückgeschrieben. `switching_an_idle_second_window_does_not_remove_new_favorites` reproduzierte den Verlust und prüft jetzt Profilwechsel und Abmelden mit zwei App-Instanzen in einem isolierten Verzeichnis.

### Absturz mit beschädigtem Netzwerk-Zeitlimit

- **Schaden und Ablauf.** Ein syntaktisch gültiges Einstellungsdokument mit dem größten 64-Bit-Wert als Zeitlimit führt schon beim Erstellen des HTTP-Clients zu einer Panik. Im Release beendet diese die App.
- **Ursache.** `src/store.rs:492` übernahm das Zeitlimit ungeprüft. `src/client.rs:22,31` multiplizierte es mit zehn. `Cargo.toml:98` legt den Prozessabbruch fest.
- **Korrektur und Test.** Beim Laden gilt der bisherige Playerbereich von 5 bis 120 Sekunden. `damaged_stored_timeout_cannot_overflow_the_login_deadline` scheiterte mit `overflow when multiplying duration by scalar` und besteht jetzt.

### UTF-8-Markierung bei Anmeldung und Programm

- **Schaden und Ablauf.** Ein Panel stellt seinen JSON-Antworten ein UTF-8-BOM voran. Kataloge waren lesbar, Anmeldung und EPG scheiterten.
- **Ursache.** `src/client.rs:297,559,1221` verwendete unterschiedliche Parser.
- **Korrektur und Test.** Anmeldung und EPG entfernen ein führendes BOM vor dem strikten JSON-Lesen. `xtream_login_and_epg_accept_utf8_bom_like_the_catalog` ging für beide Endpunkte von Fehler auf Erfolg und prüft die URL-Kodierung von Umlaut, Plus und Kaufmanns-Und.

## Prüfungen

- `cargo test --locked --all-targets` unter Windows ergab 180 bestanden, 0 fehlgeschlagen und 6 wie vorgesehen ignoriert. Gegenüber dem angegebenen Ausgangsstand von 159 sind das 21 zusätzliche bestandene Tests. Die sechs separat auszuführenden Fälle sind ein Leistungstest, zwei VLC-Integrationstests und drei Screenshot-Läufe.
- Im ersten Gesamtlauf fiel der unveränderte Test `channel_selection_previews_then_promotes_only_the_same_channel` auf. Die neue Wiederholungsaktion griff auch ohne Windows-Fensterhandle, obwohl `ensure_player` dann keine Vorschau anlegen kann. Der erneute Versuch setzt auf Windows jetzt ein Fenster voraus. Beide Vorschautests bestanden im zweiten Gesamtlauf.
- `cargo check --locked --features ios-check --lib` lief mit einer Warnung in `src/platform/ios/bridge.rs:111` durch. Das prüft nur den unter Windows übersetzbaren Teil.
- Die gezielten Regressionstests bestanden nach den Korrekturen. Die zusätzlichen Tests `redirected_truncated_login_fails_without_exposing_the_request` und `large_catalog_keeps_the_last_movie` prüfen einen abgebrochenen Transfer nach lokaler HTTP-Umleitung ohne URL in der Fehlermeldung und 20.000 synthetische Filme bis zum letzten Eintrag.
- Der vorhandene Test `disk_full_is_not_retried_and_a_partial_direct_write_restores_the_original` prüft einen simulierten Platzmangel und eine Teilüberschreibung unter Windows.
- `cargo fmt --all -- --check` und `cargo ndk -t arm64-v8a check --locked --lib` liefen erfolgreich. Beim Android-Check bleiben Warnungen zu ungenutztem Code und zu Abhängigkeiten.
- Im Code geprüft wurden Android-Start, Pause, Rückkehr, Bild-in-Bild, Prozessende und Paketinstallation in `GameActivity.java`, `PlayerUpdate.java`, `src/platform/android/{entry,pip,render,jni_bridge}.rs`, der Windows-Start und das Schließen in `src/platform/windows/entry.rs` sowie der iOS-Fokusverlust in `VideoView.swift` und `src/platform/ios/bridge.rs`. Der neue Speicherweg übernimmt weder App- noch Player-Handles. Die Warteschlange bleibt während des Dateizugriffs entsperrt. Kein konkreter gegenseitiger Lock-Wartezyklus belegt.
- Für Claudes Android-CI sind `android/app/src/main/java/com/tarik/dadoplayer/GameActivity.java` und `src/platform/android/pip.rs` relevant. Gemeinsame Änderungen betreffen `src/app.rs`, `src/store.rs`, `src/client.rs`, `src/playback.rs` und `shared/translations-app.json`.
- Die isolierte NDK-Ausgabe wurde mit Cargo entfernt. Die Sandbox blockierte die Löschung der Testdaten unter `target/dado-native-qa-temp` (38.132 Byte). Auch die isolierten Testverzeichnisse früherer Einzelläufe im Windows-Temp-Verzeichnis blieben liegen. Die Testdaten enthalten nur künstliche Beispiele.

## Nicht behoben und Empfehlungen

- **Gleichzeitig aktiv bearbeitete Profile.** Zwei Prozesse können dasselbe Profil laden und danach unterschiedliche Änderungen vornehmen. `src/store.rs:672` schreibt vollständige Momentaufnahmen. Die letzte aktive Speicherung gewinnt. Eigene temporäre Dateien und das Auslassen unveränderter Stände lösen diesen Konflikt nicht. Vor Änderungen an diesem Verhalten die gewünschte Regel für parallele Bearbeitung festlegen und mit zwei Prozessen prüfen.
- **Unbegrenzte Antwortgrößen.** `src/client.rs:280,559,1221,1296` liest vollständige Antworten in den Speicher. Bei großen parallelen Katalogen bleibt ein Speicherlimit auf Mobilgeräten ein Risiko. Kein Absturz im Test mit 20.000 Filmen. Vor einer Obergrenze den Speicherbedarf mit großen repräsentativen Listen auf dem Gerät messen.
- **Unmittelbare Fehler beim Starten eines Streams.** `src/mpv.rs:381–389` protokolliert einen abgelehnten Ladebefehl. `src/platform/vlc.rs:601–625` kann bei ungültiger Adresse ohne Rückmeldung zurückkehren und prüft den direkten Rückgabewert von Play nicht. Bei einer M3U-Adresse mit eingebettetem Nullbyte beendet VLC den bisherigen Stream vor dem Abbruch. Die Wiederholungslogik für einen bereits laufenden Stream greift vor dem ersten Zeitwert nicht. Mit den jeweiligen Decoder-Bibliotheken prüfen und direkte Startfehler über den bestehenden Playerfehler melden.

## Nicht geprüft

- Kein Java-/Gradle-Bau, keine Installation, kein reales Update, kein iOS-Gerätebuild, keine Wiedergabe mit einem echten Anbieter. Keine Messung der UI-Bildzeiten, kein physischer Stromausfall, kein voller Datenträger und kein erzwungener Prozessabbruch auf einem Gerät.
- Der Drei-Sekunden-Takt setzt neue bestätigte Playerzeiten, App-Frames und funktionierenden Speicher voraus. Bei sofortigem Prozessabbruch bleibt der letzte abgeschlossene Schreibvorgang erhalten. Eine blockierte Platte oder das sofortige Suspendieren durch das Betriebssystem kann eine weitere Sicherung verhindern.
- Geräteprüfung mit lokalen Medien durchführen. Film und Folge laufen lassen, Position notieren, auf Android Home, Bild-in-Bild, Rückkehr, Schließen und Prozessabbruch getrennt prüfen. Auf iOS direkt in den Hintergrund wechseln. Auf Windows Schließen und Prozessabbruch vergleichen. Nach Neustart die Fortsetzungszeit und die Zuordnung zum Profil prüfen. Beim schnellen Umschalten zusätzlich das erste Bild, den angezeigten Titel und die gespeicherte Zeit abgleichen.

## Nachprüfung durch Claude

- Der Schutz vor Überschreiben sperrte das Speichern dauerhaft, wenn `profiles.json`, `settings.json`, eine Profildatei oder eine alte Datendatei wirklich beschädigt war (auch leer nach Stromausfall). Auf Handys wäre das nicht zu beheben gewesen. Beschädigte Dateien werden jetzt als `*.json.unreadable` beiseitegelegt, danach wird normal gespeichert. Nur vorübergehend nicht lesbare Dateien bleiben geschützt. Beim Entfernen eines Profils wird auch die beiseitegelegte `profiles.json` gelöscht.
- Die Tests `interrupted_profile_reads_…` und `corrupt_legacy_history_can_be_repaired_…` sind dafür durch `locked_profiles_and_settings_are_never_replaced_with_defaults`, `damaged_documents_are_kept_aside_and_do_not_block_saving` und `corrupt_legacy_history_keeps_the_other_data_and_a_copy` ersetzt.
