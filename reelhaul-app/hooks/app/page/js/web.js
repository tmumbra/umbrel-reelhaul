// The web page: Reelhaul in a browser, for whoever wants to watch, and the base of the app for Apple TV.
// The menu is on top, and the title you point at fills the screen. No downloads, no deleting, no settings.
import {getStatus, onStatus, send} from './api.js';
import {icon} from './art.js';
import {all, button, byId, count, headline, make, onEnd} from './dom.js';
import {mark} from './loom.js';
import {books, bookStage, bookTile, findBooks, freshBooks, listening, bookTools, showBooks, wideBook} from './books.js';
import {albumTile, findAlbums, freshMusic, showMusic} from './music.js';
import {attempt} from './notice.js';
import {cover, wide, wideStream} from './pictures.js';
import {canPlay, closePlayer, isPlaying, playAddress, showLive, showPlayer} from './player.js';
import {remoteCard} from './remote.js';
import {corner} from './seventies.js';
import {about as tell} from './theatre.js';
import {entries, reload, store} from './store.js';
import {setTheme, showTheme, theme} from './theme.js';
import {closeWall, showWall} from './wall.js';

const PAGES = {
  home: {name: 'Home', picture: 'overview', show: showHome},
  movie: {name: 'Movies', show: () => showAll('movie')},
  tv: {name: 'TV shows', show: () => showAll('tv')},
  live: {name: 'Streams', show: showStreams},
  music: {name: 'Music', show: () => showMusic({fill, card})},
  books: {name: 'Audiobooks', show: () => showBooks({fill, card})},
};
let last = 'home', halves = [], places = {}, done = new Set(), mine = [], findStream = null, cameFrom = 'home';

// ---------- pieces ----------
const playable = entry => entry.files.filter(file => canPlay(file) && !file.worse && !file.extra);
const inOrder = files => [...files].sort((a, b) => a.season - b.season || a.episode - b.episode);
/** What can be watched: the disk and Put.io as one. What is on both is played from the disk. */
const titles = kind => entries(file => file.kind === kind && canPlay(file), true).filter(entry => playable(entry).length);
const pageOf = ({kind, title}) => (kind === 'tv' ? '#show/' : '#movie/') + encodeURIComponent(title);  // its own page: the poster, the story and Play
const head = (title, text, ...end) => make('div', 'head beside', make('div', '', make('h1', '', title), make('p', 'dim', text)), ...end);
const row = (name, className, cards) => (cards.length ? [make('h2', 'row-name', name), make('div', className, ...cards)] : []);
const episodeName = ({season, episode}) => `${season ? `Season ${season}` : 'Specials'}, Episode ${episode}`;

// ---------- the picture behind everything ----------
let shown = '', soon = 0, near = null, mouse = '', rolled = 0;
addEventListener('scroll', () => (rolled = Date.now()), {passive: true});
/** This title fills the screen. The old picture melts into the new one. */
function fill(title, picture) {
  if (title === shown) return;
  shown = title;
  const place = byId('scene'), layer = picture || (title && wide('layer', title, null, true));
  const old = [...place.children];
  if (layer) place.append(layer);
  else old.forEach(each => each.classList.add('gone'));
  setTimeout(() => old.forEach(each => each.remove()), 700);
}

/** A card. Point at it, and its title takes the screen; press it, and its page opens. An episode plays. */
function card(address, picture, title, text, point) {
  const element = make('a', 'tile', picture, make('b', '', title), make('span', 'dim', text));
  element.href = address;
  const look = () => {
    clearTimeout(soon);
    soon = setTimeout(() => element.isConnected && scrollY < 260 && point(), 140);  // not for every card the mouse flies over
  };
  // only when the hand moves the mouse. A page that glides under a mouse that lies still changes nothing
  element.onpointermove = event => {
    const spot = event.screenX + ' ' + event.screenY, moved = spot !== mouse;
    mouse = spot;
    if (event.pointerType !== 'mouse' || !moved || near === element || Date.now() - rolled < 250) return;
    near = element;
    look();
  };
  element.onpointerleave = () => {
    near = null;
    clearTimeout(soon);
  };
  element.onfocus = look;
  return element;
}

