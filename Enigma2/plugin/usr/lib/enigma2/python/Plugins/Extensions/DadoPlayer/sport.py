# -*- coding: utf-8 -*-
"""Finds matches in the programme guide of the active profile. No Enigma imports.

Ported from SmartTV/client/src/sport.ts. Nothing leaves the device and nothing
is added: what the guide does not say stays unknown.
"""
from __future__ import division, unicode_literals

import re
import time
import unicodedata

from .compat import to_text

SPORTS = (
    ("basketball", re.compile(
        r"\b(basketball|basketbol|baskets?|koszykowka|pallacanestro|w?nba|euroleague|euroliga|fiba|bbl|liga endesa|portuguese lpb)\b",
        re.U,
    )),
    ("mma", re.compile(
        r"\b(mma|ufc|bellator|pfl|oktagon|cage warriors|mixed martial arts|one championship)\b",
        re.U,
    )),
    ("football", re.compile(
        r"\b(\w*fussball|football|futbol|pilka nozna|mls|ekstraklasa|pro league|national league|"
        r"liga (?:wloska|hiszpanska|francuska|portugalska|niemiecka|angielska|szkocka|europy|mistrzow)|"
        r"calcio|soccer|bundesliga|dfb|champions league|europa league|conference league|premier league|"
        r"super lig|la ?liga|serie a|ligue [12]|eredivisie|nations league|fa cup|copa del rey|coppa italia|"
        r"coupe de france|carabao cup|championship|uefa|fifa|efl|sampiyonlar ligi|ligue des champions|[23]\. liga)\b",
        re.U,
    )),
)
# Other sports share words such as "Bundesliga" and "Champions League".
OTHER = re.compile(
    r"\b(american football|nfl|ncaa football|super bowl|college football|handball|pilka reczna|volleyball|"
    r"siatkowka|hokej|tenis|boks|zeglarstwo|horse racing|bjj|eishockey|ice hockey|hockey|nhl|del2?|penny del|"
    r"tischtennis|table tennis|tennis|rugby|cricket|baseball|mlb|darts|snooker|futsal|beach ?soccer|esports?|"
    r"e-sports?|esl|counter-?strike|fifa ?\d\d|ea sports fc|formel ?1|formula ?1|motogp|golf|radsport|boxen|"
    r"boxing|wrestling|wwe|kickbox\w*)\b",
    re.U,
)
ANY = re.compile(u"|".join(pattern.pattern for _, pattern in SPORTS), re.U)
SHOW = re.compile(
    r"\b(highlights?|zusammenfassung|magazin|magazine|vorbericht\w*|countdown|analyse|analysis|talk|news|"
    r"nachrichten|pressekonferenz|press conference|doku\w*|documentary|documentaire|best of|klassiker|"
    r"classics?|ruckblick|ozet\w*|resume|sintesi|studio|preview|review|reportage|story|legenden|tore|goals|"
    r"top ?\d+|stammtisch|doppelpass|sportschau|embedded|weigh-?in|wiegen|auslosung|draw|gundem\w*|haber\w*|"
    r"approfondimento|speciale|podcast|vodcast|derleme|skroty|magazyn|netbusters|hall of fame|all in|"
    r"die top|bjj|hinrunde|ruckrunde|mythos|ein leben lang|der arzt)\b",
    re.U,
)
REPEAT = re.compile(
    r"\b(wdh|wh|wiederholung|replay|repeat|re-?run|re-?live|tekrar\w*|rediffusion|rediff|replica|aufzeichnung)\b|\(w\)|\[w\]",
    re.U,
)
COMPETITION = re.compile(
    r"\b(league|laliga|liga|mls|ekstraklasa|ligue|lig|ligi|ligi'nde|pokal|cup|copa|coppa|coupe|kupa\w*|"
    r"serie [abc]|eredivisie|bundesliga|championship|nba|wnba|bbl|euroleague|uefa|fifa|qualifi\w*|quali|"
    r"testspiel|freundschaftsspiel|friendly|playoffs?|finale?|halbfinale|viertelfinale|achtelfinale|"
    r"semi-?finals?|quarter-?finals?|gruppe|group|runde|round|spieltag|matchday|giornata|journee|hafta\w*|"
    r"saison|season|hinspiel|ruckspiel|leg|relegation|em|wm|euro|world cup)\b",
    re.U,
)
GENERIC = re.compile(
    r"^(live|fussball|football|futbol|calcio|soccer|basketball|basketbol|re-?live|hd|uhd|4k|sport\w*|neu|"
    r"new|mecz|regular season|canli|en direct|diretta|ab|um|heute|today|konferenz|conference|topspiel|"
    r"einzelspiel|original|sky\b.*|dazn\b.*|ersatz|\d+|\d{1,2}[.:]\d{2}( uhr)?|\d{1,2}\.\d{1,2}\.?(\d{2,4})?|"
    r"\d{4}/\d{2,4}|tag \d+|teil \d+|folge \d+|part \d+)$",
    re.U,
)
ALIASES = {
    "olympique lyon": "lyon",
    "olympique lyonnais": "lyon",
    "olympique marseille": "marseille",
    "olympique marsylia": "marseille",
    "stade brestois 29": "brest",
    "stade brestois": "brest",
    "milan ac": "milan",
    "bayern monachium": "bayern munchen",
    "nott'm forest": "nottingham forest",
    "nottm forest": "nottingham forest",
    "wolves": "wolverhampton wanderers",
    "man united": "manchester united",
    "man utd": "manchester united",
    "manchester utd": "manchester united",
    "man city": "manchester city",
    "bayern": "bayern munchen",
    "bayern munich": "bayern munchen",
    "fcb": "bayern munchen",
    "dortmund": "borussia dortmund",
    "bvb": "borussia dortmund",
    "psg": "paris saint germain",
    "paris st germain": "paris saint germain",
    "paris sg": "paris saint germain",
    "inter mailand": "inter",
    "inter milan": "inter",
    "mailand": "milan",
    "gladbach": "borussia monchengladbach",
    "m'gladbach": "borussia monchengladbach",
    "leverkusen": "bayer leverkusen",
    "bayer 04 leverkusen": "bayer leverkusen",
    "spurs": "tottenham hotspur",
    "tottenham": "tottenham hotspur",
    "atletico": "atletico madrid",
}
WOMEN = re.compile(r"\b(frauen(?:fussball)?|women'?s?|ladies|damen|kadin\w*|feminin\w*|femminile|donne|wnba|wsl)\b", re.U)
YOUTH = re.compile(r"\b(u-?(1\d|2[0-3])|jugend|youth|junioren|primavera|gencler)\b", re.U)
SPORT_CHANNEL_RE = re.compile(
    r"\b(sports?\d?\+?|spor|deportes?|sportivo|dazn|espn|bein|bundesliga|eurosport|sportdigital|nba|ufc|"
    r"fight|football|fussball|soccer|futbol|calcio|champions|laliga|premier league|tivibu|s sport|"
    r"super ?sport|setanta|arena sport|canal\+ foot|rmc|magenta)\b|\b(sky|magenta|euro|canal|my|one|rtl)sports?\b",
    re.U,
)
PIPE_OR_MAGENTA_RE = re.compile(r"\|[^|]*\||magenta (tv|musik)", re.I | re.U)
NON_ASCII_RE = re.compile(r"[^\x00-\x7f]")
COMBINING_RE = re.compile(r"[\u0300-\u036f]")
WHITESPACE_RE = re.compile(r"\s+")
NON_WORD_TEAM_RE = re.compile(r"[^a-z0-9'\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af ]", re.U)
TEAM_PREFIX_RE = re.compile(r"\b(fc|cf|afc|cfc|sc|ssc|bc|ac|as|us|rc|cd|cp|sv|fsv|tsg|vfb|vfl|osc|calcio|1)\b", re.U)
TEAM_YEAR_RE = re.compile(r"(\S.*?)\s(0\d|1[89]\d\d)(?=\s|$)", re.U)
ALPHA_SCRIPT_RE = re.compile(r"[a-z\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]", re.U)
SENTENCE_WORDS_RE = re.compile(
    r"(?:^|\s)(?!de |da |do |di |del |der |den |of |und |and |et |ve |the |la |le |el |al |im |van |von |bei |am )[a-z\u00e0-\u00ff]{2,}",
    re.U,
)
EPISODE_WORD_RE = re.compile(r"\b(ep|episode|folge|teil|week) ?\d+|\d{4}/\d", re.U)
BRACKET_NOTE_RE = re.compile(r"\s*[(\[]([^)\]]*)[)\]]")
LIVE_WORD_RE = re.compile(r"\b(live|canl\u0131|en direct|diretta)\b\s*[:!-]?", re.I | re.U)
DOT_SPLIT_RE = re.compile(r"([a-z\u00e0-\u00ff]{4}|\s)\.\s+", re.I | re.U)
PAIR_SPLIT_RE = re.compile(r"(\s+(?:vs?\.?|gegen|contre|contro|@)\s+|\s+[-\u2013\u2014]\s+|\s*[:|\u2022;,]\s+)", re.I | re.U)
VS_SEP_RE = re.compile(r"^\s+(vs?\.?|gegen|contre|contro|@)\s+$", re.I | re.U)
DASH_SEP_RE = re.compile(r"^\s+[-\u2013\u2014]\s+$", re.U)
PUNCT_SEP_RE = re.compile(r"^\s*[:|\u2022;,]\s+$", re.U)
NOISE_PART_RE = re.compile(r"commentary|kick-off|coverage", re.I)
HAS_PAIR_SEP_RE = re.compile(r" (-|\u2013|\u2014|vs?\.?|@) ", re.I | re.U)
MMA_CLEAN_RE = re.compile(r"^mma\s*[|:]\s*|\((en )?espa[n\u00f1]ol\)\s*", re.I | re.U)
MMA_PRELIM_RE = re.compile(r"\s*[:-]?\s*(fight pass |early )?prelim\w*$", re.I | re.U)
CLUB_HINT_RE = re.compile(r"(spor|\b(fc|cf|afc|fk))$|^(fc|fk|afc)\b", re.U)
CONFERENCE_RE = re.compile(r"\b(konferenz|conference|multiplex|diretta gol|simulcast)\b", re.U)
SHORT_WORD_RE = re.compile(
    r"^(fc|cf|sc|ac|as|sv|fsv|rb|tsg|hsv|psg|nba|ufc|mma|mls|vfb|vfl|la|cd|cp|afc|ssc|us|usa|bbl|rc|osc|ncaa|acf|ss|efl|uefa|dfb|ii|iii|vs|u\d\d)$",
    re.I,
)
LOWER_LETTER_RE = re.compile(r"[a-z\u00e0-\u00ff]", re.U)
TOKEN_RE = re.compile(r"[^\s|()-]+")
VS_SPACE_RE = re.compile(r"\bvs\.?\s", re.I)
EVENT_TIME_RE = re.compile(
    r"[\s(]+(?:(\d{4})-(\d\d?)-(\d\d?)|(\d\d?)[./](\d\d?)(?:[./](\d{4}))?\.?),?\s+(\d\d?):(\d\d)(?::\d\d)?\s*\)?\s*$"
)
COUNTRY_PREFIX_RE = re.compile(r"^\s*[A-Z]{2,3}\s*:\s*")
PIPE_PREFIX_RE = re.compile(r"^\|[^|]*\|\s*")
NBA_CATEGORY_RE = re.compile(r"\bnba\b", re.I)
NBA_TITLE_RE = re.compile(r"^(regular season|play-?offs?|preseason)\b", re.I)
FIGHT_CARD_RE = re.compile(r"\b(ufc|oktagon|pfl|bellator) (\d+|fight night)\b", re.U)

