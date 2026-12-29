import { createRemoteJWKSet, jwtVerify } from "jose";
import { deviceCode, fingerprint, macAlias, signLicense } from "../shared/protocol.mjs";
import { activeStorePurchase } from "../shared/store-purchases.mjs";
import { paymentSnapshot, stripeRequest, validSignature } from "./stripe.mjs";
import { requestWithdrawal, sendWithdrawalReceipt, withdrawalReady } from "./withdrawal.mjs";
import { requestRecovery, finishRecovery, recoveryReady, sendRecoveryLink } from "./recovery.mjs";
import { confirmationReady, confirmationEmail, confirmationMessage, deliverConfirmation, sendPurchaseMessage } from "./confirmation.mjs";

const PRICE = 1000;
const DAY = 86400;
const CODE = /^D7(?:-[0-9A-F]{4}){6}$/;
const SUBJECT = /^[a-f0-9]{64}$/;
const TOKEN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const DEMO_CODE = "D7-0000-0000-0000-0000-0000-0001";
const platforms = new Set(["windows", "android", "android-tv", "samsung", "lg"]);
const labels = new Map([
  ["windows", "Windows"], ["android", "Android"], ["android-tv", "Google TV / Fire TV"],
  ["samsung", "Samsung TV"], ["lg", "LG webOS"],
]);
const deviceTypes = new Map([["fire-tv", "Fire TV"], ["google-tv", "Google TV"]]);
const events = new Set([
  "checkout.session.completed", "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed", "checkout.session.expired", "charge.refunded",
  "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed",
]);
const json = (value, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
});
const fail = (status, error) => json({ error }, status);
const digest = value => fingerprint("checkout", value);
const changed = result => Number(result.meta?.changes ?? result.changes ?? 0) > 0;
const bearer = request => request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];

async function bodyBytes(request, limit) {
  const stream = request.body?.getReader();
  if (!stream) throw new TypeError("Leere Anfrage");
  const parts = [];
  let length = 0;
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    length += value.length;
    if (length > limit) { await stream.cancel(); throw new RangeError("Anfrage zu groß"); }
    parts.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes.buffer;
}

async function lookup(db, identifier) {
  const code = String(identifier || "").trim().toUpperCase();
  if (CODE.test(code)) {
    const row = await db.prepare("SELECT * FROM checkout_devices WHERE code=?").bind(code).first();
    return row ? [row] : [];
  }
  const alias = await macAlias(code);
  if (!alias) return [];
  return (await db.prepare(
    "SELECT d.* FROM checkout_devices d JOIN checkout_aliases a ON a.subject=d.subject WHERE a.mac_hash=? LIMIT 2",
  ).bind(alias).all()).results;
}
async function lookupRegistered(db, identifier, now) {
  const code = String(identifier || "").trim().toUpperCase();
  const alias = CODE.test(code) ? null : await macAlias(code);
  if (!alias && !CODE.test(code)) return [];
  const match = alias ? "SELECT subject FROM aliases WHERE mac_hash=?" : "SELECT subject FROM devices WHERE code=?";
  const { results } = await db.prepare(`WITH matches AS (${match}), owners AS (
    SELECT DISTINCT COALESCE(link.primary_subject,matches.subject) AS subject
    FROM matches LEFT JOIN device_links link ON link.subject=matches.subject
  ) SELECT devices.*, r.revoked_at, COALESCE(devices.checkout_registered_at, (
    SELECT MAX(sibling.checkout_registered_at) FROM device_links link JOIN devices sibling ON sibling.subject=link.subject
    WHERE link.primary_subject=devices.subject
  )) AS purchase_registered_at FROM devices JOIN owners USING(subject)
    LEFT JOIN device_revocations r USING(subject) LIMIT 2`).bind(alias || code).all();
  if (results.length !== 1) return results;
  const [device] = results;
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO checkout_devices VALUES(?,?,?,?)")
      .bind(device.subject,device.code,device.platform,await digest(crypto.randomUUID())),
    db.prepare(`INSERT INTO checkout_device_details(subject,registered_at,trial_started_at) VALUES(?,?,?)
      ON CONFLICT(subject) DO UPDATE SET trial_started_at=COALESCE(checkout_device_details.trial_started_at,excluded.trial_started_at)`)
      .bind(device.subject,device.registered_at || device.started_at || now,device.started_at || null),
  ]);
  return results;
}

