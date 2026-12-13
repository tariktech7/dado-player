# Dado Player bauen und veröffentlichen

`release.json` ist die gemeinsame Versionsquelle für Windows, Android, Google TV, iOS, Samsung und LG webOS. Nach Änderungen synchronisiert `python scripts/release_version.py` die Plattformdateien. `python scripts/release_version.py --check` prüft, ob sie übereinstimmen. Befehle in dieser Übersicht laufen aus dem Projektordner.

| Plattform | Build oder Paketierung | Details |
| --- | --- | --- |
| Windows | `./windows/package.ps1` | Erstellt die Portable `Releases/Dado-Player.exe`. Für einen isolierten Build ohne Portable `./windows/build.ps1` verwenden. |
| Android | `bash android/build.sh` | Benötigt JDK, Android SDK, NDK und cargo-ndk. Das Skript prüft die APK-Signatur. |
| Google TV | `./android/build-tv.ps1` | Erzeugt `Releases/Dado-Player-Google-TV.apk` aus dem aktuellen TV-Webclient. Benötigt Node.js, JDK 17 und Android SDK 34. |
| iOS | `bash ios/build.sh --ipa` | Erzeugt die IPA zur nachträglichen Gerätesignierung. [Build und Tests für iOS](../ios/README.md) |
| LG webOS | `npm run package --prefix SmartTV/webos` | Verpackt den modernen TV-Client als IPK. [LG-Build](../SmartTV/webos/README.md) |
| Samsung Tizen | `./SmartTV/client/build.ps1` | Das WGT braucht für die Installation eine passende TV-Signatur. [Samsung-Profile und Entwicklungsrichtlinien](../SmartTV/README.md) |

Windows, Android und iOS teilen den Rust-Kern in `src/`. Tizen, Tizen 5, Google TV und LG webOS teilen den Web-TV-Client in `SmartTV/client/`. Gemeinsame UI-Einstellungen liegen in `shared/`. Funktionsumfang und Plattformunterschiede stehen im [Plattformabgleich](PLATFORM-PARITY.md).

## Google TV und Android TV

Die APK läuft auf Google TV oder Android TV mit Android 5.1 (API 22) und neuer sowie aktuellem Android System WebView. Mit zwei getrennten App-IDs können die mobile APK und **Dado Player TV** parallel installiert werden. Die TV-App nutzt Media3 für Live-TV, Filme und Serien.

- Installiere `Dado-Player-Google-TV.apk` mit einem APK-Installer auf dem TV. Für ein am PC verbundenes Testgerät geht es auch mit `adb install -r Releases/Dado-Player-Google-TV.apk`.
- Entwickler können mit `./android/build-tv.ps1 -Configuration Debug` ein APK für den Emulator erzeugen. CI baut das Verteilungspaket mit `-Configuration Release -Unsigned`. Der Release-Ablauf signiert es lokal und prüft Paket-ID, TV-Manifest, ZIP-Ausrichtung, Versionsnummer, Debug-Status und das Zertifikat der Vorversion.
- **Einstellungen → App-Updates** lädt signierte, kompatible Aktualisierungen des TV-Webclients. Änderungen am Android-Host werden als neue TV-APK installiert.

## LG webOS

Das IPK verwendet das bereits gebaute moderne TV-Bundle. Der [LG-Build](../SmartTV/webos/README.md) beschreibt Paketierung, Bytevergleich und Installation im Developer Mode.

## Veröffentlichung

1. In `release.json` die Versions- und Buildnummern der betroffenen Ziele aktualisieren, synchronisieren und die Pakete bauen.
2. `python packaging/organize_releases.py` ausführen. Die kanonischen Namen, Größen und SHA-256-Werte stehen lokal in `Releases/AKTUELL.json`.
3. Die Pakete mit den dort angegebenen Asset-Namen veröffentlichen. Betas erhalten eigene nummerierte Vorab-Releases. Stabile Versionen wie `v0.8.2` erscheinen als reguläre Releases.
4. Stabile TV-Web-Updates für beide Kompatibilitätsprofile signieren und über `npm run publish:update -- <Verzeichnis>` aus `SmartTV/client/` veröffentlichen. Das Skript prüft Signaturen und Buildnummern und aktualisiert den Branch `tizen-updates`. Die WGTs und die Google-TV-APK dienen der Geräteinstallation.

Für eine reine TV-Beta baut `python scripts/release_beta.py build-tv` die beiden WGTs, LG-IPK, signierte Google-TV-APK und die TV-Updatebundles. Alternativ baut `prepare-tv` die lokalen TV-Pakete und Updatebundles. `collect-tv` signiert anschließend das Release-APK vom passenden CI-Lauf und erstellt den Index. `python scripts/release_beta.py publish-tv <Notizen.md>` verifiziert und veröffentlicht diesen Umfang als Vorabrelease. Stabile Veröffentlichungen behalten den vollständigen Paketumfang.

Die App-Updates verwenden den öffentlichen GitHub-Zugriff ohne Token. Unter Windows ersetzt die Portable das geprüfte Paket am ursprünglichen Ort und sichert die vorangegangene Datei als `.previous`. Android übergibt ein neueres APK an den Systeminstaller. Beim Wiederherstellen speichert Android ein geprüftes älteres APK, da der Systeminstaller Downgrades blockiert. iOS bereitet die geprüfte IPA für die Installation über die Gerätesignierung vor. Windows kann optional per `./windows/package.ps1 -SigningThumbprint <Thumbprint>` mit einem lokal verfügbaren Codesignaturzertifikat signiert werden.

Zugangsdaten, private Schlüssel und gerätespezifische Signierprofile lokal halten. [Lizenzverwaltung](../licensing/README.md) · [Entwicklungsrichtlinien](../AGENTS.md)
