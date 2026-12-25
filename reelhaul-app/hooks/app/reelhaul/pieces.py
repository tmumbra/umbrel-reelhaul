"""A film made just ahead of the viewer, piece by piece.

The lightest way that works comes first: only the box around the picture and the sound change. The picture itself is made anew
only for a screen that cannot show it, by the video chip when there is one. It is always a few minutes of film and never all of it,
so neither the disk nor the processor has much to do, and other apps go first.
"""
import glob
import os
import re
import shutil
import signal
import subprocess
import threading
import time

from . import paths, quality, watch
from .net import Problem

AHEAD = 180   # seconds of film that are ready before it rests
BEHIND = 300  # and that are kept, for a viewer who jumps back
_FIRST = 3    # the part that must be there before a player begins. With fewer, Safari shows one second and then waits for news
LEFT = 1800   # seconds after which a film that nobody asks for counts as left

_chip = {}    # the video chip of this machine, once somebody needed it


def patient(path):
    """A film that comes over the internet may stop for a moment."""
    return ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "8", "-rw_timeout", "20000000"] \
        if path.startswith("http") else []


def most():
    """How many pictures may be made anew at the same time."""
    return 2 if paths.ON_MAC or chip() else 1


def chip():
    """The video chip, or an empty text. One that is there but does not work is left alone."""
    if "name" not in _chip:
        _chip["name"] = ""
        for name in [] if paths.ON_MAC else sorted(glob.glob("/dev/dri/renderD*")):
            try:
                tried = subprocess.run([watch.FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-vaapi_device", name, "-f", "lavfi", "-i", "color=s=640x360:d=0.2",
                                        "-vf", "format=nv12,hwupload", "-c:v", "h264_vaapi", "-f", "null", "-"], stdin=subprocess.DEVNULL, capture_output=True, timeout=20)
            except (OSError, subprocess.SubprocessError):
                continue
            if tried.returncode == 0:
                _chip["name"] = name
                break
    return _chip["name"]


def begin(now, found, sound, change, texts, at, before=None):
    """Start making the film from about this moment. Answers from which second it really goes."""
    path, folder = now["path"], now["folder"]
    at = max(0, min(at, found["duration"] - 3) if found["duration"] else at)
    start = 0 if at < 1 else at
    if start and not change and not (before and before.at == at and found["video"][0]["index"] == 0):
        before = Ahead(path, at, "0:%d" % found["video"][0]["index"])
    ways = [_picture_by_chip, _picture_by_processor] if change and chip() else [_picture_by_processor if not paths.ON_MAC else _picture_by_mac] if change else [_picture_as_it_is]
    now["long"] = 2 if change else 4
    for way in ways:
        now["process"] = _run(now, path, folder, found, sound, texts, start, way, now["long"], change)
        if _has_begun(now):
            return start if change or not start else _picture_before(found, at, before)
        for name in os.listdir(folder):  # the next way begins with a clean table
            if name.startswith(("part", "index", "init")):
                os.remove(os.path.join(folder, name))
    raise Problem("Reelhaul could not open this video")


class Ahead(threading.Thread):
    """Looks for the whole picture before a moment while something else is asked too."""

    def __init__(self, path, at, stream="0:v:0"):
        super().__init__(daemon=True)
        self.path, self.at, self.stream, self.answer = path, at, stream, None
        self.start()

    def run(self):
        try:
            self.answer = _look_before(self.path, self.stream, self.at)
        except (OSError, subprocess.SubprocessError):
            pass  # then the film counts from the moment that was asked for


def _picture_before(found, at, before):
    """A picture that stays as it is can only begin at a whole picture: the last one before that moment."""
    before.join()
    start = at if before.answer is None else before.answer - found["begins"]
    return start if at - 60 < start <= at + 1 else at


