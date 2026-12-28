"""Titles the user wants as soon as they can be downloaded. Only these are looked for without a
press on a button.
"""
import os
import threading
import time
import traceback
import uuid

from . import catalog, home, library, search, titles
from .names import QUALITIES, movie_key, norm, spaced
from .clouds import CLOUDS
from .net import Problem
from .state import config, lock, save_wishes, wishes

# A title waits quietly for its day. From then on it is looked for every hour, and less often when
# it takes long.
_HOUR, _DAY = 3600, 86400
# out for less than this -> the time between two looks. Later, once a day
_PACES = ((3 * _DAY, _HOUR), (14 * _DAY, 6 * _HOUR))
_TEST = float(os.environ.get("SCHEDULE_SECONDS", "0"))  # one short pace for everything
_AT_ONCE = 5  # new episodes of one show in one look
_LOOKS = 10  # chosen episodes that are searched one by one in one look
# how long an answer counts: found, not found, and a source was silent
_KEEP, _KEEP_NOTHING, _KEEP_SILENT = 6 * _HOUR, _HOUR, 120
_SOON = 600  # until the next look for the rest of them

_wake = threading.Event()
_asked = {}  # (what was asked, quality) -> (until when it counts, silent sources, what was found)
_removed = {}  # id -> a wish that was just taken off, so Undo can put it back as it was


def add(title, kind, year="", quality=None, to=None):
    """For a show this means every new episode from now on. `quality` and `to` are this title's own
    choices.
    """
    title, year = spaced(str(title or ""))[:200], str(year or "").strip()
    if len(norm(title)) < 2:
        raise Problem("Type a title first")
    if kind not in ("movie", "tv"):
        raise Problem("Choose movie or TV show")
    if year and not (year.isdigit() and len(year) == 4):
        raise Problem("A year has four digits")
    if not config["sources"]:
        raise Problem("Choose your sources in Settings first")
    with lock:
        if any(_same(wish, title, kind, year) and not wish.get("only") for wish in wishes.values()):
            raise Problem("Already scheduled")
        _save(dict(_wish(title, kind, year), **_choices(quality, to)))
    _wake.set()


def add_list(items):
    """A watchlist from Letterboxd or IMDb: every film on it that is not here yet nor scheduled.
    Shows are followed.
    """
    if not isinstance(items, list) or not items or len(items) > 2000:
        raise Problem("This file has no films in it")
    if not config["sources"]:
        raise Problem("Choose your sources in Settings first")
    added = had = 0
    with lock:
        for item in items:
            if not isinstance(item, dict):
                continue
            title, year = spaced(
                str(item.get("title") or "")
            )[:200], str(item.get("year") or "").strip()
            kind = "tv" if item.get("kind") == "tv" else "movie"
            if len(norm(title)) < 2 or year and not (year.isdigit() and len(year) == 4):
                continue
            here = (
                movie_key("%s (%s)" % (title, year) if year else title) in library.found["movies"]
                if kind == "movie"
                else norm(title) in library.found["shows"]
            )
            if here or any(_same(wish, title, kind, year) for wish in wishes.values()):
                had += 1
                continue
            _save(_wish(title, kind, year))
            added += 1
    _wake.set()
    return {"added": added, "had": had}


def _choices(quality, to):
    """The quality and the place a title downloads to. Empty means as in Settings, and this Mac or
    server.
    """
    if quality not in (None, "") and quality not in QUALITIES[:3]:
        raise Problem("Unknown quality")
    if to not in (None, "", "here") and (to not in CLOUDS or not config[to + "_key"]):
        raise Problem("Connect this cloud in Settings first")
    return {"quality": quality or "", "to": to if to in CLOUDS else ""}


def change(wish_id, quality=None, to=None):
    """Another quality or place for a title that is already on the list."""
    with lock:
        wish = wishes.get(str(wish_id))
        if not wish:
            raise Problem("This title is not on the list any more")
        _save(dict(wish, next=0, **_choices(quality, to)))
    _wake.set()


