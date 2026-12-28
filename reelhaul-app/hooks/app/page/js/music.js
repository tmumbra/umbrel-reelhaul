// Music: albums, playlists of your own, and one bar at the bottom that plays.
import {icon} from './art.js';
import {closePop, knob, named} from './books.js';
import {mention, send} from './api.js';
import {button, byId, count, headline, isWeb, make, playOn, retitle} from './dom.js';
import {ask, attempt, confirmDelete, notice} from './notice.js';
import {clock, slider} from './remote.js';
import {drawRecord, drawRecordScene, drawSleeve, number, sceneAt} from './sleeves.js';
import {here, reload, store} from './store.js';

/** The page of the Umbrel is the back office: there nothing plays. Playing is for the web page. */
const office = () => store.status?.mac === false && !isWeb();

// What the server knows: every screen has the same records, playlists and memory.
export let albums = [], songs = [];
let lists = [], spins = [], known = new Map(), version = -1, asking = -1;
const LINES = [
  'Smells like the record shop on a Saturday.', 'Still worth getting up to turn it over.',
  'Best heard lying on the carpet.', 'The scratch in the middle is yours.',
  'Borrowed in 1978. Nobody ever asked for it back.',
  'Play it loud. The neighbours had their turn.', 'Your hair was different when this came out.',
  'One side for the party, one for after.'
];
// every record keeps its painted scene, on every screen, and new ones take turns
let scenes = new Map();
const sceneFor = album => scenes.get(album.id) || sceneAt(0);
// songs without a record. Real records come first
const LOOSE = 'Loose songs';
const storyOf = each => LINES[number(each.title + each.artist) % LINES.length];
function take(found) {
  ({albums, lists, spins, version} = found);
  asking = version;
  songs = albums.flatMap(each => each.songs);
  scenes = new Map([...albums]
                     .sort(
                       (a, b) =>
                         (a.added < b.added     ? -1
                            : a.added > b.added ? 1
                            : a.id < b.id       ? -1
                                                : 1)
                     )
                     .map(({id}, n) => [id, sceneAt(n)]));
  known = new Map(songs.map(song => [song.id, song]));
  if (!now) return;
  now = known.get(now.id) || now;  // the song that plays stays the same one
  [queue, plain] = [queue, plain].map(all => all.map(song => known.get(song.id) || song));
}

/**
 * Asks again when something changed: new records, or a playlist that was made on another screen.
 */
export async function freshMusic(wanted) {
  // asked for once, also when the next look at the server comes before the answer
  if (wanted === asking) return false;
  asking = wanted;
  try {
    take(await send('music'));
    return true;
  } catch {
    asking = -1;
    return false;
  }
}

/** One change to one playlist. The server keeps it, so it is on every screen. */
async function change(what, more = {}) {
  let id = 0;
  await attempt(async () => {
    const found = await send('music/list', {do: what, ...more});
    take(found);
    id = found.id;
  });
  return id;
}

const albumOf = song => albums.find(each => each.songs.some(({id}) => id === song.id)) || albums[0];
const songsOf = list => list.songs.map(id => known.get(id)).filter(Boolean);
// nothing for a record nobody has measured yet
const total = all =>
  (all.some(song => song.length) ? clock(all.reduce((sum, song) => sum + song.length, 0)) : '');

/** The sleeve of the record itself, or a painted one with its title. */
export function art(className, album) {
  const element = make('span', 'cover ' + className, drawSleeve(sceneFor(album), album.title));
  if (album.cover) element.append(sleeveImage(album.id));
  return element;
}

export function sleeveImage(id) {
  const image = Object.assign(make('img'), {alt: '', loading: 'lazy', src: 'api/sleeve?id=' + id});
  image.onload = () => image.classList.add('loaded');
  image.onerror = () => image.remove();
  return image;
}

