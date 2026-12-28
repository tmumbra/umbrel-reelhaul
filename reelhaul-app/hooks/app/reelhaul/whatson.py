"""Anything good on? What is new, what everybody is watching and what each service has, as posters.

The lists come from TMDB with the user's own free key, and tonight's episodes from TVMaze. Without a
key, what people read about on Wikipedia stands in. They are fetched when somebody opens the page
and the last ones are a day old. Nothing about the user is sent: no name, no list of films.
"""
import hashlib
import json
import os
import re
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from . import catalog, posters, stage
from .names import norm
from .net import NO_ANSWER, USER_AGENT, Problem, need_https, open_file, open_keyed
from .state import STATE_DIR, config, load, lock, save, save_config

TMDB = os.environ.get("TMDB_API", "https://api.themoviedb.org/3")
PICTURES = os.environ.get("TMDB_PICTURES", "https://image.tmdb.org/t/p/")
TVMAZE = os.environ.get("TVMAZE_API", "https://api.tvmaze.com")
READ = os.environ.get(
    "PAGEVIEWS_API",
    "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/",
)
FILE, NEVER, FOLDER = "whatson.json", "never.json", os.path.join(STATE_DIR, "whatson")
SERVICES = {"Netflix": "8", "HBO Max": "1899|384", "Prime Video": "9|119", "Apple TV": "350"}
_DAY = 20 * 3600
_MOST_PICTURES = 1200
_SIZES = {"poster": "w342", "wide": "w1280"}
_READ_NAME = re.compile(r"^(.+)_\((?:(\d{4})_)?(?:[A-Z][a-z]+_)?(film|TV_series|miniseries)\)$")
_state = {"when": 0, "tried": 0, "key": "", "region": "", "lists": {}}
_looking = threading.Lock()
_more = {}  # number -> what one page of a film says


# ---------- asking ----------
def _ask(path, key=None, **wanted):
    """TMDB knows two kinds of keys: a short one goes into the address, a long one into the header.
    """
    key = key or config["tmdb_key"]
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if len(key) > 40:
        headers["Authorization"] = "Bearer " + key
    else:
        wanted["api_key"] = key
    need_https(TMDB)
    request = urllib.request.Request(
        TMDB + path + "?" + urllib.parse.urlencode(wanted), headers=headers
    )
    try:
        with open_keyed(request, 20) as answer:
            return json.loads(answer.read(4 << 20))
    except urllib.error.HTTPError as error:
        # the address holds the key
        said = "TMDB answered with error %d" % error.code
        if error.code == 401:
            said = "TMDB did not accept the key"
        raise Problem(said, error.code) from None
    except (*NO_ANSWER, ValueError):
        raise Problem("TMDB does not answer. Try again in a minute", temporary=True) from None


def _open(address):
    with open_file(address) as answer:
        return json.loads(answer.read(16 << 20))


def connect(body):
    """Try the key, and keep it only when it works. The country says which films the services have
    there.
    """
    key, region = re.sub(r"\s+", "", str(body.get("key") or "")), str(
        body.get("region") or ""
    ).upper()
    if not re.fullmatch(r"[A-Za-z0-9._-]{20,600}", key):
        raise Problem("Paste the whole key first")
    _ask("/configuration", key)
    _keep(tmdb_key=key, region=region if re.fullmatch(r"[A-Z]{2}", region) else "US")
    look(True)


def disconnect():
    _keep(tmdb_key="")
    look(True)


def _keep(**new):
    with lock:
        before = {name: config[name] for name in new}
        config.update(new)
        try:
            save_config()
        except Problem:
            config.update(before)
            raise


# ---------- the lists ----------
def _film(row, kind=""):
    kind = "tv" if (kind or row.get("media_type")) == "tv" else "movie"
    title, date = (
        row.get("title") or row.get("name") or "",
        row.get("release_date") or row.get("first_air_date") or "",
    )
    if not title or row.get("adult") or row.get("media_type") == "person":
        return None
    return {
        "id": "%s:%s" % (kind, row.get("id")),
        "kind": kind,
        "title": title,
        "year": date[:4],
        "about": date[:4],
        "story": str(row.get("overview") or "")[:900],
        "poster": row.get("poster_path") or "",
        "wide": row.get("backdrop_path") or "",
        "rating": round(float(row.get("vote_average") or 0), 1),
        "loved": row.get("popularity") or 0,
    }


