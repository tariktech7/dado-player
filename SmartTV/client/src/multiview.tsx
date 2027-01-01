import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { flushSync } from "preact/compat";
import { tvMediaUrl, watchGoogleTiles } from "./google-tv";
import { GoogleTvTile } from "./multiview-google";
import { canUseSamsungTiles, oldSamsungMode, samsungMultiview, SamsungTile, SinglePlayerTile, type TileState } from "./multiview-samsung";
import { focusables, isBackKey, keepScreenAwake, moveFocus, refreshScreenAwake, webosTv } from "./platform";
import type { Category, Item, Settings } from "./types";
import { VirtualChannels } from "./virtual-channels";
import policy from "../../../shared/product-policy.json" with { type: "json" };
import "./multiview.css";

type Layout = 2 | 4;
type Assignment = Item & { revision: number };
const channelLabel = (name: string) =>
  name.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069\ue000-\uf8ff\ufeff\ufffd]/g, "").trim() || "—";
type Translate = (de: string, en: string) => string;
type KeyHandler = { current: ((event: KeyboardEvent) => void) | null };

export function MultiviewIcon({ count = 4 }: { count?: Layout }) {
  return <svg aria-hidden="true" viewBox="0 0 48 32" fill="none" stroke="currentColor"
    stroke-width="2.5" stroke-linecap="round">
    <rect x="3" y="3" width="42" height="26" rx="4" />
    <path d={count === 4 ? "M24 3v26M3 16h42" : "M24 3v26"} />
  </svg>;
}

const noticeStorage = "dado.tv.multiview-notice";
const singleNoticeStorage = "dado.tv.multiview-single-notice";
const singleStorage = "dado.tv.multiview-single";

type ReportState = (state: TileState | null) => void;

function TileVideo({ item, audible, timeout, t, onState }: {
  item: Item; audible: boolean; timeout: number; t: Translate; onState?: ReportState;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const audibleRef = useRef(audible);
  audibleRef.current = audible;
  const [status, setStatus] = useState<TileState>("loading");
  const report = useRef(onState);
  report.current = onState;
  useEffect(() => { report.current?.(status); }, [status]);
  useEffect(() => () => report.current?.(null), []);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let retry: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let playedAt = 0;
    let lastProgressAt = 0;
    let lastTime = 0;
    let restoring = false;
    const url = tvMediaUrl(item.url);
    const failed = () => {
      if (!active || restoring || !video.hasAttribute("src")) return;
      restoring = true;
      clearTimeout(timer);
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (playedAt && Date.now() - playedAt >= 30_000) attempts = 0;
      playedAt = 0;
      if (attempts >= 2) {
        setStatus("failed");
        return;
      }
      setStatus("loading");
      retry = setTimeout(() => {
        restoring = false;
        video.src = url;
        visibility();
      }, 400 * attempts++);
    };
    const waiting = () => {
      clearTimeout(timer);
      timer = setTimeout(failed, playedAt ? policy.tvLiveBufferingMs : timeout * 1000);
    };
    const playing = () => {
      clearTimeout(timer);
      if (active) {
        if (restoring) return;
        playedAt = Date.now();
        lastProgressAt = playedAt;
        lastTime = video.currentTime;
        video.muted = !audibleRef.current;
        setStatus("ready");
      }
    };
    const visibility = () => {
      if (document.hidden) {
        clearTimeout(timer);
        video.pause();
      } else if (video.hasAttribute("src")) {
        waiting();
        void video.play().catch(failed);
      }
    };
    video.muted = true;
    video.addEventListener("playing", playing);
    video.addEventListener("waiting", waiting);
    video.addEventListener("error", failed);
    video.addEventListener("ended", failed);
    document.addEventListener("visibilitychange", visibility);
    video.src = url;
    visibility();
    const progressWatch = setInterval(() => {
      if (document.hidden || restoring || !playedAt || video.paused) return;
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastProgressAt = Date.now();
      } else if (Date.now() - lastProgressAt >= policy.tvLiveBufferingMs) failed();
    }, 1000);
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(retry);
      clearInterval(progressWatch);
      document.removeEventListener("visibilitychange", visibility);
      video.removeEventListener("playing", playing);
      video.removeEventListener("waiting", waiting);
      video.removeEventListener("error", failed);
      video.removeEventListener("ended", failed);
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [item.url, timeout]);
  useLayoutEffect(() => {
    if (ref.current) ref.current.muted = !audible;
  }, [audible]);
  return <>
    <video ref={ref} playsInline preload="none" aria-hidden="true" />
    {status !== "ready" && <span class="multiview-video-status" data-mv-unavailable={status === "failed" ? "" : undefined}>
      {status === "loading" ? t("Lädt …", "Loading…") : t("Stream nicht verfügbar", "Stream unavailable")}
    </span>}
  </>;
}