LENGTH = {"football": 135 * 60, "basketball": 150 * 60, "mma": 300 * 60}
REPLAY_SECONDS = 72 * 3600
SOON_SECONDS = 2 * 3600

_last_channel = u""
_last_sport = None
_known = {}
_named_events = {}
_plain_cache = {}


def plain(text):
    """Lower case without accents. The Turkish dotless i has no accent to remove."""
    raw = to_text(text)
    cached = _plain_cache.get(raw)
    if cached is not None:
        return cached
    value = raw.lower()
    if NON_ASCII_RE.search(value):
        value = (
            value.replace(u"\u00df", u"ss")
            .replace(u"\u0131", u"i")
            .replace(u"\u0142", u"l")
            .replace(u"\u0141", u"l")
            .replace(u"\u00f8", u"o")
        )
        value = COMBINING_RE.sub(u"", unicodedata.normalize("NFD", value))
    value = WHITESPACE_RE.sub(u" ", value).strip()
    if len(_plain_cache) > 40000:
        _plain_cache.clear()
    _plain_cache[raw] = value
    return value


def _usual_sport(channel):
    global _last_channel, _last_sport
    if channel != _last_channel:
        _last_sport = sport_of(channel)
        _last_channel = channel
    return _last_sport


def sport_of(text):
    value = plain(text)
    for name, pattern in SPORTS:
        if pattern.search(value):
            if OTHER.search(value) and name != "mma":
                return None
            return name
    return None


