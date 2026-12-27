// What saves the user a step: one search for everything, what matters now, Follow, and Undo.
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, count, make} from './dom.js';
import {openMagnet, searchOnline} from './download.js';
import {attempt, notice} from './notice.js';
import {cover} from './pictures.js';
import {lastQuality} from './quality.js';
import {KINDS, CLOUDS, entries, onServer, store} from './store.js';
import {addMore, liveAddress, seekStreams} from './live.js';
import {albums, art, songs} from './music.js';
import {art as bookArt, findBooks} from './books.js';
import {turnOn} from './turnon.js';

const day = seconds =>
  new Date(seconds * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'long'});
let coming = [];
const loadComing = async () => (coming = await send('calendar').catch(() => coming));

function line({title, kind, year}, text, ...end) {
  return make(
    'div', 'row', cover('mini', title, [], {title, kind, year}),
    make('div', 'grow', make('b', '', title), make('p', 'dim', text)), make('div', 'end', ...end)
  );
}

const link = (className, text, address) =>
  Object.assign(make('a', 'button ' + className, text), {href: address});

const plain = text => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const same = (one, other) => plain(one) === plain(other);
/** The one truth about following: the wish itself. Chosen episodes are not a follow. */
export const wishFor = (title, kind = 'tv') => store.status.schedule.find(
  wish => same(wish.title, title) && wish.kind === kind && !wish.only.length && !wish.better
);

/** Takes it off at once, with Undo. What was downloaded stays. */
export async function drop(wish) {
  if (!await attempt(() => send('schedule/remove', {id: wish.id}))) return;
  redrawFollows();
  const said = wish.only.length ? `${wish.title} is off the list`
    : wish.kind === 'tv'        ? `${wish.title} is unfollowed. What you have stays`
                                : `${wish.title} is not scheduled any more`;
  offerUndo(said, async () => {
    await attempt(() => send('schedule/restore', {id: wish.id}));
    redrawFollows();
  });
}

const redrawFollows = () => {
  document.querySelectorAll('[data-follow]').forEach(each => each.redraw());
  dispatchEvent(new Event('follows'));
};

/** Follow or Unfollow: always what the press does. The same button everywhere. */
export function followButton(title) {
  const go = button('', '', async () => {
    const wish = wishFor(title);
    if (wish) return drop(wish);
    if (!store.status.home.on && !await turnOn()) return;
    if (!await attempt(() => send('schedule', {title, kind: 'tv', quality: lastQuality()}))) return;
    redrawFollows();
    notice(`${title} is on your calendar, in ${lastQuality()}`);
  });
  go.dataset.follow = title;
  go.redraw = () => {
    const on = Boolean(wishFor(title));
    go.className = on ? '' : 'main';
    go.textContent = on ? 'Unfollow' : 'Follow';
  };
  go.redraw();
  return go;
}

// ---------- one search for everything ----------
export function openSearch() {
  const dialog = byId('dialog');
  if (dialog.open) return;
  const field = Object.assign(
    make('input', 'field'),
    {type: 'search', placeholder: 'Search or paste a link', autocomplete: 'off', spellcheck: false}
  );
  field.setAttribute('aria-label', field.placeholder);
  const found = make('div', 'everything'),
        other = (picture, title, text, end) => make(
          'div', 'row', picture, make('div', 'grow', make('b', '', title), make('p', 'dim', text)),
          make('div', 'end', end)
        );
  let streams = [], asked = 0;
  const askStreams = async query => {
    const number = ++asked, answer = store.status.live && query
        ? await send('live', {query, group: '', skip: 0}).catch(() => null) : null;
    if (number !== asked) return;
    streams = (answer?.channels || []).slice(0, 3);
    draw();
  };
  const group = (name, rows) => (rows.length ? [make('p', 'dim group', name), ...rows] : []);
  const go = () => {
    const query = field.value.trim();
    if (!query) return;
    dialog.close();
    searchOnline(query);
  };
  const draw = () => {
    const query = field.value.trim();
    const has = title => String(title).toLowerCase().includes(query.toLowerCase());
    if (!query) return found.replaceChildren(
        make('p', 'dim', 'Films, shows, music, books, streams and the cloud. One box, no detective work'));
    if (/^magnet:/i.test(query)) {
      dialog.close();
      return openMagnet(query);
    }
    if (store.status.live && /^https?:\/\/\S/i.test(query)) {  // a link is for Streams
      dialog.close();
      location.hash = '#live';
      return void setTimeout(() => addMore(query), 300);
    }
    const small = query.toLowerCase(), clouds = Object.values(CLOUDS);
    const records = albums.filter(each => has(each.title) || has(each.artist)).slice(0, 3),
        reads = findBooks(small).slice(0, 3);
    const tunes = songs.filter(song => has(song.name)).slice(0, 3),
        above = entries(file => clouds.includes(file.source) && !file.have)
        .filter(entry => has(entry.title)).slice(0, 3);
    const mine = ['movie', 'tv', 'other'].flatMap(onServer).filter(entry => has(entry.title))
        .slice(0, 4);
    const soon = coming.filter(item => has(item.title)).slice(0, 2);
    found.replaceChildren(
      ...group('In your library', mine.map(entry =>
          line(entry, [KINDS[entry.kind].one, entry.year].filter(Boolean).join(', '),
          link('main', 'Open', '#open/' + encodeURIComponent(entry.id))))),
      ...group('Music', [...records.map(each =>
          other(art('mini', each), each.title, each.artist,
          link('main', 'Open', '#music/a' + each.id))),
        ...tunes.map(song => [song, albums.find(each => each.songs.includes(song))])
            .filter(([, each]) => !records.includes(each))
            .map(([song, each]) => other(art('mini', each), song.name, `Song, ${each.title}`,
            link('main', 'Open', '#music/a' + each.id)))]),
      ...group('Audiobooks', reads.map(book =>
          other(bookArt('mini', book), book.title, book.by,
          link('main', 'Open', '#books/' + book.id)))),
      ...group('Streams', streams.map(each =>
          other(cover('mini', each.name), each.name, each.group || each.site || 'Stream',
          store.status.mac === false ? button('main', 'Open',
          () => (dialog.close(), seekStreams(each.name)))
          : link('main', 'Watch', liveAddress(each.id))))),
      ...group('Up in the cloud', above.map(entry =>
          line(entry, [KINDS[entry.kind].one, entry.source].join(', '),
          link('main', 'Open', '#open/' + encodeURIComponent(entry.id))))),
      ...group('Coming', soon.map(item =>
          line(item, `${item.what}, ${day(item.date)}`,
          ...(item.kind === 'tv' ? [followButton(item.title)] : [])))),
      ...group('Download', [make('div', 'row', make('span', 'badge', icon('search')),
          make('div', 'grow', make('b', '', `Find “${query}”`),
          make('p', 'dim', 'Asks all your sources')),
          make('div', 'end', button('', 'Search', go)))]));
  };
  field.oninput = () => {
    draw();
    askStreams(field.value.trim());
  };
  field.onkeydown = event => event.key === 'Enter' && (event.preventDefault(), go());
  found.onclick = event => event.target.closest('a') && dialog.close();
  dialog.replaceChildren(
    Object.assign(make('h2', '', 'What are we after?'), {id: 'dialog-title'}), field, found
  );
  dialog.onclick = event => event.target === dialog && dialog.close();
  dialog.showModal();
  field.focus();
  send('search/wake').catch(() => {});  // the search is ready when the title is typed
  loadComing().then(() => dialog.open && field.isConnected && draw());
  draw();
}

