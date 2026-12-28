"""Reads show, episode, title and year out of file names."""
import os
import re

VIDEO = {".mkv", ".mp4", ".m4v", ".avi", ".mov", ".ts", ".m2ts", ".wmv", ".webm", ".mpg", ".mpeg"}
# old ones, for the converter, and a whole disc in one file
VIDEO |= {
    ".flv", ".f4v", ".3gp", ".3g2", ".asf", ".divx", ".mts", ".ogv", ".ogm", ".rm", ".rmvb", ".vob",
    ".evo", ".mpe", ".m1v", ".m2v", ".m2t", ".tod", ".tp", ".trp", ".mxf", ".dv", ".wtv", ".dvr-ms",
    ".qt", ".amv", ".iso"
}
AUDIO = {
    ".mp3", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wav", ".wma", ".alac", ".aiff", ".aif",
    ".ape", ".wv", ".dsf", ".dff", ".tta", ".tak", ".mpc", ".oga"
}
SUBTITLES = {".srt", ".ass", ".ssa", ".sub", ".idx", ".vtt"}
KNOWN_JUNK = {".txt", ".nfo", ".jpg", ".jpeg", ".png", ".url", ".html", ".sfv", ".md5"}
READ = {".m4b"}  # an audiobook by its own name. Other sound is one when its folder says so
PLAIN = ("music", "books", "other")  # everything that is not a movie or a show
BOOKS = {".epub", ".pdf", ".mobi", ".azw3", ".cbz", ".cbr", ".m4b"}
# Never saved: programs have no place in a media library.
PROGRAMS = {
    ".exe", ".msi", ".bat", ".cmd", ".com", ".scr", ".pif", ".vbs", ".js", ".ps1", ".lnk", ".jar",
    ".apk", ".dmg", ".pkg", ".sh", ".app", ".reg", ".hta"
}
EPISODE = re.compile(
    r"(?i)(?:^|[ ._\-\[(])(?:s(\d{1,2})[ ._]?e(\d{1,3})|(\d{1,2})x(\d{2,3}))(?!\d)"
)
_EPISODE_ONLY = re.compile(r"(?i)(?:^|[ ._\-\[(])(?:episode|ep)[ ._]?(\d{1,3})(?!\d)")
_SHOW_YEAR = re.compile(r"(.+?)[ (\[]+((?:19|20)\d\d)[)\]]?$")
YEAR = re.compile(r"(?<!\d)(?:19|20)\d\d(?![\dp])")
QUALITY = re.compile(
    r"(?i)\b(?:2160p|1080p|720p|480p|4k|uhd|web[ -]?dl|webrip|web|bluray|blu-ray|brrip|bdrip|dvdrip"
    r"|hdtv|remux|x26[45]|h ?26[45]|hevc)\b"
)
QUALITIES = ("2160p", "1080p", "720p", "480p")  # the best first
SHARP = QUALITIES[:3]  # nothing else is ever downloaded
_LINES = re.compile(r"(?i)(?:2160|1080|720|480)p")
_FOUR_K = re.compile(r"(?i)\b(?:4k|uhd)\b")
_FILMED = re.compile(
    r"(?i)\b(?:hd ?cam|cam ?rip|cam|hd ?ts|ts ?rip|telesync|telecine|hd ?tc|screener|dvd ?scr"
    r"|workprint)\b|(?<=\w )TS\b"
)
_PROPER = re.compile(r"(?i)\b(?:web[ -]?dl|web[ -]?rip|web|blu-?ray|b[dr]rip|remux|hdtv)\b")
_TWO_EPISODES = re.compile(r"(?i)s\d{1,2}[ ._]?e(\d{1,3})(?:[ ._]?-[ ._]?e?|e)(\d{1,3})(?![\dp])")
_SEASON = re.compile(
    r"(?i)(?:^|[ (\[-])(?:s(\d{1,2})|seasons? (\d{1,2}))(?: ?- ?(?:s|season )?(\d{1,"
    r"2}))?(?![\da-z])"
)
_YEAR_IN_BRACKETS = re.compile(r"[(\[](?:19|20)\d\d[)\]]")
_SAMPLE_NAME = re.compile(r"(?i)^(sample|sample-.+|.+[-.]sample)$")
_READ_NAME = re.compile(
    r"(?i)\baudio[ ._-]?(?:books?|boek(?:en)?)\b|\bh(?:ö|oe)rb(?:ü|ue)cher\b|\blivres? audio\b"
    r"|\baudiolibros?\b|\b(?:un)?abridged\b"
)
_LARGEST_SAMPLE = 100 * 1000 ** 2


def norm(text):
    """For comparing names: "Cool.Show" and "cool show" become the same."""
    return re.sub(r"[\W_]+", "", text.lower())


def spaced(text):
    return re.sub(r"\s+", " ", re.sub(r"[._]+", " ", text)).strip(" -[(")


def ext_of(name):
    return os.path.splitext(name)[1].lower()


def stem(name):
    return os.path.splitext(name)[0] if ext_of(name) in VIDEO | SUBTITLES else name


