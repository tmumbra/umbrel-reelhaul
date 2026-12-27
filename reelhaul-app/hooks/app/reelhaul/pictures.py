"""The picture of a video: made by its cloud, or its poster from Emby. The app fetches it, so the
browser contacts only the app.
"""
from http.client import HTTPException

from . import emby
from .net import Problem, open_file
from .state import lock, videos

MAX_SIZE = 5_000_000
STARTS = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG\r\n\x1a\n": "image/png"}


def get(key):
    """(the picture, its type), or None if there is none."""
    if str(key).startswith("local:"):
        try:
            return _checked(emby.poster(key[6:]) or b"")
        except Problem:
            return None
    with lock:
        url = videos.get(key, {}).get("picture")
    if not url:
        return None
    try:
        return fetch(url)
    except (OSError, HTTPException, Problem):
        return None  # the page shows a plain icon instead


def fetch(url):
    with open_file(url) as response:
        return _checked(response.read(MAX_SIZE + 1))


def _checked(data):
    """Only real pictures are passed on."""
    kind = next((kind for start, kind in STARTS.items() if data.startswith(start)), None)
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        kind = "image/webp"
    return (data, kind) if kind and len(data) <= MAX_SIZE else None
