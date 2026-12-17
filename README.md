<img src="icon.png" width="120" alt="A cave drawing of a candle and its shadow">

# Umbrel Reelhaul

**Plato had shadows on a cave wall. You have Emby.**

Reelhaul brings your Put.io and Offcloud media down from the cloud and home to your own disk.

![The library, with example media](docs/screenshot.png)

## What it does

- Shows your Put.io and Offcloud media in one library, as icons or a list, with a picture from each Put.io video
- Shows all your data together, or one cloud at a time
- Lets you browse your Put.io folders
- Suggests the right folder for each item, and lets you choose another
- Saves what you pick to your disk, then tells Emby to scan
- Continues where it stopped if the connection drops

Nothing is downloaded or deleted until you press a button.

## What you need

- An Umbrel with an external disk that has a media folder
- A Put.io or Offcloud account, or both
- Emby on the same Umbrel, if you want new media to appear there automatically

## Install

1. In Umbrel, open the App Store, open its menu, and choose **Community App Stores**.
2. Add `https://github.com/tmumbra/umbrel-reelhaul`, then install **Umbrel Reelhaul**.
3. In the app's settings on Umbrel, select your media folder.
4. Open Reelhaul and connect your accounts:

| Account | Where to find the key |
| --- | --- |
| Put.io | [app.put.io/oauth](https://app.put.io/oauth): create an app, click its key icon, and copy the OAuth token |
| Offcloud | [Your account page](https://offcloud.com/#/account), under API Key |
| Emby | Emby settings, Advanced, API Keys |

## Use

1. Select the media you want.
2. To change where something goes, press **Save to**.
3. Press one of the two buttons:
   - **Pull only** saves your media and keeps it in the cloud.
   - **Pull and delete** saves it, checks the copies, and then deletes it from the cloud.

By default, everything goes into named folders that Emby understands. Reelhaul copies video files and their subtitles.

## Update and uninstall

New versions appear in the Umbrel App Store. Updating keeps your settings.

Uninstalling removes the app and its saved keys. Your media stays in your media folder, outside the app. You can also cancel the keys in each account.

## Safety and privacy

- **Your disk:** Reelhaul never deletes or overwrites your files. If a different file has the same name, it adds a number to the new one. If a file with the same name and size is already there, it does not download it again.
- **Your clouds:** it deletes an item only when you ask, and only after every copied file is on your disk at its full size. If an Offcloud item also holds something Reelhaul did not copy, other than short sample videos, text, and pictures, it keeps the item and tells you.
- **Your keys:** they are stored in a private file on your Umbrel and never shown again. The file is not encrypted. Put.io and Offcloud keys travel only over HTTPS. The Emby key goes to the Emby address you set, normally inside your Umbrel. At home, your browser reaches Umbrel over plain HTTP, so use a network you trust or a private one such as Tailscale.
- **Pictures:** Put.io makes them from your videos. The app fetches them, so your browser contacts only your Umbrel.
- **No tracking:** the app contacts only Put.io, Offcloud, their download servers, and your Emby.

## Troubleshooting

| You see | What to do |
| --- | --- |
| "No media folder connected" | Select the folder in the app's settings on Umbrel |
| "The external disk is not mounted" | Reconnect the disk, then restart the app |
| "did not accept the key" | Create a new key and paste it in **Settings** |
| "Kept on Offcloud" | Your copy is saved. The message says why the item was not deleted |
| The disk is fuller than expected | Unfinished downloads are kept in the hidden folder `.reelhaul-incoming`. When nothing is downloading, you can delete it |
| Something is missing in Emby | Check that its folder belongs to a library in Emby |

Something else? [Open an issue](https://github.com/tmumbra/umbrel-reelhaul/issues). Please leave out your keys.

## More

- [Contributing](CONTRIBUTING.md): how the code is organized, tested, and released
- [Security](SECURITY.md): how to report a security problem
- [Changelog](CHANGELOG.md)

[MIT license](LICENSE). Independent app, not made by Umbrel, Emby, Put.io, or Offcloud.
