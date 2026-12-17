"""The media disk: what is on it, and which folder suits a new file."""
import errno
import os
import re
import time

from .names import (QUALITY, VIDEO, clean, episode, episode_only, ext_of, is_sample, movie_key, movie_name, norm, season_of,
                    show_name, spaced, stem)
from .net import Problem
from .state import STATE_DIR, lock

ROOT = os.environ.get("LIBRARY_DIR", "/library")
ALLOW_SAME_DISK = os.environ.get("ALLOW_SAME_DISK") == "1"  # tests only

found = {"folders": [], "shows": {}, "movies": {}, "episodes": set(), "files": set(), "videos": []}


def problem():
    """Why nothing can be saved right now, or an empty text."""
    if not os.path.isdir(ROOT):
        return "No media folder connected. In Umbrel, open this app's settings and choose your Media folder."
    if not ALLOW_SAME_DISK and os.stat(ROOT).st_dev == os.stat(STATE_DIR).st_dev:
        return "The external disk is not mounted, so nothing will be saved. Reconnect it and restart this app."
    if not os.access(ROOT, os.W_OK):
        return "The media folder is read-only for this app."
    return ""


def read():
    """Look at what is already on the disk, so suggestions can be smart."""
    new = {"folders": {"Movies"}, "shows": {}, "movies": {}, "episodes": set(), "files": set(), "videos": []}
    if not problem():
        for folder, subfolders, files in os.walk(ROOT):
            subfolders[:] = [s for s in subfolders if not s.startswith(".") and s != "lost+found"]
            path = os.path.relpath(folder, ROOT)
            parts = [] if path == "." else path.split(os.sep)
            _note_folder(new, parts)
            for name in files:
                if ext_of(name) in VIDEO:
                    _note_video(new, parts, folder, name)
    new["folders"] = sorted(new["folders"], key=str.lower)
    with lock:
        found.update(new)


def _note_folder(new, parts):
    if len(parts) == 1:
        new["folders"].add(parts[0])
    elif len(parts) == 2 and parts[0] == "TV":
        new["shows"][norm(parts[1])] = parts[1]
        new["folders"].add("/".join(parts))
    elif len(parts) == 2 and parts[0] == "Movies":
        new["movies"].setdefault(movie_key(parts[1]), parts[1])


def _note_video(new, parts, folder, name):
    try:
        info = os.stat(os.path.join(folder, name))
    except OSError:
        return
    new["files"].add((name, info.st_size))
    if not is_sample(name, info.st_size):
        new["videos"].append({"path": "/".join(parts + [name]), "name": name, "size": info.st_size,
                              "created": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(info.st_mtime))})
    ep = episode(name)
    if ep:
        show = parts[1] if len(parts) > 1 and parts[0] == "TV" else ep[0]
        new["episodes"].add((norm(show), ep[1], ep[2]))
    elif parts and parts[0] == "Movies":
        new["movies"].setdefault(movie_key(name), "")


def _show_folder(show):
    """The folder of this show. "Some Show 2019" and "Some Show" share one, unless their years differ."""
    known = found["shows"].get(norm(show))
    if known:
        return known
    title, year = show_name(show)
    same = [folder for folder in found["shows"].values()
            if norm(show_name(folder)[0]) == norm(title) and not (year and show_name(folder)[1])]
    return same[0] if len(same) == 1 else clean(show)


def is_unsure(filename, item_name):
    """True for "Some Show Episode 5" when nothing else says whether it is a movie or a show."""
    return bool(episode_only(filename)) and not episode(filename) and not _unnumbered(filename, item_name)


def _unnumbered(filename, item_name):
    """The folder for an episode without a season number, if the show is known or its cloud folder names a season."""
    found_episode = episode_only(filename)
    if not found_episode:
        return ""
    show = found_episode[0] or show_name(spaced(re.split(r"(?i)[ ._](?:s\d|season)", item_name)[0]))[0]
    folder, season = _show_folder(show), season_of(item_name)
    if not show or not (season or folder in found["shows"].values()):
        return ""
    return os.path.join("TV", folder, "Season %02d" % (season or 1))


def auto_folder(filename, item_name, shared):
    """The folder Emby understands: Movies/Name (Year) or TV/Show/Season 01.

    `shared` means `item_name` is a cloud folder with other videos too, so it says nothing about this one.
    """
    ep = episode(filename)
    if ep:
        pack = episode(item_name)
        show = ep[0] or (pack and pack[0]) or spaced(re.split(r"(?i)[ ._]s\d{1,2}\b", item_name)[0]) or "Unnamed show"
        return os.path.join("TV", _show_folder(show), "Season %02d" % ep[1])
    unnumbered = _unnumbered(filename, item_name)
    if unnumbered:
        return unnumbered
    names = [filename] if shared else [filename, item_name]
    with_year = [name for name in names if movie_name(name)[1]]
    with_quality = [name for name in names if QUALITY.search(spaced(name))]
    title, year = movie_name((with_year + with_quality + names)[0])  # the name that looks most like a release
    folder = clean("%s (%s)" % (title, year) if year else title)
    return os.path.join("Movies", found["movies"].get(norm(title) + year) or folder)


