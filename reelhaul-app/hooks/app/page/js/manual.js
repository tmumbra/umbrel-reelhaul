// The manual for a Mac: a few steps, each with a picture made of the app's own parts, and a check
// when it is done.
import {icon, sunset} from './art.js';
import {button, byId, make} from './dom.js';
import {ask} from './notice.js';
import {savedWhere, store} from './store.js';
import {travel} from './travel.js';

/** The way in: a sunny note, and then the steps. */
export function confess() {
  const sun = make('div', 'sunny', sunset('Good morning', 412, 190));
  ask(
    'So did my knees.', sun,
    make('p', '', 'The manual is still in the plastic, under the warranty card.'),
    make(
      'p', 'dim', 'Here is the short version, with pictures. No towel needed, and we tell nobody.'
    ),
    make(
      'div', 'pair', button('', 'I am fine', () => byId('dialog').close()),
      button('main', 'Show me', () => travel('#manual'))
    )
  );
  byId('dialog').classList.add('confession');
  byId('dialog').addEventListener(
    'close', () => byId('dialog').classList.remove('confession'), {once: true}
  );
}

// ---------- the small pictures ----------
const pill = (text, look = '') => make('span', 'pill ' + look, text);
const screen = (...rows) => make('div', 'screen', ...rows);
const bit = (picture, text, ...end) =>
  make('div', 'bit', make('span', 'badge', icon(picture)), make('span', 'grow', text), ...end);

function bar(title, part) {
  const line = make('div', 'line', make('i'));
  line.style.setProperty('--done', part + '%');
  return make('div', 'bit', make('div', 'grow', title, line));
}

