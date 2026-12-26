"""Offcloud. API guide: https://github.com/offcloud/offcloud-api"""
import os
import re
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

from ..names import AUDIO, BOOKS, KNOWN_JUNK, SUBTITLES, VIDEO, ext_of, is_sample, plain_kind
from ..net import Api, Problem
from ..state import config, videos

NAME = "Offcloud"
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
api = Api(NAME, os.environ.get("OFFCLOUD_API", "https://offcloud.com/api"))


_ASK_AGAIN = 86400
_refused = {"key": "", "when": 0}  # the key of an account without a paid plan, and when Offcloud said so


def call(method, path, body=None):
    return api.call(config["offcloud_key"], method, path, body)


def fetches():
    """Whether Offcloud fetches for this account. It only tells when something is sent, so it counts as a yes until then."""
    return bool(config["offcloud_key"]) and (_refused["key"] != config["offcloud_key"] or time.time() - _refused["when"] > _ASK_AGAIN)


def _ask(link):
    key = config["offcloud_key"]
    try:
        return call("POST", "/cloud", {"url": link})
    except Problem as problem:
        if "not premium" not in str(problem).lower():
            raise
        _refused.update(key=key, when=time.time())
        raise Problem("Offcloud only fetches for accounts with a paid plan, and yours has none right now")


def check(key):
    api.call(key, "GET", "/cloud/history")
    _refused.update(key="", when=0)


def history():
    history = call("GET", "/cloud/history")
    if not isinstance(history, list):
        raise Problem("Offcloud sent an unexpected list")
    return history


def state_of(entry):
    status = entry.get("status")
    return status.get("status", "") if isinstance(status, dict) else str(status or "")


def _row(entry):
    item_id, name = str(entry["requestId"]), entry.get("fileName") or "Unnamed download"
    status = state_of(entry)
    single = entry.get("isDirectory") is False
    url = "" if entry.get("isDirectory") else entry.get("url") or ""
    if not url and single and entry.get("server") and entry.get("fileName"):
        url = "https://%s.offcloud.com/cloud/download/%s/%s" % (entry["server"], item_id, urllib.parse.quote(name))
    row = {"key": "offcloud:" + item_id, "source": "offcloud", "id": item_id, "name": name, "parent": "", "size": 0,
           "ready": status == "downloaded", "url": url, "single": single, "created": entry.get("createdOn") or ""}
    known = videos.get(row["key"])
    if known and known.get("videos") and known["name"] == name and "path" in known["videos"][0]:
        row.update(videos=known["videos"], size=known["size"], plain=known.get("plain", ""))
    return row


def _look_inside(row):
    try:
        keep, _ = files(row)
    except Problem:
        return  # it stays in the list, without a size
    row["videos"] = [{"name": f["name"], "size": f["size"], "path": f["path"]} for f in keep if ext_of(f["name"]) in VIDEO]
    if keep and not row["videos"]:
        row["plain"] = plain_kind([f["name"] for f in keep])
        row["videos"] = [{"name": f["name"], "size": f["size"], "path": f["path"]} for f in keep] if row["plain"] else []
    row["size"] = sum(f["size"] for f in keep)


def list_videos():
    rows = [_row(entry) for entry in history() if SAFE_ID.match(str(entry.get("requestId") or ""))]
    unseen = [row for row in rows if row["ready"] and not row.get("videos")][:200]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(_look_inside, unseen))
    return rows


def _folders(item_name, path):
    """The folders around one file. The item itself counts as the outer one, unless it is the file."""
    inside = [name for name in path.replace("\\", "/").split("/")[:-1] if name not in ("", ".", "..")]
    return inside if ext_of(item_name) in VIDEO or inside[:1] == [item_name] else [item_name] + inside


def files(row):
    inside = []
    try:
        data = call("GET", "/cloud/explore/%s?format=detailed" % row["id"])
        for entry in (data.get("files", []) if isinstance(data, dict) else data) or []:
            if isinstance(entry, str):
                entry = {"url": entry, "path": urllib.parse.unquote(urllib.parse.urlparse(entry).path)}
            inside.append({"url": entry.get("url") or "", "size": int(entry.get("size") or 0),
                           "id": entry.get("path") or entry.get("name") or ""})
    except Problem as problem:
        worth_a_retry = problem.temporary and not row.get("single")
        if not row["url"] or problem.code == 401 or worth_a_retry:
            raise
    keep, left = [], []
    if not inside and row["url"]:  # a single file has nothing to look inside
        inside = [{"url": row["url"], "id": row["name"], "size": row["size"]}]
        if not row.get("single"):
            left.append("Offcloud did not list them")  # it may be a folder, so it must not be deleted
    # Without a film in it, it may be an album or a book.
    films = any(ext_of(f["id"]) in VIDEO and not is_sample(f["id"], f["size"]) for f in inside)
    wanted = VIDEO | SUBTITLES if films else AUDIO | BOOKS
    for f in inside:
        name = f["id"].replace("\\", "/").rsplit("/", 1)[-1]
        web_link = urllib.parse.urlparse(f["url"]).scheme in ("http", "https")
        if ext_of(name) in KNOWN_JUNK or is_sample(f["id"], f["size"]):
            continue
        if web_link and ext_of(name) in wanted:
            keep.append(dict(f, name=name, path=_folders(row["name"], f["id"])))
        else:
            left.append(name)  # deleting the item would lose this file
    return keep, left


def delete(row, saved):
    refused = ""
    try:
        call("GET", "/cloud/remove/" + row["id"])
    except Problem as problem:
        refused = str(problem)
    # The list shows whether it worked, the answer alone does not.
    still_there = any(str(entry.get("requestId")) == row["id"] for entry in history())
    return (refused or "it is still listed") if still_there else None


def add(link):
    _ask(link)


def send(link):
    """Like add, and the number it has there."""
    answer = _ask(link)
    number = str(answer.get("requestId") or "") if isinstance(answer, dict) else ""
    if not SAFE_ID.match(number):
        raise Problem("Offcloud took it, but did not say under which number. Look on the Offcloud page")
    return number


def progress(number):
    """(bytes there, bytes in all, bytes a second), or zeros while it does not say."""
    try:
        status = call("POST", "/cloud/status", {"requestId": number})
    except Problem:
        return 0, 0, 0
    status = status.get("status", status) if isinstance(status, dict) else {}
    def of(name):
        try:
            return max(0, int(float(status.get(name) or 0)))
        except (TypeError, ValueError):
            return 0
    return (of("amount"), of("fileSize"), of("downloadingSpeed")) if isinstance(status, dict) else (0, 0, 0)
