"""Exact match dates from Wikipedia (CC BY-SA 4.0): season pages and the clubs' own season pages.

Editors enter the dates the leagues announce, usually within a day. Only facts are read: who plays,
when, and in which competition. An entry without a kick-off time is marked "day".
"""
import gzip
import json
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

NATIONS = {code: names[0] for code, names in json.loads((Path(__file__).parents[1] / "shared/nations.json").read_text(encoding="utf-8")).items()}
AGENT = {"User-Agent": "sport-fixtures/1", "Accept-Encoding": "gzip"}
MONTHS = {name: number for number, names in enumerate((
    "january enero gennaio gen", "february febrero febbraio feb", "march marzo mar", "april abril aprile apr",
    "may mayo maggio mag", "june junio giugno giu", "july julio luglio lug", "august agosto ago",
    "september septiembre settembre set sett", "october octubre ottobre ott",
    "november noviembre novembre nov", "december diciembre dicembre dic"), 1) for name in names.split()}
ZONES = {"GMT": 0, "WET": 0, "BST": 1, "WEST": 1, "CET": 1, "CEST": 2, "EET": 2, "EEST": 3, "TRT": 3, "MSK": 3}
CLUBS = {  # Category on en.wikipedia.org -> the league's own time zone, for kick-offs without a zone
    "{s} Premier League by team": "Europe/London", "{s} EFL Championship by team": "Europe/London",
    "French football clubs {s} season": "Europe/Paris", "Portuguese football clubs {s} season": "Europe/Lisbon",
    "Turkish football clubs {s} season": "Europe/Istanbul", "Spanish football clubs {s} season": "Europe/Madrid",
    "Italian football clubs {s} season": "Europe/Rome", "Saudi Arabian football clubs {s} season": "Asia/Riyadh",
    "Scottish football clubs {s} season": "Europe/London", "Belgian football clubs {s} season": "Europe/Brussels",
    "Austrian football clubs {s} season": "Europe/Vienna", "Swiss football clubs {s} season": "Europe/Zurich", "Greek football clubs {s} season": "Europe/Athens"}
SKIP = re.compile(r"women|femen|femin|lyonnes|under-\d|friendly|friendlies|amistoso", re.I)


def call(language, **query):
    """One polite request at a time. Wikipedia answers 429 when it has had enough."""
    form = urllib.parse.urlencode({**query, "format": "json", "formatversion": 2}).encode()
    request = urllib.request.Request(f"https://{language}.wikipedia.org/w/api.php", data=form, headers=AGENT)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                body = response.read()
                return json.loads(gzip.decompress(body) if response.headers.get("Content-Encoding") == "gzip" else body)
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 3:
                raise
            time.sleep(int(error.headers.get("Retry-After") or 0) or 10 * (attempt + 1))


def pages(language, **query):
    found, more = {}, {}
    while True:
        answer = call(language, action="query", prop="revisions", rvprop="content", rvslots="main", **query, **more)
        for page in answer.get("query", {}).get("pages", []):
            if page.get("revisions"):
                found[page["title"]] = page["revisions"][0]["slots"]["main"]["content"]
        more = answer.get("continue")
        if not more:
            return found


def plain(text):
    text = re.sub(r"\{\{fb(?:w)?(?:-rt)?\|([A-Z]{3})[^{}]*\}\}", lambda found: NATIONS.get(found[1], found[1]), text)
    text = re.sub(r"<!--.*?-->|<ref[^>/]*/>|<ref.*?(</ref>|$)", "", text, flags=re.S)
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]", r"\1", text)
    text = re.sub(r"\[https?://\S+ ?([^\]]*)\]", r"\1", text)
    text = re.sub(r"\{\{(?:nowrap|nobreak|small)\|([^{}]*)\}\}", r"\1", text, flags=re.I)
    return " ".join(re.sub(r"\{\{[^{}]*\}\}|'''?|<[^>]+>|&nbsp;", " ", text).split())


