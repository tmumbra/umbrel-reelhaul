"""Learns where the tune of a series begins and ends, so one press goes over it.

A film that says it itself, in its chapters, is believed at once. For the rest, Reelhaul listens to
a few minutes of every episode and compares
them, see tunes.py. An Umbrel does this at night, one episode at a time, and only while it is cool.
Somebody who already watches does
not wait for the night: then only this episode and the ones beside it are looked at, which takes
about a second.
"""
import hashlib
import os
import re
import subprocess
import threading
import time
import traceback

from . import calm, catalog, library, paths, tunes, watch
from .names import VIDEO, ext_of, norm
from .state import load, lock, save

HEAD, TAIL = 600, 420   # seconds that are listened to, at the beginning and at the end
BESIDE = 3              # episodes that one is compared with
NIGHT = range(2, 7)     # the hours for an Umbrel
FILE = "tunes.json"
_REST = 4               # seconds between two episodes, so nothing ever gets warm
# file -> {"at": when it was changed, "head", "tail": numbers as text, "skip": [...] or None}
_known = {}
_ready = threading.Event()
_turn = threading.Lock()  # one at a time
_wanted = set()


def _load():
    if not _ready.is_set():
        with lock:
            if not _ready.is_set():
                _known.update(load(FILE))
                _ready.set()


def _changed(file):
    try:
        return int(os.path.getmtime(os.path.join(library.ROOT, file)))
    except OSError:
        return 0


def chapters(said):
    """What a film says about itself: its chapters, as ffmpeg writes them down."""
    found = []
    for begin, end, name in re.findall(
        r"Chapter #\d+:\d+: start (-?\d+(?:\.\d+)?), end (\d+(?:\.\d+)?)[ \t]*(?:\n\s+Metadata:\s*\n\s+title\s+: ([^\n]*))?",
        said,
    ):
        name = name.strip().lower()
        what = (
            "recap"
            if re.search(r"\brecap\b|previously", name)
            else "tune"
            if re.search(r"\bintro\b|\bopening\b|title sequence|main title|\bop\b", name)
            else "end"
            if re.search(r"\bcredits\b|\bending\b|\boutro\b|\bed\b", name)
            else ""
        )
        begin, end = max(0, float(begin)), float(end)
        if what and "opening credits" in name:
            what = "tune"
        if what and 5 <= end - begin <= (900 if what == "end" else 300):
            found.append({"what": what, "from": round(begin, 1), "to": round(end, 1)})
    return found


def _season(file, rows):
    """The episodes of the same season, the nearest first."""
    mine = next((row for row in rows if row["file"] == file), None)
    if not mine:
        return []
    same = [
        row
        for row in rows
        if row["file"] != file
        and row["season"] == mine["season"]
        and norm(row["title"]) == norm(mine["title"])
        and row["episode"] != mine["episode"]
    ]
    return [
        row["file"] for row in sorted(same, key=lambda row: abs(row["episode"] - mine["episode"]))
    ]


def _episodes():
    return [
        row
        for row in catalog.at_home()
        if row["kind"] == "tv"
        and row["episode"]
        and not row["extra"]
        and not row.get("worse")
        and ext_of(row["file"]) in VIDEO
    ]


def _pack(sound):
    return b"".join(number.to_bytes(4, "little") for number in sound)


def _place(file):
    return os.path.join(
        watch.STATE_DIR,
        "tunes",
        hashlib.sha256(("%s|%d" % (file, _changed(file))).encode()).hexdigest()[:20],
    )


def _heard(file):
    """(the beginning, the end, where the end begins), from the last time or by listening now."""
    place = _place(file)
    try:
        with open(place, "rb") as f:
            data = f.read()
        begins, size = int.from_bytes(data[:4], "little") / 10, int.from_bytes(data[4:8], "little")
        both = [int.from_bytes(data[i:i + 4], "little") for i in range(8, len(data), 4)]
        return both[:size], both[size:], begins
    except OSError:
        pass
    path = os.path.join(library.ROOT, file)
    long = watch._inspect(path)["duration"]
    if long < 300:
        return [], [], 0
    head, tail = min(HEAD, long * .45), min(TAIL, long * .3)
    begins = round(long - tail - 3, 1)
    first, last = tunes.listen(watch.FFMPEG, path, 0, head), tunes.listen(
        watch.FFMPEG, path, begins, tail
    )
    os.makedirs(os.path.dirname(place), exist_ok=True)
    with open(place + ".new", "wb") as f:
        f.write(
            int(begins * 10).to_bytes(4, "little")
            + len(first).to_bytes(4, "little")
            + _pack(first)
            + _pack(last)
        )
    os.replace(place + ".new", place)
    return first, last, begins


