"""Finds a title in the user's sources, and turns many messy names into a short, clean list."""
import hashlib
import itertools
import os
import re
import threading
import time

from . import downloads, finder, home, library, worth
from .identify import agree
from .names import PLAIN, QUALITIES, is_filmed, norm, seasons_of, spaced, title_of
from .net import Problem
from .state import config, load, lock, save, save_config

_SMALLEST_VIDEO = 50 * 1000 ** 2  # anything smaller is not the film it claims to be
_TITLES, _VERSIONS = 20, 12
_LIST_AGE = 86400
_SOON = 30  # minutes. The sharpest version that is home by then is the one to take
_SOON_MANY = 240  # a whole season may take longer
_CROWD = 10  # so many people fill the whole line
_HURRY = 2  # seconds
# right after a start, Prowlarr fetches its newest list
_SETTLE = float(os.environ.get("SOURCES_SETTLE_SECONDS", "20"))

_offers = {}  # id -> one result, for as long as the page may ask for it
_hunts = {}   # number -> (what was asked, its search), the last few
_numbers = itertools.count(1)
_asking = threading.Lock()
_renewing = threading.Lock()


# ---------- sources ----------
def sources():
    """Every source the user can choose from. The kept list is shown at once, and a newer one is
    fetched behind it.
    """
    kept = load("sources.json")
    if not kept.get("all"):  # the first time, or a list of an older version
        return _fetch()
    _keep_fresh(kept)
    return kept["all"]


def _keep_fresh(kept):
    if time.time() - kept.get("at", 0) > _LIST_AGE:
        threading.Thread(target=_renew, daemon=True).start()


def _renew():
    if _renewing.acquire(blocking=False):
        try:
            finder.wait_until_ready()
            time.sleep(_SETTLE)
            _fetch()
        except Problem:
            pass  # the kept list still works
        finally:
            _renewing.release()


def _fetch():
    finder.wait_until_ready()
    found = finder.known_sources()
    if not found:
        raise Problem("The list of sources is not ready yet. Try again in a minute.")
    save("sources.json", {"at": time.time(), "all": found})
    return found


def choose(ids):
    """Search these sources from now on. Returns the names of those that did not answer and are left
    out.
    """
    names = {source["id"]: source["name"] for source in sources() if not source["account"]}
    names = dict(config["sources"], **names)  # one that is gone from the list may stay
    if (
        not isinstance(ids, list)
        or not all(isinstance(each, str) and each in names for each in ids)
    ):
        raise Problem("Unknown source")
    wanted = {each: names[each] for each in ids}
    if wanted:
        finder.wait_until_ready()
    failed = finder.use(wanted) if wanted else []
    if wanted:
        finder.wake()  # the next search follows soon
    with lock:
        before = config["sources"]
        config["sources"] = {each: name for each, name in wanted.items() if name not in failed}
        try:
            save_config()
        except Problem:
            config["sources"] = before
            raise
    return failed


# ---------- searching ----------
def find(query):
    """The titles that all sources together have."""
    return arrange(query, _hunt(query).wait().result()[0])


def look(query, enough):
    """(titles, names of the sources without an answer). Once `enough(titles)` is true, a slow
    source gets a few seconds and no more.
    """
    hunt = _hunt(query).wait(known=0).wait(seconds=_HURRY)
    titles = arrange(query, hunt.result()[0])
    if enough(titles):
        return titles, []
    found, silent, _ = hunt.wait().result()
    return arrange(query, found), silent


def start(query):
    """What the first source with results has. `more` brings the rest."""
    number = next(_numbers)
    query = spaced(str(query or ""))[:200]
    _hunts[number] = query, _hunt(query).wait(known=0)
    while len(_hunts) > 5:
        del _hunts[next(iter(_hunts))]
    return _shown(number)


def more(number, known):
    """Waits until there is more than the `known` number of results, or until every source is done.
    """
    if not isinstance(number, int) or number not in _hunts or not isinstance(known, int):
        raise Problem("This list is old. Search again.")
    _hunts[number][1].wait(known)
    return _shown(number)


def _shown(number):
    query, hunt = _hunts[number]
    releases, silent, busy = hunt.result()
    return {
        "id": number,
        "known": len(releases),
        "titles": arrange(query, releases),
        "silent": silent,
        "busy": busy,
        "resting": getattr(hunt, "resting", []),
    }


