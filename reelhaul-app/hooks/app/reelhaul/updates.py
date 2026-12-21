"""Tells the user when a newer Reelhaul is out.

Twice a day it reads the latest release of the public project on GitHub. Nothing about the user is sent:
the request carries no key, no name and no list of files. The user can turn this off in Settings.
"""
import json
import os
import re
import time

from . import __version__
from .net import Problem, open_file
from .state import config

LATEST = os.environ.get("UPDATES_URL", "https://api.github.com/repos/tmumbra/umbrel-reelhaul/releases/latest")
FIRST_LOOK = float(os.environ.get("UPDATES_FIRST_SECONDS", "120"))  # after a start, so the start stays quick
EVERY = float(os.environ.get("UPDATES_EVERY_SECONDS", str(12 * 3600)))
_NOTES = 280  # characters of the release notes that are shown

found = {"version": "", "notes": ""}  # the newest release, once it is known


def number(text):
    """(2, 3, 0) for "v2.3.0". Anything else is (0,)."""
    match = re.fullmatch(r"v?(\d+)\.(\d+)(?:\.(\d+))?", str(text or "").strip())
    return tuple(int(part or 0) for part in match.groups()) if match else (0,)


def newer():
    """The newer release for the page, or None."""
    if not config["updates"] or number(found["version"]) <= number(__version__):
        return None
    return dict(found)


def look():
    with open_file(LATEST) as answer:
        release = json.loads(answer.read(1 << 20))
    if release.get("draft") or release.get("prerelease"):
        return
    notes = " ".join(str(release.get("body") or "").split())
    found.update(version=str(release.get("tag_name") or "").lstrip("v"),
                 notes=notes if len(notes) <= _NOTES else notes[:_NOTES].rsplit(" ", 1)[0] + "…")


def worker():
    time.sleep(FIRST_LOOK)
    while True:
        if config["updates"]:
            try:
                look()
            except (OSError, ValueError, Problem):
                pass  # the next look tries again; an update notice is never urgent
        time.sleep(EVERY)
