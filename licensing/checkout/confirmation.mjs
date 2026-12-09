const EMAIL = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
const MAX_SEND_AGE = 23 * 60 * 60;

export function confirmationReady(env) {
  return Boolean(env.RESEND_API_KEY && env.PURCHASE_FROM && env.PURCHASE_CONTRACT_TEXT?.trim() &&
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
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json",
      "Idempotency-Key": `dadopay-contract/${record.order_id}`,
    },
    body: JSON.stringify({
      from: env.PURCHASE_FROM, to: [record.email], reply_to: "dado7player@gmail.com",
      subject: "Dado Player – Bestätigung deiner Freischaltung", text: record.message,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) throw Error("Kaufbestätigung konnte nicht übergeben werden.");
  const { id } = await result.json();
  if (typeof id !== "string" || !id) throw Error("Fehlende Zustellreferenz.");
  return id;
}

export async function deliverConfirmation(db, env, orderId, now, send) {
  const record = await db.prepare(`SELECT c.*,o.state FROM checkout_confirmations c
    JOIN checkout_orders o ON o.id=c.order_id WHERE c.order_id=?`).bind(orderId).first();
  if (!record || record.sent_at != null || record.state !== "paid") return true;
  if (!confirmationReady(env) || now - record.created_at >= MAX_SEND_AGE) return false;
  try {
    const receipt = await send(env, record);
    await db.prepare("UPDATE checkout_confirmations SET receipt_id=?,sent_at=? WHERE order_id=? AND sent_at IS NULL")
      .bind(receipt,now,orderId).run();
    return true;
  } catch {
    return false;
  }
}
