// The shelves of videos, and the window with the episodes of one show.
import {send} from './api.js';
import {all, byId, count, make, readable, smoothly} from './dom.js';
import {folderShown, onChange, pick, store} from './store.js';

const PAINTS = 7;  // .paint-0 to .paint-6 in style.css
const ORDER = {
  newest: () => 0,  // the app already sends the newest first
  title: (a, b) => a.title.localeCompare(b.title, undefined, {numeric: true}),
  size: (a, b) => b.size - a.size,
};
const filter = {kind: '', cloud: '', words: [], order: 'newest'};
let layout = localStorage.getItem('layout') === 'rows' ? 'rows' : 'grid';  // remembered on this device
let openShow = '';
let openFolder = [];      // the names of the open cloud folder and those around it
const tiles = new Map();  // id -> a tile that is used again, so pictures never load twice or flash
let drawn = '';           // what is on the shelves now

// ---------- what to show ----------
function matches(file) {
  const text = `${file.title} ${file.year} ${file.name} ${file.path.join(' ')}`.toLowerCase();
  return (!filter.kind || filter.kind === 'folders' || file.kind === filter.kind)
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

function shelvesByKind() {
  const found = entries(store.files.filter(matches));
  return [['Movies', 'movie'], ['TV shows', 'tv']]
    .map(([name, kind]) => ({name, tiles: found.filter(entry => entry.kind === kind).map(drawTile)}));
}

const isInside = folder => file => folder.every((name, depth) => file.path[depth] === name);

/** What the open cloud folder holds: first its folders, then its own videos. */
function shelfOfFolder() {
  while (openFolder.length && !store.files.some(isInside(openFolder))) openFolder.pop();  // it is gone
  const depth = openFolder.length;
  const files = store.files.filter(matches).filter(isInside(openFolder));
  const folders = new Map();
  for (const file of files.filter(each => each.path.length > depth)) {
    const title = file.path[depth];
    if (!folders.has(title)) folders.set(title, {kind: 'folder', title, size: 0, files: []});
    folders.get(title).files.push(file);
    folders.get(title).size += file.size;
  }
  const videos = files.filter(file => file.path.length === depth)
    .map(file => ({kind: 'movie', title: episodeTitle(file), year: file.year, size: file.size, files: [file]}));
  const tiles = [...[...folders.values()].sort(ORDER[filter.order]), ...videos.sort(ORDER[filter.order])].map(drawTile);
  return {name: openFolder.at(-1) || 'Folders', tiles, files, inFolder: depth > 0};
}

function episodeTitle({title, season, episode}) {
  const two = number => String(number).padStart(2, '0');
  return title + (season ? ` S${two(season)}` : '') + (episode ? `E${two(episode)}` : '');
}

function goToFolder(path) {
  smoothly(() => {
    openFolder = path;
    draw();
    scrollTo(0, 0);
    byId('folder-back')?.focus();
  });
}

function draw() {
  const shelves = (filter.kind === 'folders' ? [shelfOfFolder()] : shelvesByKind())
    .filter(shelf => shelf.tiles.length || shelf.inFolder);
  // Selecting something only changes its tile. Everything else stays untouched, so nothing can move.
  const ids = shelves.map(shelf => shelf.tiles.map(tile => tile.dataset.tile));
  const wanted = JSON.stringify([layout, store.files.length > 0, openFolder, ids]);
  if (wanted !== drawn) {
    drawn = wanted;
    const nothing = store.files.length ? 'Nothing found. Try another word.' : 'No videos in your clouds yet.';
    byId('shelves').replaceChildren(...shelves.length ? shelves.map(drawShelf) : [make('p', 'empty', nothing)]);
  }
  if (shelves[0]?.inFolder) drawSelectAll(shelves[0].files);
  if (byId('show').open) drawShow();
}

function drawShelf(shelf) {
  const title = make('h2', '', shelf.name + ' ', make('span', '', String(shelf.tiles.length)));
  const head = make('div', 'shelf-head', title);
  if (shelf.inFolder) {
    const back = make('button', '', 'Back');
    back.id = 'folder-back';
    back.onclick = () => goToFolder(openFolder.slice(0, -1));
    const select = make('button');
    select.id = 'folder-select';
    head.prepend(back);
    head.append(select);
  }
  return make('section', 'shelf', head, make('div', layout, ...shelf.tiles));
}

/** Everything in the open folder, with the folders inside it. */
function drawSelectAll(files) {
  const keys = files.filter(file => file.ready).map(file => file.key);
  const everything = keys.length > 0 && keys.every(key => store.picked.has(key));
  const button = byId('folder-select');
  button.textContent = everything ? 'Select none' : 'Select all';
  button.disabled = !keys.length;
  button.onclick = () => pick(keys, !everything);
}

// ---------- one movie, show or folder ----------
function drawTile(entry) {
  const id = {tv: 'show:' + entry.title, folder: 'folder:' + [...openFolder, entry.title].join('/')}[entry.kind]
    || entry.files[0].key;
  if (!tiles.has(id)) tiles.set(id, makeTile(id, entry));
  const tile = tiles.get(id);
  const [file] = entry.files;
  const picked = entry.files.filter(each => store.picked.has(each.key)).length;
  const set = (part, text) => {
    const element = tile.querySelector(part);
    if (element.textContent !== text) element.textContent = text;
  };
  tile.classList.toggle('picked', picked > 0);
  if (entry.kind === 'folder') {
    const path = [...openFolder, entry.title];
    if (picked) set('.mark', String(picked));
    set('.details', count(entry.files.reduce((sum, each) => sum + each.videos, 0), 'video'));
    set('.folder-name', readable(entry.size));
    tile.onclick = () => goToFolder(path);
  } else if (entry.kind === 'tv') {
    if (picked) set('.mark', String(picked));  // the number stays while the mark fades away
    set('.details', count(entry.files.reduce((sum, each) => sum + each.videos, 0), 'episode'));
    set('.folder-name', 'TV/' + entry.title);
    tile.onclick = () => {
      openShow = entry.title;
      drawShow();
      byId('show').showModal();
    };
  } else {
    set('.mark', '✓');
    set('.details', (file.ready ? file.have && 'On disk' : file.why) || readable(file.size));
    set('.folder-name', file.ready ? folderShown(file) : '');
    tile.disabled = !file.ready;
    tile.setAttribute('aria-pressed', picked > 0);
    tile.onclick = () => pick([file.key], !picked);
  }
  return tile;
}

function makeTile(id, entry) {
  const icon = entry.kind === 'folder' ? make('span', 'icon holder') : cover('icon', entry.title, entry.files);
  if (entry.kind === 'folder') {
    icon.append(make('span', 'minis', ...entry.files.slice(0, 4).map(file => cover('mini', file.title, [file]))));
  }
  icon.append(make('span', 'mark'));
  const tile = make('button', 'tile', icon, make('b', '', entry.title), make('span', 'dim details'),
    make('span', 'dim folder-name'));
  tile.dataset.tile = id;
  tile.title = entry.year ? `${entry.title} (${entry.year})` : entry.title;
  return tile;
}

/** The first letter of the title, with a picture over it if the cloud has one. */
function cover(className, title, files) {
  let paint = 0;
  for (const letter of title) paint = (paint * 31 + letter.codePointAt(0)) % 9973;
  const [first] = title.replace(/^(the|an?) (?=\S)/i, '');
  const element = make('span', `${className} paint-${paint % PAINTS}`, make('span', 'letter', first.toUpperCase()));
  const pictured = files.find(file => file.picture);
  if (pictured) element.append(picture(pictured.key));
  return element;
}

function picture(key) {
  const image = make('img');
  image.alt = '';
  image.loading = 'lazy';
  image.onload = () => image.classList.add('loaded');
  image.onerror = () => image.remove();  // the letter behind it stays
  image.src = 'api/picture?key=' + encodeURIComponent(key);
  return image;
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
  document.body.classList.add('refreshing');
  await send('refresh').catch(() => {});  // the next status check shows what is wrong
  document.body.classList.remove('refreshing');
}

function setLayout(name) {
  layout = name;
  localStorage.setItem('layout', name);
  const button = byId('layout');
  button.dataset.now = name;
  button.title = name === 'grid' ? 'Show as a list' : 'Show as icons';
  button.setAttribute('aria-label', button.title);
  draw();
}

function search(words) {
  filter.words = words.toLowerCase().split(/\s+/).filter(Boolean);
  draw();
}

/** The search box takes the place of the clouds while it is open. */
function toggleSearch() {
  const box = byId('search');
  const open = box.hidden;
  box.hidden = !open;
  document.body.classList.toggle('searching', open);
  byId('open-search').setAttribute('aria-expanded', open);
  box.value = '';
  search('');
  if (open) box.focus();
}

/** Buttons of which one is chosen. `name` is their data attribute. */
function choice(name, choose) {
  const buttons = all(`[data-${name}]`);
  for (const button of buttons) {
    button.onclick = () => {
      buttons.forEach(other => other.setAttribute('aria-pressed', other === button));
      choose(button.dataset[name]);
      smoothly(draw);
    };
  }
}

export function startLibrary() {
  byId('layout').onclick = () => smoothly(() => setLayout(layout === 'grid' ? 'rows' : 'grid'));
  setLayout(layout);
  onChange(draw);
  byId('open-search').onclick = toggleSearch;
  byId('search').oninput = event => search(event.target.value);
  byId('search').onkeydown = event => {
    if (event.key === 'Escape') toggleSearch();
  };
  choice('cloud', cloud => {
    filter.cloud = cloud;
    openFolder = [];
  });
  choice('kind', kind => {
    filter.kind = kind;
    openFolder = [];
  });
  choice('sort', order => {
    filter.order = order;
    byId('menu').hidePopover();
  });
}
