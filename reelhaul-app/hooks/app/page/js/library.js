// The titles of one place: a shelf of the library, a cloud, or what a search found. And one title from the inside.
import {send} from './api.js';
import {icon} from './art.js';
import {all, button, byId, checkbox, count, enter, make, readable, segmented} from './dom.js';
import {searchOnline} from './download.js';
import {lookFor, missingCard, missingIn} from './missing.js';
import {attempt, confirmDelete, notice} from './notice.js';
import {cover} from './pictures.js';
import {CLOUDS, entries, HERE, here, KINDS, lines, onServer, reload, store, videosIn, withCopies, worthDownloading} from './store.js';
import {canPlay, playAddress, playButton} from './player.js';
import {turnOn} from './turnon.js';

/** The one search field. It belongs to the page it searches, under its title. */
export const field = byId('search');
field.remove();
field.hidden = false;

let view = localStorage.getItem('layout') === 'rows' ? 'rows' : 'grid';  // remembered on this device
let place = null;   // {title, find, service}: what this page shows
let only = 'all';   // the chosen filter
let words = '';     // what is typed in the search field
let inside = '';    // the id of the open title
const tiles = new Map();  // id -> a tile that is used again, so pictures never load twice or flash

const where = source => (source === HERE ? `On ${here()}` : source);  // a line of its own, so it starts with a capital
const pickedIn = files => files.filter(file => store.picked.has(file.key));
const opens = entry => entry.files.length > 1 || ((entry.kind === 'tv' || entry.kind === 'music') && entry.files[0].videos === 1);

function sizeOf({kind, files, size}) {
  const episodes = files.filter(file => !file.extra);
  if (kind === 'movie' || (kind === 'other' && files.length === 1)) return readable(size);
  if (kind === 'tv' && !episodes.length) return count(videosIn(files), 'extra');
  return count(videosIn(kind === 'tv' ? episodes : files), KINDS[kind].unit);
}

// ---------- the filters of a shelf ----------
/** name -> [label, which files count, what an empty list says] */
const FILTERS = {
  all: ['All', () => true],
  missing: ['Missing', null, 'No missing episodes'],
  worse: ['Duplicates', file => file.worse, 'No duplicates'],
  watched: ['Watched', file => file.watched?.length, 'Nothing watched yet'],
  low: ['Low quality', file => file.low, 'Nothing below your preferred quality'],
};

/** In a filter an entry holds only the files that fit, so "Delete" never touches another one. */
const filtered = list => filteredBy(only, list);

function filteredBy(name, list) {
  if (name === 'all') return list;
  if (name === 'missing') return list.filter(missingIn);
  return list.map(entry => {
    const files = entry.files.filter(FILTERS[name][1]);
    return {...entry, files, size: files.reduce((sum, file) => sum + file.size, 0)};
  }).filter(entry => entry.files.length);
}

// ---------- the places ----------
export function showShelf(kind) {
  show({title: KINDS[kind].name, kind, find: () => onServer(kind), empty: `No ${KINDS[kind].name.toLowerCase()} on ${here()}`,
    filters: Object.keys(FILTERS).filter(name => kind === 'tv' || (kind === 'movie' && name !== 'missing'))});
}

export function showCloud(service) {
  const cloud = CLOUDS[service];
  const connected = store.status.services[service].set;
  show({title: cloud, service, find: () => entries(file => file.source === cloud),
    empty: connected ? `No media on ${cloud}` : `${cloud} is not connected`});
}

function show(next) {
  if (place?.title !== next.title) {
    store.picked.clear();
    words = '';
    only = 'all';
  }
  place = next;
  field.value = words;
  field.placeholder = `Search ${/^(put|off)/i.test(next.title) ? next.title : next.title.replace(/^([MO])/, letter => letter.toLowerCase())}`;
  field.setAttribute('aria-label', field.placeholder);
  inside = '';
  drawPlace();
}

