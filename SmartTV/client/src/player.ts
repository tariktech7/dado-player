import { Item, PlayerStatus, Settings, Track } from "./types";
import { screensaver } from "./platform";
import { licenseClient } from "./licensing";
import { googleTv, GoogleTvPlayback, tvMediaUrl } from "./google-tv";
import {languageKey} from './languages';
import {t} from './i18n';
import policy from "../../../shared/product-policy.json" with { type: "json" };
// TV engines refill an empty buffer by themselves within a few seconds. Closing
// the stream sooner throws that buffer away and starts again with nothing, and a
// provider that allows one connection answers the reopened one with an error.
// So reconnect late, and then leave more time for each further attempt.
const RECONNECT_MS = [500, 2000, 4000, 8000];
// AVPlay goes on after a gap as soon as it holds this much video. Too little and
// the next late segment stops the picture again, so an uneven line gets more.
// The timeout ends the wait early for streams that only arrive in real time.
const REFILL_SECONDS = 8;
const REFILL_SECONDS_UNEVEN = 12;
const BUFFERING_TIMEOUT_SECONDS = 8;
const SEEK_SETTLE_MS = 300;
const GAP_WINDOW_MS = 10 * 60_000;
// After this many gaps on one channel the other delivery format gets its chance.
const GAPS_BEFORE_FORMAT_CHANGE = 3;
const XTREAM_LIVE = /(\/live\/[^?#]+)\.(m3u8|ts)(?=$|[?#])/i;
/** The same Xtream channel as HLS instead of MPEG-TS and the other way round. */
export function otherLiveFormat(url: string): string {
  return url.replace(XTREAM_LIVE, (_all, path, format) => `${path}.${format.toLowerCase() === "ts" ? "m3u8" : "ts"}`);
}
export function resolvePackagedMedia(
  url: string,
  filesystem: any = (typeof window !== "undefined" ? (window as any).tizen : undefined)?.filesystem,
): Promise<string> {
  if (
    !url.startsWith("file:") ||
    !url.split("?")[0].endsWith("/test-video.mp4")
  )
    return Promise.resolve(url);
  if (!filesystem?.resolve)
    return Promise.reject(
      new Error(t("Der lokale Test benötigt Samsungs Dateisystem-API.", "The local test requires Samsung's filesystem API.")),
    );
  return new Promise((resolve, reject) =>
    filesystem.resolve(
      "wgt-package/test-video.mp4",
      (file: any) => resolve(file.toURI()),
      () =>
        reject(
          new Error(
            t("Das mitgelieferte Testvideo wurde im App-Paket nicht gefunden.", "The bundled test video was not found in the app package."),
          ),
        ),
      "r",
    ),
  );
}
export class Player {
  status: PlayerStatus = {
    state: "idle",
    time: 0,
    duration: 0,
    buffer: 0,
    error: "",
    tracks: [],
  };
  subtitle = "";
  current: Item | null = null;
  private av: any = null;
  private video: HTMLVideoElement | null = null;
  private generation = 0;
  private pending: (() => void) | null = null;
  private host: HTMLElement;
  private subtitleTimer: ReturnType<typeof setTimeout> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private pendingSeekDelta = 0;
  private lastNativeRect = "";
  private lastNativeAspect = "";
  private lastCssRect = "";
  private seekTarget: number | null = null;
  private seekBusy = false;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private liveSample: (() => void) | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnect: (() => void) | null = null;
  /** Recent live gaps on this TV and the channel each one hit. */
  private gaps: {at: number; id: string}[] = [];
  /** Channels that ran badly as delivered: true = play the other format. */
  private formats = new Map<string, boolean>();
  private hiddenPlaying = false;
  private suspended = false;
  settings: Settings;
  constructor(
    settings: Settings,
    private changed: () => void,
    private surface: () => HTMLElement | null,
    private ticked: () => void = changed,
    /** A multiview window that holds the video itself instead of the app-wide layer. */
    private mount?: HTMLElement,
  ) {
    this.settings = settings;
    this.host = document.createElement("div");
    if (mount) this.host.className = "tile-video-host";
    else this.host.id = "video-host";
    this.host.hidden = true;
    (mount || document.getElementById("app") || document.body).appendChild(this.host);
  }
  private emit(): void {
    this.changed();
  }
  private replaceSurface(node?: HTMLElement): void {
    while (this.host.firstChild) this.host.removeChild(this.host.firstChild);
    if (node) this.host.appendChild(node);
  }
  private updateClock(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.current && this.status.state === "playing" && !document.hidden) {
      if (this.current.kind === "live") this.timer = setInterval(() => this.liveSample?.(), 1000);
      else this.timer = setInterval(() => this.tick(), 1000);
    }
  }
  private tick(): void {
    if (!this.current || this.current.kind === "live" || this.suspended) return;
    const previousTime = this.status.time;
    const previousDuration = this.status.duration;
    try {
      // While seeking the bar shows the place the viewer chose.
      if (this.seekTarget === null) this.status.time = this.av
        ? this.av.getCurrentTime() / 1000
        : this.video?.currentTime || 0;
      this.status.duration = this.av
        ? this.av.getDuration() / 1000
        : this.video?.duration || 0;
      if (!Number.isFinite(this.status.duration)) this.status.duration = 0;
    } catch {
      /* transient AVPlay state */
    }
    if (previousTime !== this.status.time || previousDuration !== this.status.duration) this.ticked();
  }
  position(): void {
    const surface = this.surface();
    if (!this.current || !surface) return;
    const rect = surface.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const canvas = document.getElementById("app")?.getBoundingClientRect();
    const scale = canvas ? canvas.width / 1920 : 1;
    const cssRect = [
      (rect.left - (canvas?.left || 0)) / scale,
      (rect.top - (canvas?.top || 0)) / scale,
      rect.width / scale,
      rect.height / scale,
    ];
    const cssKey = cssRect.join(",");
    if (!this.mount && cssKey !== this.lastCssRect) {
      const [left, top, width, height] = cssRect.map((value) => `${value}px`);
      Object.assign(this.host.style, { left, top, width, height });
      const object = this.host.querySelector("object");
      if (object) Object.assign(object.style, { width, height });
      this.lastCssRect = cssKey;
    }

    // The preview always fits the entire frame. Fullscreen keeps the user's setting.
    const preview = surface.classList.contains("preview-surface");
    const aspect = preview ? "fit" : this.settings.aspect;
    if (this.video) {
      this.video.style.objectFit =
        aspect === "stretch" ? "fill" : aspect === "fill" ? "cover" : "contain";
    }
    if (!this.av || this.seekBusy) return;

    try {
      if (!["IDLE", "READY", "PLAYING", "PAUSED"].includes(this.av.getState())) return;
      if (aspect !== this.lastNativeAspect) {
        try {
          this.av.setDisplayMethod({
            fit: "PLAYER_DISPLAY_MODE_LETTER_BOX",
            fill: "PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO",
            stretch: "PLAYER_DISPLAY_MODE_FULL_SCREEN",
          }[aspect]);
          this.lastNativeAspect = aspect;
          this.lastNativeRect = "";
        } catch {
          // Still update the video bounds if this firmware rejects a mode change.
        }
      }
      // AVPlay uses a 1920x1080 screen coordinate system. Scale both axes
      // by width, just like the TV canvas, even if the viewport height changes.
      const units = 1920 / document.documentElement.clientWidth;
      const x = Math.round(rect.left * units);
      const y = Math.round(rect.top * units);
      const width = Math.round(rect.right * units) - x;
      const height = Math.round(rect.bottom * units) - y;
      const android = this.av instanceof GoogleTvPlayback;
      const obscured = android && preview && !!document.querySelector(".scrim");
      const radius = android && preview ? parseFloat(getComputedStyle(surface).borderTopLeftRadius) || 0 : 0;
      const nativeKey = [x, y, width, height, preview, obscured, radius].join(",");
      if (nativeKey !== this.lastNativeRect) {
        if (android) {
          this.av.setFullscreen(!preview);
          this.av.setDisplayRect(x, y, width, height, radius, obscured);
        } else this.av.setDisplayRect(x, y, width, height);
        this.lastNativeRect = nativeKey;
      }
    } catch {
      // Some states reject changes temporarily. Retry on ready or next layout.
    }
  }
  private prepare(start: (finish: (error?: Error) => void) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        this.pending = null;
        error ? reject(error) : resolve();
      };
      const timeout = setTimeout(
        () => finish(new Error(t("Der Stream antwortet nicht rechtzeitig.", "The stream did not respond in time."))),
        this.settings.timeoutSeconds * 1000,
      );
      this.pending = () => finish(new Error(t("Abgebrochen", "Canceled")));
      try { start(finish); }
      catch (error) { finish(error instanceof Error ? error : Error(t("Der Player antwortet nicht.", "The player is not responding."))); }
    });
  }
  private clearStall(): void {
    if (this.stallTimer !== null) clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }
  private recentGaps() {
    const since = Date.now() - GAP_WINDOW_MS;
    return this.gaps.filter(({at}) => at > since);
  }
  /** Delivery format on screen, for the technical line under the preview. */
  get format(): string {
    const url = this.current && this.formats.get(this.current.id) ? otherLiveFormat(this.current.url) : this.current?.url;
    return url?.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i)?.[1].toUpperCase() || "STREAM";
  }
  private clearReconnect(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = this.reconnect = null;
  }
  /** Opens the live stream again, or gives up after the last attempt. */
  private reopen(item: Item, htmlFallback: boolean, attempt: number): void {
    if (attempt >= RECONNECT_MS.length) {
      this.fail(t("Live-Signal unterbrochen. Sender erneut öffnen.", "Live signal interrupted. Reopen the channel."));
      return;
    }
    this.generation++;
    this.clearReconnect();
    this.releaseDecoder();
    this.status.state = "loading";
    this.status.buffer = 0;
    this.updateClock();
    this.emit();
    this.reconnect = () => {
      this.clearReconnect();
      void this.open(item, 0, htmlFallback, attempt + 1);
    };
    this.reconnectTimer = setTimeout(() => { if (!document.hidden) this.reconnect?.(); }, RECONNECT_MS[attempt]);
  }
  async open(item: Item, resume = 0, htmlFallback = false, attempt = 0): Promise<void> {
    if (!licenseClient.state.allowed) throw new Error(t('Testzeit abgelaufen oder noch nicht gestartet. Freischaltung in den Einstellungen abrufen.', 'Trial expired or not started yet. Check activation in Settings.'));
    this.stop();
    const gen = ++this.generation;
    this.current = item;
    this.status = {
      state: "loading",
      time: 0,
      duration: 0,
      buffer: 0,
      error: "",
      gaps: item.kind === "live" ? this.recentGaps().length : 0,
      tracks: [],
    };
    this.host.hidden = false;
    this.emit();
    const automatic = !this.settings.expertMode || this.settings.player === "auto";
    const useNative = !htmlFallback && (automatic || this.settings.player === "avplay");
    const failed = (message: string) => {
      if (gen !== this.generation) return;
      const interrupted = item.kind === "live" && this.status.state === "playing";
      if (interrupted) recover();
      else if (attempt > 0 && this.status.state === "loading") {
        // The engine already played this channel. Changing it would not help.
        // A provider without the other format answers with an error: go back.
        if (source !== item.url) this.formats.set(item.id, false);
        this.reopen(item, htmlFallback, attempt);
      } else if (automatic && useNative && this.status.state === "loading" && (googleTv() || (window as any).webapis?.avplay)) {
        // One alternate engine, same original URL and resume point. Never rename
        // a provider's file extension or loop through failing engines forever.
        void this.open(item, Math.max(resume, this.status.time), true);
      } else this.fail(message);
    };
    const source = item.kind === "live" && this.formats.get(item.id) ? otherLiveFormat(item.url) : item.url;
    const gap = () => {
      this.gaps = [...this.recentGaps(), {at: Date.now(), id: item.id}];
      this.status.gaps = this.gaps.length;
      if (this.gaps.filter(({id}) => id === item.id).length < GAPS_BEFORE_FORMAT_CHANGE || googleTv() || !this.av ||
          this.settings.liveFormat !== "default" || this.formats.has(item.id) ||
          otherLiveFormat(item.url) === item.url) return false;
      this.formats.set(item.id, true);
      this.reopen(item, htmlFallback, 0);
      return true;
    };
    let lastTime: number | undefined;
    let advanced = false;
    let buffering = false;
    let lastProgressAt = Date.now();
    let lastSampleAt = lastProgressAt;
    const recover = () => {
      this.clearStall();
      if (gen !== this.generation || this.status.state !== "playing" || document.hidden) return;
      if (!buffering && gap()) return;
      this.reopen(item, htmlFallback, Date.now() - openedAt >= 30_000 ? 0 : attempt);
    };
    let openedAt = Date.now();
    this.liveSample = () => {
      if (gen !== this.generation || this.status.state !== "playing" || document.hidden || this.suspended) return;
      let sample: number | undefined;
      try { sample = this.av ? this.av.getCurrentTime() : this.video?.currentTime; }
      catch { /* The buffering callback still detects a stalled stream. */ }
      if (sample === undefined || !Number.isFinite(sample)) return;
      const now = Date.now();
      if (now - lastSampleAt > 3000) lastProgressAt = now;
      lastSampleAt = now;
      if (sample !== lastTime) {
        advanced ||= lastTime !== undefined;
        lastTime = sample;
        lastProgressAt = now;
        if (advanced) this.clearStall();
      } else if (advanced && now - lastProgressAt >= (buffering ? policy.tvLiveBufferingMs : policy.tvLiveStallMs)) recover();
    };
    const waiting = () => {
      const again = buffering;
      buffering = true;
      if (gen !== this.generation || item.kind !== "live" || this.status.state !== "playing" ||
          this.stallTimer !== null || document.hidden) return;
      if (!again && gap()) return;
      this.stallTimer = setTimeout(recover, policy.tvLiveBufferingMs);
    };
    const refilled = () => {
      buffering = false;
      lastProgressAt = Date.now();
      if (gen === this.generation) this.clearStall();
    };
    try {
      const native = useNative && googleTv() ? new GoogleTvPlayback(item.kind === "live") : (window as any).webapis?.avplay;
      const engine = googleTv() ? "Android Media3" : "Samsung AVPlay";
      if (useNative && native) {
        this.av = native;
        if (!googleTv()) {
          const object = document.createElement("object");
          object.type = "application/avplayer";
          this.replaceSurface(object);
        }
        const media = await resolvePackagedMedia(source);
        if (gen !== this.generation) return;
        native.open(media);
        this.position();
        native.setListener({
          onbufferingstart: () => {
            waiting();
            if (gen === this.generation && this.status.buffer !== 0) {
              this.status.buffer = 0;
              this.emit();
            }
          },
          onbufferingprogress: (n: number) => {
            if (gen === this.generation && Math.abs(this.status.buffer - n) >= 5) {
              this.status.buffer = n;
              this.emit();
            }
          },
          onbufferingcomplete: () => {
            refilled();
            if (gen === this.generation) {
              if (this.status.buffer !== 100) {
                this.status.buffer = 100;
                this.emit();
              }
            }
          },
          onstreamcompleted: () => {
            if (gen === this.generation) {
              if (item.kind === "live") { recover(); return; }
              this.status.state = "ended";
              this.updateClock();
              screensaver(true);
              this.emit();
            }
          },
          onerror: (code: unknown) => {
            const safeCode = /^(PLAYER_ERROR_|AVPLAY_|ERROR_CODE_)[A-Z0-9_]+$/.test(
              String(code),
            )
              ? String(code)
              : "UNBEKANNTER_FEHLER";
            if (gen === this.generation)
              failed(
                `${engine}: ${safeCode}. ${item.id === "dado-diagnostic" ? t("Lokales Testvideo konnte nicht geöffnet werden.", "Local test video could not be opened.") : t("Dateiformat, Codec und Anbieter prüfen.", "Check file format, codec, and provider.")}`,
              );
          },
          onsubtitlechange: (duration: number, text: string) => {
            if (gen === this.generation) {
              if (this.subtitleTimer) clearTimeout(this.subtitleTimer);
              this.subtitle = this.settings.subtitles
                ? text.replace(/<[^>]*>/g, "")
                : "";
              this.emit();
              this.subtitleTimer = setTimeout(
                () => {
                  this.subtitle = "";
                  this.emit();
                },
                Math.max(0, duration),
              );
            }
          },
        });
        try {
          native.setBufferingParam(
            "PLAYER_BUFFER_FOR_PLAY",
            "PLAYER_BUFFER_SIZE_IN_SECOND",
            this.settings.bufferSeconds,
          );
          if (!googleTv()) {
            native.setBufferingParam("PLAYER_BUFFER_FOR_RESUME", "PLAYER_BUFFER_SIZE_IN_SECOND",
              this.recentGaps().length > 1 ? REFILL_SECONDS_UNEVEN : REFILL_SECONDS);
            native.setTimeoutForBuffering?.(BUFFERING_TIMEOUT_SECONDS);
          }
        } catch {
          /* some firmwares use defaults */
        }
        if (this.settings.userAgent)
          try {
            native.setStreamingProperty("USER_AGENT", this.settings.userAgent);
          } catch {
            /* optional provider requirement */
          }
        await this.prepare((finish) => native.prepareAsync(
          () => finish(),
          () => finish(new Error(`${engine} ${t("konnte den Stream nicht vorbereiten.", "could not prepare the stream.")}`)),
        ));
        if (gen !== this.generation) return;
        this.lastNativeRect = "";
        this.lastNativeAspect = "";
        this.position();
        native.play();
        this.status.state = "playing";
        this.status.buffer = 100;
        if (resume > 0 && item.kind !== "live") {
          this.seekTo(resume); this.flushSeek();
        }
        this.refreshTracks();
        this.applyLanguages();
      } else {
        if (!automatic && useNative && (window as any).tizen)
          throw new Error(
            t("Samsung AVPlay ist auf diesem Gerät nicht verfügbar. In Einstellungen HTML-Video versuchen.", "Samsung AVPlay is not available on this device. Try HTML video in Settings."),
          );
        const video = document.createElement("video");
        video.playsInline = true;
        video.preload = "auto";
        this.video = video;
        this.replaceSurface(video);
        this.position();
        video.addEventListener("error", () => {
          if (gen === this.generation)
            failed(
              t("Video kann nicht abgespielt werden. Codec, Format oder Netzwerkzugriff prüfen.", "Video cannot be played. Check codec, format, or network access."),
            );
        });
        video.addEventListener("ended", () => {
          if (gen === this.generation) {
            if (item.kind === "live") { recover(); return; }
            this.status.state = "ended";
            this.updateClock();
            screensaver(true);
            this.emit();
          }
        });
        video.addEventListener("loadedmetadata", () => {
          if (gen === this.generation && resume > 0 && item.kind !== "live")
            video.currentTime = resume;
        });
        video.addEventListener("waiting", waiting);
        video.addEventListener("playing", refilled);
        video.src = tvMediaUrl(item.url);
        await this.prepare((finish) => {
          void video.play().then(() => finish(), error => finish(error instanceof Error ? error : Error(t("Wiedergabe fehlgeschlagen.", "Playback failed."))));
        });
        if (gen !== this.generation) return;
        this.status.state = "playing";
        this.status.buffer = 100;
        this.refreshTracks();
      }
      openedAt = lastProgressAt = Date.now();
      screensaver(false);
      this.updateClock();
      this.tick();
      if (this.pendingSeekDelta) { const delta=this.pendingSeekDelta; this.pendingSeekDelta=0; this.seek(delta); }
      this.emit();
    } catch (error) {
      if (gen === this.generation)
        failed(
          (error as Error).message.includes("http")
            ? t("Wiedergabe fehlgeschlagen.", "Playback failed.")
            : (error as Error).message,
        );
    }
  }
  private releaseDecoder(): void {
    this.clearStall();
    this.liveSample = null;
    // Each cleanup is independent: stop can throw in a broken AVPlay state,
    // but close must still run so there is never an orphan audio decoder.
    const av = this.av, video = this.video;
    this.av = null; this.video = null;
    try { av?.setListener({}); } catch {}
    try { av?.pause(); } catch {}
    try { av?.stop(); } catch {}
    try { av?.close(); } catch {}
    if(video) {
      try { video.pause(); } catch {}
      try { video.removeAttribute("src"); video.load(); } catch {}
    }
    this.replaceSurface();
    this.host.hidden = true;
  }
  private fail(message: string): void {
    this.generation++;
    this.clearReconnect();
    this.pending?.(); this.pending=null;
    this.clearSeek();
    this.releaseDecoder();
    this.status.state = "error";
    this.updateClock();
    this.status.error = message;
    this.status.notice = "";
    this.status.tracks = [];
    if(this.subtitleTimer)clearTimeout(this.subtitleTimer);
    this.subtitleTimer=null;
    this.subtitle = "";
    screensaver(true);
    this.emit();
  }
  private clearSeek(): void {
    if(this.seekTimer) clearTimeout(this.seekTimer);
    if(this.settleTimer) clearTimeout(this.settleTimer);
    this.seekTimer=this.settleTimer=null; this.seekBusy=false; this.seekTarget=null;
    this.pendingSeekDelta=0;
  }
  refreshTracks(): void {
    try {
      this.status.tracks = this.av
        ? this.av
            .getTotalTrackInfo()
            .filter((track: any) => track.type === "AUDIO" || track.type === "TEXT")
            .map((track: any) => {
              let extra: any = {};
              try {
                extra = JSON.parse(track.extra_info || "{}");
              } catch {
                /* malformed provider metadata */
              }
              return {
                type: track.type,
                index: track.index,
                language: String(extra.language || extra.track_lang || ''),
                label: `${extra.language || extra.track_lang || `${t("Spur", "Track")} ${track.index + 1}`}${extra.codec ? ` · ${extra.codec}` : ""}`,
              };
            })
        : Array.from(this.video?.textTracks || []).map((tTrack, i) => ({
            type: "TEXT" as const,
            index: i,
            language: tTrack.language,
            label: tTrack.label || tTrack.language || `${t("Untertitel", "Subtitle")} ${i + 1}`,
          }));
    } catch {
      this.status.tracks = [];
    }
    this.emit();
  }
  private applyLanguages(): void {
    const wantSubtitles = this.settings.subtitles;
    const audio = this.status.tracks.find(
      (t) =>
        t.type === "AUDIO" &&
        this.settings.audioLanguage &&
        languageKey(t.language || t.label.split(' ')[0]) === languageKey(this.settings.audioLanguage),
    );
    if (audio) this.selectTrack(audio);
    const sub = this.status.tracks.find(
      (t) =>
        t.type === "TEXT" &&
        (!this.settings.subtitleLanguage ||
          languageKey(t.language || t.label.split(' ')[0]) === languageKey(this.settings.subtitleLanguage)),
    ) || this.status.tracks.find(t=>t.type==='TEXT');
    this.subtitleOff();
    if (wantSubtitles && sub) this.selectTrack(sub);
  }
  selectTrack(track: Track): void {
    try {
      if (this.av) {
        this.av.setSelectTrack(track.type, track.index);
        if (track.type === "TEXT" && !(this.av instanceof GoogleTvPlayback)) this.av.setSilentSubtitle(true);
      } else if (track.type === "TEXT" && this.video) {
        Array.from(this.video.textTracks).forEach(
          (t, i) => (t.mode = i === track.index ? "showing" : "disabled"),
        );
      }
    } catch {
      throw new Error(
        t("Diese Spur lässt sich bei diesem Stream nicht umschalten.", "This track cannot be switched on this stream."),
      );
    }
    if (track.type === "TEXT") {
      this.settings.subtitles = true;
      this.subtitle = "";
    }
  }
  subtitleOff(): void {
    try {
      if (this.av) this.av.setSilentSubtitle(true);
      if (this.video)
        Array.from(this.video.textTracks).forEach((t) => (t.mode = "disabled"));
    } catch {
      /* no text tracks */
    }
    this.settings.subtitles = false;
    this.subtitle = "";
    this.emit();
  }
  toggle(): void {
    if (!["playing", "paused"].includes(this.status.state)) return;
    try {
      if (this.status.state === "playing") {
        this.av ? this.av.pause() : this.video?.pause();
        this.status.state = "paused";
        this.clearStall();
        screensaver(true);
      } else {
        if (this.av) this.av.play();
        else
          void this.video
            ?.play()
            .catch(() =>
              this.fail(t("Wiedergabe konnte nicht fortgesetzt werden.", "Playback could not be resumed.")),
            );
        this.status.state = "playing";
        screensaver(false);
      }
      this.emit();
      this.updateClock();
    } catch {
      this.fail(t("Player reagiert nicht. Sender erneut öffnen.", "Player is not responding. Reopen the channel."));
    }
  }
  seek(delta: number): void {
    if(!Number.isFinite(delta) || !this.current || this.current.kind === "live")return;
    if(this.status.state==='loading'){this.pendingSeekDelta+=delta;return;}
    if(!['playing','paused'].includes(this.status.state))return;
    this.seekTo((this.seekTarget ?? this.status.time) + delta);
  }
  seekTo(seconds: number): void {
    if (!Number.isFinite(seconds) || !this.current || this.current.kind === "live") return;
    if (!["playing", "paused"].includes(this.status.state)) return;
    this.seekTarget = Math.max(0, Math.min(seconds, this.status.duration > 0 ? Math.max(0, this.status.duration - 1) : Infinity));
    this.status.time = this.seekTarget;
    this.ticked();
    if(!this.seekBusy)this.settleSeek();
  }
  /** A held key moves the bar. The video jumps once, when the key is released: a jump per key press froze the TV. */
  private settleSeek(): void {
    if(this.settleTimer)clearTimeout(this.settleTimer);
    this.settleTimer=setTimeout(()=>this.flushSeek(),SEEK_SETTLE_MS);
  }
  private flushSeek(): void {
    if(this.settleTimer)clearTimeout(this.settleTimer);
    this.settleTimer=null;
    if(this.seekTarget===null || this.seekBusy)return;
    const requested = this.seekTarget;
    const target = requested;
    const gen = this.generation, av = this.av;
    this.seekBusy=true;
    let finished = false;
    const finish=(ok:boolean, timedOut = false)=>{
      if(finished || gen!==this.generation)return;
      finished = true;
      if(this.seekTimer)clearTimeout(this.seekTimer);
      this.seekTimer=null;this.seekBusy=false;
      if(!ok){
        const queued = this.seekTarget !== requested;
        if (queued && !timedOut) { this.settleSeek(); return; }
        this.seekTarget=null;
        this.tick();
        this.status.notice=t('Diese Position ist nicht erreichbar. Die Wiedergabe läuft weiter.', 'This position cannot be reached. Playback continues.');
        this.emit();return;
      }
      this.status.notice = '';
      this.position();
      // New presses update a single absolute destination while a seek is busy.
      if(this.seekTarget!==requested){this.settleSeek();return;}
      this.seekTarget=null;
      this.tick();
    };
    this.seekTimer=setTimeout(()=>finish(false, true),this.settings.timeoutSeconds*1000);
    try {
      if(av) av.seekTo(Math.floor(target*1000),()=>finish(true),()=>finish(false));
      else if(this.video){this.video.addEventListener('seeked',()=>finish(true),{once:true});this.video.currentTime=target;}
      else finish(false);
    }catch{finish(false);}
  }
  setAspect(aspect: Settings["aspect"]): void {
    this.settings.aspect = aspect;
    this.position();
  }
  visibility(hidden: boolean): void {
    this.updateClock();
    if (hidden) {
      this.clearStall();
      this.hiddenPlaying = this.status.state === "playing";
      if (this.av && ["playing", "paused"].includes(this.status.state)) {
        try {
          this.av.suspend();
          this.suspended = true;
        } catch {
          this.av.pause();
        }
      } else this.video?.pause();
      screensaver(true);
    } else if (this.reconnect) {
      this.reconnect();
    } else if (this.current) {
      const generation = this.generation;
      if (this.av && this.suspended) {
        try {
          this.av.restoreAsync(
            "",
            0,
            false,
            () => {
              if (generation !== this.generation) return;
              this.suspended = false;
              this.lastNativeRect = "";
              this.lastNativeAspect = "";
              this.position();
              if (!this.hiddenPlaying) this.av.pause();
              this.status.state = this.hiddenPlaying ? "playing" : "paused";
              screensaver(!this.hiddenPlaying);
              this.emit();
            },
            () => {
              if (generation === this.generation)
                this.fail(t("Wiederaufnahme fehlgeschlagen. Sender erneut öffnen.", "Resume failed. Reopen the channel."));
            },
          );
        } catch {
          this.fail(t("Wiederaufnahme fehlgeschlagen.", "Resume failed."));
        }
      } else if (this.hiddenPlaying && this.video) {
        void this.video
          .play()
          .then(() => { if (generation === this.generation) screensaver(false); })
          .catch(() => { if (generation === this.generation) this.fail(t("Wiedergabe erneut starten.", "Restart playback.")); });
      }
    }
  }
  stop(): void {
    this.lastNativeRect = "";
    this.lastNativeAspect = "";
    this.lastCssRect = "";
    this.clearReconnect();
    this.clearSeek();
    if (this.subtitleTimer) clearTimeout(this.subtitleTimer);
    this.subtitleTimer = null;
    this.generation++;
    this.pending?.(); this.pending=null;
    this.releaseDecoder();
    this.current = null;
    this.suspended = false;
    this.hiddenPlaying = false;
    this.updateClock();
    this.subtitle = "";
    this.replaceSurface();
    this.host.hidden = true;
    this.status = {
      state: "idle",
      time: 0,
      duration: 0,
      buffer: 0,
      error: "",
      tracks: [],
    };
    screensaver(true);
  }
  dispose(): void {
    this.stop();
    this.host.remove();
  }
}
