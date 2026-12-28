// The pictures of the records: one painted scene for each, 16 by 9. The sleeve is the middle of the
// same scene with the title on it. For a record without a sleeve of its own.
import {C, D, disc, grade, many, O, R, T, waves, Y} from './inks.js';
import {forRecord} from './scenes.js';

let made = 0;
const sky = (...stops) => {
  const id = 'sleeve' + made++;
  return `${grade(id, ...stops)}<path fill="url(#${id})" d="M0-100h1600V900H0z"/>`;
};

const moustache = (x, y, s, c = D, turn = 0) =>
  `<path transform="translate(${x} ${y}) rotate(${turn}) scale(${s})" fill="${c}" d="M0-14
    C-22-44-70-46-98-20c-24 22-52 26-74 2 4 44 44 66 88 58C-48 34-16 22 0 4
    c16 18 48 30 84 36 44 8 84-14 88-58-22 24-50 20-74-2C70-46 22-44 0-14z"/>`;

const SCENES = {
  // a ship that sails on a pair of trousers, under a mirror ball
  bell: () => `${sky('#0d3038', '#17686a', '#4fae9a', '#ffd793')}
    <g opacity=".5" fill="${C}">
      ${many(26, i => `<path
      transform="translate(${(i * 397 + 90) % 1600} ${(i * 211) % 520}) rotate(45)" d="M-7-7h14v14
      H-7z"/>`)}</g>
    ${disc(1100, 392, 312, ['#ffe7ae'], 0)}
    <g fill="none" stroke="#e9b85e" stroke-width="6"><path d="M790 392h620M812 278h576M812 506h576
      M878 172h444M878 612h444M1100 80v624"/><ellipse cx="1100" cy="392" rx="108" ry="312"/>
      <ellipse cx="1100" cy="392" rx="214" ry="312"/><circle cx="1100" cy="392" r="312"/></g>
    <g fill="#fffaf0"><path d="M900 180l70-2-8 92-90 4zM1220 284l84-2 2 100h-80zM894 398h78
      l6 98-74 2z"/></g><g fill="${O}" opacity=".55"><path d="M1006 284h84v100h-92zM1312 398h92
      l-14 100h-76zM1214 512h90l-34 92h-74zM816 284h70l-8 100h-82z"/></g>
      <g fill="${T}" opacity=".45"><path d="M1110 178h84l10 92h-94zM898 512h84l20 92h-70zM1316 284
      h66l22 100h-82z"/></g>
    ${waves(690, '#14807a', 16)}
    <g transform="translate(1100 0) rotate(-2 0 700)"><path fill="${D}" d="M-8 196H8v520H-8z
      M-176 226h352v14h-352z"/><path fill="${R}" d="M2 176h92l-24 18 24 18H2z"/>
      <path fill="${R}" d="M-122 240h244
        c6 30 6 50 2 84-6 46-20 82-22 122 14 70 60 128 104 190-64 26-132 22-196-4 2-70-2-120-10-184-8 64-12 114-10 184-64 26-132 30-196 4 44-62 90-120 104-190-2-40-16-76-22-122-4-34-4-54 2-84z"/>
      <path fill="#b52c18" d="M-122 240h244l4 30h-252zM-6 270H6l-2 90h-8z"/>
        <path fill="${Y}" d="M-22 238h44v34h-44zM-12 248v14h24v-14z" fill-rule="evenodd"/>
        <path fill="none" stroke="#b52c18" stroke-width="6" d="M-108 282c12 30 34 38 62 34M108 282
        c-12 30-34 38-62 34"/>
      <path fill="${T}" d="M-206 636c-20-4 0 0 0 0l28-40 64 30 6 26c-34 4-68 0-98-16z"/>
        <path fill="${Y}" d="M-178 596l24-34 50 24-10 40z"/>
        <path fill="${O}" d="M-154 562l18-30 38 18-6 36z"/>
      <path fill="${T}" d="M206 636l-28-40-64 30-6 26c34 4 68 0 98-16z"/>
        <path fill="${Y}" d="M178 596l-24-34-50 24 10 40z"/>
        <path fill="${O}" d="M154 562l-18-30-38 18 6 36z"/>
      <path fill="${D}" d="M-300 662c70 26 500 26 620-8l52-26c-8 78-52 142-104 152h-440
        c-60-14-110-60-128-118z"/><path fill="#5b3220" d="M-270 700c150 18 420 18 590-6l-8 18
        c-170 22-420 22-574 4z"/>
        ${[-170, -60, 50, 160].map(x => `<circle cx="${x}" cy="746" r="14" fill="${Y}"/>`).join('')}
        </g>
    ${waves(748, '#0f625e', 20, 40)}${waves(806, '#0b4a48', 22, -30)}
      ${waves(856, '#083634', 20, 60)}`,
  // the lamp that makes the weather
  lava: () => `${sky('#2f0d24', '#7c1f3c', '#e0533a', '#ffb964')}
    ${[[210, 250, 1.5, '#f0693e'], [560, 150, .9, '#ff9a4c'], [450, 430, .8, '#ffb35c'],
      [1480, 250, 1.1, '#f0693e'], [1400, 520, .6, '#ffb35c']].map(([x, y, s, c]) => `<path
      transform="translate(${x} ${y}) scale(${s})" fill="${c}" opacity=".62" d="M-130 20
      c-14-50 30-76 70-60 10-46 84-60 112-16 40-20 96 0 90 50 26 40-20 66-66 54-30 34-90 32-112 4-44 14-86 0-94-32z"/>`).join('')}
    ${disc(1100, 470, 370, ['#f27a3f', '#ff9a45', '#ffb553', '#ffd27a'], 46)}
    <path fill="#8c2436" d="M0 700c200-120 420-80 620-30s480-120 980 20v210H0z"/>
      <path fill="#5d1830" d="M0 780c260-80 480-20 800-40s560-40 800 10v150H0z"/>
    <g transform="translate(1100 0)"><path fill="${D}" d="M-58 190H58l26 66H-84z"/>
      <path fill="#6d1b36" d="M-84 256H84c46 120 66 230 58 330L96 690H-96l-46-104
      C-150 486-130 376-84 256z"/><path fill="#a22a3c" d="M-66 256H66c42 120 58 226 50 326L82 690
      H-82l-34-108C-124 482-108 376-66 256z"/>
      <g fill="${Y}"><path d="M-82 690l-20-66c30-44 70-8 100-36 34-30 78-8 104 30l-20 72z"/>
        <path d="M-50 420
        c-6-44 38-76 74-52 34 22 32 70 8 98-12 16-4 40-24 48-26 10-30-24-34-46-3-18-21-24-24-48z"/>
        <circle cx="-54" cy="560" r="22"/><circle cx="58" cy="546" r="14"/>
        <ellipse cx="14" cy="306" rx="34" ry="26"/></g><g fill="${O}">
        <path d="M-84 690l-10-34c40-30 60 0 98-18 34-14 66-4 86 18l-8 34z"/>
        <circle cx="-30" cy="348" r="12"/><circle cx="66" cy="420" r="16"/></g>
      <path fill="#fff" opacity=".28" d="M-62 300c-26 80-36 160-30 240l16 4c-4-80 6-160 32-240z"/>
      <path fill="${D}" d="M-104 690h208l-46 84 76 96h-268l76-96z"/><g>
        ${[T, R, O, Y].map((c, i) => `<path fill="${c}"
        d="M${-94 + i * 6} ${706 + i * 11}h${188 - i * 12}l-6 11h${-176 + i * 12}z"/>`).join('')}
        </g></g>
    <path fill="#34102a" d="M0 858c300-40 560-16 860-20s520-24 740 6v56H0z"/>`,
  // a toaster on the deepest carpet of the seventies
  shag: () => `${sky('#6a230c', '#b9491a', '#e9812b', '#ffc061')}
    ${[[D, 420], [R, 372], [O, 324], [Y, 276], [C, 228]].map(([c, r]) => `<path fill="${c}"
      d="M${1100 - r} 760V${440}a${r} ${r * .82} 0 0 1 ${r * 2} 0V760z"/>`).join('')}
    <g transform="translate(330 0)"><path fill="${D}" d="M-6 330H6v460H-6z"/>
      <path fill="${Y}" d="M-70 220H70l50 130h-240z"/><path fill="${O}" d="M-94 282H94l10 26h-208
      z"/></g>
    <g transform="translate(1100 0)"><g fill="#8a4a22">
      <path d="M-150 420v-110c-26-20-20-66 16-70h108c36 4 42 50 16 70v110z"/>
      <path d="M10 396V282c-26-20-20-66 16-70h108c36 4 42 50 16 70v114z"/></g><g fill="#f0bd72">
      <path d="M-136 420v-118c-24-14-18-46 8-48h96c26 2 32 34 8 48v118z"/>
      <path d="M24 396V274c-24-14-18-46 8-48h96c26 2 32 34 8 48v122z"/></g>
      <path fill="#0f766c" d="M-250 720V470c0-70 40-104 104-104h292c64 0 104 34 104 104v250z"/>
        <path fill="${T}" d="M-236 720V476c0-62 34-94 92-94h288c58 0 92 32 92 94v244z"/>
        <path fill="#0b4f4a" d="M-168 376h148v18h-148zM6 376h148v18H6z"/>
      <g>${[C, Y, O, R].map((c, i) => `<path fill="${c}" d="M-236 ${520 + i * 22}h472v22h-472z"/>`)
        .join('')}</g><path fill="#fff" opacity=".22" d="M-204 470c4-34 24-52 58-56h70
        c-60 10-88 40-92 90v190h-36z"/>
      <path fill="${D}" d="M250 470h16v170h-16zM238 520h56a14 14 0 0 1 14 14v10a14 14 0 0 1-14 14
        h-56z"/><circle cx="180" cy="660" r="24" fill="${D}"/>
        <path stroke="${Y}" stroke-width="6" stroke-linecap="round" d="M180 660l10-14"/></g>
    ${[['#d95b1c', 716], ['#c24a18', 762], ['#a33a14', 812],
      ['#7f2b10', 866]].map(([c, y], line) => `<path fill="${c}" d="M-20 ${y + 30}
      ${many(46, i => `q${line % 2 ? 4 : -6} ${-34 - (i * 7 + line * 5) % 26} ${18 + (i * 5) % 8} ${-46 - (i * 11) % 24}q8 34 ${20 - (i * 5) % 8} ${46 + (i * 11) % 24}`)}V940H-20z"/>`).join('')}
    <g transform="translate(800 806)"><circle r="17" fill="none" stroke="${Y}" stroke-width="7"/>
      <path fill="${C}" d="M26-34l5 13 13 5-13 5-5 13-5-13-13-5 13-5z"/></g>`,
  // autumn: the moustaches fly south
  tache: () => `${sky('#1d4d54', '#5c9d92', '#f0cd88', '#f7a95a')}
    ${disc(1100, 430, 300, ['#ffd66e', Y], 26)}
    <g fill="${O}" opacity=".55"><circle cx="930" cy="510" r="36"/>
      <circle cx="1270" cy="510" r="36"/></g>
    <g transform="translate(1100 372)"><path fill="${D}" d="M-214-70h428v16
      c-14 6-18 20-20 40-6 62-40 94-92 94C46 80 22 40 12-14 8-30-8-30-12-14-22 40-46 80-102 80
      c-52 0-86-32-92-94-2-20-6-34-20-40z"/><path fill="#7a3b1c" d="M-176-46h144
      c-2 60-22 104-70 104-46 0-72-34-74-104zM176-46H32c2 60 22 104 70 104 46 0 72-34 74-104z"/>
      <path fill="${C}" opacity=".5" d="M-160-40h34l-26 60c-6-16-8-36-8-60zM48-40h34L56 24
      C50 6 48-14 48-40z"/></g>
    ${moustache(1100, 556, 1.45)}<path fill="none" stroke="${D}" stroke-width="9"
      stroke-linecap="round" d="M1060 636q40 26 80 0"/>
    ${[[250, 330, .5, -8], [360, 270, .5, -4], [480, 220, .55, 0], [590, 280, .5, 5],
      [690, 350, .46, 8], [1440, 190, .5, 6], [1500, 300, .34, 8],
      [760, 130, .4, -4]].map(([x, y, s, turn]) => moustache(x, y, s, '#123a40', turn)).join('')}
    <path fill="#c4672c" d="M0 720c220-90 420-60 640-20s420 20 960-40v240H0z"/>
    ${[[120, 700, 1, R], [270, 730, .8, O], [430, 720, .95, '#b8391f'], [620, 750, .7, Y],
      [800, 770, .85, R], [1400, 740, .95, O], [1530, 720, 1.1, R]].map(([x, y, s, c]) => `<g
      transform="translate(${x} ${y}) scale(${s})"><path fill="${D}" d="M-8-40H8V90H-8z"/>
      <path fill="${c}" d="M0-190c60 0 84 50 84 104S46 10 0 10s-84-42-84-96 24-104 84-104z"/>
      </g>`).join('')}
    <path fill="#8a3f1c" d="M0 810c300-60 560-10 860-16s500-34 740 0v106H0z"/>
      <path fill="${D}" d="M0 866c320-30 640-6 900-10s480-14 700 0v44H0z"/>`,
  // the wagon with wooden sides, and nobody buckled up
  wagon: () => `${sky('#0f4f5a', '#3f9a93', '#ffd68c', '#ff9d52')}
    ${disc(1100, 420, 320, ['#ffb75a', '#ffc970', '#ffe0a0'], 48)}
    <path fill="#c25a2e" d="M0 640V470l60-14 16-90h180l20 90 70 20v60h120l14-60h110l20 70 60 94z
      M1290 640l30-120h50l14-110h130l16 110h70v120z"/><path fill="#9a3f22" d="M0 640V470l60-14 16-90
      h50l-20 120v154zM1290 640l30-120h50l14-110h40l-20 130v100z"/>
    <path fill="#e08a45" d="M0 624h1600v276H0z"/><g fill="#2c6a56">
      <path d="M620 690V560h26v130zM580 640v-50h16v36h24v14zM646 630v-14h18v-44h16v58zM1500 720V560
      h30v160zM1454 664v-60h18v44h28v16zM1530 646v-16h20v-50h18v66z"/></g>
    <path fill="#5a3325" d="M0 748h1600v152H0z"/>${[T, R, O, Y].map((c, i) => `<path fill="${c}"
      d="M0 ${808 + i * 13}h1600v13H0z"/>`).join('')}
    <g transform="translate(1100 700)">
      <g><path fill="${R}" d="M-268-378h170v78h-170z"/>
        <path fill="#a22a18" d="M-268-350h170v10h-170zM-204-394h42v16h-42z"/>
        <path fill="${Y}" d="M-86-352H42v52H-86z"/><path fill="#c98f14" d="M-52-352h12v52h-12z
        M-4-352H8v52H-4z"/><path fill="${T}" d="M-250-426h120v32h-120z"/></g>
        <path fill="${D}" d="M-322-300H70v10h-392z"/>
      <path fill="${C}" d="M-372-150l34-116c6-18 16-26 36-26H52c26 0 40 8 56 26l78 92 156 16
        c30 4 42 20 42 50v74h-756z"/><path fill="#8b4f28" d="M-364-138h640l84 14v62h-724z"/>
        <g stroke="#6d3b1c" stroke-width="4"><path d="M-364-112H352M-364-88H356"/></g>
        <path fill="none" stroke="#e8c98e" stroke-width="7" d="M-364-138h640l84 14v62h-724z"/>
      <path fill="#1f5c66" d="M-332-166l24-84c4-12 8-16 20-16h76v100zM-196-266h108v100h-108zM-72-266
        H44c18 0 26 4 38 16l66 84H-72z"/>
      <g transform="translate(-268-166)"><path fill="#7c2f18" d="M-34-44c0-40 60-40 60 0z"/>
        <path fill="#f0b98a" d="M-32-46h54v22a27 27 0 0 1-54 0z"/>
        <circle cx="-16" cy="-34" r="4" fill="${D}"/><path stroke="${D}" stroke-width="3"
        fill="none" d="M-24-20q8 7 16 0"/><path fill="${R}" d="M-36 0c0-14 12-14 30-14s32 0 32 14
        z"/></g>
      <g transform="translate(-142-166)"><path fill="#f0b98a" d="M-26-48h52v24a26 26 0 0 1-52 0z"/>
        <path fill="${Y}" d="M-34-20c-6-50 8-66 34-66s40 16 34 66l-10-26c-16 4-32 2-46-8z"/>
        <circle cx="-8" cy="-34" r="4" fill="${D}"/><circle cx="12" cy="-34" r="4" fill="${D}"/>
        <path fill="${O}" d="M-34 0c0-12 14-12 34-12S34-12 34 0z"/></g>
      <g transform="translate(28-166)"><path fill="${D}" d="M-34-32c-4-52 64-60 68-10l-2 16h-14
        l-4-14h-20l-6 24c-10 2-20 0-22-16z"/><path fill="#f0b98a" d="M-16-40h44v22a22 22 0 0 1-44 0
        z"/><circle cx="20" cy="-32" r="4" fill="${D}"/>${moustache(16, -18, .12)}
        <path fill="${T}" d="M-34 0c0-12 14-12 36-12s36 0 36 12z"/></g>
      <path fill="#c9a66a" d="M-392-66h40v22h-40zM346-66h52v22h-52z"/>
        <circle cx="362" cy="-108" r="16" fill="${Y}"/><path fill="${R}" d="M-372-140h18v44h-18z"/>
        <path fill="#8c7a63" d="M-204-152h34v7h-34zM-80-152h34v7h-34z"/>
      ${[-226, 236].map(x => `<g transform="translate(${x}-34)">
        <path fill="${D}" d="M-78-8a78 78 0 0 1 156 0z"/><circle r="62" fill="#1b0d07"/>
        <circle r="38" fill="${C}"/><circle r="24" fill="#c9a66a"/><circle r="9" fill="${D}"/>
        </g>`).join('')}</g>
    <g fill="${C}" opacity=".5"><circle cx="668" cy="716" r="26"/><circle cx="620" cy="700" r="36"/>
      <circle cx="560" cy="712" r="24"/><circle cx="500" cy="704" r="14"/></g>`,
};

const draw = (box, inside) => {
  const holder = document.createElement('template');
  holder.innerHTML = `<svg viewBox="${box}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    ${inside}</svg>`;
  return holder.content.firstElementChild;
};

