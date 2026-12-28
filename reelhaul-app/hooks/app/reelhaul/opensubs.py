"""Subtitles from Open Subtitles, with the free account of the user. Saved beside the video, as
Film.en.srt.

The account needs three things: a key from its own page of API consumers, the user name and the
password. They are kept in the settings of this app, readable only by the user, and sent only to
Open Subtitles.
"""
import json
import os
import struct
import time
import urllib.error
import urllib.parse
import urllib.request

from . import __version__
from .names import episode, stem
from .net import NO_ANSWER, Problem, need_https, open_file, open_keyed
from .state import config, lock, save_config

API = os.environ.get("OPENSUBTITLES_API", "https://api.opensubtitles.com/api/v1")
_AGENT = "Reelhaul v%s" % __version__  # Open Subtitles asks every app to name itself
_session = {"token": "", "at": 0, "base": ""}
_DAY = 20 * 3600  # a sign-in lasts a day


def for_page():
    account = config.get("opensubtitles") or {}
    return {
        "set": bool(account.get("key")),
        "username": account.get("username", ""),
        "left": _session.get("left"),
    }


def connect(key, username, password):
    """Sign in once to check the three, and keep them only if that works."""
    key, username, password = (str(each or "").strip() for each in (key, username, password))
    if not key or not username or not password:
        raise Problem("Fill in all three")
    if not key.isascii() or any(c.isspace() for c in key):
        raise Problem("That key contains invalid characters")
    _sign_in({"key": key, "username": username, "password": password})
    with lock:
        config["opensubtitles"] = {"key": key, "username": username, "password": password}
        save_config()


def disconnect():
    with lock:
        config["opensubtitles"] = {}
        save_config()
    _session.update(token="", at=0, base="")


def ready():
    return bool((config.get("opensubtitles") or {}).get("key"))


def fetch(row, language, path):
    """Find subtitles in `language` for a video of the library and save them beside it. True if it
    worked.
    """
    found = _search(row, language, path)
    if not found:
        return False
    link = _call("POST", "/download", {"file_id": found["file_id"]}, signed=True)
    _session["left"] = link.get("remaining")
    if not link.get("link"):
        raise Problem("Open Subtitles allows no more downloads today. Tomorrow, then.", code=429)
    with open_file(link["link"]) as response:
        data = response.read(4_000_000)
    folder, name = os.path.split(path)
    target = os.path.join(folder, "%s.%s.srt" % (stem(name), language))
    with open(target + ".part", "wb") as f:
        f.write(data)
    os.replace(target + ".part", target)
    return True


def _search(row, language, path):
    """The best subtitle file: one made for this very file first, then the one most people took."""
    asked = {"languages": language}
    try:
        asked["moviehash"] = _hash(path)
    except OSError:  # then it is found by its name
        pass
    numbers = episode(row["name"])
    if row.get("kind") == "tv" and (row.get("season") or numbers):
        asked.update(
            type="episode",
            query=row.get("title") or numbers[0],
            season_number=row.get("season") or numbers[1],
            episode_number=row.get("episode") or numbers[2],
        )
    else:
        asked.update(type="movie", query=row.get("title") or stem(row["name"]))
        if row.get("year"):
            asked["year"] = row["year"]
    found = _call(
        "GET",
        "/subtitles?" + urllib.parse.urlencode(
            sorted((k, str(v).lower()) for k, v in asked.items())
        ),
    )
    offers = []
    for each in found.get("data") or []:
        about = each.get("attributes") or {}
        files = about.get("files") or []
        if (
            about.get("language") != language
            or not files
            or about.get("foreign_parts_only")
            or about.get("ai_translated")
        ):
            continue
        offers.append(
            (
                (
                    bool(about.get("moviehash_match")),
                    not about.get("machine_translated"),
                    not about.get("hearing_impaired"),
                    about.get("download_count") or 0,
                ),
                files[0],
            )
        )
    return max(offers, key=lambda offer: offer[0])[1] if offers else None


def _hash(path):
    """Open Subtitles' own fingerprint of a video: its size, and the first and last 64 KB added up.
    """
    size, block = os.path.getsize(path), 65536
    if size < block * 2:
        raise OSError("too small")
    total = size
    with open(path, "rb") as f:
        for start in (0, size - block):
            f.seek(start)
            for (number,) in struct.iter_unpack("<Q", f.read(block)):
                total = (total + number) & 0xFFFFFFFFFFFFFFFF
    return "%016x" % total


def _sign_in(account):
    answer = _call(
        "POST",
        "/login",
        {"username": account["username"], "password": account["password"]},
        key=account["key"],
    )
    if not answer.get("token"):
        raise Problem("Open Subtitles did not accept this. Check the user name and password.")
    base = answer.get("base_url") or ""
    _session.update(
        token=answer["token"],
        at=time.time(),
        left=(answer.get("user") or {}).get("remaining_downloads"),
        base="https://%s/api/v1" % base if base and "/" not in base and base.endswith(
            "opensubtitles.com"
        ) else "",
    )


def _call(method, path, body=None, signed=False, key=None):
    account = config.get("opensubtitles") or {}
    key = key or account.get("key")
    if not key:
        raise Problem("Connect Open Subtitles in Settings first")
    if signed and (not _session["token"] or time.time() - _session["at"] > _DAY):
        _sign_in(account)
    base = _session["base"] if signed and _session["base"] else API
    need_https(base)
    request = urllib.request.Request(
        base + path,
        method=method,
        headers={
            "Api-Key": key,
            "User-Agent": _AGENT,
            "Accept": "application/json",
            "Content-Type": "application/json",
        },
    )
    if signed:
        request.add_header("Authorization", "Bearer " + _session["token"])
    if body is not None:
        request.data = json.dumps(body).encode()
    try:
        with open_keyed(request, 40) as response:
            return json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as error:
        if error.code == 401 or error.code == 403:
            _session.update(token="", at=0)
            raise Problem(
                "Open Subtitles did not accept this. Check the key, user name and password.",
                code=error.code,
            )
        if error.code in (406, 429):
            raise Problem(
                "Open Subtitles allows no more downloads today. Tomorrow, then.", code=429
            )
        raise Problem("Open Subtitles is not answering right now", code=error.code)
    except (*NO_ANSWER, ValueError):
        raise Problem("Open Subtitles cannot be reached right now", temporary=True)
