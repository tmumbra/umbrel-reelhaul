"""Everything the app remembers. Change these dictionaries in place, while holding `lock`."""
import json
import os
import threading

from .net import Problem

STATE_DIR = os.environ.get("STATE_DIR", "/data")

lock = threading.RLock()
config = {"putio_key": "", "offcloud_key": "", "emby_url": "http://emby_server_1:8096", "emby_key": "",
          "home_on": False, "home_speed": "night", "home_vpn": "", "vpn_settings": {},
          "answers": {}}  # what the user said about unclear titles: compared name -> "movie" or "tv"
videos = {}  # key -> one row in the file list
jobs = {}    # id -> one download
home = {}    # id -> one magnet that is downloaded at home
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
            raise Problem("Umbrel could not save this app's data (%s). Is its storage full?" % error.strerror)


def save_config():
    save("config.json", config)


def save_videos():
    save("videos.json", videos)


def save_jobs():
    save("jobs.json", jobs)


def save_home():
    save("home.json", home)


def restore():
    config.update(load("config.json"))
    videos.update(load("videos.json"))
    jobs.update(load("jobs.json"))
    home.update(load("home.json"))
    for job in jobs.values():
        if job["state"] == "downloading":  # the app was restarted mid-download
            job["state"] = "queued"
