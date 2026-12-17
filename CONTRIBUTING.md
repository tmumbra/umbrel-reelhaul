# Contributing

Reelhaul uses only the Python standard library and plain browser JavaScript. There is nothing to install and no build step.

## How the code is organized

The app lives in `reelhaul-app/hooks/app`. Umbrel copies `hooks` again on every update, but not other folders, so code placed elsewhere would never be updated.

| File | Job |
| --- | --- |
| `main.py` | Starts the download worker and the web server |
| `reelhaul/web.py` | The page and the API behind its buttons |
| `reelhaul/catalog.py` | The list of videos in your clouds |
| `reelhaul/clouds/` | One file for each cloud |
| `reelhaul/names.py` | Reads titles, years, and episodes from file names |
| `reelhaul/library.py` | Looks at the disk and suggests folders |
| `reelhaul/downloads.py` | Saves files, then deletes from the cloud if asked |
| `reelhaul/home.py` | Local: follows each magnet, then sorts the videos |
| `reelhaul/engine.py` | Talks to Transmission, and starts and stops it |
| `reelhaul/vpn.py` | Turns a WireGuard key into settings for Gluetun |
| `reelhaul/emby.py` | Asks Emby to scan, and finds posters |
| `reelhaul/net.py` | Web requests that protect account keys |
| `reelhaul/state.py` | Everything the app remembers |
| `page/js/` | One file for each part of the screen |

`reelhaul-app/hooks/engine` holds the two small scripts that run Transmission and Gluetun only while there is work.

## Rules that must stay true

These are also in `reelhaul/__init__.py`. A change that breaks one will not be merged.

- Download and delete only what the user picked, after they press a button.
- Never delete or overwrite a saved file on the user's disk. Only unfinished downloads may be removed.
- Delete from a cloud only after every copied file is on the disk at its full size.
- Never count a file that was already on the disk as a safe copy, unless Reelhaul saved it.
- Never write anything unless the media folder is a separate, mounted disk.
- With a VPN chosen, the engine must never reach the internet outside it.
- Send cloud keys only over HTTPS, and never to a file link or through a redirect.

## Run it on your computer

Python 3.9 or newer is enough. `ALLOW_SAME_DISK` turns off the check for a separate disk, so use it only for development.

```bash
mkdir -p /tmp/reelhaul/state /tmp/reelhaul/library
STATE_DIR=/tmp/reelhaul/state LIBRARY_DIR=/tmp/reelhaul/library ALLOW_SAME_DISK=1 python3 reelhaul-app/hooks/app/main.py
```

Then open <http://localhost:8080>.

## Test

```bash
python3 -m unittest discover tests
```

The tests run the real app against a pretend Put.io, Offcloud, and Emby (`tests/fakes.py`), and a pretend Transmission (`tests/test_home.py`). They need no accounts and no internet. Add a test with every fix or feature.

## Add a cloud

1. Copy `reelhaul/clouds/putio.py` and change it. `reelhaul/clouds/__init__.py` explains each function.
2. Add the module to `CLOUDS` in that file.
3. Add its key to `config` and its name to `problems` in `reelhaul/state.py`.
4. Add it to the settings, the filter, and the link form in `page/index.html`.
5. Add a pretend version to `tests/fakes.py`, and tests.

## Release

1. Change `version` in `reelhaul-app/umbrel-app.yml`.
2. Describe the change in `CHANGELOG.md`.
3. Merge to `main`. Umbrel then offers the update.
