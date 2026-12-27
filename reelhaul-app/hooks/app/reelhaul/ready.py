"""Makes sure that a new download can be watched, with what Emby reads from its files. If not,
another version is found.
"""
import json
import os
import statistics
import threading
import time
import traceback
import urllib.parse

from . import arrivals, captions, catalog, emby, library, schedule, worth
from .net import Problem
from .state import arrived, config, lock, save_arrived

EVERY = float(os.environ.get("READY_SECONDS", "5"))
# for Emby, which may be busy with other files
_PATIENCE = float(os.environ.get("READY_PATIENCE_SECONDS", "900"))
_FOR_SUBTITLES = 600
_SHORTEST = 20      # minutes. A "movie" below this is a trailer or a fake
_PART = 0.4         # of the usual length of the same show
_MOST_VERSIONS = 3  # then a person should look

_wake = threading.Event()


def worker():
    while True:
        try:
            arrivals.tidy()
            for record in [
                record for record in list(arrived.values()) if record["state"] == "checking"
            ]:
                _check(record)
        except Problem:
            pass  # Emby does not answer: the next look may work, and Settings shows the reason
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        _wake.wait(EVERY)
        _wake.clear()


def _check(record):
    waited = time.time() - record["when"]
    if not config["emby_key"]:
        return arrivals.settle(record, "saved", "Ready")
    rows = {row["file"]: row for row in catalog.at_home()}
    mine = [rows[path] for path in record["files"] if path in rows]
    known = {row["file"]: emby.find(row["file"]) for row in mine}
    if mine and not record["kind"]:
        with lock:
            record.update(title=mine[0]["title"], kind=mine[0]["kind"], year=mine[0]["year"])
            save_arrived()
    if record["kind"] not in ("", "movie", "tv"):
        return arrivals.settle(record, "saved", "Ready")
    if len(mine) < len(record["files"]) or not all(known.values()):
        if waited > _PATIENCE:
            arrivals.settle(record, "saved", "Ready, but not in Emby yet")
        return
    minutes = _minutes([item["id"] for item in known.values()])
    closed = [row for row in mine if not minutes.get(known[row["file"]]["id"])]
    if closed and waited < _PATIENCE:
        return  # Emby adds a file first, and looks inside it a moment later
    short = [
        row
        for row in mine
        if row not in closed and _too_short(row, minutes[known[row["file"]]["id"]])
    ]
    if closed or short:
        return _report(record, closed + short, "Emby cannot open it" if closed else
                       "It is only %d min long" % round(minutes[known[short[0]["file"]]["id"]]))
    subtitles = [captions.settled(row["file"]) for row in mine] if config["subtitles"] else []
    if None in subtitles and waited < _FOR_SUBTITLES:
        return
    arrivals.settle(
        record,
        "ready",
        "Ready to watch, with subtitles" if subtitles and all(subtitles) else "Ready to watch",
    )
    _tell_the_old_ones(record)


def thin(record):
    """True when a film is less than its name says. Then it is told, and a better one is looked for.
    """
    rows = {row["file"]: row for row in catalog.at_home()}
    for path in record["files"][:3]:
        row = rows.get(path)
        text = (
            row and not row["extra"] and worth.lies(os.path.join(library.ROOT, path), row["kind"])
        )
        if text:
            with lock:
                record.update(title=row["title"], kind=row["kind"], year=row["year"])
            _report(record, [rows[each] for each in record["files"] if each in rows], text)
            return True
    return False


def _minutes(items):
    """{item: how long its video is}. Without a length, Emby could not open the file."""
    found = {}
    for start in range(0, len(items), 50):
        path = (
            "/Items?Fields=MediaStreams&Ids="
            + urllib.parse.quote(",".join(items[start:start + 50]))
        )
        for item in json.loads(emby.call("GET", path))["Items"]:
            if any(stream.get("Type") == "Video" for stream in item.get("MediaStreams") or []):
                found[str(item["Id"])] = emby.minutes(item)
    return found


def _too_short(row, minutes):
    if row["extra"]:
        return False
    if row["kind"] == "movie":
        return minutes < _SHORTEST
    others = [
        length
        for length in (
            emby.length(other["file"])
            for other in catalog.at_home()
            if other["kind"] == "tv"
            and other["title"] == row["title"]
            and other["file"] != row["file"]
        )
        if length
    ]
    return minutes < (_PART * statistics.median(others) if len(others) > 1 else 2)


def _report(record, rows, text):
    """The faulty files stay where they are. Only the user deletes."""
    tried = [each for each in record["tried"] + [record["magnet"]] if each]
    looking = (
        bool(record["magnet"])
        and len(tried) < _MOST_VERSIONS
        and config["home_on"]
        and bool(config["sources"])
    )
    with lock:
        record.update(tried=tried)
    if looking:
        pairs = [
            [row["season"], row["episode"]] for row in rows if row["season"] and row["episode"]
        ]
        looking = schedule.add_other(record["title"], record["kind"], record["year"], pairs, tried)
    arrivals.settle(
        record,
        "bad",
        text + (". Reelhaul is looking for another version." if looking else "."),
        faulty=[row["file"] for row in rows],
        looking=looking,
    )


def _tell_the_old_ones(good):
    """A good version is there, so the faulty one is not needed any more."""
    with lock:
        for record in arrived.values():
            if (
                record["looking"]
                and (record["kind"], record["title"], record["year"]) == (
                    good["kind"], good["title"], good["year"]
                )
            ):
                record.update(
                    looking=False,
                    text=record[
                        "text"
                    ].partition(". ")[0] + ". A good version is ready, so you can delete this one.",
                )
        save_arrived()
