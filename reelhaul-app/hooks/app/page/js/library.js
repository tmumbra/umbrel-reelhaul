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
let openBox = '';         // the id of the movie or show in the open window
const unfolded = new Map();  // section of the open window -> whether the user opened or closed it
const sharpness = new Map();  // section of the open window -> the sharpness the user chose, such as 720
let drawnBox = '';           // what is in the open window now
let openFolder = [];      // the names of the open cloud folder and those around it
const tiles = new Map();  // id -> a tile that is used again, so pictures never load twice or flash
let drawn = '';           // what is on the shelves now

// ---------- what to show ----------
function matches(file) {
  const text = `${file.title} ${file.year} ${file.name} ${file.extra} ${file.path.join(' ')}`.toLowerCase();
  return (!filter.kind || filter.kind === 'folders' || file.kind === filter.kind)
    && !(filter.kind && filter.kind !== 'folders' && file.ask)  // nobody knows yet what it is
    && (filter.kind === 'folders' || !file.copy)
    && matchesCloud(file)
    && filter.words.every(word => text.includes(word));
}

/** Without a cloud chosen, a video that is both in a cloud and on the disk is shown once. */
const matchesCloud = file => (filter.cloud ? file.source === filter.cloud : !file.in_cloud);

const idOf = file => (file.ask ? 'ask:' + file.ask : `${file.kind}:${file.title}:${file.kind === 'movie' ? file.year : ''}`);

/** One entry for each movie and each show, with all its episodes, versions and extras. */
function entries(files) {
  const found = new Map();
  for (const file of files) {
    const id = idOf(file);
    if (!found.has(id)) {
      const kind = file.ask ? 'ask' : file.kind;
      found.set(id, {id, kind, title: file.title, year: file.year, size: 0, files: []});
    }
    found.get(id).files.push(file);
    found.get(id).size += file.size;
  }
  for (const entry of found.values()) entry.files.sort((a, b) => Boolean(a.extra) - Boolean(b.extra));  // extras last
  for (const entry of found.values()) {  // a show with a single episode needs no box around it
    if (entry.kind === 'tv' && entry.files.length === 1) entry.name = entry.files[0].extra || episodeTitle(entry.files[0]);
  }
  return [...found.values()].sort(ORDER[filter.order]);
}

function shelvesByKind() {
  const found = entries(store.files.filter(matches));
  if (filter.cloud === 'Local' && !filter.kind) {
    const arriving = filter.words.length ? [] : arrivingTiles();
    const settled = found.filter(entry => !entry.files.every(landing));  // it is shown once, while it lands
    return [{name: 'Local', tiles: [...arriving, ...settled.map(drawTile)]}];
  }
  return [['Not sure', 'ask'], ['Movies', 'movie'], ['TV shows', 'tv']]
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
    .map(file => ({id: file.key, kind: 'movie', title: file.extra || episodeTitle(file), year: file.year, size: file.size, files: [file]}));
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
  if (byId('show').open) drawBox();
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
  let id = entry.kind === 'folder' ? 'folder:' + [...openFolder, entry.name].join('/') : entry.id;
  if (filter.cloud === 'Local') id += ' at home';
  if (entry.kind === 'tv' && entry.name) id += ' ' + entry.name;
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
  } else if (entry.kind === 'ask' || entry.files.length > 1 || file.videos > 1) {
    if (picked) set('.mark', String(picked));  // the number stays while the mark fades away
    set('.details', describe(entry));
    set('.folder-name', entry.kind === 'ask' ? '' : readable(entry.size));
    tile.onclick = () => open(entry.id);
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
  const tile = make('button', 'tile', icon, make('b', '', entry.kind === 'tv' && entry.name || entry.title), make('span', 'dim details'),
    make('span', 'dim folder-name'));
  tile.dataset.tile = id;
  tile.title = entry.name ? entry.name : entry.year ? `${entry.title} (${entry.year})` : entry.title;
  return tile;
}

/** What is in one box: "8 episodes", "Movie and 16 extras" or "2 versions". */
function describe({kind, files}) {
  if (kind === 'ask') return 'Movie or show?';
  const main = files.filter(file => !file.extra);
  const extras = files.length - main.length;
  if (kind === 'tv' && main.length) return count(choices(main).reduce((sum, [file]) => sum + file.videos, 0), 'episode');
  if (!main.length) return count(extras, 'extra');
  return main.length > 1 ? count(main.length, 'version') : `Movie, ${count(extras, 'extra')}`;
}

