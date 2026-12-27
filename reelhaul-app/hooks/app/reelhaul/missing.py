"""Compares the shows on the disk with the list of episodes that were on television, from TVmaze
(tvmaze.com).

TVmaze needs no account. It receives nothing but the name of a show.
"""
import calendar
import json
import os
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request

from . import catalog, schedule, search
from .names import episodes_in, norm, show_name
from .net import NO_ANSWER, USER_AGENT, Problem, need_https
from .state import config, home, load, lock, save, view

TVMAZE = os.environ.get("TVMAZE_API", "https://api.tvmaze.com")
PAUSE = float(os.environ.get("TVMAZE_PAUSE_SECONDS", "1"))  # it allows two questions in a second
_AGE = 3 * 86400
_FILE = "episodes.json"

# compared name -> {"at": when it was read, "episodes": [[season, episode, when it was on
# television]]}
_lists = {}
_wake = threading.Event()


def worker():
    _lists.update(load(_FILE))
    while True:
        try:
            if config["missing"]:
                _read_lists()
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        _wake.wait(600)
        _wake.clear()


def look_now():
    _wake.set()


def _read_lists():
    shows = _shows()
    for title in list(shows):
        known = _lists.get(norm(title))
        if known and time.time() - known["at"] < _AGE:
            continue
        try:
            episodes = _episodes_of(title, shows[title])
        except (*NO_ANSWER, ValueError, KeyError, TypeError):
            return  # no connection: the next look tries again
        with lock:
            _lists[norm(title)] = {"at": time.time(), "episodes": episodes}
            save(_FILE, _lists)
            view["version"] += 1
        time.sleep(PAUSE)


def _shows():
    """{title: {(season, episode)}} of what is on the disk."""
    shows = {}
    for row in catalog.at_home():
        if row["kind"] == "tv" and row["season"] and not row["extra"] and not row["ask"]:
            shows.setdefault(row["title"], set()).update(
                (row["season"], number)
                for number in episodes_in(row["name"]) or [row["episode"]]
                if number
            )
    return {title: episodes for title, episodes in shows.items() if episodes}


def _ask(path):
    need_https(TVMAZE)
    request = urllib.request.Request(TVMAZE + path, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.loads(response.read())


def _episodes_of(title, mine):
    """The whole list of the show with exactly this name. Of two with the same name, the one that
    fits the disk better.
    """
    name, year = show_name(title)
    same = [
        found["show"]
        for found in _ask("/search/shows?" + urllib.parse.urlencode({"q": name}))
        if norm(found["show"]["name"]) in (norm(name), norm(title))
        and (not year or str(found["show"].get("premiered"))[:4] == year)
    ]
    best = []
    for show in same[:3]:
        time.sleep(PAUSE)
        episodes = [
            [
                each["season"],
                each["number"],
                calendar.timegm(time.strptime(each["airstamp"][:19], "%Y-%m-%dT%H:%M:%S")),
            ]
            for each in _ask("/shows/%d/episodes" % show["id"])
            if each.get("number") and each.get("airstamp")
        ]
        best = max(
            best,
            episodes,
            key=lambda some: len(mine & {(season, number) for season, number, _ in some}),
        )
    return best


def upcoming():
    """{title: [[season, episode, airtime]]} of episodes of shows on the disk that are not out yet,
    or came out today.
    """
    soon = time.time() - 86400
    found = {}
    for title in _shows():
        episodes = (_lists.get(norm(title)) or {}).get("episodes") or []
        later = [each for each in episodes if each[2] > soon]
        if later:
            found[title] = later
    return found


def for_page():
    """{title: [{"season", "episodes", "whole"}]} of what was on television and is not on the disk.
    """
    if not config["missing"]:
        return {}
    result = {}
    for title, mine in _shows().items():
        listed = _lists.get(norm(title), {}).get("episodes", [])
        known = {(season, number) for season, number, _ in listed}
        # numbered in another way
        odd = {season for season, number in mine if (season, number) not in known}
        gaps = {}
        for season, number, aired in listed:
            if aired < time.time() and (season, number) not in mine and season not in odd:
                gaps.setdefault(season, []).append(number)
        owned = {season for season, _ in mine}
        if gaps:
            result[title] = [
                {"season": season, "episodes": sorted(numbers), "whole": season not in owned}
                for season, numbers in sorted(gaps.items())
            ]
    return result


def find(title, season=None, looks=10):
    """What can be downloaded for the gaps of one show, or of one of its seasons. `looks` is how
    many episodes may be searched one by one.
    """
    gaps = [gap for gap in for_page().get(str(title), []) if season in (None, gap["season"])]
    if not gaps:
        raise Problem("Nothing is missing")
    looks = min(max(looks, 0), 10) if isinstance(looks, int) else 0
    lines = [line for gap in gaps for line in schedule.offers_for(title, gap, looks)]
    coming = {item["magnet"] for item in list(home.values()) if item["state"] != "done"}
    scheduled = schedule.looked_for(title)
    return [
        dict(
            line,
            coming=bool(
                line["version"]
            ) and search.identity(line["version"]["id"]) in coming or all(
                (line["season"], number) in scheduled for number in line["episodes"]
            ),
        )
        for line in lines
    ]
