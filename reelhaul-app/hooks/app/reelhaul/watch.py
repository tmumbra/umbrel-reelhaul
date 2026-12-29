"""Watching a film on the Mac, or on a TV, tablet or phone in the same home.

Whatever a screen plays by itself is sent as it is, which costs almost nothing. Everything else is
prepared piece by piece, just ahead of the viewer, see pieces.py. Nothing is copied to the library,
and the pieces go when nobody watches any more. Only a Chromecast needs the whole film in one go.
Without ffmpeg every film is sent as it is.
"""
import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import threading
import time
import urllib.request
import zlib

from . import catalog, cues, discs, library, paths, pieces, quality, subtitles, tools
from .clouds import putio
from .names import VIDEO, ext_of, norm, spaced, stem
from .net import Problem, need_https
from .state import STATE_DIR, config, load, lock, save, videos

FFMPEG = os.path.join(tools.DIR, "ffmpeg") if tools.DIR else shutil.which("ffmpeg") or ""
CACHE = os.path.join(STATE_DIR, "watching")
KINDS = {
    ".m3u8": "application/vnd.apple.mpegurl",
    ".m4s": "video/mp4",
    ".mp4": "video/mp4",
    ".vtt": "text/vtt",
    ".mks": "application/octet-stream",
}
# words that are pictures. The screen draws them
_PAINTED = {"hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle"}
_SAFE = re.compile(
    r"^(index\.m3u8|init\.mp4|part\d{5}\.m4s|text\d{1,10}\.(?:vtt|mks)|text\d{1,10}@\d{1,12}\.mks)$"
)
_STILLS = {"mjpeg", "png", "gif", "bmp", "webp", "tiff"}
_PLAYS = {"h264", "hevc"}  # what Apple's player shows on every Apple silicon Mac, iPad and Apple TV
_DONE = 0.92  # past this part of a film, it counts as watched
_CREDITS = 0.8  # and so it does when its last names begin, if that is after this part of it
_AGAIN = 0.05, 180  # whoever saw it watches it again after this part of it, or these seconds

_MOST = 5       # screens in one home that watch different films at the same time
_PATIENT = 90   # seconds that a film waits, ready, for somebody to press Play
_IDLE = 600     # seconds after which a film that nobody asks for counts as left
_PAUSE = 86400  # the same for a film that goes out as it is: waiting costs nothing
# the same, when somebody else waits for a place. Whoever comes back gets the film again by itself
_QUIET = 20

_lock = threading.Lock()
# id -> {"path", "folder", "process", "texts", "used", "viewers"}: the films that are being watched
_open = {}
_known = {}     # key of a film on Put.io -> (when, its files)
_seen_inside = {}  # key of a film on Put.io -> what is in it, so a jump does not ask again
# key of a film on Put.io -> a lock, so one film is never looked into twice at the same time
_asking = {}
_first = {}  # the one film that is ready before Play: {"for": what was asked, "film": the answer}
# key -> (moment, who looks for the picture there), for a film that is about to be played
_soon = {}
_wanted = []    # what happens in the background steps back while something opens


def ready():
    """This machine can prepare any video. Without it, a video is sent as it is."""
    return bool(FFMPEG) and os.path.isfile(FFMPEG)


def busy():
    """Somebody is watching now."""
    with _lock:
        return bool(_wanted) or any(time.time() - each["used"] < 120 for each in _open.values())


def start(
    key, sound=None, convert=False, at=None, instead=None, hevc=True, in_one=False, screen=None,
    whole=False, ears=(), few=False
):
    """Prepares a video from the library and says where it can be played.

    sound: the number of a sound track.
    convert: makes a picture that every screen can show. So does a screen that has no `hevc`.
    at: where the viewer wants to begin.
    instead: the number of the film this one replaces.
    in_one: prepares it from beginning to end, for a screen that cannot take it in pieces.
    screen: it watches one film at a time, so the one it had before ends here, also when it left
        without a word.
    whole: the film goes out as it is, for an app that plays every kind of file by itself.
    ears: the kinds of sound this screen plays by itself, from quality.ears. They are left as they
        are.
    few: this screen begins with the first piece, and asks for the next ones itself.
    """
    at = _position(key) if not isinstance(at, (int, float)) or at < 0 else at
    if instead:
        stop(instead)
    sound = choice(key).get("sound") if sound is None and isinstance(key, str) else sound
    ears = ears if whole or in_one else _heard(key, ears)
    screen = str(screen)[:40] if screen else None
    for number, now in list(_open.items()) if screen else []:
        if now.get("screen") == screen:
            stop(number)
    ahead = (
        _first_seconds(key, sound, at, hevc, ears)
        if screen and not convert and not in_one and not whole
        else None
    )
    if ahead:
        _open[ahead["id"]].update(screen=screen, used=time.time())
        return ahead
    path = _video(key)
    if not ready():
        return _as_it_is(key, path, {"audio": [], "text": [], "duration": 0}, None, at)
    _wanted.append(key)
    try:
        before = None
        if is_away(path):  # two questions over the internet, asked at the same time
            moment, before = _soon.pop(key, (None, None))
            if at >= 1 and moment != at and not whole:
                before = pieces.Ahead(path, at)
            found = _inside(key, path)
        else:
            found = _inspect(path)
        chosen = _audio(found, sound)
        # the app reads the words inside the film itself, so only those beside it are sent along
        if whole:
            return _as_it_is(key, path, dict(found, text=[]), chosen, at)
        convert = convert or found["video"][0]["codec"] == "hevc" and hevc is False
        small = not in_one
        if (
            not convert
            and _plays_already(_name_of(key), found, chosen, ears)
            and not (small and found["text"])
        ):
            return _as_it_is(key, path, found, chosen, at)
        if small:
            return _in_pieces(key, path, found, chosen, convert, at, before, screen, ears, few)
        return _in_one(key, path, found, chosen, convert, at)
    finally:
        _wanted.remove(key)


