# -*- coding: utf-8 -*-
"""Keep a running package installation alive independently of its screen."""
from __future__ import unicode_literals

import os

from .canvas_ui import native
from .updater import discard

active = None
restart_needed = False


def opkg_path():
    return next((path for path in ("/usr/bin/opkg", "/bin/opkg", "/usr/sbin/opkg")
                 if os.path.isfile(path) and os.access(path, os.X_OK)), None)


class Installation(object):
    def __init__(self, path, notify):
        self.path = path
        self.notify = notify
        self.console = None
        self.listeners = None

    def start(self, executable):
        global active
        active = self
        try:
            from enigma import eConsoleAppContainer
            self.console = eConsoleAppContainer()
            signal = self.console.appClosed
            self.listeners = signal.get() if hasattr(signal, "get") else signal
            self.listeners.append(self.finish)
            if self.console.execute(native(executable), native(executable), native("install"), native(self.path)):
                self.finish(-1)
        except Exception:
            if self.path:
                self.finish(-1)

    def finish(self, result):
        global active, restart_needed
        path, self.path = self.path, None
        if not path:
            return
        if self.listeners is not None and self.finish in self.listeners:
            self.listeners.remove(self.finish)
        discard(path)
        active = None
        if result == 0:
            restart_needed = True
        callback, self.notify = self.notify, None
        if callback:
            callback(result)