def add_episodes(title, episodes, better="", quality=None, to=None):
    """Chosen episodes of a show, each of them once. `better` is the quality the user has, and wants
    to replace.
    `quality` and `to` are the choices for these episodes, as for a title.
    """
    title, pairs, choices = str(title or ""), _pairs(episodes), _choices(quality, to)
    if not config["sources"]:
        raise Problem("Choose your sources in Settings first")
    with lock:
        wish = next(
            (
                wish
                for wish in wishes.values()
                if _same(wish, title, "tv", "", better) and wish.get("only")
            ),
            None,
        )
        if wish:
            pairs = sorted(pairs | {tuple(pair) for pair in wish["only"]})
            _save(
                dict(
                    wish, only=[list(pair) for pair in pairs], checked=0, next=0, date=0, pace=0,
                    **choices
                )
            )
        else:
            _save(
                dict(
                    _wish(title, "tv", "", better),
                    only=[list(pair) for pair in sorted(pairs)],
                    **choices
                )
            )
    _wake.set()


def add_better(keys):
    """Look for a better version of videos on the disk. The old ones stay until the user deletes
    them.
    """
    rows = [
        row
        for row in catalog.marked()
        if "local:" + row["file"] in (keys if isinstance(keys, list) else []) and row["low"]
    ]
    if not rows:
        raise Problem("Select something in low quality first")
    if not config["sources"]:
        raise Problem("Choose your sources in Settings first")
    shows = {}
    for row in rows:
        if row["kind"] == "tv":
            if row["season"] and row["episode"]:
                shows.setdefault((row["title"], row["quality"]), []).append(
                    [row["season"], row["episode"]]
                )
            continue
        with lock:
            if not any(
                _same(wish, row["title"], "movie", row["year"], row["quality"])
                for wish in wishes.values()
            ):
                _save(_wish(row["title"], "movie", row["year"], row["quality"]))
    for (title, quality), episodes in shows.items():
        add_episodes(title, episodes, quality)
    _wake.set()


def add_other(title, kind, year, episodes, tried):
    """Look for another version of something faulty. `tried` holds the downloads that were. True if
    it is looked for now.
    """
    if kind == "tv" and not episodes:
        return False
    wish = dict(_wish(title, kind, year if kind == "movie" else ""), tried=list(tried))
    if episodes:
        wish["only"] = sorted([list(pair) for pair in _pairs(episodes)])
    with lock:
        _save(wish)
    _wake.set()
    return True


def _pairs(episodes):
    try:
        pairs = {(int(season), int(number)) for season, number in episodes}
    except (TypeError, ValueError):
        pairs = set()
    if (
        not pairs
        or len(pairs) > 500
        or any(not (0 < season < 100 and 0 < number < 1000) for season, number in pairs)
    ):
        raise Problem("Choose an episode first")
    return pairs


def _wish(title, kind, year, better=""):
    return {
        "id": uuid.uuid4().hex,
        "title": title,
        "kind": kind,
        "year": year,
        "created": time.time(),
        "checked": 0,
        "last": None,
        "problem": "",
        "better": better,
    }


def _same(wish, title, kind, year, better=""):
    return (norm(wish["title"]), wish["kind"], wish["year"], wish.get("better", "")) == (
        norm(title), kind, year, better
    )


def _save(wish):
    before = wishes.get(wish["id"])
    wishes[wish["id"]] = wish
    try:
        save_wishes()
    except Problem:
        if before:
            wishes[wish["id"]] = before
        else:
            del wishes[wish["id"]]
        raise


def remove(wish_id):
    with lock:
        wish = wishes.pop(str(wish_id), None)
        if wish:
            save_wishes()
            _removed[wish["id"]] = wish
            while len(_removed) > 20:
                del _removed[next(iter(_removed))]


def restore(wish_id):
    """Undo: the title is back with everything it knew."""
    with lock:
        wish = _removed.pop(str(wish_id), None)
        if not wish:
            raise Problem("This title cannot be put back any more")
        if not any(
            _same(other, wish["title"], wish["kind"], wish["year"], wish.get("better", ""))
            and bool(other.get("only")) == bool(wish.get("only"))
            for other in wishes.values()
        ):
            _save(wish)
    _wake.set()


def for_page():
    with lock:
        return [
            dict(
                {
                    name: wish[name]
                    for name in ("id", "title", "kind", "year", "checked", "last", "problem")
                },
                only=wish.get("only", []),
                better=wish.get("better", ""),
                other=bool(wish.get("tried")),
                quality=wish.get("quality", ""),
                to=wish.get("to", ""),
                date=wish.get("date", 0),
                pace=wish.get("pace", 0),
            )
            for wish in sorted(wishes.values(), key=lambda wish: wish["title"].lower())
        ]