function StreamTile({ item, index, audible, visible, expanded, fullscreen, nativeSamsung, singleSamsung, mixedSamsung, nativeGoogle, settings, timeout, t, onState }: {
  item: Item; index: number; audible: boolean; visible: boolean; expanded: boolean;
  fullscreen: boolean; nativeSamsung: boolean; singleSamsung: boolean; mixedSamsung: boolean; nativeGoogle: boolean; settings: Settings; timeout: number; t: Translate; onState: ReportState;
}) {
  if (singleSamsung) return <SinglePlayerTile item={item} settings={settings} visible={visible} expanded={expanded}
    loading={t("Lädt …", "Loading…")} unavailable={t("Stream nicht verfügbar", "Stream unavailable")} onState={onState} />;
  if (nativeGoogle) return <GoogleTvTile item={item} audible={audible} visible={visible} expanded={expanded}
    timeout={timeout} userAgent={settings.userAgent} loading={t("Lädt …", "Loading…")}
    unavailable={t("Stream nicht verfügbar", "Stream unavailable")} onState={onState} />;
  return nativeSamsung || (mixedSamsung && index === 0)
    ? <SamsungTile mixed={mixedSamsung} item={item} index={index} audible={audible} visible={visible} expanded={expanded} fullscreen={fullscreen}
        timeout={timeout} loading={t("Lädt …", "Loading…")} unavailable={t("Stream nicht verfügbar", "Stream unavailable")}
        onState={onState} />
    : <TileVideo item={item} audible={audible} timeout={timeout} t={t} onState={onState} />;
}

