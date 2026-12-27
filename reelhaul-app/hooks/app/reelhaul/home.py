"""Local: downloads a magnet straight to the disk, sorts the videos, and forgets the magnet."""
import os
import re
import shutil
import threading
import time
import traceback
import urllib.parse
import uuid

from . import arrivals, catalog, downloads, emby, engine, library, news, paths, worth
from .names import (
    KNOWN_JUNK, PLAIN, PROGRAMS, SUBTITLES, VIDEO, episode, ext_of, is_sample, season_of, stem,
    title_of, plain_kind
)
from .net import Problem
from .state import config, home, load, lock, save, save_home

ACTIVE = ("waiting", "downloading")
CHECK_EVERY = float(os.environ.get("HOME_SECONDS", "2"))
# without a byte for this long, nobody shares it
QUIET = float(os.environ.get("HOME_QUIET_SECONDS", "600"))
DAY_LIMIT = 3000  # kilobytes a second, so films keep playing smoothly
# the same folder, as the engine sees it
ENGINE_LIBRARY = os.environ.get("ENGINE_LIBRARY", library.ROOT)
_READ_NAME = re.compile(r"(?i)\b(?:m4b|audio ?books?|unabridged)\b")
_BOOK_NAME = re.compile(r"(?i)\b(?:epub|mobi|azw3|pdf|cbz|cbr|e-?books?|comics?|magazine)\b")
_MUSIC_NAME = re.compile(r"(?i)\b(?:flac|mp3|320 ?kbps|discography|album|soundtrack|ost)\b")
QUALITY_LINES = re.compile(r"(?i)(?:2160|1080|720|480)p")
_IDENTITY = re.compile(r"(?i)^magnet:\?(?:.*&)?xt=urn:btih:([0-9a-f]{40}|[a-z2-7]{32})(?:&|$)")

_wake = threading.Event()
_moved = {}  # id -> when it last got something, or was not looking
_STILL = float(os.environ.get("HOME_STILL_SECONDS", "1800"))
_steady = [0.0]  # bytes a second, without the jumps
_silent_since = [0.0]  # when the engine stopped answering, or 0


class Already(Problem):
    """The same download is on its way."""


# ---------- what the buttons do ----------
def _read(link):
    """(its identity, its name) from a magnet link."""
    link = str(link or "").strip()
    found = _IDENTITY.match(link)
    if not found:
        raise Problem("Paste a link that starts with magnet")
    return (
        found[1].lower(),
        (dict(urllib.parse.parse_qsl(link.partition("?")[2])).get("dn") or "New download")[:300],
    )


def guess(name):
    """What a download is, from its name alone. "Some.Show.S01" holds a whole season."""
    season = season_of(name)
    if not season or episode(name):
        return library.identify_files([{"name": name, "path": []}], "home")[0]
    what = library.identify_files([{"name": "S%02dE01.mkv" % season, "path": [name]}], "home")[0]
    return dict(what, episode=0)


def kind_of(name, what):
    return (
        _READ_NAME.search(name) and "books"
        or _MUSIC_NAME.search(name) and "music"
        or _BOOK_NAME.search(name) and "other"
        or what["kind"]
    )


def preview(link):
    """What a magnet seems to be, before anything is downloaded."""
    name = _read(link)[1]
    what = guess(name)
    details = [
        "Season %d" % what["season"] if what["season"] else "",
        "Episode %d" % what["episode"] if what["episode"] else "",
        what["year"],
        (QUALITY_LINES.search(name) or [""])[0].lower(),
    ]
    kind = kind_of(name, what)
    return {
        "title": title_of(name) if kind in PLAIN else what["title"],
        "details": ", ".join(filter(None, details if kind in ("movie", "tv") else [])),
        "kind": kind,
    }


def add(link, kind="", tried=(), wanted=None):
    """`kind` is the user's choice, or empty to let Reelhaul find out what it is. `tried` holds
    faulty versions of it.
    """
    link = str(link or "").strip()
    if kind not in ("", "movie", "tv", *PLAIN):
        raise Problem("Unknown media type")
    if not config["home_on"]:
        raise Problem("Turn on Local downloads in Settings first")
    identity, name = _read(link)
    refusal = worth.refusal(name, kind or kind_of(name, guess(name)))
    if refusal:
        raise Problem(refusal)
    if identity in tried:
        raise Problem("Only the faulty version is available")
    problem = library.problem()
    if problem:
        raise Problem(problem)
    with lock:
        if any(item["magnet"] == identity and item["state"] != "done" for item in home.values()):
            raise Already("Already in your downloads")
        item = {
            "id": uuid.uuid4().hex,
            "link": link,
            "magnet": identity,
            "engine": "",
            "name": name,
            "state": "waiting",
            "created": time.time(),
            "done": 0,
            "total": 0,
            "speed": 0,
            "error": "",
            "kind": "",
            "chosen": kind,
            "files": [],
            "emby": False,
            "tried": list(tried),
            "wanted": wanted,
        }
        home[item["id"]] = item
        _save_or_undo(lambda: home.pop(item["id"]))
    _wake.set()


