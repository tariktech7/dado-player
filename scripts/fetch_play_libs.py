#!/usr/bin/env python3
"""Fetch and verify the arm64 media libraries for the Play build."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PIN = ROOT / "android/app/play-libs.json"
ABI = "arm64-v8a"
DESTINATION = ROOT / "android/app/src/play/jniLibs" / ABI
REPO = "tariktech7/dado-player"
ARTIFACTS = {
    "mpv-android-lgpl-arm64": set(
        "libmpv libplayer libavcodec libavdevice libavfilter libavformat "
        "libavutil libswresample libswscale libc++_shared".split()
    ),
    "libvlc-android-lgpl-arm64": {"libvlc", "libvlcjni"},
}
FORBIDDEN = (b"--enable-gpl", b"x264 [", b"libdvdcss", b"license: GPL")
APP_LIBS = {"libdadoplayer.so"}


def inspect_binary(stream, name):
    digest = hashlib.sha256()
    tail = b""
    overlap = max(map(len, FORBIDDEN)) - 1
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(chunk)
        window = tail + chunk
        for marker in FORBIDDEN:
            if marker in window:
                raise ValueError(f"{name}: forbidden marker {marker.decode()!r}")
        tail = window[-overlap:]
    return digest.hexdigest()


def validate_files(name, files):
    missing = {stem + ".so" for stem in ARTIFACTS[name]} - files.keys()
    if missing:
        raise ValueError(f"{name}: missing hashes for {', '.join(sorted(missing))}")
    for filename, digest in files.items():
        if not re.fullmatch(r"lib[\w+.-]+\.so", filename, re.ASCII) or not re.fullmatch(
            r"[0-9a-f]{64}", digest
        ):
            raise ValueError(f"{name}: invalid SHA-256 entry for {filename!r}")


def inventory(pins):
    if set(pins) != set(ARTIFACTS):
        raise ValueError("play-libs.json must pin both media artifacts")
    combined = {}
    for name, pin in pins.items():
        if not re.fullmatch(r"[1-9][0-9]*", str(pin["run"])):
            raise ValueError(f"{name}: no run pinned. Run fetch_play_libs.py --pin MPV_RUN VLC_RUN")
        files = pin["sha256"]
        validate_files(name, files)
        duplicates = files.keys() & (combined.keys() | APP_LIBS)
        if duplicates:
            raise ValueError(f"{name}: duplicate libraries {', '.join(sorted(duplicates))}")
        combined.update(files)
    return combined


def load_pins():
    return json.loads(PIN.read_text(encoding="utf-8"))


def verify_directory(directory, expected):
    found = {path.name for path in directory.glob("*.so") if path.is_file()}
    if found != expected.keys():
        missing = ", ".join(sorted(expected.keys() - found))
        extra = ", ".join(sorted(found - expected.keys()))
        raise ValueError(f"{directory}: missing [{missing}], unexpected [{extra}]")
    for name, digest in expected.items():
        with (directory / name).open("rb") as stream:
            if inspect_binary(stream, name) != digest:
                raise ValueError(f"{name}: SHA-256 mismatch")


def read_artifact(directory, name):
    if not (directory / "SOURCES.txt").read_text(encoding="utf-8").strip():
        raise ValueError(f"{name}: empty SOURCES.txt")
    files = {}
    for line in (directory / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        digest, filename = line.split(maxsplit=1)
        filename = filename.removeprefix("*")
        if filename in files:
            raise ValueError(f"{name}: duplicate SHA-256 entry for {filename}")
        files[filename] = digest
    validate_files(name, files)
    verify_directory(directory / ABI, files)
    return files


def fetch(run_ids=None):
    pinning = run_ids is not None
    pins = dict(zip(ARTIFACTS, ({"run": run} for run in run_ids))) if pinning else load_pins()
    if not pinning:
        inventory(pins)
    with tempfile.TemporaryDirectory(prefix="play-libs-") as temp:
        for name, pin in pins.items():
            run = str(pin["run"])
            directory = Path(temp) / name
            if pinning:
                status = subprocess.check_output(
                    ["gh", "run", "view", run, "-R", REPO, "--json", "conclusion", "-q", ".conclusion"],
                    text=True,
                ).strip()
                if status != "success":
                    raise ValueError(f"{name}: run {run} did not succeed ({status or 'pending'})")
            subprocess.run(
                ["gh", "run", "download", run, "-R", REPO, "-n", name, "-D", str(directory)],
                check=True,
            )
            files = read_artifact(directory, name)
            if pinning:
                pin["sha256"] = files
            elif files != pin["sha256"]:
                raise ValueError(f"{name}: artifact hashes differ from play-libs.json")
        expected = inventory(pins)
        DESTINATION.mkdir(parents=True, exist_ok=True)
        for name, pin in pins.items():
            for filename in pin["sha256"]:
                shutil.copyfile(Path(temp) / name / ABI / filename, DESTINATION / filename)
        for extra in DESTINATION.glob("*.so"):
            if extra.name not in expected and extra.is_file():
                extra.unlink()
        if pinning:
            PIN.write_text(json.dumps(pins, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--pin", nargs=2, type=int, metavar=("MPV_RUN", "VLC_RUN"))
    mode.add_argument("--verify-local", action="store_true")
    args = parser.parse_args()
    try:
        if args.verify_local:
            verify_directory(DESTINATION, inventory(load_pins()))
        else:
            fetch(args.pin)
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Play libraries: {error}")
    print("Play libraries verified.")


if __name__ == "__main__":
    main()
