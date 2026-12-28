"""One film gets the best poster there is, once, and every screen asks for it in one place."""
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import casting, catalog, sharper, stage, state, taste  # noqa: E402

FILM = {
    "kind": "movie", "title": "Some Film", "year": "2011", "file": "Movies/A.mkv", "name": "A.mkv",
    "season": 0, "episode": 0, "extra": "", "size": 5,
}
NAME = "movie:Some Film:2011"


def jpeg(wide, high):
    """The beginning of a photo: a note first, and then its size."""
    return (
        b"\xff\xd8\xff\xe0\x00\x04ab\xff\xc0\x00\x11\x08"
        + high.to_bytes(2, "big") + wide.to_bytes(2, "big") + bytes(12)
    )


def png(wide, high):
    return (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        + wide.to_bytes(4, "big") + high.to_bytes(4, "big") + bytes(5)
    )


class Sharper(unittest.TestCase):
    def setUp(self):
        self.folder, self.small, self.large = tempfile.mkdtemp(), jpeg(250, 370), jpeg(600, 900)
        self.addCleanup(shutil.rmtree, self.folder)
        self.asked = []
        for thing, name, new in (
            (state, "STATE_DIR", self.folder),
            (stage, "FOLDER", os.path.join(self.folder, "art")),
            (stage, "small", lambda *title: self.small and stage._any(self.small)),
            (stage, "picture", self.picture),
            (sharper.calm, "rested", lambda: True),
            (sharper.watch, "busy", lambda: False),
            (catalog, "at_home", lambda: [FILM]),
            (catalog, "away", lambda: []),
        ):
            change = mock.patch.object(thing, name, new)
            change.start()
            self.addCleanup(change.stop)
        for known in (taste._known, casting._known, sharper._later):
            change = mock.patch.dict(known, clear=True)
            change.start()
            self.addCleanup(change.stop)

    def picture(self, key, what):
        self.asked.append((key, what))
        return self.large and stage._any(self.large)

    def shown(self):
        picture, stays = sharper.get("movie", "Some Film", "2011")
        return picture and picture[0], stays

    def test_the_small_one_shows_until_the_large_one_is_there(self):
        self.assertEqual(self.shown(), (self.small, False))
        self.assertTrue(sharper._next())
        self.assertEqual(self.shown(), (self.large, True))
        self.assertFalse(sharper._next())
        self.assertEqual(self.asked, [("local:Movies/A.mkv", "poster")])

    def test_a_wide_or_a_smaller_picture_takes_no_place(self):
        for self.large in (jpeg(1280, 720), jpeg(200, 300), png(364, 274), b"GIF8 nothing"):
            shutil.rmtree(sharper._folder(), ignore_errors=True)
            self.assertTrue(sharper._next())
            self.assertEqual(self.shown(), (self.small, True))

    def test_one_that_is_made_for_a_wall_is_made_for_a_screen(self):
        self.large, light = jpeg(2000, 3000), jpeg(1000, 1500)
        with mock.patch.object(stage, "_light", lambda data: light):
            sharper._next()
        self.assertEqual(self.shown(), (light, True))

    def test_one_that_is_hardly_larger_changes_nothing(self):
        self.large = jpeg(260, 385)
        sharper._next()
        self.assertEqual(self.shown(), (self.small, True))

    def test_the_face_is_only_looked_for_again_on_another_poster(self):
        for self.large, again in ((jpeg(200, 300), False), (jpeg(600, 900), True)):
            taste._keep(NAME, face=[.5, .3, .2], kinds=["Action"])
            taste._keep(NAME, again=False, sharp=False)
            casting._keep(NAME, {"asked": 1, "sure": True, "star": ["x", .5, .3, .2, .1, 0, 0]})
            sharper._next()
            self.assertEqual(NAME not in taste.for_screens()["faces"], again)
            self.assertEqual(NAME not in casting.for_screens()["asked"], again)
            for list_ in "sharp", "again":
                self.assertEqual(NAME in taste.for_screens()[list_], again)
            self.assertIn(NAME, taste.for_screens()["kinds"])
            self.assertIn(NAME, casting.for_screens()["stars"])
            shutil.rmtree(sharper._folder())

    def test_until_somebody_looked_the_face_is_where_it_was(self):
        taste._keep(NAME, face=[.5, .3, .2])
        taste.new_poster(NAME)
        self.assertEqual(taste.for_screens()["was"], {NAME: [.5, .3, .2]})
        taste.looked(NAME)
        self.assertEqual(taste.for_screens()["was"], {})

    def test_somebody_who_looked_at_the_new_poster_says_so(self):
        body = {"kind": "movie", "title": "Some Film", "year": "2011"}
        for say in (lambda: casting.ask(body), lambda: taste.face(dict(body, face=[.5, .3, .2]))):
            taste.new_poster(NAME)
            self.assertEqual(taste.for_screens()["again"], [NAME])
            say()
            self.assertEqual(taste.for_screens()["again"], [])
            self.assertEqual(taste.for_screens()["sharp"], [NAME])

    def test_nothing_happens_while_it_is_warm_or_somebody_watches(self):
        with mock.patch.object(sharper.calm, "rested", lambda: False):
            self.assertFalse(sharper._next())
        with mock.patch.object(sharper.watch, "busy", lambda: True):
            self.assertFalse(sharper._next())
        self.assertEqual(self.asked, [])

    def test_it_begins_when_the_other_pictures_fill_their_room(self):
        os.makedirs(stage.FOLDER)
        with open(os.path.join(stage.FOLDER, "other"), "wb") as f:
            f.write(bytes(500))
        with mock.patch.object(stage, "ROOM", 500):
            self.assertTrue(sharper._next())
        self.assertEqual(self.shown(), (self.large, True))

    def test_the_posters_of_what_is_gone_make_room(self):
        with mock.patch.object(sharper, "ROOM", 10):
            sharper._keep(("movie", "Gone Film", "1999"), self.large)
            self.assertTrue(sharper._next())
            self.assertEqual(self.shown(), (self.large, True))
            other = dict(FILM, title="Other Film", file="Movies/B.mkv")
            with mock.patch.object(catalog, "at_home", lambda: [FILM, other]):
                self.assertFalse(sharper._next())
        self.assertEqual(len(os.listdir(sharper._folder())), 1)
        self.assertEqual(len(self.asked), 1)

    def test_one_that_nobody_has_is_not_asked_for_all_the_time(self):
        self.large = None
        self.assertTrue(sharper._next())
        self.assertFalse(sharper._next())
        self.assertEqual(self.shown(), (self.small, False))
        self.assertEqual(len(self.asked), 1)

    def test_a_question_that_makes_no_sense(self):
        for wrong in ((None, None, None), ("music", "Some Film", ""), ("movie", 7, "")):
            self.assertEqual(sharper.get(*wrong), (None, False))
        self.assertEqual(sharper.size(b"\xff\xd8\xff"), (0, 0))
        self.assertEqual(sharper.size(b""), (0, 0))


if __name__ == "__main__":
    unittest.main()
