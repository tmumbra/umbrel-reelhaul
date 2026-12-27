"""Films and channels on a Chromecast, with a pretend one that speaks the language by itself."""
import os
import shutil
import struct
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from unittest import mock

from chromecast import Chromecast
from fakes import APP

sys.path.insert(0, APP)
from reelhaul import cast, live, watch  # noqa: E402
from reelhaul.net import Problem  # noqa: E402

FILM = {
    "id": "0123456789abcdef",
    "src": "watch/0123456789abcdef/film",
    "title": "Example Film",
    "duration": 6000,
    "at": 0,
    "direct": True,
    "audio": [],
    "sound": 0,
    "shots": "",
    "texts": [
        {"file": "text0.vtt", "name": "English", "language": "en", "where": "beside"},
        {"file": "text1.vtt", "name": "Dutch", "language": "nl", "where": "beside"},
    ],
}


@unittest.skipUnless(shutil.which("openssl"), "needs openssl")
class Casting(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.kept = {
            (module, name): getattr(module, name)
            for module, name in (
                (watch, "start"), (watch, "stop"), (watch, "whole"), (watch, "_video"),
                (watch, "note"), (watch, "film"), (watch, "file"), (cast, "ready"), (live, "start"),
                (live, "state"), (live, "stop"), (live, "file")
            )
        }
        self.started, self.stopped, self.noted = [], [], []
        self.path = os.path.join(self.folder, "film.mp4")
        with open(self.path, "wb") as f:
            f.write(bytes(range(256)) * 40)
        parts = {
            "index.m3u8": (
                b'#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2,\npart00000.m4s\n#EXTINF:2,\npart00001.m4s\n',
                "application/vnd.apple.mpegurl",
            )
        }

        def start(key, sound=None, convert=False, in_one=False):
            self.started.append(convert)
            film = dict(FILM, texts=list(FILM["texts"]))
            return (
                dict(film, id="f" * 16, src="watch/%s/index.m3u8" % ("f" * 16), direct=False)
                if convert
                else film
            )

        def file(number, name, complete=False):
            return (
                (b"WEBVTT\n\n", "text/vtt")
                if name.endswith(".vtt")
                else parts.get(name, (b"part", "video/mp4"))
            )
        watch.start, watch.stop, watch.whole, watch._video = start, self.stopped.append, lambda number: True, lambda key: self.path
        watch.note = lambda key, at, duration: self.noted.append(round(at))
        watch.film, watch.file, cast.ready = lambda number: self.path, file, lambda: True
        self.channel = {
            "id": "a" * 16,
            "name": "Example Sport 1",
            "src": "live/%s-1/index.m3u8" % ("a" * 16),
            "turn": 1,
            "ready": True,
            "gone": False,
        }
        live.start, live.state, live.stop, live.file = lambda key: dict(
            self.channel
        ), lambda key: dict(
            self.channel
        ), self.stopped.append, file

    def tearDown(self):
        if cast._session[0]:
            cast._session[0].leaving = True
            cast._session[0].close()
        cast._session[0] = None
        cast._found.clear()
        for (module, name), value in self.kept.items():
            setattr(module, name, value)
        shutil.rmtree(self.folder)

    def tv(self, **how):
        tv = Chromecast(**how)
        self.addCleanup(tv.close)
        device = cast._read_answer(tv.record(), "127.0.0.1")
        cast._found[device["id"]] = device
        return tv, device["id"]

    def until(self, true, seconds=8):
        end = time.time() + seconds
        while time.time() < end:
            if true():
                return
            time.sleep(.02)
        self.fail("it did not happen; now: %s" % cast.now())

    def plays(self, tv):
        """Until the picture really runs. While it loads, the page already says playing."""
        self.until(
            lambda: (tv.media or {}).get("state") == "PLAYING"
            and (cast.now() or {}).get("state") == "playing"
        )

    def test_an_answer_of_the_network_is_read(self):
        tv, _ = self.tv(name="Living room TV")
        self.assertEqual(
            cast._read_answer(tv.record(), "10.0.0.9"),
            {
                "id": "1234abcd",
                "name": "Living room TV",
                "model": "Chromecast HD",
                "address": "127.0.0.1",
                "port": tv.port,
            },
        )
        for broken in (
            b"", b"hello", tv.record()[:40], b"\xff" * 80, tv.record()[:12] + b"\xc0\x0c" * 30
        ):
            self.assertIsNone(cast._read_answer(broken, "10.0.0.9"))

    def test_only_an_apple_tv_is_named_for_airplay(self):
        def answer(name, model):
            owner = (
                b"".join(
                    bytes([len(part)]) + part for part in (name, b"_airplay", b"_tcp", b"local")
                )
                + b"\0"
            )
            text = b"model=" + model
            body = bytes([len(text)]) + text
            return (
                struct.pack(">6H", 0, 0x8400, 0, 1, 0, 0)
                + owner
                + struct.pack(">HHIH", 16, 1, 120, len(body))
                + body
            )
        found = [
            (answer(b"Bedroom", b"AppleTV14,1"), "10.0.0.2"),
            (answer(b"Kitchen speaker", b"Example"), "10.0.0.3"),
            (b"broken", "10.0.0.4"),
        ]
        with mock.patch.object(cast, "ready", lambda: True), mock.patch.object(
            cast, "_ask_around", lambda wait: found
        ):
            self.assertEqual(cast.look()["airplay"], ["Bedroom"])
        with mock.patch.object(cast, "ready", lambda: True), mock.patch.object(
            cast, "_ask_around", mock.Mock(side_effect=cast._Blocked)
        ):
            self.assertTrue(cast.look()["blocked"])

    def test_an_apple_tv_gets_an_address_at_home_and_only_the_film(self):
        with mock.patch.object(cast, "ready", lambda: True), mock.patch(
            "reelhaul.share._number", lambda tail: "http://127.0.0.1"
        ):
            base = cast.home({"on": True})["base"]
            for path in ("", "api/status"):
                with self.assertRaises(urllib.error.HTTPError) as answer:
                    urllib.request.urlopen(base + path, timeout=5)
                self.assertEqual(answer.exception.code, 404)
            cast.home({"on": False})
            with self.assertRaises(OSError):
                urllib.request.urlopen(base, timeout=5)

    def test_a_speaker_is_not_a_screen(self):
        tv = Chromecast(model="Google Home", can=4)
        self.addCleanup(tv.close)
        self.assertIsNone(cast._read_answer(tv.record(), "127.0.0.1"))

    def test_every_model_gets_the_film_as_it_is_first(self):
        for model in ("Chromecast", "Chromecast HD", "Google TV Streamer"):
            self.started.clear()
            tv, device = self.tv(model=model, fixed=True)
            cast.start({"device": device, "key": "local:Movies/Example.mp4"})
            self.plays(tv)
            self.assertEqual((self.started, cast.now()["fixed"]), ([False], True))
            cast.do("stop", None)
            self.until(lambda: not tv.app)

    def test_a_film_plays_and_the_buttons_work(self):
        tv, device = self.tv()
        cast.start(
            {"device": device, "key": "local:Movies/Example.mp4", "at": 100, "text": "text1.vtt"}
        )
        self.plays(tv)
        now = cast.now()
        self.assertEqual(
            (now["title"], now["screen"], now["where"], now["volume"]),
            ("Example Film", "Example TV", "cast", .4),
        )
        self.assertTrue(100 <= now["at"] < 104)
        self.assertEqual(tv.media["tracks"], [2])
        self.assertTrue(tv.fetched[0].endswith("/film"))
        cast.do("pause", None)
        self.until(lambda: tv.media["state"] == "PAUSED" and cast.now()["paused"])
        cast.do("ahead", None)
        self.until(lambda: 109 < tv.media["at"] < 116)
        cast.do("seek", 3000)
        self.until(lambda: tv.media["at"] == 3000)
        cast.do("play", None)
        self.until(lambda: tv.media["state"] == "PLAYING" and not cast.now()["paused"])
        cast.do("volume", .8)
        self.until(lambda: tv.volume == .8)
        cast.text("")
        self.until(lambda: tv.media["tracks"] == [])
        cast.do("stop", None)
        self.assertIsNone(cast.now())
        self.until(lambda: not tv.app and self.stopped == [FILM["id"]])
        self.assertTrue(2999 < self.noted[-1] < 3010)  # the Mac goes on from here

    def test_a_chromecast_that_refuses_the_picture_gets_another_one(self):
        tv, device = self.tv(picky=True)
        cast.start({"device": device, "key": "local:Movies/Example.mp4", "at": 50})
        self.plays(tv)
        self.assertEqual(self.started, [False, True])
        self.assertTrue(tv.media["url"].endswith("index.m3u8"))
        self.assertTrue(tv.media["at"] >= 50)

    def test_a_live_channel_follows_to_the_next_stream(self):
        tv, device = self.tv()
        cast.start({"device": device, "channel": "one"})
        self.plays(tv)
        self.assertIn("-1/index.m3u8", tv.media["url"])
        self.channel.update(turn=2, src=self.channel["src"].replace("-1/", "-2/"))
        self.until(lambda: "-2/index.m3u8" in tv.media["url"])
        self.plays(tv)
        self.channel.update(gone=True, ready=False)
        self.until(lambda: cast.now()["state"] == "problem")
        self.assertEqual(cast.now()["said"], "None of the streams answers")

    def test_one_that_is_gone_says_so(self):
        tv, device = self.tv()
        tv.close()
        cast.start({"device": device, "key": "local:Movies/Example.mp4"})
        self.until(lambda: cast.now()["state"] == "problem")
        self.assertEqual(cast.now()["said"], "Example TV does not answer any more")
        cast.do("stop", None)
        self.assertIsNone(cast.now())
        with self.assertRaises(Problem):
            cast.start({"device": "unknown", "key": "local:Movies/Example.mp4"})


if __name__ == "__main__":
    unittest.main()
