// The web page: Reelhaul in a browser, for whoever wants to watch, and the base of the app for Apple TV.
// The menu is on top, and the title you point at fills the screen. No downloads, no deleting, no settings.
import {getStatus, onStatus, send} from './api.js';
import {icon} from './art.js';
import {startArrows} from './arrows.js';
import {all, button, byId, count, headline, make, onEnd} from './dom.js';
import {faceOf, glow, speaks, startHolo} from './holo.js';
import {mark} from './loom.js';
import {books, bookStage, bookTile, findBooks, freshBooks, listening, bookTools, showBooks, wideBook} from './books.js';
import {albumTile, findAlbums, freshMusic, hush, showMusic} from './music.js';
import {attempt} from './notice.js';
import {bare, cover, posterOf, wide, wideStream} from './pictures.js';
import {canPlay, closePlayer, isPlaying, playAddress, showLive, showPlayer} from './player.js';
import {remoteCard} from './remote.js';
import {ACROSS, rowsOf, sentence} from './rows.js';
import {rank, seeking, shutSeek, startSeek} from './seek.js';
import {corner} from './seventies.js';
import {out, spin, spinning, startSpin} from './spin.js';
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
let last = 'home', halves = [], places = {}, done = new Set(), mine = [], taste = {kinds: {}, faces: {}}, cameFrom = 'home';
let leap = null, was = null, stopped = new Map();  // the picture that flies to the next page, the place on the page before, and the films left half-way in this visit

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
  if (title) glow(null);  // a record or a book paints its own picture
  if (title === shown) return;
  shown = title;
  const place = byId('scene'), layer = picture || (title && wide('layer', title, null, true));
  const old = [...place.children];
  if (layer) place.append(layer);
  else old.forEach(each => each.classList.add('gone'));
  setTimeout(() => old.forEach(each => each.remove()), 700);
}

const nameOf = ({kind, title, year}) => `${kind}:${title}${kind === 'movie' ? `:${year || ''}` : ''}`;
const postersOf = entry => ['api/art?' + new URLSearchParams({key: inOrder(playable(entry))[0].key, what: 'poster'}), posterOf(entry)];
const filmOf = entry => ({id: nameOf(entry), name: entry.title, entry, pictures: postersOf(entry), face: taste.faces[nameOf(entry)], hold: app && !taste.faces[nameOf(entry)] ? performance.now() + 1500 : 0, picture: () => bare(entry.title, postersOf(entry)), seen: src => findFace(entry, src)});
const alive = (entry, at_once) => (fill(''), glow(entry ? filmOf(entry) : null, at_once));

/** The app on the Mac can find a face on a poster. A browser cannot, so it takes what a Mac or an Apple TV found before. */
const app = window.webkit?.messageHandlers?.reelhaul, sought = new Map();
function findFace(entry, src) {
  const id = nameOf(entry);
  if (!app || taste.faces[id] || sought.has(id)) return faceOf(id, taste.faces[id]);
  sought.set(id, entry);
  app.postMessage({face: id, picture: src});
}
addEventListener('face', ({detail: {id, at}}) => {
  const entry = sought.get(id);
  if (!entry || !Array.isArray(at)) return;
  taste.faces[id] = at;
  faceOf(id, at);
  send('taste/face', {kind: entry.kind, title: entry.title, year: entry.year || '', face: at}).catch(() => {});
});

/** The first letter begins exactly at the edge, whatever its shape is. */
const pen = document.createElement('canvas').getContext('2d');
function edge() {
  all('#content :is(.kick, .stage h1, .about, .story, .row-name)').forEach(each => {
    const {fontWeight, fontSize, fontFamily} = getComputedStyle(each), letter = each.textContent.trim()[0];
    if (!letter) return;
    pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    each.style.marginLeft = `${pen.measureText(letter).actualBoundingBoxLeft}px`;
  });
}
const settle = () => requestAnimationFrame(() => requestAnimationFrame(edge));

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
    if (!seeking()) element.focus({preventScroll: true});  // one ring on the page, never two
  };
  element.onpointerleave = () => {
    near = null;
    clearTimeout(soon);
  };
  element.onfocus = look;
  element.onclick = () => (leap = element.querySelector('.cover'));
  return element;
}

