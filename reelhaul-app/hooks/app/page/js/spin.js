// "What do you want?" A press on the sign, and the page goes into it: the reel turns with five
// films and stops at one.
// It only chooses. The film's page opens with Play ready, and nothing starts by itself.
import {button, byId, make, wait} from './dom.js';
import {drawing} from './scenes.js';
import {travel} from './travel.js';

const COLOURS = ['#17a090', '#e63e25', '#ff8420', '#ffc52e'], LONG = 1500;
const soft = x => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
      bounce = x => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);
const still = matchMedia('(prefers-reduced-motion:reduce)');
let reel, tail, hub, point, said, holes, offers, leave, tooth = 0, kick = 0, lastWon = null;
let up = 0, turn = 0, film = 0, pop = 0, won = -1, five = [], drops = [], running = false,
    busy = false, going = false;
export const spinning = () => running;

/** Where everything is, in the points of this window. */
function sizes() {
  const wide = document.documentElement.clientWidth, high = innerHeight, tall = wide <= 720,
        z = tall ? wide * .8 / 960 : Math.min(wide / 1920, high / 1080);
  if (!home) {  // measured once, before the page grows
    const sign = byId('top').querySelector('.logo svg').getBoundingClientRect();
    home = {from: [sign.left + sign.width / 2, sign.top + sign.height / 2], page: sign.width / 66};
  }
  return {
    ...home,
    z,
    to: tall ? [wide * .44, high * .42] : [560 * z + Math.max(0, wide - 1920 * z) / 2, high / 2]
  };
}
let home = null;

function paint() {
  const {page, z, from, to} = sizes(), first = 23 * page / 480,
                        now = first * Math.pow(z / first, up),
                        part = (now - first) / (z - first || 1),
                        x = from[0] + (to[0] - from[0]) * part,
                        y = from[1] + (to[1] - from[1]) * part;
  for (const each of [byId('top'), byId('main')]) {
    Object.assign(
      each.style,
      up ? {
        transformOrigin: `${from[0]}px ${from[1]}px`,
        transform: `translate(${x - from[0]}px, ${y - from[1]}px) scale(${now / first})`,
        opacity: Math.max(0, 1 - up * 1.9),
        visibility: up > .55 ? 'hidden' : ''
      }
         : {transformOrigin: '', transform: '', opacity: '', visibility: ''}
    );
  }
  for (const id of ['holo', 'alive', 'corner'])
    if (byId(id)) byId(id).style.opacity = up ? Math.max(0, 1 - up * 2.4) : '';
  Object.assign(reel.style, {
    visibility: up > .02 ? 'visible' : 'hidden',
    transform: `translate(${x - 480}px, ${y - 480}px) scale(${now})`
  });
  for (const each of tail.children) each.setAttribute('width', film * LONG * 2);
  hub.style.transform = `rotate(${turn}deg)`;
  holes.forEach((hole, i) => {
    const at = (turn + i * 72) * Math.PI / 180;
    const size = (won === i ? 1 : 1 - .2 * pop) * drops[i];
    hole.style.transform =
      `translate(${Math.cos(at) * 304}px, ${Math.sin(at) * 304}px) scale(${size})`;
    hole.style.boxShadow = won === i && pop
        ? `0 0 0 ${6 * pop}px #fdf5e4, 0 0 0 ${15 * pop}px #2b150d` : 'none';
  });
  const now_at = Math.floor((turn + 36) / 72);
  if (now_at !== tooth) [tooth, kick] = [now_at, 1];
  kick *= .86;
  if (innerWidth > 720) {
    // the words stand on the tape and shrink with the reel, whatever shape the window has
    const left = to[0] + 532 * z;  // right under the pointer
    Object.assign(said.style, {
      left: `${left}px`,
      top: `${to[1] + 310 * z}px`,
      width: `${document.documentElement.clientWidth - left - 60 * z}px`,
      height: `${124 * z}px`,
      fontSize: `${92 * z}px`,
      lineHeight: `${112 * z}px`
    });
  } else
    said.removeAttribute('style');
  Object.assign(point.style, {
    left: `${to[0] + 532 * z}px`,
    top: `${to[1] - 54 * z}px`,
    width: `${113 * z}px`,
    height: `${108 * z}px`,
    transform: `rotate(${-kick * 22}deg)`
  });
}

/** Runs until the time is over. Once somebody leaves, everything but the way out stops. */
const run = (time, step, way_out = false) => new Promise(done => {
  const begin = performance.now();
  (function next(now) {
    if (going && !way_out) return done();
    const x = Math.min(1, Math.max(0, (now - begin) / time));
    step(x);
    paint();
    if (x < 1) requestAnimationFrame(next);
    else done();
  })(begin);
});

