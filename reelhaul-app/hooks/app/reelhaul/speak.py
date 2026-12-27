"""The poster speaks: one line of the film in its own voice, for whoever presses the button.

The words are only used to find a good moment: a short sentence with silence around it, early in the
film, that gives nothing away.
It is cut out of the user's own copy, once, while the machine is cool and nobody watches. A film
without such a moment has no button.
"""
import hashlib
import math
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import traceback
from array import array

from . import calm, catalog, discs, homework, library, paths, taste, watch
from .names import VIDEO, ext_of
from .net import Problem
from .state import config, load, lock, save

FILE = "speaks.json"
_REST = 20              # seconds between two films, so nothing gets warm
_AGAIN = 7 * 86400  # until a film without a good moment is tried again. Its subtitles may have come
_TRIES = 4              # moments that are tried in one film
_WINDOW = 900           # seconds of a film that are read when its words are inside it
_known = {}  # name of the film -> {"file", "at": when that was changed, "tried", "id", "light"}
_ready = threading.Event()
_TELLS = re.compile(
    r"(?i)\b(?:dead|die[ds]?|dying|kill\w*|murder\w*|shot|funeral|suicide|pregnant|(?:your|my|his|her) (?:father|mother|son|daughter|brother|sister|twin)|it was (?:you|him|her)|marry|married|cancer|betray\w*|traitor|undercover)\b"
)


def _load():
    if not _ready.is_set():
        with lock:
            if not _ready.is_set():
                _known.update(load(FILE))
                _ready.set()


def _folder():
    return os.path.join(watch.STATE_DIR, "speaks")


def _clip(number):
    return os.path.join(_folder(), number + ".m4a")


# ---------- the moment ----------
def _second(words):
    return sum(float(part) * 60 ** i for i, part in enumerate(reversed(words.split(":"))))


def _cues(text):
    """[(begin, end, words)] of subtitles."""
    found = re.findall(
        r"((?:\d+:)?\d\d:\d\d\.\d{3}) --> ((?:\d+:)?\d\d:\d\d\.\d{3})[^\n]*\n((?:[^\n]+\n?)*)",
        text.replace("\r", ""),
    )
    return [
        (
            _second(begin),
            _second(end),
            re.sub(r"\s+", " ", re.sub(r"<[^>]*>|\{[^}]*\}", "", words)).strip(),
        )
        for begin, end, words in found
    ]


def moments(cues, first=0, last=math.inf):
    """The good ones, the best first: [(begin, end)]. A whole short sentence of one person, with
    silence before and after it.
    """
    good = []
    for i, (begin, end, words) in enumerate(cues):
        before = begin - cues[i - 1][1] if i else 9
        after = cues[i + 1][0] - end if i + 1 < len(cues) else 9
        count = len(words.split())
        if (
            not first <= begin <= last
            or not 3 <= count <= 11
            or not 1 <= end - begin <= 5
            or before < .5
            or after < .4
        ):
            continue
        if (
            not re.search(r"\w[.!?][\"'”’]?$", words)
            or words.endswith("...")
            or not words.lstrip("\"'“‘¿¡")[:1].isupper()
        ):
            continue  # half a sentence
        if (
            re.search(
                r"[\[\](){}♪#*:<>@/\d]|^[-–—]|\s[-–—]\s|\.\.\.|…|www|(?i:subtitle|sync|\.com)",
                words,
            )
            or words.isupper()
            or _TELLS.search(words)
        ):
            # a sound, a song, two people, a sign, whoever made the words, or too much said
            continue
        good.append(
            (
                min(before, 2) + min(after, 2) + (1.5 if words[-1] in "!?" else 0) + (
                    1 if 4 <= count <= 8 else 0
                ),
                begin,
                end,
            )
        )
    return [(begin, end) for _, begin, end in sorted(good, key=lambda each: (-each[0], each[1]))]


def _run(*command, most=120):
    return subprocess.run(
        [
            shutil.which("nice") or "nice", "-n", "19", watch.FFMPEG, "-hide_banner", "-nostdin",
            "-loglevel", "error", "-y", *command
        ],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=most,
    )


def _said(path, found, folder, sound):
    """[(cues, the first second, the last one)] of the subtitles that say what is heard. A small
    file first, then a part of the film itself.
    """
    long = found["duration"]
    plain = lambda each: (each["language"] != (sound["language"] or "en"), each.get("role") != "")
    for text in sorted(
        (
            each
            for each in watch._texts(path, dict(found, text=[]), folder, {})
            if each["role"] in ("", "sounds")
        ),
        key=plain,
    ):
        with open(os.path.join(folder, text["file"]), encoding="utf-8", errors="replace") as f:
            yield _cues(f.read()), long * .08, long * .4
    inside = [
        dict(each, role=watch._role(each))
        for each in found["text"]
        if each["codec"] in ("subrip", "ass", "ssa", "webvtt", "mov_text", "text")
    ]
    inside = sorted((each for each in inside if each["role"] in ("", "sounds")), key=plain)
    if inside:
        begin, out = long * .12, os.path.join(folder, "inside.vtt")
        _run(
            "-ss",
            "%.1f" % begin,
            "-t",
            "%d" % min(_WINDOW, long * .28),
            "-i",
            discs.whole(path),
            "-map",
            "0:%d" % inside[0]["index"],
            "-c:s",
            "webvtt",
            "-f",
            "webvtt",
            out,
            most=300,
        )
        if os.path.exists(out):
            with open(out, encoding="utf-8", errors="replace") as f:
                yield [
                    (a + begin, b + begin, words) for a, b, words in _cues(f.read())
                ], begin, long * .4


