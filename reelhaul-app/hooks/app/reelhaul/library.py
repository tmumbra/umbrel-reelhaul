"""The media disk: what is on it, and which folder suits a new file."""
import errno
import os
import re
import time

from . import paths, subtitles
from .identify import identify_all
from .names import AUDIO, KNOWN_JUNK, VIDEO, clean, episode, ext_of, is_sample, movie_key, norm, show_name, stem
from .net import Problem
from .state import STATE_DIR, config, lock, save_config

ROOT = paths.LIBRARY

_DISC = re.compile(r"(?i)^(?:cd|dis[ck])[ ._-]?\d+$")  # "CD1" is a part of an album, not its name

found = {"folders": [], "shows": {}, "movies": {}, "episodes": set(), "files": set(), "videos": [], "others": []}


def shelf(kind):
    """The folder the user chose for "movie", "tv", "music" or "other"."""
    return config["folders"][kind]


def _on_shelf(parts, kind):
    """The folders inside this shelf, or None if `parts` lies elsewhere."""
    top = shelf(kind).split("/")
    return parts[len(top):] if parts[:len(top)] == top else None


def problem():
    """Why nothing can be saved right now, or an empty text."""
    if paths.ON_MAC and not os.path.isdir(ROOT):
        return "The folder %s is not there. Connect its disk, or choose another folder in Settings." % paths.library_name()
    if not os.path.isdir(ROOT):
        return "No media folder connected. In Umbrel, open this app's settings and choose your Media folder."
    if not paths.SAME_DISK_IS_FINE and os.stat(ROOT).st_dev == os.stat(STATE_DIR).st_dev:
        return "The external disk is not mounted, so nothing will be saved. Reconnect it and restart this app."
    if paths.ON_MAC and not _may_look():
        return "macOS does not let Reelhaul open this folder. Allow it in System Settings, Privacy & Security, Files & Folders."
    if not os.access(ROOT, os.W_OK):
        return "The media folder is read-only for this app."
    return ""


def _may_look():
    try:
        with os.scandir(ROOT):
            return True
    except OSError:
        return False


def read():
    """Look at what is already on the disk, so suggestions can be smart."""
    new = {"folders": set(config["folders"].values()), "shows": {}, "movies": {}, "episodes": set(), "files": set(),
           "videos": [], "others": []}
    if not problem():
        for folder, subfolders, files in os.walk(ROOT):
            subfolders[:] = [s for s in subfolders if not s.startswith(".") and s != "lost+found"]
            path = os.path.relpath(folder, ROOT)
            parts = [] if path == "." else path.split(os.sep)
            _note_folder(new, parts)
            for name in files:
                kind = _kind_by_place(parts, name)
                if kind:
                    _note_other(new, kind, parts, folder, name)
                elif ext_of(name) in VIDEO:
                    _note_video(new, parts, folder, name)
    new["folders"] = sorted(new["folders"], key=str.lower)
    with lock:
        found.update(new)


def _note_folder(new, parts):
    in_tv, in_movies = _on_shelf(parts, "tv"), _on_shelf(parts, "movie")
    if len(parts) == 1:
        new["folders"].add(parts[0])
    if in_tv and len(in_tv) == 1:
        new["shows"][norm(in_tv[0])] = in_tv[0]
        new["folders"].add("/".join(parts))
    elif in_movies and len(in_movies) == 1:
        new["movies"].setdefault(movie_key(in_movies[0]), in_movies[0])


def _kind_by_place(parts, name):
    """"music" or "other" for what is not a movie or a show, or an empty text."""
    if name.startswith("."):
        return ""
    if _on_shelf(parts, "other") is not None:
        return "other"
    if ext_of(name) in AUDIO:  # a soundtrack beside a film belongs to the film
        return "" if _on_shelf(parts, "movie") is not None or _on_shelf(parts, "tv") is not None else "music"
    return "music" if ext_of(name) in VIDEO and _on_shelf(parts, "music") is not None else ""


def _note_other(new, kind, parts, folder, name):
    try:
        info = os.stat(os.path.join(folder, name))
    except OSError:
        return
    inside = _on_shelf(parts, kind)
    around = [part for part in (parts if inside is None else inside) if not _DISC.match(part)]
    title = around[0] if around and kind == "other" else around[-1] if around else os.path.splitext(name)[0]
    new["others"].append({"file": "/".join(parts + [name]), "path": parts, "name": name, "size": info.st_size,
                          "kind": kind, "title": title, "extra": name if kind == "other" else os.path.splitext(name)[0],
                          "created": _date(info)})


def _date(info):
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(info.st_mtime))


def _note_video(new, parts, folder, name):
    try:
        info = os.stat(os.path.join(folder, name))
    except OSError:
        return
    new["files"].add((name, info.st_size))
    if not is_sample(name, info.st_size):
        new["videos"].append({"file": "/".join(parts + [name]), "path": parts, "name": name, "size": info.st_size,
                              "created": _date(info)})
    ep = episode(name)
    if ep:
        in_tv = _on_shelf(parts, "tv")
        show = in_tv[0] if in_tv else ep[0]
        new["episodes"].add((norm(show), ep[1], ep[2]))
    elif _on_shelf(parts, "movie") is not None:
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