function say(text) {
  const before = said.lastElementChild, line = make('b', '', text), time = still.matches ? 1 : 380,
        usual = parseFloat(getComputedStyle(said).fontSize);
  said.append(line);
  if (line.scrollWidth > said.clientWidth)
    line.style.fontSize = `${Math.max(usual * .48, usual * said.clientWidth / line.scrollWidth)}px`;
  before
    ?.animate(
      [{transform: 'none', opacity: 1}, {transform: 'translateY(-50%)', opacity: 0}],
      {duration: time, fill: 'forwards'}
    )
    .finished.then(() => before.remove());
  line.animate(
    [{transform: 'translateY(60%)', opacity: 0}, {transform: 'none', opacity: 1}],
    {duration: time, easing: 'cubic-bezier(.2,.8,.3,1)'}
  );
}

function sign(text, on) {
  const logo = byId('top').querySelector('.logo');
  logo.querySelector('.asks').textContent = text;
  logo.classList.toggle('said', on);
}

async function roll(first) {
  won = -1;
  const to = Math.floor(Math.random() * 5), from = turn,
        goal = from + 1800 + (((-to * 72 - from) % 360) + 360) % 360, over = 4 + Math.random() * 7;
  say('What do we have?');
  await run(
    still.matches ? 600
      : first     ? 4600
                  : 4200,
    x => (turn = from + (goal + over - from) * (1 - Math.pow(1 - x, 3.4)))
  );
  await run(620, x => (turn = goal + over * Math.pow(1 - x, 2) * Math.cos(x * 8)));
  if (going) return;
  [turn, won, lastWon] = [goal, to, five[to].id];
  say(five[to].name);
  await run(460, x => (pop = bounce(x)));
  if (going) return;
  pop = 1;
  paint();
  holes[to].focus({preventScroll: true});
}

function pick() {
  const list = offers(), others = list.filter(each => each.id !== lastWon),
        from = others.length >= 5 ? others : list;
  for (let i = from.length; i > 1;) {
    const j = Math.floor(Math.random() * i--);
    [from[i], from[j]] = [from[j], from[i]];
  }
  return from.length ? Array.from({length: 5}, (_, i) => from[i % from.length]) : [];
}

export async function spin() {
  if (busy || running) return;
  five = pick();
  if (!five.length) return void travel('#home');
  busy = running = true;
  scrollTo(0, 0);
  home = null;
  document.activeElement?.blur();
  document.body.classList.add('spinning');
  sign('What do we have?', true);
  [won, pop, film, turn, drops] = [-1, 0, 0, 0, [0, 0, 0, 0, 0]];
  said.replaceChildren();
  holes.forEach((hole, i) => {
    const {name, picture, printed: face} = five[i], [x, y] = face || [.5, .36],
        keep = (value, least, most) => Math.max(least, Math.min(most, value));
    const poster = picture();
    Object.assign(poster.style, {left: `${face ? keep(128 - x * 307, -51, 0) : -25}px`,
        top: `${face ? keep(110 - y * 461, -205, -26) : -60}px`});
    hole.replaceChildren(poster);
    hole.setAttribute('aria-label', name);
  });
  await run(still.matches ? 1 : 1500, x => {
    up = soft(x);
    turn = -260 * (1 - soft(x));
    film = Math.max(0, (x - .72) / .28);
    drops = drops.map((_, i) => {
      const q = Math.max(0, Math.min(1, (x - .62 - i * .05) / .17));
      return q ? bounce(q) : 0;
    });
  });
  if (going) return;
  up = 1;
  reel.classList.add('on');
  document.body.classList.add('spun');
  await roll(true);
  if (!going) busy = false;
}

/** The reel rolls back into the sign. `with_it` moves along on the same clock. */
async function close(with_it = () => {}) {
  reel.classList.remove('on');
  document.body.classList.remove('spun');
  const from = turn, big = pop;
  await run(still.matches ? 1 : 950, x => {
    up = 1 - soft(x);
    turn = from - soft(x) * 300;
    film = Math.max(0, 1 - x * 4);
    pop = Math.min(big, Math.max(0, 1 - x * 4));
    with_it(soft(x));
  }, true);
  up = 0;
  paint();
  document.body.classList.remove('spinning');
  running = going = busy = false;
  sign('What do you want?', false);
}

export async function out() {
  if (going || up < 1) return;
  going = busy = true;
  await wait(30);  // what still turned has stopped
  await close();
  byId('top').querySelector('.logo').focus({preventScroll: true});
}

