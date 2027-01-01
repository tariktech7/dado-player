import { useEffect, useRef } from "preact/hooks";
import { hostUrl } from "./api";
import { syncRequest } from "./connect";
import type { Catalog, FollowedTeam, Item, Profile, Saved } from "./types";
import policy from "../../../shared/product-policy.json" with { type: "json" };

type Value = boolean | { position: number; duration: number } | Pick<FollowedTeam, "name" | "sport" | "variant"> | string[] | null;
type Entry = { key: string; kind: "favorite" | "history" | "sport"; at: number; value: Value };
type Entries = Record<string, Entry>;
type Scope = { cursor: number; local: Entries; outgoing: Entries; deferred: Entries; tracksHistory: boolean; sport?: boolean };
type Reply = { group: string; cursor: number; more: boolean; entries: Entry[] };
type Intent = "open" | "page" | "checkpoint" | "handoff";
type Result = { status?: number; reset?: number; inactive?: boolean };
const slot = (entry: Entry) => entry.kind + "/" + entry.key;
const changeLimit = 48;
const syncPrefix = "dado.sync.scope.v1/";

async function hash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function profileHash(profile: Profile) {
  const parts = profile.kind === "Xtream"
    ? ["xtream", hostUrl(profile.host), profile.username.trim()]
    : ["m3u", new URL(profile.m3uUrl).href];
  return hash(JSON.stringify(parts));
}

async function identity(item: Item, profile: Profile) {
  if (profile.kind === "M3u") return item.url ? "m3u:" + await hash(new URL(item.url).href) : null;
  const key = item.kind === "episode" ? `ep:${item.seriesId}:${item.id}` : `${item.kind}:${item.id}`;
  return /^(?:(?:live|vod|series):\d{1,15}|ep:\d{1,15}:\d{1,15})$/.test(key) ? key : null;
}

async function snapshot(saved: Saved, profile: Profile): Promise<Entries> {
  const entries: Entries = {};
  const favorites = saved.favorites[profile.id] || [];
  const history = saved.settings.watchHistory ? saved.history[profile.id] || [] : [];
  await Promise.all(favorites.map(async item => {
    const key = await identity(item, profile).catch(() => null);
    if (key) entries["favorite/" + key] = { key, kind:"favorite", at:1, value:true };
  }));
  await Promise.all(history.map(async row => {
    const key = await identity(row.item, profile).catch(() => null);
    if (key && row.item.kind !== "live" && row.position > 0) entries["history/" + key] = {
      key, kind:"history", at:row.at,
      value: { position:Math.floor(row.position), duration:Math.max(0, Math.floor(row.duration || 0)) },
    };
  }));
  const sport = (key: string, value: Value) => { entries["sport/" + key] = { key, kind: "sport", at: 1, value }; };
  for (const { id, name, sport: kind, variant } of saved.sportTeams?.[profile.id] || [])
    sport("team:" + id, { name, ...(kind && { sport: kind }), ...(variant && { variant }) });
  const leagues = saved.sportLeagues?.[profile.id];
  if (leagues) sport("leagues", leagues);
  return entries;
}

function capture(state: Scope, local: Entries) {
  for (const [id, entry] of Object.entries(local)) {
    const old = state.local[id];
    if (!old || JSON.stringify(old.value) !== JSON.stringify(entry.value))
      state.outgoing[id] = { ...entry, at: old || (state.cursor && (entry.kind !== "sport" || state.sport)) ? Date.now() : entry.at };
  }
  for (const [id, old] of Object.entries(state.local)) {
    if (!local[id] && old.kind !== "history")
      state.outgoing[id] = { ...old, at:Date.now(), value:false };
  }
  state.local = local;
  // A device paired before teams and leagues were shared reads the group once from the start.
  if (!state.sport) { state.sport = true; state.cursor = 0; }
}

type Context = {
  saved: Saved;
  catalog: Catalog;
  episodes: (series: Item) => Promise<Item[]>;
  save: (saved: Saved) => void;
};

