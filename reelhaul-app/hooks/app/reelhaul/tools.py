"""On a Mac: runs the program that downloads and the one that searches. On Umbrel, hooks/engine does
the same.

Both are part of the Mac app. They listen only to this Mac, and each runs only while its switch is
on.
"""
import json
import os
import platform
import signal
import socket
import subprocess
import sys
import threading
import time
import traceback

from . import engine, finder
from .state import STATE_DIR

DIR = os.environ.get("TOOLS_DIR", "")  # empty when Reelhaul runs without the Mac app
_PATIENCE = 4  # seconds until a program that does not stop is ended

_running = {}  # name of a switch -> its program
_lock = threading.Lock()
_leaving = threading.Event()


def start():
    """Prepare both programs, and follow their switches from now on."""
    _end_leftovers()
    ports = _free_ports(2)
    engine.SWITCH_DIR, engine.VPN_DIR = os.path.join(STATE_DIR, "switch"), os.path.join(
        STATE_DIR, "vpn"
    )
    engine.URL = "http://127.0.0.1:%d/transmission/rpc" % ports[0]
    finder.URL = "http://127.0.0.1:%d" % ports[1]
    for switch in ("run", "search"):
        engine.switch(False, switch)  # left on by a Mac that lost its power
    programs = {"run": lambda: _engine(ports[0]), "search": lambda: _search(ports[1])}
    threading.Thread(target=_follow, args=(programs,), daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: leave())
    threading.Thread(target=_stay_with_app, daemon=True).start()


def leave():
    """End both programs, and then this one."""
    _leaving.set()
    with _lock:
        for process in _running.values():
            process.terminate()
        for process in _running.values():
            _end(process)
    _end_children()
    os._exit(0)


def _end_children():
    """Whatever still works for this program, such as a film that is being made for a screen, ends
    with it. Also one that rests.
    """
    try:
        said = subprocess.run(
            ["/bin/ps", "-axo", "pid=,ppid="], capture_output=True, text=True, timeout=5
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return
    for child, parent in (line.split() for line in said.splitlines()):
        if int(parent) == os.getpid():
            try:
                os.kill(int(child), signal.SIGKILL)
            except OSError:  # gone already, such as ps itself
                pass


def _stay_with_app():
    """The Mac app holds the other end of this pipe. When it is gone, for whatever reason, nothing
    may run on.
    """
    while sys.stdin.buffer.read(1):
        pass
    os.kill(os.getpid(), signal.SIGTERM)


def _follow(programs):
    while not _leaving.is_set():
        for switch, launch in programs.items():
            try:
                _obey(switch, launch)
            except Exception:  # one program that does not start must not hold up the other
                traceback.print_exc()
        try:
            _stay_awake()
        except Exception:
            traceback.print_exc()
        time.sleep(.5)


def _obey(switch, launch):
    with _lock:
        if _leaving.is_set():
            return
        wanted, process = os.path.exists(
            os.path.join(engine.SWITCH_DIR, switch)
        ), _running.get(switch)
        if wanted and (not process or process.poll() is not None):
            _running[switch] = process = launch()
            with open(_note(switch), "w") as f:
                f.write(str(process.pid))
        elif process and not wanted:
            process.terminate()
            _end(process)
            del _running[switch]


def _stay_awake():
    """The Mac does not fall asleep while a film goes from here to a screen."""
    from . import watch  # it needs this file first
    watching = watch.busy()
    with _lock:
        helper = _running.get("awake")
        if watching and not _leaving.is_set() and (not helper or helper.poll() is not None):
            _running["awake"] = _caffeinate(os.getpid())
        elif helper and not watching:
            helper.terminate()
            _end(helper)
            del _running["awake"]


def _caffeinate(number):
    """No sleep as long as this program runs. The helper ends together with it."""
    return subprocess.Popen(
        ["/usr/bin/caffeinate", "-i", "-w", str(number)], stdin=subprocess.DEVNULL
    )


def _end(process):
    try:
        process.wait(_PATIENCE)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


# ---------- the programs ----------
def _engine(port):
    folder = _folder("engine")
    # The password is in this private file, because everybody on this Mac can read the words of a
    # command.
    _write(
        os.path.join(folder, "settings.json"),
        {
            "rpc-enabled": True,
            "rpc-bind-address": "127.0.0.1",
            "rpc-port": port,
            "rpc-whitelist": "127.0.0.1",
            "rpc-whitelist-enabled": True,
            "rpc-authentication-required": True,
            "rpc-username": "reelhaul",
            "rpc-password": engine.password(),
            "port-forwarding-enabled": False,
            "peer-port-random-on-start": True,
            "encryption": 1,
            "umask": "022",
            "speed-limit-up-enabled": True,
            "speed-limit-up": 0,
            "message-level": 2,
        },
    )
    process = _launch(
        [os.path.join(DIR, "transmission-daemon"), "--foreground", "--config-dir", folder]
    )
    _caffeinate(process.pid)  # the Mac stays awake while something downloads
    return process


def _search(port):
    # Its own pages stay locked: they ask for a login, and there is no user.
    return _launch(
        [
            os.path.join(DIR, platform.machine(), "Prowlarr", "Prowlarr"),
            "-nobrowser",
            "-data=" + _folder("search"),
        ],
        PROWLARR__SERVER__PORT=str(port),
        PROWLARR__SERVER__BINDADDRESS="127.0.0.1",
        PROWLARR__AUTH__APIKEY=engine.password(),
        PROWLARR__AUTH__METHOD="Forms",
        PROWLARR__AUTH__REQUIRED="Enabled",
        PROWLARR__LOG__ANALYTICSENABLED="false",
        PROWLARR__LOG__LEVEL="warn",
        PROWLARR__UPDATE__AUTOMATICALLY="false",
    )


def _launch(command, **settings):
    return subprocess.Popen(
        command,
        env=dict(os.environ, **settings),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def _folder(name):
    folder = os.path.join(STATE_DIR, name)
    os.makedirs(folder, mode=0o700, exist_ok=True)
    return folder


def _write(path, values):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        json.dump(values, f)


def _free_ports(number):
    sockets = [socket.create_server(("127.0.0.1", 0)) for _ in range(number)]
    ports = [each.getsockname()[1] for each in sockets]
    for each in sockets:
        each.close()
    return ports


# ---------- after a crash ----------
def _note(switch):
    return os.path.join(STATE_DIR, switch + ".pid")


def _end_leftovers():
    """End what an earlier Reelhaul could not end itself, and nothing else: the number may belong to
    another program by now.
    """
    for switch in ("run", "search"):
        try:
            with open(_note(switch)) as f:
                number = int(f.read())
            command = subprocess.run(
                ["/bin/ps", "-o", "command=", "-p", str(number)], capture_output=True, text=True
            ).stdout
            if STATE_DIR in command:  # both programs are started with their folder inside it
                os.kill(number, signal.SIGKILL)
        except (OSError, ValueError):  # it ended by itself
            pass
        if os.path.exists(_note(switch)):
            os.remove(_note(switch))
