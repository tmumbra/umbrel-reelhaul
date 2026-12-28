// The sign of Reelhaul: four stripes swing around a sun, and the sun is a film reel. It moves while
// a film gets ready.
import {line} from './lines.js';
import {make} from './dom.js';
import {drawing} from './scenes.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const BAND = ['#17a090', '#e63e25', '#ff8420', '#ffc52e'], GROUND = '#2b150d', CREAM = '#fff0cc';
/** The wheel is exactly in the middle, and the film rolls off it to the right. */
const SIGN = `<svg class="sign" aria-hidden="true" viewBox="0 0 1024 1024"><clipPath id="rk">
  <rect width="1024" height="1024" rx="230"/></clipPath><g clip-path="url(#rk)">
  <rect width="1024" height="1024" fill="#2b150d"/><circle cx="512.0" cy="512.0" r="322"
  fill="#17a090"/><circle cx="512.0" cy="512.0" r="292" fill="#e63e25"/>
  <circle cx="512.0" cy="512.0" r="262" fill="#ff8420"/>
  <circle cx="512.0" cy="512.0" r="232" fill="#ffc52e"/>
  <path fill="#2b150d" d="M512.0 714.0H1024V833.0H512.0z"/>
  <path fill="#17a090" d="M190.0 512.0A322 322 0 0 0 512.0 834.0H1024V714.0H512.0V512.0z"/>
  <path fill="#e63e25" d="M220.0 512.0A292 292 0 0 0 512.0 804.0H1024V714.0H512.0V512.0z"/>
  <path fill="#ff8420" d="M250.0 512.0A262 262 0 0 0 512.0 774.0H1024V714.0H512.0V512.0z"/>
  <path fill="#ffc52e" d="M280.0 512.0A232 232 0 0 0 512.0 744.0H1024V714.0H512.0V512.0z"/>
  <circle cx="512.0" cy="512.0" r="202" fill="#fff0cc"/>
  <path fill="#2b150d" d="M462.51 393.83a49.49 49.49 0 1 0 98.98 0a49.49 49.49 0 1 0 -98.98 0z
  M574.90 475.48a49.49 49.49 0 1 0 98.98 0a49.49 49.49 0 1 0 -98.98 0zM531.97 607.60
  a49.49 49.49 0 1 0 98.98 0a49.49 49.49 0 1 0 -98.98 0zM393.05 607.60a49.49 49.49 0 1 0 98.98 0
  a49.49 49.49 0 1 0 -98.98 0zM350.12 475.48a49.49 49.49 0 1 0 98.98 0a49.49 49.49 0 1 0 -98.98 0
  z"/></g></svg>`;
/**
 * The same sign for a small place: thicker stripes, and nothing so fine that it turns into dust.
 */
const SMALL_SIGN = `<svg class="sign" aria-hidden="true" viewBox="0 0 1024 1024"><clipPath id="rm">
  <rect width="1024" height="1024" rx="230"/></clipPath><g clip-path="url(#rm)">
  <rect width="1024" height="1024" fill="#2b150d"/><circle cx="512.0" cy="512.0" r="388"
  fill="#17a090"/><circle cx="512.0" cy="512.0" r="345" fill="#e63e25"/>
  <circle cx="512.0" cy="512.0" r="302" fill="#ff8420"/>
  <circle cx="512.0" cy="512.0" r="259" fill="#ffc52e"/>
  <path fill="#2b150d" d="M512.0 728.0H1024V899.0H512.0z"/>
  <path fill="#17a090" d="M124.0 512.0A388 388 0 0 0 512.0 900.0H1024V728.0H512.0V512.0z"/>
  <path fill="#e63e25" d="M167.0 512.0A345 345 0 0 0 512.0 857.0H1024V728.0H512.0V512.0z"/>
  <path fill="#ff8420" d="M210.0 512.0A302 302 0 0 0 512.0 814.0H1024V728.0H512.0V512.0z"/>
  <path fill="#ffc52e" d="M253.0 512.0A259 259 0 0 0 512.0 771.0H1024V728.0H512.0V512.0z"/>
  <circle cx="512.0" cy="512.0" r="216" fill="#fff0cc"/>
  <path fill="#2b150d" d="M454.76 385.64a57.24 57.24 0 1 0 114.48 0a57.24 57.24 0 1 0 -114.48 0z
  M574.94 472.95a57.24 57.24 0 1 0 114.48 0a57.24 57.24 0 1 0 -114.48 0zM529.03 614.23
  a57.24 57.24 0 1 0 114.48 0a57.24 57.24 0 1 0 -114.48 0zM380.49 614.23a57.24 57.24 0 1 0 114.48 0
  a57.24 57.24 0 1 0 -114.48 0zM334.58 472.95a57.24 57.24 0 1 0 114.48 0a57.24 57.24 0 1 0 -114.48 0
  z"/></g></svg>`;