def _hunt(query):
    query = spaced(str(query or ""))[:200]
    if len(norm(query)) < 2:
        raise Problem("Type a title first")
    if not config["sources"]:
        raise Problem("Choose your sources in Settings first")
    _keep_fresh(load("sources.json"))  # the helper is awake anyway
    with _asking:  # one start at a time, so no source is added twice
        finder.wait_until_ready()
        finder.use(config["sources"])
        return finder.Hunt(query)


def link(offer_id):
    """(magnet link, kind) of one result."""
    offer = _offers.get(str(offer_id))
    if not offer:
        raise Problem("This list is old. Search again.")
    finder.wait_until_ready()
    return finder.magnet(offer["release"]), offer["kind"]


def offer(offer_id):
    found = _offers.get(str(offer_id))
    if not found:
        raise Problem("This list is old. Search again.")
    return found


def wanted(found):
    """What was asked for, so another version can be looked for when this one never comes."""
    what = found["what"]
    pairs = (
        [[what["season"], what["episode"]]]
        if found["kind"] == "tv" and what.get("season") and what.get("episode")
        else []
    )
    return {"title": what["shown"], "kind": found["kind"], "year": what["year"], "episodes": pairs}


def identity(offer_id):
    """The identity of the download behind one result, or None if the list is old."""
    offer = _offers.get(offer_id)
    return str(offer["release"].get("infoHash") or "").lower() if offer else None


def arrange(query, releases):
    """One entry for each movie or show, with its seasons and episodes, and the best version first.
    """
    wanted = home.guess(query)
    words = set(_words(wanted["title"]))
    offers = [
        offer
        for offer in map(_offer, releases)
        if offer and words <= set(_words(offer["release"]["title"]))
    ]
    agree([offer["what"] for offer in offers])
    _fill_years(offers)
    titles = {}
    for offer in offers:
        what = offer["what"]
        titles.setdefault(
            (offer["kind"], norm(what["shown"]), what["year"] if offer["kind"] == "movie" else ""),
            [],
        ).append(offer)
    found = [_title(same, wanted) for same in titles.values()]
    found.sort(key=lambda title: (_distance(title, query, wanted), -title.pop("seeds")))
    _remember(offers)
    return found[:_TITLES]


def _fill_years(offers):
    """A film without a year is the one with the same name, unless two films share that name."""
    films, years = [offer["what"] for offer in offers if offer["kind"] == "movie"], {}
    for what in films:
        if what["year"]:
            years.setdefault(norm(what["shown"]), set()).add(what["year"])
    for what in films:
        known = years.get(norm(what["shown"]), ())
        if not what["year"] and len(known) == 1:
            what["year"] = next(iter(known))


def _distance(title, query, wanted):
    """0 for exactly what was typed. "Example Film 2049" is a title, and "Example Film 1982" a title
    with its year.
    """
    name = norm(title["title"])
    return (
        0
        if norm(query) in (name, name + title["year"])
        else 1
        if name == norm(wanted["title"])
        else 2
    )


def _words(text):
    return [norm(word) for word in re.split(r"[\W_]+", text.lower().replace("'", "")) if norm(word)]


