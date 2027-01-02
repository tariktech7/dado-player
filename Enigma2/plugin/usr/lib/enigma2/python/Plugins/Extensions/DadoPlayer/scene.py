# -*- coding: utf-8 -*-
"""One picture of the interface as plain drawing commands. No Enigma imports.

All sizes are those of the other Dado Players on their 1920 x 1080 stage. The
scene converts them to the pixels of the skin, so HD and Full HD look alike.
"""
from __future__ import division, unicode_literals

import json
import math
import os
from collections import OrderedDict

from .compat import to_text

ROOT = os.path.dirname(__file__)
WIDTH, HEIGHT = 1920, 1080
REGULAR, SEMIBOLD, BOLD = 0, 1, 2
LINE = 1.257  # Height of a line of Source Sans 3 in font sizes.
CLEAR = 0xFF000000  # Fully transparent: shows the video or the picture below.
CELL = 40


def read_json(name):
    with open(os.path.join(ROOT, name), "rb") as handle:
        return json.loads(handle.read().decode("utf-8"))


_metrics = read_json("font-metrics.json")
WIDTHS = [dict(zip(_metrics["chars"], row)) for row in _metrics["widths"]]
del _metrics
_pixels = {}
_wrapped = {}
_widths = {}


def text_width(text, weight, pixels):
    key = text, weight, pixels
    total = _widths.get(key)
    if total is None:
        if len(_widths) >= 3000:
            _widths.clear()
        total = _widths[key] = _text_width(text, weight, pixels)
    return total


def _text_width(text, weight, pixels):
    cache = _pixels.setdefault((weight, pixels), {})
    total = 0
    for char in text:
        width = cache.get(char)
        if width is None:
            em = WIDTHS[weight].get(char, 1000 if ord(char) > 0x2E7F else 600)
            width = cache[char] = int(round(em * pixels / 1000.0))
        total += width
    return total


def shorten(text, weight, pixels, width):
    if text_width(text, weight, pixels) <= width:
        return text
    width -= text_width("…", weight, pixels)
    used, end = 0, 0
    for end, char in enumerate(text):
        used += text_width(char, weight, pixels)
        if used > width:
            break
    return text[:end].rstrip() + "…"


def wrap(text, weight, pixels, width, lines):
    key = text, weight, pixels, width, lines
    if key in _wrapped:
        return _wrapped[key]
    result, line = [], ""
    words = text.split()
    for index, word in enumerate(words):
        longer = line + " " + word if line else word
        if line and text_width(longer, weight, pixels) > width:
            if len(result) == lines - 1:
                line = " ".join([line] + words[index:])
                break
            result.append(line)
            line = word
        else:
            line = longer
    if line:
        result.append(shorten(line, weight, pixels, width))
    if len(_wrapped) > 1500:
        _wrapped.clear()
    _wrapped[key] = result
    return result


def mix(below, above, share):
    """Colour of a translucent layer on an opaque one."""
    result = 0
    for shift in (16, 8, 0):
        low, high = below >> shift & 255, above >> shift & 255
        result |= int(round(low + (high - low) * share)) << shift
    return result


def glass(color, share):
    """A colour that lets the picture below shine through."""
    return color & 0xFFFFFF | int(round(255 * (1 - share))) << 24


def layer(below, color, share):
    """The colour of a translucent layer on another translucent one."""
    clear = (below >> 24 & 255) / 255.0
    solid = 1 - clear * (1 - share)
    return glass(mix(below & 0xFFFFFF, color, share / solid), solid) if solid else CLEAR


