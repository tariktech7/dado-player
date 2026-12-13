import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { resolvePackagedMedia } from "./player";
import type { Item } from "./types";
import policy from "../../../shared/product-policy.json" with { type: "json" };

interface Playback {
  open(url: string): void;
  setDisplayRect(x: number, y: number, width: number, height: number): void;
  setDisplayMethod(method: string): void;
  setStreamingProperty(name: string, value: string): void;
  enableAudioStream(): void;
  disableAudioStream(): void;
  setListener(callbacks: Record<string, (time?: number) => void>): void;
  prepareAsync(ready: () => void, failed: () => void): void;
  getCurrentTime?(): number;
  play(): void;
  stop(): void;
  close(): void;
}

const store = () => (window as Window & {
  webapis?: { avplaystore?: { getPlayer(): Playback } };
}).webapis?.avplaystore;

// Samsung documents a main and a sub resource. Other tiles use HTML video.
export const samsungMultiview = () => !!store()?.getPlayer ||
  !!(window as any).tizen?.application;

export function canUseSamsungTiles() {
  if (!store()?.getPlayer) return false;
  try {
    const version = (window as any).tizen?.systeminfo?.getCapability("http://tizen.org/feature/platform.version");
    // IN_APP_MULTIVIEW needs Tizen 7. A whole grid uses a single playback API.
    return typeof version !== "string" || !(parseInt(version, 10) < 7);
  } catch {
    return true;
  }
}

type PositionUpdate = "normal" | "immediate" | "after-paint";

// AVPlay rebuilds the audio path of both multiview players when the audio
// owner changes. Their clocks can pause for a few seconds meanwhile. The
// regular live stall limit (policy.liveStallMs) is far shorter and would
// reopen a healthy stream. Stalls stay tolerated only for this window.
// Never seek or reopen here: an Xtream live playlist can restart from its
// first segment on a fresh open, which shows as a jump back to the start.
export const AUDIO_SWITCH_STALL_MS = 8000;

export type TileState = "loading" | "ready" | "failed";

