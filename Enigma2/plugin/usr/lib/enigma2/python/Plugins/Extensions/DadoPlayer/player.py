# -*- coding: utf-8 -*-
"""Full screen playback: channels with zapping, films and episodes with a time line."""
from __future__ import division, unicode_literals

import os
import time

from enigma import iPlayableService
from Components.ActionMap import ActionMap
from Components.ServiceEventTracker import ServiceEventTracker

from .canvas_ui import native
from .catalog_ui import END_MARGIN, epg_summary
from .cinema import CinemaPages
from .models import KIND_EPISODE, KIND_LIVE, item_key
from .pages import Pages
from .scene import BOLD, CLEAR, HEIGHT, SEMIBOLD, THEMES, WIDTH, Scene, glass, layer
from .stage import Stage

PTS = 90000  # Enigma2 counts play positions in 90 kHz ticks.
SEEK_SECONDS = 10
HIDE_MS = 2000
INK = 0x0C2134
AUDIO_CODES = {"de": ("de", "deu", "ger", "german", "deutsch"), "en": ("en", "eng", "english"),
               "tr": ("tr", "tur", "turkish", "türkçe"), "fr": ("fr", "fra", "fre", "french", "français"),
               "es": ("es", "spa", "spanish", "español"), "it": ("it", "ita", "italian", "italiano"),
               "ar": ("ar", "ara", "arabic")}


