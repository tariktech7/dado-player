import type { ComponentChildren, RefObject } from "preact";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";
import { createPortal } from "preact/compat";
import { Item, Category, TitleInfo, Watched, itemKey } from "./types";
import { POSTER_GAP, isBackKey } from "./platform";
import { useEpisodeFrames } from "./episode-frames";
import { tvMediaUrl } from "./google-tv";
import { FavoriteMark } from "./favorite-mark";
import { sizedArt, titleParts } from "./cinema-data";
import { FilmCast, FilmFacts, TrailerButton, useEpisodePictures, useInfo, type LoadInfo } from "./film";
import policy from '../../../shared/product-policy.json' with { type: 'json' };

export function resumeEpisode(episodes: Item[], history: Watched[]) {
  const ordered = [...episodes].sort(
    (a, b) =>
      (a.season || 0) - (b.season || 0) ||
      (a.episode || 0) - (b.episode || 0) ||
      a.id.localeCompare(b.id),
  );
  const watched = [...history]
    .sort((a, b) => b.at - a.at)
    .find((h) => ordered.some((e) => itemKey(e) === itemKey(h.item)));
  const index = watched
    ? ordered.findIndex((e) => itemKey(e) === itemKey(watched.item))
    : 0;
  if (!ordered.length) return null;
  if (
    watched &&
    watched.position > 0 &&
    watched.duration > 0 &&
    watched.duration - watched.position <= policy.resumeEndMarginSeconds
  )
    return { item: ordered[index + 1] || ordered[0], position: 0 };
  return { item: ordered[index], position: watched?.position || 0 };
}

export type EpisodeLoad = "loading" | "ready" | "failed";

