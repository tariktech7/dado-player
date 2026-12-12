import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { resolvePackagedMedia } from "./player";
import type { Item } from "./types";

interface Playback {
  open(url: string): void;
  setDisplayRect(x: number, y: number, width: number, height: number): void;
  setDisplayMethod(method: string): void;
  setStreamingProperty(name: string, value: string): void;
  enableAudioStream(): void;
  disableAudioStream(): void;
  setListener(callbacks: Record<string, () => void>): void;
  prepareAsync(ready: () => void, failed: () => void): void;
  play(): void;
  stop(): void;
  close(): void;
}

const store = () => (window as Window & {
  webapis?: { avplaystore?: { getPlayer(): Playback } };
}).webapis?.avplaystore;

// Samsung documents a main and a sub resource. Other tiles use HTML video.
export const canUseSamsungTile = (index: number) => index < 2 && !!store()?.getPlayer;

export function SamsungTile({ item, index, audible, visible, expanded, timeout, fallback, loading }: {
  item: Item; index: number; audible: boolean; visible: boolean;
  expanded: boolean; timeout: number; fallback: () => void; loading: string;
}) {
  const surface = useRef<HTMLObjectElement>(null);
  const position = useRef<((immediate?: boolean) => void) | null>(null);
  const previousExpansion = useRef(expanded);
  const setAudio = useRef<(() => void) | null>(null);
  const options = useRef({ audible, visible, fallback });
  options.current = { audible, visible, fallback };
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => { setAudio.current?.(); }, [audible]);
  useLayoutEffect(() => {
    const changed = previousExpansion.current !== expanded;
    previousExpansion.current = expanded;
    position.current?.(changed);
  }, [visible, expanded]);

  useEffect(() => {
    let player: Playback | undefined;
    let active = true;
    let generation = 0;
    let openedAt = 0;
    let failures = 0;
    let played = false;
    let display = "";
    let selectedAudio: boolean | undefined;
    let watchdog: ReturnType<typeof setTimeout>;
    let reconnect: ReturnType<typeof setTimeout>;
    let geometry: ReturnType<typeof setTimeout>;
    let observer: ResizeObserver | null = null;
    const element = surface.current;

    const close = () => {
      generation++;
      clearTimeout(watchdog);
      clearTimeout(geometry);
      const old = player;
      player = undefined;
      try { old?.stop(); } catch { /* The decoder may still be preparing. */ }
      try { old?.close(); } catch { /* The decoder may already be closed. */ }
    };
    const positionVideo = () => {
      if (!active || !player || !element) return false;
      const rect = element.getBoundingClientRect();
      const scale = 1920 / document.documentElement.clientWidth;
      const shown = options.current.visible && !document.hidden && rect.width > 0 && rect.height > 0;
      const x = shown ? Math.max(0, Math.min(1918, Math.round(rect.left * scale))) : 1918;
      const y = shown ? Math.max(0, Math.min(1078, Math.round(rect.top * scale))) : 1078;
      const w = shown ? Math.max(2, Math.min(1920 - x, Math.round(rect.width * scale))) : 2;
      const h = shown ? Math.max(2, Math.min(1080 - y, Math.round(rect.height * scale))) : 2;
      const next = [x, y, w, h].join(",");
      if (next === display) return true;
      try {
        player.setDisplayRect(x, y, w, h);
        display = next;
        return true;
      } catch {
        return false;
      }
    };
    const queuePosition = (immediate = false) => {
      clearTimeout(geometry);
      const retryPosition = (attempt: number) => {
        if (positionVideo() || !player || attempt >= 5) return;
        geometry = setTimeout(() => retryPosition(attempt + 1), 32 * (attempt + 1));
      };
      // Shrink the active plane before restoring the other plane over it.
      if (options.current.visible && !immediate)
        geometry = setTimeout(() => retryPosition(0), 0);
      else retryPosition(0);
    };
    const audio = () => {
      if (!player || selectedAudio === options.current.audible) return;
      if (options.current.audible) player.enableAudioStream();
      else player.disableAudioStream();
      selectedAudio = options.current.audible;
    };
    const failed = () => {
      if (!active) return;
      close();
      if (played && failures < 2) {
        setReady(false);
        reconnect = setTimeout(open, 400 * ++failures);
      } else {
        options.current.fallback();
      }
    };
    const waiting = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(failed, timeout * 1000);
    };
    const open = () => {
      const current = ++generation;
      const currentPlayer = () => active && generation === current;
      const fail = () => { if (currentPlayer()) failed(); };
      selectedAudio = undefined;
      display = "";
      waiting();
      void resolvePackagedMedia(item.url).then(url => {
        if (!currentPlayer()) return;
        player = store()?.getPlayer();
        if (!player) { fail(); return; }
        player.open(url);
        if (index === 1) {
          player.setStreamingProperty("IN_APP_MULTIVIEW", "VIDEO_VIEW_RESOURCE_SUB");
          // Leave decoder capacity for the main picture on adaptive streams.
          try {
            player.setStreamingProperty("ADAPTIVE_INFO", "FIXED_MAX_RESOLUTION=1280X720");
          } catch { /* Non-adaptive streams can reject this optional setting. */ }
        }
        player.disableAudioStream();
        selectedAudio = false;
        audio();
        player.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX");
        player.setListener({
          onerror: fail,
          onstreamcompleted: fail,
          onbufferingstart: () => { if (currentPlayer()) waiting(); },
          onbufferingcomplete: () => { if (currentPlayer() && openedAt) clearTimeout(watchdog); },
          oncurrentplaytime: () => {
            if (currentPlayer() && openedAt && Date.now() - openedAt >= 30_000) failures = 0;
          },
        });
        openedAt = 0;
        positionVideo();
        player.prepareAsync(() => {
          if (!currentPlayer() || !player) return;
          try {
            display = "";
            positionVideo();
            audio();
            player.play();
            openedAt = Date.now();
            played = true;
            clearTimeout(watchdog);
            setReady(true);
          } catch { fail(); }
        }, fail);
      }).catch(fail);
    };

    setAudio.current = () => { try { audio(); } catch { /* Retry during prepare. */ } };
    position.current = queuePosition;
    const resize = () => queuePosition();
    observer = element && typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    if (element) observer?.observe(element);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", resize);
    open();
    return () => {
      active = false;
      close();
      clearTimeout(reconnect);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", resize);
      position.current = null;
      setAudio.current = null;
    };
  }, [item.url, index, timeout]);

  return <>
    <object ref={surface} type="application/avplayer" aria-hidden="true" />
    {!ready && <span class="multiview-video-status">{loading}</span>}
  </>;
}
