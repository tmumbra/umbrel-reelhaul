import sys
import unittest

from fakes import APP, EPISODE, SUBTITLE, AppTest, putio_file

sys.path.insert(0, APP)
from reelhaul.identify import agree, identify_all  # noqa: E402

PACK = "Some Show (1994) Season 1-10 S01-S10 (1080p BluRay x265)"


def identify(*files, **more):
    """Each file is "folder / folder / name"."""
    parts = [file.split(" / ") for file in files]
    found = identify_all([{"name": p[-1], "path": p[:-1], "group": "cloud"} for p in parts], **more)
    agree(found)
    return found


def short(what):
    return what["kind"], what["shown"], what["year"], what["season"], what["episode"], what["extra"]


class Identify(unittest.TestCase):
    def check(self, name, *expected, **more):
        self.assertEqual(short(identify(name, **more)[0]), expected, name)

    def test_extras_belong_to_their_show(self):
        self.check(
            "stuff / Some Show (1994) / %s / Featurettes / Season 9 / Gag Reel_new.mkv" % PACK,
            "tv", "Some Show", "1994", 9, 0, "Gag Reel"
        )
        self.check(
            "%s / Featurettes / Bonus Disc / A Look Back.mkv" % PACK, "tv", "Some Show", "1994", 0,
            0, "A Look Back"
        )
        self.check("%s / Featurettes / Season 7 / Extended Episodes - S07E13 - The One.mkv" % PACK,
                   "tv", "Some Show", "1994", 7, 0, "Extended Episodes - S07E13 - The One")

    def test_extras_belong_to_their_movie(self):
        self.check("Films / Some Film (2006) (1080p BluRay) / Featurettes / Who is Bill.mkv",
                   "movie", "Some Film", "2006", 0, 0, "Who is Bill")

    def test_parts_of_a_series_are_episodes(self):
        self.check(
            "TV / Some.Saga.2016.S01.1080p.WEB / Some.Saga.Part.2.The.Race.1080p.mkv", "tv",
            "Some Saga", "2016", 1, 2, ""
        )

    def test_one_show_has_one_name(self):
        found = identify(
            "stuff / Some Show (1994) / %s / Season 10 / Some Show (1994) - S10E01 - One.mkv" % PACK,
            "Some.Show.S10.720p / some.show.s10e02.720p.mkv",
            "some.show.1994.s10e03.mkv",
            "%s / Featurettes / Season 1 / Bloopers.mkv" % PACK,
        )
        self.assertEqual({short(what)[:3] for what in found}, {("tv", "Some Show", "1994")})

    def test_the_folder_writes_the_name_best(self):
        self.check("Show St. Night: Again (2022) / show.st.night.again.s04e01.1080p.mkv",
                   "tv", "Show St. Night: Again", "2022", 4, 1, "")

    def test_two_shows_with_one_name_stay_apart(self):
        found = identify("Twin.Show.2004.S01E01.mkv", "Twin.Show.2021.S01E01.mkv")
        self.assertEqual(
            [what["shown"] for what in found], ["Twin Show (2004)", "Twin Show (2021)"]
        )

    def test_movies_are_found_in_any_folder(self):
        for folder in ("", "TV / ", "stuff / deep / ", "Movies / "):
            self.check(folder + "Some.Film.2011.1080p.mkv", "movie", "Some Film", "2011", 0, 0, "")
        self.check(
            "stuff / The Sequel 2 (2026) [1080p] / sequel.mkv", "movie", "The Sequel 2", "2026", 0,
            0, ""
        )
        self.check(
            "Open Season 2 (2008) 1080p / open season.mkv", "movie", "Open Season 2", "2008", 0, 0,
            ""
        )
        self.check("Films / Trailer Park Night.mkv", "movie", "Trailer Park Night", "", 0, 0, "")

    def test_it_asks_only_when_nothing_is_clear(self):
        asks = {
            "new / video1.mkv": "new",
            "Some Thing Episode 2.mkv": "something",
            "Plain name.mkv": "",
            "Some.Film.2011.mkv": "",
            "Movies / 01.mkv": "",
            "Some Show (2001) / video1.mkv": "",
        }
        for name, ask in asks.items():
            self.assertEqual(identify(name)[0]["ask"], ask, name)
        self.check(
            "Some Thing Episode 2.mkv",
            "tv",
            "Some Thing",
            "",
            1,
            2,
            "",
            answers={"something": "tv"},
        )
        self.check(
            "Some Thing Episode 2.mkv",
            "movie",
            "Some Thing Episode 2",
            "",
            0,
            0,
            "",
            answers={"something": "movie"},
        )


class InTheApp(AppTest):
    def putio(self, *files):
        self.services.putio = {f["id"]: f for f in files}
        self.connect("putio")
        return self.files()

    def folders(self):
        return (
            putio_file(50, "Some Show (1994)", b"", 0, "FOLDER"),
            putio_file(51, "Season 2", b"", 50, "FOLDER"),
            putio_file(52, "Featurettes", b"", 50, "FOLDER"),
        )

    def test_extras_are_saved_with_their_show(self):
        files = self.putio(*self.folders(), putio_file(60, "Some.Show.S02E01.mkv", EPISODE, 51),
                           putio_file(61, "Gag Reel.mkv", EPISODE + b"2", 52),
                           putio_file(62, "Gag Reel.srt", SUBTITLE, 52, "TEXT"))
        self.assertEqual(
            (files["putio:61"]["title"], files["putio:61"]["extra"]), ("Some Show", "Gag Reel")
        )
        self.assertEqual(
            self.pull("putio:61")["files"],
            ["TV/Some Show (1994)/Extras/Gag Reel.mkv", "TV/Some Show (1994)/Extras/Gag Reel.srt"],
        )
        self.assertEqual(
            self.pull("putio:60")["files"], ["TV/Some Show (1994)/Season 02/Some.Show.S02E01.mkv"]
        )
        self.assertTrue(self.files()["putio:60"]["have"])

    def test_a_double_file_is_shown_once(self):
        files = self.putio(*self.folders(), putio_file(60, "Some.Show.S02E01.mkv", EPISODE, 51),
                           putio_file(61, "Some.Show.S02E01.mkv", EPISODE),
                           putio_file(62, "Some.Show.S02E01.mkv", EPISODE + b"other version"))
        self.assertEqual(
            sorted((f["copies"], f["copy"]) for f in files.values()),
            [(1, False), (1, True), (2, False)],
        )

    def test_an_answer_is_remembered(self):
        files = self.putio(
            putio_file(60, "Some Thing Episode 2.mkv", EPISODE),
            putio_file(61, "Film.2001.mkv", EPISODE),
        )
        self.assertTrue(files["putio:60"]["ask"])
        for key, kind in (
            ("putio:60", "other"), ("putio:61", "tv"), ("putio:99", "tv"), (None, "tv")
        ):
            self.assertEqual(self.post("/api/sort", {"key": key, "kind": kind})[0], 400)
        self.assertEqual(self.post("/api/sort", {"key": "putio:60", "kind": "tv"})[0], 200)
        self.stop()
        self.start()
        file = self.files()["putio:60"]
        self.assertEqual((file["kind"], file["title"], file["ask"], file["to"]),
                         ("tv", "Some Thing", "", "TV/Some Thing/Season 01"))


if __name__ == "__main__":
    unittest.main()
