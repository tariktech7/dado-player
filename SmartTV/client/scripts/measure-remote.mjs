import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "@playwright/test";
import { makePosters, measureScrollView } from "./measure-scroll.mjs";

// From SmartTV/client: node scripts/measure-remote.mjs --fixture
// Add --scroll for the full home fixture and repeat/settling metrics at 6x and 12x.
// Add --quality for five runs with 20k channels, 30k films and 8k series.
// Set DADO_MEASURE_TRACE_DIR to capture Chrome traces for scroll runs.
// Or pass prebuilt dist directories with licensing disabled via the test config.
// Use DADO_MEASURE_BROWSER for a local Chromium executable.
const args = process.argv.slice(2);
const fixture = args.includes("--fixture");
const scroll = args.includes("--scroll");
const quality = args.includes("--quality");
const paths = args.filter(arg => !["--fixture","--scroll","--quality"].includes(arg));
const samples = Number(process.env.DADO_MEASURE_SAMPLES || 24);
const rates = (process.env.DADO_MEASURE_THROTTLE || (scroll ? "6,12" : "6")).split(",").map(Number);
const views = new Set((process.env.DADO_MEASURE_VIEWS || (scroll ? "home,live,vod" : "home,live,vod,settings")).split(","));
if (!Number.isInteger(samples) || samples < 6 || rates.some(rate => !Number.isFinite(rate) || rate < 1))
  throw new Error("Provide at least 6 samples and a throttle rate of at least 1");
const profile = {
  id: "benchmark", name: "TV Demo", kind: "Xtream", host: "https://provider.invalid",
  username: "demo", password: "demo", m3uUrl: "", epgUrl: "",
};
const rows = Array.from({ length: quality ? 30000 : 4800 }, (_, i) => ({
  stream_id: i + 1, num: i + 1, name: `Demo ${String(i + 1).padStart(4, "0")}`,
  category_id: String(1 + (quality ? i % 12 : Math.floor(i / 400))),
  stream_icon: `https://art.invalid/${i % 12}.${scroll ? "jpg" : "svg"}`, container_extension: "mp4",
}));
const categories = Array.from({ length: 12 }, (_, i) => ({
  category_id: String(i + 1), category_name: `Gruppe ${i + 1}`,
}));
const item = (kind, i) => ({
  id: String(i + 1), kind, name: `Demo ${kind} ${i + 1}`, category: "1",
  logo: rows[i].stream_icon, url: `https://provider.invalid/demo/${i + 1}`,
  ...(kind === "episode" ? { seriesId: String(i + 1), season: 1, episode: 1 } : {}),
});
const homeFixture = {
  favorites: { [profile.id]: Array.from({ length: 24 }, (_, i) => item("live", i)) },
  history: { [profile.id]: ["live", "episode", "vod"].flatMap(kind =>
    Array.from({ length: 14 }, (_, i) => ({
      item: item(kind, i), position: 100, duration: 1800, at: Date.now() - i * 1000,
    }))) },
};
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

const large = quality && {
  get_live_streams: JSON.stringify(rows.slice(0,20000)),
  get_vod_streams: JSON.stringify(rows),
  get_series: JSON.stringify(rows.slice(0,8000).map(row => ({series_id:row.stream_id,
    category_id:row.category_id, name:"Serie "+row.stream_id, cover:row.stream_icon}))),
};

async function benchmark(page, cdp, origin) {
  const live = ".channel-list button.channel", vod = ".catalog-title-list button.catalog-poster";
  const frames = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
  const heap = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    return (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576;
  };
  await page.goto(origin);
  await page.locator(".home-primary .card-rail button").first().waitFor({timeout:15000});
  const start = await frames();
  const nav = async (id, selector) => {
    await page.evaluate(id => document.querySelector('.navigation [data-focus-key="'+id+'"]').click(), id);
    // waitForSelector returns a handle that retains the old list across heap samples.
    await page.locator(selector).first().waitFor({timeout:5000});
    return frames();
  };
  const held = async selector => {
    await page.locator(selector).first().focus();
    const before = await frames();
    for (let i=0;i<12;i++) await page.keyboard.down("ArrowDown");
    await page.keyboard.up("ArrowDown");
    const elapsed = await frames() - before;
    if (!await page.evaluate(selector => document.activeElement.matches(selector) &&
      document.activeElement !== document.querySelector(selector),selector)) throw Error("No focus change: "+selector);
    return elapsed;
  };
  await nav("live",live);
  const change = await page.evaluate(() => {
    const t = performance.now();
    document.querySelectorAll(".category-list button")[2].click();
    return t;
  });
  const category = await frames()-change;
  const channels = await held(live);
  await nav("vod",vod);
  const movies = await held(vod);
  await nav("search",".header-search-field");
  const searchStart = await page.evaluate(() => {
    const t = performance.now(), field = document.querySelector(".header-search-field");
    field.value = "Serie 7999";
    field.dispatchEvent(new Event("input",{bubbles:true}));
    return t;
  });
  await page.waitForFunction(() => document.querySelector("main")?.textContent.includes("Serie 7999"),null,{timeout:4000});
  const search = await frames()-searchStart;
  await nav("live",live);
  await page.waitForTimeout(1400);
  const initial = await heap();
  const begin = await frames();
  for(let i=0;i<5;i++){await nav("vod",vod);await nav("live",live);}
  const switches = await frames()-begin;
  await page.waitForTimeout(1400);
  const growth = (await heap())-initial;
  return {start,category,channels,movies,search,switches,initial,growth};
}

