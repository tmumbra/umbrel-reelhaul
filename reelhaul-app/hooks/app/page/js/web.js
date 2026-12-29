// The web page: Reelhaul in a browser, for whoever wants to watch, and the base of the app for
// Apple TV. The menu is on top, and the title you point at fills the screen. No downloads, no
// deleting, no settings.
import {getStatus, mention, onStatus, send} from './api.js';
import {icon} from './art.js';
import {startArrows} from './arrows.js';
import {awake, beckon, startAlive} from './alive.js';
import {
  all, ARRIVES, button, byId, comeIn, count, fitTitles, headline, long, make, onEnd, wait
} from './dom.js';
import {
  again as renew, audition, faceOf, glow, glowLight, printed, speaks, startHolo, together, warm
} from './holo.js';
import {mark} from './loom.js';
import {
  books,
  bookStage,
  bookTile,
  findBooks,
  freshBooks,
  listening,
  bookTools,
  showBooks,
  wideBook
} from './books.js';
import {albumTile, findAlbums, firstScene, freshMusic, hush, showMusic} from './music.js';
import {attempt} from './notice.js';
import {bare, cover, later, nameOf, posterOf, sharp, wide, wideStream} from './pictures.js';
import {canPlay, closePlayer, isPlaying, playAddress, showLive, showPlayer} from './player.js';
import {remoteCard} from './remote.js';
import {ACROSS, rowsOf, sentence} from './rows.js';
import {only, scene} from './scenes.js';
import {rank, seeking, shutSeek, startSeek} from './seek.js';
import {corner} from './seventies.js';
import {out, spin, spinning, startSpin} from './spin.js';
import {about as tell} from './theatre.js';
import {entries, reload, store} from './store.js';
import {setTheme, showTheme, theme} from './theme.js';
import {closeWall, showWall} from './wall.js';
import {swapFor, travel} from './travel.js';

const PAGES = {
  home: {name: 'Home', picture: 'overview', show: showHome},
  movie: {name: 'Movies', show: () => showAll('movie')},
  tv: {name: 'TV shows', show: () => showAll('tv')},
  live: {name: 'Streams', show: showStreams},
  music: {name: 'Music', show: () => showMusic({fill, lonely, empty, card, settle})},
  books: {name: 'Audiobooks', show: () => showBooks({fill, lonely, empty, card, settle})},
};
let last = 'home', letGo = new Map(), halves = [], places = {}, done = new Set(), mine = [],
    taste = {kinds: {}, faces: {}}, cameFrom = 'home';
// the picture that flies to the next page, the place on the page before, and the films left
// half-way in this visit
let leap = null, was = new Map(), stopped = new Map();

// ---------- pieces ----------
const playable = entry => entry.files.filter(file => canPlay(file) && !file.worse && !file.extra);
const inOrder = files => [...files].sort((a, b) => a.season - b.season || a.episode - b.episode);
/** What can be watched: the disk and Put.io as one. What is on both is played from the disk. */
const titles = kind => entries(
                         file => file.kind === kind && canPlay(file), true
).filter(entry => playable(entry).length);
// its own page: the poster, the story and Play
const pageOf = ({kind, title}) =>
  (kind === 'tv' ? '#show/' : '#movie/') + encodeURIComponent(title);
const head = (title, text, ...end) => make(
  'div', 'head beside', make('div', '', make('h1', '', title), make('p', 'dim', text)), ...end
);
const row = (name, className, cards) =>
  (cards.length ? [make('h2', 'row-name', name), make('div', className, ...cards)] : []);
const episodeName = ({season, episode}) =>
  `${season ? `Season ${season}` : 'Specials'}, Episode ${episode}`;

// ---------- the picture behind everything ----------
let soon = 0, near = null, mouse = '', rolled = 0;
addEventListener('scroll', () => (rolled = Date.now()), {passive: true});
/** A record or a book: its own sleeve when it has one, else its drawing. */
const sleeveOf = (id, drawing, sleeve) => ({
  id,
  pictures: [...(sleeve ? [sleeve] : []), printed(drawing)],
  sure: !sleeve,
  strict: true
});
/** It fills the screen. `own` is its own page, and else it ends above a row. */
function fill(id, drawing, own, sleeve) {
  lonely();
  glow(sleeveOf(id, drawing, sleeve), own, !own);
}

/** Something without a picture of its own has one thing behind it, so it never looks forgotten. */
function lonely(thing) {
  awake(null);
  document.body.toggleAttribute('data-lonely', Boolean(thing));
  if (thing)
    glow({id: 'only ' + thing, pictures: [printed(only(thing))], sure: true}, true);
}

/**
 * What an empty page says. In the app on the Mac the button leads to where the first one comes
 * from: a page of the back office, or a folder.
 */
const FIRSTS = {
  home: [
    'The film starts in five, four, three', 'Your seat is taken. By you',
    'Everything is ready: the lights, the screen, the seat. All it needs is a film.',
    'Bring the first film', '#download'
  ],
  movie: [
    'The popcorn is losing its patience', 'It pops. You pick',
    'Put a film in your Movies folder. Look at the state of this place.', 'Find a film', '#download'
  ],
  tv: [
    'Twenty sets and nothing on', 'They are all watching you',
    'Put a show in your TV folder, and they will finally look the other way.', 'Find a show',
    '#download'
  ],
  live: [
    'Anybody out there?', 'One light, looking for a channel',
    'Add a stream, and the lighthouse can finally take a night off.', 'Add a channel', '#live'
  ],
  music: [
    'It has been turning since 1974', 'Just drop the needle',
    'Put some songs in your Music folder. The neighbours had it too quiet.',
    'Open the Music folder', 'music'
  ],
  books: [
    'She has read everything twice', 'Who, who, who reads tonight?',
    'Put a book in your Audiobooks folder, and close your eyes. She keeps hers open.',
    'Open the Audiobooks folder', 'books'
  ],
  playlist: [
    'Taped by you, with love', 'The floor is all yours',
    'Empty, like the dance floor at seven. Somebody has to start.'
  ],
};

/**
 * A page with nothing on it yet: one living scene over the whole page, a few words and one button.
 * `kick` and `buttons` only when the page has its own.
 */
function empty(name, kick, buttons) {
  const [first, title, tale, press, where] = FIRSTS[name], content = byId('content');
  // it is there already
  if (!buttons && content.querySelector('.first')?.dataset.scene === name) return;
  const onward = () =>
    (where[0] === '#' ? (location.href = './' + where)
                      : attempt(() => send('reveal', {folder: store.status.folders[where]})));
  const all = buttons ||
    [document.body.dataset.mac
       ? button('button go', press, onward)
       : button('button go', 'Jiggle the antenna', () => location.reload())];
  Object.assign(all[0], {
    onpointerenter: () => beckon(true),
    onfocus: () => beckon(true),
    onpointerleave: () => beckon(false),
    onblur: () => beckon(false)
  });
  const words = make(
    'section', 'stage first', make('p', 'kick', kick || first), headline(title),
    make('p', 'about', tale), make('div', 'actions', ...all)
  );
  words.dataset.scene = name;
  lonely();
  document.body.toggleAttribute('data-lonely', true);
  settle();
  glow(null);
  content.replaceChildren(words);
  awake(name, words);
}

