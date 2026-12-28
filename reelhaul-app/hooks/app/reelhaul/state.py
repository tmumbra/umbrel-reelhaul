"""Everything the app remembers. Change these dictionaries in place, while holding `lock`."""
import json
import os
import threading

from . import paths
from .net import Problem

STATE_DIR = paths.STATE

lock = threading.RLock()
config = {
    "putio_key": "",
    "offcloud_key": "",
    "emby_url": "http://localhost:8096" if paths.ON_MAC else "http://emby_server_1:8096",
    "emby_key": "",
    "home_on": False,
    "home_speed": "fast" if paths.ON_MAC else "night",
    "home_vpn": "",
    "vpn_settings": {},
    # inside the media folder. "" is the media folder itself, and kinds may share a folder. A Mac
    # starts with everything in Downloads.
    "folders": dict.fromkeys(("movie", "tv", "music", "books", "other"), "") if paths.ON_MAC else {
        "movie": "Movies", "tv": "TV", "music": "Music", "books": "Audiobooks", "other": "Other"
    },
    "clean_cloud": False,
    "notify": True,
    "updates": True,
    "share": False,
    "feed": "",
    "missing": True,  # look for episodes that are missing
    "recap": True,    # where were we, for whoever was away
    "speaks": True,   # the poster says one line of its film, when somebody presses the button
    # the user's own free key for the pages with what is on, and the country
    "tmdb_key": "",
    "region": "",
    "opensubtitles": {},  # the key, user name and password of the user's own account
    "space_guard": True,  # warns before the disk is full
    "subtitles": [],      # languages that every video should have
    "quality": "1080p",
    "sources": {},        # where a title is searched: source -> its name
    "answers": {},        # what the user said about unclear titles: its name -> "movie" or "tv"
    "moved": {},          # what the user moved to another group: key of a cloud file -> its kind
    "layout": 2,          # 2: folders as since 2.5
}
videos = {}  # key -> one row in the file list
jobs = {}    # id -> one download
home = {}    # id -> one magnet that is downloaded at home
arrived = {}  # id -> one title that was downloaded lately
wishes = {}  # id -> one title to download as soon as it is available
# files that Reelhaul saved, relative to the media folder. Where kinds share a folder, only these
# are media
mine = set()
# a short name for one cloud file -> the checked copy on the disk, kept after its download is
# forgotten
copies = {}
problems = {"putio": "", "offcloud": "", "emby": ""}
view = {"version": 1, "checked": 0}  # tells the page when the file list changed


def load(name):
    try:
        with open(os.path.join(STATE_DIR, name)) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def load_once(name, known, ready):
    """Puts a file into `known` the first time somebody needs it. `ready` tells that it is there."""
    if ready.is_set():
        return
    with lock:
        if not ready.is_set():
            known.update(load(name))
            ready.set()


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
            raise Problem(
                "This %s could not save Reelhaul's data (%s). Is its storage full?"
                % (paths.HERE, error.strerror)
            )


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


def save_mine():
    save("mine.json", sorted(mine))


def save_copies():
    save("copies.json", copies)


def _room_for_books(folders):
    """A folder beside the others, and never one that already belongs to them. Where everything lies
    together, books do too.
    """
    if paths.ON_MAC and "" in folders.values():
        return ""
    taken = [folder.lower() for folder in folders.values()]
    free = [
        name
        for name in ("Audiobooks", "Read to me", "Reelhaul audiobooks")
        if not any((folder + "/").startswith(name.lower() + "/") for folder in taken)
    ]
    return free[0]


def restore():
    os.makedirs(STATE_DIR, exist_ok=True)
    saved = load("config.json")
    folders = saved.get("folders", {})
    config.update(saved, folders=dict(config["folders"], **folders))
    if folders and "books" not in folders:  # audiobooks have a folder of their own since 3.1.2
        config["folders"]["books"] = _room_for_books(folders)
    # what a Mac used before 2.5
    old = {"movie": "Movies", "tv": "TV", "music": "Music", "other": "Other"}
    if (
        paths.ON_MAC
        and saved
        and "layout" not in saved
        and folders == old
        and not any(os.path.isdir(os.path.join(paths.LIBRARY, f)) for f in old.values())
    ):
        # nothing was saved in those folders, so it is Downloads itself
        config["folders"] = dict.fromkeys([*old, "books"], "")
    copies.update(load("copies.json"))
    known = load("mine.json")
    mine.update(known if isinstance(known, list) else ())
    wishes.update(load("wishes.json"))
    arrived.update(load("arrived.json"))
    videos.update(load("videos.json"))
    jobs.update(load("jobs.json"))
    home.update(load("home.json"))
    for job in jobs.values():
        if job["state"] == "downloading":  # the app was restarted mid-download
            job["state"] = "queued"
