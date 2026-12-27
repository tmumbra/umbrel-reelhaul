"""The credits are the same everywhere, and name the versions that are really used."""

import json
import os
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import credits  # noqa: E402

LIST = json.loads((ROOT / "credits.json").read_text())


class Credits(unittest.TestCase):
    def test_every_place_shows_the_same_list(self):
        for path, text in credits.files().items():
            self.assertEqual(path.read_text(), text, "Run credits.py: %s is old" % path.name)

    def test_every_licence_that_has_to_come_along_does(self):
        for entry in LIST["programs"]:
            for name in entry.get("text", "").split():
                self.assertTrue(os.path.getsize(credits.TEXTS / name), name)
            if set(entry["in"]) & {"mac", "tv"}:
                self.assertIn("text", entry, entry["name"])

    def test_the_versions_are_those_in_use(self):
        used = [ROOT / "reelhaul-app/docker-compose.yml", ROOT / "mac/tools.sh"]
        used += ROOT.glob("tv/**/Package.resolved")
        words = " ".join(path.read_text() for path in used if path.exists())
        for entry in LIST["programs"]:
            here = "tv" not in entry["in"] or (ROOT / "tv").is_dir()
            if "version" in entry and here:
                self.assertIn(entry["version"], words, entry["name"])


if __name__ == "__main__":
    unittest.main()
