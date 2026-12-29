import json
import os
import re
import shutil
import signal
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from unittest import mock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fakes import APP, PICTURE

sys.path.insert(0, APP)
# noqa: E402
from reelhaul import (
    catalog, feeds, home, library, live, net, paths, pieces, schedule, share, stage, state, taste,
    watch
)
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
        self.assertEqual(
            watch.file(number, "index.m3u8"), (b"#EXTM3U", "application/vnd.apple.mpegurl")
        )
        for number, name in (
            (number, "../config.json"),
            (number, "texts.json"),
            ("../../etc", "index.m3u8"),
            ("0123", "index.m3u8"),
            (number, "part1.m4s"),
            (number, "index.m3u8/.."),
        ):
            self.assertIsNone(watch.file(number, name))

    def test_only_a_video_in_the_library_can_be_played(self):
        catalog._local[:] = [
            {"file": "Movies/Some Film (2011)/Some.Film.2011.mkv", "title": "Some Film"}
        ]
        open(
            os.path.join(library.ROOT, "Movies", "Some Film (2011)", "Some.Film.2011.mkv"), "w"
        ).close()
        self.assertTrue(
            watch._video(
                "local:Movies/Some Film (2011)/Some.Film.2011.mkv"
            ).endswith("Some.Film.2011.mkv")
        )
        for key in (
            "putio:1", "local:../secret.mkv", "local:Movies/Other.mkv", "/etc/passwd", None, 5
        ):
            with self.assertRaises(Problem):
                watch._video(key)
        catalog._local[:] = [{"file": "../outside.mkv", "title": "Outside"}]
        open(os.path.join(self.folder, "outside.mkv"), "w").close()
        with self.assertRaises(Problem):
            watch._video("local:../outside.mkv")
        catalog._local.clear()

    def test_an_app_that_plays_everything_gets_the_file_itself(self):
        name = "Movies/Some Film (2011)/Some.Film.2011.mkv"
        catalog._local[:] = [{"file": name, "title": "Some Film", "kind": "movie"}]
        open(os.path.join(library.ROOT, name), "w").close()
        found = {
            "video": [{"codec": "hevc", "rest": ""}],
            "audio": [],
            "text": [{"codec": "subrip", "language": "en", "index": 2}],
            "duration": 60,
            "chapters": (),
        }
        before = watch.ready, watch._inspect, watch._in_pieces
        watch.ready, watch._inspect, watch._in_pieces = lambda: True, lambda path: found, lambda *a: self.fail(
            "nothing may be made for it"
        )
        try:
            watch.note("local:" + name, 40, 60)
            film = watch.start("local:" + name, whole=True, screen="tv")
            watch.stop(film["id"])
            # from the beginning is from the beginning
            self.assertEqual(watch.start("local:" + name, whole=True, screen="tv", at=0)["at"], 0)
        finally:
            watch.ready, watch._inspect, watch._in_pieces = before
        self.assertTrue(film["direct"])
        self.assertEqual((film["at"], film["texts"]), (40, []))
        self.assertTrue(watch.film(film["id"]).endswith("Some.Film.2011.mkv"))
        self.assertIsNone(watch._open[film["id"]]["process"])
        watch.stop(film["id"])

    def film(self, file="Movies/Some Film (2011)/Some.Film.2011.mkv", **more):
        """A film on the disk, and the name the screens know it by."""
        row = {
            "file": file, "name": os.path.basename(file), "title": "Some Film", "year": "2011",
            "kind": "movie", "season": 0, "episode": 0, "extra": "", "ask": "", "path": [],
            "size": 1
        }
        catalog._local[:] = [dict(row, **more)]
        self.addCleanup(catalog._local.clear)
        return "local:" + file

    def test_a_film_goes_on_where_it_stopped_and_counts_as_watched_at_the_end(self):
        key = self.film()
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

    def test_somebody_says_that_a_film_was_seen_or_was_not(self):
        key = "local:Movies/Some Film (2011)/Some.Film.mkv"
        row = {"key": key, "kind": "movie", "title": "Some Film", "year": "2011"}
        with mock.patch.object(watch, "_row", side_effect={key: row}.get):
            watch.note(key, 1200, 6000)
            watch.mark(key, True)
            self.assertTrue(watch.seen(key))
            watch.mark(key, False)
            self.assertFalse(watch.seen(key))
            self.assertNotIn(key, state.load("watching.json"))
            for wrong in ("local:gone.mkv", None, 7, ["x"]):
                with self.assertRaises(Problem):
                    watch.mark(wrong, True)

    def test_only_what_is_here_has_a_place(self):
        key = self.film()
        watch.note(key, 5900, 6000)
        for wrong in ("_seen", "_who", "local:Gone.mkv", "x" * 60000):
            with self.assertRaises(Problem):
                watch.note(wrong, 99, 100)
        self.assertTrue(watch.seen(key))

    def test_a_film_ends_where_its_last_names_begin(self):
        key = self.film()
        for begin, seconds, seen in ((5280, 5200, False), (3000, 3100, False), (5280, 5300, True)):
            with mock.patch(
                "reelhaul.homework.skip",
                return_value=[{"what": "end", "from": begin, "to": 6000}],
            ):
                watch.note(key, seconds, 6000)
            self.assertEqual(watch.seen(key), seen, (begin, seconds))

    def test_a_short_look_does_not_undo_the_mark(self):
        key = self.film()
        watch.note(key, 5900, 6000)
        watch.note(key, 290, 6000)
        self.assertEqual((watch.seen(key), watch._position(key)), (True, 0))
        watch.note(key, 310, 6000)
        self.assertEqual((watch.seen(key), watch._position(key)), (False, 310))
        watch.note(key, 1190, 1200)
        watch.note(key, 170, 1200)
        self.assertTrue(watch.seen(key))

    def test_a_place_follows_the_film_to_its_new_name(self):
        old = self.film()
        # as an older Reelhaul wrote it
        state.save(
            "watching.json", {old: [1234, 6000, time.time()], "_seen": {"local:Gone.mkv": 3}}
        )
        watch.follow()
        new = self.film("Films/Some.Film.1080p.mkv")
        watch.follow()
        self.assertEqual(watch._position(new), 1234)
        self.assertEqual(watch.places()[1], ["local:Gone.mkv"])
        self.film("Films/Other.mkv", title="Other Film")
        watch.follow()
        self.assertEqual(watch.places()[0], {new: [1234, 6000]})

    def test_a_name_that_learns_the_year_keeps_the_place(self):
        old = self.film("Dune.mkv", title="Dune", year="")
        state.save("watching.json", {old: [4000, 9000, time.time()]})
        watch.follow()
        new = self.film("D/Dune.mkv", title="Dune", year="2021")
        watch.follow()
        self.assertEqual(watch.places()[0], {new: [4000, 9000]})

    def test_the_second_part_is_not_seen_because_the_first_was(self):
        second = self.film("Some.Film.2011.cd2.mkv") and dict(catalog._local[0])
        first = self.film("Some.Film.2011.cd1.mkv")
        catalog._local.append(second)
        state.save("watching.json", {"_seen": {first: 5}})
        watch.follow()
        del catalog._local[0]
        watch.follow()
        self.assertEqual(watch.places()[1], [first])

    def test_a_better_copy_takes_the_place_over(self):
        old = self.film(name="Some.Film.2011.720p.mkv")
        watch.note(old, 5900, 6000)
        first = dict(catalog._local[0])
        new = self.film("Films/Some.Film.2011.1080p.mkv", size=9)
        catalog._local.append(first)
        watch.follow()
        self.assertEqual(watch.places(), ({}, [new]))
        self.assertEqual(watch._note(new, 600, 6000, False, None), None)
        self.assertEqual(watch.places(), ({new: [600, 6000]}, []))

    def test_a_subtitle_beside_the_film_becomes_web_text(self):
        source = os.path.join(self.folder, "Some.Film.2011.en.srt")
        with open(source, "wb") as f:
            f.write(b"1\r\n00:00:01,500 --> 00:00:03,000\r\nHello \xe9t\xe9\r\n")
        out = os.path.join(self.folder, "text0.vtt")
        watch._make_vtt({"from": source, "id": "Some.Film.2011.en.srt"}, out, 25)
        with open(out, encoding="utf-8") as f:
            self.assertEqual(f.read(), "WEBVTT\n\n00:00:01.500 --> 00:00:03.000\nHello été\n\n")

    def test_the_sound_in_the_users_language_comes_first(self):
        state.config["subtitles"] = ["de"]
        found = {"audio": [{"index": 1, "language": "en"}, {"index": 2, "language": "de"}]}
        self.assertEqual(watch._audio(found)["index"], 2)
        state.config["subtitles"] = []
        self.assertEqual(watch._audio(found)["index"], 1)
        self.assertIsNone(watch._audio({"audio": []}))

    def test_people_who_talk_about_the_film_wait_until_they_are_asked(self):
        state.config["subtitles"] = ["en"]
        talk = {
            "index": 1,
            "language": "en",
            "rest": ", stereo (default)",
            "title": "Director's Commentary",
        }
        film, small = {"index": 2, "language": "en", "rest": ", 5.1(side)", "title": ""}, {
            "index": 3, "language": "en", "rest": ", stereo", "title": ""
        }
        self.assertEqual(watch._audio({"audio": [talk, film, small]})["index"], 2)
        self.assertEqual(watch._audio({"audio": [talk, film, small]}, 1)["index"], 1)
        self.assertEqual(watch._audio({"audio": [talk]})["index"], 1)
        self.assertEqual(watch._sound_name(talk, 1), ("English", "Director's Commentary"))
        self.assertEqual(watch._sound_name(film, 2), ("English", "5.1"))

    def test_a_track_says_what_it_is_for(self):
        for title, rest, role in (
            ("Forced", "", "signs"),
            ("", " (srt) (forced)", "signs"),
            ("English SDH", "", "sounds"),
            ("", " (hearing impaired)", "sounds"),
            ("Audio Description", "", "described"),
            ("Commentary by the crew", "", "commentary"),
            ("Surround 5.1", " (default)", ""),
            ("Director's Cut", "", ""),
        ):
            self.assertEqual(watch._role({"title": title, "rest": rest}), role, title + rest)

    def test_two_that_look_the_same_get_a_number(self):
        rows = watch._numbered(
            [
                {"name": "English", "detail": ""},
                {"name": "English", "detail": "Only signs"},
                {"name": "English", "detail": ""},
            ]
        )
        self.assertEqual([row["name"] for row in rows], ["English", "English", "English 2"])

    @unittest.skipUnless(watch.ready(), "needs ffmpeg")
    def test_a_real_video_is_read(self):
        with self.assertRaises(Problem):
            watch._inspect(os.path.join(self.folder, "nothing.mkv"))


