"""Marks what could go, or could be better: worse copies, watched titles and low quality. It never
deletes: the user decides.
"""
import re

from . import emby
from .names import QUALITIES, episodes_in, is_filmed, norm, quality_of, spaced
from .state import config

# one half of a film is not a copy of the other
_PART = re.compile(r"(?i)\b(?:cd|dis[ck]|part|pt) ?\d+\b")
# Two cuts or two languages of one film are both worth having.
_EDITION = re.compile(
    r"(?i)\b(?:extended|director.?s|uncut|unrated|theatrical|final cut|imax|3d|remastered|german"
    r"|french|italian|spanish"
    r"|portuguese|russian|dutch|polish|hindi|japanese|korean|chinese|hebrew|arabic|turkish"
    r"|dubbed)\b"
)


def mark(rows):
    """Give every video on the disk "quality", "low", "worse" and "watched"."""
    for row in rows:
        row["quality"] = quality = (
            quality_of(row["name"]) or quality_of(row["path"][-1] if row["path"] else "")
        )
        video = row["kind"] in ("movie", "tv") and not row["extra"]
        row["low"] = bool(
            video and quality and QUALITIES.index(quality) > QUALITIES.index(config["quality"])
        )
        row["watched"] = emby.watched_by(row["file"]) if video else []
        row["worse"] = False
    for same in _copies(rows):
        for row in sorted(same, key=_ranking(same))[1:]:
            row.update(worse=True, low=False)  # the better version is there already


def _copies(rows):
    """Groups of files that hold the same film or the same episode."""
    groups = {}
    for row in rows:
        if (
            row["kind"] not in ("movie", "tv")
            or row["extra"]
            or row["ask"]
            or _PART.search(spaced(row["name"]))
        ):
            continue
        episodes = tuple(episodes_in(row["name"])) or (row["episode"],)
        if row["kind"] == "tv" and not episodes[0]:
            continue
        edition = frozenset(word.lower() for word in _EDITION.findall(spaced(row["name"])))
        groups.setdefault(
            (row["kind"], norm(row["title"]), row["year"], row["season"], episodes, edition), []
        ).append(row)
    return [same for same in groups.values() if len(same) > 1]


def _ranking(same):
    """The best copy comes first. If the quality of one is unknown, only the size can tell."""
    known = all(row["quality"] for row in same)
    return lambda row: (
        is_filmed(row["name"]),
        QUALITIES.index(row["quality"]) if known else 0,
        -row["size"],
        row["file"],
    )