def _cut(path, sound, begin, end, out):
    """The voice alone where the film keeps it apart, as loud as every other one. Gives the light of
    the face: ten numbers a second, or nothing when it is silent.
    """
    long = end - begin + .8
    middle = (
        "pan=stereo|c0=FC+0.3*FL|c1=FC+0.3*FR,"
        if re.search(r"\b[567]\.1", sound.get("rest", ""))
        else ""
    )
    _run(
        "-ss",
        "%.2f" % max(0, begin - .3),
        "-t",
        "%.2f" % long,
        "-i",
        discs.whole(path),
        "-map",
        "0:%d" % sound["index"],
        "-vn",
        "-sn",
        "-af",
        "%sloudnorm=I=-18:TP=-2,aresample=48000,afade=t=in:d=0.15,afade=t=out:st=%.2f:d=0.35" % (
            middle, long - .35
        ),
        "-ac",
        "2",
        "-c:a",
        "aac_at" if paths.ON_MAC else "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        out,
    )
    dots = array(
        "h",
        _run(
            "-i", out, "-ac", "1", "-ar", "8000", "-c:a", "pcm_s16le", "-f", "s16le", "-"
        ).stdout[:160000] if os.path.exists(out) else b"",
    )
    parts = [
        math.sqrt(sum(dot * dot for dot in dots[i:i + 800]) / 800)
        for i in range(0, len(dots) - 799, 800)
    ]
    top = max(parts, default=0)
    return "".join(str(round(part / top * 9)) for part in parts) if top > 500 else ""


def learn(name, row):
    """Finds the moment of one film and keeps it. True when there is one."""
    _load()
    path = os.path.join(library.ROOT, row["file"])
    told = {"file": row["file"], "at": homework._changed(row["file"]), "tried": int(time.time())}
    os.makedirs(_folder(), exist_ok=True)
    try:
        found = watch._inspect(path)
        sound = watch._audio(found)
        with tempfile.TemporaryDirectory(dir=_folder()) as folder:
            for cues, first, last in _said(
                path, found, folder, sound
            ) if sound and found["duration"] > 300 else ():
                for begin, end in moments(cues, first, last)[:_TRIES]:
                    out = os.path.join(folder, "line.m4a")
                    light = _cut(path, sound, begin, end, out)
                    if light:
                        told.update(
                            id=hashlib.sha256(
                                ("%s|%s|%.2f" % (name, told["at"], begin)).encode()
                            ).hexdigest()[:16],
                            light=light,
                        )
                        os.replace(out, _clip(told["id"]))
                        break
                if "id" in told:
                    break
    except (OSError, ValueError, subprocess.SubprocessError, Problem):
        pass  # a film that cannot be read has no voice
    with lock:
        _known[name] = told
        save(FILE, _known)
    return "id" in told


# ---------- one after the other ----------
def _titles():
    """Every film on the disk, and of every show its first episode, because that one gives the least
    away.
    """
    found = {}
    for row in sorted(
        catalog.at_home(), key=lambda row: (row.get("season") or 99, row.get("episode") or 0)
    ):
        if (
            row["kind"] in ("movie", "tv")
            and row.get("title")
            and not row.get("extra")
            and not row.get("worse")
            and ext_of(row["file"]) in VIDEO
        ):
            found.setdefault(taste.name_of(row["kind"], row["title"], row.get("year")), row)
    return found


def _next(titles):
    for name, row in sorted(
        titles.items(), key=lambda each: str(each[1].get("created")), reverse=True
    ):
        known = _known.get(name, {})
        fresh = (
            known.get("file") == row["file"] and known.get("at") == homework._changed(row["file"])
        )
        if not fresh or "id" not in known and time.time() - known["tried"] > _AGAIN:
            return name, row
    return None


def _forget(titles):
    with lock:
        gone = [name for name in _known if name not in titles]
        for name in gone:
            del _known[name]
        if gone:
            save(FILE, _known)
        kept = {each["id"] + ".m4a" for each in _known.values() if "id" in each}
    for name in os.listdir(_folder()) if os.path.isdir(_folder()) else []:
        if name.endswith(".m4a") and name not in kept:
            os.remove(os.path.join(_folder(), name))


def worker():
    time.sleep(120)
    _load()
    while True:
        pause = 600
        try:
            if (
                config["speaks"]
                and watch.ready()
                and not library.problem()
                and (paths.ON_MAC or time.localtime().tm_hour in homework.NIGHT)
                and calm.rested()
                and not watch.busy()
            ):
                titles = _titles()
                one = _next(titles)
                if one:
                    learn(*one)
                    pause = _REST
                elif titles:
                    _forget(titles)
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        time.sleep(pause)


# ---------- for the screens ----------
def for_screens():
    """{"movie:Some Film:1982": [the name of its line, how bright the face is, ten times a second]}.
    Empty when it is switched off.
    """
    _load()
    with lock:
        return (
            {name: [each["id"], each["light"]] for name, each in _known.items() if "id" in each}
            if config["speaks"]
            else {}
        )


def line(number):
    """(the file, its type) or None."""
    if (
        not config["speaks"]
        or not re.fullmatch(r"[0-9a-f]{16}", str(number))
        or not os.path.isfile(_clip(number))
    ):
        return None
    return _clip(number), "audio/mp4"
