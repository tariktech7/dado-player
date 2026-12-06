# Bibliotheken in den Dado-Player-Downloads

Stand 6. Dezember 2026 für [Release 0.8.7.5](https://github.com/tariktech7/dado-player/releases/tag/v0.8.7.5). Die untersuchten Windows-, Android- und iOS-Pakete stimmen mit den veröffentlichten SHA-256-Prüfsummen überein.

| Paket | Nachgewiesene Bestandteile | Lizenztext und Quellbezug |
| --- | --- | --- |
| Windows Portable | `libmpv-2.dll`, Version `v0.41.0-1421-ga687796d9`, SHA-256 `b7e85132a1383540b190cbc166e5eaacd00c9163da5f3a745292670e801df819`. Das Paket enthält außerdem VideoLAN VLC 3.0.24 mit `VLC-COPYING.txt` und `VLC-Notices.txt`. | [mpv-Quellrevision](https://github.com/mpv-player/mpv/tree/a687796d9d0efded1787d497167facd462b8f2ee), [mpv-Lizenzhinweise dieser Revision](https://github.com/mpv-player/mpv/blob/a687796d9d0efded1787d497167facd462b8f2ee/Copyright), [VideoLAN-Archive für 3.0.24](https://download.videolan.org/vlc/3.0.24/). Der genaue Windows-Build von mpv einschließlich FFmpeg und weiterer Bibliotheken bleibt zuzuordnen. |
| Android APK | `lib/arm64-v8a/libmpv.so`, Version `v0.41.0-1049-g0b7ed670f`, SHA-256 `03d2d02db0451cebf4da2648188df7b2502005c6409fad1841b1d2b91ca8a814`. Die Android-Buildkonfiguration verwendet die ARM64-Dateien aus mpv-android 2026-09-17. Im Paket stehen außerdem Lizenzhinweise für LibVLC 3.6.5. | [Upstream-Build und Abhängigkeiten](https://github.com/mpv-android/mpv-android/releases/tag/2026-09-17), [Buildskripte](https://github.com/mpv-android/mpv-android/tree/fdf74f6830c47dbaa8a22ac79726e8303f1db5af/buildscripts), [mpv-Quellrevision](https://github.com/mpv-player/mpv/tree/0b7ed670f7c353dd3dd4f8ae0fc788a181a15aa6), [FFmpeg-Quellrevision](https://github.com/FFmpeg/FFmpeg/tree/094a2f8a2a5e7fa64736e067de224ce28fdf5979), [LibVLC-Artefakt](https://repo.maven.apache.org/maven2/org/videolan/android/libvlc-all/3.6.5/). Das [FFmpeg-Buildskript](https://github.com/mpv-android/mpv-android/blob/fdf74f6830c47dbaa8a22ac79726e8303f1db5af/buildscripts/scripts/ffmpeg.sh) aktiviert im Upstream-Build GPL und Version 3. |
| iOS IPA | MobileVLCKit 3.7.3 als dynamisches Framework. Die IPA enthält `VLCKit-COPYING.txt` und `ThirdPartyNotices.txt`. | [Lizenz- und Quellenhinweise im Paket](../ios/Resources/ThirdPartyNotices.txt) mit den Quellrevisionen für VLCKit und VLC und Angaben zum Austausch des Frameworks. |

Für Fragen zu den Quellständen und zu Lizenztexten ist [dado7player@gmail.com](mailto:dado7player@gmail.com) erreichbar.

Für Android wurden `libmpv.so`, die ausgelieferten FFmpeg-Bibliotheken und `libc++_shared.so` zusätzlich mit dem offiziellen ARM64-Paket von mpv-android 2026-09-17 verglichen. Alle neun verglichenen Dateien sind bytegleich. Die GPL-Buildoption von FFmpeg betrifft damit genau die veröffentlichte Android-Medienkette.

## Vor der nächsten Veröffentlichung von Windows oder Android

- Für Windows die Herkunft der konkreten DLL, die Buildkonfiguration und die korrespondierenden Quellen aller eingebundenen Medienbibliotheken nachweisen. Die mpv-Revision allein reicht dafür nicht.
- Für Android die GPL-Pflichten des tatsächlich ausgelieferten Builds klären. Der geprüfte Android-Download enthält die VLC-Hinweise. Ein eigener mpv-/FFmpeg-Hinweis und ein vollständiger Nachweis zum Quellangebot wurden im Paket nicht gefunden. Je nach Vertriebsmodell kommen ein GPL-konformer Vertrieb oder ein Austausch gegen überprüfbar kompatibel gebaute Komponenten infrage. Die Lizenzierung von Dado Player und die erforderlichen Quellen für das Gesamtpaket müssen vor dieser Entscheidung geklärt sein.
- Für die gewählte Variante die erforderlichen Lizenztexte, korrespondierenden Quellen und Buildinformationen zusammen mit den passenden Paketversionen bereitstellen. Die [FFmpeg-Lizenzhinweise](https://ffmpeg.org/legal.html) erläutern die Folgen der Build-Optionen.
