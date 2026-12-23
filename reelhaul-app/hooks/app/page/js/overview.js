// The first page. Calm when all is well: the numbers, what is downloading, and what is new.
// A problem is one line at the top, with the one button that solves it.
import {send} from './api.js';
import {addressOf} from './arrived.js';
import {icon} from './art.js';
import {button, byId, make, readable} from './dom.js';
import {activeDownloads, downloadsCard} from './downloads.js';
import {streamsReady} from './mac.js';
import {confess} from './manual.js';
import {attempt} from './notice.js';
import {cover} from './pictures.js';
import {CLOUDS, onServer, reload, store} from './store.js';
import {drawShelf} from './shelf.js';
import {halfWatched} from './journey.js';
import {playAddress} from './player.js';
import {updateLine} from './update.js';
import {welcomeCard} from './welcome.js';

const SERVICES = {...CLOUDS, emby: 'Emby'};
const SHOWN = 7;  // one row of posters
let drawn = '';

export function showOverview() {
  drawn = '';
  const today = new Date().toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'});
  const number = (id, word, address) => {
    const element = make(address ? 'a' : 'span', '', make('b'), word);
    if (address) element.href = address;
    element.firstChild.id = id;
    return element;
  };
  const place = id => {
    const element = make('div');
    element.id = id;
    return element;
  };
  const welcome = welcomeCard();  // on the first day it is all that matters now
  byId('content').replaceChildren(make('div', 'head beside', make('div', '', make('h1', '', 'Overview'), make('p', 'dim', today)), button('', 'I’m an idiot', confess)),
    make('div', 'strip', number('movies', 'movies', '#movie'), number('shows', 'TV shows', '#tv'), number('active', 'downloading', '#download'), number('free', 'free')),
    place('update'), place('soon'), ...(welcome.children.length ? [welcome] : []), place('warns'), place('shelf'), downloadsCard(), place('new'));
  refreshOverview();
  drawShelf(byId('shelf'), '', true).then(() => byId('new') && refreshOverview());
}

export function refreshOverview() {
  const {status} = store;
  const say = (id, number, word) => {
    byId(id).textContent = number;
    byId(id).nextSibling.textContent = number === 1 ? word : word + 's';
  };
  say('movies', onServer('movie').length, 'movie');
  say('shows', onServer('tv').length, 'TV show');
  byId('active').textContent = activeDownloads(status);
  byId('free').textContent = readable(status.disk.free) || 'No space';
  updateLine(byId('update'));
  drawSoon(byId('soon'));
  drawShelf(byId('shelf'));
  const questions = issues();
  const now = JSON.stringify([questions.map(({name, text}) => [name, text]), newest().map(entry => entry.id), halfWatched()]);
  if (now === drawn) return;
  drawn = now;
  byId('warns').replaceChildren(...(questions.length ? [make('div', 'label', make('h2', '', 'Something needs a grown-up')), make('div', 'card list', ...questions.map(drawIssue))] : []));
  drawNew();
}

/** A match that starts in a moment. */
function drawSoon(place) {
  const soon = store.status.live?.soon || [];
  const now = JSON.stringify(soon);
  if (place.dataset.now === now) return;
  place.dataset.now = now;
  place.replaceChildren(...soon.map(({title, when, channel, good, of, live, what}) => {
    const watch = button('main', 'Watch', () => (location.hash = '#live/' + channel));
    const play = store.status.mac === false ? [] : [watch];  // the Umbrel plays on its watching page
    if (live) return make('div', 'update', icon('live'), make('p', 'grow', make('b', '', `${title} is live.`), ' ', what), ...play);
    const time = new Date(when * 1000).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
    return make('div', 'update', icon('live'), make('p', 'grow', make('b', '', `${title}, ${time}.`), ' ', streamsReady(good, of)), ...play);
  }));
}

/** Movies and shows together, newest first. The files arrive newest first. */
function newest() {
  const all = new Map(['movie', 'tv'].flatMap(onServer).flatMap(entry => entry.files.map(file => [file, entry])));
  const found = new Map();
  for (const file of store.files) {
    if (found.size === SHOWN) break;
    const entry = all.get(file);
    if (entry) found.set(entry.id, entry);
  }
  return [...found.values()];
}

