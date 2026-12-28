"""Finds the video a subtitle belongs to, and gives it the name Emby needs: "Film.en.srt" beside
"Film.mkv".

Emby's rules: https://emby.media/support/articles/Subtitles.html
"""
import os
import re

from .names import SUBTITLES, clean, episode, ext_of, movie_name, norm, spaced, stem

_LANGUAGES = """
    ar ara arabic|bg bul bulgarian|bs bos bosnian|ca cat catalan|cs cze ces czech|da dan danish
    |de ger deu german deutsch|el gre ell greek|en eng english|es spa spanish espanol castellano
    |et est estonian|eu baq eus basque|fa per fas persian farsi|fi fin finnish suomi
    |fr fre fra french francais|gl glg galician|he heb hebrew iw|hi hin hindi|hr hrv croatian
    |hu hun hungarian magyar|id ind indonesian|is ice isl icelandic|it ita italian italiano
    |ja jpn japanese|ko kor korean|lt lit lithuanian|lv lav latvian|mk mac mkd macedonian
    |ms may msa malay|nb nob bokmal|nl dut nld dutch nederlands|no nor norwegian
    |pl pol polish polski|pt por portuguese portugues|pt-BR pob ptbr brazilian|ro rum ron romanian
    |ru rus russian|sk slo slk slovak|sl slv slovenian|sq alb sqi albanian|sr srp scc serbian
    |sv swe swedish svenska|ta tam tamil|te tel telugu|th tha thai|tr tur turkish|uk ukr ukrainian
    |vi vie vietnamese|zh chi zho chinese|zh-CN chs simplified|zh-TW cht traditional"""
_CODES = {
    word: words.split()[0]
    for words in _LANGUAGES.split("|")
    for word in words.split()[1:] + [words.split()[0].lower()]
}
_FULL_NAMES = {
    words.split()[0]: next(
        (word for word in words.split()[1:] if len(word) > 3), "other"
    ).capitalize()
    for words in _LANGUAGES.split("|")
}
# "en" -> "eng"
LANGUAGES = {
    words.split()[0]: words.split()[1]
    for words in _LANGUAGES.split("|")
    if "-" not in words.split()[0]
}
_REGIONS = {
    ("pt", "br"): "pt-BR",
    ("zh", "cn"): "zh-CN",
    ("zh", "tw"): "zh-TW",
    ("zh", "hk"): "zh-HK",
    ("zh", "sg"): "zh-SG",
}
_ROLES = {"forced": "forced", "foreign": "forced", "sdh": "sdh", "cc": "sdh"}
_FOLDER = re.compile(r"(?i)^(?:vob ?)?(?:subs?|subtitles?|srt)$")


def is_folder(name):
    """True for "Subs" and similar names."""
    return bool(_FOLDER.match(spaced(name)))


def _words(text):
    return [word for word in re.split(r"[\W_]+", text.lower()) if word]


def _meaning(text):
    """(language, role, whether the text says nothing else). Only the last words count:
    "Film.2011.eng.forced".
    """
    languages, role, words = [], "", _words(text)
    while words:
        word, before = words[-1], words[-2] if len(words) > 1 else ""
        if (before, word) in _REGIONS:
            languages.append(_REGIONS[(before, word)])
            words.pop()
        elif word in _CODES:
            languages.append(_CODES[word])
        elif word in _ROLES:
            role = _ROLES[word]
        elif not word.isdigit() or len(word) > 2:
            break
        words.pop()
    # beside a language, "HI" means hearing impaired
    if "hi" in languages and len(set(languages)) > 1:
        languages, role = [code for code in languages if code != "hi"], role or "sdh"
    exact = [code for code in languages if "-" in code] or languages  # "Brazilian Portuguese"
    return exact[0] if len(set(exact)) == 1 else "", role, not words


def owner(name, path, videos, alone_is_enough=True):
    """The place in `videos` of the video this subtitle belongs to, or None.

    Each video is {"name", "extra"}. `path` holds the folders around the subtitle. `alone_is_enough`
    is False where strangers may lie beside each other: there, "English.srt" does not belong to the
    only film.
    """
    own, stems = stem(name).lower(), [stem(video["name"]).lower() for video in videos]
    named = [
        i
        for i, video in enumerate(stems)
        if (own + ".").startswith(video + ".")
        or (
            own.startswith(video)
            and own[len(video)] in "_-[( "
            and _meaning(own[len(video):])[2]
            and not own[len(video):].strip(" _-[()]").isdigit()
        )
    ]
    if named:
        return max(named, key=lambda i: len(stems[i]))
    for folder in path:
        if folder.lower() in stems:
            return stems.index(folder.lower())
    numbered = episode(name)
    if numbered:
        same = [
            i
            for i, video in enumerate(videos)
            if not video.get("extra") and _same_episode(numbered, episode(video["name"]))
        ]
        return same[0] if len(same) == 1 else None
    main = [i for i, video in enumerate(videos) if not video.get("extra")]
    if len(main) != 1:
        return None
    same_title = norm(movie_name(name)[0]) == norm(movie_name(videos[main[0]]["name"])[0])
    return main[0] if same_title or (alone_is_enough and _meaning(own)[2]) else None


def _same_episode(one, other):
    return (
        bool(other)
        and one[1:] == other[1:]
        and (not one[0] or not other[0] or norm(one[0]) == norm(other[0]))
    )


def saved_name(name, video, saved_video, taken):
    """The name beside the saved video. `taken` remembers the names used so far, and which subtitle
    has them.
    """
    own, ext = stem(name), ext_of(name)
    if (own.lower() + ".").startswith(stem(video).lower() + "."):
        rest = own[len(stem(video)):]  # ".en" or nothing: already the way Emby wants it
    else:
        language, role, _ = _meaning(own)
        rest, number = _rest(language, role), 1
        # a second English one: "Film.English(2).srt"
        while taken.get((saved_video, rest.lower()), own) != own:
            number += 1
            rest = _rest("%s(%d)" % (_FULL_NAMES.get(language, "Other"), number), role)
    taken[(saved_video, rest.lower())] = own
    return clean(stem(saved_video) + rest + ext)


def code_of(word):
    """"eng" and "English" become "en"."""
    return _CODES.get(str(word or "").lower(), "").split("-")[0]


def beside(folder, video):
    """The languages of the subtitles that lie beside this video and carry its name."""
    own = stem(video).lower() + "."
    meanings = [
        _meaning(stem(name)[len(own) - 1:])
        for name in os.listdir(folder)
        if is_subtitle(name) and name.lower().startswith(own)
    ]
    return {
        language.split("-")[0] for language, role, _ in meanings if language and role != "forced"
    }


def _rest(language, role):
    return "".join("." + part for part in (language, role) if part)


def full_name(code):
    """"en" becomes "English", or an empty text."""
    name = _FULL_NAMES.get(code, "")
    return "" if name == "Other" else name


def is_subtitle(name):
    return ext_of(name) in SUBTITLES
