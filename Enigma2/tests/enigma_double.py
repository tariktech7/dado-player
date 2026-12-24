# -*- coding: utf-8 -*-
"""A small Enigma2 double that drives the real plugin screens.

The session double enforces OpenATV's rule that a dialog may only be opened
from the screen in front; breaking it crashes a real receiver.
"""
from __future__ import unicode_literals

import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN_PARENT = os.path.join(
    os.path.dirname(HERE), "plugin", "usr", "lib", "enigma2", "python", "Plugins", "Extensions"
)
if PLUGIN_PARENT not in sys.path:
    sys.path.insert(0, PLUGIN_PARENT)

TIMERS = []


class Timer(object):
    def __init__(self):
        self.callback = []
        self.active = False
        self.once = False
        TIMERS.append(self)

    def start(self, _ms, once=False):
        self.active = True
        self.once = once

    def stop(self):
        self.active = False


def tick():
    for timer in list(TIMERS):
        if timer.active:
            if timer.once:
                timer.active = False
            for callback in list(timer.callback):
                callback()


class Seek(object):
    def __init__(self, service):
        self.service = service

    def getLength(self):
        return [0, self.service.length]

    def getPlayPosition(self):
        return [0, self.service.position]

    def seekTo(self, value):
        self.service.position = value


class Service(object):
    length = 0
    position = 0
    paused = False
    languages = ()
    track = 0

    def seek(self):
        return Seek(self)

    def pause(self):
        """The service hands out a pause object with a method of the same name."""
        service = self

        class Pause(object):
            def pause(self):
                service.paused = True

            def unpause(self):
                service.paused = False
        return Pause()

    def audioTracks(self):
        return Tracks(self)


class Tracks(object):
    def __init__(self, service):
        self.service = service

    def getNumberOfTracks(self):
        return len(self.service.languages)

    def getCurrentTrack(self):
        return self.service.track

    def selectTrack(self, index):
        self.service.track = index

    def getTrackInfo(self, index):
        language = self.service.languages[index]
        return type(str("Info"), (), {"getLanguage": lambda self: language, "getDescription": lambda self: "AAC"})()


class SilentService(Service):
    """What eServiceCenter hands out for the second decoder."""
    refuses = False
    width = 0

    def __init__(self, ref):
        self.ref, self.running, self.target = ref, False, None

    def setTarget(self, *target):
        self.target = target
        return -1 if self.refuses else 0

    def start(self):
        self.running = True

    def stop(self):
        self.running = False

    def info(self):
        return type(str("Info"), (), {"getInfo": lambda _, _what: self.width})()


class ServiceCenter(object):
    opened = []

    @classmethod
    def getInstance(cls):
        return cls

    @classmethod
    def play(cls, ref):
        cls.opened.append(SilentService(ref))
        return cls.opened[-1]


class Nav(object):
    def __init__(self):
        self.played = []
        self.service = None

    def getCurrentlyPlayingServiceReference(self):
        return "satellite"

    def playService(self, ref):
        self.played.append(ref)
        self.service = Service()

    def stopService(self):
        self.service = None

    def getCurrentService(self):
        return self.service


class Reference(object):
    def __init__(self, kind, _flags, path):
        self.kind, self.path = kind, path

    def setName(self, name):
        self.name = name


class Widget(object):
    def __init__(self, text=""):
        self.text, self.visible = text, True

    def setText(self, text):
        self.text = text

    def show(self):
        self.visible = True

    def hide(self):
        self.visible = False


class Component(Widget):
    instance = None


class VideoWindow(Component):
    def __init__(self, decoder, fb_width, fb_height):
        Component.__init__(self)


class ActionMap(object):
    def __init__(self, _contexts, actions, _prio=0):
        self.actions = actions


RESERVED = ("title", "image", "show", "hide", "scale", "parent", "desktop", "renderer", "shown", "instance", "globalScreen",
            "execBegin", "execEnd", "doClose", "setTitle", "getTitle", "applySkin", "setFocus", "summaries", "standAlone")


class Screen(dict):
    def __init__(self, session):
        dict.__init__(self)
        self.session = session
        self.execing = False
        self.onFirstExecBegin = []
        self.onShown = []
        self.onClose = []

    def __setattr__(self, name, value):
        # A real Screen is a dict, and the skin and the dialog stack use these names.
        if name in dir(Screen) or name in RESERVED:
            raise AttributeError("a screen must not replace " + name)
        dict.__setattr__(self, name, value)

    def close(self, *result):
        self.session.close(self, *result)


