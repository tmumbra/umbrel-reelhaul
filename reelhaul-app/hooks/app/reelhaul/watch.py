"""Watching a film on the Mac, or on a TV, tablet or phone in the same home.

Whatever a screen plays by itself is sent as it is, which costs almost nothing. Everything else is prepared piece by piece,
just ahead of the viewer, see pieces.py. Nothing is copied to the library, and the pieces go when nobody watches any more.
Only a Chromecast needs the whole film in one go. Without ffmpeg every film is sent as it is.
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

from . import catalog, library, paths, pieces, quality, subtitles, tools
from .clouds import putio
from .names import VIDEO, ext_of, norm, spaced, stem
from .net import Problem, need_https
from .state import STATE_DIR, config, load, lock, save, videos

FFMPEG = os.path.join(tools.DIR, "ffmpeg") if tools.DIR else shutil.which("ffmpeg") or ""
CACHE = os.path.join(STATE_DIR, "watching")
KINDS = {".m3u8": "application/vnd.apple.mpegurl", ".m4s": "video/mp4", ".mp4": "video/mp4", ".vtt": "text/vtt"}
_SAFE = re.compile(r"^(index\.m3u8|init\.mp4|part\d{5}\.m4s|text\d{1,10}\.vtt)$")
_PLAYS = {"h264", "hevc"}  # what Apple's player shows on every Apple silicon Mac, iPad and Apple TV
_DONE = 0.92  # past this part of a film, it counts as watched

_MOST = 5       # screens in one home that watch different films at the same time
_PATIENT = 90   # seconds that a film waits, ready, for somebody to press Play
_IDLE = 600     # seconds after which a film that nobody asks for counts as left
_QUIET = 20     # the same, when somebody else waits for a place. Whoever comes back gets the film again by itself

_lock = threading.Lock()
_open = {}      # id -> {"path", "folder", "process", "texts", "used", "viewers"}: the films that are being watched
_known = {}     # key of a film on Put.io -> (when, its files)
_seen_inside = {}  # key of a film on Put.io -> what is in it, so a jump does not ask again
_asking = {}    # key of a film on Put.io -> a lock, so one film is never looked into twice at the same time
_first = {}     # the one film that is ready before Play: {"for": what was asked, "film": the answer}
_soon = {}      # key -> (moment, who looks for the picture there), for a film that is about to be played
_wanted = []    # what happens in the background steps back while something opens


def ready():
    """This machine can prepare any video. Without it, a video is sent as it is."""
    return bool(FFMPEG) and os.path.isfile(FFMPEG)


def busy():
    """Somebody is watching now."""
    with _lock:
        return bool(_wanted) or any(time.time() - each["used"] < 120 for each in _open.values())


def start(key, sound=None, convert=False, at=None, instead=None, hevc=True, in_one=False, screen=None, whole=False, ears=()):
    """Prepare a video from the library and say where it can be played. `sound` is the number of a sound track.
    `convert` makes a picture that every screen can show, and so does a screen that says it has no `hevc`.
    `at` is where the viewer wants to begin, `instead` is the number of the film this one replaces,
    and `in_one` prepares it from beginning to end, for a screen that cannot take it in pieces.
    A `whole` film goes out as it is, for an app that plays every kind of file by itself. Nothing is made here then.
    `ears` are the kinds of sound this screen plays by itself, from quality.ears. What it plays is left as it is.
    A `screen` watches one film at a time, so the one it had before ends here, also when it left without a word."""
    at = _position(key) if not isinstance(at, (int, float)) or at < 0 else at
    if instead:
        stop(instead)
    sound = choice(key).get("sound") if sound is None and isinstance(key, str) else sound
    screen = str(screen)[:40] if screen else None
    for number, now in list(_open.items()) if screen else []:
        if now.get("screen") == screen:
            stop(number)
    ahead = _first_seconds(key, sound, at, hevc, ears) if screen and not convert and not in_one and not whole else None
    if ahead:
        _open[ahead["id"]].update(screen=screen, used=time.time())
        return ahead
    path = _video(key)
    if not ready():
        return _as_it_is(key, path, {"audio": [], "text": [], "duration": 0}, None)
    _wanted.append(key)
    try:
        before = None
        if is_away(path):  # two questions over the internet, asked at the same time
            moment, before = _soon.pop(key, (None, None))
            if at >= 1 and moment != at:
                before = pieces.Ahead(path, at)
            found = _inside(key, path)
        else:
            found = _inspect(path)
        chosen = _audio(found, sound)
        if whole:  # the app reads the words inside the film itself, so only those beside it are sent along
            return _as_it_is(key, path, dict(found, text=[]), chosen)
        convert = convert or found["video"][0]["codec"] == "hevc" and hevc is False
        small = not in_one
        if not convert and _plays_already(_name_of(key), found, chosen, ears) and not (small and found["text"]):
            return _as_it_is(key, path, found, chosen)
        if small:
            return _in_pieces(key, path, found, chosen, convert, at, before, screen, ears)
        number = _number(path, chosen and chosen["index"], convert)
        folder = os.path.join(CACHE, number)
        with _lock:
            if number not in _open:
                _make_room(path, number)
                os.makedirs(folder, exist_ok=True)
                now = _open[number] = {"path": path, "folder": folder, "process": None, "texts": None, "used": time.time(), "viewers": 0}
                if not os.path.exists(os.path.join(folder, "done")):
                    now["process"] = _package(path, found, folder, chosen, convert)
                save_texts(folder, _texts(path, found, folder, now))
            now = _open[number]
            now.update(used=time.time(), viewers=now["viewers"] + 1)
            texts = load_texts(folder)
        _wait_for_start(now, at)
    finally:
        _wanted.remove(key)
    return dict(_about(key, found, chosen, texts, at), id=number, src="watch/%s/index.m3u8" % number)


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
    """The viewer looks at this film. What takes long over the internet is asked now, so that Play has little left to wait for.
    On its own `page` the first seconds get ready too: one film at a time, only when the picture stays as it is, and not for long."""
    if not ready() or not str(key or "").startswith("putio:") or _wanted or len(_asking) > 1:
        return
    sound = choice(key).get("sound") if sound is None else sound
    path, at = _video(key), _position(key)
    if at >= 1 and _soon.get(key, (None,))[0] != at:
        _soon.clear()
        _soon[key] = (at, pieces.Ahead(path, at))
    found = _inside(key, path)
    if not page or _wanted or not _is_usual(found["video"][0]) or found["video"][0]["codec"] == "hevc" and hevc is False:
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
    """What is really in a film: {"picture", "atmos", "lossless", "channels"}. Nothing while somebody waits for a film to begin."""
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


def _as_it_is(key, path, found, chosen):
    """The file itself, for a screen that can play it."""
    number = _number(path, "film", False) if not is_away(path) else hashlib.sha256(key.encode()).hexdigest()[:16]
    folder = os.path.join(CACHE, number)
    os.makedirs(folder, exist_ok=True)
    with _lock:
        now = _open.setdefault(number, {"path": path, "folder": folder, "process": None, "texts": None, "viewers": 0, "used": 0})
        now.update(used=time.time(), viewers=now["viewers"] + 1, path=path, name=_name_of(key), key=key)
        save_texts(folder, _texts(path, found, folder, now))
        _forget_strays()
    return dict(_about(key, found, chosen, load_texts(folder), _position(key)), id=number, src="watch/%s/film" % number, direct=True)


def _in_pieces(key, path, found, chosen, convert, at, before=None, screen=None, ears=()):
    """The film from this moment on, made just ahead of the viewer."""
    os.makedirs(CACHE, exist_ok=True)
    video = found["video"][0]
    change = convert or not _is_usual(video)
    with _lock:
        for number, now in list(_open.items()):
            if now["viewers"] < 1 or time.time() - now["used"] > (45 if change and now.get("heavy") else _IDLE):
                _end(number)
        _forget_strays()
        quiet = sorted((now["used"], number) for number, now in _open.items() if now["process"] and time.time() - now["used"] > _QUIET)
        while len(_open) >= _MOST and quiet:  # a television that was unplugged keeps nobody waiting
            _end(quiet.pop(0)[1])
        if len(_open) >= _MOST:
            raise Problem("%d screens are watching already. Stop one of them first." % _MOST)
        if change and sum(bool(now.get("heavy")) for now in _open.values()) >= pieces.most():
            raise Problem("The %s is making another film fit a screen. It does one at a time." % paths.HERE)
        if shutil.disk_usage(CACHE).free < 4e9:
            raise Problem("Not enough free space to open this film. Make a little room first.")
        number = secrets.token_hex(8)
        folder = os.path.join(CACHE, number)
        os.makedirs(folder)
        now = _open[number] = {"path": path, "folder": folder, "process": None, "texts": None, "used": time.time(), "viewers": 1, "heavy": change,
                               "asked": 0, "key": key, "screen": screen, "ears": ears}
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
    return dict(_about(key, found, chosen, texts, at), id=number, src="watch/%s/index.m3u8" % number, pieces=True, **{"from": begin})


def _keep_pace(number):
    """Works a few minutes ahead of the viewer and rests. Whoever left without a word is forgotten after a while."""
    while number in _open:
        now = _open.get(number)
        if now and (not pieces.pace(now) or time.time() - now["used"] > pieces.LEFT):
            with _lock:
                if _open.get(number) is now:
                    _end(number)
            break
        time.sleep(.5)
    shutil.rmtree(os.path.join(CACHE, number), ignore_errors=True)


def _is_usual(video):
    """A picture that most screens show as it is."""
    return video["codec"] in _PLAYS and not (video["codec"] == "h264" and re.search(r"yuv42[24]p|yuv444p|p10", video["rest"]))


def _about(key, found, chosen, texts, at):
    from . import homework, preview
    homework.soon(key)
    return {"title": _title(key), "duration": found["duration"], "at": at, "texts": texts, "key": key, "shots": preview.shots(key),
            "audio": _numbered([dict(zip(("name", "detail"), _sound_name(each, i + 1)), index=each["index"]) for i, each in enumerate(found["audio"])]),
            "sound": chosen and chosen["index"], "skip": homework.skip(key, found.get("chapters", ())), "choice": choice(key)}


def _number(path, sound, convert):
    return hashlib.sha256(("%s|%s|%s%s" % (path, os.path.getmtime(path), sound, "|all" if convert else "")).encode()).hexdigest()[:16]


def is_away(path):
    """This film is not on a disk here."""
    return path.startswith(("https://", "http://"))


def _name_of(key):
    return videos[key]["name"] if key in videos else str(key)


def _plays_already(path, found, sound, ears=()):
    """Every screen plays an MP4 with the usual picture and sound, so nothing needs to be prepared."""
    video, sounds = found["video"][0], found["audio"]
    return (ext_of(path) in (".mp4", ".m4v", ".mov") and (video["codec"] == "h264" and "yuv420p10" not in video["rest"] or video["codec"] == "hevc" and "hvc1" in video["rest"])
            and (not sounds or sound is sounds[0] and (sound["codec"] == "aac" or quality.untouched(sound, ears))))


def whole(number):
    """The film is prepared from beginning to end, or cannot get any further."""
    now = _open.get(str(number))
    return not now or os.path.exists(os.path.join(now["folder"], "done")) or bool(now["process"]) and now["process"].poll() not in (None, 0)


def film(number):
    """The path of a film that is sent as it is, or None."""
    now = _open.get(str(number))
    if now:
        now["used"] = time.time()
    return now and now["path"]


def about_film(number):
    """(its name, a way to ask for its address again) for a film on Put.io."""
    now = _open.get(str(number)) or {}
    return now.get("name", ""), lambda: now.update(path=_away(now["key"], True)[0]["url"]) or now["path"]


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
        raise Problem("Open Subtitles has nothing in %s for this one yet" % subtitles.full_name(language))
    with _lock:
        same = [now for now in _open.values() if now["path"] == path]
        if not same:
            raise Problem("Start the video again")
        found = _inspect(path)
        for now in same:
            texts = _texts(path, found, now["folder"], now, now.get("asked") is not None and key or None)
            for text in texts:
                text.pop("stream", None)
            save_texts(now["folder"], texts)
        return load_texts(same[-1]["folder"])


def file(number, name, complete=False):
    """One part of a prepared video: (bytes, kind), or None. Words that are still being read come as far as they are,
    unless the screen asks only once and needs them `complete`."""
    if not re.fullmatch(r"[0-9a-f]{16}", str(number)) or not _SAFE.match(str(name)):
        return None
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
                making.join(180)  # subtitles inside the film are read in the background, while it already plays
            elif not os.path.exists(where + ".part"):
                return b"WEBVTT\n\n", KINDS[".vtt"]
            else:
                where += ".part"
    try:
        with open(where, "rb") as f:
            data = f.read()
    except OSError:
        return None
    if name == "index.m3u8" and b"#EXT-X-ENDLIST" not in data:  # still being prepared: start at the beginning, not where it is up to
        data = data.replace(b"#EXTM3U\n", b"#EXTM3U\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n", 1)
    return data, KINDS[os.path.splitext(name)[1]]


def note(key, seconds, duration):
    """Remember where the viewer is, so the film starts there next time."""
    if not isinstance(key, str) or not isinstance(seconds, (int, float)) or not isinstance(duration, (int, float)):
        raise Problem("Bad request")
    for now in list(_open.values()):
        if now.get("key") == key:
            now["used"] = time.time()  # a screen that plays says so now and then, also when it has plenty in store
    with lock:
        _note(key, seconds, duration)
    from . import homework
    return {"skip": homework.skip(key)}  # it may have been found since the film began


def _note(key, seconds, duration):
    places = load("watching.json")
    if duration > 0 and seconds / duration > _DONE:
        places.pop(key, None)
        first = key not in places.get("_seen", {})
        places.setdefault("_seen", {})[key] = time.time()
        if first:
            from . import shelf
            shelf.tell_emby(key)
    elif seconds > 30:
        places[key] = [round(seconds), round(duration), round(time.time())]
        places.get("_seen", {}).pop(key, None)  # whoever watches it again is in the middle of it, on every screen
    save("watching.json", places)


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
    return {key: [recap.earlier(place), place[1]] for key, place in known.items() if not key.startswith("_") and isinstance(place, list)}, list(known.get("_seen", {}))


def _of_one(key):
    """The episodes of a show share what was chosen. A film has its own."""
    row = videos.get(key) or next((row for row in catalog.at_home() if row["file"] == key[6:]), {})
    return "tv:" + norm(row["title"]) if row.get("kind") == "tv" and row.get("title") else key


def choose(key, words=None, sound=None):
    """What somebody chose for this show or film: the words ("off", or "en/role") and the sound ("English|5.1"). Every screen begins like that."""
    if not isinstance(key, str) or any(value is not None and (not isinstance(value, str) or len(value) > 120) for value in (words, sound)):
        raise Problem("Bad request")
    with lock:
        known, name = load("choices.json"), _of_one(key)
        mine = known.pop(name, {})
        mine.update({what: value for what, value in (("words", words), ("sound", sound)) if value is not None})
        known[name] = mine
        for old in list(known)[:-500]:
            del known[old]
        save("choices.json", known)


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
    if not path.startswith(os.path.realpath(library.ROOT) + os.sep) or ext_of(path) not in VIDEO or not os.path.isfile(path):
        raise Problem("This video is gone. Reelhaul will look again.")
    return path


def _away(key, again=False):
    """A film on Put.io and its subtitles: [{"name", "url"}, ...]. The addresses work for some hours, and never hold the user's key."""
    row = videos.get(key)
    if not row or not config["putio_key"] or row.get("plain"):
        raise Problem("This video is gone. Reelhaul will look again.")
    when, files = _known.get(key, (0, None))
    if again or time.time() - when > 1800:
        files = putio.files(row)[0]
        for file in files:
            need_https(file["url"])
        _known.clear() if len(_known) > 50 else None
        _known[key] = (time.time(), files)
    return files


