// The extras of the Overview: a nearly full disk, copies of the same film and film series with a
// gap.
// And the Calendar page. Each list ends in one button, and nothing happens until it is pressed.
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, checkbox, count, make, readable} from './dom.js';
import {ask, attempt, notice} from './notice.js';
import {cover} from './pictures.js';
import {looks} from './schedule.js';
import {store} from './store.js';
import {drop, followButton, setHalves, wishFor} from './journey.js';

let asked = 0;
let shown = '';

/**
 * Draws the extras into `place`, at most once a minute unless something was pressed. The Overview
 * only warns about a full disk; the page of Movies or TV shows (`kind`) has the copies, and the
 * series with a gap.
 */
export async function drawShelf(place, kind = '', now = false) {
  if (!now && Date.now() - asked < 60000) return;
  asked = Date.now();
  let shelf;
  try {
    shelf = await send('shelf');
  } catch {
    return;
  }
  setHalves(shelf.continuing);
  const again = () => drawShelf(place, kind, true);
  const drawn = JSON.stringify([kind, shelf]);
  if (drawn === shown && place.children.length) return;
  shown = drawn;
  place.replaceChildren(...(kind ? [copies(shelf.copies.filter(group => group.kind === kind),
      again), kind === 'movie' && sets(shelf.sets, again)] : [space(shelf.space, again)])
      .filter(Boolean));
}

const label = (title, ...end) => make('div', 'label', make('h2', '', title), ...end);
const named = ({title, kind, season, episode}) =>
  (kind === 'tv' && season ? `${title}, Season ${season}, Episode ${episode}` : title);

/** Pressing Delete asks once more: deleted files are gone for good. */
function confirmDelete(keys, what, done) {
  const go = button('danger', 'Delete', async () => {
    if (await attempt(() => send('delete', {keys}))) {
      byId('dialog').close();
      done();
    }
  });
  ask(
    `Delete ${what}?`, make('p', 'dim', 'They are gone for good. No bin, no second thoughts.'),
    make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), go)
  );
}

function space(disk, again) {
  if (!disk.low) return null;
  const picked = new Set();
  const go =
    button('', 'Delete', () => confirmDelete([...picked], count(picked.size, 'file'), again));
  const draw = () => {
    const size = disk.watched.filter(item => picked.has(item.key))
        .reduce((sum, item) => sum + item.size, 0);
    go.textContent = picked.size ? `Delete ${count(picked.size, 'file')}, ${readable(size)}`
        : 'Delete';
    go.disabled = !picked.size;
  };
  draw();
  const rows = disk.watched.map(item =>
      make('label', 'episode', checkbox(named(item), false, on => {
    picked[on ? 'add' : 'delete'](item.key);
    draw();
  }), make('span', 'name', named(item)),
      make('span', 'dim size', `${readable(item.size)}, watched by ${item.who.join(' and ')}`)));
  return make(
    'section', '',
    label('You’re going to need a bigger disk', make('span', 'dim', `${readable(disk.free)} left`)),
    make(
      'div', 'card',
      make(
        'p', 'dim say',
        disk.watched.length
          ? 'These were watched already, biggest first. Tick what can go, and the disk can breathe again.'
          : 'You have not watched a thing, so there is nothing to throw out. The disk is still nearly full. We are not judging'
      ),
      make('div', 'episodes one', ...rows), ...(rows.length ? [make('div', 'end-line', go)] : [])
    )
  );
}

function copies(groups, again) {
  if (!groups.length) return null;
  return make('section', '', label('Seeing double', make('span', 'dim', 'The same film twice')),
      make('div', 'card list', ...groups.map(group => {
    const keep = button('wide', 'Keep the better one',
        () => confirmDelete(group.go.map(each => each.key),
      group.go.length > 1 ? count(group.go.length, 'copy') : 'the other copy', again));
    return make('div', 'row', make('span', 'badge', icon(group.kind === 'tv' ? 'tv' : 'movie')),
        make('div', 'grow', make('b', '', named(group)),
      make('p', 'dim', `Keeps ${group.keep.name}, ${readable(group.keep.size)}. Deletes ${group.go.map(each => `${each.name}, ${readable(each.size)}`).join('; ')}`)),
    make('div', 'end', keep));
  })));
}

function sets(list, again) {
  if (!list.length) return null;
  return make('section', '', label('So close to complete'),
      make('div', 'card list', ...list.map(set => {
    const go = button('wide', `Schedule ${count(set.missing.length, 'film')}`, async () => {
      try {
        const {added} = await send('sets/complete', {series: set.series});
        notice(`${count(added, 'film')} scheduled`);
        again();
      } catch (error) {
        notice(error.message);
      }
    });
    return make('div', 'row', make('span', 'badge', icon('movie')),
        make('div', 'grow', make('b', '', set.series),
      make('p', 'dim', `You have ${set.have} of ${set.have + set.missing.length}. Missing: ${set.missing.map(film => `${film.title} (${film.year})`).join(', ')}`)),
    make('div', 'end', go));
  })));
}

// ---------- the Calendar page ----------
const dayName = seconds => {
  const date = new Date(seconds * 1000);
  const today = new Date();
  const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date(today)
      .setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return date.toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'});
};

const shortDay = seconds =>
  new Date(seconds * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'long'});
let picked = 0;  // the day that was pressed
let shownMonth = null;

/**
 * The month holds only what the user follows or scheduled. Under it are all of those, each with
 * the button that takes it off.
 */