/** The cover of a playlist: its first four songs. */
function patch(className, list) {
  const seen = [...new Set(songsOf(list).map(albumOf))];
  if (!seen.length) return make('span', `cover ${className} no-songs`, icon('music'));
  if (seen.length < 4) return art(className + ' untitled', seen[0]);
  const four = make('span', `cover ${className} four-covers`);
  four.append(...seen.slice(0, 4).map(album => art('', album)));
  return four;
}

/** The sleeve with its record. The record comes out and turns while one of these songs plays. */
function withRecord(cover, all) {
  const set = make('span', 'record-set', make('span', 'record', drawRecord()), cover);
  set.songs = all;
  return set;
}

// ---------- the pages ----------
const NOTHING = 'No records yet. Put some in your Music folder, and they turn up here';
const ASLEEP = 'The server dozed off to a slow song';  // it never answered, so nobody knows
// what the web page can do: `fill` the screen with a picture, and make a `card` that does so when
// you point at it
let screen = null;
export function showMusic(tools) {
  if (tools) screen = tools;
  const [, id] = location.hash.slice(1).split('/');
  const album = id?.[0] === 'a' && albums.find(each => 'a' + each.id === id);
  if (album) return showAlbum(album);
  const list = id?.[0] === 'p' && lists.find(each => 'p' + each.id === id);
  if (list) return showList(list);
  if (isWeb()) return showWide();
  const part = (name, tiles) =>
    (tiles.length ? [make('div', 'label', make('h2', '', name)), make('div', 'posters', ...tiles)]
                  : []);
  byId('content').replaceChildren(
    make(
      'div', 'head beside',
      make(
        'div', '', make('h1', '', 'Music'),
        make(
          'p', 'dim',
          albums.length ? `${count(albums.length, 'album')}, ${count(songs.length, 'song')}`
            : version < 0 ? ASLEEP
                          : NOTHING
        )
      ),
      ...(songs.length ? [button('main', 'New playlist', () => nameList())] : [])
    ),
    ...part(
      'Your playlists',
      lists.map(
        list => tile(
          patch('poster', list), list.name, count(list.songs.length, 'song'), '#music/p' + list.id
        )
      )
    ),
    ...part(
      'Albums',
      albums.map(each => tile(art('poster', each), each.title, each.artist, addressOf(each)))
    )
  );
  mark();
}

export const addressOf = each => '#music/a' + each.id;
/** Albums by their name, their band or one of their songs. */
export const findAlbums = text => albums.filter(
  each => [each.title, each.artist, ...each.songs.map(song => song.name)]
            .join('\n')
            .toLowerCase()
            .includes(text)
);
export const albumTile = each =>
  tile(art('poster', each), each.title, each.artist, addressOf(each));

// ---------- the web page: a record fills the screen, exactly like a movie ----------
/** Its name, its drawing, and its own sleeve when it has one. */
const sceneOf = album => [
  'record-' + album.id, drawRecordScene(sceneFor(album)),
  album.cover && 'api/sleeve?id=' + album.id
];
function fillWith(album, own) {
  const [name, drawing, sleeve] = sceneOf(album);
  screen.fill(name, drawing, own, sleeve);
  screen.settle?.();
}
/** The records, and the one that was heard last comes first. */
const recentOnes = () => [
  ...new Set([...spins.map(id => albums.find(each => each.id === id)).filter(Boolean), ...albums])
].sort((a, b) => (a.title === LOOSE) - (b.title === LOOSE));
/** What fills the screen when Music opens, so it can be ready before that. */
export const firstScene = () => (albums.length ? sceneOf(recentOnes()[0]) : null);
const plays = all => Boolean(
  now && all.includes(now) && all.length >= queue.length && queue.every(song => all.includes(song))
);
const factsOf =
  each => [each.artist, each.year, count(each.songs.length, 'song'), total(each.songs)]
            .filter(Boolean)
            .join('  \u00b7  ');
