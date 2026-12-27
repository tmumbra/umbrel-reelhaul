"""Sends films to a screen: the parts of a prepared one, or the file itself, from any place in it.
This costs almost nothing.
"""
import os
import re
import time
import urllib.error
import urllib.request

from . import discs, live, preview, watch
from .names import ext_of
from .net import Problem

KINDS = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/mp4",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".ts": "video/mp2t",
    ".m2ts": "video/mp2t",
    ".wmv": "video/x-ms-wmv",
    ".mpg": "video/mpeg",
    ".mpeg": "video/mpeg",
}
_BLOCK = 1 << 18
last = [0]  # when something was sent to a screen for the last time


def answer(handler, path, open_to_all=False):
    """Answers a request for /watch/<id>/<part>, /live/<id>/<part> or /shots/<id>/<number>.jpg.
    `open_to_all` lets the page of a Chromecast read it."""
    last[0] = time.time()
    parts = path.split("/")
    more = (
        [
            ("Access-Control-Allow-Origin", "*"),
            ("Access-Control-Expose-Headers", "Content-Length, Content-Range"),
        ]
        if open_to_all
        else []
    )
    if len(parts) == 4 and parts[1] == "watch" and parts[3] == "film":
        film = watch.film(parts[2])
        if film and watch.is_away(film):
            return _pass_on(handler, parts[2], film)
        return _file(handler, film, more) if film else _nothing(handler)
    part = None
    if len(parts) == 4:
        read = {"watch": watch.file, "live": live.file, "shots": preview.picture}.get(parts[1])
        part = (
            read(parts[2], parts[3], *([True] if open_to_all and parts[1] == "watch" else []))
            if read
            else None
        )
    if not part:
        return _nothing(handler)
    data, kind = part
    fresh = parts[1] == "live" or parts[3].endswith((".m3u8", ".vtt"))
    _head(
        handler,
        200,
        [
            ("Content-Type", kind),
            ("Content-Length", str(len(data))),
            ("Cache-Control", "no-cache" if fresh else "private, max-age=3600"),
        ] + more,
    )
    if handler.command != "HEAD":
        handler.wfile.write(data)


def _head(handler, code, headers):
    handler.send_response(code)
    for name, value in headers + [("X-Content-Type-Options", "nosniff")]:
        handler.send_header(name, value)
    handler.end_headers()


def _nothing(handler):
    handler.close_connection = True
    _head(handler, 404, [("Content-Length", "0")])


def sound(handler, path, kind):
    """A song or a chapter, from any second of it."""
    last[0] = time.time()
    _file(handler, path, [], kind)


def _file(handler, path, more, kind=None):
    """One film, or the piece of it that was asked for."""
    try:
        f = discs.Joined(path) if len(discs.parts(path)) > 1 else open(path, "rb")
    except OSError:
        return _nothing(handler)
    with f:
        size = f.size if isinstance(f, discs.Joined) else os.fstat(f.fileno()).st_size
        asked = re.fullmatch(r"bytes=(\d*)-(\d*)", (handler.headers.get("Range") or "").strip())
        first, last, code = 0, size - 1, 200
        if asked and (asked[1] or asked[2]):
            if asked[1]:
                first, last = int(asked[1]), min(int(asked[2] or size - 1), size - 1)
            else:
                first = max(0, size - int(asked[2]))
            code = 206
            if first > last:
                handler.close_connection = True
                return _head(
                    handler,
                    416,
                    [("Content-Range", "bytes */%d" % size), ("Content-Length", "0")] + more,
                )
        length = last - first + 1
        _head(
            handler,
            code,
            [
                ("Content-Type", kind or KINDS.get(ext_of(path), "application/octet-stream")),
                ("Content-Length", str(length)),
                ("Accept-Ranges", "bytes"),
                ("Cache-Control", "no-store"),
            ] + ([
                ("Content-Range", "bytes %d-%d/%d" % (first, last, size))
            ] if code == 206 else []) + more,
        )
        if handler.command == "HEAD":
            return
        f.seek(first)
        try:
            while length > 0:
                block = f.read(min(_BLOCK, length))
                if not block:
                    break
                handler.wfile.write(block)
                length -= len(block)
                if not kind:
                    watch.film(path_number(handler.path))  # still being watched
        except (ConnectionError, TimeoutError):
            handler.close_connection = True  # the viewer jumped or left


def _pass_on(handler, number, address):
    """A film on Put.io that the screen plays by itself. The screen never sees the address."""
    name, again = watch.about_film(number)
    if address.endswith("#.iso"):
        return _from_disc(handler, number, address)
    wanted = {"Range": handler.headers["Range"]} if handler.headers.get("Range") else {}
    for turn in (1, 2):
        try:
            answer = urllib.request.urlopen(
                urllib.request.Request(address, headers=wanted), timeout=20
            )
            break
        except urllib.error.HTTPError as problem:
            if turn == 2 or problem.code == 416:
                return _nothing(handler)
            try:
                address = again()  # an address lives for some hours
            except Problem:
                return _nothing(handler)
        except OSError:
            return _nothing(handler)
    with answer:
        length = answer.headers.get("Content-Length")
        if not length:
            handler.close_connection = True
        _head(
            handler,
            answer.status,
            [
                ("Content-Type", KINDS.get(ext_of(name), "application/octet-stream")),
                ("Accept-Ranges", "bytes"),
                ("Cache-Control", "no-store"),
            ] + [(each, answer.headers[each]) for each in (
                "Content-Length", "Content-Range"
            ) if answer.headers.get(each)],
        )
        if handler.command == "HEAD":
            return
        try:
            while block := answer.read(_BLOCK):
                handler.wfile.write(block)
                watch.film(number)
        except OSError:
            handler.close_connection = True  # the viewer jumped or left


def _from_disc(handler, number, address):
    """The film out of an image on Put.io. The screen sees only the film, as if it were a file of
    its own.
    """
    pieces = discs.pieces(address) or []
    size = sum(length for _, _, length in pieces)
    wanted = re.fullmatch(r"bytes=(\d+)-(\d*)", handler.headers.get("Range") or "")
    start, end = (
        (int(wanted[1]), min(int(wanted[2] or size), size - 1)) if wanted else (0, size - 1)
    )
    if start > end:
        return _nothing(handler)
    _head(
        handler,
        206 if wanted else 200,
        [
            ("Content-Type", "application/octet-stream"),
            ("Accept-Ranges", "bytes"),
            ("Cache-Control", "no-store"),
            ("Content-Length", str(end - start + 1)),
        ] + ([("Content-Range", "bytes %d-%d/%d" % (start, end, size))] if wanted else []),
    )
    if handler.command == "HEAD":
        return
    begin = 0
    try:
        for _, inside, length in pieces:
            first, last = max(start, begin), min(end, begin + length - 1)
            if first <= last:
                part = {"Range": "bytes=%d-%d" % (inside + first - begin, inside + last - begin)}
                with urllib.request.urlopen(
                    urllib.request.Request(address, headers=part), timeout=20
                ) as answer:
                    while block := answer.read(_BLOCK):
                        handler.wfile.write(block)
                        watch.film(number)
            begin += length
    except OSError:
        handler.close_connection = True  # the viewer jumped or left


def path_number(path):
    return path.split("/")[2] if path.count("/") > 2 else ""
