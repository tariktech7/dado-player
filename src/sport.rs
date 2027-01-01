//! Local schedule recognition. Keep the vocabulary in sync with the TV client.
use crate::types::EpgEntry;
use chrono::{Datelike, Local, TimeZone};
use std::collections::{HashMap, HashSet};
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Sport {
    Football,
    Basketball,
    Mma,
}
use Sport::*;
impl Sport {
    fn key(self) -> &'static str {
        match self {
            Football => "football",
            Basketball => "basketball",
            Mma => "mma",
        }
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct Team {
    pub id: String,
    pub name: String,
    pub sport: Option<Sport>,
    pub variant: String,
}
#[derive(Clone, Debug)]
pub(crate) struct Broadcast {
    pub channel: u32,
    pub start: i64,
    pub end: i64,
    pub title: String,
    pub repeat: bool,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum PlannedKind {
    Time,
    Day,
}
/// A match of the public plan.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Fixture {
    pub sport: Sport,
    pub start: i64,
    pub home: Option<String>,
    pub away: Option<String>,
    pub title: Option<String>,
    pub competition: Option<String>,
    pub day: bool,
}
#[derive(Clone, Debug, Default)]
pub(crate) struct Event {
    pub id: String,
    pub sport: Option<Sport>,
    pub teams: Vec<Team>,
    pub title: String,
    pub competition: String,
    pub repeat: bool,
    pub start: i64,
    pub end: i64,
    pub broadcasts: Vec<Broadcast>,
    pub later: Vec<Broadcast>,
    pub planned: Option<PlannedKind>,
}
const BASKETBALL:&str="basketball|basketbol|baskets|basket|koszykowka|pallacanestro|wnba|nba|euroleague|euroliga|fiba|bbl|liga endesa|portuguese lpb";
const MMA: &str = "mma|ufc|bellator|pfl|oktagon|cage warriors|mixed martial arts|one championship";
const FOOTBALL:&str="football|futbol|pilka nozna|mls|ekstraklasa|pro league|national league|liga wloska|liga hiszpanska|liga francuska|liga portugalska|liga niemiecka|liga angielska|liga szkocka|liga europy|liga mistrzow|calcio|soccer|bundesliga|dfb|champions league|europa league|conference league|premier league|super lig|la liga|laliga|serie a|ligue 1|ligue 2|eredivisie|nations league|fa cup|copa del rey|coppa italia|coupe de france|carabao cup|championship|uefa|fifa|efl|sampiyonlar ligi|ligue des champions|2. liga|3. liga";
const OTHER:&str="american football|nfl|ncaa football|super bowl|college football|handball|pilka reczna|volleyball|siatkowka|hokej|tenis|boks|zeglarstwo|horse racing|bjj|eishockey|ice hockey|hockey|nhl|del2|del|penny del|tischtennis|table tennis|tennis|rugby|cricket|baseball|mlb|darts|snooker|futsal|beach soccer|beachsoccer|esports|esport|e-sports|e-sport|esl|counter-strike|counterstrike|ea sports fc|formel 1|formel1|formula 1|formula1|motogp|golf|radsport|boxen|boxing|wrestling|wwe";
const SHOW:&str="highlights|highlight|zusammenfassung|magazin|magazine|countdown|analyse|analysis|talk|news|nachrichten|pressekonferenz|press conference|documentary|documentaire|best of|klassiker|classics|classic|ruckblick|resume|sintesi|studio|preview|review|reportage|story|legenden|tore|goals|stammtisch|doppelpass|sportschau|embedded|weigh-in|weighin|wiegen|auslosung|draw|approfondimento|speciale|podcast|vodcast|derleme|skroty|magazyn|netbusters|hall of fame|all in|die top|bjj|hinrunde|ruckrunde|mythos|ein leben lang|der arzt";
const REPEAT:&str="wdh|wh|wiederholung|replay|repeat|re-run|rerun|re-live|relive|rediffusion|rediff|replica|aufzeichnung";
const COMPETITION:&str="league|laliga|liga|mls|ekstraklasa|ligue|lig|ligi|ligi'nde|pokal|cup|copa|coppa|coupe|serie a|serie b|serie c|eredivisie|bundesliga|championship|nba|wnba|bbl|euroleague|uefa|fifa|quali|testspiel|freundschaftsspiel|friendly|playoffs|playoff|finale|final|halbfinale|viertelfinale|achtelfinale|semi-finals|semi-final|semifinals|semifinal|quarter-finals|quarter-final|quarterfinals|quarterfinal|gruppe|group|runde|round|spieltag|matchday|giornata|journee|saison|season|hinspiel|ruckspiel|leg|relegation|em|wm|euro|world cup";
const GENERIC:&str="live|fussball|football|futbol|calcio|soccer|basketball|basketbol|re-live|relive|hd|uhd|4k|neu|new|mecz|regular season|canli|en direct|diretta|ab|um|heute|today|konferenz|conference|topspiel|einzelspiel|original|ersatz";
const SHORT:&str="fc|cf|sc|ac|as|sv|fsv|rb|tsg|hsv|psg|nba|ufc|mma|mls|vfb|vfl|la|cd|cp|afc|ssc|us|usa|bbl|rc|osc|ncaa|acf|ss|efl|uefa|dfb|ii|iii|vs";
fn alias(s: &str) -> &str {
    match s {
        "olympique lyon" => "lyon",
        "olympique lyonnais" => "lyon",
        "olympique marseille" => "marseille",
        "olympique marsylia" => "marseille",
        "stade brestois 29" => "brest",
        "stade brestois" => "brest",
        "milan ac" => "milan",
        "bayern monachium" => "bayern munchen",
        "nott'm forest" => "nottingham forest",
        "nottm forest" => "nottingham forest",
        "wolves" => "wolverhampton wanderers",
        "man united" => "manchester united",
        "man utd" => "manchester united",
        "manchester utd" => "manchester united",
        "man city" => "manchester city",
        "bayern" => "bayern munchen",
        "bayern munich" => "bayern munchen",
        "fcb" => "bayern munchen",
        "dortmund" => "borussia dortmund",
        "bvb" => "borussia dortmund",
        "psg" => "paris saint germain",
        "paris st germain" => "paris saint germain",
        "paris sg" => "paris saint germain",
        "inter mailand" => "inter",
        "inter milan" => "inter",
        "mailand" => "milan",
        "gladbach" => "borussia monchengladbach",
        "m'gladbach" => "borussia monchengladbach",
        "leverkusen" => "bayer leverkusen",
        "bayer 04 leverkusen" => "bayer leverkusen",
        "spurs" => "tottenham hotspur",
        "tottenham" => "tottenham hotspur",
        "atletico" => "atletico madrid",
        _ => s,
    }
}

fn compact(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}
pub(crate) fn plain(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    for c in s.chars().flat_map(char::to_lowercase) {
        let folded = match c {
            'ß' => {
                result.push('s');
                's'
            }
            '\u{300}'..='\u{36f}' => continue,
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => 'a',
            'ç' | 'ć' | 'č' | 'ĉ' => 'c',
            'ď' => 'd',
            'é' | 'è' | 'ê' | 'ë' | 'ę' | 'ě' | 'ē' | 'ė' => 'e',
            'ğ' | 'ģ' => 'g',
            'ì' | 'í' | 'î' | 'ï' | 'ı' | 'ī' => 'i',
            'ł' | 'ľ' | 'ĺ' => 'l',
            'ñ' | 'ń' | 'ň' => 'n',
            'ö' | 'ó' | 'ò' | 'ô' | 'õ' | 'ő' | 'ø' | 'ō' => 'o',
            'ř' | 'ŕ' => 'r',
            'ś' | 'š' | 'ş' | 'ș' => 's',
            'ţ' | 'ť' | 'ț' => 't',
            'ú' | 'ü' | 'ù' | 'û' | 'ů' | 'ű' | 'ū' => 'u',
            'ý' | 'ÿ' => 'y',
            'ž' | 'ź' | 'ż' => 'z',
            other => other,
        };
        result.push(folded);
    }
    compact(&result)
}

fn number(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}
fn word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}
fn words(s: &str) -> impl Iterator<Item = &str> {
    s.split(|c| !word(c)).filter(|w| !w.is_empty())
}
fn has(s: &str, list: &str) -> bool {
    list.split('|').any(|p| {
        s.match_indices(p)
            .any(|(i, _)| !s[..i].ends_with(word) && !s[i + p.len()..].starts_with(word))
    })
}
fn other(s: &str) -> bool {
    has(s, OTHER)
        || words(s).any(|w| {
            w.starts_with("kickbox")
                || w.strip_prefix("fifa")
                    .is_some_and(|x| x.len() == 2 && number(x))
        })
        || s.split("fifa ")
            .skip(1)
            .any(|p| words(p).next().is_some_and(|w| w.len() == 2 && number(w)))
}
fn shows(s: &str) -> bool {
    has(s, SHOW)
        || words(s).any(|w| {
            ["vorbericht", "doku", "ozet", "gundem", "haber"]
                .iter()
                .any(|p| w.starts_with(p))
                || w.strip_prefix("top").is_some_and(number)
        })
        || s.split("top ")
            .skip(1)
            .any(|p| p.starts_with(|c: char| c.is_ascii_digit()))
}
fn repeat(s: &str) -> bool {
    has(s, REPEAT)
        || s.contains("(w)")
        || s.contains("[w]")
        || words(s).any(|w| w.starts_with("tekrar"))
}
fn generic(s: &str) -> bool {
    GENERIC.split('|').any(|p| s == p)
        || (s.starts_with("sport") && s.chars().all(word))
        || matches!(words(s).next(), Some("sky" | "dazn"))
        || s.trim_end_matches(" uhr")
            .split(['.', ':', '/'])
            .all(|x| x.is_empty() || number(x))
        || s.split_once(' ')
            .is_some_and(|(a, b)| matches!(a, "tag" | "teil" | "folge" | "part") && number(b))
}
fn sport_of(value: &str) -> Option<Sport> {
    let s = if has(value, BASKETBALL) {
        Basketball
    } else if has(value, MMA) {
        Mma
    } else if words(value).any(|w| w.ends_with("fussball")) || has(value, FOOTBALL) {
        Football
    } else {
        return None;
    };
    (s == Mma || !other(value)).then_some(s)
}
fn sport_channel(name: &str, category: &str) -> bool {
    let s = plain(&format!("{name} {category}"));
    let mut parts = s.split('|');
    let mut clean = parts.next().unwrap_or("").to_string();
    while let Some(label) = parts.next() {
        clean.push(' ');
        clean.push_str(parts.next().unwrap_or(label));
    }
    let s = clean
        .replace("magenta tv", " ")
        .replace("magenta musik", " ");
    words(&s).any(|w| {
        matches!(
            w,
            "sport"
                | "sports"
                | "spor"
                | "deporte"
                | "deportes"
                | "sportivo"
                | "dazn"
                | "espn"
                | "bein"
                | "bundesliga"
                | "eurosport"
                | "sportdigital"
                | "nba"
                | "ufc"
                | "fight"
                | "football"
                | "fussball"
                | "soccer"
                | "futbol"
                | "calcio"
                | "champions"
                | "laliga"
                | "tivibu"
                | "supersport"
                | "setanta"
                | "rmc"
                | "magenta"
        ) || w
            .strip_prefix("sports")
            .or_else(|| w.strip_prefix("sport"))
            .is_some_and(|x| x.len() == 1 && number(x))
            || w.trim_end_matches('s')
                .strip_suffix("sport")
                .is_some_and(|x| {
                    matches!(
                        x,
                        "sky" | "magenta" | "euro" | "canal" | "my" | "one" | "rtl"
                    )
                })
    }) || has(&s, "premier league|canal+ foot")
}
fn female(w: &str) -> bool {
    matches!(
        w,
        "frauen"
            | "frauenfussball"
            | "women"
            | "womens"
            | "women's"
            | "ladies"
            | "damen"
            | "femminile"
            | "donne"
            | "wnba"
            | "wsl"
    ) || w.starts_with("kadin")
        || w.starts_with("feminin")
}
fn youth(w: &str) -> Option<String> {
    if matches!(w, "jugend" | "youth" | "junioren" | "primavera" | "gencler") {
        return Some("youth".into());
    }
    let age = w.strip_prefix('u')?.parse::<u8>().ok()?;
    (10..=23).contains(&age).then(|| format!("u{age}"))
}
fn team(name: &str, sport: Sport, context: &str) -> Team {
    let name = compact(name);
    let value = plain(&format!("{name} {context}")).replace("u-", "u");
    let mut variants = Vec::new();
    if words(&value).any(female) {
        variants.push("women".to_string());
    }
    if let Some(y) = words(&value).find_map(youth) {
        variants.push(y);
    }
    let variant = variants.join("-");
    let original = plain(&name);
    let base = original.replace("u-", "u");
    let mut parts = Vec::new();
    for w in base.split(|c: char| !c.is_alphanumeric() && c != '\'') {
        if w.is_empty()
            || female(w)
            || youth(w).is_some()
            || matches!(
                w,
                "fc" | "cf"
                    | "afc"
                    | "cfc"
                    | "sc"
                    | "ssc"
                    | "bc"
                    | "ac"
                    | "as"
                    | "us"
                    | "rc"
                    | "cd"
                    | "cp"
                    | "sv"
                    | "fsv"
                    | "tsg"
                    | "vfb"
                    | "vfl"
                    | "osc"
                    | "calcio"
                    | "1"
            )
        {
            continue;
        }
        if !parts.is_empty()
            && number(w)
            && ((w.len() == 2 && w.starts_with('0'))
                || (w.len() == 4 && (w.starts_with("18") || w.starts_with("19"))))
        {
            continue;
        }
        parts.push(w);
    }
    let base = parts.join(" ");
    let bare = if base.is_empty() { &original } else { &base };
    let id = format!(
        "{}:{}:{}",
        sport.key(),
        variant,
        if sport == Football { alias(bare) } else { bare }
    );
    Team {
        id,
        name,
        sport: Some(sport),
        variant,
    }
}
fn team_like(text: &str) -> bool {
    let v = plain(text);
    (2..=40).contains(&v.chars().count())
        && v.split_whitespace().count() <= 5
        && v.chars().any(char::is_alphabetic)
        && text
            .split_whitespace()
            .filter(|w| {
                w.chars().take_while(|c| c.is_lowercase()).take(2).count() == 2
                    && !matches!(
                        *w,
                        "de" | "da"
                            | "do"
                            | "di"
                            | "del"
                            | "der"
                            | "den"
                            | "of"
                            | "und"
                            | "and"
                            | "et"
                            | "ve"
                            | "the"
                            | "la"
                            | "le"
                            | "el"
                            | "al"
                            | "im"
                            | "van"
                            | "von"
                            | "bei"
                            | "am"
                    )
            })
            .count()
            < 2
        && !v
            .split('/')
            .next()
            .is_some_and(|p| v.contains('/') && p.ends_with(|c: char| c.is_ascii_digit()))
        && !["ep", "episode", "folge", "teil", "week"].iter().any(|k| {
            v.split(k)
                .skip(1)
                .any(|p| p.trim_start().starts_with(|c: char| c.is_ascii_digit()))
        })
        && !generic(&v)
        && !has(&v, COMPETITION)
        && !words(&v)
            .any(|w| w.starts_with("kupa") || w.starts_with("qualifi") || w.starts_with("hafta"))
        && !shows(&v)
}
#[derive(Clone, Debug)]
struct Pair {
    home: String,
    away: String,
    rest: String,
}
fn pairing(text: &str) -> Option<Pair> {
    let mut notes = Vec::new();
    let mut clean = String::new();
    let mut tail = text;
    while let Some((head, rest)) = tail.split_once(['(', '[']) {
        let Some((note, end)) = rest.split_once([')', ']']) else {
            break;
        };
        clean.push_str(head);
        clean.push(' ');
        notes.push(note);
        tail = end;
    }
    clean.push_str(tail);
    for note in notes {
        clean.push_str(" | ");
        clean.push_str(note);
    }
    let mut parts = Vec::new();
    let mut link = 0;
    let mut buf = Vec::new();
    let mut iter = clean.split_whitespace().peekable();
    while let Some(w) = iter.next() {
        let token = w.to_lowercase();
        let bare = token.trim_end_matches([':', '!', '-']);
        if matches!(bare, "live" | "canlı" | "diretta") {
            continue;
        }
        if bare == "en"
            && iter
                .peek()
                .is_some_and(|w| w.trim_end_matches(':').eq_ignore_ascii_case("direct"))
        {
            iter.next();
            continue;
        }
        let sep = match token.as_str() {
            "-" | "–" | "—" => 1,
            "vs" | "v" | "vs." | "v." | "gegen" | "contre" | "contro" | "@" => 2,
            _ => 0,
        };
        let end = if w == "."
            || w.ends_with([':', '|', '•', ';', ','])
            || (w.ends_with('.')
                && w.trim_end_matches('.')
                    .chars()
                    .rev()
                    .take_while(|c| c.is_alphabetic())
                    .count()
                    >= 4)
        {
            &w[..w.char_indices().next_back()?.0]
        } else {
            w
        };
        if sep == 0 && !end.is_empty() {
            buf.push(end);
        }
        if sep != 0 || w != end || iter.peek().is_none() {
            if !buf.is_empty() {
                parts.push((buf.join(" "), link));
                buf.clear();
            }
            link = sep;
        }
    }
    let good = |i: usize| team_like(&parts[i - 1].0) && team_like(&parts[i].0);
    let i = if let Some(i) = (1..parts.len()).find(|&i| parts[i].1 == 2) {
        if !good(i) {
            return None;
        }
        i
    } else {
        let mut dashes = (1..parts.len()).filter(|&i| parts[i].1 == 1 && good(i));
        let i = dashes.next()?;
        if dashes.next().is_some() {
            return None;
        }
        i
    };
    let rest = parts
        .iter()
        .enumerate()
        .filter_map(|(j, (word, _))| {
            let v = plain(word);
            (j != i
                && j != i - 1
                && !generic(&v)
                && !["commentary", "kick-off", "coverage"]
                    .iter()
                    .any(|w| v.contains(w))
                && !repeat(&v))
            .then_some(word.as_str())
        })
        .collect::<Vec<_>>()
        .join(" · ");
    Some(Pair {
        home: parts[i - 1].0.clone(),
        away: parts[i].0.clone(),
        rest,
    })
}
fn paired(pair: Pair, sport: Sport, title: &str, competition: &str, repeat: bool) -> Option<Event> {
    let context = format!("{} {}", title, pair.rest);
    let a = team(&pair.home, sport, &context);
    let b = team(&pair.away, sport, &context);
    (a.id != b.id).then(|| Event {
        sport: Some(sport),
        title: format!("{} – {}", a.name, b.name),
        teams: vec![a, b],
        competition: if pair.rest.is_empty() {
            competition.into()
        } else {
            pair.rest
        },
        repeat,
        ..Default::default()
    })
}
enum Read {
    Match(Event),
    Open(Pair),
}
fn read(row: &EpgEntry, channel: &str, usual: Option<Sport>) -> Option<Read> {
    let title = compact(&row.title);
    let lead = compact(&row.description.chars().take(140).collect::<String>());
    let value = plain(&title);
    let all = format!("{value} {}", plain(&lead));
    if title.is_empty() {
        return None;
    }
    let named = sport_of(&value);
    if usual.is_none()
        && named.is_none()
        && lead.is_empty()
        && ![" - ", " – ", " — ", " vs ", " v ", " vs. ", " v. ", " @ "]
            .iter()
            .any(|k| value.contains(k))
    {
        return None;
    }
    if shows(&value) {
        return None;
    }
    if named.is_none() && other(&value) {
        return None;
    }
    let told = if other(&all) {
        None
    } else {
        sport_of(&plain(&lead))
    };
    let sport = named.or(told).or(usual);
    let replay = repeat(&value) || repeat(&plain(&lead));
    if sport == Some(Mma) {
        named?;
        let mut title = title
            .replace("(en español)", "")
            .replace("(español)", "")
            .replace("(Español)", "");
        if plain(&title).starts_with("mma |") || plain(&title).starts_with("mma:") {
            title = title[3..].trim_start_matches([' ', ':', '|']).into();
        }
        if title
            .split_whitespace()
            .next_back()
            .is_some_and(|s| plain(s).starts_with("prelim"))
        {
            title.truncate(title.rfind(' ').unwrap_or(0));
            title = title
                .trim_end_matches("Early")
                .trim_end_matches("Fight Pass")
                .trim_end_matches([' ', ':', '-'])
                .into();
        }
        return Some(Read::Match(Event {
            sport,
            title,
            repeat: replay,
            ..Default::default()
        }));
    }
    let in_title = pairing(&title);
    let fallback = if in_title.is_some() { "" } else { &title };
    if let Some(p) = in_title.or_else(|| named.or(told).and_then(|_| pairing(&lead))) {
        if let Some(s) = sport {
            return paired(p, s, &title, fallback, replay).map(Read::Match);
        }
        if other(&all) || !sport_channel(channel, "") {
            return None;
        }
        let club = |v: &str| {
            v.ends_with("spor")
                || matches!(words(v).next(), Some("fc" | "fk" | "afc"))
                || matches!(
                    v.split_whitespace().next_back(),
                    Some("fc" | "cf" | "afc" | "fk")
                )
        };
        if club(&plain(&p.home)) || club(&plain(&p.away)) {
            return paired(p, Football, &title, fallback, replay).map(Read::Match);
        }
        return Some(Read::Open(p));
    }
    named?;
    has(
        &value.replace("conference league", ""),
        "konferenz|conference|multiplex|diretta gol|simulcast",
    )
    .then(|| {
        Read::Match(Event {
            sport: named,
            title,
            repeat: replay,
            ..Default::default()
        })
    })
}

