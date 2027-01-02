// Rows, title data and search for the "Kino" style. No DOM in here.
import { Catalog, Category, Item, TitleInfo, Watched, itemKey } from "./types";
import { fmt, t } from "./i18n";

export type RowKind = "poster" | "wide" | "top" | "chips" | "cast";
export interface CinemaRow {
  id: string;
  title: string;
  kind: RowKind;
  items: Item[];
  /** Opens the whole category behind the last card. */
  more?: string;
  /** Names below the cards, where no title stage shows them. */
  captions?: boolean;
  play?: boolean;
}

const ROW_LIMIT = 40;
const adult = /\b(xxx|x-rated|adults?|erotik|erotic|porno?|18\s?\+)|\+\s?18\b/i;
const adultCategories = (categories: Category[]) =>
  new Set(categories.filter((category) => adult.test(category.name)).map((category) => category.id));
type Skip = (item: Item) => boolean;
/** Titles the app must not put on the stage or into a ranking by itself. */
function unwanted(categories: Category[], locked: Skip): Skip {
  const hidden = adultCategories(categories);
  return (item) => hidden.has(item.category) || locked(item);
}

const newest = (left: Item, right: Item) => (right.added || 0) - (left.added || 0);

/** The newest titles without sorting a catalogue of many thousand entries. */
export function recentItems(items: Item[], count: number, skip: Skip): Item[] {
  const best: Item[] = [];
  let floor = 0;
  for (const item of items) {
    if (!item.added || item.added <= floor || skip(item)) continue;
    best.push(item);
    if (best.length >= count * 4) {
      best.sort(newest);
      best.length = count;
      floor = best[count - 1].added || 0;
    }
  }
  const recent = best.sort(newest).slice(0, count);
  // Playlists carry no dates. Their own order is all there is.
  return recent.length ? recent : items.filter((item) => !skip(item)).slice(0, count);
}
/** Best rated among the newest titles, so the ranking moves with the provider. */
export function topRated(items: Item[], skip: Skip): Item[] {
  const rated = recentItems(items, 400, skip).filter((item) => item.logo && item.rating && item.rating > 0 && item.rating <= 10);
  const names = new Set<string>();
  const top = rated.sort((left, right) => (right.rating || 0) - (left.rating || 0) || newest(left, right))
    .filter((item) => {
      const name = titleParts(item.name).title.toLowerCase();
      return !names.has(name) && !!names.add(name);
    });
  return top.length >= 10 ? top.slice(0, 10) : [];
}

/** "DE - Film (2024) 4K" → title "Film", year and quality as separate facts. */
export function titleParts(name: string): { title: string; year: string; quality: string } {
  // "(DE-) Film - 2026" is how some providers write it. "Blade Runner - 2049" is a name.
  const late = /\s[-–]\s((?:19|20)\d\d)$/.exec(name.trim())?.[1];
  const ending = late && Number(late) <= new Date().getFullYear() + 1 ? late : "";
  const year = /[([](19\d\d|20\d\d)[)\]]/.exec(name)?.[1] || ending;
  const quality = /\b(4K|UHD|HDR10\+?|HDR|DV|3D)\b/i.exec(name)?.[1].toUpperCase() || "";
  const title = (ending ? name.trim().slice(0, -7) : name)
    .replace(/^\s*[|[(]?\s*[A-Z]{2,3}\s*(?:[-:]?\s*[|\])]\s*[-:]?|\s[-–]\s)\s*/, "")
    .replace(/\s*[([](?:19|20)\d\d[)\]]\s*/g, " ")
    .replace(/\s*[([]?\b(?:4K|UHD|HDR10\+?|HDR|DV|FHD|HEVC|H\.?265|1080p|2160p)\b[)\]]?\s*/gi, " ")
    .replace(/\s+/g, " ").trim();
  return { title: title || name, year, quality: quality === "UHD" ? "4K" : quality };
}