export function EpisodePicker({episodes, history, play, playDirect, t, actions, trailer, people, info, previews, seriesCover, profileId, episodeLoad, reloadEpisodes}: {
  episodes: Item[];
  history: Watched[];
  play: (item: Item, position: number) => void;
  playDirect: (item: Item, position: number, untracked?: boolean) => void;
  t: (de: string, en: string) => string;
  actions?: ComponentChildren;
  trailer?: ComponentChildren;
  people?: ComponentChildren;
  info: TitleInfo | null | undefined;
  previews: boolean;
  profileId: string;
  seriesCover: string;
  episodeLoad: EpisodeLoad;
  reloadEpisodes: () => void;
}) {
  const ordered = useMemo(() => [...episodes].sort((a, b) =>
    (a.season ?? 1) - (b.season ?? 1) || (a.episode ?? 1) - (b.episode ?? 1) || a.id.localeCompare(b.id)
  ), [episodes]);
  const seasons = useMemo(() => [...new Set(ordered.map(e => e.season ?? 1))], [ordered]);
  const target = useMemo(() => resumeEpisode(ordered, history), [ordered, history]);
  const [chosenSeason, setChosenSeason] = useState<number | null>(null);
  const season = chosenSeason ?? target?.item.season ?? seasons[0] ?? 1;
  const tabs = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => ordered.filter(e => (e.season ?? 1) === season), [ordered, season]);
  const pictures = useEpisodePictures(rows, season, info, seriesCover);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const picture = (episode: Item) => pictures.of(episode).find(url => !broken.has(url)) || "";
  // A frame costs the provider's only connection, so it is the last resort.
  const bare = useMemo(() => rows.map(episode => picture(episode) ? undefined : episode), [rows, pictures, broken]);
  const frames = useEpisodeFrames(bare, list, previews && pictures.ready, profileId);
  const watched = useMemo(() => new Map(history.map(h => [itemKey(h.item), h])), [history]);

  useLayoutEffect(() => {
    const rail = tabs.current;
    const selected = rail?.querySelector<HTMLElement>(".selected");
    if (!rail || !selected) return;
    if (selected.offsetLeft < rail.scrollLeft) rail.scrollLeft = selected.offsetLeft - 4;
    if (selected.offsetLeft + selected.offsetWidth > rail.scrollLeft + rail.clientWidth)
      rail.scrollLeft = selected.offsetLeft + selected.offsetWidth - rail.clientWidth + 4;
  }, [season, seasons]);
  useLayoutEffect(() => {
    const rail = list.current;
    if (!rail) return;
    const current = rail.querySelector<HTMLElement>('[aria-current="true"]');
    rail.scrollLeft = current ? Math.max(0, current.offsetLeft + current.offsetWidth - rail.clientWidth + 8) : 0;
  }, [rows, target?.item.id]);

  return (
    <div class="series-episodes">
      <div class="movie-actions series-actions">
        <button class="primary movie-play series-play" disabled={!target && episodeLoad !== "failed"}
          onClick={() => {
            if (episodeLoad === "failed") reloadEpisodes();
            else if (target) { frames.stop(); playDirect(target.item, target.position); }
          }}>
          {episodeLoad === "failed" ? t("Folgen erneut laden", "Reload episodes") : `▶ ${t("Abspielen", "Play")}`}
        </button>
        {trailer}
        {!!ordered.length && <button class="series-random" onClick={() => {
          const episode = ordered[Math.floor(Math.random() * ordered.length)];
          if (episode) { frames.stop(); playDirect(episode, 0, true); }
        }}>{t("Zufällige Folge", "Random episode")}</button>}
        {actions}
      </div>
      {people}
      {ordered.length ? <>
        <h3>{t("Staffeln", "Seasons")}</h3>
        <div ref={tabs} class="season-buttons series-rail" role="group" aria-label={t("Staffeln", "Seasons")}>
          {seasons.map(s => (
            <button key={s} data-focus-key={`season:${s}`} class={s === season ? "selected" : ""}
              aria-pressed={s === season} onClick={() => setChosenSeason(s)}>
              {t("Staffel", "Season")} {s}
            </button>
          ))}
        </div>
        <div ref={list} class="episode-list series-rail" role="group" aria-label={t("Folgen", "Episodes")}>
          {rows.map((e, index) => {
            const saved = watched.get(itemKey(e));
            const found = previews ? picture(e) : "";
            const image = found || (previews ? frames.image(e) : "");
            const drop = () => setBroken(old => new Set(old).add(found));
            const active = target && itemKey(target.item) === itemKey(e);
            const progress = saved && saved.duration > 0
              ? Math.max(0, Math.min(1, saved.position / saved.duration)) : 0;
            return (
              <button key={e.id} data-episode-index={index} data-focus-key={itemKey(e)} aria-current={active ? "true" : undefined}
                onClick={() => { frames.stop(); play(e, saved?.position || 0); }}>
                <span class="episode-art" aria-hidden="true">
                  <span class="episode-number">{e.episode ?? 1}</span>
                  {image && <img key={image} src={tvMediaUrl(image)} alt="" loading="lazy" decoding="async"
                    onLoad={event => {
                      const img = event.currentTarget;
                      if (found && img.naturalWidth < img.naturalHeight * 1.25) drop();
                    }}
                    onError={event => { if (found) drop(); else event.currentTarget.hidden = true; }} />}
                  {progress > 0 && <progress value={progress} max={1} />}
                </span>
                <strong>{t("Folge", "Episode")} {e.episode ?? 1}</strong>
              </button>
            );
          })}
        </div>
      </> : <div class="series-pending">{episodeLoad !== "failed" && <p role="status">{episodeLoad === "ready"
        ? t("Keine Folgen verfügbar.", "No episodes available.")
        : t("Folgen werden geladen …", "Loading episodes…")}</p>}</div>}
    </div>
  );
}