def answer(item_id, kind):
    """The user said whether it is a movie or a show."""
    item = home.get(str(item_id))
    if not item or item["state"] != "asking" or kind not in ("movie", "tv"):
        raise Problem("That download has no question")
    _change(item, kind=kind, state="downloading")


def retry(item_id):
    item = home.get(str(item_id))
    if not item or item["state"] != "error":
        raise Problem("That download cannot be tried again right now")
    _change(item, state="waiting", error="")


def pause(item_id):
    item = home.get(str(item_id))
    if not item or item["state"] not in ACTIVE:
        raise Problem("That download cannot be paused right now")
    _change(item, state="paused", speed=0)


def resume(item_id):
    item = home.get(str(item_id))
    if not item or item["state"] != "paused":
        raise Problem("That download is not paused")
    _moved.pop(item["id"], None)
    _change(item, state="waiting")


def remove(item_id):
    """Forget a download. Only its unfinished pieces are deleted, never a saved video."""
    item = home.get(str(item_id))
    if not item or item["state"] == "done":
        raise Problem("That download is already gone")
    with lock:
        home.pop(item["id"])
        _save_or_undo(lambda: home.update({item["id"]: item}))
    shutil.rmtree(_folder(item), ignore_errors=True)
    _wake.set()


def forget_finished():
    """Finished downloads leave the list, and nothing about their magnet is kept. The films stay."""
    with lock:
        finished = [item_id for item_id, item in home.items() if item["state"] == "done"]
        if finished:
            gone = {item_id: home.pop(item_id) for item_id in finished}
            _save_or_undo(lambda: home.update(gone))


def _folder(item):
    return os.path.join(library.ROOT, downloads.INCOMING, "home", item["id"])


def _change(item, **new):
    with lock:
        before = dict(item)
        item.update(new)
        _save_or_undo(lambda: item.update(before))
    _wake.set()


def _save_or_undo(undo):
    try:
        save_home()
    except Problem:
        undo()  # the user sees an error, so nothing may start
        raise


def for_page():
    with lock:
        newest = sorted(home.values(), key=lambda item: -item["created"])
        return [
            dict(
                {k: item[k] for k in ("id", "state", "done", "total", "speed", "error", "emby")},
                quiet=item["state"] in ACTIVE and time.time() - _moved.get(
                    item["id"], time.time()
                ) > QUIET,
                name=title_of(item["name"]),
                folder=_shown_folder(item),
                **_shown_as(item),
                files=[done["path"] for done in item["files"]],
            )
            for item in newest[:50]
        ]


def _shown_as(item):
    """What its poster is looked for with."""
    what = guess(item["name"])
    return {
        "kind": item.get("chosen") or item["kind"] or kind_of(item["name"], what),
        "title": what["title"],
        "year": what["year"],
    }


def _shown_folder(item):
    """Where it is being saved, as far as its name tells."""
    if item["files"]:
        return os.path.dirname(item["files"][0]["path"])
    kind = item.get("chosen") or item["kind"]
    if kind in PLAIN:
        return library.shelf(kind)
    what = guess(item["name"])
    return library.folder_of(dict(what, kind=kind or what["kind"]))


def waiting_for_engine():
    """True if the engine should answer but has not for a while. With a VPN, the VPN is usually the
    reason.
    """
    return bool(_silent_since[0]) and time.time() - _silent_since[0] > 45


# ---------- the worker ----------
def worker():
    engine.prepare(config["vpn_settings"])
    while True:
        try:
            _step()
            _silent_since[0] = 0.0
        except Problem as problem:
            _silent_since[0] = _silent_since[0] or time.time()
            for item in list(home.values()):
                item["speed"] = 0  # nothing moves while the engine is silent
            if not problem.temporary:
                print(problem, flush=True)
        except Exception:  # whatever happens to one download, the others must go on
            traceback.print_exc()
        _wake.wait(CHECK_EVERY)
        _wake.clear()


