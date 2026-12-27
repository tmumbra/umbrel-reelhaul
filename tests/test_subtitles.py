import os
import sys
import unittest

from fakes import APP, EPISODE, SUBTITLE, AppTest, putio_file

sys.path.insert(0, APP)
from reelhaul.subtitles import owner, saved_name  # noqa: E402

FILM = "Some.Film.2011.1080p.mkv"


class Names(unittest.TestCase):
    def test_the_name_emby_needs(self):
        for name, expected in {
            "English.srt": ".en.srt",
            "2_English.srt": ".en.srt",
            "fre.srt": ".fr.srt",
            "SDH.eng.HI.srt": ".en.sdh.srt",
            "Brazilian Portuguese.srt": ".pt-BR.srt",
            "pt-BR.srt": ".pt-BR.srt",
            "eng.forced.srt": ".en.forced.srt",
            "hi.srt": ".hi.srt",
            "Some Film (2011).srt": ".srt",
            "Some.Film.2011.720p.ita.srt": ".it.srt",
            "Some.Film.2011.1080p.srt": ".srt",
            "Some.Film.2011.1080p.English(Commentary).srt": ".English(Commentary).srt",
        }.items():
            self.assertEqual(
                saved_name(name, FILM, FILM, {}), "Some.Film.2011.1080p" + expected, name
            )

    def test_two_in_one_language_keep_apart(self):
        taken = {}
        names = [
            saved_name(name, FILM, FILM, taken)
            for name in ("2_English.srt", "3_English.srt", "eng.idx", "eng.sub")
        ]
        self.assertEqual(
            names,
            [
                "Some.Film.2011.1080p" + end
                for end in (".en.srt", ".English(2).srt", ".English(3).idx", ".English(3).sub")
            ],
        )

    def test_whose_subtitle_it_is(self):
        show = [
            {"name": "Cool.Show.S01E01.mkv"},
            {"name": "Cool.Show.S01E02.mkv"},
            {"name": "Gag Reel.mkv", "extra": "Gag Reel"},
        ]
        for name, path, expected in (
            ("Cool.Show.S01E02.en.srt", [], 1),
            ("cool show 1x02 english.srt", [], 1),
            ("2_English.srt", ["Subs", "Cool.Show.S01E01"], 0),
            ("English.srt", [], None),
            ("Other.Show.S01E01.srt", [], None),
            ("Cool.Show.S01E03.srt", [], None),
            ("Gag Reel.srt", [], 2),
        ):
            self.assertEqual(owner(name, path, show), expected, name)
        film = [{"name": "Film 1.mkv"}]
        for name, expected in (
            ("Film 10.srt", None),
            ("Film 1-en.srt", 0),
            ("English.srt", 0),
            ("Other.Film.2001.srt", None),
        ):
            self.assertEqual(owner(name, [], film), expected, name)
        self.assertIsNone(owner("English.srt", [], film, alone_is_enough=False))


class FromTheClouds(AppTest):
    def test_putio_brings_the_subs_folder(self):
        self.services.putio = {
            f["id"]: f
            for f in (
                putio_file(50, "Some.Film.2011.1080p", b"", 0, "FOLDER"),
                putio_file(51, "Subs", b"", 50, "FOLDER"),
                putio_file(52, "Other things", b"", 50, "FOLDER"),
                putio_file(60, FILM, EPISODE, 50),
                putio_file(61, "2_English.srt", SUBTITLE, 51, "TEXT"),
                putio_file(62, "ita.srt", SUBTITLE + b"2", 50, "TEXT"),
                putio_file(63, "French.srt", SUBTITLE, 52, "TEXT"),
                putio_file(64, "German.srt", SUBTITLE, 0, "TEXT"),
            )
        }
        self.connect("putio")
        job = self.pull("putio:60", delete=True)
        folder = "Movies/Some Film (2011)/Some.Film.2011.1080p"
        self.assertEqual(
            sorted(job["files"]), [folder + end for end in (".en.srt", ".it.srt", ".mkv")]
        )
        self.assertTrue(job["gone"])
        self.assertEqual(
            sorted(i for i, f in self.services.putio.items() if f["file_type"] == "TEXT"), [63, 64]
        )

    def test_a_season_with_a_subs_folder(self):
        self.services.offcloud = {
            "season": (
                "Nice.Show.S01",
                [
                    ("Nice.Show.S01/Nice.Show.S01E01.mkv", EPISODE),
                    ("Nice.Show.S01/Nice.Show.S01E02.mkv", EPISODE + b"2"),
                    ("Nice.Show.S01/Subs/Nice.Show.S01E01/2_English.srt", SUBTITLE),
                    ("Nice.Show.S01/Subs/Nice.Show.S01E02/2_English.srt", SUBTITLE + b"2"),
                    ("Nice.Show.S01/strange.srt", SUBTITLE + b"3"),
                ],
            )
        }
        self.connect("offcloud")
        files = self.pull("offcloud:season")["files"]
        self.assertEqual(
            sorted(os.path.basename(name) for name in files),
            [
                "Nice.Show.S01E01.en.srt",
                "Nice.Show.S01E01.mkv",
                "Nice.Show.S01E02.en.srt",
                "Nice.Show.S01E02.mkv",
                "strange.srt",
            ],
        )
        self.assertEqual(
            self.read("TV/Nice Show/Season 01/Nice.Show.S01E02.en.srt"), SUBTITLE + b"2"
        )

    def test_parts_get_an_episode_number(self):
        self.services.offcloud = {
            "saga": (
                "Some.Saga.2016.S01.1080p",
                [
                    ("Some.Saga.2016.S01.1080p/Some.Saga.Part.1.mkv", EPISODE),
                    ("Some.Saga.2016.S01.1080p/Some.Saga.Part.1.en.srt", SUBTITLE),
                    ("Some.Saga.2016.S01.1080p/Some.Saga.Part.2.mkv", EPISODE + b"2"),
                ],
            )
        }
        self.connect("offcloud")
        folder = "TV/Some Saga (2016)/Season 01/S01E0"
        self.assertEqual(sorted(self.pull("offcloud:saga")["files"]), [folder + end for end in (
            "1 - Some.Saga.Part.1.en.srt", "1 - Some.Saga.Part.1.mkv", "2 - Some.Saga.Part.2.mkv")])
        self.assertEqual(self.files()["offcloud:saga"]["why"], "Already on your disk")


if __name__ == "__main__":
    unittest.main()
