"""Makes the words of any kind of subtitle file into the one kind that every screen reads: WebVTT.

Subtitles are written by hand by thousands of people, so times without zeros, forgotten empty lines
and old alphabets are normal.
"""
import re

KINDS = (".srt", ".vtt", ".ass", ".ssa", ".sub")
_TIME = r"(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[,.:](\d{1,3}))?"
_LINE = re.compile(r"^[ \t]*" + _TIME + r"[ \t]*-+>[ \t]*" + _TIME + r"[^\n]*$", re.M)
_FRAMES = re.compile(r"^\{(\d+)\}\{(\d+)\}(.*)$", re.M)
_OLD_LETTERS = dict(
    {code: "cp1251" for code in ("bg", "mk", "ru", "sr", "uk")},
    **{code: "cp1250" for code in ("bs", "cs", "hr", "hu", "pl", "ro", "sk", "sl")},
    el="cp1253",
    tr="cp1254",
    he="cp1255",
    ar="cp1256",
)


def read(raw, language=""):
    """The text of a file, in the letters it was written in."""
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16", errors="replace")
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode(_OLD_LETTERS.get(language, "cp1252"), errors="replace")


def to_vtt(words, kind, rate=25.0):
    """`kind` is the end of the file name, `rate` how many pictures a second the film has.
    ValueError when there is nothing to read.
    """
    words = words.replace("\r\n", "\n").replace("\r", "\n").replace("\0", "")
    if words.lstrip().startswith("WEBVTT"):
        return _plain(words)
    found = (
        _of_script(words)
        if kind in (".ass", ".ssa")
        else _of_frames(words, rate)
        if kind == ".sub" and _FRAMES.search(words)
        else _of_lines(words)
    )
    if not found:
        raise ValueError("No words in it")
    return (
        "WEBVTT\n\n"
        + "".join(
            "%s --> %s\n%s\n\n" % (_clock(begin), _clock(end), text)
            for begin, end, text in sorted(found, key=lambda each: each[0])
        )
    )


def _plain(text):
    """Without colours and places from another player."""
    return re.sub(r"\{\\[^}\n]*\}|</?font[^>\n]*>", "", text)


def _seconds(hours, minutes, seconds, part):
    return (
        int(hours or 0) * 3600
        + int(minutes) * 60
        + int(seconds)
        + (int(part.ljust(3, "0")) / 1000 if part else 0)
    )


def _clock(seconds):
    thousands = round(seconds * 1000)
    return (
        "%02d:%02d:%02d.%03d"
        % (thousands // 3600000, thousands // 60000 % 60, thousands // 1000 % 60, thousands % 1000)
    )


def _of_lines(words):
    lines, found = list(_LINE.finditer(words)), []
    for i, line in enumerate(lines):
        last = i + 1 == len(lines)
        text = words[line.end():len(words) if last else lines[i + 1].start()]
        if not last:
            text = re.sub(r"\n[ \t]*\d+[ \t]*\n*$", "", text)  # the number of the next one
        text = re.sub(r"\n\s*\n", "\n", _plain(text)).strip()
        begin, end = _seconds(*line.groups()[:4]), _seconds(*line.groups()[4:])
        if text and end > begin:
            found.append((begin, end, text))
    return found


def _of_frames(words, rate):
    # the first line may only tell the rate
    return [
        (
            int(begin) / rate,
            int(end) / rate,
            re.sub(r"\{[^}]*\}", "", text).replace("|", "\n").strip(),
        )
        for begin, end, text in _FRAMES.findall(words)
        if int(end) > int(begin) > 1
    ]


def _of_script(words):
    found, order = [], [
        "layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"
    ]
    events = words[max(words.lower().find("[events]"), 0):]
    for line in events.split("\n"):
        if line.lower().startswith("format:"):
            order = [each.strip().lower() for each in line[7:].split(",")]
        elif line.lower().startswith("dialogue:") and "text" in order:
            row = dict(zip(order, line[9:].split(",", len(order) - 1)))
            times = [re.fullmatch(_TIME, row.get(each, "").strip()) for each in ("start", "end")]
            text = row.get("text", "")
            if not all(times) or re.search(r"\{[^}]*\\p[1-9]", text):  # a drawing, not words
                continue
            text = text.replace("&", "&amp;").replace("<", "&lt;")
            text = re.sub(
                r"\{[^}]*?\\i([01])[^}]*\}", lambda at: "<i>" if at[1] == "1" else "</i>", text
            )
            text = re.sub(r"\{[^}]*\}", "", text).replace("\\N", "\n").replace("\\n", "\n").replace(
                "\\h", " "
            )
            text = re.sub(r"\n\s*\n", "\n", text).strip()
            begin, end = _seconds(*times[0].groups()), _seconds(*times[1].groups())
            if text and end > begin:
                found.append(
                    (begin, end, text + ("</i>" if text.count("<i>") > text.count("</i>") else ""))
                )
    return found
