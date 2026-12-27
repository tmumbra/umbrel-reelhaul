import json
import os
import sys
import threading
import time
import unittest
from unittest import mock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import __title__, __version__, arrivals, finder, net, state, updates  # noqa: E402


class Release(BaseHTTPRequestHandler):
    answer = {}

    def log_message(self, *args):
        pass

    def do_GET(self):
        data = json.dumps(Release.answer).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class Updates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Release)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        updates.LATEST = "http://127.0.0.1:%d/releases/latest" % cls.server.server_port
        cls.allowed, net.ALLOW_HTTP = net.ALLOW_HTTP, True  # the pretend GitHub has no certificate

    @classmethod
    def tearDownClass(cls):
        net.ALLOW_HTTP = cls.allowed
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        state.config["updates"] = True
        updates.found.update(version="", notes="")

    def test_it_comes_in_by_itself_only_when_nobody_would_notice(self):
        self.assertTrue(updates.is_quiet())
        # a film a minute ago, perhaps a pause
        with mock.patch.object(updates.sending, "last", [time.time() - 60]):
            self.assertFalse(updates.is_quiet())
        with mock.patch.dict(updates.jobs, {"a": {"state": "downloading"}}):
            self.assertFalse(updates.is_quiet())
        with mock.patch.dict(updates.home.home, {"a": {"state": "waiting"}}):
            self.assertFalse(updates.is_quiet())
        with mock.patch.dict(updates.watch._open, {"a": {}}):
            self.assertFalse(updates.is_quiet())
        self.assertTrue(updates.is_quiet())

    def test_version_numbers_compare_as_numbers(self):
        self.assertGreater(updates.number("v2.10.0"), updates.number("2.9.9"))
        self.assertEqual(updates.number("2.3"), (2, 3, 0))
        self.assertEqual(updates.number("nightly"), (0,))

    def test_a_newer_release_is_offered_once_it_is_known(self):
        Release.answer = {
            "tag_name": "v99.0.0", "body": "Faster.\n\nCalmer.", "draft": False, "prerelease": False
        }
        updates.look()
        self.assertEqual(
            updates.newer(),
            {
                "version": "99.0.0",
                "title": "99.0.0",
                "notes": "Faster. Calmer.",
                "quiet": updates.paths.ON_MAC,
            },
        )
        Release.answer["name"] = "Reelhaul: Matinee 2"
        updates.look()
        self.assertEqual(updates.newer()["title"], "Matinee 2")

    def test_the_same_or_an_older_version_is_not_offered(self):
        for tag in ("v" + __version__, "v1.0.0"):
            Release.answer = {"tag_name": tag, "body": ""}
            updates.look()
            self.assertIsNone(updates.newer(), tag)

    def test_drafts_and_test_versions_are_ignored(self):
        Release.answer = {"tag_name": "v99.0.0", "body": "", "prerelease": True}
        updates.look()
        self.assertIsNone(updates.newer())

    def test_the_user_can_turn_it_off(self):
        Release.answer = {"tag_name": "v99.0.0", "body": ""}
        updates.look()
        state.config["updates"] = False
        self.assertIsNone(updates.newer())

    def test_asking_tells_the_version_or_that_this_is_the_newest(self):
        Release.answer = {"tag_name": "v99.0.0", "body": ""}
        self.assertEqual(updates.check(), "99.0.0")
        Release.answer = {"tag_name": "v" + __version__, "body": ""}
        self.assertEqual(updates.check(), "")

    def test_without_an_answer_it_tries_again_soon(self):
        Release.answer = {"tag_name": "v99.0.0", "body": ""}
        self.assertEqual(updates.quietly(), updates.EVERY)
        with mock.patch.object(updates, "LATEST", "http://127.0.0.1:1/"):
            self.assertEqual(updates.quietly(), updates.AGAIN)
            with self.assertRaises(net.Problem):
                updates.check()
        self.assertEqual(updates.newer()["version"], "99.0.0")  # what was known stays known

    def test_long_notes_are_cut_at_a_word(self):
        Release.answer = {"tag_name": "v99.0.0", "body": "word " * 200}
        updates.look()
        notes = updates.newer()["notes"]
        self.assertLessEqual(len(notes), 281)
        self.assertTrue(notes.endswith("word…"))


