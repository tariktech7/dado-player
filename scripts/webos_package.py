"""Verify the LG app package against the modern TV widget built from the same source."""
from __future__ import annotations

import argparse
import io
import json
import tarfile
import zipfile
from pathlib import Path, PurePosixPath

from release_version import ROOT, public_version

APP_ID = "com.tarik.dadoplayer.lg"
CONTENT_ROOT = PurePosixPath("usr/palm/applications") / APP_ID
RUNTIME = {
    "app.css", "app.js", "boot.js", "index.html", "version.json",
    "d7.svg", "d7-dark.svg", "icon.png", "test-video.mp4",
    "FONT-LICENSE.md", "PREACT-LICENSE.txt",
    "fonts/SourceSans3-Regular.ttf", "fonts/SourceSans3-Semibold.ttf", "fonts/SourceSans3-Bold.ttf",
}


def data_archive(package: bytes) -> bytes:
    if not package.startswith(b"!<arch>\n"):
        raise ValueError("Invalid IPK archive")
    offset = 8
    while offset + 60 <= len(package):
        header = package[offset:offset + 60]
        if header[-2:] != b"`\n":
            raise ValueError("Invalid IPK archive member")
        name = header[:16].decode("ascii").strip().rstrip("/")
        size = int(header[48:58].decode("ascii").strip())
        start = offset + 60
        if size < 0 or start + size > len(package):
            raise ValueError("Truncated IPK archive")
        if name == "data.tar.gz":
            return package[start:start + size]
        offset = start + size + size % 2
    raise ValueError("IPK data archive is missing")


def verify_ipk(package: bytes, widget: bytes, release: dict) -> None:
    with tarfile.open(fileobj=io.BytesIO(data_archive(package)), mode="r:gz") as archive:
        files: dict[str, bytes] = {}
        for member in archive.getmembers():
            path = PurePosixPath(member.name)
            if not member.isfile() or not path.is_relative_to(CONTENT_ROOT):
                continue
            name = path.relative_to(CONTENT_ROOT).as_posix()
            if name in files:
                raise ValueError(f"Duplicate LG package file: {name}")
            with archive.extractfile(member) as content:
                files[name] = content.read()

    if set(files) != RUNTIME | {"appinfo.json", "icon-80.png", "icon-130.png"}:
        raise ValueError("LG package files differ from the expected app contents")
    manifest = json.loads(files["appinfo.json"])
    if (manifest["id"], manifest["main"], manifest["version"], manifest["disableBackHistoryAPI"]) != (
        APP_ID, "index.html", release["version"], True,
    ):
        raise ValueError("LG manifest identity, version or input handling differs")
    client = json.loads(files["version.json"])
    if (client["licenseTestBuild"] or client["update"]["variant"] != "modern" or
            client["releaseVersion"] != public_version(release) or
            client["update"]["build"] != release["tizenBuild"]):
        raise ValueError("LG package does not use the current production TV client")
    with zipfile.ZipFile(io.BytesIO(widget)) as samsung:
        for name in sorted(RUNTIME):
            if files[name] != samsung.read(name):
                raise ValueError(f"LG and Samsung package different TV client files: {name}")


def verify_tv_clients(modern: bytes, legacy: bytes, google: bytes) -> None:
    with (
        zipfile.ZipFile(io.BytesIO(modern)) as samsung,
        zipfile.ZipFile(io.BytesIO(legacy)) as older,
        zipfile.ZipFile(io.BytesIO(google)) as google_tv,
    ):
        prefix = "assets/tv/"
        google_files = {name.removeprefix(prefix) for name in google_tv.namelist()
                        if name.startswith(prefix) and not name.endswith("/")}
        if google_files != RUNTIME:
            raise ValueError("Google TV package files differ from the expected app contents")
        for name in sorted(RUNTIME):
            data = samsung.read(name)
            if google_tv.read(prefix + name) != data:
                raise ValueError(f"Google TV and Samsung package different TV client files: {name}")
            # Only the boot metadata differs between modern and legacy Tizen.
            if name not in {"boot.js", "version.json"} and older.read(name) != data:
                raise ValueError(f"The two Tizen profiles package different TV client files: {name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipk", type=Path)
    parser.add_argument("wgt", type=Path)
    parser.add_argument("--legacy", type=Path)
    parser.add_argument("--google", type=Path)
    args = parser.parse_args()
    if bool(args.legacy) != bool(args.google):
        parser.error("--legacy and --google must be supplied together")
    modern = args.wgt.read_bytes()
    verify_ipk(args.ipk.read_bytes(), modern, json.loads((ROOT / "release.json").read_bytes()))
    if args.legacy:
        verify_tv_clients(modern, args.legacy.read_bytes(), args.google.read_bytes())
        print("Shared TV client verified across both Tizen profiles, Google TV and LG")
    else:
        print("LG package verified against the shared Samsung TV client")
