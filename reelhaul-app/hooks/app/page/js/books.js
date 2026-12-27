// Audiobooks: every book keeps its chapter and its second, on every screen. One bar at the bottom
// reads, and one large page is for the TV.
import {icon} from './art.js';
import {button, byId, count, headline, make, retitle} from './dom.js';
import {send} from './api.js';
import {drawScene} from './bookscenes.js';
import {drawCover, plainCover} from './covers.js';
import {addressOfSound, asleep, deleteAll, sleeveImage} from './music.js';
import {notice} from './notice.js';
import {clock, slider} from './remote.js';
import {scene} from './scenes.js';
import {number} from './sleeves.js';
import {store} from './store.js';

/** The page of the Umbrel is the back office: there nothing plays. */
const office = () => store.status?.mac === false && !document.body.dataset.web;
const web = () => Boolean(document.body.dataset.web);

/** The old classics have a cover, a scene and a line of their own. */
const CLASSICS = [
  [
    'alice', /^alice('s adventures)? in wonderland/i, ['Alice in', 'Wonderland'],
    'She only wanted to ask the rabbit what time it was.'
  ],
  [
    'days', /^around the world in (80|eighty) days/i, ['Around the World', 'in 80 Days'],
    'He bets his fortune on the train being on time. Different century.'
  ],
  [
    'dracula', /^dracula$/i, ['Dracula'],
    'Lovely castle, quiet neighbours. The host never eats with you.'
  ],
  [
    'frank', /^frankenstein/i, ['Frankenstein'],
    'A student finishes his homework, and the homework opens its eyes.'
  ],
  [
    'holmes', /sherlock holmes/i, ['Sherlock Holmes'],
    'He knows where you were this morning. It is the mud on your shoes.'
  ],
  [
    'time', /^the time machine/i, ['The Time Machine'],
    'Dinner at eight. He is a little late, by eight hundred thousand years.'
  ],
  [
    'island', /^treasure island/i, ['Treasure Island'],
    'A map, a parrot, and a cook with one leg and too many friends.'
  ],
];
const classic = ({title}) => CLASSICS.find(([, pattern]) => pattern.test(title.replace('’', "'")));
const LINES = [
  'Close your eyes. Somebody else turns the pages.',
  'Like Grandpa on the edge of the bed, but he does not fall asleep first.',
  'For the dishes, the ironing and the long way home.',
  'You always said you would read it one day. Well.', 'No glasses needed.',
  'One more chapter. It is dark anyway.'
];
const storyOf = book =>
  book.story || classic(book)?.[3] || LINES[number(book.title) % LINES.length];
const pictureOf = book =>
  (classic(book) ? drawScene(classic(book)[0]) : scene(book.title, 960, 540));

// What the server knows: the books, and for each one {part, at, when, speed, done}. Every screen
// goes on where the other one stopped.
export let books = [];
let memory = {}, version = -1, asking = -1;
/**
 * New books, a new place, or both. The place of the book that plays here is the one on this
 * screen.
 */
export async function freshBooks(wanted, always = false) {
  // asked for once, also when the next look at the server comes before the answer
  if (wanted === asking && !always) return false;
  if (!always) asking = wanted;
  const found = await send('books').catch(() => null), before = JSON.stringify([books, memory]),
        asleep = version < 0;
  if (!found) return (asking = -1), false;
  const mine = now && memory[now.book.id];
  ({books, version} = found);
  asking = version;
  memory = found.places;
  if (now) {
    memory[now.book.id] = mine || memory[now.book.id];
    now.book = books.find(({id}) => id === now.book.id) || now.book;
    now.part = Math.min(now.part, now.book.parts.length - 1);
  }
  return asleep || before !== JSON.stringify([books, memory]);
}

const all = book => book.parts.reduce((sum, part) => sum + part.length, 0);
const gone = book => {
  const place = memory[book.id];
  return !place ? 0 : place.done ? all(book)
      : book.parts.slice(0, place.part).reduce((sum, part) => sum + part.length, 0) + place.at;
};

const long = seconds => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return [minutes >= 60 && `${Math.floor(minutes / 60)} h`, minutes % 60 && `${minutes % 60} min`]
      .filter(Boolean).join(' ');
};

const started = book => gone(book) > 0 && !memory[book.id].done;
export const listening = () =>
  books.filter(started).sort((a, b) => memory[b.id].when - memory[a.id].when);