const about = entry => (entry.kind === 'movie' ? entry.year || 'Movie' : count(playable(entry).length, 'episode'));
const long = minutes => [minutes >= 60 && `${Math.floor(minutes / 60)} h`, Math.round(minutes % 60) && `${Math.round(minutes % 60)} min`].filter(Boolean).join(' ');
/** Year, length and kind in one line, and the story under it. Both come from the server; the story may come a moment later. */
function facts(entry, line, tale) {
  const file = inOrder(playable(entry))[0], known = [about(entry), entry.kind === 'movie' && file.minutes && long(file.minutes)];
  const write = genres => (line.textContent = [...known, genres.join(', ')].filter(Boolean).join('  \u00b7  '));
  write([]);
  tale.classList.add('waiting');
  tell(file.key).then(({story = '', genres = []}) => {
    write(genres);
    tale.textContent = story;
    tale.classList.remove('waiting');
  });
}
/** How far this file is: {part, left} in minutes, or nothing. The server keeps it, so every screen knows it. */
function placeOf({key}) {
  const [at, duration] = places[key] || [];
  return at && duration ? {part: at / duration, left: Math.max(1, Math.round((duration - at) / 60))} : null;
}
const isSeen = file => done.has(file.key) || (file.seen && !places[file.key]);
/** The episode to go on with: the one that was left half-way, else the one after the last one seen, else the first. */
function nextOf(entry) {
  const files = inOrder(playable(entry)), half = halves.find(each => each.title === entry.title && each.kind === entry.kind);
  return files.find(({key}) => key === half?.key) || files[files.findLastIndex(isSeen) + 1] || files[0];
}
/** What the big title says and does: Play goes on exactly where it stopped. */
function plan(entry) {
  const next = nextOf(entry), place = placeOf(next), isShow = entry.kind === 'tv', started = isShow && playable(entry).some(isSeen);
  return {title: entry.title, next, place, address: playAddress(next, true),
    kick: place ? `${count(place.left, 'minute')} to the truth` : started ? 'It got good right here' : isShow ? 'Just one episode. Sure' : 'Movie night',
    press: `${place ? 'Go on' : 'Play'}${isShow ? `${place ? ' with' : ''} ${episodeName(next)}` : ''}`};
}

/** The words over the big picture. On the title's own page there is no button to that page. */
function stage(entry, own = false) {
  const {title, kick, press, address, next, place} = plan(entry);
  const play = make('a', 'button go', icon('play'), press);
  play.href = address;
  const again = Object.assign(make('a', 'button', 'From the start'), {href: playAddress(next) + '/new'}), more = Object.assign(make('a', 'button', entry.kind === 'tv' ? 'All episodes' : 'Tell me more'), {href: pageOf(entry)}), line = make('p', 'about'), tale = make('p', 'story');
  facts(entry, line, tale);
  fill(title);
  return make('section', 'stage', make('p', 'kick', kick), headline(title), line, tale, make('div', 'actions', play, ...(own ? [...(place ? [again] : []), saver(entry)] : [more])));
}

/** For later: it waits on the first page, on every screen. */
function saver(entry) {
  const id = `${entry.kind}:${entry.title}`;
  const element = button('button saver', '', async () => {
    const on = !mine.includes(id);
    mine = on ? [id, ...mine] : mine.filter(each => each !== id);
    look();
    await send('list', {id, on}).catch(() => {});
  });
  const look = () => {
    const on = mine.includes(id);
    element.replaceChildren(icon(on ? 'check' : 'plus'), 'For a rainy day');
    element.setAttribute('aria-pressed', on);
  };
  look();
  return element;
}