class Theme(object):
    """Named colours of one style, and the soft light behind the page."""

    def __init__(self, name, near=None, far=None, **colors):
        self.name = name
        self.near, self.far = near, far
        self.colors = colors
        self._cells = {}

    def __getitem__(self, name):
        return self.colors[name]

    def ground(self, x, y):
        color = self.colors["background"]
        if self.near is None:
            return color
        column, row = int(min(max(x, 0), WIDTH - 1)) // CELL, int(min(max(y, 0), HEIGHT - 1)) // CELL
        cell = self._cells.get((column, row))
        if cell is None:
            x, y = (column + .5) * CELL, (row + .5) * CELL
            cell = color
            for light, cx, cy, rx, ry in ((self.far, .91, .30, .63, .86), (self.near, .14, .08, .87, 1.10)):
                distance = math.hypot((x / WIDTH - cx) / rx, (y / HEIGHT - cy) / ry)
                cell = mix(cell, light, max(0, 1 - distance / .78))
            self._cells[column, row] = cell
        return cell


def _theme(name, near=None, far=None, **colors):
    base = dict(shortcuts=(0xFF737F, 0x70D69D, 0xF9D66E, 0x78B8FF), star=0xFFDA74, focus=0xFFFFFF, black=0)
    base.update(colors)
    return Theme(name, near, far, **base)


THEMES = {
    "blue": _theme(
        "blue", 0x305878, 0x263856, background=0x19334E, panel=0x224462, card=0x2A4B69, tile=0x2E5374, input=0x294B6B,
        text=0xEDF4FF, muted=0xBFD0E2, accent=0x91C9FF, primary=0x25689F, primary_text=0xFFFFFF, select=0x365F85,
        select_text=0x91C9FF, line=0x486B8A, edge=0x6B97BE, header=0x2E587C, header_line=0x5A81A5, back=0x295885,
        back_edge=0xA9CCEB, danger=0xFF9FB0, rail=0x17324B, shade=0x0C1B2C),
    "dark": _theme(
        "dark", 0x223A53, 0x29283C, background=0x101927, panel=0x182538, card=0x202F44, tile=0x273A51, input=0x202F44,
        text=0xEFF5F3, muted=0xA1AABD, accent=0x91B9E8, primary=0x295885, primary_text=0xFFFFFF, select=0x293D55,
        select_text=0x91B9E8, line=0x35445A, edge=0x56708F, header=0x1F2F45, header_line=0x44566E, back=0x295885,
        back_edge=0xA9CCEB, danger=0xFF8D9B, rail=0x0E1622, shade=0x0A111B),
    "light": _theme(
        "light", 0xDBEAFA, 0xE9E4F3, background=0xF7F8FA, panel=0xE8EEF5, card=0xFFFFFF, tile=0xE6EFF8, input=0xFFFFFF,
        text=0x181D26, muted=0x5F6B7D, accent=0x25689F, primary=0x25689F, primary_text=0xFFFFFF, select=0xDBEAF6,
        select_text=0x25689F, line=0xCBD7E3, edge=0x738EA9, header=0xEDF2F8, header_line=0xCBD7E3, back=0x295885,
        back_edge=0xA9CCEB, danger=0x9F3048, rail=0xE1E8F0, shade=0x0C1B2C, star=0x895200, focus=0x275681),
    "cinema": _theme(
        "cinema", background=0x0B0C0F, panel=0x15171C, card=0x1D2027, tile=0x272B34, input=0x1D2027, text=0xF4F5F7,
        muted=0xA9AEB9, accent=0x5AAEFF, primary=0xFFFFFF, primary_text=0x0B0C0F, select=0x2C313C, select_text=0xF4F5F7,
        line=0x2B2C2F, edge=0x272B34, header=0x0B0C0F, header_line=0x2D2F35, back=0x272B34, back_edge=0x272B34,
        danger=0xFF8D9B, rail=0x0B0C0F, shade=0x0B0C0F, ink=0x0B0C0F, ink_muted=0x454B57),
}


class Flow(object):
    """Cards in a row, a column or a grid that one arrow key walks through."""

    def __init__(self, total, columns=1, page=1):
        self.total = total
        self.columns = columns
        self.page = page
        self.keys = None  # Names in place of numbers.

    def step(self, index, dx, dy):
        """The next card, or None when the key leaves the group."""
        if dx:
            column = index % self.columns + dx
            index += dx
            return index if 0 <= column < self.columns and index < self.total else None
        target = index + dy * self.columns
        if 0 <= target < self.total:
            return target
        # A short last row still belongs to the way down.
        if dy > 0 and index // self.columns < (self.total - 1) // self.columns:
            return self.total - 1
        return None


