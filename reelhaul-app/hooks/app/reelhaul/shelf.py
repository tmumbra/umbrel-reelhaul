"""The extras of the Overview: what to watch next, what comes soon, what is missing from a film
series,
what could go when the disk fills up, and copies of the same film. Nothing here deletes or downloads
by itself:
each list ends in a button the user presses.
"""
import functools
import json
import os
import re
import shutil
import threading
import time
import traceback
import urllib.parse
import urllib.request

from . import catalog, cleanup, emby, library, missing, titles, watch
from .names import movie_key, norm
from .net import Problem
from .state import config, load, lock, save, wishes

# a disk is nearly full below 8 percent or 20 GB, whichever is less
_LOW_SHARE, _LOW_BYTES = 0.08, 20e9
_SETS = "sets.json"
_sets = {}  # movie key -> {"at", "series", "films": [[title, year]]}
_wake = threading.Event()
_failed = {}  # movie key -> when Wikidata could not be asked about it
_sorted, _sorting = {}, threading.Lock()  # the families, and the films they were made from


# ---------- continue watching ----------
def continuing():
    """Half-watched films and episodes, and the next episode of a show that is being watched. Newest
    first, at most 7 films and 7 shows, so that many films never push a show away.
    A title is here once, for what happened last with it. What somebody let go stays away until it
    is watched again.
    """
    rows = {
        key: row
        for key, row in catalog.by_key().items()
        if row["kind"] in ("movie", "tv") and not row["extra"]
    }
    places = load("watching.json")
    seen = places.get("_seen", {})
    events = [(when, key) for key, when in seen.items() if key in rows and key not in places]
    for key, place in places.items():
        if key in rows:
            events.append((_when(place), key))
    shows, called = {}, {}
    for key, row in rows.items():
        if row["kind"] == "tv":
            if row["title"] not in called:
                called[row["title"]] = norm(row["title"])
            shows.setdefault(called[row["title"]], []).append((key, row))
    gone, done, cards = load("letgo.json"), set(), []
    for when, key in sorted(events, key=lambda event: -event[0]):
        row = rows[key]
        name = row["kind"], norm(row["title"]), row.get("year") if row["kind"] == "movie" else ""
        if name in done:
            continue
        done.add(name)
        if when <= gone.get("%s:%s" % (row["kind"], row["title"]), -1):
            continue
        if key in places:
            cards.append(_card(key, row, places[key]))
        elif row["kind"] == "tv":
            after = [
                pair
                for pair in shows[name[1]]
                if _number(pair[1]) > _number(row) and pair[0] not in seen
            ]
            if after:
                key, row = min(after, key=lambda pair: _number(pair[1]))
                cards.append(dict(_card(key, row, places.get(key, 0)), next=True))
                continue
            # the last one is seen, but somebody else is still in the middle of an earlier one
            left = [pair for pair in shows[name[1]] if pair[0] in places]
            if left:
                key, row = max(left, key=lambda pair: _when(places[pair[0]]))
                cards.append(_card(key, row, places[key]))
    movies, shows = (
        [card for card in cards if card["kind"] == kind][:7] for kind in ("movie", "tv")
    )
    return [card for card in cards if card in movies or card in shows]


def _when(place):
    return place[2] if isinstance(place, list) else 0


def _number(row):
    return row["season"], row["episode"]


def _card(key, row, place):
    seconds, duration = place[:2] if isinstance(place, list) else (place, 0)
    return {"key": key, "title": row["title"], "year": row.get("year", ""), "kind": row["kind"],
            "season": row["season"], "episode": row["episode"], "at": seconds, "duration": duration}


# ---------- for later ----------
def rainy():
    """What somebody keeps for later, the newest first: "movie:Some Film". Every screen shows it."""
    known = load("later.json")
    return known.get("list", [])


def keep(name, on):
    if (
        not isinstance(name, str)
        or not name.startswith(("movie:", "tv:"))
        or len(name) > 300
        or on not in (True, False)
    ):
        raise Problem("Bad request")
    with lock:
        save(
            "later.json",
            {"list": ([name] if on else []) + [each for each in rainy() if each != name][:299]},
        )


