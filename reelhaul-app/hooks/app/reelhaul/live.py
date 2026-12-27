"""Live channels from the lists that the user adds by link. Reelhaul brings no list, and never looks
for one.

A channel can have other streams in reserve. When the one that plays stops, Reelhaul goes on with
the next by itself.
Nothing is recorded: only the last minutes are kept while somebody watches, so a pause works.
"""
import gzip
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor

from . import paths, pieces, watch
from .net import USER_AGENT, Problem
from .state import STATE_DIR, load, save

CACHE = os.path.join(STATE_DIR, "live")
_SAFE = re.compile(r"^(index\.m3u8|init\.mp4|part\d{5}\.m4s)$")
_LARGEST = 60_000_000     # bytes of one list
_PAGE = 60                # channels in one answer
# seconds without a new picture until a stream counts as stopped: at its start, and later
_START, _STILL = 14, 6
_LOOK = 600               # seconds between two looks at a followed YouTube channel
_MOST = 8                 # streams that play at once: four on one screen, and four on another
_LEFT = 45                # seconds after which a channel that nobody watches ends
_DAY = 86400
BEFORE = 600              # the streams of a match are checked this many seconds before it starts
# a list may hold films too, and those are not live
_FILMS = re.compile(r"(?i)/(?:movie|series|vod)/|\.(?:mp4|mkv|avi|m4v|mov)(?:\?|$)")

_saved = {
    "lists": [],
    "favourites": [],
    "reserve": {},
    "matches": [],
    "links": {},
    "names": {},
    "hidden": {"groups": [], "streams": []},
    "live": {},
    "eyes": [],
}
_channels = {}   # id -> {"id", "name", "group", "url", "list", "agent", "from"}
_same = {}       # compared name -> ids of the channels with that name
_watching = {}   # id -> one channel that plays
_lock = threading.RLock()
_playing = threading.RLock()  # for the channels that play: the page must not wait while one opens


def ready():
    return watch.ready()


# ---------- the lists ----------
def restore():
    _saved.update({name: value for name, value in load("live.json").items() if name in _saved})
    shutil.rmtree(CACHE, ignore_errors=True)
    for each in _saved["lists"]:
        each.setdefault("problem", "")
        _put(each, load("channels-%s.json" % each["id"]).get("channels", []))
    _channels.update(_saved["links"])  # backup links that belong to one stream only


def _save():
    save("live.json", _saved)


def _put(each, rows):
    """These are the channels of one list now."""
    with _lock:
        for key in [key for key, row in _channels.items() if row["list"] == each["id"]]:
            del _channels[key]
        for row in rows:
            _channels.setdefault(row["id"], dict(row, list=each["id"]))
        _same.clear()
        for row in _channels.values():
            if row.get("of"):
                continue
            _same.setdefault(alike(row["name"]), []).append(row["id"])
        each["count"] = sum(row["list"] == each["id"] for row in _channels.values())


def alike(name):
    """What two names of one channel have in common: "UK: Example Sport 1 FHD" and "Example Sport 1
    (Backup)" are the same.
    """
    name = re.sub(r"^\s*(?:\|?[A-Z]{2,3}\|?\s*[:|\-]\s*|\[[A-Z]{2,3}\]\s*)", "", name)
    name = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", name)
    name = re.sub(
        r"(?i)\b(?:u?hd|fhd|sd|4k|8k|hevc|h ?26[45]|\d{3,4}[pi]|\d\d ?fps|raw|vip|backup|alt|multi)\b|[◉●ᴴᴰ⁴ᴷ]",
        " ",
        name,
    )
    return re.sub(r"[\W_]+", "", name.lower())


def _link(text):
    link = str(text or "").strip()
    if not re.match(r"(?i)^https?://[^\s/]+", link) or re.search(r"\s", link) or len(link) > 4000:
        raise Problem("Paste a link that starts with http")
    return link


def _open_link(url, seconds=20, **headers):
    request = urllib.request.Request(
        urllib.parse.quote(url, safe="%/:=&?~#+!$,;'@()*[]"),
        headers=dict({"User-Agent": USER_AGENT}, **headers),
    )
    return urllib.request.urlopen(request, timeout=seconds)


def add(body):
    """Add a list, or one stream. What it is, the link itself says."""
    if not ready():
        raise Problem("The player is missing, so streams cannot play here")
    links = list(dict.fromkeys(_link(url) for url in body.get("urls") or [body.get("url")]))
    if len(links) > 1:
        return _add_show(links, str(body.get("name") or "").strip()[:80])
    url = links[0]
    if any(each["url"] == url for each in _saved["lists"]):
        raise Problem("You have this one already")
    web = embedded(url)
    each = {
        "id": hashlib.sha256(url.encode()).hexdigest()[:12],
        "url": url,
        "name": str(body.get("name") or "").strip()[:80] or _site(url),
        "at": 0,
        "count": 0,
        "problem": "",
    }
    if web:
        _known_as(web)
    if web and web["web"].get("channel") and web["id"] in _channels:
        raise Problem("You follow %s already" % _name(_channels[web["id"]]))
    rows = [web] if web else _read(each)
    known = _channels.get(rows[0]["id"]) if len(rows) == 1 else None
    # it is in a longer list already: it still gets its own line on top, with the name from there
    if known:
        rows = [
            dict(
                rows[0],
                id=hashlib.sha256(("own " + url).encode()).hexdigest()[:12],
                name=known["name"],
                group=known["group"],
                agent=known["agent"],
            )
        ]
        rows[0]["from"] = known["from"]
    if len(rows) == 1 and not body.get("name"):
        each["name"] = rows[0]["name"]
    if len(rows) == 1 and body.get("name"):
        rows[0]["name"] = each["name"]
    each.update(at=time.time(), one=len(rows) == 1, logos=True)
    with _lock:
        _saved["lists"].append(each)
        _put(each, rows)
        save("channels-%s.json" % each["id"], {"channels": rows})
        _save()
    return {
        "name": each["name"],
        "count": each["count"],
        "channel": rows[0]["id"] if len(rows) == 1 else "",
        "follow": bool(web and web["web"].get("channel")),
    }


class _Wrong(Problem):
    """This link can never be a stream. Any other problem may be gone when the match starts."""


