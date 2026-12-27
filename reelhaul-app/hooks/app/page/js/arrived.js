// What was downloaded lately and can be watched now. On Downloads it is a list, with the same rows
// as what is on its way.
import {send} from './api.js';
import {icon} from './art.js';
import {button, make} from './dom.js';
import {attempt} from './notice.js';
import {cover} from './pictures.js';
import {entries, KINDS, store} from './store.js';
import {canPlay, playAddress} from './player.js';
import {offerUndo} from './journey.js';

const list = make('div', 'jobs');
const clear = button(
  '', 'Clear list',
  () => takeOff(
    'The list is clear. The files stay', readyTitles(store.status).flatMap(each => each.ids)
  )
);
clear.title = 'Clears the list, not the disk. Like tidying before visitors come';
const card = make(
  'section', '', make('div', 'label', make('h2', '', 'Fresh out of the oven'), clear),
  make('div', 'card list', list)
);
let drawn = '';

async function takeOff(said, ids) {
  if (await attempt(async () => {
    for (const id of ids) await send('forget', {id});
  }))
    offerUndo(said, () => attempt(() => send('forget/undo', {ids})));
}

export const arrivedCard = () => card;

const fileOf = arrival => store.files.find(file => file.key === 'local:' + arrival.file);
const playable = arrival =>
  arrival.number === 1 && Boolean(fileOf(arrival)) && canPlay(fileOf(arrival));

/** Emby's own poster, or else the one that is looked up by its title. */
export function posterFor(arrival) {
  const file = fileOf(arrival);
  return 'api/'
    + (file?.picture ? 'picture?' + new URLSearchParams({key: file.key})
                     : 'poster?'
           + new URLSearchParams({kind: arrival.kind, title: arrival.title, year: arrival.year}));
}

/** The address that plays it, or nothing when it cannot be played here. */
export const playOf = arrival =>
  (fileOf(arrival) && canPlay(fileOf(arrival)) ? playAddress(fileOf(arrival)) : '');

/** The address of the page of this title in the library. */
export function addressOf(arrival) {
  const file = fileOf(arrival);
  const entry = file
    && entries(
         each => each.source === file.source && each.title === file.title
    ).find(each => each.files.includes(file));
  return entry ? '#open/' + encodeURIComponent(entry.id) : '';
}

/** One row for each title, though a show may have arrived episode by episode. Newest first. */
export function readyTitles({arrived}) {
  const found = new Map();
  for (const each of arrived.filter(
                              ({state}) => state === 'ready' || state === 'saved'
       ).sort((a, b) => a.when - b.when)) {
    const id = [each.kind, each.title, each.year].join(':');
    const before = found.get(id);
    found.delete(id);
    found.set(
      id, {...each, number: (before?.number || 0) + 1, ids: [...before?.ids || [], each.id]}
    );
  }
  return [...found.values()].reverse();
}

function when(seconds) {
  const date = new Date(seconds * 1000);
  const today = new Date().toDateString() === date.toDateString();
  return today ? 'Today' : date.toLocaleDateString('en-GB', {weekday: 'long'});
}

const hour = seconds =>
  new Date(seconds * 1000).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});

function act(name, label, action) {
  const element = typeof action === 'string' ? make('a', 'button round')
                                             : button('round', '', () => attempt(action));
  if (typeof action === 'string') element.href = action;
  element.append(icon(name));
  element.title = label;
  element.setAttribute('aria-label', label);
  return element;
}

export function drawArrived(status) {
  const now = readyTitles(status);
  const look = JSON.stringify(now.map(
    each => [each.id, each.number, each.text, addressOf(each), posterFor(each), playable(each)]
  ));
  if (look === drawn) return;
  drawn = look;
  card.hidden = !now.length;
  list.replaceChildren(...now.map(each => {
    const kind = KINDS[each.kind]?.one || 'Download';
    const about = [each.number > 1 ? `${kind}, ${each.number} downloads` : kind, each.text]
        .filter(Boolean).join(', ');
    const address = addressOf(each);
    return make('div', 'job', cover('mini', each.title, [fileOf(each)].filter(Boolean), each),
      make('div', 'grow', make('div', 'ends', make('b', '', each.title),
          make('span', 'dim', when(each.when))),
          make('div', 'ends dim', make('span', '', about), make('span', '', hour(each.when)))),
      make('div', 'buttons', ...(playable(each) ? [act('play', 'Play', playAddress(fileOf(each)))]
          : address ? [act('folder', 'Show in the library', address)] : []),
        act('close', 'Off the list. The film stays, it paid rent',
            () => takeOff(`${each.title} is off the list. The file stays`, each.ids))));
  }));
}
