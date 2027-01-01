//! Rows, title names and search of the "Kino" layout. Nothing is painted here.
//! `SmartTV/client/src/cinema-data.ts` follows the same rules.
use crate::app::{App, View};
use crate::client::ChartTitle;
use crate::types::Category;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};

const ROW_LIMIT: usize = 40;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Kind {
    Poster,
    Top,
    Channel,
}

#[derive(Clone, PartialEq, Debug)]
pub(super) enum More {
    Category(bool, String),
    History,
}

#[derive(Debug)]
pub(super) struct Card {
    /// `vod:7`, `series:3`, `ep:3:9` or `live:12`.
    pub key: String,
    pub title: String,
    pub cover: String,
    /// Texture cache key.
    pub image: String,
}

#[derive(Debug)]
pub(super) struct Row {
    pub id: String,
    pub title: String,
    pub kind: Kind,
    pub cards: Vec<Card>,
    pub more: Option<More>,
}

#[derive(Debug)]
pub(super) struct Feature {
    pub series: bool,
    pub id: u32,
    pub name: String,
    pub cover: String,
    pub plot: String,
    pub rating: String,
}

#[derive(Debug, Default)]
pub(super) struct Page {
    pub feature: Option<Feature>,
    pub rows: Vec<Row>,
}

/// One film or series, so both can go through the same rules.
#[derive(Clone, Copy)]
struct Title<'a> {
    series: bool,
    id: u32,
    name: &'a str,
    cover: &'a str,
    plot: &'a str,
    category: &'a str,
    rating: &'a str,
    added: i64,
}

fn titles(app: &App, series: bool) -> Vec<Title<'_>> {
    if series {
        app.library
            .series
            .iter()
            .map(|item| Title {
                series,
                id: item.id,
                name: &item.name,
                cover: &item.cover,
                plot: &item.plot,
                category: &item.category_id,
                rating: &item.rating,
                added: item.added.unwrap_or(0),
            })
            .collect()
    } else {
        app.library
            .movies
            .iter()
            .map(|item| Title {
                series,
                id: item.id,
                name: &item.name,
                cover: &item.cover,
                plot: &item.plot,
                category: &item.category_id,
                rating: &item.rating,
                added: item.added.unwrap_or(0),
            })
            .collect()
    }
}

/// TMDB serves the same picture in fixed widths. A card needs no 4K poster.
pub(super) fn sized_art(url: &str, width: u32) -> String {
    const HOST: &str = "//image.tmdb.org/t/p/";
    match url.find(HOST).map(|at| at + HOST.len()) {
        Some(at) => match url[at..].split_once('/') {
            Some((_, file)) => format!("{}w{width}/{file}", &url[..at]),
            None => url.to_owned(),
        },
        None => url.to_owned(),
    }
}

/// "DE - Film (2024) 4K" becomes "Film", with year and quality as own facts.
pub(super) fn title_parts(name: &str) -> (String, String, String) {
    let mut year = String::new();
    let mut quality = String::new();
    let mut rest = without_language(name.trim()).to_owned();
    while let Some(at) = rest.char_indices().find_map(|(at, c)| {
        let bytes = rest.as_bytes();
        (matches!(c, '(' | '[')
            && bytes.len() > at + 5
            && matches!(bytes[at + 5], b')' | b']')
            && bytes[at + 1..at + 5].iter().all(u8::is_ascii_digit)
            && matches!(&bytes[at + 1..at + 3], b"19" | b"20"))
        .then_some(at)
    }) {
        if year.is_empty() {
            year = rest[at + 1..at + 5].to_owned();
        }
        rest.replace_range(at..at + 6, " ");
    }
    // "(DE-) Film - 2026" is how some providers write it. "Blade Runner - 2049" is a name.
    if let Some((name, late)) = rest.trim_end().rsplit_once(" - ") {
        let this_year = chrono::Datelike::year(&chrono::Utc::now());
        let late = late
            .parse()
            .ok()
            .filter(|year| (1900..=this_year + 1).contains(year));
        if let Some(late) = late {
            if year.is_empty() {
                year = late.to_string();
            }
            rest = name.to_owned();
        }
    }
    let mut title = String::with_capacity(rest.len());
    for word in rest.split_whitespace() {
        let core = word
            .trim_matches(|c| matches!(c, '(' | ')' | '[' | ']'))
            .to_ascii_uppercase();
        let shown = match core.as_str() {
            "4K" | "UHD" => Some("4K"),
            "HDR" | "HDR10" | "HDR10+" => Some("HDR"),
            "DV" => Some("DV"),
            "FHD" | "HEVC" | "H265" | "H.265" | "1080P" | "2160P" => Some(""),
            _ => None,
        };
        match shown {
            Some(shown) => {
                if quality.is_empty() {
                    quality = shown.to_owned();
                }
            }
            None => {
                if !title.is_empty() {
                    title.push(' ');
                }
                title.push_str(word);
            }
        }
    }
    if title.is_empty() {
        title = name.trim().to_owned();
    }
    (title, year, quality)
}

