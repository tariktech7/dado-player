# -*- coding: utf-8 -*-
"""Names, languages and settings groups. They match the other Dado Players."""
from __future__ import unicode_literals

import time

from . import __version__
from .scene import read_json
from .updater import version_label

VERSION = version_label(__version__)

NAV = (
    ("home", "Startseite", "Home"),
    ("live", "Live TV", "Live TV"),
    ("vod", "Filme", "Movies"),
    ("series", "Serien", "Series"),
    ("history", "Fortsetzen", "Continue watching"),
    ("favorites", "Favoriten", "Favorites"),
    ("sport", "Sport", "Sports"),
    ("search", "Suche", "Search"),
    ("settings", "Einstellungen", "Settings"),
)
LANGUAGES = (("de", "Deutsch"), ("en", "English"), ("tr", "Türkçe"),
             ("fr", "Français"), ("it", "Italiano"))
AUDIO_LANGUAGES = read_json("playback-languages.json")
STRINGS = read_json("translations.json")
# Groups that need hardware or services a set-top box does not have are left out.
SETTINGS = [group for group in read_json("settings-sections.json") if group["id"] in (
    "general", "stream", "clock", "player", "playback", "audio", "profiles", "parental", "cache", "updates", "advanced")]
DAYS = {
    "de": "Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag",
    "en": "Monday Tuesday Wednesday Thursday Friday Saturday Sunday",
    "tr": "Pazartesi Salı Çarşamba Perşembe Cuma Cumartesi Pazar",
    "fr": "lundi mardi mercredi jeudi vendredi samedi dimanche",
    "it": "lunedì martedì mercoledì giovedì venerdì sabato domenica",
}
MONTHS = {
    "de": "Januar Februar März April Mai Juni Juli August September Oktober November Dezember",
    "en": "January February March April May June July August September October November December",
    "tr": "Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık",
    "fr": "janvier février mars avril mai juin juillet août septembre octobre novembre décembre",
    "it": "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre",
}
DATES = {"de": "{day}, {number}. {month}", "en": "{day}, {month} {number}", "tr": "{number} {month} {day}",
         "fr": "{day} {number} {month}", "it": "{day} {number} {month}"}


def translate(language, de, en):
    if language == "de":
        return de
    return STRINGS.get(en, {}).get(language) or en


def long_date(language, now=None):
    now = time.localtime(now)
    if language not in DATES:
        language = "en"
    return DATES[language].format(day=DAYS[language].split()[now.tm_wday], number=now.tm_mday,
                                  month=MONTHS[language].split()[now.tm_mon - 1])


def clock(seconds=None, hours="H24"):
    return time.strftime("%I:%M %p" if hours == "H12" else "%H:%M", time.localtime(seconds))


def play_time(seconds):
    seconds = max(0, int(seconds))
    return "%02d:%02d:%02d" % (seconds // 3600, seconds % 3600 // 60, seconds % 60)
