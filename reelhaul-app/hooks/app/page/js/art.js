// Drawings: the icons, and a calm sunset for everything that has no picture.
import {make} from './dom.js';

const ICONS = {
  overview: '<path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/>',
  movie: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 5v14M16 5v14M3 12h18"/>',
  tv: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="m8 3 4 4 4-4"/>',
  music: '<circle cx="7" cy="17" r="3"/><circle cx="17" cy="15" r="3"/><path d="M10 17V6l10-2v11"/>',
  other: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A.5.5 0 0 0 4.5 21H20"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  cloud: '<path d="M7 19a4 4 0 0 1-.5-8A6 6 0 0 1 18 10a4.5 4.5 0 0 1 0 9z"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  ask: '<path d="M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7M12 17h.01"/>',
  alert: '<path d="M12 4 3 19.5h18zM12 10v4.5M12 17h.01"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  resume: '<path d="M8 5.5v13l11-6.5z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
};

const SUNSETS = [  // sky, three hills, sun
  ['#f3d3a0', '#e08a55', '#b9674a', '#7c4a3c', '#fff0c9'],
  ['#e9d7b4', '#b3ab6c', '#7f8850', '#565f3b', '#f6c877'],
  ['#f2c4a0', '#c9705a', '#8e4a4a', '#5a3440', '#ffe2a8'],
  ['#cfdcd0', '#8ba890', '#5f7f74', '#3f5a56', '#f7d58b'],
  ['#f7dfa6', '#dfa44e', '#b5763a', '#74492c', '#fff6dc'],
  ['#e3cfc2', '#b58e83', '#85625f', '#55414a', '#f2b988'],
];

/** Only for the fixed drawings in this file, never for a name. */
function drawing(code) {
  const holder = make('template');
  holder.innerHTML = code;
  return holder.content.firstElementChild;
}

export const icon = name => drawing(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);

/** The same title always gets the same sunset. */
export function sunset(title, width = 200, height = 200) {
  let number = 0;
  for (const letter of title) number = (number * 31 + letter.codePointAt(0)) % 9973;
  const [sky, ...hills] = SUNSETS[number % SUNSETS.length];
  const sun = hills.pop();
  const [x, y, wave] = [width * (.3 + number % 4 * .13), height * .62, number % 3 * 8];
  const radius = Math.min(width, height) * .2;
  const shapes = hills.map((color, i) => {
    const top = y + i * height * .13;
    return `<path fill="${color}" d="M0 ${top}C${width * .25} ${top - height * .09 + wave} ${width * .4} ${top + height * .08} `
      + `${width * .6} ${top}S${width * .9} ${top - height * .07} ${width} ${top + wave / 2}V${height}H0z"/>`;
  });
  return drawing(`<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">`
    + `<path fill="${sky}" d="M0 0h${width}v${height}H0z"/><circle cx="${x}" cy="${height * .42}" r="${radius * 1.5}" fill="${sun}" opacity=".4"/>`
    + `<circle cx="${x}" cy="${height * .42}" r="${radius}" fill="${sun}"/>${shapes.join('')}</svg>`);
}
