import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import catalog, feeds, home, library, net, schedule, share, state, watch  # noqa: E402
from reelhaul.net import Problem  # noqa: E402


class Private(unittest.TestCase):
    """Saved positions and prepared videos go to a folder of the test's own."""

    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.before = state.STATE_DIR, watch.CACHE, library.ROOT, dict(state.config)
        state.STATE_DIR = self.folder
        watch.CACHE = os.path.join(self.folder, "watching")
        library.ROOT = os.path.join(self.folder, "library")
        os.makedirs(os.path.join(library.ROOT, "Movies", "Some Film (2011)"))

    def tearDown(self):
        state.STATE_DIR, watch.CACHE, library.ROOT, config = self.before
        state.config.clear()
        state.config.update(config)
        shutil.rmtree(self.folder)


class Watching(Private):
    def test_only_the_parts_of_a_prepared_video_are_served(self):
        number = "0123456789abcdef"
        os.makedirs(os.path.join(watch.CACHE, number))
        with open(os.path.join(watch.CACHE, number, "index.m3u8"), "w") as f:
            f.write("#EXTM3U")
        self.assertEqual(watch.file(number, "index.m3u8"), (b"#EXTM3U", "application/vnd.apple.mpegurl"))
        for number, name in ((number, "../config.json"), (number, "texts.json"), ("../../etc", "index.m3u8"), ("0123", "index.m3u8"),
                             (number, "part1.m4s"), (number, "index.m3u8/..")):
            self.assertIsNone(watch.file(number, name))

    def test_only_a_video_in_the_library_can_be_played(self):
        catalog._local[:] = [{"file": "Movies/Some Film (2011)/Some.Film.2011.mkv", "title": "Some Film"}]
        open(os.path.join(library.ROOT, "Movies", "Some Film (2011)", "Some.Film.2011.mkv"), "w").close()
        self.assertTrue(watch._video("local:Movies/Some Film (2011)/Some.Film.2011.mkv").endswith("Some.Film.2011.mkv"))
        for key in ("putio:1", "local:../secret.mkv", "local:Movies/Other.mkv", "/etc/passwd", None, 5):
            with self.assertRaises(Problem):
                watch._video(key)
        catalog._local[:] = [{"file": "../outside.mkv", "title": "Outside"}]
        open(os.path.join(self.folder, "outside.mkv"), "w").close()
        with self.assertRaises(Problem):
            watch._video("local:../outside.mkv")
        catalog._local.clear()

    def test_a_film_goes_on_where_it_stopped_and_counts_as_watched_at_the_end(self):
        key = "local:Movies/Some Film (2011)/Some.Film.2011.mkv"
        watch.note(key, 10, 6000)
        self.assertEqual(watch._position(key), 0)  # the first seconds are not worth remembering
        watch.note(key, 1234.5, 6000)
        self.assertEqual(watch._position(key), 1234)
        self.assertFalse(watch.seen(key))
        watch.note(key, 5900, 6000)
        self.assertEqual(watch._position(key), 0)
        self.assertTrue(watch.seen(key))
        with self.assertRaises(Problem):
            watch.note(key, "soon", 6000)

    def test_a_subtitle_beside_the_film_becomes_web_text(self):
        source = os.path.join(self.folder, "Some.Film.2011.en.srt")
        with open(source, "wb") as f:
            f.write(b"1\r\n00:00:01,500 --> 00:00:03,000\r\nHello \xe9t\xe9\r\n")
        out = os.path.join(self.folder, "text0.vtt")
        watch._make_vtt("", {"from": source}, out)
        with open(out, encoding="utf-8") as f:
            self.assertEqual(f.read(), "WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nHello été\n")

    def test_the_sound_in_the_users_language_comes_first(self):
        state.config["subtitles"] = ["de"]
        found = {"audio": [{"index": 1, "language": "en"}, {"index": 2, "language": "de"}]}
        self.assertEqual(watch._audio(found)["index"], 2)
        state.config["subtitles"] = []
        self.assertEqual(watch._audio(found)["index"], 1)
        self.assertIsNone(watch._audio({"audio": []}))

    @unittest.skipUnless(watch.ready(), "needs ffmpeg")
    def test_a_real_video_is_read(self):
        with self.assertRaises(Problem):
            watch._inspect(os.path.join(self.folder, "nothing.mkv"))


