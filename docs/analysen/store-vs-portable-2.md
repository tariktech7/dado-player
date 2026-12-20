# Vergleich Windows Portable vs. Microsoft Store (Stand vor 1.0.61)

- **Stand:** 20.12.2026 (Basis-Commit `4879fc9`, `release.json`: `1.0.1 Beta 4`, `windowsBuild: 60`, inkl. Angleicher-Commit `7481f2a`)
- **Feature-Hinweis:** Der Microsoft-Store-Build nutzt das Cargo-Feature `windows-store` (`Cargo.toml:25`), **nicht** `store`. Alle Prüfungen beziehen sich auf `windows-store` (nur LibVLC 3.0.24) gegenüber dem Standard-Windows-Build (mpv Standard, VLC optional).
- **Quellen:** `docs/FUNKTIONSMATRIX.md`, `docs/analysen/windows-store-unterschiede.md`, `windows/Store.appxmanifest`, `src/client.rs`, `src/store.rs`, `src/app.rs`, `src/mpv.rs`, `src/platform/vlc.rs`, `src/platform/multiview.rs`, `src/ui/multiview.rs`, `src/ui/library.rs`, `src/ui/player.rs`, `src/ui/settings.rs`, `src/platform/windows/*`.
- **Umfang:** Reine Analyse (kein Code geändert).

---

## 1. Fehler 1 · Ursache: Filme und Serien laden bei manchen Nutzern nicht korrekt

### Vorab-Ausschluss: `Store.appxmanifest` und Feature-Gating

1. **Netzwerk-Capabilities sind nicht die Ursache:** `windows/Store.appxmanifest:30–32` deklariert ausschließlich `<rescap:Capability Name="runFullTrust" />`. Eine Full-Trust-MSIX-Anwendung läuft auf Medium-Integrity-Ebene **außerhalb eines AppContainers** — laut Microsoft-Dokumentation sind ausgehende Internet- und LAN-Verbindungen ohne `internetClient` bzw. `privateNetworkClientServer` erlaubt. (Ergänzen von `internetClient` schadet für Audits nicht, behebt den Fehler aber nicht.)
2. **Kein `windows-store`-Sonderpfad beim Abruf:** `src/client.rs` enthält **keine** `windows-store`-Bedingung; `src/store.rs` verzweigt nur bei `episode_preview_path` (`src/store.rs:77`). `src/ui/library.rs` verzweigt nur bei den Episoden-Standbildern (`src/ui/library.rs:1330–1336`). Katalog-, Kategorie- und Episoden-HTTP-Abruf sind im Quelltext identisch.

### Wahrscheinlichste Ursachen (absteigend nach Wahrscheinlichkeit)

1. **Gesamt-Timeout von nur 20 s + paralleler Vollabruf (`src/types.rs:511`, `src/client.rs:8–15, 418–422`)**
   - `default_timeout()` beträgt **20 s** (`src/types.rs:511`). `http_client` setzt `.timeout(Duration::from_secs(timeout_s.max(5)))` (`src/client.rs:10`) als **Gesamt-Deadline inklusive komplettem Body-Download**, nicht nur für Connect/Read.
   - `xtream_load_library` feuert in Welle 2 **`get_live_streams`, `get_vod_streams` und `get_series` gleichzeitig** per `tokio::join!` (`src/client.rs:418–422`).
   - Große `get_vod_streams`- / `get_series`-JSONs (10–80 MB) überschreiten bei langsamen Panels 20 s oder sprengen das Verbindungslimit (1–2 gleichzeitige Anfragen → HTTP 429/503/Abbruch), während die kleinere Senderliste (`get_live_streams`) durchkommt.
   - **Warum es im Store häufiger auffällt:** MSIX virtualisiert `%APPDATA%` (`ProjectDirs::from("com", "Tarik", "Dado-Player")` in `src/store.rs:45`). Portable- und Store-Installation teilen **keine** `settings.json` — wer in Portable das Timeout erhöht hat, startet im Store wieder frisch mit `20 s`.

