"""Tells Emby to look for new films."""
import urllib.error
import urllib.request

from .net import USER_AGENT, Problem, open_keyed
from .state import config, problems


def call(method, path, url=None, key=None):
    url, key = url or config["emby_url"], key or config["emby_key"]
    if not key:
        raise Problem("Connect Emby in Settings first")
    request = urllib.request.Request(url.rstrip("/") + "/emby" + path, method=method,
                                     data=b"" if method == "POST" else None,
                                     headers={"X-Emby-Token": key, "User-Agent": USER_AGENT})
    try:
        with open_keyed(request, 20) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise Problem("Emby did not accept the key" if error.code == 401
                      else "Emby answered with error %d" % error.code)
    except (OSError, ValueError) as error:
        raise Problem("Cannot reach Emby (%s)" % getattr(error, "reason", error))


def check(url, key):
    call("GET", "/System/Info", url, key)


def scan():
    """True if Emby accepted the request to scan."""
    try:
        call("POST", "/Library/Refresh")
        problems["emby"] = ""
        return True
    except Problem as problem:
        problems["emby"] = str(problem)
        return False