class Dialog(Screen):
    TYPE_YESNO, TYPE_INFO, TYPE_WARNING, TYPE_ERROR = 1, 2, 3, 4

    def __init__(self, session, *args, **kwargs):
        Screen.__init__(self, session)
        self.args, self.kwargs = args, kwargs


class Keyboard(Dialog):
    pass


class Session(object):
    def __init__(self):
        self.nav = Nav()
        self.stack = []

    @property
    def top(self):
        return self.stack[-1]

    def open(self, screen, *args, **kwargs):
        if self.stack and not self.top.execing:
            raise RuntimeError("Modal open are allowed only from a screen which is modal!")
        if self.stack:
            self.top.execing = False
        dialog = screen(self, *args, **kwargs)
        for name in set(RESERVED) | set(dir(dict)) - set(dir(object)):
            assert not any(name in vars(kind) for kind in screen.__mro__[:screen.__mro__.index(Screen)]), name
        dialog.callback = None
        self.stack.append(dialog)
        for method in dialog.onFirstExecBegin:
            method()
        dialog.execing = True
        for method in dialog.onShown:
            method()
        return dialog

    def openWithCallback(self, callback, screen, *args, **kwargs):
        dialog = self.open(screen, *args, **kwargs)
        dialog.callback = callback
        return dialog

    def close(self, screen, *result):
        assert screen is self.top, "Attempt to close non-current screen!"
        screen.execing = False
        self.stack.pop()
        for method in screen.onClose:
            method()
        if self.stack:
            self.top.execing = True
            for method in self.top.onShown:
                method()
        if screen.callback:
            screen.callback(*result)

    def press(self, key):
        self.top["actions"].actions[key]()


def install_double():
    def module(name, **members):
        mod = types.ModuleType(str(name))
        mod.__path__ = []  # Python looks at it when it prints an error.
        for key, value in members.items():
            setattr(mod, key, value)
        sys.modules[str(name)] = mod

    size = type(str("Size"), (), {"width": lambda self: 1920})()
    desktop = type(str("Desktop"), (), {"size": lambda self: size})()
    playable = type(str("iPlayableService"), (), {"evEOF": 1, "evTuneFailed": 2, "evUser": 100})
    descriptor = type(str("PluginDescriptor"), (), {
        "WHERE_PLUGINMENU": 3, "WHERE_EXTENSIONSMENU": 1, "WHERE_MENU": 5,
        "__init__": lambda self, **kwargs: self.__dict__.update(kwargs),
    })

    class Tracker(object):
        def __init__(self, screen, eventmap):
            screen.eventmap = eventmap

    playable.evVideoSizeChanged = 3
    module("enigma", eServiceReference=Reference, eTimer=Timer, iPlayableService=playable,
           getDesktop=lambda _n: desktop, eServiceCenter=ServiceCenter,
           iServiceInformation=type(str("iServiceInformation"), (), {"sVideoWidth": 1}), eCanvas=object, ePicLoad=object, ePoint=tuple,
           eRect=tuple, eSize=tuple, gFont=tuple, gRGB=int, RT_HALIGN_CENTER=0,
           RT_HALIGN_LEFT=1, RT_HALIGN_RIGHT=2, RT_VALIGN_CENTER=4)
    for package in ("Plugins", "Screens", "Components", "Tools"):
        module(package)
    module("Plugins.Plugin", PluginDescriptor=descriptor)
    module("Screens.MessageBox", MessageBox=Dialog)
    module("Screens.Screen", Screen=Screen)
    module("Screens.VirtualKeyBoard", VirtualKeyBoard=Keyboard)
    module("Screens.ChoiceBox", ChoiceBox=Dialog)
    module("Screens.InputBox", InputBox=Keyboard)
    module("Components.ActionMap", ActionMap=ActionMap)
    module("Components.Label", Label=Widget)
    module("Components.GUIComponent", GUIComponent=Component)
    module("Components.Pixmap", Pixmap=Component)
    module("Components.VideoWindow", VideoWindow=VideoWindow)
    module("Components.SystemInfo", BoxInfo=type(str("BoxInfo"), (), {"getItem": staticmethod(lambda _name, other=None: 2)}))
    module("Components.Input", Input=type("Input", (), {"PIN": 1}))
    module("Components.ServiceEventTracker", ServiceEventTracker=Tracker)
    module("Tools.LoadPixmap", LoadPixmap=lambda path: None)


install_double()
