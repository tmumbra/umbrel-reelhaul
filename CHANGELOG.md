# Changelog

## Die Hard 1

**New**

- The moving background picture now fills the whole screen on every page. It is chosen from the film itself. A title without any picture shows a drawing of its own
- **Continue watching** comes first on Movies and TV shows, and has a row on Home. A title can be taken out of the row and brought back
- Clearer dialogue: a setting in the player that raises voices and leaves loud scenes as they are
- **End credits**, at the bottom of Settings: the software Reelhaul builds on, with every license in full
- The pages without content have new illustrations
- All pages change with the same calm fade
- Sharper posters. Reelhaul looks for the best poster of every title, one at a time, only while the server is cool and nobody is watching
- A calmer film player: one thin row with the time line, the episodes, and sound and subtitles together in one menu. A click on the picture pauses, and the arrow keys jump 10 seconds
- The list of episodes marks what you have seen with a green check mark, and shows which one is playing
- A film series carries a sign of its own instead of a number, and opens with a choice of film
- Every row on Movies and TV shows has a famous film quote that fits it: science fiction, horror, fantasy, comedy, drama and action. 320 quotes, and another one every day

**Fixed**

- In Safari, the moving background picture appears at once on the web page of the Umbrel and of the Mac. Before, it did not appear at all
- In Safari, a click changes the page at once. Before, everything was loaded again at every click
- A new film whose poster arrives late gets its poster and its background picture by itself on the web page. Before, it kept a drawing until the page was loaded again
- The wide pictures show a scene from the film again, instead of its poster
- The button that takes a title out of the unfinished ones says so
- The background picture shows the star of the poster first. A face from inside the film is used only when nobody is on the poster
- Large faces in the background picture are no longer cut off at the bottom, and neither is a poster that is one close-up or has its star at the very bottom
- A sharper poster keeps the place of the face in the background picture
- The lettering of a poster no longer shows in the background picture, once the Mac app or the Apple TV app has read that poster
- Films begin once instead of twice on the web page and in the Mac app, and a jump to another part of the film arrives sooner
- A jump during a pause no longer shows a picture from another place
- Two films that open at the same moment no longer disturb each other
- A film that was stopped before it began keeps its original sound the next time
- Film descriptions no longer contain the title in other alphabets
- Film lengths are rounded correctly: 2 h instead of 1 h 60 min
- The web page stands still while it loads: posters appear in their place, and nothing moves up or down afterwards
- Pages change faster, and the background picture arrives together with its page. It stands clear below the menu
- Movies and TV shows begin with what is not finished yet, and the newest unfinished show always has a place on Home
- Movies and TV shows always begin with the same row of wide pictures: what is not finished yet, or else what came last
- A film or show left half-way in Put.io's own apps or in Emby goes on in Reelhaul from the same place
- All films of a series share one folder, also when their file names are written differently. A folder shows the posters of its films, on one line with its neighbours
- A place in a film survives when the file is renamed, moved or replaced by a better copy
- Large libraries: with 1,800 films and 6,000 episodes the lists arrive in well under a second
- A film that does not open says why, with a way to try again
- Search shows long titles whole
- Wide cards show a scene of the film as soon as there is one. What stands on the screens gets its scene first
- On the page of a film or show, the way back has its own place beside the poster
- One damaged disc image no longer stops Reelhaul from finding new films
- The address of a private feed and a password inside a stream link stay on the server
- Rows move evenly, without a bounce
- Every page fades in the same calm way
- Titles, rows and names begin exactly on the same line on every page
- The background is the same on every page: its light covers the whole screen, and the picture begins below the menu, always at the same height
- Album covers are shown without the black or white bars some files contain
- Music opens with a real album, and the album on screen is no longer repeated in the row below

**Changed**

- New license: PolyForm Strict 1.0.0. The code can be read and used for noncommercial purposes, but not changed or passed on. Earlier versions keep the license they came with
- The whole source code follows one layout

**Films, downloads and the Mac app**

