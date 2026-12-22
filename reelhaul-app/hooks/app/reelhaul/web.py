"""The web page and the small API behind its buttons."""
import json
import os
import re
import shutil
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import (__version__, arrivals, captions, catalog, downloads, emby, engine, feeds, finder, home, library, missing, opensubs, paths, pictures,
               posters, schedule, search, share, shelf, subtitles, titles, updates, vpn, watch)
from .clouds import CLOUDS
from .net import Problem
from .state import config, jobs, lock, problems, save_config, view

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
            "folders": config["folders"], "folder_groups": library.groups(), "folder_list": [folder for folder in library.found["folders"] if "/" not in folder],
            "root": paths.library_name(), "mac": paths.ON_MAC, "schedule": schedule.for_page(), "arrived": arrivals.for_page(), "search": {"sources": config["sources"], "quality": config["quality"]},
            "clean_cloud": config["clean_cloud"], "notify": config["notify"], "missing": config["missing"],
            "updates": config["updates"], "player": watch.ready(), "share": share.for_page(), "feed": feeds.for_page(), "update": updates.newer(), "running": __version__,
            "opensubtitles": opensubs.for_page(), "space_guard": config["space_guard"],
            "subtitles": {"languages": config["subtitles"], "problem": captions.problem["text"], "all": list(subtitles.LANGUAGES),
                          "fetch": opensubs.ready()},
            "home": {"on": config["home_on"], "speed": config["home_speed"], "vpn": config["home_vpn"],
                     "waiting": home.waiting_for_engine(),
                     "videos": len(library.found["videos"]) + len(library.found["others"]), "items": home.for_page()}}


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


def disconnect(body):
    """Forget a key. What was downloaded stays."""
    service = body.get("service")
    if service not in problems:
        raise Problem("Unknown service")
    if any(job["row"]["source"] == service and job["state"] in downloads.ACTIVE for job in list(jobs.values())):
        raise Problem("It is still downloading from there. Remove those downloads first.")
    with lock:
        config[service + "_key"] = ""
        save_config()
    problems[service] = ""
    if service in CLOUDS:
        catalog.forget(service)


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


def set_options(body):
    """The settings that need nothing but their new value."""
    allowed = {"space_guard": (True, False), "clean_cloud": (True, False), "notify": (True, False), "missing": (True, False), "updates": (True, False), "quality": search.QUALITIES[:3]}
    new = {name: body[name] for name in allowed if name in body}
    if not new or not all(any(value is choice or isinstance(choice, str) and value == choice for choice in allowed[name])
                          for name, value in new.items()):
        raise Problem("Unknown setting")
    with lock:
        before = {name: config[name] for name in new}
        config.update(new)
        try:
            save_config()
        except Problem:
            config.update(before)
            raise
        if "quality" in new or "missing" in new:
            view["version"] += 1  # other titles count as low quality or incomplete now
    missing.look_now()


def files():
    return dict(catalog.for_page(), missing=missing.for_page())


def choose_folder(body):
    if "folders" in body:
        library.choose_folders(body.get("folders"))
    else:
        library.choose_folder(body.get("kind"), body.get("folder"))
    catalog.suggest_all()


def seen(_):
    """The user saw what is ready, so the list clears itself."""
    downloads.forget_finished()
    home.forget_finished()
    arrivals.seen()


def find_titles(body):
    result = search.more(body["id"], body.get("known")) if "id" in body else search.start(body.get("query"))
    posters.expect(result["titles"])
    return result


def download_found(body):
    """Download one search result."""
    link, kind = search.link(body.get("id"))
    home.add(link, kind)


def add_link(body):
    if body.get("source") == "local":
        return home.add(body.get("url"), body.get("kind") or "")
    link, cloud = str(body.get("url") or "").strip(), CLOUDS.get(body.get("source"))
    if not cloud or not re.match(r"^(https?://|magnet:\?)", link):
        raise Problem("Paste a link that starts with http, https or magnet")
    cloud.add(link)


