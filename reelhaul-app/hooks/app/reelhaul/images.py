"""A DVD or a Blu-ray that was copied into one file (.iso).

The disc has its own list of files, and this reads it: UDF, which every Blu-ray and nearly every DVD
has, and the older ISO 9660. It finds out where the film lies inside the image. Nothing is unpacked
and nothing is written.
"""
import functools
import os
import struct
import urllib.request

SECTOR = 2048
_BITE = 256 * 1024
_MOST = 5000  # files on one disc. A real one has far fewer


class Unreadable(ValueError):
    """Not a disc, or a damaged one."""


def film(path):
    """The longest film on this disc: ([(where it begins, how long)], {files that describe it}).
    None when there is no film.
    """
    try:
        if path.startswith(("http://", "https://")):
            return _film(path, 0, 0)
        about = os.stat(path)
        return _film(path, about.st_size, about.st_mtime_ns)
    except OSError:
        return None


@functools.lru_cache(maxsize=500)
def _film(path, size, changed):
    reader = _Reader(path)
    try:
        return _longest(_files(reader), reader)
    except (Unreadable, struct.error, IndexError, KeyError, RecursionError):
        return None
    finally:
        reader.close()


def _longest(files, reader):
    """`files` is {path in capitals: [(begin, length)]}."""
    from . import discs
    titles = {}
    for name in files:
        folder, _, last = name.rpartition("/")
        if folder.endswith("VIDEO_TS") and discs.PART.match(last):
            titles.setdefault(folder + "/" + last[:6], []).append(name)
        elif folder.endswith("BDMV/STREAM") and last.endswith(".M2TS"):
            titles[name] = [name]
    if not titles:
        return None
    long = {
        title: sum(length for name in names for _, length in files[name])
        for title, names in titles.items()
    }
    best = max(sorted(long), key=long.get)
    begin = (
        best + "_0.IFO"
        if "VIDEO_TS" in best
        else best.replace("/STREAM/", "/CLIPINF/").replace(".M2TS", ".CLPI")
    )
    says = b"".join(reader.at(*piece) for piece in files.get(begin, [])[:1] if piece[1] < 5_000_000)
    return _joined(piece for name in sorted(titles[best]) for piece in files[name]), says


def _joined(pieces):
    """Pieces that lie behind each other are one piece."""
    whole = []
    for begin, length in pieces:
        if whole and sum(whole[-1]) == begin:
            whole[-1] = (whole[-1][0], whole[-1][1] + length)
        elif length:
            whole.append((begin, length))
    return whole


def _files(reader):
    try:
        found = _udf(reader)
    except (Unreadable, struct.error, IndexError, KeyError):
        found = {}
    return found or _iso9660(reader)


class _Reader:
    """Reads a few bytes anywhere in a file, here or on Put.io."""

    def __init__(self, path):
        self.path = path
        self.file = None if path.startswith(("http://", "https://")) else open(path, "rb")
        # the list of files lies close together, so it is read in larger bites
        self.near, self.nearby = 0, b""

    def at(self, begin, length):
        if not self.near <= begin <= begin + length <= self.near + len(self.nearby):
            if length > _BITE // 2:
                return self._from_disk(begin, length)
            self.near, self.nearby = begin, b""
            self.nearby = self._from_disk(begin, length, _BITE)
        return self.nearby[begin - self.near:begin - self.near + length]

    def _from_disk(self, begin, length, more=0):
        most = max(length, more)
        if self.file:
            self.file.seek(begin)
            data = self.file.read(most)
        else:
            asked = urllib.request.Request(
                self.path, headers={"Range": "bytes=%d-%d" % (begin, begin + most - 1)}
            )
            with urllib.request.urlopen(asked, timeout=20) as answer:
                if answer.status != 206:
                    raise Unreadable("no pieces here")
                data = answer.read(most)
        if len(data) < length:
            raise Unreadable("the image ends too early")
        return data

    def close(self):
        if self.file:
            self.file.close()


# ---------- ISO 9660 ----------
def _iso9660(reader):
    first = reader.at(16 * SECTOR, SECTOR)
    if first[1:6] != b"CD001":
        raise Unreadable("not a disc")
    found = {}
    _iso_folder(
        reader, struct.unpack_from("<I", first, 158)[0], struct.unpack_from("<I", first, 166)[0],
        "", found, 0
    )
    return found


