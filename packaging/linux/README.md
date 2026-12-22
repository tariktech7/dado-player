# Dado Player für Linux (x86_64)

Zielsysteme: **Ubuntu 24.04**, **Debian 13** (sowie Ubuntu 22.04 / Debian 12 via `libmpv2 | libmpv1`) und andere Distributionen über das portable `.tar.gz`-Archiv.

## Paketformate: `.deb` + portables `.tar.gz`
1. **`.deb` (`build_deb.py`):** bindet per `Depends: libmpv2 | libmpv1` die System-Bibliothek ein, bringt `.desktop`, Icon, `Installed-Size`, `Homepage`, `Recommends: xdg-utils` sowie `/usr/share/doc/dado-player/{copyright,font-license.md}` mit und benötigt kein FUSE2.
2. **`.tar.gz` (`build_tarball.py`):** distributionsunabhängiges Archiv für Fedora, Arch, openSUSE usw. mit `install.sh` / `uninstall.sh` für eine benutzerlokale Integration unter `~/.local/`. Bewusst statt AppImage gewählt, da kein FUSE2 und keine > 100 MB FFmpeg/Mesa/glibc-Neuverpackung nötig sind.

## Laufzeit & Besonderheiten
- **Datenpfade (XDG):** `$XDG_CONFIG_HOME/dado-player` (Standard `~/.config/dado-player`). Verzeichnis `0700`, JSON-Dateien atomar mit `0600`.
- **Schriften:** `Source Sans 3` (SIL OFL) ist statisch eingebettet (`src/fonts.rs`).
- **Video-Einbettung unter X11 und Wayland:**
  - `libmpv` nutzt auf Desktop eine ganzzahlige Fenster-ID (`wid`).
  - `src/platform/linux/entry.rs` setzt bei vorhandenem `DISPLAY` `WAYLAND_DISPLAY=""` und entfernt `WAYLAND_SOCKET`, damit `winit 0.29` und `libmpv` X11/XWayland konsistent nutzen (für reine Wayland-UI-Tests: `DADO_ALLOW_WAYLAND=1`).
- **X-Shape-Ausschnitte:** `src/platform/linux/video_surface.rs` blendet Bedienleiste und Menüs über `libXext.so.6` (`XShapeCombineRectangles`) aus.
- **Renderer:** Standard `glow` (OpenGL), optional `DADO_RENDERER=wgpu` oder `vulkan`.
- **Lizenzprüfung & Updates:** Linux ist kostenlos ohne Lizenzprüfung (kein „Buy me a coffee“). Unter **Updates** erscheint ein Hinweis mit Link zur GitHub-Release-Seite.

## Bauen & Paketieren (Linux)
```bash
sudo apt install build-essential pkg-config libmpv2 \
  libx11-dev libx11-xcb-dev libxext-dev libxkbcommon-dev libxkbcommon-x11-0 \
  libwayland-dev libgl1-mesa-dev libegl1-mesa-dev libssl-dev xvfb
CARGO_BUILD_JOBS=6 cargo fmt --all -- --check
CARGO_BUILD_JOBS=6 cargo clippy --locked --all-targets -- -D warnings
CARGO_BUILD_JOBS=6 cargo test --locked --all-targets
CARGO_BUILD_JOBS=6 cargo build --release --locked --bin Dado-Player
python3 packaging/linux/build_deb.py --binary target/release/Dado-Player --arch amd64
python3 packaging/linux/build_tarball.py --binary target/release/Dado-Player --arch x86_64
```

Benutzeranleitung: siehe [docs/LINUX.md](../../docs/LINUX.md).

## Bewertung: `aarch64` für Boxen mit Desktop-Linux
- **Aufwand:** mittel bis gering fürs Kompilieren (`build_deb.py --arch arm64` und `build_tarball.py --arch aarch64` sind vorbereitet).
- **Hürden:** ARM-`hwdec` (`v4l2m2m-copy`, `rkmpp`, Software-Fallback), OpenGL ES / Wayland-only ohne XWayland (`vo=libmpv`-Render-API wäre nötig), lückenhafte Vulkan/`wgpu`-Treiber und zwingender Test auf echter ARM-Hardware.