def _offer(release):
    """One result, understood. None for what nobody can or should download."""
    name, size, seeds = release.get("title") or "", release.get("size") or 0, release.get("seeders")
    if not name or seeds == 0 or release.get("protocol", "torrent") != "torrent":
        return None
    says = {
        finder.MEDIA.get(category["id"] // 1000) for category in release.get("categories") or []
    } - {None}
    kind, what = _understand(name, says)
    if kind in ("movie", "tv") and 0 < size < _SMALLEST_VIDEO:
        return None
    quality = worth.grade(name, kind)
    if quality is None:
        return None
    part, label = _part(name, what) if kind == "tv" else ((0, 0, 0), "")
    identity = str(release.get("infoHash") or release.get("guid") or name).lower()
    return {
        "id": hashlib.sha256(identity.encode()).hexdigest()[:16],
        "release": release,
        "kind": kind,
        "what": what,
        "part": part,
        "label": label,
        "quality": quality,
        "filmed": is_filmed(name),
        "seeds": seeds or 1,
        "size": size,
    }


def _understand(name, says):
    """(kind, what it is). An episode number in the name is stronger than what the source says."""
    what = home.guess(name)
    kind = home.kind_of(name, what)
    if kind != "tv" and len(says) == 1:
        kind = next(iter(says))
    if kind in PLAIN:
        return kind, dict(what, kind=kind, title=title_of(name), year="", season=0, episode=0)
    if kind == "tv" and what["kind"] != "tv":  # "Some Show Complete Series"
        what = dict(
            library.identify_files([{"name": "S01E01.mkv", "path": [name]}], "home")[0],
            season=0,
            episode=0,
        )
    return kind, what


def _part(name, what):
    """(order, label) of what one result holds of a show."""
    first, last = seasons_of(name)
    if what["episode"]:
        return (
            (2, what["season"], what["episode"]),
            "Season %d, Episode %d" % (what["season"], what["episode"]),
        )
    if last > first:
        return (0, first, last), "Seasons %d to %d" % (first, last)
    return ((1, first, 0), "Season %d" % first) if first else ((0, 0, 0), "All seasons")


def _rank(offer):
    """Lower is better: a proper copy, that will arrive, in the quality the user likes, from many
    people.
    """
    try:
        steps = QUALITIES.index(offer["quality"]) - QUALITIES.index(config["quality"])
    except ValueError:
        steps = 9
    return (
        offer["filmed"], offer["seeds"] < 3, abs(steps) + (.5 if steps < 0 else 0), -offer["seeds"]
    )


def _title(offers, wanted):
    what, parts = offers[0]["what"], {}
    for offer in offers:
        parts.setdefault(offer["part"], []).append(offer)
    chosen = _asked_for(parts, wanted) or parts
    return {
        "title": what["shown"],
        "year": what["year"],
        "kind": offers[0]["kind"],
        "seeds": sum(offer["seeds"] for offer in offers),
        "parts": [
            {
                "label": same[0]["label"],
                "season": same[0]["what"]["season"],
                "episode": same[0]["what"]["episode"],
                "until": seasons_of(same[0]["release"]["title"])[1],
                "have": _have(same[0]),
                **_versions(same)
            }
            for _, same in sorted(chosen.items())
        ],
    }


def _asked_for(parts, wanted):
    """Only the season or episode the user typed, and what contains it."""
    season, number = wanted["season"], wanted["episode"]
    if not season:
        return {}
    return {
        part: offers
        for part, offers in parts.items()
        if part == (2, season, number)
        or part[:2] == (1, season)
        or (part[0] == 2 and part[1] == season and not number)
    }


def _have(offer):
    what = offer["what"]
    if offer["kind"] == "movie":
        return norm(what["title"]) + what["year"] in library.found["movies"]
    return (
        bool(what["episode"])
        and (norm(what["title"]), what["season"], what["episode"]) in library.found["episodes"]
    )


def _minutes(offer, pace):
    """How long it takes to come home. Few people who share it are slower than the line."""
    return max(1, round(offer["size"] / (pace * min(1, offer["seeds"] / _CROWD)) / 60))


def _best(offers, pace, room):
    """The sharpest version that is home soon, and of equal ones the fastest. When none is, the
    fastest of all.
    """
    offers = [offer for offer in offers if offer["size"] and offer["size"] < room]
    offers = [offer for offer in offers if offer["seeds"] > 2] or offers
    if not offers:
        return None
    many = offers[0]["kind"] == "tv" and not offers[0]["what"]["episode"]
    soon = [offer for offer in offers if _minutes(offer, pace) <= (_SOON_MANY if many else _SOON)]
    return (
        min(
            soon,
            key=lambda offer: (worth.step(offer["quality"], offer["kind"]), _minutes(offer, pace)),
        )
        if soon
        else min(offers, key=lambda offer: _minutes(offer, pace))
    )


def _versions(offers):
    """The versions, the one to take, and how long each takes if the speed of this house is known.
    """
    seen, room, (pace, sure) = {}, downloads.room(), home.pace()
    best = _best(offers, pace, room)
    for offer in sorted(offers, key=_rank):
        seen.setdefault(offer["id"], offer)
    shown = list(seen.values())[:_VERSIONS]
    if best and best not in shown:
        shown[-1] = best
    return {
        "best": best["id"] if best else "",
        "versions": [
            {
                "id": offer["id"],
                "quality": offer["quality"],
                "size": offer["size"],
                "seeds": offer["seeds"],
                "filmed": offer["filmed"],
                "fits": offer["size"] < room,
                "minutes": _minutes(offer, pace) if sure and offer["size"] else 0,
                "source": offer["release"].get("indexer") or "",
            }
            for offer in shown
        ],
    }


def _remember(offers):
    if len(_offers) > 3000:
        _offers.clear()
    _offers.update((offer["id"], offer) for offer in offers)
