"""Followed titles wait for their day, Undo puts a title back, and the calendar knows every date."""
import os
import sys
import time
import unittest
from unittest import mock

from fakes import APP, AppTest

sys.path.insert(0, APP)
from reelhaul import schedule, titles  # noqa: E402
from reelhaul.net import Problem  # noqa: E402

HOUR, DAY = 3600, 86400


def show(*episodes):
    seasons = {}
    for season, number, date in episodes:
        seasons.setdefault(season, []).append({"episode": number, "date": date})
    return {"seasons": [{"season": season, "episodes": each} for season, each in seasons.items()]}


class Plan(unittest.TestCase):
    def setUp(self):
        test = mock.patch.object(schedule, "_TEST", 0)
        test.start()
        self.addCleanup(test.stop)
        self.now = time.time()

    def plan(self, answer, last=(1, 2), created=0, **more):
        wish = dict(
            schedule._wish("Some Show", "tv", ""),
            last=list(last),
            created=self.now - created,
            **more
        )
        with mock.patch.object(
            titles,
            "show",
            side_effect=answer if isinstance(answer, Exception) else None,
            return_value=answer,
        ):
            plan = schedule._plan(wish)
        return plan, plan["next"] - time.time()

    def test_it_waits_for_the_day(self):
        date = self.now + 40 * DAY
        plan, wait = self.plan(show((1, 1, 1), (1, 2, 2), (2, 1, date)))
        self.assertEqual((plan["date"], plan["pace"]), (date, 0))
        self.assertAlmostEqual(wait, DAY, delta=5)  # only the date is asked again
        plan, wait = self.plan(show((1, 3, self.now + 600)))
        self.assertAlmostEqual(wait, 600, delta=5)

    def test_it_looks_often_when_it_is_out_and_less_later(self):
        for age, pace in ((HOUR, HOUR), (5 * DAY, 6 * HOUR), (60 * DAY, DAY)):
            plan, wait = self.plan(show((1, 3, self.now - age)), created=90 * DAY)
            self.assertEqual(plan["pace"], pace)
            self.assertAlmostEqual(wait, pace, delta=5)

    def test_an_old_gap_does_not_hide_the_next_season(self):
        premiere = self.now + 30 * DAY
        self.assertEqual(self.plan(show((1, 3, 1000), (2, 1, premiere)))[0]["date"], premiere)
        aired = self.now - 20 * DAY  # it came while the show was followed, and is not found yet
        self.assertEqual(
            self.plan(show((1, 3, aired), (2, 1, premiere)), created=60 * DAY)[0]["date"], aired
        )
        self.assertEqual(
            self.plan(show((1, 3, 1000), (2, 1, self.now - 60)), created=60 * DAY)[0]["pace"], HOUR
        )

    def test_once_a_day_when_nobody_knows(self):
        self.assertEqual(self.plan(show((1, 1, 1)))[0]["pace"], DAY)
        self.assertEqual(self.plan(Problem("TVmaze does not know this show"))[0], mock.ANY)
        self.assertEqual(self.plan(Problem("x"))[0]["date"], 0)

    def test_a_known_date_survives_a_lost_connection(self):
        date = self.now + 9 * DAY
        self.assertEqual(self.plan(Problem("x", temporary=True), date=date)[0]["date"], date)

    def test_chosen_episodes(self):
        later = self.now + 9 * DAY
        self.assertEqual(self.plan(show((1, 5, later)), only=[[1, 5]])[0]["date"], later)
        self.assertEqual(
            self.plan(
                show((1, 5, self.now - DAY), (1, 6, later)), only=[[1, 5], [1, 6]]
            )[0]["pace"],
            HOUR,
        )
        # just asked for
        self.assertEqual(self.plan(show((1, 5, 1000)), only=[[1, 5]])[0]["pace"], HOUR)


class Undo(AppTest):
    def test_a_title_comes_back_as_it_was(self):
        self.post("/api/sources/choose", {"sources": ["s1"]})
        if not self.get("/api/status")["search"]["sources"]:
            self.stop()
            import json
            path = os.path.join(self.state, "config.json")
            with open(path) as f:
                saved = json.load(f)
            saved["sources"] = {"s1": "Example"}
            with open(path, "w") as f:
                json.dump(saved, f)
            self.start()
        self.assertEqual(
            self.post("/api/schedule", {"title": "Some Show", "kind": "tv", "quality": "720p"})[0],
            200,
        )
        before = self.get("/api/status")["schedule"]
        self.post("/api/schedule/remove", {"id": before[0]["id"]})
        self.assertEqual(self.get("/api/status")["schedule"], [])
        self.assertEqual(self.post("/api/schedule/restore", {"id": before[0]["id"]})[0], 200)
        self.assertEqual(self.get("/api/status")["schedule"], before)
        self.assertEqual(self.post("/api/schedule/restore", {"id": before[0]["id"]})[0], 400)

    def test_the_calendar_has_no_end(self):
        self.services.shows = {"Some Show": [[1, 1, "2020-01-01"], [2, 1, "2099-03-14"]]}
        self.put("TV/Some Show/Season 01/Some.Show.S01E01.1080p.mkv", b"x" * 100)
        self.stop()
        self.start()
        days = self.until(lambda: self.post("/api/calendar", {})[1]["result"])
        self.assertEqual(
            [(day["title"], day["what"]) for day in days], [("Some Show", "Season 2, Episode 1")]
        )


if __name__ == "__main__":
    unittest.main()
