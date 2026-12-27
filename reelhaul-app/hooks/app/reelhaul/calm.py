"""How this machine feels. What is not urgent waits until it is cool and has nothing better to do.
"""
import glob
import os
import re
import subprocess
import time

from . import paths

WARM = 60     # degrees. Above it nobody does homework
_known = {"when": 0, "warm": None, "tired": False}


def _read(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return ""


def warm():
    """The temperature of the processor in degrees, or None when this machine does not say it."""
    _look()
    return _known["warm"]


def work():
    """How much of the processor is in use, in percent."""
    try:
        return min(100, round(os.getloadavg()[0] / (os.cpu_count() or 1) * 100))
    except OSError:
        return 0


def _look():
    if time.time() - _known["when"] < 15:
        return
    _known["when"] = time.time()
    if paths.ON_MAC:
        _known["tired"] = _mac_is_tired()
        return
    found = []
    for folder in glob.glob("/sys/class/hwmon/hwmon*"):
        if _read(folder + "/name") in ("k10temp", "coretemp", "zenpower", "cpu_thermal"):
            found += [_read(path) for path in glob.glob(folder + "/temp*_input")]
    if not found:
        found = [
            _read(zone + "/temp")
            for zone in glob.glob("/sys/class/thermal/thermal_zone*")
            if re.search(r"(?i)pkg|cpu|soc", _read(zone + "/type"))
        ]
    degrees = [int(value) / 1000 for value in found if value.isdigit()]
    _known["warm"] = round(max(degrees)) if degrees else None


def _mac_is_tired():
    """A Mac does not tell its temperature, but it says when it slows down, and when it lives on its
    battery.
    """
    def ask(what):
        try:
            return subprocess.run(
                ["/usr/bin/pmset", "-g", what],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=5,
            ).stdout
        except (OSError, subprocess.SubprocessError):
            return ""
    limit = re.search(r"CPU_Speed_Limit\s*=\s*(\d+)", ask("therm"))
    return bool(limit and int(limit[1]) < 100) or "Battery Power" in ask("batt")


def rested():
    """True when a little homework disturbs nobody."""
    _look()
    return (
        not _known["tired"]
        and (_known["warm"] or 0) < WARM
        and work() < (50 if paths.ON_MAC else 30)
    )


def for_page():
    from . import watch
    heavy = [
        now
        for now in list(watch._open.values())
        if now.get("viewers", 0) > 0 and time.time() - now["used"] < 120
    ]
    return {
        "warm": warm(),
        "work": work(),
        "screens": len(heavy),
        "converting": sum(bool(now.get("heavy")) for now in heavy),
    }