def sport_channel(name, category=u""):
    """Channels worth asking when the guide only answers channel by channel."""
    combined = PIPE_OR_MAGENTA_RE.sub(u" ", u"%s %s" % (to_text(name), to_text(category)))
    return bool(SPORT_CHANNEL_RE.search(plain(combined)))


def _variant_of(text):
    value = plain(text)
    youth = YOUTH.search(value)
    parts = []
    if WOMEN.search(value):
        parts.append(u"women")
    if youth:
        parts.append(u"u" + youth.group(2) if youth.group(2) else u"youth")
    return u"-".join(parts)


def _team(raw, sport, context):
    name = WHITESPACE_RE.sub(u" ", to_text(raw)).strip()
    bare = plain(name)
    bare = WOMEN.sub(u"", bare)
    bare = YOUTH.sub(u"", bare)
    bare = NON_WORD_TEAM_RE.sub(u" ", bare)
    bare = TEAM_PREFIX_RE.sub(u" ", bare)
    bare = TEAM_YEAR_RE.sub(r"\1 ", bare)
    bare = WHITESPACE_RE.sub(u" ", bare).strip() or plain(name)
    variant = _variant_of(u"%s %s" % (name, context))
    canonical = ALIASES.get(bare, bare) if sport == "football" else bare
    return {
        "id": u"%s:%s:%s" % (sport, variant, canonical),
        "name": name,
        "sport": sport,
        "variant": variant,
    }


