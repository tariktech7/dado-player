<p align="center">
  <a href="https://dadoplayer.netlify.app/"><img src="docs/screenshots/banner.webp" width="100%" alt="Dado Player. Dein Programm. Dein Player. Live-TV, Multiview und Filmkatalog in der TV-Oberfläche."></a>
</p>

<p align="center">
  <a href="https://github.com/tariktech7/dado-player/releases"><img src="https://img.shields.io/github/v/release/tariktech7/dado-player?include_prereleases&label=Version&color=25689f&labelColor=12283f" alt="Neueste Version"></a>
  <img src="https://img.shields.io/badge/Windows-12283f" alt="Windows">
  <img src="https://img.shields.io/badge/Android-12283f" alt="Android">
  <img src="https://img.shields.io/badge/iOS-12283f" alt="iOS">
  <img src="https://img.shields.io/badge/Google_TV_·_Fire_TV-12283f" alt="Google TV und Fire TV">
  <img src="https://img.shields.io/badge/Samsung_Tizen-12283f" alt="Samsung Tizen">
  <img src="https://img.shields.io/badge/LG_webOS-12283f" alt="LG webOS">
</p>

<p align="center">
  <a href="#download"><b>Download</b></a> ·
  <a href="#funktionen"><b>Funktionen</b></a> ·
  <a href="#loslegen"><b>Loslegen</b></a> ·
  <a href="docs/README.md"><b>Dokumentation</b></a> ·
  <a href="https://dadoplayer.netlify.app/"><b>Website</b></a>
</p>

Dado Player ist ein IPTV-Player für deine eigenen **M3U-Playlists** und **Xtream-Codes**. Live-TV, Filme, Serien und Sport liegen in einer Bibliothek, die sich mit Maus, Touch oder Fernbedienung bedienen lässt — auf Deutsch, Englisch, Türkisch, Französisch und Italienisch.

> [!NOTE]
> Dado Player enthält keine Sender, Filme oder Zugänge. Du brauchst eine eigene Quelle, die du nutzen darfst.

## Download

