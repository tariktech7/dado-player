# Funktionsmatrix aller Versionen · Dado Player

- **Stand:** 20.12.2026 (Basis-Commit `e6c320b`, inkl. Store-Fix `4e42148`)
- **Quelle der Versionsnummern:** [`release.json`](../release.json) (`version: "1.0.1"`, `channel: "beta"`, `betaNumber: 4`; `windowsBuild: 59`, `androidBuild: 89`, `iosBuild: 82`, `tizenBuild: 63`) sowie `src/release_info.rs`, `android/app/build.gradle`, `android/google-tv/build.gradle`, `ios/Info.plist`, `windows/Store.appxmanifest`, `Releases/AKTUELL.json` und `TASKS.md`.
- **Hinweis zu den Store- und Paketständen:** `release.json` zählt den gemeinsamen Quellstand (`1.0.1 Beta 4`). Wo eingereichte oder zuletzt paketierte Artefakte eine ältere Buildnummer haben, ist das unten ausgewiesen.
- **Win Store:** Die Bewertungen zu den VLC-Korrekturen beschreiben den lokalen Quellstand nach der Einreichung. Die eingereichte Version 1.0.59 enthält diese Änderungen noch nicht. [Analyse und Prüfstand](analysen/windows-store-unterschiede.md)

## Erfasste Versionen / Varianten

| Spalte | Paket / Variante | Aktuelle Nummer | Vertriebsweg & Status (20.12.2026) |
| --- | --- | --- | --- |
| `Win GH` | Windows Portable (`Dado-Player.exe`) | `1.0.1 B4` (b59; lokal b57) | GitHub Release (kostenlos, ohne Lizenzabfrage); Verteilung der gebündelten Medienlibs offen (`docs/THIRD-PARTY-DOWNLOADS.md`) |
| `Win Store` | Windows MSIX (`windows-store`, nur VLC) | `1.0.59` (b59) | Microsoft Store (`9MTC7Z11S75B`), Übermittlung 3 in Zertifizierung (ersetzt live `1.0.56`) |
| `Android GH` | Android Mobile APK (`com.tarik.dadoplayer`) | `1.0.1 B4` (b89; lokal b88) | GitHub Release (ARM64, 7-Tage-Testzeit + DadoPay); Medienlib-Quellenprüfung offen |
| `Play Store` | Android AAB (`-PdadoPlayStore=true`) | `1.0.1` (b87 eingereicht; Quelle b89) | Google Play Alpha in Prüfung; D-U-N-S beantragt, Kaufprodukt `com.tarik.dadoplayer.unlock` danach |
| `iOS AltStore` | iOS IPA unsigniert (`com.tarik.dadoplayer`) | `1.0.1 B4` (b82) | AltStore/Sideloadly (ohne Kaufsperre, kein aktueller signierter Geräte-Build in `Releases/AKTUELL.json`) |
| `iOS Store` | iOS App Store (`--app-store`, StoreKit 2) | `1.0.1` (b82, zurückgest.) | Vorbereitet (`DadoAppStorePurchases=true`), wegen Jahresgebühr zurückgestellt |
| `Tizen` | Samsung Tizen modern (≥ 6.5, WGT) | `1.0.1 B4` (b63) | Öffentlich auf `tizen-updates` (signiert) + GitHub unsigniert; Partnerschaft in Klärung |
| `Tizen 5` | Samsung Tizen 5 legacy (5.0+, WGT) | `1.0.1 B4` (b63) | Öffentlich auf `tizen-updates` (signiert) + GitHub unsigniert |
| `Google/Fire TV` | Android/Google TV & Fire TV APK (`com.tarik.dadoplayer.tv`) | `1.0.1 B4` (b89; Amazon b87) | GitHub Release (b89/b88) + Amazon Appstore eingereicht (b87, nur Fire TV) |
| `LG webOS` | LG webOS IPK (`com.tarik.dadoplayer.lg`) | `1.0.1 B4` (b63) | GitHub Developer Mode + LG Seller Lounge QA (`1920x1080` UHD; FHD offen) |

## Legende

| Code | Bedeutung |
| --- | --- |
| `G` | Drin und funktioniert (im Quellstand / Test bestätigt) |
| `O` | Drin, hat aber Probleme, Einschränkungen oder unerwünschte Unterschiede (siehe Hinweis) |
| `R` | Fehlt, soll aber drin sein (oder in dieser Variante versehentlich außer Funktion) |
| `B` | Fehlt und soll auch nicht drin sein (bewusste Plattform-/Store-Entscheidung) |
| `?` | Nicht prüfbar (z. B. kein Hardware-/Store-Zugriff oder Build zurückgestellt; Grund im Hinweis) |

---