def _look(url):
    """One link for a show: (what is known about it, whether it answers now). A stream that is not
    on yet is welcome too.
    """
    row = embedded(url)
    if row:
        _known_as(row)
        return row, True
    known = next((each for each in list(_channels.values()) if each["url"] == url), None)
    row = dict(
        known or {"group": "", "agent": "", "from": ""},
        name=known["name"] if known else _site(url),
        url=url,
    )
    try:
        rows = _read(row)
    except _Wrong:
        raise
    except Problem:
        return row, False
    if len(rows) > 1:
        raise Problem(
            "%s is a whole list. Add it on its own, then pick streams from it." % _site(url)
        )
    return (row if rows[0]["url"] == url else rows[0]), True


def _look_all(links):
    with ThreadPoolExecutor(8) as several:
        return list(several.map(_look, links))


def _add_show(links, name):
    """Several links for one show. The first one plays, and the others wait."""
    found = _look_all(links)
    # YouTube cannot tell when it stops, so it comes last
    found.sort(key=lambda pair: bool(pair[0].get("web")))
    first = found[0][0]
    each = {
        "id": uuid.uuid4().hex[:12],
        "url": first["url"],
        "name": name or _name(first),
        "at": time.time(),
        "count": 0,
        "problem": "",
        "one": True,
    }
    row = {
        key: first.get(key)
        for key in ("group", "url", "agent", "from", "web")
        if first.get(key) is not None
    }
    row.update(id=uuid.uuid4().hex[:12], name=each["name"])
    with _lock:
        _saved["lists"].append(each)
        _put(each, [row])
        save("channels-%s.json" % each["id"], {"channels": [row]})
        _keep_links(row["id"], [pair[0] for pair in found[1:]], [])
    return {
        "name": each["name"],
        "count": 1,
        "channel": row["id"],
        "links": len(found),
        "good": sum(pair[1] for pair in found),
    }


def _keep_links(key, rows, before):
    """These links are backups of one stream, after the ones it had."""
    order = list(before)
    for row in rows:
        link = {
            name: row.get(name)
            for name in ("name", "group", "url", "agent", "from", "web")
            if row.get(name) is not None
        }
        link.update(
            id=hashlib.sha256(("%s %s" % (key, row["url"])).encode()).hexdigest()[:12],
            list="",
            of=key,
        )
        _saved["links"][link["id"]] = _channels[link["id"]] = link
        if link["id"] not in order:
            order.append(link["id"])
    _saved["reserve"][key] = order
    _save()


def back_up(body):
    """More links for a stream that is there already."""
    row = _channel(body.get("id"))
    found = _look_all(list(dict.fromkeys(_link(url) for url in body.get("urls") or [])))
    with _lock:
        _keep_links(
            row["id"],
            [pair[0] for pair in found if pair[0]["url"] != row["url"]],
            reserve(row["id"]),
        )
    return dict(streams(row["id"]), good=sum(pair[1] for pair in found), new=len(found))


def _site(url):
    return re.sub(r"^www\.", "", urllib.parse.urlparse(url).hostname or "Stream")


def _known_as(row):
    """The name that YouTube has for a video or a channel. A channel that does not exist is said at
    once.
    """
    if row["web"].get("channel"):
        found = _look_at(row["web"]["channel"])
        row["name"] = found["name"] or row["name"]
        with _lock:
            _saved["live"][row["id"]] = dict(found, at=time.time(), began=0)
    elif row["web"]["site"] == "YouTube":
        row["name"] = _title(row["url"]) or row["name"]


# ---------- YouTube channels ----------
def _look_at(channel):
    """What is live on this YouTube channel now: {"video", "title", "name", "on", "starts"}. It is
    the public page that everybody sees.
    """
    try:
        with _open_link(
            "https://www.youtube.com/%s/live" % channel,
            12,
            **{"Accept-Language": "en", "Accept-Encoding": "gzip"}
        ) as answer:
            data = answer.read(8_000_000)
        page = (
            gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data
        ).decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        raise _Wrong("YouTube does not know this channel") if error.code == 404 else Problem(
            "YouTube does not answer now"
        )
    except (OSError, ValueError, EOFError):
        raise Problem("YouTube does not answer now")

    def part(pattern):
        found = re.search(pattern, page)
        return html.unescape(found[1]).strip() if found else ""
    if not part(r'rel="canonical" href="([^"]+)'):
        # a page that asks for a press first, or something new
        raise Problem("YouTube does not answer now")
    video, title = part(
        r'rel="canonical" href="https://www\.youtube\.com/watch\?v=([\w-]{11})"'
    ), part(r'property="og:title" content="([^"]*)')
    if not video:
        return {"video": "", "title": "", "name": _line(title)[:80], "on": False, "starts": 0}
    about = _about("https://www.youtube.com/watch?v=" + video)
    on = (
        part(r'"playabilityStatus":\{"status":"(\w+)"') == "OK"
        and part(r'"isLiveNow":(\w+)') != "false"
        and '"isLive":true' in page
    )
    return {
        "video": video,
        "title": _line(title or about.get("title") or "")[:120],
        "name": _line(about.get("author_name") or "")[:80],
        "on": on,
        "starts": 0 if on else int(part(r'"scheduledStartTime":"(\d{9,11})"') or 0),
    }


def _look_again(key):
    """Look at one followed channel. If YouTube does not answer, what was known stays."""
    row, before = _channels[key], _saved["live"].get(key) or {}
    try:
        found = _look_at(row["web"]["channel"])
    except Problem:
        found = {name: before.get(name, "") for name in ("video", "title", "name", "on", "starts")}
    fresh = (
        found["on"]
        and before.get("at")
        and found["video"] != (before.get("video") if before.get("on") else before.get("seen"))
    )
    now = dict(
        found,
        at=time.time(),
        began=time.time() if fresh else before.get("began", 0) if found["on"] else 0,
        seen=found["video"] if found["on"] else before.get("seen", ""),
    )
    with _lock:
        if key in _channels:
            _saved["live"][key] = now
            _save()
    return now


def _web(row, look=False):
    """What the player of the site shows for this stream. None when a channel is not live now."""
    web = row["web"]
    if not web.get("channel"):
        return web
    now = _saved["live"].get(row["id"]) or {}
    if look and time.time() - now.get("at", 0) > 60:
        now = _look_again(row["id"])
    return {"site": web["site"], "id": now["video"]} if now.get("on") else None


