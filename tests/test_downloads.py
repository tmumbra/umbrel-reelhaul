import errno
import io
import json
import os
import sys
import tempfile
import time
import unittest
from unittest import mock

from fakes import APP, EPISODE, FILM, SUBTITLE, AppTest, putio_file, videos_in

sys.path.insert(0, APP)
from reelhaul import downloads, library  # noqa: E402
from reelhaul.net import Problem  # noqa: E402

FOLDER = "Movies/My Film (2020)/"


class PullOnly(AppTest):
    def test_saves_the_film_with_its_subtitle_and_keeps_the_cloud(self):
        self.connect()
        job = self.pull("putio:1")
        self.assertEqual(self.read(FOLDER + "My.Film.2020.1080p.mkv"), FILM)
        self.assertEqual(self.read(FOLDER + "My.Film.2020.1080p.en.srt"), SUBTITLE)
        self.assertTrue(job["emby"])
        self.assertEqual((self.services.deleted, self.services.scans), ([], 1))
        self.assertEqual(self.services.keys_on_files, [], "a key was sent to a file link")

    def test_continues_after_a_lost_connection(self):
        self.connect("putio")
        self.services.cut_once = True
        self.pull("putio:1")
        self.assertGreater(self.services.resumed_at[0], 0)
        self.assertEqual(self.read(FOLDER + "My.Film.2020.1080p.mkv"), FILM)

    def test_never_overwrites(self):
        self.put(FOLDER + "My.Film.2020.1080p.mkv", b"my original")
        self.connect("putio")
        self.pull("putio:1")
        self.assertEqual(self.read(FOLDER + "My.Film.2020.1080p.mkv"), b"my original")
        self.assertEqual(self.read(FOLDER + "My.Film.2020.1080p (2).mkv"), FILM)

    def test_continues_after_the_cloud_was_down(self):
        self.connect("putio")
        self.stop()
        self.start(RETRY_SECONDS="1")
        self.services.down = True
        _, answer = self.post("/api/pull", {"items": [{"key": "putio:3"}], "delete": False})
        self.until(lambda: self.get("/api/status")["jobs"][0]["error"])
        self.services.down = False
        self.assertEqual(
            self.until(lambda: self.finished(answer["jobs"][0]["id"]))["state"], "done"
        )

    def test_subtitles_go_beside_their_own_movie(self):
        self.services.offcloud = {"two": ("Two films", [
            ("First.Film.2001.mkv", EPISODE), ("Second.Film.2002.mkv", EPISODE + b"2"),
            ("Second.Film.2002.en.srt", SUBTITLE)])}
        self.services.putio = {
            f["id"]: f
            for f in (
                putio_file(31, "Film 1.mkv", EPISODE),
                putio_file(32, "Film 10.srt", SUBTITLE, 0, "TEXT"),
            )
        }
        self.connect("offcloud", "putio")
        self.pull("offcloud:two")
        self.assertEqual(self.read("Movies/Second Film (2002)/Second.Film.2002.en.srt"), SUBTITLE)
        self.assertEqual(
            len(self.pull("putio:31")["files"]), 1, "Film 10.srt belongs to another film"
        )

    def test_the_same_video_cannot_be_queued_twice(self):
        self.connect("putio")
        self.stop()
        self.start(RETRY_SECONDS="60")
        self.services.down = True
        body = {"items": [{"key": "putio:3"}], "delete": True}
        self.assertEqual(self.post("/api/pull", body)[0], 200)
        code, answer = self.post("/api/pull", dict(body, delete=False))
        self.assertEqual(code, 400)
        self.assertIn("Already in your downloads", answer["error"])

    def test_every_waiting_download_is_shown(self):
        self.services.putio = {n: putio_file(n, "Film.%d.mkv" % n, b"x") for n in range(100, 160)}
        self.connect("putio")
        self.stop()
        self.start(RETRY_SECONDS="60")
        self.services.down = True
        items = [{"key": key} for key in self.files()]
        _, answer = self.post("/api/pull", {"items": items, "delete": False})
        self.assertEqual(len(answer["jobs"]), 60)

    @unittest.skipIf(os.geteuid() == 0, "root can write anywhere")
    def test_nothing_starts_when_the_app_cannot_remember_it(self):
        self.connect("putio")
        os.chmod(self.state, 0o500)
        try:
            code, answer = self.post("/api/pull", {"items": [{"key": "putio:3"}], "delete": True})
            self.assertEqual(code, 400)
            self.assertIn("could not save", answer["error"])
        finally:
            os.chmod(self.state, 0o700)
        self.assertEqual(
            self.pull("putio:3")["state"], "done", "the app must keep working afterwards"
        )

    @unittest.skipIf(os.geteuid() == 0, "root can write anywhere")
    def test_try_again_does_not_start_when_the_app_cannot_remember_it(self):
        self.connect("putio")
        self.services.refuse_delete = True
        job = self.pull("putio:3", delete=True)
        self.services.refuse_delete = False
        os.chmod(self.state, 0o500)
        try:
            self.assertEqual(self.post("/api/retry", {"id": job["id"]})[0], 400)
            time.sleep(1)
            self.assertEqual(self.services.deleted, [])
        finally:
            os.chmod(self.state, 0o700)

    def test_nothing_happens_without_a_button(self):
        self.connect()
        calls = len(self.services.calls)
        time.sleep(3)
        # it may only ask for a newer Reelhaul
        self.assertEqual(
            [call for call in self.services.calls[calls:] if "/releases/latest" not in str(call)],
            [],
        )
        self.assertEqual(videos_in(self.library), [])

    def test_a_restart_remembers_and_repeats_nothing(self):
        self.connect("putio")
        self.pull("putio:3", delete=True)
        before = videos_in(self.library)
        self.stop()
        self.start()
        time.sleep(1)
        status = self.get("/api/status")
        self.assertTrue(status["services"]["putio"]["set"])
        self.assertEqual([job["state"] for job in status["jobs"]], ["done"])
        self.assertEqual((videos_in(self.library), len(self.services.deleted)), (before, 1))