function drawPlace() {
  const layout = segmented('Layout', [['grid', icon('grid'), 'Grid'], ['rows', icon('list'), 'List']], view, name => {
    view = name;
    localStorage.setItem('layout', name);
    drawItems();
  });
  layout.classList.add('small');
  const number = make('p', 'dim');
  number.id = 'number';
  const actions = make('div', 'actions');
  actions.id = 'actions';
  const items = make('div');
  items.id = 'items';
  // Only the filters that hold something, with how much they hold.
  const sizeOf = name => (name === 'missing' ? place.find().filter(missingIn).length : name === 'all' ? 0 : filteredBy(name, place.find()).length);
  const shown = (place.filters || []).filter(name => name === 'all' || name === only || sizeOf(name) > 0);
  const filters = shown.length > 1 ? [segmented('Filter', shown.map(name => [name, name === 'all' ? FILTERS[name][0] : `${FILTERS[name][0]} ${sizeOf(name)}`]), only, name => {
    only = name;
    store.picked.clear();
    drawItems();
  })] : [];
  filters.forEach(bar => bar.classList.add('filters'));
  byId('content').replaceChildren(make('div', 'head beside', make('div', '', make('h1', '', place.title), number), actions, layout),
    make('div', 'tools', make('label', 'find', icon('search'), field), ...filters), items);
  drawItems();
}

function drawItems() {
  const found = matching(filtered(place.find()));
  byId('number').textContent = only === 'missing' ? `${count(found.reduce((sum, entry) => sum + missingIn(entry), 0), 'episode')} missing` : count(found.length, {movie: 'movie', tv: 'show', music: 'album'}[place.kind] || 'item');
  const items = byId('items');
  if (!found.length) {
    const text = words.trim();
    const nothing = make('p', 'dim nothing', text ? `“${text}” is not in ${place.title}` : FILTERS[only][2] || place.empty);
    const service = place.service && !store.status.services[place.service].set;
    items.replaceChildren(make('div', 'empty', nothing, ...(service ? [link('Connect', '#settings')] : text && only === 'all' ? [button('main', 'Search online', () => searchOnline(text))] : [])));
  } else if (only === 'missing') {
    const list = items.querySelector('.gaps') || make('div', 'gaps');
    replace(list, found.map(entry => missingCard(entry)));
    if (list.parentNode !== items) items.replaceChildren(list);
  } else if (view === 'grid') {
    const grid = items.querySelector('.posters') || make('div', 'posters');
    replace(grid, found.map(drawTile));
    if (grid.parentNode !== items) items.replaceChildren(grid);
  } else {
    items.replaceChildren(make('div', 'card table', make('div', 'table-head dim', ...['', '', 'Name', 'Type', 'Size'].map(name => make('span', '', name))),
      ...found.map(drawRow)));
  }
  const missing = only === 'missing';
  byId('content').querySelector('.head .bar').classList.toggle('away', missing);
  if (missing) return byId('actions').replaceChildren();
  if (only !== 'all' && found.length && !store.picked.size) {
    return byId('actions').replaceChildren(button('', 'Select all', () => {
      found.forEach(entry => pick(entry.files, true));
      drawItems();
    }));
  }
  drawActions(byId('actions'), found.flatMap(entry => pickedIn(entry.files)), found.filter(entry => pickedIn(entry.files).length).length, 'item');
}

const plain = text => text.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N} ]/gu, '');

/** Titles with every typed word. Only if there are none, file names count too. "spiderman" finds "Spider-Man". */
function matching(list) {
  const wanted = plain(words).split(' ').filter(Boolean);
  const having = texts => list.filter(entry => {
    const text = texts(entry).join(' ');
    const all = `${plain(text)} ${plain(text).replaceAll(' ', '')} ${plain(text.replace(/[._-]/g, ' '))}`;
    return wanted.every(word => all.includes(word));
  });
  const titled = having(({title, year}) => [title, year]);
  return titled.length ? titled : having(({title, files}) => [title, ...files.map(file => file.name)]);
}

