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
  const position = useRef<(() => void) | null>(null);
  const setAudio = useRef<(() => void) | null>(null);
  const options = useRef({ audible, visible, fallback });
  options.current = { audible, visible, fallback };
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    setAudio.current?.();
    position.current?.();
    const frame = requestAnimationFrame(() => position.current?.());
    return () => cancelAnimationFrame(frame);
  }, [audible, visible, expanded]);

  useEffect(() => {
    let player: Playback | undefined;
    let active = true;
    let display = "";
    let timer: ReturnType<typeof setTimeout>;
    let observer: ResizeObserver | null = null;
    const element = surface.current;
    const release = () => {
      active = false;
      clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener("resize", viewportChanged);
      cancelAnimationFrame(resizeFrame);
      document.removeEventListener("visibilitychange", resize);
      position.current = null;
      setAudio.current = null;
      try { player?.stop(); } catch { /* The decoder may still be preparing. */ }
      try { player?.close(); } catch { /* The decoder may already be closed. */ }
    };
    const failed = () => {
      if (!active) return;
      release();
      options.current.fallback();
    };
    const waiting = () => {
      clearTimeout(timer);
      if (active) timer = setTimeout(failed, timeout * 1000);
    };
    const resize = () => {
      if (!active || !player || !element) return;
      const rect = element.getBoundingClientRect();
      const scale = 1920 / document.documentElement.clientWidth;
      const shown = options.current.visible && !document.hidden && rect.width > 0 && rect.height > 0;
      const x = shown ? Math.max(0, Math.min(1919, Math.round(rect.left * scale))) : 1919;
      const y = shown ? Math.max(0, Math.min(1079, Math.round(rect.top * scale))) : 1079;
      const w = shown ? Math.max(1, Math.min(1920 - x, Math.round(rect.width * scale))) : 1;
      const h = shown ? Math.max(1, Math.min(1080 - y, Math.round(rect.height * scale))) : 1;
      const next = [x, y, w, h].join(",");
      if (next === display) return;
      try {
        player.setDisplayRect(x, y, w, h);
        display = next;
      } catch { /* Retry once prepare finishes or when the layout changes. */ }
    };
    let resizeFrame = 0;
    const viewportChanged = () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(resize);
    };
    const audio = () => {
      if (!active || !player) return;
      try {
        if (options.current.audible) player.enableAudioStream();
        else player.disableAudioStream();
      } catch { /* The initial capability check handles unsupported firmware. */ }
    };
    waiting();
    void resolvePackagedMedia(item.url).then(url => {
      if (!active) return;
      player = store()?.getPlayer();
      if (!player) { failed(); return; }
      player.open(url);
      if (index === 1)
        player.setStreamingProperty("IN_APP_MULTIVIEW", "VIDEO_VIEW_RESOURCE_SUB");
      // Validate audio control even when the tile starts muted.
      player.disableAudioStream();
      audio();
      player.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX");
      player.setListener({
        onerror: failed, onstreamcompleted: failed, onbufferingstart: waiting,
        onbufferingcomplete: () => clearTimeout(timer),
      });
      setAudio.current = audio;
      position.current = resize;
      resize();
      observer = element && typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
      if (element) observer?.observe(element);
      window.addEventListener("resize", viewportChanged);
      document.addEventListener("visibilitychange", resize);
      player.prepareAsync(() => {
        if (!active || !player) return;
        try {
          display = "";
          resize();
          audio();
          player.play();
          clearTimeout(timer);
          setReady(true);
        } catch { failed(); }
      }, failed);
    }).catch(failed);
    return () => { if (active) release(); };
  }, [item.url, index, timeout]);

  return <>
    <object ref={surface} type="application/avplayer" aria-hidden="true" />
    {!ready && <span class="multiview-video-status">{loading}</span>}
  </>;
}