def follow(body):
    """Follow the YouTube channel that a video belongs to."""
    row = _channel(body.get("id"))
    about = _about(row["url"]) if (row.get("web") or {}).get("site") == "YouTube" else {}
    if not about.get("author_url"):
        raise Problem("YouTube does not say whose video this is")
    return add({"url": about["author_url"]})


def _title(url):
    """The name of a YouTube video, from YouTube itself. Without it every video would have the same
    name.
    """
    return _line(str(_about(url).get("title") or "")).strip()[:80]


def _about(url):
    """What YouTube tells every website about a video: its title, and whose it is."""
    try:
        with _open_link(
            "https://www.youtube.com/oembed?" + urllib.parse.urlencode(
                {"url": url, "format": "json"}
            ),
            5,
        ) as answer:
            found = json.loads(answer.read(20_000))
            return found if isinstance(found, dict) else {}
    except (OSError, ValueError):
        return {}


def embedded(url):
    """A live video on YouTube or Twitch plays in the site's own player. None for any other link."""
    parts = urllib.parse.urlparse(url)
    host, path = re.sub(r"^(?:www|m)\.", "", (parts.hostname or "").lower()), parts.path.strip("/")
    site = video = ""
    if host in ("youtube.com", "youtu.be"):
        found = (
            urllib.parse.parse_qs(parts.query).get("v", [""])[0]
            or (
                path
                if host == "youtu.be"
                else path.split("/")[1]
                if path.startswith(("live/", "embed/"))
                else ""
            )
        )
        site, video = "YouTube", found if re.fullmatch(r"[\w-]{11}", found) else ""
        channel = (
            re.match(
                r"(@[^/?#\s]{2,60}|(?:channel|c|user)/[^/?#\s]{2,80})(?:/|$)",
                urllib.parse.unquote(path),
            )
            if not video and host != "youtu.be"
            else None
        )
        if channel:  # a whole channel: it plays whatever is live there
            return {
                "id": hashlib.sha256(("youtube " + channel[1].lower()).encode()).hexdigest()[:12],
                "name": channel[1].split("/")[-1].lstrip("@"),
                "group": site,
                "url": "https://www.youtube.com/" + channel[1],
                "agent": "",
                "from": "",
                "web": {"site": site, "id": "", "channel": channel[1]},
            }
    elif host == "twitch.tv":
        site, video = "Twitch", path if re.fullmatch(r"\w{3,30}", path) else ""
    if not site:
        return None
    if not video:
        raise Problem("Copy the link of a live video or a channel on %s" % site)
    return {
        "id": hashlib.sha256(url.encode()).hexdigest()[:12],
        "name": video if site == "Twitch" else "Live on YouTube",
        "group": site,
        "url": url,
        "agent": "",
        "from": "",
        "web": {"site": site, "id": video},
    }


def _read(each):
    """Fetch one list: its channels. A link that is a stream itself is one channel."""
    try:
        with _open_link(each["url"]) as answer:
            head = answer.read(4096)
            text = head.lstrip(b"\xef\xbb\xbf \r\n")
            if text.startswith(b"#EXTM3U") or b"#EXTINF" in text:
                data = head + answer.read(_LARGEST)
                if len(data) >= _LARGEST:
                    raise Problem("This list is too large")
                text = data.decode("utf-8", "replace")
                if "#EXT-X-" not in text[:100_000]:
                    rows = parse(text, each["url"])
                    if not rows:
                        raise Problem("There are no live streams in this list")
                    return rows
            elif text[:1] == b"<" or text[:1] == b"{" or not text:
                raise _Wrong("This link is a web page, not a stream or a list")
    except Problem:
        raise
    except urllib.error.HTTPError as error:
        raise Problem(
            "The list was refused (%d). The link may have ended." % error.code
            if error.code in (401, 403, 404, 410)
            else "The site of this list answered with error %d" % error.code
        )
    except (OSError, ValueError):
        raise Problem("This link does not answer")
    return [
        {
            "id": hashlib.sha256(each["url"].encode()).hexdigest()[:12],
            "name": each["name"],
            "group": "",
            "url": each["url"],
            "agent": "",
            "from": "",
        }
    ]


def parse(text, base=""):
    """The channels in the text of an M3U list."""
    rows, said, taken = [], {}, set()
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("#EXTINF"):
            facts = dict(re.findall(r'([\w-]+)="([^"]*)"', line))
            name = re.sub(r'^#EXTINF:[^,"]*(?:"[^"]*"[^,"]*)*,', "", line).strip()
            said = {
                "name": (name if name != line else "") or facts.get("tvg-name", ""),
                "group": facts.get("group-title", "").strip(),
                "agent": facts.get("user-agent", ""),
                "from": facts.get("referrer", ""),
                "logo": facts.get("tvg-logo", "").strip(),
            }
        elif line.startswith("#EXTGRP:"):
            said["group"] = said.get("group") or line[8:].strip()
        elif line.lower().startswith("#extvlcopt:"):
            key, _, value = line[11:].partition("=")
            said.update(
                {
                    "http-user-agent": {"agent": value}, "http-referrer": {"from": value}
                }.get(key.lower(), {})
            )
        elif line and not line.startswith("#"):
            url = urllib.parse.urljoin(base, line.split("|")[0])
            if re.match(r"(?i)^https?://", url) and not _FILMS.search(url) and url not in taken:
                taken.add(url)
                rows.append(
                    {
                        "id": hashlib.sha256(url.encode()).hexdigest()[:12],
                        "name": (said.get("name") or _site(url))[:120],
                        "group": said.get("group", "")[:80],
                        "url": url,
                        "agent": _line(said.get("agent")),
                        "from": _line(said.get("from")),
                        "logo": said["logo"] if re.match(
                            r"(?i)^https?://\S{4,900}$", said.get("logo") or ""
                        ) else "",
                    }
                )
            said = {}
    return rows


def _line(text):
    return re.sub(r"[\x00-\x1f]", "", text or "")[:300]


_removed = {}  # the last list that was taken away, for Undo. Only until Reelhaul stops


def remove(list_id):
    with _lock:
        each = _list(list_id)
        rows = [row for row in _channels.values() if row["list"] == each["id"]]
        _removed.clear()
        _removed.update(
            list=each,
            place=_saved["lists"].index(each),
            rows=rows,
            links=dict(_saved["links"]),
            kept={
                name: {
                    row["id"]: _saved[name][row["id"]] for row in rows if row["id"] in _saved[name]
                }
                for name in ("reserve", "names", "live")
            },
        )
        _saved["lists"].remove(each)
        gone = (
            [row["id"] for row in _channels.values() if row["list"] == each["id"]]
            if each.get("one")
            else []
        )
        _put(each, [])
        for key in gone:
            _drop_links(key, [])
            for kept in (_saved["reserve"], _saved["names"], _saved["live"]):
                kept.pop(key, None)
        try:
            os.remove(os.path.join(STATE_DIR, "channels-%s.json" % each["id"]))
        except OSError:
            pass
        _save()
    return each["name"]