export function searchHere(text) {
  words = text;
  drawItems();
}

function replace(parent, children) {
  const same = children.length === parent.children.length && children.every((child, i) => child === parent.children[i]);
  if (!same) parent.replaceChildren(...children);
}

function link(text, address) {
  const element = make('a', 'button main', text);
  element.href = address;
  return element;
}

// ---------- one title in the list ----------
/** What matters in the chosen filter. */
function noteOn(entry) {
  if (only === 'worse') return [entry.files.length === 1 ? '1 copy' : `${entry.files.length} copies`, readable(entry.size)].join(', ');
  if (only === 'low') return [...new Set(entry.files.map(file => file.quality))].join(', ');
  return sizeOf(entry);
}

const openAddress = entry => '#open/' + encodeURIComponent(entry.id);

function pick(files, on) {
  files.forEach(file => (on ? store.picked.add(file.key) : store.picked.delete(file.key)));
}

function press(entry) {
  if (opens(entry)) location.hash = openAddress(entry);
  else flip(entry);
}

function flip(entry) {
  pick(entry.files, !pickedIn(entry.files).length);
  drawItems();
}

function mark(entry) {
  const picked = pickedIn(entry.files).length;
  const box = checkbox('Select ' + entry.title, picked > 0, () => flip(entry));
  box.indeterminate = picked > 0 && picked < entry.files.length;
  return box;
}

function drawTile(entry) {
  const pictured = entry.files.some(file => file.picture);
  let tile = tiles.get(entry.id);
  if (!tile || (pictured && !tile.dataset.pictured)) {
    const open = button('title', cover('poster', entry.title, entry.files, entry));
    open.append(make('b', '', entry.title), make('span', 'dim'));
    open.title = entry.year ? `${entry.title} (${entry.year})` : entry.title;
    tile = make('div', 'tile', make('span', 'holder'), open);
    if (pictured) tile.dataset.pictured = 'yes';
    tiles.set(entry.id, tile);
  }
  const focused = tile.contains(document.activeElement) && document.activeElement.type === 'checkbox';
  const box = mark(entry);
  tile.firstChild.replaceChildren(box);
  if (focused) box.focus();
  tile.classList.toggle('picked', pickedIn(entry.files).length > 0);
  tile.querySelector('.title .dim').textContent = noteOn(entry);
  tile.querySelector('.title').onclick = () => press(entry);
  const film = alone(entry);
  tile.querySelector(':scope > .play')?.remove();
  if (film) tile.append(playButton(film));
  return tile;
}

/** A movie that is one video on this Mac: it can be played from its poster. */
function alone(entry) {
  const main = entry.files.filter(file => !file.extra);
  return entry.kind === 'movie' && main.length === 1 && canPlay(main[0]) ? main[0] : null;
}

function drawRow(entry) {
  const open = button('title', cover('mini', entry.title, entry.files), () => press(entry));
  open.append(make('b', '', entry.title), make('span', 'dim', KINDS[entry.kind].one),
    make('span', 'dim', noteOn(entry)));
  return make('div', pickedIn(entry.files).length ? 'table-row picked' : 'table-row', mark(entry), open);
}