2. **Fehlender `User-Agent` und fehlende TLS-Toleranz im API-Client (`src/client.rs:8–15`)**
   - `http_client()` setzt **keinen `User-Agent`** (Cloudflare/WAF-Panels blockieren Anfragen ohne Browser-UA mit 403/HTML) und nutzt `rustls-tls` (`Cargo.toml:31`) **ohne** `danger_accept_invalid_certs`, obwohl `settings.tls_verify` standardmäßig `false` ist (`src/types.rs:556`).
   - Folge: Bei `https://`-Panels mit selbstsigniertem Zertifikat schlägt bereits `xtream_login` bzw. `api_json` fehl; bei Panels mit UA-Filter scheitern insbesondere größere VOD-/Serien-Endpunkte.

3. **Strenge JSON-Deserialisierung & fehlende Feld-Fallbacks (`src/client.rs:344–370, 492–526, 538–541, 616–664`)**
   - `SeriesInfo.episodes` ist starr `HashMap<String, Vec<EpInfo>>` (`src/client.rs:540`). Panels, die `"episodes": []` (JSON-Array) oder `null` zurückgeben, schlagen komplett fehl (`„unerwartetes Format“`) und landen dauerhaft in `series_failed` (`src/app.rs:2003, 4147`).
   - `MovieX` und `SeriesX` prüfen `stream_type` **case-sensitiv** (`src/client.rs:492, 516`), im Gegensatz zu `toLowerCase()` im TV-Client (`SmartTV/client/src/api.ts:140`).
   - `SeriesX` hat keinen `stream_icon`-Fallback für `cover` (`src/client.rs:520`) und keinen `last_modified`-Fallback für `added` (`src/client.rs:519`), anders als `SmartTV/client/src/api.ts:145, 151`.
   - `get_vod_info` fehlt in `src/client.rs` komplett (TV hat `api.ts:225`) — Filmdetails/Plot bleiben leer, wenn `get_vod_streams` keinen `plot` mitliefert.
   - `episodes.truncate(MAX_DETAIL_ROWS)` (`src/app.rs:19, 1984`) kappt Serien mit > 2.000 Episoden stillschweigend.
   - Beim Öffnen von `catalog_issues` verwirft `collect_area` (`src/client.rs:119–144`) den Fehler in eine Liste und liefert leere `Vec::default()`.

4. **Fehlerbanner auf den Ansichten Filme & Serien nicht sichtbar (`src/ui/home.rs:204`, `src/ui/mod.rs:233–245`)**
   - `ui::catalog_banner` wird **nur in `src/ui/home.rs:204`** aufgerufen — weder in `src/ui/library.rs` (Filme/Serien) noch in `src/ui/vod.rs`/`src/ui/series.rs` noch in `src/ui/classic.rs`.
   - Zusätzlich zeigt `catalog_banner` auf dem Desktop (`src/ui/mod.rs:235`) nur `catalog_issue_summary()` (Bereichsnamen wie „Filmliste“), **nicht** den konkreten Fehler (`issue.message` / HTTP-Status / `elapsed_ms`). Nutzer sehen schlicht leere Listen ohne Hinweis.

5. **Zusätzliche Store-/VLC-Risiken beim *Abspielen* von Filmen/Serien**
   - `xtream_login` (`src/client.rs:282–296`) wechselt bei HTTP-API automatisch auf `https://<host>:<https_port>`. Während mpv `tls-verify=no` synchron setzt, beantwortet VLC 3 (`src/platform/vlc.rs:240–254`) selbstsignierte Zertifikate über einen **abgespaltenen Thread** (`reply_dialog` spawnt `vlc-dialog`), was bei Redirects oder doppelten Zertifikatsabfragen fragil sein kann.
   - `src/platform/vlc.rs:480` deckelt `:network-caching` auf **1.500 ms** auch für VOD/MKV-Dateien und setzt kein `:http-reconnect`.

### Konkreter Fix-Vorschlag (Fehler 1)

