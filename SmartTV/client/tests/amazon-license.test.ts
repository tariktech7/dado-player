import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {AmazonLicense} from "../src/amazon-license";
import {fingerprint, signLicense, PURCHASE_SECONDS} from "../../../licensing/shared/protocol.mjs";
import type {AmazonSnapshot} from "../src/amazon-store";

async function fixture(t: TestContext) {
  const subject = await fingerprint("android-tv", "amazon-test");
  const userId = "fixture-user", receiptId = "fixture-receipt";
  const key = await crypto.subtle.generateKey({name:"ECDSA", namedCurve:"P-256"}, true, ["sign","verify"]);
  const priv = await crypto.subtle.exportKey("jwk", key.privateKey);
  const keys = {fixture:await crypto.subtle.exportKey("jwk", key.publicKey)};
  const now = Math.floor(Date.now()/1000);
  const claims = {
    v:2 as const, product:"dado-player", platform:"android-tv" as const, subject, kind:"purchase" as const,
    store:"amazon" as const, store_account:await fingerprint("amazon-account", userId),
    issued_at:now, expires_at:now+PURCHASE_SECONDS,
    license_id:await fingerprint("amazon-receipt", JSON.stringify([userId, receiptId])),
  };
  const replies: string[] = [];
  const transport = Object.assign(new EventTarget(), {
    DadoGoogleTv:{postMessage:(command: string) => replies.push(JSON.parse(command).command)},
  });
  const cache = new Map<string,string>();
  const clients: AmazonLicense[] = [];
  t.after(() => clients.forEach(client => client.dispose()));
  const setGlobal = (name: string, value: unknown) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {value, configurable:true});
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name));
  };
  setGlobal("window", transport);
  setGlobal("localStorage", {
    getItem:(name: string) => cache.get(name) ?? null,
    setItem:(name: string,value: string) => cache.set(name,value),
    removeItem:(name: string) => cache.delete(name),
  });
  const native: AmazonSnapshot = {price:"12,00 €", status:"idle", userId, receipts:[{receiptId,canceled:false}]};
  let verify = Response.json({}, {status:503});
  t.mock.method(globalThis, "fetch", async (url: string) =>
    url.startsWith("/assets/") ? Response.json(native) : verify.clone());
  const create = () => {
    const client = new AmazonLicense("https://licence.invalid", keys, () => {}, () => {});
    clients.push(client);
    return client;
  };
  const signed = (patch: Partial<typeof claims> = {}) => signLicense({...claims,...patch}, priv, "fixture");
  const reply = (token?: string, status = 200) => { verify = Response.json({license:token},{status}); };
  return {subject, native, replies, cache, create, signed, reply, online:() => transport.dispatchEvent(new Event("online"))};
}

test("Fire TV applies a verified purchase in memory when the cache is full and defers fulfillment", async t => {
  const f = await fixture(t);
  f.reply(await f.signed());
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw Error("quota"); };
  const client = f.create();
  await client.start([f.subject]);
  await t.waitFor(() => assert.equal(client.status, "unavailable"));
  assert.equal(client.claims?.subject, f.subject);
  assert.equal(f.replies.length, 0);
  localStorage.setItem = write;
  f.online();
  await t.waitFor(() => assert.deepEqual(f.replies, ["amazon-fulfilled"]));
});

test("Fire TV only fulfills a receipt after storing its matching, signed entitlement", async t => {
  const f = await fixture(t);
  f.reply(await f.signed({license_id:"other-receipt"}));
  const client = f.create();
  await client.start([f.subject]);
  await t.waitFor(() => assert.equal(client.status, "received"));
  assert.equal(Boolean(client.claims), false);
  assert.equal(f.replies.length, 0);
  f.reply(await f.signed());
  f.online();
  await t.waitFor(() => assert.deepEqual(f.replies, ["amazon-fulfilled"]));
  assert.equal(client.claims?.subject, f.subject);
  assert.equal(f.cache.size, 1);
});

test("Fire TV keeps a verified purchase through an outage and removes it when RVS reports a refund", async t => {
  const f = await fixture(t);
  f.cache.set("dado.license.amazon.v1", await f.signed());
  const client = f.create();
  await client.start([f.subject]);
  assert.equal(client.claims?.subject, f.subject);
  await t.waitFor(() => assert.equal(client.price, "12,00 €"));
  assert.equal(f.replies.length, 0);
  f.reply(undefined,410);
  f.online();
  await t.waitFor(() => assert.equal(client.status, "canceled"));
  assert.equal(client.claims,null);
  assert.equal(f.cache.size,0);
  assert.equal(f.replies.length,0);
});