class OneVersion(unittest.TestCase):
    def test_every_place_names_the_same_version(self):
        top = os.path.dirname(os.path.dirname(APP)), os.path.dirname(
            os.path.dirname(os.path.dirname(APP))
        )
        listing = open(os.path.join(top[0], "umbrel-app.yml")).read()
        mac = open(os.path.join(top[1], "mac", "Info.plist")).read()
        changes = open(os.path.join(top[1], "CHANGELOG.md")).read()
        self.assertIn('version: "%s"' % __version__, listing)
        self.assertIn("<key>CFBundleShortVersionString</key><string>%s</string>" % __version__, mac)
        self.assertIn("<key>ReelhaulTitle</key><string>%s</string>" % __title__, mac)
        for line in listing.splitlines():
            if line.startswith("releaseNotes: "):
                self.assertRegex(
                    line,
                    r'^releaseNotes: "[^"\\\\]+"$',
                    "Umbrel shows no app at all when it cannot read this line",
                )
        self.assertEqual(
            changes.index("\n## "),
            changes.index("\n## %s\n" % __title__),
            "the newest version comes first",
        )


class RestingSources(unittest.TestCase):
    def setUp(self):
        finder._misses.clear()
        finder._resting.clear()

    def test_a_source_that_does_not_answer_twice_rests(self):
        hunt = finder.Hunt.__new__(finder.Hunt)
        hunt.rows, hunt._answers, hunt._news = [
            {"id": 1, "name": "Quiet"}
        ], {}, threading.Condition()
        original = finder._search_one
        finder._search_one = lambda query, source_id: None
        try:
            hunt._look("x", 1)
            self.assertEqual(finder.resting(), [])
            hunt._look("x", 1)
            self.assertEqual(finder.resting(), ["Quiet"])
        finally:
            finder._search_one = original

    def test_an_answer_resets_the_count(self):
        hunt = finder.Hunt.__new__(finder.Hunt)
        hunt.rows, hunt._answers, hunt._news = [
            {"id": 1, "name": "Sometimes"}
        ], {}, threading.Condition()
        original = finder._search_one
        answers = iter([None, [], None])
        finder._search_one = lambda query, source_id: next(answers)
        try:
            for _ in range(3):
                hunt._look("x", 1)
            self.assertEqual(finder.resting(), [])
        finally:
            finder._search_one = original

    def hunt(self, seconds):
        hunt = finder.Hunt.__new__(finder.Hunt)
        hunt.rows, hunt._answers, hunt._news, hunt._end = (
            [{"id": 1, "name": "Odd"}], {}, threading.Condition(), time.monotonic() + seconds
        )
        return hunt

    def test_a_source_that_breaks_off_is_done(self):
        hunt, original = self.hunt(5), finder._search_one
        def broken(query, source_id):
            raise RuntimeError
        finder._search_one = broken
        try:
            self.assertRaises(RuntimeError, hunt._look, "x", 1)
        finally:
            finder._search_one = original
        started = time.monotonic()
        hunt.wait()
        self.assertLess(time.monotonic() - started, 1)
        self.assertEqual(hunt._answers, {1: None})

    def test_a_search_ends_when_a_source_never_does(self):
        hunt = self.hunt(.3)
        hunt.wait()
        self.assertEqual(hunt._answers, {1: None})

    def test_a_rest_ends(self):
        finder._resting["Tired"] = 0
        self.assertEqual(finder.resting(), [])


class ClearingTheList(unittest.TestCase):
    def setUp(self):
        self.saved = arrivals.save_arrived
        arrivals.save_arrived = lambda: None
        state.arrived.clear()
        for number, kind in ((1, "ready"), (2, "ready"), (3, "checking")):
            state.arrived[str(number)] = {"id": str(number), "state": kind}

    def tearDown(self):
        arrivals.save_arrived = self.saved
        state.arrived.clear()

    def test_one_title_leaves_the_list(self):
        arrivals.forget("1")
        self.assertEqual(sorted(state.arrived), ["2", "3"])

    def test_all_ready_titles_leave_the_list_but_a_check_goes_on(self):
        arrivals.forget()
        self.assertEqual(sorted(state.arrived), ["3"])


if __name__ == "__main__":
    unittest.main()
