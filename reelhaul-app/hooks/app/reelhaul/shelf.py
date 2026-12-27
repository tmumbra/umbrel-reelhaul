"""The extras of the Overview: what to watch next, what comes soon, what is missing from a film
series,
what could go when the disk fills up, and copies of the same film. Nothing here deletes or downloads
by itself:
each list ends in a button the user presses.
"""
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


# ---------- continue watching ----------
def continuing():
    """Half-watched films and episodes, and the next episode of a show that is being watched. Newest
    first, at most 7 films and 7 shows, so that many films never push a show away.
    What somebody let go stays away until it is watched again.
    """
    rows = {
        "local:" + row["file"]: row
        for row in catalog.at_home()
        if row["kind"] in ("movie", "tv") and not row["extra"]
    }
    rows.update(
        (row["key"], row)
        for row in catalog.away()
        if row["kind"] in ("movie", "tv") and not row["extra"]
    )
    places = load("watching.json")
    seen = places.get("_seen", {})
    found = []
    for key, place in places.items():
        if key.startswith("_") or key not in rows:
            continue
        seconds, duration, when = place if isinstance(place, list) else (place, 0, 0)
        found.append((when, _card(key, rows[key], seconds, duration)))
    shows, called = {}, {}
    for key, row in rows.items():
        if row["kind"] == "tv":
            if row["title"] not in called:
                called[row["title"]] = norm(row["title"])
            shows.setdefault(called[row["title"]], []).append((key, row))
    showing = {row["title"] for _, row in found if row["kind"] == "tv"}
    for key, when in sorted(seen.items(), key=lambda item: -item[1]):
        row = rows.get(key)
        if not row or row["kind"] != "tv" or row["title"] in showing:
            continue
        showing.add(row["title"])
        after = sorted(
            (
                (other_key, other)
                for other_key, other in shows[called[row["title"]]]
                if (other["season"], other["episode"]) > (row["season"], row["episode"])
                and other_key not in seen
            ),
            key=lambda pair: (pair[1]["season"], pair[1]["episode"]),
        )
        if after:
            found.append((when, dict(_card(*after[0], 0, 0), next=True)))
    gone = load("letgo.json")
    cards = [
        card
        for when, card in sorted(found, key=lambda pair: -pair[0])
        if when > gone.get("%s:%s" % (card["kind"], card["title"]), -1)
    ]
    movies, shows = (
        [card for card in cards if card["kind"] == kind][:7] for kind in ("movie", "tv")
    )
    return [card for card in cards if card in movies or card in shows]


def _card(key, row, seconds, duration):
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
    have = {
        movie_key("%s (%s)" % (row["title"], row["year"]))
        for row in catalog.at_home()
        if row["kind"] == "movie" and not row["extra"]
    }
    with lock:
        waited = {norm(wish["title"]) for wish in wishes.values() if wish["kind"] == "movie"}
        known = {
            key: dict(value) for key, value in _sets.items() if key in have and value.get("series")
        }
    found = {}
    for value in known.values():
        if value["series"] in found:
            continue
        gone = [
            {"title": title, "year": year}
            for title, year in value["films"]
            if movie_key("%s (%s)" % (title, year)) not in have
            and norm(title) not in waited
            and year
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
    are here. One poster stands for all of them.

    Wikidata knows it best. Until it was asked, the names tell: "Some Saga" and "Some Saga 2", or
    "Some Long Saga The Start" and "Some Long Saga The End".
    """
    films = {}
    for row in catalog.at_home() + catalog.away():
        if row["kind"] == "movie" and not row.get("extra"):
            films.setdefault(
                "movie:%s:%s" % (row["title"], row.get("year") or ""),
                (row["title"], movie_key("%s (%s)" % (row["title"], row.get("year") or ""))),
            )
    with lock:
        known = {key: value.get("series", "") for key, value in _sets.items()}
    groups = {}
    for name, (title, key) in films.items():
        if known.get(key):
            groups.setdefault(
                norm(_KIND_OF_SET.sub("", known[key])),
                {"called": _KIND_OF_SET.sub("", known[key]), "films": set()},
            )["films"].add(name)
    for name, (title, key) in films.items():
        for stem in _stems(
            title, [other for each, (other, _) in films.items() if each != name], sure=key in known
        ):
            group = groups.setdefault(norm(stem), {"called": stem, "films": set()})
            if not any(name in other["films"] for other in groups.values()):
                group["films"].add(name)
            break
    groups = {called: group for called, group in groups.items() if len(group["films"]) > 1}
    placed = {name for group in groups.values() for name in group["films"]}
    # "Some Saga With a Vengeance" belongs to "Some Saga" and "Some Saga 2"
    for name, (title, key) in films.items():
        for group in groups.values() if name not in placed and key not in known else ():
            if (
                len(group["called"].split()) > 1
                and title.lower().startswith(group["called"].lower() + " ")
            ):
                group["films"].add(name)
                break
    return {name: group["called"] for group in groups.values() for name in group["films"]}


def _stems(title, others, sure):
    """What this title shares with another one. `sure`: Wikidata was asked and knows no series, so
    only a number counts.
    """
    bare = _NUMBER.split(title, 1)[0].strip()
    for other in others:
        if (
            bare
            and norm(bare) == norm(_NUMBER.split(other, 1)[0])
            and norm(title) != norm(other)
            and (bare != title or _NUMBER.search(other))
        ):
            yield bare
    if sure:
        return
    words = title.replace(":", " ").split()
    best = 0
    for other in others:
        same = 0
        for one, two in zip(words, other.replace(":", " ").split()):
            if norm(one) != norm(two):
                break
            same += 1
        if (
            same < len(words)
            and len(
                [word for word in words[:same] if word.lower() not in _LITTLE and norm(word)]
            ) > 1
        ):
            best = max(best, same)
    while best and words[best - 1].lower() in _LITTLE:
        best -= 1
    if best:
        yield " ".join(words[:best]).strip(" -")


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
        if time.time() - _sets.get(key, {}).get("at", 0) < 30 * 86400:
            continue
        try:
            series, films = _series_of(row["title"], row["year"])
        except (Problem, OSError, ValueError, KeyError):
            return  # no connection: the next look tries again
        with lock:
            _sets[key] = {"at": time.time(), "series": series, "films": films}
            save(_SETS, _sets)
        return


def _series_of(title, year):
    """("Series name", [[title, year], ...]) of the series this film is part of, or ("", [])."""
    film = titles.film_entity(title, year)
    series = (
        [titles._value(claim).get("id") for claim in film.get("claims", {}).get("P179", [])]
        if film
        else []
    )
    if not series or not series[0]:
        return "", []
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
    return (name, sorted(films, key=lambda each: each[1])) if name and len(films) > 1 else ("", [])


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


def seen_anywhere(key):
    """Watched in Reelhaul, or by someone in Emby."""
    return watch.seen(key) or bool(emby.watched_by(key[6:]))