- **Anything good on?** A new page, **What's on**: what is new, what people watch, and one pick for tonight, all in posters. Pick one, press **Bring it home**, and the poster paints itself while the film comes in. With your own free TMDB key it knows more; without one it asks Wikipedia and TVmaze
- **Only good copies.** Never one filmed in a cinema, never under 720p, and the picture is measured once it is home. Reelhaul recommends what suits the speed of your line, and you may always choose better
- **Music** never under MP3 320, and **audiobooks** never under 64 kbps and never abridged
- **Two ways home**: straight, or through Offcloud, which needs a paid plan there. Afterwards Reelhaul clears away only what it sent there itself
- A download that gets stuck takes another copy
- **What came last comes first**, on Home, Movies and TV shows. Films of one series sit together, and nothing shows twice on a page
- **Jiggle the antenna**, under the Settings sign, looks for new films at once
- The player in a browser has fewer buttons, and a long story opens whole with one click
- **The Mac app** updates itself when nobody watches, nothing comes in and the Mac is left alone

**The moving background picture**

- **The hologram comes with the poster**, in a third of a second. What it does afterwards stays slow
- While you point at a poster, its hologram is already being drawn. Your screen does that, not your server
- The old hologram leaves while the new one comes

**Playback and older formats**

- **Casting.** Nobody on the poster? Reelhaul looks in the first third of the film for whoever keeps coming back, and that face comes alive behind the film. New films get theirs by themselves. Your server does this only at night, one film at a time, and stops when it gets warm or when somebody watches. One picture is kept, and nothing leaves your home
- A film without a star yet shows its whole poster, calm and soft
- **The hologram** is a bit smaller, so the words have room
- The controls of the player are softer
- **Old films.** Reelhaul was fed a hundred difficult files, and what broke was mended. A DVD that was copied as a folder is one film now, with the name of its folder. VOB, MXF, DV, WTV and a dozen other old kinds are found, and on the Mac the films of old cameras, Video CDs and Cinepak play too
- **Subtitles beside a film** may also be ASS, SSA or SUB, in any alphabet, and written without care
- AV1 and VP9 go straight to a browser that knows them, so your server has nothing to do
- Films with an odd width, with a loose cover inside or with sound that begins late open now. A television picture made of lines is smooth on the Mac
- **Empty pages are alive.** A page with nothing on it yet is one large moving hologram, with a button to the first film, song or book. Popcorn, a lighthouse, a wall of televisions, an owl who reads. Your screen draws them, not your server
- **Records and books are holograms too.** The old picture leaves softly, and a new page only fades in
- **Discs in one file (ISO)**, DVD and Blu-ray, play like any other film, with the languages the disc names. A disc that is still locked stays locked
- **Subtitles that are pictures**, from a Blu-ray, a DVD or European television, show on the web page too. The screen draws them, so your server stays cool
- **AV1 plays on every Mac**, also on one whose Safari does not know it
- A film that breaks off halfway says so. It keeps your place, does not count as seen, and no next episode begins
- RealAudio from 1995 has its sound back
- A file that is broken says so
- An app that starts a film from the beginning gets the beginning
- Forty new lines while a film loads

## 3.3.0

- **Posters with a big mouth.** On the page of a film, press the button, and the poster says one line in its own voice, out of your own copy. It never starts by itself. Reelhaul finds the line while your server rests, for films with subtitles, and leaves out what gives the story away. A switch in **Settings** keeps them all quiet
- **Where was I?** After a week away, a show tells you in three lines what happened before your episode, and nothing about what comes. This has a switch too
- A film that waited for days begins forty seconds earlier
- **Music** goes on without a gap. What lost nothing stays that way, also in a rare kind of file, and a loud album is turned down as a whole, so it stays as it was made
- **The sound of a film stays whole**, on the Mac and in a browser. What your screen plays by itself is left untouched, so Dolby Atmos stays Dolby Atmos in Safari and on a Mac. Everything else, such as TrueHD, DTS and the sound of a Blu-ray, becomes FLAC, which loses nothing, with up to eight speakers
- Rare kinds of music and film sound play too: TTA, TAK, Musepack, DSD, sound of Blu-rays and of television recordings
- Forty new lines while a film loads

## 3.2.0

A new look for the screens you watch on, and the app is now called just Reelhaul.

- **Movies and TV shows** are sorted by kind: action, comedy, drama, scary, fantasy, science fiction. Seven posters across, and only up and down
- **The face on the poster** comes alive behind the film, in the colours of a hologram. Your screen draws it, not your server
- **Search** opens in its own place, and the page stays where it is
- **What do you want?** Press the logo, spin the wheel, and one of five films is yours. It opens the page of the film and never starts it by itself
- Tablets have their own layout
- Forty new lines while a film loads

