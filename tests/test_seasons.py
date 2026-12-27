"""Shows by season, films that are not out yet, Open Subtitles, the Overview extras and the TV
page's link.
"""
import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from fakes import APP, AppTest

sys.path.insert(0, APP)
from reelhaul import catalog, net, opensubs, shelf, state  # noqa: E402
from reelhaul.net import Problem  # noqa: E402


class Shows(AppTest):
    def setUp(self):
        super().setUp()
        self.services.shows = {
            "Some Show": [[1, 1, "2020-01-01"], [1, 2, "2020-01-08"], [2, 1, "2099-03-14"]]
        }

    def test_a_show_has_its_seasons_and_what_is_coming(self):
        code, answer = self.post("/api/show", {"title": "Some Show"})
        self.assertEqual(code, 200)
        show = answer["result"]
        self.assertEqual(
            [
                (season["season"], len(season["episodes"]), season["out"])
                for season in show["seasons"]
            ],
            [(1, 2, 2), (2, 1, 0)],
        )
        self.assertGreater(show["next"], time.time())
        self.assertFalse(show["following"])

    def test_episodes_are_scheduled_in_the_chosen_quality(self):
        self.post("/api/sources/choose", {"sources": ["s1"]})
        if not self.get("/api/status")["search"]["sources"]:
            self.skipTest("no search sources in this test world")
        code, _ = self.post(
            "/api/schedule/episodes",
            {"title": "Some Show", "episodes": [[1, 2]], "quality": "720p"},
        )
        self.assertEqual(code, 200)
        wish = self.get("/api/status")["schedule"][0]
        self.assertEqual((wish["only"], wish["quality"]), ([[1, 2]], "720p"))

    def test_a_watchlist_needs_sources_and_skips_nonsense(self):
        code, answer = self.post(
            "/api/watchlist", {"items": [{"title": "Some Film", "year": "2011"}]}
        )
        self.assertEqual(code, 400)
        self.assertIn("sources", answer["error"])
        self.assertEqual(self.post("/api/watchlist", {"items": "x"})[0], 400)

    def test_the_open_subtitles_password_never_leaves(self):
        state_file = os.path.join(self.state, "config.json")
        self.stop()
        with open(state_file) as f:
            saved = json.load(f)
        saved["opensubtitles"] = {
            "key": "os-key", "username": "someone", "password": "secret-words"
        }
        with open(state_file, "w") as f:
            json.dump(saved, f)
        self.start()
        status = self.get("/api/status")
        self.assertEqual(
            status["opensubtitles"], {"set": True, "username": "someone", "left": None}
        )
        self.assertNotIn("secret-words", json.dumps(status))
        self.assertNotIn("os-key", json.dumps(status))

    def test_one_connection_carries_many_requests(self):
        host, port = self.url[7:].split(":")
        connection = http.client.HTTPConnection(host, int(port), timeout=10)
        for path in ("/api/status", "/style.css", "/api/files"):
            connection.request("GET", path)
            answer = connection.getresponse()
            self.assertEqual(answer.status, 200)
            answer.read()
        # refused: no header, so the connection closes
        connection.request("POST", "/api/refresh", body=b"{}")
        answer = connection.getresponse()
        self.assertEqual(answer.status, 403)
        answer.read()
        connection.close()

    def test_the_overview_extras_answer(self):
        code, answer = self.post("/api/shelf", {})
        self.assertEqual(code, 200)
        self.assertEqual(
            set(answer["result"]),
            {"continuing", "places", "seen", "list", "space", "copies", "sets"},
        )
        self.assertEqual(self.post("/api/calendar", {})[0], 200)


class Calendar(unittest.TestCase):
    def test_a_season_on_one_day_is_one_line(self):
        days = [
            {
                "date": 10,
                "title": "A",
                "kind": "tv",
                "what": "Season 3, Episode %d" % n,
                "followed": True,
            }
            for n in (1, 2, 3)
        ]
        days.append(
            {
                "date": 10,
                "title": "A",
                "kind": "tv",
                "what": "Season 4, Episode 1",
                "followed": True,
            }
        )
        self.assertEqual(
            [day["what"] for day in shelf._together(days)],
            ["Season 3, Episodes 1 to 3", "Season 4, Episode 1"],
        )