## 1. Wiedergabe & Player-Engines

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| libmpv-Engine | G | B | G | G | B | B | B | B | B | B | `src/playback.rs`, `src/mpv.rs`, `src/types.rs:242` (`windows-store` nutzt nur VLC); `packaging/build_store_msix.py` lässt `libmpv-2.dll` bewusst weg. |
| libVLC-Engine (eingebettet) | G | O | G | G | G | G | B | B | B | B | Win/Android: `src/platform/vlc.rs`; `Win Store` nur VLC (`4e42148`, Startpuffer 1,5 s, UA, TLS-Dialog; Filme/Serien mit echtem Anbieter noch ungetestet); iOS: MobileVLCKit (`ios/prepare_vlc.py`). |
| Apple AVPlayer / optionaler Apple-Player | B | B | B | B | G | G | B | B | B | B | `src/platform/ios/avplayer.rs`, `src/ui/mobile/settings.rs:12` (`ios_native_player`, `IosPlaybackEngine`). |
| Samsung AVPlay | B | B | B | B | B | B | G | G | B | B | `SmartTV/client/src/player.ts:257`, `SmartTV/client/src/platform.ts:3`. |
| Android Media3 (ExoPlayer) | B | B | B | B | B | B | B | B | G | B | `SmartTV/client/src/google-tv.ts` (`GoogleTvPlayback`), `android/google-tv/build.gradle:71`. |
| HTML5-Video-Wiedergabe / Fallback | B | B | B | B | B | B | G | G | G | G | `SmartTV/client/src/player.ts:217` (Auto-Fallback AVPlay/Media3 → HTML5 einmalig); LG nutzt nur HTML5 (`SmartTV/client/src/app.tsx:1690`). |
| Player-Auswahl in Einstellungen | G | B | G | G | G | G | G | G | G | G | `src/types.rs:241` (`PlayerBackend::all()` liefert bei `windows-store` nur `[Vlc]`); TV: `app.tsx:1688` (LG nur `html`). |
| Live-Format (Auto / MPEG-TS / HLS) | G | G | G | G | G | G | G | G | G | G | `src/types.rs:265` (Standard überall `ts`, „Automatisch“ nimmt auf iOS `m3u8`); TV: `app.tsx` (`liveFormat`), `api.ts` (`liveExtension`). |
| Benutzerdefinierter User-Agent | G | G | G | G | O | O | G | G | G | G | `src/platform/vlc.rs:344` (`Mozilla/5.0 (Dado-Player)` als Standard seit `4e42148`); iOS laut `src/ui/mobile/settings.rs:126` erst ab iOS 16 wirksam. |
| TLS-Zertifikatsprüfung (abschaltbar) | G | G | G | G | G | G | ? | ? | ? | ? | Native/VLC: `settings.tls_verify` (`src/platform/vlc.rs:146`, `DIALOGS` akzeptiert bei `false` wie mpv; 2 Tests in `vlc.rs:716`); TV-WebView/AVPlay steuert TLS über System-Stack. |
| Puffer-Einstellung passend zur Engine | G | G | O | O | G | G | G | G | G | G | `src/ui/settings.rs` zeigt im Store den automatischen VLC-Startpuffer bis 1,5 s. `src/platform/vlc.rs` verwendet dieselbe Obergrenze. Android-VLC `load_at` bleibt bei 1,0 s gedeckelt, `load_live` auf Android ist ungedeckelt. |
| VLC Cold-Start-Prewarm | G | G | B | B | B | B | B | B | B | B | `src/app.rs:758`, `src/platform/vlc.rs:186` (lädt LibVLC im Hintergrund, wenn `effective_player_backend() == Vlc`); `plugins.dat` im MSIX nicht wirksam (`TASKS.md`). |
| Hardware-Dekodierung (hwdec) wählbar | G | B | G | G | B | B | B | B | B | B | `src/ui/settings.rs` blendet im Store die mpv-Auswahl aus. Android-VLC erzwingt `:avcodec-hw=none` (`src/platform/vlc.rs`). |
| Video-Ausgabe / Sync / Interpolation / Deband | G | B | O | O | B | B | B | B | B | B | `src/ui/settings.rs` blendet im Store die mpv-Sektion aus. Android nutzt `deband` nur mit mpv (`src/ui/mobile/settings.rs`). |
| Ton-Optionen (WASAPI/Passthrough/Normalisieren) | G | B | O | O | B | B | B | B | B | B | `src/ui/settings.rs` blendet im Store die mpv-Sektion aus. Android führt weiterhin einzelne mpv-Tonoptionen. |
| Codec, Container und gepufferter Bereich im Desktop-Player | G | B | ? | ? | ? | ? | ? | ? | ? | ? | `src/ui/player.rs` zeigt diese Angaben mit mpv an und blendet die VLC-Platzhalter im Store aus. Diese Zeile bewertet die Windows-Desktop-Ansicht. |
| Separater Netzwerk-Timeout für Wiedergabe | G | B | ? | ? | ? | ? | ? | ? | ? | ? | `src/mpv.rs` übernimmt den Timeout für mpv. `src/ui/settings.rs` beschriftet die Store-Einstellung ausdrücklich für Katalog und EPG. Andere Plattformen wurden für diesen Vergleich nicht geprüft. |
| Bildformat (Auto / Einpassen / Ausfüllen / Strecken) | G | G | G | G | G | G | G | G | G | G | Native: `src/ui/player_desktop.rs:310`, `src/platform/vlc.rs` (`set_desktop_aspect`); TV: `SmartTV/client/src/player.ts:132`. |
| Pause / Spulen (±10 s) | G | G | G | G | G | G | G | G | G | G | `seekStepSeconds: 10` (`shared/product-policy.json`). Im Store meldet `StoreSeek` in `src/platform/vlc.rs` nur die echte Medienzeit und wartet bei verzögerter Seek-Freigabe. Der Stream muss Seek unterstützen. |
| Wiedergabetempo 1,5× (Gedrückthalten) | B | B | G | G | G | G | B | B | B | B | `src/ui/player_gestures.rs` (`Mode::Boost`), `src/platform/vlc.rs:455` (`set_speed` nur `cfg(target_os = "android")`); `docs/PLATFORM-PARITY.md:54`. |
| System-Bild-in-Bild (PiP) | B | B | G | G | G | G | B | B | B | B | Android 8+: `src/platform/android/pip.rs`, `AndroidManifest.xml:80`; iOS: `ios/Sources/DadoPlayer/PlaybackPictureInPicture.swift`. |
| Radio-Ansicht (nur Audio-Sender) | G | G | G | G | G | G | ? | ? | ? | ? | Native: `src/ui/player_desktop.rs:553` (`app.is_radio`, `draw_radio_card`); im SmartTV-Client kein gesonderter Radio-Modus gefunden. |
| Hintergrund-Audio | ? | ? | ? | ? | G | G | B | B | B | B | iOS: `UIBackgroundModes: audio` in `ios/Info.plist:59`; TV-Apps stoppen bei `document.hidden` (`player.ts`, `config.xml`: `background-support="disable"`). |
| Integriertes Testvideo (`test-video.mp4`) | B | B | B | B | B | B | G | G | G | G | `SmartTV/client/src/app.tsx:1897` („Integriertes Testvideo abspielen“ für Store-Prüfung); `src/app.rs` hat kein solches In-App-Testvideo (iOS hat `Playback.mp4` nur als Bundle-Ressource). |
| Multiview (2 oder 4 Sender) | G | G | G | G | G | G | O | O | G | O | Native: `src/ui/multiview.rs:606` (`[2, 4]`, `platform/multiview.rs`); TV: `SmartTV/client/src/multiview.tsx`. Samsung max. 2 (`avplaystore`, Tizen 7+ laut `multiview-samsung.tsx:31`, ältere zeigen 1 Bild zur Zeit über den Live-TV-Player). LG spielt nur 1 Stream gleichzeitig (`multiview.tsx:163,352`). |
| Multiview Tonwechsel ohne Rücksprung | G | G | G | G | G | G | O | O | G | B | Native/Media3 regeln Lautstärke pro Player. Samsung AVPlay hat keine Einzel-Lautstärke, `enableAudioStream` baut Pipeline um (`multiview-samsung.tsx:55`, Rücksprung-Fix in `TASKS.md`, Hardware-Abnahme S94C offen). |
| Live-Stillstanderkennung (~2 s) | G | G | G | G | G | G | G | G | G | G | `shared/product-policy.json` (`liveStallMs: 2000`), `src/playback.rs:6` (`LiveStall`), `SmartTV/client/src/multiview.tsx:74` (Samsung-Multiview 6 s / 8 s nach Tonwechsel). |