const partName = (book, part) =>
  (/^Chapter/.test(book.parts[part].name) ? book.parts[part].name
                                          : `${part + 1}. ${book.parts[part].name}`);

const coverOf = book => {
  const known = classic(book);
  return [known ? drawCover(known[0], known[2]) : plainCover(book.title),
      ...(book.cover ? [sleeveImage(book.id)] : [])];
};

export function art(className, book) {
  return make('span', 'cover ' + className, ...coverOf(book));
}

function withBar(picture, book) {
  if (started(book)) {
    const bar = make('span', 'progress');
    bar.style.setProperty('--done', `${Math.max(2, Math.round(gone(book) / all(book) * 100))}%`);
    picture.append(bar);
  }
  return picture;
}

export function bookTile(book, text = book.by) {
  const tile = make(
    'a', 'tile', withBar(art('poster', book), book), make('b', '', book.title),
    make('span', 'dim', text)
  );
  tile.href = '#books/' + book.id;
  return tile;
}

// ---------- the pages ----------
// what the web page can do: `fill` the screen with a picture, and make a `card` that does so when
// you point at it
let screen = null, words = '';
export const bookTools = tools => (screen = tools);
const NOTHING = 'No books yet. Put some in your Audiobooks folder, and somebody starts to read';
const ASLEEP = 'The server fell asleep in chapter one';  // it never answered, so nobody knows
let redraw = () => {};
export function showBooks(tools) {
  if (tools) screen = tools;
  redraw = () => showBooks();
  const book = books.find(each => each.id === location.hash.split('/')[1]);
  if (book) return showBook(book);
  if (web()) return showWide();
  const field = Object.assign(
          make('input', 'field'), {type: 'search', placeholder: 'Search audiobooks', value: words}
        ),
        found = make('div');
  field.setAttribute('aria-label', 'Search audiobooks');
  field.oninput = () => {
    words = field.value;
    drawFound(found);
  };
  byId('content').replaceChildren(
    make(
      'div', 'head', make('h1', '', 'Audiobooks'),
      make(
        'p', 'dim',
        books.length ? `${count(books.length, 'book')}, ${long(books.reduce((sum, book) => sum + all(book), 0)).replace(/ \d+ min/, '')} of somebody else reading`
            : version < 0 ? ASLEEP
                          : NOTHING
      )
    ),
    found
  );
  if (books.length) drawFound(found);
}

export const findBooks = text =>
  books.filter(({title, by}) => `${title} ${by}`.toLowerCase().includes(text));
function drawFound(place) {
  const list = findBooks(words.trim().toLowerCase()), half = words.trim() ? [] : listening();
  const part =
    (name, tiles) => [make('div', 'label', make('h2', '', name)), make('div', 'posters', ...tiles)];
  place.replaceChildren(
    ...(
      half.length && !office()
        ? part(
            'Where were we?',
            half.map(book => bookTile(book, long(all(book) - gone(book)) + ' left'))
          )
        : []
    ),
    ...(list.length ? part('All ears', list.map(book => bookTile(book))) : [
      make('p', 'dim nothing', 'Not here. Did you lend it to somebody?')
    ])
  );
}

// ---------- the web page: a book fills the screen, exactly like a movie ----------
function fillWith(book, own) {
  screen.fill(
    'book-' + book.id,
    classic(book) ? pictureOf(book) : scene(book.title, 1600, 0), own
  );
  screen.settle?.();
}
const factsOf =
  book => [book.by, book.year, long(all(book)), count(book.parts.length, 'chapter')].filter(
                                                                                      Boolean
  ).join('  \u00b7  ');
const place = book => memory[book.id];
const readName = book =>
  (started(book) ? `Go on with chapter ${place(book).part + 1}` : 'Play');
function readKnob(book, name) {
  const element = named(name + ' reads',
      [['play', readName(book)], ['pause', 'Pause'], ['play', 'Go on']],
      () => (now?.book.id === book.id ? flip() : start(book)));
  element.dress = () => (now?.book.id !== book.id ? element.show(0, readName(book))
                                                  : element.show(sound.paused ? 2 : 1));
  element.dress();
  return element;
}

/** How far this book is, or `none` when nobody began it. It follows the voice. */
function farLine(className, book, none) {
  const line = make('p', className + ' how-far');
  line.dress = () => (line.textContent =
      started(book) ? `${long(all(book) - gone(book))} to the last page` : none);
  line.dress();
  return line;
}

