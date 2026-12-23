// Reelhaul on another screen at home: a TV, tablet or phone. Only what can be watched, nothing else.
import {getFiles, send} from './api.js';
import {icon, sunset} from './art.js';
import {begin, focusOn, startArrows} from './arrows.js';
import {button, count, make, onEnd} from './dom.js';
import {closePlayer, playAddress, showLive, showPlayer} from './player.js';
import {remoteCard} from './remote.js';
import {byName, store} from './store.js';
import {findStreams, showStreams, streamRow} from './streams.js';
import {art, behind, card, link, pic, poster, row, stage} from './theatre.js';
import {closeWall, showWall} from './wall.js';

document.documentElement.classList.add('night');  // a TV room is dark

const byId = id => document.getElementById(id);
const byTitle = (a, b) => byName(a.title, b.title);
const byAge = (a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0);
const order = (a, b) => (a.season || 1e4) - (b.season || 1e4) || a.episode - b.episode;  // the specials come last
const AT_ONCE = 60, IN_ROW = 20;

// ---------- what there is ----------
let movies = [], shows = [], others = [];  // `shows` are {title, files}

function sort() {
  const seen = new Set();  // one card per film, also when there are two copies of it
  movies = store.files.filter(file => file.kind === 'movie' && !file.extra).sort(byTitle).filter(({title, year}) => !seen.has(title + year) && seen.add(title + year));
  others = store.files.filter(file => file.kind === 'other').sort(byTitle);
  const found = new Map();
  for (const file of store.files.filter(each => each.kind === 'tv' && !each.extra)) found.set(file.title, [...(found.get(file.title) || []), file]);
  shows = [...found].map(([title, files]) => ({title, files: files.sort(order), created: files.reduce((last, {created}) => (created > last ? created : last), '')})).sort(byTitle);
}

const long = minutes => (minutes >= 60 ? [`${Math.floor(minutes / 60)} h`, Math.round(minutes % 60) && `${Math.round(minutes % 60)} min`].filter(Boolean).join(' ') : `${Math.round(minutes)} min`);
const left = ({minutes, part}) => `${Math.max(1, Math.round(minutes * (1 - part)))} min left`;
const facts = file => [file.year, file.minutes && long(file.minutes), file.seen && 'Watched'].filter(Boolean).join('  ·  ');
const isHalf = file => file.part > .01 && file.part < .92 && file.minutes;

const filmAddress = file => '#title/' + encodeURIComponent(file.key);
const showAddress = title => '#show/' + encodeURIComponent(title);
const filmCard = film => card(filmAddress(film), poster(film), film.title, facts(film), isHalf(film) ? film.part : 0);
const showCard = ({title, files}) => card(showAddress(title), poster(files[0]), title, count(files.length, 'episode'));
const otherCard = file => card(playAddress(file), pic(file.title, [art(file.key, 'wide')], true, 0), file.title, facts(file), isHalf(file) ? file.part : 0);

/** A film or episode that was half watched, or the next episode. One press goes on. */
function goOnCard(half) {
  const file = store.files.find(each => each.key === half.key);
  const what = half.episode ? `Season ${half.season}, Episode ${half.episode}` : '';
  return card(playAddress(file, true), pic(half.title, [art(file.key, 'still'), art(file.key, 'wide')], true, 0), half.title, [half.next ? `Next: ${what}` : what, half.duration && `${Math.max(1, Math.round((half.duration - half.at) / 60))} min left`].filter(Boolean).join(', '),
    half.duration ? half.at / half.duration : 0);
}

const press = (words, href, main = false) => {
  const element = link(main ? 'press main first' : 'press', href, ...(main ? [icon('play')] : []), words);
  return element;
};

async function tell(element, key) {
  const about = await fetch('api/about?' + new URLSearchParams({key})).then(answer => answer.json()).catch(() => ({}));
  if (element.isConnected) element.tell(about);
  return about;
}

