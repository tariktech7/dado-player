import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";
import { createCheckoutHandler } from "./worker.mjs";
import { createHandler as createLicenseHandler } from "../worker.mjs";
import { deviceCode, fingerprint, verifyLicense } from "../shared/protocol.mjs";

const now = 1800000000;
const origin = "https://dado.example";
const secret = "fixture_webhook";
const DEMO_CODE = "D7-0000-0000-0000-0000-0000-0001";
const iso = new URL("./schema.sql", import.meta.url);
function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(iso, "utf8"));
  for (const migration of ["0001_licenses.sql","0002_device_links.sql","0003_device_link_exclusions.sql","0004_device_revocations.sql","0005_device_registration.sql","0006_checkout_registration.sql","0007_amazon_purchases.sql","0008_google_purchases.sql"]) {
    sqlite.exec(readFileSync(new URL(`../migrations/${migration}`,import.meta.url),"utf8"));
  }
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    sql, args,
    first: async () => sqlite.prepare(sql).get(...args),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => sqlite.prepare(sql).run(...args),
  });
  return {
    prepare,
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(({ sql, args }) => /RETURNING count/.test(sql)
          ? { results: sqlite.prepare(sql).all(...args) }
          : { meta: sqlite.prepare(sql).run(...args) });
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
async function setup(handlerOptions = {}) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateKey = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const env = {
    CHECKOUT_MODE: "test", PAYMENTS_DB: database(), STRIPE_SECRET_KEY: "sk_test_fixture",
    STRIPE_WEBHOOK_SECRET: secret, ENROLLMENT_SECRET: "fixture-enrollment",
    PAYMENT_SIGNING_JWK: JSON.stringify(privateKey), PAYMENT_KEY_ID: "fixture",
  };
  let orderId;
  let session;
  let payment;
  let dispute;
  let timestamp = now;
  let created = 0;
  const handler = createCheckoutHandler({ ...handlerOptions, clock: () => timestamp, admin: async r => r.headers.get("x-test-owner"),
    stripe: async (_, path, params, key) => {
      if (params) {
        assert.equal(path, "/checkout/sessions");
        assert.equal(params["line_items[0][price_data][unit_amount]"], "1000");
        assert.equal(params["adaptive_pricing[enabled]"], "true");
        assert.equal(params["managed_payments[enabled]"], "false");
        assert.deepEqual(Object.keys(params).filter(name => /^payment_method_types\[/.test(name))
          .map(name => params[name]), ["card", "link", "amazon_pay"]);
        assert.equal(key, params["metadata[dado_order]"]);
        assert.equal(params.client_reference_id,params["payment_intent_data[metadata][dado_device]"]);
        assert.ok(params["payment_intent_data[description]"].includes(params.client_reference_id));
        orderId = key;
        created++;
        session = { id: "cs_test_checkout" + created, livemode: false, status: "open", payment_status: "unpaid",
          amount_total: 1000, currency: "eur", url: "https://checkout.stripe.com/test", metadata: { dado_order: orderId } };
        payment = { id: "pi_test", metadata: { dado_order: orderId }, status: "requires_payment_method" };
        return session;
      }
      if (path.startsWith("/checkout/sessions/")) return { ...session, livemode: env.CHECKOUT_MODE === "live", payment_intent: payment };
      if (path.startsWith("/payment_intents/")) return payment;
      if (path.startsWith("/disputes?")) return { data: dispute ? [dispute] : [] };
      throw new Error("unexpected Stripe request");
    },
  });
  const post = (path, data, headers = {}) => handler(new Request(origin + path, { method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", ...headers }, body: JSON.stringify(data) }), env);
  function webhook(type, id, valid = true, live = false) {
    const body = JSON.stringify({ type, id: "evt_" + id, livemode: live,
      data: { object: { id: "cs_test_checkout", metadata: { dado_order: orderId }, payment_intent: "pi_test" } } });
    const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
    return handler(new Request(origin + "/api/stripe/webhook", { method: "POST",
      headers: { "Stripe-Signature": `t=${timestamp},v1=${valid ? signature : "0".repeat(64)}` }, body }), env);
  }
  async function enroll(raw, mac, details = {}) {
    const subject = await fingerprint("android-tv", raw);
    const response = await post("/api/enroll", { subject, platform: "android-tv", mac, ...details },
      { Authorization: "Bearer fixture-enrollment" });
    assert.equal(response.status, 201);
    const { credential } = await response.json();
    return { subject, code: deviceCode(subject), auth: { Authorization: "Bearer " + credential } };
  }
  function pay({ currency = "usd", paid = 1174, refunded = false, partial = false, disputeStatus, settled = {} } = {}) {
    session.status = "complete";
    session.payment_status = "paid";
    session.customer_details = { email: "purchase@example.invalid" };
    dispute = disputeStatus ? { status: disputeStatus } : null;
    Object.assign(payment, { status: "succeeded", amount_received: 1000, currency: "eur" }, settled);
    payment.latest_charge = { amount: 1000, currency: "eur", refunded, amount_refunded: refunded ? 1000 : partial ? 100 : 0,
      disputed: Boolean(dispute), presentment_details: { presentment_amount: paid, presentment_currency: currency },
      balance_transaction: { fee: 40, net: 960, currency: "eur" } };
  }
  return { env, post, webhook, enroll, pay, expire: () => { session.status = "expired"; },
    order: () => orderId, created: () => created,
    advance: seconds => { timestamp += seconds; }, publicKey };
}

test("the verified buyer can restore to a replacement device once and a refund follows the same order", async () => {
  let link;
  const f = await setup({ sendRecovery: async (_, email, url) => {
    assert.equal(email,"purchase@example.invalid");
    link = new URL(url);
  } });
  Object.assign(f.env,{ RESEND_API_KEY:"fixture", RECOVERY_FROM:"test@example.invalid", RECOVERY_TEST_EMAIL:"purchase@example.invalid" });
  const original = await f.enroll("recovery-original");
  const replacement = await f.enroll("recovery-replacement");
  const { selection } = await (await f.post("/api/device",{identifier:original.code})).json();
  await f.post("/api/checkout",{selection,confirmed:true});
  const form = {order:f.order(),code:replacement.code,email:f.env.RECOVERY_TEST_EMAIL};
  assert.equal((await f.post("/api/recovery/request",form)).status,202);
  assert.equal(link,undefined);
  f.pay();
  assert.equal((await f.webhook("checkout.session.completed","recoveryPaid")).status,200);
  assert.equal((await f.post("/api/recovery/request",{...form,email:"other@example.invalid"})).status,202);
  assert.equal(link,undefined);
  assert.equal((await f.post("/api/recovery/request",form)).status,202);
  assert.equal(link.origin,origin);
  const token = new URLSearchParams(link.hash.slice(1)).get("restore");
  assert.equal((await f.post("/api/license",{subject:replacement.subject},replacement.auth)).status,403);
  assert.equal((await f.post("/api/recovery/confirm",{token})).status,200);
  const history=await (await f.post("/api/admin/orders",{query:original.code},{"x-test-owner":"owner"})).json();
  assert.equal(history.orders[0].purchase_device_code,original.code);
  assert.equal(history.orders[0].code,replacement.code);
  assert.equal((await f.post("/api/recovery/confirm",{token})).status,409);
  assert.equal((await f.post("/api/license",{subject:original.subject},original.auth)).status,403);
  const paid = await (await f.post("/api/license",{subject:replacement.subject},replacement.auth)).json();
  const claims = await verifyLicense(paid.lease,{fixture:f.publicKey},replacement.subject,"android-tv",now,true);
  assert.equal(claims.license_id,form.order);
  f.pay({refunded:true});
  assert.equal((await f.webhook("charge.refunded","recoveryRefund")).status,200);
  assert.equal((await f.post("/api/license",{subject:replacement.subject},replacement.auth)).status,403);
});

test("parallel payment notifications deliver one confirmation per order", async () => {
  let sends = 0;
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const f = await setup({sendConfirmation: async () => {
    if (++sends === 1) { started.resolve(); await release.promise; }
    return "sent";
  }});
  Object.assign(f.env,{RESEND_API_KEY:"fixture",PURCHASE_FROM:"test@example.invalid",
    PURCHASE_CONTRACT_TEXT:"Fixture",PURCHASE_TEST_EMAIL:"purchase@example.invalid"});
  const device = await f.enroll("parallel");
  const {selection} = await (await f.post("/api/device",{identifier:device.code})).json();
  await f.post("/api/checkout",{selection,confirmed:true});
  f.pay();
  const first = f.webhook("checkout.session.completed","first");
  await started.promise;
  const concurrent = await f.webhook("checkout.session.completed","second");
  release.resolve();
  assert.equal((await first).status,200);
  assert.equal(sends,1);
  assert.equal(concurrent.status,503);
  assert.equal((await f.webhook("checkout.session.completed","second")).status,200);
  assert.equal(sends,1);
});

test("the settled payment must match the order before granting access", async () => {
  const f = await setup();
  const device = await f.enroll("amount");
  const {selection} = await (await f.post("/api/device",{identifier:device.code})).json();
  await f.post("/api/checkout",{selection,confirmed:true});
  for (const settled of [{amount_received:500}, {currency:"gbp"}]) {
    f.pay({settled});
    assert.equal((await f.webhook("checkout.session.completed","amount")).status,400);
    assert.equal((await f.post("/api/license",{subject:device.subject},device.auth)).status,403);
  }
  f.pay();
  assert.equal((await f.webhook("checkout.session.completed","amount")).status,200);
});

test("the verified Stripe event queues one purchase confirmation and retries after a sender outage", async () => {
  let attempts = 0;
  const f = await setup({ sendConfirmation: async (_, record) => {
    assert.equal(record.created_at,now);
    assert.equal(record.email,"purchase@example.invalid");
    assert.match(record.message,/D7-[0-9A-F-]+/);
    assert.match(record.message,/11,74/);
    assert.match(record.message,/Approved fixture terms/);
    if (++attempts === 1) throw Error("temporary outage");
    return "mail-fixture";
  } });
  Object.assign(f.env,{RESEND_API_KEY:"fixture",PURCHASE_FROM:"test@example.invalid",
    PURCHASE_CONTRACT_TEXT:"Approved fixture terms",PURCHASE_TEST_EMAIL:"purchase@example.invalid"});
  const device=await f.enroll("confirmation-device");
  const {selection}=await (await f.post("/api/device",{identifier:device.code})).json();
  await f.post("/api/checkout",{selection,confirmed:true});
  f.pay();
  assert.equal((await f.webhook("checkout.session.completed","confirmation",false)).status,400);
  assert.equal(attempts,0);
  assert.equal((await f.webhook("checkout.session.completed","confirmation")).status,503);
  const order=await f.env.PAYMENTS_DB.prepare("SELECT * FROM checkout_confirmations WHERE order_id=?").bind(f.order()).first();
  assert.equal(order.sent_at,null);
  f.advance(60);
  assert.equal((await f.webhook("checkout.session.completed","confirmation")).status,200);
  assert.equal((await f.webhook("checkout.session.completed","confirmation")).status,200);
  assert.equal(attempts,2);
  const saved=await f.env.PAYMENTS_DB.prepare("SELECT * FROM checkout_confirmations WHERE order_id=?").bind(f.order()).first();
  assert.equal(saved.receipt_id,"mail-fixture");
  assert.equal(saved.sent_at,now+60);
});

test("the app can retrieve a signed purchase only after the payment and its email confirmation", async () => {
  let mailOnline = false;
  const f = await setup({sendConfirmation:async()=>{
    if(!mailOnline)throw Error("temporary outage");
    return "verified-delivery";
  }});
  Object.assign(f.env,{RESEND_API_KEY:"fixture",PURCHASE_FROM:"test@example.invalid",
    PURCHASE_CONTRACT_TEXT:"Approved fixture terms",PURCHASE_TEST_EMAIL:"purchase@example.invalid"});
  const device=await f.enroll("integrated-app-purchase");
  const env={DB:f.env.PAYMENTS_DB,SIGNING_JWK:f.env.PAYMENT_SIGNING_JWK,KEY_ID:f.env.PAYMENT_KEY_ID,CHECKOUT_PURCHASES:"enabled"};
  const api=createLicenseHandler({clock:()=>now});
  const app=(path)=>api(new Request(origin+path,{method:"POST",
    body:JSON.stringify({subject:device.subject,platform:"android-tv",purchase_version:2,revocation_version:1})}),env);
  assert.equal((await app("/v1/trial/start")).status,200);
  const {selection}=await (await f.post("/api/device",{identifier:device.code})).json();
  await f.post("/api/checkout",{selection,confirmed:true});
  assert.equal((await app("/v1/license/activation")).status,409);
  f.pay();
  assert.equal((await f.webhook("checkout.session.completed","integratedPurchase")).status,503);
  const verified=async()=>{
    const response=await app("/v1/license/activation");
    assert.equal(response.status,200);
    return verifyLicense((await response.json()).license,{fixture:f.publicKey},device.subject,"android-tv",now,true);
  };
  assert.equal((await verified()).expired,true);
  mailOnline=true;
  assert.equal((await f.webhook("checkout.session.completed","integratedPurchase")).status,200);
  assert.equal((await verified()).expired,false);
  f.pay({refunded:true});
  assert.equal((await f.webhook("charge.refunded","integratedRefund")).status,200);
  assert.equal((await verified()).expired,true);
});

function liveSetup() {
  const db=database();
  const env={CHECKOUT_MODE:"live",PAYMENTS_DB:db,STRIPE_SECRET_KEY:"rk_live_fixture",STRIPE_WEBHOOK_SECRET:"fixture",
    STRIPE_DEVICE_PRICE_ID:"price_fixture",STRIPE_PAYMENT_METHOD_CONFIGURATION_ID:"pmc_fixture",RESEND_API_KEY:"fixture",
    RECOVERY_FROM:"test@example.invalid",WITHDRAWAL_FROM:"test@example.invalid",
    PURCHASE_FROM:"test@example.invalid",PURCHASE_CONTRACT_TEXT:"Approved fixture terms."};
  const handler=createCheckoutHandler({clock:()=>now,stripe:async(_,path,params)=>{
    if(path==="/prices/price_fixture")return {id:"price_fixture",active:true,livemode:true,type:"one_time",currency:"eur",unit_amount:1000};
    assert.equal(params.payment_method_configuration,"pmc_fixture");
    return {id:"cs_fixture",status:"open",url:"https://checkout.stripe.com/fixture",livemode:true,
      metadata:{dado_order:params["metadata[dado_order]"]}};
  }});
  const post=(path,input)=>handler(new Request(origin+path,{method:"POST",
    headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(input)}),env);
  return {db,env,post};
}

test("registered devices can use the live path only when configured and linked MACs cannot create a second order",async()=>{
  const {db,env,post}=liveSetup();
  const subject=await fingerprint("android-tv","live-fixture"),another=await fingerprint("android-tv","new-fixture");
  const alias=await fingerprint("mac-alias","00:11:22:33:44:55");
  for(const candidate of [subject,another]){
    await db.prepare("INSERT INTO devices(subject,code,platform,started_at,license_id) VALUES(?,?,'android-tv',?,?)")
      .bind(candidate,deviceCode(candidate),now,candidate).run();
    await db.prepare("INSERT INTO aliases VALUES(?,?)").bind(alias,candidate).run();
  }
  assert.equal((await post("/api/device",{identifier:deviceCode(subject)})).status,503);
  env.CHECKOUT_LIVE_APPROVED="true";
  const select=async candidate=>(await post("/api/device",{identifier:deviceCode(candidate)})).json();
  const legacy=await select(subject);
  assert.equal(legacy.existing,"update-app");
  assert.equal(legacy.selection,undefined);
  await db.prepare("UPDATE devices SET checkout_registered_at=? WHERE subject IN(?,?)").bind(now,subject,another).run();
  const windows=await fingerprint("windows","free-fixture");
  await db.prepare("INSERT INTO devices(subject,code,platform,started_at,license_id) VALUES(?,?,'windows',?,?)")
    .bind(windows,deviceCode(windows),now,windows).run();
  const free=await select(windows);
  assert.equal(free.existing,"free-platform");
  assert.equal(free.selection,undefined);
  const first=await select(subject), second=await select(another);
  const orders=await Promise.all([first,second].map(({selection})=>post("/api/checkout",{selection,confirmed:true})));
  assert.deepEqual(orders.map(r=>r.status).sort(),[200,409]);
  const duplicate=await select(orders[0].status===200 ? another : subject);
  assert.equal(duplicate.existing,"recovery");
  assert.equal(duplicate.selection,undefined);
});

test("a Fire TV from the Amazon Appstore can buy on DadoPay without a link in the app, but never pays twice",async()=>{
  const {db,env,post}=liveSetup();
  env.CHECKOUT_LIVE_APPROVED="true";
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const service={DB:db,SIGNING_JWK:JSON.stringify(await crypto.subtle.exportKey("jwk",pair.privateKey)),
    KEY_ID:"fixture",CHECKOUT_PURCHASES:"enabled"};
  const api=createLicenseHandler({clock:()=>now});
  const app=(path,input)=>api(new Request(origin+path,{method:"POST",body:JSON.stringify(input)}),service);
  const select=async subject=>(await post("/api/device",{identifier:deviceCode(subject)})).json();
  const start=async(name,platform,extra={purchase_version:2})=>{
    const subject=await fingerprint(platform,name);
    assert.equal((await app("/v1/trial/start",{subject,platform,...extra})).status,200);
    return subject;
  };
  // Only TV apps that can use a purchase lease are opened up.
  assert.equal((await select(await start("old-tv","android-tv",{}))).existing,"update-app");
  assert.equal((await select(await start("phone","android"))).existing,"update-app");

  const subject=await start("appstore","android-tv");
  const {selection,existing}=await select(subject);
  assert.equal(existing,undefined);
  await db.prepare("INSERT INTO amazon_device_purchases VALUES(?,'amazon-license')").bind(subject).run();
  const paid=await select(subject);
  assert.equal(paid.existing,"paid");
  assert.equal(paid.selection,undefined);
  assert.equal((await post("/api/checkout",{selection,confirmed:true})).status,409);
  assert.equal(await db.prepare("SELECT 1 FROM checkout_orders").first(),undefined);

  // A second ID of the same TV, for example after a reinstall, is recognised by its address.
  const alias=await fingerprint("mac-alias","00:11:22:33:44:55");
  const again=await start("appstore-reinstalled","android-tv");
  for(const id of [subject,again])await db.prepare("INSERT INTO aliases VALUES(?,?)").bind(alias,id).run();
  assert.equal((await select(again)).existing,"recovery");

  // After a refund by Amazon the device can be bought here.
  await db.prepare("INSERT INTO amazon_cancellations VALUES('amazon-license')").run();
  const refunded=await select(subject);
  assert.equal(refunded.existing,undefined);
  assert.equal((await post("/api/checkout",{selection:refunded.selection,confirmed:true})).status,200);
});

test("a Stripe-confirmed expired checkout can be restarted before its webhook arrives", async () => {
  const f = await setup();
  const device = await f.enroll("expired-order-fixture");
  const { selection } = await (await f.post("/api/device", { identifier: device.code })).json();
  assert.equal((await f.post("/api/checkout", { selection, confirmed: true })).status, 200);
  const expired = f.order();
  f.expire();
  assert.equal((await f.post("/api/checkout", { selection, confirmed: true })).status, 200);
  assert.notEqual(f.order(), expired);
  assert.equal(f.created(), 2);
  assert.equal((await (await f.post("/api/status", { order: expired })).json()).state, "expired");
});

test("withdrawal is recorded before email delivery, retries preserve the timestamp, and access stays protected", async () => {
  let deliveries = 0;
  const f = await setup({ sendWithdrawal: async (_, receipt) => {
    assert.equal(receipt.received_at, now);
    if (++deliveries === 1) throw Error("temporary email outage");
    return "test-delivery";
  }});
  const owner = { "x-test-owner": "owner" };
  const device = await f.enroll("withdrawal-fixture");
  const { selection } = await (await f.post("/api/device", { identifier: device.code })).json();
  await f.post("/api/checkout", { selection, confirmed: true });
  const form = { name: "Dado Test", order: f.order(), email: "test@example.com", confirmed: true };
  assert.equal((await f.post("/api/withdrawal", form)).status, 503);
  Object.assign(f.env, { RESEND_API_KEY: "test", WITHDRAWAL_FROM: "test@example.com", WITHDRAWAL_TEST_EMAIL: form.email });
  assert.equal((await f.post("/api/withdrawal", form)).status, 404);
  f.pay();
  await f.webhook("checkout.session.completed", "paid");
  assert.equal((await f.post("/api/withdrawal", {...form, email: "other@example.com"})).status, 400);
  const first = await f.post("/api/withdrawal", form);
  assert.equal(first.status, 202);
  assert.deepEqual(await first.json(), { received: true, emailSent: false, receivedAt: now });
  assert.equal((await f.post("/api/admin/withdrawals", {})).status, 403);
  const pending = await (await f.post("/api/admin/withdrawals", {}, owner)).json();
  assert.equal(pending.withdrawals[0].receipt_id, null);
  f.advance(60);
  f.env.CHECKOUT_MODE = "live";
  assert.equal((await f.post("/api/checkout", { selection, confirmed: true })).status, 503);
  assert.deepEqual(await (await f.post("/api/withdrawal", form)).json(),
    { received: true, emailSent: true, receivedAt: now });
  assert.equal((await f.post("/api/withdrawal", form)).status, 200);
  assert.equal(deliveries, 2);
  f.env.CHECKOUT_MODE = "test";
  assert.equal((await f.post("/api/license", { subject: device.subject }, device.auth)).status, 200);
});

test("demo only accepts the example and never creates orders", async () => {
  const f = await setup();
  f.env.CHECKOUT_MODE = "demo";
  assert.equal((await f.post("/api/device", { identifier: "AA:BB:CC:DD:EE:FF" })).status, 404);
  const selected = await (await f.post("/api/device", { identifier: DEMO_CODE })).json();
  assert.equal(selected.selection, "demo");
  assert.equal((await f.post("/api/checkout", selected)).status, 404);
  assert.deepEqual(await (await f.post("/api/checkout", { ...selected, confirmed: true })).json(), { simulated: true });
  assert.equal(f.created(), 0);
});

test("the configured production demo verifies live webhooks while keeping purchases closed", async () => {
  const f=await setup();
  Object.assign(f.env,{CHECKOUT_MODE:"demo",STRIPE_SECRET_KEY:"rk_live_fixture"});
  assert.equal((await f.webhook("checkout.session.completed","unsigned",false,true)).status,400);
  assert.equal((await f.webhook("checkout.session.completed","sandbox",true,false)).status,400);
  assert.equal((await f.webhook("checkout.session.completed","live",true,true)).status,200);
  assert.equal((await f.post("/api/checkout",{selection:"demo",confirmed:true})).status,200);
  assert.equal(f.created(),0);
});

test("a live paid event stays retryable while purchase mail is unconfigured", async () => {
  let delivered = 0;
  const f = await setup({ sendConfirmation: async () => { delivered++; return "gmail-message"; } });
  const device = await f.enroll("live-mail-configuration");
  const { selection } = await (await f.post("/api/device", { identifier: device.code })).json();
  assert.equal((await f.post("/api/checkout", { selection, confirmed: true })).status, 200);
  f.pay();
  Object.assign(f.env, { CHECKOUT_MODE: "live", STRIPE_SECRET_KEY: "rk_live_fixture" });
  assert.equal((await f.webhook("checkout.session.completed", "liveMail", true, true)).status, 503);
  assert.equal((await f.env.PAYMENTS_DB.prepare("SELECT state FROM checkout_orders WHERE id=?")
    .bind(f.order()).first()).state, "pending");
  assert.ok(!await f.env.PAYMENTS_DB.prepare("SELECT 1 FROM checkout_events WHERE key='evt_liveMail'").first());
  Object.assign(f.env, { RESEND_API_KEY: "fixture", PURCHASE_FROM: "test@example.invalid",
    PURCHASE_CONTRACT_TEXT: "Approved fixture terms." });
  assert.equal((await f.webhook("checkout.session.completed", "liveMail", true, true)).status, 200);
  assert.equal((await f.webhook("checkout.session.completed", "liveMail", true, true)).status, 200);
  assert.equal(delivered, 1);
});

test("QR is single-use, a shared MAC requires the full device ID, and a checkout is reused", async () => {
  const f = await setup();
  const one = await f.enroll("first-device", "AA:BB:CC:DD:EE:FF", {
    deviceType: "fire-tv", trialStartedAt: now - 2 * 86400,
  });
  await f.enroll("second-device", "AA:BB:CC:DD:EE:FF");
  assert.equal((await f.post("/api/device", { identifier: "AA:BB:CC:DD:EE:FF" })).status, 404);
  const { pairing } = await (await f.post("/api/pair/create", { subject: one.subject }, one.auth)).json();
  assert.equal((await f.post("/api/checkout", { selection: pairing, confirmed: true })).status, 404);
  const { selection, platform, trial } = await (await f.post("/api/pair/resolve", { pairing })).json();
  assert.equal(platform, "Fire TV");
  assert.deepEqual(trial, { started: now - 2 * 86400, ends: now + 5 * 86400, elapsed: 2 * 86400, remaining: 5 * 86400 });
  assert.equal((await f.post("/api/pair/resolve", { pairing })).status, 404);
  assert.equal((await f.post("/api/checkout", { selection })).status, 400);
  assert.equal((await f.post("/api/checkout", { selection, confirmed: true })).status, 200);
  assert.equal((await f.post("/api/checkout", { selection, confirmed: true })).status, 200);
  assert.equal(f.created(), 1);
});

test("only verified test webhooks grant a lease, USD is recorded, and old v1 clients reject the lease", async () => {
  const f = await setup();
  const device = await f.enroll("paid-device");
  const { selection } = await (await f.post("/api/device", { identifier: device.code })).json();
  assert.equal((await f.post("/api/checkout", { selection, confirmed: true })).status, 200);
  assert.equal((await f.post("/api/license", { subject: device.subject }, device.auth)).status, 403);
  f.pay();
  assert.equal((await f.webhook("checkout.session.completed", "bad", false)).status, 400);
  assert.equal((await f.webhook("checkout.session.completed", "live", true, true)).status, 400);
  assert.equal((await f.webhook("checkout.session.completed", "paid")).status, 200);
  assert.equal((await f.webhook("checkout.session.completed", "paid")).status, 200);
  assert.equal((await f.post("/api/admin/orders", {})).status, 403);
  const { orders } = await (await f.post("/api/admin/orders", { query: device.code }, { "x-test-owner": "owner" })).json();
  assert.deepEqual([orders[0].paid_currency, orders[0].paid_amount, orders[0].net], ["usd", 1174, 960]);
  const lease = await (await f.post("/api/license", { subject: device.subject }, device.auth)).json();
  assert.equal(lease.expiresAt, now + 604800);
  await assert.rejects(verifyLicense(lease.lease, { fixture: f.publicKey }, device.subject, "android-tv", now));
  const recovered = await f.post("/api/device/recover", { subject: device.subject, platform: "android-tv" },
    { Authorization: "Bearer fixture-enrollment" });
  assert.equal(recovered.status, 200);
  const restoredAuth = { Authorization: "Bearer " + (await recovered.json()).credential };
  assert.equal((await f.post("/api/license", { subject: device.subject }, device.auth)).status, 403);
  assert.equal((await f.post("/api/license", { subject: device.subject }, restoredAuth)).status, 200);
  device.auth = restoredAuth;
  f.pay({ disputeStatus: "needs_response" });
  assert.equal((await f.webhook("charge.dispute.created", "dispute")).status, 200);
  assert.equal((await f.post("/api/license", { subject: device.subject }, device.auth)).status, 403);
  f.pay({ disputeStatus: "won" });
  assert.equal((await f.webhook("charge.dispute.closed", "won")).status, 200);
  assert.equal((await f.post("/api/license", { subject: device.subject }, device.auth)).status, 200);
  f.pay({ partial: true });
  assert.equal((await f.webhook("charge.refunded", "partial")).status, 200);
  assert.equal((await f.post("/api/license", { subject: device.subject }, device.auth)).status, 200);
  const replacement = await f.enroll("replacement-device");
  const beforeTransfer = await (await f.post("/api/device", { identifier: replacement.code })).json();
  const transfer = { order: f.order(), from: device.code, to: replacement.code, payment: "pi_test", reason: "Verified receipt" };
  assert.equal((await f.post("/api/admin/transfer", transfer)).status, 403);
  const owner = { "x-test-owner": "owner" };
  assert.equal((await f.post("/api/admin/transfer", { ...transfer, payment: "pi_wrong" }, owner)).status, 409);
  assert.equal((await f.post("/api/admin/transfer", transfer, owner)).status, 200);
  assert.equal((await f.post("/api/admin/transfer", transfer, owner)).status, 409);
  assert.equal((await f.post("/api/license", { subject: device.subject }, device.auth)).status, 403);
  assert.equal((await f.post("/api/license", { subject: replacement.subject }, replacement.auth)).status, 200);
  const selected = await (await f.post("/api/device", { identifier: replacement.code })).json();
  assert.equal(selected.existing, "paid");
  assert.equal(selected.selection, undefined);
  assert.equal((await f.post("/api/checkout", { selection: beforeTransfer.selection, confirmed: true })).status, 409);
  assert.equal(f.created(), 1);
  f.pay({ refunded: true });
  assert.equal((await f.webhook("charge.refunded", "refund")).status, 200);
  f.pay();
  assert.equal((await f.webhook("checkout.session.completed", "late")).status, 200);
  assert.equal((await f.post("/api/license", { subject: replacement.subject }, replacement.auth)).status, 403);
  assert.equal((await (await f.post("/api/status", { order: f.order() })).json()).state, "refunded");
});

test("Gmail uses send-only credentials and encodes a DadoPay receipt without exposing secrets in the message", async (t) => {
  const { mailReady, sendMail } = await import("./mail.mjs");
  const env = {
    DADO_MAIL_PROVIDER: "gmail", GMAIL_CLIENT_ID: "fixture-client",
    GMAIL_CLIENT_SECRET: "fixture-secret", GMAIL_REFRESH_TOKEN: "fixture-refresh",
  };
  const from = "dado7player@gmail.com";
  assert.equal(mailReady(env, "other@example.com"), false);
  assert.equal(mailReady({ ...env, GMAIL_REFRESH_TOKEN: "" }, from), false);
  const transport = t.mock.method(globalThis, "fetch", async (url, request) => {
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(request.body.get("grant_type"), "refresh_token");
      assert.equal(request.body.get("refresh_token"), "fixture-refresh");
      return Response.json({ access_token: "fixture-access" });
    }
    assert.equal(url, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    assert.equal(request.headers.Authorization, "Bearer fixture-access");
    const mime = Buffer.from(JSON.parse(request.body).raw, "base64url").toString("utf8");
    const [headers, message] = mime.split("\r\n\r\n");
    assert.match(headers, /From: Dado Player <dado7player@gmail\.com>/);
    assert.match(headers, /To: <customer@example\.com>/);
    assert.match(headers, /Message-ID: <dadopay-contract\.order-id@dadopay\.pages\.dev>/);
    assert.doesNotMatch(mime, /fixture-/);
    assert.equal(Buffer.from(message, "base64").toString("utf8"), "Gerätefreischaltung · 10 €");
    return Response.json({ id: "gmail-message" });
  });
  assert.equal(await sendMail(env, {
    from, to: "customer@example.com", subject: "Bestätigung", text: "Gerätefreischaltung · 10 €",
  }, "dadopay-contract/order-id"), "gmail-message");
  await assert.rejects(() => sendMail(env, {
    from, to: "customer@example.com\r\nBcc: other@example.com", subject: "Bestätigung", text: "Test",
  }), /Invalid email recipient/);
  assert.equal(transport.mock.callCount(), 2);
});
