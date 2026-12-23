"""Watching a film on the Mac, or on a TV, tablet or phone in the same home.

On a Mac a video is repackaged for Apple's player as it plays: the picture stays as it is, only the box around it changes.
A picture that Apple's player cannot show is converted by the Mac's own video chip. Nothing is copied to the library,
and the repackaged copy is removed when nobody watches it any more.

An Umbrel never repackages or converts: it sends the file as it is, which costs it almost nothing. So does a Mac when that is enough.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import time

from . import catalog, library, paths, subtitles, tools
from .names import VIDEO, ext_of, spaced, stem
from .net import Problem
from .state import STATE_DIR, config, load, lock, save

FFMPEG = os.path.join(tools.DIR, "ffmpeg") if tools.DIR else shutil.which("ffmpeg") or ""
CACHE = os.path.join(STATE_DIR, "watching")
KINDS = {".m3u8": "application/vnd.apple.mpegurl", ".m4s": "video/mp4", ".mp4": "video/mp4", ".vtt": "text/vtt"}
_SAFE = re.compile(r"^(index\.m3u8|init\.mp4|part\d{5}\.m4s|text\d{1,2}\.vtt)$")
_PLAYS = {"h264", "hevc"}  # what Apple's player shows on every Apple silicon Mac, iPad and Apple TV
_DONE = 0.92  # past this part of a film, it counts as watched

_MOST = 3       # screens in one home that watch different films at the same time
_IDLE = 600     # seconds after which a film that nobody asks for counts as left

_lock = threading.Lock()
_open = {}      # id -> {"path", "folder", "process", "texts", "used", "viewers"}: the films that are being watched
_wanted = []    # what happens in the background steps back while something opens


def ready():
    """This machine can prepare any video. Without it, a video is sent as it is."""
    return bool(FFMPEG) and os.path.isfile(FFMPEG)


def busy():
    """Somebody is watching now."""
    with _lock:
        return bool(_wanted) or any(time.time() - each["used"] < 120 for each in _open.values())


def start(key, sound=None, convert=False):
    """Prepare a video from the library and say where it can be played. `sound` is the number of a sound track.
    `convert` makes a picture that every screen can show."""
    path = _video(key)
    if not ready():
        return _as_it_is(key, path, {"audio": [], "text": [], "duration": 0}, None)
    _wanted.append(key)
    try:
        found = _inspect(path)
        chosen = _audio(found, sound)
        if not convert and _plays_already(path, found, chosen):
            return _as_it_is(key, path, found, chosen)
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
        at = _position(key)
        _wait_for_start(now, at)
    finally:
        _wanted.remove(key)
    return dict(_about(key, found, chosen, texts, at), id=number, src="watch/%s/index.m3u8" % number)


def _as_it_is(key, path, found, chosen):
    """The file itself, for a screen that can play it."""
    number = _number(path, "film", False)
    folder = os.path.join(CACHE, number)
    os.makedirs(folder, exist_ok=True)
    with _lock:
        now = _open.setdefault(number, {"path": path, "folder": folder, "process": None, "texts": None, "viewers": 0, "used": 0})
        now.update(used=time.time(), viewers=now["viewers"] + 1)
        save_texts(folder, _texts(path, found, folder, now))
        _forget_strays()
    return dict(_about(key, found, chosen, load_texts(folder), _position(key)), id=number, src="watch/%s/film" % number, direct=True)


def _about(key, found, chosen, texts, at):
    from . import preview
    return {"title": _title(key), "duration": found["duration"], "at": at, "texts": texts, "key": key, "shots": preview.shots(key),
            "audio": [dict(zip(("name", "detail"), _sound_name(each, i + 1)), index=each["index"]) for i, each in enumerate(found["audio"])],
            "sound": chosen and chosen["index"]}


def _number(path, sound, convert):
    return hashlib.sha256(("%s|%s|%s%s" % (path, os.path.getmtime(path), sound, "|all" if convert else "")).encode()).hexdigest()[:16]


def _plays_already(path, found, sound):
    """Every screen plays an MP4 with the usual picture and sound, so nothing needs to be prepared."""
    video, sounds = found["video"][0], found["audio"]
    return (ext_of(path) in (".mp4", ".m4v", ".mov") and (video["codec"] == "h264" and "yuv420p10" not in video["rest"] or video["codec"] == "hevc" and "hvc1" in video["rest"])
            and (not sounds or sound is sounds[0] and sound["codec"] == "aac"))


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
            save_texts(now["folder"], _texts(path, found, now["folder"], now))
        return load_texts(same[-1]["folder"])


def file(number, name):
    """One part of a prepared video: (bytes, kind), or None."""
    if not re.fullmatch(r"[0-9a-f]{16}", str(number)) or not _SAFE.match(str(name)):
        return None
    where = os.path.join(CACHE, number, name)
    if number in _open:
        _open[number]["used"] = time.time()
    if name.endswith(".vtt"):
        making = _open.get(number, {}).get("texts")
        if making and making.is_alive() and not os.path.exists(where):
            making.join(180)  # subtitles inside the film are read in the background, while it already plays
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
    with lock:
        _note(key, seconds, duration)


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
    save("watching.json", places)


def seen(key):
    return key in load("watching.json").get("_seen", {})


def _position(key):
    place = load("watching.json").get(key, 0)
    return place[0] if isinstance(place, list) else place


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
    if not isinstance(key, str) or not key.startswith("local:"):
        raise Problem("Only a video on %s can be played" % paths.DISK)
    relative = key[6:]
    if relative not in {row["file"] for row in catalog.at_home()}:
        raise Problem("This video is gone. Reelhaul will look again.")
    path = os.path.realpath(os.path.join(library.ROOT, relative))
    if not path.startswith(os.path.realpath(library.ROOT) + os.sep) or ext_of(path) not in VIDEO or not os.path.isfile(path):
        raise Problem("This video is gone. Reelhaul will look again.")
    return path


def _title(key):
    row = next((row for row in catalog.at_home() if row["file"] == key[6:]), {})
    title = row.get("title") if row.get("title") and row.get("kind") != "other" else spaced(stem(os.path.basename(key)))
    if row.get("season") and row.get("episode"):
        return "%s, Season %d, Episode %d" % (title, row["season"], row["episode"])
    return title


def _inspect(path):
    """The streams in a video, read from what ffmpeg says about it."""
    said = subprocess.run([FFMPEG, "-hide_banner", "-nostdin", "-i", path], capture_output=True, text=True,
                          errors="replace", timeout=60).stderr
    duration = re.search(r"Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)", said)
    streams = {"video": [], "audio": [], "text": []}
    for number, language, kind, codec, rest in re.findall(
            r"Stream #0:(\d+)(?:\[\w+\])?(?:\((\w+)\))?: (Video|Audio|Subtitle): (\w+)([^\n]*)", said):
        if kind == "Video" and "attached pic" in rest:
            continue  # a cover picture, not the film
        streams[{"Video": "video", "Audio": "audio", "Subtitle": "text"}[kind]].append(
            {"index": int(number), "language": subtitles.code_of(language), "codec": codec, "rest": rest})
    if not streams["video"]:
        raise Problem("This file has no picture to play")
    return dict(streams, duration=(int(duration[1]) * 3600 + int(duration[2]) * 60 + float(duration[3])) if duration else 0)


def _audio(found, sound=None):
    """The sound track the viewer chose, or the one in the language of the film: the first one, unless the user's own language is there too."""
    sounds = found["audio"]
    picked = [each for each in sounds if each["index"] == sound]
    if picked:
        return picked[0]
    mine = [sound for sound in sounds if sound["language"] and sound["language"] in config["subtitles"]]
    return (mine or sounds or [None])[0]


