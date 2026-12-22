import { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { Catalog, Item, Watched, itemKey } from "./types";
import { tvMediaUrl } from "./google-tv";
import { MultiviewIcon } from "./multiview";
import { fmt, t } from "./i18n";

// Every mounted card costs time on each key press, also far off screen. Mount a
// few and add more as the focus gets close to the end. Reached counts survive
// leaving the page, so returning can still focus the card that was left.
const reached = new Map<string, number>();
function useGrowing(id: string, total: number, first: number) {
  const [, render] = useState(0);
  const count = Math.min(total, Math.max(first, reached.get(id) || 0));
  return {
    count,
    onFocusIn: (event: FocusEvent) => {
      const entry = (event.target as HTMLElement).closest("[data-rail-index]");
      const index = Number(entry?.getAttribute("data-rail-index"));
      if (count >= total || !(index >= count - 5)) return;
      reached.set(id, count + 8);
      render(count + 8);
    },
  };
}
export function HomeRail({ id, title, items, card }: {
  id: string;
  title: string;
  items: Item[];
  card: (item: Item) => ComponentChildren;
}) {
  const shown = items.slice(0, 30);
  const { count, onFocusIn } = useGrowing(id, shown.length, 9);
  return (
    <section class="home-section">
      <h2>{title}</h2>
      <div class="card-rail" onFocusIn={onFocusIn}>
        <div class="home-rail-track">
          {shown.slice(0, count).map((item, index) => (
            <span key={itemKey(item)} data-rail-index={index}>{card(item)}</span>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Home({
  name,
  catalog,
  history,
  favorites,
  program,
  play,
  section,
  logo,
  multiview,
}: {
  name: string;
  catalog: Catalog;
  history: Watched[];
  favorites: Item[];
  program: (i: Item) => string;
  play: (i: Item, pos: number) => void;
  section: (title: string, items: Item[], continuing?: boolean) => ComponentChildren;
  logo: (i: Item) => ComponentChildren;
  multiview: () => void;
}) {
  const featured =
    history.find((h) => h.item.kind !== "live") ||
    (catalog.vod[0]
      ? { item: catalog.vod[0], position: 0, duration: 0 }
      : null);
  const favorite = useGrowing(`favorites:${name}`, Math.min(favorites.length, 30), 14);
  return (
    <div class={favorites.length ? "home-dashboard has-favorites" : "home-dashboard"}>
      <div class="home-primary" data-focus-zone="home-content">
        <header class="page-title">
          <span class="eyebrow">{t("DEIN PROGRAMM", "YOUR PROGRAMME")}</span>
          <h1>{fmt(t("Guten Tag, {name}.", "Hello, {name}."), { name })}</h1>
          <p>{t("Alles an einem Ort. Einfach weiterschauen.", "Everything in one place. Just keep watching.")}</p>
          <button class="home-multiview" data-focus-key="multiview" onClick={multiview}>
            <MultiviewIcon />Multiview
          </button>
        </header>
        {featured ? (
          <section class="home-hero glass">
            <div class="home-hero-copy">
              <span class="eyebrow">
                {featured.position > 1 ? t("WEITER ANSEHEN", "CONTINUE WATCHING") : t("FÜR DICH", "FOR YOU")}
              </span>
              <h2>{featured.item.name}</h2>
              <p>
                {featured.position > 1
                  ? fmt(t("Bei {minutes} Minuten", "At {minutes} minutes"), {
                      minutes: Math.floor(featured.position / 60),
                    })
                  : t("Dein nächster Film wartet schon.", "Your next movie is waiting.")}
              </p>
              <button
                class="primary"
                data-focus-key={itemKey(featured.item)}
                onClick={() => play(featured.item, featured.position)}
              >
                ▶ {featured.position > 1 ? t("Fortsetzen", "Resume") : t("Abspielen", "Play")}
              </button>
              {featured.duration > 0 && (
                <progress value={featured.position} max={featured.duration} />
              )}
            </div>
            <div class="home-hero-art">
              {featured.item.logo ? (
                <img src={tvMediaUrl(featured.item.logo)} alt="" />
              ) : (
                <><img class="hero-fallback brand-normal" src="d7.svg" alt="" /><img class="hero-fallback brand-dark" src="d7-dark.svg" alt="" /></>
              )}
            </div>
          </section>
        ) : (
          <section class="home-hero glass">
            <div class="home-hero-copy">
              <span class="eyebrow">{t("WILLKOMMEN ZUHAUSE", "WELCOME HOME")}</span>
              <h2>{t("Dein Programm. Dein Moment.", "Your programme. Your moment.")}</h2>
              <p>
                {t(
                  "Starte einen Sender oder Titel. Hier kannst du später direkt weiterschauen.",
                  "Start a channel or title. You can pick up right where you left off later.",
                )}
              </p>
            </div>
            <div class="home-hero-art">
              <><img class="hero-fallback brand-normal" src="d7.svg" alt="" /><img class="hero-fallback brand-dark" src="d7-dark.svg" alt="" /></>
            </div>
          </section>
        )}
        {section(
          t("Zuletzt gesehene Sender", "Recently watched channels"),
          history.filter((h) => h.item.kind === "live").map((h) => h.item),
        )}
        {section(
          t("Weiter ansehen · Serien", "Continue watching · Series"),
          history.filter((h) => h.item.kind === "episode").map((h) => h.item),
          true,
        )}
        {section(
          t("Weiter ansehen · Filme", "Continue watching · Movies"),
          history.filter((h) => h.item.kind === "vod").map((h) => h.item),
          true,
        )}
        {section(t("Live-TV entdecken", "Discover Live TV"), catalog.live.slice(0, 20))}
        {section(t("Filme entdecken", "Discover movies"), catalog.vod.slice(0, 20))}
        {section(t("Serien entdecken", "Discover series"), catalog.series.slice(0, 20))}
      </div>
      {favorites.length > 0 && (
        <aside class="home-favorites glass" data-focus-zone="home-favorites">
          <span class="eyebrow">{t("DEINE SENDER · JETZT", "YOUR CHANNELS · NOW")}</span>
          <h2>{t("Das läuft auf deinen Favoriten", "Now on your favorites")}</h2>
          <div class="favorite-programs" onFocusIn={favorite.onFocusIn}>
            {favorites.slice(0, favorite.count).map((item, index) => (
              <button key={itemKey(item)} data-rail-index={index} data-focus-key={itemKey(item)} onClick={() => play(item, 0)}>
                {logo(item)}
                <span>
                  <strong>{item.name}</strong>
                  <span>{program(item)}</span>
                </span>
                <span>▷</span>
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
