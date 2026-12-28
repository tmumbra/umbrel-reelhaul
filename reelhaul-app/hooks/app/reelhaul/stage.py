"""The large pictures and the stories for a screen across the room: from Emby when it is connected,
else from TVmaze and Wikipedia, else a scene of the film.

An Umbrel never takes a scene, because that means work for it. What was found once is kept, up to a
limit, so nobody is asked twice.
"""
import hashlib
import html
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import traceback

from . import catalog, discs, emby, library, live, paths, pictures, posters, preview, watch
from .names import VIDEO, ext_of, norm
from .net import Problem
from .state import STATE_DIR, load, lock, save

FOLDER = os.path.join(STATE_DIR, "art")
EVERY = float(os.environ.get("POSTER_SECONDS", "10"))  # between two questions for posters
ROOM = 120_000_000       # bytes of pictures that are kept
_FRESH = 30 * 86400      # seconds until a kept picture is fetched again
_AGAIN = 6 * 3600        # until something that was not there is asked for again
# of a film. The scene with the most to see wins, so a black one never does
_MOMENTS = (.18, .32, .47)
KINDS = ("movie", "tv", "other")
_FAILURES = posters._FAILURES + (AttributeError, IndexError, subprocess.SubprocessError)

_nothing = {}   # name -> when it was looked for in vain
_told = {}      # title -> (when, what is known about it)
_now = {}       # address of a live picture -> (when, the picture)
_HEAVY = 400_000   # bytes. A poster above that is made lighter
_tried = set()     # these were tried once already
_camera = threading.Lock()   # one scene at a time
_asking = threading.Lock()   # one question at a time
_tidy = threading.Lock()


def _row(key):
    """The video in the library or on Put.io that this key means. Nothing else can be asked about.
    """
    if str(key or "").startswith("putio:"):
        return next((row for row in catalog.away() if row["key"] == key), None)
    name = str(key or "")[6:] if str(key or "").startswith("local:") else ""
    return (
        next(
            (
                row
                for row in catalog.at_home()
                if row["file"] == name and row["kind"] in KINDS and ext_of(name) in VIDEO
            ),
            None,
        )
        if name
        else None
    )


# ---------- pictures ----------
def picture(key, what):
    """(the picture, its type) or None. `what` is a poster, a wide one, or a still of one episode.
    """
    row = _row(key)
    if not row or what not in ("poster", "wide", "still"):
        return None
    title, year, item = (
        row.get("title") or "", str(row.get("year") or ""), emby.find(row["file"]) or {}
    )
    show = row["kind"] == "tv"
    tries = []
    if what == "poster":
        tries = [
            (
                "emby poster",
                item.get("poster"),
                lambda: _of_emby(item["poster"], "Primary?maxWidth=600&quality=85"),
            ),
            (
                "poster",
                row["kind"] != "other" and [row["kind"], title, year],
                lambda: _fetch(posters.large(row["kind"], title, year)),
            ),
        ]
    elif what == "wide":
        tries = [
            (
                "emby wide",
                item.get("poster"),
                lambda: _of_emby(item["poster"], "Backdrop/0?maxWidth=1600&quality=80"),
            ),
            ("wide", show and title, lambda: _fetch(_wide(title))),
        ]
    else:
        tries = [
            (
                "emby still",
                show and item.get("id"),
                lambda: _of_emby(item["id"], "Primary?maxWidth=640&quality=80"),
            ),
            (
                "still",
                show and [title, row["season"], row["episode"]],
                lambda: _fetch(
                    _show(title)["episodes"]["%d.%d" % (row["season"], row["episode"])]["picture"]
                ),
            ),
        ]
    tries.append(
        (
            "scene",
            paths.ON_MAC and watch.ready() and not row["file"].startswith("putio:") and [
                row["file"], row.get("size")
            ],
            lambda: _scene(row["file"]),
        )
    )
    if what == "poster":
        # a scene is not a poster: the page asks for it itself, and writes the title on it
        tries.pop()
    return next(
        filter(None, (_kept("%s %s" % (kind, name), make) for kind, name, make in tries if name)),
        None,
    )