def let_go(name, on):
    """Takes a film or a show out of the unfinished ones, or puts it back. Nothing is deleted, and
    its place is kept.
    """
    if (
        not isinstance(name, str)
        or not name.startswith(("movie:", "tv:"))
        or len(name) > 300
        or on not in (True, False)
    ):
        raise Problem("Bad request")
    with lock:
        gone = load("letgo.json")
        gone.pop(name, None)
        if on:
            gone[name] = round(time.time())
        for old in list(gone)[:-500]:
            del gone[old]
        save("letgo.json", gone)


def for_screens():
    """What a page needs to show where everybody is."""
    places, seen = watch.places()
    return {"continuing": continuing(), "places": places, "seen": seen, "list": rainy()}


# ---------- the calendar ----------
def calendar():
    """Everything that has a date: new episodes of shows on the disk or followed, and scheduled
    films.
    """
    now = time.time()
    days = []
    for title, episodes in missing.upcoming().items():
        for season, number, aired in episodes:
            if now - 86400 < aired:
                days.append(
                    {
                        "date": aired,
                        "title": title,
                        "kind": "tv",
                        "what": "Season %d, Episode %d" % (season, number),
                        "followed": _followed(title),
                    }
                )
    with lock:
        followed = [
            wish["title"]
            for wish in wishes.values()
            if wish["kind"] == "tv" and not wish.get("only")
        ]
        films = [
            (wish["title"], wish["year"]) for wish in wishes.values() if wish["kind"] == "movie"
        ]
    known = {norm(day["title"]) for day in days}
    for title in followed:
        if norm(title) in known:
            continue
        try:
            show = titles.show(title)
        except Problem:
            continue
        for season in show["seasons"]:
            for episode in season["episodes"]:
                if not episode["out"] and now < episode["date"]:
                    days.append(
                        {
                            "date": episode["date"],
                            "title": show["title"],
                            "kind": "tv",
                            "followed": True,
                            "what": "Season %d, Episode %d" % (
                                season["season"], episode["episode"]
                            ),
                        }
                    )
    for title, year in films:
        try:
            film = titles.film(title, year)
        except Problem:
            continue
        if film and not film["out"]:
            days.append(
                {
                    "date": film["date"],
                    "title": film["title"],
                    "kind": "movie",
                    "what": "In cinemas",
                    "followed": True,
                }
            )
    return _together(sorted(days, key=lambda day: (day["date"], day["title"])))


def _together(days):
    """Episodes of one show on one day are one line: a whole season often comes at once."""
    merged = []
    for day in days:
        last = merged[-1] if merged else None
        same = (
            last
            and last["kind"] == "tv" == day["kind"]
            and last["title"] == day["title"]
            and abs(last["date"] - day["date"]) < 86400
        )
        if same and last["what"].split(",")[0] == day["what"].split(",")[0]:
            season, first = last["what"].split(", Episode")[0], last.setdefault(
                "first", last["what"].split("Episode ")[-1].split(" ")[0]
            )
            last["what"] = (
                "%s, Episodes %s to %s" % (season, first, day["what"].split("Episode ")[-1])
            )
        else:
            merged.append(dict(day))
    for day in merged:
        day.pop("first", None)
    return merged


def _followed(title):
    with lock:
        return any(
            wish["kind"] == "tv" and norm(wish["title"]) == norm(title) and not wish.get("only")
            for wish in wishes.values()
        )


# ---------- space ----------
def space():
    """When the disk is nearly full: what was watched, biggest first, so the user can choose what
    goes.
    """
    if not config.get("space_guard", True) or library.problem():
        return {"low": False}
    usage = shutil.disk_usage(library.ROOT)
    low = usage.free < min(_LOW_BYTES, usage.total * _LOW_SHARE)
    if not low:
        return {"low": False}
    rows = catalog.marked()
    seen = load("watching.json").get("_seen", {})
    watched = [
        {
            "key": "local:" + row["file"],
            "title": row["title"],
            "kind": row["kind"],
            "season": row["season"],
            "episode": row["episode"],
            "size": _size(row["file"]),
            "who": row["watched"] or ["Reelhaul"],
        }
        for row in rows
        if row["kind"] in ("movie", "tv")
        and not row["extra"]
        and (row["watched"] or "local:" + row["file"] in seen)
    ]
    watched.sort(key=lambda row: -row["size"])
    return {"low": True, "free": usage.free, "total": usage.total, "watched": watched[:30]}


