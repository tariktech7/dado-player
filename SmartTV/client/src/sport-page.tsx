import { createPortal } from "preact/compat";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Provider } from "./api";
import { fmt, languageLocale, t } from "./i18n";
import { TVInput } from "./input";
import { isBackKey, scrollFocused } from "./platform";
import { LATER_DAYS, channelIndex, eventRow, foremost, guideGroups, homeFirst, importance, likelyChannels, matchesQuery, planEntries, readAhead, sameSide, sideName, sportChannel, sportEvents, sportSections, teamsOf, type Fixture, type GuideEntry, type Sport, type SportDay, type SportEvent, type Team } from "./sport";
import { ALL_LEAGUES, LEAGUES, OTHER, leagueNation, leagueOf } from "./sport-leagues";
import { usePlan } from "./sport-plan";
import { itemKey, type Category, type Epg, type FollowedTeam, type Item } from "./types";

const GUIDE_MS = 30 * 60_000, LOADERS = 6, REDRAW_MS = 4000, REST_MS = 700, CHANNELS_AT_ONCE = 1200, CARDS = 30, CARDS_LATER = 12;
/** Matches without a channel: all that start in the next days, the important ones of three weeks. The rest appears for a search or a followed team. */
const PLAN_ONLY = 3 * 86400, PLAN_TOP = 21 * 86400, TOP = 40;
interface Stored { rows: Epg[]; at: number }
/** Lives as long as the signed-in profile, so coming back asks nobody again. */
const guides = new WeakMap<Provider, Map<string, Stored>>();
const guideKey = (group: Item[]) => group[0].epgId ? `epg:${group[0].epgId}` : itemKey(group[0]);

let keyAt = 0;
/** Sorting hundreds of matches stops a TV for half a second. Not while somebody moves through them. */
async function rested() {
  while (Date.now() - keyAt < REST_MS) await new Promise((resolve) => setTimeout(resolve, 100));
}
function useGuide(provider: Provider | null, channels: Item[], categories: Category[], active: boolean, plan: Fixture[]) {
  const m3u = provider?.profile.kind === "M3u";
  const groups = useMemo(() => {
    const names = new Map(categories.map((category) => [category.id, category.name]));
    // Sports channels first. General channels show matches too.
    const sports: Item[] = [], rest: Item[] = [];
    for (const channel of channels) if (sportChannel(channel.name, names.get(channel.category) || "")) sports.push(channel); else if (channel.epgId) rest.push(channel);
    // Channels without a guide entry answer nothing where others have one.
    const listed = sports.filter((channel) => channel.epgId);
    return guideGroups((listed.length || m3u ? listed : sports).concat(rest));
  }, [channels, categories, m3u]);
  // Channels named after a match need no request at all.
  const named = useMemo(() => {
    const names = new Map(categories.map((category) => [category.id, category.name])), now = Date.now() / 1000;
    return channels.reduce((list: GuideEntry[], channel) => {
      const row = eventRow(channel.name, names.get(channel.category) || "", now);
      if (row && row.end > now) list.push({ channel, rows: [row] });
      return list;
    }, []);
  }, [channels, categories]);
  const announced = useMemo(() => {
    const dated = new Set(named.map((entry) => entry.channel.id));
    return planEntries(channels.filter((channel) => !dated.has(channel.id)), plan, Date.now() / 1000);
  }, [channels, named, plan]);
  const [limit, setLimit] = useState(CHANNELS_AT_ONCE), [attempt, setAttempt] = useState(0), [version, setVersion] = useState(0),
    [state, setState] = useState<"loading" | "ready" | "error">("loading");
  // The guide of a playlist is one file. Other providers answer channel by channel.
  const wanted = m3u ? groups.length : Math.min(limit, groups.length);
  const available = !m3u || !!provider?.profile.epgUrl;
  useEffect(() => {
    if (!provider || !active || !available) return;
    const stored = guides.get(provider) || new Map<string, Stored>();
    guides.set(provider, stored);
    const open = groups.slice(0, wanted).filter((group) => !(Date.now() - (stored.get(guideKey(group))?.at || 0) < GUIDE_MS));
    setVersion((old) => old + 1);
    if (!open.length) { setState("ready"); return; }
    setState("loading");
    let stopped = false, failures = 0, shown = 0, busySince = Date.now();
    const key = () => { keyAt = Date.now(); };
    document.addEventListener("keydown", key, true);
    const worker = async () => {
      for (let group = open.shift(); group && !stopped; group = open.shift()) {
        await rested();
        if (stopped) return;
        try {
          const rows = await provider.programme(group[0]);
          if (stopped) return;
          failures = 0;
          stored.set(guideKey(group), { rows, at: Date.now() });
          readAhead(rows, group[0].name);
        } catch {
          // A provider that keeps failing is left alone until the viewer asks again.
          if (++failures >= LOADERS) { stopped = true; setState("error"); return; }
        }
        if (Date.now() - shown > REDRAW_MS) { shown = Date.now(); setVersion((old) => old + 1); }
        // Keep the remote responsive while a long guide is read.
        if (Date.now() - busySince > 12) { await new Promise((resolve) => setTimeout(resolve, 0)); busySince = Date.now(); }
      }
    };
    void Promise.all(Array.from({ length: m3u ? 1 : LOADERS }, worker)).then(rested).then(() => {
      if (stopped) return;
      setVersion((old) => old + 1);
      setState("ready");
    });
    return () => { stopped = true; document.removeEventListener("keydown", key, true); };
  }, [provider, groups, wanted, active, attempt]);
  const guide = useMemo(() => {
    const stored = provider && guides.get(provider), entries: GuideEntry[] = named.concat(announced);
    let at = 0, until = 0, filled = 0;
    for (const group of groups) {
      const found = stored?.get(guideKey(group));
      if (!found) continue;
      at = Math.min(at || found.at, found.at);
      if (found.rows.length) filled++;
      for (const row of found.rows) until = Math.max(until, row.end);
      for (const channel of group) entries.push({ channel, rows: found.rows });
    }
    return { entries, at, until, filled };
  }, [provider, groups, named, announced, version]);
  return { ...guide, state: available ? state : "missing" as const, named: named.length, channels: groups.length, searched: wanted,
    more: () => setLimit((old) => old + CHANNELS_AT_ONCE), retry: () => setAttempt((old) => old + 1) };
}

