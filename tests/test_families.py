"""Films that belong together, and pictures that are smaller than their name says."""
import sys
import threading
import time
import unittest
from unittest import mock

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import catalog, library, names, shelf, watch, worth  # noqa: E402


class Families(unittest.TestCase):
    def names(self, *films):
        rows = [
            {"kind": "movie", "title": title, "year": str(year), "file": title, "source": "Local"}
            for title, year in films
        ]
        with mock.patch.object(shelf.catalog, "at_home", return_value=rows), mock.patch.object(
            shelf.catalog, "away", return_value=[]
        ):
            return shelf.families()

    def test_a_series_is_one_folder_and_strangers_are_not(self):
        found = self.names(
            ("Paper Tiger", 2001),
            ("Paper Tiger 2", 2003),
            ("Paper Tiger 3", 2005),
            ("The Last Orchard", 2003),
            ("The Last Ferry", 2021),
        )
        self.assertEqual(
            len({name for key, name in found.items() if "Paper Tiger" in key}), 1, found
        )
        self.assertEqual(sum("Paper Tiger" in key for key in found), 3)
        self.assertFalse(any("Last" in key for key in found), found)


    def told(self, *films):
        """The same, where Wikidata said something: (title, year, series or None, alone)."""
        said = {
            names.movie_key("%s (%s)" % (title, year)): {
                "at": 1, "series": series, "films": [], **({"alone": True} if alone else {})
            }
            for title, year, series, alone in films
            if series is not None
        }
        with mock.patch.dict(shelf._sets, said, clear=True):
            return self.names(*(film[:2] for film in films))

    def test_a_family_stays_together_whatever_wikidata_says_about_one_of_them(self):
        rings = (
            ("The Lord of the Rings The Fellowship of the Ring", 2001),
            ("The Lord Of The Rings The Two Towers", 2002),
            ("The Lord Of The Rings The Return Of The King", 2003),
        )
        usual = "The Lord of the Rings film trilogy", False
        for odd in ((None, False), ("", False), ("", True), ("Middle-earth", False), usual):
            for others in (usual, (None, False), ("", False)):
                for number in range(3):
                    films = [
                        (*film, *(odd if at == number else others))
                        for at, film in enumerate(rings)
                    ]
                    found = self.told(*films)
                    self.assertEqual((len(found), len(set(found.values()))), (3, 1), films)

    def test_a_family_may_be_spelled_in_many_ways(self):
        for films in (
            ("Long River The Start", "The Long River The End"),
            ("Spider-Man Homecoming", "Spider Man Far From Home", "Spider-Man No Way Home"),
            ("Loud & Furious Rome", "Loud and Furious Oslo"),
            (
                "Harry Potter and the Goblet of Fire", "Harry Potter and the Half-Blood Prince",
                "Harry Potter and the Deathly Hallows Part 1",
                "Harry Potter and the Deathly Hallows Part 2"
            ),
        ):
            found = self.names(*((title, 2001) for title in films))
            self.assertEqual((len(found), len(set(found.values()))), (len(films), 1), found)

    def test_strangers_stay_strangers(self):
        films = (
            "The Good Shepherd", "The Good Wife", "The Lost City", "The Lost Boys",
            "American Beauty", "American Psycho", "Star Wars", "Star Wars 2", "Star Trek"
        )
        found = self.names(*((title, 2001) for title in films))
        self.assertEqual(sorted(found), ["movie:Star Wars 2:2001", "movie:Star Wars:2001"])
        found = self.told(
            ("The Secret Life of Walter Mitty", 2013, "", True),
            ("The Secret Life of Pets", 2016, "The Secret Life of Pets", False),
            ("The Secret Life of Pets 2", 2019, "The Secret Life of Pets", False),
        )
        self.assertEqual(len(found), 2, found)

    def test_many_screens_work_it_out_once_and_every_change_counts(self):
        films = [("Paper Tiger", 2001), ("Paper Tiger 2", 2003)]
        with mock.patch.dict(shelf._sets, clear=True), mock.patch.object(
            shelf, "_families", wraps=shelf._families
        ) as made, mock.patch.dict(shelf._sorted, clear=True):
            screens = [
                threading.Thread(target=shelf.families) for _ in range(8)
            ]
            rows = [
                {"kind": "movie", "title": title, "year": str(year), "file": title}
                for title, year in films
            ]
            with mock.patch.object(shelf.catalog, "at_home", return_value=rows), mock.patch.object(
                shelf.catalog, "away", return_value=[]
            ):
                for screen in screens:
                    screen.start()
                for screen in screens:
                    screen.join()
            self.assertEqual(made.call_count, 1)
            self.assertEqual(len(self.names(*films, ("Paper Tiger 3", 2005))), 3)
            shelf._sets["papertiger2001"] = {"at": 1, "series": "Tigers", "films": []}
            self.names(*films)
            self.assertEqual(made.call_count, 3)

    def test_a_large_library_is_sorted_in_a_moment(self):
        films = [("Word%d Name%d Rest" % (n, n % 900), 2000) for n in range(1800)]
        begin = time.time()
        self.names(*films)
        self.assertLess(time.time() - begin, 2)


