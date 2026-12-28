// The wide pictures of the audiobooks, 16 by 9: in colour on a card, and in black and white across
// the whole screen. Only the classics have one; every other book gets a scene by its title.
import {C, D, disc, grade, many, O, R, T, waves, Y} from './inks.js';

const glow = (id, c) => `<radialGradient id="${id}"><stop offset="0" stop-color="${c}"
  stop-opacity=".9"/><stop offset=".45" stop-color="${c}" stop-opacity=".28"/>
  <stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
const sky = id => `<path fill="url(#${id})" d="M0 0h1600v900H0z"/>`;
const stars = n => many(n, i => `<circle cx="${(i * 397 + i * i * 53) % 1600}"
  cy="${(i * 173 + i * i * 37) % 520}" r="${1 + (i % 3) * .8}" fill="${C}"
  opacity="${.35 + (i % 4) * .15}"/>`);
const bat = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" fill="#0c0503"
  d="M-50 0C-40-22-20-26-10-10l5-16 5 9 5-9 5 16
  c10-16 30-12 40 10-14-7-23-3-29 10-7-9-13-6-21 14-8-20-14-23-21-14-6-13-15-17-29-10z"/>`;
const cloud = (x, y, s, c = C, o = .85) =>
  `<path transform="translate(${x} ${y}) scale(${s})" fill="${c}" opacity="${o}" d="M0 0h230
    a34 34 0 0 0-30-34 52 52 0 0 0-92-26 42 42 0 0 0-66 26A30 30 0 0 0 0 0z"/>`;