def _size(relative):
    try:
        return os.path.getsize(os.path.join(library.ROOT, relative))
    except OSError:
        return 0


# ---------- copies ----------
def copies():
    """Films and episodes that are on the disk twice: the better copy, and the ones that could go.
    """
    rows = catalog.marked()
    groups = {}
    for same in cleanup._copies(rows):
        best = next((row for row in same if not row["worse"]), None)
        if best:
            groups[best["file"]] = {
                "title": best["title"],
                "kind": best["kind"],
                "season": best["season"],
                "episode": best["episode"],
                "keep": {
                    "key": "local:" + best["file"],
                    "name": best["name"],
                    "size": _size(best["file"]),
                },
                "go": [
                    {"key": "local:" + row["file"], "name": row["name"], "size": _size(row["file"])}
                    for row in same
                    if row["worse"]
                ],
            }
    return sorted(groups.values(), key=lambda group: group["title"].lower())


# ---------- complete the set ----------
def sets():
    """Film series with a part missing: {series, have, missing: [{title, year}]}."""
    films = [
        row for row in catalog.at_home() if row["kind"] == "movie" and not row["extra"]
    ]
    keys = {movie_key("%s (%s)" % (row["title"], row["year"])) for row in films}
    # a film may be dated a year earlier or later elsewhere
    have = {
        (norm(row["title"]), int(row["year"]) + step)
        for row in films
        if str(row["year"]).isdigit()
        for step in (-1, 0, 1)
    }
    with lock:
        waited = {norm(wish["title"]) for wish in wishes.values() if wish["kind"] == "movie"}
        known = {
            key: dict(value) for key, value in _sets.items() if key in keys and value.get("series")
        }
    found = {}
    for value in known.values():
        if value["series"] in found:
            continue
        gone = [
            {"title": title, "year": year}
            for title, year in value["films"]
            if year
            and (norm(title), int(year)) not in have
            and norm(title) not in waited
            and int(year) <= time.gmtime().tm_year
        ]
        if gone and len(gone) < len(value["films"]):
            found[value["series"]] = {
                "series": value["series"], "have": len(value["films"]) - len(gone), "missing": gone
            }
    return sorted(found.values(), key=lambda each: each["series"].lower())


_LITTLE = set(
    "a an the of and or in on to for with at from my your his her our their i you we it is no not one two three part day days night last first man men girl boy "
    "big little new old once upon time how what who when all good bad american love story der die das le la les de".split()
)
_KIND_OF_SET = re.compile(
    r"(?i)[ :-]*\b(?:(?:original|prequel|sequel) )?(?:film|movie)?s? ?(?:trilogy|tetralogy|pentalogy|hexalogy|series|saga|franchise|films|movies|collection|duology)\b.*$"
)
_NUMBER = re.compile(
    r"(?i)[ :-]+(?:(?:part|chapter|episode|vol(?:ume)?)[ .]*)?(?:\d{1,2}|[ivx]{1,4}|one|two|three|four|five)(?=$|[ :-])"
)


def families():
    """{"movie:Some Saga 2:1999": "Some Saga"}: films that belong together, when two or more of them
    are here. One poster stands for all of them. It is only worked out again when something changed,
    and once when many screens ask at the same moment.
    """
    films = {
        "movie:%s:%s" % (row["title"], row.get("year") or ""): (row["title"], row.get("year") or "")
        for row in catalog.at_home() + catalog.away()
        if row["kind"] == "movie" and not row.get("extra")
    }
    with _sorting:
        with lock:
            known = {
                key: (each.get("series", ""), each.get("alone")) for key, each in _sets.items()
            }
        if _sorted.get("from") != (films, known):
            _sorted.update({"from": (films, known), "families": _families(films, known)})
        return _sorted["families"]


