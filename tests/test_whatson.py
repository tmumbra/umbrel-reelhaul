"""What is on, against a pretend TMDB."""
import json
import os
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fakes import AppTest

KEY = "k" * 32
JPEG = b"\xff\xd8\xff" + b"0" * 50


def film(number, title, date="2026-05-01", kind="movie", **more):
    names = ("title", "release_date") if kind == "movie" else ("name", "first_air_date")
    return dict(
        {
            "id": number,
            names[0]: title,
            names[1]: date,
            "overview": "A story.",
            "poster_path": "/p%d.jpg" % number,
            "backdrop_path": "/w%d.jpg" % number,
            "vote_average": 7,
            "popularity": 50,
            "media_type": kind,
        },
        **more
    )


class Tmdb:
    def __init__(self):
        self.lists, self.asked, self.broken = {}, [], False
        tmdb = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                tmdb.asked.append(self.path)
                place = urllib.parse.urlparse(self.path)
                asked = dict(urllib.parse.parse_qsl(place.query))
                code, data = 200, {
                    "results": tmdb.lists.get(place.path, [])
                    if asked.get("page", "1") == "1"
                    else []
                }
                if place.path.startswith("/t/p/"):
                    return self.out(200, JPEG)
                if (
                    asked.get("api_key") != KEY
                    and self.headers.get("Authorization") != "Bearer " + KEY * 2
                ):
                    code = 401
                elif tmdb.broken:
                    code = 500
                elif "with_watch_providers" in asked:
                    data = {
                        "results": tmdb.lists.get(asked["with_watch_providers"], [])
                        if "movie" in place.path
                        else []
                    }
                elif place.path.startswith("/movie/") and place.path != "/movie/now_playing":
                    data = {
                        "genres": [{"name": "Drama"}],
                        "runtime": 101,
                        "overview": "The long story.",
                        "recommendations": {"results": [film(90, "Like It")]},
                    }
                self.out(code, json.dumps(data).encode())

            def out(self, code, data):
                self.send_response(code)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = "http://127.0.0.1:%d" % self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