def bring_back(list_id):
    """Undo: the list as it was, with its names and backups. The page never needs to know its
    address.
    """
    with _lock:
        if (
            not _removed
            or _removed["list"]["id"] != list_id
            or any(each["id"] == list_id for each in _saved["lists"])
        ):
            raise Problem("Too late, it has really left. Add its link again")
        each = _removed["list"]
        _saved["lists"].insert(_removed["place"], each)
        _put(each, _removed["rows"])
        for name, kept in _removed["kept"].items():
            _saved[name].update(kept)
        for link, row in _removed["links"].items():
            if link not in _saved["links"] and row["of"] in {row["id"] for row in _removed["rows"]}:
                _saved["links"][link] = _channels[link] = row
        save("channels-%s.json" % each["id"], {"channels": _removed["rows"]})
        _save()
        _removed.clear()


def _drop_links(key, chosen):
    """Backup links of this stream that nobody chose any more."""
    for link in [
        link for link, row in _saved["links"].items() if row["of"] == key and link not in chosen
    ]:
        del _saved["links"][link]
        _channels.pop(link, None)


def _list(list_id):
    each = next((each for each in _saved["lists"] if each["id"] == list_id), None)
    if not each:
        raise Problem("This list is gone already")
    return each


def refresh(each):
    """Read one list again. If that fails, its old channels stay."""
    if each.get("one"):
        return
    try:
        rows, each["problem"] = _read(each), ""
        with _lock:
            _put(each, rows)
            save("channels-%s.json" % each["id"], {"channels": rows})
    except Problem as problem:
        each["problem"] = str(problem)
    each["at"] = time.time()
    with _lock:
        _save()


# ---------- finding a channel ----------
def _name(row):
    return _saved["names"].get(row.get("id")) or row["name"]


def _called(row, place):
    """A backup link without a name of its own is called by its number."""
    return "Backup %d" % place if place and _name(row) == _site(row["url"]) else _name(row)


def _group(row):
    return row["group"] or "Without a group"


def _own():
    """The lists that hold one stream, which the user added alone."""
    return {each["id"] for each in _saved["lists"] if each.get("one")}


def _visible(own):
    """Everything but the backup links, and what the user hid. A star, or a stream the user added
    alone, does not go with its group.
    """
    groups, single, stars = set(_saved["hidden"]["groups"]), set(
        _saved["hidden"]["streams"]
    ), set(_saved["favourites"])
    return [row for row in _channels.values() if not row.get("of") and row["id"] not in single
            and (row["list"] in own or row["id"] in stars or _group(row) not in groups)]


def find(body):
    """One page of channels: those the user searches, in one group or list, or the favourites."""
    words = [re.sub(r"[\W_]+", "", word) for word in str(body.get("query") or "").lower().split()]
    group, skip = (
        body.get("group") or "", body.get("skip") if isinstance(body.get("skip"), int) else 0
    )
    with _lock:
        own, groups = _own(), {}
        seen = _visible(own)
        for row in seen:
            groups[_group(row)] = groups.get(_group(row), 0) + 1
        shown = {row["id"] for row in seen}
        favourites = [_channels[key] for key in _saved["favourites"] if key in shown]
        rows = (
            favourites
            if group == "*"
            else [row for row in seen if not group or _group(row) == group]
        )
        found = [
            row
            for row in rows
            if all(word in re.sub(r"[\W_]+", "", _name(row).lower()) for word in words)
        ]
        newest = {each["id"]: -place for place, each in enumerate(_saved["lists"])}
        stars = set(_saved["favourites"])
        # first the stars, then what the user added alone, then the lists. The newest comes first
        if group != "*":
            found.sort(
                key=lambda row: (
                    not (_saved["live"].get(row["id"]) or {}).get("on"),
                    row["id"] not in stars,
                    row["list"] not in own,
                    newest.get(row["list"], 1),
                )
            )
        return {
            "total": len(found),
            "all": len(seen),
            "favourites": len(favourites),
            "channels": [_shown(row) for row in found[skip:skip + _PAGE]],
            "groups": sorted(
                ([name, number] for name, number in groups.items()),
                key=lambda pair: pair[0].lower(),
            )[:400],
            "hidden": sum(not row.get("of") for row in _channels.values()) - len(seen),
            "lists": [
                {name: each.get(name) for name in ("id", "name", "count", "problem", "one")}
                for each in _saved["lists"]
            ],
        }


def for_others(body):
    """The same page for another screen at home: names only. An address can hold the key of the
    user's subscription.
    """
    found = find(body)
    rows = [
        {name: row[name] for name in ("id", "name", "group", "favourite", "reserve", "follow")}
        for row in found["channels"]
    ]
    for row, full in zip(rows, found["channels"]):
        row["site"] = full["site"] if full["web"] else ""
        row["picture"] = picture_of(_channels.get(row["id"]))[0]
    return dict(
        {name: found[name] for name in ("total", "all", "favourites", "groups")}, channels=rows
    )


def picture_of(row):
    """("wide" for a picture of what is live now, "logo", or nothing, and its address). The address
    stays on the Mac.
    """
    if not row:
        return "", ""
    if row.get("web"):
        web = _web(row)
        if not web:
            return "", ""
        return (
            "wide",
            "https://i.ytimg.com/vi/%s/hq720.jpg" % web[
                "id"
            ] if web["site"] == "YouTube" else "https://static-cdn.jtvnw.net/previews-ttv/live_user_%s-640x360.jpg" % web[
                "id"
            ].lower(),
        )
    return ("logo", row["logo"]) if row.get("logo") else ("", "")


def _shown(row):
    each = next((each for each in _saved["lists"] if each["id"] == row["list"]), {})
    return {
        "id": row["id"],
        "name": _name(row),
        "group": row["group"],
        "list": each.get("name", ""),
        "own": each["id"] if each.get("one") else "",
        "favourite": row["id"] in _saved["favourites"],
        "reserve": len(reserve(row["id"])),
        "web": row.get("web"),
        "site": row["web"]["site"] if row.get("web") else _site(row["url"]),
        "address": row["web"]["site"] if row.get("web") else _short(row["url"]),
        "follow": _on(row),
    }