def templates(text, name):
    """The parameters of every template whose name matches, nested braces and links included."""
    for found in re.finditer(r"\{\{\s*(?:" + name + r")\s*(?=\|)", text, re.I):
        depth, links, start, fields = 1, 0, found.end() + 1, []
        at = start
        while at < len(text) and depth:
            pair = text[at:at + 2]
            if pair in ("{{", "}}", "[[", "]]"):
                depth += (pair == "{{") - (pair == "}}")
                links += (pair == "[[") - (pair == "]]")
                if not depth:
                    break
                at += 2
                continue
            if text[at] == "|" and depth == 1 and links <= 0:
                fields.append(text[start:at])
                start = at + 1
            at += 1
        fields.append(text[start:at])
        yield {key.strip().lower(): value.strip() for key, _, value in (field.partition("=") for field in fields)}


def day(text, year=None):
    """(year, month, day) or None. Of "9–10 January 2027" the first day is meant."""
    if found := re.search(r"\|\s*(20\d\d)\s*\|\s*(\d+)\s*\|\s*(\d+)", text):
        return tuple(map(int, found.groups()))
    text = plain(text)
    found = re.fullmatch(r"(\d{1,2})(?:\s*[–-]\s*\d{1,2})?[ºª°]?\s+(?:de\s+)?([^\W\d]+)\.?(?:\s+(?:de\s+)?(20\d\d))?", text)
    month = found and MONTHS.get(found[2].lower())
    if not month or not (found[3] or year):
        return None
    return int(found[3] or year + (month < 7)), month, int(found[1])


def moment(date, clock, zone):
    """Unix time and whether the clock is known. Noon stands in for an unknown one."""
    offset = re.search(r"\{\{UTZ\|\s*(\d{1,2}:\d\d)\s*\|\s*([+-]?[\d.]+)", clock, re.I)
    words = plain(clock)
    found = offset or re.search(r"(?<!\d)([012]?\d[:.][0-5]\d)", re.sub(r"\(.*", "", words))
    if not found:
        return int(datetime(*date, 12, tzinfo=ZoneInfo(zone)).timestamp()), False
    hour, minute = map(int, re.split("[:.]", found[1]))
    utc = re.search(r"UTC\s*([+−-]\d{1,2})(?::?(\d\d))?", re.sub(r"\(.*", "", words))
    hours = float(offset[2]) if offset else int(utc[1].replace("−", "-")) + int(utc[2] or 0) / 60 if utc else next((ZONES[word] for word in re.findall(r"[A-Z]+", words) if word in ZONES), None)
    if hours is None:
        return int(datetime(*date, hour, minute, tzinfo=ZoneInfo(zone)).timestamp()), True
    return int(datetime(*date, hour, minute, tzinfo=timezone.utc).timestamp() - hours * 3600), True


def entry(date, clock, zone, home, away, competition):
    home, away = (re.sub(r"\s*\((?:[1-9]|I+V?|[a-z])\)", "", plain(side)).strip() for side in (home, away))  # "(1)" is the club's division
    if not date or not home or not away:
        return None
    start, known = moment(date, clock, zone)
    return {"start": start, "home": home, "away": away, "competition": competition, **({} if known else {"day": True})}