class OpenSubtitles(unittest.TestCase):
    """Against a pretend Open Subtitles: sign in, search, and the file lands beside the video."""

    def setUp(self):
        self.asked = []
        world = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def answer(self, body, code=200):
                data = body if isinstance(body, bytes) else json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                world.asked.append(
                    (
                        "GET",
                        self.path,
                        self.headers.get("Api-Key"),
                        self.headers.get("Authorization"),
                    )
                )
                if self.path.startswith("/api/v1/subtitles?"):
                    return self.answer(
                        {
                            "data": [
                                {
                                    "attributes": {
                                        "language": "en",
                                        "download_count": 5,
                                        "files": [{"file_id": 1}],
                                    }
                                },
                                {
                                    "attributes": {
                                        "language": "en",
                                        "download_count": 1,
                                        "moviehash_match": True,
                                        "files": [{"file_id": 2}],
                                    }
                                },
                            ]
                        }
                    )
                if self.path == "/file.srt":
                    return self.answer(b"1\n00:00:01,000 --> 00:00:02,000\nHello\n")
                self.answer({}, 404)

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                world.asked.append(("POST", self.path, self.headers.get("Api-Key"), body))
                if self.path == "/api/v1/login":
                    if body["password"] != "right":
                        return self.answer({"message": "no"}, 401)
                    return self.answer({"token": "t", "user": {"remaining_downloads": 20}})
                if self.path == "/api/v1/download":
                    return self.answer({"link": world.url + "/file.srt", "remaining": 19})
                self.answer({}, 404)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = "http://127.0.0.1:%d" % self.server.server_port
        self.before = opensubs.API, state.STATE_DIR, dict(state.config), net.ALLOW_HTTP
        opensubs.API = self.url + "/api/v1"
        net.ALLOW_HTTP = True
        self.folder = tempfile.mkdtemp()
        state.STATE_DIR = self.folder
        opensubs._session.update(token="", at=0, base="")

    def tearDown(self):
        opensubs.API, state.STATE_DIR = self.before[:2]
        net.ALLOW_HTTP = self.before[3]
        state.config.clear()
        state.config.update(self.before[2])
        self.server.shutdown()
        self.server.server_close()

    def test_a_wrong_password_is_not_kept(self):
        with self.assertRaises(Problem):
            opensubs.connect("k", "me", "wrong")
        self.assertFalse(opensubs.ready())

    def test_subtitles_made_for_the_file_win_and_land_beside_it(self):
        opensubs.connect("k", "me", "right")
        self.assertTrue(opensubs.ready())
        video = os.path.join(self.folder, "Some.Film.2011.mkv")
        with open(video, "wb") as f:
            f.write(os.urandom(200_000))
        row = {"name": "Some.Film.2011.mkv", "title": "Some Film", "year": "2011", "kind": "movie"}
        self.assertTrue(opensubs.fetch(row, "en", video))
        with open(os.path.join(self.folder, "Some.Film.2011.en.srt")) as f:
            self.assertIn("Hello", f.read())
        search = next(
            path for method, path, *_ in self.asked if path.startswith("/api/v1/subtitles?")
        )
        asked = urllib.parse.parse_qs(search.split("?", 1)[1])
        # Open Subtitles wants them in order
        self.assertEqual(list(urllib.parse.parse_qs(search.split("?", 1)[1])), sorted(asked))
        self.assertEqual(asked["query"], ["some film"])
        download = next(
            body for method, path, key, body in self.asked if path == "/api/v1/download"
        )
        self.assertEqual(download, {"file_id": 2})
        self.assertFalse(
            [each for each in self.asked if each[1] == "/file.srt" and each[2]],
            "the key went to a file link",
        )