def _team_like(text):
    value = plain(text)
    if len(value) < 2 or len(value) > 40 or not ALPHA_SCRIPT_RE.search(value):
        return False
    if len(value.split(u" ")) > 5:
        return False
    if len(SENTENCE_WORDS_RE.findall(text)) >= 2:
        return False
    if EPISODE_WORD_RE.search(value):
        return False
    return not (GENERIC.search(value) or COMPETITION.search(value) or SHOW.search(value))


def pairing(text):
    """'League: A - B, matchday 3' -> {'home', 'away', 'rest'} or None."""
    notes = []

    def _keep_note(match_obj):
        notes.append(match_obj.group(1).strip())
        return u" "

    clean = BRACKET_NOTE_RE.sub(_keep_note, to_text(text))
    clean = LIVE_WORD_RE.sub(u" ", clean)
    clean = DOT_SPLIT_RE.sub(r"\1 | ", clean)
    clean = clean + u"".join(u" | " + note for note in notes)

    parts = []
    link = u""
    for piece in PAIR_SPLIT_RE.split(clean):
        if not piece:
            continue
        if VS_SEP_RE.match(piece):
            link = u"vs"
        elif DASH_SEP_RE.match(piece):
            link = u"-"
        elif PUNCT_SEP_RE.match(piece):
            link = u""
        elif piece.strip():
            parts.append((piece.strip(), link))
            link = u""

    def _build(index):
        rest = []
        for i, (part_text, _) in enumerate(parts):
            if i == index or i == index - 1:
                continue
            folded = plain(part_text)
            if GENERIC.search(folded) or NOISE_PART_RE.search(part_text) or REPEAT.search(folded):
                continue
            rest.append(part_text)
        return {
            "home": parts[index - 1][0],
            "away": parts[index][0],
            "rest": u" \u00b7 ".join(rest),
        }

    for i in range(1, len(parts)):
        if parts[i][1] == u"vs":
            if _team_like(parts[i - 1][0]) and _team_like(parts[i][0]):
                return _build(i)
            return None

    dashes = [
        i for i in range(1, len(parts))
        if parts[i][1] == u"-" and _team_like(parts[i][0]) and _team_like(parts[i - 1][0])
    ]
    return _build(dashes[0]) if len(dashes) == 1 else None


