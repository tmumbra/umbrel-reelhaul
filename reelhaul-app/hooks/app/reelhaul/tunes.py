"""Finds the tune that the episodes of a season share, so it can be skipped: at the beginning, and
again at the end.

ffmpeg draws the sound of a few minutes as one narrow picture, ten columns for every second. Every
column becomes a number of 32 bits
that says where the sound is stronger than usual, and that number is nearly the same wherever the
same tune plays.
Two episodes are laid beside each other in every possible way. Where the numbers agree for a while,
there is the tune.
"""
import shutil
import subprocess

from . import discs

PER_SECOND = 10
_RATE = 8000
_BANDS = 33
_BLOCK = 40      # columns that are compared as one: four seconds
_STEP = 10       # and how far the next one lies
# the same tune when fewer bits than this differ. Two that have nothing in common differ in half of
# them
_SAME = 0.33
_LEAST = 12      # seconds. Anything shorter is a sound effect, not a tune
_MOST = 200
_QUIET = 12      # a column this dark says nothing


def listen(ffmpeg, path, start, seconds):
    """The numbers of this piece of sound, or an empty list. The piece must lie wholly inside the
    film. Five minutes take a fraction of a second.
    """
    columns = int(seconds * PER_SECOND)
    draw = (
        "[0:a:0]aresample=%d,aformat=sample_fmts=fltp:channel_layouts=mono,atrim=end_sample=%d,"
        "showspectrumpic=s=%dx512:legend=0:color=intensity:scale=5thrt:fscale=log:start=250:stop=3400:win_func=hann,"
        "format=gray,scale=%d:%d:flags=area[v]" % (_RATE, columns * _RATE // PER_SECOND, columns, columns, _BANDS)
    )
    done = subprocess.run(
        [
            shutil.which("nice") or "nice",
            "-n",
            "19",
            ffmpeg,
            "-hide_banner",
            "-nostdin",
            "-loglevel",
            "error",
            "-threads",
            "1",
            "-ss",
            "%.2f" % start,
            "-t",
            "%.2f" % (seconds + 2),
            "-vn",
            "-sn",
            "-dn",
            "-i",
            discs.whole(path),
            "-filter_complex_threads",
            "1",
            "-filter_complex",
            draw,
            "-map",
            "[v]",
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "gray",
            "-",
        ],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=240,
    )
    return numbers(done.stdout, columns)


def _smooth(row, around):
    sums, total = [0], 0
    for value in row:
        total += value
        sums.append(total)
    size = len(row)
    return [
        (sums[min(size, i + around + 1)] - sums[max(0, i - around)]) / (
            min(size, i + around + 1) - max(0, i - around)
        )
        for i in range(size)
    ]


def numbers(picture, columns):
    """One number for every column. A quiet column gets 0."""
    if len(picture) < columns * _BANDS:
        return []
    rows = [picture[band * columns:(band + 1) * columns] for band in range(_BANDS)]
    result = [0] * columns
    for band in range(_BANDS - 1):
        step = _smooth([a - b for a, b in zip(rows[band], rows[band + 1])], 1)
        usual = _smooth(step, 40)
        bit = 1 << band
        for i in range(columns):
            if step[i] > usual[i]:
                result[i] |= bit
    for i in range(columns):
        if sum(row[i] for row in rows) < _QUIET * _BANDS:
            result[i] = 0
    return result


_count = getattr(int, "bit_count", None) or (lambda number: bin(number).count("1"))


def _blocks(sound, step):
    """[(place, one long number)] for every `step` columns. Blocks that are mostly quiet are left
    out.
    """
    found, whole = [], (1 << 32 * _BLOCK) - 1
    long = (
        sum(number << 32 * i for i, number in enumerate(sound))
        if len(sound) < 400
        else int.from_bytes(b"".join(number.to_bytes(4, "little") for number in sound), "little")
    )
    for place in range(0, len(sound) - _BLOCK + 1, step):
        if sum(not number for number in sound[place:place + _BLOCK]) < _BLOCK // 4:
            found.append((place, long >> 32 * place & whole))
    return found


def shared(one, two):
    """[(begin, end, how far it lies in the other)] in columns of `one`: the pieces of sound that
    both have. The longest first.
    """
    most = int(_SAME * 32 * _BLOCK)
    theirs, ways = _blocks(two, 1), {}
    for place, mine in _blocks(one, _STEP):
        best = min(((_count(mine ^ other), there) for there, other in theirs), default=(most, 0))
        if best[0] < most:
            ways.setdefault(best[1] - place, []).append(place)
    joined = {}
    for way in sorted(ways):  # a tune that lies half a column further is the same one
        near = next((known for known in joined if abs(known - way) <= 2), None)
        joined.setdefault(way if near is None else near, []).extend(ways[way])
    found = []
    for way, places in joined.items():
        if len(places) >= 3:
            found += _runs(one, two, way, min(places), max(places) + _BLOCK)
    return sorted(found, key=lambda run: run[0] - run[1])


def _runs(one, two, way, first, last):
    """Where exactly both sound the same when one is laid `way` columns further."""
    first, last = max(0, -way, first - 60), min(len(one), len(two) - way, last + 60)
    differ = _smooth(
        [
            _count(one[i] ^ two[i + way]) if one[i] and two[i + way] else 14
            for i in range(first, last)
        ],
        7,
    )
    runs, begin, gap = [], None, 0
    for i, value in enumerate(differ + [32] * 31):
        if value < 11.5:
            begin, gap, end = i if begin is None else begin, 0, i
        elif begin is not None:
            gap += 1
            if gap > 30:
                if _LEAST * PER_SECOND <= end - begin <= _MOST * PER_SECOND:
                    runs.append((first + begin, first + end + 1, way))
                begin = None
    return runs