fn spelled(s: &str) -> String {
    if s.chars().any(char::is_lowercase) {
        return s.into();
    }
    let mut out = String::new();
    for piece in s.split_inclusive([' ', '|', '(', ')', '-']) {
        let w = piece.trim_end_matches([' ', '|', '(', ')', '-']);
        let lower = w.to_lowercase();
        match w {
            "VS" | "VS." => out.push_str("vs."),
            "VFB" => out.push_str("VfB"),
            "VFL" => out.push_str("VfL"),
            _ if SHORT.split('|').any(|a| a == lower)
                || w.chars().any(|c| c.is_ascii_digit())
                || w.split_once('.').is_some_and(|(_, b)| !b.is_empty()) =>
            {
                out.push_str(w)
            }
            _ => {
                let mut chars = w.chars();
                if let Some(c) = chars.next() {
                    out.push(c);
                    out.push_str(&chars.as_str().to_lowercase());
                }
            }
        }
        out.push_str(&piece[w.len()..]);
    }
    out
}
fn event_row(name: &str, category: &str, now: i64) -> Option<EpgEntry> {
    let (left, time) = name
        .trim_end_matches([' ', ')'])
        .rsplit_once(char::is_whitespace)?;
    let mut clock = time.split(':');
    let hour = clock.next()?.parse().ok()?;
    let minute = clock.next()?;
    if minute.len() != 2 {
        return None;
    }
    let minute = minute.parse().ok()?;
    let (raw, date) = left.trim_end_matches([',', ' ']).rsplit_once([' ', '('])?;
    let mut parts = date.trim_end_matches('.').split(['.', '/', '-']);
    let a = parts.next()?;
    let month = parts.next()?.parse().ok()?;
    let (year, day) = if a.len() == 4 {
        (Some(a.parse().ok()?), parts.next()?.parse().ok()?)
    } else {
        (
            parts.next().map(|y| y.parse()).transpose().ok()?,
            a.parse().ok()?,
        )
    };
    if parts.next().is_some() {
        return None;
    }
    let raw = raw.trim();
    let raw = raw
        .split_once(':')
        .filter(|(p, _)| (2..=3).contains(&p.len()) && p.chars().all(|c| c.is_ascii_uppercase()))
        .map_or(raw, |(_, title)| title.trim());
    let mut title = raw
        .strip_prefix('|')
        .and_then(|s| s.split_once('|'))
        .map_or(raw, |(_, t)| t.trim())
        .to_owned();
    if has(&plain(category), "nba")
        && ["regular season", "playoff", "play-off", "preseason"]
            .iter()
            .any(|w| plain(&title).starts_with(w))
    {
        title = format!("NBA | {title}");
    }
    let length = match sport_of(&plain(&title))? {
        Football => 135,
        Basketball => 150,
        Mma => 300,
    };
    let here = Local.timestamp_opt(now, 0).single()?.year();
    let time = |y| {
        Local
            .with_ymd_and_hms(y, month, day, hour, minute, 0)
            .earliest()
            .map(|t| t.timestamp())
    };
    let start = match year {
        Some(y) => time(y)?,
        None => (here - 1..=here + 1)
            .filter_map(time)
            .min_by_key(|t| now.abs_diff(*t))?,
    };
    Some(EpgEntry {
        title: spelled(&title),
        description: String::new(),
        start,
        end: start + length * 60,
    })
}