def spain(text, name, year):
    """Round tables: home, result, away, ground, date, time. A date spans the rows that share it."""
    rows = []
    for table in re.split(r"\|\s*Jornada \d+", text)[1:]:
        table, date, left = table.split("\n|}")[0], "", 0
        clock, clocks = "", 0
        for row in re.split(r"\n\|-[^\n]*", table):
            cells = [cell.strip() for cell in re.split(r"\n\||\|\|", "\n" + row.strip())[1:]]
            if len(cells) < 5 or "[[" not in cells[0]:
                continue
            cells = cells[4:]

            def take(old, count):
                if count:
                    return old, count - 1
                cell = cells.pop(0) if cells else ""
                span = re.match(r"[^|\[]*?rowspan\s*=\s*\"?(\d+)[^|]*\|(?!\|)", cell, re.I)
                return (cell[span.end():], int(span[1]) - 1) if span else (re.sub(r"^[\w\s=\"%#;:-]+\|(?!\|)", "", cell), 0)
            names = [re.sub(r"^[^\[|]*=[^\[|]*\|", "", cell.strip()) for cell in re.split(r"\n\||\|\|", "\n" + row.strip())[1:4]]
            date, left = take(date, left)
            clock, clocks = take(clock, clocks)
            rows.append(entry(day(date, year), clock, "Europe/Madrid", names[0], names[2], name))
    return [row for row in rows if row]


def italy(text, name, year):
    """"| 6 gen. || Atalanta-Como || 18:00"; the home round keeps its result instead of the time."""
    rows, date, left = [], None, 0
    for line in text.splitlines():
        cells = [cell.strip() for cell in line.lstrip("|").split("||")]
        if len(cells) not in (2, 3) or not line.startswith("|") or line.startswith("|-"):
            continue
        if len(cells) == 3:
            date = day(cells[0].split("|")[-1], year)
        teams = re.fullmatch(r"([^\W\d][^|–-]+?)\s*[-–]\s*([^\W\d][^|–-]+)", plain(cells[-2].split("|")[-1]))
        if teams and date:
            rows.append(entry(date, cells[-1] if re.search(r"\d\d:\d\d", cells[-1]) else "", "Europe/Rome", teams[1], teams[2], name))
    return [row for row in rows if row]


def turkey(text, name):
    return [row for row in (entry(day(box.get("tarih", "")), box.get("zaman", ""), "Europe/Istanbul", box.get("takım1", ""), box.get("takım2", ""), name)
                            for box in templates(text, "Kapanabilir futbol maçı kutusu")) if row]


def club(title, text, zone):
    """Every match of a club. The heading above the box names the competition."""
    headings = [(found.start(), len(found[1]), plain(found["name"])) for found in re.finditer(r"^(={2,4})\s*(?P<name>.*?)\s*\1\s*$", text, re.M)]
    rows = []
    for found in re.finditer(r"\{\{\s*football ?box collapsible\s*(?=\|)", text, re.I):
        path = {}
        for at, level, name in headings:
            if at > found.start():
                break
            path = {key: value for key, value in path.items() if key < level}
            path[level] = name
        box = next(templates(text[found.start():found.start() + 9000], "football ?box collapsible"))
        trail = " / ".join(path[level] for level in sorted(path))
        if SKIP.search(trail + " " + box.get("round", "")):
            continue
        row = entry(day(box.get("date", "")), box.get("time", ""), zone, box.get("team1", ""), box.get("team2", ""), trail)
        if row:
            rows.append(row)
    return rows


def clubs(year):
    season = f"{year}–{(year + 1) % 100:02}"

    def load(category):
        found = pages("en", generator="categorymembers", gcmtitle="Category:" + category.format(s=season), gcmlimit=50)
        return [row for title, text in found.items() if not SKIP.search(title) for row in club(title, text, CLUBS[category])]
    with ThreadPoolExecutor(3) as pool:  # Wikipedia accepts a few requests side by side.
        return [row for rows in pool.map(load, CLUBS) for row in rows]


def league_page(league, year):
    """What the league's own page says. Ligue 1, Primeira Liga and Championship have no page with dates."""
    season = f"{year}-{(year + 1) % 100:02}"
    if league == "La Liga":
        return spain(source("es", f"Primera División de España {season}"), league, year)
    if league == "Serie A":
        return italy(source("it", f"Serie A {year}-{year + 1}"), league, year)
    if league == "Süper Lig":
        return turkey(source("tr", f"Şablon:{season} Süper Lig maçları/maçlar"), league)
    return []