# ---------- the worker ----------
def worker():
    while True:
        try:
            _look()
        except Exception:
            traceback.print_exc()
        _wake.wait(min(30, _TEST or 30))
        _wake.clear()


def _look():
    for wish in list(wishes.values()):
        if not config["home_on"] or not config["sources"] or library.problem():
            return
        if wish["checked"] and time.time() < wish.get("next", wish["checked"] + _HOUR):
            continue
        problem, only = "", wish.get("only")
        # still waiting for its day, which may have moved
        if wish["checked"] and wish.get("date", 0) > time.time():
            plan = _plan(wish)
            if plan["date"] > time.time():
                _remember(wish, plan)
                continue
        try:
            got = _movie(wish) if wish["kind"] == "movie" else _some(wish) if only else _show(wish)
        except Problem as error:
            got, problem = False, str(error)
        plan = {} if got else _plan(wish)
        if wish.pop("more", False):
            plan["next"] = min(plan["next"], time.time() + (_TEST or _SOON)) if plan else 0
        _remember(wish, dict(plan, checked=time.time(), problem=problem), got)


def _remember(wish, new, got=False):
    with lock:
        if wishes.get(wish["id"]) is not wish:
            return  # removed or changed in the meantime
        wish.update(new)
        if got:
            del wishes[wish["id"]]
        save_wishes()


def _plan(wish):
    """{date, pace, next}: the day it comes (0 if nobody knows), the time between two looks once it
    is out, and the next look.
    """
    now = time.time()
    try:
        date = _date(wish)
    except Problem:  # no connection: what was known still counts
        date = wish.get("date", 0)
    # the day may move, so it is asked again every day. That is one small question, not a search
    if date > now:
        return {"date": date, "pace": 0, "next": min(date, now + (_TEST or _DAY))}
    # the user wants exactly this, so it starts with quick looks
    asked = wish.get("only") or wish.get("tried") or date and wish["kind"] == "movie"
    since = max(date, wish["created"]) if asked else date
    pace = next((pace for age, pace in _PACES if since and now - since < age), _DAY)
    return {"date": date, "pace": pace, "next": now + (_TEST or pace)}


def _date(wish):
    """When the thing that is waited for comes out, or came out."""
    if wish.get("better"):
        return 0
    if wish["kind"] == "movie":
        return titles.film(wish["title"], wish["year"]).get("date", 0)
    try:
        show = titles.show(wish["title"])
    except Problem as error:
        if error.temporary:
            raise
        return 0  # TVmaze does not know it
    dates = {
        (season["season"], episode["episode"]): episode["date"]
        for season in show["seasons"]
        for episode in season["episodes"]
    }
    if wish.get("only"):
        known = [dates.get(tuple(pair), 0) for pair in wish["only"]]
        out = [date for date in known if 0 < date <= time.time()]
        return max(out) if out else 0 if 0 in known else min(known)
    last = tuple(wish["last"] or (0, 0))
    after = [
        date
        for pair, date in dates.items()
        if date and (pair > last if last[1] else pair[0] > last[0])
    ]
    out, coming = max((date for date in after if date <= time.time()), default=0), min(
        (date for date in after if date > time.time()), default=0
    )
    # What came while it was followed is wanted first. An old gap from before may not hide the day
    # of the next one.
    return out if out > min(wish["created"], time.time() - _PACES[-1][0]) or not coming else coming


def _movie(wish):
    """True once its download has started."""
    for title in search.find(" ".join(filter(None, (wish["title"], wish["year"])))):
        if title["kind"] == "movie" and _is(title, wish) and _right_year(title["year"], wish):
            best = _good(
                title["parts"][0]["versions"],
                wish.get("better"),
                wish.get("tried"),
                wish.get("quality"),
            )
            if best:
                return _download(best, wish.get("tried"), wish.get("to"))
    return False


def _right_year(year, wish):
    """Without a year the user means the new film, not an old one with the same name."""
    if wish["year"] or not year or wish.get("better"):
        return year == wish["year"]
    return int(year) >= time.localtime(wish["created"]).tm_year - 1


