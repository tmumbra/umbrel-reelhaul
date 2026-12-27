import os
import shutil
import sys
import tempfile
import time
import unittest
from unittest import mock

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import catalog, recap, speak, stage, state, watch  # noqa: E402


class Moments(unittest.TestCase):
    def test_a_short_whole_sentence_with_silence_around_it_wins(self):
        text = """WEBVTT

00:01:00.000 --> 00:01:02.000
We should put the kettle on.

00:01:02.100 --> 00:01:04.000
And then what happens to us

00:01:20.000 --> 00:01:22.500
<i>Who left the lighthouse on?</i>

00:01:30.000 --> 00:01:32.000
- Is it you? - No, it is me.

00:01:40.000 --> 00:01:42.000
[Thunder over the harbor.]

00:01:50.000 --> 00:01:52.000
He killed the captain last night!

00:02:00.000 --> 00:02:02.000
♪ Sail away with me now. ♪

00:09:00.000 --> 00:09:02.000
It was a good sandwich, though.
"""
        cues = speak._cues(text)
        self.assertEqual(cues[2], (80, 82.5, "Who left the lighthouse on?"))
        self.assertEqual(speak.moments(cues, 0, 300), [(80, 82.5)])
        self.assertEqual(speak.moments(cues, 400), [(540, 542)])
        self.assertEqual(speak.moments([]), [])


class OneLine(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.folder)
        for each in (
            mock.patch.object(watch, "STATE_DIR", self.folder),
            mock.patch.object(state, "STATE_DIR", self.folder),
            mock.patch.dict(state.config, {"speaks": True, "recap": True}),
            mock.patch.dict(speak._known, {}, clear=True),
        ):
            each.start()
            self.addCleanup(each.stop)
        speak._ready.set()

    def test_only_what_was_found_has_a_button_and_the_switch_ends_it(self):
        number = "0123456789abcdef"
        speak._known.update(
            {
                "movie:A:2011": {
                    "file": "A.mkv", "at": 1, "tried": 1, "id": number, "light": "0590"
                },
                "movie:B:2012": {"file": "B.mkv", "at": 1, "tried": 1},
            }
        )
        os.makedirs(speak._folder())
        for name in (number, "f" * 16):
            open(speak._clip(name), "wb").close()
        self.assertEqual(speak.for_screens(), {"movie:A:2011": [number, "0590"]})
        self.assertEqual(speak.line(number), (speak._clip(number), "audio/mp4"))
        for wrong in (None, "", "../../etc/passwd", "a" * 16):
            self.assertIsNone(speak.line(wrong))
        speak._forget({"movie:A:2011": {}})
        self.assertEqual(
            (os.listdir(speak._folder()), list(speak._known)), ([number + ".m4a"], ["movie:A:2011"])
        )
        state.config["speaks"] = False
        self.assertEqual((speak.for_screens(), speak.line(number)), ({}, None))

    def test_a_show_speaks_with_its_first_episode_and_a_quiet_film_is_asked_again_later(self):
        rows = [
            {
                "kind": "tv",
                "title": "B",
                "season": season,
                "episode": episode,
                "file": "B%d%d.mkv" % (season, episode),
            }
            for season, episode in ((0, 1), (2, 1), (1, 2), (1, 1))
        ]
        with mock.patch.object(catalog, "at_home", return_value=rows):
            titles = speak._titles()
        self.assertEqual(titles["tv:B"]["file"], "B11.mkv")
        self.assertEqual(speak._next(titles)[0], "tv:B")
        speak._known["tv:B"] = {"file": "B11.mkv", "at": 0, "tried": time.time()}
        self.assertIsNone(speak._next(titles))
        speak._known["tv:B"]["tried"] = 5
        self.assertIsNotNone(speak._next(titles))


class Recap(unittest.TestCase):
    def setUp(self):
        self.rows = [
            {
                "kind": "tv",
                "title": "Harbor",
                "season": 1,
                "episode": number,
                "file": "H%d.mkv" % number,
            }
            for number in range(1, 7)
        ]
        self.places = {
            "_seen": {"local:H%d.mkv" % number: time.time() - 20 * 86400 for number in range(1, 5)}
        }
        told = {
            "story": "A harbor.",
            "episodes": {
                "1.%d" % number: {"name": "", "story": "Story %d. More of it." % number}
                for number in range(1, 7)
            },
        }
        for each in (
            mock.patch.object(catalog, "at_home", lambda: self.rows),
            mock.patch.object(catalog, "away", lambda: []),
            mock.patch.object(recap, "load", lambda name: self.places),
            mock.patch.object(stage, "about", lambda key: told),
            mock.patch.dict(state.config, {"recap": True}),
        ):
            each.start()
            self.addCleanup(each.stop)

    def test_it_tells_the_three_before_and_never_the_one_that_comes(self):
        self.assertEqual(recap.of("local:H5.mkv")["lines"], ["Story 2.", "Story 3.", "Story 4."])
        self.assertEqual(recap.of("local:H2.mkv")["lines"], ["Story 1."])
        self.assertEqual(recap.of("local:H1.mkv")["lines"], [])
        for wrong in (None, "", "local:X.mkv", 5):
            self.assertEqual(recap.of(wrong)["lines"], [])

    def test_nobody_was_away_or_nobody_wants_it(self):
        state.config["recap"] = False
        self.assertEqual(recap.of("local:H5.mkv")["lines"], [])
        state.config["recap"] = True
        self.places["local:H5.mkv"] = [300, 1000, time.time() - 3600]
        self.assertEqual(recap.of("local:H5.mkv")["lines"], [])
        self.places.clear()
        self.assertEqual(recap.of("local:H5.mkv")["lines"], [])

    def test_a_line_fits_and_a_film_begins_a_little_earlier(self):
        long = "Ida finds the lamp of the lighthouse broken, and she suspects the new keeper of the harbor. The storm comes."
        self.assertEqual(recap.short(long), "Ida finds the lamp of the lighthouse broken…")
        self.assertEqual(
            recap.short("Mr. Finch loses his boat. Nobody cares."), "Mr. Finch loses his boat."
        )
        self.assertTrue(all(len(recap.short("word " * number)) <= 67 for number in (1, 12, 14, 40)))
        old, new = time.time() - 5 * 86400, time.time() - 60
        self.assertEqual(
            [
                recap.earlier(each)
                for each in ([900, 5000, old], [900, 5000, new], [10, 5000, old], [900, 5000], 700)
            ],
            [860, 900, 0, 900, 700],
        )
        state.config["recap"] = False
        self.assertEqual(recap.earlier([900, 5000, old]), 900)


if __name__ == "__main__":
    unittest.main()