---

## 2. Live-TV

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Kategorien (Alle, Favoriten, Gruppen) | G | G | G | G | G | G | G | G | G | G | `src/ui/live.rs`, `src/ui/mobile/live.rs`, `SmartTV/client/src/app.tsx`; Reihenfolge gemäß `docs/PLATFORM-PARITY.md` (Alle → Favoriten → Gruppen). |
| Live-Vorschau 16:9 (bleibt bei Kat.-Wechsel aktiv) | G | G | G | G | G | G | G | G | G | G | `src/ui/live.rs:123` (`preview_desktop`), `SmartTV/client/src/player.ts:129`; `shared/shell-appearance.json` (`live_preview_width`). |
| Senderwechsel (↑/↓, CH+/CH−) | G | G | G | G | G | G | G | G | G | G | `src/app.rs`, `SmartTV/client/src/app.tsx`, `platform.ts:28` (`ChannelUp`/`ChannelDown`). |
| Vorheriger Sender (Taste `0`) | G | G | G | G | G | G | G | G | G | G | `src/app.rs:1411,3083` (`previous_live`, `Key::Num0`); `SmartTV/client/src/app.tsx:1141`, `platform.ts:31`. |
| Senderlogos im Player-Overlay | G | G | G | G | G | G | G | G | G | G | `src/ui/player_desktop.rs:856`, `src/platform/windows/player_overlay.rs:77` (`remember_image` in `4e42148` ergänzt — vorher fehlten Logos im Win-Software-Overlay). |
| Liste aktualisieren (Teilfehler-Erhalt) | G | G | G | G | G | G | G | G | G | G | `src/ui/desktop.rs:1268`, `src/ui/classic.rs:275`, `SmartTV/client/src/app.tsx` (`RefreshStatus`). |
| Letzten Sender beim Start öffnen (Default: aus) | G | G | G | G | G | G | G | G | G | G | `shared/product-policy.json` (`autoplayLast: false`), `src/ui/settings.rs:1357`, `SmartTV/client/src/app.tsx:638`. |

