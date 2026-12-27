"""Local, against a pretend Transmission that has every file at once."""
import json
import os
import threading
import time
import unittest
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fakes import EPISODE, PICTURE, SUBTITLE, AppTest, videos_in

MAGNET = "magnet:?xt=urn:btih:%s&dn=Some.Film"


class Engine:
    def __init__(self):
        self.contents, self.torrents, self.limits, self.finished = {}, {}, {}, True
        self.stopped = set()
        engine = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                known = self.headers.get("X-Transmission-Session-Id") == "abc"
                answer = {"result": "success", "arguments": engine.do(body)} if known else {}
                data = json.dumps(answer).encode()
                self.send_response(200 if known else 409)
                self.send_header("X-Transmission-Session-Id", "abc")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def do(self, body):
        arguments = body["arguments"]
        if body["method"] == "session-set":
            self.limits = arguments
        elif body["method"] == "torrent-add":
            identity = arguments["filename"][20:60]
            name, files = self.contents[identity]
            for path, data in files:
                path = os.path.join(arguments["download-dir"], path)
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, "wb") as f:
                    f.write(data)
            self.torrents[identity] = (name, files)
            return {"torrent-added": {"hashString": identity}}
        elif body["method"] == "torrent-get":
            return {"torrents": [self.info(i, *t) for i, t in self.torrents.items()]}
        elif body["method"] == "torrent-stop":
            self.stopped.update(arguments["ids"])
        elif body["method"] == "torrent-start":
            self.stopped.difference_update(arguments["ids"])
        elif body["method"] == "torrent-remove":
            del self.torrents[arguments["ids"][0]]
        return {}

    def info(self, identity, name, files):
        size = sum(len(data) for _, data in files)
        return {
            "hashString": identity,
            "name": name,
            "error": 0,
            "status": 0 if identity in self.stopped else 4,
            "errorString": "",
            "metadataPercentComplete": 1,
            "sizeWhenDone": size,
            "leftUntilDone": 0 if self.finished else size // 2,
            "rateDownload": 5,
            "percentDone": 1,
            "files": [{"name": path, "length": len(data)} for path, data in files],
        }


class LocalApp(AppTest):
    """The app with a pretend Transmission, and no tests of its own."""
    def setUp(self):
        self.engine = Engine()
        super().setUp()

    def tearDown(self):
        super().tearDown()
        self.engine.server.shutdown()
        self.engine.server.server_close()

    def start(self, **settings):
        super().start(ENGINE_URL="http://127.0.0.1:%d/" % self.engine.server.server_port,
                      SWITCH_DIR=os.path.join(self.temp.name, "switch"),
                      VPN_DIR=os.path.join(self.temp.name, "vpn"), HOME_SECONDS="0.1", **settings)

    def add(self, name, *files, number=1):
        identity = "%040x" % number
        self.engine.contents[identity] = (name, files)
        return self.post("/api/add", {"url": MAGNET % identity, "source": "local"})

    def item(self, state):
        return self.until(
            lambda: next(
                (i for i in self.get("/api/status")["home"]["items"] if i["state"] == state), 0
            )
        )

    def on(self):
        self.assertEqual(self.post("/api/home", {"on": True})[0], 200)

    def switched_on(self):
        return os.path.exists(os.path.join(self.temp.name, "switch", "run"))


