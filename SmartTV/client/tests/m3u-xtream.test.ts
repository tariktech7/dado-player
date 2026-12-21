import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Provider,
  parseM3u,
  parseM3uWithEpisodes,
  parseXtreamFromM3uUrl,
  extractXtreamIdFromUrl,
  remapXtreamItems,
  playlistLockPairs,
} from "../src/api";
import { ParentalControls, lockKey } from "../src/parental";
import { defaults } from "../src/store";
import type { Profile, Item } from "../src/types";

const baseM3u = (m3uUrl: string): Profile => ({
  id: "p-m3u",
  name: "Mein Anbieter",
  kind: "M3u",
  host: "",
  username: "",
  password: "",
  m3uUrl,
  epgUrl: "",
});

test("parseXtreamFromM3uUrl detects Xtream get.php links in any parameter order with port and subpath", () => {
  assert.deepEqual(
    parseXtreamFromM3uUrl("https://srv.example:8443/iptv/get.php?password=pw%21&username=alice&type=m3u_plus"),
    { host: "https://srv.example:8443/iptv", username: "alice", password: "pw!" },
  );
  assert.deepEqual(
    parseXtreamFromM3uUrl("http://host.example/get.php?username=bob&password=secret"),
    { host: "http://host.example", username: "bob", password: "secret" },
  );
  assert.equal(parseXtreamFromM3uUrl("https://srv.example/playlist.m3u?username=u&password=p"), null);
  assert.equal(parseXtreamFromM3uUrl("https://srv.example/get.php?username=u"), null);
  assert.equal(parseXtreamFromM3uUrl("not-a-url"), null);
});

test("extractXtreamIdFromUrl and remapXtreamItems map safely without mis-mapping", () => {
  assert.deepEqual(extractXtreamIdFromUrl("http://srv/live/u/p/123.ts", "u", "p"), { kindHint: "live", id: "123" });
  assert.deepEqual(extractXtreamIdFromUrl("http://srv/u/p/123", "u", "p"), { kindHint: undefined, id: "123" });
  assert.deepEqual(extractXtreamIdFromUrl("http://srv/movie/u/p/456.mkv", "u", "p"), { kindHint: "vod", id: "456" });
  assert.deepEqual(extractXtreamIdFromUrl("http://srv/series/u/p/789.mp4", "u", "p"), { kindHint: "series", id: "789" });
  assert.equal(extractXtreamIdFromUrl("http://srv/live/other/p/123.ts", "u", "p"), null);

  const mk = (overrides: Partial<Item>): Item => ({
    id: "m3u-1", kind: "live", name: "Test", category: "G", logo: "", url: "", ...overrides,
  });
  const catalog = {
    live: [mk({ id: "123", kind: "live", url: "http://srv/live/u/p/123.m3u8" })],
    vod: [mk({ id: "456", kind: "vod", url: "http://srv/movie/u/p/456.mkv" }), mk({ id: "999", kind: "vod" })],
    series: [mk({ id: "999", kind: "series" })],
    categories: { live: [], vod: [], series: [] },
    issues: [],
  };
  const oldItems: Item[] = [
    mk({ id: "m3u-a", kind: "live", url: "http://srv/live/u/p/123.ts" }),
    mk({ id: "m3u-b", kind: "live", url: "http://srv/movie/u/p/456.mkv" }),
    mk({ id: "m3u-c", kind: "live", url: "http://srv/u/p/999" }), // ambiguous across vod & series
    mk({ id: "m3u-d", kind: "live", url: "http://other/stream.m3u8" }),
  ];
  const mapped = remapXtreamItems(oldItems, catalog, "u", "p");
  assert.equal(mapped.get("live:m3u-a")?.id, "123");
  assert.equal(mapped.get("live:m3u-b")?.kind, "vod");
  assert.equal(mapped.get("live:m3u-b")?.id, "456");
  assert.equal(mapped.has("live:m3u-c"), false);
  assert.equal(mapped.has("live:m3u-d"), false);
});