/** One row. What was half watched comes first, and one press goes on with it. */
function drawNew() {
  const half = halfWatched();
  const list = newest().filter(entry => !half || entry.title !== half.title || entry.kind !== half.kind).slice(0, half ? SHOWN - 1 : SHOWN);
  const place = byId('new');
  if (!list.length && !half) return place.replaceChildren();
  const tile = (address, title, files, what, text) => {
    const element = make('a', 'tile', cover('poster', title, files, what), make('b', '', title), make('span', 'dim', text));
    element.href = address;
    return element;
  };
  const tiles = list.map(entry => tile('#open/' + encodeURIComponent(entry.id), entry.title, entry.files, entry, entry.kind === 'tv' ? seasonsOf(entry) : entry.year || 'Movie'));
  if (half) {
    const first = tile(playAddress(half, true), half.title, store.files.filter(file => file.key === half.key), half,
      half.next ? `Next: Season ${half.season}, Episode ${half.episode}` : half.duration ? `Resume, ${Math.max(1, Math.round((half.duration - half.at) / 60))} min left` : 'Resume');
    if (half.duration && half.at) {
      const bar = make('span', 'progress');
      bar.style.setProperty('--done', `${Math.round(half.at / half.duration * 100)}%`);
      first.querySelector('.cover').append(bar);
    }
    tiles.unshift(first);
  }
  place.replaceChildren(make('div', 'label', make('h2', '', 'Fresh off the reel')), make('div', 'row-of-posters', ...tiles));
}

function seasonsOf(entry) {
  const seasons = new Set(entry.files.map(file => file.season).filter(Boolean));
  return seasons.size > 1 ? `${seasons.size} seasons` : seasons.size ? `Season ${[...seasons][0]}` : 'TV show';
}

/** Everything only the user can solve. */
function issues() {
  const {disk, services, jobs, home, arrived} = store.status;
  const found = [];
  const add = (name, text, ...buttons) => found.push({name, text, buttons});
  if (disk.problem) add('Media folder', disk.problem, ['Open Settings', () => (location.hash = '#settings')]);
  for (const [service, {problem}] of Object.entries(services)) if (problem) add(SERVICES[service], problem, ['Open Settings', () => (location.hash = '#settings')]);
  if (store.status.subtitles.problem) add('Subtitles', store.status.subtitles.problem);
  for (const item of home.items) {
    if (item.state === 'asking') add(item.name, 'Is this a movie or a TV show?', ...kinds(kind => send('home/answer', {id: item.id, kind})));
    if (item.state === 'error') add(item.name, item.error, ['Try again', () => send('home/retry', {id: item.id})], ['Remove', () => send('home/remove', {id: item.id})]);
  }
  for (const each of arrived.filter(({state}) => state === 'bad')) {
    const address = addressOf(each);
    add(each.title, each.text, ['Keep it', () => send('keep', {id: each.id})], ...(address ? [['Open', () => (location.hash = address)]] : []));
  }
  const stopped = new Map();  // episodes of one show with the same trouble are one line
  for (const job of jobs.filter(each => each.state === 'error' || (each.state === 'done' && each.note))) {
    const id = job.title + (job.note || job.error);
    stopped.set(id, [...stopped.get(id) || [], job]);
  }
  for (const group of stopped.values()) {
    const [{title, note, error}] = group;
    const each = action => async () => {
      for (const {id} of group) await send(action, {id});
    };
    add(group.length > 1 ? `${title}, ${group.length} episodes` : title, note || error, ['Try again', each('retry')], ['Remove', each('remove')]);
  }
  const asked = new Set();
  for (const file of store.files.filter(each => each.ask && !asked.has(each.ask))) {
    asked.add(file.ask);
    add(file.title, 'Is this a movie or a TV show?', ...kinds(async kind => {
      await send('sort', {key: file.key, kind});
      await reload();
    }));
  }
  return found;
}

const kinds = choose => [['Movie', () => choose('movie')], ['TV show', () => choose('tv')]];

function drawIssue({name, text, buttons}) {
  const drawnButtons = buttons.map(([label, action]) => button('', label, async () => {
    if (await attempt(action)) refreshOverview();
  }));
  return make('div', 'row', make('span', 'badge', icon(buttons[0]?.[0] === 'Movie' ? 'ask' : 'alert')), make('div', 'grow', make('b', '', name), make('p', 'dim', text || '')), make('div', 'end', ...drawnButtons));
}