class Local(LocalApp):
    def test_off_until_the_user_turns_it_on(self):
        self.assertEqual(self.add("Some.Film.2011", ("Some.Film.2011.mkv", EPISODE))[0], 400)
        self.assertFalse(self.switched_on())

    def test_saves_the_film_and_forgets_the_magnet(self):
        self.on()
        self.connect("emby")
        self.add(
            "Some.Film.2011",
            ("Some.Film.2011/Some.Film.2011.mkv", EPISODE),
            ("Some.Film.2011/Some.Film.2011.en.srt", SUBTITLE),
            ("Some.Film.2011/virus.exe", b"x"),
        )
        item = self.item("done")
        self.assertEqual((item["emby"], item["name"]), (True, "Some Film"))
        self.assertIn("Movies/Some Film (2011)/Some.Film.2011.mkv", item["files"])
        self.assertEqual(self.read("Movies/Some Film (2011)/Some.Film.2011.mkv"), EPISODE)
        self.assertEqual(self.read("Movies/Some Film (2011)/Some.Film.2011.en.srt"), SUBTITLE)
        self.assertFalse(
            [
                name
                for name in videos_in(self.library)
                if name.startswith("Movies") and "exe" in name
            ]
        )
        self.assertEqual(self.engine.torrents, {})
        self.until(lambda: not self.switched_on())
        with open(os.path.join(self.state, "home.json")) as f:
            self.assertNotIn("magnet:?", f.read())

    def test_a_mac_shows_a_notification_unless_it_is_off(self):
        self.stop()
        shown, command = (os.path.join(self.temp.name, name) for name in ("shown", "notify"))
        with open(command, "w") as f:
            f.write('#!/bin/sh\nprintf "%s|" "$@" >> "' + shown + '"\n')
        os.chmod(command, 0o755)
        self.start(NOTIFY_COMMAND=command)
        self.on()
        self.add("Some.Film.2011", ("Some.Film.2011.mkv", EPISODE))
        self.item("done")
        self.until(lambda: os.path.exists(shown) and self.read(shown))
        self.assertTrue(self.read(shown).endswith(b"|--|Ready|Some Film|"))
        self.post("/api/options", {"notify": False})
        self.add("Other.Film.2012", ("Other.Film.2012.mkv", EPISODE), number=2)
        self.until(
            lambda: sum(
                item["state"] == "done" for item in self.get("/api/status")["home"]["items"]
            ) == 2
        )
        time.sleep(.5)
        self.assertEqual(self.read(shown).count(b"Ready"), 1)

    def test_a_season_gets_its_folders(self):
        self.on()
        self.add("Cool.Show.S02", ("Cool.Show.S02/Cool.Show.S02E01.mkv", EPISODE),
                 ("Cool.Show.S02/Cool.Show.S02E02.mkv", EPISODE))
        self.item("done")
        for number in (1, 2):
            self.assertEqual(
                self.read("TV/Cool Show/Season 02/Cool.Show.S02E0%d.mkv" % number), EPISODE
            )

    def test_asks_when_it_is_unsure(self):
        self.on()
        self.add("Odd Thing Episode 5", ("Odd Thing Episode 5.mkv", EPISODE))
        item = self.item("asking")
        self.assertEqual(len(self.engine.torrents), 1)
        self.post("/api/home/answer", {"id": item["id"], "kind": "tv"})
        self.item("done")
        self.assertEqual(
            self.read("TV/Odd Thing/Season 01/S01E05 - Odd Thing Episode 5.mkv"), EPISODE
        )

    def test_never_overwrites(self):
        self.put("Movies/Some Film (2011)/Some.Film.2011.mkv", b"mine")
        self.on()
        self.add("Some.Film.2011", ("Some.Film.2011.mkv", EPISODE))
        self.item("done")
        self.assertEqual(self.read("Movies/Some Film (2011)/Some.Film.2011.mkv"), b"mine")
        self.assertEqual(self.read("Movies/Some Film (2011)/Some.Film.2011 (2).mkv"), EPISODE)

    def test_refuses_what_is_not_a_video_or_not_a_magnet(self):
        self.on()
        self.add("Stuff", ("stuff.exe", b"x"))
        self.assertIn("Nothing in this", self.item("error")["error"])
        for link in ("http://example.com/a.torrent", "magnet:?dn=nothing", ""):
            self.assertEqual(self.post("/api/add", {"url": link, "source": "local"})[0], 400)

    def test_continues_after_a_restart(self):
        self.on()
        self.engine.finished = False
        self.add("Some.Film.2011", ("Some.Film.2011.mkv", EPISODE))
        self.item("downloading")
        self.stop()
        self.engine.finished = True
        self.start()
        self.item("done")
        self.assertEqual(self.read("Movies/Some Film (2011)/Some.Film.2011.mkv"), EPISODE)

    def test_a_power_cut_while_the_files_move_is_no_riddle(self):
        """One file moved already, of the other only the name was kept."""
        self.on()
        self.engine.finished = False
        names = ["Harbor.S01E0%d.mkv" % number for number in (1, 2)]
        self.add("Harbor.S01", *((name, EPISODE) for name in names))
        self.item("downloading")
        self.stop()
        path = os.path.join(self.state, "home.json")
        with open(path) as f:
            saved = json.load(f)
        (item,) = saved.values()
        season = "TV/Harbor/Season 01/"
        os.makedirs(os.path.join(self.library, season))
        folder = next(
            where for where, _, files in os.walk(self.library) if names[0] in files
        )
        os.replace(os.path.join(folder, names[0]), os.path.join(self.library, season, names[0]))
        open(os.path.join(self.library, season, names[1]), "w").close()
        item["files"] = [{"from": name, "path": season + name} for name in names]
        with open(path, "w") as f:
            json.dump(saved, f)
        self.engine.finished = True
        self.start()
        self.assertEqual(sorted(self.item("done")["files"]), [season + name for name in names])
        for name in names:
            self.assertEqual(self.read(season + name), EPISODE)

    def test_pause_and_remove(self):
        self.on()
        self.engine.finished = False
        for number in (1, 2):
            self.add("Film.%d.2011" % number, ("Film.%d.2011.mkv" % number, EPISODE), number=number)
        self.until(lambda: len(self.engine.torrents) == 2)
        first = self.get("/api/status")["home"]["items"][-1]
        self.assertEqual(self.post("/api/home/pause", {"id": first["id"]})[0], 200)
        self.until(lambda: self.engine.stopped == {"%040x" % 1})
        self.post("/api/home/resume", {"id": first["id"]})
        self.until(lambda: not self.engine.stopped)
        self.post("/api/home/remove", {"id": first["id"]})
        self.until(lambda: list(self.engine.torrents) == ["%040x" % 2])
        self.until(lambda: not any("Film.1" in name for name in videos_in(self.library)))

    def test_local_shows_the_disk(self):
        self.put("Movies/My Film (2020)/My.Film.2020.mkv", b"mine")
        self.put("TV/Cool Show/Season 01/Cool.Show.S01E01.mkv", b"a")
        self.put("Movies/.reelhaul-incoming/x.mkv", b"a")
        self.connect("putio")
        local = {f["name"]: f for f in self.files().values() if f["source"] == "Local"}
        self.assertEqual(set(local), {"My.Film.2020.mkv", "Cool.Show.S01E01.mkv"})
        film, show = local["My.Film.2020.mkv"], local["Cool.Show.S01E01.mkv"]
        self.assertEqual((film["title"], film["year"], film["in_cloud"], film["picture_of"]),
                         ("My Film", "2020", True, "putio:1"))
        self.assertEqual((show["kind"], show["season"], show["in_cloud"]), ("tv", 1, False))

    def test_posters_and_playing_come_from_emby(self):
        self.put("Movies/My Film (2020)/My.Film.2020.mkv", b"mine")
        self.put("TV/Cool Show/Season 01/Cool.Show.S01E01.mkv", b"a")
        self.put("Movies/New (2024)/New.2024.mkv", b"a")
        self.services.emby_items = [
            {"Id": 7, "Path": "/media/disk/Movies/My Film (2020)/My.Film.2020.mkv"},
            {
                "Id": 9,
                "SeriesId": 90,
                "Path": "/media/disk/TV/Other Show/Season 01/Cool.Show.S01E01.mkv",
            },
            {
                "Id": 8,
                "SeriesId": 80,
                "Path": "/media/disk/TV/Cool Show/Season 01/Cool.Show.S01E01.mkv",
            },
        ]
        self.services.emby_items.append(dict(self.services.emby_items[1], Id=10))
        self.connect("emby")
        key = "local:Movies/My Film (2020)/My.Film.2020.mkv"
        self.post("/api/refresh", {})
        self.until(lambda: self.files()[key]["play"] == {"id": "7", "server": "server1"})
        self.assertIsNone(self.files()["local:Movies/New (2024)/New.2024.mkv"]["play"])
        for name, poster in (
            (key, "7"), ("local:TV/Cool Show/Season 01/Cool.Show.S01E01.mkv", "80")
        ):
            with urllib.request.urlopen(
                self.url + "/api/picture?" + urllib.parse.urlencode({"key": name})
            ) as answer:
                self.assertEqual(answer.read(), PICTURE)
            self.assertEqual(self.services.posters[-1], poster)

    def test_vpn(self):
        key = "A" * 43 + "="

        def read(*path):
            with open(os.path.join(self.temp.name, *path)) as f:
                return f.read()
        self.until(lambda: os.path.exists(os.path.join(self.temp.name, "switch", "password")))
        self.assertEqual(read("switch", "vpn"), "off")
        for provider, pasted in (
            ("proton", "nonsense"), ("mullvad", key), ("what", key), ("other", "[Interface]\nx=1")
        ):
            self.assertEqual(
                self.post("/api/home", {"vpn": provider, "key": pasted})[0], 400, provider
            )
        self.assertEqual(read("switch", "vpn"), "off")
        code, answer = self.post("/api/home", {"vpn": "proton", "key": key})
        self.assertEqual(
            (code, answer["home"]["vpn"], read("switch", "vpn")), (200, "proton", "on")
        )
        self.assertNotIn(key, json.dumps(answer))
        self.assertIn("WIREGUARD_PRIVATE_KEY=" + key, read("vpn", "settings"))
        self.assertEqual(os.stat(os.path.join(self.temp.name, "vpn", "settings")).st_mode & 0o77, 0)
        file = (
            "[Interface]\nPrivateKey = %s\nAddress = 10.1.2.3/32, fc00::1/128\nPostUp = rm -rf /\n"
            "[Peer]\nPublicKey = %s\nEndpoint = 192.0.2.7:51820\n" % (key, key)
        )
        self.assertEqual(self.post("/api/home", {"vpn": "mullvad", "key": file})[0], 200)
        self.assertIn("WIREGUARD_ENDPOINT_IP=192.0.2.7", read("vpn", "settings"))
        self.assertNotIn("rm -rf", read("vpn", "settings"))
        self.stop()
        self.start()
        self.assertEqual(self.get("/api/status")["home"]["vpn"], "mullvad")
        self.post("/api/home", {"vpn": ""})
        self.assertEqual(read("switch", "vpn"), "off")

    def test_speed(self):
        self.on()
        self.engine.finished = False
        self.add("Some.Film.2011", ("Some.Film.2011.mkv", EPISODE))
        for speed, limited in (("slow", True), ("fast", False)):
            self.post("/api/home", {"speed": speed})
            self.until(lambda: self.engine.limits.get("speed-limit-down-enabled") is limited)
        self.assertEqual(self.engine.limits["download-queue-size"], 3)
        # nothing is shared
        self.assertEqual(
            (self.engine.limits["speed-limit-up-enabled"], self.engine.limits["speed-limit-up"]),
            (True, 0),
        )
        self.assertEqual(self.post("/api/home", {"speed": "warp"})[0], 400)

    def test_subtitles_get_the_name_of_the_film(self):
        film = "Some.Film.2011.1080p.mkv"
        self.on()
        self.add(
            "Some.Film.2011",
            ("Some.Film.2011/" + film, EPISODE),
            ("Some.Film.2011/Subs/English.srt", SUBTITLE),
            ("Some.Film.2011/Subs/SDH.eng.HI.srt", SUBTITLE + b"2"),
        )
        folder = "Movies/Some Film (2011)/Some.Film.2011.1080p"
        self.assertEqual(
            sorted(self.item("done")["files"]),
            [folder + end for end in (".en.sdh.srt", ".en.srt", ".mkv")],
        )

    def test_older_subtitles_are_repaired_once(self):
        film, folder = "Some.Film.2011.1080p.mkv", "Movies/Some Film (2011)/"
        names = [film, "English.srt", "fre.srt", "Some.Film.2011.1080p.it.srt", "ita.srt"]
        for name in names + ["mine.srt", "Spanish.srt"]:
            self.put(folder + name, name.encode())
        self.stop()
        record = {
            "id": "a",
            "link": "",
            "magnet": "",
            "engine": "",
            "name": "x",
            "state": "done",
            "created": 1,
            "done": 1,
            "total": 1,
            "speed": 0,
            "error": "",
            "kind": "",
            "emby": True,
            "files": [{"from": "Some.Film/" + name, "path": folder + name} for name in names],
        }
        with open(os.path.join(self.state, "home.json"), "w") as f:
            json.dump({"a": record}, f)
        expected = sorted(
            [
                film, "Some.Film.2011.1080p.en.srt", "Some.Film.2011.1080p.fr.srt",
                "Some.Film.2011.1080p.it.srt", "mine.srt", "Spanish.srt"
            ]
        )
        for _ in range(2):
            self.start()
            self.until(lambda: "English.srt" not in os.listdir(os.path.join(self.library, folder)))
            now = sorted(
                name
                for name in os.listdir(os.path.join(self.library, folder))
                if name != "ita.srt" and name != "Some.Film.2011.1080p.Italian(2).srt"
            )
            self.assertEqual(now, expected)
            self.assertEqual(self.read(folder + "Some.Film.2011.1080p.en.srt"), b"English.srt")
            self.assertEqual(
                len(os.listdir(os.path.join(self.library, folder))), 7, "nothing may disappear"
            )
            self.stop()
        self.start()


if __name__ == "__main__":
    unittest.main()