const postersOf = entry =>
  [posterOf(entry),
   'api/art?' + new URLSearchParams({key: inOrder(playable(entry))[0].key, what: 'poster'})];
/**
 * The best close-up out of the film, when the poster has nobody to look at. A poster knows best who
 * the film is about: out of the film itself it may be anybody.
 */
const starOf = entry => {
  const id = nameOf(entry), star = taste.stars?.[id], printed = taste.faces[id];
  // nobody looked at its new poster yet
  if (!printed && taste.again?.includes(id)) return;
  return printed?.[2] >= .12 || printed && !star?.[3] ? undefined : star;
};
/** For a wide card: a picture out of the film, also when the hologram comes from the poster. */
const shotsOf = entry => {
  const id = nameOf(entry), shot = taste.stars?.[id]?.[0] || taste.scenes?.[id];
  return shot ? ['api/shot?id=' + shot] : [];
};
/** These have no poster. Until a picture out of the film is chosen, their drawing stands in. */
const plain = new Set();
const drawnOf = ({title}) => printed(scene(title, 1600, 0));
function filmOf(entry) {
  const id = nameOf(entry), star = starOf(entry), pictures = postersOf(entry),
        known = star || (taste.faces[id] || taste.asked?.includes(id)) && taste.letters?.[id];
  if (!star && plain.has(id))
    return {
      id,
      name: entry.title,
      entry,
      pictures: [drawnOf(entry)],
      sure: true,
      strict: true,
      picture: () => bare(entry.title, pictures),
    };
  return {
    id,
    name: entry.title,
    entry,
    pictures: star ? ['api/shot?id=' + star[0]] : pictures,
    face: star ? (star[3] ? star.slice(1, 5) : undefined)
        : taste.faces[id] || (app ? undefined : taste.was?.[id]),
    bars: star?.slice(5),
    letters: star ? undefined : taste.letters?.[id],
    printed: taste.faces[id],
    lost: () => lost(entry, star),
    hold: app && !known ? performance.now() + 1500 : 0,
    sure: star ? !star[3] : taste.asked?.includes(id),
    picture: () => bare(entry.title, pictures),
    seen: star ? null : src => findFace(entry, src),
    nobody: star || app ? null : () => nobody(entry),
  };
}

/**
 * A picture is gone. When another screen chose a better one, the poster stands in for it, and the
 * drawing stands in for a poster.
 */
function lost(entry, star) {
  const id = nameOf(entry);
  if (taste.stars?.[id] !== star) return;
  if (star) {
    delete taste.stars[id];
  } else {
    plain.add(id);
    later(
      postersOf(entry)[0], () => (plain.delete(id), renew(filmOf(entry))), () => nobody(entry, true)
    );
  }
  renew(filmOf(entry));
}

/**
 * Nobody looks at you from this poster, so the server may look into the film, when it has nothing
 * else to do.
 */
function nobody(entry, sure) {
  const id = nameOf(entry), again = taste.again?.includes(id);
  if (again) taste.again = taste.again.filter(each => each !== id);
  if (told.has(id) && !again || taste.asked?.includes(id)) return;
  told.add(id);
  if (sure) (taste.asked ||= []).push(id);
  mention(
    'casting', {kind: entry.kind, title: entry.title, year: entry.year || '', ...sure && { sure }}
  );
}

/** The film behind the page, or on a page full of posters only the light. */
const alive = (entry, at_once) =>
  (lonely(), entry ? glow(filmOf(entry), at_once, !at_once) : glowLight());

/**
 * The app on the Mac can find a face on a poster, and the letters. A browser takes what a Mac or an
 * Apple TV found before, or looks for the face itself (faces.js).
 */
const app = window.webkit?.messageHandlers?.reelhaul, sought = new Map(), told = new Set();
function findFace(entry, src) {
  const id = nameOf(entry);
  if (!app || looked(id) || sought.has(id))
    return faceOf(id, taste.faces[id] || (app ? undefined : taste.was?.[id]));
  sought.set(id, entry);
  app.postMessage({face: id, picture: src});
}
/** Somebody looked at this poster: for a face, and for its letters. */
const looked = id => (taste.faces[id] || taste.asked?.includes(id)) && taste.letters?.[id];
addEventListener('face', ({detail: {id, at, letters}}) => {
  const entry = sought.get(id);
  if (!entry) return;
  const about = {kind: entry.kind, title: entry.title, year: entry.year || ''};
  if (Array.isArray(letters)) {
    (taste.letters ||= {})[id] = letters;
    mention('taste/letters', {...about, letters});
    if (!starOf(entry)) renew({id, letters});
  }
  if (taste.faces[id] || taste.asked?.includes(id)) return faceOf(id, taste.faces[id] || null);
  if (!Array.isArray(at)) return faceOf(id, null), nobody(entry, true);
  taste.faces[id] = at;
  faceOf(id, at);
  mention('taste/face', {...about, face: at});
});

const pause = seconds => wait(seconds * 1000);
const quietly = async seconds => {
  do await pause(seconds); while (isPlaying() || document.hidden || spinning());
};

/**
   The app on the Mac also looks at the other posters, one after the other and only while no film
   runs, so every screen in the house knows where the faces are. Then it chooses the stars among the
   pictures the server took. A browser does that only for those that waited long, in a house without
   a Mac or an Apple TV.
 */
async function lookAround() {
  await pause(app ? 8 : 40);
  for (;; await pause(900)) {
    for (const entry of app ? [...titles('movie'), ...titles('tv')] : []) {
      const id = nameOf(entry), addresses = postersOf(entry), image = new Image();
      if (looked(id) || sought.has(id)) continue;
      await quietly(1);
      image.onload = () => findFace(entry, image.src);
      image.onerror = () => addresses.length && (image.src = addresses.shift());
      image.onerror();
    }
    for (const id of app ? Object.keys(taste.casting || {}) : taste.late || []) {
      const entry = [...titles('movie'), ...titles('tv')].find(each => nameOf(each) === id),
            shots = (taste.casting[id] || []).map(shot => 'api/shot?id=' + shot);
      if (!entry || !shots.length || auditions.has(id)) continue;
      await quietly(app ? 4 : 10);
      auditions.set(id, entry);
      if (app)
        app.postMessage({cast: id, shots: shots.map(each => new URL(each, location).href)});
      else
        await audition(shots).then(
          star => chosen(id, star.shot, star.face), () => auditions.delete(id)
        );
    }
  }
}
const auditions = new Map();
function chosen(id, shot, face) {
  const entry = auditions.get(id), number = taste.casting?.[id]?.[shot];
  auditions.delete(id);
  if (!entry || !taste.casting?.[id]) return;
  delete taste.casting[id];
  // a scene never takes the place of somebody
  if (number && (face[2] || !taste.stars?.[id])) (taste.stars ||= {})[id] = [number, ...face];
  mention('casting/star', {
    kind: entry.kind,
    title: entry.title,
    year: entry.year || '',
    ...number && { shot: number, face }
  });
}
addEventListener('star', ({detail: {id, shot, at}}) => chosen(id, shot, at));

