"""Build a Windows x64 MSIX candidate using the Partner Center identity."""

import argparse
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

from prepare_windows_mpv import prepare as prepare_mpv
from prepare_windows_vlc import prepare as prepare_vlc


ROOT = Path(__file__).resolve().parents[1]
# VLC is the default player; mpv comes from the pinned LGPL build.
RUNTIME = (
    "concrt140.dll", "msvcp140.dll", "msvcp140_1.dll", "msvcp140_2.dll",
    "VCRUNTIME140.dll", "VCRUNTIME140_1.dll", "vulkan-1.dll",
)


def build(executable, makeappx, output):
    release = json.loads((ROOT / "release.json").read_text(encoding="utf-8"))
    major, minor, _patch = release["version"].split(".")
    version = f"{major}.{minor}.{release['windowsBuild']}.0"
    output.mkdir(parents=True, exist_ok=True)
    target = output / f"Dado-Player-{version}-x64.msix"
    with TemporaryDirectory(prefix="stage-", dir=output) as directory:
        stage = Path(directory) / "payload"
        stage.mkdir()
        shutil.copy2(executable, stage / "Dado-Player.exe")
        for name in RUNTIME:
            shutil.copy2(ROOT / "dist" / name, stage / name)
        prepare_mpv(stage)
        prepare_vlc(stage)

        logos = stage / "Assets"
        logos.mkdir()
        with Image.open(ROOT / "assets/icon.png") as icon:
            for size in (44, 50, 150):
                icon.resize((size, size), Image.Resampling.LANCZOS).save(logos / f"Logo{size}.png")
        manifest = (ROOT / "windows/Store.appxmanifest").read_text(encoding="utf-8")
        (stage / "AppxManifest.xml").write_text(manifest.replace("@VERSION@", version), encoding="utf-8")
        package = stage.parent / target.name
        required = (
            "Dado-Player.exe",
            "libmpv-2.dll",
            "MPV-Notices.txt",
            "libvlc.dll",
            "libvlccore.dll",
            "plugins/access/libhttp_plugin.dll",
            *RUNTIME,
        )
        missing = [name for name in required if not (stage / name).is_file()]
        if missing:
            raise SystemExit(f"MSIX payload incomplete: {', '.join(missing)}")
        subprocess.run([makeappx, "pack", "/d", stage, "/p", package, "/o"], check=True)
        package.replace(target)
    print(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--executable", type=Path, required=True,
                        help="Windows executable built with cargo --features windows-store")
    parser.add_argument("--makeappx", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    build(args.executable, args.makeappx, args.output)