/// Drops the language mark many lists put in front: "DE - ", "|DE| ", "[TR]".
fn without_language(name: &str) -> &str {
    let open = name.trim_start_matches(['|', '[', '(']).trim_start();
    let letters = open.bytes().take_while(u8::is_ascii_uppercase).count();
    if !(2..=3).contains(&letters) {
        return name;
    }
    let after = &open[letters..];
    let bare = after.trim_start();
    let closed = bare.strip_prefix(['-', ':']).unwrap_or(bare).trim_start();
    let rest = if let Some(rest) = closed.strip_prefix(['|', ']', ')']) {
        let rest = rest.trim_start();
        rest.strip_prefix(['-', ':']).unwrap_or(rest)
    } else if after.len() > bare.len() {
        match bare.strip_prefix(['-', '–']) {
            Some(rest) if rest.starts_with(char::is_whitespace) => rest,
            _ => return name,
        }
    } else {
        return name;
    };
    let rest = rest.trim_start();
    if rest.is_empty() {
        name
    } else {
        rest
    }
}

/// Rating as a number between 0 and 10, whatever the provider writes.
pub(super) fn rating(raw: &str) -> Option<f32> {
    let digits: String = raw
        .trim()
        .chars()
        .take_while(|c| c.is_ascii_digit() || matches!(c, '.' | ','))
        .collect();
    let value: f32 = digits.replace(',', ".").parse().ok()?;
    (0.1..=10.0).contains(&value).then_some(value)
}

fn adult(category: &str) -> bool {
    let name = category.to_lowercase();
    ["18+", "18 +", "+18", "+ 18", "x-rated"]
        .iter()
        .any(|mark| name.contains(mark))
        || name.split(|c: char| !c.is_alphanumeric()).any(|word| {
            ["xxx", "adult", "erotik", "erotic", "porn"]
                .iter()
                .any(|mark| word.starts_with(mark))
        })
}

fn adult_categories(categories: &[Category]) -> HashSet<&str> {
    categories
        .iter()
        .filter(|category| adult(&category.name))
        .map(|category| category.id.as_str())
        .collect()
}

/// Titles the app must not put on the stage or into a ranking by itself.
fn welcome(app: &App, hidden: &HashSet<&str>, item: &Title) -> bool {
    !hidden.contains(item.category)
        && !(app.parental.policy.enabled() && app.parental_locked(&item.key()))
}

impl Title<'_> {
    fn key(&self) -> String {
        format!("{}:{}", if self.series { "series" } else { "vod" }, self.id)
    }

    fn card(&self) -> Card {
        card(self.key(), title_parts(self.name).0, self.cover)
    }
}

fn card(key: String, title: String, cover: &str) -> Card {
    Card {
        image: format!("card:{key}"),
        key,
        title,
        cover: sized_art(cover, 342),
    }
}

/// The newest titles. Playlists carry no dates, their own order is all there is.
fn recent<'a>(
    app: &App,
    items: &[Title<'a>],
    hidden: &HashSet<&str>,
    count: usize,
) -> Vec<Title<'a>> {
    let mut dated: Vec<(i64, usize)> = items
        .iter()
        .enumerate()
        .filter(|(_, item)| item.added > 0)
        .map(|(at, item)| (item.added, at))
        .collect();
    if dated.is_empty() {
        return items
            .iter()
            .filter(|item| welcome(app, hidden, item))
            .take(count)
            .copied()
            .collect();
    }
    dated.sort_unstable_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    dated
        .into_iter()
        .map(|(_, at)| items[at])
        .filter(|item| welcome(app, hidden, item))
        .take(count)
        .collect()
}

