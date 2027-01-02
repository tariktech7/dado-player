import "./legacy-compat";
import { animateNavigation, animatePage } from "./navigation-motion";
import { cancelScroll } from "./scroll-motion";
import appearance from "./shell-appearance";
import { render, ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";
import {
  Catalog,
  Epg,
  FollowedTeam,
  Item,
  Profile,
  Saved,
  Settings,
  emptyCatalog,
  itemKey,
  resumeHistory,
  TRAILER,
} from "./types";
import { load, save, favorite, remember } from "./store";
import { Provider, hostUrl, httpUrl, liveExtension, playlistLockPairs, remapXtreamItems } from "./api";
import { Player } from "./player";
import { configureGoogleTvViewport, googleTv, tvMediaUrl } from "./google-tv";
import { TVSelect } from "./select";
import { TVInput } from "./input";
import { CatalogBrowser, TitleDetail, episodeAfter, resumeEpisode, type EpisodeLoad } from "./library";
import playbackLanguages from "../../../shared/playback-languages.json" with { type: "json" };
import settingsSections from "../../../shared/settings-sections.json" with { type: "json" };
import policy from '../../../shared/product-policy.json' with { type: 'json' };
import releaseInfo from '../../../release.json' with { type: 'json' };
import { Home, HomeRail } from "./home";
import { Multiview, MultiviewIcon } from "./multiview";
import { VirtualChannels } from "./virtual-channels";
import { SportPage } from "./sport-page";
import { FavoriteMark } from "./favorite-mark";
import {licenseClient} from './licensing';
import {AmazonCheckout, CheckoutQr, amazonPurchaseStatus} from './checkout';
declare const DADO_AMAZON_STORE: boolean;
import {ConnectPanel,mergeCloudProfiles,prepareCloudDevice} from './connect';
import {activeSyncGroup,SyncSettings} from './sync-settings';
import {profileHash,useDeviceSync} from './device-sync';
import { accessStorage } from './update-format';
import { publishedVersions, restorePrevious, signedVersions, stageUpdate, type PublishedVersion, type SignedVersion } from './update-client';
import packageInfo from "../package.json";
const APP_VERSION = releaseInfo.channel === "beta" && "betaNumber" in releaseInfo
  ? `${packageInfo.releaseVersion} Beta ${releaseInfo.betaNumber}`
  : packageInfo.releaseVersion;
const tvPlatformName = DADO_AMAZON_STORE ? "Fire TV" : googleTv() ? "Google TV" : webosTv() ? "LG webOS" : "Tizen";
const tvPlayerName = googleTv() ? "Android Media3" : "Samsung AVPlay";
import {
  exitApp,
  webosHome,
  rememberFocus,
  resetFocusMemory,
  focusables,
  moveFocus,
  focusNavigation,
  focusStage,
  isBackKey,
  isInfoKey,
  webosTv,
  registerKeys,
  resizeCanvas,
  scrollFocused,
  samsung,
} from "./platform";
import "./style.css";
import "./cinema.css";
import { CinemaContext, CinemaSearch, CinemaStage, CinemaTitle } from "./cinema";
import { CinemaRow, cinemaRows, featuredItem, titleParts } from "./cinema-data";
import { useCharts } from "./film";
import "./keyboard.css";
import {ParentalControls,lockKey} from './parental';
import {ParentalPanel} from './parental-ui';
import shellAppearance,{installShellAppearance} from './shell-appearance';
import { LANGUAGES, type AppLanguage, fmt, languageLocale, setActiveLanguage, translate } from "./i18n";
import { TERMS_VERSION, TermsGate, termsLocale } from "./terms-gate";
configureGoogleTvViewport();
installShellAppearance();
// Up to 1.0.8 the app kept frames of episodes here.
try { indexedDB.deleteDatabase("dado-episode-previews"); } catch { /* Nothing was stored. */ }

type RefreshStatus = "idle" | "loading" | "success" | "error";

function ShortcutLegend({t, labels, onAction, marked}: {
  t: (de: string, en: string) => string;
  labels?: readonly string[];
  onAction?: (key: string) => void;
  marked?: boolean;
}) {
  return (
    <ul class="shortcut-legend" aria-label={t("Farbtasten", "Color buttons")}>
      {appearance.remoteShortcuts.map(({key, color, de, en}, index) => {
        const label = labels?.[index] ?? (onAction && key === "F2" ? t("Senderliste", "Channel list")
          : onAction && key === "F4" ? t("Bildformat", "Aspect ratio")
          : t(de, en));
        const dot = <span class="shortcut-dot" style={{backgroundColor: color}} aria-hidden="true" />;
        return <li key={key}>{onAction ? (
          <button type="button"
            aria-pressed={key === "F3" ? marked : undefined} onClick={() => onAction(key)}>
            {dot}{label}
          </button>
        ) : <>{dot}{label}</>}</li>;
      })}
    </ul>
  );
}

const RAIL_SHAPES: Record<string, string> = {
  home: "M3.5 11 12 4l8.5 7M6 9.5V20h4.5v-5.5h3V20H18V9.5",
  live: "M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8 20.5h8",
  vod: "M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm4 4.8 5.4 3.2-5.4 3.2z",
  series: "M8 4h11a2 2 0 0 1 2 2v9M5 8h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z",
  sport: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 1 0 0-17zM12 8.6l3.3 2.4-1.3 3.9h-4L8.7 11zM12 8.6V3.6M15.3 11l4.8-1.6M14 14.9l2.9 4M10 14.9l-2.9 4M8.7 11 3.9 9.4",
  history: "M4 12a8 8 0 1 0 2.4-5.7L4 8.6M4 4v4.6h4.6M12 8v4.4l3 1.8",
  favorites: "m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z",
};

function RailIcon({kind}: {kind: "settings" | "search" | "refresh" | "success" | "error" | Exclude<View, "settings" | "search">}) {
  return <svg class={kind} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    {kind === "settings" ? <>
      <path d="M10 2h4l.6 3 2 .9 2.6-1.7 2.8 2.8-1.7 2.6.9 2 3 .6v4l-3 .6-.9 2 1.7 2.6-2.8 2.8-2.6-1.7-2 .9-.6 3h-4l-.6-3-2-.9-2.6 1.7L2 21.4l1.7-2.6-.9-2-3-.6v-4l3-.6.9-2L2 7l2.8-2.8 2.6 1.7 2-.9z" transform="translate(2 1) scale(.83)" />
      <circle cx="12" cy="13" r="3" />
    </> : RAIL_SHAPES[kind] ? <path d={RAIL_SHAPES[kind]} />
      : kind === "refresh" ? <path d="M20 8a8 8 0 1 0-.8 9.1M20 3v5h-5" />
      : kind === "search" ? <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.2 15.2 4.8 4.8" /></>
      : kind === "success" ? <path d="m5 12 4.5 4.5L19 7" />
      : <path d="m6 6 12 12M18 6 6 18" />}
  </svg>;
}

function SettingsTileIcon({section}: {section: string}) {
  const shapes: Record<string, string> = {
    stream: "M3 5h18v13H3zM9 22h6m-3-4v4m-3-13 6 3-6 3z",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zm0 4v5l4 2",
    player: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm5 5 6 4-6 4z",
    playback: "M5 12a7 7 0 1 0 2-5M5 4v5h5m1 0 5 3-5 3z",
    audio: "M3 9h4l5-4v14l-5-4H3zm12-1a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14",
    profiles: "M12 4a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM4 21a8 6 0 0 1 16 0z",
    parental: "m12 2 8 4v6c0 5-4 8-8 10-4-2-8-5-8-10V6zm-4 10 3 3 5-5",
    cache: "M5 6h14m-12 0 1 15h8l1-15m-7 0V3h4v3m-4 4v7m4-7v7",
    updates: "M20 9a8 8 0 1 0-1 8m1-13v5h-5",
    "device-sync": "M4 9h14l-4-4m6 10H6l4 4",
    license: "M5 3h14v18H5zm3 6h8m-8 4h8m-8 4h5",
    terms: "M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm3 5h6m-6 4h6m-6 4h4",
    advanced: "M5 4v16m7-16v16m7-16v16M2 9h6m1 7h6m1-7h6",
  };
  const shape = shapes[section];
  return shape ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d={shape} /></svg>
    : <RailIcon kind="settings" />;
}

function LibraryIcon({kind}: {kind: "live" | "vod" | "series"}) {
  return <svg class="classic-media-icon" viewBox="0 0 48 48" aria-hidden="true" fill="none"
    stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
    {kind === "live" ? <>
      <rect x="4" y="10" width="40" height="26" rx="6" />
      <path d="M15 43h18m-9-7v7m-12-19h7l4-7 4 13 4-6h5" />
    </> : kind === "vod" ? <>
      <rect x="5" y="5" width="38" height="38" rx="8" />
      <path d="M11 13h5m-5 7h5m-5 8h5m-5 7h5m16-22h5m-5 7h5m-5 8h5m-5 7h5" />
      <path d="M20 17l10 7-10 7z" stroke-width="1.5" fill="currentColor" />
    </> : <>
      <path d="M12 12V9a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v20" />
      <rect x="4" y="14" width="34" height="27" rx="7" />
      <path d="M12 24h18m-18 7h13" />
    </>}
  </svg>;
}

const nav = [
  ["home", "⌂", "Startseite", "Home"],
  ["live", "▣", "Live TV", "Live TV"],
  ["vod", "▷", "Filme", "Movies"],
  ["series", "▤", "Serien", "Series"],
  ["history", "↻", "Fortsetzen", "Continue watching"],
  ["favorites", "☆", "Favoriten", "Favorites"],
  ["sport", "◉", "Sport", "Sports"],
  ["search", "⌕", "Suche", "Search"],
  ["settings", "⚙", "Einstellungen", "Settings"],
] as const;
type View = (typeof nav)[number][0];
/** "Remove" must not be the first thing under the OK button. */
const firstSetting = (options: Element): HTMLElement | undefined =>
  options.querySelector<HTMLElement>(".settings-profile-actions button:not([disabled]):not(.profile-remove),.profile-add") ?? focusables(options)[0];
const EMPTY_ITEMS: Item[] = [];
const EMPTY_TEAMS: FollowedTeam[] = [];
const EMPTY_HISTORY: Saved["history"][string] = [];
const emptyProfile = (): Profile => ({
  id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  name: "Mein Profil",
  kind: "Xtream",
  host: "",
  username: "",
  password: "",
  m3uUrl: "",
  epgUrl: "",
});
const time = (n: number, showHours = false) =>
  Number.isFinite(n)
    ? `${showHours || n >= 3600 ? String(Math.floor(n / 3600)).padStart(showHours ? 2 : 1, "0") + ":" : ""}${String(Math.floor((n % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(n % 60)).padStart(2, "0")}`
    : "00:00";
const clock = (n: number, format: Settings["clockFormat"]) => {
  const date = new Date(n * 1000);
  if (!Number.isFinite(date.getTime())) return "–";
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return format === "H12"
    ? `${String(hours % 12 || 12).padStart(2, "0")}:${minutes} ${hours < 12 ? "AM" : "PM"}`
    : `${String(hours).padStart(2, "0")}:${minutes}`;
};
const currentNext = (rows: Epg[]) => {
  const now = Date.now() / 1000;
  return [
    rows.find((e) => e.start <= now && now < e.end),
    rows.find((e) => e.start > now),
  ];
};
function Logo({ item, large = false }: { item: Item; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [item.logo]);
  return (
    <span class={`logo ${large ? "large" : ""}`}>
      {item.logo && !failed ? (
        <img
          src={tvMediaUrl(item.logo)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{item.name.slice(0, 2).toUpperCase()}</span>
      )}
    </span>
  );
}
function PersonalGrid({
  items,
  poster,
  resetKey,
  renderCard,
}: {
  items: Item[];
  poster: boolean;
  resetKey: string;
  renderCard: (item: Item, gridIndex: number) => ComponentChildren;
}) {
  const className = poster ? "media-grid poster-grid" : "media-grid";
  const columns = poster ? 7 : 5;
  const wrapRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(900);
  const [rowHeight, setRowHeight] = useState(poster ? 380 : 172);
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const active = items.length > columns * 4;

  useLayoutEffect(() => {
    setFocusRow(null);
    setScrollTop(0);
    const scroller = wrapRef.current?.closest("main") as HTMLElement | null;
    if (scroller) scroller.scrollTop = 0;
  }, [resetKey]);

  useLayoutEffect(() => {
    if (!active) return;
    const scroller = wrapRef.current?.closest("main") as HTMLElement | null;
    if (!scroller) return;
    const update = () => {
      const nextH = scroller.clientHeight || 900;
      setViewportH((old) => (old === nextH ? old : nextH));
      const base = wrapRef.current ? wrapRef.current.offsetTop : 0;
      const rel = Math.max(0, scroller.scrollTop - base);
      const nextTop = Math.floor(rel / rowHeight) * rowHeight;
      setScrollTop((old) => (old === nextTop ? old : nextTop));
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      scroller.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [active, rowHeight, items.length]);

  useLayoutEffect(() => {
    if (!active || !gridRef.current) return;
    const first = gridRef.current.children[0] as HTMLElement | undefined;
    const secondRow = gridRef.current.children[columns] as HTMLElement | undefined;
    if (first && secondRow) {
      const measured = secondRow.offsetTop - first.offsetTop;
      if (measured > 40 && Math.abs(measured - rowHeight) > 1) setRowHeight(measured);
    } else if (first) {
      const gap = poster ? 18 : 22;
      const measured = first.offsetHeight + gap;
      if (measured > 40 && Math.abs(measured - rowHeight) > 1) setRowHeight(measured);
    }
  }, [active, columns, poster, items.length, rowHeight]);

  const totalRows = Math.ceil(items.length / columns);
  const scrollStart = active ? Math.max(0, Math.floor(scrollTop / rowHeight) - 3) : 0;
  const scrollEnd = active ? Math.min(totalRows, scrollStart + Math.ceil(viewportH / rowHeight) + 6) : totalRows;
  const startRow = active && focusRow !== null
    ? Math.max(0, Math.min(scrollStart, focusRow - 2))
    : scrollStart;
  const endRow = active && focusRow !== null
    ? Math.min(totalRows, Math.max(scrollEnd, focusRow + 3))
    : scrollEnd;

  // Not memoised: live cards show the current programme, which arrives later.
  const offset = startRow * columns;
  const children = items.slice(offset, endRow * columns).map((item, idx) => renderCard(item, offset + idx));

  const handleFocus = (event: FocusEvent) => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-grid-index]");
    if (!btn) return;
    const idx = Number(btn.dataset.gridIndex);
    if (Number.isFinite(idx)) setFocusRow(Math.floor(idx / columns));
  };
  const handleBlur = (event: FocusEvent) => {
    if (!gridRef.current?.contains(event.relatedTarget as Node | null)) setFocusRow(null);
  };

  if (!active) {
    return <div class={className}>{children}</div>;
  }
  return (
    <div ref={wrapRef} style={{ height: totalRows * rowHeight, position: "relative", width: "100%", flexShrink: 0 }}>
      <div
        ref={gridRef}
        class={className}
        data-focus-grid={columns}
        onFocus={handleFocus}
        onBlur={handleBlur}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          marginBottom: 0,
          transform: `translate3d(0, ${startRow * rowHeight}px, 0)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}
function Field({
  label,
  children,
  checkbox = false,
  wide = false,
}: {
  label: string;
  children: ComponentChildren;
  checkbox?: boolean;
  wide?: boolean;
}) {
  return (
    <label class={`field${wide ? " field-wide" : ""}${checkbox ? " field-checkbox" : ""}`}>
      <span>{label}</span>
      {checkbox ? <span class="setting-checkbox">{children}</span> : children}
    </label>
  );
}
function applyColours({ interfaceLayout, theme }: Settings) {
  // A cinema is dark. The colour theme belongs to the other two layouts.
  const colour = interfaceLayout === "cinema" ? "dark" : theme;
  document.documentElement.dataset.layout = interfaceLayout;
  document.documentElement.dataset.theme = colour !== "system" ? colour
    : matchMedia("(prefers-color-scheme:light)").matches ? "light" : "dark";
}
/** The ring of the logo fills and empties while the app waits. It turns two halves behind a mask, which runs smoothly even when the page is busy. */
function LoadingLogo() {
  return <div class="loading-logo" aria-hidden="true">
    <svg viewBox="0 0 128 128">
      <circle class="logo-disc" cx="64" cy="64" r="62" />
      <circle class="logo-track" cx="64" cy="64" r="53" />
      <path class="logo-play" d="M44 39 Q44 35 48 37 L83 57 Q95 64 83 71 L48 91 Q44 93 44 88 Z" />
      <path class="logo-seven" d="M51 55 H72 L54 78" />
    </svg>
    <span class="ring-half"><i /></span><span class="ring-half"><i /></span>
  </div>;
}
/** The first picture of the app, until the library is there. */
function Welcoming({ t, cancel }: { t: (de: string, en: string) => string; cancel?: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return <div class="loading">
    <LoadingLogo />
    <strong>Dado Player</strong>
    <h1>{t("Deine Bibliothek wird geladen", "Loading your library")}</h1>
    <div class="loading-cancel">{slow && cancel && <button ref={(button) => button?.focus()} onClick={cancel}>{t("Abbrechen", "Cancel")}</button>}</div>
  </div>;
}
function startupProfile(saved: Saved): Profile | undefined {
  if (saved.signedOut) return undefined;
  return saved.profiles.find(profile => profile.id === saved.activeProfile) ??
    (saved.profiles.length === 1 ? saved.profiles[0] : undefined);
}

function App({ initialSaved }: { initialSaved: Saved }) {
  useEffect(() => window.dadoTvBoot?.ready(), []);
  const [multiview, setMultiview] = useState(false);
  const multiviewKeys = useRef<((event: KeyboardEvent) => void) | null>(null);
  useLayoutEffect(() => {
    const canvas = document.getElementById("app");
    if (!multiview || !canvas) return;
    canvas.classList.add("multiview-active");
    return () => { canvas.classList.remove("multiview-active"); };
  }, [multiview]);
  const [license,setLicense]=useState(licenseClient.state);
  const [checkoutLink, setCheckoutLink] = useState<{ device: string; url: string } | null>(null);
  const checkoutDevice = `${license.subject}:${license.mac ?? ""}`;
  const checkoutEligible = !DADO_AMAZON_STORE && Boolean(license.subject && license.ready && !license.canSkip && license.claims?.kind !== "revoked" &&
    !(license.allowed && ["permanent", "purchase"].includes(license.claims?.kind || "")));
  useEffect(() => {
    setCheckoutLink(null);
    if (!checkoutEligible) return;
    let cancelled = false;
    const refresh = async () => {
      const url = await licenseClient.checkoutLink();
      if (!cancelled) setCheckoutLink(url ? { device: checkoutDevice, url } : null);
    };
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 600000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [checkoutEligible, checkoutDevice]);
  const checkoutUrl = checkoutEligible && checkoutLink?.device === checkoutDevice ? checkoutLink.url : null;
  useEffect(()=>{void prepareCloudDevice().catch(()=>{});},[]);
  useEffect(()=>{const unsubscribe=licenseClient.subscribe(()=>setLicense(licenseClient.state));void licenseClient.init();return unsubscribe;},[]);
  useEffect(() => {
    if (license.ready && !license.allowed) {
      stop();
      setMultiview(false);
    }
  }, [license.ready, license.allowed]);
  const [saved, setSaved] = useState<Saved>(() => initialSaved),
    savedRef = useRef(saved);
  savedRef.current = saved;
  setActiveLanguage(saved.settings.language);
  const parental = useMemo(()=>new ParentalControls(),[]);
  const [,parentalRepaint]=useState(0);
  const [view, setView] = useState<View>("home"),
    [catalog, setCatalog] = useState<Catalog>(emptyCatalog),
    [busy, setBusy] = useState(() => !!startupProfile(saved)),
    [message, setMessage] = useState("");
  const [session, setSession] = useState<Profile | null>(null),
    [form, setForm] = useState<Profile>(emptyProfile),
    [editing, setEditing] = useState(false),
    [removeConfirm, setRemoveConfirm] = useState<Profile | null>(null);
  const removeConfirmRef = useRef<Profile | null>(null);
  removeConfirmRef.current = removeConfirm;
  const removeCancelRef = useRef<HTMLButtonElement>(null);
  const removeReturnFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (removeConfirm) removeCancelRef.current?.focus({ preventScroll: true });
  }, [removeConfirm]);
  const [favoriteKind, setFavoriteKind] = useState("live");
  const [historyKind, setHistoryKind] = useState("live");
  const [settingsSection, setSettingsSection] = useState<string | null>(null);
  const displayedPage = useRef<string>();
  useLayoutEffect(() => {
    const previous = displayedPage.current;
    const current = session ? `${view}:${view === "settings" ? settingsSection ?? "" : ""}` : undefined;
    displayedPage.current = current;
    if (!previous || !current || previous === current) return;
    const animations = animatePage(document.querySelector(".shell"), view,
      view === "home" || (view === "settings" && !settingsSection && previous.startsWith("settings:")));
    return () => animations.forEach((animation) => animation.cancel());
  }, [view, settingsSection, session?.id]);
  const [settingsDraft, setSettingsDraft] = useState<string | null>(null);
  const [cacheCleared, setCacheCleared] = useState(false);
  const epgCacheEpoch = useRef(0);
  const profilesFromHome = useRef(false);
  const closeSettingsSection = () => {
    if (!settingsSection) return false;
    const key = settingsSection;
    setSettingsSection(null);
    setSettingsDraft(null);
    if (profilesFromHome.current) {
      profilesFromHome.current = false;
      go("home");
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.classic-dashboard [data-focus-key="profiles"]')?.focus());
      return true;
    }
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.settings-sections [data-focus-key="${key}"]`)?.focus());
    return true;
  };
  const t = (de: string, en: string) => translate(saved.settings.language, de, en);
  const amazonFooter = DADO_AMAZON_STORE && (
    (["pending", "received", "verifying"].includes(license.amazonStatus || "") && amazonPurchaseStatus(license.amazonStatus)) ||
    (license.amazonPrice && fmt(t("Bei Amazon kaufen · {price}", "Buy on Amazon · {price}"), {price:license.amazonPrice}))
  );
  // "Kino" shares the roomy lists of the classic layout for live TV and settings.
  const cinema = saved.settings.interfaceLayout === "cinema";
  const classic = saved.settings.interfaceLayout !== "modern";
  const [cinemaGrid, setCinemaGrid] = useState(false);
  const cinemaTrail = useRef<Item[]>([]);
  const navCollapsed = useRef(false);
  const navHover = useRef(false);
  const navCloseTimer = useRef<ReturnType<typeof setTimeout>>();
  const stopNavCloseTimer = () => clearTimeout(navCloseTimer.current);
  const updateNav = () => {
    const collapsed = navCollapsed.current && !navHover.current;
    void animateNavigation(document.querySelector<HTMLElement>(".shell"), collapsed).then(() => {
      playerRef.current?.position();
    });
  };
  const setNavCollapsed = (collapsed: boolean) => {
    if (navCollapsed.current === collapsed && !navHover.current) return;
    stopNavCloseTimer();
    navHover.current = false;
    navCollapsed.current = collapsed;
    updateNav();
  };
  const enterNav = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || !navCollapsed.current || restoringPosterFocus.current) return;
    stopNavCloseTimer();
    if (navHover.current) return;
    navHover.current = true;
    updateNav();
  };
  const leaveNav = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || !navHover.current) return;
    stopNavCloseTimer();
    navCloseTimer.current = setTimeout(() => {
      navHover.current = false;
      updateNav();
    }, appearance.navigationHoverCloseMs);
  };
  const detailCache = useRef(
    new Map<string, { item: Item; episodes: Item[] }>(),
  );
  const detailRequest = useRef(0);
  const continueRequest = useRef(0);
  const [category, setCategory] = useState("all"),
    [query, setQuery] = useState(""),
    [preview, setPreview] = useState<Item | null>(null),
    [full, setFull] = useState(false),
    [detail, setDetail] = useState<Item | null>(null),
    [episodes, setEpisodes] = useState<Item[]>([]);
  const [episodeLoad, setEpisodeLoad] = useState<EpisodeLoad>("loading");
  const memories = useRef<
    Partial<
      Record<
        View,
        {
          category: string;
          query: string;
          detail: Item | null;
          episodes: Item[];
          episodeLoad: EpisodeLoad;
          scroll: number[];
        }
      >
    >
  >({});
  const previousLive = useRef<Item | null>(null);
  const latestLive = useRef<Item | null>(null);
  const [selectedTitle, setSelectedTitle] = useState<Item | null>(null);
  const restoringPosterFocus = useRef(false);
  const catalogOrigin = useRef<{titleTop: number; categoryTop: number} | null>(null);
  const epgRows = useRef<Record<string, Epg[]>>({}),
    epgQueue = useRef<Record<string, Epg[]>>({}),
    epgFlush = useRef(0);
  const [epg, setEpg] = useState<Record<string, Epg[]>>({}),
    [resume, setResume] = useState<{ item: Item; position: number; duration: number; next?: Item } | null>(
      null,
    ),
    [exit, setExit] = useState(false),
    [tracks, setTracks] = useState(false),
    [playerOptions, setPlayerOptions] = useState(false),
    [aspectNotice, setAspectNotice] = useState<{value: Settings["aspect"]} | null>(null),
    [controlsVisible, setControlsVisible] = useState(true),
    [update, setUpdate] = useState(""),
    [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState("");
  const [versionList, setVersionList] = useState<{published: PublishedVersion[]; signed: SignedVersion[]} | null>(null);
  const [versionListError, setVersionListError] = useState(false);
  useEffect(() => {
    try { localStorage.removeItem(accessStorage); } catch { /* Storage is optional in the browser. */ }
  }, []);
  const updateInProgress = useRef(false);
  const aspectNoticeTimer = useRef<ReturnType<typeof setTimeout>>();
  const [, repaint] = useState(0),
    playerRef = useRef<Player | null>(null),
    providerRef = useRef<Provider | null>(null),
    generation = useRef(0),
    epgPending = useRef(new Set<string>()),
    loadToken = useRef(0),
    previewRef = useRef<Item | null>(null),
    fullRef = useRef(false),
    resumeRef = useRef(resume),
    detailRef = useRef(detail),
    exitRef = useRef(exit),
    tracksRef = useRef(tracks),
    playerOptionsRef = useRef(playerOptions),
    controlsRef = useRef(true),
    playerMenuNavigation = useRef(false),
    lastInteraction = useRef(Date.now()),
    keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  previewRef.current = preview;
  fullRef.current = full;
  resumeRef.current = resume;
  detailRef.current = detail;
  exitRef.current = exit;
  tracksRef.current = tracks;
  playerOptionsRef.current = playerOptions;
  controlsRef.current = controlsVisible;
  /** Hidden controls take no focus. On a busy TV they appear only some frames later. */
  const focusPlayToggle = (tries = 30) => requestAnimationFrame(() => {
    const toggle = document.querySelector<HTMLElement>(".player-play-toggle");
    toggle?.focus();
    if (tries && fullRef.current && document.activeElement !== toggle) focusPlayToggle(tries - 1);
  });
  const showControls = () => {
    lastInteraction.current = Date.now();
    setControlsVisible(true);
  };
  const changed = (next: Saved) => {
    savedRef.current = next;
    setSaved(next);
    try {
      save(next);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const [syncGroup, setSyncGroup] = useState(activeSyncGroup);
  const syncExchange = useDeviceSync(syncGroup, session, {
    saved, catalog,
    episodes: async (series) => detailCache.current.get(itemKey(series))?.episodes ||
      await providerRef.current?.episodes(series) || [],
    save: (next) => {
      save(next);
      savedRef.current = next;
      setSaved(next);
    },
  });
  const setting = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    changed({
      ...savedRef.current,
      settings: { ...savedRef.current.settings,
          ...(key === "expertMode" && !value ? {player: "auto" as const, bufferSeconds: 20, timeoutSeconds: 20, userAgent: ""} : {}),
          [key]: value },
    });
  };
  const pid = session?.id || "",
    favorites = saved.favorites[pid] || EMPTY_ITEMS,
    history = useMemo(
      () =>
        (saved.settings.watchHistory ? saved.history[pid] || EMPTY_HISTORY : EMPTY_HISTORY).map((h) => {
          const source =
            h.item.kind === "episode"
              ? catalog.series.find((s) => s.id === h.item.seriesId)
              : catalog[h.item.kind === "vod" ? "vod" : "live"].find(
                  (i) => i.id === h.item.id,
                );
          return source
            ? { ...h, item: { ...h.item, logo: source.logo || h.item.logo } }
            : h;
        }),
      [saved.history, pid, catalog, saved.settings.watchHistory],
    );
  const seriesById = useMemo(() => new Map(catalog.series.map((entry) => [entry.id, entry])), [catalog.series]);
  const favoriteTarget = (i: Item) =>
    i.kind === "episode"
      ? seriesById.get(i.seriesId || "") || i
      : i;
  const favoriteKeys = useMemo(() => new Set(favorites.map(itemKey)), [favorites]);
  const allowEpisodePreviews = (item: Item) => !full && !parental.open && !resume && !parental.locked(pid, item);
  const isFavorite = (i: Item) => favoriteKeys.has(itemKey(favoriteTarget(i)));
  const shareSoon = () => void Promise.resolve().then(() => syncExchange.current("checkpoint"));
  const toggleFavorite = (i: Item) => {
    changed({
      ...savedRef.current,
      favorites: {
        ...savedRef.current.favorites,
        [pid]: favorite(savedRef.current, pid, favoriteTarget(i)),
      },
    });
    shareSoon();
  };
  const untrackedPlayback = useRef(false);
  const record = () => {
    if (untrackedPlayback.current || !savedRef.current.settings.watchHistory) return;
    const p = playerRef.current,
      profile = savedRef.current.activeProfile;
    if (!p?.current || !profile) return;
    changed({
      ...savedRef.current,
      history: {
        ...savedRef.current.history,
        [profile]: remember(
          savedRef.current,
          profile,
          p.current,
          p.status.time,
          p.status.duration,
        ),
      },
    });
  };
  const playerOrigin = useRef<HTMLElement | null>(null);
  const playerReturn = useRef<Item | null>(null);
  const returnFromRandom = useRef(false);
  const openFullscreen = () => {
    if (!fullRef.current) {
      const target = document.activeElement;
      playerOrigin.current = target instanceof HTMLElement && target.closest(".shell")
        ? target
        : null;
    }
    setFull(true);
  };
  const stop = () => {
    loadToken.current++;
    record();
    void Promise.resolve().then(() => syncExchange.current("handoff"));
    playerRef.current?.stop();
    untrackedPlayback.current = false;
    previewRef.current = null;
    setPreview(null);
    setFull(false);
    setTracks(false);
  };
  const leavePlayer = (keepLivePreview = true, openLiveList = false) => {
    playerReturn.current = previewRef.current;
    returnFromRandom.current = untrackedPlayback.current;
    // A match keeps its page: its channel list is one Back away from the match itself.
    if (keepLivePreview && view !== "sport" && (view === "live" || openLiveList) && previewRef.current?.kind === "live") {
      if (openLiveList) {
        if (view !== "live" || !filteredLive.some((item) => item.id === previewRef.current?.id)) {
          setCategory("all");
          setQuery("");
        }
        setView("live");
      }
      setFull(false);
    } else {
      stop();
    }
  };
  const safe = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const normalizedProfile = (profile: Profile) => {
      const p = { ...profile };
      if (p.kind === "Xtream") {
        p.host = hostUrl(p.host);
        if (!p.username || !p.password)
          throw new Error(t("Benutzername und Passwort fehlen.", "Username and password are required."));
      } else {
        p.m3uUrl = httpUrl(p.m3uUrl);
        if (p.epgUrl) p.epgUrl = httpUrl(p.epgUrl);
      }
      if (!p.name.trim()) throw new Error(t("Profilname fehlt.", "Profile name is required."));
      return {...p, name: p.name.trim()};
  };
  const storeProfile = (profiles: Profile[], profile: Profile) =>
    profiles.some(item => item.id === profile.id)
      ? profiles.map(item => item.id === profile.id ? profile : item)
      : [...profiles, profile];
  const addProfile = () => {
    try {
      const profile = normalizedProfile(form);
      const next = {...savedRef.current, profiles: storeProfile(savedRef.current.profiles, profile)};
      save(next);
      savedRef.current = next;
      setSaved(next);
      setEditing(false);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".profile-add")?.focus());
    } catch (error) {
      setMessage((error as Error).message);
    }
  };
  const resetSessionView = () => {
    providerRef.current = null;
    memories.current = {};
    resetFocusMemory();
    detailCache.current.clear();
    detailRequest.current++;
    epgPending.current.clear();
    setNavCollapsed(false);
    previousLive.current = null;
    latestLive.current = null;
    setSelectedTitle(null);
    clearEpg();
    setDetail(null);
    setEpisodes([]);
    setCatalog(emptyCatalog());
    setSession(null);
    setEditing(false);
    setBusy(false);
    setView("home");
    setSettingsSection(null);
    setSettingsDraft(null);
    setCategory("all");
    setQuery("");
    setMessage("");
    setForm(emptyProfile());
    profilesFromHome.current = false;
  };
  const signOut = () => {
    generation.current++;
    stop();
    setMultiview(false);
    const lastId = session?.id && session.id !== "setup" ? session.id : savedRef.current.activeProfile;
    const next: Saved = {
      ...savedRef.current,
      activeProfile: lastId,
      signedOut: true,
    };
    resetSessionView();
    changed(next);
  };
  const askRemoveProfile = (profile: Profile) => {
    const active = document.activeElement;
    removeReturnFocus.current = active instanceof HTMLElement ? active : null;
    setRemoveConfirm(profile);
  };
  const cancelRemoveProfile = () => {
    const target = removeReturnFocus.current;
    removeReturnFocus.current = null;
    setRemoveConfirm(null);
    requestAnimationFrame(() => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  };
  const confirmRemoveProfile = async (profile: Profile) => {
    setRemoveConfirm(null);
    removeReturnFocus.current = null;
    const key = await profileHash(profile).catch(() => "");
    const nextProfiles = savedRef.current.profiles.filter((p) => p.id !== profile.id);
    const nextRemoved = { ...(savedRef.current.removedProviders || {}) };
    if (key) nextRemoved[key] = profile.id;
    const removingActive = session?.id === profile.id;
    const next: Saved = {
      ...savedRef.current,
      profiles: nextProfiles,
      activeProfile:
        savedRef.current.activeProfile === profile.id ? null : savedRef.current.activeProfile,
      signedOut: removingActive ? nextProfiles.length > 0 : savedRef.current.signedOut,
      removedProviders: nextRemoved,
    };
    changed(next);
    if (removingActive) {
      generation.current++;
      stop();
      setMultiview(false);
      resetSessionView();
    } else if (form.id === profile.id) {
      setForm(emptyProfile());
    }
    if (!removingActive) {
      requestAnimationFrame(() => {
        const addBtn = document.querySelector<HTMLElement>(".profile-add");
        const firstProfile = document.querySelector<HTMLElement>(".welcome .profile-list button");
        (addBtn || firstProfile)?.focus({ preventScroll: true });
      });
    }
  };
  async function login(profile: Profile, automatic = false) {
    const gen = ++generation.current;
    setBusy(true);
    setMessage("");
    stop();
    try {
      let p = normalizedProfile(profile);
      const existing = savedRef.current.profiles.some((old) => old.id === p.id);
      const nextRemoved = { ...(savedRef.current.removedProviders || {}) };
      if (!existing) {
        const identityKey = await profileHash(p).catch(() => "");
        const oldId = identityKey ? nextRemoved[identityKey] : undefined;
        if (oldId) {
          p = { ...p, id: oldId };
          delete nextRemoved[identityKey];
        }
      }
      let provider = new Provider(p, savedRef.current.settings);
      let lib = await provider.catalog();
      let lockPairs: Array<[Item, Item]> = [];
      const locks = p.kind === "M3u" ? parental.playlistLocks(p.id) : [];
      if (locks.length) {
        const upgraded = provider.upgradedProfile;
        if (upgraded) {
          const playlist = await provider.playlist(p.m3uUrl).catch(() => null);
          if (playlist) lockPairs = playlistLockPairs(playlist, {catalog: lib, username: upgraded.username, password: upgraded.password});
          const covered = new Set(lockPairs.map(([old]) => lockKey(p.id, old)));
          // A lock that cannot be carried over must never be dropped silently.
          if (!locks.every((key) => covered.has(key))) {
            provider = new Provider(p, savedRef.current.settings);
            provider.allowUpgrade = false;
            lib = await provider.catalog();
          }
        }
        if (!provider.upgradedProfile)
          lockPairs = playlistLockPairs({catalog: lib, episodes: provider.m3uEpisodes});
      }
      if (gen !== generation.current) return;
      parental.remapLocks(p.id, lockPairs);
      let finalProfile = p;
      let nextFavorites = savedRef.current.favorites;
      let nextHistory = savedRef.current.history;
      if (provider.upgradedProfile) {
        finalProfile = provider.upgradedProfile;
        const oldFavs = savedRef.current.favorites[finalProfile.id] || [];
        const oldHist = savedRef.current.history[finalProfile.id] || [];
        const mapped = remapXtreamItems(
          [...oldFavs, ...oldHist.map((h) => h.item)],
          lib,
          finalProfile.username,
          finalProfile.password,
        );
        if (mapped.size > 0) {
          const mapItem = (old: Item) => mapped.get(itemKey(old)) || old;
          nextFavorites = {
            ...savedRef.current.favorites,
            [finalProfile.id]: oldFavs.map(mapItem),
          };
          nextHistory = {
            ...savedRef.current.history,
            [finalProfile.id]: oldHist.map((entry) => ({
              ...entry,
              item: mapItem(entry.item),
            })),
          };
        }
      }
      providerRef.current = provider;
      memories.current = {};
      resetFocusMemory();
      detailCache.current.clear();
      detailRequest.current++;
      setNavCollapsed(false);
      previousLive.current = null;
      latestLive.current = null;
      setSelectedTitle(null);
      clearEpg();
      epgPending.current.clear();
      setDetail(null);
      setEpisodes([]);
      setCatalog(lib);
      setSession(finalProfile);
      setEditing(false);
      setView("home");
      setSettingsSection(null);
      setCategory("all");
      setQuery("");
      changed({
        ...savedRef.current,
        profiles: storeProfile(savedRef.current.profiles, finalProfile),
        activeProfile: finalProfile.id,
        signedOut: false,
        favorites: nextFavorites,
        history: nextHistory,
        removedProviders: nextRemoved,
      });
      if (automatic && savedRef.current.settings.watchHistory && savedRef.current.settings.autoplayLast) {
        const last = nextHistory[finalProfile.id]?.[0];
        if (last) {
          const fresh =
            last.item.kind === "live"
              ? lib.live.find((i) => i.id === last.item.id)
              : last.item;
          if (fresh) void start(fresh, true, last.position);
        }
      }
    } catch (e) {
      if (gen === generation.current) {
        setMessage((e as Error).message);
        if (!session) {
          setForm(profile);
          setEditing(!automatic);
        }
      }
    } finally {
      if (gen === generation.current) setBusy(false);
    }
  }
  const [refreshStatus, setRefreshStatus] = useState<RefreshStatus>("idle");
  const refreshing = refreshStatus === "loading";
  const refreshRequest = useRef<number | null>(null);
  useEffect(() => {
    if (refreshStatus !== "success" && refreshStatus !== "error") return;
    const timer = setTimeout(() => setRefreshStatus("idle"), shellAppearance.refreshFeedbackMs);
    return () => clearTimeout(timer);
  }, [refreshStatus]);
  async function refreshCatalog() {
    if (!session || busy || refreshRequest.current === generation.current) return;
    const request = generation.current;
    refreshRequest.current = request;
    setRefreshStatus("loading");
    let outcome: RefreshStatus = "idle";
    try {
      const provider = new Provider(session, savedRef.current.settings);
      provider.allowUpgrade = false;
      const library = await provider.catalog(catalog);
      if (request !== generation.current) return;
      generation.current++;
      detailRequest.current++;
      detailCache.current.clear();
      epgPending.current.clear();
      providerRef.current = provider;
      setCatalog(library);
      clearEpg();
      if (previewRef.current?.kind === "live") void getEpg(previewRef.current);
      if (selectedTitle?.kind === "series") void openDetail(selectedTitle);
      outcome = library.issues.length ? "error" : "success";
    } catch {
      if (request === generation.current) outcome = "error";
    } finally {
      if (refreshRequest.current === request) {
        refreshRequest.current = null;
        setRefreshStatus(outcome);
      }
    }
  }
  // A running preload keeps its first closure, so cached rows are read from here.
  epgRows.current = { ...epg, ...epgQueue.current };
  function clearEpg() {
    epgQueue.current = {};
    setEpg({});
  }
  const storeEpg = (key: string, rows: Epg[]) => {
    if (!rows.length && !epgRows.current[key]?.length) return;
    epgRows.current = { ...epgRows.current, [key]: rows };
    epgQueue.current[key] = rows;
    // Together, so a page of channels does not draw the whole app once per channel.
    if (!epgFlush.current) epgFlush.current = window.setTimeout(() => {
      const queued = epgQueue.current;
      epgQueue.current = {};
      epgFlush.current = 0;
      setEpg((old) => ({ ...old, ...queued }));
    }, 150);
  };
  const getEpg = async (item: Item) => {
    if (item.kind !== "live") return;
    const key = item.id;
    if (
      epgPending.current.has(key) ||
      epgRows.current[key]?.some((e) => e.end > Date.now() / 1000) ||
      !providerRef.current
    )
      return;
    epgPending.current.add(key);
    const gen = generation.current, cacheEpoch = epgCacheEpoch.current;
    try {
      const rows = await providerRef.current.epg(item);
      if (gen === generation.current && cacheEpoch === epgCacheEpoch.current)
        storeEpg(key, rows);
    } catch {
      if (gen === generation.current && cacheEpoch === epgCacheEpoch.current) storeEpg(key, []);
    } finally {
      if (gen === generation.current && cacheEpoch === epgCacheEpoch.current) epgPending.current.delete(key);
    }
  };
  async function start(item: Item, fullscreen = false, position = 0, untracked = false) {
    const profileId=savedRef.current.activeProfile || '', generationAtRequest=generation.current;
    if(parental.locked(profileId,item)) stop();
    if(!await parental.request(profileId,item) || generationAtRequest!==generation.current) return;
    if(!licenseClient.state.allowed){setView('settings');setMessage(t('Bitte Testversion starten oder Freischaltung abrufen.', 'Please start the trial or check activation.'));return;}
    if (item.kind === "live")
      item = catalog.live.find((i) => i.id === item.id) || item;
    if (item.kind === "series") {
      void openDetail(item);
      return;
    }
    const p = playerRef.current;
    if (!p) return;
    playerMenuNavigation.current = false;
    if (
      previewRef.current &&
      itemKey(previewRef.current) === itemKey(item) &&
      p.current && untrackedPlayback.current === untracked
    ) {
      openFullscreen();
      return;
    }
    record();
    untrackedPlayback.current = untracked;
    if (item.kind === "live" && latestLive.current?.id !== item.id) {
      previousLive.current = latestLive.current;
      latestLive.current = item;
    }
    setPreview(item);
    previewRef.current = item;
    if (fullscreen) openFullscreen();
    else setFull(false);
    setTracks(false);
    const token = ++loadToken.current;
    p.settings = { ...savedRef.current.settings };
    void getEpg(item);
    await p.open(item, position >= policy.resumeMinimumSeconds ? position : 0);
    if (token !== loadToken.current) return;
    if (p.status.state === "playing") record();
  }
  function offerResume(item: Item, position?: number, rows = episodes) {
    if (item.kind !== "vod" && item.kind !== "episode") return false;
    const watched = history.find((entry) => itemKey(entry.item) === itemKey(item));
    const savedPosition = position ?? watched?.position ?? 0;
    if (!Number.isFinite(savedPosition) || savedPosition < policy.resumeMinimumSeconds ||
        (watched?.duration && watched.duration - savedPosition <= policy.resumeEndMarginSeconds)) {
      return false;
    }
    setResume({ item, position: savedPosition, duration: watched?.duration || 0, next: item.kind === "episode" ? episodeAfter(rows, item) : undefined });
    return true;
  }
  const playDirect = (item: Item, position: number, untracked = false) =>
    void start(item, true, position, untracked);
  const playTitle = (item: Item, position?: number) => {
    if (!offerResume(item, position)) void start(item, true);
  };
  async function continueWatching(item: Item, position: number) {
    const request = ++continueRequest.current, playing = loadToken.current;
    const watched = history.find(h => itemKey(h.item)===itemKey(item));
    if(watched && position > 0 && watched.duration > 0 && watched.duration-position <= policy.resumeEndMarginSeconds) {
      if(item.kind==='episode' && item.seriesId) {
        const series=catalog.series.find(s=>s.id===item.seriesId);
        if(series) {
          try {
            const gen=generation.current;
            const rows=detailCache.current.get(itemKey(series))?.episodes || await providerRef.current?.episodes(series) || [];
            if(gen!==generation.current || request!==continueRequest.current || playing!==loadToken.current)return;
            const target=resumeEpisode(rows,[{...watched,position}]);
            if(target){await start(target.item,true,target.position);return;}
          } catch {setMessage(t('Die nächste Folge konnte nicht geladen werden. Bitte erneut versuchen.', 'The next episode could not be loaded. Please try again.'));return;}
        }
      }
      position=0;
    }
    await start(item,true,position);
  }
  const externalTitle = view !== "vod" && view !== "series" && (detail?.kind === "vod" || detail?.kind === "series") ? detail : null;
  const externalTitlePanel = useRef<HTMLElement>(null);
  const externalTitleOrigin = useRef<HTMLElement | null>(null);
  const externalTitleKey = externalTitle ? itemKey(externalTitle) : null;
  const cinemaTitle = cinema ? (view === "vod" || view === "series" ? selectedTitle : externalTitle) : null;
  const cinemaPage = cinema && !["live", "settings", "history", "sport"].includes(view) && !(cinemaGrid && (view === "vod" || view === "series"));
  const openCinema = (item: Item) => {
    if (view === "vod" || view === "series") setSelectedTitle(item);
    void openDetail(item);
  };
  const closeCinemaTitle = () => {
    const previous = cinemaTrail.current.pop();
    if (previous) { openCinema(previous); return; }
    detailRequest.current++;
    setSelectedTitle(null);
    setDetail(null);
    setEpisodes([]);
    const key = cinemaTitle && itemKey(cinemaTitle);
    requestAnimationFrame(() => {
      if (!focusStage()) [...document.querySelectorAll<HTMLElement>(".catalog-poster")]
        .find((element) => element.dataset.focusKey === key)?.focus({preventScroll: true});
    });
  };
  /** Plays a series from the episode that is due. One that was begun asks first. */
  const playSeries = async (item: Item) => {
    const request = ++continueRequest.current, playing = loadToken.current;
    const detailAtStart = detailRequest.current;
    const current = () => request === continueRequest.current && playing === loadToken.current &&
      detailAtStart === detailRequest.current;
    try {
      const rows = await providerRef.current?.episodes(item) || [];
      if (!current()) return;
      const target = resumeEpisode(rows, history);
      if (!target) openCinema(item);
      else if (!offerResume(target.item, target.position, rows)) await start(target.item, true);
    } catch { if (current()) openCinema(item); }
  };
  useLayoutEffect(() => {
    const panel = externalTitlePanel.current;
    if (!externalTitleKey || full || !panel || resume) return;
    const active = document.activeElement;
    if (active && panel.contains(active) && active !== panel.querySelector(".menu-back")) return;
    const control = panel.querySelector<HTMLElement>("button.primary:not(:disabled)") ||
      panel.querySelector<HTMLElement>(".menu-back");
    control?.focus({preventScroll: true});
  }, [externalTitleKey, episodes, full, resume]);
  const externalTitleOriginKey = useRef<string | null>(null);
  const closeExternalTitle = () => {
    const origin = externalTitleOrigin.current;
    const key = externalTitleOriginKey.current;
    externalTitleOrigin.current = null;
    externalTitleOriginKey.current = null;
    detailRequest.current++;
    setDetail(null);
    setEpisodes([]);
    requestAnimationFrame(() => {
      const byKey = key
        ? Array.from(document.querySelectorAll<HTMLElement>(".personal-main [data-focus-key], .shell [data-focus-key]"))
            .find((el) => el.dataset.focusKey === key)
        : undefined;
      if (byKey) byKey.focus({preventScroll: true});
      else if (origin?.isConnected) origin.focus({preventScroll: true});
    });
  };
  async function openDetail(item: Item, promptForResume = false, retry = false) {
    if (!retry && view !== "vod" && view !== "series") {
      const focus = document.activeElement;
      externalTitleOrigin.current = focus instanceof HTMLElement ? focus : null;
      externalTitleOriginKey.current = itemKey(item);
    }
    const token = ++detailRequest.current,
      gen = generation.current,
      key = itemKey(item),
      cached = detailCache.current.get(key);
    detailRef.current = item;
    setDetail(cached?.item || item);
    setEpisodes(cached ? [...cached.episodes] : []);
    if (item.kind === "series") setEpisodeLoad(cached ? "ready" : "loading");
    function offerSeriesResume(rows: Item[]) {
      if (promptForResume && item.kind === "series") {
        const target = resumeEpisode(rows, history);
        if (target) offerResume(target.item, target.position, rows);
      }
    }
    if (promptForResume && item.kind === "vod") offerResume(item);
    if (cached) {
      offerSeriesResume(cached.episodes);
      return;
    }
    try {
      const rows =
        item.kind === "series"
          ? (await providerRef.current?.episodes(item)) || []
          : [];
      const description =
        item.kind === "vod"
          ? (await providerRef.current?.details(item)) || item.description
          : item.description;
      if (gen !== generation.current) return;
      const value = { item: { ...item, description }, episodes: rows };
      if (detailCache.current.size >= 64)
        detailCache.current.delete(detailCache.current.keys().next().value!);
      detailCache.current.set(key, value);
      if (token === detailRequest.current) {
        setDetail(value.item);
        setEpisodes(rows);
        if (item.kind === "series") setEpisodeLoad("ready");
        offerSeriesResume(rows);
      }
    } catch (e) {
      if (token !== detailRequest.current) return;
      if (item.kind === "series") setEpisodeLoad("failed");
      else setMessage((e as Error).message);
    }
  }
  const pendingViewFocus = useRef<View | null>(null);
  const go = (next: View) => {
    if (next === view || (next === "history" && !saved.settings.watchHistory)) return;
    if (view === "settings") { setSettingsSection(null); setSettingsDraft(null); profilesFromHome.current = false; }
    const scroll = [
      ...document.querySelectorAll<HTMLElement>(
        ".shell main, .shell .category-list, .shell .channel-list, .shell .catalog-title-list, .shell .catalog-detail-scroll",
      ),
    ].map((e) => e.scrollTop);
    memories.current[view] = {
      category,
      query,
      detail: selectedTitle || detail,
      episodes,
      episodeLoad,
      scroll,
    };
    stop();
    detailRequest.current++;
    cinemaTrail.current = [];
    setCinemaGrid(false);
    const memory = memories.current[next];
    pendingViewFocus.current = next;
    setView(next);
    const previousCategory = memory?.category === "continue" && !saved.settings.watchHistory ? undefined : memory?.category;
    setCategory(previousCategory && (classic || !["recent", "continue"].includes(previousCategory)) ? previousCategory : "all");
    setQuery(memory?.query || "");
    setSelectedTitle(memory?.detail || null);
    setDetail(memory?.detail || null);
    setEpisodes(memory?.episodes || []);
    setEpisodeLoad(memory?.episodeLoad || "loading");
  };
  useLayoutEffect(() => {
    if (pendingViewFocus.current !== view) return;
    pendingViewFocus.current = null;
    if (cinemaPage) { if (view !== "search") focusStage(); return; }
    const entrySelector = {
      live: ".category-list",
      vod: ".category-list",
      series: ".category-list",
      settings: ".settings-sections",
      history: ".kind-tabs",
      sport: ".kind-tabs",
      favorites: ".kind-tabs",
      search: ".header-search"
    }[view as Exclude<View, "home">];
    if (entrySelector) {
      const entry = document.querySelector(`.shell[data-focus-scope="${view}"] ${entrySelector}`);
      // A list opens on the category whose titles it shows.
      const options = view === "settings" && !entry && document.querySelector(".settings-options");
      if (options) firstSetting(options)?.focus({preventScroll:true});
      if (entry) (entry.querySelector<HTMLElement>(".category-list .selected") || focusables(entry)[0])?.focus({preventScroll:true});
    }
  }, [view]);
  const importCloudProfiles = (profiles:Profile[]) => {
    const merged=mergeCloudProfiles(savedRef.current.profiles,profiles);
    const next={...savedRef.current,profiles:merged.profiles};
    save(next);
    savedRef.current=next;setSaved(next);
    return merged.added;
  };
  const closeCatalogDetail = () => {
    if (!selectedTitle || (view !== "vod" && view !== "series")) return false;
    const key = itemKey(selectedTitle);
    const origin = catalogOrigin.current;
    catalogOrigin.current = null;
    restoringPosterFocus.current = true;
    detailRequest.current++;
    setSelectedTitle(null);
    setDetail(null);
    setEpisodes([]);
    requestAnimationFrame(() => {
      const shell = document.querySelector(`.shell[data-focus-scope="${view}"]`);
      if (!shell) {
        restoringPosterFocus.current = false;
        return;
      }
      if (origin) {
        for (const [selector, top] of [
          [".catalog-title-list", origin.titleTop], [".category-list", origin.categoryTop],
        ] as const) {
          const pane = shell.querySelector<HTMLElement>(selector);
          if (!pane) continue;
          cancelScroll(pane);
          pane.scrollTop = top;
          pane.dispatchEvent(new Event("scroll"));
        }
      }
      requestAnimationFrame(() => {
        try {
          Array.from(shell.querySelectorAll<HTMLElement>(".catalog-poster"))
            .find((element) => element.dataset.focusKey === key)?.focus({preventScroll: true});
        } finally {
          restoringPosterFocus.current = false;
        }
      });
    });
    return true;
  };
  // Auf LG führt Zurück auf der Startseite direkt zum Home-Bildschirm (LG-Pflicht), sonst fragt die App nach.
  const askExit = () => {
    if (!webosTv()) {
      setExit(true);
      return;
    }
    record();
    playerRef.current?.stop();
    webosHome();
  };
  const sportBack = useRef<(() => boolean) | null>(null);
  const back = () => {
    if (removeConfirmRef.current) {
      cancelRemoveProfile();
      return;
    }
    if(parental.open){parental.close();return;}
    if (tracksRef.current) {
      setTracks(false);
      return;
    }
    if (playerOptionsRef.current) {
      setPlayerOptions(false);
      document.querySelector<HTMLElement>(".player-options-toggle")?.focus();
      return;
    }
    if (resumeRef.current) {
      setResume(null);
      return;
    }
    if (exitRef.current) {
      setExit(false);
      return;
    }
    if (fullRef.current && !document.querySelector(".modal")) {
      leavePlayer();
      return;
    }
    if (previewRef.current && view !== "live") {
      stop();
      return;
    }
    if (editing) {
      setEditing(false);
      if (session) requestAnimationFrame(() => document.querySelector<HTMLElement>(".profile-add")?.focus());
      return;
    }
    if (cinemaTitle) { closeCinemaTitle(); return; }
    if (externalTitle) { closeExternalTitle(); return; }
    if (view === "settings" && closeSettingsSection()) return;
    if (view === "sport" && sportBack.current?.()) return;
    if (closeCatalogDetail()) return;
    if (cinema) {
      if (cinemaGrid && (view === "vod" || view === "series")) {
        setCinemaGrid(false);
        requestAnimationFrame(() => focusStage());
      } else if (!document.activeElement?.closest(".cinema-nav")) focusNavigation();
      else if (view === "home") askExit();
      else {
        go("home");
        requestAnimationFrame(focusNavigation);
      }
      return;
    }
    if (classic) {
      if (view === "home") askExit();
      else {
        const from = view;
        go("home");
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`.classic-dashboard button[data-focus-key="${from}"]`)?.focus());
      }
      return;
    }
    if (!document.activeElement?.closest(".navigation")) {
      focusNavigation();
      return;
    }
    askExit();
  };
  const goShortcut = (next: View) => {
    go(next);
    if (next === "home") requestAnimationFrame(() => {
      if (cinema) focusStage();
      else document.querySelector<HTMLElement>(classic ? ".classic-primary button" : '.navigation [data-focus-key="home"]')?.focus();
    });
  };
  const stepLive = (delta: number) => {
    const list = view === "live" ? filteredLive : catalog.live;
    if (!list.length) return;
    const index = list.findIndex((item) => item.id === previewRef.current?.id);
    const next = index < 0 ? (delta < 0 ? list.length - 1 : 0) : (index + delta + list.length) % list.length;
    void start(list[next], fullRef.current);
  };
  const applyPlayerAspect = (value: Settings["aspect"]) => {
    const changed = savedRef.current.settings.aspect !== value;
    setting("aspect", value);
    playerRef.current?.setAspect(value);
    if (changed) {
      clearTimeout(aspectNoticeTimer.current);
      setAspectNotice({value});
      aspectNoticeTimer.current = setTimeout(() => setAspectNotice(null), 1000);
    }
    showControls();
  };
  const cycleLiveAspect = () => {
    const aspect = savedRef.current.settings.aspect;
    applyPlayerAspect(aspect === "fill" ? "fit" : aspect === "fit" ? "stretch" : "fill");
  };
  keyHandler.current = (e: KeyboardEvent) => {
    const code = e.keyCode;
    if (!licenseClient.state.allowed) {
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        moveFocus(e.key, document.querySelector('[data-license-gate]') || document);
      }
      // Do not navigate the hidden catalogue or start playback behind the gate.
      if (isBackKey(e)) e.preventDefault();
      return;
    }
    if (multiview && !parental.open) {
      multiviewKeys.current?.(e);
      return;
    }
    if (isBackKey(e)) {
      e.preventDefault();
      back();
      return;
    }
    const livePlayer = fullRef.current && previewRef.current?.kind === "live";
    const ok = e.key === "Enter" || code === 13;
    if (ok && e.repeat && (livePlayer || view === "live") && !document.querySelector(".modal")) {
      e.preventDefault();
      return;
    }
    if (livePlayer && ok && !tracksRef.current && !playerOptionsRef.current && !parental.open
      && !document.querySelector(".modal")) {
      e.preventDefault();
      leavePlayer(true, true);
      return;
    }
    const editingText = (e.target as HTMLElement | null)?.matches(
      'input:not([type="checkbox"]):not([type="radio"]),textarea,[contenteditable="true"]',
    );
    const browsingCatalog = !cinemaPage && !fullRef.current && !selectedTitle && (view === "vod" || view === "series");
    if (code >= 403 && code <= 406) {
      e.preventDefault();
      if (e.repeat) return;
      if (!session || editingText || tracksRef.current || parental.open || document.querySelector(".modal")) return;
      if (code === 403) {
        manageParental();
      } else if (code === 404) {
        if (livePlayer) leavePlayer(true, true);
        else if (view === "live" && fullRef.current) leavePlayer();
        else if (view === "live") {
          const category = document.querySelector<HTMLElement>(".live-shell .category-list button.selected")
            || document.querySelector<HTMLElement>(".live-shell .category-list button");
          category?.focus();
        } else if (browsingCatalog) document.querySelector<HTMLElement>(".header-search-field")?.focus({preventScroll:true});
        else goShortcut(cinemaPage ? "search" : "live");
      } else if (code === 405) {
        const key = document.activeElement?.closest<HTMLElement>("[data-focus-key]")?.dataset.focusKey?.replace(/^feature:/, "");
        const matches = (i: Item) => key === itemKey(i);
        const item = fullRef.current ? previewRef.current
          : (key ? catalog.live.find(matches) || catalog.vod.find(matches) ||
            catalog.series.find(matches) || episodes.find(matches) ||
            history.find(h => matches(h.item))?.item || favorites.find(matches) : undefined) ||
            (view === "live" ? previewRef.current : cinemaTitle || selectedTitle);
        if (item) {
          toggleFavorite(item);
          if (fullRef.current) showControls();
        }
      } else if (livePlayer) {
        cycleLiveAspect();
      } else if (fullRef.current) {
        showControls();
        setPlayerOptions(!playerOptionsRef.current);
      } else if (browsingCatalog) {
        document.querySelector<HTMLButtonElement>(".catalog-sort")?.click();
      } else if (view === "live") {
        if (previewRef.current?.kind === "live") openFullscreen();
      } else {
        goShortcut("settings");
      }
      return;
    }
    if (livePlayer && isInfoKey(e) && !tracksRef.current && !playerOptionsRef.current && !parental.open && !document.querySelector(".modal")) {
      e.preventDefault();
      if (!e.repeat) {
        showControls();
        playerRef.current?.refreshTracks();
        setTracks(true);
      }
      return;
    }
    if ((livePlayer || view === "live") && !tracksRef.current && !playerOptionsRef.current && !parental.open
      && !document.querySelector(".modal") && !editingText
      && (e.key === "0" || e.code === "Numpad0" || code === 48 || code === 96)) {
      e.preventDefault();
      if (e.repeat) return;
      const item = previousLive.current || (!previewRef.current ? latestLive.current : null);
      if (item && item.id !== previewRef.current?.id) {
        showControls();
        void start(item, livePlayer);
      }
      return;
    }
    if (livePlayer && !tracksRef.current && !playerOptionsRef.current && !parental.open
      && !document.querySelector(".modal") && e.key.startsWith("Arrow")) {
      e.preventDefault();
      showControls();
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        stepLive(e.key === "ArrowUp" ? 1 : -1);
      }
      return;
    }
    if (fullRef.current && previewRef.current?.kind !== "live" && !tracksRef.current && !playerOptionsRef.current && !document.querySelector(".modal")) {
      if (!controlsRef.current) playerMenuNavigation.current = false;
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        if (!playerMenuNavigation.current) {
          e.preventDefault();
          playerMenuNavigation.current = true;
          showControls();
          focusPlayToggle();
          return;
        }
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !playerMenuNavigation.current) {
        e.preventDefault();
        safe(() => playerRef.current?.seek(e.key === "ArrowLeft" ? -policy.seekStepSeconds : policy.seekStepSeconds));
        showControls();
        return;
      }
    }
    if (fullRef.current) {
      const hidden = !controlsRef.current;
      showControls();
      if (hidden && (e.key === "Enter" || e.key.startsWith("Arrow"))) {
        e.preventDefault();
        focusPlayToggle();
        return;
      }
    }
    if ([10252, 415, 19, 413, 417, 412, 427, 428].includes(code)) {
      e.preventDefault();
      const p = playerRef.current;
      if (code === 413) leavePlayer(false);
      else if (code === 417 || code === 412) {
        if (previewRef.current?.kind !== "live") {
          safe(() => p?.seek(code === 417 ? policy.seekStepSeconds : -policy.seekStepSeconds));
        }
      }
      else if (code === 427 || code === 428) {
        const list = view === "live" ? filteredLive : catalog.live;
        const index = list.findIndex((i) => i.id === previewRef.current?.id);
        if (list.length)
          void start(
            list[(index + (code === 427 ? 1 : -1) + list.length) % list.length],
            fullRef.current,
          );
      } else if (code === 415) {
        if (p?.status.state === "paused") p.toggle();
      } else if (code === 19) {
        if (p?.status.state === "playing") p.toggle();
      } else p?.toggle();
      return;
    }
    const target = e.target as HTMLElement;
    if (
      target.matches('textarea,input:not([type="checkbox"]):not([type="radio"])') &&
      !(target as HTMLInputElement).readOnly &&
      (e.key === "ArrowLeft" || e.key === "ArrowRight")
    )
      return;
    if (target.matches("select")) return;
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      moveFocus(
        e.key,
        [...document.querySelectorAll(".modal")].pop() ||
          document.querySelector(".player-options") ||
          document.querySelector(".fullscreen") ||
          document,
      );
    }
  };
  useEffect(() => {
    registerKeys();
    resizeCanvas();
    const p = new Player(
      { ...savedRef.current.settings },
      () => repaint((v) => v + 1),
      () => surface.current,
      // Only the control bar shows the time. Do not render the app behind a film each second.
      () => { if (controlsRef.current) repaint((v) => v + 1); },
    );
    playerRef.current = p;
    const key = (e: KeyboardEvent) => keyHandler.current(e),
      resize = () => {
        resizeCanvas();
        repaint((v) => v + 1);
      },
      visibility = () => {
        if (document.hidden) record();
        p.visibility(document.hidden);
      };
    document.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    window.visualViewport?.addEventListener("resize", resize);
    let pointerControl: Element | null = null;
    const pointerDown = (e: PointerEvent) => {
      pointerControl = (e.target as Element).closest("button,input,select,textarea,[tabindex]");
    };
    const pointerUp = () => { pointerControl = null; };
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointerup", pointerUp, true);
    document.addEventListener("pointercancel", pointerUp, true);
    const focus = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (target !== pointerControl && !restoringPosterFocus.current &&
          target.closest(".shell") && !target.closest(".catalog-details"))
        setNavCollapsed(!target.closest(".navigation"));
      rememberFocus(target);
      if (target !== pointerControl && !restoringPosterFocus.current) scrollFocused(target);
    };
    document.addEventListener("focusin", focus);
    document.addEventListener("visibilitychange", visibility);
    const timer = setInterval(() => {
      if (p.status.state === "playing") record();
    }, 15000);
    setTimeout(() => {
      const current = licenseClient.state;
      if ((current.allowed || (current.ready && !current.busy)) && document.activeElement === document.body)
        focusables()[0]?.focus();
    }, 80);
    return () => {
      clearInterval(timer);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("pointerup", pointerUp, true);
      document.removeEventListener("pointercancel", pointerUp, true);
      document.removeEventListener("visibilitychange", visibility);
      stopNavCloseTimer();
      p.dispose();
    };
  }, []);
  useEffect(() => {
    const nodes = [
      ...document.querySelectorAll<HTMLElement>(
        ".shell main, .shell .category-list, .shell .channel-list, .shell .catalog-title-list, .shell .catalog-detail-scroll",
      ),
    ];
    const positions = memories.current[view]?.scroll || [];
    nodes.forEach((e, i) => {
      e.scrollTop = positions[i] || 0;
      e.dispatchEvent(new Event("scroll"));
    });
    const root = document.getElementById("app");
    if (root) root.scrollTop = 0;
  }, [view, session?.id]);
  useLayoutEffect(() => applyColours(saved.settings), [saved.settings.theme, saved.settings.interfaceLayout]);
  useEffect(() => {
    if (providerRef.current) providerRef.current.settings = saved.settings;
  }, [saved.settings]);
  useEffect(() => {
    const id = setTimeout(() => {
      if (restoringPosterFocus.current || (!license.allowed && (!license.ready || license.busy))) return;
      const root =
        [...document.querySelectorAll(".modal")].pop() ||
        document.querySelector(".fullscreen") ||
        document.getElementById("app")!;
      if (!root.contains(document.activeElement)) {
        if (root instanceof HTMLElement && root.classList.contains("live-player")) root.focus({preventScroll: true});
        else if (!session && !editing && !removeConfirm && saved.profiles.length > 0) {
          const preferred = saved.activeProfile
            ? document.querySelector<HTMLElement>(`.welcome .profile-list [data-profile-select="${saved.activeProfile}"]`)
            : null;
          (preferred || document.querySelector<HTMLElement>(".welcome .profile-list button") || focusables(root)[0])?.focus({preventScroll: true});
        } else if (root.id !== "app" || !focusStage())
          (root.querySelector<HTMLElement>(".movie-play:not(:disabled)") ?? focusables(root)[0])?.focus();
      }
    }, 50);
    return () => clearTimeout(id);
  }, [view, !!session, editing, !!removeConfirm, !!detail, !!resume, tracks, exit, full, license.ready, license.allowed, license.busy]);
  const startupProfileHandled = useRef(false);
  useEffect(() => {
    if (!license.allowed || startupProfileHandled.current) return;
    startupProfileHandled.current = true;
    const profile = startupProfile(savedRef.current);
    if (profile) void login(profile, true);
  }, [license.allowed]);
  const surface = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    playerRef.current?.position();
  });
  const selectLiveCategory = (id: string) => {
    setQuery("");
    setCategory(id);
  };
  const liveFavorites = category === "favorites" ? favoriteKeys : null;
  const filteredLive = useMemo(
    () => {
      const normalizedQuery = query.toLocaleLowerCase();
      return catalog.live.filter(
        (i) =>
          (normalizedQuery.length > 0 || (category === "all" || category === "favorites"
            ? category !== "favorites" || liveFavorites?.has(itemKey(i))
            : i.category === category)) &&
          i.name.toLocaleLowerCase().includes(normalizedQuery),
      );
    },
    [catalog.live, category, query, liveFavorites],
  );
  const returnChannel = !full && view === "live" && playerReturn.current?.kind === "live"
    ? filteredLive.findIndex(i => i.id === playerReturn.current?.id)
    : -1;
  useLayoutEffect(() => {
    if (full || !playerReturn.current) return;
    const item = playerReturn.current;
    const origin = playerOrigin.current;
    const random = returnFromRandom.current;
    returnFromRandom.current = false;
    playerReturn.current = null;
    playerOrigin.current = null;
    if (returnChannel >= 0) return;
    const key = itemKey(item);
    const series = item.seriesId ? `series:${item.seriesId}` : null;
    const targets = [...document.querySelectorAll<HTMLElement>(".shell [data-focus-key]")]
      .filter((element) => getComputedStyle(element).visibility === "visible");
    // The same title can stand in several rows. Go back to the card itself.
    if (cinemaPage) {
      if (origin?.isConnected) origin.focus({preventScroll: true});
      if (document.activeElement !== origin) focusStage();
      return;
    }
    const target = (random && origin?.isConnected ? origin : null) ||
      targets.find(el => el.dataset.focusKey === key) ||
      targets.find(el => el.dataset.focusKey === series) ||
      (origin?.isConnected ? origin : null);
    target?.focus({ preventScroll: true });
  }, [full]);
  const p = playerRef.current,
    status = p?.status;
  const trailer = !!preview?.id.startsWith(TRAILER);
  useEffect(() => { if (trailer && status?.state === "ended") leavePlayer(); }, [trailer, status?.state]);
  useLayoutEffect(() => {
    if (view !== "home" || !session || busy || full || externalTitle) return;
    const active = document.activeElement;
    if (cinema) {
      if (active === document.body) focusStage();
    } else if (classic) {
      if (!active?.closest(".classic-dashboard")) {
        document.querySelector<HTMLElement>(".classic-primary button")?.focus({preventScroll: true});
      }
    } else if (active === document.body || active?.closest(".header-search")) {
      const content = document.querySelector(".home-primary");
      const firstAction = (content && focusables(content)[0]) ||
        document.querySelector<HTMLElement>('.navigation [data-focus-key="home"]');
      firstAction?.focus({preventScroll: true});
    }
  }, [classic, view, session, busy, full, externalTitle]);
  useEffect(() => () => clearTimeout(aspectNoticeTimer.current), []);
  useEffect(() => {
    showControls();
    if (!full) {
      clearTimeout(aspectNoticeTimer.current);
      setAspectNotice(null);
      setPlayerOptions(false);
      return;
    }
    const timer = setInterval(() => {
      if (
        controlsRef.current &&
        Date.now() - lastInteraction.current > policy.controlsHideMs &&
        !tracksRef.current &&
        !playerOptionsRef.current &&
        playerRef.current?.status.state === "playing" &&
        !document.querySelector(".modal")
      ) {
        playerMenuNavigation.current = false;
        setControlsVisible(false);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [full]);
  useEffect(() => {
    if (playerOptions) {
      const popup = document.querySelector(".player-options");
      (popup?.querySelector<HTMLElement>('button[aria-pressed="true"]') ??
        popup?.querySelector<HTMLElement>("button"))?.focus();
    }
  }, [playerOptions]);
  const resumeRows = useMemo(() => resumeHistory(history), [history]);
  const liveCategoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (classic) for (const item of catalog.live) counts.set(item.category, (counts.get(item.category) || 0) + 1);
    return counts;
  }, [classic, catalog.live]);
  const previewPrograms = preview ? epg[preview.id] || [] : [];
  const [now, next] = currentNext(previewPrograms);
  const [following, setFollowing] = useState<{source: string; item: Item} | null>(null);
  useEffect(() => {
    if (!full || preview?.kind !== "episode" || !preview.seriesId) return;
    const key = itemKey(preview);
    const series = catalog.series.find((entry) => entry.id === preview.seriesId);
    if (!series) return;
    const order = (left: Item, right: Item) => (left.season || 0) - (right.season || 0) ||
      (left.episode || 0) - (right.episode || 0) || left.id.localeCompare(right.id);
    let active = true;
    const cached = detailCache.current.get(itemKey(series));
    void Promise.resolve(cached?.episodes || providerRef.current?.episodes(series) || []).then((rows) => {
      if (!active) return;
      const list = [...rows].sort(order);
      const index = list.findIndex((episode) => itemKey(episode) === key);
      const item = index >= 0 ? list[index + 1] : undefined;
      setFollowing(item ? {source: key, item} : null);
    }).catch(() => { if (active) setFollowing(null); });
    return () => { active = false; };
  }, [full, preview, catalog.series]);
  const playToggle = () => <button class="primary player-play-toggle" onClick={() => p?.toggle()}
    aria-label={status?.state === "paused" ? t("Abspielen", "Play") : t("Pause", "Pause")}>
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor">
      {status?.state === "paused" ? <path d="M7 4l13 8-13 8z" /> : <path d="M6 4h4v16H6zm8 0h4v16h-4z" />}
    </svg>
  </button>;
  const favoriteRows = favorites.filter((i) => i.kind === "live");
  const cinemaContext = useMemo<CinemaContext>(() => {
    const watched = new Map(history.map((entry) => [itemKey(entry.item), entry]));
    return {
      load: async (item) => await providerRef.current?.titleInfo(item) ?? null,
      subject: (item) => favoriteTarget(item),
      progress: (item) => {
        const entry = watched.get(itemKey(item));
        return entry && entry.duration > 0 ? Math.min(1, entry.position / entry.duration) : 0;
      },
      program: (item) => currentNext(epg[item.id] || [])[0],
      loadProgram: (item) => void getEpg(item),
      time: (seconds) => clock(seconds, saved.settings.clockFormat),
    };
  }, [history, seriesById, epg, saved.settings.clockFormat]);
  const cinemaView = cinemaPage && view !== "favorites" ? view === "vod" || view === "series" ? view : "home" : null;
  const charts = useCharts(!!cinemaView);
  const cinemaSections = useMemo(() => cinemaView ? cinemaRows({
    page: cinemaView, catalog, history: resumeRows, favorites, liveFavorites: favorites.filter((item) => item.kind === "live"),
    locked: (item) => parental.locked(pid, item), charts, language: saved.settings.language,
  }) : [], [charts, parental.policy, cinemaView, catalog, resumeRows, favorites, saved.settings.language]);
  const openLive = useMemo(() => view === "sport" ? catalog.live.filter((item) => !parental.locked(pid, item)) : EMPTY_ITEMS,
    [view === "sport", catalog.live, parental.policy, pid]);
  const cinemaFeature = useMemo(() => cinemaView ? featuredItem(cinemaView, catalog, (item) => parental.locked(pid, item)) : null, [parental.policy, cinemaView, catalog]);
  const cinemaList = useMemo<CinemaRow[]>(() => cinemaPage && view === "favorites" ? ([
    { id: "continue", title: t("Weiterschauen", "Continue watching"), kind: "poster", play: true,
      items: resumeRows.filter(({item}) => item.kind === "vod" || item.kind === "episode").map(({item}) => item) },
    { id: "vod", title: t("Filme", "Movies"), kind: "poster", items: favorites.filter((item) => item.kind === "vod") },
    { id: "series", title: t("Serien", "Series"), kind: "poster", items: favorites.filter((item) => item.kind === "series") },
    { id: "live", title: t("Sender", "Channels"), kind: "wide", items: favorites.filter((item) => item.kind === "live") },
  ] as CinemaRow[]).filter((row) => row.items.length) : [], [cinemaPage, view, favorites, resumeRows, saved.settings.language]);
  const cinemaRelated = useMemo(() => cinemaTitle ? catalog[cinemaTitle.kind === "series" ? "series" : "vod"]
    .filter((item) => item.category === cinemaTitle.category && item.id !== cinemaTitle.id).slice(0, 30) : [], [cinemaTitle?.id, catalog]);
  const openCard = (item: Item, row: CinemaRow) => {
    if (item.kind === "live") void start(item, true);
    else if (row.play || item.kind === "episode")
      void continueWatching(item, history.find((entry) => itemKey(entry.item) === itemKey(item))?.position || 0);
    else openCinema(item);
  };
  const openCategory = (id: string) => {
    setCategory(id);
    setCinemaGrid(true);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".category-list .selected")?.focus({preventScroll: true}));
  };
  const personalQuery = query.trim().toLocaleLowerCase();
  const matchesPersonalQuery = (item: Item) => favoriteTarget(item).name.toLocaleLowerCase().includes(personalQuery);
  const matchesPersonalKind = (item: Item, kind: string) =>
    item.kind === kind || (kind === "series" && item.kind === "episode");
  const visibleHistory = useMemo(() => view === "history" ? resumeRows.filter(({item}) =>
    matchesPersonalQuery(item) && matchesPersonalKind(item, historyKind)) : [],
  [view, resumeRows, personalQuery, historyKind, seriesById]);
  const visibleFavorites = useMemo(() => view === "favorites" ? favorites.filter((item) =>
    matchesPersonalQuery(item) && matchesPersonalKind(item, favoriteKind)) : [],
  [view, favorites, personalQuery, favoriteKind]);
  const searchResults = useMemo(() => {
    if (view !== "search" || personalQuery.length < 2) return [];
    const results: Item[] = [];
    for (const list of [catalog.live, catalog.vod, catalog.series]) {
      for (const item of list) {
        if (item.name.toLocaleLowerCase().includes(personalQuery)) {
          results.push(item);
          if (results.length >= 120) return results;
        }
      }
    }
    return results;
  }, [view, catalog.live, catalog.vod, catalog.series, personalQuery]);
  useEffect(() => {
    if (view === "home")
      favoriteRows.slice(0, 20).forEach((i) => void getEpg(i));
  }, [view, session, catalog]);
  const info = (item: Item) => currentNext(epg[item.id] || []);
  const channelRow = (item: Item) => (
    <button
      class={`channel ${preview?.id === item.id ? "selected" : ""}`}
      onClick={() => void start(item)}
      data-channel={item.id}
      data-focus-key={itemKey(item)}
      data-favorite={isFavorite(item)}
    >
      {classic && <span class="channel-number">{item.number || ""}</span>}
      <Logo item={item} />
      <span class="channel-copy">
        <strong>{item.name}</strong>
        <span class="epg-pair">
          <small>{t("Jetzt", "Now")}: {info(item)[0]?.title || t("Keine Programmdaten", "No programme data")}</small>
          <small>{t("Danach", "Next")}: {info(item)[1]?.title || t("Keine Programmdaten", "No programme data")}</small>
        </span>
      </span>
      <FavoriteMark marked={isFavorite(item)} />
    </button>
  );
  const card = (item: Item, continuing = false, gridIndex?: number) => (
    <button
      key={itemKey(item)}
      data-grid-index={gridIndex}
      class={`media-card ${item.kind === "live" ? "live-card" : ""}`}
      data-focus-key={itemKey(item)}
      onClick={() =>
        continuing
          ? void start(
              item,
              true,
              history.find((h) => itemKey(h.item) === itemKey(item))
                ?.position || 0,
            )
          : item.kind === "live"
            ? void start(item, true)
            : item.kind === "episode" ? playTitle(item) : void openDetail(item, true)
      }
    >
      <Logo item={item} large />
      <strong>{favoriteTarget(item).name}</strong>
      {item.kind === "live" && (
        <small>{info(item)[0]?.title || t("Live-TV", "Live TV")}</small>
      )}
    </button>
  );
  const section = (title: string, items: Item[], continuing = false) =>
    items.length > 0 && (
      <HomeRail
        key={title}
        id={`${saved.activeProfile}:${title}`}
        title={title}
        items={items}
        card={(item) => card(item, continuing)}
      />
    );
  const checkUpdates = async (restore = false, automatic = false, ref?: string) => {
    if (DADO_AMAZON_STORE) return false;
    if (updateReady) return false;
    if (updateInProgress.current) return true;
    updateInProgress.current = true;
    setCheckingUpdate(true);
    if (!automatic) setUpdate(t("Version wird geprüft …", "Checking version …"));
    try {
      const acceptBeta = () => savedRef.current.settings.betaUpdates;
      const result = restore ? (await restorePrevious(acceptBeta) ? 'ready' : 'no-backup') :
        await stageUpdate(automatic, ref, () => savedRef.current.settings.automaticUpdates, acceptBeta);
      if (result === 'ready') {
        setUpdateReady(true);
        setUpdate(t('Version geprüft. Neustart, sobald keine Wiedergabe läuft.', 'Version verified. Restarting once playback is idle.'));
      } else if (result === 'reinstall') {
        setUpdate(googleTv()
          ? t('Installiere die neue Google-TV-APK von GitHub.', 'Install the new Google TV APK from GitHub.')
          : webosTv()
            ? t('Installiere das neue LG-TV-IPK von GitHub.', 'Install the new LG TV IPK from GitHub.')
            : t('Diese Version benötigt ein neues signiertes TV-Paket vom PC.', 'This version requires a new signed TV package installed from a PC.'));
      } else if (!automatic) {
        setUpdate(result === 'current' ? t('Du verwendest die aktuelle Version.', 'You are using the current version.') :
          result === 'no-backup' ? t('Keine frühere Version auf diesem TV verfügbar.', 'No previous version is available on this TV.') :
          result === 'blocked' ? t('Dieses Update wurde nach einem Startfehler zurückgesetzt.', 'This update was rolled back after a startup error.') :
          t('Der öffentliche Update-Kanal ist derzeit nicht erreichbar.', 'The public update channel is currently unavailable.'));
      }
      return result === 'unavailable';
    } catch {
      if (!automatic) setUpdate(t('Die Version konnte nicht sicher geladen werden.', 'The version could not be downloaded safely.'));
      return true;
    } finally {
      updateInProgress.current = false;
      setCheckingUpdate(false);
    }
  };
  useEffect(() => {
    if (DADO_AMAZON_STORE) return;
    const retryDelays = [3000, 15000];
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let checking = false;
    const run = async () => {
      if (stopped || checking || !savedRef.current.settings.automaticUpdates) return;
      clearTimeout(timer);
      checking = true;
      const retry = await checkUpdates(false, true);
      checking = false;
      if (!retry) stopped = true;
      if (!stopped && retries < retryDelays.length) timer = setTimeout(run, retryDelays[retries++]);
    };
    void run();
    window.addEventListener('online', run);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', run);
    };
  }, []);
  const loadVersionList = async () => {
    if (DADO_AMAZON_STORE) return;
    setVersionList(null);
    setVersionListError(false);
    try {
      const [published, signed] = await Promise.all([
        publishedVersions(googleTv() ? 'google' : webosTv() ? 'lg' : 'samsung'),
        signedVersions().catch(() => []),
      ]);
      setVersionList({published, signed});
    } catch { setVersionListError(true); }
  };
  useEffect(() => {
    if (settingsSection === 'updates' && !versionList) void loadVersionList();
  }, [settingsSection]);
  useEffect(() => {
    if (!updateReady || busy || preview || full || resume || exit || refreshing || editing) return;
    const restart = setInterval(() => {
      if (!document.hidden && !previewRef.current && !fullRef.current &&
          !document.querySelector('.modal, input:focus:not([readonly])')) location.reload();
    }, 2500);
    return () => clearInterval(restart);
  }, [updateReady, busy, preview, full, resume, exit, editing, refreshing]);
  const choose = (
    value: string,
    onChange: (v: string) => void,
    options: [string, string][],
    label?: string,
  ) => <TVSelect value={value} onChange={onChange} options={options} label={label} />;
  const [customLanguage, setCustomLanguage] = useState<"audioLanguage" | "subtitleLanguage" | null>(null);
  const playbackLanguage = (key: "audioLanguage" | "subtitleLanguage", label: string) => {
    const value = saved.settings[key];
    const custom = customLanguage === key || !playbackLanguages.some((option) => option.code === value);
    const options: [string, string][] = playbackLanguages.map((option) => [option.code, t(option.de, option.en)]);
    options.push(["custom", t("Andere …", "Other …")]);
    return <>
      <Field label={label}>
        {choose(custom ? "custom" : value, (next) => {
          setCustomLanguage(next === "custom" ? key : null);
          if (next !== "custom") setting(key, next);
        }, options, label)}
      </Field>
      {custom && <Field label={t("Eigener Sprachcode", "Custom language code")}>
        <TVInput value={value} placeholder="ISO 639" onInput={(event) => setting(key, event.currentTarget.value)} />
      </Field>}
    </>;
  };
  useEffect(() => {
    setActiveLanguage(saved.settings.language);
    licenseClient.refreshLanguage();
  }, [saved.settings.language]);
  const manageParental = () => {
    stop();
    parental.manage();
  };
  const settingsView = () => {
    const termsCopy = termsLocale(saved.settings.language);
    const allSettingsSections = [
      ...settingsSections.map((section) => ({ id: section.id, label: t(section.de, section.en) })),
      { id: "terms", label: termsCopy.menu },
    ];
    const active = allSettingsSections.find((section) => section.id === settingsSection);
    const quickChoice = (current: string, choices: [string, string][], commit: (value: string) => void) => <>
      <div class="settings-choices" role="group" aria-label={active?.label}>
        {choices.map(([value, label]) => <button key={value}
          data-current={value === current ? "" : undefined}
          data-draft={settingsDraft === value && current !== value ? "" : undefined}
          aria-pressed={(settingsDraft ?? current) === value}
          onClick={() => setSettingsDraft(value)}>
          <span class="settings-choice-check" aria-hidden="true">{value === current ? "✓" : ""}</span>
          <span class="settings-choice-label">{label}</span>
          {settingsDraft === value && current !== value &&
            <span class="settings-choice-pending" aria-hidden="true">{t("Noch nicht gespeichert", "Not saved yet")}</span>}
        </button>)}
      </div>
      <button class="primary" onClick={() => { commit(settingsDraft ?? current); closeSettingsSection(); }}>
        {t("Änderungen speichern", "Save changes")}
      </button>
    </>;
    const renderSection = (id: string) => {
      switch (id) {
        case "clock": return quickChoice(saved.settings.clockFormat, [
          ["H24", "24 h · 18:30"], ["H12", "12 h · 06:30 PM"],
        ], value => setting("clockFormat", value as Settings["clockFormat"]));
        case "stream": return <>
          <p>{t("Gilt für Xtream-Live-TV. M3U verwendet das Format der Wiedergabeliste.",
            "Applies to Xtream live TV. M3U uses the playlist's stream format.")}</p>
          {quickChoice(saved.settings.liveFormat, [
            ["ts", "MPEG-TS (.ts)"], ["m3u8", "HLS (.m3u8)"], ["default", t("Automatisch", "Automatic")],
          ], value => {
            const format = value as Settings["liveFormat"];
            setting("liveFormat", format);
            const provider = providerRef.current;
            if (session?.kind === "Xtream" && provider) {
              setCatalog(old => ({...old, live: old.live.map(item => ({
                ...item, url: provider.stream("live", item.id, liveExtension(format)),
              }))}));
            }
          })}
        </>;
        case "player": return quickChoice(saved.settings.player, [
          ["auto", t("Automatisch · empfohlen", "Automatic · recommended")],
          ...(!webosTv() ? [["avplay", tvPlayerName] as [string, string]] : []), ["html", "HTML-Video"],
        ], value => changed({...savedRef.current, settings: {...savedRef.current.settings,
          expertMode: savedRef.current.settings.expertMode || value !== "auto", player: value as Settings["player"]}}));
        case "cache": return <>
          <p>{t("Temporäre Programmdaten und Episodeninfos leeren?", "Clear temporary programme data and episode details?")}</p>
          <p class="muted">{t("Profile, Favoriten, Verlauf und Lizenz bleiben erhalten.", "Profiles, favourites, history and licence are kept.")}</p>
          <button disabled={busy || refreshing} onClick={async () => {
            epgCacheEpoch.current++;
            epgPending.current.clear();
            detailRequest.current++;
            detailCache.current.clear();
            clearEpg();
            for (const memory of Object.values(memories.current)) { memory.detail = null; memory.episodes = []; }
            setCacheCleared(true);
          }}>{t("Jetzt leeren", "Clear now")}</button>
          {cacheCleared && <p role="status">{t("Cache geleert.", "Cache cleared.")}</p>}
        </>;
        case "general": return <>
          <label class="field">
            <span>{t("Oberfläche", "Interface layout")}</span>
            {choose(saved.settings.interfaceLayout, (value) => setting("interfaceLayout", value as Settings["interfaceLayout"]), [["modern", "Modern"], ["classic", t("Klassisch", "Classic")], ["cinema", t("Kino", "Cinema")]], t("Oberfläche", "Interface layout"))}
          </label>
          <Field label={t("App-Sprache", "App language")}>
            {choose(
              saved.settings.language,
              (value) => setting("language", value as Settings["language"]),
              LANGUAGES.map(([code, label]) => [code, label]),
              t("App-Sprache", "App language"),
            )}
          </Field>
          <Field checkbox label={t("Fortsetzen und Wiedergabeverlauf", "Continue watching and watch history")}>
            <TVInput type="checkbox" checked={saved.settings.watchHistory}
              onChange={(event) => setting("watchHistory", event.currentTarget.checked)} />
          </Field>
          <Field label={t("Farbschema", "Appearance")}>
            {choose(
              saved.settings.theme,
              (v) => setting("theme", v as Settings["theme"]),
              [
                ["warm", t("Blau", "Blue")],
                ["dark", t("Dunkel", "Dark")],
                ["black", t("Schwarz", "Black")],
                ["light", t("Hell", "Light")],
                ["system", "System"],
              ],
            )}
          </Field>
          {cinema && <p class="muted">{t("„Kino“ ist immer dunkel. Das Farbschema gilt für Modern und Klassisch.",
            "Cinema is always dark. The colour scheme applies to Modern and Classic.")}</p>}
          <Field label={t("Senderdichte", "Channel density")}>
            {choose(
              saved.settings.density,
              (v) => setting("density", v as Settings["density"]),
              [
                ["compact", t("Kompakt · 10 Sender", "Compact · 10 channels")],
                ["comfortable", t("Komfortabel · 8 Sender", "Comfortable · 8 channels")],
              ],
            )}
          </Field>

        </>;
        case "playback": return <>
          <Field label={t("Bildformat", "Aspect ratio")}>
            {choose(
              saved.settings.aspect,
              (v) => {
                setting("aspect", v as Settings["aspect"]);
                p?.setAspect(v as Settings["aspect"]);
              },
              [
                ["fit", t("Originalformat · einpassen", "Original · fit")],
                ["fill", t("Automatisches Seitenverhältnis", "Automatic aspect ratio")],
                ["stretch", t("Bildschirm ausfüllen · strecken", "Fill screen · stretch")],
              ],
            )}
          </Field>
          <Field checkbox label={t("Letzten Titel beim Start abspielen", "Open the last channel at startup")}>
            <TVInput
              type="checkbox"
              disabled={!saved.settings.watchHistory}
              checked={saved.settings.watchHistory && saved.settings.autoplayLast}
              onChange={(e) => setting("autoplayLast", e.currentTarget.checked)}
            />
          </Field>
        </>;
        case "audio": return <>
          {playbackLanguage("audioLanguage", t("Bevorzugte Audiosprache", "Preferred audio language"))}
          {playbackLanguage("subtitleLanguage", t("Untertitelsprache", "Subtitle language"))}
          <Field checkbox label={t("Untertitel automatisch", "Enable subtitles automatically")}>
            <TVInput
              type="checkbox"
              checked={saved.settings.subtitles}
              onChange={(e) => setting("subtitles", e.currentTarget.checked)}
            />
          </Field>
          <Field label={t("Untertitelgröße", "Subtitle size")}>
            {choose(
              String(saved.settings.subtitleSize),
              (v) => setting("subtitleSize", Number(v)),
              [
                ["26", t("Klein", "Small")],
                ["32", t("Normal", "Normal")],
                ["40", t("Groß", "Large")],
                ["48", t("Sehr groß", "Extra large")],
              ],
            )}
          </Field>
          <p class="muted">
            {t(
              "Spuren hängen vom Stream ab und sind im Player auswählbar. Tonausgabe und Passthrough verwaltet der Fernseher.",
              "Tracks depend on the stream and can be chosen in the player. Audio output and passthrough are managed by the TV.",
            )}
          </p>
        </>;
        case "profiles": return <div class="settings-profiles" data-settings-ordered>
          <ul class="settings-profile-list">
            {saved.profiles.map(profile => <li key={profile.id}>
              <strong title={profile.name}>{profile.name}</strong>
              <div class="settings-profile-actions">
                <button type="button" disabled={busy || session?.id === profile.id}
                  aria-label={`${t("Auswählen", "Select")} · ${profile.name}`}
                  onClick={() => void login(profile)}>
                  {t("Auswählen", "Select")}
                </button>
                <button type="button" class="profile-remove"
                  aria-label={`${profile.name} ${t("entfernen", "remove")}`}
                  onClick={() => askRemoveProfile(profile)}>
                  {t("Entfernen", "Remove")}
                </button>
              </div>
            </li>)}
          </ul>
          <button class="profile-add" onClick={() => {
            setMessage("");
            setForm(emptyProfile());
            setEditing(true);
          }}>{t("Profil hinzufügen", "Add profile")}</button>
          <ConnectPanel importProfiles={importCloudProfiles} profileList />
          {session && session.id !== "setup" && (
            <div class="profile-sign-out-block">
              <button type="button" class="profile-sign-out" onClick={signOut}>
                {t("Abmelden", "Sign out")}
              </button>
              <small class="muted">{t("Deine Zugangsdaten bleiben gespeichert.", "Your credentials stay saved.")}</small>
            </div>
          )}
        </div>;
        case "parental": return <>
          <p>{parental.enabled
            ? t('Aktiv · gesperrte Inhalte benötigen die Eltern-PIN', 'Active · locked content requires the parental PIN')
            : t('Vierstellige PIN für Sender, Filme und Serien einrichten', 'Set up a four-digit PIN for channels, movies and series')}</p>
          <button onClick={manageParental}>{parental.enabled
            ? t('Elternsperre verwalten', 'Manage parental lock')
            : t('Eltern-PIN einrichten', 'Set up parental PIN')}</button>
        </>;
        case "updates": {
          if (DADO_AMAZON_STORE) return <p>{t("App-Updates kommen über den Amazon Appstore.", "App updates come from the Amazon Appstore.")}</p>;
          const versionLabel = t('Versionsliste', 'Version history');
          const signedVersions = versionList?.signed.filter(item => saved.settings.betaUpdates || !item.beta) ?? [];
          const publishedVersions = versionList?.published.filter(item => saved.settings.betaUpdates || !item.beta) ?? [];
          const versions: [string, string][] = [
            ...signedVersions.map(({ref, name}): [string, string] => [ref, name]),
            ...publishedVersions.map(({tag}): [string, string] =>
              [tag, `${tag} · ${t('GitHub-Paket', 'GitHub package')}`]),
          ];
          const signed = signedVersions.find(item => item.ref === selectedVersion);
          const published = publishedVersions.find(item => item.tag === selectedVersion);
          const disabled = checkingUpdate || updateReady;
          return <div class="settings-update-stack" data-settings-ordered>
            <Field checkbox label={t("Automatische Updates", "Automatic updates")}>
              <TVInput type="checkbox" checked={saved.settings.automaticUpdates}
                onChange={event => setting("automaticUpdates", event.currentTarget.checked)} />
            </Field>
            <Field checkbox label={t("Beta-Updates erhalten", "Receive beta updates")}>
              <TVInput type="checkbox" checked={saved.settings.betaUpdates}
                onChange={event => {
                  setSelectedVersion("");
                  setting("betaUpdates", event.currentTarget.checked);
                }} />
            </Field>
            <button disabled={disabled} onClick={() => void checkUpdates()}>
              {t("App-Update prüfen und installieren", "Check for and install app update")}
            </button>
            <button disabled={disabled} onClick={() => void checkUpdates(true)}>
              {t("Vorherige Version wiederherstellen", "Restore previous version")}
            </button>
            {versionListError ? <button onClick={() => void loadVersionList()}>
              {t('Versionsliste erneut laden', 'Reload version history')}
            </button> : <TVSelect label={versionLabel} value={selectedVersion} onChange={setSelectedVersion}
              options={versions} disabled={disabled || !versions.length} placeholder={versions.length
                ? t('Version auswählen', 'Select a version')
                : versionList ? t('Keine Version verfügbar', 'No version available')
                : t('Versionen werden geladen …', 'Loading versions …')} />}
            <button disabled={disabled || (!signed && !published)} onClick={() => {
              if (signed) void checkUpdates(false, false, signed.ref);
              else if (published) window.open(published.url, '_blank', 'noopener,noreferrer');
            }}>
              {published ? t('Installationspaket öffnen', 'Open installation package')
                : t('Version installieren', 'Install version')}
            </button>
            {update && <p role="status">{update}</p>}
          </div>;
        }
        case "device-sync": return <SyncSettings group={syncGroup} setGroup={setSyncGroup} language={saved.settings.language} />;
        case "license": return <>
          <p class="license-state"><strong>{license.text}</strong></p>
          <dl class="license-identity">
            <dt>{t("Geräte-ID", "Device ID")}</dt>
            <dd>{license.deviceId}</dd>
            <dt>{t("MAC-Adresse", "MAC address")}</dt>
            <dd>{license.mac || t('Nicht verfügbar', 'Not available')}</dd>
          </dl>
          {license.warning && <p class="muted" data-license-warning>{license.warning}</p>}
          {license.error && <p role="status">{license.error}</p>}
          <p class="muted">{license.identitySource}. {t("Die Geräte-ID bleibt die Kennung für deine Freischaltung.", "The device ID remains the identifier for your activation.")}</p>
          {!DADO_AMAZON_STORE && checkoutUrl && <CheckoutQr url={checkoutUrl} />}
          {DADO_AMAZON_STORE && <AmazonCheckout license={license} />}
          {!license.claims && <button disabled={license.busy || !license.subject} onClick={() => void licenseClient.startTrial()}>{t("7 Tage kostenlos testen", "Try free for 7 days")}</button>}
          {!(license.allowed && (license.claims?.kind === 'permanent' || license.claims?.kind === 'purchase')) && <button disabled={license.busy || !license.subject} onClick={() => void licenseClient.refresh()}>
            {license.busy ? t('Wird abgerufen …', 'Checking …') : t('Freischaltung abrufen', 'Check activation')}
          </button>}
        </>;
        case "advanced": return <>
          <Field checkbox label={t("Expertenmodus", "Expert mode")}>
            <TVInput type="checkbox" checked={saved.settings.expertMode}
              onChange={(e) => setting("expertMode", e.currentTarget.checked)} />
          </Field>

          <button
            onClick={() =>
              void start(
                {
                  id: "dado-diagnostic",
                  kind: "vod",
                  name: t("Dado Wiedergabetest", "Dado playback test"),
                  category: "",
                  logo: "",
                  url: new URL("test-video.mp4", location.href).href,
                },
                true,
              )
            }
          >
            {t("Integriertes Testvideo abspielen", "Play built-in test video")}
          </button>

          {saved.settings.expertMode && <>

          <Field label={t("Stream-Puffer", "Stream buffer")}>
            {choose(
              String(saved.settings.bufferSeconds),
              (v) => setting("bufferSeconds", Number(v)),
              [
                ["5", fmt(t("{n} Sekunden", "{n} seconds"), { n: 5 })],
                ["10", fmt(t("{n} Sekunden", "{n} seconds"), { n: 10 })],
                ["20", fmt(t("{n} Sekunden", "{n} seconds"), { n: 20 })],
                ["45", fmt(t("{n} Sekunden", "{n} seconds"), { n: 45 })],
              ],
            )}
          </Field>
          <Field label={t("Zeitlimit", "Timeout")}>
            {choose(
              String(saved.settings.timeoutSeconds),
              (v) => setting("timeoutSeconds", Number(v)),
              [
                ["10", fmt(t("{n} Sekunden", "{n} seconds"), { n: 10 })],
                ["20", fmt(t("{n} Sekunden", "{n} seconds"), { n: 20 })],
                ["40", fmt(t("{n} Sekunden", "{n} seconds"), { n: 40 })],
                ["60", fmt(t("{n} Sekunden", "{n} seconds"), { n: 60 })],
              ],
            )}
          </Field>
          <Field label={t("Player User-Agent", "Player user agent")}>
            <TVInput
              value={saved.settings.userAgent}
              onInput={(e) => setting("userAgent", e.currentTarget.value)}
              placeholder={t("Standard des Fernsehers", "TV default")}
            />
          </Field>

          <Field label={t("Anbieterzugriff", "Provider access")}>
            {choose(
              saved.settings.networkMode,
              (v) => setting("networkMode", v as Settings["networkMode"]),
              [
                ["direct", t("Direkt", "Direct")],
                ["companion", t("Companion im Heimnetz", "Companion on local network")],
              ],
            )}
          </Field>
          {saved.settings.networkMode === "companion" && (
            <>
              <Field label={t("Companion-Adresse", "Companion address")}>
                <TVInput
                  value={saved.settings.companionUrl}
                  onInput={(e) =>
                    setting("companionUrl", e.currentTarget.value)
                  }
                  placeholder="http://192.168.178.x:18498"
                />
              </Field>
              <Field label={t("Companion-Zugangsschlüssel", "Companion access key")}>
                <TVInput
                  type="password"
                  value={saved.settings.companionToken}
                  onInput={(e) =>
                    setting("companionToken", e.currentTarget.value)
                  }
                />
              </Field>
            </>
          )}
          <p class="muted">{t(
            "TLS bleibt aktiv. Netzwerkänderungen greifen nach dem Neuladen der Bibliothek.",
            "TLS stays enabled. Reload the library to apply network changes.",
          )}</p>
          <button onClick={() => void refreshCatalog()} disabled={refreshing}>
            {t("Bibliothek neu laden", "Reload library")}
          </button>
          </>}
        </>;
        default: return null;
      }
    };
    if (active?.id === "terms") {
      return (
        <TermsGate
          readOnly
          language={saved.settings.language}
          onLanguage={(lang) => setting("language", lang)}
          onClose={() => closeSettingsSection()}
        />
      );
    }
    return (
      <div class={`settings-page${active ? " has-setting" : ""}${active?.id === "updates" ? " has-version" : ""}`}>
        {!active ? <section class="settings-overview"><h1>{t("Einstellungen", "Settings")}</h1>
        <nav class="settings-sections" data-focus-zone="settings-sections" aria-label={t("Bereiche", "Sections")}>
          {allSettingsSections.filter(section => !query.trim() || section.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(section => (
            <button key={section.id} data-focus-key={section.id} onClick={() => {
              setSettingsDraft(null);
              setCacheCleared(false);
              setSettingsSection(section.id);
              requestAnimationFrame(() => {
                const options = document.querySelector(`[data-settings-section="${section.id}"]`);
                if (!options) return;
                (firstSetting(options) ?? options.querySelector<HTMLElement>("h2"))?.focus({preventScroll: true});
              });
            }}>
              <SettingsTileIcon section={section.id} />
              <span>{section.label}</span>
            </button>
          ))}
        </nav></section> : <section key={active.id} id="settings-options" class="glass settings-options"
            data-focus-zone="settings-options" data-settings-section={active.id}
            data-expert-layout={active.id === "advanced" && saved.settings.expertMode ? "" : undefined}
            data-license-status={active.id === "license" ? "" : undefined}>
          <h2 tabindex={-1}>{active.label}</h2>
          <div class="settings-content">{renderSection(active.id)}</div>
        </section>}
        {active?.id === "updates" && <small class="version-caption">Version {APP_VERSION}</small>}
      </div>
    );
  };
  const modal = (title: string, children: ComponentChildren) => (
    <div class="scrim">
      <section
        class="modal glass"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h1>{title}</h1>
        {children}
      </section>
    </div>
  );
  const profileForm = (saveOnly = false) => (
    <form
      class={saveOnly ? "profile-form profile-edit-form" : "profile-form profile-sign-in"}
      onSubmit={(e) => {
        e.preventDefault();
        if (saveOnly) addProfile();
        else void login(form);
      }}
    >
      {saveOnly && <div class="profile-methods profile-button-pair" role="group" aria-label={t("Anmeldemethode", "Sign-in method")}>
        {(["Xtream", "M3u"] as const).map(kind => (
          <button key={kind} type="button" aria-pressed={form.kind === kind}
            onClick={() => setForm({...form, kind})}>{kind === "Xtream" ? "Xtream Codes" : "M3U"}</button>
        ))}
      </div>}
      <Field label={t("Profilname", "Profile name")}>
        <TVInput
          value={form.name}
          required
          onInput={(e) => setForm({ ...form, name: e.currentTarget.value })}
        />
      </Field>
      {!saveOnly && <Field label={t("Anmeldemethode", "Sign-in method")}>
        {choose(
          form.kind,
          (v) => setForm({ ...form, kind: v as Profile["kind"] }),
          [
            ["Xtream", "Xtream Codes"],
            ["M3u", t("M3U-Wiedergabeliste", "M3U playlist")],
          ],
        )}
      </Field>}
      {form.kind === "Xtream" ? (
        <>
          <Field label={t("Server-Adresse", "Server address")} wide={!saveOnly}>
            <TVInput
              value={form.host}
              required
              placeholder="https://anbieter.example:8080"
              onInput={(e) => setForm({ ...form, host: e.currentTarget.value })}
            />
          </Field>
          <Field label={t("Benutzername", "Username")}>
            <TVInput
              value={form.username}
              required
              autocomplete="username"
              onInput={(e) =>
                setForm({ ...form, username: e.currentTarget.value })
              }
            />
          </Field>
          <Field label={t("Passwort", "Password")}>
            <TVInput
              type="password"
              required
              value={form.password}
              autocomplete="current-password"
              onInput={(e) =>
                setForm({ ...form, password: e.currentTarget.value })
              }
            />
          </Field>
        </>
      ) : (
        <>
          <Field label={t("M3U-Adresse", "M3U address")}>
            <TVInput
              value={form.m3uUrl}
              required
              placeholder="https://anbieter.example/playlist.m3u"
              onInput={(e) =>
                setForm({ ...form, m3uUrl: e.currentTarget.value })
              }
            />
          </Field>
          <Field label={t("XMLTV-EPG-Adresse (optional)", "XMLTV EPG address (optional)")}>
            <TVInput
              value={form.epgUrl}
              placeholder="https://anbieter.example/guide.xml"
              onInput={(e) =>
                setForm({ ...form, epgUrl: e.currentTarget.value })
              }
            />
          </Field>
        </>
      )}
      {saveOnly && message && <p role="alert">{message}</p>}
      <div class={saveOnly ? "profile-form-actions profile-button-pair" : "profile-login-actions profile-button-pair"}
        data-three-actions={!saveOnly && saved.profiles.length > 0 ? "" : undefined}>
        <button class="primary" type="submit" disabled={busy}>
          {saveOnly ? t("Profil speichern", "Save profile") : busy ? t("Verbinden …", "Connecting …") : t("Verbinden & speichern", "Connect & save")}
        </button>
        {(saveOnly || saved.profiles.length > 0) && (
          <button type="button" onClick={() => {
            setEditing(false);
            if (saveOnly) {
              setMessage("");
              requestAnimationFrame(() => document.querySelector<HTMLElement>(".profile-add")?.focus());
            }
          }}>{saveOnly ? t("Abbrechen", "Cancel") : t("Zurück zu Profilen", "Back to profiles")}</button>
        )}
        {!saveOnly && <button type="button" onClick={() => {
          setEditing(false);
          setView("settings");
          setSession({...emptyProfile(), id: "setup", name: t("Einrichtung", "Setup"), kind: "M3u"});
        }}>{t("Einstellungen & Wiedergabetest", "Settings & playback test")}</button>}
      </div>
    </form>
  );
  // The licence is usually known after a moment. Its page would only flash up.
  if (!license.allowed && !license.ready && !license.canSkip && !license.error) return <Welcoming t={t} />;
  if (!license.allowed) return (
    <div class="welcome" data-license-gate>
      <div class="welcome-panel license-panel glass" role="region" aria-label={t("Lizenz & Freischaltung", "Licence & activation")}>
        <header class="welcome-header">
          <img class="brand-normal" src="d7.svg" alt="" />
          <img class="brand-dark" src="d7-dark.svg" alt="" />
          <div>
            <p>{t("Dado Player · Lizenz & Gerät", "Dado Player · Licence & device")}</p>
          <h1>{!license.ready ? t('Lizenz wird geprüft …', 'Checking licence …') : license.canSkip
              ? t('Gerätekennung nicht verfügbar', 'Device ID unavailable') : license.claims?.kind === 'trial'
              ? t('Deine Testzeit ist abgelaufen', 'Your trial has expired') : license.claims?.kind === 'revoked'
              ? t('Freischaltung gesperrt', 'Activation blocked') : license.claims?.kind === 'purchase'
              ? t('Kauflizenz derzeit inaktiv', 'Purchase licence currently inactive') : t('7 Tage Testzeit', '7-day trial')}</h1>
          </div>
        </header>
        <p class="license-intro">{license.canSkip
          ? t('Der TV meldet weder eine Geräte-ID noch eine MAC-Adresse. Du kannst Dado Player für diese Sitzung nutzen.', 'The TV reports neither a device ID nor a MAC address. You can use Dado Player for this session.')
          : license.claims?.kind === 'trial'
          ? (DADO_AMAZON_STORE ? t('Kaufe die Freischaltung im Amazon Appstore oder stelle deinen Kauf wieder her.', 'Buy activation in the Amazon Appstore or restore your purchase.')
            : t('Schalte dein Gerät bei DadoPay frei. Wähle anschließend „Freischaltung abrufen“.', 'Unlock your device on DadoPay. Then select “Check activation”.'))
          : license.claims?.kind === 'revoked'
          ? t('Sobald die Sperre aufgehoben wurde, kannst du die Freischaltung erneut abrufen.', 'Once the block is lifted, you can check activation again.')
          : license.claims?.kind === 'purchase'
          ? t('Verbinde den Fernseher mit dem Internet und rufe die Freischaltung erneut ab.', 'Connect the TV to the internet and check activation again.')
          : t('Starte die Testphase einmal online. Danach kannst du Dado Player auch offline nutzen.', 'Start the trial once online. Afterwards you can also use Dado Player offline.')}</p>
        <dl class="license-identity">
          <dt>{t("Geräte-ID", "Device ID")}</dt>
          <dd>{license.canSkip ? t('Nicht verfügbar', 'Not available') : license.deviceId}</dd>
          <dt>{t("MAC-Adresse", "MAC address")}</dt>
          <dd>{license.mac || t('Nicht verfügbar', 'Not available')}</dd>
        </dl>
        {!license.canSkip && license.warning && <p class="muted" data-license-warning>{license.warning}</p>}
        {license.error && <p role="status">{license.error}</p>}
        {!DADO_AMAZON_STORE && checkoutUrl && <CheckoutQr url={checkoutUrl} />}
        {DADO_AMAZON_STORE && <AmazonCheckout license={license} />}
        <div class="license-actions" data-skip-available={license.canSkip ? "" : undefined}>
          {license.canSkip && <button class="primary" onClick={() => licenseClient.continueWithoutIdentity()}>
            {t("Ohne Gerätekennung fortfahren", "Continue without device ID")}
          </button>}
          {!license.claims && <button class={license.canSkip ? "" : "primary"} disabled={license.busy || !license.subject}
            onClick={() => void licenseClient.startTrial()}>{t("7 Tage kostenlos testen", "Try free for 7 days")}</button>}
          <button class={license.claims && !license.canSkip ? "primary" : ""} disabled={license.busy || !license.subject}
            onClick={() => void licenseClient.refresh()}>
            {license.busy ? t('Wird abgerufen …', 'Checking …') : t('Freischaltung abrufen', 'Check activation')}
          </button>
          <button onClick={exitApp}>{t("App schließen", "Close app")}</button>
        </div>
      </div>
      {!DADO_AMAZON_STORE && license.claims?.kind === "trial" && <a class="checkout-footer" tabIndex={0}
        href={checkoutUrl ?? "https://dadopay.pages.dev/"} target="_blank" rel="noopener noreferrer">
        <strong>{license.text}</strong>
        <span>{t("Auf dadopay.pages.dev freischalten", "Unlock at dadopay.pages.dev")}</span>
      </a>}
    </div>
  );
  return (
    <>
      {!session && !busy ? (
        <div class="welcome">
          <div class="welcome-panel glass">
            <header class="welcome-header">
              <img class="brand-normal" src="d7.svg" alt="" />
              <img class="brand-dark" src="d7-dark.svg" alt="" />
              <div>
                <h1>{editing || !saved.profiles.length
                  ? saved.profiles.length ? t("Profil verbinden", "Connect profile") : t("Willkommen bei Dado Player", "Welcome to Dado Player")
                  : t("Deine Profile", "Your profiles")}</h1>
                <p>{googleTv() ? "Google TV" : webosTv() ? "LG TV" : "Samsung TV"}</p>
              </div>
            </header>
            {editing || !saved.profiles.length ? (
              profileForm()
            ) : (
              <>
                <div class="profile-list">
                  {saved.profiles.map((profile) => (
                    <div key={profile.id}>
                      <button data-profile-select={profile.id} onClick={() => void login(profile)}>
                        <strong>{profile.name}</strong>
                        <small>{profile.kind}</small>
                      </button>
                      <button
                        aria-label={`${profile.name} ${t("bearbeiten", "edit")}`}
                        onClick={() => {
                          setForm(profile);
                          setEditing(true);
                        }}
                      >
                        {t("Bearbeiten", "Edit")}
                      </button>
                      <button
                        aria-label={`${profile.name} ${t("entfernen", "remove")}`}
                        onClick={() => askRemoveProfile(profile)}
                      >
                        {t("Entfernen", "Remove")}
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  class="primary"
                  onClick={() => {
                    setForm(emptyProfile());
                    setEditing(true);
                  }}
                >
                  {t("Neues Profil", "New profile")}
                </button>
                <button
                  onClick={() => {
                    setView("settings");
                    setSession({
                      id: "setup",
                      name: t("Einrichtung", "Setup"),
                      kind: "M3u",
                      host: "",
                      username: "",
                      password: "",
                      m3uUrl: "",
                      epgUrl: "",
                    });
                  }}
                >
                  {t("Netzwerk einrichten", "Set up network")}
                </button>
              </>
            )}
            <footer class="welcome-footer">
              {(editing || !saved.profiles.length) &&
                <p>{t("Zugangsdaten werden auf diesem Gerät gespeichert.", "Credentials are stored on this device.")}</p>}
              <ConnectPanel compact importProfiles={importCloudProfiles} />
            </footer>
          </div>
        </div>
      ) : busy ? (
        <Welcoming t={t} cancel={() => {
          generation.current++;
          setBusy(false);
        }} />
      ) : (
        <>
          <div
            data-focus-scope={view}
            class={`shell ${cinema ? `classic-shell cinema-shell${cinemaPage ? " cinema-page" : ""}` : classic ? "classic-shell" : navCollapsed.current && !navHover.current ? "nav-collapsed" : ""} ${view === "live" ? "live-shell with-preview" : ""} ${view === "vod" || view === "series" ? `catalog-shell${selectedTitle && !cinema ? " has-title-detail" : ""}` : ""}${cinemaTitle ? " has-cinema-title" : ""}${externalTitle && !cinema ? " has-title-detail external-title-detail" : ""}${full ? " behind-player" : ""}`}
          >
            {cinema ? <header class="cinema-nav" data-focus-zone="navigation">
              <span class="cinema-brand"><img src="d7-dark.svg" alt="" />Dado Player</span>
              <nav class="cinema-tabs">
                <button class={`cinema-icon${view === "search" ? " selected" : ""}`} data-focus-key="search" aria-label={t("Suche", "Search")}
                  title={t("Suche", "Search")} onClick={() => go("search")}><RailIcon kind="search" /></button>
                {([["home", t("Startseite", "Home")], ["series", t("Serien", "Series")], ["vod", t("Filme", "Movies")],
                  ["live", t("Live TV", "Live TV")], ["favorites", t("Meine Liste", "My list")], ["sport", t("Sport", "Sports")]] as const).map(([id, label]) =>
                  <button key={id} data-focus-key={id} class={view === id || (id === "favorites" && view === "history") ? "selected" : ""}
                    aria-current={view === id ? "page" : undefined} onClick={() => {
                      if (view !== id) go(id);
                      else if (cinemaGrid) { setCinemaGrid(false); requestAnimationFrame(() => focusStage()); }
                      else focusStage();
                    }}>{label}</button>)}
              </nav>
              <div class="cinema-tools">
                {license.claims?.kind === "trial" && <small class="trial-badge" data-trial-badge>{license.text}</small>}
                <button class="cinema-icon" data-focus-key="multiview" aria-label="Multiview" title="Multiview"
                  onClick={() => { stop(); setMultiview(true); }}><MultiviewIcon /></button>
                <button class="cinema-icon refresh-library" data-focus-key="refresh-library" title={t("Liste aktualisieren", "Refresh library")}
                  aria-label={t("Liste aktualisieren", "Refresh library")} aria-busy={refreshing}
                  data-refresh-status={refreshStatus} onClick={() => void refreshCatalog()}>
                  <span class="refresh-icon"><RailIcon kind="refresh" /><RailIcon kind="success" /><RailIcon kind="error" /></span>
                  <span class="refresh-label">{t("Liste aktualisieren", "Refresh library")}</span>
                </button>
                <button class={`cinema-icon${view === "settings" ? " selected" : ""}`} data-focus-key="settings" aria-label={t("Einstellungen", "Settings")}
                  title={t("Einstellungen", "Settings")} onClick={() => {
                    if (view === "settings") closeSettingsSection();
                    else { setSettingsSection(null); go("settings"); }
                  }}><RailIcon kind="settings" /></button>
                <time>{clock(Date.now() / 1000, saved.settings.clockFormat)}</time>
              </div>
            </header> : <header class={classic ? "classic-header" : "classic-header modern-header"}
              data-focus-zone={classic ? "navigation" : undefined}>
              {((classic && view !== "home") || (view === "settings" && settingsSection)) && <button
                class={`menu-back classic-back${view === "settings" && settingsSection ? " settings-back" : ""}`}
                onClick={() => {
                  if (view === "settings" && editing) { back(); return; }
                  if (view === "settings" && closeSettingsSection()) return;
                  if (classic) back(); else go("home");
                }}
              >{view === "settings" && settingsSection && !profilesFromHome.current
                ? t("‹ Alle Einstellungen", "‹ All settings")
                : t("‹ Zurück", "‹ Back")}</button>}
              {classic && <><img class="brand-normal" src="d7.svg" alt="" /><img class="brand-dark" src="d7-dark.svg" alt="" />
              <strong>Dado Player</strong></>}
              {!classic && !(view === "settings" && settingsSection) && <span class="header-date">
                {new Date().toLocaleDateString(languageLocale(saved.settings.language), {weekday: "long", day: "numeric", month: "long"})}
              </span>}
              {classic && license.claims?.kind === 'trial' && <small class="trial-badge" data-trial-badge>{t("Testversion", "Trial")} · {license.text}</small>}
              <div class="header-search">
                <button type="button" tabIndex={-1} aria-label={t("Suche", "Search")} onClick={() => {
                  if (view === "home") goShortcut("search");
                  else document.querySelector<HTMLElement>(".header-search-field")?.focus({preventScroll:true});
                }}><RailIcon kind="search" /></button>
                <TVInput class="header-search-field" type="search"
                  placeholder={t("Suchen", "Search")}
                  aria-label={t("Suchen", "Search titles")} value={view === "home" ? "" : query}
                  onInput={(e) => {
                    const text = e.currentTarget.value;
                    if (view === "home") goShortcut("search");
                    setQuery(text);
                  }} />
              </div>
              <button class="refresh-library" title={t("Liste aktualisieren", "Refresh library")}
                aria-label={t("Liste aktualisieren", "Refresh library")} aria-busy={refreshing}
                data-refresh-status={refreshStatus} onClick={() => void refreshCatalog()}>
                <span class="refresh-icon"><RailIcon kind="refresh" /><RailIcon kind="success" /><RailIcon kind="error" /></span>
                <span class="refresh-label">{t("Liste aktualisieren", "Refresh library")}</span>
              </button>
              <time>{clock(Date.now() / 1000, saved.settings.clockFormat)}</time>
            </header>}
            {!classic && <aside
              class="navigation"
              data-focus-zone="navigation"
              onPointerEnter={enterNav}
              onPointerLeave={leaveNav}
              onClickCapture={(event) => {
                if ((event.target as Element).closest("button")) setNavCollapsed(false);
              }}
            >
              <div class="brand">
                <><img class="brand-normal" src="d7.svg" /><img class="brand-dark" src="d7-dark.svg" /></>
                <div class="brand-copy"><strong>Dado Player</strong>
                  {license.claims?.kind==='trial' && <small class="trial-badge" data-trial-badge>{t("Testversion", "Trial")} · {license.text}</small>}
                </div>
              </div>
              {license.claims?.kind==='trial' && <small class="trial-badge-compact" title={license.text}>{t("Test", "Trial")} · {license.text.match(/\d+/)?.[0]} {t("T", "d")}</small>}
              <nav>
                {nav.filter(([id]) => saved.settings.watchHistory || id !== "history").map(([id, icon, de, en]) => (
                  <button
                    aria-label={`${icon} ${t(de, en)}`}
                    title={t(de, en)}
                    data-focus-key={id}
                    class={view === id ? "selected" : ""}
                    onClick={(event) => {
                      if (view !== id) go(id);
                      // The open page again: back to its start, or else straight into it.
                      else if (!(id === "settings" && closeSettingsSection()) && !(id === "sport" && sportBack.current?.()) && !closeCatalogDetail()
                        // A click with the pointer stays in the menu.
                        && !event.detail) moveFocus("ArrowRight");
                    }}
                  >
                    <span><RailIcon kind={id} /></span>
                    <span class="nav-label">{t(de, en)}</span>
                  </button>
                ))}
                <button class="refresh-library" data-focus-key="refresh-library"
                  aria-label={t("Liste aktualisieren", "Refresh library")}
                  title={t("Liste aktualisieren", "Refresh library")}
                  aria-busy={refreshing} data-refresh-status={refreshStatus} onClick={() => void refreshCatalog()}>
                  <span class="refresh-icon">
                    <RailIcon kind="refresh" /><RailIcon kind="success" /><RailIcon kind="error" />
                  </span>
                  <span class="nav-label">{t("Liste aktualisieren", "Refresh library")}</span>
                </button>
                <span class="refresh-announcement" role="status">
                  {refreshStatus === "loading" ? t("Liste wird aktualisiert", "Refreshing library")
                    : refreshStatus === "success" ? t("Liste aktualisiert", "Library refreshed")
                    : refreshStatus === "error" ? t("Aktualisierung unvollständig oder fehlgeschlagen", "Refresh incomplete or failed")
                    : ""}
                </span>
              </nav>
              <footer>
                <span>{session?.name}</span>
                <small>{tvPlatformName} {APP_VERSION}</small>
              </footer>
            </aside>}
            {view === "live" ? (
              <>
                <section class="categories" data-focus-zone="categories">
                  <h1>{t("Kategorien", "Categories")}</h1>
                  <div class="category-list">
                    <button
                      class={`${category === "all" ? "selected" : ""}${classic ? " with-category-count" : ""}`}
                      onClick={() => selectLiveCategory("all")}
                    >
                      {t("Alle Sender", "All channels")}
                      {classic && <small class="category-count">{catalog.live.length}</small>}
                    </button>
                    <button
                      class={`${category === "favorites" ? "selected" : ""}${classic ? " with-category-count" : ""}`}
                      onClick={() => selectLiveCategory("favorites")}
                    >
                      {t("Favoriten", "Favorites")}
                      {classic && <small class="category-count">{favoriteRows.length}</small>}
                    </button>
                    {catalog.categories.live.map((c) => (
                      <button
                        class={`${category === c.id ? "selected" : ""}${classic ? " with-category-count" : ""}`}
                        onClick={() => selectLiveCategory(c.id)}
                      >
                        {c.name}
                        {classic && <small class="category-count">{liveCategoryCounts.get(c.id) || 0}</small>}
                      </button>
                    ))}
                  </div>
                </section>
                <section
                  class={`channels ${saved.settings.density}`}
                  data-focus-zone="titles"
                >
                  <h1>
                    {category === "all"
                      ? t("Alle Sender", "All channels")
                      : category === "favorites"
                        ? t("Favoriten", "Favorites")
                        : catalog.categories.live.find((c) => c.id === category)
                            ?.name || t("Sender", "Channels")}
                  </h1>
                  <VirtualChannels
                    items={filteredLive}
                    row={channelRow}
                    epg={getEpg}
                    density={saved.settings.density}
                    returnIndex={returnChannel}
                    leaveTop={cinema}
                  />
                </section>
                <aside class="preview-panel" data-focus-zone="details">
                  <header>
                    <h2>{t("Vorschau", "Preview")}</h2>
                    {!full && <ShortcutLegend t={t} labels={[
                      t("Elternsperre", "Parental lock"), t("Kategorien", "Categories"),
                      t("Favorit", "Favorite"), t("Vollbild", "Fullscreen"),
                    ]} />}
                    {preview && (
                      <button
                        class="icon-button"
                        aria-label={t("Sender als Favorit", "Favorite channel")}
                        aria-pressed={isFavorite(preview)}
                        onClick={() => toggleFavorite(preview)}
                      >
                        <FavoriteMark marked={isFavorite(preview)} />
                      </button>
                    )}
                  </header>
                  <div
                    ref={preview && !full ? surface : undefined}
                    class={`preview-surface${preview ? "" : " empty-preview"}`}
                  >
                    {!preview && <span aria-hidden="true">▷</span>}
                  </div>
                  {preview ? <>
                    <button class="preview-open" onClick={openFullscreen}>
                      {t("Vollbild öffnen", "Open fullscreen")} <span>↗</span>
                    </button>
                    <PlayerFeedback status={status} t={t} />
                    <h2>{preview.name}</h2>
                    <div class="epg-detail" tabIndex={0}>
                      {classic ? (
                        previewPrograms.some((entry) => entry.end > Date.now() / 1000) ? <ol class="classic-epg">
                          {previewPrograms.filter((entry) => entry.end > Date.now() / 1000).slice(0, 8).map((entry) => <li key={entry.start}>
                            <time>{clock(entry.start, saved.settings.clockFormat)} – {clock(entry.end, saved.settings.clockFormat)}</time>
                            <strong>{entry.title}</strong><p>{entry.description}</p>
                          </li>)}
                        </ol> : <p>{t("Keine Programmdaten verfügbar.", "No programme data available.")}</p>
                      ) : now ? (
                        <>
                          <small>
                            {t("Jetzt", "Now")} · {clock(now.start, saved.settings.clockFormat)} — {clock(now.end, saved.settings.clockFormat)}
                          </small>
                          <h3>{now.title}</h3>
                          <p>{now.description}</p>
                        </>
                      ) : (
                        <p>{t("Keine aktuellen Programmdaten.", "No current programme data.")}</p>
                      )}
                      {!classic && next && (
                        <>
                          <hr />
                          <small>
                            {t("Danach", "Next")} · {clock(next.start, saved.settings.clockFormat)} — {clock(next.end, saved.settings.clockFormat)}
                          </small>
                          <h3>{next.title}</h3>
                          <p>{next.description}</p>
                        </>
                      )}
                      <hr />
                      <small>
                        {session?.kind} ·{" "}
                        {p?.format || "STREAM"}{" "}
                        ·{" "}
                        {saved.settings.player !== "html" && (samsung() || googleTv())
                          ? tvPlayerName
                          : "HTML-Video"}
                        {status?.gaps ? ` · ${fmt(t("Aussetzer: {count}", "Gaps: {count}"), {count: status.gaps})}` : ""}
                      </small>
                    </div>
                  </> : <>
                    <h2>{t("Sender auswählen", "Choose a channel")}</h2>
                    <p>{t("Hier erscheinen Vorschau, Programm und Senderinformationen.", "The preview, schedule and channel information will appear here.")}</p>
                  </>}
                </aside>
              </>
            ) : (
              <main
                data-focus-zone={
                  ["home", "vod", "series", "settings"].includes(view)
                    ? undefined
                    : "content"
                }
                class={
                  view === "vod" || view === "series" ? "catalog-main" :
                    ["favorites", "history", "search", "sport"].includes(view) ? "personal-main" : ""
                }
              >
                {cinemaPage && view === "search" ? (
                  <CinemaSearch catalog={catalog} query={query} setQuery={setQuery} context={cinemaContext} open={openCard}
                    suggestions={cinemaSections} />
                ) : cinemaPage && view === "favorites" ? (
                  <CinemaStage key="favorites" id={`${pid}:favorites`} rows={cinemaList} feature={null} context={cinemaContext} open={openCard}
                    headline={{ title: t("Meine Liste", "My list"), text: cinemaList.length
                      ? t("Alles, was du dir gemerkt oder angefangen hast.", "Everything you saved or started watching.")
                      : t("Merke dir Filme, Serien und Sender mit der gelben Taste. Sie erscheinen dann hier.", "Save movies, series and channels with the yellow button. They will appear here.") }}
                    actions={cinemaList.length && !saved.settings.watchHistory ? undefined : <button onClick={() => go(saved.settings.watchHistory ? "history" : "vod")}>
                      {saved.settings.watchHistory ? t("Verlauf bearbeiten", "Edit history") : t("Filme", "Movies")}</button>} />
                ) : cinemaPage ? (
                  <CinemaStage key={view} id={`${pid}:${view}`} rows={cinemaSections} feature={cinemaFeature} context={cinemaContext}
                    open={openCard} more={openCategory}
                    headline={cinemaFeature ? { title: "", eyebrow: cinemaFeature.kind === "vod" ? t("NEUER FILM", "NEW MOVIE") : t("NEUE SERIE", "NEW SERIES") } : {
                      eyebrow: t("WILLKOMMEN ZUHAUSE", "WELCOME HOME"), title: t("Dein Programm. Dein Moment.", "Your programme. Your moment."),
                      text: t("Starte einen Sender oder Titel. Hier kannst du später direkt weiterschauen.", "Start a channel or title. You can pick up right where you left off later.") }}
                    actions={<>
                      {cinemaFeature && <button class="primary" data-focus-key={`feature:${itemKey(cinemaFeature)}`} onClick={() => {
                        if (cinemaFeature.kind === "series") void playSeries(cinemaFeature); else playTitle(cinemaFeature);
                      }}>▶ {t("Abspielen", "Play")}</button>}
                      {cinemaFeature && <button onClick={() => openCinema(cinemaFeature)}>{t("Mehr Infos", "More info")}</button>}
                      {view === "home" ? !cinemaFeature && <button class="primary" onClick={() => go("live")}>{t("Live TV", "Live TV")}</button>
                        : <button onClick={() => openCategory("all")}>{t("Alle Kategorien", "All categories")}</button>}
                    </>} />
                ) : view === "home" && classic ? (
                  <div class="classic-dashboard">
                    <header><h1>{t("Bibliothek", "Library")}</h1><span>{session?.name}</span></header>
                    <div class="classic-deck">
                      <div class="classic-primary" data-focus-zone="library">
                        {([
                          ["live", t("Live-TV", "Live TV")],
                          ["vod", t("Filme", "Movies")],
                          ["series", t("Serien", "Series")],
                        ] as const).map(([id, label]) => <button key={id} data-focus-key={id} onClick={() => goShortcut(id)}>
                          <span class="classic-icon-plate"><LibraryIcon kind={id} /></span>
                          <span class="classic-tile-title">{label}</span>
                        </button>)}
                      </div>
                      <div class="classic-actions" data-focus-zone="actions">
                        {saved.settings.watchHistory && <button data-focus-key="history" onClick={() => goShortcut("history")}>
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z" /></svg>
                          {t("Fortsetzen", "Continue")}
                        </button>}
                        <button data-focus-key="favorites" onClick={() => goShortcut("favorites")}>
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 2 3 6.6 7 .9-5.2 5 1.3 7.1-6.1-3.5-6.1 3.5 1.3-7.1L2 9.5l7-.9z" /></svg>
                          {t("Favoriten", "Favorites")}
                        </button>
                        <button data-focus-key="sport" onClick={() => goShortcut("sport")}>
                          <RailIcon kind="sport" />{t("Sport", "Sports")}
                        </button>
                        <button data-focus-key="multiview" onClick={() => { stop(); setMultiview(true); }}>
                          <MultiviewIcon />Multiview
                        </button>
                        <button data-focus-key="profiles" onClick={() => { profilesFromHome.current = true; setSettingsSection("profiles"); goShortcut("settings"); }}>
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="3.6" /><path d="M4 21v-1.5a8 6 0 0 1 16 0V21z" /></svg>
                          {t("Profile", "Profiles")}
                        </button>
                        <button data-focus-key="settings" onClick={() => { setSettingsSection(null); goShortcut("settings"); }}>
                          <RailIcon kind="settings" />{t("Einstellungen", "Settings")}
                        </button>
                      </div>
                    </div>
                    <small class="version-caption">Version {APP_VERSION}</small>
                  </div>
                ) : view === "home" ? (
                  <Home
                    name={session?.name || ""}
                    catalog={catalog}
                    history={resumeRows}
                    favorites={favoriteRows}
                    program={(i) =>
                      info(i)[0]?.title || t("Keine Programmdaten verfügbar", "No programme data available")
                    }
                    play={(i, pos) => void continueWatching(i, pos)}
                    section={section}
                    logo={(i) => <Logo item={i} />}
                    multiview={() => { stop(); setMultiview(true); }}
                    load={cinemaContext.load}
                  />
                ) : view === "settings" ? (
                  settingsView()
                ) : view === "sport" ? (
                  <SportPage key={pid} id={pid} provider={providerRef.current} channels={openLive} categories={catalog.categories.live}
                    teams={saved.sportTeams?.[pid] || EMPTY_TEAMS} setTeams={(teams) => {
                      changed({ ...savedRef.current, sportTeams: { ...savedRef.current.sportTeams, [pid]: teams } });
                      shareSoon();
                    }}
                    leagues={saved.sportLeagues?.[pid]} setLeagues={(leagues) => {
                      const sportLeagues = { ...savedRef.current.sportLeagues };
                      if (leagues) sportLeagues[pid] = leagues; else delete sportLeagues[pid];
                      changed({ ...savedRef.current, sportLeagues });
                      shareSoon();
                    }}
                    query={query} setQuery={setQuery} ownSearch={cinema} active={!full && !busy} back={sportBack}
                    clock={(at) => clock(at, saved.settings.clockFormat)} play={(channel) => {
                      // Only what the current list still holds may play.
                      const current = catalog.live.find((item) => item.id === channel.id && item.name === channel.name);
                      if (current) void start(current, true);
                      else setMessage(t("Dieser Sender ist nicht mehr in deiner Liste.", "This channel is no longer in your list."));
                    }} />
                ) : view === "history" ? (
                  <>
                    <h1>{t("Fortsetzen", "Continue watching")}</h1>
                    <div
                      class="kind-tabs"
                      role="tablist"
                      aria-label={t("Fortsetzen aufteilen", "Filter continue watching")}
                    >
                      {[
                        ["live", t("Live-TV", "Live TV")],
                        ["series", t("Serien", "Series")],
                        ["vod", t("Filme", "Movies")],
                      ].map(([kind, label]) => (
                        <button
                          role="tab"
                          aria-selected={historyKind === kind}
                          class={historyKind === kind ? "selected" : ""}
                          onClick={() => setHistoryKind(kind)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {visibleHistory.length ? <div class="history-list">
                      {visibleHistory.map((h) => (
                          <div>
                            <button data-focus-key={itemKey(h.item)} onClick={() => void continueWatching(h.item,h.position)}>
                              <Logo item={h.item} />
                              <span>
                                <strong>{h.item.kind === "live" ? h.item.name : titleParts(favoriteTarget(h.item).name).title}</strong>
                                <small>
                                  {h.item.kind === "episode" && favoriteTarget(h.item) !== h.item && `${h.item.name} · `}
                                  {h.item.kind === "live"
                                    ? t("Live-TV", "Live TV")
                                    : fmt(t("Bei {pos} · {dur}", "At {pos} · {dur}"), { pos: time(h.position), dur: time(h.duration) })}
                                </small>
                              </span>
                              <span>▷</span>
                            </button>
                            <button data-focus-key={`remove:${itemKey(h.item)}`}
                              aria-label={`${favoriteTarget(h.item).name} ${t("aus Verlauf entfernen", "remove from history")}`}
                              onClick={() =>
                                changed({
                                  ...savedRef.current,
                                  history: {
                                    ...savedRef.current.history,
                                    [pid]: history.filter(
                                      (v) =>
                                        itemKey(v.item) !== itemKey(h.item),
                                    ),
                                  },
                                })
                              }
                            >
                              {t("Entfernen", "Remove")}
                            </button>
                          </div>
                        ))}
                    </div> : <p class="empty-view">{personalQuery
                      ? t("Keine passenden Titel.", "No matching titles.")
                      : t("Noch nichts angesehen.", "Nothing watched yet.")}</p>}
                  </>
                ) : view === "favorites" ? (
                  <>
                    <h1>{t("Favoriten", "Favorites")}</h1>
                    <div
                      class="kind-tabs"
                      role="tablist"
                      aria-label={t("Favoriten aufteilen", "Filter favorites")}
                    >
                      {[
                        ["live", t("Live-TV", "Live TV")],
                        ["series", t("Serien", "Series")],
                        ["vod", t("Filme", "Movies")],
                      ].map(([kind, label]) => (
                        <button
                          role="tab"
                          aria-selected={favoriteKind === kind}
                          class={favoriteKind === kind ? "selected" : ""}
                          onClick={() => setFavoriteKind(kind)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {visibleFavorites.length ? (
                      <PersonalGrid items={visibleFavorites} poster={favoriteKind !== "live"} resetKey={`${favoriteKind}:${personalQuery}`} renderCard={(item, gridIndex) => card(item, false, gridIndex)} />
                    ) : <p class="empty-view">{personalQuery
                      ? t("Keine passenden Favoriten.", "No matching favorites.")
                      : t("Hier sind noch keine Favoriten gespeichert.", "No favorites here yet.")}</p>}
                  </>
                ) : view === "search" ? (
                  searchResults.length ? (
                    <>
                      <h1>{t("Suchergebnisse", "Search results")}</h1>
                      <PersonalGrid items={searchResults} poster={!searchResults.some((item) => item.kind === "live")} resetKey={personalQuery} renderCard={(item, gridIndex) => card(item, false, gridIndex)} />
                    </>
                  ) : (
                    <div class="empty-view search-empty">
                      <h1>{personalQuery.length >= 2
                        ? t("Keine passenden Titel", "No matching titles")
                        : t("Wonach suchst du?", "What are you looking for?")}</h1>
                      <p>{personalQuery.length >= 2
                        ? t("Versuche einen anderen Suchbegriff.", "Try a different search term.")
                        : t("Mindestens zwei Zeichen eingeben.", "Enter at least two characters.")}</p>
                    </div>
                  )
                ) : (
                  <CatalogBrowser
                    legend={<ShortcutLegend t={t} labels={[
                      t("Elternsperre", "Parental lock"), t("Suche", "Search"),
                      t("Favorit", "Favorite"), t("Sortierung", "Sort"),
                    ]} />}
                    key={view}
                    kind={view === "vod" ? "vod" : "series"}
                    t={t}
                    classic={classic}
                    items={catalog[view === "vod" ? "vod" : "series"]}
                    categories={
                      catalog.categories[view === "vod" ? "vod" : "series"]
                    }
                    category={category}
                    setCategory={(c) => {
                      setCategory(c);
                      setSelectedTitle(null);
                      setDetail(null);
                    }}
                    query={query}
                    selected={cinema ? null : selectedTitle}
                    close={closeCatalogDetail}
                    select={(i) => {
                      if (cinema) { openCinema(i); return; }
                      catalogOrigin.current = {
                        titleTop: document.querySelector(".catalog-title-list")?.scrollTop || 0,
                        categoryTop: document.querySelector(".catalog-browser .category-list")?.scrollTop || 0,
                      };
                      setSelectedTitle(i);
                      void openDetail(i, true);
                    }}
                    favorites={favorites}
                    detail={detail}
                    loadInfo={cinemaContext.load}
                    episodes={episodes}
                    episodeLoad={episodeLoad}
                    reloadEpisodes={(item) => void openDetail(item, true, true)}
                    history={history}
                    watchHistory={saved.settings.watchHistory}
                    toggle={toggleFavorite}
                    play={playTitle}
                    playDirect={playDirect}
                    allowEpisodePreviews={allowEpisodePreviews}
                    emptyReason={catalog.issues
                      .filter((issue) => issue.startsWith(`${view}:`))
                      .map((issue) => issue.slice(view.length + 1).trim())
                      .join(" ") || undefined}
                    onReload={() => void refreshCatalog()}
                  />
                )}
                {catalog.issues.length > 0 && (
                  <div class="catalog-issues" role="status">
                    {catalog.issues.join(" ")}{" "}
                    <button onClick={() => void refreshCatalog()} disabled={refreshing}>
                      {t("Erneut laden", "Reload")}
                    </button>
                  </div>
                )}
              </main>
            )}
            {cinemaTitle && <CinemaTitle key={itemKey(cinemaTitle)} item={detail && itemKey(detail) === itemKey(cinemaTitle) ? detail : cinemaTitle}
              episodes={detail && itemKey(detail) === itemKey(cinemaTitle) ? episodes : EMPTY_ITEMS} episodeLoad={episodeLoad}
              reloadEpisodes={() => void openDetail(cinemaTitle, false, true)} history={history} related={cinemaRelated}
              marked={isFavorite(cinemaTitle)} context={cinemaContext} toggle={toggleFavorite} play={playDirect} ask={playTitle}
              openRelated={(item) => { cinemaTrail.current.push(cinemaTitle); openCinema(item); }} />}
            {externalTitle && !cinema && <TitleDetail item={externalTitle} loadInfo={cinemaContext.load} t={t} panel={externalTitlePanel}
              close={closeExternalTitle} episodes={episodes} history={history}
              episodeLoad={episodeLoad} reloadEpisodes={() => void openDetail(externalTitle, true, true)}
              marked={isFavorite(externalTitle)} toggle={toggleFavorite} play={playTitle} playDirect={playDirect}
              previews={allowEpisodePreviews(externalTitle)} />}
            {(checkoutUrl || amazonFooter) && license.claims?.kind === "trial" && license.allowed && view === "home" && !full && !busy && <button class="checkout-footer" data-focus-key="checkout" onClick={() => {
              goShortcut("settings");
              setSettingsSection("license");
            }}>
              <strong>{license.text}</strong>
              <span>{DADO_AMAZON_STORE ? amazonFooter
                : t("Auf dadopay.pages.dev freischalten", "Unlock at dadopay.pages.dev")}</span>
            </button>}
          </div>
          {editing && modal(t("Profil hinzufügen", "Add profile"), profileForm(true))}
          {full && preview && (
            <div
              class={`fullscreen ${preview.kind === "live" ? "live-player" : "vod-player"} ${status?.state === "error" ? "playback-failed" : ""} ${controlsVisible ? "" : "controls-hidden"}`}
              tabIndex={preview.kind === "live" ? -1 : undefined}
              onMouseMove={showControls}
              onClick={showControls}
            >
              <div ref={surface} class="full-surface" />
              {aspectNotice && <div class="player-aspect-notice" role="status">
                {aspectNotice.value === "fill" ? t("Automatisch", "Automatic")
                  : aspectNotice.value === "fit" ? t("Einpassen", "Fit") : t("Strecken", "Stretch")}
              </div>}
              {preview.kind === "live" && <button class="live-back" onClick={() => leavePlayer()}>
                {t("← Zurück", "← Back")}
              </button>}
              {preview.kind !== "live" && <div class="player-top glass">
                <button onClick={() => leavePlayer()}>{t("← Zurück", "← Back")}</button>
                <span>
                  <small>
                    {trailer ? "TRAILER" : preview.kind === "episode" ? t("SERIE", "SERIES") : t("FILM", "MOVIE")}
                  </small>
                  <strong>{preview.name}</strong>
                </span>
                {!trailer && <button aria-label={t("Favorit", "Favorite")} aria-pressed={isFavorite(preview)}
                  onClick={() => toggleFavorite(preview)}>
                  <FavoriteMark marked={isFavorite(preview)} />
                </button>}
              </div>}
              <div class="player-feedback">
                <PlayerFeedback status={status} t={t} />
                {status?.state === "error" && (
                  <button onClick={() => void startRetry()}>
                    {t("Erneut versuchen", "Try again")}
                  </button>
                )}
              </div>
              {saved.settings.subtitles && p?.subtitle && (
                <div
                  class="subtitles"
                  style={{ fontSize: `${saved.settings.subtitleSize}px` }}
                >
                  {p.subtitle}
                </div>
              )}
              {playerOptions && (
                <div class="player-options glass" aria-label={t("Bildformat", "Aspect ratio")}>
                  {([
                    ["fill", t("Automatisch", "Automatic")],
                    ["fit", t("Einpassen", "Fit")],
                    ["stretch", t("Strecken", "Stretch")],
                  ] as const).map(([value, label]) => (
                    <button key={value} aria-pressed={saved.settings.aspect === value} onClick={() => {
                      applyPlayerAspect(value);
                      setPlayerOptions(false);
                      document.querySelector<HTMLElement>(".player-options-toggle")?.focus();
                    }}>{label}</button>
                  ))}
                </div>
              )}
              {preview.kind === "live" ? <div class="player-controls">
                <div class="on-air">
                  {preview.number ? <span class="on-air-label">{preview.number}</span> : null}
                  <Logo item={preview} />
                  <span class="on-air-copy"><strong>{preview.name}</strong>{now && <small>{now.title}</small>}</span>
                </div>
                <ShortcutLegend t={t} marked={isFavorite(preview)} onAction={(key) => {
                  switch (key) {
                    case "F1": manageParental(); break;
                    case "F2": leavePlayer(true, true); break;
                    case "F3": toggleFavorite(preview); break;
                    case "F4": cycleLiveAspect(); break;
                  }
                }} />
              </div> : <>
                <div class="player-controls">
                <div class="timeline seek-transport">
                  {playToggle()}
                  <span>{time(status?.time || 0)}</span>
                  <div class="seek-bar" onClick={(event) => {
                    const duration = status?.duration || 0;
                    const bounds = event.currentTarget.getBoundingClientRect();
                    if (duration > 0 && bounds.width > 0) {
                      safe(() => p?.seekTo(((event.clientX - bounds.left) / bounds.width) * duration));
                    }
                  }}><progress value={status?.time || 0} max={status?.duration || 1} /></div>
                  <span>{time(status?.duration || 0)}</span>
                </div>
                <div class="transport">
                  <button onClick={() => { p?.refreshTracks(); setTracks(true); }}>Audio</button>
                  <button class="player-options-toggle" aria-expanded={playerOptions}
                    onClick={() => setPlayerOptions(!playerOptions)}>
                    {t("Bildformat", "Aspect ratio")}
                  </button>
                  {following?.source === itemKey(preview) && <button onClick={() => {
                    const position = history.find((entry) => itemKey(entry.item) === itemKey(following.item))?.position || 0;
                    void start(following.item, true, untrackedPlayback.current ? 0 : position, untrackedPlayback.current);
                  }}>{t("Nächste Folge", "Next episode")}</button>}
                </div>
                </div>
              </>}
            </div>
          )}
          {resume &&
            modal(
              t("Wiedergabe fortsetzen?", "Resume playback?"),
              <>
                <p class="modal-copy">
                  {resume.item.name} · {t("Zuletzt gesehen bei", "Last watched at")} {time(resume.position, true)}
                </p>
                <div class={`modal-actions${resume.next ? " episode-choice" : ""}`}>
                  <button
                    class="primary"
                    onClick={() => {
                      const r = resume;
                      setResume(null);
                      void start(r.item, true, r.position);
                    }}
                  >
                    {resume.item.kind !== "episode" ? t("Fortsetzen", "Resume")
                      : resume.duration > resume.position ? fmt(t("Folge {episode} noch {minutes} Minuten anschauen", "Continue episode {episode}, {minutes} minutes left"),
                        { episode: resume.item.episode ?? 1, minutes: Math.ceil((resume.duration - resume.position) / 60) })
                      : fmt(t("Folge {episode} weiter anschauen", "Continue episode {episode}"), { episode: resume.item.episode ?? 1 })}
                  </button>
                  {resume.next && <button onClick={() => {
                    const next = resume.next!;
                    setResume(null);
                    void start(next, true);
                  }}>
                    {fmt((resume.next.season ?? 1) === (resume.item.season ?? 1) ? t("Folge {episode} anschauen", "Watch episode {episode}")
                      : t("Staffel {season} · Folge {episode} anschauen", "Watch season {season} · episode {episode}"),
                      { season: resume.next.season ?? 1, episode: resume.next.episode ?? 1 })}
                  </button>}
                  <button
                    onClick={() => {
                      const r = resume;
                      setResume(null);
                      void start(r.item, true, 0);
                    }}
                  >
                    {t("Von vorne anfangen", "Start from beginning")}
                  </button>
                  <button onClick={() => setResume(null)}>{t("Abbrechen", "Cancel")}</button>
                </div>
              </>,
            )}
          {tracks &&
            modal(
              preview && preview.kind !== "live" ? "Audio" : t("Ton & Untertitel", "Audio & subtitles"),
              <>
                <div class="track-sections">
                  <section>
                    <h2>{t("Tonspuren", "Audio tracks")}</h2>
                    {status?.tracks.some((track) => track.type === "AUDIO") ? (
                      <div class="track-choices">
                        {status.tracks.filter((track) => track.type === "AUDIO").map((track) => (
                          <button onClick={() => safe(() => p?.selectTrack(track))}>{track.label}</button>
                        ))}
                      </div>
                    ) : (
                      <p class="muted">{t("Keine umschaltbaren Tonspuren verfügbar.", "No alternate audio tracks available.")}</p>
                    )}
                  </section>
                  <section>
                    <h2>{t("Untertitel", "Subtitles")}</h2>
                    <div class="track-choices">
                      <button onClick={() => {
                        p?.subtitleOff();
                        setting("subtitles", false);
                      }}>
                        {t("Aus", "Off")}
                      </button>
                      {status?.tracks.filter((track) => track.type === "TEXT").map((track) => (
                        <button onClick={() => safe(() => {
                          p?.selectTrack(track);
                          setting("subtitles", true);
                        })}>
                          {track.label}
                        </button>
                      ))}
                    </div>
                  </section>
                </div>
                <div class="modal-actions tracks-done">
                  <button onClick={() => setTracks(false)}>{t("Zurück zum Player", "Back to player")}</button>
                </div>
              </>,
            )}
        </>
      )}
      {multiview && <Multiview
        channels={catalog.live} categories={catalog.categories.live} isFavorite={isFavorite}
        settings={saved.settings} t={t} keys={multiviewKeys}
        authorize={(item) => parental.request(savedRef.current.activeProfile || "", item)}
        streamUrl={(item) => session?.kind === "Xtream" && providerRef.current
          ? providerRef.current.stream("live", item.id, "m3u8") : item.url}
        close={() => {
          setMultiview(false);
          requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-focus-key="multiview"]')?.focus());
        }}
      />}
      <ParentalPanel controls={parental} catalog={catalog} profile={session} onChange={()=>parentalRepaint(n=>n+1)}/>
      {message && (
        <div class="notification" role="alert">
          <span>{message}</span>
          <button aria-label={t("Meldung schließen", "Dismiss message")} onClick={() => setMessage("")}>
            ×
          </button>
        </div>
      )}
      {removeConfirm &&
        modal(
          fmt(t("Profil {name} entfernen?", "Remove profile {name}?"), { name: removeConfirm.name }),
          <>
            <p class="modal-copy">
              {t(
                "Die Zugangsdaten werden auf diesem Gerät gelöscht. Du musst sie danach neu eingeben.",
                "The credentials will be deleted on this device. You will need to enter them again afterwards.",
              )}
            </p>
            <div class="modal-actions">
              <button ref={removeCancelRef} type="button" onClick={cancelRemoveProfile}>
                {t("Abbrechen", "Cancel")}
              </button>
              <button type="button" class="profile-remove" onClick={() => void confirmRemoveProfile(removeConfirm)}>
                {t("Entfernen", "Remove")}
              </button>
            </div>
          </>,
        )}
      {exit &&
        modal(
          t("Dado Player beenden?", "Close Dado Player?"),
          <>
            <p class="modal-copy">{t("Profile und Wiedergabefortschritt bleiben gespeichert.", "Profiles and watch progress remain saved.")}</p>
            <div class="modal-actions">
              <button onClick={() => setExit(false)}>{t("Weitersehen", "Keep watching")}</button>
              <button onClick={() => {
                record();
                p?.stop();
                exitApp();
              }}>
                {t("Beenden", "Quit")}
              </button>
            </div>
          </>,
        )}
    </>
  );
  async function startRetry() {
    const item = previewRef.current;
    if (!item) return;
    const untracked = untrackedPlayback.current;
    stop();
    await start(item, true, 0, untracked);
  }
}

function PlayerFeedback({ status, t }: { status: Player["status"] | undefined; t: (de: string, en: string) => string }) {
  if(status?.notice)return <p class="muted" role="status">{status.notice}</p>;
  return status?.state === "loading" ? (
    <p class="muted" role="status">
      {t("Stream wird geladen …", "Loading stream …")} {status.buffer}%
    </p>
  ) : status?.state === "error" ? (
    <p class="error" role="alert">
      {status.error}
    </p>
  ) : status?.state === "ended" ? (
    <p>{t("Wiedergabe beendet.", "Playback ended.")}</p>
  ) : null;
}

function Root() {
  const [initial, setInitial] = useState<Saved>(load);
  const [exitOpen, setExitOpen] = useState(false);
  setActiveLanguage(initial.settings.language);
  useLayoutEffect(() => applyColours(initial.settings), []);
  useEffect(() => {
    window.dadoTvBoot?.ready();
    registerKeys();
    resizeCanvas();
  }, []);
  const t = (de: string, en: string) => translate(initial.settings.language, de, en);

  if (initial.settings.termsAccepted < TERMS_VERSION) {
    const copy = termsLocale(initial.settings.language);
    const updateLanguage = (language: AppLanguage) => {
      const next: Saved = {
        ...initial,
        settings: { ...initial.settings, language },
      };
      setActiveLanguage(language);
      setInitial(next);
      try { save(next); } catch { /* Best effort before entering main app. */ }
    };
    const acceptTerms = () => {
      const next: Saved = {
        ...initial,
        settings: { ...initial.settings, termsAccepted: TERMS_VERSION },
      };
      try { save(next); } catch { /* Still allow entering this session. */ }
      setInitial(next);
    };
    const declineTerms = () => {
      if (webosTv()) webosHome();
      else setExitOpen(true);
    };
    return (
      <>
        <TermsGate
          language={initial.settings.language}
          onLanguage={updateLanguage}
          onAccept={acceptTerms}
          onDecline={declineTerms}
        />
        {exitOpen && (
          <div
            class="scrim"
            onKeyDown={(e) => {
              if (isBackKey(e)) {
                e.preventDefault();
                e.stopPropagation();
                setExitOpen(false);
              } else if (e.key.startsWith("Arrow")) {
                e.preventDefault();
                e.stopPropagation();
                const dialog = e.currentTarget.querySelector(".modal");
                if (dialog) moveFocus(e.key, dialog);
              }
            }}
          >
            <section class="modal glass" role="dialog" aria-modal="true" aria-label={t("Dado Player beenden?", "Close Dado Player?")}>
              <h1>{t("Dado Player beenden?", "Close Dado Player?")}</h1>
              <p class="modal-copy">{copy.decline}</p>
              <div class="modal-actions">
                <button autoFocus onClick={() => setExitOpen(false)}>{t("Abbrechen", "Cancel")}</button>
                <button onClick={() => exitApp()}>{t("Beenden", "Quit")}</button>
              </div>
            </section>
          </div>
        )}
      </>
    );
  }
  return <App initialSaved={initial} />;
}

render(<Root />, document.getElementById("app")!);