class Sharing(Private):
    @classmethod
    def setUpClass(cls):
        from reelhaul.web import Server
        cls.server = Server(("127.0.0.1", 0), share.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = "http://127.0.0.1:%d" % cls.server.server_port

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def ask(self, path, body=None):
        request = urllib.request.Request(self.url + path, data=json.dumps(body).encode() if body is not None else None,
                                         headers={"X-Reelhaul": "1"} if body is not None else {})
        try:
            with urllib.request.urlopen(request) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def test_a_tv_sees_the_films_and_nothing_else(self):
        self.assertEqual(self.ask("/")[0], 200)
        self.assertEqual(self.ask("/js/tv.js")[0], 200)
        for path in ("/index.html", "/js/settings.js", "/api/files?all=1x", "/../reelhaul/state.py", "/api/status?x"):
            if not path.startswith("/api/files") and not path.startswith("/api/status"):
                self.assertEqual(self.ask(path)[0], 404, path)
        status = json.loads(self.ask("/api/status")[1])
        self.assertEqual(set(status), {"player", "subtitles", "tv"})
        for action in ("/api/connect", "/api/delete", "/api/options", "/api/share", "/api/feed", "/api/add"):
            self.assertEqual(self.ask(action, {})[0], 404, action)

    def test_only_movies_and_shows_are_listed_and_a_weaker_copy_is_left_out(self):
        catalog._local[:] = [
            {"file": "Movies/A (2011)/A.mkv", "title": "A", "kind": "movie", "year": "2011", "season": 0, "episode": 0, "extra": "", "name": "A.mkv"},
            {"file": "Movies/A (2011)/A.720p.mkv", "title": "A", "kind": "movie", "year": "2011", "season": 0, "episode": 0, "extra": "", "name": "A.720p.mkv", "worse": True},
            {"file": "Music/Song.mp3", "title": "Song", "kind": "music", "name": "Song.mp3"},
            {"file": "TV/B/B.S01E01.mkv", "title": "B", "kind": "tv", "season": 1, "episode": 1, "extra": "", "name": "B.S01E01.mkv"}]
        files = json.loads(self.ask("/api/files")[1])["files"]
        self.assertEqual([(file["title"], file["kind"]) for file in files], [("A", "movie"), ("B", "tv")])
        catalog._local.clear()

    def test_a_tv_needs_the_header_to_play(self):
        request = urllib.request.Request(self.url + "/api/watch", data=b"{}")
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request)
        self.assertEqual(caught.exception.code, 403)


class Feed(BaseHTTPRequestHandler):
    body = b""

    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", str(len(Feed.body)))
        self.end_headers()
        self.wfile.write(Feed.body)


def rss(*items):
    return ("<?xml version='1.0'?><rss><channel><title>Shows</title>%s</channel></rss>" % "".join(
        "<item><title>%s</title><link>magnet:?xt=urn:btih:%s</link></item>" % item for item in items)).encode()


class Feeds(Private):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Feed)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = "http://127.0.0.1:%d/feed.xml" % cls.server.server_port
        cls.allowed, net.ALLOW_HTTP = net.ALLOW_HTTP, True

    @classmethod
    def tearDownClass(cls):
        net.ALLOW_HTTP = cls.allowed
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        super().setUp()
        self.added, self.plain = [], home.add
        home.add = lambda link, kind="", tried=(): self.added.append((link, kind))

    def tearDown(self):
        home.add = self.plain
        super().tearDown()

    def test_only_what_appears_after_pasting_downloads(self):
        Feed.body = rss(("Some Show S01E01 1080p", "1" * 40))
        feeds.choose(self.url)
        feeds.look()
        self.assertEqual(self.added, [])  # the old ones stay where they are
        Feed.body = rss(("Some Show S01E02 1080p", "2" * 40), ("Some Show S01E01 1080p", "1" * 40))
        feeds.look()
        feeds.look()
        self.assertEqual(self.added, [("magnet:?xt=urn:btih:" + "2" * 40, "tv")])
        self.assertEqual(feeds.for_page()["problem"], "")

    def test_a_page_that_is_no_feed_is_refused(self):
        for body in (b"<html><body>Hello</body></html>", b"not xml at all",
                     b"<?xml version='1.0'?><!DOCTYPE x [<!ENTITY a 'aaaa'>]><rss>&a;</rss>"):
            Feed.body = body
            with self.assertRaises(Problem):
                feeds.choose(self.url)
        self.assertEqual(state.config["feed"], "")
        with self.assertRaises(Problem):
            feeds.choose("ftp://example.com/feed")

    def test_removing_the_feed_stops_it(self):
        Feed.body = rss(("Some Show S01E01", "1" * 40))
        feeds.choose(self.url)
        feeds.choose("")
        Feed.body = rss(("Some Show S01E02", "2" * 40))
        feeds.look()
        self.assertEqual(self.added, [])


class OwnChoices(Private):
    def test_a_title_has_its_own_quality_and_place(self):
        state.config.update(putio_key="", offcloud_key="key")
        self.assertEqual(schedule._choices("720p", "offcloud"), {"quality": "720p", "to": "offcloud"})
        self.assertEqual(schedule._choices(None, "here"), {"quality": "", "to": ""})
        for quality, to in (("4K", None), (None, "putio"), (None, "dropbox")):
            with self.assertRaises(Problem):
                schedule._choices(quality, to)

    def test_its_own_quality_wins_over_the_one_in_settings(self):
        state.config["quality"] = "1080p"
        versions = [{"id": 1, "quality": "2160p", "filmed": False}, {"id": 2, "quality": "720p", "filmed": False}]
        self.assertEqual(schedule._good(versions)["id"], 1)
        self.assertEqual(schedule._good(versions, quality="720p")["id"], 2)


if __name__ == "__main__":
    unittest.main()
