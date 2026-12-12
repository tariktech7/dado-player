# Dado Player

Ein IPTV-Player für eigene M3U-Playlists und Xtream-Codes. Live-TV, Filme und Serien bleiben in einer Bibliothek organisiert.

Gemeinsamer Download für Windows, Android, iOS, Samsung Tizen, Google TV und LG webOS: [**1.0.0 Beta 2**](https://github.com/tariktech7/dado-player/releases/tag/v1.0.0-beta.2).

![Dado Player im Demo-Modus mit den Bereichen Live-TV, Filme und Serien](docs/screenshots/dashboard.png)

## Downloads

| Plattform | Paket und Einrichtung |
| --- | --- |
| Windows | `Dado-Player.exe` herunterladen und direkt starten. |
| Android | `Dado-Player-arm64-debug.apk` herunterladen und über Android installieren. |
| Google TV / Android TV / Fire TV Stick | `Dado-Player-Google-TV.apk` auf dem Fernseher oder TV-Stick installieren. Das TV-Paket ist für 32- und 64-Bit-Fire-OS ab Android API 22 ausgelegt. Die App erscheint als **Dado Player TV** und verwendet dieselbe Oberfläche wie auf Samsung. [TV-Build und Installation](docs/BUILD.md#google-tv-und-android-tv) |
| iOS | Die [Dado-Quelle für AltStore Classic](https://raw.githubusercontent.com/tariktech7/dado-player/altstore/altstore.json) unter **Sources → +** hinzufügen. Alternativ die IPA aus dem Release herunterladen. [iOS-Anleitung](ios/README.md) |
| LG webOS | `Dado-Player-LG-TV.ipk` als Entwicklungsbuild im Developer Mode installieren. [LG-Anleitung](SmartTV/webos/README.md) |
| Samsung Tizen | Das WGT für dein Modell herunterladen und mit deinem Samsung-Entwicklerzertifikat signieren. Eine installierte App prüft unter **Einstellungen → App-Updates** den TV-Kanal. [Samsung-Anleitung](SmartTV/client/README.md) |

## Funktionen

- **Live-TV** mit Senderliste, Favoriten und Programmübersicht, sofern der Anbieter EPG-Daten liefert.
- **Filme und Serien** mit eigenen Detailseiten, Staffel- und Folgenwahl sowie zufälliger Folgenwiedergabe.
- **Profile und Wiedergabeverlauf** mit separat abschaltbarer Funktion „Fortsetzen“ und PIN-geschützter Elternsperre.
- **Klassische und moderne Oberfläche** für Maus, Touch oder Fernbedienung, je nach Plattform.

![Einstellungsübersicht in der modernen Ansicht von Dado Player](docs/screenshots/settings.png)

*Die Screenshots stammen aus dem TV-Demo-Modus. Für die Wiedergabe werden eigene Quellen benötigt.*

## Dokumentation

- [Build, Paketierung und Updates](docs/BUILD.md)
- [Bibliotheken und Quellen der Downloads](docs/THIRD-PARTY-DOWNLOADS.md)
- [Plattformen und Funktionsumfang](docs/PLATFORM-PARITY.md)
- [Elternsperre](docs/PARENTAL-CONTROLS.md)
- [Dado Connect](connect/README.md)
- [Änderungen je Version](https://github.com/tariktech7/dado-player/releases)