/// Best rated among the newest titles, so the ranking moves with the provider.
fn top_rated<'a>(app: &App, items: &[Title<'a>], hidden: &HashSet<&str>) -> Vec<Title<'a>> {
    let mut rated: Vec<(f32, Title)> = recent(app, items, hidden, 400)
        .into_iter()
        .filter(|item| !item.cover.is_empty())
        .filter_map(|item| Some((rating(item.rating)?, item)))
        .collect();
    rated.sort_by(|a, b| b.0.total_cmp(&a.0).then(b.1.added.cmp(&a.1.added)));
    let mut names = HashSet::new();
    let top: Vec<Title> = rated
        .into_iter()
        .map(|(_, item)| item)
        .filter(|item| names.insert(title_parts(item.name).0.to_lowercase()))
        .take(10)
        .collect();
    if top.len() < 10 {
        Vec::new()
    } else {
        top
    }
}

fn name_key(name: &str) -> String {
    let name = search_text(name).replace('&', " and ");
    let name = name.replace(['\'', '’', '`', '.'], "");
    let words: Vec<&str> = name
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    words.join(" ")
}

/// The first ten titles of an IMDb list that this provider has, in the order of the list.
fn charted<'a>(
    items: &[Title<'a>],
    chart: &[ChartTitle],
    welcome: impl Fn(&Title) -> bool,
    language: &str,
) -> Vec<Title<'a>> {
    let mut places: HashMap<String, Vec<usize>> = HashMap::new();
    for (place, title) in chart.iter().enumerate() {
        for key in title.names.iter().map(|name| name_key(name)) {
            let known = places.entry(key).or_default();
            if known.last() != Some(&place) {
                known.push(place);
            }
        }
    }
    places.remove("");
    let own = |item: &Title| {
        let name = item.name.trim_start_matches(|c: char| !c.is_alphanumeric());
        let mark = name.split(|c: char| !c.is_alphanumeric()).next();
        mark.is_some_and(|mark| mark.eq_ignore_ascii_case(language))
    };
    let mut found: Vec<Option<Title>> = vec![None; chart.len()];
    for item in items {
        let (name, year, _) = title_parts(item.name);
        let Some(fits) = places.get(&name_key(&name)) else {
            continue;
        };
        if item.cover.is_empty() || !welcome(item) {
            continue;
        }
        let year: i64 = year.parse().unwrap_or(0);
        // A series may carry the year of a later season.
        let place = fits.iter().copied().find(|&at| {
            let listed = chart[at].year;
            year == 0 || listed == 0 || (year - listed).abs() < 2 || (item.series && year > listed)
        });
        // Of several copies the one in the language of the app wins.
        if let Some(seat) = place.map(|place| &mut found[place]) {
            if seat.is_none_or(|other| own(item) && !own(&other)) {
                *seat = Some(*item);
            }
        }
    }
    let best: Vec<Title> = found.into_iter().flatten().take(10).collect();
    if best.len() < 5 {
        Vec::new()
    } else {
        best
    }
}

/// Everything a page depends on. A page is only built again when this changes.
pub(super) fn signature(app: &App, view: View) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    let history = app.visible_history();
    (
        view as u64,
        app.catalog_generation(),
        app.favorites_version,
        (
            app.settings.language.code(),
            app.charts.is_some(),
            app.charts_at,
        ),
        (
            app.library.movies.len(),
            app.library.series.len(),
            app.library.channels.len(),
        ),
        (
            history.len(),
            history.first().map(|entry| (entry.ts, &entry.key)),
        ),
        (
            app.parental.policy.enabled(),
            app.parental.policy.blocked.len(),
        ),
        chrono::Utc::now().timestamp() / 86_400,
    )
        .hash(&mut hasher);
    hasher.finish()
}

fn watching(app: &App, wants: impl Fn(bool) -> bool) -> Vec<Card> {
    crate::types::resume_history(app.visible_history())
        .filter_map(|entry| {
            if let Some(id) = entry.key.strip_prefix("ep:") {
                let id: u32 = id.split(':').next()?.parse().ok()?;
                let series = app.library.series.iter().find(|item| item.id == id)?;
                return wants(true).then(|| {
                    card(
                        entry.key.clone(),
                        title_parts(&series.name).0,
                        &series.cover,
                    )
                });
            }
            let id: u32 = entry.key.strip_prefix("vod:")?.parse().ok()?;
            let movie = app.library.movies.iter().find(|item| item.id == id)?;
            wants(false).then(|| card(entry.key.clone(), title_parts(&movie.name).0, &movie.cover))
        })
        .take(ROW_LIMIT)
        .collect()
}

