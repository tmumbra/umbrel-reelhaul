// The shelves of videos, and the window with the episodes of one show.
import {send} from './api.js';
import {all, byId, count, make, readable, smoothly} from './dom.js';
import {arrivingTiles, landing} from './local.js';
import {openSettings} from './settings.js';
import {cover} from './pictures.js';
import {folderShown, onChange, pick, store} from './store.js';

const EMBY_PORT = 8103;  // where Umbrel opens its Emby app
const KINDS = {'': 'videos', movie: 'movies', tv: 'TV shows', folders: 'folders'};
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
    && matchesCloud(file)
    && filter.words.every(word => text.includes(word));
}

/** Without a cloud chosen, a video that is both in a cloud and on the disk is shown once. */
const matchesCloud = file => (filter.cloud ? file.source === filter.cloud : !file.in_cloud);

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
  if (filter.cloud === 'Local' && !filter.kind) {
    const arriving = filter.words.length ? [] : arrivingTiles();
    const settled = found.filter(entry => !entry.files.every(landing));  // it is shown once, while it lands
    return [{name: 'Local', tiles: [...arriving, ...settled.map(drawTile)]}];
  }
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
    const name = file.path[depth];
    if (!folders.has(name)) folders.set(name, {kind: 'folder', title: file.path_names[depth], name, size: 0, files: []});
    folders.get(name).files.push(file);
    folders.get(name).size += file.size;
  }
  const videos = files.filter(file => file.path.length === depth)
    .map(file => ({kind: 'movie', title: episodeTitle(file), year: file.year, size: file.size, files: [file]}));
  const tiles = [...[...folders.values()].sort(ORDER[filter.order]), ...videos.sort(ORDER[filter.order])].map(drawTile);
  const name = depth ? store.files.find(isInside(openFolder)).path_names[depth - 1] : 'Folders';
  return {name, tiles, files, inFolder: depth > 0};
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

export const redraw = () => draw();

function draw() {
  byId('magnet-form').hidden = filter.cloud !== 'Local';
  const shelves = (filter.kind === 'folders' ? [shelfOfFolder()] : shelvesByKind())
    .filter(shelf => shelf.tiles.length || shelf.inFolder);
  // Selecting something only changes its tile. Everything else stays untouched, so nothing can move.
  const ids = shelves.map(shelf => shelf.tiles.map(tile => tile.dataset.tile));
  const nothing = whyNothing();
  const wanted = JSON.stringify([layout, nothing, openFolder, ids]);
  if (wanted !== drawn) {
    drawn = wanted;
    byId('shelves').replaceChildren(...shelves.length ? shelves.map(drawShelf) : [make('p', 'empty', nothing)]);
  }
  if (shelves[0]?.inFolder) drawSelectAll(shelves[0].files);
  if (byId('show').open) drawShow();
}

function whyNothing() {
  if (filter.words.length) return 'Nothing found. Try another word.';
  if (filter.cloud === 'Local') return `No ${KINDS[filter.kind]} on your disk yet.`;
  return `No ${KINDS[filter.kind]} ${filter.cloud ? 'on ' + filter.cloud : 'in your clouds'} yet.`;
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
  let id = {tv: 'show:' + entry.title, folder: 'folder:' + [...openFolder, entry.name].join('/')}[entry.kind]
    || entry.files[0].key;
  if (entry.kind === 'tv') id += filter.cloud === 'Local' ? ' at home' : '';
  const pictured = entry.files.some(each => each.picture);
  if (!tiles.has(id) || (pictured && !tiles.get(id).dataset.pictured)) {
    tiles.set(id, makeTile(id, entry));
    if (pictured) tiles.get(id).dataset.pictured = 'yes';
    drawn = '';  // show the new tile
  }
  const tile = tiles.get(id);
  const [file] = entry.files;
  const picked = entry.files.filter(each => store.picked.has(each.key)).length;
  const set = (part, text) => {
    const element = tile.querySelector(part);
    if (element.textContent !== text) element.textContent = text;
  };
  tile.classList.toggle('picked', picked > 0);
  if (entry.kind === 'folder') {
    const path = [...openFolder, entry.name];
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
    const atHome = file.source === 'Local';
    tile.classList.toggle('at-home', atHome);
    set('.details', atHome ? readable(file.size) : (file.ready ? file.have && 'On disk' : file.why) || readable(file.size));
    set('.folder-name', atHome ? file.to : file.ready ? folderShown(file) : '');
    tile.disabled = !file.ready && !(atHome && canPlay(file));
    if (atHome) {
      tile.onclick = () => play(file);
    } else {
      tile.setAttribute('aria-pressed', picked > 0);
      tile.onclick = () => pick([file.key], !picked);
    }
  }
  return tile;
}

