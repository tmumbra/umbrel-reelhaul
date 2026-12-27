"""Missing episodes, what could be cleaned up, better versions and subtitles."""
import time
import unittest

from fakes import EPISODE
from test_search import SHOW, Search, result

PAST, FUTURE = "2020-01-01", "2090-01-01"


class Extras(Search):
    def setUp(self):
        super().setUp()
        self.choose("alpha")
        self.on()

    def start(self, **settings):
        super().start(**dict({"SCHEDULE_SECONDS": "0.3"}, **settings))

    def look(self):
        self.post("/api/refresh", {})
        return self.get("/api/files")

    def files(self, mark):
        return sorted(
            file["name"]
            for file in self.look()["files"]
            if file["source"] == "Local" and file[mark]
        )

    def downloads(self):
        return sorted(item["name"] for item in self.get("/api/status")["home"]["items"])

    def magnets(self):
        return len(self.get("/api/status")["home"]["items"])

    # ---------- missing episodes ----------
    def own(self, *episodes, title="Cool Show", quality="1080p"):
        for season, number in episodes:
            self.put(
                "TV/%s/Season %02d/%s.S%02dE%02d.%s.mkv" % (
                    title, season, title.replace(" ", "."), season, number, quality
                ),
                EPISODE,
            )

    def missing(self, title="Cool Show"):
        self.post("/api/options", {"missing": True})
        return self.until(lambda: self.get("/api/files")["missing"].get(title))

    def test_gaps_are_found_and_the_future_is_not_one(self):
        self.services.shows = {
            "Cool Show": [
                [1, 1, PAST], [1, 2, PAST], [1, 3, PAST], [2, 1, PAST], [2, 2, PAST], [2, 3, FUTURE]
            ]
        }
        self.own((1, 1), (1, 3))
        self.look()
        self.assertEqual(
            self.missing(),
            [
                {"season": 1, "episodes": [2], "whole": False},
                {"season": 2, "episodes": [1, 2], "whole": True},
            ],
        )
        self.post("/api/options", {"missing": False})
        self.assertEqual(self.get("/api/files")["missing"], {})

    def test_two_episodes_in_one_file_are_both_there(self):
        self.services.shows = {"Cool Show": [[1, 1, PAST], [1, 2, PAST], [1, 3, PAST]]}
        self.put("TV/Cool Show/Season 01/Cool.Show.S01E01-E02.1080p.mkv", EPISODE)
        self.look()
        self.assertEqual(self.missing(), [{"season": 1, "episodes": [3], "whole": False}])

    def test_another_show_or_another_numbering_says_nothing(self):
        self.services.shows = {
            "Cool Show Extra": [[1, 1, PAST], [1, 2, PAST]],
            "Odd Show": [[1, 1, PAST], [1, 2, PAST], [2, 1, PAST]],
            "Third Show": [[1, 1, PAST], [1, 2, PAST]],
        }
        self.own((1, 1))
        self.own((1, 1), (1, 14), title="Odd Show")
        self.own((1, 1), title="Third Show")
        self.look()
        self.missing("Third Show")
        time.sleep(.5)
        found = self.get("/api/files")["missing"]
        self.assertNotIn("Cool Show", found)
        self.assertEqual(found.get("Odd Show"), [{"season": 2, "episodes": [1], "whole": True}])

    def test_missing_episodes_are_downloaded_once(self):
        self.own((1, 1))
        self.look()
        self.finder.results = [
            result(1, "Cool.Show.S01E02.1080p", SHOW),
            result(2, "Cool.Show.S01E03.1080p", SHOW),
            result(3, "Cool.Show.S01E09.1080p", SHOW),
        ]
        self.engine.finished = False
        code, answer = self.post(
            "/api/schedule/episodes", {"title": "Cool Show", "episodes": [[1, 2], [1, 3], [1, 4]]}
        )
        self.assertEqual(code, 200, answer)
        self.until(lambda: self.magnets() == 2)
        self.until(lambda: self.get("/api/status")["schedule"][0]["only"] == [[1, 4]])
        self.finder.results.append(result(4, "Cool.Show.S01E04.1080p", SHOW))
        self.until(lambda: not self.get("/api/status")["schedule"])
        self.assertEqual(self.magnets(), 3)

    def test_gaps_come_with_a_download(self):
        self.services.shows = {
            "Cool Show": [[1, n, PAST] for n in (1, 2, 3)] + [[2, 1, PAST], [2, 2, PAST]]
        }
        self.own((1, 1))
        self.look()
        self.missing()
        self.engine.finished = False
        self.finder.results = [
            result(1, "Cool.Show.S01E02.720p", SHOW),
            result(2, "Cool.Show.S01E02.1080p", SHOW),
            result(3, "Cool.Show.S02.1080p", SHOW),
            result(4, "Other.Show.S01E03.1080p", SHOW),
        ]
        lines = self.post("/api/missing", {"title": "Cool Show"})[1]["result"]
        self.assertEqual(
            [
                (
                    line["season"],
                    line["episodes"],
                    line["whole"],
                    (line["version"] or {}).get("quality"),
                    line["coming"],
                )
                for line in lines
            ],
            [
                (1, [2], False, "1080p", False),
                (1, [3], False, None, False),
                (2, [1, 2], True, "1080p", False),
            ],
        )
        asked = len(self.finder.asked)
        self.assertEqual(
            self.post("/api/search/download", {"id": lines[0]["version"]["id"]})[0], 200
        )
        again = self.post("/api/missing", {"title": "Cool Show"})[1]["result"]
        self.assertEqual([line["coming"] for line in again], [True, False, False])
        self.assertEqual(len(self.finder.asked), asked)  # remembered
        self.assertEqual(
            self.post("/api/schedule/episodes", {"title": "Cool Show", "episodes": [[1, 3]]})[0],
            200,
        )
        again = self.post("/api/missing", {"title": "Cool Show"})[1]["result"]
        self.assertEqual([line["coming"] for line in again], [True, True, False])
        self.assertEqual(self.post("/api/missing", {"title": "Nobody"})[0], 400)

    def test_an_episode_that_arrives_starts_no_new_search(self):
        self.services.shows = {"Cool Show": [[1, n, PAST] for n in (1, 2, 3)]}
        self.own((1, 1))
        self.look()
        self.missing()
        self.finder.results = [
            result(1, "Cool.Show.S01E02.1080p", SHOW), result(2, "Cool.Show.S01E03.1080p", SHOW)
        ]
        self.assertEqual(
            len(
                self.post(
                    "/api/missing", {"title": "Cool Show", "season": 1, "looks": 0}
                )[1]["result"]
            ),
            2,
        )
        asked = len(self.finder.asked)
        self.own((1, 2))
        self.look()
        lines = self.post(
            "/api/missing", {"title": "Cool Show", "season": 1, "looks": 0}
        )[1]["result"]
        self.assertEqual([line["episodes"] for line in lines], [[3]])
        self.assertEqual(len(self.finder.asked), asked)
        self.assertEqual(self.post("/api/missing", {"title": "Cool Show", "season": 2})[0], 400)

    def test_what_was_not_looked_for_yet_says_so(self):
        self.services.shows = {"Cool Show": [[1, n, PAST] for n in range(1, 6)]}
        self.own((1, 1))
        self.look()
        self.missing()
        self.finder.results = []
        ask = lambda looks: [
            bool(line.get("later"))
            for line in self.post(
                "/api/missing", {"title": "Cool Show", "season": 1, "looks": looks}
            )[1]["result"]
        ]
        self.assertEqual(ask(0), [True] * 4)
        self.assertEqual(ask(3), [False] * 3 + [True])
        self.assertEqual(ask(3), [False] * 4)

    def test_a_whole_season_is_one_download(self):
        self.finder.results = (
            [result(1, "Cool.Show.S02.1080p", SHOW)]
            + [result(n + 1, "Cool.Show.S02E0%d.1080p" % n, SHOW) for n in (1, 2, 3)]
        )
        self.engine.finished = False
        self.post(
            "/api/schedule/episodes", {"title": "Cool Show", "episodes": [[2, 1], [2, 2], [2, 3]]}
        )
        self.until(lambda: self.magnets() and not self.get("/api/status")["schedule"])
        self.assertEqual(self.magnets(), 1)

    def test_strange_episodes_are_refused(self):
        for episodes in (None, [], [[1]], [["a", "b"]], [[0, 1]], [[1, 2, 3]]):
            self.assertEqual(
                self.post(
                    "/api/schedule/episodes", {"title": "Cool Show", "episodes": episodes}
                )[0],
                400,
            )

    # ---------- what could go ----------
    def test_only_the_worse_copy_is_marked(self):
        self.put("Movies/Some Film (2011)/Some.Film.2011.1080p.mkv", EPISODE)
        self.put("Movies/Some Film (2011)/Some.Film.2011.720p.mkv", EPISODE + b"bigger")
        self.put("Movies/Plain Film (2012)/Plain.Film.2012.mkv", EPISODE)
        self.put("Movies/Plain Film (2012)/Plain.Film.2012.1080p.mkv", EPISODE + b"bigger")
        self.assertEqual(self.files("worse"), ["Plain.Film.2012.mkv", "Some.Film.2011.720p.mkv"])
        self.assertEqual(self.files("low"), [])

    def test_halves_cuts_languages_and_years_are_not_copies(self):
        for name in (
            "Some.Film.2011.CD1.mkv",
            "Some.Film.2011.CD2.mkv",
            "Long.Film.2012.1080p.mkv",
            "Long.Film.2012.Extended.1080p.mkv",
            "Far.Film.2013.1080p.mkv",
            "Far.Film.2013.German.1080p.mkv",
            "Same.Name.1954.mkv",
            "Same.Name.1998.mkv",
        ):
            self.put("Movies/%s/%s" % (name[:-4], name), EPISODE)
        self.own((1, 1), (1, 2))
        self.put("TV/Cool Show/Season 01/Cool.Show.S01E01-E02.1080p.mkv", EPISODE)
        self.assertEqual(self.files("worse"), [])

    def test_watched_comes_from_emby(self):
        self.own((1, 1), (1, 2))
        self.services.emby_items = [
            {
                "Id": "e%d" % n,
                "SeriesId": "s",
                "Path": "/data/TV/Cool Show/Season 01/Cool.Show.S01E0%d.1080p.mkv" % n,
            }
            for n in (1, 2)
        ]
        self.services.watched = {"Ann": ["e1"], "Bob": ["e1"]}
        self.look()
        self.connect("emby")
        seen = self.until(
            lambda: [file for file in self.get("/api/files")["files"] if file.get("watched")]
        )
        self.assertEqual(
            [(file["name"], file["watched"]) for file in seen],
            [("Cool.Show.S01E01.1080p.mkv", ["Ann", "Bob"])],
        )

    # ---------- a better version ----------
    def test_low_quality_follows_the_setting(self):
        self.put("Movies/Some Film (2011)/Some.Film.2011.720p.mkv", EPISODE)
        self.assertEqual(self.files("low"), ["Some.Film.2011.720p.mkv"])
        self.post("/api/options", {"quality": "720p"})
        self.assertEqual(self.files("low"), [])

    def test_a_better_version_comes_and_the_old_one_stays(self):
        old = "Movies/Some Film (2011)/Some.Film.2011.720p.mkv"
        self.put(old, EPISODE)
        self.look()
        self.finder.results = [
            result(1, "Some.Film.2011.720p.other"), result(2, "Some.Film.2011.1080p.HDCAM")
        ]
        self.assertEqual(self.post("/api/schedule/better", {"keys": ["local:" + old]})[0], 200)
        self.until(lambda: self.get("/api/status")["schedule"][0]["checked"])
        self.assertEqual(self.magnets(), 0)
        self.engine.contents["%040x" % 3] = (
            "Some.Film.2011.1080p", (("Some.Film.2011.1080p.mkv", EPISODE + b"sharp"),)
        )
        self.finder.results.append(result(3, "Some.Film.2011.1080p"))
        self.item("done")
        self.assertEqual(self.read(old), EPISODE)
        self.assertEqual(self.files("worse"), ["Some.Film.2011.720p.mkv"])
        self.assertEqual(self.get("/api/status")["schedule"], [])

    def test_a_better_episode(self):
        self.own((1, 1), quality="480p")
        self.look()
        self.engine.finished = False
        self.finder.results = [result(1, "Cool.Show.S01E01.1080p", SHOW)]
        self.post(
            "/api/schedule/better",
            {"keys": ["local:TV/Cool Show/Season 01/Cool.Show.S01E01.480p.mkv"]},
        )
        self.until(lambda: self.magnets() == 1 and not self.get("/api/status")["schedule"])

    def test_nothing_better_is_wanted_for_a_good_one(self):
        self.own((1, 1))
        self.look()
        self.assertEqual(
            self.post(
                "/api/schedule/better",
                {"keys": ["local:TV/Cool Show/Season 01/Cool.Show.S01E01.1080p.mkv"]},
            )[0],
            400,
        )

    # ---------- subtitles ----------
    def film(self, item, name, **more):
        self.put("Movies/%s/%s.mkv" % (name, name), EPISODE)
        self.services.emby_items.append(
            dict({"Id": item, "Path": "/data/Movies/%s/%s.mkv" % (name, name)}, **more)
        )

    def subtitles(self, *languages):
        self.look()
        self.connect("emby")
        code, answer = self.post("/api/subtitles", {"languages": list(languages)})
        self.assertEqual(code, 200, answer)

    def test_the_best_subtitle_is_saved_by_emby_once(self):
        self.film("f1", "Some.Film.2011.1080p")
        self.services.subtitles = {
            "f1": [
                {"Id": "a/1", "Name": "Some.Film.2011.720p", "DownloadCount": 900},
                {"Id": "b/2", "Name": "x", "IsHashMatch": True},
                {"Id": "c/3", "Name": "y", "IsForced": True},
            ]
        }
        self.subtitles("en")
        self.until(lambda: self.services.saved_subtitles)
        time.sleep(.5)
        self.assertEqual(self.services.saved_subtitles, [("f1", "b/2")])

    def test_what_is_there_is_not_downloaded(self):
        self.film(
            "f1", "One.Film.2011.1080p", MediaStreams=[{"Type": "Subtitle", "Language": "eng"}]
        )
        self.film("f2", "Two.Film.2012.1080p")
        self.put("Movies/Two.Film.2012.1080p/Two.Film.2012.1080p.en.srt", b"x")
        self.film(
            "f3",
            "Last.Film.2013.1080p",
            MediaStreams=[{"Type": "Subtitle", "Language": "eng", "IsForced": True}],
        )
        self.services.subtitles = {item: [{"Id": item}] for item in ("f1", "f2", "f3")}
        self.subtitles("en")
        self.until(lambda: self.services.saved_subtitles)
        time.sleep(.8)
        self.assertEqual(self.services.saved_subtitles, [("f3", "f3")])

    def test_without_an_account_the_user_is_told(self):
        self.services.no_account = True
        self.film("f1", "Some.Film.2011.1080p")
        self.services.subtitles = {"f1": [{"Id": "a"}]}
        self.subtitles("en")
        self.assertIn(
            "Sign in", self.until(lambda: self.get("/api/status")["subtitles"]["problem"])
        )
        self.assertEqual(self.post("/api/subtitles", {"languages": ["xx"]})[0], 400)


# The tests of the parent classes run in their own files.
for name in [name for name in dir(Search) if name.startswith("test_")]:
    setattr(Extras, name, None)
del Search

if __name__ == "__main__":
    unittest.main()