class Series(unittest.TestCase):
    def setUp(self):
        rows = [
            {"kind": "movie", "title": title, "year": year, "file": title, "extra": ""}
            for title, year in (("Saga One", "2009"), ("Saga Two", "2011"))
        ]
        for each in (
            mock.patch.object(shelf.catalog, "at_home", return_value=rows),
            mock.patch.object(shelf.catalog, "away", return_value=[]),
            mock.patch.object(shelf, "save"),
            mock.patch.dict(shelf._sets, clear=True),
            mock.patch.dict(shelf._failed, clear=True),
        ):
            each.start()
            self.addCleanup(each.stop)

    def test_a_film_dated_a_year_later_elsewhere_is_not_missing(self):
        films = [["Saga One", "2010"], ["Saga Two", "2011"], ["Saga Three", "2013"]]
        shelf._sets["sagatwo2011"] = {"at": 1, "series": "Saga", "films": films}
        self.assertEqual(
            [each["missing"] for each in shelf.sets()], [[{"title": "Saga Three", "year": "2013"}]]
        )

    def test_one_strange_answer_does_not_hold_up_the_others(self):
        for trouble in (KeyError("x"), OSError("no connection")):
            shelf._sets.clear()
            with mock.patch.object(
                shelf, "_series_of", side_effect=[trouble, ("", [])]
            ) as asked, mock.patch.object(shelf.traceback, "print_exc"):
                shelf._look_one()
                shelf._look_one()
            self.assertEqual(
                [call[0][0] for call in asked.call_args_list], ["Saga One", "Saga Two"]
            )
            self.assertTrue(shelf._sets["sagatwo2011"]["alone"])


class Thin(unittest.TestCase):
    def test_the_real_picture_decides(self):
        for wide, high, lies in (
            (1920, 800, False),
            (1280, 720, False),
            (960, 720, False),
            (640, 360, True),
            (720, 576, True),
        ):
            with mock.patch.object(
                watch,
                "_inspect",
                return_value={"video": [{"rest": "h264, yuv420p, %dx%d, 24 fps" % (wide, high)}]},
            ), mock.patch.object(watch, "ready", return_value=True):
                self.assertEqual(bool(worth.lies("/x.mkv", "movie")), lies, (wide, high))


class News(unittest.TestCase):
    def test_a_new_film_on_the_disk_is_noticed_when_the_television_opens(self):
        """Also without Put.io, and five questions in a row are one look."""
        before = catalog.view["version"]
        with mock.patch.object(
            library, "read"
        ) as read, mock.patch.object(catalog, "save_videos"), mock.patch.dict(catalog.view, checked=0), mock.patch.object(
            catalog, "_looked", [0]
        ):
            for _ in range(5):
                catalog.look()
            self.assertEqual(read.call_count, 1)
            self.assertGreater(catalog.view["version"], before)  # the number the screens look at

    def test_screens_that_ask_at_the_same_moment_share_one_look(self):
        with mock.patch.object(
            library, "read", side_effect=lambda: time.sleep(.1)
        ) as read, mock.patch.object(catalog, "save_videos"), mock.patch.dict(
            catalog.view, checked=0
        ), mock.patch.object(catalog, "_looked", [0]):
            screens = [threading.Thread(target=catalog.look) for _ in range(5)]
            for screen in screens:
                screen.start()
            for screen in screens:
                screen.join()
            self.assertEqual(read.call_count, 1)


if __name__ == "__main__":
    unittest.main()