---

## 3. Filme (VOD)

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Filmkatalog & Kategorien (inkl. Favoriten) | G | G | G | G | G | G | G | G | G | G | `src/ui/vod.rs`, `src/ui/library.rs`, `src/ui/mobile/movies.rs`, `SmartTV/client/src/library.tsx`. |
| Poster-Raster mit Fokus-/Scroll-Erhalt | G | G | G | G | G | G | G | G | G | G | `src/ui/library.rs`, `SmartTV/client/src/library.tsx`, `scroll-motion.ts`. |
| Detailseite mit Plot (`get_vod_info`) | G | G | G | G | G | G | G | G | G | G | `src/client.rs`, `SmartTV/client/src/api.ts:225`. |
| Sortierung & Suche in Filmen | G | G | G | G | G | G | G | G | G | G | `src/ui/library.rs`, `SmartTV/client/src/library.tsx`, `docs/PLATFORM-PARITY.md` (Farbtasten). |
| Wiedergabeposition fortsetzen (ab 60 s) | G | G | G | G | G | G | G | G | G | G | `resumeMinimumSeconds: 60` (`shared/product-policy.json`). `StoreSeek` und `can_save_progress` erhalten die alte Marke bei unbestätigtem VLC-Resume. Verzögerung, Timeout und überholte Ziele sind in `src/platform/vlc.rs` getestet. |

---

## 4. Serien

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Serienkatalog, Staffeln & Episoden | G | G | G | G | G | G | G | G | G | G | `src/ui/series.rs`, `src/ui/library.rs`, `src/ui/mobile/series.rs`, `SmartTV/client/src/api.ts:204` (`get_series_info`). |
| Episoden-Vorschau-Standbilder (8/12/16 s) | G | B | G | G | G | G | O | O | G | O | Der Store erzeugt planmäßig keine Video-Standbilder und nutzt Anbieterbilder oder den Platzhalter in `src/ui/library.rs`. Windows Portable und Android rufen `src/episode_frame.rs` auf. iOS nutzt die Bridge. TV-Pfade stehen in `SmartTV/client/src/episode-frames.ts`. |
| Zufällige Folge (ohne Verlauf/Fortschritt) | G | G | G | G | G | G | G | G | G | G | Native: `src/ui/library.rs:276` + `app.rs:2619` (`play_untracked`); TV: `SmartTV/client/src/library.tsx:103` (`untrackedPlayback`). |
| Button „Nächste Folge“ im Player | G | G | G | G | G | G | G | G | G | G | `src/ui/player_desktop.rs:785`, `src/app.rs:3139`; `SmartTV/client/src/app.tsx:2855`. |
| Automatischer Episodenwechsel bei ≤ 60 s Rest | G | G | G | G | G | G | G | G | G | G | `shared/product-policy.json` (`resumeEndMarginSeconds: 60`), `docs/PLATFORM-PARITY.md`. |

---

## 5. EPG / Programmführer

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Xtream `get_short_epg` | G | G | G | G | G | G | G | G | G | G | Native: `src/client.rs:740`, `src/app.rs:4042` (Fallback); TV: `SmartTV/client/src/api.ts:189` (`limit=8`). |
| Xtream `get_simple_data_table` (Voll-EPG) | G | G | G | G | G | G | R | R | R | R | Native: `src/client.rs:752`, `src/app.rs:4040`; TV nutzt nur `get_short_epg` (`SmartTV/client/src/api.ts:189`). |
| XMLTV-EPG für M3U-Profile | R | R | R | R | R | R | G | G | G | G | TV: `SmartTV/client/src/xmltv.ts` (`parseXmltv`, max. 30 MB / 100 Einträge, +48 h), `app.tsx:2104`; in `src/client.rs` existiert kein XMLTV-Parser (`epg_channel_id` bleibt bei M3U leer). |
| „Jetzt“ & „Danach“ in Senderliste | G | G | G | G | G | G | G | G | G | G | `src/ui/live.rs`, `src/ui/classic.rs` (seit `1.0.1 B1`), `SmartTV/client/src/app.tsx:1494`. |
| Lokale Gerätezeit & 12/24-h-Format | G | G | G | G | G | G | G | G | G | G | `src/types.rs` (`ClockFormat`), `SmartTV/client/src/app.tsx:1669`. |
| Horizontale EPG-Zeitverschiebung (`epg_offset_hours`) | O | O | O | O | O | O | B | B | B | B | Feld `epg_offset_hours` existiert und wird beim Reset getestet (`src/app.rs:262,2100,5796`), aber in `src/ui/live.rs` ist kein Bedienelement dafür angebunden. |

