import { fingerprint } from "../shared/protocol.mjs";

const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const CODE = /^D7(?:-[0-9A-F]{4}){6}$/;
const EMAIL = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
const reply = (value, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "no-store" },
});
const hash = token => fingerprint("checkout-recovery", token);
const WINDOW_SECONDS = 900;

export function recoveryReady(env) {
  return Boolean(env.RESEND_API_KEY && env.RECOVERY_FROM &&
    (env.CHECKOUT_MODE === "live" ||
      (env.CHECKOUT_MODE === "test" && EMAIL.test(env.RECOVERY_TEST_EMAIL || ""))));
}

export async function sendRecoveryLink(env, email, link, code) {
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.RECOVERY_FROM, to: [email], subject: "Dado Player – Freischaltung wiederherstellen",
      text: `Bestätige die Wiederherstellung für ${code}. Der Link ist 15 Minuten gültig.\n\n${link}\n\nWenn du die Änderung nicht angefordert hast, kannst du diese E-Mail ignorieren.`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) throw Error("Wiederherstellungslink konnte nicht gesendet werden.");
}

export async function requestRecovery(db, env, input, now, origin, stripe, send, lookup) {
  if (!recoveryReady(env)) return reply({ error: "Wiederherstellung derzeit nicht verfügbar." }, 503);
  const orderId = typeof input.order === "string" ? input.order.trim().toLowerCase() : "";
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!ID.test(orderId) || !CODE.test(code) || email.length > 254 || !EMAIL.test(email)) {
    return reply({ error: "Bitte Bestellnummer, Kauf-E-Mail und neue D7-Geräte-ID prüfen." }, 400);
  }
  // Keep the response identical for unmatched orders, addresses and devices.
  const accepted = () => reply({ requested: true }, 202);
  if (env.CHECKOUT_MODE === "test" && email !== env.RECOVERY_TEST_EMAIL.toLowerCase()) return accepted();
  const order = await db.prepare(`SELECT o.*, d.platform FROM checkout_orders o
    JOIN checkout_devices d ON d.subject=o.subject
    WHERE o.id=? AND o.state='paid' AND o.manual_hold=0 AND o.payment_id IS NOT NULL AND o.session_id IS NOT NULL`)
    .bind(orderId).first();
  if (!order) return accepted();
  const session = await stripe(env.STRIPE_SECRET_KEY, `/checkout/sessions/${encodeURIComponent(order.session_id)}`);
  if (session.id !== order.session_id || session.livemode !== (env.CHECKOUT_MODE === "live") ||
      session.payment_status !== "paid" || session.metadata?.dado_order !== order.id ||
      session.customer_details?.email?.trim().toLowerCase() !== email) return accepted();
  const [device] = await lookup(code);
  if (!device || device.approved_at != null || device.revoked_at != null || device.subject === order.subject || device.platform !== order.platform) return accepted();
  const token = crypto.randomUUID();
  const key = await hash(token);
  const [, insert] = await db.batch([
    db.prepare("DELETE FROM checkout_recoveries WHERE expires_at<=?").bind(now),
    db.prepare(`INSERT INTO checkout_recoveries SELECT ?,?,?,?,?
      WHERE NOT EXISTS (SELECT 1 FROM checkout_recoveries WHERE order_id=? AND expires_at>?)`)
      .bind(key,order.id,order.subject,device.subject,now+WINDOW_SECONDS,order.id,now+WINDOW_SECONDS-60),
  ]);
  if (!Number(insert.meta?.changes ?? insert.changes ?? 0)) return accepted();
  try {
    await send(env,email,`${origin}/#restore=${token}`,code);
  } catch {
    await db.prepare("DELETE FROM checkout_recoveries WHERE token_hash=?").bind(key).run();
    return reply({ error: "E-Mail-Dienst vorübergehend nicht verfügbar." }, 503);
  }
  return accepted();
}

export async function finishRecovery(db, env, input, now) {
  if (!recoveryReady(env) || !ID.test(input.token || "")) return reply({ error: "Wiederherstellungslink ungültig." }, 400);
  const key = await hash(input.token.toLowerCase());
  const live = env.CHECKOUT_MODE === "live";
  const [result] = await db.batch([
    db.prepare(`WITH recovery AS (SELECT * FROM checkout_recoveries WHERE token_hash=? AND expires_at>?)
      UPDATE checkout_orders SET subject=(SELECT target FROM recovery),updated_at=?,revision=revision+1
      WHERE id=(SELECT order_id FROM recovery) AND subject=(SELECT source FROM recovery)
      AND state='paid' AND manual_hold=0
      AND NOT EXISTS (SELECT 1 FROM checkout_orders WHERE subject=(SELECT target FROM recovery)
        AND state IN ('paid','pending','disputed'))
      ${live ? `AND EXISTS (SELECT 1 FROM devices WHERE subject=(SELECT target FROM recovery) AND approved_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM device_revocations WHERE subject IN ((SELECT target FROM recovery),(SELECT source FROM recovery)))
          AND NOT EXISTS (SELECT 1 FROM device_links WHERE subject=(SELECT target FROM recovery))` : ""}`)
      .bind(key,now,now),
    db.prepare(`INSERT INTO checkout_events(key,order_id,at,kind,state,actor)
      SELECT ?,order_id,?,'self-recovery','paid','verified-email' FROM checkout_recoveries
      WHERE token_hash=? AND changes()=1`).bind(`recovery:${key}`,now,key),
    db.prepare("DELETE FROM checkout_recoveries WHERE token_hash=?").bind(key),
  ]);
  return Number(result.meta?.changes ?? result.changes ?? 0) === 1
    ? reply({ restored: true })
    : reply({ error: "Der Link ist abgelaufen oder die Freischaltung kann nicht übertragen werden." }, 409);
}
