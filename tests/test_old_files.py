"""Old and odd files: discs, subtitles written by hand, films that lie about themselves."""
import gzip
import http.server
import os
import re
import sys
import tempfile
import threading
import unittest

os.environ.setdefault("STATE_DIR", tempfile.mkdtemp())
os.environ.setdefault("LIBRARY_DIR", tempfile.mkdtemp())
sys.path.insert(
    0,
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "reelhaul-app", "hooks", "app"),
)

from reelhaul import cues, discs, images, library, pieces, quality, watch  # noqa: E402

LINES = "1\n00:00:02,000 --> 00:00:04,000\nFirst\n\n2\n00:00:06,500 --> 00:00:08,000\nSecond\n"
SCRIPT = """[Script Info]
[Events]
Format: Layer, Start, End, Style, Text
Dialogue: 0,0:00:06.50,0:00:08.00,Default,{\\an8}Second, with a comma\\Nand a row
Dialogue: 0,0:00:02.00,0:00:04.00,Default,{\\i1}First{\\i0} & <last>
Dialogue: 0,0:00:03.00,0:00:04.00,Default,{\\p1}m 0 0 l 10 10{\\p0}
"""


class Words(unittest.TestCase):
    def times(self, text):
        return [line for line in text.split("\n") if "-->" in line]

    def test_the_usual_kind(self):
        self.assertEqual(
            cues.to_vtt(LINES, ".srt"),
            "WEBVTT\n\n00:00:02.000 --> 00:00:04.000\nFirst\n\n00:00:06.500 --> 00:00:08.000\nSecond\n\n",
        )

    def test_written_without_care(self):
        text = cues.to_vtt(
            "0:0:2.0-->0:0:4\r\nFirst\r\n\r\nstill first\r\n7\r\n00:06,5 --> 00:08,000 X1:10\r\n<font color=red>Second</font> {\\an8}",
            ".srt",
        )
        self.assertEqual(
            self.times(text), ["00:00:02.000 --> 00:00:04.000", "00:00:06.500 --> 00:00:08.000"]
        )
        self.assertIn("First\nstill first\n", text)
        self.assertNotIn("font", text)
        self.assertNotIn("7", text)

    def test_letters_of_every_kind(self):
        for raw, language in (
            (LINES.replace("First", "Žluť").encode("utf-16"), ""),
            (LINES.replace("First", "Žluť").encode("cp1250"), "cs"),
            (LINES.replace("First", "Žluť").encode("utf-8-sig"), ""),
        ):
            self.assertIn("Žluť", cues.to_vtt(cues.read(raw, language), ".srt"))

    def test_a_script_with_styles(self):
        text = cues.to_vtt(SCRIPT, ".ass")
        self.assertEqual(
            self.times(text), ["00:00:02.000 --> 00:00:04.000", "00:00:06.500 --> 00:00:08.000"]
        )
        self.assertIn("<i>First</i> &amp; &lt;last>", text)
        self.assertIn("Second, with a comma\nand a row", text)

    def test_words_that_count_in_pictures(self):
        self.assertIn(
            "00:00:02.000 --> 00:00:04.000\nFirst\nrow",
            cues.to_vtt("{1}{1}25.0\n{50}{100}{y:i}First|row\n", ".sub", 25),
        )

    def test_nothing_to_read(self):
        with self.assertRaises(ValueError):
            cues.to_vtt("hello", ".srt")