def _some(wish):
    """Download the chosen episodes. True once every one of them has started."""
    better, tried = wish.get("better"), 0
    owned = {season for show, season, _ in library.found["episodes"] if show == norm(wish["title"])}
    # one search often finds most of a season
    for season in sorted({season for season, _ in wish["only"]}):
        parts = _parts(wish, "%s S%02d" % (wish["title"], season))
        whole = next(
            (
                part
                for part in parts
                if part["season"] == season and not part["episode"] and part["until"] == season
            ),
            None,
        )
        wanted = [number for each, number in wish["only"] if each == season]
        best = (
            _good(whole["versions"], tried=wish.get("tried"), quality=wish.get("quality"))
            if whole and (season not in owned or wish.get("tried")) and len(wanted) > 2
            else None
        )
        if best:
            _download(best, wish.get("tried"), wish.get("to"))
            _got(wish, {(season, number) for number in wanted})
            continue
        for number in wanted:
            _take(wish, parts, season, number, better)
    for season, number in list(wish["only"])[:_LOOKS]:
        tried += 1
        if not _take(
            wish,
            _parts(wish, "%s S%02dE%02d" % (wish["title"], season, number)),
            season,
            number,
            better,
        ):
            with lock:  # to the end of the line, so the others get their turn
                wish["only"].append(wish["only"].pop(wish["only"].index([season, number])))
    wish["more"] = len(wish["only"]) > tried
    return not wish["only"]


def looked_for(title):
    """The episodes of a show that are scheduled one by one: {(season, number)}"""
    return {
        tuple(pair)
        for wish in list(wishes.values())
        if _same(wish, title, "tv", "")
        for pair in wish.get("only") or []
    }


def offers_for(title, gap, looks=_LOOKS):
    """What can be downloaded now for the missing part of one season: one line for all of it, or one
    for each episode.

    `gap` is {"season", "episodes", "whole"}. A line without a version was not found; "silent" names
    the sources that did not answer.
    At most `looks` episodes are searched one by one. A line with "later" was not looked for yet.
    """
    season, episodes = gap["season"], gap["episodes"]

    def pack(parts):
        return _best(
            next(
                (
                    part
                    for part in parts
                    if part["season"] == season and not part["episode"] and part["until"] == season
                ),
                None,
            )
        )

    def enough(parts):
        return (
            gap["whole"] and pack(parts)
            or all(_best(_part_of(parts, season, number)) for number in episodes)
        )

    parts, silent, _ = _known_parts(title, "%s S%02d" % (title, season), enough)
    if gap["whole"] and pack(parts):
        return [{"season": season, "episodes": episodes, "whole": True, "version": pack(parts)}]
    lines = []
    for number in episodes:
        line = {
            "season": season,
            "episodes": [number],
            "whole": False,
            "version": _best(_part_of(parts, season, number)),
        }
        lines.append(line)
        if line["version"]:
            continue
        query = "%s S%02dE%02d" % (title, season, number)
        # nobody answers, so asking for each episode is of no use
        if len(silent) >= len(config["sources"]):
            line["silent"] = silent
            continue
        if looks <= 0 and not _is_kept(query):
            line["later"] = True
            continue
        alone, quiet, asked = _known_parts(
            title, query, lambda parts: _best(_part_of(parts, season, number))
        )
        looks -= asked
        line.update(
            version=_best(_part_of(alone, season, number)), silent=sorted({*silent, *quiet})
        )
    return lines


def _is_kept(query):
    """Whether this was asked a short while ago, and its results can still be downloaded."""
    until, _, parts = _asked.get((query, config["quality"]), (0, [], []))
    return (
        time.time() < until
        and all(
            search.identity(version["id"]) is not None
            for part in parts
            for version in part["versions"]
        )
    )


def _known_parts(title, query, enough):
    """(parts, silent sources, whether the sources were asked). An answer is remembered, so an
    episode that arrives does not start every search again.
    """
    key = query, config["quality"]
    if _is_kept(query):
        _, silent, parts = _asked[key]
        return parts, silent, False
    wish = {"title": title, "year": ""}
    titles, silent = search.look(query, lambda titles: enough(_parts_in(titles, wish)))
    parts = _parts_in(titles, wish)
    _asked[key] = (
        time.time() + (_KEEP if enough(parts) else _KEEP_SILENT if silent else _KEEP_NOTHING),
        silent,
        parts,
    )
    while len(_asked) > 500:
        _asked.pop(next(iter(_asked)), None)
    return parts, silent, True


