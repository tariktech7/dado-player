import { nationName, pairingLeague, plain, type Fixture, type SportEvent } from "./sport";
import nations from "../../../shared/nations.json" with { type: "json" };

/** The competitions of the filter, most watched first. `match` reads the plan as well as guides of many languages. */
export interface League { id: string; name: string; nation?: string; match: RegExp }
export const LEAGUES: League[] = [
  { id: "pl", name: "Premier League", nation: "ENG", match: /\bpremier league\b|^pl$|\bliga angielska\b/ },
  { id: "laliga", name: "La Liga", nation: "ESP", match: /\bla ?liga\b|\bprimera division\b|\bliga hiszpanska\b/ },
  { id: "bundesliga", name: "Bundesliga", nation: "GER", match: /\bbundesliga\b|\bliga niemiecka\b/ },
  { id: "superlig", name: "Süper Lig", nation: "TUR", match: /\bsuper ?lig\b|\bliga turecka\b/ },
  { id: "seriea", name: "Serie A", nation: "ITA", match: /\bserie a\b|\bliga wloska\b/ },
  { id: "ligue1", name: "Ligue 1", nation: "FRA", match: /\bligue 1\b|\bliga francuska\b/ },
  { id: "ucl", name: "Champions League", match: /\bchampions league\b|\bligue des champions\b|\bsampiyonlar ligi\b|\bliga mistrzow\b|\buefa super ?cup\b/ },
  { id: "uel", name: "Europa League", match: /\beuropa league\b|\bavrupa ligi\b|\bliga europy\b/ },
  { id: "uecl", name: "Conference League", match: /\bconference league\b|\bkonferans ligi\b|\bliga konferencji\b/ },
  { id: "national", name: "", match: /\bnations league\b|\beuro qualifiers\b|\bworld cup\b|\bcopa america\b|\bafrica cup\b|\basian cup\b|^euro\b|\bweltmeisterschaft\b|\beuropameisterschaft\b|\bem-qualifikation\b|\bwm-qualifikation\b/ },
  { id: "dfb", name: "DFB-Pokal", nation: "GER", match: /\bdfb[ -]?pokal\b/ },
  { id: "kupa", name: "Türkiye Kupası · Süper Kupa", nation: "TUR", match: /\bturkiye kupasi\b|\bsuper kupa\b/ },
  { id: "englandcups", name: "FA Cup · EFL Cup", nation: "ENG", match: /\bfa cup\b|\befl cup\b|\bcarabao cup\b|\bcommunity shield\b/ },
  { id: "copa", name: "Copa del Rey · Supercopa", nation: "ESP", match: /\bcopa del rey\b|\bsupercopa\b/ },
  { id: "coppa", name: "Coppa Italia · Supercoppa", nation: "ITA", match: /\bcoppa italia\b|\bsupercoppa\b/ },
  { id: "coupe", name: "Coupe de France", nation: "FRA", match: /\bcoupe de france\b|\btrophee des champions\b/ },
  { id: "bl2", name: "2. Bundesliga", nation: "GER", match: /\b2\.? ?bundesliga\b|\bbundesliga 2\b/ },
  { id: "bl3", name: "3. Liga", nation: "GER", match: /\b3\.? ?liga\b/ },
  { id: "championship", name: "Championship", nation: "ENG", match: /\bchampionship\b/ },
  { id: "laliga2", name: "La Liga 2", nation: "ESP", match: /\bla ?liga (2|hypermotion|smartbank)\b|\bsegunda division\b/ },
  { id: "serieb", name: "Serie B", nation: "ITA", match: /\bserie b(kt)?\b/ },
  { id: "primeira", name: "Primeira Liga", nation: "POR", match: /\bprimeira liga\b|\bliga portugal\b|\bta[cç]a d[ea] (portugal|liga)\b|\bliga portugalska\b/ },
  { id: "eredivisie", name: "Eredivisie", nation: "NED", match: /\beredivisie\b/ },
  { id: "saudi", name: "Saudi Pro League", nation: "KSA", match: /\bsaudi\b|\bking'?s cup\b/ },
  { id: "mls", name: "MLS", nation: "USA", match: /\bmls\b|\bmajor league soccer\b/ },
  { id: "scotland", name: "Premiership", nation: "SCO", match: /\bscottish\b/ },
  { id: "belgium", name: "Pro League", nation: "BEL", match: /\bbelgian\b|\bjupiler\b/ },
  { id: "austria", name: "Bundesliga", nation: "AUT", match: /\bbundesliga osterreich\b|\b(osterreichische|austrian|admiral) bundesliga\b/ },
  { id: "switzerland", name: "Super League", nation: "SUI", match: /\bswiss super league\b|\bbrack super league\b/ },
  { id: "greece", name: "Super League", nation: "GRE", match: /\bsuper league greece\b|\bgreek super league\b/ },
];
export const OTHER = "other";
export const ALL_LEAGUES = LEAGUES.map((league) => league.id).concat(OTHER);
export const leagueNation = (league: League, language: string) => league.nation ? nationName((nations as Record<string, string[]>)[league.nation][0], language) : "";

// Names that contain the name of a bigger competition are asked first.
const ORDER = ["bl2", "bl3", "laliga2", "austria", "saudi", "scotland", "belgium", "switzerland", "greece", "uel", "uecl", "national"];
const SORTED = LEAGUES.slice().sort((a, b) => (ORDER.indexOf(b.id) >= 0 ? 1 : 0) - (ORDER.indexOf(a.id) >= 0 ? 1 : 0));
/** Another "Premier League" or "Champions League" than the one meant. */
const FOREIGN = /\b(afc|caf|ofc|concacaf|women'?s?|frauen|feminin\w*|femenin\w*|u\d\d|youth|egypt\w*|russia\w*|ukrain\w*|israel\w*|south africa\w*|indian?|kazakh\w*|brasil\w*|brazil\w*|ecuador\w*|basket\w*)\b/;
function named(competition: string): string {
  const name = plain(competition).replace(/ı/g, "i").replace(/ł/g, "l");
  if (!name || (FOREIGN.test(name) && !/\bcup\b.*\bof nations\b|\basian cup\b/.test(name))) return name ? OTHER : "";
  return SORTED.find((league) => league.match.test(name))?.id || "";
}
/** Where the guide says nothing, the season plan knows in which league the two sides meet. */
export function leagueOf(event: SportEvent, plan: Fixture[]): string {
  const old = leagues.get(event);
  if (old?.plan === plan) return old.league;
  const league = findLeague(event, plan);
  leagues.set(event, { plan, league });
  return league;
}
const leagues = new WeakMap<SportEvent, { plan: Fixture[]; league: string }>();
function findLeague(event: SportEvent, plan: Fixture[]): string {
  if (event.teams.some((side) => side.variant)) return OTHER;
  if (event.teams.length === 2 && event.teams.every((side) => nationName(side.id.slice(side.id.lastIndexOf(":") + 1), ""))) return "national";
  return (event.league && named(event.league)) || named(event.competition) || named(pairingLeague(event.teams, plan)) || OTHER;
}
