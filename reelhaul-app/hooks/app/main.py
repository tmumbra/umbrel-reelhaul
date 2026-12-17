"""Starts Reelhaul: one download worker and the web page."""
import os
import threading

from reelhaul import downloads, library, state, web


def main():
    os.umask(0o002)  # group members, such as Emby, may add subtitles next to the movies
    state.restore()
    threading.Thread(target=downloads.worker, daemon=True).start()
    threading.Thread(target=library.read, daemon=True).start()
    web.serve(int(os.environ.get("PORT", "8080")))


if __name__ == "__main__":
    main()
