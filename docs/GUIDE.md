# The Reelhaul guide for idiots

*For people who are not idiots, but would like to be treated like one for about ten minutes. It is very relaxing.*

Reelhaul is a small app that fetches movies, TV shows, music and books, puts each one in the right folder, and then quietly gets out of the way. It runs on an Umbrel home server or on a Mac. On a Mac it also plays them. On an Umbrel it leaves that to Emby, or hands the film to the nearest screen.

This guide covers everything. You can read it from the top, which is traditional, or skip to the part that is currently on fire.

- [Before you start](#before-you-start)
- [Getting Reelhaul](#getting-reelhaul)
- [The first minute](#the-first-minute)
- [Overview](#overview)
- [Getting something](#getting-something)
- [Downloads](#downloads)
- [Your library](#your-library)
- [Watching](#watching-mac-only)
- [Watching on other screens](#watching-on-other-screens)
- [Streams](#streams-mac-only)
- [Put.io and Offcloud](#putio-and-offcloud)
- [Settings](#settings)
- [Knowing when something is new](#knowing-when-something-is-new)
- [Updates](#updates)
- [When something goes wrong](#when-something-goes-wrong)
- [Things Reelhaul will never do](#things-reelhaul-will-never-do)

---

## Before you start

You need one of these:

| | What you need |
| --- | --- |
| **Umbrel** | An Umbrel with an external disk, and a folder on that disk for your media. Most people call it Media, out of a deep respect for tradition. |
| **Mac** | A Mac with macOS 12 or newer. Apple chip or Intel chip, Reelhaul does not mind, as long as you take the right download. It is not that kind of app. |

You may also want, but do not need:

- **Emby**, to watch everything on your TV.
- **Put.io** or **Offcloud**, two cloud services that download things for you while you are busy having a life.

## Getting Reelhaul

### On Umbrel

1. Open the **App Store** on your Umbrel.
2. Open the menu in the top corner and choose **Community App Stores**.
3. Paste `https://github.com/tmumbra/umbrel-reelhaul` and press **Add**.
4. Install **Umbrel Reelhaul**. Admire the icon briefly. It is a candle. It has a shadow. There is a story behind it, but this is not the time.
5. In the app's settings on Umbrel, choose your Media folder. This is the only hard part. It was not very hard.

### On a Mac

1. Download Reelhaul for Mac: [Apple silicon](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac.dmg) or [Intel](https://github.com/tmumbra/umbrel-reelhaul/releases/latest/download/Reelhaul-Mac-Intel.dmg). Which one? Apple menu, **About This Mac**. If it says **Chip**, take Apple silicon. If it says **Processor**, take Intel. If it says nothing, you are looking at a toaster.
2. Open what you downloaded, and drag **Reelhaul** onto **Applications**. They are in the same window, a finger's width apart. There is also a page called *Start here*, for people who read things.
3. Open Reelhaul. macOS will refuse, because Reelhaul did not pay Apple for a certificate. Press **Done**, never **Move to Trash**. Open **System Settings**, then **Privacy & Security**, scroll down, and press **Open Anyway**. The button is there for about an hour, and then it sulks: open Reelhaul once more to get it back.

You only do this once. Later versions arrive by themselves, with the **Update** button.

**It does not open?** Open **Terminal** (Cmd + Space, type *Terminal*, press Return), paste this line and press Return. It says in one line what is wrong:

```
/Applications/Reelhaul.app/Contents/MacOS/Reelhaul --check
```

Everything you download goes straight into your **Downloads** folder. No subfolders, no surprises. Films and music that were already there show up too. Your invoices do not. Want Movies and TV shows apart, or on an external disk? See [Settings](#settings). What is already downloaded stays where it is: moving house is your job.

## The first minute

![The welcome card, with three steps](pictures/welcome.png)

The first time you open Reelhaul, a card with three steps says hello:

1. **Where things go.** Already done. Reelhaul did it while you were reading the word "welcome".
2. **Where to search.** Press **Choose**, tick two or three sources, and close the window. Two or three is the right number. Thirty is not the right number. Thirty is how you end up waiting a long time for a search while every source has its say, like a committee.
3. **Get something.** Press **Open Downloads**, and carry on reading below.

Press **Done** when you have had enough welcoming. The card goes away and never comes back, like a good houseguest.

## Overview

![Overview on Umbrel](pictures/umbrel-overview.png)

Overview is the first page. It shows, from top to bottom:

- **Problems, if there are any.** One orange line each, with one button that fixes it. When there are no problems, there are no lines, and there is no "Everything is fine!" banner either. Silence is the banner.
- **A new version**, if one is out. A green line with one button. More on that under [Updates](#updates).
- **Your numbers.** Movies, TV shows, what is downloading, and how much free space is left. Each number is a link to its page.
- **What is downloading**, only while something is.
- **One row of the newest**, as posters. One row. The rest is in the library, where it lives.

The **I'm an idiot** button in the corner opens a shorter version of this guide inside the app. It is there for everyone. Nobody checks.

## Getting something

There are three ways, and they all end at the same Download button.

**Search.** Open **Downloads**, type a title in the small field at the top, and press Return. Posters arrive as the sources answer. Press **Download** under the one you mean. Reelhaul picks the best version by itself, so you never have to read a file name with eleven dots in it.

**Paste a magnet link.** A link that starts with `magnet:` can be pasted anywhere in Reelhaul. A card appears with the title, a poster, and **Download**.

**Click a magnet link on a website (Mac only).** In the **Reelhaul** menu, choose **Open Magnet Links with Reelhaul**. From then on, every magnet link you click opens in Reelhaul. Nothing starts until you press **Download**. Reelhaul is helpful, not presumptuous.

**Not out yet?** Search for it anyway, and press **Schedule** under the results. Reelhaul waits for the day it comes out, then looks every hour until it is there. No point knocking before the door exists. It only checks what you scheduled, nothing else. In the same window you choose the quality for this one title, and, if a cloud is connected, where it goes: here, Put.io or Offcloud.

**Follow a show.** Open a show, from a search or in your library, and press **Follow**. Its dates are on the **Calendar**, with everything else you follow. Every new episode now downloads by itself, the way a cat comes home: without being asked, and at odd hours. **Unfollow**, there or on the Calendar, stops it. What you have stays.

**Paste a feed.** Some sites keep a list of the shows you follow there, as a feed (RSS). Copy its link, open **Settings**, and press **Add** next to **Feed**. Whatever appears in it from now on downloads by itself. What was in it before is left alone, so pasting a feed does not start an avalanche.

## Downloads

![Downloads](pictures/downloads.png)

The Downloads page has three short lists, all in the same style:

| List | What it shows |
| --- | --- |
| **Downloading** | A bar that grows, the time left, where it will be saved, and buttons to pause or remove it. |
| **Up next** | Scheduled titles, waiting to exist. |
| **Ready** | What arrived. The folder button takes you to it in your library. The × takes it off the list. |

**Clear list** empties the Ready list. Your files stay exactly where they are. Clearing a list is not deleting a movie, in the same way that tearing up a shopping list does not make the shop disappear.

## Your library

![Movies](pictures/library.png)

**Movies**, **TV shows**, **Music** and **Other media** live in the menu on the left. Each page has:

- **Its own small search**, in the same place as on every other page.
- **Filters** next to the search, each with a count. A filter only appears when it has something in it, so you will never be offered "Duplicates 0", which would be a strange thing to be offered.
- **Grid or list**, with the two small buttons in the corner.

A TV show keeps all its seasons together. Click a show to see its episodes.

**Filters you may see:**

| Filter | Meaning |
| --- | --- |
| **Duplicates** | The same title more than once. Keep the best, delete the rest, if you like. |
| **Low quality** | Something small and blurry. **Find a better copy** finds a better one. |
| **Watched** | Emby says you have seen it. |
| **Missing** | TV shows with gaps. Each missing episode comes with a download, ready to add. |

**Deleting.** Tick the box on a poster, or several, and press **Delete**. Reelhaul asks once more, because deleting is forever, and forever is a long time to regret something.

## Watching (Mac only)

Press the small **Play** button on a poster, next to an episode, or the big **Play** at the top of a movie or show. It plays right there, in Reelhaul. No other app, no codec packs, no tears.

- **The bar** at the bottom goes away after two seconds. Move the mouse and it is back, like a good waiter.
- **Keys:** Space pauses, the arrows go ten seconds back or ahead, F fills the screen, Esc goes back.
- **Subtitles** next to the film or inside it appear in your language. In the same menu you make them larger, or move them in time when they arrive before the actors.
- **Stopped halfway?** It asks whether to go on or start over. Reelhaul remembers, so you do not have to, which is the whole idea of a computer.
- **A show?** The next episode starts after ten seconds. **Cancel** is there for the strong.
- **Small window:** the film stays in a corner, above everything else. Your spreadsheet will never know.
- **Watch on:** a Chromecast or an Apple TV at home. With a Chromecast, the Mac and your phone become the remote. Keep the Mac awake.

**Got 90 minutes?** On **Movies**, this button shows what you have not seen and what ends before bedtime.

## Watching on other screens

In **Settings**, turn on **Watch on other screens**. Press **Show code** and point your phone at it, or open the address yourself: `reelhaul.local` for a Mac, `umbrel.local:7336` for an Umbrel. Your films are there, in a dark room of their own. Your streams are there too. They need a browser that can play them, like Safari or Chrome.

![The page for your other screens](pictures/tv.png)

On top is one big picture: what you were watching, or what is new. **Play** starts it at once. The menu has Home, Movies, TV series and Streams. Everything goes up and down, never sideways. Press a poster for its story.

- **With the remote of the TV:** the arrows move, OK opens, Back goes back. During a film, left and right jump ten seconds, OK pauses, and down goes to the buttons.
- **The pictures:** from Emby when it is connected, else from TVmaze and Wikipedia. When nobody has a poster, the Mac takes a scene from the film.

- **The remote:** while a film plays on the Mac, the page on your phone has the buttons for it. Nobody has to get up.
- **Phone home:** found a magnet link on your phone? Paste it at the bottom of that same page, and it downloads at home.
- Those devices can only watch: they never see your settings, keys or clouds. There is no password, so anybody in your home can watch while it is on.
- The Umbrel plays its own films and those on Put.io. A film goes out as it is when the screen can play it. When it cannot, the Umbrel makes it fit while you watch, one film at a time, and your other apps go first.
- Copy-protected films do not play, and subtitles that are pictures are not shown.
- Keep the Mac awake while someone watches. It is a Mac, not a cinema, and it does like a nap.

## Streams

On a Mac you watch them in Reelhaul itself, and on your other screens. On an Umbrel you add them under **Streams**, and watch them on the page for other screens. Four eyes starts on the Mac.

It starts empty, on purpose. Reelhaul brings no streams and never looks for any. Paste the link of a list you have, of one stream, or of a live video on YouTube or Twitch. For the next one, press **Invite or kick out**. The same window shows what you added, with **Remove** beside it. Removed the wrong one? **Undo** waits a few seconds.

- **The star** keeps a stream within reach.
- **Follow a YouTube channel:** paste the link of the channel, like youtube.com/@name. Reelhaul looks every ten minutes, tells you when it is live, and shows when the next live video starts if the channel says so. Did you add a single video? Press the three dots, then **Follow this YouTube channel**.
- **Several links for one show:** paste them all at once, one under the other, and give the show a name. There is no limit. A link that is not on yet is welcome too.
- **The show goes on:** when a stream stops, the next one that works takes over by itself. The same one from another list is in reserve already. YouTube and Twitch come last, because they do not say when they stop.
- **The three dots** beside a stream: its name, its backups and their order, more links, and **Hide** or **Remove**.
- **Four eyes:** four streams on one screen, silent at the start. Press a place to fill it, with one of your streams or a pasted YouTube link. Press a picture to hear it, and double-click it to make it the big one. A YouTube channel that is not live yet keeps its place and starts by itself.
- **Saved sets,** at the top of Four eyes: give these four a name, and they come back with one press, on your other screens too. Make as many sets as you like. The keys 1 to 4 choose the sound. Every stream counts as a viewer for whoever sends it, and some allow only one.
- **Hide and show:** untick the groups you never watch. Stars, and streams you added alone, always stay.
- Nothing is recorded. Use only what you have the right to watch.

## Put.io and Offcloud

Once connected, each cloud has its own page in the menu, with its files and folders. Movies, TV shows, music and the rest are apart, a show is one poster, and you sort them by newest, name or size. **Not on my disk yet** hides what is home already. In the wrong group? Tick it and press **Move**. Press **Download** to bring something home. With **Delete from cloud after download** turned on in Settings, Reelhaul removes it from the cloud, but only after every file has arrived at its full size. Not before. Never before.

## Settings

![Settings on a Mac](pictures/mac-settings.png)

Settings has four groups. Every change is saved the moment you make it. There is no Save button, because there is nothing to forget to press.

**Downloads**

| Setting | What it does |
| --- | --- |
| **Save to** (Mac) | One folder for everything. Reelhaul sorts it into Movies, TV, Music and Other inside. Press **Change** to pick another folder or an external disk. |
| **Movies, TV shows, Music, Other media** (Umbrel) | A folder for each, on your external disk. |
| **Search sources** | Where Reelhaul looks. Reelhaul comes with none, on purpose. You choose. |
| **Preferred quality** | 2160p, 1080p or 720p. That one is shown first. |
| **Download to this Umbrel** (Umbrel) | Lets your Umbrel download by itself. Without it, Reelhaul only manages what is there and what is in your clouds. |
| **Speed** | **Full**, **Scheduled** (full speed from midnight to 7, gentle during the day), or **Limited**. |
| **VPN** (Umbrel) | Optional. With one chosen, downloads stop if the VPN stops. On a Mac, Reelhaul uses the Mac's own VPN. |
| **Delete from cloud after download** | See above. Never before. |

**Keeping the shelves honest:** **Missing episodes**, **Subtitles** in the languages you choose, **Space guard** (a nudge when the disk is nearly full), and **Watchlist**, which imports a list from Letterboxd or IMDb.

**Friends with keys:** connect **Put.io**, **Offcloud**, **Emby** and **Open Subtitles**. Open Subtitles is a free account: the Connect window shows the three steps, about two minutes, no card. Each one shows where to find its key. You paste it, Reelhaul checks it, and nobody ever sees it again, including you.

**More rooms, same films:** **Watch on other screens**, and **Appearance**, light or dark.

**Show more** opens what most people need once: the feed, the speed, **Notifications**, **Your setup** (your choices in one small file, for another Mac or Umbrel) and **Make a report** (a few lines for whoever helps you). There is no key in either.

**Feed** sits under **Show more**: paste it once, and forget about it. That is what it is for.

![Dark](pictures/dark.png)

## Knowing when something is new

Reelhaul does not shout. When something is ready:

- A small **orange dot** appears next to **Downloads** in the menu, and next to the page where the new thing lives.
- The **browser tab** shows a number.
- **On a Mac**, the Dock icon shows the number too, and a thin bar on the icon shows how far the downloads are. You also get one Mac notification, with the poster.

Open the page and the dot goes away. That is the whole system. It was designed by people who have had enough of being notified.

## Updates

When a new version is out, a green line on Overview says so, a few seconds after you open Reelhaul. In a hurry? **Settings**, **Updates**, **Check now**.

- **On a Mac**, press **Update**. Reelhaul fetches the new version from this page, checks that it really is Reelhaul, closes, and opens again a little wiser. The Update button of 2.5.0 and older could stop halfway, so from there, download the new one once by hand. If you keep Reelhaul in your Applications folder, it can update itself. Anywhere else, macOS will not let it, and Reelhaul will say so.
- **On Umbrel**, press **App Store**, then **Update**, the same as every other app.

Your settings, keys and downloads stay. **Later** hides the line until the next version. You can turn the check off in **Settings**, next to **Check now**.

## On your phone

![Reelhaul on a phone](pictures/phone.png)

Everything works on a phone too. The menu hides behind the button in the top corner. On Umbrel, open `http://umbrel.local:7335` on your phone while you are at home.

## When something goes wrong

| You see | What it means, and what to do |
| --- | --- |
| **No media folder connected** | Umbrel does not know where your media lives. Choose the folder in the app's settings on Umbrel. |
| **The external disk is not mounted** | The disk is unplugged, asleep, or sulking. Plug it in, then restart the app. |
| **did not accept the key** | Make a new key on the service's website, and paste it in Settings. |
| **Not available yet** | Nobody has it yet. Press **Schedule**. |
| **X is skipped for half an hour** | That source did not answer twice in a row. The others carry on. It will be asked again later, politely. |
| **It is only 3 min long** | The download is not what it claimed. Reelhaul looks for another version, up to three times. The faulty file stays until you delete it. |
| **Is this a movie or a TV show?** | The name was too vague. Press the right answer. Reelhaul remembers. |
| **Waiting for VPN** | Your VPN is not connected. Check its key in Settings. |
| **The update did not work** | Nothing changed. Download the new version from this page instead. |
| **Something is missing in Emby** | Check that its folder belongs to a library in Emby. |

Still stuck? [Open an issue](https://github.com/tmumbra/umbrel-reelhaul/issues). Please leave out your keys. We do not want them. Nobody wants them. They are yours.

## Things Reelhaul will never do

- Delete a file you did not select and confirm.
- Overwrite a file. A new file with the same name gets a number.
- Delete something from a cloud before its copy has fully arrived.
- Upload what you download to other people.
- Come with search sources built in. You choose them.
- Track you, phone home, or show you an advertisement for a mattress.

That is everything. You are now fully qualified. Go and fetch something nice.
