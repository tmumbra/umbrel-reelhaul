"""What happens after a download: is it good, who is told, and what if it is not. And the posters.
"""
import os
import sys
import time
import unittest
import urllib.error
import urllib.request

from fakes import APP, EPISODE, PICTURE
from test_search import SHOW, Search, result

FILM, OTHER_FILM = "Movies/Some Film (2011)/Some.Film.2011.1080p.mkv", "Movies/Some Film (2011)/Some.Film.2011.1080p.GOOD.mkv"


def in_emby(number, path, minutes=100, opens=True):
    return {
        "Id": "e%d" % number,
        "Path": "/data/" + path,
        "RunTimeTicks": int(minutes * 600_000_000) if opens else None,
        "MediaStreams": [{"Type": "Video"}, {"Type": "Audio"}] if opens else [],
    }


class Ready(Search):
    def setUp(self):
        super().setUp()
        self.on()

    def start(self, **settings):
        super().start(**dict({"SCHEDULE_SECONDS": "0.3"}, **settings))

    def arrived(self, state, number=1):
        def look():
            found = [each for each in self.get("/api/status")["arrived"] if each["state"] == state]
            return found if len(found) == number else None
        return self.until(look)

    def film(self, minutes=100, **more):
        self.services.emby_items = [in_emby(1, FILM, minutes, **more)]
        self.connect("emby")
        self.add("Some.Film.2011.1080p", ("Some.Film.2011.1080p.mkv", EPISODE))

    def test_a_good_film_is_ready_to_watch(self):
        self.film()
        film, = self.arrived("ready")
        self.assertEqual(
            (film["title"], film["year"], film["kind"], film["text"], film["told"]),
            ("Some Film", "2011", "movie", "Ready to watch", False),
        )
        self.post("/api/seen", {})
        self.assertTrue(self.arrived("ready")[0]["told"])
        with open(os.path.join(self.state, "arrived.json")) as f:
            self.assertNotIn("%040x" % 1, f.read())  # nothing about the magnet is kept

    def test_it_waits_until_emby_looked_inside(self):
        self.stop()
        self.start(READY_PATIENCE_SECONDS="30")
        self.film(opens=False)
        self.arrived("checking")
        time.sleep(.5)
        self.arrived("checking")
        self.services.emby_items = [in_emby(1, FILM)]
        self.arrived("ready")

    def test_subtitles_come_before_the_news(self):
        self.services.subtitles = {"e1": [{"Id": "s", "Name": "Some.Film.2011"}]}
        self.connect("emby")
        self.post("/api/subtitles", {"languages": ["en"]})
        self.film()
        self.assertEqual(self.arrived("ready")[0]["text"], "Ready to watch, with subtitles")
        self.assertEqual(self.services.saved_subtitles, [("e1", "s")])

    def test_without_emby_nothing_is_claimed(self):
        self.add("Some.Film.2011.1080p", ("Some.Film.2011.1080p.mkv", EPISODE))
        self.assertEqual(self.arrived("saved")[0]["text"], "Ready")

    def test_a_film_that_emby_does_not_know_is_no_fault(self):
        self.connect("emby")
        self.add("Some.Film.2011.1080p", ("Some.Film.2011.1080p.mkv", EPISODE))
        self.assertIn("not in Emby yet", self.arrived("saved")[0]["text"])

    def test_a_faulty_film_is_reported_and_stays(self):
        self.film(opens=False)
        film, = self.arrived("bad")
        self.assertEqual((film["text"], film["file"]), ("Emby cannot open it.", FILM))
        self.assertEqual(self.read(FILM), EPISODE)
        self.assertEqual(self.post("/api/keep", {"id": film["id"]})[0], 200)
        self.arrived("ready")

    def test_a_film_the_user_deleted_is_forgotten(self):
        self.film(minutes=3)
        self.assertEqual(self.arrived("bad")[0]["text"], "It is only 3 min long.")
        self.assertEqual(self.post("/api/delete", {"keys": ["local:" + FILM]})[0], 200)
        self.until(lambda: not self.get("/api/status")["arrived"])

    def test_another_version_is_found_but_never_the_same(self):
        self.choose("alpha")
        self.finder.results = [
            result(1, "Some.Film.2011.1080p"), result(2, "Some.Film.2011.1080p.GOOD", seeders=10)
        ]
        for number, name in ((1, "Some.Film.2011.1080p"), (2, "Some.Film.2011.1080p.GOOD")):
            self.engine.contents["%040x" % number] = (
                name, ((name + ".mkv", EPISODE + b"x" * number),)
            )
        self.services.emby_items = [in_emby(1, FILM, opens=False), in_emby(2, OTHER_FILM)]
        self.connect("emby")
        found, = self.find("Some Film 2011", *self.finder.results)
        self.post("/api/search/download", {"id": found["parts"][0]["versions"][0]["id"]})
        good, = self.arrived("ready")
        self.assertEqual(good["file"], OTHER_FILM)
        bad = self.until(
            lambda: [
                each for each in self.arrived("bad") if "A good version is ready" in each["text"]
            ]
        )[0]
        self.assertEqual(bad["file"], FILM)
        self.assertEqual(self.read(FILM), EPISODE + b"x")
        self.assertEqual(self.get("/api/status")["schedule"], [])

    def test_it_looks_no_further_if_only_the_faulty_version_exists(self):
        self.choose("alpha")
        self.finder.results = [result(1, "Some.Film.2011.1080p")]
        self.film(opens=False)
        self.assertIn("looking for another version", self.arrived("bad")[0]["text"])
        self.until(lambda: self.get("/api/status")["schedule"][0]["checked"])
        self.assertEqual(len(self.get("/api/status")["arrived"]), 1)
        self.assertTrue(self.get("/api/status")["schedule"][0]["other"])

    def test_only_the_faulty_episode_is_replaced(self):
        self.choose("alpha")
        paths = [
            "TV/Cool Show/Season 01/Cool.Show.S01E0%d.1080p.mkv" % number for number in (1, 2, 3)
        ]
        self.services.emby_items = [
            in_emby(number, path, minutes)
            for number, path, minutes in zip((1, 2, 3), paths, (45, 4, 44))
        ]
        self.connect("emby")
        self.add(
            "Cool.Show.S01.1080p",
            *[("Cool.Show.S01.1080p/" + path.rpartition("/")[2], EPISODE) for path in paths]
        )
        show, = self.arrived("bad")
        self.assertEqual((show["title"], show["file"]), ("Cool Show", paths[1]))
        self.assertEqual(self.get("/api/status")["schedule"][0]["only"], [[1, 2]])

    # ---------- posters ----------
    def poster(self, **wanted):
        try:
            with urllib.request.urlopen(
                self.url + "/api/poster?" + urllib.parse.urlencode(wanted)
            ) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            error.close()

    def page(self, title, about, picture=True):
        return dict(
            {"title": title, "description": about},
            **({"thumbnail": {"source": self.services.url + "/picture/show"}} if picture else {})
        )

    def test_a_story_does_not_begin_with_the_name_in_another_language(self):
        from reelhaul import posters
        for told, plain in (
            ("A Film (Russian: Кино, lit. 'Film') is a film.", "A Film is a film."),
            ("B (simplified Chinese: 人; lit. 'B') is (still) a film.", "B is (still) a film."),
            ("C is a film (2019) by somebody.", "C is a film (2019) by somebody."),
        ):
            self.assertEqual(posters.plain(told), plain)

    def test_posters_come_from_the_right_page(self):
        self.services.pages = [
            self.page("Some Film", "2011 film by somebody"),
            self.page("Cool City", "City in somewhere"),
            self.page("Old Film", "1950 film"),
        ]
        self.services.leads = {"S0me Film": "Some Film"}
        self.services.shows = {"Cool Show": []}
        self.assertEqual(self.poster(kind="movie", title="Some Film", year="2011"), PICTURE)
        self.assertEqual(self.poster(kind="movie", title="S0me Film", year="2011"), PICTURE)
        self.assertEqual(self.poster(kind="tv", title="Cool Show"), PICTURE)
        for wanted in (
            {"kind": "movie", "title": "Cool City", "year": "2011"},
            {"kind": "movie", "title": "Old Film", "year": "2020"},
            {"kind": "tv", "title": "Cool"},
            {"kind": "music", "title": "Some Film"},
            {"kind": "movie"},
            {},
        ):
            self.assertIsNone(self.poster(**wanted), wanted)

    def test_a_file_name_without_the_signs_of_the_title_finds_its_poster(self):
        self.services.pages = [
            self.page("Carry-Me", "2024 film by somebody"),
            self.page("The Ring: Part One", "2001 film"),
            self.page("Lost Years (TV series)", "Television series (2024)"),
            self.page("Carry On and On", "2024 film"),
            self.page("Ring", "1999 film"),
        ]
        for wanted in (
            {"kind": "movie", "title": "Carry Me", "year": "2024"},
            {"kind": "movie", "title": "The Ring Part One", "year": "2001"},
            {"kind": "tv", "title": "Lost Years", "year": "2024"},
        ):
            self.assertEqual(self.poster(**wanted), PICTURE, wanted)
        for wanted in (
            {"kind": "movie", "title": "Carry Me", "year": "2010"},
            {"kind": "movie", "title": "Carry", "year": "2024"},
            {"kind": "tv", "title": "The Ring Part One"},
        ):
            self.assertIsNone(self.poster(**wanted), wanted)

    def test_a_page_that_does_not_exist_is_no_film(self):
        """Wikipedia answers for "Some Film (2011 film)" too, with a page that is missing. The real
        one comes after it.
        """
        self.services.pages = [
            {"title": "Some Film (2011 film)", "missing": ""},
            dict(self.page("Some Film", "2011 film"), extract="Somebody does something."),
        ]
        sys.path.insert(0, APP)
        from reelhaul import net, posters
        before, posters.WIKIPEDIA, net.ALLOW_HTTP = (
            (posters.WIKIPEDIA, net.ALLOW_HTTP), self.services.url + "/wikipedia", True
        )
        try:
            posters._look_up([("Some Film", "2011")])
            self.assertEqual(
                posters._stories["Some Film", "2011"]["story"], "Somebody does something."
            )
        finally:
            posters.WIKIPEDIA, net.ALLOW_HTTP = before
            posters._stories.clear()

    def test_one_question_is_enough_for_a_whole_search(self):
        self.choose("alpha")
        self.services.pages = [
            self.page(name, "2011 film") for name in ("Some Film", "Other Film", "Third Film")
        ]
        self.find(
            "Film",
            *[
                result(i, name + ".2011.1080p")
                for i, name in enumerate(("Some.Film", "Other.Film", "Third.Film"), 1)
            ]
        )
        for name in ("Some Film", "Other Film", "Third Film", "Some Film"):
            self.assertEqual(self.poster(kind="movie", title=name, year="2011"), PICTURE)
        self.assertEqual(len(self.services.questions), 1)

    def test_wikipedia_gets_its_pause(self):
        self.services.busy = True
        for _ in range(3):
            self.assertIsNone(self.poster(kind="movie", title="Some Film", year="2011"))
        self.assertEqual(len(self.services.questions), 1)

    # ---------- connections ----------
    def test_a_cloud_can_be_disconnected(self):
        self.connect("putio")
        self.assertTrue(self.files())
        self.assertEqual(self.post("/api/disconnect", {"service": "putio"})[0], 200)
        self.assertFalse(self.files())
        self.assertFalse(self.get("/api/status")["services"]["putio"]["set"])
        self.assertEqual(self.services.deleted, [])
        self.assertEqual(self.post("/api/disconnect", {"service": "mail"})[0], 400)


def load_tests(loader, _, __):
    return unittest.TestSuite(
        Ready(name) for name in loader.getTestCaseNames(Ready) if name not in dir(Search)
    )


if __name__ == "__main__":
    unittest.main()
