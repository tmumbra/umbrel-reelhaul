<img src="icon.png" width="120" alt="A cave drawing of a candle and its shadow">

# Umbrel Reelhaul

**Plato had shadows on a cave wall. You have Emby.**

Reelhaul brings your Put.io and Offcloud media down from the cloud and home to your own disk. It can also download magnet links at home.

![The library, with example media](docs/screenshot.png)

## What it does

- Shows your Put.io and Offcloud media in one library, as icons or a list, with a picture from each Put.io video
- Shows all your data together, or one cloud at a time
- Lets you browse your Put.io folders
- Suggests the right folder for each item, and lets you choose another
- Saves what you pick to your disk, then tells Emby to scan
- Downloads magnet links on your Umbrel and sorts them into movies and shows, with or without a VPN
- Shows what is on your disk, with posters from Emby, and opens it there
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

## Local: download at home

1. In **Settings**, turn on **Download at home**.
2. Choose a VPN if you want one, and paste its WireGuard key or file. Without a VPN, others in the download can see your home address.
3. Open **Local** and paste a magnet link. You can paste anywhere on the page.

A movie goes into its own folder in Movies, and an episode into its show and season in TV. If the name does not say which it is, Reelhaul asks. When everything is in place, it removes the link and stops sharing.

| Speed | What it does |
| --- | --- |
| Fast at night | Full speed from midnight to 7, and at most 3 MB per second during the day |
| Always fast | Full speed |
| Always slow | At most 3 MB per second |

Up to three downloads run at once. The engine ([Transmission](https://transmissionbt.com)) and the VPN ([Gluetun](https://github.com/qdm12/gluetun)) run only while there is something to download, and have fixed limits for memory and processor.

Subtitles inside a download are saved with the video. For missing ones, set up Open Subtitles in Emby.

Download only what you have the right to.

## Update and uninstall

New versions appear in the Umbrel App Store. Updating keeps your settings.

Uninstalling removes the app and its saved keys. Your media stays in your media folder, outside the app. You can also cancel the keys in each account.

## Safety and privacy

- **Your disk:** Reelhaul never deletes or overwrites your saved files. It removes only its own unfinished downloads. If a different file has the same name, it adds a number to the new one. If a file with the same name and size is already there, it does not download it again.
- **Your clouds:** it deletes an item only when you ask, and only after every copied file is on your disk at its full size. If an Offcloud item also holds something Reelhaul did not copy, other than short sample videos, text, and pictures, it keeps the item and tells you.
- **Your keys:** they are stored in a private file on your Umbrel and never shown again. The file is not encrypted. Put.io and Offcloud keys travel only over HTTPS. The Emby key goes to the Emby address you set, normally inside your Umbrel. At home, your browser reaches Umbrel over plain HTTP, so use a network you trust or a private one such as Tailscale.
- **Pictures:** Put.io makes them from your videos. The app fetches them, so your browser contacts only your Umbrel.
- **Your VPN:** with a VPN chosen, the engine has no other way out, so a stopped VPN stops the download. The key is stored like the others.
- **No tracking:** the app contacts only Put.io, Offcloud, their download servers, and your Emby. Local also contacts your VPN, and the trackers and other people of each download.

## Troubleshooting

| You see | What to do |
| --- | --- |
| "No media folder connected" | Select the folder in the app's settings on Umbrel |
| "The external disk is not mounted" | Reconnect the disk, then restart the app |
| "did not accept the key" | Create a new key and paste it in **Settings** |
| "Kept on Offcloud" | Your copy is saved. The message says why the item was not deleted |
| "Waiting for VPN" | Check the key in **Settings**. A new key from your VPN often helps |
| The disk is fuller than expected | Unfinished downloads are kept in the hidden folder `.reelhaul-incoming`. When nothing is downloading, you can delete it |
| Something is missing in Emby | Check that its folder belongs to a library in Emby |

Something else? [Open an issue](https://github.com/tmumbra/umbrel-reelhaul/issues). Please leave out your keys.

## More

- [Contributing](CONTRIBUTING.md): how the code is organized, tested, and released
- [Security](SECURITY.md): how to report a security problem
- [Changelog](CHANGELOG.md)

[MIT license](LICENSE). Independent app, not made by Umbrel, Emby, Put.io, or Offcloud.
