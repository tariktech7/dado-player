import test from "node:test";
import assert from "node:assert/strict";
import { channelIndex, eventRow, guideGroups, likelyChannels, matchesQuery, pairing, planEntries, readProgramme, sportChannel, sportEvents, sportOf, sportSections, teamsOf } from "../src/sport";
import { readPlan } from "../src/sport-plan";
import type { Epg, Item } from "../src/types";

const now = 1_800_000_000;
const channel = (id: string, name: string, epgId = id): Item => ({ id, kind: "live", name, category: "1", logo: "", url: "", epgId });
const show = (title: string, start = -600, minutes = 120, description = ""): Epg => ({ title, description, start: now + start, end: now + start + minutes * 60 });
const names = (title: string, description = "", on = "Sport 1") => {
  const found = readProgramme(show(title, 0, 120, description), on);
  return found && (found.teams.length ? found.teams.map((side) => side.name).join("/") : found.title);
};

test("one match on two channels is one card without namesakes, highlights or repeats", () => {
  const events = sportEvents([
    { channel: channel("1", "Dado Sport 1"), rows: [show("Fußball: Premier League, Manchester United - FC Arsenal")] },
    { channel: channel("2", "Dado Sport 2"), rows: [show("Live: Man United vs. Arsenal FC (Premier League)", -900, 130)] },
    { channel: channel("3", "Dado Sport 3"), rows: [show("Premier League Highlights: Manchester United - FC Arsenal")] },
    { channel: channel("4", "Dado Sport 4"), rows: [show("Fußball: Manchester United - FC Arsenal (Wdh.)")] },
    { channel: channel("5", "Dado Sport 5"), rows: [show("Frauenfußball: Manchester United Women - Arsenal Women, Women's Super League")] },
    { channel: channel("6", "Manchester United TV"), rows: [show("Kochen mit Freunden")] },
  ], now);
  assert.equal(events.length, 2);
  const match = events.find((event) => !event.teams[0].variant)!;
  assert.equal(match.repeat, false);
  assert.deepEqual(match.broadcasts.map((broadcast) => broadcast.channel.id).sort(), ["1", "2"]);
  assert.deepEqual(match.later.map((other) => [other.channel.id, other.repeat]), [["4", true]]);
  assert.equal(events.find((event) => event.teams[0].variant)!.teams[0].variant, "women");
  assert.equal(teamsOf(events).filter((side) => matchesQuery(side.name, "manchester UNITED")).length, 2);
});
test("repeats, other spellings and languages end up on one card", () => {
  const on = (id: string, name: string, ...rows: Epg[]) => ({ channel: channel(id, name), rows });
  const events = sportEvents([
    on("1", "AR: beIN Sports 1", show("Newcastle United vs Nottingham Forest - English Premier League 2026/2027 - Week 18"), show("Newcastle United vs Nottingham Forest - English Premier League 2026/2027 - Week 18", 30_000)),
    on("2", "TR: beIN Sports 3", show("Newcastle - Nott'm Forest", -300)),
    on("3", "PL: Canal+ Sport", show("Piłka nożna: Liga hiszpańska - mecz: RC Deportivo La Coruna - Real Madryt CF", 7200)),
    on("4", "TR: beIN Sports 2", show("Kayserispor - Batman P.", 9000)),
    on("5", "UK: Sky Sports Main Event", show("Live FNF", 12_000, 150, "Leeds United v Everton (Kick-off 8.00pm). Coverage of the Premier League match from Elland Road.")),
  ], now);
  assert.deepEqual(events.map((event) => [event.title, event.sport, event.broadcasts.length, event.later.length]), [
    ["Newcastle United – Nottingham Forest", "football", 2, 1], ["RC Deportivo La Coruna – Real Madryt CF", "football", 1, 0],
    ["Kayserispor – Batman P.", "football", 1, 0], ["Leeds United – Everton", "football", 1, 0]]);
});
test("providers write a match and its time into the channel name", () => {
  const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime() / 1000, today = at(2026, 12, 31, 20, 0);
  const read = (name: string, category = "") => {
    const row = eventRow(name, category, today), found = row && readProgramme(row, name);
    return found && [found.sport, found.title, found.competition, row!.start];
  };
  assert.deepEqual(read("DE: LALIGA - REAL MADRID - GETAFE (03.01 16:12)"), ["football", "Real Madrid – Getafe", "Laliga", at(2027, 1, 3, 16, 12)]);
  assert.deepEqual(read("DE: REGULAR SEASON | ROCKETS VS MAVERICKS (02.01.2027 02:30)", "DE FORMEL 1 - NBA"), ["basketball", "Rockets – Mavericks", "NBA", at(2027, 1, 2, 2, 30)]);
  assert.deepEqual(read("DE: FUSSBALL | VFB STUTTGART - FSV MAINZ 05 (15.01.2027 20:15)"), ["football", "VfB Stuttgart – FSV Mainz 05", "", at(2027, 1, 15, 20, 15)]);
  assert.deepEqual(read("DE: FC BAYERN MÜNCHEN BASKETBALL - RATIOPHARM ULM | DYN TOPSPIEL (2027-01-02 14:40:00)")?.slice(0, 1), ["basketball"]);
  assert.equal(read("DE: MMA | OKTAGON 101: DALASLAN VS. KINEHAN (16.01.2027 17:30)")?.[1], "Oktagon 101: Dalaslan vs. Kinehan");
  for (const other of ["DE: NFL | BALTIMORE RAVENS @ CINCINNATI BENGALS (01.01.2027 02:10)", "DE: SPORT EUROPE PPV 1 NO EVENT STREAMING", "DE: Sky Sport 1", "DE: BORUSSIA DORTMUND - THÜRINGER HC (2027-01-03 15:45:00)",
    "DE: UFC DALLAS: POST-FIGHT PRESS CONFERENCE (17.01.2027 05:15)", "UK: UFC BJJ 15 (22.01.2027 02:00)"]) assert.equal(read(other), null, other);
});
test("a second leg and a later match stay separate", () => {
  const events = sportEvents([{ channel: channel("1", "Sport"), rows: [
    show("Fußball: Inter - Milan", 3600), show("Fußball: Milan - Inter", 90_000), show("Fußball: Inter - Milan", -90_000)] }], now);
  assert.equal(events.length, 2);
  const sections = sportSections(events, now);
  assert.deepEqual([sections.now.length, sections.soon.length, sections.later.length], [0, 1, 1]);
});
test("titles are read only when they are clear", () => {
  assert.equal(names("Fußball: Bundesliga, 15. Spieltag: FC Bayern München - Borussia Dortmund"), "FC Bayern München/Borussia Dortmund");
  assert.equal(names("Bundesliga - 1. FC Köln - FC Schalke 04"), "1. FC Köln/FC Schalke 04");
  assert.equal(names("Süper Lig: Galatasaray - Fenerbahçe"), "Galatasaray/Fenerbahçe");
  assert.equal(names("NBA: Los Angeles Lakers @ Boston Celtics"), "Los Angeles Lakers/Boston Celtics");
  assert.equal(names("Live Fußball", "Real Madrid - FC Barcelona. La Liga, 17. Spieltag."), "Real Madrid/FC Barcelona");
  assert.equal(names("UEFA Champions League: Paris Saint-Germain - Manchester City"), "Paris Saint-Germain/Manchester City");
  assert.equal(names("UFC 310: Pantoja vs. Asakura"), "UFC 310: Pantoja vs. Asakura");
  assert.equal(names("Bundesliga Konferenz"), "Bundesliga Konferenz");
  for (const other of ["Handball-Bundesliga: THW Kiel - SC Magdeburg", "EHF Champions League Handball: Kiel - Barcelona", "NFL Football: Chiefs - Bills",
    "Fußball: Die Analyse", "Fußball: Bundesliga: FC Augsburg - Hinrunde 26-27", "Fußball: Rudi Völler - Es gibt nur einen", "Football: EPL Netbusters - 2026/2027 EP 17", "Bundesliga - Das Magazin", "Tatort: Mord - Totschlag", "UEFA Conference League", "Tennis: Zverev - Sinner", "Premier League Classics: Arsenal - Chelsea",
    "Fußball: Ajax - Feyenoord - PSV", "Fußball", "Tagesschau", ""])
    assert.equal(names(other), null, other);
  assert.equal(readProgramme(show("Mord - Totschlag"), "ARD"), null);
});
test("separators, sports and channels", () => {
  assert.deepEqual(pairing("Arsenal v Chelsea, Premier League"), { home: "Arsenal", away: "Chelsea", rest: "Premier League" });
  assert.equal(pairing("Sport - News"), null);
  assert.equal(sportOf("Basketball-Bundesliga"), "basketball");
  assert.equal(sportOf("Handball-Bundesliga"), null);
  for (const [name, yes] of [["DE: Sky Sport Bundesliga 1", true], ["beIN SPORTS 1 TR", true], ["DAZN 2", true], ["Eurosport 1", true], ["ProSieben", false], ["DE: |MAGENTA| ZDF", false], ["DE: |MAGENTA| SPORT1", true], ["Transport TV", false]] as const)
    assert.equal(sportChannel(name, ""), yes, name);
});
test("qualities of a channel share one guide request", () => {
  assert.deepEqual(guideGroups([channel("1", "Sport HD", "s1"), channel("2", "Sport FHD", "s1"), channel("3", "Ohne", ""), channel("4", "Auch ohne", "")])
    .map((group) => group.map((item) => item.id)), [["1", "2"], ["3"], ["4"]]);
});
test("a large guide is read quickly", () => {
  const guide = Array.from({ length: 3000 }, (_, i) => ({ channel: channel(String(i), `Sport ${i}`), rows: Array.from({ length: 40 }, (_, n) =>
    show(n % 4 ? `Sendung ${n}` : `Fußball: Team ${i % 500} - Gegner ${n}`, n * 3600, 60)) }));
  const started = Date.now(), events = sportEvents(guide, now);
  console.log(`120000 programmes → ${events.length} events in ${Date.now() - started} ms`);
  assert.ok(events.length > 4900);
});