function Description({ text, action, t }: { text: string; action?: string; t: (de: string, en: string) => string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null),
    close = useRef<HTMLButtonElement>(null),
    copy = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (open) close.current?.focus();
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (isBackKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      } else if (copy.current && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        e.stopPropagation();
        copy.current.scrollTop += e.key === "ArrowUp" ? -128 : 128;
      }
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [open]);
  return (
    <>
      {!action && <p class="description-excerpt">
        {text || t("Informationen werden vom Anbieter bereitgestellt.", "Information is provided by the provider.")}
      </p>}
      {text && (
        <button ref={trigger} class="read-more" onClick={() => setOpen(true)}>
          {action || t("Mehr lesen", "Read more")}
        </button>
      )}
      {open &&
        createPortal(
          <div class="scrim">
            <section
              class="modal glass description-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={t("Beschreibung", "Description")}
            >
              <h2>{t("Beschreibung", "Description")}</h2>
              <p class="modal-copy" ref={copy}>{text}</p>
              <div class="modal-actions">
                <button ref={close} onClick={() => {
                  setOpen(false);
                  trigger.current?.focus();
                }}>
                  {t("Schließen", "Close")}
                </button>
              </div>
            </section>
          </div>,
          document.getElementById("app")!,
        )}
    </>
  );
}

// Only the viewport and adjacent rows exist in the DOM, irrespective of catalogue size.
/** The poster in a handful of pixels. Stretched over the wide tile it is a soft
 *  glow in the poster's own colours, without the cost of a blur filter on a TV. */
function glow(image: HTMLImageElement) {
  const canvas = image.parentElement?.querySelector("canvas"), paint = canvas?.getContext("2d");
  if (!canvas || !paint) return;
  const height = image.naturalWidth * canvas.height / canvas.width;
  paint.drawImage(image, 0, Math.max(0, (image.naturalHeight - height) / 3), image.naturalWidth, height, 0, 0, canvas.width, canvas.height);
}
function PosterGrid({
  items,
  selected,
  select,
  favoriteKeys,
  emptyMessage,
  emptyAction,
  resetKey,
}: {
  items: Item[];
  selected: Item | null;
  select: (i: Item) => void;
  favoriteKeys: ReadonlySet<string>;
  emptyMessage: string;
  emptyAction?: ComponentChildren;
  resetKey: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0),
    [height, setHeight] = useState(700);
  // Four columns, two full rows and a quarter of the next, labels included.
  const columns = 4,
    cardHeight = Math.max(200, Math.floor((height - 4 - 2 * POSTER_GAP) / 2.25)),
    rowHeight = cardHeight + POSTER_GAP;
  useLayoutEffect(() => {
    const el = root.current!;
    const resize = () => {
      // The on-screen keyboard covers the grid for a moment. Keep its size.
      if (el.clientHeight && !document.getElementById("app")?.classList.contains("keyboard-open")) setHeight(el.clientHeight);
    };
    resize();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(resize);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useLayoutEffect(() => {
    if (root.current) root.current.scrollTop = 0;
    setTop(0);
  }, [resetKey]);
  const previousRow = useRef(rowHeight);
  useLayoutEffect(() => {
    if (previousRow.current !== rowHeight && root.current) {
      const next = Math.round(root.current.scrollTop / previousRow.current) * rowHeight;
      root.current.scrollTop = next;
      setTop(next);
      previousRow.current = rowHeight;
    }
  }, [rowHeight]);
  const selectRef = useRef(select);
  selectRef.current = select;
  const selectedId = selected?.id ?? null;
  const totalRows = Math.ceil(items.length / columns);
  const start = Math.max(0, Math.floor(top / rowHeight) - 1),
    end = Math.min(
      totalRows,
      start + Math.ceil(height / rowHeight) + 3,
    );
  const cards = useMemo(() => {
    const offset = start * columns;
    return items.slice(offset, end * columns).map((i, n) => {
      const key = itemKey(i);
      const isFavorite = favoriteKeys.has(key);
      return (
        <button
          key={key}
          data-grid-index={offset + n}
          data-focus-key={key}
          data-favorite={isFavorite}
          class={`catalog-poster ${selectedId === i.id ? "selected" : ""}`}
          onClick={() => selectRef.current(i)}
        >
          <span class="poster-art">
            <span class="poster-favorite"><FavoriteMark marked={isFavorite} /></span>
            {i.logo && <canvas class="poster-glow" width={8} height={6} />}
            {i.logo ? (
              <img
                src={tvMediaUrl(sizedArt(i.logo, 342))}
                alt=""
                loading="lazy"
                decoding="async"
                onLoad={(e) => glow(e.currentTarget)}
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden";
                }}
              />
            ) : (
              <span>▷</span>
            )}
          </span>
          <strong>{i.name}</strong>
        </button>
      );
    });
  }, [items, start, end, columns, selectedId, favoriteKeys]);
  return (
    <div
      ref={root}
      class="catalog-title-list"
      data-empty={!items.length ? "" : undefined}
      onScroll={(e) => { const next = Math.floor(e.currentTarget.scrollTop / rowHeight) * rowHeight; setTop(old => old === next ? old : next); }}
    >
      {items.length > 0 && (
        <div style={{ height: totalRows * rowHeight, position: "relative" }}>
          <div
            class="catalog-grid"
            data-focus-grid={columns}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              transform: `translate3d(0, ${start * rowHeight}px, 0)`,
              "--catalog-poster-row-height": `${cardHeight}px`,
              "--catalog-poster-gap": `${POSTER_GAP}px`,
            }}
          >
            {cards}
          </div>
        </div>
      )}
      {!items.length && (
        <div class="empty-view">
          <p>{emptyMessage}</p>
          {emptyAction}
        </div>
      )}
    </div>
  );
}