fn bare(id: &str) -> &str {
    id.rsplit(':').next().unwrap_or(id)
}
pub(crate) fn same_side(a: &str, b: &str) -> bool {
    let (long, short) = if a.len() > b.len() { (a, b) } else { (b, a) };
    a == b
        || (long.starts_with(&short[..short.len() - bare(short).len()])
            && (long.strip_prefix(short).is_some_and(|s| s.starts_with(' '))
                || long
                    .strip_suffix(bare(short))
                    .is_some_and(|s| s.ends_with(' '))))
}
fn corners(side: &Team) -> [&str; 2] {
    let name = bare(&side.id);
    [
        name.split(' ').next().unwrap_or(name),
        name.rsplit(' ').next().unwrap_or(name),
    ]
}
fn same_teams(a: &[Team], b: &[Team], apart: i64) -> bool {
    a.len() == 2
        && b.len() == 2
        && ((same_side(&a[0].id, &b[0].id) && same_side(&a[1].id, &b[1].id))
            || (apart < 12 * 3600
                && same_side(&a[0].id, &b[1].id)
                && same_side(&a[1].id, &b[0].id)))
}
const COMMON: &str = "united|city|town|real|club|clube|sporting|racing|athletic|atletico|deportivo|borussia|olympique|county|rovers|wanderers|albion|angeles|york|state|saint|north|west|south|east|golden|trail|new|los|san|den|del|von|the";

fn sport_length(sport: Sport) -> i64 {
    match sport {
        Football => 135 * 60,
        Basketball => 150 * 60,
        Mma => 300 * 60,
    }
}
fn spoken(side: &Team) -> Vec<String> {
    let name = bare(&side.id);
    let words: Vec<String> = name
        .split(' ')
        .filter(|w| w.chars().count() > 3 && !COMMON.split('|').any(|c| c == *w))
        .map(str::to_owned)
        .collect();
    if words.is_empty() {
        vec![name.to_owned()]
    } else {
        words
    }
}
fn spaced(text: &str) -> String {
    let cleaned: String = plain(text)
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    format!(" {} ", compact(&cleaned))
}
fn card_key(title: &str, sport: Sport) -> String {
    let mut name = plain(title);
    for org in ["ufc", "oktagon", "pfl", "bellator"] {
        if let Some((_, tail)) = name.split_once(&format!("{org} ")) {
            let n = words(tail).next().unwrap_or("");
            if number(n) || tail.starts_with("fight night") {
                name = format!("{org} {}", if number(n) { n } else { "fight night" });
                break;
            }
        }
    }
    format!("{}#{name}", sport.key())
}
fn group_key(event: &Event) -> String {
    if !event.teams.is_empty() {
        let name = event
            .teams
            .iter()
            .map(|t| t.id.as_str())
            .collect::<Vec<_>>()
            .join("|");
        format!("{}#{name}", event.sport.unwrap().key())
    } else {
        card_key(&event.title, event.sport.unwrap())
    }
}

