// Finds matches in the programme guide of the active profile. Nothing leaves the device
// and nothing is added: what the guide does not say stays unknown.
import type { Epg, Item } from "./types";

export type Sport = "football" | "basketball" | "mma";
export interface Team { id: string; name: string; sport: Sport; variant: string }
export interface Broadcast { channel: Item; start: number; end: number; title: string; description: string }
export interface SportEvent {
  id: string;
  sport: Sport;
  /** Two sides, or none for a conference or a fight night. */
  teams: Team[];
  title: string;
  competition: string;
  repeat: boolean;
  start: number;
  end: number;
  broadcasts: Broadcast[];
}
export interface GuideEntry { channel: Item; rows: Epg[] }

const SPORTS: [Sport, RegExp][] = [
  ["basketball", /\b(basketball|basketbol|basket|pallacanestro|w?nba|euroleague|fiba|bbl)\b/],
  ["mma", /\b(mma|ufc|bellator|pfl|oktagon|cage warriors|mixed martial arts|one championship)\b/],
  ["football", /\b(\w*fussball|football|futbol|calcio|soccer|bundesliga|dfb|champions league|europa league|conference league|premier league|super lig|la ?liga|serie a|ligue [12]|eredivisie|nations league|fa cup|copa del rey|coppa italia|coupe de france|carabao cup|championship|uefa|fifa|efl|sampiyonlar ligi|ligue des champions|[23]\. liga)\b/],
];
// Other sports share words such as "Bundesliga" and "Champions League".
const OTHER = /\b(american football|nfl|ncaa|super bowl|college football|handball|volleyball|eishockey|ice hockey|hockey|nhl|del2?|penny del|tischtennis|table tennis|tennis|rugby|cricket|baseball|mlb|darts|snooker|futsal|beach ?soccer|esports?|e-sports?|fifa ?\d\d|ea sports fc|formel ?1|formula ?1|motogp|golf|radsport|boxen|boxing|wrestling|wwe|kickbox\w*)\b/;
/** Cheap first look: most programmes name no sport at all. */
const ANY = new RegExp(SPORTS.map(([, words]) => words.source).join("|"));
const SHOW = /\b(highlights?|zusammenfassung|magazin|magazine|vorbericht\w*|countdown|analyse|analysis|talk|news|nachrichten|pressekonferenz|press conference|doku\w*|documentary|documentaire|best of|klassiker|classics?|ruckblick|ozet\w*|resume|sintesi|studio|preview|review|reportage|story|legenden|tore|goals|top ?\d+|stammtisch|doppelpass|sportschau|embedded|weigh-?in|wiegen|auslosung|draw|gundem\w*|haber\w*|approfondimento|speciale)\b/;
const REPEAT = /\b(wdh|wh|wiederholung|replay|repeat|re-?run|re-?live|tekrar\w*|rediffusion|rediff|replica|aufzeichnung)\b|\(w\)|\[w\]/;
const COMPETITION = /\b(league|liga|ligue|lig|ligi|ligi'nde|pokal|cup|copa|coppa|coupe|kupa\w*|serie [abc]|eredivisie|bundesliga|championship|nba|wnba|bbl|euroleague|uefa|fifa|qualifi\w*|quali|testspiel|freundschaftsspiel|friendly|playoffs?|finale?|halbfinale|viertelfinale|achtelfinale|semi-?finals?|quarter-?finals?|gruppe|group|runde|round|spieltag|matchday|giornata|journee|hafta\w*|saison|season|hinspiel|ruckspiel|leg|relegation|em|wm|euro|world cup)\b/;
const GENERIC = /^(live|fussball|football|futbol|calcio|soccer|basketball|basketbol|re-?live|hd|uhd|4k|sport\w*|neu|new|canli|en direct|diretta|ab|um|heute|today|konferenz|conference|topspiel|einzelspiel|original|sky\b.*|dazn\b.*|ersatz|\d+|\d{1,2}[.:]\d{2}( uhr)?|\d{1,2}\.\d{1,2}\.?(\d{2,4})?|\d{4}\/\d{2,4}|tag \d+|teil \d+|folge \d+|part \d+)$/;
const ALIASES: Record<string, string> = {
  "man united": "manchester united", "man utd": "manchester united", "manchester utd": "manchester united",
  "man city": "manchester city", "bayern": "bayern munchen", "bayern munich": "bayern munchen", "fcb": "bayern munchen",
  "dortmund": "borussia dortmund", "bvb": "borussia dortmund", "psg": "paris saint germain", "paris sg": "paris saint germain",
  "inter mailand": "inter", "inter milan": "inter", "ac mailand": "ac milan", "gladbach": "borussia monchengladbach",
  "m'gladbach": "borussia monchengladbach", "leverkusen": "bayer leverkusen", "bayer 04 leverkusen": "bayer leverkusen",
  "spurs": "tottenham hotspur", "tottenham": "tottenham hotspur", "atletico": "atletico madrid",
};
const WOMEN = /\b(frauen(?:fussball)?|women'?s?|ladies|damen|kadin\w*|feminin\w*|femminile|donne|wnba|wsl)\b/;
const YOUTH = /\b(u-?(1\d|2[0-3])|jugend|youth|junioren|primavera|gencler)\b/;

/** Lower case without accents. The Turkish dotless i has no accent to remove. */
export function plain(text: string): string {
  let value = text.toLowerCase();
  if (/[^\x00-\x7f]/.test(value)) value = value.replace(/ß/g, "ss").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return value.replace(/\s+/g, " ").trim();
}

let lastChannel = "", lastSport: Sport | null = null;
function usualSport(channel: string): Sport | null {
  if (channel !== lastChannel) { lastSport = sportOf(channel); lastChannel = channel; }
  return lastSport;
}
export function sportOf(text: string): Sport | null {
  const value = plain(text);
  const hit = SPORTS.find(([, words]) => words.test(value));
  return !hit || (OTHER.test(value) && hit[0] !== "mma") ? null : hit[0];
}
/** Channels worth asking when the guide only answers channel by channel. */
export const sportChannel = (name: string, category: string) =>
  /\b(sports?|spor|deportes?|sportivo|dazn|espn|bein|bundesliga|eurosport|sportdigital|nba|ufc|fight|football|fussball|soccer|futbol|calcio|champions|laliga|premier league|tivibu|s sport|super ?sport|setanta|arena sport|canal\+ foot|rmc|magenta)\b|\b(sky|magenta|euro|canal|my|one|rtl)sports?\b/
    .test(plain(`${name} ${category}`));

function variantOf(text: string): string {
  const value = plain(text), youth = YOUTH.exec(value);
  return [WOMEN.test(value) ? "women" : "", youth ? (youth[2] ? `u${youth[2]}` : "youth") : ""].filter(Boolean).join("-");
}
function team(raw: string, sport: Sport, context: string): Team {
  const name = raw.replace(/\s+/g, " ").trim();
  const bare = plain(name).replace(WOMEN, "").replace(YOUTH, "").replace(/[^a-z0-9'\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af ]/g, " ")
    .replace(/\b(fc|cf|afc|sc|ssc|1)\b/g, " ").replace(/\s+/g, " ").trim() || plain(name);
  const variant = variantOf(`${name} ${context}`);
  return { id: [sport, variant, ALIASES[bare] || bare].join(":"), name, sport, variant };
}
const teamLike = (text: string) => {
  const value = plain(text);
  return value.length >= 2 && value.length <= 40 && /[a-z\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]/.test(value) && value.split(" ").length <= 5 &&
    !GENERIC.test(value) && !COMPETITION.test(value) && !SHOW.test(value);
};

/** "League: A - B, matchday 3" → both sides and what remains. */
export function pairing(text: string): { home: string; away: string; rest: string } | null {
  // Brackets hold the league, the country or "women". They belong to the match, not to one side.
  const notes: string[] = [];
  const clean = text.replace(/\s*[([]([^)\]]*)[)\]]/g, (_, note) => { notes.push(note.trim()); return " "; })
    .replace(/\b(live|canlı|en direct|diretta)\b\s*[:!-]?/gi, " ").replace(/([a-zà-ÿ]{4})\.\s+/gi, "$1 | ") + notes.map((note) => ` | ${note}`).join("");
  // Each part remembers whether a dash or "vs" stood before it.
  const parts: { text: string; link: "" | "-" | "vs" }[] = [];
  let link: "" | "-" | "vs" = "";
  for (const piece of clean.split(/(\s+(?:vs?\.?|gegen|contre|contro|@)\s+|\s+[-–—]\s+|\s*[:|•;,]\s+)/i)) {
    if (/^\s+(vs?\.?|gegen|contre|contro|@)\s+$/i.test(piece)) link = "vs";
    else if (/^\s+[-–—]\s+$/.test(piece)) link = "-";
    else if (/^\s*[:|•;,]\s+$/.test(piece)) link = "";
    else if (piece.trim()) { parts.push({ text: piece.trim(), link }); link = ""; }
  }
  const pair = (index: number) => ({
    home: parts[index - 1].text, away: parts[index].text,
    rest: parts.filter((part, i) => i !== index && i !== index - 1 && !GENERIC.test(plain(part.text)) && !REPEAT.test(plain(part.text))).map((part) => part.text).join(" · "),
  });
  const versus = parts.findIndex((part, i) => i > 0 && part.link === "vs");
  if (versus > 0) return teamLike(parts[versus - 1].text) && teamLike(parts[versus].text) ? pair(versus) : null;
  const dashes = parts.map((part, i) => i > 0 && part.link === "-" && teamLike(part.text) && teamLike(parts[i - 1].text) ? i : 0).filter(Boolean);
  // Three names in a row leave open who plays whom.
  return dashes.length === 1 ? pair(dashes[0]) : null;
}

interface Found { sport: Sport; teams: Team[]; title: string; competition: string; repeat: boolean }
export function readProgramme(row: Epg, channel: string): Found | null {
  const title = row.title.replace(/\s+/g, " ").trim(), lead = row.description.slice(0, 140).replace(/\s+/g, " ").trim();
  const value = plain(title), all = lead ? `${value} ${plain(lead)}` : value;
  const usual = usualSport(channel);
  if (!usual && !ANY.test(all)) return null;
  if (!title || SHOW.test(value)) return null;
  const named = sportOf(title);
  // Another sport named in the title wins over what the channel usually shows.
  if (!named && OTHER.test(value)) return null;
  const sport = named || (OTHER.test(all) ? null : sportOf(lead)) || usual;
  if (!sport) return null;
  const repeat = REPEAT.test(value) || REPEAT.test(plain(lead));
  if (sport === "mma") return named ? { sport, teams: [], title, competition: "", repeat } : null;
  const inTitle = pairing(title), pair = inTitle || (named ? pairing(lead) : null);
  if (pair) {
    const context = `${title} ${pair.rest}`, teams = [team(pair.home, sport, context), team(pair.away, sport, context)];
    if (teams[0].id === teams[1].id) return null;
    return { sport, teams, title: `${teams[0].name} – ${teams[1].name}`, competition: pair.rest || (inTitle ? "" : title), repeat };
  }
  // Without names only a broadcast of several matches is certain enough to show.
  return named && /\b(konferenz|conference|multiplex|diretta gol|simulcast)\b/.test(value.replace(/conference league/g, ""))
    ? { sport, teams: [], title, competition: "", repeat } : null;
}

const known = new WeakMap<Epg, { on: string; found: Found | null }>();
/** The page asks again with every loaded channel. A programme is read once. */
function remembered(row: Epg, channel: string): Found | null {
  const old = known.get(row);
  if (old?.on === channel) return old.found;
  const found = readProgramme(row, channel);
  known.set(row, { on: channel, found });
  return found;
}

export const readAhead = (rows: Epg[], channel: string) => rows.forEach((row) => remembered(row, channel));

export function sportEvents(guide: GuideEntry[], now: number): SportEvent[] {
  const events: SportEvent[] = [], groups = new Map<string, SportEvent[]>();
  for (const { channel, rows } of guide) for (const row of rows) {
    if (!(row.end > now) || !(row.end > row.start)) continue;
    const found = remembered(row, channel.name);
    if (!found) continue;
    const card = /\bufc (\d+|fight night)\b/.exec(plain(found.title));
    const key = [found.sport, found.repeat ? "repeat" : "", found.teams.length ? found.teams.map((side) => side.id).sort().join("|")
      : card ? card[0] : plain(found.title)].join("#");
    const broadcast = { channel, start: row.start, end: row.end, title: row.title, description: row.description };
    const group = groups.get(key) || [];
    groups.set(key, group);
    // A second leg has the same names at another time.
    const same = group.find((event) => event.broadcasts.some((other) =>
      Math.min(other.end, row.end) - Math.max(other.start, row.start) >= Math.min(other.end - other.start, row.end - row.start) / 2));
    if (same) {
      if (!same.broadcasts.some((other) => other.channel.id === channel.id)) same.broadcasts.push(broadcast);
      same.start = Math.min(same.start, row.start);
      same.end = Math.max(same.end, row.end);
      if (!same.competition) same.competition = found.competition;
    } else {
      const event = { ...found, // Stays the same while more channels arrive.
        id: group.length ? `${key}@${group.length}` : key, start: row.start, end: row.end, broadcasts: [broadcast] };
      group.push(event);
      events.push(event);
    }
  }
  return events.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
}

export const SOON_SECONDS = 2 * 3600;
export function sportSections(events: SportEvent[], now: number) {
  return {
    now: events.filter((event) => event.start <= now && event.end > now),
    soon: events.filter((event) => event.start > now && event.start <= now + SOON_SECONDS),
    later: events.filter((event) => event.start > now + SOON_SECONDS),
  };
}
/** Every side the guide names, for search and following. */
export function teamsOf(events: SportEvent[]): Team[] {
  const teams = new Map<string, Team>();
  for (const event of events) for (const side of event.teams) if (!teams.has(side.id)) teams.set(side.id, side);
  return [...teams.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export const matchesQuery = (text: string, query: string) => {
  const value = plain(text);
  return plain(query).split(" ").every((word) => value.includes(word));
};
/** One channel stands for all qualities that share a guide entry. */
export function guideGroups(channels: Item[]): Item[][] {
  const groups = new Map<string, Item[]>();
  for (const channel of channels) {
    const key = channel.epgId ? `epg:${channel.epgId}` : `id:${channel.id}`, group = groups.get(key);
    if (group) group.push(channel); else groups.set(key, [channel]);
  }
  return [...groups.values()];
}
