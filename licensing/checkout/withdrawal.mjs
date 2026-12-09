const ORDER_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const EMAIL = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
const date = new Intl.DateTimeFormat("de-DE", {
  dateStyle: "long", timeStyle: "long", timeZone: "Europe/Berlin",
});

export function withdrawalReady(env) {
  return Boolean(env.RESEND_API_KEY && env.WITHDRAWAL_FROM &&
    (env.CHECKOUT_MODE === "live" || (env.CHECKOUT_MODE === "test" && EMAIL.test(env.WITHDRAWAL_TEST_EMAIL || ""))));
}

export async function sendWithdrawalReceipt(env, receipt) {
  const timestamp = date.format(new Date(receipt.received_at * 1000));
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `dadopay-withdrawal/${receipt.order_id}`,
    },
    body: JSON.stringify({
      from: env.WITHDRAWAL_FROM,
      to: [receipt.email],
      reply_to: "dado7player@gmail.com",
      subject: "DadoPay – Eingang deines Widerrufs",
      text: [
        "Wir bestätigen den Eingang deiner Widerrufserklärung für folgende Bestellung.",
        `Name: ${receipt.name}`,
        `Bestellnummer: ${receipt.order_id}`,
        `Eingang: ${timestamp}`,
        "",
        "Erklärung: Hiermit widerrufe ich den Vertrag über die Freischaltung von Dado Player zu der genannten Bestellung.",
        "",
        "Diese E-Mail bestätigt den Eingang. Sie bestätigt keine Erstattung.",
        "Dado IT Solutions · https://dadoplayer.netlify.app/impressum",
      ].join("\n"),
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("E-Mail konnte nicht übergeben werden.");
  const result = await response.json();
  if (typeof result.id !== "string" || !result.id) throw Error("E-Mail-Anbieter hat keine Referenz geliefert.");
  return result.id;
}

export async function requestWithdrawal(db, env, input, now, send) {
  if (!withdrawalReady(env)) return { status: 503, error: "Der Widerruf ist in dieser Testumgebung nicht eingerichtet." };
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const order = typeof input.order === "string" ? input.order.trim().toLowerCase() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (input.confirmed !== true || !name || name.length > 120 || /[\u0000-\u001f\u007f]/u.test(name) ||
      !ORDER_ID.test(order) || email.length > 254 || !EMAIL.test(email)) {
    return { status: 400, error: "Bitte Name, Bestellnummer und E-Mail-Adresse vollständig angeben." };
  }
  if (env.CHECKOUT_MODE === "test" && email !== env.WITHDRAWAL_TEST_EMAIL.toLowerCase()) {
    return { status: 400, error: "Für diese Vorschau ist nur die freigegebene Testadresse zugelassen." };
  }
  const eligible = await db.prepare(`SELECT id FROM checkout_orders
    WHERE id=? AND payment_id IS NOT NULL AND state IN ('paid','refunded','disputed','revoked')`).bind(order).first();
  if (!eligible) return { status: 404, error: "Keine passende bezahlte Bestellung gefunden." };
  await db.prepare(`INSERT OR IGNORE INTO checkout_withdrawals(order_id,name,email,received_at)
    VALUES(?,?,?,?)`).bind(order, name, email, now).run();
  const receipt = await db.prepare("SELECT * FROM checkout_withdrawals WHERE order_id=?").bind(order).first();
  if (receipt.email !== email || receipt.name !== name) {
    return { status: 409, error: "Für diese Bestellung ist bereits ein Widerruf mit anderen Angaben erfasst." };
  }
  if (!receipt.receipt_id) {
    try {
      const deliveryId = await send(env, receipt);
      await db.prepare("UPDATE checkout_withdrawals SET receipt_id=? WHERE order_id=? AND receipt_id IS NULL")
        .bind(deliveryId, order).run();
    } catch {
      return { status: 202, received: true, emailSent: false, receivedAt: receipt.received_at };
    }
  }
  return { status: 200, received: true, emailSent: true, receivedAt: receipt.received_at };
}
