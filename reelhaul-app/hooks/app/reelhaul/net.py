"""Web requests that keep account keys safe."""
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from http.client import HTTPException

USER_AGENT = "reelhaul/1.0"
# no connection, or one that breaks off in the middle of the answer
NO_ANSWER = (OSError, HTTPException)
ALLOW_HTTP = os.environ.get("ALLOW_HTTP") == "1"  # tests only


class Problem(Exception):
    """Something the user should read. `code` is the HTTP status, when there is one.

    A temporary problem, such as a cloud that is down for a moment, is worth trying again.
    """

    def __init__(self, text, code=0, temporary=False):
        super().__init__(text)
        self.code = code
        self.temporary = temporary or code == 429 or code >= 500


def need_https(url):
    if not ALLOW_HTTP and urllib.parse.urlparse(url).scheme != "https":
        raise Problem("Refused: this connection would not be encrypted")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class _HttpsRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        need_https(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_keyed = urllib.request.build_opener(_NoRedirect)
_files = urllib.request.build_opener(_HttpsRedirect)


def open_keyed(request, timeout):
    """For requests that carry a key: they never follow a redirect."""
    return _keyed.open(request, timeout=timeout)


def open_file(url, start=0):
    """Open a file link, from byte `start`. File links never receive a key."""
    need_https(url)
    request = urllib.request.Request(urllib.parse.quote(url, safe="%/:=&?~#+!$,;'@()*[]"),
                                     headers={"User-Agent": USER_AGENT})
    if start:
        request.add_header("Range", "bytes=%d-" % start)
    return _files.open(request, timeout=60)


class Api:
    """A cloud's JSON API, signed in with a key."""

    def __init__(self, name, base):
        self.name, self.base = name, base

    def call(self, key, method, path, body=None, form=None):
        if not key:
            raise Problem("Connect %s in Settings first" % self.name)
        need_https(self.base)
        request = urllib.request.Request(
            self.base + path,
            method=method,
            headers={
                "Authorization": "Bearer " + key,
                "User-Agent": USER_AGENT,
                "Accept": "application/json",
            },
        )
        if body is not None:
            request.data = json.dumps(body).encode()
            request.add_header("Content-Type", "application/json")
        elif form is not None:
            request.data = urllib.parse.urlencode(form).encode()
        try:
            with open_keyed(request, 40) as response:
                data = json.loads(response.read())
        except urllib.error.HTTPError as error:
            raise self._explain(error)
        except NO_ANSWER as error:
            raise Problem(
                "Cannot reach %s (%s)" % (self.name, getattr(error, "reason", error)),
                temporary=True,
            )
        except ValueError:
            raise Problem("%s sent an answer I could not read" % self.name, temporary=True)
        if isinstance(data, dict) and data.get("error"):
            raise Problem("%s: %s" % (self.name, data["error"]))
        if isinstance(data, dict) and data.get("not_available"):
            raise Problem(
                "Your %s plan does not cover this link (%s)" % (self.name, data["not_available"])
            )
        return data

    def _explain(self, error):
        if error.code == 401:
            return Problem("%s did not accept the key" % self.name, 401)
        if error.code == 429:
            return Problem("%s is busy. Try again in a minute." % self.name, 429)
        try:
            data = json.loads(error.read())
            return Problem(
                "%s: %s" % (self.name, data.get("error_message") or data["error"]), error.code
            )
        except (ValueError, KeyError, TypeError, AttributeError):
            return Problem("%s answered with error %d" % (self.name, error.code), error.code)
