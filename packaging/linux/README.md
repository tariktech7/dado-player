# Dado Player für Linux (x86_64)

Zielsysteme: **Ubuntu 22.04+**, **Ubuntu 24.04** und **Debian 12** (`x86_64` / `amd64`).

## Paketformat: `.deb` statt AppImage
Begründung:
1. **Saubere `libmpv`- und Lizenz-Trennung:** Ein `.deb` bindet per `Depends: libmpv2 | libmpv1` die System-Bibliothek ein. So werden weder > 100 MB FFmpeg/Mesa/X11/glibc mitgeliefert noch lizenzkritische Distributionspakete (GPL/LGPL) neu verpackt.
2. **Kein FUSE2-Problem:** AppImage benötigt auf Ubuntu 22.04/24.04 oft manuell nachinstalliertes `libfuse2` / `libfuse2t64`. Ein `.deb` installiert sich direkt mit `apt install ./dado-player_*.deb` samt Abhängigkeiten.
3. **Desktop-Integration:** `.desktop`-Starter, Icon und `/usr/share/doc/dado-player/copyright` + `font-license.md` landen direkt an den Standardpfaden.

## Laufzeit & Besonderheiten
- **Datenpfade (XDG):** `$XDG_CONFIG_HOME/dado-player` (Standard `~/.config/dado-player`) über `directories::ProjectDirs`. Verzeichnis wird mit `0700`, JSON-Dateien (inkl. `profiles.json`) atomar mit `0600` angelegt.
- **Schriften:** `Source Sans 3` (SIL OFL) ist statisch eingebettet (`src/fonts.rs`).
- **Video-Einbettung unter X11 und Wayland:**
  - `libmpv` nutzt auf Desktop eine ganzzahlige Fenster-ID (`wid`), die es unter reinem Wayland nicht gibt.
  - Deshalb setzt `src/platform/linux/entry.rs` bei aktivem `WAYLAND_DISPLAY` standardmäßig `WINIT_UNIX_BACKEND=x11` (XWayland). Dadurch läuft die App sowohl auf nativem X11 als auch auf Wayland-Desktops (GNOME/KDE) mit eingebettetem Video.
  - Für reine Wayland-UI-Tests (ohne `wid`-Video-Einbettung): `DADO_ALLOW_WAYLAND=1`.
- **Renderer:** Standard ist `glow` (OpenGL — läuft auch auf älteren GPUs, Mesa und Headless-Xvfb). Optional: `DADO_RENDERER=wgpu` oder `DADO_RENDERER=vulkan`.
- **Lizenzprüfung & Updates:** Linux ist kostenlos ohne Lizenzprüfung (kein „Buy me a coffee“). Es werden keine Windows-/Store-Updates angeboten.

## Bauen & Prüfen (Linux / WSL)
```bash
sudo apt install build-essential pkg-config libmpv2 \
  libx11-dev libx11-xcb-dev libxkbcommon-dev libwayland-dev \
  libgl1-mesa-dev libegl1-mesa-dev libssl-dev xvfb
CARGO_BUILD_JOBS=6 cargo fmt --all -- --check
CARGO_BUILD_JOBS=6 cargo clippy --locked --all-targets -- -D warnings
CARGO_BUILD_JOBS=6 cargo test --locked --all-targets
CARGO_BUILD_JOBS=6 cargo build --release --locked --bin Dado-Player
python3 packaging/linux/build_deb.py --binary target/release/Dado-Player --arch amd64
```

## Bewertung: `aarch64` für Boxen mit Desktop-Linux
(z. B. Raspberry Pi 4/5, Rockchip/Amlogic-TV-Boxen mit Debian/Ubuntu/Armbian Desktop):
- **Aufwand:** **mittel bis gering** für das Kompilieren selbst (`arm64`-Build-Runner oder Cross-Compile mit `gcc-aarch64-linux-gnu` + `arm64`-Sysroot, `build_deb.py --arch arm64` ist schon vorbereitet).
- **Wesentliche Hürden:**
  1. **Hardware-Videodekodierung:** Auf ARM-SoCs nutzt `libmpv` andere Pipelines (`v4l2m2m-copy`, `rkmpp`, `drm`/`vaapi`) als x86-PCs; das harte `hwdec` muss pro Gerät/Treiber sauber auf `auto-safe` / Software zurückfallen.
  2. **OpenGL ES / Wayland:** Viele Boxen haben nur GLES 2/3 oder `wlroots`/`sway`/`weston` ohne XWayland — dann greift `wid`-Einbettung nicht und es wäre ein `vo=libmpv`-Render-API-Pfad (ähnlich Android) nötig.
  3. **Leistung & RAM:** `wgpu`/Vulkan-Treiber sind auf günstigen Boxen oft lückenhaft; `glow` (OpenGL ES) ist dort robuster.
  4. **Testbedarf:** Ohne echte ARM-Box lässt sich die Videodekodierung nicht seriös abnehmen.