export function CatalogBrowser({
  profileId,
  legend,
  kind,
  t,
  classic,
  items,
  categories,
  category,
  setCategory,
  query,
  selected,
  select,
  close,
  favorites,
  detail,
  loadInfo,
  episodes,
  episodeLoad,
  reloadEpisodes,
  history,
  watchHistory,
  toggle,
  play,
  playDirect,
  allowEpisodePreviews,
  emptyReason,
  onReload,
}: {
  profileId: string;
  legend: import("preact").ComponentChildren;
  kind: "series" | "vod";
  t: (de: string, en: string) => string;
  classic: boolean;
  items: Item[];
  categories: Category[];
  category: string;
  setCategory: (c: string) => void;
  query: string;
  selected: Item | null;
  select: (i: Item) => void;
  close: () => void;
  favorites: Item[];
  detail: Item | null;
  loadInfo: LoadInfo;
  episodes: Item[];
  episodeLoad: EpisodeLoad;
  reloadEpisodes: (item: Item) => void;
  history: Watched[];
  watchHistory: boolean;
  toggle: (i: Item) => void;
  play: (i: Item, pos: number) => void;
  allowEpisodePreviews: (entry: Item) => boolean;
  playDirect: (item: Item, position: number, untracked?: boolean) => void;
  emptyReason?: string;
  onReload?: () => void;
}) {
  const favoriteKeys = useMemo(() => new Set(favorites.map(itemKey)), [favorites]);
  const categoryFavorites = category === "favorites" ? favoriteKeys : null;
  const [alphabetic, setAlphabetic] = useState(false);
  const continueIds = useMemo(() => category === "continue" ? new Set(history.flatMap(({item}) =>
    kind === "series" && item.seriesId ? [item.seriesId] : kind === "vod" && item.kind === "vod" ? [item.id] : [],
  )) : null, [category, history, kind]);
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (classic) for (const item of items) counts.set(item.category, (counts.get(item.category) || 0) + 1);
    return counts;
  }, [classic, items]);
  const choices = [
    { id: "favorites", name: t("Favoriten", "Favorites") },
    { id: "all", name: t("Alle Titel", "All titles") },
    ...(classic ? [
      { id: "recent", name: t("Neu hinzugefügt", "Recently added") },
      ...(watchHistory ? [{ id: "continue", name: t("Fortsetzen", "Continue watching") }] : []),
    ] : []),
    ...categories,
  ];
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const result = items.filter(
      (i) =>
        (q.length > 0 || category === "all" || category === "recent" ||
          (category === "favorites"
            ? categoryFavorites?.has(itemKey(i))
            : category === "continue" ? continueIds?.has(i.id) : i.category === category)) &&
        i.name.toLocaleLowerCase().includes(q),
    );
    if (alphabetic) result.sort((left, right) => left.name.localeCompare(right.name));
    else if (category === "recent") result.sort((left, right) => (right.added || 0) - (left.added || 0));
    return result;
  }, [items, category, query, categoryFavorites, continueIds, classic, alphabetic]);
  const item = detail?.id === selected?.id ? detail : selected;
  const preview = useRef<HTMLElement>(null);
  const [activation, setActivation] = useState(0);
  const activated = useRef<{key: string; origin: Element | null; waiting: HTMLElement | null} | null>(null);
  const activate = (value: Item) => {
    activated.current = {key: itemKey(value), origin: document.activeElement, waiting: null};
    select(value);
    setActivation((revision) => revision + 1);
  };
  useLayoutEffect(() => {
    const request = activated.current;
    if (!item || request?.key !== itemKey(item)) return;
    if (document.activeElement !== document.body && document.activeElement !== request.origin && document.activeElement !== request.waiting) {
      activated.current = null;
      return;
    }
    const primary = preview.current?.querySelector<HTMLButtonElement>("button.primary:not(:disabled)");
    if (primary) {
      primary.focus({preventScroll: true});
      activated.current = null;
    } else if (!request.waiting) {
      request.waiting = preview.current?.querySelector<HTMLButtonElement>("button") || null;
      request.waiting?.focus({preventScroll: true});
    }
  }, [activation, item, episodes]);
  const setCategoryRef = useRef(setCategory);
  setCategoryRef.current = setCategory;
  const favLabel = t("Favoriten", "Favorites");
  const allLabel = t("Alle Titel", "All titles");
  const recentLabel = t("Neu hinzugefügt", "Recently added");
  const contLabel = t("Fortsetzen", "Continue watching");
  const categoryButtons = useMemo(() => {
    const list = [
      { id: "favorites", name: favLabel },
      { id: "all", name: allLabel },
      ...(classic ? [
        { id: "recent", name: recentLabel },
        ...(watchHistory ? [{ id: "continue", name: contLabel }] : []),
      ] : []),
      ...categories,
    ];
    const favCount = favorites.filter((i) => i.kind === kind).length;
    return list.map((c) => {
      const n = c.id === "all" ? items.length : c.id === "favorites" ? favCount : categoryCounts.get(c.id);
      return (
        <button
          key={c.id}
          data-focus-key={`category:${c.id}`}
          class={`${category === c.id ? "selected" : ""}${classic && n !== undefined ? " with-category-count" : ""}`}
          title={c.name}
          onClick={() => setCategoryRef.current(c.id)}
        >
          {c.name}
          {classic && n !== undefined && <small class="category-count">{n}</small>}
        </button>
      );
    });
  }, [items, categories, category, classic, favorites, watchHistory, kind, categoryCounts, favLabel, allLabel, recentLabel, contLabel]);
  return (
    <div class="catalog-browser">
      <section class="categories" data-focus-zone="categories">
        <h1>{t("Kategorien", "Categories")}</h1>
        {classic && <div class="classic-catalog-tools">
          <button class="catalog-sort" onClick={() => setAlphabetic(!alphabetic)} aria-pressed={alphabetic}>
            {alphabetic ? t("Sortierung: A–Z", "Sort: A–Z") : t("Sortierung: Anbieter", "Sort: Provider")}
          </button>
        </div>}
        <div class="category-list">
          {categoryButtons}
        </div>
      </section>
      <section class="catalog-titles" data-focus-zone="titles">
        <header class="catalog-heading">
          <h1>{classic ? choices.find((choice) => choice.id === category)?.name : kind === "series" ? t("Serien", "Series") : t("Filme", "Movies")}</h1>
          {legend}
          {!classic && <button class="catalog-sort" onClick={() => setAlphabetic(!alphabetic)} aria-pressed={alphabetic}>
            {alphabetic ? t("Sortierung: A–Z", "Sort: A–Z") : t("Sortierung: Anbieter", "Sort: Provider")}
          </button>}
        </header>
        <PosterGrid items={filtered} selected={selected} select={activate} favoriteKeys={favoriteKeys}
          resetKey={JSON.stringify([category, query, alphabetic])}
          emptyMessage={
            !query.trim() && category === "all" && items.length === 0
              ? `${kind === "series"
                  ? t("Dein Anbieter hat keine Serien geliefert.", "Your provider did not return any series.")
                  : t("Dein Anbieter hat keine Filme geliefert.", "Your provider did not return any movies.")}${emptyReason ? ` ${emptyReason}` : ""}`
              : t("Keine passenden Titel.", "No matching titles.")
          }
          emptyAction={
            !query.trim() && category === "all" && items.length === 0 && onReload ? (
              <button type="button" onClick={onReload}>{t("Erneut laden", "Reload")}</button>
            ) : undefined
          } />
      </section>
      {item && <TitleDetail item={item} loadInfo={loadInfo} profileId={profileId} t={t} panel={preview} close={close}
        episodeLoad={episodeLoad} reloadEpisodes={() => reloadEpisodes(item)}
        episodes={episodes} history={history} marked={favoriteKeys.has(itemKey(item))}
        toggle={toggle} play={play} playDirect={playDirect} previews={allowEpisodePreviews(item)} />}
    </div>
  );
}


