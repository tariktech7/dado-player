interface Bridge {
  postMessage(message: string): void;
  onmessage: ((event: MessageEvent<string>) => void) | null;
}

declare global {
  interface Window {
    DadoGoogleTv?: Bridge;
    DadoGoogleTvNative?: Pick<Bridge, "postMessage">;
  }
}

function bridge(): Bridge | undefined {
  if (typeof window === "undefined") return undefined;
  const native = window.DadoGoogleTvNative;
  if (!window.DadoGoogleTv && native) {
    window.DadoGoogleTv = { postMessage: message => native.postMessage(message), onmessage: null };
  }
  return window.DadoGoogleTv;
}
export const googleTv = () => !!bridge();

export async function androidTvIdentity(signal?: AbortSignal): Promise<{
  id?: string;
  fallbackId?: string;
  mac?: string;
  source?: string;
} | null> {
  const response = await fetch('/assets/tv/device-identity.json', {cache:'no-store', signal});
  if (!response.ok) return null;
  const device = await response.json();
  if (!device || typeof device !== 'object') return null;
  const parseId = (value: unknown) =>
    typeof value === 'string' && /^[a-f0-9]{16}$/i.test(value) ? value.toLowerCase() : undefined;
  return {
    id: parseId(device.id),
    fallbackId: parseId(device.fallbackId),
    mac: typeof device.mac === 'string' ? device.mac : undefined,
    source: typeof device.source === 'string' ? device.source : undefined,
  };
}

export function configureGoogleTvViewport(): void {
  if (!googleTv()) return;
  document.querySelector('meta[name="viewport"]')?.setAttribute(
    "content", "width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no",
  );
}

export function tvCommand(command: string, values: object = {}): void {
  bridge()?.postMessage(JSON.stringify({ command, ...values }));
}

export function tvProviderUrl(url: string, timeoutSeconds: number): string {
  return googleTv() ? `https://provider.dado.invalid/data?timeout=${timeoutSeconds}&url=${encodeURIComponent(url)}` : url;
}

export function tvMediaUrl(url: string): string {
  return googleTv() && /^https?:\/\//i.test(url) && !url.startsWith(location.origin + "/assets/tv/")
    ? `https://provider.dado.invalid/media?url=${encodeURIComponent(url)}`
    : url;
}

export function tvFrameUrl(url: string, seconds: readonly number[]): string {
  return `https://provider.dado.invalid/frame?times=${seconds.join(",")}&url=${encodeURIComponent(url)}`;
}

interface PlaybackListener {
  onbufferingstart?(): void;
  onbufferingprogress?(percent: number): void;
  onbufferingcomplete?(): void;
  onstreamcompleted?(): void;
  onerror?(code: string): void;
  onsubtitlechange?(duration: number, text: string): void;
}

interface PlaybackSnapshot {
  state: string;
  time: number;
  duration: number;
  seekable: boolean;
  tracks: { type: string; index: number; extra_info: string }[];
}

interface PlaybackMessage {
  session: number;
  event: string;
  player?: Partial<PlaybackSnapshot>;
  code?: string;
  text?: string;
  ok?: boolean;
  buffer?: number;
}

let lastSession = 0;

// Player speaks millisecond-based commands to both TV engines. WebView replies
// asynchronously, so the getters return the latest native snapshot.
export class GoogleTvPlayback {
  constructor(private live = false) {}
  private readonly session = ++lastSession;
  private readonly transport = bridge()!;
  private listeners: PlaybackListener = {};
  private prepare?: (ok: boolean) => void;
  private seek?: (ok: boolean) => void;
  private snapshot: PlaybackSnapshot = { state: "IDLE", time: 0, duration: 0, seekable: false, tracks: [] };
  private bufferSeconds = 20;
  private userAgent = "";
  private source = "";
  private fullscreen = false;
  private playing = false;
  private resume = false;

  open(source: string): void {
    this.source = source;
    this.transport.onmessage = this.receive;
    this.send("open");
  }

  private receive = ({ data }: MessageEvent<string>): void => {
    const message: PlaybackMessage = JSON.parse(data);
    if (message.session !== this.session) return;
    if (message.player) Object.assign(this.snapshot, message.player);
    switch (message.event) {
      case "ready": {
        const complete = this.prepare;
        this.prepare = undefined;
        complete?.(true);
        break;
      }
      case "seek": {
        const complete = this.seek;
        this.seek = undefined;
        complete?.(!!message.ok);
        break;
      }
      case "buffer":
        if (!message.buffer) this.listeners.onbufferingstart?.();
        else this.listeners.onbufferingprogress?.(message.buffer);
        break;
      case "playing": this.listeners.onbufferingcomplete?.(); break;
      case "ended": this.listeners.onstreamcompleted?.(); break;
      case "subtitle": this.listeners.onsubtitlechange?.(60_000, message.text || ""); break;
      case "error": this.listeners.onerror?.(message.code || "PLAYBACK_ERROR"); break;
    }
  };

  private send(command: string, values: object = {}): void {
    tvCommand(command, { session: this.session, ...values });
  }
  setListener(listeners: PlaybackListener): void { this.listeners = listeners; }
  getState(): string { return this.snapshot.state; }
  getCurrentTime(): number { return this.snapshot.time; }
  getDuration(): number { return this.snapshot.duration; }
  getTotalTrackInfo(): PlaybackSnapshot["tracks"] { return this.snapshot.tracks; }
  getStreamingProperty(): string { return this.snapshot.seekable ? `0|${this.snapshot.duration}` : ""; }
  setBufferingParam(_name: string, _unit: string, seconds: number): void { this.bufferSeconds = seconds; }
  setStreamingProperty(_name: string, userAgent: string): void { this.userAgent = userAgent; }
  setDisplayMethod(mode: string): void { this.send("aspect", { mode }); }
  setFullscreen(fullscreen: boolean): void {
    this.fullscreen = fullscreen;
    document.documentElement.classList.toggle("google-tv-full-video", fullscreen);
  }
  setDisplayRect(x: number, y: number, width: number, height: number, radius: number, obscured: boolean): void {
    this.send("rect", { x, y, width, height, radius, fullscreen: this.fullscreen, obscured });
  }
  prepareAsync(ready: () => void, failed: () => void): void {
    this.prepare = ok => ok ? ready() : failed();
    this.send("prepare", { url: this.source, bufferSeconds: this.bufferSeconds, userAgent: this.userAgent, live: this.live });
  }
  play(): void { this.playing = true; this.send("play"); }
  pause(): void { this.playing = false; this.send("pause"); }
  stop(): void { this.send("stop"); }
  close(): void {
    this.send("close");
    if (this.transport.onmessage === this.receive) this.transport.onmessage = null;
    this.seek = this.prepare = undefined;
    document.documentElement.classList.remove("google-tv-full-video");
  }
  suspend(): void { this.resume = this.playing; this.pause(); }
  restoreAsync(_url: string, _time: number, _paused: boolean, restored: () => void): void {
    if (this.resume) this.play();
    this.resume = false;
    restored();
  }
  seekTo(position: number, found: () => void, failed: () => void): void {
    this.seek = ok => ok ? found() : failed();
    this.send("seek", { position });
  }
  setSelectTrack(type: string, index: number): void { this.send("track", { type, index }); }
  setSilentSubtitle(silent: boolean): void { this.send("subtitles", { silent }); }
}