def _in_one(key, path, found, chosen, convert, at):
    """The film made from beginning to end. Whoever asks for the same one again shares it."""
    number = _number(path, chosen and chosen["index"], convert)
    folder = os.path.join(CACHE, number)
    with _lock:
        if number not in _open:
            _make_room(path, number)
            os.makedirs(folder, exist_ok=True)
            now = _open[number] = {
                "path": path,
                "folder": folder,
                "process": None,
                "texts": None,
                "used": time.time(),
                "viewers": 0,
                "key": key,
                "chapters": found.get("chapters", ()),
            }
            if not os.path.exists(os.path.join(folder, "done")):
                now["process"] = _package(path, found, folder, chosen, convert)
            save_texts(folder, _texts(path, found, folder, now))
        now = _open[number]
        now.update(used=time.time(), viewers=now["viewers"] + 1)
        texts = load_texts(folder)
    _wait_for_start(now, at)
    return dict(
        _about(key, found, chosen, texts, at), id=number, src="watch/%s/index.m3u8" % number
    )


def _first_seconds(key, sound, at, hevc, ears=()):
    """The film that is ready before Play, if it is exactly this one. It is given away once."""
    with _lock:
        if _first.get("for") == (key, sound, at, hevc, ears) and _first["film"]["id"] in _open:
            film = _first["film"]
            _first.clear()
            return film
    return None


def _put_away(film):
    """Nobody pressed Play."""
    with _lock:
        if _first.get("film") is film:
            _first.clear()
            if film["id"] in _open:
                _end(film["id"])


def soon(key, sound=None, hevc=True, page=False, ears=()):
    """The viewer looks at this film. What takes long over the internet is asked now, so that Play
    has little left to wait for. On its own `page` the first seconds get ready too: one film at a
    time, only when the picture stays as it is, and not for long.
    """
    if not ready() or not str(key or "").startswith("putio:") or _wanted or len(_asking) > 1:
        return
    sound = choice(key).get("sound") if sound is None else sound
    ears = _heard(key, ears)
    path, at = _video(key), _position(key)
    if at >= 1 and _soon.get(key, (None,))[0] != at:
        _soon.clear()
        _soon[key] = (at, pieces.Ahead(path, at))
    found = _inside(key, path)
    if (
        not page
        or _wanted
        or not _is_usual(found["video"][0], ears)
        or found["video"][0]["codec"] == "hevc" and hevc is False
    ):
        return
    if _first.get("for") == (key, sound, at, hevc, ears):
        return
    if _first:
        _put_away(_first.get("film"))
    film = start(key, sound, at=at, hevc=hevc, ears=ears)
    if film.get("pieces"):
        with _lock:
            _first.update({"for": (key, sound, at, hevc, ears), "film": film})
        waiting = threading.Timer(_PATIENT, _put_away, (film,))
        waiting.daemon = True
        waiting.start()
    else:
        stop(film["id"])


def holds(key):
    """What is really in a film: {"picture", "atmos", "lossless", "channels"}. Nothing while
    somebody waits for a film to begin.
    """
    if not ready() or _wanted:
        return {}
    found = _inside(key, _video(key))
    return quality.of(found, _audio(found, choice(key).get("sound")))


def _inside(key, path):
    """What is in a film on Put.io. It is asked once, and remembered."""
    with _lock:
        turn = _asking.setdefault(key, threading.Lock())
    try:
        with turn:
            found = _seen_inside.get(key) or _inspect(path)
            while len(_seen_inside) > 50:
                del _seen_inside[next(iter(_seen_inside))]
            _seen_inside[key] = found
            return found
    finally:
        _asking.pop(key, None)


def _as_it_is(key, path, found, chosen, at):
    """The file itself, for a screen that can play it."""
    number = (
        _number(path, "film", False)
        if not is_away(path)
        else hashlib.sha256(key.encode()).hexdigest()[:16]
    )
    folder = os.path.join(CACHE, number)
    with _lock:
        # inside the lock: another film that opens now takes away every folder it does not know
        os.makedirs(folder, exist_ok=True)
        now = _open.setdefault(
            number,
            {
                "path": path,
                "folder": folder,
                "process": None,
                "texts": None,
                "viewers": 0,
                "used": 0,
            },
        )
        now.update(
            used=time.time(), viewers=now["viewers"] + 1, path=path, name=_name_of(key), key=key,
            torn=is_torn(path), direct=True, chapters=found.get("chapters", ())
        )
        save_texts(folder, _texts(path, found, folder, now))
        _forget_strays()
    return dict(
        _about(key, found, chosen, load_texts(folder), at),
        id=number,
        src="watch/%s/film" % number,
        direct=True,
        torn=now["torn"],
    )


def _busy():
    """How many films are being made for a screen. One that goes out as it is costs nothing, so it
    takes nobody's place.
    """
    return sum(bool("asked" in now or now.get("process")) for now in _open.values())


def _is_left(now, patience=_IDLE):
    """Nobody watches it any more."""
    quiet = time.time() - now["used"]
    return now["viewers"] < 1 or quiet > (_PAUSE if now.get("direct") else patience)