def second_division(league, year):
    """One page, so there is nothing to compare. "S. D. Eibar" becomes "Eibar"."""
    rows = spain(source("es", f"Segunda División de España {year}-{(year + 1) % 100:02}"), league, year) if league == "La Liga 2" \
        else italy(source("it", f"Serie B {year}-{year + 1}"), league, year)
    return [{**row, **{side: " ".join(re.sub(r"(?<!\w)(?:[A-Z]\.\s?)+", "", row[side]).split()) or row[side] for side in ("home", "away")}} for row in rows]


def source(language, title):
    return next(iter(pages(language, titles=title).values()))


# One name per club, so that a match from several pages is one match. Left: words that settle it.
NAMES = {
    "La Liga": {"Real Madrid": "real madrid", "Atlético Madrid": "atletico", "FC Barcelona": "barcelona barca", "Athletic Bilbao": "athletic",
                "Real Betis": "betis", "Real Sociedad": "sociedad", "Celta Vigo": "celta", "Deportivo La Coruña": "coruna", "Deportivo Alavés": "alaves",
                "Racing Santander": "santander", "Rayo Vallecano": "rayo", "Espanyol": "espanyol", "Osasuna": "osasuna"},
    "Serie A": {"Inter Mailand": "inter internazionale", "AC Mailand": "milan", "AS Roma": "roma", "Hellas Verona": "verona"},
    "Süper Lig": {"Başakşehir": "basaksehir", "Amedspor": "amed amedspor", "Çorumspor": "corum", "Gaziantep FK": "gaziantep", "Rizespor": "rizespor rize",
                  "Erzurumspor": "erzurumspor erzurum", "Alanyaspor": "alanyaspor", "Konyaspor": "konyaspor"},
    "Ligue 1": {"Paris FC": "paris", "Paris Saint-Germain": "germain psg", "AS Monaco": "monaco", "Rennes": "rennes rennais", "Brest": "brest brestois",
                "Strasbourg": "strasbourg", "Lyon": "lyon lyonnais", "Marseille": "marseille", "Lille": "lille", "Lens": "lens"},
    "Primeira Liga": {"Sporting CP": "sporting", "Braga": "braga", "Benfica": "benfica", "FC Porto": "porto", "Vitória Guimarães": "guimaraes", "Nacional": "nacional"},
    "Championship": {"Queens Park Rangers": "queens qpr", "West Ham United": "ham", "West Bromwich Albion": "bromwich brom", "Wolverhampton Wanderers": "wolverhampton wolves"},
}
SETTLED = ("germain", "psg", "braga", "guimaraes", "athletic", "atletico")  # These words decide before a shared one such as "paris".
COMMON = set("le fc cf ac as sc cd ud rc sk fk jk club de la the real united city town county rovers wanderers albion athletic atletico deportivo sporting racing stade olympique calcio".split())


def words(name):
    name = unicodedata.normalize("NFKD", name.lower().replace("ı", "i").replace("ø", "o"))
    return re.findall(r"[a-z]{2,}", "".join(letter for letter in name if not unicodedata.combining(letter)).replace(".", ""))


def namer(league, teams):
    """A function that turns any spelling into one of the league's own names, or None."""
    marks = {name: set(text.split()) for name, text in NAMES.get(league, {}).items()}
    for team in teams:
        if team not in marks and not any(known & set(words(team)) - {"madrid", "paris"} for known in marks.values()):
            marks[team] = set(words(team)) - COMMON or set(words(team))

    def find(name):
        if name in marks:
            return name
        said = words(name)
        for word in (*(word for word in SETTLED if word in said), *(word for word in said if word not in COMMON), *said):
            hits = [team for team, known in marks.items() if word in known and (word != "real" or "madrid" in said)]
            if len(hits) == 1:
                return hits[0]
            if len(hits) > 1:
                both = [team for team in hits if marks[team] & set(said) >= marks[team]]
                if len(both) == 1:
                    return both[0]
        return None
    return find


