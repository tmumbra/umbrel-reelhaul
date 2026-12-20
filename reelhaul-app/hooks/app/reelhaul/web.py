"""The web page and the small API behind its buttons."""
import json
import os
import re
import shutil
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import catalog, downloads, emby, engine, home, library, pictures, vpn
from .clouds import CLOUDS
from .net import Problem
from .state import config, lock, problems, save_config, view

PAGE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "page")
KINDS = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml"}
# Only the files found here at the start can ever be served. "/" is the page itself.
PAGE = {"/" + os.path.relpath(os.path.join(folder, name), PAGE_DIR): os.path.join(folder, name)
        for folder, _, names in os.walk(PAGE_DIR) for name in names if os.path.splitext(name)[1] in KINDS}
PAGE["/"] = PAGE["/index.html"]
# The page may load and contact only this app, and no other site may show it in a frame.
POLICY = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
MAX_BODY = 1 << 20


def status():
    problem = library.problem()
    return {"jobs": downloads.for_page(), "version": view["version"], "checked": view["checked"],
            "disk": {"problem": problem, "free": None if problem else shutil.disk_usage(library.ROOT).free},
            "services": {s: {"set": bool(config[s + "_key"]), "problem": problems[s]} for s in problems},
            "emby_url": config["emby_url"],
            "home": {"on": config["home_on"], "speed": config["home_speed"], "vpn": config["home_vpn"],
                     "waiting": home.waiting_for_engine(),
                     "videos": len(library.found["videos"]), "items": home.for_page()}}


def connect(body):
    """Try a key first, and save it only if it works."""
    service, key = body.get("service"), str(body.get("key") or "").strip()
    if service not in problems:
        raise Problem("Unknown service")
    if service == "emby":
        new_address = str(body.get("url") or config["emby_url"]).strip() != config["emby_url"]
        if new_address and not key:  # never send the saved key to an address it was not meant for
            raise Problem("Paste the Emby key again to use a new address")
        key = key or config["emby_key"]
    if not key:
        raise Problem("Paste your key first")
    if re.search(r"\s", key) or not key.isascii():
        raise Problem("That key contains invalid characters")
    new = {service + "_key": key}
    if service == "emby":
        new["emby_url"] = url = str(body.get("url") or config["emby_url"]).strip()
        if not re.match(r"^https?://[^\s/]+", url) or not url.isascii():
            raise Problem("The Emby address must start with http://")
        emby.check(url, key)
    else:
        CLOUDS[service].check(key)
    with lock:
        config.update(new)
        save_config()
    problems[service] = ""
    emby.look_now()
    if service in CLOUDS:
        catalog.refresh(service)


def set_home(body):
    """Change the settings of Local."""
    on, speed = body.get("on", config["home_on"]), body.get("speed", config["home_speed"])
    if not isinstance(on, bool) or speed not in ("night", "fast", "slow"):
        raise Problem("Unknown setting")
    new = {"home_on": on, "home_speed": speed}
    if "vpn" in body:
        settings = vpn.settings(body["vpn"], body.get("key")) if body["vpn"] else {}
        new.update(home_vpn=body["vpn"] or "", vpn_settings=settings)
    with lock:
        before = dict(config)
        config.update(new)
        try:
            save_config()
        except Problem:
            config.update(before)
            raise
        if "vpn" in body:
            engine.prepare(config["vpn_settings"])


def add_link(body):
    if body.get("source") == "local":
        return home.add(body.get("url"))
    link, cloud = str(body.get("url") or "").strip(), CLOUDS.get(body.get("source"))
    if not cloud or not re.match(r"^(https?://|magnet:\?)", link):
        raise Problem("Paste a link that starts with http, https or magnet")
    cloud.add(link)


ACTIONS = {
    "/api/connect": connect,
    "/api/refresh": lambda body: catalog.refresh(),
    "/api/sort": lambda body: catalog.answer(body.get("key"), body.get("kind")),
    "/api/pull": lambda body: downloads.pull(body.get("items"), body.get("delete")),
    "/api/retry": lambda body: downloads.retry(body.get("id")),
    "/api/add": add_link,
    "/api/home": set_home,
    "/api/home/answer": lambda body: home.answer(body.get("id"), body.get("kind")),
    "/api/home/pause": lambda body: home.pause(body.get("id")),
    "/api/home/resume": lambda body: home.resume(body.get("id")),
    "/api/home/remove": lambda body: home.remove(body.get("id")),
    "/api/home/retry": lambda body: home.retry(body.get("id")),
}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, kind="application/json", cache="no-store"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        for name, value in (("Content-Type", kind + "; charset=utf-8"), ("Content-Length", str(len(data))),
                            ("Cache-Control", cache), ("X-Content-Type-Options", "nosniff"),
                            ("Referrer-Policy", "no-referrer"), ("Content-Security-Policy", POLICY)):
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/api/status":
            self.reply(200, status())
        elif path == "/api/files":
            self.reply(200, catalog.for_page())
        elif path == "/api/picture":
            picture = pictures.get(dict(urllib.parse.parse_qsl(query)).get("key"))
            if picture:
                self.reply(200, *picture, cache="private, max-age=604800")
            else:
                self.reply(404, {"error": "No picture"})
        elif path in PAGE:
            with open(PAGE[path], "rb") as f:
                self.reply(200, f.read(), KINDS[os.path.splitext(PAGE[path])[1]])
        else:
            self.reply(404, {"error": "Not found"})

    def do_POST(self):
        # Another website cannot send this header without permission from the browser.
        if self.headers.get("X-Reelhaul") != "1":
            return self.reply(403, {"error": "Forbidden"})
        action = ACTIONS.get(self.path)
        if not action:
            return self.reply(404, {"error": "Not found"})
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if size > MAX_BODY:
                return self.reply(413, {"error": "Too large"})
            body = json.loads(self.rfile.read(size) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
            action(body)
            self.reply(200, status())
        except Problem as problem:
            self.reply(400, {"error": str(problem)})
        except ValueError:
            self.reply(400, {"error": "Bad request"})
        except Exception:
            traceback.print_exc()
            self.reply(500, {"error": "Something went wrong in the app. Its log on Umbrel has the details."})

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 128  # a page asks for many pictures at once, and the usual 5 turns some of them away


def serve(port):
    print("Reelhaul listening on %d" % port, flush=True)
    Server(("0.0.0.0", port), Handler).serve_forever()
