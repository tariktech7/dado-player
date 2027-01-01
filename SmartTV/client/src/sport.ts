// Finds matches in the programme guide of the active profile and compares them with the public
// match plan of Dado Connect. All comparing happens here: the channel list never leaves the device.
import type { Epg, Item } from "./types";

export type Sport = "football" | "basketball" | "mma";
export interface Team { id: string; name: string; sport: Sport; variant: string }
export interface Broadcast { channel: Item; start: number; end: number; title: string; description: string; repeat: boolean }
export interface SportEvent {
  id: string;
  sport: Sport;
  /** Two sides, or none for a conference or a fight night. */
  teams: Team[];
  title: string;
  competition: string;
  repeat: boolean;
  /** The airing that runs now or comes next. */
  start: number;
  end: number;
  broadcasts: Broadcast[];
  /** The same match at other times, mostly repeats the guide does not mark. */
  later: Broadcast[];
  /** Known from the match plan only. With "day" the time is still open. */
  planned?: "time" | "day";
  /** The competition as the plan names it, to look up who usually shows it. */
  league?: string;
}
/** A match of the public plan. */
export interface Fixture { sport: Sport; start: number; home?: string; away?: string; title?: string; competition?: string; day?: boolean }
/** Competition → country → channels that usually carry it. */
export type Rights = Record<string, Record<string, string[]>>;
export interface GuideEntry { channel: Item; rows: Epg[] }

