# -*- coding: utf-8 -*-
"""Enigma2 descriptors and native playback."""
from __future__ import unicode_literals

import os

from enigma import eServiceReference, eTimer, getDesktop, iPlayableService
from Plugins.Plugin import PluginDescriptor
from Screens.ChoiceBox import ChoiceBox
from Screens.Screen import Screen
from Components.ActionMap import ActionMap
from Components.ServiceEventTracker import ServiceEventTracker

from .async_jobs import AsyncJobs
from .canvas_ui import Canvas, native
from .catalog_ui import epg_summary
from .compat import to_text
from .models import KIND_LIVE, PLAYER_EXTEPLAYER3, PLAYER_GSTPLAYER, PLAYER_GSTREAMER
from .modern import ModernScreen
from .storage import Store
from .presentation import player_scene, translate
from .skins import skin

PTS = 90000  # Enigma2 counts play positions in 90 kHz ticks.
SEEK_SECONDS = 30
STATUS_MS = 5000
EPG_DELAY_MS = 500
ACCESS_FILES = ("/tmp/dado.txt", "/media/*/dado.txt")
SERVICEAPP_DIR = "/usr/lib/enigma2/python/Plugins/SystemPlugins/ServiceApp"


def format_time(seconds):
    seconds = max(0, int(seconds))
    return u"%d:%02d:%02d" % (seconds // 3600, seconds % 3600 // 60, seconds % 60)


def _is_fhd():
    try:
        return getDesktop(0).size().width() >= 1900
    except Exception:
        return False


def _attach_timer(timer, callback):
    """Support both DreamOS (timeout.connect) and OpenATV/OpenPLi (callback.append)."""
    if hasattr(timer, "timeout") and hasattr(timer.timeout, "connect"):
        return timer.timeout.connect(callback)
    timer.callback.append(callback)
    return None


class DadoPlayerScreen(Screen):
    """Remote-friendly stream player: zapping for channels, seeking and resume for films."""

    def __init__(self, session, item, store, profile_id, playlist=None, resume=0,
                 client=None, epg_rows=None, services=None):
        self.fhd = _is_fhd()
        self.skin = skin(self.fhd, player=True)
        Screen.__init__(self, session)
        self.item = item
        self.store = store
        self.profile_id = profile_id
        self.playlist = playlist or []
        self.playlist_index = {row["id"]: index for index, row in enumerate(self.playlist)}
        self.client = client
        self.epg = epg_rows
        self.epg_jobs = AsyncJobs()
        self.epg_timer = eTimer()
        self._epg_conn = _attach_timer(self.epg_timer, self._poll_epg)
        self.epg_delay = eTimer()
        self._epg_delay_conn = _attach_timer(self.epg_delay, self._load_epg)
        self.services = services or service_types
        self.previous_service = session.nav.getCurrentlyPlayingServiceReference()
        self._resume = int(resume or 0)
        self._position = 0
        self._duration = 0
        self._paused = False
        self._failed = False
        self["canvas"] = Canvas()
        self.status = ""
        self.status_visible = True
        self._eof_pending = False
        self["actions"] = ActionMap(["OkCancelActions", "ColorActions", "DirectionActions",
                                     "MenuActions", "ChannelSelectEPGActions", "InfoActions"], {
            "cancel": self._close_player,
            "close": self._close_player,
            "red": self._close_player,
            "menu": self._context,
            "info": self._show_info,
            "showEPGList": self._show_info,
            "green": self._show_info,
            "yellow": self._favorite,
            "blue": self._show_info,
            "ok": self._on_ok,
            "left": lambda: self._seek(-SEEK_SECONDS),
            "right": lambda: self._seek(SEEK_SECONDS),
            "up": lambda: self._zap(1),
            "down": lambda: self._zap(-1),
            "chplus": lambda: self._zap(1),
            "chminus": lambda: self._zap(-1),
        }, -1)
        self._events = ServiceEventTracker(screen=self, eventmap={
            iPlayableService.evEOF: self._on_eof,
            iPlayableService.evTuneFailed: self._on_failed,
            iPlayableService.evUser + 12: self._on_failed,
        })
        self.hide_timer = eTimer()
        self._hide_conn = _attach_timer(self.hide_timer, self._hide_status)
        self.position_timer = eTimer()
        self._position_conn = _attach_timer(self.position_timer, self._track_position)
        self.onFirstExecBegin.append(self._start_playback)
        self.onShown.append(self._on_shown)
        self.onClose.append(self._cleanup)

    def _is_live(self):
        return self.item.get("kind") == KIND_LIVE

    def t(self, de, en):
        return translate(self.store.state["settings"]["language"], de, en)

    def _show_status(self, text, keep=False):
        self.status = to_text(text)
        self.status_visible = True
        self._draw()
        self.hide_timer.stop()
        if not keep:
            self.hide_timer.start(STATUS_MS, True)

    def _hide_status(self):
        if not self._paused and not self._failed:
            self.status_visible = False
            self["canvas"].hide()

    def _draw(self):
        if not self.status_visible:
            return
        status = self.status
        fraction = None
        if self._is_live():
            now, after, fraction = epg_summary(self.epg or [])
            if status == self.item["name"] and (now or after):
                status = "   ·   ".join(row["title"] for row in (now, after) if row)
        elif self._duration:
            fraction = float(self._position) / self._duration
            if status == self.item["name"]:
                status = "%s / %s" % (format_time(self._position), format_time(self._duration))
        scene = player_scene(self.fhd, self.item["name"], status, fraction,
                             self.t("OK  Player   ·   Menü  Optionen   ·   Zurück",
                                    "OK  Player   ·   Menu  Options   ·   Back"))
        self["canvas"].draw(scene, 1920 if self.fhd else 1280, 240 if self.fhd else 160)
        self["canvas"].show()

    def _on_shown(self):
        if self._eof_pending:
            self._eof_pending = False
            self.close()
        else:
            self._draw()
            self._schedule_epg()

    def _poll_epg(self):
        if not self.execing:
            return
        self.epg_jobs.drain()
        if not self.epg_jobs.has_pending():
            self.epg_timer.stop()

    def _load_epg(self):
        if not self.execing or self.epg_jobs.has_pending() or self.epg is not None:
            return
        item = self.item
        def loaded(rows):
            if self.item is item:
                self.epg = rows
                self._draw()
            else:
                self._schedule_epg()
        self.epg_jobs.submit(lambda: self.client.load_short_epg(item), loaded, lambda _: loaded([]))
        self.epg_timer.start(100, False)

    def _schedule_epg(self):
        if self._is_live() and self.client and self.epg is None:
            self.epg_delay.start(EPG_DELAY_MS, True)

    def _show_info(self):
        self._show_status(self.item["name"])
        self._schedule_epg()

    def _favorite(self):
        try:
            added = self.store.toggle_favorite(self.profile_id, self.item)
        except (IOError, OSError):
            added = None
        if added is None:
            label = self.t("Speichern fehlgeschlagen.", "Could not save.")
        elif added:
            label = self.t("Favorit gespeichert", "Favorite saved")
        else:
            label = self.t("Favorit entfernt", "Favorite removed")
        self._show_status(label)

    def _context(self):
        rows = [(self.t("Programm / Zeit", "Programme / time"), self._show_info),
                (self.t("Favorit", "Favorite"), self._favorite)]
        if not self._is_live():
            rows.extend([(self.t("Abspielen / Pause", "Play / Pause"), self._on_ok),
                         (self.t("30 Sekunden zurück", "Back 30 seconds"), lambda: self._seek(-SEEK_SECONDS)),
                         (self.t("30 Sekunden vor", "Forward 30 seconds"), lambda: self._seek(SEEK_SECONDS))])
        self.session.openWithCallback(lambda row: row[1]() if row else None, ChoiceBox,
                                      title=self.t("Optionen", "Options"), list=rows)

    def _start_playback(self):
        # Leaving before the jump to the saved spot must not lose that spot.
        self._position = self._resume
        self._duration = 0
        self._paused = False
        self._failed = False
        url = to_text(self.item.get("url", u""))
        if not url:
            self._failed = True
            self._show_status(self.t("Keine Stream-Adresse vorhanden.", "No stream address available."), keep=True)
            return
        try:
            player_type = self.store.state["settings"]["player_type"]
            if player_type not in self.services():
                player_type = PLAYER_GSTREAMER
            ref = eServiceReference(player_type, 0, native(url))
            ref.setName(native(self.item.get("name", u"Dado Player")))
            self.session.nav.playService(ref)
        except Exception:
            self._failed = True
            self._show_status(self.t("Wiedergabe fehlgeschlagen.", "Playback failed."), keep=True)
            return
        self._show_status(self.item.get("name", u""))
        if self._is_live():
            self._remember()
            self._schedule_epg()
        else:
            self.position_timer.start(1000, False)

    def _remember(self):
        try:
            self.store.remember(self.profile_id, self.item, self._position, self._duration)
        except Exception:
            pass  # A full flash partition must not stop playback.

    def _seekable(self):
        service = self.session.nav.getCurrentService()
        return service.seek() if service else None

    def _track_position(self):
        """Follow the position while playing: it is gone once the service stops."""
        seek = self._seekable()
        if not seek:
            return
        length = seek.getLength()
        position = seek.getPlayPosition()
        if not length[0] and length[1] > 0:
            self._duration = int(length[1] // PTS)
            if self._resume:
                target, self._resume = self._resume, 0
                if target < self._duration:
                    seek.seekTo(target * PTS)
                    self._position = target
                    self._show_status(self.t("Weiter ab {time}", "Resume at {time}").format(time=format_time(target)))
                return
        if not position[0] and position[1] > 0:
            self._position = int(position[1] // PTS)
            if self.execing:
                self._draw()

    def _seek(self, seconds):
        if self._is_live():
            return
        seek = self._seekable()
        if not seek or not self._duration:
            self._show_status(self.t("Spulen ist bei diesem Titel nicht möglich.", "Seeking is unavailable for this title."))
            return
        target = max(0, min(self._position + seconds, self._duration - 5))
        seek.seekTo(target * PTS)
        self._position = target
        self._show_status(u"%s / %s" % (format_time(target), format_time(self._duration)))

    def _zap(self, step):
        if not self._is_live() or len(self.playlist) < 2:
            return
        current = self.playlist_index.get(self.item.get("id"), 0)
        self.item = self.playlist[(current + step) % len(self.playlist)]
        self.epg = None
        self._start_playback()

    def _on_ok(self):
        if self._is_live():
            self._show_status(self.item.get("name", u""))
            return
        service = self.session.nav.getCurrentService()
        pauseable = service.pause() if service else None
        if not pauseable:
            return
        if self._paused:
            pauseable.unpause()
            self._paused = False
            self._show_status(self.item.get("name", u""))
        else:
            pauseable.pause()
            self._paused = True
            self._show_status(
                self.t("Pause", "Pause") + u" · %s / %s" % (format_time(self._position), format_time(self._duration)), keep=True
            )

    def _on_eof(self):
        if self._is_live():
            self._failed = True
            self._show_status(self.t("Der Sender hat die Übertragung beendet.", "The channel has ended the broadcast."), keep=True)
        else:
            self._position = 0
            if self.execing:
                self._close_player()
            else:
                self._eof_pending = True

    def _on_failed(self):
        self._failed = True
        self._show_status(
            self.t("Dieser Titel lässt sich nicht abspielen.", "This title cannot be played."), keep=True
        )

    def _cleanup(self):
        self.hide_timer.stop()
        self.position_timer.stop()
        self.epg_timer.stop()
        self.epg_delay.stop()
        self.epg_jobs.cancel_all()
        if not self._is_live() and not self._failed:
            if self._duration and self._position > self._duration * 0.95:
                self._position = 0
            self._remember()
        try:
            if self.previous_service:
                self.session.nav.playService(self.previous_service)
            else:
                self.session.nav.stopService()
        except Exception:
            pass

    def _close_player(self):
        if self.execing:
            self.close()



def service_types():
    types = [PLAYER_GSTREAMER]
    if os.path.isdir(SERVICEAPP_DIR):
        for kind, name in ((PLAYER_GSTPLAYER, "gstplayer"), (PLAYER_EXTEPLAYER3, "exteplayer3")):
            if any(os.access(os.path.join(path, name), os.X_OK) for path in ("/usr/bin", "/usr/local/bin")):
                types.append(kind)
    return types


class DadoMainScreen(ModernScreen):
    def __init__(self, session):
        ModernScreen.__init__(self, session, Store(), _is_fhd(), service_types, DadoPlayerScreen, ACCESS_FILES)


def main(session, **kwargs):
    session.open(DadoMainScreen)


def main_menu(menuid, **kwargs):
    return [("Dado Player", main, "dado_player", 55)] if menuid == "mainmenu" else []


def Plugins(**kwargs):
    return [
        PluginDescriptor(name="Dado Player", description="IPTV (Xtream & M3U)",
                         icon=native("plugin-fhd.png" if _is_fhd() else "plugin.png"),
                         where=[PluginDescriptor.WHERE_PLUGINMENU, PluginDescriptor.WHERE_EXTENSIONSMENU],
                         fnc=main, needsRestart=False),
        PluginDescriptor(name="Dado Player", where=PluginDescriptor.WHERE_MENU, fnc=main_menu, needsRestart=False),
    ]