def _row_start(row):
    value = row.get("start_epoch")
    if value is None:
        value = row.get("start", 0)
    return value or 0


def _row_end(row):
    value = row.get("end_epoch")
    if value is None:
        value = row.get("end", 0)
    return value or 0


def _match(pair, sport, title, competition, repeat):
    context = u"%s %s" % (title, pair["rest"])
    teams = [_team(pair["home"], sport, context), _team(pair["away"], sport, context)]
    if teams[0]["id"] == teams[1]["id"]:
        return None
    return {
        "sport": sport,
        "teams": teams,
        "title": u"%s \u2013 %s" % (teams[0]["name"], teams[1]["name"]),
        "competition": pair["rest"] or competition,
        "repeat": bool(repeat),
    }


_NOTHING = (None, None)


def _read(row, channel):
    title = WHITESPACE_RE.sub(u" ", to_text(row.get("title", u""))).strip()
    lead = WHITESPACE_RE.sub(u" ", to_text(row.get("description", u""))[:140]).strip()
    value = plain(title)
    all_text = (u"%s %s" % (value, plain(lead))) if lead else value
    usual = _usual_sport(channel)
    certain = bool(usual or ANY.search(all_text))
    if not title or (not certain and not HAS_PAIR_SEP_RE.search(title)) or SHOW.search(value):
        return _NOTHING
    named = sport_of(title)
    if not named and OTHER.search(value):
        return _NOTHING
    told = None if OTHER.search(all_text) else sport_of(lead)
    sport = named or told or usual
    repeat = bool(REPEAT.search(value) or REPEAT.search(plain(lead)))
    if sport == "mma":
        if not named:
            return _NOTHING
        cleaned = MMA_PRELIM_RE.sub(u"", MMA_CLEAN_RE.sub(u"", title))
        return ({"sport": sport, "teams": [], "title": cleaned, "competition": u"", "repeat": repeat}, None)
    in_title = pairing(title)
    pair = in_title or (pairing(lead) if (named or told) else None)
    if pair:
        kind = sport
        if not kind and not OTHER.search(all_text) and sport_channel(channel, u""):
            if CLUB_HINT_RE.search(plain(pair["home"])) or CLUB_HINT_RE.search(plain(pair["away"])):
                kind = "football"
        if kind:
            return (_match(pair, kind, title, u"" if in_title else title, repeat), None)
        if OTHER.search(all_text) or not sport_channel(channel, u""):
            return _NOTHING
        return (None, pair)
    if named and CONFERENCE_RE.search(value.replace(u"conference league", u"")):
        return ({"sport": named, "teams": [], "title": title, "competition": u"", "repeat": repeat}, None)
    return _NOTHING


def read_programme(row, channel):
    return _read(row, channel)[0]


def _remembered(row, channel):
    title = to_text(row.get("title", u""))
    lead = to_text(row.get("description", u""))[:140]
    key = (channel, title, lead)
    result = _known.get(key)
    if result is None:
        if len(_known) > 40000:
            _known.clear()
        result = _read(row, channel)
        _known[key] = result
    return result


def read_ahead(rows, channel):
    for row in rows:
        _remembered(row, channel)


def _spelled(text):
    if LOWER_LETTER_RE.search(text):
        return text

    def _fix(match_obj):
        word = match_obj.group(0)
        if SHORT_WORD_RE.match(word) or re.search(r"\d|\..", word):
            return word
        return word[0] + word[1:].lower()

    out = TOKEN_RE.sub(_fix, text)
    out = VS_SPACE_RE.sub(u"vs. ", out)
    out = re.sub(r"\bVFB\b", u"VfB", out)
    out = re.sub(r"\bVFL\b", u"VfL", out)
    return out


