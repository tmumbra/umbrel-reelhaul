// The shelves of covers, and the window with the episodes of one show.
import {send} from './api.js';
import {all, byId, count, make, readable} from './dom.js';
import {folderShown, onChange, pick, store} from './store.js';
import {showError} from './tray.js';

const PAINTS = 7;  // .paint-0 to .paint-6 in style.css
const ORDER = {
  newest: () => 0,  // the app already sends the newest first
  title: (a, b) => a.title.localeCompare(b.title, undefined, {numeric: true}),
  size: (a, b) => b.size - a.size,
};
const filter = {kind: '', cloud: '', words: [], order: 'newest'};
let layout = localStorage.getItem('layout') === 'rows' ? 'rows' : 'grid';  // remembered on this device
let openShow = '';

// ---------- what to show ----------
function matches(file) {
  const text = `${file.title} ${file.year} ${file.name} ${file.parent}`.toLowerCase();
  return (!filter.kind || file.kind === filter.kind)
    && (!filter.cloud || file.source === filter.cloud)
    && filter.words.every(word => text.includes(word));
}

/** One entry for each movie, and one for each show with all its episodes. */
function entries(files) {
  const shows = new Map();
  const result = [];
  for (const file of files) {
    const known = file.kind === 'tv' && shows.get(file.title);
    if (known) {
      known.files.push(file);
      known.size += file.size;
      continue;
    }
    const entry = {kind: file.kind, title: file.title, year: file.year, size: file.size, files: [file]};
    if (file.kind === 'tv') shows.set(file.title, entry);
    result.push(entry);
  }
  return result.sort(ORDER[filter.order]);
}

function draw() {
  const found = entries(store.files.filter(matches));
  const shelves = [['Movies', 'movie'], ['TV shows', 'tv']]
    .map(([name, kind]) => [name, found.filter(entry => entry.kind === kind)])
    .filter(([, shelf]) => shelf.length)
    .map(([name, shelf]) => drawShelf(name, shelf));
  if (!shelves.length) {
    const text = store.files.length ? 'Nothing found. Try another word.' : 'No videos in your clouds yet.';
    shelves.push(make('p', 'empty', text));
  }
  const focused = document.activeElement?.dataset.tile;
  byId('shelves').replaceChildren(...shelves);
  if (focused) all('[data-tile]').find(tile => tile.dataset.tile === focused)?.focus();
  if (byId('show').open) drawShow();
}

// ---------- covers and rows ----------
function drawShelf(name, shelf) {
  const grid = make('div', layout);
  grid.append(...shelf.map(entry => (entry.kind === 'tv' ? showTile(entry) : movieTile(entry))));
  const section = make('section', 'shelf');
  section.append(make('h2', '', name + ' ', make('span', '', String(shelf.length))), grid);
  return section;
}

function tile(entry, look) {
  const button = layout === 'rows' ? rowButton(entry, look) : coverButton(entry, look);
  button.classList.toggle('picked', look.picked);
  button.dataset.tile = look.id;
  return button;
}

function rowButton(entry, {mark, note, details, folder}) {
  const title = make('span', 'row-title', make('b', '', entry.title), entry.year ? ' ' + entry.year : '');
  const text = make('span', 'grow', title, make('span', 'dim', [details, note].filter(Boolean).join(', ')));
  const circle = make('span', mark === null ? 'mark off' : 'mark', mark ?? '');
  return make('button', 'row-tile', circle, text, make('span', 'dim row-folder', folder));
}

function coverButton(entry, {mark, note, details}) {
  let paint = 0;
  for (const letter of entry.title) paint = (paint * 31 + letter.codePointAt(0)) % 9973;
  const longWord = /\S{9}/.test(entry.title) ? ' long-word' : '';  // smaller letters, so the word fits
  const cover = make('span', `cover paint-${paint % PAINTS}${longWord}`, make('b', '', entry.title));
  if (entry.year) cover.append(make('span', 'year', entry.year));
  if (note) cover.append(make('span', 'have', note));
  if (mark !== null) cover.append(make('span', 'mark', mark));
  return make('button', 'tile', cover, make('span', 'dim', details));
}