/** The line that shows how far it is. */
function barOn(picture, file) {
  const place = placeOf(file);
  if (!place) return;
  const bar = make('span', 'progress');
  bar.style.setProperty('--done', `${Math.round(place.part * 100)}%`);
  picture.append(bar);
}

// ---------- pages ----------
function showHome() {
  bookTools({fill, card});
  const films = titles('movie'), shows = titles('tv'), known = [...films, ...shows];
  if (!known.length && !books.length && !odd().length) return fill(''), byId('content').replaceChildren(head('Home', 'Nothing here yet. The popcorn can wait'));
  const age = new Map(store.files.map((file, at) => [file, at])), since = entry => entry.files.reduce((last, {created = ''}) => (created > last ? created : last), ''), place = entry => Math.min(...entry.files.map(file => age.get(file)));
  const newest = list => list.map(entry => [since(entry), place(entry), entry]).sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] < b[0] ? 1 : -1)).map(([, , entry]) => entry);
  const going = halves.map(half => [half, known.find(entry => entry.title === half.title && entry.kind === half.kind)]).filter(pair => pair[1]).slice(0, 4);
  const first = going[0]?.[1] || newest(known)[0];
  let words = first ? stage(first) : books.length ? bookStage(books[0]) : head('Home', 'Nothing here yet. The popcorn can wait');
  const point = entry => () => {
    if (entry.title === shown) return;
    const next = stage(entry);
    words.replaceWith(next);
    words = next;
  };
  const pointBook = book => {
    if (shown === 'book-' + book.id) return;
    const next = bookStage(book);
    words.replaceWith(next);
    words = next;
  };
  const goOn = ([half, entry]) => {
    const picture = wide('cover wide full', half.title, null, true);
    barOn(picture, half);
    return card(pageOf(half), picture, half.title, [half.kind === 'tv' && episodeName(half), placeOf(half) && `${placeOf(half).left} min left`].filter(Boolean).join('  \u00b7  '), point(entry));
  };
  const poster = entry => titleTile(entry, point(entry));
  byId('content').replaceChildren(words, make('div', 'rows',
    ...row('Where were we?', 'row-of-wides', going.map(goOn)),
    ...row('For a rainy day', 'row-of-posters', mine.map(id => known.find(entry => `${entry.kind}:${entry.title}` === id)).filter(Boolean).slice(0, 7).map(poster)),
    ...row('Fresh off the reel', 'row-of-posters', newest(films).slice(0, 7).map(poster)),
    ...row('One more episode', 'row-of-posters', newest(shows).slice(0, 7).map(poster)),
    ...row('Odd ones', 'row-of-wides', odd().slice(0, 8).map(file => card(playAddress(file, true), wide('cover wide', file.title), file.title, file.minutes ? long(file.minutes) : 'Video', () => {}))),
    ...row('Read to me, I’m tired', 'row-of-wides', [...new Set([...listening(), ...books])].slice(0, 4).map(book => wideBook(book, pointBook)))));
}

/** The videos that are no movie and no show: the wedding, the dog, the holiday. */
const odd = () => store.files.filter(file => file.kind === 'other' && canPlay(file));

/** Nothing plays by itself: first its page, with the poster. */
const titleTile = (entry, point = () => (fill(entry.title), whisper(entry))) => card(pageOf(entry), cover('poster', entry.title, entry.files, entry), entry.title, about(entry), point);

/** On a page full of posters: the one you point at says what it is, on the line of the page's name. */
function whisper(entry) {
  const place = byId('content').querySelector('.head');
  if (!place) return;
  const line = make('p', 'about'), tale = make('p', 'story');
  facts(entry, line, tale);
  place.querySelector('.whisper')?.remove();
  place.append(make('div', 'whisper', make('b', '', entry.title), line, tale));
}

function showAll(kind) {
  const list = titles(kind);
  fill('');
  byId('content').replaceChildren(head(PAGES[kind].name, count(list.length, kind === 'tv' ? 'show' : 'movie')),
    list.length ? make('div', 'posters', ...list.map(entry => titleTile(entry))) : make('p', 'dim', 'Nothing here yet. The popcorn can wait'));
}

