"""Searching for a title, against a pretend Prowlarr."""
import hashlib
import json
import os
import sys
import threading
import time
import unittest
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fakes import APP, EPISODE
from test_home import Local

sys.path.insert(0, APP)

INFO = b"d6:lengthi3e4:name8:Film.mkve"
TORRENT = b"d8:announce20:http://tracker.test/4:info" + INFO + b"e"
MOVIE, SHOW, MUSIC, BOOK = 2000, 5000, 3000, 7000


def form(source, name, privacy="public", **more):
    return dict(
        {
            "definitionName": source,
            "name": name,
            "privacy": privacy,
            "protocol": "torrent",
            "implementation": "Cardigann",
            "language": "en-US",
            "fields": [{"name": "baseUrl"}],
            "capabilities": {"categories": [{"id": 2000}]},
            "indexerUrls": ["https://%s.test/" % source],
        },
        **more
    )


def result(number, title, category=MOVIE, size=4_000_000_000, seeders=50, **more):
    identity = "%040x" % number
    return dict(
        {
            "guid": "magnet:?xt=urn:btih:%s&dn=%s" % (identity, title),
            "title": title,
            "size": size,
            "seeders": seeders,
            "infoHash": identity,
            "indexer": "Alpha",
            "protocol": "torrent",
            "categories": [{"id": category}],
        },
        **more
    )


class Finder:
    """What the pretend Prowlarr knows, and what it was asked."""

    def __init__(self):
        self.forms = [
            form("alpha", "Alpha"),
            form("beta", "Beta"),
            form("closed", "Closed", "private"),
            form("programs", "Programs", capabilities={"categories": [{"id": 4000}]}),
            form("night", "Night", description="A site for XXX"),
            form("home", "Home", indexerUrls=["http://127.0.0.1:4000/"]),
            form("torznab", "Generic", implementation="Torznab"),
        ]
        self.rows, self.results, self.asked, self.keys = [], [], [], set()
        self.broken, self.slow, self.sleepy = set(), set(), 0
        self.number = 0
        finder = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def answer(self, data, code=200, **headers):
                data = data if isinstance(data, bytes) else json.dumps(data).encode()
                self.send_response(code)
                for name, value in dict(headers, **{"Content-Length": str(len(data))}).items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                finder.keys.add(self.headers.get("X-Api-Key"))
                path, _, query = self.path.partition("?")
                if finder.sleepy:
                    finder.sleepy -= 1
                    return self.answer({}, 503)
                if path == "/7/download":
                    if "file" in query:
                        return self.answer(TORRENT)
                    return self.answer(b"", 301, Location="magnet:?xt=urn:btih:%040x&dn=Moved" % 77)
                if path == "/api/v1/search":
                    finder.asked.append(urllib.parse.parse_qs(query))
                    row = next(
                        row
                        for row in finder.rows
                        if str(row["id"]) == finder.asked[-1]["indexerIds"][0]
                    )
                    if row["definitionName"] in finder.slow:
                        time.sleep(3)
                    return self.answer(
                        [] if row["definitionName"] in finder.broken else finder.results
                    )
                self.answer(
                    {
                        "/api/v1/system/status": {},
                        "/api/v1/indexer": finder.rows,
                        "/api/v1/indexer/schema": finder.forms,
                        "/api/v1/indexerstatus": [
                            {"indexerId": row["id"], "disabledTill": "2030-01-01T00:00:00Z"}
                            for row in finder.rows
                            if row["definitionName"] in finder.broken
                        ],
                    }[path]
                )

            def do_POST(self):
                row = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if self.path == "/api/v1/indexer/test":
                    if row["definitionName"] in finder.slow:
                        time.sleep(3)
                    broken = row["definitionName"] in finder.broken
                    return self.answer(
                        [{"errorMessage": "no answer"}] if broken else {}, 400 if broken else 200
                    )
                finder.number += 1
                finder.rows.append(dict(row, id=finder.number))
                self.answer(finder.rows[-1], 201)

            def do_PUT(self):
                row = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                next(
                    each for each in finder.rows if each["id"] == row["id"]
                )["enable"] = row["enable"]
                self.answer(row, 202)

            def do_DELETE(self):
                finder.rows = [
                    row for row in finder.rows if row["id"] != int(self.path.rpartition("/")[2])
                ]
                self.answer({})
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = "http://127.0.0.1:%d" % self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


