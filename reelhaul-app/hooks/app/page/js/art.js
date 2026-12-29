// Drawings: the icons, and a calm sunset for everything that has no picture.
import {make} from './dom.js';

const ICONS = {
  overview: '<path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/>',
  movie: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 5v14M16 5v14M3 12h18"/>',
  tv: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="m8 3 4 4 4-4"/>',
  music:
    '<circle cx="7" cy="17" r="3"/><circle cx="17" cy="15" r="3"/><path d="M10 17V6l10-2v11"/>',
  books:
    '<path d="M4 17v-4a8 8 0 0 1 16 0v4"/><rect x="3" y="14" width="4.500" height="6.500" rx="2"/>'
      + '<rect x="16.500" y="14" width="4.500" height="6.500" rx="2"/>',
  sofa:
    '<path d="M5 11V8.500A2.500 2.500 0 0 1 7.500 6h9A2.500 2.500 0 0 1 19 8.500V11M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v4a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17zM6 18.500V20M18 18.500V20"/>',
  tools:
    '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/>'
      + '<circle cx="9" cy="17" r="2"/>',
  other:
    '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A.5.5 0 0 0 4.5 21H20"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  cloud: '<path d="M7 19a4 4 0 0 1-.5-8A6 6 0 0 1 18 10a4.5 4.5 0 0 1 0 9z"/>',
  antenna:
    '<rect x="3.5" y="9" width="17" height="11" rx="2.4"/>'
      + '<path class="ears" d="M12 9 7.5 3.5M12 9l4.5-5.5"/><path d="M17 13v.01M17 16v.01"/>',
  // sliders: a gear looks too much like the sun
  settings:
    '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/>'
      + '<circle cx="9" cy="17" r="2"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  ask:
    '<circle cx="12" cy="12" r="9"/>'
      + '<path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.4M12 16.5h.01"/>',
  gauge: '<path d="M4.5 17a8.5 8.5 0 1 1 15 0M12 13l4-4"/><circle cx="12" cy="13" r="1"/>',
  work:
    '<rect x="3.5" y="5" width="17" height="5.5" rx="1.6"/>'
      + '<rect x="3.5" y="13.5" width="17" height="5.5" rx="1.6"/>'
      + '<path d="M7 7.75h.01M7 16.25h.01"/>',
  moon: '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/>'
      + '<path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"/>',
  quality:
    '<rect x="3" y="5" width="18" height="14" rx="3"/>'
      + '<path d="M7 9v6M11 9v6M7 12h4M14 9h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2z"/>',
  disk: '<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 14h4M17 14h.01"/>',
  bookmark: '<path d="M7 4h10v16l-5-4-5 4z"/>',
  // one film before the others
  group:
    '<rect x="3" y="8" width="11" height="13" rx="2.500"/>'
      + '<path d="M7.500 5H15a2.500 2.500 0 0 1 2.500 2.500V17M12 2h6.500a2.500 2.500 0 0 1 2.500 2.500V13"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  captions:
    '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 11h4M14 11h3M7 15h7M17 15h.01"/>',
  alert: '<path d="M12 4 3 19.5h18zM12 10v4.5M12 17h.01"/>',
  grid:
    '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/>'
      + '<rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/>'
      + '<rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/>'
      + '<rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m15.5 15.5 4.5 4.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4"/>',
  up: '<path d="M12 20V8M7 12l5-5 5 5M5 4h14"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  resume: '<path d="M8 5.5v13l11-6.5z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  next: '<path d="m10 6 6 6-6 6"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  onward: '<path d="M6 6v12l9-6zM18 6v12"/>',
  before: '<path d="M18 6v12l-9-6zM6 6v12"/>',
  shuffle:
    '<path d="M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 10l5 5M21 10l-5 5"/>',
  full:
    '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',
  unfull:
    '<path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M20 9h-3.5A1.5 1.5 0 0 1 15 7.5V4M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20M4 15h3.5A1.5 1.5 0 0 1 9 16.5V20"/>',
  small:
    '<path d="M21 11V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h5"/>'
      + '<rect x="13" y="14" width="8" height="6" rx="1.5"/>',
  large: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 14l3-3M8 11v3h3"/>',
  cast:
    '<path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5M3 19h.01M3 15.5A3.5 3.5 0 0 1 6.5 19M3 12a7 7 0 0 1 7 7"/>',
  back10:
    '<path d="M4 5v4.5h4.5M4.600 9.5A8 8 0 1 1 4 13"/>'
      + '<text x="12" y="15.8" font-size="7.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">10</text>',
  ahead10:
    '<path d="M20 5v4.5h-4.5M19.400 9.5A8 8 0 1 0 20 13"/>'
      + '<text x="12" y="15.8" font-size="7.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">10</text>',
  back30:
    '<path d="M4 5v4.5h4.5M4.600 9.5A8 8 0 1 1 4 13"/>'
      + '<text x="12" y="15.8" font-size="7.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">30</text>',
  ahead30:
    '<path d="M20 5v4.5h-4.5M19.400 9.5A8 8 0 1 0 20 13"/>'
      + '<text x="12" y="15.8" font-size="7.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">30</text>',
  live:
    '<path d="M10 9v6l5-3zM6.7 6.7a7.5 7.5 0 0 0 0 10.6M17.3 6.7a7.5 7.5 0 0 1 0 10.6M4 4a11.3 11.3 0 0 0 0 16M20 4a11.3 11.3 0 0 1 0 16"/>',
  star:
    '<path d="m12 4 2.5 5.200 5.700.8-4.100 4 1 5.600-5.100-2.700-5.100 2.700 1-5.600-4.100-4 5.700-.8z"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  hop: '<path d="M4 8h11a4 4 0 0 1 0 8H9M7 5 4 8l3 3M12 13l-3 3 3 3"/>',
  umbrel:
    '<path d="M3 13a9 9 0 0 1 18 0c-1.500-1.600-3.500-1.600-4.500 0-1.500-1.600-3.500-1.600-4.500 0-1.500-1.600-3.500-1.600-4.500 0-1-1.600-3-1.600-4.500 0z"/><path d="M12 13v5.500a2 2 0 0 0 4 0"/>',
  airplay:
    '<path d="M6 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-1M12 15l5 6H7z"/>',
};

const SUNSETS = [
  // sky, three hills, sun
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

export const icon = name => drawing(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
  ${ICONS[name]}</svg>`);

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
    return `<path fill="${color}"
      d="M0 ${top}C${width * .25} ${top - height * .09 + wave} ${width * .4} ${top + height * .08} `
      + `${width * .6} ${top}S${width * .9} ${top - height * .07} ${width} ${top + wave / 2}V${height}H0z"/>`;
  });
  return drawing(
    `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">`
    + `<path fill="${sky}" d="M0 0h${width}v${height}H0z"/>
      <circle cx="${x}" cy="${height * .42}" r="${radius * 1.5}" fill="${sun}" opacity=".4"/>`
    + `<circle cx="${x}" cy="${height * .42}" r="${radius}" fill="${sun}"/>${shapes.join('')}</svg>`
  );
}
