// Four eyes: four streams at once. It starts silent. One can have the sound, any of them can be the
// big one, and each hops by itself when it stops.
// Every four can be saved under a name, and comes back with one press.
import {send} from './api.js';
import {button, make} from './dom.js';
import {
  closePlayer,
  frameOf,
  fullable,
  fullNow,
  isFull,
  leaveFull,
  leaveTo,
  noStreams,
  toggleFullOf,
  watcher,
  wayBack,
  round
} from './player.js';
import {store} from './store.js';
import {followed} from './streams.js';

const PLACES = 4;
let wall = null;  // what is open: {box, grid, tiles, loud, big, picker, set}

/** The four of last time, each {id, name} or null. */
function remembered() {
  try {
    const list = JSON.parse(localStorage.getItem('four')) || [];
    return Array.from({length: PLACES}, (_, place) => (list[place]?.id ? list[place] : null));
  } catch {
    return Array(PLACES).fill(null);
  }
}

const remember = () => {
  localStorage.setItem('four', JSON.stringify(wall.tiles.map(({stream}) => stream)));
  localStorage.setItem('eyes', JSON.stringify(wall.set));
};

/** `id` is a saved set to begin with. */
export function showWall(id = '') {
  closePlayer();
  closeWall();
  const grid = make('div', 'wall-grid');
  const full = round('full', 'Full screen', () => toggleFullOf(box));
  const top = make(
    'div', 'player-top', wayBack(leaveTo, full), make('b', '', 'Four eyes'), make('span', 'grow'),
    button('wall-sets', 'Saved sets', showSets), full
  );
  const box = make('div', '', grid, top);
  box.id = 'wall';
  full.hidden = !fullable();
  document.body.append(box);
  document.body.classList.add('watching');
  const title = document.title;
  document.title = 'Four eyes';
  wall = {title, box, grid, tiles: [], loud: -1, big: -1, picker: null, set: null};
  try {
    wall.set = JSON.parse(localStorage.getItem('eyes'));
  } catch {}  // then it is a four without a name
  const now = wall;
  let timer = 0;
  const wake = () => {
    box.classList.remove('quiet');
    clearTimeout(timer);
    timer = setTimeout(() => now.picker || box.classList.add('quiet'), 2500);
  };
  ['pointermove', 'pointerdown', 'keydown'].forEach(name => box.addEventListener(name, wake));
  wake();
  const list = id ? [null, null, null, null] : remembered();
  list.forEach((stream, place) => {
    const tile = {place, stream, element: make('div', 'wall-tile')};
    now.tiles.push(tile);
    grid.append(tile.element);
    fill(tile);
  });
  if (id) {
    send('live/eyes').then(sets => {
      const set = sets.find(each => each.id === id);
      if (wall === now && set) openSet(set);
    }).catch(() => {});
  }
}

