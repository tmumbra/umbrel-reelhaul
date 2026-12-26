"""Tells the user when a newer Reelhaul is out.

Right after the start, and every six hours, it reads the latest release of the public project on GitHub. Nothing about the user is sent:
the request carries no key, no name and no list of files. The user can turn this off in Settings.
"""
import json
import os
import re
import time

from . import __version__
from .net import NO_ANSWER, Problem, open_file
from .state import config

LATEST = os.environ.get("UPDATES_URL", "https://api.github.com/repos/tmumbra/umbrel-reelhaul/releases/latest")
FIRST_LOOK = float(os.environ.get("UPDATES_FIRST_SECONDS", "3"))  # after a start, so the page comes first
EVERY = float(os.environ.get("UPDATES_EVERY_SECONDS", str(6 * 3600)))
AGAIN = 300  # seconds until the next try when GitHub did not answer
_NOTES = 280  # characters of the release notes that are shown

found = {"version": "", "title": "", "notes": ""}  # the newest release, once it is known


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
    version = str(release.get("tag_name") or "").lstrip("v")
    title = re.sub(r"^(?:Reelhaul\b)?[\s:]*", "", str(release.get("name") or "")).strip()[:40]
    found.update(version=version, title=title or version,
                 notes=notes if len(notes) <= _NOTES else notes[:_NOTES].rsplit(" ", 1)[0] + "…")


def check():
    """The user asked. The newer version, or "" if this is the newest."""
    try:
        look()
    except (*NO_ANSWER, ValueError, Problem):
        raise Problem("GitHub does not answer. Is the internet on? Try again in a minute") from None
    return found["version"] if number(found["version"]) > number(__version__) else ""


def quietly():
    """One look by itself, and the seconds until the next one."""
    if config["updates"]:
        try:
            look()
        except (*NO_ANSWER, ValueError, Problem):
            return min(AGAIN, EVERY)
    return EVERY


def worker():
    time.sleep(FIRST_LOOK)
    while True:
        time.sleep(quietly())
