import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { tvMediaUrl } from "./google-tv";
import { focusables, isBackKey, moveFocus, screensaver, webosTv } from "./platform";
import type { Category, Item } from "./types";
import "./multiview.css";

type Layout = 2 | 4;
type Translate = (de: string, en: string) => string;
type KeyHandler = { current: ((event: KeyboardEvent) => void) | null };

export function MultiviewIcon({ count = 4 }: { count?: Layout }) {
  return <svg aria-hidden="true" viewBox="0 0 48 32" fill="none" stroke="currentColor"
    stroke-width="2.5" stroke-linecap="round">
    <rect x="3" y="3" width="42" height="26" rx="4" />
    <path d={count === 4 ? "M24 3v26M3 16h42" : "M24 3v26"} />
  </svg>;
}

function TileVideo({ item, audible, timeout, t }: {
  item: Item; audible: boolean; timeout: number; t: Translate;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const audibleRef = useRef(audible);
  audibleRef.current = audible;
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const failed = () => {
      if (!active || !video.hasAttribute("src")) return;
      clearTimeout(timer);
      video.pause();
      video.removeAttribute("src");
      video.load();
      setStatus("failed");
    };
    const waiting = () => {
      clearTimeout(timer);
      timer = setTimeout(failed, timeout * 1000);
    };
    const playing = () => {
      clearTimeout(timer);
      if (active) {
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
    video.src = tvMediaUrl(item.url);
    visibility();
    return () => {
      active = false;
      clearTimeout(timer);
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
    {status !== "ready" && <span class="multiview-video-status">
      {status === "loading" ? t("Lädt …", "Loading…") : t("Stream nicht verfügbar", "Stream unavailable")}
    </span>}
  </>;
}

export function Multiview({ channels, categories, timeout, authorize, streamUrl, close, keys, t, suspended, onFullscreen }: {
  channels: Item[]; categories: Category[]; timeout: number;
  authorize: (item: Item) => Promise<boolean>; streamUrl: (item: Item) => string;
  close: () => void; keys: KeyHandler; t: Translate;
  suspended: boolean; onFullscreen: (item: Item) => void;
}) {
  const root = useRef<HTMLElement>(null);
  const mounted = useRef(true);
  const selecting = useRef(false);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [tiles, setTiles] = useState<(Item | null)[]>([]);
  const [audible, setAudible] = useState<number | null>(null);
  const [focusTile, setFocusTile] = useState(0);
  const [picker, setPicker] = useState<number | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [returnCategory, setReturnCategory] = useState<string | null>(null);
  useEffect(() => () => { mounted.current = false; }, []);
  const singleStream = webosTv();
  const hasStream = audible !== null;
  useEffect(() => {
    if (!hasStream) return;
    screensaver(false);
    return () => screensaver(true);
  }, [hasStream]);

  const categoryRows = [{ id: "", name: t("Alle Sender", "All channels") }, ...categories];
  const visibleChannels = opened ? channels.filter(channel => channel.category === opened) : channels;
  const placeFocus = () => {
    if (suspended) return;
    const selector = picker !== null
      ? opened !== null ? "[data-mv-channel]" : "[data-mv-category]"
      : layout === null ? "[data-mv-layout]" : '[data-mv-tile="' + focusTile + '"]';
    const elements = root.current?.querySelectorAll<HTMLButtonElement>(selector);
    if (!elements?.length) {
      root.current?.querySelector<HTMLButtonElement>(".multiview-picker button")?.focus();
      return;
    }
    const previous = picker !== null && opened === null && returnCategory !== null
      ? Array.from(elements).find(button => button.dataset.mvCategory === returnCategory) : undefined;
    (previous || elements[0]).focus();
  };
  useLayoutEffect(placeFocus, [layout, picker, opened, suspended]);

  const back = () => {
    if (selecting.current) return;
    if (opened !== null) {
      setReturnCategory(opened);
      setOpened(null);
    } else if (picker !== null) setPicker(null);
    else close();
  };
  useLayoutEffect(() => {
    keys.current = event => {
      const area = root.current?.querySelector(".multiview-picker") || root.current;
      if (isBackKey(event) || event.key === "Backspace") {
        event.preventDefault();
        if (!event.repeat) back();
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
  const chooseChannel = async (item: Item, index: number) => {
    if (selecting.current) return;
    selecting.current = true;
    try {
      if (!await authorize(item) || !mounted.current) return;
      const stream = { ...item, url: streamUrl(item) };
      setTiles(previous => previous.map((entry, slot) => slot === index ? stream : entry));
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
    hidden={suspended} role="dialog" aria-modal="true" aria-label="Multiview">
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
      <header class="multiview-header">
        <button onClick={back}>‹ {t("Zurück", "Back")}</button>
        <h1>Multiview</h1>
        <button disabled={!tiles[focusTile]} onClick={() => openPicker(focusTile)}>
          {t("Sender ändern", "Change channel")}
        </button>
      </header>
      <div class={`multiview-grid multiview-grid-${layout}`}>
        {tiles.map((item, index) => <button key={index} data-mv-tile={index}
          class="multiview-tile"
          aria-label={item?.name || `${t("Sender hinzufügen", "Add channel")} ${index + 1}`}
          aria-pressed={item ? audible === index : undefined}
          onFocus={() => setFocusTile(index)}
          onClick={() => {
            if (!item) openPicker(index);
            else if (audible === index) onFullscreen(item);
            else setAudible(index);
          }}>
          <span class="multiview-picture">
            {item ? (!singleStream || (!suspended && audible === index))
              ? <TileVideo key={item.id + item.url} item={item} audible={!suspended && audible === index} timeout={timeout} t={t} />
              : <span class="multiview-video-status">{t("Zum Abspielen auswählen", "Select to play")}</span>
              : <span class="multiview-add" aria-hidden="true">+</span>}
          </span>
          <span class="multiview-name">
            {item?.name}{item && audible === index && <span aria-label={t("Ton aktiv", "Audio active")}> ◖))</span>}
          </span>
        </button>)}
      </div>
      {picker !== null && <div class="multiview-picker">
        <div class="multiview-dialog" role="dialog" aria-modal="true" aria-label={t("Sender auswählen", "Choose a channel")}>
          <header><h2>{opened === null ? t("Kategorien", "Categories") : categoryRows.find(row => row.id === opened)?.name}</h2>
            <button onClick={back} aria-label={t("Zurück", "Back")}>‹</button></header>
          <div class="multiview-picker-list" data-focus-zone="multiview-picker">
            {opened === null ? categoryRows.map(row => <button key={row.id} data-mv-category={row.id}
              onClick={() => setOpened(row.id)}>{row.name} <span aria-hidden="true">›</span></button>)
              : visibleChannels.length ? visibleChannels.map(item => <button key={item.id} data-mv-channel
                onClick={() => void chooseChannel(item, picker)}>{item.name}</button>)
                : <p>{t("Keine Sender in dieser Kategorie.", "No channels in this category.")}</p>}
          </div>
        </div>
      </div>}
    </>}
  </section>;
}
