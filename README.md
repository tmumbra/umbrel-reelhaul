<img src="logo.png" width="120" alt="Four stripes from the seventies around a film reel">

# Reelhaul

**Plato had shadows on a cave wall. You have Emby.**

Reelhaul manages the media on your home server or your Mac: what you have, what is missing, and what is on its way. Watch on the Mac, on any screen at home, or in Emby.

![Reelhaul for Mac, with example media](docs/pictures/mac-overview.png)

## Download

| | |
| --- | --- |
| **Umbrel** | In the App Store menu, open **Community App Stores** and add `https://github.com/tmumbra/umbrel-reelhaul` |
| **Mac** | [Apple silicon (M1 or newer)](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac.dmg) or [Intel](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac-Intel.dmg) |

Both are complete, and neither needs the other. New here? Read [the guide for idiots](docs/GUIDE.md). It is short, complete, and occasionally funny.

## A quick look

| Umbrel | Mac |
| --- | --- |
| ![Overview on Umbrel](docs/pictures/umbrel-overview.png) | ![Settings on a Mac](docs/pictures/mac-settings.png) |
| **Overview:** one line that says whether everything is well, what is downloading, and your newest titles | **Settings:** four groups. On a Mac, one folder for everything |
| ![Downloads](docs/pictures/downloads.png) | ![Movies](docs/pictures/library.png) |
| **Downloads:** one small field to search or paste a link. What is downloading, up next and ready, in the same rows | **Library:** posters, whole and without frames |
| ![Dark](docs/pictures/dark.png) | ![The welcome, with three steps](docs/pictures/welcome.png) |
| **Dark**, in the same 70s colors | **Welcome:** three short lines |

**Sofa mode on the Mac, and the same look on your tablet and phone at home:**

![Home in sofa mode](docs/pictures/sofa.png)

**Music and audiobooks:**

![Music](docs/pictures/music.png)

**On a TV:**

![The page for your other screens](docs/pictures/tv.png)

<p align="center"><img src="docs/pictures/phone.png" width="260" alt="Overview on a phone">&nbsp;&nbsp;&nbsp;<img src="docs/pictures/phone-downloads.png" width="260" alt="Downloads on a phone"></p>

## What it does

- **One library:** movies, TV shows, music and other media in one place, next to your Put.io and Offcloud
- **Downloads:** search the sources you choose, or paste a magnet link. Everything goes into the right folder
- **What's on:** a page of posters with what is new and what people watch. Pick one and bring it home. Never a copy filmed in a cinema, never under 720p
- **Ready to watch:** with Emby connected, Reelhaul checks that a new video opens and is not too short, and only then tells you. If it is faulty, it looks for another version
- **Schedule and follow:** choose a title that is not available yet, and Reelhaul downloads it when it is. Follow a show, and every new episode downloads by itself. Each title has its own quality, and can go to Put.io or Offcloud instead
- **Feed:** paste a feed from a site where you follow shows. What appears in it from now on downloads by itself
- **Watch on a Mac:** press **Sofa mode**, then Play. Only the film, with subtitles when you choose them. It goes on where it stopped, the next episode follows, and AirPlay sends it to an Apple TV, or a Chromecast plays it with your phone as the remote
- **Watch on other screens:** turn it on, and open reelhaul.local (Mac) or umbrel.local:7336 (Umbrel) on a TV, iPad or phone at home. Your streams are there too. It plays, and takes a magnet link to download at home. Settings and keys stay where they are. The Umbrel plays its own films and those on Put.io. It sends a film as it is when the screen can play it, and makes it fit when it cannot
- **Music and audiobooks:** they play in Reelhaul, with playlists you make yourself. A book goes on where you stopped
- **Put.io:** on the Mac, watch what is there without a download, or bring it home
- **Streams:** paste the link of a list you have. Reelhaul comes without any, and never looks for one. When a stream stops, the next one goes on by itself. Nothing is recorded
- **Shows by season:** search a show, see what is out, what you have and what comes next. Films that are not out yet can be scheduled
- **Calendar, Continue watching, Complete the set:** what comes soon, what you were watching, and the missing films of a series you have
- **Missing episodes:** see the gaps in your shows, each with a download that is ready to add
- **Cleanup:** see duplicates, watched titles and low quality, and get a better version
- **Subtitles:** the ones in a download come along, and Emby finds the rest in your languages
- **No upload:** nothing you download is shared with others, not even while it downloads
- **VPN:** optional. On Umbrel, downloads stop if it stops. On a Mac, they use the VPN of the Mac
- **Quiet news:** a dot in the menu and a number on the tab when something is ready. On a Mac, the Dock shows it too, with the download progress
- **Updates:** Reelhaul tells you when a new version is out. On a Mac, one press updates it

## Install on Umbrel

You need an external disk with a media folder. Emby on the same Umbrel, Put.io and Offcloud are optional.

1. In Umbrel, open the App Store, open its menu, and choose **Community App Stores**.
2. Add `https://github.com/tmumbra/umbrel-reelhaul`, then install **Reelhaul**.
3. In the app's settings on Umbrel, select your media folder.
4. Open Reelhaul and connect your accounts in **Settings**:

