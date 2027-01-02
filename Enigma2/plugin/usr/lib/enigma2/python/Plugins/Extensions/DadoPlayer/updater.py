# -*- coding: utf-8 -*-
"""Release selection and verified downloads. No receiver dependencies."""
from __future__ import unicode_literals

import errno
import hashlib
import hmac
import json
import os
import re
import tempfile
import threading

from . import __version__
from .compat import HTTPError, Request, URLError, integer_types, string_types, urlparse

try:
    from urllib.request import HTTPRedirectHandler, build_opener
except ImportError:
    from urllib2 import HTTPRedirectHandler, build_opener

REPOSITORY = "tariktech7/dado-player"
RELEASES_PAGE = "https://github.com/" + REPOSITORY + "/releases"
API = "https://api.github.com/repos/" + REPOSITORY + "/releases?per_page=30"
TIMEOUT = 15
INTERVAL = 24 * 60 * 60
MAX_SIZE = 8 * 1024 * 1024
VERSION_PATTERN = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+\Z")
DIGEST_PATTERN = re.compile(r"^sha256:([a-fA-F0-9]{64})\Z")
CDN = ("release-assets.githubusercontent.com", "objects.githubusercontent.com",
       "github-releases.githubusercontent.com")


class UpdateError(Exception):
    def __init__(self, code):
        Exception.__init__(self, code)
        self.code = code


def version_tuple(text):
    """Comparable numbers. Zeros in front of the last one count the beta: 1.0.011 is 1.0.11 Beta 1.

    Plugins up to 1.0.10 only know plain numbers and still see such a beta as newer.
    """
    if not isinstance(text, string_types) or not VERSION_PATTERN.match(text):
        return ()
    numbers = tuple(int(part) for part in text.split("."))
    beta = len(text.split(".")[2]) - len(str(numbers[2]))
    return numbers + (not beta, beta)


def version_label(text):
    major, minor, patch, final, beta = version_tuple(text)
    return "%d.%d.%d" % (major, minor, patch) + ("" if final else " Beta %d" % beta)


def auto_due(settings, now):
    last = settings.get("last_update_check", 0)
    return settings.get("auto_update_check", True) and (not last or now - last >= INTERVAL)


def select_release(releases, installed=__version__):
    candidates = []
    if not isinstance(releases, list):
        raise UpdateError("response")
    for release in releases:
        if not isinstance(release, dict) or release.get("draft"):
            continue
        tag = release.get("tag_name")
        if not isinstance(tag, string_types) or not tag.startswith("enigma2-v"):
            continue
        number = tag[len("enigma2-v"):]
        version = version_tuple(number)
        if not version or version <= version_tuple(installed):
            continue
        name = "enigma2-plugin-extensions-dadoplayer_%s-r0_all.ipk" % number
        assets = release.get("assets")
        for asset in assets if isinstance(assets, list) else ():
            if isinstance(asset, dict) and asset.get("name") == name:
                info = {"version": number, "name": name, "url": asset.get("browser_download_url"),
                        "size": asset.get("size"), "digest": asset.get("digest")}
                candidates.append((not release.get("prerelease"), version, info))
                break
    return max(candidates, key=lambda row: row[:2])[2] if candidates else None


def _permitted(url, hosts):
    try:
        parts = urlparse(url)
        return parts.scheme == "https" and parts.netloc.lower() in hosts
    except (ValueError, TypeError, AttributeError):
        return False


class _Redirects(HTTPRedirectHandler):
    def __init__(self, hosts):
        self.allowed_hosts = hosts

    def redirect_request(self, req, fp, code, msg, headers, new_url):
        if not _permitted(new_url, self.allowed_hosts) or (
            urlparse(new_url).netloc.lower() == "github.com" and not new_url.startswith(RELEASES_PAGE + "/download/")
        ):
            raise UpdateError("url")
        return HTTPRedirectHandler.redirect_request(self, req, fp, code, msg, headers, new_url)


def _request(url, hosts):
    request = Request(url, headers={"User-Agent": "DadoPlayer-Enigma2"})
    return build_opener(_Redirects(hosts)).open(request, timeout=TIMEOUT)


def _network_error(exc):
    if isinstance(exc, HTTPError) and exc.code in (403, 429):
        return UpdateError("limit")
    if getattr(exc, "errno", None) in (errno.ENOSPC, getattr(errno, "EDQUOT", errno.ENOSPC)):
        return UpdateError("space")
    return UpdateError("network")


def check(installed=__version__):
    try:
        response = _request(API, ("api.github.com",))
        try:
            data = response.read(MAX_SIZE+1)
        finally:
            response.close()
    except (URLError, IOError, OSError) as exc:
        raise _network_error(exc)
    if len(data) > MAX_SIZE:
        raise UpdateError("response")
    try:
        releases = json.loads(data.decode("utf-8"))
    except (ValueError, UnicodeError):
        raise UpdateError("response")
    return select_release(releases, installed)


def discard(path):
    if path:
        try:
            os.unlink(path)
        except OSError:
            pass
        try:
            os.rmdir(os.path.dirname(path))
        except OSError:
            pass


def download(info, cancelled, root="/tmp"):
    version = info["version"]
    name = "enigma2-plugin-extensions-dadoplayer_%s-r0_all.ipk" % version
    url = RELEASES_PAGE + "/download/enigma2-v" + version + "/" + name
    if not version_tuple(version) or info["url"] != url or info["name"] != name:
        raise UpdateError("url")
    expected_size = info["size"]
    if type(expected_size) is bool or not isinstance(expected_size, integer_types) or not 1 <= expected_size <= MAX_SIZE:
        raise UpdateError("size")
    digest = info["digest"]
    expected = DIGEST_PATTERN.match(digest) if isinstance(digest, string_types) else None
    if not expected:
        raise UpdateError("digest")
    path = None
    finished = False
    try:
        if cancelled.is_set():
            return None
        directory = tempfile.mkdtemp(prefix="dado-update-", dir=root)
        path = os.path.join(directory, name)
        response = _request(url, ("github.com",) + CDN)
        try:
            sha = hashlib.sha256()
            remaining = expected_size
            with open(path, "wb") as file_handle:
                while not cancelled.is_set():
                    chunk = response.read(min(65536, remaining+1))
                    if not chunk:
                        break
                    remaining -= len(chunk)
                    if remaining < 0:
                        raise UpdateError("size")
                    sha.update(chunk)
                    file_handle.write(chunk)
            if cancelled.is_set():
                return None
            if remaining:
                raise UpdateError("size")
            if not hmac.compare_digest(sha.hexdigest().encode("ascii"), expected.group(1).lower().encode("ascii")):
                raise UpdateError("checksum")
        finally:
            response.close()
        finished = True
        return path
    except (URLError, IOError, OSError) as exc:
        raise _network_error(exc)
    finally:
        if not finished and path:
            discard(path)


class DownloadJob(object):
    """Own the temp file even if the screen closes before receiving the result."""
    def __init__(self, info):
        self.info = info
        self.cancelled = threading.Event()
        self.lock = threading.Lock()
        self.path = None

    def work(self):
        path = download(self.info, self.cancelled)
        with self.lock:
            if not self.cancelled.is_set():
                self.path = path
                return
        discard(path)

    def take(self):
        with self.lock:
            path, self.path = self.path, None
            return path

    def cancel(self):
        self.cancelled.set()
        discard(self.take())
