"""Put.io. API guide: https://devs.put.io/api"""
import os
import re
from collections import Counter

from ..names import AUDIO, BOOKS, VIDEO, ext_of, is_sample, plain_kind
from ..net import Api, Problem
from ..state import config
from ..subtitles import is_folder, is_subtitle, owner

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


def _second(start):
    return int(start) if isinstance(start, (int, float)) and start > 0 else 0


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
    subtitles = _subtitles(files, videos, folders)
    rows = []
    for f in videos:
        name, parent = f["name"], f.get("parent_id")
        rows.append({"key": "putio:%d" % int(f["id"]), "source": "putio", "id": str(int(f["id"])), "name": name,
                     "parent": folders[parent]["name"] if parent in folders else "", "path": _path(parent, folders),
                     "size": int(f.get("size") or 0), "ready": True,
                     "created": f.get("created_at") or "", "picture": _encrypted(f.get("screenshot") or ""),
                     "shares_folder": in_folder[parent] > 1, "subtitles": subtitles.get(f["id"], []),
                     # where somebody stopped in Put.io's own apps, and when they opened it
                     "start": _second(f.get("start_from")), "touched": f.get("first_accessed_at") or ""})
    return rows + _plain(files, videos, folders)


def _plain(files, videos, folders):
    """Music and books. What lies in the folder of a film, such as its soundtrack, belongs to the film."""
    of_films = {video.get("parent_id") for video in videos} & set(folders)
    rows = []
    for f in files:
        place, near = f.get("parent_id"), set()
        while place in folders and place not in near:
            near.add(place)
            place = folders[place].get("parent_id")
        if f.get("file_type") == "FOLDER" or ext_of(f.get("name") or "") not in AUDIO | BOOKS or near & of_films:
            continue
        parent = f.get("parent_id")
        rows.append({"key": "putio:%d" % int(f["id"]), "source": "putio", "id": str(int(f["id"])), "name": f["name"], "plain": plain_kind([f["name"]]),
                     "parent": folders[parent]["name"] if parent in folders else "", "path": _path(parent, folders),
                     "size": int(f.get("size") or 0), "ready": True, "created": f.get("created_at") or "", "picture": "",
                     "shares_folder": True, "subtitles": []})
    return rows


def _subtitles(files, videos, folders):
    """The ids of the subtitles of each video, by the id of the video. They lie beside it or in its "Subs" folder."""
    beside, found = {}, {}
    for video in videos:
        beside.setdefault(video.get("parent_id"), []).append(video)
    for f in files:
        if not is_subtitle(f.get("name") or ""):
            continue
        place, inside = f.get("parent_id"), []
        while place not in beside and place in folders and len(inside) < 4:
            inside.insert(0, folders[place]["name"])
            place = folders[place].get("parent_id")
        if place not in beside or (inside and not is_folder(inside[0])):
            continue
        video = owner(f["name"], inside, beside[place], alone_is_enough=place in folders)
        if video is not None:
            found.setdefault(beside[place][video]["id"], []).append(str(int(f["id"])))
    return found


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