def _title(key):
    row = videos.get(key) or next((row for row in catalog.at_home() if row["file"] == key[6:]), {})
    title = row.get("title") if row.get("title") and row.get("kind") != "other" else spaced(stem(os.path.basename(_name_of(key))))
    if row.get("season") and row.get("episode"):
        return "%s, Season %d, Episode %d" % (title, row["season"], row["episode"])
    return title


def _inspect(path):
    """The streams in a video, read from what ffmpeg says about it."""
    from . import homework
    said = subprocess.run([FFMPEG, "-hide_banner", "-nostdin"] + pieces.patient(path) + ["-i", path], capture_output=True, text=True,
                          errors="replace", timeout=60).stderr
    duration = re.search(r"Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)", said)
    streams = {"video": [], "audio": [], "text": []}
    last = {}
    for line in said.split("\nOutput #")[0].splitlines():
        stream = re.search(r"Stream #0:(\d+)(?:\[\w+\])?(?:\((\w+)\))?: (?:(Video|Audio|Subtitle): (\w+)(.*))?", line)
        if stream:
            number, language, kind, codec, rest = stream.groups()
            last = {"index": int(number), "language": subtitles.code_of(language or ""), "codec": codec, "rest": rest or "", "title": ""}
            if kind and not (kind == "Video" and "attached pic" in rest):  # a cover picture is not the film
                streams[{"Video": "video", "Audio": "audio", "Subtitle": "text"}[kind]].append(last)
        elif last and quality.dolby(line) is not None:
            last["dolby"] = quality.dolby(line)
        elif last and not last["title"]:
            title = re.match(r"\s+title\s+: (.+)", line)
            last["title"] = title[1].strip() if title else ""
    if not streams["video"]:
        raise Problem("This file has no picture to play")
    begins = re.search(r"start: (-?\d+\.\d+)", said)
    return dict(streams, chapters=homework.chapters(said), begins=float(begins[1]) if begins else 0, duration=(int(duration[1]) * 3600 + int(duration[2]) * 60 + float(duration[3])) if duration else 0)