def _best(runs):
    """What most neighbours agree about: [(begin, end)] of one neighbour each, the longest that is
    confirmed, or simply the longest.
    """
    if not runs:
        return None
    def friends(run):
        return sum(abs(run[0] - other[0]) < 40 and abs(run[1] - other[1]) < 40 for other in runs)
    return max(runs, key=lambda run: (friends(run), run[1] - run[0]))


def learn(file, beside=None, seasons=None):
    """Listens to this episode and the ones beside it, and remembers what can be skipped."""
    _load()
    with _turn:
        near = beside if beside is not None else _season(file, seasons or _episodes())[:BESIDE]
        found, known = [], _known.get(file, {})
        if known.get("at") == _changed(file) and known.get("near", 0) >= len(near):
            return known["skip"]
        head, tail, begins = _heard(file)
        openings, endings = [], []
        for other in near:
            their_head, their_tail, _ = _heard(other)
            openings += tunes.shared(head, their_head)[:1] if head and their_head else []
            endings += tunes.shared(tail, their_tail)[:1] if tail and their_tail else []
        opening, ending = _best(openings), _best(endings)
        if opening:
            found.append(
                {
                    "what": "tune",
                    "from": round(max(0, opening[0] / 10), 1),
                    "to": round(opening[1] / 10 - .4, 1),
                }
            )
        if ending:
            found.append(
                {
                    "what": "end",
                    "from": round(begins + ending[0] / 10, 1),
                    "to": round(begins + ending[1] / 10, 1),
                }
            )
        with lock:
            _known[file] = {"at": _changed(file), "near": len(near), "skip": found}
            save(FILE, _known)
        return found


def skip(key, said=()):
    """[{"what", "from", "to"}] for the player. What the film says itself comes first."""
    _load()
    found = {
        part["what"]: part
        for part in (_known.get(key[6:], {}).get("skip") or [] if key.startswith("local:") else [])
    }
    found.update({part["what"]: part for part in said})
    return sorted(found.values(), key=lambda part: part["from"])


def soon(key):
    """Somebody watches this episode now. If nobody listened to it yet, that happens quietly, a
    moment after the film began.
    """
    _load()
    file = key[6:]
    if (
        not key.startswith("local:")
        or not watch.ready()
        or file in _wanted
        or _known.get(file, {}).get("at") == _changed(file)
    ):
        return
    rows = _episodes()
    near = _season(file, rows)[:BESIDE - 1]
    if not near:
        return
    _wanted.add(file)

    def listen():
        try:
            time.sleep(12)
            if calm.warm() is None or calm.warm() < 75:
                learn(file, near)
        except Exception:  # an extra may never stop a film
            traceback.print_exc()
        finally:
            _wanted.discard(file)
    threading.Thread(target=listen, daemon=True).start()


def _next():
    """The next episode nobody listened to: the newest first. A season grows, so one that had fewer
    neighbours is looked at again.
    """
    rows = sorted(_episodes(), key=lambda row: str(row["created"]), reverse=True)
    for row in rows:
        near = len(_season(row["file"], rows)[:BESIDE])
        known = _known.get(row["file"], {})
        if near and (known.get("at") != _changed(row["file"]) or known.get("near", 0) < near):
            return row["file"], rows
    return None, rows


def _forget(rows):
    here = {row["file"] for row in rows}
    gone = [file for file in _known if file not in here]
    if gone and here:
        with lock:
            for file in gone:
                del _known[file]
            save(FILE, _known)
    folder = os.path.join(watch.STATE_DIR, "tunes")
    names = {os.path.basename(_place(file)) for file in here}
    for name in os.listdir(folder) if here and os.path.isdir(folder) else []:
        if name not in names:
            os.remove(os.path.join(folder, name))


def worker():
    time.sleep(90)
    _load()
    while True:
        pause = 600
        try:
            if (
                watch.ready()
                and not library.problem()
                and (paths.ON_MAC or time.localtime().tm_hour in NIGHT)
                and calm.rested()
                and not watch.busy()
            ):
                file, rows = _next()
                if file:
                    pause = _REST
                    try:
                        learn(file, seasons=rows)
                    except (OSError, subprocess.SubprocessError, watch.Problem):
                        with lock:  # a file that cannot be read is not asked again and again
                            _known[file] = {"at": _changed(file), "near": BESIDE, "skip": []}
                            save(FILE, _known)
                else:
                    _forget(rows)
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        time.sleep(pause)
