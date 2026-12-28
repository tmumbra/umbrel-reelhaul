"""Works out what a video is: a movie, an episode, or an extra that belongs to one of them.

It reads the file name, every folder around it, and what the neighbours are. It never moves or
renames anything.
"""
import re
from collections import Counter

from .names import (
    QUALITY, episode, episode_only, movie_name, norm, season_of, show_name, spaced, stem
)

_EXTRAS_FOLDER = re.compile(
    r"(?i)^(?:featurettes?|extras?|bonus(?: (?:disc|dis[ck]s?|features?|material))?|specials? "
    r"features?"
    r"|behind the scenes|deleted scenes|interviews?|trailers?|shorts|scenes|bloopers)(?: \d+)?$"
)
_EXTRA_NAME = re.compile(
    r"(?i)\b(?:gag reels?|bloopers?|deleted (?:and extended )?scenes?|behind the scenes"
    r"|featurettes?"
    r"|(?:theatrical|official|teaser|movie)[ -]trailer|trailer$|making of|interviews? with|music "
    r"video|menu art)\b"
)
_TV_FOLDER = re.compile(r"(?i)^(?:tv|tv ?shows?|shows|(?:tv )?series|television)$")
_MOVIE_FOLDER = re.compile(r"(?i)^(?:movies?|films?|filmes|peliculas|cinema)$")
_SEASON_FOLDER = re.compile(r"(?i)^(?:s|seasons? ?)(\d{1,2})$")
_SEASON_MARK = re.compile(r"(?i)(?:^|[ (\[-])(?:s\d{1,2}|seasons? \d{1,2})(?![\da-z])")
_WHOLE_SHOW = re.compile(r"(?i)\b(?:the )?complete (?:tv )?(?:series|seasons?|collection)\b")
_NAME_AND_YEAR = re.compile(r"^(.+?) ?[(\[]((?:19|20)\d\d)[)\]]$")
_SAYS_NOTHING = re.compile(
    r"(?i)^(?:(?:new |my )?(?:video|movie|film|clip|file|untitled)|img|vid|mvi|dsc|cd|disc|title"
    r"|track"
    r"|part)?[ -]*\d*$"
)
_PART = re.compile(r"(?i)\b(?:part|pt|episode|ep|e)[ ._]?(\d{1,3})\b|^(\d{1,3})(?=[ ._-])")


def _folder(name, under=""):
    """What one folder name says. `under` is the kind of shelf it stands on: "tv", "movie" or
    nothing.
    """
    text = spaced(name)
    says = {
        "title": "",
        "year": "",
        "season": 0,
        "tv": False,
        "extras": False,
        "shelf": "",
        "release": False,
    }
    season = _SEASON_FOLDER.match(text)
    if _TV_FOLDER.match(text):
        says["shelf"] = "tv"
    elif _MOVIE_FOLDER.match(text):
        says["shelf"] = "movie"
    elif _EXTRAS_FOLDER.match(text):
        says["extras"] = True
    elif season:
        says.update(season=int(season[1]), tv=True)
    elif text.lower() == "specials":
        says["tv"] = True
    else:
        _read_title(says, name, text, under)
    return says


def _read_title(says, name, text, under):
    exact, numbered, whole = _NAME_AND_YEAR.match(name.strip()), episode(name), _WHOLE_SHOW.search(
        text
    )
    mark = _SEASON_MARK.search(text)
    movie, year = movie_name(name)
    if numbered and numbered[0]:
        says["title"], says["year"] = show_name(numbered[0])
        says.update(tv=True, season=numbered[1])
    elif exact:  # "St. Some Show: Again (2026)" keeps its own dots and colons
        says.update(title=exact[1].strip(), year=exact[2], tv=under == "tv")
    elif mark and not (year and text.find(year) > mark.start() and "(%s)" % year in name):
        # not "Open Season 2 (2008)"
        says["title"], says["year"] = show_name(spaced(text[:mark.start()]))
        ranged = re.search(r"(?i)(?:s|seasons? )\d{1,2} ?- ?(?:s|season )?\d{1,2}", text)
        says.update(tv=True, season=0 if ranged else season_of(name))
    elif whole:
        says["title"], says["year"] = show_name(spaced(text[:whole.start()]))
        says["tv"] = True
    elif year or QUALITY.search(text):
        says.update(title=movie, year=year, release=True)
    elif under:  # a plain name directly on a shelf, such as TV/Some Show
        says.update(title=name.strip(), tv=under == "tv")


def _folders(path):
    found, shelf = [], ""
    for name in path:
        says = _folder(name, shelf)
        found.append(says)
        shelf = says["shelf"]  # only for the folder directly on it
    return found