fn channel_card(channel: &crate::types::Channel) -> Card {
    let key = format!("live:{}", channel.id);
    Card {
        image: format!("card:{key}"),
        key,
        title: channel.name.clone(),
        cover: channel.logo.clone(),
    }
}

fn favorite_channels(app: &App) -> Vec<Card> {
    app.library
        .channels
        .iter()
        .filter(|channel| app.is_favorite_id("live", channel.id))
        .take(ROW_LIMIT)
        .map(channel_card)
        .collect()
}

fn recent_channels(app: &App, shown: &[Card]) -> Vec<Card> {
    app.visible_history()
        .iter()
        .filter_map(|entry| {
            let id: u32 = entry.key.strip_prefix("live:")?.parse().ok()?;
            app.library.channels.iter().find(|item| item.id == id)
        })
        .map(channel_card)
        .filter(|card| !shown.iter().any(|other| other.key == card.key))
        .take(20)
        .collect()
}

fn favorite_titles(app: &App, series: bool, items: &[Title]) -> Vec<Card> {
    let kind = if series { "series" } else { "vod" };
    items
        .iter()
        .filter(|item| app.is_favorite_id(kind, item.id))
        .take(ROW_LIMIT)
        .map(Title::card)
        .collect()
}

fn cards(items: &[Title]) -> Vec<Card> {
    let mut cards = items.iter().map(Title::card).collect();
    unique(&mut cards);
    cards
}

/// Some providers send the same title twice. A row shows it once.
fn unique(cards: &mut Vec<Card>) {
    let mut keys = HashSet::new();
    cards.retain(|card| keys.insert(card.key.clone()));
}

