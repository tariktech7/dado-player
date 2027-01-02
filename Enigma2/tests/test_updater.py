import errno
import hashlib
import io
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import enigma_double  # noqa: F401

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_packages  # noqa: E402
from DadoPlayer import install_update, updater
from DadoPlayer.compat import HTTPError, URLError

PAYLOAD = b"synthetic package"


def release(number, preview=False, draft=False):
    tag = "enigma2-v" + number
    name = "enigma2-plugin-extensions-dadoplayer_%s-r0_all.ipk" % number
    return {"tag_name": tag, "prerelease": preview, "draft": draft, "assets": [{
        "name": name, "browser_download_url": updater.RELEASES_PAGE + "/download/" + tag + "/" + name,
        "size": len(PAYLOAD), "digest": "sha256:" + hashlib.sha256(PAYLOAD).hexdigest(),
    }]}


class UpdaterTests(unittest.TestCase):
    def setUp(self):
        self.offer = updater.select_release([release("5.4.10")])
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)

    def test_numeric_version_stable_priority_and_drafts(self):
        data = [release("5.4.9"), release("5.4.10"), release("9.0.0", draft=True),
                release("5.5.0", preview=True), dict(release("8.5.0"), tag_name="v8.5.0")]
        self.assertEqual(updater.select_release(data)["version"], "5.4.10")
        self.assertEqual(updater.select_release(data, "5.4.10")["version"], "5.5.0")
        self.assertIsNone(updater.select_release(data, "5.5.0"))

    def test_a_beta_lies_between_the_stable_versions(self):
        order = ["1.0.10", "1.0.011", "1.0.0011", "1.0.11", "1.0.12"]
        self.assertEqual(sorted(reversed(order), key=updater.version_tuple), order)
        self.assertEqual([updater.version_label(number) for number in order[:4]],
                         ["1.0.10", "1.0.11 Beta 1", "1.0.11 Beta 2", "1.0.11"])
        self.assertEqual(build_packages.control_version("1.0.0011-r0"), "1.0.11~beta2-r0")
        data = [release(number, preview=True) for number in order]
        self.assertEqual(updater.select_release(data[:3], "1.0.10")["version"], order[2])
        self.assertEqual(updater.select_release(data[:4], order[2])["version"], "1.0.11")
        self.assertIsNone(updater.select_release(data[:3], "1.0.11"))

    def test_verified_download_and_cleanup(self):
        with patch.object(updater, "_request", return_value=io.BytesIO(PAYLOAD)) as request:
            path = updater.download(self.offer, threading.Event(), self.temporary.name)
        self.assertEqual(Path(path).read_bytes(), PAYLOAD)
        self.assertEqual(request.call_args[0][0], self.offer["url"])
        updater.discard(path)
        self.assertEqual(list(Path(self.temporary.name).iterdir()), [])

    def test_reject_foreign_url_no_digest_bad_size_and_checksum(self):
        cases = (("url", {"url": "https://foreign.invalid/package.ipk"}),
                 ("digest", {"digest": None}), ("size", {"size": len(PAYLOAD)-1}),
                 ("checksum", {"digest": "sha256:" + "0"*64}))
        for error, fields in cases:
            with patch.object(updater, "_request", return_value=io.BytesIO(PAYLOAD)) as request:
                with self.assertRaises(updater.UpdateError) as raised:
                    updater.download(dict(self.offer, **fields), threading.Event(), self.temporary.name)
                self.assertEqual(raised.exception.code, error)
                if error in ("url", "digest"):
                    request.assert_not_called()
            self.assertEqual(list(Path(self.temporary.name).iterdir()), [])
        policy = updater._Redirects(("github.com",) + updater.CDN)
        with self.assertRaises(updater.UpdateError):
            policy.redirect_request(None, None, 302, "", {}, "https://foreign.invalid/package")

    def test_network_rate_limit_and_space_errors(self):
        for code, error in (("limit", HTTPError(updater.API, 429, "", None, None)),
                            ("limit", HTTPError(updater.API, 403, "", None, None)),
                            ("network", URLError("offline"))):
            with patch.object(updater, "_request", side_effect=error):
                with self.assertRaises(updater.UpdateError) as result:
                    updater.check()
                self.assertEqual(result.exception.code, code)
        with patch.object(updater.tempfile, "mkdtemp", side_effect=OSError(errno.ENOSPC, "")):
            with self.assertRaises(updater.UpdateError) as result:
                updater.download(self.offer, threading.Event())
            self.assertEqual(result.exception.code, "space")

    def test_cancel_after_background_download_discards_file(self):
        job = updater.DownloadJob(self.offer)
        directory = Path(self.temporary.name, "private")
        directory.mkdir()
        path = directory / "package.ipk"
        path.write_bytes(PAYLOAD)
        with patch.object(updater, "download", return_value=str(path)):
            job.work()
        job.cancel()
        self.assertIsNone(job.take())
        self.assertFalse(directory.exists())

    def test_24_hour_rule(self):
        self.assertTrue(updater.auto_due({}, 100000))
        self.assertFalse(updater.auto_due({"auto_update_check": False}, 100000))
        self.assertFalse(updater.auto_due({"last_update_check": 100}, 100+86399))
        self.assertTrue(updater.auto_due({"last_update_check": 100}, 100+86400))

    def test_opkg_survives_detach_reports_failure_and_releases_package(self):
        class FakeConsole:
            def __init__(self):
                self.appClosed = []
            def execute(self, *args):
                self.args = args
                return 0

        for result in (7, 0):
            with patch.object(install_update, "restart_needed", False):
                directory = Path(self.temporary.name, str(result))
                directory.mkdir()
                path = directory / "package.ipk"
                path.write_bytes(PAYLOAD)
                called = []
                with patch.object(sys.modules["enigma"], "eConsoleAppContainer", FakeConsole, create=True):
                    installation = install_update.Installation(str(path), called.append)
                    installation.start("/usr/bin/opkg")
                self.assertEqual(installation.console.args, ("/usr/bin/opkg", "/usr/bin/opkg", "install", str(path)))
                if result == 0:
                    installation.notify = None
                    self.assertIs(install_update.active, installation)
                    self.assertTrue(path.exists())
                installation.console.appClosed[0](result)
                self.assertEqual(called, [7] if result else [])
                self.assertEqual(install_update.restart_needed, result == 0)
                self.assertFalse(directory.exists())