test("Provider upgrades Xtream-shaped M3U links permanently and keeps id and name", async () => {
  const calls: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    const action = url.searchParams.get("action");
    if (url.pathname.endsWith("/player_api.php")) {
      const json = !action ? { user_info: { auth: 1 } }
        : action.endsWith("_categories") ? [{ category_id: "1", category_name: "Cat" }]
        : action === "get_live_streams" ? [{ stream_id: 10, name: "Das Erste", category_id: "1" }]
        : action === "get_vod_streams" ? [{ stream_id: 20, name: "Film 1", category_id: "1", container_extension: "mkv" }]
        : [{ series_id: 30, name: "Serie 1", category_id: "1" }];
      return new Response(JSON.stringify(json), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };
  const provider = new Provider(
    baseM3u("https://srv.example:8080/get.php?password=secret&username=alice"),
    defaults,
    fakeFetch,
  );
  const catalog = await provider.catalog();
  assert.equal(catalog.live.length, 1);
  assert.equal(catalog.vod.length, 1);
  assert.equal(catalog.series.length, 1);
  assert.equal(provider.upgradedProfile?.id, "p-m3u");
  assert.equal(provider.upgradedProfile?.name, "Mein Anbieter");
  assert.equal(provider.upgradedProfile?.kind, "Xtream");
  assert.equal(provider.upgradedProfile?.host, "https://srv.example:8080");
  assert.equal(provider.upgradedProfile?.m3uUrl, "");
  assert.ok(calls.every((c) => !c.includes("get.php")));
});

test("Provider falls back to M3U playlist when Xtream API fails", async () => {
  const playlist = "#EXTM3U\n#EXTINF:-1 group-title=\"News\",ARD\nhttps://cdn.example/ard.m3u8\n";
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/player_api.php")) return new Response("fail", { status: 500 });
    return new Response(playlist, { status: 200 });
  };
  const provider = new Provider(
    baseM3u("https://srv.example/get.php?username=alice&password=secret"),
    defaults,
    fakeFetch,
  );
  const catalog = await provider.catalog();
  assert.equal(provider.upgradedProfile, null);
  assert.equal(catalog.live.length, 1);
  assert.equal(catalog.live[0].name, "ARD");
});

test("parseM3uWithEpisodes classifies movies and series locally and preserves live channel IDs", async () => {
  const m3u = [
    "#EXTM3U",
    '#EXTINF:-1 group-title="TV",Sender Eins',
    "https://cdn.example/live/eins.m3u8",
    '#EXTINF:-1 group-title="Kino",Großer Film',
    "https://cdn.example/movie/gross.mkv",
    '#EXTINF:-1 group-title="Kino",Clip',
    "https://cdn.example/files/clip.mp4",
    '#EXTINF:-1 group-title="Serien",Dark S01E02',
    "https://cdn.example/series/dark-1-2.mkv",
    '#EXTINF:-1 group-title="Serien",Dark S01E01',
    "https://cdn.example/series/dark-1-1.mkv",
  ].join("\n");
  const { catalog, episodes } = parseM3uWithEpisodes(m3u);
  assert.equal(catalog.live.length, 1);
  assert.equal(catalog.live[0].id, parseM3u("#EXTM3U\n#EXTINF:-1,Sender Eins\nhttps://cdn.example/live/eins.m3u8").live[0].id);
  assert.equal(catalog.vod.length, 2);
  assert.equal(catalog.categories.vod[0].name, "Kino");
  assert.equal(catalog.series.length, 1);
  assert.equal(catalog.series[0].name, "Dark");
  const eps = episodes.get(catalog.series[0].id) || [];
  assert.equal(eps.length, 2);
  assert.equal(eps[0].episode, 1);
  assert.equal(eps[1].episode, 2);

  // Provider.episodes returns local M3U episodes without any fetch call.
  const provider = new Provider(baseM3u("https://cdn.example/list.m3u"), defaults, async (input) => {
    if (String(input).includes("list.m3u")) return new Response(m3u, { status: 200 });
    throw new Error("unexpected network call");
  });
  const loaded = await provider.catalog();
  const loadedEps = await provider.episodes(loaded.series[0]);
  assert.equal(loadedEps.length, 2);
});

test("Provider reports non-array JSON replies as honest errors without leaking secrets", async () => {
  const fakeFetch: typeof fetch = async (input) => {
    const action = new URL(String(input)).searchParams.get("action");
    if (!action) return new Response(JSON.stringify({ user_info: { auth: 1 } }));
    if (action === "get_vod_streams") return new Response(JSON.stringify({ user_info: { auth: 1 } }));
    if (action === "get_series") return new Response(JSON.stringify(false));
    if (action === "get_live_streams") return new Response(JSON.stringify({ error: "Rate limit for https://secret.example/u/p" }));
    return new Response(JSON.stringify([]));
  };
  const provider = new Provider(
    { id: "x", name: "X", kind: "Xtream", host: "https://srv.example", username: "topsecret", password: "pwvalue", m3uUrl: "", epgUrl: "" },
    defaults,
    fakeFetch,
  );
  const catalog = await provider.catalog();
  assert.equal(catalog.issues.length, 3);
  const joined = catalog.issues.join("\n");
  assert.match(joined, /vod:.*Kontodaten|account data/i);
  assert.match(joined, /series:.*false/i);
  assert.match(joined, /live:.*Rate limit/i);
  assert.ok(!joined.includes("topsecret"));
  assert.ok(!joined.includes("pwvalue"));
  assert.ok(!joined.includes("secret.example"));
});

