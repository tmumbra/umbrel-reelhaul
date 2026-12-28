"""Talks to Prowlarr, the helper that asks the user's sources for a title. It runs only while there
is a search.
"""
import concurrent.futures
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from . import engine, torrent
from .net import NO_ANSWER, Problem

URL = os.environ.get("FINDER_URL", "http://reelhaul-app_vpn_1:9696")
START_TIME = float(os.environ.get("FINDER_START_SECONDS", "90"))
REST_AFTER = float(os.environ.get("FINDER_REST_SECONDS", "600"))  # without a search, it stops
PATIENCE = float(os.environ.get("FINDER_PATIENCE_SECONDS", "25"))  # for one source
# thousands of a category number -> kind. Nothing else is asked for
MEDIA = {2: "movie", 5: "tv", 3: "music", 7: "other"}
# empty forms for experts
_NOT_A_SOURCE = {"Torznab", "Newznab", "TorrentRssIndexer", "TorrentPotato"}
_ADULT = re.compile(r"(?i)\b(?:hentai|porn\w*|xxx|jav|3x|adult|erotic\w*)\b")
# what the source says it is for
_PROGRAMS = re.compile(r"(?i)\bfor (?:\w+ ){0,3}(?:software|apps|games)\b|\bmacos software\b")
_LOCAL = re.compile(r"https?://(?:localhost|127\.|[^/]+\.i2p)")  # needs more software at home
_SWITCH = "search"


class Slow(Problem):
    """No answer in time."""


_last_used = [0.0]
_changing = threading.Lock()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


_direct = urllib.request.build_opener(_NoRedirect)


# ---------- on only while needed ----------
def wake():
    """Start the helper, or keep it on a little longer."""
    _last_used[0] = time.time()
    engine.switch(True, _SWITCH)


def rest():
    """Stop the helper if nobody searched for a while."""
    if time.time() - _last_used[0] > REST_AFTER:
        engine.switch(False, _SWITCH)


def worker():
    while True:
        rest()
        time.sleep(min(20, REST_AFTER / 2))


def wait_until_ready():
    wake()
    end = time.time() + START_TIME
    while True:
        try:
            return _ask("/system/status", timeout=5)
        except Problem as problem:
            if not problem.temporary or time.time() > end:
                raise
        time.sleep(1)


# ---------- requests ----------
def _open(path, method="GET", body=None, timeout=30):
    request = urllib.request.Request(
        URL + path, method=method, headers={"X-Api-Key": engine.password()}
    )
    if body is not None:
        request.data = json.dumps(body).encode()
        request.add_header("Content-Type", "application/json")
    return _direct.open(request, timeout=timeout)


def _ask(path, method="GET", body=None, timeout=30):
    try:
        with _open("/api/v1" + path, method, body, timeout) as response:
            return json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        with error:
            # Right after a start it answers, but is not ready: that is worth waiting for.
            raise Problem("The search answered with error %d" % error.code, error.code)
    except (*NO_ANSWER, ValueError):
        raise Slow("The search did not start. Try again in a minute.", temporary=True)


# ---------- sources ----------
def known_sources():
    """Every media source Prowlarr knows: [{"id", "name", "language", "account"}]. None of them is
    chosen by Reelhaul.

    One with "account" works only for its members, so it is shown but cannot be chosen.
    """
    return sorted(
        (
            {
                "id": form["definitionName"],
                "name": form["name"],
                "language": form.get("language") or "",
                "account": not _is_public(form),
            }
            for form in _forms()
        ),
        key=lambda source: source["name"].lower(),
    )


def _forms():
    return [
        form
        for form in _ask("/indexer/schema", timeout=60)
        if form["protocol"] == "torrent"
        and form["implementation"] not in _NOT_A_SOURCE
        and _has_media(form)
        and not any(_LOCAL.match(url) for url in form.get("indexerUrls") or [])
    ]


def _is_public(form):
    return form["privacy"] == "public"


