"""Everything the app remembers. Change these dictionaries in place, while holding `lock`."""
import json
import os
import threading

from . import paths
from .net import Problem

STATE_DIR = paths.STATE

lock = threading.RLock()
config = {"putio_key": "", "offcloud_key": "", "emby_url": "http://localhost:8096" if paths.ON_MAC else "http://emby_server_1:8096", "emby_key": "",
          "home_on": False, "home_speed": "fast" if paths.ON_MAC else "night", "home_vpn": "", "vpn_settings": {},
          "folders": {"movie": "Movies", "tv": "TV", "music": "Music", "other": "Other"},  # inside the media folder
          "clean_cloud": False, "notify": True, "updates": True, "share": False, "feed": "",
          "missing": True,  # look for episodes that are missing
          "subtitles": [],  # languages that every video should have
          "quality": "1080p", "sources": {},  # where a title is searched: source -> its name
          "answers": {}}  # what the user said about unclear titles: compared name -> "movie" or "tv"
videos = {}  # key -> one row in the file list
jobs = {}    # id -> one download
home = {}    # id -> one magnet that is downloaded at home
arrived = {}  # id -> one title that was downloaded lately
wishes = {}  # id -> one title to download as soon as it is available
copies = {}  # a short name for one cloud file -> the checked copy on the disk, kept after its download is forgotten
problems = {"putio": "", "offcloud": "", "emby": ""}
view = {"version": 1, "checked": 0}  # tells the page when the file list changed


def load(name):
    try:
        with open(os.path.join(STATE_DIR, name)) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def save(name, value):
    """Write a private file in one step, so a power cut cannot leave half of it."""
    path = os.path.join(STATE_DIR, name)
    with lock:
        try:
            fd = os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(json.dumps(value))
                f.flush()
                os.fsync(f.fileno())
            os.replace(path + ".new", path)
        except OSError as error:
            raise Problem("This %s could not save Reelhaul's data (%s). Is its storage full?" % (paths.HERE, error.strerror))


def save_config():
    save("config.json", config)


def save_videos():
    save("videos.json", videos)


def save_jobs():
    save("jobs.json", jobs)


def save_home():
    save("home.json", home)


def save_wishes():
    save("wishes.json", wishes)


def save_arrived():
    save("arrived.json", arrived)


def save_copies():
    save("copies.json", copies)


def restore():
    os.makedirs(STATE_DIR, exist_ok=True)
    saved = load("config.json")
    config.update(saved, folders=dict(config["folders"], **saved.get("folders", {})))
    copies.update(load("copies.json"))
    wishes.update(load("wishes.json"))
    arrived.update(load("arrived.json"))
    videos.update(load("videos.json"))
    jobs.update(load("jobs.json"))
    home.update(load("home.json"))
    for job in jobs.values():
        if job["state"] == "downloading":  # the app was restarted mid-download
            job["state"] = "queued"