def _films(path, kind="", pages=1, **wanted):
    found = []
    for page in range(1, pages + 1):
        found += [_film(row, kind) for row in _ask(path, page=page, **wanted)["results"]]
    return [film for film in found if film and film["poster"]]


def _of_service(number):
    """The most popular films and shows of one service, both in one list."""
    asked = dict(
        with_watch_providers=number,
        watch_region=config["region"] or "US",
        with_watch_monetization_types="flatrate",
        sort_by="popularity.desc",
    )
    both = _films("/discover/movie", "movie", **asked) + _films("/discover/tv", "tv", **asked)
    return sorted(both, key=lambda film: -film["loved"])


def _tonight():
    """New episodes of today, the best known shows first."""
    today, found = time.strftime("%Y-%m-%d"), {}
    for path in (
        "/schedule/web?date=" + today,
        "/schedule?country=%s&date=%s" % (config["region"] or "US", today),
    ):
        for row in _open(TVMAZE + path):
            show = (row.get("_embedded") or {}).get("show") or row.get("show") or {}
            if (
                not show.get("name")
                or not row.get("season")
                or not row.get("number")
                or show.get("type") not in ("Scripted", "Animation", "Documentary")
                or show.get("language") != "English"
                or row["season"] > 99
                or "Children" in (show.get("genres") or [])
                or show.get("id") in found
            ):
                continue
            picture = (show.get("image") or {}).get("medium") or ""
            found[show["id"]] = {
                "id": "maze:%s" % show["id"],
                "kind": "tv",
                "title": show["name"],
                "year": str(show.get("premiered") or "")[:4],
                "about": "Season %d, episode %d" % (row["season"], row["number"]),
                "story": re.sub(r"<[^>]+>", "", show.get("summary") or "")[:900],
                "poster": picture.replace("http://", "https://"),
                "wide": "",
                "rating": (show.get("rating") or {}).get("average") or 0,
                "loved": show.get("weight") or 0,
            }
    found = sorted(found.values(), key=lambda film: -film["loved"])
    if config["tmdb_key"] and len(found) < 21:  # some of them will be in another row, or seen
        found += [
            dict(film, about="New episode tonight")
            for film in _films("/tv/airing_today", "tv", with_original_language="en")
        ]
    return found


def _read_about():
    """Films and shows that people read about yesterday or the day before."""
    for days in (1, 2):
        try:
            items = _open(
                READ + time.strftime("%Y/%m/%d", time.gmtime(time.time() - days * 86400))
            )["items"][0]["articles"]
        except (*NO_ANSWER, ValueError, LookupError, Problem):
            continue
        found = []
        for item in items:
            name = _READ_NAME.match(item["article"])
            if name and len(name[1]) > 1:
                kind = "movie" if name[3] == "film" else "tv"
                found.append(
                    {
                        "id": "read:" + item["article"],
                        "kind": kind,
                        "title": name[1].replace("_", " "),
                        "year": name[2] or "",
                        "about": name[2] or ("Film" if kind == "movie" else "TV show"),
                        "story": "",
                        "poster": "",
                        "wide": "",
                        "rating": 0,
                        "loved": item.get("views") or 0,
                    }
                )
        if found:
            return found
    return []


def _fetch():
    region = config["region"] or "US"
    wanted = {"tonight": _tonight}
    if config["tmdb_key"]:
        wanted.update(
            {
                "new": lambda: _films("/movie/now_playing", "movie", 2, region=region),
                "everybody": lambda: _films("/trending/all/week", pages=2),
                "good": lambda: _films(
                    "/discover/movie",
                    "movie",
                    3,
                    sort_by="vote_average.desc",
                    **{"vote_count.gte": 6000, "primary_release_date.gte": "2005-01-01"}
                ) + _films("/discover/tv", "tv", 1, sort_by="vote_average.desc", **{
                    "vote_count.gte": 3000
                }),
                "old": lambda: _films(
                    "/discover/movie",
                    "movie",
                    3,
                    sort_by="vote_average.desc",
                    **{"vote_count.gte": 2500, "primary_release_date.lte": "1989-12-31"}
                ),
            }
        )
        wanted.update(
            {
                "on " + name: lambda number=number: _of_service(number)
                for name, number in SERVICES.items()
            }
        )
    else:
        wanted["everybody"] = _read_about
    def one(get):
        try:
            return get()
        except (*NO_ANSWER, ValueError, LookupError, TypeError, Problem):
            return None
    with ThreadPoolExecutor(3) as pool:
        return dict(zip(wanted, pool.map(one, wanted.values())))


