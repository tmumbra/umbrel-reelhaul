"""What a show or a film is, before anything is downloaded: the seasons and episodes of a show, from
TVmaze, and when a film comes out, from Wikidata. Neither needs an account. Answers are kept for
a day.
"""
import calendar
import json
import os
import re
import threading
import time
import urllib.parse
import urllib.request

from . import __version__, catalog
from .names import norm, show_name
from .net import NO_ANSWER, Problem, need_https

TVMAZE = os.environ.get("TVMAZE_API", "https://api.tvmaze.com")
WIKIDATA = os.environ.get("WIKIDATA_API", "https://www.wikidata.org/w/api.php")
_DAY = 86400
_kept = {}  # question -> (when, answer)
_lock = threading.Lock()


def show(title):
    """{title, year, status, seasons: [{season, episodes: [{episode, name, date, out, have}], out,
    have}], next}.
    """
    title = str(title or "").strip()
    if len(norm(title)) < 2:
        raise Problem("Type a title first")
    found = _kept_or("show " + norm(title), lambda: _show(title))
    if not found:
        raise Problem("TVmaze does not know this show")
    have = _have(found["title"])
    now = time.time()
    seasons = {}
    for season, number, name, aired in found["episodes"]:
        out = bool(aired) and aired <= now
        seasons.setdefault(season, []).append(
            {
                "episode": number,
                "name": name,
                "date": aired,
                "out": out,
                "have": (season, number) in have,
            }
        )
    listed = [
        {
            "season": season,
            "episodes": episodes,
            "out": sum(e["out"] for e in episodes),
            "have": sum(e["have"] for e in episodes),
            "starts": min((e["date"] for e in episodes if e["date"]), default=0),
        }
        for season, episodes in sorted(seasons.items())
    ]
    upcoming = [e for each in listed for e in each["episodes"] if not e["out"] and e["date"]]
    return {
        "title": found["title"],
        "year": found["year"],
        "status": found["status"],
        "seasons": listed,
        "next": upcoming[0]["date"] if upcoming else 0,
        "following": _following(found["title"]),
    }


def film(title, year=""):
    """{title, year, date, out}: when a film comes out in cinemas, as far as Wikidata knows. Empty
    if it does not.
    """
    title, year = str(title or "").strip(), str(year or "").strip()
    if len(norm(title)) < 2:
        return {}
    return _kept_or("film %s %s" % (norm(title), year), lambda: _film(title, year)) or {}


# ---------- TVmaze ----------
def _show(title):
    name, year = show_name(title)
    same = [
        found["show"]
        for found in _ask(TVMAZE + "/search/shows?" + urllib.parse.urlencode({"q": name}))
    ]
    exact = [
        each
        for each in same
        if norm(each["name"]) in (norm(name), norm(title))
        and (not year or str(each.get("premiered"))[:4] == year)
    ]
    best = (exact or same[:1] or [None])[0]
    if not best:
        return None
    episodes = [
        [each["season"], each["number"], each.get("name") or "", _stamp(each.get("airstamp"))]
        for each in _ask(TVMAZE + "/shows/%d/episodes" % best["id"])
        if each.get("number")
    ]
    return {
        "title": best["name"],
        "year": str(best.get("premiered") or "")[:4],
        "status": best.get("status") or "",
        "episodes": episodes,
    }


def _stamp(text):
    try:
        return calendar.timegm(time.strptime(str(text)[:19], "%Y-%m-%dT%H:%M:%S"))
    except ValueError:
        return 0


def _have(title):
    return {
        (row["season"], number)
        for row in catalog.at_home()
        if row["kind"] == "tv"
        and norm(row["title"]) == norm(title)
        and row["season"]
        and not row["extra"]
        for number in [row["episode"]]
        if number
    }


def _following(title):
    from .state import wishes
    return any(
        wish["kind"] == "tv" and norm(wish["title"]) == norm(title) and not wish.get("only")
        for wish in wishes.values()
    )


