"""Casting: when nobody looks at you from a poster, the face for its hologram comes out of the film itself.

A screen that finds no face on a poster asks for an audition. This machine then takes a few pictures of the film, and an Apple TV or a Mac
chooses the star among them. One picture stays, the others are thrown away, and the film is never opened for this again.

This machine must stay cool, so it only does what costs next to nothing. It works at night, one film at a time, with one thread and a rest after
every picture, and before each one it asks again whether it is cool and nobody watches. It never decodes a scene, only the one picture that is
stored whole. A film stores one where the camera cuts, so a moment in which somebody speaks often gives the one who speaks.
Everything is from the first third: a hologram gives no ending away."""
import hashlib
import os
import re
import subprocess
import tempfile
import threading
import time
import traceback

from . import calm, catalog, discs, homework, library, paths, pieces, speak, watch
from .names import norm
from .net import Problem
from .state import config, load, lock, save

FILE = "casting.json"
SHOTS = 16              # pictures of one film
FEWEST = 5              # with less there is no choice
WAITING = 24            # films whose pictures wait for a screen. They take room on the disk
PATIENCE = float(os.environ.get("CASTING_PATIENCE", 2 * 86400))  # seconds an Apple TV or a Mac has the first choice, before a browser may choose
_BEGIN, _END = .05, .34  # the part of the film that is looked at
_REST = 3               # seconds after every picture
_AGAIN = 7 * 86400      # until a film that could not be read is tried again
_MOST = 20000
_known = {}             # name of the film -> {"asked"} and then {"shots", "made"} and then {"star": [picture, middle, from the top, width]} or {"nobody"}
_ready = threading.Event()


def _load():
    if not _ready.is_set():
        with lock:
            if not _ready.is_set():
                _known.update(load(FILE))
                _ready.set()


def _keep(name, told):
    with lock:
        if name not in _known and len(_known) >= _MOST:
            del _known[next(iter(_known))]
        _known[name] = told
        save(FILE, _known)


def _folder():
    return os.path.join(watch.STATE_DIR, "casting")


def _place(number):
    return os.path.join(_folder(), number + ".jpg")


def _throw(numbers):
    for number in numbers:
        try:
            os.remove(_place(number))
        except OSError:
            pass


# ---------- the moments ----------
def _speaks(cues, first, last):
    """The middle of the longest plain sentence between these two seconds, or nothing."""
    fine = [(end - begin, begin) for begin, end, words in cues
            if first <= begin < last and 1 <= end - begin <= 8 and len(words.split()) > 2 and not re.search(r"[\[\](){}♪#<>@]|www|\.com", words)]
    return max(fine)[1] + max(fine)[0] / 2 if fine else None


def _moments(path, found, folder):
    """A second in each part of the beginning of the film, where somebody speaks if there is a small file with the words beside it."""
    long = found["duration"]
    step = (_END - _BEGIN) * long / SHOTS
    parts = [(_BEGIN * long + i * step, _BEGIN * long + (i + 1) * step) for i in range(SHOTS)]
    for text in watch._texts(path, dict(found, text=[]), folder, {}):  # a small file beside the film says it all at once
        with open(os.path.join(folder, text["file"]), encoding="utf-8", errors="replace") as f:
            cues = speak._cues(f.read())
        if len(cues) > 50:
            yield from (_speaks(cues, *part) or sum(part) / 2 for part in parts)
            return
    yield from (sum(part) / 2 for part in parts)  # words inside a film are not read: that means reading the film too


def _shoot(path, second, out, hdr=False):
    """The stored picture right before this second. One picture is decoded, and nothing else."""
    try:
        speak._run("-threads", "1", *pieces.patient(path), "-ss", "%.2f" % second, "-noaccurate_seek", "-i", discs.whole(path), "-an", "-sn", "-frames:v", "1", "-vf", "scale='min(1920,iw)':-2" + (",eq=contrast=1.5:saturation=1.4" if hdr else ""), "-pix_fmt", "yuvj420p",
                   "-threads", "1", "-q:v", "4", out, most=30)
    except subprocess.TimeoutExpired:
        return False
    return os.path.isfile(out) and os.path.getsize(out) > 14000  # less than that is a black or an empty picture


def _may():
    return calm.rested() and not watch.busy()


def learn(name, row):
    """Takes the pictures of one film. True when there are enough. When it gets warm, or somebody watches, it stops at once and tries another night."""
    away = str(row.get("key", "")).startswith("putio:")
    shots, whole = [], False
    os.makedirs(_folder(), exist_ok=True)
    try:
        path = watch._video(row["key"]) if away else os.path.join(library.ROOT, row["file"])
        found = watch._inspect(path)
        hdr = bool(re.search(r"smpte2084|arib-std-b67", found["video"][0].get("rest", "")))  # its light is packed together, and looks gray without help
        with tempfile.TemporaryDirectory(dir=_folder()) as folder:
            for second in _moments(path, found, folder) if found["duration"] > 300 else ():
                if not _may():
                    break
                number, out = hashlib.sha256(("%s|%s|%.2f" % (name, row["key"] if away else row["file"], second)).encode()).hexdigest()[:16], os.path.join(folder, "shot.jpg")
                if _shoot(path, second, out, hdr):
                    os.replace(out, _place(number))
                    shots.append(number)
                time.sleep(_REST)
            else:
                whole = True
    except (OSError, ValueError, subprocess.SubprocessError, Problem):
        whole = True  # a film that cannot be read has no star
    shots = list(dict.fromkeys(shots))
    if len(shots) >= FEWEST:
        _keep(name, dict(_known.get(name, {}), shots=shots, made=int(time.time())))
        return True
    _throw(shots)
    if whole:
        _keep(name, dict(_known.get(name, {}), tried=int(time.time())))
    return False