pub(super) fn page(app: &App, view: View) -> Page {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let mut page = Page::default();
    let home = view == View::Home;
    let wants = |series: bool| match view {
        View::Movies => !series,
        View::Series => series,
        _ => true,
    };
    let mut add = |id: &str, title: &str, kind: Kind, mut cards: Vec<Card>, more: Option<More>| {
        unique(&mut cards);
        if !cards.is_empty() {
            page.rows.push(Row {
                id: id.to_owned(),
                title: title.to_owned(),
                kind,
                cards,
                more,
            });
        }
    };
    let resume = watching(app, wants);
    let history = (!resume.is_empty() && view == View::Favorites).then_some(More::History);
    add(
        "continue",
        t("Weiterschauen", "Continue watching"),
        Kind::Poster,
        resume,
        history,
    );
    let channels = if matches!(view, View::Home | View::Favorites) {
        favorite_channels(app)
    } else {
        Vec::new()
    };
    let no_channels = channels.is_empty();
    if home {
        let recent = recent_channels(app, &channels);
        let discover = no_channels && recent.is_empty();
        add(
            "channels",
            t("Deine Sender", "Your channels"),
            Kind::Channel,
            channels,
            None,
        );
        add(
            "recent-channels",
            t("Zuletzt gesehene Sender", "Recently watched channels"),
            Kind::Channel,
            recent,
            None,
        );
        if discover {
            let first = app
                .library
                .channels
                .iter()
                .take(20)
                .map(channel_card)
                .collect();
            add(
                "live",
                t("Live-TV entdecken", "Discover Live TV"),
                Kind::Channel,
                first,
                None,
            );
        }
    } else if view == View::Favorites {
        for series in [false, true] {
            let mine = favorite_titles(app, series, &titles(app, series));
            add(
                if series { "mine-series" } else { "mine-vod" },
                if series {
                    t("Serien", "Series")
                } else {
                    t("Filme", "Movies")
                },
                Kind::Poster,
                mine,
                None,
            );
        }
        add(
            "channels",
            t("Deine Sender", "Your channels"),
            Kind::Channel,
            channels,
            None,
        );
        return page;
    }

    let mut mine = Vec::new();
    let mut later = Vec::new();
    let mut pools = Vec::new();
    for series in [false, true] {
        if !wants(series) {
            continue;
        }
        let items = titles(app, series);
        let categories = if series {
            &app.library.series_categories
        } else {
            &app.library.vod_categories
        };
        let hidden = adult_categories(categories);
        let kind = if series { "series" } else { "vod" };
        let listed = |chart: &[ChartTitle]| {
            charted(
                &items,
                chart,
                |item| welcome(app, &hidden, item),
                language.code(),
            )
        };
        let charts = app
            .charts
            .as_ref()
            .map(|charts| &charts[usize::from(series)]);
        add(
            &format!("popular-{kind}"),
            if series {
                t("Gerade beliebte Serien", "Popular series right now")
            } else {
                t("Gerade beliebte Filme", "Popular movies right now")
            },
            Kind::Top,
            charts.map_or(Vec::new(), |charts| cards(&listed(&charts.popular))),
            None,
        );
        // Without the list from IMDb the ratings of the provider have to do.
        let best = charts.map_or(Vec::new(), |charts| listed(&charts.top));
        let (title, best) = if best.is_empty() {
            let title = if series {
                t("Top 10 Serien nach Bewertung", "Top 10 series by rating")
            } else {
                t("Top 10 Filme nach Bewertung", "Top 10 movies by rating")
            };
            (title, top_rated(app, &items, &hidden))
        } else if series {
            (t("Top 10 Serien auf IMDb", "Top 10 series on IMDb"), best)
        } else {
            (t("Top 10 Filme auf IMDb", "Top 10 movies on IMDb"), best)
        };
        add(&format!("top-{kind}"), title, Kind::Top, cards(&best), None);
        let new = recent(app, &items, &hidden, ROW_LIMIT);
        add(
            &format!("new-{kind}"),
            if series {
                t("Neue Serien", "New series")
            } else {
                t("Neue Filme", "New movies")
            },
            Kind::Poster,
            cards(&new),
            None,
        );
        let pool: Vec<Title> = new
            .into_iter()
            .take(30)
            .filter(|item| !item.cover.is_empty())
            .collect();
        if !pool.is_empty() {
            pools.push(pool);
        }
        if view == View::Search {
            continue;
        }
        mine.extend(favorite_titles(app, series, &items));

        // One pass over the catalogue for all categories together.
        let mut groups: HashMap<&str, (Vec<Title>, bool)> = HashMap::new();
        for item in &items {
            let group = groups.entry(item.category).or_default();
            if group.0.len() < ROW_LIMIT {
                group.0.push(*item);
            } else {
                group.1 = true;
            }
        }
        let limit = if home { 6 } else { usize::MAX };
        for category in categories
            .iter()
            .filter(|category| !home || !hidden.contains(category.id.as_str()))
            .filter(|category| groups.contains_key(category.id.as_str()))
            .take(limit)
        {
            let (items, more) = &groups[category.id.as_str()];
            later.push(Row {
                id: format!("{kind}:{}", category.id),
                title: category.name.clone(),
                kind: Kind::Poster,
                cards: cards(items),
                more: more.then(|| More::Category(series, category.id.clone())),
            });
        }
    }
    add(
        "mine",
        t("Meine Liste", "My list"),
        Kind::Poster,
        mine,
        None,
    );
    page.rows.extend(later);
    if view == View::Search {
        page.rows
            .retain(|row| row.kind == Kind::Top || row.id.starts_with("new-"));
        return page;
    }
    page.feature = feature(&pools, chrono::Utc::now().timestamp() / 86_400);
    page
}

/// A new title of the day for the stage, the same one all day long.
fn feature(pools: &[Vec<Title>], day: i64) -> Option<Feature> {
    let day = day.max(0) as usize;
    let pool = pools.get(day % pools.len().max(1))?;
    let good: Vec<&Title> = pool
        .iter()
        .filter(|item| rating(item.rating).is_some_and(|value| value >= 6.0))
        .collect();
    let item = if good.is_empty() {
        &pool[day % pool.len()]
    } else {
        good[day % good.len()]
    };
    Some(Feature {
        series: item.series,
        id: item.id,
        name: item.name.to_owned(),
        cover: item.cover.to_owned(),
        plot: item.plot.to_owned(),
        rating: item.rating.to_owned(),
    })
}

