# -*- coding: utf-8 -*-
"""Tests for Enigma2/plugin sport detection, ported from SmartTV/client/tests/sport.test.ts."""
from __future__ import unicode_literals

import json
import os
import sys
import threading
import time
import unittest

PLUGIN_PARENT = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "plugin", "usr", "lib", "enigma2", "python", "Plugins", "Extensions",
)
if PLUGIN_PARENT not in sys.path:
    sys.path.insert(0, PLUGIN_PARENT)

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
if TESTS_DIR not in sys.path:
    sys.path.insert(0, TESTS_DIR)

import enigma_double as double  # noqa: E402
from support import LAYOUTS, PluginCase, coded  # noqa: E402
from DadoPlayer import client, plugin, sport  # noqa: E402
from DadoPlayer.cinema import TABS  # noqa: E402
from DadoPlayer.presentation import NAV  # noqa: E402

NOW = 1800000000


def channel(cid, name, epg_id=None):
    return {
        "id": str(cid),
        "kind": "live",
        "name": name,
        "category": "1",
        "logo": "",
        "url": "",
        "epg_id": cid if epg_id is None else epg_id,
    }


def show(title, start=-600, minutes=120, description=""):
    return {
        "title": title,
        "description": description,
        "start": NOW + start,
        "end": NOW + start + minutes * 60,
        "start_epoch": NOW + start,
        "end_epoch": NOW + start + minutes * 60,
    }


def names(title, description="", on="Sport 1"):
    found = sport.read_programme(show(title, 0, 120, description), on)
    if not found:
        return None
    return "/".join(side["name"] for side in found["teams"]) if found["teams"] else found["title"]


