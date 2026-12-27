"""Tells Emby to look for new films, and finds their posters there."""
import json
import re
import threading
import time
import urllib.error
import urllib.request

from .net import NO_ANSWER, USER_AGENT, Problem, open_keyed
from .state import config, problems

_watched = {}        # end of a path -> the names of everybody who saw it to the end
halfway = {}         # end of a path -> (second, length, when), where somebody stopped
finished = {}        # end of a path -> when, for what was seen to the end. Only with one user
_known = {}          # end of a path -> {"id", "poster", "server", "minutes"}
_TICKS = 10_000_000  # in a second
_look = threading.Event()
_scanned = [0.0]     # when Emby was last asked to scan


def call(method, path, url=None, key=None, timeout=20):
    url, key = url or config["emby_url"], key or config["emby_key"]
    if not key:
        raise Problem("Connect Emby in Settings first")
    request = urllib.request.Request(url.rstrip("/") + "/emby" + path, method=method,
                                     data=b"" if method == "POST" else None,
                                     headers={"X-Emby-Token": key, "User-Agent": USER_AGENT})
    try:
        with open_keyed(request, timeout) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise Problem("Emby did not accept the key" if error.code == 401
                      else "Emby answered with error %d" % error.code, code=error.code)
    except (*NO_ANSWER, ValueError) as error:
        raise Problem("Cannot reach Emby (%s)" % getattr(error, "reason", error))


def check(url, key):
    call("GET", "/System/Info", url, key)


def scan():
    """True if Emby accepted the request to scan."""
    try:
        call("POST", "/Library/Refresh")
        problems["emby"] = ""
        _scanned[0] = time.time()
        _look.set()
        return True
    except Problem as problem:
        problems["emby"] = str(problem)
        return False


# ---------- posters ----------
def _end(path):
    """Emby sees the disk under another path, so only its end is compared. A season needs its show
    too.
    """
    parts = re.split(r"[\\/]", path.lower())
    in_season = len(parts) > 2 and re.match(r"season|specials", parts[-2])
    return "/".join(parts[-3 if in_season else -2:])


def find(path):
    """What Emby knows about this video: its id, the id of its poster, and the server. None if it is
    new to Emby.
    """
    return _known.get(_end(path))


def minutes(item):
    return (item.get("RunTimeTicks") or 0) / 600_000_000


def length(path):
    """In minutes, or 0 if Emby does not know it."""
    return (find(path) or {}).get("minutes", 0)


def look():
    """Read Emby's list. True if something changed."""
    server = json.loads(call("GET", "/System/Info"))["Id"]
    items = json.loads(
        call("GET", "/Items?Recursive=true&IncludeItemTypes=Movie,Episode&Fields=Path")
    )["Items"]
    new = {
        _end(item["Path"]): {
            "id": str(item["Id"]),
            "poster": str(item.get("SeriesId") or item["Id"]),
            "server": server,
            "minutes": minutes(item),
        }
        for item in items
        if item.get("Path")
    }
    watched, *places = _read_people() or (dict(_watched), dict(halfway), dict(finished))
    if places != [halfway, finished]:
        for old, now in zip((halfway, finished), places):
            old.clear()
            old.update(now)
        from . import watch
        watch.follow()
    if new == _known and watched == _watched:
        return False
    for old, now in ((_known, new), (_watched, watched)):
        old.clear()
        old.update(now)
    return True


def _read_people():
    """Who saw what to the end, where somebody stopped, and what the only user finished. None when
    Emby does not say: then everything stays as it is.
    """
    from . import elsewhere
    watched, half, done = {}, {}, {}
    try:
        users = json.loads(call("GET", "/Users"))
        users = users if isinstance(users, list) else users["Items"]
        for user in users:
            path = (
                "/Users/%s/Items?Recursive=true&IncludeItemTypes=Movie,Episode&Fields=Path"
                "&EnableUserData=true&" % user["Id"]
            )
            for item in json.loads(call("GET", path + "IsPlayed=true"))["Items"]:
                if item.get("Path"):
                    end, data = _end(item["Path"]), item.get("UserData") or {}
                    watched.setdefault(end, []).append(str(user["Name"]))
                    when = elsewhere.moment(data.get("LastPlayedDate"))
                    if when and len(users) == 1:
                        done[end] = max(when, done.get(end, 0))
            for item in json.loads(call("GET", path + "Filters=IsResumable"))["Items"]:
                data = item.get("UserData") or {}
                when = elsewhere.moment(data.get("LastPlayedDate"))
                if item.get("Path") and when > half.get(_end(item["Path"]), (0, 0, 0))[2]:
                    half[_end(item["Path"])] = (
                        (data.get("PlaybackPositionTicks") or 0) / _TICKS,
                        (item.get("RunTimeTicks") or 0) / _TICKS, when
                    )
    except (Problem, ValueError, KeyError, TypeError, AttributeError):
        return None  # posters do not depend on it
    return watched, half, done


def watched_by(path):
    return _watched.get(_end(path), [])


def poster(path):
    """The poster of the film, or of the show this episode belongs to. None if there is none."""
    item = find(path)
    if not item or not config["emby_key"] or not re.match(r"^\w+$", item["poster"]):
        return None
    return call("GET", "/Items/%s/Images/Primary?maxWidth=480&quality=85" % item["poster"])


def watcher(changed):
    """Look often just after a scan, when new films appear, and rarely otherwise."""
    while True:
        if config["emby_key"]:
            try:
                if look():
                    changed()
            except (Problem, ValueError, KeyError, TypeError):
                pass  # the next look may work, and Settings already shows a wrong key
        _look.wait(15 if time.time() - _scanned[0] < 600 else 600)
        _look.clear()


def look_now():
    _look.set()