def look(now=False):
    """New lists when the old ones are a day old. A list that did not come keeps its last one."""
    with _looking:
        if not _state["when"]:
            _state.update(load(FILE))
        same = _state["key"] == _sign() and _state["region"] == config["region"]
        if (
            not now
            and same
            and (time.time() - _state["when"] < _DAY or time.time() - _state["tried"] < 600)
        ):
            return
        found, old = _fetch(), _state["lists"] if same else {}
        lists = {
            name: rows if rows is not None else old.get(name, []) for name, rows in found.items()
        }
        good = any(rows for rows in found.values())
        with lock:
            _state.update(
                lists=lists,
                tried=time.time(),
                when=time.time() if good else _state["when"],
                key=_sign(),
                region=config["region"],
            )
            save(FILE, _state)


def _sign():
    """Whether the lists belong to this key, without keeping the key a second time."""
    return (
        hashlib.sha256(config["tmdb_key"].encode()).hexdigest()[:12] if config["tmdb_key"] else ""
    )


def _look_quietly():
    try:
        look()
    except Exception:  # an extra may never stop the app
        traceback.print_exc()


# ---------- the page ----------
def for_page():
    """Every row, without what the user never wants to see and without what somebody has seen
    already. No title is in two rows.
    """
    if not _state["when"]:
        with lock:
            _state.update(load(FILE))
    if not _state["lists"]:
        look()
    elif time.time() - _state["when"] > _DAY or _state["key"] != _sign():
        # the old lists show in the meantime
        threading.Thread(target=_look_quietly, daemon=True).start()
    have, never, taken = _have(), set(_never()), set()
    turn = int(time.time() / 86400)
    # the numbers of a service are its own top list, so these are chosen first and are in no other
    # row
    services = {
        name: [
            _shown(film, have)
            for film in _state["lists"].get("on " + name, [])
            if _id(film) not in never
        ][:7]
        for name in SERVICES
        if _state["lists"].get("on " + name)
    }
    taken.update(_id(film) for films in services.values() for film in films)
    def row(name, most=7, mix=False):
        films = list(
            {
                _id(film): film
                for film in reversed(_state["lists"].get(name, []))
                if _id(film) not in never
                and _id(film) not in taken
                and have.get(_id(film)) != "seen"
            }.values()
        )[::-1]
        if mix and len(films) > most:  # every day other ones
            start = turn * most % len(films)
            films = (films[start:] + films[:start])
        films = films[:most]
        taken.update(map(_id, films))
        return [_shown(film, have) for film in films]
    new = row("new", 8)
    pick = max(
        (film for film in new if not film["have"] and film["wide"]),
        key=lambda film: film["rating"],
        default=None,
    )
    rows = {"new": [film for film in new if film is not pick][:7]}
    rows.update(
        everybody=row("everybody"),
        good=row("good", mix=True),
        tonight=row("tonight"),
        old=row("old", mix=True),
    )
    return {
        "key": bool(config["tmdb_key"]),
        "when": _state["when"],
        "pick": pick,
        "rows": rows,
        "services": services,
    }


def _id(film):
    return (
        "%s:%s:%s"
        % (film["kind"], norm(film["title"]), film["year"] if film["kind"] == "movie" else "")
    )


def _have():
    """{the title: "seen" or "here"}. A film may be dated a year earlier or later elsewhere."""
    places, found = load("watching.json"), {}
    seen, half = places.get("_seen", {}), {key for key in places if not key.startswith("_")}
    for row in catalog.at_home():
        if row["kind"] not in ("movie", "tv") or row.get("extra"):
            continue
        years = (
            [str(int(row["year"]) + step) for step in (-1, 1, 0)]
            if row["kind"] == "movie" and str(row.get("year") or "").isdigit()
            else [""]
        )
        key = "local:" + row["file"]
        for year in years:
            found.setdefault(
                "%s:%s:%s" % (row["kind"], norm(row["title"]), year),
                "seen" if row["kind"] == "movie" and key in seen and key not in half else "here",
            )
    return found