class Places(unittest.TestCase):
    def setUp(self):
        self.ended, self.old = [], (watch._end, dict(watch._open))
        watch._end = lambda number: self.ended.append(watch._open.pop(number) and number)

    def tearDown(self):
        watch._end = self.old[0]
        watch._open.clear()
        watch._open.update(self.old[1])
        watch._first.clear()

    def test_a_screen_that_starts_again_gives_its_old_place_back(self):
        watch._open.update(
            {
                "a": {"viewers": 1, "screen": "sofa", "used": 0},
                "b": {"viewers": 1, "screen": "kitchen", "used": 0},
            }
        )
        with self.assertRaises(Exception):
            watch.start("nonsense", screen="sofa")
        self.assertEqual(self.ended, ["a"])

    def test_the_film_that_waits_is_given_away_once_and_only_when_it_is_this_one(self):
        watch._open["f"] = {"viewers": 1, "used": 0}
        film = {"id": "f"}
        watch._first.update({"for": ("putio:1", None, 0, True, ()), "film": film})
        self.assertIsNone(watch._first_seconds("putio:1", 2, 0, True))
        self.assertIsNone(watch._first_seconds("putio:2", None, 0, True))
        # that room has more speakers
        self.assertIsNone(watch._first_seconds("putio:1", None, 0, True, ("flac", "many")))
        self.assertIs(watch._first_seconds("putio:1", None, 0, True), film)
        self.assertIsNone(watch._first_seconds("putio:1", None, 0, True))
        watch._put_away(film)
        self.assertEqual(self.ended, [])  # somebody watches it now


    def test_a_folder_is_made_where_no_other_film_can_take_it_away(self):
        held = []
        make = os.makedirs

        def look(*args, **more):
            held.append(watch._lock.locked())
            return make(*args, **more)

        with tempfile.TemporaryDirectory() as folder, mock.patch.object(watch, "CACHE", folder), \
                mock.patch.object(watch.os, "makedirs", look), \
                mock.patch.object(watch, "_texts", return_value=[]), \
                mock.patch.object(watch, "is_torn", return_value=False), \
                mock.patch.object(watch, "_about", return_value={}), \
                mock.patch.object(watch, "_number", return_value="0" * 16), \
                mock.patch.dict(watch._open, clear=True):
            watch._as_it_is("local:a.mkv", "/a.mkv", {"text": []}, None, 0)
        self.assertEqual(held, [True])

    def test_a_film_that_was_stopped_early_does_not_count_as_damaged(self):
        gone = mock.Mock(returncode=-15)
        self.assertFalse(pieces._came_through({"process": gone, "path": "/b.mkv", "ended": True}))
        self.assertNotIn("/b.mkv", pieces._scratched)
        gone.poll.return_value = None
        self.assertFalse(pieces._has_begun({"process": gone, "path": "/b.mkv", "ended": True}))
        gone.kill.assert_called()

    def test_a_pause_does_not_end_a_film_that_goes_out_as_it_is(self):
        now = {"viewers": 1, "used": time.time() - 3600, "direct": True}
        self.assertFalse(watch._is_left(now))
        self.assertTrue(watch._is_left(dict(now, viewers=0)))
        self.assertTrue(watch._is_left(dict(now, direct=False)))