/** The words over the large picture. On the book's own page there is no button to that page. */
export function bookStage(book, own = false) {
  const going = started(book), actions = make('div', 'actions', readKnob(book, 'button go'));
  if (!own)
    actions.append(Object.assign(make('a', 'button', 'All chapters'), {href: '#books/' + book.id}));
  else if (going)
    actions.append(button('button', 'From the start', () => start(book, 0, 0)));
  fillWith(book, own);
  return make(
    'section', 'stage',
    farLine('kick', book, 'Give your eyes the night off'),
    headline(book.title), make('p', 'about', factsOf(book)), make('p', 'story', storyOf(book)),
    actions
  );
}

/** A wide card with the painted scene, for the books you are in. */
export const wideBook = (book, point) => screen.card(
  '#books/' + book.id, withBar(make('span', 'cover wide', pictureOf(book)), book), book.title,
  started(book) ? `Chapter ${place(book).part + 1}  \u00b7  ${long(all(book) - gone(book))} left` : book.by,
  () => point(book)
);
const coverCard = (book, point) =>
  screen.card('#books/' + book.id, art('poster', book), book.title, book.by, () => point(book));
function showWide() {
  if (version < 0) return asleep(ASLEEP, screen);
  if (!books.length) return screen.empty('books');
  const half = listening(), first = half[0] || books[0],
        rest = books.filter(book => !half.includes(book));
  let shown = first, stage = bookStage(first);
  const point = book => {
    if (book === shown) return;
    shown = book;
    const next = bookStage(book);
    stage.replaceWith(next);
    stage = next;
  };
  const row = (name, className, cards) =>
    (cards.length ? [make('h2', 'row-name', name), make('div', className, ...cards)] : []);
  byId('content').replaceChildren(
    stage,
    make(
      'div', 'rows',
      ...row(
        half.length ? 'Where were we?' : 'Once upon a time', 'row-of-wides',
        [...half, ...rest].slice(1, 5).map(  // the first one is on the screen already
          book => wideBook(book, point))
      ),
      ...row('All ears', 'row-of-posters', books.map(book => coverCard(book, point)))
    )
  );
}

function showBook(book) {
  const going = started(book);
  const back = button('back', icon('back'), () => (location.hash = '#books'));
  back.append('Back to Audiobooks');
  const list =
    make('div', 'card songs parts', ...book.parts.map((part, i) => partRow(book, part, i)));
  if (web()) {
    byId('content').replaceChildren(
      back, make('div', 'title-page', art('poster', book), bookStage(book, true)),
      make('div', 'rows', make('h2', 'row-name', 'Chapters'), list)
    );
  } else {
    const remove = button(
      'danger', 'Delete',
      () => deleteAll(book.title, [...new Set(book.parts.map(({file}) => file))], '#books')
    );
    const actions = office() ? [remove] : [
      readKnob(book, 'main'),
      ...(going ? [button('', 'From the start', () => start(book, 0, 0))] : []), remove
    ];
    byId('content').replaceChildren(
      back,
      make(
        'section', 'card hero book', art('poster', book),
        make(
          'div', 'grow', make('h1', '', book.title), make('p', 'dim', factsOf(book)),
          make('p', 'tale', storyOf(book)),
          farLine('dim', book, 'Not started yet'),
          ...(actions.length ? [make('div', 'music-actions', ...actions)] : [])
        )
      ),
      list
    );
  }
  mark();
}

function partRow(book, part, i) {
  const press = button(
    'song', make('span', 'at dim', String(i + 1)),
    () =>
      (now?.book.id === book.id && now.part === i
         ? flip()
         : start(book, i, memory[book.id]?.part === i ? memory[book.id].at : 0))
  );
  press.append(
    make('b', '', part.name), make('span', 'dim here-is'),
    make('span', 'dim time', clock(part.length))
  );
  if (office()) press.disabled = true;
  const row = make('div', 'song-row', press);
  Object.assign(row.dataset, {book: book.id, part: i});
  return row;
}

/**
 * Every chapter says whether it was heard, and where you are. While a book is read here, its large
 * button is the pause.
 */
function mark() {
  document.querySelectorAll('.reads, .how-far').forEach(each => each.dress());
  document.querySelectorAll('.song-row[data-book]').forEach(row => {
    const place = now?.book.id === row.dataset.book ? {part: now.part} : memory[row.dataset.book],
        i = Number(row.dataset.part), on = now?.book.id === row.dataset.book && now.part === i,
        here = place && !place.done && place.part === i;
    row.classList.toggle('on', Boolean(on || here));
    row.querySelector('.at').replaceChildren(on ? icon(sound.paused ? 'play' : 'sound') : place
        && (place.done || i < place.part) ? icon('check') : String(i + 1));
    row.querySelector('.here-is').textContent = here ? 'You are here' : '';
  });
}

