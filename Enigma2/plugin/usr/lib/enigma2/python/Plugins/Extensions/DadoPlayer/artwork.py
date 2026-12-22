# -*- coding: utf-8 -*-
"""Bounded image download cache. No Enigma imports and no URLs on disk."""
from __future__ import unicode_literals

import hashlib
import os
import struct
import tempfile
from array import array

from .compat import to_text, urlopen, urlparse

MAX_FILE = 2 * 1024 * 1024
MAX_DISK = 24 * 1024 * 1024
MAX_PIXELS = 2560 * 1440
MAX_DISK_FILES = 240


class ImageUrls(object):
    """Keep the repeated URL origins and UTF-8 paths in compact catalogue storage."""
    MAX_ORIGINS = 128

    def __init__(self):
        self.origins = []
        self.origin_ids = {}
        self.path_data = bytearray()
        self.offsets = array("I", [0])
        self.path_origins = array("I")

    def add(self, url):
        url = to_text(url).strip()
        if not url.lower().startswith(("http://", "https://")):
            return None
        start = url.index("://") + 3
        stop = min([i for i in (url.find(ch, start) for ch in "/?#") if i >= 0] + [len(url)])
        if stop == start:
            return None
        origin = url[:stop]
        index = self.origin_ids.get(origin)
        if index is None:
            if len(self.origins) >= self.MAX_ORIGINS:
                return url
            index = len(self.origins)
            self.origins.append(origin)
            self.origin_ids[origin] = index
        self.path_origins.append(index)
        self.path_data.extend(url[stop:].encode("utf-8"))
        self.offsets.append(len(self.path_data))
        return len(self.path_origins)

    def get(self, reference):
        index = reference - 1
        if not 0 <= index < len(self.path_origins):
            return None
        path = self.path_data[self.offsets[index]:self.offsets[index+1]].decode("utf-8")
        return self.origins[self.path_origins[index]] + path


def image_dimensions(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR" and len(data) >= 24:
        return "png", struct.unpack(">II", data[16:24])
    if data.startswith(b"\xff\xd8"):
        i = 2
        while i + 8 < len(data) and data[i:i+1] == b"\xff":
            while data[i:i+1] == b"\xff":
                i += 1
            tag = data[i:i+1]
            i += 1
            if tag in (b"\xc0", b"\xc1", b"\xc2", b"\xc3"):
                h, w = struct.unpack(">HH", data[i+3:i+7])
                return "jpg", (w, h)
            if i + 2 > len(data):
                break
            length = struct.unpack(">H", data[i:i+2])[0]
            if length < 2:
                break
            i += length
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        if data[12:16] == b"VP8X" and len(data) >= 30:
            w, h = (1 + struct.unpack("<I", data[i:i+3] + b"\x00")[0] for i in (24, 27))
            return "webp", (w, h)
        if data[12:16] == b"VP8 " and len(data) >= 30 and data[23:26] == b"\x9d\x01\x2a":
            return "webp", tuple(n & 16383 for n in struct.unpack("<HH", data[26:30]))
        if data[12:16] == b"VP8L" and len(data) >= 25 and data[20:21] == b"\x2f":
            bits = struct.unpack("<I", data[21:25])[0]
            return "webp", ((bits & 16383)+1, ((bits >> 14) & 16383)+1)
    return None, (0, 0)


class ImageFiles(object):
    def __init__(self, path):
        self.path = path

    def _entries(self):
        if not os.path.isdir(self.path):
            return []
        rows = []
        for name in os.listdir(self.path):
            stem, ext = os.path.splitext(name)
            if len(stem) != 64 or ext not in (".png", ".jpg", ".webp"):
                continue
            path = os.path.join(self.path, name)
            try:
                info = os.stat(path)
                rows.append((info.st_mtime, info.st_size, path))
            except OSError:
                pass
        return sorted(rows, reverse=True)

    def clear(self):
        for _, _, path in self._entries():
            os.unlink(path)

    def get(self, url):
        if urlparse(url).scheme.lower() not in ("http", "https"):
            return None
        key = hashlib.sha256(url.encode("utf-8")).hexdigest()
        for ext in (".jpg", ".png", ".webp"):
            path = os.path.join(self.path, key + ext)
            if os.path.isfile(path):
                os.utime(path, None)
                return path
        response = urlopen(url, timeout=5)
        try:
            data = response.read(MAX_FILE + 1)
        finally:
            response.close()
        if len(data) > MAX_FILE:
            return None
        ext, (w, h) = image_dimensions(data)
        if not ext or w < 1 or h < 1 or max(w, h) > 4096 or w*h > MAX_PIXELS:
            return None
        if not os.path.isdir(self.path):
            os.makedirs(self.path, 0o700)
        path = os.path.join(self.path, key + "." + ext)
        fd, scratch = tempfile.mkstemp(dir=self.path)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
            os.rename(scratch, path)
        finally:
            if os.path.exists(scratch):
                os.unlink(scratch)
        total = len(data)
        index = 1
        for _, size, entry in self._entries():
            if entry == path:
                continue
            total += size
            index += 1
            if total > MAX_DISK or index > MAX_DISK_FILES:
                os.unlink(entry)
        return path
