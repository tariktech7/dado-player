# -*- coding: utf-8 -*-
"""Two channels side by side.

The window with the sound plays like any other channel on the main decoder. The other one uses the
decoder for picture in picture, which has no sound. When the sound moves, both windows swap decoders.
"""
from __future__ import division, unicode_literals

import re

from enigma import eServiceCenter, eServiceReference, iPlayableService, iServiceInformation
from Components.ActionMap import ActionMap
from Components.ServiceEventTracker import ServiceEventTracker

from .canvas_ui import VideoHole, native
from .catalog_ui import follow
from .cinema import CinemaPages
from .models import KIND_LIVE
from .pages import Pages
from .scene import BOLD, CLEAR, HEIGHT, SEMIBOLD, THEMES, WIDTH, Flow, Scene, glass
from .stage import Stage

BOXES = (12, 312, 939, 528), (969, 312, 939, 528)
FULL = 0, 0, WIDTH, HEIGHT
ROWS, ROW = 11, 67
CONTROLS_MS = 2500
STALLED = 8  # Seconds without progress until the silent window starts again.
RETRIES = 2
DVB = 1  # The only service type that plays on the second decoder.


def decoders():
    """How many videos the box can show at once."""
    try:
        try:
            from Components.SystemInfo import BoxInfo
            return BoxInfo.getItem("NumVideoDecoders", 1) or 1
        except ImportError:
            from Components.SystemInfo import SystemInfo
            return SystemInfo.get("NumVideoDecoders", 1) or 1
    except Exception:
        return 1


def plain_stream(url):
    """The second decoder reads transport streams only. Xtream servers offer both forms."""
    return re.sub(r"(/live/[^/?]+/[^/?]+/[^/?]+)\.m3u8$", r"\1.ts", url)


class Window(object):
    def __init__(self, item):
        self.item = item
        self.state = "loading"  # loading, ready or failed
        self.seconds = 0  # Since the start or the last progress.
        self.place = 0
        self.tries = 0
        self.good = 0  # Seconds it has played without a break.