class PullAndDelete(AppTest):
    def test_putio_saves_first_then_deletes_only_that_file(self):
        self.connect("putio")
        job = self.pull("putio:3", delete=True)
        self.assertTrue(job["gone"])
        self.assertEqual(
            self.services.deleted, [("3", 1)], "it must be on the disk before the delete"
        )
        self.assertEqual(self.read("TV/Cool Show/Season 02/Cool.Show.S02E03.mkv"), EPISODE)
        self.assertNotIn("putio:3", self.files())

    def test_offcloud_saves_the_whole_season_first(self):
        self.connect("offcloud")
        job = self.pull("offcloud:season", delete=True)
        self.assertTrue(job["gone"])
        self.assertEqual(self.services.deleted, [("season", 2)])
        self.assertEqual(self.read("TV/Nice Show/Season 01/Nice.Show.S01E02.mkv"), EPISODE + b"2")

    def test_an_item_with_files_i_did_not_copy_stays(self):
        self.connect("offcloud")
        job = self.pull("offcloud:big", delete=True)
        self.assertIn("Kept on Offcloud", job["note"])
        self.assertEqual(self.services.deleted, [])

    def test_two_files_with_one_name_are_both_saved(self):
        one, two = os.urandom(5000), os.urandom(5000)
        for paths in (("Disc1/movie.mkv", "Disc2/movie.mkv"), ("movie.mkv", "movie.mkv")):
            self.services.offcloud = {
                "discs": ("Discs.%d" % len(paths[0]), list(zip(paths, (one, two))))
            }
            self.connect("offcloud")
            job = self.pull("offcloud:discs", delete=True, dest="Discs %d" % len(paths[0]))
            self.assertTrue(job["gone"])
            self.assertEqual({self.read(path) for path in job["files"]}, {one, two})

    def test_the_word_sample_does_not_hide_files(self):
        self.services.offcloud = {"course": ("The Sample Course", [
            ("The Sample Course/01.mkv", EPISODE), ("The Sample Course/Sample Pack.zip", b"x")])}
        self.connect("offcloud")
        self.assertIn("Sample Pack.zip", self.pull("offcloud:course", delete=True)["note"])
        self.assertEqual(self.services.deleted, [])

    def test_a_single_offcloud_file_works_without_a_listing(self):
        link = self.services.url + "/file/offcloud/one/0"
        self.services.offcloud = {"one": ("One.Film.2001.mkv", [("One.Film.2001.mkv", EPISODE)])}
        self.services.not_listed["one"] = (400, {"url": link, "isDirectory": False})
        self.connect("offcloud")
        job = self.pull("offcloud:one", delete=True)
        self.assertTrue(job["gone"])
        self.assertEqual(self.read(job["files"][0]), EPISODE)

    def test_an_item_that_may_be_a_folder_stays(self):
        self.services.offcloud = {"dir": ("Folder.mkv", [("a.mkv", EPISODE), ("b.mkv", EPISODE)])}
        link = self.services.url + "/file/offcloud/dir/0"
        for code, state in ((400, "done"), (503, "error")):
            self.services.not_listed["dir"] = (code, {"url": link})
            self.connect("offcloud")
            self.assertEqual(
                self.pull("offcloud:dir", delete=True, dest="Code %d" % code)["state"], state
            )
            self.assertEqual(self.services.deleted, [])

    def test_a_video_without_a_link_stays(self):
        self.services.without_link.add("Nice.Show.S01/Nice.Show.S01E02.mkv")
        self.connect("offcloud")
        self.assertIn("Kept on Offcloud", self.pull("offcloud:season", delete=True)["note"])
        self.assertEqual(self.services.deleted, [])

    def test_a_file_that_only_looks_the_same_does_not_count(self):
        self.put("TV/Cool Show/Season 02/Cool.Show.S02E03.mkv", bytes(len(EPISODE)))
        self.connect("putio")
        job = self.pull("putio:3", delete=True)
        self.assertIn("cannot be sure", job["note"])
        self.assertEqual(self.services.deleted, [])

    def test_a_copy_i_saved_earlier_does_count(self):
        self.connect("putio")
        self.pull("putio:3")
        job = self.pull("putio:3", delete=True)
        self.assertTrue(job["gone"])
        self.assertEqual(len(videos_in(self.library)), 1)

    def test_a_restart_just_after_the_delete_is_not_an_error(self):
        self.connect("putio")
        job = self.pull("putio:3", delete=True)
        self.stop()
        path = os.path.join(self.state, "jobs.json")
        with open(path) as f:
            jobs = json.load(f)
        # as if the power went out right there
        jobs[job["id"]].update(state="downloading", gone=False)
        with open(path, "w") as f:
            json.dump(jobs, f)
        self.start()
        job = self.until(lambda: self.finished(job["id"]))
        self.assertEqual((job["state"], job["note"], job["gone"]), ("done", "", True))

    def test_an_unfinished_file_is_not_trusted_after_a_restart(self):
        self.connect("putio")
        self.stop()
        self.start(RETRY_SECONDS="3")
        self.services.cut_once = True
        _, answer = self.post("/api/pull", {"items": [{"key": "putio:3"}], "delete": True})
        self.until(lambda: self.get("/api/status")["jobs"][0]["error"])
        self.stop()
        folder = os.path.join(self.library, ".reelhaul-incoming")
        [name] = os.listdir(folder)
        with open(os.path.join(folder, name), "r+b") as f:
            f.write(bytes(1000))  # the right length, but damaged by a power cut
        self.start()
        job = self.until(lambda: self.finished(answer["jobs"][0]["id"]))
        self.assertEqual(self.read(job["files"][0]), EPISODE)

    def test_starts_over_when_the_cloud_has_a_shorter_file(self):
        self.connect("putio")
        self.services.wrong_size.add(3)
        job = self.pull("putio:3")
        self.post("/api/retry", {"id": job["id"]})
        job = self.until(lambda: self.finished(job["id"]))
        self.assertIn("size does not match", job["error"])

    def test_an_incomplete_file_stays(self):
        self.connect("putio")
        self.services.wrong_size.add(3)
        self.assertEqual(self.pull("putio:3", delete=True)["state"], "error")
        self.assertEqual(self.services.deleted, [])

    def test_a_refused_delete_is_shown_and_can_be_tried_again(self):
        self.connect()
        for key, name in (("putio:3", "Put.io"), ("offcloud:film", "Offcloud")):
            self.services.refuse_delete = True
            job = self.pull(key, delete=True)
            self.assertIn(name + " did not delete it", job["note"])
            self.services.refuse_delete = False
            before = videos_in(self.library)
            self.post("/api/retry", {"id": job["id"]})
            job = self.until(lambda: self.finished(job["id"]))
            self.assertTrue(job["gone"])
            self.assertEqual(videos_in(self.library), before, "a second copy was made")


class DiskTrouble(unittest.TestCase):
    """Failures a healthy disk never shows, tested directly on the functions."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = temp.name
        self.part = os.path.join(self.folder, "x.part")
        with open(self.part, "wb") as f:
            f.write(bytes(1000))

    def test_a_failed_write_is_not_trusted(self):
        with mock.patch("os.fsync", side_effect=OSError("I/O error")), self.assertRaises(OSError):
            downloads._copy({"done": 0}, io.BytesIO(b"film"), self.part, 0, 0)
        self.assertEqual(downloads._usable_bytes(self.part, 1000), 0)

    def test_a_failed_move_leaves_no_empty_file(self):
        for error, expected in (
            (OSError(errno.EIO, "I/O error"), OSError), (OSError(errno.EXDEV, "link"), Problem)
        ):
            with mock.patch("os.replace", side_effect=error), self.assertRaises(expected):
                library.place(self.part, os.path.join(self.folder, "Film.mkv"))
            self.assertEqual(os.listdir(self.folder), ["x.part"])


if __name__ == "__main__":
    unittest.main()