/// Lower case without accents, so "koln" finds "Köln" and "sehir" finds "Şehir".
pub(super) fn search_text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.chars().flat_map(char::to_lowercase) {
        match c {
            'à'..='å' | 'ā' | 'ă' | 'ą' => out.push('a'),
            'ç' | 'ć' | 'č' => out.push('c'),
            'è'..='ë' | 'ē' | 'ę' | 'ě' => out.push('e'),
            'ì'..='ï' | 'ī' | 'ı' => out.push('i'),
            'ñ' | 'ń' | 'ň' => out.push('n'),
            'ò'..='ö' | 'ø' | 'ō' | 'ő' => out.push('o'),
            'ù'..='ü' | 'ū' | 'ů' | 'ű' => out.push('u'),
            'ý' | 'ÿ' => out.push('y'),
            'ğ' => out.push('g'),
            'ş' | 'š' | 'ś' => out.push('s'),
            'ž' | 'ź' | 'ż' => out.push('z'),
            'ß' => out.push_str("ss"),
            'æ' => out.push_str("ae"),
            '\u{300}'..='\u{36f}' => {}
            _ => out.push(c),
        }
    }
    out
}

/// Searchable names of films, series and channels, built once per catalogue.
pub(super) type SearchIndex = [Vec<String>; 3];
pub(super) fn search_index(app: &App) -> SearchIndex {
    [
        app.library
            .movies
            .iter()
            .map(|item| search_text(&item.name))
            .collect(),
        app.library
            .series
            .iter()
            .map(|item| search_text(&item.name))
            .collect(),
        app.library
            .channels
            .iter()
            .map(|item| search_text(&item.name))
            .collect(),
    ]
}

/// Hits at the start of a word come first, the provider's order decides the rest.
fn hits(names: &[String], wanted: &str) -> Vec<usize> {
    let (mut first, mut later) = (Vec::new(), Vec::new());
    for (at, name) in names.iter().enumerate() {
        let Some(found) = name.find(wanted) else {
            continue;
        };
        if !name[..found].ends_with(char::is_alphanumeric) {
            first.push(at);
            if first.len() >= ROW_LIMIT {
                break;
            }
        } else if later.len() < ROW_LIMIT {
            later.push(at);
        }
    }
    first.extend(later);
    first.truncate(ROW_LIMIT);
    first
}