def _step():
    with lock:
        items = [item for item in home.values() if item["state"] in ACTIVE]
        busy = bool(config["home_on"] and items and not library.problem())
    engine.switch(busy)
    if not busy:
        for item in items:
            item["speed"] = 0
        _moved.clear()
        return
    engine.limit(speed_limit())
    known = engine.downloads()
    _measure(sum(torrent["rateDownload"] for torrent in known.values()))
    wanted = {item["engine"] for item in items}
    waiting = {
        item["engine"] for item in home.values() if item["state"] in ("paused", "asking", "error")
    }
    for identity in known:
        if identity not in wanted | waiting:
            engine.remove(identity)  # the user removed it
        elif identity in waiting:
            engine.pause(identity)
        elif known[identity]["status"] == 0 and known[identity]["leftUntilDone"]:
            engine.resume(identity)
    for item in sorted(items, key=lambda item: item["created"]):
        if _is_stuck(item) and _take_another(item):
            continue
        try:
            _follow(item, known.get(item["engine"]))
        except Problem as problem:
            if problem.temporary:
                raise
            _fail(item, str(problem))


def _is_stuck(item):
    """Nobody shares it: half an hour without a single byte, or three hours in the middle."""
    still = time.time() - _moved.get(item["id"], time.time())
    return bool(item.get("wanted")) and still > (_STILL if not item["done"] else 6 * _STILL)


def _take_another(item):
    """Looks for the next best version by itself, and lets this one go."""
    from . import schedule
    wanted, tried = item["wanted"], [
        each for each in [*item.get("tried", ()), item["magnet"]] if each
    ]
    if (
        not config["sources"]
        or len(tried) > 3
        or not schedule.add_other(
            wanted["title"], wanted["kind"], wanted["year"], wanted["episodes"], tried
        )
    ):
        item["wanted"] = None  # a person should look
        return False
    remove(item["id"])
    news.tell(title_of(item["name"]), "Nobody shares this one. Reelhaul is looking for another")
    return True


def _measure(rate):
    """Remember how fast this house really is: the best steady speed of the last two weeks."""
    _steady[0] += (rate - _steady[0]) * .1  # one lucky second is not a speed
    known = load("pace.json")
    if (
        _steady[0] > 100_000
        and (
            _steady[0] > known.get("home", 0) * 1.05
            or time.time() - known.get("when", 0) > 14 * 86400
        )
    ):
        save("pace.json", dict(known, home=round(_steady[0]), when=time.time()))


def pace():
    """(bytes a second, whether that was measured). The limit from Settings counts too."""
    known, limit = load("pace.json").get("home", 0), speed_limit() * 1000
    return min(known or 5_000_000, limit or 1e12), bool(known)


def speed_limit(hour=None):
    hour = time.localtime().tm_hour if hour is None else hour
    fast = config["home_speed"] == "fast" or (config["home_speed"] == "night" and hour < 7)
    return 0 if fast else DAY_LIMIT


def _fail(item, text):
    with lock:
        item.update(state="error", error=text, speed=0)
        save_home()
    news.tell(title_of(item["name"]), text)


def _follow(item, torrent):
    """Move one download a step further."""
    if not torrent:
        folder = _folder(item)
        os.makedirs(folder, exist_ok=True)
        identity = engine.add(
            item["link"], os.path.join(ENGINE_LIBRARY, os.path.relpath(folder, library.ROOT))
        )
        with lock:
            item.update(engine=identity)
            save_home()
        return
    if torrent["error"] == 3:  # trouble on this side. A silent tracker is not a reason to stop
        raise Problem(torrent["errorString"] or "The download stopped")
    total = torrent["sizeWhenDone"]
    # 4: it is trying. In line behind others does not count
    if torrent["rateDownload"] or torrent["status"] != 4 or item["id"] not in _moved:
        _moved[item["id"]] = time.time()
    item.update(done=total - torrent["leftUntilDone"], total=total, speed=torrent["rateDownload"],
                state="downloading" if torrent["rateDownload"] or item["done"] else "waiting")
    if torrent["metadataPercentComplete"] < 1 or not total:
        return  # it does not know yet what is inside
    item["name"] = torrent["name"]
    if not _plain(torrent["files"]):
        engine.remove(torrent["hashString"])
        raise Problem("Nothing in this download can be saved")
    if torrent["leftUntilDone"]:
        if shutil.disk_usage(library.ROOT).free < torrent["leftUntilDone"] + downloads.SPARE:
            engine.remove(torrent["hashString"])
            raise Problem("Not enough free space on %s" % paths.DISK)
        return
    _finish(item, torrent)