def usual(start):
    """Saturday at three in England is the default. A club that says otherwise knows about a later change."""
    local = datetime.fromtimestamp(start, ZoneInfo("Europe/London"))
    return (local.weekday(), local.hour, local.minute) == (5, 15, 0)


def agree(votes, page=False):
    """The start to use, and whether nobody disagrees. Known times beat placeholders, the league's page beats
    single clubs, and otherwise most votes win."""
    timed = [vote for vote in votes if not vote.get("day")]
    if not timed:
        return votes[0], True
    counted = Counter(vote["start"] for vote in timed)
    chosen = timed[0] if page and timed[0] is votes[0] else max(timed, key=lambda vote: (counted[vote["start"]], not usual(vote["start"])))
    return chosen, all(abs(vote["start"] - chosen["start"]) < 3600 for vote in timed)


IN_CLUBS = {"Championship": r"\bChampionship\b", "La Liga": r"\bLa Liga(?! 2)", "Serie A": r"\bSerie A\b", "Ligue 1": r"\bLigue 1\b",
            "Primeira Liga": r"\bPrimeira Liga\b", "Süper Lig": r"\bSüper Lig\b"}


def of_league(rows, league):
    return [row for row in rows if re.search(IN_CLUBS[league], row["competition"])]


def merge(league, teams, page, *lists):
    """One entry per league match. Home and away meet once a season, so the pair is the key."""
    find, votes, paged, unknown = namer(league, teams), {}, set(), set()
    for rows in (page, *lists):
        for row in rows:
            pair = find(row["home"]), find(row["away"])
            if None in pair or pair[0] == pair[1]:
                unknown.add(f"{row['home']} - {row['away']}")
                continue
            votes.setdefault(pair, []).append(row)
            if rows is page:
                paged.add(pair)
    result, doubts = [], []
    for (home, away), found in votes.items():
        chosen, sure = agree(found, (home, away) in paged)
        if not sure:
            doubts.append((home, away, sorted({vote["start"] for vote in found if not vote.get("day")})))
        result.append({**chosen, "home": home, "away": away, "competition": league})
    return result, doubts, unknown


# Competitions with a page of their own that lists every match. {s} is the season, {y} its second year.
TOURNAMENTS = {
    "{s} DFB-Pokal": ("DFB-Pokal", "Europe/Berlin"), "{s} FA Cup": ("FA Cup", "Europe/London"), "{s} EFL Cup": ("EFL Cup", "Europe/London"),
    "{s} Copa del Rey": ("Copa del Rey", "Europe/Madrid"), "{y} Supercopa de España": ("Supercopa de España", "Europe/Madrid"),
    "{s} Coppa Italia": ("Coppa Italia", "Europe/Rome"), "{s} Coupe de France": ("Coupe de France", "Europe/Paris"),
    "{s} Turkish Cup": ("Türkiye Kupası", "Europe/Istanbul"), "{s} King's Cup (Saudi Arabia)": ("King's Cup", "Asia/Riyadh"),
    "{s} UEFA Champions League knockout phase": ("Champions League", "Europe/Paris"), "{s} UEFA Europa League knockout phase": ("Europa League", "Europe/Paris"),
    "{s} UEFA Conference League knockout phase": ("Conference League", "Europe/Paris"),
    "{s} UEFA Nations League A": ("Nations League", "Europe/Paris"), "{s} UEFA Nations League B": ("Nations League", "Europe/Paris"),
    "{y} UEFA Nations League Finals": ("Nations League", "Europe/Paris"), "{y} AFC Asian Cup": ("Asian Cup", "Asia/Riyadh"),
    "{y} Africa Cup of Nations": ("Africa Cup of Nations", "UTC"), "{y} FIFA Club World Cup": ("Club World Cup", "UTC"),
    "{y} UEFA Super Cup": ("UEFA Super Cup", "Europe/Paris"), "{y} Copa América": ("Copa América", "UTC"),
    **{f"{{y}} FIFA Women's World Cup Group {group}": ("Women's World Cup", "UTC") for group in "ABCDEFGH"},
    **{f"{{year}} FIFA World Cup {part}": ("World Cup", "UTC") for year in ("2030",) for part in ("knockout stage", *(f"Group {group}" for group in "ABCDEFGHIJKL"))},
    **{f"UEFA Euro {year} {part}": (name, "Europe/Paris") for year in ("2028", "2032") for part, name in (
        ("knockout stage", "Euro"), *((f"Group {group}", "Euro") for group in "ABCDEF"), *((f"qualifying Group {group}", "Euro Qualifiers") for group in "ABCDEFGHIJKL"))},
    **{f"2030 FIFA World Cup qualification – UEFA Group {group}": ("World Cup Qualifiers", "Europe/Paris") for group in "ABCDEFGHIJKL"},
}


