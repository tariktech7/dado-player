//! Local schedule recognition. Keep the vocabulary in sync with the TV client.
use crate::types::{AppLanguage, EpgEntry};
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
impl Team {
    /// What paired devices share besides the id, without empty fields.
    pub fn shared(&self) -> serde_json::Value {
        let mut value = serde_json::json!({"name": self.name});
        if let Some(sport) = self.sport {
            value["sport"] = serde_json::json!(sport);
        }
        if !self.variant.is_empty() {
            value["variant"] = self.variant.as_str().into();
        }
        value
    }
}
#[derive(Clone, Debug)]
pub(crate) struct Broadcast {
    pub channel: u32,
    signal: Signal,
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
    pub kickoff: Option<i64>,
    pub broadcasts: Vec<Broadcast>,
    pub later: Vec<Broadcast>,
    pub likely: Vec<u32>,
    pub planned: Option<PlannedKind>,
    pub league: Option<String>,
    pub league_id: &'static str,
}
/// Competition -> country -> channels that usually carry it.
type Rights = HashMap<String, Vec<(String, Vec<String>)>>;
const BASKETBALL:&str="basketball|basketbol|baskets|basket|koszykowka|pallacanestro|wnba|nba|euroleague|euroliga|fiba|bbl|liga endesa|portuguese lpb";
const MMA: &str = "mma|ufc|bellator|pfl|oktagon|cage warriors|mixed martial arts|one championship";
const FOOTBALL:&str="football|futbol|pilka nozna|spfl|mls|ekstraklasa|pro league|national league|liga wloska|liga hiszpanska|liga francuska|liga portugalska|liga niemiecka|liga angielska|liga szkocka|liga europy|liga mistrzow|calcio|soccer|bundesliga|dfb|champions league|europa league|conference league|premier league|super lig|la liga|laliga|serie a|ligue 1|ligue 2|eredivisie|nations league|fa cup|copa del rey|coppa italia|coupe de france|carabao cup|championship|uefa|fifa|efl|sampiyonlar ligi|ligue des champions|2. liga|3. liga";
const OTHER:&str="american football|nfl|ncaa football|super bowl|college football|handball|pilka reczna|volleyball|siatkowka|hokej|tenis|boks|zeglarstwo|horse racing|bjj|eishockey|ice hockey|hockey|nhl|del2|del|penny del|tischtennis|table tennis|tennis|rugby|cricket|baseball|mlb|darts|snooker|futsal|beach soccer|beachsoccer|esports|esport|e-sports|e-sport|esl|counter-strike|counterstrike|ea sports fc|formel 1|formel1|formula 1|formula1|motogp|golf|radsport|boxen|boxing|wrestling|wwe";
const SHOW:&str="highlights|highlight|zusammenfassung|magazin|magazine|countdown|analyse|analysis|talk|news|nachrichten|pressekonferenz|press conference|documentary|documentaire|best of|klassiker|classics|classic|ruckblick|resume|sintesi|studio|preview|review|reportage|story|legenden|tore|goals|stammtisch|doppelpass|sportschau|embedded|weigh-in|weighin|mayday|wiegen|auslosung|draw|approfondimento|speciale|podcast|vodcast|derleme|skroty|magazyn|netbusters|retro|greatest|hall of fame|all in|die top|bjj|hinrunde|ruckrunde|mythos|ein leben lang|der arzt";
const REPEAT:&str="wdh|wh|wiederholung|replay|repeat|re-run|rerun|re-live|relive|rediffusion|rediff|replica|aufzeichnung";
const COMPETITION:&str="league|laliga|liga|mls|ekstraklasa|ligue|lig|ligi|ligi'nde|pokal|cup|copa|coppa|coupe|serie a|serie b|serie c|eredivisie|bundesliga|championship|nba|wnba|bbl|euroleague|uefa|fifa|quali|testspiel|freundschaftsspiel|friendly|playoffs|playoff|finale|final|halbfinale|viertelfinale|achtelfinale|semi-finals|semi-final|semifinals|semifinal|quarter-finals|quarter-final|quarterfinals|quarterfinal|gruppe|group|runde|round|spieltag|matchday|giornata|journee|saison|season|hinspiel|ruckspiel|leg|relegation|em|wm|euro|world cup|third place";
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
        "paris" => "paris fc",
        "florenz" => "fiorentina",
        "rom" => "roma",
        "lazio rom" => "lazio",
        "genua" => "genoa",
        "neapel" => "napoli",
        "turin" => "torino",
        "juventus turin" => "juventus",
        "atalanta bergamo" => "atalanta",
        "venedig" => "venezia",
        "internazionale" | "inter mediolan" => "inter",
        "rb lipsk" => "rb leipzig",
        "werder brema" => "werder bremen",
        "kolonia" => "koln",
        "real betis sevilla" | "real betis balompie" => "real betis",
        "espanyol barcelona" | "rcd espanyol" => "espanyol",
        "athletic club" => "athletic bilbao",
        "deportivo a coruna" => "deportivo la coruna",
        "havre" => "le havre",
        "sl benfica" | "benfica lissabon" => "benfica",
        "sporting lissabon" => "sporting",
        _ => nations().aliases.get(s).map_or(s, String::as_str),
    }
}

