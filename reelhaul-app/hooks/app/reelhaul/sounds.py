"""Music and audiobooks: what is on the disk, as albums and books, and what people made of it:
playlists, and the place in a book.

The files stay where they are. Every file is read once, slowly in the background, for its name, its
length and its chapters.
A screen gets the file itself, which costs almost nothing. Only a kind that the screen does not know
is made into one it knows, once.
What loses nothing stays that way. How loud a song is gets measured too, so that one album does not
shout after another.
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

from . import calm, library, paths, quality, watch
from .names import AUDIO, READ, YEAR, ext_of, folder_name, norm, spaced
from .net import Problem
from .state import STATE_DIR, load, lock, save

KINDS = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".m4b": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".oga": "audio/ogg",
    ".aiff": "audio/aiff",
    ".aif": "audio/aiff",
}
_PICTURES = ("cover", "folder", "front", "album", "artwork")
_MADE = os.path.join(STATE_DIR, "songs")
_SLEEVES = os.path.join(STATE_DIR, "sleeves")
_KEPT = 60  # songs that were made for a screen
# sound that has lost nothing
_WHOLE = re.compile(
    r"^(?:flac|alac|ape|wavpack|wmalossless|tta|tak|dst|truehd|mlp|pcm_\w+|dsd_\w+)$"
)
# how loud an album may be, in LUFS. What is louder is turned down, what is softer was meant that
# way
_EVEN = -16
# a folder with such a name is no album and no book
_DRAWER = {"music", "songs", "audio", "mp3", "audiobooks", "books", "downloads"}
_DISC = re.compile(r"(?i)^(?:cd|dis[ck]|part)[ ._-]?\d+$")
_tags = {}  # file -> [when it was changed, what it says about itself]
_made = {"version": 0, "albums": [], "books": [], "files": {}, "groups": {}}
_wake, _making, _reading = threading.Event(), threading.Lock(), threading.Lock()


def version():
    return _made["version"]


def _id(text):
    return hashlib.sha256(text.encode()).hexdigest()[:12]


# ---------- reading ----------
def _ask(path):
    """What a sound file says about itself."""
    said = subprocess.run(
        [
            shutil.which("nice") or "nice", "-n", "19", watch.FFMPEG, "-hide_banner", "-nostdin",
            "-i", path
        ],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=60,
    ).stderr
    length = re.search(r"Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)", said)
    head = said.split("Duration:")[0]
    more = said.partition("Stream #")[2]  # an Ogg file keeps its words with the stream
    words = {}
    for name, value in re.findall(
        r"^\s{2,}([A-Za-z_\- ]+?)\s*: (.+)$", head + more.split("\nAt least one")[0], re.M
    ):
        words.setdefault(name.strip().lower(), value.strip())
    parts = [
        [round(float(begin), 2), round(float(end), 2), name.strip()]
        for begin, end, name in re.findall(
            r"Chapter #\d+:\d+: start (-?\d+(?:\.\d+)?), end (\d+(?:\.\d+)?)[ \t]*(?:\n\s+Metadata:\s*\n\s+title\s+: ([^\n]*))?",
            said,
        )
    ]
    codec = re.search(r"Audio: (\w+)", said)
    number = lambda name: int((re.match(r"\d+", words.get(name, "")) or ["0"])[0])
    return {
        "title": words.get("title", ""),
        "artist": words.get("artist", ""),
        "by": words.get("album_artist") or words.get("album artist", ""),
        "album": words.get("album", ""),
        "track": number("track"),
        "disc": number("disc"),
        "year": (
            re.search(r"\b(?:1[5-9]|20)\d\d\b", words.get("date") or words.get("year", "")) or [""]
        )[0],
        "genre": words.get("genre", ""),
        "story": (words.get("description") or words.get("synopsis") or "")[:600],
        "codec": codec[1] if codec else "",
        "loud": _said_loud(words),
        "picture": "attached pic" in said,
        "length": int(length[1]) * 3600 + int(length[2]) * 60 + float(length[3]) if length else 0,
        "parts": parts,
    }


def _said_loud(words):
    """How loud a song is, when it says so itself. ReplayGain counts from -18."""
    found = re.match(r"([-+]?\d+(?:\.\d+)?) dB", words.get("replaygain_track_gain", ""))
    return round(-18 - float(found[1]), 1) if found else None


def _listen(path):
    """How loud a song is, in LUFS. None when it cannot be told."""
    said = subprocess.run(
        [
            shutil.which("nice") or "nice",
            "-n",
            "19",
            watch.FFMPEG,
            "-hide_banner",
            "-nostdin",
            "-nostats",
            "-threads",
            "1",
            "-i",
            path,
            "-map",
            "0:a:0",
            "-vn",
            "-af",
            "ebur128=framelog=quiet",
            "-f",
            "null",
            "-",
        ],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=300,
    ).stderr
    found = re.findall(r"\bI:\s+(-?\d+(?:\.\d+)?) LUFS", said)
    return round(float(found[-1]), 1) if found and float(found[-1]) > -69 else None


def _measure(most=25):
    """Listens to a few songs that nobody measured yet. It rests as long as it works, and stops for
    a film or a warm machine.
    """
    done = 0
    for row in _rows():
        changed, says = _tags.get(row["file"], (0, {}))
        if (
            done >= most
            or watch._wanted
            or watch.busy()
            or calm.work() > 50
            or (calm.warm() or 0) > calm.WARM
        ):
            break
        if (
            row["kind"] != "music"
            or not says.get("codec")
            or says.get("loud") is not None
            or says.get("heard")
        ):
            continue
        begun = time.time()
        try:
            says["loud"] = _listen(os.path.join(library.ROOT, row["file"]))
        except (OSError, subprocess.SubprocessError):
            pass
        says["heard"] = True  # once is enough, also when it could not be told
        done += 1
        time.sleep(min(20, time.time() - begun))
    if done:
        save("sounds.json", _tags)
        sort()
    return done


def _softer(says):
    """How much of its loudness an album keeps, from 0 to 1. The whole album gets the same, so it
    stays as it was made.
    """
    known = [
        (each["loud"], each.get("length") or 1) for each in says if each.get("loud") is not None
    ]
    if not known or len(known) < len(says):
        return 1
    loud = 10 * math.log10(
        sum(10 ** (one / 10) * length for one, length in known) / sum(length for _, length in known)
    )
    return round(max(.2, min(1, 10 ** ((_EVEN - loud) / 20))), 3)


def _rows():
    return [
        row
        for row in library.found["others"]
        if row["kind"] in ("music", "books") and ext_of(row["file"]) in AUDIO | READ
    ]


def _changed(file):
    try:
        return int(os.path.getmtime(os.path.join(library.ROOT, file)))
    except OSError:
        return 0


def worker():
    try:
        _tags.update(load("sounds.json"))
    except ValueError:
        pass
    before = None
    while True:
        try:
            now = (
                [(row["file"], row["created"]) for row in _rows()]
                if not library.problem()
                else None
            )
            if (
                now is not None
                and (now != before or any(row["file"] not in _tags for row in _rows()))
            ):
                _read_all()
                before = now
            elif now and watch.ready() and _measure():
                _wake.set()
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
        _wake.wait(10)
        _wake.clear()


def _read_all():
    """One file at a time. What is known already shows at once, and the rest joins every few
    seconds.
    """
    rows = _rows()
    sort()
    here, new, shown = {row["file"] for row in rows}, 0, time.time()
    for row in rows:
        changed = _changed(row["file"])
        if _tags.get(row["file"], [None])[0] == changed:
            continue
        while watch._wanted or (calm.warm() or 0) > 70:
            time.sleep(2)
        try:
            says = _ask(os.path.join(library.ROOT, row["file"])) if watch.ready() else {}
        except (OSError, subprocess.SubprocessError):
            says = {}
        _tags[row["file"]] = [changed, says]
        new += 1
        time.sleep(.02)
        if time.time() - shown > 5:
            sort()
            shown = time.time()
    gone = [file for file in _tags if file not in here]
    for file in gone:
        del _tags[file]
    if new or gone:
        save("sounds.json", _tags)
        sort()


# ---------- albums and books ----------
def _most(values):
    """What most of them say, or an empty text."""
    values = [value for value in values if value]
    return (
        max(values, key=lambda value: (values.count(value), -values.index(value))) if values else ""
    )


# "01 Morning" is the first song, "99 Balloons" is a name
_TRACK = re.compile(r"^0\d{1,2}[ ._-]+(?=\D)")


def _nice(name):
    """A file name as a person would write it: without its number in front."""
    return (
        re.sub(r"^(?:\d{1,2}[ ._-]+)?\d{1,3}[ ._-]+(?=\D)", "", spaced(name)).strip(" -")
        or spaced(name)
    )


def _group(row, says):
    """The album or book a file belongs to: its folder, and for a loose file what it says itself."""
    around = [part for part in row["path"] if not _DISC.match(part)]
    top = [part for part in library.shelf(row["kind"]).split("/") if part]
    if row["kind"] == "books" and ext_of(row["file"]) in READ:
        beside = [
            each for each in _rows() if each["path"] == row["path"] and ext_of(each["file"]) in READ
        ]
        if (
            len(beside) == 1
            or len({_tags.get(each["file"], [0, {}])[1].get("album") for each in beside}) > 1
            or not says.get("album")
        ):
            # one file is one book, unless several of them say they are the same one
            return "file:" + row["file"]
    if not around or around == top or around[-1].lower() in _DRAWER:
        return (
            "loose:%s|%s" % (norm(says.get("by") or says.get("artist") or ""), norm(says["album"]))
            if says.get("album")
            else "loose:"
            if row["kind"] == "music"
            else "file:" + row["file"]
        )
    return "folder:" + "/".join(around)


def _order(row):
    says = _tags.get(row["file"], [0, {}])[1]
    disc = next(
        (int(re.search(r"\d+", part)[0]) for part in reversed(row["path"]) if _DISC.match(part)), 0
    )
    number = re.match(r"\s*(\d{1,3})\b", row["name"])
    return (
        says.get("disc") or disc,
        says.get("track") or (int(number[1]) if number else 0),
        re.sub(r"\d+", lambda found: found[0].zfill(5), row["name"].lower()),
    )


def sort():
    """Makes albums and books of everything that is known now."""
    with _reading:
        groups = {}
        for row in _rows():
            groups.setdefault(
                (row["kind"], _group(row, _tags.get(row["file"], [0, {}])[1])), []
            ).append(row)
        albums, books, files, inside = [], [], {}, {}
        for (kind, name), rows in groups.items():
            rows.sort(key=_order)
            made = _album(name, rows) if kind == "music" else _book(name, rows)
            (albums if kind == "music" else books).append(made)
            inside[made["id"]] = [row["file"] for row in rows]
            files.update((_id(row["file"]), row["file"]) for row in rows)
        albums.sort(key=lambda each: (each["title"] == "Loose songs", each["title"].lower()))
        books.sort(key=lambda each: each["title"].lower())
        if (albums, books) != (_made["albums"], _made["books"]):
            _made.update(
                albums=albums, books=books, files=files, groups=inside, version=_made["version"] + 1
            )


def _words(name, rows, says):
    """(title, by, year) of an album or book."""
    folder = name[7:].split("/") if name.startswith("folder:") else []
    title = (
        _most([each.get("album") for each in says]) or (folder_name(folder[-1]) if folder else "")
    )
    by = _most([each.get("by") for each in says])
    if not by:
        names = [each.get("artist") for each in says if each.get("artist")]
        by = names[0] if len({norm(each) for each in names}) == 1 else ""
        if (
            not by
            and len(folder) > 1
            and folder[-2].lower() not in _DRAWER
            and "/".join(folder[:-1]) not in [
                library.shelf(kind) for kind in ("music", "books", "other")
            ]
        ):
            by = folder_name(folder[-2])
        elif len({norm(each) for each in names}) > 1:
            by = "All sorts of people"
    year = (
        _most([each.get("year") for each in says]) or (YEAR.search(folder[-1]) or [""])[0]
        if folder
        else _most([each.get("year") for each in says])
    )
    if not says[0].get("album") and folder and " - " in title:  # "Artist - Album (1974)"
        first, _, rest = title.partition(" - ")
        by, title = by or first.strip(), rest.strip()
    title = _TRACK.sub("", title) or title
    title = (
        re.sub(r"\s*[(\[]?(?:19|20)\d\d[)\]]?\s*$", "", title).strip(" -") or title
        if folder and not _most([each.get("album") for each in says])
        else title
    )
    return title, by, year


def _album(name, rows):
    says = [_tags.get(row["file"], [0, {}])[1] for row in rows]
    title, by, year = _words(name, rows, says)
    softer = _softer(says)
    songs = [
        {
            "id": _id(row["file"]),
            "name": _TRACK.sub("", each.get("title") or "") or _nice(row["extra"]),
            "artist": each.get("artist") or by,
            "length": round(each.get("length") or 0, 1),
            "type": KINDS.get(ext_of(row["file"]), ""),
            "codec": each.get("codec", ""),
            "loud": softer,
        }
        for row, each in zip(rows, says)
    ]
    return {
        "id": _id("album:" + name),
        "title": title or "Loose songs",
        "artist": by,
        "year": year,
        "cover": _has_cover(rows, says),
        "songs": songs,
        "added": max(row["created"] for row in rows),
    }


def _book(name, rows):
    says = [_tags.get(row["file"], [0, {}])[1] for row in rows]
    title, by, year = _words(name, rows, says)
    parts = []
    for row, each in zip(rows, says):
        file, length = _id(row["file"]), each.get("length") or 0
        kind = {
            "file": file, "type": KINDS.get(ext_of(row["file"]), ""), "codec": each.get("codec", "")
        }
        if len(each.get("parts", [])) > 1:
            parts += [
                dict(
                    kind,
                    name=label or "Chapter %d" % (len(parts) + i + 1),
                    length=round(end - begin, 1),
                    **{"from": begin}
                )
                for i, (begin, end, label) in enumerate(each["parts"])
                if end - begin > .5
            ]
        else:
            label = (
                each.get("title")
                if len(rows) > 1 and norm(each.get("title", "")) != norm(title)
                else ""
            )
            parts.append(
                dict(
                    kind,
                    name=label or (
                        _nice(row["extra"])
                        if len(rows) > 1 and re.search(r"[^\W\d_]{3}", _nice(row["extra"]))
                        else "Chapter %d" % (len(parts) + 1)
                    ),
                    length=round(length, 1),
                    **{"from": 0}
                )
            )
    if not title and len(rows) == 1:
        own = _nice(os.path.splitext(rows[0]["name"])[0])
        title = says[0].get("title") or own
        if not says[0].get("title") and " - " in own and not by:
            by, _, title = (each.strip() for each in own.partition(" - "))
    return {
        "id": _id("book:" + name),
        "title": title or "A book without a name",
        "by": by,
        "year": year,
        "story": _most([each.get("story") for each in says]),
        "cover": _has_cover(rows, says),
        "parts": parts,
        "added": max(row["created"] for row in rows),
    }


# ---------- pictures ----------
def _beside(rows):
    """A picture that lies next to the songs, or one folder higher."""
    for folder in dict.fromkeys(os.path.dirname(row["file"]) for row in rows[:40]):
        for place in (folder, os.path.dirname(folder)) if _DISC.match(
            os.path.basename(folder)
        ) else (folder,):
            if not place:
                continue
            try:
                names = [
                    name
                    for name in os.listdir(os.path.join(library.ROOT, place))
                    if ext_of(name) in (".jpg", ".jpeg", ".png", ".webp")
                    and not name.startswith(".")
                ]
            except OSError:
                continue
            named = (
                [name for name in names if any(word in name.lower() for word in _PICTURES)]
                or (names if len(names) == 1 else [])
            )
            if named:
                return os.path.join(
                    place,
                    min(
                        named,
                        key=lambda name: [
                            word in name.lower() for word in _PICTURES
                        ].index(True) if any(word in name.lower() for word in _PICTURES) else 9,
                    ),
                )
    return ""


def _has_cover(rows, says):
    return bool(any(each.get("picture") for each in says) or _beside(rows))


def _bars(dots, side):
    """How much of a small grey picture is a plain black or white bar: (left and right, above and
    below), in lines on both sides. A picture on a white page has them all around, and keeps them.
    """

    def plain(line):
        return max(line) - min(line) < 24 and (max(line) < 28 or min(line) > 227)

    rows = [dots[at * side:(at + 1) * side] for at in range(side)]
    found = []
    for lines in (list(zip(*rows)), rows):
        ends = [
            next((i for i, line in enumerate(each) if not plain(line)), side)
            for each in (lines, lines[::-1])
        ]
        found.append(min(ends) if min(ends) < side * .4 else 0)
    across, high = found
    return (across, high) if (across < 2) != (high < 2) else (0, 0)


def _bare(picture):
    """The same cover without the bars that somebody left in it. Returns where it is."""
    side = 100
    start = [
        shutil.which("nice") or "nice", "-n", "19", watch.FFMPEG, "-hide_banner", "-nostdin",
        "-loglevel", "error", "-y", "-i", picture, "-frames:v", "1", "-vf"
    ]
    quiet = {"stdin": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "timeout": 30}
    try:
        dots = subprocess.run(
            [*start, "scale=%d:%d:flags=area" % (side, side), "-pix_fmt", "gray", "-f", "rawvideo",
             "-"], stdout=subprocess.PIPE, **quiet
        ).stdout
        across, high = _bars(dots, side) if len(dots) == side * side else (0, 0)
        if not across + high:
            return picture
        # one line more, where the bar melts into the picture
        x, y = [(each + 1) / side if each else 0 for each in (across, high)]
        better = picture + ".bare.jpg"
        subprocess.run(
            [*start, "crop=iw*%.3f:ih*%.3f" % (1 - 2 * x, 1 - 2 * y), "-q:v", "3", better],
            stdout=subprocess.DEVNULL, **quiet
        )
        return better if os.path.isfile(better) and os.path.getsize(better) > 200 else picture
    except subprocess.SubprocessError:
        return picture


def sleeve(number):
    """(the cover of this album or book, its type) or None."""
    files = _made["groups"].get(str(number))
    if not files or not watch.ready():
        return None
    inside = next((file for file in files if _tags.get(file, [0, {}])[1].get("picture")), "")
    source = _beside([{"file": file} for file in files]) or inside
    if not source:
        return None
    kept = os.path.join(
        _SLEEVES, _id("%s|%s|%d|bare" % (number, source, _changed(source))) + ".jpg"
    )
    if not os.path.isfile(kept):
        os.makedirs(_SLEEVES, exist_ok=True)
        with _making, tempfile.TemporaryDirectory(dir=_SLEEVES) as folder:
            shot = os.path.join(folder, "one.jpg")
            for each in dict.fromkeys(filter(None, (source, inside))):
                try:
                    subprocess.run(
                        [
                            shutil.which("nice") or "nice",
                            "-n",
                            "19",
                            watch.FFMPEG,
                            "-hide_banner",
                            "-nostdin",
                            "-loglevel",
                            "error",
                            "-y",
                            "-i",
                            os.path.join(library.ROOT, each),
                            "-an",
                            "-frames:v",
                            "1",
                            "-vf",
                            "scale='min(900,iw)':-2",
                            "-pix_fmt",
                            "yuvj420p",
                            "-q:v",
                            "3",
                            shot,
                        ],
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=30,
                    )
                except subprocess.SubprocessError:
                    continue
                if os.path.isfile(shot) and os.path.getsize(shot) > 200:
                    os.replace(_bare(shot), kept)
                    break
    try:
        with open(kept, "rb") as f:
            return f.read(), "image/jpeg"
    except OSError:
        return None


# ---------- playing ----------
def song(number, known=True):
    """(the path of a song or chapter, its type). When the screen does not know this kind of file,
    one that every screen knows is made first.
    """
    file = _made["files"].get(str(number))
    path = file and os.path.realpath(os.path.join(library.ROOT, file))
    if (
        not path
        or not path.startswith(os.path.realpath(library.ROOT) + os.sep)
        or not os.path.isfile(path)
    ):
        return None
    kind = KINDS.get(ext_of(path))
    if known and kind:
        return path, kind
    return _make(file, path)


def _make(file, path):
    if not watch.ready():
        return None
    os.makedirs(_MADE, exist_ok=True)
    codec = _tags.get(file, [0, {}])[1].get("codec", "")
    whole = bool(_WHOLE.match(codec))
    out = os.path.join(
        _MADE, _id("%s|%d" % (file, _changed(file))) + (".flac" if whole else ".m4a")
    )
    way = (
        [
            "-af",
            quality.BLOCKS,
            "-c:a",
            "flac",
            *(["-ar", "88200"] if codec.startswith(("dsd", "dst")) else []),
            "-f",
            "flac",
        ]
        if whole
        else [
            "-ac",
            "2",
            "-c:a",
            "aac_at" if paths.ON_MAC else "aac",
            "-b:a",
            "256k",
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
        ]
    )
    with _making:
        if not os.path.isfile(out):
            if shutil.disk_usage(_MADE).free < 2e9:
                return None
            done = subprocess.run(
                [
                    shutil.which("nice") or "nice",
                    "-n",
                    "15",
                    watch.FFMPEG,
                    "-hide_banner",
                    "-nostdin",
                    "-loglevel",
                    "error",
                    "-y",
                    "-threads",
                    "1",
                    "-i",
                    path,
                    "-map",
                    "0:a:0",
                    "-vn",
                    *way,
                    out + ".new",
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=900,
            )
            if done.returncode:
                if os.path.exists(out + ".new"):
                    os.remove(out + ".new")
                return None
            os.replace(out + ".new", out)
        os.utime(out)
        old = sorted(
            (os.path.join(_MADE, name) for name in os.listdir(_MADE)), key=os.path.getmtime
        )
        for each in old[:-_KEPT]:
            os.remove(each)
    return out, "audio/flac" if whole else "audio/mp4"


# ---------- playlists ----------
def _lists():
    known = load("playlists.json")
    return known if isinstance(known.get("lists"), list) else {"lists": [], "spins": []}


def music():
    """Everything the music page shows."""
    known = _lists()
    return {
        "version": version(),
        "albums": _made["albums"],
        "lists": [
            {"id": each["id"], "name": each["name"], "songs": _found_again(each["songs"])}
            for each in known["lists"]
        ],
        "spins": known.get("spins", []),
    }


def _found_again(songs):
    """The songs of a playlist that are there now. One that was moved to another folder is found by
    its name.
    """
    names, result = None, []
    for number, name, artist in songs:
        if number not in _made["files"]:
            if names is None:
                names = {
                    (norm(song["name"]), norm(song["artist"])): song["id"]
                    for album in _made["albums"]
                    for song in album["songs"]
                }
            number = names.get((norm(name), norm(artist)))
        if number and number not in result:
            result.append(number)
    return result


def change(body):
    """One change to one playlist. Two people can change them at the same time, because only the
    change travels.
    """
    what, number, song = body.get("do"), body.get("id"), body.get("song")
    name = re.sub(r"\s+", " ", str(body.get("name") or "")).strip()[:60]
    with lock:
        known = _lists()
        lists = known["lists"]
        mine = next((each for each in lists if each["id"] == number), None)
        if what != "new" and not mine:
            raise Problem("That playlist is gone")
        if what in ("new", "rename") and not name:
            raise Problem("Give it a name first")
        if what == "new":
            mine = {
                "id": max([each["id"] for each in lists], default=0) + 1, "name": name, "songs": []
            }
            lists.append(mine)
        elif what == "rename":
            mine["name"] = name
        elif what == "delete":
            lists.remove(mine)
        elif what not in ("add", "take"):
            raise Problem("Bad request")
        if song and what in ("new", "add"):
            found = next(
                (
                    each
                    for album in _made["albums"]
                    for each in album["songs"]
                    if each["id"] == song
                ),
                None,
            )
            if not found:
                raise Problem("That song is gone")
            if song not in _found_again(mine["songs"]):
                mine["songs"].append([song, found["name"], found["artist"]])
        if what == "take":
            names = [
                each["name"]
                for album in _made["albums"]
                for each in album["songs"]
                if each["id"] == song
            ]
            mine["songs"] = [
                each
                for each in mine["songs"]
                if each[0] != song and not (each[0] not in _made["files"] and each[1] in names)
            ]
        save("playlists.json", known)
        _made["version"] += 1
    return dict(music(), id=mine["id"])


def spun(number):
    """This record was played last."""
    if str(number) not in _made["groups"]:
        return
    with lock:
        known = _lists()
        known["spins"] = (
            [number] + [each for each in known.get("spins", []) if each != number]
        )[:30]
        save("playlists.json", known)


def keys(ids):
    """The files of these songs or chapters, for whoever wants to delete them in the back office."""
    return {
        "keys": ["local:" + _made["files"][each] for each in ids if each in _made["files"]]
        if isinstance(ids, list)
        else []
    }


# ---------- the place in a book ----------
def books():
    return {"version": version(), "books": _made["books"], "places": load("books.json")}


def where(body):
    """Remember the chapter and the second, for every screen."""
    book, part, at, speed = body.get("id"), body.get("part"), body.get("at"), body.get("speed", 1)
    if (
        not isinstance(book, str)
        or not re.fullmatch(r"[0-9a-f]{12}", book)
        or not isinstance(part, int)
        or not 0 <= part < 5000
        or not isinstance(at, (int, float))
        or not 0 <= at < 1e6
        or not isinstance(speed, (int, float))
        or not .5 <= speed <= 3
    ):
        raise Problem("Bad request")
    with lock:
        known = load("books.json")
        known[book] = {
            "part": part,
            "at": round(at),
            "when": round(time.time() * 1000),
            "speed": speed,
            "done": body.get("done") is True,
        }
        save("books.json", known)