# ---------- sorting ----------
def _finish(item, torrent):
    kind, places = _kind(item, torrent["files"]), None
    if kind in PLAIN:
        videos, others = [], _plain(torrent["files"])
        places = library.plain_destinations([name for name, _ in others], kind, torrent["name"])
    else:
        videos, others = _useful(torrent["files"])
    whats = _identify(videos, torrent["name"])
    if any(what["ask"] for what in whats.values()) and not item["kind"]:
        with lock:
            item.update(state="asking", speed=0)
            save_home()
        return
    whats = _identify(
        videos,
        torrent["name"],
        {what["ask"]: item["kind"] for what in whats.values() if what["ask"]},
    )
    if kind:
        whats = {
            name: dict(what, kind=kind, season=what["season"] or int(kind == "tv"))
            for name, what in whats.items()
        }
    base = os.path.realpath(_folder(item))
    files = [
        {"name": os.path.basename(name), "path": name.split("/")[:-1]}
        for name, _ in videos + others
    ]
    places = (
        places or library.destinations(files, dict(enumerate(whats[name] for name, _ in videos)))
    )
    for (name, size), place in zip(videos + others, places):
        path = os.path.realpath(os.path.join(base, name))
        if not path.startswith(base + os.sep):
            raise Problem("This download has an unsafe file name")
        noted = next((done for done in item["files"] if done["from"] == name), None)
        if noted and not os.path.exists(path):
            continue  # saved before the app was interrupted
        if not os.path.isfile(path) or os.path.getsize(path) != size:
            raise Problem("The download is not complete on the disk")
        if noted:
            _forget_name(os.path.join(library.ROOT, noted["path"]))
        target = os.path.join(library.ROOT, *place)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        library.place(path, target, lambda saved, name=name: _note_file(item, name, saved))
    os.sync()
    shutil.rmtree(base, ignore_errors=True)
    engine.remove(torrent["hashString"])  # only now, with every video in its place
    # before the lock: Emby may take its time, and no screen waits for that
    told = bool(config["emby_key"]) and emby.scan()
    with lock:
        item.update(state="done", speed=0, link="", emby=told)
        save_home()
    library.read()
    catalog.suggest_all()
    arrivals.add(
        item["id"],
        item["name"],
        [file["path"] for file in item["files"]],
        item["magnet"],
        item.get("tried", ()),
    )


def _note_file(item, name, saved):
    """Written down just before the move. Whether it moved, the file itself tells."""
    saved = os.path.relpath(saved, library.ROOT)
    with lock:
        item["files"] = [done for done in item["files"] if done["from"] != name]
        item["files"].append({"from": name, "path": saved})
        save_home()


def _forget_name(path):
    """The app was interrupted before the move: the empty file that kept the name goes."""
    if os.path.isfile(path) and not os.path.getsize(path):
        os.remove(path)


def _identify(videos, download_name, answers=None):
    """What each video is, by its name inside the download."""
    files = [
        {"name": name.split("/")[-1], "path": name.split("/")[:-1] or [stem(download_name)]}
        for name, _ in videos
    ]
    return dict(zip([name for name, _ in videos], library.identify_files(files, "home", answers)))


def _kind(item, files):
    """The user's choice. Without one, one of PLAIN for a download without a film, or else an empty
    text.
    """
    chosen, kinds = item.get("chosen", ""), {ext_of(f["name"]) for f in files}
    if kinds & VIDEO:
        return chosen
    return chosen if chosen in PLAIN else plain_kind([f["name"] for f in files]) or "other"


def _plain(files):
    """Everything that may be saved as music or other media: no programs, and not only texts and
    pictures around them.
    """
    safe = [(f["name"], f["length"]) for f in files if ext_of(f["name"]) not in PROGRAMS]
    programs = len(safe) < len(files)
    return [] if programs and all(ext_of(name) in KNOWN_JUNK for name, _ in safe) else safe


def _useful(files):
    """The videos, and the subtitles. Samples, pictures and texts are left out."""
    found = [(f["name"], f["length"]) for f in files]
    return ([f for f in found if ext_of(f[0]) in VIDEO and not is_sample(*f)],
            [f for f in found if ext_of(f[0]) in SUBTITLES])