class SportDetectionTests(unittest.TestCase):
    def test_one_match_on_two_channels_is_one_card_without_namesakes_highlights_or_repeats(self):
        events = sport.sport_events([
            {"channel": channel("1", "Dado Sport 1"), "rows": [show("Fußball: Premier League, Manchester United - FC Arsenal")]},
            {"channel": channel("2", "Dado Sport 2"), "rows": [show("Live: Man United vs. Arsenal FC (Premier League)", -900, 130)]},
            {"channel": channel("3", "Dado Sport 3"), "rows": [show("Premier League Highlights: Manchester United - FC Arsenal")]},
            {"channel": channel("4", "Dado Sport 4"), "rows": [show("Fußball: Manchester United - FC Arsenal (Wdh.)")]},
            {"channel": channel("5", "Dado Sport 5"), "rows": [show("Frauenfußball: Manchester United Women - Arsenal Women, Women's Super League")]},
            {"channel": channel("6", "Manchester United TV"), "rows": [show("Kochen mit Freunden")]},
        ], NOW)
        self.assertEqual(len(events), 2)
        match = [event for event in events if not event["teams"][0]["variant"]][0]
        self.assertFalse(match["repeat"])
        self.assertEqual(sorted(b["channel"]["id"] for b in match["broadcasts"]), ["1", "2"])
        self.assertEqual([(b["channel"]["id"], b["repeat"]) for b in match["later"]], [("4", True)])
        women = [event for event in events if event["teams"][0]["variant"]][0]
        self.assertEqual(women["teams"][0]["variant"], "women")
        self.assertEqual(len([s for s in sport.teams_of(events) if sport.matches_query(s["name"], "manchester UNITED")]), 2)

    def test_repeats_other_spellings_and_languages_end_up_on_one_card(self):
        def on(cid, name, *rows):
            return {"channel": channel(cid, name), "rows": list(rows)}

        events = sport.sport_events([
            on("1", "AR: beIN Sports 1",
               show("Newcastle United vs Nottingham Forest - English Premier League 2026/2027 - Week 18"),
               show("Newcastle United vs Nottingham Forest - English Premier League 2026/2027 - Week 18", 30000)),
            on("2", "TR: beIN Sports 3", show("Newcastle - Nott'm Forest", -300)),
            on("3", "PL: Canal+ Sport", show("Piłka nożna: Liga hiszpańska - mecz: RC Deportivo La Coruna - Real Madryt CF", 7200)),
            on("4", "TR: beIN Sports 2", show("Kayserispor - Batman P.", 9000)),
            on("5", "UK: Sky Sports Main Event",
               show("Live FNF", 12000, 150, "Leeds United v Everton (Kick-off 8.00pm). Coverage of the Premier League match from Elland Road.")),
        ], NOW)
        self.assertEqual(
            [(e["title"], e["sport"], len(e["broadcasts"]), len(e["later"])) for e in events],
            [
                ("Newcastle United \u2013 Nottingham Forest", "football", 2, 1),
                ("RC Deportivo La Coruna \u2013 Real Madryt CF", "football", 1, 0),
                ("Kayserispor \u2013 Batman P.", "football", 1, 0),
                ("Leeds United \u2013 Everton", "football", 1, 0),
            ],
        )

    def test_providers_write_a_match_and_its_time_into_the_channel_name(self):
        def at(y, m, d, h, minute):
            return time.mktime((y, m, d, h, minute, 0, 0, 0, -1))

        today = at(2026, 12, 31, 20, 0)

        def read(name, category=""):
            row = sport.event_row(name, category, today)
            found = row and sport.read_programme(row, name)
            return found and (found["sport"], found["title"], found["competition"], row["start"])

        self.assertEqual(
            read("DE: LALIGA - REAL MADRID - GETAFE (03.01 16:12)"),
            ("football", "Real Madrid \u2013 Getafe", "Laliga", at(2027, 1, 3, 16, 12)),
        )
        self.assertEqual(
            read("DE: REGULAR SEASON | ROCKETS VS MAVERICKS (02.01.2027 02:30)", "DE FORMEL 1 - NBA"),
            ("basketball", "Rockets \u2013 Mavericks", "NBA", at(2027, 1, 2, 2, 30)),
        )
        self.assertEqual(
            read("DE: FUSSBALL | VFB STUTTGART - FSV MAINZ 05 (15.01.2027 20:15)"),
            ("football", "VfB Stuttgart \u2013 FSV Mainz 05", "", at(2027, 1, 15, 20, 15)),
        )
        self.assertEqual(
            read("DE: FC BAYERN MÜNCHEN BASKETBALL - RATIOPHARM ULM | DYN TOPSPIEL (2027-01-02 14:40:00)")[0],
            "basketball",
        )
        self.assertEqual(
            read("DE: MMA | OKTAGON 101: DALASLAN VS. KINEHAN (16.01.2027 17:30)")[1],
            "Oktagon 101: Dalaslan vs. Kinehan",
        )
        for other in (
            "DE: NFL | BALTIMORE RAVENS @ CINCINNATI BENGALS (01.01.2027 02:10)",
            "DE: SPORT EUROPE PPV 1 NO EVENT STREAMING",
            "DE: Sky Sport 1",
            "DE: BORUSSIA DORTMUND - THÜRINGER HC (2027-01-03 15:45:00)",
            "DE: UFC DALLAS: POST-FIGHT PRESS CONFERENCE (17.01.2027 05:15)",
            "UK: UFC BJJ 15 (22.01.2027 02:00)",
        ):
            self.assertIsNone(read(other), other)

    def test_second_leg_and_later_match_stay_separate(self):
        events = sport.sport_events([
            {"channel": channel("1", "Sport"), "rows": [
                show("Fußball: Inter - Milan", 3600),
                show("Fußball: Milan - Inter", 90000),
                show("Fußball: Inter - Milan", -90000),
            ]}
        ], NOW)
        self.assertEqual(len(events), 2)
        sections = sport.sport_sections(events, NOW)
        self.assertEqual((len(sections["now"]), len(sections["soon"]), len(sections["later"])), (0, 1, 1))

    def test_titles_are_read_only_when_they_are_clear(self):
        self.assertEqual(names("Fußball: Bundesliga, 15. Spieltag: FC Bayern München - Borussia Dortmund"), "FC Bayern München/Borussia Dortmund")
        self.assertEqual(names("Bundesliga - 1. FC Köln - FC Schalke 04"), "1. FC Köln/FC Schalke 04")
        self.assertEqual(names("Süper Lig: Galatasaray - Fenerbahçe"), "Galatasaray/Fenerbahçe")
        self.assertEqual(names("NBA: Los Angeles Lakers @ Boston Celtics"), "Los Angeles Lakers/Boston Celtics")
        self.assertEqual(names("Live Fußball", "Real Madrid - FC Barcelona. La Liga, 17. Spieltag."), "Real Madrid/FC Barcelona")
        self.assertEqual(names("UEFA Champions League: Paris Saint-Germain - Manchester City"), "Paris Saint-Germain/Manchester City")
        self.assertEqual(names("UFC 310: Pantoja vs. Asakura"), "UFC 310: Pantoja vs. Asakura")
        self.assertEqual(names("Bundesliga Konferenz"), "Bundesliga Konferenz")
        for other in (
            "Handball-Bundesliga: THW Kiel - SC Magdeburg",
            "EHF Champions League Handball: Kiel - Barcelona",
            "NFL Football: Chiefs - Bills",
            "Fußball: Die Analyse",
            "Fußball: Bundesliga: FC Augsburg - Hinrunde 26-27",
            "Fußball: Rudi Völler - Es gibt nur einen",
            "Football: EPL Netbusters - 2026/2027 EP 17",
            "Bundesliga - Das Magazin",
            "Tatort: Mord - Totschlag",
            "UEFA Conference League",
            "Tennis: Zverev - Sinner",
            "Premier League Classics: Arsenal - Chelsea",
            "Fußball: Ajax - Feyenoord - PSV",
            "Fußball",
            "Tagesschau",
            "",
        ):
            self.assertIsNone(names(other), other)
        self.assertIsNone(sport.read_programme(show("Mord - Totschlag"), "ARD"))

    def test_separators_sports_and_channels(self):
        self.assertEqual(sport.pairing("Arsenal v Chelsea, Premier League"), {"home": "Arsenal", "away": "Chelsea", "rest": "Premier League"})
        self.assertIsNone(sport.pairing("Sport - News"))
        self.assertEqual(sport.sport_of("Basketball-Bundesliga"), "basketball")
        self.assertIsNone(sport.sport_of("Handball-Bundesliga"))
        for name, expected in (
            ("DE: Sky Sport Bundesliga 1", True),
            ("beIN SPORTS 1 TR", True),
            ("DAZN 2", True),
            ("Eurosport 1", True),
            ("ProSieben", False),
            ("DE: |MAGENTA| ZDF", False),
            ("DE: |MAGENTA| SPORT1", True),
            ("Transport TV", False),
        ):
            self.assertEqual(sport.sport_channel(name, ""), expected, name)

    def test_qualities_of_a_channel_share_one_guide_request(self):
        groups = sport.guide_groups([
            channel("1", "Sport HD", "s1"),
            channel("2", "Sport FHD", "s1"),
            channel("3", "Ohne", ""),
            channel("4", "Auch ohne", ""),
        ])
        self.assertEqual([[item["id"] for item in group] for group in groups], [["1", "2"], ["3"], ["4"]])

    def test_a_large_guide_is_read_quickly(self):
        guide = [
            {
                "channel": channel(str(i), "Sport %d" % i),
                "rows": [
                    show(("Fußball: Team %d - Gegner %d" % (i % 500, n)) if n % 4 == 0 else ("Sendung %d" % n), n * 3600, 60)
                    for n in range(40)
                ],
            }
            for i in range(3000)
        ]
        started = time.time()
        events = sport.sport_events(guide, NOW)
        elapsed_ms = (time.time() - started) * 1000.0
        self.assertGreater(len(events), 4900)
        self.assertLess(elapsed_ms, 15000.0)