class Rows(Flow):
    """Cards in rows of different length: every section begins a row of its own."""

    def __init__(self, rows, page=1):
        Flow.__init__(self, sum(map(len, rows)), 1, page)
        self.rows = rows

    def row_of(self, index):
        return next(number for number, row in enumerate(self.rows) if index in row)

    def step(self, index, dx, dy):
        number = self.row_of(index)
        row = self.rows[number]
        if dx:
            return index + dx if index + dx in row else None
        if not 0 <= number + dy < len(self.rows):
            return None
        target = self.rows[number + dy]
        return target[min(row.index(index), len(target) - 1)]


class Scene(object):
    def __init__(self, scale=1.0, theme=None, clear=False):
        self.scale = scale
        self.theme = theme or THEMES["blue"]
        full = 0, 0, self.px(WIDTH), self.px(HEIGHT)
        self.commands = [("fill", full, CLEAR) if clear else ("ground", full, self.theme)]
        self.pictures = []
        self.icons = []
        self.backdrop = None
        self.video = None
        self.targets = OrderedDict()
        self.flows = {}
        self.exits = {}
        self.first = None  # Zone of the focus on a fresh page.
        self.main = None  # Zone the menu leads to, when it is another one.
        self.clip = None
        self.veils = []

    def px(self, value):
        return int(math.floor(value * self.scale + .5))

    def bounds(self, box):
        x, y, width, height = box
        scale, floor = self.scale, math.floor
        left, top = int(floor(x * scale + .5)), int(floor(y * scale + .5))
        return left, top, int(floor((x + width) * scale + .5)) - left, int(floor((y + height) * scale + .5)) - top

    def color(self, value):
        return self.theme.colors[value] if isinstance(value, type("")) else value

    def ground(self, x, y):
        color = self.theme.ground(x, y)
        for (left, top, width, height), share in self.veils:
            if left <= x < left + width and top <= y < top + height:
                color = mix(color, 0, share)
        return color

    def tint(self, x, y, color, share):
        return mix(self.ground(x, y), self.color(color), share)

    def veil(self, box, share):
        """A slightly darker part of the page."""
        self.commands.append(("ground", self.bounds(box), self.theme, share))
        self.veils.append((box, share))

    def _clipped(self, box):
        if self.clip is None:
            return box
        return intersect(box, self.clip)

    def fill(self, box, color):
        box = self._clipped(self.bounds(box))
        if box:
            self.commands.append(("fill", box, self.color(color)))

    def round(self, box, radius, color, edge=None, width=1, end=None, across=False):
        """A filled box with round corners. With end the colour runs down, or across, to that one."""
        box = self.bounds(box)
        if not self._clipped(box):
            return
        thick = max(1, self.px(width)) if edge is not None else 0
        radius = min(self.px(radius), box[2] // 2, box[3] // 2)
        self.commands.append(("round", box, radius, self.color(color), self.color(edge) if edge is not None else None,
                              thick, self.color(end) if end is not None else None, self.clip, across))

    def text(self, box, text, size, color="text", weight=REGULAR, align="left", on=None, lines=1, leading=None,
             middle=True):
        """Write into the box and return the height of the lines that were needed."""
        x, y, width, height = box
        text = " ".join(to_text(text).split())
        if not text:
            return 0
        pixels = max(1, self.px(size))
        leading = leading or size * LINE
        rows = wrap(text, weight, pixels, self.px(width), lines)
        color = self.color(color)
        on = self.ground(x, y) if on is None else self.color(on)
        if middle:
            y += (height - leading * len(rows)) / 2.0
        start, room = self.px(x), self.px(width)
        for row in rows:
            left = start
            used = min(text_width(row, weight, pixels) + 2 * max(2, pixels // 8), max(room, 1))
            if align == "center":
                left += (room - used) // 2
            elif align == "right":
                left += room - used
            # Enigma2 sets its lines a little lower than a browser.
            top = self.px(y + leading / 2.0 - size * LINE / 2 - .6)
            self._line((left, top, used, int(pixels * LINE) + 2), row, weight, pixels, color, on, align)
            y += leading
        return leading * len(rows)

    def _line(self, line, row, weight, pixels, color, on, align):
        left, top, width, height = line
        if self.clip is not None and not contains(self.clip, line):
            edge, bottom = self.clip[0] + self.clip[2], self.clip[1] + self.clip[3]
            if left < self.clip[0] or top < self.clip[1] or left >= edge or top + 4 >= bottom:
                return
            if left + width > edge:
                while row and text_width(row, weight, pixels) > edge - left:
                    row = row[:-1]
                width, align = edge - left, "left"
            self.commands.append(("text", (left, top, width, height), row, weight, pixels, color, on, align))
            if top + height > bottom and bottom < self.px(HEIGHT):
                # Enigma2 only writes whole lines. The page covers what is too much.
                share = 1
                for (x, y, wide, high), veil in self.veils:
                    if self.px(x) <= left < self.px(x + wide) and self.px(y) <= bottom < self.px(y + high):
                        share *= 1 - veil
                self.commands.append(("ground", (left, bottom, width, top + height - bottom), self.theme, 1 - share))
            return
        self.commands.append(("text", line, row, weight, pixels, color, on, align))

    def spaced(self, x, y, text, size, spacing, color="accent", weight=REGULAR, on=None):
        """Small headings with wide letter spacing."""
        for char in text:
            width = text_width(char, weight, self.px(size)) / float(self.scale)
            if char != " ":
                self.text((x, y, width + size * .5, size * LINE), char, size, color, weight, on=on)
            x += width + spacing
        return x

    def measure(self, text, size, weight=REGULAR):
        return text_width(text, weight, self.px(size)) / float(self.scale)

    def art(self, box, url, radius=0, fit="cover", on="panel"):
        if url:
            box = self.bounds(box)
            seen = self._clipped(box)
            if seen and seen[:2] == box[:2]:
                self.pictures.append((url, box[2:], fit, self.color(on), box[:2], seen[2:], self.px(radius)))

    def icon(self, box, name, tint=None, drawn=None):
        """A picture of the package above everything else, in one colour if there is a tint."""
        size = self.px(box[2]), self.px(box[3])
        box = (self.px(box[0]), self.px(box[1])) + size
        seen = self._clipped(box)
        if seen and seen[:2] == box[:2]:
            # One drawn larger is cut to the box.
            name = "%s-%d" % (name, self.px(drawn) if drawn else size[0])
            self.icons.append(((name, self.color(tint) if tint is not None else None), size, None, None, box[:2], seen[2:], 0))

    def target(self, key, box, action=None, item=None):
        self.targets[key] = box, action, item

    def progress(self, box, share, color="accent", track="line"):
        x, y, width, height = box
        self.fill(box, track)
        share = min(1, max(0, share))
        if share:
            self.fill((x, y, width * share, height), color)

    def dim(self, share=.667):
        """Darken all that was drawn. What follows is a dialog on top of it."""
        def dark(value):
            if value is None:
                return None
            opaque = 1 - (value >> 24 & 255) / 255.0
            color = mix(value & 0xFFFFFF, 0, share) if opaque > .99 else 0
            return color if opaque > .99 else glass(color, 1 - (1 - opaque) * (1 - share))
        commands = []
        for command in self.commands:
            kind = command[0]
            if kind == "ground":
                before = command[3] if len(command) > 3 else 0
                command = kind, command[1], command[2], 1 - (1 - before) * (1 - share)
            elif kind == "fill":
                command = kind, command[1], dark(command[2])
            elif kind == "round":
                command = command[:3] + (dark(command[3]), dark(command[4]), command[5], dark(command[6]), command[7], command[8])
            elif kind == "text":
                command = command[:5] + (dark(command[5]), dark(command[6]), command[7])
            elif kind == "shade":
                command = command[:4] + (share,)
            commands.append(command)
        self.commands = commands
        # Pictures lie above the drawing and cannot be darkened. Icons take a darker colour.
        self.pictures = []
        self.icons = [((name, mix(tint, 0, share)),) + rest for (name, tint), rest in
                      ((icon[0], icon[1:]) for icon in self.icons) if tint is not None]
        self.targets.clear()
        self.flows.clear()
        self.exits.clear()
        self.veils = []

    def cover(self, box):
        """No icon may shine through this box."""
        box = self.bounds(box)
        self.icons = [icon for icon in self.icons if not intersect(icon[4] + icon[5], box)]

    def shade(self, kind, color):
        """Soft shadow on the backdrop, so that text stays readable."""
        self.commands.append(("shade", (0, 0, self.px(WIDTH), self.px(HEIGHT)), kind, self.color(color)))


def intersect(first, second):
    left, top = max(first[0], second[0]), max(first[1], second[1])
    right = min(first[0] + first[2], second[0] + second[2])
    bottom = min(first[1] + first[3], second[1] + second[3])
    return (left, top, right - left, bottom - top) if right > left and bottom > top else None


def contains(outer, inner):
    return (inner[0] >= outer[0] and inner[1] >= outer[1] and inner[0] + inner[2] <= outer[0] + outer[2] and
            inner[1] + inner[3] <= outer[1] + outer[3])


def union(first, second):
    left, top = min(first[0], second[0]), min(first[1], second[1])
    return (left, top, max(first[0] + first[2], second[0] + second[2]) - left,
            max(first[1] + first[3], second[1] + second[3]) - top)


def damage(old, new):
    """Areas that must be painted again to turn one picture into the other."""
    before, after = set(old), set(new)
    boxes = [command[1] for command in old if command not in after] + [
        command[1] for command in new if command not in before]
    if not boxes:
        return []
    # Edges instead of sizes: this runs on every key press and the box is slow.
    boxes = [(x, y, x + width, y + height) for x, y, width, height in boxes]
    texts = [(x, y, x + width, y + height) for x, y, width, height in [
        command[1] for command in new if command[0] == "text"]]
    changed = True
    while changed:
        changed = False
        merged = []
        for left, top, right, bottom in boxes:
            index = 0
            while index < len(merged):
                x, y, end, low = merged[index]
                if x < right and end > left and y < bottom and low > top:
                    left, top, right, bottom = min(left, x), min(top, y), max(right, end), max(bottom, low)
                    del merged[index]
                    index = 0
                else:
                    index += 1
            merged.append((left, top, right, bottom))
        boxes = merged
        # Text cannot be cut. A touched line is painted as a whole.
        for x, y, end, low in texts:
            for index, (left, top, right, bottom) in enumerate(boxes):
                if (x < right and end > left and y < bottom and low > top and
                        (x < left or y < top or end > right or low > bottom)):
                    boxes[index] = min(left, x), min(top, y), max(right, end), max(bottom, low)
                    changed = True
    return [(left, top, right - left, bottom - top) for left, top, right, bottom in boxes]


_corners = {}


def bands(box, radius):
    """Split a box with round corners into plain boxes, from top to bottom."""
    x, y, width, height = box
    if radius < 1:
        return [box]
    steps = _corners.get(radius)
    if steps is None:
        steps = []
        for row in range(radius):
            inset = int(round(radius - math.sqrt(radius ** 2 - (radius - row - .5) ** 2)))
            if steps and steps[-1][0] == inset:
                steps[-1][2] += 1
            else:
                steps.append([inset, row, 1])
        _corners[radius] = steps
    result = [(x + inset, y + row, width - 2 * inset, count) for inset, row, count in steps]
    if height > 2 * radius:
        result.append((x, y + radius, width, height - 2 * radius))
    result += [(x + inset, y + height - row - count, width - 2 * inset, count) for inset, row, count in reversed(steps)]
    return result


def _shade_alpha(kind, x, y):
    def ramp(value, *stops):
        for (start, low), (end, high) in zip(stops, stops[1:]):
            if value <= end:
                return low + (high - low) * max(0, value - start) / (end - start)
        return stops[-1][1]
    if kind == "stage":
        left, top = (x - 560) / 1360.0, y / 765.0
        if left < 0 or top > 1:
            return 1
        parts = (ramp(left, (0, 1), (.22, .82), (.52, .25), (.75, 0), (1, 0)),
                 ramp(1 - top, (0, 1), (.22, .88), (.52, .2), (.68, 0), (1, 0)),
                 ramp(top, (0, .75), (.19, 0), (1, 0)))
    else:
        parts = (ramp(x / float(WIDTH), (0, .97), (.42, .82), (.72, .32), (1, .12)),
                 ramp(1 - y / float(HEIGHT), (0, .9), (.38, .32), (.6, 0), (1, 0)))
    open_share = 1
    for part in parts:
        open_share *= 1 - part
    return 1 - open_share


_shades = {}


def shade_cells(kind, scale, color, dim=0):
    """The shadow as plain translucent boxes, equal neighbours in one."""
    key = kind, scale, color, dim
    if key not in _shades:
        cells = []
        for top in range(0, HEIGHT, 24):
            run = None
            for left in range(0, WIDTH, 24):
                share = _shade_alpha(kind, left + 12, top + 12)
                share = int(round((1 - (1 - share) * (1 - dim)) * 40)) / 40.0
                if run and run[1] == share:
                    run[2] = left + 24
                else:
                    run = [left, share, left + 24]
                    cells.append((top, run))
        px = lambda value: int(math.floor(value * scale + .5))
        shown = mix(color, 0, dim) if dim else color
        if len(_shades) > 3:
            _shades.clear()
        _shades[key] = [((px(left), px(top), px(right) - px(left), px(min(top + 24, HEIGHT)) - px(top)),
                         glass(shown, share)) for top, (left, share, right) in cells]
    return _shades[key]


def _hides(command, area):
    """Whether nothing below this command can be seen inside the area."""
    kind, box = command[0], command[1]
    if kind == "text" or kind == "shade" or not contains(box, area):
        return False
    if kind == "ground":
        return True
    if kind == "fill":
        return not command[2] >> 24
    _, _, radius, color, _, _, end, clip, _ = command
    if color >> 24 or end is not None and end >> 24 or clip and not contains(clip, area):
        return False
    # Beside or between the round corners.
    x, y, width, height = box
    return (contains((x + radius, y, width - 2 * radius, height), area) or
            contains((x, y + radius, width, height - 2 * radius), area))


def paint(commands, area, fill, text, scale):
    """Paint the commands inside one area. Texts are only written whole."""
    start = len(commands) - 1
    while start > 0 and not _hides(commands[start], area):
        start -= 1
    left, top, right, bottom = area[0], area[1], area[0] + area[2], area[1] + area[3]
    for command in commands[start:]:
        kind, box = command[0], command[1]
        x, y, width, height = box
        if x >= right or y >= bottom or x + width <= left or y + height <= top:
            continue
        if kind == "text":
            text(command)
            continue
        seen = intersect(box, area)
        if not seen:
            continue
        if kind == "fill":
            fill(seen, command[2])
        elif kind == "ground":
            _paint_ground(command, seen, fill, scale)
        elif kind == "shade":
            _paint_parts(shade_cells(command[2], scale, command[3], command[4] if len(command) > 4 else 0),
                         0, 0, None, seen, fill)
        else:
            _, _, radius, color, edge, thick, end, clip, across = command
            if clip:
                seen = intersect(seen, clip)
                if not seen:
                    continue
            _paint_parts(_round_parts(width, height, radius, color, edge, thick, end, across), x, y, box, seen, fill)


def _paint_parts(parts, x, y, whole, seen, fill):
    if whole == seen:
        for (left, top, width, height), color in parts:
            fill((x + left, y + top, width, height), color)
        return
    first, upper, last, lower = seen[0] - x, seen[1] - y, seen[0] + seen[2] - x, seen[1] + seen[3] - y
    run = None  # Inside the area most parts line up and become one box.
    for (left, top, width, height), color in parts:
        right, bottom = left + width, top + height
        if left >= last or top >= lower or right <= first or bottom <= upper:
            continue
        if left < first:
            left = first
        if top < upper:
            top = upper
        if right > last:
            right = last
        if bottom > lower:
            bottom = lower
        if run and run[2] == top and run[0] == left and run[1] == right and run[4] == color:
            run = left, right, bottom, run[3], color
            continue
        if run:
            fill((x + run[0], y + run[3], run[1] - run[0], run[2] - run[3]), run[4])
        run = left, right, bottom, top, color
    if run:
        fill((x + run[0], y + run[3], run[1] - run[0], run[2] - run[3]), run[4])


_rounds = {}


def _round_parts(width, height, radius, color, edge, thick, end, across):
    """The plain boxes of a round one, seen from its corner. The same few shapes return all the time."""
    key = width, height, radius, color, edge, thick, end, across
    parts = _rounds.get(key)
    if parts is None:
        box, parts = (0, 0, width, height), []
        if edge is not None:
            parts += _shape(box, radius, edge, None)
            box = thick, thick, width - 2 * thick, height - 2 * thick
            radius = max(0, radius - thick)
        parts += _shape(box, radius, color, end, across)
        if len(_rounds) >= 300:
            _rounds.clear()
        _rounds[key] = parts
    return parts


def _shape(box, radius, color, end, across=False):
    plain = [band for band in bands(box, radius) if band[2] > 0 and band[3] > 0]
    if end is None:
        return [(band, color) for band in plain]
    left, top, whole, height = box
    parts = []
    if across:
        step = max(8, whole // 40)
        for x, y, width, tall in plain:
            run = None
            while width > 0:
                part = min(step - (x - left) % step, width)
                shade = mix(color, end, (x + part / 2.0 - left) / whole)
                if run and run[1] == shade:
                    run = (run[0][0], y, run[0][2] + part, tall), shade
                    parts[-1] = run
                else:
                    run = (x, y, part, tall), shade
                    parts.append(run)
                x += part
                width -= part
        return parts
    step = max(4, height // 48)
    for x, y, width, tall in plain:
        run = None
        while tall > 0:
            # The same steps in every band, so that they line up across the box.
            row = (y - top) // step
            part = min((row + 1) * step - (y - top), tall)
            shade = mix(color, end, min(1, (row + .5) * step / height))
            if run and run[1] == shade:
                run = (x, run[0][1], width, run[0][3] + part), shade
                parts[-1] = run
            else:
                run = (x, y, width, part), shade
                parts.append(run)
            y += part
            tall -= part
    return parts


_grounds = {}


def _ground_row(theme, dim, scale, row):
    """One line of the background, equal neighbours in one."""
    key = id(theme), dim, scale, row
    found = _grounds.get(key)
    if found is None or found[0] is not theme:
        size, runs = CELL * scale, []
        top, bottom = int(math.floor(row * size + .5)), int(math.floor((row + 1) * size + .5))
        for column in range(int(math.ceil(WIDTH / float(CELL)))):
            color = theme.ground(column * CELL, row * CELL)
            end = int(math.floor((column + 1) * size + .5))
            if runs and runs[-1][1] == color:
                x, _, width, _ = runs[-1][0]
                runs[-1] = (x, top, end - x, bottom - top), color
            else:
                x = int(math.floor(column * size + .5))
                runs.append(((x, top, end - x, bottom - top), color))
        if len(_grounds) >= 400:
            _grounds.clear()
        found = _grounds[key] = theme, [(box, mix(color, 0, dim) if dim else color) for box, color in runs]
    return found[1]


def _paint_ground(command, area, fill, scale):
    theme, dim = command[2], command[3] if len(command) > 3 else 0
    if theme.near is None:
        fill(area, mix(theme["background"], 0, dim))
        return
    size = CELL * scale
    for row in range(int(area[1] / size), int((area[1] + area[3] - 1) / size) + 1):
        _paint_parts(_ground_row(theme, dim, scale, row), 0, 0, None, area, fill)