const stageOf = (kick, title, facts, story, buttons) => make(
  'section', 'stage', make('p', 'kick', kick), headline(title), make('p', 'about', facts),
  make('p', 'story', story), make('div', 'actions', ...buttons)
);
function recordStage(each) {
  fillWith(each);
  return stageOf(
    plays(each.songs)        ? 'You can hear it from here'
      : spins[0] === each.id ? 'Where the needle stopped'
                             : 'Blow off the dust first',
    each.title, factsOf(each), storyOf(each), [
      playKnob(each.songs),
      Object.assign(make('a', 'button', 'Both sides'), {href: addressOf(each)})
    ]
  );
}

/** Play. While these songs play it is Pause. */
function playKnob(all, name = 'button go') {
  const element = named(name + ' plays', [['play', 'Play'], ['pause', 'Pause']],
      () => (plays(all) ? flip() : start(all, 0)));
  element.songs = all;
  return element;
}

function listStage(list) {
  const all = songsOf(list);
  all.length ? fillWith(albumOf(all[0])) : (screen.lonely('disco'), screen.settle?.());
  return stageOf(
    plays(all) ? 'You can hear it from here' : 'Taped by you, with love', list.name,
    all.length ? [count(all.length, 'song'), total(all)].filter(Boolean).join('  \u00b7  ')
               : 'No songs yet',
    all.length ? '' : 'Empty, like the dance floor at seven.', [
      ...(all.length ? [playKnob(all)] : []),
      Object.assign(
        make('a', 'button', all.length ? 'All songs' : 'Add songs'), {href: '#music/p' + list.id}
      )
    ]
  );
}

/** One line until the server answers. Then the page comes by itself. */
export function asleep(line, {lonely, settle} = screen) {
  lonely?.('disco');
  settle?.();
  byId('content').replaceChildren(make('section', 'stage', headline(line)));
}

function showWide() {
  if (version < 0) return asleep(ASLEEP);
  if (!albums.length) return screen.empty('music');
  const recent = recentOnes();
  let shown = recent[0], stage = recordStage(shown);
  const point = (each, draw = recordStage) => () => {
    if (each === shown) return;
    shown = each;
    const next = draw(each);
    stage.replaceWith(next);
    stage = next;
    mark();
  };
  byId('content').replaceChildren(
    stage,
    make(
      'div', 'rows',
      make(
        'div', 'row-line', make('h2', 'row-name', 'Your playlists'),
        button('', 'New playlist', () => nameList())
      ),
      ...(
        lists.length ? [make(
                         'div', 'row-of-posters',
                         ...lists.map(
                           list => screen.card(
                             '#music/p' + list.id, patch('poster', list), list.name,
                             count(list.songs.length, 'song'), point(list, listStage)
                           )
                         )
                       )]
                     : [make('p', 'dim', 'None yet. Every good road trip starts with one')]
      ),
      // the first one is on the screen already
      ...(
        recent.length > 1 ? [
          make('h2', 'row-name', 'Still warm'),
          make(
            'div', 'row-of-wides',
            ...recent.slice(1, 5).map(
              each =>
                screen.card(addressOf(each), wideRecord(each), each.title, each.artist, point(each))
            )
          )
        ]
                          : []
      ),
      make('h2', 'row-name', 'The good records'),
      make(
        'div', 'row-of-posters',
        ...albums.map(
          each =>
            screen.card(addressOf(each), art('poster', each), each.title, each.artist, point(each))
        )
      )
    )
  );
  mark();
}

/** A record on a wide card: its scene, with its own sleeve in front when it has one. */
function wideRecord(album) {
  const element = make('span', 'cover wide', drawRecordScene(sceneFor(album)));
  if (album.cover) element.append(make('span', 'on-wide', sleeveImage(album.id)));
  return element;
}

function tile(picture, name, text, address) {
  const element = make('a', 'tile', picture, make('b', '', name), make('span', 'dim', text));
  element.href = address;
  return element;
}

