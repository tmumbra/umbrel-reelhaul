"""What is worth bringing home. No film that was filmed in a cinema, no thin sound, and no shortened
book.
"""
import re

from .names import SHARP, is_filmed, quality_of, spaced

MUSIC = ("Lossless", "320 kbps")  # the best first, and nothing else
BOOKS = ("M4B", "")  # one file with its chapters is better than a hundred loose ones
_LEAST_VOICE = 64  # kilobits a second. A voice needs less than an orchestra
_LOSSLESS = re.compile(r"(?i)\b(?:flac\d*|alac|lossless|wav|ape|24 ?-?bits?|dsd\d*)\b")
_RATE = re.compile(r"(?i)(?<!\d)(\d{2,3}) ?(?:kbps|kbit/?s?|kb/s|k)\b")
_ROUND = re.compile(r"(?i)\bmp3\W*320\b|\b320\W*mp3\b|[\[(]\s*320\s*[\])]")
_SHORTENED = re.compile(r"(?i)(?<![a-z])(?:abridged|gek(?:ü|ue)rzte?|abr[ée]g[ée])\b")


def grade(name, kind):
    """How good it is, by its name, or None for what nobody should bring home."""
    if kind in ("movie", "tv"):
        quality = quality_of(name)
        return quality if quality in SHARP and not is_filmed(name) else None
    text = spaced(name)
    if kind == "music":
        return (
            MUSIC[0]
            if _LOSSLESS.search(text)
            else MUSIC[1]
            if _ROUND.search(text) or "320" in _RATE.findall(text)
            else None
        )
    if kind == "books":
        if _SHORTENED.search(text) or any(int(rate) < _LEAST_VOICE for rate in _RATE.findall(text)):
            return None
        return BOOKS[0] if re.search(r"(?i)\bm4b\b", text) else BOOKS[1]
    return ""


def step(quality, kind):
    """0 for the best grade, 1 for the next one."""
    grades = {"music": MUSIC, "books": BOOKS}.get(kind, SHARP)
    return grades.index(quality) if quality in grades else len(grades)


def lies(path, kind):
    """What a finished file really is when it is less than what nobody should have, or an empty
    text. Names lie.
    """
    from . import watch
    if not watch.ready() or kind not in ("movie", "tv"):
        return ""
    try:
        found = watch._inspect(path)
    except Exception:  # whether it opens at all is looked at elsewhere
        return ""
    size = (
        re.search(r"\b(\d{3,5})x(\d{3,5})\b", found["video"][0]["rest"]) if found["video"] else None
    )
    if size and int(size[1]) < 1200 and int(size[2]) < 700:
        return "The name says more than the picture: it is only %sp" % size[2]
    return ""


def refusal(name, kind):
    """Why a link that somebody pasted stays outside, or an empty text. A name that says nothing
    gets the benefit of the doubt.
    """
    text = spaced(name)
    if kind in ("movie", "tv"):
        if is_filmed(name):
            return (
                "Somebody filmed this one in a cinema, heads and coughing included. Reelhaul waits "
                "for the real thing"
            )
        if quality_of(name) and quality_of(name) not in SHARP:
            return "This one is less than 720p. Your television deserves better"
    if (
        kind == "music"
        and not grade(name, kind)
        and any(int(rate) < 320 for rate in _RATE.findall(text))
    ):
        return "This music is thinner than 320 kbps. Your ears deserve better"
    if kind == "books" and grade(name, kind) is None:
        return "This book was shortened, or squeezed until it hissed. Look for a whole one"
    return ""