class WhatsOn(AppTest):
    def setUp(self):
        self.tmdb = Tmdb()
        super().setUp()

    def tearDown(self):
        super().tearDown()
        self.tmdb.server.shutdown()
        self.tmdb.server.server_close()

    def start(self, **settings):
        super().start(
            TMDB_API=self.tmdb.url,
            TMDB_PICTURES=self.tmdb.url + "/t/p/",
            PAGEVIEWS_API=self.tmdb.url + "/read/",
            **settings
        )

    def page(self):
        code, answer = self.post("/api/whatson", {})
        self.assertEqual(code, 200, answer)
        return answer["result"]

    def connect(self, key=KEY):
        return self.post("/api/whatson/connect", {"key": key, "region": "US"})

    def titles(self, page):
        return [
            each["title"]
            for films in list(page["rows"].values()) + [[page["pick"]] if page["pick"] else []]
            for each in films
        ]

    def test_a_wrong_key_is_not_kept_and_never_shown(self):
        code, answer = self.connect("wrong-key-wrong-key-wrong")
        self.assertEqual((code, answer["error"]), (400, "TMDB did not accept the key"))
        self.assertFalse(self.get("/api/status")["tmdb"])
        self.assertEqual(self.connect()[0], 200)
        self.assertTrue(self.get("/api/status")["tmdb"])
        self.assertNotIn(KEY, json.dumps(self.get("/api/status")) + json.dumps(self.page()))

    def test_the_long_key_works_too(self):
        self.assertEqual(self.connect(KEY * 2)[0], 200)
        self.assertFalse(any(KEY in path for path in self.tmdb.asked))  # it travels in the header

    def test_no_title_is_in_two_rows(self):
        both = [film(1, "One"), film(2, "Two"), film(3, "Three", vote_average=9)]
        self.tmdb.lists = {
            "/movie/now_playing": both,
            "/trending/all/week": both + [film(4, "Four"), film(4, "Four")],
            "/discover/movie": both + [film(5, "Five")],
            "8": [film(2, "Two"), film(6, "Six")],
        }
        self.connect()
        page = self.page()
        titles = self.titles(page)
        self.assertEqual(page["pick"]["title"], "Three")
        self.assertEqual(sorted(titles), sorted(set(titles)))
        self.assertEqual([each["title"] for each in page["services"]["Netflix"]], ["Two", "Six"])
        self.assertNotIn("Two", titles)

    def test_not_for_me_stays_away(self):
        self.tmdb.lists = {"/trending/all/week": [film(1, "One"), film(2, "Two")]}
        self.connect()
        self.assertEqual(self.post("/api/whatson/never", {"id": "movie:1", "on": True})[0], 200)
        self.assertEqual(self.titles(self.page()), ["Two"])
        self.start()
        self.assertEqual(self.titles(self.page()), ["Two"])
        self.post("/api/whatson/never", {"id": "movie:1", "on": False})
        self.assertEqual(sorted(self.titles(self.page())), ["One", "Two"])

    def test_what_is_here_is_marked(self):
        os.makedirs(os.path.join(self.library, "Movies", "One (2026)"))
        with open(os.path.join(self.library, "Movies", "One (2026)", "One (2026).mkv"), "wb") as f:
            f.write(b"0" * 100)
        self.tmdb.lists = {
            "/trending/all/week": [film(1, "One"), film(2, "Two"), film(3, "One", "1950-01-01")]
        }
        self.connect()
        self.post("/api/refresh", {"disk": True})
        have = lambda: {
            (each["title"], each["year"]): each["have"] for each in self.page()["rows"]["everybody"]
        }
        self.until(lambda: have().get(("One", "2026")))
        self.assertEqual(
            have(), {("One", "2026"): True, ("Two", "2026"): False, ("One", "1950"): False}
        )

    def test_the_lists_are_asked_once_a_day_and_the_old_ones_stay_when_nobody_answers(self):
        self.tmdb.lists = {"/trending/all/week": [film(1, "One")]}
        self.connect()
        asked = len(self.tmdb.asked)
        self.page(), self.page()
        self.assertEqual(len(self.tmdb.asked), asked)
        self.stop()
        path = os.path.join(self.state, "whatson.json")
        with open(path) as f:
            kept = json.load(f)
        with open(path, "w") as f:
            json.dump(dict(kept, when=kept["when"] - 90000, tried=0), f)
        self.tmdb.broken = True
        self.start()
        self.assertEqual(self.titles(self.page()), ["One"])
        self.until(lambda: len(self.tmdb.asked) > asked)
        time.sleep(.5)
        self.assertEqual(self.titles(self.page()), ["One"])

    def test_one_film_and_its_pictures(self):
        self.tmdb.lists = {"/trending/all/week": [film(1, "One")]}
        self.connect()
        self.page()
        _, answer = self.post("/api/whatson/about", {"id": "movie:1"})
        self.assertEqual(
            (
                answer["result"]["minutes"],
                answer["result"]["story"],
                [each["title"] for each in answer["result"]["like"]],
            ),
            (101, "The long story.", ["Like It"]),
        )
        for _ in range(2):
            with urllib.request.urlopen(
                self.url + "/api/whatson/picture?id=movie:1&what=poster"
            ) as picture:
                self.assertEqual(picture.read(), JPEG)
        self.assertEqual(sum(path.startswith("/t/p/") for path in self.tmdb.asked), 1)
        for wrong in ("id=movie:77&what=poster", "id=movie:1&what=../../x", "what=poster"):
            with self.assertRaises(urllib.error.HTTPError):
                urllib.request.urlopen(self.url + "/api/whatson/picture?" + wrong)


if __name__ == "__main__":
    unittest.main()
