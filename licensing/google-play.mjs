import { importPKCS8, SignJWT } from "jose";
import { deviceCode, fingerprint, signLicense } from "./shared/protocol.mjs";

const packageName = "com.tarik.dadoplayer";
const product = "com.tarik.dadoplayer.unlock";
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/androidpublisher";
const publisher = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/purchases`;
let cachedAccess;

async function accessToken(env, now) {
  const account = env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL;
  if (cachedAccess?.account === account && now + 60 < cachedAccess.expires) return cachedAccess.token;
  const key = await importPKCS8(env.GOOGLE_PLAY_SERVICE_ACCOUNT_KEY.replace(/\\n/g, "\n"), "RS256");
  const assertion = await new SignJWT({ scope }).setProtectedHeader({ alg: "RS256" })
    .setIssuer(account).setAudience(tokenEndpoint).setIssuedAt(now).setExpirationTime(now + 600).sign(key);
  const response = await fetch(tokenEndpoint, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error("Google authentication unavailable");
  const { access_token: token, expires_in: duration } = await response.json();
  if (typeof token !== "string" || !Number.isFinite(duration)) throw new Error("Invalid Google authorization");
  cachedAccess = { account, token, expires: now + duration };
  return token;
}

async function googlePurchase(token, env, now) {
  const headers = { Authorization: `Bearer ${await accessToken(env, now)}` };
  const path = encodeURIComponent(token);
  const response = await fetch(`${publisher}/productsv2/tokens/${path}`, { headers, signal: AbortSignal.timeout(6000) });
  if ([400, 404, 410].includes(response.status)) return null;
  if (!response.ok) throw new Error("Google purchase lookup unavailable");
  const purchase = await response.json();
  const item = purchase.productLineItem?.find(item => item.productId === product);
  if (!item || purchase.purchaseStateContext?.purchaseState !== "PURCHASED" ||
      item.productOfferDetails?.consumptionState === "CONSUMPTION_STATE_CONSUMED" ||
      item.productOfferDetails?.refundableQuantity === 0) return null;
  if (purchase.acknowledgementState !== "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED") {
    const ack = await fetch(`${publisher}/products/${product}/tokens/${path}:acknowledge`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}",
      signal: AbortSignal.timeout(6000),
    });
    if (!ack.ok && ack.status !== 409) throw new Error("Google purchase acknowledgement unavailable");
  }
  return purchase;
}

export function playStoreReady(env) {
  return Boolean(env.PLAY_STORE_PURCHASES === "enabled" && env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL &&
    env.GOOGLE_PLAY_SERVICE_ACCOUNT_KEY && env.SIGNING_JWK && env.KEY_ID);
}

export async function playStoreLease(input, env, now, verify = googlePurchase) {
  const { subject, token } = input || {};
  if (!/^[a-f0-9]{64}$/.test(subject || "") || typeof token !== "string" ||
      !/^[A-Za-z0-9_:.\-]{12,2048}$/.test(token)) return { status: 400 };
  if (!playStoreReady(env)) return { status: 503 };

  // Bound Google API traffic per network before verifying untrusted tokens.
  const ip = input.ip;
  const bucket = await fingerprint("play-store-limit", `${Math.floor(now / 60)}:${ip}`);
  await env.DB.prepare("DELETE FROM rate_limits WHERE expires_at<=?").bind(now).run();
  const limit = await env.DB.prepare(`INSERT INTO rate_limits VALUES(?,1,?) ON CONFLICT(bucket)
    DO UPDATE SET count=count+1 RETURNING count`).bind(bucket, now + 120).first();
  if (Number(limit.count) > 20) return { status: 429 };

  const purchase = await verify(token, env, now);
  const tokenId = await fingerprint("google-play-token", token);
  if (!purchase) {
    await env.DB.prepare("DELETE FROM google_device_purchases WHERE token_id=?").bind(tokenId).run();
    return { status: 403 };
  }
  const revoked = await env.DB.prepare(`SELECT 1 FROM device_revocations WHERE subject=?
    OR subject=(SELECT primary_subject FROM device_links WHERE subject=?)`).bind(subject,subject).first();
  if (revoked) return { status: 403 };
  const id = await fingerprint("google-play-order", purchase.orderId || token);
  const lease = await signLicense({
    v: 2, product: "dado-player", platform: "android", subject, kind: "purchase",
    issued_at: now, expires_at: now + 7 * 86400, license_id: id,
  }, JSON.parse(env.SIGNING_JWK), env.KEY_ID);
  // Only for the admin pages: a failure here must never cost a customer the unlock.
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO devices(subject,code,platform,started_at,license_id,registered_at)
        VALUES(?,?,'android',0,?,?) ON CONFLICT(subject) DO NOTHING`)
        .bind(subject, deviceCode(subject), crypto.randomUUID(), now),
      env.DB.prepare(`INSERT INTO google_device_purchases(subject,token_id,license_id,is_test,verified_at)
        VALUES(?,?,?,?,?) ON CONFLICT(subject) DO UPDATE SET token_id=excluded.token_id,
        license_id=excluded.license_id,is_test=excluded.is_test,verified_at=excluded.verified_at`)
        .bind(subject, tokenId, id, purchase.testPurchaseContext ? 1 : 0, now),
    ]);
  } catch {
    console.error("Google purchase could not be recorded");
  }
  return { status: 200, lease };
}