const relatedPurchaseSQL = `SELECT 1 FROM aliases a JOIN aliases b ON a.mac_hash=b.mac_hash
    JOIN devices current ON current.subject=a.subject
    JOIN devices related ON related.subject=b.subject AND related.platform=current.platform
    LEFT JOIN device_links link ON link.subject=related.subject
    JOIN devices owner ON owner.subject=COALESCE(link.primary_subject,related.subject)
    WHERE a.subject=? AND owner.subject<>? AND (owner.approved_at IS NOT NULL OR EXISTS(
      SELECT 1 FROM checkout_orders o WHERE o.subject=owner.subject AND o.state IN ('paid','pending','disputed')
    ) OR ${activeStorePurchase("owner.subject")}) LIMIT 1`;

async function storePurchase(db, subject) {
  return db.prepare(`SELECT 1 FROM devices WHERE subject=? AND ${activeStorePurchase("devices.subject")}`).bind(subject).first();
}

async function relatedPurchase(db, subject) {
  return db.prepare(relatedPurchaseSQL).bind(subject,subject).first();
}

async function createPair(db, subject, now, purpose) {
  const token = crypto.randomUUID();
  await db.batch([
    db.prepare("DELETE FROM checkout_pairs WHERE expires_at<=?").bind(now),
    db.prepare("INSERT INTO checkout_pairs VALUES(?,?,?)").bind(await digest(`${purpose}:${token}`), subject, now + 600),
  ]);
  return token;
}

async function deviceSummary(db, device, now) {
  const details = await db.prepare("SELECT * FROM checkout_device_details WHERE subject=?").bind(device.subject).first();
  const started = details?.trial_started_at ?? null;
  const ends = started === null ? null : started + 7 * DAY;
  return {
    platform: deviceTypes.get(details?.device_type) || labels.get(device.platform),
    maskedCode: `D7-…-${device.code.split("-").slice(-2).join("-")}`,
    registeredAt: details?.registered_at ?? null,
    trial: { started, ends, elapsed: started === null ? null : Math.max(0, now - started),
      remaining: ends === null ? null : Math.max(0, ends - now) },
  };
}

async function resolvePair(db, token, now, purpose) {
  if (!TOKEN.test(token || "")) return null;
  const hash = await digest(`${purpose}:${token}`);
  const row = await db.prepare(
    "SELECT d.* FROM checkout_pairs p JOIN checkout_devices d ON d.subject=p.subject WHERE p.token_hash=? AND p.expires_at>?",
  ).bind(hash, now).first();
  if (purpose === "qr" && row && !changed(await db.prepare("DELETE FROM checkout_pairs WHERE token_hash=?").bind(hash).run())) return null;
  return row;
}

async function adminIdentity(request, env) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.ACCESS_TEAM || !env.ACCESS_AUD || !env.ADMIN_EMAIL) return null;
  const issuer = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  try {
    const { payload } = await jwtVerify(token, createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer)),
      { issuer, audience: env.ACCESS_AUD, algorithms: ["RS256"] });
    const email = String(payload.email || "").toLowerCase();
    return email === env.ADMIN_EMAIL.toLowerCase() ? email : null;
  } catch { return null; }
}

async function authenticateDevice(db, request, subject) {
  const credential = bearer(request);
  if (!SUBJECT.test(subject || "") || !TOKEN.test(credential || "")) return null;
  return db.prepare("SELECT * FROM checkout_devices WHERE subject=? AND credential_hash=?")
    .bind(subject, await digest(credential)).first();
}