class Pace(unittest.TestCase):
    def test_a_film_is_never_made_as_fast_as_the_machine_can(self):
        for change in (True, False):
            self.assertIn("-readrate", pieces._calmly(change))


class Still:
    """A program that only remembers what it was told."""

    def __init__(self):
        self.told, self.returncode = [], None

    def poll(self):
        return self.returncode

    def send_signal(self, number):
        self.told.append(number)


class Pieces(Private):
    """An Umbrel makes a film just ahead of the viewer."""

    def parts(self, folder, first, last):
        for number in range(first, last):
            open(os.path.join(folder, "part%05d.m4s" % number), "w").close()

    def test_it_rests_when_enough_is_ready_and_forgets_what_was_seen(self):
        now = {"folder": self.folder, "process": Still(), "asked": 0, "long": 6}
        self.parts(self.folder, 0, 20)
        self.assertTrue(pieces.pace(now))
        self.assertEqual(now["process"].told, [])
        self.parts(self.folder, 20, 32)
        pieces.pace(now)
        pieces.pace(now)
        self.assertEqual(now["process"].told, [signal.SIGSTOP])
        now["asked"] = 14
        pieces.pace(now)
        self.assertEqual(now["process"].told, [signal.SIGSTOP, signal.SIGCONT])
        self.parts(self.folder, 32, 70)
        now["asked"] = 60
        pieces.pace(now)
        left = sorted(name for name in os.listdir(self.folder) if name.startswith("part"))
        # five minutes stay, for who jumps back
        self.assertEqual((left[0], left[-1]), ("part00010.m4s", "part00069.m4s"))

    def test_a_film_that_broke_off_is_asked_for_again(self):
        now = {"folder": self.folder, "process": Still(), "asked": 0, "long": 6}
        now["process"].returncode = 1
        self.assertFalse(pieces.pace(now))
        now["process"].returncode = 0
        self.assertTrue(pieces.pace(now))
        self.assertTrue(os.path.exists(os.path.join(self.folder, "done")))

    def test_only_a_picture_no_screen_knows_is_made_anew(self):
        for codec, rest, usual in (
            ("h264", " (High), yuv420p, 1280x720", True),
            ("h264", " (High 10), yuv420p10le, 1280x720", False),
            ("hevc", " (Main 10), yuv420p10le, 3840x2160", True),
            ("wmv2", ", yuv420p, 1280x720", False),
            ("mpeg2video", ", yuv420p, 720x576", False),
        ):
            self.assertEqual(watch._is_usual({"codec": codec, "rest": rest}), usual, codec + rest)

    def test_a_large_bright_picture_becomes_small_and_keeps_its_colours(self):
        before, picture = pieces._picture_by_processor(
            {
                "codec": "hevc",
                "rest": " (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x2160",
            }
        )
        self.assertIn("min(1280,iw)", picture[1])
        self.assertIn("tonemap", picture[1])
        self.assertNotIn(
            "tonemap",
            pieces._picture_by_processor(
                {"codec": "vc1", "rest": ", yuv420p(tv, bt709), 1920x1080"}
            )[1][1],
        )

    def test_put_io_plays_only_when_it_is_connected_and_only_what_is_there(self):
        state.config["putio_key"] = "k"
        row = {
            "key": "putio:7",
            "source": "putio",
            "id": "7",
            "name": "Far.Film.2003.mkv",
            "kind": "movie",
            "title": "Far Film",
            "year": "2003",
            "season": 0,
            "episode": 0,
            "extra": "",
            "size": 5,
            "ready": True,
            "have": False,
            "copy": False,
            "created": "",
            "subtitles": [],
        }
        before, on_mac = dict(state.videos), paths.ON_MAC
        state.videos.clear()
        state.videos.update({"putio:7": row, "putio:8": dict(row, key="putio:8", have=True)})
        try:
            for paths.ON_MAC in (True, False):
                state.config["putio_key"] = ""
                self.assertEqual(catalog.away(), [])
                with self.assertRaises(Problem):
                    watch._video("putio:7")
                state.config["putio_key"] = "k"
                # the other one is on the disk already
                self.assertEqual([each["key"] for each in share.library()], ["putio:7"])
            self.assertEqual(watch._title("putio:7"), "Far Film")
            with self.assertRaises(Problem):
                watch._video("putio:9")
        finally:
            paths.ON_MAC = on_mac
            state.videos.clear()
            state.videos.update(before)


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
        request = urllib.request.Request(
            self.url + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"X-Reelhaul": "1"} if body is not None else {},
        )
        try:
            with urllib.request.urlopen(request) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def test_a_tv_sees_the_films_and_nothing_else(self):
        self.assertEqual(self.ask("/")[0], 200)
        self.assertEqual(self.ask("/js/tv.js")[0], 200)
        for path in (
            "/index.html",
            "/js/settings.js",
            "/api/files?all=1x",
            "/../reelhaul/state.py",
            "/api/status?x",
        ):
            if not path.startswith("/api/files") and not path.startswith("/api/status"):
                self.assertEqual(self.ask(path)[0], 404, path)
        status = json.loads(self.ask("/api/status")[1])
        self.assertEqual(
            set(status),
            {
                "player", "subtitles", "tv", "mac", "converts", "live", "cast", "now", "continuing",
                "version", "sounds"
            },
        )
        for action in (
            "/api/connect", "/api/delete", "/api/options", "/api/share", "/api/feed", "/api/add",
            "/api/live/add", "/api/live/remove", "/api/live/hide", "/api/live/rename",
            "/api/live/streams", "/api/live/eyes/save", "/api/live/eyes/remove"
        ):
            self.assertEqual(self.ask(action, {})[0], 404, action)

    def test_the_worse_of_two_copies_stays_at_home(self):
        catalog._local[:] = [
            {
                "file": "Movies/A/" + name, "name": name, "title": "A", "kind": "movie",
                "year": "2011", "season": 0, "episode": 0, "extra": "", "ask": "", "path": [],
                "size": size
            }
            for name, size in (("A.720p.mkv", 5), ("A.1080p.mkv", 9))
        ]
        self.addCleanup(catalog._local.clear)
        with mock.patch.object(share, "load", wraps=share.load) as asked:
            files = share.library()
        self.assertEqual([file["key"] for file in files], ["local:Movies/A/A.1080p.mkv"])
        self.assertEqual(asked.call_count, 1)  # one look at the places, not one for every film

    def test_only_movies_and_shows_are_listed_and_a_weaker_copy_is_left_out(self):
        catalog._local[:] = [
            {
                "file": "Movies/A (2011)/A.mkv",
                "title": "A",
                "kind": "movie",
                "year": "2011",
                "season": 0,
                "episode": 0,
                "extra": "",
                "name": "A.mkv",
            },
            {
                "file": "Movies/A (2011)/A.720p.mkv",
                "title": "A",
                "kind": "movie",
                "year": "2011",
                "season": 0,
                "episode": 0,
                "extra": "",
                "name": "A.720p.mkv",
                "size": 1,
            },
            {"file": "Music/Song.mp3", "title": "Song", "kind": "music", "name": "Song.mp3"},
            {
                "file": "TV/B/B.S01E01.mkv",
                "title": "B",
                "kind": "tv",
                "season": 1,
                "episode": 1,
                "extra": "",
                "name": "B.S01E01.mkv",
            },
        ]
        for row in catalog._local:
            row.update({"path": [], "ask": "", "year": "", "size": 9, **row})
        files = json.loads(self.ask("/api/files")[1])["files"]
        self.assertEqual(
            [(file["title"], file["kind"]) for file in files], [("A", "movie"), ("B", "tv")]
        )
        catalog._local.clear()

    def test_a_tv_sees_the_streams_but_never_their_address(self):
        row = {
            "id": "s1",
            "name": "Example Sport 1",
            "group": "Sport",
            "url": "http://provider.example/live/user/secret/1.ts",
            "agent": "",
            "from": "",
            "list": "l",
        }
        live._channels["s1"] = row
        live._saved["lists"].append(
            {
                "id": "l",
                "name": "http://provider.example/get.php?password=secret",
                "url": "http://provider.example/get.php?password=secret",
                "count": 1,
                "at": 0,
                "problem": "",
            }
        )
        self.addCleanup(live._channels.clear)
        self.addCleanup(live._saved["lists"].clear)
        code, answer = self.ask("/api/live", {"query": "sport"})
        self.assertEqual(
            (code, json.loads(answer)["result"]["channels"][0]["name"]), (200, "Example Sport 1")
        )
        self.assertNotIn(b"secret", answer)
        self.assertNotIn(b"provider", answer)
        self.assertTrue(json.loads(self.ask("/api/live/state?id=none")[1])["gone"])
        self.assertEqual(self.ask("/live/0123456789abcdef-1/index.m3u8")[0], 404)

    def test_every_page_a_tv_asks_for_is_there(self):
        """A module that is not on the list would leave the TV with an empty page."""
        page, seen, wanted = os.path.join(APP, "page"), set(), ["tv.js", "web.js"]
        while wanted:
            name = wanted.pop()
            if name not in seen:
                seen.add(name)
                self.assertEqual(self.ask("/js/" + name)[0], 200, name)
                with open(os.path.join(page, "js", name)) as f:
                    wanted += re.findall(r"from '\./([\w-]+\.js)'", f.read())
        for each in ("tv.html", "web.html"):
            with open(os.path.join(page, each)) as f:
                for name in re.findall(r'(?:href|src)="([\w/.-]+)"', f.read()):
                    self.assertEqual(self.ask("/" + name)[0], 200, name)

    def test_other_videos_have_their_own_name_and_books_stay_out(self):
        def other(name):
            return {
                "file": "Other/Clips/" + name,
                "title": "Clips",
                "kind": "other",
                "year": "",
                "season": 0,
                "episode": 0,
                "extra": name,
                "name": name,
                "path": [],
                "ask": "",
            }
        catalog._local[:] = [other("Example_party.mp4"), other("Example book.epub")]
        self.addCleanup(catalog._local.clear)
        self.assertEqual(
            [file["title"] for file in json.loads(self.ask("/api/files")[1])["files"]],
            ["Example party"],
        )

    def test_pictures_and_stories_only_for_what_is_in_the_library(self):
        catalog._local[:] = [
            {
                "file": "Movies/A.mkv",
                "title": "A",
                "kind": "movie",
                "year": "2011",
                "season": 0,
                "episode": 0,
                "extra": "",
                "name": "A.mkv",
                "size": 5,
            }
        ]
        before = stage.FOLDER, stage.posters.large, stage.posters.story, stage.posters._fetch
        asked = []
        stage.FOLDER = os.path.join(self.folder, "art")
        stage.posters.large = lambda kind, title, year: asked.append(
            title
        ) or "https://example.org/a.png"
        stage.posters.story = lambda title, year: {
            "story": "Somebody does something.", "from": "Wikipedia"
        }
        stage.posters._fetch = lambda address: (PICTURE, "image/png")
        def back():
            stage.FOLDER, stage.posters.large, stage.posters.story, stage.posters._fetch = before
            catalog._local.clear()
            stage._told.clear()
            stage._nothing.clear()
        self.addCleanup(back)
        for _ in range(2):
            self.assertEqual(
                self.ask("/api/art?what=poster&key=local:Movies/A.mkv"), (200, PICTURE)
            )
        self.assertEqual(asked, ["A"])  # the second time it came from the folder
        for wrong in (
            "what=poster&key=local:Movies/B.mkv",
            "what=poster&key=local:../../etc/passwd",
            "what=other&key=local:Movies/A.mkv",
            "what=poster",
        ):
            self.assertEqual(self.ask("/api/art?" + wrong)[0], 404, wrong)
        self.assertEqual(
            json.loads(self.ask("/api/about?key=local:Movies/A.mkv")[1])["story"],
            "Somebody does something.",
        )
        self.assertEqual(json.loads(self.ask("/api/about?key=local:Movies/B.mkv")[1])["story"], "")

    def test_every_film_is_looked_up_once_and_a_screen_may_say_where_the_face_is(self):
        row = {"kind": "movie", "season": 0, "episode": 0, "extra": "", "size": 5}
        catalog._local[:] = [
            dict(row, file="Movies/A.mkv", title="A", year="2011", name="A.mkv"),
            dict(row, file="Movies/B.mkv", title="B", year="", name="B.mkv"),
            dict(row, file="TV/C.mkv", title="C", year="", name="C.mkv", kind="tv"),
            dict(row, file="Movies/D.mkv", title="D", year="2012", name="D.mkv"),
            dict(row, file="Movies/E.mkv", title="E", year="2013", name="E.mkv"),
        ]
        # an older version called every cartoon a fantasy, and nobody knows E any more
        taste._known.update({
            "movie:D:2012": {"kinds": ["Fantasy"], "at": time.time()},
            "movie:E:2013": {"kinds": ["Drama"], "at": time.time()},
        })
        told = {
            "local:Movies/D.mkv": {"story": "D is a 2012 animated comedy film.", "genres": []},
            "local:Movies/E.mkv": {"story": "", "genres": []},
            "local:Movies/A.mkv": {
                "story": "A is a 2011 American science fiction comedy film. It has no drama film in it.",
                "genres": [],
            },
            "local:Movies/B.mkv": {"story": "", "genres": []},
            "local:TV/C.mkv": {
                "story": "A horror film is on their TV.", "genres": ["Drama", "Science-Fiction"]
            },
        }
        asked, before, saved = [], stage.about, taste.save
        stage.about, taste.save = lambda key: asked.append(key) or told[
            key
        ], lambda name, value: None
        def back():
            stage.about, taste.save = before, saved
            catalog._local.clear()
            taste._known.clear()
        self.addCleanup(back)
        while taste._next():
            pass
        self.assertEqual(sorted(asked), sorted(told))
        found = json.loads(self.ask("/api/taste", {})[1])["result"]
        self.assertEqual(
            found["kinds"],
            {
                "movie:A:2011": ["Comedy", "Science fiction"],
                "tv:C": ["Drama", "Science fiction"],
                "movie:D:2012": ["Comedy", "Animated"],
                "movie:E:2013": ["Drama"],
            },
        )
        self.assertEqual(
            self.ask(
                "/api/taste/face",
                {"kind": "movie", "title": "A", "year": "2011", "face": [.5, .25, .3]},
            )[0],
            200,
        )
        for wrong in (
            {"title": "Z"},
            {"face": [.5, 2, .3]},
            {"face": "here"},
            {"face": [.5, .5, True]},
            {"kind": "other"},
        ):
            self.assertEqual(
                self.ask(
                    "/api/taste/face",
                    dict(
                        {"kind": "movie", "title": "A", "year": "2011", "face": [.5, .25, .3]},
                        **wrong
                    ),
                )[0],
                400,
                wrong,
            )
        found = json.loads(self.ask("/api/taste", {})[1])["result"]
        self.assertEqual(
            (found["faces"], len(found["kinds"])), ({"movie:A:2011": [.5, .25, .3]}, 4)
        )

    def test_a_page_that_takes_the_pieces_itself_begins_with_the_first(self):
        class Process:
            def poll(self):
                return None

        folder = os.path.join(self.folder, "few")
        os.makedirs(folder)
        for name in "index.m3u8", "part00000.m4s", "init.mp4":
            with open(os.path.join(folder, name), "wb") as f:
                f.write(b"x")
        now = {"process": Process(), "folder": folder, "few": True}
        self.assertTrue(watch.pieces._has_begun(now))
        clock = iter(range(0, 1000, 50))
        now = dict(now, few=False, process=mock.Mock(poll=lambda: None))
        with mock.patch.object(watch.pieces.time, "time", lambda: next(clock)), \
                mock.patch.object(watch.pieces.time, "sleep", lambda _: None), \
                self.assertRaises(Problem):
            watch.pieces._has_begun(now)

    def test_a_screen_says_once_where_the_letters_are(self):
        film = {"kind": "movie", "title": "A", "year": "2011"}
        lines = [[.1, .82, .8, .0912], [0, 0, 1, .05]]
        with mock.patch.dict(taste._known, clear=True), \
                mock.patch.object(taste, "_titles", lambda: {"movie:A:2011": "local:A"}), \
                mock.patch.object(taste, "save", lambda *_: None):
            for wrong in ([[.1, .2, .3]], [[.1, .2, .3, 2]], "here", None, [lines[0]] * 61, [7]):
                self.assertEqual(
                    self.ask("/api/taste/letters", dict(film, letters=wrong))[0], 400, wrong
                )
            for right, kept in ((lines, [[.1, .82, .8, .091], [0, 0, 1, .05]]), ([], [])):
                self.assertEqual(
                    self.ask("/api/taste/letters", dict(film, letters=right))[0], 200
                )
                found = json.loads(self.ask("/api/taste", {})[1])["result"]
                self.assertEqual(found["letters"], {"movie:A:2011": kept})
            taste.new_poster("movie:A:2011")  # another poster has other letters
            self.assertEqual(taste.for_screens()["letters"], {})

    def test_a_heavy_poster_is_made_light_where_nothing_else_may_be_written(self):
        art = os.path.join(self.folder, "art")
        def run(command, **_):
            with open(command[command.index("--out") + 1 if "--out" in command else -1], "wb") as f:
                f.write(PICTURE)
        with mock.patch.object(stage, "FOLDER", art), mock.patch.object(
            tempfile, "gettempdir", side_effect=FileNotFoundError
        ), mock.patch.object(stage.subprocess, "run", side_effect=run):
            self.assertEqual(stage._light(PICTURE + bytes(2_000_000)), PICTURE)

    def test_old_pictures_make_room(self):
        before = stage.FOLDER, stage.ROOM
        stage.FOLDER, stage.ROOM = os.path.join(self.folder, "art"), len(PICTURE) * 2
        self.addCleanup(
            lambda: (setattr(stage, "FOLDER", before[0]), setattr(stage, "ROOM", before[1]))
        )
        for number in range(5):
            stage._kept("picture %d" % number, lambda: (PICTURE, "image/png"))
        self.assertEqual(len(os.listdir(stage.FOLDER)), 2)

    def test_a_logo_shows_without_its_address(self):
        rows = live.parse(
            '#EXTM3U\n#EXTINF:-1 tvg-logo="http://provider.example/secret/one.png",Example One\nhttp://provider.example/1.ts\n#EXTINF:-1 tvg-logo="file:///etc/passwd",Example Two\nhttp://provider.example/2.ts'
        )
        self.assertEqual(
            [row["logo"] for row in rows], ["http://provider.example/secret/one.png", ""]
        )
        live._saved["lists"].append(
            {
                "id": "l",
                "name": "Example",
                "url": "http://provider.example/",
                "count": 2,
                "at": 0,
                "problem": "",
            }
        )
        self.addCleanup(live._channels.clear)
        self.addCleanup(live._saved["lists"].clear)
        for row in rows:
            live._channels[row["id"]] = dict(row, list="l")
        answer = self.ask("/api/live", {"query": ""})[1]
        self.assertEqual(
            {row["name"]: row["picture"] for row in json.loads(answer)["result"]["channels"]},
            {"Example One": "logo", "Example Two": ""},
        )
        self.assertNotIn(b"secret", answer)
        self.assertEqual(self.ask("/api/live/picture?id=" + rows[1]["id"])[0], 404)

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
    return (
        "<?xml version='1.0'?><rss><channel><title>Shows</title>%s</channel></rss>"
        % "".join(
            "<item><title>%s</title><link>magnet:?xt=urn:btih:%s</link></item>" % item
            for item in items
        )
    ).encode()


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
        self.assertNotIn("url", feeds.for_page())  # the address can be a personal key
        self.assertEqual(feeds.for_page()["site"], "127.0.0.1")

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
        self.assertEqual(
            schedule._choices("720p", "offcloud"), {"quality": "720p", "to": "offcloud"}
        )
        self.assertEqual(schedule._choices(None, "here"), {"quality": "", "to": ""})
        for quality, to in (("4K", None), (None, "putio"), (None, "dropbox")):
            with self.assertRaises(Problem):
                schedule._choices(quality, to)

    def test_its_own_quality_wins_over_the_one_in_settings(self):
        state.config["quality"] = "1080p"
        versions = [
            {"id": 1, "quality": "2160p", "filmed": False},
            {"id": 2, "quality": "720p", "filmed": False},
        ]
        self.assertEqual(schedule._good(versions)["id"], 1)
        self.assertEqual(schedule._good(versions, quality="720p")["id"], 2)


if __name__ == "__main__":
    unittest.main()
