"""Reelhaul saves chosen Put.io and Offcloud videos to a media disk, downloads magnets at home, and
tells Emby.

Safety rules, on purpose:
  * downloads only what the user picked or scheduled, or another version of it if that one is faulty
  * shares nothing: the upload limit of the engine is 0
  * deletes a saved file only when the user selects it and confirms, and never overwrites one
  * deletes from a cloud only when asked to, and only after the files are on the disk at full size
  * never counts a file that was already on the disk as a safe copy, unless Reelhaul saved it
  * on Umbrel, never writes unless the library folder is a separate, mounted disk
  * with a VPN chosen, the engine never reaches the internet outside it
  * cloud keys travel only over https, and never go to a file link or through a redirect
"""

__version__ = "3.6.13"  # for programs: updates, Umbrel and macOS compare numbers
__title__ = "Die Hard 1"  # for people. Every version has a name of its own