struct Planned<'a> {
    fixture: &'a Fixture,
    teams: Vec<Team>,
    words: Vec<Vec<String>>,
    end: i64,
}
fn planned<'a>(plan: &'a [Fixture]) -> Vec<Planned<'a>> {
    plan.iter()
        .map(|fixture| {
            let comp = fixture.competition.as_deref().unwrap_or("");
            let teams = match (fixture.home.as_deref(), fixture.away.as_deref()) {
                (Some(h), Some(a)) if !h.is_empty() && !a.is_empty() => {
                    vec![team(h, fixture.sport, comp), team(a, fixture.sport, comp)]
                }
                _ => Vec::new(),
            };
            let words = teams.iter().map(spoken).collect();
            let end = fixture.start
                + if fixture.day {
                    12 * 3600
                } else {
                    sport_length(fixture.sport)
                };
            Planned {
                fixture,
                teams,
                words,
                end,
            }
        })
        .collect()
}
fn from_plan(entry: &Planned<'_>) -> Event {
    let title = if entry.teams.len() == 2 {
        format!("{} – {}", entry.teams[0].name, entry.teams[1].name)
    } else {
        entry.fixture.title.clone().unwrap_or_default()
    };
    Event {
        sport: Some(entry.fixture.sport),
        teams: entry.teams.clone(),
        title,
        competition: entry.fixture.competition.clone().unwrap_or_default(),
        repeat: false,
        ..Default::default()
    }
}
fn akin(a: &[Team], b: &Planned<'_>) -> bool {
    a.len() == 2
        && b.teams.len() == 2
        && a.iter()
            .zip(&b.teams)
            .zip(&b.words)
            .all(|((side, pteam), pwords)| {
                side.variant == pteam.variant
                    && side.sport == pteam.sport
                    && spoken(side).iter().any(|w| pwords.contains(w))
            })
}
fn named_in(text: &str, entry: &Planned<'_>) -> bool {
    entry.words.len() == 2
        && entry
            .words
            .iter()
            .all(|words| words.iter().any(|w| text.contains(&format!(" {w} "))))
}
/// Channels named after a match, without a time of their own: the plan knows when it starts.
fn plan_entries(channels: &[Station], plan: &[Fixture], now: i64) -> Vec<(Station, EpgEntry)> {
    let entries = planned(plan);
    let near: Vec<&Planned<'_>> = entries
        .iter()
        .filter(|e| !e.fixture.day && e.end > now && e.fixture.start < now + 36 * 3600)
        .collect();
    let mut by_word: HashMap<&str, Vec<&Planned<'_>>> = HashMap::new();
    for entry in &near {
        if let Some(words) = entry.words.first() {
            for word in words {
                by_word.entry(word.as_str()).or_default().push(*entry);
            }
        }
    }
    let mut found = Vec::new();
    if by_word.is_empty() {
        return found;
    }
    const SEPS: &[&str] = &[
        " - ", " – ", " — ", " vs ", " v ", " vs. ", " v. ", " x ", " @ ", " gegen ", " contre ",
        " contro ",
    ];
    for channel in channels {
        let lower = channel.name.to_lowercase();
        if !SEPS.iter().any(|sep| lower.contains(sep)) {
            continue;
        }
        let text = spaced(&channel.name);
        for word in text.split_whitespace() {
            if let Some(list) = by_word.get(word) {
                if let Some(entry) = list.iter().find(|other| named_in(&text, other)) {
                    let home = entry.fixture.home.as_deref().unwrap_or("");
                    let away = entry.fixture.away.as_deref().unwrap_or("");
                    found.push((
                        channel.clone(),
                        EpgEntry {
                            title: format!("{home} - {away}"),
                            description: String::new(),
                            start: entry.fixture.start,
                            end: entry.end,
                        },
                    ));
                    break;
                }
            }
        }
    }
    found
}
/// A programme that names both sides without the usual "A - B", around the planned kick-off.
fn plan_hit(row: &EpgEntry, entries: &[Planned<'_>]) -> Option<usize> {
    let length = row.end - row.start;
    if !(80 * 60..=6 * 3600).contains(&length) {
        return None;
    }
    let near: Vec<usize> = entries
        .iter()
        .enumerate()
        .filter(|(_, e)| {
            !e.words.is_empty()
                && !e.fixture.day
                && row.start > e.fixture.start - 100 * 60
                && row.start < e.fixture.start + 30 * 60
        })
        .map(|(i, _)| i)
        .collect();
    if near.is_empty() {
        return None;
    }
    let desc: String = row.description.chars().take(300).collect();
    let text = spaced(&format!("{} {desc}", row.title));
    let title = plain(&row.title);
    if shows(&title) || repeat(&title) {
        return None;
    }
    near.into_iter().find(|&i| named_in(&text, &entries[i]))
}
/// Keeps only complete entries. The file comes from public sources.
pub(crate) fn read_plan(data: &serde_json::Value) -> Vec<Fixture> {
    let text = |v: &serde_json::Value| v.as_str().map(|s| s.chars().take(80).collect::<String>());
    let mut list = Vec::new();
    let Some(parts) = data.get("parts").and_then(|v| v.as_object()) else {
        return list;
    };
    for rows in parts.values() {
        let Some(items) = rows.as_array() else {
            continue;
        };
        for row in items.iter().take(400) {
            let Some(obj) = row.as_object() else {
                continue;
            };
            let sport = match obj.get("sport").and_then(|v| v.as_str()) {
                Some("football") => Football,
                Some("basketball") => Basketball,
                Some("mma") => Mma,
                _ => continue,
            };
            let Some(start) = obj
                .get("start")
                .and_then(|v| v.as_f64())
                .filter(|n| n.is_finite())
            else {
                continue;
            };
            let home = obj.get("home").and_then(text);
            let away = obj.get("away").and_then(text);
            let title = obj.get("title").and_then(text);
            let has_sides = home.as_deref().is_some_and(|s| !s.is_empty())
                && away.as_deref().is_some_and(|s| !s.is_empty());
            let has_title = title.as_deref().is_some_and(|s| !s.is_empty());
            if !has_sides && !has_title {
                continue;
            }
            list.push(Fixture {
                sport,
                start: start as i64,
                home,
                away,
                title,
                competition: obj.get("competition").and_then(text),
                day: obj.get("day").and_then(|v| v.as_bool()) == Some(true),
            });
        }
    }
    list
}

#[derive(Clone, Debug)]
pub(crate) struct Station {
    pub id: u32,
    pub name: String,
    pub category: String,
    pub epg: String,
}
struct Group {
    event: Event,
    last: i64,
    all: Vec<Broadcast>,
    plan: Option<usize>,
}
#[cfg(test)]
fn events<'a>(
    guide: impl IntoIterator<Item = (&'a Station, &'a [EpgEntry])>,
    now: i64,
) -> Vec<Event> {
    events_with_plan(guide, now, &[])
}
fn events_with_plan<'a>(
    guide: impl IntoIterator<Item = (&'a Station, &'a [EpgEntry])>,
    now: i64,
    plan: &[Fixture],
) -> Vec<Event> {
    let planned_list = planned(plan);
    let mut rows = Vec::new();
    let mut open = Vec::new();
    let mut learned = HashMap::new();
    let mut memo = HashMap::new();
    for (channel, list) in guide {
        let usual = sport_of(&plain(&channel.name));
        let sports = sport_channel(&channel.name, "");
        for row in list.iter().filter(|r| r.end > now && r.end > r.start) {
            let hit = memo
                .entry((usual, sports, &row.title, &row.description))
                .or_insert_with(|| read(row, &channel.name, usual));
            match hit {
                Some(Read::Match(event)) => {
                    for t in &event.teams {
                        let name = bare(&t.id);
                        let first = corners(t)[0];
                        for s in [name, first] {
                            if s == name || s.len() > 4 {
                                let sport = learned.entry(s.to_string()).or_insert(t.sport);
                                if *sport != t.sport {
                                    *sport = None;
                                }
                            }
                        }
                    }
                    rows.push((channel.id, row, event.clone()));
                }
                Some(Read::Open(p)) => {
                    if let Some(pidx) = (!planned_list.is_empty())
                        .then(|| plan_hit(row, &planned_list))
                        .flatten()
                    {
                        rows.push((channel.id, row, from_plan(&planned_list[pidx])));
                    } else {
                        open.push((channel.id, row, p.clone()));
                    }
                }
                None => {
                    if let Some(pidx) = (!planned_list.is_empty())
                        .then(|| plan_hit(row, &planned_list))
                        .flatten()
                    {
                        rows.push((channel.id, row, from_plan(&planned_list[pidx])));
                    }
                }
            }
        }
    }
    for (id, row, p) in open {
        let lookup = |s| {
            learned
                .get(bare(&team(s, Football, "").id))
                .copied()
                .flatten()
        };
        if let Some(kind) = lookup(&p.home).filter(|s| Some(*s) == lookup(&p.away)) {
            if let Some(event) = paired(p, kind, &row.title, "", false) {
                rows.push((id, row, event));
            }
        }
    }
    rows.sort_by_key(|(_, r, _)| r.start);
    let mut groups: Vec<Group> = Vec::new();
    let mut by_key: HashMap<String, Vec<usize>> = HashMap::new();
    let mut by_word: HashMap<String, Vec<usize>> = HashMap::new();
    const REPLAY: i64 = 72 * 3600;
    for (id, r, mut found) in rows {
        let key = group_key(&found);
        let list = by_key.entry(key.clone()).or_default();
        let mut index = list
            .iter()
            .copied()
            .find(|&i| r.start - groups[i].last < REPLAY);
        if index.is_none() && !found.teams.is_empty() {
            index = corners(&found.teams[0]).iter().find_map(|w| {
                by_word.get(*w)?.iter().rev().take(200).copied().find(|&i| {
                    let apart = r.start - groups[i].last;
                    apart < REPLAY && same_teams(&groups[i].event.teams, &found.teams, apart)
                })
            });
            if let Some(i) = index {
                list.push(i);
            }
        }
        let i = if let Some(i) = index {
            let e = &mut groups[i].event;
            if e.competition.is_empty() {
                e.competition = found.competition;
            }
            if found.teams.len() == 2
                && found.title.chars().count() > e.title.chars().count()
                && found.teams.iter().all(|t| t.name.chars().count() <= 28)
                && same_side(&found.teams[0].id, &e.teams[0].id)
            {
                e.title = found.title;
                e.teams = found.teams;
            }
            i
        } else {
            let i = groups.len();
            found.id = if list.is_empty() {
                key
            } else {
                format!("{key}@{}", list.len())
            };
            list.push(i);
            for w in found.teams.iter().flat_map(corners).collect::<HashSet<_>>() {
                by_word.entry(w.into()).or_default().push(i);
            }
            groups.push(Group {
                last: r.start,
                all: Vec::new(),
                event: found.clone(),
                plan: None,
            });
            i
        };
        let group = &mut groups[i];
        group.last = r.start;
        if !group
            .all
            .iter()
            .rev()
            .take_while(|b| b.start == r.start)
            .any(|b| b.channel == id)
        {
            group.all.push(Broadcast {
                channel: id,
                start: r.start,
                end: r.end,
                title: r.title.clone(),
                repeat: found.repeat,
            });
        }
    }
    for (pidx, entry) in planned_list.iter().enumerate() {
        if entry.end <= now {
            continue;
        }
        let fixture = entry.fixture;
        let mut candidates = Vec::new();
        let mut seen = HashSet::new();
        if !entry.teams.is_empty() {
            for w in corners(&entry.teams[0])
                .into_iter()
                .chain(entry.words[0].iter().map(String::as_str))
            {
                if let Some(list) = by_word.get(w) {
                    for &idx in list {
                        if seen.insert(idx) {
                            candidates.push(idx);
                        }
                    }
                }
            }
        } else if let Some(list) = by_key.get(&card_key(
            fixture.title.as_deref().unwrap_or(""),
            fixture.sport,
        )) {
            for &idx in list {
                if seen.insert(idx) {
                    candidates.push(idx);
                }
            }
        }
        let away = |idx: usize| {
            groups[idx]
                .all
                .iter()
                .map(|b| (b.start - fixture.start).abs())
                .min()
                .unwrap_or(i64::MAX)
        };
        let exact = |idx: usize| {
            entry.teams.is_empty() || same_teams(&groups[idx].event.teams, &entry.teams, away(idx))
        };
        let matched = candidates
            .into_iter()
            .filter(|&idx| {
                groups[idx].plan.is_none()
                    && away(idx) < REPLAY
                    && (exact(idx) || akin(&groups[idx].event.teams, entry))
            })
            .min_by_key(|&idx| (!exact(idx), away(idx)));
        if let Some(idx) = matched {
            let group = &mut groups[idx];
            group.plan = Some(pidx);
            if group.event.competition.is_empty() {
                if let Some(comp) = &fixture.competition {
                    group.event.competition = comp.clone();
                }
            }
        } else {
            let mut event = from_plan(entry);
            event.id = format!(
                "plan:{}:{}:{}",
                fixture.sport.key(),
                fixture.start,
                fixture
                    .home
                    .as_deref()
                    .or(fixture.title.as_deref())
                    .unwrap_or("")
            );
            groups.push(Group {
                event,
                last: fixture.start,
                all: Vec::new(),
                plan: Some(pidx),
            });
        }
    }
    let mut result = Vec::new();
    for Group {
        mut event,
        all,
        plan: pidx,
        ..
    } in groups
    {
        if let Some(pidx) = pidx {
            let entry = &planned_list[pidx];
            if all.is_empty()
                || (!entry.fixture.day && all.iter().all(|other| other.start > entry.end))
            {
                event.repeat = false;
                event.start = entry.fixture.start;
                event.end = entry.end;
                event.broadcasts = Vec::new();
                event.later = all;
                event.planned = Some(if entry.fixture.day {
                    PlannedKind::Day
                } else {
                    PlannedKind::Time
                });
                result.push(event);
                continue;
            }
        }
        let first = all.iter().find(|b| !b.repeat).unwrap_or(&all[0]).clone();
        event.start = first.start;
        event.end = first.end;
        event.repeat = first.repeat;
        let mut seen = HashSet::new();
        for b in all {
            if b.repeat == first.repeat
                && (b.end.min(first.end) - b.start.max(first.start)) * 2
                    >= (b.end - b.start).min(first.end - first.start)
            {
                if seen.insert(b.channel) {
                    event.end = event.end.max(b.end);
                    event.broadcasts.push(b);
                }
            } else {
                event.later.push(b);
            }
        }
        result.push(event);
    }
    result.sort_by(|a, b| a.start.cmp(&b.start).then_with(|| a.title.cmp(&b.title)));
    result
}
pub(crate) fn section(e: &Event, now: i64) -> usize {
    // Matches only the plan knows cannot be watched from this list. They come last.
    if e.broadcasts.is_empty() {
        3
    } else if e.start <= now {
        0
    } else if e.start <= now + 7200 {
        1
    } else {
        2
    }
}
pub(crate) fn matches(text: &str, query: &str) -> bool {
    let text = plain(text);
    plain(query).split_whitespace().all(|w| text.contains(w))
}
fn guide_groups(channels: &[Station]) -> Vec<Vec<usize>> {
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut by_id = HashMap::new();
    for (i, c) in channels.iter().enumerate() {
        if c.epg.is_empty() {
            groups.push(vec![i]);
            continue;
        }
        let idx = *by_id.entry(&c.epg).or_insert_with(|| {
            groups.push(Vec::new());
            groups.len() - 1
        });
        groups[idx].push(i);
    }
    groups
}