# ---------- one after the other ----------
def _titles():
    """Every film and show, with its first episode. What lies on the disk comes before what lies on Put.io: from there, a film costs as much internet as a minute of watching."""
    from . import taste
    found = speak._titles()
    for row in sorted(catalog.away(), key=lambda row: (row.get("season") or 99, row.get("episode") or 0)):
        if row["kind"] in ("movie", "tv") and row.get("title") and not row.get("extra") and str(row.get("key", "")).startswith("putio:"):
            found.setdefault(taste.name_of(row["kind"], row["title"], row.get("year")), row)
    return found


def _next(titles):
    """The film that waits longest, while there is room for its pictures."""
    if sum("shots" in each for each in _known.values()) >= WAITING:
        return None
    waits = [(each.get("asked", 0), name) for name, each in _known.items()
             if name in titles and not {"shots", "star", "nobody"} & set(each) and time.time() - each.get("tried", 0) > _AGAIN]
    return min(waits)[1] if waits else None


def _forget(titles):
    if config["putio_key"] and not catalog.away():
        return  # Put.io did not answer yet, so nobody knows what is really gone
    with lock:
        gone = [name for name in _known if name not in titles]
        for name in gone:
            del _known[name]
        if gone:
            save(FILE, _known)
        kept = {number for each in _known.values() for number in each.get("shots", []) + each.get("star", [])[:1]}
    for file in os.listdir(_folder()) if os.path.isdir(_folder()) else []:
        if file.endswith(".jpg") and file[:-4] not in kept:
            os.remove(os.path.join(_folder(), file))


def worker():
    time.sleep(150)
    _load()
    while True:
        pause = 600
        try:
            if watch.ready() and not library.problem() and (paths.ON_MAC or time.localtime().tm_hour in homework.NIGHT) and _may():
                titles = _titles()
                name = _next(titles)
                if name:
                    learn(name, titles[name])
                    pause = 30
                elif titles:
                    _forget(titles)
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        time.sleep(pause)


# ---------- for the screens ----------
def _name(body):
    from . import taste
    kind, title = body.get("kind"), body.get("title")
    name = taste.name_of(kind, title, body.get("year")) if kind in ("movie", "tv") and isinstance(title, str) and 0 < len(norm(title)) <= 200 else ""
    if name not in taste._titles():
        raise Problem("Bad request")
    return name


def ask(body):
    """A screen found nobody on this poster. An Apple TV and a Mac are sure about it, a browser is not."""
    _load()
    name = _name(body)
    known = _known.get(name)
    if not known or body.get("sure") is True and not known.get("sure"):
        _keep(name, dict(known or {"asked": int(time.time())}, **({"sure": True} if body.get("sure") is True else {})))


def choose(body):
    """A screen chose the star: {"shot", "face"}, or no shot when nobody was good enough. The other pictures go."""
    _load()
    name, shot, at = _name(body), body.get("shot"), body.get("face")
    known = _known.get(name, {})
    fine = shot in known.get("shots", []) and isinstance(at, list) and len(at) == 3 and all(type(each) in (int, float) and 0 <= each <= 1 for each in at) and at[2] >= .04
    if "shots" not in known or shot and not fine:
        raise Problem("Bad request")
    _keep(name, dict({each: known[each] for each in ("asked", "sure") if each in known}, **({"star": [shot] + [round(each, 3) for each in at]} if shot else {"nobody": int(time.time())})))
    _throw(number for number in known["shots"] if number != shot)


def found_on_poster(name):
    """Somebody with better eyes saw a face on the poster after all. The poster always comes first."""
    _load()
    known = _known.get(name)
    if known:
        with lock:
            del _known[name]
            save(FILE, _known)
        _throw(known.get("shots", []) + known.get("star", [])[:1])


def for_screens():
    """"stars": {film: [picture, middle, from the top, width]}. "casting": {film: its pictures that wait for a choice}. "late": those that waited long,
    so a browser may choose too. "asked": the posters without anybody on them, so no Apple TV or Mac looks at them twice."""
    _load()
    with lock:
        waits = {name: each["shots"] for name, each in _known.items() if "shots" in each}
        return {"stars": {name: each["star"] for name, each in _known.items() if "star" in each}, "casting": waits,
                "late": [name for name in waits if time.time() - _known[name]["made"] >= PATIENCE], "asked": [name for name, each in _known.items() if each.get("sure")]}


def picture(number):
    if not re.fullmatch(r"[0-9a-f]{16}", str(number)):
        return None
    try:
        with open(_place(number), "rb") as f:
            return f.read(), "image/jpeg"
    except OSError:
        return None