export function TitleDetail({item, loadInfo, profileId, t, panel, close, episodes, history, marked, toggle, play, playDirect, previews, episodeLoad, reloadEpisodes}: {
  profileId: string;
  item: Item;
  loadInfo: LoadInfo;
  t: (de: string, en: string) => string;
  panel: RefObject<HTMLElement>;
  close: () => void;
  episodes: Item[];
  history: Watched[];
  marked: boolean;
  previews: boolean;
  episodeLoad: EpisodeLoad;
  reloadEpisodes: () => void;
  toggle: (item: Item) => void;
  play: (item: Item, position: number) => void;
  playDirect: (item: Item, position: number, untracked?: boolean) => void;
}) {
  const position = item.kind === "vod" ? history.find(h => itemKey(h.item) === itemKey(item))?.position || 0 : 0;
  const favorite = <button class="favorite-toggle" aria-label={t("Favorit", "Favorite")}
    aria-pressed={marked} onClick={() => toggle(item)}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill={marked ? "currentColor" : "none"}
      stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
      <path d="M12 20.5 3.7 12a5 5 0 0 1 7.1-7L12 6.2 13.2 5a5 5 0 0 1 7.1 7Z" />
    </svg>
  </button>;
  if (item.kind === "vod") return <FilmPage key={itemKey(item)} item={item} loadInfo={loadInfo} t={t} panel={panel} close={close}
    favorite={favorite} play={() => play(item, position)} playDirect={playDirect} />;
  return <SeriesPage key={itemKey(item)} item={item} loadInfo={loadInfo} profileId={profileId} t={t} panel={panel} close={close}
    episodes={episodes} history={history} favorite={favorite} play={play} playDirect={playDirect} previews={previews}
    episodeLoad={episodeLoad} reloadEpisodes={reloadEpisodes} />;
}