def _iso_folder(reader, sector, length, name, found, deep):
    if deep > 8 or length > 10_000_000:
        raise Unreadable("too deep")
    data, at = reader.at(sector * SECTOR, length), 0
    while at < length:
        size = data[at]
        if not size:  # a record never crosses the border of a sector
            at = (at // SECTOR + 1) * SECTOR
            continue
        begin, long, flags, letters = *struct.unpack_from(
            "<I", data, at + 2
        ), *struct.unpack_from("<I", data, at + 10), data[at + 25], data[
            at + 32
        ]
        own = data[at + 33:at + 33 + letters]
        at += size
        if own in (b"\0", b"\1"):
            continue
        path = name + "/" + own.decode("latin-1").split(";")[0].upper()
        if flags & 2:
            _iso_folder(reader, begin, long, path, found, deep + 1)
        else:
            found.setdefault(path, []).append((begin * SECTOR, long))
        if len(found) > _MOST:
            raise Unreadable("too many files")


# ---------- UDF ----------
def _udf(reader):
    anchor = reader.at(256 * SECTOR, SECTOR)
    if _kind(anchor) != 2:
        raise Unreadable("no UDF")
    length, sector = struct.unpack_from("<II", anchor, 16)
    begins, volume = {}, None
    for number in range(min(length // SECTOR, 64)):
        part = reader.at((sector + number) * SECTOR, SECTOR)
        if _kind(part) == 5:
            begins[struct.unpack_from("<H", part, 22)[0]] = struct.unpack_from("<I", part, 188)[0]
        elif _kind(part) == 6:
            volume = part
        elif _kind(part) == 8:
            break
    if not volume or struct.unpack_from("<I", volume, 212)[0] != SECTOR:
        raise Unreadable("no volume")
    disc = _Udf(reader, begins, volume)
    files = disc.read(disc.long_place(volume, 248))
    if _kind(files) != 256:
        raise Unreadable("no list of files")
    found = {}
    disc.folder(disc.long_place(files, 400), "", found, 0)
    return found


def _kind(data):
    return struct.unpack_from("<H", data)[0]


class _Udf:
    def __init__(self, reader, begins, volume):
        self.reader, self.maps = reader, []
        at = 440
        for _ in range(struct.unpack_from("<I", volume, 268)[0]):
            if volume[at] == 1:
                self.maps.append(
                    [(begins[struct.unpack_from("<H", volume, at + 4)[0]] * SECTOR, 1 << 62)]
                )
            elif b"*UDF Metadata Partition" in volume[at + 4:at + 36]:
                # a Blu-ray keeps its list of files in a file of its own
                begin = begins[struct.unpack_from("<H", volume, at + 38)[0]] * SECTOR
                entry = reader.at(
                    begin + struct.unpack_from("<I", volume, at + 40)[0] * SECTOR, SECTOR
                )
                self.maps.append(
                    [(begin + place, length) for place, length in self.short_places(entry)]
                )
            else:
                raise Unreadable("an unknown kind of partition")
            at += volume[at + 1]

    def place(self, block, partition):
        """Where a block really is in the image."""
        left = block * SECTOR
        for begin, length in self.maps[partition]:
            if left < length:
                return begin + left
            left -= length
        raise Unreadable("outside of the disc")

    def long_place(self, data, at):
        return self.place(*struct.unpack_from("<IH", data, at + 4))

    def read(self, place):
        return self.reader.at(place, SECTOR)

    @staticmethod
    def _lists(entry):
        """(the kind of the lists, where they begin, their length) in the entry of a file."""
        if _kind(entry) not in (261, 266):
            raise Unreadable("no entry")
        base = 176 if _kind(entry) == 261 else 216
        more, length = struct.unpack_from("<II", entry, base - 8)
        return struct.unpack_from("<H", entry, 34)[0] & 7, base + more, length

    def short_places(self, entry):
        """[(place in the partition, length)], for a file that lies in the same partition."""
        kind, at, length = self._lists(entry)
        if kind != 0:
            raise Unreadable("an unknown kind of list")
        found = []
        for each in range(at, min(at + length, SECTOR - 7), 8):
            size, block = struct.unpack_from("<II", entry, each)
            if not size & 0x3FFFFFFF:
                break
            found.append((block * SECTOR, size & 0x3FFFFFFF))
        return found

    def pieces(self, place, partition):
        """Where the bytes of a file are: [(begin, length)]. Small ones lie inside their own entry.
        """
        entry = self.read(place)
        kind, at, length = self._lists(entry)
        left = struct.unpack_from("<Q", entry, 56)[0]
        if kind == 3:
            return [(place + at, min(length, left))]
        if kind not in (0, 1):
            raise Unreadable("an unknown kind of list")
        found, step, end, turns = [], 16 if kind else 8, at + length, 0
        while at + step <= end and left > 0:
            size, block = struct.unpack_from("<II", entry, at)
            where = (
                self.place(block, struct.unpack_from("<H", entry, at + 8)[0] if kind else partition)
                if size & 0x3FFFFFFF
                else 0
            )
            at += step
            if size >> 30 == 3:  # the list goes on somewhere else
                entry, turns = self.read(where), turns + 1
                if _kind(entry) != 258 or turns > 1000:
                    raise Unreadable("a broken list")
                at, end = 24, 24 + struct.unpack_from("<I", entry, 20)[0]
                continue
            size = min(size & 0x3FFFFFFF, left)
            if not size:
                break
            found.append((where, size))
            left -= size
        return found

    def folder(self, place, name, found, deep):
        if deep > 8:
            raise Unreadable("too deep")
        partition = self._partition_of(place)
        data = b"".join(
            self.reader.at(begin, length)
            for begin, length in self.pieces(place, partition)
            if length < 10_000_000
        )
        at = 0
        while at + 38 <= len(data) and _kind(data[at:]) == 257:
            flags, letters = data[at + 18], data[at + 19]
            more = struct.unpack_from("<H", data, at + 36)[0]
            own = data[at + 38 + more:at + 38 + more + letters]
            block, where = struct.unpack_from("<IH", data, at + 24)
            at += (38 + more + letters + 3) // 4 * 4
            if flags & 12 or not own:  # deleted, or the folder above
                continue
            path = (
                name
                + "/"
                + own[1:].decode("utf-16-be" if own[0] == 16 else "latin-1", "replace").upper()
            )
            there = self.place(block, where)
            if flags & 2:
                self.folder(there, path, found, deep + 1)
            elif path.endswith((".VOB", ".M2TS", ".IFO", ".CLPI")):  # the rest is of no use here
                found[path] = self.pieces(there, where)
            if len(found) > _MOST:
                raise Unreadable("too many files")

    def _partition_of(self, place):
        """The last partition that this place lies in: the one with the list of files lies inside
        the other.
        """
        for number in reversed(range(len(self.maps))):
            if any(begin <= place < begin + length for begin, length in self.maps[number]):
                return number
        raise Unreadable("outside of the disc")