const steps = () => {
  const {services, search, root, home, mac, live} = store.status;
  const clouds = services.putio.set || services.offcloud.set;
  const where = mac ? 'this Mac' : 'your Umbrel';
  return [
    'First things first',
    {name: 'Connect a cloud. Optional, like a moustache.',
        text: 'Put.io and Offcloud fetch things for you while you sleep, which is more than most relatives do. '
      + 'Open Settings, find Friends with keys, press Connect. A small window explains where the key lives. Copy it, paste it, press Connect. '
      + (store.status.player ? 'With Put.io, press Play and it streams. Off to the airport? Press Download, and it waits on this Mac. '
          : '')
      + 'No cloud? Carry on. Nobody expects a cloud.',
    picture: screen(bit('cloud', 'Put.io', pill('Connect', 'here')),
        bit('cloud', 'Offcloud', pill('Connect'))),
    done: services.putio.set || services.offcloud.set, go: ['Open Settings', '#settings']},
    {name: 'Know where things go', text: `${savedWhere()}, on ${where}. ${store.status.folder_groups.length > 1 ? 'Somewhere else?' : 'Want Movies, TV shows, Music and Audiobooks apart?'} Settings, Home sweet folder, Change. `
      + 'What is already there stays put: moving house is your job. Otherwise you do nothing. Savour this step. It may be the only one in the history of software that asks nothing of you.',
    picture: screen(...store.status.folder_groups.slice(0, 2)
        .map(([kinds, folder]) => bit(kinds.length > 1 ? 'folder' : kinds[0], folder
        ? `${root} / ${folder}` : root))), done: true, go: ['Open Settings', '#settings']},
    {name: 'Tell Reelhaul where to look',
        text: 'Settings, then Search sources, then Change. Tick two or three. Not forty-two. '
      + 'Forty-two is the answer to a different question, and it makes every search slow.',
    picture: screen(bit('search', 'Search sources', pill('Change', 'here')),
        bit('quality', 'Preferred quality', pill('1080p'))),
    done: Object.keys(search.sources).length > 0, go: ['Open Settings', '#settings']},
    'Go fetch',
    {name: 'Find something', text: 'Open Downloads. Type a title into the small field at the top and press Return. '
      + 'Posters appear in roughly the time it takes to regret your choice of snack. Press Download under the right one. '
      + 'Reelhaul picks the best version for you, because life is too short to read file names. The search then empties itself. Changed your mind? Back to results.',
    picture: screen(make('div', 'bit', make('span', 'typed grow', 'Metropolis'),
        pill('Return', 'here')), bit('movie', 'Metropolis', pill('Download', 'here'))),
    done: home.items.length > 0, go: ['Open Downloads', '#download']},
    {name: 'Got a link instead?', text: 'A link that starts with magnet: can be pasted anywhere in Reelhaul. Anywhere. Go on. '
      + 'A card appears with the title and a Download button. It is the same Download button as before. There was a meeting about it.',
    picture: screen(make('div', 'bit', make('span', 'typed grow', 'magnet:?xt=…'),
        pill('Paste', 'here')), bit('movie', 'Nosferatu', pill('Download'))),
    done: home.items.length > 0, go: ['Open Downloads', '#download']},
    {name: 'Watch it arrive', text: 'Downloads shows a bar that grows, the time left, and buttons to pause or stop. '
      + 'When it is done, a small dot appears next to Downloads in the menu. A dot. Not a brass band. The brass band was considered, and found to be too loud.',
    picture: screen(bar('Nosferatu, 4 min left', 64),
        bit('check', 'Fresh out of the oven', pill('Open'))),
    done: store.files.some(file => file.source === 'Local'), go: ['Open Downloads', '#download']},
    {name: 'Not out yet?', text: 'Search for it anyway. Under the results, press Schedule. Reelhaul checks quietly and downloads it the moment it exists. '
      + 'You may now stop refreshing websites at three in the morning and go to bed like a reasonable person.',
    picture: screen(bit('ask', 'Not available yet?', pill('Schedule', 'here')),
        bar('Downloading by itself', 64)),
    done: store.status.schedule.length > 0, go: ['Open Downloads', '#download']},
    ...(clouds ? [{name: 'Raid your cloud',
        text: 'Put.io and Offcloud have a page each, sorted into movies, shows, music and the rest. Tick Not on my disk yet, and you see only what is new to you. '
      + 'Something in the wrong group? Tick it and press Move. It will not take it personally.',
    picture: screen(bit('cloud', 'Not on my disk yet', pill('✓', 'here')),
        bit('movie', 'Charade', pill('Download'))),
        go: ['Open the cloud', services.putio.set ? '#putio' : '#offcloud']}] : []),
    'Now, where was it?',
    {name: 'One search for everything',
        text: 'Press Search at the top of the menu, or ⌘K on any page. It looks through films, music, books, streams and your cloud, at what is coming, and at what can be downloaded. '
      + 'All at once. Like a parent looking for the car keys, only successful.',
    picture: screen(bit('search', 'What are we after?', pill('⌘K', 'here'))),
        go: ['Open Overview', '#overview']},
    {name: 'Find your things later', text: `Movies, TV shows, ${live ? 'Streams, ' : ''}Music, Audiobooks and Other media live in the menu on the left. The left. Your other left. `
      + 'Search sits on top and finds all of it. A show keeps all its seasons together, like a family that actually gets along.',
    picture: screen(bit('movie', 'Movies', pill('12')), bit('tv', 'TV shows', pill('4'))),
        done: true, go: ['Open Movies', '#movie']},
    {name: 'Tidy up. Yes, now.', text: 'The same film twice waits at the end of Movies, under Seeing double. TV shows has filters, like Duplicates, Watched and Missing, and each appears only when it has something to say. '
      + 'Tick what can go and press Delete. Reelhaul asks once more, because deleted is deleted.',
    picture: screen(bit('movie', 'Seeing double', pill('Keep the better one', 'here'))),
        go: ['Open Movies', '#movie']},
    'Ears, meet music',
    {name: 'Make a mixtape', text: 'Open Music, press New playlist, give it a name and add songs with the plus. No pencil needed to wind it back. '
      + 'A playlist lives on the server, so the one you make here is on every other screen in the house, and the other way round.',
    picture: screen(bit('music', 'Dishes, but groovy', pill('New playlist', 'here'))),
        go: ['Open Music', '#music']},
    {name: 'Have somebody read to you',
        text: `Put an audiobook in its own folder inside Audiobooks, on ${where}. One file or forty, Reelhaul finds the chapters. `
      + 'It remembers where you stopped, on every screen. Fell asleep? So did the narrator. Press the round 30 to go back.',
    picture: screen(bit('books', 'Treasure Island', pill('Go on with chapter 2', 'here'))),
        go: ['Open Audiobooks', '#books']},
    'Coming soon to a sofa',
    {name: 'Follow a show', text: 'Open a show and press Follow. It goes on your Calendar, and Unfollow is right there too. Every new episode now downloads by itself, the way a cat comes home: '
      + 'unasked, and at odd hours. Got a feed from a site where you follow shows? Paste it in Settings, under Feed. Same idea, less cat.',
    picture: screen(bit('tv', 'Example Show', pill('Follow', 'here')),
        bit('list', 'Feed', pill('Add'))),
    done: store.status.schedule.some(wish => wish.kind === 'tv' && !wish.only.length)
        || !!store.status.feed?.url, go: ['Open TV shows', '#tv']},
    {name: 'Check the Calendar', text: `Everything you follow, on the day it comes. Press a day to see what is on it. An empty day is not a fault. It is called going outside.`,
    picture: screen(bit('calendar', 'Friday', pill('Example Show', 'here'))),
        go: ['Open Calendar', '#calendar']},
    ...(store.status.player ? ['Lights down, please',
      {name: 'Press Play', text: 'On a poster, an episode, or anywhere it says Play. A half-watched film goes on where you left it, no questions. The next episode starts by itself, and Skip the tune appears when the same old song does. '
        + 'You will say one more, and then it is two in the morning. Popcorn is not included. We looked into it.',
      picture: screen(bit('play', 'Sintel', pill('Play', 'here')),
          bit('tv', 'Next: Episode 5', pill('Cancel'))), go: ['Open Movies', '#movie']},
      {name: 'Drive the player', text: 'Its buttons leave before the popcorn does. Move the mouse and it is back. Space pauses, the arrows go ten seconds back or ahead, F fills the screen, M is silence, Esc leaves. '
        + 'The small window keeps the film above your work. Your work will understand.',
      picture: screen(bit('pause', 'Pause', pill('Space', 'here')),
          bit('full', 'Fill the screen', pill('F')), bit('small', 'Small window')),
          go: ['Open Movies', '#movie']},
      {name: 'Read what they mumble', text: 'The subtitle button in the player has the languages and the other sound tracks. The director may talk too, but only when you ask. '
        + 'With a free Open Subtitles account in Settings, it finds missing languages too.',
      picture: screen(bit('captions', 'English', pill('✓', 'here')), bit('captions', 'Commentary')),
          go: ['Open Settings', '#settings']},
      {name: 'Throw it at the TV', text: 'In the player, press the button that looks like a screen with waves, and pick your Chromecast. The film moves to the TV, and this Mac becomes the remote. '
        + 'Both must be on the same Wi-Fi, and the Mac must stay awake. You need not.',
      picture: screen(bit('cast', 'Living room TV', pill('Pick', 'here'))),
          go: ['Open Movies', '#movie']},
      {name: 'Only got 90 minutes?', text: 'On Movies, press Got 90 minutes? and it shows films you have not seen that end before bedtime. The button hides when there are none, so as not to disappoint you.',
      picture: screen(bit('movie', 'Got 90 minutes?', pill('Press', 'here'))),
          go: ['Open Movies', '#movie']}] : ['Lights down, please']),
    {name: 'Watch it on something else', text: `Settings, Watch on other screens, on. Press Show code and point your phone at it. Your films open on the phone, and on any TV or tablet at home with a browser, with posters and their stories. On a TV the remote does it all: arrows, OK and Back. ${mac
      ? 'While a film plays here, the phone is the remote. Nobody has to get up again.' : 'Your Umbrel plays its own films and those on Put.io, and makes a film fit when the screen is picky.'} There is no password yet, so everyone at home can watch. Choose your family wisely.`,
    picture: screen(bit('airplay', 'Watch on other screens', pill('On', 'here')),
        bit('play', 'On your phone', pill('Show code'))), done: !!store.status.share?.on,
        go: ['Open Settings', '#settings']},
    ...(live ? ['And now, live',
      {name: 'Bring your own streams', text: 'Streams starts out empty, on purpose. Paste the link of a list you have, or of a YouTube or Twitch channel, and press Add. Follow a YouTube channel and Reelhaul taps you on the shoulder when it goes live. Want more? Press Add or dump streams, as often as you like. Press the star on your favourites. Too many? Hide and show sends whole groups out of the room. '
        + 'Reelhaul brings no streams, looks for none, and records nothing. It is very discreet.',
      picture: screen(make('div', 'bit', make('span', 'typed grow', 'https://…'),
          pill('Add', 'here')), bit('star', 'Example Sport 1', pill('Watch'))),
          go: ['Open Streams', '#live']},
      {name: 'Let it hop', text: 'A stream dies in the last minute of the match. They always do. Reelhaul notices, and jumps to the next stream by itself in a few seconds. '
        + 'Got several links for the same match? Paste them all at once when you add it, as many as you have. For more later, press the three dots beside a stream. YouTube always waits until last.',
      picture: screen(bit('live', 'Example Sport 1', pill('Stream 1')),
          bit('hop', 'Switched to stream 2', pill('Go back', 'here'))),
          go: ['Open Streams', '#live']},
      {name: 'Grow four eyes', text: 'Four matches, one sofa, zero decisions. Press Four eyes on the Streams page and fill the places. It starts silent, so nobody shouts at you. Press a picture to hear it, and double-click it to make it the big one. Saved sets keeps your fours, each with its own name. '
        + 'It works on your TV too, at reelhaul.local. Some providers allow only one viewer at a time, and four streams are four viewers.',
      picture: screen(bit('grid', 'Four eyes', pill('Add a stream', 'here')),
          bit('sound', 'Example Sport 1')), go: ['Open Streams', '#live']}] : []),
    'The boring but useful bit',
    {name: 'Tell Emby, if you have it',
        text: 'Settings, then Friends with keys, then Emby, then Connect. New titles appear in Emby by themselves, with subtitles. '
      + 'No Emby? Then this step is already done. Have a biscuit.',
    picture: screen(bit('tv', 'Emby', pill('Connect', 'here')), bit('check', 'New title added')),
        done: services.emby.set || mac, go: ['Open Settings', '#settings']},
    {name: 'Stay up to date', text: `When a new Reelhaul is out, Overview says so in a green line, right after you open Reelhaul. You can also ask: Settings, Check now. ${mac ? 'Press Update. Reelhaul fetches itself, closes, and opens again a little wiser.'
      : 'Press App Store, then Update, the same as for every app on your Umbrel.'} `
      + 'Your settings and downloads stay exactly where they are, which is more than can be said for socks in a washing machine.',
    picture: screen(bit('up', 'Reelhaul is out', pill(mac ? 'Update' : 'App Store', 'here')),
        bit('check', 'Settings kept')), done: true, go: ['Open Overview', '#overview']},
    {name: 'When something is wrong', text: 'Overview shows it in one line, with one button that fixes it. Still stuck? Settings, Show more, Something is wrong?, Make a report. It writes a few lines you can send to whoever helps you. '
      + 'No titles, no names, no keys. What you watch stays between you and the sofa.',
    picture: screen(bit('alert', 'Something needs a grown-up', pill('Fix', 'here')),
        bit('ask', 'Make a report')), go: ['Open Settings', '#settings']},
    {name: 'Everything else', text: `Settings, Show more: the download speed, a nudge when the disk is nearly full, your watchlist from Letterboxd or IMDb, and Your setup, which takes your choices to another Mac or Umbrel in one small file.${
      mac ? '' : ' Download to this Umbrel and its VPN are under The art of fetching.'} Light or dark is there too. The films do not mind.`,
    picture: screen(bit('gauge', 'Download speed', pill('Full')),
        bit('bookmark', 'Your setup', pill('Save'))), go: ['Open Settings', '#settings']},
  ];
};

export function showManual() {
  const all = steps();
  const tasks = all.filter(step => step.done !== undefined);  // the others are only good to know
  const done = tasks.filter(step => step.done).length;
  let number = 0;
  byId('content').replaceChildren(make('div', 'head', make('h1', '', 'The recovery plan'),
      make('p', 'dim', done === tasks.length ? 'You are cured. Mostly.'
      : `${done} of ${tasks.length} done. Keep calm and scroll on.`)),
    ...all.map(step => {
      if (typeof step === 'string') return make('h2', 'part', step);
      const {name, text, picture, done: ready, go: [label, address]} = step;
      const open = make('a', 'button', label);
      open.href = address;
      picture.setAttribute('aria-hidden', true);
      number += 1;
      return make('section', 'card step', picture,
          make('div', 'grow', make('p', ready ? 'state on' : 'state', `Step ${number}`
          + (ready ? ', done' : ready === undefined ? ', good to know' : '')), make('h2', '', name),
          make('p', 'dim', text), open));
    }));
}
