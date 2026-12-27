"""Two small files the user can take along: the setup for another Mac or Umbrel, and a report for
whoever helps. Neither holds a key, a name or a title.
"""
import platform
import re
import shutil
import sys

from . import __title__, __version__, catalog, library, live, paths, watch
from .net import Problem
from .state import config, home, jobs, lock, problems, save_config, wishes

# Everything here is a choice, never a key, an account or an address.
_CHOICES = {
    "folders": dict,
    "clean_cloud": bool,
    "notify": bool,
    "updates": bool,
    "missing": bool,
    "recap": bool,
    "speaks": bool,
    "space_guard": bool,
    "subtitles": list,
    "quality": str,
    "home_speed": str,
    "answers": dict,
}


def setup():
    with lock:
        return {
            "reelhaul": __version__,
            "choices": {name: config[name] for name in _CHOICES},
            "follows": [
                {name: wish.get(name) for name in ("title", "kind", "year", "quality")}
                for wish in wishes.values()
                if not wish.get("only") and not wish.get("better")
            ],
        }


def use(body):
    """Take over the choices of another Reelhaul. Its shows are followed here too. Nothing here is
    lost.
    """
    from . import captions, schedule, search
    choices = body.get("choices") if isinstance(body, dict) else None
    if not isinstance(choices, dict) or not isinstance(body.get("follows", []), list):
        raise Problem("This is not a setup from Reelhaul")
    new = {
        name: value
        for name, value in choices.items()
        if name in _CHOICES
        and isinstance(value, _CHOICES[name])
        and name not in ("folders", "subtitles")
    }
    if (
        new.get("quality", "1080p") not in search.QUALITIES
        or new.get("home_speed", "fast") not in ("night", "fast", "slow")
        or not all(
            isinstance(key, str) and kind in ("movie", "tv")
            for key, kind in new.get("answers", {}).items()
        )
    ):
        raise Problem("This is not a setup from Reelhaul")
    if isinstance(choices.get("folders"), dict):
        library.choose_folders(choices["folders"])
    if isinstance(choices.get("subtitles"), list):
        captions.choose(choices["subtitles"])
    with lock:
        config.update(new)
        save_config()
    added = 0
    for wish in body.get("follows", [])[:500]:
        try:
            schedule.add(
                wish.get("title"),
                wish.get("kind"),
                wish.get("year") or "",
                wish.get("quality"),
                "here",
            )
            added += 1
        except (Problem, AttributeError, TypeError):
            continue  # it is there already
    catalog.suggest_all()
    return {"followed": added}


def text():
    """What helps to find out why something does not work. Links, titles, names of folders and
    accounts are left out.
    """
    states = {}
    for each in list(jobs.values()) + list(home.values()):
        states[each["state"]] = states.get(each["state"], 0) + 1
    free = (
        "" if library.problem() else "%.0f GB free" % (shutil.disk_usage(library.ROOT).free / 1e9)
    )
    lines = [
        "Reelhaul %s, on %s" % (__title__, paths.HERE),
        "System: %s %s, %s, Python %s" % (
            platform.system(),
            platform.mac_ver()[0] or platform.release(),
            platform.machine(),
            sys.version.split()[0],
        ),
        "Library: %d files, %s" % (
            len(library.found["videos"]) + len(library.found["others"]), free or "not reachable"
        ),
        "Media folder: %s" % ("fine" if not library.problem() else "problem"),
        "Connected: %s" % (
            ", ".join(name for name in problems if config[name + "_key"]) or "nothing"
        ),
        "Search sources: %d" % len(config["sources"]),
        "Downloads: %s" % (
            ", ".join("%d %s" % (number, state) for state, number in sorted(states.items()))
            or "none"
        ),
        "Player: %s" % ("ready" if watch.ready() else "not on this machine"),
        "Live lists: %d" % len(live._saved["lists"]),
        "Other screens: %s" % ("on" if config["share"] else "off"),
    ]
    lines += [
        "Problem with %s: %s" % (name, _private(problem))
        for name, problem in problems.items()
        if problem
    ]
    lines += [
        "Download stopped: %s" % _private(each.get("error"))
        for each in list(jobs.values()) + list(home.values())
        if each["state"] == "error"
    ][:10]
    return "\n".join(lines)


def _private(problem):
    problem = re.sub(r"\S*(?:://|/|@)\S*", "…", str(problem or ""))
    problem = re.sub(r"“[^”]*”|\"[^\"]*\"", "…", problem)
    return re.sub(r"[\w.+-]*[\w-]{24,}|\d+\.\d+\.\d+\.\d+", "…", problem)[:160]