/** The scene behind a title. Without one its poster stands beside the text, never stretched. */
function Scene({item, info}: { item: Item; info: TitleInfo | null | undefined }) {
  const [broken, setBroken] = useState("");
  const backdrop = info?.backdrop || "";
  if (backdrop && backdrop !== broken) return <img alt="" class="movie-art" src={tvMediaUrl(backdrop)} decoding="async" onError={() => setBroken(backdrop)} />;
  if (info === undefined || info?.waiting || !item.logo) return null;
  return <img alt="" class="film-poster" src={tvMediaUrl(sizedArt(item.logo, 780))} decoding="async"
    onError={(event) => { event.currentTarget.hidden = true; }} />;
}

function SeriesPage({item, loadInfo, profileId, t, panel, close, episodes, history, favorite, play, playDirect, previews, episodeLoad, reloadEpisodes}: {
  item: Item;
  loadInfo: LoadInfo;
  profileId: string;
  t: (de: string, en: string) => string;
  panel: RefObject<HTMLElement>;
  close: () => void;
  episodes: Item[];
  history: Watched[];
  favorite: ComponentChildren;
  play: (item: Item, position: number) => void;
  playDirect: (item: Item, position: number, untracked?: boolean) => void;
  previews: boolean;
  episodeLoad: EpisodeLoad;
  reloadEpisodes: () => void;
}) {
  const info = useInfo(item, loadInfo, 0);
  const plot = info?.plot || item.description || "";
  return (
    <aside ref={panel} class="catalog-details movie-detail film-detail series-detail" data-focus-zone="details">
      <Scene item={item} info={info} />
      <header class="catalog-detail-header">
        <button class="menu-back" onClick={close}>{t("‹ Zurück", "‹ Back")}</button>
      </header>
      <div class="title-copy">
        <h2>{titleParts(item.name).title}</h2>
        <FilmFacts item={item} info={info} />
        {plot && <p>{plot}</p>}
      </div>
      <div class="series-controls">
        <EpisodePicker episodes={episodes} history={history} play={play} playDirect={playDirect} t={t} previews={previews} seriesCover={item.logo} profileId={profileId}
          episodeLoad={episodeLoad} reloadEpisodes={reloadEpisodes} info={info}
          trailer={info?.trailer && <TrailerButton item={item} url={info.trailer} play={playDirect} />}
          people={info?.cast?.length || (info && !info.waiting) ? <FilmCast cast={info?.cast || []} /> : <div class="film-cast-space" />}
          actions={<>{plot && <Description t={t} text={plot} action={t("Mehr lesen", "Read more")} />}{favorite}</>} />
      </div>
    </aside>
  );
}

