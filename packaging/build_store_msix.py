"""Build a Windows x64 MSIX candidate using the Partner Center identity."""

import argparse
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

from prepare_windows_vlc import prepare as prepare_vlc


ROOT = Path(__file__).resolve().parents[1]
# The Store build plays through VLC. The app also offers mpv when
# libmpv-2.dll sits beside it, but the Windows libmpv build is GPL and its
# origin and sources are not documented yet (docs/THIRD-PARTY-DOWNLOADS.md),
# so it goes into the package only with --with-mpv, never by default.
RUNTIME = (
    "concrt140.dll", "msvcp140.dll", "msvcp140_1.dll", "msvcp140_2.dll",
    "VCRUNTIME140.dll", "VCRUNTIME140_1.dll", "vulkan-1.dll",
)


def build(executable, makeappx, output, with_mpv=False):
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
        if with_mpv:
            shutil.copy2(ROOT / "dist" / "libmpv-2.dll", stage / "libmpv-2.dll")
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
            *(("libmpv-2.dll",) if with_mpv else ()),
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
    parser.add_argument("--with-mpv", action="store_true",
                        help="also ship libmpv-2.dll (GPL, see docs/THIRD-PARTY-DOWNLOADS.md)")
    args = parser.parse_args()
    build(args.executable, args.makeappx, args.output, args.with_mpv)