---

## 6. Favoriten & Verlauf

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Favoriten getrennt (Live / Filme / Serien) | G | G | G | G | G | G | G | G | G | G | `src/ui/favorites.rs`, `src/ui/mobile/favorites.rs`, `SmartTV/client/src/app.tsx:1467`. |
| Stern-Markierung & Herz in Details | G | G | G | G | G | G | G | G | G | G | `src/ui/player_desktop.rs:706`, `SmartTV/client/src/favorite-mark.tsx`. |
| Fortsetzen-Liste (max. 150 Einträge) | G | G | G | G | G | G | G | G | G | G | `shared/product-policy.json` (`historyLimit: 150`), `src/ui/continue_watching.rs`, `src/ui/mobile/continue_watching.rs`. |
| Nur letzte Folge pro Serie in Fortsetzen | G | G | G | G | G | G | G | G | G | G | Unit-Tests in `src/types.rs:182` (`resume_history`) und `SmartTV/client/src/types.ts:51` (`resume-history.test.ts`). |
| Verlauf & Fortsetzen abschaltbar (`watchHistory`) | G | G | G | G | G | G | G | G | G | G | `src/ui/settings.rs:1306` + Test `disabling_watch_history_hides_progress_and_does_not_record_playback`; TV: `app.tsx:476,508` + UI-Test (`TASKS.md`). |
| Profil-Isolation (IDs pro Anbieter getrennt) | G | G | G | G | G | G | G | G | G | G | `src/store.rs`, `SmartTV/client/src/store.ts`; Vertrag `docs/PLATFORM-PARITY.md`. |

---

## 7. Suche

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Globale Suche (Live, Filme, Serien) | G | G | G | G | G | G | G | G | G | G | `src/ui/search.rs`, `src/ui/mobile/search.rs`, `SmartTV/client/src/app.tsx`. |
| Schnellsuche (`Strg+K`) | G | G | B | B | B | B | B | B | B | B | `src/ui/desktop.rs:1424`, `src/ui/sidebar.rs` (Befehlspalette für Desktop-Tastatur). |
| TV-Buchstaben-Suche (ohne System-IME) | B | B | G | G | B | B | G | G | G | G | Android TV: `src/app.rs:217` (`tv_search`), `src/ui/mobile/tv.rs:260`; Web-TV: `SmartTV/client/src/input.tsx`. |
| Filter in Experten-Einstellungen | G | G | G | G | G | G | B | B | B | B | `src/ui/settings.rs:1470` (`Optionen filtern`); nicht im Web-TV-Client vorhanden. |

---

## 8. Aufnahme / Catch-up / Timeshift

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Aufnahme (Recording) | B | B | B | B | B | B | B | B | B | B | Im gesamten Quellcode (`src/`, `SmartTV/client/src/`) nicht vorhanden; kein geplanter Bestandteil in `docs/PLATFORM-PARITY.md`. |
| Catch-up / TV-Archiv (`tv_archive`) | B | B | B | B | B | B | B | B | B | B | Im Quellcode nicht vorhanden (Suche nach `catch.?up`/`tv_archive` ohne Treffer). |
| Timeshift | B | B | B | B | B | B | B | B | B | B | Im Quellcode nicht vorhanden (Suche nach `timeshift` ohne Treffer). |

---

## 9. Profile, Quellen & Cloud-Sync

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Xtream-Anmeldung | G | G | G | G | G | G | G | G | G | G | `src/client.rs`, `src/ui/login.rs`, `SmartTV/client/src/api.ts`. |
| M3U-URL-Import | G | G | G | G | G | G | G | G | G | G | `src/client.rs:861`, `SmartTV/client/src/api.ts:102`. |
| Mehrere Profile, Auto-Login & Abmelden | G | G | G | G | G | G | G | G | G | G | `src/types.rs:593` (`startup_profile`, `signed_out`), `src/ui/sidebar.rs:155`, `SmartTV/client/src/types.ts:86`. |
| Dado Connect (manueller Profil-Abruf) | G | G | G | G | G | G | G | G | G | G | `src/connect.rs`, `SmartTV/client/src/connect.tsx`, `connect/worker.mjs` (Demo-Modus registriert nicht). |
| Hardware-MAC vs. private Geräte-ID | G | G | G | G | G | G | G | G | G | G | Win: `src/connect.rs:190` (`hardware_mac`); Mobile/TV: private Geräteadresse (`connect.tsx:44` nutzt `webapis.network.getMac` falls verfügbar, sonst Geräte-ID). |
| Gerätesync Favoriten & Fortschritt (Opt-in) | G | G | G | G | G | G | G | G | G | G | `src/device_sync.rs`, `SmartTV/client/src/device-sync.ts`, `sync-settings.tsx`, `connect/device-sync.mjs`. |
| Sync-QR-Code anzeigen | G | G | G | G | G | G | G | G | G | G | Native: `src/device_sync.rs:277` (`qrcodegen`); TV: `SmartTV/client/src/sync-settings.tsx:56` (`qrcode-generator`). |
| Sync-QR-Code per Kamera scannen (+ Zoom) | B | B | G | G | G | G | B | B | B | B | `src/device_sync.rs:660` (`cfg(any(android, ios))`, `!tv_device()`); Zoomregler in `SyncQrActivity.java:20` & iOS (`TASKS.md` Beta 9). |
| Companion-Proxy-Modus im Heimnetz | B | B | B | B | B | B | G | G | G | G | `SmartTV/client/src/app.tsx:1946` (`networkMode: "companion"`), `SmartTV/client/scripts/companion.mjs`; nicht in Rust nativ. |

