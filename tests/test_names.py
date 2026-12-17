import sys
import unittest

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import names  # noqa: E402


class Names(unittest.TestCase):
    def test_movies(self):
        for name, expected in {
                "Some.Film.2011.1080p.BluRay.mkv": ("Some Film", "2011"),
                "Blade Runner 2049 (2017).mkv": ("Blade Runner 2049", "2017"),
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
        for path, size in (("Free.Sample.2012.mkv", 90_000_000), ("Sample Course/02.mkv", 90_000_000),
                           ("Sample Course/Sample Pack.zip", 90_000), ("Film/sample/film.mkv", 4_000_000_000)):
            self.assertFalse(names.is_sample(path, size), path)

    def test_clean_names_are_safe(self):
        self.assertEqual(names.clean("../a:b?c.mkv"), "a b c.mkv")
        self.assertEqual(names.clean("..."), "untitled")
        self.assertLessEqual(len(names.clean("1. " + "я" * 300).encode()), 200, "a long name after a dot")
        self.assertLessEqual(len(names.clean("é" * 400 + ".mkv").encode()), 200)


if __name__ == "__main__":
    unittest.main()