const SPORTS: [Sport, RegExp][] = [
  ["basketball", /\b(basketball|basketbol|baskets?|koszykowka|pallacanestro|w?nba|euroleague|euroliga|fiba|bbl|liga endesa|portuguese lpb)\b/],
  ["mma", /\b(mma|ufc|bellator|pfl|oktagon|cage warriors|mixed martial arts|one championship)\b/],
  ["football", /\b(\w*fussball|football|futbol|pilka nozna|spfl|mls|ekstraklasa|pro league|national league|liga (?:wloska|hiszpanska|francuska|portugalska|niemiecka|angielska|szkocka|europy|mistrzow)|calcio|soccer|bundesliga|dfb|champions league|europa league|conference league|premier league|super lig|la ?liga|serie a|ligue [12]|eredivisie|nations league|fa cup|copa del rey|coppa italia|coupe de france|carabao cup|championship|uefa|fifa|efl|sampiyonlar ligi|ligue des champions|[23]\. liga)\b/],
];
// Other sports share words such as "Bundesliga" and "Champions League".
const OTHER = /\b(american football|nfl|ncaa football|super bowl|college football|handball|pilka reczna|volleyball|siatkowka|hokej|tenis|boks|zeglarstwo|horse racing|bjj|eishockey|ice hockey|hockey|nhl|del2?|penny del|tischtennis|table tennis|tennis|rugby|cricket|baseball|mlb|darts|snooker|futsal|beach ?soccer|esports?|e-sports?|esl|counter-?strike|fifa ?\d\d|ea sports fc|formel ?1|formula ?1|motogp|golf|radsport|boxen|boxing|wrestling|wwe|kickbox\w*)\b/;
/** Cheap first look: most programmes name no sport at all. */
const ANY = new RegExp(SPORTS.map(([, words]) => words.source).join("|"));
const SHOW = /\b(highlights?|zusammenfassung|magazin|magazine|vorbericht\w*|countdown|analyse|analysis|talk|news|nachrichten|pressekonferenz|press conference|doku\w*|documentary|documentaire|best of|klassiker|classics?|ruckblick|ozet\w*|resume|sintesi|studio|preview|review|reportage|story|legenden|tore|goals|top ?\d+|stammtisch|doppelpass|sportschau|embedded|weigh-?in|mayday|wiegen|auslosung|draw|gundem\w*|haber\w*|approfondimento|speciale|podcast|vodcast|derleme|skroty|magazyn|netbusters|retro|greatest|hall of fame|all in|die top|bjj|hinrunde|ruckrunde|mythos|ein leben lang|der arzt)\b/;
const REPEAT = /\b(wdh|wh|wiederholung|replay|repeat|re-?run|re-?live|tekrar\w*|rediffusion|rediff|replica|aufzeichnung)\b|\(w\)|\[w\]/;
const COMPETITION = /\b(league|laliga|liga|mls|ekstraklasa|ligue|lig|ligi|ligi'nde|pokal|cup|copa|coppa|coupe|kupa\w*|serie [abc]|eredivisie|bundesliga|championship|nba|wnba|bbl|euroleague|uefa|fifa|qualifi\w*|quali|testspiel|freundschaftsspiel|friendly|playoffs?|finale?|halbfinale|viertelfinale|achtelfinale|semi-?finals?|quarter-?finals?|gruppe|group|runde|round|spieltag|matchday|giornata|journee|hafta\w*|saison|season|hinspiel|ruckspiel|leg|relegation|em|wm|euro|world cup)\b/;
const GENERIC = /^(live|fussball|football|futbol|calcio|soccer|basketball|basketbol|re-?live|hd|uhd|4k|sport\w*|neu|new|mecz|regular season|canli|en direct|diretta|ab|um|heute|today|konferenz|conference|topspiel|einzelspiel|original|sky\b.*|dazn\b.*|ersatz|\d+|\d{1,2}[.:]\d{2}( uhr)?|\d{1,2}\.\d{1,2}\.?(\d{2,4})?|\d{4}\/\d{2,4}|tag \d+|teil \d+|folge \d+|part \d+)$/;
const ALIASES: Record<string, string> = {
  "olympique lyon": "lyon", "olympique lyonnais": "lyon", "olympique marseille": "marseille", "olympique marsylia": "marseille", "stade brestois 29": "brest", "stade brestois": "brest",
  "milan ac": "milan", "bayern monachium": "bayern munchen", "nott'm forest": "nottingham forest", "nottm forest": "nottingham forest", "wolves": "wolverhampton wanderers",
  "man united": "manchester united", "man utd": "manchester united", "manchester utd": "manchester united",
  "man city": "manchester city", "bayern": "bayern munchen", "bayern munich": "bayern munchen", "fcb": "bayern munchen",
  "dortmund": "borussia dortmund", "bvb": "borussia dortmund", "psg": "paris saint germain", "paris st germain": "paris saint germain", "paris sg": "paris saint germain",
  "inter mailand": "inter", "inter milan": "inter", "mailand": "milan", "gladbach": "borussia monchengladbach",
  "m'gladbach": "borussia monchengladbach", "leverkusen": "bayer leverkusen", "bayer 04 leverkusen": "bayer leverkusen",
  "spurs": "tottenham hotspur", "tottenham": "tottenham hotspur", "atletico": "atletico madrid",
};
const WOMEN = /\b(frauen(?:fussball)?|women'?s?|ladies|damen|kadin\w*|feminin\w*|femminile|donne|wnba|wsl)\b/;
const YOUTH = /\b(u-?(1\d|2[0-3])|jugend|youth|junioren|primavera|gencler)\b/;

/** Lower case without accents. The Turkish dotless i has no accent to remove. */
export function plain(text: string): string {
  let value = text.toLowerCase();
  if (/[^\x00-\x7f]/.test(value)) value = value.replace(/ß/g, "ss").replace(/ı/g, "i").replace(/[łŁ]/g, "l").replace(/ø/g, "o").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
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
  /\b(sports?\d?\+?|spor|deportes?|sportivo|dazn|espn|bein|bundesliga|eurosport|sportdigital|nba|ufc|fight|football|fussball|soccer|futbol|calcio|champions|laliga|premier league|tivibu|s sport|super ?sport|setanta|arena sport|canal\+ foot|rmc|magenta)\b|\b(sky|magenta|euro|canal|my|one|rtl)sports?\b/
    .test(plain(`${name} ${category}`.replace(/\|[^|]*\||magenta (tv|musik)/gi, " ")));

function variantOf(text: string): string {
  const value = plain(text), youth = YOUTH.exec(value);
  return [WOMEN.test(value) ? "women" : "", youth ? (youth[2] ? `u${youth[2]}` : "youth") : ""].filter(Boolean).join("-");
}
function team(raw: string, sport: Sport, context: string): Team {
  const name = raw.replace(/\s+/g, " ").trim();
  const bare = plain(name).replace(WOMEN, "").replace(YOUTH, "").replace(/[^a-z0-9'\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af ]/g, " ")
    .replace(/\b(fc|cf|afc|cfc|sc|ssc|bc|ac|as|us|rc|cd|cp|sv|fsv|tsg|vfb|vfl|osc|calcio|1)\b/g, " ").replace(/(\S.*?)\s(0\d|1[89]\d\d)(?=\s|$)/g, "$1 ")
    .replace(/\s+/g, " ").trim() || plain(name);
  const variant = variantOf(`${name} ${context}`);
  return { id: [sport, variant, (sport === "football" && ALIASES[bare]) || bare].join(":"), name, sport, variant };
}
const teamLike = (text: string) => {
  const value = plain(text);
  return value.length >= 2 && value.length <= 40 && /[a-z\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]/.test(value) && value.split(" ").length <= 5 &&
    // A sentence or an episode number is no team: "Es gibt nur einen", "2026/2027 EP 17".
    (text.match(/(^|\s)(?!de |da |do |di |del |der |den |of |und |and |et |ve |the |la |le |el |al |im |van |von |bei |am )[a-zà-ÿ]{2,}/g) || []).length < 2 && !/\b(ep|episode|folge|teil|week) ?\d+|\d{4}\/\d/.test(value) &&
    !GENERIC.test(value) && !COMPETITION.test(value) && !SHOW.test(value);
};

/** "League: A - B, matchday 3" → both sides and what remains. */
export function pairing(text: string): { home: string; away: string; rest: string } | null {
  // Brackets hold the league, the country or "women". They belong to the match, not to one side.
  const notes: string[] = [];
  const clean = text.replace(/\s*[([]([^)\]]*)[)\]]/g, (_, note) => { notes.push(note.trim()); return " "; })
    .replace(/\b(live|canlı|en direct|diretta)\b\s*[:!-]?/gi, " ").replace(/([a-zà-ÿ]{4}|\s)\.\s+/gi, "$1 | ") + notes.map((note) => ` | ${note}`).join("");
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
    rest: parts.filter((part, i) => i !== index && i !== index - 1 && !GENERIC.test(plain(part.text)) && !/commentary|kick-off|coverage/i.test(part.text) && !REPEAT.test(plain(part.text))).map((part) => part.text).join(" · "),
  });
  const versus = parts.findIndex((part, i) => i > 0 && part.link === "vs");
  if (versus > 0) return teamLike(parts[versus - 1].text) && teamLike(parts[versus].text) ? pair(versus) : null;
  const dashes = parts.map((part, i) => i > 0 && part.link === "-" && teamLike(part.text) && teamLike(parts[i - 1].text) ? i : 0).filter(Boolean);
  // Three names in a row leave open who plays whom.
  return dashes.length === 1 ? pair(dashes[0]) : null;
}

/** British guides write "Leeds United play host to Everton at Elland Road". */
const SENTENCE = /^(?:[^,.]{0,60}, )?(?:the )?([^,.]{3,40}?) (?:plays? host to|hosts?|welcomes?|takes? on|faces?|entertains?|meets?|visits?|travels? to (?:[^,.]{3,40}? to (?:face|play|take on) )?)\s*(?:the )?([^,.]{3,40}?)(?= (?:at|in|on|for|from|as|to|with|when|this|who|by|looking|hoping)\b|[.,;(]|$)/i;
function sentence(text: string): Pair | null {
  const hit = SENTENCE.exec(text);
  return hit && /^[A-ZÀ-Þ]/.test(hit[1]) && /^[A-ZÀ-Þ]/.test(hit[2]) && teamLike(hit[1]) && teamLike(hit[2]) ? { home: hit[1], away: hit[2], rest: "" } : null;
}

interface Found { sport: Sport; teams: Team[]; title: string; competition: string; repeat: boolean }
type Pair = NonNullable<ReturnType<typeof pairing>>;
/** A pairing whose sport the programme leaves open. Other channels may name it. */
interface Read { found: Found | null; open: Pair | null }
const NOTHING: Read = { found: null, open: null };
function match(pair: Pair, sport: Sport, title: string, competition: string, repeat: boolean): Found | null {
  const context = `${title} ${pair.rest}`, teams = [team(pair.home, sport, context), team(pair.away, sport, context)];
  return teams[0].id === teams[1].id ? null
    : { sport, teams, title: `${teams[0].name} – ${teams[1].name}`, competition: pair.rest || competition, repeat };
}
function read(row: Epg, channel: string): Read {
  const title = row.title.replace(/\s+/g, " ").trim(), lead = row.description.slice(0, 140).replace(/\s+/g, " ").trim();
  const value = plain(title), all = lead ? `${value} ${plain(lead)}` : value;
  const usual = usualSport(channel);
  const certain = usual || ANY.test(all);
  if (!title || (!certain && !/ (-|–|—|vs?\.?|@) /i.test(title)) || SHOW.test(value)) return NOTHING;
  const named = sportOf(title);
  // Another sport named in the title wins over what the channel usually shows.
  if (!named && OTHER.test(value)) return NOTHING;
  const told = OTHER.test(all) ? null : sportOf(lead), sport = named || told || usual;
  const repeat = REPEAT.test(value) || REPEAT.test(plain(lead));
  if (sport === "mma") return named ? { found: { sport, teams: [], title: title.replace(/^mma\s*[|:]\s*|\((en )?espa[nñ]ol\)\s*/gi, "").replace(/\s*[:-]?\s*(fight pass |early )?prelim\w*$/i, ""), competition: "", repeat }, open: null } : NOTHING;
  const inTitle = pairing(title), pair = inTitle || (named || told ? pairing(lead) || sentence(lead) : null);
  if (pair) {
    // Clubs ending in "spor" or carrying FC and FK play football when nothing else is said.
    const club = /(spor|\b(fc|cf|afc|fk))$|^(fc|fk|afc)\b/;
    const kind = sport || (!OTHER.test(all) && sportChannel(channel, "") && (club.test(plain(pair.home)) || club.test(plain(pair.away))) ? "football" : null);
    return kind ? { found: match(pair, kind, title, inTitle ? "" : title, repeat), open: null } : OTHER.test(all) || !sportChannel(channel, "") ? NOTHING : { found: null, open: pair };
  }
  // Without names only a broadcast of several matches is certain enough to show.
  return named && /\b(konferenz|conference|multiplex|diretta gol|simulcast)\b/.test(value.replace(/conference league/g, ""))
    ? { found: { sport: named, teams: [], title, competition: "", repeat }, open: null } : NOTHING;
}
export const readProgramme = (row: Epg, channel: string) => read(row, channel).found;

const known = new WeakMap<Epg, Read & { on: string }>();
/** The page asks again with every loaded channel. A programme is read once. */
function remembered(row: Epg, channel: string): Read {
  const old = known.get(row);
  if (old?.on === channel) return old;
  const result = { ...read(row, channel), on: channel };
  known.set(row, result);
  return result;
}

export const readAhead = (rows: Epg[], channel: string) => rows.forEach((row) => remembered(row, channel));

const SHORT = /^(fc|cf|sc|ac|as|sv|fsv|rb|tsg|hsv|psg|nba|ufc|mma|mls|vfb|vfl|la|cd|cp|afc|ssc|us|usa|bbl|rc|osc|ncaa|acf|ss|efl|uefa|dfb|ii|iii|vs|u\d\d)$/i;
const spelled = (text: string) => /[a-zà-ÿ]/.test(text) ? text
  : text.replace(/[^\s|()-]+/g, (word) => SHORT.test(word) || /\d|\../.test(word) ? word : word[0] + word.slice(1).toLowerCase()).replace(/\bvs\.?\s/gi, "vs. ").replace(/\bVFB\b/g, "VfB").replace(/\bVFL\b/g, "VfL");
const LENGTH: Record<Sport, number> = { football: 135 * 60, basketball: 150 * 60, mma: 300 * 60 };
const namedEvents = new Map<string, { title: string; sport: Sport; parts: number[] } | null>();
/**
 * Some providers open one channel per match and write it into the name:
 * "DE: LALIGA - REAL MADRID - GETAFE (03.01 16:12)". The time is taken as local time, the length is assumed.
 */
export function eventRow(name: string, category: string, now: number): Epg | null {
  const key = `${category}\n${name}`;
  let event = namedEvents.get(key);
  if (event === undefined) {
    event = null;
    const at = /[\s(]+(?:(\d{4})-(\d\d?)-(\d\d?)|(\d\d?)[./](\d\d?)(?:[./](\d{4}))?\.?),?\s+(\d\d?):(\d\d)(?::\d\d)?\s*\)?\s*$/.exec(name);
    if (at) {
      let title = name.slice(0, at.index).replace(/^\s*[A-Z]{2,3}\s*:\s*/, "").replace(/^\|[^|]*\|\s*/, "").trim();
      if (/\bnba\b/i.test(category) && /^(regular season|play-?offs?|preseason)\b/i.test(title)) title = `NBA | ${title}`;
      const sport = sportOf(title);
      if (sport) event = { title: spelled(title), sport, parts: [at[1] || at[6] || 0, at[2] || at[5], at[3] || at[4], at[7], at[8]].map(Number) };
    }
    if (namedEvents.size > 20_000) namedEvents.clear();
    namedEvents.set(key, event);
  }
  if (!event) return null;
  const [year, month, day, hour, minute] = event.parts, here = new Date(now * 1000).getFullYear();
  const time = (y: number) => new Date(y, month - 1, day, hour, minute).getTime() / 1000;
  // Without a year the nearest date is meant.
  const start = year ? time(year) : [here - 1, here, here + 1].map(time).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
  return { title: event.title, description: "", start, end: start + LENGTH[event.sport] };
}

const REPLAY_SECONDS = 72 * 3600, SUMMARY_SECONDS = 50 * 60, OLD_SECONDS = 31 * 86400;
export const sameSide = (a: string, b: string) => a === b || (a.length > b.length ? part(a, b) : part(b, a));
/** "newcastle" is the start of "newcastle united", "mavericks" the end of "dallas mavericks". */
const part = (long: string, short: string) => {
  const cut = short.lastIndexOf(":") + 1;
  return long.startsWith(short.slice(0, cut)) && (long.startsWith(`${short} `) || long.endsWith(` ${short.slice(cut)}`));
};
/** First and last word of a side, to look up matches written differently. */
const corners = (side: Team) => { const words = side.id.slice(side.id.lastIndexOf(":") + 1).split(" "); return [words[0], words[words.length - 1]].map((word) => `${side.sport}:${word}`); };
/** Some guides name the guest first. The other way round on another day it is the second leg. */
const sameTeams = (a: Team[], b: Team[], apart: number) => a.length === 2 && b.length === 2 &&
  ((sameSide(a[0].id, b[0].id) && sameSide(a[1].id, b[1].id)) || (apart < 12 * 3600 && sameSide(a[0].id, b[1].id) && sameSide(a[1].id, b[0].id)));

// Words many clubs share say nothing about who plays.
const COMMON = /^(united|city|town|real|club|clube|sporting|racing|athletic|atletico|deportivo|borussia|olympique|county|rovers|wanderers|albion|angeles|york|state|saint|north|west|south|east|golden|trail|new|los|san|den|del|von|the)$/;
const spoken = (side: Team) => {
  const name = side.id.slice(side.id.lastIndexOf(":") + 1), words = name.split(" ").filter((word) => word.length > 3 && !COMMON.test(word));
  return words.length ? words : [name];
};
const cardKey = (title: string, sport: Sport = "mma") => {
  const card = /\b(ufc|oktagon|pfl|bellator) (\d+|fight night)\b/.exec(plain(title));
  return `${sport}#${card ? card[0] : plain(title)}`;
};
/** "Celta Vigo" and "RC Celta de Vigo": official and everyday names share a word that stands for the club. */
const akin = (a: Team[], b: Planned) => a.length === 2 && b.teams.length === 2 && a.every((side, i) => side.variant === b.teams[i].variant &&
  side.sport === b.teams[i].sport && spoken(side).some((word) => b.words[i].indexOf(word) >= 0));
const fromPlan = ({ fixture, teams }: Planned): Found => ({ sport: fixture.sport, teams, repeat: false, competition: fixture.competition || "",
  title: teams.length ? `${teams[0].name} – ${teams[1].name}` : fixture.title || "" });
interface Planned { fixture: Fixture; teams: Team[]; words: string[][]; end: number }
const plans = new WeakMap<Fixture[], Planned[]>();
function planned(plan: Fixture[]): Planned[] {
  let list = plans.get(plan);
  if (!list) {
    list = plan.map((fixture) => {
      const teams = fixture.home && fixture.away ? [fixture.home, fixture.away].map((name) => team(name, fixture.sport, fixture.competition || "")) : [];
      return { fixture, teams, words: teams.map(spoken), end: fixture.start + (fixture.day ? 12 * 3600 : LENGTH[fixture.sport]) };
    });
    plans.set(plan, list);
  }
  return list;
}
const named = (text: string, entry: Planned) => entry.words.length === 2 && entry.words.every((words) => words.some((word) => text.includes(` ${word} `)));
const spaced = (text: string) => ` ${plain(text).replace(/[^a-z0-9\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]+/g, " ")} `;

/** Channels named after a match, without a time of their own: the plan knows when it starts. */
export function planEntries(channels: Item[], plan: Fixture[], now: number): GuideEntry[] {
  const near = planned(plan).filter((entry) => !entry.fixture.day && entry.end > now && entry.fixture.start < now + 36 * 3600);
  const byWord = new Map<string, Planned[]>(), found: GuideEntry[] = [];
  for (const entry of near) for (const word of entry.words[0] || []) byWord.set(word, (byWord.get(word) || []).concat(entry));
  if (byWord.size) for (const channel of channels) {
    if (!/ (-|–|vs?\.?|x|@|gegen|contre|contro) /i.test(channel.name)) continue;
    const text = spaced(channel.name);
    for (const word of text.trim().split(" ")) {
      const entry = (byWord.get(word) || []).find((other) => named(text, other));
      if (!entry) continue;
      const { home, away, start } = entry.fixture;
      found.push({ channel, rows: [{ title: `${home} - ${away}`, description: "", start, end: entry.end }] });
      break;
    }
  }
  return found;
}

const planHits = new WeakMap<Epg, { plan: Fixture[]; hit: Planned | null }>();
/** A programme that names both sides without the usual "A - B", around the planned kick-off. */
function planHit(row: Epg, plan: Fixture[]): Planned | null {
  const old = planHits.get(row);
  if (old?.plan === plan) return old.hit;
  let hit: Planned | null = null;
  const length = row.end - row.start;
  if (length >= 80 * 60 && length <= 6 * 3600) {
    const near = planned(plan).filter(({ fixture, words }) => words.length && !fixture.day && row.start > fixture.start - 100 * 60 && row.start < fixture.start + 30 * 60);
    if (near.length) {
      const text = spaced(`${row.title} ${row.description.slice(0, 300)}`), title = plain(row.title);
      if (!SHOW.test(title) && !REPEAT.test(title)) hit = near.find((entry) => named(text, entry)) || null;
    }
  }
  planHits.set(row, { plan, hit });
  return hit;
}

export function sportEvents(guide: GuideEntry[], now: number, plan: Fixture[] = []): SportEvent[] {
  const rows: { channel: Item; row: Epg; found: Found }[] = [], open: { channel: Item; row: Epg; pair: Pair }[] = [], sides = new Map<string, Sport | null>();
  const bare = (side: Team) => side.id.slice(side.id.lastIndexOf(":") + 1);
  // "Newcastle" alone is enough later on, unless two sports use the word.
  const learn = (word: string, sport: Sport) => sides.set(word, sides.has(word) && sides.get(word) !== sport ? null : sport);
  for (const entry of guide) for (const row of entry.rows) {
    if (!(row.end > now) || !(row.end > row.start)) continue;
    const result = remembered(row, entry.channel.name);
    // Nobody plays that fast: a summary under the name of the match.
    if (row.end - row.start < SUMMARY_SECONDS && (result.found?.teams.length || result.open)) continue;
    if (result.found) {
      rows.push({ channel: entry.channel, row, found: result.found });
      for (const side of result.found.teams) {
        const name = bare(side), first = name.split(" ")[0];
        learn(name, side.sport);
        if (first !== name && first.length > 4) learn(first, side.sport);
      }
      continue;
    }
    const hit = plan.length ? planHit(row, plan) : null;
    if (hit) rows.push({ channel: entry.channel, row, found: fromPlan(hit) });
    else if (result.open) open.push({ channel: entry.channel, row, pair: result.open });
  }
  // "Lyon - Marseille" without a sport: another channel named it for both sides.
  for (const { channel, row, pair } of open) {
    const sport = sides.get(bare(team(pair.home, "football", "")));
    if (!sport || sides.get(bare(team(pair.away, "football", ""))) !== sport) continue;
    const found = match(pair, sport, row.title, "", false);
    if (found) rows.push({ channel, row, found });
  }
  rows.sort((a, b) => a.row.start - b.row.start);
  interface Group { found: Found; key: string; last: number; all: Broadcast[]; plan?: Planned }
  const groups: Group[] = [], byKey = new Map<string, Group[]>(), byWord = new Map<string, Group[]>();
  for (const { channel, row, found } of rows) {
    const key = found.teams.length ? `${found.sport}#${found.teams.map((side) => side.id).join("|")}` : cardKey(found.title, found.sport);
    const list = byKey.get(key) || [];
    byKey.set(key, list);
    // Channels repeat a match for days. A second leg comes later.
    let group = list.find((other) => row.start - other.last < REPLAY_SECONDS);
    if (!group && found.teams.length) {
      // "Newcastle" and "Newcastle United" at the same time are one match.
      for (const word of corners(found.teams[0])) {
        const near = byWord.get(word) || [];
        // Newest first. Words such as "FC" or "City" belong to many matches, so the look back is limited.
        for (let i = near.length - 1; !group && i >= 0 && i >= near.length - 200; i--) {
          const apart = Math.abs(near[i].last - row.start);
          if (apart < REPLAY_SECONDS && sameTeams(near[i].found.teams, found.teams, apart)) group = near[i];
        }
      }
      if (group) list.push(group);
    }
    if (!group) { group = { found, key: list.length ? `${key}@${list.length}` : key, last: row.start, all: [] };
      list.push(group);
      groups.push(group);
      for (const word of new Set(found.teams.map(corners).reduce((a, b) => a.concat(b), []))) {
        const same = byWord.get(word);
        if (same) same.push(group); else byWord.set(word, [group]);
      }
    }
    group.last = Math.max(group.last, row.start);
    if (!group.found.competition && found.competition) group.found = { ...group.found, competition: found.competition };
    // The full names say more than "Leeds" or "Mavericks".
    const longer = found.teams.length === 2 && found.title.length > group.found.title.length && found.teams.every((side) => side.name.length <= 28);
    if (longer && sameSide(found.teams[0].id, group.found.teams[0].id)) group.found = { ...group.found, title: found.title, teams: found.teams };
    if (!group.all.some((other) => other.channel.id === channel.id && other.start === row.start))
      group.all.push({ channel, start: row.start, end: row.end, title: row.title, description: row.description, repeat: found.repeat });
  }
  // Matches still to come first. What is left over may be a repeat of one that is over.
  const entries = planned(plan);
  for (const entry of entries.filter((other) => other.end > now).concat(entries.filter((other) => !(other.end > now) && !other.fixture.day))) {
    const { fixture, teams, words } = entry, over = !(entry.end > now);
    const away = (group: Group) => Math.min(...group.all.map((other) => Math.abs(other.start - fixture.start)));
    const near = teams.length ? corners(teams[0]).concat(words[0].map((word) => `${fixture.sport}:${word}`)).reduce((list: Group[], word) => list.concat(byWord.get(word) || []), [])
      : byKey.get(cardKey(fixture.title || "")) || [];
    const exact = (other: Group) => !teams.length || sameTeams(other.found.teams, teams, away(other));
    const group = near.filter((other) => !other.plan && away(other) < (over ? OLD_SECONDS : REPLAY_SECONDS) && (exact(other) || akin(other.found.teams, entry)))
      .sort((a, b) => Number(exact(b)) - Number(exact(a)) || away(a) - away(b))[0];
    if (group && !fixture.day) for (const other of group.all) if (other.start > entry.end) other.repeat = true;
    if (over) continue;
    if (!group) { groups.push({ found: fromPlan(entry), key: `plan:${fixture.sport}:${fixture.start}:${fixture.home || fixture.title}`, last: fixture.start, all: [], plan: entry }); continue; }
    group.plan = entry;
    if (!group.found.competition && fixture.competition) group.found = { ...group.found, competition: fixture.competition };
  }
  return groups.map(({ found, key, all, plan: entry }) => {
    // The guide holds only later repeats of a match that is still to come.
    if (entry && (!all.length || (!entry.fixture.day && all.every((other) => other.start > entry.end))))
      return { ...found, repeat: false, id: key, start: entry.fixture.start, end: entry.end, broadcasts: [], later: all, league: entry.fixture.competition, planned: entry.fixture.day ? "day" as const : "time" as const };
    const first = all.find((other) => !other.repeat) || all[0];
    // Everything that overlaps the first airing belongs to it. The rest is listed as further times.
    const broadcasts = all.filter((other) => other.start < first.end && other.repeat === first.repeat && Math.min(other.end, first.end) - Math.max(other.start, first.start) >= Math.min(other.end - other.start, first.end - first.start) / 2);
    const unique = broadcasts.filter((other, index) => broadcasts.findIndex((entry) => entry.channel.id === other.channel.id) === index);
    return { ...found, repeat: first.repeat, id: key, start: first.start, end: Math.max(...unique.map((other) => other.end)), broadcasts: unique, later: all.filter((other) => !broadcasts.includes(other)), league: entry?.fixture.competition };
  }).sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
}

export const SOON_SECONDS = 2 * 3600;
export function sportSections(all: SportEvent[], now: number) {
  // Matches only the plan knows cannot be watched from this list. They come last.
  const events = all.filter((event) => event.broadcasts.length);
  return {
    // A match on many channels at once is rarely a repeat.
    now: events.filter((event) => event.start <= now && event.end > now).sort((a, b) => Number(a.repeat) - Number(b.repeat) || b.broadcasts.length - a.broadcasts.length),
    soon: events.filter((event) => event.start > now && event.start <= now + SOON_SECONDS),
    later: events.filter((event) => event.start > now + SOON_SECONDS),
    planned: all.filter((event) => !events.includes(event)),
  };
}
const COUNTRIES: Record<string, string> = { GB: "UK", EN: "UK", ENG: "UK", GER: "DE", TUR: "TR", ARA: "AR", BEIN: "AR" };
/** "UK: SKY SPORTS PREMIER LEAGUE FHD" → country and bare name. */
function channelName(name: string): [string, string] {
  const country = /^\W*([A-Z]{2,4})\s*[:|]/.exec(name);
  const bare = plain(name.slice(country ? country[0].length : 0).replace(/\|[^|]*\||[([][^)\]]*[)\]]/g, " "))
    .replace(/[^a-z0-9+. ]/g, " ").replace(/\b(fhd|uhd|qhd|hd|sd|4k|hevc|h26[45]|raw|[56]0 ?fps|1080p?)\b/g, " ").replace(/\s+/g, " ").trim();
  return [country ? COUNTRIES[country[1]] || country[1] : "", bare];
}
export function channelIndex(channels: Item[]): Map<string, Item[]> {
  const index = new Map<string, Item[]>();
  for (const channel of channels) {
    const key = channelName(channel.name).join(":"), same = index.get(key);
    if (same) same.push(channel); else index.set(key, [channel]);
  }
  return index;
}
const EMPTY = /\b(sendepause|coming soon|no event|kein (programm|event)|to be announced|tba|off air)\b/;
/** Channels that usually carry the competition. Which of them shows this match nobody has confirmed. */
export function likelyChannels(event: SportEvent, rights: Rights, index: Map<string, Item[]>, rows: Map<string, Epg[]>): Item[] {
  const countries = !event.repeat && event.league && rights[event.league] || {}, list: Item[] = [];
  // The guide of the channel names something else for that time.
  const busy = (channel: Item) => event.planned !== "day" && (rows.get(channel.id) || []).some((row) => row.start <= event.start + 1800 && row.end > event.start + 1800 && !EMPTY.test(plain(row.title)));
  for (const country of Object.keys(countries)) for (const name of countries[country]) for (const key of [`${country}:${name}`, `:${name}`])
    for (const channel of (index.get(key) || []).slice(0, 3))
      if (!list.includes(channel) && !busy(channel) && !event.broadcasts.some((other) => other.channel.id === channel.id)) list.push(channel);
  return list;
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