// ---------- home ----------
/** The one thing for the big picture: where they stopped, else what is live, else the newest film nobody saw. */
function bigOne(half, live) {
  if (half) {
    const file = store.files.find(each => each.key === half.key);
    const what = half.episode ? `Season ${half.season}, Episode ${half.episode}` : '';
    const more = half.kind === 'tv' ? showAddress(half.title) : filmAddress(file);
    return [stage({kicker: 'Where were we?', title: half.title, facts: [what, file.year, half.duration ? `${Math.max(1, Math.round((half.duration - half.at) / 60))} min left` : file.minutes && long(file.minutes)].filter(Boolean).join('  ·  '), pictures: behind(file.key),
      actions: [press(half.next ? 'Play the next one' : 'Go on', playAddress(file, true), true), press('More about it', more)]}), file.key];
  }
  if (live) {
    return [stage({kicker: 'Live now', title: live.name, facts: live.follow.title, pictures: [{src: 'api/live/picture?' + new URLSearchParams({id: live.id})}], actions: [press('Watch', '#live/' + live.id, true), press('All streams', '#streams')]}), ''];
  }
  const film = [...movies].sort(byAge).find(({seen}) => !seen) || movies[0];
  if (film) {
    return [stage({kicker: 'Tonight’s feature presentation', title: film.title, facts: facts(film), pictures: behind(film.key), actions: [press('Play', playAddress(film), true), press('More about it', filmAddress(film))]}), film.key];
  }
  const show = shows[0];
  return show ? [stage({kicker: 'Just one episode', title: show.title, facts: count(show.files.length, 'episode'), pictures: behind(show.files[0].key), actions: [press('See the episodes', showAddress(show.title), true)]}), show.files[0].key] : [null, ''];
}

async function drawHome(here) {
  const found = store.status.live ? await streamRow().catch(() => null) : null;
  if (!here()) return;
  const halves = (store.status.continuing || []).filter(each => store.files.some(file => file.key === each.key));
  const [big, key] = bigOne(halves[0], found?.live);
  const newest = [...movies.map(film => ({created: film.created, draw: () => filmCard(film)})), ...shows.map(show => ({created: show.created, draw: () => showCard(show)}))].sort(byAge);
  byId('content').replaceChildren(...(big ? [big] : [make('div', 'nobody-home', make('h1', '', 'Nothing to watch yet'), make('p', 'dim', 'The popcorn can wait'))]),
    make('div', 'rows', row('Unfinished business', halves.slice(1).map(goOnCard)), found?.row || '',
      movies.length + shows.length > 8 ? row('Fresh out of the oven', newest.slice(0, IN_ROW).map(({draw}) => draw())) : '',
      row('Pick a film, any film', movies.slice(0, IN_ROW).map(filmCard), '#movies', movies.length),
      row('Just one more episode', shows.slice(0, IN_ROW).map(showCard), '#shows', shows.length),
      row('The odd ones out', others.slice(0, IN_ROW).map(otherCard), '#others', others.length),
      ...(navigator.maxTouchPoints ? [sendCard()] : [])));  // a TV is for watching: nobody types a link with a remote
  if (big && key) tell(big, key);
}

/** Found something on the phone? Its magnet link goes to the Mac, which downloads it. */
function sendCard() {
  const where = store.status.mac === false ? 'the Umbrel' : 'the Mac';
  const field = make('input', 'field');
  Object.assign(field, {type: 'url', placeholder: 'Paste a magnet link', autocomplete: 'off', spellcheck: false});
  field.setAttribute('aria-label', 'Magnet link');
  const said = make('p', 'dim', `Found something on your phone? Send it home, and ${where} downloads it`);
  const go = button('main', 'Send', async () => {
    go.disabled = true;
    try {
      await send('send', {url: field.value});
      field.value = '';
      said.textContent = `Sent. ${where.replace(/^t/, 'T')} is on it`;
    } catch (error) {
      said.textContent = error.message;
    }
    go.disabled = false;
  });
  return make('section', 'row-of send-home', make('div', 'row-head', make('h2', '', 'Phone home')), make('div', 'finders', field, go), said);
}

// ---------- the other pages ----------
const head = (title, joke) => make('div', 'page-head', make('h1', '', title), make('p', 'dim', joke));

function drawGrid(title, joke, list, draw, wide = false) {
  const grid = make('div', 'grid' + (wide ? ' wide' : '')), page = make('div', '', grid);
  const more = () => {
    const from = grid.children.length;
    grid.append(...list.slice(from, from + AT_ONCE).map(draw));
    onEnd(page, grid.children.length < list.length && more);
  };
  byId('content').replaceChildren(head(title, joke), page);
  more();
}