async function measure(browser, layout, origin, throttle, posters) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      const headers = { "Access-Control-Allow-Origin": "*" };
      if (url.hostname === "art.invalid") {
        if (posters) return route.fulfill({ contentType: "image/jpeg",
          body: posters[Number(url.pathname.slice(1).split(".")[0])] || posters[0] });
        return route.fulfill({ contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="240"><rect width="100%" height="100%" fill="#4879aa"/></svg>' });
      }
      if (url.hostname === "provider.invalid" && url.pathname === "/player_api.php") {
        const action = url.searchParams.get("action");
        if (large && large[action]) return route.fulfill({headers,contentType:"application/json",body:large[action]});
        const json = !action ? { user_info: { auth: 1 } } :
          action.endsWith("_categories") ? categories :
          action === "get_live_streams" || action === "get_vod_streams" ? rows :
          action === "get_series" && scroll ? rows.slice(0, 40).map(row =>
            ({ ...row, series_id: row.stream_id, cover: row.stream_icon })) :
          action === "get_short_epg" ? { epg_listings: [] } : [];
        return route.fulfill({ headers, json });
      }
      return route.fulfill({ status: 404, headers });
    });
    await page.addInitScript(({ layout, profile, home }) => {
      localStorage.setItem("dado.tv.v1", JSON.stringify({
        version: 1, profiles: [profile], activeProfile: profile.id, favorites: home?.favorites || {}, history: home?.history || {},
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
    }, { layout, profile, home: scroll ? homeFixture : null });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    await cdp.send("Performance.enable");
    const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics"))
      .metrics.map(({ name, value }) => [name, value]));
    if (process.env.DADO_MEASURE_INSTANT) await page.emulateMedia({ reducedMotion: "reduce" });
    const enter = (key) => page.locator(
      `:is(.navigation, .classic-dashboard) [data-focus-key="${key}"]`).first().click();
    const results = {};
    if (quality) {
      try {
        const run = await benchmark(page,cdp,origin);
        if (errors.length) throw Error(errors.join(", "));
        return run;
      } catch (error) {
        console.error(errors,await page.evaluate(()=>document.body.innerText.slice(0,200)));
        throw error;
      }
    }
    for (const [view, selector, horizontal] of [
      ["home", layout === "classic" ? ".classic-primary button" : ".home-primary .card-rail button", true],
      ["live", ".channel-list button.channel", false],
      ["vod", ".catalog-title-list button.catalog-poster", false],
      ["settings", ".settings-sections button", false],
    ]) {
      if (!views.has(view)) continue;
      if (scroll && layout === "classic" && view !== "home") continue;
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
      if (scroll) {
        if (layout === "modern" && view === "home") {
          await page.locator(".home-primary .home-section").nth(5).waitFor();
          await page.locator(".home-favorites .favorite-programs button").nth(9).waitFor();
        }
        results[view] = await measureScrollView(page, layout, view);
        continue;
      }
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
  const browser = await chromium.launch({ executablePath: process.env.DADO_MEASURE_BROWSER, channel:process.env.DADO_BROWSER_CHANNEL });
  try {
    const posters = scroll ? await makePosters(browser) : null;
    for (const path of paths.length ? paths : ["dist"]) {
      directory = resolve(path);
      for (const throttle of rates) {
        if (quality) {
          const runs = [];
          for(let n=0;n<5;n++){
            const result = await measure(browser,"modern",origin,throttle,null);
            runs.push(result);
            console.log("run",n+1,JSON.stringify(result));
          }
          console.log("median",JSON.stringify(Object.fromEntries(Object.keys(runs[0]).map(k =>
            [k,percentile(runs.map(r=>r[k]),.5)]))));
          continue;
        }
        console.log(JSON.stringify({ path, throttle, classic: await measure(browser, "classic", origin, throttle, posters),
          modern: await measure(browser, "modern", origin, throttle, posters) }));
      }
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