def title_folder(what):
    """The folder of one movie or show, without the folders around it."""
    named = "%s (%s)" % (what["title"], what["year"]) if what["year"] else what["title"]
    if what["kind"] == "movie":
        return found["movies"].get(norm(what["title"]) + what["year"]) or clean(named)
    return _show_folder(named)


def folder_of(what):
    """The folder Emby understands: Movies/Name (Year) or TV/Show/Season 01, with Extras inside it."""
    parts = [shelf(what["kind"]), title_folder(what)]
    if what["kind"] == "tv":
        if what["season"] or not what["extra"]:
            parts.append("Season %02d" % what["season"])
    return os.path.join(*parts, *(["Extras"] if what["extra"] else []))


def folder_for(filename, what, choice):
    """Where one file goes. `choice` is the user's folder, or empty for the suggestion."""
    if not choice or (choice == shelf("movie") and what["kind"] == "movie"):
        return folder_of(what)
    if choice == shelf("movie"):
        return os.path.join(choice, clean(stem(filename)))
    if what["extra"]:
        return os.path.join(choice, "Extras")
    if what["kind"] == "tv" and len(_on_shelf(choice.split("/"), "tv") or []) == 1:
        return os.path.join(choice, "Season %02d" % what["season"])
    return choice


def saved_name(name, what):
    """The name on the disk. Emby needs a number to recognize "Some.Saga.Part.2" as an episode."""
    if what["kind"] == "tv" and what["episode"] and not what["extra"] and not episode(name):
        return clean("S%02dE%02d - %s" % (what["season"], what["episode"], name))
    return clean(name)


def plain_destinations(names, kind, download):
    """(folder, name) for every file of music or other media. Its own folders stay as they are."""
    result = []
    for name in names:
        parts = [clean(part) for part in name.split("/")]
        if len(parts) == 1 and len(names) > 1:
            parts.insert(0, clean(download))
        elif len(parts) == 1 and kind == "music":
            parts.insert(0, clean(stem(download)))
        result.append((os.path.join(shelf(kind), *parts[:-1]), parts[-1]))
    return result


def destinations(files, whats, choice=""):
    """(folder, name) for every file of one download. `whats` holds what the videos are, by their place in `files`."""
    videos = [i for i, f in enumerate(files) if ext_of(f["name"]) in VIDEO]
    places = {i: (folder_for(files[i]["name"], what, choice), saved_name(files[i]["name"], what)) for i, what in whats.items()}
    described = [{"name": files[i]["name"], "extra": whats[i]["extra"]} for i in videos]
    first = next((i for i in videos if not whats[i]["extra"]), videos[0])
    taken, result = {}, []
    for i, f in enumerate(files):
        if i in videos:
            result.append(places[i])
            continue
        found_owner = subtitles.owner(f["name"], f.get("path", []), described)
        video = videos[found_owner] if found_owner is not None else first if len(videos) == 1 else None
        if video is None:  # it fits no video: beside the first one, under its own name
            result.append((places.get(i, places[first])[0], clean(f["name"])))
        else:
            folder, name = places[video]
            result.append((folder, subtitles.saved_name(f["name"], files[video]["name"], name, taken)))
    return result


def repair_subtitles(records):
    """Give subtitles that Reelhaul saved earlier a name Emby understands. Returns {old path: new path}.

    Each record is one download: a list of {"from", "path"}. Only those files are renamed, and nothing is replaced.
    """
    renamed = {}
    for record in [] if problem() else records:
        videos = [f for f in record if ext_of(f["path"]) in VIDEO]
        described, taken = [{"name": os.path.basename(f["path"])} for f in videos], {}
        for f in record:
            if not subtitles.is_subtitle(f["path"]) or not videos:
                continue
            folder, name = os.path.split(f["path"])
            i = subtitles.owner(name, f["from"].split("/")[:-1], described)
            i = 0 if i is None and len(videos) == 1 else i
            if i is None or os.path.dirname(videos[i]["path"]) != folder:
                continue
            video = described[i]["name"]
            path = os.path.join(folder, subtitles.saved_name(name, video, video, taken))
            old, new = os.path.join(ROOT, f["path"]), os.path.join(ROOT, path)
            if path != f["path"] and os.path.isfile(old) and not os.path.lexists(new):
                os.rename(old, new)
                renamed[f["path"]] = path
    return renamed


def choose_folder(kind, value):
    """The user says where movies, shows, music or other media are saved from now on. Nothing is moved."""
    if kind not in config["folders"]:
        raise Problem("Unknown media type")
    folder = safe_choice(value)
    if not folder:
        raise Problem("Choose a folder first")
    for other, taken in config["folders"].items():
        one, two = folder.lower() + "/", taken.lower() + "/"
        if other != kind and (one.startswith(two) or two.startswith(one)):
            raise Problem("Another media type already uses the folder %s" % taken)
    with lock:
        before = config["folders"]
        config["folders"] = dict(before, **{kind: folder})
        try:
            save_config()
        except Problem:
            config["folders"] = before
            raise
    read()