function drawFilm(key) {
  const film = store.files.find(file => file.key === key);
  if (!film) return location.replace('#');
  const half = isHalf(film);
  const big = stage({title: film.title, facts: facts(film), pictures: behind(key), tall: true, beside: poster(film),
    actions: half ? [press(`Go on, ${left(film)}`, playAddress(film, true), true), press('Start over', playAddress(film) + '/new')] : [press(film.seen ? 'Play again' : 'Play', playAddress(film), true)]});
  byId('content').replaceChildren(big);
  tell(big, key);
}

function drawShow(title) {
  const show = shows.find(each => each.title === title);
  if (!show) return location.replace('#');
  const {files} = show;
  const next = files.find(file => isHalf(file)) || files.find(file => !file.seen) || files[0];
  const seasons = [...new Set(files.map(({season}) => season))], all = files.every(({seen}) => seen);
  const named = season => (season ? `Season ${season}` : 'Specials');
  const big = stage({title, facts: [files[0].year, count(seasons.filter(Boolean).length || 1, 'season'), count(files.length, 'episode')].filter(Boolean).join('  ·  '), pictures: behind(files[0].key), tall: true, beside: poster(files[0]),
    actions: [press(`${isHalf(next) ? 'Go on with' : all ? 'Play again:' : 'Play'} ${named(next.season)}, Episode ${next.episode}`, playAddress(next, true), true)]});
  const grid = make('div', 'grid wide'), tabs = make('div', 'seasons');
  let told = {};
  const draw = season => {
    [...tabs.children].forEach((tab, place) => tab.setAttribute('aria-pressed', seasons[place] === season));
    grid.replaceChildren(...files.filter(file => file.season === season).map(file => {
      const {name = '', story = ''} = told.episodes?.[`${file.season}.${file.episode}`] || {};
      const element = card(playAddress(file), pic(`Episode ${file.episode}`, [art(file.key, 'still')], true), `${file.episode}. ${name || `Episode ${file.episode}`}`, story || facts(file), file.seen ? 0 : file.part);
      element.classList.add('tells');
      if (file.seen) element.firstChild.append(make('span', 'done', icon('check')));
      return element;
    }));
  };
  tabs.append(...seasons.map(season => button('', named(season), () => draw(season))));
  tabs.hidden = seasons.length < 2;
  byId('content').replaceChildren(big, make('div', 'rows', tabs, grid));
  draw(next.season);
  tell(big, files[0].key).then(about => {
    told = about;
    const held = grid.contains(document.activeElement) && document.activeElement.getAttribute('href');
    if (about.episodes && Object.keys(about.episodes).length) draw(seasons[[...tabs.children].findIndex(tab => tab.getAttribute('aria-pressed') === 'true')]);
    if (held) grid.querySelector(`[href="${CSS.escape(held)}"]`)?.focus({preventScroll: true});
  });
}

let words = '';

function drawSearch() {
  const field = Object.assign(make('input', 'field first'), {type: 'search', placeholder: 'What are we watching?', value: words, autocomplete: 'off', spellcheck: false});
  field.setAttribute('aria-label', 'Search');
  const found = make('div', 'rows');
  const plain = text => text.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N} ]/gu, '');
  let waiting = 0, asked = 0;
  const look = async () => {
    words = field.value;
    const number = ++asked, wanted = plain(words).split(' ').filter(Boolean);
    if (!wanted.length) return found.replaceChildren();
    const fits = ({title}) => wanted.every(word => plain(title).includes(word) || plain(title).replaceAll(' ', '').includes(word));
    const rows = [row('Films', movies.filter(fits).slice(0, 40).map(filmCard)), row('TV shows', shows.filter(fits).slice(0, 40).map(showCard)), row('Other videos', others.filter(fits).slice(0, 40).map(otherCard))];
    found.replaceChildren(...rows);
    const streams = store.status.live ? await findStreams(words).catch(() => []) : [];
    if (number !== asked) return;
    found.append(row('Streams', streams.slice(0, 40)));
    if (!found.children.length) found.replaceChildren(make('p', 'dim', 'Not here. Perhaps under another name'));
  };
  field.oninput = () => {
    clearTimeout(waiting);
    waiting = setTimeout(look, 200);
  };
  byId('content').replaceChildren(make('div', 'page-head seek', make('label', 'find', icon('search'), field)), found);
  look();
  field.focus();
}

