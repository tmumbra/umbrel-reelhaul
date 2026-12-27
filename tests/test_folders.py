"""Where downloads go: a Mac starts with Downloads itself, and kinds may share a folder."""
import os
import sys
import unittest

import test_home
from fakes import EPISODE, SUBTITLE


@unittest.skipUnless(sys.platform == "darwin", "the Mac's own folders")
class MacFolders(test_home.LocalApp):
    def setUp(self):
        super().setUp()
        self.stop()
        os.remove(os.path.join(self.state, "config.json"))  # a new Mac, as it comes
        self.start()

    def put(self, name, data):
        path = os.path.join(self.library, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)

    def files(self):
        return {
            row["name"]: row for row in self.get("/api/files")["files"] if row["source"] == "Local"
        }

    def test_a_new_mac_saves_in_downloads_itself(self):
        status = self.get("/api/status")
        self.assertEqual(
            status["folders"], {"movie": "", "tv": "", "music": "", "books": "", "other": ""}
        )
        self.assertEqual(
            status["folder_groups"], [[["movie", "tv", "music", "books", "other"], ""]]
        )
        self.on()
        self.add(
            "Some.Film.2011",
            ("Some.Film.2011/Some.Film.2011.1080p.mkv", EPISODE),
            ("Some.Film.2011/English.srt", SUBTITLE),
        )
        self.assertIn("Some Film (2011)/Some.Film.2011.1080p.mkv", self.item("done")["files"])
        self.assertTrue(
            os.path.isfile(
                os.path.join(self.library, "Some Film (2011)", "Some.Film.2011.1080p.mkv")
            )
        )
        self.until(lambda: "Some.Film.2011.1080p.mkv" in self.files())

    def test_films_and_music_already_in_downloads_show_and_papers_do_not(self):
        for name in (
            "Invoice.pdf",
            "Holiday/Photo.jpg",
            "Notes.txt",
            "Some.app/Contents/Beep.mp3",
            ".hidden.mp4",
        ):
            self.put(name, b"x" * 2000)
        for name in ("My Film.mp4", "Song.mp3", "Holiday/Clip.mp4"):
            self.put(name, b"x" * 2000)
        self.post("/api/refresh", {})
        self.on()
        self.add("Some.Book", ("Some.Book/Some.Book.epub", b"book"), number=2)
        self.item("done")
        self.until(lambda: "Some.Book.epub" in self.files())
        self.assertEqual(
            sorted(self.files()), ["Clip.mp4", "My Film.mp4", "Some.Book.epub", "Song.mp3"]
        )

    def test_deleting_the_users_own_film_leaves_everything_around_it(self):
        self.put("Holiday/Clip.mp4", b"x" * 2000)
        self.put("Holiday/Photo.jpg", b"x" * 2000)
        self.post("/api/refresh", {"disk": True})
        self.until(lambda: "Clip.mp4" in self.files())
        self.assertEqual(
            self.post("/api/delete", {"keys": [self.files()["Clip.mp4"]["key"]]})[0], 200
        )
        self.assertEqual(os.listdir(os.path.join(self.library, "Holiday")), ["Photo.jpg"])

    def test_each_kind_may_get_its_own_folder_and_two_may_share_one(self):
        self.assertEqual(
            self.post(
                "/api/folder", {"folders": {"movie": "Films", "tv": "Films", "music": "Music"}}
            )[0],
            200,
        )
        status = self.get("/api/status")
        self.assertEqual(
            status["folder_groups"],
            [[["movie", "tv"], "Films"], [["music"], "Music"], [["books", "other"], ""]],
        )
        self.on()
        self.add("Some.Show.S01E02", ("Some.Show.S01E02.720p.mkv", EPISODE))
        self.assertEqual(
            self.item("done")["files"], ["Films/Some Show/Season 01/Some.Show.S01E02.720p.mkv"]
        )
        # the user's own, in a folder of media
        self.put("Films/Old Film (1950)/Old.Film.1950.mkv", EPISODE)
        self.post("/api/refresh", {})
        self.until(lambda: {"Some.Show.S01E02.720p.mkv", "Old.Film.1950.mkv"} <= set(self.files()))

    def test_an_older_mac_without_those_folders_moves_to_downloads_itself(self):
        self.stop()
        with open(os.path.join(self.state, "config.json"), "w") as f:
            f.write(
                '{"folders": {"movie": "Movies", "tv": "TV", "music": "Music", "other": "Other"}}'
            )
        self.start()
        self.assertEqual(set(self.get("/api/status")["folders"].values()), {""})

    def test_an_older_mac_with_those_folders_keeps_them(self):
        self.stop()
        os.mkdir(os.path.join(self.library, "Movies"))
        with open(os.path.join(self.state, "config.json"), "w") as f:
            f.write(
                '{"folders": {"movie": "Movies", "tv": "TV", "music": "Music", "other": "Other"}}'
            )
        self.start()
        self.assertEqual(self.get("/api/status")["folders"]["movie"], "Movies")


if __name__ == "__main__":
    unittest.main()
