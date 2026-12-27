"""What was downloaded lately. Each title is here until it is known to be good, and some days after
that.
"""
import os
import time

from . import library, news
from .names import VIDEO, ext_of, title_of
from .net import Problem
from .state import arrived, config, lock, save_arrived

KEEP = 7 * 86400  # how long a title stays on the page
# checking: Emby has not confirmed it yet.  ready: it can be watched.  saved: it is on the disk, and
# nothing checks it.
# bad: the user should know.
GOOD = ("ready", "saved")
_taken = {}  # id -> a title that was just taken off the list, so Undo can put it back


def add(arrival_id, name, paths, magnet="", tried=()):
    """A download is complete. With Emby it is checked first, and else the user hears of it at once.
    """
    from . import ready
    videos = [path for path in paths if ext_of(path) in VIDEO]
    record = {
        "id": arrival_id,
        "title": title_of(name),
        "kind": "",
        "year": "",
        "files": videos or paths,
        "when": time.time(),
        "state": "looking",
        "text": "",
        "told": False,
        "faulty": [],
        "magnet": magnet,
        "tried": list(tried),
        "looking": False,
    }
    with lock:
        arrived[arrival_id] = record
    if videos and ready.thin(record):
        return
    if videos and config["emby_key"]:
        record["state"] = "checking"
        save_arrived()
    else:
        settle(record, "saved", "Ready")


def settle(record, state, text, **more):
    """The last word about a download."""
    with lock:
        record.update(state=state, text=text, when=time.time(), **more)
        if state in GOOD:
            record.update(magnet="", tried=[])  # nothing about the magnet is kept
        save_arrived()
    news.tell(record["title"], text)


def seen():
    """The user was told, so no title is announced twice."""
    with lock:
        new = [
            record for record in arrived.values() if record["state"] in GOOD and not record["told"]
        ]
        for record in new:
            record["told"] = True
        if new:
            save_arrived()


def forget(arrival_id=None):
    """Takes one title, or every ready title, off the list. The files stay where they are."""
    with lock:
        for key, record in list(arrived.items()):
            if record["state"] in GOOD and arrival_id in (None, record["id"]):
                _taken[key] = arrived.pop(key)
        while len(_taken) > 200:
            del _taken[next(iter(_taken))]
        save_arrived()


def restore(ids):
    """Undo: these titles are on the list again."""
    with lock:
        for arrival_id in ids if isinstance(ids, list) else ():
            record = _taken.pop(str(arrival_id), None)
            if record:
                arrived[record["id"]] = record
        save_arrived()


def keep(arrival_id):
    """The user says it is fine, or does not want to wait for the check."""
    record = arrived.get(str(arrival_id))
    if not record or record["state"] in GOOD:
        raise Problem("That question is already answered")
    settle(record, "ready", "Ready to watch", faulty=[])


def tidy():
    """Forget what is old, and what the user deleted."""
    with lock:
        gone = [
            record["id"]
            for record in arrived.values()
            if (record["state"] in GOOD and time.time() - record["when"] > KEEP)
            or not any(map(there, record["faulty"] or record["files"]))
        ]
        for arrival_id in gone:
            del arrived[arrival_id]
        if gone:
            save_arrived()


def there(path):
    # an unplugged disk is not an empty one
    return bool(library.problem()) or os.path.isfile(os.path.join(library.ROOT, path))


def for_page():
    with lock:
        return [
            dict(
                {
                    name: record[name]
                    for name in ("id", "title", "kind", "year", "state", "text", "told", "when")
                },
                file=(record["faulty"] or record["files"] or [""])[0],
            )
            for record in sorted(arrived.values(), key=lambda record: -record["when"])[:50]
        ]
