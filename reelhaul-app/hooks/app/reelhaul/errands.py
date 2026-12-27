"""One film through Offcloud: Offcloud fetches it, Reelhaul brings it home, looks whether it is
whole, and deletes it there.

Only what Reelhaul sent there itself is ever deleted. If anything is not as it should be, the copy
at Offcloud stays and the user reads why.
"""
import os
import time
import traceback
import uuid

from . import catalog, downloads, library
from .clouds import offcloud
from .net import Problem
from .state import config, jobs, load, lock, save, videos

FILE = "errands.json"
EVERY = float(os.environ.get("ERRAND_SECONDS", "8"))
_PATIENCE = 6 * 3600  # Offcloud gets this long without any progress
_KEEP = 7 * 86400
# id -> {"id", "title", "kind", "year", "name", "cloud", "mine", "job", "state", "text", "done",
# "total", "speed", "when", "moved"}
_errands = {}
GOING = ("sent", "fetching", "home")


def start(link, title, kind, year=""):
    """Sends one link to Offcloud and remembers that it came from here."""
    if not config["offcloud_key"]:
        raise Problem("Connect Offcloud in Settings first")
    problem = library.problem()
    if problem:
        raise Problem(problem)
    before = {str(entry.get("requestId")) for entry in offcloud.history()}
    number = offcloud.send(link)
    with lock:
        if any(
            errand["cloud"] == number and errand["state"] in GOING for errand in _errands.values()
        ):
            raise Problem("Offcloud is on it already")
        errand = {
            "id": uuid.uuid4().hex,
            "title": title,
            "kind": kind,
            "year": year,
            "cloud": number,
            "mine": number not in before,
            "job": "",
            "state": "sent",
            "text": "",
            "done": 0,
            "total": 0,
            "speed": 0,
            "when": time.time(),
            "moved": time.time(),
        }
        _errands[errand["id"]] = errand
        save(FILE, _errands)


def remove(number):
    """The user does not want it any more. What Offcloud has stays there."""
    with lock:
        errand = _errands.pop(str(number), None)
        if not errand:
            raise Problem("That download is already gone")
        save(FILE, _errands)
    if errand["job"] in jobs and jobs[errand["job"]]["state"] != "done":
        downloads.remove(errand["job"])


def for_page():
    """What is on its way through Offcloud, the newest first."""
    with lock:
        return [
            {
                key: errand[key]
                for key in (
                    "id", "title", "kind", "year", "state", "text", "done", "total", "speed", "job"
                )
            }
            for errand in sorted(_errands.values(), key=lambda errand: -errand["when"])
        ]


def worker():
    _errands.update(load(FILE))
    while True:
        try:
            _step()
        except Problem:
            pass  # Offcloud does not answer: the next look may work
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        time.sleep(EVERY)


def _change(errand, **new):
    with lock:
        if any(errand[key] != value for key, value in new.items()):
            told = new.get("state", errand["state"]) != errand["state"] or "job" in new
            errand.update(new)
            if told:
                save(FILE, _errands)


def _step():
    with lock:
        for number in [
            number
            for number, errand in _errands.items()
            if errand["state"] not in GOING and time.time() - errand["when"] > _KEEP
        ]:
            del _errands[number]
        going = [errand for errand in _errands.values() if errand["state"] in GOING]
    for errand in [errand for errand in going if errand["state"] == "home"]:
        _follow_home(errand)
    waiting = [errand for errand in going if errand["state"] != "home"]
    if not waiting or not config["offcloud_key"]:
        return
    there = {str(entry.get("requestId")): entry for entry in offcloud.history()}
    for errand in waiting:
        _follow_there(errand, there.get(errand["cloud"]))


def _follow_there(errand, entry):
    if entry is None:
        if time.time() - errand["when"] > 120:
            _change(
                errand, state="error", text="Offcloud does not know it any more", when=time.time()
            )
        return
    state = offcloud.state_of(entry)
    if state in ("error", "canceled"):
        return _change(
            errand,
            state="error",
            text="Offcloud could not fetch it. Try it straight home",
            when=time.time(),
        )
    if state != "downloaded":
        done, total, speed = offcloud.progress(errand["cloud"])
        if done != errand["done"]:
            errand["moved"] = time.time()
        if time.time() - errand["moved"] > _PATIENCE:
            return _change(
                errand,
                state="error",
                text="Nobody shares it with Offcloud right now. Try it straight home",
                when=time.time(),
            )
        return _change(errand, state="fetching", done=done, total=total, speed=speed)
    key = "offcloud:" + errand["cloud"]
    catalog.refresh("offcloud")
    if key not in videos or not videos[key]["ready"]:
        return
    try:
        job = downloads.pull([{"key": key}], errand["mine"])[0]
    except Problem as problem:
        return _change(errand, state="error", text=str(problem), when=time.time())
    _change(
        errand, state="home", job=job, done=0, total=videos.get(key, {}).get("size", 0), speed=0
    )


def _follow_home(errand):
    job = jobs.get(errand["job"])
    if not job:  # it was finished and seen, or the user removed it
        return _change(errand, state="done" if errand.get("whole") else "gone", when=time.time())
    if job["complete"]:
        errand["whole"] = True
    _change(errand, done=job["done"], total=job["total"], speed=job["speed"])
    if job["state"] == "error":
        _change(errand, state="error", text=job["error"], when=time.time())
    elif job["state"] == "done":
        _change(
            errand,
            state="done",
            when=time.time(),
            text=job["note"] or (
                "" if errand["mine"] else "It was at Offcloud before, so it stays there"
            ),
        )