#[derive(Default)]
struct Nations {
    aliases: HashMap<String, String>,
    names: HashMap<String, Vec<String>>,
}
fn nations() -> &'static Nations {
    static TABLE: OnceLock<Nations> = OnceLock::new();
    TABLE.get_or_init(|| {
        let data: std::collections::BTreeMap<String, Vec<String>> =
            serde_json::from_str(include_str!("../shared/nations.json"))
                .expect("shared/nations.json");
        let mut table = Nations::default();
        for names in data.into_values() {
            if let Some(first) = names.first() {
                let key = plain(first);
                for name in &names {
                    table.aliases.insert(plain(name), key.clone());
                }
                table.names.insert(key, names);
            }
        }
        table
    })
}
pub(crate) fn side_name(side: &Team, language: AppLanguage) -> &str {
    if side.sport == Some(Football) {
        if let Some(name) = nation_name(bare(&side.id), language) {
            return name;
        }
    }
    &side.name
}
pub(crate) fn nation_name(key: &str, language: AppLanguage) -> Option<&'static str> {
    let i = match language {
        AppLanguage::En => 0,
        AppLanguage::De => 1,
        AppLanguage::Tr => 2,
        AppLanguage::Fr => 3,
        AppLanguage::It => 4,
    };
    nations().names.get(key)?.get(i).map(String::as_str)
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
/// British guides write "Leeds United play host to Everton at Elland Road".
fn owned(name: &str) -> &str {
    let mut rest = name;
    for _ in 0..4 {
        let Some((word, next)) = rest.split_once(' ') else {
            break;
        };
        if !word.starts_with(char::is_uppercase) || !next.starts_with(char::is_uppercase) {
            break;
        }
        if word.ends_with("'s") || word.ends_with("’s") {
            return next;
        }
        rest = next;
    }
    name
}
fn sentence(text: &str) -> Option<Pair> {
    let start = text
        .find(", ")
        .filter(|&i| text[..i].chars().count() <= 60 && !text[..i].contains('.'))
        .map_or(0, |i| i + 2);
    if start > 0 {
        if let Some(pair) = sentence_body(&text[start..]) {
            return Some(pair);
        }
    }
    sentence_body(text)
}
fn sentence_body(text: &str) -> Option<Pair> {
    let mut body = text.trim_start();
    if body
        .as_bytes()
        .get(..4)
        .is_some_and(|s| s.eq_ignore_ascii_case(b"the "))
    {
        body = &body[4..];
    }
    // The verbs are ASCII. Unicode lowercasing can change byte offsets.
    let lower = body.to_ascii_lowercase();
    const VERBS: &[(&str, bool)] = &[
        (" plays host to ", false),
        (" play host to ", false),
        (" hosts ", false),
        (" host ", false),
        (" welcomes ", false),
        (" welcome ", false),
        (" takes on ", false),
        (" take on ", false),
        (" faces ", false),
        (" face ", false),
        (" entertains ", false),
        (" entertain ", false),
        (" meets ", false),
        (" meet ", false),
        (" visits ", false),
        (" visit ", false),
        (" travels to ", true),
        (" travel to ", true),
    ];
    let (pos, verb, travel) = VERBS
        .iter()
        .filter_map(|&(v, travel)| lower.find(v).map(|pos| (pos, v, travel)))
        .min_by_key(|&(pos, _, _)| pos)?;
    let home = body[..pos].trim();
    if home.contains([',', '.']) || !(3..=40).contains(&home.chars().count()) {
        return None;
    }
    if !home.chars().next().is_some_and(char::is_uppercase) || !team_like(home) {
        return None;
    }
    let mut after = body[pos + verb.len()..].trim_start();
    if travel {
        let after_low = after.to_ascii_lowercase();
        for joiner in [" to face ", " to play ", " to take on "] {
            if let Some(jpos) = after_low.find(joiner) {
                if (3..=40).contains(&after_low[..jpos].chars().count())
                    && !after_low[..jpos].contains([',', '.'])
                {
                    after = after[jpos + joiner.len()..].trim_start();
                    break;
                }
            }
        }
    }
    if after
        .as_bytes()
        .get(..4)
        .is_some_and(|s| s.eq_ignore_ascii_case(b"the "))
    {
        after = &after[4..];
    }
    const STOP: &[&str] = &[
        "at", "in", "on", "for", "from", "as", "to", "with", "when", "this", "who", "by",
        "looking", "hoping",
    ];
    let mut end = after.len();
    for (i, ch) in after.char_indices() {
        if matches!(ch, '.' | ',' | ';' | '(') {
            end = i;
            break;
        }
        if ch == ' ' {
            let rest = &after[i + 1..];
            let next_word = rest
                .split(|c: char| !c.is_alphanumeric())
                .next()
                .unwrap_or("");
            if STOP.iter().any(|&w| next_word.eq_ignore_ascii_case(w)) {
                end = i;
                break;
            }
        }
    }
    let away = after[..end].trim();
    if away.contains([',', '.']) || !(3..=40).contains(&away.chars().count()) {
        return None;
    }
    if !away.chars().next().is_some_and(char::is_uppercase) || !team_like(away) {
        return None;
    }
    Some(Pair {
        home: owned(home).to_owned(),
        away: owned(away).to_owned(),
        rest: String::new(),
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
    if let Some(p) = in_title.or_else(|| {
        named
            .or(told)
            .and_then(|_| pairing(&lead).or_else(|| sentence(&lead)))
    }) {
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

struct Planned {
    fixture: Fixture,
    teams: Vec<Team>,
    words: Vec<Vec<String>>,
    end: i64,
}
fn planned(plan: Vec<Fixture>) -> Vec<Planned> {
    plan.into_iter()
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
fn from_plan(entry: &Planned) -> Event {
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
fn akin(a: &[Team], b: &Planned) -> bool {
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
fn named_in(text: &str, entry: &Planned) -> bool {
    entry.words.len() == 2
        && entry
            .words
            .iter()
            .all(|words| words.iter().any(|w| text.contains(&format!(" {w} "))))
}
/// Channels named after a match, without a time of their own: the plan knows when it starts.
fn plan_entries(channels: &[Station], plan: &Plan, now: i64) -> Vec<(Station, EpgEntry)> {
    let entries = &plan.entries;
    let near: Vec<&Planned> = entries
        .iter()
        .filter(|e| !e.fixture.day && e.end > now && e.fixture.start < now + 36 * 3600)
        .collect();
    let mut by_word: HashMap<&str, Vec<&Planned>> = HashMap::new();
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
/// Built once per season-plan download, independently of the active profile.
#[derive(Default)]
struct Plan {
    revision: Arc<()>,
    entries: Vec<Planned>,
    by_word: HashMap<String, Vec<usize>>,
    calendar: HashMap<String, Vec<i64>>,
    timed: Vec<usize>,
}
impl Plan {
    fn new(fixtures: Vec<Fixture>) -> Self {
        let mut plan = Self {
            entries: planned(fixtures),
            ..Default::default()
        };
        for (i, entry) in plan.entries.iter().enumerate() {
            if let Some(league) = &entry.fixture.competition {
                plan.calendar
                    .entry(league.clone())
                    .or_default()
                    .push(entry.fixture.start);
            }
            if let Some(home) = entry.teams.first() {
                for word in corners(home)
                    .into_iter()
                    .chain(entry.words[0].iter().map(String::as_str))
                {
                    let ids = plan.by_word.entry(word.to_owned()).or_default();
                    if ids.last() != Some(&i) {
                        ids.push(i);
                    }
                }
                if !entry.fixture.day {
                    plan.timed.push(i);
                }
            }
        }
        plan.timed.sort_by_key(|&i| plan.entries[i].fixture.start);
        plan
    }
    fn fixtures_of(&self, teams: &[Team], cup: bool) -> Vec<&Fixture> {
        let home = &teams[0];
        let mut seen = HashSet::new();
        corners(home)
            .into_iter()
            .map(str::to_owned)
            .chain(spoken(home))
            .flat_map(|w| self.by_word.get(&w).into_iter().flatten())
            .filter(|&&i| seen.insert(i))
            .map(|&i| &self.entries[i])
            .filter(|e| {
                (!cup || knockout(&plain(e.fixture.competition.as_deref().unwrap_or_default())))
                    && (same_teams(teams, &e.teams, i64::MAX) || akin(teams, e))
            })
            .map(|e| &e.fixture)
            .collect()
    }
    fn idle(&self, start: i64, cup: &str) -> bool {
        let Some(days) = self.calendar.get(cup) else {
            return false;
        };
        let winter = Local.timestamp_opt(start, 0).single().is_some_and(|day| {
            (day.month() == 12 && day.day() > 20) || (day.month() == 1 && day.day() < 15)
        });
        days.iter().any(|&d| d < start)
            && (winter || days.iter().any(|&d| d > start))
            && !days.iter().any(|&d| d.abs_diff(start) < 12 * 3600)
    }
    // Only inspect kick-offs inside the programme window, even for a whole season.
    fn hit(&self, row: &EpgEntry, now: i64) -> Option<usize> {
        if row.end <= now || !(80 * 60..=6 * 3600).contains(&(row.end.saturating_sub(row.start))) {
            return None;
        }
        let start = |i: &usize| self.entries[*i].fixture.start;
        let lo = self
            .timed
            .partition_point(|i| start(i) <= row.start - 30 * 60);
        let hi = self
            .timed
            .partition_point(|i| start(i) < row.start + 100 * 60);
        if lo == hi {
            return None;
        }
        let title = plain(&row.title);
        if shows(&title) || repeat(&title) {
            return None;
        }
        let desc: String = row.description.chars().take(300).collect();
        let text = spaced(&format!("{} {desc}", row.title));
        self.timed[lo..hi]
            .iter()
            .copied()
            .filter(|&i| {
                let e = &self.entries[i];
                e.end > now - 86400 && e.fixture.start < now + 7 * 86400 && named_in(&text, e)
            })
            .min()
    }
}
// Keep the provider's order. Sorting JSON object keys would change the
// first suggestion among countries of equal priority and break plan ties.
struct Ordered<T>(Vec<(String, T)>);
impl<T> Default for Ordered<T> {
    fn default() -> Self {
        Self(Vec::new())
    }
}
impl<'de, T: serde::Deserialize<'de>> serde::Deserialize<'de> for Ordered<T> {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Object<T>(std::marker::PhantomData<T>);
        impl<'de, T: serde::Deserialize<'de>> serde::de::Visitor<'de> for Object<T> {
            type Value = Ordered<T>;
            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("object")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut map: A,
            ) -> Result<Self::Value, A::Error> {
                let mut entries = Vec::new();
                while let Some(entry) = map.next_entry()? {
                    entries.push(entry);
                }
                Ok(Ordered(entries))
            }
        }
        d.deserialize_map(Object(std::marker::PhantomData))
    }
}
#[derive(Default, serde::Deserialize)]
struct PlanFile {
    #[serde(default)]
    parts: Ordered<serde_json::Value>,
    #[serde(default)]
    rights: Ordered<Ordered<serde_json::Value>>,
}
#[cfg(test)]
fn read_plan(data: &serde_json::Value) -> Vec<Fixture> {
    let file: PlanFile = serde_json::from_value(data.clone()).unwrap_or_default();
    file.fixtures()
}
impl PlanFile {
    fn fixtures(&self) -> Vec<Fixture> {
        let text =
            |v: &serde_json::Value| v.as_str().map(|s| s.chars().take(80).collect::<String>());
        let mut list = Vec::new();
        for (_, rows) in &self.parts.0 {
            let Some(items) = rows.as_array() else {
                continue;
            };
            for row in items.iter().take(700) {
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
                    .filter(|n| n.is_finite() && n.abs() < 10_000_000_000.0)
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

    fn rights(&self) -> Rights {
        let mut rights = Rights::new();
        for (league, countries) in self.rights.0.iter().take(60) {
            let mut out_countries = Vec::new();
            for (country, names_val) in countries.0.iter().take(20) {
                let Some(names) = names_val.as_array() else {
                    continue;
                };
                let list: Vec<String> = names
                    .iter()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .take(12)
                    .collect();
                if !list.is_empty() {
                    out_countries.push((country.clone(), list));
                }
            }
            if !out_countries.is_empty() {
                rights.insert(league.clone(), out_countries);
            }
        }
        rights
    }
}

/// "UK: SKY SPORTS PREMIER LEAGUE FHD" -> (country, bare name).
fn channel_name(name: &str) -> (String, String) {
    let trimmed = name.trim_start_matches(|c: char| !word(c));
    let country = trimmed
        .find([':', '|'])
        .filter(|&i| {
            let code = trimmed[..i].trim_end();
            (2..=4).contains(&code.len()) && code.chars().all(|c| c.is_ascii_uppercase())
        })
        .map(|i| {
            let code = trimmed[..i].trim_end();
            let mapped = match code {
                "GB" | "EN" | "ENG" => "UK",
                "GER" => "DE",
                "TUR" => "TR",
                "ARA" | "BEIN" => "AR",
                other => other,
            };
            (mapped.to_owned(), trimmed[i + 1..].to_owned())
        });
    let (code, rest) = country.unwrap_or_else(|| (String::new(), name.to_owned()));
    // Strip |...| and (...) and [...].
    let mut clean = String::with_capacity(rest.len());
    let mut chars = rest.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '|' => {
                for next in chars.by_ref() {
                    if next == '|' {
                        break;
                    }
                }
                clean.push(' ');
            }
            '(' => {
                for next in chars.by_ref() {
                    if next == ')' {
                        break;
                    }
                }
                clean.push(' ');
            }
            '[' => {
                for next in chars.by_ref() {
                    if next == ']' {
                        break;
                    }
                }
                clean.push(' ');
            }
            other => clean.push(other),
        }
    }
    let normalized = plain(&clean);
    let kept: String = normalized
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '+' || c == '.' || c == ' ' {
                c
            } else {
                ' '
            }
        })
        .collect();
    let mut out = Vec::new();
    let parts: Vec<&str> = kept.split_whitespace().collect();
    let mut idx = 0;
    while idx < parts.len() {
        let token = parts[idx];
        if matches!(
            token,
            "fhd"
                | "uhd"
                | "qhd"
                | "hd"
                | "sd"
                | "4k"
                | "hevc"
                | "h264"
                | "h265"
                | "raw"
                | "50fps"
                | "60fps"
                | "1080p"
                | "1080"
        ) {
            idx += 1;
            continue;
        }
        if matches!(token, "50" | "60") && parts.get(idx + 1).is_some_and(|&next| next == "fps") {
            idx += 2;
            continue;
        }
        out.push(token);
        idx += 1;
    }
    (code, out.join(" "))
}

pub(crate) fn channel_index(channels: &[Station]) -> HashMap<String, Vec<u32>> {
    let mut index: HashMap<String, Vec<u32>> = HashMap::new();
    for ch in channels {
        let (country, bare_name) = channel_name(&ch.name);
        let key = format!("{country}:{bare_name}");
        index.entry(key).or_default().push(ch.id);
    }
    index
}

fn empty_programme(title: &str) -> bool {
    let p = plain(title);
    has(
        &p,
        "sendepause|coming soon|no event|kein programm|kein event|to be announced|tba|off air",
    )
}

/// Channels that usually carry the competition. Excludes channels whose guide shows another programme.
pub(crate) fn likely_channels(
    event: &Event,
    rights: &Rights,
    index: &HashMap<String, Vec<u32>>,
    rows: &HashMap<u32, impl AsRef<[EpgEntry]>>,
) -> Vec<u32> {
    if event.repeat {
        return Vec::new();
    }
    let Some(league) = event.league.as_deref() else {
        return Vec::new();
    };
    let Some(countries) = rights.get(league) else {
        return Vec::new();
    };
    let busy = |ch_id: u32| {
        event.planned != Some(PlannedKind::Day)
            && rows.get(&ch_id).is_some_and(|list| {
                list.as_ref().iter().any(|row| {
                    row.start <= event.start + 1800
                        && row.end > event.start + 1800
                        && !empty_programme(&row.title)
                })
            })
    };
    let mut list = Vec::new();
    for (country, names) in countries {
        for name in names {
            for key in [format!("{country}:{name}"), format!(":{name}")] {
                if let Some(matches) = index.get(&key) {
                    for &ch_id in matches.iter().take(3) {
                        if !list.contains(&ch_id)
                            && !busy(ch_id)
                            && !event.broadcasts.iter().any(|b| b.channel == ch_id)
                        {
                            list.push(ch_id);
                        }
                    }
                }
            }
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
const SUMMARY_SECONDS: i64 = 50 * 60;
const LOOP_MATCHES: usize = 8;
const ROUND_SECONDS: i64 = 5 * 86400;
const REPLAY: i64 = 72 * 3600;
const AHEAD_SECONDS: i64 = 45 * 86400;
fn knockout(s: &str) -> bool {
    has(s,"cup|pokal|copa|coppa|coupe|beker|taca|champions league|europa league|conference league|supercup|super cup|supercopa|supercoppa|trophee|friendly|testspiel|freundschaftsspiel|viertelfinale|halbfinale|achtelfinale|quarter-finals|quarter-final|quarterfinals|quarterfinal|semi-finals|semi-final|semifinals|semifinal|final|finale")
        || words(s).any(|w|w.starts_with("kupa")||w.starts_with("klubfreundschaft"))
}
#[derive(Default)]
struct Reading {
    result: Option<Box<Read>>,
    europe: &'static str,
    cup: bool,
    far: bool,
    looping: bool,
}
impl Reading {
    fn pairing(&self) -> bool {
        match self.result.as_deref() {
            Some(Read::Open(_)) => true,
            Some(Read::Match(e)) => !e.teams.is_empty(),
            None => false,
        }
    }
    fn new(row: &EpgEntry, name: &str, usual: Option<Sport>) -> Self {
        let mut r = Self {
            result: read(row, name, usual).map(Box::new),
            ..Default::default()
        };
        if !r.pairing() {
            return r;
        }
        let text = plain(&format!(
            "{} {}",
            row.title,
            row.description.chars().take(200).collect::<String>()
        ));
        r.cup = knockout(&text);
        r.far=has(&text,"mls|nwsl|usl|liga mx|brazil|libertadores|sudamericana|america|concacaf|gold cup|a-league|aleague|j-league|jleague|j1|k-league|kleague|afc|world cup|weltmeisterschaft|wm|friendly|testspiel")
            || words(&text).any(|w|w.starts_with("brasil")||w.starts_with("argentin")||w.starts_with("asia"));
        if !has(&text, "afc|caf|concacaf|ofc|women|frauen")
            && !words(&text).any(|w| w.starts_with("quali"))
        {
            for (league, names) in [
                (
                    "Conference League",
                    "conference league|liga konferencji|konferans ligi|ligue conference",
                ),
                (
                    "Europa League",
                    "europa league|liga europy|uefa avrupa ligi|ligue europa",
                ),
                (
                    "Champions League",
                    "champions league|liga mistrzow|sampiyonlar ligi|ligue des champions",
                ),
            ] {
                if names.split('|').any(|name| text.contains(name)) {
                    r.europe = league;
                    break;
                }
            }
        }
        r
    }
}
// The EPG cache owns the interpretation as well as the raw rows. Different
// qualities of one channel normally share both, across all partial updates.
type ChannelKind = (Option<Sport>, bool);
#[derive(Default)]
struct PlanHits {
    revision: Option<Arc<()>>,
    matches: Arc<Vec<Option<usize>>>,
}

#[derive(Default)]
struct Programme {
    rows: Vec<EpgEntry>,
    hits: Mutex<PlanHits>,
    readings: Mutex<HashMap<ChannelKind, Arc<Vec<Reading>>>>,
}
impl Programme {
    fn new(rows: Vec<EpgEntry>) -> Self {
        Self {
            rows,
            ..Default::default()
        }
    }
    // Provider replies arrive in batches. The same description must not
    // be parsed again just because another channel finished loading.
    fn plan_hits(&self, plan: &Plan, now: i64) -> Arc<Vec<Option<usize>>> {
        let mut hits = self.hits.lock().unwrap_or_else(|e| e.into_inner());
        if !hits
            .revision
            .as_ref()
            .is_some_and(|r| Arc::ptr_eq(r, &plan.revision))
        {
            hits.matches = Arc::new(self.rows.iter().map(|row| plan.hit(row, now)).collect());
            hits.revision = Some(plan.revision.clone());
        }
        hits.matches.clone()
    }
    fn readings(&self, channel: &Station) -> Arc<Vec<Reading>> {
        let usual = sport_of(&plain(&channel.name));
        let kind = (usual, sport_channel(&channel.name, ""));
        let mut cache = self.readings.lock().unwrap_or_else(|e| e.into_inner());
        cache
            .entry(kind)
            .or_insert_with(|| {
                let mut readings: Vec<_> = self
                    .rows
                    .iter()
                    .map(|r| Reading::new(r, &channel.name, usual))
                    .collect();
                let mut order: Vec<_> = (0..readings.len())
                    .filter(|&i| {
                        readings[i].pairing()
                            && self.rows[i].end - self.rows[i].start >= SUMMARY_SECONDS
                    })
                    .collect();
                order.sort_by_key(|&i| self.rows[i].start);
                let mut previous = None;
                for &i in &order {
                    let row = &self.rows[i];
                    let lo =
                        order.partition_point(|&j| self.rows[j].start <= row.start - 12 * 3600);
                    let hi = order.partition_point(|&j| self.rows[j].start < row.start + 12 * 3600);
                    readings[i].looping = hi - lo >= LOOP_MATCHES
                        || previous.is_some_and(|end: i64| row.start - end < 1800);
                    previous = readings[i].looping.then_some(row.end);
                }
                Arc::new(readings)
            })
            .clone()
    }
}
#[derive(Debug, Clone, Copy, Default)]
struct Signal {
    sure: bool,
    looping: bool,
    idle: bool,
    cup: bool,
    said: bool,
}
struct Group {
    event: Event,
    last: i64,
    all: Vec<Broadcast>,
    plan: Option<usize>,
    aired: i64,
    moved: Option<i64>,
    cup: bool,
    gone: bool,
}
fn overlaps(a: &Broadcast, b: &Broadcast) -> bool {
    a.start.abs_diff(b.start) <= 3600 && a.end > b.start
}
fn round_up(at: i64) -> i64 {
    (at + 299).div_euclid(300) * 300
}
fn moved(group: &Group, channels: &HashMap<u32, &Station>, now: i64) -> Option<i64> {
    let live: Vec<_> = group
        .all
        .iter()
        .filter(|b| {
            let s = b.signal;
            b.start < group.aired
                && !s.said
                && !s.looping
                && !s.idle
                && b.end > now
                && b.end - b.start >= 80 * 60
        })
        .collect();
    if live.len() < 3 {
        return None;
    }
    for first in &live {
        let mut guides = HashSet::new();
        let mut countries = HashSet::new();
        let mut last = first.start;
        for b in live
            .iter()
            .filter(|b| b.start.abs_diff(first.start) <= 45 * 60)
        {
            let ch = channels[&b.channel];
            guides.insert((ch.epg.as_str(), ch.epg.is_empty().then_some(ch.id)));
            countries.insert(channel_name(&ch.name).0);
            last = last.max(b.start);
        }
        if guides.len() >= 3 && countries.len() >= 2 {
            return Some(round_up(last));
        }
    }
    None
}

#[cfg(test)]
fn events<'a>(
    guide: impl IntoIterator<Item = (&'a Station, &'a [EpgEntry])>,
    now: i64,
) -> Vec<Event> {
    events_with_plan(guide, now, &[])
}
#[cfg(test)]
fn events_with_plan<'a>(
    guide: impl IntoIterator<Item = (&'a Station, &'a [EpgEntry])>,
    now: i64,
    plan: &[Fixture],
) -> Vec<Event> {
    let entries: Vec<_> = guide
        .into_iter()
        .map(|(ch, rows)| (ch, Programme::new(rows.to_vec())))
        .collect();
    build_events(
        entries.iter().map(|(ch, p)| (*ch, p, false)),
        now,
        &Plan::new(plan.to_vec()),
    )
}
fn build_events<'a>(
    guide: impl IntoIterator<Item = (&'a Station, &'a Programme, bool)>,
    now: i64,
    plan: &Plan,
) -> Vec<Event> {
    let planned_list = &plan.entries;
    let mut channels = HashMap::new();
    let mut rows = Vec::new();
    let mut open = Vec::new();
    let mut learned = HashMap::new();
    for (channel, programme, dated) in guide {
        channels.insert(channel.id, channel);
        let readings = programme.readings(channel);
        let hits = (!plan.timed.is_empty()).then(|| programme.plan_hits(plan, now));
        for (index, (row, r)) in programme.rows.iter().zip(readings.iter()).enumerate() {
            if row.end <= row.start || (row.end - row.start < SUMMARY_SECONDS && r.pairing()) {
                continue;
            }
            let mut signal = Signal {
                sure: dated,
                cup: r.cup,
                looping: r.looping,
                idle: !dated && !r.europe.is_empty() && plan.idle(row.start, r.europe),
                ..Default::default()
            };
            let event = match r.result.as_deref() {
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
                    event.clone()
                }
                other => {
                    if let Some(i) = hits
                        .as_ref()
                        .and_then(|list| list[index])
                        .filter(|_| row.end > now)
                    {
                        signal.looping = false;
                        from_plan(&planned_list[i])
                    } else {
                        if let Some(Read::Open(p)) = other {
                            open.push((channel.id, row, p.clone(), signal, r.far));
                        }
                        continue;
                    }
                }
            };
            rows.push((channel.id, row, event, signal, r.far));
        }
    }
    for (id, row, p, signal, far) in open {
        let lookup = |s| {
            learned
                .get(bare(&team(s, Football, "").id))
                .copied()
                .flatten()
        };
        if let Some(kind) = lookup(&p.home).filter(|s| Some(*s) == lookup(&p.away)) {
            if let Some(event) = paired(p, kind, &row.title, "", false) {
                rows.push((id, row, event, signal, far));
            }
        }
    }
    rows.sort_by_key(|(_, r, ..)| r.start);
    let mut groups: Vec<Group> = Vec::new();
    let mut by_key: HashMap<String, Vec<usize>> = HashMap::new();
    let mut by_word: HashMap<String, Vec<usize>> = HashMap::new();
    for (id, r, mut found, mut signal, far) in rows {
        signal.said = found.repeat;
        signal.looping |= !signal.sure
            && !far
            && found.sport == Some(Football)
            && r.start.rem_euclid(86400) < 7 * 3600;
        signal.idle &= found.sport == Some(Football)
            && found.teams.len() == 2
            && found.teams[0].variant.is_empty();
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
                aired: i64::MAX,
                moved: None,
                cup: false,
                gone: false,
            });
            i
        };
        let group = &mut groups[i];
        group.last = r.start;
        if !group.event.teams.is_empty() && r.end - r.start < 4 * 3600 {
            group.aired = group.aired.min(r.end);
        }
        if r.end <= now {
            continue;
        }
        if !group
            .all
            .iter()
            .rev()
            .take_while(|b| b.start == r.start)
            .any(|b| b.channel == id)
        {
            group.cup |= signal.cup;
            group.all.push(Broadcast {
                signal,
                channel: id,
                start: r.start,
                end: r.end,
                title: r.title.clone(),
                repeat: found.repeat,
            });
        }
    }
    // Finished broadcasts contributed to 'aired' but never get a card.
    for group in &mut groups {
        group.gone = group.all.is_empty();
    }
    let live = |start: i64, kickoff: i64| start > kickoff - 3 * 3600 && start < kickoff + 3600;
    for (pidx, entry) in planned_list
        .iter()
        .enumerate()
        .filter(|(_, e)| e.end > now && e.fixture.start < now + AHEAD_SECONDS)
    {
        let fixture = &entry.fixture;
        let mut candidates = Vec::new();
        if let Some(home) = entry.teams.first() {
            let mut seen = HashSet::new();
            for w in corners(home)
                .into_iter()
                .chain(entry.words[0].iter().map(String::as_str))
            {
                if let Some(ids) = by_word.get(w) {
                    candidates.extend(ids.iter().copied().filter(|i| seen.insert(*i)));
                }
            }
        } else if let Some(ids) = by_key.get(&card_key(
            fixture.title.as_deref().unwrap_or_default(),
            fixture.sport,
        )) {
            candidates.extend_from_slice(ids);
        }
        let window = if fixture.day { ROUND_SECONDS } else { REPLAY };
        let mut fits: Vec<_> = candidates
            .into_iter()
            .filter_map(|idx| {
                let g = &groups[idx];
                if g.gone || g.plan.is_some() {
                    return None;
                }
                let away = g
                    .all
                    .iter()
                    .map(|b| (b.start - fixture.start).abs())
                    .min()?;
                if away >= window {
                    return None;
                }
                let exact =
                    entry.teams.is_empty() || same_teams(&g.event.teams, &entry.teams, away);
                (exact || akin(&g.event.teams, entry)).then_some((!exact, away, idx))
            })
            .collect();
        fits.sort_by_key(|&(other, away, _)| (other, away));
        let Some(&(_, _, idx)) = fits.first() else {
            let mut event = from_plan(entry);
            event.id = format!(
                "plan:{}:{}:{}",
                fixture.sport.key(),
                fixture.start,
                fixture
                    .home
                    .as_deref()
                    .or(fixture.title.as_deref())
                    .unwrap_or_default()
            );
            groups.push(Group {
                event,
                last: fixture.start,
                all: Vec::new(),
                plan: Some(pidx),
                aired: i64::MAX,
                moved: None,
                cup: false,
                gone: false,
            });
            continue;
        };
        for &(_, _, j) in &fits[1..] {
            if groups[j]
                .all
                .iter()
                .any(|a| groups[idx].all.iter().any(|b| overlaps(a, b)))
            {
                groups[j].gone = true;
                groups[idx].aired = groups[idx].aired.min(groups[j].aired);
                let mut extra = std::mem::take(&mut groups[j].all);
                extra.retain(|a| {
                    !groups[idx]
                        .all
                        .iter()
                        .any(|b| a.channel == b.channel && a.start == b.start)
                });
                groups[idx].all.extend(extra);
                groups[idx].all.sort_by_key(|b| b.start);
            }
        }
        let group = &mut groups[idx];
        group.plan = Some(pidx);
        if !fixture.day {
            if !entry.teams.is_empty() {
                if !group.all.iter().any(|b| live(b.start, fixture.start)) {
                    group.moved = moved(group, &channels, now);
                }
                for b in &mut group.all {
                    b.repeat =
                        b.signal.said || !live(b.start, group.moved.unwrap_or(fixture.start));
                }
            } else {
                for b in &mut group.all {
                    b.repeat |= b.start > entry.end;
                }
            }
        }
        if let Some(comp) = fixture.competition.as_ref().filter(|s| !s.is_empty()) {
            group.event.competition = comp.clone();
        }
        if !entry.teams.is_empty() {
            group.event.title = format!("{} – {}", entry.teams[0].name, entry.teams[1].name);
            group.event.teams = entry.teams.clone();
        }
    }
    groups.retain(|g| !g.gone);
    for group in &mut groups {
        if group.event.teams.len() != 2 || group.plan.is_some_and(|i| !planned_list[i].fixture.day)
        {
            continue;
        }
        let fixtures = if group.plan.is_none() {
            plan.fixtures_of(&group.event.teams, group.cup)
        } else {
            Vec::new()
        };
        let elsewhere = |start: i64| {
            !fixtures.is_empty()
                && !fixtures.iter().any(|f| {
                    if f.day {
                        (start - f.start).abs() < ROUND_SECONDS
                    } else {
                        live(start, f.start)
                    }
                })
        };
        let sure: Vec<_> = group
            .all
            .iter()
            .filter(|b| b.signal.sure)
            .cloned()
            .collect();
        if !fixtures.is_empty() && sure.is_empty() && group.all.iter().all(|b| elsewhere(b.start)) {
            if let Some(at) = moved(group, &channels, now) {
                group.moved = Some(at);
                for b in &mut group.all {
                    b.repeat = b.signal.said || (b.start - at).abs() > 3 * 3600;
                }
                continue;
            }
        }
        for b in &mut group.all {
            if !sure.iter().any(|s| overlaps(s, b)) {
                b.repeat = b.signal.said
                    || !sure.is_empty()
                    || b.signal.idle
                    || b.start >= group.aired
                    || (b.signal.looping && group.plan.is_none())
                    || elsewhere(b.start);
            }
        }
    }
    let mut result = Vec::new();
    for Group {
        mut event,
        all,
        plan: pidx,
        moved,
        ..
    } in groups
    {
        if let Some(pidx) = pidx {
            let entry = &planned_list[pidx];
            event.league = entry.fixture.competition.clone();
            if all.is_empty()
                || (!entry.fixture.day
                    && all.iter().all(|b| {
                        b.repeat
                            && !(b.signal.said
                                && b.start < entry.end
                                && b.end > entry.fixture.start)
                    }))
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
        let mut latest = first.start;
        let mut seen = HashSet::new();
        for b in all {
            if b.repeat == first.repeat
                && (b.end.min(first.end) - b.start.max(first.start)) * 2
                    >= (b.end - b.start).min(first.end - first.start)
            {
                if b.start <= first.start + 3600 {
                    latest = latest.max(b.start);
                }
                if seen.insert(b.channel) {
                    event.end = event.end.max(b.end);
                    event.broadcasts.push(b);
                }
            } else {
                event.later.push(b);
            }
        }
        event.kickoff = Some(if let Some(at) = moved.filter(|_| !first.repeat) {
            at
        } else if let Some(entry) = pidx
            .map(|i| &planned_list[i])
            .filter(|e| !e.teams.is_empty() && !e.fixture.day)
        {
            entry.fixture.start
        } else if event.sport == Some(Football) && !event.teams.is_empty() {
            round_up(latest)
        } else {
            first.start
        });
        // Some guides let a broadcast run until the morning. The match is over long before.
        if let Some(sport) = event
            .sport
            .filter(|_| !event.teams.is_empty() && !event.repeat)
        {
            event.end = event.end.min(event.time() + sport_length(sport));
        }
        result.push(event);
    }
    result.sort_by(|a, b| a.time().cmp(&b.time()).then_with(|| a.title.cmp(&b.title)));
    result
}
/// The entries of the league filter, most watched first: ID, name, country.
pub(crate) const LEAGUE_LIST: &[(&str, &str, &str)] = &[
    ("pl", "Premier League", "england"),
    ("laliga", "La Liga", "spain"),
    ("bundesliga", "Bundesliga", "germany"),
    ("superlig", "Süper Lig", "turkiye"),
    ("seriea", "Serie A", "italy"),
    ("ligue1", "Ligue 1", "france"),
    ("ucl", "Champions League", ""),
    ("uel", "Europa League", ""),
    ("uecl", "Conference League", ""),
    ("national", "", ""),
    ("dfb", "DFB-Pokal", "germany"),
    ("kupa", "Türkiye Kupası · Süper Kupa", "turkiye"),
    ("englandcups", "FA Cup · EFL Cup", "england"),
    ("copa", "Copa del Rey · Supercopa", "spain"),
    ("coppa", "Coppa Italia · Supercoppa", "italy"),
    ("coupe", "Coupe de France", "france"),
    ("bl2", "2. Bundesliga", "germany"),
    ("bl3", "3. Liga", "germany"),
    ("championship", "Championship", "england"),
    ("laliga2", "La Liga 2", "spain"),
    ("serieb", "Serie B", "italy"),
    ("primeira", "Primeira Liga", "portugal"),
    ("eredivisie", "Eredivisie", "netherlands"),
    ("saudi", "Saudi Pro League", "saudi arabia"),
    ("mls", "MLS", "usa"),
    ("scotland", "Premiership", "scotland"),
    ("belgium", "Pro League", "belgium"),
    ("austria", "Bundesliga", "austria"),
    ("switzerland", "Super League", "switzerland"),
    ("greece", "Super League", "greece"),
    ("other", "", ""),
];
// More specific competition names take precedence over names contained in
// them (2. Bundesliga, Austrian Bundesliga, La Liga 2). See sport-leagues.ts.
const LEAGUES:&[(&str,&str)]=&[
    ("uel","europa league|avrupa ligi|liga europy"),
    ("uecl","conference league|konferans ligi|liga konferencji"),
    ("national","nations league|euro qualifiers|world cup|copa america|africa cup|asian cup|weltmeisterschaft|europameisterschaft|em-qualifikation|wm-qualifikation"),
    ("bl2","2 bundesliga|2. bundesliga|2.bundesliga|2bundesliga|bundesliga 2"),
    ("bl3","3 liga|3. liga|3.liga|3liga"),
    ("laliga2","la liga 2|laliga 2|la liga hypermotion|laliga hypermotion|la liga smartbank|laliga smartbank|segunda division"),
    ("saudi","saudi|king's cup|kings cup"),
    ("scotland","scottish"),
    ("belgium","belgian|jupiler"),
    ("austria","bundesliga osterreich|osterreichische bundesliga|austrian bundesliga|admiral bundesliga"),
    ("switzerland","swiss super league|brack super league"),
    ("greece","super league greece|greek super league"),
    ("pl","premier league|liga angielska"),
    ("laliga","laliga|la liga|primera division|liga hiszpanska"),
    ("bundesliga","bundesliga|liga niemiecka"),
    ("superlig","superlig|super lig|liga turecka"),
    ("seriea","serie a|liga wloska"),
    ("ligue1","ligue 1|liga francuska"),
    ("ucl","champions league|ligue des champions|sampiyonlar ligi|liga mistrzow|uefa super cup|uefa supercup"),
    ("dfb","dfb pokal|dfb-pokal|dfbpokal"),
    ("kupa","turkiye kupasi|super kupa"),
    ("englandcups","fa cup|efl cup|carabao cup|community shield"),
    ("copa","copa del rey|supercopa"),
    ("coppa","coppa italia|supercoppa"),
    ("coupe","coupe de france|trophee des champions"),
    ("championship","championship"),
    ("serieb","serie b|serie bkt"),
    ("primeira","primeira liga|liga portugal|taca de portugal|taca da liga|taca da portugal|taca de liga|liga portugalska"),
    ("eredivisie","eredivisie"),
    ("mls","mls|major league soccer"),
];
fn named_league(competition: &str) -> Option<&'static str> {
    let s = plain(competition);
    if s.is_empty() {
        return None;
    }
    if s == "pl" {
        return Some("pl");
    }
    let foreign = has(
        &s,
        "afc|caf|ofc|concacaf|women|womens|frauen|youth|india|indian",
    ) || s.contains("south africa")
        || words(&s).any(|w| {
            (w.len() == 3 && w.starts_with('u') && number(&w[1..]))
                || [
                    "feminin", "femenin", "egypt", "russia", "ukrain", "israel", "kazakh",
                    "brasil", "brazil", "ecuador", "basket",
                ]
                .iter()
                .any(|prefix| w.starts_with(prefix))
        });
    if foreign
        && !has(&s, "asian cup")
        && !s
            .split_once("cup")
            .is_some_and(|(_, tail)| tail.contains("of nations"))
    {
        return Some("other");
    }
    if words(&s).next() == Some("euro") {
        return Some("national");
    }
    LEAGUES
        .iter()
        .find(|(_, terms)| has(&s, terms))
        .map(|&(id, _)| id)
}
fn league_of(event: &Event, plan: &Plan) -> &'static str {
    if event.sport != Some(Football) || event.teams.iter().any(|side| !side.variant.is_empty()) {
        return "other";
    }
    if event.teams.len() == 2
        && event
            .teams
            .iter()
            .all(|side| nations().names.contains_key(bare(&side.id)))
    {
        return "national";
    }
    if let Some(id) = event
        .league
        .as_deref()
        .and_then(named_league)
        .or_else(|| named_league(&event.competition))
    {
        return id;
    }
    if let [a, b] = event.teams.as_slice() {
        if !plan.entries.is_empty() {
            let find = |sides: &[Team]| {
                plan.fixtures_of(sides, false)
                    .into_iter()
                    .find_map(|f| f.competition.as_deref().filter(|s| !s.is_empty()))
            };
            if let Some(name) = find(&event.teams).or_else(|| find(&[b.clone(), a.clone()])) {
                return named_league(name).unwrap_or("other");
            }
        }
    }
    "other"
}
const PLAN_ONLY: i64 = 3 * 86400;
const PLAN_TOP: i64 = 21 * 86400;
const TOP: i32 = 40;
const LATER_DAYS: i64 = 22;
const SOON: i64 = 3 * 3600;
impl Event {
    pub fn time(&self) -> i64 {
        self.kickoff.unwrap_or(self.start)
    }
    pub fn in_tab(&self, now: i64) -> bool {
        match self.planned {
            None => true,
            Some(PlannedKind::Day) => false,
            Some(PlannedKind::Time) if importance(self) >= TOP => self.start < now + PLAN_TOP,
            Some(PlannedKind::Time) => self.start < now + PLAN_ONLY,
        }
    }
    /// Whoever picks leagues sees their planned matches as early as the big ones.
    pub fn in_chosen(&self, now: i64) -> bool {
        match self.planned {
            None => true,
            Some(PlannedKind::Day) => false,
            Some(PlannedKind::Time) => self.start < now + PLAN_TOP,
        }
    }
}
fn importance(event: &Event) -> i32 {
    let league = plain(event.league.as_deref().unwrap_or(&event.competition));
    let points = match league.as_str() {
        "champions league" | "world cup" | "weltmeisterschaft" | "euro" | "nations league"
        | "club world cup" => 60,
        "bundesliga" | "premier league" | "la liga" | "serie a" | "ligue 1" | "super lig"
        | "dfb-pokal" => 50,
        "europa league"
        | "euro qualifiers"
        | "world cup qualifiers"
        | "fa cup"
        | "copa del rey"
        | "coppa italia"
        | "turkiye kupasi"
        | "super kupa"
        | "supercopa de espana"
        | "supercoppa italiana"
        | "copa america"
        | "africa cup of nations"
        | "nba"
        | "uefa super cup" => 40,
        "conference league" | "2. bundesliga" | "efl cup" | "saudi pro league"
        | "primeira liga" | "eredivisie" | "championship" | "coupe de france" => 25,
        _ => 0,
    };
    let big = event
        .teams
        .iter()
        .filter(|t| {
            matches!(
                bare(&t.id),
                "bayern munchen"
                    | "borussia dortmund"
                    | "real madrid"
                    | "barcelona"
                    | "atletico madrid"
                    | "manchester city"
                    | "manchester united"
                    | "liverpool"
                    | "arsenal"
                    | "chelsea"
                    | "tottenham hotspur"
                    | "juventus"
                    | "inter"
                    | "milan"
                    | "napoli"
                    | "roma"
                    | "paris saint germain"
                    | "marseille"
                    | "galatasaray"
                    | "fenerbahce"
                    | "besiktas"
                    | "trabzonspor"
                    | "al nassr"
                    | "al hilal"
                    | "benfica"
                    | "porto"
                    | "sporting"
                    | "ajax"
                    | "celtic"
                    | "germany"
                    | "turkiye"
                    | "spain"
                    | "england"
                    | "france"
                    | "italy"
                    | "portugal"
                    | "netherlands"
                    | "brazil"
                    | "argentina"
            )
        })
        .count();
    points + big as i32 * 20 + event.broadcasts.len().min(20) as i32
        - if event.teams.iter().any(|t| !t.variant.is_empty()) {
            40
        } else {
            0
        }
}
#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub(crate) enum Section {
    Now,
    Soon,
    Day(chrono::NaiveDate),
    Later,
    Open,
    Repeats,
}
impl Section {
    pub fn limit(self, today: chrono::NaiveDate) -> usize {
        match self {
            Section::Later | Section::Repeats => 12,
            Section::Day(date) if (date - today).num_days() >= 2 => 12,
            _ => 30,
        }
    }
}
pub(crate) fn sections(
    games: &[Event],
    now: i64,
    visible: impl Fn(&Event) -> bool,
) -> std::collections::BTreeMap<Section, Vec<usize>> {
    use std::cmp::Reverse;
    let today = Local
        .timestamp_opt(now, 0)
        .single()
        .unwrap_or_default()
        .date_naive();
    let mut groups = std::collections::BTreeMap::<_, Vec<_>>::new();
    for (i, e) in games
        .iter()
        .enumerate()
        .filter(|(_, e)| e.end > now && visible(e))
    {
        let mut add = |section| groups.entry(section).or_default().push(i);
        if e.planned == Some(PlannedKind::Day) {
            add(Section::Open);
        } else if e.repeat {
            if !e.broadcasts.is_empty() {
                add(Section::Repeats);
            }
        } else {
            let soon = e.time() <= now + SOON;
            if soon {
                add(if e.time() <= now {
                    Section::Now
                } else {
                    Section::Soon
                });
            }
            let Some(date) = Local.timestamp_opt(e.time().max(now), 0).single() else {
                continue;
            };
            let day = date.date_naive();
            // Today holds all of its matches. What starts soon after midnight is
            // not repeated under tomorrow.
            if day == today || !soon {
                add(if (day - today).num_days() >= LATER_DAYS {
                    Section::Later
                } else {
                    Section::Day(day)
                });
            }
        }
    }
    for (section, ids) in &mut groups {
        match section {
            Section::Now => ids.sort_by_cached_key(|&i| {
                (
                    games[i].broadcasts.is_empty(),
                    Reverse(importance(&games[i])),
                )
            }),
            Section::Soon | Section::Day(_) | Section::Later => {
                ids.sort_by_cached_key(|&i| (games[i].time(), Reverse(importance(&games[i]))))
            }
            _ => {}
        }
    }
    groups
}
pub(crate) fn foremost(games: &[Event], ids: &mut Vec<usize>, limit: usize) {
    if ids.len() > limit {
        let mut order: Vec<_> = (0..ids.len()).collect();
        order.sort_by_cached_key(|&i| std::cmp::Reverse(importance(&games[ids[i]])));
        order.truncate(limit);
        order.sort_unstable();
        *ids = order.into_iter().map(|i| ids[i]).collect();
    }
}

