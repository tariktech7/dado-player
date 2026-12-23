#!/usr/bin/env python3
"""Fetch and verify the 64-bit and 32-bit ARM media libraries for the Play build."""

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
ABIS = {"arm64": "arm64-v8a", "armv7": "armeabi-v7a"}
DESTINATION = ROOT / "android/app/src/play/jniLibs"
REPO = "tariktech7/dado-player"
LIBRARIES = {
    "mpv-android-lgpl": set(
        "libmpv libplayer libavcodec libavdevice libavfilter libavformat "
        "libavutil libswresample libswscale libc++_shared".split()
    ),
    "libvlc-android-lgpl": {"libvlc", "libvlcjni"},
}
ARTIFACTS = {
    f"{name}-{arch}": (abi, libraries)
    for name, libraries in LIBRARIES.items()
    for arch, abi in ABIS.items()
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
    missing = {stem + ".so" for stem in ARTIFACTS[name][1]} - files.keys()
    if missing:
        raise ValueError(f"{name}: missing hashes for {', '.join(sorted(missing))}")
    for filename, digest in files.items():
        if not re.fullmatch(r"lib[\w+.-]+\.so", filename, re.ASCII) or not re.fullmatch(
            r"[0-9a-f]{64}", digest
        ):
            raise ValueError(f"{name}: invalid SHA-256 entry for {filename!r}")


def inventory(pins):
    if set(pins) != set(ARTIFACTS):
        raise ValueError(f"play-libs.json must pin {', '.join(sorted(ARTIFACTS))}")
    combined = {abi: {} for abi in ABIS.values()}
    for name, pin in pins.items():
        if not re.fullmatch(r"[1-9][0-9]*", str(pin["run"])):
            raise ValueError(f"{name}: no run pinned. Run fetch_play_libs.py --pin {name}=RUN")
        files = pin["sha256"]
        validate_files(name, files)
        duplicates = files.keys() & (combined[ARTIFACTS[name][0]].keys() | APP_LIBS)
        if duplicates:
            raise ValueError(f"{name}: duplicate libraries {', '.join(sorted(duplicates))}")
        combined[ARTIFACTS[name][0]].update(files)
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
    verify_directory(directory / ARTIFACTS[name][0], files)
    return files


def fetch(run_ids):
    pins = load_pins()
    for name, run in run_ids.items():
        pins[name] = {"run": run}
    if not run_ids:
        inventory(pins)
    with tempfile.TemporaryDirectory(prefix="play-libs-") as temp:
        for name, pin in pins.items():
            run = str(pin["run"])
            directory = Path(temp) / name
            if name in run_ids:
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
            if name in run_ids:
                pin["sha256"] = files
            elif files != pin["sha256"]:
                raise ValueError(f"{name}: artifact hashes differ from play-libs.json")
        expected = inventory(pins)
        for name, pin in pins.items():
            abi = ARTIFACTS[name][0]
            (DESTINATION / abi).mkdir(parents=True, exist_ok=True)
            for filename in pin["sha256"]:
                shutil.copyfile(Path(temp) / name / abi / filename, DESTINATION / abi / filename)
        for abi, files in expected.items():
            for extra in (DESTINATION / abi).glob("*.so"):
                if extra.name not in files and extra.is_file():
                    extra.unlink()
        if run_ids:
            PIN.write_text(json.dumps(pins, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def pin_argument(value):
    name, _, run = value.partition("=")
    if name not in ARTIFACTS or not run.isdigit():
        raise argparse.ArgumentTypeError(f"expected ARTIFACT=RUN with one of {', '.join(ARTIFACTS)}")
    return name, int(run)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--pin", nargs="+", type=pin_argument, metavar="ARTIFACT=RUN")
    mode.add_argument("--verify-local", action="store_true")
    args = parser.parse_args()
    try:
        if args.verify_local:
            for abi, files in inventory(load_pins()).items():
                verify_directory(DESTINATION / abi, files)
        else:
            fetch(dict(args.pin or []))
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Play libraries: {error}")
    print("Play libraries verified.")


if __name__ == "__main__":
    main()
