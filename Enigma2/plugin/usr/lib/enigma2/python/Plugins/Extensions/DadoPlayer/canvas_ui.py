# -*- coding: utf-8 -*-
"""Main-thread Enigma2 adapter for the drawing API and artwork decoder."""
from __future__ import unicode_literals

from collections import OrderedDict
import os

from enigma import (RT_HALIGN_CENTER, RT_HALIGN_LEFT, RT_HALIGN_RIGHT, RT_VALIGN_CENTER,
                    eCanvas, ePicLoad, ePoint, eRect, eSize, gFont, gRGB)
from Components.GUIComponent import GUIComponent
from Components.Pixmap import Pixmap
from Tools.LoadPixmap import LoadPixmap

from .compat import to_text, PY3
from .presentation import ROOT
from .skins import ART_SLOTS


def native(value):
    value = to_text(value)
    return value if PY3 else value.encode("utf-8")


class Canvas(GUIComponent):
    GUI_WIDGET = eCanvas

    def __init__(self):
        GUIComponent.__init__(self)

    def postWidgetCreate(self, instance):
        pass

    def draw(self, scene, width, height):
        widget = self.instance
        if widget is None:
            return
        if getattr(self, "logical_size", None) != (width, height):
            widget.setSize(eSize(width, height))
            self.logical_size = (width, height)
        align = {"left": RT_HALIGN_LEFT, "center": RT_HALIGN_CENTER, "right": RT_HALIGN_RIGHT}
        for command in scene.commands:
            kind, box = command[:2]
            if kind == "fill":
                widget.fillRect(eRect(*box), gRGB(int(command[2][1:], 16)))
            elif kind == "text":
                text, font, fg, bg, direction = command[2:]
                widget.writeText(eRect(*box), gRGB(int(fg[1:], 16)), gRGB(int(bg[1:], 16)),
                                 gFont("Regular", font), native(text),
                                 align[direction] | RT_VALIGN_CENTER)


class Artwork(object):
    """Keep only one pending fetch/decode and keep pixmaps for the visible page."""
    LIMIT = 32
    BYTES = 6 * 1024 * 1024

    def __init__(self, screen, files):
        self.screen = screen
        self.files = files
        self.cache = OrderedDict()
        self.shown = [None] * ART_SLOTS
        self.visible = []
        self.pending = False
        self.clearing = None
        self.closed = False
        self.decoder = None
        self.local = {}
        for index in range(ART_SLOTS):
            screen["art%d" % index] = Pixmap()

    def close(self):
        self.closed = True
        self.visible = []
        self.cache.clear()

    def clear(self, finished):
        self.clearing = finished
        self._next()

    def render(self, scene):
        self.visible = []
        for command in scene.commands:
            if command[0] == "icon" or (command[0] == "art" and command[2] == "brand"):
                self.visible.append((command[2], command[1], None))
            elif command[0] == "art":
                self.visible.append((command[2], command[1], command[3]))
        self.visible = self.visible[:ART_SLOTS]
        self._paint()
        self._next()

    def _local(self, name):
        if name not in self.local:
            if name == "brand":
                path = os.path.join(ROOT, "brand.png")
            else:
                resolution = "fhd" if self.screen.fhd else "hd"
                path = os.path.join(ROOT, "icons", name + "-" + resolution + ".png")
            self.local[name] = LoadPixmap(native(path))
        return self.local[name]

    def _paint(self):
        for i in range(ART_SLOTS):
            component = self.screen["art%d" % i]
            widget = component.instance
            if widget is None:
                continue
            key = self.visible[i] if i < len(self.visible) else None
            pixmap = None
            if key:
                name, box, background = key
                pixmap = self._local(name) if background is None else self.cache.get((name, box[2:], background))
            if (key, pixmap) == self.shown[i]:
                continue
            self.shown[i] = key, pixmap
            if pixmap is None:
                component.hide()
                continue
            x, y, w, h = box
            widget.setPixmap(pixmap)
            size = widget.getPixmapSize() if hasattr(widget, "getPixmapSize") else eSize(w, h)
            pw, ph = size.width(), size.height()
            widget.setScale(1 if background is None else 0)
            if background is None:
                pw, ph = w, h
            widget.move(ePoint(x + (w - pw)//2, y + (h - ph)//2))
            widget.resize(eSize(pw, ph))
            component.show()

    def _next(self):
        if self.closed or self.pending or not getattr(self.screen, "execing", False):
            return
        if self.clearing is not None:
            finished, self.clearing = self.clearing, None
            self.pending = True
            self.cache.clear()
            self._paint()

            def clear_done(ok):
                self.pending = False
                finished(ok)

            self.screen._submit_art(self.files.clear, lambda _: clear_done(True), lambda _: clear_done(False))
            return
        for url, box, background in self.visible:
            key = url, box[2:], background
            if background is not None and key not in self.cache:
                self.pending = True
                self.screen._submit_art(lambda: self.files.get(url), lambda path: self._decode(key, path),
                                        lambda _: self._complete(key, None))
                return

    def _decode(self, key, path):
        if not path or (key not in [(url, box[2:], bg) for url, box, bg in self.visible] and self.clearing is None):
            self._complete(key, None, remember=bool(not path))
            return
        decoder = ePicLoad()
        self.decoder = decoder
        w, h = key[1]
        decoder.setPara((w, h, 1, 1, 0, 1, "#00" + key[2][1:]))

        def loaded(*_args):
            # PictureData arrives via ePicLoad's message pump on the GUI thread.
            decoder.PictureData.get().remove(loaded)
            self.decoder = None
            self._complete(key, decoder.getData())

        decoder.PictureData.get().append(loaded)
        if decoder.startDecode(native(path)):
            decoder.PictureData.get().remove(loaded)
            self.decoder = None
            self._complete(key, None)

    def _complete(self, key, pixmap, remember=True):
        self.pending = False
        if self.closed:
            return
        if remember:
            self.cache[key] = pixmap
        visible_keys = {(url, box[2:], bg) for url, box, bg in self.visible if bg is not None}
        used = sum(w*h*4 for (_, (w, h), _), value in self.cache.items() if value is not None)
        while len(self.cache) > self.LIMIT or used > self.BYTES:
            old = next((candidate for candidate in self.cache if candidate not in visible_keys), None)
            if old is None:
                break
            if self.cache.pop(old) is not None:
                used -= old[1][0]*old[1][1]*4
        if self.screen.execing:
            self._paint()
            self._next()
