"""Share to TV: the films on this Mac, for a TV, tablet or phone in the same home, at http://reelhaul.local.

Only watching is shared. Settings, keys, downloads and deleting stay on the Mac, and the sharing stops with its switch.
"""
import json
import os
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler

from . import catalog, home, opensubs, pictures, posters, shelf, subtitles, watch
from .names import VIDEO, ext_of
from .net import Problem
from .state import config, lock, save_config

PORTS = (80, 8080)  # 80 gives the short address; another program may already use it
_PAGE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "page")
_FILES = {"/": ("tv.html", "text/html"), "/style.css": ("style.css", "text/css"), "/icon.svg": ("icon.svg", "image/svg+xml")}
_FILES.update({"/js/" + name: ("js/" + name, "text/javascript") for name in ("tv.js", "player.js", "api.js", "art.js", "dom.js", "store.js", "pictures.js")})
_POLICY = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

_now = {"server": None, "port": 0}
_lock = threading.Lock()


def for_page():
    return {"on": config["share"], "port": _now["port"], "ready": watch.ready()}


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
        if config["share"] and watch.ready() and not _now["server"]:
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
    """What can be watched: movies, and shows with their episodes."""
    rows = [row for row in catalog.at_home() if ext_of(row["file"]) in VIDEO and row.get("kind") in ("movie", "tv") and not row.get("worse")]
    return [{"key": "local:" + row["file"], "title": row.get("title") or row["name"], "year": row.get("year", ""),
             "kind": row["kind"], "season": row.get("season", 0), "episode": row.get("episode", 0), "extra": row.get("extra", ""),
             "source": "Local", "videos": 1, "picture": False, "seen": shelf.seen_anywhere("local:" + row["file"])}
            for row in rows]


def send_link(body):
    """A magnet link sent from a phone at home: it downloads on the Mac, as if it was pasted there. Nothing else can be sent."""
    link = str(body.get("url") or "").strip()
    if not link.lower().startswith("magnet:?") or len(link) > 8000:
        raise Problem("Only a magnet link can be sent")
    home.add(link, "")


class Handler(BaseHTTPRequestHandler):
    # One connection carries many requests. A TV that opens a new one for every part of a film looks up
    # reelhaul.local again each time, and that lookup can take longer than the part itself.
    protocol_version = "HTTP/1.1"
    timeout = 60  # a connection nobody uses closes

    def reply(self, code, body, kind="application/json", cache="no-store"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        if code >= 400:
            self.close_connection = True  # whatever the request still had unread must not become the next one
        self.send_response(code)
        for name, value in (("Content-Type", kind + "; charset=utf-8"), ("Content-Length", str(len(data))), ("Cache-Control", cache),
                            ("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "no-referrer"), ("Content-Security-Policy", _POLICY)):
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, _, query = self.path.partition("?")
        asked = dict(urllib.parse.parse_qsl(query))
        if path in _FILES:
            name, kind = _FILES[path]
            with open(os.path.join(_PAGE_DIR, name), "rb") as f:
                return self.reply(200, f.read(), kind)
        if path == "/api/status":
            return self.reply(200, {"player": watch.ready(), "tv": True, "subtitles": {
                "languages": config["subtitles"], "all": list(subtitles.LANGUAGES), "fetch": opensubs.ready()}})
        if path == "/api/files":
            return self.reply(200, {"files": library(), "version": 1, "missing": {}})
        if path in ("/api/picture", "/api/poster"):
            picture = pictures.get(asked.get("key")) if path == "/api/picture" else posters.get(asked.get("kind"), asked.get("title"), asked.get("year"))
            return self.reply(200, *picture, cache="private, max-age=604800") if picture else self.reply(404, {"error": "No picture"})
        if path.startswith("/watch/"):
            parts = path.split("/")
            part = watch.file(parts[2], parts[3]) if len(parts) == 4 else None
            return self.reply(200, *part, cache="no-cache" if path.endswith(".m3u8") else "private, max-age=3600") if part else self.reply(404, {"error": "Not found"})
        self.reply(404, {"error": "Not found"})

    def do_POST(self):
        if self.headers.get("X-Reelhaul") != "1":
            return self.reply(403, {"error": "Forbidden"})
        actions = {"/api/watch": lambda body: watch.start(body.get("key"), body.get("sound")),
                   "/api/watch/subtitles": lambda body: watch.more_texts(body.get("key"), body.get("language")),
                   "/api/watch/where": lambda body: watch.note(body.get("key"), body.get("seconds"), body.get("duration")),
                   "/api/watch/stop": lambda body: watch.stop(),
                   "/api/send": send_link}
        action = actions.get(self.path)
        if not action:
            return self.reply(404, {"error": "Not found"})
        try:
            size = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(min(size, 1 << 16)) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
            self.reply(200, {"result": action(body)})
        except Problem as problem:
            self.reply(400, {"error": str(problem)})
        except ValueError:
            self.reply(400, {"error": "Bad request"})

    def log_message(self, *args):
        pass
