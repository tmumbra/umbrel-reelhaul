"""The poster of a title that is not on the server yet: from TVmaze for shows, and from Wikipedia for movies.

Neither needs an account. They receive nothing but the title. The app asks them, so the browser contacts only the app.
Both allow only some questions in a minute, so every answer is remembered, and Wikipedia gets one question for many titles.
"""
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
from http.client import HTTPException

from . import pictures
from .names import norm, show_name
from .net import Problem, open_file

TVMAZE = os.environ.get("TVMAZE_API", "https://api.tvmaze.com")
WIKIPEDIA = os.environ.get("WIKIPEDIA_API", "https://en.wikipedia.org/w/api.php")
_MOST = 300        # pictures kept in memory, about 20 KB each
_AGAIN = 6 * 3600  # until a title without a poster is asked for again
_AT_ONCE = 16      # titles in one question, with three names each. Wikipedia reads 50 names
_FAILURES = (OSError, HTTPException, Problem, ValueError, KeyError, TypeError)

_found = {}    # (kind, title, year) -> (when, the picture or None)
_addresses = {}  # (title, year) of a movie -> the address of its poster, or None
_large = {}    # the address of a small poster -> the one for a TV
_stories = {}  # movie -> the first sentences of its page, when they came with the poster
_wanted = {}   # movies that wait for the next question, in the order they came
_quiet = [0]   # Wikipedia asked for a pause until then
_one = {"movie": threading.Lock(), "tv": threading.Lock()}  # one question at a time


def get(kind, title, year=""):
    """(the picture, its type), or None if there is none."""
    title, year = str(title or "")[:200], str(year or "")
    if kind not in _one or not norm(title):
        return None
    name = kind, title, year
    if kind == "movie":
        _wanted[title, year] = True
    with _one[kind]:
        when, picture = _found.get(name, (0, None))
        if picture or time.time() - when < _AGAIN:
            _wanted.pop((title, year), None)
            return picture
        try:
            address = _of_show(title) if kind == "tv" else _of_movie(title, year)
            picture = _fetch(address) if address else None
        except _FAILURES:
            return None  # the next look tries again
        while len(_found) >= _MOST:
            del _found[next(iter(_found))]
        _found[name] = time.time(), picture
        return picture


def expect(titles):
    """These are about to be shown, so one question is enough for the movies among them."""
    _wanted.update(((title["title"], title["year"]), True) for title in titles if title["kind"] == "movie")


def _ask(address, **question):
    with open_file(address + "?" + urllib.parse.urlencode(question)) as response:
        return json.loads(response.read())


def _fetch(address):
    """The servers with the pictures ask for a second of rest after a few of them."""
    for _ in range(4):
        try:
            return pictures.fetch(address)
        except urllib.error.HTTPError as error:
            if error.code != 429:
                raise
        time.sleep(1.2)
    return pictures.fetch(address)


def large(kind, title, year=""):
    """The address of a poster for a TV, or None."""
    with _one[kind]:
        if kind == "tv":
            return ((show_of(title) or {}).get("image") or {}).get("original")
        small = _of_movie(title, year)
        return _large.get(small, small)


def _of_show(title):
    show = show_of(title)
    return show["image"]["medium"] if show and show.get("image") else None


def show_of(title):
    """The show with exactly this name, as TVmaze knows it. The one of the right year comes first, then one with a picture."""
    name, year = show_name(title)
    same = [found["show"] for found in _ask(TVMAZE + "/search/shows", q=name) if norm(found["show"]["name"]) in (norm(name), norm(title))]
    same.sort(key=lambda show: (bool(year) and str(show.get("premiered"))[:4] != year, not show.get("image")))
    return same[0] if same else None


def _of_movie(title, year):
    if (title, year) not in _addresses:
        _wanted.pop((title, year), None)
        movies = [(title, year)] + [movie for movie in list(_wanted) if movie not in _addresses][:_AT_ONCE - 1]
        found = _look_up(movies)
        if len(_addresses) > 5000:
            _addresses.clear()
            _large.clear()
        _addresses.update(found)
        for movie in movies:
            _wanted.pop(movie, None)
    return _addresses[title, year]