/** The page of one record or playlist: the sleeve with its record, the words and the buttons. */
function inside({cover, all, kick, title, facts, story, buttons}) {
  const back = button('back', icon('back'), () => (location.hash = '#music'));
  back.append('Back to Music');
  const set = withRecord(cover, all);
  if (!isWeb())
    return byId('content').replaceChildren(
      back,
      make(
        'section', 'card hero book record-hero', set,
        make(
          'div', 'grow', make('h1', '', title), make('p', 'dim', facts), make('p', 'tale', story),
          ...(buttons.length ? [make('div', 'music-actions', ...buttons)] : [])
        )
      )
    );
  buttons.forEach(each => each.classList.add('button'));
  byId('content').replaceChildren(
    back, make('div', 'title-page', set, stageOf(kick, title, facts, story, buttons))
  );
}

const withIcon = (className, name, text, press) => {
  const element = button(className, icon(name), press);
  element.append(text);
  return element;
};

const listenTo = all => (office() || !all.length ? [] : [
  playKnob(all, isWeb() ? 'go' : 'main'), withIcon('', 'shuffle', 'Shuffle', () => shuffle(all))
]);
function showAlbum(each) {
  if (isWeb()) fillWith(each, true);
  inside({
    cover: art('poster', each),
    all: each.songs,
    kick: 'Album',
    title: each.title,
    facts: factsOf(each),
    story: storyOf(each),
    buttons: [
      ...listenTo(each.songs),
      ...(isWeb() ? [] : [button(
                         'danger', 'Delete',
                         () => deleteAll(each.title, each.songs.map(({id}) => id), '#music')
                       )])
    ]
  });
  const half = Math.ceil(each.songs.length / 2);
  byId('content').append(make(
    'div', 'sides',
    ...[['Side A', 0, half], ['Side B', half]]
      .filter(side => side[1] < each.songs.length)
      .map(
        ([name, from, to]) => make(
          'section', '', make('h2', 'row-name', name),
          rows(each.songs.slice(from, to), {whole: each.songs})
        )
      )
  ));
  mark();
}

/** Only in the back office: the files of a record or a book, after one question. */
export function deleteAll(title, ids, home) {
  confirmDelete(title, here(), async () => {
    const {keys} = await send('sounds/files', {ids});
    await send('delete', {keys});
    await reload();
    location.hash = home;
  });
}

/** A new playlist: the dance floor, and one button to the songs under it. */
function emptyList(list) {
  const back = button('back', icon('back'), () => (location.hash = '#music'));
  back.append('Back to Music');
  const adds = songs.length
    ? [button(
        'button go', 'Add the first song',
        () => byId('content').querySelector('.rows-to-add')?.scrollIntoView({behavior: 'smooth'})
      )]
    : [];
  screen.empty('playlist', list.name, [
    ...adds, button('button', 'Rename', () => nameList(list)),
    button('button', 'Delete', () => confirmList(list))
  ]);
  byId('content').prepend(back);
}

function showList(list) {
  const all = songsOf(list);
  const redraw = () => showList(lists.find(each => each.id === list.id) || list);
  if (isWeb() && all.length) fillWith(albumOf(all[0]), true);
  if (isWeb() && !all.length)
    emptyList(list);
  else
    inside({
      cover: patch('poster', list),
      all,
      kick: 'Taped by you, with love',
      title: list.name,
      facts: all.length ? [count(all.length, 'song'), total(all)].filter(Boolean).join('  \u00b7  ')
                        : 'No songs yet',
      story: all.length ? '' : 'Empty, like the dance floor at seven.',
      buttons: [
        ...listenTo(all), button('', 'Rename', () => nameList(list)),
        button('danger', 'Delete', () => confirmList(list))
      ]
    });
  if (all.length)
    byId('content').append(make('h2', 'row-name', 'Songs'), rows(all, {drop: async song => {
    await change('take', {id: list.id, song: song.id});
    redraw();
  }}));
  const rest = songs.filter(song => !list.songs.includes(song.id));
  if (rest.length) {
    byId('content').append(make('h2', 'row-name rows-to-add', 'Add songs'),
        rows(rest, {add: async song => {
      await change('add', {id: list.id, song: song.id});
      const at = scrollY, high = document.documentElement.scrollHeight;
      redraw();
      scrollTo(0, at + document.documentElement.scrollHeight - high);
    }}));
  }
  mark();
}