def _in_pieces(
    key, path, found, chosen, convert, at, before=None, screen=None, ears=(), few=False
):
    """The film from this moment on, made just ahead of the viewer."""
    os.makedirs(CACHE, exist_ok=True)
    video = found["video"][0]
    change = convert or not _is_usual(video, ears)
    with _lock:
        for number, now in list(_open.items()):
            if _is_left(now, 45 if change and now.get("heavy") else _IDLE):
                _end(number)
        _forget_strays()
        quiet = sorted(
            (now["used"], number)
            for number, now in _open.items()
            if now["process"] and time.time() - now["used"] > _QUIET
        )
        while _busy() >= _MOST and quiet:  # a television that was unplugged keeps nobody waiting
            _end(quiet.pop(0)[1])
        if _busy() >= _MOST:
            raise Problem("%d screens are watching already. Stop one of them first." % _MOST)
        if change and sum(bool(now.get("heavy")) for now in _open.values()) >= pieces.most():
            raise Problem(
                "The %s is making another film fit a screen. It does one at a time." % paths.HERE
            )
        if shutil.disk_usage(CACHE).free < 4e9:
            raise Problem("Not enough free space to open this film. Make a little room first.")
        number = secrets.token_hex(8)
        folder = os.path.join(CACHE, number)
        os.makedirs(folder)
        now = _open[number] = {
            "path": path,
            "folder": folder,
            "process": None,
            "texts": None,
            "used": time.time(),
            "viewers": 1,
            "heavy": change,
            "asked": 0,
            "key": key,
            "screen": screen,
            "ears": ears,
            "few": few,
            "torn": is_torn(path),
            "chapters": found.get("chapters", ()),
        }
    try:
        texts = _texts(path, found, folder, now, key)
        inside = [(text.pop("stream"), text["file"]) for text in texts if "stream" in text]
        save_texts(folder, texts)
        begin = pieces.begin(now, found, chosen, change, inside, at, before)
    except BaseException:
        with _lock:
            if number in _open:
                _end(number)
        raise
    threading.Thread(target=_keep_pace, args=(number,), daemon=True).start()
    return dict(
        _about(key, found, chosen, texts, at),
        id=number,
        src="watch/%s/index.m3u8" % number,
        pieces=True,
        torn=now["torn"],
        **{"from": begin}
    )


def _keep_pace(number):
    """Works a few minutes ahead of the viewer and rests. Whoever left without a word is forgotten
    after a while.
    """
    mine = _open.get(number, {})
    while number in _open:
        now = _open.get(number)
        if now and (not pieces.pace(now) or time.time() - now["used"] > pieces.LEFT):
            with _lock:
                if _open.get(number) is now:
                    _end(number)
            break
        time.sleep(.5)
    pieces.end(mine)
    shutil.rmtree(os.path.join(CACHE, number), ignore_errors=True)


def _is_usual(video, ears=()):
    """A picture that most screens show as it is, or that this one says it can."""
    if video["codec"] in ears:
        return bool(re.search(r"yuv420p\b|yuv420p10", video["rest"]))
    return (
        video["codec"] in _PLAYS
        and not (video["codec"] == "h264" and re.search(r"yuv42[24]p|yuv444p|p10", video["rest"]))
    )


def _about(key, found, chosen, texts, at):
    from . import homework, preview
    homework.soon(key)
    return {
        "title": _title(key),
        "duration": found["duration"],
        "at": at,
        "texts": texts,
        "key": key,
        "shots": preview.shots(key),
        "audio": _numbered(
            [
                dict(zip(("name", "detail"), _sound_name(each, i + 1)), index=each["index"])
                for i, each in enumerate(found["audio"])
            ]
        ),
        "sound": chosen and chosen["index"],
        "skip": homework.skip(key, found.get("chapters", ())),
        "choice": choice(key),
    }


def _number(path, sound, convert):
    return hashlib.sha256(
        ("%s|%s|%s%s" % (path, os.path.getmtime(path), sound, "|all" if convert else "")).encode()
    ).hexdigest()[:16]


def is_away(path):
    """This film is not on a disk here."""
    return path.startswith(("https://", "http://"))


def _name_of(key):
    return videos[key]["name"] if key in videos else str(key)


def _plays_already(path, found, sound, ears=()):
    """Every screen plays an MP4 with the usual picture and sound, so nothing needs to be prepared.
    """
    video, sounds = found["video"][0], found["audio"]
    return (
        ext_of(path) in (".mp4", ".m4v", ".mov")
        and _is_usual(video)
        and (video["codec"] == "h264" or "hvc1" in video["rest"])
        and (
            not sounds
            or "clear" not in ears
            and sound is sounds[0]
            and (sound["codec"] == "aac" or quality.untouched(sound, ears))
        )
    )


def whole(number):
    """The film is prepared from beginning to end, or cannot get any further."""
    now = _open.get(str(number))
    return (
        not now
        or os.path.exists(os.path.join(now["folder"], "done"))
        or bool(now["process"]) and now["process"].poll() not in (None, 0)
    )


def film(number):
    """The path of a film that is sent as it is, or None."""
    now = _open.get(str(number))
    if now:
        now["used"] = time.time()
    return now and now["path"]


def about_film(number):
    """(its name, a way to ask for its address again) for a film on Put.io."""
    now = _open.get(str(number)) or {}
    return (
        now.get("name", ""),
        lambda: now.update(path=_away(now["key"], True)[0]["url"]) or now["path"],
    )


