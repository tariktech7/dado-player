#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Build .ipk (OpenATV/OpenPLi, Python 3) and .deb (DreamOS, Python 2.7) packages.

Pure-Python builder — works on Windows, Linux and macOS without dpkg-deb/opkg-build.
"""
from __future__ import print_function

import argparse
import io
import os
import re
import tarfile
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
PLUGIN_ROOT = os.path.join(ROOT, "plugin")
PACKAGE_NAME = "enigma2-plugin-extensions-dadoplayer"
with io.open(os.path.join(PLUGIN_ROOT, "usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/__init__.py"), encoding="utf-8") as _source:
    DEFAULT_VERSION = re.search(r'__version__ = "([^"]+)"', _source.read()).group(1) + "-r0"
# The typeface of all Dado Players is kept once in the project.
FONTS = os.path.join(os.path.dirname(ROOT), "assets", "fonts")
FONT_FILES = "SourceSans3-Regular.ttf", "SourceSans3-Semibold.ttf", "SourceSans3-Bold.ttf", "LICENSE.md"
FONT_TARGET = "usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/fonts/"


def control_version(version):
    """The package manager must see a beta (1.0.011) as older than its final version (1.0.11)."""
    return re.sub(r"^(\d+\.\d+\.)(0+)([1-9]\d*)", lambda found: "%s%s~beta%d" % (found[1], found[3], len(found[2])), version)


def _add_bytes_to_tar(tar, name, data, mode=0o644):
    info = tarfile.TarInfo(name=name)
    info.size = len(data)
    info.mode = mode
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    info.mtime = int(time.time())
    tar.addfile(info, io.BytesIO(data))


def _payload():
    """(place on the box, file here) of everything in the package."""
    rows = [(FONT_TARGET + name, os.path.join(FONTS, name)) for name in FONT_FILES]
    for dirpath, dirnames, filenames in os.walk(PLUGIN_ROOT):
        dirnames[:] = [name for name in dirnames if name != "__pycache__"]
        for filename in filenames:
            if not filename.endswith((".pyc", ".pyo")):
                path = os.path.join(dirpath, filename)
                rows.append((os.path.relpath(path, PLUGIN_ROOT).replace("\\", "/"), path))
    return sorted(rows)


def _build_data_tar_gz():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz", format=tarfile.USTAR_FORMAT) as tar:
        seen_dirs = set()
        for target, path in _payload():
            cur = "."
            for part in target.split("/")[:-1]:
                cur = cur + "/" + part
                if cur not in seen_dirs:
                    seen_dirs.add(cur)
                    dinfo = tarfile.TarInfo(name=cur + "/")
                    dinfo.type = tarfile.DIRTYPE
                    dinfo.mode = 0o755
                    dinfo.uid = 0
                    dinfo.gid = 0
                    dinfo.uname = "root"
                    dinfo.gname = "root"
                    dinfo.mtime = int(time.time())
                    tar.addfile(dinfo)
            with open(path, "rb") as handle:
                data = handle.read()
            if target.endswith((".py", ".json", ".md")):
                data = data.replace(b"\r\n", b"\n")
            _add_bytes_to_tar(tar, "./" + target, data, mode=0o644)
    return buf.getvalue()


def _build_control_tar_gz(version, depends, description):
    control = (
        "Package: %s\n"
        "Version: %s\n"
        "Section: extras\n"
        "Priority: optional\n"
        "Architecture: all\n"
        "Depends: %s\n"
        "Maintainer: Dado Player <dadoplayer@local>\n"
        "Description: %s\n"
    ) % (PACKAGE_NAME, control_version(version), depends, description)
    postinst = (
        "#!/bin/sh\n"
        "echo 'Dado Player installed. Restart Enigma2 to load the plugin.'\n"
        "exit 0\n"
    )
    prerm = (
        "#!/bin/sh\n"
        "rm -f /usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/*.pyc\n"
        "rm -f /usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/*.pyo\n"
        "rm -rf /usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/__pycache__\n"
        "exit 0\n"
    )
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz", format=tarfile.USTAR_FORMAT) as tar:
        _add_bytes_to_tar(tar, "./control", control.encode("utf-8"), mode=0o644)
        _add_bytes_to_tar(tar, "./postinst", postinst.encode("utf-8"), mode=0o755)
        _add_bytes_to_tar(tar, "./prerm", prerm.encode("utf-8"), mode=0o755)
    return buf.getvalue()


def _write_ar_archive(out_path, members):
    now = int(time.time())
    with open(out_path, "wb") as handle:
        handle.write(b"!<arch>\n")
        for name, data in members:
            header = "%-16s%-12d%-6d%-6d%-8o%-10d`\n" % (
                name, now, 0, 0, 0o100644, len(data)
            )
            handle.write(header.encode("ascii"))
            handle.write(data)
            if len(data) % 2 == 1:
                handle.write(b"\n")


def build(out_dir, version, fmt):
    if not os.path.isdir(out_dir):
        os.makedirs(out_dir)
    data_tar = _build_data_tar_gz()
    debian_binary = b"2.0\n"
    built = []
    if fmt in ("ipk", "all"):
        ipk_control = _build_control_tar_gz(
            version,
            "enigma2, python3-core",
            "Dado Player IPTV for Enigma2 (OpenATV/OpenPLi, Python 3)",
        )
        ipk_path = os.path.join(out_dir, "%s_%s_all.ipk" % (PACKAGE_NAME, version))
        _write_ar_archive(ipk_path, [
            ("debian-binary", debian_binary),
            ("control.tar.gz", ipk_control),
            ("data.tar.gz", data_tar),
        ])
        built.append(ipk_path)
    if fmt in ("deb", "all"):
        deb_control = _build_control_tar_gz(
            version,
            "enigma2 (>= 4.3), python (< 3.0)",
            "Dado Player IPTV for DreamOS (OE2.5/OE2.6, Python 2.7)",
        )
        deb_path = os.path.join(out_dir, "%s_%s_all.deb" % (PACKAGE_NAME, version))
        _write_ar_archive(deb_path, [
            ("debian-binary", debian_binary),
            ("control.tar.gz", deb_control),
            ("data.tar.gz", data_tar),
        ])
        built.append(deb_path)
    return built


def main():
    parser = argparse.ArgumentParser(description="Build Enigma2 .ipk and .deb packages")
    parser.add_argument("--out", default=os.path.join(ROOT, "dist"), help="Output directory")
    parser.add_argument("--version", default=DEFAULT_VERSION, help="Package version")
    parser.add_argument("--format", choices=("ipk", "deb", "all"), default="all", help="Package format")
    args = parser.parse_args()
    for path in build(args.out, args.version, args.format):
        print("%s (%d bytes)" % (path, os.path.getsize(path)))


if __name__ == "__main__":
    main()