function FilmPage({item, loadInfo, t, panel, close, favorite, play, playDirect}: {
  item: Item;
  loadInfo: LoadInfo;
  t: (de: string, en: string) => string;
  panel: RefObject<HTMLElement>;
  close: () => void;
  favorite: ComponentChildren;
  play: () => void;
  playDirect: (item: Item, position: number, untracked?: boolean) => void;
}) {
  const info = useInfo(item, loadInfo, 0);
  const [long, setLong] = useState(false);
  const plot = info?.plot || item.description || "";
  const copy = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = copy.current;
    setLong(!!el && el.scrollHeight > el.clientHeight + 4);
  }, [plot]);
  return (
    <aside ref={panel} class="catalog-details movie-detail film-detail" data-focus-zone="details">
      <Scene item={item} info={info} />
      <header class="catalog-detail-header">
        <button class="menu-back" onClick={close}>{t("‹ Zurück", "‹ Back")}</button>
      </header>
      <div class="title-copy">
        <h2>{titleParts(item.name).title}</h2>
        <FilmFacts item={item} info={info} />
        {plot && <p ref={copy}>{plot}</p>}
      </div>
      <div class="movie-actions">
        <button class="primary movie-play" onClick={play}>{t("▶ Abspielen", "▶ Play")}</button>
        {info?.trailer && <TrailerButton item={item} url={info.trailer} play={playDirect} />}
        {long && <Description t={t} text={plot} action={t("Mehr lesen", "Read more")} />}
        {favorite}
      </div>
      <FilmCast cast={info?.cast || []} />
    </aside>
  );
}
