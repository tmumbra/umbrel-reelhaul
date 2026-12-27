"""The list of videos you have in your clouds."""
import threading
import time

from . import cleanup, emby, library
from .clouds import CLOUDS
from .identify import agree
from .names import PLAIN, folder_name, norm
from .net import Problem
from .state import config, jobs, load, lock, problems, save_config, save_videos, videos, view

# what a video is, for the page
SHOWN = ("kind", "title", "year", "season", "episode", "extra", "ask")

_refreshing = threading.Lock()
_looked = [0]  # when a screen asked for news from Put.io
_local = []  # everything on the disk, identified


def refresh(only=None, age=0):
    """Ask the connected clouds what they hold. If one fails, its old list stays. A list that is not
    `age` seconds old yet is good enough: somebody else just asked.
    """
    from . import elsewhere
    with _refreshing:
        if time.time() - view["checked"] < age:
            return
        library.read()
        for source, cloud in CLOUDS.items():
            if config[source + "_key"] and only in (None, source):
                began = time.time()
                try:
                    _replace(source, cloud.list_videos())
                    if source == "putio":
                        elsewhere.listed[0] = round(began)
                    problems[source] = ""
                except Problem as problem:
                    problems[source] = str(problem)
                except Exception as error:
                    problems[source] = "%s: unexpected problem (%s)" % (cloud.NAME, error)
        view["checked"] = int(time.time())
        suggest_all()


def _replace(source, rows):
    with lock:
        for key in [key for key, row in videos.items() if row["source"] == source]:
            del videos[key]
        videos.update((row["key"], row) for row in rows)


def forget(source):
    """The user disconnected this cloud."""
    with _refreshing:
        _replace(source, [])
        suggest_all()


def suggest_all():
    """Identify everything in the clouds and on the disk together, so one show has one name
    everywhere.
    """
    with lock:
        rows, at_home = list(videos.values()), library.found["videos"]
        whats = {}
        for source in CLOUDS:
            mine = [
                (row, library.videos_of(row))
                for row in rows
                if row["source"] == source and not _plain_kind(row)
            ]
            found = iter(
                library.identify_files([video for _, inside in mine for video in inside], source)
            )
            whats.update({row["key"]: [next(found) for _ in inside] for row, inside in mine})
        for row in rows:
            moved = config["moved"].get(row["key"])
            if row["key"] in whats and moved:
                whats[row["key"]] = [library.move(what, moved) for what in whats[row["key"]]]
        local = library.identify_files(at_home, "local")
        agree([what for inside in whats.values() for what in inside] + local)
        for row in rows:
            if row["key"] in whats:
                row["group"] = config["moved"].get(row["key"], "")
                library.suggest(row, whats[row["key"]])
            else:
                library.suggest_plain(row, _plain_kind(row))
        _note_copies(rows)
        _local[:] = [dict(video, **library.shown_as([what])) for video, what in zip(at_home, local)]
        _local.extend(
            dict(row, year="", season=0, episode=0, ask="") for row in library.found["others"]
        )
        view["version"] += 1
        save_videos()
    from . import watch
    watch.follow()


def _plain_kind(row):
    """One of PLAIN, when it is that by itself or because the user moved it there."""
    kind = config["moved"].get(row["key"], row.get("plain", ""))
    return kind if kind in PLAIN else ""


def move(keys, kind):
    """The user put these cloud files in another group."""
    if not isinstance(keys, list) or not keys or kind not in ("movie", "tv", *PLAIN):
        raise Problem("Select something first")
    with lock:
        rows = [videos.get(str(key)) for key in keys]
        if None in rows:
            raise Problem("The list has changed. Select the items again.")
        if kind in ("movie", "tv") and any(row.get("plain") for row in rows):
            raise Problem("There is no film in it, so it can only be Music, Audiobooks or Other")
        before = config["moved"]
        config["moved"] = dict(
            {key: value for key, value in before.items() if key in videos},
            **{row["key"]: kind for row in rows}
        )
        try:
            save_config()
        except Problem:
            config["moved"] = before
            raise
    suggest_all()


def _note_copies(rows):
    """The same file twice in one cloud is shown once. The Folders tab still shows both."""
    first = {}
    for row in sorted(rows, key=lambda row: str(row["created"]), reverse=True):
        row.update(copies=1, copy=False)
        if row.get("videos") or not row["size"] or _plain_kind(row):
            continue
        same = first.setdefault((row["source"], row["name"], row["size"], *_same(row)), row)
        if same is not row:
            same["copies"] += 1
            row["copy"] = True


def answer(key, kind):
    """The user said whether an unclear title is a movie or a show."""
    with lock:
        row = videos.get(str(key))
        if not row or not row.get("ask") or kind not in ("movie", "tv"):
            raise Problem("That video has no question")
        before = config["answers"]
        config["answers"] = dict(before, **{row["ask"]: kind})
        try:
            save_config()
        except Problem:
            config["answers"] = before
            raise
    suggest_all()