export interface Chart { year: number; names: string[] }
export interface Charts { top: Chart[]; popular: Chart[] }
const nameKey = (name: string) => searchText(name).replace(/&/g, " and ").replace(/['’`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Taking 15,000 names apart costs a TV a third of a second. Once per catalogue is enough. */
const chartKeys = new WeakMap<Item[], Array<{ key: string; year: string }>>();
function keysOf(items: Item[]) {
  let keys = chartKeys.get(items);
  if (!keys) chartKeys.set(items, (keys = items.map((item) => {
    const { title, year } = titleParts(item.name);
    return { key: nameKey(title), year };
  })));
  return keys;
}
/** The first ten titles of an IMDb list that this provider has, in the order of the list. */
export function charted(items: Item[], chart: Chart[], skip: Skip, language: string): Item[] {
  const places = new Map<string, number[]>();
  chart.forEach(({ names }, place) => new Set(names.map(nameKey)).forEach((key) => {
    if (key) places.set(key, [...places.get(key) || [], place]);
  }));
  const own = new RegExp(`^\\W*${language}\\b`, "i");
  const found: Array<Item | undefined> = [];
  const keys = keysOf(items);
  for (let index = 0; index < items.length; index++) {
    const item = items[index], parts = keys[index], fits = places.get(parts.key);
    if (!fits || !item.logo || skip(item)) continue;
    const year = Number(parts.year || item.year);
    // A series may carry the year of a later season.
    const place = fits.find((at) => !year || !chart[at].year || Math.abs(year - chart[at].year) < 2 || (item.kind === "series" && year > chart[at].year));
    // Of several copies the one in the language of the app wins.
    if (place !== undefined && (!found[place] || (own.test(item.name) && !own.test(found[place]!.name)))) found[place] = item;
  }
  const best = found.filter((item): item is Item => !!item).slice(0, 10);
  return best.length >= 5 ? best : [];
}

export function facts(item: Item, info?: TitleInfo | null): string[] {
  const parts = titleParts(item.name);
  const rating = info?.rating || item.rating;
  return [
    info?.year || item.year || parts.year,
    info?.genre || item.genre || "",
    info?.minutes ? fmt(t("{count} Min.", "{count} min"), { count: info.minutes }) : "",
    parts.quality,
    rating && rating > 0 && rating <= 10 ? `★ ${(Math.round(rating * 10) / 10).toFixed(1)}` : "",
  ].filter(Boolean);
}

/** TMDB serves the same picture in fixed widths. TVs should not decode 4K posters. */
export function sizedArt(url: string, width: 342 | 780 | 1280): string {
  return url.replace(/(\/\/image\.tmdb\.org\/t\/p\/)[^/]+\//i, `$1w${width}/`);
}

export function cinemaRows(options: {
  page: "home" | "vod" | "series";
  catalog: Catalog;
  history: Watched[];
  favorites: Item[];
  liveFavorites: Item[];
  locked?: Skip;
  charts?: Partial<Record<"vod" | "series", Charts>>;
  language?: string;
}): CinemaRow[] {
  const { page, catalog, history, favorites, liveFavorites, locked = () => false, charts = {}, language = "de" } = options;
  const rows: CinemaRow[] = [];
  const add = (row: CinemaRow) => { if (row.items.length) rows.push(row); };
  const wants = (kind: "vod" | "series") => page === "home" || page === kind;
  const watching = history.filter(({ item }) =>
    (item.kind === "vod" && wants("vod")) || (item.kind === "episode" && wants("series"))).map(({ item }) => item);
  add({ id: "continue", title: t("Weiterschauen", "Continue watching"), kind: "poster", items: watching.slice(0, ROW_LIMIT), play: true });
  if (page === "home") {
    add({ id: "channels", title: t("Deine Sender", "Your channels"), kind: "wide", items: liveFavorites.slice(0, ROW_LIMIT) });
    const seen = new Set(liveFavorites.map(itemKey));
    add({ id: "recent-channels", title: t("Zuletzt gesehene Sender", "Recently watched channels"), kind: "wide",
      items: history.map(({ item }) => item).filter((item) => item.kind === "live" && !seen.has(itemKey(item))).slice(0, 20) });
    if (!rows.some((row) => row.kind === "wide"))
      add({ id: "live", title: t("Live-TV entdecken", "Discover Live TV"), kind: "wide", items: catalog.live.slice(0, 20) });
  }
  const mine = favorites.filter((item) => (item.kind === "vod" && wants("vod")) || (item.kind === "series" && wants("series")));
  const kinds = (["vod", "series"] as const).filter(wants);
  const skip = { vod: unwanted(catalog.categories.vod, locked), series: unwanted(catalog.categories.series, locked) };
  for (const kind of kinds) {
    const film = kind === "vod";
    const listed = (chart?: Chart[]) => chart ? charted(catalog[kind], chart, skip[kind], language) : [];
    const best = listed(charts[kind]?.top);
    add({ id: `popular-${kind}`, kind: "top", items: listed(charts[kind]?.popular),
      title: film ? t("Gerade beliebte Filme", "Popular movies right now") : t("Gerade beliebte Serien", "Popular series right now") });
    // Without the list from IMDb the ratings of the provider have to do.
    add({ id: `top-${kind}`, kind: "top", items: best.length ? best : topRated(catalog[kind], skip[kind]),
      title: best.length ? film ? t("Top 10 Filme auf IMDb", "Top 10 movies on IMDb") : t("Top 10 Serien auf IMDb", "Top 10 series on IMDb")
        : film ? t("Top 10 Filme nach Bewertung", "Top 10 movies by rating") : t("Top 10 Serien nach Bewertung", "Top 10 series by rating") });
    add({ id: `new-${kind}`, kind: "poster", items: recentItems(catalog[kind], ROW_LIMIT, skip[kind]), more: page === kind ? "recent" : undefined,
      title: film ? t("Neue Filme", "New movies") : t("Neue Serien", "New series") });
  }
  add({ id: "mine", title: t("Meine Liste", "My list"), kind: "poster", items: mine.slice(0, ROW_LIMIT) });
  // One pass over the catalogue for all categories together.
  for (const kind of kinds) {
    const hidden = adultCategories(catalog.categories[kind]);
    const groups = new Map<string, Item[]>();
    const complete = new Set<string>();
    for (const item of catalog[kind]) {
      let group = groups.get(item.category);
      if (!group) groups.set(item.category, (group = []));
      if (group.length < ROW_LIMIT) group.push(item);
      else complete.add(item.category);
    }
    const categories = catalog.categories[kind].filter((category) => groups.has(category.id) && (page !== "home" || !hidden.has(category.id)));
    for (const category of page === "home" ? categories.slice(0, 6) : categories)
      add({ id: `${kind}:${category.id}`, title: category.name, kind: "poster", items: groups.get(category.id)!,
        more: page === kind && complete.has(category.id) ? category.id : undefined });
  }
  return rows;
}

/** A new title of the day for the stage: same pick all day long, never adult or without a picture. */
export function featuredItem(page: "home" | "vod" | "series", catalog: Catalog, locked: Skip = () => false, day = Math.floor(Date.now() / 86_400_000)): Item | null {
  const pools = (["vod", "series"] as const).filter((kind) => page === "home" || page === kind)
    .map((kind) => recentItems(catalog[kind], 30, unwanted(catalog.categories[kind], locked)).filter((item) => item.logo))
    .filter((pool) => pool.length);
  const pool = pools[day % (pools.length || 1)];
  if (!pool) return null;
  const good = pool.filter((item) => (item.rating || 0) >= 6);
  const choice = good.length ? good : pool;
  return choice[day % choice.length];
}

/** Lower case without accents, so the small key grid finds "Köln" and "Şehir". */
export function searchText(value: string): string {
  const lower = value.toLowerCase();
  if (/^[\x20-\x7e]*$/.test(lower)) return lower;
  return lower.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/ß/g, "ss").replace(/ø/g, "o").replace(/æ/g, "ae");
}
const indexes = new WeakMap<Item[], string[]>();
export function searchCatalog(list: Item[], query: string, limit = 40): Item[] {
  const wanted = searchText(query).trim();
  if (!wanted) return [];
  let index = indexes.get(list);
  if (!index) indexes.set(list, (index = list.map((item) => searchText(item.name))));
  // Hits at the start of a word come first, the provider's order decides the rest.
  const first: Item[] = [], later: Item[] = [];
  for (let at = 0; at < index.length; at++) {
    const found = index[at].indexOf(wanted);
    if (found < 0) continue;
    if (found === 0 || /[^a-z0-9]/.test(index[at][found - 1])) {
      first.push(list[at]);
      if (first.length >= limit) break;
    } else if (later.length < limit) later.push(list[at]);
  }
  return [...first, ...later].slice(0, limit);
}