/** The page of one title: the poster in colour, what it is, and Play. Under it the episodes, or more movies. */
function showOne(title, kind) {
  const entry = titles(kind).find(each => each.title === title);
  if (!entry) return location.replace('#' + kind);
  const files = inOrder(playable(entry)), seasons = [...new Set(files.map(({season}) => season))];
  const back = button('back', icon('back'), () => (location.hash = '#' + cameFrom));
  back.append('Back to ' + PAGES[cameFrom].name);
  const now = nextOf(entry), grid = make('div', 'row-of-wides'), tabs = make('div', 'season-tabs');
  const one = file => {
    const picture = wide('cover wide', title, file), place = placeOf(file), element = card(playAddress(file, true), picture, `Episode ${file.episode}`, '', () => {});
    if (isSeen(file)) picture.append(make('span', 'seen', icon('check')));
    barOn(picture, file);
    if (file === now && (place || files.some(isSeen))) picture.append(make('span', 'you-are', 'You are here'));
    element.classList.add('tells');
    tell(files[0].key).then(({episodes = {}}) => {
      const {name, story} = episodes[`${file.season}.${file.episode}`] || {};
      if (name) element.querySelector('b').textContent = `${file.episode}. ${name}`;
      element.querySelector('.dim').textContent = [place && `${place.left} min left`, story].filter(Boolean).join('  \u00b7  ') || (isSeen(file) ? 'Seen it' : '');
    });
    return element;
  };
  const seasonName = season => (season ? `Season ${season}` : 'Specials');
  const showSeason = season => {
    [...tabs.children].forEach((tab, i) => tab.setAttribute('aria-pressed', seasons[i] === season));
    grid.replaceChildren(...files.filter(file => file.season === season).map(one));
  };
  if (kind === 'tv') {  // it opens on the season you are in
    tabs.append(...seasons.map(season => button('', seasonName(season), () => showSeason(season))));
    showSeason(now.season);
  }
  const others = titles('movie'), at = others.findIndex(each => each.title === title);
  const under = kind === 'tv' ? [seasons.length > 1 ? tabs : make('h2', 'row-name', seasonName(seasons[0])), grid]
    : row('Also worth the popcorn', 'row-of-posters', [...others.slice(at + 1), ...others.slice(0, at)].slice(0, 7).map(each => titleTile(each, () => {})));
  byId('content').replaceChildren(back, make('div', 'title-page', cover('poster', title, entry.files, entry), stage(entry, true)), make('div', 'rows', ...under));
}

/** One search for everything, from every page. An empty field brings the page back. */
function find(words, said) {
  if (/^magnet:\?/i.test(said)) return sendHome(said);
  const found = [...titles('movie'), ...titles('tv')].filter(({title}) => title.toLowerCase().includes(words)), others = odd().filter(({title}) => title.toLowerCase().includes(words)), read = findBooks(words), records = findAlbums(words), all = found.length + others.length + read.length + records.length;
  fill('');
  byId('content').replaceChildren(head('Found it?', count(all, 'title')), all ? make('div', 'posters', ...found.map(entry => titleTile(entry)), ...others.map(file => card(playAddress(file, true), cover('poster', file.title, [file]), file.title, 'Video', () => {})), ...records.map(albumTile), ...read.map(book => bookTile(book))) : make('p', 'dim', 'Not here. Did you check behind the sofa?'));
}

/** Found something on the phone? Its magnet link goes to the machine at home, which downloads it. */
function sendHome(url) {
  const where = store.status.mac === false ? 'The Umbrel' : 'The Mac';
  const go = button('button go', 'Send it home', async () => {
    go.disabled = true;
    if (await attempt(() => send('send', {url}))) byId('content').replaceChildren(head('Sent', `${where} is on it. You can put your phone down now`));
    else go.disabled = false;
  });
  fill('');
  byId('content').replaceChildren(head('A magnet link', `${where} can download this while you do nothing`), make('div', 'actions', go));
}

