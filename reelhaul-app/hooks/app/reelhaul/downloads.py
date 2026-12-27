"""Saves files to the disk, then deletes them from the cloud if the user asked for that."""
import hashlib
import os
import shutil
import threading
import time
import traceback
import urllib.error
import uuid

from . import arrivals, catalog, emby, library, news, paths
from .clouds import CLOUDS
from .names import PLAIN, VIDEO, episode, ext_of
from .net import Problem, open_file
from .state import config, copies, jobs, lock, save_copies, save_jobs, videos

SPARE = 5 * 1000 ** 3  # always leave this much free on the disk
MAX_TRIES = 8
RETRY_WAIT = int(os.environ.get("RETRY_SECONDS", "20"))
INCOMING = ".reelhaul-incoming"
CHUNK = 1 << 20
SYNC_EVERY = 64 * CHUNK  # a power cut can damage at most this much of an unfinished file
ACTIVE = ("queued", "downloading")

_wake = threading.Event()
# unfinished files this run of the app wrote, so nothing in them was lost in a power cut
_written_now = set()


# ---------- what the buttons do ----------
def pull(picked, delete):
    """Queue the picked files. `picked` is a list of {"key", "dest"}."""
    problem = library.problem()
    if problem:
        raise Problem(problem)
    if not isinstance(picked, list) or not picked:
        raise Problem("Select a file first")
    if not isinstance(delete, bool):
        raise Problem("Choose Pull only or Pull and delete")
    with lock:
        new, busy = {}, {j["row"]["key"] for j in jobs.values() if j["state"] in ACTIVE}
        for pick in picked:
            row = videos.get(str(pick.get("key"))) if isinstance(pick, dict) else None
            if not row or not row["ready"]:
                raise Problem("The list has changed. Press Refresh and select again.")
            if row["key"] in busy:
                raise Problem("Already in your downloads: %s" % row["name"])
            busy.add(row["key"])
            job = _new_job(row, library.safe_choice(pick.get("dest")), delete)
            new[job["id"]] = job
        jobs.update(new)
        try:
            save_jobs()
        except Problem:
            for job_id in new:  # the user sees an error, so nothing may start
                del jobs[job_id]
            raise
    _wake.set()
    return list(new)


def _new_job(row, choice, delete):
    now = time.time()
    return {
        "id": uuid.uuid4().hex,
        "row": dict(row),
        "choice": choice,
        "delete": delete,
        "state": "queued",
        "created": now,
        "queued_at": now,
        "after": 0,
        "tries": 0,
        "done": 0,
        "total": row["size"],
        "speed": 0,
        "error": "",
        "note": "",
        "saved": {},
        "left": [],
        "complete": False,
        "gone": False,
        "emby": False,
    }


def retry(job_id):
    with lock:
        job = jobs.get(str(job_id))
        if not job or not (job["state"] == "error" or (job["state"] == "done" and job["note"])):
            raise Problem("That download cannot be tried again right now")
        before = dict(job)
        job.update(state="queued", queued_at=time.time(), after=0, tries=0, error="", note="")
        try:
            save_jobs()
        except Problem:
            job.update(before)  # the user sees an error, so nothing may start
            raise
    _wake.set()


def remove(job_id):
    """Stop a download and forget it. A saved video stays, and so does the one in the cloud."""
    with lock:
        job = jobs.get(str(job_id))
        if not job:
            raise Problem("That download is already gone")
        _forget([job])


def forget_finished():
    """Finished downloads leave the list. The films stay."""
    with lock:
        finished = [job for job in jobs.values() if job["state"] == "done" and not job["note"]]
        if finished:
            _forget(finished)


def _forget(gone):
    """Before deleting from a cloud, Reelhaul must know which copies on the disk it checked. Only
    that is kept.
    """
    for job in gone:
        copies.update(
            {
                tag: {"path": saved["path"], "size": saved["size"]}
                for tag, saved in job["saved"].items()
                if saved["confirmed"]
            }
        )
    for tag in [
        tag
        for tag, copy in copies.items()
        if not os.path.isfile(os.path.join(library.ROOT, copy["path"]))
    ]:
        del copies[tag]
    if copies or gone:
        save_copies()
    for job in gone:
        jobs.pop(job["id"], None)
    save_jobs()


def for_page():
    with lock:
        newest = sorted(jobs.values(), key=lambda job: -job["created"])
        latest = (
            [j for j in newest if j["state"] in ACTIVE]
            + [j for j in newest if j["state"] not in ACTIVE][:50]
        )
        return [
            dict(
                {
                    k: job[k]
                    for k in (
                        "id", "state", "gone", "note", "done", "total", "speed", "error", "emby"
                    )
                },
                name=job["row"]["name"],
                key=job["row"]["key"],
                title=job["row"].get("title") or job["row"]["name"],
                season=job["row"].get("season", 0),
                kind=job["row"].get("kind", "movie"),
                source=CLOUDS[job["row"]["source"]].NAME,
                folder=job["choice"] or job["row"].get("to", ""),
                files=[s["path"] for s in job["saved"].values()],
            )
            for job in latest
        ]


