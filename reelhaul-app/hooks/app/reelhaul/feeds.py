"""A feed the user pastes: what appears in it from now on downloads by itself.

Some sites offer a personal feed of the shows a user follows there. Reelhaul reads it every half
hour. What was in the feed before it was pasted is left alone, so pasting a feed never starts a pile
of downloads.
"""
import os
import re
import time
import urllib.parse
import xml.etree.ElementTree as ElementTree

from . import home
from .names import episode
from .net import Problem, open_file
from .state import config, load, lock, save, save_config

EVERY = float(os.environ.get("FEED_SECONDS", "1800"))
_LARGEST = 2 << 20  # a feed is a short list; anything larger is not one
_KEPT = 2000  # links that were seen, so none downloads twice

state = {"problem": "", "checked": 0}


def for_page():
    """Only the site: the rest of the address can be a personal key."""
    return {
        "site": (urllib.parse.urlparse(config["feed"]).hostname or "").removeprefix("www."),
        "problem": state["problem"],
        "checked": state["checked"],
    }


def choose(url):
    """Save a feed link after one good look at it, or remove it with an empty one."""
    url = str(url or "").strip()
    if url and (not re.match(r"^https?://\S+$", url) or not url.isascii()):
        raise Problem("Paste a link that starts with https")
    if url:
        items = _read(url)  # a wrong link is refused now, not later
        save("feed.json", {"url": url, "seen": [link for _, link in items][-_KEPT:]})
    with lock:
        config["feed"] = url
        save_config()
    state.update(problem="", checked=time.time() if url else 0)


def look():
    url = config["feed"]
    if not url:
        return
    try:
        items = _read(url)
    except Problem as problem:
        state["problem"] = str(problem)
        return
    kept = load("feed.json")
    seen = set(kept.get("seen", [])) if kept.get("url") == url else {link for _, link in items}
    for title, link in items:
        if link in seen:
            continue
        try:
            home.add(link, "tv" if episode(title) else "")
        except home.Already:  # it is on its way
            pass
        except Problem as problem:
            state["problem"] = str(problem)
            break  # the rest waits for the next look
        seen.add(link)
    else:
        state["problem"] = ""
    save("feed.json", {"url": url, "seen": [link for link in seen][-_KEPT:]})
    state["checked"] = time.time()


def _read(url):
    """(title, magnet or file link) of every item in the feed, oldest first."""
    try:
        with open_file(url) as answer:
            data = answer.read(_LARGEST + 1)
    except OSError:
        raise Problem("The feed did not answer. Reelhaul tries again in half an hour.")
    if len(data) > _LARGEST or b"<!DOCTYPE" in data[:2000] or b"<!ENTITY" in data:
        raise Problem("This link is not a feed")
    try:
        root = ElementTree.fromstring(data)
    except ElementTree.ParseError:
        raise Problem("This link is not a feed")
    items = []
    for item in root.iter("item"):
        title = (item.findtext("title") or "").strip()
        enclosure = item.find("enclosure")
        links = [
            item.findtext("link") or "", enclosure.get("url", "") if enclosure is not None else ""
        ]
        # some feeds keep the magnet in an attribute
        links += [value for element in item for value in element.attrib.values()]
        link = (
            next((each.strip() for each in links if each.strip().startswith("magnet:?")), "")
            or next(
                (
                    each.strip()
                    for each in links
                    if re.match(r"^https://\S+\.torrent(\?|$)", each.strip())
                ),
                "",
            )
        )
        if link:
            items.append((title, link))
    if not items and root.find(".//item") is None:
        raise Problem("This link is not a feed")
    return list(reversed(items))


def worker():
    while True:
        try:
            look()
        except Exception:  # the feed is an extra, so nothing here may stop the app
            state["problem"] = "Reelhaul could not read the feed. It tries again in half an hour."
        time.sleep(EVERY)
