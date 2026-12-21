"""Watching a film on the Mac, or on a TV or tablet in the same home.

A video is repackaged for Apple's player as it plays: the picture stays as it is, only the box around it changes.
A picture that Apple's player cannot show is converted by the Mac's own video chip. Nothing is copied to the library,
and the repackaged copy is removed when another film starts.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import time

from . import catalog, library, subtitles, tools
from .names import VIDEO, ext_of, stem
from .net import Problem
from .state import STATE_DIR, config, load, save

FFMPEG = os.path.join(tools.DIR, "ffmpeg") if tools.DIR else shutil.which("ffmpeg") or ""
CACHE = os.path.join(STATE_DIR, "watching")
KINDS = {".m3u8": "application/vnd.apple.mpegurl", ".m4s": "video/mp4", ".mp4": "video/mp4", ".vtt": "text/vtt"}
_SAFE = re.compile(r"^(index\.m3u8|init\.mp4|part\d{5}\.m4s|text\d{1,2}\.vtt)$")
_PLAYS = {"h264", "hevc"}  # what Apple's player shows on every Apple silicon Mac, iPad and Apple TV
_DONE = 0.92  # past this part of a film, it counts as watched

_lock = threading.Lock()
_now = {"id": "", "process": None, "path": "", "folder": "", "texts": None}


def ready():
    return bool(FFMPEG) and os.path.isfile(FFMPEG)


def start(key, sound=None):
    """Prepare a video from the library and say where it can be played. `sound` is the number of a sound track."""
    if not ready():
        raise Problem("Playing needs Reelhaul for Mac")
    path = _video(key)
    found = _inspect(path)
    chosen = _audio(found, sound)
    number = hashlib.sha256(("%s|%s|%s" % (path, os.path.getmtime(path), chosen and chosen["index"])).encode()).hexdigest()[:16]
    folder = os.path.join(CACHE, number)
    with _lock:
        if _now["id"] != number:
            _stop()
            _forget_others(number)
            os.makedirs(folder, exist_ok=True)
            if not os.path.exists(os.path.join(folder, "done")):
                _now["process"] = _package(path, found, folder, chosen)
            _now.update(id=number, path=path, folder=folder)
            save_texts(folder, _texts(path, found, folder))
        texts = load_texts(folder)
    at = _position(key)
    _wait_for_start(folder, at)
    return {"id": number, "title": _title(key), "duration": found["duration"], "at": at, "texts": texts, "key": key,
            "audio": [dict(zip(("name", "detail"), _sound_name(each, i + 1)), index=each["index"]) for i, each in enumerate(found["audio"])],
            "sound": chosen and chosen["index"]}


def more_texts(key, language):
    """Fetch subtitles in another language from Open Subtitles, for the video that is playing."""
    from . import opensubs
    path = _video(key)
    if subtitles.code_of(language) != language or language not in subtitles.LANGUAGES:
        raise Problem("Unknown language")
    row = next((row for row in catalog.at_home() if row["file"] == key[6:]), None)
    if not row:
        raise Problem("This video is gone. Reelhaul will look again.")
    if not opensubs.fetch(row, language, path):
        raise Problem("Open Subtitles has nothing in %s for this one yet" % subtitles.full_name(language))
    with _lock:
        if _now.get("path") != path:
            raise Problem("Start the video again")
        save_texts(_now["folder"], _texts(path, _inspect(path), _now["folder"]))
        return load_texts(_now["folder"])


def file(number, name):
    """One part of a prepared video: (bytes, kind), or None."""
    if not re.fullmatch(r"[0-9a-f]{16}", str(number)) or not _SAFE.match(str(name)):
        return None
    where = os.path.join(CACHE, number, name)
    if name.endswith(".vtt"):
        making = _now["texts"]
        if making and making.is_alive() and _now["id"] == number and not os.path.exists(where):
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


def stop():
    with _lock:
        _stop()


# ---------- the video ----------
def _video(key):
    if not isinstance(key, str) or not key.startswith("local:"):
        raise Problem("Only a video on this Mac can be played")
    relative = key[6:]
    if relative not in {row["file"] for row in catalog.at_home()}:
        raise Problem("This video is gone. Reelhaul will look again.")
    path = os.path.realpath(os.path.join(library.ROOT, relative))
    if not path.startswith(os.path.realpath(library.ROOT) + os.sep) or ext_of(path) not in VIDEO or not os.path.isfile(path):
        raise Problem("This video is gone. Reelhaul will look again.")
    return path


def _title(key):
    row = next((row for row in catalog.at_home() if row["file"] == key[6:]), {})
    title = row.get("title") or stem(os.path.basename(key))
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


def _package(path, found, folder, sound):
    video = found["video"][0]
    command = [FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-i", path, "-map", "0:%d" % video["index"]]
    if video["codec"] in _PLAYS:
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


def _wait_for_start(folder, at=0):
    """The player may begin once a few parts exist, or all of a short video: Safari plays a video that is
    still growing only from the third part from its end. A copy is that far within a second, a conversion in a few.

    A film that goes on where it stopped waits a little longer, for the whole copy: Safari then jumps there at once.
    A long or slow one begins anyway, and the page jumps as soon as that part is ready."""
    for step in range(200):
        begun = os.path.exists(os.path.join(folder, "index.m3u8")) and os.path.exists(os.path.join(folder, "part00004.m4s"))
        if os.path.exists(os.path.join(folder, "done")) or begun and (not at or step >= 150):
            return
        if _now["process"] and _now["process"].poll() not in (None, 0):
            raise Problem("Reelhaul could not open this video")
        time.sleep(0.1)
    raise Problem("This video takes too long to open. Try again.")


def _stop():
    process = _now["process"]
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(4)
        except subprocess.TimeoutExpired:
            process.kill()
    _now.update(id="", process=None)


def _forget_others(keep):
    """Only one repackaged video is kept, so the disk does not fill up."""
    if os.path.isdir(CACHE):
        for name in os.listdir(CACHE):
            if name != keep and re.fullmatch(r"[0-9a-f]{16}", name):
                shutil.rmtree(os.path.join(CACHE, name), ignore_errors=True)


# ---------- subtitles ----------
def _texts(path, found, folder):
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
        _now["texts"] = threading.Thread(target=_read_inside, args=(path, inside), daemon=True)
        _now["texts"].start()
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