def _shown(film, have):
    return dict(
        {key: film[key] for key in ("id", "kind", "title", "year", "about", "story", "rating")},
        poster=bool(film["poster"]),
        wide=bool(film["wide"]),
        have=_id(film) in have,
    )


def _find(number):
    if number in _more:
        return _more[number]
    return next(
        (film for films in _state["lists"].values() for film in films if film["id"] == number), None
    )


def about(number):
    """The page of one title: how long, which kinds, and what is like it."""
    film = _find(str(number))
    if not film:
        raise Problem("That one left the list. Look for it by name")
    told = {
        "genres": film.get("genres", []),
        "minutes": film.get("minutes", 0),
        "story": film["story"],
        "like": [],
    }
    kind, _, own = film["id"].partition(":")
    if kind in ("movie", "tv") and config["tmdb_key"]:
        try:
            more = _ask("/%s/%s" % (kind, own), append_to_response="recommendations")
            told.update(
                genres=[genre["name"] for genre in more.get("genres", [])][:3],
                minutes=more.get("runtime") or 0,
                story=more.get("overview") or film["story"],
            )
            like = [
                each
                for each in (
                    _film(row, kind)
                    for row in (more.get("recommendations") or {}).get("results", [])
                )
                if each and each["poster"]
            ]
            with lock:
                _more.update({each["id"]: each for each in like[:14]})
                while len(_more) > 600:
                    del _more[next(iter(_more))]
            never, have = set(_never()), _have()
            told["like"] = [
                _shown(each, have)
                for each in like
                if _id(each) not in never and _id(each) != _id(film)
            ][:7]
        except Problem:
            pass  # the story is there already
    elif not told["story"]:
        try:
            told["story"] = (
                (
                    posters.story(film["title"], film["year"])
                    if film["kind"] == "movie"
                    else stage._show(film["title"])
                )
                or {}
            ).get("story", "")
        except (*NO_ANSWER, ValueError, LookupError, Problem):
            pass  # a page without a story is still a page
    return dict(_shown(film, _have()), **told)


def named(text):
    """What is called like this: for whoever types a name."""
    text = " ".join(str(text or "").split())[:100]
    if not config["tmdb_key"] or len(norm(text)) < 2:
        return []
    films = [film for film in _films("/search/multi", query=text, include_adult="false")][:8]
    with lock:
        _more.update({film["id"]: film for film in films})
    have = _have()
    return [_shown(film, have) for film in films]


# ---------- not for me ----------
def _never():
    known = load(NEVER)
    return known.get("list", [])


def never(number, on):
    film = _find(str(number))
    if not film or on not in (True, False):
        raise Problem("That one left the list")
    with lock:
        save(
            NEVER,
            {
                "list": ([_id(film)] if on else [])
                + [each for each in _never() if each != _id(film)][:1999]
            },
        )


# ---------- pictures ----------
def picture(number, what):
    """(bytes, kind) of a poster. The page itself never talks to another site, so nobody else sees
    who looks at what.
    """
    film = _find(str(number or ""))
    if not film or what not in _SIZES:
        return None
    path = film["poster" if what == "poster" else "wide"]
    if not path:
        return posters.get(film["kind"], film["title"], film["year"]) if what == "poster" else None
    if path.startswith("/") and re.fullmatch(r"/[\w.-]+", path):
        address = PICTURES + _SIZES[what] + path
    elif urllib.parse.urlparse(path).hostname == "static.tvmaze.com":
        address = path
    else:
        return None
    kept = os.path.join(FOLDER, hashlib.sha256(address.encode()).hexdigest()[:24] + ".jpg")
    try:
        with open(kept, "rb") as f:
            return f.read(), "image/jpeg"
    except OSError:  # not kept yet
        pass
    try:
        with open_file(address) as answer:
            data = answer.read(3 << 20)
    except (*NO_ANSWER, Problem):
        return None
    if data[:3] != b"\xff\xd8\xff":
        return None
    os.makedirs(FOLDER, exist_ok=True)
    with open(kept + ".new", "wb") as f:
        f.write(data)
    os.replace(kept + ".new", kept)
    _tidy()
    return data, "image/jpeg"


def _tidy():
    names = [os.path.join(FOLDER, name) for name in os.listdir(FOLDER) if name.endswith(".jpg")]
    if len(names) > _MOST_PICTURES:
        for name in sorted(names, key=os.path.getmtime)[:len(names) - _MOST_PICTURES * 3 // 4]:
            os.remove(name)