## 3.1.5

- **Posters** load at once, and far more films have one. A film without a wide picture fills the top of the page with its poster
- The pages have the same spaces everywhere, so more films fit on the screen
- "Fresh off the reel" shows the newest films first, also those on Put.io
- **Subtitles and sound** are in one menu, and the buttons stay for four seconds when a film starts, so you can choose without a chase
- Light and dark change in one smooth fade, and nothing jumps
- Settings has two sliders as its sign. The old one looked like the sun

## 3.1.4

- **Missing episodes** appear season by season, as soon as they are found. One slow source holds nobody up, and an episode that arrives starts no new search
- An episode that is out but was not found says "Not found yet", and names the source that did not answer. Every missing episode gets its turn
- Every search ends, also when a source hangs up in the middle of a sentence
- The screens keep working while Emby takes its time
- A download that nobody shares says so, instead of searching for ever
- When something goes wrong, Reelhaul says it in plain words, also when your Umbrel wants you to sign in again

## 3.1.3

- The way to the manual on Overview is a real button again. It worked in 1974
- The manual has its buttons back, and the words in its pictures stay inside them
- The new logo appears everywhere, also where a browser or a Mac kept the old one

## 3.1.2

A new Reelhaul. The Mac app is now a home for your films and the player for them, and the page on your other screens looks the same.

- One look everywhere: tall posters without frames, one big picture on top in black and white, light and dark, the four stripes and the film wheel
- Overview tells you in one line whether everything is well. The welcome is three short lines
- **Sofa mode** on the Mac: movies, TV shows, streams, music and audiobooks, one press from the menu
- **Music and audiobooks:** they play in Reelhaul, in every common format. Make playlists, and find them on every screen that plays music. A book goes on where you stopped
- **A calmer player:** only the film, and one small row of buttons that leaves by itself. A film goes on where you stopped, without asking, and Start over is one press away. The next episode follows. Skip the opening tune, or what you saw last time
- **Subtitles** stay low, at the right moment, also after a jump. You choose them. Each one says what it is: with sound effects, only signs, or the director talking
- **The film plays its own sound.** The director talks only when you ask, and Reelhaul remembers what you chose
- **Streams** have one row of buttons, and Catch up appears after a pause
- **Put.io on the Mac:** once connected, watch your films there without a download, or bring them home for the plane
- One search for everything
- Films and shows without a poster get a painted picture. There are 47, and none comes twice before all have been used
- The page for a TV has the new look too, with a light and a dark side
- Films start sooner, and a jump forward takes about half the time
- "3 screens are watching already" no longer appears when nobody is watching. Five screens can watch at the same time
- Calmer: a film is prepared a little ahead of you, no longer as fast as the machine can. On the Umbrel, playing films never uses more than two cores, and the download helpers have their own small limit

## 3.1.1

- A new look for the page on your other screens, the same from an Umbrel and from a Mac: one big picture, tall posters in neat rows, a small menu with Home, Movies, TV series and Streams. Everything goes up and down, never sideways
- A new logo: four stripes from the seventies around a film reel. They swing around it while a film loads, and the film opens through the reel
- The new logo is on the browser tab too, and on the home screen of a phone or tablet
- Play on the first page starts the film at once
- The Umbrel plays its own films and those on Put.io. It sends a film as it is when the screen can play it. When it cannot, it makes the film fit, one at a time, and your other apps go first
- Streams on the Umbrel: add them in Reelhaul, watch them on your other screens
- Films without a poster get a drawing
- Streams: Invite or kick out, with Undo when the wrong one left
- The buttons in every window have room around their words

## 3.0.1

- Reelhaul tells you about a new version as soon as you open it, and looks again by itself if GitHub did not answer
- Settings has a Check now button, and shows which version you have

## 3.0.0

