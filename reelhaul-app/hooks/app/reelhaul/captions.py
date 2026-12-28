"""Missing subtitles, newest videos first. Fetched with the user's own Open Subtitles account when
it is connected in Reelhaul, otherwise found and saved by Emby with the account the user has
there.
"""
import json
import os
import threading
import time
import traceback
import urllib.parse

from . import catalog, emby, library, opensubs, subtitles, watch
from .names import episode, norm, spaced, stem
from .net import Problem
from .state import config, load, lock, save

EVERY = float(os.environ.get("SUBTITLE_SECONDS", "20"))  # one video at a time
_AGAIN = (3600, 86400, 7 * 86400)  # a new film often has no subtitles in its first days
_REST = 6 * 3600  # the account allows only some downloads in a day
_FILE = "subtitles.json"

problem = {"text": "", "until": 0}
_tried = {}  # "language path" -> [how often, when]. A language that is there has None
_wake = threading.Event()


def worker():
    _tried.update(load(_FILE))
    while True:
        _wake.wait(EVERY)
        _wake.clear()
        try:
            if (
                config["subtitles"]
                and (config["emby_key"] or opensubs.ready())
                and time.time() > problem["until"]
                and not library.problem()
            ):
                _next()
        except Exception:  # an extra may never stop the app
            traceback.print_exc()


def choose(languages):
    if (
        not isinstance(languages, list)
        or any(code not in subtitles.LANGUAGES for code in languages)
        or len(languages) > 5
    ):
        raise Problem("Choose up to five languages")
    with lock:
        before, config["subtitles"] = config["subtitles"], languages
        try:
            save("config.json", config)
        except Problem:
            config["subtitles"] = before
            raise
    problem.update(text="", until=0)
    _wake.set()


def settled(path):
    """True if it has every subtitle, False if there is nothing more to wait for now, and None if
    nobody looked yet.
    """
    looks = [_tried.get(language + " " + path, 0) for language in config["subtitles"]]
    if 0 in looks:
        return False if time.time() < problem["until"] else None
    return not any(looks)


def _next():
    own = opensubs.ready()
    for row in sorted(catalog.at_home(), key=lambda row: row["created"], reverse=True):
        if row["kind"] not in ("movie", "tv") or row["extra"]:
            continue
        known = emby.find(row["file"]) if config["emby_key"] else None
        if not own and not known:
            continue
        for language in config["subtitles"]:
            name = language + " " + row["file"]
            times, last = _tried.get(name, (0, 0)) or (len(_AGAIN) + 1, 0)
            if times > len(_AGAIN) or (times and time.time() - last < _AGAIN[times - 1]):
                continue
            try:
                there = _is_there(row, known and known["id"], language) or (
                    _fetch(row, language) if own else _get(row, known["id"], language))
            except Problem as error:
                problem.update(text=str(error), until=time.time() + (_REST if error.code else 300))
                return
            problem["text"] = ""
            with lock:
                _tried[name] = None if there else [times + 1, time.time()]
                save(_FILE, _tried)
            return


def _is_there(row, item, language):
    """Inside the video, beside it, or where Emby keeps its own."""
    if language in subtitles.beside(os.path.join(library.ROOT, *row["path"]), row["name"]):
        return True
    if not item:
        return _inside(row, language)
    items = json.loads(
        emby.call("GET", "/Items?Fields=MediaStreams&Ids=" + urllib.parse.quote(item))
    )["Items"]
    return any(
        stream.get("Type") == "Subtitle"
        and not stream.get("IsForced")
        and subtitles.code_of(stream.get("Language")) == language
        for each in items
        for stream in each.get("MediaStreams") or []
    )


def _inside(row, language):
    """Without Emby, the film itself says which subtitles it has, where the player can read it."""
    if not watch.ready():
        return False
    try:
        found = watch._inspect(os.path.join(library.ROOT, row["file"]))
    except (Problem, OSError, ValueError):
        return False
    return any(
        stream["language"] == language and "forced" not in stream["rest"]
        for stream in found["text"]
    )


def _fetch(row, language):
    """True if Open Subtitles had one and it is saved beside the video."""
    path = os.path.join(library.ROOT, row["file"])
    if not os.path.isfile(path):
        return False
    saved = opensubs.fetch(row, language, path)
    if saved and config["emby_key"]:
        emby.look_now()  # Emby sees the new file sooner
    return saved


def _get(row, item, language):
    """True if Emby found one that fits and saved it."""
    path = "/Items/%s/RemoteSearch/Subtitles/" % urllib.parse.quote(item)
    offers = [
        offer
        for offer in json.loads(emby.call("GET", path + subtitles.LANGUAGES[language], timeout=60))
        if offer.get("Id") and not offer.get("IsForced") and _fits(offer.get("Name") or "", row)
    ]
    if not offers:
        return False
    words = _words(row["name"])
    best = max(
        offers,
        key=lambda offer: (
            bool(offer.get("IsHashMatch")),
            len(words & _words(offer.get("Name") or "")),
            offer.get("DownloadCount") or 0,
        ),
    )
    try:
        emby.call("POST", path + urllib.parse.quote(best["Id"], safe=""), timeout=60)
    except Problem:
        raise Problem(
            "Emby could not download subtitles. Sign in to Open Subtitles in Emby, or wait until "
            "tomorrow.",
            code=429,
        )
    return True


def _fits(name, row):
    """A subtitle that names another episode is wrong."""
    theirs, mine = episode(name), episode(row["name"])
    return not (theirs and mine) or theirs[1:] == mine[1:]


def _words(name):
    return {norm(word) for word in spaced(stem(name)).split()}
