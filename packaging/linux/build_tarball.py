#!/usr/bin/env python3
"""Build a portable Linux .tar.gz package for Dado Player (non-Debian distros)."""

import argparse
import json
import os
import tarfile

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))


def read_release_version():
    with open(os.path.join(REPO_ROOT, "release.json"), "r", encoding="utf-8") as handle:
        data = json.load(handle)
    version = data["version"]
    if "revision" in data and data["revision"] is not None:
        version = f"{version}.{data['revision']}"
    if data.get("channel") == "beta" and "betaNumber" in data:
        version = f"{version}-beta.{data['betaNumber']}"
    return version


INSTALL_SH = """#!/usr/bin/env bash
set -euo pipefail
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
PREFIX="${XDG_DATA_HOME:-$HOME/.local/share}"
BIN_DIR="$HOME/.local/bin"
APP_DIR="$PREFIX/applications"
ICON_DIR="$PREFIX/icons/hicolor/256x256/apps"
DOC_DIR="$PREFIX/doc/dado-player"

install -Dm755 "$SRC_DIR/dado-player" "$BIN_DIR/dado-player"
install -Dm644 "$SRC_DIR/dado-player.png" "$ICON_DIR/dado-player.png"
install -Dm644 "$SRC_DIR/copyright" "$DOC_DIR/copyright"
install -Dm644 "$SRC_DIR/font-license.md" "$DOC_DIR/font-license.md"
mkdir -p "$APP_DIR"
sed "s|^Exec=dado-player$|Exec=$BIN_DIR/dado-player|" \
  "$SRC_DIR/dado-player.desktop" > "$APP_DIR/dado-player.desktop"
chmod 644 "$APP_DIR/dado-player.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APP_DIR" >/dev/null 2>&1 || true
fi
echo "Dado Player installed to $BIN_DIR/dado-player"
echo "Make sure $BIN_DIR is in your PATH and system libmpv is installed."
"""

UNINSTALL_SH = """#!/usr/bin/env bash
set -euo pipefail
PREFIX="${XDG_DATA_HOME:-$HOME/.local/share}"
rm -f "$HOME/.local/bin/dado-player"
rm -f "$PREFIX/applications/dado-player.desktop"
rm -f "$PREFIX/icons/hicolor/256x256/apps/dado-player.png"
rm -rf "$PREFIX/doc/dado-player"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$PREFIX/applications" >/dev/null 2>&1 || true
fi
echo "Dado Player removed (settings in ~/.config/dado-player were kept)."
"""

README_TXT = """Dado Player - Portable Linux Archive
====================================

Direct run:
  ./dado-player

Optional user-local menu integration (no root needed):
  ./install.sh
  ./uninstall.sh

Required system libraries (install via your package manager):
  - Debian / Ubuntu: libmpv2 libx11-6 libx11-xcb1 libxext6 libxkbcommon0 libxkbcommon-x11-0 libxcursor1 libxi6 libxrandr2 libgl1 libegl1
  - Fedora:          mpv-libs libX11 libX11-xcb libXext libxkbcommon libxkbcommon-x11 libXcursor libXi libXrandr mesa-libGL mesa-libEGL
  - Arch Linux:      mpv libx11 libxext libxkbcommon libxkbcommon-x11 libxcursor libxi libxrandr libglvnd
  - openSUSE:        libmpv2 libX11-6 libX11-xcb1 libXext6 libxkbcommon0 libxkbcommon-x11-0 libXcursor1 libXi6 libXrandr2 Mesa-libGL1 Mesa-libEGL1

Licenses: see copyright and font-license.md in this archive.
Source & releases: https://github.com/tariktech7/dado-player/releases
"""


def add_bytes(tar, arcname, data, mode):
    info = tarfile.TarInfo(name=arcname)
    info.size = len(data)
    info.mode = mode
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    import io

    tar.addfile(info, io.BytesIO(data))


def add_file(tar, src, arcname, mode):
    with open(src, "rb") as handle:
        add_bytes(tar, arcname, handle.read(), mode)


def main():
    parser = argparse.ArgumentParser(description="Build Dado Player portable Linux .tar.gz")
    parser.add_argument("--binary", required=True, help="Path to built Dado-Player binary")
    parser.add_argument("--arch", default="x86_64", choices=("x86_64", "aarch64"))
    parser.add_argument("--out", default=os.path.join(REPO_ROOT, "Releases", "Linux"))
    parser.add_argument("--version", default=None)
    args = parser.parse_args()

    if not os.path.isfile(args.binary):
        raise SystemExit(f"Binary not found: {args.binary}")

    version = args.version or read_release_version()
    os.makedirs(args.out, exist_ok=True)
    folder = f"dado-player-{version}-linux-{args.arch}"
    tar_path = os.path.join(args.out, f"{folder}.tar.gz")

    with tarfile.open(tar_path, "w:gz") as tar:
        entries = [
            ("dado-player", args.binary, 0o755),
            ("dado-player.desktop", os.path.join(SCRIPT_DIR, "dado-player.desktop"), 0o644),
            ("dado-player.png", os.path.join(REPO_ROOT, "assets/icon.png"), 0o644),
            ("copyright", os.path.join(SCRIPT_DIR, "copyright"), 0o644),
            ("font-license.md", os.path.join(REPO_ROOT, "assets/fonts/LICENSE.md"), 0o644),
        ]
        for name, src, mode in sorted(entries, key=lambda item: item[0]):
            add_file(tar, src, f"{folder}/{name}", mode)
        add_bytes(tar, f"{folder}/install.sh", INSTALL_SH.encode("utf-8"), 0o755)
        add_bytes(tar, f"{folder}/uninstall.sh", UNINSTALL_SH.encode("utf-8"), 0o755)
        add_bytes(tar, f"{folder}/README.txt", README_TXT.encode("utf-8"), 0o644)

    print(f"Built {tar_path} ({os.path.getsize(tar_path)} bytes)")


if __name__ == "__main__":
    main()
