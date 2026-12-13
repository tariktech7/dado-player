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

Dado Player ist ein IPTV-Player für deine eigenen **M3U-Playlists** und **Xtream-Codes**. Live-TV, Filme und Serien liegen in einer Bibliothek, die sich mit Maus, Touch oder Fernbedienung bedienen lässt.

> [!NOTE]
> Dado Player enthält keine Sender, Filme oder Zugänge. Du brauchst eine eigene Quelle, die du nutzen darfst.

## Download

Gemeinsamer Download für Windows, Android, iOS, Samsung Tizen, Google TV und LG webOS: [**1.0.0 Beta 10**](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.10).

| Gerät | Paket | Installation |
| --- | --- | --- |
| **Windows** | [Dado-Player.exe](https://github.com/tariktech7/dado-player/releases/download/v1.0.0-beta.10/Dado-Player.exe) | Herunterladen und direkt starten |
| **Android** ab 7.0 | [Dado-Player-arm64-debug.apk](https://github.com/tariktech7/dado-player/releases/download/v1.0.0-beta.10/Dado-Player-arm64-debug.apk) | APK auf dem Handy oder Tablet öffnen |
| **Google TV, Android TV, Fire TV** ab Android 5.1 | [Dado-Player-Google-TV.apk](https://github.com/tariktech7/dado-player/releases/download/v1.0.0-beta.10/Dado-Player-Google-TV.apk) | APK auf dem Fernseher oder Stick installieren. [Anleitung](docs/BUILD.md#google-tv-und-android-tv) |
| **iPhone und iPad** ab iOS 15 | [AltStore-Quelle](https://raw.githubusercontent.com/tariktech7/dado-player/altstore/altstore.json) oder [IPA](https://github.com/tariktech7/dado-player/releases/download/v1.0.0-beta.10/Dado-Player-unsigned.ipa) | In AltStore Classic unter **Sources → +** die Adresse der Quelle hinzufügen |
| **Samsung** ab Tizen 6.5 | [WGT für Tizen](https://github.com/tariktech7/dado-player/releases/download/v1.0.0-beta.10/Dado-Player-Tizen-1.0.0-unsigned.wgt) | Mit eigenem Samsung-Zertifikat signieren. [Anleitung](SmartTV/client/README.md#signierung-und-installation) |
| **Samsung** ab Tizen 5.0 (2019) | [WGT für Tizen 5](https://github.com/tariktech7/dado-player/releases/download/v1.0.0-beta.10/Dado-Player-Tizen5-1.0.0-unsigned.wgt) | Mit eigenem Samsung-Zertifikat signieren. [Anleitung](SmartTV/client/README.md#signierung-und-installation) |
| **LG** ab webOS 5.0 | [Dado-Player-LG-TV.ipk](https://github.com/tariktech7/dado-player/releases/download/v1.0.0-beta.10/Dado-Player-LG-TV.ipk) | Im Developer Mode installieren. [Anleitung](SmartTV/webos/README.md) |

Lieber ohne Beta? Die letzte stabile Version steht unter [Latest Release](https://github.com/tariktech7/dado-player/releases/latest). Installierte Apps finden neue Versionen unter **Einstellungen → App-Updates**.

Windows, Android und die TV-Apps lassen sich sieben Tage kostenlos testen. Danach wird das Gerät freigeschaltet. Die iOS-App läuft derzeit ohne Gerätesperre. Fragen zur Freischaltung beantwortet [dado7player@gmail.com](mailto:dado7player@gmail.com).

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
      Zwei oder vier Sender gleichzeitig, der Ton folgt dem ausgewählten Fenster. Samsung zeigt zwei Fenster, LG spielt jeweils den gewählten Sender.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/filme.webp" alt="Filmkatalog mit Postern und Kategorien">
      <h3>Filme</h3>
      Poster-Katalog mit Suche, Sortierung und Favoriten. Angefangene Filme laufen dort weiter, wo du aufgehört hast.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/serie.webp" alt="Serienseite mit Staffeln und Folgen">
      <h3>Serien</h3>
      Staffeln und Folgen auf einer eigenen Seite, mit nächster Folge und Zufallswiedergabe.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/klassisch.webp" alt="Klassische Oberfläche mit großen Kacheln">
      <h3>Klassische Oberfläche</h3>
      Große Kacheln, die vom Sofa aus gut lesbar sind. Das ist die Standardansicht.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/startseite.webp" alt="Moderne Startseite mit Fortsetzen und aktuellen Programmen der Favoriten">
      <h3>Moderne Oberfläche</h3>
      Seitenleiste, Weiterschauen und das laufende Programm deiner Favoriten auf einen Blick.
    </td>
  </tr>
</table>

Außerdem dabei:

- **Gerätesync:** Favoriten und Wiedergabefortschritt per QR-Code oder Kurzcode zwischen deinen Geräten abgleichen. Die Funktion ist freiwillig, Zugangsdaten werden dabei nicht übertragen.
- **Elternsperre:** Einzelne Sender, Filme und Serien mit einer PIN schützen. [Mehr dazu](docs/PARENTAL-CONTROLS.md)
- **Profile:** Mehrere Anbieter mit getrennten Favoriten und eigenem Verlauf.
- **Ton und Untertitel:** Bevorzugte Sprachen festlegen und Spuren während der Wiedergabe wechseln.
- **Dado Connect:** Anbieterprofile im Browser eingeben und ans Gerät schicken. [Mehr dazu](connect/README.md)

<sub>Die Bilder zeigen die TV-Oberfläche mit erfundenen Sendern, Titeln und Postern.</sub>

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

## Bibliotheken

Die Wiedergabe nutzt unter anderem mpv, FFmpeg und VLC. Versionen, Quellen und Lizenztexte stehen unter [Bibliotheken in den Downloads](docs/THIRD-PARTY-DOWNLOADS.md).
