"""Stage the pinned LGPL build of libmpv with its notices next to the executable."""
import hashlib
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = "libmpv-2.dll"
# Only this LGPL build may be shipped (docs/THIRD-PARTY-DOWNLOADS.md).
SHA256 = "71569a78353098046aa1c4682ab0d538621a7438d0a931c017cbff5d05dd8052"
ARCHIVE = "mpv-dev-lgpl-x86_64-20261221-git-af4a2cd749.7z"
MPV = "af4a2cd74959d5f734f3d772dae7362c661cf740"
FFMPEG = "a6e9c950d7ca1bba1d137795ffaf3d63366a5a95"
RECIPE = "75033c1e5b207aee88d0c44a5839331ba64dfb5d"
WORKFLOW = "4b2acbd735cb8ed6501fdcd910e152a84221163f"
NOTICES = "MPV-Notices.txt"
# Flat names: the portable launcher accepts no other folders than plugins/.
LICENSES = {
    "MPV-Copyright.txt": "mpv-Copyright.txt",
    "MPV-LGPL-2.1.txt": "LGPL-2.1.txt",
    "MPV-LGPL-3.0.txt": "LGPL-3.0.txt",
    "MPV-GPL-3.0.txt": "GPL-3.0.txt",
}


def prepare(destination, library=ROOT / "dist" / LIBRARY):
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    if hashlib.sha256(Path(library).read_bytes()).hexdigest() != SHA256:
        raise ValueError(f"{library} is not the pinned LGPL libmpv build")
    shutil.copy2(library, destination / LIBRARY)
    for name, source in LICENSES.items():
        shutil.copyfile(ROOT / "packaging/licenses/mpv" / source, destination / name)
    (destination / NOTICES).write_text(
        "Dado Player uses libmpv and FFmpeg, unmodified, as the separate library libmpv-2.dll.\n"
        "mpv: Copyright the mpv, mplayer2 and MPlayer authors, built with -Dgpl=false, LGPL 2.1 or later.\n"
        "FFmpeg: Copyright the FFmpeg developers, built without --enable-gpl, LGPL 3 or later.\n"
        "Both are linked statically inside libmpv-2.dll with further libraries under their own licenses.\n"
        "You may replace libmpv-2.dll with a compatible build and reverse engineer Dado Player\n"
        "as far as needed to debug such changes.\n\n"
        f"Binary: https://github.com/zhongfly/mpv-winbuild/releases/ ({ARCHIVE})\n"
        f"mpv source: https://github.com/mpv-player/mpv/tree/{MPV}\n"
        f"FFmpeg source: https://github.com/FFmpeg/FFmpeg/tree/{FFMPEG}\n"
        f"Build recipe and all library sources: https://github.com/shinchiro/mpv-winbuild-cmake/tree/{RECIPE}\n"
        f"LGPL patch and workflow: https://github.com/zhongfly/mpv-winbuild/tree/{WORKFLOW}\n"
        "Source copies on request: dado7player@gmail.com\n\n"
        "License texts: MPV-Copyright.txt, MPV-LGPL-2.1.txt, MPV-LGPL-3.0.txt, MPV-GPL-3.0.txt\n",
        encoding="utf-8",
    )
    return [LIBRARY, NOTICES, *LICENSES]
