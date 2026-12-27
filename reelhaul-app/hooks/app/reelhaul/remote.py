"""What is playing now, and the buttons of a phone for it: pause, a little back, a little ahead,
louder, softer, stop.
"""
import threading
import time

from . import cast
from .net import Problem

DOES = ("play", "pause", "back", "ahead", "seek", "volume", "stop")
_news = threading.Condition()
_orders = []       # [number, what, value]: what a phone asked of the player in the window
_count = [0]
_screen = {}       # what the player in the window shows
_FORGET = 12       # seconds without a word from the player


def tell(body):
    """The player in the window says what it shows. An empty title means that it closed."""
    title = body.get("title")
    with _news:
        _screen.clear()
        if isinstance(title, str) and title:
            _screen.update(
                title=title[:200],
                key=str(body.get("key") or "")[:2000],
                at=_number(body.get("at")),
                duration=_number(body.get("duration")),
                paused=bool(body.get("paused")),
                volume=min(1, _number(body.get("volume"))),
                live=bool(body.get("live")),
                told=time.time(),
            )


def _number(value):
    return (
        max(0, value) if isinstance(value, (int, float)) and value == value and value < 1e7 else 0
    )


def now():
    """What plays, and where. A Chromecast comes first: it goes on when the window is closed. None
    if nothing does.
    """
    playing = cast.now()
    if playing:
        return playing
    with _news:
        if not _screen or time.time() - _screen["told"] > _FORGET:
            return None
        return dict(
            {name: value for name, value in _screen.items() if name != "told"},
            where="here",
            screen="",
            state="playing",
            said="",
        )


def do(body):
    """A press on a phone, or in the window while a Chromecast plays."""
    what, value = body.get("do"), body.get("value")
    if what not in DOES or (what in ("seek", "volume") and not isinstance(value, (int, float))):
        raise Problem("Unknown button")
    if cast.now():
        return cast.do(what, value)
    if not now():
        raise Problem("Nothing is playing any more")
    with _news:
        _count[0] += 1
        _orders.append([_count[0], what, value])
        del _orders[:-20]
        _news.notify_all()


def wait(after, seconds=20):
    """The orders since number `after`. Answers at once when there are any, so a press on the phone
    is felt at once.
    """
    with _news:
        if after < 0:  # a player that just opened does not obey what was pressed before
            return {"last": _count[0], "orders": []}
        _news.wait_for(lambda: _count[0] > after, seconds)
        return {"last": _count[0], "orders": [order for order in _orders if order[0] > after]}