def small(kind, title, year):
    """The poster on a tile. Kept too, so a restart does not ask for all of them again."""
    if kind not in ("movie", "tv") or not norm(str(title or "")):
        return None
    title, year = str(title)[:200], str(year or "")
    return _kept(
        "small %s" % [kind, title, year], lambda: posters.get(kind, title, year, honest=True)
    )


def worker():
    """Collects the posters of everything there is, one after the other and in no hurry, so they are
    there before anybody looks.
    """
    while True:
        time.sleep(EVERY)
        try:
            while _next_poster():
                time.sleep(EVERY)
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        time.sleep(30 * EVERY)


def _next_poster():
    """Looks for one that is missing. False if there is nothing left to look for now."""
    for title in {
        (row["kind"], row.get("title") or "", str(row.get("year") or "")): 0
        for row in catalog.at_home() + catalog.away()
        if row["kind"] in ("movie", "tv")
    }:
        name = "small %s" % list(title)
        if time.time() - _nothing.get(name, 0) > _AGAIN and not os.path.exists(_path(name)):
            small(*title)
            return True
    return False


def _path(name):
    return os.path.join(FOLDER, hashlib.sha256(name.encode()).hexdigest()[:24])


def _fetch(address):
    return posters._fetch(address) if address else None


def _of_emby(item, which):
    if not re.fullmatch(r"\w+", str(item)):
        return None
    return pictures._checked(emby.call("GET", "/Items/%s/Images/%s" % (item, which)))


def _desk():
    """A folder to work in. An Umbrel lets nobody write anywhere else."""
    folder = FOLDER + "-work"
    os.makedirs(folder, exist_ok=True)
    return folder


def _light(data, path=None):
    """Some posters are made for a wall and weigh two megabytes. Here they are made for a screen,
    once, and then every screen has them at once.
    """
    try:
        with _camera, tempfile.TemporaryDirectory(dir=_desk()) as folder:
            heavy, light = os.path.join(folder, "heavy"), os.path.join(folder, "light.jpg")
            with open(heavy, "wb") as f:
                f.write(data)
            make = (
                [
                    "/usr/bin/sips", "--resampleWidth", "1000", "-s", "format", "jpeg", "-s",
                    "formatOptions", "85", heavy, "--out", light
                ]
                if paths.ON_MAC
                else [
                    watch.FFMPEG,
                    "-hide_banner",
                    "-nostdin",
                    "-loglevel",
                    "error",
                    "-threads",
                    "1",
                    "-i",
                    heavy,
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=1000:-2",
                    "-pix_fmt",
                    "yuvj420p",
                    "-q:v",
                    "3",
                    light,
                ]
            )
            subprocess.run(
                ["/usr/bin/nice", "-n", "19", *make],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=20,
            )
            with open(light, "rb") as f:
                done = f.read()
    except (OSError, subprocess.SubprocessError):
        done = b""
    if path:
        _tried.add(path)
    if not _any(done) or len(done) >= len(data):
        return data
    if path:
        with _tidy:
            try:
                with open(path + ".new", "wb") as f:
                    f.write(done)
                os.replace(path + ".new", path)
            except OSError:  # then it stays as heavy as it was
                pass
    return done


def _kept(name, make):
    """From the folder, or made now and kept there."""
    path = _path(name)
    try:
        if time.time() - os.path.getmtime(path) < _FRESH:
            with open(path, "rb") as f:
                data = f.read()
            if name.startswith("poster ") and len(data) > _HEAVY and path not in _tried:
                data = _light(data, path)
            return _any(data)
    except OSError:  # not kept yet
        pass
    if time.time() - _nothing.get(name, 0) < _AGAIN:
        return None
    try:
        found = make()
    except Problem as problem:
        if problem.code != 404:
            return None  # the next look tries again
        found = None
    except _FAILURES as failure:
        if not isinstance(failure, (KeyError, TypeError, AttributeError, IndexError)):
            return None
        found = None
    if not found:
        if len(_nothing) > 20000:
            _nothing.clear()
        _nothing[name] = time.time()
        return None
    if name.startswith("poster ") and len(found[0]) > _HEAVY:
        found = _any(_light(found[0])) or found
    put(name, found[0])  # on a full disk it is not kept, and the picture still shows
    return found