---

## 10. Einstellungen & Sicherheit

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 13 Bereiche aus `shared/settings-sections.json` | G | O | G | O | O | O | G | G | G | G | `src/ui/settings.rs:770`: `updates` ausgeblendet bei `Win Store`/`Play Store`/`iOS Store`; `license` ausgeblendet bei `iOS AltStore` und auf Windows umbenannt zu „Unterstützen“. |
| Einfacher vs. Expertenmodus | G | G | G | G | G | G | G | G | G | G | `src/ui/settings.rs:1442` (`SettingsMode`), `SmartTV/client/src/app.tsx:1882`. |
| Schnellauswahl-Presets (Standard/Schonmodus/Qualität) | G | O | O | O | B | B | B | B | B | B | `src/ui/settings.rs:1628`; in `Win Store` (VLC) ohne Effekt auf `vo`/`interpolation`/`deband`/`hwdec`. |
| Ton-/Untertitelsprachen + ISO-Aliase | G | G | G | G | G | G | G | G | G | G | `store_language_options` in `src/platform/vlc.rs` normalisiert gespeicherte Aliase und nutzt die VLC-Auswahl beim Öffnen. Andere Pfade verwenden `shared/playback-languages.json` und `shared/language-aliases.json`. |
| Untertitel Auto Ein/Aus & Schriftgröße | G | G | G | G | G | G | G | G | G | G | Im Store verwendet `src/platform/vlc.rs` `:sub-language` für die Automatik und `--freetype-fontsize` für Textuntertitel. Bilduntertitel haben eine vom Medium vorgegebene Größe. Android-VLC setzt `sub_size` weiterhin nicht um. |
| Elternsperre (4-stellige PIN, PBKDF2) | G | G | G | G | G | G | G | G | G | G | `src/parental.rs`, `src/ui/parental.rs`, `SmartTV/client/src/parental.ts`, `docs/PARENTAL-CONTROLS.md` (100.000 Iterationen, Sperrzeit nach 5 Fehlversuchen). |
| Cache leeren | G | G | G | G | G | G | G | G | G | G | `src/ui/settings.rs:1276`, `SmartTV/client/src/app.tsx:1693` (erhält Profile, Favoriten, Verlauf & Lizenz). |
| App-Sprache (Deutsch / Englisch) | G | G | G | G | G | G | G | G | G | G | `src/ui/settings.rs:1329` (`AppLanguage`), `SmartTV/client/src/app.tsx`. |
| Farbschema (Blau / Dunkel / Hell / System) | G | G | G | G | G | G | G | G | G | G | `shared/normal-palette.json`, `src/ui/settings.rs:1335`, `SmartTV/client/src/types.ts:62` (alter `Warm`-Wert mappt auf Blau). |

---

