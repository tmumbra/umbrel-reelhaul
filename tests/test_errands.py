"""One film through Offcloud and home, and what may be deleted there."""
import os
import sys
import unittest

from fakes import APP, EPISODE, FILM
from test_search import Search, result

sys.path.insert(0, APP)
NAME = "Some.Film.2011.1080p.WEB"
SAVED = "Movies/Some Film (2011)/%s.mkv" % NAME


class Errands(Search):
    def setUp(self):
        super().setUp()
        self.connect("offcloud")
        self.choose()

    def start(self, **settings):
        super().start(**dict({"ERRAND_SECONDS": "0.2"}, **settings))

    def send(self):
        offer = self.find("some film", result(1, NAME))[0]["parts"][0]["versions"][0]
        return self.post("/api/search/download", {"id": offer["id"], "way": "cloud"})

    def errand(self, *states):
        return self.until(
            lambda: next(
                (each for each in self.get("/api/status")["errands"] if each["state"] in states),
                None,
            )
        )

    def test_it_comes_home_and_leaves_nothing_there(self):
        others = set(self.services.offcloud)
        self.services.coming = (NAME, [(NAME + ".mkv", FILM)])
        self.assertEqual(self.send()[0], 200)
        errand = self.errand("done")
        self.assertEqual(
            (errand["title"], errand["year"], errand["text"]), ("Some Film", "2011", "")
        )
        with open(os.path.join(self.library, SAVED), "rb") as f:
            self.assertEqual(f.read(), FILM)
        # only what Reelhaul sent there is gone
        self.assertEqual(set(self.services.offcloud), others)

    def test_what_was_there_before_stays(self):
        self.services.coming = self.services.offcloud["new"] = (NAME, [(NAME + ".mkv", FILM)])
        self.send()
        self.assertIn("stays there", self.errand("done")["text"])
        self.assertIn("new", self.services.offcloud)

    def test_something_else_in_it_stays_too(self):
        self.services.coming = (NAME, [(NAME + ".mkv", FILM), ("contract.pdf", EPISODE)])
        self.send()
        self.assertIn("other files", self.errand("done")["text"])
        self.assertIn("new", self.services.offcloud)

    def test_it_waits_while_offcloud_fetches(self):
        self.services.coming = (NAME, [])
        self.send()
        errand = self.errand("fetching")
        self.until(lambda: self.errand("fetching")["done"] == 40)
        self.assertEqual(self.post("/api/errand/remove", {"id": errand["id"]})[0], 200)
        self.assertEqual(self.get("/api/status")["errands"], [])
        self.assertIn("new", self.services.offcloud)

    def test_an_account_without_a_paid_plan(self):
        self.assertTrue(self.get("/api/status")["through"])
        self.services.coming = "Account not premium."
        code, answer = self.send()
        self.assertEqual(code, 400)
        self.assertIn("paid plan", answer["error"])
        status = self.get("/api/status")
        # no button for what it does not do
        self.assertEqual((status["through"], status["errands"]), (False, []))

    def test_offcloud_gives_up(self):
        self.services.coming = (NAME, [])
        self.services.not_listed["new"] = (400, {"status": "error"})
        self.send()
        self.assertIn("straight home", self.errand("error")["text"])


for name in dir(Search):
    if name.startswith("test_") and name not in Errands.__dict__:
        setattr(Errands, name, None)  # those ran in test_search.py

if __name__ == "__main__":
    unittest.main()
