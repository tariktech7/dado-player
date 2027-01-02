import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Provider } from "./api";
import { channelIndex, condense, eventRow, guideGroups, planEntries, preparePlan, sportChannel, sportEventSteps, type Fixture, type GuideEntry, type SportEvent } from "./sport";
import { itemKey, type Category, type Epg, type Item } from "./types";

const GUIDE_MS = 30 * 60_000, FRESH_MS = 10 * 60_000, LOADERS = 6, REDRAW_MS = 4000, REST_MS = 700, CHANNELS_AT_ONCE = 1200, SLICE_MS = 16;
interface Stored { rows: Epg[]; at: number }
/** What the channel list alone says. */
interface Listed { channels: Item[]; categories: Category[]; at: number; groups: Item[][]; named: GuideEntry[]; index: Map<string, Item[]> }
interface View { listed: Listed; plan: Fixture[]; changes: number; made: number; events: SportEvent[]; rows: Map<string, Epg[]>; at: number; until: number; filled: number }
interface Store { guides: Map<string, Stored>; asked: Map<string, Promise<void>>; changes: number; listed?: Listed; view?: View }
/** Lives as long as the signed-in profile, so coming back asks nobody and compares nothing again. */
const stores = new WeakMap<Provider, Store>();
const guideKey = (group: Item[]) => group[0].epgId ? `epg:${group[0].epgId}` : itemKey(group[0]);
const NO_EVENTS: SportEvent[] = [], NO_ROWS = new Map<string, Epg[]>(), NO_INDEX = new Map<string, Item[]>();

let keyAt = 0;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Lets keys and frames through. A timer would wait at least four milliseconds each time. */
const turns: (() => void)[] = [], gate = new MessageChannel();
gate.port1.onmessage = () => turns.shift()?.();
const turn = () => new Promise<void>((resolve) => { turns.push(resolve); gate.port2.postMessage(0); });
/** New matches push others away. Not while somebody moves through them. */
async function rested() {
  while (Date.now() - keyAt < REST_MS) await pause(100);
}
/** What the viewer waits for. Programmes of further channels are read after it. */
let urgent = 0;
/** Comparing thousands of programmes stops a TV for seconds. In slices the remote always gets through. */
async function sliced<T>(steps: Generator<void, T>, stopped: () => boolean): Promise<T | undefined> {
  urgent++;
  try { return await slices(steps, stopped); } finally { urgent--; }
}
async function slices<T>(steps: Generator<void, T>, stopped: () => boolean, patient = false): Promise<T | undefined> {
  while (patient && urgent) await pause(50);
  for (let since = Date.now(); ;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (Date.now() - since < SLICE_MS) continue;
    await turn();
    while (patient && urgent) await pause(50);
    if (stopped()) return undefined;
    since = Date.now();
  }
}

function* listSteps(channels: Item[], categories: Category[], m3u: boolean): Generator<void, Listed> {
  const names = new Map(categories.map((category) => [category.id, category.name])), now = Date.now() / 1000;
  // Sports channels first. General channels show matches too.
  const sports: Item[] = [], rest: Item[] = [], named: GuideEntry[] = [];
  for (const channel of channels) {
    const category = names.get(channel.category) || "";
    if (sportChannel(channel.name, category)) sports.push(channel); else if (channel.epgId) rest.push(channel);
    // Channels named after a match need no request at all.
    const row = eventRow(channel.name, category, now);
    if (row && row.end > now) named.push({ channel, rows: [row] });
    yield;
  }
  // Channels without a guide entry answer nothing where others have one.
  const listed = sports.filter((channel) => channel.epgId), index = yield* channelIndex(channels);
  return { channels, categories, at: Date.now(), groups: guideGroups((listed.length || m3u ? listed : sports).concat(rest)), named, index };
}
function* viewSteps(store: Store, listed: Listed, plan: Fixture[]): Generator<void, View> {
  const changes = store.changes, now = Date.now() / 1000;
  yield* preparePlan(plan);
  const dated = new Set(listed.named.map((entry) => entry.channel.id));
  const entries = listed.named.concat(yield* planEntries(listed.channels.filter((channel) => !dated.has(channel.id)), plan, now));
  let at = 0, until = 0, filled = 0;
  for (const group of listed.groups) {
    const found = store.guides.get(guideKey(group));
    if (!found) continue;
    at = Math.min(at || found.at, found.at);
    if (found.rows.length) filled++;
    for (const row of found.rows) until = Math.max(until, row.end);
    for (const channel of group) entries.push({ channel, rows: found.rows });
    yield;
  }
  const events = yield* sportEventSteps(entries, now, plan);
  return { listed, plan, changes, made: Date.now(), events, rows: new Map(entries.map((entry) => [entry.channel.id, entry.rows])), at, until, filled };
}