def tournaments(year):
    titles = {key.replace("{s}", f"{year}–{(year + 1) % 100:02}").replace("{y}", str(year + 1)).replace("{year}", "2030"): value for key, value in TOURNAMENTS.items()}
    names, rows = list(titles), []
    for at in range(0, len(names), 50):  # Wikipedia answers at most 50 titles at once and leaves out pages nobody has written yet.
        for title, text in pages("en", titles="|".join(names[at:at + 50])).items():
            name, zone = titles[title]
            rows += [row for box in templates(text, r"football ?box(?: collapsible)?")
                     if (row := entry(day(box.get("date", "")), box.get("time", ""), zone, box.get("team1", ""), box.get("team2", ""), name))]
    return rows


CUPS = {"Coupe de France": "Coupe de France", "Taça de Portugal": "Taça de Portugal", "Taça da Liga": "Taça da Liga", "Turkish Super Cup": "Süper Kupa",
        "Supercoppa Italiana": "Supercoppa Italiana", "Trophée des Champions": "Trophée des Champions", "FA Community Shield": "Community Shield",
        "Saudi Pro League": "Saudi Pro League", "Competitions / Pro League": "Saudi Pro League", "Saudi Super Cup": "Saudi Super Cup", "AFC Champions League Elite": "AFC Champions League",
        "Scottish Premiership": "Scottish Premiership", "Scottish Cup": "Scottish Cup", "Scottish League Cup": "Scottish League Cup",
        "Belgian Pro League": "Belgian Pro League", "Austrian Football Bundesliga": "Bundesliga Österreich", "Austrian Bundesliga": "Bundesliga Österreich", "Competitions / Bundesliga": "Bundesliga Österreich",
        "Swiss Super League": "Swiss Super League", "Super League Greece": "Super League Greece"}


def cups(pages_rows, club_rows):
    """Cups from their own pages, and smaller competitions as the clubs list them. Both clubs of a tie often
    have a page, so equal pairs are joined."""
    ties = {}
    rows = pages_rows + [{**row, "competition": name} for row in club_rows for name in [next((name for key, name in CUPS.items() if key in row["competition"]), None)] if name]
    for row in rows:
        if re.search(r"\b(TB[ACD]|winners?|losers?|runners?-up|to be|match \d+|play-off|group [a-l]|path|\d(?:st|nd|rd|th))\b|[/?]| or ", row["home"] + " " + row["away"], re.I):
            continue
        mark = [frozenset(set(words(row[side])) - COMMON or set(words(row[side]))) for side in ("home", "away")]
        for known in ties:
            if known[0] == row["competition"] and abs(known[3] - row["start"]) < 4 * 86400 and known[1] & mark[0] and known[2] & mark[1]:
                ties[known].append(row)
                break
        else:
            ties[(row["competition"], *mark, row["start"])] = [row]
    return [agree(found, True)[0] for found in ties.values()]
