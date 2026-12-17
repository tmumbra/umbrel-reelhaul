"""Starts Reelhaul: one download worker and the web page."""
import os
import threading

from reelhaul import catalog, downloads, emby, home, library, state, web


def look_at_disk():
    library.read()
    catalog.suggest_all()


def main():
    os.umask(0o002)  # group members, such as Emby, may add subtitles next to the movies
    state.restore()
    threading.Thread(target=downloads.worker, daemon=True).start()
    threading.Thread(target=home.worker, daemon=True).start()
    threading.Thread(target=emby.watcher, args=(catalog.suggest_all,), daemon=True).start()
    threading.Thread(target=look_at_disk, daemon=True).start()
    web.serve(int(os.environ.get("PORT", "8080")))


if __name__ == "__main__":
    main()