pub(super) fn search(app: &App, index: &SearchIndex, query: &str) -> Page {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let wanted = search_text(query);
    let wanted = wanted.trim();
    let (movies, series) = (titles(app, false), titles(app, true));
    let found = |names: &[String], items: &[Title]| -> Vec<Card> {
        hits(names, wanted)
            .into_iter()
            .filter_map(|at| items.get(at).map(Title::card))
            .collect()
    };
    let channels = hits(&index[2], wanted)
        .into_iter()
        .filter_map(|at| app.library.channels.get(at).map(channel_card))
        .collect();
    let rows = [
        (
            "found-vod",
            t("Filme", "Movies"),
            Kind::Poster,
            found(&index[0], &movies),
        ),
        (
            "found-series",
            t("Serien", "Series"),
            Kind::Poster,
            found(&index[1], &series),
        ),
        (
            "found-live",
            t("Sender", "Channels"),
            Kind::Channel,
            channels,
        ),
    ];
    Page {
        feature: None,
        rows: rows
            .into_iter()
            .filter(|(_, _, _, cards)| !cards.is_empty())
            .map(|(id, title, kind, cards)| Row {
                id: id.into(),
                title: title.into(),
                kind,
                cards,
                more: None,
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn charts_keep_the_order_of_imdb_and_prefer_the_own_language() {
        let chart: Vec<ChartTitle> = [
            "Erste|First",
            "Zweite",
            "Dritte",
            "Cosmos",
            "Fünfte",
            "Fehlt",
        ]
        .iter()
        .map(|names| ChartTitle {
            year: 2014,
            names: names.split('|').map(str::to_owned).collect(),
        })
        .collect();
        let title = |id, name| Title {
            series: true,
            id,
            name,
            cover: "https://art.invalid/a.jpg",
            plot: "",
            category: "",
            rating: "",
            added: 0,
        };
        let items = [
            title(1, "(DE-) Fünfte"),
            title(2, "(TR-) First"),
            title(3, "(DE-) Erste (2014)"),
            title(4, "(DE-) Cosmos - 1980"),
            title(5, "(DE-) Cosmos - 2014"),
            title(6, "Zweite (2020)"),
            title(7, "Dritte"),
            title(8, "Anderes"),
        ];
        let ids = |items: &[Title]| -> Vec<u32> {
            let found = charted(items, &chart, |item| item.id != 8, "de");
            found.iter().map(|item| item.id).collect()
        };
        assert_eq!(ids(&items), [3, 6, 7, 5, 1]);
        assert!(ids(&items[..4]).is_empty());
    }

    #[test]
    fn names_lose_language_year_and_quality() {
        let parts = |name| {
            let (title, year, quality) = title_parts(name);
            (title, year, quality)
        };
        let is = |name, title: &str, year: &str, quality: &str| {
            assert_eq!(
                parts(name),
                (title.into(), year.into(), quality.into()),
                "{name}"
            );
        };
        is("DE - Nordlicht (2024) 4K", "Nordlicht", "2024", "4K");
        is("|TR| Gölge [2021]", "Gölge", "2021", "");
        is("(DE-) Nordlicht - 2026", "Nordlicht", "2026", "");
        is("Blade Runner - 2049", "Blade Runner - 2049", "", "");
        is("[DE] Akte Sieben", "Akte Sieben", "", "");
        is("Die Brücke UHD HDR", "Die Brücke", "", "4K");
        is("1984", "1984", "", "");
        is("ES war einmal", "ES war einmal", "", "");
        is("FBI: Sonderkommando", "FBI: Sonderkommando", "", "");
        is("4K", "4K", "", "4K");
        is("(2024)", "(2024)", "2024", "");
        is("Мир (2020)", "Мир", "2020", "");
    }

    #[test]
    fn adult_categories_are_recognised_without_hiding_others() {
        for name in ["XXX", "DE | Adults", "FOR ADULT +18", "Erotik", "18+ Filme"] {
            assert!(adult(name), "{name}");
        }
        for name in ["Filme 2018", "Action", "Kinder ab 6", "Essex", "Top 180"] {
            assert!(!adult(name), "{name}");
        }
    }

    #[test]
    fn posters_come_in_card_size() {
        assert_eq!(
            sized_art("https://image.tmdb.org/t/p/original/a.jpg", 342),
            "https://image.tmdb.org/t/p/w342/a.jpg"
        );
        assert_eq!(
            sized_art("https://panel.invalid/a.jpg", 342),
            "https://panel.invalid/a.jpg"
        );
    }

    fn app() -> App {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let mut app = App::new(runtime);
        app.load_demo();
        app
    }

    #[test]
    fn ranking_and_stage_leave_out_adult_and_locked_titles() {
        let mut app = app();
        let sample = app.library.movies[0].clone();
        app.library.vod_categories = vec![
            Category {
                id: "1".into(),
                name: "Drama".into(),
            },
            Category {
                id: "2".into(),
                name: "XXX".into(),
            },
        ];
        app.library.movies = (0..30)
            .map(|at| crate::types::VodMovie {
                id: at,
                name: format!("Film {at}"),
                cover: "https://panel.invalid/a.jpg".into(),
                category_id: if at % 2 == 0 { "1" } else { "2" }.into(),
                rating: format!("{}", 5.0 + at as f32 / 10.0),
                added: Some(1000 + at as i64),
                ..sample.clone()
            })
            .collect();
        let page = page(&app, View::Movies);
        let top = page.rows.iter().find(|row| row.id == "top-vod").unwrap();
        assert_eq!(top.cards.len(), 10);
        assert_eq!(top.cards[0].title, "Film 28");
        assert!(top
            .cards
            .iter()
            .all(|card| card.key[4..].parse::<u32>().unwrap() % 2 == 0));
        assert_eq!(page.feature.as_ref().unwrap().id % 2, 0);
        // The category itself stays reachable on the film page, not on Home.
        assert!(page.rows.iter().any(|row| row.id == "vod:2"));
        assert!(super::page(&app, View::Home)
            .rows
            .iter()
            .all(|row| row.id != "vod:2"));
    }

    #[test]
    fn search_finds_accents_and_prefers_word_starts() {
        let names: Vec<String> = ["Unterköln", "Köln 50667", "Şehir", "Straße"]
            .into_iter()
            .map(search_text)
            .collect();
        assert_eq!(hits(&names, "koln"), vec![1, 0]);
        assert_eq!(hits(&names, "sehir"), vec![2]);
        assert_eq!(hits(&names, "strasse"), vec![3]);
    }
}
