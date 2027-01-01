import assert from "node:assert/strict";
import test from "node:test";
import { cinemaRows, charted, facts, featuredItem, recentItems, searchCatalog, sizedArt, titleParts, topRated } from "../src/cinema-data";
import { titleInfo } from "../src/api";
import type { Catalog, Item } from "../src/types";

const film = (id: number, extra: Partial<Item> = {}): Item => ({
  id: String(id), kind: "vod", name: `Film ${id}`, category: "1", logo: `https://art.invalid/${id}.jpg`, url: "", added: id, ...extra,
});
const show = (id: number, extra: Partial<Item> = {}): Item => ({ ...film(id, extra), kind: "series", name: extra.name || `Serie ${id}` });
const library = (vod: Item[], series: Item[] = [], live: Item[] = []): Catalog => ({
  live, vod, series,
  categories: { live: [], vod: [{ id: "1", name: "Action" }, { id: "2", name: "XXX Adults" }], series: [{ id: "1", name: "Krimi" }] },
} as unknown as Catalog);
const none = () => false;

test("provider names split into a clean title and separate facts", () => {
  assert.deepEqual(titleParts("DE - Der lange Weg (2024) 4K"), { title: "Der lange Weg", year: "2024", quality: "4K" });
  assert.deepEqual(titleParts("|TR| Şehir [2019]"), { title: "Şehir", year: "2019", quality: "" });
  assert.equal(titleParts("[DE] Nordlicht").title, "Nordlicht");
  assert.deepEqual(titleParts("(DE-) Nordlicht - 2026"), { title: "Nordlicht", year: "2026", quality: "" });
  assert.equal(titleParts("Blade Runner - 2049").title, "Blade Runner - 2049");
  // Real titles survive: leading capitals without a separator, years in the title, only a tag.
  assert.equal(titleParts("UP Oben").title, "UP Oben");
  assert.equal(titleParts("Blade Runner 2049").title, "Blade Runner 2049");
  assert.equal(titleParts("X-Men").title, "X-Men");
  assert.equal(titleParts("4K").title, "4K");
});

test("the newest titles come first and a playlist without dates keeps its own order", () => {
  const items = Array.from({ length: 5000 }, (_, i) => film(i + 1, { added: (i * 7919) % 5000 + 1 }));
  const expected = [...items].sort((a, b) => b.added! - a.added!).slice(0, 40).map((item) => item.id);
  assert.deepEqual(recentItems(items, 40, none).map((item) => item.id), expected);
  const undated = [film(3, { added: undefined }), film(1, { added: undefined })];
  assert.deepEqual(recentItems(undated, 40, none).map((item) => item.id), ["3", "1"]);
});

test("the ranking has ten different rated titles or does not exist", () => {
  const items = Array.from({ length: 30 }, (_, i) => film(i + 1, { rating: (i % 10) + 1, name: i > 27 ? "Film 10" : `Film ${i + 1}` }));
  const top = topRated(items, none);
  assert.equal(top.length, 10);
  assert.equal(new Set(top.map((item) => item.name)).size, 10);
  for (let i = 1; i < 10; i++) assert.ok(top[i - 1].rating! >= top[i].rating!);
  assert.deepEqual(topRated(items.slice(0, 9), none), []);
  // Some panels rate out of 100 or send nonsense. Those titles stay out.
  assert.deepEqual(topRated(items.map((item) => ({ ...item, rating: 77 })), none), []);
});

test("adult and locked titles never reach the stage, the ranking or the news", () => {
  const items = [...Array.from({ length: 20 }, (_, i) => film(i + 1, { rating: 7 })),
    film(900, { category: "2", rating: 10 }), film(901, { rating: 10 })];
  const catalog = library(items), locked = (item: Item) => item.id === "901";
  for (let day = 0; day < 60; day++) assert.ok(!["900", "901"].includes(featuredItem("home", catalog, locked, day)!.id));
  const home = cinemaRows({ page: "home", catalog, history: [], favorites: [], liveFavorites: [], locked });
  for (const id of ["top-vod", "new-vod"])
    assert.ok(!home.find((row) => row.id === id)!.items.some((item) => ["900", "901"].includes(item.id)), id);
  assert.ok(!home.some((row) => row.id === "vod:2"));
  // The page of the films still lists every category the provider sells.
  assert.ok(cinemaRows({ page: "vod", catalog, history: [], favorites: [], liveFavorites: [], locked }).some((row) => row.id === "vod:2"));
});

