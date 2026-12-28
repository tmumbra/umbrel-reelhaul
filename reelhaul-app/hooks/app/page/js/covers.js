// The covers of the audiobooks: flat pictures in the four colours. For a book without a cover of
// its own.
import {C, D, disc, O, R, T, Y} from './inks.js';
import {inLines, number} from './sleeves.js';

const rings = (x, y, from, wide, colors) => disc(x, y, from, colors, wide);
const COVERS = {
  alice: [T, C, `${rings(100, 214, 128, 17, [Y, O, R, D])}
    <path fill="${C}" d="M78 158C62 118 62 84 74 82S94 112 94 150zM122 158C138 118 138 84 126 82
      S106 112 106 150z"/><path fill="#f2a58c" d="M81 146C72 120 71 98 76 96S88 120 90 146zM119 146
      C128 120 129 98 124 96S112 120 110 146z"/>
    <ellipse cx="100" cy="176" rx="37" ry="34" fill="${C}"/>
      <circle cx="86" cy="171" r="4.500" fill="${D}"/><circle cx="114" cy="171" r="4.500"
      fill="${D}"/><path fill="${R}" d="M94 181h12l-6 7z"/>`],
  island: [O, D, `${rings(142, 104, 46, 15, [Y, '#ffd96b'])}
    <path fill="${T}" d="M0 152q12.500-10 25 0t25 0 25 0 25 0 25 0 25 0 25 0 25 0v48H0z"/>
      <path fill="#0f7166" d="M0 172q12.500-10 25 0t25 0 25 0 25 0 25 0 25 0 25 0 25 0v28H0z"/>
    <path fill="${D}" d="M46 136h84l-14 26H60zM85 74h5v64h-5z"/>
      <path fill="${C}" d="M92 80c26 8 32 28 30 48H92zM82 88c-20 8-26 24-26 40h26z"/>
      <path fill="${R}" d="M85 70h22l-6 6 6 6H85z"/>`],
  dracula: [D, C, `${rings(100, 112, 58, 12, [R, O, Y])}
    <circle cx="100" cy="112" r="24" fill="${C}"/>
    <path fill="#120804" d="M0 200v-34l34-12 14-40 6 10 6-22 7 22 6-10 9 36 40 12 78-8v46z"/>
      <path fill="#120804" d="M112 98c6-8 14-8 18-2l3-7 4 6 4-6 3 7
      c4-6 12-6 18 2-8-2-12 2-14 8-4-4-8-2-11 6-3-8-7-10-11-6-2-6-6-10-14-8z"/>
    <path fill="${Y}" d="M52 140h5v9h-5zM65 134h5v9h-5z"/>`],
  frank: [Y, D, `<path fill="${R}" d="M0 178h200v22H0z"/><path fill="${O}" d="M0 164h200v14H0z"/>
    <path fill="${D}" d="M44 166h112v34H44z"/>
    <path fill="${T}" d="M60 84h80v66a18 18 0 0 1-18 18H78a18 18 0 0 1-18-18z"/>
      <path fill="${D}" d="M56 70h88v26l-11-8-11 10-11-10-11 10-11-10-11 10-11-10-11 8zM76 118h16v5
      H76zM108 118h16v5h-16zM84 148h32v5H84z"/>
    <circle cx="84" cy="129" r="4.500" fill="${C}"/><circle cx="116" cy="129" r="4.500"
      fill="${C}"/><path fill="#8c7a63" d="M48 128h12v12H48zM140 128h12v12h-12z"/>
      <path stroke="${D}" stroke-width="2.500" fill="none" d="M118 98l10 12M119 107l7-5"/>`],
  holmes: [C, D, `<g fill="none" stroke-width="11">${[T, R, O, Y].map((c, i) => `<path stroke="${c}"
    d="M${137 + i * 11} 132
    V${112 - i * 4}a${36 - i * 5} ${36 - i * 4} 0 0 1 ${36 - i * 5}-${36 - i * 4}H210"/>`).join('')}
    </g>
    <path fill="${D}" d="M24 112c0-7 9-7 13 0 11 20 26 38 48 44 20 5 38-3 45-22h54
      c3 34-16 58-48 58-46 0-92-38-112-80z"/><path fill="#5b3d28" d="M126 128h62v14h-62z"/>`],
  time: [R, C, `${rings(100, 128, 64, 10, [Y, O, D])}<circle cx="100" cy="128" r="35" fill="${C}"/>
    <g stroke="${D}" stroke-width="4.500" stroke-linecap="round" fill="none">
      <path d="M100 128V104M100 128l16 10M100 98v2M100 156v2M70 128h2M128 128h2"/></g>
      <circle cx="100" cy="128" r="4.500" fill="${R}"/>
    <path fill="${T}" d="M0 188h200v12H0z"/><path fill="${D}" d="M52 176h96v12H52z"/>`],
  days: ['#8fcfc4', D, `<circle cx="100" cy="106" r="46" fill="${R}"/>
    <path fill="${O}" d="M100 60c-46 20-46 72 0 92 46-20 46-72 0-92z"/>
    <path fill="${Y}" d="M100 60c-18 20-18 72 0 92 18-20 18-72 0-92z"/>
    <path fill="none" stroke="${D}" stroke-width="2" d="M76 145l14 24M124 145l-14 24"/>
      <path fill="${D}" d="M87 168h26v13H87z"/>
    <path fill="${T}" d="M0 186c26-16 50-16 74-4s70 10 126-12v30H0z"/>
      <path fill="${C}" d="M12 128h34a9 9 0 0 0-9-9 13 13 0 0 0-24 0 9 9 0 0 0-1 9zM152 84h38
      a9 9 0 0 0-9-9 14 14 0 0 0-25-1 10 10 0 0 0-4 10z"/>`],
};

/** One cover. The title stands in one or two lines on top. */
/** Any other book: rings like an old record label, and the title. */
export function plainCover(title) {
  const n = number(title) % 4, ground = [D, '#0f625e', '#8f2a18', '#7a4524'][n],
        {lines, size} = inLines(title, 180, 24);
  const holder = document.createElement('template');
  holder.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">
    <path fill="${ground}" d="M0 0h200v200H0z"/>${rings(100, 200, 98, 15, [T, R, O, Y, C])}
    <g fill="${C}" font-family="-apple-system, system-ui, sans-serif" font-weight="800"
    font-size="${size}" text-anchor="middle" letter-spacing="-.3">
    ${lines.map((line, i) => `<text x="100"
    y="${[46, 36, 28][lines.length - 1] + i * size * 1.05}"></text>`).join('')}</g></svg>`;
  holder.content.querySelectorAll('text').forEach((text, i) => (text.textContent = lines[i]));
  return holder.content.firstElementChild;
}

export function drawCover(id, lines) {
  const [ground, ink, picture] = COVERS[id], size = lines.length > 1 ? 18 : 22;
  const holder = document.createElement('template');
  holder.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">
    <path fill="${ground}" d="M0 0h200v200H0z"/>${picture}
    <g fill="${ink}" font-family="-apple-system, system-ui, sans-serif" font-weight="800"
    font-size="${size}" text-anchor="middle" letter-spacing="-.3">
    ${lines.map((line, i) => `<text x="100" y="${lines.length > 1 ? 25 + i * 19 : 32}"></text>`)
    .join('')}</g></svg>`;
  holder.content.querySelectorAll('text').forEach((text, i) => (text.textContent = lines[i]));
  return holder.content.firstElementChild;
}