// ---------- the bar that reads ----------
const sound = new Audio(), DAY = 864e5;
const SPEEDS = [.8, 1, 1.2, 1.5, 1.75, 2];
let now = null, bar = null, large = null, parts = {}, speed = 1,
    loud = Number(localStorage.getItem('loud') || .7), saved = 0, playing = '', refused = '';

/**
 * Goes on where it stopped. After a day or more it begins a little earlier, so you know again what
 * was going on.
 */
export function start(book, part = memory[book.id]?.done ? 0 : memory[book.id]?.part || 0, at) {
  const place = memory[book.id];
  if (at === undefined)
    at =
      place && !place.done ? Math.max(0, place.at - (Date.now() - place.when > DAY ? 20 : 0)) : 0;
  dispatchEvent(new CustomEvent('hush', {detail: 'book'}));  // the music waits
  now = {book, part, at};
  speed = memory[book.id]?.speed || 1;
  if (!bar) drawBar();
  sound.playbackRate = sound.defaultPlaybackRate = speed;
  sound.preservesPitch = true;
  sound.volume = loud;
  tune();
  sound.play().catch(() => {});
  save();
  show();
  mark();
}

/** The file of this chapter, at the right second. Several chapters may be in one file. */
function tune(plain = false) {
  const part = now.book.parts[now.part],
        address = plain ? addressOfSound(part, true) : addressOfSound(part),
        at = part.from + now.at;
  if (playing === address) return void (sound.currentTime = at);
  const on = !sound.paused && Boolean(playing);
  playing = address;
  sound.src = address;
  sound.playbackRate = sound.defaultPlaybackRate = speed;
  sound.addEventListener(
    'loadedmetadata', () => playing === address && (sound.currentTime = at), {once: true}
  );
  if (on) sound.play().catch(() => {});  // it was reading, so it reads on
}

/** Where the voice is now. While a file opens, it is where it should begin. */
function hear() {
  const part = now.book.parts[now.part];
  if (sound.readyState > 1 && !sound.seeking) now.at = Math.max(0, sound.currentTime - part.from);
}
sound.onerror = () => {  // this browser does not know the file: once more, as one it knows
  if (!now) return;
  const {file} = now.book.parts[now.part];
  if (refused === file) return notice(`${now.book.title} lost its voice`), stop();
  refused = file;
  tune(true);
  sound.play().catch(() => {});
};
sound.onended = () => {
  if (!now) return;
  const part = now.book.parts[now.part];
  now.at = part.length ||= Math.max(1, now.at);
  roll();
  if (now) tune(), sound.play().catch(() => {}), show();
};

const flip = () => (sound.paused ? sound.play() : sound.pause());
function remember(id, place) {
  memory[id] = place;
  // also from a page that closes
  fetch('api/books/where', {
    method: 'POST',
    keepalive: true,
    headers: {'X-Reelhaul': '1', 'Content-Type': 'application/json'},
    body: JSON.stringify({id, ...place})
  }).catch(() => {});
}

function save() {
  if (!now) return;
  saved = performance.now();
  remember(now.book.id, {part: now.part, at: Math.round(now.at), when: Date.now(), speed});
}

function jump(by) {
  now.at += by;
  if (now.at < 0) {
    if (now.part)
      now.at += now.book.parts[--now.part].length;
    else
      now.at = 0;
  }
  roll();
  if (!now) return;
  tune();
  save();
  show();
}

/** Over the end of a chapter the next one begins, and after the last one the book is finished. */
function roll() {
  while (now && now.at >= (now.book.parts[now.part].length || Infinity)) {
    // a length that is not known yet ends nothing
    if (now.part === now.book.parts.length - 1) {
      const {book} = now;
      stop();
      remember(book.id, {part: 0, at: 0, when: Date.now(), done: true, speed});
      if (location.hash === '#books') redraw();
      else mark();
      return;
    }
    now.at -= now.book.parts[now.part].length;
    now.part += 1;
  }
}

