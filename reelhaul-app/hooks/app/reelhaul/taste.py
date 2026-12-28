"""What kind of film everything is, for the rows on the pages, and where the face is on its poster.

A film is looked up once, slowly and one after the other, and then never again. The face is found by
an Apple TV or a Mac that shows the poster: this machine only remembers three numbers, so it never
gets warm from it.
"""
import os
import re
import threading
import time
import traceback

from . import catalog, posters, stage
from .net import Problem
from .state import load_once, lock, save

FILE = "taste.json"
EVERY = float(os.environ.get("TASTE_SECONDS", "8"))  # between two titles
_AGAIN = 6 * 3600   # until a title nobody knew is asked for again
_MOST = 20000
# older screens sent this width when there was no face, only a place where the eye goes first
_EYE = .45
KINDS = {  # the first word that fits is enough
    "Action": r"action|adventure|superhero|martial|spy|espionage|heist|war|western|disaster"
              r"|swashbuckler|thriller",
    "Comedy": r"comed(?:y|ies)|sitcom|parody|satir\w*|spoof|mockumentary|slapstick",
    "Drama": r"drama|melodrama|romance|romantic|biograph\w*|biopic|histor\w*|legal|medical|music\w*"
             r"|sports?|mystery|crime|coming-of-age|period",
    "Scary": r"horror|slasher|supernatural|ghost|zombie|vampire|monster|psychological",
    "Fantasy": r"fantasy|fairy|animated|animation|anime|magic\w*",
    "Science fiction": r"science[ -]fiction|sci-?fi|cyberpunk|dystopian|space opera|superhero",
}
_known = {}
_ready = threading.Event()


def _load():
    load_once(FILE, _known, _ready)


def name_of(kind, title, year=""):
    return "%s:%s%s" % (kind, title, ":" + str(year or "") if kind == "movie" else "")


def kinds_of(words):
    """["Action", "Comedy"] out of the words of an encyclopedia."""
    return [kind for kind, fits in KINDS.items() if re.search(r"(?i)\b(?:%s)\b" % fits, words)]


def _said(story):
    """"... is a 1988 American action film directed by": what stands right before the word film is
    its kind.
    """
    found = re.search(
        r"(?i)\b(?:is|was) an? ([^.]{0,160}?)\b(?:film|movie|special|short)\b", story or ""
    )
    return found[1] if found else ""


def _titles():
    """Every film and show there is, once, with one key to ask about it."""
    found = {}
    for row in catalog.at_home() + catalog.away():
        if row["kind"] in ("movie", "tv") and not row.get("extra") and row.get("title"):
            found.setdefault(
                name_of(row["kind"], row["title"], row.get("year")),
                row.get("key") or "local:" + row["file"],
            )
    return found


def _next():
    """Learns about one title. False when there is nothing left to learn now."""
    _load()
    for name, key in _titles().items():
        known = _known.get(name, {})
        if known.get("kinds") or time.time() - known.get("at", 0) < _AGAIN:
            continue
        if time.time() < posters._quiet[0]:
            return False  # Wikipedia asked for a pause
        told = stage.about(key)
        kinds = (
            kinds_of(", ".join(told["genres"]))
            or (kinds_of(_said(told["story"])) if name.startswith("movie:") else [])
        )
        if not kinds and time.time() < posters._quiet[0]:
            return False  # it was not nobody who knew: nobody could be asked
        _keep(name, kinds=kinds, at=int(time.time()))
        return True
    return False


def _keep(name, **new):
    _load()
    with lock:
        if name not in _known and len(_known) >= _MOST:
            del _known[next(iter(_known))]
        _known[name] = dict(_known.get(name, {}), **new)
        save(FILE, _known)


def worker():
    while True:
        time.sleep(EVERY)
        try:
            if not _next():
                time.sleep(15 * EVERY)
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
            time.sleep(15 * EVERY)


def for_screens():
    """{"kinds": {"movie:Some Film:1982": ["Action"]}, "faces": {the same name: [middle, from the
    top, width]}}. "sharp": those with the best poster there is, which has an address of its own.
    "again": those where nobody looked at it yet, and "was": where their face was on the one before.
    """
    _load()
    with lock:
        return {
            "kinds": {name: each["kinds"] for name, each in _known.items() if each.get("kinds")},
            "faces": {
                name: each["face"]
                for name, each in _known.items()
                if each.get("face") and each["face"][2] != _EYE
            },
            "sharp": [name for name, each in _known.items() if each.get("sharp")],
            "again": [name for name, each in _known.items() if each.get("again")],
            "was": {
                name: each["was"]
                for name, each in _known.items()
                if each.get("again") and each.get("was")
            },
        }


def face(body):
    """A screen found the face on a poster. All parts of the picture, from 0 to 1."""
    kind, title, at = body.get("kind"), body.get("title"), body.get("face")
    fine = (
        kind in ("movie", "tv")
        and isinstance(title, str)
        and 0 < len(title) <= 200
        and isinstance(at, list)
        and len(at) == 3
        and all(type(each) in (int, float) and 0 <= each <= 1 for each in at)
        and at[2] >= .05
    )
    name = name_of(kind, title, body.get("year")) if fine else ""
    if not fine or name not in _titles():
        raise Problem("Bad request")
    _keep(name, face=[round(each, 3) for each in at], again=False)


def new_poster(name):
    """It has another poster now, so a screen looks for the face again. Mostly it is the same one,
    only sharper. Until somebody has looked, the face is where it was.
    """
    _load()
    _keep(name, sharp=True, again=True, face=None, was=_known.get(name, {}).get("face"))


def looked(name):
    """A screen looked at the new poster and found nobody."""
    _load()
    if _known.get(name, {}).get("again"):
        _keep(name, again=False)