def put(name, data):
    """Keeps a picture. False on a full disk."""
    path = _path(name)
    with _tidy:
        try:
            os.makedirs(FOLDER, exist_ok=True)
            with open(path + ".new", "wb") as f:
                f.write(data)
            os.replace(path + ".new", path)
            _make_room()
        except OSError:
            return False
    return True


def used():
    """How many bytes the pictures take."""
    try:
        return sum(entry.stat().st_size for entry in os.scandir(FOLDER))
    except OSError:
        return 0


def _make_room():
    files = sorted(
        (entry.stat().st_mtime, entry.stat().st_size, entry.path) for entry in os.scandir(FOLDER)
    )
    size = sum(each[1] for each in files)
    for _, bytes_, path in files:
        if size <= ROOM:
            return
        os.remove(path)
        size -= bytes_


def _any(data):
    """Logos come in more kinds than posters."""
    kind = (
        "image/jpeg"
        if data[:3] == b"\xff\xd8\xff"
        else "image/png"
        if data[:8] == b"\x89PNG\r\n\x1a\n"
        else "image/webp"
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP"
        else "image/gif"
        if data[:4] == b"GIF8"
        else ""
    )
    return (data, kind) if kind else None


def _scene(relative):
    """One large picture out of the film itself. It jumps there, so even a long film takes less than
    a second.
    """
    path = os.path.join(library.ROOT, relative)
    with _camera, tempfile.TemporaryDirectory(dir=_desk()) as folder:
        seconds = preview.minutes(relative) * 60 or watch._inspect(path)["duration"]
        best = b""
        for number, part in enumerate(_MOMENTS):
            shot = os.path.join(folder, "%d.jpg" % number)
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
                    "-ss",
                    "%.1f" % (seconds * part),
                    "-noaccurate_seek",
                    "-i",
                    discs.whole(path),
                    "-an",
                    "-sn",
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=1280:-2",
                    "-pix_fmt",
                    "yuvj420p",
                    "-q:v",
                    "5",
                    shot,
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=30,
            )
            if os.path.isfile(shot):
                with open(shot, "rb") as f:
                    best = max(best, f.read(), key=len)
    return _any(best)


# ---------- stories ----------
def about(key):
    """{"story", "from", "genres", "episodes": {"1.2": {"name", "story"}}} for a film or a show.
    What nobody knows is empty.
    """
    row = _row(key)
    if not row or row["kind"] == "other":
        return {"story": "", "from": "", "genres": [], "episodes": {}}
    show, title, year = row["kind"] == "tv", row.get("title") or "", str(row.get("year") or "")
    found = {}
    for ask in (lambda: _by_emby(row), lambda: _show(title) if show else _film(title, year)):
        try:
            more = ask() or {}
        except _FAILURES:
            continue
        if not found.get("story") and more.get("story"):
            found.update({"story": more["story"], "from": more["from"]})
        found["genres"] = found.get("genres") or more.get("genres") or []
        found["episodes"] = dict(more.get("episodes") or {}, **found.get("episodes", {}))
        if found.get("story") and (found["episodes"] or not show):
            break
    return {
        "story": found.get("story", ""),
        "from": found.get("from", ""),
        "genres": found.get("genres", [])[:3],
        "episodes": {
            number: {"name": each["name"], "story": each["story"]}
            for number, each in found.get("episodes", {}).items()
        },
    }


def _short(text, most=420):
    """Plain text, cut after a whole sentence."""
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", str(text or "")))).strip()
    if len(text) <= most:
        return text
    cut = max(text.rfind(end, 0, most) for end in (". ", "! ", "? "))
    return text[:cut + 1] if cut > 60 else text[:most].rsplit(" ", 1)[0] + "…"


def _remember(name, ask):
    when, known = _told.get(name, (0, None))
    if time.time() - when < (86400 if known else _AGAIN):
        return known
    with _asking:
        when, known = _told.get(name, (0, None))
        if time.time() - when < 60:
            return known
        known = ask()
        while len(_told) >= 400:
            del _told[next(iter(_told))]
        _told[name] = time.time(), known
        return known