def home_folder(filename, item_name, shared, kind):
    """Where a video downloaded at home goes. `kind` is the user's answer, when Reelhaul had to ask."""
    if kind == "tv" and is_unsure(filename, item_name):
        show = episode_only(filename)[0] or show_name(spaced(stem(item_name)))[0]
        return os.path.join("TV", _show_folder(show), "Season 01")
    return auto_folder(filename, item_name, shared)


def folder_for(filename, item_name, shared, choice):
    """Where one file goes. `choice` is the user's folder, or empty for the suggestion."""
    ep = episode(filename)
    if not choice or (choice == "Movies" and not ep):
        return auto_folder(filename, item_name, shared)
    if choice == "Movies":
        return os.path.join("Movies", clean(stem(filename)))
    if ep and choice.startswith("TV/") and choice.count("/") == 1:
        return os.path.join(choice, "Season %02d" % ep[1])
    return choice


def safe_choice(value):
    """Check a folder the user typed or picked. It must stay inside the library."""
    value = str(value or "").strip().strip("/")
    if not value:
        return ""
    parts = [p.strip() for p in value.split("/")]
    if len(parts) > 4 or any(not p or p.startswith(".") or clean(p) != p for p in parts):
        raise Problem("That folder name cannot be used: %s" % value[:80])
    known = {f.lower(): f for f in found["folders"]}
    return known.get("/".join(parts).lower()) or "/".join([known.get(parts[0].lower(), parts[0])] + parts[1:])


def place(unfinished, path):
    """Give a finished download its name in the library, without replacing anything. Returns the final path."""
    path = _claim_name(path)
    try:
        os.replace(unfinished, path)
    except OSError as error:
        if os.path.getsize(path) == 0:
            os.remove(path)  # only the empty file made one line above
        if error.errno == errno.EXDEV:
            raise Problem("That folder is on a different disk than your media folder. Choose another folder.")
        raise
    return path


def _claim_name(path):
    """Reserve this path with an empty file, or one with (2), (3)... if the name is taken."""
    base, ext = os.path.splitext(path)
    number, candidate = 2, path
    while True:
        try:
            os.close(os.open(candidate, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o666))
            return candidate
        except FileExistsError:
            candidate = "%s (%d)%s" % (base, number, ext)
            number += 1


def suggest(row):
    """Add to one row of the file list: a folder, a reason, how to show it, and whether you already have it."""
    videos = row.get("videos") or [{"name": row["name"], "size": row.get("size") or 0}]
    item_name = row["parent"] or row["name"]
    folders = [auto_folder(v["name"], item_name, row.get("shares_folder")) for v in videos]
    shared = {os.path.dirname(f) for f in folders}
    if len(set(folders)) == 1:
        to = folders[0]
    else:
        to = shared.pop() if len(shared) == 1 else "Movies and TV"
    have = sum(_have(video, folder) for video, folder in zip(videos, folders))
    if have == len(videos):
        why = "Already on your disk"
    elif have:
        why = "%d of %d are already on your disk" % (have, len(videos))
    elif any(is_unsure(v["name"], item_name) for v in videos):
        why = "Movie or TV show? Choose with Save to"
    elif not folders[0].startswith("TV"):
        why = "Suggested: looks like a movie"
    elif norm(folders[0].split(os.sep)[1]) in found["shows"]:
        why = "Suggested: you already have this show"
    else:
        why = "Suggested: new show, makes a new folder"
    row.update(to=to, why=why, have=bool(have), **_shown_as(videos, folders[0]))


def _shown_as(videos, folder):
    """The kind, title and numbers the page needs for browsing. The folder already has the tidy title."""
    top, title = folder.split(os.sep)[:2]
    shown = {"kind": "tv" if top == "TV" else "movie", "title": title, "year": "", "season": 0, "episode": 0}
    dated = re.match(r"(.+) \((\d{4})\)$", title)
    if top == "Movies" and dated:
        shown.update(title=dated[1], year=dated[2])
    ep = episode(videos[0]["name"])
    if ep:
        shown.update(season=ep[1], episode=ep[2] if len(videos) == 1 else 0)
    return shown


def on_disk():
    """Rows for the file list: every video in the media folder."""
    for video in found["videos"]:
        folder = os.path.dirname(video["path"])
        named = folder if folder.count("/") and folder.split("/")[0] in ("TV", "Movies") else \
            auto_folder(video["name"], video["name"], True)
        yield dict(video, to=folder, **_shown_as([video], named))


def _have(video, folder):
    if (clean(video["name"]), video["size"]) in found["files"]:
        return True
    ep, title = episode(video["name"]), folder.split(os.sep)[1]
    return (norm(title), ep[1], ep[2]) in found["episodes"] if ep else movie_key(title) in found["movies"]