1. `src/client.rs:8–15`: Separates `connect_timeout(10s)` + `read_timeout(timeout_s)` statt hartem Gesamt-Timeout (oder Gesamt-Timeout ≥ 60–120 s für große Kataloge), `User-Agent: Mozilla/5.0 (Dado-Player)` setzen (konfigurierbar aus `settings.user_agent`) und `!settings.tls_verify` via `danger_accept_invalid_certs(true)` an `reqwest` durchreichen (sowie `tls_verify` an `load_profile`/`xtream_series_info` übergeben).
2. `src/client.rs:418–422`: `get_live_streams`, `get_vod_streams`, `get_series` **sequenziell** (oder mit Retry bei 429/Timeout/Connect-Reset) abrufen, um Panel-Verbindungslimits nicht auszulösen.
3. `src/client.rs:538–541`: `SeriesInfo.episodes` tolerant gegen `null`, JSON-Array (`[]` oder Liste von Folgen mit `season`-Feld) und Objekte deserialisieren; `stream_type` per `to_ascii_lowercase()` vergleichen (`src/client.rs:492, 516`); `SeriesX`-Fallbacks `stream_icon`/`last_modified` ergänzen; optional `get_vod_info` für Filmdetails nachrüsten.
4. `src/ui/library.rs` & `src/ui/mod.rs:233`: `ui::catalog_banner` auch in den Filme-/Serien-Ansichten anzeigen und `issue.message` (ohne URL/Passwort) + HTTP-Code einblenden, damit betroffene Nutzer die Ursache direkt sehen.
5. `src/platform/windows/entry.rs:309`: Anonyme Katalog-Diagnose (Bereich, Dauer, HTTP-Code, JSON-Fehlerart, Anzahl Einträge — **ohne** URL/Zugangsdaten) im Store-Startprotokoll (`%TEMP%\Dado-Player-startup.log`) mitschreiben.

---

## 2. Fehler 2 · Multiview-Ton (nur Analyse)

### Wie es in der portablen Version (mpv) funktioniert

- `src/platform/multiview.rs:57` erzeugt pro Kachel eine eigene `libmpv`-Instanz in einem eigenen Child-HWND (`VideoSurface`).
- `src/ui/multiview.rs:150–164` (`audio()`) ruft `player.volume(0)` für die bisherige und `player.volume(app.volume)` für die neu gewählte Kachel auf.
- `src/mpv.rs:478–481` sendet `["set", "volume", "0"]`. Das steuert **mpvs interne Software-Lautstärke** innerhalb der jeweiligen Instanz — die Windows-WASAPI-Session bleibt unangetastet auf 100 %. Stumme Kacheln sind tatsächlich lautlos.

### Warum in der Store-Version (VLC) alle Töne gleichzeitig laufen

1. **Hauptursache — geteilte Windows-WASAPI-Audio-Session (`mmdevice`) in LibVLC 3:**
   - `src/platform/vlc.rs:321–329` (`instance_args()`) setzt **kein `--aout`**. Standard von LibVLC 3 auf Windows ist **`mmdevice` (WASAPI)**.
   - Windows gruppiert alle Audio-Streams derselben Prozess-ID (PID) in **eine gemeinsame Audio-Session (`ISimpleAudioVolume`)** — auch wenn jede Kachel eine eigene `libvlc_instance_t` und `libvlc_media_player_t` anlegt (`src/platform/vlc.rs:381–386`).
   - Unter `mmdevice` schreibt `libvlc_audio_set_volume` (`src/platform/vlc.rs:157, 568`) auf die geteilte Prozess-Session statt auf den einzelnen Player-Stream. Sobald `Tile 1` auf `app.volume` gesetzt wird, werden **alle** laufenden VLC-Kacheln hörbar (bzw. überschreibt der letzte `set_volume`-Aufruf die Lautstärke aller Kacheln).
   - `libvlc_audio_set_mute` ist in `api!{}` (`src/platform/vlc.rs:135–172`) nicht einmal geladen (und kann bei `mmdevice` dasselbe Session-Problem zeigen).

