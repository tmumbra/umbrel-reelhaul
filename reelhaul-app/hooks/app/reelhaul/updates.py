"""Tells the user when a newer Reelhaul is out.

Right after the start, and every six hours, it reads the latest release of the public project on
GitHub. Nothing about the user is sent:
the request carries no key, no name and no list of files. The user can turn this off in Settings.
"""
import json
import os
import re
import time
import urllib.error

from . import __version__, errands, home, paths, remote, sending, watch
from .net import NO_ANSWER, Problem, open_file
from .state import config, jobs

LATEST = os.environ.get(
    "UPDATES_URL", "https://api.github.com/repos/tmumbra/umbrel-reelhaul/releases/latest"
)
PAGE = os.environ.get("UPDATES_PAGE", "https://github.com/tmumbra/umbrel-reelhaul/releases/latest")
# after a start, so the page comes first
FIRST_LOOK = float(os.environ.get("UPDATES_FIRST_SECONDS", "3"))
EVERY = float(os.environ.get("UPDATES_EVERY_SECONDS", str(6 * 3600)))
_CALM = 900  # seconds without a film or a song for anybody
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
    return dict(found, quiet=paths.ON_MAC and is_quiet())


def is_quiet():
    """Whether Reelhaul can close for a moment without anybody noticing: nobody watches or listens,
    and nothing is on its way.
    """
    return not (
        time.time() - sending.last[0] < _CALM
        or watch._open
        or remote.now()
        or any(job["state"] in ("queued", "downloading") for job in jobs.values())
        or any(item["state"] in home.ACTIVE for item in home.home.values())
        or any(errand["state"] in errands.GOING for errand in errands.for_page())
    )


def _latest():
    """GitHub answers this only so many times an hour for one address. After that, the page of the
    newest release tells its number too.
    """
    try:
        with open_file(LATEST) as answer:
            return json.loads(answer.read(1 << 20))
    except urllib.error.HTTPError as error:
        if error.code not in (403, 429):
            raise
        with open_file(PAGE) as answer:
            return {"tag_name": answer.geturl().rstrip("/").rpartition("/")[2]}


def look():
    release = _latest()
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
