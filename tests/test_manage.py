"""Managing the server: deleting, choosing folders, other media, and a list that clears itself."""
import json
import os
import sys
import unittest

from fakes import EPISODE, SUBTITLE
from test_home import Local as HomeTest


class Manage(HomeTest):
    def on_disk(self):
        return sorted(os.path.relpath(os.path.join(folder, name), self.library)
                      for folder, _, names in os.walk(self.library) for name in names)

    def delete(self, *keys):
        self.post("/api/refresh", {})
        return self.post("/api/delete", {"keys": list(keys)})

    def test_a_film_goes_with_its_subtitles_and_its_folder(self):
        for name in ("Some.Film.mkv", "Some.Film.en.srt", "poster.jpg"):
            self.put("Movies/Some Film (2011)/" + name, SUBTITLE)
        self.put("Movies/Other (2012)/Other.mkv", b"a")
        self.connect("emby")
        scans = self.services.scans
        code, answer = self.delete("local:Movies/Some Film (2011)/Some.Film.mkv")
        self.assertEqual(code, 200, answer)
        self.assertEqual(self.on_disk(), ["Movies/Other (2012)/Other.mkv"])
        self.assertEqual(os.listdir(os.path.join(self.library, "Movies")), ["Other (2012)"])
        self.assertEqual(self.services.scans, scans + 1)

    def test_one_episode_leaves_the_others_alone(self):
        season = "TV/Cool Show/Season 01/"
        for name in (
            "Cool.S01E01.mkv", "Cool.S01E01.en.srt", "Cool.S01E02.mkv", "Cool.S01E02.en.srt"
        ):
            self.put(season + name, b"a")
        self.assertEqual(self.delete("local:" + season + "Cool.S01E01.mkv")[0], 200)
        self.assertEqual(
            self.on_disk(), [season + "Cool.S01E02.en.srt", season + "Cool.S01E02.mkv"]
        )
        self.delete("local:" + season + "Cool.S01E02.mkv")
        self.assertEqual(os.listdir(os.path.join(self.library, "TV")), [])

    def test_subtitles_of_a_similar_film_stay(self):
        for name in ("Film.mkv", "Film 2.mkv", "Film 2.en.srt", "Film 3.en.srt", "Film.en.srt"):
            self.put("Movies/" + name, b"a")
        self.delete("local:Movies/Film.mkv")
        self.assertEqual(
            self.on_disk(), ["Movies/Film 2.en.srt", "Movies/Film 2.mkv", "Movies/Film 3.en.srt"]
        )

    def test_own_folders_and_their_pictures_stay(self):
        self.put("Holiday/beach.mp4", b"a")
        self.put("Holiday/photo.jpg", b"a")
        self.delete("local:Holiday/beach.mp4")
        self.assertEqual(self.on_disk(), ["Holiday/photo.jpg"])

    def test_only_listed_files_can_be_deleted(self):
        outside = os.path.join(self.temp.name, "secret")
        os.mkdir(outside)
        for path in ("secret.mkv", os.path.join("secret", "a.mkv")):
            with open(os.path.join(self.temp.name, path), "wb") as f:
                f.write(b"a")
        self.put("Movies/notes.txt", b"a")
        self.put("Movies/Film.mkv", b"a")
        for path in (
            "../secret.mkv", "Movies/notes.txt", "Movies", "", "Movies/../../secret.mkv",
            "/etc/hosts"
        ):
            self.assertEqual(self.delete("local:Movies/Film.mkv", "local:" + path)[0], 400, path)
        os.symlink(outside, os.path.join(self.library, "Movies", "link"))
        self.assertEqual(self.delete("local:Movies/link/a.mkv")[0], 400)
        for body in ({}, {"keys": []}, {"keys": "all"}, {"keys": [5]}):
            self.assertEqual(self.post("/api/delete", body)[0], 400)
        self.assertTrue(os.path.exists(os.path.join(outside, "a.mkv")))
        self.assertEqual(self.read("Movies/Film.mkv"), b"a", "one wrong file must stop everything")

    def test_deleting_from_a_cloud_does_not_touch_the_disk(self):
        self.put("Movies/My Film (2020)/My.Film.2020.1080p.mkv", b"mine")
        self.connect()
        self.assertEqual(self.post("/api/delete", {"keys": ["putio:1", "offcloud:film"]})[0], 200)
        self.assertEqual(sorted(i for i in (1, 2, 3, 5) if i in self.services.putio), [3, 5])
        self.assertNotIn("film", self.services.offcloud)
        self.assertNotIn("putio:1", self.files())
        self.assertEqual(self.read("Movies/My Film (2020)/My.Film.2020.1080p.mkv"), b"mine")

    def test_a_cloud_that_refuses_is_told(self):
        self.connect()
        self.services.refuse_delete = True
        code, answer = self.post("/api/delete", {"keys": ["putio:1"]})
        self.assertEqual(code, 400)
        self.assertIn("did not delete", answer["error"])
        self.assertIn("putio:1", self.files())

    def test_chosen_folders_are_used(self):
        self.put("Films/Old Film (1999)/Old.Film.1999.mkv", b"a")
        for kind, folder in (("movie", "Films"), ("tv", "Media/Series")):
            self.assertEqual(self.post("/api/folder", {"kind": kind, "folder": folder})[0], 200)
        self.connect("putio")
        files = self.files()
        self.assertEqual(files["putio:1"]["to"], "Films/My Film (2020)")
        self.assertEqual(files["putio:3"]["to"], "Media/Series/Cool Show/Season 02")
        self.assertTrue(files["putio:5"]["have"])
        self.assertEqual(
            self.pull("putio:3")["files"], ["Media/Series/Cool Show/Season 02/Cool.Show.S02E03.mkv"]
        )
        self.stop()
        self.start()
        self.assertEqual(
            self.get("/api/status")["folders"],
            {
                "movie": "Films",
                "tv": "Media/Series",
                "music": "Music",
                "books": "Audiobooks",
                "other": "Other",
            },
        )

    def test_bad_folders_are_refused(self):
        bad = [("movie", "../x"), ("music", "TV/Songs"), ("comics", "Comics")]
        # a Mac may save into the main folder itself, and kinds may share one there
        if sys.platform != "darwin":
            bad += [("movie", ""), ("movie", "TV")]
        for kind, folder in bad:
            self.assertEqual(
                self.post("/api/folder", {"kind": kind, "folder": folder})[0], 400, folder
            )

    def test_books_and_music_get_their_own_folders(self):
        self.on()
        self.add("Some Book", ("Some Book/Some Book.epub", b"book"), ("Some Book/setup.exe", b"x"))
        self.item("done")
        self.add(
            "Some Album FLAC",
            ("Some Album/CD1/01 One.flac", b"1"),
            ("Some Album/CD2/01 Two.flac", b"2"),
            number=2,
        )
        self.add("Single", ("Story.pdf", b"pdf"), number=3)
        self.until(
            lambda: len(
                [i for i in self.get("/api/status")["home"]["items"] if i["state"] == "done"]
            ) == 3
        )
        self.assertEqual(
            self.on_disk(),
            [
                "Music/Some Album/CD1/01 One.flac",
                "Music/Some Album/CD2/01 Two.flac",
                "Other/Some Book/Some Book.epub",
                "Other/Story.pdf",
            ],
        )
        shown = {(f["kind"], f["title"], f["extra"]) for f in self.files().values()}
        self.assertEqual(
            shown,
            {
                ("music", "Some Album", "01 One"),
                ("music", "Some Album", "01 Two"),
                ("other", "Some Book", "Some Book.epub"),
                ("other", "Story", "Story.pdf"),
            },
        )
        self.delete("local:Other/Some Book/Some Book.epub")
        self.assertEqual(os.listdir(os.path.join(self.library, "Other")), ["Story.pdf"])

    def test_a_text_in_other_media_is_never_tidied_away(self):
        for name in ("book.epub", "chapter.txt"):
            self.put("Other/Book/" + name, b"a")
        self.delete("local:Other/Book/book.epub")
        self.assertEqual(self.on_disk(), ["Other/Book/chapter.txt"])

    def test_the_choice_of_the_user_wins(self):
        self.on()
        identity = "%040x" % 7
        self.engine.contents[identity] = ("Live Concert", [("Live Concert.mkv", EPISODE)])
        link = "magnet:?xt=urn:btih:%s&dn=Live.Concert" % identity
        self.assertEqual(
            self.post("/api/add", {"url": link, "source": "local", "kind": "music"})[0], 200
        )
        self.item("done")
        self.assertEqual(self.on_disk(), ["Music/Live Concert/Live Concert.mkv"])
        self.assertEqual(
            self.post("/api/add", {"url": link, "source": "local", "kind": "what"})[0], 400
        )

    def test_a_magnet_is_explained_before_it_starts(self):
        link = "magnet:?xt=urn:btih:%040x&dn=" % 1
        for name, title, details, kind in (
            (
                "Old.Example.Show.S01E05.1080p.WEB",
                "Old Example Show",
                "Season 1, Episode 5, 1080p",
                "tv",
            ),
            ("Cool.Show.S02.720p", "Cool Show", "Season 2, 720p", "tv"),
            ("Metropolis.1927.2160p", "Metropolis", "1927, 2160p", "movie"),
            ("Some+Writer+-+Some+Book+epub", "Some Writer - Some Book epub", "", "other"),
            ("Some+Band+Best+Album+FLAC", "Some Band Best Album FLAC", "", "music"),
        ):
            code, answer = self.post("/api/preview", {"url": link + name})
            self.assertEqual(
                (code, answer.get("result")),
                (200, {"title": title, "details": details, "kind": kind}),
                answer,
            )
        self.assertEqual(self.post("/api/preview", {"url": "http://example.com"})[0], 400)

    def test_finished_downloads_clear_themselves(self):
        self.on()
        self.connect("putio")
        self.add("Some.Film.2011", ("Some.Film.2011.mkv", EPISODE))
        self.item("done")
        self.pull("putio:1")
        self.post("/api/seen", {})
        status = self.get("/api/status")
        self.assertEqual((status["jobs"], status["home"]["items"]), ([], []))
        self.assertEqual(self.read("Movies/Some Film (2011)/Some.Film.2011.mkv"), EPISODE)
        with open(os.path.join(self.state, "jobs.json")) as f:
            self.assertEqual(json.load(f), {})
        # The checked copy is still known, so deleting from the cloud later is safe.
        self.assertTrue(self.pull("putio:1", delete=True)["gone"])

    def test_a_download_can_be_removed(self):
        self.connect("putio")
        self.services.down = True
        answer = self.post("/api/pull", {"items": [{"key": "putio:1"}], "delete": True})[1]
        self.assertEqual(self.post("/api/remove", {"id": answer["jobs"][0]["id"]})[0], 200)
        self.assertEqual(self.get("/api/status")["jobs"], [])
        self.assertIn(1, self.services.putio)


# The tests of downloading at home run in their own file.
for name in [name for name in dir(HomeTest) if name.startswith("test_")]:
    if name not in vars(Manage):
        setattr(Manage, name, None)
del HomeTest

if __name__ == "__main__":
    unittest.main()
