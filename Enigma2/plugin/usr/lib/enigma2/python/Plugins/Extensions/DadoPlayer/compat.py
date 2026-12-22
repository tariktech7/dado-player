# -*- coding: utf-8 -*-
"""Python 2.7 (DreamOS) and Python 3.x (OpenATV/OpenPLi) compatibility helpers."""
from __future__ import unicode_literals

import base64
import re
import sys

PY3 = sys.version_info[0] >= 3

if PY3:
    text_type = str
    string_types = (str,)
    integer_types = (int,)
    from urllib.request import Request, urlopen
    from urllib.error import HTTPError, URLError
    from urllib.parse import urlencode, urlparse, parse_qs, quote, unquote
    import queue as queue_mod
else:
    text_type = unicode  # noqa: F821
    string_types = (basestring,)  # noqa: F821
    integer_types = (int, long)  # noqa: F821
    from urllib2 import Request, urlopen, HTTPError, URLError
    from urllib import urlencode, quote, unquote
    from urlparse import urlparse, parse_qs
    import Queue as queue_mod


_URL_RE = re.compile(r"https?://\S+", re.IGNORECASE)
_CRED_RE = re.compile(r"(username|password|user|pass)=[^&\s\"']+", re.IGNORECASE)


def to_text(value):
    if value is None:
        return u""
    if isinstance(value, text_type):
        return value
    if isinstance(value, bytes):
        try:
            return value.decode("utf-8", "replace")
        except Exception:
            return value.decode("latin-1", "replace")
    try:
        return text_type(value)
    except Exception:
        return u""


def safe_error_text(value):
    """Strip URLs and query credentials from error messages before displaying or logging."""
    msg = to_text(value)
    msg = _URL_RE.sub(u"[URL]", msg)
    msg = _CRED_RE.sub(r"\1=[***]", msg)
    msg = msg.replace(u"\r", u" ").replace(u"\n", u" ").strip()
    if len(msg) > 180:
        msg = msg[:177] + u"..."
    return msg


def decode_b64_text(value):
    raw = to_text(value).strip()
    if not raw:
        return u""
    if not re.match(r"^[A-Za-z0-9+/]+={0,2}$", raw) or len(raw) % 4 != 0:
        return raw
    try:
        decoded = base64.b64decode(raw.encode("ascii"))
        text = decoded.decode("utf-8")
        for ch in text:
            code = ord(ch)
            if code < 32 and ch not in (u"\t", u"\n", u"\r"):
                return raw
        return text
    except Exception:
        return raw


def stable_hash(value):
    """Deterministic FNV-1a 32-bit hash matching the Dado Player web client."""
    text = to_text(value)
    h = 2166136261
    for ch in text:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return text_type(h)


def safe_quote(value):
    text = to_text(value)
    if PY3:
        return quote(text, safe=u"")
    return quote(text.encode("utf-8"), safe="")
