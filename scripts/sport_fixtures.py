"""Build the small public match plan the sports page compares with the viewer's own channels.

    python scripts/sport_fixtures.py OUTPUT.json

Runs on GitHub every few hours, so every source is asked once for everybody. Sources:
OpenLigaDB (ODbL 1.0), openfootball (CC0), sporting-events.org (free with attribution).
sport_rights.json names the channels that usually carry a competition, by country (as of 12/2026,
from public reports on the season's rights). It fills the gap where a provider has no TV guide.
A source that fails keeps its previous entries when OUTPUT.json already exists.
"""
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

# Channels repeat football for months. Only the whole season shows that a match belongs to another day.
AHEAD = {"football": 330 * 86400}
BEHIND = {"football": 330 * 86400}
SOON, RECENT = 15 * 86400, 4 * 86400
RIGHTS = Path(__file__).with_name("sport_rights.json")
LIGA = {"bl1": "Bundesliga", "bl2": "2. Bundesliga", "bl3": "3. Liga", "dfb": "DFB-Pokal",
        "pl": "Premier League", "ere": "Eredivisie", "ucl": "Champions League", "uel2026": "Europa League", "uecl2026": "Conference League"}
# Its dates are often only the weekend of the round, so OpenLigaDB is used wherever it has the league.
OPEN = {"en.2": ("Championship", "Europe/London"),
        "es.1": ("La Liga", "Europe/Madrid"), "it.1": ("Serie A", "Europe/Rome"),
        "fr.1": ("Ligue 1", "Europe/Paris"),
        "pt.1": ("Primeira Liga", "Europe/Lisbon")}

# openfootball writes registered names. Viewers and guides use the short ones.
SHORT = {"Athletic Club": "Athletic Bilbao", "Club Atlético de Madrid": "Atlético Madrid",
         "Rayo Vallecano de Madrid": "Rayo Vallecano", "RCD Espanyol de Barcelona": "Espanyol",
         "RC Celta de Vigo": "Celta Vigo", "Real Racing Club de Santander": "Racing Santander",
         "Real Betis Balompié": "Real Betis", "Real Sociedad de Fútbol": "Real Sociedad",
         "RC Deportivo La Coruña": "Deportivo La Coruña", "FC Internazionale Milano": "Inter Mailand",
         "AC Milan": "AC Mailand", "Racing Club de Lens": "Lens", "Olympique Lyonnais": "Lyon",
         "Olympique de Marseille": "Marseille", "RC Strasbourg Alsace": "Strasbourg", "Paris FC": "Paris FC",
         "Stade Rennais FC 1901": "Rennes", "Stade Brestois 29": "Brest", "Lille OSC": "Lille",
         "AS Monaco FC": "AS Monaco", "ES Troyes AC": "Troyes", "AS Roma": "AS Roma", "FC Porto": "FC Porto",
         "FC Barcelona": "FC Barcelona", "Sporting Clube de Portugal": "Sporting CP",
         "Sporting Clube de Braga": "Braga", "Sport Lisboa e Benfica": "Benfica",
         "Atiker Konyaspor": "Konyaspor", "Aytemiz Alanyaspor": "Alanyaspor", "Çaykur Rizespor": "Rizespor", "BB Erzurumspor": "Erzurumspor",
         "Kasimpasa": "Kasımpaşa", "Gençlerbirligi": "Gençlerbirliği", "İstanbul Başakşehir": "Başakşehir", "Amed": "Amedspor", "Çorum": "Çorumspor"}


def short(name):
    if name in SHORT:
        return SHORT[name]
    bare = re.sub(r"\bF\.C\.|\b(AFC|FC|CF|CFC|BC|SSC|SS|ACF|US|UD|CD|CA|Calcio|1[89]\d\d)\b|'\d\d\b", " ", name)
    return " ".join(bare.split()) or name


