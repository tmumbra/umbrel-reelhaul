"""The list of videos you have in your clouds."""
import threading
import time

from . import library
from .clouds import CLOUDS
from .names import folder_name
from .net import Problem
from .state import config, lock, problems, save_videos, videos, view

_refreshing = threading.Lock()


def refresh(only=None):
    """Ask the connected clouds what they hold. If one fails, its old list stays."""
    with _refreshing:
        library.read()
        for source, cloud in CLOUDS.items():
            if config[source + "_key"] and only in (None, source):
                try:
                    _replace(source, cloud.list_videos())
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


def suggest_all():
    with lock:
        for row in videos.values():
            library.suggest(row)
        view["version"] += 1
        save_videos()


def for_page():
    with lock:
        rows = sorted(videos.values(), key=lambda row: str(row["created"]), reverse=True)
        return {"version": view["version"], "folders": library.found["folders"], "files": [_for_page(r) for r in rows]}


def _for_page(row):
    inside = row.get("videos")
    usable = row["ready"] and inside != []
    why = row.get("why", "") if usable else "No video files" if row["ready"] else "Not ready yet"
    return {"key": row["key"], "source": CLOUDS[row["source"]].NAME, "name": row["name"], "parent": row["parent"],
            "size": row["size"], "ready": usable, "videos": len(inside or [1]), "to": row.get("to", ""), "why": why,
            "have": row.get("have", False), "kind": row.get("kind", "movie"), "title": row.get("title", row["name"]),
            "year": row.get("year", ""), "season": row.get("season", 0), "episode": row.get("episode", 0),
            "picture": bool(row.get("picture")), "path": row.get("path", []),
            "path_names": [folder_name(name) for name in row.get("path", [])]}