#[cfg(test)]
mod tests {
    use super::*;
    const NOW: i64 = 1_800_000_000;
    fn row(title: &str, offset: i64, min: i64, desc: &str) -> EpgEntry {
        EpgEntry {
            title: title.into(),
            description: desc.into(),
            start: NOW + offset,
            end: NOW + offset + min * 60,
        }
    }
    fn station(id: u32, name: &str, epg: &str) -> Station {
        Station {
            id,
            name: name.into(),
            category: String::new(),
            epg: epg.into(),
        }
    }
    fn found(row: &EpgEntry, on: &str) -> Option<Event> {
        match read(row, on, sport_of(&plain(on)))? {
            Read::Match(e) => Some(e),
            _ => None,
        }
    }
    fn names(s: &str, desc: &str) -> Option<String> {
        found(&row(s, 0, 120, desc), "Sport 1").map(|e| {
            if e.teams.is_empty() {
                e.title
            } else {
                e.teams
                    .iter()
                    .map(|t| t.name.as_str())
                    .collect::<Vec<_>>()
                    .join("/")
            }
        })
    }
    fn schedule(rows: Vec<(&str, Vec<EpgEntry>)>) -> Vec<Event> {
        let stations: Vec<_> = rows
            .iter()
            .enumerate()
            .map(|(i, (n, _))| station(i as u32 + 1, n, ""))
            .collect();
        events(
            stations.iter().zip(rows.iter().map(|(_, r)| r.as_slice())),
            NOW,
        )
    }
    #[test]
    fn one_match_two_channels() {
        let e = schedule(vec![
            (
                "Dado Sport 1",
                vec![row(
                    "Fußball: Premier League, Manchester United - FC Arsenal",
                    -600,
                    120,
                    "",
                )],
            ),
            (
                "Dado Sport 2",
                vec![row(
                    "Live: Man United vs. Arsenal FC (Premier League)",
                    -900,
                    130,
                    "",
                )],
            ),
            (
                "Dado Sport 3",
                vec![row(
                    "Premier League Highlights: Manchester United - FC Arsenal",
                    -600,
                    120,
                    "",
                )],
            ),
            (
                "Dado Sport 4",
                vec![row(
                    "Fußball: Manchester United - FC Arsenal (Wdh.)",
                    -600,
                    120,
                    "",
                )],
            ),
            (
                "Dado Sport 5",
                vec![row(
                    "Frauenfußball: Manchester United Women - Arsenal Women, Women's Super League",
                    -600,
                    120,
                    "",
                )],
            ),
            (
                "Manchester United TV",
                vec![row("Kochen mit Freunden", -600, 120, "")],
            ),
        ]);
        assert_eq!(e.len(), 2);
        let game = &e[0];
        assert!(!game.repeat);
        assert!(game.teams[0].variant.is_empty());
        assert_eq!(
            game.broadcasts
                .iter()
                .map(|b| b.channel)
                .collect::<Vec<_>>(),
            [2, 1]
        );
        assert_eq!(
            game.later
                .iter()
                .map(|b| (b.channel, b.repeat))
                .collect::<Vec<_>>(),
            [(4, true)]
        );
        assert_eq!(e[1].teams[0].variant, "women");
        assert_eq!(
            e.iter()
                .flat_map(|x| &x.teams)
                .filter(|s| matches(&s.name, "manchester UNITED"))
                .count(),
            2
        );
    }
    #[test]
    fn repeats_languages_and_spellings() {
        let s =
            "Newcastle United vs Nottingham Forest - English Premier League 2026/2027 - Week 18";
        let e=schedule(vec![
    ("AR: beIN Sports 1",vec![row(s,-600,120,""),row(s,30000,120,"")]),
    ("TR: beIN Sports 3",vec![row("Newcastle - Nott'm Forest",-300,120,"")]),
    ("PL: Canal+ Sport",vec![row("Piłka nożna: Liga hiszpańska - mecz: RC Deportivo La Coruna - Real Madryt CF",7200,120,"")]),
    ("TR: beIN Sports 2",vec![row("Kayserispor - Batman P.",9000,120,"")]),
    ("UK: Sky Sports Main Event",vec![row("Live FNF",12000,150,"Leeds United v Everton (Kick-off 8.00pm). Coverage of the Premier League match from Elland Road.")])]);
        assert_eq!(
            e.iter()
                .map(|e| (e.title.as_str(), e.sport, e.broadcasts.len(), e.later.len()))
                .collect::<Vec<_>>(),
            [
                ("Newcastle United – Nottingham Forest", Some(Football), 2, 1),
                (
                    "RC Deportivo La Coruna – Real Madryt CF",
                    Some(Football),
                    1,
                    0
                ),
                ("Kayserispor – Batman P.", Some(Football), 1, 0),
                ("Leeds United – Everton", Some(Football), 1, 0)
            ]
        );
    }
    #[test]
    fn clubs_called_sporting_are_teams() {
        assert!(team_like("Sporting Gijon") && team_like("Sporting CP"));
        assert!(!team_like("Sport1") && !team_like("Sports"));
    }