async function resolveItems(profile: Profile, ctx: Context, pending: Entries) {
  const items = new Map<string, Item>();
  const catalogItems = [...ctx.catalog.live, ...ctx.catalog.vod, ...ctx.catalog.series];
  const savedItems = [...(ctx.saved.favorites[profile.id] || []), ...(ctx.saved.history[profile.id] || []).map(row=>row.item)];
  const add = async (item: Item) => {
    const key = await identity(item,profile).catch(()=>null);
    if(key) items.set(key,item);
  };
  await Promise.all(savedItems.map(add));
  if (profile.kind !== "M3u") await Promise.all(catalogItems.map(add));
  else {
    // Hash only while unresolved playlist entries exist. This runs on sync, never per frame.
    for (let i=0;i<catalogItems.length;i+=100)
      await Promise.all(catalogItems.slice(i,i+100).map(add));
  }
  const seriesIds = new Set(Object.values(pending)
    .filter(entry=>entry.key.startsWith("ep:") && !items.has(entry.key))
    .map(entry=>entry.key.split(":")[1]));
  for (const id of [...seriesIds].slice(0, 5)) {
    const series = items.get("series:"+id);
    if (series) await Promise.all((await ctx.episodes(series).catch(()=>[])).map(add));
  }
  return items;
}

async function apply(profile: Profile, ctx: Context, pending: Entries, state: Scope, isCurrent: () => boolean) {
  if (!Object.keys(pending).length) return;
  const items = await resolveItems(profile,ctx,pending);
  if (!isCurrent()) return;
  const favorites = new Map<string,Item>();
  const history = new Map<string,(typeof ctx.saved.history)[string][number]>();
  for (const item of ctx.saved.favorites[profile.id] || []) {
    const key = await identity(item,profile).catch(()=>null);
    favorites.set(key || item.kind + "/" + item.id,item);
  }
  for (const row of ctx.saved.history[profile.id] || []) {
    const key = await identity(row.item,profile).catch(()=>null);
    history.set(key || row.item.kind + "/" + row.item.id,row);
  }
  let changed = false;
  let teams = ctx.saved.sportTeams?.[profile.id] || [], leagues = ctx.saved.sportLeagues?.[profile.id];
  for (const [id, entry] of Object.entries(pending)) {
    if ((state.outgoing[id]?.at || 0) >= entry.at) { delete pending[id]; continue; }
    if (entry.kind === "history" && !ctx.saved.settings.watchHistory) {
      delete pending[id];
      continue;
    }
    if (entry.kind === "sport") {
      if (entry.key === "leagues") leagues = Array.isArray(entry.value) ? entry.value : undefined;
      else {
        const team = entry.key.slice("team:".length);
        teams = teams.filter(one => one.id !== team);
        if (entry.value) teams.push({ id: team, ...entry.value as Pick<FollowedTeam, "name" | "sport" | "variant">, ...(team.startsWith("term:") && { term: true }) });
      }
      if (entry.value) state.local[id] = entry; else delete state.local[id];
      changed = true;
      delete pending[id];
      continue;
    }
    if (entry.value === null || entry.value === false) {
      const collection = entry.kind === "favorite" ? favorites : history;
      changed = collection.delete(entry.key) || changed;
      delete state.local[id];
    } else {
      const item = items.get(entry.key);
      if (!item) continue;
      if (entry.kind === "favorite") favorites.set(entry.key,item);
      else if (typeof entry.value === "object") history.set(entry.key,{item,at:entry.at,...entry.value as { position: number; duration: number }});
      state.local[id] = entry;
      changed = true;
    }
    delete pending[id];
  }
  const { [profile.id]: _, ...otherLeagues } = ctx.saved.sportLeagues || {};
  if (changed && isCurrent()) ctx.save({
    ...ctx.saved,
    sportTeams: {...ctx.saved.sportTeams,[profile.id]:teams},
    sportLeagues: leagues ? {...otherLeagues,[profile.id]:leagues} : otherLeagues,
    favorites: {...ctx.saved.favorites,[profile.id]:[...favorites.values()]},
    history: {...ctx.saved.history,[profile.id]:[...history.values()].sort((a,b)=>b.at-a.at).slice(0,policy.historyLimit)},
  });
}