def _by_emby(row):
    item = emby.find(row["file"])
    if not item or not re.fullmatch(r"\w+", item["poster"]):
        return {}
    return _remember(
        "emby " + item["poster"], lambda: _ask_emby(item["poster"], row["kind"] == "tv")
    )


def _ask_emby(item, show):
    def ask(question):
        return json.loads(emby.call("GET", "/Items?" + question))["Items"]
    one = next(
        (
            each
            for each in ask("Ids=%s&Fields=Overview,Genres" % item)
            if str(each.get("Id")) == item
        ),
        {},
    )
    episodes = (
        ask("ParentId=%s&Recursive=true&IncludeItemTypes=Episode&Fields=Overview" % item)
        if show
        else []
    )
    return {
        "story": _short(one.get("Overview")),
        "from": "",
        "genres": [str(name) for name in one.get("Genres") or []],
        "episodes": {
            "%d.%d"
            % (each["ParentIndexNumber"], each["IndexNumber"]): {
                "name": str(each.get("Name") or ""), "story": _short(each.get("Overview"), 220)
            }
            for each in episodes
            if isinstance(each.get("ParentIndexNumber"), int)
            and isinstance(each.get("IndexNumber"), int)
        },
    }


def _show(title):
    """What TVmaze knows about a show."""
    return _remember("show " + norm(title), lambda: _ask_show(title)) or {}


def _ask_show(title):
    show = posters.show_of(title)
    if not show:
        return None
    episodes = posters._ask(posters.TVMAZE + "/shows/%d/episodes" % show["id"])
    return {
        "id": show["id"],
        "story": _short(show.get("summary")),
        "from": "TVmaze",
        "genres": show.get("genres") or [],
        "episodes": {
            "%d.%d"
            % (each["season"], each["number"]): {
                "name": each.get("name") or "",
                "story": _short(each.get("summary"), 220),
                "picture": (each.get("image") or {}).get("original") or "",
            }
            for each in episodes
            if each.get("number")
        },
    }


def _wide(title):
    """The widest picture that TVmaze has of a show."""
    show = _show(title)
    if not show:
        return ""
    found = [
        each["resolutions"]["original"]
        for each in posters._ask(posters.TVMAZE + "/shows/%d/images" % show["id"])
        if each.get("type") == "background"
    ]
    fitting = [each for each in found if 1000 <= (each.get("width") or 0) <= 2000] or found
    return fitting[0]["url"] if fitting else ""


def _film(title, year):
    name = "film %s %s" % (norm(title), year)
    return _remember(name, lambda: _film_once(name, title, year)) or {}


def _film_once(name, title, year):
    """Wikipedia is asked once about a film, also when the Mac was off in between."""
    known = load("stories.json")
    if name not in known:
        found = posters.story(title, year)
        if not found:
            return None
        with lock:
            known = load("stories.json")
            for old in list(known)[:max(0, len(known) - 2000)]:
                del known[old]
            known[name] = found["story"]
            save("stories.json", known)
    return {"story": known[name], "from": "Wikipedia", "genres": [], "episodes": {}}


# ---------- streams ----------
def stream(channel_id):
    """What a stream looks like: the picture of a live video now, or the logo from the user's own
    list.
    """
    row = live._channels.get(str(channel_id))
    address = live.picture_of(row)[1] if row else ""
    if not address:
        return None
    if not row.get("web"):
        return _kept("logo " + address, lambda: _logo(address))
    when, known = _now.get(address, (0, None))
    if time.time() - when < 300:
        return known
    known = None
    for each in (address, address.replace("/hq720.jpg", "/mqdefault.jpg")):
        try:
            known = _logo(each)
            break
        except _FAILURES:
            continue
    if len(_now) > 60:
        _now.clear()
    _now[address] = time.time(), known
    return known


def _logo(address):
    with live._open_link(address, 8) as answer:
        if "404_preview" in answer.geturl():
            return None  # Twitch, when nobody is there
        data = answer.read(2_000_001)
    return _any(data) if len(data) <= 2_000_000 else None