class SportBrowserTests(PluginCase):
    def _sport_provider(self, live_streams, epg_map, delay=0.0):
        """Override IptvClient._chunks with controlled sport channels and EPG."""
        lock = threading.Lock()
        state = {"epg_calls": [], "in_flight": 0, "max_in_flight": 0}

        def chunks(_client, url):
            query = client.parse_qs(client.urlparse(url).query)
            action = query.get("action", [""])[0]
            if not action:
                payload = {"user_info": {"auth": 1}}
            elif action.endswith("categories"):
                payload = [{"category_id": "1", "category_name": "Sport"}, {"category_id": "2", "category_name": "News"}]
            elif action == "get_live_streams":
                payload = live_streams
            elif action in ("get_vod_streams", "get_series"):
                payload = []
            elif action == "get_short_epg":
                sid = str(query.get("stream_id", [""])[0])
                is_sport = query.get("limit", [""])[0] == "40"
                with lock:
                    if is_sport:
                        state["epg_calls"].append(sid)
                        state["in_flight"] += 1
                        if state["in_flight"] > state["max_in_flight"]:
                            state["max_in_flight"] = state["in_flight"]
                try:
                    if delay and is_sport:
                        time.sleep(delay)
                    payload = {"epg_listings": epg_map.get(sid, [])}
                finally:
                    if is_sport:
                        with lock:
                            state["in_flight"] -= 1
            else:
                payload = {}
            return iter([json.dumps(payload).encode("utf-8")])

        self.replace(client.IptvClient, "_chunks", chunks)
        return state

    def _sign_in_sport(self, live_streams, layout="modern"):
        with open(os.path.join(self.folder, "dado.txt"), "wb") as handle:
            handle.write(b"\xef\xbb\xbfhttp://tv.example/get.php?username=u&password=p&type=m3u_plus\r\n")
        screen = self.open_plugin(layout)
        screen.read_access()
        self.settle()
        self.assertEqual(len(screen.catalogue.items("live")), len(live_streams))
        return screen

    def _epg_row(self, title, start_offset=-600, minutes=120):
        now = int(time.time())
        return {
            "title": coded(title),
            "description": coded("Live"),
            "start_timestamp": str(now + start_offset),
            "stop_timestamp": str(now + start_offset + minutes * 60),
        }

    def test_entry_points_and_cinema_tabs_fit_all_languages(self):
        nav_keys = [row[0] for row in NAV]
        self.assertEqual(nav_keys[nav_keys.index("favorites") + 1], "sport")
        tab_keys = [row[0] for row in TABS]
        self.assertEqual(tab_keys[tab_keys.index("favorites") + 1], "sport")

        # Classic: small action button, still exactly 3 big tiles.
        screen = self.sign_in("classic")
        self.assertEqual(len([k for k in screen.scene.targets if k[0] == "library"]), 3)
        self.shows("Sport")
        action_keys = [k for k in screen.scene.targets if k[0] == "actions"]
        self.assertGreaterEqual(len(action_keys), 5)
        self.focus("actions", 3)
        self.press("ok")
        self.assertEqual(screen.page, "sport")
        self.session.close(screen)

        # Cinema tabs must not overlap in any of the 5 languages.
        screen = self.sign_in("cinema")
        for lang in ("de", "en", "tr", "fr", "it"):
            screen._setting("language", lang)
            screen.render()
            boxes = sorted(
                screen.scene.targets[("nav", idx)][0]
                for idx in range(len(TABS))
            )
            for left, right in zip(boxes, boxes[1:]):
                self.assertLessEqual(left[0] + left[2], right[0], (lang, left, right))
            self.assertLess(boxes[-1][0] + boxes[-1][2], 1797, lang)
        self.session.close(screen)

    def test_background_loading_dedup_concurrency_step_and_cache(self):
        streams = []
        epg_map = {}
        # 65 unique sports EPG IDs + 1 duplicate quality (FHD) + 1 sport without epg_id + 1 non-sport
        for i in range(1, 66):
            epg_id = "sport-%d" % i
            streams.append({"num": i, "stream_id": i, "name": "Sport %d HD" % i, "category_id": "1", "epg_channel_id": epg_id})
            epg_map[str(i)] = [self._epg_row("Fußball: Team A%d - Team B%d" % (i, i))]
        streams.append({"num": 100, "stream_id": 100, "name": "Sport 1 FHD", "category_id": "1", "epg_channel_id": "sport-1"})
        streams.append({"num": 101, "stream_id": 101, "name": "Sport Ohne EPG", "category_id": "1", "epg_channel_id": ""})
        streams.append({"num": 102, "stream_id": 102, "name": "Kochen TV", "category_id": "2", "epg_channel_id": "cook-1"})
        epg_map["102"] = [self._epg_row("Fußball: Fake A - Fake B")]

        state = self._sport_provider(streams, epg_map, delay=0.01)
        screen = self._sign_in_sport(streams)
        # Closed view must make zero requests.
        self.assertEqual(state["epg_calls"], [])

        screen.go("sport")
        self.settle()
        self.assertEqual(len(state["epg_calls"]), 60)
        self.assertLessEqual(state["max_in_flight"], 2)
        self.assertNotIn("100", state["epg_calls"])
        self.assertNotIn("101", state["epg_calls"])
        self.assertNotIn("102", state["epg_calls"])
        self.assertEqual(screen.sport_state, "ready")

        # Cache hit: leaving and returning within 30 minutes makes zero new calls.
        screen.go("home")
        self.settle()
        screen.go("sport")
        self.settle()
        self.assertEqual(len(state["epg_calls"]), 60)

        # Load next batch (remaining 5).
        screen.sport_more()
        self.settle()
        self.assertEqual(len(state["epg_calls"]), 65)
        self.assertLessEqual(state["max_in_flight"], 2)
        self.session.close(screen)

    def test_locked_channel_never_queried_or_shown_and_detail_plays_with_exit_return(self):
        streams = [
            {"num": 1, "stream_id": 1, "name": "Dado Sport 1", "category_id": "1", "epg_channel_id": "s1"},
            {"num": 2, "stream_id": 2, "name": "Dado Sport 2", "category_id": "1", "epg_channel_id": "s2"},
            {"num": 3, "stream_id": 3, "name": "Dado Sport Secret", "category_id": "1", "epg_channel_id": "s3"},
        ]
        epg_map = {
            "1": [self._epg_row("Fußball: Bundesliga: Bayern München - Borussia Dortmund")],
            "2": [self._epg_row("Live: FC Bayern vs. Dortmund")],
            "3": [self._epg_row("Fußball: Secret FC - Hidden SC")],
        }
        state = self._sport_provider(streams, epg_map)
        screen = self._sign_in_sport(streams)
        screen.store.set_pin("1234")
        screen.store.toggle_lock(screen.pid, {"id": "3", "kind": "live", "name": "Dado Sport Secret", "category": "1"})

        screen.go("sport")
        self.settle()
        self.assertNotIn("3", state["epg_calls"])
        all_texts = " ".join(self.texts(screen))
        self.assertNotIn("Secret", all_texts)
        self.assertIn("Bayern", all_texts)

        # OK on match card opens detail immediately.
        self.focus("cards", 0)
        self.press("ok")
        self.assertTrue(screen.sport_event_id)
        self.assertEqual(screen.held[0], "channels")

        # OK on a channel plays it.
        self.press("ok")
        self.assertIsInstance(self.top, plugin.Player)
        self.assertIn(self.top.item["id"], ("1", "2"))
        self.press("cancel")
        self.assertIs(self.top, screen)
        self.assertTrue(screen.sport_event_id)

        # EXIT from detail returns to exact same match card.
        self.press("cancel")
        self.assertEqual(screen.sport_event_id, "")
        self.assertEqual(screen.held, ("cards", 0))
        self.session.close(screen)

    def test_running_matches_never_share_a_row_with_later_ones(self):
        streams = [{"num": n, "stream_id": n, "name": "Dado Sport %d" % n, "category_id": "1", "epg_channel_id": "s%d" % n}
                   for n in (1, 2, 3)]
        self._sport_provider(streams, {
            "1": [self._epg_row("Fußball: TSV Wald - FC Insel")],
            "2": [self._epg_row("Fußball: FC Nordstadt - SV Hafen", 1800)],
            "3": [self._epg_row("Fußball: Real Küste - Athletic Berg", 2400)],
        })
        screen = self._sign_in_sport(streams)
        screen.go("sport")
        self.settle()
        flow = screen.scene.flows["cards"]
        self.assertEqual(flow.rows, [[0], [1, 2]])
        texts = self.texts(screen)
        self.assertLess(texts.index("Jetzt"), texts.index("Beginnt bald"))
        self.assertIsNone(flow.step(0, 1, 0))
        self.assertEqual((flow.step(0, 0, 1), flow.step(2, 0, -1), flow.step(1, 1, 0), flow.step(2, 0, 1)), (1, 0, 2, None))

    def test_followed_teams_persist_per_profile(self):
        screen = self.sign_in()
        team = {"id": "football::bayern munchen", "name": "FC Bayern München", "sport": "football", "variant": ""}
        screen.toggle_team(team)
        self.assertEqual(len(screen.sport_teams()), 1)
        self.assertEqual(screen.store.teams_for(screen.pid)[0]["id"], team["id"])
        self.assertEqual(screen.store.teams_for("other-profile"), [])
        # Reload from disk.
        screen.store.load()
        self.assertEqual(screen.store.teams_for(screen.pid)[0]["name"], "FC Bayern München")
        # Toggle off.
        screen.toggle_team(team)
        self.assertEqual(screen.store.teams_for(screen.pid), [])
        self.session.close(screen)

    def test_translations_cover_sport_labels(self):
        path = os.path.join(PLUGIN_PARENT, "DadoPlayer", "translations.json")
        with open(path, "r") as handle:
            data = json.load(handle)
        keys = [
            "Sports", "Football", "Basketball", "My teams", "Now", "Starting soon", "Coming up",
            "On now according to the TV guide · until {time}", "Repeat according to the TV guide",
            "Channels in your list", "More times", "+ Follow", "✓ Following",
            "Searching the TV guide…", "No matches in the known period.",
            "This playlist has no TV guide. Add an XMLTV address to the profile.",
            "No sports channels were found in your list.",
            "Search more sports channels ({count} of {total})",
        ]
        for key in keys:
            self.assertIn(key, data, key)
            for lang in ("tr", "fr", "it"):
                self.assertTrue(data[key].get(lang), (key, lang))

    def test_detail_scrolls_through_all_channels_and_later_times_in_all_layouts(self):
        # 12 live broadcasts + 10 later repeat broadcasts for one match.
        streams = []
        epg_map = {}
        for i in range(1, 23):
            streams.append({"num": i, "stream_id": i, "name": "Sport %d" % i, "category_id": "1", "epg_channel_id": "s%d" % i})
            if i <= 12:
                epg_map[str(i)] = [self._epg_row("Fußball: Bayern München - Borussia Dortmund", -600, 120)]
            else:
                epg_map[str(i)] = [self._epg_row("Fußball: Bayern München - Borussia Dortmund (Wdh.)", 8 * 3600 + (i - 12) * 300, 120)]
        self._sport_provider(streams, epg_map)

        for layout in LAYOUTS:
            double.TIMERS[:] = []
            self.session = double.Session()
            screen = self._sign_in_sport(streams, layout)
            screen.go("sport")
            self.settle()
            self.focus("cards", 0)
            self.press("ok")
            self.assertTrue(screen.sport_event_id, layout)

            # All 12 channels reachable, visible, and playable via down arrows.
            for idx in range(12):
                self.assertEqual(screen.held, ("channels", idx), (layout, idx))
                self.assertIn(("channels", idx), screen.scene.targets, (layout, idx))
                if idx == 11:
                    self.assertIn("Sport 12", " ".join(self.texts(screen)), layout)
                    self.press("ok")
                    self.assertIsInstance(self.top, plugin.Player, layout)
                    self.assertEqual(self.top.item["id"], "12", layout)
                    self.press("cancel")
                    self.assertIs(self.top, screen)
                else:
                    self.press("down")

            # Pressing down from channel 12 enters later times; all 10 reachable.
            self.press("down")
            for idx in range(10):
                self.assertEqual(screen.held, ("later", idx), (layout, idx))
                self.assertIn(("later", idx), screen.scene.targets, (layout, idx))
                if idx == 9:
                    self.assertIn("Sport 22", " ".join(self.texts(screen)), layout)
                    self.press("ok")
                    self.assertIsInstance(self.top, plugin.Player, layout)
                    self.assertEqual(self.top.item["id"], "22", layout)
                    self.press("cancel")
                    self.assertIs(self.top, screen)
                else:
                    self.press("down")
            self.session.close(screen)

    def test_stale_guide_reloads_on_reopen_and_while_open(self):
        streams = [{"num": 1, "stream_id": 1, "name": "Dado Sport 1", "category_id": "1", "epg_channel_id": "s1"}]
        epg_map = {"1": [self._epg_row("Fußball: Arsenal - Chelsea")]}
        state = self._sport_provider(streams, epg_map)
        screen = self._sign_in_sport(streams)
        screen.go("sport")
        self.settle()
        self.assertEqual(len(state["epg_calls"]), 1)
        self.assertEqual(screen.sport_state, "ready")

        # Age cache past SPORT_FRESH and reopen Sport -> must reload.
        screen.go("home")
        self.settle()
        screen.sport_guide["epg:s1"] = (time.time() - 1900, screen.sport_guide["epg:s1"][1])
        screen.go("sport")
        self.settle()
        self.assertEqual(len(state["epg_calls"]), 2)

        # Age cache while Sport stays open -> _tick must reload.
        screen.sport_guide["epg:s1"] = (time.time() - 1900, screen.sport_guide["epg:s1"][1])
        screen._tick()
        self.settle()
        self.assertEqual(len(state["epg_calls"]), 3)
        self.session.close(screen)

    def test_leaving_during_load_resumes_aborted_channels_on_return(self):
        streams = [
            {"num": i, "stream_id": i, "name": "Sport %d" % i, "category_id": "1", "epg_channel_id": "s%d" % i}
            for i in range(1, 5)
        ]
        epg_map = {str(i): [self._epg_row("Fußball: Klub %d - Gegner %d" % (i, i))] for i in range(1, 5)}
        state = self._sport_provider(streams, epg_map, delay=0.02)
        screen = self._sign_in_sport(streams)

        # Start loading Sport, simulate abort after cursor advanced past channels 1..2.
        screen.go("sport")
        double.tick()
        # Leave before all finish -> aborts in-flight jobs.
        screen.go("home")
        self.settle()
        # Mark only channels 3 and 4 as already fetched; 1 and 2 are missing (aborted).
        now = time.time()
        screen.sport_guide = {
            "epg:s3": (now, epg_map["3"]),
            "epg:s4": (now, epg_map["4"]),
        }
        screen.sport_cursor = 4
        screen.sport_state = "idle"
        state["epg_calls"][:] = []

        screen.go("sport")
        self.settle()
        self.assertEqual(sorted(state["epg_calls"]), ["1", "2"])
        self.session.close(screen)

    def test_large_catalogue_does_not_block_ui_and_locks_never_leak(self):
        # Verify locked channel disappears immediately without stale cache leak,
        # and UI-thread snapshot work stays well under 5 ms per response with 23,000 channels.
        now = int(time.time())
        items = []
        for i in range(23000):
            is_sport = i < 180
            items.append({
                "id": str(i + 1),
                "kind": "live",
                "name": ("Sport %d HD" % i) if is_sport else ("Channel %d (02.01 18:00)" % i if i % 100 == 0 else "TV Kanal %d" % i),
                "category": "1" if is_sport else "2",
                "epg_id": ("s%d" % i) if is_sport else "",
            })
        cats = [{"id": "1", "name": "Sport"}, {"id": "2", "name": "General"}]
        from DadoPlayer import catalog_ui
        screen = self.sign_in()
        screen.catalogue = catalog_ui.Catalogue([catalog_ui.Section("live", items, cats)])
        screen.invalidate()
        for i in range(180):
            screen.sport_guide["epg:s%d" % i] = (now, [{
                "title": "Fußball: Team %d - Gegner %d" % (i % 40, i % 35 + 1),
                "description": "",
                "start_epoch": now - 600,
                "end_epoch": now + 5400,
            }])
        screen.sport_guide_groups()
        # Trigger UI-thread refresh path after an EPG arrival and time it.
        screen.sport_version += 1
        t0 = time.perf_counter()
        screen.sport_events(now)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        self.assertLess(elapsed_ms, 5.0, "UI thread took %.2f ms" % elapsed_ms)

        # Locking channel 1 after caching must immediately remove it from visible events.
        screen.sport_index_rev = -1
        screen.go("sport")
        self.settle()
        events_before = screen.sport_events(now)
        self.assertTrue(any(b["channel"]["id"] == "1" for ev in events_before for b in ev["broadcasts"]))
        screen.store.set_pin("1234")
        screen.store.toggle_lock(screen.pid, items[0])
        screen.invalidate()
        events_after = screen.sport_events(now)
        self.assertFalse(any(b["channel"]["id"] == "1" for ev in events_after for b in ev["broadcasts"]))
        self.session.close(screen)

    def test_sport_follows_and_toggle_use_same_side(self):
        screen = self.sign_in()
        short_team = {"id": "football::leipzig", "name": "Leipzig", "sport": "football", "variant": ""}
        long_team = {"id": "football::rb leipzig", "name": "RB Leipzig", "sport": "football", "variant": ""}
        event = {
            "id": "football#rb leipzig|stuttgart",
            "sport": "football",
            "title": "RB Leipzig \u2013 VfB Stuttgart",
            "competition": "Bundesliga",
            "teams": [long_team, {"id": "football::stuttgart", "name": "VfB Stuttgart", "sport": "football", "variant": ""}],
            "broadcasts": [],
            "later": [],
        }
        screen.toggle_team(short_team)
        self.assertTrue(screen.sport_follows(event))
        self.assertTrue(screen.is_team_followed(long_team))
        # Unfollowing via the longer spelling must remove the saved shorter entry.
        screen.toggle_team(long_team)
        self.assertFalse(screen.sport_follows(event))
        self.assertEqual(screen.sport_teams(), [])
        self.session.close(screen)


if __name__ == "__main__":
    unittest.main()
