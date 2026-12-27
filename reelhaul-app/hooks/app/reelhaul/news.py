"""Tells the user on their Mac what happened, even when the page is closed. Elsewhere the page tells
it.
"""
import os
import subprocess
import threading

from . import paths
from .state import config

COMMAND = os.environ.get("NOTIFY_COMMAND", "/usr/bin/osascript" if paths.ON_MAC else "")
_SCRIPT = [
    "-e", "on run {what, title}", "-e", "display notification what with title title", "-e",
    "end run"
]


def tell(title, what):
    if COMMAND and config["notify"]:
        threading.Thread(target=_show, args=(title, what), daemon=True).start()


def _show(title, what):
    """The texts are handed over as plain arguments, so a strange file name cannot become a command.
    """
    try:
        subprocess.run(
            [COMMAND, *_SCRIPT, "--", what[:200], title[:100]],
            timeout=10,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except (OSError, ValueError, subprocess.SubprocessError):
        pass  # a missing note must not stop a download