async function showStreams() {
  const place = make('div');
  let asked = 0, words = '';
  const one = channel => {
    const star = button('round', icon('star'), async event => {
      event.preventDefault();
      if (await attempt(() => send('live/favourite', {id: channel.id, on: !channel.favourite}))) load();
    });
    star.title = channel.favourite ? 'Take off favourites' : 'Add to favourites';
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', channel.favourite);
    return make('div', 'channel-card', card('#live/' + channel.id, wideStream('cover wide', channel), channel.name, channel.group || 'Stream', () => {}), star);
  };
  /** The next ones come by themselves when you get near the last picture. */
  const further = (row, found, number) => onEnd(row, async () => {
    const more = await send('live', {query: words, group: '', skip: found.channels.length}).catch(() => null);
    if (!more?.channels.length || number !== asked || !row.isConnected) return;
    row.append(...more.channels.map(one));
    found.channels.push(...more.channels);
    if (found.channels.length < found.total) further(row, found, number);
    else onEnd(row);
  });
  const load = async () => {
    const number = ++asked, found = await send('live', {query: words, group: '', skip: 0}).catch(() => ({channels: [], all: 0}));
    if (number !== asked || !place.isConnected) return;
    byId('content').querySelector('.head .dim').textContent = count(words ? found.total || 0 : found.all, 'stream');
    byId('eyes').hidden = !found.all;
    const row = found.channels.length && make('div', 'row-of-wides', ...found.channels.map(one));
    if (row && found.channels.length < found.total) further(row, found, number);
    place.replaceChildren(row || make('p', 'dim', words ? 'Not on air here' : store.status.guest ? 'Nothing here yet. The sofa is ready' : 'Nothing here yet. Press the little tools up there and bring some'));
  };
  findStream = text => (words = text, load());
  fill('');
  const eyes = button('', 'Four eyes', () => (location.hash = '#four'));
  eyes.id = 'eyes';
  eyes.hidden = true;
  byId('content').replaceChildren(head('Streams', ' ', eyes), place);
  load();
}

// ---------- the menu on top ----------
function drawTop() {
  for (const [id, {name}] of Object.entries(PAGES)) byId('nav').append(Object.assign(make('a', '', make('span', '', name)), {href: '#' + id}));
  [...byId('nav').children].forEach((link, i) => Object.assign(link.dataset, {page: Object.keys(PAGES)[i], name: link.textContent}));
  const field = Object.assign(make('input', 'field'), {type: 'search', placeholder: 'Search', autocomplete: 'off', spellcheck: false});
  field.setAttribute('aria-label', 'Search movies and TV shows');
  field.oninput = () => {
    const words = field.value.trim().toLowerCase();
    if (last === 'live') return findStream(words);
    if (words) find(words, field.value.trim());
    else open();
  };
  const light = button('round', '', () => {
    setTheme(theme() === 'night' ? 'day' : 'night', look);
  });
  const look = () => {
    light.replaceChildren(icon(theme() === 'night' ? 'sun' : 'moon'));
    light.title = theme() === 'night' ? 'Lights on' : 'Lights off';
    light.setAttribute('aria-label', light.title);
  };
  look();
  byId('right').append(make('label', 'find', icon('search'), field), light);
  if (new URLSearchParams(location.search).has('mac')) {  // in the app on the Mac this is one side, and the back office the other
    const office = button('round', icon('tools'), () => {
      location.href = './';
    });
    office.id = 'office';
    office.title = 'Back to work';
    office.setAttribute('aria-label', office.title);
    byId('right').append(office);
    document.body.dataset.mac = 'yes';
  }
  const roll = () => document.body.style.setProperty('--gone', Math.min(1, scrollY / 420).toFixed(2));
  addEventListener('scroll', roll, {passive: true});
}