fn home_rank(name: &str, language: AppLanguage) -> u8 {
    let (country, _) = channel_name(name);
    let local = match language {
        AppLanguage::De => matches!(country.as_str(), "DE" | "AT" | "CH"),
        AppLanguage::En => matches!(country.as_str(), "UK" | "US" | "IRL"),
        AppLanguage::Tr => country == "TR",
        AppLanguage::Fr => matches!(country.as_str(), "FR" | "BE"),
        AppLanguage::It => country == "IT",
    };
    let tail = name.trim_end_matches(|c| !word(c)).as_bytes();
    let dated = matches!(
        tail,
        [.., b'0'..=b'9', b'0'..=b'9', b':', b'0'..=b'9', b'0'..=b'9']
    );
    2 * u8::from(!local) + u8::from(dated)
}
pub(crate) fn matches(text: &str, query: &str) -> bool {
    let text = plain(text);
    plain(query).split_whitespace().all(|w| text.contains(w))
}
impl Station {
    fn cache_key(&self) -> String {
        if self.epg.is_empty() {
            format!("id:{}", self.id)
        } else {
            format!("epg:{}", self.epg)
        }
    }
}
fn guide_stations(channels: &[Station], m3u: bool) -> Vec<Station> {
    let (mut sports, rest): (Vec<_>, Vec<_>) = channels
        .iter()
        .cloned()
        .partition(|s| sport_channel(&s.name, &s.category));
    if m3u || sports.iter().any(|s| !s.epg.is_empty()) {
        sports.retain(|s| !s.epg.is_empty());
    }
    sports.extend(rest.into_iter().filter(|s| !s.epg.is_empty()));
    sports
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
        let game = e.iter().find(|e| e.teams[0].variant.is_empty()).unwrap();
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
        assert_eq!(
            e.iter()
                .find(|e| !e.teams[0].variant.is_empty())
                .unwrap()
                .teams[0]
                .variant,
            "women"
        );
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
        let groups = sections(&e, NOW, |_| true);
        assert_eq!(e.len(), 2);
        assert_eq!(groups[&Section::Repeats].len(), 1);
        assert_eq!(
            groups
                .keys()
                .filter(|s| matches!(s, Section::Day(_)))
                .count(),
            1
        );
        assert_eq!(groups.len(), 2);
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
        let groups = sections(&e, NOW, |_| true);
        assert_eq!(groups[&Section::Soon].len(), 1);
        assert_eq!(groups[&Section::Open].len(), 1);
        assert!(!groups.contains_key(&Section::Now));
    }
    #[test]
    fn now_means_kicked_off_and_today_holds_every_match_of_the_day() {
        let noon = Local
            .with_ymd_and_hms(2027, 1, 1, 12, 0, 0)
            .unwrap()
            .timestamp();
        let plan = [fixture(
            "Leeds United",
            "Everton",
            noon - NOW,
            false,
            "Premier League",
        )];
        // The guide runs from 20 minutes before the kick-off until the next morning.
        let rows = vec![row(
            "Premier League: Leeds United - Everton",
            noon - NOW - 1200,
            600,
            "",
        )];
        let channel = station(1, "Dado Sport 1", "");
        let games = events_with_plan([(&channel, rows.as_slice())], noon - 4 * 3600, &plan);
        let at = |now: i64| -> Vec<Section> {
            sections(&games, noon + now, |_| true).into_keys().collect()
        };
        let today = Section::Day(Local.timestamp_opt(noon, 0).unwrap().date_naive());
        assert_eq!(at(-4 * 3600), [today]);
        assert_eq!(at(-900), [Section::Soon, today]);
        assert_eq!(at(0), [Section::Now, today]);
        assert!(at(3 * 3600).is_empty());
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
        let plan = Plan::new(plan.into());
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
            &Plan::new(vec![fixture(
                "Leeds United",
                "Everton",
                5 * 86400,
                false,
                "Premier League"
            )]),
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

    #[test]
    fn season_plan_loops_history_and_aliases() {
        let noon = NOW - NOW % 86400 + 43200;
        let delta = noon - NOW;
        let at = |title: &str, offset: i64| row(title, delta + offset, 120, "");
        let plan = [
            fixture(
                "Leeds United",
                "Everton",
                delta + 7200,
                false,
                "Premier League",
            ),
            fixture(
                "Atlético Madrid",
                "Real Betis",
                delta - 30 * 86400,
                true,
                "La Liga",
            ),
            fixture("Fiorentina", "Lazio", delta + 7200, true, "Serie A"),
        ];
        let cycling = [
            "Alaves", "Betis", "Cadiz", "Denia", "Elche", "Ferrol", "Girona", "Huesca", "Lugo",
        ]
        .iter()
        .enumerate()
        .map(|(i, club)| {
            row(
                &format!("Football: {club} FC - Visitors {club}"),
                delta + i as i64 * 6600 - 20000,
                105,
                "",
            )
        })
        .collect();
        let data = [
            (
                "DE: Dado Sport 1",
                vec![
                    at("Fußball: Leeds United - FC Everton", 6600),
                    at("Fußball: Leeds United - FC Everton", 30000),
                ],
            ),
            (
                "TR: Dado Sport 2",
                vec![
                    at("Football: Leeds - Everton", -80000),
                    at("Football: Leeds - Everton", 7200),
                ],
            ),
            (
                "DE: Dado Sport 3",
                vec![at("LaLiga: Atlético Madrid - Real Betis Sevilla", 3600)],
            ),
            (
                "DE: Dado Sport 4",
                vec![at("Serie A: AC Florenz - Lazio Rom", 6600)],
            ),
            (
                "IT: Dado Sport 5",
                vec![at("Serie A: ACF Fiorentina - SS Lazio", 6000)],
            ),
            ("Dado Sport 6", cycling),
            (
                "Dado Sport 7",
                vec![
                    at("Fußball: Rapid Wien - Austria Wien", -50000),
                    at("Fußball: Rapid Wien - Austria Wien", 5000),
                ],
            ),
        ];
        let channels: Vec<_> = data
            .iter()
            .enumerate()
            .map(|(i, (name, _))| station(i as u32, name, ""))
            .collect();
        let games = events_with_plan(
            channels
                .iter()
                .zip(data.iter().map(|(_, rows)| rows.as_slice())),
            noon,
            &plan,
        );
        let groups = sections(&games, noon, |_| true);
        let watch: Vec<_> = groups
            .iter()
            .filter(|(s, _)| matches!(s, Section::Now | Section::Soon))
            .flat_map(|(_, ids)| ids)
            .map(|&i| {
                let e = &games[i];
                (e.title.as_str(), e.time() - noon, e.broadcasts.len())
            })
            .collect();
        assert_eq!(
            watch,
            [
                ("Fiorentina – Lazio", 6600, 2),
                ("Leeds United – Everton", 7200, 2)
            ]
        );
        let repeats: Vec<_> = groups[&Section::Repeats]
            .iter()
            .map(|&i| games[i].title.as_str())
            .collect();
        assert!(
            repeats.contains(&"Atlético Madrid – Real Betis Sevilla")
                && repeats.contains(&"Rapid Wien – Austria Wien")
                && repeats.len() >= 7,
            "{repeats:?}"
        );
    }
    #[test]
    fn full_calendar_days_favour_big_games_in_time_order() {
        let morning = Local.with_ymd_and_hms(2027, 1, 1, 10, 0, 0).unwrap();
        let today = morning.date_naive();
        let now = morning.timestamp();
        let plan: Vec<_> = [
            ("Real Madrid", "Getafe", 54, "La Liga"),
            ("Lens", "Lille", 5, "Ligue 1"),
            ("Galatasaray", "Konyaspor", 30, "Süper Lig"),
            ("Como", "Lecce", 1, "Serie A"),
            ("Trier", "Worms", 28, "Oberliga"),
            ("Parma", "Lazio", 400, "Serie A"),
            ("Bochum", "Mainz", 528, "Bundesliga"),
            ("Bochum", "Freiburg", 720, "Bundesliga"),
            ("Bonn", "Trier", 46 * 24, "Oberliga"),
        ]
        .into_iter()
        .map(|(h, a, hours, league)| fixture(h, a, now - NOW + hours * 3600, false, league))
        .collect();
        let games = events_with_plan([], now, &plan);
        let groups = sections(&games, now, |_| true);
        assert_eq!(games[groups[&Section::Soon][0]].title, "Como – Lecce");
        let days: Vec<_> = groups
            .iter()
            .filter_map(|(s, ids)| match s {
                Section::Day(d) => Some(((*d - today).num_days(), ids.len())),
                _ => None,
            })
            .collect();
        assert_eq!(&days[..3], &[(0, 2), (1, 2), (2, 1)]);
        assert_eq!(groups[&Section::Later].len(), 2);
        let mut ids = groups[&Section::Day(today.succ_opt().unwrap())].clone();
        foremost(&games, &mut ids, 1);
        assert_eq!(games[ids[0]].title, "Galatasaray – Konyaspor");
        assert_eq!(games.iter().filter(|e| e.in_tab(now)).count(), 6);
    }
    #[test]
    fn moved_requires_three_guides_and_two_countries_and_cups_are_distinct() {
        let plan = [fixture("Valencia", "Málaga", 86400, false, "La Liga")];
        let event = |names: &[&str]| {
            schedule_with_plan(
                names
                    .iter()
                    .map(|&n| (n, vec![row("LaLiga: Valencia - Malaga", 40000, 120, "")]))
                    .collect(),
                &plan,
            )
            .remove(0)
        };
        let moved = event(&["DE: DAZN 1", "TR: S SPORT", "ES: DAZN"]);
        assert_eq!(
            (moved.time(), moved.broadcasts.len()),
            (round_up(NOW + 40000), 3)
        );
        for names in [
            vec!["DE: DAZN 1", "DE: DAZN 2"],
            vec!["DE: A", "DE: B", "DE: C"],
        ] {
            let original = event(&names);
            assert_eq!(
                (original.start, original.broadcasts.len()),
                (NOW + 86400, 0)
            );
        }
        for (league, repeat) in [("Türkiye Kupası", true), ("Süper Lig", false)] {
            let cup = schedule_with_plan(
                vec![(
                    "TR: A SPOR",
                    vec![row(
                        "Futbol: Konyaspor - Samsunspor (Türkiye Kupası)",
                        600,
                        120,
                        "",
                    )],
                )],
                &[fixture(
                    "Konyaspor",
                    "Samsunspor",
                    -20 * 86400,
                    false,
                    league,
                )],
            );
            assert_eq!(cup.len(), 1);
            assert_eq!(cup[0].repeat, repeat);
        }
    }
    #[test]
    fn national_teams_and_home_channels() {
        let events = schedule_with_plan(
            vec![
                (
                    "TR: TRT 1",
                    vec![row("Futbol: Almanya - Hollanda", 0, 120, "")],
                ),
                (
                    "DE: RTL",
                    vec![row("Fußball: Deutschland - Niederlande", 0, 120, "")],
                ),
            ],
            &[fixture(
                "Germany",
                "Netherlands",
                600,
                false,
                "Nations League",
            )],
        );
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].broadcasts.len(), 2);
        let sides = &events[0].teams;
        for (l, label) in [
            (AppLanguage::De, "Deutschland"),
            (AppLanguage::Tr, "Almanya"),
            (AppLanguage::En, "Germany"),
            (AppLanguage::It, "Germania"),
            (AppLanguage::Fr, "Allemagne"),
        ] {
            assert_eq!(side_name(&sides[0], l), label);
            assert_eq!(team(label, Football, "").id, sides[0].id);
        }
        assert_eq!(side_name(&sides[1], AppLanguage::De), "Niederlande");
        let mut list = [
            "AR: BEIN 1",
            "DE: SERIE A - A - B (02.01 11:57)",
            "DE: DAZN 2",
            "UK: SKY",
        ];
        list.sort_by_key(|n| home_rank(n, AppLanguage::De));
        assert_eq!(
            list,
            [
                "DE: DAZN 2",
                "DE: SERIE A - A - B (02.01 11:57)",
                "AR: BEIN 1",
                "UK: SKY"
            ]
        );
    }
    #[test]
    fn league_list_covers_every_known_league_and_country() {
        let mut listed: Vec<_> = LEAGUE_LIST.iter().map(|l| l.0).collect();
        let mut known: Vec<_> = LEAGUES.iter().map(|l| l.0).chain(["other"]).collect();
        listed.sort_unstable();
        known.sort_unstable();
        assert_eq!(listed, known);
        for (id, _, nation) in LEAGUE_LIST.iter().filter(|l| !l.2.is_empty()) {
            assert!(nation_name(nation, AppLanguage::De).is_some(), "{id}");
        }
    }
    #[test]
    fn league_filter_knows_competitions_and_reverse_pairings() {
        let plan = Plan::new(vec![fixture(
            "Galatasaray",
            "Alanyaspor",
            -90 * 86400,
            false,
            "Süper Lig",
        )]);
        let league = |name: &str, a: &str, b: &str| {
            let mut event =
                found(&row(&format!("Fußball: {a} - {b}"), 0, 120, ""), "Sport").unwrap();
            event.competition = name.into();
            league_of(&event, &plan)
        };
        for (name, id) in [
            ("Spanish LaLiga 2026/2027 · Week 17", "laliga"),
            ("LaLiga Hypermotion", "laliga2"),
            ("La Liga 2", "laliga2"),
            ("2. Bundesliga", "bl2"),
            ("Piłka nożna · Bundesliga", "bundesliga"),
            ("Bundesliga Österreich", "austria"),
            ("Liga włoska", "seriea"),
            ("Trendyol Süper Lig", "superlig"),
            ("PL", "pl"),
            ("Egyptian Premier League", "other"),
            ("AFC Champions League Two", "other"),
            ("Piłka nożna · Liga Konferencji UEFA", "uecl"),
            ("Taça da Liga", "primeira"),
            ("Türkiye Kupası", "kupa"),
            ("Süper Kupa", "kupa"),
            ("PKO BP Ekstraklasa", "other"),
            ("Euro Qualifiers", "national"),
            ("Supercopa de España", "copa"),
            ("Scottish Premiership", "scotland"),
            ("3. Liga", "bl3"),
            ("", "other"),
        ] {
            assert_eq!(league(name, "Alpha FC", "Beta FC"), id, "{name}");
        }
        assert_eq!(league("", "Türkei", "Brasilien"), "national");
        assert_eq!(
            league("Bundesliga", "Bayern München Frauen", "Wolfsburg Frauen"),
            "other"
        );
        assert_eq!(league("", "Galatasaray", "Alanyaspor"), "superlig");
        assert_eq!(league("", "Alanyaspor", "Galatasaray"), "superlig");
        assert_eq!(
            LEAGUES
                .iter()
                .map(|(id, _)| id)
                .collect::<HashSet<_>>()
                .len(),
            30
        );
    }
    #[test]
    fn guide_order_capacity_and_sentence_offsets() {
        let stations = [
            station(1, "General", "a"),
            station(2, "Dado Sport 1", "b"),
            station(3, "General", ""),
            station(4, "Dado Sport 2", ""),
        ];
        assert_eq!(
            guide_stations(&stations, false)
                .iter()
                .map(|s| s.id)
                .collect::<Vec<_>>(),
            [2, 1]
        );
        assert_eq!(guide_stations(&stations[2..], false)[0].id, 4);
        assert!(guide_stations(&stations[2..], true).is_empty());
        let rows = vec![serde_json::json!({"sport":"mma","title":"UFC 101","start":NOW}); 701];
        assert_eq!(
            read_plan(&serde_json::json!({"parts":{"a":rows,"b":rows}})).len(),
            1400
        );
        assert_eq!(
            sentence("Mauricio Pochettino’s Manchester United host Everton at home.")
                .unwrap()
                .home,
            "Manchester United"
        );
        assert_eq!(
            sentence("İzmir welcomes Köln at home.").unwrap().home,
            "İzmir"
        );
        assert_eq!(sentence("Köln hosts İzmir at home.").unwrap().away, "İzmir");
        assert!(sentence("abc⚽").is_none());
    }
    #[test]
    fn idle_europe_and_night_unless_dated_or_overseas() {
        let now = NOW - NOW % 86400;
        let guide = Programme::new(vec![
            row("Football: Leeds - Everton", now - NOW + 3600, 120, ""),
            row("MLS: Seattle - Montreal", now - NOW + 7200, 120, ""),
            row(
                "Champions League: Paris - Dortmund",
                now - NOW + 43200,
                120,
                "",
            ),
        ]);
        let channel = station(1, "Dado Sport", "1");
        let plan = Plan::new(vec![
            fixture("Chelsea", "Arsenal", -3 * 86400, false, "Champions League"),
            fixture("Chelsea", "Milan", 3 * 86400, false, "Champions League"),
        ]);
        let games = build_events([(&channel, &guide, false)], now, &plan);
        assert_eq!(
            games
                .iter()
                .filter(|e| !e.broadcasts.is_empty())
                .map(|e| e.repeat)
                .collect::<Vec<_>>(),
            [true, false, true]
        );
        assert!(build_events([(&channel, &guide, true)], now, &plan)
            .iter()
            .all(|e| !e.repeat));
        assert!(Arc::ptr_eq(
            &guide.readings(&channel),
            &guide.readings(&channel)
        ));
    }

    #[test]
    fn british_sentences_summaries_and_old_matches_are_told_apart() {
        let read_title = |title: &str, text: &str| {
            found(&row(title, 0, 120, text), "UK: SKY SPORTS FOOTBALL FHD").map(|e| e.title)
        };
        assert_eq!(
            read_title(
                "EFL Championship",
                "Burnley play host to Sheffield United at Turf Moor in the Sky Bet Championship."
            )
            .as_deref(),
            Some("Burnley – Sheffield United")
        );
        assert_eq!(
            read_title(
                "Friday Night Football",
                "On Friday Night Football, Leeds United play host to Everton at Elland Road in the Premier League."
            )
            .as_deref(),
            Some("Leeds United – Everton")
        );
        assert_eq!(
            read_title(
                "Premier League",
                "Four friends take on a difficult challenge in the Premier League."
            ),
            None
        );
        let e = schedule_with_plan(
            vec![(
                "Dado Sport 1",
                vec![
                    row("Premier League: Ipswich Town - Chelsea", 0, 120, ""),
                    row("Premier League: Fulham - Arsenal", 0, 30, ""),
                ],
            )],
            &[fixture(
                "Ipswich Town",
                "Chelsea",
                -12 * 86400,
                false,
                "Premier League",
            )],
        );
        assert_eq!(
            e.iter()
                .map(|ev| (ev.title.as_str(), ev.repeat))
                .collect::<Vec<_>>(),
            vec![("Ipswich Town – Chelsea", true)]
        );
    }

    #[test]
    fn broadcasting_rights_only_suggest_channels_whose_guide_says_nothing_else() {
        let list: Vec<Station> = [
            "UK: SKY SPORTS MAIN EVENT FHD",
            "UK: TNT SPORTS 1 HD",
            "UK: TNT SPORTS 10 HD",
            "AT: TNT SPORTS 1",
            "DE: |WOW| SKY SPORT PREMIER LEAGUE",
            "UK: SKY SPORTS PREMIER LEAGUE",
        ]
        .iter()
        .enumerate()
        .map(|(i, name)| station(i as u32, name, ""))
        .collect();
        let rights = serde_json::from_str::<PlanFile>(
            r#"{
            "rights": {
                "Premier League": {
                    "UK": ["sky sports main event", "sky sports premier league", "tnt sports 1"],
                    "DE": ["sky sport premier league"]
                }
            }
        }"#,
        )
        .unwrap()
        .rights();
        let e = schedule_with_plan(
            vec![],
            &[fixture("Arsenal", "Fulham", 3600, false, "Premier League")],
        );
        let event = &e[0];
        let mut rows = HashMap::new();
        rows.insert(0u32, vec![row("World Darts Championship", 0, 240, "")]);
        rows.insert(4u32, vec![row("Sendepause", 0, 240, "")]);
        let index = channel_index(&list);
        let found = likely_channels(event, &rights, &index, &rows);
        assert_eq!(found, vec![5, 1, 4]);
        let mut repeat_event = event.clone();
        repeat_event.repeat = true;
        assert!(likely_channels(&repeat_event, &rights, &index, &rows).is_empty());
    }

    #[test]
    fn new_vocabulary_filters_retro_greatest_mayday_and_recognizes_spfl() {
        assert_eq!(sport_of(&plain("SPFL Premiership")), Some(Football));
        assert!(shows(&plain("Premier League Retro: Arsenal - Chelsea")));
        assert!(shows(&plain("Football Greatest Moments")));
        assert!(shows(&plain("UFC Mayday Special")));
    }
}

