// The colours and the few shapes that every drawing of Reelhaul is made with.

export const T = '#17a090';  // teal
export const R = '#e63e25';  // red
export const O = '#ff8420';  // orange
export const Y = '#ffc52e';  // yellow
export const D = '#2b150d';  // dark
export const C = '#fdf0d3';  // cream

export const many = (n, draw) => Array.from({length: n}, (_, i) => draw(i)).join('');

/** Colours one under the other. */
export const grade = (id, ...stops) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${
      stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')
  }</linearGradient>`;

/** A circle in a circle in a circle. */
export const disc = (x, y, r, colors, step) =>
  colors.map((c, i) => `<circle cx="${x}" cy="${y}" r="${r - i * step}" fill="${c}"/>`).join('');

export const waves = (y, c, high = 16, shift = 0) =>
  `<path fill="${c}" d="M${-200 + shift} ${y}${`q50 ${-high} 100 0t100 0`.repeat(10)}V900H-200z"/>`;
