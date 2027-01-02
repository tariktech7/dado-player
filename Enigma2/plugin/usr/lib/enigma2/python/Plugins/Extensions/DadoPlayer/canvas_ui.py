# -*- coding: utf-8 -*-
"""Main-thread Enigma2 adapter for the drawing API and artwork decoder."""
from __future__ import division, unicode_literals

from collections import OrderedDict
import math
import os
import tempfile

import enigma
from enigma import RT_HALIGN_CENTER, RT_HALIGN_LEFT, RT_HALIGN_RIGHT, eCanvas, ePicLoad, ePoint, eRect, eSize, gFont, gRGB
from Components.GUIComponent import GUIComponent
from Components.Pixmap import Pixmap
from Components.VideoWindow import VideoWindow
from Tools.LoadPixmap import LoadPixmap

from .artwork import tinted
from .compat import PY3, to_text
from .scene import HEIGHT, ROOT, WIDTH, damage, paint

ALIGN = {"left": RT_HALIGN_LEFT, "center": RT_HALIGN_CENTER, "right": RT_HALIGN_RIGHT}
FACES = []


def native(value):
    value = to_text(value)
    return value if PY3 else value.encode("utf-8")


def load_fonts():
    """Register the typeface of the other players once. Without it the box font steps in."""
    if FACES:
        return
    for name in ("Regular", "Semibold", "Bold"):
        path, face = native(os.path.join(ROOT, "fonts", "SourceSans3-%s.ttf" % name)), native("Dado" + name)
        try:
            if not os.path.isfile(path):
                raise IOError(path)
            try:
                enigma.addFont(path, face, 100, 0, 0)
            except TypeError:
                enigma.addFont(path, face, 100, 0)
        except Exception:
            face = native("Regular")
        FACES.append(face)


class Canvas(GUIComponent):
    """Paint only what differs from the picture that is already on screen."""
    GUI_WIDGET = eCanvas

    def __init__(self, scale):
        GUIComponent.__init__(self)
        self.scale = scale
        self.size = int(round(WIDTH * scale)), int(round(HEIGHT * scale))
        self.shown = None
        self.colors = {}
        self.fonts = {}
        load_fonts()

    def postWidgetCreate(self, instance):
        self.shown = None

    def _color(self, value):
        color = self.colors.get(value)
        if color is None:
            if len(self.colors) > 800:
                self.colors.clear()
            color = self.colors[value] = gRGB(value)
        return color

    def _fill(self, box, color):
        self.instance.fillRect(eRect(*box), self._color(color))

    def _text(self, command):
        _, box, text, weight, pixels, color, on, align = command
        font = self.fonts.get((weight, pixels))
        if font is None:
            font = self.fonts[weight, pixels] = gFont(FACES[weight], pixels)
        self.instance.writeText(eRect(*box), self._color(color), self._color(on), font, native(text), ALIGN[align])

    def draw(self, commands):
        if self.instance is None:
            return
        full = (0, 0) + self.size
        if self.shown is None:
            self.instance.setSize(eSize(*self.size))
            areas = [full]
        else:
            areas = damage(self.shown, commands)
            if sum(area[2] * area[3] for area in areas) > full[2] * full[3] * .7:
                areas = [full]
        for area in areas:
            paint(commands, area, self._fill, self._text, self.scale)
        self.shown = commands


class VideoHole(VideoWindow):
    """Where the preview plays. Enigma2 returns to the full screen as soon as it is hidden."""

    def __init__(self, scale, decoder=0):
        VideoWindow.__init__(self, decoder, int(round(WIDTH * scale)), int(round(HEIGHT * scale)))
        self.scale = scale
        self.box = None
        self.hide()

    def place(self, box):
        if box == self.box or self.instance is None:
            return
        self.box = box
        if box is None:
            self.hide()
            return
        x, y, width, height = [int(round(value * self.scale)) for value in box]
        self.instance.move(ePoint(x, y))
        self.instance.resize(eSize(width, height))
        self.show()


