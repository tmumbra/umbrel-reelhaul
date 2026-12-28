"""Where things are kept. On Umbrel the folders are fixed, and a Mac has its own usual places."""
import os
import shutil
import sys

ON_MAC = sys.platform == "darwin"


def _default(on_umbrel, on_mac):
    return os.path.expanduser(on_mac) if ON_MAC else on_umbrel


# On Umbrel the user picks the media folder in Umbrel's own settings. On a Mac it is Downloads, or
# what they chose in the app.
LIBRARY = os.environ.get("LIBRARY_DIR") or _default("/library", "~/Downloads")
STATE = os.environ.get("STATE_DIR") or _default("/data", "~/Library/Application Support/Reelhaul")
# What this machine is called in a message.
HERE = "Mac" if ON_MAC else "Umbrel"
DISK = "this Mac" if ON_MAC else "the external disk"
# An Umbrel without its external disk must not fill its own storage. A Mac saves on its own disk.
SAME_DISK_IS_FINE = os.environ.get("ALLOW_SAME_DISK", "1" if ON_MAC else "0") == "1"


def library_name():
    """What the user calls the folder that holds all media."""
    name = os.path.basename(os.path.normpath(LIBRARY))
    return "Media" if name == "library" else name


def gentle(least=19):
    """The beginning of a command that gives way to everything else on this machine."""
    return [shutil.which("nice") or "nice", "-n", str(least)]