/**
 * The songs, one line each. `drop` takes one out of a playlist, `add` puts one in, and `whole` is
 * the record this side belongs to.
 */
function rows(all, {drop, add, whole}) {
  const first = whole ? whole.indexOf(all[0]) : 0;
  return make('div', 'card songs' + (whole ? ' side' : ''), ...all.map((song, i) => {
    const play = button('song', make('span', 'at dim', String(first + i + 1)),
        () => (now === song ? flip() : start(whole || all, first + i)));
    play.append(make('b', '', song.name), ...(whole ? [] : [make('span', 'dim', song.artist)]),
        make('span', 'dim time', song.length ? clock(song.length) : ''));
    if (office()) Object.assign(play, {disabled: true});
    else play.setAttribute('aria-label', `Play ${song.name}`);
    const [name, says, press] = drop ? ['close', `Take ${song.name} out`, () => drop(song)] : add
        ? ['plus', `Add ${song.name}`, () => add(song)]
        : ['plus', `Add ${song.name} to a playlist`, () => choose(song)];
    const side = button('round', icon(name), press);
    side.title = drop ? 'Take out' : add ? 'Add' : 'Add to a playlist';
    side.setAttribute('aria-label', says);
    const row = make('div', 'song-row', play, side);
    Object.assign(row.dataset, {song: song.id, number: first + i + 1});
    return row;
  }));
}

/** A tick for a moment, where the plus was: it is in. */
function ticked(song) {
  const side = document.querySelector(`.song-row[data-song="${song.id}"] .round`);
  side?.replaceChildren(icon('check'));
  setTimeout(() => side?.replaceChildren(icon('plus')), 1500);
}

/** Which playlist gets this song. */
function choose(song) {
  const dialog = ask('Add to a playlist', make('p', 'dim', song.name),
      make('div', 'choose', ...lists.map(list => {
    const there = list.songs.includes(song.id);
    const line = button('', patch('mini', list), async () => {
      dialog.close();
      if (await change('add', {id: list.id, song: song.id})) ticked(song);
    });
    line.append(make('b', 'grow', list.name),
        make('span', 'dim', there ? 'Already there' : count(list.songs.length, 'song')));
    line.disabled = there;
    return line;
  })), make('div', 'pair', button('', 'Cancel', () => dialog.close()),
      button('main', 'New playlist', () => nameList(null, song))));
}

/** A new playlist, or a new name for one. */
function nameList(list, song) {
  const field = make('input', 'field');
  Object.assign(
    field, {value: list?.name || '', placeholder: 'Roller disco, Saturday', maxLength: 60}
  );
  field.setAttribute('aria-label', 'Name');
  const save = make('button', 'main', list ? 'Save' : 'Create');
  const form = make(
    'form', '', field, make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), save)
  );
  const check = () => (save.disabled = !field.value.trim());
  field.oninput = check;
  form.onsubmit = async event => {
    event.preventDefault();
    const name = field.value.trim();
    if (!name) return;
    byId('dialog').close();
    const id = list ? await change('rename', {id: list.id, name})
        : await change('new', {name, song: song?.id});
    if (!id) return;
    if (location.hash === '#music/p' + id) showMusic();
    else location.hash = '#music/p' + id;
  };
  ask(list ? 'Rename playlist' : 'New playlist', form);
  check();
  field.focus();
  field.select();
}

function confirmList(list) {
  confirmDelete(list.name, 'your playlists', async () => {
    await change('delete', {id: list.id});
    location.hash = '#music';
  }, ' The songs stay.');
}