// ---------- the menu ----------
const PAGES = {'': ['Home'], movies: ['Movies', () => movies.length], shows: ['TV shows', () => shows.length], streams: ['Streams', () => store.status.live], others: ['Other videos', () => others.length]};

function drawMenu(now) {
  const links = Object.entries(PAGES).filter(([, [, there]]) => !there || there()).map(([page, [name]]) => {
    const element = link('', '#' + page, name);
    if (page === now) element.setAttribute('aria-current', 'page');
    return element;
  });
  const search = link('seek-link', '#search', icon('search'));
  search.title = 'Search';
  search.setAttribute('aria-label', 'Search');
  if (now === 'search') search.setAttribute('aria-current', 'page');
  byId('menu-of').replaceChildren(...links);
  byId('seek-of').replaceChildren(search);
}

const places = new Map();  // address -> where the viewer was on that page
const isDeep = address => /^#(play|live|title|show|four)\b/.test(address);
let before = location.hash, opened = 0;

async function open() {
  const now = location.hash, last = before, number = ++opened;
  before = now;
  const [name, id, how] = now.slice(1).split('/');
  if (name === 'four' && store.status.live) return showWall(id);
  closeWall();
  if (name === 'live' && id) return showLive(id);
  if (name === 'play' && id) return showPlayer(decodeURIComponent(id), how === 'new' ? how : how === 'go');
  closePlayer();
  document.title = 'Reelhaul';
  const here = () => number === opened;
  const [{files}] = await Promise.all([getFiles(), look()]);
  if (!here()) return;
  store.files = files;
  sort();
  drawMenu({title: 'movies', show: 'shows'}[name] ?? name);
  if (name === 'title' && id) drawFilm(decodeURIComponent(id));
  else if (name === 'show' && id) drawShow(decodeURIComponent(id));
  else if (name === 'movies') drawGrid('Movies', `${count(movies.length, 'film')}, no trailers`, movies, filmCard);
  else if (name === 'shows') drawGrid('TV shows', `${count(shows.length, 'show')}. Goodbye, weekend`, shows, showCard);
  else if (name === 'others') drawGrid('Other videos', 'Nobody knows what these are. Exciting', others, otherCard, true);
  else if (name === 'streams' && store.status.live) await showStreams(byId('content'), head('Streams', 'Live, whether you are ready or not'));
  else if (name === 'search') drawSearch();
  else await drawHome(here);
  if (!here()) return;
  const place = isDeep(last) && places.get(now);  // back from a film: the same place, not the top
  scrollTo(0, place ? place.y : 0);
  if (!place) return name !== 'search' && begin();
  if (place.href) document.querySelector(`#content [href="${CSS.escape(place.href)}"]`)?.focus({preventScroll: true});
}

/** Remember the place just before leaving it. */
addEventListener('click', event => {
  const to = event.target.closest?.('#content a[href]');
  if (to) places.set(location.hash, {y: scrollY, href: to.getAttribute('href')});
}, true);

// ---------- this phone is the remote ----------
const elsewhere = remoteCard();
document.body.append(elsewhere.card);

async function look() {
  const status = await fetch('api/status').then(answer => answer.json()).catch(() => null);
  if (!status) return;
  Object.assign(store.status, status);
  elsewhere.show(status.now);
}

/** What plays on the Mac or a Chromecast, so this phone can pause it. */
setInterval(async () => {
  if (document.hidden || document.body.classList.contains('watching')) return;
  const answer = await fetch('api/now').then(each => each.json()).catch(() => null);
  if (answer) elsewhere.show(answer.now);
}, 2000);

store.status = {player: true, tv: true, subtitles: {languages: []}};
byId('sun').append(sunset('Reelhaul'));
addEventListener('scroll', () => document.querySelector('.top').classList.toggle('solid', scrollY > 20), {passive: true});
startArrows(() => (location.hash && location.hash !== '#' ? history.back() : focusOn(document.querySelector('.first'))));
addEventListener('hashchange', open);
look().then(open);
