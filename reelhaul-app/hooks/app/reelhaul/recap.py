"""Where were we? Three short lines about the episodes before the one that comes now, for whoever
was away for a while.

It only tells what is behind you. The episode that comes now is never in it, and a show nobody knows
a story of has no recap.
"""
import re
import time

from . import catalog, stage
from .names import norm
from .state import config, load

AWAY = 7 * 86400     # seconds after which people forget
_FILM = 2 * 86400    # a film that waited this long begins a little earlier
_EARLIER = 40        # seconds
# a full stop that ends no sentence
_NO_END = re.compile(r"\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|Capt|Sgt|Lt|Col|Gen|vs|No|[A-Z])\.$")
_WIDE = 66           # letters that fit on one line of every screen


def earlier(place):
    """The second to go on from. After a few days that is a little before the place where it
    stopped.
    """
    if not isinstance(place, list):
        return place
    old = config["recap"] and len(place) > 2 and time.time() - place[2] > _FILM
    return max(0, place[0] - _EARLIER) if old else place[0]


def short(story):
    """One line out of the story of an episode: its first sentence, or what fits of it."""
    story = re.sub(r"\s+", " ", story).strip()
    ends = next(
        (
            found.end()
            for found in re.finditer(r"[.!?][\"'”’]?(?= |$)", story)
            if not _NO_END.search(story[:found.end()])
        ),
        len(story),
    )
    first = story[:ends]
    if len(first) <= _WIDE:
        return first
    part = first[:_WIDE].rsplit(" ", 1)[0]
    pause = [
        found.start()
        for found in re.finditer(
            r"[,;:] |,? (?:and|but|while|when|after|as|who|which|before|until|because|so) ", part
        )
        if found.start() >= 40
    ]
    return (
        part[:pause[-1]].rstrip(" ,;:") + "…"
        if pause
        else re.sub(
            r"(?: (?:a|an|the|to|of|in|on|at|by|with|for|from|his|her|their|is|and))+$", "", part
        ).rstrip(" ,;:")
        + "…"
    )


def of(key):
    """{"lines": [...]} for the episode that comes next. Empty when it is the first, when nobody was
    away, or when nobody knows.
    """
    nothing = {"lines": []}
    rows = catalog.at_home() + catalog.away()
    now = next((row for row in rows if key in (row.get("key"), "local:" + row["file"])), None)
    if (
        not config["recap"]
        or not now
        or now["kind"] != "tv"
        or not now.get("season")
        or not now.get("episode")
    ):
        return nothing
    mine = [
        row.get("key") or "local:" + row["file"]
        for row in rows
        if row["kind"] == "tv" and norm(row["title"]) == norm(now["title"])
    ]
    places = load("watching.json")
    seen = places.get("_seen", {})
    times = (
        [
            places[each][2]
            for each in mine
            if isinstance(places.get(each), list) and len(places[each]) > 2
        ]
        + [seen[each] for each in mine if isinstance(seen, dict) and each in seen]
    )
    if not times or time.time() - max(times) < AWAY:
        return nothing
    here, stories, told = (now["season"], now["episode"]), [], stage.about(key)
    # it takes the place of the story
    for number, each in told["episodes"].items() if told["story"] else ():
        at = tuple(int(part) for part in number.split("."))
        if (1, 0) < at < here and each["story"]:
            stories.append((at, short(each["story"])))
    return {"lines": [line for _, line in sorted(stories)[-3:]]}