def more_texts(key, language):
    """Fetch subtitles in another language from Open Subtitles, for the video that is playing."""
    from . import opensubs
    path = _video(key)
    if not ready():
        raise Problem("Fetch subtitles in Reelhaul first")
    if subtitles.code_of(language) != language or language not in subtitles.LANGUAGES:
        raise Problem("Unknown language")
    row = next((row for row in catalog.at_home() if row["file"] == key[6:]), None)
    if not row:
        raise Problem("This video is gone. Reelhaul will look again.")
    if not opensubs.fetch(row, language, path):
        raise Problem(
            "Open Subtitles has nothing in %s for this one yet" % subtitles.full_name(language)
        )
    with _lock:
        same = [now for now in _open.values() if now["path"] == path]
        if not same:
            raise Problem("Start the video again")
        found = _inspect(path)
        for now in same:
            texts = _texts(
                path, found, now["folder"], now, now.get("asked") is not None and key or None
            )
            for text in texts:
                text.pop("stream", None)
            save_texts(now["folder"], texts)
        return load_texts(same[-1]["folder"])


def file(number, name, complete=False):
    """One part of a prepared video: (bytes, kind), or None. Words that are still being read come as
    far as they are, unless the screen asks only once and needs them `complete`.
    """
    if not re.fullmatch(r"[0-9a-f]{16}", str(number)) or not _SAFE.match(str(name)):
        return None
    if "@" in name:
        return _rest(number, *name[:-4].split("@"))
    where = os.path.join(CACHE, number, name)
    now = _open.get(number)
    if now:
        now["used"] = time.time()
        if name.startswith("part"):
            now["asked"] = int(name[4:9])
    if name.endswith(".vtt"):
        making = _open.get(number, {}).get("texts")
        if making and making.is_alive() and not os.path.exists(where):
            if complete:
                # subtitles inside the film are read in the background, while it already plays
                making.join(180)
            elif not os.path.exists(where + ".part"):
                return b"WEBVTT\n\n", KINDS[".vtt"]
            else:
                where += ".part"
    try:
        with open(where, "rb") as f:
            data = f.read()
    except OSError:
        return None
    # it may have stopped at a scratch, and that is not the end
    if (
        name == "index.m3u8"
        and now
        and "long" in now
        and not os.path.exists(os.path.join(CACHE, number, "done"))
    ):
        data = data.replace(b"#EXT-X-ENDLIST", b"")
    # still being prepared: start at the beginning, not where it is up to
    if name == "index.m3u8" and b"#EXT-X-ENDLIST" not in data:
        data = data.replace(b"#EXTM3U\n", b"#EXTM3U\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n", 1)
    return data, KINDS[os.path.splitext(name)[1]]


def _rest(number, name, begin):
    """Pictures of words are many, so the page asks each time only for those it does not have yet.
    """
    where = os.path.join(CACHE, number, name + ".mks")
    if number in _open:
        _open[number]["used"] = time.time()
    for each in (where, where + ".part"):
        try:
            with open(each, "rb") as f:
                f.seek(int(begin))
                return f.read(4_000_000), KINDS[".mks"]
        except OSError:
            continue
    return b"", KINDS[".mks"]


def note(key, seconds, duration):
    """Remember where the viewer is, so the film starts there next time."""
    if (
        not isinstance(key, str)
        or not isinstance(seconds, (int, float))
        or not isinstance(duration, (int, float))
    ):
        raise Problem("Bad request")
    playing = [now for now in list(_open.values()) if now.get("key") == key]
    row = _row(key)
    if not playing and not row:
        raise Problem("This video is gone. Reelhaul will look again.")
    for now in playing:
        # a screen that plays says so now and then, also when it has plenty in store
        now["used"] = time.time()
    from . import homework
    # it may have been found since the film began
    skip = homework.skip(key, playing[0].get("chapters", ()) if playing else ())
    done = duration > 0 and seconds > _end_of(duration, skip)
    # nobody has seen the end of a film that stops halfway
    if not done or not any(now.get("torn") for now in playing):
        with lock:
            _note(key, seconds, duration, done, _who(row))
    return {"skip": skip}


def mark(key, on):
    """Somebody says that a film was seen, or was not."""
    row = _row(key) if isinstance(key, str) else None
    if not row:
        raise Problem("This video is gone. Reelhaul will look again.")
    with lock:
        if on:
            _note(key, 0, 0, True, _who(row))
            return {}
        places = load("watching.json")
        places.pop(key, None)
        places.get("_seen", {}).pop(key, None)
        save("watching.json", places)
    return {}


def _end_of(duration, skip):
    """The second after which a film counts as watched."""
    names = [part["from"] for part in skip if part["what"] == "end"]
    return min([duration * _DONE] + [at for at in names if at >= duration * _CREDITS])


def _note(key, seconds, duration, done, who):
    places = load("watching.json")
    if who:
        places.setdefault("_who", {})[key] = who
    if done:
        places.pop(key, None)
        first = key not in places.get("_seen", {})
        places.setdefault("_seen", {})[key] = time.time()
        if first:
            from . import shelf
            shelf.tell_emby(key)
    elif seconds > (
        max(duration * _AGAIN[0], _AGAIN[1]) if key in places.get("_seen", {}) else 30
    ):
        places[key] = [round(seconds), round(duration), round(time.time())]
        # whoever watches it again is in the middle of it, on every screen
        places.get("_seen", {}).pop(key, None)
    save("watching.json", places)


def _row(key):
    return videos.get(key) or next(
        (row for row in catalog.at_home() if "local:" + row["file"] == key), None
    )


def _who(row):
    """What a file holds, whatever it is called. None when that is not certain."""
    if (
        not row
        or row.get("kind") not in ("movie", "tv")
        or row.get("extra")
        or row["kind"] == "tv" and not row.get("episode")
    ):
        return None
    return [
        row["kind"], norm(row["title"]), str(row.get("year") or ""), row.get("season") or 0,
        row.get("episode") or 0
    ]


