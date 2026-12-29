import {test, expect, type Page} from "@playwright/test";
import {readFileSync} from "node:fs";
import {createPrivateKey, sign} from "node:crypto";
import {fingerprint, PURCHASE_SECONDS, signLicense, TRIAL_SECONDS} from "../../../../licensing/shared/protocol.mjs";
import {signingContext, updateStorage} from "../../src/update-format";
import type {AmazonSnapshot} from "../../src/amazon-store";
import type {AppLanguage} from "../../src/i18n";

test.skip(process.env.DADO_AMAZON_STORE !== "true", "Fire TV bundle required");

const userId = "test-amazon-user", receiptId = "test-amazon-receipt", rawId = "1122334455667788";
const price = "12,00 €";
const seedProfile = {
  id:"qa", name:"TV Demo", kind:"Xtream", host:"https://provider.invalid", username:"demo", password:"demo",
  m3uUrl:"", epgUrl:"",
};

async function fixture(page: Page, language: AppLanguage = "de", kind: "trial" | "permanent" | "purchase" = "trial") {
  const subject = await fingerprint("android-tv", rawId), now = Math.floor(Date.now()/1000);
  const key = JSON.parse(readFileSync(process.env.DADO_LICENSE_TEST_KEYS!, "utf8"));
  const checkoutClaims = kind === "purchase"
    ? {v:2 as const, kind, expires_at:now+PURCHASE_SECONDS}
    : {v:1 as const, kind, started_at:now-TRIAL_SECONDS-1, expires_at:kind==="trial" ? now-1 : null};
  const cached = await signLicense({
    ...checkoutClaims, product:"dado-player", subject, platform:"android-tv", license_id:"prior-device-license", issued_at:now,
  }, key, "ui-test");
  const amazon = await signLicense({
    v:2, product:"dado-player", subject, platform:"android-tv", kind:"purchase", store:"amazon",
    store_account:await fingerprint("amazon-account", userId),
    issued_at:now, expires_at:now+PURCHASE_SECONDS,
    license_id:await fingerprint("amazon-receipt", JSON.stringify([userId, receiptId])),
  }, key, "ui-test");
  const current: AmazonSnapshot = {price, status:"idle", userId, receipts:[]};
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await page.addInitScript(({language, cached, now, seedProfile}) => {
    const target = Object.assign(window, {amazonCommands:[] as string[]});
    window.DadoGoogleTv = {
      onmessage:null,
      postMessage(message) { target.amazonCommands.push(JSON.parse(message).command); },
    };
    if (!localStorage.getItem("dado.tv.v1")) {
      localStorage.setItem("dado.tv.v1", JSON.stringify({version:1, profiles:[seedProfile], settings:{termsAccepted:1, language}}));
    }
    if (!localStorage.getItem("dado.license.v1")) {
      localStorage.setItem("dado.license.v1", JSON.stringify({token:cached, high:now}));
    }
  }, {language, cached, now, seedProfile});
  await page.route("**/assets/tv/device-identity.json", route => route.fulfill({json:{id:rawId, source:"secure-android-id"}}));
  await page.route("**/assets/tv/amazon-iap.json", route => route.fulfill({json:current}));
  await page.route("https://provider.dado.invalid/**", route => {
    const target = new URL(route.request().url()).searchParams.get("url");
    const login = target && !new URL(target).searchParams.has("action");
    return route.fulfill({headers:{"Access-Control-Allow-Origin":"*"}, json:login ? {user_info:{auth:1}} : []});
  });
  await page.route("https://dado-connect.dado-licensing.workers.dev/**", route => route.abort());
  let verifyStatus = 503;
  await page.route("https://license-fixture.invalid/**", async route => {
    const headers = {"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type"};
    if (route.request().method() === "OPTIONS") return route.fulfill({status:204, headers});
    if (!route.request().url().endsWith("/v1/store/amazon/verify")) {
      return route.fulfill({status:404, headers, json:{code:"NOT_APPROVED"}});
    }
    expect(route.request().postDataJSON()).toEqual({subject,userId,receiptId});
    return route.fulfill({status:verifyStatus, headers, json:verifyStatus===200 ? {license:amazon} : {}});
  });
  return {current, key, requests, setVerifyStatus:(status: number) => {verifyStatus=status;}};
}

