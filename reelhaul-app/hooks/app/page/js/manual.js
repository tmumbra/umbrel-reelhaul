// The manual for a Mac: a few steps, each with a picture made of the app's own parts, and a check when it is done.
import {icon, sunset} from './art.js';
import {button, byId, make} from './dom.js';
import {ask} from './notice.js';
import {savedWhere, store} from './store.js';

/** The way in: a sunny note for everyone who is honest. */
export function confess() {
  const sun = make('div', 'sunny', sunset('Good morning', 412, 190));
  ask('Good.', sun, make('p', '', 'Admitting it is the first step.'), make('p', 'dim', 'The other steps are below, with pictures. None of them involve a towel, and nobody will know. We have already forgotten.'),
    make('div', 'pair', button('', 'I am fine', () => byId('dialog').close()), button('main', 'Help me', () => (location.hash = '#manual'))));
  byId('dialog').classList.add('confession');
  byId('dialog').addEventListener('close', () => byId('dialog').classList.remove('confession'), {once: true});
}

// ---------- the small pictures ----------
const pill = (text, look = '') => make('span', 'pill ' + look, text);
const screen = (...rows) => make('div', 'screen', ...rows);
const bit = (picture, text, ...end) => make('div', 'bit', make('span', 'badge', icon(picture)), make('span', 'grow', text), ...end);

function bar(title, part) {
  const line = make('div', 'line', make('i'));
  line.style.setProperty('--done', part + '%');
  return make('div', 'bit', make('div', 'grow', title, line));
}

