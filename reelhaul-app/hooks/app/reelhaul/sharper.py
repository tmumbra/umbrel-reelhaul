"""The best poster there is of every film and show. The small one is there first and stands on a
page of many in no time, but on a TV it is soft. Emby or an encyclopedia often has a larger one.

It is looked for once, slowly and one after the other, while this machine is cool and nobody
watches. All screens ask for posters in one place, so all of them get it.
"""
import os
import time
import traceback

from . import calm, casting, catalog, stage, taste, watch

_AGAIN = 6 * 3600   # until one that nobody could give is asked for again
_ROOM = .7          # of the room for pictures. More would push others out, and they would come back
_WIDE = 1000        # as wide as any screen shows a poster
_later = {}         # name -> when it could not be found


def _name(title):
    return "best %s" % list(title)


def _saved(title):
    """The best one, b"" when the small one is the best, or None when nobody looked yet."""
    try:
        with open(stage._path(_name(title)), "rb") as f:
            return f.read()
    except OSError:
        return None


def get(kind, title, year):
    """(the picture, its type) or None, and whether it stays this one."""
    if kind not in ("movie", "tv") or not isinstance(title, str):
        return None, False
    best = _saved((kind, title[:200], str(year or "")))
    return stage._any(best) if best else stage.small(kind, title, year), best is not None


def size(data):
    """(width, height) of a JPEG or a PNG, and (0, 0) of anything else."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    at = 2
    while data[:2] == b"\xff\xd8" and at + 9 < len(data) and data[at] == 0xff:
        if 0xc0 <= data[at + 1] <= 0xcf and data[at + 1] not in (0xc4, 0xc8, 0xcc):
            return (
                int.from_bytes(data[at + 7:at + 9], "big"),
                int.from_bytes(data[at + 5:at + 7], "big"),
            )
        # a byte of padding stands alone, everything else says how long it is
        at += 1 if data[at + 1] == 0xff else 2 + int.from_bytes(data[at + 2:at + 4], "big")
    return 0, 0


def better(large, small):
    """A real poster stands upright: of a wide picture in its place only half is seen. And one that
    is hardly larger is not worth a change.
    """
    wide, high = size(large)
    return 1.2 < high / (wide or 1) < 1.8 and wide > 1.2 * size(small)[0]


def _next():
    """Looks at one title. False when there is nothing left to do now."""
    if not calm.rested() or watch.busy() or stage.used() > _ROOM * stage.ROOM:
        return False
    titles = {}
    for row in catalog.at_home() + catalog.away():
        if row["kind"] in ("movie", "tv") and row.get("title"):
            titles.setdefault(
                (row["kind"], row["title"][:200], str(row.get("year") or "")),
                row.get("key") or "local:" + row["file"],
            )
    for title, key in titles.items():
        if (
            time.time() - _later.get(title, 0) < _AGAIN
            or os.path.exists(stage._path(_name(title)))
        ):
            continue
        small = stage.small(*title)
        large = stage.picture(key, "poster")
        if not large:
            _later[title] = time.time()
            return True
        best = large[0] if not small or better(large[0], small[0]) else b""
        if size(best)[0] > _WIDE:
            best = stage._light(best)  # made for a wall, and slow on a page of many
        if stage.put(_name(title), best) and best:
            # what the screens found on the other one does not count for this one
            name = taste.name_of(*title)
            taste.new_poster(name)
            casting.look_again(name)
        return True
    return False


def worker():
    while True:
        time.sleep(stage.EVERY)
        try:
            if not _next():
                time.sleep(30 * stage.EVERY)
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
