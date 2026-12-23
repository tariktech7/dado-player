#!/usr/bin/env python3
"""Verify the native libraries in a Play Store Android App Bundle."""

import argparse
import sys
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from fetch_play_libs import APP_LIBS, inspect_binary, inventory, load_pins


def check_bundle(path, expected):
    wanted = {
        f"base/lib/{abi}/{name}": files.get(name)
        for abi, files in expected.items()
        for name in files.keys() | APP_LIBS
    }
    seen = set()
    with ZipFile(path) as bundle:
        for entry in bundle.infolist():
            if not entry.filename.endswith(".so"):
                continue
            with bundle.open(entry) as stream:
                digest = inspect_binary(stream, entry.filename)
            if entry.filename not in wanted:
                raise ValueError(f"Unexpected native library: {entry.filename}")
            if entry.filename in seen:
                raise ValueError(f"Duplicate native library: {entry.filename}")
            seen.add(entry.filename)
            if wanted[entry.filename] not in (None, digest):
                raise ValueError(f"{entry.filename}: SHA-256 mismatch")
    missing = wanted.keys() - seen
    if missing:
        raise ValueError(f"Missing native libraries: {', '.join(sorted(missing))}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("aab", type=Path)
    args = parser.parse_args()
    try:
        check_bundle(args.aab, inventory(load_pins()))
    except (OSError, ValueError, KeyError, TypeError, BadZipFile) as error:
        sys.exit(f"Play bundle: {error}")
    print(f"Play bundle verified: {args.aab}")


if __name__ == "__main__":
    main()