export function SamsungTile({ item, index, audible, visible, expanded, fullscreen, timeout, loading, unavailable, onState }: {
  item: Item; index: number; audible: boolean; visible: boolean;
  expanded: boolean; fullscreen: boolean; timeout: number; loading: string; unavailable: string;
  onState?: (state: TileState | null) => void;
}) {
  const surface = useRef<HTMLObjectElement>(null);
  const position = useRef<((mode?: PositionUpdate) => void) | null>(null);
  const previous = useRef({ fullscreen, expanded });
  const setAudio = useRef<((switching?: boolean) => void) | null>(null);
  const options = useRef({ audible, visible, expanded });
  options.current = { audible, visible, expanded };
  const [state, setState] = useState<TileState>("loading");
  const report = useRef(onState);
  report.current = onState;
  useEffect(() => { report.current?.(state); }, [state]);
  useEffect(() => () => report.current?.(null), []);

  useEffect(() => { setAudio.current?.(true); }, [audible]);
  useLayoutEffect(() => {
    const entering = fullscreen && !previous.current.fullscreen;
    const leavingExpanded = previous.current.expanded && !expanded;
    previous.current = { fullscreen, expanded };
    position.current?.(entering ? "after-paint" : leavingExpanded ? "immediate" : "normal");
  }, [visible, expanded, fullscreen]);

  useEffect(() => {
    let player: Playback | undefined;
    let active = true;
    let generation = 0;
    let openedAt = 0;
    let failures = 0;
    let lastProgressAt = 0;
    let lastTime: number | undefined;
    let display = "";
    let audioRequested = false;
    let audioSwitchUntil = 0;
    let buffering = false;
    let audioTimer: ReturnType<typeof setTimeout>;
    let watchdog: ReturnType<typeof setTimeout>;
    let reconnect: ReturnType<typeof setTimeout>;
    let opening = false;
    let geometry: ReturnType<typeof setTimeout>;
    let paintFrame: number | undefined;
    let observer: ResizeObserver | null = null;
    const element = surface.current;

    const close = () => {
      generation++;
      opening = false;
      clearTimeout(watchdog);
      clearTimeout(audioTimer);
      clearTimeout(geometry);
      if (paintFrame !== undefined) cancelAnimationFrame(paintFrame);
      paintFrame = undefined;
      openedAt = 0;
      audioSwitchUntil = 0;
      buffering = false;
      const old = player;
      player = undefined;
      try { old?.stop(); } catch { /* The decoder may still be preparing. */ }
      try { old?.close(); } catch { /* The decoder may already be closed. */ }
    };
    const positionVideo = () => {
      if (!active || !player || !element) return false;
      if (paintFrame !== undefined) return true;
      const rect = element.getBoundingClientRect();
      const scale = 1920 / document.documentElement.clientWidth;
      const shown = options.current.visible && !document.hidden && rect.width > 0 && rect.height > 0;
      const full = shown && options.current.expanded;
      const x = full ? 0 : shown ? Math.max(0, Math.min(1918, Math.round(rect.left * scale))) : 1918;
      const y = full ? 0 : shown ? Math.max(0, Math.min(1078, Math.round(rect.top * scale))) : 1078;
      const w = full ? 1920 : shown ? Math.max(2, Math.min(1920 - x, Math.round(rect.width * scale))) : 2;
      const h = full ? 1080 : shown ? Math.max(2, Math.min(1080 - y, Math.round(rect.height * scale))) : 2;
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
    const queuePosition = (mode: PositionUpdate = "normal") => {
      if (paintFrame !== undefined) {
        if (mode === "normal") return;
        cancelAnimationFrame(paintFrame);
        paintFrame = undefined;
      }
      clearTimeout(geometry);
      const retryPosition = (attempt: number) => {
        if (positionVideo() || !player || attempt >= 5) return;
        geometry = setTimeout(() => retryPosition(attempt + 1), 32 * (attempt + 1));
      };
      // Shrink the active plane before restoring the other plane over it.
      if (mode === "after-paint") {
        // The native video plane can move independently of the HTML UI.
        // Let the fullscreen DOM paint once before removing or moving a plane.
        paintFrame = requestAnimationFrame(() => {
          paintFrame = requestAnimationFrame(() => {
            paintFrame = undefined;
            retryPosition(0);
          });
        });
      } else if (options.current.visible && mode === "normal")
        geometry = setTimeout(() => retryPosition(0), 0);
      else retryPosition(0);
    };
    const queueAudio = (switching = false) => {
      clearTimeout(audioTimer);
      if (switching && openedAt) {
        // Both the new and the previous audio owner may stall briefly.
        audioSwitchUntil = Date.now() + AUDIO_SWITCH_STALL_MS;
        if (buffering) waiting();
      }
      if (!options.current.audible) {
        audioRequested = false;
        return;
      }
      if (!player || !openedAt || audioRequested) return;
      const current = generation;
      const enable = (retry: boolean) => {
        if (!active || current !== generation || !player || !options.current.audible) return;
        try {
          // AVPlay switches away from the previous audio owner by itself.
          // Disabling that player's audio separately races the native switch.
          player.enableAudioStream();
          audioRequested = true;
        } catch {
          if (retry) audioTimer = setTimeout(() => enable(false), 80);
        }
      };
      audioTimer = setTimeout(() => enable(true), 0);
    };
    const failed = () => {
      if (!active) return;
      close();
      if (failures < 2) {
        setState("loading");
        reconnect = setTimeout(open, 400 * failures++);
      } else {
        setState("failed");
      }
    };
    const switchingAudio = () => Date.now() < audioSwitchUntil;
    const waiting = () => {
      clearTimeout(watchdog);
      if (document.hidden) return;
      watchdog = setTimeout(failed, openedAt
        ? Math.max(policy.liveStallMs, audioSwitchUntil - Date.now())
        : timeout * 1000);
    };
    const progress = (time?: number) => {
      if (!openedAt || time === undefined || !Number.isFinite(time) || time === lastTime) return;
      lastTime = time;
      lastProgressAt = Date.now();
      if (lastProgressAt - openedAt >= 30_000) failures = 0;
    };
    const open = () => {
      const current = ++generation;
      const currentPlayer = () => active && generation === current;
      const fail = () => { if (currentPlayer()) failed(); };
      opening = true;
      audioRequested = false;
      display = "";
      waiting();
      void resolvePackagedMedia(item.url).then(url => {
        if (!currentPlayer()) return;
        player = store()?.getPlayer();
        if (!player) { fail(); return; }
        player.open(url);
        if (index === 1) {
          player.setStreamingProperty("IN_APP_MULTIVIEW", "VIDEO_VIEW_RESOURCE_SUB");
        }
        try {
          // Keep the main 4K representation from monopolizing decoder capacity.
          const maximum = index === 1 ? "1280X720" : "1920X1080";
          player.setStreamingProperty("ADAPTIVE_INFO", "FIXED_MAX_RESOLUTION=" + maximum);
        } catch { /* Non-adaptive streams can reject this optional setting. */ }
        player.disableAudioStream();
        player.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX");
        player.setListener({
          onerror: fail,
          onstreamcompleted: fail,
          onbufferingstart: () => {
            if (!currentPlayer()) return;
            buffering = true;
            waiting();
          },
          onbufferingcomplete: () => {
            if (!currentPlayer()) return;
            buffering = false;
            if (openedAt) clearTimeout(watchdog);
          },
          oncurrentplaytime: (time) => {
            if (currentPlayer()) progress(time);
          },
        });
        openedAt = 0;
        positionVideo();
        player.prepareAsync(() => {
          if (!currentPlayer() || !player) return;
          try {
            display = "";
            positionVideo();
            player.play();
            openedAt = lastProgressAt = Date.now();
            opening = false;
            lastTime = undefined;
            clearTimeout(watchdog);
            setState("ready");
            queueAudio();
          } catch { fail(); }
        }, fail);
      }).catch(fail);
    };

    setAudio.current = queueAudio;
    position.current = queuePosition;
    const progressWatch = setInterval(() => {
      if (!openedAt || document.hidden) return;
      try { progress(player?.getCurrentTime?.()); } catch { /* The callback still tracks the clock. */ }
      // After the audio window a still frozen clock is a real outage.
      if (!switchingAudio() && Date.now() - lastProgressAt >= policy.liveStallMs) failed();
    }, 250);
    const resize = () => queuePosition();
    const visibility = () => {
      if (!document.hidden) {
        lastProgressAt = Date.now();
        // A reconnect started in the background has no watchdog yet. Without
        // one a hanging prepare would stay "loading" and keep the TV awake.
        if (opening) waiting();
      }
      queuePosition();
    };
    observer = element && typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    if (element) observer?.observe(element);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", visibility);
    open();
    return () => {
      active = false;
      close();
      clearTimeout(reconnect);
      clearInterval(progressWatch);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      position.current = null;
      setAudio.current = null;
    };
  }, [item.url, index, timeout]);

  return <>
    <object ref={surface} type="application/avplayer" aria-hidden="true" />
    {state !== "ready" && <span class="multiview-video-status" data-mv-unavailable={state === "failed" ? "" : undefined}>
      {state === "loading" ? loading : unavailable}
    </span>}
  </>;
}
