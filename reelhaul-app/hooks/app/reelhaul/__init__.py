"""Reelhaul saves chosen Put.io and Offcloud videos to a media disk, downloads magnets at home, and tells Emby.

Safety rules, on purpose:
  * downloads only what the user picked, when the user presses a button
  * never deletes or overwrites the user's saved files, only its own unfinished downloads
  * deletes from a cloud only when asked to, and only after the files are on the disk at full size
  * never counts a file that was already on the disk as a safe copy, unless Reelhaul saved it
  * never writes unless the library folder is a separate, mounted disk
  * with a VPN chosen, the engine never reaches the internet outside it
  * cloud keys travel only over https, and never go to a file link or through a redirect
"""