def _on(row):
    """For a followed channel: whether it is live, with what, and when it starts."""
    if not (row.get("web") or {}).get("channel"):
        return None
    now = _saved["live"].get(row["id"]) or {}
    return {
        "on": bool(now.get("on")),
        "title": now.get("title", ""),
        "starts": now.get("starts", 0) if now.get("starts", 0) > time.time() - 3600 else 0,
    }


def _short(url):
    """An address to recognise a link by: the site and its last part. What stands between them can
    be a password, and what comes after a question mark a key.
    """
    parts = [part for part in urllib.parse.urlparse(url).path.split("/") if part]
    return _site(url) + (("/…/" if len(parts) > 1 else "/") + parts[-1] if parts else "")


def rename(body):
    row, name = _channel(body.get("id")), str(body.get("name") or "").strip()[:80]
    with _lock:
        _saved["names"].pop(row["id"], None)
        if name and name != row["name"]:
            _saved["names"][row["id"]] = name
        for each in _saved["lists"]:
            if each.get("one") and each["id"] == row["list"]:
                each["name"] = _name(row)
        _save()
    return {"name": _name(row)}


def hide(body):
    """Whole groups (`groups` is the new selection), or one stream."""
    with _lock:
        if isinstance(body.get("groups"), list):
            _saved["hidden"]["groups"] = sorted({str(group) for group in body["groups"]})
        else:
            row = _channel(body.get("id"))
            _saved["hidden"]["streams"] = (
                [key for key in _saved["hidden"]["streams"] if key != row["id"]]
                + ([row["id"]] if body.get("on") else [])
            )
            if body.get("on"):
                _saved["favourites"] = [key for key in _saved["favourites"] if key != row["id"]]
        _save()


def hidden(_body):
    """What the window "Hide and show" needs: every group, and the streams that were hidden one by
    one.
    """
    with _lock:
        own, groups = _own(), {}
        for row in _channels.values():
            if not row.get("of") and row["list"] not in own:
                groups[_group(row)] = groups.get(_group(row), 0) + 1
        return {
            "groups": [
                [name, groups[name], name not in _saved["hidden"]["groups"]]
                for name in sorted(groups, key=str.lower)
            ],
            "streams": [
                _shown(_channels[key]) for key in _saved["hidden"]["streams"] if key in _channels
            ],
        }


def _channel(channel_id):
    row = _channels.get(str(channel_id))
    if not row:
        raise Problem("This stream is not in your lists any more")
    return row


def favourite(body):
    row = _channel(body.get("id"))
    with _lock:
        _saved["favourites"] = (
            [key for key in _saved["favourites"] if key != row["id"]]
            + ([row["id"]] if body.get("on") else [])
        )
        _save()


# ---------- the streams in reserve ----------
def reserve(channel_id):
    """The other streams for a channel: those the user chose, else the same channel in the user's
    lists.
    """
    chosen = _saved["reserve"].get(channel_id)
    if chosen is not None:
        return [key for key in chosen if key in _channels]
    row = _channels.get(channel_id)
    return (
        [
            key
            for key in _same.get(alike(row["name"]), [])
            if key != channel_id and not _channels[key].get("web")
        ][:12]
        if row and not row.get("web") and alike(row["name"])
        else []
    )


def streams(channel_id):
    """What the window "If it stops" shows: the streams in reserve, and what else could be."""
    row = _channel(channel_id)
    twins = [key for key in _same.get(alike(row["name"]), []) if key != row["id"]][:12]
    now = reserve(row["id"])
    return {
        "name": _name(row),
        "reserve": now,
        "first": _shown(row),
        "channels": [
            _shown(_channels[key]) for key in now + [key for key in twins if key not in now]
        ],
    }


def choose(body):
    row, chosen = _channel(body.get("id")), body.get("reserve")
    if (
        not isinstance(chosen, list)
        or len(chosen) > 500
        or not all(str(key) in _channels and key != row["id"] for key in chosen)
    ):
        raise Problem("One of these streams is gone. Open this window again.")
    with _lock:
        _saved["reserve"][row["id"]] = list(dict.fromkeys(chosen))
        _drop_links(row["id"], chosen)
        _save()


