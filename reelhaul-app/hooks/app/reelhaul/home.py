"""Local: downloads a magnet straight to the disk, sorts the videos, and forgets the magnet."""
import os
import re
import shutil
import threading
import time
import traceback
import urllib.parse
import uuid

from . import catalog, downloads, emby, engine, library
from .names import SUBTITLES, VIDEO, ext_of, is_sample, stem, title_of
from .net import Problem
from .state import config, home, lock, save_home

ACTIVE = ("waiting", "downloading")
CHECK_EVERY = float(os.environ.get("HOME_SECONDS", "2"))
DAY_LIMIT = 3000  # kilobytes a second, so films keep playing smoothly
ENGINE_LIBRARY = os.environ.get("ENGINE_LIBRARY", library.ROOT)  # the same folder, as the engine sees it
_IDENTITY = re.compile(r"(?i)^magnet:\?(?:.*&)?xt=urn:btih:([0-9a-f]{40}|[a-z2-7]{32})(?:&|$)")

_wake = threading.Event()
_silent_since = [0.0]  # when the engine stopped answering, or 0


# ---------- what the buttons do ----------
def add(link):
    link = str(link or "").strip()
    found = _IDENTITY.match(link)
    if not config["home_on"]:
        raise Problem("Turn on Download at home in Settings first")
    if not found:
        raise Problem("Paste a link that starts with magnet")
    problem = library.problem()
    if problem:
        raise Problem(problem)
    name = dict(urllib.parse.parse_qsl(link.partition("?")[2])).get("dn") or "New video"
    with lock:
        if any(item["magnet"] == found[1].lower() and item["state"] != "done" for item in home.values()):
            raise Problem("Already in your downloads")
        item = {"id": uuid.uuid4().hex, "link": link, "magnet": found[1].lower(), "engine": "", "name": name[:300],
                "state": "waiting", "created": time.time(), "done": 0, "total": 0, "speed": 0, "error": "",
                "kind": "", "files": [], "emby": False}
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
        return [dict({k: item[k] for k in ("id", "state", "done", "total", "speed", "error", "emby")},
                     name=title_of(item["name"]), files=[done["path"] for done in item["files"]]) for item in newest[:50]]


def waiting_for_engine():
    """True if the engine should answer but has not for a while. With a VPN, the VPN is usually the reason."""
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
        return
    engine.limit(speed_limit())
    known = engine.downloads()
    wanted = {item["engine"] for item in items}
    waiting = {item["engine"] for item in home.values() if item["state"] in ("paused", "asking", "error")}
    for identity in known:
        if identity not in wanted | waiting:
            engine.remove(identity)  # the user removed it
        elif identity in waiting:
            engine.pause(identity)
        elif known[identity]["status"] == 0 and known[identity]["leftUntilDone"]:
            engine.resume(identity)
    for item in sorted(items, key=lambda item: item["created"]):
        try:
            _follow(item, known.get(item["engine"]))
        except Problem as problem:
            if problem.temporary:
                raise
            _fail(item, str(problem))


def speed_limit(hour=None):
    hour = time.localtime().tm_hour if hour is None else hour
    fast = config["home_speed"] == "fast" or (config["home_speed"] == "night" and hour < 7)
    return 0 if fast else DAY_LIMIT


def _fail(item, text):
    with lock:
        item.update(state="error", error=text, speed=0)
        save_home()


def _follow(item, torrent):
    """Move one download a step further."""
    if not torrent:
        folder = _folder(item)
        os.makedirs(folder, exist_ok=True)
        identity = engine.add(item["link"], os.path.join(ENGINE_LIBRARY, os.path.relpath(folder, library.ROOT)))
        with lock:
            item.update(engine=identity)
            save_home()
        return
    if torrent["error"] == 3:  # trouble on this side. A silent tracker is not a reason to stop
        raise Problem(torrent["errorString"] or "The download stopped")
    total = torrent["sizeWhenDone"]
    item.update(done=total - torrent["leftUntilDone"], total=total, speed=torrent["rateDownload"],
                state="downloading" if torrent["rateDownload"] or item["done"] else "waiting")
    if torrent["metadataPercentComplete"] < 1 or not total:
        return  # it does not know yet what is inside
    item["name"] = torrent["name"]
    if not any(ext_of(f["name"]) in VIDEO for f in torrent["files"]):
        engine.remove(torrent["hashString"])
        raise Problem("No video files in this download")
    if torrent["leftUntilDone"]:
        if not library.ALLOW_SAME_DISK and \
                shutil.disk_usage(library.ROOT).free < torrent["leftUntilDone"] + downloads.SPARE:
            engine.remove(torrent["hashString"])
            raise Problem("Not enough free space on the external disk")
        return
    _finish(item, torrent)


# ---------- sorting ----------
def _finish(item, torrent):
    videos, others = _useful(torrent["files"])
    whats = _identify(videos, torrent["name"])
    if any(what["ask"] for what in whats.values()) and not item["kind"]:
        with lock:
            item.update(state="asking", speed=0)
            save_home()
        return
    whats = _identify(videos, torrent["name"], {what["ask"]: item["kind"] for what in whats.values() if what["ask"]})
    if not videos:
        raise Problem("No video files in this download")
    base = os.path.realpath(_folder(item))
    files = [{"name": os.path.basename(name), "path": name.split("/")[:-1]} for name, _ in videos + others]
    places = library.destinations(files, dict(enumerate(whats[name] for name, _ in videos)))
    for (name, size), place in zip(videos + others, places):
        path = os.path.realpath(os.path.join(base, name))
        if not path.startswith(base + os.sep):
            raise Problem("This download has an unsafe file name")
        if name in [done["from"] for done in item["files"]]:
            continue  # saved before the app was interrupted
        if not os.path.isfile(path) or os.path.getsize(path) != size:
            raise Problem("The download is not complete on the disk")
        target = os.path.join(library.ROOT, *place)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        saved = os.path.relpath(library.place(path, target), library.ROOT)
        with lock:
            item["files"].append({"from": name, "path": saved})
            save_home()
    os.sync()
    shutil.rmtree(base, ignore_errors=True)
    engine.remove(torrent["hashString"])  # only now, with every video in its place
    with lock:
        item.update(state="done", speed=0, link="", emby=bool(config["emby_key"]) and emby.scan())
        save_home()
    library.read()
    catalog.suggest_all()


def _identify(videos, download_name, answers=None):
    """What each video is, by its name inside the download."""
    files = [{"name": name.split("/")[-1], "path": name.split("/")[:-1] or [stem(download_name)]} for name, _ in videos]
    return dict(zip([name for name, _ in videos], library.identify_files(files, "home", answers)))


def _useful(files):
    """The videos, and the subtitles. Samples, pictures and texts are left out."""
    found = [(f["name"], f["length"]) for f in files]
    return ([f for f in found if ext_of(f[0]) in VIDEO and not is_sample(*f)],
            [f for f in found if ext_of(f[0]) in SUBTITLES])
