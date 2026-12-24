# -*- coding: utf-8 -*-
"""Entries of the plugin in the menus of the box."""
from __future__ import unicode_literals

import os

from enigma import getDesktop
from Plugins.Plugin import PluginDescriptor

from .browser import Browser
from .canvas_ui import native
from .models import PLAYER_EXTEPLAYER3, PLAYER_GSTPLAYER, PLAYER_GSTREAMER
from .player import Player
from .storage import Store

ACCESS_FILES = ("/tmp/dado.txt", "/media/*/dado.txt")
SERVICEAPP_DIR = "/usr/lib/enigma2/python/Plugins/SystemPlugins/ServiceApp"


def _is_fhd():
    try:
        return getDesktop(0).size().width() >= 1900
    except Exception:
        return False


def service_types():
    """Every player that is installed on this box."""
    types = [PLAYER_GSTREAMER]
    if os.path.isdir(SERVICEAPP_DIR):
        for kind, name in ((PLAYER_GSTPLAYER, "gstplayer"), (PLAYER_EXTEPLAYER3, "exteplayer3")):
            if any(os.access(os.path.join(path, name), os.X_OK) for path in ("/usr/bin", "/usr/local/bin")):
                types.append(kind)
    return types


class DadoMainScreen(Browser):
    def __init__(self, session):
        Browser.__init__(self, session, Store(), _is_fhd(), service_types, Player, ACCESS_FILES)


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