/** The matches of the active profile. They are compared again only when there is something new. */
export function useGuide(provider: Provider | null, given: Item[], categories: Category[], active: boolean, plan: Fixture[]) {
  const m3u = provider?.profile.kind === "M3u";
  let store = provider ? stores.get(provider) : undefined;
  if (provider && !store) stores.set(provider, store = { guides: new Map(), asked: new Map(), changes: 0 });
  // The same channels may come in a new array.
  const channels = useMemo(() => {
    const old = store?.listed?.channels;
    return old && old.length === given.length && old.every((channel, i) => channel === given[i]) ? old : given;
  }, [store, given]);
  const [, draw] = useState(0), [limit, setLimit] = useState(CHANNELS_AT_ONCE), [attempt, setAttempt] = useState(0), [version, setVersion] = useState(0),
    [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const redraw = () => draw((old) => old + 1);
  // A list that changed may hide channels that were shown before.
  const listed = store?.listed?.channels === channels && store.listed.categories === categories ? store.listed : undefined;
  const view = listed && store?.view?.listed.channels === channels ? store.view : undefined;
  // The guide of a playlist is one file. Other providers answer channel by channel.
  const groups = listed?.groups, wanted = !groups ? 0 : m3u ? groups.length : Math.min(limit, groups.length);
  const available = !m3u || !!provider?.profile.epgUrl;
  useEffect(() => {
    const key = () => { keyAt = Date.now(); };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, []);
  useEffect(() => {
    if (!store || !active || (listed && Date.now() - listed.at < GUIDE_MS)) return;
    const own = store;
    let stopped = false;
    void sliced(listSteps(channels, categories, m3u), () => stopped).then((made) => { if (made && !stopped) { own.listed = made; redraw(); } });
    return () => { stopped = true; };
  }, [store, channels, categories, active]);
  useEffect(() => {
    if (!provider || !store || !groups || !active || !available) return;
    const own = store;
    const open = groups.slice(0, wanted).filter((group) => !(Date.now() - (own.guides.get(guideKey(group))?.at || 0) < GUIDE_MS));
    if (!open.length) { setState("ready"); return; }
    setState("loading");
    let stopped = false, failures = 0, shown = Date.now();
    /** Who leaves while a channel answers finds the answer on coming back. */
    const ask = (group: Item[]) => {
      const key = guideKey(group), running = own.asked.get(key);
      if (running) return running;
      const asked = provider.programme(group[0])
        .then((rows) => slices(condense(rows, group.map((channel) => channel.name), Date.now() / 1000), () => false, true))
        .then((rows) => { own.guides.set(key, { rows: rows!, at: Date.now() }); own.changes++; });
      own.asked.set(key, asked);
      const done = () => { own.asked.delete(key); };
      asked.then(done, done);
      return asked;
    };
    const worker = async () => {
      for (let group = open.shift(); group && !stopped; group = open.shift()) {
        await rested();
        if (stopped) return;
        try {
          await ask(group);
          if (stopped) return;
          failures = 0;
        } catch {
          if (stopped) return;
          // A provider that keeps failing is left alone until the viewer asks again.
          if (++failures >= LOADERS) { stopped = true; setState("error"); return; }
        }
        if (Date.now() - shown > REDRAW_MS) { shown = Date.now(); setVersion((old) => old + 1); }
      }
    };
    void Promise.all(Array.from({ length: m3u ? 1 : LOADERS }, worker)).then(rested).then(() => {
      if (stopped) return;
      setVersion((old) => old + 1);
      setState("ready");
    });
    return () => { stopped = true; };
  }, [provider, groups, wanted, active, attempt]);
  // One comparison at a time. What arrives meanwhile is taken up by the next one.
  const job = useRef({ busy: false, again: false, open: true, run: () => {} });
  job.current.run = () => {
    const { current } = job;
    if (!store || !listed || !active) return;
    if (current.busy) { current.again = true; return; }
    if (view && view.listed === listed && view.plan === plan && view.changes === store.changes && Date.now() - view.made < FRESH_MS) return;
    const own = store;
    current.busy = true;
    void sliced(viewSteps(own, listed, plan), () => !current.open).then(async (made) => {
      if (made && own.view) await rested();
      current.busy = false;
      if (!current.open) return;
      if (made) { own.view = made; redraw(); }
      if (current.again) { current.again = false; setVersion((old) => old + 1); }
    });
  };
  useEffect(() => job.current.run(), [store, listed, plan, active, version]);
  useEffect(() => {
    const { current } = job;
    current.open = true;
    const timer = setInterval(() => current.run(), FRESH_MS);
    return () => { current.open = false; clearInterval(timer); };
  }, []);
  // "Nothing found" is only true once everything has been compared.
  const settled = state !== "ready" || (view && view.changes === store!.changes) ? state : "loading" as const;
  return { events: view?.events || NO_EVENTS, rows: view?.rows || NO_ROWS, index: listed?.index || NO_INDEX, at: view?.at || 0, until: view?.until || 0, filled: view?.filled || 0,
    state: available ? settled : "missing" as const, named: listed?.named.length || 0, channels: groups?.length || 0, listed: !!listed, searched: wanted,
    more: () => setLimit((old) => old + CHANNELS_AT_ONCE), retry: () => setAttempt((old) => old + 1) };
}