function movieTile(entry) {
  const [file] = entry.files;
  const picked = store.picked.has(file.key);
  const button = tile(entry, {
    id: file.key,
    picked,
    mark: file.ready ? (picked ? '✓' : '') : null,
    note: file.ready ? (file.have ? 'On disk' : '') : file.why,
    details: [file.source, readable(file.size)].filter(Boolean).join(', '),
    folder: file.ready ? folderShown(file) : '',
  });
  button.disabled = !file.ready;
  button.setAttribute('aria-pressed', picked);
  button.onclick = () => pick([file.key], !picked);
  return button;
}

function showTile(entry) {
  const picked = entry.files.filter(file => store.picked.has(file.key));
  const videos = entry.files.reduce((sum, file) => sum + file.videos, 0);
  const button = tile(entry, {
    id: 'show:' + entry.title,
    picked: picked.length > 0,
    mark: picked.length ? String(picked.length) : '›',
    note: '',
    details: [count(videos, 'episode'), readable(entry.size)].filter(Boolean).join(', '),
    folder: 'TV/' + entry.title,
  });
  button.onclick = () => {
    openShow = entry.title;
    drawShow();
    byId('show').showModal();
  };
  return button;
}

// ---------- the episodes of one show ----------
function drawShow() {
  const files = store.files.filter(file => file.kind === 'tv' && file.title === openShow)
    .sort((a, b) => a.season - b.season || a.episode - b.episode);
  const seasons = [...new Set(files.map(file => file.season))];
  const focused = document.activeElement?.id;
  byId('show-title').textContent = openShow;
  byId('show-episodes').replaceChildren(
    ...seasons.map(season => drawSeason(season, files.filter(file => file.season === season))));
  if (focused) byId(focused)?.focus();
}

function drawSeason(season, files) {
  const keys = files.filter(file => file.ready).map(file => file.key);
  const everything = keys.length > 0 && keys.every(key => store.picked.has(key));
  const button = make('button', '', everything ? 'Select none' : 'Select all');
  button.id = 'season-' + season;
  button.disabled = !keys.length;
  button.onclick = () => pick(keys, !everything);
  const list = make('div', 'list');
  list.append(...files.map(episodeRow));
  const section = make('section');
  section.append(make('div', 'season', make('h3', '', season ? 'Season ' + season : 'Episodes'), button), list);
  return section;
}

function episodeRow(file) {
  const box = make('input');
  box.type = 'checkbox';
  box.id = 'pick-' + file.key;
  box.checked = store.picked.has(file.key);
  box.disabled = !file.ready;
  box.onchange = () => pick([file.key], box.checked);
  const name = file.episode ? 'Episode ' + file.episode : count(file.videos, 'episode');
  const details = [file.source, readable(file.size), (file.have || !file.ready) && file.why].filter(Boolean).join(', ');
  const text = make('div', 'grow', make('p', 'name', name), make('p', 'dim', details));
  return make('label', 'row', box, text);
}

// ---------- controls ----------
export async function refresh() {
  const button = byId('refresh');
  button.disabled = true;
  button.textContent = 'Looking…';
  try {
    await send('refresh');
  } catch (error) {
    showError(error.message);
  }
  button.disabled = false;
  button.textContent = 'Refresh';
}

function setLayout(name) {
  layout = name;
  localStorage.setItem('layout', name);
  all('[data-layout]').forEach(button => button.setAttribute('aria-pressed', button.dataset.layout === name));
  draw();
}

export function startLibrary() {
  all('[data-layout]').forEach(button => { button.onclick = () => setLayout(button.dataset.layout); });
  setLayout(layout);
  onChange(draw);
  byId('refresh').onclick = refresh;
  byId('search').oninput = event => {
    filter.words = event.target.value.toLowerCase().split(/\s+/).filter(Boolean);
    draw();
  };
  byId('cloud').onchange = event => {
    filter.cloud = event.target.value;
    draw();
  };
  byId('sort').onchange = event => {
    filter.order = event.target.value;
    draw();
  };
  for (const tab of all('[data-kind]')) {
    tab.onclick = () => {
      filter.kind = tab.dataset.kind;
      all('[data-kind]').forEach(other => other.setAttribute('aria-pressed', other === tab));
      draw();
    };
  }
}