class Discs(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()

    def put(self, name, size):
        path = os.path.join(self.folder, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(bytes([len(name) % 251]) * size)
        return path

    def test_a_dvd_is_one_film_with_the_name_of_its_folder(self):
        for name, size in (
            ("VIDEO_TS.VOB", 5), ("VTS_01_0.VOB", 5), ("VTS_01_1.VOB", 30), ("VTS_02_0.VOB", 9),
            ("VTS_02_1.VOB", 100), ("VTS_02_2.VOB", 70)
        ):
            self.put("Movies/Some Film (1999)/VIDEO_TS/" + name, size)
        before, library.ROOT = library.ROOT, self.folder
        new = {
            "files": set(),
            "videos": [],
            "episodes": set(),
            "movies": {},
            "shows": {},
            "folders": set(),
        }
        try:
            folder = os.path.join(self.folder, "Movies/Some Film (1999)/VIDEO_TS")
            films = discs.films(folder, os.listdir(folder))
            self.assertEqual(films, ["VTS_02_1.VOB"])
            library._note_video(
                new, ["Movies", "Some Film (1999)", "VIDEO_TS"], folder, films[0], films
            )
        finally:
            library.ROOT = before
        film = new["videos"][0]
        self.assertEqual(
            (film["name"], film["size"], film["path"]),
            ("Some Film (1999).vob", 170, ["Movies", "Some Film (1999)"]),
        )
        self.assertEqual(film["file"], "Movies/Some Film (1999)/VIDEO_TS/VTS_02_1.VOB")

    def test_its_parts_read_as_one(self):
        first = self.put("VTS_01_1.VOB", 10)
        with open(self.put("VTS_01_2.VOB", 0), "wb") as f:
            f.write(b"0123456789")
        self.assertTrue(discs.whole(first).startswith("concat:"))
        with discs.Joined(first) as film:
            film.seek(8)
            self.assertEqual(
                (film.size, len(film.read(100)), film.read(3), film.read(100), film.read(5)),
                (20, 2, b"012", b"3456789", b""),
            )

    def test_any_other_folder_stays_as_it_is(self):
        self.assertIsNone(discs.films(self.folder, ["Film.vob", "Other.mkv"]))
        self.assertEqual(discs.parts("/films/Film.vob"), ["/films/Film.vob"])


class Pictures(unittest.TestCase):
    def test_a_newer_picture_stays_for_a_screen_that_knows_it(self):
        video = {"codec": "av1", "rest": " (Main), yuv420p10le(tv), 1920x1080"}
        self.assertFalse(watch._is_usual(video))
        self.assertTrue(watch._is_usual(video, quality.ears({"takes": ["av1", "aac"]})))

    def test_rare_colours_are_never_sent_as_they_are(self):
        found = {
            "video": [{"codec": "h264", "rest": " (High 4:4:4 Predictive), yuv444p, 640x360"}],
            "audio": [],
        }
        self.assertFalse(watch._plays_already("Film.mp4", found, None))

    def test_sound_that_begins_late_gets_silence_before_it(self):
        sound = {"codec": "dts", "rest": " (DTS), 48000 Hz, stereo, fltp"}
        self.assertIn("first_pts=0", " ".join(quality.way(sound, ("aac",), "aac", True)))
        self.assertIn("first_pts=0", " ".join(quality.way(sound, ("aac", "flac"), "aac", True)))
        # after a jump the sound may begin before 0
        self.assertNotIn("first_pts=0", " ".join(quality.way(sound, ("aac",), "aac")))

    def test_the_sound_of_a_telephone_is_made_for_a_player(self):
        self.assertEqual(
            quality.way(
                {"codec": "ra_144", "rest": " (real_144), 8000 Hz, mono, s16"},
                ("aac",),
                "aac",
                True,
            )[-2:],
            ["-ar", "48000"],
        )

    def test_sound_nobody_could_name_does_not_count_as_begun(self):
        now = {"folder": tempfile.mkdtemp()}
        for first, good in (
            (b"", False),
            (b"moov ac-3 stts", False),
            (b"moov ac-3 dac3 stts", True),
            (b"moov mp4a esds", True),
        ):
            with open(os.path.join(now["folder"], "init.mp4"), "wb") as f:
                f.write(first)
            self.assertEqual(pieces._says_all(now), good)

    def test_a_film_that_goes_out_as_it_is_takes_nobodys_place(self):
        before = dict(watch._open)
        watch._open.clear()
        watch._open.update(
            {"a": {"process": None}, "b": {"process": None, "asked": 0}, "c": {"process": 1}}
        )
        try:
            self.assertEqual(watch._busy(), 2)
        finally:
            watch._open.clear()
            watch._open.update(before)

    def test_an_odd_width_becomes_even(self):
        self.assertIn("trunc(", " ".join(pieces._picture_by_processor({"rest": " 853x480"})[1]))


class Images(unittest.TestCase):
    """dvd.iso.gz is a DVD with two parts, blu.iso.gz a Blu-ray with a trailer. The films in them
    are only letters.
    """

    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.mkdtemp()
        for name in ("dvd.iso", "blu.iso"):
            with gzip.open(
                os.path.join(os.path.dirname(os.path.abspath(__file__)), name + ".gz")
            ) as packed, open(os.path.join(cls.folder, name), "wb") as f:
                f.write(packed.read())
        cls.dvd, cls.blu = os.path.join(cls.folder, "dvd.iso"), os.path.join(cls.folder, "blu.iso")
        cls.films = {
            cls.dvd: b"first part " * 400 + b"second" * 100, cls.blu: bytes(range(256)) * 48
        }

    @staticmethod
    def all_of(film):
        data = b""
        while block := film.read(1000):
            data += block
        return data

    def test_the_film_comes_out_whole(self):
        for path, film in self.films.items():
            joined = discs.Joined(path)
            self.assertEqual(joined.size, len(film))
            self.assertEqual(self.all_of(joined), film)
            joined.seek(4395)
            self.assertEqual(self.all_of(joined), film[4395:])
            joined.close()

    def test_both_lists_of_files_say_the_same(self):
        reader = images._Reader(self.dvd)
        old, new = images._iso9660(reader), images._udf(reader)
        reader.close()
        self.assertEqual({name: old[name] for name in new}, new)
        self.assertIn("/VIDEO_TS/VTS_01_2.VOB", new)

    def test_ffmpeg_is_told_where_the_film_lies(self):
        for path, film in self.films.items():
            pieces_ = re.findall(r"subfile,,start,(\d+),end,(\d+),,:", discs.whole(path))
            self.assertEqual(sum(int(end) - int(start) for start, end in pieces_), len(film))
            self.assertTrue(discs.whole(path).startswith("concat:subfile,,"))

    def test_the_languages_lie_beside_the_film(self):
        self.assertEqual(
            discs.languages(self.dvd), {0x80: "en", 0x89: "de", 0x20: "en", 0x22: "fr"}
        )
        self.assertEqual(discs.languages(self.blu), {0x1100: "eng", 0x1101: "deu", 0x1200: "fra"})

    def test_an_image_on_the_internet(self):
        folder = self.folder

        class Pieces(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                begin, end = map(
                    int, re.match(r"bytes=(\d+)-(\d+)", self.headers["Range"]).groups()
                )
                with open(folder + self.path, "rb") as f:
                    f.seek(begin)
                    data = f.read(end - begin + 1)
                self.send_response(206)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *said):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pieces)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for path in self.films:
            address = "http://127.0.0.1:%d/%s#.iso" % (server.server_port, os.path.basename(path))
            self.assertEqual(images.film(address), images.film(path))
            self.assertNotIn("#", discs.whole(address))
            self.assertTrue(discs.is_disc(address))
        server.shutdown()
        server.server_close()

    def test_a_disc_with_programs_is_no_film(self):
        path = os.path.join(self.folder, "setup.iso")
        for data in (b"", b"MZ" * 40000, open(self.dvd, "rb").read()[:200000]):
            with open(path, "wb") as f:
                f.write(data)
            images._film.cache_clear()
            self.assertIsNone(images.film(path))

    def test_a_lock_is_seen_and_left_alone(self):
        for mark, locked in ((0, False), (0x30, True)):
            path = os.path.join(self.folder, "VTS_01_1.VOB")
            with open(path, "wb") as f:
                f.write(
                    (
                        b"\0\0\1\xba"
                        + bytes(10)
                        + b"\0\0\1\xe0\0\0"
                        + bytes([0x80 | mark])
                        + bytes(2027)
                    ) * 100
                )
            self.assertEqual(discs.is_locked(path), locked)


class Torn(unittest.TestCase):
    def test_a_film_whose_rest_never_arrived(self):
        box = b"\0\0\0\x10ftypisom\0\0\0\0" + b"\0\0\x10\0mdat"
        cluster = b"\x1a\x45\xdf\xa3\x80\x18\x53\x80\x67\x01\0\0\0\0\0\x10\0"
        for name, head, whole in (
            ("a.mp4", box, 16 + 4096),
            ("a.mkv", cluster, len(cluster) + 4096),
            ("a.avi", b"RIFF\0\x10\0\0AVI ", 8 + 4096),
        ):
            path = os.path.join(tempfile.mkdtemp(), name)
            for size, torn in ((whole, False), (whole // 2, True)):
                with open(path, "wb") as f:
                    f.write(head.ljust(size, b"x"))
                self.assertEqual(watch.is_torn(path), torn, name)
        for junk in (b"", b"hello", b"\x47\x40\x11\x10" * 50):
            with open(path, "wb") as f:
                f.write(junk)
            self.assertFalse(watch.is_torn(path))

    def test_nobody_has_seen_its_end(self):
        watch._open["torn"] = {"key": "local:torn", "torn": True, "used": 0}
        try:
            watch.note("local:torn", 99, 100)
            self.assertNotIn("local:torn", watch.load("watching.json").get("_seen", {}))
        finally:
            del watch._open["torn"]


class Scratched(unittest.TestCase):
    def test_a_film_that_stopped_at_a_scratch_gets_a_second_way(self):
        folder = tempfile.mkdtemp()
        now = {
            "path": "/scratched.vob",
            "folder": folder,
            "process": type("Done", (), {"returncode": 183}),
        }
        with open(os.path.join(folder, "index.m3u8"), "w") as f:
            f.write("#EXTM3U\n#EXT-X-ENDLIST\n")
        self.assertFalse(pieces._came_through(now))  # the first time the sound was only copied
        self.assertTrue(pieces._came_through(now))
        now["process"].returncode = 0
        self.assertTrue(pieces._came_through(dict(now, path="/good.mkv")))


class Painted(unittest.TestCase):
    def test_pictures_leave_as_they_are_and_words_as_words(self):
        self.assertIn("copy", watch.words_as("text1.mks"))
        self.assertIn("webvtt", watch.words_as("text1.vtt"))

    def test_the_page_asks_only_for_the_rest(self):
        number = "ab" * 8
        os.makedirs(os.path.join(watch.CACHE, number), exist_ok=True)
        with open(os.path.join(watch.CACHE, number, "text1.mks.part"), "wb") as f:
            f.write(b"0123456789")
        self.assertEqual(watch.file(number, "text1@0.mks")[0], b"0123456789")
        self.assertEqual(watch.file(number, "text1@7.mks")[0], b"789")
        self.assertEqual(watch.file(number, "text2@0.mks")[0], b"")
        self.assertIsNone(watch.file(number, "../text1@0.mks"))

    def test_the_oldest_sound_is_counted(self):
        for ears in (("aac",), ("aac", "flac")):
            self.assertIn(
                "asetpts=N/SR/TB",
                " ".join(
                    quality.way(
                        {"codec": "ra_144", "rest": " (real_144), 8000 Hz, mono, s16"}, ears, "aac"
                    )
                ),
            )


if __name__ == "__main__":
    unittest.main()