const commands = (page: Page) => page.evaluate(() => (window as any).amazonCommands as string[]);
const notify = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("dado-amazon-purchases")));

async function assertNoExternalCheckout(page: Page) {
  await expect(page.locator("body")).not.toContainText(/dadopay|github/i);
  await expect(page.locator('[href*="dadopay" i], [href*="github" i], .checkout-qr')).toHaveCount(0);
}

const localized = [
  ["de","Bei Amazon kaufen","Kauf wiederherstellen"],
  ["en","Buy on Amazon","Restore purchase"],
  ["tr","Amazon’dan satın al","Satın alımı geri yükle"],
  ["fr","Acheter sur Amazon","Restaurer l’achat"],
  ["it","Acquista su Amazon","Ripristina l’acquisto"],
] as const;

for (const [language, buy, restore] of localized) {
  test(`Fire TV shows the store price and restore in ${language}, with no external checkout`, async ({page}) => {
    const {requests} = await fixture(page, language);
    await page.goto("/");
    const buyButton = page.getByRole("button", {name:`${buy} · ${price}`});
    const restoreButton = page.getByRole("button", {name:restore, exact:true});
    await expect(buyButton).toBeEnabled();
    await expect(restoreButton).toBeEnabled();
    await assertNoExternalCheckout(page);
    expect(requests.some(url => /dadopay|checkout-fixture|github/i.test(url))).toBe(false);
    if (language === "de") {
      await buyButton.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => commands(page)).toContain("amazon-buy");
      await page.keyboard.press("ArrowRight");
      await expect(restoreButton).toBeFocused();
      await page.keyboard.press("Enter");
      await expect.poll(() => commands(page)).toContain("amazon-restore");
    }
  });
}

test("Fire TV ignores a signed web update and keeps an existing purchased licence", async ({page}) => {
  const {key, requests} = await fixture(page, "de", "purchase");
  const forbidden = readFileSync("dist-amazon/app.js", "utf8").match(/dadopay|github\.com\/tariktech7\/dado-player/i);
  expect(forbidden?.[0]).toBeUndefined();
  const installed = JSON.parse(readFileSync("dist-amazon/version.json", "utf8")).update;
  const payload = JSON.stringify({...installed, build:installed.build+1,
    script:'document.title = "Old web package";', css:"body { outline: 0; }"});
  const signature = sign("sha256", Buffer.from(signingContext+payload),
    {key:createPrivateKey({key,format:"jwk"}),dsaEncoding:"ieee-p1363"}).toString("base64url");
  await page.addInitScript(({storage,payload,signature}) => {
    localStorage.setItem(storage, JSON.stringify({bundle:{payload,signature}}));
  }, {storage:updateStorage,payload,signature});
  await page.goto("/");
  await expect(page.locator(".shell")).toBeVisible();
  await expect(page).toHaveTitle("Dado Player");
  expect(await page.evaluate(() => window.dadoTvBoot?.fromUpdate)).toBe(false);
  await page.getByRole("button", {name:/Einstellungen/}).first().click();
  await page.locator('.settings-sections [data-focus-key="updates"]').click();
  await expect(page.getByText("App-Updates kommen über den Amazon Appstore.")).toBeVisible();
  await assertNoExternalCheckout(page);
  await page.getByRole("button", {name:/Alle Einstellungen/}).click();
  await page.locator('.settings-sections [data-focus-key="license"]').click();
  await expect(page.getByRole("button", {name:"Kauf wiederherstellen"})).toBeEnabled();
  await expect(page.getByRole("button", {name:/Bei Amazon kaufen/})).toHaveCount(0);
  await assertNoExternalCheckout(page);
  expect(requests.some(url => /dadopay|checkout-fixture|github/i.test(url))).toBe(false);
});