const about = entry => (entry.kind === 'movie' ? entry.year || 'Movie' : count(playable(entry).length, 'episode'));
const long = minutes => [minutes >= 60 && `${Math.floor(minutes / 60)} h`, Math.round(minutes % 60) && `${Math.round(minutes % 60)} min`].filter(Boolean).join(' ');
/** Year, length and kind in one line, and the story under it. Both come from the server; the story may come a moment later. */
function facts(entry, line, tale) {
  const file = inOrder(playable(entry))[0], next = nextOf(entry), known = [about(entry), entry.kind === 'movie' && file.minutes && long(file.minutes), entry.kind === 'tv' && next !== file && episodeName(next)];
  const write = genres => (line.textContent = [...known, genres.join(', ')].filter(Boolean).join('  \u00b7  '));
  write([]);
  tale.classList.add('waiting');
  tell(file.key).then(({story = '', genres = []}) => {
    write(genres);
    tale.textContent = story;
    tale.classList.remove('waiting');
    settle();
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
    kick: place && stopped.has(nameOf(entry)) ? (stopped.get(nameOf(entry)) ? 'You said you’d be back' : 'You’ll be back') : place ? `${count(place.left, 'minute')} to the truth` : started ? 'It got good right here' : isShow ? 'Just one episode. Sure' : 'Movie night',
    press: place || started ? 'Go on' : 'Play'};
}

/** The words over the big picture. On the title's own page there is no button to that page. */
function stage(entry, own = false) {
  const {title, kick, press, address, next, place} = plan(entry);
  const play = make('a', 'button go', icon('play'), press);
  play.href = address;
  const again = Object.assign(make('a', 'button', 'Be kind, rewind'), {href: playAddress(next) + '/new'}), more = Object.assign(make('a', 'button', 'Tell me more'), {href: pageOf(entry)}), line = make('p', 'about'), tale = make('p', 'story');
  facts(entry, line, tale);
  alive(entry, own);
  settle();
  const scene = make('section', 'stage', make('p', 'kick', kick), headline(title), line, tale, make('div', 'actions', play, ...(own ? [...(place ? [again] : []), saver(entry), ...talker(entry)] : [more])));
  if (own && entry.kind === 'tv') remind(scene, line, next);
  return scene;
}

/** The poster says one line of its film, only when somebody asks. Without a line there is no button. */
function talker(entry) {
  const id = nameOf(entry), [name, light] = taste.speaks?.[id] || [];
  if (!name) return [];
  const press = button('button', 'You talkin’ to me?', () => {
    if (voice) return shutUp();
    const goOn = hush(), line = new Audio('api/speak?id=' + name);
    press.style.width = `${press.getBoundingClientRect().width}px`;  // always as wide, so the button beside it stays
    press.textContent = 'Shush';
    voice = {line, goOn, press};
    line.onended = line.onerror = shutUp;
    speaks({id, light, at: () => line.currentTime});
    line.play().catch(shutUp);
  });
  return [press];
}
let voice = null;
function shutUp() {
  if (!voice) return;
  const {line, goOn, press} = voice;
  press.textContent = 'You talkin’ to me?';
  press.style.width = '';
  voice = null;
  line.onended = line.onerror = null;
  line.pause();
  speaks(null);
  goOn();
}
addEventListener('hashchange', shutUp);

/** Three lines about the episodes before this one, for whoever was away. They take the place of the story, so nothing moves. */
async function remind(scene, about, next) {
  const {lines = []} = await send('recap', {key: next.key}).catch(() => ({}));
  if (!lines.length || !scene.isConnected) return;
  const recap = make('div', 'recap', ...lines.map(line => make('p', '', line)));
  const press = button('button', 'Where was I?', () => {
    const on = scene.classList.toggle('reminds');
    recap.style.top = `${about.offsetTop}px`;
    press.textContent = on ? 'Got it' : 'Where was I?';
    press.setAttribute('aria-expanded', on);
  });
  press.setAttribute('aria-expanded', 'false');
  scene.append(recap);
  scene.querySelector('.actions').append(press);
}

/** For Sunday: it waits on the first page, on every screen. */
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
    element.replaceChildren(on ? 'Saved for Sunday' : '+ Save it for Sunday');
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
  if (!known.length && !books.length && !odd().length) return alive(null), byId('content').replaceChildren(head('Home', 'Nothing here yet. The popcorn can wait'));
  const going = goingOn(known);
  const first = going[0]?.[1] || newest(known)[0];
  let words = first ? stage(first) : books.length ? bookStage(books[0]) : head('Home', 'Nothing here yet. The popcorn can wait');
  let now = first;
  const point = entry => () => {
    if (entry === now) return;
    now = entry;
    const next = stage(entry);
    words.replaceWith(next);
    words = next;
  };
  const goOn = ([half, entry]) => goOnTile(half, entry, point(entry));
  byId('content').replaceChildren(words, make('div', 'rows',
    ...row('Where were we?', 'row-of-wides', going.map(goOn)),
    ...row('Saved for Sunday', 'row-of-posters', mine.map(id => known.find(entry => `${entry.kind}:${entry.title}` === id)).filter(Boolean).slice(0, ACROSS).map(titleTile)),
    ...row('Fresh off the reel', 'row-of-posters', newest(films).slice(0, ACROSS).map(titleTile)),
    ...row('One more episode', 'row-of-posters', newest(shows).slice(0, ACROSS).map(titleTile)),
    ...row('Odd ones', 'row-of-wides', odd().slice(0, 8).map(file => card(playAddress(file, true), wide('cover wide', file.title), file.title, file.minutes ? long(file.minutes) : 'Video', () => {}))),
    ...row('Read to me, I’m tired', 'row-of-wides', [...new Set([...listening(), ...books])].slice(0, 4).map(book => wideBook(book, () => {})))));
}