| Account | Where to find the key |
| --- | --- |
| Put.io | [app.put.io/oauth](https://app.put.io/oauth): create an app, click its key icon, and copy the OAuth token |
| Offcloud | [Your account page](https://offcloud.com/#/account), under API Key |
| Emby | Emby settings, Advanced, API Keys |

5. To download at home, turn on **Download to this Umbrel** in **Settings**, and choose your search sources.

## Install on your Mac

It runs on macOS 12 or newer, with a download for Apple silicon (M1 or newer) and one for Intel. Not sure which? Apple menu, About This Mac: **Chip** means Apple silicon, **Processor** means Intel. Everything it needs is inside, the player too: no server, and nothing else to install.

1. Download Reelhaul for Mac, [Apple silicon](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac.dmg) or [Intel](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac-Intel.dmg). Open it, and drag **Reelhaul** onto **Applications**.
2. Open Reelhaul. It has no paid Apple certificate, so macOS stops it the first time. Press **Done**, then open **System Settings**, **Privacy & Security**, scroll down, and press **Open Anyway**. This is needed once.
3. Everything is saved in your Downloads folder. To use another folder or disk, open **Settings** and press **Change** under **Home sweet folder**.
4. To download, choose your search sources in **Settings**. Put.io, Offcloud and Emby are optional.

When a new version is out, Overview says so right after you open Reelhaul, and **Update** installs it. Keep Reelhaul in Applications, so it can update itself. **From 2.5.0 or older, download it once more by hand:** the Update button of those versions could stop halfway.

It does not open? Run `/Applications/Reelhaul.app/Contents/MacOS/Reelhaul --check` in Terminal. It says in one line what is wrong.

In the Reelhaul menu, **Open Magnet Links with Reelhaul** brings every magnet link you click to Reelhaul. Nothing starts until you press **Download**. Downloads run while the app is open. You can also build the app yourself with `sh mac/build.sh`.

## Good to know

**Folders.** A movie goes into its own folder, and an episode into its show and season. If a name says too little, Reelhaul asks once. You choose the four folders in **Settings**.

**Only what you use.** Put.io, Offcloud and Emby appear once you connect them. Without them, Reelhaul is a download manager.

**Search sources.** Reelhaul comes without any. You choose them from the list of [Prowlarr](https://prowlarr.com), which is part of the app. Download only what you have the right to.

**Speed.** Scheduled means full speed from midnight to 7, and at most 3 MB per second during the day. Up to three downloads run at once. The upload limit is 0, so some people may send to you more slowly.

**A faulty download.** It stays on your disk until you delete it. Reelhaul tries up to three versions, then leaves the choice to you.

**Resources.** The engine ([Transmission](https://transmissionbt.com)), the search and the VPN ([Gluetun](https://github.com/qdm12/gluetun)) run only while there is work. On Umbrel they have fixed limits for memory and processor.

**Subtitles.** Connect a free Open Subtitles account in **Settings**, or the one you use in Emby.

**Updates.** Reelhaul checks GitHub when it starts, and a few times a day, for a new version, and nothing else is sent. You can turn that off in **Settings**. On Umbrel, new versions come through the App Store and keep your settings. Uninstalling removes the app and its keys, and your media stays.

## Safety and privacy

- **Your disk:** a saved file is deleted only when you select it and confirm, and it is never overwritten. If a different file has the same name, the new one gets a number.
- **Your clouds:** an item is deleted only when you ask. After a download, that happens only when every copied file is on your disk at its full size.
- **Your keys:** they are stored in a private file on your Umbrel and never shown again. The file is not encrypted. Put.io and Offcloud keys travel only over HTTPS. At home, your browser reaches Umbrel over plain HTTP, so use a network you trust or a private one such as Tailscale.
- **Watch on other screens:** it is off until you turn it on. It has no password, so everyone in your home can watch while it is on. Never open its port to the internet.
- **Your live lists:** only you add them. Their links stay on your Mac or Umbrel.
- **Your VPN:** with a VPN chosen, the engine and the search have no other way out. Without one, others in a download can see your home address.
- **Who is contacted:** Put.io, Offcloud and your Emby, the sources you search, the trackers and other people of a download, and your VPN. To find missing episodes, the names of your shows go to [TVmaze](https://www.tvmaze.com). You can turn that off in **Settings**. For posters, the short stories and the kind of film on your other screens, titles go to [Wikipedia](https://www.wikipedia.org) and TVmaze. For **What's on**, Reelhaul asks Wikipedia which films are looked up most and TVmaze what is on tonight. With your own [TMDB](https://www.themoviedb.org) key, it asks TMDB instead, and the titles you search there go to TMDB. To check for a new version, Reelhaul asks GitHub twice a day. A feed you paste is read every half hour. For release dates and film series, titles go to [Wikidata](https://www.wikidata.org). The logos of your streams come from the addresses in your own list, and the picture of a live video from YouTube or Twitch. With Open Subtitles connected, the name and a fingerprint of a film go to Open Subtitles. With Watch on other screens on, devices on your home network can watch your films, and nothing else. There is no tracking.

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

- [The guide for idiots](docs/GUIDE.md): everything, step by step
- [Contributing](CONTRIBUTING.md): how the code is organized, tested, and released
- [Security](SECURITY.md): how to report a security problem
- [Changelog](CHANGELOG.md)

Episode lists come from [TVmaze](https://www.tvmaze.com) (CC BY-SA). This product uses the TMDB API but is not endorsed or certified by TMDB. What is on which service comes from JustWatch.

[MIT license](LICENSE). Independent app, not made by Umbrel, Emby, Put.io, or Offcloud.
