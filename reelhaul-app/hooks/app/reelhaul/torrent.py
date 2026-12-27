"""Turns a torrent file into a magnet link."""
import hashlib
import urllib.parse

LARGEST = 10 * 1000 ** 2
_DEEPEST = 30


def magnet(identity, name, trackers=()):
    return "magnet:?xt=urn:btih:%s&%s" % (identity.lower(), urllib.parse.urlencode(
        [("dn", name)] + [("tr", tracker) for tracker in trackers]))


def read(data):
    """The magnet link of a torrent file. Raises ValueError for anything else."""
    if len(data) > LARGEST or data[:1] != b"d":
        raise ValueError("not a torrent file")
    places = {}
    content, _ = _value(data, 0, places, 0)
    start, end = places[b"info"]
    lists = content.get(b"announce-list") or []
    trackers = (
        [content.get(b"announce")]
        + [tracker for tier in lists if isinstance(tier, list) for tracker in tier]
    )
    texts = dict.fromkeys(
        t.decode("utf-8", "replace") for t in trackers if isinstance(t, bytes) and t
    )
    name = content[b"info"][b"name"].decode("utf-8", "replace")
    return magnet(hashlib.sha1(data[start:end]).hexdigest(), name, list(texts)[:20])


def _value(data, at, places, depth):
    """(value, where it ends). `places` notes where each value of the outermost dictionary stands.
    """
    if depth > _DEEPEST:
        raise ValueError("too deep")
    kind = data[at:at + 1]
    if kind == b"i":
        end = data.index(b"e", at)
        return int(data[at + 1:end]), end + 1
    if kind == b"l":
        found, at = [], at + 1
        while data[at:at + 1] != b"e":
            value, at = _value(data, at, None, depth + 1)
            found.append(value)
        return found, at + 1
    if kind == b"d":
        found, at = {}, at + 1
        while data[at:at + 1] != b"e":
            key, start = _value(data, at, None, depth + 1)
            found[key], at = _value(data, start, None, depth + 1)
            if places is not None:
                places[key] = (start, at)
        return found, at + 1
    colon = data.index(b":", at, at + 12)
    end = colon + 1 + int(data[at:colon])
    if not data[at:colon].isdigit() or end > len(data):
        raise ValueError("damaged")
    return data[colon + 1:end], end