/** The first letter begins exactly at the edge, whatever its shape is. */
const pen = document.createElement('canvas').getContext('2d'), airs = new Map();
function air(letter, font) {
  const name = letter + font;
  if (!airs.has(name)) {
    pen.font = font;
    airs.set(name, pen.measureText(letter).actualBoundingBoxLeft);
  }
  return airs.get(name);
}

function edge() {
  const words = '.kick, .stage h1, .about, .story, .row-name, .tile > b, .tile > .dim';
  // first look at all of them, then move them: the page is laid out once
  [...all(`#content :is(${words})`)].map(each => {
    const letter = each.textContent.trim()[0];
    if (!letter) return () => {};
    const {fontWeight, fontSize, fontFamily} = getComputedStyle(each),
        left = `${air(letter, `${fontWeight} ${fontSize} ${fontFamily}`)}px`;
    return () => (each.style.marginLeft = left);
  }).forEach(move => move());
}
// before anybody sees it, and once more when the letters have their size
const settle = () =>
  (queueMicrotask(() => (fitTitles(), edge())),
   requestAnimationFrame(() => requestAnimationFrame(edge)));

/**
 * A card. Point at it, and its title takes the screen; press it, and its page opens. An episode
 * plays.
 */
function card(address, picture, title, text, point) {
  const element = make('a', 'tile', picture, make('b', '', title), make('span', 'dim', text));
  element.href = address;
  const look = () => {
    clearTimeout(soon);
    // not for every card the mouse flies over
    soon = setTimeout(() => element.isConnected && scrollY < 260 && point(), 80);
  };
  // only when the hand moves the mouse. A page that glides under a mouse that lies still changes
  // nothing
  element.onpointermove = event => {
    const spot = event.screenX + ' ' + event.screenY, moved = spot !== mouse;
    mouse = spot;
    if (event.pointerType !== 'mouse' || !moved || near === element
        || Date.now() - rolled < 250) return;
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

const about = entry =>
  (entry.kind === 'movie' ? entry.year || 'Movie' : count(playable(entry).length, 'episode'));
/**
 * Year, length and kind in one line, and the story under it. Both come from the server; the story
 * may come a moment later.
 */
function facts(entry, line, tale) {
  const file = inOrder(playable(entry))[0], next = nextOf(entry), known = [
    about(entry), entry.kind === 'movie' && file.minutes && long(file.minutes),
    entry.kind === 'tv' && next !== file && episodeName(next)
  ];
  const write = genres =>
    (line.textContent = [...known, genres.join(', ')].filter(Boolean).join('  \u00b7  '));
  write([]);
  tale.classList.add('waiting');
  const began = performance.now();
  tell(file.key).then(({story = '', genres = []}) => {
    write(genres);
    tale.textContent = story;
    // the words are on the screen already when it is late, and they stay where they are
    tale.classList.toggle('waiting', performance.now() - began > 600);
    settle();
    if (tale.scrollHeight > tale.clientHeight + 3) wholeStory(tale);
  });
}

/** The first lines tell what it is about. One press gives the rest, and one more folds it again. */
function wholeStory(tale) {
  tale.classList.add('long');
  tale.title = 'The whole story';
  tale.onclick = () => (tale.title = tale.classList.toggle('whole') ? 'Enough' : 'The whole story');
}

/**
 * How far this file is: {part, left} in minutes, or nothing. The server keeps it, so every screen
 * knows it.
 */
function placeOf({key}) {
  const [at, duration] = places[key] || [];
  return at && duration ? {part: at / duration, left: Math.max(1, Math.round((duration - at) / 60))}
                        : null;
}

const isSeen = file => done.has(file.key) || (file.seen && !places[file.key]);
/**
 * The episode to go on with: the one that was left half-way, else the one after the last one seen,
 * else the first.
 */
function nextOf(entry) {
  const files = inOrder(playable(entry)),
        half = halves.find(each => each.title === entry.title && each.kind === entry.kind);
  return files.find(({key}) => key === half?.key) || files.findLast(({key}) => places[key]?.[0])
    || files[files.findLastIndex(isSeen) + 1] || files[0];
}

/** What the big title says and does: Play goes on exactly where it stopped. */
function plan(entry) {
  const next = nextOf(entry), place = placeOf(next), isShow = entry.kind === 'tv',
        started = isShow && playable(entry).some(isSeen);
  return {
    title: entry.title,
    next,
    place,
    address: playAddress(next, true),
    kick: place && stopped.has(nameOf(entry))
      ? (stopped.get(nameOf(entry)) ? 'You said you’d be back' : 'You’ll be back')
      : place   ? `${count(place.left, 'minute')} to the truth`
      : started ? 'It got good right here'
      : isShow  ? 'Just one episode. Sure'
                : 'Movie night',
    press: place || started ? 'Go on' : 'Play'
  };
}

/** The words over the big picture. On the title's own page there is no button to that page. */
let redrawn = false;  // the same page once more, so nothing may move
const opened = new Map();  // the season that somebody chose on the page of a show
function stage(entry, own = false) {
  if (entry.set) return setStage(entry, own);
  const {title, kick, press, address, next, place} = plan(entry);
  const play = make('a', 'button go', icon('play'), press);
  play.href = address;
  const again =
          Object.assign(make('a', 'button', 'Be kind, rewind'), {href: playAddress(next) + '/new'}),
        more = Object.assign(make('a', 'button', 'Tell me more'), {href: pageOf(entry)}),
        line = make('p', 'about'), tale = make('p', 'story');
  facts(entry, line, tale);
  alive(entry, own);
  settle();
  const scene = make(
    'section', 'stage', make('p', 'kick', kick), headline(title), line, tale,
    make(
      'div', 'actions', play,
      ...(own ? [...(place ? [again] : []), saver(entry), ...parting(entry), ...talker(entry)] : [
        more
      ])
    )
  );
  if (own && !redrawn) {
    // the words come together with their story, so nothing moves up or down afterwards. They do not
    // wait long
    scene.classList.add('hush');
    Promise.race(
             [tell(inOrder(playable(entry))[0].key).catch(() => {}), pause(.6)]
    ).then(() => scene.classList.remove('hush'));
  }
  if (own && entry.kind === 'tv') remind(scene, line, next);
  return scene;
}

/**
 * The poster says one line of its film, only when somebody asks. Without a line there is no
 * button.
 */
function talker(entry) {
  const id = nameOf(entry), [name, light] = taste.speaks?.[id] || [];
  if (!name) return [];
  const press = button('button', 'You talkin’ to me?', () => {
    if (voice) return shutUp();
    const goOn = hush(), line = new Audio('api/speak?id=' + name);
    // always as wide, so the button beside it stays
    press.style.width = `${press.getBoundingClientRect().width}px`;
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

/**
 * Three lines about the episodes before this one, for whoever was away. They take the place of the
 * story, so nothing moves.
 */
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

/**
 * Takes a film or show out of the unfinished ones. The film stays, and so does its place. Another
 * press takes it back.
 */
function parting(entry) {
  const id = `${entry.kind}:${entry.title}`, mineOnly = half => `${half.kind}:${half.title}` === id;
  if (!halves.some(mineOnly) && !letGo.has(id)) return [];
  const press = button('button', '', () => {
    const on = !letGo.has(id);
    if (on) {
      letGo.set(id, halves.filter(mineOnly));
      halves = halves.filter(half => !mineOnly(half));
    } else {
      halves = [...letGo.get(id), ...halves];
      letGo.delete(id);
    }
    look();
    mention('letgo', {id, on});
  });
  const say = make('span', 'both'),
        names = ['Remove from unfinished', 'Put it back'].map(name => make('span', '', name));
  const look = () =>
    names.forEach((name, i) => name.toggleAttribute('data-off', i !== Number(letGo.has(id))));
  say.append(...names);  // both lie on each other, so the button is always as wide
  press.append(say);
  look();
  return [press];
}

/** For Sunday: it waits on the first page, on every screen. */
function saver(entry) {
  const id = `${entry.kind}:${entry.title}`;
  const element = button('button saver', '', async () => {
    const on = !mine.includes(id);
    mine = on ? [id, ...mine] : mine.filter(each => each !== id);
    look();
    await mention('list', {id, on});
  });
  // both lie on each other, so the button is always as wide
  const say = make('span', 'both'),
        names = ['+ Save it for Sunday', 'Saved for Sunday'].map(name => make('span', '', name));
  const look = () => {
    const on = mine.includes(id);
    names.forEach((name, i) => name.toggleAttribute('data-off', i !== Number(on)));
    element.setAttribute('aria-pressed', on);
  };
  say.append(...names);
  element.append(say);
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
  bookTools({fill, lonely, empty, card, settle});
  const films = titles('movie'), shows = titles('tv'), known = [...films, ...shows],
        taken = new Set();
  if (!known.length && !books.length && !odd().length) return empty('home');
  const going = goingOn(known);
  going.forEach(([, entry]) => taken.add(entry));  // every film has one place on the page
  const free = list => foldersOf(newest(list.filter(entry => !taken.has(entry))), known),
        take = list =>
          (list.forEach(entry => (entry.set || [entry]).forEach(each => taken.add(each))), list);
  const recent = take(free(known).slice(0, 4)),
        later = take(mine.map(id => known.find(entry => `${entry.kind}:${entry.title}` === id))
                       .filter(entry => entry && !taken.has(entry))
                       .slice(0, ACROSS));
  const first = recent[0] || going[0]?.[1];
  let words = first ? stage(first)
    : books.length  ? bookStage(books[0])
                    : head('Home', 'Nothing here yet. The popcorn can wait');
  let now = first;
  const point = entry => () => {
    if (entry === now) return;
    now = entry;
    const next = stage(entry);
    words.replaceWith(next);
    words = next;
  };
  const goOn = ([half, entry]) => goOnTile(half, entry, point(entry));
  byId('content').replaceChildren(
    words,
    make(
      'div', 'rows',
      ...row(
        'Fresh off the reel', 'row-of-wides', recent.map(entry => freshTile(entry, point(entry)))
      ),
      ...row('Where were we?', 'row-of-wides', going.map(goOn)),
      ...row('Saved for Sunday', 'row-of-posters', later.map(titleTile)),
      ...row(
        'The popcorn is ready', 'row-of-posters', take(free(films).slice(0, ACROSS)).map(titleTile)
      ),
      ...row('One more episode', 'row-of-posters', free(shows).slice(0, ACROSS).map(titleTile)),
      ...row(
        'Odd ones', 'row-of-wides',
        odd().slice(0, 8).map(
          file => card(
            playAddress(file, true), wide('cover wide', file.title), file.title,
            file.minutes ? long(file.minutes) : 'Video', () => {}
          )
        )
      ),
      ...row('Read to me, I’m tired', 'row-of-wides', [
        ...new Set([...listening(), ...books])
      ].slice(0, 4).map(book => wideBook(book, () => {})))
    )
  );
  soonAlive(
    [...recent.map(each => (each.set ? each.set[0] : each)), ...going.map(([, entry]) => entry)]
  );
}

/**
 * The holograms of what is on the first screen are ready before anybody points at them: one after
 * the other, and only while this page is still there. The first record of Music comes last.
 */
async function soonAlive(entries) {
  const page = byId('content').firstElementChild;
  for (const entry of [...entries, null]) {
    await pause(.5);
    if (!byId('content').querySelector('.rows') || last !== 'home' || document.hidden || isPlaying()
        || !page)
      return;
    const record = !entry && firstScene();
    if (entry || record) warm(entry ? filmOf(entry) : sleeveOf(...record));
  }
}

/** The videos that are no movie and no show: the wedding, the dog, the holiday. */
const odd = () => store.files.filter(file => file.kind === 'other' && canPlay(file));

/** What came last comes first. */
function newest(list) {
  const age = new Map(store.files.map((file, at) => [file, at])),
        since = entry =>
          entry.files.reduce((last, {created = ''}) => (created > last ? created : last), ''),
        place = entry => Math.min(...entry.files.map(file => age.get(file)));
  return list.map(entry => [since(entry), place(entry), entry])
    .sort(
      (a, b) =>
        (a[0] === b[0]   ? a[1] - b[1]
           : a[0] < b[0] ? 1
                         : -1)
    )
    .map(([, , entry]) => entry);
}

/** The unfinished ones, the newest first. Many films never push the newest show away. */
function goingOn(known) {
  const entryOf = ({title, kind}) =>
    known.find(entry => entry.title === title && entry.kind === kind);
  const all = halves.map(half => [half, entryOf(half)]).filter(pair => pair[1]),
        four = all.slice(0, 4), show = all.find(([{kind}]) => kind === 'tv');
  return show && !four.includes(show) ? [...four.slice(0, 3), show] : four;
}
/** Something half-watched: its wide picture, how far it is, and what is left. */
function goOnTile(half, entry, point = () => {}) {
  const picture = wide('cover wide full', half.title, null, true, shotsOf(entry)),
        place = placeOf(half);
  barOn(picture, half);
  const tile = card(
    pageOf(half), picture, half.title,
    [half.kind === 'tv' && episodeName(half), place && `${place.left} min left`].filter(
                                                                                  Boolean
    ).join('  \u00b7  '),
    point
  );
  tile.dataset.film = nameOf(entry);
  return tile;
}

/**
 * Films that belong together are one folder: {kind, title, files, set: [films in the order they
 * came out]}. It stands where its first film stood, and `all` is where the rest of its series comes
 * from.
 */
function foldersOf(list, all = list) {
  const sets = new Map(),
        seriesOf = entry => entry.kind === 'movie' && taste.families?.[nameOf(entry)];
  for (const entry of list)
    if (seriesOf(entry)) sets.set(seriesOf(entry), [...(sets.get(seriesOf(entry)) || []), entry]);
  // a folder has every film of its series in it, also the one somebody is half-way through
  const folders = new Map([...sets].filter(([, some]) => some.length > 1).map(([title]) => {
    const set = all.filter(entry => seriesOf(entry) === title);
    set.sort((a, b) => (a.year || '9') - (b.year || '9') || a.title.localeCompare(b.title));
    return [title, {kind: 'movie', title, year: '', set, files: set.flatMap(each => each.files)}];
  }));
  return [...new Set(list.map(entry => folders.get(seriesOf(entry)) || entry))];
}

const folderNamed = name =>
  foldersOf(titles('movie')).find(({title, set}) => set && title === name);
const setPage = ({title}) => '#set/' + encodeURIComponent(title);
const yearsOf = set => [...new Set([set[0].year, set.at(-1).year].filter(Boolean))].join(' to ');

/** What came last, with its wide picture. A folder shows its newest film. */
function freshTile(entry, point = () => {}) {
  const {title, set} = entry, shown = set ? newest(set)[0] : entry;
  const picture = wide(
    'cover wide full', shown.title, inOrder(playable(shown))[0], true, shotsOf(shown)
  );
  if (set) picture.append(many());
  const tile = card(
    set ? setPage(entry) : pageOf(entry), picture, title, set ? yearsOf(set) : about(entry), point
  );
  if (set) tile.setAttribute('aria-label', `${title}, ${count(set.length, 'film')}`);
  tile.dataset.film = set ? 'set:' + title : nameOf(entry);
  return tile;
}

/** The sign of a folder, or it looks like one film. */
const many = () => make('span', 'many', icon('group'));

/** A folder: the posters of its first films, one behind the other. The first film lies on top. */
function folderTile(entry) {
  const {title, set} = entry;
  const box = make(
    'span', 'cover poster tall family' + (set.length === 2 ? ' two' : ''),
    ...set.slice(0, 3).map(each => cover('poster', each.title, each.files, each)),
    many()
  );
  const tile = card(setPage(entry), box, title, '', () => {});
  tile.classList.add('alone');
  tile.setAttribute('aria-label', `${title}, ${count(set.length, 'film')}`);
  tile.dataset.film = 'set:' + title;
  return tile;
}

/** The words over a folder, with the picture of the film that is next. Which one it is, you say. */
function setStage({title, set}, own) {
  const next = set.find(each => placeOf(nextOf(each)))
    || set.find(each => !playable(each).some(isSeen)) || set[0];
  const pick = make('a', 'button go', 'Take your pick');
  pick.href = setPage({title});
  alive(next, own);
  settle();
  return make(
    'section', 'stage', make('p', 'kick', 'The whole family'), headline(title),
    make(
      'p', 'about', [count(set.length, 'film'), yearsOf(set)].filter(Boolean).join('  \u00b7  ')
    ),
    ...(own ? [] : [make('div', 'actions', pick)])
  );
}

/** A folder that was opened: every film of it, in the order they came out. */
function showSet(name) {
  const entry = folderNamed(name);
  if (!entry) return swapFor('#movie');
  const back = button('back', icon('back'), goBack);
  back.append('Back to ' + PAGES[cameFrom].name);
  byId('content').replaceChildren(
    back, make('div', 'title-page of-set', setStage(entry, true)),
    make('div', 'rows', ...row('In the right order', 'row-of-posters', entry.set.map(titleTile)))
  );
  settle();
}

/** A poster says its own name. Nothing plays by itself: first its page. */
function titleTile(entry) {
  if (entry.set) return folderTile(entry);
  const tile = card(
    pageOf(entry), cover('poster', entry.title, entry.files, entry), entry.title, '',
    () => warm(filmOf(entry))
  );
  tile.classList.add('alone');
  tile.setAttribute('aria-label', entry.title);
  tile.dataset.film = nameOf(entry);
  return tile;
}

/**
 * The kinds one under the other. Each has a sentence from a film as its name, and every day another
 * one.
 */
function showAll(kind) {
  const list = newest(titles(kind)),
        kindsOf = entry =>
          (entry.set ? [...new Set(entry.set.flatMap(kindsOf))] : taste.kinds[nameOf(entry)] || []);
  if (!list.length) return empty(kind);
  alive(null);
  // every film has one place on the page, and the first row always has wide pictures
  const going = goingOn(list),
        rest = foldersOf(list.filter(entry => !going.some(pair => pair[1] === entry)), list),
        first = going.length ? ACROSS : 4;
  const content = make(
    'div', 'rows',
    ...row(
      sentence(kind, 'Go on where you stopped'), 'row-of-wides',
      going.map(([half, entry]) => goOnTile(half, entry))
    ),
    ...row(
      'Fresh off the reel', going.length ? 'row-of-posters' : 'row-of-wides',
      rest.slice(0, first).map(entry => (going.length ? titleTile(entry) : freshTile(entry)))
    ),
    ...rowsOf(
      rest.slice(first), kindsOf
    ).flatMap(([name, films]) => row(sentence(kind, name), 'row-of-posters', films.map(titleTile)))
  );
  byId('content').replaceChildren(content);
  settle();
}

/**
 * The page of one title: the poster in colour, what it is, and Play. Under it the episodes, or
 * more movies.
 */
function showOne(title, kind) {
  const entry = titles(kind).find(each => each.title === title);
  if (!entry) return swapFor('#' + kind);
  const files = inOrder(playable(entry)), seasons = [...new Set(files.map(({season}) => season))];
  const back = button('back', icon('back'), goBack);
  back.append('Back to ' + (folder ? decodeURIComponent(folder.slice(5)) : PAGES[cameFrom].name));
  const now = nextOf(entry), grid = make('div', 'row-of-wides'), tabs = make('div', 'season-tabs');
  const one = file => {
    const picture = wide('cover wide', title, file), place = placeOf(file),
        element = card(playAddress(file, true), picture, `Episode ${file.episode}`, '', () => {});
    if (isSeen(file)) picture.append(make('span', 'seen', icon('check')));
    barOn(picture, file);
    if (file === now && (place || files.some(isSeen))) picture.append(
        make('span', 'you-are', 'You are here'));
    element.classList.add('tells');
    tell(files[0].key).then(({episodes = {}}) => {
      const {name, story} = episodes[`${file.season}.${file.episode}`] || {};
      if (name) element.querySelector('b').textContent = `${file.episode}. ${name}`;
      element.querySelector('.dim').textContent = [place && `${place.left} min left`, story]
          .filter(Boolean).join('  \u00b7  ') || (isSeen(file) ? 'Seen it' : '');
    });
    return element;
  };
  const seasonName = season => (season ? `Season ${season}` : 'Specials');
  const showSeason = season => {
    opened.set(title, season);
    [...tabs.children].forEach((tab, i) => tab.setAttribute('aria-pressed', seasons[i] === season));
    grid.replaceChildren(...files.filter(file => file.season === season).map(one));
  };
  if (kind === 'tv') {  // it opens on the season you are in
    tabs.append(...seasons.map(season => button('', seasonName(season), () => showSeason(season))));
    showSeason(redrawn && seasons.includes(opened.get(title)) ? opened.get(title) : now.season);
  }
  const others = newest(titles(kind)).filter(each => each.title !== title),
        alike = taste.kinds[nameOf(entry)] || [], family = taste.families?.[nameOf(entry)],
        kin = each => Boolean(family) && taste.families[nameOf(each)] === family;
  const near = each =>
    kin(each) || (taste.kinds[nameOf(each)] || []).some(one => alike.includes(one));
  const under = [
    ...(
      kind === 'tv'
        ? [seasons.length > 1 ? tabs : make('h2', 'row-name', seasonName(seasons[0])), grid]
        : []
    ),
    ...row(
      'Also worth the popcorn', 'row-of-posters',
      [
        ...others.filter(kin), ...others.filter(each => near(each) && !kin(each)),
        ...others.filter(each => !near(each))
      ].slice(0, ACROSS)
        .map(titleTile)
    )
  ];
  byId('content').replaceChildren(
    back, make('div', 'title-page', cover('poster', title, entry.files, entry), stage(entry, true)),
    make('div', 'rows', ...under)
  );
  land();
}

const FLIGHT = 420;
/** The picture of the card that was pressed glides to its place on the page of the film. */
function land() {
  const from = leap, poster = byId('content').querySelector('.title-page .poster');
  leap = null;
  if (!from?.rect || !poster || spinning()
      || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return;
  const flying =
          from.wide ? cover('poster', from.entry.title, from.entry.files, from.entry) : from.copy,
        to = poster.getBoundingClientRect();
  const at = ({left, top, width, height}) =>
    ({left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`});
  flying.id = 'flying';
  Object.assign(flying.style, at(to));
  document.body.append(flying);
  poster.style.opacity = 0;
  byId('content').querySelector(
                   '.title-page .stage'
  ).animate([{opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}], {
    duration: FLIGHT,
    easing: 'ease-out'
  });
  const glide = {duration: FLIGHT, easing: 'cubic-bezier(.22,.8,.24,1)'};
  flying.animate([at(from.rect), at(to)], glide).finished.catch(() => {}).then(() => {
    poster.style.opacity = '';
    flying.remove();
  });
}

/** Before the page changes: where this picture is now. */
function takeOff(picture, entry) {
  if (!picture || !entry) return;
  leap = {
    rect: picture.getBoundingClientRect(),
    copy: picture.cloneNode(true),
    wide: picture.classList.contains('wide'),
    entry
  };
}

/**
 * What fits these words: films and shows first, then the other videos, records and books. On the
 * page of the streams it is the streams.
 */
async function finds(words) {
  if (/^magnet:\?/i.test(words)) return sendHome(words);
  const go = address => () => travel(address);
  if (last === 'live') {
    const {channels} =
      await send('live', {query: words, group: '', skip: 0}).catch(() => ({channels: []}));
    return channels.map(channel => ({
                          name: channel.name,
                          text: channel.group || 'Stream',
                          picture: wideStream('cover', channel),
                          take: go('#live/' + channel.id)
                        }));
  }
  const films = [
    ...titles('movie'), ...titles('tv')
  ].map(entry => ({
          name: entry.title,
          text: [entry.year, entry.kind === 'tv' && about(entry)].filter(Boolean).join('  \u00b7  ')
            || 'Movie',
          make: () => cover('poster', entry.title, entry.files, entry),
          take: picture => (takeOff(picture, entry), travel(pageOf(entry)))
        }));
  const videos = odd().map(file => ({
                             name: file.title,
                             text: 'Video',
                             make: () => cover('poster', file.title, [file]),
                             take: go(playAddress(file, true))
                           }));
  const fits = [...films, ...videos]
                 .map((one, i) => [rank(one.name, words), i, one])
                 .filter(([at]) => at < 9)
                 .sort((a, b) => a[0] - b[0] || a[1] - b[1])
                 .map(each => each[2]);
  const tiles = (list, tile, text) =>
    list.map(each => ({
               name: each.title,
               text,
               make: () => tile(each).querySelector('.cover, .poster'),
               take: go(tile(each).getAttribute('href'))
             }));
  return [
    ...fits, ...tiles(findAlbums(words.toLowerCase()), albumTile, 'Record'),
    ...tiles(findBooks(words.toLowerCase()), bookTile, 'Audiobook')
  ].slice(0, 40)
    .map(one => ({...one, picture: one.make()}));
}

/**
 * Found something on the phone? Its magnet link goes to the machine at home, which downloads it.
 */
function sendHome(url) {
  const where = store.status.mac === false ? 'The Umbrel' : 'The Mac',
        line = make('p', '', `${where} can download this while you do nothing`);
  const go = button('button go', 'Send it home', async () => {
    go.disabled = true;
    if (await attempt(() => send('send', {url}))) line.textContent =
        `${where} is on it. You can sit down now`, go.remove();
    else go.disabled = false;
  });
  return make('div', 'magnet', line, go);
}

const PATIENCE = 600;  // for an answer that is nearly always there at once
async function showStreams() {
  const place = make('div');
  let asked = 0;
  const one = channel => {
    const star = button('round', icon('star'), async event => {
      event.preventDefault();
      if (await attempt(() => send('live/favourite',
          {id: channel.id, on: !channel.favourite}))) load();
    });
    star.title = channel.favourite ? 'Take off favourites' : 'Add to favourites';
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', channel.favourite);
    return make('div', 'channel-card', card('#live/' + channel.id,
        wideStream('cover wide', channel), channel.name, channel.group || 'Stream', () => {}),
        star);
  };
  /** The next ones come by themselves when you get near the last picture. */
  const further = (row, found, number) => onEnd(row, async () => {
    const more = await send('live', {query: '', group: '', skip: found.channels.length})
        .catch(() => null);
    if (!more?.channels.length || number !== asked || !row.isConnected) return;
    row.append(...more.channels.map(one));
    found.channels.push(...more.channels);
    if (found.channels.length < found.total) further(row, found, number);
    else onEnd(row);
  });
  const load = async () => {
    const number = ++asked,
          found = await send('live', {query: '', group: '', skip: 0}).catch(() => null);
    if (number !== asked || !place.isConnected) return;
    if (!found) return place.replaceChildren(
        make('p', 'dim', 'The antenna fell off the roof. Jiggle it'));
    if (!found.channels.length) return empty('live');
    byId('content').querySelector('.head .dim').textContent = count(found.all, 'stream');
    byId('eyes').hidden = !found.all;
    const row = make('div', 'row-of-wides', ...found.channels.map(one));
    if (found.channels.length < found.total) further(row, found, number);
    place.replaceChildren(row);
  };
  alive(null);
  const eyes = button('', 'Four eyes', () => travel('#four'));
  eyes.id = 'eyes';
  eyes.hidden = true;
  // without a stream the lighthouse comes, and it needs no other page before it
  const top = head('Streams', ' ', eyes), show = () => (top.style.visibility = '');
  top.style.visibility = 'hidden';
  byId('content').replaceChildren(top, place);
  setTimeout(show, PATIENCE);
  load().then(show);
}

// ---------- the menu on top ----------
/**
 * The small menu right under the Settings sign. Its first line is chosen already, so two presses
 * are enough.
 */
function startMenu(place, items) {
  const sign = button('round', icon('settings'), () => (menu.hidden ? open() : close())),
        menu = make('div', 'sign-menu');
  const outside = event => menu.contains(event.target) || sign.contains(event.target) || close();
  const lines = items.map(([picture, name, press]) => {
    const line = button('', icon(picture), async () => {
      if (line.classList.contains('busy')) return;
      const said = await press(say, line);
      if (said && !menu.hidden) setTimeout(() => menu.contains(document.activeElement)
          ? close(true) : close(), 2400);
    });
    const words = make('b', '', name), say = text => (words.textContent = text);
    line.append(words);
    line.rest = () => say(name);
    return line;
  });
  const open = () => {
    lines.forEach(line => line.classList.contains('busy') || line.rest());
    menu.hidden = false;
    sign.setAttribute('aria-expanded', true);
    lines[0].focus({preventScroll: true});
    addEventListener('pointerdown', outside);
  };
  const close = back => {
    menu.hidden = true;
    sign.setAttribute('aria-expanded', false);
    removeEventListener('pointerdown', outside);
    if (back) sign.focus({preventScroll: true});
  };
  sign.id = 'sign';
  sign.title = 'Settings';
  sign.setAttribute('aria-label', 'Settings');
  sign.setAttribute('aria-expanded', false);
  menu.hidden = true;
  menu.setAttribute('aria-live', 'polite');
  menu.append(...lines);
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') close(true);
    else if (event.key === 'ArrowDown') lines[
        Math.min(lines.length - 1, lines.indexOf(document.activeElement) + 1)].focus();
    else if (event.key === 'ArrowUp') document.activeElement === lines[0] ? close(true)
        : lines[lines.indexOf(document.activeElement) - 1].focus();
    else if (!/^Arrow/.test(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
  });
  place.append(sign, menu);
}

/** Looks on the disk and at Put.io, once, because somebody asked. */
async function jiggle(say, line) {
  const names = () => new Set(
          [...titles('movie'), ...titles('tv')].flatMap(entry => entry.files.map(file => file.key))
        ),
        before = names();
  line.classList.add('busy');
  say('Hold it');
  try {
    await Promise.all([send('look', {sure: true}), pause(1.2)]);
    await getStatus();
    const fresh = [...titles('movie'), ...titles('tv')]
                    .filter(entry => entry.files.some(file => !before.has(file.key)))
                    .length,
          now = names();
    await again(fresh > 0 || [...before].some(key => !now.has(key)));
    if (fresh)
      say('There it is');
    else
      say('Same as before');
  } catch {
    say('Only snow');
  }
  line.classList.remove('busy');
  return true;
}

function drawTop() {
  for (const [id, {name}] of Object.entries(PAGES))
    byId('nav').append(Object.assign(make('a', '', make('span', '', name)), {href: '#' + id}));
  [...byId('nav').children].forEach(
    (link, i) => Object.assign(link.dataset, {page: Object.keys(PAGES)[i], name: link.textContent})
  );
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
  // in the app on the Mac this is one side, and the back office the other
  const mac = new URLSearchParams(location.search).has('mac');
  if (mac) document.body.dataset.mac = 'yes';
  startMenu(byId('right'), [
    ['antenna', 'Jiggle the antenna', jiggle],
    ...(mac ? [['work', 'Back to work', () => (location.href = './')]] : [])
  ]);
  // all measures are those of a screen of 1920 wide, and --u is one of them in this window
  const measure = () => document.documentElement.style.setProperty(
    '--u', `${document.documentElement.clientWidth / 1920}px`
  );
  new ResizeObserver(() => (measure(), settle())).observe(document.documentElement);
  measure();
  byId('top').querySelector('.logo').onclick = spin;
  startSpin(() => [...titles('movie'), ...titles('tv')]
      .filter(entry => !playable(entry).every(isSeen)).map(filmOf), ({entry}) => {
    go(pageOf(entry));
    return byId('content').querySelector('.title-page .poster');
  });
  startHolo(() => isPlaying() || spinning());
  startAlive(byId('alive'), () => isPlaying() || spinning());
  startArrows(goBack, arrive);
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || isPlaying() || document.querySelector('#wall, dialog[open]')
        || event.defaultPrevented) return;
    if (/^#(movie|show|set|music|books)\/./.test(location.hash)) goBack();
  }, true);
}

/**
 * Where the arrows lead. The page moves by one row, and not at all when the row is on the screen
 * already.
 */
let goal = 0, before = null;
for (const by of ['wheel', 'touchmove', 'pointerdown'])
  addEventListener(by, () => requestAnimationFrame(() => (goal = scrollY)), {passive: true});
function arrive(element) {
  if (!element) return;
  element.focus({preventScroll: true});
  const u = document.documentElement.clientWidth / 1920,
        most = document.documentElement.scrollHeight - innerHeight;
  const stop = each => {
    // where the page stands when this row is on top, with its name. In a longer list a little of
    // the line before stays
    const line = each.closest('.row-of-posters, .row-of-wides');
    return line && each.getBoundingClientRect().top
        + scrollY - (each.offsetTop < line.offsetTop + 40 * u ? 108 : 30) * u;
  };
  const here = stop(element),
        last = before?.isConnected && before !== element ? stop(before) : null;
  // somebody used the mouse in the meantime
  if (Math.abs(goal - scrollY) > innerHeight) goal = scrollY;
  const {top, height} = element.getBoundingClientRect(), begin = top + scrollY,
              fits = at => begin - at >= 28 * u && begin + height + 40 * u <= at + innerHeight;
  before = element;
  if (here === null || here <= 150 * u)
    goal = 0;
  else if (!fits(goal))
    goal = last !== null && last < here && fits(last) ? last : here;
  goal = Math.max(0, Math.min(goal, most));
  scrollTo({top: goal, behavior: 'smooth'});
}

let gone = '', page = '', folder = '';  // the folder this film was opened from
/** This page now, and not a moment later. */
function go(address) {
  travel(address);
  gone = location.hash;
  open();
}

const goBack = () =>
  travel((folder && /^#movie\/./.test(location.hash) && folder)
     || {music: '#music', books: '#books'}[location.hash.slice(1).split('/')[0]] || '#' + cameFrom);

function open() {
  const [name, id, how] = location.hash.slice(1).split('/');
  if (name === 'four') return showWall();
  closeWall();
  if (name === 'play' && id) {
    const file = store.files.find(({key}) => key === decodeURIComponent(id)),
          entry = file && titles(file.kind).find(each => each.title === file.title);
    if (entry) stopped.set(nameOf(entry), 0);
  }
  if (name === 'play' && id)
    return showPlayer(decodeURIComponent(id), how === 'new' ? 'new' : how === 'go');
  if (name === 'live' && id) return showLive(id);
  closePlayer();
  if (!PAGES[name] && !(['show', 'set'].includes(name) && id)) return swapFor('#home');
  const own = id && (name === 'show' ? 'tv' : name === 'movie' && 'movie');
  const deep = own || (name === 'set' && 'set');
  if (name === 'set')
    folder = location.hash;
  else if (!own)
    folder = '';
  if (!own)
    for (const each of stopped.keys()) stopped.set(each, 1);
  shutSeek(true);
  if (deep && page && !/^#(movie|show)\//.test(page))
    was.set(page, {scroll: scrollY, film: `${deep}:${decodeURIComponent(id)}`});
  if (typeof leap?.closest === 'function')
    takeOff(leap, own && titles(own).find(each => each.title === decodeURIComponent(id)));
  if (!own) leap = null;
  const fresh = page !== location.hash;
  page = location.hash;
  scrollTo(0, 0);
  goal = 0;
  last = name === 'show' ? 'tv' : name === 'set' ? 'movie' : name;
  if (!own && ['home', 'movie', 'tv'].includes(name)) cameFrom = name;
  document.title = `${PAGES[last].name}, Reelhaul`;
  if (own)
    showOne(decodeURIComponent(id), own);
  else if (deep)
    showSet(decodeURIComponent(id));
  else
    PAGES[name].show();
  // only a poster that glides to its own page has its own way there
  const flying = byId('flying');
  if (fresh && !flying) comeIn();
  if (fresh) together(flying ? FLIGHT : ARRIVES);
  all('[data-page]')
    .forEach(
      link =>
        (link.dataset.page === last ? link.setAttribute('aria-current', 'page')
                                    : link.removeAttribute('aria-current'))
    );
  corner(last === 'home' ? 'overview' : last);
  const spot = own ? null : was.get(location.hash);
  if (deep && !spot) return byId('content').querySelector('.go')?.focus({preventScroll: true});
  if (!spot) return;
  scrollTo(0, goal = spot.scroll);  // back where you were, on the film you came from
  all('#content [data-film]')
    .find(tile => (tile.dataset.film + ':').startsWith(spot.film + ':'))
    ?.focus({preventScroll: true});
  was.delete(location.hash);
}

/** Nobody loses what is being read, typed or watched because something arrived. */
const busy = () => isPlaying() || document.querySelector('#wall, dialog[open]') || seeking()
  || spinning() || (last === 'live' && location.hash === '#live')
  || (last === 'home' && scrollY < 40 && byId('content').querySelector('.stage:not(.first)'));

/** What the pages show of the files. Nothing else about them is a reason to draw a page again. */
const listed = () => JSON.stringify(store.files?.map(
    ({key, title, year, kind, season, episode, created}) =>
      [key, title, year, kind, season, episode, created]));

async function draw(status) {
  const first = !store.status, changed = status.version !== store.version,
        had = changed && !first && listed();
  // the page for the whole house: it can watch, and change nothing else
  if (status.tv) Object.assign(status, {guest: true, tv: false});
  store.status = status;
  byId('lost').hidden = true;
  // everything at once: the posters wait for this
  const [, ...news] = await Promise.all(
    [changed && reload(), freshMusic(status.sounds), freshBooks(status.sounds), first && ask()]
  );
  const fresh = news.slice(0, 2).some(Boolean);
  if (first) lookAround();
  document.querySelector('[data-page="live"]').hidden = !status.live;
  elsewhere.show(
    status.now?.title && (status.guest || status.now.where === 'cast') && !isPlaying() ? status.now
                                                                                       : null
  );
  if (!first && (changed && had !== listed() || fresh) && !busy()) {
    // something arrived, or a playlist was made on another screen
    const at = scrollY;
    redrawn = true;
    open();
    redrawn = false;
    scrollTo(0, goal = at);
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

const asKnown = () =>
  JSON.stringify([halves, places, [...done], mine, taste.kinds, taste.families,
                  taste.sharp]);
/** Where everybody stopped, what waits for Sunday, and what kind of film everything is. */
const ask = () => Promise.all([send('shelf'), send('taste').catch(() => null)])
    .then(([found, kinds]) => {
  if (kinds) {
    taste = kinds;
    for (const id of taste.sharp || []) {
      if (!sharp.has(id)) sought.delete(id);  // the face is somewhere else on the new poster
      sharp.add(id);
    }
  }
  halves = found.continuing || [];
  halves.forEach(half => letGo.delete(`${half.kind}:${half.title}`));  // somebody watched it again
  places = found.places || Object.fromEntries(
      halves.filter(half => half.at).map(half => [half.key, [half.at, half.duration]]));
  done = new Set(found.seen);
  mine = found.list || [];
}).catch(() => {});
/** The same for the page of one title, which has nothing to do with all the others. */
const asShown = title => JSON.stringify([
  halves.filter(half => half.title === title),
  store.files.filter(file => file.title === title).map(({key}) => [places[key], done.has(key)]),
  mine.filter(id => id.endsWith(':' + title)),
  ['kinds', 'families', 'stars', 'speaks'].map(
      what => Object.entries(taste[what] || {})
          .filter(([id]) => (id.slice(id.indexOf(':') + 1) + ':').startsWith(title + ':')))
]);
const again = async (sure = false) => {
  const title = decodeURIComponent(location.hash.split('/')[1] || ''), was = asShown(title),
        before = asKnown();
  await Promise.all([freshBooks(-2, true).catch(() => {}), ask()]);
  if (before === asKnown() && !sure) return;
  const [name, id] = location.hash.slice(1).split('/');
  if (!sure && id && name !== 'set' && decodeURIComponent(id) === title && was === asShown(title))
    return;
  if (spinning() || seeking() || document.getElementById('flying')) return;
  const at = document.activeElement;
  let address = at?.closest('#content')
      && (at.matches('.go') ? '.go' : at.matches('a.tile')
      && `a.tile[href="${CSS.escape(at.getAttribute('href'))}"]`);
  redrawn = true;
  if (id && name === 'set') showSet(decodeURIComponent(id));
  else if (id && ['movie', 'show'].includes(name)) showOne(decodeURIComponent(id), name === 'show'
      ? 'tv' : 'movie');
  else if (last === 'home' && scrollY < 40 && location.hash.startsWith('#home')) showHome();
  else if (['movie', 'tv'].includes(name) && scrollY < 40) showAll(name);
  else address = null;
  redrawn = false;
  if (address) byId('content').querySelector(address)?.focus({preventScroll: true});
};
// also right after a film: the page knows the new place
addEventListener('hashchange', () => /^#(home|show|movie|set)/.test(location.hash) && again());
// another screen may have gone on meanwhile
addEventListener('visibilitychange', () => !document.hidden && store.status && again());
let checking = false;
/** One question at a time: a slow server gets no second one. */
async function check() {
  if (checking) return;
  checking = true;
  await getStatus().catch(() => (byId('lost').hidden = false));
  checking = false;
}
check();
setInterval(() => document.hidden || check(), 5000);
