"""The clouds Reelhaul can pull from.

To add one, write a module with these and list it in CLOUDS:
  NAME                the name people see
  check(key)          raise Problem if the key does not work
  list_videos()       rows for the file list
  files(row)          (files to save, names of other files worth keeping)
  delete(row, saved)  delete the item; return why it is still there, or None once it is gone
  add(link)           give the cloud a link to fetch
"""
from . import offcloud, putio

CLOUDS = {"putio": putio, "offcloud": offcloud}