def delete(keys):
    """Delete what the user picked, on the disk and in the clouds."""
    if not isinstance(keys, list) or not keys or not all(isinstance(key, str) for key in keys):
        raise Problem("Select something first")
    paths = [key[6:] for key in keys if key.startswith("local:")]
    with lock:
        rows = [videos.get(key) for key in keys if not key.startswith("local:")]
        if None in rows:
            raise Problem("The list has changed. Select the items again.")
        busy = {
            job["row"]["key"] for job in jobs.values() if job["state"] in ("queued", "downloading")
        }
        if any(row["key"] in busy for row in rows):
            raise Problem("It is downloading right now. Remove the download first.")
    try:
        if paths:
            library.delete(paths)
        for row in rows:
            _delete_from_cloud(row)
    finally:
        library.read()
        suggest_all()
        if paths and config["emby_key"]:
            emby.scan()


def _delete_from_cloud(row):
    cloud = CLOUDS[row["source"]]
    reason = cloud.delete(
        row, [{"id": file_id} for file_id in [row["id"]] + row.get("subtitles", [])]
    )
    if reason:
        raise Problem("%s did not delete %s (%s)" % (cloud.NAME, row["name"], reason))
    with lock:
        videos.pop(row["key"], None)


def for_page():
    with lock:
        rows = [(str(row["created"]), _for_page(row)) for row in videos.values()]
        rows += _at_home([row for _, row in rows])
        rows.sort(key=lambda pair: pair[0], reverse=True)
        return {
            "version": view["version"],
            "folders": library.found["folders"],
            "files": [row for _, row in rows],
        }


def at_home():
    """Every video on the disk, with what it is."""
    with lock:
        return [dict(row) for row in _local]


def away():
    """What can be played straight from Put.io, for whoever connected it. A film that is on the disk
    too counts once, as the one on the disk.
    """
    if not config["putio_key"]:
        return []
    with lock:
        return [
            dict(row, file=row["key"])
            for row in videos.values()
            if row["source"] == "putio"
            and row["ready"]
            and not _plain_kind(row)
            and not row.get("have")
            and not row.get("copy")
            and row.get("kind") in ("movie", "tv", "other")
        ]


def by_key():
    """Everything that can be watched here, under the name the screens know it by."""
    return {row.get("key") or "local:" + row["file"]: row for row in at_home() + away()}


def look_away():
    """A screen shows what there is. When nobody opened Reelhaul for a while, Put.io is asked again,
    and the screen does not wait for it.
    """
    if not config["putio_key"] or time.time() - max(view["checked"], _looked[0]) < 600:
        return
    _looked[0] = time.time()
    threading.Thread(target=refresh, args=("putio",), daemon=True).start()


def look(sure=False):
    """Somebody opened Reelhaul on the television, or pressed "Jiggle the antenna": look on the disk
    and at Put.io now, and say under which number the list is.
    """
    age = 5 if sure else 60  # five televisions at once are one look
    if time.time() - view["checked"] > age:
        _looked[0] = time.time()
        refresh("putio", age)
    return view["version"]


def marked():
    rows = at_home()
    cleanup.mark(rows)
    return rows


def _same(row):
    return (
        row["kind"], norm(row["title"]), row["year"], row["season"], row["episode"],
        norm(row["extra"])
    )


def _at_home(in_clouds):
    """What is on the disk. A video that is in a cloud too borrows its picture from there."""
    from . import preview
    cloud = {_same(row): row for row in in_clouds}
    seen = load("watching.json").get("_seen", {})
    for row in marked():
        twin, known = cloud.get(_same(row)), emby.find(row["file"])
        yield row["created"], dict(
            {name: row[name] for name in SHOWN + ("quality", "low", "worse", "watched")},
            key="local:" + row["file"],
            source="Local",
            name=row["name"],
            parent="",
            size=row["size"],
            minutes=preview.minutes(row["file"]),
            seen="local:" + row["file"] in seen,
            ready=False,
            videos=1,
            to="/".join(row["path"]),
            why="",
            have=True,
            copies=1,
            copy=False,
            picture=bool(known or twin and twin["picture"]),
            picture_of="" if known or not twin else twin["key"],
            play={"id": known["id"], "server": known["server"]} if known else None,
            in_cloud=bool(twin),
            path=row["path"],
            path_names=row["path"],
        )


def _for_page(row):
    inside = row.get("videos")
    usable = row["ready"] and inside != []
    why = row.get("why", "") if usable else "No video files" if row["ready"] else "Not ready yet"
    return dict(
        {name: row[name] for name in SHOWN},
        key=row["key"],
        source=CLOUDS[row["source"]].NAME,
        name=row["name"],
        parent=row["parent"],
        size=row["size"],
        ready=usable,
        videos=len(inside or [1]),
        to=row["to"],
        why=why,
        have=row["have"],
        copies=row["copies"],
        copy=row["copy"],
        picture=bool(row.get("picture")),
        plain=bool(row.get("plain")),
        path=row.get("path", []),
        path_names=[folder_name(name) for name in row.get("path", [])],
    )