def delete(paths):
    """Delete files the user picked from the list, with their subtitles and the folders that are empty then."""
    if problem():
        raise Problem(problem())
    known = {row["file"]: row for row in found["videos"] + found["others"]}
    if not paths or any(path not in known for path in paths):
        raise Problem("The library has changed. Select the items again.")
    root = os.path.realpath(ROOT)
    for path in paths:  # check everything first, so nothing is deleted when something is wrong
        if not (os.path.realpath(os.path.join(ROOT, os.path.dirname(path))) + os.sep).startswith(root + os.sep):
            raise Problem("That file is outside the media folder")
    for path in paths:
        folder, name = os.path.split(os.path.join(ROOT, path))
        try:
            for subtitle in _subtitles_of(folder, name):
                os.remove(os.path.join(folder, subtitle))
            os.remove(os.path.join(folder, name))
        except FileNotFoundError:
            pass  # somebody was faster
        except OSError as error:
            raise Problem("Could not delete %s (%s)" % (name, error.strerror))
        _tidy(os.path.dirname(path))


def _subtitles_of(folder, name):
    """The subtitles named exactly after this video. A doubtful one stays."""
    if ext_of(name) not in VIDEO:
        return []
    names = os.listdir(folder)
    stems = [stem(each).lower() for each in names if ext_of(each) in VIDEO]
    return [each for each in names if subtitles.is_subtitle(each)
            and max((own for own in stems if each.lower().startswith(own + ".")), key=len, default="") == stem(name).lower()]


def _tidy(folder):
    """Remove a folder that holds nothing but pictures and notes about what was deleted, and then the one around it."""
    while folder:
        inside = next((left for left in (_on_shelf(folder.split("/"), kind) for kind in config["folders"]) if left is not None), [])
        if not inside:
            return  # a folder the user chose, or one of their own, always stays
        full = os.path.join(ROOT, folder)
        junk = set() if _on_shelf(folder.split("/"), "other") is not None else KNOWN_JUNK  # there, a text may be a book
        try:
            names = os.listdir(full)
            if any(os.path.isdir(os.path.join(full, name)) or not (ext_of(name) in junk or name == ".DS_Store") for name in names):
                return
            for name in names:
                os.remove(os.path.join(full, name))
            os.rmdir(full)
        except OSError:
            return  # an empty folder that stays does no harm
        folder = os.path.dirname(folder)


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


def identify_files(files, group, answers=None):
    """Identify files that belong together. Each has a "name" and a "path", the folders around it."""
    return identify_all([{"name": f["name"], "path": f.get("path", []), "group": group} for f in files],
                        map(norm, [show_name(show)[0] for show in found["shows"].values()]),
                        dict(config["answers"], **(answers or {})))


def suggest(row, whats):
    """Add to one row of the file list: a folder, a reason, how to show it, and whether you already have it."""
    videos = videos_of(row)
    main = [what for what in whats if not what["extra"]] or whats
    folders = [folder_of(what) for what in main]
    shared = {os.path.dirname(f) for f in folders}
    if len(set(folders)) == 1:
        to = folders[0]
    else:
        to = shared.pop() if len(shared) == 1 else "%s and %s" % (shelf("movie"), shelf("tv"))
    have = sum(_have(video, what) for video, what in zip(videos, whats))
    if have == len(videos):
        why = "Already on your disk"
    elif have:
        why = "%d of %d are already on your disk" % (have, len(videos))
    elif any(what["ask"] for what in whats):
        why = "Movie or TV show?"
    elif main[0]["kind"] == "movie":
        why = "Suggested: looks like a movie"
    elif norm(title_folder(main[0])) in found["shows"]:
        why = "Suggested: you already have this show"
    else:
        why = "Suggested: new show, makes a new folder"
    row.update(to=to, why=why, have=bool(have), **shown_as(main))
    if len(videos) == 1:
        row["what"] = whats[0]


def videos_of(row):
    """The videos of one row, each with its name, size and folders."""
    return row.get("videos") or [{"name": row["name"], "size": row.get("size") or 0, "path": row.get("path", [])}]


def shown_as(whats):
    """The kind, title and numbers the page needs for browsing."""
    first, alone = whats[0], len(whats) == 1
    return {"kind": first["kind"], "title": first["shown"], "year": first["year"], "season": first["season"],
            "episode": first["episode"] if alone else 0, "extra": first["extra"] if alone else "", "ask": first["ask"]}


def _have(video, what):
    if {(clean(video["name"]), video["size"]), (saved_name(video["name"], what), video["size"])} & found["files"]:
        return True
    if what["extra"]:
        return False
    title = title_folder(what)
    if what["kind"] == "tv":
        return (norm(title), what["season"], what["episode"]) in found["episodes"]
    return movie_key(title) in found["movies"]
