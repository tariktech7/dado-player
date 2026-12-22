# -*- coding: utf-8 -*-
"""Generate transparent classic dashboard tile icons (96 px HD, 144 px FHD).

Mirrors the rounded icon plate and glyphs of `LibraryIcon` in
`SmartTV/client/src/app.tsx` and colors from `shared/classic-tile-palette.json`.
"""
from __future__ import unicode_literals

import json
import os

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(HERE)
PALETTE_PATH = os.path.join(REPO_ROOT, "shared", "classic-tile-palette.json")
ICON_DIR = os.path.join(
    HERE, "plugin", "usr", "lib", "enigma2", "python", "Plugins", "Extensions", "DadoPlayer", "icons"
)


def _hex(value):
    value = value.lstrip("#")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16), 255)


def _mix(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(4))


def _rounded_plate(size, light, shade):
    """Draw a vertical-gradient rounded square plate on a transparent canvas."""
    grad = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(grad)
    pad = int(round(size * 0.04))
    top_c = _hex(light)
    bot_c = _hex(shade)
    height = max(1, size - 2 * pad)
    for y in range(pad, size - pad):
        color = _mix(top_c, bot_c, float(y - pad) / float(max(1, height - 1)))
        draw.line([(pad, y), (size - pad - 1, y)], fill=color)
    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    radius = int(round(size * 0.27))
    mdraw.rounded_rectangle([pad, pad, size - pad - 1, size - pad - 1], radius=radius, fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    return out


def _draw_glyph(img, kind, ink_hex):
    """Draw the 48x48 viewBox glyph centered at 72% of the plate size."""
    size = img.size[0]
    draw = ImageDraw.Draw(img)
    ink = _hex(ink_hex)
    glyph_box = size * 0.68
    offset = (size - glyph_box) * 0.5
    scale = glyph_box / 48.0
    width = max(2, int(round(2.9 * scale)))

    def p(x, y):
        return (offset + x * scale, offset + y * scale)

    def polyline(points):
        pts = [p(x, y) for x, y in points]
        draw.line(pts, fill=ink, width=width, joint="curve")
        r = width * 0.5
        for x, y in (pts[0], pts[-1]):
            draw.ellipse([x - r, y - r, x + r, y + r], fill=ink)

    def rrect(x0, y0, x1, y1, rad):
        draw.rounded_rectangle(
            [p(x0, y0), p(x1, y1)],
            radius=int(round(rad * scale)),
            outline=ink,
            width=width,
        )

    if kind == "live":
        rrect(4, 10, 44, 36, 6)
        polyline([(15, 43), (33, 43)])
        polyline([(24, 36), (24, 43)])
        polyline([(12, 24), (19, 24), (23, 17), (27, 30), (31, 24), (36, 24)])
    elif kind == "vod":
        rrect(5, 5, 43, 43, 8)
        for yy in (13, 20, 28, 35):
            polyline([(11, yy), (16, yy)])
            polyline([(32, yy), (37, yy)])
        draw.polygon([p(20, 17), p(30, 24), p(20, 31)], fill=ink)
    elif kind == "series":
        # Draw back rounded card on a layer, erase the front-card region, then
        # composite cleanly onto the plate for seamless rounded corners.
        back = Image.new("RGBA", img.size, (0, 0, 0, 0))
        bdraw = ImageDraw.Draw(back)
        bdraw.rounded_rectangle(
            [p(12, 5), p(44, 32)],
            radius=int(round(5.0 * scale)),
            outline=ink,
            width=width,
        )
        # Clear front card silhouette + small bottom-left tail cleanly
        bdraw.rounded_rectangle(
            [p(2, 12), p(40, 43)],
            radius=int(round(7.0 * scale)),
            fill=(0, 0, 0, 0),
        )
        bdraw.rectangle([p(35, 29), p(46, 35)], fill=(0, 0, 0, 0))
        img.alpha_composite(back)
        # Front card with clean lines
        rrect(4, 14, 38, 41, 7)
        polyline([(12, 24), (30, 24)])
        polyline([(12, 31), (25, 31)])


def render_all():
    with open(PALETTE_PATH, "r", encoding="utf-8") as handle:
        palette = json.load(handle)
    if not os.path.isdir(ICON_DIR):
        os.makedirs(ICON_DIR)
    for kind in ("live", "vod", "series"):
        colors = palette[kind]
        for suffix, size in (("hd", 96), ("fhd", 144)):
            ss = size * 4
            img = _rounded_plate(ss, colors["icon-light"], colors["icon-shade"])
            _draw_glyph(img, kind, colors["icon-ink"])
            img = img.resize((size, size), Image.Resampling.LANCZOS)
            out_path = os.path.join(ICON_DIR, "classic-%s-%s.png" % (kind, suffix))
            img.save(out_path, "PNG")
            print("Saved %s (%dx%d)" % (out_path, size, size))


if __name__ == "__main__":
    render_all()