def room():
    """How much a new download may weigh, so the disk never fills up."""
    try:
        return max(0, shutil.disk_usage(library.ROOT).free - SPARE)
    except OSError:
        return 0


# ---------- the worker ----------
def worker():
    """Runs for ever, one download at a time, oldest first."""
    while True:
        job = _next_job()
        if not job:
            _wake.wait(2)
            _wake.clear()
            continue
        try:
            _run(job)
            library.read()
            catalog.suggest_all()
            if job["state"] == "done" and not job["note"] and job["id"] in jobs:
                arrivals.add(
                    job["id"],
                    job["row"].get("title") or job["row"]["name"],
                    [saved["path"] for saved in job["saved"].values()],
                )
        except Exception:  # whatever happens to one download, the next one must still run
            traceback.print_exc()


def _next_job():
    with lock:
        ready = [j for j in jobs.values() if j["state"] == "queued" and j["after"] <= time.time()]
        job = min(ready, key=lambda j: j["queued_at"]) if ready else None
        if job:
            job.update(state="downloading", error="")
        return job


def _run(job):
    try:
        if not job["complete"]:  # a second try at deleting does not need the files again
            save_files(job)
            job["complete"] = True
            save_jobs()
        job.update(speed=0, tries=0, emby=bool(config["emby_key"]) and emby.scan())
        if job["delete"] and not job["gone"] and job["id"] in jobs:
            try:
                delete_from_cloud(job)
            except Exception as error:
                job["note"] = str(error)
        job["state"] = "done"
        if job["note"]:
            _tell(job, job["note"])
    except Problem as problem:
        if job["id"] not in jobs:
            return  # the user removed it
        if problem.temporary:
            _try_later(job, str(problem))
        else:
            job.update(state="error", error=str(problem), speed=0)
            _tell(job, str(problem))
    except Exception as error:  # usually network trouble
        _try_later(job, "Interrupted: %s" % getattr(error, "reason", error))
    save_jobs()


def _tell(job, what):
    news.tell(job["row"].get("title") or job["row"]["name"], what)


def _try_later(job, reason):
    """Keep what was downloaded so far, and continue in a moment."""
    tries = job["tries"] + 1
    job.update(speed=0, tries=tries, error=reason, after=time.time() + RETRY_WAIT * tries,
               state="queued" if tries < MAX_TRIES else "error")


# ---------- saving ----------
def save_files(job):
    problem = library.problem()
    if problem:
        raise Problem(problem)
    row = job["row"]
    files, job["left"] = CLOUDS[row["source"]].files(row)
    files.sort(key=lambda f: ext_of(f["name"]) not in VIDEO)  # videos first
    if row.get("group") in PLAIN:
        return _save_all(
            job,
            files,
            library.plain_destinations(
                [
                    "/".join(f.get("path", []) + [f["name"]]) if f.get("path") else f["name"]
                    for f in files
                ],
                row["group"],
                row["title"],
            ),
        )
    if not any(ext_of(f["name"]) in VIDEO for f in files):
        raise Problem("No video files in this download")
    named = {i: f for i, f in enumerate(files) if ext_of(f["name"]) in VIDEO or episode(f["name"])}
    whats = dict(zip(named, _identify(row, list(named.values()))))
    _save_all(job, files, library.destinations(files, whats, job["choice"]))


def _save_all(job, files, places):
    row, job["total"] = job["row"], sum(f["size"] for f in files)
    before, seen = 0, {}
    for f, place in zip(files, places):
        seen[f["id"]] = copy = seen.get(f["id"], 0) + 1  # a cloud may list two files under one name
        before += _save_one(job, f, _tag(row, f, copy), place, before)
        job["done"] = before


def _identify(row, files):
    """What each file is. A single video was identified with its neighbours, so that answer is the
    best one.
    """
    path = row.get("path") or [name for name in [row["parent"]] if name]
    found = library.identify_files(
        [dict(f, path=f.get("path", path)) for f in files], row["source"]
    )
    found = [library.move(what, row["group"]) if row.get("group") else what for what in found]
    return [
        row["what"] if "what" in row and f["name"] == row["name"] else what
        for f, what in zip(files, found)
    ]


def _tag(row, f, copy):
    """A short name for exactly this cloud file. It survives a restart."""
    text = "%s|%s|%d|%d" % (row["key"], f["id"], f["size"], copy)
    return hashlib.sha256(text.encode()).hexdigest()[:24]


def _save_one(job, f, tag, place, before):
    """Save one file and return its size."""
    saved = job["saved"].get(tag)
    if saved and os.path.isfile(os.path.join(library.ROOT, saved["path"])):
        return saved["size"]  # done before the app was interrupted
    target = os.path.join(library.ROOT, *place)
    path = os.path.relpath(target, library.ROOT)
    from_this_job = any(other["path"] == path for other in job["saved"].values())
    if (
        f["size"]
        and not from_this_job
        and os.path.isfile(target)
        and os.path.getsize(target) == f["size"]
    ):
        # Looks like the same file. Only a copy Reelhaul made itself is good enough to delete the
        # original.
        size, confirmed = f["size"], _saved_earlier(tag, path)
        already_there = not confirmed
    else:
        already_there = False
        part = os.path.join(library.ROOT, INCOMING, tag + ".part")
        os.makedirs(os.path.dirname(part), exist_ok=True)
        confirmed = _fetch(job, f, part, before)
        size = os.path.getsize(part)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        path = os.path.relpath(library.place(part, target), library.ROOT)
    with lock:
        job["saved"][tag] = {"id": f["id"], "path": path, "size": size, "confirmed": confirmed,
                             "already_there": already_there}
        save_jobs()
    return size


