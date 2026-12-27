"""A pretend Put.io, Offcloud and Emby, and the real app running against them."""
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

APP = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "reelhaul-app", "hooks", "app"
)
FILM, EPISODE, SUBTITLE = os.urandom(3_000_000), os.urandom(
    500_000
), b"1\n00:00:01 --> 00:00:02\nhi\n"
PICTURE = b"\xff\xd8\xff pretend photo"


def putio_file(file_id, name, data, parent=0, kind="VIDEO"):
    return {
        "id": file_id,
        "name": name,
        "data": data,
        "parent_id": parent,
        "file_type": kind,
        "size": len(data),
        "created_at": "2026-12-01",
    }


class Services:
    """What the pretend services hold, and what happened to them."""

    def __init__(self):
        self.putio = {f["id"]: f for f in (
            putio_file(1, "My.Film.2020.1080p.mkv", FILM, 9),
            putio_file(2, "My.Film.2020.1080p.en.srt", SUBTITLE, 9, "TEXT"),
            putio_file(9, "Film folder", b"", 0, "FOLDER"),
            putio_file(3, "Cool.Show.S02E03.mkv", EPISODE),
            putio_file(4, "notes.txt", b"x", 0, "TEXT"),
            putio_file(5, "Old.Film.1999.mkv", EPISODE))}
        self.offcloud = {
            "film": ("Pack.Film.2011", [("Pack.Film.2011/Pack.Film.2011.mkv", EPISODE),
                                        ("Pack.Film.2011/readme.txt", b"x"),
                                        ("Pack.Film.2011/sample/a-sample.mkv", b"x")]),
            "season": ("Nice.Show.S01", [("Nice.Show.S01/Nice.Show.S01E01.mkv", EPISODE),
                                         ("Nice.Show.S01/Nice.Show.S01E02.mkv", EPISODE + b"2")]),
            "big": ("Big.Film.2005", [("Big.Film.2005.mkv", EPISODE),
                                      ("bonus.zip", b"small, but somebody may want it")]),
            "evil": ("evil", [("../../../escape.mkv", EPISODE)]),
            "rar": ("rar", [("a.rar", b"x")]),
            "waiting": ("Waiting.mkv", [])}
        self.deleted, self.links, self.calls, self.resumed_at, self.keys_on_files = [], [], [], [], []
        self.scans = self.redirected = 0
        self.cut_once = self.refuse_delete = self.redirect = False
        self.down = False  # every cloud request gets a 503
        self.coming = None  # what Offcloud has as soon as it got a link
        # Offcloud item -> (HTTP status of its contents, fields added to its history entry)
        self.not_listed = {}
        self.without_link = set()  # Offcloud paths that come without a download link
        # Put.io file -> its picture
        self.pictures = {1: PICTURE, 3: b"<script>not a picture</script>"}
        # what the pretend Emby knows, and which posters were asked for
        self.emby_items, self.posters = [], []
        self.emby_keys = []  # (address, key) for every key the pretend Emby received
        self.wrong_size = set()  # Put.io files that claim to be bigger than they are
        self.library = None
        # what the pretend TVmaze lists: name -> [[season, episode, when it was on television]]
        self.shows = {}
        # of the pretend Wikipedia: its pages, and the names that lead to others
        self.pages, self.leads = [], {}
        self.questions, self.busy = [], False  # what it was asked, and whether it needs a pause
        self.watched = {}  # person -> the Emby items they saw
        self.subtitles = {}  # Emby item -> the subtitles it can find
        self.saved_subtitles, self.no_account = [], False
        services = self

        class Handler(FakeHandler):
            world = services
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = "http://127.0.0.1:%d" % self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def note_delete(self, item):
        self.deleted.append((item, len(videos_in(self.library))))