function makeTile(id, entry) {
  const icon = entry.kind === 'folder' ? make('span', 'icon holder') : cover('icon', entry.title, entry.files);
  if (entry.kind === 'folder') {
    // Each of the four small pictures has its own videos to choose from.
    const minis = entry.files.slice(0, 4).map((file, place) =>
      cover('mini', file.title, entry.files.filter((each, i) => i % 4 === place)));
    icon.append(make('span', 'minis', ...minis));
  }
  icon.append(make('span', 'mark'));
  const tile = make('button', 'tile', icon, make('b', '', entry.title), make('span', 'dim details'),
    make('span', 'dim folder-name'));
  tile.dataset.tile = id;
  tile.title = entry.name ? entry.name : entry.year ? `${entry.title} (${entry.year})` : entry.title;
  return tile;
}

// ---------- the episodes of one show ----------
function drawShow() {
  const files = store.files.filter(file => file.kind === 'tv' && file.title === openShow && matchesCloud(file))
    .sort((a, b) => a.season - b.season || a.episode - b.episode);
  const seasons = [...new Set(files.map(file => file.season))];
  const focused = document.activeElement?.id;
  byId('show-title').textContent = openShow;
  byId('show-episodes').replaceChildren(
    ...seasons.map(season => drawSeason(season, files.filter(file => file.season === season))));
  if (focused) byId(focused)?.focus();
}

function drawSeason(season, files) {
  const atHome = files.every(file => file.source === 'Local');
  const keys = files.filter(file => file.ready).map(file => file.key);
  const everything = keys.length > 0 && keys.every(key => store.picked.has(key));
  const button = make('button', '', everything ? 'Select none' : 'Select all');
  button.id = 'season-' + season;
  button.disabled = !keys.length;
  button.onclick = () => pick(keys, !everything);
  const list = make('div', 'list');
  list.append(...files.map(episodeRow));
  const section = make('section');
  section.append(make('div', 'season', make('h3', '', season ? 'Season ' + season : 'Episodes'), ...(atHome ? [] : [button])), list);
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
  const details = [file.source, readable(file.size), file.source !== 'Local' && (file.have || !file.ready) && file.why].filter(Boolean).join(', ');
  const text = make('div', 'grow', make('p', 'name', name), make('p', 'dim', details));
  if (file.source !== 'Local') return make('label', 'row', box, text);
  const row = make('button', 'row', text);
  row.disabled = !canPlay(file);
  row.onclick = () => play(file);
  return row;
}

// ---------- playing what is at home ----------
/** Emby plays it. Without Emby, a press leads to connecting it. A new video waits until Emby has found it. */
const canPlay = file => Boolean(file.play) || !store.emby?.connected;

function play(file) {
  if (!file.play) return openSettings('emby');
  const {id, server} = file.play;
  window.open(`${embyAddress()}/web/index.html#!/item?id=${id}&serverId=${server}`, '_blank', 'noopener');
}

/** The app reaches Emby inside the Umbrel. This browser needs the address from outside. */
function embyAddress() {
  const {protocol, hostname, origin} = new URL(store.emby.url);
  const inside = !hostname.includes('.');
  return inside ? `${protocol}//${location.hostname}:${EMBY_PORT}` : origin;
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
