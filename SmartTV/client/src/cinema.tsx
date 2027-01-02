// The "Kino" style: a title stage that follows the focus, and rows that slide
// under a standing frame. Only cards close to the screen exist in the DOM, and
// every movement is a transform, so the size of the catalogue does not matter.
import type { ComponentChildren } from "preact";
import { memo } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { Catalog, Epg, Item, Watched, itemKey } from "./types";
import { CinemaRow, RowKind, facts, searchCatalog, sizedArt, titleParts } from "./cinema-data";
import policy from "../../../shared/product-policy.json" with { type: "json" };
import { EpisodeLoad, resumeEpisode } from "./library";
import { focusNavigation, registerStage, focusStage } from "./platform";
import { tvMediaUrl } from "./google-tv";
import { TVInput } from "./input";
import { LoadInfo, Portrait, TrailerButton, useEpisodePictures, useInfo } from "./film";
import { fmt, t } from "./i18n";

const GAP = 16;
const TITLE = 56;
const SPACE = 36;
const HERO_SHIFT = 196;
const DWELL_MS = 200;
const SIZE: Record<RowKind, { width: number; height: number; below: number }> = {
  poster: { width: 208, height: 312, below: 0 },
  top: { width: 336, height: 312, below: 0 },
  wide: { width: 328, height: 184, below: 72 },
  chips: { width: 208, height: 64, below: 0 },
  cast: { width: 208, height: 264, below: 0 },
};
const step = (row: CinemaRow) => SIZE[row.kind].width + GAP;
const rowHeight = (row: CinemaRow) => TITLE + SIZE[row.kind].height + SIZE[row.kind].below +
  (row.captions && SIZE[row.kind].below === 0 ? 44 : 0) + SPACE;
const MORE = "cinema-more";
const count = (row: CinemaRow) => row.items.length + (row.more ? 1 : 0);

/** Where the focus stands on a page. Survives leaving the page. */
interface Place { row: string | null; columns: Record<string, [column: number, offset: number]> }
const places = new Map<string, Place>();

export interface CinemaContext {
  load: LoadInfo;
  /** The series an episode belongs to, otherwise the item itself. */
  subject: (item: Item) => Item;
  progress: (item: Item) => number;
  program: (item: Item) => Epg | undefined;
  loadProgram: (item: Item) => void;
  time: (seconds: number) => string;
}

const Art = memo(function Art({ source, poster }: { source: string; poster: boolean }) {
  return <img key={source} class={poster ? "cinema-art cinema-art-poster" : "cinema-art"} alt="" src={tvMediaUrl(source)} decoding="async"
    onLoad={(event) => { event.currentTarget.dataset.ready = ""; }}
    onError={(event) => { event.currentTarget.hidden = true; }} />;
});

function Card({ item, row, index, active, context, open }: {
  item: Item; row: CinemaRow; index: number; active: boolean; context: CinemaContext; open: () => void;
}) {
  const subject = context.subject(item);
  const program = item.kind === "live" ? context.program(item) : undefined;
  const wide = row.kind === "wide";
  // A card of the series' own rows numbers an episode nobody has a picture of.
  const art = wide && item.kind === "episode" ? item.preview : subject.logo;
  const progress = item.kind === "live" ? 0 : context.progress(item);
  const name = row.kind === "chips" ? item.name
    : item.kind === "episode" && !wide ? `${titleParts(subject.name).title} · ${item.name}` : item.name;
  return (
    <button class={`cinema-card cinema-${row.kind}${item.kind === "live" ? " cinema-live" : ""}`}
      data-column={index} data-focus-key={itemKey(item)} tabIndex={active ? 0 : -1} aria-label={name}
      aria-pressed={row.kind === "chips" ? item.url === "selected" : undefined}
      style={{ left: `${index * step(row)}px` }} onClick={open}>
      {row.kind === "top" && <span class={index < 9 ? "cinema-rank" : "cinema-rank cinema-rank-ten"} aria-hidden="true">
        {String(index + 1).split("").map((digit) => <span>{digit}</span>)}
      </span>}
      {row.kind === "cast" ? <Portrait person={{ name: item.name, role: item.description || "", photo: item.logo, credit: item.genre }} /> : row.kind === "chips" ? item.name : <span class="cinema-picture">
        <span class="cinema-fallback">{wide && item.kind === "episode" ? <span class="episode-number">{item.episode ?? 1}</span> : titleParts(subject.name).title}</span>
        {art && <img src={tvMediaUrl(sizedArt(art, 342))} alt="" decoding="async"
          onError={(event) => { event.currentTarget.hidden = true; }} />}
        {progress > 0 && <span class="cinema-progress"><span style={{ transform: `scaleX(${progress})` }} /></span>}
      </span>}
      {(wide || row.captions) && row.kind !== "chips" && <span class="cinema-below" aria-hidden="true">
        <strong>{item.kind === "vod" || item.kind === "series" ? titleParts(item.name).title : name}</strong>
        {wide && item.kind === "live" && <small>{program?.title || t("Live-TV", "Live TV")}</small>}
      </span>}
    </button>
  );
}

