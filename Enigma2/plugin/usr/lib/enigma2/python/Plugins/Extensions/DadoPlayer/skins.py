# -*- coding: utf-8 -*-
"""HD and FHD fullscreen Enigma2 skins."""
from __future__ import unicode_literals

from .presentation import PALETTE

ART_SLOTS = 40


def skin(fhd, player=False):
    width, height = (1920, 1080) if fhd else (1280, 720)
    if player:
        y = height * 7 // 9
        widgets = '<widget name="canvas" position="0,%d" size="%d,%d" alphatest="blend" />' % (
            y, width, height - y)
    else:
        widgets = '<widget name="canvas" position="0,0" size="%d,%d" />' % (width, height)
        widgets += "".join(
            '<widget name="art%d" position="0,0" size="1,1" zPosition="1" alphatest="blend" />' % index
            for index in range(ART_SLOTS))
    return ('<screen position="0,0" size="%d,%d" flags="wfNoBorder" backgroundColor="%s">'
            '%s</screen>') % (width, height, "#ff000000" if player else PALETTE["background"], widgets)