def _audio(found, sound=None):
    """The sound track the viewer chose, or the one in the language of the film: the first one, unless the user's own language is there too."""
    sounds = found["audio"]
    picked = [each for each in sounds if each["index"] == sound]
    if not picked and isinstance(sound, str):  # what was chosen for this show, by its name
        names = _numbered([dict(zip(("name", "detail"), _sound_name(each, i + 1))) for i, each in enumerate(sounds)])
        picked = [each for each, name in zip(sounds, names) if "%s|%s" % (name["name"], name["detail"]) == sound] \
            or [each for each, name in zip(sounds, names) if name["name"] == sound.split("|")[0] and not _role(each)]
    if picked:
        return picked[0]
    film = [each for each in sounds if not _role(each)] or sounds  # never people who talk about the film, unless there is nothing else
    mine = [each for each in film if each["language"] and each["language"] in config["subtitles"]]
    return max(mine or film, key=lambda each: "(default)" in each.get("rest", ""), default=None)  # the first one, when none or all are


_ROLES = (("commentary", r"comment|filmmaker|\(comment\)"), ("described", r"descri(?:bed|ptive|ption)|visual(?:ly)? impaired"),
          ("signs", r"forced|\bsigns\b|foreign parts"), ("sounds", r"\bsdh\b|\bcc\b|hearing|\bhoh\b"))
