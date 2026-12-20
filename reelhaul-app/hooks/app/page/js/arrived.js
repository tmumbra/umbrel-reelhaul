// What was downloaded lately and can be watched now, with its poster.
import {count, make} from './dom.js';
import {notice} from './notice.js';
import {cover} from './pictures.js';
import {entries, store} from './store.js';

const SHOWN = 4;  // one row
const list = make('div', 'posters arrived');
const card = make('section', 'card', make('h2', '', 'Ready to watch'), list);
let drawn = '';

export const arrivedCard = () => card;

const fileOf = arrival => store.files.find(file => file.key === 'local:' + arrival.file);

/** Emby's own poster, or else the one that is looked up by its title. */
export function posterFor(arrival) {
  const file = fileOf(arrival);
  return 'api/' + (file?.picture ? 'picture?' + new URLSearchParams({key: file.key}) : 'poster?' + new URLSearchParams({kind: arrival.kind, title: arrival.title, year: arrival.year}));
}

/** The address of the page of this title in the library. */
export function addressOf(arrival) {
  const file = fileOf(arrival);
  const entry = file && entries(each => each.source === file.source && each.title === file.title).find(each => each.files.includes(file));
  return entry ? '#open/' + encodeURIComponent(entry.id) : '';
}

/** One picture for each title, though a show may have arrived episode by episode. */
function titles({arrived}) {
  const found = new Map();
  for (const each of arrived.filter(({state, kind}) => state === 'ready' || (state === 'saved' && kind !== 'music' && kind !== 'other'))) {
    const id = [each.kind, each.title, each.year].join(':');
    found.set(id, {...each, number: (found.get(id)?.number || 0) + 1});
  }
  return [...found.values()].slice(0, SHOWN);
}

export function drawArrived(status) {
  const now = titles(status);
  const look = JSON.stringify(now.map(each => [each.id, each.number, addressOf(each), posterFor(each)]));
  if (look === drawn) return;
  drawn = look;
  card.hidden = !now.length;
  list.replaceChildren(...now.map(each => {
    const tile = make('a', 'tile', cover('poster', each.title, [fileOf(each)].filter(Boolean), each), make('b', '', each.title),
      make('span', 'dim', each.kind === 'tv' ? (each.number > 1 ? count(each.number, 'download') : 'TV show') : each.year || 'Movie'));
    const address = addressOf(each);
    if (address) tile.href = address;
    return tile;
  }));
}

/** The note at the bottom, for what the user has not seen yet. */
export function announce(fresh) {
  const names = [...new Set(fresh.map(each => each.title))];
  if (names.length === 1) return notice(`${names[0]} is ${fresh[0].text.replace(/^R/, 'r')}`, cover('mini', names[0], [fileOf(fresh[0])].filter(Boolean), fresh[0]));
  notice((names.length > 2 ? count(names.length, 'title') : names.join(' and ')) + ' are ready');
}
