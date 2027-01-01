import { useEffect, useRef, useState } from "preact/hooks";
import qrcode from "qrcode-generator";
import { syncRequest } from "./connect";
import { TVInput } from "./input";
import { type AppLanguage, translate } from "./i18n";

type Peer = { id: string; name: string | null; platform: string };
type Status = { group: string | null; name: string; peers: Peer[]; pending: Peer | null; waiting: boolean };
type Invite = Status & { code: string; qr: string; expires: number };
const idle: Status = { group: null, name: "", peers: [], pending: null, waiting: false };
const key = "dado.sync.enabled.v1";

export function activeSyncGroup(): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function SyncSettings({ group, setGroup, language }: {
  group: string | null;
  setGroup: (group: string | null) => void;
  language: AppLanguage;
}) {
  const t = (de: string, en: string) => translate(language, de, en);
  const [status, setStatus] = useState<Status>(idle);
  const [started, setStarted] = useState(!!group);
  const [name, setName] = useState("");
  const [proof, setProof] = useState("");
  const [invite, setInvite] = useState<{ code: string; image: string; expires: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const busyRef = useRef(false);
  const actionRevision = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const saveStatus = (next: Status) => {
    if (!mounted.current) return;
    if (next.group) localStorage.setItem(key, next.group);
    else localStorage.removeItem(key);
    setGroup(next.group);
    setStatus(next);
  };
  async function act(action: string, body: unknown = {}) {
    if (busyRef.current) return;
    busyRef.current = true;
    actionRevision.current++;
    setBusy(true);
    setMessage("");
    try {
      const next = await syncRequest<Invite>(action, body);
      saveStatus(next);
      if (!mounted.current) return;
      if (action === "status") setName(next.name);
      if (action === "invite") {
        const qr = qrcode(0, "M");
        qr.addData("dado-sync://pair/" + next.qr);
        qr.make();
        setInvite({ code: next.code, image: qr.createDataURL(5, 16), expires: next.expires });
      } else if (["approve", "cancel", "leave"].includes(action)) {
        setInvite(null);
      }
      if (action === "leave") setStarted(false);
      if (action === "join") setProof("");
      if (action === "name") setMessage(t("Gerätename gespeichert.", "Device name saved."));
    } catch (error) {
      if (mounted.current) setMessage((error as Error).message);
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (group) void act("status");
  }, []);
  useEffect(() => {
    if (!invite && !status.waiting) return;
    let disposed = false;
    let polling = false;
    const timer = setInterval(async () => {
      if (invite && invite.expires * 1000 <= Date.now()) setInvite(null);
      if (document.hidden || busyRef.current || polling) return;
      polling = true;
      const requestRevision = actionRevision.current;
      try {
        const next = await syncRequest<Status>("status");
        if (!disposed && !busyRef.current && requestRevision === actionRevision.current) saveStatus(next);
      } catch { /* The next visible poll can retry. */ }
      finally { polling = false; }
    }, 5000);
    return () => { disposed = true; clearInterval(timer); };
  }, [invite, status.waiting]);

  if (!started) return <div class="sync-settings">
    <p>{t("Kopple deine Geräte einmal, um Favoriten, Wiedergabefortschritt, Teams und Ligen abzugleichen.", "Pair your devices once to sync favorites, watch progress, teams and leagues.")}</p>
    <button class="primary" onClick={() => { setStarted(true); void act("status"); }}>{t("Gerätesynchronisierung einrichten", "Set up device sync")}</button>
  </div>;
  const peerName = (peer: Peer) => peer.name || peer.platform;
  return <div class="sync-settings">
    <label>{t("Name dieses Geräts", "Name of this device")}
      <TVInput value={name} maxLength={40} onInput={e => setName(e.currentTarget.value)} />
    </label>
    <div class="sync-actions">
      <button disabled={busy || !name.trim()} onClick={() => void act("name", {name})}>{t("Namen speichern", "Save name")}</button>
      <button disabled={busy || !!status.pending} onClick={() => void act("invite")}>{t("Eigenen Code anzeigen", "Show my code")}</button>
    </div>
    {invite && <figure class="sync-invite">
      <img src={invite.image} alt={t("QR-Code für die Gerätekopplung", "Device pairing QR code")} />
      <figcaption>{invite.code}</figcaption>
    </figure>}
    <label>{t("Code des anderen Geräts", "Code from the other device")}
      <TVInput value={proof} maxLength={16} onInput={e => setProof(e.currentTarget.value)} />
    </label>
    <button disabled={busy || !proof.trim() || status.waiting} onClick={() => void act("join", {proof})}>{t("Gerät koppeln", "Pair device")}</button>
    {status.waiting && <p role="status">{t("Bitte bestätige die Kopplung am anderen Gerät.", "Confirm pairing on the other device.")}</p>}
    {status.pending && <button class="primary" disabled={busy} onClick={() => void act("approve", {pending: status.pending!.id})}>
      {t("Kopplung bestätigen", "Confirm pairing")} · {peerName(status.pending)}
    </button>}
    {(invite || status.waiting || status.pending) && <button disabled={busy} onClick={() => void act("cancel")}>{t("Kopplung abbrechen", "Cancel pairing")}</button>}
    {group && <>
      <p>{t("Gekoppelte Geräte", "Paired devices")}</p>
      <ul>{status.peers.map(peer => <li key={peer.id}>{peerName(peer)}</li>)}</ul>
      <button disabled={busy} onClick={() => void act("leave")}>{t("Dieses Gerät trennen", "Disconnect this device")}</button>
    </>}
    {message && <p role="status">{message}</p>}
  </div>;
}
