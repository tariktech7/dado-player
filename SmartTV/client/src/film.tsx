// Facts, cast and trailer of one film. Shared by the film page of all styles.
import { useEffect, useState } from "preact/hooks";
import { CastMember, Item, TRAILER, TitleInfo, itemKey } from "./types";
import { sizedArt, titleParts } from "./cinema-data";
import { tvMediaUrl } from "./google-tv";
import connectConfig from "../../../connect/public-config.json" with { type: "json" };
import { castMembers, safeImage } from "./api";
import { fmt, t } from "./i18n";

export type LoadInfo = (item: Item) => Promise<TitleInfo | null>;

const portraits = new Map<string, { photo: string; credit: string } | null>();
/** Names without a picture on IMDb. Dado Connect looks them up in free picture sources. */
async function castPhotos(cast: CastMember[]): Promise<CastMember[] | null> {
  const open = cast.filter((person) => !person.photo && !portraits.has(person.name)).map((person) => person.name);
  if (open.length) try {
    const answer = await fetch(`${connectConfig.apiUrl}/people.json?${open.map((name) => `n=${encodeURIComponent(name)}`).join("&")}`, { credentials: "omit" });
    if (!answer.ok) return null;
    const people = (await answer.json()).people || {};
    if (portraits.size > 3000) portraits.clear();
    for (const name of open) {
      const found = people[name], photo = safeImage(found?.photo);
      portraits.set(name, photo ? { photo, credit: String(found.credit || "").slice(0, 100) } : null);
    }
  } catch { return null; }
  const filled = cast.map((person) => person.photo ? person : { ...person, ...portraits.get(person.name) });
  return filled.some((person, i) => person.photo !== cast[i].photo) ? filled : null;
}

/** What Dado Connect finds on IMDb for this title. Texts stay with the provider, which has them in the right language. */
async function onlineFacts(kind: string, info: TitleInfo): Promise<TitleInfo> {
  if (!info.tmdb) return info;
  try {
    const answer = await fetch(`${connectConfig.apiUrl}/title.json?k=${kind}&t=${info.tmdb}`, { credentials: "omit" });
    if (!answer.ok) return info;
    const found = await answer.json(), cast = castMembers(found.cast), photos = (list: CastMember[]) => list.filter((person) => person.photo).length;
    return { ...info, trailer: safeImage(found.trailer), backdrop: info.backdrop || safeImage(found.backdrop), rating: info.rating || Number(found.rating) || 0,
      cast: !info.cast.length || photos(cast) > photos(info.cast) ? cast : info.cast };
  } catch { return info; }
}

/** undefined while the answer is still on its way. */
export function useInfo(item: Item | null, load: LoadInfo, delay: number): TitleInfo | null | undefined {
  const [result, setResult] = useState<{ key: string; info: TitleInfo | null } | null>(null);
  const key = item && (item.kind === "vod" || item.kind === "series") ? itemKey(item) : "";
  useEffect(() => {
    if (!key || !item) return;
    let active = true;
    const timer = setTimeout(() => {
      load(item).then((info) => {
        if (!active) return;
        setResult({ key, info });
        if (info) void onlineFacts(item.kind, info).then(async (more) => {
          if (active && more !== info) setResult({ key, info: more });
          const cast = active && more.cast.some((person) => !person.photo) && await castPhotos(more.cast);
          if (active && cast) setResult({ key, info: { ...more, cast } });
        });
      }).catch(() => { if (active) setResult({ key, info: null }); });
    }, delay);
    return () => { active = false; clearTimeout(timer); };
  }, [key]);
  return !key ? null : result?.key === key ? result.info : undefined;
}

const STAR = "M12 1.8l3.1 6.6 7.1.9-5.2 5 1.3 7.1L12 17.9l-6.3 3.5L7 14.3l-5.2-5 7.1-.9z";
function Stars({ rating }: { rating: number }) {
  const half = Math.round(rating);
  return <span class="film-stars" role="img" aria-label={`${rating.toFixed(1)} / 10`}>
    {[0, 1, 2, 3, 4].map((star) => <svg key={star} viewBox="0 0 24 24" aria-hidden="true">
      <path class="film-star-empty" d={STAR} />
      {half > star * 2 && <path d={STAR} style={half === star * 2 + 1 ? { clipPath: "inset(0 50% 0 0)" } : undefined} />}
    </svg>)}
    <span aria-hidden="true">{rating.toFixed(1)}</span>
  </span>;
}

export function FilmFacts({ item, info }: { item: Item; info?: TitleInfo | null }) {
  const parts = titleParts(item.name);
  const rating = info?.rating || item.rating || 0, year = info?.year || item.year || parts.year;
  const genre = info?.genre || item.genre, minutes = info?.minutes;
  return <div class="film-facts">
    {rating > 0 && rating <= 10 && <Stars rating={rating} />}
    {year && <span class="film-year">{year}</span>}
    {!!minutes && <span class="film-time">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 6v6.5l4 2.5" /></svg>
      {fmt(t("{count} Min.", "{count} min"), { count: minutes })}
    </span>}
    {genre && <span>{genre}</span>}
    {parts.quality && <span>{parts.quality}</span>}
  </div>;
}

/** A portrait, or the initials when the provider only names the person. */
export function Portrait({ person }: { person: CastMember }) {
  const initials = person.name.split(/\s+/).filter(Boolean).map((word) => [...word][0]);
  return <>
    <span class="film-initials" aria-hidden="true">{(initials[0] || "") + (initials.length > 1 ? initials[initials.length - 1] : "")}</span>
    {person.photo && <img src={tvMediaUrl(sizedArt(person.photo, 342))} alt="" loading="lazy" decoding="async"
      onError={(event) => { event.currentTarget.hidden = true; }} />}
    <span class="film-person"><strong>{person.name}</strong>{person.role && <small>{person.role}</small>}
      {person.credit && <small class="film-credit">{fmt(t("Foto: {credit}", "Photo: {credit}"), { credit: person.credit })}</small>}</span>
  </>;
}

export function FilmCast({ cast }: { cast: CastMember[] }) {
  if (!cast.length) return null;
  return <section class="film-cast" aria-label={t("Cast", "Cast")}>
    <h3>{t("Cast", "Cast")}</h3>
    <div class="series-rail film-people" role="list">
      {cast.map((person) => <div key={person.name} class="film-card" role="listitem" tabIndex={0}><Portrait person={person} /></div>)}
    </div>
  </section>;
}

/** Plays like any film, but leaves no trace in the history. */
export function TrailerButton({ item, url, play }: { item: Item; url: string; play: (item: Item, position: number, untracked: boolean) => void }) {
  return <button class="film-trailer" onClick={() => play({ id: TRAILER + item.id, kind: "vod", name: titleParts(item.name).title, category: item.category, logo: item.logo, url }, 0, true)}>
    {t("Trailer ansehen", "Watch trailer")}</button>;
}
