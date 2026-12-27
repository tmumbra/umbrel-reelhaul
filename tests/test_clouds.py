import unittest

from fakes import EPISODE, AppTest, putio_file


class Clouds(AppTest):
    def test_lists_videos_from_every_page_without_junk(self):
        self.connect()
        files = self.files()
        self.assertEqual(
            {k for k in files if k.startswith("putio")}, {"putio:1", "putio:3", "putio:5"}
        )
        self.assertEqual(files["offcloud:season"]["videos"], 2)

    def test_the_folders_of_a_video_are_known(self):
        self.services.putio[10] = putio_file(10, "Classics", b"", 9, "FOLDER")
        self.services.putio[11] = putio_file(11, "Deep.Film.1950.mkv", EPISODE, 10)
        self.connect("putio", "offcloud")
        files = self.files()
        self.assertEqual(files["putio:11"]["path"], ["Film folder", "Classics"])
        self.assertEqual(files["putio:1"]["path"], ["Film folder"])
        self.assertEqual(files["putio:3"]["path"], [])
        self.assertEqual(files["offcloud:film"]["path"], [])

    def test_items_without_a_ready_video_cannot_be_picked(self):
        self.connect("offcloud")
        files = self.files()
        self.assertFalse(files["offcloud:waiting"]["ready"])
        self.assertFalse(files["offcloud:rar"]["ready"])
        code, _ = self.post("/api/pull", {"items": [{"key": "offcloud:waiting"}], "delete": True})
        self.assertEqual(code, 400)

    def test_links_go_to_the_chosen_cloud(self):
        self.connect("putio", "offcloud")
        self.post("/api/add", {"url": "magnet:?xt=1", "source": "putio"})
        self.post("/api/add", {"url": "https://example.com/x", "source": "offcloud"})
        self.assertEqual(
            self.services.links, [("putio", "magnet:?xt=1"), ("offcloud", "https://example.com/x")]
        )

    def test_the_old_list_stays_when_a_cloud_fails(self):
        self.connect("putio")
        self.services.redirect = True
        _, status = self.post("/api/refresh", {})
        self.assertTrue(status["services"]["putio"]["problem"])
        self.assertIn("putio:1", self.files())
        self.assertEqual(self.services.redirected, 0, "a key followed a redirect")


if __name__ == "__main__":
    unittest.main()