2. **Sekundärfehler beim Timing in `src/platform/vlc.rs` & `src/ui/multiview.rs`:**
   - `src/platform/multiview.rs:58` ruft `playback.set_volume(0)` **vor** `load_at()` (`multiview.rs:61`) auf. Gibt `libvlc_audio_set_volume` vor Erstellung des Audio-Outputs `0` zurück, leert `apply_volume()` (`src/platform/vlc.rs:568–570`) `pending_volume` und setzt die Lautstärke nie wieder nach.
   - `apply_volume()` läuft nur in `position()` (`src/platform/vlc.rs:583, 605`).
   - `src/ui/multiview.rs:168` (`install()`) ruft beim Einfügen **jeder** neuen Kachel automatisch `self.audio(slot, app.volume)` auf — die zweite Kachel reißt damit sofort die geteilte Lautstärke wieder hoch (wobei `src/ui/multiview.rs:150` die alte Kachel auf `0` stellt, was durch `mmdevice` wirkungslos bleibt).

### Konkrete Fix-Optionen (für GPT)

- **Option A (kleinste Änderung, sofort prüfen):** In `src/platform/vlc.rs` für Multiview-Instanzen `--aout=directsound` (oder `--aout=waveout`) testen, da DirectSound-Puffer eine vom Prozess unabhängige Lautstärke haben. Prüfen auf Gerätewechsel und Windows-10/11-Stabilität.
- **Option B (saubere Audio-Abschaltung im Prozess):** Für stumme Kacheln `libvlc_audio_set_track(ptr, -1)` (oder `:no-audio` beim Öffnen) nutzen. **Vorsicht:** Beim Umschalten des Tons auf einen bereits laufenden Stream kann `set_audio_track` in VLC kurz puffern/aussetzen — Latenz messen!
- **Option C (architektonisch 100 % isoliert):** Eigenes Software-Gain-Audio (`--aout=amem` + eigener Mischer/Callback) oder ein separater kleiner Player-Hilfsprozess pro Multiview-Kachel (eigene PID = eigene WASAPI-Session).
- **Zusätzlich (unabhängig von A/B/C):** In `src/platform/vlc.rs:568` `set_volume` auch nach `play()` / bei erstem Audio-Output sauber durchsetzen (nicht blind vor `play()` verwerfen) und optional in `src/ui/multiview.rs` prüfen, ob `install()` beim Öffnen einer zweiten Kachel den Ton wirklich wechseln soll.

---

## 3. Vollständiger Funktionsvergleich: Portable vs. Store (Stand `4879fc9`)

