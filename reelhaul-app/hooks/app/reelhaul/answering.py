"""How Reelhaul answers a browser. The back office and the page for watching both begin here, and
each adds what it has to say.
"""
import json
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler

from . import pictures, sending, sharper
from .net import Problem

_SORRY = "That did not work. Try again in a moment. Even computers need a breather."
_A_WEEK = "private, max-age=604800"
_AN_HOUR = "private, max-age=3600"  # a better one may come


class Answering(BaseHTTPRequestHandler):
    # One connection carries many requests. A TV that opens a new one for every part of a film looks
    # up reelhaul.local again each time, and that lookup can take longer than the part itself.
    protocol_version = "HTTP/1.1"
    timeout = 60    # a connection nobody uses closes
    policy = ""     # what a page may load
    most = 1 << 16  # bytes of one request

    def welcome(self):
        """Whether this visitor is let in at all."""
        return True

    def action(self, path):
        """What a button of the page does: a function that takes the request, or None."""

    def result(self, answer):
        return {"result": answer}

    def reply(self, code, body, kind="application/json", cache="no-store"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        if code >= 400 and (self.command != "GET" or self.headers.get("Content-Length")):
            # whatever the request still had unread must not become the next one
            self.close_connection = True
        self.send_response(code)
        for name, value in (
            ("Content-Type", kind + "; charset=utf-8"),
            ("Content-Length", str(len(data))),
            ("Cache-Control", cache),
            ("X-Content-Type-Options", "nosniff"),
            ("Referrer-Policy", "no-referrer"),
            ("Content-Security-Policy", self.policy),
        ):
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def reply_picture(self, picture, stays=True):
        if picture:
            self.reply(200, *picture, cache=_A_WEEK if stays else _AN_HOUR)
        else:
            self.reply(404, {"error": "No picture"})

    def asked(self):
        """The path of this request, and what stands behind its question mark."""
        path, _, query = self.path.partition("?")
        return path, dict(urllib.parse.parse_qsl(query))

    def drawn(self, path, asked):
        """Answers for a picture or a poster. False when this is about something else."""
        if path == "/api/picture":
            self.reply_picture(pictures.get(asked.get("key")))
        elif path == "/api/poster":
            self.reply_picture(
                *sharper.get(asked.get("kind"), asked.get("title"), asked.get("year"))
            )
        else:
            return False
        return True

    def parse_request(self):
        fine = super().parse_request()
        if fine and not self.welcome():
            self.reply(403, {"error": "Forbidden"})
            return False
        return fine

    def do_HEAD(self):
        sending.answer(self, self.path.partition("?")[0])

    def do_POST(self):
        # Another website cannot send this header without permission from the browser.
        if self.headers.get("X-Reelhaul") != "1":
            return self.reply(403, {"error": "Forbidden"})
        action = self.action(self.path)
        if not action:
            return self.reply(404, {"error": "Not found"})
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if size < 0:
                raise ValueError
            if size > self.most:
                return self.reply(413, {"error": "Too large"})
            body = json.loads(self.rfile.read(size) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
            self.reply(200, self.result(action(body)))
        except Problem as problem:
            self.reply(400, {"error": str(problem)})
        except ValueError:
            self.reply(400, {"error": "Bad request"})
        except Exception:
            traceback.print_exc()
            self.reply(500, {"error": _SORRY})

    def log_message(self, *args):
        """Nobody keeps a list of what was asked."""