def _look_before(path, stream, at):
    """The moment of the first picture that is read when the film begins at `at`, or None. It reads that one and writes nothing."""
    said = subprocess.run([watch.FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "info", "-debug_ts"] + patient(path) + ["-ss", "%.3f" % at, "-i", path, "-map", stream,
                           "-c", "copy", "-frames:v", "1", "-copyts", "-f", "mpegts", "-y", os.devnull], stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace", timeout=60).stderr
    first = re.search(r"demuxer -> .*?type:video.*?pkt_pts_time:(-?\d+(?:\.\d+)?)", said)
    return float(first[1]) if first else None


def _run(now, path, folder, found, sound, texts, start, way, long, change):
    video = found["video"][0]
    before, picture = way(video)
    command = [shutil.which("nice") or "nice", "-n", "10", watch.FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-y"] + before + patient(path)
    if start:
        command += ["-ss", "%.3f" % start] + ([] if change else ["-noaccurate_seek"])
    command += _calmly(change) + ["-i", path, "-map", "0:%d" % video["index"]] + picture
    if change:
        command += ["-force_key_frames", "expr:gte(t,n_forced*%d)" % long]
    if sound:
        command += ["-map", "0:%d" % sound["index"]] + quality.way(sound, now.get("ears", ()), "aac_at" if paths.ON_MAC else "aac")
    command += ["-max_muxing_queue_size", "4096", "-f", "hls", "-hls_time", str(long), "-hls_playlist_type", "event", "-hls_segment_type", "fmp4", "-hls_flags", "temp_file",
                "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", os.path.join(folder, "part%05d.m4s"), os.path.join(folder, "index.m3u8")]
    for stream, name in texts:
        command += ["-map", "0:%d" % stream, "-c:s", "webvtt", "-output_ts_offset", "%.3f" % start, "-flush_packets", "1", "-f", "webvtt", os.path.join(folder, name)]
    return subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def _calmly(change):
    """Enough to begin at once, then only somewhat faster than the film plays. A machine that races ahead gets hot for nothing."""
    return ["-readrate", "1.5" if change else "4", "-readrate_initial_burst", "24" if change else "45"]


# ---------- the picture ----------
def _picture_as_it_is(video):
    return [], ["-c:v", "copy"] + (["-tag:v", "hvc1"] if video["codec"] == "hevc" else [])


def _picture_by_mac(video):
    return [], ["-c:v", "h264_videotoolbox", "-b:v", "8M", "-pix_fmt", "yuv420p"]


def _facts(video):
    size = re.search(r"\b(\d{2,5})x(\d{2,5})\b", video["rest"])
    return {"wide": int(size[1]) if size else 0, "bright": bool(re.search(r"smpte2084|arib-std-b67", video["rest"])),
            "lines": bool(re.search(r"top first|bottom first|top coded|bottom coded", video["rest"]))}


def _picture_by_chip(video):
    """The chip reads the film, makes the picture smaller, and writes it. What it cannot read, the processor reads for it."""
    facts, name = _facts(video), chip()
    before = ["-init_hw_device", "vaapi=v:" + name, "-filter_hw_device", "v"]
    steps = ["bwdif=deint=interlaced", "format=nv12", "hwupload"] if facts["lines"] else ["format=nv12|p010|vaapi", "hwupload"]
    if not facts["lines"]:
        before += ["-hwaccel", "vaapi", "-hwaccel_device", "v", "-hwaccel_output_format", "vaapi"]
    steps += (["tonemap_vaapi=format=nv12:t=bt709:m=bt709:p=bt709"] if facts["bright"] else []) + ["scale_vaapi=w='min(1920,iw)':h=-2:format=nv12"]
    return before, ["-vf", ",".join(steps), "-c:v", "h264_vaapi", "-b:v", "6M", "-maxrate", "9M", "-bufsize", "12M"]


def _picture_by_processor(video):
    """Hard work, so a very large picture becomes smaller. Half of the processor always stays free for the rest."""
    facts, cores = _facts(video), os.cpu_count() or 2
    half = str(max(1, cores // 2))
    steps = (["bwdif=deint=interlaced"] if facts["lines"] else []) + ["scale='min(%d,iw)':-2" % (1280 if facts["wide"] > 1920 or cores < 8 else 1920)]
    if facts["bright"]:  # colours for a bright television look grey elsewhere
        steps += ["zscale=t=linear:npl=100", "format=gbrpf32le", "zscale=p=bt709", "tonemap=hable:desat=0", "zscale=t=bt709:m=bt709:r=tv"]
    return ["-threads", half, "-filter_threads", half], ["-vf", ",".join(steps + ["format=yuv420p"]), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-maxrate", "6M", "-bufsize", "12M",
                "-threads", half]


# ---------- the pace ----------
def _part(folder, number):
    return os.path.join(folder, "part%05d.m4s" % number)


def _has_begun(now):
    """True as soon as a player may begin, which takes some seconds of film, False when this way does not work."""
    for _ in range(600):
        if now["process"].poll() is not None:
            if now["process"].returncode == 0:
                open(os.path.join(now["folder"], "done"), "w").close()
            return now["process"].returncode == 0
        if os.path.exists(_part(now["folder"], _FIRST)) and os.path.exists(os.path.join(now["folder"], "index.m3u8")):
            return True
        time.sleep(.1)
    now["process"].kill()
    raise Problem("This video takes too long to open. Try again.")


def pace(now):
    """Called twice a second. False when the film broke off, so that the screen asks for it again."""
    folder, process, asked = now["folder"], now["process"], now["asked"]
    made = now.get("made", 0)
    while os.path.exists(_part(folder, made)):
        made += 1
    now["made"] = made
    for old in range(now.get("gone", 0), max(0, asked - BEHIND // now["long"])):
        try:
            os.remove(_part(folder, old))
        except OSError:
            pass
        now["gone"] = old + 1
    if process.poll() is not None:
        if process.returncode == 0 and not os.path.exists(os.path.join(folder, "done")):
            open(os.path.join(folder, "done"), "w").close()
        return process.returncode == 0
    ahead = (made - asked) * now["long"]
    if ahead > AHEAD and not now.get("rests"):
        process.send_signal(signal.SIGSTOP)
        now["rests"] = True
    elif ahead < AHEAD * 2 // 3 and now.get("rests"):
        process.send_signal(signal.SIGCONT)
        now["rests"] = False
    return True