# ---------- watching ----------
class Show:
    """One channel that somebody watches. It goes on, from stream to stream, until nobody does."""

    def __init__(self, row):
        self.id, self.row = uuid.uuid4().hex[:16], row
        every = [row["id"]] + reserve(row["id"])
        self.order = [key for key in every if not _channels.get(key, row).get("web")]
        # YouTube and Twitch, when all others stopped
        self.webs = [
            web
            for web in (_web(_channels[key]) for key in every if _channels.get(key, row).get("web"))
            if web
        ]
        self.dead = False  # none of the others answers
        self.place = self.turn = self.failed = 0
        self.why, self.gone, self.over, self.convert = "", False, False, {}
        # the address of the largest picture, and the channels where that did not work
        self.best, self.plain = {}, set()
        self.used, self.viewers = time.time(), 1
        self.process = self.folder = None
        self.begin()
        threading.Thread(target=self.follow, daemon=True).start()

    def begin(self):
        """Open the stream whose turn it is."""
        self.end_process()
        old, self.turn = self.folder, self.turn + 1
        self.folder = os.path.join(CACHE, "%s-%d" % (self.id, self.turn))
        os.makedirs(self.folder, exist_ok=True)
        self.opened = self.moved = time.time()
        key = self.order[self.place]
        row = _channels.get(key, self.row)
        if key not in self.plain:
            if key not in self.best:
                self.best[key] = _largest(row)
            row = dict(row, url=self.best[key])
        self.process = _package(row, self.folder, self.convert.get(key, ""), self)
        if old:
            # the screen still shows its last seconds
            threading.Timer(20, shutil.rmtree, (old,), {"ignore_errors": True}).start()

    def heard(self, codec):
        """The stream says what its picture is. Most are copied; an older one is converted, and that
        starts again.
        """
        kind = {"h264": "", "hevc": "hevc"}.get(codec, "convert")
        key = self.order[self.place]
        if kind == "convert" and _too_busy(self):
            self.gone = True
            return self.end_process()
        if kind != self.convert.get(key, ""):
            self.convert[key] = kind
            with _playing:
                if not self.over:
                    self.begin()

    def follow(self):
        while not self.over:
            time.sleep(.25)
            if time.time() - self.used > _LEFT:
                return self.end()
            quiet = time.time() - self.moved
            patience = _STILL if self.moved > self.opened else _START
            late = time.time() - self.opened > 2 * _START and not self.is_ready()
            ended = self.process.poll() is not None
            if self.is_ready() and time.time() - self.opened > 20:
                self.failed = 0  # it plays well again
            if (ended and quiet > 1.5 or quiet > patience or late) and not self.gone:
                self.hop("stopped")

    def next(self):
        """The place to go to. All others are asked at once, and the first in the user's order that
        answers wins: ten are as quick as two.
        """
        after = [(self.place + step) % len(self.order) for step in range(1, len(self.order))]
        if len(after) < 2:
            return after[0] if after else self.place
        said, until = {}, time.time() + 1.5
        for place in after:
            threading.Thread(
                target=lambda place=place: said.update(
                    {place: _answers(_channels.get(self.order[place]))}
                ),
                daemon=True,
            ).start()
        while time.time() < until and len(said) < len(after):
            first = next((place for place in after if said.get(place, True) is not False), None)
            if first in said:
                return first
            time.sleep(.05)
        self.dead = all(said.get(place, True) is False for place in after)
        return next(
            (place for place in after if said.get(place)),
            next((place for place in after if said.get(place, True) is not False), after[0]),
        )

    def hop(self, why, place=None):
        """Go on with another stream. After all of them failed one after the other, the channel is
        gone.
        """
        turn, wanted = self.turn, self.next() if place is None else place
        with _playing:
            if self.over or place is None and self.turn != turn:
                return  # the user was faster
            self.failed += place is None
            if not self.is_ready():
                self.plain.add(self.order[self.place])
            if (
                place is None
                and (self.failed > max(2, len(self.order)) or self.dead and self.failed > 2)
            ):
                self.gone = True
                return self.end_process()
            if place is not None:
                self.failed = 0
                self.gone = False
            self.place = wanted
            self.why = why
            self.begin()

    def is_ready(self):
        """Enough is there to begin: two parts."""
        return (
            sum(name.startswith("part") for name in _names(self.folder)) > 1
            and os.path.exists(os.path.join(self.folder, "index.m3u8"))
        )

    def end_process(self):
        process = self.process
        if process and process.poll() is None:
            process.terminate()
            try:
                process.wait(3)
            except subprocess.TimeoutExpired:
                process.kill()

    def end(self):
        with _playing:
            self.over = True
            _watching.pop(self.id, None)
            self.end_process()
        for name in _names(CACHE):
            if name.startswith(self.id):
                shutil.rmtree(os.path.join(CACHE, name), ignore_errors=True)


def _names(folder):
    try:
        return os.listdir(folder)
    except OSError:
        return []


def _answers(row):
    """Whether a stream is there. None: it cannot be asked without counting as a viewer."""
    if not row:
        return False
    if ".m3u8" not in row["url"].lower():
        return None
    try:
        with _open_link(row["url"], 4, **_facts(row)) as answer:
            return b"#EXTM3U" in answer.read(2000)
    except (OSError, ValueError):
        return False


def _facts(row):
    return dict(
        {"User-Agent": row["agent"] or USER_AGENT},
        **({"Referer": row["from"]} if row["from"] else {})
    )


def _largest(row):
    """Many channels come in several sizes. Opening only the largest one starts seconds sooner than
    looking at all of them.
    """
    url = row["url"]
    if ".m3u8" not in url.lower():
        return url  # one endless stream: asking twice could count as two viewers
    try:
        with _open_link(url, 4, **_facts(row)) as answer:
            base, lines = answer.geturl(), answer.read(200_000).decode(
                "utf-8", "replace"
            ).splitlines()
    except (OSError, ValueError):
        return url
    if any(
        line.startswith("#EXT-X-MEDIA:") and "TYPE=AUDIO" in line and "URI=" in line
        for line in lines
    ):
        return url  # the sound has its own address, and only the whole list knows both
    sizes = []
    for facts, address in zip(lines, lines[1:]):
        size, speed = re.search(r"[:,]RESOLUTION=\d+x(\d+)", facts), re.search(
            r"[:,]BANDWIDTH=(\d+)", facts
        )
        if (
            facts.startswith("#EXT-X-STREAM-INF:")
            and size
            and speed
            and address.strip()
            and not address.startswith("#")
        ):
            sizes.append((int(size[1]), int(speed[1]), urllib.parse.urljoin(base, address.strip())))
    best = max(sizes)[2] if sizes else url
    return best if re.match(r"(?i)^https?://", best) else url


def _made_anew():
    """An older kind of picture is made again: by the Mac, by the video chip, or by the processor,
    which makes a large one smaller and keeps one core free.
    """
    if paths.ON_MAC:
        return [], ["-c:v", "h264_videotoolbox", "-b:v", "6M", "-pix_fmt", "yuv420p", "-g", "50"]
    if pieces.chip():
        return (
            ["-init_hw_device", "vaapi=v:" + pieces.chip(), "-filter_hw_device", "v"],
            [
                "-vf",
                "bwdif=deint=interlaced,format=nv12,hwupload,scale_vaapi=w='min(1920,iw)':h=-2:format=nv12",
                "-c:v",
                "h264_vaapi",
                "-b:v",
                "5M",
                "-maxrate",
                "7M",
                "-bufsize",
                "10M",
                "-g",
                "50",
            ],
        )
    return (
        [],
        [
            "-vf",
            "bwdif=deint=interlaced,scale='min(1280,iw)':-2,format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-maxrate",
            "5M",
            "-bufsize",
            "10M",
            "-g",
            "50",
            "-threads",
            str(max(1, (os.cpu_count() or 2) - 1)),
        ],
    )


def _too_busy(show):
    """The Umbrel makes one picture at a time, or two with a video chip: films and streams together.
    """
    working = (
        sum(bool(now.get("heavy")) for now in list(watch._open.values()))
        + sum(
            "convert" in each.convert.values()
            for each in list(_watching.values())
            if each is not show
        )
    )
    return not paths.ON_MAC and working >= pieces.most()