class Multiview(Stage):
    def __init__(self, session, library):
        Stage.__init__(self, session, library.store, library.fhd, library.art.files, player="multiview")
        self.library = library
        self["video"] = VideoHole(self.factor)
        self["second"] = VideoHole(self.factor, 1)
        self.windows = [None, None]
        self.audible = None
        self.full = False
        self.controls = False
        self.picker = None  # {"window", "category", "offset"} while a channel is chosen.
        self.held = "window", 0
        self.chosen = 0  # The window the header button works on.
        self.main = self.other = None  # The windows that play on the two decoders.
        self.service = None
        self.fallbacks = []
        self.dual = decoders() > 1
        self.watch_timer = self._timer(self._watch)
        self.controls_timer = self._timer(self._hide_controls)
        actions = {"ok": self.ok, "cancel": self.back, "close": self.back,
                   "left": lambda: self.arrow(-1, 0), "right": lambda: self.arrow(1, 0),
                   "up": lambda: self.arrow(0, -1), "down": lambda: self.arrow(0, 1),
                   "chplus": lambda: self.page_key(-1), "chminus": lambda: self.page_key(1)}
        actions.update((digit, lambda digit=digit: self.digit(digit)) for digit in "0123456789")
        self["actions"] = ActionMap(["OkCancelActions", "DirectionActions", "ChannelSelectEPGActions", "NumberActions"],
                                    {native(key): action for key, action in actions.items()}, -2)
        self.events = ServiceEventTracker(screen=self, eventmap={
            iPlayableService.evEOF: self._main_failed, iPlayableService.evTuneFailed: self._main_failed,
            iPlayableService.evUser + 12: self._main_failed, iPlayableService.evVideoSizeChanged: self._main_ready})
        self.onFirstExecBegin.append(self._begin)
        self.onShown.append(self._on_shown)
        self.onClose.append(self._cleanup)

    def _begin(self):
        if getattr(self.session, "pipshown", False):
            # The picture in picture of the box would keep the second decoder.
            self.session.pipshown = False
            if hasattr(self.session, "pip"):
                del self.session.pip
        self.watch_timer.start(1000, False)
        if not self.settings.get("multiview_notice"):
            t = self.t
            text = [t("Multiview spielt mehrere Sender gleichzeitig. Erlaubt dein Anbieter nur eine Verbindung, kann es immer "
                      "wieder zu Stopps und Rucklern kommen.",
                      "Multiview plays several channels at once. If your provider allows only one connection, playback can "
                      "stop and stutter repeatedly.")]
            if not self.dual:
                text = [t("Dieser Receiver kann nur ein Video gleichzeitig zeigen. Es läuft jeweils der ausgewählte Sender, "
                          "der andere bleibt gespeichert.",
                          "This receiver can only show one video at a time. The selected channel plays, the other one stays "
                          "assigned.")]
            self.modal = dict(kind="dialog", index=0, title=t("Hinweis zu Multiview", "About Multiview"), text=text,
                              buttons=[(t("Verstanden", "Got it"), None, False)])

    def _on_shown(self):
        if self.execing:
            self.render()

    def _cleanup(self):
        self._stop_other()
        self.session.nav.stopService()

    def answer(self, action):
        self._noticed()
        Stage.answer(self, action)

    def close_modal(self):
        self._noticed()
        Stage.close_modal(self)

    def _noticed(self):
        if self.modal and self.modal["kind"] == "dialog" and not self.settings.get("multiview_notice"):
            try:
                self.store.set_setting("multiview_notice", True)
            except (IOError, OSError):
                pass  # It only appears again next time.

    # Playback

    def _sync(self):
        """Let both decoders play what the windows show."""
        main = self.windows[self.audible] if self.audible is not None else None
        other = self.windows[1 - self.audible] if self.dual and self.audible is not None and not self.full else None
        if self.other is not other:
            self._stop_other()
        if self.main is not main:
            self.main = main
            if main:
                main.tries = 0
                self._start_main()
            else:
                self.session.nav.stopService()
        if self.other is not other:
            self.other = other
            if other:
                other.tries = 0
                self._start_other()

    def _start_main(self):
        window = self.main
        window.state, window.seconds = "loading", 0
        types = self.library.player_types()
        self.fallbacks = list(types[1:])
        # The same address would otherwise not start again.
        self.session.nav.stopService()
        if not self.library.start_service(window.item, types[0]):
            self._main_failed()

    def _main_ready(self):
        if self.main and self.main.state == "loading":
            self.main.state = "ready"
            self.changed()

    def _main_failed(self):
        window = self.main
        if not window or window.state == "failed":
            return
        if window.state == "loading" and self.fallbacks:
            window.seconds = 0
            if self.library.start_service(window.item, self.fallbacks.pop(0)):
                return
        self._again(window, self._start_main)

    def _again(self, window, start):
        if window.good >= 30:
            window.tries = 0
        window.good = 0
        if window.tries < RETRIES:
            window.tries += 1
            start()
        else:
            window.state = "failed"
        self.changed()

    def _stop_other(self):
        service, self.service, self.other = self.service, None, None
        if service:
            service.stop()

    def _start_other(self):
        window = self.other
        window.state, window.seconds, window.place = "loading", 0, 0
        if self.service:
            self.service.stop()
        self.service = None
        try:
            reference = eServiceReference(DVB, 0, native(plain_stream(self.library.address(window.item))))
            reference.setName(native(window.item["name"]))
            service = eServiceCenter.getInstance().play(reference)
            if service and not service.setTarget(1, True):
                self.service = service
                service.start()
        except Exception:
            self.service = None
        if not self.service:
            window.state = "failed"
            self.changed()

    @staticmethod
    def _position(service):
        seek = service.seek() if service else None
        failed, position = seek.getPlayPosition()[:2] if seek else (True, 0)
        return 0 if failed or position < 0 else position

    def _watch(self):
        limit = self.settings["timeout_seconds"]
        for window in (self.main, self.other):
            if window and window.state == "ready":
                window.good += 1
        window = self.main
        if window and window.state == "loading":
            window.seconds += 1
            if self._position(self.session.nav.getCurrentService()):
                self._main_ready()
            elif window.seconds > limit:
                self._main_failed()
        window = self.other
        if not window or window.state == "failed" or not self.service:
            return
        window.seconds += 1
        place = self._position(self.service)
        if place != window.place:
            window.place, window.seconds = place, 0
        if window.state == "loading":
            info = self.service.info()
            if place or info and info.getInfo(iServiceInformation.sVideoWidth) > 0:
                window.state, window.seconds = "ready", 0
                self.changed()
            elif window.seconds > limit:
                self._again(window, self._start_other)
        elif window.place and window.seconds > STALLED:
            self._again(window, self._start_other)

    # Keys

    def arrow(self, dx, dy):
        if self.full and not self.modal:
            self._show_controls()
        else:
            self.move(dx, dy)

    def moved(self, before):
        if self.held[0] == "window":
            self.chosen = self.held[1]

    def page_key(self, step):
        if self.picker and not self.modal:
            self.turn_page(step)

    def digit(self, digit):
        if self.modal and self.modal["kind"] == "pin":
            self.pin_digit(digit)

    def ok(self):
        if self.full and not self.modal:
            if self.main.state == "failed":
                self._leave_full()
                self.open_picker(self.audible)
            else:
                self._show_controls()
        else:
            self.activate()

    def back(self):
        if self.modal:
            self.close_modal()
        elif self.picker:
            if self.picker["category"] is not None:
                self._show_rows(None, self.picker["category"])
            else:
                self.picker = None
                self.held = "window", self.chosen
            self.changed()
        elif self.full:
            self._leave_full()
            self.changed()
        elif self.execing:
            self.close()

    def _show_controls(self):
        self.controls = True
        self.controls_timer.start(CONTROLS_MS, True)
        self.changed()

    def _hide_controls(self):
        if self.controls:
            self.controls = False
            self.changed()

    def _leave_full(self):
        self.full = self.controls = False
        self.held = "window", self.audible
        self._sync()

    def press_window(self, index):
        window = self.windows[index]
        self.chosen = index
        if not window or window.state == "failed":
            self.open_picker(index)
        elif self.audible != index:
            self.audible = index
            self._sync()
        else:
            self.full, self.controls = True, False
            self._sync()
        self.changed()

    # Choosing a channel

    def open_picker(self, index):
        self.chosen = index
        self.picker = {"window": index}
        self._show_rows(None)
        self.changed()

    def _show_rows(self, category, marked="all"):
        """The categories, or the channels of one."""
        self.picker.update(category=category, offset=0)
        keys = [row[0] for row in self.library.categories(KIND_LIVE)]
        self.held = "pick", keys.index(marked) if category is None and marked in keys else 0

    def _open_category(self, key):
        self._show_rows(key)
        self.changed()

    def choose_channel(self, item):
        def assign():
            index = self.picker["window"]
            self.windows[index] = Window(item)
            self.audible = index
            self.picker = None
            self.held = "window", index
            self._sync()
            self.changed()
        if self.store.locked(self.library.pid, item):
            self.authorize(assign, item["name"])
        else:
            assign()

    # Drawing

    def _show(self, scene):
        Stage._show(self, scene)
        main = other = None
        if self.main and self.main.state != "failed":
            main = FULL if self.full else BOXES[self.audible]
        if self.other and self.other.state != "failed":
            other = BOXES[1 - self.audible]
        self["video"].place(main)
        self["second"].place(other)

    def compose(self):
        theme = THEMES[self.theme]
        scene = Scene(self.factor, theme, clear=True)
        pages = (CinemaPages if self.layout == "cinema" else Pages)(self, scene)
        if self.full:
            self._full_screen(scene, pages)
        else:
            scene.commands = [("fill", scene.commands[0][1], theme["background"])]
            self._header(scene, pages)
            for index in (0, 1):
                self._window(scene, pages, index)
            scene.first = "window"
            scene.exits = {"head": {"down": "~window"}, "window": {"up": "~head"}}
            if self.picker:
                scene.dim(.76)
                self._picker(scene, pages)
        if self.modal:
            scene.dim()
            pages.modal(self.modal)
        return scene

    def _back_button(self, pages, x):
        pages.button(("head", "back"), (x, 40, 204, 48), self.t("‹ Zurück", "‹ Back"), self.back, 22, SEMIBOLD, radius=14,
                     pad=4, color="back")

    def _header(self, scene, pages):
        box = 34, 24, 1852, 80
        pages.glass(box, 20)
        self._back_button(pages, 49)
        scene.text((275, 24, 1370, 80), "Multiview", 27, "text", BOLD, "center", pages.on_glass(box, WIDTH / 2.0))
        change = 1667, 40, 204, 48
        # A button without a channel to change is only a hint.
        pages.button(("head", "change"), change, self.t("Sender ändern", "Change channel"),
                     lambda: self.open_picker(self.chosen), 22, SEMIBOLD, pad=4, color="back",
                     enabled=bool(self.windows[self.chosen]))

    def _status(self, scene, box, text):
        ground = glass(0, .74)
        wide = scene.measure(text, 28) + 28
        chip = box[0] + (box[2] - wide) / 2.0, box[1] + (box[3] - 55) / 2.0, wide, 55
        scene.round(chip, 8, ground)
        scene.text(chip, text, 28, 0xFFFFFF, align="center", on=ground)

    def _note(self, window):
        """What stands in the middle of a window without a picture."""
        t = self.t
        if window.state == "failed":
            return t("Stream nicht verfügbar", "Stream unavailable")
        if window is not self.main and window is not self.other:
            return t("Zum Abspielen auswählen", "Select to play")
        return t("Lädt …", "Loading…") if window.state == "loading" else ""

    def _window(self, scene, pages, index):
        box, window = BOXES[index], self.windows[index]
        x, y, width, height = box
        if pages.focused("window", index):
            scene.round((x - 4, y - 4, width + 8, height + 8), 18, "focus")
        plays = window and window.state == "ready" and window in (self.main, self.other)
        scene.round(box, 14, CLEAR if plays else 0)
        scene.target(("window", index), box, lambda: self.press_window(index))
        if not window:
            middle = x + width / 2.0, y + height / 2.0
            scene.round((middle[0] - 28, middle[1] - 28, 56, 56), 28, 0, 0xFFFFFF, 2)
            scene.fill((middle[0] - 10, middle[1] - 1, 20, 3), 0xFFFFFF)
            scene.fill((middle[0] - 1, middle[1] - 10, 3, 20), 0xFFFFFF)
            return
        note = self._note(window)
        if note:
            self._status(scene, box, note)
        name = window.item["name"]
        on = scene.theme["background"]
        scene.text((x + 40, y + height + 6, width - 80, 24), name, 18, "text", align="center", on=on)
        if index == self.audible:
            right = x + width / 2.0 + min(scene.measure(name, 18), width - 80) / 2.0
            scene.round((right + 9, y + height + 15, 8, 8), 4, "text")

    def _full_screen(self, scene, pages):
        note = self._note(self.main)
        if note:
            scene.commands = [("fill", scene.commands[0][1], 0)]
            self._status(scene, FULL, note)
        if self.controls:
            self.held = "head", "back"
            self._back_button(pages, 52)

    def _picker(self, scene, pages):
        library, picker = self.library, self.picker
        category = picker["category"]
        groups = library.categories(KIND_LIVE)
        rows = groups if category is None else library.channels(category)
        shown = min(ROWS, max(1, len(rows)))
        x, y, width, height = pages.window(580, 137 + ROW * shown, 24)
        title = self.t("Kategorien", "Categories") if category is None else next(
            (row[1] for row in groups if row[0] == category), "")
        scene.text((x + 29, y + 29, 430, 59), title, 34, "text", BOLD, on=pages.paper)
        pages.button(("close", 0), (x + 499, y + 29, 52, 59), "‹", self.back, pad=0)
        scene.first = "pick" if rows else "close"
        scene.exits = {"pick": {"up": "close"}, "close": {"down": "pick" if rows else None}}
        top = y + 112
        if not rows:
            scene.text((x + 29, top, 522, 59), self.t("Keine Sender in dieser Kategorie.", "No channels in this category."), 28,
                       "muted", align="center", on=pages.paper)
            return
        scene.flows["pick"] = Flow(len(rows), 1, shown)
        index = self.held[1] if self.held[0] == "pick" and isinstance(self.held[1], int) else picker["offset"]
        picker["offset"] = follow(picker["offset"], max(0, min(index, len(rows) - 1)), shown, len(rows))
        for place in range(picker["offset"], min(len(rows), picker["offset"] + shown)):
            row, box = rows[place], (x + 33, top + ROW * (place - picker["offset"]), 514, 59)
            if category is None:
                action, name = (lambda key=row[0]: self._open_category(key)), row[1]
            else:
                action, name = (lambda item=row: self.choose_channel(item)), row["name"]
            pages.button(("pick", place), box, name, action, align="left")
