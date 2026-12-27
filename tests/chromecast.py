"""A pretend Chromecast. It speaks the Cast language on its own, without any code of Reelhaul, and
really fetches what it is told to play.

As a program it can also be found at home, to look at the page: python3 chromecast.py "Living room
TV"
"""
import json
import os
import re
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request

MEDIA = "urn:x-cast:com.google.cast.media"


def number(value):
    out = bytearray()
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    return bytes(out + bytes([value]))


class Chromecast:
    def __init__(
        self, name="Example TV", picky=False, model="Chromecast HD", can=4101, fixed=False
    ):
        self.model, self.can, self.control = model, can, "fixed" if fixed else "attenuation"
        self.name, self.picky, self.heard, self.fetched = name, picky, [], []
        self.volume, self.media, self.app, self.known, self.last_pong = .4, None, False, set(), time.time()
        folder = tempfile.mkdtemp()
        key, cert = os.path.join(folder, "key"), os.path.join(folder, "cert")
        subprocess.run(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-keyout",
                key,
                "-out",
                cert,
                "-days",
                "2",
                "-subj",
                "/CN=example",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.load_cert_chain(cert, key)
        self.listener = socket.create_server(("127.0.0.1", 0))
        self.port = self.listener.getsockname()[1]
        threading.Thread(target=self.serve, daemon=True).start()

    def close(self):
        if sys.platform == "linux":  # which would still take one more connection after only a close
            try:
                self.listener.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        self.listener.close()

    # ---------- one sender at a time ----------
    def serve(self):
        while True:
            try:
                plain, _ = self.listener.accept()
                self.talk(self.context.wrap_socket(plain, server_side=True))
            except (OSError, ValueError):
                if self.listener.fileno() < 0:
                    return

    def talk(self, line):
        self.line, self.known, self.app, self.media = line, set(), False, None
        while True:
            size = struct.unpack(">I", self.exactly(4))[0]
            source, target, space, message = self.decode(self.exactly(size))
            self.heard.append(message)
            self.answer(target, space, message)

    def exactly(self, size):
        data = b""
        while len(data) < size:
            more = self.line.recv(size - len(data))
            if not more:
                raise OSError("closed")
            data += more
        return data

    @staticmethod
    def decode(body):
        stream, fields = iter(body), {}

        def read():
            value = shift = 0
            for byte in stream:
                value |= (byte & 127) << shift
                shift += 7
                if byte < 128:
                    return value
        while True:
            tag = read()
            if tag is None:
                break
            size = read()
            fields[tag >> 3] = (
                bytes(next(stream) for _ in range(size)).decode() if tag & 7 == 2 else size
            )
        assert fields[1] == 0 and fields[5] == 0, "the wrong version or kind of message"
        return fields[2], fields[3], fields[4], json.loads(fields[6])

    def tell(self, source, space, message, request=0):
        text = [
            (2, source), (3, "*"), (4, space), (6, json.dumps(dict(message, requestId=request)))
        ]
        body = (
            b"\x08\x00"
            + b"".join(
                bytes([field << 3 | 2]) + number(len(value.encode())) + value.encode()
                for field, value in text[:3]
            )
            + b"\x28\x00"
        )
        value = text[3][1].encode()
        body += b"\x32" + number(len(value)) + value
        self.line.sendall(struct.pack(">I", len(body)) + body)

    # ---------- what it does ----------
    def answer(self, target, space, message):
        kind, request = message["type"], message.get("requestId", 0)
        if kind == "CONNECT":
            return self.known.add(target)
        if target not in self.known:
            return self.tell(target, "urn:x-cast:com.google.cast.tp.connection", {"type": "CLOSE"})
        if kind == "PING":
            return self.tell(target, space, {"type": "PONG"})
        if kind == "PONG":
            self.last_pong = time.time()
        if target == "receiver-0" and kind in ("LAUNCH", "SET_VOLUME", "STOP", "GET_STATUS"):
            self.app = {
                "LAUNCH": message.get("appId") == "CC1AD845",
                "STOP": False if message.get("sessionId") == "session-1" else self.app,
            }.get(kind, self.app)
            self.volume = (message.get("volume") or {}).get("level", self.volume)
            apps = (
                [{"appId": "CC1AD845", "transportId": "transport-1", "sessionId": "session-1"}]
                if self.app
                else []
            )
            return self.tell(
                "receiver-0",
                space,
                {
                    "type": "RECEIVER_STATUS",
                    "status": {
                        "applications": apps,
                        "volume": {"level": self.volume, "controlType": self.control},
                    },
                },
                request,
            )
        if space != MEDIA:
            return None
        if kind == "LOAD":
            return self.load(message, request)
        media = self.media
        if not media or kind != "GET_STATUS" and message.get("mediaSessionId") != media["id"]:
            return self.tell(target, space, {"type": "INVALID_REQUEST"}, request)
        media["at"], media["since"] = self.where(), time.time()
        if kind == "SEEK":
            media["at"] = message["currentTime"]
        if kind in ("PLAY", "PAUSE"):
            media["state"] = {"PLAY": "PLAYING", "PAUSE": "PAUSED"}[kind]
        if kind == "EDIT_TRACKS_INFO":
            media["tracks"] = message["activeTrackIds"]
        return self.status(request)

    def where(self):
        return (
            self.media["at"]
            + (time.time() - self.media["since"] if self.media["state"] == "PLAYING" else 0)
        )

    def status(self, request=0, **more):
        media = self.media
        self.tell(
            "transport-1",
            MEDIA,
            {
                "type": "MEDIA_STATUS",
                "status": [
                    dict(
                        {
                            "mediaSessionId": media["id"],
                            "playerState": media["state"],
                            "currentTime": round(self.where(), 2),
                        },
                        **more
                    )
                ],
            },
            request,
        )

    def load(self, message, request):
        media = message["media"]
        url = media["contentUrl"]
        self.media = {
            "id": (self.media or {"id": 0})["id"] + 1,
            "at": message.get("currentTime", 0),
            "since": time.time(),
            "state": "BUFFERING",
            "tracks": message["activeTrackIds"],
            "url": url,
        }
        self.status(request)
        try:
            if self.picky and url.endswith("/film"):
                raise ValueError("not this kind of picture")
            if url.endswith(".m3u8"):
                assert media["contentType"] == "application/x-mpegURL" and media[
                    "hlsSegmentFormat"
                ] == "fmp4"
                text = self.fetch(url).decode()
                for part in [re.search(r'MAP:URI="(.+?)"', text)[1]] + [
                    line for line in text.split("\n") if line and line[0] != "#"
                ][:2]:
                    self.fetch(urllib.parse.urljoin(url, part))
            else:
                assert media["contentType"] == "video/mp4" and len(
                    self.fetch(url, "bytes=0-1023")
                ) == 1024
            for track in media["tracks"]:
                assert self.fetch(track["trackContentId"]).startswith(b"WEBVTT")
        except Exception as error:
            self.error = error
            self.media["state"] = "IDLE"
            return self.status(idleReason="ERROR")
        self.media["state"], self.media["since"] = "PLAYING", time.time()
        self.status()

    def fetch(self, url, part=None):
        with urllib.request.urlopen(
            urllib.request.Request(
                url,
                headers={"Range": part, "Origin": "https://www.gstatic.com"} if part else {
                    "Origin": "https://www.gstatic.com"
                },
            ),
            timeout=10,
        ) as answer:
            assert answer.headers[
                "Access-Control-Allow-Origin"
            ] == "*", "a Chromecast needs this to read it"
            self.fetched.append(url)
            return answer.read()

    # ---------- being found ----------
    def record(self):
        """What it answers when somebody asks the network for a Chromecast."""
        name = lambda *parts: b"".join(bytes([len(part)]) + part.encode() for part in parts) + b"\0"
        service, own = name("_googlecast", "_tcp", "local"), name(
            "Example-1234", "_googlecast", "_tcp", "local"
        )
        texts = b"".join(
            bytes([len(text.encode())]) + text.encode()
            for text in (
                "id=1234abcd", "ve=05", "md=" + self.model, "ca=%d" % self.can, "fn=" + self.name
            )
        )
        row = lambda owner, kind, body: owner + struct.pack(">HHIH", kind, 1, 120, len(body)) + body
        return (
            struct.pack(">6H", 0, 0x8400, 0, 1, 0, 3)
            + row(service, 12, own)
            + row(own, 16, texts)
            + row(own, 33, struct.pack(">3H", 0, 0, self.port) + name("example", "local"))
            + row(name("example", "local"), 1, socket.inet_aton("127.0.0.1"))
        )

    def be_found(self):
        net = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        net.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        net.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
        net.bind(("", 5353))
        net.setsockopt(
            socket.IPPROTO_IP,
            socket.IP_ADD_MEMBERSHIP,
            socket.inet_aton("224.0.0.251") + socket.inet_aton("0.0.0.0"),
        )
        while True:
            data, sender = net.recvfrom(9000)
            try:
                # only this computer is answered, so no phone at home finds it
                socket.create_server((sender[0], 0)).close()
            except OSError:
                continue
            if b"_googlecast" in data and data[2] < 128:
                net.sendto(self.record(), sender)


if __name__ == "__main__":
    tv = Chromecast(*sys.argv[1:2], picky=len(sys.argv) > 2)
    print("on port", tv.port, flush=True)
    tv.be_found()