ACTIONS = {
    "/api/connect": connect,
    "/api/refresh": lambda body: catalog.refresh("disk" if body.get("disk") else None),
    "/api/sort": lambda body: catalog.answer(body.get("key"), body.get("kind")),
    "/api/pull": lambda body: downloads.pull(body.get("items"), body.get("delete")),
    "/api/delete": lambda body: catalog.delete(body.get("keys")),
    "/api/folder": choose_folder,
    "/api/options": set_options,
    "/api/preview": lambda body: home.preview(body.get("url")),
    "/api/sources": lambda body: search.sources(),
    "/api/sources/choose": lambda body: search.choose(body.get("sources")),
    "/api/search": find_titles,
    "/api/search/wake": lambda body: finder.wake() if config["sources"] else None,
    "/api/search/download": download_found,
    "/api/schedule": lambda body: schedule.add(body.get("title"), body.get("kind"), body.get("year"), body.get("quality"), body.get("to")),
    "/api/schedule/change": lambda body: schedule.change(body.get("id"), body.get("quality"), body.get("to")),
    "/api/missing": lambda body: missing.find(body.get("title")),
    "/api/schedule/episodes": lambda body: schedule.add_episodes(body.get("title"), body.get("episodes"), "", body.get("quality"), body.get("to")),
    "/api/show": lambda body: titles.show(body.get("title")),
    "/api/film": lambda body: titles.film(body.get("title"), body.get("year")),
    "/api/schedule/better": lambda body: schedule.add_better(body.get("keys")),
    "/api/subtitles": lambda body: captions.choose(body.get("languages")),
    "/api/schedule/remove": lambda body: schedule.remove(body.get("id")),
    "/api/schedule/restore": lambda body: schedule.restore(body.get("id")),
    "/api/seen": seen,
    "/api/keep": lambda body: arrivals.keep(body.get("id")),
    "/api/forget": lambda body: arrivals.forget(body.get("id") if isinstance(body.get("id"), str) else None),
    "/api/forget/undo": lambda body: arrivals.restore(body.get("ids")),
    "/api/disconnect": disconnect,
    "/api/remove": lambda body: downloads.remove(body.get("id")),
    "/api/retry": lambda body: downloads.retry(body.get("id")),
    "/api/add": add_link,
    "/api/home": set_home,
    "/api/home/answer": lambda body: home.answer(body.get("id"), body.get("kind")),
    "/api/home/pause": lambda body: home.pause(body.get("id")),
    "/api/home/resume": lambda body: home.resume(body.get("id")),
    "/api/home/remove": lambda body: home.remove(body.get("id")),
    "/api/home/retry": lambda body: home.retry(body.get("id")),
    "/api/watch": lambda body: watch.start(body.get("key"), body.get("sound")),
    "/api/watch/subtitles": lambda body: watch.more_texts(body.get("key"), body.get("language")),
    "/api/watch/where": lambda body: watch.note(body.get("key"), body.get("seconds"), body.get("duration")),
    "/api/watch/stop": lambda body: watch.stop(),
    "/api/share": lambda body: share.switch(body.get("on")),
    "/api/feed": lambda body: feeds.choose(body.get("url")),
    "/api/opensubtitles": lambda body: opensubs.connect(body.get("key"), body.get("username"), body.get("password")),
    "/api/opensubtitles/disconnect": lambda body: opensubs.disconnect(),
    "/api/watchlist": lambda body: schedule.add_list(body.get("items")),
    "/api/shelf": lambda body: {"continuing": shelf.continuing(), "space": shelf.space(), "copies": shelf.copies(), "sets": shelf.sets()},
    "/api/calendar": lambda body: shelf.calendar(),
    "/api/sets/complete": lambda body: shelf.complete(body.get("series")),
    "/api/reveal": lambda body: library.reveal(body.get("folder")),
}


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
        for name, value in (("Content-Type", kind + "; charset=utf-8"), ("Content-Length", str(len(data))),
                            ("Cache-Control", cache), ("X-Content-Type-Options", "nosniff"),
                            ("Referrer-Policy", "no-referrer"), ("Content-Security-Policy", POLICY)):
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def parse_request(self):
        """On a Mac only the Mac itself may ask, and not a website that pretends to be this address."""
        fine = super().parse_request()
        if fine and paths.ON_MAC and (self.headers.get("Host") or "").rpartition(":")[0] not in ("127.0.0.1", "localhost"):
            self.reply(403, {"error": "Forbidden"})
            return False
        return fine

    def do_GET(self):
        path, _, query = self.path.partition("?")
        asked = dict(urllib.parse.parse_qsl(query))
        if path == "/api/status":
            self.reply(200, status())
        elif path == "/api/files":
            self.reply(200, files())
        elif path in ("/api/picture", "/api/poster"):
            picture = pictures.get(asked.get("key")) if path == "/api/picture" else posters.get(asked.get("kind"), asked.get("title"), asked.get("year"))
            if picture:
                self.reply(200, *picture, cache="private, max-age=604800")
            else:
                self.reply(404, {"error": "No picture"})
        elif path.startswith("/watch/"):
            _, _, number, name = path.split("/", 3) + [""] * (4 - len(path.split("/", 3)))
            part = watch.file(number, name)
            if part:
                self.reply(200, *part, cache="no-cache" if name.endswith(".m3u8") else "private, max-age=3600")
            else:
                self.reply(404, {"error": "Not found"})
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
            result = action(body)
            self.reply(200, dict(status(), result=result))
        except Problem as problem:
            self.reply(400, {"error": str(problem)})
        except ValueError:
            self.reply(400, {"error": "Bad request"})
        except Exception:
            traceback.print_exc()
            self.reply(500, {"error": "That did not work. Try again in a moment. Even computers need a breather."})

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 128  # a page asks for many pictures at once, and the usual 5 turns some of them away


def serve(port):
    address = "127.0.0.1" if paths.ON_MAC else "0.0.0.0"
    try:
        server = Server((address, port), Handler)
    except OSError:
        if not paths.ON_MAC:
            raise
        server = Server((address, 0), Handler)  # another program has the usual port
    print("Reelhaul listening on %d" % server.server_port, flush=True)  # the Mac app waits for this line
    server.serve_forever()