/** Its picture flies from the reel to its place on the page of the film. */
async function take(i) {
  if (going || up < 1) return;
  going = busy = true;
  await wait(30);
  const from = holes[i].getBoundingClientRect(), flying = make('div', '', five[i].picture());
  flying.id = 'flying';
  document.body.append(flying);
  const poster = leave(five[i]), {left, top, width, height} = placeOn(poster),
        corner = parseFloat(getComputedStyle(poster).borderTopLeftRadius) || 12;
  const a = [from.left, from.top, from.width, from.height, from.width / 2],
        b = [left, top, width, height, corner];
  [won, pop, drops[i], poster.style.opacity] = [-1, 0, 0, 0];
  const fly = part => ['left', 'top', 'width', 'height', 'borderRadius'].forEach(
    (name, j) => (flying.style[name] = `${a[j] + (b[j] - a[j]) * part}px`)
  );
  fly(0);
  await close(fly);
  poster.style.opacity = '';
  flying.remove();
  byId('content').querySelector('.go')?.focus({preventScroll: true});
}

/** Where this will be once the page has its own size again. */
function placeOn(element) {
  const main = byId('main'), kept = main.style.transform;
  main.style.transform = '';
  const box = element.getBoundingClientRect();
  main.style.transform = kept;
  return box;
}

/**
 * `offered` are the films that may be on it: {id, name, picture, face}. `opened` opens the page of
 * one and gives back its poster.
 */
export function startSpin(offered, opened) {
  [offers, leave] = [offered, opened];
  let grooves = '';
  for (let r = 435; r > 122; r -= 6)
    grooves += `<circle cx="480" cy="480" r="${r}" fill="none" stroke="#e2c795"
      stroke-width="${(1.6 + 1.1 * Math.sin(r / 19)).toFixed(2)}"/>`;
  reel = make('div', '', drawing(`<svg viewBox="0 0 960 960" aria-hidden="true"><g>
    ${COLOURS.map((colour, i) => `<circle cx="480" cy="480" r="${480 - i * 9}" fill="${colour}"/>`)
    .join('')}</g><g class="tail">${COLOURS.map((colour, i) => `<rect x="480" y="${951 - i * 9}"
    width="0" height="9.6" fill="${colour}"/>`).join('')}</g>
    <circle cx="480" cy="480" r="444" fill="#fdf5e4"/>${grooves}</svg>`));
  reel.id = 'reel';
  hub = button('hub', drawing(`<svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="31" fill="currentColor"/><g fill="#2b150d">
    <circle cx="50" cy="50" r="13"/>${[0, 120, 240].map(a => `<rect x="46" y="29" width="8"
    height="21" rx="2" transform="rotate(${a} 50 50)"/>`).join('')}</g></svg>`),
      async () => {
    if (busy) return;
    busy = true;
    const big = pop;
    await run(260, x => (pop = big * (1 - x)));
    await roll();
    if (!going) busy = false;
  });
  hub.setAttribute('aria-label', 'Spin again');
  holes = Array.from({length: 5}, (_, i) => button('hole', '', () => take(i)));
  reel.append(hub, ...holes);
  point = drawing(
    '<svg viewBox="0 0 92 88" aria-hidden="true">'
      + '<path d="M76 14 L4 44 L76 74 Q92 74 92 44 Q92 14 76 14Z"/><circle cx="74" cy="44" r="9"/>'
      + '</svg>'
  );
  point.id = 'point';
  said = make('div');
  said.id = 'said';
  said.setAttribute('role', 'status');
  document.body.append(reel, point, said);
  tail = reel.querySelector('.tail');
  addEventListener('resize', () => running && up === 1 && ((home = null), paintAgain()));
  addEventListener('keydown', event => {
    if (!running) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape' || event.key === 'Backspace') return event.preventDefault(), out();
    if (!event.key.startsWith('Arrow') || up < 1) return;
    event.preventDefault();  // around the reel, and to the middle to turn it again
    const now = holes.indexOf(document.activeElement);
    if (now < 0) holes[Math.max(0, won)].focus();
    else if (event.key === 'ArrowLeft') hub.focus();
    else holes[(now + (event.key === 'ArrowUp' ? 4 : 1)) % 5].focus();
  }, true);
  document.addEventListener(
    'pointerdown', event => running && up === 1 && !event.target.closest('#reel') && out()
  );
}

/**
 * Another window size: the sign is somewhere else now, so it is measured without the page being
 * large.
 */
function paintAgain() {
  const main = byId('main'), top = byId('top');
  [main.style.transform, top.style.transform] = ['', ''];
  sizes();
  paint();
}