def plain_kind(names):
    """"music", "books" or "other" for a download without a film: what most of its files are. An
    empty text if there is nothing to keep.
    """
    names = list(names)
    music, books, read = (
        sum(ext_of(name) in kinds for name in names) for kinds in (AUDIO, BOOKS, READ)
    )
    if read or music and any(is_read(name.split("/")) for name in names):
        return "books"
    return "" if not music and not books else "music" if music >= books else "other"


def is_read(parts):
    """Somebody reads a book here: one of these folders is called so."""
    return any(_READ_NAME.search(part) for part in parts)


def is_sample(path, size):
    """A short preview video. Strict on purpose: a wrong "yes" could lose a real file."""
    folder, _, name = ("/" + path).rpartition("/")
    named_so = folder.rpartition("/")[2].lower() == "sample" or _SAMPLE_NAME.match(stem(name))
    return ext_of(name) in VIDEO and bool(named_so) and 0 < size < _LARGEST_SAMPLE


def clean(name):
    """A name that is safe to use for one file or folder."""
    name = re.sub(r'[\x00-\x1f<>:"/\\|?*]', " ", name)
    name = re.sub(r"\s+", " ", name).strip(" .")
    base, ext = os.path.splitext(name)
    if len(ext) > 10:  # only a dot inside the name, not a file type
        base, ext = name, ""
    while len((base + ext).encode()) > 200:
        base = base[:-1]
    return (base + ext) or "untitled"


def episode(name):
    """(show, season, episode) from a file name, or None."""
    m = EPISODE.search(name)
    return (spaced(name[:m.start()]), int(m[1] or m[3]), int(m[2] or m[4])) if m else None


def episodes_in(name):
    """All episode numbers in one file name: "Show.S01E01-E02" holds two."""
    two, one = _TWO_EPISODES.search(name), episode(name)
    if two and int(two[1]) < int(two[2]) < int(two[1]) + 5:
        return list(range(int(two[1]), int(two[2]) + 1))
    return [one[2]] if one else []


def quality_of(name):
    """"1080p" and the like, or an empty text."""
    found = _LINES.search(name)
    return found[0].lower() if found else "2160p" if _FOUR_K.search(spaced(name)) else ""


def is_filmed(name):
    """A recording made in a cinema. A film that is only called so, such as "Cam (2018) 1080p WEB",
    is none.
    """
    name = spaced(name)
    year = next((found for found in YEAR.finditer(name) if found.start()), None)
    if not year:
        return bool(_FILMED.search(name))
    title, rest = name[:year.start()], " " + name[year.end():]
    return bool(_FILMED.search("x" + rest) or _FILMED.search(title) and not _PROPER.search(rest))


def episode_only(name):
    """(show, episode) from "Some Show Episode 5", which names no season, or None.

    With a year it is a film: "Some Saga Episode 5 (1980)".
    """
    m = _EPISODE_ONLY.search(name)
    return (spaced(name[:m.start()]), int(m[1])) if m and not movie_name(name)[1] else None


def show_name(name):
    """'Some Show (2019)' -> ('Some Show', '2019')"""
    m = _SHOW_YEAR.match(name)
    return (spaced(m[1]), m[2]) if m else (name, "")


def season_of(name):
    """The season a folder name such as "Some.Show.S02" speaks of, or 0."""
    m = _SEASON.search(spaced(name))
    return int(m[1] or m[2]) if m else 0


def seasons_of(name):
    """(first, last) season of "Some.Show.S01-S05". They are equal for one season, and 0 without
    any.
    """
    m = _SEASON.search(spaced(name))
    first = int(m[1] or m[2]) if m else 0
    return first, max(first, int(m[3] or 0)) if m else 0


def movie_name(name):
    """'Some.Film.2011.1080p' -> ('Some Film', '2011')"""
    text = spaced(stem(name))
    years = [m for m in YEAR.finditer(text) if m.start() > 0]
    if years:
        return spaced(text[:years[-1].start()]) or text, years[-1][0]
    cut = QUALITY.search(text)
    return (spaced(text[:cut.start()]) if cut and cut.start() else text) or "Unnamed", ""


def folder_name(name):
    """'Some.Show.S02.1080p.WEB' -> 'Some Show, Season 2'. A name without such marks stays as it is.
    """
    found = episode(name)
    if found and found[0]:
        return "%s, Season %d, Episode %d" % found
    text = spaced(name)
    year = _YEAR_IN_BRACKETS.search(text)
    season = _SEASON.search(text)
    # not 'Open Season 2 (2008)'
    if season and not (season[2] and year and year.start() > season.start()):
        first, last = int(season[1] or season[2]), int(season[3] or 0)
        seasons = "Seasons %d-%d" % (first, last) if last > first else "Season %d" % first
        before = spaced(text[:season.start()])
        title = spaced(re.sub(r"[(\[]?(?:19|20)\d\d[)\]]?$", "", before)) or before
        return "%s, %s" % (title, seasons) if title else seasons
    return movie_name(name)[0] if year or QUALITY.search(text) else name


def title_of(name):
    """A short, clean name for anything that is on its way."""
    short = folder_name(name)
    return movie_name(name)[0] if short == name else short


def movie_key(name):
    title, year = movie_name(name)
    return norm(title) + year
