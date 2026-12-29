import config from "../../../licensing/public-config.json";
import { androidTvIdentity, googleTv } from "./google-tv";
import { AmazonLicense } from "./amazon-license";
import { AMAZON_STORE, type AmazonStatus } from "./amazon-store";
import { webosTv } from "./platform";
import { fmt, t } from "./i18n";
import {
  fingerprint,
  deviceCode,
  normalizeMac,
  macAlias,
  verifyLicense,
  type Claims,
} from "../../../licensing/shared/protocol.mjs";

function localizedStatusText(claims: Claims | null, now: number): string {
  if (!claims) return t("Testzeit noch nicht gestartet", "Trial not started yet");
  if (claims.kind === "permanent") return "Unlimited";
  if (claims.kind === "revoked") return t("Freischaltung gesperrt", "Activation blocked");
  if (claims.kind === "purchase")
    return now < claims.expires_at!
      ? t("Freigeschaltet", "Unlocked")
      : t("Kauflizenz derzeit inaktiv", "Purchase licence currently inactive");
  const left = Math.max(0, Math.ceil((claims.expires_at! - now) / 86400));
  if (!left) return t("Testzeit abgelaufen", "Trial expired");
  return left === 1
    ? t("Noch 1 Tag Testzeit", "1 day trial left")
    : fmt(t("Noch {days} Tage Testzeit", "{days} days trial left"), { days: left });
}

export interface LicenseSnapshot {
  deviceId: string;
  subject: string;
  mac: string | null;
  identitySource: string;
  claims: Claims | null;
  busy: boolean;
  ready: boolean;
  error: string;
  warning: string;
  text: string;
  allowed: boolean;
  canSkip: boolean;
  temporaryAccess: boolean;
  amazonPrice?: string;
  amazonStatus?: AmazonStatus;
}
const STORAGE = "dado.license.v1";
const HOST_ID = "dado.license.host-device";
const ANDROID_BINDING = "dado.license.android-binding.v1";
const SAMSUNG_DUID = "dado.license.samsung-duid.v1";
const PROVISIONAL_SOURCE = "Vorläufige Gerätekennung";
const provisionalLabel = () => t("Vorläufige Gerätekennung", "Provisional device ID");
const sourceLabel = (source: string) => {
  switch (source) {
    case PROVISIONAL_SOURCE: return provisionalLabel();
    case "App-Gerätekennung": return t("App-Gerätekennung", "App device ID");
    case "Android-Gerätekennung": return t("Android-Gerätekennung", "Android device ID");
    case "Gespeicherte Gerätekennung": return t("Gespeicherte Gerätekennung", "Saved device ID");
    case "Bisherige Gerätekennung": return t("Bisherige Gerätekennung", "Previous device ID");
    default: return source;
  }
};
// Clients before 0.8.7 identified Google TV devices by this stored random id.
const LEGACY_ID = "dado.preview-device";
type LicenseConfig = {
  enabled: boolean;
  checkManualRevocations?: boolean;
  apiUrl: string;
  checkoutUrl?: string;
  keys: Record<string, JsonWebKey>;
};
interface Identity {
  raw: string;
  platform: string;
  fingerprintAs: string;
  source: string;
  warning: string;
  mac: string | null;
}
type BoundIdentity = Identity & { subject: string };