test("Fire TV retries a received purchase, keeps it offline, restores after reinstall and removes a refund", async ({page}) => {
  const {current, setVerifyStatus} = await fixture(page);
  await page.clock.install();
  current.status = "pending";
  await page.goto("/");
  await expect(page.getByText("Amazon wartet auf die Genehmigung des Kaufs.")).toBeVisible();
  expect(await commands(page)).not.toContain("amazon-fulfilled");
  current.status = "idle";
  current.receipts.push({receiptId, canceled:false});
  await notify(page);
  await expect(page.getByText("Kauf erhalten. Die Freischaltung wird automatisch erneut versucht.")).toBeVisible();
  expect(await commands(page)).not.toContain("amazon-fulfilled");
  setVerifyStatus(200);
  await page.clock.fastForward(31_000);
  await expect(page.locator(".shell")).toBeVisible();
  await expect.poll(() => commands(page)).toContain("amazon-fulfilled");
  expect(await page.evaluate(() => localStorage.getItem("dado.license.amazon.v1"))).toBeTruthy();

  setVerifyStatus(503);
  await page.clock.fastForward((PURCHASE_SECONDS+1)*1000);
  await page.reload();
  await expect(page.locator(".shell")).toBeVisible();
  expect(await commands(page)).not.toContain("amazon-fulfilled");

  setVerifyStatus(200);
  await page.evaluate(() => localStorage.removeItem("dado.license.amazon.v1"));
  await page.reload();
  await expect(page.locator(".shell")).toBeVisible();
  await expect.poll(() => commands(page)).toContain("amazon-fulfilled");
  setVerifyStatus(410);
  current.receipts[0].canceled = true;
  await notify(page);
  await expect(page.getByText("Der Amazon-Kauf wurde storniert.")).toBeVisible();
  await expect(page.locator("[data-license-gate]")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("dado.license.amazon.v1"))).toBeNull();
  await assertNoExternalCheckout(page);
});