const fixture = (home: string, away: string, start = 0, more = {}) => ({ sport: "football" as const, home, away, start: now + start, competition: "Premier League", ...more });
test("the match plan names a programme that hides its teams and adds matches nobody announces", () => {
  const plan = [fixture("Leeds United", "Everton"), fixture("Brighton & Hove Albion", "Manchester United", 86400), fixture("Real Madrid", "Getafe", 3600, { day: true, competition: "La Liga" })];
  const events = sportEvents([
    { channel: channel("1", "Sky Sports Main Event"), rows: [show("Friday Night Football", -1800, 180, "Leeds United take on Everton at Elland Road.")] },
    { channel: channel("2", "Sky Sports News"), rows: [show("Football Magazine Show", -1800, 180, "Leeds United and Everton in the talk.")] },
    { channel: channel("3", "Dado Sport"), rows: [show("LaLiga: Real Madrid CF - Getafe", 7200)] },
  ], now, plan);
  const by = (word: string) => events.filter((event) => event.title.includes(word));
  assert.deepEqual(by("Leeds").map((event) => event.broadcasts.map((broadcast) => broadcast.channel.id)), [["1"]]);
  assert.equal(by("Leeds")[0].planned, undefined);
  assert.deepEqual(by("Brighton").map((event) => [event.planned, event.broadcasts.length, event.start]), [["time", 0, now + 86400]]);
  // The guide knows the time the plan leaves open. It stays one match.
  assert.deepEqual(by("Getafe").map((event) => [event.planned, event.broadcasts.length]), [[undefined, 1]]);
});
test("official and everyday club names are one match, other clubs of a city are not", () => {
  const guide = [{ channel: channel("1", "Dado Sport 1"), rows: [show("La Liga: Celta Vigo - A Coruna", 0)] }, { channel: channel("2", "Dado Sport 2"), rows: [show("Premier League: Manchester United - Everton", 0)] }];
  const events = sportEvents(guide, now, [fixture("RC Celta de Vigo", "RC Deportivo La Coruña"), fixture("Manchester City", "Arsenal")]);
  assert.equal(events.filter((event) => /Vigo/.test(event.title)).length, 1);
  assert.deepEqual(events.filter((event) => /Manchester/.test(event.title)).map((event) => event.broadcasts.length).sort(), [0, 1]);
});
test("a later repeat does not hide the planned kick-off and an open time is never shown as running", () => {
  const events = sportEvents([{ channel: channel("1", "Dado Sport 1"), rows: [show("Premier League: Chelsea - Fulham", 40_000)] }], now,
    [fixture("Chelsea", "Fulham", 600), fixture("Lens", "Lille", -3600, { day: true })]);
  const match = events.find((event) => /Chelsea/.test(event.title))!;
  assert.deepEqual([match.start, match.broadcasts.length, match.later.length], [now + 600, 0, 1]);
  const sections = sportSections(events, now);
  assert.equal(sections.now.length, 0);
  assert.deepEqual([sections.later.length, sections.planned.length], [0, 2]);
});
test("British guides name the match in a sentence, summaries and old matches are told apart", () => {
  const row = (title: string, text: string) => readProgramme(show(title, 0, 120, text), "UK: SKY SPORTS FOOTBALL FHD")?.title;
  assert.equal(row("EFL Championship", "Burnley play host to Sheffield United at Turf Moor in the Sky Bet Championship."), "Burnley – Sheffield United");
  assert.equal(row("Friday Night Football", "On Friday Night Football, Leeds United play host to Everton at Elland Road in the Premier League."), "Leeds United – Everton");
  assert.equal(row("Premier League", "Four friends take on a difficult challenge in the Premier League."), undefined);
  const events = sportEvents([{ channel: channel("1", "Dado Sport 1"), rows: [show("Premier League: Ipswich Town - Chelsea", 0), show("Premier League: Fulham - Arsenal", 0, 30)] }], now,
    [fixture("Ipswich Town", "Chelsea", -12 * 86400)]);
  assert.deepEqual(events.map((event) => [event.title, event.repeat]), [["Ipswich Town – Chelsea", true]]);
});
test("broadcasting rights only suggest channels whose guide says nothing else", () => {
  const list = ["UK: SKY SPORTS MAIN EVENT FHD", "UK: TNT SPORTS 1 HD", "UK: TNT SPORTS 10 HD", "AT: TNT SPORTS 1", "DE: |WOW| SKY SPORT PREMIER LEAGUE", "UK: SKY SPORTS PREMIER LEAGUE"].map((name, i) => channel(String(i), name));
  const rights = { "Premier League": { UK: ["sky sports main event", "sky sports premier league", "tnt sports 1"], DE: ["sky sport premier league"] } };
  const [event] = sportEvents([], now, [fixture("Arsenal", "Fulham", 3600)]);
  const rows = new Map([["0", [show("World Darts Championship", 0, 240)]], ["4", [show("Sendepause", 0, 240)]]]);
  assert.deepEqual(likelyChannels(event, rights, channelIndex(list), rows).map((entry) => entry.id), ["5", "1", "4"]);
  assert.deepEqual(likelyChannels({ ...event, repeat: true }, rights, channelIndex(list), rows), []);
});
test("a channel named after a match gets its time from the plan", () => {
  const channels = [channel("1", "EVENT 7: LEEDS VS EVERTON"), channel("2", "Leeds United TV"), channel("3", "Kino - Everton")];
  const found = planEntries(channels, [fixture("Leeds United", "Everton", 3600)], now);
  assert.deepEqual(found.map((entry) => [entry.channel.id, entry.rows[0].start]), [["1", now + 3600]]);
  assert.equal(planEntries(channels, [fixture("Leeds United", "Everton", 5 * 86400)], now).length, 0);
});
test("the plan file is only read where it is complete", () => {
  assert.deepEqual(readPlan(null), []);
  assert.deepEqual(readPlan({ parts: { a: "x", b: [null, { sport: "golf", start: 1, title: "x" }, { sport: "mma", start: "1", title: "x" }, { sport: "football", start: 5, home: "A" }] } }), []);
  assert.equal(readPlan({ parts: { a: [{ sport: "mma", start: 5, title: "UFC 336" }] } })[0].title, "UFC 336");
});
