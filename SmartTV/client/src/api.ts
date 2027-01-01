import {
  Profile,
  Settings,
  Item,
  Category,
  Catalog,
  TitleInfo,
  CastMember,
  Epg,
  emptyCatalog,
  itemKey,
} from "./types";
import { parseXmltv } from "./xmltv";
import { googleTv, tvProviderUrl } from "./google-tv";
import { fmt, t } from "./i18n";
import { sizedArt } from "./cinema-data";

const VIDEO_EXT_RE = /\.(?:mp4|mkv|avi|mov|m4v|webm|wmv|flv|mpg|mpeg)$/i;
const SERIES_EP_RE = /\bS(\d{1,2})\s*E(\d{1,3})\b/i;
const MAX_FALLBACK_CATEGORIES = 40;
const FALLBACK_CONCURRENCY = 2;

// Match native Xtream extension normalization; preserve real MKV/AVI files.
export function streamExtension(value: unknown): string {
  const clean = String(value ?? "").trim().replace(/^\.+/, "").toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(clean) ? clean : "mp4";
}
export function liveExtension(format: Settings["liveFormat"]): string {
  return format === "ts" ? "ts" : "m3u8";
}
export function httpUrl(value: string): string {
  const u = new URL(value);
  if (!["http:", "https:"].includes(u.protocol))
    throw new Error(t("Nur HTTP- oder HTTPS-Adressen sind möglich.", "Only HTTP or HTTPS URLs are supported."));
  return u.href;
}
export function hostUrl(value: string): string {
  return httpUrl(value.includes("://") ? value : `http://${value}`).replace(
    /\/$/,
    "",
  );
}
export function decode(value: unknown): string {
  const s = String(value ?? "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length % 4 !== 0) return s;
  try {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const out = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return /[\x00-\x08\x0e-\x1f]/.test(out) ? s : out;
  } catch {
    return s;
  }
}

export function parseXtreamFromM3uUrl(
  raw: string,
): { host: string; username: string; password: string } | null {
  try {
    const u = new URL(httpUrl(raw));
    if (!/\/get\.php$/i.test(u.pathname)) return null;
    const username = u.searchParams.get("username")?.trim() || "";
    const password = u.searchParams.get("password")?.trim() || "";
    if (!username || !password) return null;
    const subpath = u.pathname.replace(/\/get\.php$/i, "").replace(/\/+$/, "");
    return {
      host: `${u.origin}${subpath}`,
      username,
      password,
    };
  } catch {
    return null;
  }
}

function safeDecodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function extractXtreamIdFromUrl(
  rawUrl: string,
  username?: string,
  password?: string,
): { kindHint?: "live" | "vod" | "series"; id: string } | null {
  try {
    const u = new URL(httpUrl(rawUrl));
    const parts = u.pathname.split("/").filter(Boolean).map(safeDecodeSegment);
    if (parts.length < 3) return null;
    let kindHint: "live" | "vod" | "series" | undefined;
    let userSeg = "";
    let passSeg = "";
    let idSeg = "";
    if (parts.length >= 4 && /^(live|movie|series)$/i.test(parts[parts.length - 4])) {
      const k = parts[parts.length - 4].toLowerCase();
      kindHint = k === "movie" ? "vod" : (k as "live" | "series");
      userSeg = parts[parts.length - 3];
      passSeg = parts[parts.length - 2];
      idSeg = parts[parts.length - 1];
    } else {
      userSeg = parts[parts.length - 3];
      passSeg = parts[parts.length - 2];
      idSeg = parts[parts.length - 1];
    }
    if (username !== undefined && userSeg !== username) return null;
    if (password !== undefined && passSeg !== password) return null;
    const id = idSeg.replace(/\.[a-z0-9]{1,8}$/i, "");
    if (!/^\d{1,15}$/.test(id)) return null;
    return { kindHint, id };
  } catch {
    return null;
  }
}

export function remapXtreamItems(
  items: Item[],
  catalog: Catalog,
  username: string,
  password: string,
): Map<string, Item> {
  const byKind = {
    live: new Map(catalog.live.map((i) => [i.id, i])),
    vod: new Map(catalog.vod.map((i) => [i.id, i])),
  };
  const mapping = new Map<string, Item>();
  for (const old of items) {
    if (!old.url) continue;
    const extracted = extractXtreamIdFromUrl(old.url, username, password);
    if (!extracted) continue;
    // A /series/ address ends in the episode id, which can equal the id of an
    // unrelated series. Without a section the address is always a live channel.
    if (extracted.kindHint === "series") continue;
    const target = byKind[extracted.kindHint || "live"].get(extracted.id);
    if (target) mapping.set(itemKey(old), target);
  }
  return mapping;
}

/** Pairs every playlist entry with the entry that replaces it, so parental locks
 * follow it. Older versions stored each entry of a playlist as a live channel. */
export function playlistLockPairs(
  playlist: { catalog: Catalog; episodes: Map<string, Item[]> },
  xtream?: { catalog: Catalog; username: string; password: string },
): Array<[Item, Item]> {
  const { live, vod } = playlist.catalog;
  const asLive = (item: Item): Item => ({ ...item, kind: "live", id: `m3u-${stableHash(item.url)}` });
  if (!xtream) {
    const pairs = vod.map((item): [Item, Item] => [asLive(item), item]);
    playlist.episodes.forEach((list) => list.forEach((item) => pairs.push([asLive(item), item])));
    return pairs;
  }
  const old = [...live, ...vod, ...vod.map(asLive)];
  const mapped = remapXtreamItems(old, xtream.catalog, xtream.username, xtream.password);
  const pairs: Array<[Item, Item]> = [];
  for (const item of old) {
    const target = mapped.get(itemKey(item));
    if (target) pairs.push([item, target]);
  }
  return pairs;
}

function sanitizeReason(value: string): string {
  return value.replace(/https?:\/\/\S+/gi, "[…]").slice(0, 140).trim();
}

function checkListResponse(rows: unknown): string | null {
  if (Array.isArray(rows)) return null;
  if (rows === false) {
    return t("Anbieter hat mit false geantwortet.", "Provider responded with false.");
  }
  if (rows && typeof rows === "object") {
    const record = rows as Record<string, unknown>;
    if (typeof record.error === "string" && record.error.trim()) {
      return sanitizeReason(record.error);
    }
    if (record.error === true) {
      return t("Anbieter meldete einen Fehler.", "Provider reported an error.");
    }
    if ("user_info" in record) {
      return t(
        "Anbieter lieferte Kontodaten statt einer Liste.",
        "Provider returned account data instead of a list.",
      );
    }
    if (typeof record.message === "string" && record.message.trim()) {
      return sanitizeReason(record.message);
    }
  }
  return t("Ungültige Antwort statt einer Liste.", "Invalid response instead of a list.");
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return String(hash >>> 0);
}

function parseSeriesTitle(name: string): { seriesName: string; season: number; episode: number } | null {
  const match = SERIES_EP_RE.exec(name);
  if (!match) return null;
  const season = Number(match[1]) || 1;
  const episode = Number(match[2]) || 1;
  const rawBase = name.slice(0, match.index).replace(/[\s\-–—.:|_([\]"]+$/, "").trim();
  return {
    seriesName: rawBase || name.trim(),
    season,
    episode,
  };
}

export class Provider {
  private xmltv: Promise<Map<string, Epg[]>> | null = null;
  m3uEpisodes = new Map<string, Item[]>();
  upgradedProfile: Profile | null = null;
  /** Off while a profile is in use: its data moves only during sign-in. */
  allowUpgrade = true;
  constructor(
    public profile: Profile,
    public settings: Settings,
    private fetcher: typeof fetch = fetch,
  ) {}
  async request(url: string, text = false): Promise<any> {
    const fetcher = this.fetcher;
    const controller = new AbortController(),
      timer = setTimeout(
        () => controller.abort(),
        this.settings.timeoutSeconds * 1000,
      );
    try {
      let response: Response;
      if (this.settings.networkMode === "companion") {
        const base = httpUrl(this.settings.companionUrl).replace(/\/$/, "");
        response = await fetcher(base + "/fetch", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.settings.companionToken}`,
          },
          body: JSON.stringify({ url: httpUrl(url) }),
          signal: controller.signal,
        });
      } else {
        response = await fetcher(tvProviderUrl(httpUrl(url), this.settings.timeoutSeconds), {
          signal: controller.signal,
        });
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return text ? await response.text() : await response.json();
    } catch (e) {
      if ((e as Error).name === "AbortError")
        throw new Error(t("Zeitüberschreitung beim Anbieter.", "Provider request timed out."));
      throw new Error(
        googleTv() && this.settings.networkMode === "direct"
          ? t("Anbieter nicht erreichbar oder Antwort ungültig. Server und Zugang prüfen.", "Provider unreachable or invalid response. Check server and credentials.")
          : t("Anbieter nicht erreichbar oder Antwort ungültig. Server, Zugang und CORS prüfen; gegebenenfalls Companion-Modus verwenden.", "Provider unreachable or invalid response. Check server, credentials, and CORS; try companion mode if needed."),
      );
    } finally {
      clearTimeout(timer);
    }
  }
  endpoint(action = "", categoryId?: string): string {
    const p = this.profile,
      u = new URL(hostUrl(p.host) + "/player_api.php");
    u.searchParams.set("username", p.username);
    u.searchParams.set("password", p.password);
    if (action) u.searchParams.set("action", action);
    if (categoryId) u.searchParams.set("category_id", categoryId);
    return u.href;
  }
  private streamPrefix(kind: string): string {
    const p = this.profile;
    return `${hostUrl(p.host)}/${kind}/${encodeURIComponent(p.username)}/${encodeURIComponent(p.password)}/`;
  }
  stream(kind: string, id: unknown, extension: string, prefix = this.streamPrefix(kind)): string {
    return `${prefix}${encodeURIComponent(String(id))}.${streamExtension(extension)}`;
  }
  private mapXtreamRows(kind: "live" | "vod" | "series", rows: any[]): Item[] {
    const streamKind = kind === "live" ? "live" : "movie";
    const prefix = kind === "series" ? "" : this.streamPrefix(streamKind);
    return rows.filter((row) => {
      if (!row || typeof row !== "object") return false;
      const id = kind === "series" ? row.series_id : row.stream_id;
      const type = String(row.stream_type || "").toLowerCase();
      return id != null && String(id) !== "0" &&
        !(kind === "vod" && ["series", "live"].includes(type)) &&
        !(kind === "series" && ["movie", "vod", "live"].includes(type));
    }).map((row) => ({
      id: String(kind === "series" ? row.series_id : row.stream_id),
      kind,
      name: String(row.name || t("Ohne Titel", "Untitled")),
      number: kind === "live" ? Number(row.num) || undefined : undefined,
      added: Number(row.added ?? row.last_modified) || undefined,
      rating: kind === "live" ? undefined : Number(row.rating) || undefined,
      category: String(row.category_id ?? ""),
      logo: safeImage(row.stream_icon || row.cover),
      url:
        kind === "series"
          ? ""
          : this.stream(
              streamKind,
              row.stream_id,
              kind === "live"
                ? liveExtension(this.settings.liveFormat)
                : row.container_extension || "mp4",
              prefix,
            ),
      epgId: String(row.epg_channel_id || ""),
      description: String(row.plot || ""),
    }));
  }
  private async fetchByCategories(
    kind: "vod" | "series",
    action: string,
    categories: Category[],
  ): Promise<Item[]> {
    const limited = categories.slice(0, MAX_FALLBACK_CATEGORIES);
    const seen = new Set<string>();
    const collected: Item[] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < limited.length) {
        const index = cursor++;
        const cat = limited[index];
        try {
          const rows = await this.request(this.endpoint(action, cat.id));
          if (!Array.isArray(rows)) continue;
          for (const item of this.mapXtreamRows(kind, rows)) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              collected.push(item);
            }
          }
        } catch {
          // Skip a single failing category during best-effort recovery.
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(FALLBACK_CONCURRENCY, limited.length) }, worker),
    );
    return collected;
  }
  private async loadXtreamCatalog(previous?: Catalog): Promise<Catalog> {
    this.titles.clear();
    const auth = await this.request(this.endpoint());
    if (Number(auth?.user_info?.auth) !== 1)
      throw new Error(t("Anmeldung abgelehnt. Zugangsdaten prüfen.", "Sign-in rejected. Check your credentials."));
    const result = emptyCatalog();
    await Promise.all(
      (["live", "vod", "series"] as const).map(async (kind) => {
        const action =
          kind === "live"
            ? "get_live_streams"
            : kind === "vod"
              ? "get_vod_streams"
              : "get_series";
        let catError: string | null = null;
        let listError: string | null = null;
        await Promise.all([
          (async () => {
            try {
              const rows = await this.request(
                this.endpoint(`get_${kind}_categories`),
              );
              const bad = checkListResponse(rows);
              if (bad) throw new Error(bad);
              result.categories[kind] = (rows as any[]).map((c) => ({
                id: String(c.category_id),
                name: String(c.category_name || t("Ohne Kategorie", "Uncategorized")),
              }));
            } catch (e) {
              if (previous) result.categories[kind] = previous.categories[kind];
              catError = (e as Error)?.message || t("Kategorien konnten nicht geladen werden.", "Categories could not be loaded.");
            }
          })(),
          (async () => {
            try {
              const rows = await this.request(this.endpoint(action));
              const bad = checkListResponse(rows);
              if (bad) throw new Error(bad);
              result[kind] = this.mapXtreamRows(kind, rows as any[]);
            } catch (e) {
              if (previous) result[kind] = previous[kind];
              listError = (e as Error)?.message || t("Inhalte konnten nicht geladen werden.", "Content could not be loaded.");
            }
          })(),
        ]);
        if (
          (kind === "vod" || kind === "series") &&
          !listError &&
          result[kind].length === 0 &&
          result.categories[kind].length > 0
        ) {
          try {
            const retryRows = await this.request(this.endpoint(action));
            if (Array.isArray(retryRows)) {
              result[kind] = this.mapXtreamRows(kind, retryRows);
            }
          } catch {
            // Continue to per-category fallback below.
          }
          if (result[kind].length === 0) {
            result[kind] = await this.fetchByCategories(kind, action, result.categories[kind]);
          }
        }
        if (catError) {
          result.issues.push(`${kind}: ${catError}`);
        }
        if (listError) {
          result.issues.push(`${kind}: ${listError}`);
        }
      }),
    );
    return result;
  }
  async playlist(url: string) {
    return parseM3uWithEpisodes(await this.request(url, true));
  }
  async catalog(previous?: Catalog): Promise<Catalog> {
    this.upgradedProfile = null;
    if (this.profile.kind === "M3u") {
      const derived = this.allowUpgrade ? parseXtreamFromM3uUrl(this.profile.m3uUrl) : null;
      if (derived) {
        const original = this.profile;
        const candidate: Profile = {
          ...original,
          kind: "Xtream",
          host: derived.host,
          username: derived.username,
          password: derived.password,
          m3uUrl: "",
        };
        try {
          this.profile = candidate;
          const lib = await this.loadXtreamCatalog(previous);
          this.upgradedProfile = candidate;
          return lib;
        } catch {
          this.profile = original;
        }
      }
      const parsed = await this.playlist(this.profile.m3uUrl);
      this.m3uEpisodes = parsed.episodes;
      return parsed.catalog;
    }
    return this.loadXtreamCatalog(previous);
  }
  /**
   * Everything the provider knows about a channel, with the last days. The short guide often stops
   * after four programmes or is days old; the table may end earlier. Together they are complete.
   */
  async programme(item: Item): Promise<Epg[]> {
    if (this.profile.kind === "M3u") return this.epg(item);
    const now = Date.now() / 1000;
    const table = await this.listings("get_simple_data_table", item, now - 4 * 86400).catch((): Epg[] => []);
    const until = table.length ? table[table.length - 1].end : 0;
    if (until > now + 86400) return table;
    const short = await this.epg(item, 40).catch((error) => { if (!table.length) throw error; return []; });
    return table.concat(short.filter((row) => row.start >= until));
  }
  async epg(item: Item, limit = 8): Promise<Epg[]> {
    if (this.profile.kind === "M3u") {
      if (!this.profile.epgUrl || !item.epgId) return [];
      if (!this.xmltv)
        this.xmltv = this.request(this.profile.epgUrl, true)
          .then(parseXmltv)
          .catch((error) => {
            this.xmltv = null;
            throw error;
          });
      return (await this.xmltv).get(item.epgId) || [];
    }
    return this.listings("get_short_epg", item, 0, limit);
  }
  private async listings(action: string, item: Item, since: number, limit = 0): Promise<Epg[]> {
    const u = new URL(this.endpoint(action));
    u.searchParams.set("stream_id", item.id);
    if (limit) u.searchParams.set("limit", String(limit));
    const data = await this.request(u.href);
    return (Array.isArray(data?.epg_listings) ? data.epg_listings : [])
      .filter((e: any) => e && typeof e === "object" && !(Number(e.stop_timestamp) < since))
      .map((e: any) => ({
        title: decode(e.title),
        description: decode(e.description),
        start: Number(e.start_timestamp) || Date.parse(e.start) / 1000,
        end: Number(e.stop_timestamp) || Date.parse(e.end) / 1000,
      }))
      .filter((e: Epg) => Number.isFinite(e.start) && Number.isFinite(e.end))
      .sort((a: Epg, b: Epg) => a.start - b.start);
  }
  async episodes(item: Item): Promise<Item[]> {
    if (this.profile.kind === "M3u") {
      return this.m3uEpisodes.get(item.id) || [];
    }
    const data = await this.titleData(item);
    return Object.values(data.episodes || {})
      .flatMap((rows: any) => (Array.isArray(rows) ? rows : []))
      .filter((e: any) => typeof e?.id === "number" || (typeof e?.id === "string" && e.id.trim()))
      .map((e: any) => ({
        id: String(e.id),
        kind: "episode" as const,
        name: fmt(t("Staffel {season} · Folge {episode}", "Season {season} · Episode {episode}"), {
          season: Number(e.season) || 1,
          episode: Number(e.episode_num) || 1,
        }),
        season: Number(e.season) || 1,
        episode: Number(e.episode_num) || 1,
        seriesId: item.id,
        category: item.category,
        logo: safeImage(e.info?.movie_image) || item.logo,
        preview: safeImage(e.info?.movie_image),
        url: this.stream("series", e.id, e.container_extension || "mp4"),
        description: String(e.info?.plot || ""),
      }))
      .sort((a, b) => a.season! - b.season! || a.episode! - b.episode!);
  }
  async details(item: Item): Promise<string> {
    if (item.kind !== "vod" || this.profile.kind === "M3u")
      return item.description || "";
    const data = await this.titleData(item);
    return String(data.info?.plot || data.info?.description || "");
  }
  // The stage, the episodes and the description of a title share one request.
  private titles = new Map<string, {at: number; data: Promise<any>}>();
  private infos = new Map<string, TitleInfo>();
  private titleData(item: Item): Promise<any> {
    const key = itemKey(item), known = this.titles.get(key);
    if (known && Date.now() - known.at < 120_000) return known.data;
    const series = item.kind === "series";
    const u = new URL(this.endpoint(series ? "get_series_info" : "get_vod_info"));
    u.searchParams.set(series ? "series_id" : "vod_id", item.id);
    const data = this.request(u.href);
    // Answers with hundreds of episodes are large. Keep only the last few.
    if (this.titles.size >= 6) this.titles.delete(this.titles.keys().next().value!);
    this.titles.set(key, {at: Date.now(), data});
    data.catch(() => { if (this.titles.get(key)?.data === data) this.titles.delete(key); });
    return data;
  }
  async titleInfo(item: Item): Promise<TitleInfo | null> {
    if (this.profile.kind === "M3u" || (item.kind !== "vod" && item.kind !== "series")) return null;
    const key = itemKey(item), known = this.infos.get(key);
    if (known) return known;
    const info = titleInfo((await this.titleData(item))?.info);
    if (this.infos.size >= 400) this.infos.delete(this.infos.keys().next().value!);
    this.infos.set(key, info);
    return info;
  }
}
/** "Name, Name", a list of names, or a list of people with role and picture. */
function castMembers(raw: unknown): CastMember[] {
  const people = new Map<string, CastMember>();
  for (const entry of Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : []) {
    const person = entry && typeof entry === "object" ? entry : { name: entry };
    const name = String(person.name || "").trim(), key = name.toLowerCase();
    if (!name || key === "n/a" || people.has(key)) continue;
    people.set(key, { name, role: String(person.character || person.role || "").trim(),
      photo: safeImage(person.profile_path || person.image || person.photo) });
    if (people.size === 20) break;
  }
  return [...people.values()];
}
/** Only a plain video ID or an address on YouTube counts as a trailer. */
export function trailerId(raw: unknown): string {
  const value = String(raw || "").trim();
  return (/^([\w-]{11})$/.exec(value) ||
    /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(value))?.[1] || "";
}
/** Panels name the same fact differently and mix texts, numbers and lists. */
export function titleInfo(raw: any): TitleInfo {
  const info = raw && typeof raw === "object" ? raw : {};
  const backdrops = Array.isArray(info.backdrop_path) ? info.backdrop_path : [info.backdrop_path];
  const [hours, minutes] = String(info.duration || "").split(":").map(Number);
  return {
    year: /\b(19|20)\d\d\b/.exec(String(info.releasedate || info.releaseDate || info.release_date || info.year || ""))?.[0] || "",
    genre: String(info.genre || "").split(/\s*[,/|]\s*/).filter(Boolean).slice(0, 2).join(", "),
    minutes: Math.round(Number(info.duration_secs) / 60 || (hours * 60 + minutes) || Number(info.episode_run_time) || 0),
    rating: Number(info.rating) || 0,
    plot: String(info.plot || info.description || "").trim(),
    backdrop: sizedArt(backdrops.map(safeImage).find(Boolean) || "", 1280),
    cast: [info.cast, info.actors].map(castMembers).find((list) => list.length) || [],
    trailer: trailerId(info.youtube_trailer) || trailerId(info.trailer),
    tmdb: /^[1-9]\d{0,8}$/.exec(String(info.tmdb_id || info.tmdb || ""))?.[0] || "",
  };
}
export function safeImage(value: unknown): string {
  try {
    return value ? httpUrl(String(value)) : "";
  } catch {
    return "";
  }
}
export function parseM3uWithEpisodes(input: string): {
  catalog: Catalog;
  episodes: Map<string, Item[]>;
} {
  if (!input.trimStart().startsWith("#EXTM3U"))
    throw new Error(t("Keine gültige M3U-Wiedergabeliste.", "Not a valid M3U playlist."));
  const result = emptyCatalog();
  const liveCats = new Map<string, Category>();
  const vodCats = new Map<string, Category>();
  const seriesCats = new Map<string, Category>();
  const seriesMap = new Map<string, Item>();
  const episodes = new Map<string, Item[]>();
  let meta = "",
    ordinal = 0;
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) meta = line;
    else if (line && !line.startsWith("#")) {
      let url: string;
      let pathname = "";
      try {
        url = httpUrl(line);
        pathname = new URL(url).pathname;
      } catch {
        continue;
      }
      const attr = (key: string) =>
        new RegExp(`${key}="([^"]*)"`).exec(meta)?.[1] || "";
      const groupRaw = attr("group-title");
      const logo = safeImage(attr("tvg-logo"));
      const epgId = attr("tvg-id");
      ordinal++;
      const name = meta.slice(meta.lastIndexOf(",") + 1).trim() || `${t("Sender", "Channel")} ${ordinal}`;
      const isSeriesPath = /\/series\//i.test(pathname);
      const parsedEp = parseSeriesTitle(name);
      const isMoviePath = /\/movie\//i.test(pathname);
      const isVideoExt = VIDEO_EXT_RE.test(pathname);

      if (isSeriesPath || parsedEp) {
        const group = groupRaw || t("Alle Serien", "All series");
        seriesCats.set(group, { id: group, name: group });
        const seriesName = parsedEp ? parsedEp.seriesName : name;
        const seriesId = `m3u-s-${stableHash(`${group}\0${seriesName.toLocaleLowerCase()}`)}`;
        if (!seriesMap.has(seriesId)) {
          const entry: Item = {
            id: seriesId,
            kind: "series",
            name: seriesName,
            category: group,
            logo,
            url: "",
          };
          seriesMap.set(seriesId, entry);
          result.series.push(entry);
          episodes.set(seriesId, []);
        }
        const season = parsedEp?.season || 1;
        const episode = parsedEp?.episode || (episodes.get(seriesId)!.length + 1);
        const epId = `m3u-e-${stableHash(url)}`;
        episodes.get(seriesId)!.push({
          id: epId,
          kind: "episode",
          name: fmt(t("Staffel {season} · Folge {episode}", "Season {season} · Episode {episode}"), {
            season,
            episode,
          }),
          season,
          episode,
          seriesId,
          category: group,
          logo,
          url,
        });
      } else if (isMoviePath || isVideoExt) {
        const group = groupRaw || t("Alle Filme", "All movies");
        vodCats.set(group, { id: group, name: group });
        result.vod.push({
          id: `m3u-${stableHash(url)}`,
          kind: "vod",
          name,
          category: group,
          logo,
          url,
        });
      } else {
        const group = groupRaw || t("Alle Sender", "All channels");
        liveCats.set(group, { id: group, name: group });
        // URL-derived identity remains stable if the playlist is reordered.
        result.live.push({
          id: `m3u-${stableHash(url)}`,
          kind: "live",
          name,
          category: group,
          logo,
          epgId,
          url,
        });
      }
      meta = "";
    }
  }
  for (const list of episodes.values()) {
    list.sort((a, b) => (a.season || 1) - (b.season || 1) || (a.episode || 1) - (b.episode || 1));
  }
  result.categories.live = [...liveCats.values()];
  result.categories.vod = [...vodCats.values()];
  result.categories.series = [...seriesCats.values()];
  return { catalog: result, episodes };
}
export function parseM3u(input: string): Catalog {
  return parseM3uWithEpisodes(input).catalog;
}
