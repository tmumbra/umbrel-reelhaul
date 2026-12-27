"""Live channels from the user's own lists, the phone as a remote, sharing at home, and the two
small files to take along.
"""
import gzip
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from fakes import APP

sys.path.insert(0, APP)
from reelhaul import cast, live, remote, report, share, state, watch  # noqa: E402
from reelhaul.net import Problem  # noqa: E402

LIST = """#EXTM3U
#EXTINF:-1 tvg-id="1" group-title="Sport" user-agent="Example/1",UK: Example Sport 1 FHD
%(u)s/up/one
#EXTINF:-1 group-title="Sport",Example Sport 1 (Backup)
#EXTVLCOPT:http-referrer=http://example.org/
%(u)s/up/two
#EXTINF:-1 group-title="News, today",Example News, late
%(u)s/up/news
#EXTINF:-1 group-title="Films",A film
%(u)s/movie/a/b/1.mkv
#EXTINF:-1,Not a link
file:///etc/passwd
#EXTINF:-1,The same twice
%(u)s/up/one
"""


class Site(BaseHTTPRequestHandler):
    """A pretend provider: /up/ streams at the speed of real life, /down/ stops after a moment,
    /list is a list.
    """
    video = b""
    asked = []

    def do_GET(self):
        Site.asked.append((self.path, self.headers.get("User-Agent"), self.headers.get("Referer")))
        if self.path in ("/list", "/page", "/empty"):
            body = {
                "/list": LIST % {"u": "http://" + self.headers["Host"]},
                "/page": "<html>",
                "/empty": "#EXTM3U\n",
            }[self.path].encode()
            self.send_response(200)
            self.end_headers()
            return self.wfile.write(body)
        if not self.path.startswith(("/up/", "/down/")):
            return self.send_error(404)
        self.send_response(200)
        self.end_headers()
        size, begin = len(self.video) // 40, time.time()  # ten seconds in forty pieces
        try:
            for i in range(12 if self.path.startswith("/down/") else 400):
                self.wfile.write(self.video[i % 40 * size:(i % 40 + 1) * size])
                time.sleep(max(0, begin + i * .25 - time.time() - 2))
        except OSError:
            pass

    def log_message(self, *args):
        pass