/** The videos that are no movie and no show: the wedding, the dog, the holiday. */
const odd = () => store.files.filter(file => file.kind === 'other' && canPlay(file));

/** What came last comes first. */
function newest(list) {
  const age = new Map(store.files.map((file, at) => [file, at])), since = entry => entry.files.reduce((last, {created = ''}) => (created > last ? created : last), ''), place = entry => Math.min(...entry.files.map(file => age.get(file)));
  return list.map(entry => [since(entry), place(entry), entry]).sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] < b[0] ? 1 : -1)).map(([, , entry]) => entry);
}
const goingOn = known => halves.map(half => [half, known.find(entry => entry.title === half.title && entry.kind === half.kind)]).filter(pair => pair[1]).slice(0, 4);
/** Something half-watched: its wide picture, how far it is, and what is left. */
function goOnTile(half, entry, point = () => {}) {
  const picture = wide('cover wide full', half.title, null, true), place = placeOf(half);
  barOn(picture, half);
  const tile = card(pageOf(half), picture, half.title, [half.kind === 'tv' && episodeName(half), place && `${place.left} min left`].filter(Boolean).join('  \u00b7  '), point);
  tile.dataset.film = nameOf(entry);
  return tile;
}

/** A poster says its own name. Nothing plays by itself: first its page. */
function titleTile(entry) {
  const tile = card(pageOf(entry), cover('poster', entry.title, entry.files, entry), entry.title, '', () => {});
  tile.classList.add('alone');
  tile.setAttribute('aria-label', entry.title);
  tile.dataset.film = nameOf(entry);
  return tile;
}

/** The kinds one under the other. Each has a sentence from a film as its name, and every three days another one. */
function showAll(kind) {
  const list = newest(titles(kind)), kindsOf = entry => taste.kinds[nameOf(entry)] || [];
  alive(null);
  if (!list.length) return byId('content').replaceChildren(head(PAGES[kind].name, 'Nothing here yet. The popcorn can wait'));
  const content = make('div', 'rows', ...row(sentence(kind, 'Go on where you stopped'), 'row-of-wides', goingOn(list).map(([half, entry]) => goOnTile(half, entry))),
    ...rowsOf(list, kindsOf).flatMap(([name, films]) => row(sentence(kind, name), 'row-of-posters', films.map(titleTile))));
  byId('content').replaceChildren(content);
  settle();
}

