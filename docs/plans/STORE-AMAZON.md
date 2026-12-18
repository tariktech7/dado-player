# Amazon Appstore · Fire TV

Stand 18.12.2026. Erste Einreichung mit der normalen Version: 7 Tage Testzeit, danach Freischaltung über DadoPay. Lehnt Amazon das ab, folgt eine kostenlose Store-Variante wie bei Windows (Entscheidung Tarik, 18.12.).

## Dateien

Lokal unter `Releases/Tests/Dado-Store/Amazon/` (nicht in Git):

| Datei | Zweck |
| --- | --- |
| `Dado-Player-Fire-TV-1.0.1-beta2.apk` | APK aus dem GitHub-Release `v1.0.1-beta.2`, Paket `com.tarik.dadoplayer.tv`, versionCode 87, minSdk 22, nicht debuggbar |
| `icon-512.png`, `icon-114.png` | Große und kleine App-Icons |
| `firetv-icon-1280x720.png` | Fire-TV-App-Symbol, Inhalt innerhalb der Schutzzone 882 × 448 |
| `firetv-background-1920x1080.png` | Fire-TV-Hintergrund, Motiv rechts |
| `screenshot-01…05-*.png` | 1920 × 1080, erfundene Demo-Bibliothek. Erzeugt mit `node SmartTV/client/scripts/store-screenshots.mjs <Ordner>` |

## Konsole

1. Kostenloses Entwicklerkonto unter https://developer.amazon.com/apps-and-games anlegen (Tarik). Firmenname Dado IT Solutions, Steuer- und Auszahlungsdaten mit USt-IdNr.
2. **App hinzufügen → Android → Fire TV**. Paketname `com.tarik.dadoplayer.tv`.
3. Zielgeräte: nur Fire TV. Tablets und Smartphones abwählen, die App ist für die Fernbedienung gebaut.
4. Kategorie: Video · Medienplayer. Preis: kostenlos (In-App-Freischaltung extern, siehe Prüfhinweise).
5. Inhaltsbewertung: keine eigenen Inhalte, Nutzer spielen eigene Quellen ab. Keine Werbung, keine Standortdaten. Datenschutz: https://dadoplayer.netlify.app/de/datenschutz/

## Store-Text Deutsch

**Titel:** Dado Player

**Kurzbeschreibung:** Spiele deine eigenen M3U-Playlists und Xtream-Quellen auf Fire TV ab: Live-TV mit Programmführer, Filme und Serien.

**Beschreibung:**
Mit Dado Player spielst du Live-TV, Filme und Serien aus deinen eigenen Quellen ab. Die Oberfläche ist für die Fernbedienung gebaut: große Schrift, klare Kategorien und schnelles Umschalten.

Lege Favoriten an und sieh im Programmführer, was gerade läuft, sofern dein Anbieter Programmdaten liefert. Mit aktiviertem Wiedergabeverlauf setzt du Filme und Folgen an der gespeicherten Stelle fort. Mehrere Profile, Elternsperre und eine optionale Synchronisierung mit gekoppelten Geräten sind dabei.

Du brauchst eine eigene M3U-Playlist oder einen Xtream-Zugang, den du verwenden darfst. Dado Player enthält keine Sender und verkauft keine Inhaltsabonnements. Die ersten 7 Tage sind kostenlos.

**Merkmale:**
- Eigene M3U-Playlists und Xtream-Quellen
- Live-TV mit Programmführer, Filme und Serien
- Weiterschauen an der gespeicherten Stelle
- Favoriten, mehrere Profile und Elternsperre
- Für die Fernbedienung gebaut

## Store text English

**Title:** Dado Player

**Short description:** Play your own M3U playlists and Xtream sources on Fire TV: live TV with programme guide, films and series.

**Description:**
Use Dado Player to watch live TV, films and series from your own sources. The interface is built for the remote: large text, clear categories and fast zapping.

Save favourites and check what is on when your provider supplies programme data. Enable watch history to pick up films and episodes where you left off. Multiple profiles, parental controls and optional sync with paired devices are included.

Bring an M3U playlist or Xtream account you have permission to use. Dado Player does not include channels or sell content subscriptions. The first 7 days are free.

**Features:**
- Your own M3U playlists and Xtream sources
- Live TV with programme guide, films and series
- Resume where you left off
- Favourites, multiple profiles and parental controls
- Built for the remote

## Prüfhinweise (Testing instructions, English)

Dado Player is a media player for the user's own M3U or Xtream sources. It ships no content.

1. Start the app and press "7 Tage kostenlos testen" (start 7-day free trial). All features are unlocked during the trial; no account or payment is needed.
2. To check playback without a provider, open Settings → Advanced and press "Integriertes Testvideo abspielen" (play built-in test video).
3. To check the library, add an M3U profile with the review playlist below. It lists public test streams that may be played freely.
4. Live TV: pick a channel, the preview starts on the right, OK opens full screen, Back returns.
5. After the trial, the app can be unlocked once via the developer's website (QR code in Settings → License). This is optional for review.
6. The interface language can be switched to English in Settings → General.

Review playlist (M3U profile, no login): https://dadoplayer.netlify.app/review/dado-review.m3u
It contains four public HLS test streams: one live test stream, Apple's Bip-Bop test pattern, Big Buck Bunny and Tears of Steel (both CC BY 3.0).

## Offen

- [x] Entwicklerkonto angelegt (Tarik, 18.12.). Hinweis: Das Small Business Accelerator Program (80 % statt 70 % bei Amazon-Zahlungen) nimmt nur Apps auf, die bis 31.12.2026 veröffentlicht sind.
- [x] Prüf-Playlist nach Tariks Ja live: https://dadoplayer.netlify.app/review/dado-review.m3u (vier öffentliche HLS-Teststreams, CORS offen).
- [x] Konsole ausgefüllt und APK hochgeladen (18.12.). Offen: Exportbestätigung und Absenden nach Tariks Ja. Löschlink: https://dado-connect.dado-licensing.workers.dev/privacy (nur Deutsch).
- [ ] Englische Datenschutzseite beschreibt bisher nur die Website, nicht Lizenzdienst, Sync und Dado Connect. Vor einer Rückfrage von Amazon ergänzen.
- [ ] Am echten Fire TV kurz prüfen: Start, Fernbedienung, Testvideo, Testzeit.
- [ ] Risiko: Amazon verlangt für digitale Freischaltungen normalerweise Amazon IAP. Außerdem verweist die App bei neuen Versionen auf GitHub-Downloads und lädt signierte Web-Updates. Bei Ablehnung die kostenlose Store-Variante bauen: ohne Testzeit, ohne Freischaltung, ohne Selbst-Update.
