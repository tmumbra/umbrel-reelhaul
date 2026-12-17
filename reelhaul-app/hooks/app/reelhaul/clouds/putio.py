"""Put.io. API guide: https://devs.put.io/api"""
import os
import re
from collections import Counter

from ..names import SUBTITLES, VIDEO, ext_of, is_sample, stem
from ..net import Api, Problem
from ..state import config

NAME = "Put.io"
api = Api(NAME, os.environ.get("PUTIO_API", "https://api.put.io/v2"))


def call(method, path, **data):
    return api.call(config["putio_key"], method, path, **data)


def check(key):
    api.call(key, "GET", "/account/info")


def _everything():
    data = call("GET", "/files/list?parent_id=-1&per_page=1000")
    files = list(data.get("files") or [])
    for _ in range(100):
        if not data.get("cursor"):
            break
        data = call("POST", "/files/list/continue", form={"cursor": data["cursor"], "per_page": 1000})
        files += data.get("files") or []
    return files


def _encrypted(url):
    """Put.io sometimes writes its own links with http. They work with https too."""
    return re.sub(r"^http://(?=[^/]*\bput\.io/)", "https://", url)


def _is_video(f):
    name = f.get("name") or ""
    return f.get("file_type") != "FOLDER" and ext_of(name) in VIDEO and not is_sample(name, int(f.get("size") or 0))


def _belongs_to(subtitle, video):
    """"Film.srt" and "Film.en.srt" belong to "Film.mkv". "Film 10.srt" does not belong to "Film 1.mkv"."""
    return (stem(subtitle).lower() + ".").startswith(stem(video).lower() + ".")


def _path(folder_id, folders):
    """The names of the folders a file is in, from the outside in."""
    path = []
    while folder_id in folders and len(path) < 50:
        path.insert(0, folders[folder_id]["name"])
        folder_id = folders[folder_id].get("parent_id")
    return path


def list_videos():
    files = _everything()
    videos = [f for f in files if _is_video(f)]
    in_folder = Counter(f.get("parent_id") for f in videos)
    folders = {f["id"]: f for f in files if f.get("file_type") == "FOLDER"}
    subtitles = {}
    for f in files:
        if ext_of(f.get("name") or "") in SUBTITLES:
            subtitles.setdefault(f.get("parent_id"), []).append(f)
    rows = []
    for f in videos:
        name, parent = f["name"], f.get("parent_id")
        beside = [s for s in subtitles.get(parent, []) if _belongs_to(s["name"], name)]
        rows.append({"key": "putio:%d" % int(f["id"]), "source": "putio", "id": str(int(f["id"])), "name": name,
                     "parent": folders[parent]["name"] if parent in folders else "", "path": _path(parent, folders),
                     "size": int(f.get("size") or 0), "ready": True,
                     "created": f.get("created_at") or "", "picture": _encrypted(f.get("screenshot") or ""),
                     "shares_folder": in_folder[parent] > 1, "subtitles": [str(int(s["id"])) for s in beside]})
    return rows


def files(row):
    keep = []
    for file_id in [row["id"]] + row["subtitles"]:
        try:
            info = call("GET", "/files/" + file_id)["file"]
            url = call("GET", "/files/%s/url" % file_id)["url"]
        except Problem as problem:
            if file_id != row["id"] and problem.code == 404:
                continue  # a subtitle that is gone does not stop the film
            raise
        keep.append({"id": file_id, "name": info["name"], "size": int(info.get("size") or 0),
                     "url": _encrypted(url)})
    return keep, []


def delete(row, saved):
    """Delete only the files that were saved, one by one."""
    reason = None
    for file in saved:
        refused = ""
        try:
            call("POST", "/files/delete", form={"file_ids": file["id"]})
        except Problem as problem:
            refused = str(problem)
        try:
            call("GET", "/files/" + file["id"])
            reason = refused or "it is still listed"
        except Problem as problem:
            if problem.code != 404:
                raise
    return reason


def add(link):
    call("POST", "/transfers/add", form={"url": link})