// ---------- download and delete ----------
function drawActions(box, files, number, unit, everything = '') {
  const cloud = files.filter(file => file.source !== HERE);
  const size = readable(files.reduce((sum, file) => sum + file.size, 0));
  const label = everything || [count(number, unit), size].filter(Boolean).join(', ');
  const buttons = [];
  if (cloud.length && cloud.length === files.length && cloud.some(file => file.ready)) {
    buttons.push(button('main', 'Download ' + label, () => download(inside && !everything ? cloud : worthDownloading(cloud))));
  }
  if (files.length && files.every(file => file.source === HERE && file.low)) {
    buttons.push(button('main', 'Find a better copy', async () => {
      if (!await lookFor('schedule/better', {keys: files.map(file => file.key)}, 'Reelhaul is looking for a better copy. The current one stays until you delete it.')) return;
      store.picked.clear();
      refreshLibrary();
    }));
  }
  if (files.length) {
    const titles = [...new Set(files.map(file => file.title))];
    const name = titles.length > 1 ? count(number, unit) : inside && !everything ? `${count(number, unit)} of ${titles[0]}` : titles[0];
    buttons.push(button('danger', buttons.length ? 'Delete' : 'Delete ' + label, () => remove(files, name)));
  }
  box.replaceChildren(...buttons);
}

async function download(wanted) {
  try {
    await send('pull', {items: wanted.map(file => ({key: file.key, dest: ''})), delete: store.status.clean_cloud});
    store.picked.clear();
    location.hash = '#download';
  } catch (error) {
    notice(error.message);
  }
}

function remove(files, name) {
  const stays = only === 'worse' && !inside;
  const what = !stays ? name : files.length > 1 ? `${files.length} extra copies` : `the extra copy of ${name}`;
  const places = [...new Set(files.map(file => (file.source === HERE ? here() : file.source)))].join(' and ');
  confirmDelete(what, places, async () => {
    try {
      await send('delete', {keys: withCopies(files)});
      notice(`Deleted ${what}`);
    } finally {  // some may be gone even if one failed
      await reload();
      files.forEach(file => store.picked.delete(file.key));
      refreshLibrary();
    }
  }, stays ? ' The best copy stays.' : '');
}

// ---------- one title from the inside ----------
export function showTitle(id) {
  if (inside !== id) store.picked.clear();
  inside = id;
  const entry = entries(() => true).find(each => each.id === id);
  if (!entry) return false;
  const hero = make('section', 'card hero', cover('poster', entry.title, entry.files),
    make('div', 'grow', make('h1', '', entry.title), make('p', 'dim'), make('div', 'actions')));
  const back = button('back', icon('back'), () => history.back());
  back.append('Back');
  byId('content').replaceChildren(back, hero, make('div', 'sections'));
  drawInside(entry);
  return entry;
}

function sections({kind, files}) {
  const order = (a, b) => a.season - b.season || a.episode - b.episode || (a.episode && lines(b) - lines(a)) || a.path.join('/').localeCompare(b.path.join('/'), undefined, {numeric: true})
    || a.name.localeCompare(b.name, undefined, {numeric: true});
  const sorted = [...files].sort(order);
  if (kind === 'music') return [['Tracks', sorted]];
  if (kind === 'other') return [['Files', sorted]];
  const [main, extras] = [sorted.filter(file => !file.extra), sorted.filter(file => file.extra)];
  const found = kind === 'movie' ? [['Movie', main]]
    : [...new Set(main.map(file => file.season))].map(season => [season ? 'Season ' + season : 'Episodes', main.filter(file => file.season === season)]);
  return [...found, ['Extras', extras]].filter(([, inner]) => inner.length);
}

function nameOf(file, twice) {
  const two = file.name.match(/e(\d{1,3})[ -]*e(\d{1,3})(?!\d)/i);  // one file with two episodes
  const name = file.extra || (file.kind === 'movie' ? file.title
    : two ? `Episodes ${Number(two[1])} and ${Number(two[2])}` : file.episode ? 'Episode ' + file.episode : count(file.videos, 'episode'));
  return twice && lines(file) ? `${name}, ${lines(file)}p` : name;
}

