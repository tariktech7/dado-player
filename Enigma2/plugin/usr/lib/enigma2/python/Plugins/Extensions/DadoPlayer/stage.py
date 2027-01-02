# -*- coding: utf-8 -*-
"""Focus, dialogs and drawing shared by the browser and the player."""
from __future__ import division, unicode_literals

import time

from enigma import eTimer
from Components.Pixmap import Pixmap
from Screens.Screen import Screen

from .async_jobs import AsyncJobs
from .canvas_ui import Artwork, Canvas, native
from .catalog_ui import nearest
from .presentation import clock, translate
from .skins import ART_SLOTS, ICON_SLOTS, PLAYER_SLOTS, skin


ticks = getattr(time, "monotonic", time.time)
MOVES = "left", "right", "up", "down", "chplus", "chminus"


def attach(timer, callback):
    """DreamOS connects signals, all other images keep a list of callbacks."""
    if hasattr(timer, "timeout") and hasattr(timer.timeout, "connect"):
        return timer.timeout.connect(callback)
    timer.callback.append(callback)
    return None


class Stage(Screen):
    QUEUES = ("jobs", "art_jobs")
    PAUSE = .015, .12  # Least and longest rest between two pictures of a moving list, in seconds.
    CALM = 250  # The list rests after this time without a key.

    def __init__(self, session, store, fhd, files, player=False):
        self.skin = skin(fhd, player)
        Screen.__init__(self, session)
        self.store = store
        self.fhd = fhd
        self.factor = 1.0 if fhd else 2 / 3.0
        self.scene = None
        self.held = (None, None)  # Focus on the page. A dialog keeps its own.
        self.modal = None
        self.dirty = False
        self.busy = False
        self.late = False  # The focus is further than the picture.
        self.next_frame = 0
        for name in self.QUEUES:
            setattr(self, name, AsyncJobs())
        self["canvas"] = Canvas(self.factor)
        if not player:  # The player and multiview only show video behind the page.
            self["backdrop"] = Pixmap()
        self.art = Artwork(self, files, *(PLAYER_SLOTS if player else (ART_SLOTS, ICON_SLOTS)))
        self.timers = []
        self.timer = self._timer(self._drain)
        self.frame_timer = self._timer(self.catch_up)
        self.calm_timer = self._timer(self.art.release)
        self.onClose.append(self._stop)

    def _timer(self, callback):
        timer = eTimer()
        self.timers.append((timer, attach(timer, callback)))
        return timer

    def _stop(self):
        for timer, _ in self.timers:
            timer.stop()
        self.art.close()
        for name in self.QUEUES:
            getattr(self, name).cancel_all()

    @property
    def settings(self):
        return self.store.state["settings"]

    @property
    def layout(self):
        layout = self.settings["layout"]
        return layout if layout in ("classic", "cinema") else "modern"

    @property
    def theme(self):
        theme = self.settings["theme"]
        return "cinema" if self.layout == "cinema" else theme if theme in ("dark", "light") else "blue"

    @property
    def focus(self):
        return ("modal", self.modal["index"]) if self.modal else self.held

    def t(self, de, en):
        return translate(self.settings["language"], de, en)

    def clock(self, seconds=None):
        return clock(seconds, self.settings["clock_format"])

    # Work in the background

    def _submit(self, jobs, work, done, failed):
        jobs.submit(work, done, failed)
        self.timer.start(100, False)

    def _submit_art(self, work, done, failed):
        self._submit(self.art_jobs, work, done, failed)

    def _drain(self):
        # An answer may open another screen. The rest waits until this one is back.
        if not self.execing:
            return
        self.busy = True
        try:
            for name in self.QUEUES:
                getattr(self, name).drain(lambda: self.execing)
        finally:
            self.busy = False
        if self.dirty and self.execing:
            self.render()
        if not any(getattr(self, name).has_pending() for name in self.QUEUES):
            self.timer.stop()

    def changed(self):
        """Draw again. Several answers that arrive together are drawn once."""
        if self.busy:
            self.dirty = True
        else:
            self.render()

    # Drawing

    def compose(self):
        raise NotImplementedError

    def render(self):
        self.late = False
        if not self.execing:
            self.dirty = True
            return
        self.dirty = False
        started = ticks()
        scene = self.compose()
        for _ in range(3):
            if self._settle(scene):
                break
            scene = self.compose()
        self.scene = scene
        self._show(scene)
        ended = ticks()
        # As long as the drawing took: in between the box shows the picture and reads the remote.
        self.next_frame = ended + min(max(ended - started, self.PAUSE[0]), self.PAUSE[1])

    def follow_focus(self):
        """Draw after a move. Keys that pile up on a slow box share one picture."""
        self.art.hold()
        self.calm_timer.start(self.CALM, True)
        if self.late:
            return
        wait = min(self.next_frame - ticks(), self.PAUSE[1])
        if wait <= 0:
            self.render()
        else:
            self.late = True
            self.frame_timer.start(int(wait * 1000) + 1, True)

    def catch_up(self):
        if self.late:
            self.render()

    def key_map(self, actions):
        """Only moves may run ahead of the picture. Every other key acts on what is on screen."""
        def current(action):
            def run():
                self.catch_up()
                action()
            return run
        return {native(key): action if key in MOVES else current(action) for key, action in actions.items()}

    def _show(self, scene):
        self["canvas"].draw(scene.commands)
        self.art.render(scene)

    def _settle(self, scene):
        """Put the focus on something visible. False asks for another drawing."""
        if self.modal:
            return True
        if self.held in scene.targets:
            return True
        zone, index = self.held
        keys = [key for key in scene.targets if key[0] == zone]
        if not keys and zone != scene.first:
            zone, index = scene.first, None
            if zone in scene.flows:
                self.held = zone, None  # Back to the card that had the focus there.
                return False
            keys = [key for key in scene.targets if key[0] == zone]
        if not keys:
            keys = list(scene.targets)
        if not keys:
            return True
        if isinstance(index, int) and all(isinstance(key[1], int) for key in keys):
            key = min(keys, key=lambda key: abs(key[1] - index))
        else:
            key = keys[0]
        self.held = key
        return False

    # Moving the focus

    def move(self, dx, dy):
        if not self.scene:
            return
        if self.late and self._step(dx, dy) is None:
            self.render()
        if self.modal:
            self._move_modal(dx, dy)
            self.follow_focus()
            return
        before = self.held
        self._move(dx, dy)
        if self.held != before:
            self.moved(before)
            self.follow_focus()

    def moved(self, before):
        pass

    def _step(self, dx, dy):
        """The next card of the same group, or None."""
        zone, index = self.focus
        flow = self.scene.flows.get(zone)
        if not flow or index is None:
            return None
        target = flow.step(flow.keys.index(index) if flow.keys else index, dx, dy)
        return flow.keys[target] if flow.keys and target is not None else target

    def _move(self, dx, dy):
        zone = self.held[0]
        target = self._step(dx, dy)
        if target is not None:
            self.held = zone, target
            return
        if zone not in self.scene.flows and self._reach(zone, dx, dy):
            return
        self._leave(zone, dx, dy)

    def _reach(self, zone, dx, dy, zones=None):
        """The nearest visible target of a zone."""
        targets = self.scene.targets
        box = targets[self.held][0] if self.held in targets else None
        if box is None:
            return False
        zones = zones or (zone,)
        key = nearest(box, [(key, row[0]) for key, row in targets.items() if key[0] in zones and key != self.held], dx, dy,
                      zones == (self.held[0],))
        if key is None:
            return False
        self.held = key
        return True

    def _leave(self, zone, dx, dy):
        side = "left" if dx < 0 else "right" if dx > 0 else "up" if dy < 0 else "down"
        seen = set()
        while zone not in seen:
            seen.add(zone)
            target = self.scene.exits.get(zone, {}).get(side)
            if target is None:
                return
            if self.enter(target, dx, dy):
                return
            # Nothing there right now: on to the next one in this direction.
            zone = target[0] if isinstance(target, tuple) else target.lstrip("~")

    def enter(self, target, dx=0, dy=0):
        """Follow an exit: "zone" returns to its last card, "~zone" takes the nearest one."""
        scene = self.scene
        if isinstance(target, tuple):
            if target in scene.targets:
                self.held = target
                return True
            return False
        if target.startswith("~"):
            return self._reach(None, dx, dy, (target[1:],))
        if target in scene.flows:
            keys = scene.flows[target].keys
            self.held = target, keys[0] if keys else None
            return True
        key = next((key for key in scene.targets if key[0] == target), None)
        if key:
            self.held = key
        return bool(key)

    def turn_page(self, step):
        """A screen full of rows at once."""
        if not self.scene:
            return
        if self.late and self.held[1] is None:
            self.render()
        if self.modal:
            flow, index = self.scene.flows.get("modal"), self.modal["index"]
            if flow and flow.columns == 1 and flow.total > 1:
                self.modal["index"] = max(0, min(index + step * flow.page, flow.total - 1))
                self.follow_focus()
            return
        zone, index = self.held
        flow = self.scene.flows.get(zone)
        if flow and not flow.keys:
            target = max(0, min(index + step * flow.page, flow.total - 1))
            if target != index:
                before, self.held = self.held, (zone, target)
                self.moved(before)
                self.follow_focus()

    def activate(self):
        target = self.scene.targets.get(self.focus) if self.scene else None
        if target and target[1]:
            target[1]()

    def selected(self):
        """The title under the focus."""
        target = self.scene.targets.get(self.held) if self.scene and not self.modal else None
        return target[2] if target else None

    # Dialogs

    def open_modal(self, kind, **options):
        self.modal = dict(options, kind=kind)
        self.modal.setdefault("index", 0)
        self.changed()

    def close_modal(self):
        self.modal = None
        self.changed()

    def answer(self, action):
        self.modal = None
        if action:
            action()
        self.changed()

    def dialog(self, title, text, buttons, index=0):
        self.open_modal("dialog", title=title, text=[text], buttons=buttons, index=index)

    def notice(self, text):
        self.dialog("Dado Player", text, [(self.t("Schließen", "Close"), None, False)])

    def read(self, text, title=None):
        self.open_modal("text", title=title or self.t("Beschreibung", "Description"), text=text, line=0)

    def choose(self, title, options, current, apply):
        """Pick one of the options, a list of (value, name)."""
        values = [value for value, _ in options]
        self.open_modal("list", title=title, total=len(options), index=values.index(current) if current in values else 0,
                        row=lambda place: (options[place][1], values[place] == current),
                        pick=lambda place: self.answer(lambda: apply(values[place])))

    def _move_modal(self, dx, dy):
        modal = self.modal
        if modal["kind"] == "text":
            modal["line"] = max(0, modal["line"] + dy * 3)
            return
        index = modal["index"]
        if "modal" in self.scene.flows:
            target = self._step(dx, dy)
            if target is not None:
                modal["index"] = target
            return
        boxes = [(key, row[0]) for key, row in self.scene.targets.items() if key[1] != index]
        key = nearest(self.scene.targets[self.focus][0], boxes, dx, dy, False)
        if key:
            modal["index"] = key[1]

    # Parental lock

    def ask_pin(self, step, done, name="", error=""):
        """step is "enter", "new" or "repeat"."""
        t = self.t
        prompt = {"enter": t("Geschützt · Eltern-PIN eingeben", "Protected · Enter parental PIN"),
                  "new": t("Neue PIN: genau vier Ziffern", "New PIN: exactly four digits"),
                  "repeat": t("Neue PIN bestätigen", "Confirm new PIN")}[step]
        accept = {"enter": t("Entsperren", "Unlock"), "new": t("Weiter", "Next"), "repeat": t("PIN speichern", "Save PIN")}[step]
        self.open_modal("pin", pin="", prompt=prompt, accept=accept, name=name, error=error, done=done)

    def pin_digit(self, digit):
        self.modal["pin"] = (self.modal["pin"] + digit)[:4]
        if len(self.modal["pin"]) == 4:
            self.modal["index"] = 11
        self.changed()

    def pin_delete(self):
        self.modal["pin"] = self.modal["pin"][:-1]
        self.changed()

    def pin_accept(self):
        if len(self.modal["pin"]) == 4:
            modal, self.modal = self.modal, None
            modal["done"](modal["pin"])
            self.changed()

    def authorize(self, action, name=""):
        """Run the action once the PIN is right. Three wrong ones cost 30 seconds."""
        if not self.store.has_pin():
            action()
            return

        def check(pin):
            store = self.store
            if time.time() < store.pin_after:
                self.ask_pin("enter", check, name, self.t("Zu viele Versuche. Bitte 30 Sekunden warten.",
                                                          "Too many attempts. Please wait 30 seconds."))
            elif store.verify_pin(pin):
                store.pin_tries = 0
                action()
            else:
                store.pin_tries += 1
                if store.pin_tries >= 3:
                    store.pin_after = time.time() + 30
                    store.pin_tries = 0
                self.ask_pin("enter", check, name, self.t("Falsche PIN.", "Wrong PIN."))
        self.ask_pin("enter", check, name)