type Tab = Sport | "teams";
const sportName = (sport: Sport) => sport === "football" ? t("Fußball", "Football") : sport === "basketball" ? t("Basketball", "Basketball") : "MMA / UFC";
const homeward = <T,>(list: T[], name: (entry: T) => string) => homeFirst(list, name, languageLocale().slice(0, 2));
const label = (team: Team) => sideName(team, languageLocale().slice(0, 2));
const heading = (event: SportEvent) => event.teams.length ? event.teams.map(label).join(" – ") : event.title;
const variantName = (variant: string) => variant.split("-").filter(Boolean)
  .map((part) => part === "women" ? t("Frauen", "Women") : part === "youth" ? t("Jugend", "Youth") : part.toUpperCase()).join(" · ");

const kickoff = (event: SportEvent) => event.kickoff || event.start;
/** Counts alone, so that the page itself is not drawn every second. */
function Countdown({ to, done }: { to: number; done: () => void }) {
  const left = () => Math.max(0, Math.ceil(to - Date.now() / 1000)), [rest, setRest] = useState(left), over = useRef(done);
  over.current = done;
  useEffect(() => {
    const timer = setInterval(() => {
      setRest(left());
      if (!left()) { clearInterval(timer); over.current(); }
    }, 1000);
    return () => clearInterval(timer);
  }, [to]);
  const hours = Math.floor(rest / 3600), minutes = Math.floor(rest / 60) % 60;
  return <span class="sport-timer">{hours ? fmt(t("Noch {hours} Std. {minutes} Min.", "{hours} h {minutes} min left"), { hours, minutes })
    : fmt(t("Noch {minutes} Min. {seconds} Sek.", "{minutes} min {seconds} s left"), { minutes, seconds: rest % 60 })}</span>;
}

