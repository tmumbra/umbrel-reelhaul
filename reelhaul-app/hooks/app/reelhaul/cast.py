"""Plays a film or a live channel on a Chromecast. The Mac speaks Google's own Cast language over
the home network; nothing goes through the internet.

A Chromecast fetches the film by itself from a small server that runs only while something plays,
and that serves nothing but what is being watched.
"""
import errno
import json
import socket
import ssl
import struct
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler

from . import live, paths, watch
from .net import Problem

PORT = 8009
_RECEIVER = "CC1AD845"  # Google's own player, which is on every Chromecast
_CONNECTION, _HEARTBEAT, _CONTROL, _MEDIA = (
    "urn:x-cast:com.google.cast." + name
    for name in ("tp.connection", "tp.heartbeat", "receiver", "media")
)
_found = {}     # id -> {"id", "name", "model", "address", "port"}
_session = [None]
_lock = threading.Lock()


def ready():
    return paths.ON_MAC and watch.ready()


# ---------- finding them ----------
class _Blocked(Exception):
    """macOS does not let Reelhaul look around at home."""


def look(wait=2.5):
    """Every Chromecast that answers at home, and the names of the Apple TVs. Those play over
    AirPlay, which macOS does by itself.
    """
    if not ready():
        return {"screens": [], "airplay": [], "blocked": False}
    try:
        answers = _ask_around(wait)
    except _Blocked:
        return {"screens": [], "airplay": [], "blocked": True}
    for data, address in answers:
        device = _read_answer(data, address)
        if device:
            _found[device["id"]] = device
    return {
        "screens": [
            {"id": each["id"], "name": each["name"]}
            for each in sorted(_found.values(), key=lambda each: each["name"].lower())
        ],
        "airplay": sorted(
            {name for data, _ in answers for name in _apple_tvs(data)}, key=str.lower
        ),
        "blocked": False,
    }


def _ask_around(wait):
    def question(service):
        name = b"".join(bytes([len(part)]) + part for part in (service, b"_tcp", b"local")) + b"\0"
        return struct.pack(">6H", 0, 0, 1, 0, 0, 0) + name + struct.pack(">HH", 12, 0x8001)
    answers = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as each:
        each.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        end = time.time() + wait
        again = 0
        while time.time() < end:
            if time.time() > again:
                again = time.time() + 1
                try:
                    for service in (b"_googlecast", b"_airplay"):
                        each.sendto(question(service), ("224.0.0.251", 5353))
                except OSError as error:
                    # macOS asks once, and remembers a no
                    if error.errno in (errno.EHOSTUNREACH, errno.EPERM, errno.EACCES):
                        raise _Blocked from None
                    break
            each.settimeout(max(.05, min(.3, end - time.time())))
            try:
                data, (address, _) = each.recvfrom(9000)
            except OSError:
                continue
            answers.append((data, address))
    return answers


def _records(data):
    """Every record of one answer: (owner, kind, body)."""
    questions, *counts = struct.unpack(">4H", data[4:12])
    place = 12
    for _ in range(questions):
        _, place = _name(data, place)
        place += 4
    for _ in range(sum(counts)):
        owner, place = _name(data, place)
        kind, _, _, size = struct.unpack(">HHIH", data[place:place + 10])
        place += 10
        yield owner, kind, data[place:place + size]
        place += size


def _apple_tvs(data):
    """The names of the Apple TVs in one answer. A speaker or another Mac is not one."""
    try:
        return [
            owner.split("._airplay.")[0]
            for owner, kind, body in _records(data)
            if kind == 16 and "._airplay." in owner and b"model=AppleTV" in body
        ]
    except (struct.error, IndexError):
        return []


