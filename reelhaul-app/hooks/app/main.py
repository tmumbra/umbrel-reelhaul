"""Starts Reelhaul: one download worker and the web page."""
import os
import threading
import traceback

from reelhaul import (
    captions, casting, catalog, downloads, emby, errands, feeds, finder, home, homework, library,
    live, missing, paths, preview, ready, schedule, share, sharper, shelf, sounds, speak,
    stage, state, taste, tools, updates, web
)


def repair_subtitles():
    """Once per start: subtitles saved by older versions get a name that Emby understands."""
    with state.lock:
        records = [item["files"] for item in state.home.values() if item["state"] == "done"]
        saved = [
            list(job["saved"].values()) for job in state.jobs.values() if job["state"] == "done"
        ]
        records += [[{"from": file["path"], "path": file["path"]} for file in job] for job in saved]
        renamed = library.repair_subtitles(records)
        for file in [
            file
            for group in [item["files"] for item in state.home.values()] + saved
            for file in group
        ]:
            file["path"] = renamed.get(file["path"], file["path"])
        if renamed:
            state.save_home()
            state.save_jobs()
    if renamed and state.config["emby_key"]:
        emby.scan()


def adopt_old_downloads():
    """What Reelhaul saved before it kept a list of its own files."""
    with state.lock:
        saved = [
            file["path"]
            for item in state.home.values()
            if item["state"] == "done"
            for file in item["files"]
        ]
        saved += [
            file["path"]
            for job in state.jobs.values()
            if job["state"] == "done"
            for file in job["saved"].values()
        ]
    library.adopt(saved)


def look_at_disk():
    try:
        repair_subtitles()
        adopt_old_downloads()
    except Exception:  # it is an extra, so the app must start without it
        traceback.print_exc()
    library.read()
    catalog.suggest_all()
    missing.look_now()


def main():
    os.umask(0o002)  # group members, such as Emby, may add subtitles next to the movies
    state.restore()
    live.restore()
    if tools.DIR:
        tools.start()
    threading.Thread(target=downloads.worker, daemon=True).start()
    threading.Thread(target=home.worker, daemon=True).start()
    threading.Thread(target=errands.worker, daemon=True).start()
    threading.Thread(target=schedule.worker, daemon=True).start()
    threading.Thread(target=finder.worker, daemon=True).start()
    threading.Thread(target=missing.worker, daemon=True).start()
    threading.Thread(target=captions.worker, daemon=True).start()
    threading.Thread(target=ready.worker, daemon=True).start()
    threading.Thread(target=updates.worker, daemon=True).start()
    threading.Thread(target=feeds.worker, daemon=True).start()
    threading.Thread(target=shelf.worker, daemon=True).start()
    threading.Thread(target=stage.worker, daemon=True).start()
    threading.Thread(target=taste.worker, daemon=True).start()
    threading.Thread(target=sharper.worker, daemon=True).start()
    threading.Thread(target=sounds.worker, daemon=True).start()
    if live.ready():
        threading.Thread(target=homework.worker, daemon=True).start()
        threading.Thread(target=speak.worker, daemon=True).start()
        threading.Thread(target=casting.worker, daemon=True).start()
        if paths.ON_MAC:
            threading.Thread(target=preview.worker, daemon=True).start()
        threading.Thread(target=live.worker, daemon=True).start()
    threading.Thread(target=emby.watcher, args=(catalog.suggest_all,), daemon=True).start()
    threading.Thread(target=look_at_disk, daemon=True).start()
    threading.Thread(target=share.follow, daemon=True).start()
    web.serve(int(os.environ.get("PORT", "8080")))


if __name__ == "__main__":
    main()
