"""How long every film is, and small pictures for the timeline of the player. Only on a Mac, one
film at a time, and never while somebody watches.
"""
import hashlib
import os
import re
import shutil
import subprocess
import threading
import time
import traceback

from . import catalog, discs, emby, library, watch
from .names import VIDEO, ext_of
from .state import STATE_DIR, load, lock, save, view

SHOTS = 60    # pictures in one film
KEPT = 40     # films with pictures. The newest ones, and what is half watched
FOLDER = os.path.join(STATE_DIR, "shots")
_SAFE = re.compile(r"^\d\d\.jpg$")
_lengths = {}  # file -> [when it was changed, minutes]
_wake = threading.Event()


def minutes(relative):
    """How long this file is, or 0 if nobody knows."""
    known = _lengths.get(relative)
    return known[1] if known else emby.length(relative)


def worker():
    _lengths.update(load("lengths.json"))
    while True:
        _wake.wait(20)
        _wake.clear()
        try:
            if watch.ready() and not library.problem():
                _look()
        except Exception:  # an extra may never stop the app
            traceback.print_exc()


def _look():
    rows = [
        row
        for row in catalog.at_home()
        if row["kind"] in ("movie", "tv") and ext_of(row["file"]) in VIDEO
    ]
    new = 0
    for row in rows:
        path = os.path.join(library.ROOT, row["file"])
        try:
            changed = int(os.path.getmtime(path))
            if _lengths.get(row["file"], [0])[0] == changed:
                continue
            if watch.busy():
                break
            _lengths[row["file"]] = [changed, round(watch._inspect(path)["duration"] / 60, 1)]
        except (watch.Problem, OSError, subprocess.SubprocessError):
            _lengths[row["file"]] = [0, 0]
            continue
        new += 1
        if new >= 200:
            break
    if new:
        here = {row["file"] for row in rows}
        for gone in [name for name in _lengths if name not in here]:
            del _lengths[gone]
        with lock:
            save("lengths.json", _lengths)
            view["version"] += 1
        if new >= 200:
            return _wake.set()
    half = [key[6:] for key in load("watching.json") if key.startswith("local:")]
    wanted = sorted(
        rows,
        key=lambda row: (row["file"] not in half, [-ord(letter) for letter in str(row["created"])]),
    )[:KEPT]
    names = {_name(row["file"]) for row in wanted}
    if os.path.isdir(FOLDER):
        for name in os.listdir(FOLDER):
            if name not in names:
                shutil.rmtree(os.path.join(FOLDER, name), ignore_errors=True)
    for row in wanted:
        if minutes(row["file"]) > 5 and not os.path.isdir(os.path.join(FOLDER, _name(row["file"]))):
            return _take(row["file"])


def _name(relative):
    return hashlib.sha256(("%s|%s" % (relative, _lengths.get(relative))).encode()).hexdigest()[:16]


def _take(relative):
    """Jumps to sixty places in the film and keeps one small picture of each, without reading the
    rest of the film.
    """
    path, seconds = os.path.join(library.ROOT, relative), minutes(relative) * 60
    folder = os.path.join(FOLDER, _name(relative))
    os.makedirs(folder + ".new", exist_ok=True)
    for number in range(SHOTS):
        if watch.busy():
            return
        subprocess.run(
            [
                "/usr/bin/nice",
                "-n",
                "19",
                watch.FFMPEG,
                "-hide_banner",
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-ss",
                "%.1f" % (seconds * (number + .5) / SHOTS),
                "-noaccurate_seek",
                "-i",
                discs.whole(path),
                "-an",
                "-sn",
                "-frames:v",
                "1",
                "-vf",
                "scale=208:-2",
                "-pix_fmt",
                "yuvj420p",
                "-q:v",
                "6",
                os.path.join(folder + ".new", "%02d.jpg" % number),
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=60,
        )
        time.sleep(.05)
    os.replace(folder + ".new", folder)
    _wake.set()


def shots(key):
    """The name under which the pictures of this film can be asked for, or an empty text."""
    name = _name(key[6:])
    return name if os.path.isdir(os.path.join(FOLDER, name)) else ""


def picture(name, number):
    if not re.fullmatch(r"[0-9a-f]{16}", str(name)) or not _SAFE.match(str(number)):
        return None
    try:
        with open(os.path.join(FOLDER, name, number), "rb") as f:
            return f.read(), "image/jpeg"
    except OSError:
        return None