def _package(row, folder, how, show):
    """The stream as Apple's player likes it. The picture is copied whenever it can be."""
    before, picture = (
        _made_anew()
        if how == "convert"
        else ([], ["-c:v", "copy"] + (["-tag:v", "hvc1"] if how else []))
    )
    command = (
        ([] if paths.ON_MAC else [shutil.which("nice") or "nice", "-n", "10"])
        + [watch.FFMPEG]
        + before
        + [
            "-hide_banner",
            "-nostdin",
            "-loglevel",
            "info",
            "-nostats",
            "-progress",
            "pipe:1",
            "-stats_period",
            "0.5",
            "-user_agent",
            row["agent"] or USER_AGENT,
        ]
        + (["-referer", row["from"]] if row["from"] else [])
    )
    # without a map it takes the largest picture; many channels list the smallest first
    command += [
        "-rw_timeout", "9000000", "-protocol_whitelist", "http,https,tcp,tls,crypto",
        "-analyzeduration", "3000000", "-i", row["url"], "-sn", "-dn"
    ]
    command += (
        picture
        + [
            "-c:a",
            "aac_at" if paths.ON_MAC else "aac",
            "-b:a",
            "160k",
            "-ac",
            "2",
            "-af",
            "aresample=async=1000:first_pts=0",
            "-max_muxing_queue_size",
            "4000",
            "-f",
            "hls",
            "-hls_time",
            "1",
            "-hls_list_size",
            "300",
            "-hls_flags",
            "delete_segments+omit_endlist+independent_segments",
            "-hls_segment_type",
            "fmp4",
            "-hls_fmp4_init_filename",
            "init.mp4",
            "-hls_segment_filename",
            os.path.join(folder, "part%05d.m4s"),
            os.path.join(folder, "index.m3u8"),
        ]
    )
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, errors="replace"
    )
    threading.Thread(target=_listen, args=(process, show), daemon=True).start()
    threading.Thread(target=_count, args=(process, show), daemon=True).start()
    return process


def _count(process, show):
    """How far the picture came. The parts say it too late: some channels send one that lasts ten
    seconds.
    """
    before = ""
    for line in process.stdout:
        if (
            line.startswith("out_time_us=")
            and line != before
            and line.strip()[12:].isdigit()
            and int(line[12:]) > 0
        ):
            before = line
            if show.process is process:
                show.moved = time.time()


def _listen(process, show):
    """What the picture is made of. A channel can come in several sizes, and "Stream #0:9 -> #0:0"
    names the one that was taken.
    """
    pictures, known = {}, False

    def tell(codec):
        if show.process is process:
            show.heard(codec)
    for line in process.stderr:
        if known:
            continue  # it goes on reading, or the pipe fills up
        found = re.search(r"Stream #0:(\d+)(?!.*->).*?: Video: (\w+)", line)
        taken = re.search(r"Stream #0:(\d+) -> #0:0\b", line)
        if found:
            pictures.setdefault(found[1], found[2])
        elif taken and taken[1] in pictures:
            known = True
            tell(pictures[taken[1]])
    if pictures and not known:
        # it stopped before it took one, because this kind cannot be copied
        tell(next(iter(pictures.values())))


def start(channel_id, patient=False):
    """Watch this channel. The address follows with `state`, as soon as the picture is there.
    `patient` waits for a followed channel that is not live yet.
    """
    if not ready():
        raise Problem("The player is missing, so streams cannot play here")
    row = _channel(channel_id)
    every = [row] + [_channels[key] for key in reserve(row["id"])]
    if all(each.get("web") for each in every):
        webs = [web for web in (_web(each, True) for each in every) if web]
        if not webs and patient:
            return {
                "id": "", "name": _name(row), "webs": [], "channel": row["id"], "follow": _on(row)
            }
        if not webs:
            raise Problem("%s is not live now. Reelhaul tells you when it is" % _name(row))
        return {"id": "", "name": _name(row), "web": webs[0], "webs": webs, "channel": row["id"]}
    with _playing:
        show = next(
            (each for each in _watching.values() if each.row["id"] == row["id"] and not each.gone),
            None,
        )
        if show:
            show.viewers += 1
        else:
            if len(_watching) >= _MOST:
                raise Problem("Eight streams are playing already. Close one first.")
            os.makedirs(CACHE, exist_ok=True)
            if not paths.ON_MAC and shutil.disk_usage(CACHE).free < 4e9:
                raise Problem(
                    "Not enough free space to open this stream. Make a little room first."
                )
            show = Show(row)
            _watching[show.id] = show
    return dict(state(show.id), channel=row["id"], favourite=row["id"] in _saved["favourites"])


def state(show_id):
    """Where the picture is now. `turn` grows with every jump to another stream."""
    show = _watching.get(str(show_id))
    if not show:
        return {
            "id": show_id,
            "name": "",
            "src": "",
            "turn": 0,
            "ready": False,
            "gone": True,
            "place": 0,
            "streams": 0,
            "why": "",
            "webs": [],
            "links": [],
        }
    show.used = time.time()
    return {
        "id": show.id,
        "name": _name(show.row),
        "src": "live/%s-%d/index.m3u8" % (show.id, show.turn),
        "turn": show.turn,
        "ready": show.is_ready() and not show.gone,
        "gone": show.gone,
        "place": show.place,
        "streams": len(show.order),
        "why": show.why,
        "webs": show.webs,
        "links": [
            _called(_channels.get(key, show.row), place) for place, key in enumerate(show.order)
        ],
    }


def jump(body):
    """To another stream: because the picture stands still, or because the user pressed it."""
    show = _watching.get(str(body.get("id")))
    if not show:
        raise Problem("This stream ended. Open it again.")
    place = body.get("place")
    if isinstance(place, int) and 0 <= place < len(show.order):
        show.hop("chosen", place)
    elif len(show.order) > 1 and time.time() - show.opened > 20:
        show.hop("still")
    return state(show.id)


def stop(show_id):
    show = _watching.get(str(show_id))
    if show:
        show.viewers -= 1
        if show.viewers < 1:
            show.end()


def file(folder, name):
    """One part of a channel that plays: (bytes, kind), or None."""
    if not re.fullmatch(r"[0-9a-f]{16}-\d{1,5}", str(folder)) or not _SAFE.match(str(name)):
        return None
    show = _watching.get(folder[:16])
    if show:
        show.used = time.time()
    try:
        with open(os.path.join(CACHE, folder, name), "rb") as f:
            return f.read(), watch.KINDS[os.path.splitext(name)[1]]
    except OSError:
        return None


