"""Places in films and shows that were watched in Put.io's own apps or in Emby."""
import sys
import time
import unittest
from unittest import mock

from fakes import APP
from test_watch import Private

sys.path.insert(0, APP)
from reelhaul import catalog, elsewhere, emby, shelf, state, watch  # noqa: E402

LONG_AGO = "2025-01-02T03:04:05"


def putio(number, episode, start=0, **more):
    return dict({
        "key": "putio:%d" % number, "source": "putio", "id": str(number), "size": 5,
        "name": "Some.Show.S01E%02d.mkv" % episode, "kind": "tv", "title": "Some Show", "year": "",
        "season": 1, "episode": episode, "extra": "", "ready": True, "have": False, "copy": False,
        "created": LONG_AGO, "touched": "", "subtitles": [], "start": start
    }, **more)


def disk(file, kind, title, season=0, episode=0):
    return {
        "file": file, "name": file, "kind": kind, "title": title, "year": "", "season": season,
        "episode": episode, "extra": "", "size": 5, "path": [], "created": "", "ask": ""
    }


class Elsewhere(Private):
    def setUp(self):
        super().setUp()
        self.kept = dict(state.videos), list(catalog._local)
        state.videos.clear()
        catalog._local[:] = []
        state.config.update(putio_key="k", emby_key="")
        quiet = mock.patch.object(elsewhere, "measure")
        quiet.start()
        self.addCleanup(quiet.stop)

    def tearDown(self):
        state.videos.clear()
        state.videos.update(self.kept[0])
        catalog._local[:] = self.kept[1]
        emby.halfway.clear()
        emby.finished.clear()
        elsewhere.listed[0] = 0
        elsewhere._silent.clear()
        super().tearDown()

    def look(self, *rows):
        state.videos.clear()
        state.videos.update({row["key"]: row for row in rows})
        elsewhere.listed[0] = round(time.time())
        watch.follow()
        return [
            (card["episode"], card["at"], card.get("next", False)) for card in shelf.continuing()
        ]

    def later(self, seconds):
        return mock.patch.object(time, "time", return_value=time.time() + seconds)

    def places(self):
        return state.load("watching.json")

    def test_a_show_left_in_put_io_is_one_of_the_unfinished(self):
        self.assertEqual(self.look(putio(1, 1), putio(2, 2, 900)), [(2, 900, False)])
        self.assertEqual(self.places()["putio:2"][2], elsewhere.moment(LONG_AGO))
        self.assertEqual(self.look(putio(1, 1), putio(2, 2, 1200)), [(2, 1200, False)])
        self.assertAlmostEqual(self.places()["putio:2"][2], time.time(), delta=5)

    def test_seen_to_the_end_in_put_io_brings_the_next_episode(self):
        self.assertEqual(self.look(putio(1, 1, 1), putio(2, 2)), [(2, 0, True)])

    def test_finished_there_takes_only_its_own_place_away(self):
        self.look(putio(1, 1, 900))
        self.assertEqual(self.look(putio(1, 1, 0)), [])
        self.look(putio(1, 1, 700))
        watch.note("putio:1", 1500, 3000)
        self.assertEqual(self.look(putio(1, 1, 0)), [(1, 1500, False)])

    def test_the_same_second_is_no_news_and_the_place_of_reelhaul_stays(self):
        self.look(putio(1, 1, 900))
        with self.later(100):
            watch.note("putio:1", 1500, 3000)
        with self.later(200):
            # it may be older than what was watched here since the last look
            self.assertEqual(self.look(putio(1, 1, 950)), [(1, 1500, False)])
        with self.later(300):
            self.assertEqual(self.look(putio(1, 1, 950)), [(1, 1500, False)])

    def test_put_io_wins_again_after_a_look_without_news(self):
        self.look(putio(1, 1, 900))
        with self.later(100):
            watch.note("putio:1", 1500, 3000)
        with self.later(200):
            self.look(putio(1, 1, 900))
        with self.later(300):
            self.assertEqual(self.look(putio(1, 1, 2500)), [(1, 2500, False)])
            self.assertEqual(self.places()["putio:1"][1], 3000)  # its length is still known
        with self.later(400):
            self.assertEqual(self.look(putio(1, 1, 2900)), [])
            self.assertTrue(watch.seen("putio:1"))

    def test_the_copy_on_the_disk_keeps_its_newer_place(self):
        file = "TV/Some Show/Season 1/Some.Show.S01E01.mkv"
        catalog._local[:] = [disk(file, "tv", "Some Show", 1, 1)]
        self.look(putio(1, 1, have=True))
        with self.later(100):
            watch.note("local:" + file, 2000, 3000)
        with self.later(200):
            self.assertEqual(self.look(putio(1, 1, 900, have=True)), [(1, 2000, False)])
        with self.later(500):
            self.assertEqual(self.look(putio(1, 1, 2400, have=True)), [(1, 2400, False)])
        self.assertEqual(self.places()["local:" + file][:2], [2400, 3000])

    def test_stopped_here_and_watched_on_there_before_the_next_look(self):
        for start, left in ((2500, [(1, 2500, False)]), (1, [])):
            self.look(putio(1, 1, 900))
            with self.later(100):
                watch.note("putio:1", 1500, 3000)
            with self.later(200):
                self.assertEqual(self.look(putio(1, 1, start)), left)
            state.save("watching.json", {})

    def test_what_was_finished_here_stays_finished(self):
        self.look(putio(1, 1, 900))
        with self.later(100):
            watch.note("putio:1", 2990, 3000)
        with self.later(200):
            self.assertEqual(self.look(putio(1, 1, 1200)), [])

    def test_the_copy_on_the_disk_may_have_no_year(self):
        catalog._local[:] = [disk("Movies/Far Film.mkv", "movie", "Far Film")]
        film = dict(kind="movie", title="Far Film", year="2001", season=0, have=True)
        self.look(putio(1, 0, **film))
        with self.later(100):
            watch.note("local:Movies/Far Film.mkv", 3000, 6000)
        with self.later(200):
            self.look(putio(1, 0, 900, **film))
        self.assertEqual(self.places()["local:Movies/Far Film.mkv"][:2], [3000, 6000])

    def test_a_very_old_place_gets_its_length_once(self):
        self.look(putio(1, 1))
        state.save("watching.json", {"putio:1": 900})
        with mock.patch.object(watch, "_away", return_value=[{"url": "https://x"}]), \
                mock.patch.object(watch, "ready", return_value=True), \
                mock.patch.object(watch, "_inspect", return_value={"duration": 3000}) as asked:
            for _ in range(2):
                elsewhere._measuring.acquire()
                elsewhere._measure()
        self.assertEqual((asked.call_count, self.places()["putio:1"][:2]), (1, [900, 3000]))

    def test_a_film_that_leaves_and_comes_back_is_no_news(self):
        self.look(putio(1, 1, 900), putio(2, 2))
        with self.later(100):
            watch.note("putio:1", 1500, 3000)
        for away in ([putio(1, 1, 900, kind="other"), putio(2, 2)], [putio(2, 2)], []):
            with self.later(200):
                self.look(*away)
            with self.later(300):
                self.assertEqual(
                    self.look(putio(1, 1, 900), putio(2, 2)), [(1, 1500, False)])

    def test_another_account_brings_its_own_days(self):
        self.look(putio(1, 1, 900))
        self.look(putio(7, 3, 800))
        self.assertEqual(self.places()["putio:7"][2], elsewhere.moment(LONG_AGO))

    def test_a_film_that_does_not_say_its_length_is_not_asked_again(self):
        self.look(putio(1, 1, 900))
        with mock.patch.object(watch, "_away", return_value=[{"url": "https://x"}]), \
                mock.patch.object(watch, "ready", return_value=True), \
                mock.patch.object(watch, "_inspect", return_value={"duration": 0}) as asked:
            for _ in range(3):
                elsewhere._measuring.acquire()
                elsewhere._measure()
        self.assertEqual(asked.call_count, 1)

    def test_the_first_look_never_touches_what_reelhaul_knows(self):
        state.videos["putio:1"] = putio(1, 1)
        watch.note("putio:1", 1500, 3000)
        self.assertEqual(self.look(putio(1, 1, 900)), [(1, 1500, False)])

    def test_a_list_of_an_older_reelhaul_says_nothing(self):
        row = putio(1, 1)
        del row["start"]
        self.look(row)
        self.assertNotIn("_putio", self.places())

    def test_a_short_look_does_not_count(self):
        self.assertEqual(self.look(putio(1, 1, 12)), [])

    def test_the_length_of_a_film_on_put_io_is_asked_once(self):
        self.look(putio(1, 1, 900), putio(2, 2))
        with mock.patch.object(watch, "_away", return_value=[{"url": "https://x"}]), \
                mock.patch.object(watch, "ready", return_value=True), \
                mock.patch.object(watch, "_inspect", return_value={"duration": 3000}) as asked:
            elsewhere._measuring.acquire()
            elsewhere._measure()
            elsewhere._measuring.acquire()
            elsewhere._measure()
        self.assertEqual(asked.call_count, 1)
        self.assertEqual(self.places()["putio:1"][:2], [900, 3000])

    def test_a_length_that_says_it_was_the_end_marks_it_as_seen(self):
        self.look(putio(1, 1, 2990), putio(2, 2))
        with mock.patch.object(watch, "_away", return_value=[{"url": "https://x"}]), \
                mock.patch.object(watch, "ready", return_value=True), \
                mock.patch.object(watch, "_inspect", return_value={"duration": 3000}):
            elsewhere._measuring.acquire()
            elsewhere._measure()
        self.assertEqual([card["episode"] for card in shelf.continuing()], [2])

    def test_what_happened_last_counts_between_emby_and_reelhaul(self):
        state.config["emby_key"] = "k"
        file = "TV/Some Show/Season 1/Some.Show.S01E01.mkv"
        catalog._local[:] = [disk(file, "tv", "Some Show", 1, 1)]
        end, now = emby._end(file), time.time()
        watch.note("local:" + file, 600, 3000)
        emby.halfway[end] = (300, 3000, now - 60)
        self.assertEqual(self.look(), [(1, 600, False)])
        emby.halfway[end] = (900, 3000, now + 60)
        self.assertEqual(self.look(), [(1, 900, False)])
        emby.finished[end] = now + 90
        self.assertEqual(self.look(), [])
        self.assertTrue(watch.seen("local:" + file))

    def test_emby_is_read_the_way_it_answers(self):
        path = "/data/TV/Some Show/Season 1/Some.Show.S01E0%d.mkv"

        def item(number, ticks, day):
            return {
                "Path": path % number, "RunTimeTicks": 30_000_000_000,
                "UserData": {"PlaybackPositionTicks": ticks, "LastPlayedDate": day}
            }
        people = [{"Id": "ann", "Name": "Ann"}]

        def call(_, where, **__):
            if where == "/Users":
                return state.json.dumps(people)
            half = "IsResumable" in where
            return state.json.dumps({"Items": [
                item(2, 9_000_000_000, "2026-12-26T20:11:05.0000000Z") if half
                else item(1, 0, "2026-12-26T19:11:05.0000000Z")
            ]})
        with mock.patch.object(emby, "call", call):
            _, half, done = emby._read_people()
            [(seconds, length, when)] = half.values()
            self.assertEqual((seconds, length), (900, 3000))
            self.assertEqual(when, elsewhere.moment("2026-12-26T20:11:05"))
            self.assertEqual(len(done), 1)
            people.append({"Id": "bob", "Name": "Bob"})
            # with two people nobody knows whose evening it was
            watched, half, done = emby._read_people()
            self.assertEqual((len(watched), len(half), len(done)), (1, 1, 0))


if __name__ == "__main__":
    unittest.main()
