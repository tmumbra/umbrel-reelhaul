import os
import unittest

from fakes import EPISODE, AppTest, putio_file


class Library(AppTest):
    def test_suggestions(self):
        self.put("TV/Cool Show/Season 01/Cool.Show.S01E01.mkv", b"a")
        self.put("Movies/Old.Film.1999.720p.mkv", b"mine")
        self.connect()
        files = self.files()
        self.assertEqual(files["putio:3"]["to"], "TV/Cool Show/Season 02")
        self.assertIn("already have this show", files["putio:3"]["why"])
        self.assertEqual(files["offcloud:film"]["to"], "Movies/Pack Film (2011)")
        self.assertEqual(files["putio:5"]["why"], "Already on your disk")

    def test_a_show_keeps_one_folder(self):
        self.put("TV/Cool Show/Season 01/Cool.Show.S01E01.mkv", b"a")
        self.put("TV/Twin Show (2004)/Season 01/Twin.Show.S01E01.mkv", b"a")
        names = {30: ("Cool.Show.2019.S01E04.mkv", "TV/Cool Show/Season 01"),
                 31: ("Twin.Show.S01E02.mkv", "TV/Twin Show (2004)/Season 01"),
                 32: ("Twin.Show.2021.S01E02.mkv", "TV/Twin Show (2021)/Season 01"),
                 33: ("Cool Show Episode 5.mkv", "TV/Cool Show/Season 01"),
                 34: ("Some Saga Episode 5 (1980).mkv", "Movies/Some Saga Episode 5 (1980)"),
                 35: ("Unknown Thing Episode 2.mkv", "Movies/Unknown Thing Episode 2")}
        self.services.putio = {i: putio_file(i, name, EPISODE) for i, (name, _) in names.items()}
        self.connect("putio")
        files = self.files()
        for i, (name, folder) in names.items():
            self.assertEqual(files["putio:%d" % i]["to"], folder, name)
        self.assertIn("Movie or TV show?", files["putio:35"]["why"])
        self.assertNotIn("Movie or TV show?", files["putio:34"]["why"])

    def test_videos_are_sorted_for_browsing(self):
        self.connect()
        files = self.files()
        wanted = ("kind", "title", "year", "season", "episode")
        for key, expected in {"putio:1": ("movie", "My Film", "2020", 0, 0),
                              "putio:3": ("tv", "Cool Show", "", 2, 3),
                              "offcloud:season": ("tv", "Nice Show", "", 1, 0)}.items():
            self.assertEqual(tuple(files[key][name] for name in wanted), expected)

    def test_your_own_folder_is_used_and_offered_again(self):
        self.connect()
        self.pull("offcloud:film", dest="Kids/Cartoons")
        self.assertEqual(self.read("Kids/Cartoons/Pack.Film.2011.mkv"), EPISODE)
        self.until(lambda: "Kids" in self.get("/api/files")["folders"])

    def test_extras_stay_with_their_movie(self):
        self.services.offcloud = {"charade": ("Charade.1963.1080p", [
            ("Charade.1963.1080p/Charade.mkv", EPISODE),
            ("Charade.1963.1080p/Extras/Making Of.mkv", EPISODE + b"2")])}
        self.connect("offcloud")
        self.assertEqual(self.files()["offcloud:charade"]["to"], "Movies/Charade (1963)")

    def test_a_shared_cloud_folder_does_not_name_the_movies(self):
        self.services.putio = {f["id"]: f for f in (
            putio_file(20, "Oscars 2021", b"", 0, "FOLDER"),
            putio_file(21, "Alien.mkv", EPISODE, 20),
            putio_file(22, "Dune.2020.mkv", EPISODE, 20))}
        self.connect("putio")
        files = self.files()
        self.assertEqual(files["putio:21"]["to"], "Movies/Alien")
        self.assertEqual(files["putio:22"]["to"], "Movies/Dune (2020)")

    def test_bad_folder_names_are_refused(self):
        self.connect("putio")
        for name in ("../out", "/etc/../../x", ".hidden", "a/b/c/d/e", "TV/..", "a//b"):
            code, _ = self.post(
                "/api/pull", {"items": [{"key": "putio:3", "dest": name}], "delete": False}
            )
            self.assertEqual(code, 400, name)

    def test_file_names_cannot_escape(self):
        self.connect("offcloud")
        job = self.pull("offcloud:evil")
        self.assertEqual(job["files"], ["Movies/escape/escape.mkv"])
        self.assertFalse(os.path.exists(os.path.join(self.temp.name, "escape.mkv")))

    def test_nothing_is_written_when_the_disk_is_not_mounted(self):
        self.stop()
        self.start(ALLOW_SAME_DISK="0")
        self.connect("putio")
        code, answer = self.post("/api/pull", {"items": [{"key": "putio:3"}], "delete": False})
        self.assertEqual(code, 400)
        self.assertIn("not mounted", answer["error"])
        self.assertEqual(os.listdir(self.library), [])


if __name__ == "__main__":
    unittest.main()