// ---------- the window with everything of one movie or show ----------
function open(id) {
  openBox = id;
  unfolded.clear();
  sharpness.clear();
  drawnBox = '';
  drawBox();
  byId('show').scrollTop = 0;
  byId('show').showModal();
}

function drawBox() {
  const entry = entries(store.files.filter(file => matchesCloud(file) && !file.copy)).find(({id}) => id === openBox);
  if (!entry) return byId('show').close();  // it is gone, or it has an answer now
  // Without a change nothing is drawn again, so an open list of versions stays open.
  const wanted = JSON.stringify([entry.id, [...unfolded], [...sharpness], Boolean(store.emby?.connected),
    entry.files.map(file => [file.key, file.ready, file.have, file.copies, Boolean(file.play), store.picked.has(file.key)])]);
  if (wanted === drawnBox) return;
  drawnBox = wanted;
  const focused = document.activeElement?.id;
  byId('show-title').textContent = entry.title;
  byId('show-episodes').replaceChildren(...(entry.kind === 'ask' ? drawQuestion(entry) : drawSections(entry)));
  if (focused) byId(focused)?.focus();
}

/** The user says it once. Reelhaul remembers the answer. */
function drawQuestion({files}) {
  const said = make('p', 'bad');
  const button = (text, kind) => {
    const element = make('button', '', text);
    element.onclick = () => send('sort', {key: files[0].key, kind}).catch(error => { said.textContent = error.message; });
    return element;
  };
  const names = files.slice(0, 3).map(file => make('p', 'dim file-name', file.name));
  return [make('div', 'card', make('p', 'name', 'Is this a movie or a TV show?'), ...names,
    make('div', 'pair', button('Movie', 'movie'), button('TV show', 'tv')), said)];
}

function drawSections({kind, files}) {
  const main = files.filter(file => !file.extra).sort((a, b) => a.season - b.season || a.episode - b.episode);
  const extras = files.filter(file => file.extra)
    .sort((a, b) => a.season - b.season || a.extra.localeCompare(b.extra, undefined, {numeric: true}));
  const seasons = kind === 'tv' ? [...new Set(main.map(file => file.season))] : [];
  const sections = kind === 'tv'
    ? seasons.map(season => [season ? 'Season ' + season : 'Episodes', main.filter(file => file.season === season), 'episode'])
    : main.length ? [[main.length > 1 ? 'Versions' : 'Movie', main, 'video']] : [];
  if (extras.length) sections.push(['Extras', extras, 'extra']);
  const drawn = sections.map(([name, inside, word]) =>
    drawSection(name, inside, word, name === 'Extras' ? sections.length === 1 : seasons.length < 2));
  const whole = seasons.length > 1 && main.some(file => file.ready);
  const twice = files.find(file => file.copies > 1);
  if (twice) drawn.push(make('p', 'dim note', `${files.every(file => file.copies > 1) ? 'These are' : 'Some of these are'} on ${twice.source} twice.`));
  return whole ? [drawWhole(seasons.length, main), ...drawn] : drawn;
}

/** The whole show with one press. The extras stay a choice of their own. */
function drawWhole(seasons, files) {
  const text = make('p', 'name', `${count(seasons, 'season')}, ${count(choices(files).length, 'episode')}`);
  return make('div', 'season whole', text, selectAll('whole', files));
}

const lines = file => Number(file.name.match(/(2160|1080|720|480)p/i)?.[1]) || (/\b4k\b/i.test(file.name) ? 2160 : 0);
const sameVideo = file => (file.kind === 'tv' && (file.episode || file.extra)
  ? [file.title, file.season, file.episode, file.extra].join('/') : file.key);

const sectionOf = file => (file.extra ? 'Extras' : file.season ? 'Season ' + file.season : 'Episodes');

