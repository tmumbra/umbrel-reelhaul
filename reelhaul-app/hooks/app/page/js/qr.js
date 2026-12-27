// A square code for the camera of a phone. It holds one short address, made here: nothing is asked
// of another site.
// Always the same size: version 3 with medium protection, which has room for 42 letters.
import {make} from './dom.js';

const SIZE = 29, DATA = 44, CHECK = 26, ROOM = 42;

const power = [], log = [];
for (let i = 0, value = 1; i < 255; i++) {
  power[i] = value;
  log[value] = i;
  value = value << 1 ^ (value > 127 ? 0x11d : 0);
}

const times = (a, b) => (a && b ? power[(log[a] + log[b]) % 255] : 0);

/** The check numbers that let a camera read a code with a scratch on it. */
function checks(data) {
  let maker = [1];
  for (let i = 0; i < CHECK; i++) {
    const next = Array(maker.length + 1).fill(0);
    maker.forEach((value, at) => {
      next[at] ^= value;
      next[at + 1] ^= times(value, power[i]);
    });
    maker = next;
  }
  const rest = [...data, ...Array(CHECK).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    maker.forEach((value, at) => (rest[i + at] ^= times(value, lead)));
  }
  return rest.slice(data.length);
}

function squares(text) {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > ROOM) return null;
  const bits = [];
  const add = (value, size) => {
    for (let i = size - 1; i >= 0; i--) bits.push(value >> i & 1);
  };
  add(4, 4);
  add(bytes.length, 8);
  bytes.forEach(byte => add(byte, 8));
  add(0, Math.min(4, DATA * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let i = 0; bits.length < DATA * 8; i++) add(i % 2 ? 17 : 236, 8);
  const data =
    Array.from({length: DATA}, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));
  const stream = [
    ...data, ...checks(data)
  ].flatMap(byte => Array.from({length: 8}, (_, i) => byte >> (7 - i) & 1));
  const grid = Array.from({length: SIZE}, () => Array(SIZE).fill(null));
  const put = (x, y, on) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && (grid[y][x] = on ? 1 : 0);
  for (const [left, top] of [[0, 0], [SIZE - 7, 0], [0, SIZE - 7]]) {
    for (let y = -1; y < 8; y++) {
      for (let x = -1; x < 8; x++) {
        const far = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        put(left + x, top + y, far !== 2 && far !== 4);
      }
    }
  }
  for (let y = 20; y < 25; y++)
    for (let x = 20; x < 25; x++) put(x, y, Math.max(Math.abs(x - 22), Math.abs(y - 22)) !== 1);
  for (let i = 8; i < SIZE - 8; i++) put(i, 6, i % 2 === 0), put(6, i, i % 2 === 0);
  let rest = 0;  // the kind of protection (0) and the pattern (0), with their own checks
  const format = rest | 0x5412;
  for (let i = 0; i < 15; i++) {
    const on = format >> i & 1;
    if (i < 6)
      put(8, i, on);
    else if (i < 8)
      put(8, i + 1, on);
    else if (i === 8)
      put(7, 8, on);
    else
      put(14 - i, 8, on);
    if (i < 8)
      put(SIZE - 1 - i, 8, on);
    else
      put(8, SIZE - 15 + i, on);
  }
  put(8, SIZE - 8, 1);
  let at = 0;
  for (let right = SIZE - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let step = 0; step < SIZE; step++) {
      const y = up ? SIZE - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (grid[y][x] !== null) continue;
        grid[y][x] = (stream[at++] || 0) ^ ((x + y) % 2 === 0 ? 1 : 0);
      }
    }
  }
  return grid;
}

/** Always dark on light, also at night: a camera wants it so. */
export function code(text) {
  const grid = squares(text);
  const box = make('div', 'code');
  if (!grid) return box;
  const canvas = make('canvas');
  const each = 8, around = 3;
  canvas.width = canvas.height = (SIZE + around * 2) * each;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fffdf9';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#2b241d';
  grid.forEach(
    (row, y) => row.forEach(
      (on, x) => on && pen.fillRect((x + around) * each, (y + around) * each, each, each)
    )
  );
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Code for ' + text);
  box.append(canvas);
  return box;
}
