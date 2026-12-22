// Watch on other screens: the films on the Mac, for a TV, tablet or phone in the same home. Only watching, nothing else.
import {getFiles, send} from './api.js';
import {icon} from './art.js';
import {button, make} from './dom.js';
import {cover} from './pictures.js';
import {closePlayer, playAddress, showPlayer} from './player.js';
import {store} from './store.js';

document.documentElement.classList.add('night');  // a TV room is dark

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, {numeric: true});
const order = (a, b) => a.season - b.season || a.episode - b.episode;

function tile(title, files, kind, press, note) {
  const open = button('title', cover('poster', title, files, {kind, title, year: files[0].year}), press);
  open.append(make('b', '', title), make('span', 'dim', note));
  return make('div', 'tile', open);
}

function shelf(name, tiles) {
  return tiles.length ? make('section', 'shelf', make('h2', '', name), make('div', 'tiles', ...tiles)) : '';
}

function drawHome() {
  const seen = new Set();  // one tile per film, also when there are two copies of it
  const movies = store.files.filter(file => file.kind === 'movie' && !file.extra).sort(byTitle)
    .filter(film => !seen.has(film.title + film.year) && seen.add(film.title + film.year));
  const shows = new Map();
  for (const file of store.files.filter(each => each.kind === 'tv' && !each.extra)) shows.set(file.title, [...(shows.get(file.title) || []), file]);
  document.getElementById('content').replaceChildren(
    shelf('Tonight’s feature presentation', movies.map(film => tile(film.title, [film], 'movie', () => (location.hash = playAddress(film)), film.seen ? 'Watched' : film.year))),
    shelf('Just one more episode', [...shows].sort(([a], [b]) => a.localeCompare(b)).map(([title, episodes]) =>
      tile(title, episodes, 'tv', () => (location.hash = '#show/' + encodeURIComponent(title)), `${episodes.length} episodes`))));
  if (!movies.length && !shows.size) document.getElementById('content').append(make('p', 'dim', 'Nothing to watch yet. The popcorn can wait.'));
  document.getElementById('content').append(sendCard());
}

/** Found something on the phone? Its magnet link goes to the Mac, which downloads it. */
function sendCard() {
  const field = make('input', 'field');
  Object.assign(field, {type: 'url', placeholder: 'Paste a magnet link', autocomplete: 'off', spellcheck: false});
  field.setAttribute('aria-label', 'Magnet link');
  const said = make('p', 'dim', 'Found something on your phone? Send it home, and the Mac downloads it.');
  const go = button('main', 'Send', async () => {
    go.disabled = true;
    try {
      await send('send', {url: field.value});
      field.value = '';
      said.textContent = 'Sent. The Mac is on it.';
    } catch (error) {
      said.textContent = error.message;
    }
    go.disabled = false;
  });
  return make('section', 'shelf', make('h2', '', 'Phone home'), make('div', 'card send', field, go), said);
}

function drawShow(title) {
  const episodes = store.files.filter(file => file.kind === 'tv' && file.title === title && !file.extra).sort(order);
  const back = button('back', icon('back'), () => history.back());
  back.append('Back');
  const next = episodes.find(file => !file.seen) || episodes[0];
  const rows = episodes.map(file => {
    const row = button('episode-button', make('span', 'name', `Season ${file.season}, Episode ${file.episode}`),
      make('span', 'dim', file.seen ? 'Watched' : ''), () => (location.hash = playAddress(file)));
    return row;
  });
  const play = button('main with-icon', icon('play'), () => (location.hash = playAddress(next)));
  play.append(next.seen ? 'Play again' : `Play Season ${next.season}, Episode ${next.episode}`);
  document.getElementById('content').replaceChildren(back,
    make('section', 'card hero', cover('poster', title, episodes, {kind: 'tv', title}), make('div', 'grow', make('h1', '', title),
      make('p', 'dim', `${episodes.length} episodes`), make('div', 'actions', play))),
    make('section', 'card', make('div', 'episodes', ...rows)));
}

async function open() {
  const [name, id] = location.hash.slice(1).split('/');
  if (name === 'play' && id) return showPlayer(decodeURIComponent(id));
  closePlayer();
  const {files} = await getFiles();
  store.files = files;
  if (name === 'show' && id) drawShow(decodeURIComponent(id));
  else drawHome();
}

store.status = {player: true, subtitles: {languages: []}};
fetch('api/status').then(answer => answer.json()).then(status => Object.assign(store.status, status)).catch(() => {});
addEventListener('hashchange', open);
open();