/** The page of one title: the poster in colour, what it is, and Play. Under it the episodes, or more movies. */
function showOne(title, kind) {
  const entry = titles(kind).find(each => each.title === title);
  if (!entry) return location.replace('#' + kind);
  const files = inOrder(playable(entry)), seasons = [...new Set(files.map(({season}) => season))];
  const back = button('back', icon('back'), goBack);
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
  const others = newest(titles(kind)).filter(each => each.title !== title), alike = taste.kinds[nameOf(entry)] || [], near = each => (taste.kinds[nameOf(each)] || []).some(one => alike.includes(one));
  const under = [...(kind === 'tv' ? [seasons.length > 1 ? tabs : make('h2', 'row-name', seasonName(seasons[0])), grid] : []),
    ...row('Also worth the popcorn', 'row-of-posters', [...others.filter(near), ...others.filter(each => !near(each))].slice(0, ACROSS).map(titleTile))];
  byId('content').replaceChildren(back, make('div', 'title-page', cover('poster', title, entry.files, entry), stage(entry, true)), make('div', 'rows', ...under));
  land();
}

/** The picture of the card that was pressed glides to its place on the page of the film. */
function land() {
  const from = leap, poster = byId('content').querySelector('.title-page .poster');
  leap = null;
  if (!from?.rect || !poster || spinning() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const flying = from.wide ? cover('poster', from.entry.title, from.entry.files, from.entry) : from.copy, to = poster.getBoundingClientRect();
  const at = ({left, top, width, height}) => ({left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`});
  flying.id = 'flying';
  Object.assign(flying.style, at(to));
  document.body.append(flying);
  poster.style.opacity = 0;
  byId('content').querySelector('.title-page .stage').animate([{opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}], {duration: 420, easing: 'ease-out'});
  flying.animate([at(from.rect), at(to)], {duration: 420, easing: 'cubic-bezier(.22,.8,.24,1)'}).finished.catch(() => {}).then(() => {
    poster.style.opacity = '';
    flying.remove();
  });
}
/** Before the page changes: where this picture is now. */
function takeOff(picture, entry) {
  if (!picture || !entry) return;
  leap = {rect: picture.getBoundingClientRect(), copy: picture.cloneNode(true), wide: picture.classList.contains('wide'), entry};
}

/** What fits these words: films and shows first, then the other videos, records and books. On the page of the streams it is the streams. */
async function finds(words) {
  if (/^magnet:\?/i.test(words)) return sendHome(words);
  const go = address => () => (location.hash = address);
  if (last === 'live') {
    const {channels} = await send('live', {query: words, group: '', skip: 0}).catch(() => ({channels: []}));
    return channels.map(channel => ({name: channel.name, text: channel.group || 'Stream', picture: wideStream('cover', channel), take: go('#live/' + channel.id)}));
  }
  const films = [...titles('movie'), ...titles('tv')].map(entry => ({name: entry.title, text: [entry.year, entry.kind === 'tv' && about(entry)].filter(Boolean).join('  \u00b7  ') || 'Movie', make: () => cover('poster', entry.title, entry.files, entry), take: picture => (takeOff(picture, entry), (location.hash = pageOf(entry)))}));
  const videos = odd().map(file => ({name: file.title, text: 'Video', make: () => cover('poster', file.title, [file]), take: go(playAddress(file, true))}));
  const fits = [...films, ...videos].map((one, i) => [rank(one.name, words), i, one]).filter(([at]) => at < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(each => each[2]);
  const tiles = (list, tile, text) => list.map(each => ({name: each.title, text, make: () => tile(each).querySelector('.cover, .poster'), take: go(tile(each).getAttribute('href'))}));
  return [...fits, ...tiles(findAlbums(words.toLowerCase()), albumTile, 'Record'), ...tiles(findBooks(words.toLowerCase()), bookTile, 'Audiobook')].slice(0, 40).map(one => ({...one, picture: one.make()}));
}

/** Found something on the phone? Its magnet link goes to the machine at home, which downloads it. */
function sendHome(url) {
  const where = store.status.mac === false ? 'The Umbrel' : 'The Mac', line = make('p', '', `${where} can download this while you do nothing`);
  const go = button('button go', 'Send it home', async () => {
    go.disabled = true;
    if (await attempt(() => send('send', {url}))) line.textContent = `${where} is on it. You can sit down now`, go.remove();
    else go.disabled = false;
  });
  return make('div', 'magnet', line, go);
}

async function showStreams() {
  const place = make('div');
  let asked = 0;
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
    const more = await send('live', {query: '', group: '', skip: found.channels.length}).catch(() => null);
    if (!more?.channels.length || number !== asked || !row.isConnected) return;
    row.append(...more.channels.map(one));
    found.channels.push(...more.channels);
    if (found.channels.length < found.total) further(row, found, number);
    else onEnd(row);
  });
  const load = async () => {
    const number = ++asked, found = await send('live', {query: '', group: '', skip: 0}).catch(() => ({channels: [], all: 0}));
    if (number !== asked || !place.isConnected) return;
    byId('content').querySelector('.head .dim').textContent = count(found.all, 'stream');
    byId('eyes').hidden = !found.all;
    const row = found.channels.length && make('div', 'row-of-wides', ...found.channels.map(one));
    if (row && found.channels.length < found.total) further(row, found, number);
    place.replaceChildren(row || make('p', 'dim', store.status.guest ? 'Nothing here yet. The sofa is ready' : 'Nothing here yet. Press the little tools up there and bring some'));
  };
  alive(null);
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
  startSeek(byId('right'), finds);
  const light = button('round', '', () => {
    setTheme(theme() === 'night' ? 'day' : 'night', look);
  });
  const look = () => {
    light.replaceChildren(icon(theme() === 'night' ? 'sun' : 'moon'));
    light.title = theme() === 'night' ? 'Lights on' : 'Lights off';
    light.setAttribute('aria-label', light.title);
  };
  look();
  byId('right').append(light);
  if (new URLSearchParams(location.search).has('mac')) {  // in the app on the Mac this is one side, and the back office the other
    const office = button('round', icon('work'), () => {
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
  // all measures are those of a screen of 1920 wide, and --u is one of them in this window
  const measure = () => document.documentElement.style.setProperty('--u', `${document.documentElement.clientWidth / 1920}px`);
  addEventListener('resize', () => (measure(), settle()));
  measure();
  byId('top').querySelector('.logo').onclick = spin;
  startSpin(() => [...titles('movie'), ...titles('tv')].filter(entry => !playable(entry).every(isSeen)).map(filmOf), ({entry}) => {
    go(pageOf(entry));
    return byId('content').querySelector('.title-page .poster');
  });
  startHolo(() => isPlaying() || spinning());
  startArrows(goBack, arrive);
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || isPlaying() || document.querySelector('#wall, dialog[open]') || event.defaultPrevented) return;
    if (/^#(movie|show|music|books)\/./.test(location.hash)) goBack();
  }, true);
}

/** Where the arrows lead. A row that comes into view stands right under the edge, with its name. */
function arrive(element) {
  if (!element) return;
  element.focus({preventScroll: true});
  const line = element.closest('.row-of-posters, .row-of-wides'), u = document.documentElement.clientWidth / 1920, {top, bottom} = element.getBoundingClientRect();
  const first = line && element.offsetTop < line.offsetTop + 40 * u, above = first ? 108 * u : 30 * u;  // its name too, or only a little of the line before
  if (!line || (scrollY && top + scrollY + element.offsetHeight + 40 * u < innerHeight)) return scrollTo({top: 0, behavior: 'smooth'});
  if (top < above || bottom + 40 * u > innerHeight) scrollTo({top: scrollY + top - above, behavior: 'smooth'});
}

let gone = '', page = '';
/** This page now, and not a moment later. */
function go(address) {
  location.hash = address;
  gone = location.hash;
  open();
}
const goBack = () => (location.hash = {music: '#music', books: '#books'}[location.hash.slice(1).split('/')[0]] || '#' + cameFrom);

function open() {
  const [name, id, how] = location.hash.slice(1).split('/');
  if (name === 'four') return showWall();
  closeWall();
  if (name === 'play' && id) {
    const file = store.files.find(({key}) => key === decodeURIComponent(id)), entry = file && titles(file.kind).find(each => each.title === file.title);
    if (entry) stopped.set(nameOf(entry), 0);
  }
  if (name === 'play' && id) return showPlayer(decodeURIComponent(id), how === 'new' ? 'new' : how === 'go');
  if (name === 'live' && id) return showLive(id);
  closePlayer();
  if (!PAGES[name] && !(name === 'show' && id)) return location.replace('#home');
  const own = id && (name === 'show' ? 'tv' : name === 'movie' && 'movie');
  if (!own) for (const each of stopped.keys()) stopped.set(each, 1);
  shutSeek(true);
  if (own && page && !/^#(movie|show)\//.test(page)) was = {hash: page, scroll: scrollY, film: `${own}:${decodeURIComponent(id)}`};
  if (typeof leap?.closest === 'function') takeOff(leap, own && titles(own).find(each => each.title === decodeURIComponent(id)));
  if (!own) leap = null;
  page = location.hash;
  scrollTo(0, 0);
  last = name === 'show' ? 'tv' : name;
  if (!own && ['home', 'movie', 'tv'].includes(name)) cameFrom = name;
  document.title = `${PAGES[last].name}, Reelhaul`;
  if (own) showOne(decodeURIComponent(id), own);
  else PAGES[name].show();
  all('[data-page]').forEach(link => (link.dataset.page === last ? link.setAttribute('aria-current', 'page') : link.removeAttribute('aria-current')));
  corner(last === 'home' ? 'overview' : last);
  if (own) return byId('content').querySelector('.go')?.focus({preventScroll: true});
  if (was?.hash !== location.hash) return;
  scrollTo(0, was.scroll);  // back where you were, on the film you came from
  all('#content [data-film]').find(tile => (tile.dataset.film + ':').startsWith(was.film + ':'))?.focus({preventScroll: true});
  was = null;
}

/** Nobody loses what is being read, typed or watched because something arrived. */
const busy = () => isPlaying() || document.querySelector('#wall, dialog[open]') || seeking() || spinning() || (last === 'live' && location.hash === '#live') || (last === 'home' && scrollY < 40 && byId('content').querySelector('.stage'));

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
history.scrollRestoration = 'manual';
drawTop();
onStatus(draw);
addEventListener('hashchange', () => {
  if (spinning() && gone !== location.hash) out();
  if (store.status && gone !== location.hash) open();
  gone = '';
});
const asKnown = () => JSON.stringify([halves, places, [...done], mine, taste.kinds]);
/** Where everybody stopped, what waits for Sunday, and what kind of film everything is. */
const ask = () => Promise.all([send('shelf'), send('taste').catch(() => null)]).then(([found, kinds]) => {
  if (kinds) taste = kinds;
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
  if (spinning() || seeking() || document.getElementById('flying')) return;
  const at = document.activeElement, address = at?.closest('#content') && (at.matches('.go') ? '.go' : at.matches('a.tile') && `a.tile[href="${CSS.escape(at.getAttribute('href'))}"]`);
  if (id && ['movie', 'show'].includes(name)) showOne(decodeURIComponent(id), name === 'show' ? 'tv' : 'movie');
  else if (last === 'home' && scrollY < 40 && location.hash.startsWith('#home')) showHome();
  else if (['movie', 'tv'].includes(name) && scrollY < 40) showAll(name);
  else return;
  if (address) byId('content').querySelector(address)?.focus({preventScroll: true});
};
addEventListener('hashchange', () => /^#(home|show|movie)/.test(location.hash) && again());  // also right after a film: the page knows the new place
addEventListener('visibilitychange', () => !document.hidden && store.status && again());  // another screen may have gone on meanwhile
const check = () => getStatus().catch(() => (byId('lost').hidden = false));
check();
setInterval(() => document.hidden || check(), 5000);