function open() {
  const [name, id, how] = location.hash.slice(1).split('/');
  if (name === 'four') return showWall();
  closeWall();
  if (name === 'play' && id) return showPlayer(decodeURIComponent(id), how === 'new' ? 'new' : how === 'go');
  if (name === 'live' && id) return showLive(id);
  closePlayer();
  if (!PAGES[name] && !(name === 'show' && id)) return location.replace('#home');
  const own = id && (name === 'show' ? 'tv' : name === 'movie' && 'movie');
  last = name === 'show' ? 'tv' : name;
  if (!own && ['home', 'movie', 'tv'].includes(name)) cameFrom = name;
  document.title = `${PAGES[last].name}, Reelhaul`;
  if (own) showOne(decodeURIComponent(id), own);
  else PAGES[name].show();
  const field = byId('right').querySelector('input');
  field.placeholder = last === 'live' ? 'Search streams' : 'Search';
  if (document.activeElement !== field) field.value = '';
  all('[data-page]').forEach(link => (link.dataset.page === last ? link.setAttribute('aria-current', 'page') : link.removeAttribute('aria-current')));
  corner(last === 'home' ? 'overview' : last);
  scrollTo(0, 0);
}

/** Nobody loses what is being read, typed or watched because something arrived. */
const busy = () => isPlaying() || document.querySelector('#wall, dialog[open]') || byId('right').querySelector('input').value || (last === 'live' && location.hash === '#live') || (last === 'home' && scrollY < 40 && shown);

async function draw(status) {
  const first = !store.status, changed = status.version !== store.version;
  if (status.tv) Object.assign(status, {guest: true, tv: false});  // the page for the whole house: it can watch, and change nothing else
  store.status = status;
  byId('lost').hidden = true;
  // everything at once: the posters wait for this
  const [, ...news] = await Promise.all([changed && reload(), freshMusic(status.sounds), freshBooks(status.sounds), first && ask()]);
  const fresh = news.slice(0, 2).some(Boolean);
  document.querySelector('[data-page="live"]').hidden = !status.live;
  elsewhere.show(status.now?.title && (status.guest || status.now.where === 'cast') && !isPlaying() ? status.now : null);
  if (!first && (changed || fresh) && !busy()) {  // something arrived, or a playlist was made on another screen
    const at = scrollY;
    open();
    scrollTo(0, at);
  }
  if (first) open();
}

const elsewhere = remoteCard();  // what plays on the Mac or on a Chromecast, to steer it from here
byId('content').before(elsewhere.card);
showTheme();
byId('sun').append(mark(true));
drawTop();
onStatus(draw);
addEventListener('hashchange', () => store.status && open());
const asKnown = () => JSON.stringify([halves, places, [...done], mine]);
/** Where everybody stopped, and what waits for a rainy day. */
const ask = () => send('shelf').then(found => {
  halves = found.continuing || [];
  places = found.places || Object.fromEntries(halves.filter(half => half.at).map(half => [half.key, [half.at, half.duration]]));
  done = new Set(found.seen);
  mine = found.list || [];
}).catch(() => {});
const again = async () => {
  const before = asKnown();
  await Promise.all([freshBooks(-2, true).catch(() => {}), ask()]);
  if (before === asKnown()) return;
  const [name, id] = location.hash.slice(1).split('/');
  if (id && ['movie', 'show'].includes(name)) showOne(decodeURIComponent(id), name === 'show' ? 'tv' : 'movie');
  if (last === 'home' && scrollY < 40 && location.hash.startsWith('#home') && !byId('right').querySelector('input').value) showHome();
};
addEventListener('hashchange', () => /^#(home|show|movie)/.test(location.hash) && again());  // also right after a film: the page knows the new place
addEventListener('visibilitychange', () => !document.hidden && store.status && again());  // another screen may have gone on meanwhile
const check = () => getStatus().catch(() => (byId('lost').hidden = false));
check();
setInterval(() => document.hidden || check(), 5000);