def _read_answer(data, address):
    """One answer of the network: the name, model, address and port of a Chromecast. None if it is
    something else.
    """
    try:
        found = {"address": address, "port": PORT}
        for owner, kind, body in _records(data):
            size = len(body)
            if kind == 33 and "_googlecast" in owner:
                found["port"] = struct.unpack(">H", body[4:6])[0]
            elif kind == 1 and size == 4:
                found["address"] = socket.inet_ntoa(body)
            elif kind == 16 and "_googlecast" in owner:
                at = 0
                while at < size:
                    key, _, value = body[
                        at + 1:at + 1 + body[at]
                    ].decode("utf-8", "replace").partition("=")
                    found.update(
                        {
                            {
                                "id": "id", "fn": "name", "md": "model", "ca": "can"
                            }.get(key, "other"): value
                        }
                    )
                    at += 1 + body[at]
    except (struct.error, IndexError):
        return None
    if found.get("can", "").isdigit() and not int(found["can"]) & 1:
        return None  # a speaker, which has no picture
    return (
        {name: found.get(name, "") for name in ("id", "name", "model", "address", "port")}
        if found.get("id") and found.get("name")
        else None
    )


def _name(data, place, depth=0):
    parts, end = [], None
    while True:
        size = data[place]
        if size >= 0xC0:
            if depth > 10:
                raise IndexError
            rest, _ = _name(data, struct.unpack(">H", data[place:place + 2])[0] & 0x3FFF, depth + 1)
            return ".".join(parts + [rest]), end or place + 2
        place += 1
        if not size:
            return ".".join(parts), place
        parts.append(data[place:place + size].decode("utf-8", "replace"))
        place += size


# ---------- its language ----------
def _pack(source, target, space, text):
    def field(number, value):
        value = value.encode()
        return bytes([number << 3 | 2]) + _varint(len(value)) + value
    body = (
        b"\x08\x00"
        + field(2, source)
        + field(3, target)
        + field(4, space)
        + b"\x28\x00"
        + field(6, text)
    )
    return struct.pack(">I", len(body)) + body


def _varint(number):
    out = b""
    while number > 127:
        out += bytes([number & 127 | 128])
        number >>= 7
    return out + bytes([number])


def _unpack(body):
    """{field: value} of one message."""
    place, found = 0, {}

    def number():
        nonlocal place
        value = shift = 0
        while True:
            byte = body[place]
            place += 1
            value |= (byte & 127) << shift
            shift += 7
            if byte < 128:
                return value
    while place < len(body):
        tag = number()
        if tag & 7 == 2:
            size = number()
            found[tag >> 3] = body[place:place + size]
            place += size
        else:
            found[tag >> 3] = number()
    return found