function stop() {
  save();
  sound.pause();
  closeLarge();
  closePop();
  now = null;
  playing = '';
  bar?.remove();
  bar = null;
  document.body.classList.remove('has-music');
  mark();
}
addEventListener('hush', event => event.detail !== 'book' && now && stop());
addEventListener(
  'hashchange', () => /^#(play|live\/|four)/.test(location.hash) && now && sound.pause()
);
addEventListener('pagehide', save);  // also when the page is closed all of a sudden

export const knob = (name, label, press) => {
  const element = button('knob', icon(name), press);
  element.title = label;
  element.setAttribute('aria-label', label);
  return element;
};

/**
 * A button that changes its name. All of them, [icon, words], lie on each other, so it is always
 * as wide. `show` takes the number of one, and another text for it.
 */
export function named(className, names, press) {
  const each = names.map(([picture, words]) => make('span', '', icon(picture), words)),
        element = button(className, make('span', 'both', ...each), press);
  element.show = (now, words = names[now][1]) => {
    each.forEach((name, i) => name.toggleAttribute('data-off', i !== now));
    if (each[now].textContent !== words) each[now].lastChild.data = words;
  };
  element.show(0);
  return element;
}

/** The buttons and the line, once for the bar and once for the large page. */
function controls() {
  const set = {flip: knob('pause', 'Pause', flip), gone: make('span', 'time'),
      left: make('span', 'time'),
    line: slider('Place in the chapter',
        part => { now.at = Math.min(part, .999) * now.book.parts[now.part].length; tune(); save(
        ); show(); }, part => now && (set.gone.textContent =
        clock(part * now.book.parts[now.part].length)))};
  set.speed = button(
    'speed', '1×',
    event => pop(
      event.currentTarget, 'How fast?',
      SPEEDS.map(
        each =>
          [`${each}×`, {
            .8: 'Grandpa reading',
            1: 'As it was read',
            1.2: 'One coffee',
            1.5: 'Two coffees',
            1.75: 'Dad on the motorway',
            2: 'Chipmunk edition'
          }[each],
           each === speed, () => setSpeed(each)]
      )
    )
  );
  set.speed.title = 'How fast?';
  return set;
}

function setSpeed(value) {
  speed = sound.playbackRate = value;
  show();
  save();
}

function drawBar() {
  const home = button('playing', '', () => (location.hash = '#books/' + now.book.id));
  home.title = 'All chapters';
  const hush = knob('sound', 'Silence', () => (sound.muted = !sound.muted));
  const setLoud = part => { loud = sound.volume = part; sound.muted =
      false; localStorage.setItem('loud', loud); };
  parts = {
    ...controls(),
    cover: make('span'),
    name: make('b'),
    what: make('span', 'dim'),
    hush,
    loud: slider('Volume', setLoud, setLoud)
  };
  home.append(parts.cover, make('span', 'grow', parts.name, parts.what));
  bar = make(
    'section', 'music-bar book-bar', home,
    make(
      'div', 'bar-play', knob('back30', 'Back 30 seconds', () => jump(-30)), parts.flip,
      knob('ahead30', 'Ahead 30 seconds', () => jump(30)), parts.gone, parts.line, parts.left
    ),
    make(
      'div', 'bar-loud', parts.speed, hush, parts.loud, knob('full', 'Big armchair', openLarge),
      knob('close', 'Stop', stop)
    )
  );
  bar.setAttribute('aria-label', 'Audiobook player');
  document.body.append(bar);
  document.body.classList.add('has-music');
  parts.loud.show(loud);
}

/** The large page: only the cover, the words and three buttons. This is what stands on the TV. */
function openLarge() {
  if (large) return;
  const set = {...controls(), hush: knob('sound', 'Silence', () => (sound.muted = !sound.muted))},
        head = make('p', 'kick'), title = headline(), by = make('p', 'by'),
        cover = make('span', 'cover');
  large = make(
    'section', '', cover,
    make(
      'div', 'words-side', head, title, by, make('div', 'large-line', set.gone, set.line, set.left),
      make(
        'div', 'large-keys', set.speed,
        make(
          'div', 'mid', knob('back30', 'Back 30 seconds', () => jump(-30)), set.flip,
          knob('ahead30', 'Ahead 30 seconds', () => jump(30))
        ),
        set.hush
      )
    ),
    Object.assign(knob('close', 'Back', closeLarge), {className: 'knob shut'})
  );
  // the scene over the whole TV, black and white like behind a film
  large.prepend(make('div', 'behind-book', pictureOf(now.book)));
  large.id = 'armchair';
  large.setAttribute('aria-label', 'Listening');
  large.set = {...set, head, title, by, cover};
  document.body.append(large);
  show();
}

