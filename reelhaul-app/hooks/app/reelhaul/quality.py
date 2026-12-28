"""What a film really holds: Dolby Vision, a bright picture, Atmos, lossless sound. Read from what
ffmpeg says, so nothing is guessed from a name.
"""
import re

# and every pcm, and DTS with its master track
_LOSSLESS = {"truehd", "mlp", "flac", "alac", "wavpack", "tta"}
_AROUND = {"5.1", "6.1", "7.1", "quad", "5.0"}


def dolby(line):
    """The Dolby Vision profile in a line about a picture, or None."""
    found = re.search(r"DOVI configuration record:.*?profile: (\d+)", line)
    return int(found[1]) if found else None


def picture(video):
    """"dolby", "bright" or nothing."""
    if video.get("dolby") is not None:
        return "dolby"
    return "bright" if re.search(r"smpte2084|arib-std-b67", video["rest"]) else ""


def channels(sound):
    """"7.1", "5.1", "stereo", or nothing when the track does not say."""
    found = re.search(r"\bHz, (quad|mono|stereo|\d\.\d)", sound["rest"])
    return found[1] if found else ""


def around(sound):
    """More than two speakers."""
    return channels(sound) in _AROUND


# newer pictures, which some screens show by themselves. Then nobody has to make them anew
_SEES = ("av1", "vp9")
# what a page calls them
_TAKES = {"eac3": "ec-3", "ac3": "ac-3", "aac": "aac", "alac": "alac", "flac": "flac"}

# some kinds come in crumbs of 40 samples. FLAC made of crumbs does not play on a Mac or an iPhone
BLOCKS = "asetnsamples=4096:p=0"


def ears(body):
    """What a page says that it can play: {"around": true, "takes": ["flac", "ec-3"]}. A page from
    before this version says nothing, and gets what it always got.
    """
    takes = body.get("takes")
    return tuple(
        sorted(
            {
                each
                for each in (takes if isinstance(takes, list) else [])
                if each in _TAKES.values() or each in _SEES
            }
            | ({"many"} if body.get("around") is True else set())
        )
    )


def untouched(sound, ears):
    """This screen plays the track as it is in the file, so nobody touches it. Dolby Atmos stays
    Atmos this way.
    """
    name = _TAKES.get(sound["codec"])
    if name not in ears or name == "flac" and _rate(sound) > 48000:
        return False
    if name == "aac":  # the simple kind, which every browser knows by the same name
        return bool(re.match(r" \(LC\)", sound["rest"])) and (not around(sound) or "many" in ears)
    return name in ("ec-3", "ac-3") or not around(sound) or "many" in ears


def _rate(sound):
    found = re.search(r"\b(\d+) Hz", sound["rest"])
    return int(found[1]) if found else 48000


# some kinds from 1995 do not say when they sound. Then the samples are counted
_COUNT = "asetpts=N/SR/TB"
# sound that begins later than the picture gets silence before it. Chrome waits for ever without
_FILL = "aresample=async=1:first_pts=0"


def clear(sound):
    """Voices forward, everything else a little back, and always the same: nothing listens along
    and turns the volume, or the voices would sink after every explosion. In a film for a whole room
    the voices have a speaker of their own, the third. In a film for two they are what both sides
    share. No side adds up to more than one, so nothing can crack.
    """
    kind = channels(sound)
    mix = {
        "5.1": "c0=.5*c2+.3*c0+.15*c4+.05*c3|c1=.5*c2+.3*c1+.15*c5+.05*c3",
        "7.1": "c0=.5*c2+.3*c0+.08*c4+.07*c6+.05*c3|c1=.5*c2+.3*c1+.08*c5+.07*c7+.05*c3",
        "6.1": "c0=.5*c2+.3*c0+.05*c4+.1*c5+.05*c3|c1=.5*c2+.3*c1+.05*c4+.1*c6+.05*c3",
        "5.0": "c0=.5*c2+.3*c0+.2*c3|c1=.5*c2+.3*c1+.2*c4",
        "stereo": "c0=.75*c0+.25*c1|c1=.75*c1+.25*c0",
    }.get(kind)
    return (["pan=stereo|" + mix] if mix else []) + ["aresample=48000"]


def way(sound, ears, plain, first=False):
    """How a track leaves for a page: as it is, or else made into FLAC, which loses nothing. `plain`
    is the sound every screen knows, for one that knows no better.
    `first` is the very beginning of a film.
    """
    begin = [_COUNT] if sound["codec"] in ("ra_144", "ra_288", "sipr") else [_FILL] if first else []
    if "clear" in ears:
        return [
            "-af",
            ",".join(begin + clear(sound)),
            "-c:a",
            plain,
            "-b:a",
            "192k",
            "-ac",
            "2",
            "-ar",
            "48000",
        ]
    if untouched(sound, ears):
        # a recording of television wraps this kind differently
        return ["-c:a", "copy"] + (["-bsf:a", "aac_adtstoasc"] if sound["codec"] == "aac" else [])
    # and Apple's player stands still with the sound of a telephone
    calm = ["-ar", "48000"] if not 22050 <= _rate(sound) <= 48000 else []
    wide = around(sound) and "many" in ears
    if "flac" not in ears:
        return (
            ["-c:a", plain, "-b:a", "384k" if wide else "192k", "-ac", "6" if wide else "2"]
            + (["-af", ",".join(begin)] if begin else [])
            + calm
        )
    fine = "24 bit" in sound["rest"] or re.search(r"\b(?:fltp?|s32p?|dblp?)\b", sound["rest"])
    return (
        ["-af", ",".join(begin + [BLOCKS]), "-c:a", "flac", "-sample_fmt", "s32" if fine else "s16"]
        + ([] if wide or channels(sound) in ("mono", "stereo") else ["-ac", "2"])
        + calm
    )


def sound_of(sound):
    """{"atmos", "lossless", "channels"} for one track."""
    codec, rest = sound["codec"], sound["rest"]
    return {
        "atmos": "Atmos" in rest,
        "lossless": codec in _LOSSLESS or codec.startswith(
            "pcm_"
        ) or codec == "dts" and "DTS-HD MA" in rest,
        "channels": channels(sound),
    }


def of(found, sound):
    """What is in a film, for the page of a screen that plays it as it is."""
    return dict(
        {"picture": picture(found["video"][0])},
        **(sound_of(sound) if sound else {"atmos": False, "lossless": False, "channels": ""})
    )