class Session:
    """One film on one Chromecast."""

    def __init__(self, device, key, channel, at, shown):
        self.device, self.key, self.channel, self.at, self.shown = device, key, channel, at, shown
        self.state = {
            "title": "",
            "key": key,
            "at": at or 0,
            "duration": 0,
            "paused": False,
            "volume": .5,
            "live": bool(channel),
            "where": "cast",
            "screen": device["name"],
            "state": "opening",
            "said": "Opening on %s" % device["name"],
        }
        self.heard, self.socket, self.server, self.film = time.time(), None, None, None
        self.app = self.media = ""
        self.number, self.converted, self.leaving, self.stamp = 0, False, False, time.time()
        self.sending = threading.Lock()
        threading.Thread(target=self.run, daemon=True).start()

    def say(self, target, space, **message):
        self.number += 1
        message.setdefault("requestId", self.number)
        with self.sending:
            self.socket.sendall(_pack("sender-0", target, space, json.dumps(message)))

    def run(self):
        try:
            self.prepare(False)
            if self.leaving:
                return
            self.connect()
            while not self.leaving:
                self.listen()
        except Problem as problem:
            self.fail(str(problem))
        except (OSError, ValueError, IndexError):
            if not self.leaving:
                self.fail("%s does not answer any more" % self.device["name"])
        except Exception:
            traceback.print_exc()
            self.fail("%s could not play this" % self.device["name"])
        finally:
            self.close()

    def fail(self, text):
        self.state.update(state="problem", said=text)

    def prepare(self, convert):
        """The film in a form that this Chromecast shows: first as it is, because the name does not
        tell what a model can do. It wants the whole film ready when that takes only a moment.
        """
        if self.channel:
            now = live.start(self.channel)
            self.film = {
                "id": now["id"],
                "src": "",
                "title": now["name"],
                "duration": 0,
                "texts": [],
                "at": 0,
            }
            self.state["title"] = now["name"]
            for _ in range(300):
                now = live.state(self.film["id"])
                if now["ready"] or self.leaving:
                    self.film["src"] = now["src"]
                    self.turn = now["turn"]
                    return
                if now["gone"]:
                    raise Problem("This stream does not answer")
                time.sleep(.1)
            raise Problem("This stream does not answer")
        old, self.film = self.film, watch.start(self.key, convert=convert, in_one=True)
        if old:
            watch.stop(old["id"])
        self.converted = convert
        self.state.update(
            title=self.film["title"],
            duration=self.film["duration"],
            said="Getting it ready for %s" % self.device["name"],
        )
        for _ in range(900 if not convert else 40):
            if self.leaving or self.film.get("direct") or watch.whole(self.film["id"]):
                break
            time.sleep(.1)

    def connect(self):
        from .web import Server
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        # every Chromecast has its own certificate
        context.check_hostname, context.verify_mode = False, ssl.CERT_NONE
        self.socket = context.wrap_socket(
            socket.create_connection((self.device["address"], self.device["port"]), 8)
        )
        self.socket.settimeout(5)
        self.home = self.socket.getsockname()[0]
        self.server = Server((self.home, 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.say("receiver-0", _CONNECTION, type="CONNECT")
        self.say("receiver-0", _CONTROL, type="LAUNCH", appId=_RECEIVER)

    def listen(self):
        try:
            space, message = self.read()
        except (socket.timeout, TimeoutError):
            if time.time() - self.heard > 25:
                raise OSError("silent")
            self.say("receiver-0", _HEARTBEAT, type="PING")
            if self.media:
                self.say(self.app, _MEDIA, type="GET_STATUS")
            self.follow_live()
            return
        self.heard = time.time()
        kind = message.get("type")
        if kind == "PING":
            self.say("receiver-0", _HEARTBEAT, type="PONG")
        elif kind == "RECEIVER_STATUS":
            self.on_receiver(message.get("status") or {})
        elif kind == "MEDIA_STATUS" and message.get("status"):
            self.on_media(message["status"][0])
        elif kind == "LAUNCH_ERROR":
            raise Problem("%s could not start its player" % self.device["name"])
        elif kind in ("LOAD_FAILED", "LOAD_CANCELLED") or kind == "ERROR" and not self.media:
            self.try_converted()
        elif kind == "CLOSE" and space == _CONNECTION:
            self.leaving = True
        self.follow_live()

    def read(self):
        """One whole message. A pause in the middle of it is not the end."""
        head = self.exactly(4)
        size = struct.unpack(">I", head)[0]
        if size > 1 << 20:
            raise ValueError("too large")
        found = _unpack(self.exactly(size))
        try:
            message = json.loads(found.get(6, b"{}"))
        except ValueError:
            message = {}
        return (
            found.get(4, b"").decode("utf-8", "replace"),
            message if isinstance(message, dict) else {},
        )

    def exactly(self, size):
        data = getattr(self, "rest", b"")
        while len(data) < size:
            self.rest = data
            more = self.socket.recv(size - len(data))
            if not more:
                raise OSError("closed")
            data += more
        self.rest = b""
        return data

    def on_receiver(self, status):
        volume = status.get("volume") or {}
        self.state["volume"] = volume.get("level", self.state["volume"])
        # only the remote of the TV changes the sound
        self.state["fixed"] = volume.get("controlType") == "fixed"
        app = next(
            (each for each in status.get("applications") or [] if each.get("appId") == _RECEIVER),
            None,
        )
        if app and not self.app:
            self.app, self.id = app["transportId"], app.get("sessionId") or app["transportId"]
            self.say(self.app, _CONNECTION, type="CONNECT")
            self.load(self.at if self.at is not None else self.film["at"])
        elif self.app and not app and status.get("applications") is not None:
            self.leaving = True  # somebody plays something else on it, or turned it off

    def load(self, at):
        base = "http://%s:%d/" % (self.home, self.server.server_port)
        tracks = [
            {
                "trackId": i + 1,
                "type": "TEXT",
                "subtype": "SUBTITLES",
                "trackContentId": base + "watch/%s/%s" % (self.film["id"], text["file"]),
                "trackContentType": "text/vtt",
                "name": text["name"],
                "language": text["language"] or "und",
            }
            for i, text in enumerate(self.film["texts"])
        ]
        src = self.film["src"]
        media = {
            "contentId": base + src,
            "contentUrl": base + src,
            "streamType": "LIVE" if self.channel else "BUFFERED",
            "contentType": "application/x-mpegURL" if src.endswith(".m3u8") else "video/mp4",
            "metadata": {"metadataType": 0, "title": self.film["title"]},
            "tracks": tracks,
            "textTrackStyle": {
                "backgroundColor": "#00000000",
                "foregroundColor": "#FFFFFFFF",
                "edgeType": "OUTLINE",
                "edgeColor": "#000000FF",
                "fontScale": 1,
            },
        }
        if src.endswith(".m3u8"):
            media.update(hlsSegmentFormat="fmp4", hlsVideoSegmentFormat="fmp4")
        if self.film["duration"]:
            media["duration"] = self.film["duration"]
        shown = [i + 1 for i, text in enumerate(self.film["texts"]) if text["file"] == self.shown]
        self.media = ""
        self.say(
            self.app,
            _MEDIA,
            type="LOAD",
            media=media,
            autoplay=True,
            activeTrackIds=shown,
            **({} if self.channel else {"currentTime": at or 0})
        )

    def on_media(self, status):
        self.media = status.get("mediaSessionId", self.media)
        player = status.get("playerState")
        if status.get("currentTime") is not None:
            self.state["at"], self.stamp = status["currentTime"], time.time()
        if player == "IDLE":
            why = status.get("idleReason")
            if why == "FINISHED" and not self.channel:
                watch.note(self.key, self.state["duration"] or 1, self.state["duration"] or 1)
                self.state.update(state="ended", said="The end")
                self.leaving = True
            elif why == "ERROR":
                self.try_converted()
            elif why in ("CANCELLED", "INTERRUPTED") and self.state["state"] == "playing":
                self.leaving = True
            return
        if player in ("PLAYING", "PAUSED", "BUFFERING"):
            self.state.update(state="playing", said="", paused=player == "PAUSED")
            if not self.channel and time.time() - getattr(self, "noted", 0) > 15:
                self.noted = time.time()
                watch.note(self.key, self.where(), self.state["duration"] or 0)

    def try_converted(self):
        """This Chromecast cannot show the picture as it is: the Mac makes one that all of them
        show.
        """
        if self.converted or self.channel:
            raise Problem("%s could not play this" % self.device["name"])
        at = self.where()
        self.prepare(True)
        self.load(at)

    def follow_live(self):
        """The channel jumped to its other stream, so the Chromecast goes there too."""
        if not self.channel or not self.media:
            return
        now = live.state(self.film["id"])
        if now["gone"]:
            raise Problem("None of the streams answers")
        if now["ready"] and now["turn"] != self.turn:
            self.turn, self.film["src"] = now["turn"], now["src"]
            self.load(0)

    def where(self):
        moving = self.state["state"] == "playing" and not self.state["paused"]
        return self.state["at"] + (time.time() - self.stamp if moving else 0)

    def do(self, what, value):
        if what == "stop":
            self.leaving = True
            if self.app:
                try:
                    if not self.channel and self.state["duration"]:
                        watch.note(self.key, self.where(), self.state["duration"])
                    self.say("receiver-0", _CONTROL, type="STOP", sessionId=self.id)
                except OSError:  # the screen is gone already
                    pass
            self.state["state"] = "gone"
            return
        if what == "volume":
            self.state["volume"] = max(0, min(1, value))
            return (
                self.app
                and self.say(
                    "receiver-0",
                    _CONTROL,
                    type="SET_VOLUME",
                    volume={"level": self.state["volume"]},
                )
            )
        if not self.media:
            return
        if what in ("play", "pause"):
            self.state["at"], self.stamp, self.state[
                "paused"
            ] = self.where(), time.time(), what == "pause"
            return self.say(self.app, _MEDIA, type=what.upper(), mediaSessionId=self.media)
        to = {"back": self.where() - 10, "ahead": self.where() + 10}.get(what, value)
        self.state["at"], self.stamp = max(
            0, min(to, (self.state["duration"] or 1e7) - 1)
        ), time.time()
        self.say(
            self.app, _MEDIA, type="SEEK", mediaSessionId=self.media, currentTime=self.state["at"]
        )

    def text(self, file):
        """Shows other subtitles, or none."""
        ids = [i + 1 for i, text in enumerate(self.film["texts"]) if text["file"] == file]
        self.shown = file
        if self.media:
            self.say(
                self.app,
                _MEDIA,
                type="EDIT_TRACKS_INFO",
                mediaSessionId=self.media,
                activeTrackIds=ids,
            )

    def close(self):
        self.leaving = True
        for end in (
            lambda: self.socket and self.socket.close(),
            lambda: self.server and (self.server.shutdown(), self.server.server_close()),
        ):
            try:
                end()
            except OSError:  # it ended by itself
                pass
        if self.film:
            live.stop(self.film["id"]) if self.channel else watch.stop(self.film["id"])
        if self.state["state"] not in ("problem", "ended"):
            self.state["state"] = "gone"
        self.over = time.time()


class Handler(BaseHTTPRequestHandler):
    """Only what is being watched, for the Chromecast or the Apple TV."""
    protocol_version = "HTTP/1.1"
    timeout = 60

    def do_GET(self):
        from . import sending
        path = self.path.partition("?")[0]
        sending.answer(
            self, path if path.startswith(("/watch/", "/live/")) else "/", open_to_all=True
        )

    do_HEAD = do_GET

    def do_OPTIONS(self):
        self.send_response(204)
        for name, value in (
            ("Access-Control-Allow-Origin", "*"),
            ("Access-Control-Allow-Headers", "Range, Content-Type"),
            ("Content-Length", "0"),
        ):
            self.send_header(name, value)
        self.end_headers()

    def log_message(self, *args):
        pass


# ---------- for the page ----------
_home = [None]


def home(body):
    """The address where an Apple TV finds what this Mac plays. The Mac's own address, 127.0.0.1,
    means the Apple TV itself there.
    """
    from . import share
    from .web import Server
    with _lock:
        server, _home[0] = _home[0], None
        if server:
            server.shutdown()
            server.server_close()
        if not body.get("on"):
            return {"base": ""}
        address = share._number("")[7:]
        if not ready() or not address:
            raise Problem("This Mac is not on your Wi-Fi")
        _home[0] = server = Server((address, 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return {"base": "http://%s:%d/" % (address, server.server_port)}


def start(body):
    """Play on a Chromecast: a film from second `at`, or a live channel."""
    device, key, channel, at = _found.get(
        str(body.get("device"))
    ), body.get("key"), body.get("channel"), body.get(
        "at"
    )
    if not ready():
        raise Problem("A Chromecast needs Reelhaul for Mac")
    if not device:
        raise Problem("This Chromecast does not answer any more. Look for it again.")
    if not channel:
        watch._video(key)
    with _lock:
        if _session[0] and not _session[0].leaving:
            _session[0].do("stop", None)
        _session[0] = Session(
            device,
            key,
            channel,
            at if isinstance(at, (int, float)) else None,
            str(body.get("text") or ""),
        )
    return _session[0].state


def now():
    session = _session[0]
    if not session or session.state["state"] == "gone":
        return None
    # "The end" and a problem stay long enough to be read
    if session.leaving and time.time() - getattr(session, "over", time.time()) > 30:
        return None
    if session.state["state"] in ("ended", "problem") and getattr(session, "seen", False):
        return None
    return dict(
        session.state,
        at=round(session.where(), 1),
        texts=[] if not session.film else session.film["texts"],
        shown=session.shown,
    )


def do(what, value):
    session = _session[0]
    if session.state["state"] in ("ended", "problem"):
        session.seen = True
        return
    try:
        session.do(what, value)
    except OSError:
        raise Problem("%s does not answer" % session.device["name"])


def text(file):
    if now():
        _session[0].text(str(file or ""))
