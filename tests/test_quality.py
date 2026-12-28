import sys
import unittest

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import quality, watch  # noqa: E402
from unittest import mock  # noqa: E402

SAID = """Input #0, matroska,webm, from 'film.mkv':
  Duration: 01:40:00.00, start: 0.000000, bitrate: 60000 kb/s
  Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x2160 [SAR 1:1 DAR 16:9], 23.98 fps (default)
      Metadata:
        title           : The picture
      Side data:
        DOVI configuration record: version: 1.0, profile: 8, level: 6, rpu flag: 1, el flag: 0, bl flag: 1, compatibility id: 1
  Stream #0:1(eng): Audio: truehd (Dolby TrueHD + Dolby Atmos), 48000 Hz, 7.1, s32 (24 bit) (default)
  Stream #0:2(eng): Audio: eac3 (Dolby Digital Plus + Dolby Atmos), 48000 Hz, 5.1(side), fltp, 768 kb/s
  Stream #0:3(fre): Audio: dts (DTS-HD MA), 48000 Hz, 5.1(side), s32p (24 bit)
  Stream #0:4(ger): Audio: dts (dca) (DTS), 48000 Hz, 5.1(side), fltp, 1536 kb/s
  Stream #0:5(ita): Audio: aac (LC), 48000 Hz, stereo, fltp
"""


class Inside(unittest.TestCase):
    def test_clear_voices(self):
        """Voices forward: the film is mixed anew for two speakers, the voices come from the middle
        one, and it stays 48 kHz.
        """
        middle = "c0=.5*c2+"
        for kind, voice in (("5.1(side)", middle), ("7.1", middle), ("stereo", "c0=.75*c0+")):
            sound = {"codec": "aac", "rest": " (LC), 48000 Hz, %s, fltp" % kind}
            made = quality.way(sound, ("aac", "clear"), "aac", True)
            self.assertNotIn("copy", made)
            self.assertIn(voice, made[1])
            self.assertNotIn("loudnorm", made[1])  # it turns the voices down after a bang
            self.assertEqual(made[-4:], ["-ac", "2", "-ar", "48000"])
        self.assertNotIn(
            "pan",
            quality.way(
                {"codec": "aac", "rest": " (LC), 48000 Hz, mono, fltp"}, ("clear",), "aac"
            )[1],
        )

    def test_a_film_says_what_it_holds(self):
        with mock.patch.object(watch.subprocess, "run", return_value=mock.Mock(stderr=SAID)):
            found = watch._inspect("film.mkv")
        self.assertEqual(
            (found["video"][0]["dolby"], found["video"][0]["title"]), (8, "The picture")
        )
        self.assertEqual(
            quality.of(found, found["audio"][0]),
            {"picture": "dolby", "atmos": True, "lossless": True, "channels": "7.1"},
        )
        self.assertEqual(
            [
                (each["atmos"], each["lossless"], each["channels"])
                for each in map(quality.sound_of, found["audio"][1:])
            ],
            [
                (True, False, "5.1"),
                (False, True, "5.1"),
                (False, False, "5.1"),
                (False, False, "stereo"),
            ],
        )
        self.assertEqual(
            [quality.around(each) for each in found["audio"]], [True, True, True, True, False]
        )
        self.assertEqual(quality.of(found, None)["channels"], "")

    def test_the_sound_stays_as_it_is_where_a_screen_can_play_it(self):
        with mock.patch.object(watch.subprocess, "run", return_value=mock.Mock(stderr=SAID)):
            truehd, atmos, dts, _, stereo = watch._inspect("film.mkv")["audio"]
        mac = quality.ears(
            {"around": True, "takes": ["aac", "ec-3", "ac-3", "flac", "something else"]}
        )
        two, old = quality.ears({"takes": ["aac", "flac"]}), quality.ears({})
        self.assertEqual((mac, old), (("aac", "ac-3", "ec-3", "flac", "many"), ()))
        # Dolby Atmos arrives untouched
        self.assertEqual(quality.way(atmos, mac, "aac"), ["-c:a", "copy"])
        self.assertEqual(quality.way(stereo, two, "aac")[:2], ["-c:a", "copy"])
        # no browser knows these, so they become FLAC with every speaker and every bit
        for each in (truehd, dts):
            self.assertEqual(
                quality.way(each, mac, "aac"),
                ["-af", quality.BLOCKS, "-c:a", "flac", "-sample_fmt", "s32"],
            )
        self.assertEqual(quality.way(truehd, two, "aac")[-2:], ["-ac", "2"])
        # the way that works everywhere
        self.assertEqual(
            quality.way(truehd, old, "aac"), ["-c:a", "aac", "-b:a", "192k", "-ac", "2"]
        )
        self.assertEqual(quality.way(truehd, quality.ears({"around": True}), "aac")[-1], "6")

    def test_very_fine_sound_comes_down_to_what_a_film_player_takes(self):
        fine = {"codec": "flac", "rest": ", 96000 Hz, 5.1, s32 (24 bit)"}
        for ears in (("flac", "many"), ()):
            self.assertEqual(quality.way(fine, ears, "aac")[-2:], ["-ar", "48000"])
        self.assertTrue(
            quality.untouched(dict(fine, rest=", 48000 Hz, 5.1, s16"), ("flac", "many"))
        )

    def test_a_bright_and_a_plain_picture(self):
        rest = " (Main 10), yuv420p10le(tv, bt2020nc/bt2020/%s), 3840x2160"
        self.assertEqual(
            [
                quality.picture({"rest": rest % name})
                for name in ("smpte2084", "arib-std-b67", "bt709")
            ],
            ["bright", "bright", ""],
        )


if __name__ == "__main__":
    unittest.main()
