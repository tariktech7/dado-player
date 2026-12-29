import { mailReady, sendMail } from "./mail.mjs";

const EMAIL = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
const MAX_SEND_AGE = 23 * 60 * 60;

export function confirmationReady(env) {
  return Boolean(mailReady(env, env.PURCHASE_FROM) && env.PURCHASE_CONTRACT_TEXT?.trim() &&
    (env.CHECKOUT_MODE === "live" ||
      (env.CHECKOUT_MODE === "test" && EMAIL.test(env.PURCHASE_TEST_EMAIL || ""))));
}

export function confirmationEmail(env, session) {
  const value = session.customer_details?.email;
  if (typeof value !== "string" || value.length > 254 || !EMAIL.test(value)) return null;
  return env.CHECKOUT_MODE === "test" && value.toLowerCase() !== env.PURCHASE_TEST_EMAIL?.toLowerCase()
    ? null : value;
}

export function confirmationMessage(env, order, code, snapshot) {
  // Stripe uses minor currency units, including for non-EUR presentment.
  const parts = new Intl.NumberFormat("de-DE", { style: "currency", currency: snapshot.paidCurrency });
  const total = parts.format(snapshot.paidAmount / 10 ** parts.resolvedOptions().maximumFractionDigits);
  return [
    "Dado Player – Gerätefreischaltung",
    `Bestellnummer: ${order.id}`,
    `Geräte-ID beim Kauf: ${code}`,
    `Einmaliger Betrag: ${total}`,
    "",
    "Rufe die Freischaltung in der App unter „Lizenz & Gerät“ ab.",
    "Für eine Wiederherstellung benötigst du die Bestellnummer und diese E-Mail-Adresse.",
    "",
    env.PURCHASE_CONTRACT_TEXT.trim(),
  ].join("\n");
}

export async function sendPurchaseMessage(env, record) {
  return sendMail(env, {
    from: env.PURCHASE_FROM, to: record.email, replyTo: "dado7player@gmail.com",
    subject: "Dado Player – Bestätigung deiner Freischaltung", text: record.message,
  }, `dadopay-contract/${record.order_id}`);
}

export async function deliverConfirmation(db, env, orderId, now, send) {
  const record = await db.prepare(`SELECT c.*,o.state FROM checkout_confirmations c
    JOIN checkout_orders o ON o.id=c.order_id WHERE c.order_id=?`).bind(orderId).first();
  if (!record || record.sent_at != null || record.state !== "paid") return true;
  if (!confirmationReady(env) || now - record.created_at >= MAX_SEND_AGE) return false;
  // Different Stripe events can race for the same order. Reserve one send
  // across workers and let a later retry take over after a crashed sender.
  const bucket = "confirmation:" + orderId;
  const until = now + 60;
  const claim = await db.prepare(`INSERT INTO checkout_limits(bucket,count,expires_at)
    SELECT ?,1,? WHERE EXISTS (SELECT 1 FROM checkout_confirmations c JOIN checkout_orders o ON o.id=c.order_id
      WHERE c.order_id=? AND c.sent_at IS NULL AND o.state='paid')
    ON CONFLICT(bucket) DO UPDATE SET expires_at=excluded.expires_at WHERE expires_at<=? RETURNING bucket`)
    .bind(bucket,until,orderId,now).first();
  if (!claim) return false;
  try {
    const receipt = await send(env, record);
    await db.prepare("UPDATE checkout_confirmations SET receipt_id=?,sent_at=? WHERE order_id=? AND sent_at IS NULL")
      .bind(receipt,now,orderId).run();
    return true;
  } catch {
    await db.prepare("DELETE FROM checkout_limits WHERE bucket=? AND expires_at=?").bind(bucket,until).run();
    return false;
  }
}