const Row = memo(function Row({ row, top, column, offset, visible, focused, past, context, openAt, turn }: {
  row: CinemaRow; top: number; column: number; offset: number; visible: number; focused: boolean; past: boolean;
  context: CinemaContext; openAt: (row: CinemaRow, index: number) => void; turn: (row: CinemaRow, direction: number) => void;
}) {
  const total = count(row);
  const cards: ComponentChildren[] = [];
  for (let index = Math.max(0, offset - 2); index < Math.min(total, offset + visible + 2); index++) {
    const item = row.items[index];
    cards.push(item
      ? <Card key={itemKey(item)} item={item} row={row} index={index} active={focused && index === column} context={context} open={() => openAt(row, index)} />
      : <button key={MORE} class={`cinema-card cinema-${row.kind} cinema-more`} data-column={index} data-focus-key={`${MORE}:${row.id}`}
          tabIndex={focused && index === column ? 0 : -1} style={{ left: `${index * step(row)}px` }} onClick={() => openAt(row, index)}>
          {t("Alle anzeigen", "Show all")}
        </button>);
  }
  return (
    <section class={`cinema-row${focused ? " focused" : ""}${past ? " past" : ""}`} data-row={row.id} aria-label={row.title}
      style={{ top: `${top}px`, height: `${rowHeight(row)}px` }}>
      <h2>{row.title}</h2>
      <div class="cinema-strip" style={{ transform: `translate3d(${-offset * step(row)}px,0,0)` }}>{cards}</div>
      {focused && <span class={`cinema-frame cinema-${row.kind}`} aria-hidden="true"
        style={{ transform: `translate3d(${(column - offset) * step(row)}px,0,0)` }} />}
      {offset > 0 && <button class="cinema-turn cinema-turn-back" tabIndex={-1} aria-hidden="true" onClick={() => turn(row, -1)}>‹</button>}
      {offset + visible < total && <button class="cinema-turn" tabIndex={-1} aria-hidden="true" onClick={() => turn(row, 1)}>›</button>}
    </section>
  );
});