export const mark = (small = false) => drawing(small ? SMALL_SIGN : SIGN);
const FULL = {
  W: 192,
  H: 108,
  R: 21
},
      SMALL = {
        W: 260,
        H: 92,
        R: 34,
        end: 11
      };
const soft = x => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (6 * x - 15) + 10); };
/**
 * One clock moves it all: every color of the film chases the one before, winds itself around the
 * wheel, and pulls the wheel along.
 */
function loom(canvas, G, mode) {
  const c = canvas.getContext('2d'), box = canvas.getBoundingClientRect(),
        dpr = Math.min(2, devicePixelRatio || 1), full = !G.end;
  canvas.width = box.width * dpr;
  canvas.height = box.height * dpr;
  const z = full ? Math.max(canvas.width / 192, Math.min(canvas.height / 108, canvas.width / 82))
                 : canvas.width / G.W;
  const W = canvas.width / z, H = canvas.height / z, cx = W / 2, cy = H / 2, {R} = G,
        wide = R * 30 / 322, reel = R - wide * 4, right = full ? W + 6 : W - 2;
  const bands = BAND.map((color, i) => {
    const q = R - wide * (i + .5), run = right - cx, sweep = Math.PI * 1.5
        + Math.asin(Math.min(1, reel / (q - wide / 2)));
    const L = run + q * sweep;
    /**
     * Exactly the piece from a to h: first along the floor to the wheel, then around it. The film
     * on the floor lies over the film on the wheel.
     */
    const line = (a, h) => {
      const part = (from, long) => [Math.max(a - from, 0), Math.min(h - from, long)];
      let [m, n] = part(run, q * sweep);
      if (n > m) {
        c.save();
        c.beginPath();
        c.rect(-9, -9, cx + 9, H + 18);
        c.rect(cx - .1, -9, W + 18, cy + reel + 9);
        c.clip();
        c.beginPath();
        c.arc(cx, cy, q, Math.PI / 2 + m / q, Math.PI / 2 + n / q);
        c.stroke();
        c.restore();
      }
      [m, n] = part(0, run);
      if (n > m) {
        c.beginPath();
        c.moveTo(right - m, cy + q);
        c.lineTo(right - n - (n === run ? .1 : 0), cy + q);
        c.stroke();
      }
    };
    return {color, line, L};
  });
  const P = 2.9, D = .6, HOLD = .6, t0 = performance.now();
  let over = 0, live = true, done = () => {};
  const frame = now => {
    if (!live || !canvas.isConnected) return;
    const t = (now - t0) / 1000, gone = over ? (now - over) / 1000 : -1, x = full
        ? soft((gone - .05) / .8) : 0, S = Math.exp(Math.log(125) * x);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    if (full) {
      c.fillStyle = GROUND;
      c.fillRect(0, 0, canvas.width, canvas.height);
    }
    c.setTransform(z, 0, 0, z, 0, 0);
    c.translate(cx, cy);
    c.scale(S, S);
    c.translate(-cx, -cy);
    c.lineWidth = wide * 1.03;
    c.lineCap = 'butt';
    bands.forEach((b, i) => {
      const seg = (h, a) => {
        if (over && mode !== 'brand') a = Math.max(a, b.L * soft((gone - i * .03) / .45));
        if (h - a < .05) return;
        c.strokeStyle = b.color;
        b.line(a, h);
      };
      if (mode === 'brand') return seg(b.L * soft((t - i * .1) / 1.35), 0);
      const u = t / P - i * .038;
      for (let k = Math.max(0, Math.floor(u) - 1); k <= Math.floor(u); k++) {
        if (over && k * P > (over - t0) / 1000) continue;
        seg(b.L * soft((u - k) / D), b.L * soft((u - k - HOLD) / D));
      }
    });
    const turned = mode === 'brand' ? soft(t / 2.2) * 1.2
        : t / P - .1 * Math.sin(t / P * Math.PI * 2), pop = mode === 'brand' ? soft(t / .9)
        : soft(t / .6);
    c.save();
    c.translate(cx, cy);
    c.rotate(turned * Math.PI * 2);
    c.scale(Math.max(reel * pop, .001) / 100, Math.max(reel * pop, .001) / 100);
    const dot = (px, py, size) => { c.beginPath(); c.arc(px, py, size, 0, 7); c.fill(); };
    c.fillStyle = CREAM;
    dot(0, 0, 100);
    c.fillStyle = GROUND;
    for (let i = 0; i < 5; i++) dot(58.5 * Math.cos((i * .4 - .5) * Math.PI),
        58.5 * Math.sin((i * .4 - .5) * Math.PI), 24.5);
    if (x > 0) {  // the middle of the wheel opens, and what comes next is behind it
      c.globalCompositeOperation = 'destination-out';
      dot(0, 0, 24 * Math.min(1, x * 5));
      c.globalCompositeOperation = 'source-over';
    }
    c.restore();
    if (x >= 1) {
      live = false;
      return done();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return {below: (cy + R) * z / dpr, side: (cx + R) * z / dpr, floor: (cy + reel) * z / dpr,
      end: f => { if (!over) { done = f; over = performance.now(); } }};
}

const LEAST = 1200;  // long enough to see the stripes swing around once

/**
 * The stripes over a film that opens. `seen` comes true when they had their moment; `end` opens
 * them onto the film.
 */
export function curtain(box) {
  const words = make('p', '', make('span', '', line())), canvas = make('canvas'),
        shade = make('div', 'curtain', canvas, words);
  box.append(shade);
  let over = false, skip = () => {};
  const film = calm() ? null : loom(canvas, FULL, 'load');
  if (film) {
    // the words stand on the ribbon, right of the wheel. On a narrow screen there is no room, and
    // they stand under it
    const room = shade.clientWidth - film.side - 48, size = Math.min(31, room / 14.5);
    if (size > 15) {
      words.classList.add('on-ribbon');
      Object.assign(words.style, {
        left: `${film.side + 20}px`,
        top: `${film.floor - size * 1.2 - 10}px`,
        fontSize: `${size}px`
      });
    } else
      words.style.top = `calc(${film.below}px + 3vh)`;
  }
  const talk = setInterval(() => {
    const old = words.lastChild;
    old.className = 'out';
    setTimeout(() => old.remove(), 600);
    words.append(make('span', '', line()));
  }, 2600);
  const seen = new Promise(done => {
    skip = done;
    setTimeout(done, film ? LEAST : 300);
  });
  const end = () => {
    if (over) return;
    over = true;
    clearInterval(talk);
    skip();
    shade.classList.add('open');
    if (film) film.end(() => shade.remove());
    // also when this page rests in the background and nothing is drawn
    setTimeout(() => shade.remove(), film ? 1500 : 300);
  };
  return {seen, end};
}

/**
 * The same, but only for a film that is not there at once. One that starts right away shows
 * nothing else first.
 */
export function curtainIfSlow(box) {
  let shade = null, over = false;
  const soon = setTimeout(() => box.isConnected && !over && (shade = curtain(box)), 400);
  return {seen: Promise.resolve(), end: () => {
    over = true;
    clearTimeout(soon);
    shade?.end();
  }};
}

/**
 * A film that has to stop for a moment: the small stripes, after a short while, instead of a bare
 * circle.
 */
export function whileStuck(box) {
  let wait = null, soon = 0;
  const look = () => {
    const stuck = box.classList.contains('waiting') && !box.querySelector('.curtain, .player-ask');
    if (stuck && !wait && !soon) {
      soon = setTimeout(() => {
        soon = 0;
        if (!box.isConnected || !box.classList.contains('waiting')
            || box.querySelector('.curtain')) return;
        const canvas = make('canvas');
        wait = make('div', 'stuck', canvas, make('p', '', line()));
        // a long wait is not boring either
        const words = wait.lastChild, talk =
            setInterval(() => (words.isConnected ? (words.textContent = line())
            : clearInterval(talk)), 4000);
        box.append(wait);
        if (!calm()) loom(canvas, SMALL, 'load');
      }, 500);
    } else if (!stuck) {
      clearTimeout(soon);
      soon = 0;
      const old = wait;
      wait = null;
      old?.classList.add('bye');
      setTimeout(() => old?.remove(), 500);
    }
  };
  new MutationObserver(look).observe(box, {attributes: true, attributeFilter: ['class']});
}