class Artwork(object):
    """Load the visible pictures a few at a time and keep the last ones decoded."""
    LIMIT = 90
    BYTES = 16 * 1024 * 1024
    PARALLEL = 4

    def __init__(self, screen, files, art, icons):
        self.screen = screen
        self.files = files
        self.cache = OrderedDict()
        self.slots = {"art": [None] * art, "icon": [None] * icons}
        self.pictures = []
        self.wanted = []
        self.active = set()
        self.decoders = {}
        self.backdrop = None
        self.backdrop_shown = None
        self.clearing = None
        self.closed = False
        self.held = False
        self.decoded = []
        self.local = {}
        for name, slots in self.slots.items():
            for index in range(len(slots)):
                screen["%s%d" % (name, index)] = Pixmap()

    def close(self):
        self.closed = True
        self.wanted = []
        self.decoders.clear()
        self.decoded = []
        self.cache.clear()

    def hold(self):
        """The list moves. Enigma2 shrinks pictures on the thread that reads the remote, so they wait."""
        self.held = True

    def release(self):
        self.held = False
        finished, self.decoded = self.decoded, []
        for finish in finished:
            finish()
        self._next()

    def clear(self, finished):
        self.clearing = finished
        self._next()

    def render(self, scene):
        self.backdrop = scene.backdrop
        self.wanted = [(url, size, fit, on) for url, size, fit, on, _, _, _ in scene.pictures]
        if self.backdrop:
            self.wanted.append(self.backdrop[0])
        self._place("icon", scene.icons, self._local)
        self.pictures = scene.pictures
        self._paint()
        self._next()

    def ready(self, key):
        """The decoded backdrop. Until it is there the page keeps its plain ground."""
        return self.cache.get(key) is not None

    def request(self, key):
        """Load a picture that is not part of the page yet."""
        if key not in self.cache and key not in self.wanted:
            self.wanted.append(key)
            self._next()

    def _paint(self):
        self._place("art", self.pictures, lambda picture: self.cache.get(picture[:4]))
        self._show_backdrop()

    def _show_backdrop(self):
        if "backdrop" not in self.screen:
            return
        component, canvas = self.screen["backdrop"], self.screen["canvas"].instance
        pixmap = self.cache.get(self.backdrop[0]) if self.backdrop else None
        if component.instance is None or canvas is None or (self.backdrop, pixmap) == self.backdrop_shown:
            return
        self.backdrop_shown = self.backdrop, pixmap
        # Only a picture behind the page needs the slower translucent canvas.
        canvas.setAlphatest(2 if pixmap else 0)
        if pixmap is None:
            component.hide()
            return
        (_, (width, height), _, _), (left, top, share) = self.backdrop
        component.instance.setPixmap(pixmap)
        if hasattr(component.instance, "getPixmapSize") and hasattr(component.instance, "setScale"):
            # The picture fills its place. The canvas above hides what sticks out.
            component.instance.setScale(1)
            size = component.instance.getPixmapSize()
            factor = max(float(width) / max(1, size.width() - 2), float(height) / max(1, size.height() - 2))
            wide, high = int(math.ceil(size.width() * factor)), int(math.ceil(size.height() * factor))
            # Its last line and column may be unpainted, see _decode.
            spare = int(math.ceil(factor * 2))
            left, top = left - max(0, wide - width - spare) // 2, top - int(max(0, high - height - spare) * share)
            width, height = wide, high
        component.instance.move(ePoint(left, top))
        component.instance.resize(eSize(width, height))
        component.hide()
        component.show()

    def _local(self, picture):
        key = picture[0]
        if key not in self.local:
            name, color = key
            path = os.path.join(ROOT, "icons", name + ".png")
            self.local[key] = LoadPixmap(native(path)) if color is None else self._tinted(path, color)
        return self.local[key]

    def _tinted(self, path, color):
        """Enigma2 only loads files. The coloured one exists just for that moment."""
        handle, copy = tempfile.mkstemp(prefix="dado-icon-", suffix=".png")
        try:
            with open(path, "rb") as source:
                data = tinted(source.read(), color)
            with os.fdopen(handle, "wb") as target:
                target.write(data)
            return LoadPixmap(native(copy))
        except (IOError, OSError, ValueError):
            return LoadPixmap(native(path))
        finally:
            os.unlink(copy)

    def _place(self, name, pictures, find):
        slots = self.slots[name]
        for index in range(len(slots)):
            component = self.screen["%s%d" % (name, index)]
            widget = component.instance
            if widget is None:
                continue
            picture = pictures[index] if index < len(pictures) else None
            pixmap = find(picture) if picture else None
            if (picture, pixmap) == slots[index]:
                continue
            slots[index] = picture, pixmap
            if pixmap is None:
                component.hide()
                continue
            (width, height), (left, top), (seen_width, seen_height), radius = picture[1], picture[4], picture[5], picture[6]
            widget.setPixmap(pixmap)
            if hasattr(widget, "getPixmapSize"):
                size = widget.getPixmapSize()
                # A small picture sits in the middle, a larger one is cut.
                left += max(0, (width - size.width()) // 2)
                top += max(0, (height - size.height()) // 2)
                seen_width, seen_height = min(seen_width, size.width()), min(seen_height, size.height())
            if hasattr(widget, "setCornerRadius"):
                # Where the page cuts it, a picture ends with a straight edge.
                corners = (15 if seen_width == width else 5) & (15 if seen_height == height else 3)
                widget.setCornerRadius(radius if corners else 0, corners)
            widget.move(ePoint(left, top))
            widget.resize(eSize(seen_width, seen_height))
            component.show()

    def _next(self):
        if self.closed or self.held or not getattr(self.screen, "execing", False):
            return
        if self.clearing is not None:
            if self.active:
                return
            finished, self.clearing = self.clearing, None
            self.active.add("clear")
            self.cache.clear()
            self._paint()

            def clear_done(ok):
                self.active.discard("clear")
                finished(ok)
                self._next()
            self.screen._submit_art(self.files.clear, lambda _: clear_done(True), lambda _: clear_done(False))
            return
        for key in self.wanted:
            if len(self.active) >= self.PARALLEL:
                return
            if key not in self.cache and key not in self.active:
                self._fetch(key)

    def _fetch(self, key):
        self.active.add(key)
        self.screen._submit_art(lambda: self.files.get(key[0]), lambda found: self._decode(key, found),
                                lambda _: self._complete(key, None))

    def _decode(self, key, found):
        if self.closed or self.held or not found or key not in self.wanted:
            # A title that scrolled away is loaded again when it comes back.
            self._complete(key, None, remember=not found)
            return
        path, (width, height) = found
        _, (box_width, box_height), fit, on = key
        if fit != "contain" and width and height:
            # Fill the box and cut the rest, unless the picture would need too much memory.
            factor = max(float(box_width) / width, float(box_height) / height)
            if fit == "backdrop":
                # Shown larger by the box itself. More than this costs time and memory.
                factor = min(factor, math.sqrt(1280 * 720.0 / (width * height)))
            if width * height * factor * factor < max(1000000, box_width * box_height * 1.6):
                # ePicLoad may leave its last line and column unpainted. The page cuts them off.
                box_width, box_height = int(round(width * factor)) + 1, int(round(height * factor)) + 1
        decoder = ePicLoad()
        self.decoders[key] = decoder
        decoder.setPara((box_width, box_height, 1, 1, 0, 1, "#00%06x" % on))

        def finish():
            self.decoders.pop(key, None)
            self._complete(key, decoder.getData())

        def loaded(*_args):
            # PictureData arrives via ePicLoad's message pump on the GUI thread.
            decoder.PictureData.get().remove(loaded)
            if self.held:
                self.decoded.append(finish)
            else:
                finish()

        decoder.PictureData.get().append(loaded)
        if decoder.startDecode(native(path)):
            decoder.PictureData.get().remove(loaded)
            self.decoders.pop(key, None)
            self._complete(key, None)

    def _complete(self, key, pixmap, remember=True):
        self.active.discard(key)
        if self.closed:
            return
        if remember:
            self.cache[key] = pixmap
            self._trim()
        if self.screen.execing:
            if key[2] == "backdrop" and pixmap is not None:
                self.screen.render()  # The page can lay its shadow on the picture now.
            else:
                self._paint()
            self._next()

    def _trim(self):
        used = sum(key[1][0] * key[1][1] * 4 for key, value in self.cache.items() if value is not None)
        for old in list(self.cache):
            if len(self.cache) <= self.LIMIT and used <= self.BYTES:
                return
            if old not in self.wanted:
                if self.cache.pop(old) is not None:
                    used -= old[1][0] * old[1][1] * 4
