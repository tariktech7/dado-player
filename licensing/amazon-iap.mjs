import {PRODUCT, PURCHASE_SECONDS, fingerprint, deviceCode, signLicense} from "./shared/protocol.mjs";

const sku = "com.tarik.dadoplayer.tv.unlock";
const platform = "android-tv";

async function amazonReceipt(env, mode, userId, receiptId) {
  const path = [env.AMAZON_IAP_SHARED_SECRET, userId, receiptId].map(encodeURIComponent);
  const sandbox = mode === "sandbox" ? "/sandbox" : "";
  const url = `https://appstore-sdk.amazon.com${sandbox}/version/1.0/verifyReceiptId/developer/${path[0]}/user/${path[1]}/receiptId/${path[2]}`;
  const response = await fetch(url, {redirect:"manual", signal:AbortSignal.timeout(6000)});
  if ([400, 497].includes(response.status)) return "invalid";
  if (response.status === 410) return "canceled";
  if (!response.ok) throw Error("Amazon verification unavailable");
  const receipt = await response.json().catch(() => { throw Error("Invalid Amazon verification response"); });
  if (receipt?.receiptId !== receiptId || receipt.productId !== sku ||
      receipt.productType !== "ENTITLED" || !Number.isSafeInteger(receipt.purchaseDate) ||
      receipt.purchaseDate <= 0 || !Object.hasOwn(receipt, "cancelDate")) return "invalid";
  if (receipt.cancelDate === null) return "valid";
  if (!Number.isSafeInteger(receipt.cancelDate) || receipt.cancelDate <= 0) throw Error("Invalid Amazon cancellation date");
  return "canceled";
}

export async function amazonStoreLease(input, env, now) {
  const {subject, userId, receiptId, ip} = input;
  const validId = (value, max) => typeof value === "string" &&
    value.length > 0 && value.length <= max && value !== "." && value !== ".." &&
    /^[A-Za-z0-9+/_=:.~-]+$/.test(value);
  if (typeof subject !== "string" || !/^[a-f0-9]{64}$/.test(subject) ||
      !validId(userId, 512) || !validId(receiptId, 2048)) return {status:400};
  const mode = env.AMAZON_IAP_RVS_ENV || "production";
  if (env.AMAZON_STORE_PURCHASES !== "enabled" || !env.AMAZON_IAP_SHARED_SECRET ||
      !env.SIGNING_JWK || !env.KEY_ID || !["production", "sandbox"].includes(mode)) return {status:503};

  const db = env.DB;
  const bucket = await fingerprint("amazon-iap-limit", `${Math.floor(now / 60)}:${ip}`);
  const limit = await db.prepare(`INSERT INTO rate_limits(bucket,count,expires_at) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`).bind(bucket,now+120).first();
  if (limit.count > 20) return {status:429};
  await db.prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(now).run();

  const device = () => db.prepare(`SELECT d.platform, EXISTS (
    SELECT 1 FROM device_revocations WHERE subject IN (d.subject,l.primary_subject)
  ) AS revoked FROM devices d LEFT JOIN device_links l ON l.subject=d.subject WHERE d.subject=?`)
    .bind(subject).first();
  const existing = await device();
  if (existing && existing.platform !== platform) return {status:400};
  if (existing?.revoked) return {status:403, code:"DEVICE_REVOKED"};

  const id = await fingerprint("amazon-receipt", JSON.stringify([userId, receiptId]));
  const knownCancellation = await db.prepare("SELECT 1 FROM amazon_cancellations WHERE license_id=?").bind(id).first();
  if (knownCancellation) return {status:410};
  const result = await amazonReceipt(env, mode, userId, receiptId);
  if (result === "invalid") return {status:403};
  if (result === "canceled") {
    await db.prepare("INSERT INTO amazon_cancellations(license_id) VALUES(?) ON CONFLICT DO NOTHING").bind(id).run();
    return {status:410};
  }
  await db.batch([
    db.prepare(`INSERT INTO devices(subject,code,platform,started_at,license_id,registered_at)
      VALUES(?,?,?,0,?,?) ON CONFLICT(subject) DO NOTHING`)
      .bind(subject,deviceCode(subject),platform,crypto.randomUUID(),now),
    db.prepare(`INSERT INTO amazon_device_purchases(subject,license_id)
      SELECT subject,? FROM devices WHERE subject=? AND platform=?
      AND NOT EXISTS (SELECT 1 FROM amazon_cancellations WHERE license_id=?)
      AND NOT EXISTS (SELECT 1 FROM device_revocations WHERE subject IN
        (devices.subject,(SELECT primary_subject FROM device_links WHERE subject=devices.subject)))
      ON CONFLICT DO NOTHING`).bind(id,subject,platform,id),
  ]);
  const saved = await device();
  if (saved?.revoked) return {status:403, code:"DEVICE_REVOKED"};
  if (saved?.platform !== platform) return {status:400};
  if (await db.prepare("SELECT 1 FROM amazon_cancellations WHERE license_id=?").bind(id).first()) return {status:410};
  const lease = await signLicense({
    v:2, product:PRODUCT, platform, subject, kind:"purchase", store:"amazon",
    store_account:await fingerprint("amazon-account", userId),
    issued_at:now, expires_at:now+PURCHASE_SECONDS, license_id:id,
  }, JSON.parse(env.SIGNING_JWK), env.KEY_ID);
  return {status:200, lease};
}
