"""The poster of a title that is not on the server yet: from TVmaze for shows, and from Wikipedia
for movies.

Neither needs an account. They receive nothing but the title. The app asks them, so the browser
contacts only the app. Both allow only some questions in a minute, so every answer is remembered,
and Wikipedia gets one question for many titles.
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
_FILM = r"(?i)\b(?:film|movie|television special)\b"
_SHOW = r"(?i)\b(?:(?:mini)?series|television|sitcom)\b"
_FAILURES = (OSError, HTTPException, Problem, ValueError, KeyError, TypeError)

_found = {}    # (kind, title, year) -> (when, the picture or None)
_addresses = {}  # (title, year) of a movie -> the address of its poster, or None
_large = {}    # the address of a small poster -> the one for a TV
_stories = {}  # movie -> the first sentences of its page, when they came with the poster
_searches = {}  # movies the search was asked about
_wanted = {}   # movies that wait for the next question, in the order they came
_quiet = [0]   # Wikipedia asked for a pause until then
_one = {"movie": threading.Lock(), "tv": threading.Lock()}  # one question at a time


def get(kind, title, year="", honest=False):
    """(the picture, its type), or None if there is none. `honest` tells "could not ask now" from
    "there is none".
    """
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
            if not _addresses.get((title, year), True):
                del _addresses[title, year]  # it had none the last time, hours ago
                _searches.pop((title, year), None)
            address = _of_show(title) if kind == "tv" else _of_movie(title, year)
            picture = _fetch(address) if address else None
        except _FAILURES:
            if honest:
                raise
            return None  # the next look tries again
        while len(_found) >= _MOST:
            del _found[next(iter(_found))]
        _found[name] = time.time(), picture
        return picture


def expect(titles):
    """These are about to be shown, so one question is enough for the movies among them."""
    _wanted.update(
        ((title["title"], title["year"]), True) for title in titles if title["kind"] == "movie"
    )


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
        if kind == "movie" and not _addresses.get((title, year), True):
            del _addresses[title, year]
            _searches.pop((title, year), None)
        if kind == "tv":
            return (
                ((show_of(title) or {}).get("image") or {}).get("original")
                or _large_of(_of_show(title))
            )
        return _large_of(_of_movie(title, year))


def _large_of(small):
    return _large.get(small, small)


def _of_show(title):
    show = show_of(title)
    if show and show.get("image"):
        return show["image"]["medium"]
    name, year = show_name(title)
    if ("tv", title) not in _addresses:
        _addresses["tv", title] = _searched("tv", name, year)
    return _addresses["tv", title]


def show_of(title):
    """The show with exactly this name, as TVmaze knows it. The one of the right year comes first,
    then one with a picture.
    """
    name, year = show_name(title)
    known = [found["show"] for found in _ask(TVMAZE + "/search/shows", q=name)]
    same = [show for show in known if norm(show["name"]) in (norm(name), norm(title))]
    # "Somebody's Long Way Home" is a file called "Long Way Home"
    if not same and len(norm(name)) > 8:
        same = [show for show in known if norm(show["name"]).endswith(norm(name))][:1]
        for show in known[:2] if not same else []:  # or it has another name in another country
            if norm(name) in [
                norm(each.get("name") or "")
                for each in _ask(TVMAZE + "/shows/%d/akas" % show["id"])
            ]:
                same = [show]
                break
    same.sort(
        key=lambda show: (
            bool(year) and str(show.get("premiered"))[:4] != year, not show.get("image")
        )
    )
    return same[0] if same else None


def _of_movie(title, year):
    if (title, year) not in _addresses:
        _wanted.pop((title, year), None)
        movies = (
            [(title, year)]
            + [movie for movie in list(_wanted) if movie not in _addresses][:_AT_ONCE - 1]
        )
        found = _look_up(movies)
        if len(_addresses) > 5000:
            _addresses.clear()
            _large.clear()
            _searches.clear()
        _addresses.update(found)
        for movie in movies:
            _wanted.pop(movie, None)
    if _addresses[title, year] is None and (title, year) not in _searches:
        found = _searched("movie", title, year)
        _searches[title, year] = True
        _addresses[title, year] = found
    return _addresses[title, year]


def _searched(kind, title, year):
    """The picture on a page that the search finds."""
    return next(
        filter(
            None,
            (
                _picture_of(page)
                for page in _same(
                    kind, title, year, prop="pageimages|description", piprop="thumbnail|original",
                    pithumbsize="250", pilicense="any"
                )
            ),
        ),
        None,
    )


def _same(kind, title, year, **wanted):
    """File names lose the signs of a title: "Carry On" is "Carry-On" there. So the search is asked,
    and only a page with the same letters counts.
    """
    answer = _question(
        action="query",
        format="json",
        generator="search",
        gsrsearch="%s %s %s" % (title, year, "television series" if kind == "tv" else "film"),
        gsrlimit="5",
        **wanted
    )
    pages = sorted(
        (answer.get("query") or {}).get("pages", {}).values(), key=lambda page: page.get("index", 0)
    )
    same = [
        page
        for page in pages
        if norm(re.sub(r"\s*\([^)]*\)$", "", page["title"])) == norm(title)
        and _is_about(page, _SHOW if kind == "tv" else _FILM, year)
    ]
    # a file often adds the second half of a name: then the film must be of exactly that year
    if not same and kind == "movie" and year:
        same = [
            page
            for page in pages
            if len(norm(page["title"])) > 11
            and norm(title).startswith(norm(re.sub(r"\s*\([^)]*\)$", "", page["title"])))
            and _is_about(page, _FILM, year)
            and year in page["title"] + (page.get("description") or "")
        ]
    return same


def _look_up(movies):
    """{movie: the address of its poster, or None}, with one question. The page of a film is "Name
    (1982 film)", "Name (film)" or "Name".
    """
    names = {
        movie: [
            each % movie[0].replace("|", " ")
            for each in (["%%s (%s film)" % movie[1]] if movie[1] else []) + ["%s (film)", "%s"]
        ]
        for movie in movies
    }
    answer = _question(
        action="query", format="json", redirects="1", prop="pageimages|description|extracts",
        exintro="1", explaintext="1", exsentences="2", exlimit="20", piprop="thumbnail|original",
        pithumbsize="250", pilicense="any", pilimit="50",
        titles="|".join(name for each in names.values() for name in each)
    )["query"]
    leads = {
        step["from"]: step["to"]
        for step in answer.get("normalized", []) + answer.get("redirects", [])
    }
    pages = {page["title"]: page for page in answer["pages"].values()}
    if len(_stories) > 5000:
        _stories.clear()
    for movie, each in names.items():
        page = next(filter(None, (_page_of(pages, leads, name, movie[1]) for name in each)), None)
        # a long answer leaves some out. Those are asked for again when somebody wants them
        if page is None or page.get("extract"):
            _stories[movie] = _told(page)
    return {
        movie: next(filter(None, (_poster_of(pages, leads, name, movie[1]) for name in each)), None)
        for movie, each in names.items()
    }


def _poster_of(pages, leads, name, year):
    return _picture_of(_page_of(pages, leads, name, year))


def _picture_of(page):
    if not page or not page.get("thumbnail"):
        return None
    small, whole = page["thumbnail"]["source"], page.get("original") or {}
    if whole.get("source"):  # most posters are small there, and then the whole one is the best
        _large[small] = (
            whole["source"]
            if (whole.get("width") or 0) <= 600
            else small.replace("/250px-", "/500px-")
        )
    return small


def story(title, year=""):
    """{"story", "from", "genres", "episodes"} of a movie: the first two sentences of its page. None
    if there is none.
    """
    names = [
        each % title.replace("|", " ")
        for each in (["%%s (%s film)" % year] if year else []) + ["%s (film)", "%s"]
    ]
    with _one["movie"]:
        if (title, year) in _stories:
            return _stories[title, year]
        answer = _question(
            action="query", format="json", redirects="1", prop="extracts|description", exintro="1",
            explaintext="1", exsentences="2", titles="|".join(names)
        )["query"]
    leads = {
        step["from"]: step["to"]
        for step in answer.get("normalized", []) + answer.get("redirects", [])
    }
    pages = {page["title"]: page for page in answer["pages"].values()}
    page = next(filter(None, (_page_of(pages, leads, name, year) for name in names)), None)
    if not page:
        with _one["movie"]:
            page = next(
                (
                    each
                    for each in _same(
                        "movie", title, year, prop="extracts|description", exintro="1",
                        explaintext="1", exsentences="2", exlimit="5"
                    )
                    if each.get("extract")
                ),
                None,
            )
    return _told(page)


def plain(story):
    """Without the brackets that say what the name is in another language: (Russian: ...)."""
    return re.sub(r"^(.{1,100}?) \((?:[A-Za-z]+ )?[A-Z][a-z]+: [^()]*\)", r"\1", story)


def _told(page):
    return (
        {
            "story": plain(re.sub(r"\s+", " ", page["extract"]).strip()),
            "from": "Wikipedia",
            "genres": [],
            "episodes": {},
        }
        if page and page.get("extract")
        else None
    )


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
    """Only if the page is about a film, and of the right year. A wrong poster is worse than none.
    """
    page = name
    for _ in range(3):
        page = leads.get(page, page)
    page = pages.get(page) or {}
    if "missing" in page:
        return None
    return page if _is_about(page, _FILM, year) else None


def _is_about(page, what, year):
    about = " ".join(
        re.findall(r"\(([^)]*)\)$", page.get("title", "")) + [page.get("description") or ""]
    )
    years = re.findall(r"\b(?:19|20)\d\d\b", about)
    return (
        bool(re.search(what, about))
        and (not year or not years or any(abs(int(each) - int(year)) < 2 for each in years))
    )
