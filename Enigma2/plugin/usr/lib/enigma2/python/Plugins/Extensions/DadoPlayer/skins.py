# -*- coding: utf-8 -*-
"""HD and FHD fullscreen Enigma2 skins."""
from __future__ import unicode_literals

ART_SLOTS = 48
ICON_SLOTS = 72
PLAYER_SLOTS = 1, 12


def skin(fhd, player=False):
    width, height = (1920, 1080) if fhd else (1280, 720)
    full = 'position="0,0" size="%d,%d"' % (width, height)
    small = 'position="0,0" size="1,1"'
    art, icons = PLAYER_SLOTS if player else (ART_SLOTS, ICON_SLOTS)
    if player == "multiview":
        widgets = ('<widget name="video" %s zPosition="0" /><widget name="second" %s zPosition="0" />'
                   '<widget name="canvas" %s zPosition="1" />') % (small, small, full)
    elif player:
        widgets = '<widget name="canvas" %s zPosition="1" alphatest="blend" />' % full
    else:
        widgets = ('<widget name="video" %s zPosition="0" /><widget name="backdrop" %s zPosition="0" />'
                   '<widget name="canvas" %s zPosition="1" />') % (small, full, full)
    widgets += "".join('<widget name="art%d" %s zPosition="2" alphatest="blend" />' % (index, small) for index in range(art))
    widgets += "".join('<widget name="icon%d" %s zPosition="3" alphatest="blend" />' % (index, small) for index in range(icons))
    return ('<screen %s flags="wfNoBorder" backgroundColor="%s">%s</screen>') % (
        full, "#ff000000" if player else "#000000", widgets)