export const number =
  text => [...String(text)].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 99991, 7);
/** Which scene the record gets that came as number `n`. */
// the first ones have their own, the others a number
export const sceneAt = n => Object.keys(SCENES)[n] || String(n - Object.keys(SCENES).length);
const inside = id => (SCENES[id] ? SCENES[id]() : forRecord(Number(id)));
export const drawRecordScene = id => draw('0 0 1600 900', inside(id));
/**
 * A title in at most three lines, and how large its letters may be so that all of it fits in
 * `room`.
 */
export function inLines(title, room, largest) {
  let lines, most = Math.max(12, title.length / 3 + 3);
  do {  // longer lines with smaller letters, rather than a title without its end
    lines = [];
    for (const word of title.split(/\s+/)) {
      if (lines.length && (lines[lines.length - 1] + ' ' + word).length <= most)
        lines[lines.length - 1] += ' ' + word;
      else
        lines.push(word);
    }
  } while (lines.length > 3 && ++most <= 24);
  const few = lines.slice(0, 3).map(line => (line.length > 24 ? line.slice(0, 23) + '…' : line));
  if (lines.length > 3) few[2] = few[2].replace(/…?$/, '…');
  return {
    lines: few,
    size: Math.min(
      largest / (few.length > 2 ? 1.25 : 1),
      room / (Math.max(...few.map(line => line.length)) * .58)
    )
  };
}

