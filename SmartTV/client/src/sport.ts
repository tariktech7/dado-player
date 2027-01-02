// Finds matches in the programme guide of the active profile and compares them with the public
// match plan of Dado Connect. All comparing happens here: the channel list never leaves the device.
import type { Epg, Item } from "./types";
import nations from "../../../shared/nations.json" with { type: "json" };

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
  /** When the match itself starts, as far as known. */
  kickoff?: number;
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
const COMPETITION = /\b(league|laliga|liga|mls|ekstraklasa|ligue|lig|ligi|ligi'nde|pokal|cup|copa|coppa|coupe|kupa\w*|serie [abc]|eredivisie|bundesliga|championship|nba|wnba|bbl|euroleague|uefa|fifa|qualifi\w*|quali|testspiel|freundschaftsspiel|friendly|playoffs?|finale?|halbfinale|viertelfinale|achtelfinale|semi-?finals?|quarter-?finals?|gruppe|group|runde|round|spieltag|matchday|giornata|journee|hafta\w*|saison|season|hinspiel|ruckspiel|leg|relegation|em|wm|euro|world cup|third place)\b/;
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
  // Paris has two clubs. The short name alone would stand for both.
  "paris": "paris fc", "florenz": "fiorentina", "rom": "roma", "lazio rom": "lazio", "genua": "genoa", "neapel": "napoli", "turin": "torino", "juventus turin": "juventus",
  "atalanta bergamo": "atalanta", "venedig": "venezia", "internazionale": "inter", "inter mediolan": "inter", "rb lipsk": "rb leipzig", "werder brema": "werder bremen", "kolonia": "koln",
  "real betis sevilla": "real betis", "real betis balompie": "real betis", "espanyol barcelona": "espanyol", "rcd espanyol": "espanyol", "athletic club": "athletic bilbao",
  "deportivo a coruna": "deportivo la coruna", "havre": "le havre", "sl benfica": "benfica", "benfica lissabon": "benfica", "sporting lissabon": "sporting",
};
const WOMEN = /\b(frauen(?:fussball)?|women'?s?|ladies|damen|kadin\w*|feminin\w*|femminile|donne|wnba|wsl)\b/;
const YOUTH = /\b(u-?(1\d|2[0-3])|jugend|youth|junioren|primavera|gencler)\b/;

/** Lower case without accents. The Turkish dotless i has no accent to remove. */
export function plain(text: string): string {
  let value = text.toLowerCase();
  if (/[^\x00-\x7f]/.test(value)) value = value.replace(/ß/g, "ss").replace(/ı/g, "i").replace(/[łŁ]/g, "l").replace(/ø/g, "o").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return value.replace(/\s+/g, " ").trim();
}

/** National teams carry another name in every guide. The English one stands for all. */
const NATIONS = new Map<string, string>(), LABELS = new Map<string, string[]>();
for (const code of Object.keys(nations)) {
  const names = (nations as Record<string, string[]>)[code], id = plain(names[0]);
  LABELS.set(id, names);
  for (const name of names) NATIONS.set(plain(name), id);
}
const LANGUAGES = ["en", "de", "tr", "fr", "it"];
/** "Germany" becomes "Deutschland" in a German app. Clubs keep their name. */
export function sideName(side: Team, language: string): string {
  return (side.sport === "football" && nationName(side.id.slice(side.id.lastIndexOf(":") + 1), language)) || side.name;
}
export function nationName(name: string, language: string): string {
  const names = LABELS.get(plain(name));
  return names ? names[Math.max(0, LANGUAGES.indexOf(language))] : "";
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
  return { id: [sport, variant, (sport === "football" && (ALIASES[bare] || NATIONS.get(bare))) || bare].join(":"), name, sport, variant };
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

/** "Mauricio Pochettino's Manchester United" */
const owned = (name: string) => name.replace(/^(?:[A-ZÀ-Þ][^\s]* ){0,3}[A-ZÀ-Þ][^\s]*['’]s (?=[A-ZÀ-Þ])/, "");
/** British guides write "Leeds United play host to Everton at Elland Road". */
const SENTENCE = /^(?:[^,.]{0,60}, )?(?:the )?([^,.]{3,40}?) (?:plays? host to|hosts?|welcomes?|takes? on|faces?|entertains?|meets?|visits?|travels? to (?:[^,.]{3,40}? to (?:face|play|take on) )?)\s*(?:the )?([^,.]{3,40}?)(?= (?:at|in|on|for|from|as|to|with|when|this|who|by|looking|hoping)\b|[.,;(]|$)/i;
function sentence(text: string): Pair | null {
  const hit = SENTENCE.exec(text);
  return hit && /^[A-ZÀ-Þ]/.test(hit[1]) && /^[A-ZÀ-Þ]/.test(hit[2]) && teamLike(hit[1]) && teamLike(hit[2]) ? { home: owned(hit[1]), away: owned(hit[2]), rest: "" } : null;
}

interface Found { sport: Sport; teams: Team[]; title: string; competition: string; repeat: boolean }
type Pair = NonNullable<ReturnType<typeof pairing>>;
/** A pairing whose sport the programme leaves open. Other channels may name it. */
interface Read { found: Found | null; open: Pair | null }
const EUROPE: [string, RegExp][] = [
  ["Conference League", /conference league|liga konferencji|konferans ligi|ligue conference/],
  ["Europa League", /europa league|liga europy|uefa avrupa ligi|ligue europa/],
  ["Champions League", /champions league|liga mistrzow|sampiyonlar ligi|ligue des champions/],
];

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

/** The same two clubs also meet in cups the plan may not hold. */
const KNOCKOUT = /\b(cup|pokal|copa|coppa|coupe|kupa\w*|beker|taca|champions league|europa league|conference league|super ?cup|supercopa|supercoppa|trophee|friendly|testspiel|freundschaftsspiel|viertelfinale|halbfinale|achtelfinale|quarter-?finals?|semi-?finals?|final|finale|klubfreundschaft\w*)\b/;
const known = new WeakMap<Epg, Read & { on: string; cup: boolean; far: boolean; europe: string }>();
const kinds = new Map<string, string>();
/** All a programme needs to know of its channel. The qualities of one channel share it. */
function channelKind(channel: string): string {
  let kind = kinds.get(channel);
  if (kind === undefined) kinds.set(channel, kind = `${usualSport(channel)}:${sportChannel(channel, "")}`);
  return kind;
}
/** The page asks again with every loaded channel. A programme is read once. */
function remembered(row: Epg, channel: string) {
  const on = channelKind(channel), old = known.get(row);
  if (old?.on === on) return old;
  const value = read(row, channel), text = value.found?.teams.length || value.open ? plain(`${row.title} ${row.description.slice(0, 200)}`) : "";
  const europe = /\b(afc|caf|concacaf|ofc|quali\w*|women|frauen)\b/.test(text) ? undefined : EUROPE.find(([, name]) => name.test(text));
  const result = { ...value, on, cup: KNOCKOUT.test(text), far: FAR.test(text), europe: europe ? europe[0] : "" };
  known.set(row, result);
  return result;
}

/** Only these lengths can be a match the plan knows. */
const matchLong = (row: Epg) => row.end - row.start >= 80 * 60 && row.end - row.start <= 6 * 3600;
/**
 * Reads a programme and keeps what the page needs of it: every match, and of what else is still to come the time and title.
 * A whole week of every channel would fill the memory of a TV. Yields, so that a caller can let the remote through.
 */
export function* condense(rows: Epg[], channels: string[], now: number): Generator<void, Epg[]> {
  const kinds = new Map(channels.map((channel) => [channelKind(channel), channel])), kept: Epg[] = [];
  for (const row of rows) {
    let match = false;
    for (const channel of kinds.values()) { const { found, open } = remembered(row, channel); if (found || open) { match = true; break; } }
    if (match) kept.push(row);
    else if (row.end > now - 6 * 3600) kept.push(matchLong(row) ? row : { title: row.title, description: "", start: row.start, end: row.end });
    yield;
  }
  return kept;
}
const told = new WeakMap<Epg[], Map<string, Epg[]>>();
/** The rows that name a match. Most name none, and every look at the page would read them all again. */
function matchRows(rows: Epg[], channel: string): Epg[] {
  let kinds = told.get(rows);
  if (!kinds) told.set(rows, kinds = new Map());
  const kind = channelKind(channel);
  let list = kinds.get(kind);
  if (!list) kinds.set(kind, list = rows.filter((row) => { const { found, open } = remembered(row, channel); return row.end > row.start && (found || open); }));
  return list;
}
const hitRows = new WeakMap<Epg[], { plan: Fixture[]; rows: Epg[] }>();
/** The rows in which only the plan recognises a match. */
function plannedRows(rows: Epg[], plan: Fixture[], coming: Planned[], now: number): Epg[] {
  let old = hitRows.get(rows);
  if (old?.plan !== plan) hitRows.set(rows, old = { plan, rows: rows.filter((row) => row.end > now && planHit(row, plan, coming)) });
  return old!.rows;
}

const SHORT = /^(fc|cf|sc|ac|as|sv|fsv|rb|tsg|hsv|psg|nba|ufc|mma|mls|vfb|vfl|la|cd|cp|afc|ssc|us|usa|bbl|rc|osc|ncaa|acf|ss|efl|uefa|dfb|ii|iii|vs|u\d\d)$/i;
const spelled = (text: string) => /[a-zà-ÿ]/.test(text) ? text
  : text.replace(/[^\s|()-]+/g, (word) => SHORT.test(word) || /\d|\../.test(word) ? word : word[0] + word.slice(1).toLowerCase()).replace(/\bvs\.?\s/gi, "vs. ").replace(/\bVFB\b/g, "VfB").replace(/\bVFL\b/g, "VfL");
const LENGTH: Record<Sport, number> = { football: 135 * 60, basketball: 150 * 60, mma: 300 * 60 };
/** Programmes read from a channel name that carries the date of its match. */
const dated = new WeakSet<Epg>();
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
  const row = { title: event.title, description: "", start, end: start + LENGTH[event.sport] };
  dated.add(row);
  return row;
}

const REPLAY_SECONDS = 72 * 3600, SUMMARY_SECONDS = 50 * 60, ROUND_SECONDS = 5 * 86400, AHEAD_SECONDS = 45 * 86400, LOOP_MATCHES = 8;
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
/** Runs steps in one go. */
export function whole<T>(steps: Generator<void, T>): T {
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
export function* preparePlan(plan: Fixture[]): Generator<void, Planned[]> {
  let list = plans.get(plan);
  if (!list) {
    list = [];
    for (const fixture of plan) {
      const teams = fixture.home && fixture.away ? [fixture.home, fixture.away].map((name) => team(name, fixture.sport, fixture.competition || "")) : [];
      list.push({ fixture, teams, words: teams.map(spoken), end: fixture.start + (fixture.day ? 12 * 3600 : LENGTH[fixture.sport]) });
      yield;
    }
    plans.set(plan, list);
  }
  return list;
}
const planned = (plan: Fixture[]) => whole(preparePlan(plan));
const named = (text: string, entry: Planned) => entry.words.length === 2 && entry.words.every((words) => words.some((word) => text.includes(` ${word} `)));
const spaced = (text: string) => ` ${plain(text).replace(/[^a-z0-9\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]+/g, " ")} `;

/** Channels named after a match, without a time of their own: the plan knows when it starts. */
export function* planEntries(channels: Item[], plan: Fixture[], now: number): Generator<void, GuideEntry[]> {
  const near = planned(plan).filter((entry) => !entry.fixture.day && entry.end > now && entry.fixture.start < now + 36 * 3600);
  const byWord = new Map<string, Planned[]>(), found: GuideEntry[] = [];
  for (const entry of near) for (const word of entry.words[0] || []) byWord.set(word, (byWord.get(word) || []).concat(entry));
  if (byWord.size) for (const channel of channels) {
    yield;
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
function planHit(row: Epg, plan: Fixture[], coming: Planned[]): Planned | null {
  const old = planHits.get(row);
  if (old?.plan === plan) return old.hit;
  let hit: Planned | null = null;
  if (matchLong(row)) {
    const near = coming.filter(({ fixture }) => row.start > fixture.start - 100 * 60 && row.start < fixture.start + 30 * 60);
    if (near.length) {
      const text = spaced(`${row.title} ${row.description.slice(0, 300)}`), title = plain(row.title);
      if (!SHOW.test(title) && !REPEAT.test(title)) hit = near.find((entry) => named(text, entry)) || null;
    }
  }
  planHits.set(row, { plan, hit });
  return hit;
}

interface Airing { channel: Item; row: Epg; found: Found; loop: boolean }
interface Group { found: Found; key: string; last: number; all: (Broadcast & { said: boolean; sure: boolean; loop: boolean; idle: boolean })[]; plan?: Planned; moved?: number; aired: number; cup: boolean; gone?: boolean }

/** The plan by words of the home side, to find the fixtures of a pairing at once. */
const planWords = new WeakMap<Fixture[], Map<string, Planned[]>>();
function fixturesOf(plan: Fixture[], side: Team): Planned[] {
  let words = planWords.get(plan);
  if (!words) {
    words = new Map();
    for (const entry of planned(plan)) if (entry.teams.length) for (const word of new Set(corners(entry.teams[0]).concat(entry.words[0].map((name) => `${entry.fixture.sport}:${name}`)))) {
      const same = words.get(word);
      if (same) same.push(entry); else words.set(word, [entry]);
    }
    planWords.set(plan, words);
  }
  const list = new Set<Planned>();
  for (const word of corners(side).concat(spoken(side).map((name) => `${side.sport}:${name}`))) for (const entry of words.get(word) || []) list.add(entry);
  return [...list];
}
/** The competition in which the plan holds this pairing, at home or away. */
export function pairingLeague(teams: Team[], plan: Fixture[]): string {
  if (teams.length !== 2) return "";
  for (const pair of [teams, [teams[1], teams[0]]]) {
    const entry = fixturesOf(plan, pair[0]).find((other) => other.fixture.competition && (sameTeams(pair, other.teams, Infinity) || akin(pair, other)));
    if (entry) return entry.fixture.competition!;
  }
  return "";
}
const calendars = new WeakMap<Fixture[], Map<string, number[]>>();
/** Europe plays on few evenings. On any other day its matches are repeats. */
function idle(row: Epg, cup: string, plan: Fixture[]): boolean {
  if (!cup) return false;
  let days = calendars.get(plan);
  if (!days) {
    days = new Map();
    for (const { competition, start } of plan) if (competition) days.set(competition, (days.get(competition) || []).concat(start));
    calendars.set(plan, days);
  }
  const starts = days.get(cup) || [], date = new Date(row.start * 1000), winter = (date.getMonth() === 11 && date.getDate() > 20) || (date.getMonth() === 0 && date.getDate() < 15);
  return Math.min(...starts) < row.start && (winter || Math.max(...starts) > row.start) && !starts.some((start) => Math.abs(start - row.start) < 12 * 3600);
}
/** At this hour, in world time, only other continents play. */
const night = (row: Epg) => new Date(row.start * 1000).getUTCHours() < 7;
const FAR = /\b(mls|nwsl|usl|liga mx|brasil\w*|brazil|libertadores|sudamericana|argentin\w*|america|concacaf|gold cup|a-?league|j-?league|j1|k-?league|asia\w*|afc|world cup|weltmeisterschaft|wm|friendly|testspiel)\b/;
const loops = new WeakMap<Epg[], Set<Epg>>();
/** A channel with match after match around the clock repeats old ones. */
function looped(rows: Epg[], channel: string): Set<Epg> {
  let set = loops.get(rows);
  if (!set) {
    const matches = matchRows(rows, channel).filter((row) => row.end - row.start >= SUMMARY_SECONDS && ((read) => read.open || read.found?.teams.length)(remembered(row, channel)));
    set = new Set(matches.filter((row) => matches.filter((other) => Math.abs(other.start - row.start) < 12 * 3600).length >= LOOP_MATCHES));
    // It goes on without a break to the end of the known guide.
    const order = matches.slice().sort((a, b) => a.start - b.start);
    for (let i = 1; i < order.length; i++) if (set.has(order[i - 1]) && order[i].start - order[i - 1].end < 1800) set.add(order[i]);
    loops.set(rows, set);
  }
  return set;
}

/** Plans learn of a moved match late. Channels of two countries that show it at the same hour know better. */
function moved(all: Group["all"], now: number): number {
  const live = all.filter((other) => !other.said && !other.loop && !other.idle && other.end > now && other.end - other.start >= 80 * 60);
  for (const first of live) {
    const same = live.filter((other) => Math.abs(other.start - first.start) <= 45 * 60);
    if (new Set(same.map((other) => other.channel.epgId || other.channel.id)).size >= 3 && new Set(same.map((other) => channelName(other.channel.name)[0])).size >= 2) return Math.ceil(Math.max(...same.map((other) => other.start)) / 300) * 300;
  }
  return 0;
}

const time = (event: SportEvent) => event.kickoff || event.start;
export const sportEvents = (guide: GuideEntry[], now: number, plan: Fixture[] = []) => whole(sportEventSteps(guide, now, plan));
export function* sportEventSteps(guide: GuideEntry[], now: number, plan: Fixture[]): Generator<void, SportEvent[]> {
  const rows: Airing[] = [], open: { channel: Item; row: Epg; pair: Pair; loop: boolean }[] = [], sides = new Map<string, Sport | null>();
  const coming = planned(plan).filter(({ fixture, words, end }) => words.length && !fixture.day && end > now - 86400 && fixture.start < now + 7 * 86400);
  const bare = (side: Team) => side.id.slice(side.id.lastIndexOf(":") + 1);
  // "Newcastle" alone is enough later on, unless two sports use the word.
  const learn = (word: string, sport: Sport) => sides.set(word, sides.has(word) && sides.get(word) !== sport ? null : sport);
  for (const { channel, rows: programme } of guide) {
    yield;
    const loop = looped(programme, channel.name);
    const certain = matchRows(programme, channel.name), hits = plan.length ? plannedRows(programme, plan, coming, now) : [];
    for (const row of hits.length ? certain.concat(hits.filter((row) => !certain.includes(row))) : certain) {
      const result = remembered(row, channel.name);
      // Nobody plays that fast: a summary under the name of the match.
      if (row.end - row.start < SUMMARY_SECONDS && (result.found?.teams.length || result.open)) continue;
      if (result.found) {
        rows.push({ channel, row, found: result.found, loop: loop.has(row) });
        for (const side of result.found.teams) {
          const name = bare(side), first = name.split(" ")[0];
          learn(name, side.sport);
          if (first !== name && first.length > 4) learn(first, side.sport);
        }
        continue;
      }
      const hit = plan.length && row.end > now ? planHit(row, plan, coming) : null;
      if (hit) rows.push({ channel, row, found: fromPlan(hit), loop: false });
      else if (result.open) open.push({ channel, row, pair: result.open, loop: loop.has(row) });
    }
  }
  // "Lyon - Marseille" without a sport: another channel named it for both sides.
  for (const { channel, row, pair, loop } of open) {
    yield;
    const sport = sides.get(bare(team(pair.home, "football", "")));
    if (!sport || sides.get(bare(team(pair.away, "football", ""))) !== sport) continue;
    const found = match(pair, sport, row.title, "", false);
    if (found) rows.push({ channel, row, found, loop });
  }
  rows.sort((a, b) => a.row.start - b.row.start);
  let groups: Group[] = [];
  const byKey = new Map<string, Group[]>(), byWord = new Map<string, Group[]>();
  for (const { channel, row, found, loop } of rows) {
    yield;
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
    if (!group) { group = { found, key: list.length ? `${key}@${list.length}` : key, last: row.start, all: [], aired: Infinity, cup: false };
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
    // Shown before, on any channel: what starts after that is a repeat. Guides fill the night with one endless entry.
    if (found.teams.length && row.end - row.start < 4 * 3600) group.aired = Math.min(group.aired, row.end);
    if (!(row.end > now) || group.all.some((other) => other.channel.id === channel.id && other.start === row.start)) continue;
    const sure = dated.has(row), words = remembered(row, channel.name);
    if (words.cup) group.cup = true;
    group.all.push({ channel, start: row.start, end: row.end, title: row.title, description: row.description, repeat: found.repeat, said: found.repeat, sure, loop: loop || (!sure && !words.far && found.sport === "football" && night(row)),
      idle: !sure && found.teams.length === 2 && found.sport === "football" && !found.teams[0].variant && idle(row, words.europe, plan) });
  }
  // What is over only served to recognise repeats.
  groups = groups.filter((group) => !(group.gone = !group.all.length));
  const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => Math.abs(a.start - b.start) <= 3600 && a.end > b.start;
  // Matches still to come. At the planned time they are live, at any other they are not.
  for (const entry of planned(plan).filter((other) => other.end > now && other.fixture.start < now + AHEAD_SECONDS)) {
    yield;
    const { fixture, teams, words } = entry;
    const away = (group: Group) => Math.min(...group.all.map((other) => Math.abs(other.start - fixture.start)));
    const near = teams.length ? [...new Set(corners(teams[0]).concat(words[0].map((word) => `${fixture.sport}:${word}`)).reduce((list: Group[], word) => list.concat(byWord.get(word) || []), []))]
      : byKey.get(cardKey(fixture.title || "")) || [];
    const exact = (other: Group) => !teams.length || sameTeams(other.found.teams, teams, away(other));
    const fits = near.filter((other) => !other.gone && !other.plan && away(other) < (fixture.day ? ROUND_SECONDS : REPLAY_SECONDS) && (exact(other) || akin(other.found.teams, entry)))
      .sort((a, b) => Number(exact(b)) - Number(exact(a)) || away(a) - away(b));
    const group = fits[0];
    if (!group) { groups.push({ found: fromPlan(entry), key: `plan:${fixture.sport}:${fixture.start}:${fixture.home || fixture.title}`, last: fixture.start, all: [], plan: entry, aired: Infinity, cup: false }); continue; }
    group.plan = entry;
    // "AC Florenz" and "ACF Fiorentina": one fixture at one time is one match.
    for (const other of fits.slice(1)) if (other.all.some((a) => group.all.some((b) => overlaps(a, b)))) {
      group.all = group.all.concat(other.all.filter((a) => !group.all.some((b) => b.channel.id === a.channel.id && b.start === a.start))).sort((a, b) => a.start - b.start);
      group.aired = Math.min(group.aired, other.aired);
      other.gone = true;
    }
    const live = (start: number, kickoff: number) => start > kickoff - 3 * 3600 && start < kickoff + 3600;
    if (teams.length && !fixture.day) {
      if (!group.all.some((other) => live(other.start, fixture.start))) group.moved = moved(group.all.filter((other) => other.start < group.aired), now);
      for (const other of group.all) other.repeat = other.said || !live(other.start, group.moved || fixture.start);
    }
    else if (!teams.length && !fixture.day) for (const other of group.all) if (other.start > entry.end) other.repeat = true;
    if (fixture.competition) group.found = { ...group.found, competition: fixture.competition };
    // The plan writes both names in full, the guides in many languages.
    if (teams.length) group.found = { ...group.found, title: `${teams[0].name} – ${teams[1].name}`, teams };
  }
  groups = groups.filter((group) => !group.gone);
  for (const group of groups) {
    yield;
    const { teams } = group.found;
    if (teams.length !== 2 || (group.plan && !group.plan.fixture.day)) continue;
    // A pairing the plan holds on another day only.
    const fixtures = group.plan ? [] : fixturesOf(plan, teams[0]).filter((entry) => (!group.cup || KNOCKOUT.test(plain(entry.fixture.competition || ""))) &&
      (sameTeams(teams, entry.teams, Infinity) || akin(teams, entry)));
    const elsewhere = (start: number) => fixtures.length > 0 && !fixtures.some(({ fixture }) => fixture.day ? Math.abs(start - fixture.start) < ROUND_SECONDS : start > fixture.start - 3 * 3600 && start < fixture.start + 3600);
    const sure = group.all.filter((other) => other.sure);
    if (fixtures.length && !sure.length && group.all.every((other) => elsewhere(other.start)) && (group.moved = moved(group.all.filter((other) => other.start < group.aired), now))) {
      for (const other of group.all) other.repeat = other.said || Math.abs(other.start - group.moved) > 3 * 3600;
      continue;
    }
    for (const other of group.all) if (!sure.some((one) => one === other || overlaps(one, other)))
      other.repeat = other.said || sure.length > 0 || other.idle || other.start >= group.aired || (other.loop && !group.plan) || elsewhere(other.start);
  }
  const event = ({ found, key, all, plan: entry, moved: other }: Group): SportEvent => {
    // The guide holds only repeats of a match that is still to come.
    if (entry && (!all.length || (!entry.fixture.day && all.every((other) => other.repeat && !(other.said && other.start < entry.end && other.end > entry.fixture.start)))))
      return { ...found, repeat: false, id: key, start: entry.fixture.start, end: entry.end, broadcasts: [], later: all, league: entry.fixture.competition, planned: entry.fixture.day ? "day" as const : "time" as const };
    const first = all.find((other) => !other.repeat) || all[0];
    // Everything that overlaps the first airing belongs to it. The rest is listed as further times.
    const broadcasts = all.filter((other) => other.start < first.end && other.repeat === first.repeat && Math.min(other.end, first.end) - Math.max(other.start, first.start) >= Math.min(other.end - other.start, first.end - first.start) / 2);
    // Broadcasts start before the match. The plan knows the kick-off, otherwise the last one to join is closest to it.
    const kickoff = other && !first.repeat ? other : entry && entry.teams.length && !entry.fixture.day ? entry.fixture.start
      : found.sport === "football" && found.teams.length ? Math.ceil(Math.max(...broadcasts.filter((other) => other.start <= first.start + 3600).map((other) => other.start)) / 300) * 300 : first.start;
    const unique = broadcasts.filter((other, index) => broadcasts.findIndex((entry) => entry.channel.id === other.channel.id) === index);
    // Some guides let a broadcast run until the morning. The match is over long before.
    const last = found.teams.length && !first.repeat ? kickoff + LENGTH[found.sport] : Infinity;
    return { ...found, repeat: first.repeat, id: key, start: first.start, kickoff, end: Math.min(last, Math.max(...unique.map((other) => other.end))), broadcasts: unique, later: all.filter((other) => !broadcasts.includes(other)), league: entry?.fixture.competition };
  };
  const events: SportEvent[] = [];
  for (const group of groups) { events.push(event(group)); yield; }
  return events.sort((a, b) => time(a) - time(b) || a.title.localeCompare(b.title));
}

const TOP: [RegExp, number][] = [
  [/^(champions league|world cup|weltmeisterschaft|euro|nations league|club world cup)$/, 60],
  [/^(bundesliga|premier league|la liga|serie a|ligue 1|super lig|dfb-pokal)$/, 50],
  [/^(europa league|euro qualifiers|world cup qualifiers|fa cup|copa del rey|coppa italia|turkiye kupasi|super kupa|supercopa de espana|supercoppa italiana|copa america|africa cup of nations|nba|uefa super cup)$/, 40],
  [/^(conference league|2\. bundesliga|efl cup|saudi pro league|primeira liga|eredivisie|championship|coupe de france)$/, 25],
];
const BIG = /:(bayern munchen|borussia dortmund|real madrid|barcelona|atletico madrid|manchester (city|united)|liverpool|arsenal|chelsea|tottenham hotspur|juventus|inter|milan|napoli|roma|paris saint germain|marseille|galatasaray|fenerbahce|besiktas|trabzonspor|al nassr|al hilal|benfica|porto|sporting|ajax|celtic|germany|turkiye|spain|england|france|italy|portugal|netherlands|brazil|argentina)$/;
const weights = new WeakMap<SportEvent, number>();
/** How many viewers look for it: the competition, the clubs and how many channels carry it. */
export function importance(event: SportEvent): number {
  let weight = weights.get(event);
  if (weight === undefined) weights.set(event, weight = weigh(event));
  return weight;
}
function weigh(event: SportEvent): number {
  const league = plain(event.league || event.competition), top = TOP.find(([name]) => name.test(league));
  return (top ? top[1] : 0) + event.teams.filter((side) => BIG.test(side.id)).length * 20 + Math.min(event.broadcasts.length, 20) - (event.teams.some((side) => side.variant) ? 40 : 0);
}
/** The most important ones, still in the order they are played. */
export function foremost(list: SportEvent[], count: number): SportEvent[] {
  if (list.length <= count) return list;
  const chosen = new Set(list.slice().sort((a, b) => importance(b) - importance(a)).slice(0, count));
  return list.filter((event) => chosen.has(event));
}

export const SOON_SECONDS = 3 * 3600;
/** Days in a row with a heading of their own. What comes after them shares one. */
export const LATER_DAYS = 22;
export interface SportDay { start: number; offset: number; events: SportEvent[] }
/** What is played now, what starts soon, then one section for each calendar day. Today holds all of its matches. */
export function sportSections(all: SportEvent[], now: number) {
  const dated = all.filter((event) => event.planned !== "day" && !event.repeat && event.end > now), at = (event: SportEvent) => event.kickoff || event.start;
  const running = (event: SportEvent) => at(event) <= now;
  const days: SportDay[] = [], today = new Date(now * 1000);
  today.setHours(0, 0, 0, 0);
  for (const event of dated.slice().sort((a, b) => at(a) - at(b) || importance(b) - importance(a))) {
    const date = new Date(Math.max(at(event), now) * 1000);
    date.setHours(0, 0, 0, 0);
    // What starts soon after midnight is not repeated under tomorrow.
    if (date.getTime() > today.getTime() && at(event) <= now + SOON_SECONDS) continue;
    const last = days[days.length - 1], offset = Math.round((date.getTime() - today.getTime()) / 86400_000);
    // Rounded, because a day has 23 or 25 hours when the clocks change.
    if (last && (last.start === date.getTime() / 1000 || last.offset >= LATER_DAYS)) last.events.push(event);
    else days.push({ start: date.getTime() / 1000, offset, events: [event] });
  }
  return {
    now: dated.filter(running).sort((a, b) => Number(!!b.broadcasts.length) - Number(!!a.broadcasts.length) || importance(b) - importance(a)),
    soon: dated.filter((event) => !running(event) && at(event) <= now + SOON_SECONDS).sort((a, b) => at(a) - at(b) || importance(b) - importance(a)),
    days,
    open: all.filter((event) => event.planned === "day"),
    repeats: all.filter((event) => event.repeat && event.broadcasts.length),
  };
}
const COUNTRIES: Record<string, string> = { GB: "UK", EN: "UK", ENG: "UK", GER: "DE", TUR: "TR", ARA: "AR", BEIN: "AR" };
/** "UK: SKY SPORTS PREMIER LEAGUE FHD" → country and bare name. */
function channelName(name: string): [string, string] {
  let parts = channelNames.get(name);
  if (!parts) {
    if (channelNames.size > 20_000) channelNames.clear();
    channelNames.set(name, parts = splitName(name));
  }
  return parts;
}
const channelNames = new Map<string, [string, string]>();
function splitName(name: string): [string, string] {
  const country = /^\W*([A-Z]{2,4})\s*[:|]/.exec(name);
  const bare = plain(name.slice(country ? country[0].length : 0).replace(/\|[^|]*\||[([][^)\]]*[)\]]/g, " "))
    .replace(/[^a-z0-9+. ]/g, " ").replace(/\b(fhd|uhd|qhd|hd|sd|4k|hevc|h26[45]|raw|[56]0 ?fps|1080p?)\b/g, " ").replace(/\s+/g, " ").trim();
  return [country ? COUNTRIES[country[1]] || country[1] : "", bare];
}
export function* channelIndex(channels: Item[]): Generator<void, Map<string, Item[]>> {
  const index = new Map<string, Item[]>();
  for (const channel of channels) {
    const key = channelName(channel.name).join(":"), same = index.get(key);
    if (same) same.push(channel); else index.set(key, [channel]);
    yield;
  }
  return index;
}
const EMPTY = /\b(sendepause|coming soon|no event|kein (programm|event)|to be announced|tba|off air)\b/;
const HOMES: Record<string, string[]> = { de: ["DE", "AT", "CH"], en: ["UK", "US", "IRL"], tr: ["TR"], fr: ["FR", "BE"], it: ["IT"] };
/** Channels in the language of the app come first, those opened for one match only after the others. */
export function homeFirst<T>(list: T[], name: (entry: T) => string, language: string): T[] {
  const home = HOMES[language] || [], rank = (entry: T) => (home.indexOf(channelName(name(entry))[0]) >= 0 ? 0 : 2) + (/\d\d:\d\d\W*$/.test(name(entry)) ? 1 : 0);
  return list.map((entry, index) => ({ entry, index, rank: rank(entry) })).sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ entry }) => entry);
}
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
