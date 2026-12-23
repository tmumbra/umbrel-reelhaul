"""A film made just ahead of the viewer, piece by piece, for an Umbrel and for films on Put.io.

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
import time

from . import paths, watch
from .net import Problem

AHEAD = 180   # seconds of film that are ready before it rests
BEHIND = 300  # and that are kept, for a viewer who jumps back
LEFT = 1800   # seconds after which a film that nobody asks for counts as left

_chip = {}    # the video chip of this machine, once somebody needed it


def patient(path):
    """A film that comes over the internet may stop for a moment."""
    return ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "8", "-rw_timeout", "20000000"] \
        if path.startswith("http") else []


def most():
    """How many pictures may be made anew at the same time."""
    return 2 if chip() else 1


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


def begin(now, found, sound, change, texts, at):
    """Start making the film from about this moment. Answers from which second it really goes."""
    path, folder = now["path"], now["folder"]
    at = max(0, min(at, found["duration"] - 3) if found["duration"] else at)
    start = at if change or at < 1 else _picture_before(path, found, at)
    start = 0 if start < 1 else start
    ways = [_picture_by_chip, _picture_by_processor] if change and chip() else [_picture_by_processor if not paths.ON_MAC else _picture_by_mac] if change else [_picture_as_it_is]
    now["long"] = 2 if change else 6
    for way in ways:
        now["process"] = _run(path, folder, found, sound, texts, start, way, now["long"], change)
        if _has_begun(now):
            return start
        for name in os.listdir(folder):  # the next way begins with a clean table
            if name.startswith(("part", "index", "init")):
                os.remove(os.path.join(folder, name))
    raise Problem("Reelhaul could not open this video")


def _picture_before(path, found, at):
    """A picture that stays as it is can only begin at a whole picture. This finds the last one before that moment."""
    said = subprocess.run([watch.FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error"] + patient(path) + ["-ss", "%.3f" % at, "-i", path, "-map", "0:%d" % found["video"][0]["index"],
                           "-c", "copy", "-frames:v", "1", "-copyts", "-f", "framecrc", "-"], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60).stdout
    base, first = re.search(r"#tb 0: (\d+)/(\d+)", said), re.search(r"^0,\s*-?\d+,\s*(-?\d+)", said, re.M)
    if not base or not first:
        return at
    start = int(first[1]) * int(base[1]) / int(base[2]) - found["begins"]
    return start if at - 60 < start <= at + 1 else at


def _run(path, folder, found, sound, texts, start, way, long, change):
    video = found["video"][0]
    before, picture = way(video)
    command = [shutil.which("nice") or "nice", "-n", "10", watch.FFMPEG, "-hide_banner", "-nostdin", "-loglevel", "error", "-y"] + before + patient(path)
    if start:
        command += ["-ss", "%.3f" % (start + (0 if change else .01))] + ([] if change else ["-noaccurate_seek"])
    command += ["-i", path, "-map", "0:%d" % video["index"]] + picture
    if change:
        command += ["-force_key_frames", "expr:gte(t,n_forced*%d)" % long]
    if sound:
        command += ["-map", "0:%d" % sound["index"], "-c:a", "aac_at" if paths.ON_MAC else "aac", "-b:a", "192k", "-ac", "2"]
    command += ["-max_muxing_queue_size", "4096", "-f", "hls", "-hls_time", str(long), "-hls_playlist_type", "event", "-hls_segment_type", "fmp4", "-hls_flags", "temp_file",
                "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", os.path.join(folder, "part%05d.m4s"), os.path.join(folder, "index.m3u8")]
    for stream, name in texts:
        command += ["-map", "0:%d" % stream, "-c:s", "webvtt", "-flush_packets", "1", "-f", "webvtt", os.path.join(folder, name)]
    return subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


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
    """Hard work, so a very large picture becomes smaller. One processor core always stays free for the rest."""
    facts, cores = _facts(video), os.cpu_count() or 2
    steps = (["bwdif=deint=interlaced"] if facts["lines"] else []) + ["scale='min(%d,iw)':-2" % (1280 if facts["wide"] > 1920 else 1920)]
    if facts["bright"]:  # colours for a bright television look grey elsewhere
        steps += ["zscale=t=linear:npl=100", "format=gbrpf32le", "zscale=p=bt709", "tonemap=hable:desat=0", "zscale=t=bt709:m=bt709:r=tv"]
    return [], ["-vf", ",".join(steps + ["format=yuv420p"]), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-maxrate", "6M", "-bufsize", "12M",
                "-threads", str(max(1, cores - 1))]


# ---------- the pace ----------
def _part(folder, number):
    return os.path.join(folder, "part%05d.m4s" % number)


def _has_begun(now):
    """True as soon as a player may begin, False when this way does not work."""
    for _ in range(600):
        if now["process"].poll() is not None:
            if now["process"].returncode == 0:
                open(os.path.join(now["folder"], "done"), "w").close()
            return now["process"].returncode == 0
        if os.path.exists(_part(now["folder"], 4)) and os.path.exists(os.path.join(now["folder"], "index.m3u8")):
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
