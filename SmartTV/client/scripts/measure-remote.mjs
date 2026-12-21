import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "@playwright/test";

// From SmartTV/client: node scripts/measure-remote.mjs --fixture
// Or pass prebuilt dist directories with licensing disabled via the test config.
// Use DADO_MEASURE_BROWSER for a local Chromium executable.
const paths = process.argv.slice(2);
const fixture = paths[0] === "--fixture";
if (fixture) paths.shift();
const samples = Number(process.env.DADO_MEASURE_SAMPLES || 24);
const throttle = Number(process.env.DADO_MEASURE_THROTTLE || 6);
const views = new Set((process.env.DADO_MEASURE_VIEWS || "home,live,vod,settings").split(","));
if (!Number.isInteger(samples) || samples < 6 || !Number.isFinite(throttle) || throttle < 1)
  throw new Error("Provide at least 6 samples and a throttle rate of at least 1");
const profile = {
  id: "benchmark", name: "TV Demo", kind: "Xtream", host: "https://provider.invalid",
  username: "demo", password: "demo", m3uUrl: "", epgUrl: "",
};
const rows = Array.from({ length: 4800 }, (_, i) => ({
  stream_id: i + 1, num: i + 1, name: `Demo ${String(i + 1).padStart(4, "0")}`,
  category_id: String(1 + Math.floor(i / 400)),
  stream_icon: `https://art.invalid/${i % 12}.svg`, container_extension: "mp4",
}));
const categories = Array.from({ length: 12 }, (_, i) => ({
  category_id: String(i + 1), category_name: `Gruppe ${i + 1}`,
}));
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".ttf": "font/ttf" };
let directory;
const server = createServer(async (req, res) => {
  const file = resolve(directory, "." + new URL(req.url, "http://localhost").pathname.replace(/^\/$/, "/index.html"));
  if (!file.startsWith(directory + sep)) return res.writeHead(404).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] || "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
const percentile = (values, n) => Number(values.slice().sort((a, b) => a - b)[Math.ceil(values.length * n) - 1].toFixed(1));
const build = (config) => {
  const environment = { ...process.env };
  if (config) environment.DADO_LICENSE_TEST_CONFIG = config;
  else delete environment.DADO_LICENSE_TEST_CONFIG;
  const result = spawnSync(process.execPath, ["scripts/build.mjs"], { env: environment, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("TV benchmark build failed");
};

async function measure(browser, layout, origin) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      const headers = { "Access-Control-Allow-Origin": "*" };
      if (url.hostname === "art.invalid") {
        return route.fulfill({ contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="240"><rect width="100%" height="100%" fill="#4879aa"/></svg>' });
      }
      if (url.hostname === "provider.invalid" && url.pathname === "/player_api.php") {
        const action = url.searchParams.get("action");
        const json = !action ? { user_info: { auth: 1 } } :
          action.endsWith("_categories") ? categories :
          action === "get_live_streams" || action === "get_vod_streams" ? rows :
          action === "get_short_epg" ? { epg_listings: [] } : [];
        return route.fulfill({ headers, json });
      }
      return route.fulfill({ status: 404, headers });
    });
    await page.addInitScript(({ layout, profile }) => {
      localStorage.setItem("dado.tv.v1", JSON.stringify({
        version: 1, profiles: [profile], activeProfile: profile.id, favorites: {}, history: {},
        settings: { interfaceLayout: layout, termsAccepted: 999, autoplayLast: false, automaticUpdates: false },
      }));
      const results = [];
      window.remoteSamples = results;
      let rects = 0, styles = 0, storage = 0;
      const rect = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () { rects++; return rect.call(this); };
      const style = window.getComputedStyle;
      window.getComputedStyle = function (...args) { styles++; return style.apply(this, args); };
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (...args) { storage++; return write.apply(this, args); };
      window.addEventListener("keydown", (event) => {
        if (!event.key.startsWith("Arrow")) return;
        const before = document.activeElement;
        const start = event.timeStamp;
        const initial = [rects, styles, storage];
        requestAnimationFrame(() => {
          const frame = performance.now() - start;
          const moved = document.activeElement !== before;
          requestAnimationFrame(() => {
            // The browser has had a rendering opportunity between callbacks.
            results.push({ frame, presentedBy: performance.now() - start, moved,
              rects: rects - initial[0], styles: styles - initial[1], writes: storage - initial[2] });
          });
        });
      }, true);
    }, { layout, profile });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    await cdp.send("Performance.enable");
    const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics"))
      .metrics.map(({ name, value }) => [name, value]));
    if (process.env.DADO_MEASURE_INSTANT) await page.emulateMedia({ reducedMotion: "reduce" });
    const enter = (key) => page.locator(
      `:is(.navigation, .classic-dashboard) [data-focus-key="${key}"]`).first().click();
    const results = {};
    for (const [view, selector, horizontal] of [
      ["home", layout === "classic" ? ".classic-primary button" : ".home-primary .card-rail button", true],
      ["live", ".channel-list button.channel", false],
      ["vod", ".catalog-title-list button.catalog-poster", false],
      ["settings", ".settings-sections button", false],
    ]) {
      if (!views.has(view)) continue;
      await page.goto(origin, { waitUntil: "load" });
      if (view !== "home") await enter(view);
      if (view === "vod" && await page.locator(".catalog-title-list button.catalog-poster").count() === 0) {
        const all = page.locator(".category-list button").first();
        if (await all.count()) await all.click();
      }
      const controls = page.locator(selector);
      await controls.first().waitFor({ state: "visible", timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (process.env.DADO_MEASURE_NO_EFFECTS) await page.addStyleTag({ content:
        "*{backdrop-filter:none!important;box-shadow:none!important;filter:none!important;transition:none!important;animation:none!important}" });
      if (process.env.DADO_MEASURE_CSS) await page.addStyleTag({ content: process.env.DADO_MEASURE_CSS });
      await controls.first().focus();
      await page.evaluate(() => new Promise(requestAnimationFrame));
      const step = async (i) => {
        const forward = i % (view === "home" ? 4 : 12) < (view === "home" ? 2 : 6);
        const key = horizontal ? (forward ? "ArrowRight" : "ArrowLeft") : (forward ? "ArrowDown" : "ArrowUp");
        await page.keyboard.press(key);
        await page.waitForFunction(count => window.remoteSamples.length >= count, i + 1);
      };
      for (let i = 0; i < 4; i++) await step(i);
      const before = await metrics();
      for (let i = 4; i < samples + 4; i++) await step(i);
      const after = await metrics();
      const data = (await page.evaluate(() => window.remoteSamples)).slice(4);
      const moved = data.filter(x => x.moved);
      if (moved.length < data.length / 2) throw new Error(`${layout}/${view}: only ${moved.length}/${data.length} keys moved focus`);
      results[view] = { n: moved.length };
      for (const k of ["frame", "presentedBy", "rects", "styles", "writes"]) {
        results[view][k] = [percentile(moved.map(x => x[k]), .5), percentile(moved.map(x => x[k]), .95)];
      }
      results[view].browser = Object.fromEntries(
        ["LayoutDuration", "RecalcStyleDuration", "ScriptDuration", "TaskDuration"].map(k =>
          [k, Number(((after[k] - before[k]) * 1000 / data.length).toFixed(1))]),
      );
    }
    return results;
  } catch (error) {
    const text = await page.locator("body").innerText({ timeout: 1000 }).catch(() => "");
    throw new Error(`${layout}: ${text.slice(0, 400)} ${errors.join("; ")}`, { cause: error });
  } finally {
    await page.close();
  }
}

let temporary;
let config;
try {
  if (fixture) {
    temporary = await mkdtemp(join(tmpdir(), "dado-remote-measure-"));
    config = join(temporary, "license.json");
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    await writeFile(config, JSON.stringify({
      enabled: false, apiUrl: "https://license-fixture.invalid",
      checkoutUrl: "https://checkout-fixture.invalid/",
      keys: { "ui-test": publicKey.export({ format: "jwk" }) },
    }));
    build(config);
  }
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.DADO_MEASURE_BROWSER });
  try {
    for (const path of paths.length ? paths : ["dist"]) {
      directory = resolve(path);
      console.log(JSON.stringify({ path, throttle, classic: await measure(browser, "classic", origin),
        modern: await measure(browser, "modern", origin) }));
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
  if (temporary) {
    try { await unlink(config); } finally { await rmdir(temporary); }
    build();
  }
}