    #[test]
    fn provider_dates() {
        let at = |y, m, d, h, n| {
            Local
                .with_ymd_and_hms(y, m, d, h, n, 0)
                .unwrap()
                .timestamp()
        };
        let get = |name: &str, category: &str| {
            let row = event_row(name, category, at(2026, 12, 31, 20, 0))?;
            let e = found(&row, name)?;
            Some((e.sport?, e.title, e.competition, row.start))
        };
        assert_eq!(
            get("DE: LALIGA - REAL MADRID - GETAFE (03.01 16:12)", "").unwrap(),
            (
                Football,
                "Real Madrid – Getafe".into(),
                "Laliga".into(),
                at(2027, 1, 3, 16, 12)
            )
        );
        assert_eq!(
            get(
                "DE: REGULAR SEASON | ROCKETS VS MAVERICKS (02.01.2027 02:30)",
                "DE FORMEL 1 - NBA"
            )
            .unwrap(),
            (
                Basketball,
                "Rockets – Mavericks".into(),
                "NBA".into(),
                at(2027, 1, 2, 2, 30)
            )
        );
        assert_eq!(
            get(
                "DE: FUSSBALL | VFB STUTTGART - FSV MAINZ 05 (15.01.2027 20:15)",
                ""
            )
            .unwrap(),
            (
                Football,
                "VfB Stuttgart – FSV Mainz 05".into(),
                "".into(),
                at(2027, 1, 15, 20, 15)
            )
        );
        assert_eq!(get("DE: FC BAYERN MÜNCHEN BASKETBALL - RATIOPHARM ULM | DYN TOPSPIEL (2027-01-02 14:40:00)","").unwrap().0,Basketball);
        assert_eq!(
            get(
                "DE: MMA | OKTAGON 101: DALASLAN VS. KINEHAN (16.01.2027 17:30)",
                ""
            )
            .unwrap()
            .1,
            "Oktagon 101: Dalaslan vs. Kinehan"
        );
        for name in [
            "DE: NFL | BALTIMORE RAVENS @ CINCINNATI BENGALS (01.01.2027 02:10)",
            "DE: SPORT EUROPE PPV 1 NO EVENT STREAMING",
            "DE: Sky Sport 1",
            "DE: BORUSSIA DORTMUND - THÜRINGER HC (2027-01-03 15:45:00)",
            "DE: UFC DALLAS: POST-FIGHT PRESS CONFERENCE (17.01.2027 05:15)",
            "UK: UFC BJJ 15 (22.01.2027 02:00)",
        ] {
            assert!(get(name, "").is_none(), "{name}");
        }
    }
    #[test]
    fn second_leg() {
        let e = schedule(vec![(
            "Sport",
            vec![
                row("Fußball: Inter - Milan", 3600, 120, ""),
                row("Fußball: Milan - Inter", 90000, 120, ""),
                row("Fußball: Inter - Milan", -90000, 120, ""),
            ],
        )]);
        assert_eq!(
            e.iter().map(|e| section(e, NOW)).collect::<Vec<_>>(),
            [1, 2]
        );
    }
    #[test]
    fn clear_only() {
        for (s, d, expected) in [
            (
                "Fußball: Bundesliga, 15. Spieltag: FC Bayern München - Borussia Dortmund",
                "",
                "FC Bayern München/Borussia Dortmund",
            ),
            (
                "Bundesliga - 1. FC Köln - FC Schalke 04",
                "",
                "1. FC Köln/FC Schalke 04",
            ),
            (
                "Süper Lig: Galatasaray - Fenerbahçe",
                "",
                "Galatasaray/Fenerbahçe",
            ),
            (
                "NBA: Los Angeles Lakers @ Boston Celtics",
                "",
                "Los Angeles Lakers/Boston Celtics",
            ),
            (
                "Live Fußball",
                "Real Madrid - FC Barcelona. La Liga, 17. Spieltag.",
                "Real Madrid/FC Barcelona",
            ),
            (
                "UEFA Champions League: Paris Saint-Germain - Manchester City",
                "",
                "Paris Saint-Germain/Manchester City",
            ),
            (
                "UFC 310: Pantoja vs. Asakura",
                "",
                "UFC 310: Pantoja vs. Asakura",
            ),
            ("Bundesliga Konferenz", "", "Bundesliga Konferenz"),
        ] {
            assert_eq!(names(s, d).as_deref(), Some(expected), "{s}");
        }
        for s in [
            "Handball-Bundesliga: THW Kiel - SC Magdeburg",
            "EHF Champions League Handball: Kiel - Barcelona",
            "NFL Football: Chiefs - Bills",
            "Fußball: Die Analyse",
            "Fußball: Bundesliga: FC Augsburg - Hinrunde 26-27",
            "Fußball: Rudi Völler - Es gibt nur einen",
            "Football: EPL Netbusters - 2026/2027 EP 17",
            "Bundesliga - Das Magazin",
            "Tatort: Mord - Totschlag",
            "UEFA Conference League",
            "Tennis: Zverev - Sinner",
            "Premier League Classics: Arsenal - Chelsea",
            "Fußball: Ajax - Feyenoord - PSV",
            "Fußball",
            "Tagesschau",
            "",
        ] {
            assert_eq!(names(s, ""), None, "{s}");
        }
        assert!(found(&row("Mord - Totschlag", 0, 120, ""), "ARD").is_none());
    }
    #[test]
    fn separators() {
        let p = pairing("Arsenal v Chelsea, Premier League").unwrap();
        assert_eq!(
            (p.home.as_str(), p.away.as_str(), p.rest.as_str()),
            ("Arsenal", "Chelsea", "Premier League")
        );
        assert!(pairing("Sport - News").is_none());
        assert_eq!(sport_of(&plain("Basketball-Bundesliga")), Some(Basketball));
        assert_eq!(sport_of(&plain("Handball-Bundesliga")), None);
        for (n, yes) in [
            ("DE: Sky Sport Bundesliga 1", true),
            ("beIN SPORTS 1 TR", true),
            ("DAZN 2", true),
            ("Eurosport 1", true),
            ("ProSieben", false),
            ("DE: |MAGENTA| ZDF", false),
            ("DE: |MAGENTA| SPORT1", true),
            ("Transport TV", false),
        ] {
            assert_eq!(sport_channel(n, ""), yes, "{n}");
        }
    }
    #[test]
    fn shared_guide() {
        assert_eq!(
            guide_groups(&[
                station(1, "Sport HD", "s1"),
                station(2, "Sport FHD", "s1"),
                station(3, "Ohne", ""),
                station(4, "Auch ohne", "")
            ]),
            [vec![0, 1], vec![2], vec![3]]
        );
    }
    #[test]
    fn large_guide() {
        let guide: Vec<_> = (0..3000)
            .map(|i| {
                (
                    station(i, &format!("Sport {i}"), ""),
                    (0..40)
                        .map(|n| {
                            row(
                                &if n % 4 == 0 {
                                    format!("Fußball: Team {} - Gegner {n}", i % 500)
                                } else {
                                    format!("Sendung {n}")
                                },
                                n * 3600,
                                60,
                                "",
                            )
                        })
                        .collect::<Vec<_>>(),
                )
            })
            .collect();
        let e = events(guide.iter().map(|(s, r)| (s, r.as_slice())), NOW);
        assert!(e.len() > 4900, "{}", e.len());
    }

