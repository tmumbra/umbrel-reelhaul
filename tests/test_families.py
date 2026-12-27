"""Films that belong together, and pictures that are smaller than their name says."""
import sys
import unittest
from unittest import mock

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import catalog, library, shelf, watch, worth  # noqa: E402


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


if __name__ == "__main__":
    unittest.main()