def _saved_earlier(tag, path):
    with lock:
        earlier = [job["saved"].get(tag) for job in jobs.values()]
        if (
            tag in copies
            and copies[tag]["path"] == path
            and copies[tag]["size"] == os.path.getsize(os.path.join(library.ROOT, path))
        ):
            return True
    return any(saved and saved["path"] == path and saved["confirmed"] for saved in earlier)


def _fetch(job, f, part, before):
    """Download to a .part file, continuing from where it stopped. True if the size was confirmed.
    """
    have = _usable_bytes(part, f["size"])
    if f["size"] and have == f["size"]:
        return True
    try:
        response = open_file(f["url"], have)
    except urllib.error.HTTPError as error:
        if error.code != 416 or not have:
            raise
        have, response = 0, open_file(f["url"])  # the cloud has fewer bytes than we do: start over
    with response:
        if "text/html" in (response.headers.get("Content-Type") or ""):
            raise Problem("The cloud returned a web page instead of the file")
        resumed = response.status == 206
        if (
            resumed
            and not (response.headers.get("Content-Range") or "").startswith("bytes %d-" % have)
        ):
            raise Problem("The cloud sent the wrong part of the file")
        have = have if resumed else 0
        length = int(response.headers.get("Content-Length") or 0)
        total = have + length if length else f["size"]
        if total and shutil.disk_usage(library.ROOT).free < total - have + SPARE:
            raise Problem("Not enough free space on %s" % paths.DISK)
        try:
            have = _copy(job, response, part, have, before)
        except Problem:  # the user removed it
            os.remove(part)
            raise
    if total and have != total:
        raise OSError("connection closed early")
    if f["size"] and have != f["size"]:
        raise Problem("The file size does not match what the cloud lists")
    return bool(total)


def _usable_bytes(part, size):
    """How much of an unfinished file can be trusted."""
    have = os.path.getsize(part) if os.path.exists(part) else 0
    if part not in _written_now:
        have = max(0, have - SYNC_EVERY - CHUNK)  # the end may be damaged if the power went out
    return 0 if size and have > size else have


def _copy(job, response, part, have, before):
    """Write the response into the file from byte `have`, and return the new size."""
    with open(part, "r+b" if os.path.exists(part) else "wb") as out:
        out.seek(have)
        out.truncate()
        _written_now.add(part)
        try:
            since, seen, unsynced = time.time(), 0, 0
            while True:
                chunk = response.read(CHUNK)
                if job["id"] not in jobs:
                    raise Problem("Removed")
                if not chunk:
                    break
                out.write(chunk)
                have += len(chunk)
                seen += len(chunk)
                unsynced += len(chunk)
                job["done"] = before + have
                if unsynced >= SYNC_EVERY:
                    _sync(out, part)
                    unsynced = 0
                elapsed = time.time() - since
                if elapsed >= 2:
                    job["speed"] = int(seen / elapsed)
                    since, seen = time.time(), 0
        finally:
            _sync(out, part)
    return have


def _sync(file, part):
    try:
        file.flush()
        os.fsync(file.fileno())
    except OSError:
        _written_now.discard(part)  # the end of the file may be damaged, so it is downloaded again
        raise


# ---------- deleting from the cloud ----------
def delete_from_cloud(job):
    """Delete one pulled item, after checking the saved files on the disk again."""
    row, cloud, saved = job["row"], CLOUDS[job["row"]["source"]], list(job["saved"].values())
    if job["left"]:
        raise Problem(
            "Kept on %s: it has other files I did not copy (%s)"
            % (cloud.NAME, ", ".join(job["left"][:3]))
        )
    if library.problem():
        raise Problem("Kept on %s: the disk is not available" % cloud.NAME)
    if any(s["already_there"] for s in saved):
        raise Problem("Kept on %s: your disk already had a file with this name and size, "
                      "and I cannot be sure it is the same one" % cloud.NAME)
    if not saved or not all(map(_is_safe, saved)):
        raise Problem("Kept on %s: I could not confirm the saved copy is complete" % cloud.NAME)
    os.sync()
    reason = cloud.delete(row, saved)
    if reason:
        raise Problem("Saved on your disk, but %s did not delete it (%s)" % (cloud.NAME, reason))
    with lock:
        job["gone"] = True
        videos.pop(row["key"], None)
        save_jobs()


def _is_safe(saved):
    path = os.path.join(library.ROOT, saved["path"])
    return saved["confirmed"] and os.path.isfile(path) and os.path.getsize(path) == saved["size"]