/** The videos, with the versions of one episode together. First the one to take: selected, chosen, or the sharpest. */
function choices(files) {
  const found = new Map();
  for (const file of files) found.set(sameVideo(file), [...found.get(sameVideo(file)) || [], file]);
  const wanted = file => store.picked.has(file.key) * 2 + (lines(file) === sharpness.get(sectionOf(file)));
  for (const group of found.values()) group.sort((a, b) => wanted(b) - wanted(a) || lines(b) - lines(a) || b.size - a.size);
  return [...found.values()];
}

/** Takes one version of each episode, never the same one twice. */
function selectAll(id, files) {
  const groups = choices(files.filter(file => file.ready));
  const isPicked = file => store.picked.has(file.key);
  const everything = groups.length > 0 && groups.every(group => group.some(isPicked));
  const button = make('button', '', everything ? 'Select none' : 'Select all');
  button.id = 'select-' + id;
  button.disabled = !groups.length;
  button.onclick = () => (everything ? pick(files.map(file => file.key), false)
    : pick(groups.filter(group => !group.some(isPicked)).map(([best]) => best.key), true));
  return button;
}

function drawSection(name, files, word, openFirst) {
  if (name === 'Movie') return make('div', 'list', episodeRow(files[0], false));  // one line needs no heading
  const isOpen = unfolded.get(name) ?? openFirst;
  const size = readable(choices(files).reduce((sum, [file]) => sum + file.size, 0));
  const number = choices(files).reduce((sum, [file]) => sum + file.videos, 0);
  const fold = make('button', 'fold', make('b', '', name), make('span', 'dim', [count(number, word), size].filter(Boolean).join(', ')));
  fold.id = 'fold-' + name;
  fold.setAttribute('aria-expanded', isOpen);
  fold.onclick = () => {
    unfolded.set(name, !isOpen);
    drawBox();
  };
  const atHome = files.every(file => file.source === 'Local');
  const mixed = new Set(files.map(file => file.source)).size > 1;
  const head = make('div', 'season', fold, ...(atHome ? [] : [selectAll(name, files)]));
  return make('section', '', head, ...(isOpen ? [...drawSharpness(name, files), make('div', 'list', ...choices(files).map(([file]) => episodeRow(file, mixed)))] : []));
}

function rowName(file) {
  if (file.extra) return file.extra;
  if (file.kind === 'movie') return file.title;
  const two = file.name.match(/e(\d{1,3})[ -]*e(\d{1,3})(?!\d)/i);  // one file with two episodes
  if (two) return `Episodes ${Number(two[1])} and ${Number(two[2])}`;
  return file.episode ? 'Episode ' + file.episode : count(file.videos, 'episode');
}

function episodeRow(file, mixed) {
  const box = make('input');
  box.type = 'checkbox';
  box.id = 'pick-' + file.key;
  box.checked = store.picked.has(file.key);
  box.disabled = !file.ready;
  box.onchange = () => pick([file.key], box.checked);
  const details = [mixed && file.source, file.extra && file.season && 'Season ' + file.season,
    file.source !== 'Local' && (file.have || !file.ready) && file.why].filter(Boolean).join(', ');
  const text = make('div', 'grow', make('p', 'name', rowName(file)), ...(details ? [make('p', 'dim', details)] : []));
  const size = make('span', 'dim', readable(file.size));
  if (file.source !== 'Local') return make('label', 'row', box, text, size);
  const row = make('button', 'row', text, size);
  row.disabled = !canPlay(file);
  row.onclick = () => play(file);
  return row;
}

/** One choice for the whole season, only if there is something to choose. */
function drawSharpness(name, files) {
  const groups = choices(files);
  const found = [...new Set(groups.filter(group => new Set(group.map(lines)).size > 1).flat().map(lines))].sort((a, b) => b - a);
  if (found.length < 2) return [];
  const now = sharpness.get(name) ?? found[0];
  const bar = make('div', 'bar sharpness');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Sharpness');
  for (const value of found) {
    const button = make('button', '', value ? value + 'p' : 'Other');
    button.id = `sharpness-${name}-${value}`;
    button.setAttribute('aria-pressed', value === now);
    button.onclick = () => {
      const picked = groups.filter(group => group.some(file => store.picked.has(file.key)));
      picked.flat().forEach(file => store.picked.delete(file.key));
      sharpness.set(name, value);
      pick(choices(picked.flat()).map(([file]) => file.key), true);  // what was selected stays selected, in the new version
    };
    bar.append(button);
  }
  return [bar];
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