class Continuing(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.before = state.STATE_DIR, list(catalog._local)
        state.STATE_DIR = self.folder

    def tearDown(self):
        state.STATE_DIR = self.before[0]
        catalog._local[:] = self.before[1]

    def test_half_watched_first_then_the_next_episode(self):
        def row(file, title, kind, season=0, episode=0):
            return {
                "file": file,
                "title": title,
                "kind": kind,
                "year": "",
                "season": season,
                "episode": episode,
                "extra": "",
                "name": file,
            }
        catalog._local[:] = [
            row("A.mkv", "A", "movie"),
            row("S/B.S01E01.mkv", "B", "tv", 1, 1),
            row("S/B.S01E02.mkv", "B", "tv", 1, 2),
        ]
        state.save(
            "watching.json",
            {
                "local:A.mkv": [600, 6000, time.time()],
                "_seen": {"local:S/B.S01E01.mkv": time.time() - 60},
            },
        )
        found = shelf.continuing()
        self.assertEqual(
            [(each["title"], each.get("next", False)) for each in found],
            [("A", False), ("B", True)],
        )
        self.assertEqual(found[1]["episode"], 2)

    def test_a_half_watched_episode_stays_when_somebody_else_sees_the_last_one(self):
        row = {"title": "Some Show", "kind": "tv", "season": 1, "year": "", "extra": "", "size": 1}
        with mock.patch.object(catalog, "by_key", lambda: {
                str(i): dict(row, episode=i, file=str(i), name=str(i)) for i in range(1, 5)}):
            state.save("watching.json", {"2": [1500, 3000, 10], "_seen": {"4": 20}})
            self.assertEqual(
                [(each["episode"], each["at"]) for each in shelf.continuing()], [(2, 1500)])

    def test_one_card_for_a_title_and_it_is_the_newest(self):
        def row(file, title, kind, season=0, episode=0):
            return {
                "file": file, "title": title, "kind": kind, "year": "", "season": season,
                "episode": episode, "extra": "", "name": file
            }
        now = time.time()
        catalog._local[:] = (
            [row("B%d.mkv" % n, "B", "tv", 1, n) for n in range(1, 8)]
            + [row("C%d.mkv" % n, "C", "tv", 1, n) for n in range(1, 4)]
            + [row("A.mkv", "A", "movie"), row("A.cut.mkv", "A", "movie")]
        )
        state.save(
            "watching.json",
            {
                "local:B2.mkv": [600, 2400, now - 900],
                "local:C1.mkv": [100, 2400, now - 800],
                "local:C2.mkv": [200, 2400, now - 700],
                "local:A.mkv": [300, 6000, now - 600],
                "local:A.cut.mkv": [400, 6000, now - 500],
                "_seen": {"local:B%d.mkv" % n: now - 100 + n for n in (3, 4, 5)},
            },
        )
        self.assertEqual(
            [(each["title"], each["episode"], each["at"]) for each in shelf.continuing()],
            [("B", 6, 0), ("A", 0, 400), ("C", 2, 200)],
        )

    def test_let_go_until_somebody_watches_it_again(self):
        """It leaves the unfinished ones, its place stays, and a show from long ago is still there.
        """
        def row(file, title, kind, season=0, episode=0):
            return {
                "file": file,
                "title": title,
                "kind": kind,
                "year": "",
                "season": season,
                "episode": episode,
                "extra": "",
                "name": file,
            }
        catalog._local[:] = [
            row("A.mkv", "A", "movie"),
            row("S/B.S01E01.mkv", "B", "tv", 1, 1),
            row("S/B.S01E02.mkv", "B", "tv", 1, 2),
        ]
        places = {
            "local:A.mkv": [600, 6000, time.time() - 9],
            "_seen": {"local:S/B.S01E01.mkv": time.time() - 200 * 86400},
        }
        state.save("watching.json", places)
        names = lambda: [each["title"] for each in shelf.continuing()]
        self.assertEqual(names(), ["A", "B"])
        shelf.let_go("movie:A", True)
        shelf.let_go("tv:B", True)
        self.assertEqual(names(), [])
        self.assertEqual(state.load("watching.json")["local:A.mkv"][0], 600)
        shelf.let_go("tv:B", False)
        self.assertEqual(names(), ["B"])
        state.save("watching.json", {**places, "local:A.mkv": [700, 6000, time.time() + 5]})
        self.assertEqual(names(), ["A", "B"])
        for wrong in (None, "A", "other:A", "movie:" + "x" * 400):
            with self.assertRaises(net.Problem):
                shelf.let_go(wrong, True)
        with self.assertRaises(net.Problem):
            shelf.let_go("movie:A", "yes")


if __name__ == "__main__":
    unittest.main()