def short_time(seconds):
    seconds = max(0, int(seconds))
    minutes = "%02d:%02d" % (seconds % 3600 // 60, seconds % 60)
    return "%d:%s" % (seconds // 3600, minutes) if seconds >= 3600 else minutes


class Aspect(object):
    """How the driver shows pictures that are narrower or wider than the screen."""
    ROOT = "/proc/stb/video/"
    # The drivers call the picture with bars at the sides "panscan".
    CHOICES = {"fit": (("panscan", "pillarbox"), ("letterbox",)),
               "stretch": (("bestfit", "auto", "scale", "full"), ("bestfit", "auto", "scale", "full"))}

    def __init__(self):
        self.before = {}

    def _read(self, name):
        try:
            with open(os.path.join(self.ROOT, name)) as handle:
                return handle.read().strip()
        except (IOError, OSError):
            return ""

    def _write(self, name, value):
        try:
            with open(os.path.join(self.ROOT, name), "w") as handle:
                handle.write(native(value))
        except (IOError, OSError):
            pass

    def apply(self, mode):
        """Any other mode returns to what the box was set to."""
        for name, wanted in zip(("policy", "policy2"), self.CHOICES.get(mode, ((), ()))):
            choices = self._read(name + "_choices").split()
            value = next((value for value in wanted if value in choices), None)
            if value is None:
                if name in self.before:
                    self._write(name, self.before.pop(name))
                continue
            self.before.setdefault(name, self._read(name))
            self._write(name, value)

    def restore(self):
        self.apply(None)


class Player(Stage):
    QUEUES = ("jobs", "art_jobs")

    def __init__(self, session, library, item, position=0, running=False, untracked=False):
        Stage.__init__(self, session, library.store, library.fhd, library.art.files, player=True)
        self.library = library
        self.untracked = untracked
        self.running = running
        self.fallbacks = library.fallbacks if running else []
        self.aspect = Aspect()
        self.controls = True
        self.menu = False  # The arrow keys walk through the buttons instead of the film.
        self.popup = False
        self.notice_text = ""
        self.following = None
        self.epg_asked = None
        self._reset(item, position)
        self.hide_timer = self._timer(self._hide)
        self.notice_timer = self._timer(self._end_notice)
        self.epg_timer = self._timer(self._load_programme)
        self.position_timer = self._timer(self._track)
        actions = {
            "ok": self.ok, "cancel": self.back, "close": self.back, "menu": self.menu_key,
            "left": lambda: self.arrow(-1, 0), "right": lambda: self.arrow(1, 0),
            "up": lambda: self.arrow(0, -1), "down": lambda: self.arrow(0, 1),
            "red": lambda: self.leave("lock"), "green": self.green, "yellow": self.favorite, "blue": self.blue,
            "chplus": lambda: self.channel_key(1), "chminus": lambda: self.channel_key(-1),
            "info": self.show_tracks, "showEPGList": self.show_programme,
            "playpauseService": self.toggle, "pauseService": self.toggle, "stop": self.back,
            "seekBack": lambda: self.seek(-SEEK_SECONDS), "seekFwd": lambda: self.seek(SEEK_SECONDS)}
        actions.update((digit, lambda digit=digit: self.digit(digit)) for digit in "0123456789")
        self["actions"] = ActionMap(["OkCancelActions", "DirectionActions", "ColorActions", "MenuActions",
                                     "ChannelSelectEPGActions", "InfoActions", "NumberActions", "InfobarSeekActions",
                                     "MediaPlayerActions"],
                                    {native(key): action for key, action in actions.items()}, -2)
        self.events = ServiceEventTracker(screen=self, eventmap={
            iPlayableService.evEOF: self._ended, iPlayableService.evTuneFailed: self._failed,
            iPlayableService.evUser + 12: self._failed, iPlayableService.evVideoSizeChanged: self._started})
        self.onFirstExecBegin.append(self._begin)
        self.onShown.append(self._on_shown)
        self.onClose.append(self._cleanup)

    def _reset(self, item, position=0):
        self.item = item
        self.held = ("bar", "play")
        self.state = "loading"  # loading, playing, paused, ended or error
        self.error = ""
        self.resume = self.position = int(position or 0)
        self.duration = 0
        self.skip = 0
        self.language_done = False
        self.following = None

    @property
    def live(self):
        return self.item["kind"] == KIND_LIVE

    # Playback

    def _begin(self):
        self.aspect.apply(self.settings["aspect"])
        if self.running:
            self.state = "playing"
        else:
            self._start(self.library.player_types())
        self._opened()

    def _start(self, types):
        self.fallbacks = list(types[1:])
        self.state, self.error = "loading", ""
        if not self.library.start_service(self.item, types[0]):
            self._failed()

    def _opened(self):
        """A new title is on screen."""
        self.position_timer.start(1000, False)
        if self.live:
            self.library.remember(self.item)
            self.epg_timer.start(500, True)
        elif self.item["kind"] == KIND_EPISODE:
            self._find_following()
        self.wake()

    def _on_shown(self):
        if self.execing:
            self.render()

    def retry(self):
        self.resume = self.position
        self._start(self.library.player_types())
        self.wake()

    def _started(self):
        if self.state == "loading":
            self.state = "playing"
            self.wake()

    def _failed(self):
        if self.state == "error":
            return
        if self.fallbacks:
            # Automatic mode: another player of the box may know the format.
            self._start(self.fallbacks)
            return
        self.state = "error"
        self.error = self.t("Video kann nicht abgespielt werden. Codec, Format oder Netzwerkzugriff prüfen.",
                            "Video cannot be played. Check codec, format, or network access.")
        if not self.live:
            self.held = ("bar", "retry")
        self.wake()

    def _ended(self):
        if self.live:
            self.state, self.error = "error", self.t("Wiedergabe beendet.", "Playback ended.")
        else:
            self.state = "ended"
            self.position = self.duration
            self._remember()
            self.held = ("bar", "next" if self.following else "play")
            self.menu = True
        self.wake()

    def _remember(self):
        if not self.live and not self.untracked and (self.duration or self.position) and self.state != "loading":
            self.library.remember(self.item, self.position, self.duration)

    def _service(self, name):
        service = self.session.nav.getCurrentService()
        return getattr(service, name)() if service else None

    def _track(self):
        """Follow the position while playing: it is gone once the service stops."""
        self._prefer_language()
        seek = self._service("seek")
        if not seek or self.state in ("ended", "error"):
            return
        failed, position = seek.getPlayPosition()[:2]
        position = 0 if failed or position < 0 else position // PTS
        if self.state == "loading" and position:
            self._started()
        if self.live:
            return
        failed, length = seek.getLength()[:2]
        if not failed and length > 0:
            self.duration = int(length // PTS)
            if self.resume:
                target, self.resume = self.resume, 0
                if target < self.duration:
                    self._seek_to(target)
                return
        if self.skip:
            self.skip -= 1
        elif position and not self.resume:
            self.position = int(position)
        if self.controls and self.execing:
            self.render()

    def _seek_to(self, target):
        seek = self._service("seek")
        if seek:
            seek.seekTo(target * PTS)
            self.position = target
            self.skip = 1  # The driver still answers with the old place for a moment.

    def seek(self, seconds):
        if not self.modal and not self.live and self.duration and self.state in ("playing", "paused"):
            self._seek_to(max(0, min(self.position + seconds, self.duration - 5)))
        self.wake()

    def toggle(self):
        if self.modal or self.live:
            return
        if self.state in ("ended", "error"):
            if self.state == "ended":
                self.position = 0
            self.retry()
            return
        pause = self._service("pause")
        if pause and self.state != "loading":
            if self.state == "paused":
                pause.unpause()
                self.state = "playing"
            else:
                pause.pause()
                self.state = "paused"
        self.wake()

    def _find_following(self):
        """The episode after this one, for the button."""
        item, library = self.item, self.library
        series = library.catalogue.series_for(item)
        if not series:
            return

        def found(rows):
            keys = [row["id"] for row in rows]
            place = keys.index(item["id"]) + 1 if item["id"] in keys else len(rows)
            if self.item is item and place < len(rows):
                self.following = rows[place]
                self.changed()
        rows = library.episodes_of(series)
        if rows:
            found(rows)
        else:
            self._submit(self.jobs, lambda: library.client.load_episodes(series), found, lambda _: None)

    def play_following(self):
        item = self.following
        self._remember()
        row = None if self.untracked else self.library.watched(item)
        position = row["position"] if row and row["position"] < row["duration"] - END_MARGIN else 0
        self._reset(item, position)
        self._start(self.library.player_types())
        self._opened()

    # Channels

    def tune(self, item):
        if item["id"] == self.item["id"]:
            self.wake()
            return
        self.library.note_live(item)
        self._reset(item)
        self._start(self.library.player_types())
        self._opened()

    def zap(self, step):
        rows = self.library.zap_list(self.item)
        place = next((index for index, row in enumerate(rows) if row["id"] == self.item["id"]), 0)
        if len(rows) > 1:
            self.tune(rows[(place + step) % len(rows)])
        else:
            self.wake()

    def channel_key(self, step):
        if self.live and not self.modal:
            self.zap(step)

    def digit(self, digit):
        if self.modal:
            if self.modal["kind"] == "pin":
                self.pin_digit(digit)
        elif self.live and digit == "0" and self.library.previous_live:
            item = self.library.previous_live
            if self.store.locked(self.library.pid, item):
                self.authorize(lambda: self.tune(item), item["name"])
            else:
                self.tune(item)

    def _load_programme(self):
        item, library = self.item, self.library
        if not self.live or library.programme(item) is not None or self.epg_asked == item["id"]:
            return
        self.epg_asked = item["id"]

        def loaded(rows):
            library.epg[item["id"]] = time.time(), rows
            self.epg_asked = None
            if self.item is item:
                self.changed()
            else:
                self.epg_timer.start(500, True)
        self._submit(self.jobs, lambda: library.client.load_short_epg(item), loaded, lambda _: loaded([]))

    # Keys

    def wake(self):
        """Bring the controls back for a moment."""
        self.controls = True
        self.hide_timer.start(HIDE_MS, True)
        self.changed()

    def _hide(self):
        if self.state != "playing" or self.modal or self.popup:
            return
        self.controls = self.menu = False
        self.held = ("bar", "play")
        self.changed()

    def close_modal(self):
        self.modal = None
        self.wake()

    def arrow(self, dx, dy):
        if self.modal:
            self.move(dx, dy)
        elif self.live:
            self.zap(-dy) if dy else self.wake()
        elif self.popup or self.menu:
            self.wake()
            self.move(dx, dy)
        elif dy:
            self.menu = True
            self.held = ("bar", "play") if self.state != "error" else ("bar", "retry")
            self.wake()
        else:
            self.seek(dx * SEEK_SECONDS)

    def _move(self, dx, dy):
        self._reach(None, dx, dy, ("aspect",) if self.popup else ("top", "bar"))

    def ok(self):
        if self.modal:
            self.activate()
        elif self.live:
            self.leave("list")
        elif not self.controls:
            self.menu = True
            self.wake()
        else:
            self.activate()

    def back(self):
        if self.modal:
            self.close_modal()
        elif self.popup:
            self.popup = False
            self.held = ("bar", "aspect")
            self.wake()
        else:
            self.leave("leave")

    def leave(self, action):
        if self.execing and not self.modal:
            self.close((action, self.item))

    def green(self):
        self.leave("list" if self.live else "live")

    def menu_key(self):
        if self.modal:
            return
        if self.live:
            self.show_tracks()
        else:
            self.menu = True
            self.wake()

    def favorite(self):
        if not self.modal:
            self.library.favorite(self.item)
            self.wake()

    def blue(self):
        if self.modal:
            return
        if self.live:
            modes = "fill", "fit", "stretch"
            current = self.settings["aspect"]
            self.set_aspect(modes[(modes.index(current) + 1) % 3 if current in modes else 0])
        else:
            self.toggle_popup()

    def toggle_popup(self):
        self.popup = not self.popup
        self.menu = True
        self.held = ("aspect", self.settings["aspect"]) if self.popup else ("bar", "aspect")
        self.wake()

    def aspects(self):
        return (("fill", self.t("Automatisch", "Automatic")), ("fit", self.t("Einpassen", "Fit")),
                ("stretch", self.t("Strecken", "Stretch")))

    def set_aspect(self, value):
        try:
            self.store.set_setting("aspect", value)
        except (IOError, OSError):
            pass  # It still counts for this title.
        self.aspect.apply(value)
        if self.popup:
            self.popup = False
            self.held = ("bar", "aspect")
        self.notice_text = dict(self.aspects())[value]
        self.notice_timer.start(1000, True)
        self.wake()

    def _end_notice(self):
        self.notice_text = ""
        self.changed()

    def show_programme(self):
        if self.modal:
            return
        text = self.item.get("description", "")
        if self.live:
            rows = self.library.programme(self.item) or (None, None)
            text = " ".join("%s: %s. %s" % (name, row["title"], row["description"]) for name, row in zip(
                (self.t("Jetzt", "Now"), self.t("Danach", "Next")), rows) if row)
        self.read(text or self.t("Keine Programmdaten verfügbar.", "No programme data available."), self.library.item_name(self.item))

    # Sound tracks

    def tracks(self):
        """(name, language) of every sound track."""
        tracks = self._service("audioTracks")
        rows = []
        for index in range(tracks.getNumberOfTracks() if tracks else 0):
            info = tracks.getTrackInfo(index)
            language, name = info.getLanguage() or "", info.getDescription() or ""
            rows.append((" · ".join(part for part in (language, name) if part) or "%d" % (index + 1), language.lower()))
        return tracks, rows

    def _prefer_language(self):
        wanted = AUDIO_CODES.get(self.settings["audio_language"])
        if self.language_done or not wanted or self.state != "playing":
            return
        tracks, rows = self.tracks()
        if not rows:
            return
        self.language_done = True
        for index, (_, language) in enumerate(rows):
            if any(part.strip() in wanted for part in language.split("/")):
                if index != tracks.getCurrentTrack():
                    tracks.selectTrack(index)
                return

    def show_tracks(self):
        if self.modal:
            return
        tracks, rows = self.tracks()
        done = self.t("Zurück zum Player", "Back to player")
        if len(rows) < 2:
            self.dialog("Audio", self.t("Keine umschaltbaren Tonspuren verfügbar.", "No alternate audio tracks available."),
                        [(done, None, False)])
            return

        def pick(place):
            self.language_done = True
            tracks.selectTrack(place)
            self.close_modal()
        self.open_modal("list", title="Audio", total=len(rows), index=max(0, tracks.getCurrentTrack()), pick=pick, cancel=done,
                        row=lambda place: (rows[place][0], place == tracks.getCurrentTrack()))

    def _cleanup(self):
        self._remember()
        self.aspect.restore()

    # Drawing

    def compose(self):
        scene = self.sheet = Scene(self.factor, THEMES[self.theme], clear=True)
        cinema = self.layout == "cinema"
        if cinema:
            self.colors = dict(panel=glass(0x0D0E12, .9), edge=None, button=(0xFFFFFF, .17), primary=(0xFFFFFF, .34),
                               focus=0xFFFFFF, muted=0xC5C9D1, scrim=(0x08090C, .9))
        else:
            self.colors = dict(panel=glass(0x101E32, .85), edge=glass(0x7592B5, .6), button=(0x325676, 1), primary=(0x295780, 1),
                               focus=0xADD8FF, muted=0xD0DEF0, scrim=(0x071321, .937))
        if self.controls:
            self._scrim()
            if self.live:
                self._live_bar()
            else:
                self._film_bar(cinema)
        self._feedback()
        if self.notice_text:
            width = max(180, scene.measure(self.notice_text, 27, SEMIBOLD) + 54)
            box = (WIDTH - width) / 2.0, HEIGHT * .14 - 27, width, 54
            scene.round(box, 14, self.colors["panel"], self.colors["edge"])
            scene.text(box, self.notice_text, 27, 0xF3F7FF, SEMIBOLD, "center", self.colors["panel"])
        if self.modal:
            scene.dim()
            (CinemaPages if cinema else Pages)(self, scene).modal(self.modal)
        return scene

    def _shadow(self, y):
        """Colour of the soft shadow at one height."""
        color, share = self.colors["scrim"]
        return glass(color, share * max(0, min(1, (y - 746) / 213.8)))

    def _scrim(self):
        for y in range(746, 960, 6):
            self.sheet.fill((0, y, WIDTH, 6), self._shadow(y + 3))
        self.sheet.fill((0, 962, WIDTH, 118), self._shadow(HEIGHT))

    def _button(self, key, box, label, action, below, primary=False, icon=None):
        scene = self.sheet
        focused = self.held == key and not self.modal
        on = self.colors["focus"] if focused else layer(below, *self.colors["primary" if primary else "button"])
        scene.round(box, 10, on, 0xF3F7FF if focused else None, 3)
        if icon:
            name, size = icon
            scene.icon((box[0] + (box[2] - size) / 2.0, box[1] + (box[3] - size) / 2.0, size, size), name,
                       0xFFD36B if name == "star" else INK if focused else 0xF3F7FF)
        else:
            scene.text(box, label, 22, INK if focused else 0xF3F7FF, align="center", on=on)
        scene.target(key, box, action)

    def _live_bar(self):
        scene, t, item, library = self.sheet, self.t, self.item, self.library
        panel = self.colors["panel"]
        box = 24, 34, scene.measure(t("← Zurück", "← Back"), 22) + 42, 54
        scene.round(box, 18, panel, self.colors["edge"])
        scene.text(box, t("← Zurück", "← Back"), 22, 0xF3F7FF, align="center", on=panel)
        on, x = self._shadow(HEIGHT), 77
        number = library.catalogue.number(item)
        if number:
            width = scene.measure("%s" % number, 64, BOLD)
            scene.text((x, 932, width + 10, 128), "%s" % number, 64, 0xC7E4FF, BOLD, on=on)
            x += width + 26
        scene.round((x, 940, 164, 112), 10, "panel")
        scene.art((x, 940, 164, 112), library.picture(item, 164), 10, "contain", "panel")
        x += 190
        right = 1843
        marked = item_key(item) in library.favorite_keys
        labels = (t("Elternsperre", "Parental lock"), t("Senderliste", "Channel list"), t("Favorit", "Favorite"),
                  t("Bildformat", "Aspect ratio"))
        for index in (3, 2, 1, 0):
            width = scene.measure(labels[index], 26, SEMIBOLD)
            left = right - 6 - width
            scene.text((left, 972, width + 6, 48), labels[index], 26, 0xF3F7FF, SEMIBOLD, on=on)
            if index == 2 and marked:
                scene.round((left - 24, 986, 19, 19), 9, 0xF9D66E)
                scene.round((left - 23, 987, 17, 17), 8, 0x071321)
            scene.round((left - 21, 989, 13, 13), 6, scene.theme["shortcuts"][index])
            right = left - 21 - 6 - 34
        rows = library.programme(item)
        now = rows[0] if rows else None
        room = right - x
        scene.text((x, 941 if now else 962, room, 68), item["name"], 54, 0xF3F7FF, BOLD, on=on)
        if now:
            scene.text((x, 1011, room, 41), now["title"], 32, self.colors["muted"], on=on)

    def _film_bar(self, cinema):
        scene, t, item, colors = self.sheet, self.t, self.item, self.colors
        if cinema:
            for y in range(0, 240, 6):
                scene.fill((0, y, WIDTH, 6), glass(0, .8 * (1 - (y + 3) / 240.0)))
            x, y, panel = 68, 40, glass(0, .6)
        else:
            x, y, panel = 24, 34, colors["panel"]
            scene.round((x, y, 780, 68), 16, panel, colors["edge"])
        back = t("← Zurück", "← Back")
        width = scene.measure(back, 22) + 26
        self._button(("top", "back"), (x + 13, y + 13, width, 42), back, self.back, panel)
        left = x + width + 31
        scene.text((left, y + 7, 300, 20), t("SERIE", "SERIES") if item["kind"] == KIND_EPISODE else t("FILM", "MOVIE"), 15,
                   colors["muted"], on=panel)
        scene.text((left, y + 27, x + 780 - 73 - left, 34), self.library.item_name(item), 25, 0xF3F7FF, BOLD, on=panel)
        marked = item_key(item) in self.library.favorite_keys
        self._button(("top", "star"), (x + 725, y + 13, 42, 42), "", self.favorite, panel,
                     icon=("star" if marked else "star-open", 22))
        x, width, y = (80, 1760, 924) if cinema else (204, 1512, 938)
        self._button(("bar", "play"), (x, y, 52, 42), "", self.toggle, self._shadow(y + 20), True,
                     icon=("pause" if self.state in ("playing", "loading") else "play", 24))
        on = self._shadow(y + 20)
        scene.text((x + 68, y, 90, 42), short_time(self.position), 20, colors["muted"], align="center", on=on)
        thick = 8 if cinema else 7
        bar = x + 174, y + (42 - thick) / 2.0, width - 280, thick
        scene.round(bar, 4, 0x4C6580)
        if self.duration:
            share = min(1, float(self.position) / self.duration)
            if share * bar[2] > thick:
                scene.round((bar[0], bar[1], bar[2] * share, thick), 4, 0xADD8FF)
        scene.text((x + width - 90, y, 90, 42), short_time(self.duration), 20, colors["muted"], align="center", on=on)
        right, y = x + width, y + 50
        rows = [("aspect", t("Bildformat", "Aspect ratio"), self.toggle_popup), ("audio", "Audio", self.show_tracks)]
        if self.following:
            rows.insert(0, ("next", t("Nächste Folge", "Next episode"), self.play_following))
        for key, label, action in rows:
            wide = scene.measure(label, 22) + 26
            self._button(("bar", key), (right - wide, y, wide, 42), label, action, self._shadow(y + 20))
            right -= wide + 8
        if self.popup:
            options = self.aspects()
            widths = [scene.measure(label, 22) + 26 for _, label in options]
            total = sum(widths) + 16 + 22
            x, y = (WIDTH - total) / 2.0, 850
            panel = 0x1A1D23 if cinema else colors["panel"]
            scene.round((x, y, total, 64), 16, panel, colors["edge"])
            x += 11
            for (value, label), wide in zip(options, widths):
                self._button(("aspect", value), (x, y + 11, wide, 42), label, lambda value=value: self.set_aspect(value), panel,
                             value == self.settings["aspect"])
                x += wide + 8

    def _feedback(self):
        """What is going on in the middle of the screen."""
        scene, t = self.sheet, self.t
        text, color = "", 0xF3F7FF
        if self.state == "error":
            text, color = self.error, 0xFF9FB0
        elif self.state == "loading":
            text, color = t("Stream wird geladen …", "Loading stream …"), self.colors["muted"]
        elif self.state == "ended":
            text = t("Wiedergabe beendet.", "Playback ended.")
        if not text:
            return
        ground = glass(0, .8)
        scene.round((384, 486, 1152, 79), 18, ground)
        scene.text((404, 486, 1112, 79), text, 28, color, align="center", on=ground, lines=2)
        if self.state == "error":
            label = t("Erneut versuchen", "Try again")
            width = scene.measure(label, 28) + 44
            self._button(("bar", "retry"), ((WIDTH - width) / 2.0, 585, width, 59), label, self.retry, CLEAR)
