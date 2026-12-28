"""A DVD or a Blu-ray that was copied to the disk, as a folder or as one image (.iso).

A DVD cuts its film into parts of one gigabyte and puts its menus beside them. Here it is one film
again, with the name of the folder around it. Nothing is changed on the disk.
"""
import io
import os
import re
import struct

from . import images
from .names import ext_of, stem

PART = re.compile(r"(?i)^vts_(\d\d)_([1-9])\.vob$")
_MENU = re.compile(r"(?i)^(?:video_ts|vts_\d\d_0)\.vob$")
_INSIDE = {"video_ts", "bdmv", "stream"}


def films(folder, names):
    """The files a film begins with, when this folder is a disc. None for any other folder."""
    sets = {}
    for name in names:
        part = PART.match(name)
        if part:
            sets.setdefault(part[1], []).append(name)
    if (
        not sets
        and os.path.basename(folder).lower() == "stream"
        and os.path.basename(os.path.dirname(folder)).lower() == "bdmv"
    ):
        sets = {name: [name] for name in names if ext_of(name) == ".m2ts"}
    elif not sets:
        return [] if any(_MENU.match(name) for name in names) else None
    sizes = {
        each: sum(_size(os.path.join(folder, name)) for name in parts)
        for each, parts in sets.items()
    }
    most = max(sizes.values(), default=0)
    # episodes are about as long as each other. A trailer is not
    return sorted(min(sets[each]) for each, size in sizes.items() if size * 5 >= most * 2)


def _size(path):
    try:
        return os.path.getsize(path)
    except OSError:
        return 0


def around(parts):
    """The folders without those that every disc has."""
    parts = list(parts)
    while parts and parts[-1].lower() in _INSIDE:
        parts.pop()
    return parts


def parts(path):
    """Every file of the film that begins here, in order. One, for almost every film."""
    folder, name = os.path.split(path)
    first = PART.match(name)
    if not first or path.startswith(("http://", "https://")):
        return [path]
    try:
        same = sorted(
            each for each in os.listdir(folder) if (PART.match(each) or [0, 0])[1] == first[1]
        )
    except OSError:
        return [path]
    return [os.path.join(folder, each) for each in same] or [path]


def pieces(path):
    """[(file, where the film begins in it, how long)], or None for an ordinary film."""
    if ext_of(path) == ".iso":
        inside = images.film(path)
        return [(path, begin, length) for begin, length in inside[0]] if inside else None
    every = parts(path)
    return [(each, 0, os.path.getsize(each)) for each in every] if len(every) > 1 else None


def is_disc(path):
    folder, name = os.path.split(path)
    return bool(
        ext_of(path) == ".iso" and images.film(path)
        or not path.startswith(("http://", "https://"))
        and (PART.match(name) or os.path.basename(folder).upper() == "STREAM")
    )


def whole(path):
    """The film in the way ffmpeg reads it."""
    every = pieces(path)
    if not every or "|" in path:
        return path
    return (
        "concat:"
        + "|".join(
            "subfile,,start,%d,end,%d,,:%s" % (begin, begin + length, each.removesuffix("#.iso"))
            if ext_of(path) == ".iso"
            else each
            for each, begin, length in every
        )
    )


class Joined(io.RawIOBase):
    """The pieces of a film that read as one file."""

    def __init__(self, path):
        self.pieces, self.at, self.file, self.which = (
            pieces(path) or [(path, 0, os.path.getsize(path))], 0, None, None
        )
        self.size = sum(length for _, _, length in self.pieces)

    def seek(self, to, whence=0):
        self.at = to
        return to

    def read(self, most=-1):
        begin = 0
        for path, inside, size in self.pieces:
            if self.at < begin + size:
                if self.which != path:
                    self.close_file()
                    self.file, self.which = open(path, "rb"), path
                self.file.seek(inside + self.at - begin)
                block = self.file.read(
                    min(most, begin + size - self.at) if most >= 0 else begin + size - self.at
                )
                self.at += len(block)
                return block
            begin += size
        return b""

    def close_file(self):
        if self.file:
            self.file.close()
        self.file = self.which = None

    def close(self):
        self.close_file()
        super().close()