function closeLarge() {
  closePop();
  large?.remove();
  large = null;
}

/** A small list right above the button. One press opens it, one press chooses and closes. */
let popped = null;
export function pop(knob, title, items) {
  const same = popped?.knob === knob;
  closePop();
  if (same) return;
  const menu = make('div', 'pop', make('h3', '', title),
      ...items.map(([name, detail, on, press]) => {
    const line = button('item' + (on ? ' on' : ''), make('span', 'tick', on ? icon('check') : ''),
        () => (closePop(), press()));
    line.append(make('span', 'grow', name), ...(detail ? [make('span', 'detail', detail)] : []));
    line.setAttribute('role', 'menuitemradio');
    line.setAttribute('aria-checked', on);
    return line;
  }));
  menu.knob = knob;
  document.body.append(menu);
  const at = knob.getBoundingClientRect(), half = menu.offsetWidth / 2;
  menu.style.left = `${Math.max(12, Math.min(innerWidth - half * 2 - 12, at.left + at.width / 2 - half))}px`;
  menu.style.bottom = `${innerHeight - at.top + 10}px`;
  popped = menu;
}

export function closePop() {
  popped?.remove();
  popped = null;
}
addEventListener(
  'pointerdown',
  event =>
    popped && !popped.contains(event.target) && !popped.knob.contains(event.target) && closePop()
);

function show() {
  if (!now || !bar) return;
  const {book, part, at} = now, {length} = book.parts[part], name = partName(book, part);
  if (parts.cover.dataset.book !== book.id) {
    parts.cover.replaceChildren(art('mini', book));
    parts.cover.dataset.book = book.id;
  }
  parts.name.textContent = book.title;
  parts.what.textContent = name;
  for (const set of [parts, large?.set].filter(Boolean)) {
    if (!set.line.held) set.gone.textContent = clock(at);
    set.left.textContent = '-' + clock(length - at);
    set.line.show(at / (length || 1));
    set.speed.textContent = `${speed}×`;
    const [picture, label] = sound.paused ? ['play', 'Play'] : ['pause', 'Pause'];
    if (set.flip.title !== label || !set.flip.dataset.look) {
      set.flip.dataset.look = label;
      set.flip.replaceChildren(icon(picture));
      set.flip.title = label;
      set.flip.setAttribute('aria-label', label);
    }
  }
  if (large) {
    const {set} = large;
    set.head.textContent = `${long(all(book) - book.parts.slice(0, part).reduce((sum, each) => sum + each.length, 0) - at)} to the last page`;
    retitle(set.title, name);
    set.by.textContent = [book.title, book.by].filter(Boolean).join(', ');
    if (set.cover.dataset.book !== book.id) {
      set.cover.replaceChildren(...coverOf(book));
      set.cover.dataset.book = book.id;
    }
  }
  const look = `${book.id} ${part} ${sound.paused}`;
  if (shownPart === look && document.querySelector('.song-row.on .at .icon')) return;
  const turned = shownPart.startsWith(book.id) && !shownPart.startsWith(`${book.id} ${part} `);
  shownPart = look;
  if (turned) save();
  mark();
}
let shownPart = '';
sound.onplay = () => show();
sound.onpause = () => { show(); save(); };
sound.onvolumechange = () => bar && [
  parts.hush, large?.set.hush
].forEach(each => each?.replaceChildren(icon(sound.muted || !sound.volume ? 'mute' : 'sound')));
setInterval(() => {
  if (!now || sound.paused) return;
  const {book, part} = now;
  hear();
  roll();
  if (!now) return;
  if (now.part !== part && (book.parts[now.part].file !== book.parts[part].file
      || Math.abs(book.parts[now.part].from + now.at - sound.currentTime) > 2)) tune(),
      sound.play().catch(() => {});
  show();
  if (performance.now() - saved > 5000) save();
}, 250);
addEventListener('keydown', event => {
  // over a film the keys belong to the film
  if (!now || document.querySelector('#player, #wall')) return;
  if (event.key === 'Escape' && (popped || large)) return popped ? closePop() : closeLarge();
  if (event.target.closest('input:not([type=range]), textarea, dialog')) return;
  if (event.key === ' ' && !event.target.closest('button, a')) event.preventDefault(), flip();
  if (large && event.key === 'ArrowLeft') jump(-30);
  if (large && event.key === 'ArrowRight') jump(30);
});
