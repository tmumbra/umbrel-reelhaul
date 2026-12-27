import os
import shutil
import sys
import tempfile
import time
import unittest
from unittest import mock

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import casting, net, state, taste, watch  # noqa: E402

FILM = {"kind": "movie", "title": "A", "year": "2011"}
NAME = "movie:A:2011"


class Audition(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.folder)
        for each in (
            mock.patch.object(watch, "STATE_DIR", self.folder),
            mock.patch.object(state, "STATE_DIR", self.folder),
            mock.patch.object(taste, "_titles", lambda: {NAME: "local:a.mkv"}),
            mock.patch.dict(casting._known, clear=True),
            mock.patch.dict(taste._known, clear=True),
            mock.patch.object(casting, "_REST", 0),
        ):
            each.start()
            self.addCleanup(each.stop)
        casting._ready.set()
        taste._ready.set()

    def _shots(self, may=lambda: True, long=6000):
        seconds = []
        def shoot(path, second, out):
            seconds.append(second)
            with open(out, "wb") as f:
                f.write(b"picture")
            return True
        with mock.patch.object(
            watch, "_inspect", lambda path: {"duration": long, "text": [], "video": [{"rest": ""}]}
        ), mock.patch.object(watch, "_texts", lambda *_: []), mock.patch.object(casting, "_shoot", shoot), mock.patch.object(casting, "_may", may):
            return casting.learn(NAME, {"file": "a.mkv"}), seconds

    def _here(self):
        return sorted(name[:-4] for name in os.listdir(casting._folder()) if name.endswith(".jpg"))

    def test_one_picture_stays_and_the_others_go(self):
        casting.ask(FILM)
        self.assertEqual(casting._next({NAME: {}}), NAME)
        found, seconds = self._shots()
        self.assertTrue(found)
        self.assertEqual(len(seconds), casting.SHOTS)
        self.assertTrue(all(300 <= second <= 2040 for second in seconds))  # the first third only
        shots = casting.for_screens()["casting"][NAME]
        self.assertEqual(sorted(shots), self._here())
        self.assertIsNone(casting._next({NAME: {}}))
        for wrong in (
            {"shot": "0" * 16, "face": [.5, .5, .2, .1, 0, 0]},
            {"shot": shots[0]},
            {"shot": shots[0], "face": [.5, 2, .2, .1, 0, 0]},
            {"shot": shots[0], "face": [.5, .5, .2]},
            {"shot": shots[0], "face": [.5, .5, .2, .1, 0, 0], "title": "Z"},
        ):
            self.assertRaises(net.Problem, casting.choose, dict(FILM, **wrong))
        casting.choose(dict(FILM, shot=shots[3], face=[.5, .4, .2, .1, 0, 0]))
        self.assertEqual(self._here(), [shots[3]])
        told = casting.for_screens()
        self.assertEqual(
            (told["stars"], told["casting"]), ({NAME: [shots[3], .5, .4, .2, .1, 0, 0]}, {})
        )
        self.assertEqual(casting.picture(shots[3]), (b"picture", "image/jpeg"))
        self.assertRaises(
            net.Problem, casting.choose, dict(FILM, shot=shots[3], face=[.5, .4, .2, .1, 0, 0])
        )
        self.assertIsNone(casting._next({NAME: {}}))

    def test_nobody_good_enough_leaves_nothing_behind(self):
        casting.ask(dict(FILM, sure=True))
        self._shots()
        casting.choose(FILM)
        self.assertEqual(self._here(), [casting.for_screens()["scenes"][NAME]])  # for its card
        self.assertEqual(casting.for_screens()["asked"], [NAME])
        self.assertEqual(casting._next({NAME: {}}), NAME)  # one more audition, with other moments
        first = casting._known[NAME]["rounds"]
        _, seconds = self._shots()
        self.assertEqual((first, seconds[0], len(seconds)), (1, 300, casting.SHOTS))
        casting.choose(FILM)
        self.assertEqual(
            (self._here(), casting._next({NAME: {}})),
            ([casting.for_screens()["scenes"][NAME]], None)
        )

    def test_what_stands_on_the_screens_comes_first(self):
        other = "movie:B:2012"
        casting._known[other] = {"asked": 1}
        self.assertEqual(casting._next({other: {}, NAME: {}}), other)
        self.assertEqual(casting._next({other: {}, NAME: {}}, {NAME}), NAME)
        self._shots()
        self.assertIn(casting.for_screens()["scenes"][NAME], self._here())  # at once, on its card

    def test_a_scene_waits_for_somebody(self):
        self._shots()
        scene = casting.for_screens()["casting"][NAME][2]
        casting.choose(dict(FILM, shot=scene, face=[.5, .5, 0, 0, 0, 0]))
        self.assertEqual((self._here(), casting._next({NAME: {}})), ([scene], NAME))
        self._shots()
        # it stays on the screen meanwhile
        self.assertEqual(casting.for_screens()["stars"][NAME][0], scene)
        shots = casting.for_screens()["casting"][NAME]
        casting.choose(dict(FILM, shot=shots[1], face=[.5, .5, .2, .1, .12, 0]))
        self.assertEqual((self._here(), casting._next({NAME: {}})), ([shots[1]], None))

    def test_every_film_gets_its_turn(self):
        other = "movie:B:2012"
        self.assertEqual(casting._next({other: {}, NAME: {}}), other)
        casting.ask(FILM)
        self.assertEqual(casting._next({other: {}, NAME: {}}), NAME)  # somebody looked at it
        # an older app did not look for the hair
        casting._known[NAME] = {"star": ["0" * 16, .5, .5, .2]}
        self.assertEqual(casting._next({NAME: {}}), NAME)

    def test_it_stops_at_once_when_it_gets_warm(self):
        casting.ask(FILM)
        cool = iter([True, True, False])
        found, seconds = self._shots(lambda: next(cool))
        self.assertFalse(found)
        self.assertEqual((len(seconds), self._here()), (2, []))
        self.assertEqual(casting._next({NAME: {}}), NAME)  # another night

    def test_the_film_comes_before_the_poster(self):
        self._shots()
        taste.face(dict(FILM, face=[.5, .5, .45]))  # what an older app says when it saw nobody
        self.assertEqual(taste.for_screens()["faces"], {})
        taste.face(dict(FILM, face=[.5, .5, .3]))
        self.assertEqual(
            (len(self._here()), len(casting.for_screens()["casting"][NAME])),
            (casting.SHOTS, casting.SHOTS),
        )

    def test_a_browser_waits_for_better_eyes(self):
        casting.ask(FILM)
        self._shots()
        self.assertEqual((casting.for_screens()["late"], casting.for_screens()["asked"]), ([], []))
        with mock.patch.object(time, "time", lambda now=time.time(): now + casting.PATIENCE + 5):
            self.assertEqual(casting.for_screens()["late"], [NAME])

    def test_the_moments_are_where_somebody_speaks(self):
        cues = [
            (10, 12, "Pass me the salt, please."),
            (20, 26, "I have been waiting here since the war."),
            (30, 38, "[A door closes in the distance]"),
            (90, 95, "Too late for this one."),
        ]
        self.assertEqual(casting._speaks(cues, 0, 60), 23)
        self.assertIsNone(casting._speaks(cues, 28, 60))

    def test_no_picture_without_a_proper_name(self):
        for wrong in (None, "", "../casting", "0123"):
            self.assertIsNone(casting.picture(wrong))


if __name__ == "__main__":
    unittest.main()
