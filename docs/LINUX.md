# Dado Player unter Linux

Dado Player für Linux (`x86_64`) ist kostenlos und ohne Lizenzprüfung nutzbar. Die Wiedergabe nutzt das systemeigene `libmpv` (nicht im Paket enthalten).

## Voraussetzungen

Getestete bzw. unterstützte Zielsysteme: **Ubuntu 24.04**, **Debian 13** (sowie Ubuntu 22.04 und Debian 12 über `libmpv2 | libmpv1`). Für andere Distributionen steht ein portables `.tar.gz`-Archiv bereit.

## Installation

### Option 1: `.deb` (Ubuntu / Debian)

```bash
sudo apt update
sudo apt install ./dado-player_*_amd64.deb
```

`apt` installiert alle benötigten Systembibliotheken automatisch mit (u. a. `libmpv2 | libmpv1`, X11/XShape, `libxkbcommon-x11-0`, OpenGL/EGL). Danach erscheint **Dado Player** im Anwendungsmenü oder lässt sich per Terminal mit `dado-player` starten.

### Option 2: Portables `.tar.gz` (Fedora, Arch, openSUSE u. a.)

1. Benötigte Systembibliotheken installieren:
   - **Fedora:** `sudo dnf install mpv-libs libX11 libX11-xcb libXext libxkbcommon libxkbcommon-x11 libXcursor libXi libXrandr mesa-libGL mesa-libEGL`
   - **Arch Linux:** `sudo pacman -S mpv libx11 libxext libxkbcommon libxkbcommon-x11 libxcursor libxi libxrandr libglvnd`
   - **openSUSE:** `sudo zypper install libmpv2 libX11-6 libX11-xcb1 libXext6 libxkbcommon0 libxkbcommon-x11-0 libXcursor1 libXi6 libXrandr2 Mesa-libGL1 Mesa-libEGL1`
2. Archiv entpacken und starten:

```bash
tar -xzf dado-player-*-linux-x86_64.tar.gz
cd dado-player-*-linux-x86_64
./dado-player
```

Für einen Menüeintrag ohne Root-Rechte liegt `install.sh` bei (installiert nach `~/.local/bin` und `~/.local/share/`):

```bash
./install.sh
```

## Wayland und X11

Die Video-Einbettung von `libmpv` benötigt eine X11-Fenster-ID. Unter Wayland-Desktops (z. B. GNOME oder KDE) schaltet Dado Player automatisch auf XWayland um, solange `DISPLAY` gesetzt ist. Nur für reine Wayland-UI-Tests (ohne eingebettetes Video) kann `DADO_ALLOW_WAYLAND=1` gesetzt werden.

Als Grafik-Renderer wird standardmäßig OpenGL (`glow`) genutzt. Optional ist `DADO_RENDERER=wgpu` oder `DADO_RENDERER=vulkan` möglich.

## Daten und Datenschutz

- Einstellungen und Profile liegen unter `~/.config/dado-player` (bzw. `$XDG_CONFIG_HOME/dado-player`).
- Das Verzeichnis wird mit Rechten `0700` angelegt, JSON-Dateien atomar mit `0600` (nur für den eigenen Benutzer lesbar).
- Es wird kein `libmpv` und kein FFmpeg im Paket mitgeliefert. Lizenzhinweise liegen unter `/usr/share/doc/dado-player/` (`.deb`) bzw. direkt im Archiv (`.tar.gz`).

## Updates

Automatische Updates sind unter Linux noch nicht verfügbar. Neue Versionen (`.deb` und `.tar.gz`) findest du auf der Release-Seite:

<https://github.com/tariktech7/dado-player/releases>

Der gleiche Link steht in der App unter **Einstellungen → Updates**.

## Deinstallation

- **`.deb`:** `sudo apt remove dado-player`
- **`.tar.gz` mit `install.sh`:** `./uninstall.sh`

Benutzerdaten unter `~/.config/dado-player` bleiben dabei erhalten. Zum vollständigen Entfernen diesen Ordner separat löschen.

## Bekannte Einschränkungen

- **Multiview** ist unter Linux derzeit deaktiviert, bis eine zuverlässige Darstellung aller Kacheln nachgewiesen ist.
- **Folgen-Vorschaubilder** (Standbilder aus dem Stream) sind unter Linux noch nicht umgesetzt.
- **Windows-spezifische Optionen** (D3D11VA, Direct3D, WASAPI, Microsoft Store, automatische Windows-Updates) sind unter Linux ausgeblendet.