async function handleWebhook(request, db, env, stripe, now, live, sendConfirmation) {
  const raw = await bodyBytes(request, 262144);
  if (!await validSignature(raw, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET, now)) {
    return fail(400, "Ungültige Webhook-Signatur.");
  }
  const event = JSON.parse(new TextDecoder().decode(raw));
  if (event.livemode !== live) return fail(400, "Stripe-Umgebung stimmt nicht überein.");
  if (!events.has(event.type)) return json({ received: true });
  if (!/^evt_[a-zA-Z0-9]+$/.test(event.id || "")) return fail(400, "Ungültiges Ereignis.");
  const accept = async orderId => await deliverConfirmation(db,env,orderId,now,sendConfirmation)
    ? json({ received: true }) : fail(503, "Kaufbestätigung wird erneut versucht.");
  const processed=await db.prepare("SELECT order_id FROM checkout_events WHERE key=?").bind(event.id).first();
  if (processed) return accept(processed.order_id);
  const object = event.data?.object;
  const call = (path, params, key) => stripe(env.STRIPE_SECRET_KEY, path, params, key);
  let orderId = object?.metadata?.dado_order;
  if (!orderId && object?.payment_intent) {
    const payment = await call(`/payment_intents/${encodeURIComponent(object.payment_intent)}`);
    orderId = payment?.metadata?.dado_order;
  }
  if (!TOKEN.test(orderId || "")) return json({ received: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    const order = await db.prepare("SELECT * FROM checkout_orders WHERE id=?").bind(orderId).first();
    if (!order) return json({ received: true });
    const sessionId = order.session_id || (event.type.startsWith("checkout.session.") ? object.id : null);
    if (!sessionId) return fail(503, "Checkout wird noch zugeordnet.");
    const session = await call(`/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=payment_intent.latest_charge.balance_transaction`);
    if (session.id !== sessionId || session.metadata?.dado_order !== order.id || session.amount_total !== order.amount ||
        session.currency !== order.currency || session.livemode !== live) {
      return fail(400, "Bestellung und Zahlung stimmen nicht überein.");
    }
    const payment = session.payment_intent;
    const charge = payment?.latest_charge;
    // Adaptive pricing keeps the payment in the order currency; the buyer's own
    // currency only appears in presentment_details.
    if (session.payment_status === "paid" && payment?.status === "succeeded" &&
        (payment.amount_received !== order.amount || payment.currency !== order.currency)) {
      return fail(400, "Bestellung und Zahlung stimmen nicht überein.");
    }
    const disputes = charge?.disputed || event.type.startsWith("charge.dispute.")
      ? await call(`/disputes?payment_intent=${encodeURIComponent(payment.id)}&limit=1`)
      : null;
    const snapshot = paymentSnapshot(session, payment, charge, disputes?.data?.[0]);
    // Preserve completed outcomes when Stripe still shows an open checkout.
    let state = snapshot.state;
    if (order.state === "revoked" || order.state === "refunded" ||
        (state === "pending" && order.state !== "pending") ||
        (order.state === "disputed" && state === "paid" && !disputes?.data?.length)) state = order.state;
    const confirmation = [];
    if (state === "paid" && live && !confirmationReady(env)) {
      return fail(503, "Kaufbestätigung ist vorübergehend nicht eingerichtet.");
    }
    if (state === "paid" && snapshot.state === "paid" && confirmationReady(env)) {
      const email = confirmationEmail(env,session);
      if (!email && live) return fail(503, "Bestätigung ohne Kauf-E-Mail nicht möglich.");
      if (email) {
        const device = await db.prepare(`SELECT COALESCE(original.device_code,d.code) AS code
          FROM checkout_devices d LEFT JOIN checkout_purchase_devices original ON original.order_id=?
          WHERE d.subject=?`).bind(order.id,order.subject).first();
        if (!device) return fail(503, "Das Gerät der Bestellung wird noch ermittelt.");
        const message = confirmationMessage(env,order,device.code,snapshot);
        confirmation.push(db.prepare(`INSERT OR IGNORE INTO checkout_confirmations(order_id,email,message,created_at)
          SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM checkout_events WHERE key=? AND state='paid')`)
          .bind(order.id,email,message,now,event.id));
      }
    }
    const [update] = await db.batch([
      db.prepare(`UPDATE checkout_orders SET state=?, updated_at=?, revision=revision+1, session_id=?,
        payment_id=COALESCE(?,payment_id), paid_amount=COALESCE(?,paid_amount),
        paid_currency=COALESCE(?,paid_currency), fee=COALESCE(?,fee), net=COALESCE(?,net),
        settlement_currency=COALESCE(?,settlement_currency), refunded_amount=COALESCE(?,refunded_amount)
        WHERE id=? AND revision=? AND NOT EXISTS (SELECT 1 FROM checkout_events WHERE key=?)`)
        .bind(state, now, session.id, payment?.id ?? null, snapshot.paidAmount ?? null,
          snapshot.paidCurrency ?? null, snapshot.fee ?? null, snapshot.net ?? null,
          snapshot.settlementCurrency ?? null, snapshot.refundedAmount ?? null, order.id, order.revision, event.id),
      db.prepare(`INSERT OR IGNORE INTO checkout_events(key,order_id,at,kind,state)
        SELECT ?,?,?,?,? WHERE changes()=1`).bind(event.id, order.id, now, event.type, state),
      ...confirmation,
    ]);
    if (changed(update) || await db.prepare("SELECT 1 FROM checkout_events WHERE key=?").bind(event.id).first()) {
      return accept(order.id);
    }
  }
  return fail(503, "Zahlungsstatus wird bereits aktualisiert.");
}

export function createCheckoutHandler({ stripe = stripeRequest, clock = () => Math.floor(Date.now() / 1000),
  admin = adminIdentity, sendWithdrawal = sendWithdrawalReceipt, sendRecovery = sendRecoveryLink,
  sendConfirmation = sendPurchaseMessage } = {}) {
  return async (request, env) => {
    const { pathname, origin } = new URL(request.url);
    const demo = env.CHECKOUT_MODE === "demo";
    const live = env.CHECKOUT_MODE === "live";
    const liveWebhookReady = (live || demo) &&
      /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || "") && env.STRIPE_WEBHOOK_SECRET;
    const liveReady = Boolean(live && env.CHECKOUT_LIVE_APPROVED === "true" && liveWebhookReady &&
      env.PAYMENTS_DB && env.STRIPE_DEVICE_PRICE_ID && env.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID &&
      recoveryReady(env) && withdrawalReady(env) && confirmationReady(env));
    if (pathname === "/api/config" && request.method === "GET") return Response.json({
      demo, live, checkoutReady: liveReady, withdrawalReady: Boolean(env.PAYMENTS_DB && withdrawalReady(env)), recoveryReady: recoveryReady(env),
    }, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff" } });
    if (pathname === "/vertragsinformationen.txt" && request.method === "GET") {
      const contract = env.PURCHASE_CONTRACT_TEXT?.trim();
      if (!contract) return fail(404, "Vertragsinformationen sind noch nicht verfügbar.");
      return new Response(contract, { headers: { "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } });
    }
    if (["/admin", "/admin.html", "/admin.markup"].includes(pathname)) {
      if (demo || !await admin(request, env)) return fail(403, "Nur für die Verwaltung.");
      const asset = await env.ASSETS.fetch(new Request(new URL("/admin.markup", origin), request));
      const headers = new Headers(asset.headers);
      headers.set("Content-Type", "text/html; charset=utf-8");
      headers.set("Cache-Control", "no-store");
      return new Response(asset.body, { status: asset.status, headers });
    }
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const db = env.PAYMENTS_DB;
    const now = clock();
    try {
      if (request.method !== "POST") return fail(405, "Methode nicht verfügbar.");
      const isTest = env.CHECKOUT_MODE === "test" && /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || "");
      if (pathname === "/api/stripe/webhook") {
        if (!db || !(isTest || liveWebhookReady)) return fail(503, "Stripe-Webhook ist noch nicht eingerichtet.");
        return await handleWebhook(request, db, env, stripe, now, Boolean(liveWebhookReady), sendConfirmation);
      }
      const browser = !["/api/enroll", "/api/device/sync", "/api/device/recover", "/api/pair/create", "/api/license"].includes(pathname);
      if (browser && request.headers.get("origin") !== origin) return fail(403, "Ungültiger Ursprung.");
      const input = JSON.parse(new TextDecoder().decode(await bodyBytes(request, 4096)));
      if (!input || typeof input !== "object" || Array.isArray(input)) return fail(400, "Ungültige Anfrage.");
      if (demo) {
        if (pathname === "/api/device" && String(input.identifier).toUpperCase() === DEMO_CODE) {
          return json({ selection: "demo", platform: "Fire TV", maskedCode: "D7-…-0000-0001",
            registeredAt: now - 2 * DAY,
            trial: { started: now - 2 * DAY, ends: now + 5 * DAY, elapsed: 2 * DAY, remaining: 5 * DAY } });
        }
        if (pathname === "/api/checkout" && input.selection === "demo" && input.confirmed === true) return json({ simulated: true });
        return fail(404, "Für diese Vorschau steht das Beispielgerät bereit.");
      }
      const liveWithdrawal = live && pathname === "/api/withdrawal";
      if (!db || !(isTest || liveReady || liveWithdrawal)) {
        return fail(503, "DadoPay ist noch nicht für Zahlungen eingerichtet.");
      }
      if (browser) {
        const bucket = await digest(`${Math.floor(now / 60)}:${request.headers.get("CF-Connecting-IP") || "local"}`);
        const [, count] = await db.batch([
          db.prepare("DELETE FROM checkout_limits WHERE expires_at<=?").bind(now),
          db.prepare(`INSERT INTO checkout_limits VALUES(?,1,?) ON CONFLICT(bucket)
             DO UPDATE SET count=count+1 RETURNING count`).bind(bucket, now + 120),
        ]);
        if (count.results[0].count > 30) return fail(429, "Bitte versuche es in einer Minute erneut.");
      }
      if (pathname === "/api/withdrawal") {
        const { status, ...result } = await requestWithdrawal(db, env, input, now, sendWithdrawal);
        return json(result, status);
      }
      if (pathname === "/api/recovery/request") {
        return requestRecovery(db, env, input, now, origin, stripe, sendRecovery, identifier =>
          live ? lookupRegistered(db,identifier,now) : lookup(db,identifier));
      }
      if (pathname === "/api/recovery/confirm") {
        return finishRecovery(db, env, input, now);
      }
      if (["/api/enroll", "/api/device/sync", "/api/device/recover"].includes(pathname)) {
        if (live) return fail(404, "Geräte werden in der App registriert.");
        if (!env.ENROLLMENT_SECRET || bearer(request) !== env.ENROLLMENT_SECRET) return fail(403, "Registrierung nicht erlaubt.");
        if (!SUBJECT.test(input.subject || "") || !platforms.has(input.platform)) return fail(400, "Ungültiges Gerät.");
        const started = input.trialStartedAt ?? null;
        if (started !== null && (!Number.isSafeInteger(started) || started <= 0 || started > now)) {
          return fail(400, "Ungültiger Testbeginn.");
        }
        const deviceType = input.platform === "android-tv" && deviceTypes.has(input.deviceType) ? input.deviceType : null;
        const credential = crypto.randomUUID();
        if (pathname === "/api/device/recover") {
          const result = await db.prepare("UPDATE checkout_devices SET credential_hash=? WHERE subject=? AND platform=?")
            .bind(await digest(credential), input.subject, input.platform).run();
          return changed(result) ? json({ credential }) : fail(404, "Gerät nicht gefunden.");
        }
        const alias = await macAlias(input.mac);
        const details = db.prepare(`INSERT INTO checkout_device_details(subject,registered_at,trial_started_at,device_type)
          SELECT subject,?,?,? FROM checkout_devices WHERE subject=? AND platform=?
          ON CONFLICT(subject) DO UPDATE SET
            trial_started_at=COALESCE(checkout_device_details.trial_started_at,excluded.trial_started_at),
            device_type=COALESCE(excluded.device_type,checkout_device_details.device_type)`)
          .bind(now, started, deviceType, input.subject, input.platform);
        const aliasUpdate = alias ? [db.prepare(`INSERT OR IGNORE INTO checkout_aliases
          SELECT ?,subject FROM checkout_devices WHERE subject=? AND platform=?`)
          .bind(alias, input.subject, input.platform)] : [];
        if (pathname === "/api/device/sync") {
          const [result] = await db.batch([details, ...aliasUpdate]);
          return changed(result) ? json({ updated: true }) : fail(404, "Gerät nicht gefunden.");
        }
        const [result] = await db.batch([
          db.prepare("INSERT OR IGNORE INTO checkout_devices VALUES(?,?,?,?)")
            .bind(input.subject, deviceCode(input.subject), input.platform, await digest(credential)),
          details, ...aliasUpdate,
        ]);
        if (!changed(result)) return fail(409, "Gerät bereits registriert.");
        return json({ credential }, 201);
      }
      if (pathname === "/api/pair/create" || pathname === "/api/license") {
        if (live) return fail(404, "Lizenzen werden in der App abgerufen.");
        const device = await authenticateDevice(db, request, input.subject);
        if (!device) return fail(403, "Gerät nicht autorisiert.");
        if (pathname === "/api/pair/create") return json({ pairing: await createPair(db, device.subject, now, "qr") });
        const order = await db.prepare(`SELECT id FROM checkout_orders WHERE subject=? AND state='paid' AND manual_hold=0
          ORDER BY created_at DESC LIMIT 1`).bind(device.subject).first();
        if (!order) return fail(403, "Keine aktive Kauflizenz.");
        if (!env.PAYMENT_SIGNING_JWK || !env.PAYMENT_KEY_ID) return fail(503, "Lizenzsignierung nicht eingerichtet.");
        const expiresAt = now + 7 * DAY;
        const lease = await signLicense({ v: 2, product: "dado-player", kind: "purchase",
          subject: device.subject, platform: device.platform, license_id: order.id,
          issued_at: now, expires_at: expiresAt }, JSON.parse(env.PAYMENT_SIGNING_JWK), env.PAYMENT_KEY_ID);
        const result = await db.prepare(`UPDATE checkout_orders SET last_lease_at=?
          WHERE id=? AND subject=? AND state='paid' AND manual_hold=0
          AND EXISTS (SELECT 1 FROM checkout_devices WHERE subject=? AND credential_hash=?)`)
          .bind(now, order.id, device.subject, device.subject, device.credential_hash).run();
        if (!changed(result)) return fail(403, "Keine aktive Kauflizenz.");
        return json({ lease, expiresAt });
      }
      if (pathname === "/api/device" || pathname === "/api/pair/resolve") {
        const matches = pathname === "/api/device" ? await (live ? lookupRegistered(db, input.identifier, now) : lookup(db, input.identifier))
          : [await resolvePair(db, input.pairing, now, "qr")].filter(Boolean);
        if (matches.length !== 1) return fail(404, "Gerät nicht eindeutig zugeordnet. Gib die vollständige D7-Geräte-ID ein.");
        const [device] = matches;
        if (live && device.platform === "windows") {
          return json({ ...await deviceSummary(db, device, now), existing: "free-platform" });
        }
        const existing = await db.prepare(`SELECT state,manual_hold FROM checkout_orders
          WHERE subject=? AND (state IN ('paid','disputed') OR (state='pending' AND manual_hold=1))`)
          .bind(device.subject).first();
        const summary = await deviceSummary(db, device, now);
        if (device.revoked_at != null) return json({ ...summary, existing: "held" });
        if (device.approved_at != null) return json({ ...summary, existing: "paid" });
        if (existing) return json({ ...summary, existing: existing.manual_hold ? "held" : existing.state });
        if (live && await storePurchase(db,device.subject)) return json({ ...summary, existing: "paid" });
        if (live && await relatedPurchase(db,device.subject)) return json({ ...summary, existing: "recovery" });
        if (live && device.purchase_registered_at == null) {
          return json({ ...summary, existing: "update-app" });
        }
        return json({ ...summary, selection: await createPair(db, device.subject, now, "checkout") });
      }
      if (pathname === "/api/checkout") {
        if (input.confirmed !== true) return fail(400, "Bitte bestätige zuerst dein Gerät.");
        const device = await resolvePair(db, input.selection, now, "checkout");
        if (!device) return fail(404, "Die Geräteauswahl ist abgelaufen. Bitte wähle das Gerät erneut.");
        if (live) {
          if (device.platform === "windows") return fail(409, "Dado Player für Windows ist kostenlos.");
          const current = await db.prepare(`SELECT approved_at FROM devices WHERE subject=?
            AND NOT EXISTS (SELECT 1 FROM device_links WHERE subject=?)
            AND NOT EXISTS (SELECT 1 FROM device_revocations WHERE subject=devices.subject)`).bind(device.subject,device.subject).first();
          if (!current || current.approved_at != null) return fail(409, "Gerät erneut prüfen. Die Zuordnung wurde geändert oder es ist bereits freigeschaltet.");
          if (await storePurchase(db,device.subject)) return fail(409, "Dieses Gerät ist bereits über einen App-Store freigeschaltet.");
          if (await relatedPurchase(db,device.subject)) return fail(409, "Für diese Geräteadresse besteht bereits eine Freischaltung oder Bestellung.");
        }
        const openOrder = async () => {
          const registered = `EXISTS (SELECT 1 FROM devices WHERE subject=? AND approved_at IS NULL
              AND (checkout_registered_at IS NOT NULL OR EXISTS (SELECT 1 FROM device_links l JOIN devices sibling ON sibling.subject=l.subject
                WHERE l.primary_subject=devices.subject AND sibling.checkout_registered_at IS NOT NULL))
              AND NOT EXISTS (SELECT 1 FROM device_revocations WHERE subject=devices.subject)
              AND NOT ${activeStorePurchase("devices.subject")})
            AND NOT EXISTS (SELECT 1 FROM device_links WHERE subject=?)`;
          const guard = live ? `WHERE ${registered} AND NOT EXISTS (${relatedPurchaseSQL})` : "";
          await db.prepare(`INSERT OR IGNORE INTO checkout_orders(id,subject,amount,currency,created_at,updated_at)
            SELECT ?,?,?,'eur',?,? ${guard}`)
            .bind(crypto.randomUUID(), device.subject, PRICE, now, now,
              ...(live ? Array(4).fill(device.subject) : [])).run();
          return db.prepare("SELECT * FROM checkout_orders WHERE subject=? AND state IN ('pending','paid','disputed')")
            .bind(device.subject).first();
        };
        const existingSession = order =>
          stripe(env.STRIPE_SECRET_KEY, `/checkout/sessions/${encodeURIComponent(order.session_id)}`);
        let order = await openOrder();
        if (order?.state !== "pending" || order.manual_hold) return fail(409, "Für dieses Gerät liegt bereits eine Zahlung vor.");
        let previous = order.session_id ? await existingSession(order) : null;
        if (previous?.id === order.session_id && previous.livemode === live &&
            previous.metadata?.dado_order === order.id && previous.status === "expired" && previous.payment_status === "unpaid") {
          await db.prepare(`UPDATE checkout_orders SET state='expired', updated_at=?, revision=revision+1
            WHERE id=? AND revision=? AND session_id=? AND state='pending' AND manual_hold=0`)
            .bind(now, order.id, order.revision, order.session_id).run();
          order = await openOrder();
          previous = order?.session_id ? await existingSession(order) : null;
        }
        if (order?.state !== "pending" || order.manual_hold) return fail(409, "Für dieses Gerät liegt bereits eine Zahlung vor.");
        await db.prepare("INSERT OR IGNORE INTO checkout_purchase_devices(order_id,device_code) VALUES(?,?)")
          .bind(order.id,device.code).run();
        const params = {
          mode: "payment",
          "line_items[0][quantity]": "1",
          "adaptive_pricing[enabled]": "true",
          "managed_payments[enabled]": "false",
          "metadata[dado_order]": order.id,
          "metadata[dado_device]": device.code,
          client_reference_id: device.code,
          "payment_intent_data[metadata][dado_order]": order.id,
          "payment_intent_data[metadata][dado_device]": device.code,
          "payment_intent_data[description]": `Dado Player – Gerätefreischaltung · ${device.code}`,
          success_url: `${origin}/?order=${order.id}`,
          cancel_url: origin + "/",
          "custom_text[submit][message]": `Einmalige digitale Freischaltung für ein kompatibles Gerät. Kein Abo. Die Freischaltung erfolgt nach bestätigter Zahlung. [Kauf- und Widerrufsinformationen](${origin}/kaufinfo.html)`,
        };
        if (env.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID) {
          params.payment_method_configuration = env.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID;
        } else {
          // Keep the existing sandbox test matrix while provisioning its Dashboard configuration.
          ["card", "link", "amazon_pay"].forEach((method,index) => { params[`payment_method_types[${index}]`] = method; });
        }
        // Stripe's sandbox selects the test customer's presentment currency when
        // the session is created. Only the configured QA device gets this email.
        if (isTest && device.code === env.STRIPE_TEST_US_DEVICE) {
          params.customer_email = "dadopay-test+location_US@example.com";
        }
        if (!order.session_id && env.STRIPE_DEVICE_PRICE_ID) {
          const price = await stripe(env.STRIPE_SECRET_KEY, `/prices/${encodeURIComponent(env.STRIPE_DEVICE_PRICE_ID)}`);
          if (!price.active || price.livemode !== live || price.type !== "one_time" ||
              price.currency !== order.currency || price.unit_amount !== order.amount) {
            return fail(503, "Der Gerätepreis ist nicht korrekt eingerichtet.");
          }
          params["line_items[0][price]"] = price.id;
        } else if (!order.session_id) {
          params["line_items[0][price_data][currency]"] = order.currency;
          params["line_items[0][price_data][unit_amount]"] = String(order.amount);
          params["line_items[0][price_data][product_data][name]"] = "Dado Player – Gerätefreischaltung";
        }
        const session = previous ?? await stripe(env.STRIPE_SECRET_KEY, "/checkout/sessions", params, order.id);
        if (session.status !== "open" || !session.url || session.livemode !== live ||
            session.metadata?.dado_order !== order.id) return fail(409, "Dieser Checkout wird bereits verarbeitet oder ist abgelaufen.");
        await db.prepare("UPDATE checkout_orders SET session_id=? WHERE id=? AND session_id IS NULL")
          .bind(session.id, order.id).run();
        return json({ url: session.url });
      }
      if (pathname === "/api/status") {
        const order = TOKEN.test(input.order || "")
          ? await db.prepare(`SELECT state,manual_hold,
            EXISTS (SELECT 1 FROM checkout_confirmations WHERE order_id=checkout_orders.id AND sent_at IS NOT NULL) AS confirmed
            FROM checkout_orders WHERE id=?`).bind(input.order).first() : null;
        if (!order) return fail(404, "Bestellung nicht gefunden.");
        return json({ state: order.manual_hold ? "revoked" : live && order.state === "paid" && !order.confirmed ? "pending" : order.state });
      }
      if (["/api/admin/orders", "/api/admin/hold", "/api/admin/transfer", "/api/admin/withdrawals"].includes(pathname)) {
        const actor = await admin(request, env);
        if (!actor) return fail(403, "Nur für die Verwaltung.");
        if (pathname === "/api/admin/withdrawals") {
          const { results } = await db.prepare(`SELECT w.*, o.state FROM checkout_withdrawals w
            JOIN checkout_orders o ON o.id=w.order_id ORDER BY w.received_at DESC LIMIT 100`).all();
          return json({ withdrawals: results });
        }
        if (pathname === "/api/admin/transfer") {
          const from = String(input.from || "").trim().toUpperCase();
          const to = String(input.to || "").trim().toUpperCase();
          const reference = String(input.payment || "").trim();
          const reason = String(input.reason || "").trim();
          if (!TOKEN.test(input.order || "") || !CODE.test(from) || !CODE.test(to) || from === to ||
              !/^pi_[a-zA-Z0-9_]{1,128}$/.test(reference) || !reason || reason.length > 200) {
            return fail(400, "Bestellung, bisherige und neue D7-ID, Zahlungsreferenz und Grund angeben.");
          }
          const [update] = await db.batch([
            db.prepare(`UPDATE checkout_orders SET subject=(SELECT subject FROM checkout_devices WHERE code=?),
              updated_at=?, revision=revision+1, last_lease_at=NULL
              WHERE id=? AND payment_id=? AND state='paid' AND manual_hold=0 AND
                subject=(SELECT subject FROM checkout_devices WHERE code=?) AND
                EXISTS (SELECT 1 FROM checkout_devices WHERE code=?) AND
                NOT EXISTS (SELECT 1 FROM checkout_orders o JOIN checkout_devices d ON o.subject=d.subject
                  WHERE d.code=? AND o.state IN ('pending','paid','disputed'))`)
              .bind(to, now, input.order, reference, from, to, to),
            db.prepare(`INSERT INTO checkout_events(key,order_id,at,kind,state,actor)
               SELECT ?,?,?,'device_transfer',?,? WHERE changes()=1`)
              .bind(crypto.randomUUID(), input.order, now, `${from} → ${to} · ${reason}`, actor),
          ]);
          return changed(update) ? json({ updated: true }) : fail(409, "Bestellung, Zahlung oder Gerätebindung passen nicht. Das Zielgerät muss registriert sein und darf keine offene oder aktive Bestellung haben.");
        }
        if (pathname === "/api/admin/hold") {
          const reason = String(input.reason || "").trim();
          if (!TOKEN.test(input.order || "") || typeof input.hold !== "boolean" || !reason || reason.length > 200) {
            return fail(400, "Bestellung und Grund angeben.");
          }
          const [update] = await db.batch([
            db.prepare("UPDATE checkout_orders SET manual_hold=?,updated_at=?,revision=revision+1 WHERE id=?")
              .bind(Number(input.hold), now, input.order),
            db.prepare(`INSERT INTO checkout_events(key,order_id,at,kind,state,actor)
               SELECT ?,?,?,?,?,? WHERE changes()=1`)
              .bind(crypto.randomUUID(), input.order, now, input.hold ? "manual_hold" : "manual_release", reason, actor),
          ]);
          return changed(update) ? json({ updated: true }) : fail(404, "Bestellung nicht gefunden.");
        }
        const query = String(input.query || "").trim();
        const sql = `SELECT o.*, d.code, d.platform, original.device_code AS purchase_device_code,
          mail.created_at AS confirmation_queued_at,mail.sent_at AS confirmation_sent_at,
          (SELECT MIN(e.at) FROM checkout_events e WHERE e.order_id=o.id AND e.state='paid' AND e.actor IS NULL) AS confirmed_at
          FROM checkout_orders o JOIN checkout_devices d ON d.subject=o.subject
          LEFT JOIN checkout_purchase_devices original ON original.order_id=o.id
          LEFT JOIN checkout_confirmations mail ON mail.order_id=o.id`;
        const orders = query ? await db.prepare(sql + ` WHERE o.id=? OR o.payment_id=? OR o.session_id=?
          OR d.code=? OR original.device_code=? OR o.subject IN (SELECT subject FROM checkout_aliases WHERE mac_hash=?)
          ORDER BY o.created_at DESC LIMIT 100`)
          .bind(query, query, query, query.toUpperCase(), query.toUpperCase(), await macAlias(query)).all()
          : await db.prepare(sql + " ORDER BY o.created_at DESC LIMIT 100").all();
        return json({ orders: orders.results.map(({ subject, ...order }) => order) });
      }
      return fail(404, "Nicht gefunden.");
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof TypeError && error.message === "Leere Anfrage") return fail(400, "Ungültige Anfrage.");
      if (error instanceof RangeError && error.message === "Anfrage zu groß") return fail(413, "Anfrage zu groß.");
      return fail(503, "Der Dienst ist vorübergehend nicht erreichbar.");
    }
  };
}

export default { fetch: createCheckoutHandler() };