| Funktion | Portable (Standard / mpv) | Store (`windows-store` / VLC) | gleich? | Fix / Anmerkung |
| --- | --- | --- | --- | --- |
| Start / Grafik-Dispatcher | `entry.rs:36`: DX12 → Vulkan → OpenGL je Kindprozess; prüft `libmpv-2.dll` (`entry.rs:83`). | Identischer Dispatcher; überspringt `libmpv`-Prüfung (`entry.rs:83`). | Ja (gewollt) | Keine Änderung nötig. |
| Startprotokoll | `Dado-Player-startup.log` neben EXE (`entry.rs:312`). | `Dado-Player-startup.log` in `%TEMP%` (`entry.rs:309`), da MSIX schreibgeschützt. | Ja (gewollt) | Katalog-Diagnose ohne Zugangsdaten ergänzen. |
| Daten-/Profilordner | `%APPDATA%\Tarik\Dado-Player\config` (`store.rs:45`). | MSIX-virtualisiertes AppData (getrennt von Portable). | Nein (MSIX) | Bewusstes Paketverhalten; Standard-Timeout (`20 s`) verschärft Fehler 1 beim Frischstart. |
| Player-Backend-Auswahl | `PlayerBackend::all()` liefert `[Mpv, Vlc]` (`types.rs:245`); Standard `Mpv`. | Nur `[Vlc]` (`types.rs:242`); `effective_player_backend()` erzwingt `Vlc` (`types.rs:581`). | Nein (gewollt) | Keine Änderung nötig. |
| VLC Cold-Start-Prewarm | Nur wenn Nutzer VLC wählt (`app.rs:758`, `vlc.rs:186`). | Immer beim Start (`app.rs:758`), da ~360 Plugins sonst >20 s beim ersten Sender brauchen. | Ja (gewollt) | Keine Änderung nötig. |
| User-Agent (Playback) | Standard `Mozilla/5.0 (Dado-Player)` (`mpv.rs:290`). | Identisch als `:http-user-agent=...` (`vlc.rs:455`). | Ja | Prüfen, ob Redirects den UA behalten. |
| User-Agent (Katalog-API) | `reqwest` ohne eigenen UA (`client.rs:8`). | Identisch ohne eigenen UA (`client.rs:8`). | Nein (beide kaputt) | Fix Fehler 1: UA in `http_client()` setzen. |
| TLS-Prüfung (Playback) | Synchron `tls-verify=no` (`mpv.rs:90`). | Asynchroner `vlc-dialog`-Thread (`vlc.rs:240–254`) bei `tls_verify == false`. | Teilweise | Auf Redirects & doppelte Zertifikatsabfrage testen; ggf. Log-Zähler bei Ablehnung. |
| TLS-Prüfung (Katalog-API) | `rustls-tls` prüft **immer** streng (`client.rs:8`, `Cargo.toml:31`). | Identisch streng (`client.rs:8`). | Nein (beide kaputt) | Fix Fehler 1: `danger_accept_invalid_certs(!settings.tls_verify)` durchreichen. |
| Startpuffer / Read-ahead | `cache_secs` (5–180 s, Default 45 s) für mpv (`mpv.rs:265`). | Hart auf **1,5 s** gedeckelt (`vlc.rs:15, 480`); UI zeigt seit `7481f2a` das Limit (`settings.rs:1764`). | Nein (gewollt) | Für langsame VOD-Quellen testen, ob 1,5 s Startpuffer + `:http-reconnect` reicht. |
| Netzwerk-Timeout | Gilt für mpv-Playback (`mpv.rs:266`) **und** Katalog/EPG (`client.rs:10`). | Gilt **nur** für Katalog/EPG; UI entsprechend umbeschriftet (`settings.rs:1782`). | Nein (teilweise) | VLC-Timeout (`:http-timeout` / eigenes Watchdog-Handling) prüfen; Default für Katalog erhöhen. |
| Seek & Fortsetzen (Resume) | mpv `seek absolute` + liest reale Position (`mpv.rs:468`). | `StoreSeek` (`vlc.rs:35–82`, seit `7481f2a`): sperrt Speichern bis Position bestätigt (±1 s, 10 s Timeout). | Ja (besser als 1.0.59) | Bei sehr trägen/nicht-seekbaren VODs mit echtem Anbieter abnehmen. |
| Automatische Ton- & Untertitelsprache | Rust `preferred_track()` über `track_list_json` mit `lang` (`app.rs:1307`). | Übergibt `:audio-language` & `:sub-language` direkt an VLC (`vlc.rs:85–104`, seit `7481f2a`). | Teilweise | Prüfen: Bei `subtitles_enabled=true` setzt `vlc.rs:98` `<code>,any` (wie Portable-Fallback `first()`). Bei fehlendem VLC-`lang` in JSON bleibt die Anzeige im Menü rein titel-basiert (`vlc.rs:743`). |
| Untertitel-Schriftgröße | `sub-font-size` (`mpv.rs:270`, live). | `--freetype-fontsize` (`vlc.rs:107, 371`, seit `7481f2a`; Hinweis „Textuntertitel“ `settings.rs:1413`). | Ja (Text-Subs) | Bei Wechsel muss Player neu erstellt werden (erledigt der Desktop-Pfad). |
| Bild- & Ton-Expertenoptionen | Presets, `hwdec`, `vo`, `video_sync`, `interpolation`, `deband`, WASAPI, Passthrough, Normalisieren (`settings.rs:1632–1750`). | Seit `7481f2a` komplett ausgeblendet (`settings.rs:1632–1750`). | Nein (gewollt) | Keine Änderung nötig (evtl. später VLC-eigene Hardware-/Normalisierungs-Optionen prüfen). |
| Codec-/Container- & Pufferbalken-Anzeige | Zeigt Video-/Audio-Codec, Container & `demuxer-cache-time` (`player.rs:346, 518, 571`). | Seit `7481f2a` auf Auflösung + FPS reduziert; kein Pufferbalken (`vlc.rs:688–700`). | Nein (gewollt) | Optional später `libvlc_media_tracks_get` auslesen für echte Codec-/Sprach-Metadaten. |
| Episoden-Vorschau-Standbilder | Generiert per `mpv::episode_frame` (`app.rs:3830`, `src/episode_frame.rs`). | Seit `7481f2a` ausgekoppelt (`library.rs:1330–1336`); nutzt Anbieterbild `e.preview` oder Platzhalter. | Nein (gewollt) | Optional später Frame-Extraktor ohne mpv ergänzen, falls gewünscht. |
| Multiview-Untertitel | `disable_sub()` (`multiview.rs:60`). | Zusätzlich `subtitles_enabled: false` (`multiview.rs:50–54`, seit `7481f2a`). | Ja | Beide zeigen keine Untertitel im Multiview. |
| Multiview-Ton | mpv-Software-Volume je Instanz (`mpv.rs:478`) → nur 1 Kachel hörbar. | `libvlc_audio_set_volume` über geteilte WASAPI-`mmdevice`-Session (`vlc.rs:157, 568`) → **alle Töne gleichzeitig**. | **Nein (Fehler 2)** | **P0:** Fix durch GPT (`--aout=directsound`, `set_audio_track(-1)`, `amem` oder Hilfsprozess). |
| Multiview-Klick & Resize | `VideoSurface` + `set_video_size` (no-op bei mpv). | `VideoSurface` + `set_video_size` für Stretch/Fill-Aspect (`vlc.rs:647`, `multiview.rs:132`). | Ja | Nach Multiview-Ton-Fix erneut testen. |
| Bildformat (Auto/Fit/Fill/Stretch) | mpv-Aspect/Pan-Scan. | VLC `aspect`/`crop` (`vlc.rs:652–676`). | Ja | Mit 4:3/21:9-Streams im Store gegenprüfen. |
| Live-Stillstanderkennung (2 s) | `LiveStall` (`playback.rs:6`). | Identisch (`playback.rs:6`). | Ja | Keine Änderung nötig. |
| Senderlogos im Player-Overlay | `player_overlay.rs:77` (`remember_image`, seit `4e42148`). | Identisch. | Ja | Im installierten MSIX sichtprüfen. |
| Filme/Serien Katalog & Details | `client.rs` (20 s Timeout, parallel, streng, kein UA/TLS-Bypass, kein `get_vod_info`). | Identisch (`client.rs`). | Ja (Fehler 1 in beiden) | **P0:** Fix Fehler 1 in `src/client.rs` & `src/ui/library.rs` / `src/ui/mod.rs`. |
| EPG (`get_simple_data_table` / `get_short_epg`) | `app.rs:4040`, `client.rs:740–765` (kein XMLTV). | Identisch. | Ja | XMLTV-Parser für M3U bleibt plattformübergreifende Lücke. |
| Favoriten, Fortsetzen, Verlauf | `store.rs`, `app.rs` (150 Einträge, abschaltbar). | Identisch (Store zusätzlich `can_save_progress()`-Schutz in `app.rs:1273`). | Ja | Keine Änderung nötig. |
| Suche, Elternsperre, Dado Connect, Gerätesync | Identische Rust-Module (`search.rs`, `parental.rs`, `connect.rs`, `device_sync.rs`). | Identisch. | Ja | Keine Änderung nötig. |
| Updates (Auto-Update / Beta / Rollback) | GitHub-Selbst-Update in `settings.rs:784` & `windows/update.rs:49`. | Komplett ausgeblendet (`settings.rs:784`, `windows/update.rs:49`). | **Nein (gewünscht in 1.0.61)** | Geplant in `TASKS.md` (GPT): Microsoft Store `StoreContext` Auto-Update mit Schalter „automatisch / manuell“. |
| Lizenz & „Buy me a coffee“ | Kostenlos (`licensing.rs:41`), PayPal-Button ohne Namen im Tooltip (`support.rs`). | Identisch. | Ja | Keine Änderung nötig. |
| In-App-Lizenzhinweise (VLC/mpv/FFmpeg) | `src/fonts.rs` zeigt nur Schriftlizenzen; kein UI-Dialog für mpv/VLC. | `VLC-COPYING.txt`/`VLC-Notices.txt` im MSIX, aber kein UI-Dialog. | Nein (beide offen) | **P2:** Lizenzhinweis + Quellenlink im Menü ergänzen. |

