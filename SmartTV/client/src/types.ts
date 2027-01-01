export type Kind = "live" | "vod" | "series" | "episode";
export interface Profile {
  id: string;
  name: string;
  kind: "Xtream" | "M3u";
  host: string;
  username: string;
  password: string;
  m3uUrl: string;
  epgUrl: string;
}
export interface Category {
  id: string;
  name: string;
}
/** Start of the ID of an item that is only the trailer of a film. */
export const TRAILER = "trailer:";
export interface Item {
  id: string;
  kind: Kind;
  name: string;
  category: string;
  logo: string;
  url: string;
  epgId?: string;
  description?: string;
  season?: number;
  episode?: number;
  seriesId?: string;
  preview?: string;
  number?: number;
  added?: number;
  rating?: number;
  year?: string;
  genre?: string;
}
/** What the provider knows about a film or series beyond its list entry. */
export interface CastMember {
  name: string;
  role: string;
  photo: string;
  /** Who took the picture and its licence, when it does not come from the provider. */
  credit?: string;
}
export interface TitleInfo {
  year: string;
  genre: string;
  minutes: number;
  rating: number;
  plot: string;
  backdrop: string;
  cast: CastMember[];
  /** Address of the video file, or empty. Comes from Dado Connect, never from the provider. */
  trailer: string;
  /** Number of the title in the public film database, or empty. */
  tmdb: string;
  /** Number of the title on IMDb once Dado Connect found it. */
  imdb?: string;
  /** Dado Connect has not answered yet. */
  waiting?: boolean;
}
export interface Epg {
  title: string;
  description: string;
  start: number;
  end: number;
}
export interface Catalog {
  live: Item[];
  vod: Item[];
  series: Item[];
  categories: Record<"live" | "vod" | "series", Category[]>;
  issues: string[];
}
export interface Watched {
  item: Item;
  position: number;
  duration: number;
  at: number;
}
export function resumeHistory(history: Watched[]): Watched[] {
  const seen = new Set<string>();
  return [...history].sort((a, b) => b.at - a.at).filter(({item}) => {
    const seriesId = item.kind === 'episode' ? item.seriesId : item.kind === 'series' ? item.id : undefined;
    if (!seriesId) return true;
    if (seen.has(seriesId)) return false;
    seen.add(seriesId);
    return true;
  });
}
import type { AppLanguage } from "./i18n";

export interface Settings {
  language: AppLanguage;
  termsAccepted: number;
  clockFormat: "H24" | "H12";
  theme: "warm" | "dark" | "black" | "light" | "system";
  interfaceLayout: "modern" | "classic" | "cinema";
  appearanceVersion?: number;
  liveFormatVersion?: number;
  autoplayLast: boolean;
  watchHistory: boolean;
  automaticUpdates: boolean;
  betaUpdates: boolean;
  liveFormat: "default" | "m3u8" | "ts";
  player: "auto" | "avplay" | "html";
  expertMode: boolean;
  aspect: "fit" | "fill" | "stretch";
  bufferSeconds: number;
  timeoutSeconds: number;
  userAgent: string;
  subtitleSize: number;
  networkMode: "direct" | "companion";
  companionUrl: string;
  companionToken: string;
  density: "compact" | "comfortable";
  audioLanguage: string;
  subtitleLanguage: string;
  subtitles: boolean;
}
export interface Saved {
  version: 1;
  profiles: Profile[];
  activeProfile: string | null;
  signedOut: boolean;
  settings: Settings;
  favorites: Record<string, Item[]>;
  history: Record<string, Watched[]>;
  removedProviders?: Record<string, string>;
  sportTeams?: Record<string, FollowedTeam[]>;
  /** The competitions to show, by profile. Without an entry all are shown. */
  sportLeagues?: Record<string, string[]>;
}
/** A side found in the guide, or a search term the viewer saved because the guide names no such team yet. */
export interface FollowedTeam {
  id: string;
  name: string;
  sport?: "football" | "basketball" | "mma";
  variant?: string;
  term?: boolean;
}
export interface Track {
  language?: string;
  type: "AUDIO" | "TEXT";
  index: number;
  label: string;
}
export interface PlayerStatus {
  state: "idle" | "loading" | "playing" | "paused" | "error" | "ended";
  time: number;
  duration: number;
  buffer: number;
  error: string;
  notice?: string;
  /** Live gaps on this TV within the last ten minutes. */
  gaps?: number;
  tracks: Track[];
}
export const emptyCatalog = (): Catalog => ({
  live: [],
  vod: [],
  series: [],
  categories: { live: [], vod: [], series: [] },
  issues: [],
});
export const itemKey = (item: Item) => `${item.kind}:${item.id}`;