Aktuelle TV-Pakete für Samsung Tizen, Google TV und LG webOS: [**1.0.9**](https://github.com/tariktech7/dado-player/releases/tag/v1.0.9).

| Gerät | Paket | Installation |
| --- | --- | --- |
| **Windows** | [Microsoft Store](https://apps.microsoft.com/detail/9MTC7Z11S75B) oder [Dado-Player.exe](https://github.com/tariktech7/dado-player/releases/latest/download/Dado-Player.exe) | Im Store installieren oder direkt starten |
| **Android** ab 7.0 | [Google Play](https://play.google.com/store/apps/details?id=com.tarik.dadoplayer) oder [Dado-Player-arm64-debug.apk](https://github.com/tariktech7/dado-player/releases/latest/download/Dado-Player-arm64-debug.apk) | Im Play Store installieren oder APK öffnen |
| **Google TV, Android TV, Fire TV** ab Android 5.1 | [Dado-Player-Google-TV.apk](https://github.com/tariktech7/dado-player/releases/download/v1.0.9/Dado-Player-Google-TV.apk) | APK auf dem Fernseher oder Stick installieren. [Anleitung](docs/BUILD.md#google-tv-und-android-tv) |
| **iPhone und iPad** ab iOS 15 | [AltStore-Quelle](https://raw.githubusercontent.com/tariktech7/dado-player/altstore/altstore.json) oder [IPA](https://github.com/tariktech7/dado-player/releases/latest/download/Dado-Player-unsigned.ipa) | In AltStore Classic unter **Sources → +** die Adresse der Quelle hinzufügen |
| **Samsung** ab Tizen 6.5 | [WGT für Tizen](https://github.com/tariktech7/dado-player/releases/download/v1.0.9/Dado-Player-Tizen-1.0.9-unsigned.wgt) | Mit eigenem Samsung-Zertifikat signieren. [Anleitung](SmartTV/client/README.md#signierung-und-installation) |
| **Samsung** ab Tizen 5.0 (2019) | [WGT für Tizen 5](https://github.com/tariktech7/dado-player/releases/download/v1.0.9/Dado-Player-Tizen5-1.0.9-unsigned.wgt) | Mit eigenem Samsung-Zertifikat signieren. [Anleitung](SmartTV/client/README.md#signierung-und-installation) |
| **LG** ab webOS 5.0 | [Dado-Player-LG-TV.ipk](https://github.com/tariktech7/dado-player/releases/download/v1.0.9/Dado-Player-LG-TV.ipk) | Im Developer Mode installieren. [Anleitung](SmartTV/webos/README.md) |

Die neueste stabile Version steht immer unter [Latest Release](https://github.com/tariktech7/dado-player/releases/latest). Installierte Apps finden neue Versionen unter **Einstellungen → App-Updates**.

Dado Player für Windows ist kostenlos. Android und die TV-Apps lassen sich sieben Tage kostenlos testen. Danach wird das Gerät freigeschaltet. Die iOS-App läuft derzeit ohne Gerätesperre. Fragen zur Freischaltung beantwortet [dado7player@gmail.com](mailto:dado7player@gmail.com).

## Funktionen

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/live-tv.webp" alt="Live-TV mit Kategorien, Senderliste und laufender Vorschau">
      <h3>Live-TV mit Vorschau</h3>
      Kategorien, Sender und Vorschau nebeneinander. Jede Zeile zeigt, was jetzt und danach läuft, sofern dein Anbieter EPG-Daten liefert.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/multiview.webp" alt="Multiview mit vier gleichzeitig laufenden Sendern">
      <h3>Multiview</h3>
      Zwei oder vier Sender gleichzeitig, der Ton folgt dem ausgewählten Fenster. Samsung zeigt zwei Fenster (bis Baujahr 2021 geräteabhängig), LG spielt jeweils den gewählten Sender.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/filme.webp" alt="Filmkatalog mit Postern und Kategorien">
      <h3>Filme</h3>
      Poster-Katalog mit Suche, Sortierung, Favoriten und neuer Detailseite mit Szenenbild (bis 4K), Trailer im eigenen Player (bis 1080p, Englisch von IMDb), Bewertung und Besetzung.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/serie.webp" alt="Neue Serienseite mit Bewertung, Trailer-Knopf, Besetzung, Staffeln und Folgen">
      <h3>Serien</h3>
      Eigene Serienseite mit Szenenbild, Trailer, IMDb-Bewertung, Besetzung mit Fotos, Staffeln, Folgen-Vorschaubildern (oder großer Folgennummer), nächster Folge und Zufallswiedergabe.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/klassisch.webp" alt="Klassische Oberfläche in Dunkel mit großen Kacheln für Live-TV, Filme und Serien">
      <h3>Klassische Oberfläche</h3>
      Große Kacheln mit Verlaufsfarben in <b>Dunkel</b> sowie dem neuen Farbschema <b>Schwarz</b> und <b>Hell</b>. Standardansicht.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/startseite.webp" alt="Moderne Startseite mit Fortsetzen und aktuellen Programmen der Favoriten">
      <h3>Moderne Oberfläche</h3>
      Seitenleiste, Weiterschauen mit echtem Szenenbild und das laufende Programm deiner Favoriten auf einen Blick.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/kino.webp" alt="Oberfläche Kino mit großer Titelbühne und Weiterschauen">
      <h3>Oberfläche „Kino“</h3>
      Dritte Oberfläche mit Titelbühne sowie den Reihen „Gerade beliebt“ und „Top 10 auf IMDb“, passend zu dem, was dein Anbieter hat.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/sport.webp" alt="Sport-Übersicht mit Jetzt, Demnächst-Countdown und Spieltagen">
      <h3>Sport-Übersicht</h3>
      „Jetzt“ für laufende Spiele, „Demnächst“ mit Countdown bis zum Anpfiff und weitere Spieltage mit Spielplan-Anstoßzeiten, Liga-Filter je Profil und nach Sprache sortierten Sendern.
    </td>
  </tr>
</table>

Außerdem dabei:

- **Gerätesync:** Favoriten und Wiedergabefortschritt per QR-Code oder Kurzcode zwischen deinen Geräten abgleichen. Die Funktion ist freiwillig, Zugangsdaten werden dabei nicht übertragen.
- **Elternsperre:** Einzelne Sender, Filme und Serien mit einer PIN schützen. [Mehr dazu](docs/PARENTAL-CONTROLS.md)
- **Profile:** Mehrere Anbieter mit getrennten Favoriten, eigenem Verlauf und eigenen Liga-Filtern.
- **Ton und Untertitel:** Bevorzugte Sprachen festlegen und Spuren während der Wiedergabe wechseln.
- **Fünf Sprachen:** Deutsch, English, Türkçe, Français und Italiano.
- **Dado Connect:** Anbieterprofile im Browser eingeben und ans Gerät schicken. [Mehr dazu](connect/README.md)

<sub>Die Bilder zeigen Dado Player (Windows- und TV-Oberfläche) mit erfundenen Sendern, Titeln, Spielen und Postern.</sub>

## Loslegen

1. Lade das Paket für dein Gerät herunter und installiere es.
2. Trage deine M3U-Adresse oder deine Xtream-Zugangsdaten ein.
3. Wähle einen Sender, einen Film oder eine Serie.

Etwas funktioniert nicht? [Melde den Fehler](https://github.com/tariktech7/dado-player/issues/new/choose). Bitte veröffentliche dabei keine Zugangsdaten, Playlist-Adressen oder Geräte-IDs.

## Technik

Zwei gemeinsame Clients versorgen alle Plattformen. Windows, Android und iOS teilen einen Rust-Kern, die Fernseher eine Web-App.

```mermaid
flowchart LR
    quelle[M3U oder Xtream] --> rust["Rust und egui<br/>src"]
    quelle --> web["TypeScript und Preact<br/>SmartTV/client"]
    rust --> windows[Windows]
    rust --> android[Android]
    rust --> ios[iOS]
    web --> samsung[Samsung Tizen]
    web --> google[Google TV und Fire TV]
    web --> lg[LG webOS]
```

| Ordner | Inhalt |
| --- | --- |
| [`src/`](src) | Rust-Kern und Oberfläche für Windows, Android und iOS |
| [`SmartTV/`](SmartTV) | Web-Client für Samsung, Google TV und LG |
| [`android/`](android) · [`ios/`](ios) · [`windows/`](windows) | Native Hosts, Paketierung und Signierung |
| [`shared/`](shared) | Gemeinsame Farben, Maße, Menüs und Produktwerte |
| [`connect/`](connect) · [`licensing/`](licensing) | Cloudflare-Dienste für Profilversand, Gerätesync und Freischaltung |
| [`scripts/`](scripts) · [`packaging/`](packaging) | Versionierung, Release-Prüfung und Entwicklerhilfen |

Wie du die Pakete selbst baust, steht in der [Bauanleitung](docs/BUILD.md). Alle weiteren Dokumente findest du in der [Übersicht](docs/README.md).

## Bibliotheken und Datenschutz

Die Wiedergabe nutzt unter anderem mpv, FFmpeg und VLC. Versionen, Quellen und Lizenztexte stehen unter [Bibliotheken in den Downloads](docs/THIRD-PARTY-DOWNLOADS.md).

Beim Öffnen eines Films oder einer Serie fragt Dado Player über Dado Connect mit der TMDB-Nummer (sonst mit Titel, Jahr und Darstellern) nach fehlenden IMDb-Angaben, Bewertungen, Vorschaubildern und Trailern. Bilder und Trailer werden direkt von dort geladen. Die Ranglisten in „Kino“ werden ohne Angaben über dich abgerufen.