    fn fixture(home: &str, away: &str, offset: i64, day: bool, competition: &str) -> Fixture {
        Fixture {
            sport: Football,
            start: NOW + offset,
            home: Some(home.into()),
            away: Some(away.into()),
            title: None,
            competition: Some(competition.into()),
            day,
        }
    }
    fn schedule_with_plan(rows: Vec<(&str, Vec<EpgEntry>)>, plan: &[Fixture]) -> Vec<Event> {
        let stations: Vec<_> = rows
            .iter()
            .enumerate()
            .map(|(i, (n, _))| station(i as u32 + 1, n, ""))
            .collect();
        events_with_plan(
            stations.iter().zip(rows.iter().map(|(_, r)| r.as_slice())),
            NOW,
            plan,
        )
    }
    #[test]
    fn plan_names_hidden_programmes_and_adds_unannounced_matches() {
        let plan = vec![
            fixture("Leeds United", "Everton", 0, false, "Premier League"),
            fixture(
                "Brighton & Hove Albion",
                "Manchester United",
                86400,
                false,
                "Premier League",
            ),
            fixture("Real Madrid", "Getafe", 3600, true, "La Liga"),
        ];
        let e = schedule_with_plan(
            vec![
                (
                    "Sky Sports Main Event",
                    vec![row(
                        "Friday Night Football",
                        -1800,
                        180,
                        "Leeds United take on Everton at Elland Road.",
                    )],
                ),
                (
                    "Sky Sports News",
                    vec![row(
                        "Football Magazine Show",
                        -1800,
                        180,
                        "Leeds United and Everton in the talk.",
                    )],
                ),
                (
                    "Dado Sport",
                    vec![row("LaLiga: Real Madrid CF - Getafe", 7200, 120, "")],
                ),
            ],
            &plan,
        );
        let by = |word: &str| {
            e.iter()
                .filter(|event| event.title.contains(word))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            by("Leeds")
                .iter()
                .map(|event| event
                    .broadcasts
                    .iter()
                    .map(|b| b.channel)
                    .collect::<Vec<_>>())
                .collect::<Vec<_>>(),
            vec![vec![1]]
        );
        assert_eq!(by("Leeds")[0].planned, None);
        assert_eq!(
            by("Brighton")
                .iter()
                .map(|event| (event.planned, event.broadcasts.len(), event.start))
                .collect::<Vec<_>>(),
            vec![(Some(PlannedKind::Time), 0, NOW + 86400)]
        );
        assert_eq!(
            by("Getafe")
                .iter()
                .map(|event| (event.planned, event.broadcasts.len()))
                .collect::<Vec<_>>(),
            vec![(None, 1)]
        );
    }
    #[test]
    fn official_and_everyday_club_names_match_without_city_rivals() {
        let plan = vec![
            fixture(
                "RC Celta de Vigo",
                "RC Deportivo La Coruña",
                0,
                false,
                "La Liga",
            ),
            fixture("Manchester City", "Arsenal", 0, false, "Premier League"),
        ];
        let e = schedule_with_plan(
            vec![
                (
                    "Dado Sport 1",
                    vec![row("La Liga: Celta Vigo - A Coruna", 0, 120, "")],
                ),
                (
                    "Dado Sport 2",
                    vec![row(
                        "Premier League: Manchester United - Everton",
                        0,
                        120,
                        "",
                    )],
                ),
            ],
            &plan,
        );
        assert_eq!(e.iter().filter(|ev| ev.title.contains("Vigo")).count(), 1);
        let mut manchester: Vec<_> = e
            .iter()
            .filter(|ev| ev.title.contains("Manchester"))
            .map(|ev| ev.broadcasts.len())
            .collect();
        manchester.sort();
        assert_eq!(manchester, vec![0, 1]);
    }
    #[test]
    fn later_repeat_keeps_planned_kickoff_and_day_is_never_now() {
        let e = schedule_with_plan(
            vec![(
                "Dado Sport 1",
                vec![row("Premier League: Chelsea - Fulham", 40_000, 120, "")],
            )],
            &[
                fixture("Chelsea", "Fulham", 600, false, "Premier League"),
                fixture("Lens", "Lille", -3600, true, "Ligue 1"),
            ],
        );
        let chelsea = e.iter().find(|ev| ev.title.contains("Chelsea")).unwrap();
        assert_eq!(
            (chelsea.start, chelsea.broadcasts.len(), chelsea.later.len()),
            (NOW + 600, 0, 1)
        );
        let secs: Vec<_> = e.iter().map(|ev| section(ev, NOW)).collect();
        assert_eq!(secs, [3, 3]);
    }
    #[test]
    fn channel_named_after_match_gets_time_from_plan() {
        let channels = [
            station(1, "EVENT 7: LEEDS VS EVERTON", ""),
            station(2, "Leeds United TV", ""),
            station(3, "Kino - Everton", ""),
        ];
        let plan = [fixture(
            "Leeds United",
            "Everton",
            3600,
            false,
            "Premier League",
        )];
        let found = plan_entries(&channels, &plan, NOW);
        assert_eq!(
            found
                .iter()
                .map(|(ch, r)| (ch.id, r.start))
                .collect::<Vec<_>>(),
            vec![(1, NOW + 3600)]
        );
        assert!(plan_entries(
            &channels,
            &[fixture(
                "Leeds United",
                "Everton",
                5 * 86400,
                false,
                "Premier League"
            )],
            NOW
        )
        .is_empty());
    }
    #[test]
    fn plan_file_keeps_only_complete_entries_and_handles_invalid_data() {
        assert!(read_plan(&serde_json::Value::Null).is_empty());
        assert!(read_plan(&serde_json::json!({
            "parts": {
                "a": "x",
                "b": [
                    null,
                    { "sport": "golf", "start": 1, "title": "x" },
                    { "sport": "mma", "start": "1", "title": "x" },
                    { "sport": "football", "start": 5, "home": "A" }
                ]
            }
        }))
        .is_empty());
        let valid = read_plan(&serde_json::json!({
            "parts": {
                "a": [{ "sport": "mma", "start": 5, "title": "UFC 336" }]
            }
        }));
        assert_eq!(valid.len(), 1);
        assert_eq!(valid[0].title.as_deref(), Some("UFC 336"));
        // Invalid plan must not break existing schedule recognition.
        let e = schedule_with_plan(
            vec![(
                "Dado Sport 1",
                vec![row(
                    "Fußball: Premier League, Arsenal - Chelsea",
                    -600,
                    120,
                    "",
                )],
            )],
            &read_plan(&serde_json::json!({ "parts": "broken" })),
        );
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].broadcasts.len(), 1);
    }
}

