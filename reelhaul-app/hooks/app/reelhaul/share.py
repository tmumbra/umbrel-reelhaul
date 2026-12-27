"""Watch on other screens: the films on this Mac or Umbrel, and the user's own streams, for a TV,
tablet or phone in the same home.

Only watching is shared. Settings, keys, downloads and deleting stay where they are, and the sharing
stops with its switch.
It has no password, so it answers only addresses at home. It gets one before it may ever be reached
from outside.
"""
import ipaddress
import json
import os
import re
import socket
import threading
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler

from . import (
    cast, casting, catalog, home, live, opensubs, paths, pictures, preview, quality, recap, remote,
    sending, shelf, sounds, speak, stage, subtitles, taste, watch
)
from .names import VIDEO, ext_of, spaced, stem
from .net import Problem
from .state import config, load, lock, save_config, view

# On a Mac 80 gives the short address; another program may already use it. An Umbrel has one fixed
# place for it.
PORTS = (80, 8080) if paths.ON_MAC else (int(os.environ.get("SHARE_PORT", "7336")),)
_PAGE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "page")
_FILES = {
    "/": ("web.html", "text/html"),
    "/tv": ("tv.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/tv.css": ("tv.css", "text/css"),
    "/icon.svg": ("icon.svg", "image/svg+xml"),
}
_FILES.update(
    {name: ("tab.png", "image/png") for name in ("/tab.png", "/favicon.ico")},
    **{name: ("touch.png", "image/png") for name in ("/touch.png", "/apple-touch-icon.png")}
)
_FILES.update(
    {
        "/js/" + name: ("js/" + name, "text/javascript")
        for name in (
            "tv.js", "player.js", "api.js", "art.js", "dom.js", "store.js", "pictures.js",
            "remote.js", "qr.js", "notice.js", "screens.js", "feed.js", "streams.js", "wall.js",
            "theatre.js", "arrows.js", "scenes.js", "loom.js", "web.js", "music.js", "books.js",
            "sleeves.js", "bookscenes.js", "seventies.js", "lines.js", "covers.js", "theme.js",
            "rows.js", "holo.js", "alive.js", "shape.js", "faces.js", "seek.js", "spin.js",
            "painted.js"
        )
    }
)
# a remote control instead of a mouse
_TELEVISION = re.compile(
    r"(?i)smart-?tv|tizen|web0s|webos|bravia|aft[a-z]|crkey|hbbtv|googletv|google tv|android tv|apple ?tv|netcast|roku|viera|vidaa|playstation|xbox"
)
_POLICY = "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-src https://www.youtube-nocookie.com https://player.twitch.tv; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

# What the page of the back office and the page for watching have in common.
TOGETHER = {
    "/api/watch/holds": lambda body: watch.holds(body.get("key")),
    "/api/watch/choice": lambda body: watch.choose(
        body.get("key"), body.get("words"), body.get("sound"), body.get("clear")
    ),
    "/api/list": lambda body: shelf.keep(body.get("id"), body.get("on")),
    "/api/letgo": lambda body: shelf.let_go(body.get("id"), body.get("on")),
    "/api/look": lambda body: catalog.look(body.get("sure")),
    "/api/taste": lambda body: dict(
        taste.for_screens(),
        speaks=speak.for_screens(),
        families=shelf.families(),
        **casting.for_screens()
    ),
    "/api/recap": lambda body: recap.of(body.get("key")),
    "/api/taste/face": taste.face,
    "/api/casting": casting.ask,
    "/api/casting/star": casting.choose,
    "/api/music": lambda body: sounds.music(),
    "/api/music/list": sounds.change,
    "/api/music/spun": lambda body: sounds.spun(body.get("id")),
    "/api/books": lambda body: sounds.books(),
    "/api/books/where": sounds.where,
}


def together(handler, path, asked):
    """Pictures, stories and songs, for both pages. False when it is something else."""
    if path == "/api/song":
        found = sounds.song(asked.get("id"), asked.get("as") != "m4a")
        sending.sound(handler, *found) if found else handler.reply(
            404, {"error": "This song is gone"}
        )
        return True
    if path == "/api/speak":
        found = speak.line(asked.get("id"))
        sending.sound(handler, *found) if found else handler.reply(
            404, {"error": "It has nothing to say"}
        )
        return True
    if path == "/api/about":
        handler.reply(200, stage.about(asked.get("key")))
        return True
    make = {
        "/api/art": lambda: stage.picture(asked.get("key"), asked.get("what")),
        "/api/live/picture": lambda: stage.stream(asked.get("id")),
        "/api/shot": lambda: casting.picture(asked.get("id")),
        "/api/sleeve": lambda: sounds.sleeve(asked.get("id")),
    }.get(path)
    if not make:
        return False
    found = make()
    handler.reply(
        200, *found, cache="private, max-age=%d" % (300 if path == "/api/live/picture" else 604800)
    ) if found else handler.reply(404, {"error": "No picture"})
    return True


_now = {"server": None, "port": 0}
_lock = threading.Lock()


def for_page():
    port = _now["port"]
    tail = ":%d" % port if port and port != 80 else ""
    name = "reelhaul.local" if paths.ON_MAC else "umbrel.local"
    return {
        "on": config["share"],
        "port": port,
        "ready": True,
        "name": name + tail,
        "link": "http://%s%s" % (name, tail),
        "number": _number(tail) if port and paths.ON_MAC else "",
    }


def _number(tail):
    """The address in numbers, for a phone that does not find the name. The picture for its camera
    holds this one.
    """
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as each:
        try:
            # sends nothing: it only asks which way out this Mac would take
            each.connect(("192.0.2.1", 9))
            return "http://%s%s" % (each.getsockname()[0], tail)
        except OSError:
            return ""


def at_home(address):
    """Only what is in the same home may ask."""
    try:
        found = ipaddress.ip_address(address.split("%")[0])
        return found.is_private or found.is_loopback or found.is_link_local
    except ValueError:
        return False


def _named_at_home(host):
    """A website may not pretend to be this address: only names and numbers that exist at home are
    answered.
    """
    name = re.sub(r":\d+$", "", host).strip("[]").lower()
    return (
        at_home(name) or "." not in name or name.endswith((".local", ".lan", ".home", ".home.arpa"))
    )


def switch(on):
    if on not in (True, False):
        raise Problem("Unknown setting")
    with lock:
        config["share"] = on
        save_config()
    follow()


def follow():
    """Start or stop sharing, as the switch says."""
    with _lock:
        if config["share"] and not _now["server"]:
            _start()
        elif not config["share"] and _now["server"]:
            _now["server"].shutdown()
            _now["server"].server_close()
            _now.update(server=None, port=0)


def _start():
    from .web import Server  # the same small server as the page
    for port in PORTS:
        try:
            server = Server(("0.0.0.0", port), Handler)
            break
        except OSError:
            continue
    else:
        raise Problem("Another program uses the ports for sharing. Close it, then try again.")
    _now.update(server=server, port=server.server_port)
    threading.Thread(target=server.serve_forever, daemon=True).start()


def library():
    """What can be watched: movies, shows with their episodes, and other videos."""
    places = load("watching.json")
    seen = places.get("_seen", {})
    rows = [
        row
        for row in catalog.marked()
        if ext_of(row["file"]) in VIDEO and row.get("kind") in stage.KINDS and not row.get("worse")
    ]
    return (
        [
            {
                "key": "local:" + row["file"],
                "title": spaced(
                    stem(row["name"])
                ) if row["kind"] == "other" else row.get("title") or row[
                    "name"
                ],
                "year": row.get("year", ""),
                "kind": row["kind"],
                "season": row.get("season", 0),
                "episode": row.get("episode", 0),
                "extra": row.get("extra", ""),
                "source": "Local",
                "videos": 1,
                "picture": False,
                "minutes": preview.minutes(row["file"]),
                "size": row.get("size", 0),
                "type": ext_of(row["file"]),
                "created": row.get("created", ""),
                "part": _part(places.get("local:" + row["file"])),
                "seen": "local:" + row["file"] in seen or bool(row["watched"]),
            }
            for row in rows
        ]
        + [_on_putio(row, places) for row in catalog.away()]
    )


def _on_putio(row, places):
    """A film that an Umbrel plays straight from Put.io."""
    place = places.get(row["key"])
    return {
        "key": row["key"],
        "title": spaced(stem(row["name"])) if row["kind"] == "other" else row.get("title") or row[
            "name"
        ],
        "year": row.get("year", ""),
        "kind": row["kind"],
        "season": row.get("season", 0),
        "episode": row.get("episode", 0),
        "extra": row.get("extra", ""),
        "source": "Put.io",
        "videos": 1,
        "picture": False,
        "minutes": round(place[1] / 60, 1) if isinstance(place, list) else 0,
        "size": row["size"],
        "type": ext_of(row["name"]),
        "created": row["created"],
        "part": _part(place),
        "seen": row["key"] in places.get("_seen", {}),
    }


def _part(place):
    """How much of it was watched, from 0 to 1."""
    seconds, duration = place[:2] if isinstance(place, list) else (0, 0)
    return round(seconds / duration, 3) if duration else 0


def send_link(body):
    """A magnet link sent from a phone at home: it downloads on the Mac, as if it was pasted there.
    Nothing else can be sent.
    """
    link = str(body.get("url") or "").strip()
    if not link.lower().startswith("magnet:?") or len(link) > 8000:
        raise Problem("Only a magnet link can be sent")
    home.add(link, "")


class Handler(BaseHTTPRequestHandler):
    # One connection carries many requests. A TV that opens a new one for every part of a film looks
    # up
    # reelhaul.local again each time, and that lookup can take longer than the part itself.
    protocol_version = "HTTP/1.1"
    timeout = 60  # a connection nobody uses closes

    def reply(self, code, body, kind="application/json", cache="no-store"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        if code >= 400 and self.command != "GET":
            # whatever the request still had unread must not become the next one
            self.close_connection = True
        self.send_response(code)
        for name, value in (
            ("Content-Type", kind + "; charset=utf-8"),
            ("Content-Length", str(len(data))),
            ("Cache-Control", cache),
            ("X-Content-Type-Options", "nosniff"),
            ("Referrer-Policy", "no-referrer"),
            ("Content-Security-Policy", _POLICY),
        ):
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def parse_request(self):
        fine = super().parse_request()
        if (
            fine
            and not (
                at_home(self.client_address[0]) and _named_at_home(self.headers.get("Host") or "")
            )
        ):
            self.reply(403, {"error": "Forbidden"})
            return False
        return fine

    def do_HEAD(self):
        sending.answer(self, self.path.partition("?")[0])

    def do_GET(self):
        path, _, query = self.path.partition("?")
        asked = dict(urllib.parse.parse_qsl(query))
        if together(self, path, asked):
            return
        if path in _FILES:
            name, kind = _FILES[
                "/tv"
                if path == "/" and _TELEVISION.search(self.headers.get("User-Agent") or "")
                else path
            ]
            with open(os.path.join(_PAGE_DIR, name), "rb") as f:
                return self.reply(200, f.read(), kind)
        if path == "/api/status":
            return self.reply(
                200,
                {
                    "player": True,
                    "tv": True,
                    "version": view["version"],
                    "sounds": sounds.version(),
                    "mac": paths.ON_MAC,
                    "converts": watch.ready(),
                    "live": live.ready(),
                    "cast": cast.ready(),
                    "now": remote.now(),
                    "continuing": shelf.continuing(),
                    "subtitles": {
                        "languages": config["subtitles"],
                        "all": list(subtitles.LANGUAGES),
                        "fetch": opensubs.ready() and watch.ready(),
                    },
                },
            )
        if path == "/api/files":
            catalog.look_away()
            return self.reply(200, {"files": library(), "version": view["version"], "missing": {}})
        if path in ("/api/picture", "/api/poster"):
            picture = (
                pictures.get(asked.get("key"))
                if path == "/api/picture"
                else stage.small(asked.get("kind"), asked.get("title"), asked.get("year"))
            )
            return (
                self.reply(200, *picture, cache="private, max-age=604800")
                if picture
                else self.reply(404, {"error": "No picture"})
            )
        if path == "/api/live/state":
            return self.reply(200, live.state(asked.get("id")))
        if path == "/api/now":
            return self.reply(200, {"now": remote.now()})
        if path.startswith(("/watch/", "/live/", "/shots/")):
            return sending.answer(self, path)
        self.reply(404, {"error": "Not found"})

    def do_POST(self):
        if self.headers.get("X-Reelhaul") != "1":
            return self.reply(403, {"error": "Forbidden"})
        actions = {"/api/watch": lambda body: watch.start(body.get("key"), body.get("sound"), body.get("convert") is True, body.get("at"), body.get("instead"), body.get("hevc"), screen=body.get("screen"), whole=body.get("whole") is True, ears=quality.ears(body)),
                   "/api/watch/soon": lambda body: watch.soon(body.get("key"), body.get("sound"), body.get("hevc"), body.get("page") is True, quality.ears(body)),
                   "/api/watch/subtitles": lambda body: watch.more_texts(body.get("key"), body.get("language")),
                   "/api/watch/where": lambda body: watch.note(body.get("key"), body.get("seconds"), body.get("duration")),
                   "/api/watch/stop": lambda body: watch.stop(body.get("id")),
                   # streams can be watched and starred here. Adding, hiding and removing stays on
                   # the page of Reelhaul itself
                   "/api/live": live.for_others,
                   "/api/live/watch": lambda body: live.start(body.get("id"), body.get("patient") is True),
                   "/api/live/eyes": live.eyes,
                   "/api/live/jump": live.jump,
                   "/api/live/stop": lambda body: live.stop(body.get("id")),
                   "/api/remote": remote.do,
                   "/api/cast/devices": lambda body: cast.look(),
                   "/api/cast": cast.start,
                   "/api/cast/text": lambda body: cast.text(body.get("file")),
                   "/api/live/favourite": live.favourite,
                   "/api/shelf": lambda body: shelf.for_screens(),
                   "/api/send": send_link, **TOGETHER}
        action = actions.get(self.path)
        if not action:
            return self.reply(404, {"error": "Not found"})
        try:
            size = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(max(0, min(size, 1 << 16))) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
            self.reply(200, {"result": action(body)})
        except Problem as problem:
            self.reply(400, {"error": str(problem)})
        except ValueError:
            self.reply(400, {"error": "Bad request"})
        except Exception:
            traceback.print_exc()
            self.reply(
                500,
                {
                    "error": "That did not work. Try again in a moment. Even computers need a breather."
                },
            )

    def log_message(self, *args):
        pass