// ---------- the bar that plays ----------
// Two players take turns. The next song waits in the other one, so nothing falls silent between two
// songs.
let sound = dress(new Audio()), other = dress(new Audio()), ready = null, turn = 0;
/** An album that shouts is turned down as a whole. The server measured it. */
const even = song => loud * (song?.loud || 1);
// a film, a stream: the song waits
addEventListener('hashchange', () => /^#(play|live\/|four)/.test(location.hash) && sound.pause());
let now = null, queue = [], plain = [], from = '#music', bar = null, parts = {},
    loud = Number(localStorage.getItem('loud') || .7), asked = 0, large = null, mixed = false,
    spinning = '';

function start(all, i, home = location.hash) {
  queue = plain = all;
  mixed = false;
  from = home;
  play(all[i]);
}

const mix = all => [...all]
                     .map(song => [Math.random(), song])
                     .sort((a, b) => a[0] - b[0])
                     .map(pair => pair[1]);
function shuffle(all) {
  start(mix(all), 0);
  plain = all;
  mixed = true;
  tell();
}

/** On the large page: shuffle on and off, without stopping the song that plays. */
function toggleMix() {
  mixed = !mixed;
  queue = mixed ? [now, ...mix(queue.filter(song => song !== now))] : plain;
  tell();
}

/**
 * Not every browser knows every kind of file. For one it does not know, the server makes one it
 * does.
 */
export const addressOfSound = ({id, file, type, codec}, plain = !knows(type, codec)) =>
  `api/song?id=${file || id}${plain ? '&as=m4a' : ''}`;
const knows = (type, codec) => Boolean(
  type && sound.canPlayType(
    !codec || /mp3|flac|pcm|aac/.test(codec) ? type : `${type}; codecs="${codec}"`)
);

function play(song) {
  dispatchEvent(new CustomEvent('hush', {detail: 'music'}));  // the audiobook waits
  now = song;
  asked += 1;
  if (!bar) drawBar();
  const record = albumOf(song);
  parts.cover.replaceChildren(art('mini', record));
  if (spinning !== record.id) {
    spinning = record.id;
    spins = [record.id, ...spins.filter(id => id !== record.id)];
    mention('music/spun', {id: record.id});  // every screen knows the last one
  }
  clearTimeout(turn);
  turn = 0;
  const waits = ready === song && !other.error;
  if (!waits) sound.pause();
  for (const set of sets()) {
    set.line.show(0);
    set.gone.textContent = clock(0);
    set.left.textContent = '-' + clock(song.length);
  }
  tell();
  mark();
  if (waits) {
    const last = sound;
    [sound, other] = [other, sound];
    sound.muted = last.muted;
    // the last breath of the song before
    if (!last.ended) setTimeout(() => last !== sound && last.pause(), 80);
  } else
    sound.src = addressOfSound(song);
  ready = null;
  sound.volume = even(song);
  playOn(sound);
}

/** Close to the end the next song is fetched, and it begins exactly when this one is over. */
function lookAhead() {
  const next = queue[queue.indexOf(now) + 1], left = sound.duration - sound.currentTime;
  if (!next || !Number.isFinite(left) || sound.paused || left > 20) return;
  if (ready !== next) {
    ready = next;
    other.src = addressOfSound(next);
    other.preload = 'auto';
    other.load();
  }
  if (left < 1 && !turn && other.readyState > 2)
    turn = setTimeout(() => {
    turn = 0;
    if (ready === queue[queue.indexOf(now) + 1] && !sound.paused
        && sound.duration - sound.currentTime < .3) step(1);
  }, Math.max(0, left * 1000 - 15));
}

const long = () => now?.length || (Number.isFinite(sound.duration) ? sound.duration : 0) || 1;
/** Something else has the word for a moment. Gives back what lets the song go on. */
export function hush() {
  const mine = sound, song = now;
  if (mine.paused) return () => {};
  mine.pause();
  return () => song && now === song && sound === mine && mine.paused && playOn(mine);
}

const flip = () => (sound.paused ? sound.play() : sound.pause());
function step(by) {
  // first back to the start, like every player
  if (by < 0 && sound.currentTime > 3) return void (sound.currentTime = 0);
  const next = queue[queue.indexOf(now) + by];
  if (next)
    play(next);
  else if (by > 0)
    stop();
  else
    sound.currentTime = 0;
}

function stop() {
  asked += 1;
  clearTimeout(turn);
  turn = 0;
  ready = null;
  sound.pause();
  closeLarge();
  now = null;
  bar?.remove();
  bar = null;
  document.body.classList.remove('has-music');
  mark();
}

addEventListener('hush', event => event.detail !== 'music' && now && stop());

let refused = -1;
function broken(event) {
  // it does not know this file after all: once more, as one it knows. After that the next song
  if (event.target !== sound) return void (ready = null);
  if (!now) return;
  if (refused !== asked) {
    refused = asked;
    sound.src = addressOfSound(now, true);
    return void playOn(sound);
  }
  notice(`${now.name} refuses to play. Must be the needle`);
  step(1);
}

const sets = () => [parts, large?.set].filter(Boolean);
/** The buttons and the line, once for the bar and once for the large page. */
function controls() {
  const set = {
    gone: make('span', 'time'),
    left: make('span', 'time'),
    flip: knob(sound.paused ? 'play' : 'pause', 'Pause', flip),
    line: slider(
      'Place in the song', part => (sound.currentTime = part * long()),
      part => (set.gone.textContent = clock(part * long()))
    )
  };
  return set;
}

function drawBar() {
  const home = button('playing', '', () => (location.hash = from));
  home.title = 'Back to these songs';
  parts = {
    ...controls(),
    cover: make('span'),
    name: make('b'),
    artist: make('span', 'dim'),
    loud: slider('Volume', setLoud, setLoud),
    hush: knob('sound', 'Silence', () => (sound.muted = !sound.muted))
  };
  home.append(parts.cover, make('span', 'grow', parts.name, parts.artist));
  bar = make(
    'section', 'music-bar', home,
    make(
      'div', 'bar-play', knob('before', 'Previous song', () => step(-1)), parts.flip,
      knob('onward', 'Next song', () => step(1)), parts.gone, parts.line, parts.left
    ),
    make(
      'div', 'bar-loud', parts.hush, parts.loud, knob('full', 'Big armchair', openLarge),
      knob('close', 'Stop', stop)
    )
  );
  bar.setAttribute('aria-label', 'Music player');
  document.body.append(bar);
  document.body.classList.add('has-music');
  parts.loud.show(loud);
}

// ---------- the large page: the sleeve, the record that turns, and the words. This is what stands
// on the TV ----------
function openLarge() {
  if (large || !now) return;
  const set = controls(), kick = make('p', 'kick'), title = headline(), by = make('p', 'by'),
        place = make('span', 'record-place'), behind = make('div', 'behind-book');
  set.mix = knob('shuffle', 'Shuffle', toggleMix);
  set.hush = knob('sound', 'Silence', () => (sound.muted = !sound.muted));
  large = make(
    'section', 'with-record', behind, place,
    make(
      'div', 'words-side', kick, title, by, make('div', 'large-line', set.gone, set.line, set.left),
      make(
        'div', 'large-keys', set.mix,
        make(
          'div', 'mid', knob('before', 'Previous song', () => step(-1)), set.flip,
          knob('onward', 'Next song', () => step(1))
        ),
        set.hush
      )
    ),
    Object.assign(knob('close', 'Back', closeLarge), {className: 'knob shut'})
  );
  large.id = 'armchair';
  large.setAttribute('aria-label', 'Listening');
  large.set = {...set, kick, title, by, place, behind};
  document.body.append(large);
  tell();
  beat();
  mark();
}

function closeLarge() {
  closePop();
  large?.remove();
  large = null;
}

/** The words of the song that plays, on the bar and on the large page. */
function tell() {
  if (!now || !bar) return;
  const record = albumOf(now), number = record.songs.findIndex(({id}) => id === now.id);
  parts.name.textContent = now.name;
  parts.artist.textContent = now.artist;
  if (!large) return;
  const {set} = large;
  const side = number < Math.ceil(record.songs.length / 2) ? 'A' : 'B';
  set.kick.textContent = `Side ${side}, song ${number + 1}`;
  retitle(set.title, now.name);
  set.by.textContent = [now.artist, record.title].filter(Boolean).join('  \u00b7  ');
  set.mix.classList.toggle('on', mixed);
  set.mix.setAttribute('aria-pressed', mixed);
  if (set.place.dataset.record === record.id) return;
  set.place.dataset.record = record.id;
  set.place.replaceChildren(withRecord(art('', record), record.songs));
  set.behind.replaceChildren(drawRecordScene(sceneFor(record)));
}

function setLoud(part) {
  loud = part;
  sound.volume = even(now);
  sound.muted = false;
  localStorage.setItem('loud', loud);
}

/** The song that plays has a mark in every list. */
function mark() {
  document.querySelectorAll('.song-row').forEach(row => {
    const on = now && row.dataset.song === now.id;
    row.classList.toggle('on', Boolean(on));
    row.querySelector('.at').replaceChildren(on ? icon(sound.paused ? 'play' : 'sound')
        : row.dataset.number);
  });
  document.querySelectorAll('.record-set').forEach(set => {
    const out = Boolean(now && set.songs.includes(now));
    set.classList.toggle('out', out);
    set.classList.toggle('turns', out && !sound.paused);
  });
  const page = document.querySelector('.title-page'),
        kick = page?.querySelector('.record-set') && page.querySelector('.kick');
  if (kick) {
    kick.dataset.still ||= kick.textContent;
    kick.textContent = plays(page.querySelector('.record-set').songs) ? 'You can hear it from here'
                                                                      : kick.dataset.still;
  }
  document.querySelectorAll('.plays').forEach(
    each => each.show(plays(each.songs) && !sound.paused ? 1 : 0)
  );
}

function flipped(event) {
  if (!bar || event.target !== sound) return;
  for (const set of sets()) {
    set.flip.replaceChildren(icon(sound.paused ? 'play' : 'pause'));
    set.flip.title = sound.paused ? 'Play' : 'Pause';
    set.flip.setAttribute('aria-label', set.flip.title);
  }
  mark();
}

const hushed = event => event.target === sound && bar && [
  parts.hush, large?.set.hush
].forEach(each => each?.replaceChildren(icon(sound.muted || !sound.volume ? 'mute' : 'sound')));
function dress(player) {
  player.onplay = player.onpause = flipped;
  player.onerror = broken;
  player.onvolumechange = event => hushed(event);
  player.onended = event => event.target === sound && step(1);
  return player;
}

function beat() {
  for (const set of sets()) {
    if (set.line.held) continue;
    set.line.show(sound.currentTime / long());
    set.gone.textContent = clock(sound.currentTime);
    set.left.textContent = '-' + clock(long() - sound.currentTime);
  }
}
setInterval(() => {
  if (!bar || sound.paused) return;
  beat();
  lookAhead();
}, 200);
addEventListener('keydown', event => {
  if (document.querySelector('#player, #wall')) return;  // the keys belong to the film
  if (large && event.key === 'Escape') return document.querySelector('.pop') ? closePop()
      : closeLarge();
  if (large && event.key === 'ArrowLeft' && !event.target.closest('input')) step(-1);
  if (large && event.key === 'ArrowRight' && !event.target.closest('input')) step(1);
  if (!now || event.key !== ' ' || event.target.closest(
      'input:not([type=range]), textarea, button, a, dialog')) return;
  event.preventDefault();
  flip();
});