- A new player on the Mac: one thin bar that disappears by itself, a preview picture on the timeline, subtitles in three sizes that can be moved in time, and a small window that stays above the others. Space, the arrows and F work
- The next episode starts after ten seconds, and Cancel is always there. A film you left asks whether to go on or start over
- AirPlay to your Apple TV, and Chromecast, from the Mac. The Mac or your phone is the remote for the Chromecast
- Your phone is a remote for the film on the Mac: open reelhaul.local
- Watch on other screens, now on the Umbrel too. It hands over the films as they are, and never converts, so it costs almost nothing
- The address for other screens is a link, with Copy and a code for the camera of your phone. The page there has a search
- Streams on the Mac, in the Library: paste the link of your own list. Reelhaul comes without any. If a stream stops, the next one goes on by itself
- Several links for one show, as many as you like, with a name of your own. YouTube and Twitch work too, and wait until last
- Follow a YouTube channel by its link. Reelhaul tells you when it is live, and Watch always plays the right video
- Four eyes: four streams at once, on one screen. It starts silent. Press one to hear it, or make it the big one. Each still hops by itself when it stops
- Save as many sets of four as you like, YouTube too, and open one with a press. A YouTube channel that is not live yet keeps its place and starts by itself
- reelhaul.local opens at once. Every device used to wait five seconds for it
- Your streams on a TV, tablet or phone at home too: open reelhaul.local. They can only be watched there, and their links stay on the Mac
- A new reelhaul.local for your TV: one big picture on top, tall posters, and a menu with only what you can play. Every film and show has its own page with its story, and every episode its own picture
- Streams with their logo, and with a picture of what is on now for YouTube and Twitch. A saved Four eyes shows its four pictures in one
- The TV page follows your remote: the arrows move, OK plays, Back goes back
- Hide the groups and streams you never watch, and show them again in one press
- Put.io and Offcloud: Movies, TV shows, Music and Other apart, one poster for each show, sorted as you like, and Not on my disk yet. A wrong guess is moved in one press
- After Download the search is empty again, with Back to results
- A calmer Overview: what comes down, what needs you, and one row of the newest
- Got 90 minutes? Films that are not watched yet and end before bedtime
- Settings show what you need. The rest is under Show more, with a file for your setup and a short report for whoever helps you. Neither holds a key
- The I'm an idiot button explains everything, from the first download to a match that jumps to the next stream
- Libraries with thousands of titles open at once
- Mac: importing a watchlist opens the window to choose the file

## 2.6.0

- One search for everything: your library, what is coming, and what can be downloaded. Press ⌘K on any page
- Overview starts with now: what just landed, where you stopped, and what comes next
- Follow and Unfollow are one button, the same everywhere. The Calendar shows what you follow, with every known date
- A followed title waits quietly for its day, then Reelhaul looks every hour. No more knocking before the door exists
- After the last season it asks once if you want to follow the show
- Reelhaul remembers the quality you picked last
- Undo, when you take something off a list or unfollow it
- Messages on the Mac have Watch and Later. On Friday one note says what is new for the weekend
- Friendlier words on every page
- Mac: films and music that were already in Downloads show in the library, not only what Reelhaul downloaded
- Mac: comes as a disk image with a short guide inside, runs on macOS 12 and newer, and says clearly what is wrong if it cannot start
- Mac: the Update button no longer stops halfway. From 2.5.0 or older, download this version once by hand
- Mac with Intel: every program inside is signed now, which macOS may require
- The app for the other kind of Mac says so, and gets the right one

## 2.5.0

- Search a show and see it season by season: what is out, what is in your library, and when the next season comes. Open a season, tick episodes, choose the quality, download
- A film that is not out yet can be scheduled. Reelhaul downloads it as soon as it is out
- Calendar: what comes in the next three months, for your shows and what you scheduled
- Continue watching on the Overview, with how much is left
- Running out of room: when the disk is nearly full, Overview lists what was watched, biggest first. You tick what goes
- Seeing double: two copies of one film? One press keeps the better one
- Complete the set: the missing films of a series you have, scheduled in one press
- Import a watchlist from Letterboxd or IMDb
- Send to the Mac: paste a magnet link on your phone, at reelhaul.local, and it downloads at home
- Watched in Emby counts in Reelhaul, and watched in Reelhaul tells Emby
- Trailer button on every film
- The player has one menu for subtitles, sound tracks and where to watch. Another language comes from Open Subtitles
- Open Subtitles account in Settings, with a window that shows how to get one in two minutes
- Watching on a TV, iPad or phone is much faster
- On a Mac, everything goes into Downloads until you choose other folders. Movies and TV shows can share a folder. Files already downloaded are never moved
- Settings: one line per folder you picked, with Show in Finder and Change. Plainer labels everywhere, and controls in one line all have the same size

## 2.4.0