def _look_up(movies):
    """{movie: the address of its poster, or None}, with one question. The page of a film is "Name (1982 film)", "Name (film)" or "Name"."""
    names = {movie: [each % movie[0].replace("|", " ") for each in (["%%s (%s film)" % movie[1]] if movie[1] else []) + ["%s (film)", "%s"]] for movie in movies}
    answer = _question(action="query", format="json", redirects="1", prop="pageimages|description|extracts", exintro="1", explaintext="1", exsentences="2", exlimit="20", piprop="thumbnail|original", pithumbsize="250",
                  pilicense="any", pilimit="50", titles="|".join(name for each in names.values() for name in each))["query"]
    leads = {step["from"]: step["to"] for step in answer.get("normalized", []) + answer.get("redirects", [])}
    pages = {page["title"]: page for page in answer["pages"].values()}
    if len(_stories) > 5000:
        _stories.clear()
    for movie, each in names.items():
        page = next(filter(None, (_page_of(pages, leads, name, movie[1]) for name in each)), None)
        if page is None or page.get("extract"):  # a long answer leaves some out. Those are asked for again when somebody wants them
            _stories[movie] = _told(page)
    return {movie: next(filter(None, (_poster_of(pages, leads, name, movie[1]) for name in each)), None) for movie, each in names.items()}


def _poster_of(pages, leads, name, year):
    page = _page_of(pages, leads, name, year)
    if not page or not page.get("thumbnail"):
        return None
    small, whole = page["thumbnail"]["source"], page.get("original") or {}
    if whole.get("source"):  # most posters are small there, and then the whole one is the best
        _large[small] = whole["source"] if (whole.get("width") or 0) <= 600 else small.replace("/250px-", "/500px-")
    return small


def story(title, year=""):
    """{"story", "from", "genres", "episodes"} of a movie: the first two sentences of its page. None if there is none."""
    names = [each % title.replace("|", " ") for each in (["%%s (%s film)" % year] if year else []) + ["%s (film)", "%s"]]
    with _one["movie"]:
        if (title, year) in _stories:
            return _stories[title, year]
        answer = _question(action="query", format="json", redirects="1", prop="extracts|description", exintro="1", explaintext="1", exsentences="2", titles="|".join(names))["query"]
    leads = {step["from"]: step["to"] for step in answer.get("normalized", []) + answer.get("redirects", [])}
    pages = {page["title"]: page for page in answer["pages"].values()}
    page = next(filter(None, (_page_of(pages, leads, name, year) for name in names)), None)
    return _told(page)


def _told(page):
    return {"story": re.sub(r"\s+", " ", page["extract"]).strip(), "from": "Wikipedia", "genres": [], "episodes": {}} if page and page.get("extract") else None


def _question(**question):
    """One question to Wikipedia, which wants a pause now and then."""
    if time.time() < _quiet[0]:
        raise Problem("Wikipedia needs a pause")
    try:
        return _ask(WIKIPEDIA, **question)
    except urllib.error.HTTPError as error:
        if error.code == 429:
            after = error.headers.get("Retry-After") or ""
            _quiet[0] = time.time() + (int(after) if after.isdigit() else 60)
        raise


def _page_of(pages, leads, name, year):
    """Only if the page is about a film, and of the right year. A wrong poster is worse than none."""
    page = name
    for _ in range(3):
        page = leads.get(page, page)
    page = pages.get(page) or {}
    if "missing" in page:
        return None
    about = re.findall(r"\(([^)]*)\)$", page.get("title", "")) + [page.get("description") or ""]
    years = re.findall(r"\b(?:19|20)\d\d\b", " ".join(about))
    if re.search(r"(?i)\b(?:film|movie)\b", " ".join(about)) and \
            (not year or not years or any(abs(int(each) - int(year)) < 2 for each in years)):
        return page
    return None