# ---------- what a disc says about itself ----------
def is_locked(path):
    """True for a copy that still has the lock of the shop on it. Reelhaul does not open locks."""
    film = Joined(path)
    blu, locked, seen = ext_of(path) == ".m2ts" or not _starts_as_dvd(film), 0, 0
    step = 6144 if blu else images.SECTOR
    for each in range(1, 33):
        film.seek(film.size * each // 34 // step * step)
        block = film.read(images.SECTOR)
        if len(block) < images.SECTOR:
            break
        if blu:
            seen, locked = seen + 1, locked + bool(block[0] & 0xC0)
        elif block[:4] == b"\0\0\1\xba" and block[14:17] == b"\0\0\1" and block[17] in (0xE0, 0xBD):
            seen, locked = seen + 1, locked + bool(block[20] & 0x30)
    film.close()
    return seen > 4 and locked * 3 > seen


def _starts_as_dvd(film):
    film.seek(0)
    return film.read(4) == b"\0\0\1\xba"


def languages(path):
    """{the number of a track inside the film: "en"}. A DVD and a Blu-ray keep these beside the
    film, not in it.
    """
    try:
        says = _description(path)
        return (
            _of_blu_ray(says)
            if says[:4] == b"HDMV"
            else _of_dvd(says)
            if says[:12] == b"DVDVIDEO-VTS"
            else {}
        )
    except (OSError, struct.error, IndexError):
        return {}


def _description(path):
    if ext_of(path) == ".iso":
        inside = images.film(path)
        return inside[1] if inside else b""
    folder, name = os.path.split(path)
    beside = (
        os.path.join(folder, name[:6] + "_0.IFO")
        if PART.match(name)
        else os.path.join(os.path.dirname(folder), "CLIPINF", stem(name) + ".clpi")
    )
    with open(beside, "rb") as f:
        return f.read(5_000_000)


def _of_dvd(says):
    found = {}
    table = struct.unpack_from(">I", says, 0xCC)[0] * images.SECTOR
    # the order in which the film really uses its tracks
    film = table + struct.unpack_from(">I", says, table + 12)[0]
    for each in range(min(says[0x203], 8)):
        kind, use = says[0x204 + each * 8] >> 5, says[film + 12 + each * 2]
        if use & 0x80 and kind in (0, 2, 3, 4, 6):
            found[{0: 0x80, 2: 0x1C0, 3: 0x1C0, 4: 0xA0, 6: 0x88}[kind] + (use & 7)] = _letters(
                says[0x206 + each * 8:0x208 + each * 8]
            )
    wide = says[0x200] >> 2 & 3 == 3
    for each in range(min(says[0x255], 32)):
        use = says[film + 28 + each * 4:film + 32 + each * 4]
        if use[0] & 0x80:
            found[0x20 + ((use[1] if wide else use[0]) & 31)] = _letters(
                says[0x258 + each * 6:0x25A + each * 6]
            )
    return found


def _of_blu_ray(says):
    found = {}
    at = struct.unpack_from(">I", says, 12)[0] + 6
    streams, at = says[at + 6], at + 8
    for _ in range(streams):
        number, length, kind = struct.unpack_from(">HBB", says, at)
        begin = (
            at
            + (
                5
                if kind in (0x03, 0x04, 0x92) or 0x80 <= kind <= 0x86 or kind in (0xA1, 0xA2)
                else 4
            )
        )
        if kind in (0x03, 0x04, 0x90, 0x92, 0xA1, 0xA2) or 0x80 <= kind <= 0x86:
            found[number] = _letters(says[begin:begin + 3])
        at += 3 + length
    return found


def _letters(raw):
    return raw.decode("latin-1") if raw.isalpha() else ""