class FakeHandler(BaseHTTPRequestHandler):
    world = None

    def log_message(self, *args):
        pass

    def answer(self, data, code=200):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, data):
        if self.headers.get("Authorization"):
            self.world.keys_on_files.append(self.path)
        wanted, start = self.headers.get("Range"), 0
        if wanted:
            start = int(wanted[6:-1])
            self.world.resumed_at.append(start)
            if start >= len(data):
                self.send_response(416)
                self.send_header("Content-Length", "0")
                return self.end_headers()
        self.send_response(206 if wanted else 200)
        if wanted:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, len(data) - 1, len(data)))
        self.send_header("Content-Length", str(len(data) - start))
        self.end_headers()
        if self.world.cut_once:
            self.world.cut_once = False
            self.wfile.write(data[:len(data) // 3])
            self.wfile.flush()
            self.connection.close()
        else:
            self.wfile.write(data[start:])

    def putio_info(self, f):
        return {
            "id": f["id"],
            "name": f["name"],
            "parent_id": f["parent_id"],
            "file_type": f["file_type"],
            "created_at": f["created_at"],
            "screenshot": self.world.url + "/picture/%d" % f["id"] if f[
                "id"
            ] in self.world.pictures else None,
            "size": f["size"] + (4 if f["id"] in self.world.wrong_size else 0),
        }

    def do_GET(self):
        w, path = self.world, self.path.split("?")[0]
        if path.startswith("/picture/"):
            return self.send_file(
                PICTURE if path.startswith("/picture/show") else w.pictures[int(path.split("/")[2])]
            )
        if path.startswith("/file/putio/"):
            return self.send_file(w.putio[int(path.split("/")[3])]["data"])
        if path.startswith("/file/offcloud/"):
            _, _, _, item, number = path.split("/")
            return self.send_file(w.offcloud[item][1][int(number)][1])
        if path == "/tv/search/shows":
            return self.answer(
                [
                    {
                        "show": {
                            "id": i,
                            "name": name,
                            "premiered": "2019-01-01",
                            "image": {"medium": w.url + "/picture/show"},
                        }
                    }
                    for i, name in enumerate(w.shows)
                ]
            )
        if path.startswith("/tv/shows/"):
            return self.answer(
                [
                    {"season": s, "number": e, "airstamp": day + "T20:00:00+00:00"}
                    for s, e, day in list(w.shows.values())[int(path.split("/")[3])]
                ]
            )
        if path == "/wikipedia":
            asked = dict(urllib.parse.parse_qsl(self.path.partition("?")[2]))
            if "gsrsearch" in asked:  # its search finds any page that shares a word
                words = {word[:3].lower() for word in asked["gsrsearch"].split()}
                return self.answer(
                    {
                        "query": {
                            "pages": {
                                str(i): dict(page, index=i)
                                for i, page in enumerate(w.pages)
                                if words & {word[:3].lower() for word in page["title"].split()}
                            }
                        }
                    }
                )
            names = asked["titles"].split("|")
            w.questions.append(names)
            if w.busy:
                return self.answer({}, 429)
            return self.answer(
                {
                    "query": {
                        "redirects": [
                            {"from": a, "to": b} for a, b in w.leads.items() if a in names
                        ],
                        "pages": {
                            str(i): page
                            for i, page in enumerate(w.pages)
                            if page["title"] in names + list(w.leads.values())
                        },
                    }
                }
            )
        if path == "/emby/Users":
            return self.answer([{"Id": name.lower(), "Name": name} for name in w.watched])
        if path.startswith("/emby/Users/"):
            seen = next(
                items for name, items in w.watched.items() if name.lower() == path.split("/")[3]
            )
            return self.answer({"Items": [item for item in w.emby_items if item["Id"] in seen]})
        if "/RemoteSearch/Subtitles/" in path:
            return self.answer(
                w.subtitles.get(path.split("/")[3], []) if path.endswith("/eng") else []
            )
        if path == "/emby/Items":
            wanted = dict(urllib.parse.parse_qsl(self.path.partition("?")[2])).get("Ids")
            return self.answer(
                {
                    "Items": [
                        item
                        for item in w.emby_items
                        if not wanted or item["Id"] in wanted.split(",")
                    ]
                }
            )
        if path.startswith("/emby/Items/") and path.endswith("/Images/Primary"):
            w.posters.append(path.split("/")[3])
            return self.send_file(PICTURE)
        if path == "/elsewhere":
            w.redirected += 1
            return self.answer({})
        if path == "/emby/System/Info":
            w.emby_keys.append((self.headers.get("Host"), self.headers.get("X-Emby-Token")))
            return self.answer(
                {"Id": "server1"}, 200 if self.headers.get("X-Emby-Token") == "emby-key" else 401
            )
        w.calls.append(path)
        if w.down:
            return self.answer({"error": "down"}, 503)
        if w.redirect:
            self.send_response(302)
            self.send_header("Location", w.url + "/elsewhere")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        if self.headers.get("Authorization") != "Bearer " + path.split("/")[1] + "-key":
            return self.answer({"error": "NOAUTH"}, 401)
        (self.putio if path.startswith("/putio/") else self.offcloud)(path)

    def putio(self, path):
        w = self.world
        if path == "/putio/account/info":
            return self.answer({"info": {}})
        if path == "/putio/files/list":
            return self.answer(
                {
                    "files": [self.putio_info(f) for f in list(w.putio.values())[:4]],
                    "cursor": "more",
                }
            )
        file_id, wants_url = re.match(r"/putio/files/(\d+)(/url)?$", path).groups()
        f = w.putio.get(int(file_id))
        if not f:
            return self.answer({"error_message": "File not found"}, 404)
        self.answer(
            {"url": w.url + "/file/putio/" + file_id} if wants_url else {"file": self.putio_info(f)}
        )

    def offcloud(self, path):
        w, item = self.world, path.rsplit("/", 1)[-1]
        if path == "/offcloud/cloud/history":
            return self.answer(
                [
                    dict(
                        {
                            "requestId": i,
                            "fileName": name,
                            "createdOn": "2026-11-01",
                            "status": "downloaded" if files else "downloading",
                        },
                        **w.not_listed.get(i, (0, {}))[1]
                    )
                    for i, (name, files) in w.offcloud.items()
                ]
            )
        if "/explore/" in path:
            if item in w.not_listed:
                return self.answer({"error": "cannot list"}, w.not_listed[item][0])
            link = w.url + "/file/offcloud/" + item + "/%d"
            return self.answer({"files": [
                {"path": name, "size": len(data), "url": "" if name in w.without_link else link % n}
                for n, (name, data) in enumerate(w.offcloud[item][1])]})
        if w.refuse_delete:
            return self.answer({"error": "busy"}, 500)
        w.note_delete(item)
        del w.offcloud[item]
        self.answer({"success": True})

    def do_POST(self):
        w, raw = self.world, self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path == "/emby/Library/Refresh":
            w.scans += 1
            self.send_response(204)
            return self.end_headers()
        if "/RemoteSearch/Subtitles/" in self.path:
            if w.no_account:
                return self.answer({}, 500)
            w.saved_subtitles.append(
                (self.path.split("/")[3], urllib.parse.unquote(self.path.rpartition("/")[2]))
            )
            return self.answer({})
        if self.path == "/offcloud/cloud":
            w.links.append(("offcloud", json.loads(raw)["url"]))
            if isinstance(w.coming, str):
                return self.answer({"error": w.coming})
            if w.coming:
                w.offcloud["new"] = w.coming
            return self.answer({"requestId": "new", "status": "created"})
        if self.path == "/offcloud/cloud/status":
            return self.answer(
                {
                    "status": {
                        "status": "downloading",
                        "amount": 40,
                        "fileSize": 100,
                        "downloadingSpeed": 7,
                    }
                }
            )
        form = dict(urllib.parse.parse_qsl(raw.decode()))
        if self.path == "/putio/files/list/continue":
            return self.answer(
                {"files": [self.putio_info(f) for f in list(w.putio.values())[4:]], "cursor": None}
            )
        if self.path == "/putio/transfers/add":
            w.links.append(("putio", form["url"]))
            return self.answer({})
        if w.refuse_delete:
            return self.answer({"error_message": "locked"}, 400)
        if int(form["file_ids"]) not in w.putio:
            return self.answer({"error_message": "File not found"}, 404)
        w.note_delete(form["file_ids"])
        del w.putio[int(form["file_ids"])]
        self.answer({"skipped": 0})


def videos_in(library):
    return [
        os.path.relpath(os.path.join(folder, name), library)
        for folder, _, names in os.walk(library)
        for name in names
        if not name.endswith(".part")
    ]


class AppTest(unittest.TestCase):
    """Starts a fresh app, with an empty library, for every test."""

    def setUp(self):
        self.services = Services()
        self.temp = tempfile.TemporaryDirectory()
        self.library, self.state = os.path.join(
            self.temp.name, "library"
        ), os.path.join(self.temp.name, "state")
        os.mkdir(self.library)
        os.mkdir(self.state)
        # an Umbrel's folders; the Mac's own are tested in test_folders
        with open(os.path.join(self.state, "config.json"), "w") as f:
            json.dump(
                {
                    "folders": {"movie": "Movies", "tv": "TV", "music": "Music", "other": "Other"},
                    "layout": 2,
                },
                f,
            )
        self.services.library = self.library
        self.app = None
        self.start()

    def tearDown(self):
        self.stop()
        self.services.server.shutdown()
        self.services.server.server_close()
        self.temp.cleanup()

    def start(self, **settings):
        if self.app and self.app.poll() is None:
            self.stop()
        with ThreadingHTTPServer(("127.0.0.1", 0), BaseHTTPRequestHandler) as free:
            port = free.server_port
        self.url = "http://127.0.0.1:%d" % port
        env = dict(
            os.environ,
            STATE_DIR=self.state,
            LIBRARY_DIR=self.library,
            PORT=str(port),
            RETRY_SECONDS="0",
            PUTIO_API=self.services.url + "/putio",
            OFFCLOUD_API=self.services.url + "/offcloud",
            ALLOW_HTTP="1",
            ALLOW_SAME_DISK="1",
            NOTIFY_COMMAND="",
            TVMAZE_API=self.services.url + "/tv",
            TVMAZE_PAUSE_SECONDS="0",
            SUBTITLE_SECONDS="0.1",
            TASTE_SECONDS="600",
            WIKIPEDIA_API=self.services.url + "/wikipedia",
            WIKIDATA_API=self.services.url + "/wikidata",
            READY_SECONDS="0.1",
            READY_PATIENCE_SECONDS="1",
            UPDATES_URL=self.services.url + "/releases/latest",
        )
        env.update(settings)
        self.app = subprocess.Popen([sys.executable, "-B", os.path.join(APP, "main.py")], env=env,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.until(self.is_up)

    def stop(self):
        self.app.terminate()
        self.app.wait()

    def is_up(self):
        try:
            return self.get("/api/status")
        except OSError:
            return None

    def get(self, path):
        with urllib.request.urlopen(self.url + path) as response:
            return json.load(response)

    def post(self, path, body, headers=None):
        """(HTTP status, answer)"""
        request = urllib.request.Request(self.url + path, json.dumps(body).encode(),
                                         {"X-Reelhaul": "1"} if headers is None else headers)
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.load(error)

    def until(self, ready, seconds=15):
        end = time.time() + seconds
        while time.time() < end:
            result = ready()
            if result:
                return result
            time.sleep(.05)
        self.fail("Waited too long")

    def connect(self, *services):
        for service in services or ("putio", "offcloud", "emby"):
            body = {"service": service, "key": service + "-key", "url": self.services.url}
            code, answer = self.post("/api/connect", body)
            self.assertEqual(code, 200, answer)

    def files(self):
        return {f["key"]: f for f in self.get("/api/files")["files"]}

    def finished(self, job_id):
        job = next(j for j in self.get("/api/status")["jobs"] if j["id"] == job_id)
        return job if job["state"] in ("done", "error") else None

    def pull(self, key, delete=False, dest=""):
        """Pull one file and wait for the result."""
        code, answer = self.post(
            "/api/pull", {"items": [{"key": key, "dest": dest}], "delete": delete}
        )
        self.assertEqual(code, 200, answer)
        return self.until(lambda: self.finished(answer["jobs"][0]["id"]))

    def put(self, path, data):
        path = os.path.join(self.library, path)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)

    def read(self, path):
        with open(os.path.join(self.library, path), "rb") as f:
            return f.read()
