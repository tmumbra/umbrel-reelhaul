"""Talks to Transmission, the program that downloads magnets. It runs only while there is work."""
import base64
import json
import os
import secrets
import urllib.error
import urllib.request

from . import vpn
from .net import NO_ANSWER, Problem

URL = os.environ.get("ENGINE_URL", "http://reelhaul-app_vpn_1:9091/transmission/rpc")
SWITCH_DIR = os.environ.get("SWITCH_DIR", "/switch")  # read by engine.sh and vpn.sh
VPN_DIR = os.environ.get("VPN_DIR", "/vpn")  # read by vpn.sh only, because it holds the VPN key
AT_ONCE = 3
FIELDS = [
    "hashString", "name", "percentDone", "leftUntilDone", "sizeWhenDone", "rateDownload", "error",
    "errorString", "status", "metadataPercentComplete", "files"
]

_session = ""
_password = secrets.token_hex(24)  # new each time the app starts


def prepare(vpn_settings):
    """Tell the engine how to reach the internet: through the VPN, or directly without settings."""
    if vpn_settings:
        _write("vpn", "on")  # first, so there is no moment without protection
        vpn.write(VPN_DIR, vpn_settings)
    else:
        _write("vpn", "off")
    _write("password", _password)


def _write(name, text):
    os.makedirs(SWITCH_DIR, exist_ok=True)
    path = os.path.join(SWITCH_DIR, name)
    with open(os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(text)
    os.replace(path + ".new", path)


def password():
    """Both helpers accept only Reelhaul, with this password."""
    return _password


def switch(on, name="run"):
    """Start or stop the engine, or with "search" the search helper. Each runs while its file
    exists.
    """
    path = os.path.join(SWITCH_DIR, name)
    if on and not os.path.exists(path):
        _write(name, "")
    elif not on and os.path.exists(path):
        os.remove(path)


def call(method, **arguments):
    global _session
    body = json.dumps({"method": method, "arguments": arguments}).encode()
    for _ in range(2):
        request = urllib.request.Request(
            URL,
            body,
            {
                "X-Transmission-Session-Id": _session,
                "Content-Type": "application/json",
                "Authorization": "Basic " + base64.b64encode(
                    ("reelhaul:" + _password).encode()
                ).decode(),
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                answer = json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                # it wants its own session number back, then accepts the same request
                if error.code == 409:
                    _session = error.headers.get("X-Transmission-Session-Id") or ""
                    continue
                raise Problem(
                    "The download engine answered with error %d" % error.code, temporary=True
                )
        except (*NO_ANSWER, ValueError):
            raise Problem("The download engine is starting", temporary=True)
        if answer.get("result") != "success":
            raise Problem("The download engine: %s" % answer.get("result"))
        return answer.get("arguments") or {}
    raise Problem("The download engine is starting", temporary=True)


def limit(kilobytes):
    """Set the speed limit, or none for 0. Nothing is ever shared, not even while downloading."""
    call("session-set", **{
        "download-queue-enabled": True, "download-queue-size": AT_ONCE,
        "speed-limit-down-enabled": kilobytes > 0, "speed-limit-down": kilobytes,
        "speed-limit-up-enabled": True, "speed-limit-up": 0,
        "seedRatioLimited": True, "seedRatioLimit": 0, "peer-limit-global": 120})


def add(link, folder):
    """Give the engine a magnet, and return its identity."""
    answer = call("torrent-add", filename=link, **{"download-dir": folder})
    return (answer.get("torrent-added") or answer["torrent-duplicate"])["hashString"]


def downloads():
    return {t["hashString"]: t for t in call("torrent-get", fields=FIELDS)["torrents"]}


def pause(identity):
    call("torrent-stop", ids=[identity])


def resume(identity):
    call("torrent-start", ids=[identity])


def remove(identity):
    """Forget a magnet, and delete what is left of it in the folder for unfinished downloads."""
    call("torrent-remove", ids=[identity], **{"delete-local-data": True})
