import {fingerprint, verifyLicense, type Claims} from "../../../licensing/shared/protocol.mjs";
import {tvCommand} from "./google-tv";
import type {AmazonSnapshot, AmazonStatus} from "./amazon-store";

const storage = "dado.license.amazon.v1";
const refreshInterval = 60 * 60_000;
const retryInterval = 30_000;
type Proof = Claims & {kind: "purchase"; store: "amazon"; store_account: string};

function isAmazonProof(claims: Claims): claims is Proof {
  return claims.kind === "purchase" && claims.platform === "android-tv" &&
    claims.store === "amazon" && /^[a-f0-9]{64}$/.test(claims.store_account || "") &&
    claims.expires_at > claims.issued_at;
}

export class AmazonLicense {
  claims: Proof | null = null;
  price = "";
  status: AmazonStatus = "idle";
  private subjects: readonly string[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private queued = false;
  private force = false;
  private stopped = false;
  private generation = 0;
  private failures = new Map<string, AmazonStatus>();
  private nextAttempt = new Map<string, number>();

  constructor(
    private readonly apiUrl: string,
    private readonly keys: Record<string, JsonWebKey>,
    private readonly changed: () => void,
    private readonly deviceRevoked: () => void,
  ) {}

  async start(subjects: readonly string[]) {
    this.subjects = subjects;
    try {
      const token = localStorage.getItem(storage);
      if (token) {
        for (const subject of subjects) {
          const claims = await this.verify(token, subject).catch(() => null);
          if (claims) {
            this.claims = claims;
            break;
          }
        }
      }
    } catch { /* No readable purchase cache. */ }
    if (this.stopped) return;
    window.addEventListener("dado-amazon-purchases", this.onNativeChange);
    window.addEventListener("online", this.onOnline);
    void this.sync();
  }

  dispose() {
    this.stopped = true;
    this.generation++;
    clearTimeout(this.timer);
    window.removeEventListener("dado-amazon-purchases", this.onNativeChange);
    window.removeEventListener("online", this.onOnline);
  }

  buy() { tvCommand("amazon-buy"); }

  restore() {
    this.force = true;
    tvCommand("amazon-restore");
  }

  private onNativeChange = () => {
    this.generation++;
    void this.sync();
  };

  private onOnline = () => {
    this.force = true;
    void this.sync();
  };

  private async verify(token: string, subject: string) {
    const claims = await verifyLicense(token, this.keys, subject, "android-tv", Math.floor(Date.now()/1000), true);
    return isAmazonProof(claims) ? claims : null;
  }

  private clearProof() {
    this.claims = null;
    this.nextAttempt.clear();
    localStorage.removeItem(storage);
  }

  private async getSnapshot(): Promise<AmazonSnapshot> {
    const response = await fetch("/assets/tv/amazon-iap.json", {cache:"no-store"});
    if (!response.ok) throw Error("Amazon Appstore unavailable");
    return response.json();
  }

  private async sync() {
    if (this.stopped) return;
    if (this.running) { this.queued = true; return; }
    this.running = true;
    clearTimeout(this.timer);
    const generation = this.generation;
    const force = this.force;
    this.force = false;
    try {
      const snapshot = await this.getSnapshot();
      const {price, status, userId, receipts} = snapshot;
      this.price = price;
      this.status = status;
      if (!userId || !receipts.length && !this.claims) return;
      const account = await fingerprint("amazon-account", userId);
      if (generation !== this.generation) return;
      if (this.claims && this.claims.store_account !== account) this.clearProof();
      const records = await Promise.all(receipts.map(async receipt => ({
        ...receipt, id:await fingerprint("amazon-receipt", JSON.stringify([userId, receipt.receiptId])),
      })));
      if (generation !== this.generation) return;
      // The SDK can report refunds while the verification server is unavailable.
      if (records.some(record => record.canceled && record.id === this.claims?.license_id)) this.clearProof();
      for (const record of records) {
        if (generation !== this.generation) break;
        const {id, receiptId, canceled} = record;
        const subject = this.claims?.subject ?? this.subjects[0];
        if (!subject || !this.apiUrl) break;
        const attemptKey = id + subject + String(canceled);
        if (!force && Date.now() < (this.nextAttempt.get(attemptKey) ?? 0)) continue;
        if (!canceled && id !== this.claims?.license_id) {
          this.status = "verifying";
          this.changed();
        }
        let token: string | undefined;
        let outcome: AmazonStatus = canceled ? "canceled" : "received";
        let terminal = false;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
          const response = await fetch(this.apiUrl + "/v1/store/amazon/verify", {
            method:"POST", headers:{"Content-Type":"application/json"}, signal:controller.signal,
            body:JSON.stringify({subject, userId, receiptId}),
          });
          if (response.ok && !canceled) token = (await response.json()).license;
          if (response.status === 410) {
            outcome = "canceled";
            terminal = true;
          }
          if (response.status === 403 && !canceled) {
            const body = await response.json();
            if (generation !== this.generation) break;
            if (body.code === "DEVICE_REVOKED") {
              this.clearProof();
              this.deviceRevoked();
            }
            outcome = "rejected";
            terminal = true;
          }
        } catch { /* An interrupted check is retried using the stored receipt. */ }
        finally { clearTimeout(timeout); }
        if (generation !== this.generation) break;
        if (token) {
          const proof = await this.verify(token, subject).catch(() => null);
          if (generation !== this.generation) break;
          if (proof?.license_id === id && proof.store_account === account) {
            this.claims = proof;
            // A full cache must not lock this session. Only fulfill after persistence.
            localStorage.setItem(storage, token);
            this.failures.delete(id);
            this.nextAttempt.set(attemptKey, Date.now() + refreshInterval);
            this.changed();
            tvCommand("amazon-fulfilled", {userId, receiptId});
            continue;
          }
        }
        if (terminal) {
          if (this.claims?.license_id === id) this.clearProof();
          this.nextAttempt.set(attemptKey, Date.now() + refreshInterval);
        } else this.nextAttempt.set(attemptKey, Date.now() + retryInterval);
        this.failures.set(id, outcome);
      }
      const outcomes = records.map(({id}) => this.failures.get(id));
      this.status = !this.claims && outcomes.includes("received") ? "received" :
        this.claims ? (status === "restored" ? "idle" : status) :
        status === "pending" || status === "purchasing" || status === "restoring" ? status :
        outcomes.includes("canceled") ? "canceled" : outcomes.includes("rejected") ? "rejected" : status;
    } catch {
      this.status = "unavailable";
    } finally {
      this.running = false;
      if (!this.stopped) {
        this.changed();
        if (this.queued) {
          this.queued = false;
          void this.sync();
        } else this.timer = setTimeout(() => void this.sync(), retryInterval);
      }
    }
  }
}