export interface Headline { eyebrow?: string; title: string; text?: string; facts?: string[] }
export function CinemaStage({ id, rows, feature, headline, actions, context, open, more, dwell, compact, left, start }: {
  id: string;
  rows: CinemaRow[];
  /** Title on the stage while the buttons hold the focus. */
  feature: Item | null;
  headline?: Headline;
  actions?: ComponentChildren;
  context: CinemaContext;
  open: (item: Item, row: CinemaRow) => void;
  more?: (category: string) => void;
  /** The focus rests on this card. */
  dwell?: (item: Item, row: CinemaRow) => void;
  /** Rows only, beside something else. */
  compact?: boolean;
  /** Left on the first card. */
  left?: () => void;
  /** Card a row opens at before it was visited. */
  start?: Record<string, number>;
}) {
  const root = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const width = compact ? 1300 : 1920, inset = compact ? 28 : 96;
  const [place, setPlace] = useState<Place>(() => places.get(id) || { row: actions ? null : rows[0]?.id ?? null, columns: {} });
  places.set(id, place);
  const latest = useRef({ place, rows, left });
  latest.current = { place, rows, left };
  const wantsFocus = useRef(false);
  let current = place.row === null ? -1 : rows.findIndex((row) => row.id === place.row);
  if (current < 0 && !actions && rows.length) current = 0;
  const visible = (row: CinemaRow) => Math.max(1, Math.floor((width - inset - 24 + GAP) / step(row)));
  const at = (row: CinemaRow, from = place): [number, number] => {
    const opening = start?.[row.id] || 0;
    const [column, offset] = from.columns[row.id] || [opening, opening];
    const last = count(row) - 1;
    return [Math.min(column, last), Math.max(0, Math.min(offset, last + 1 - Math.min(visible(row), last + 1)))];
  };
  const focusCurrent = () => {
    const host = root.current;
    const target = host?.querySelector<HTMLElement>(".cinema-row.focused .cinema-card[tabindex='0']") ||
      host?.querySelector<HTMLElement>(".cinema-actions button:not([disabled])");
    if (!host || !target || getComputedStyle(target).visibility === "hidden") return false;
    target.focus({ preventScroll: true });
    // Chromium 63 knows no preventScroll and pushes the clipped panes around.
    for (const pane of [host, host.querySelector<HTMLElement>(".cinema-rows")]) {
      if (pane?.scrollTop) pane.scrollTop = 0;
      if (pane?.scrollLeft) pane.scrollLeft = 0;
    }
    return document.activeElement === target;
  };
  const focusRef = useRef(focusCurrent);
  focusRef.current = focusCurrent;
  useLayoutEffect(() => {
    const release = registerStage(() => focusRef.current());
    return () => { release(); if (compact) places.delete(id); };
  }, []);
  useLayoutEffect(() => {
    if (!wantsFocus.current) return;
    wantsFocus.current = false;
    focusCurrent();
  });
  // Rows can disappear under the focus, for example the last favourite.
  const shape = `${current}:${rows[current] ? at(rows[current])[0] : ""}`;
  useLayoutEffect(() => {
    if (document.activeElement === document.body && root.current?.contains(lastFocus.current)) focusCurrent();
    else if (lastFocus.current && !lastFocus.current.isConnected && document.activeElement === document.body) focusCurrent();
  }, [shape, rows]);

  const go = (row: string | null, column?: [number, number]) => {
    wantsFocus.current = true;
    setPlace((old) => ({ row, columns: row && column ? { ...old.columns, [row]: column } : old.columns }));
  };
  const keydown = (event: KeyboardEvent) => {
    if (!event.key.startsWith("Arrow") || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    const row = rows[current];
    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    if (!horizontal) {
      const next = current + direction;
      if (next >= rows.length) return;
      if (next >= 0) go(rows[next].id);
      else if (current >= 0 && actions) go(null);
      else focusNavigation();
      return;
    }
    if (!row) {
      const buttons = [...root.current!.querySelectorAll<HTMLElement>(".cinema-actions button:not([disabled])")];
      buttons[buttons.indexOf(document.activeElement as HTMLElement) + direction]?.focus({ preventScroll: true });
      return;
    }
    const [column] = at(row);
    const next = column + direction;
    if (next < 0) { left?.(); return; }
    if (next >= count(row)) return;
    // The frame stands still and the row slides, until the row's end is on screen.
    go(row.id, [next, Math.max(0, Math.min(next, count(row) - visible(row)))]);
  };
  const focusin = (event: FocusEvent) => {
    const target = event.target as HTMLElement;
    lastFocus.current = target;
    const row = target.closest<HTMLElement>(".cinema-row")?.dataset.row ?? null;
    const column = Number(target.dataset.column);
    if (row === null ? !target.closest(".cinema-actions") : !Number.isInteger(column)) return;
    const held = latest.current.place, entry = latest.current.rows.find((value) => value.id === row);
    const old: [number, number] = entry ? at(entry, held) : [0, 0];
    if (held.row === row && old[0] === column || (row === null && held.row === null)) return;
    setPlace({ row, columns: row === null ? held.columns : { ...held.columns, [row]: [column, old[1]] } });
  };
  // LG's pointer: hovering takes the focus, but a card sliding under a resting
  // pointer must not.
  const pointer = useRef("");
  const pointermove = (event: PointerEvent) => {
    const spot = `${event.screenX},${event.screenY}`;
    if (event.pointerType !== "mouse" || spot === pointer.current) return;
    pointer.current = spot;
    const card = (event.target as HTMLElement).closest<HTMLElement>(".cinema-card,.cinema-actions button");
    if (card && card !== document.activeElement) card.focus({ preventScroll: true });
  };
  const wheelAt = useRef(0);
  const wheel = (event: WheelEvent) => {
    const now = Date.now();
    if (!event.deltaY || now - wheelAt.current < 160) return;
    const next = current + Math.sign(event.deltaY);
    if (next >= rows.length || next < (actions ? -1 : 0)) return;
    wheelAt.current = now;
    go(next < 0 ? null : rows[next].id);
  };
  const handlers = useRef({ open, more });
  handlers.current = { open, more };
  const openAt = useCallback((row: CinemaRow, index: number) => {
    const item = row.items[index];
    if (item) handlers.current.open(item, row);
    else if (row.more) handlers.current.more?.(row.more);
  }, []);
  const turn = useCallback((row: CinemaRow, direction: number) => {
    const last = Math.max(0, count(row) - visible(row));
    const offset = Math.max(0, Math.min(last, at(row, latest.current.place)[1] + direction * visible(row)));
    go(row.id, [offset, offset]);
  }, []);

  const row = rows[current];
  const focusedItem = row ? row.items[at(row)[0]] || null : null;
  const restKey = focusedItem ? `${row.id}/${itemKey(focusedItem)}` : "";
  const [rested, setRested] = useState<{ item: Item; row: CinemaRow } | null>(() => focusedItem ? { item: focusedItem, row } : null);
  useEffect(() => {
    if (!focusedItem) { setRested(null); return; }
    const timer = setTimeout(() => {
      setRested({ item: focusedItem, row });
      if (focusedItem.kind === "live") context.loadProgram(focusedItem);
      dwell?.(focusedItem, row);
    }, DWELL_MS);
    return () => clearTimeout(timer);
  }, [restKey]);

  let top = 0;
  const tops = rows.map((entry) => { const value = top; top += rowHeight(entry); return value; });
  const shift = current < 0 ? HERO_SHIFT : -tops[current];
  return (
    <div ref={root} class={`cinema-stage${compact ? " compact" : ""}${current < 0 ? " on-stage" : ""}`} data-focus-zone="cinema"
      onKeyDown={keydown} onFocusIn={focusin} onPointerMove={pointermove} onWheel={wheel}>
      {!compact && <Billboard feature={feature} headline={headline} rested={rested} context={context} />}
      {actions && <div class="cinema-actions">{actions}</div>}
      <div class="cinema-rows">
        <div class="cinema-track" style={{ transform: `translate3d(0,${shift}px,0)` }}>
          {rows.map((entry, index) => {
            if (index < current - 1 || index > Math.max(current, 0) + 2) return null;
            const [column, offset] = at(entry);
            return <Row key={entry.id} row={entry} top={tops[index]} column={column} offset={offset} visible={visible(entry)}
              focused={index === current} past={index < current} context={context} openAt={openAt} turn={turn} />;
          })}
        </div>
      </div>
    </div>
  );
}

function Billboard({ feature, headline, rested, context }: {
  feature: Item | null; headline?: Headline; rested: { item: Item; row: CinemaRow } | null; context: CinemaContext;
}) {
  const chosen = rested && rested.row.kind !== "chips" && rested.row.kind !== "cast" ? rested : null;
  const item = chosen?.item || null;
  // Episodes on a title page keep the picture of their series.
  const inSeries = !!item && item.kind === "episode" && chosen!.row.kind === "wide";
  const title = item && !inSeries ? context.subject(item) : feature;
  const info = useInfo(title, context.load, item ? 250 : 0);
  const program = item?.kind === "live" ? context.program(item) : undefined;
  if (!title && !headline) return null;
  const art = info?.backdrop || "";
  const words = title ? titleParts(title.name) : null;
  const shown: Headline = inSeries ? {
    eyebrow: words?.title, title: item!.name, text: item!.description,
  } : item?.kind === "live" ? {
    eyebrow: t("LIVE-TV", "LIVE TV"), title: item.name, text: program?.description,
    facts: program ? [`${context.time(program.start)} – ${context.time(program.end)}`, program.title] : [],
  } : title && (item || !headline?.title) ? {
    eyebrow: item?.kind === "episode" ? `${t("WEITERSCHAUEN", "CONTINUE WATCHING")} · ${item.name}` : headline?.eyebrow && !item ? headline.eyebrow
      : title.kind === "series" ? t("SERIE", "SERIES") : t("FILM", "MOVIE"),
    title: words!.title, text: info?.plot || title.description, facts: [...facts(title, info), ...(item ? [] : headline?.facts || [])],
  } : headline!;
  return <>
    {title && title.kind !== "live" && (art || (title.logo && info !== undefined && !info?.waiting)) && <Art source={art || sizedArt(title.logo, 780)} poster={!art} />}
    {item?.kind === "live" && item.logo && <span class="cinema-channel"><img key={item.logo} src={tvMediaUrl(item.logo)} alt=""
      onError={(event) => { event.currentTarget.hidden = true; }} /></span>}
    <div class="cinema-shade" aria-hidden="true" />
    <div class="cinema-copy">
      {shown.eyebrow && <span class="cinema-eyebrow">{shown.eyebrow}</span>}
      <h1>{shown.title}</h1>
      {!!shown.facts?.length && <p class="cinema-facts">{shown.facts.map((fact) => <span key={fact}>{fact}</span>)}</p>}
      {shown.text && <p class="cinema-text">{shown.text}</p>}
    </div>
  </>;
}

export function CinemaTitle({ item, episodes, episodeLoad, reloadEpisodes, history, related, marked, context, toggle, play, ask, openRelated }: {
  item: Item;
  episodes: Item[];
  episodeLoad: EpisodeLoad;
  reloadEpisodes: () => void;
  history: Watched[];
  related: Item[];
  marked: boolean;
  context: CinemaContext;
  toggle: (item: Item) => void;
  play: (item: Item, position: number, untracked?: boolean) => void;
  /** Plays a series, or first asks which episode. */
  ask: (item: Item, position: number) => void;
  openRelated: (item: Item) => void;
}) {
  const series = item.kind === "series";
  const seasons = useMemo(() => [...new Set(episodes.map((episode) => episode.season ?? 1))].sort((a, b) => a - b), [episodes]);
  const target = useMemo(() => series ? resumeEpisode(episodes, history) : null, [series, episodes, history]);
  const [chosen, setChosen] = useState<number | null>(null);
  const season = chosen ?? target?.item.season ?? seasons[0] ?? 1;
  const watched = series ? target : { item, position: history.find((entry) => itemKey(entry.item) === itemKey(item))?.position || 0 };
  const resuming = !!watched && watched.position >= policy.resumeMinimumSeconds;
  const info = useInfo(item, context.load, 0);
  const shown = useMemo(() => episodes.filter((episode) => (episode.season ?? 1) === season), [episodes, season]);
  const pictures = useEpisodePictures(shown, season, info, item.logo);
  const rows = useMemo(() => {
    const list: CinemaRow[] = [];
    if (seasons.length > 1) list.push({ id: "seasons", title: t("Staffeln", "Seasons"), kind: "chips",
      items: seasons.map((value) => ({ id: `season-${value}`, kind: "series", name: `${t("Staffel", "Season")} ${value}`,
        category: String(value), logo: "", url: value === season ? "selected" : "" })) });
    if (shown.length) list.push({ id: `episodes-${season}`, title: seasons.length > 1 ? `${t("Folgen", "Episodes")} · ${t("Staffel", "Season")} ${season}` : t("Folgen", "Episodes"),
      kind: "wide", items: shown.map((episode) => ({ ...episode, preview: pictures.of(episode)[0] || "" })) });
    if (info?.cast.length) list.push({ id: "cast", title: t("Cast", "Cast"), kind: "cast",
      items: info.cast.map((person) => ({ id: `cast-${person.name}`, kind: "vod", name: person.name, category: "", logo: person.photo, url: "", description: person.role, genre: person.credit })) });
    if (related.length) list.push({ id: "related", title: t("Mehr davon", "More like this"), kind: "poster", items: related });
    return list;
  }, [shown, seasons, season, related, info, pictures]);
  // The rows open at the season and episode to watch next.
  const start = useMemo(() => ({
    seasons: Math.max(0, seasons.indexOf(season)),
    [`episodes-${season}`]: !target || target.item.season !== season ? 0
      : Math.max(0, episodes.filter((episode) => (episode.season ?? 1) === season).findIndex((episode) => itemKey(episode) === itemKey(target.item))),
  }), [episodes, seasons, season, target]);
  const id = `title:${itemKey(item)}`;
  useEffect(() => () => { places.delete(id); }, [id]);
  // A related title replaces the page the focus stood on.
  useLayoutEffect(() => { focusStage(); }, []);
  const waiting = series && !episodes.length;
  return (
    <section class="cinema-title" role="dialog" aria-label={item.name}>
      <CinemaStage key={id} id={id} start={start} rows={rows} feature={item} context={context}
        headline={{ title: "", facts: seasons.length ? [seasons.length === 1 ? t("1 Staffel", "1 season") : fmt(t("{count} Staffeln", "{count} seasons"), { count: seasons.length })] : [] }}
        dwell={(entry, row) => { if (row.id === "seasons") setChosen(Number(entry.category)); }}
        open={(entry, row) => {
          if (row.id === "seasons") setChosen(Number(entry.category));
          else if (row.id === "related") openRelated(entry);
          else if (row.id === "cast") return;
          else {
            const saved = history.find((value) => itemKey(value.item) === itemKey(entry));
            play(entry, saved && saved.duration - saved.position > 60 ? saved.position : 0);
          }
        }}
        actions={<>
          <button class="primary" aria-disabled={waiting && episodeLoad !== "failed"} onClick={() => {
            if (waiting) { if (episodeLoad === "failed") reloadEpisodes(); }
            else if (watched) (series ? ask : play)(watched.item, resuming ? watched.position : 0);
          }}>
            {waiting ? (episodeLoad === "failed" ? t("Folgen erneut laden", "Reload episodes")
              : episodeLoad === "ready" ? t("Keine Folgen verfügbar.", "No episodes available.") : t("Folgen werden geladen …", "Loading episodes…"))
              : `▶ ${resuming && !series ? t("Fortsetzen", "Resume") : t("Abspielen", "Play")}`}
            {series && target && <small>{target.item.name}</small>}
          </button>
          {resuming && !series && <button onClick={() => watched && play(watched.item, 0)}>{t("Von vorne", "From the start")}</button>}
          {info?.trailer && <TrailerButton item={item} url={info.trailer} play={play} />}
          <button aria-pressed={marked} onClick={() => toggle(item)}>{marked ? "✓" : "+"} {t("Meine Liste", "My list")}</button>
          {series && episodes.length > 1 && <button onClick={() => play(episodes[Math.floor(Math.random() * episodes.length)], 0, true)}>
            {t("Zufällige Folge", "Random episode")}</button>}
        </>} />
    </section>
  );
}

const KEYS = [..."abcdefghijklmnopqrstuvwxyz1234567890"];
const COLUMNS = 6;
export function CinemaSearch({ catalog, query, setQuery, suggestions, context, open }: {
  catalog: Catalog;
  query: string;
  setQuery: (query: string) => void;
  suggestions: CinemaRow[];
  context: CinemaContext;
  open: (item: Item, row: CinemaRow) => void;
}) {
  const pad = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(query);
  // Every key redraws the field at once, the big search follows when typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 160);
    return () => clearTimeout(timer);
  }, [query]);
  const searching = !!settled.trim();
  const rows = useMemo<CinemaRow[]>(() => {
    if (!searching) return suggestions.filter((row) => /^(top|new)-/.test(row.id)).map((row) => ({ ...row, more: undefined, captions: true }));
    const found: CinemaRow[] = [
      { id: "found-vod", title: t("Filme", "Movies"), kind: "poster", items: searchCatalog(catalog.vod, settled), captions: true },
      { id: "found-series", title: t("Serien", "Series"), kind: "poster", items: searchCatalog(catalog.series, settled), captions: true },
      { id: "found-live", title: t("Sender", "Channels"), kind: "wide", items: searchCatalog(catalog.live, settled) },
    ];
    const wanted = settled.trim().toLowerCase();
    const rank = (row: CinemaRow) => titleParts(row.items[0].name).title.toLowerCase().startsWith(wanted) ? 0 : 1;
    return found.filter((row) => row.items.length).sort((a, b) => rank(a) - rank(b));
  }, [searching, settled, suggestions, catalog.vod, catalog.series, catalog.live]);
  const buttons = () => [...pad.current!.querySelectorAll<HTMLElement>("input,button")];
  const lastKey = useRef<HTMLElement | null>(null);
  const focusPad = () => (lastKey.current?.isConnected ? lastKey.current : buttons()[4])?.focus({ preventScroll: true });
  useLayoutEffect(() => { focusPad(); }, []);
  const type = (text: string) => setQuery(query + text);
  const keydown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement && !target.readOnly) return;
    if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault(); event.stopPropagation(); type(event.key.toLowerCase()); return;
    }
    if (event.key === "Backspace" && query) { event.preventDefault(); event.stopPropagation(); setQuery(query.slice(0, -1)); return; }
    if (!event.key.startsWith("Arrow") || !pad.current?.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    // field, three wide keys, then the grid
    const all = buttons(), index = all.indexOf(target), grid = index - 4;
    let next: number;
    if (event.key === "ArrowRight") {
      if (index === 0 || index === 3 || (grid >= 0 && grid % COLUMNS === COLUMNS - 1)) { focusStage(); return; }
      next = index + 1;
    } else if (event.key === "ArrowLeft") {
      if (index === 0 || index === 1 || (grid >= 0 && grid % COLUMNS === 0)) return;
      next = index - 1;
    } else if (event.key === "ArrowUp") {
      if (index === 0) { focusNavigation(); return; }
      next = index < 4 ? 0 : grid < COLUMNS ? 1 + Math.floor((grid % COLUMNS) / 2) : index - COLUMNS;
    } else next = index === 0 ? 1 : index < 4 ? 4 + (index - 1) * 2 : index + COLUMNS;
    all[next]?.focus({ preventScroll: true });
  };
  return (
    <div class="cinema-search" onKeyDown={keydown}>
      <div class="cinema-pad" ref={pad} data-focus-zone="cinema-pad"
        onFocusIn={(event) => { lastKey.current = event.target as HTMLElement; }}>
        <TVInput class="header-search-field" type="search" placeholder={t("Filme, Serien, Sender", "Movies, series, channels")}
          aria-label={t("Suchen", "Search titles")} value={query} onInput={(event) => setQuery(event.currentTarget.value)} />
        <div class="cinema-keys-wide">
          <button onClick={() => type(" ")}>{t("Leerzeichen", "Space")}</button>
          <button aria-label={t("Zeichen löschen", "Delete character")} onClick={() => setQuery(query.slice(0, -1))}>⌫</button>
          <button onClick={() => setQuery("")}>{t("Leeren", "Clear")}</button>
        </div>
        <div class="cinema-keys">
          {KEYS.map((key) => <button key={key} onClick={() => type(key)}>{key}</button>)}
        </div>
      </div>
      {rows.length ? <CinemaStage key={searching ? settled : "suggestions"} id={`search:${settled}`} compact rows={rows} feature={null} context={context}
        open={open} left={focusPad} />
        : <div class="cinema-nothing" role="status">
          <h1>{t("Keine passenden Titel", "No matching titles")}</h1>
          <p>{t("Versuche einen anderen Suchbegriff.", "Try a different search term.")}</p>
        </div>}
    </div>
  );
}
