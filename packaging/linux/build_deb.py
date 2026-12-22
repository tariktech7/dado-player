#!/usr/bin/env python3
"""Build a Debian/Ubuntu .deb package for Dado Player (Ubuntu 24.04 / Debian 13, x86_64 or aarch64)."""

import argparse
import json
import os
import shutil
import subprocess
import tempfile

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))


def read_release_version():
    with open(os.path.join(REPO_ROOT, "release.json"), "r", encoding="utf-8") as handle:
        data = json.load(handle)
    version = data["version"]
    if "revision" in data and data["revision"] is not None:
        version = f"{version}.{data['revision']}"
    if data.get("channel") == "beta" and "betaNumber" in data:
        version = f"{version}~beta{data['betaNumber']}"
    return version


def main():
    parser = argparse.ArgumentParser(description="Build Dado Player Linux .deb package")
    parser.add_argument("--binary", required=True, help="Path to built Dado-Player binary")
    parser.add_argument("--arch", default="amd64", choices=("amd64", "arm64"))
    parser.add_argument("--out", default=os.path.join(REPO_ROOT, "Releases", "Linux"))
    parser.add_argument("--version", default=None)
    args = parser.parse_args()

    if not os.path.isfile(args.binary):
        raise SystemExit(f"Binary not found: {args.binary}")

    version = args.version or read_release_version()
    os.makedirs(args.out, exist_ok=True)
    deb_name = f"dado-player_{version}_{args.arch}.deb"
    deb_path = os.path.join(args.out, deb_name)

    with tempfile.TemporaryDirectory(prefix="dado-deb-") as stage:
        os.chmod(stage, 0o755)
        for rel in (
            "DEBIAN",
            "usr/bin",
            "usr/share/applications",
            "usr/share/icons/hicolor/256x256/apps",
            "usr/share/doc/dado-player",
        ):
            os.makedirs(os.path.join(stage, rel), mode=0o755, exist_ok=True)

        bin_dst = os.path.join(stage, "usr/bin/dado-player")
        shutil.copy2(args.binary, bin_dst)
        os.chmod(bin_dst, 0o755)

        for src, dst in (
            (
                os.path.join(SCRIPT_DIR, "dado-player.desktop"),
                os.path.join(stage, "usr/share/applications/dado-player.desktop"),
            ),
            (
                os.path.join(REPO_ROOT, "assets/icon.png"),
                os.path.join(stage, "usr/share/icons/hicolor/256x256/apps/dado-player.png"),
            ),
            (
                os.path.join(SCRIPT_DIR, "copyright"),
                os.path.join(stage, "usr/share/doc/dado-player/copyright"),
            ),
            (
                os.path.join(REPO_ROOT, "assets/fonts/LICENSE.md"),
                os.path.join(stage, "usr/share/doc/dado-player/font-license.md"),
            ),
        ):
            shutil.copy2(src, dst)
            os.chmod(dst, 0o644)

        # Ubuntu 22.04 ships libmpv1; Ubuntu 24.04, Debian 12 & Debian 13 ship libmpv2.
        depends = (
            "libc6, libgcc-s1, libmpv2 | libmpv1, "
            "libx11-6, libx11-xcb1, libxext6, libxkbcommon0, libxkbcommon-x11-0, "
            "libxcursor1, libxi6, libxrandr2, libgl1, libegl1"
        )
        installed_bytes = 0
        for root, _, files in os.walk(stage):
            for name in files:
                installed_bytes += os.path.getsize(os.path.join(root, name))
        installed_kb = max(1, (installed_bytes + 1023) // 1024)
        control = (
            f"Package: dado-player\n"
            f"Version: {version}\n"
            f"Section: video\n"
            f"Priority: optional\n"
            f"Architecture: {args.arch}\n"
            f"Installed-Size: {installed_kb}\n"
            f"Depends: {depends}\n"
            f"Recommends: xdg-utils\n"
            f"Homepage: https://github.com/tariktech7/dado-player\n"
            f"Maintainer: Tarik Ciftci <dadoplayer@local>\n"
            f"Description: Dado Player IPTV desktop client\n"
            f" Live TV, movies, series and EPG with system libmpv playback.\n"
        )
        control_path = os.path.join(stage, "DEBIAN/control")
        with open(control_path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(control)
        os.chmod(control_path, 0o644)

        subprocess.check_call(["dpkg-deb", "--build", "--root-owner-group", stage, deb_path])

    print(f"Built {deb_path} ({os.path.getsize(deb_path)} bytes)")


if __name__ == "__main__":
    main()