---

## 4. Priorisierte Fix-Liste

| Prio | Bereich | Datei:Zeile | Konkrete Maßnahme |
| --- | --- | --- | --- |
| **P0** | Filme/Serien-Abruf | `src/client.rs:8–15`, `src/types.rs:511` | `http_client`: `User-Agent` setzen, `connect_timeout` von Body-Download trennen, Default-Timeout anheben, `danger_accept_invalid_certs(!settings.tls_verify)` übergeben. |
| **P0** | Filme/Serien-Abruf | `src/client.rs:418–422` | Große Endpunkte (`get_live_streams`, `get_vod_streams`, `get_series`) sequenziell oder mit Retry abrufen statt 3× parallel. |
| **P0** | Multiview-Ton (Store/VLC) | `src/platform/vlc.rs:157, 321, 561–571`, `src/platform/multiview.rs:58` | Geteilte Windows-`mmdevice`-Audio-Session umgehen (`--aout=directsound` testen oder `libvlc_audio_set_track(-1)` / `amem` / Hilfsprozess); `pending_volume` erst nach `play()` als angewendet werten. |
| **P1** | Serien-Parsing & Fallbacks | `src/client.rs:492, 516–526, 538–541` | `SeriesInfo.episodes` tolerant gegen `[]`/`null`/Objekt; `stream_type` case-insensitive; `SeriesX`-Fallbacks `stream_icon`/`last_modified`; `get_vod_info` für Filmdetails ergänzen. |
| **P1** | Fehler-Sichtbarkeit | `src/ui/library.rs`, `src/ui/mod.rs:233–245`, `src/platform/windows/entry.rs:309` | `catalog_banner` auch in Filme/Serien anzeigen inkl. `issue.message` (credential-frei) und anonymer Katalog-Diagnose im `%TEMP%`-Log. |
| **P1** | Store-Auto-Update | `src/platform/windows/update.rs:49`, `src/ui/settings.rs:784` | Wie in `TASKS.md` geplant: Microsoft-Store-Updateprüfung mit Schalter „automatisch / manuell“ (separater GPT-Punkt). |
| **P2** | VLC-Metadaten & TLS | `src/platform/vlc.rs:240–254, 480, 688–743` | TLS-Dialog-Pfad mit Redirects/doppelter Rückfrage testen; `:http-reconnect` prüfen; optional `libvlc_media_tracks_get` für `lang` & Codecs. |
| **P2** | In-App-Lizenzhinweise | `src/fonts.rs`, `src/ui/settings.rs` | VLC- (Store) bzw. mpv-/FFmpeg-Lizenzhinweis + Quellenlink in den Einstellungen anzeigen. |
| **P3** | `Store.appxmanifest` (Audit) | `windows/Store.appxmanifest:30–32` | Optional `<Capability Name="internetClient" />` ergänzen (funktional bei `runFullTrust` nicht nötig, erhöht aber Klarheit). |
| **P3** | Episoden-Standbilder & XMLTV | `src/ui/library.rs:1330`, `src/client.rs` | Optional Frame-Extraktion ohne mpv im Store sowie XMLTV-EPG-Parser für M3U auf allen nativen Plattformen. |
