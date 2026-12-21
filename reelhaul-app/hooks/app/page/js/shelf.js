// The extras of the Overview: continue watching, a nearly full disk, copies of the same film and film series with a gap.
// And the Calendar page. Each list ends in one button, and nothing happens until it is pressed.
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, checkbox, count, make, readable} from './dom.js';
import {ask, attempt, notice} from './notice.js';
import {cover} from './pictures.js';
import {playAddress} from './player.js';
import {store} from './store.js';

let asked = 0;
let shown = '';

/** Draws the extras into `place`, at most once a minute unless something was pressed. */
export async function drawShelf(place, now = false) {
  if (!now && Date.now() - asked < 60000) return;
  asked = Date.now();
  let shelf;
  try {
    shelf = await send('shelf');
  } catch {
    return;
  }
  const drawn = JSON.stringify(shelf);
  if (drawn === shown && place.children.length) return;
  shown = drawn;
  place.replaceChildren(...[continuing(shelf.continuing), space(shelf.space), copies(shelf.copies), sets(shelf.sets)].filter(Boolean));
}

const label = (title, ...end) => make('div', 'label', make('h2', '', title), ...end);
const named = ({title, kind, season, episode}) => (kind === 'tv' && season ? `${title}, Season ${season}, Episode ${episode}` : title);

function continuing(list) {
  if (!list.length || !store.status.player) return null;
  return make('section', '', label('Continue watching'), make('div', 'row-of-posters', ...list.map(item => {
    const left = item.duration && item.at ? Math.max(1, Math.round((item.duration - item.at) / 60)) : 0;
    const tile = make('a', 'tile', cover('poster', item.title, [], item), make('b', '', item.title),
      make('span', 'dim', item.next ? `Next: Episode ${item.episode}` : left ? `${left} min left` : item.kind === 'tv' ? `Episode ${item.episode}` : 'Go on'));
    if (item.duration && item.at) {
      const bar = make('span', 'progress');
      bar.style.setProperty('--done', `${Math.round(item.at / item.duration * 100)}%`);
      tile.firstChild.append(bar);
    }
    tile.href = playAddress(item);
    return tile;
  })));
}

/** Pressing Delete asks once more: deleted files are gone for good. */
function confirmDelete(keys, what, done) {
  const go = button('danger', 'Delete', async () => {
    if (await attempt(() => send('delete', {keys}))) {
      byId('dialog').close();
      done();
    }
  });
  ask(`Delete ${what}?`, make('p', 'dim', 'They are gone for good. No bin, no second thoughts.'),
    make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), go));
}

function space(disk) {
  if (!disk.low) return null;
  const picked = new Set();
  const go = button('', 'Delete', () => confirmDelete([...picked], count(picked.size, 'file'), () => drawShelf(byId('shelf'), true)));
  const draw = () => {
    const size = disk.watched.filter(item => picked.has(item.key)).reduce((sum, item) => sum + item.size, 0);
    go.textContent = picked.size ? `Delete ${count(picked.size, 'file')}, ${readable(size)}` : 'Delete';
    go.disabled = !picked.size;
  };
  draw();
  const rows = disk.watched.map(item => make('label', 'episode', checkbox(named(item), false, on => {
    picked[on ? 'add' : 'delete'](item.key);
    draw();
  }), make('span', 'name', named(item)), make('span', 'dim size', `${readable(item.size)}, watched by ${item.who.join(' and ')}`)));
  return make('section', '', label('Running out of room', make('span', 'dim', `${readable(disk.free)} left`)),
    make('div', 'card', make('p', 'dim say', disk.watched.length
      ? 'These were watched already, biggest first. Tick what can go, and the disk can breathe again.'
      : 'Nothing was watched yet, so Reelhaul has nothing to suggest. The disk is still nearly full.'),
    make('div', 'episodes one', ...rows), ...(rows.length ? [make('div', 'end-line', go)] : [])));
}

function copies(groups) {
  if (!groups.length) return null;
  return make('section', '', label('Seeing double', make('span', 'dim', 'The same film twice')), make('div', 'card list', ...groups.map(group => {
    const keep = button('wide', 'Keep the better one', () => confirmDelete(group.go.map(each => each.key),
      group.go.length > 1 ? count(group.go.length, 'copy') : 'the other copy', () => drawShelf(byId('shelf'), true)));
    return make('div', 'row', make('span', 'badge', icon(group.kind === 'tv' ? 'tv' : 'movie')), make('div', 'grow', make('b', '', named(group)),
      make('p', 'dim', `Keeps ${group.keep.name}, ${readable(group.keep.size)}. Deletes ${group.go.map(each => `${each.name}, ${readable(each.size)}`).join('; ')}`)),
    make('div', 'end', keep));
  })));
}

function sets(list) {
  if (!list.length) return null;
  return make('section', '', label('Complete the set'), make('div', 'card list', ...list.map(set => {
    const go = button('wide', `Schedule ${count(set.missing.length, 'film')}`, async () => {
      try {
        const {added} = await send('sets/complete', {series: set.series});
        notice(`${count(added, 'film')} scheduled`);
        drawShelf(byId('shelf'), true);
      } catch (error) {
        notice(error.message);
      }
    });
    return make('div', 'row', make('span', 'badge', icon('movie')), make('div', 'grow', make('b', '', set.series),
      make('p', 'dim', `You have ${set.have} of ${set.have + set.missing.length}. Missing: ${set.missing.map(film => `${film.title} (${film.year})`).join(', ')}`)),
    make('div', 'end', go));
  })));
}

// ---------- the Calendar page ----------
const dayName = seconds => {
  const date = new Date(seconds * 1000);
  const today = new Date();
  const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date(today).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return date.toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'});
};

export async function showCalendar() {
  const list = make('div', '', make('section', 'card wait', make('p', 'dim', 'Looking at what comes…')));
  byId('content').replaceChildren(make('div', 'head', make('h1', '', 'Calendar'),
    make('p', 'dim', 'What comes in the next three months, for your shows and what you scheduled. Popcorn planning')), list);
  let days;
  try {
    days = await send('calendar');
  } catch (error) {
    list.replaceChildren(make('section', 'card wait', make('p', 'bad', error.message)));
    return;
  }
  if (!days.length) {
    list.replaceChildren(make('section', 'card wait', make('b', '', 'A quiet season'),
      make('p', 'dim', 'Nothing comes soon. Follow a show or schedule a film from a search, and its dates appear here.')));
    return;
  }
  const groups = new Map();
  for (const day of days) {
    const name = dayName(day.date);
    groups.set(name, [...groups.get(name) || [], day]);
  }
  list.replaceChildren(...[...groups].map(([name, items]) => make('section', '', label(name), make('div', 'card list', ...items.map(item =>
    make('div', 'row', make('span', 'badge', icon(item.kind === 'tv' ? 'tv' : 'movie')), make('div', 'grow', make('b', '', item.title),
      make('p', 'dim', item.what)), make('div', 'end', make('span', 'pill-soon', item.followed ? (item.kind === 'tv' ? 'Following' : 'Scheduled') : 'In your library'))))))));
}

export const refreshCalendar = () => {};

/** A trailer, found where trailers live. */
export function trailerLink(title, year) {
  const link = make('a', 'button', 'Trailer');
  Object.assign(link, {href: 'https://www.youtube.com/results?' + new URLSearchParams({search_query: `${title} ${year || ''} trailer`.replace(/\s+/g, ' ')}),
    target: '_blank', rel: 'noreferrer'});
  return link;
}