def follow():
    """A film that got another name, came home from Put.io or was replaced by a better copy keeps
    its place and its mark. What is nowhere now stays as it is: its disk may come back.
    """
    from . import elsewhere
    here, called, undated, twins = set(), {}, {}, set()
    for row in catalog.marked() + catalog.away():
        if not row.get("worse"):
            key, who = row.get("key") or "local:" + row["file"], _who(row)
            here.add(key)
            if who and tuple(who) in called:
                twins.add(tuple(who))  # two parts of one film: nobody can say which is which
            if who:
                called.setdefault(tuple(who), key)
                undated.setdefault((who[0], who[1], *who[3:]), set()).add((who[2], key))
    who_of = {key: list(who) for who, key in called.items() if who not in twins}
    with lock:
        places = load("watching.json")
        known, seen = places.setdefault("_who", {}), places.setdefault("_seen", {})
        before = json.dumps(places)
        elsewhere.gather(places)
        for key in [key for key in {**places, **seen} if not key.startswith("_")]:
            if key in here:
                if key in who_of:
                    known[key] = who_of[key]
                else:
                    known.pop(key, None)
                continue
            who = known.get(key, ())
            new = called.get(tuple(who))
            if who and not new:  # one of the two names may not tell the year
                same = undated.get((who[0], who[1], *who[3:]), set())
                if len(same) == 1:
                    [(year, one)] = same
                    new = one if not (year and who[2]) else None
            if new:
                _move(places, seen, key, new)
                known[new] = known.pop(key)
        if json.dumps(places) != before:
            save("watching.json", places)
    elsewhere.measure()


def _move(places, seen, key, new):
    """Of two files with the same film, what happened last counts."""
    events = []
    for each in (key, new):
        if each in places:
            place = places.pop(each)
            events.append((place[2] if isinstance(place, list) else 0, places, place))
        if each in seen:
            when = seen.pop(each)
            events.append((when, seen, when))
    _, kept, value = max(events, key=lambda event: event[0])
    kept[new] = value


def seen(key):
    return key in load("watching.json").get("_seen", {})


def _position(key):
    place = load("watching.json").get(key, 0)
    from . import recap
    return recap.earlier(place)


def places():
    """({key: [second, length]}, [what was seen to the end]) for the pages."""
    known = load("watching.json")
    from . import recap
    return (
        {
            key: [recap.earlier(place), place[1]]
            for key, place in known.items()
            if not key.startswith("_") and isinstance(place, list)
        },
        list(known.get("_seen", {})),
    )


def _of_one(key):
    """The episodes of a show share what was chosen. A film has its own."""
    row = videos.get(key) or next((row for row in catalog.at_home() if row["file"] == key[6:]), {})
    return "tv:" + norm(row["title"]) if row.get("kind") == "tv" and row.get("title") else key


def choose(key, words=None, sound=None, clear=None):
    """What somebody chose for this show or film: the words ("off", or "en/role"), the sound
    ("English|5.1"), and whether the voices are `clear`. Every screen begins like that.
    """
    if (
        clear not in (None, True, False)
        or not isinstance(key, str)
        or any(
            value is not None and (not isinstance(value, str) or len(value) > 120)
            for value in (words, sound)
        )
    ):
        raise Problem("Bad request")
    with lock:
        known, name = load("choices.json"), _of_one(key)
        mine = known.pop(name, {})
        mine.update(
            {
                what: value
                for what, value in (("words", words), ("sound", sound), ("clear", clear))
                if value is not None
            }
        )
        known[name] = mine
        for old in list(known)[:-500]:
            del known[old]
        save("choices.json", known)


def _heard(key, ears):
    """The voices of this show or film are clear, when somebody asked for that."""
    return (
        tuple(sorted({*ears, "clear"}))
        if isinstance(key, str) and choice(key).get("clear")
        else tuple(ears)
    )


def choice(key):
    return load("choices.json").get(_of_one(key), {})


def stop(number=None):
    """One screen stopped watching. When it was the last one, preparing ends too."""
    with _lock:
        now = _open.get(str(number))
        if now:
            now["viewers"] -= 1
            if now["viewers"] < 1:
                _end(str(number))


# ---------- the video ----------
def _video(key):
    if isinstance(key, str) and key.startswith("putio:"):
        return _away(key)[0]["url"]
    if not isinstance(key, str) or not key.startswith("local:"):
        raise Problem("Only a video on %s can be played" % paths.DISK)
    relative = key[6:]
    if relative not in {row["file"] for row in catalog.at_home()}:
        raise Problem("This video is gone. Reelhaul will look again.")
    path = os.path.realpath(os.path.join(library.ROOT, relative))
    if (
        not path.startswith(os.path.realpath(library.ROOT) + os.sep)
        or ext_of(path) not in VIDEO
        or not os.path.isfile(path)
    ):
        raise Problem("This video is gone. Reelhaul will look again.")
    return path


def _away(key, again=False):
    """A film on Put.io and its subtitles: [{"name", "url"}, ...]. The addresses work for some
    hours, and never hold the user's key.
    """
    row = videos.get(key)
    if not row or not config["putio_key"] or row.get("plain"):
        raise Problem("This video is gone. Reelhaul will look again.")
    when, files = _known.get(key, (0, None))
    if again or time.time() - when > 1800:
        files = putio.files(row)[0]
        for file in files:
            need_https(file["url"])
            if ext_of(file["name"]) == ".iso":
                file["url"] += "#.iso"  # the address says nothing about what it brings
        _known.clear() if len(_known) > 50 else None
        _known[key] = (time.time(), files)
    return files


