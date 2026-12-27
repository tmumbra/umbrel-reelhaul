# How Reelhaul is made

The code is public so that everybody can check it. The [license](LICENSE) does not allow changed versions, and code from others is not taken in. Ideas and reports of faults are welcome as an issue.

Reelhaul uses only the Python standard library and plain browser JavaScript. There is nothing to install and no build step.

## How the code is organized

The app lives in `reelhaul-app/hooks/app`. Umbrel copies `hooks` again on every update, but not other folders, so code placed elsewhere would never be updated.

| File | Job |
| --- | --- |
| `main.py` | Starts the workers and the web server |
| `reelhaul/web.py` | The page and the API behind its buttons |
| `reelhaul/catalog.py` | The list of everything in your clouds and on the disk |
| `reelhaul/clouds/` | One file for each cloud |
| `reelhaul/names.py` | Reads titles, years, episodes and quality from file names |
| `reelhaul/identify.py` | Works out what a video is: a movie, an episode, or an extra |
| `reelhaul/library.py` | Looks at the disk and knows the right folder |
| `reelhaul/downloads.py` | Saves files from a cloud, then deletes them there if asked |
| `reelhaul/home.py` | Follows each magnet, then sorts its files |
| `reelhaul/torrent.py` | Turns a torrent file into a magnet link |
| `reelhaul/engine.py` | Talks to Transmission, and starts and stops it |
| `reelhaul/vpn.py` | Turns a WireGuard key into settings for Gluetun |
| `reelhaul/finder.py` | Talks to Prowlarr, and starts and stops it |
| `reelhaul/search.py` | Turns many messy results into a short, clean list |
| `reelhaul/arrivals.py` | Remembers what was downloaded lately, and whether the user was told |
| `reelhaul/ready.py` | Checks with Emby that a new video can be watched |
| `reelhaul/posters.py` | Finds posters on Wikipedia and TVmaze |
| `reelhaul/schedule.py` | Looks for titles that were not available yet |
| `reelhaul/missing.py` | Finds gaps in shows with the lists of TVmaze |
| `reelhaul/cleanup.py` | Marks duplicates, watched titles and low quality |
| `reelhaul/updates.py` | Asks GitHub whether a newer Reelhaul is out |
| `reelhaul/subtitles.py` | Finds the video of a subtitle, and the name Emby needs |
| `reelhaul/captions.py` | Lets Emby find missing subtitles |
| `reelhaul/emby.py` | Asks Emby to scan, for posters, and for what was watched |
| `reelhaul/pictures.py` | Passes pictures on to the page |
| `reelhaul/news.py` | Notifications on a Mac |
| `reelhaul/tools.py` | Runs Transmission and Prowlarr on a Mac, only while there is work |
| `reelhaul/net.py` | Web requests that protect account keys |
| `reelhaul/paths.py` | Where things are kept, on Umbrel and on a Mac |
| `reelhaul/state.py` | Everything the app remembers |
| `page/js/` | One file for each part of the screen |

`reelhaul-app/hooks/engine` holds the three small scripts that run Transmission, Prowlarr and Gluetun only while there is work.

`mac/` holds the Mac app. One Swift file shows the window and runs the same app code with its own Python. `mac/tools.sh` collects Python, Prowlarr and Transmission, and checks the fingerprint of every download. `sh mac/build.sh` does it all with Apple's free command line tools, plus CMake the first time, to build Transmission.

## Rules that must stay true

These are also in `reelhaul/__init__.py`. No change may break one.

- Download only what the user picked or scheduled, or another version of it if that one is faulty.
- Never share anything: the upload limit of the engine is 0.
- Delete a saved file only when the user selects it and confirms. Never overwrite one.
- Delete from a cloud only after every copied file is on the disk at its full size.
- Never count a file that was already on the disk as a safe copy, unless Reelhaul saved it.
- On Umbrel, never write anything unless the media folder is a separate, mounted disk.
- On a Mac, answer only that Mac, and leave no program running after the app ends.
- With a VPN chosen, the engine and the search must never reach the internet outside it.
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

The tests run the real app against a pretend Put.io, Offcloud, and Emby (`tests/fakes.py`), and a pretend Transmission, Prowlarr and TVmaze. They need no accounts and no internet. Add a test with every fix or feature.

## Add a cloud

1. Copy `reelhaul/clouds/putio.py` and change it. `reelhaul/clouds/__init__.py` explains each function.
2. Add the module to `CLOUDS` in that file.
3. Add its key to `config` and its name to `problems` in `reelhaul/state.py`.
4. Add its name to `CLOUDS` in `page/js/store.js`, and its key to `page/js/settings.js`.
5. Add a pretend version to `tests/fakes.py`, and tests.

## Software by others

`credits.json` is the one list of every program inside Reelhaul: its version, its maker and its license. After a change, run `python3 credits.py`. It writes `THIRD-PARTY.md` and the **End credits** in the apps. A test checks that they agree.

Every Monday, `.github/versions.py` looks for newer versions of these programs and of umbrelOS, and opens an issue when there is one. Nothing is updated by itself: each new version is tested first.

## Release

1. Change the version in `reelhaul/__init__.py`, `reelhaul-app/umbrel-app.yml` and `mac/Info.plist`. A test checks that all three agree. The number is only for programs, which compare it to find an update. People see the name of the version: `__title__` in the first, `ReelhaulTitle` in the last, the heading in `CHANGELOG.md` and the title of the release.
2. Describe the change at the top of `CHANGELOG.md`.
3. Merge to `main`. Umbrel then offers the update.
4. Run `sh mac/build.sh` for Apple silicon and `CHIP=x86_64 sh mac/build.sh` for Intel, and publish a release named after the version, for example `v2.3.0`, with `Reelhaul-Mac.dmg` and `Reelhaul-Mac-Intel.dmg` for people, and `Reelhaul-Mac.zip` and `Reelhaul-Mac-Intel.zip` for the Update button, all four attached. The app finds it there: Overview shows the news, and on a Mac, **Update** downloads the zip for its own chip, checks it, and replaces the app.