export function Multiview({ channels, categories, settings, authorize, streamUrl, close, keys, t, isFavorite }: {
  channels: Item[]; categories: Category[]; settings: Settings;
  authorize: (item: Item) => Promise<boolean>; streamUrl: (item: Item) => string;
  close: () => void; keys: KeyHandler; t: Translate;
  isFavorite: (item: Item) => boolean;
}) {
  const root = useRef<HTMLElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const selecting = useRef(false);
  const timeout = settings.timeoutSeconds;
  const samsungLimit = samsungMultiview();
  const [oldSamsung] = useState(oldSamsungMode);
  const [samsungMode, setSamsungMode] = useState(() => {
    try { return oldSamsung && localStorage.getItem(singleStorage) ? "one" : oldSamsung; } catch { return oldSamsung; }
  });
  const singleSamsung = samsungMode === "one", mixedSamsung = samsungMode === "two";
  const [secondFailed, setSecondFailed] = useState(false);
  const [layout, setLayout] = useState<Layout | null>(samsungLimit ? 2 : null);
  const [tiles, setTiles] = useState<(Assignment | null)[]>(() => samsungLimit ? [null, null] : []);
  const [audible, setAudible] = useState<number | null>(null);
  // Shown once per device. LG explains its single stream in the layout choice.
  const noticeKey = singleSamsung ? singleNoticeStorage : noticeStorage;
  const [notice, setNotice] = useState(() => {
    if (webosTv()) return false;
    try { return !localStorage.getItem(noticeKey); } catch { return true; }
  });
  const closeNotice = () => {
    try { localStorage.setItem(noticeKey, "1"); } catch { /* It only appears again next time. */ }
    setNotice(false);
    setSecondFailed(false);
  };
  const toggleSamsungMode = () => {
    const next = singleSamsung ? "two" : "one";
    try {
      if (next === "one") localStorage.setItem(singleStorage, "1"); else localStorage.removeItem(singleStorage);
    } catch { /* The choice lasts until Multiview closes. */ }
    setSamsungMode(next);
  };
  const [focusTile, setFocusTile] = useState(0);
  const [full, setFull] = useState<number | null>(null);
  const [parked, setParked] = useState(false);
  const fullscreenEntered = useRef(0);
  const [controls, setControls] = useState(false);
  const controlsTimer = useRef<ReturnType<typeof setTimeout>>();
  const showControls = () => {
    clearTimeout(controlsTimer.current);
    setControls(true);
    controlsTimer.current = setTimeout(() => setControls(false), 2500);
  };
  useEffect(() => () => clearTimeout(controlsTimer.current), []);
  useLayoutEffect(() => {
    if (full === null) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setParked(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [full]);
  const [picker, setPicker] = useState<number | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [returnCategory, setReturnCategory] = useState<string | null>(null);
  useEffect(() => () => { mounted.current = false; }, []);
  const singleStream = webosTv() || singleSamsung;
  // Decide the engine once. A flipping capability check during a rerender
  // (e.g. an audio switch) would swap the tile component and reopen it.
  const [nativeSamsung] = useState(canUseSamsungTiles);
  // The app answers at once, long before a channel can be chosen.
  const [nativeGoogle, setNativeGoogle] = useState(false);
  useEffect(() => watchGoogleTiles(() => setNativeGoogle(true)), []);
  // Keep the display awake only while a tile actually plays (or recovers after
  // playing). An assigned but failed or never started tile releases the hold.
  const playback = useRef(new Map<number, { state: TileState; played: boolean }>());
  const [awake, setAwake] = useState(false);
  const [started, setStarted] = useState(0);
  const interruptedAt = useRef(0);
  const tileState = (index: number, state: TileState | null) => {
    const entries = playback.current;
    const previous = entries.get(index);
    if (state === null) entries.delete(index);
    else entries.set(index, { state, played: state === "ready" || (state === "loading" && !!previous?.played) });
    if (!mounted.current) return;
    if (state === "ready" && previous?.state !== "ready") setStarted(count => count + 1);
    setAwake([...entries.values()].some(entry => entry.state === "ready" || entry.played));
    // With a single decoder or provider connection the windows stop each other in turn.
    const interrupted = mixedSamsung && state === "loading" && previous?.state === "ready" && entries.size > 1;
    const alternating = interrupted && Date.now() - interruptedAt.current < 60_000;
    if (interrupted) interruptedAt.current = Date.now();
    if (alternating) try { localStorage.setItem(singleStorage, "1"); } catch { /* Tried again next time. */ }
    if (alternating || (mixedSamsung && state === "failed" && entries.size > 1)) {
      clearTimeout(controlsTimer.current);
      setControls(false);
      setFull(null);
      setParked(false);
      setSamsungMode("one");
      setSecondFailed(true);
      setNotice(true);
    }
  };
  useEffect(() => awake ? keepScreenAwake() : undefined, [awake]);
  // A reopened AVPlay or video element must not leave the idle timer re-armed.
  useEffect(() => { if (started > 1) refreshScreenAwake(); }, [started]);

  const favoriteCategory = "@favorites";
  const categoryRows = [
    { id: "", name: t("Alle Sender", "All channels") },
    { id: favoriteCategory, name: t("Favoriten", "Favorites") },
    ...categories,
  ];
  // A stable list keeps the scroll position while the app around it rerenders.
  const visibleChannels = useMemo(() => opened === favoriteCategory ? channels.filter(isFavorite)
    : opened ? channels.filter(channel => channel.category === opened) : channels,
  [opened, picker, channels.length]);

  useLayoutEffect(() => {
    const element = grid.current;
    if (!element || layout === null || full !== null) return;
    const size = () => {
      const gap = parseFloat(getComputedStyle(element).getPropertyValue('--multiview-grid-gap'));
      const caption = 30;
      const fit = (columns: number) => {
        const rows = layout / columns;
        return Math.min((element.clientWidth - gap * (columns - 1)) / columns,
          ((element.clientHeight - gap * (rows - 1)) / rows - caption) * 16 / 9);
      };
      const columns = fit(1) > fit(2) ? 1 : 2;
      element.style.gridTemplateColumns = `repeat(${columns}, ${Math.max(1, Math.floor(fit(columns)))}px)`;
    };
    size();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(size) : null;
    observer?.observe(element);
    window.addEventListener("resize", size);
    return () => { observer?.disconnect(); window.removeEventListener("resize", size); };
  }, [layout, full]);
  const placeFocus = () => {
    const selector = notice ? ".multiview-notice button" : full !== null ? ".multiview-grid-full" : picker !== null
      ? opened !== null ? "[data-mv-channel]" : "[data-mv-category]"
      : layout === null ? "[data-mv-layout]" : '[data-mv-tile="' + focusTile + '"]';
    const elements = root.current?.querySelectorAll<HTMLButtonElement>(selector);
    if (!elements?.length) {
      root.current?.querySelector<HTMLButtonElement>(".multiview-picker button")?.focus();
      return;
    }
    const previous = picker !== null && opened === null && returnCategory !== null
      ? Array.from(elements).find(button => button.dataset.mvCategory === returnCategory) : undefined;
    (previous || elements[0]).focus({ preventScroll: true });
  };
  useLayoutEffect(placeFocus, [notice, layout, picker, opened, full]);

  const back = () => {
    if (notice) { closeNotice(); return; }
    if (selecting.current) return;
    if (opened !== null) {
      setReturnCategory(opened);
      setOpened(null);
    } else if (picker !== null) setPicker(null);
    else if (full !== null) {
      clearTimeout(controlsTimer.current);
      setControls(false);
      setParked(false);
      setFull(null);
    }
    else close();
  };
  useLayoutEffect(() => {
    keys.current = event => {
      const area = root.current?.querySelector(".multiview-notice") || root.current?.querySelector(".multiview-picker") || root.current;
      if (isBackKey(event) || event.key === "Backspace") {
        event.preventDefault();
        if (!event.repeat) back();
      } else if (full !== null) {
        if (event.key === "Tab" || event.key.startsWith("Arrow") ||
            event.key === "Enter" || event.keyCode === 13) {
          event.preventDefault();
          if (!event.repeat && !((event.key === "Enter" || event.keyCode === 13) && replaceFailed(full)))
            showControls();
        }
      } else if (event.key === "Tab" && area) {
        event.preventDefault();
        const controls = focusables(area);
        const index = controls.indexOf(document.activeElement as HTMLElement);
        const next = index < 0 ? 0 : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
        controls[next]?.focus();
      } else if (event.key.startsWith("Arrow")) {
        event.preventDefault();
        if (area) moveFocus(event.key, area);
      } else if ((event.key === "Enter" || event.keyCode === 13) && event.repeat) {
        event.preventDefault();
      }
    };
    return () => { keys.current = null; };
  });

  const chooseLayout = (count: Layout) => {
    setTiles(Array.from({ length: count }, () => null));
    setLayout(count);
  };
  const openPicker = (index: number) => {
    setFocusTile(index);
    setReturnCategory(null);
    setPicker(index);
  };
  const replaceFailed = (index: number) => {
    if (!grid.current?.querySelector(`[data-mv-tile="${index}"] [data-mv-unavailable]`)) return false;
    if (full !== null) {
      clearTimeout(controlsTimer.current);
      setControls(false);
      setParked(false);
      setFull(null);
    }
    openPicker(index);
    return true;
  };
  const chooseChannel = async (item: Item, index: number) => {
    if (selecting.current) return;
    selecting.current = true;
    try {
      if (!await authorize(item) || !mounted.current) return;
      // These windows play the channel exactly as Live TV does.
      const stream = oldSamsung || nativeGoogle ? item : { ...item, url: streamUrl(item) };
      setTiles(previous => previous.map((entry, slot) =>
        slot === index ? { ...stream, revision: (entry?.revision ?? 0) + 1 } : entry));
      setAudible(index);
      setOpened(null);
      setPicker(null);
    } finally {
      selecting.current = false;
      if (mounted.current && document.activeElement?.closest(".multiview") == null)
        requestAnimationFrame(placeFocus);
    }
  };

  return <section ref={root} class={layout === null ? "multiview multiview-setup" : "multiview multiview-screen"}
    data-fullscreen={full !== null}
    role="dialog" aria-modal="true" aria-label="Multiview">
    {layout === null ? <div class="multiview-dialog">
      <header><h2>Multiview</h2><button onClick={back} aria-label={t("Schließen", "Close")}>×</button></header>
      <div class="multiview-options">
        {([2, 4] as const).map(count => <button key={count} data-mv-layout
          aria-label={count + " " + t("Fenster", "windows")} onClick={() => chooseLayout(count)}>
          <MultiviewIcon count={count} /><strong>{count}</strong>
        </button>)}
      </div>
      {singleStream && <p class="multiview-platform-note">
        {t("LG webOS spielt jeweils den ausgewählten Sender ab. Die übrigen Sender bleiben im Raster gespeichert.",
          "LG webOS plays the selected channel. Other channels stay assigned to the grid.")}
      </p>}
    </div> : <>
      <header hidden={full !== null && !controls} class={`classic-header multiview-header${full !== null ? " multiview-header-full" : oldSamsung === "two" ? " multiview-header-modes" : ""}`}>
        <button class={`menu-back classic-back multiview-control${full !== null ? " multiview-fullscreen-back" : ""}`} onClick={back}>
          {t("‹ Zurück", "‹ Back")}
        </button>
        {full === null && <>
          <h1>Multiview</h1>
          <button class="menu-back multiview-control" disabled={!tiles[focusTile]} onClick={() => openPicker(focusTile)}>
            {t("Sender ändern", "Change channel")}
          </button>
          {oldSamsung === "two" && <button class="menu-back multiview-control" onClick={toggleSamsungMode}>
            {singleSamsung ? t("Zwei Bilder", "Two pictures") : t("Nur ein Bild", "One picture")}
          </button>}
        </>}
      </header>
      <div ref={grid} tabIndex={full === null ? undefined : -1}
        onMouseMove={full === null ? undefined : () => {
          if (Date.now() - fullscreenEntered.current >= 250) showControls();
        }} class={`multiview-grid${full !== null ? " multiview-grid-full" : ""}`}>
        {tiles.map((item, index) => {
          const visible = full === null || full === index;
          return <button key={index} data-mv-tile={index} class="multiview-tile"
            data-visible={visible} tabIndex={full === null ? 0 : -1}
            aria-hidden={full !== null}
            aria-label={item ? channelLabel(item.name) : `${t("Sender hinzufügen", "Add channel")} ${index + 1}`}
            aria-pressed={item ? audible === index : undefined}
            onFocus={() => setFocusTile(index)}
            onClick={() => {
              if (replaceFailed(index)) return;
              if (full !== null) { showControls(); return; }
              if (!item) openPicker(index);
              else if (audible === index) {
                fullscreenEntered.current = Date.now();
                flushSync(() => { setControls(false); setFull(index); });
              }
              else setAudible(index);
            }}>
            <span class={oldSamsung ? "multiview-picture multiview-picture-plain" : "multiview-picture"}>
              {item ? (!parked || visible) && (!singleStream || audible === index)
                ? <StreamTile key={item.revision} item={mixedSamsung ? { ...item, url: streamUrl(item) } : item} index={index} audible={audible === index}
                    visible={visible && picker === null} expanded={full === index} fullscreen={full !== null}
                    nativeSamsung={nativeSamsung} singleSamsung={singleSamsung} mixedSamsung={mixedSamsung} nativeGoogle={nativeGoogle} settings={settings} timeout={timeout} t={t}
                    onState={state => tileState(index, state)} />
                : <span class="multiview-video-status">{t("Zum Abspielen auswählen", "Select to play")}</span>
                : <span class="multiview-add" aria-hidden="true">+</span>}
            </span>
            <span class="multiview-name">
              {item && channelLabel(item.name)}{item && audible === index &&
              <span class="multiview-audio" title={t("Ton aktiv", "Audio active")} aria-hidden="true" />}
            </span>
          </button>;
        })}
      </div>
      {picker !== null && <div class="multiview-picker">
        <div class="multiview-dialog" role="dialog" aria-modal="true" aria-label={t("Sender auswählen", "Choose a channel")}>
          <header><h2>{opened === null ? t("Kategorien", "Categories") : categoryRows.find(row => row.id === opened)?.name}</h2>
            <button onClick={back} aria-label={t("Zurück", "Back")}>‹</button></header>
          {opened === null ? <div class="multiview-picker-list" data-focus-zone="multiview-picker">
            {categoryRows.map(row => <button key={row.id} data-mv-category={row.id}
              onClick={() => setOpened(row.id)}>{row.name} <span aria-hidden="true">›</span></button>)}
          </div> : <VirtualChannels items={visibleChannels} density="comfortable" leaveTop
            empty={t("Keine Sender in dieser Kategorie.", "No channels in this category.")}
            row={item => <button data-mv-channel onClick={() => void chooseChannel(item, picker)}>
              {channelLabel(item.name)}</button>} />}
        </div>
      </div>}
    </>}
    {notice && <div class="multiview-notice">
      <div class="multiview-dialog" role="alertdialog" aria-modal="true" aria-label={t("Hinweis zu Multiview", "About Multiview")}>
        <header><h2>{t("Hinweis zu Multiview", "About Multiview")}</h2></header>
        <p>{secondFailed ? t("Zwei Bilder gleichzeitig liefen nicht. Entweder schafft der Fernseher nur eines oder dein Anbieter erlaubt nur eine Verbindung. Multiview zeigt jetzt den ausgewählten Sender. Mit „Zwei Bilder“ oben kannst du es noch einmal versuchen.",
          "Two pictures at once did not play. Either this TV can only show one, or your provider allows only one connection. Multiview now shows the selected channel. Use “Two pictures” at the top to try again.") : singleSamsung ? t("Dieser Fernseher kann immer nur einen Sender gleichzeitig zeigen. Belege beide Fenster und wechsle mit OK, der andere Sender bleibt gespeichert.",
          "This TV can only show one channel at a time. Fill both windows and switch with OK. The other channel stays assigned.") : t("Multiview spielt mehrere Sender gleichzeitig. Erlaubt dein Anbieter nur eine Verbindung, kann es immer wieder zu Stopps und Rucklern kommen.",
          "Multiview plays several channels at once. If your provider allows only one connection, playback can stop and stutter repeatedly.")}</p>
        <button onClick={closeNotice}>{t("Verstanden", "Got it")}</button>
      </div>
    </div>}
  </section>;
}
