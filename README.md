<img src="logo.png" width="120" alt="The Reelhaul logo: a film reel with four stripes">

# Reelhaul

Reelhaul is a media server for your home. It keeps your movies, TV shows, music and audiobooks in one library, brings in what is missing, and plays everything on the screens you already have.

It runs on an [Umbrel](https://umbrel.com) home server or on a Mac. Your media stays on your own disk. There is no company server behind it, no account to create, and no tracking.

![Home on another screen, with example media](docs/pictures/home-dark.jpg)

## Contents

[Features](#features) · [Install](#install) · [Using Reelhaul](#using-reelhaul) · [Privacy and security](#privacy-and-security) · [Troubleshooting](#troubleshooting) · [License](#license)

## Features

**Library**

- Movies, TV shows, music and audiobooks in one place, together with your files on Put.io and Offcloud
- Titles, seasons, episodes and quality are read from the file names, and every file goes into the right folder
- Missing episodes, duplicates, watched titles and low quality are listed, each with a way to put it right
- A calendar of what comes next, and the missing films of a series you have

**Downloads**

- Search the sources you choose, or paste a magnet link
- Schedule a title that is not available yet, follow a show, or add an RSS feed
- Quality limits for each title: no copies filmed in a cinema, and no video under 720p
- With Emby connected, every new video is checked. If one is faulty, Reelhaul looks for another version
- Nothing is uploaded: what you download is not shared with others
- Optional VPN. On Umbrel, downloads stop when the VPN stops

**Playback**

- Plays in the Mac app and in the browser of a TV, tablet or computer at home
- Sends a file as it is when the screen can play it, and converts it only when it cannot
- Goes on where you stopped, on every screen, and starts the next episode
- Subtitles in your languages, a choice of audio tracks, and clearer dialogue when you want it
- Music with playlists, and audiobooks that remember your place
- AirPlay and Chromecast from the Mac
- Your own live streams, from a list you add yourself

| Film page | Library |
| --- | --- |
| ![A film page](docs/pictures/film.jpg) | ![The movie library](docs/pictures/movies.jpg) |
| **Overview** | **Settings** |
| ![The overview of the server](docs/pictures/overview.jpg) | ![Settings](docs/pictures/settings.jpg) |

The pictures show example media with invented titles.

## Install

| System | Requirements | How |
| --- | --- | --- |
| **Umbrel** | umbrelOS, and an external disk with a media folder | Add the community app store below |
| **Mac, Apple silicon** | macOS 12 or newer, M1 or newer | [Reelhaul-Mac.dmg](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac.dmg) |
| **Mac, Intel** | macOS 12 or newer | [Reelhaul-Mac-Intel.dmg](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac-Intel.dmg) |

Each version is complete, and neither needs the other. The [user guide](docs/GUIDE.md) explains every step.

### Umbrel

1. In Umbrel, open the App Store, open its menu, and choose **Community App Stores**.
2. Add `https://github.com/tmumbra/umbrel-reelhaul`, then install **Reelhaul**.
3. In the app's settings on Umbrel, select your media folder.
4. Open Reelhaul. To download at home, turn on **Download to this Umbrel** in **Settings**, and choose your search sources.

### Mac

1. Download the version for your Mac. If you are not sure, open the Apple menu and choose **About This Mac**: **Chip** means Apple silicon, **Processor** means Intel.
2. Open the file and drag **Reelhaul** onto **Applications**.
3. Open Reelhaul. The app is not notarized by Apple yet, so macOS stops it the first time. Press **Done**, open **System Settings**, **Privacy & Security**, scroll down, and press **Open Anyway**. This is needed once.
4. Files are saved in your Downloads folder. To use another folder or disk, open **Settings** and press **Change** under **Home sweet folder**.

If the app does not open, run this in Terminal. It names the problem in one line.

```bash
/Applications/Reelhaul.app/Contents/MacOS/Reelhaul --check
```

### Accounts

All accounts are optional. Connect them in **Settings**.

| Account | What it adds | Where to find the key |
| --- | --- | --- |
| Put.io | Your files there. On the Mac, they also play without a download | [app.put.io/oauth](https://app.put.io/oauth): create an app, click its key icon, and copy the OAuth token |
| Offcloud | Your files there | [Your account page](https://offcloud.com/#/account), under API Key |
| Emby | Emby learns about every new file | Emby settings, Advanced, API Keys |
| Open Subtitles | Subtitles in your languages | A free account |

## Using Reelhaul

**Other screens.** Turn on **Watch on other screens** in **Settings**. Then open `reelhaul.local` (Mac) or `umbrel.local:7336` (Umbrel) in a browser at home. Those screens can play, and add a magnet link. They cannot see your settings or keys.

**Search sources.** Reelhaul comes without any. You choose them from the list of [Prowlarr](https://prowlarr.com), which is part of the app. Download only what you have the right to.

**Speed.** Scheduled means full speed from midnight to 7, and at most 3 MB per second during the day. Up to three downloads run at once.

**Resources.** The download, search and VPN programs run only while there is work. On Umbrel, they have fixed limits for memory and processor. Work that can wait is done at night, and pauses when the server gets warm.

**Updates.** Reelhaul checks GitHub for a new version when it starts and a few times a day. You can turn that off in **Settings**. On a Mac, the app updates itself. On Umbrel, new versions come through the App Store and keep your settings.

**Uninstalling.** This removes the app and its keys. Your media stays.

## Privacy and security

Reelhaul has no server, no accounts and no tracking. We never see what you have or what you watch.

**Your files**

- A saved file is deleted only when you select it and confirm. No file is ever overwritten.
- An item in a cloud is deleted only when you ask, and after a download only when every file is on your disk at its full size.

**Your keys**

- Keys are kept in a private file on your own server and never shown again. The file is not encrypted.
- Keys for Put.io and Offcloud travel only over HTTPS. At home, your browser reaches Umbrel over plain HTTP, so use a network you trust, or a private one such as Tailscale.

**Your home network**

- **Watch on other screens** is off until you turn it on. It has no password, so everyone on your home network can watch while it is on. Never open its port to the internet.
- With a VPN chosen, downloads and searches have no other way out. Without one, others in a download can see your home address.

**Who Reelhaul contacts**

To do its work, Reelhaul asks other services, directly from your server:

| Service | What it receives | Why |
| --- | --- | --- |
| [Wikipedia](https://www.wikipedia.org), [Wikidata](https://www.wikidata.org) | Titles | Posters, stories, release dates, film series, popular films |
| [TVmaze](https://www.tvmaze.com) | Names of shows | Episode lists, posters, what is on. The search for missing episodes can be turned off |
| [TMDB](https://www.themoviedb.org) | Titles you search in **What's on** | Only with your own key |
| Open Subtitles | Your account, and the name and fingerprint of a film | Only when connected |
| Put.io, Offcloud, Emby | Your key, and what you ask for | Only when connected |
| GitHub | Nothing about you or your library | To learn about new versions |
| Search sources, trackers, your VPN | What you search and download | Only when you use them |
| Addresses in your feeds and stream lists | A request for the feed, stream or logo | Only the ones you add |

To report a security problem, see [SECURITY.md](SECURITY.md).

## Troubleshooting

| You see | What to do |
| --- | --- |
| "No media folder connected" | Select the folder in the app's settings on Umbrel |
| "The external disk is not mounted" | Reconnect the disk, then restart the app |
| "did not accept the key" | Create a new key and paste it in **Settings** |
| "Kept on Offcloud" | Your copy is saved. The message says why the item was not deleted |
| "Not available yet" | No source has it now. Press **Schedule**, and Reelhaul keeps looking |
| A source is named as silent | It did not answer in time. The results of the others are complete |
| A source "is skipped for half an hour" | It did not answer twice in a row. Reelhaul asks it again later |
| "Emby could not download subtitles" | Sign in to Open Subtitles in Emby. A free account has a daily limit |
| "Waiting for VPN" | Check the key in **Settings**. A new key from your VPN often helps |
| The disk is fuller than expected | Unfinished downloads are kept in the hidden folder `.reelhaul-incoming`. When nothing is downloading, you can delete it |
| Something is missing in Emby | Check that its folder belongs to a library in Emby |
| A Chromecast does not show up | It must be on the same Wi-Fi. macOS asks once whether Reelhaul may look around at home: allow it in **System Settings**, **Privacy & Security**, **Local Network** |
| A film does not play from the Umbrel | The Umbrel makes most films fit the screen. Copy-protected films do not play. A very large film can be too much for a small Umbrel: Emby can play it |
| A TV cannot open reelhaul.local | Turn on **Watch on other screens** on the Mac, and keep the Mac awake. If macOS asks whether Reelhaul may accept connections, press **Allow**. Some TVs do not know .local names: open the address shown in **Settings** with the Mac's name instead |
| "This link is not a feed" | Copy the RSS link of the feed, not the address of the page |

Something else? [Open an issue](https://github.com/tmumbra/umbrel-reelhaul/issues). Please leave out your keys.

## More

- [User guide](docs/GUIDE.md)
- [Changelog](CHANGELOG.md)
- [How the code is organized and tested](CONTRIBUTING.md)
- [Third-party software and licenses](THIRD-PARTY.md)

## License

Copyright 2026 tmumbra. Reelhaul is published under the [PolyForm Strict License 1.0.0](LICENSE).

The source code is public so that everyone can read and check it. You may use Reelhaul for personal and other noncommercial purposes. You may not distribute it, change it, or use it commercially.

Reelhaul builds on the work of others, among them FFmpeg, Transmission and Prowlarr. Their names and licenses are in [THIRD-PARTY.md](THIRD-PARTY.md) and in the app, under **Settings**, **End credits**. Episode data comes from TVmaze (CC BY-SA). This product uses the TMDB API but is not endorsed or certified by TMDB. What is on which service comes from JustWatch.

Reelhaul is an independent app. It is not made by or connected with Umbrel, Apple, Emby, Put.io or Offcloud.