/** Choose the competitions. From every row the right key leads straight to "Save". */
function LeagueFilter({ chosen, save, close }: { chosen?: string[]; save: (leagues?: string[]) => void; close: () => void }) {
  const [draft, setDraft] = useState(() => new Set(chosen ? ALL_LEAGUES.filter((league) => chosen.includes(league)) : ALL_LEAGUES));
  const list = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null), row = useRef<HTMLElement | null>(null);
  const leave = useRef(close);
  leave.current = close;
  useLayoutEffect(() => {
    list.current?.querySelector<HTMLElement>("button")?.focus();
    const key = (event: KeyboardEvent) => {
      if (!isBackKey(event) && !event.key.startsWith("Arrow")) return;
      event.preventDefault();
      event.stopPropagation();
      if (isBackKey(event)) { leave.current(); return; }
      const current = document.activeElement as HTMLElement, inside = !!list.current?.contains(current);
      let next: Element | null | undefined;
      if (event.key === "ArrowRight") next = inside ? side.current?.querySelector("button") : null;
      else if (event.key === "ArrowLeft") next = inside ? null : row.current;
      else next = event.key === "ArrowDown" ? current.nextElementSibling : current.previousElementSibling;
      if (!list.current?.contains(current) && !side.current?.contains(current)) next = row.current || list.current?.querySelector("button");
      if (!next || next.tagName !== "BUTTON") return;
      (next as HTMLElement).focus({ preventScroll: true });
      scrollFocused(next as HTMLElement);
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, []);
  const toggle = (league: string) => setDraft((old) => { const next = new Set(old); if (!next.delete(league)) next.add(league); return next; });
  const title = t("Ligen auswählen", "Choose leagues"), language = languageLocale().slice(0, 2);
  const entry = (league: string, name: string, detail: string) => <button key={league} type="button" role="checkbox" aria-checked={draft.has(league)} onClick={() => toggle(league)}>
    <span class="league-box" aria-hidden="true">{draft.has(league) ? "✓" : ""}</span><span>{name}</span>{detail && <small>{detail}</small>}
  </button>;
  return createPortal(<div class="scrim" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <section class="modal glass league-dialog" role="dialog" aria-modal="true" aria-label={title}>
      <h2>{title}</h2>
      <div class="league-body">
        <div ref={list} class="league-list" onFocusCapture={(event) => { row.current = event.target as HTMLElement; }}>
          <button type="button" class="league-all" onClick={() => setDraft(new Set(draft.size ? [] : ALL_LEAGUES))}>{draft.size ? t("Alle abwählen", "Deselect all") : t("Alle auswählen", "Select all")}</button>
          {LEAGUES.map((league) => entry(league.id, league.name || t("Länderspiele, WM und EM", "National teams, World Cup and Euro"), leagueNation(league, language)))}
          {entry(OTHER, t("Weitere Wettbewerbe", "Other competitions"), t("auch Frauen und Jugend", "women and youth too"))}
        </div>
        <div ref={side} class="league-side">
          <button type="button" class="primary" onClick={() => save(draft.size === ALL_LEAGUES.length ? undefined : ALL_LEAGUES.filter((league) => draft.has(league)))}>{t("Speichern", "Save")}</button>
          <button type="button" onClick={close}>{t("Abbrechen", "Cancel")}</button>
          <p class="muted">{fmt(t("{count} von {total} ausgewählt", "{count} of {total} selected"), { count: draft.size, total: ALL_LEAGUES.length })}</p>
          <p class="muted">{t("Mit der rechten Pfeiltaste kommst du jederzeit zu „Speichern“.", "The right arrow key always takes you to “Save”.")}</p>
        </div>
      </div>
    </section>
  </div>, document.getElementById("app")!);
}

export function SportPage({ id, provider, channels, categories, teams, setTeams, leagues, setLeagues, query, setQuery, ownSearch, active, clock, play, back }: {
  id: string;
  provider: Provider | null;
  /** Without locked channels, so that no match gives them away. */
  channels: Item[];
  categories: Category[];
  teams: FollowedTeam[];
  setTeams: (teams: FollowedTeam[]) => void;
  leagues?: string[];
  setLeagues: (leagues?: string[]) => void;
  query: string;
  setQuery: (query: string) => void;
  ownSearch: boolean;
  active: boolean;
  clock: (time: number) => string;
  play: (channel: Item) => void;
  back: { current: (() => boolean) | null };
}) {
  const [tab, setTab] = useState<Tab>("football"), [openId, setOpenId] = useState(""), [now, setNow] = useState(() => Date.now() / 1000),
    [all, setAll] = useState(""), [filter, setFilter] = useState(false);
  const root = useRef<HTMLDivElement>(null), returnTo = useRef(""), anchor = useRef<{ key: string; top: number } | null>(null);
  const { fixtures: plan, rights } = usePlan(active), guide = useGuide(provider, channels, categories, active, plan);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 30_000);
    return () => clearInterval(timer);
  }, []);
  const started = () => setNow(Date.now() / 1000);
  const events = useMemo(() => sportEvents(guide.entries, now, plan), [guide.entries, now, plan]);
  const index = useMemo(() => channelIndex(channels), [channels]), rows = useMemo(() => new Map(guide.entries.map((entry) => [entry.channel.id, entry.rows])), [guide.entries]);
  const known = useMemo(() => teamsOf(events), [events]);
  const search = query.trim();
  const follows = (event: SportEvent) => teams.some((team) => team.term ? matchesQuery(text(event), team.name) : event.teams.some((side) => sameSide(side.id, team.id)));
  const inLeagues = (event: SportEvent) => !leagues || event.sport !== "football" || leagues.includes(leagueOf(event, plan));
  const closeFilter = () => { setFilter(false); find("sport-filter")?.focus({ preventScroll: true }); };
  const visible = useMemo(() => events.filter((event) => search ? matchesQuery(text(event), search) : tab === "teams" ? follows(event) : event.sport === tab && inLeagues(event) && (!event.planned || (event.planned === "time" && (importance(event) >= TOP || (leagues && tab === "football") ? event.start < now + PLAN_TOP : event.start < now + PLAN_ONLY)))),
    [events, search, tab, teams, leagues]);
  const sections = sportSections(visible, now);
  const opened = events.find((event) => event.id === openId);
  const followed = (team: string) => teams.some((entry) => entry.id === team);
  const toggle = (team: FollowedTeam) => setTeams(followed(team.id) ? teams.filter((entry) => entry.id !== team.id) : [...teams, team]);

  const day = (at: number) => {
    const date = new Date(at * 1000), other = new Date(now * 1000);
    if (date.toDateString() === other.toDateString()) return t("Heute", "Today");
    other.setDate(other.getDate() + 1);
    return date.toDateString() === other.toDateString() ? `${t("Morgen", "Tomorrow")}, ${date.toLocaleDateString(languageLocale(), { day: "numeric", month: "short" })}`
      : date.toLocaleDateString(languageLocale(), { weekday: "short", day: "numeric", month: "short" });
  };
  const dayTitle = ({ start, offset }: SportDay) => {
    if (offset >= LATER_DAYS) return t("Später", "Later");
    const date = new Date(start * 1000).toLocaleDateString(languageLocale(), { weekday: "long", day: "numeric", month: "long" });
    const near = offset === 0 ? t("Heute", "Today") : offset === 1 ? t("Morgen", "Tomorrow") : offset === 2 ? t("Übermorgen", "Day after tomorrow") : "";
    return near ? `${near} · ${date}` : date;
  };
  const when = (event: SportEvent) => event.planned === "day" ? fmt(t("Um den {day}, genauer Termin offen", "Around {day}, exact date not set"), { day: new Date(event.start * 1000).toLocaleDateString(languageLocale(), { day: "numeric", month: "long" }) })
    : kickoff(event) <= now ? fmt(t("Läuft · Beginn {time}", "On now · started {time}"), { time: clock(kickoff(event)) })
    : day(kickoff(event)) === t("Heute", "Today") ? fmt(t("Beginn {time}", "Starts {time}"), { time: clock(kickoff(event)) })
    : `${day(kickoff(event))}, ${clock(kickoff(event))}`;
  // An entry that lasts half the night says nothing about the end.
  const span = (start: number, end: number) => end - start > 5 * 3600 ? clock(start) : `${clock(start)} – ${clock(end)}`;

  const close = () => {
    if (!openId) return false;
    setOpenId("");
    return true;
  };
  back.current = close;
  useEffect(() => () => { back.current = null; }, []);
  useLayoutEffect(() => {
    if (opened) (root.current?.querySelector<HTMLElement>(".sport-channels button") || [...(root.current?.querySelectorAll<HTMLElement>("button") || [])].find((button) => button.offsetParent))?.focus();
    else if (returnTo.current) {
      const key = returnTo.current;
      returnTo.current = "";
      const card = find(key) || root.current?.querySelector<HTMLElement>(".sport-card, .kind-tabs button.selected");
      card?.focus();
    }
    // The match can also end while it is open.
    if (openId && !opened) setOpenId("");
  }, [openId, !!opened]);
  const find = (key: string) => [...(root.current?.querySelectorAll<HTMLElement>("[data-focus-key]") || [])].find((element) => element.dataset.focusKey === key);
  // New matches may arrive above the chosen one. It keeps the focus and its place on the screen.
  useLayoutEffect(() => {
    const scroller = root.current?.closest<HTMLElement>("main"), old = anchor.current;
    const element = old && find(old.key);
    if (!scroller || !old || !element) return;
    if (document.activeElement === document.body && active) element.focus({ preventScroll: true });
    if (document.activeElement === element && element.offsetTop !== old.top) scroller.scrollTop += element.offsetTop - old.top;
    old.top = element.offsetTop;
  });
  const remember = (event: Event) => {
    const element = (event.target as HTMLElement).closest<HTMLElement>(".sport-card");
    anchor.current = element ? { key: element.dataset.focusKey!, top: element.offsetTop } : null;
  };

  const followButton = (team: FollowedTeam) => {
    const on = followed(team.id), detail = team.term ? t("Suchbegriff", "Search term") : [sportName(team.sport!), variantName(team.variant || "")].filter(Boolean).join(" · ");
    return <button key={team.id} class="sport-team" data-focus-key={`team:${team.id}`} aria-pressed={on} onClick={() => toggle(team)}>
      <strong>{team.term ? team.name : label(team as Team)}</strong><small>{detail}</small>
      <span>{on ? t("✓ Gemerkt", "✓ Following") : t("+ Folgen", "+ Follow")}</span>
    </button>;
  };
  const asFollowed = ({ id, name, sport, variant }: Team): FollowedTeam => ({ id, name, sport, variant });

  const likely = opened ? homeward(likelyChannels(opened, rights, index, rows), (channel) => channel.name) : [];
  if (opened) return <div ref={root} class="sport-page sport-detail" data-sport-event={opened.id}>
    <button class="menu-back" onClick={close}>{t("‹ Zurück", "‹ Back")}</button>
    <h1>{heading(opened)}</h1>
    <p class="sport-when">{[when(opened), sportName(opened.sport), opened.competition, variantName(opened.teams[0]?.variant || "")].filter(Boolean).join(" · ")}</p>
    {opened.repeat && <p class="sport-note">{t("Wiederholung laut Programmführer", "Repeat according to the TV guide")}</p>}
    {opened.sport === "mma" && <p class="sport-note">{t("Die Zeit gilt für die Sendung. Wann ein einzelner Kampf beginnt, steht nicht im Programmführer.",
      "The time is for the broadcast. The guide does not say when a single fight starts.")}</p>}
    <h2>{t("Sender in deiner Liste", "Channels in your list")}</h2>
    {!opened.broadcasts.length && <p class="sport-note">{t("Im Programmführer deines Anbieters steht dieses Spiel bei keinem Sender.", "Your provider's TV guide does not list this match on any channel.")}</p>}
    <div class="sport-channels">
      {homeward(opened.broadcasts, (entry) => entry.channel.name).map(({ channel, title, start, end }) => <button key={channel.id} data-focus-key={itemKey(channel)} onClick={() => play(channel)}>
        <strong>▶ {channel.name}</strong>
        <small>{span(start, end)} · {title}</small>
        {start > now && <span>{t("Sender jetzt öffnen", "Open channel now")}</span>}
      </button>)}
    </div>
    {likely.length > 0 && <><h2>{t("Zeigen diesen Wettbewerb oft", "Often show this competition")}</h2>
      <p class="sport-note">{t("Nach Übertragungsrechten. Im Programmführer deines Anbieters steht das Spiel bei diesen Sendern nicht.", "Based on broadcasting rights. Your provider's TV guide does not list the match on these channels.")}</p>
      <div class="sport-channels sport-likely">{likely.map((channel) => <button key={channel.id} data-focus-key={itemKey(channel)} onClick={() => play(channel)}>
        <strong>{channel.name}</strong></button>)}</div></>}
    {opened.later.length > 0 && <><h2>{t("Weitere Sendezeiten", "More times")}</h2>
      <p class="sport-note">{t("Oft Wiederholungen. Der Programmführer kennzeichnet sie nicht immer.", "Often repeats. The TV guide does not always mark them.")}</p>
      <div class="sport-channels sport-later">{opened.later.slice(0, CARDS).map(({ channel, start, end, repeat }) => <button key={`${channel.id}:${start}`}
        data-focus-key={`${itemKey(channel)}:${start}`} onClick={() => play(channel)}>
        <strong>{channel.name}</strong><small>{day(start)}, {span(start, end)}{repeat ? ` · ${t("Wiederholung", "Repeat")}` : ""}</small>
      </button>)}</div></>}
    {opened.teams.length > 0 && <><h2>{t("Teams", "Teams")}</h2><div class="sport-teams">{opened.teams.map((team) => followButton(asFollowed(team)))}</div></>}
  </div>;

  const tabs: [Tab, string][] = [["football", sportName("football")], ["basketball", sportName("basketball")], ["mma", sportName("mma")], ["teams", t("Meine Teams", "My teams")]];
  const found = search ? known.filter((team) => matchesQuery(team.name, search)).slice(0, 12) : [];
  const term: FollowedTeam = { id: `term:${search.toLowerCase()}`, name: search, term: true };
  const maybe = (event: SportEvent) => {
    const first = homeward(likelyChannels(event, rights, index, rows), (channel) => channel.name)[0];
    return first ? fmt(t("Vielleicht: {name}", "Maybe: {name}"), { name: first.name }) : t("Kein Sender gefunden", "No channel found");
  };
  const cards = (title: string, list: SportEvent[], limit = CARDS, kind = "") => list.length > 0 && <section class="sport-section" key={title} aria-label={title}>
    <h2>{title}</h2>
    <div class="sport-grid">{(all === title ? list : foremost(list, limit)).map((event) => <button key={event.id} class="sport-card" data-focus-key={`sport${kind === "today" ? "-today" : ""}:${event.id}`}
      onClick={() => { returnTo.current = `sport${kind === "today" ? "-today" : ""}:${event.id}`; setOpenId(event.id); }}>
      {kind === "soon" && <Countdown to={kickoff(event)} done={started} />}
      <small>{when(event)}{event.repeat ? ` · ${t("Wiederholung", "Repeat")}` : ""}</small>
      <strong>{event.teams.length ? event.teams.map((team) => <span key={team.id}>{label(team)}</span>) : event.title}</strong>
      <small>{[event.competition || sportName(event.sport), variantName(event.teams[0]?.variant || "")].filter(Boolean).join(" · ")}</small>
      <small class="sport-count">{!event.broadcasts.length ? maybe(event) : [homeward(event.broadcasts, (entry) => entry.channel.name)[0].channel.name].concat(event.broadcasts.length > 1 ? fmt(t("{count} Sender", "{count} channels"), { count: event.broadcasts.length }) : []).join(" · ")}</small>
    </button>)}</div>
    {all !== title && list.length > limit && <button class="sport-more" data-focus-key={`sport-more:${title}`} onClick={() => setAll(title)}>{fmt(t("Alle {count} anzeigen", "Show all {count}"), { count: list.length })}</button>}
  </section>;
  const none = guide.state === "missing" ? t("Zu dieser Playlist fehlt ein Programmführer. Trage im Profil eine XMLTV-Adresse ein.", "This playlist has no TV guide. Add an XMLTV address to the profile.")
    : !guide.channels && !guide.named ? t("In deiner Senderliste wurden keine Sportsender gefunden.", "No sports channels were found in your list.")
    : guide.state === "error" && !guide.filled ? t("Dein Anbieter ist gerade nicht erreichbar.", "Your provider cannot be reached right now.")
    : guide.state === "loading" ? t("Programmführer wird durchsucht …", "Searching the TV guide…")
    : !guide.filled ? t("Dein Anbieter liefert für diese Sender keinen Programmführer.", "Your provider has no TV guide for these channels.")
    : tab === "teams" && !search && !teams.length ? t("Suche ein Team und folge ihm. Seine nächsten bekannten Spiele stehen dann hier.", "Search for a team and follow it. Its next known matches will appear here.")
    : tab === "football" && !search && leagues ? t("Für deine ausgewählten Ligen sind keine Spiele bekannt. Die Auswahl änderst du mit „Filter“.", "No matches are known for the leagues you chose. Change them with “Filter”.")
    : t("Keine Spiele im bekannten Zeitraum.", "No matches in the known period.");
  return <div ref={root} class="sport-page" data-sport-profile={id} onFocusCapture={remember}>
    <h1>{t("Sport", "Sports")}</h1>
    <div class="kind-tabs" role="tablist" aria-label={t("Sportart", "Sport")}>
      {tabs.map(([key, label]) => <button key={key} role="tab" data-focus-key={`sport-tab:${key}`} aria-selected={!search && tab === key} class={!search && tab === key ? "selected" : ""}
        onClick={() => { setTab(key); setAll(""); if (search) setQuery(""); }}>{label}</button>)}
      <button data-focus-key="sport-filter" aria-haspopup="dialog" onClick={() => setFilter(true)}>{leagues ? `${t("Filter", "Filter")} · ${leagues.length}` : t("Filter", "Filter")}</button>
      {ownSearch && <TVInput class="sport-search" type="search" value={query} placeholder={t("Team suchen", "Search for a team")} aria-label={t("Team suchen", "Search for a team")}
        onInput={(event) => setQuery(event.currentTarget.value)} />}
    </div>
    {filter && <LeagueFilter chosen={leagues} close={closeFilter} save={(chosen) => {
      // The choice is about football, so that is what the viewer sees next.
      setLeagues(chosen); setTab("football"); setAll(""); if (search) setQuery(""); closeFilter();
    }} />}
    {search ? <div class="sport-teams">{found.map((team) => followButton(asFollowed(team)))}{!found.length && followButton(term)}</div>
      : tab === "teams" && teams.length > 0 && <div class="sport-teams">{teams.map(followButton)}</div>}
    {cards(t("Jetzt", "Now"), sections.now)}
    {cards(t("Demnächst", "Starting soon"), sections.soon, CARDS, "soon")}
    {sections.days.map((entry) => cards(dayTitle(entry), entry.events, entry.offset < 2 ? CARDS : CARDS_LATER, entry.offset ? "" : "today"))}
    {cards(t("Termin noch offen", "Date not set yet"), sections.open)}
    {cards(t("Wiederholungen", "Repeats"), sections.repeats, CARDS_LATER)}
    {!visible.length && <p class="empty-view" role="status">{none}</p>}
    <footer class="sport-foot">
      {guide.at > 0 && guide.until > 0 && <span>{fmt(t("Quelle: Programmführer deines Anbieters, Stand {time}. Bekannt bis {day}.", "Source: your provider's TV guide, as of {time}. Known until {day}."),
        { time: clock(guide.at / 1000), day: `${day(guide.until)}, ${clock(guide.until)}` })}</span>}
      {plan.length > 0 && <span>{t("Spielplan: OpenLigaDB, Wikipedia (CC BY-SA 4.0), openfootball, sporting-events.org", "Match plan: OpenLigaDB, Wikipedia (CC BY-SA 4.0), openfootball, sporting-events.org")}</span>}
      {guide.state === "loading" && visible.length > 0 && <span role="status">{t("Weitere Sender werden durchsucht …", "Searching more channels…")}</span>}
      {guide.state === "error" && <button onClick={guide.retry}>{t("Erneut versuchen", "Try again")}</button>}
      {guide.state === "ready" && guide.searched < guide.channels && <button onClick={guide.more}>
        {fmt(t("Weitere Sportsender durchsuchen ({count} von {total})", "Search more sports channels ({count} of {total})"), { count: guide.searched, total: guide.channels })}</button>}
    </footer>
  </div>;
}
const text = (event: SportEvent) => `${event.title} ${event.competition} ${event.teams.map((team) => `${team.name} ${label(team)}`).join(" ")}`;