class Search(Local):
    def setUp(self):
        self.finder = Finder()
        super().setUp()

    def tearDown(self):
        super().tearDown()
        self.finder.server.shutdown()
        self.finder.server.server_close()

    def start(self, **settings):
        super().start(
            **dict(
                {
                    "FINDER_URL": self.finder.url,
                    "FINDER_START_SECONDS": "5",
                    "FINDER_PATIENCE_SECONDS": "2",
                    "SOURCES_SETTLE_SECONDS": "0",
                },
                **settings
            )
        )

    def choose(self, *sources):
        code, answer = self.post("/api/sources/choose", {"sources": list(sources or ("alpha",))})
        self.assertEqual(code, 200, answer)
        return answer["result"]

    def find(self, query, *results):
        self.finder.results = list(results)
        code, answer = self.post("/api/search", {"query": query})
        self.assertEqual(code, 200, answer)
        return answer["result"]["titles"]

    def searching(self):
        return os.path.exists(os.path.join(self.temp.name, "switch", "search"))

    def test_only_public_sources_are_offered_and_none_is_chosen(self):
        _, answer = self.post("/api/sources", {})
        self.assertEqual(
            [source["name"] for source in answer["result"] if not source["account"]],
            ["Alpha", "Beta"],
        )
        self.assertEqual(self.get("/api/status")["search"]["sources"], {})
        self.assertEqual(self.post("/api/search", {"query": "Some Film"})[0], 400)
        self.assertEqual(self.post("/api/sources/choose", {"sources": ["closed"]})[0], 400)

    def test_sources_for_members_are_shown_and_cannot_be_chosen(self):
        self.finder.forms.append(
            form("tools", "Tools", "private", capabilities={"categories": [{"id": 4000}]})
        )
        self.finder.forms.append(
            form("macs", "Macs", "private", description="A tracker for MAC SOFTWARE")
        )
        _, answer = self.post("/api/sources", {})
        # and no programs
        self.assertEqual(
            [source["name"] for source in answer["result"] if source["account"]], ["Closed"]
        )

    def test_a_new_source_appears_by_itself(self):
        self.post("/api/sources", {})
        self.finder.forms.append(form("gamma", "Gamma"))
        names = lambda: [source["name"] for source in self.post("/api/sources", {})[1]["result"]]
        self.assertNotIn("Gamma", names())
        path = os.path.join(self.state, "sources.json")
        with open(path) as f:
            kept = json.load(f)
        with open(path, "w") as f:
            json.dump(dict(kept, at=0), f)
        self.assertNotIn("Gamma", names())  # the kept list comes at once
        self.until(lambda: "Gamma" in names())

    def test_a_source_that_does_not_answer_is_left_out(self):
        self.finder.broken = {"beta"}
        self.assertEqual(self.choose("alpha", "beta"), ["Beta"])
        self.assertEqual(self.get("/api/status")["search"]["sources"], {"alpha": "Alpha"})
        self.assertEqual(self.finder.rows[0]["fields"][0]["value"], "https://alpha.test/")

    def test_sources_can_be_changed_and_come_back_after_a_loss(self):
        self.choose("alpha", "beta")
        self.choose("beta")
        self.assertEqual([row["name"] for row in self.finder.rows], ["Beta"])
        self.finder.rows.clear()
        self.find("Some Film")
        self.assertEqual([row["name"] for row in self.finder.rows], ["Beta"])

    def test_it_waits_for_the_helper_and_uses_a_secret_key(self):
        self.choose()
        self.finder.sleepy = 2
        self.assertEqual(len(self.find("Some Film", result(1, "Some.Film.2011.1080p.WEB"))), 1)
        self.assertEqual({len(key) for key in self.finder.keys}, {48})
        self.assertEqual(self.finder.asked[0]["categories"], ["2000", "5000", "3000", "7000"])

    def test_a_slow_or_silent_source_holds_up_nobody_and_is_named(self):
        self.finder.slow = {"beta"}
        self.assertEqual(self.choose("alpha", "beta"), [])  # slow is not broken
        self.assertTrue(all(row["enable"] for row in self.finder.rows))
        self.finder.results = [result(1, "Some.Film.2011.1080p")]
        begun = time.time()
        found = self.post("/api/search", {"query": "some film"})[1]["result"]
        self.assertLess(time.time() - begun, 1.5)  # the results of Alpha come at once
        self.assertEqual((len(found["titles"]), found["silent"], found["busy"]), (1, [], ["Beta"]))
        found = self.post("/api/search", {"id": found["id"], "known": found["known"]})[1]["result"]
        self.assertEqual((len(found["titles"]), found["silent"], found["busy"]), (1, ["Beta"], []))
        for wrong in ({"id": 99, "known": 0}, {"id": [], "known": 0}, {"id": found["id"]}):
            self.assertEqual(self.post("/api/search", wrong)[0], 400)
        self.finder.slow, self.finder.broken = set(), {"alpha"}
        found = self.post("/api/search", {"query": "some film"})[1]["result"]
        while found["busy"]:  # Beta may answer first: Alpha is then still busy
            found = self.post(
                "/api/search", {"id": found["id"], "known": found["known"]}
            )[1]["result"]
        self.assertEqual(found["silent"], ["Alpha"])

    def test_nothing_thin_is_ever_offered(self):
        self.choose()
        found = self.find(
            "some film",
            result(1, "Some.Film.2011.480p.WEB"),
            result(2, "Some.Film.2011.DVDRip"),
            result(3, "Some.Film.2011.720p.HDTS"),
            result(4, "Some.Film.2011.720p.WEB"),
        )
        self.assertEqual(
            [version["quality"] for version in found[0]["parts"][0]["versions"]], ["720p"]
        )
        album = [
            result(number, "Some Band - Some Album 1977 " + name, MUSIC, 400_000_000)
            for number, name in enumerate(("MP3 128kbps", "MP3", "MP3 320kbps", "FLAC"), 10)
        ]
        part = self.find("some band some album", *album)[0]["parts"][0]
        self.assertEqual(
            {version["quality"] for version in part["versions"]}, {"Lossless", "320 kbps"}
        )
        self.assertEqual(
            next(
                version["quality"] for version in part["versions"] if version["id"] == part["best"]
            ),
            "Lossless",
        )

    def test_a_film_that_is_only_called_cam(self):
        from reelhaul.names import is_filmed
        for name in (
            "Cam (2018) 1080p WEB",
            "Cam.2018.1080p.BluRay",
            "The Workprint Affair 2011 1080p BluRay",
        ):
            self.assertFalse(is_filmed(name), name)
        for name in (
            "Some.Film.2026.HDCAM",
            "Some.Film.CAM.2026.1080p",
            "Some Film 2026 HDTS 720p",
            "Some.Film.TS.x264",
        ):
            self.assertTrue(is_filmed(name), name)

    def test_the_sharpest_that_is_home_soon(self):
        from reelhaul import search
        def offer(number, quality, gigabytes, seeds):
            return {
                "id": str(number),
                "kind": "movie",
                "what": {"episode": 0},
                "quality": quality,
                "size": gigabytes * 1e9,
                "seeds": seeds,
            }
        offers = [
            offer(1, "2160p", 20, 90),
            offer(2, "1080p", 6, 3),
            offer(3, "1080p", 7, 60),
            offer(4, "720p", 2, 90),
        ]
        best = lambda pace, room=1e12: search._best(offers, pace, room)["id"]
        self.assertEqual(best(100e6), "1")  # a fast house gets the sharpest
        # more people share it, so it is home before the smaller one
        self.assertEqual(best(6e6), "3")
        self.assertEqual(best(2e6), "4")
        # what does not fit on the disk is not recommended
        self.assertEqual(best(100e6, room=10e9), "3")
        self.assertIsNone(search._best(offers, 1e6, 0))

    def test_one_movie_is_one_entry_with_the_best_version_first(self):
        self.choose()
        found = self.find(
            "some film",
            result(1, "Some.Film.2011.2160p.WEB", seeders=900),
            result(2, "Some.Film.2011.1080p.WEB", seeders=20),
            result(3, "Some Film (2011) [1080p] BluRay", seeders=80),
            result(4, "Some.Film.2011.1080p.HDCAM", seeders=5000),
            result(5, "Some.Film.2011.1080p.x265", seeders=0),
            result(6, "Some.Film.2011.1080p.fake", size=900_000),
            result(7, "Other.Film.2011.1080p", seeders=999),
        )
        self.assertEqual(
            [(title["title"], title["year"], title["kind"]) for title in found],
            [("Some Film", "2011", "movie")],
        )
        versions = found[0]["parts"][0]["versions"]
        # never the one filmed in a cinema
        self.assertEqual(
            [(version["quality"], version["seeds"], version["filmed"]) for version in versions],
            [("1080p", 80, False), ("1080p", 20, False), ("2160p", 900, False)],
        )
        self.post("/api/options", {"quality": "2160p"})
        self.assertEqual(
            self.find("some film", *self.finder.results)[0]["parts"][0]["versions"][0]["quality"],
            "2160p",
        )
        self.assertEqual(self.post("/api/options", {"quality": "best"})[0], 400)

    def test_a_film_without_a_year_joins_its_namesake_only_if_there_is_one(self):
        self.start()
        self.choose("alpha")
        for years, entries in ((["2010"], 1), (["1954", "1998"], 3)):
            self.finder.results = (
                [result(n, "Some.Film.%s.1080p" % year) for n, year in enumerate(years, 1)]
                + [result(9, "Some.Film.720p")]
            )
            found = self.post("/api/search", {"query": "some film"})[1]["result"]["titles"]
            self.assertEqual(len(found), entries)

    def test_a_show_is_one_entry_with_its_seasons_and_episodes(self):
        self.choose()
        results = [
            result(1, "Nice.Show.S01E02.1080p.WEB", SHOW),
            result(2, "Nice.Show.S02.1080p.WEB", SHOW),
            result(3, "Nice Show S01-S03 720p", SHOW),
            result(4, "Nice.Show.S01.1080p.BluRay", SHOW),
            result(5, "Nice Show Complete Series 1080p", SHOW),
        ]
        found = self.find("nice show", *results)
        self.assertEqual([title["title"] for title in found], ["Nice Show"])
        self.assertEqual(
            [part["label"] for part in found[0]["parts"]],
            ["All seasons", "Seasons 1 to 3", "Season 1", "Season 2", "Season 1, Episode 2"],
        )
        self.assertEqual(
            [part["label"] for part in self.find("nice show s01e02", *results)[0]["parts"]],
            ["Season 1", "Season 1, Episode 2"],
        )
        self.assertEqual(
            [part["label"] for part in self.find("Nice Show season 2", *results)[0]["parts"]],
            ["Season 2"],
        )

    def test_it_knows_what_is_on_the_disk(self):
        self.put("TV/Nice Show/Season 01/Nice.Show.S01E02.mkv", EPISODE)
        self.put("Movies/Some Film (2011)/Some.Film.2011.mkv", EPISODE)
        self.post("/api/refresh", {})
        self.choose()
        self.assertTrue(
            self.find("some film", result(1, "Some.Film.2011.1080p"))[0]["parts"][0]["have"]
        )
        show = self.find(
            "nice show",
            result(1, "Nice.Show.S01E02.1080p", SHOW),
            result(2, "Nice.Show.S01E03.1080p", SHOW),
        )
        self.assertEqual([part["have"] for part in show[0]["parts"]], [True, False])

    def test_music_and_books_keep_their_kind(self):
        self.choose()
        found = self.find(
            "example",
            result(1, "Example Artist - Example Album FLAC", MUSIC, 90_000_000),
            result(2, "Example Book", BOOK, 2_000_000),
        )
        self.assertEqual({title["kind"] for title in found}, {"music", "other"})

    def test_a_result_is_downloaded_and_sorted(self):
        self.on()
        self.choose()
        self.engine.contents["%040x" % 1] = (
            "Some.Film.2011.1080p", [("Some.Film.2011.1080p.mkv", EPISODE)]
        )
        offer = self.find(
            "some film", result(1, "Some.Film.2011.1080p")
        )[0]["parts"][0]["versions"][0]
        self.assertEqual(self.post("/api/search/download", {"id": offer["id"]})[0], 200)
        self.assertEqual(
            self.item("done")["files"], ["Movies/Some Film (2011)/Some.Film.2011.1080p.mkv"]
        )
        self.assertEqual(self.post("/api/search/download", {"id": "unknown"})[0], 400)

    def test_a_link_to_a_torrent_file_or_a_magnet_is_followed_only_at_the_helper(self):
        self.on()
        self.choose()
        identity = hashlib.sha1(INFO).hexdigest()
        for number, (query, expected) in enumerate((("file", identity), ("magnet", "%040x" % 77))):
            self.engine.contents[expected] = (
                "Film %d" % number, [("Film.%d.2011.mkv" % number, EPISODE)]
            )
            entry = result(
                number + 1,
                "Some.Film.2011.1080p",
                guid="https://elsewhere.test/1",
                infoHash=None,
                downloadUrl="http://elsewhere.test/7/download?" + query,
            )
            offer = self.find("some film", entry)[0]["parts"][0]["versions"][0]
            self.assertEqual(self.post("/api/search/download", {"id": offer["id"]})[0], 200)
            self.until(lambda: expected in self.engine.torrents or self.item("done"))

    def test_a_number_can_belong_to_a_title_or_be_its_year(self):
        self.choose()
        films = [
            result(1, "Example.Film.1982.1080p", seeders=900),
            result(2, "Example.Film.2049.2017.1080p"),
        ]
        self.assertEqual(self.find("example film 2049", *films)[0]["title"], "Example Film 2049")
        self.assertEqual(self.find("example film 1982", *films)[0]["year"], "1982")

    def schedule(self, **wish):
        return self.post("/api/schedule", wish)[0]

    def scheduled(self):
        return self.get("/api/status")["schedule"]

    def checked(self):
        return self.until(
            lambda: all(wish["checked"] for wish in self.scheduled()) and self.scheduled()
        )

    def test_a_scheduled_film_waits_for_a_proper_copy_of_the_new_film(self):
        self.stop()
        self.start(SCHEDULE_SECONDS="0.2")
        self.on()
        self.choose()
        this_year = time.localtime().tm_year
        name = "Some.Film.%d.1080p" % this_year
        self.engine.contents["%040x" % 3] = (name, [(name + ".mkv", EPISODE)])
        self.finder.results = [
            result(1, "Some.Film.1984.1080p"), result(2, "Some.Film.%d.1080p.HDCAM" % this_year)
        ]
        self.assertEqual(self.schedule(title="Some Film", kind="movie"), 200)
        self.assertEqual(self.schedule(title="some film", kind="movie"), 400)
        self.checked()
        time.sleep(.6)
        self.assertEqual(self.get("/api/status")["home"]["items"], [])
        self.finder.results.append(result(3, name))
        self.item("done")
        self.until(lambda: not self.scheduled())

    def test_a_scheduled_show_gets_only_new_episodes(self):
        self.stop()
        self.start(SCHEDULE_SECONDS="0.3")
        self.on()
        self.choose()
        for number in range(1, 6):
            name = "Nice.Show.S02E%02d.1080p" % number
            self.engine.contents["%040x" % number] = (name, [(name + ".mkv", EPISODE)])
        self.finder.results = [
            result(number, "Nice.Show.S02E%02d.1080p" % number, SHOW) for number in (1, 2, 3)
        ]
        self.schedule(title="Nice Show", kind="tv")
        self.assertEqual(self.checked()[0]["last"], [2, 3])
        self.assertEqual(self.get("/api/status")["home"]["items"], [])
        self.finder.results += [
            result(number, "Nice.Show.S02E%02d.1080p" % number, SHOW) for number in (4, 5)
        ]
        self.until(lambda: self.scheduled()[0]["last"] == [2, 5])
        self.until(
            lambda: len(
                [i for i in self.get("/api/status")["home"]["items"] if i["state"] == "done"]
            ) == 2
        )
        self.post("/api/schedule/remove", {"id": self.scheduled()[0]["id"]})
        self.assertEqual(self.scheduled(), [])

    def test_a_finished_show_starts_with_its_next_season(self):
        self.stop()
        self.start(SCHEDULE_SECONDS="0.3")
        self.on()
        self.choose()
        self.finder.results = [
            result(1, "Nice.Show.S01-S04.1080p", SHOW),
            result(2, "Nice.Show.S01E05.1080p", SHOW),
            result(3, "Nice.Show.S01E06.1080p", SHOW),
        ]
        self.schedule(title="Nice Show", kind="tv")
        self.assertEqual(self.checked()[0]["last"], [4, 0])
        time.sleep(.8)
        self.assertEqual(self.get("/api/status")["home"]["items"], [])

    def test_the_helper_rests_after_a_while(self):
        self.stop()
        self.start(FINDER_REST_SECONDS="4")
        self.post("/api/search/wake", {})
        self.assertFalse(self.searching())  # without sources there is nothing to search
        self.choose()
        self.assertTrue(self.searching())
        self.until(lambda: not self.searching())


# The tests of Local run in their own file.
for name in [name for name in dir(Local) if name.startswith("test_")]:
    setattr(Search, name, None)
del Local

if __name__ == "__main__":
    unittest.main()