async function withDeadline<T>(
  milliseconds: number,
  operation: (
    signal: AbortSignal | undefined,
    expired: () => boolean,
  ) => Promise<T>,
): Promise<T> {
  const controller =
    typeof AbortController === "function" ? new AbortController() : undefined;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(controller?.signal, () => expired),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          controller?.abort();
          reject(Error(t("Zeitüberschreitung beim Lizenzabruf.", "License request timed out.")));
        }, milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export class LicenseClient {
  state: LicenseSnapshot = {
    deviceId: t("Wird ermittelt …", "Detecting …"),
    subject: "",
    mac: null,
    identitySource: "",
    claims: null,
    busy: false,
    ready: false,
    error: "",
    warning: "",
    text: t("Testzeit noch nicht gestartet", "Trial not started yet"),
    allowed: true,
    canSkip: false,
    temporaryAccess: false,
  };
  private settings: LicenseConfig;
  private readonly platform = googleTv()
    ? "android-tv"
    : webosTv()
      ? "lg"
      : "samsung";
  private binding: BoundIdentity | undefined;
  private candidates: BoundIdentity[] = [];
  private normalClaims: Claims | null = null;
  private amazon: AmazonLicense | undefined;
  constructor(options: LicenseConfig = config) {
    this.settings = options;
    this.state.allowed = !options.enabled;
    if (AMAZON_STORE) {
      this.amazon = new AmazonLicense(options.apiUrl, options.keys, () => {
        this.update();
        this.emit();
      }, () => void this.request("startup"));
    }
  }
  private resume: (() => void) | undefined;
  dispose() {
    this.amazon?.dispose();
    if (this.timer) clearTimeout(this.timer);
    if (this.resume) {
      document.removeEventListener("visibilitychange", this.resume);
      window.removeEventListener("focus", this.resume);
      this.resume = undefined;
    }
    this.listeners.clear();
  }
  private listeners = new Set<() => void>();
  private high = 0;
  private originTime = 0;
  private originTick = performance.now();
  private token = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastCheck = 0;
  private previousLicense: string | undefined;
  private initialized: Promise<void> | null = null;
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private now() {
    return Math.max(
      Math.floor(Date.now() / 1000),
      this.high,
      this.originTime +
        Math.floor((performance.now() - this.originTick) / 1000),
    );
  }
  private emit() {
    this.state = { ...this.state };
    for (const l of this.listeners) l();
  }
  private update() {
    const now = this.now(), c = this.normalClaims;
    if (c?.kind === "trial" && c.expires_at != null && now >= c.expires_at && this.high < c.expires_at) {
      // Remember the observed expiry even when the status service is offline.
      this.high = c.expires_at;
      try {
        this.persist();
      } catch {
        this.state.error = t("Lizenzspeicher nicht verfügbar", "License storage unavailable");
      }
    }
    // Both prior device purchases and Amazon purchases remain usable while offline.
    // A confirmed refund from the original checkout has a zero-length lease.
    const cachedPurchase = c?.kind === "purchase" && this.amazon && c.expires_at > c.issued_at ? c : null;
    const normalUnlocked = c?.kind === "permanent" || (c?.kind === "purchase" && now < c.expires_at) || !!cachedPurchase;
    const amazon = c?.kind !== "revoked" && !normalUnlocked ? this.amazon?.claims : null;
    this.state.claims = amazon || c;
    this.state.amazonPrice = this.amazon?.price;
    this.state.amazonStatus = this.amazon?.status;
    this.state.text = this.state.temporaryAccess
      ? t("Ohne Gerätekennung fortgesetzt", "Continued without device ID")
      : amazon ? localizedStatusText(amazon, amazon.issued_at)
      : cachedPurchase ? localizedStatusText(cachedPurchase, cachedPurchase.issued_at) : localizedStatusText(c, now);
    this.state.allowed =
      !this.settings.enabled ||
      this.state.temporaryAccess ||
      !!amazon ||
      normalUnlocked ||
      (!!c && c.kind !== "revoked" && (c.kind === "permanent" || now < c.expires_at!));
    if (this.timer) clearTimeout(this.timer);
    if (this.settings.enabled && c && (c.kind !== "permanent" || this.settings.checkManualRevocations)) {
      const remaining = (c.expires_at ?? now) - now;
      const untilCheck = c.kind !== "trial"
        ? Math.max(1, this.lastCheck + 3600 - now)
        : Math.max(1, remaining % 86400 || 86400);
      this.timer = setTimeout(
        () => {
          this.update();
          this.emit();
          if (this.shouldRecheck() && this.now() >= this.lastCheck + 3600) void this.request("startup");
        },
        Math.min(untilCheck, remaining > 0 ? remaining : 3600) * 1000 + 50,
      );
    }
  }
  private shouldRecheck() {
    const kind = this.normalClaims?.kind;
    return kind === "purchase" || kind === "revoked" ||
      (kind === "permanent" && this.settings.checkManualRevocations);
  }
  private persist() {
    const c = this.normalClaims;
    const high = c?.kind === "trial" && c.expires_at != null
      ? Math.min(this.now(), c.expires_at) : this.now();
    localStorage.setItem(
      STORAGE,
      JSON.stringify({ token: this.token, high }),
    );
  }
  init() {
    return (this.initialized ||= this.initialize());
  }
  continueWithoutIdentity() {
    if (!this.state.ready || !this.state.canSkip || this.state.allowed) return;
    this.state.temporaryAccess = true;
    this.update();
    this.emit();
  }
  // A missing device identity must never lock the app: the host keeps a stable
  // fallback id and the client shows a hint instead of a blocking error.
  private provisionalId() {
    const created = [...crypto.getRandomValues(new Uint8Array(8))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    try {
      const saved = localStorage.getItem(HOST_ID);
      if (saved && /^[0-9a-f]{16}$/.test(saved)) return saved;
      localStorage.setItem(HOST_ID, created);
    } catch {
      /* storage unavailable */
    }
    return created;
  }
  // Identities are ordered by preference. A stored license decides which one is
  // used, so a device that is already approved never loses access because a newer
  // client learned a better hardware id.
  private async identities(): Promise<Identity[]> {
    if (this.platform === "android-tv") {
      const device = await withDeadline(3000, androidTvIdentity).catch(
        () => null,
      );
      const mac = normalizeMac(device?.mac || "");
      const list: Identity[] = [];
      const add = (raw: string | undefined, source: string, warning = "") => {
        if (raw && !list.some((entry) => entry.raw === raw)) {
          list.push({
            raw,
            platform: "android-tv",
            fingerprintAs: "android-tv",
            source,
            warning,
            mac,
          });
        }
      };
      let remembered: string | undefined,
        provisional: string | undefined,
        legacy: string | undefined;
      try {
        const stored = localStorage.getItem(ANDROID_BINDING);
        if (stored && /^[0-9a-f]{16}$/.test(stored)) remembered = stored;
        const earlier = localStorage.getItem(HOST_ID);
        if (earlier && /^[0-9a-f]{16}$/.test(earlier)) provisional = earlier;
        legacy = localStorage.getItem(LEGACY_ID) || undefined;
      } catch {
        /* storage unavailable */
      }
      const source =
        device?.source === "host-fallback"
          ? "App-Gerätekennung"
          : "Android-Gerätekennung";
      if (remembered === device?.id) add(remembered, source);
      else if (remembered === provisional) add(remembered, PROVISIONAL_SOURCE);
      else add(remembered, "Gespeicherte Gerätekennung");
      add(device?.id, source);
      add(device?.fallbackId, "App-Gerätekennung");
      if (!list.length) provisional ||= this.provisionalId();
      add(
        provisional,
        PROVISIONAL_SOURCE,
        device?.id
          ? ""
          : t("Der Stick meldet derzeit keine native Geräte-ID. Für die Freischaltung gilt die angezeigte Geräte-ID.", "The stick does not currently report a native device ID. Use the displayed device ID for activation."),
      );
      // Fire TV and Google TV clients before 0.8.7 registered a stored random id
      // under the Samsung platform. Keeping that candidate preserves approvals.
      if (legacy)
        list.push({
          raw: legacy,
          platform: "samsung",
          fingerprintAs: "android-tv",
          source: "Bisherige Gerätekennung",
          mac,
          warning: "",
        });
      return list;
    }
    const api = (window as any).webapis;
    let raw = "",
      mac: string | null = null;
    try {
      raw = String(api?.productinfo?.getDuid() || "");
    } catch {
      /* unavailable */
    }
    try {
      mac = normalizeMac(api?.network?.getMac() || "");
    } catch {
      /* MAC not exposed */
    }
    const list: Identity[] = [];
    if (this.platform === "samsung") {
      let remembered: string | null = null;
      try {
        remembered = localStorage.getItem(SAMSUNG_DUID);
      } catch {
        /* storage unavailable */
      }
      for (const duid of new Set([raw, remembered])) {
        if (duid)
          list.push({
            raw: duid,
            platform: "samsung",
            fingerprintAs: "samsung",
            source: "Samsung DUID",
            warning: "",
            mac,
          });
      }
    }
    try {
      let saved = localStorage.getItem(LEGACY_ID);
      const actualSamsung =
        this.platform === "samsung" && !!(api?.avplay || (window as any).tizen);
      if (
        !saved &&
        !list.length &&
        !actualSamsung &&
        typeof crypto.randomUUID === "function"
      ) {
        saved = crypto.randomUUID();
        localStorage.setItem(LEGACY_ID, saved);
      }
      if (saved)
        list.push({
          raw: saved,
          platform: this.platform,
          fingerprintAs: this.platform,
          source:
            this.platform === "lg"
              ? "App-Gerätekennung"
              : "Gespeicherte Gerätekennung",
          mac,
          warning: "",
        });
      const provisional = localStorage.getItem(HOST_ID);
      if (provisional)
        list.push({
          raw: provisional,
          platform: this.platform,
          fingerprintAs: this.platform,
          source: PROVISIONAL_SOURCE,
          mac,
          warning: "",
        });
    } catch {
      /* storage unavailable */
    }
    if (!list.length)
      list.push({
        raw: this.provisionalId(),
        platform: this.platform,
        fingerprintAs: this.platform,
        source: PROVISIONAL_SOURCE,
        mac,
        warning: t("Der TV meldet derzeit keine native Gerätekennung.", "The TV does not currently report a native device ID."),
      });
    return list;
  }
  private selectIdentity(identity: BoundIdentity) {
    this.binding = identity;
    this.state.subject = identity.subject;
    this.state.deviceId = deviceCode(identity.subject);
    this.state.mac = identity.mac;
    this.state.identitySource = sourceLabel(identity.source);
    this.state.warning = identity.warning;
    if (this.platform === "android-tv" && identity.platform === "android-tv") {
      try {
        localStorage.setItem(ANDROID_BINDING, identity.raw);
      } catch {
        /* storage unavailable */
      }
    }
    if (this.platform === "samsung" && identity.source === "Samsung DUID") {
      try {
        localStorage.setItem(SAMSUNG_DUID, identity.raw);
      } catch {
        /* storage unavailable */
      }
    }
  }
  private async initialize() {
    try {
      const candidates = await this.identities();
      this.state.canSkip = candidates.every(
        ({ source, mac }) => source === PROVISIONAL_SOURCE && !mac,
      );
      this.candidates = await Promise.all(
        candidates.map(async (candidate) => ({
          ...candidate,
          subject: await fingerprint(candidate.fingerprintAs, candidate.raw),
        })),
      );
      let saved: { token?: string; high?: number } = {},
        damaged = false;
      try {
        saved = JSON.parse(localStorage.getItem(STORAGE) || "{}") || {};
      } catch {
        damaged = true;
      }
      this.high = Number.isSafeInteger(saved.high) ? saved.high! : 0;
      this.originTime = this.now();
      let chosen = this.candidates[0],
        claims: Claims | null = null;
      if (saved.token)
        for (const candidate of this.candidates) {
          try {
            claims = await verifyLicense(
              saved.token,
              this.settings.keys,
              candidate.subject,
              candidate.platform,
              this.now(),
              true,
            );
            chosen = candidate;
            this.token = saved.token;
            this.high = Math.max(this.high, claims.issued_at);
            break;
          } catch {
            /* try the next identity */
          }
        }
      this.selectIdentity(chosen);
      this.normalClaims = claims;
      if (this.amazon) await this.amazon.start(this.candidates.filter(candidate => candidate.platform === "android-tv")
        .map(candidate => candidate.subject));
      this.previousLicense = !claims ? saved.token : undefined;
      if (damaged)
        this.state.error =
          t("Gespeicherte Lizenz ist beschädigt. Bitte wiederherstellen.", "Saved license is damaged. Please restore it.");
      else if (saved.token && !claims)
        this.state.error =
          t("Lizenz konnte nicht geprüft werden. Bitte wiederherstellen.", "License could not be verified. Please restore it.");
      this.state.ready = true;
      this.update();
      this.emit();
      if (this.settings.enabled && (this.normalClaims?.kind !== "permanent" || this.shouldRecheck()))
        await this.request("startup");
      const resume = () => {
        if (this.normalClaims && (this.normalClaims.kind !== "permanent" || this.shouldRecheck())) {
          this.update();
          try {
            this.persist();
          } catch {
            this.state.error = t("Lizenzspeicher nicht verfügbar", "License storage unavailable");
          }
          this.emit();
          if (this.shouldRecheck() && this.now() >= this.lastCheck + 3600) void this.request("startup");
        }
      };
      this.resume = resume;
      document.addEventListener("visibilitychange", resume);
      window.addEventListener("focus", resume);
    } catch {
      this.state.ready = true;
      this.state.error =
        t("Die Gerätekennung konnte nicht ermittelt werden. Bitte starte die App neu.", "The device ID could not be determined. Please restart the app.");
      this.update();
      this.emit();
    }
  }
  async checkoutLink(): Promise<string | null> {
    const identity = this.binding;
    const url = this.settings.checkoutUrl;
    if (this.amazon || !identity || !url || this.state.canSkip || this.state.claims?.kind === "revoked" ||
        (this.state.allowed && ["permanent", "purchase"].includes(this.state.claims?.kind || ""))) return null;
    try {
      return await withDeadline(8000, async (signal) => {
        const response = await fetch(new URL("api/config", url), { signal, cache: "no-store" });
        if (!response.ok || (await response.json()).checkoutReady !== true) return null;
        const registration = await fetch(this.settings.apiUrl + "/v1/device/register", {
          method: "POST", signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subject: identity.subject, platform: identity.platform,
            mac_hash: identity.mac ? await macAlias(identity.mac) : null }),
        });
        if (!registration.ok || (await registration.json()).registered !== true) return null;
        const destination = new URL(url);
        const mac = identity.mac && normalizeMac(identity.mac);
        destination.hash = `device=${encodeURIComponent(deviceCode(identity.subject))}${mac ? `&mac=${encodeURIComponent(mac)}` : ""}`;
        return destination.href;
      });
    } catch { return null; }
  }

  startTrial() {
    return this.request("trial");
  }
  buyAmazon() {
    this.amazon?.buy();
  }
  restoreAmazon() {
    this.amazon?.restore();
  }
  refresh() {
    return this.request("activation");
  }
  private async request(mode: "trial" | "activation" | "startup") {
    const binding = this.binding;
    if (this.state.busy || !binding) return;
    if (!this.settings.enabled || !this.settings.apiUrl) {
      this.state.error = t("Der Lizenzdienst ist noch nicht eingerichtet.", "The license service is not configured yet.");
      this.emit();
      return;
    }
    const startup = mode === "startup";
    const activation = mode === "activation" || (startup && !this.normalClaims);
    this.state.busy = true;
    this.lastCheck = this.now();
    this.update();
    if (!startup) this.state.error = "";
    this.emit();
    try {
      const path =
        mode === "trial"
          ? "/v1/trial/start"
          : activation
            ? "/v1/license/activation"
            : "/v1/license";
      const identities = [
        binding,
        ...this.candidates.filter((candidate) => candidate !== binding),
      ];
      const lookup = (
        activation && this.normalClaims?.kind !== "permanent"
          ? identities
          : [binding]
      ).map((candidate) => ({
        candidate,
        path,
        missing: activation ? "NOT_APPROVED" : "",
      }));
      if (mode === "trial" && identities.length > 1) {
        lookup.unshift(
          ...identities.map((candidate) => ({
            candidate,
            path: "/v1/license",
            missing: "TRIAL_NOT_STARTED",
          })),
        );
      }
      const macHash = binding.mac ? await macAlias(binding.mac) : null;
      const result = await withDeadline(
        startup ? 5000 : 10000,
        async (signal, expired) => {
          for (const { candidate, path: route, missing } of lookup) {
            if (expired()) throw Error(t("Zeitüberschreitung beim Lizenzabruf.", "License request timed out."));
            const response = await fetch(this.settings.apiUrl + route, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                subject: candidate.subject,
                platform: candidate.platform,
                mac_hash: macHash,
                purchase_version: 2,
                revocation_version: 1,
                previous_license: this.previousLicense,
              }),
              signal,
            });
            const data = await response.json();
            if (!response.ok) {
              if (
                missing &&
                (response.status === 404 || response.status === 409) &&
                data.code === missing
              )
                continue;
              throw Error(
                data.code === "TRIAL_NOT_STARTED"
                  ? t("Testversion noch nicht gestartet.", "Trial not started yet.")
                  : t("Freischaltung derzeit nicht abrufbar. Bitte erneut versuchen.", "Activation currently unavailable. Please try again."),
              );
            }
            const claims = await verifyLicense(
              data.license,
              this.settings.keys,
              candidate.subject,
              candidate.platform,
              this.now(),
              true,
            );
            if (activation && claims.kind === "trial")
              throw Error(t("Noch keine Freischaltung vorhanden.", "No activation available yet."));
            return { candidate, claims, token: data.license as string };
          }
          throw Error(t("Noch keine Freischaltung vorhanden.", "No activation available yet."));
        },
      );
      // A trial is not a refund. Keep a verified purchase for its signed term.
      if (result.claims.kind === "trial" && this.normalClaims?.kind === "purchase" &&
          this.now() < this.normalClaims.expires_at) return;
      this.high = Math.max(this.now(), result.claims.issued_at);
      this.originTime = this.high;
      this.originTick = performance.now();
      this.token = result.token;
      this.previousLicense = undefined;
      this.selectIdentity(result.candidate);
      this.normalClaims = result.claims;
      if (
        result.claims.kind === "permanent" ||
        this.now() < result.claims.expires_at!
      ) {
        this.state.temporaryAccess = false;
      }
      this.state.error = "";
      try {
        this.persist();
      } catch {
        this.state.error = t("Lizenzspeicher nicht verfügbar", "License storage unavailable");
      }
      this.update();
    } catch (e) {
      if (!startup) this.state.error = (e as Error).message;
    } finally {
      this.state.busy = false;
      this.emit();
    }
  }
  refreshLanguage() {
    this.update();
    if (this.state.identitySource && this.binding) {
      this.state.identitySource = sourceLabel(this.binding.source);
    }
    this.emit();
  }
}
export const licenseClient = new LicenseClient();