- Watch on your Mac: press Play on a movie or an episode. Subtitles beside the film or inside it appear in your language, a half-watched film goes on where it stopped, and the next episode follows by itself. AirPlay sends it to an Apple TV
- Share to TV: turn it on in Settings, and a TV, iPad or phone at home opens reelhaul.local to watch your films
- Follow a show: every new episode downloads by itself
- Each scheduled title has its own quality, and downloads to this Mac or Umbrel, to Put.io or to Offcloud
- Paste a feed: what appears in it from now on downloads by itself
- Reelhaul for Mac comes in two downloads, one for Apple silicon and one for Intel, each half the size it was
- New design: smaller, calmer and aligned on one grid, in light and dark, on desktop and phone
- Overview shows your numbers in one line, a problem only when there is one, what is downloading, and your newest movies and TV shows
- Downloads shows what is downloading, what comes next and what is ready, in the same rows. Clear the list without touching the files
- One small search field, in the same place on every page. On Downloads it also takes a magnet link
- Posters in the library, also without Emby
- Settings in four groups: Downloads, Library, Accounts and App
- No more floating messages. A dot in the menu and a number on the tab show what is new. On a Mac, the Dock shows it too, with the download progress
- Reelhaul tells you when a new version is out. On a Mac, one press updates it. On Umbrel, the button opens the App Store
- A search source that does not answer twice is skipped for half an hour, and Reelhaul says so
- A welcome in three steps, and a new guide behind the I'm an idiot button

## 2.2.0

- Reelhaul for Mac is now a complete app. It needs no Umbrel: it searches, downloads and sorts on your Mac
- It saves to your Downloads folder, or to a folder you choose
- Faster search: results appear when the first source answers, and slower sources add theirs
- New search results: equal tiles with a poster, and all versions of a title in one window

## 2.1.0

- Ready to watch: with Emby connected, a new video is checked before you hear of it. If it does not open or is far too short, Reelhaul looks for another version. The faulty file stays until you delete it
- Posters in the search results, the downloads, the schedule and the notifications
- Put.io, Offcloud and Emby appear only when they are connected, and can be disconnected
- Nothing is uploaded any more, not even while a download is running
- All search sources are listed, also those that need an account and cannot be used here. The list renews itself

## 2.0.0

A new app for managing the media on your server.

- New design, with one menu: Overview, Downloads, Movies, TV shows, Music, Other media, Put.io, Offcloud and Settings
- Search online in the sources you choose, see one clean list, and download with one press
- Schedule a title that is not available yet
- Missing episodes: Reelhaul compares your shows with their episode lists and finds a download for each gap
- See duplicates, watched titles and low quality, and get a better version
- Select files on your server and delete them, after a confirmation
- Automatic subtitles in your languages, through Emby
- Music, books and everything else have their own folders, and you choose each folder
- A finished download leaves the list by itself, and its magnet link is forgotten
- Reelhaul for Mac: its own window, magnet links from any website, and notifications

Better than before:

- Every show is one box with its seasons, wherever its files are, and extras stay with their show or movie
- Subtitles in a Subs folder, or with a name such as English.srt, come along and get the name Emby needs
- Subtitles saved by older versions are renamed once, so Emby finds them
- If a name says too little, Reelhaul asks once, and remembers

## 1.2.0

- Local: paste a magnet link, and your Umbrel downloads it, sorts it into Movies or TV, and forgets the link. It is off until you turn it on
- Choose a VPN. If the VPN stops, downloads stop
- Choose a speed: fast at night, always fast, or always slow
- See what is already on your disk, with posters from Emby. Press one to open it in Emby
- One folder for each show, also when file names differ
- The same corners on every button

## 1.1.2

- Day, night and device buttons at the top of Settings, always in view

## 1.1.1

- No more black pictures: another episode, or the first letter, is shown instead
- Short folder names, such as "Some Show, Season 2"
- A correct message when a cloud is empty

## 1.1.0

- New look: warm seventies colors, a symmetrical layout, and day and night
- A picture from each Put.io video
- See all your data together, or one cloud at a time
- Simpler settings: one line for each account
- Browse your Put.io folders, and select everything in one
- Pictures no longer overlap when the mouse is over them
- Downloads show the time left
- A clear message when Emby is not connected

## 1.0.0

- Browse media from Put.io and Offcloud, with search
- Suggest a folder for each item, or choose your own
- Pull only, or pull and delete from the cloud
- Tell Emby to scan when something is saved
