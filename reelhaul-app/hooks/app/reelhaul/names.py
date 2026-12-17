"""Reads show, episode, title and year out of file names."""
import os
import re

VIDEO = {".mkv", ".mp4", ".m4v", ".avi", ".mov", ".ts", ".m2ts", ".wmv", ".webm", ".mpg", ".mpeg"}
SUBTITLES = {".srt", ".ass", ".ssa", ".sub", ".idx", ".vtt"}
KNOWN_JUNK = {".txt", ".nfo", ".jpg", ".jpeg", ".png", ".url", ".html", ".sfv", ".md5"}
EPISODE = re.compile(r"(?i)(?:^|[ ._\-\[(])(?:s(\d{1,2})[ ._]?e(\d{1,3})|(\d{1,2})x(\d{2,3}))(?!\d)")
YEAR = re.compile(r"(?<!\d)(?:19|20)\d\d(?![\dp])")
QUALITY = re.compile(r"(?i)\b(?:2160p|1080p|720p|480p|4k|uhd|web[ -]?dl|webrip|web|bluray|blu-ray|brrip|bdrip|dvdrip"
                     r"|hdtv|remux|x26[45]|h ?26[45]|hevc)\b")
_SAMPLE_NAME = re.compile(r"(?i)^(sample|sample-.+|.+[-.]sample)$")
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


def movie_name(name):
    """'Some.Film.2011.1080p' -> ('Some Film', '2011')"""
    text = spaced(stem(name))
    years = [m for m in YEAR.finditer(text) if m.start() > 0]
    if years:
        return spaced(text[:years[-1].start()]) or text, years[-1][0]
    cut = QUALITY.search(text)
    return (spaced(text[:cut.start()]) if cut and cut.start() else text) or "Unnamed", ""


def movie_key(name):
    title, year = movie_name(name)
    return norm(title) + year