class Private(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.site = ThreadingHTTPServer(("127.0.0.1", 0), Site)
        cls.site.daemon_threads = True
        cls.url = "http://127.0.0.1:%d" % cls.site.server_port
        threading.Thread(target=cls.site.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.site.shutdown()
        cls.site.server_close()

    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.saved, self.config = json.loads(json.dumps(live._saved)), dict(state.config)
        for change in (
            mock.patch.object(state, "STATE_DIR", self.folder),
            mock.patch.object(live, "STATE_DIR", self.folder),
            mock.patch.object(live, "CACHE", self.folder + "/live"),
            mock.patch.object(live, "ready", lambda: True),
        ):
            change.start()
            self.addCleanup(change.stop)

    def tearDown(self):
        for show in list(live._watching.values()):
            show.end()
        for each in list(live._saved["lists"]):
            live._put(each, [])
        live._saved.clear()
        live._saved.update(self.saved)
        state.config.clear()
        state.config.update(self.config)
        shutil.rmtree(self.folder, ignore_errors=True)

    def names(self, **body):
        return [row["name"] for row in live.find(body)["channels"]]


class Lists(Private):
    def test_a_list_gives_its_live_channels_and_nothing_else(self):
        self.assertEqual(
            live.add({"url": self.url + "/list", "name": "Mine"}),
            {"name": "Mine", "count": 3, "channel": "", "follow": False},
        )
        self.assertEqual(
            self.names(),
            ["UK: Example Sport 1 FHD", "Example Sport 1 (Backup)", "Example News, late"],
        )
        self.assertEqual(live.find({})["groups"], [["News, today", 1], ["Sport", 2]])
        self.assertEqual(self.names(query="sport1 backup"), ["Example Sport 1 (Backup)"])
        self.assertEqual(self.names(group="News, today"), ["Example News, late"])
        rows = list(live._channels.values())
        self.assertEqual((rows[0]["agent"], rows[1]["from"]), ("Example/1", "http://example.org/"))
        with self.assertRaises(Problem):
            live.add({"url": self.url + "/list"})
        live._channels.clear()
        live.restore()  # the app starts again
        self.assertEqual(len(self.names()), 3)
        live.remove(live._saved["lists"][0]["id"])
        self.assertEqual((self.names(), os.listdir(self.folder)), ([], ["live.json"]))

    def test_undo_brings_a_list_back_as_it_was_once(self):
        live.add({"url": self.url + "/list", "name": "Mine"})
        gone, before = live._saved["lists"][0]["id"], sorted(live._channels)
        live.remove(gone)
        self.assertEqual(live._channels, {})
        live.bring_back(gone)
        self.assertEqual(
            (live._saved["lists"][0]["name"], sorted(live._channels)), ("Mine", before)
        )
        self.assertRaises(Problem, live.bring_back, gone)
        live.remove(gone)

    def test_what_was_added_last_comes_first(self):
        live.add({"url": self.url + "/list", "name": "Mine"})
        with mock.patch.object(live, "_title", return_value="Example Video"):
            live.add({"url": "https://www.youtube.com/watch?v=abcdefghijk"})
        self.assertEqual(
            self.names(),
            [
                "Example Video",
                "UK: Example Sport 1 FHD",
                "Example Sport 1 (Backup)",
                "Example News, late",
            ],
        )
        # it is in the list too
        self.assertEqual(live.add({"url": self.url + "/up/news"})["count"], 1)
        self.assertEqual((self.names()[0], len(self.names())), ("Example News, late", 5))
        live.remove(live._saved["lists"][-1]["id"])
        self.assertEqual(len(self.names()), 4)
        with mock.patch.object(live, "_open_link", side_effect=OSError):
            self.assertEqual(live._title("https://youtu.be/abcdefghijk"), "")

    def test_other_links_say_what_is_wrong(self):
        for link, said in (
            ("ftp://example.org/a", "starts with http"),
            ("", "starts with http"),
            (self.url + "/page", "web page"),
            (self.url + "/empty", "no live streams"),
            (self.url + "/none", "refused"),
            ("http://127.0.0.1:9/x", "does not answer"),
            ("https://www.youtube.com/playlist?list=example", "Copy the link"),
        ):
            with self.assertRaisesRegex(Problem, said):
                live.add({"url": link})
        self.assertEqual(live._saved["lists"], [])

    def test_a_list_that_fails_keeps_its_channels(self):
        live.add({"url": self.url + "/list"})
        each = live._saved["lists"][0]
        each["url"] = self.url + "/none"
        live.refresh(each)
        self.assertEqual(len(self.names()), 3)
        self.assertIn("refused", each["problem"])

    def test_videos_of_sites_play_in_their_own_player(self):
        for link, site, video in (
            ("https://www.youtube.com/watch?v=abcdefghijk&t=5", "YouTube", "abcdefghijk"),
            ("https://youtu.be/abcdefghijk", "YouTube", "abcdefghijk"),
            ("https://youtube.com/live/abcdefghijk?x=1", "YouTube", "abcdefghijk"),
            ("https://www.twitch.tv/example_name", "Twitch", "example_name"),
        ):
            self.assertEqual(live.embedded(link)["web"], {"site": site, "id": video})
        self.assertIsNone(live.embedded("https://youtube.com.example.org/watch?v=abcdefghijk"))

    def test_the_same_channel_is_in_reserve_until_the_user_chooses(self):
        live.add({"url": self.url + "/list"})
        one, two, news = live._channels
        self.assertEqual((live.reserve(one), live.reserve(news)), ([two], []))
        live.choose({"id": one, "reserve": [news, two]})
        self.assertEqual(live.reserve(one), [news, two])
        live.choose({"id": one, "reserve": []})
        self.assertEqual(live.reserve(one), [])
        for wrong in ([one], ["unknown"], "all"):
            with self.assertRaises(Problem):
                live.choose({"id": one, "reserve": wrong})
        live.favourite({"id": news, "on": True})
        self.assertEqual(self.names(group="*"), ["Example News, late"])
        for a, b in (
            ("DE| Example 1 HD", "Example 1"), ("[UK] Example Two 1080p", "example two (vip)")
        ):
            self.assertEqual(live.alike(a), live.alike(b))
        self.assertNotEqual(live.alike("Example Sport 1"), live.alike("Example Sport 2"))

    def test_a_youtube_channel_is_followed(self):
        def page(video, now, title="Example", status="OK", more=""):
            address = "watch?v=" + video if video else "channel/UC" + "a" * 22
            return (
                '<link rel="canonical" href="https://www.youtube.com/%s"><meta property="og:title" content="%s">'
                % (address, title)
                + (
                    '"playabilityStatus":{"status":"%s"} "isLiveNow":%s "isLive":true %s'
                    % (status, now, more)
                    if video
                    else ""
                )
            ).encode()
        said = {"page": page("", "")}

        def answer(url, *_, **__):
            if "/live" not in url:
                return io.BytesIO(
                    b'{"title": "The show", "author_name": "Example Channel", "author_url": "https://www.youtube.com/@example"}'
                )
            return io.BytesIO(gzip.compress(said["page"]))
        later = lambda key: live._saved["live"][key].update(at=1)
        with mock.patch.object(live, "_open_link", answer):
            added = live.add({"url": "https://m.youtube.com/@example/streams?si=abc"})
            key = added["channel"]
            self.assertEqual((added["name"], added["follow"]), ("Example", True))
            with self.assertRaisesRegex(Problem, "not live now"):
                live.start(key)
            with self.assertRaisesRegex(Problem, "already"):
                live.add({"url": "https://www.youtube.com/@Example"})
            said["page"] = page(
                "upcoming001",
                "false",
                "Soon &amp; live",
                "LIVE_STREAM_OFFLINE",
                '"scheduledStartTime":"%d"' % (time.time() + 900),
            )
            live._look_again(key)
            row = live.find({})["channels"][0]["follow"]
            self.assertEqual(
                (row["on"], row["title"], row["starts"] > time.time(), live.soon()),
                (False, "Soon & live", True, []),
            )
            said["page"] = page("upcoming001", "true", "Soon &amp; live")
            later(key)
            self.assertEqual(live.start(key)["webs"], [{"site": "YouTube", "id": "upcoming001"}])
            self.assertEqual(
                [(each["title"], each["what"]) for each in live.soon()],
                [("Example", "Soon & live")],
            )
            began = live._saved["live"][key]["began"]
            live._look_again(key)
            self.assertEqual(live._saved["live"][key]["began"], began)  # told once
            with mock.patch.object(live, "_look_at", side_effect=Problem("no answer")):
                self.assertTrue(live._look_again(key)["on"])  # what was known stays
            one = live.add({"url": "https://youtu.be/abcdefghijk"})["channel"]
            live.remove(
                next(each["id"] for each in live._saved["lists"] if each["name"] == "Example")
            )
            self.assertNotIn(key, live._saved["live"])
            self.assertTrue(live.follow({"id": one})["follow"])

    def test_several_links_are_one_show_with_backups(self):
        Site.video = b"\x47" * 80000
        answer = live.add(
            {
                "urls": [
                    self.url + "/a.ts",
                    "https://www.youtube.com/watch?v=abcdefghijk",
                    self.url + "/b.ts",
                ] + ["http://127.0.0.1:9/%d.ts" % n for n in range(10)],
                "name": "The match",
            }
        )
        key = answer["channel"]
        self.assertEqual((answer["name"], answer["links"]), ("The match", 13))
        self.assertEqual(self.names(), ["The match"])  # backups are not in the list
        rows = live.streams(key)["channels"]
        # no limit, and YouTube last
        self.assertEqual((len(rows), rows[-1]["site"]), (12, "YouTube"))
        live.choose({"id": key, "reserve": [rows[1]["id"], rows[0]["id"]]})
        self.assertEqual(
            (live.reserve(key), len(live._saved["links"])), ([rows[1]["id"], rows[0]["id"]], 2)
        )
        live.back_up({"id": key, "urls": [self.url + "/c.ts"]})
        self.assertEqual(len(live.reserve(key)), 3)
        self.assertEqual(live.rename({"id": key, "name": "The final"})["name"], "The final")
        self.assertEqual(self.names(query="final"), ["The final"])
        live.remove(live._saved["lists"][0]["id"])
        self.assertEqual(
            (
                live._saved["links"],
                live._saved["names"],
                [each for each in live._channels.values() if each.get("of")],
            ),
            ({}, {}, []),
        )

    def test_four_streams_are_saved_as_a_set_and_find_their_way_back(self):
        rows = [
            {
                "id": name,
                "name": "Example Sport %s" % name,
                "group": "Sport",
                "url": "http://x.example/" + name,
                "agent": "",
                "from": "",
                "list": "l",
            }
            for name in ("1", "2")
        ]
        each = {"id": "l", "count": 0}
        live._put(each, rows)
        self.addCleanup(live._channels.clear)
        self.addCleanup(live._saved["eyes"].clear)
        saved = live.keep_eyes(
            {"name": " Offside again ", "streams": ["1", None, "2", None], "big": 2}
        )
        self.assertEqual(
            [
                (one["name"], one["big"], [stream and stream["id"] for stream in one["streams"]])
                for one in saved["sets"]
            ],
            [("Offside again", 2, ["1", None, "2", None])],
        )
        with self.assertRaises(Problem):
            live.keep_eyes({"name": "offside again", "streams": ["1", None, None, None]})
        for wrong in (
            {"name": "", "streams": ["1"] * 4},
            {"name": "x", "streams": [None] * 4},
            {"name": "x", "streams": ["1"]},
        ):
            with self.assertRaises(Problem):
                live.keep_eyes(wrong)
        # the list was read again, with new addresses
        live._put(each, [dict(rows[0], id="new", name="Example Sport 1 HD"), rows[1]])
        self.assertEqual(live.eyes()[0]["streams"][0]["id"], "new")
        live.keep_eyes(
            {
                "id": saved["id"],
                "name": "Offside again",
                "streams": ["2", None, None, None],
                "big": 0,
            }
        )
        self.assertEqual(len(live.eyes()), 1)
        self.assertEqual(live.drop_eyes(saved["id"]), {"sets": []})

    def test_hidden_streams_stay_away_but_stars_and_own_ones_do_not(self):
        live.add({"url": self.url + "/list"})
        every = live.find({})
        star = every["channels"][0]
        live.favourite({"id": star["id"], "on": True})
        live.hide({"groups": [group for group, _ in every["groups"]]})
        self.assertEqual(self.names(), [star["name"]])
        self.assertEqual(live.find({})["hidden"], every["all"] - 1)
        live.hide({"groups": []})
        live.hide({"id": star["id"], "on": True})
        self.assertNotIn(star["name"], self.names())
        self.assertEqual([row["id"] for row in live.hidden({})["streams"]], [star["id"]])
        live.hide({"id": star["id"], "on": False})
        self.assertEqual(live.find({})["all"], every["all"])

    def test_a_hop_goes_straight_to_the_first_that_answers(self):
        show = live.Show.__new__(live.Show)
        show.order, show.place, show.dead = ["s%d" % n for n in range(11)], 0, False
        rows = {key: {"id": key, "url": "http://127.0.0.1:9/%s.m3u8" % key} for key in show.order}
        alive = {"s7", "s9"}
        with mock.patch.dict(live._channels, rows), mock.patch.object(
            live, "_answers", lambda row: time.sleep(.2) or row["id"] in alive
        ):
            began = time.time()
            self.assertEqual(show.next(), 7)
            self.assertLess(time.time() - began, 1)
            alive.clear()
            show.next()
            self.assertTrue(show.dead)

    def test_a_match_is_checked_once_and_can_be_taken_off(self):
        Site.video = b"\x47" * 80000
        live.add({"url": self.url + "/list"})
        one = next(iter(live._channels))
        with self.assertRaises(Problem):
            live.remind({"channel": one, "when": time.time() - 4000})
        far, near = live.remind(
            {"channel": one, "when": time.time() + 9000, "title": "Later"}
        ), live.remind({"channel": one, "when": time.time() + 300, "title": "The big match"})
        self.assertEqual([each["title"] for each in live.coming()], ["Later", "The big match"])
        self.assertEqual(live.soon(), [])
        live._check(near)
        self.assertEqual(
            [(each["title"], each["good"], each["of"]) for each in live.soon()],
            [("The big match", 2, 2)],
        )
        live.forget(near["id"])
        self.assertEqual(
            ([each["match"] for each in live.coming()], live.soon()), ([far["id"]], [])
        )


@unittest.skipUnless(
    sys.platform == "darwin" and os.path.exists(watch.FFMPEG or "") or shutil.which("ffmpeg"),
    "needs ffmpeg",
)
class Playing(Private):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.tool = shutil.which(watch.FFMPEG or "ffmpeg") or shutil.which("ffmpeg")
        # ten seconds of a channel, for the small ffmpeg of the app, which cannot make one
        ready = os.environ.get("EXAMPLE_CHANNEL")
        if ready:
            with open(ready, "rb") as f:
                Site.video = f.read()
            return
        path = os.path.join(tempfile.mkdtemp(), "channel.ts")
        made = subprocess.run(
            [
                cls.tool,
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=320x180:rate=25:duration=10",
                "-f",
                "lavfi",
                "-i",
                "sine=duration=10",
                "-c:v",
                "h264_videotoolbox",
                "-g",
                "25",
                "-b:v",
                "300k",
                "-c:a",
                "aac_at",
                path,
            ],
            capture_output=True,
        )
        if made.returncode:
            raise unittest.SkipTest("this ffmpeg cannot make an example")
        with open(path, "rb") as f:
            Site.video = f.read()
        shutil.rmtree(os.path.dirname(path))

    def until(self, true, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if true():
                return
            time.sleep(.05)
        self.fail("it did not happen")

    def test_of_several_sizes_the_one_that_was_taken_counts(self):
        def kind(*lines):
            process, heard = mock.Mock(stderr=iter(lines)), []
            live._listen(process, mock.Mock(process=process, heard=heard.append))
            return heard
        small, large = "  Stream #0:1: Video: h264 (High), yuv420p, 480x270", "  Stream #0:9[0x1](eng): Video: hevc (Main), yuv420p, 1920x1080"
        self.assertEqual(
            kind(
                small,
                large,
                "  Stream #0:9 -> #0:0 (copy)",
                "  Stream #0:2 -> #0:1 (aac (native) -> aac (aac_at))",
                "  Stream #0:0: Video: hevc",
            ),
            ["hevc"],
        )
        self.assertEqual(
            kind("  Stream #0:0: Video: mpeg2video (Main)", "Could not write header"),
            ["mpeg2video"],
        )

    def test_only_the_largest_size_is_opened(self):
        def pick(text, url="http://example.org/a/index.m3u8?key=1"):
            answer = mock.MagicMock()
            answer.__enter__.return_value = mock.Mock(
                read=lambda most: text.encode(), geturl=lambda: url
            )
            with mock.patch.object(live, "_open_link", return_value=answer) as opened:
                return live._largest({"url": url, "agent": "", "from": ""}), opened.called
        sizes = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=900,RESOLUTION=640x360\nsmall.m3u8\n#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=1,BANDWIDTH=5000,RESOLUTION=1920x1080\nlarge.m3u8\n"
        self.assertEqual(pick(sizes)[0], "http://example.org/a/large.m3u8")
        whole = "http://example.org/a/index.m3u8?key=1"
        self.assertEqual(
            pick(sizes + '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="sound.m3u8"')[0], whole
        )
        self.assertEqual(pick(sizes.replace("large.m3u8", "file:///etc/passwd"))[0], whole)
        self.assertEqual(pick("#EXTM3U\n#EXTINF:6,\npart1.ts")[0], whole)
        self.assertEqual(
            pick("", "http://example.org/up/one"), ("http://example.org/up/one", False)
        )

    def test_when_a_stream_stops_the_next_one_goes_on(self):
        rows = [
            {
                "id": name,
                "name": name,
                "group": "",
                "url": "%s/%s/x" % (self.url, name),
                "agent": "",
                "from": "",
                "list": "l",
            }
            for name in ("down", "up")
        ]
        live._channels.update({row["id"]: row for row in rows})
        self.addCleanup(live._channels.clear)
        live._saved["reserve"] = {"down": ["up"]}
        with mock.patch.object(watch, "FFMPEG", self.tool):
            show = live.start("down")["id"]
            self.until(lambda: live.state(show)["ready"], 15)
            self.assertEqual(live.state(show)["turn"], 1)
            self.until(lambda: live.state(show)["turn"] == 2 and live.state(show)["ready"], 25)
            now = live.state(show)
            self.assertEqual(
                (now["place"], now["streams"], now["why"], now["gone"]), (1, 2, "stopped", False)
            )
            folder = now["src"].split("/")[1]
            self.assertIn(b"part00000.m4s", live.file(folder, "index.m3u8")[0])
            for name, part in (
                (folder, "../live.json"), ("../" + folder, "index.m3u8"), (folder, "x.mp4")
            ):
                self.assertIsNone(live.file(name, part))
            process = live._watching[show].process
            live.stop(show)
        self.assertIsNotNone(process.wait(5))
        self.assertTrue(live.state(show)["gone"])
        self.assertEqual([name for name in os.listdir(live.CACHE) if name == folder], [])


class Remote(unittest.TestCase):
    def test_a_press_on_the_phone_reaches_the_player_at_once(self):
        with mock.patch.object(cast, "now", lambda: None):
            remote.tell({"title": ""})
            with self.assertRaisesRegex(Problem, "Nothing is playing"):
                remote.do({"do": "pause"})
            remote.tell(
                {
                    "title": "Example Film",
                    "at": 12,
                    "duration": 6000,
                    "paused": False,
                    "volume": 3,
                    "key": "k",
                }
            )
            now = remote.now()
            self.assertEqual(
                (now["title"], now["at"], now["volume"], now["where"]),
                ("Example Film", 12, 1, "here"),
            )
            last, heard = remote.wait(-1)["last"], []
            waiting = threading.Thread(target=lambda: heard.append(remote.wait(last)))
            waiting.start()
            begin = time.time()
            remote.do({"do": "seek", "value": 90})
            waiting.join(2)
            self.assertLess(time.time() - begin, 1)
            self.assertEqual([order[1:] for order in heard[0]["orders"]], [["seek", 90]])
            for wrong in ({"do": "delete"}, {"do": "seek"}, {"do": "volume", "value": "loud"}, {}):
                with self.assertRaises(Problem):
                    remote.do(wrong)
            remote.tell({"title": ""})
            self.assertIsNone(remote.now())


class Home(unittest.TestCase):
    def test_only_names_and_addresses_at_home_are_answered(self):
        for host in (
            "reelhaul.local",
            "umbrel.local:7336",
            "192.168.0.20",
            "10.0.0.2:80",
            "localhost",
            "my-mac",
            "[fe80::1]:80",
            "127.0.0.1",
        ):
            self.assertTrue(share._named_at_home(host), host)
        for host in ("example.org", "reelhaul.local.example.org", "8.8.8.8", "example.org:80"):
            self.assertFalse(share._named_at_home(host), host)


class Files(unittest.TestCase):
    def test_neither_file_holds_anything_private(self):
        before = dict(state.config)
        self.addCleanup(
            lambda: (
                state.config.clear(), state.config.update(before), state.problems.update(putio="")
            )
        )
        state.config.update(
            putio_key="SECRET-KEY-1234567890",
            offcloud_key="SECRET-OTHER",
            emby_url="http://10.1.2.3:8096",
        )
        state.problems[
            "putio"
        ] = 'No answer from https://api.example.org/v2?token=SECRET for "Private Title" at 10.1.2.3'
        both = json.dumps(report.setup()) + report.text()
        for private in ("SECRET", "Private Title", "10.1.2.3", "example.org"):
            self.assertNotIn(private, both)
        for wrong in (
            None,
            [],
            {},
            {"choices": 5},
            {"choices": {"quality": "best"}},
            {"choices": {"home_speed": "warp"}},
            {"choices": {}, "follows": 7},
        ):
            with self.assertRaises(Problem):
                report.use(wrong)


if __name__ == "__main__":
    unittest.main()