const SCENES = {
  // a ship before a sun as large as the sea
  island: `${grade('is', '#7a2413', '#d9512a', '#ffb347', '#ffe0a0')}${sky('is')}
    ${disc(1080, 400, 330, ['#ff9a3c', '#ffb04a', '#ffc861', '#ffe29a'], 52)}
    ${cloud(150, 210, 1.3, '#fff0d0', .35)}${cloud(620, 130, .9, '#fff0d0', .3)}
      ${cloud(1330, 190, 1, '#fff0d0', .4)}
    <path fill="#8a3a22" d="M1290 600c60-90 130-110 190-60 40-40 90-30 120 10v70h-310z"/>
      <g fill="none" stroke="#5a2414" stroke-width="13" stroke-linecap="round">
      <path d="M1440 560c-6-70 4-130 30-180"/><path stroke-width="17" d="M1470 380
      c-50-26-96-14-120 22M1470 380c-20-44-66-62-108-40M1470 380c22-42 66-50 104-26M1470 380
      c50-14 90 10 104 46M1470 380c12 30 10 60-4 88"/></g>
    ${waves(600, '#1c8378', 14)}
    <g transform="translate(1010 610)"><path fill="${D}" d="M-250-60c70 22 330 24 470-14l54-26
      c-6 70-50 118-96 128h-346c-46-12-74-44-82-88z"/><path fill="#4a2415" d="M-226-26h460l-10 16
      h-440z"/><path fill="${D}" d="M-136-420h12v370h-12zM8-480h14v420H8zM140-390h11v320h-11z
      M262-108l110-52 4 8-112 60z"/>
      <path fill="${C}" d="M-208-390
        c60 26 104 26 154 0 22 50 22 90 6 136-56-22-110-22-166 0 20-46 22-86 6-136zM-216-236
        c64 24 120 24 178 0 20 48 18 92 0 140-64-20-126-20-190 0 20-48 26-92 12-140zM-66-446
        c64 28 108 28 164 0 22 56 22 98 6 148-60-24-116-24-176 0 20-50 24-94 6-148zM-78-280
        c70 26 128 26 192 0 22 56 20 108 0 162-68-22-138-22-208 0 22-54 30-106 16-162zM84-360
        c48 22 84 22 126 0 18 44 18 78 4 120-46-18-90-18-136 0 16-40 18-76 6-120zM78-220
        c54 20 96 20 144 0 16 40 14 76 0 118-52-16-104-16-158 0 18-40 24-78 14-118z"/>
      <path fill="${R}" d="M22-482h74l-22 18 22 18H22z"/>
        <path fill="${D}" opacity=".16" d="M-150-376
        c30 6 60 4 90-8 24 50 22 88 8 130-30-12-60-16-90-14zM14-432
        c30 4 58 0 84-14 22 56 22 98 6 148-28-12-58-18-90-18z"/></g>
    ${waves(640, '#14695f', 20, 40)}${waves(705, '#0e4d46', 24, -30)}
      ${waves(790, '#093632', 28, 60)}`,
  // a cat that is mostly a smile, over mushrooms by night
  alice: `${grade('al', '#0c2f33', '#14555a', '#1f8a80', '#7cc7a8')}${glow('alg', '#ffe29a')}
    ${sky('al')}${stars(60)}<circle cx="1130" cy="330" r="430" fill="url(#alg)"/>
    ${disc(1130, 330, 235, ['#ffe9b0', '#fff3cf'], 22)}
    <path fill="none" stroke="#0a2022" stroke-width="46" stroke-linecap="round" d="M1640 470
      C1420 430 1240 470 1040 452 900 440 820 470 700 430"/>
      <path fill="none" stroke="#0a2022" stroke-width="20" stroke-linecap="round" d="M880 448
      c-40-50-90-70-150-66M1420 450c20-70 70-110 140-120"/>
    ${[[700, 372], [650, 420], [780, 340], [1500, 300], [1570, 350], [720, 470],
      [1590, 270]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="74" ry="46" fill="#0f3b3a"/>`)
      .join('')}
    <g transform="translate(1130 300)"><path fill="#3a1a3a" d="M-190 130c-40-90-20-190 40-226
      l-14-96 86 52c46-16 110-16 156 0l86-52-14 96c60 36 80 136 40 226z"/><g fill="#5c2c56">
      <path d="M-150-40c30 20 60 24 90 14l-6 30c-34 8-66 0-92-18zM150-40c-30 20-60 24-90 14l6 30
      c34 8 66 0 92-18zM-40-140h80l-14 54h-52z"/></g>
      <path fill="${Y}" d="M-124-32c24-40 72-40 92 0-20 36-68 36-92 0zM124-32
        c-24-40-72-40-92 0 20 36 68 36 92 0z"/>
        <ellipse cx="-78" cy="-32" rx="9" ry="27" fill="${D}"/>
        <ellipse cx="78" cy="-32" rx="9" ry="27" fill="${D}"/>
        <path fill="#f2a58c" d="M-16 14h32L0 32z"/>
      <path fill="${C}" d="M-162 26C-90 78 90 78 162 26 150 122 80 152 0 152S-150 122-162 26z"/>
        <path stroke="#3a1a3a" stroke-width="5" fill="none" d="M-150 78C-80 116 80 116 150 78
        M-108 54v64M-54 64v78M0 68v84M54 64v78M108 54v64"/></g>
    ${[[300, 700, 1.1, R], [560, 760, .7, O], [1420, 720, 1.25, O], [1180, 780, .75, R],
      [900, 770, .9, Y]].map(([x, y, s, c]) => `<g transform="translate(${x} ${y}) scale(${s})">
      <path fill="${C}" d="M-34 0h68c-14 70-10 130 16 200h-100c26-70 30-130 16-200z"/>
      <path fill="${c}" d="M-170 14C-160-110-80-160 0-160s160 50 170 174c-90 22-250 22-340 0z"/>
      <g fill="${C}"><circle cx="-74" cy="-60" r="24"/><circle cx="20" cy="-104" r="20"/>
      <circle cx="84" cy="-44" r="28"/><ellipse cx="-10" cy="-26" rx="20" ry="15"/></g>
      </g>`).join('')}
    <path fill="#0a2022" d="M0 800c260-46 520-10 800 0s560-40 800-6v106H0z"/>`,
  // the castle, and a moon that comes too close
  dracula: `${grade('dr', '#0a0406', '#2a0b12', '#6d1a1c', '#c8482a')}${glow('drg', '#ffd9a0')}
    ${sky('dr')}${stars(70)}<circle cx="1090" cy="350" r="520" fill="url(#drg)"/>
    ${disc(1090, 350, 285, ['#ffe3b0', '#fff0cf'], 26)}<g fill="#f0cf98" opacity=".6">
    <circle cx="1000" cy="270" r="34"/><circle cx="1180" cy="430" r="48"/>
    <circle cx="1150" cy="230" r="20"/><circle cx="960" cy="420" r="22"/></g>
    <path fill="#3a0f14" d="M0 640l180-110 150 80 200-130 170 120 230-90 240 100 210-120 220 90v320
      H0z"/>
    <g fill="#12060a"><path d="M700 900c60-130 160-180 210-300l40-20V430l-14-16 34-86 34 86-14 16v60
      h40V330l-18-20 48-130 48 130-18 20v90h54v-60l-16-18 40-104 40 104-16 18v130h36v-70
      l-14-14 32-80 32 80-14 14v170c70 110 130 180 180 310z"/>
      <path d="M944 560h28v-14h22v14h30v-14h22v14h200v-14h24v14h40v40H944z"/></g>
    <g fill="${Y}">${[[976, 452], [1078, 360], [1078, 430], [1190, 410], [1262, 500], [1020, 600],
      [1130, 590], [1130, 480], [1216, 600]].map(([x, y]) => `<path d="M${x - 9} ${y + 30}v-26
      a9 9 0 0 1 18 0v26z"/>`).join('')}</g>
    <path fill="none" stroke="#5a2a20" stroke-width="16" stroke-linecap="round" d="M1110 640
      c-90 30 110 60 20 96s-230 30-170 80 260 20 200 100"/>
    ${bat(820, 250, 1.3)}${bat(930, 160, .8)}${bat(1370, 210, 1.5)}${bat(1300, 330, .7)}
      ${bat(700, 370, .8)}${bat(1470, 380, .9)}
    <path fill="#070204" d="M0 780
      l60-50 40 40 70-90 60 90 50-40 60 70 80-100 70 100 90-40 100 60 160 20 220 10 240-20 90-50 60 40 70-80 80 80v130H0z"/>`,
  // lightning, and somebody who should not be standing
  frank: `${grade('fr', '#10181c', '#1d3b3f', '#2f6b62', '#a5a45a')}${glow('frg', '#fff6c0')}
    ${sky('fr')}<g opacity=".8">${cloud(-60, 200, 3, '#0f2023', .9)}
    ${cloud(480, 130, 2.6, '#142a2d', .9)}${cloud(1000, 170, 3.2, '#0f2023', .95)}</g>
    <circle cx="1110" cy="360" r="560" fill="url(#frg)"/>
      <path fill="#fffbe0" d="M770 60
      l-70 180 60-16-80 190 74-20-104 226 190-300-70 14 80-150-62 12 60-136zM1500 30
      l-50 150 46-12-60 150 60-16-70 170 140-226-54 10 60-116-48 10 46-120z"/>
    <path fill="#1c3a3a" d="M0 640c200-60 400-20 560-40s300 30 500 20 380-50 540-10v290H0z"/>
    <g transform="translate(1110 330)"><path fill="#0d1416" d="M-330 600c-10-250 40-330 150-372
      l80-32h200l80 32c110 42 160 122 150 372z"/><path fill="#25201c" d="M-190 226
      l90-30 100 90 100-90 90 30-60 374h-260z"/><path fill="#3e8f7c" d="M-128-120h256v230
      c0 66-50 112-128 112S-128 176-128 110z"/><path fill="#2f7566" d="M40-120h88v230
      c0 66-50 112-128 112 50-40 40-200 40-342z"/>
      <path fill="#0d1416" d="M-146-178h292v96
        l-30-26-28 32-34-32-32 36-32-36-34 36-34-36-32 32-36-28z"/>
        <path fill="#0d1416" d="M-104-26h84v20h-84zM20-26h84v20H20zM-56 142H56v14H-56z"/>
        <g fill="${C}"><ellipse cx="-62" cy="16" rx="24" ry="15"/>
        <ellipse cx="62" cy="16" rx="24" ry="15"/></g><circle cx="-58" cy="17" r="8" fill="${D}"/>
        <circle cx="66" cy="17" r="8" fill="${D}"/><path fill="#2f7566" d="M-14 24h28l12 62h-52z"/>
      <path fill="#a59a86" d="M-184 100h58v34h-58zM126 100h58v34h-58zM-196 90h18v54h-18zM178 90h18
        v54h-18z"/><g stroke="#0d1416" stroke-width="6" fill="none">
        <path d="M70-84l34 52M74-54l24-14M86-34l22-14"/></g></g>
    <path fill="#0a1011" d="M0 800c300-50 620-20 860-24s520-40 740 0v124H0z"/>`,
  // the man with the pipe, in the fog of London
  holmes: `${grade('ho', '#3b2417', '#8a5a34', '#d9a765', '#f3dcae')}${glow('hog', '#fff0c0')}
    ${sky('ho')}${disc(1120, 340, 300, ['#e9bf80', '#f3d29a', '#f9e2b5'], 46)}
    <path fill="#a87443" d="M0 560h90V430h50v-40h30v40h90v90h110V360h40l20-60 20 60h40v160h130v-70
      h90v110h120V480h100v-60h60v140h180v-80h120v110h310v300H0z"/>
      <g transform="translate(560 0)" fill="#7a4e2c"><path d="M0 620V250l-12-10v-60l42-100 42 100v60
      l-12 10v370z"/></g><circle cx="590" cy="216" r="25" fill="#f9e2b5"/>
      <path stroke="${D}" stroke-width="5" d="M590 216v-17M590 216l11 6"/>
    <path fill="#6b4125" d="M0 660h130V560h40v-44h28v44h150v80h190v-60h110v90h200v-70h140v90h612v300
      H0z"/><g fill="${Y}" opacity=".85">${[[60, 700], [100, 700], [240, 600], [290, 600],
      [420, 690], [600, 620], [860, 650]].map(([x, y]) => `<path d="M${x} ${y}h18v28h-18z"/>`)
      .join('')}</g>
    <g transform="translate(330 330)"><circle cx="0" cy="0" r="150" fill="url(#hog)"/>
      <path fill="${D}" d="M-7 44H7v560H-7zM-30-34h60l-10 76h-40zM-36-46h72v12h-72zM-14-64h28v18h-28
      zM-26 100h52v9h-52z"/><path fill="${Y}" d="M-20-28h40l-7 62h-26z"/></g>
    <g transform="translate(1130 0)"><path fill="${D}" d="M-330 900c4-180 60-250 180-292l70-34
      c10-26 8-48-6-66-46-6-78-18-84-44-4-16 4-26 2-38-2-10-14-14-12-26 2-10 14-14 12-26-2-10-34-14-34-30 0-20 46-54 54-96-50 8-86 26-104 48-10-60 40-136 150-168 14-30 60-40 90-16 116 6 206 76 222 182 4 26-16 40-34 36 14 90-20 160-60 206-6 34 4 56 30 72 130 40 194 110 200 292z"/><path fill="#5b3d28" d="M-104 226c80-34 190-26 262 30l-6 16c-76-48-176-56-262-26z"/>
      <path fill="${D}" d="M-160 452l-130 26c-18-14-22-46-20-70h-74
        c-6 90 24 132 74 134 26 0 34-16 60-26l96-30z"/><path fill="${R}" d="M-384 408h74v-13h-74z"/>
        </g>
    <g fill="none" stroke-width="20" stroke-linecap="round" opacity=".92">
      ${[T, R, O, Y].map((c, i) => `<path stroke="${c}" d="M${780 + i * 19} 380
      c${-60 + i * 4}-70 50-120 ${-6 + i * 4}-196s30-120 ${-30 + i * 3}-230"/>`).join('')}</g>
    <path fill="#f9e2b5" opacity=".25" d="M0 640c240-50 420 20 700-10s520-30 900 10v90
      c-300-40-560 10-900 0S260 690 0 730z"/>`,
  // a clock as large as the years, and one small traveller
  time: `${grade('ti', '#2a0c08', '#8d2414', '#e0532a', '#ffb347')}${sky('ti')}${stars(40)}
    <g fill="none" stroke-width="30">${[T, R, O, Y].map((c, i) => `<circle cx="1090" cy="400"
      r="${430 + i * 31}" stroke="${c}"/>`).join('')}</g>${disc(1090, 400, 410, ['#3a170c', C], 24)}
    <g transform="translate(1090 400)"><g stroke="${D}">
      ${many(60, i => `<path stroke-width="${i % 5 ? 4 : 13}" d="M0-368V${i % 5 ? -352 : -322}"
      transform="rotate(${i * 6})"/>`)}</g>
      <g fill="${D}" font-family="Georgia, serif" font-size="58" font-weight="700"
        text-anchor="middle">
        ${['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].map((n, i) => `<text x="${Math.sin(i * Math.PI / 6) * 272}" y="${-Math.cos(i * Math.PI / 6) * 272 + 20}">${n}</text>`).join('')}</g>
      <g fill="#e2b98a">${[[-70, 70, 92], [84, -50, 70]].map(([x, y, r]) => `<g
        transform="translate(${x} ${y})">${many(12, i => `<path transform="rotate(${i * 30})"
        d="M-11 ${-r - 16}h22l5 34h-32z"/>`)}<circle r="${r}"/><circle r="${r * .62}" fill="${C}"/>
        <circle r="${r * .22}"/></g>`).join('')}</g>
      <path fill="${D}" d="M-12 40L-9-190 0-226 9-190 12 40zM30 24L-150-120l-34-14 18 32L10 44z"/>
        <circle r="26" fill="${R}"/></g>
    <path fill="#4a160c" d="M0 720c300-90 560-30 800-50s500-70 800 0v230H0z"/>
    <g transform="translate(620 690)" fill="#1a0805"><path d="M-14-96c0-22 28-22 28 0 0 8-3 14-8 18
      l22 14 20 40-12 6-18-28v36L34 60H20L2 8-14 60h-14l12-68v-34l-16 26-11-6 18-42 19-14
      c-5-4-8-10-8-18zM-18-112h36v-7H-18zM-12-144h24v26h-24z"/></g>
    <path fill="#260a05" d="M0 800c240-40 520-60 760-46s560-10 840-20v166H0z"/>`,
  // the balloon, the train and the whole world under it
  days: `${grade('da', '#1c7f86', '#5fbcb2', '#c9e4c4', '#ffe6ae')}${sky('da')}
    ${disc(560, 420, 170, ['#ffe9a8', '#fff3cb'], 34)}${cloud(90, 240, 1.4)}${cloud(1330, 470, 1.3)}
    ${cloud(640, 170, .8)}${cloud(1390, 160, .8)}
    <path fill="#7fb8a4" d="M0 640l200-190 130 110 180-210 210 230 170-130 240 180 190-150 280 210
      v210H0z"/><path fill="${C}" d="M200 450l-52 50 34 6 22 26 26-24 28 0zM510 350
      l-64 74 44 2 24 30 30-30 40 8z"/>
    <path fill="#3f8a76" d="M0 700c200-80 420-60 620-20s420 20 620-20 260-40 360-20v260H0z"/>
    <g transform="translate(1100 300)"><path fill="${R}" d="M0-240
      c150 0 236 104 236 218 0 118-108 200-170 274H-66c-62-74-170-156-170-274C-236-136-150-240 0-240
      z"/><path fill="${O}" d="M0-240c96 0 150 104 150 218 0 118-70 200-108 274h-84
      c-38-74-108-156-108-274 0-114 54-218 150-218z"/><path fill="${Y}" d="M0-240
      c46 0 66 104 66 218 0 118-30 200-46 274h-40c-16-74-46-156-46-274 0-114 20-218 66-218z"/>
      <path fill="${T}" d="M-235-40
      c150 34 320 34 470 0-1 22-5 42-12 62-150 32-296 32-446 0-7-20-11-40-12-62z"/>
      <path stroke="${D}" stroke-width="5" fill="none" d="M-62 252l22 92M62 252l-22 92M-20 252l6 92
        M20 252l-6 92"/><path fill="#7a4524" d="M-56 344H56l-10 72h-92z"/>
        <path fill="${D}" d="M-60 336H60v14H-60z"/><path fill="${D}" d="M-22 336
        c-2-26 2-34 8-38-12-10-6-30 8-30s20 20 8 30c6 4 10 12 8 38zM-20 270h28v-6h-28zM-14 266h16
        v-22h-16z"/></g>
    <g transform="translate(120 690)"><g fill="#8a4a2c"><path d="M-160 60h1700v30H-160z"/>
      ${many(14, i => `<path d="M${-130 + i * 120} 84h26v160h-26z"/>`)}</g><g fill="${D}">
      <path d="M420 4h96v-34h-12v-14h64v14h-12v34h30l26 40v16H420zM300-2h104v62H300zM170-2h116v62
      H170zM40-2h116v62H40z"/>
      ${[60, 130, 190, 262, 320, 384, 440, 490, 556].map(x => `<circle cx="${x}" cy="60" r="15"/>`)
      .join('')}</g><g fill="${Y}">${[56, 92, 128, 186, 222, 256, 316, 350, 384].map(x => `<path
      d="M${x - 8} 12h20v20h-20z"/>`).join('')}</g>${cloud(330, -58, .8, '#fff', .8)}
      ${cloud(150, -100, 1, '#fff', .55)}</g>
    <path fill="#1f5c4e" d="M0 850c260-50 520-30 800-20s560-30 800 0v70H0z"/>`,
};

export function drawScene(id) {
  const holder = document.createElement('template');
  holder.innerHTML = `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"
    aria-hidden="true">${SCENES[id]}</svg>`;
  return holder.content.firstElementChild;
}