## 11. Lizenz, Kauf & Unterstützung

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 7-Tage-Testzeit & Gerätesperre | B | B | G | O | B | G | G | G | G | G | `src/licensing.rs:41` (Win immer aus); iOS AltStore ohne Sperre; iOS Store über `trial7` (`AppStoreLicense.swift:6`). Store-Risiko bei Amazon/LG (`STORE-AMAZON.md`, `STORE-LG.md`). |
| DadoPay QR-Code & Checkout-Link | B | B | G | B | B | B | G | G | G | G | TV: `SmartTV/client/src/checkout.tsx`, `app.tsx:1876,2170,2750` (inkl. Startseiten-Hinweis ab TV-Beta 3/4); Android GH: `src/licensing.rs`. |
| In-App-Kauf (Google Play / StoreKit 2) | B | B | B | O | B | ? | B | B | B | B | Play: `src/platform/android/purchase.rs` + `build.gradle:117` (Billing 8.1.0), aber Produkt `com.tarik.dadoplayer.unlock` wartet auf D-U-N-S (`TASKS.md`). iOS: `AppStoreLicense.swift`, zurückgestellt. |
| Kostenlose Edition (ohne Lizenzabfrage) | G | G | B | B | G | B | B | B | B | B | `src/licensing.rs:41` (`!cfg!(target_os = "windows")`); iOS AltStore bis IAP ohne Sperre (`docs/PLATFORM-PARITY.md`). |
| „Buy me a coffee“ (PayPal, Tooltip ohne Namen) | G | G | B | B | B | B | B | B | B | B | `src/ui/support.rs` (PayPal-Link, Tooltip-Test `tooltip_names_no_person_or_account`), nur `cfg!(target_os = "windows")` (`sidebar.rs:102,133`, `desktop.rs:1188`, `classic.rs:260`, `settings.rs:1435`). |
| In-App-Lizenzhinweise (VLC / mpv / FFmpeg) | R | R | R | R | O | O | B | B | B | B | `TASKS.md` (Microsoft Store: „VLC-Lizenzhinweis und Quellenlink in der App ergänzen“ offen); `src/fonts.rs` zeigt nur Schriftlizenzen; Assets `VLC-Notices.txt` / `ThirdPartyNotices.txt` liegen im Paket (`docs/THIRD-PARTY-DOWNLOADS.md`), aber kein UI-Dialog für VLC/mpv/FFmpeg. |

---

## 12. Updates

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Automatische Update-Prüfung (GitHub) | G | B | G | B | G | B | G | G | O | O | `src/platform/windows/update.rs:49` (`windows-store` aus), `src/ui/settings.rs:774` (Store-Builds aus); TV: `app.tsx:1577` (auf Google TV/LG nur Hinweis auf GitHub-Download; Store-Richtlinien-Risiko!). |
| Beta-Kanal-Schalter | G | B | G | B | G | B | G | G | G | G | `src/ui/settings.rs:1417`, `SmartTV/client/src/update-client.ts:74` (`tizen-updates` vs. `tizen-updates-stable`). |
| Versionsliste & vorherige Version | G | B | G | B | G | B | G | G | O | O | `src/release_update.rs`, `src/ui/mobile/update.rs`, `SmartTV/client/src/update-client.ts:109`. Auf Google TV/LG ruft `app.tsx:1603` trotzdem `signedVersions()` (Tizen-Commits) ab (`stageUpdate` liefert dort `unavailable`). |
| Direktes Selbst-Update / Installer-Übergabe | G | B | G | B | O | B | G | G | R | R | Win Portable tauscht EXE (`update.rs`); Android startet Systeminstaller (`PlayerUpdate.java`); iOS öffnet IPA für AltStore (`mobile/update.rs:110`); Tizen lädt signiertes Web-Bundle; Google TV/LG öffnen nur GitHub-URL. |
| Store-Updates (Microsoft/Play/App Store) | B | G | B | G | B | ? | B | B | B | B | MSIX (`windows/Store.appxmanifest`), Play Store (`playStore/AndroidManifest.xml` entfernt `REQUEST_INSTALL_PACKAGES`). |
| Startprotokoll in schreibbarem Pfad | G | G | ? | ? | ? | ? | B | B | B | B | `src/platform/windows/entry.rs:309`: `Win Store` schreibt `Dado-Player-startup.log` in `%TEMP%` (seit `4e42148`, da MSIX-Ordner schreibgeschützt ist), Portable neben die EXE. |

---

## 13. Oberfläche & Barrierefreiheit

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Layout „Klassisch“ (Standard), „Modern“ & „Kino“ | G | G | G | G | G | G | G | G | G | G | `src/ui/classic.rs`, `src/ui/desktop.rs`, `src/ui/kino`, `shared/shell-appearance.json`, `SmartTV/client/src/app.tsx`, `SmartTV/client/src/cinema.tsx`. |
| Seitenleiste Hover / 700 ms Einklappen | G | G | B | B | B | B | G | G | G | G | `src/ui/sidebar.rs`, `docs/PLATFORM-PARITY.md`. |
| Querformat-Sperre & sichere Ränder (Mobile) | B | B | G | G | G | G | B | B | B | B | `AndroidManifest.xml:82` (`sensorLandscape`), `ios/Info.plist:77`, `src/ui/desktop.rs:138` (`safe_rect`). |
| Android-TV-Modus (Auto-Erkennung + Manuell) | B | B | G | G | B | B | B | B | G | B | `src/ui/mobile/tv.rs`, `src/ui/settings.rs:1343` (`TvMode::Auto/Always/Never`). |
| Virtuelle Listen & begrenzte Bild-Uploads | G | G | G | G | G | G | G | G | G | G | `SmartTV/client/src/virtual-channels.tsx`, `scroll-motion.ts`; native Bild-Pipeline (`docs/PLATFORM-PARITY.md`). |
| Statische Glasoptik & reduzierte Bewegung | G | G | G | G | G | G | G | G | G | G | `SmartTV/client/src/navigation-motion.ts`, `style.css` (ohne `backdrop-filter` seit Beta 11). |