def _families(films, known):
    """Wikidata knows it best. Where it does not know a film, or puts it elsewhere, the names tell:
    "Some Saga" and "Some Saga 2", or "Some Long Saga The Start" and "Some Long Saga The End".
    """
    groups = {}  # its name in one word -> {"called", "films", "sure": Wikidata says so}
    alone, own = set(), set()
    for name, (title, year) in films.items():
        series, no_series = known.get(movie_key("%s (%s)" % (title, year)), ("", False))
        called = _KIND_OF_SET.sub("", series)
        words = _words(called)
        if no_series:
            alone.add(name)
        if words:
            group = groups.setdefault(_joined(words), {"called": called, "films": set()})
            group.update(sure=True)
            group["films"].add(name)
            if _joined(words) in _begins(title):
                own.add(name)  # the series has the name of the film
    for key in [key for key, group in groups.items() if len(group["films"]) < 2]:
        if not groups[key]["films"] <= own:
            del groups[key]
    placed = {name for group in groups.values() for name in group["films"]}
    for name, stem in _stems(films, placed, alone).items():
        group = groups.setdefault(
            _joined(_words(stem)), {"called": stem, "films": set(), "sure": False}
        )
        group["films"].add(name)
    # "Some Saga and the Long End" and its second part belong to "Some Saga"
    for key in sorted(groups, key=len):
        group = groups[key]
        for begin in _begins(group["called"])[:-1]:
            wide = groups.get(begin)
            if (
                wide
                and _tells(wide["called"])
                and (wide["sure"] or not group["sure"] or len(wide["films"]) > 1)
            ):
                wide["films"] |= groups.pop(key)["films"]
                break
    # and so does "Some Saga With a Vengeance"
    home = {name: key for key, group in groups.items() for name in group["films"]}
    for name, (title, _) in films.items():
        for begin in _begins(title):
            group = groups.get(begin)
            if not group or home.get(name) == begin:
                continue
            if (
                name not in own and _tells(group["called"])
                or name not in home
                and name not in alone
                and len(group["films"]) > 1
                and len(group["called"].split()) > 1
            ):
                if name in home:
                    groups[home[name]]["films"].discard(name)
                group["films"].add(name)
                break
    return {
        name: group["called"]
        for group in groups.values()
        for name in group["films"]
        if len(group["films"]) > 1
    }


@functools.lru_cache(4096)
def _words(title):
    """((word, whether it says something), ...), without the article in front. "Spider-Man" is two
    words that both do.
    """
    found = []
    for chunk in re.split(r"[\s:]+", title.replace("&", "and")):
        parts = [part for part in map(norm, re.split("[-\u2013]", chunk)) if part]
        tells = [part not in _LITTLE for part in parts]
        found += [(part, any(tells)) for part in parts]
    return tuple(found[len(found) > 1 and found[0][0] in ("the", "a", "an"):])


def _joined(words):
    return "".join(word for word, _ in words)


def _begins(title):
    """The beginnings of a title, each in one word: "some", "somelong", "somelongsaga"."""
    words = _words(title)
    return [_joined(words[:end]) for end in range(1, len(words) + 1)]


def _tells(called):
    """One word that many films begin with is no family."""
    return sum(tells for _, tells in _words(called)) > 1


def _stems(films, placed, alone):
    """{film: what its title shares with another one}. Of a film that is `alone`, because Wikidata
    knows it and no series of it, only a number or a film nobody knows says otherwise.
    """
    numbers, shared, found = {}, {}, {}
    for name, (title, _) in films.items():
        bare = _NUMBER.split(title, 1)[0].strip()
        numbers.setdefault(_joined(_words(bare)), {}).setdefault(norm(title), bare != title)
        for begin in _begins(title):
            whole, open_to = shared.setdefault(begin, (set(), set()))
            whole.add(_joined(_words(title)))
            if name not in alone and name not in placed:
                open_to.add(_joined(_words(title)))
    for name, (title, _) in films.items():
        if name in placed:
            continue
        bare = _NUMBER.split(title, 1)[0].strip()
        same = numbers[_joined(_words(bare))]
        if bare and len(same) > 1 and (bare != title or any(same.values())):
            found[name] = bare
            continue
        words = _words(title)
        for end in range(len(words), 0, -1):
            others = shared[_joined(words[:end])][name in alone] - {_joined(words)}
            if others:
                while end and not words[end - 1][1]:
                    end -= 1
                if sum(tells for _, tells in words[:end]) > 1:
                    found[name] = _beginning(title, end)
                break
    return found