# ---------- four eyes: sets of four streams ----------
def eyes(_body=None):
    """The saved sets. A list that was read again can give a stream another address, and then the
    one with its name takes its place.
    """
    with _lock:
        return [
            dict(each, streams=[stream and _still(stream) for stream in each["streams"]])
            for each in _saved["eyes"]
        ]


def _still(stream):
    key = (
        stream["id"]
        if stream["id"] in _channels
        else next(iter(_same.get(alike(stream["name"]), [])), "")
        if alike(stream["name"])
        else ""
    )
    return (
        {
            "id": key,
            "name": _name(_channels[key]),
            "group": _channels[key]["group"],
            "picture": picture_of(_channels[key])[0],
        }
        if key
        else dict(stream, group="", picture="")
    )


def keep_eyes(body):
    """Save four streams under a name, or change a set that is there."""
    name, streams, big = str(body.get("name") or "").strip()[:40], body.get("streams"), body.get(
        "big"
    )
    if not name:
        raise Problem("Give it a name first")
    if not isinstance(streams, list) or len(streams) != 4 or not any(streams):
        raise Problem("Put a stream on the screen first")
    with _lock:
        old = next((each for each in _saved["eyes"] if each["id"] == body.get("id")), None)
        if any(each["name"].lower() == name.lower() and each is not old for each in _saved["eyes"]):
            raise Problem("There is a %s already. Give this one another name" % name)
        if not old and len(_saved["eyes"]) >= 50:
            raise Problem("Fifty sets is a lot of eyes. Remove one first")
        known = {
            stream["id"]: stream["name"] for stream in (old or {}).get("streams", []) if stream
        }
        kept = [
            {
                "id": str(key),
                "name": _name(_channels[key]) if key in _channels else known.get(key, ""),
            }
            if key
            else None
            for key in streams
        ]
        each = {
            "id": old["id"] if old else uuid.uuid4().hex[:12],
            "name": name,
            "streams": kept,
            "big": big if big in (0, 1, 2, 3) else -1,
        }
        if old:
            _saved["eyes"][_saved["eyes"].index(old)] = each
        else:
            _saved["eyes"].append(each)
        _save()
    return {"id": each["id"], "sets": eyes()}


def drop_eyes(set_id):
    with _lock:
        _saved["eyes"] = [each for each in _saved["eyes"] if each["id"] != set_id]
        _save()
    return {"sets": eyes()}


# ---------- a match, or anything else with a time ----------
def remind(body):
    """Put a match in the Calendar. Ten minutes before it starts, its streams are checked and the
    user hears of it once.
    """
    row, when, title = _channel(
        body.get("channel")
    ), body.get("when"), str(body.get("title") or "").strip()[
        :120
    ]
    if not isinstance(when, (int, float)) or not time.time() - 60 < when < time.time() + 366 * _DAY:
        raise Problem("Choose a time that is still to come")
    match = {
        "id": uuid.uuid4().hex[:12],
        "title": title or row["name"],
        "when": when,
        "channel": row["id"],
        "name": row["name"],
        "told": False,
        "good": -1,
        "of": 0,
    }
    with _lock:
        _saved["matches"].append(match)
        _save()
    return match


def forget(match_id):
    with _lock:
        _saved["matches"] = [match for match in _saved["matches"] if match["id"] != match_id]
        _save()


def coming():
    """For the Calendar."""
    if not ready():
        return []
    return [
        {
            "date": match["when"],
            "title": match["title"],
            "kind": "live",
            "followed": True,
            "match": match["id"],
            "channel": match["channel"],
            "what": "%s on %s" % (
                time.strftime("%H:%M", time.localtime(match["when"])), match["name"]
            ),
        }
        for match in list(_saved["matches"])
        if match["when"] > time.time() - 4 * 3600
    ]


def soon():
    """The matches that start in a moment, or just began, with how many streams answered."""
    now = time.time()
    return (
        [
            {name: match[name] for name in ("id", "title", "when", "channel", "good", "of")}
            for match in list(_saved["matches"])
            if match["told"] and match["when"] - BEFORE <= now < match["when"] + 1800
        ]
        + [
            {
                "id": "live " + now_on["video"],
                "title": _name(_channels[key]),
                "what": now_on["title"],
                "channel": key,
                "live": True,
            }
            for key, now_on in list(_saved["live"].items())
            if key in _channels and now_on.get("on") and now - now_on.get("began", 0) < 3 * 3600
        ]
    )


def answers(row):
    """This stream sends something now."""
    headers = {
        name: value
        for name, value in (("User-Agent", row["agent"]), ("Referer", row["from"]))
        if value
    }
    try:
        with _open_link(row["url"], 8, **headers) as answer:
            data = answer.read(65536)
        if data.lstrip().startswith(b"#EXTM3U"):
            return b"#EXTINF" in data or b"#EXT-X-STREAM-INF" in data
        return len(data) > 1000 and data.lstrip()[:1] != b"<"
    except (OSError, ValueError):
        return False


def _check(match):
    row = _channels.get(match["channel"])
    if row and not row.get("web"):
        order = [row] + [_channels[key] for key in reserve(row["id"])]
        match.update(good=sum(answers(each) for each in order), of=len(order))
    match["told"] = True
    with _lock:
        _save()


def worker():
    """Checks matches in time, reads the lists again once a day, and forgets what is over."""
    while True:
        time.sleep(5)
        try:
            now = time.time()
            for match in list(_saved["matches"]):
                if not match["told"] and match["when"] - BEFORE <= now:
                    _check(match)
            if any(match["when"] < now - _DAY for match in _saved["matches"]):
                with _lock:
                    _saved["matches"] = [
                        match for match in _saved["matches"] if match["when"] >= now - _DAY
                    ]
                    _save()
            late = [
                row["id"]
                for row in list(_channels.values())
                if (row.get("web") or {}).get("channel")
                and now - (_saved["live"].get(row["id"]) or {}).get("at", 0) > _LOOK
            ]
            if late:
                _look_again(late[0])  # one at a time
            for each in list(_saved["lists"]):
                old = not each.get("logos")  # it was read before Reelhaul kept the logos in it
                if (
                    not each.get("one")
                    and (now - each["at"] > _DAY or old and now - each["at"] > 60)
                    and not _watching
                ):
                    each["logos"] = True
                    refresh(each)
        except Exception:  # an extra may never stop the app
            traceback.print_exc()