test("rows follow the page, skip empty ones and cut long categories", () => {
  const catalog = library(Array.from({ length: 100 }, (_, i) => film(i + 1)), [show(1)], [{ ...film(5), kind: "live" }]);
  const watched = { item: film(4), position: 100, duration: 1000, at: 1 };
  const home = cinemaRows({ page: "home", catalog, history: [watched], favorites: [], liveFavorites: [] });
  assert.deepEqual(home.map((row) => row.id), ["continue", "live", "new-vod", "new-series", "vod:1", "series:1"]);
  assert.equal(home[0].play, true);
  const films = cinemaRows({ page: "vod", catalog, history: [watched], favorites: [], liveFavorites: [] });
  assert.deepEqual(films.map((row) => row.id), ["continue", "new-vod", "vod:1"]);
  assert.equal(films[2].items.length, 40);
  assert.equal(films[2].more, "1");
  assert.deepEqual(cinemaRows({ page: "series", catalog, history: [watched], favorites: [], liveFavorites: [] }).map((row) => row.id), ["new-series", "series:1"]);
});

test("search finds words with accents from the plain key grid", () => {
  const items = ["Hallo Köln", "Der Sommer", "Şehir Işıkları", "Ein Kommissar", "Sommerhaus"].map((name, i) => film(i + 1, { name }));
  const names = (query: string) => searchCatalog(items, query).map((item) => item.name);
  assert.deepEqual(names("koln"), ["Hallo Köln"]);
  assert.deepEqual(names("sehir isik"), ["Şehir Işıkları"]);
  assert.deepEqual(names("KÖLN"), ["Hallo Köln"]);
  assert.deepEqual(names("somm"), ["Der Sommer", "Sommerhaus"]);
  assert.deepEqual(names("mm"), ["Der Sommer", "Ein Kommissar", "Sommerhaus"]);
  assert.deepEqual(names("  "), []);
});

test("title facts survive the different answers of the panels", () => {
  const full = titleInfo({ releasedate: "2024-05-01", genre: "Drama / Thriller, Krimi", duration_secs: 6120, rating: "7.84", plot: " Text ",
    backdrop_path: ["https://image.tmdb.org/t/p/original/a.jpg"] });
  assert.deepEqual(full, { year: "2024", genre: "Drama, Thriller", minutes: 102, rating: 7.84, plot: "Text", backdrop: "https://image.tmdb.org/t/p/w1280/a.jpg", cast: [], trailer: "", tmdb: "" });
  assert.equal(titleInfo({ duration: "01:42:30" }).minutes, 102);
  assert.equal(titleInfo({ episode_run_time: "45" }).minutes, 45);
  assert.equal(titleInfo({ backdrop_path: "https://art.invalid/b.jpg" }).backdrop, "https://art.invalid/b.jpg");
  assert.deepEqual(titleInfo({ cast: "Ada Beispiel, Bo Muster , Ada Beispiel,", actors: "Niemand" }).cast,
    [{ name: "Ada Beispiel", role: "", photo: "" }, { name: "Bo Muster", role: "", photo: "" }]);
  assert.deepEqual(titleInfo({ cast: [], actors: [{ name: "Ada", character: "Cellistin", profile_path: "https://art.invalid/a.jpg" }, { name: "Bo", image: "/b.jpg" }] }).cast,
    [{ name: "Ada", role: "Cellistin", photo: "https://art.invalid/a.jpg" }, { name: "Bo", role: "", photo: "" }]);
  assert.equal(titleInfo({ cast: Array.from({ length: 60 }, (_, i) => `Person ${i}`) }).cast.length, 20);
  assert.equal(titleInfo({ youtube_trailer: "abcdefghijk", tmdb_id: 872585 }).trailer, "");
  for (const [raw, number] of [[872585, "872585"], ["872585", "872585"], ["0", ""], ["12 OR 1", ""], ["", ""]]) assert.equal(titleInfo({ tmdb_id: raw }).tmdb, number);
  for (const empty of [undefined, null, [], "", {}, { backdrop_path: [], rating: "N/A", duration: "" }])
    assert.deepEqual(titleInfo(empty), { year: "", genre: "", minutes: 0, rating: 0, plot: "", backdrop: "", cast: [], trailer: "", tmdb: "" });
  assert.deepEqual(facts(film(1, { name: "Film (2020) 4K", rating: 66 })), ["2020", "4K"]);
  assert.equal(sizedArt("https://art.invalid/p/original/a.jpg", 342), "https://art.invalid/p/original/a.jpg");
});

test("IMDb lists keep their order, skip what the provider lacks and prefer the own language", () => {
  const chart = [["Erste", "First"], ["Zweite"], ["Dritte"], ["Cosmos"], ["Fünfte"], ["Fehlt"]].map((names) => ({ year: 2014, names }));
  const list = ["(DE-) Fünfte", "(TR-) First", "(DE-) Erste (2014)", "(DE-) Cosmos - 1980", "(DE-) Cosmos - 2014", "Zweite (2020)", "Dritte", "Anderes"]
    .map((name, at) => ({ id: String(at + 1), kind: "series", name, category: "1", logo: "https://art.invalid/a.jpg", url: "" }) as any);
  assert.deepEqual(charted(list, chart, () => false, "de").map(({ id }) => id), ["3", "6", "7", "5", "1"]);
  assert.deepEqual(charted(list.slice(0, 4), chart, () => false, "de"), []);
});