def _beginning(title, end):
    """The first words of a title as they are written, the article in front not counted."""
    title = title.replace(":", " ")
    return next(
        re.sub(r"\s+", " ", title[:at.start()]).strip(" -\u2013")
        for at in re.finditer(r"[\s\u2013-]+|$", title)
        if len(_words(title[:at.start()])) >= end
    )


def worker():
    """Looks up one film a minute in Wikidata, so the series are known without a rush. A film is
    asked again after 30 days.
    """
    _sets.update(load(_SETS))
    while True:
        _wake.wait(60)
        _wake.clear()
        try:
            _look_one()
        except Exception:  # an extra may never stop the app
            traceback.print_exc()


def _look_one():
    for row in catalog.at_home() + catalog.away():
        if row["kind"] != "movie" or row.get("extra") or not row.get("year"):
            continue
        key = movie_key("%s (%s)" % (row["title"], row["year"]))
        now = time.time()
        if (
            now - _sets.get(key, {}).get("at", 0) < 30 * 86400
            or now - _failed.get(key, 0) < 3600
        ):
            continue
        try:
            found = _series_of(row["title"], row["year"])
        except (Problem, OSError):
            _failed[key] = now  # no connection, or only not for this one: the others go first
            return
        except Exception:  # an answer nobody understands
            traceback.print_exc()
            found = None
        series, films = found or ("", [])
        with lock:
            _sets[key] = {
                "at": now, "series": series, "films": films, "alone": bool(found) and not series
            }
            save(_SETS, _sets)
        return


def _series_of(title, year):
    """("Series name", [[title, year], ...]) of the series this film is part of, ("", []) when it is
    part of none, or None when nobody knows.
    """
    film = titles.film_entity(title, year)
    if not film:
        return None
    series = [titles._value(claim).get("id") for claim in film.get("claims", {}).get("P179", [])]
    if not series:
        return "", []
    if not series[0]:
        return None
    whole = titles.entities([series[0]]).get(series[0], {})
    parts = [titles._value(claim).get("id") for claim in whole.get("claims", {}).get("P527", [])]
    films = []
    for part_id, part in titles.entities([part for part in parts if part][:30]).items():
        dates = sorted(
            date
            for date in (titles._date(claim) for claim in part.get("claims", {}).get("P577", []))
            if date
        )
        name = titles.label(part)
        if name and dates:
            films.append([name, str(time.gmtime(dates[0]).tm_year)])
    name = titles.label(whole)
    return (name, sorted(films, key=lambda each: each[1])) if name and len(films) > 1 else None


def complete(series):
    """Schedule every missing film of one series."""
    found = next((each for each in sets() if each["series"] == series), None)
    if not found:
        raise Problem("Nothing is missing from this series")
    from . import schedule
    return schedule.add_list(
        [
            {"title": film["title"], "year": film["year"], "kind": "movie"}
            for film in found["missing"]
        ]
    )


# ---------- watched in both places ----------
def tell_emby(key):
    """A film watched to the end in Reelhaul counts as played in Emby too, when Emby has one user.
    """
    if not config["emby_key"]:
        return
    threading.Thread(target=_tell_emby, args=(key,), daemon=True).start()


def _tell_emby(key):
    try:
        item = emby.find(key[6:])
        users = json.loads(emby.call("GET", "/Users"))
        users = users if isinstance(users, list) else users.get("Items", [])
        if item and len(users) == 1:
            emby.call(
                "POST",
                "/Users/%s/PlayedItems/%s" % (
                    urllib.parse.quote(str(users[0]["Id"])), urllib.parse.quote(item["id"])
                ),
            )
    except (Problem, ValueError, KeyError, TypeError, OSError):
        pass  # the user can still mark it in Emby