def _title(key):
    row = videos.get(key) or next((row for row in catalog.at_home() if row["file"] == key[6:]), {})
    title = (
        row.get("title")
        if row.get("title") and row.get("kind") != "other"
        else spaced(stem(os.path.basename(_name_of(key))))
    )
    if row.get("season") and row.get("episode"):
        return "%s, Season %d, Episode %d" % (title, row["season"], row["episode"])
    return title


def _inspect(path):
    """The streams in a video, read from what ffmpeg says about it."""
    from . import homework
    disc = discs.is_disc(path)
    if ext_of(path) == ".iso" and not disc:
        raise Problem("There is no film on this disc")
    if disc and not is_away(path) and discs.is_locked(path):
        raise Problem("This disc is still locked. Reelhaul doesn't pick locks.")
    languages = discs.languages(path) if disc else {}
    said = subprocess.run(
        [FFMPEG, "-hide_banner", "-nostdin"] + pieces.patient(path) + ["-i", discs.whole(path)],
        capture_output=True,
        text=True,
        errors="replace",
        timeout=60,
    ).stderr
    duration = re.search(r"Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)", said)
    streams = {"video": [], "audio": [], "text": []}
    last = {}
    for line in said.split("\nOutput #")[0].splitlines():
        stream = re.search(
            r"Stream #0:(\d+)(?:\[(\w+)\])?(?:\((\w+)\))?: (?:(Video|Audio|Subtitle): (\w+)(.*))?",
            line,
        )
        if stream:
            number, inside, language, kind, codec, rest = stream.groups()
            language = language or languages.get(int(inside, 16) if inside else None)
            last = {
                "index": int(number),
                "language": subtitles.code_of(language or ""),
                "codec": codec,
                "rest": rest or "",
                "title": "",
            }
            # a cover picture is not the film
            if kind and not (kind == "Video" and "attached pic" in rest):
                streams[{"Video": "video", "Audio": "audio", "Subtitle": "text"}[kind]].append(last)
        elif last and quality.dolby(line) is not None:
            last["dolby"] = quality.dolby(line)
        elif last and not last["title"]:
            title = re.match(r"\s+title\s+: (.+)", line)
            last["title"] = title[1].strip() if title else ""
    if not streams["video"]:
        raise Problem(
            "This file has no picture to play"
            if "\nInput #0" in said or said.startswith("Input #0")
            else "This file is broken, or only a part of it arrived"
        )
    # a cover that does not say it is one still comes after the film
    streams["video"].sort(key=lambda each: each["codec"] in _STILLS)
    begins = re.search(r"start: (-?\d+\.\d+)", said)
    return dict(
        streams,
        chapters=homework.chapters(said),
        begins=float(begins[1]) if begins else 0,
        duration=_long(path, duration),
    )


def _long(path, said):
    """How long a film is. A recording that was never finished does not say it, and then the time of
    its last pictures does.
    """
    seconds = int(said[1]) * 3600 + int(said[2]) * 60 + float(said[3]) if said else 0
    if 0 < seconds < 360000:
        return seconds
    if is_away(path) or ext_of(path) not in (".mkv", ".webm"):
        return 0
    with open(path, "rb") as f:
        f.seek(max(0, os.path.getsize(path) - 24_000_000))
        end = f.read()
    at = end.rfind(b"\x1f\x43\xb6\x75")
    time_at = end.find(b"\xe7", at, at + 24) if at >= 0 else -1
    count = end[time_at + 1] & 15 if time_at > 0 and time_at + 1 < len(end) else 0
    return (
        int.from_bytes(end[time_at + 2:time_at + 2 + count], "big") / 1000 if 0 < count <= 8 else 0
    )


