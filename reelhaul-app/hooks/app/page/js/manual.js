// The manual for a Mac: a few steps, each with a picture made of the app's own parts, and a check when it is done.
import {icon, sunset} from './art.js';
import {button, byId, make} from './dom.js';
import {ask} from './notice.js';
import {store} from './store.js';

/** The way in: a sunny note for everyone who is honest. */
export function confess() {
  const sun = make('div', 'sunny', sunset('Good morning', 412, 190));
  ask('Good.', sun, make('p', '', 'Admitting it is halfway to recovery.'), make('p', 'dim', 'The other half is a few small steps, with pictures. Nobody will know.'),
    make('div', 'pair', button('', 'I am fine', () => byId('dialog').close()), button('main', 'Cure me', () => (location.hash = '#manual'))));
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
  const {services, search, root, folders, home} = store.status;
  return [
    {name: 'Connect your clouds', text: 'In Settings, press Connect next to Put.io or Offcloud. It shows where to find the key. Copy it and paste it.',
      picture: screen(bit('cloud', 'Put.io', pill('Connect', 'here')), bit('cloud', 'Offcloud', pill('Connect'))),
      done: services.putio.set || services.offcloud.set, go: ['Open Settings', '#settings']},
    {name: 'Know where things go', text: `Everything is saved in ${root} on this Mac, sorted into folders. Nothing to do, unless you want other folders.`,
      picture: screen(bit('movie', `${root} / ${folders.movie}`), bit('tv', `${root} / ${folders.tv}`)), done: true, go: ['Open Settings', '#settings']},
    {name: 'Choose where to search', text: 'In Settings, find Search and press Choose. Tick two or three sources.',
      picture: screen(bit('list', 'Sources', pill('Choose', 'here')), bit('check', 'Preferred quality', pill('1080p'))),
      done: Object.keys(search.sources).length > 0, go: ['Open Settings', '#settings']},
    {name: 'Get something', text: 'Open Downloads. Type a title and press Search, or paste a link. Then press Download.',
      picture: screen(make('div', 'bit', make('span', 'typed grow', 'Blade Runner'), pill('Search', 'here')), bit('movie', 'Blade Runner', pill('Download', 'here'))),
      done: home.items.length > 0, go: ['Open Downloads', '#download']},
    {name: 'Not out yet?', text: 'Press Schedule under the results. Reelhaul keeps looking and downloads it for you.',
      picture: screen(bit('ask', 'Not available yet?', pill('Schedule', 'here')), bar('Downloading by itself', 64)),
      done: store.status.schedule.length > 0, go: ['Open Downloads', '#download']},
    {name: 'Tell Emby, if you have it', text: 'In Settings, connect Emby. New titles then appear there by themselves.',
      picture: screen(bit('tv', 'Emby', pill('Connect', 'here')), bit('check', 'New title added')), done: services.emby.set, go: ['Open Settings', '#settings']},
  ];
};

export function showManual() {
  const all = steps();
  const done = all.filter(step => step.done).length;
  byId('content').replaceChildren(make('div', 'head', make('h1', '', 'The recovery plan'), make('p', 'dim', done === all.length ? 'You are cured' : `${done} of ${all.length} done`)),
    ...all.map(({name, text, picture, done: ready, go: [label, address]}, i) => {
      const open = make('a', 'button', label);
      open.href = address;
      picture.setAttribute('aria-hidden', true);
      return make('section', 'card step', picture, make('div', 'grow', make('p', ready ? 'state on' : 'state', ready ? `Step ${i + 1}, done` : `Step ${i + 1}`), make('h2', '', name), make('p', 'dim', text), open));
    }));
}
