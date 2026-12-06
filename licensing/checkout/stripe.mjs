const encoder = new TextEncoder();

export async function stripeRequest(secret, path, params, orderId) {
  const headers = { Authorization: `Bearer ${secret}`, "Stripe-Version": "2025-03-31.basil" };
  if (params) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (orderId) headers["Idempotency-Key"] = orderId;
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    method: params ? "POST" : "GET",
    headers,
    body: params ? new URLSearchParams(params) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const safeField = value => typeof value === "string" && /^[a-zA-Z0-9_\[\].-]{1,120}$/.test(value) ? value : null;
    console.error("Stripe request failed", {
      status: response.status, requestId: safeField(response.headers.get("request-id")),
      type: safeField(data?.error?.type), code: safeField(data?.error?.code), param: safeField(data?.error?.param),
    });
    throw new Error("Stripe konnte die Anfrage nicht bestätigen.");
  }
  return response.json();
}

export async function validSignature(raw, header, secret, now) {
  const fields = (header || "").split(",").map(value => value.trim());
  const timestamp = fields.find(value => /^t=\d+$/.test(value))?.slice(2);
  if (!secret || !timestamp || Math.abs(now - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const prefix = encoder.encode(timestamp + ".");
  const signed = new Uint8Array(prefix.length + raw.byteLength);
  signed.set(prefix);
  signed.set(new Uint8Array(raw), prefix.length);
  for (const field of fields) {
    if (!/^v1=[a-f0-9]{64}$/i.test(field)) continue;
    const signature = Uint8Array.from(field.slice(3).match(/../g), hex => parseInt(hex, 16));
    if (await crypto.subtle.verify("HMAC", key, signature, signed)) return true;
  }
  return false;
}

export function paymentSnapshot(session, payment, charge, dispute) {
  if (session.status === "expired" && session.payment_status !== "paid") return { state: "expired" };
  if (session.payment_status !== "paid" || payment?.status !== "succeeded") return { state: "pending" };
  if (!charge) throw new Error("Die bestätigte Zahlung hat keine zugehörige Belastung.");
  const presentation = charge.presentment_details || payment.presentment_details || session.presentment_details;
  const balance = charge.balance_transaction;
  const state = charge.refunded ? "refunded"
    : dispute?.status === "lost" ? "revoked"
    : dispute && !["won", "warning_closed"].includes(dispute.status) ? "disputed"
    : "paid";
  return {
    state,
    paidAmount: presentation?.presentment_amount ?? charge.amount,
    paidCurrency: presentation?.presentment_currency ?? charge.currency,
    refundedAmount: charge.amount_refunded ?? 0,
    fee: balance?.fee ?? null,
    net: balance?.net ?? null,
    settlementCurrency: balance?.currency ?? null,
  };
}
