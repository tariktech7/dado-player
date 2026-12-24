#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Write the letter widths of the shipped fonts, so the plugin can wrap and shorten texts exactly."""
from __future__ import print_function

import io
import json
import os
import struct

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, "..", "assets", "fonts")
TARGET = os.path.join(HERE, "plugin/usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/font-metrics.json")
CHARS = [chr(code) for part in ((0x20, 0x7F), (0xA0, 0x180), (0x370, 0x500), (0x1E00, 0x1F00), (0x2010, 0x2040),
                                (0x20A0, 0x20C0), (0x2100, 0x2200), (0x2500, 0x2720)) for code in range(*part)]


def widths(path):
    with open(path, "rb") as handle:
        data = handle.read()
    tables = {}
    for index in range(struct.unpack(">H", data[4:6])[0]):
        tag, _, offset, _ = struct.unpack(">4sIII", data[12 + 16 * index:28 + 16 * index])
        tables[tag] = offset
    units = struct.unpack(">H", data[tables[b"head"] + 18:tables[b"head"] + 20])[0]
    known = struct.unpack(">H", data[tables[b"hhea"] + 34:tables[b"hhea"] + 36])[0]
    cmap = tables[b"cmap"]
    glyphs = {}
    for index in range(struct.unpack(">H", data[cmap + 2:cmap + 4])[0]):
        start = cmap + struct.unpack(">HHI", data[cmap + 4 + 8 * index:cmap + 12 + 8 * index])[2]
        if struct.unpack(">H", data[start:start + 2])[0] != 12:
            continue
        for group in range(struct.unpack(">I", data[start + 12:start + 16])[0]):
            first, last, glyph = struct.unpack(">III", data[start + 16 + 12 * group:start + 28 + 12 * group])
            glyphs.update((code, glyph + code - first) for code in range(first, last + 1))
    result = {}
    for char in CHARS:
        glyph = glyphs.get(ord(char))
        if glyph:
            at = tables[b"hmtx"] + 4 * min(glyph, known - 1)
            result[char] = int(round(1000.0 * struct.unpack(">H", data[at:at + 2])[0] / units))
    return result


def main():
    fonts = [widths(os.path.join(FONTS, "SourceSans3-%s.ttf" % name)) for name in ("Regular", "Semibold", "Bold")]
    chars = [char for char in CHARS if all(char in font for font in fonts)]
    metrics = {"chars": "".join(chars), "widths": [[font[char] for char in chars] for font in fonts]}
    with io.open(TARGET, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(metrics, ensure_ascii=False, separators=(",", ":")) + "\n")
    print("%d Zeichen, %d Byte" % (len(chars), os.path.getsize(TARGET)))
    print("Fehlen: " + " ".join(char for char in "▶★▷‹›⌫✓⌄♥♡·…–„“”●○✕←↗" if char not in chars))


if __name__ == "__main__":
    main()
