import math
import os
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import wave
from array import array
from unittest import mock

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import catalog, homework, library, paths, sounds, state, tunes, watch  # noqa: E402
from reelhaul.net import Problem  # noqa: E402


class Private(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        # here the library and the settings share a folder
        fine = mock.patch.object(paths, "SAME_DISK_IS_FINE", True)
        fine.start()
        self.addCleanup(fine.stop)
        self.before = state.STATE_DIR, watch.STATE_DIR, watch.CACHE, library.ROOT, sounds._MADE, sounds._SLEEVES, dict(
            state.config
        ), dict(
            library.found
        )
        state.STATE_DIR = watch.STATE_DIR = self.folder
        watch.CACHE, sounds._MADE, sounds._SLEEVES = (
            os.path.join(self.folder, name) for name in ("watching", "songs", "sleeves")
        )
        library.ROOT = os.path.join(self.folder, "library")
        state.config["folders"] = {
            "movie": "Movies", "tv": "TV", "music": "Music", "books": "Audiobooks", "other": "Other"
        }
        os.makedirs(library.ROOT)
        sounds._tags.clear()
        sounds._made.update(albums=[], books=[], files={}, groups={})

    def tearDown(self):
        state.STATE_DIR, watch.STATE_DIR, watch.CACHE, library.ROOT, sounds._MADE, sounds._SLEEVES, config, found = self.before
        state.config.clear()
        state.config.update(config)
        library.found.update(found)
        shutil.rmtree(self.folder)

    def tone(self, place, seconds=2, words=None, chapters=()):
        """A small real sound file, with what it says about itself."""
        path = os.path.join(library.ROOT, place)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        raw = os.path.join(self.folder, "raw.wav")
        with wave.open(raw, "wb") as f:
            f.setparams((1, 2, 8000, 0, "NONE", ""))
            f.writeframes(
                array(
                    "h", [int(8000 * math.sin(i / 5)) for i in range(int(8000 * seconds))]
                ).tobytes()
            )
        if path.endswith(".wav"):
            return shutil.copy(raw, path)
        said = [
            part
            for name, value in (words or {}).items()
            for part in ("-metadata", "%s=%s" % (name, value))
        ]
        subprocess.run(
            [
                watch.FFMPEG,
                "-loglevel",
                "error",
                "-y",
                "-i",
                raw,
                "-map",
                "0:a",
                "-c:a",
                "aac",
                *said,
                "-f",
                "mp4",
                path,
            ],
            check=True,
            stdin=subprocess.DEVNULL,
        )
        if chapters:
            with open(path, "rb") as f:
                data = f.read()
            box = lambda name, inside: struct.pack(">I4s", len(inside) + 8, name) + inside
            place, more = data.rindex(b"moov") - 4, box(
                b"udta",
                box(
                    b"chpl",
                    struct.pack(">IB", 0, len(chapters)) + b"".join(
                        struct.pack(">QB", begin * 10000, len(name)) + name.encode()
                        for begin, _, name in chapters
                    ),
                ),
            )
            size, = struct.unpack(">I", data[place:place + 4])
            with open(path, "wb") as f:
                f.write(
                    data[:place]
                    + struct.pack(">I", size + len(more))
                    + data[place + 4:place + size]
                    + more
                    + data[place + size:]
                )

    def look(self):
        library.read()
        sounds._read_all()


@unittest.skipUnless(watch.ready(), "needs ffmpeg")
class Records(Private):
    def test_folders_become_albums_and_every_song_can_be_played(self):
        self.tone(
            "Music/The Kettles/Second Cup (1974)/02 Whistle.m4a",
            words={
                "title": "Whistle",
                "track": "2/2",
                "artist": "The Kettles",
                "album": "Second Cup",
                "date": "1974",
            },
        )
        self.tone(
            "Music/The Kettles/Second Cup (1974)/01 Steam.m4a",
            words={
                "title": "Steam",
                "track": "1/2",
                "artist": "The Kettles",
                "album": "Second Cup",
                "date": "1974",
            },
        )
        self.tone("Music/The Kettles/Third Cup/CD1/03 - Spoon.wav")
        self.tone("Music/The Kettles/Third Cup/CD2/01 - Saucer.wav")
        self.look()
        albums = sounds.music()["albums"]
        self.assertEqual(
            [
                (
                    each["title"],
                    each["artist"],
                    each["year"],
                    [song["name"] for song in each["songs"]],
                )
                for each in albums
            ],
            [
                ("Second Cup", "The Kettles", "1974", ["Steam", "Whistle"]),
                ("Third Cup", "The Kettles", "", ["Spoon", "Saucer"]),
            ],
        )
        song = albums[0]["songs"][0]
        self.assertAlmostEqual(song["length"], 2, delta=.2)
        self.assertEqual(sounds.song(song["id"])[1], "audio/mp4")
        # for a screen that does not know this kind
        made, kind = sounds.song(albums[1]["songs"][0]["id"], known=False)
        # what lost nothing loses nothing now
        self.assertTrue(
            made.endswith(".flac") and os.path.getsize(made) > 500 and kind == "audio/flac"
        )
        for wrong in ("nothing", None, "../../etc/passwd"):
            self.assertIsNone(sounds.song(wrong))

    def test_a_loud_album_is_turned_down_as_a_whole(self):
        self.tone("Music/Loud/1.m4a", 3)
        self.tone("Music/Loud/2.m4a", 3)
        self.look()
        # not known yet: as it is
        self.assertEqual([song["loud"] for song in sounds.music()["albums"][0]["songs"]], [1, 1])
        with mock.patch.object(sounds.calm, "work", return_value=0), mock.patch.object(
            sounds.calm, "warm", return_value=40
        ):
            self.assertEqual(sounds._measure(), 2)
            self.assertEqual(sounds._measure(), 0)  # once is enough
        heard = [says["loud"] for _, says in sounds._tags.values()]
        self.assertTrue(all(-30 < each < -5 for each in heard), heard)
        # six decibels
        self.assertEqual(
            sounds._softer([{"loud": -10, "length": 100}, {"loud": -10, "length": 9}]), .501
        )
        # soft, not all known, nothing
        self.assertEqual(
            [sounds._softer(each) for each in ([{"loud": -23}], [{"loud": -5}, {}], [])], [1, 1, 1]
        )
        with mock.patch.object(sounds.calm, "warm", return_value=80):
            for says in sounds._tags.values():
                says[1].pop("heard"), says[1].pop("loud")
            self.assertEqual(sounds._measure(), 0)  # a warm machine rests

    def test_a_drawer_is_no_band_and_a_number_in_front_is_no_name(self):
        self.tone("Music/01 Kettle, Kettle, Little Cup/01 Kettle, Kettle, Little Cup.wav")
        self.tone("Music/Balloons/1.m4a", words={"title": "99 Balloons", "album": "Balloons"})
        self.look()
        self.assertEqual(
            [
                (each["title"], each["artist"], each["songs"][0]["name"])
                for each in sounds.music()["albums"]
            ],
            [
                ("Balloons", "", "99 Balloons"),
                ("Kettle, Kettle, Little Cup", "", "Kettle, Kettle, Little Cup"),
            ],
        )

    def test_an_audiobook_keeps_its_chapters_and_a_folder_of_files_is_one_too(self):
        self.tone(
            "Other/Some Writer - Long Night.m4b",
            6,
            {"title": "Long Night", "artist": "Some Writer"},
            [(0, 2500, "Dusk"), (2500, 6000, "Dawn")],
        )
        for number in (1, 2, 10):
            self.tone("Audiobooks/Other Writer/The Lamp/%d.wav" % number, 1)
        self.look()
        books = {each["title"]: each for each in sounds.books()["books"]}
        self.assertEqual(
            [(part["name"], part["from"], part["length"]) for part in books["Long Night"]["parts"]],
            [("Dusk", 0, 2.5), ("Dawn", 2.5, 3.5)],
        )
        self.assertEqual(
            (books["Long Night"]["by"], books["The Lamp"]["by"]), ("Some Writer", "Other Writer")
        )
        self.assertEqual(
            [part["name"] for part in books["The Lamp"]["parts"]],
            ["Chapter 1", "Chapter 2", "Chapter 3"],
        )
        number = books["The Lamp"]["id"]
        sounds.where({"id": number, "part": 1, "at": 0.6, "speed": 1.2})
        self.assertEqual(
            (sounds.books()["places"][number]["part"], sounds.books()["places"][number]["speed"]),
            (1, 1.2),
        )
        for wrong in (
            {},
            {"id": number, "part": -1, "at": 0},
            {"id": "../x", "part": 0, "at": 0},
            {"id": number, "part": 0, "at": 1, "speed": 9},
        ):
            with self.assertRaises(Problem):
                sounds.where(wrong)

    def test_a_playlist_grows_from_every_screen_and_survives_a_moved_file(self):
        self.tone("Music/Cups/Blue.wav")
        self.tone("Music/Cups/Green.wav")
        self.look()
        blue, green = [song["id"] for song in sounds.music()["albums"][0]["songs"]]
        before = sounds.version()
        made = sounds.change({"do": "new", "name": "  Dishes,  but groovy ", "song": green})
        self.assertGreater(sounds.version(), before)  # that is how the other screens hear about it
        sounds.change({"do": "add", "id": made["id"], "song": blue})
        sounds.change({"do": "add", "id": made["id"], "song": blue})
        self.assertEqual(
            sounds.music()["lists"],
            [{"id": 1, "name": "Dishes, but groovy", "songs": [green, blue]}],
        )
        os.makedirs(os.path.join(library.ROOT, "Music/Saucers"))
        os.rename(
            os.path.join(library.ROOT, "Music/Cups/Green.wav"),
            os.path.join(library.ROOT, "Music/Saucers/Green.wav"),
        )
        self.look()
        self.assertEqual(len(sounds.music()["lists"][0]["songs"]), 2)
        sounds.change({"do": "take", "id": 1, "song": blue})
        self.assertEqual(len(sounds.music()["lists"][0]["songs"]), 1)
        sounds.change({"do": "rename", "id": 1, "name": "Ironing"})
        sounds.change({"do": "delete", "id": 1})
        self.assertEqual(sounds.music()["lists"], [])
        for wrong in (
            {"do": "new", "name": " "},
            {"do": "add", "id": 5, "song": blue},
            {"do": "burn", "id": 1},
        ):
            with self.assertRaises(Problem):
                sounds.change(wrong)


class Tunes(Private):
    def noise(self, seed, seconds):
        dice = random.Random(seed)
        return [dice.getrandbits(32) or 1 for _ in range(seconds * tunes.PER_SECOND)]

    def nearly(self, sound, seed):
        """The same tune on another tape: one bit in five is different."""
        dice = random.Random(seed)
        return [
            number ^ sum((dice.random() < .2) << bit for bit in range(32)) or 1 for number in sound
        ]

    def test_the_tune_is_found_where_it_is_and_nothing_where_there_is_none(self):
        tune = self.noise("tune", 30)
        one = self.noise("a", 20) + self.nearly(tune, 1) + self.noise("b", 60)
        two = self.noise("c", 47) + self.nearly(tune, 2) + self.noise("d", 40)
        (begin, end, _), = tunes.shared(one, two)
        self.assertAlmostEqual(begin, 200, delta=12)
        self.assertAlmostEqual(end, 500, delta=12)
        self.assertEqual(tunes.shared(self.noise("e", 90), self.noise("f", 90)), [])
        self.assertEqual(tunes.shared([0] * 900, [0] * 900), [])  # silence is not a tune

    def test_a_film_that_says_it_itself_is_believed(self):
        said = """  Chapters:
    Chapter #0:0: start 0.000000, end 65.500000
      Metadata:
        title           : Previously
    Chapter #0:1: start 65.500000, end 125.000000
      Metadata:
        title           : Intro
    Chapter #0:2: start 125.000000, end 1300.000000
      Metadata:
        title           : Part One
    Chapter #0:3: start 1300.000000, end 1360.000000
      Metadata:
        title           : End Credits
"""
        self.assertEqual(
            [(part["what"], part["from"], part["to"]) for part in homework.chapters(said)],
            [("recap", 0, 65.5), ("tune", 65.5, 125), ("end", 1300, 1360)],
        )

    def test_the_neighbours_decide_together(self):
        self.assertEqual(homework._best([(100, 400), (102, 398), (600, 1400)]), (100, 400))
        self.assertIsNone(homework._best([]))


class Memory(Private):
    def test_a_show_remembers_what_was_chosen_and_a_film_has_its_own(self):
        rows = (
            [
                {"file": "TV/Some Show/S01E0%d.mkv" % number, "title": "Some Show", "kind": "tv"}
                for number in (1, 2)
            ]
            + [{"file": "Movies/Film.mkv", "title": "Film", "kind": "movie"}]
        )
        catalog._local[:] = rows
        self.addCleanup(catalog._local.clear)
        watch.choose("local:TV/Some Show/S01E01.mkv", words="en/")
        watch.choose("local:TV/Some Show/S01E01.mkv", sound="Dutch|5.1")
        self.assertEqual(
            watch.choice("local:TV/Some Show/S01E02.mkv"), {"words": "en/", "sound": "Dutch|5.1"}
        )
        self.assertEqual(watch.choice("local:Movies/Film.mkv"), {})
        found = {
            "audio": [
                {"index": 1, "language": "en", "rest": ", stereo", "title": ""},
                {"index": 2, "language": "nl", "rest": ", stereo", "title": ""},
            ]
        }
        # the language counts more than the number of speakers
        self.assertEqual(watch._audio(found, "Dutch|5.1")["index"], 2)

    def test_whoever_watches_again_is_in_the_middle_of_it(self):
        catalog._local[:] = [{"file": "x", "title": "X", "kind": "movie"}]
        self.addCleanup(catalog._local.clear)
        watch.note("local:x", 5900, 6000)
        self.assertEqual(watch.places(), ({}, ["local:x"]))
        watch.note("local:x", 600, 6000)
        self.assertEqual(watch.places(), ({"local:x": [600, 6000]}, []))

    def test_what_waits_for_a_rainy_day(self):
        from reelhaul import shelf
        shelf.keep("movie:One", True)
        shelf.keep("tv:Two", True)
        shelf.keep("movie:One", True)
        self.assertEqual(shelf.rainy(), ["movie:One", "tv:Two"])
        shelf.keep("movie:One", False)
        self.assertEqual(shelf.rainy(), ["tv:Two"])
        with self.assertRaises(Problem):
            shelf.keep("../x", True)


if __name__ == "__main__":
    unittest.main()
