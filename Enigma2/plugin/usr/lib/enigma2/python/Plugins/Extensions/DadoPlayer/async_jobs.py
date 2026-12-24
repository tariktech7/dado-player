# -*- coding: utf-8 -*-
"""Run blocking network work off the Enigma2 UI thread."""
from __future__ import unicode_literals

import threading

from .compat import queue_mod


class Workers(object):
    """Threads that wait a moment for the next job. Starting one for every picture holds up the remote."""
    REST = 5

    def __init__(self):
        self._jobs = queue_mod.Queue()
        self._idle = 0
        self._lock = threading.Lock()

    def run(self, job):
        with self._lock:
            waiting = self._idle > 0
            if waiting:
                self._idle -= 1  # Reserved, so that no second job counts on the same thread.
        if waiting:
            self._jobs.put(job)
            return
        thread = threading.Thread(target=self._work, args=(job,))
        thread.daemon = True
        thread.start()

    def _work(self, job):
        while job is not None:
            job()
            job = None  # Do not hold on to it while waiting.
            with self._lock:
                self._idle += 1
            try:
                job = self._jobs.get(True, self.REST)
            except queue_mod.Empty:
                with self._lock:
                    if self._idle > 0:
                        self._idle -= 1
                        return
                job = self._jobs.get()  # One was promised at the last moment.


WORKERS = Workers()


class AsyncJobs(object):
    """Background worker pool posting results into a UI-polled queue.

    Enigma2 UI widgets may only be updated from the main reactor thread.
    Poll `drain()` from a short eTimer while work is pending.
    """

    def __init__(self):
        self._queue = queue_mod.Queue()
        self._token = 0
        self._pending = 0
        self._lock = threading.Lock()

    def cancel_all(self):
        with self._lock:
            self._token += 1
            self._pending = 0
        while True:
            try:
                self._queue.get_nowait()
            except queue_mod.Empty:
                break

    def has_pending(self):
        with self._lock:
            return self._pending > 0

    def submit(self, work, on_done, on_error=None):
        with self._lock:
            token = self._token
            self._pending += 1

        def runner():
            result = None
            error = None
            try:
                result = work()
            except Exception as exc:
                error = exc
            self._queue.put((token, result, error, on_done, on_error))

        WORKERS.run(runner)
        return token

    def drain(self, ready=lambda: True):
        handled = 0
        while ready():
            try:
                token, result, error, on_done, on_error = self._queue.get_nowait()
            except queue_mod.Empty:
                break
            with self._lock:
                if token != self._token:
                    continue
                if self._pending > 0:
                    self._pending -= 1
            handled += 1
            if error is not None:
                if on_error is not None:
                    on_error(error)
            else:
                on_done(result)
        return handled