export async function showCalendar() {
  const place =
    make('div', '', make('section', 'card wait', make('p', 'dim', 'Looking at what comes…')));
  place.id = 'calendar';
  byId('content').replaceChildren(
    make(
      'div', 'head', make('h1', '', 'Calendar'),
      make('p', 'dim', 'What you follow, and when it comes. Popcorn planning, basically')
    ),
    place
  );
  picked = 0;
  shownMonth = null;
  await drawCalendar(place);
}

async function drawCalendar(place) {
  let days;
  try {
    days = await send('calendar');
  } catch (error) {
    place.replaceChildren(make('section', 'card wait', make('p', 'bad', error.message)));
    return;
  }
  const isMine = item => item.kind === 'live' || Boolean(wishFor(item.title, item.kind));
  const mine = days.filter(isMine);
  const start = seconds => new Date(seconds * 1000).setHours(0, 0, 0, 0);
  shownMonth ||= new Date(mine.length ? start(mine[0].date) : Date.now());
  const month = make('h2', '');
  const grid = make('div', 'month');
  const inside = make('div');
  const takeOff = wish =>
    (wish.kind === 'tv' ? followButton(wish.title) : button('', 'Remove', () => drop(wish)));
  const endOf = item => (item.kind === 'live' ? button('', 'Remove', async () => {
    if (await attempt(() => send('live/forget', {id: item.match}))) drawCalendar(place);
  }) : takeOff(wishFor(item.title, item.kind)));
  const row = (item, text, end) => make(
    'div', 'row', cover('mini', item.title, [], item),
    make('div', 'grow', make('b', '', item.title), make('p', 'dim', text)), make('div', 'end', end)
  );
  const onDay = at => mine.filter(item => start(item.date) === at);
  const pick = at => {
    picked = at;
    grid.querySelectorAll('button').forEach(each =>
        each.setAttribute('aria-pressed', Number(each.dataset.at) === at));
    const items = at ? onDay(at) : [];
    inside.replaceChildren(...(at ? [label(dayName(at / 1000)),
        make('div', 'card list', ...(items.length
      ? items.map(item => row(item, item.what, endOf(item)))
          : [make('p', 'dim row', 'Nothing on this day. Go outside, it is nice there')]))] : []));
  };
  const drawMonth = () => {
    month.textContent = shownMonth.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
    const first = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), 1);
    const length = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 0).getDate();
    grid.replaceChildren(...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        .map(name => make('span', 'dim', name)),
        ...Array.from({length: (first.getDay() + 6) % 7}, () => make('span')),
      ...Array.from({length}, (_, i) => {
        const at = new Date(first.getFullYear(), first.getMonth(), i + 1).getTime();
        const items = onDay(at);
        const element = button('', make('span', '', String(i + 1)), () => pick(at));
        element.dataset.at = at;
        element.setAttribute('aria-pressed', at === picked);
        if (items.length) element.append(make('span', 'what', items.length > 1
            ? `${items[0].title} +${items.length - 1}` : items[0].title));
        return element;
      }));
  };
  const turn = (name, by) => {
    const element = button('round', icon(name), () => {
      shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + by, 1);
      drawMonth();
    });
    element.setAttribute('aria-label', by < 0 ? 'Previous month' : 'Next month');
    return element;
  };
  const wishes = store.status.schedule.filter(wish => !wish.only.length);
  const next = wish => mine.find(
    item => item.kind === wish.kind && item.title.toLowerCase() === wish.title.toLowerCase()
  );
  const rows =
    wishes.map(wish => ({wish, item: next(wish)}))
      .sort((a, b) => (a.item?.date || Infinity) - (b.item?.date || Infinity))
      .map(
        ({wish, item}) => row(
          wish,
          item                       ? `${item.what}, ${shortDay(item.date)}`
            : wish.date && wish.pace ? 'Out already, ' + looks(wish)
                                     : 'No date yet. Hollywood will ring when it is ready',
          takeOff(wish)
        )
      );
  rows.unshift(...mine.filter(
                        item => item.kind === 'live'
  ).map(item => row(item, `${item.what}, ${shortDay(item.date)}`, endOf(item))));
  const others =
    [...new Map(
       days.filter(item => item.kind === 'tv' && !isMine(item)).map(item => [item.title, item])
    ).values()];
  place.replaceChildren(make('section', 'card',
      make('div', 'month-head', turn('back', -1), month, turn('next', 1)), grid), inside,
    label('What you follow'), make('div', 'card list',
        ...(rows.length ? rows : [make('p', 'dim row',
        'Nothing yet. Press Follow on a show, and its dates appear here')])),
    ...(others.length ? [label('Coming, whether you care or not',
        make('span', 'dim', 'You already have these shows, and good taste')),
        make('div', 'card list', ...others.map(item =>
        row(item, `${item.what}, ${shortDay(item.date)}`, followButton(item.title))))] : []));
  drawMonth();
  pick(picked);
}

addEventListener('follows', () => byId('calendar') && drawCalendar(byId('calendar')));

export const refreshCalendar = () => {};

/** A trailer, found where trailers live. */
export function trailerLink(title, year) {
  const link = make('a', 'button', 'Trailer');
  Object.assign(link, {
    href: 'https://www.youtube.com/results?'
      + new URLSearchParams({search_query: `${title} ${year || ''} trailer`.replace(/\s+/g, ' ')}),
    target: '_blank',
    rel: 'noreferrer'
  });
  return link;
}