function drawInside(entry) {
  const unit = KINDS[entry.kind].unit;
  const draw = () => drawInside(entry);
  const focused = document.activeElement?.dataset.key;
  byId('content').querySelector('.hero .dim').textContent =
    [entry.year, sizeOf(entry), entry.kind !== 'movie' && readable(entry.size), where(entry.source)].filter(Boolean).join(', ');
  const drawn = sections(entry).map(([name, files]) => {
    const picked = pickedIn(files).length;
    const best = entry.source === HERE ? files : worthDownloading(files);  // in a cloud, one version of each episode
    const everything = best.length > 0 && best.every(file => store.picked.has(file.key));
    const whole = checkbox('Select ' + name, everything, on => {
      pick(on ? best : files, on);
      draw();
    });
    whole.indeterminate = picked > 0 && !everything;
    whole.dataset.key = 'all ' + name;
    const head = make('label', 'section-head', whole, make('h2', '', name), make('span', 'dim', readable(files.reduce((sum, file) => sum + file.size, 0))));
    const rows = files.map(file => {
      const twice = files.some(other => other !== file && nameOf(other) === nameOf(file));
      const box = checkbox('Select ' + nameOf(file, twice), store.picked.has(file.key), on => {
        pick([file], on);
        draw();
      });
      box.dataset.key = file.key;
      const row = make('label', 'episode', box, make('span', 'name', nameOf(file, twice)),
        make('span', 'dim', [file.source !== HERE && file.have && `on ${here()}`, file.worse && 'Duplicate', file.watched?.length && `Watched by ${file.watched.join(', ')}`, file.low && file.quality, readable(file.size)].filter(Boolean).join(', ')));
      if (canPlay(file)) row.append(playButton(file));
      row.title = file.name;
      return row;
    });
    return make('section', 'card', head, make('div', 'episodes', ...rows));
  });
  byId('content').querySelector('.sections').replaceChildren(...drawn, ...[entry.source === HERE && entry.kind === 'tv' && missingCard(entry, true)].filter(Boolean));
  if (focused) all('[data-key]').find(element => element.dataset.key === focused)?.focus();
  const picked = pickedIn(entry.files);
  drawActions(byId('content').querySelector('.hero .actions'), picked.length ? picked : entry.source === HERE ? [] : entry.files,
    videosIn(picked), unit, picked.length ? '' : 'all');
  const playable = picked.length ? [] : sections(entry).filter(([name]) => name !== 'Extras').flatMap(([, files]) => files).filter(canPlay);
  const first = playable.find(file => !file.watched?.length) || playable[0];
  if (first) {
    const play = button('main', icon('play'), () => (location.hash = playAddress(first)));
    play.append(entry.kind === 'movie' || !first.episode ? 'Play' : `Play Season ${first.season}, Episode ${first.episode}`);
    play.classList.add('with-icon');
    byId('content').querySelector('.hero .actions').prepend(play);
  }
  if (entry.kind === 'tv' && entry.source === HERE && !picked.length) byId('content').querySelector('.hero .actions').append(followButton(entry));
}

/** Follow a show: every new episode downloads by itself. Pressed again, it stops. */
function followButton(entry) {
  const wish = store.status.schedule.find(each => each.kind === 'tv' && !each.only.length && !each.better && each.title.toLowerCase() === entry.title.toLowerCase());
  const element = button('', wish ? 'Following' : 'Follow', () => attempt(async () => {
    if (wish) await send('schedule/remove', {id: wish.id});
    else {
      if (!store.status.home.on && !await turnOn()) return;
      await send('schedule', {title: entry.title, kind: 'tv'});
    }
    refreshLibrary();
  }));
  element.title = wish ? 'New episodes download by themselves. Press to stop.' : 'Download every new episode by itself';
  return element;
}

// ---------- when something changed ----------
export function refreshLibrary() {
  if (!byId('content').querySelector('.hero, #items')) return;
  if (inside) {
    const entry = entries(() => true).find(each => each.id === inside);
    if (entry) drawInside(entry);
    else history.back();  // it was deleted
  } else {
    drawItems();
  }
}

export function leaveLibrary() {
  store.picked.clear();
  place = null;
  inside = '';
}

export const soft = () => enter(byId('content'));
