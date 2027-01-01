import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Player, resolvePackagedMedia } from "./player";
import type { Item, Settings } from "./types";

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
  getStreamingProperty?(name: string): string;
  seekTo?(milliseconds: number, done?: () => void, failed?: () => void): void;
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

export type OldSamsungMode = "two" | "one";

/**
 * Before Tizen 7 IN_APP_MULTIVIEW does not exist, and two HTML videos take the
 * decoder from each other. The first window therefore uses AVPlay and the
 * second one HTML video. Samsung promises nothing for this pair, so "one" plays
 * only the selected window with the Live TV player.
 */
export function oldSamsungMode(): OldSamsungMode | null {
  if (!samsungMultiview() || canUseSamsungTiles() || !(window as any).webapis?.avplay) return null;
  return store()?.getPlayer ? "two" : "one";
}

type PositionUpdate = "normal" | "immediate" | "after-paint";

// AVPlay rebuilds the audio path of both multiview players when the audio
// owner changes. Their clocks can pause for a few seconds meanwhile. The
// tile stall limit is shorter and would reopen a healthy stream.
export const AUDIO_SWITCH_STALL_MS = 8000;

// Two live streams share the connection and decoders, so AVPlay refills its
// buffer more often than with one stream. It resumes by itself after a few
// seconds. A reopen takes longer and starts again with an empty buffer, so the
// single-player limit (policy.liveStallMs) is too short here.
export const TILE_STALL_MS = 6000;

// Other platforms keep every tile's audio running and only change its volume.
// AVPlay has no volume per player: enableAudioStream rebuilds the pipeline and
// can restart a live playlist from its first segment. A clock that stays
// behind right after a switch marks such a restart, and the tile returns once
// to where it was. Never seek at any other time: close to the live edge there
// is nothing buffered, so playback would run dry again.
const REWIND_MS = 1500;
const REWIND_CONFIRM_MS = 200;
const SWITCH_POLL_MS = 100;
const LIVE_EDGE_MS = 6000;

/** Keeps a target inside "start|end" (ms) of the live window, if the TV reports one. */
export function liveTarget(range: string | undefined, wanted: number): number {
  const [start, end] = String(range ?? "").split("|").map(part => part.trim() ? Number(part) : NaN);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return wanted;
  const edge = Math.max(start, end - LIVE_EDGE_MS);
  return wanted < start || wanted > edge ? edge : wanted;
}

export type TileState = "loading" | "ready" | "failed";

export function SamsungTile({ item, index, audible, visible, expanded, fullscreen, mixed, timeout, loading, unavailable, onState }: {
  /** The other window is an HTML video, so AVPlay does not hand over the sound by itself. */
  mixed?: boolean;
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
    let rewoundAt = 0;
    let canReturn = false;
    let switchPoll: ReturnType<typeof setInterval> | undefined;
    let seeking: ReturnType<typeof setTimeout> | undefined;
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
      rewoundAt = 0;
      canReturn = false;
      clearInterval(switchPoll);
      clearTimeout(seeking);
      seeking = undefined;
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
        canReturn = true;
        // Notice a restart sooner than the regular clock check would.
        clearInterval(switchPoll);
        switchPoll = setInterval(() => {
          if (!switchingAudio() || !canReturn) clearInterval(switchPoll);
          else readClock();
        }, SWITCH_POLL_MS);
        if (buffering) waiting();
      }
      if (!options.current.audible) {
        audioRequested = false;
        if (mixed && openedAt) {
          try { player?.disableAudioStream(); } catch { /* The stream is restarting and opens muted. */ }
        }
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
        ? Math.max(TILE_STALL_MS, audioSwitchUntil - Date.now())
        : timeout * 1000);
    };
    const returnTo = (wanted: number) => {
      rewoundAt = 0;
      canReturn = false;
      lastTime = undefined;
      let range: string | undefined;
      try { range = player?.getStreamingProperty?.("GET_LIVE_DURATION"); } catch { /* Not every stream has a live window. */ }
      const target = liveTarget(range, wanted);
      if (!player?.seekTo) return;
      const current = generation;
      const done = () => {
        if (!active || current !== generation) return;
        clearTimeout(seeking);
        seeking = undefined;
        lastProgressAt = Date.now();
      };
      audioSwitchUntil = Date.now() + AUDIO_SWITCH_STALL_MS;
      clearTimeout(seeking);
      seeking = setTimeout(done, 4000);
      // A refused seek leaves the stream playing where it is.
      try { player.seekTo(Math.floor(target), done, done); } catch { done(); }
    };
    const progress = (time?: number) => {
      if (!openedAt || seeking || time === undefined || !Number.isFinite(time) || time === lastTime) return;
      if (canReturn && switchingAudio() && lastTime !== undefined && time < lastTime - REWIND_MS) {
        lastProgressAt = Date.now();
        // A single low sample can be the clock of a pipeline still restarting.
        if (!rewoundAt) rewoundAt = lastProgressAt;
        else if (lastProgressAt - rewoundAt >= REWIND_CONFIRM_MS) returnTo(lastTime);
        return;
      }
      rewoundAt = 0;
      lastTime = time;
      lastProgressAt = Date.now();
      if (lastProgressAt - openedAt >= 30_000) failures = 0;
    };
    const readClock = () => {
      try { progress(player?.getCurrentTime?.()); } catch { /* The callback still tracks the clock. */ }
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
        // Enabling audio on a playing live stream restarts it at its oldest
        // segment, so the audible tile owns the audio before it prepares.
        if (options.current.audible) {
          try { player.enableAudioStream(); audioRequested = true; } catch { /* queueAudio enables it once playing. */ }
        } else player.disableAudioStream();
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
      readClock();
      // After the audio window a still frozen clock is a real outage.
      if (!switchingAudio() && Date.now() - lastProgressAt >= TILE_STALL_MS) failed();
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

/** The selected window on older Samsung TVs, played by the same player as Live TV. */
export function SinglePlayerTile({ item, settings, visible, expanded, loading, unavailable, onState }: {
  item: Item; settings: Settings; visible: boolean; expanded: boolean;
  loading: string; unavailable: string; onState?: (state: TileState | null) => void;
}) {
  const surface = useRef<HTMLSpanElement>(null);
  const player = useRef<Player | null>(null);
  const [state, setState] = useState<TileState>("loading");
  const report = useRef(onState);
  report.current = onState;
  useEffect(() => { report.current?.(state); }, [state]);
  useEffect(() => () => report.current?.(null), []);
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const current = new Player({ ...settings, aspect: "fit", subtitles: false }, () => {
      const { state } = current.status;
      setState(state === "playing" || state === "paused" ? "ready" : state === "error" ? "failed" : "loading");
    }, () => surface.current, () => {}, element);
    player.current = current;
    const resize = () => current.position();
    const visibility = () => current.visibility(document.hidden);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", visibility);
    void current.open(item);
    return () => {
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      player.current = null;
      current.dispose();
    };
  }, [item.url]);
  useEffect(() => {
    // The grid sizes its windows after this tile has rendered.
    const frame = requestAnimationFrame(() => player.current?.position());
    return () => cancelAnimationFrame(frame);
  }, [visible, expanded, state]);
  return <>
    <span ref={surface} class="multiview-single" aria-hidden="true" />
    {state !== "ready" && <span class="multiview-video-status" data-mv-unavailable={state === "failed" ? "" : undefined}>
      {state === "loading" ? loading : unavailable}
    </span>}
  </>;
}
