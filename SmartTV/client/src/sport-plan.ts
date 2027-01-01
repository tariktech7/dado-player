import { useEffect, useState } from "preact/hooks";
import connectConfig from "../../../connect/public-config.json" with { type: "json" };
import type { Fixture, Rights } from "./sport";

const FRESH_MS = 3 * 3600_000, RETRY_MS = 10 * 60_000, WAIT_MS = 12_000;
const SPORTS = ["football", "basketball", "mma"];
export interface Plan { fixtures: Fixture[]; rights: Rights }
let plan: Plan = { fixtures: [], rights: {} }, next = 0, running: Promise<void> | null = null;

/** Keeps only complete entries. The file comes from public sources. */
export function readPlan(data: any): Fixture[] {
  const list: Fixture[] = [], text = (value: unknown) => typeof value === "string" ? value.slice(0, 80) : undefined;
  const parts = data && typeof data.parts === "object" && data.parts ? data.parts : {};
  for (const key of Object.keys(parts)) for (const row of Array.isArray(parts[key]) ? parts[key].slice(0, 700) : []) {
    if (!row || SPORTS.indexOf(row.sport) < 0 || !Number.isFinite(row.start) || !((row.home && row.away) || row.title)) continue;
    list.push({ sport: row.sport, start: row.start, home: text(row.home), away: text(row.away), title: text(row.title), competition: text(row.competition), day: row.day === true });
  }
  return list;
}

export function readRights(data: any): Rights {
  const rights: Rights = {}, given = data && typeof data.rights === "object" && data.rights ? data.rights : {};
  for (const league of Object.keys(given).slice(0, 60)) for (const country of Object.keys(given[league] || {}).slice(0, 20)) {
    const names = given[league][country];
    if (Array.isArray(names)) (rights[league] = rights[league] || {})[country] = names.filter((name) => typeof name === "string").slice(0, 12);
  }
  return rights;
}

function load(): Promise<void> {
  if (running || Date.now() < next) return running || Promise.resolve();
  // Tizen 5 knows no AbortController. There a late answer is simply ignored.
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error("Match plan timeout")), WAIT_MS); });
  next = Date.now() + RETRY_MS;
  running = Promise.race([fetch(`${connectConfig.apiUrl}/sport.json`, { credentials: "omit" }), late])
    .then((answer) => { if (!answer.ok) throw Error("No match plan"); return answer.json(); })
    .then((data) => { plan = { fixtures: readPlan(data), rights: readRights(data) }; next = Date.now() + FRESH_MS; })
    // Without a plan the page works with the guide alone.
    .catch(() => {})
    .then(() => { clearTimeout(timer); running = null; });
  return running;
}

/** The public match plan. The request is the same for everybody and names no channel, team or profile. */
export function usePlan(active: boolean): Plan {
  const [value, setValue] = useState(plan);
  useEffect(() => {
    if (!active) return;
    let open = true;
    const refresh = () => void load().then(() => { if (open) setValue(plan); });
    refresh();
    const timer = setInterval(refresh, RETRY_MS);
    return () => { open = false; clearInterval(timer); };
  }, [active]);
  return value;
}
