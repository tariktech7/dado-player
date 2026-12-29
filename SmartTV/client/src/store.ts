import { Saved, Settings, Item, Watched, itemKey } from "./types";
import { normalizeLanguage, t } from "./i18n";
import policy from '../../../shared/product-policy.json' with { type: 'json' };
export const defaults: Settings = {
  language: "de",
  termsAccepted: 0,
  clockFormat: "H24",
  theme: "dark",
  interfaceLayout: "classic",
  appearanceVersion: 1,
  liveFormatVersion: 1,
  autoplayLast: policy.autoplayLast,
  watchHistory: true,
  automaticUpdates: true,
  betaUpdates: true,
  liveFormat: "ts",
  player: "auto",
  expertMode: false,
  aspect: "fit",
  bufferSeconds: 20,
  timeoutSeconds: 20,
  userAgent: "",
  subtitleSize: 32,
  networkMode: "direct",
  companionUrl: "",
  companionToken: "",
  density: "compact",
  audioLanguage: "",
  subtitleLanguage: "",
  subtitles: false,
};
export const fresh = (): Saved => ({
  version: 1,
  profiles: [],
  activeProfile: null,
  signedOut: false,
  settings: { ...defaults },
  favorites: {},
  history: {},
  removedProviders: {},
});
const KEY = "dado.tv.v1";
export function load(storage?: Pick<Storage, "getItem">): Saved {
  try {
    const s = JSON.parse((storage ?? localStorage).getItem(KEY) || "null");
    if (s?.version !== 1 || !Array.isArray(s.profiles)) return fresh();
    const settings = { ...defaults, ...s.settings };
    if (!s.settings?.appearanceVersion && settings.theme === "system") settings.theme = "warm";
    settings.appearanceVersion = 1;
    settings.language = normalizeLanguage(settings.language);
    settings.termsAccepted =
      typeof s.settings?.termsAccepted === "number" &&
      Number.isFinite(s.settings.termsAccepted)
        ? s.settings.termsAccepted
        : 0;
    settings.interfaceLayout = ["modern", "cinema"].includes(settings.interfaceLayout) ? settings.interfaceLayout : "classic";
    settings.clockFormat = settings.clockFormat === "H12" ? "H12" : "H24";
    if (settings.liveFormat !== "ts" &&
      (settings.liveFormat !== "m3u8" || s.settings?.liveFormatAutomatic)) settings.liveFormat = "default";
    // MPEG-TS became the default. "default" meant nobody had chosen a format.
    // The HTML player was chosen on purpose and may only know the playlist.
    if (!s.settings?.liveFormatVersion && settings.liveFormat === "default" && settings.player !== "html") settings.liveFormat = "ts";
    settings.liveFormatVersion = 1;
    return {
      ...fresh(),
      ...s,
      settings,
      favorites: s.favorites || {},
      history: s.history || {},
      removedProviders: s.removedProviders && typeof s.removedProviders === "object" ? s.removedProviders : {},
    };
  } catch {
    return fresh();
  }
}
export function save(
  state: Saved,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    const liveFormatAutomatic = state.settings.liveFormat === "default";
    (storage ?? localStorage).setItem(KEY, JSON.stringify({
      ...state,
      settings: {
        ...state.settings,
        liveFormat: liveFormatAutomatic ? "m3u8" : state.settings.liveFormat,
        liveFormatAutomatic,
      },
    }));
  } catch {
    throw new Error(
      t(
        "Speicher voll oder nicht verfügbar. Änderungen konnten nicht gespeichert werden.",
        "Storage is full or unavailable. Changes could not be saved.",
      ),
    );
  }
}
export function remember(
  state: Saved,
  profile: string,
  item: Item,
  position: number,
  duration: number,
): Watched[] {
  const rows = state.history[profile] || [];
  return [
    {
      item,
      position: item.kind === "live" ? 0 : position,
      duration,
      at: Date.now(),
    },
    ...rows.filter((r) => itemKey(r.item) !== itemKey(item)),
  ].slice(0, policy.historyLimit);
}
export function favorite(state: Saved, profile: string, item: Item): Item[] {
  const rows = state.favorites[profile] || [],
    key = itemKey(item);
  return rows.some((i) => itemKey(i) === key)
    ? rows.filter((i) => itemKey(i) !== key)
    : [...rows, item];
}
