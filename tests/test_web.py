import os
import socket
import unittest
import urllib.error
import urllib.request

from fakes import PICTURE, AppTest


class Web(AppTest):
    def test_the_page_is_served(self):
        for path in (
            "/", "/style.css", "/js/main.js", "/icon.svg", "/tab.png", "/touch.png", "/favicon.ico"
        ):
            with urllib.request.urlopen(self.url + path) as response:
                self.assertTrue(response.read(), path)
                self.assertIn("default-src 'self'", response.headers["Content-Security-Policy"])

    def test_only_page_files_are_served(self):
        for path in ("/../main.py", "/js/../../main.py", "/%2e%2e/main.py", "/config.json"):
            with self.assertRaises(urllib.error.HTTPError) as refused:
                urllib.request.urlopen(self.url + path)
            refused.exception.close()
            self.assertEqual(refused.exception.code, 404, path)

    def test_other_websites_cannot_press_buttons(self):
        self.assertEqual(self.post("/api/refresh", {}, headers={})[0], 403)

    def test_a_wrong_key_is_not_saved(self):
        for service in ("putio", "offcloud", "emby"):
            code, answer = self.post(
                "/api/connect", {"service": service, "key": "wrong", "url": self.services.url}
            )
            self.assertEqual(code, 400)
            self.assertIn("did not accept the key", answer["error"])
            self.assertFalse(self.get("/api/status")["services"][service]["set"])

    def test_the_saved_emby_key_never_goes_to_a_new_address(self):
        self.connect("emby")
        self.services.emby_keys.clear()
        other = self.services.url.replace("127.0.0.1", "localhost")
        code, _ = self.post("/api/connect", {"service": "emby", "key": "", "url": other})
        self.assertEqual(code, 400)
        self.assertFalse(
            [host for host, _ in self.services.emby_keys if host.startswith("localhost")]
        )

    def test_keys_stay_private(self):
        self.connect()
        for path in ("/api/status", "/api/files"):
            self.assertNotIn("-key", str(self.get(path)))
        self.assertEqual(os.stat(os.path.join(self.state, "config.json")).st_mode & 0o77, 0)

    def test_pictures_come_through_the_app_without_a_key(self):
        self.connect("putio")
        self.assertTrue(self.files()["putio:1"]["picture"])
        self.assertFalse(self.files()["putio:5"]["picture"])
        with urllib.request.urlopen(self.url + "/api/picture?key=putio:1") as response:
            self.assertEqual(response.read(), PICTURE)
            self.assertIn("image/jpeg", response.headers["Content-Type"])
        self.assertEqual(self.services.keys_on_files, [], "a key was sent with a picture")

    def test_only_real_pictures_are_passed_on(self):
        self.connect("putio")
        for query in ("", "?key=putio:3", "?key=putio:5", "?key=nothing"):
            with self.assertRaises(urllib.error.HTTPError) as refused:
                urllib.request.urlopen(self.url + "/api/picture" + query)
            refused.exception.close()
            self.assertEqual(refused.exception.code, 404, query)

    def test_unencrypted_clouds_are_refused(self):
        self.stop()
        self.start(ALLOW_HTTP="0")
        code, answer = self.post("/api/connect", {"service": "putio", "key": "putio-key"})
        self.assertEqual(code, 400)
        self.assertIn("not be encrypted", answer["error"])
        self.assertEqual(self.services.calls, [])

    def test_a_rush_of_requests_is_answered(self):
        port = int(self.url.rsplit(":", 1)[1])
        rush = [socket.create_connection(("127.0.0.1", port), 5) for _ in range(60)]
        for connection in rush:
            connection.sendall(
                b"GET /js/dom.js HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nConnection: close\r\n\r\n" % port
            )
        for connection in rush:
            with connection:
                self.assertTrue(connection.recv(100).startswith(b"HTTP/1"))


if __name__ == "__main__":
    unittest.main()