const steps = () => {
  const {services, search, root, folders, home, mac} = store.status;
  const where = mac ? 'this Mac' : 'your Umbrel';
  return [
    {name: 'Connect a cloud. Optional, like a moustache.', text: 'Put.io and Offcloud fetch things for you while you sleep, which is more than most relatives do. '
      + 'Open Settings, find Friends with keys, press Connect. A small window explains where the key lives. Copy it, paste it, press Connect. '
      + 'No cloud? Carry on. Nobody expects a cloud.',
    picture: screen(bit('cloud', 'Put.io', pill('Connect', 'here')), bit('cloud', 'Offcloud', pill('Connect'))),
    done: services.putio.set || services.offcloud.set, go: ['Open Settings', '#settings']},
    {name: 'Know where things go', text: `${savedWhere()}, on ${where}. ${store.status.folder_groups.length > 1 ? 'Somewhere else?' : 'Want Movies and TV shows apart?'} Settings, Home sweet folder, Change. `
      + 'What is already there stays put: moving house is your job. Otherwise you do nothing. Savour this step. It may be the only one in the history of software that asks nothing of you.',
    picture: screen(...store.status.folder_groups.slice(0, 2).map(([kinds, folder]) => bit(kinds.length > 1 ? 'folder' : kinds[0], folder ? `${root} / ${folder}` : root))), done: true, go: ['Open Settings', '#settings']},
    {name: 'Tell Reelhaul where to look', text: 'Settings, then Search sources, then Change. Tick two or three. Not forty-two. '
      + 'Forty-two is the answer to a different question, and it makes every search slow.',
    picture: screen(bit('search', 'Search sources', pill('Change', 'here')), bit('quality', 'Preferred quality', pill('1080p'))),
    done: Object.keys(search.sources).length > 0, go: ['Open Settings', '#settings']},
    {name: 'Find something', text: 'Open Downloads. Type a title into the small field at the top and press Return. '
      + 'Posters appear in roughly the time it takes to regret your choice of snack. Press Download under the right one. '
      + 'Reelhaul picks the best version for you, because life is too short to read file names.',
    picture: screen(make('div', 'bit', make('span', 'typed grow', 'Metropolis'), pill('Return', 'here')), bit('movie', 'Metropolis', pill('Download', 'here'))),
    done: home.items.length > 0, go: ['Open Downloads', '#download']},
    {name: 'Got a link instead?', text: 'A link that starts with magnet: can be pasted anywhere in Reelhaul. Anywhere. Go on. '
      + 'A card appears with the title and a Download button. It is the same Download button as before. There was a meeting about it.',
    picture: screen(make('div', 'bit', make('span', 'typed grow', 'magnet:?xt=…'), pill('Paste', 'here')), bit('movie', 'Nosferatu', pill('Download'))),
    done: home.items.length > 0, go: ['Open Downloads', '#download']},
    {name: 'Watch it arrive', text: 'Downloads shows a bar that grows, the time left, and buttons to pause or stop. '
      + 'When it is done, a small dot appears next to Downloads in the menu. A dot. Not a brass band. The brass band was considered, and found to be too loud.',
    picture: screen(bar('Nosferatu, 4 min left', 64), bit('check', 'Fresh out of the oven', pill('Open'))),
    done: store.files.some(file => file.source === 'Local'), go: ['Open Downloads', '#download']},
    {name: 'Not out yet?', text: 'Search for it anyway. Under the results, press Schedule. Reelhaul checks quietly and downloads it the moment it exists. '
      + 'You may now stop refreshing websites at three in the morning and go to bed like a reasonable person.',
    picture: screen(bit('ask', 'Not available yet?', pill('Schedule', 'here')), bar('Downloading by itself', 64)),
    done: store.status.schedule.length > 0, go: ['Open Downloads', '#download']},
    {name: 'Find your things later', text: 'Movies, TV shows, Music and Other media live in the menu on the left. The left. Your other left. '
      + 'Each has its own small search. A show keeps all its seasons together, like a family that actually gets along.',
    picture: screen(bit('movie', 'Movies', pill('12')), bit('tv', 'TV shows', pill('4'))), done: true, go: ['Open Movies', '#movie']},
    {name: 'Follow a show', text: 'Open a show and press Follow. It goes on your Calendar, and Unfollow is right there too. Every new episode now downloads by itself, the way a cat comes home: '
      + 'unasked, and at odd hours. Got a feed from a site where you follow shows? Paste it in Settings, under Feed. Same idea, less cat.',
    picture: screen(bit('tv', 'Example Show', pill('Follow', 'here')), bit('list', 'Feed', pill('Add'))),
    done: store.status.schedule.some(wish => wish.kind === 'tv' && !wish.only.length) || !!store.status.feed?.url, go: ['Open TV shows', '#tv']},
    ...(store.status.player ? [{name: 'Watch it', text: 'Press Play on a poster or an episode. Subtitles appear in your language, a half-watched film goes on where you left it, '
      + 'and the next episode starts by itself. For a TV, iPad or phone at home: turn on Watch on other screens in Settings and open reelhaul.local. Popcorn is not included. We looked into it.',
    picture: screen(bit('play', 'Sintel', pill('Play', 'here')), bit('airplay', 'Watch on other screens', pill('On'))), done: !!store.status.share?.on, go: ['Open Movies', '#movie']}] : []),
    {name: 'Tell Emby, if you have it', text: 'Settings, then Friends with keys, then Emby, then Connect. New titles appear in Emby by themselves, with subtitles. '
      + 'No Emby? Then this step is already done. Have a biscuit.',
    picture: screen(bit('tv', 'Emby', pill('Connect', 'here')), bit('check', 'New title added')), done: services.emby.set || mac, go: ['Open Settings', '#settings']},
    {name: 'Stay up to date', text: `When a new Reelhaul is out, Overview says so in a green line. ${mac ? 'Press Update. Reelhaul fetches itself, closes, and opens again a little wiser.'
      : 'Press App Store, then Update, the same as for every app on your Umbrel.'} `
      + 'Your settings and downloads stay exactly where they are, which is more than can be said for socks in a washing machine.',
    picture: screen(bit('up', 'Reelhaul is out', pill(mac ? 'Update' : 'App Store', 'here')), bit('check', 'Settings kept')), done: true, go: ['Open Overview', '#overview']},
  ];
};

export function showManual() {
  const all = steps();
  const done = all.filter(step => step.done).length;
  byId('content').replaceChildren(make('div', 'head', make('h1', '', 'The recovery plan'), make('p', 'dim', done === all.length ? 'You are cured. Mostly.' : `${done} of ${all.length} done. Keep calm and scroll on.`)),
    ...all.map(({name, text, picture, done: ready, go: [label, address]}, i) => {
      const open = make('a', 'button', label);
      open.href = address;
      picture.setAttribute('aria-hidden', true);
      return make('section', 'card step', picture, make('div', 'grow', make('p', ready ? 'state on' : 'state', ready ? `Step ${i + 1}, done` : `Step ${i + 1}`), make('h2', '', name), make('p', 'dim', text), open));
    }));
}
