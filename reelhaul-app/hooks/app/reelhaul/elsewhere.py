"""Places in films and shows that were watched elsewhere, in Put.io's own apps or in Emby. They come
with what both are asked anyway. What happened last with a film counts, wherever that was.
"""
import os
import subprocess
import threading
import time
import traceback
from calendar import timegm

from . import catalog, emby, library
from .net import Problem
from .state import config, load, lock, save, videos

_LEAST = 30  # seconds. Whoever saw less only had a look
_DONE = 0.92  # past this part of it, it counts as watched
_measuring = threading.Lock()
_silent = set()  # what did not say how long it is. Nobody asks it again before the next start
listed = [0]  # when Put.io was last asked what it holds


def moment(written):
    """The seconds of a date such as 2026-12-26T20:11:05.0000000Z. 0 when it is none."""
    try:
        return timegm(time.strptime(str(written)[:19].replace(" ", "T"), "%Y-%m-%dT%H:%M:%S"))
    except ValueError:
        return 0


def gather(places):
    """Bring the saved places up to date with both."""
    _from_putio(places)
    _from_emby(places)


def _when(places, key):
    """When something last happened with it here."""
    place = places.get(key)
    return max(
        place[2] if isinstance(place, list) and len(place) > 2 else 0,
        places.get("_seen", {}).get(key, 0),
    )


def _put(places, key, seconds, length, when):
    """It was left at this second. With `seconds` None, it was watched to the end."""
    seen = places.setdefault("_seen", {})
    if seconds is None or length and seconds > length * _DONE:
        places.pop(key, None)
        seen[key] = when
    else:
        seen.pop(key, None)
        places[key] = [round(seconds), round(length), round(when)]


# ---------- Put.io ----------
def _from_putio(places):
    """Put.io tells the second and not the day, so only a second that changed is news. A 1 means
    that it was watched to the end, and a 0 that it begins again.
    """
    rows = {row["key"]: row for row in list(videos.values()) if "start" in row}
    if not rows:
        return
    known, looked = places.get("_putio") or ({}, 0)
    # what is not in the list any more is forgotten, and comes back as something new
    starts = {key: start for key, start in known.items() if key in rows}
    same = {}
    for key, who in places.get("_who", {}).items():
        same.setdefault((who[0], who[1], *who[3:]), []).append((who[2], key))
    for key, row in rows.items():
        if row.get("kind") in ("movie", "tv") and not row.get("extra"):
            who = _who(row)
            alike = same.get((who[0], who[1], *who[3:]), ()) if who else ()
            # one of the two names may not tell the year
            twins = {each for year, each in alike if not year or not who[2] or year == who[2]}
            _take(places, row, known.get(key), looked, {key, *twins})
            starts[key] = row["start"]
            if who and _when(places, key):
                places.setdefault("_who", {})[key] = who
    if starts != known or listed[0] > looked:
        places["_putio"] = [starts, max(listed[0], looked)]


def _take(places, row, old, looked, twins):
    """One file on Put.io. `twins` are the names under which this film has a place here, such as its
    copy on the disk.
    """
    start, here = row["start"], max(_when(places, key) for key in twins)
    if start == (old or 0):
        return
    if not start:
        # it was put back there, and nobody watched it here since
        for key in twins:
            if isinstance(places.get(key), list) and places[key][0] == old:
                del places[key]
        return
    # a file nobody knew yet does not say when it was watched. What is known here is better
    if old is None and here or 1 < start < _LEAST:
        return
    # watched here too since the last look: nobody knows which was first, so the furthest counts
    if here > looked and old is not None and start != 1:
        spots = [places[key] for key in twins if isinstance(places.get(key), list)]
        if not spots or start <= max(spot[0] for spot in spots):
            return
    # news has the time of this look: anything later would hide the news of the next one
    when = listed[0] or round(time.time())
    if old is None:
        when = moment(row.get("touched") or row["created"])
    lengths = [places[key][1] for key in twins if isinstance(places.get(key), list)]
    _put(places, row["key"], None if start == 1 else start, max(lengths, default=0), when)


def _who(row):
    from . import watch
    return watch._who(row)


def measure():
    """Put.io does not tell how long a film is. The few that were left half-way are asked once, one
    after the other, and never while somebody watches.
    """
    if _measuring.acquire(blocking=False):
        threading.Thread(target=_measure, daemon=True).start()


def _measure():
    from . import shelf, watch
    try:
        for card in shelf.continuing():
            key = card["key"]
            if not card["at"] or card["duration"] or key in _silent:
                continue
            if watch.busy() or not watch.ready():
                return
            try:
                length = _length(key)
            except (Problem, OSError, subprocess.SubprocessError):
                length = 0
            if not length:
                _silent.add(key)
                continue
            with lock:
                places = load("watching.json")
                place = places.get(key)
                # a very old place is only a second
                place = place if isinstance(place, list) else [place or 0, 0, 0]
                if place[0] and not place[1]:
                    _put(places, key, place[0], length, place[2])
                    save("watching.json", places)
    except Exception:  # an extra may never stop the app
        traceback.print_exc()
    finally:
        _measuring.release()


def _length(key):
    from . import preview, watch
    if key.startswith("putio:"):
        return watch._inspect(watch._away(key)[0]["url"])["duration"]
    known = preview.minutes(key[6:]) * 60
    return known or watch._inspect(os.path.join(library.ROOT, key[6:]))["duration"]


# ---------- Emby ----------
def _from_emby(places):
    if not config["emby_key"] or not (emby.halfway or emby.finished):
        return
    for row in catalog.at_home():
        if row.get("kind") not in ("movie", "tv") or row.get("extra"):
            continue
        key, end = "local:" + row["file"], emby._end(row["file"])
        seconds, length, left = emby.halfway.get(end, (0, 0, 0))
        done = emby.finished.get(end, 0)
        if max(left, done) <= _when(places, key):
            continue
        if done > left:
            _put(places, key, None, 0, done)
        elif seconds >= _LEAST:
            _put(places, key, seconds, length, left)