def _part_of(parts, season, number):
    return next(
        (part for part in parts if (part["season"], part["episode"]) == (season, number)), None
    )


def _best(part):
    """The version close to the preferred quality, or else the first that is no recording from a
    cinema.
    """
    versions = part["versions"] if part else []
    return _good(versions) or next((version for version in versions if not version["filmed"]), None)


def _parts(wish, query):
    return _parts_in(search.find(query), wish)


def _parts_in(titles, wish):
    return [
        part
        for title in titles
        if title["kind"] == "tv" and _is(title, wish)
        for part in title["parts"]
    ]


def _take(wish, parts, season, number, better):
    """True if this episode needs no more looking."""
    for part in parts:
        if (part["season"], part["episode"]) == (season, number):
            best = _good(part["versions"], better, wish.get("tried"), wish.get("quality"))
            if (
                part["have"] and not better and not wish.get("tried")
                or best and _download(best, wish.get("tried"), wish.get("to"))
            ):
                _got(wish, {(season, number)})
                return True
    return False


def _got(wish, pairs):
    with lock:
        wish["only"] = [pair for pair in wish["only"] if tuple(pair) not in pairs]
        if wishes.get(wish["id"]) is wish:
            save_wishes()


def _show(wish):
    """Download what comes after the last episode. Always False, because a show stays on the list.
    """
    if wish["last"] is None:
        _note(wish, _newest(wish))
    for _ in range(_AT_ONCE):
        season, number = wish["last"]
        # number 0: that season is complete
        following = [(season, number + 1)] * bool(number) + [(season + 1, 1)]
        if not any(_episode(wish, *each) for each in following):
            break
    return False


def _newest(wish):
    """Where "new" begins: after the newest episode there is, or after the user's own if it is of
    the same season.

    A season that is offered as a whole is over, so "new" begins with the next one.
    """
    parts = [
        part
        for title in search.find(wish["title"])
        if title["kind"] == "tv" and _is(title, wish)
        for part in title["parts"]
    ]
    whole = max((part["until"] for part in parts if not part["episode"]), default=0)
    online = (
        [
            (part["season"], part["episode"])
            for part in parts
            if part["episode"] and part["season"] > whole
        ]
        + [(whole, 0)]
    )
    mine = [
        (season, number)
        for show, season, number in library.found["episodes"]
        if show == norm(wish["title"])
    ]
    newest = max(online)
    return max(mine) if mine and max(mine)[0] >= newest[0] else newest


def _episode(wish, season, number):
    for title in search.find("%s S%02dE%02d" % (wish["title"], season, number)):
        for part in title["parts"] if title["kind"] == "tv" and _is(title, wish) else ():
            if (part["season"], part["episode"]) == (season, number):
                best = (
                    None if part["have"] else _good(part["versions"], quality=wish.get("quality"))
                )
                if part["have"] or best and _download(best, to=wish.get("to")):
                    _note(wish, (season, number))
                    return True
    return False


def _note(wish, last):
    with lock:
        wish["last"] = list(last)
        if wish["id"] in wishes:
            save_wishes()


def _is(title, wish):
    return norm(wish["title"]) in (norm(title["title"]), norm(title["title"]) + title["year"])


def _good(versions, better="", tried=(), quality=None):
    """A proper copy close to the preferred quality, sharper than `better`, and not one that was
    `tried`. Else it is worth waiting.

    A title may have its own quality; else the one in Settings counts.
    """
    wanted = QUALITIES.index(quality if quality in QUALITIES else config["quality"])
    limit = QUALITIES.index(better) if better else len(QUALITIES)
    return next(
        (
            version
            for version in versions
            if not version["filmed"]
            and version["quality"] in QUALITIES
            and not (tried and search.identity(version["id"]) in tried)
            and abs(QUALITIES.index(version["quality"]) - wanted) < 2
            and QUALITIES.index(version["quality"]) < limit
        ),
        None,
    )


def _download(version, tried=(), to=None):
    """To this Mac or server, or to a cloud the user chose for this title."""
    link, kind = search.link(version["id"])
    if to in CLOUDS:
        CLOUDS[to].add(link)
        return True
    try:
        home.add(link, kind, tried or ())
    except home.Already:  # it is on its way
        pass
    return True