def event_row(name, category, now):
    """Parse matches encoded into channel names with a local date/time."""
    raw_name = to_text(name)
    raw_category = to_text(category)
    key = (raw_category, raw_name)
    if key in _named_events:
        event = _named_events[key]
    else:
        event = None
        at = EVENT_TIME_RE.search(raw_name)
        if at:
            title = raw_name[:at.start()]
            title = COUNTRY_PREFIX_RE.sub(u"", title)
            title = PIPE_PREFIX_RE.sub(u"", title).strip()
            if NBA_CATEGORY_RE.search(raw_category) and NBA_TITLE_RE.search(title):
                title = u"NBA | " + title
            sport = sport_of(title)
            if sport:
                parts = [
                    int(at.group(1) or at.group(6) or 0),
                    int(at.group(2) or at.group(5)),
                    int(at.group(3) or at.group(4)),
                    int(at.group(7)),
                    int(at.group(8)),
                ]
                event = (_spelled(title), sport, parts)
        if len(_named_events) > 60000:
            _named_events.clear()
        _named_events[key] = event
    if not event:
        return None
    title, sport, parts = event
    year, month, day, hour, minute = parts
    here = time.localtime(now).tm_year

    def _mk(y):
        try:
            return time.mktime((y, month, day, hour, minute, 0, 0, 0, -1))
        except (OverflowError, ValueError):
            return None

    if year:
        start = _mk(year)
        if start is None:
            return None
    else:
        candidates = [_mk(y) for y in (here - 1, here, here + 1)]
        candidates = [c for c in candidates if c is not None]
        if not candidates:
            return None
        start = min(candidates, key=lambda c: abs(c - now))
    end = start + LENGTH[sport]
    return {
        "title": title,
        "description": u"",
        "start": start,
        "end": end,
        "start_epoch": start,
        "end_epoch": end,
    }


def _part(long_id, short_id):
    cut = short_id.rfind(u":") + 1
    return long_id.startswith(short_id[:cut]) and (
        long_id.startswith(short_id + u" ") or long_id.endswith(u" " + short_id[cut:])
    )


def same_side(a, b):
    return a == b or (_part(a, b) if len(a) > len(b) else _part(b, a))


def _corners(side):
    sid = side["id"]
    words = sid[sid.rfind(u":") + 1:].split(u" ")
    return [u"%s:%s" % (side["sport"], words[0]), u"%s:%s" % (side["sport"], words[-1])]


def _same_teams(a, b, apart):
    if len(a) != 2 or len(b) != 2:
        return False
    direct = same_side(a[0]["id"], b[0]["id"]) and same_side(a[1]["id"], b[1]["id"])
    swapped = apart < 12 * 3600 and same_side(a[0]["id"], b[1]["id"]) and same_side(a[1]["id"], b[0]["id"])
    return direct or swapped


def _bare(side):
    sid = side["id"]
    return sid[sid.rfind(u":") + 1:]