def get(url, read=json.load):
    request = urllib.request.Request(url, headers={"User-Agent": "sport-fixtures/1", "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=40) as response:
        return read(response)


def season(now):
    date = datetime.fromtimestamp(now, timezone.utc)
    return date.year if date.month >= 7 else date.year - 1


def stamp(text, zone=None):
    moment = datetime.fromisoformat(text.replace("Z", ""))
    return int(moment.replace(tzinfo=ZoneInfo(zone) if zone else timezone.utc).timestamp())


def game(source, sport, start, home="", away="", competition="", title=""):
    entry = {"source": source, "sport": sport, "start": start, "home": home.strip(), "away": away.strip(),
             "competition": competition, "title": title.strip()}
    return {key: value for key, value in entry.items() if value}


def open_liga(data, name):
    return [game("openligadb", "football", stamp(row["matchDateTimeUTC"]),
                 *(short(row[side]["teamName"]) if name == "Premier League" else row[side]["teamName"] for side in ("team1", "team2")), name) for row in data if row.get("matchDateTimeUTC")]


def open_football(data, name, zone):
    # Without a time the date is provisional too. "day" tells the apps to say so.
    # Saturday at three is what England writes until television has chosen its matches.
    def open_time(row):
        return not row.get("time") or zone == "Europe/London" and row["time"] == "15:00" and datetime.fromisoformat(row["date"]).weekday() == 5
    return [{**game("openfootball", "football", stamp(f"{row['date']}T{(row.get('time') or '12:00')[:5]}", zone),
                    short(row["team1"]), short(row["team2"]), name), **({"day": True} if open_time(row) else {})}
            for row in data["matches"]]


def football_txt(text, name, zone):
    """Football.TXT: a date line, then matches with an optional time that holds for the next lines too."""
    rows, date, clock, year = [], None, None, None
    for line in text.splitlines():
        if found := re.match(r"\s*[A-Z][a-z]{2} ([A-Z][a-z]{2}) (\d+)(?: (\d{4}))?\s*$", line):
            month = datetime.strptime(found[1], "%b").month
            if found[3]:
                year = int(found[3])
            elif date and month < date[1]:
                year += 1
            date, clock = (year, month, int(found[2])), None
        elif found := re.match(r"\s+(?:(\d\d?):(\d\d)\s+)?(\S.*?)\s+(?:v|\d+-\d+(?: \(\d+-\d+\))?)\s{2,}(\S.*?)\s*$", line):
            if date:
                clock = f"{int(found[1]):02}:{found[2]}" if found[1] else clock
                rows.append({"date": "%d-%02d-%02d" % date, "time": clock, "team1": found[3], "team2": found[4]})
    return open_football({"matches": rows}, name, zone)


def events(data, sport, competition=""):
    # Its football kick-off times are placeholders, so only the NBA and UFC lists are used.
    return [game("sporting-events", sport, stamp(f"{row['date_utc']}T{row['time_utc']}"), row["home_team"],
                 row["away_team"], competition, "" if row["home_team"] else row["fixture"]) for row in data["events"]
            if row.get("time_utc") and row.get("status") == "scheduled"]


def sources(now):
    year = season(now)
    for key, name in LIGA.items():
        key = key.replace("2026", str(year))
        yield f"liga:{key}", lambda key=key, name=name: open_liga(get(f"https://api.openligadb.de/getmatchdata/{key}/{year}"), name)
    folder = f"{year}-{(year + 1) % 100:02}"
    for key, (name, zone) in OPEN.items():
        yield f"open:{key}", lambda key=key, name=name, zone=zone: open_football(
            get(f"https://raw.githubusercontent.com/openfootball/football.json/master/{folder}/{key}.json"), name, zone)
    yield "open:tr.1", lambda: football_txt(
        get(f"https://raw.githubusercontent.com/openfootball/europe/master/turkey/{folder}_tr1.txt", lambda answer: answer.read().decode("utf-8")), "Süper Lig", "Europe/Istanbul")
    yield "events:basketball", lambda: events(get("https://sporting-events.org/data/nba.json"), "basketball", "NBA")
    yield "events:mma", lambda: events(get("https://sporting-events.org/data/mma.json"), "mma")


def build(now, previous):
    parts, failed = {}, []
    for key, load in sources(now):
        try:
            parts[key] = load()
        except Exception as error:  # One broken source must not take the others down.
            failed.append(key)
            print(f"{key}: {type(error).__name__} {error}", file=sys.stderr)
            parts[key] = previous.get(key, [])
        parts[key] = sorted((entry for entry in parts[key] if now - BEHIND.get(entry["sport"], RECENT) < entry["start"] < now + AHEAD.get(entry["sport"], SOON)),
                            key=lambda entry: entry["start"])
    return parts, failed


def main():
    target = Path(sys.argv[1])
    previous = json.loads(target.read_text(encoding="utf-8")).get("parts", {}) if target.exists() else {}
    now = int(time.time())
    parts, failed = build(now, previous)
    if len(failed) == len(parts):
        raise SystemExit("No source answered")
    target.write_text(json.dumps({
        "version": 1, "generated": now,
        "licence": "OpenLigaDB: ODbL 1.0, openligadb.de · openfootball: CC0 · sporting-events.org: attribution",
        "rights": json.loads(RIGHTS.read_text(encoding="utf-8")), "parts": parts}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({key: len(value) for key, value in parts.items()}, target.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