# ---------- Wikidata ----------
_PROJECT = "Q18011172"  # a film that is still being made
# film, feature, animated…
_FILM_TYPES = {
    _PROJECT, "Q11424", "Q24869", "Q202866", "Q506240", "Q1054574", "Q229390", "Q130232",
    "Q20650540"
}


def entities(ids):
    """{id: entity} with claims and English labels, from Wikidata."""
    if not ids:
        return {}
    return _ask(
        WIKIDATA
        + "?"
        + urllib.parse.urlencode(
            {
                "action": "wbgetentities",
                "ids": "|".join(ids[:50]),
                "props": "claims|labels",
                "languages": "en|mul",
                "format": "json",
            }
        )
    ).get("entities", {})


def label(entity):
    """The English name, or the one for all languages."""
    labels = entity.get("labels", {})
    return (labels.get("en") or labels.get("mul") or {}).get("value", "")


def _candidates(title):
    found = _ask(
        WIKIDATA
        + "?"
        + urllib.parse.urlencode(
            {
                "action": "wbsearchentities",
                "search": title,
                "language": "en",
                "type": "item",
                "limit": 8,
                "format": "json",
            }
        )
    )
    return [
        each["id"] for each in found.get("search", []) if norm(each.get("label", "")) == norm(title)
    ]


def film_entity(title, year):
    """The Wikidata entity of a film with this title from this year, or None."""
    found = entities(_candidates(title)[:8])
    for entity in found.values():
        claims = entity.get("claims", {})
        if (
            {_value(claim).get("id") for claim in claims.get("P31", [])} & _FILM_TYPES
            and any(
                _date(claim) and time.gmtime(_date(claim)).tm_year == int(year)
                for claim in claims.get("P577", [])
            )
        ):
            return entity
    return None


def _film(title, year):
    ids = _candidates(title)
    if not ids:
        return None
    entities_found = entities(ids[:8])
    films = []
    for each in ids:
        claims = entities_found.get(each, {}).get("claims", {})
        kinds = {_value(claim).get("id") for claim in claims.get("P31", [])}
        if not kinds & _FILM_TYPES:
            continue
        dates = sorted(date for date in (_date(claim) for claim in claims.get("P577", [])) if date)
        if _PROJECT in kinds:  # its dates are plans, and the next one counts
            dates = [date for date in dates if date > time.time()][:1] or dates[-1:]
        if dates and (not year or time.gmtime(dates[0]).tm_year == int(year)):
            films.append((dates[0], _PROJECT in kinds))
    if not films:
        return None
    # of two films with one name, the newer is the one people wait for
    first, planned = max(films) if not year else films[0]
    return {
        "title": title,
        "year": str(time.gmtime(first).tm_year),
        "date": first,
        "out": first <= time.time() and not planned,
    }


def _value(claim):
    return ((claim.get("mainsnak") or {}).get("datavalue") or {}).get("value") or {}


def _date(claim):
    value = _value(claim)
    found = re.match(r"^\+(\d{4})-(\d\d)-(\d\d)", str(value.get("time", "")))
    if not found or value.get("precision", 0) < 11:  # a year alone says too little
        return 0
    return calendar.timegm((int(found[1]), int(found[2]), int(found[3]), 0, 0, 0))


# ---------- the questions ----------
# Wikidata asks every app to say what it is
_AGENT = "Reelhaul/%s (https://github.com/tmumbra/umbrel-reelhaul)" % __version__


def _ask(url):
    need_https(url)
    request = urllib.request.Request(
        url, headers={"User-Agent": _AGENT, "Accept": "application/json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read())
    except (*NO_ANSWER, ValueError):
        raise Problem("TVmaze or Wikidata cannot be reached right now", temporary=True)


def _kept_or(question, ask):
    with _lock:
        kept = _kept.get(question)
    if kept and time.time() - kept[0] < _DAY:
        return kept[1]
    answer = ask()
    with _lock:
        _kept[question] = (time.time(), answer)
        if len(_kept) > 500:
            _kept.pop(next(iter(_kept)))
    return answer