for (const native of [true, false]) {
  test(`Fire TV multiview ${native ? "plays its windows in the app" : "keeps HTML video on an older app"}`, async ({page}) => {
    await fixture(page, "de", "purchase");
    await page.route("https://provider.dado.invalid/**", route => {
      const target = new URL(new URL(route.request().url()).searchParams.get("url") || "https://provider.invalid");
      const action = target.searchParams.get("action");
      const json = !action ? {user_info:{auth:1}}
        : action === "get_live_categories" ? [{category_id:"1", category_name:"Test"}]
        : action === "get_live_streams" ? [1, 2, 3, 4].map(id => ({stream_id:id, num:id, name:`Kanal ${id}`, category_id:"1"})) : [];
      return route.fulfill({headers:{"Access-Control-Allow-Origin":"*"}, json});
    });
    await page.addInitScript(native => {
      localStorage.setItem("dado.tv.multiview-notice", "1");
      const sent = (window as any).tileCommands = [] as any[];
      window.DadoGoogleTv = {
        onmessage:null,
        postMessage(raw) {
          const message = JSON.parse(raw);
          if (!native || !message.command.startsWith("tile")) return;
          sent.push(message);
          const answer = (data: object) => setTimeout(() =>
            window.DadoGoogleTv!.onmessage?.({data:JSON.stringify(data)} as MessageEvent<string>));
          if (message.command === "tiles") answer({event:"tiles"});
          if (message.command === "tile-open") answer({tile:message.tile, event:"playing"});
        },
      };
      (window as any).tileEvent = (tile: number, event: string) =>
        window.DadoGoogleTv!.onmessage?.({data:JSON.stringify({tile, event})} as MessageEvent<string>);
    }, native);
    const sent = (command: string) => page.evaluate(name =>
      (window as any).tileCommands.filter((entry: any) => entry.command === name), command);
    await page.goto("/");
    await page.getByRole("button", {name:"Multiview"}).click();
    await page.getByRole("button", {name:"2 Fenster"}).click();
    const tiles = page.locator("[data-mv-tile]");
    for (const index of [0, 1]) {
      await tiles.nth(index).click();
      await page.getByRole("button", {name:"Alle Sender"}).click();
      await page.locator("[data-mv-channel]").nth(index).click();
      await expect(tiles.nth(index).locator(native ? "[data-mv-native]" : "video")).toHaveCount(1);
    }
    if (!native) {
      expect(await sent("tile-open")).toEqual([]);
      return;
    }
    await expect(tiles.locator("video")).toHaveCount(0);
    await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
    const opened = await sent("tile-open");
    expect(opened.map((entry: any) => entry.url)).toEqual([1, 2].map(id => `https://provider.invalid/live/demo/demo/${id}.ts`));
    const [first, second] = opened.map((entry: any) => entry.tile);
    const last = async (command: string, tile: number) => (await sent(command)).filter((entry: any) => entry.tile === tile).pop();
    await expect.poll(async () => (await last("tile-audio", first))?.audible).toBe(false);
    await expect.poll(async () => (await last("tile-rect", first))?.obscured).toBe(false);
    const box = (await tiles.first().locator(".multiview-picture").boundingBox())!;
    const rect = await last("tile-rect", first);
    expect(Math.abs(rect.x - box.x) + Math.abs(rect.y - box.y) + Math.abs(rect.width - box.width)).toBeLessThan(6);

    await tiles.first().click();
    await expect.poll(async () => (await last("tile-audio", first)).audible).toBe(true);
    await expect.poll(async () => (await last("tile-audio", second)).audible).toBe(false);
    await tiles.first().click();
    await expect.poll(async () => await last("tile-rect", first)).toMatchObject({x:0, y:0, width:1920, height:1080, fullscreen:true});
    await expect.poll(async () => (await last("tile-close", second))?.tile).toBe(second);
    expect(await page.locator(".multiview-screen").evaluate(node => getComputedStyle(node).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await last("tile-rect", first)).fullscreen).toBe(false);
    await expect.poll(async () => (await sent("tile-open")).length).toBe(3);
    expect(await page.evaluate(() => document.documentElement.className)).not.toContain("google-tv-full-tile");

    // The channel list has to stay visible above the native videos.
    await page.getByRole("button", {name:"Sender ändern"}).click();
    await expect.poll(async () => (await last("tile-rect", first)).obscured).toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await last("tile-rect", first)).obscured).toBe(false);

    await page.evaluate(tile => (window as any).tileEvent(tile, "error"), first);
    await expect.poll(async () => (await sent("tile-open")).length).toBe(4);
    await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
    const restarted = (await sent("tile-open"))[3].tile;
    await page.evaluate(tile => {
      Object.defineProperty(document, "hidden", {configurable:true, value:true});
      document.dispatchEvent(new Event("visibilitychange"));
      (window as any).tileEvent(tile, "error");
    }, restarted);
    await page.waitForTimeout(500);
    expect(await sent("tile-open")).toHaveLength(4);
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(async () => (await sent("tile-open")).length).toBe(5);
    await expect(tiles.locator(".multiview-video-status")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".multiview")).toHaveCount(0);
    const closed = (await sent("tile-close")).map((entry: any) => entry.tile);
    expect((await sent("tile-open")).every((entry: any) => closed.includes(entry.tile))).toBe(true);

    await page.getByRole("button", {name:"Multiview"}).click();
    await page.getByRole("button", {name:"4 Fenster"}).click();
    for (let index = 0; index < 4; index++) {
      await tiles.nth(index).click();
      await page.getByRole("button", {name:"Alle Sender"}).click();
      await page.locator("[data-mv-channel]").nth(index).click();
    }
    await expect(tiles.locator("[data-mv-native]")).toHaveCount(4);
    await tiles.nth(1).click();
    const active = (await sent("tile-open")).slice(-4);
    await expect.poll(async () => {
      const audio = await sent("tile-audio");
      return active.map((tile: any) => [...audio].reverse().find(a => a.tile === tile.tile)?.audible ?? tile.audible);
    }).toEqual([false, true, false, false]);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await sent("tile-close")).length).toBe(9);
  });
}
