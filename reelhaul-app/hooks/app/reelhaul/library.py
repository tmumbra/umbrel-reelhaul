"""The media disk: what is on it, and which folder suits a new file."""
import errno
import os
import time

from . import subtitles
from .identify import identify_all
from .names import VIDEO, clean, episode, ext_of, is_sample, movie_key, norm, show_name, stem
from .net import Problem
from .state import STATE_DIR, config, lock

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
        new["videos"].append({"file": "/".join(parts + [name]), "path": parts, "name": name, "size": info.st_size,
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


def folder_of(what):
    """The folder Emby understands: Movies/Name (Year) or TV/Show/Season 01, with Extras inside it."""
    named = "%s (%s)" % (what["title"], what["year"]) if what["year"] else what["title"]
    if what["kind"] == "movie":
        parts = ["Movies", found["movies"].get(norm(what["title"]) + what["year"]) or clean(named)]
    else:
        parts = ["TV", _show_folder(named)]
        if what["season"] or not what["extra"]:
            parts.append("Season %02d" % what["season"])
    return os.path.join(*parts, *(["Extras"] if what["extra"] else []))


def folder_for(filename, what, choice):
    """Where one file goes. `choice` is the user's folder, or empty for the suggestion."""
    if not choice or (choice == "Movies" and what["kind"] == "movie"):
        return folder_of(what)
    if choice == "Movies":
        return os.path.join("Movies", clean(stem(filename)))
    if what["extra"]:
        return os.path.join(choice, "Extras")
    if what["kind"] == "tv" and choice.startswith("TV/") and choice.count("/") == 1:
        return os.path.join(choice, "Season %02d" % what["season"])
    return choice


def saved_name(name, what):
    """The name on the disk. Emby needs a number to recognize "Some.Saga.Part.2" as an episode."""
    if what["kind"] == "tv" and what["episode"] and not what["extra"] and not episode(name):
        return clean("S%02dE%02d - %s" % (what["season"], what["episode"], name))
    return clean(name)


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
        to = shared.pop() if len(shared) == 1 else "Movies and TV"
    have = sum(_have(video, what) for video, what in zip(videos, whats))
    if have == len(videos):
        why = "Already on your disk"
    elif have:
        why = "%d of %d are already on your disk" % (have, len(videos))
    elif any(what["ask"] for what in whats):
        why = "Movie or TV show?"
    elif main[0]["kind"] == "movie":
        why = "Suggested: looks like a movie"
    elif norm(folders[0].split(os.sep)[1]) in found["shows"]:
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
    title = folder_of(what).split(os.sep)[1]
    if what["kind"] == "tv":
        return (norm(title), what["season"], what["episode"]) in found["episodes"]
    return movie_key(title) in found["movies"]