def _has_media(form):
    """Not the sources for programs, and not those for adults."""
    kinds = [category["id"] // 1000 for category in form["capabilities"]["categories"]]
    words = "%s %s" % (form["name"], form.get("description") or "")
    return (
        any(kind in MEDIA for kind in kinds)
        and kinds[0] != 6
        and not _ADULT.search(words)
        and not _PROGRAMS.search(words)
    )


def use(wanted):
    """Search exactly these sources: {id: name}. Returns the names of those that do not work right
    now.
    """
    with _changing:
        there = {row["definitionName"]: row for row in _ask("/indexer")}
        for source, row in there.items():
            if source not in wanted:
                _ask("/indexer/%d" % row["id"], "DELETE")
        missing = [source for source in wanted if source not in there]
        if not missing:
            return []
        forms = {form["definitionName"]: form for form in _forms() if _is_public(form)}
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            worked = list(pool.map(lambda source: _add(forms.get(source)), missing))
        return [wanted[source] for source, works in zip(missing, worked) if not works]


def _add(form):
    """Save a source if it does not refuse. One that is only slow is kept, because a real search is
    lighter than this check.
    """
    if not form:
        return False
    for field in form["fields"]:
        if field["name"] == "baseUrl" and not field.get("value") and form.get("indexerUrls"):
            field["value"] = form["indexerUrls"][0]
    try:
        # off, so it is not checked yet
        row = _ask(
            "/indexer", "POST", dict(form, enable=False, appProfileId=1, priority=25, tags=[])
        )
        row["enable"] = True
        try:
            _ask("/indexer/test", "POST", row, timeout=PATIENCE)
        except Slow:  # a slow one may still work
            pass
        except Problem:
            _ask("/indexer/%d" % row["id"], "DELETE")
            return False
        _ask("/indexer/%d?forceSave=true" % row["id"], "PUT", row)
        return True
    except Problem:
        return False


# ---------- searching ----------
# a source that did not answer twice is left out this long
REST_SOURCE = float(os.environ.get("SOURCE_REST_SECONDS", "1800"))
_misses = {}  # name of a source -> searches in a row without an answer
_resting = {}  # name of a source -> until when it is left out


def resting():
    """The names of the sources that are left out for now, because they did not answer."""
    now = time.monotonic()
    for name, until in list(_resting.items()):
        if until <= now:
            del _resting[name]
            _misses.pop(name, None)
    return sorted(_resting)


class Hunt:
    """One search. Every source is asked by itself, so what one found can be shown while another is
    still busy.

    A source that does not answer twice in a row is left out for a while, so a search does not wait
    for it every time.
    """

    def __init__(self, query):
        rows = _ask("/indexer")
        left_out = set(resting())
        self.rows = [row for row in rows if row["name"] not in left_out] or rows
        self.resting = (
            sorted(left_out & {row["name"] for row in rows}) if len(self.rows) < len(rows) else []
        )
        self._answers = {}  # id of a source -> what it found, or None if it did not answer
        self._news = threading.Condition()
        # whatever happens to a source, the search is over then
        self._end = time.monotonic() + PATIENCE + 5
        for row in self.rows:
            threading.Thread(target=self._look, args=(query, row["id"]), daemon=True).start()

    def _look(self, query, source_id):
        answer = None
        try:
            answer = _search_one(query, source_id)
            name = next(row["name"] for row in self.rows if row["id"] == source_id)
            _misses[name] = _misses.get(name, 0) + 1 if answer is None else 0
            if _misses[name] >= 2:
                _resting[name] = time.monotonic() + REST_SOURCE
        finally:  # a source that is not counted as done would be waited for
            with self._news:
                self._answers[source_id] = answer
                self._news.notify_all()

    def wait(self, known=None, seconds=None):
        """Until every source is done, until there are more than `known` results, or for some
        seconds. Never longer than a search may take.
        """
        left = max(0, self._end - time.monotonic())
        with self._news:
            self._news.wait_for(
                lambda: len(self._answers) == len(self.rows) or (
                    known is not None and len(self._found()) > known
                ),
                left if seconds is None else min(left, seconds),
            )
            if time.monotonic() >= self._end:
                for row in self.rows:
                    self._answers.setdefault(row["id"], None)
            return self

    def _found(self):
        return [release for answer in list(self._answers.values()) for release in answer or []]

    def result(self):
        """(what was found so far, names of the sources without an answer, names of the sources that
        are still busy)
        """
        with self._news:
            answers, found = dict(self._answers), self._found()
        silent = [row for row in self.rows if row["id"] in answers and not answers[row["id"]]]
        if silent:
            resting = {
                status["indexerId"]
                for status in _ask("/indexerstatus")
                if status.get("disabledTill")
            }
            silent = [row for row in silent if answers[row["id"]] is None or row["id"] in resting]
        return (
            found,
            [row["name"] for row in silent],
            [row["name"] for row in self.rows if row["id"] not in answers],
        )


def _search_one(query, source_id):
    asked = (
        [("query", query), ("type", "search"), ("limit", "100"), ("indexerIds", source_id)]
        + [("categories", kind * 1000) for kind in MEDIA]
    )
    try:
        return _ask("/search?" + urllib.parse.urlencode(asked), timeout=PATIENCE)
    except Problem:
        return None


def magnet(release):
    """The magnet link of one result. Some sources give only a torrent file, which holds the same
    information.
    """
    for link in (release.get("guid"), release.get("magnetUrl"), release.get("downloadUrl")):
        if link and link.startswith("magnet:"):
            return link
    for link in filter(None, (release.get("magnetUrl"), release.get("downloadUrl"))):
        found = _follow(link)
        if found:
            return found
    if release.get("infoHash"):
        return torrent.magnet(release["infoHash"], release["title"])
    raise Problem("This version is no longer available. Choose another one.")


def _follow(link):
    """Links of results lead to the helper itself, and it is only ever asked at its own address."""
    parts = urllib.parse.urlsplit(link)
    try:
        with _open(
            urllib.parse.urlunsplit(("", "", parts.path, parts.query, "")), timeout=40
        ) as response:
            return torrent.read(response.read(torrent.LARGEST + 1))
    except urllib.error.HTTPError as error:
        with error:
            target = error.headers.get("Location") or ""
            return target if target.startswith("magnet:") else ""
    except (*NO_ANSWER, ValueError):
        return ""