export function closeWall() {
  if (!wall) return;
  const now = wall;
  wall = null;
  now.tiles.forEach(empty);
  if (fullNow()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  now.box.remove();
  document.title = now.title;
  document.body.classList.remove('watching');
}

// ---------- one of the four ----------
const isOpen = tile => Boolean(wall?.tiles.includes(tile));

/** Stop what plays in this place. */
function empty(tile) {
  if (tile.live) send('live/stop', {id: tile.live.id}).catch(() => {});
  if (tile.video) {
    tile.video.pause();
    tile.video.removeAttribute('src');
    tile.video.load();
  }
  Object.assign(tile, {live: null, video: null, frame: null, run: null});
}

/** Draw this place: the stream that was chosen for it, or the button to choose one. */
function fill(tile) {
  empty(tile);
  const {element, stream} = tile;
  element.className = 'wall-tile';
  if (!stream) {
    element.classList.add('free');
    element.replaceChildren(button('wall-add', 'Add a stream', () => choose(tile)));
    return show();
  }
  const video = make('video');
  Object.assign(video, {
    playsInline: true,
    preload: 'auto',
    muted: true,
    volume: Number(localStorage.getItem('volume') ?? 1)
  });
  // beside a big one, a press swaps them
  video.onclick = () =>
    (wall.big >= 0 && wall.big !== tile.place ? enlarge(tile.place) : hear(tile.place));
  video.ondblclick = () => enlarge(tile.place);
  tile.name = make('b', 'grow', stream.name);
  tile.sound =
    round('mute', 'Hear this one', () => hear(wall.loud === tile.place ? -1 : tile.place));
  tile.size = round('large', 'Make it big', () => enlarge(tile.place));
  tile.size.classList.add('size');
  tile.video = video;
  element.classList.add('waiting');
  element.replaceChildren(
    video,
    make(
      'div', 'wall-bar', tile.sound, tile.name, tile.size,
      round('hop', 'Another stream', () => choose(tile)),
      round('close', 'Take it off', () => put(tile, null))
    )
  );
  show();
  play(tile);
}

function put(tile, stream) {
  tile.stream = stream;
  if (!stream && wall.big === tile.place) wall.big = -1;
  if (wall.loud === tile.place) wall.loud = -1;  // a new one starts silent too
  remember();
  fill(tile);
}

/** A line in the middle of its place, with a button when something can be done. */
function tell(tile, text, ...more) {
  tile.element.classList.remove('waiting');
  tile.element.querySelector('.wall-said')?.remove();
  if (text) tile.element.append(make('div', 'wall-said', make('span', '', text), ...more));
}

async function play(tile) {
  const run = tile.run = {};
  const same = () => isOpen(tile) && tile.run === run;
  try {
    const live = await send('live/watch', {id: tile.stream.id, patient: true});
    if (!same()) return void (live.id && send('live/stop', {id: live.id}).catch(() => {}));
    if (!live.id && !live.webs.length) {
      // a followed channel: its place is kept, and it begins there by itself
      setTimeout(() => same() && fill(tile), 90000);
      return tell(
        tile,
        live.follow?.starts ? followed(live.follow)
                            : 'Not on yet. It starts by itself, so stay seated'
      );
    }
    if (!live.id) return site(tile, live.webs[0]);
    tile.live = Object.assign(live, {turn: 0});
    if (noStreams(tile.video))
      return tell(tile, 'This browser never learned streams. Safari and Chrome did');
    follow(tile, same);
  } catch (error) {
    if (same()) tell(tile, error.message, button('', 'Try again', () => fill(tile)));
  }
}

/** The picture follows the server from stream to stream, as in the player. */
async function follow(tile, same) {
  const {video, element, live} = tile, isStill = watcher();
  let broken = false;
  video.addEventListener('error', () => (broken = true));
  video.addEventListener('playing', () => element.classList.remove('waiting'));
  video.addEventListener('waiting', () => element.classList.add('waiting'));
  while (same()) {
    const state = await fetch('api/live/state?' + new URLSearchParams({id: live.id}))
                    .then(answer => answer.json())
                    .catch(() => null);
    if (!same()) return;
    if (state?.gone) {
      if (state.webs.length) return site(tile, state.webs[0]);
      return tell(tile, 'This one hung up on us', button('', 'Try again', () => fill(tile)));
    }
    if (state?.ready && (state.turn !== live.turn || broken)) {
      broken = false;
      live.turn = state.turn;
      video.src = state.src;
      video.play().catch(() => same() && silently(tile));
      isStill.again();
    }
    if (state && isStill(video, state.streams > 1))
      send('live/jump', {id: live.id}).catch(() => {});
    await new Promise(go => setTimeout(go, 1000));
  }
}

/** Some browsers play sound only after a press. Then it starts without. */
function silently(tile) {
  if (!tile.video.muted) hear(-1);
  tile.video.play().catch(() => {});
}

/** YouTube and Twitch bring their own player. */
function site(tile, web) {
  const {video, element} = tile;
  if (tile.live) send('live/stop', {id: tile.live.id}).catch(() => {});
  tile.live = null;
  const frame = frameOf(web, true);
  if (!frame) return tell(tile, `${web.site} plays only on the Mac itself`);
  video.pause();
  video.replaceWith(frame);
  Object.assign(tile, {video: null, frame, web});
  element.classList.remove('waiting');
  element.classList.add('web');
  frame.addEventListener(
    'load',
    () => [500, 1500, 3500].forEach(
      wait => setTimeout(() => isOpen(tile) && tile.frame === frame && voice(tile), wait)
    )
  );
}

/** Give this one its sound, or take it away. */
function voice(tile) {
  const on = wall.loud === tile.place;
  if (tile.video) tile.video.muted = !on;
  if (!tile.frame) return;
  if (tile.web.site === 'YouTube')
    return tile.frame.contentWindow?.postMessage(
      JSON.stringify({event: 'command', func: on ? 'unMute' : 'mute', args: []}),
      'https://www.youtube-nocookie.com'
    );
  const wanted = tile.frame.src.replace(/muted=\w+/, 'muted=' + !on);
  // Twitch cannot be told, so it opens again
  if (wanted !== tile.frame.src) tile.frame.src = wanted;
}

// ---------- which one is loud, which one is big ----------
function hear(place) {
  if (place >= 0 && !wall.tiles[place].stream) return;
  wall.loud = place;
  show();
}

function enlarge(place) {
  if (!wall.tiles[place].stream) return;
  wall.big = wall.big === place ? -1 : place;
  if (wall.big >= 0 && wall.loud >= 0) wall.loud = place;  // the eyes and the ears go together
  show();
}

function show() {
  wall.box.querySelector('.player-top b').textContent = wall.set?.name || 'Four eyes';
  wall.grid.classList.toggle('has-big', wall.big >= 0);
  for (const tile of wall.tiles) {
    const loud = wall.loud === tile.place && Boolean(tile.stream), big = wall.big === tile.place;
    tile.element.classList.toggle('loud', loud);
    tile.element.classList.toggle('big', big);
    if (!tile.stream) continue;
    tile.sound?.look(loud ? 'sound' : 'mute', loud ? 'Mute' : 'Hear this one');
    tile.size?.look(big ? 'grid' : 'large', big ? 'Back to four' : 'Make it big');
    voice(tile);
  }
}

// ---------- choosing ----------
function closePicker() {
  wall?.picker?.remove();
  if (wall) wall.picker = null;
}

const isLink = text => /^https?:\/\/\S/i.test(text.trim());

/** A card in the middle, over the four. */
function openCard(...content) {
  closePicker();
  const picker = make('div', 'wall-shade', make('div', 'wall-pick', ...content));
  picker.onclick = event => event.target === picker && closePicker();
  wall.picker = picker;
  wall.box.append(picker);
}

/** The empty places get what is live now, then the favourites. */
async function fillAll(say) {
  const {channels} = await send('live', {query: '', group: '', skip: 0});
  if (!wall) return;
  const taken = new Set(wall.tiles.map(({stream}) => stream?.id));
  const good = channels
                 .filter(
                   ({id, follow: channel, favourite}) =>
                     !taken.has(id) && (channel?.on || favourite && !channel)
                 )
                 .sort((a, b) => Boolean(b.follow?.on) - Boolean(a.follow?.on));
  if (!good.length)
    return say('Nothing is on and nobody is famous. Press the star on a stream first');
  closePicker();
  wall.tiles.filter(({stream}) => !stream)
    .slice(0, good.length)
    .forEach((tile, i) => put(tile, {id: good[i].id, name: good[i].name, group: good[i].group}));
}

/**
 * The user's own streams, with a search. What is on the wall already is left out. A pasted link is
 * added at once, but only on the Mac.
 */
function choose(tile) {
  closePicker();
  const field = Object.assign(make('input', 'field'), {
    type: 'search',
    placeholder: (store.status.tv || store.status.guest) ? 'Search your streams'
                                                         : 'Search, or paste a YouTube link',
    autocomplete: 'off',
    spellcheck: false
  });
  field.setAttribute('aria-label', field.placeholder);
  const list = make('div', 'scroll');
  const say = text => list.replaceChildren(make('p', 'detail', text));
  openCard(
    make('h3', '', 'Who else is playing?'), field, list,
    make(
      'div', 'pair', button('', 'Close', closePicker),
      button('', 'Fill the empty places', () => fillAll(say).catch(error => say(error.message)))
    )
  );
  const pick = stream => {
    closePicker();
    put(tile, stream);
  };
  const add = async () => {
    const url = field.value.trim();
    say('One moment…');
    try {
      const {name, channel, count} = await send('live/add', {url});
      if (!wall) return;
      if (channel) return pick({id: channel, name, group: ''});
      field.value = '';
      field.placeholder = `Added ${count} streams. Search them`;
      load();
    } catch (error) {
      say(error.message);
    }
  };
  let asked = 0, waiting = 0;
  const load = async () => {
    const number = ++asked;
    if (isLink(field.value) && !(store.status.tv
        || store.status.guest)) return list.replaceChildren(
        button('item', make('span', 'grow', 'Add this link and watch it here'), add));
    const found = await send('live', {query: field.value, group: '', skip: 0})
        .catch(error => ({channels: [], problem: error.message}));
    if (number !== asked || !wall) return;
    const taken = new Set(wall.tiles.map(({stream}) => stream?.id));
    const free = found.channels.filter(({id}) => !taken.has(id));
    list.replaceChildren(...(free.length
        ? free.map(({id, name, group, site: from, follow: channel, reserve}) => {
      const line = button('item', make('span', 'grow', name), () => {
        pick({id, name, group});
      });
      line.append(make('span', 'detail', channel && !channel.on && !reserve ? 'Not live yet'
          : channel?.on ? 'Live now' : group || from || ''));
      return line;
    }) : [make('p', 'detail', found.problem
        || (field.value ? 'Not here. Perhaps it married and changed its name'
        : 'That is all of them. Add more on the Streams page first'))]));
  };
  field.oninput = () => {
    clearTimeout(waiting);
    waiting = setTimeout(load, 200);
  };
  field.onkeydown = event => event.key === 'Enter' && isLink(field.value)
    && !(store.status.tv || store.status.guest) && add();
  // on a phone the keyboard would cover the list
  if (!matchMedia('(pointer: coarse)').matches) field.focus();
  load();
}

// ---------- saved sets ----------
const now4 = () => wall.tiles.map(({stream}) => stream?.id || null);
const sameFour = ({streams, big = -1}) =>
  streams.every((stream, place) => (stream?.id || null) === now4()[place]) && big === wall.big;

/** One press, and these four are there. What plays in the same place already goes on. */
function openSet(set) {
  closePicker();
  wall.set = {id: set.id, name: set.name};
  wall.loud = -1;
  wall.big = set.big >= 0 && set.streams[set.big] ? set.big : -1;
  wall.tiles.forEach((tile, place) => {
    if (tile.stream?.id === set.streams[place]?.id && tile.stream) return;
    tile.stream = set.streams[place];
    fill(tile);
  });
  remember();
  show();
}

/** A name to start with. What it is about says the group, and else the day. */
function idea(sets) {
  const groups = new Set(
    wall.tiles.filter(({stream}) => stream).map(({stream}) => (stream.group || '').toLowerCase())
  );
  const about = word => [...groups].length > 0 && [...groups].every(group => group.includes(word));
  const day = new Date().toLocaleDateString('en-GB', {weekday: 'long'});
  const ideas = [
    ...(
      about('sport')       ? ['Offside again', 'Extra time']
        : about('news')    ? ['Bad news first', 'Good news later']
        : about('youtube') ? ['Down the tube', 'Just one more video']
                           : []
    ),
    `${day} on the sofa`, 'Do not disturb', 'I am working', 'Snacks required', 'Remote is mine'
  ];
  return ideas.find(name => !sets.some(set => set.name === name)) || '';
}

async function showSets() {
  let sets = [];
  const list = make('div', 'scroll'), below = make('div', 'wall-save'), said = make('p', 'detail');
  openCard(
    make('h3', '', 'The usual suspects'), list, said, below, button('', 'Close', closePicker)
  );
  const {picker} = wall;
  const isOpenStill = () => wall && wall.picker === picker;
  const attempt = async (path, body, text) => {
    try {
      const answer = await send(path, body);
      if (!isOpenStill()) return null;
      sets = answer.sets;
      said.replaceChildren(text);
      return answer;
    } catch (error) {
      said.replaceChildren(error.message);
      return null;
    }
  };
  const keep = async (id, name) => {
    const answer = await attempt('live/eyes/save', {id, name, streams: now4(), big: wall.big},
        'Saved. They will be back');
    if (!answer) return;
    wall.set = {id: answer.id, name: name.trim()};
    remember();
    show();
    draw();
  };
  const remove = async set => {
    if (!await attempt('live/eyes/remove', {id: set.id}, `${set.name} is gone. `)) return;
    if (wall.set?.id === set.id) wall.set = null;
    said.append(button('', 'Undo', async () => {
      if (await attempt('live/eyes/save',
          {name: set.name, streams: set.streams.map(stream => stream?.id || null), big: set.big},
          `${set.name} is back`)) draw();
    }));
    remember();
    show();
    draw();
  };
  const draw = () => {
    list.replaceChildren(...(sets.length ? sets.map(set => {
      const on = sameFour(set);
      const open = button('item two' + (on ? ' on' : ''),
          make('span', 'grow', make('b', '', set.name),
          make('span', 'detail', set.streams.filter(Boolean).map(({name}) => name).join(', '))),
          () => openSet(set));
      return make('div', 'wall-set', open,
          ...((store.status.tv || store.status.guest) ? []
          : [round('close', `Remove ${set.name}`, () => remove(set))]));
    }) : [make('p', 'detail', (store.status.tv || store.status.guest)
        ? 'No sets yet. Save one on the Mac, and it turns up here'
        : 'No sets yet. Save these four, and they come back with one press')]));
    if ((store.status.tv || store.status.guest)
        || !now4().some(Boolean)) return below.replaceChildren();
    const open = sets.find(({id}) => id === wall.set?.id);
    if (open && sameFour(open)) return below.replaceChildren();
    const field = Object.assign(make('input', 'field'),
        {value: idea(sets), maxLength: 40, autocomplete: 'off', spellcheck: false});
    field.setAttribute('aria-label', 'Name of this set');
    field.onkeydown = event => event.key === 'Enter' && keep('', field.value);
    below.replaceChildren(...(open ? [button('', `Save the changes to ${open.name}`,
        () => keep(open.id, open.name))] : []),
      make('div', 'named', field, button('main', open ? 'Save as new' : 'Save these four',
          () => keep('', field.value))));
  };
  try {
    sets = await send('live/eyes');
  } catch (error) {
    said.textContent = error.message;
  }
  if (isOpenStill()) draw();
}

/** From the player: this stream joins the others, in the first free place. */
export function joinWall(stream) {
  const list = remembered();
  if (!list.some(each => each?.id === stream.id))
    list[Math.max(0, list.findIndex(each => !each))] = stream;
  localStorage.setItem('four', JSON.stringify(list));
  location.replace('#four');
}

addEventListener('keydown', event => {
  if (!wall || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'Escape') {
    if (wall.picker) closePicker();
    else if (event.repeat || fullNow()) return;  // the browser leaves the full screen by itself
    else if (wall.big >= 0) enlarge(wall.big);
    else if (isFull()) leaveFull();
    else leaveTo();
    return;
  }
  if (event.target.matches?.('input')) return;
  const key = event.key.toLowerCase();
  if (/^[1-4]$/.test(key)) hear(key - 1);
  else if (key === 'f') toggleFullOf(wall.box);
  else if (key === 'm') hear(wall.loud < 0 ? Math.max(0, wall.tiles.findIndex(each => each.stream))
      : -1);
  else return;
  event.preventDefault();
});