---

## 14. Fernbedienung, Tastatur & Gesten

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 4-Wege-Fokus & Zonen-Gedächtnis | G | G | G | G | G | G | G | G | G | G | `src/ui/mobile/focus.rs`, `SmartTV/client/src/platform.ts:154`. |
| Farbtasten (F1–F4 / Rot-Grün-Gelb-Blau) | G | G | G | G | B | B | G | G | G | G | `src/app.rs:1354`, `src/ui/desktop.rs:724–803`, `src/ui/player_desktop.rs:233`; TV: `platform.ts:19`, `app.tsx:86`. |
| Medien-Tasten (Play/Pause/Stop/RW/FF) | G | G | G | G | B | B | G | G | G | G | `SmartTV/client/src/platform.ts:23` (`registerKeys`). |
| Zurück-Taste / LG `platformBack` | G | G | G | G | G | G | G | G | G | G | `SmartTV/client/src/platform.ts:11,112` (LG: `keyCode 461`, Startseite direkt zu Home via `PalmSystem.platformBack` seit 18.12., Test in `TASKS.md`). |
| Touch-Gesten (Doppeltipp ±10 s, Wisch, Helligkeit/Lautst.) | B | B | G | G | G | G | B | B | B | B | `src/ui/player_gestures.rs` (`TAP_WINDOW`, `HOLD_DELAY`, `Mode::Vertical/Horizontal/Boost`); `docs/PLATFORM-PARITY.md:54`. |
| Bildschirmschoner-Sperre bei Wiedergabe | ? | ? | ? | ? | ? | ? | O | O | G | B | TV: `SmartTV/client/src/platform.ts:51` (`AppCommon.setScreenSaver`, Retry 3×; Google TV Bridge). Samsung-Hardwareprüfung bei Multiview offen (`TASKS.md`). |

---

## 15. Store-, Paket- & Hardware-Abnahme

| Funktion | Win GH | Win Store | Android GH | Play Store | iOS AltStore | iOS Store | Tizen | Tizen 5 | Google/Fire TV | LG webOS | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Hardware-Abnahme (echtes Gerät) | G | O | ? | ? | ? | ? | O | ? | ? | G | LG am 18.12. auf echtem TV getestet (`STORE-LG.md`); Win `1.0.59` lokal <2 s Senderstart, Filme/Serien mit echtem Anbieter offen (`TASKS.md`); Samsung S94C Multiview/Tonwechsel offen; Android/iOS/Google TV physisch offen. |
| Store-Zertifizierung / Signatur | G | O | G | O | R | B | O | O | O | O | `Win Store` Übermittlung 3 in Zertifizierung; `Play Store` Alpha in Prüfung; `Amazon` Submitted (b87); `LG` QA Request (nur UHD); `iOS AltStore` unsigniert; `Tizen` Partnerschaft in Klärung, öffentliche WGTs unsigniert. |
| Quellcode-/Lizenzprüfung Medienlibs | R | O | R | R | G | G | G | G | G | G | `docs/THIRD-PARTY-DOWNLOADS.md`: `libmpv-2.dll` (Win GH) & `mpv-android`/FFmpeg-GPL (Android) offen; `Win Store` ohne libmpv, aber In-App-VLC-Hinweis fehlt; iOS hat `ThirdPartyNotices.txt`. |

---

## Zusammenfassung kritischer Befunde

Die Store-Korrekturen im lokalen Quellstand sind in der [Analyse](analysen/windows-store-unterschiede.md) dokumentiert. Die folgenden Befunde bleiben offen.
1. **`R` · In-App-Lizenzhinweis für VLC/mpv/FFmpeg fehlt (`src/fonts.rs`, `TASKS.md`).** Für Win GH und Android Mobile fehlt außerdem die korrespondierende Quellcode-Dokumentation (`docs/THIRD-PARTY-DOWNLOADS.md`).
2. **`R` · XMLTV-EPG fehlt in Rust nativ, `get_simple_data_table` fehlt im TV-Client.** Native Apps laden kein XMLTV für M3U (`src/client.rs`). TV-Apps nutzen kein `get_simple_data_table` (`SmartTV/client/src/api.ts:189`).
3. **`O` · `epg_offset_hours` ohne UI-Steuerung (`src/app.rs:262`).** Der Zustand ist getestet und in `src/ui/live.rs` ohne Bedienoption.
7. **`O` · `signedVersions()` läuft auch auf Google TV & LG (`SmartTV/client/src/app.tsx:1603`):** Tizen-Commit-Einträge können in der Versionsliste erscheinen, obwohl `stageUpdate` dort kein `dadoTvBoot` hat.
8. **`O` · Store-Richtlinien-Risiko bei Amazon/LG (`docs/plans/STORE-AMAZON.md`, `STORE-LG.md`):** Externe DadoPay-Freischaltung und GitHub-Updatehinweise können in den laufenden QA-Prüfungen beanstandet werden.
