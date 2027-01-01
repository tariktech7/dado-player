// Facts, cast and trailer of one film. Shared by the film page of all styles.
import { createPortal } from "preact/compat";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import qrcode from "qrcode-generator";
import { CastMember, Item, TitleInfo, itemKey } from "./types";
import { sizedArt, titleParts } from "./cinema-data";
import { isBackKey, keepScreenAwake } from "./platform";
import { googleTv, tvCommand, tvMediaUrl } from "./google-tv";
import connectConfig from "../../../connect/public-config.json" with { type: "json" };
import { safeImage, trailerId } from "./api";
import { fmt, languageLocale, t } from "./i18n";

export type LoadInfo = (item: Item) => Promise<TitleInfo | null>;

const portraits = new Map<string, { photo: string; credit: string } | null>();
/** Most providers send names only. Dado Connect looks the names up in free picture sources. */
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

const SPEECH: Record<string, string> = { AT: "de", CH: "de", GER: "de", TUR: "tr", UK: "en", US: "en", GB: "en", ENG: "en", FRA: "fr", ITA: "it", ESP: "es", LAT: "es", BR: "pt", AL: "sq", SE: "sv", DK: "da", GR: "el", CZ: "cs" };
/** "(TR-) Film" is the Turkish version. Without such a mark the language of the app counts. */
export function versionLanguage(name: string): string {
  const mark = /^\s*[|[(]?\s*([A-Z]{2,3})\s*(?:-?\s*[|\])]|\s?[-–:]\s)/.exec(name)?.[1];
  const language = mark && (SPEECH[mark] || (mark.length === 2 ? mark.toLowerCase() : ""));
  return language || languageLocale().slice(0, 2);
}

/** Providers often link something else than the trailer. Dado Connect looks for the official one. */
async function officialTrailer({ kind, name }: Item, { tmdb, trailer }: TitleInfo): Promise<string> {
  if (!tmdb && !trailer) return "";
  try {
    const answer = await fetch(`${connectConfig.apiUrl}/trailer.json?k=${kind}&t=${tmdb}&v=${trailer}&l=${versionLanguage(name)}`, { credentials: "omit" });
    return answer.ok ? trailerId((await answer.json()).id) : "";
  } catch { return ""; }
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
        // The trailer and the photos arrive later, in any order.
        let known = info && { ...info, trailer: "" };
        const add = (more: Partial<TitleInfo>) => { if (active && known) { known = { ...known, ...more }; setResult({ key, info: known }); } };
        setResult({ key, info: known });
        if (!info) return;
        void officialTrailer(item, info).then((trailer) => { if (trailer) add({ trailer }); });
        if (info.cast.some((person) => !person.photo)) void castPhotos(info.cast).then((cast) => { if (cast) add({ cast }); });
      }).catch(() => { if (active) setResult({ key, info: null }); });
    }, delay);
    return () => { active = false; clearTimeout(timer); };
  }, [key]);
  return !key ? null : result?.key === key ? result.info : undefined;
}

/** A trailer that has not started by then will not start on this TV. */
const TRAILER_WAIT_MS = 30_000;
/** Samsung shows a foreign page only if the installed package allows it. Packages before this build do not. */
const packageBlocksTrailers = () => "tizen" in window && (window.dadoTvBoot?.installed.build ?? 0) < 82;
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

/** The official video, always inside the app: in a frame on Samsung and LG, in a window of its own
    on Android TVs, whose packages forbid foreign pages. The code helps where neither works. */
export function TrailerButton({ id }: { id: string }) {
  const [view, setView] = useState<"" | "video" | "code">("");
  const [blocked, setBlocked] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null), close = useRef<HTMLButtonElement>(null),
    stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const image = useMemo(() => {
    if (view !== "code") return "";
    const qr = qrcode(0, "M");
    qr.addData(`https://www.youtube.com/watch?v=${id}`);
    qr.make();
    return qr.createDataURL(8, 32);
  }, [view, id]);
  // TVs play the video on a plane below the page. Whatever the page paints there would cover it.
  const clear = (on: boolean) => document.documentElement.classList.toggle("trailer-open", on);
  const leave = () => { clear(false); setView(""); trigger.current?.focus(); };
  useEffect(() => () => { clear(false); }, []);
  const toggle = () => frame.current?.contentWindow?.postMessage("dado-trailer:toggle", "*");
  useLayoutEffect(() => {
    // Before the focus moves: hidden elements cannot take it.
    clear(view === "video" && !googleTv());
    if (!view) return;
    (view === "video" ? stage.current : close.current)?.focus();
    const key = (event: KeyboardEvent) => {
      if (isBackKey(event)) leave();
      else if (view === "video") { if (event.key === "Enter" && !event.repeat) toggle(); }
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [view]);
  useEffect(() => {
    if (view !== "video") return;
    if (googleTv()) {
      // Older packages do not know the command and stay silent.
      const late = setTimeout(() => setView("code"), 1000);
      const state = (event: Event) => {
        const detail = (event as CustomEvent<string>).detail;
        clearTimeout(late);
        if (detail === "error") setView("code");
        else if (detail === "ended") leave();
      };
      window.addEventListener("dado-trailer", state);
      tvCommand("trailer", { id });
      return () => { clearTimeout(late); window.removeEventListener("dado-trailer", state); };
    }
    const release = keepScreenAwake();
    const late = setTimeout(() => setView("code"), TRAILER_WAIT_MS);
    const message = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      if (event.data === "dado-trailer:playing") clearTimeout(late);
      else if (event.data === "dado-trailer:blocked") setBlocked(true);
      else if (event.data === "dado-trailer:error") setView("code");
      else if (event.data === "dado-trailer:ended") leave();
    };
    window.addEventListener("message", message);
    return () => { clearTimeout(late); window.removeEventListener("message", message); release(); };
  }, [view]);
  const title = t("Trailer ansehen", "Watch trailer");
  return <>
    <button ref={trigger} class="film-trailer" onClick={() => setView(packageBlocksTrailers() ? "code" : "video")}>{title}</button>
    {view === "video" && createPortal(<div ref={stage} class="trailer-stage" tabIndex={0} role="dialog" aria-modal="true" aria-label={title} onClick={toggle}>
      {!googleTv() && <iframe ref={frame} title={title} allow="autoplay; encrypted-media" tabIndex={-1} src={`${connectConfig.apiUrl}/trailer?v=${id}`} />}
    </div>, document.getElementById("app")!)}
    {view === "code" && createPortal(<div class="scrim">
      <section class="modal glass trailer-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        <img src={image} alt={t("QR-Code zum Trailer", "QR code for the trailer")} />
        <p>{packageBlocksTrailers() ? t("Trailer laufen auf diesem Fernseher, sobald Dado Player einmal neu installiert ist. Bis dahin: Scanne den Code mit dem Handy.",
          "Trailers play on this TV once Dado Player has been installed again. Until then, scan the code with your phone.") : blocked ? t("YouTube gibt diesen Trailer hier nicht frei. Scanne den Code, vielleicht läuft er auf dem Handy.",
          "YouTube does not allow this trailer here. Scan the code, it may play on your phone.") : t("Der Trailer startet hier nicht? Scanne den Code mit dem Handy.",
          "The trailer does not start here? Scan the code with your phone.")}</p>
        <div class="modal-actions"><button ref={close} onClick={leave}>{t("Schließen", "Close")}</button></div>
      </section>
    </div>, document.getElementById("app")!)}
  </>;
}