def sport_events(guide, now):
    """Group programme guide entries into SportEvent dicts."""
    rows = []
    pending = []
    sides = {}

    def _learn(word, sport):
        if word in sides and sides[word] != sport:
            sides[word] = None
        else:
            sides[word] = sport

    for entry in guide:
        channel = entry["channel"]
        ch_name = to_text(channel.get("name", u""))
        for row in entry["rows"]:
            start = _row_start(row)
            end = _row_end(row)
            if not (end > now and end > start):
                continue
            found, pair = _remembered(row, ch_name)
            if found:
                rows.append((channel, row, start, end, found))
                for side in found["teams"]:
                    name = _bare(side)
                    first = name.split(u" ")[0]
                    _learn(name, side["sport"])
                    if first != name and len(first) > 4:
                        _learn(first, side["sport"])
            elif pair:
                pending.append((channel, row, start, end, pair))

    for channel, row, start, end, pair in pending:
        home_key = _bare(_team(pair["home"], "football", u""))
        away_key = _bare(_team(pair["away"], "football", u""))
        sport = sides.get(home_key)
        if not sport or sides.get(away_key) != sport:
            continue
        found = _match(pair, sport, to_text(row.get("title", u"")), u"", False)
        if found:
            rows.append((channel, row, start, end, found))

    rows.sort(key=lambda item: item[2])
    groups = []
    by_key = {}
    by_word = {}
    for channel, row, start, end, found in rows:
        card = FIGHT_CARD_RE.search(plain(found["title"]))
        if found["teams"]:
            suffix = u"|".join(side["id"] for side in found["teams"])
        elif card:
            suffix = card.group(0)
        else:
            suffix = plain(found["title"])
        key = u"%s#%s" % (found["sport"], suffix)
        lst = by_key.setdefault(key, [])
        group = None
        for other in lst:
            if start - other["last"] < REPLAY_SECONDS:
                group = other
                break
        if group is None and found["teams"]:
            for word in _corners(found["teams"][0]):
                near = by_word.get(word) or []
                for idx in range(len(near) - 1, max(-1, len(near) - 201), -1):
                    candidate = near[idx]
                    apart = abs(candidate["last"] - start)
                    if apart < REPLAY_SECONDS and _same_teams(candidate["found"]["teams"], found["teams"], apart):
                        group = candidate
                        break
                if group is not None:
                    break
            if group is not None:
                lst.append(group)
        if group is None:
            group_key = u"%s@%d" % (key, len(lst)) if lst else key
            group = {"found": dict(found), "key": group_key, "last": start, "all": [], "seen_ch_start": set()}
            lst.append(group)
            groups.append(group)
            words = set()
            for side in found["teams"]:
                for word in _corners(side):
                    words.add(word)
            for word in words:
                by_word.setdefault(word, []).append(group)

        if start > group["last"]:
            group["last"] = start
        if not group["found"]["competition"] and found["competition"]:
            group["found"] = dict(group["found"], competition=found["competition"])
        if len(found["teams"]) == 2 and len(found["title"]) > len(group["found"]["title"]):
            if all(len(side["name"]) <= 28 for side in found["teams"]) and same_side(
                found["teams"][0]["id"], group["found"]["teams"][0]["id"]
            ):
                group["found"] = dict(group["found"], title=found["title"], teams=found["teams"])
        dedup_key = (channel.get("id"), start)
        if dedup_key not in group["seen_ch_start"]:
            group["seen_ch_start"].add(dedup_key)
            group["all"].append({
                "channel": channel,
                "start": start,
                "end": end,
                "title": to_text(row.get("title", u"")),
                "description": to_text(row.get("description", u"")),
                "repeat": bool(found["repeat"]),
            })

    events = []
    for group in groups:
        all_b = group["all"]
        first = next((item for item in all_b if not item["repeat"]), all_b[0])
        broadcasts = []
        chosen_ids = set()
        for other in all_b:
            overlap = min(other["end"], first["end"]) - max(other["start"], first["start"])
            shortest = min(other["end"] - other["start"], first["end"] - first["start"])
            if other["start"] < first["end"] and other["repeat"] == first["repeat"] and overlap >= shortest / 2.0:
                broadcasts.append(other)
                chosen_ids.add(id(other))
        unique = []
        seen_ids = set()
        for other in broadcasts:
            cid = other["channel"].get("id")
            if cid not in seen_ids:
                seen_ids.add(cid)
                unique.append(other)
        later = [other for other in all_b if id(other) not in chosen_ids]
        found = group["found"]
        events.append({
            "id": group["key"],
            "sport": found["sport"],
            "teams": found["teams"],
            "title": found["title"],
            "competition": found["competition"],
            "repeat": first["repeat"],
            "start": first["start"],
            "end": max(other["end"] for other in unique),
            "broadcasts": unique,
            "later": later,
        })
    events.sort(key=lambda event: (event["start"], event["title"].lower()))
    return events


def sport_sections(events, now):
    live_now = [event for event in events if event["start"] <= now and event["end"] > now]
    live_now.sort(key=lambda event: (1 if event["repeat"] else 0, -len(event["broadcasts"])))
    soon = [event for event in events if event["start"] > now and event["start"] <= now + SOON_SECONDS]
    later = [event for event in events if event["start"] > now + SOON_SECONDS]
    return {"now": live_now, "soon": soon, "later": later}


def teams_of(events):
    teams = {}
    for event in events:
        for side in event["teams"]:
            if side["id"] not in teams:
                teams[side["id"]] = side
    return sorted(teams.values(), key=lambda side: side["name"].lower())


def matches_query(text, query):
    value = plain(text)
    words = plain(query).split(u" ")
    return all(word in value for word in words)


def guide_groups(channels):
    """One channel stands for all qualities that share a guide entry."""
    groups = {}
    order = []
    for channel in channels:
        epg_id = channel.get("epg_id") or channel.get("epgId")
        key = u"epg:%s" % to_text(epg_id) if epg_id else u"id:%s" % to_text(channel.get("id", u""))
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(channel)
    return [groups[key] for key in order]