def is_torn(path):
    """True when the file says that it should be longer than it is: the rest of it never arrived."""
    if is_away(path) or ext_of(path) not in (".mp4", ".m4v", ".mov", ".mkv", ".webm", ".avi"):
        return False
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        head = f.read(4096)
        if head[:4] == b"RIFF":
            return int.from_bytes(head[4:8], "little") + 8 > size + 1
        if head[:4] == b"\x1a\x45\xdf\xa3":
            at = head.find(b"\x18\x53\x80\x67")
            long = 9 - head[at + 4].bit_length() if at > 0 else 0
            said = (
                int.from_bytes(head[at + 4:at + 4 + long], "big") & ((1 << 7 * long) - 1)
                if 0 < long < 9
                else 0
            )
            return 0 < said < (1 << 7 * long) - 1 and at + 4 + long + said > size
        at = 0
        if head[4:8] not in (b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip"):
            return False
        for _ in range(1000):  # an MP4 is a row of boxes, and each says how large it is
            f.seek(at)
            box = f.read(16)
            if len(box) < 8:
                return at > size
            long = (
                int.from_bytes(box[8:16], "big")
                if box[:4] == b"\0\0\0\1"
                else int.from_bytes(box[:4], "big")
            )
            if long < 8:
                return False
            at += long
    return False


def _audio(found, sound=None):
    """The sound track the viewer chose, or the one in the language of the film: the first one,
    unless the user's own language is there too.
    """
    sounds = found["audio"]
    picked = [each for each in sounds if each["index"] == sound]
    if not picked and isinstance(sound, str):  # what was chosen for this show, by its name
        names = _numbered(
            [
                dict(zip(("name", "detail"), _sound_name(each, i + 1)))
                for i, each in enumerate(sounds)
            ]
        )
        picked = (
            [
                each
                for each, name in zip(sounds, names)
                if "%s|%s" % (name["name"], name["detail"]) == sound
            ]
            or [
                each
                for each, name in zip(sounds, names)
                if name["name"] == sound.split("|")[0] and not _role(each)
            ]
        )
    if picked:
        return picked[0]
    # never people who talk about the film, unless there is nothing else
    film = [each for each in sounds if not _role(each)] or sounds
    mine = [each for each in film if each["language"] and each["language"] in config["subtitles"]]
    # the first one, when none or all are
    return max(mine or film, key=lambda each: "(default)" in each.get("rest", ""), default=None)


_ROLES = (
    ("commentary", r"comment|filmmaker|\(comment\)"),
    ("described", r"descri(?:bed|ptive|ption)|visual(?:ly)? impaired"),
    ("signs", r"forced|\bsigns\b|foreign parts"),
    ("sounds", r"\bsdh\b|\bcc\b|hearing|\bhoh\b"),
)
_SAYS = {
    "commentary": "Commentary",
    "described": "Describes the picture",
    "signs": "Only signs",
    "sounds": "With sound effects",
    "": "",
}


def _role(stream):
    """What a track is for, by its own name and marks. Empty for the film as it is."""
    marks = " ".join(re.findall(r"\([^()]*\)", stream.get("rest", "")))
    said = (stream.get("title", "") + " " + marks).lower()
    return next((role for role, words in _ROLES if re.search(words, said)), "")


def _numbered(rows):
    """Two that look the same get a number, so there is always something to choose by."""
    count = {}
    for row in rows:
        same = row["name"], row["detail"]
        count[same] = count.get(same, 0) + 1
        if count[same] > 1:
            row["name"] = "%s %d" % (same[0], count[same])
    return rows


def _sound_name(sound, number):
    """("English", "5.1"), or ("Sound 2", "stereo") for a track that does not say its language."""
    channels = re.search(r"\b(5\.1|7\.1|stereo|mono)\b", sound["rest"])
    role, title = _role(sound), sound.get("title", "")
    detail = (
        title
        if role == "commentary" and len(title) <= 40
        else _SAYS[role] or (channels[1].capitalize() if channels else "")
    )
    return subtitles.full_name(sound["language"]) or "Sound %d" % number, detail


def _package(path, found, folder, sound, convert=False):
    video = found["video"][0]
    command = [
        *paths.gentle(10),
        FFMPEG,
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-i",
        discs.whole(path),
        "-map",
        "0:%d" % video["index"],
    ]
    if video["codec"] in _PLAYS and not (convert and video["codec"] != "h264"):
        command += ["-c:v", "copy"] + (["-tag:v", "hvc1"] if video["codec"] == "hevc" else [])
    else:  # an older or unusual picture: the Mac's video chip makes it H.264
        command += ["-c:v", "h264_videotoolbox", "-b:v", "8M", "-pix_fmt", "yuv420p"]
    if sound:
        command += ["-map", "0:%d" % sound["index"], "-c:a", "aac_at", "-b:a", "192k", "-ac", "2"]
    command += [
        "-f", "hls", "-hls_time", "6", "-hls_playlist_type", "event", "-hls_segment_type", "fmp4",
        "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename",
        os.path.join(folder, "part%05d.m4s"), os.path.join(folder, "index.m3u8")
    ]
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )
    threading.Thread(target=_finish, args=(process, folder), daemon=True).start()
    return process


def _finish(process, folder):
    if process.wait() == 0:
        open(os.path.join(folder, "done"), "w").close()


def _wait_for_start(now, at=0):
    """The player may begin once a few parts exist, or all of a short video: Safari plays a video
    that is still growing only from the third part from its end. A copy is that far within a
    second, a conversion in a few.

    A film that goes on where it stopped waits a little longer, for the whole copy: Safari then
    jumps there at once. A long or slow one begins anyway, and the page jumps as soon as that part
    is ready.
    """
    folder = now["folder"]
    for step in range(200):
        begun = (
            os.path.exists(os.path.join(folder, "index.m3u8"))
            and os.path.exists(os.path.join(folder, "part00004.m4s"))
        )
        if os.path.exists(os.path.join(folder, "done")) or begun and (not at or step >= 150):
            return
        if now["process"] and now["process"].poll() not in (None, 0):
            with _lock:
                _open.pop(os.path.basename(folder), None)
            raise Problem("Reelhaul could not open this video")
        time.sleep(0.1)
    raise Problem("This video takes too long to open. Try again.")


def _end(number):
    """Ends the preparing of one film. What is ready stays for a moment, in case the viewer comes
    back.
    """
    now = _open.pop(number)
    now["ended"] = True
    process = now["process"]
    if process and process.poll() is None:
        process.terminate()
        process.send_signal(signal.SIGCONT)  # one that rests would not hear it
        try:
            process.wait(4)
        except subprocess.TimeoutExpired:
            process.kill()


def _make_room(path, wanted):
    """Copies that nobody watches go, so the disk does not fill up. A film that does not fit is not
    begun.
    """
    for number, now in list(_open.items()):
        if _is_left(now):
            _end(number)
    if _busy() >= _MOST:
        raise Problem("%d screens are watching already. Stop one of them first." % _MOST)
    _forget_strays(wanted)
    os.makedirs(CACHE, exist_ok=True)
    if shutil.disk_usage(CACHE).free < os.path.getsize(path) + 2e9:
        raise Problem("Not enough free space to open this film. Make a little room first.")


def _forget_strays(*keep):
    if os.path.isdir(CACHE):
        for name in os.listdir(CACHE):
            if name not in _open and name not in keep and re.fullmatch(r"[0-9a-f]{16}", name):
                shutil.rmtree(os.path.join(CACHE, name), ignore_errors=True)