export function useDeviceSync(group: string | null, profile: Profile | null, context: Context) {
  const current = useRef(context);
  current.current = context;
  const request = useRef<(intent: Intent) => void>(()=>{});
  useEffect(()=>{
    if (!group || !profile || profile.id === "demo") return;
    const activeProfile = profile;
    let disposed = false, busy = false, active = true;
    let rerun: Intent | null = null;
    let nextCheckpoint = 0, lastOpen = 0;
    const profileKey = profileHash(profile);
    const isCurrent = () => !disposed && current.current.saved.activeProfile === profile.id;
    async function run(intent: Intent) {
      if (!isCurrent() || (intent === "checkpoint" && (!active || Date.now()<nextCheckpoint))) return;
      if (intent === "open" && Date.now()-lastOpen<2_000) return;
      if (busy) {
        if (intent === "open" || intent === "handoff") rerun = intent;
        return;
      }
      busy = true;
      try {
        const fingerprint = await profileKey;
        const storage = syncPrefix + group + "/" + fingerprint;
        const initial = (): Scope => ({cursor:0, local:{}, outgoing:{}, deferred:{}, tracksHistory:true, sport:true});
        const state: Scope = JSON.parse(localStorage.getItem(storage) || "null") || initial();
        const persist = () => localStorage.setItem(storage, JSON.stringify(state));
        if (state.tracksHistory !== current.current.saved.settings.watchHistory) {
          state.tracksHistory = current.current.saved.settings.watchHistory;
          if (state.tracksHistory) state.cursor = 0;
          for (const id in state.outgoing) if(state.outgoing[id].kind === "history") delete state.outgoing[id];
        }
        capture(state, await snapshot(current.current.saved,activeProfile));
        if (!isCurrent()) return;
        persist();
        const changes = Object.values(state.outgoing).sort((a,b)=>b.at-a.at).slice(0,changeLimit);
        if (intent !== "open" && !changes.length) return;
        if (intent === "open") lastOpen = Date.now();
        let response = await syncRequest<Reply>("exchange",{group,profileKey:fingerprint,cursor:state.cursor,changes,intent,sport:true});
        if (!isCurrent() || response.group !== group) return;
        for (const entry of changes) if(state.outgoing[slot(entry)] === entry) delete state.outgoing[slot(entry)];
        for (let page=0;page<3;page++) {
          for (const entry of response.entries) state.deferred[slot(entry)] = entry;
          state.cursor = response.cursor;
          if (!response.more || page===2 || !isCurrent()) break;
          response = await syncRequest<Reply>("exchange",{group,profileKey:fingerprint,cursor:state.cursor,changes:[],intent:"page",sport:true});
        }
        if (!isCurrent()) return;
        capture(state,await snapshot(current.current.saved,activeProfile));
        const beforeApply = current.current;
        await apply(activeProfile,beforeApply,state.deferred,state,()=>isCurrent() && current.current.saved===beforeApply.saved);
        if(isCurrent()) persist();
      } catch (error) {
        const failure = error as Result;
        if (failure.inactive) active = false;
        if (failure.reset) nextCheckpoint = failure.reset*1000;
      } finally {
        busy = false;
        if (rerun) { const next = rerun; rerun=null; void run(next); }
      }
    }
    request.current = intent => { void run(intent); };
    const visibility = () => {
      if (document.hidden) void Promise.resolve().then(() => run("handoff"));
      else { active = true; void run("open"); }
    };
    const timer = setInterval(()=>{
      if(!document.hidden) void run("checkpoint");
    },15*60*1000);
    const online = () => { if (!document.hidden) { active = true; void run("open"); } };
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("online",online);
    if(!document.hidden) void run("open");
    return ()=>{
      disposed=true;
      request.current=()=>{};
      clearInterval(timer);
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("online",online);
    };
  },[group,profile?.id]);
  return request;
}