test("Provider retries empty vod list once and falls back per category with max 2 concurrent requests", async () => {
  let vodBulkCalls = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const action = url.searchParams.get("action");
    const cat = url.searchParams.get("category_id");
    if (!action) return new Response(JSON.stringify({ user_info: { auth: 1 } }));
    if (action === "get_vod_categories") {
      return new Response(JSON.stringify([
        { category_id: "1", category_name: "A" },
        { category_id: "2", category_name: "B" },
        { category_id: "3", category_name: "C" },
      ]));
    }
    if (action === "get_vod_streams" && !cat) {
      vodBulkCalls++;
      return new Response(JSON.stringify([]));
    }
    if (action === "get_vod_streams" && cat) {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;
      return new Response(JSON.stringify([
        { stream_id: Number(cat) * 10, name: `Film ${cat}`, category_id: cat },
        { stream_id: 999, name: "Dup", category_id: cat },
      ]));
    }
    return new Response(JSON.stringify([]));
  };
  const provider = new Provider(
    { id: "x", name: "X", kind: "Xtream", host: "https://srv.example", username: "u", password: "p", m3uUrl: "", epgUrl: "" },
    defaults,
    fakeFetch,
  );
  const catalog = await provider.catalog();
  assert.equal(vodBulkCalls, 2);
  assert.ok(maxInFlight <= 2);
  assert.equal(catalog.vod.length, 4); // 10, 20, 30 + deduplicated 999
});

test("an episode address is never mapped to a series with the same number", () => {
  const item = (o: Partial<Item>): Item => ({ id: "1", kind: "live", name: "T", category: "G", logo: "", url: "", ...o });
  const catalog = { live: [], vod: [], series: [item({ id: "789", kind: "series" })], categories: { live: [], vod: [], series: [] }, issues: [] };
  const old = item({ id: "m3u-x", url: "http://srv/series/u/p/789.mkv" });
  assert.equal(remapXtreamItems([old], catalog, "u", "p").size, 0);
});

test("parental locks follow playlist entries that are no favorites", () => {
  const playlist = parseM3uWithEpisodes([
    "#EXTM3U",
    "#EXTINF:-1,Sender", "http://srv/live/u/p/1.ts",
    "#EXTINF:-1,Film", "http://srv/movie/u/p/2.mkv",
    "#EXTINF:-1,Serie S01E01", "http://srv/series/u/p/3.mkv",
  ].join("\n"));
  const entries = [playlist.catalog.live[0], playlist.catalog.vod[0], [...playlist.episodes.values()][0][0]];
  const legacy = parseM3u("#EXTM3U\n#EXTINF:-1,Sender\nhttp://srv/live/u/p/1.ts").live[0];
  const old = playlistLockPairs(playlist).map(([before]) => before);
  assert.equal(entries[0].id, legacy.id);
  let stored = "";
  const controls = (blocked: string[]) => {
    stored = JSON.stringify({ salt: [], hash: Array(32).fill(1), blocked });
    return new ParentalControls({ getItem: () => stored, setItem: (_key, value) => { stored = value; } });
  };
  // Plain playlist: what used to be a channel is a movie or an episode now.
  const plain = controls(old.map((entry) => lockKey("p", entry)));
  assert.equal(plain.playlistLocks("p").length, 2);
  plain.remapLocks("p", playlistLockPairs(playlist));
  assert.ok(plain.locked("p", entries[1]) && plain.locked("p", entries[2]));
  // Switch to Xtream: channel and movie move, the episode lock stays uncovered.
  const xtream = { live: [{ ...entries[0], id: "1" }], vod: [{ ...entries[1], id: "2" }], series: [], categories: { live: [], vod: [], series: [] }, issues: [] };
  const pairs = playlistLockPairs(playlist, { catalog: xtream, username: "u", password: "p" });
  const upgraded = controls([lockKey("p", entries[0]), lockKey("p", old[0])]);
  const covered = new Set(pairs.map(([before]) => lockKey("p", before)));
  assert.ok(upgraded.playlistLocks("p").every((key) => covered.has(key)));
  assert.equal(covered.has(lockKey("p", old[1])), false);
  upgraded.remapLocks("p", pairs);
  assert.ok(upgraded.locked("p", xtream.live[0]) && upgraded.locked("p", xtream.vod[0]));
});
