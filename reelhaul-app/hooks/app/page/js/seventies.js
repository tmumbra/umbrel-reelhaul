// The soft seventies pictures in the corner of a page.
const svg = (box, inside, className) => {
  const place = document.createElement('div');
  place.innerHTML = `<svg viewBox="${box}" class="${className}"
    aria-hidden="true" preserveAspectRatio="xMidYMid slice">${inside}</svg>`;
  return place.firstChild;
};

const reelAt = (x, y, r) => `<path class="s2" fill-rule="evenodd"
  d="${[[x, y, r], ...[0, 1, 2, 3, 4].map(i => [x + r * .585 * Math.cos((i * .4 - .5) * Math.PI), y + r * .585 * Math.sin((i * .4 - .5) * Math.PI), r * .245])].map(([a, b, q]) => `M${a - q} ${b}a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0z`).join('')}"/>`;
const stripes = (d, w = 16) =>
  d.map((path, i) => `<path class="b${i + 1}" fill="none" stroke-width="${w}" d="${path}"/>`)
    .join('');
const CORNERS = {
  // a periscope on a little submarine, in waves of four colors
  overview: `<path class="s3" d="M160 114H254A54 54 0 0 1 308 168V260H258V174a10 10 0 0 0-10-10H160
    z"/><rect class="s2" x="246" y="196" width="74" height="18" rx="8"/>
    <rect class="s2" x="132" y="99" width="42" height="80" rx="14"/>
      <ellipse class="s1" cx="139" cy="139" rx="16" ry="33"/>
      <ellipse class="b1 light" cx="138" cy="139" rx="9" ry="22"/>
    <path class="s2" d="M196 300V262a28 28 0 0 1 28-28H372a28 28 0 0 1 28 28V300z"/>
      ${[244, 298, 352].map(x => `<circle class="s1" cx="${x}" cy="262" r="14"/>
      <circle class="b3 light" cx="${x}" cy="262" r="8"/>`).join('')}
    <path class="s3" d="M96 360C96 312 128 286 178 286H440V360z"/>
    ${[0, 1, 2, 3].map(i => `<path class="b${i + 1} wave" fill="none" stroke-width="10.5"
      d="M-20 ${312 + i * 10}${'q17 -14 34 0t34 0'.repeat(7)}"/>`).join('')}`,
  // an old television with ears, and four colors on its screen
  live: `<g fill="none" stroke-linecap="round" stroke-width="9">
    <path class="l3" d="M250 172L186 116M270 172L342 108"/></g>
    <circle class="s3" cx="186" cy="116" r="11"/><circle class="s3" cx="342" cy="108" r="11"/>
    <path class="s2" d="M212 178a48 34 0 0 1 96 0z"/>
    <path class="s3" d="M122 370h24l-14 50h-20zM388 370h24l12 50h-20z"/>
      <rect class="s3" x="80" y="172" width="372" height="208" rx="28"/>
    <clipPath id="tube"><rect x="104" y="196" width="236" height="160" rx="26"/></clipPath>
      <rect class="s1" x="104" y="196" width="236" height="160" rx="26"/>
    <g clip-path="url(#tube)">${[0, 1, 2, 3].map(i => `<path class="b${i + 1} light"
      d="M104 ${196 + i * 40}h236v40H104z"/>`).join('')}</g>
    <circle class="s1" cx="384" cy="228" r="20"/><circle class="s3" cx="384" cy="228" r="7"/>
      <circle class="s1" cx="384" cy="282" r="20"/><circle class="s3" cx="384" cy="282" r="7"/>`,
  // a suitcase for everything else, with four colors around it
  other: `<g transform="rotate(-6 280 270)"><path class="l3" fill="none" stroke-width="16"
    stroke-linejoin="round" d="M222 176v-26a18 18 0 0 1 18-18h84a18 18 0 0 1 18 18v26"/>
    <rect class="s3" x="100" y="170" width="364" height="222" rx="30"/>
    <rect class="s1" x="116" y="186" width="332" height="190" rx="18"/>
      ${[0, 1, 2, 3].map(i => `<path class="b${i + 1} light" d="M${150 + i * 18} 186h18v190h-18
      z"/>`).join('')}
    <path class="s3" d="M100 262h364v12H100z"/><rect class="s2" x="252" y="250" width="60"
      height="38" rx="9"/><circle class="s3" cx="282" cy="269" r="7"/></g>`,
  // a film projector: two wheels, one box, and light in four colors
  movie: `${[0, 1, 2, 3].map(i => `<path class="b${i + 1} light"
    d="M-20 ${150 + i * 56}L152 ${252 + i * 11}v11L-20 ${206 + i * 56}z"/>`).join('')}
    ${reelAt(236, 138, 62)}${reelAt(384, 124, 76)}
    <path class="s3" d="M214 330h22l-20 90h-24zM398 330h22l22 90h-24z"/>
    <rect class="s2" x="146" y="246" width="50" height="56" rx="8"/>
      <rect class="s3" x="184" y="206" width="262" height="136" rx="24"/>
    <rect class="s1" x="208" y="230" width="120" height="88" rx="12"/>
      <circle class="s1" cx="388" cy="274" r="30"/><circle class="s3" cx="388" cy="274" r="11"/>
    <path class="b2" d="M208 262h120" stroke-width="7"/>
      <path class="b3" d="M208 270h120" stroke-width="7"/>`,
  // a sofa, a lamp, and stripes on the wall
  tv: `${stripes([0, 1, 2, 3].map(i => `M-10 ${150 + i * 16}H190A${110 - i * 16} ${110 - i * 16} 0 0 1 ${300 - i * 16} 260V300`), 16.5)}
    <path class="s3" d="M443 150h8v236h-8z"/><path class="s2" d="M415 90h64l24 66H391z"/>
      <path class="s3" d="M415 384h64v10h-64z"/>
    <path class="s2" d="M112 262a34 34 0 0 1 34-34h224a34 34 0 0 1 34 34v80H112z"/>
      <path class="s1" d="M136 300a14 14 0 0 1 14-14h100a6 6 0 0 1 6 6v52H136zM260 292a6 6 0 0 1 6-6
      h100a14 14 0 0 1 14 14v44H260z"/>
    <path class="s3" d="M78 306a27 27 0 0 1 54 0v34h252v-34a27 27 0 0 1 54 0v52a18 18 0 0 1-18 18H96
      a18 18 0 0 1-18-18z"/><path class="s3" d="M108 376h16l-6 20h-8zM392 376h16l-2 20h-8z"/>`,
  // a cassette, and its tape that runs away as four stripes headphones with a band of four stripes,
  // on two books
  books: `${stripes([0, 1, 2, 3].map(i => `M${150 + i * 16} 300V250A${130 - i * 16} ${130 - i * 16} 0 0 1 ${410 - i * 16} 250V300`), 16.5)}
    <rect class="s3" x="128" y="258" width="72" height="104" rx="30"/>
      <rect class="s2" x="184" y="270" width="26" height="80" rx="12"/>
      <rect class="s3" x="360" y="258" width="72" height="104" rx="30"/>
      <rect class="s2" x="350" y="270" width="26" height="80" rx="12"/>
    <rect class="s2" x="88" y="350" width="400" height="34" rx="9"/>
      <path class="s1" d="M112 357h376v20H112z"/><rect class="s3" x="112" y="386" width="376"
      height="40" rx="9"/><path class="s1" d="M136 394h352v24H136z"/>`,
  music: `${stripes([0, 1, 2, 3].map(i => `M${180 - i * 16} 260V230A${110 + i * 16} ${110 + i * 16} 0 0 1 ${290} ${120 - i * 16}H530`), 16.5)}
    <g transform="rotate(-8 290 270)"><rect class="s3" x="126" y="164" width="330" height="212"
      rx="20"/><rect class="s1" x="148" y="184" width="286" height="132" rx="12"/>
    <path class="b2" d="M148 214h286" stroke-width="7"/>
      <path class="b3" d="M148 222h286" stroke-width="7"/>
      <rect class="s3" x="194" y="238" width="194" height="60" rx="30"/>
    ${[226, 356].map(x => `<circle class="s1" cx="${x}" cy="268" r="20"/>
      <circle class="s3" cx="${x}" cy="268" r="8"/>`).join('')}
      <path class="s2" d="M196 376l14-40h162l14 40z"/></g>`,
};

/**
   Every picture has the same frame, 390 by 240: where it starts (left, top) and how large it is
   drawn. So each one begins at the same spot and runs out of the window on the right and at the
   bottom.
 */
const FRAME = {
  overview: [101, 98, 1],
  live: [80, 96, .9],
  other: [90, 113, .95],
  movie: [82, 48, .9],
  tv: [78, 90, .8],
  music: [112, 63, .92],
  books: [92, 108, .86]
};

const frame = ([left, top, size]) => [left - 90 / size, top, 390 / size, 240 / size].join(' ');

/**
 * The soft picture at the end of the page. The page keeps a free place for it and it moves along
 * with the page, so it never jumps.
 */
export function corner(page) {
  const kind = CORNERS[page] ? page : 'none';
  if (document.body.dataset.corner === kind) return;
  document.body.dataset.corner = kind;
  document.getElementById('corner')?.remove();
  if (kind === 'none') return;
  const picture = svg(frame(FRAME[kind]), CORNERS[kind], '');
  picture.id = 'corner';
  document.body.append(picture);
}