def _sound_name(sound, number):
    """("English", "5.1"), or ("Sound 2", "stereo") for a track that does not say its language."""
    channels = re.search(r"\b(5\.1|7\.1|stereo|mono)\b", sound["rest"])
    return subtitles.full_name(sound["language"]) or "Sound %d" % number, channels[1] if channels else ""


def _package(path, found, folder, sound, convert=False):
    video = found["video"][0]
    command = [FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-i", path, "-map", "0:%d" % video["index"]]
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
def _texts(path, found, folder, now):
    """Every subtitle for this video: the files beside it, then those inside it. The user's language comes first.

    Files beside it are small and ready at once. Those inside are read in one pass in the background: reading them
    means reading the whole film, and the film should not wait for that."""
    texts, own = [], stem(os.path.basename(path)).lower() + "."
    folder_of_video = os.path.dirname(path)
    for name in sorted(os.listdir(folder_of_video)):
        if subtitles.is_subtitle(name) and name.lower().startswith(own) and ext_of(name) in (".srt", ".vtt"):
            language = subtitles.code_of(stem(name)[len(own) - 1:].strip(".").split(".")[0])
            texts.append({"language": language, "from": os.path.join(folder_of_video, name), "where": "beside"})
    for stream in found["text"]:
        if stream["codec"] in ("subrip", "ass", "ssa", "webvtt", "mov_text", "text"):
            texts.append({"language": stream["language"], "stream": stream["index"], "where": "inside"})
    texts.sort(key=lambda text: text["language"] not in config["subtitles"])
    shown, inside = [], []
    for number, text in enumerate(texts[:20]):
        name = "text%d.vtt" % number
        out = os.path.join(folder, name)
        if not os.path.exists(out):
            if "stream" in text:
                inside.append((text["stream"], out))
            else:
                try:
                    _make_vtt(path, text, out)
                except (OSError, ValueError):
                    continue
        shown.append({"file": name, "language": text["language"], "name": _language_name(text["language"], len(shown) + 1),
                      "where": text["where"]})
    if inside:
        now["texts"] = threading.Thread(target=_read_inside, args=(path, inside), daemon=True)
        now["texts"].start()
    return shown


def _read_inside(path, streams):
    """All subtitles inside a film, in one reading of it."""
    command = [FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-y", "-i", path]
    for stream, out in streams:
        command += ["-map", "0:%d" % stream, "-c:s", "webvtt", "-f", "webvtt", out + ".part"]
    try:
        subprocess.run(command, timeout=900, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        pass
    for _, out in streams:
        if os.path.exists(out + ".part"):
            os.replace(out + ".part", out)


def _make_vtt(path, text, out):
    if "from" in text:
        with open(text["from"], "rb") as f:
            raw = f.read(4_000_000)
        words = raw.decode("utf-8-sig", errors="replace") if _is_utf8(raw) else raw.decode("cp1252", errors="replace")
        if not words.lstrip().startswith("WEBVTT"):
            words = "WEBVTT\n\n" + re.sub(r"(\d\d:\d\d:\d\d),(\d\d\d)", r"\1.\2", words.replace("\r\n", "\n"))
        with open(out, "w", encoding="utf-8") as f:
            f.write(words)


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
