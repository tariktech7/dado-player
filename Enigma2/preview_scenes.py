#!/usr/bin/env python
"""Export the real plugin skin geometry and draw commands with fictional data."""
import json
import sys
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "plugin/usr/lib/enigma2/python/Plugins/Extensions"))

from DadoPlayer.presentation import compose, player_scene
from DadoPlayer.skins import skin


def samples():
    posts = ["Orbit der Stille", "Licht überm Hafen", "Der Gläserne Wald", "Route nach Süden",
             "Das leise Tal", "Fjord im Winter", "Jenseits von Terra", "Wolkentänzer",
             "Unter der Brücke", "Morgen über der Stadt", "Die Sterneninsel", "Küstenlichter"]
    movies = [dict(name=name, logo="poster:%d" % i, favorite=i in (0, 3)) for i, name in enumerate(posts)]
    series = [dict(name=name, logo="poster:%d" % (i+2)) for i, name in enumerate(
        ["Hafenlichter", "Talstation", "Atlas der Sterne", "Spur nach Norden", "Die letzte Fähre", "Westwind",
         "Kleine Reviere", "12 Minuten", "Parkweg", "Nordstern", "Erste Welle", "Der Kompass"])]
    channels = [dict(name="Kanal " + name, logo="station:%d:%s" % (i, name[0]),
                     programme=show + "  ·  " + after) for i, (name, show, after) in enumerate((
        ("Nord", "Küstenwege", "Der Wetterblick"), ("Aktuell", "Der Tag", "Region heute"),
        ("Wissen", "Wie Sterne entstehen", "Polarlichter"), ("Sport", "Auf dem Eis", "Das Interview"),
        ("Kultur", "Atelier am Abend", "Buchtipp"), ("Natur", "Weite Wälder", "Hochgebirge"),
        ("Reise", "Ein Tag am Fjord", "Flüsse Europas"), ("Kino", "Kurzfilmabend", "Aus dem Archiv")))]
    def case(view, **values):
        state = dict(view=view, translate=lambda de, en: de, signed_in=True, status="",
                     hints="OK  Auswählen   ·   Menü  Optionen   ·   CH ±  Seite   ·   Zurück")
        state.update(values)
        return state
    category = ["Alle Titel", "Favoriten", "Abenteuer", "Drama", "Dokumentation", "Science-Fiction"]
    return {
        "startseite": case("home", focus=("hero", 0), welcome="Guten Tag, Wohnzimmer.",
                           hero=movies[0], progress=.41, channels=channels[:6],
                           shortcuts=[("live", "Live TV"), ("vod", "Filme"), ("series", "Serien")],
                           rails=[(2, "Weiter ansehen · Filme", movies[:4]), (3, "Favoriten", movies[4:8])]),
        "startseite-verlauf": case("home", focus=("rail0", 0), welcome="Guten Tag, Wohnzimmer.",
                                   hero=movies[0], progress=.41, channels=channels[:6],
                                   shortcuts=[("live", "Live TV"), ("vod", "Filme"), ("series", "Serien")],
                                   rails=[(0, "Zuletzt gesehene Sender", channels[:4]),
                                          (1, "Weiter ansehen · Serien", series[:4])]),
        "startseite-neu": case("home", focus=("rail4", 0), welcome="Guten Tag.",
                               channels=channels[:6], shortcuts=[("live", "Live TV"), ("vod", "Filme"), ("series", "Serien")],
                               rails=[(4, "Filme entdecken", [{key: value for key, value in item.items() if key != "favorite"}
                                                               for item in movies[:4]])]),
        "live-tv": case("live", focus=("item", 0), title="Alle Sender",
                        categories=["Alle Sender", "Favoriten", "Vollprogramm", "Nachrichten",
                                    "Sport", "Kultur", "Natur", "Regional"], category=0, items=channels,
                        programme=["Kanal Nord", "Jetzt 20:15–21:00 · Küstenwege",
                                   "Eine Reise zu stillen Buchten.", "Danach 21:00–21:30 · Der Wetterblick"],
                        selected_art="poster:5", programme_progress=.38, page="1 / 3  ·  22"),
        "filme": case("vod", title="Filme", focus=("item", 1), categories=category,
                      category=0, items=movies, page="1 / 4  ·  45"),
        "serien": case("series", title="Serien", focus=("item", 1), categories=category,
                       category=0, items=series, page="1 / 2  ·  18"),
        "film-detail": case("detail", title=posts[0], description="Eine Astronomin verfolgt ein seltenes Signal. "
                            "Dabei führt jede neue Beobachtung tiefer in das Rätsel.",
                            logo="poster:3", focus=("action", 0),
                            actions=[("play", "Fortsetzen"), ("favorite-filled", "Favorit"), (None, "Von Anfang an")]),
        "serien-detail": case("detail", title="Hafenlichter", description="Ein kleines Team wacht über den Hafen "
                              "und sammelt in jeder Nacht neue Geschichten.",
                              logo="poster:5", focus=("episode", 0),
                              actions=[("play", "Abspielen"), ("favorites", "Favorit")],
                              seasons=["Staffel 1", "Staffel 2"], season=0,
                              episodes=[dict(name="Folge %d" % (i+1), logo="poster:%d" % i) for i in range(5)],
                              page="1 / 2"),
        "favoriten": case("favorites", title="Favoriten", focus=("item", 0),
                          categories=["Alle Titel", "Live TV", "Filme", "Serien"], category=0,
                          items=[movies[0], channels[0], series[2], movies[3]], page="1 / 1  ·  4"),
        "fortsetzen": case("history", title="Fortsetzen", focus=("item", 0),
                           categories=["Alle Titel", "Live TV", "Filme", "Serien"], category=0,
                           items=[movies[0], series[0], channels[1]], page="1 / 1  ·  3"),
        "suche": case("search", title="Suche · Hafen", focus=("item", 0),
                      categories=["Alle Titel", "Live TV", "Filme", "Serien"], category=0,
                      items=[movies[1], series[0]], page="1 / 1  ·  2"),
        "einstellungen": case("settings", title="Einstellungen", focus=("row", 0),
                              rows=["Allgemein", "Streamformat", "Player-Auswahl", "Wiedergabe",
                                    "Profile", "Elternsperre", "Cache leeren", "Info"]),
        "allgemein": case("setting", title="Allgemein", focus=("row", 0),
                          rows=["Sprache", "Startansicht", "Kategorien ausblenden"]),
        "sprache": case("context", title="Sprache", focus=("row", 0),
                        rows=["Deutsch  ✓", "English", "Türkçe", "Français", "Italiano"]),
        "streamformat": case("setting", title="Streamformat", focus=("row", 0), rows=["Live-Format · TS"]),
        "player-auswahl": case("context", title="Player / Dienstart", focus=("row", 0),
                               rows=["GStreamer (4097)  ✓", "GstPlayer (5001)", "exteplayer3 (5002)"]),
        "wiedergabe": case("setting", title="Wiedergabe", focus=("row", 0), rows=["Verlauf leeren"]),
        "elternsperre": case("setting", title="Elternsperre", focus=("row", 0), rows=["PIN ändern", "PIN entfernen"]),
        "cache": case("setting", title="Cache leeren", focus=("row", 0), rows=["Bild-Zwischenspeicher leeren"]),
        "info": case("setting", title="Info", focus=("row", 0), rows=["Dado Player 0.3.1"]),
        "sichtbarkeit": case("visibility", title="Filme", focus=("row", 1),
                             rows=["Abenteuer · Sichtbar", "Kino · Ausgeblendet", "Drama · Sichtbar"]),
        "profile": case("profiles", title="Profile", focus=("row", 2),
                        rows=["Wohnzimmer  ✓", "Entfernen · Wohnzimmer", "Gästezimmer  ›",
                              "Entfernen · Gästezimmer", "Abmelden · Deine Zugangsdaten bleiben gespeichert.",
                              "Xtream-Profil hinzufügen", "M3U-Profil hinzufügen", "Zugang aus dado.txt laden"]),
        "anmeldung": case("login", signed_in=False, title="Anmelden", focus=("row", 0),
                          rows=["Wohnzimmer  ›", "Entfernen · Wohnzimmer", "Gästezimmer  ›",
                                "Entfernen · Gästezimmer", "Xtream-Profil hinzufügen", "M3U-Profil hinzufügen",
                                "Zugang aus dado.txt laden", "Einstellungen"]),
        "kontextmenue": case("context", title="Optionen", focus=("row", 0),
                             rows=["Info", "Favorit", "Elternsperre", "Suche", "Katalog neu laden", "Einstellungen", "Profile"]),
        "leere-liste": case("vod", title="Filme", focus=("category", 0),
                           categories=category, category=0, items=[], page="1 / 1  ·  0",
                           empty="Dein Anbieter hat keine Titel geliefert."),
    }


def frames():
    for fhd in (False, True):
        name_suffix = "fhd" if fhd else "hd"
        all_scenes = [(name, compose(state, fhd), False) for name, state in samples().items()]
        all_scenes.append(("player", player_scene(fhd, "Orbit der Stille", "0:41:12 / 1:39:10", .416,
                                                 "OK  Player   ·   Menü  Optionen   ·   Zurück"), True))
        for name, scene, player in all_scenes:
            root = ElementTree.fromstring(skin(fhd, player))
            widget = root.find("./widget[@name='canvas']")
            width, height = (int(value) for value in root.get("size").split(","))
            canvas = tuple(int(value) for value in widget.get("size").split(","))
            for command in scene.commands:
                x, y, w, h = command[1]
                if x < 0 or y < 0 or w <= 0 or h <= 0 or x+w > canvas[0] or y+h > canvas[1]:
                    raise ValueError("%s %s outside skin canvas: %r" % (name, name_suffix, command))
            yield dict(name=name + "-" + name_suffix, size=(width, height),
                       player=player, skin_origin=tuple(int(i) for i in widget.get("position").split(",")),
                       commands=scene.commands)


if __name__ == "__main__":
    print(json.dumps(list(frames()), ensure_ascii=True))
