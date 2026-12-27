import sys
import unittest

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import names  # noqa: E402


class Names(unittest.TestCase):
    def test_folder_names(self):
        for name, expected in {
            "Some.Show.S02.COMPLETE.1080p.WEB-DL": "Some Show, Season 2",
            "Some Show (2011) Season 1-10 S01-S10 (1080p BluRay)": "Some Show, Seasons 1-10",
            "Some.Show.2011.S03.1080p.WEB": "Some Show, Season 3",
            "Some.Show.S01E07.1080p.WEB": "Some Show, Season 1, Episode 7",
            "1923.S01.1080p.WEB": "1923, Season 1",
            "Some Film (2011) [1080p] [5.1]": "Some Film",
            "Open Season 2 (2008) 1080p": "Open Season 2",
            "Season 9": "Season 9",
            "S11": "Season 11",
            "my.folder": "my.folder",
            "Holiday 2019": "Holiday 2019",
        }.items():
            self.assertEqual(names.folder_name(name), expected, name)

    def test_movies(self):
        for name, expected in {
                "Some.Film.2011.1080p.BluRay.mkv": ("Some Film", "2011"),
                "Example Film 2049 (2017).mkv": ("Example Film 2049", "2017"),
                "1917.1080p.mkv": ("1917", ""),
                "Plain name.mp4": ("Plain name", ""),
                "Film.720p.WEB.mkv": ("Film", "")}.items():
            self.assertEqual(names.movie_name(name), expected, name)

    def test_episodes(self):
        self.assertEqual(names.episode("Cool.Show.S02E03.1080p.mkv"), ("Cool Show", 2, 3))
        self.assertEqual(names.episode("Cool Show 2x03.mkv"), ("Cool Show", 2, 3))
        self.assertIsNone(names.episode("Some.Film.2011.1080p.mkv"))

    def test_samples(self):
        self.assertTrue(names.is_sample("Film/sample/film-sample.mkv", 30_000_000))
        self.assertTrue(names.is_sample("film-sample.mkv", 30_000_000))
        for path, size in (
            ("Free.Sample.2012.mkv", 90_000_000),
            ("Sample Course/02.mkv", 90_000_000),
            ("Sample Course/Sample Pack.zip", 90_000),
            ("Film/sample/film.mkv", 4_000_000_000),
        ):
            self.assertFalse(names.is_sample(path, size), path)

    def test_clean_names_are_safe(self):
        self.assertEqual(names.clean("../a:b?c.mkv"), "a b c.mkv")
        self.assertEqual(names.clean("..."), "untitled")
        self.assertLessEqual(
            len(names.clean("1. " + "я" * 300).encode()), 200, "a long name after a dot"
        )
        self.assertLessEqual(len(names.clean("é" * 400 + ".mkv").encode()), 200)


if __name__ == "__main__":
    unittest.main()