def identify(name, path=(), alone=True, shows=(), tv_folders=(), answers=None):
    """{"kind", "title", "year", "season", "episode", "extra", "ask"} for one video.

    "ask" is empty when it is clear. Otherwise it is the name under which the user's answer is
    remembered.

    path        the names of the folders around it, from the outside in
    alone       False if other videos share its folder, so the folder does not name this one
    shows       compared names of shows that are already known
    tv_folders  folders, as tuples of names, that hold episodes
    answers     what the user said about unclear titles: compared name -> "movie" or "tv"
    """
    folders, path = _folders(path), tuple(path)
    titled = [says for says in folders if says["title"]]
    seasons = [says["season"] for says in folders if says["season"]]
    season = seasons[-1] if seasons else 0
    shelf = next((says["shelf"] for says in folders if says["shelf"]), "")
    in_extras = any(says["extras"] for says in folders)
    near_episodes = any(
        path[:depth] in tv_folders for depth, says in enumerate(folders, 1) if says["title"]
    )
    in_show = any(says["tv"] for says in folders) or near_episodes
    own_title, own_year = movie_name(name)
    numbered = episode(name)

    if in_extras and titled or (titled and not numbered and not own_year and _is_extra_name(name)):
        return _extra(name, _owner(titled), season, in_show or bool(numbered), numbered)
    if numbered:
        title, year = _show(numbered[0], titled)
        return _it_is("tv", title, year, numbered[1], numbered[2])
    if in_show and titled and (not own_year or season):
        part = _PART.search(spaced(stem(name)))
        if part and (season or not near_episodes):
            title, year = _show("", titled)
            return _it_is("tv", title, year, season or 1, int(part[1] or part[2]))
        return _extra(name, _owner(titled), season, True, None)
    loose = episode_only(name)  # "Some Show Episode 5", without a season
    if loose:
        title, year = _show(loose[0], titled)
        said = (answers or {}).get(norm(title))
        if said == "tv" or (not said and (norm(title) in shows or shelf == "tv")):
            return _it_is("tv", title, year, season or 1, loose[1])
        return _it_is(
            "movie",
            own_title,
            own_year,
            ask="" if said == "movie" or shelf == "movie" else norm(title),
        )
    return _movie(name, (own_title, own_year), titled, path, alone, shelf, answers or {})


def _movie(name, own, titled, path, alone, shelf, answers):
    title, year = own
    folder = titled[-1] if titled else None
    plain = not year and not QUALITY.search(spaced(name))
    if folder and alone and not year and (folder["year"] or plain):
        return _it_is("movie", folder["title"], folder["year"])
    if not plain or shelf == "movie" or not _SAYS_NOTHING.match(spaced(stem(name))):
        return _it_is("movie", title, year)
    if folder or path:  # "01.mkv": the folder around it says more
        title, year = (folder["title"], folder["year"]) if folder else movie_name(path[-1])
    said, part = answers.get(norm(title)), re.search(r"\d{1,3}$", stem(name))
    if said == "tv":
        return _it_is("tv", title, year, 1, int(part[0]) if part else 0)
    return _it_is("movie", title, year, ask="" if said else norm(title) or "unnamed")


def _is_extra_name(name):
    return bool(_EXTRA_NAME.search(spaced(stem(name)))) and not QUALITY.search(spaced(name))


def _extra(name, owner, season, of_show, numbered):
    found = _it_is(
        "tv" if of_show else "movie", owner["title"], owner["year"], season if of_show else 0
    )
    if numbered:
        found["season"] = numbered[1]
    label = re.sub(r"(?i)[ _]new$", "", stem(name).strip())
    return dict(found, extra=spaced(label) or label)


def _owner(titled):
    """The folder that names the movie or show best: the nearest one, or one around it with a tidier
    name.
    """
    nearest = titled[-1]
    return next(
        (says for says in titled if norm(says["title"]) == norm(nearest["title"]) and says["year"]),
        nearest,
    )


def _show(from_file, titled):
    """(title, year) of a show. A folder with the same name is usually written better than the file.
    """
    title, year = show_name(from_file) if from_file else ("", "")
    if not title:
        return (_owner(titled)["title"], _owner(titled)["year"]) if titled else ("Unnamed show", "")
    same = [
        says
        for says in titled
        if norm(says["title"]) == norm(title) and not (year and says["year"] not in ("", year))
    ]
    if not same:
        return title, year
    best = next((says for says in same if says["year"]), same[0])
    return best["title"], best["year"] or year


def _it_is(kind, title, year="", season=0, number=0, ask=""):
    return {
        "kind": kind,
        "title": title,
        "year": year,
        "season": season,
        "episode": number,
        "extra": "",
        "ask": ask,
    }


# ---------- a whole list at once ----------
def identify_all(videos, shows=(), answers=None):
    """Identify videos that can help each other. Each is {"name", "path", "group"}; a group never
    looks into another.
    """
    found, tv_folders, inside = [], {}, Counter()
    for video in videos:
        if episode(video["name"]):
            paths = tv_folders.setdefault(video["group"], set())
            paths.update(tuple(video["path"][:depth]) for depth in range(1, len(video["path"]) + 1))
        inside[(video["group"], tuple(video["path"]))] += 1
    shows = set(shows)
    for _ in range(2):  # the second time, every show of the list is known
        found = [
            identify(
                video["name"], video["path"], inside[(video["group"], tuple(video["path"]))] < 2,
                shows, tv_folders.get(video["group"], ()), answers
            )
            for video in videos
        ]
        shows |= {norm(it["title"]) for it in found if it["kind"] == "tv"}
    return found


def agree(found):
    """Give every mention of one show or movie the same title and year, in place."""
    groups = {}
    for it in found:
        groups.setdefault((it["kind"], norm(it["title"])), []).append(it)
    for (kind, _), same in groups.items():
        years = {it["year"] for it in same if it["year"]}
        titles = Counter(it["title"] for it in same)
        best = max(
            titles,
            key=lambda title: (title != title.lower() and title != title.upper(), titles[title]),
        )
        for it in same:
            it["title"] = best
            if len(years) == 1 and kind == "tv":
                it["year"] = next(iter(years))
        for it in same:  # two shows with one name are told apart by their year
            it["shown"] = (
                "%s (%s)" % (best, it["year"])
                if kind == "tv" and len(years) > 1 and it["year"]
                else best
            )