// One job per visible page. A detail view can stay open for a long time.
// Keep only the newest snapshot while the list isn't reading updates.
use crate::types::{Profile, ProfileKind};
use std::{
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
const STEP: usize = 1200;
const WORKERS: usize = 6;
const TTL: Duration = Duration::from_secs(30 * 60);
const PLAN_FRESH: Duration = Duration::from_secs(3 * 3600);
const PLAN_RETRY: Duration = Duration::from_secs(10 * 60);
const PLAN_TIMEOUT: Duration = Duration::from_secs(12);
const PLAN_MAX_BYTES: usize = 8 * 1024 * 1024;
#[derive(Default)]
struct PlanCache {
    fixtures: Arc<Plan>,
    rights: Arc<Rights>,
    next_fetch: Option<Instant>,
}
fn plan_cache() -> &'static Mutex<PlanCache> {
    static CACHE: OnceLock<Mutex<PlanCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(PlanCache::default()))
}
fn cached_plan() -> (Arc<Plan>, Arc<Rights>) {
    let cache = plan_cache().lock().unwrap_or_else(|e| e.into_inner());
    (cache.fixtures.clone(), cache.rights.clone())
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
async fn fetch_plan() -> Result<(Vec<Fixture>, Rights), ()> {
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
    let file: PlanFile = serde_json::from_slice(&bytes).map_err(|_| ())?;
    let fixtures = file.fixtures();
    if fixtures.is_empty() {
        return Err(());
    }
    Ok((fixtures, file.rights()))
}
struct Cached {
    at: Instant,
    timestamp: i64,
    programme: Programme,
}
type Cache = Arc<Mutex<HashMap<String, Arc<Cached>>>>;
#[derive(Default)]
pub(crate) struct Schedule {
    pub games: Vec<Event>,
    pub teams: Vec<Team>,
    pub names: Arc<HashMap<u32, String>>,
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
    updates: Arc<Mutex<Option<Schedule>>>,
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
    pub(crate) language: Option<AppLanguage>,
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
            let done = job.task.is_finished();
            if let Ok(mut latest) = job.updates.try_lock() {
                if let Some(update) = latest.take() {
                    drop(latest);
                    self.schedule = update;
                    changed = true;
                }
            }
            if done {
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
        let language = app.settings.language;
        self.language = Some(language);
        let xmltv = app.library.m3u_guide.clone();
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
        let updates = Arc::new(Mutex::new(None));
        let pending = updates.clone();
        let ctx = ctx.clone();
        let cache = self.cache.clone();
        let task = app.rt.spawn(async move {
            let now = chrono::Utc::now().timestamp();
            let (mut plan, mut rights) = cached_plan();
            let mut plan_task = reserve_plan_fetch().then(|| {
                tokio::spawn(async move {
                    if let Ok((list, rights_map)) = fetch_plan().await {
                        let fixtures = Arc::new(Plan::new(list));
                        let mut cache = plan_cache().lock().unwrap_or_else(|e| e.into_inner());
                        cache.fixtures = fixtures;
                        cache.rights = Arc::new(rights_map);
                        cache.next_fetch = Some(Instant::now() + PLAN_FRESH);
                    }
                })
            });
            let index = channel_index(&stations);
            let station_names: Arc<HashMap<u32, String>> =
                Arc::new(stations.iter().map(|s| (s.id, s.name.clone())).collect());
            let ranks: HashMap<_, _> = stations
                .iter()
                .map(|s| (s.id, home_rank(&s.name, language)))
                .collect();
            let named: Vec<_> = stations
                .iter()
                .filter_map(|s| {
                    event_row(&s.name, &s.category, now)
                        .filter(|r| r.end > now)
                        .map(|r| (s, Programme::new(vec![r])))
                })
                .collect();
            let dated_ids: HashSet<_> = named.iter().map(|(s, _)| s.id).collect();
            let undated: Vec<_> = stations
                .iter()
                .filter(|s| !dated_ids.contains(&s.id))
                .cloned()
                .collect();
            let announcements = |plan: &Plan| {
                plan_entries(&undated, plan, now)
                    .into_iter()
                    .map(|(s, r)| (s, Programme::new(vec![r])))
                    .collect::<Vec<_>>()
            };
            let mut announced = announcements(&plan);
            let m3u = profile.kind == ProfileKind::M3u;
            let sports = guide_stations(&stations, m3u);
            let groups = guide_groups(&sports);
            let wanted = if m3u {
                &groups[..]
            } else {
                &groups[..limit.min(groups.len())]
            };
            let cached = |s: &Station| {
                cache
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .get(&s.cache_key())
                    .filter(|e| e.at.elapsed() < TTL)
                    .cloned()
            };
            let publish = |loading,
                           error,
                           plan: &Plan,
                           rights: &Rights,
                           announced: &[(Station, Programme)]| {
                let mut out = Schedule {
                    total: groups.len(),
                    searched: wanted.len(),
                    named: named.len(),
                    loading,
                    error,
                    has_plan: !plan.entries.is_empty(),
                    names: station_names.clone(),
                    ..Default::default()
                };
                let hits: Vec<_> = wanted
                    .iter()
                    .filter_map(|g| cached(&sports[g[0]]).map(|r| (g, r)))
                    .collect();
                let mut guide = Vec::new();
                let mut rows_by_channel = HashMap::new();
                for (s, r) in &named {
                    rows_by_channel.insert(s.id, r.rows.as_slice());
                    guide.push((*s, r, true));
                }
                for (s, r) in announced {
                    rows_by_channel.insert(s.id, r.rows.as_slice());
                    guide.push((s, r, false));
                }
                for (g, entry) in &hits {
                    if out.at == 0 || out.at > entry.timestamp {
                        out.at = entry.timestamp;
                    }
                    let programme = &entry.programme;
                    if programme.rows.is_empty() {
                        continue;
                    }
                    out.filled += 1;
                    out.until = out
                        .until
                        .max(programme.rows.iter().map(|r| r.end).max().unwrap_or(0));
                    for &i in *g {
                        let s = &sports[i];
                        rows_by_channel.insert(s.id, programme.rows.as_slice());
                        guide.push((s, programme, false));
                    }
                }
                out.games = build_events(guide, chrono::Utc::now().timestamp(), plan);
                for e in &mut out.games {
                    e.league_id = league_of(e, plan);
                    e.broadcasts.sort_by_key(|b| ranks[&b.channel]);
                    e.likely = likely_channels(e, rights, &index, &rows_by_channel);
                    e.likely.sort_by_key(|id| ranks[id]);
                }
                let mut seen = HashSet::new();
                out.teams = out
                    .games
                    .iter()
                    .flat_map(|e| &e.teams)
                    .filter(|t| seen.insert(&t.id))
                    .cloned()
                    .collect();
                out.teams.sort_by_cached_key(|t| plain(&t.name));
                let previous = pending
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .replace(out);
                drop(previous);
                ctx.request_repaint();
            };
            if m3u && wanted.iter().any(|g| cached(&sports[g[0]]).is_none()) {
                if let Some(url) = xmltv {
                    publish(true, false, &plan, &rights, &announced);
                    let ids = sports.iter().map(|s| s.epg.as_str()).collect();
                    match crate::client::sport_xmltv(&url, timeout, &ids, now).await {
                        Ok(mut rows) => {
                            let mut cache = cache.lock().unwrap_or_else(|e| e.into_inner());
                            for group in wanted {
                                let station = &sports[group[0]];
                                let programme =
                                    Programme::new(rows.remove(&station.epg).unwrap_or_default());
                                cache.insert(
                                    station.cache_key(),
                                    Arc::new(Cached {
                                        at: Instant::now(),
                                        timestamp: now,
                                        programme,
                                    }),
                                );
                            }
                        }
                        Err(()) => {
                            if let Some(handle) = plan_task.take() {
                                let _ = handle.await;
                                (plan, rights) = cached_plan();
                                announced = announcements(&plan);
                            }
                            publish(false, true, &plan, &rights, &announced);
                            return;
                        }
                    }
                }
            }
            let mut queue = wanted
                .iter()
                .map(|g| &sports[g[0]])
                .filter(|s| !m3u && cached(s).is_none());
            let client = crate::client::http_client(timeout);
            let mut jobs = tokio::task::JoinSet::new();
            let mut failures = 0;
            let mut last = None;
            let mut plan_done = false;
            loop {
                if let Some(handle) = &plan_task {
                    if handle.is_finished() {
                        plan_task = None;
                        (plan, rights) = cached_plan();
                        announced = announcements(&plan);
                        plan_done = true;
                    }
                }
                while jobs.len() < WORKERS {
                    let Some(station) = queue.next() else {
                        break;
                    };
                    let profile = profile.clone();
                    let client = client.clone();
                    let key = station.cache_key();
                    let id = station.id;
                    jobs.spawn(async move {
                        let rows = crate::client::sport_epg(&profile, id, &client).await;
                        (key, rows)
                    });
                }
                if jobs.is_empty() {
                    publish(plan_task.is_some(), false, &plan, &rights, &announced);
                    if let Some(handle) = plan_task.take() {
                        let _ = handle.await;
                        (plan, rights) = cached_plan();
                        announced = announcements(&plan);
                        publish(false, false, &plan, &rights, &announced);
                    }
                    break;
                }
                if plan_done
                    || last.is_none_or(|time: Instant| time.elapsed() > Duration::from_secs(2))
                {
                    publish(true, false, &plan, &rights, &announced);
                    last = Some(Instant::now());
                    plan_done = false;
                }
                if let Some(Ok((key, Ok(rows)))) = jobs.join_next().await {
                    failures = 0;
                    let entry = Cached {
                        at: Instant::now(),
                        timestamp: chrono::Utc::now().timestamp(),
                        programme: Programme::new(rows),
                    };
                    cache
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .insert(key, Arc::new(entry));
                } else {
                    failures += 1;
                    if failures >= WORKERS {
                        jobs.abort_all();
                        if let Some(handle) = plan_task.take() {
                            let _ = handle.await;
                            (plan, rights) = cached_plan();
                            announced = announcements(&plan);
                        }
                        publish(false, true, &plan, &rights, &announced);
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
            Arc::make_mut(&mut self.schedule.names).insert(station.id, station.name.clone());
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
        Arc::make_mut(&mut self.schedule.names).insert(6, "Dado Sport HD".into());
        let mut later = extra.1[0].clone();
        later.start += 18000;
        later.end += 18000;
        extra.1.push(later);
        data.push(extra);
        self.schedule.games =
            events_with_plan(data.iter().map(|(s, r)| (s, r.as_slice())), now, &[]);
        for game in &mut self.schedule.games {
            game.league_id = league_of(game, &Plan::default());
        }
    }
}