# ---------- subtitles ----------
def _files_beside(path, key):
    """The subtitles in files of their own, next to the video or in its cloud folder."""
    texts = []
    if is_away(path):
        for file in _away(key)[1:] if key else []:
            if ext_of(file["name"]) in cues.KINDS[:4]:
                texts.append(
                    {
                        "language": subtitles.code_of(re.split(r"[._ -]", stem(file["name"]))[-1]),
                        "from": file["url"],
                        "where": "beside",
                        "id": file["name"],
                        "role": _role({"title": spaced(file["name"])}),
                    }
                )
        return texts
    folder = os.path.dirname(path)
    own = stem(os.path.basename(path)).lower() + "."
    for name in sorted(os.listdir(folder)):
        if (
            subtitles.is_subtitle(name)
            and name.lower().startswith(own)
            and ext_of(name) in cues.KINDS + (".idx",)
        ):
            if (
                ext_of(name) == ".sub"
                and os.path.exists(os.path.join(folder, stem(name) + ".idx"))
            ):
                continue  # the pictures that belong to the .idx
            more = stem(name)[len(own) - 1:].strip(".")
            texts.append(
                {
                    "language": subtitles.code_of(more.split(".")[0]),
                    "from": os.path.join(folder, name),
                    "where": "beside",
                    "id": name,
                    "role": _role({"title": spaced(more)}),
                }
            )
    return texts


def _texts(path, found, folder, now, key=None):
    """Every subtitle for this video. The user's language comes first, then the whole text before
    one with only the signs. Of two that are equal the one inside the film wins, because it
    always fits the picture.

    Files beside it are small and ready at once. Those inside are read in one pass in the
    background: reading them means reading the whole film, and the film should not wait for that.
    With a `key` they stay for the one who asks: a film in pieces writes them along with its
    picture.
    """
    texts = _files_beside(path, key)
    for stream in found["text"]:
        if stream["codec"] in _PAINTED | {"subrip", "ass", "ssa", "webvtt", "mov_text", "text"}:
            texts.append(
                {
                    "language": stream["language"],
                    "stream": stream["index"],
                    "where": "inside",
                    "id": str(stream["index"]),
                    "role": _role(stream),
                    "painted": stream["codec"] in _PAINTED,
                }
            )
    order = ["", "sounds", "described", "commentary", "signs"]
    texts.sort(
        key=lambda text: (
            text["language"] not in config["subtitles"],
            order.index(text["role"]),
            bool(text.get("painted")),
            text["where"] != "inside",
        )
    )
    shown, inside = [], []
    for text in texts[:20]:
        painted = text.get("painted") or ext_of(text["id"]) == ".idx"
        # the same words keep their name when others join
        name = (
            "text%d.%s"
            % (zlib.crc32((text["where"] + text["id"]).encode()), "mks" if painted else "vtt")
        )
        out = os.path.join(folder, name)
        about = {
            "file": name,
            "language": text["language"],
            "name": _language_name(text["language"], len(shown) + 1),
            "detail": _SAYS[text["role"]],
            "role": text["role"],
            "where": text["where"],
            **({"painted": True} if painted else {})
        }
        if not os.path.exists(out):
            if "stream" in text:
                if key:
                    shown.append(dict(about, grows=True, stream=text["stream"]))
                    continue
                about["grows"] = True
                inside.append((text["stream"], out))
            else:
                try:
                    _take_out(text["from"], [(0, out)]) if painted else _make_vtt(
                        text, out, _rate(found["video"])
                    )
                except (OSError, ValueError, Problem):
                    continue
        shown.append(about)
    if inside:
        now["texts"] = threading.Thread(target=_take_out, args=(path, inside), daemon=True)
        now["texts"].start()
    return _numbered(shown)


def words_as(name):
    """How ffmpeg writes down words, or pictures of them."""
    return (
        ["-c:s", "copy", "-flush_packets", "1", "-cluster_time_limit", "1000", "-f", "matroska"]
        if name.endswith(".mks")
        else ["-c:s", "webvtt", "-flush_packets", "1", "-f", "webvtt"]
    )


def _take_out(path, streams):
    """All subtitles inside a film, in one reading of it."""
    command = [
        *paths.gentle(10), FFMPEG, "-hide_banner", "-nostdin", "-loglevel",
        "error", "-y", "-i", discs.whole(path)
    ]
    for stream, out in streams:
        command += ["-map", "0:%d" % stream] + words_as(out) + [out + ".part"]
    try:
        subprocess.run(
            command,
            timeout=900,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.SubprocessError):  # what it has written by now is still good
        pass
    for _, out in streams:
        if os.path.exists(out + ".part"):
            os.replace(out + ".part", out)


def _make_vtt(text, out, rate):
    with urllib.request.urlopen(
        text["from"], timeout=20
    ) if is_away(text["from"]) else open(text["from"], "rb") as f:
        words = cues.to_vtt(
            cues.read(f.read(8_000_000), text.get("language")), ext_of(text["id"]), rate
        )
    with open(out, "w", encoding="utf-8") as f:
        f.write(words)


def _rate(videos):
    """How many pictures a second. An old kind of subtitle counts in pictures."""
    said = re.search(r"([\d.]+) fps", videos[0]["rest"]) if videos else None
    return float(said[1]) if said and float(said[1]) > 1 else 25.0


def _language_name(code, number):
    named = subtitles.full_name(code)
    return named or "Subtitles %d" % number


def save_texts(folder, texts):
    with open(os.path.join(folder, "texts.json"), "w") as f:
        json.dump(texts, f)


def load_texts(folder):
    try:
        with open(os.path.join(folder, "texts.json")) as f:
            return json.load(f)
    except (OSError, ValueError):
        return []