// One job per visible page. Dropping its receiver discards late results, and
// aborting the job drops the JoinSet (including all pending HTTP requests).
use crate::types::{Profile, ProfileKind};
use std::{
    sync::{mpsc, Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
const STEP: usize = 180;
const WORKERS: usize = 4;
const TTL: Duration = Duration::from_secs(30 * 60);
const PLAN_FRESH: Duration = Duration::from_secs(3 * 3600);
const PLAN_RETRY: Duration = Duration::from_secs(10 * 60);
const PLAN_TIMEOUT: Duration = Duration::from_secs(12);
const PLAN_MAX_BYTES: usize = 2 * 1024 * 1024;
#[derive(Default)]
struct PlanCache {
    fixtures: Arc<Vec<Fixture>>,
    next_fetch: Option<Instant>,
}
fn plan_cache() -> &'static Mutex<PlanCache> {
    static CACHE: OnceLock<Mutex<PlanCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(PlanCache::default()))
}
fn cached_plan() -> Arc<Vec<Fixture>> {
    plan_cache()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .fixtures
        .clone()
}
fn reserve_plan_fetch() -> bool {
    let mut cache = plan_cache().lock().unwrap_or_else(|e| e.into_inner());
    let now = Instant::now();
    if cache.next_fetch.is_some_and(|next| now < next) {
        return false;
    }
    cache.next_fetch = Some(now + PLAN_RETRY);
    true
}
async fn fetch_plan() -> Result<Vec<Fixture>, ()> {
    let base =
        serde_json::from_str::<serde_json::Value>(include_str!("../connect/public-config.json"))
            .ok()
            .and_then(|v| {
                v["apiUrl"]
                    .as_str()
                    .map(|s| s.trim_end_matches('/').to_owned())
            })
            .filter(|s| !s.is_empty())
            .ok_or(())?;
    let client = reqwest::Client::builder()
        .timeout(PLAN_TIMEOUT)
        .build()
        .map_err(|_| ())?;
    let mut response = client
        .get(format!("{base}/sport.json"))
        .send()
        .await
        .map_err(|_| ())?;
    if !response.status().is_success() {
        return Err(());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if bytes.len() + chunk.len() > PLAN_MAX_BYTES {
            return Err(());
        }
        bytes.extend_from_slice(&chunk);
    }
    let value: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| ())?;
    Ok(read_plan(&value))
}
struct Cached {
    at: Instant,
    timestamp: i64,
    rows: Vec<EpgEntry>,
}
type Cache = Arc<Mutex<HashMap<String, Arc<Cached>>>>;
#[derive(Default)]
pub(crate) struct Schedule {
    pub games: Vec<Event>,
    pub teams: Vec<Team>,
    pub names: HashMap<u32, String>,
    pub total: usize,
    pub searched: usize,
    pub filled: usize,
    pub named: usize,
    pub at: i64,
    pub until: i64,
    pub loading: bool,
    pub error: bool,
    pub has_plan: bool,
}
struct Job {
    task: tokio::task::JoinHandle<()>,
    updates: mpsc::Receiver<Schedule>,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.task.abort();
    }
}
#[derive(Default)]
pub(crate) struct Guide {
    cache: Cache,
    job: Option<Job>,
    pub schedule: Schedule,
    pub limit: usize,
    pub(crate) session: Option<u64>,
    pub(crate) locks: HashSet<String>,
    checked: Option<Instant>,
}
impl Guide {
    pub fn pause(&mut self) {
        self.job = None;
        self.checked = None;
    }
    pub fn poll(&mut self) -> bool {
        let mut changed = false;
        if let Some(job) = &self.job {
            while let Ok(update) = job.updates.try_recv() {
                self.schedule = update;
                changed = true;
            }
            if job.task.is_finished() {
                while let Ok(update) = job.updates.try_recv() {
                    self.schedule = update;
                    changed = true;
                }
                if self.schedule.loading {
                    self.schedule.error = true;
                    self.schedule.loading = false;
                }
                self.job = None;
                self.checked = Some(Instant::now());
            }
        }
        changed
    }
    pub fn due(&self) -> bool {
        self.job.is_none()
            && self
                .checked
                .is_none_or(|t| !self.schedule.error && t.elapsed() >= Duration::from_secs(60))
    }
    pub fn more(&mut self) {
        self.limit += STEP;
        self.pause();
    }
    pub fn start(&mut self, app: &crate::app::App, ctx: &egui::Context, profile: Profile) {
        self.limit = self.limit.max(STEP);
        let limit = self.limit;
        let timeout = app.settings.network_timeout_s;
        let categories: HashMap<_, _> = app
            .library
            .live_categories
            .iter()
            .map(|c| (&c.id, &c.name))
            .collect();
        let stations: Vec<_> = app
            .library
            .channels
            .iter()
            .filter(|ch| {
                !app.parental.policy.enabled() || !app.parental_locked(&format!("live:{}", ch.id))
            })
            .map(|ch| Station {
                id: ch.id,
                name: ch.name.clone(),
                category: categories
                    .get(&ch.category_id)
                    .map_or_else(String::new, |s| (*s).clone()),
                epg: ch.epg_channel_id.trim().into(),
            })
            .collect();
        self.schedule.loading = true;
        self.schedule.error = false;
        let (tx, updates) = mpsc::channel();
        let ctx = ctx.clone();
        let cache = self.cache.clone();
        let task = app.rt.spawn(async move {
            let now = chrono::Utc::now().timestamp();
            let mut plan = cached_plan();
            let mut plan_task = reserve_plan_fetch().then(|| {
                tokio::spawn(async move {
                    if let Ok(list) = fetch_plan().await {
                        let mut cache = plan_cache().lock().unwrap_or_else(|e| e.into_inner());
                        cache.fixtures = Arc::new(list);
                        cache.next_fetch = Some(Instant::now() + PLAN_FRESH);
                    }
                })
            });
            let named: Vec<_> = stations
                .iter()
                .filter_map(|s| {
                    event_row(&s.name, &s.category, now)
                        .filter(|r| r.end > now)
                        .map(|r| (s, r))
                })
                .collect();
            let dated_ids: HashSet<u32> = named.iter().map(|(s, _)| s.id).collect();
            let undated: Vec<Station> = stations
                .iter()
                .filter(|s| !dated_ids.contains(&s.id))
                .cloned()
                .collect();
            let mut announced = plan_entries(&undated, &plan, now);
            let sports: Vec<_> = stations
                .iter()
                .filter(|s| {
                    profile.kind == ProfileKind::Xtream
                        && !s.epg.is_empty()
                        && sport_channel(&s.name, &s.category)
                })
                .cloned()
                .collect();
            let groups = guide_groups(&sports);
            let wanted = &groups[..limit.min(groups.len())];
            let cached = |key: &str| {
                cache
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .get(key)
                    .filter(|e| e.at.elapsed() < TTL)
                    .cloned()
            };
            let publish = |loading, error, plan: &[Fixture], announced: &[(Station, EpgEntry)]| {
                let mut out = Schedule {
                    total: groups.len(),
                    searched: wanted.len(),
                    named: named.len(),
                    loading,
                    error,
                    has_plan: !plan.is_empty(),
                    ..Default::default()
                };
                let hits: Vec<_> = wanted
                    .iter()
                    .filter_map(|g| cached(&sports[g[0]].epg).map(|r| (g, r)))
                    .collect();
                let mut guide = Vec::new();
                for (s, r) in &named {
                    out.names.insert(s.id, s.name.clone());
                    guide.push((*s, std::slice::from_ref(r)));
                }
                for (s, r) in announced {
                    out.names.insert(s.id, s.name.clone());
                    guide.push((s, std::slice::from_ref(r)));
                }
                for (g, entry) in &hits {
                    if out.at == 0 || out.at > entry.timestamp {
                        out.at = entry.timestamp;
                    }
                    if entry.rows.is_empty() {
                        continue;
                    }
                    out.filled += 1;
                    out.until = out
                        .until
                        .max(entry.rows.iter().map(|r| r.end).max().unwrap_or(0));
                    for &i in *g {
                        let s = &sports[i];
                        out.names.insert(s.id, s.name.clone());
                        guide.push((s, entry.rows.as_slice()));
                    }
                }
                out.games = events_with_plan(guide, chrono::Utc::now().timestamp(), plan);
                let mut seen = HashSet::new();
                out.teams = out
                    .games
                    .iter()
                    .flat_map(|e| &e.teams)
                    .filter(|t| seen.insert(&t.id))
                    .cloned()
                    .collect();
                out.teams.sort_by_cached_key(|t| plain(&t.name));
                if tx.send(out).is_ok() {
                    ctx.request_repaint();
                }
            };
            let mut queue = wanted
                .iter()
                .map(|g| &sports[g[0]])
                .filter(|s| cached(&s.epg).is_none());
            let mut jobs = tokio::task::JoinSet::new();
            let mut failures = 0;
            let mut last = None;
            let mut plan_done = false;
            loop {
                if let Some(handle) = &plan_task {
                    if handle.is_finished() {
                        plan_task = None;
                        plan = cached_plan();
                        announced = plan_entries(&undated, &plan, now);
                        plan_done = true;
                    }
                }
                while jobs.len() < WORKERS {
                    let Some(station) = queue.next() else {
                        break;
                    };
                    let profile = profile.clone();
                    let key = station.epg.clone();
                    let id = station.id;
                    jobs.spawn(async move {
                        let rows = crate::client::sport_epg(&profile, id, timeout).await;
                        (key, rows)
                    });
                }
                if jobs.is_empty() {
                    publish(plan_task.is_some(), false, &plan, &announced);
                    if let Some(handle) = plan_task.take() {
                        let _ = handle.await;
                        plan = cached_plan();
                        announced = plan_entries(&undated, &plan, now);
                        publish(false, false, &plan, &announced);
                    }
                    break;
                }
                if plan_done
                    || last.is_none_or(|time: Instant| time.elapsed() > Duration::from_millis(700))
                {
                    publish(true, false, &plan, &announced);
                    last = Some(Instant::now());
                    plan_done = false;
                }
                if let Some(Ok((key, Ok(rows)))) = jobs.join_next().await {
                    failures = 0;
                    let entry = Cached {
                        at: Instant::now(),
                        timestamp: chrono::Utc::now().timestamp(),
                        rows,
                    };
                    cache
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .insert(key, Arc::new(entry));
                } else {
                    failures += 1;
                    if failures >= WORKERS {
                        jobs.abort_all();
                        publish(false, true, &plan, &announced);
                        break;
                    }
                }
            }
        });
        self.job = Some(Job { task, updates });
    }
}

#[cfg(test)]
impl Guide {
    pub fn sample(&mut self, generation: u64) {
        self.session = Some(generation);
        self.checked = Some(Instant::now());
        let now = chrono::Utc::now().timestamp();
        let mut data = Vec::new();
        for (i, pair) in [
            "FC Nordstadt - Blau Weiß Hafen",
            "Union Berg - Rot Grün Süd",
            "SV West - Stern Ost",
            "SC Linden - FC See",
            "VfB Tal - FC Wald",
        ]
        .iter()
        .enumerate()
        {
            let at = now + [-1200, -900, 2400, 4800, 12000][i];
            let title = format!("Fußball: Bundesliga, {pair}");
            let station = Station {
                id: i as u32 + 1,
                name: format!("Dado Sport {}", i + 1),
                epg: String::new(),
                category: String::new(),
            };
            self.schedule.names.insert(station.id, station.name.clone());
            data.push((
                station,
                vec![EpgEntry {
                    title,
                    description: String::new(),
                    start: at,
                    end: at + 7200,
                }],
            ));
        }
        let mut extra = data[0].clone();
        extra.0.id = 6;
        self.schedule.names.insert(6, "Dado Sport HD".into());
        let mut later = extra.1[0].clone();
        later.start += 18000;
        later.end += 18000;
        extra.1.push(later);
        data.push(extra);
        self.schedule.games =
            events_with_plan(data.iter().map(|(s, r)| (s, r.as_slice())), now, &[]);
    }
}