/** The sleeve: the middle of the scene, and the title above it. */
export function drawSleeve(id, title) {
  const {lines, size} = inLines(title, 900, 82);
  const sleeve =
    draw('600 -100 1000 1000', `${inside(id)}<g fill="${C}"
      font-family="-apple-system, system-ui, sans-serif" font-weight="800" font-size="${size}"
      text-anchor="middle" letter-spacing="-2">${lines.map((line, i) => `<text x="1100"
      y="${[14, -14, -24][lines.length - 1] + i * size * .94}"></text>`).join('')}</g>`);
  sleeve.querySelectorAll('text').forEach((text, i) => (text.textContent = lines[i]));
  return sleeve;
}

/** The record itself. The four stripes on its label show that it turns. */
export function drawRecord() {
  const id = 'label' + made++;
  return draw('0 0 200 200', `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
    ${[T, R, O, Y].map((c, i) => `<stop offset="${i / 4}" stop-color="${c}"/>
    <stop offset="${(i + 1) / 4}" stop-color="${c}"/>`).join('')}</linearGradient>
    <circle cx="100" cy="100" r="99" fill="#1a0d07" stroke="#6a4632" stroke-width="1.500"/>
      <g fill="none" stroke="#3a2115" stroke-width="1.200">
      ${[91, 84, 77, 70, 63, 56, 49].map(r => `<circle cx="100" cy="100" r="${r}"/>`).join('')}</g>
    <path fill="${C}" opacity=".1" d="M100 100L54 14a98 98 0 0 1 40-12zM100 100l46 86
      a98 98 0 0 1-40 12z"/><circle cx="100" cy="100" r="35" fill="${C}"/>
      <circle cx="100" cy="100" r="31" fill="url(#${id})"/>
      <circle cx="100" cy="100" r="4" fill="${C}"/>`);
}