_SAYS = {"commentary": "Commentary", "described": "Describes the picture", "signs": "Only signs", "sounds": "With sound effects", "": ""}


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
    detail = title if role == "commentary" and len(title) <= 40 else _SAYS[role] or (channels[1].capitalize() if channels else "")
    return subtitles.full_name(sound["language"]) or "Sound %d" % number, detail


def _package(path, found, folder, sound, convert=False):
    video = found["video"][0]
    command = [shutil.which("nice") or "nice", "-n", "10", FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-i", path, "-map", "0:%d" % video["index"]]
    if video["codec"] in _PLAYS and not (convert and video["codec"] != "h264"):
        command += ["-c:v", "copy"] + (["-tag:v", "hvc1"] if video["codec"] == "hevc" else [])
    else:  # an older or unusual picture: the Mac's video chip makes it H.264
        command += ["-c:v", "h264_videotoolbox", "-b:v", "8M", "-pix_fmt", "yuv420p"]
    if sound:
        command += ["-map", "0:%d" % sound["index"], "-c:a", "aac_at", "-b:a", "192k", "-ac", "2"]
    command += ["-f", "hls", "-hls_time", "6", "-hls_playlist_type", "event", "-hls_segment_type", "fmp4",
                "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", os.path.join(folder, "part%05d.m4s"),
                os.path.join(folder, "index.m3u8")]
    process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    threading.Thread(target=_finish, args=(process, folder), daemon=True).start()
    return process


def _finish(process, folder):
    if process.wait() == 0:
        open(os.path.join(folder, "done"), "w").close()


def _wait_for_start(now, at=0):
    """The player may begin once a few parts exist, or all of a short video: Safari plays a video that is
    still growing only from the third part from its end. A copy is that far within a second, a conversion in a few.

    A film that goes on where it stopped waits a little longer, for the whole copy: Safari then jumps there at once.
    A long or slow one begins anyway, and the page jumps as soon as that part is ready."""
    folder = now["folder"]
    for step in range(200):
        begun = os.path.exists(os.path.join(folder, "index.m3u8")) and os.path.exists(os.path.join(folder, "part00004.m4s"))
        if os.path.exists(os.path.join(folder, "done")) or begun and (not at or step >= 150):
            return
        if now["process"] and now["process"].poll() not in (None, 0):
            with _lock:
                _open.pop(os.path.basename(folder), None)
            raise Problem("Reelhaul could not open this video")
        time.sleep(0.1)
    raise Problem("This video takes too long to open. Try again.")


def _end(number):
    """Ends the preparing of one film. What is ready stays for a moment, in case the viewer comes back."""
    now = _open.pop(number)
    process = now["process"]
    if process and process.poll() is None:
        process.terminate()
        process.send_signal(signal.SIGCONT)  # one that rests would not hear it
        try:
            process.wait(4)
        except subprocess.TimeoutExpired:
            process.kill()


def _make_room(path, wanted):
    """Copies that nobody watches go, so the disk does not fill up. A film that does not fit is not begun."""
    for number, now in list(_open.items()):
        if now["viewers"] < 1 or time.time() - now["used"] > _IDLE:
            _end(number)
    if len(_open) >= _MOST:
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
def _texts(path, found, folder, now, key=None):
    """Every subtitle for this video. The user's language comes first, then the whole text before one with only the signs.
    Of two that are equal the one inside the film wins, because it always fits the picture.

    Files beside it are small and ready at once. Those inside are read in one pass in the background: reading them
    means reading the whole film, and the film should not wait for that. With a `key` they stay for the one who asks:
    a film in pieces writes them along with its picture."""
    texts, own = [], stem(os.path.basename(path)).lower() + "."
    if is_away(path):
        for file in _away(key)[1:] if key else []:
            if ext_of(file["name"]) in (".srt", ".vtt"):
                texts.append({"language": subtitles.code_of(re.split(r"[._ -]", stem(file["name"]))[-1]), "from": file["url"], "where": "beside", "id": file["name"], "role": _role({"title": spaced(file["name"])})})
    folder_of_video = os.path.dirname(path)
    for name in [] if is_away(path) else sorted(os.listdir(folder_of_video)):
        if subtitles.is_subtitle(name) and name.lower().startswith(own) and ext_of(name) in (".srt", ".vtt"):
            more = stem(name)[len(own) - 1:].strip(".")
            texts.append({"language": subtitles.code_of(more.split(".")[0]), "from": os.path.join(folder_of_video, name), "where": "beside", "id": name,
                          "role": _role({"title": spaced(more)})})
    for stream in found["text"]:
        if stream["codec"] in ("subrip", "ass", "ssa", "webvtt", "mov_text", "text"):
            texts.append({"language": stream["language"], "stream": stream["index"], "where": "inside", "id": str(stream["index"]), "role": _role(stream)})
    order = ["", "sounds", "described", "commentary", "signs"]
    texts.sort(key=lambda text: (text["language"] not in config["subtitles"], order.index(text["role"]), text["where"] != "inside"))
    shown, inside = [], []
    for text in texts[:20]:
        name = "text%d.vtt" % zlib.crc32((text["where"] + text["id"]).encode())  # the same words keep their name when others join
        out = os.path.join(folder, name)
        about = {"file": name, "language": text["language"], "name": _language_name(text["language"], len(shown) + 1), "detail": _SAYS[text["role"]],
                 "role": text["role"], "where": text["where"]}
        if not os.path.exists(out):
            if "stream" in text:
                if key:
                    shown.append(dict(about, grows=True, stream=text["stream"]))
                    continue
                about["grows"] = True
                inside.append((text["stream"], out))
            else:
                try:
                    _make_vtt(path, text, out)
                except (OSError, ValueError, Problem):
                    continue
        shown.append(about)
    if inside:
        now["texts"] = threading.Thread(target=_read_inside, args=(path, inside), daemon=True)
        now["texts"].start()
    return _numbered(shown)


def _read_inside(path, streams):
    """All subtitles inside a film, in one reading of it."""
    command = [shutil.which("nice") or "nice", "-n", "10", FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-y", "-i", path]
    for stream, out in streams:
        command += ["-map", "0:%d" % stream, "-c:s", "webvtt", "-flush_packets", "1", "-f", "webvtt", out + ".part"]
    try:
        subprocess.run(command, timeout=900, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        pass
    for _, out in streams:
        if os.path.exists(out + ".part"):
            os.replace(out + ".part", out)


def _make_vtt(path, text, out):
    if "from" in text:
        with urllib.request.urlopen(text["from"], timeout=20) if is_away(text["from"]) else open(text["from"], "rb") as f:
            raw = f.read(4_000_000)
        words = raw.decode("utf-8-sig", errors="replace") if _is_utf8(raw) else raw.decode(_OLD_LETTERS.get(text.get("language"), "cp1252"), errors="replace")
        if not words.lstrip().startswith("WEBVTT"):
            words = "WEBVTT\n\n" + re.sub(r"(\d\d:\d\d:\d\d),(\d\d\d)", r"\1.\2", words.replace("\r\n", "\n"))
        with open(out, "w", encoding="utf-8") as f:
            f.write(re.sub(r"\{\\[^}\n]*\}|</?font[^>\n]*>", "", words))  # colours and places from another player


_OLD_LETTERS = dict({code: "cp1251" for code in ("bg", "mk", "ru", "sr", "uk")}, **{code: "cp1250" for code in ("bs", "cs", "hr", "hu", "pl", "ro", "sk", "sl")},
                    el="cp1253", tr="cp1254", he="cp1255", ar="cp1256")


def _is_utf8(raw):
    try:
        raw.decode("utf-8")
        return True
    except UnicodeDecodeError:
        return False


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