// ---------- half watched ----------
let half = null, halves = [];
/** What was half watched comes with the other extras of the Overview. */
export const setHalves = found => ([half = null] = halves = found);
/** The place inside this film or show where somebody stopped, or nothing. */
export const halfOf = ({title, kind}) =>
  halves.find(each => each.title === title && each.kind === kind);
export const halfWatched = () => (store.status.player ? half : null);

// ---------- the Friday note ----------
const weekOf = () => {
  const now = new Date();
  const friday = new Date(now.getFullYear(), now.getMonth(),
      now.getDate() - (now.getDay() + 2) % 7);
  return friday.toLocaleDateString('en-CA');
};

/**
 * From Friday to Sunday: what arrived this week. Null on other days, and when there is nothing to
 * say.
 */
export function fridayNote() {
  if (![5, 6, 0].includes(new Date().getDay())) return null;
  const week = Date.now() / 1000 - 7 * 86400;
  const fresh = store.status.arrived.filter(
    each => ['ready', 'saved'].includes(each.state) && each.when > week
  );
  const episodes = fresh.filter(each => each.kind === 'tv').length;
  const films = fresh.filter(each => each.kind === 'movie').length;
  if (!episodes && !films) return null;
  const words =
    [episodes && count(episodes, 'new episode'), films && count(films, 'new film')].filter(
                                                                                     Boolean
    ).join(' and ');
  return {
    id: 'friday ' + weekOf(),
    title: `This weekend: ${words}`,
    text: 'The sofa has been informed'
  };
}

// ---------- follow, right after the last season ----------
export function offerFollow(show) {
  if (wishFor(show.title) || show.status === 'Ended') return;
  const next = show.seasons.find(season => !season.out && season.starts > Date.now() / 1000);
  const card = make(
    'section', 'card ask-follow', cover('mini', show.title, [], {kind: 'tv', title: show.title}),
    make(
      'div', 'grow',
      make(
        'b', '',
        next ? `Season ${next.season} comes on ${day(next.starts)}. Follow?` : 'Follow this show?'
      ),
      make('p', 'dim', 'It then lands on the sofa by itself')
    ),
    button('', 'Not now', () => card.remove()), followButton(show.title)
  );
  byId('found').append(card);
}

// ---------- undo ----------
let finish = null;
/** It is done already. For six seconds one press puts it back. */
export function offerUndo(text, undo) {
  finish?.();
  const place = byId('undo');
  const end = () => {
    clearTimeout(timer);
    place.hidden = true;
    finish = null;
  };
  finish = end;
  const timer = setTimeout(end, 6000);
  place.replaceChildren(make('span', 'grow', text), button('', 'Undo', () => {
    end();
    undo();
  }));
  place.hidden = false;
}

export function startJourney() {
  loadComing();
  addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') event.preventDefault(),
        openSearch();
  });
}
