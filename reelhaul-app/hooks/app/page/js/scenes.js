// Painted scenes for everything without a picture of its own: a sky, a sun, three hills and one
// thing. The large ones move.
import {make} from './dom.js';

// sky top, sky bottom, three hills, sun, colour of the thing, the thing, night
const P = {
  'The Last Lighthouse':
    ['#1d3a4f', '#e39a6b', '#3f6470', '#27474f', '#152c33', '#ffd9a0', '#f3e4cc', 'lighthouse', 1],
  'Popcorn Thieves':
    ['#7c2f2c', '#f0b070', '#b5523c', '#843629', '#4d211e', '#ffe6b0', '#fff3dc', 'popcorn', 0],
  'Midnight Downtown':
    ['#141a38', '#5d4a78', '#3a3560', '#262546', '#15162c', '#f5ecd0', '#0e1024', 'town', 1],
  'Two Left Shoes':
    ['#e0a34e', '#f8e0a8', '#c07a35', '#8d5226', '#54301a', '#fffbe6', '#8e3b2a', 'balloon', 0],
  'The Quiet Volcano':
    ['#3a1d2c', '#e2673f', '#7a3140', '#4f2130', '#2a121c', '#ffc36b', '#3b1a25', 'volcano', 1],
  'Grandma Drives Fast':
    ['#d9743f', '#fbd48a', '#b85a35', '#7f3c28', '#45231b', '#fff2c4', '#2f6a66', 'car', 0],
  'A Goat Too Far':
    ['#5f9a9b', '#f4dfae', '#6d8c6c', '#47664f', '#27402f', '#fff6d6', '#2b241d', 'goat', 0],
  'Paper Moonwalk':
    ['#1b2444', '#7d6fa3', '#8d86a8', '#625d80', '#3b3856', '#f6efe2', '#f3dcae', 'rocket', 1],
  'The Slow Heist':
    ['#3d2a22', '#d99a58', '#7a4a30', '#53311f', '#2c1a12', '#ffdf9c', '#1c100b', 'train', 0],
  'Soup for Seven':
    ['#a94f30', '#f5c283', '#9c5a34', '#6d3b24', '#3f2217', '#ffe9bb', '#f6efe2', 'bowl', 0],
  'Lost Socks':
    ['#6f8f7d', '#f0e0b8', '#8ba06a', '#5f7848', '#38492c', '#fff8dc', '#b8492f', 'socks', 0],
  'North of Nowhere':
    ['#10273a', '#3f8f86', '#2c5960', '#1c3d46', '#0e232a', '#d8f3dc', '#0c1e24', 'pines', 1],
  'Harbour Street':
    ['#2b5364', '#f0b98a', '#4d7a80', '#315259', '#1a3238', '#ffe3b3', '#a63f2c', 'boat', 0],
  'Bad Neighbours Club':
    ['#8a4a5a', '#f3c19a', '#935063', '#643645', '#3a1f2a', '#fff0cc', '#2a141c', 'town', 0],
  'Cold Coffee':
    ['#4b3427', '#c99a6a', '#7b5338', '#553726', '#2f1d14', '#f8e3bd', '#f6efe2', 'cup', 0],
  'The Night Bakers':
    ['#1a1c3a', '#a5607a', '#4d3a63', '#332848', '#1b162b', '#f9e0b0', '#120e20', 'town', 1],
  'Detective Moustache':
    ['#93692f', '#f3d089', '#8f6a34', '#654822', '#392812', '#ffeebd', '#2b1a10', 'moustache', 0],
  'Sunday Dads':
    ['#4f8a93', '#f6dfae', '#86a06c', '#5d7a4b', '#36492c', '#fff8dc', '#d0603a', 'balloon', 0],
  'Harbour Webcam':
    ['#34677c', '#f3cfa0', '#528892', '#34606a', '#1b3a42', '#fff0cc', '#d06038', 'boat', 0],
  'Sunday Football':
    ['#3c6b3c', '#cfdc9a', '#5c8f45', '#3f6d33', '#244520', '#fdfbe0', '#f6efe2', 'ball', 0],
  'Jazz at Night':
    ['#1d1740', '#9a4a78', '#4a2d63', '#321f48', '#1a102a', '#ffd08a', '#ffd08a', 'sax', 1],
  'News at Noon':
    ['#2f5f8f', '#bcd8dc', '#5c86a0', '#3d6480', '#213f55', '#fff8dc', '#122a3c', 'town', 0],
  'sun': ['#e9d7b4', '#f0e2c2', '#b3ab6c', '#7f8850', '#565f3b', '#f6c877', '#565f3b', '', 0]
}
// A word in the title picks its thing, so a film about a train gets the train.
const WORDS = {
  lighthouse: /light|lantern|storm|sea|ocean/,
  popcorn: /popcorn|cinema|movie/,
  town: /night|midnight|city|town|street|news/,
  volcano: /fire|volcano|hell|burn/,
  car: /drive|car|fast|road/,
  goat: /goat|mountain|far|wild/,
  rocket: /moon|star|space|mars|planet|comet/,
  train: /train|heist|west|express/,
  bowl: /soup|kitchen|chef|cook/,
  socks: /sock|lost/,
  pines: /north|winter|forest|wood/,
  boat: /boat|ship|ferry|harbou?r|water/,
  cup: /coffee|cold/,
  moustache: /detective|sherlock|mystery/,
  ball: /ball|match|sport|football/,
  sax: /jazz|saxophone/,
  balloon: /balloon|fly|sky|up/,
  skate: /roller|skate/,
  record: /record|vinyl|disc|radio|music/,
  van: /van|trip|holiday|travel/,
  cactus: /desert|cactus|texas|mexico/,
  whale: /whale|fish|deep|saltwater/,
  windmill: /wind|mill|holland/,
  lava: /lava|lamp/,
  disco: /disco|dance|dancing|party/,
  ufo: /alien|ufo|visitor|invasion/,
  guitar: /guitar|rock|blues|song|band/,
  telly: /tv|television|channel/,
  phone: /phone|call|voice/,
  umbrella: /rain|umbrella/,
  bike: /bike|bicycle|ride|tour/,
  submarine: /submarine|under/,
  castle: /castle|king|queen|prince|princess|knight/,
  mushroom: /mushroom|fairy|elf/,
  cone: /ice|sweet|sugar/,
  palm: /island|beach|summer|paradise/,
  tent: /camp|tent|circus/,
  snail: /slow|snail|garden/,
  owl: /owl|bird|wise/,
  robot: /robot|machine|future/,
  ferris: /fair|wheel|park/,
  penguin: /penguin|polar|antarctic/,
  teapot: /tea|orchard|english/,
  cat: /cat|kitten/,
  chair: /home|house|room/,
  kite: /kite|boy|girl|kid/,
  bridge: /bridge|river/,
  clock: /time|clock|hour|day/,
  snowman: /snow|christmas|snowman/
};
// The colour of each new thing. The first ones have theirs in the list on top.
const INK = {
  skate: '#d9603f',
  record: '#ff8420',
  van: '#d9603f',
  cactus: '#2f6650',
  whale: '#2d5f78',
  windmill: '#f0dcb4',
  lava: '#e63e25',
  disco: '#d9e2dc',
  ufo: '#b9c4b0',
  guitar: '#c8632c',
  telly: '#c98a4a',
  phone: '#c4402f',
  umbrella: '#c4402f',
  bike: '#17a090',
  submarine: '#c4402f',
  castle: '#6d5a68',
  mushroom: '#c4402f',
  cone: '#e8836a',
  palm: '#2f6a4f',
  tent: '#d9703a',
  snail: '#a8482f',
  owl: '#7a4a2c',
  robot: '#8fb0a8',
  ferris: '#fff3dc',
  penguin: '#22303c',
  teapot: '#2f7a78',
  cat: '#1f1614',
  chair: '#c4602c',
  kite: '#e63e25',
  bridge: '#a8402c',
  clock: '#17857a',
  snowman: '#2b241d'
};
const num =
  title => [...title].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 9973, 0);
const bright = color => [1, 3, 5].reduce(
  (sum, at, i) => sum + parseInt(color.slice(at, at + 2), 16) * [.3, .59, .11][i], 0
);
const THINGS = [], SKIES = {};  // every thing, and the skies it stands out against: its own first

/**
 * All things that can be painted. The skies of a thing are the ones that are clearly lighter or
 * darker than it.
 */
function things() {
  if (THINGS.length) return THINGS;
  const own = Object.fromEntries(
    Object.keys(P).filter(name => P[name][7]).map(name => [P[name][7], name]).reverse()
  );
  const skies = Object.keys(P).filter(name => name !== 'sun'), first = [];
  Object.keys(THING).filter(Boolean).forEach((thing, i) => {
    const ink = bright(own[thing] ? P[own[thing]][6] : INK[thing]),
        clear = name => Math.min(Math.abs(bright(P[name][1]) - ink),
        Math.abs(bright(P[name][2]) - ink));
    const often = name => first.filter(each => each === name).length,
        turn = skies.map((_, n) => skies[(i * 5 + n) % skies.length])
        .filter(name => name !== own[thing]);
    // no sky is everybody's favourite
    const good = turn.sort((a, b) => (clear(b) > 34) - (clear(a) > 34) || often(a) - often(b));
    SKIES[thing] = [...(own[thing] ? [own[thing]] : []),
        ...good.filter((name, n) => n < 6 || clear(name) > 34)];
    first.push(SKIES[thing][0]);
    THINGS.push(thing);
  });
  return THINGS;
}

const given = new Map();  // title -> [thing, sky]
const recent = [];
const wordOf = title => {
  const words = title.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return Object.keys(WORDS).find(name =>
      words.some(word => new RegExp(`^(${WORDS[name].source})s?$`).test(word)));
};

/** Its own thing when that is free, else the next free one. */
function pickThing(title, taken) {
  const all = things(), wish = wordOf(title);
  if (wish && !taken(wish)) return wish;
  for (let i = 0; i < all.length; i += 1)
    if (!taken(all[(num(title) + i) % all.length])) return all[(num(title) + i) % all.length];
  return wish || all[num(title) % all.length];
}

/**
 * Gives all films and shows a picture. Nothing comes twice before everything was used once, and
 * the second time it has another sky. The oldest choose first, so a new film changes no other.
 */
export function deal(files) {
  const since = new Map();
  for (const {title, created = ''} of files)
    if (!since.has(title) || created < since.get(title)) since.set(title, created);
  const used = {}, all = things();
  let round = 0, left = all.length;
  given.clear();
  for (const [title] of [...since].sort(
         ([a, x], [b, y]) =>
           (x < y     ? -1
              : x > y ? 1
              : a < b ? -1
                      : 1)
       )) {
    if (!left) [round, left] = [round + 1, all.length];
    const thing = pickThing(title, each => (used[each] || 0) > round);
    given.set(title, [thing, SKIES[thing][(used[thing] || 0) % SKIES[thing].length]]);
    used[thing] = (used[thing] || 0) + 1;
    left -= 1;
  }
}

/** The thing and the sky of a title. A stream gets one that none of the thirty before it has. */
function sceneOf(title) {
  if (!given.has(title)) {
    const thing = pickThing(title, each => recent.includes(each));
    given.set(title, [thing, SKIES[thing][num(title) % SKIES[thing].length]]);
    recent.push(thing);
    if (recent.length > 30) recent.shift();
  }
  return given.get(title);
}

const box = (x, y, w, h, f) => `<path fill="${f}" d="M${x} ${y}h${w}v${h}h${-w}z"/>`
const THING={'':()=>'',
lighthouse:(k)=>`<g class="beam"><path fill="#ffe9b0" opacity=".34" d="M0-300-2200-620v460z"/>
  <path fill="#ffe9b0" opacity=".2" d="M0-300 1600-480v290z"/></g>
  <path fill="${k}" d="M-34 0-22-262h44L34 0z"/><path fill="#c4503a" d="M-31-60l3-60h56l3 60z
  M-26-170l3-60h46l3 60z"/>${box(-30,-272,60,12,'#2b241d')}${box(-17,-318,34,46,'#ffe9b0')}
  <path fill="#c4503a" d="M-26-318 0-350l26 32z"/>`,
popcorn:(k)=>`${[[-60,-215,34],[-20,-250,40],[32,-240,36],[70,-212,30],[5,-212,40],[-95,-300,17],
  [88,-330,19],[20,-360,15]].map(([x,y,q])=>`<circle cx="${x}" cy="${y}" r="${q}" fill="${k}"/>`)
  .join('')}<path fill="#c4402f" d="M-92-205H92L64 10H-64z"/>
  ${[-62,-8,46].map(x=>`<path fill="${k}" d="M${x}-205h24L${x*.72+20} 10h-18z"/>`).join('')}`,
town:(k)=>{let o='';[[-230,60,150],[-165,75,215],[-85,55,130],[-25,85,265],[65,60,180],[130,80,235],
    [215,55,140]].forEach(([x,w,h],i)=>{o+=box(x,-h,w,h+40,k)
    +(i%2?`<path fill="${k}" d="M${x-6}-${h}l${w/2+6}-46 ${w/2+6} 46z"/>`
    :'');for(let y=0;y<h-40;y+=36)for(let c=0;c<2;c++)if(
    (i*7+y+c*5)%4!==1)o+=`<rect class="${(i+y+c)%5?'':'blink'}" x="${x+w*.22+c*w*.36}"
      y="${-h+22+y}" width="11" height="16" fill="#ffd58a"/>`});return o},
balloon:(k)=>`<g class="float"><path fill="${k}" d="M0-370c-100 0-128 72-112 128 14 48 62 78 84 112
  h56c22-34 70-64 84-112 16-56-12-128-112-128z"/><path fill="#f6efe2" d="M0-370
  c-42 0-52 72-46 128 6 48 24 78 32 112h28c8-34 26-64 32-112 6-56-4-128-46-128z"/>
  <path stroke="#2b241d" stroke-width="4" d="M-24-130l6 44M24-130l-6 44"/>
  ${box(-22,-88,44,34,'#6b4226')}</g>`,
volcano:(k)=>`<g class="puff"><circle cx="10" cy="-318" r="38" fill="#f3b48a" opacity=".55"/>
  <circle cx="52" cy="-368" r="54" fill="#f3b48a" opacity=".38"/>
  <circle cx="-24" cy="-380" r="40" fill="#f3b48a" opacity=".3"/></g>
  <path fill="${k}" d="M-330 30C-190-10-110-170-56-262H56C110-170 190-10 330 30z"/>
  <path fill="#ff8a4a" d="M-56-262H56l14 30-22 62-16-44-20 96-24-84-22 30-24-58z"/>`,
car:(k)=>`<g class="bump"><path fill="${k}" d="M-190-24v-52c0-22 20-30 60-34l46-62c8-10 18-14 32-14
  H50c16 0 26 6 34 16l44 56c46 4 72 18 72 50v40z"/><path fill="#fbe7b8" d="M-100-112l32-44
  c4-6 8-8 16-8h38v52zM4-164h42c8 0 14 2 18 8l34 44H4z"/>
  <circle cx="-108" cy="-22" r="36" fill="#1e1712"/><circle cx="118" cy="-22" r="36"
  fill="#1e1712"/><circle cx="-108" cy="-22" r="14" fill="#f6efe2"/>
  <circle cx="118" cy="-22" r="14" fill="#f6efe2"/></g>
  <path stroke="#fff2c4" stroke-width="8" stroke-linecap="round" opacity=".7" d="M-250-60h-90
  M-240-100h-150M-250-24h-60"/>`,
goat:(k)=>`<path fill="#3d5a4c" d="M-280 40-40-215 10-180 60-215 270 40z"/>
  <path fill="${k}" d="M-54-228v-50c-14-4-18-14-16-24 14 8 30 10 46 10h54c8-26 22-40 44-44l8-34 8 32
  c22 2 30 14 40 28l-10 14-26 2c-6 26-18 40-32 48v44H46v-38H-20v38h-16v-38h-6v36zM70-300l-14 28"/>`,
rocket:(k)=>`<g class="float"><path fill="${k}" d="M0-380c46 44 56 110 46 200h-92
  c-10-90 0-156 46-200z"/><path fill="#c4503a" d="M-46-230l-44 66v40l46-30zM46-230l44 66v40l-46-30
  z"/><circle cy="-280" r="19" fill="#3b3856"/><path fill="#ffb15c" d="M-26-176h52L0-90z"/></g>`,
train:(k)=>`<g class="puff"><circle cx="-150" cy="-250" r="34" fill="#f3d9b4" opacity=".6"/>
  <circle cx="-90" cy="-300" r="46" fill="#f3d9b4" opacity=".4"/></g>${box(-180,-180,48,70,k)}
  ${box(-210,-120,190,90,k)}${box(-40,-190,90,160,k)}${box(-22,-168,54,46,'#ffcf7d')}
  ${box(68,-150,190,116,k)}${[84,142,200].map(x=>box(x,-130,42,42,'#ffcf7d')).join('')}
  ${[-170,-110,-10,100,220].map(x=>`<circle cx="${x}" cy="-22" r="25" fill="${k}" stroke="#d99a58"
  stroke-width="6"/>`).join('')}${box(-420,2,900,8,k)}`,
bowl:(k)=>`<g class="puff" fill="none" stroke="#fff3dc" stroke-width="13" stroke-linecap="round"
  opacity=".65"><path d="M-60-225c-24-30 24-50 0-84M0-235c-24-30 24-56 0-94M60-225
  c-24-30 24-50 0-84"/></g><ellipse cy="-168" rx="170" ry="26" fill="#d8703a"/>
  <path fill="${k}" d="M-170-168C-164-60-90-4 0-4s164-56 170-164c-40 32-300 32-340 0z"/>
  ${box(-62,-10,124,22,k)}`,
cup:(k)=>`<g class="puff" fill="none" stroke="#fff3dc" stroke-width="12" stroke-linecap="round"
  opacity=".6"><path d="M-36-240c-22-28 22-46 0-78M30-240c-22-28 22-46 0-78"/></g>
  <path fill="none" stroke="${k}" stroke-width="24" d="M104-164c74-6 74 92-14 94"/>
  <path fill="${k}" d="M-116-196h232c0 110-34 186-74 186h-84c-40 0-74-76-74-186z"/>
  <ellipse cy="-194" rx="106" ry="13" fill="#3a2114"/><ellipse cy="2" rx="170" ry="16"
  fill="${k}"/>`,
socks:(k)=>`<path d="M-420-270Q0-190 420-290" fill="none" stroke="#38492c" stroke-width="6"/>
  ${[[-210,k],[-60,'#f6efe2'],[90,'#2f6a66'],[230,'#e0a34e']].map(([x,f],i)=>`<g class="swing">
  <path fill="${f}" d="M${x}-238h52v112c0 12 20 20 48 30 26 10 22 46-6 46h-54c-28 0-40-14-40-40z"/>
  ${box(x,-218,52,16,i%2?'#c4503a':'#fff8dc')}</g>`).join('')}`,
pines:(k)=>`<g class="aurora"><path fill="none" stroke="#8fe3b8" stroke-width="60" opacity=".28"
  d="M-900-330Q-450-460 0-350T800-420"/><path fill="none" stroke="#c9a7e0" stroke-width="34"
  opacity=".25" d="M-900-270Q-400-400 60-300T800-350"/></g>
  ${[[-250,.8],[-160,1.1],[-60,.9],[60,1.3],[170,.95],[260,1.15]].map(([x,z])=>`<path fill="${k}"
  transform="translate(${x} 20) scale(${z})" d="M0-240 44-160H24L66-90H38L84-10H-84L-38-90H-66
  L-24-160H-44z"/>`).join('')}`,
boat:(k)=>`<g class="rock"><path fill="#f6efe2" d="M-6-330V-80H-150zM12-290 134-80H12z"/>
  ${box(-4,-340,9,290,'#2b1a12')}<path fill="${k}" d="M-190-62H186c-14 48-50 76-86 76H-110
  c-38 0-68-28-80-76z"/></g>`,
moustache:(k)=>`<path fill="${k}" d="M0-150
  c30-50 96-54 130-16 24 26 56 26 78-2-2 66-54 100-112 94-46-4-78-28-96-46-18 18-50 42-96 46-58 6-110-28-112-94 22 28 54 28 78 2 34-38 100-34 130 16z"/>${box(-76,-330,152,96,k)}${box(-120,-238,240,18,k)}`,
ball:(k)=>`<g class="float"><circle cy="-190" r="96" fill="${k}"/>
  <path fill="#2b241d" d="M0-232l40 29-15 47h-50l-15-47zM-84-236l30-34 20 14-20 40zM84-236
  l-30-34-20 14 20 40zM-50-110l-14-34 34 8 8 32zM50-110l14-34-34 8-8 32z"/></g>`,
sax:(k)=>`<g class="rock"><path fill="none" stroke="${k}" stroke-width="30" stroke-linecap="round"
  d="M-70-330h40c26 0 32 18 32 40v170c0 70 100 70 100 0v-40"/>
  <path fill="${k}" d="M50-190h104l-26 60H82z"/>${[-250,-200,-150].map(y=>`<circle cx="2" cy="${y}"
  r="9" fill="#321f48"/>`).join('')}</g>`,
skate:(k)=>`<path fill="${k}" d="M-112-340H8v146c0 22 22 32 62 38 54 8 74 32 74 82H-112z"/>
  <path fill="#fff3dc" d="M-112-300H8v18H-112zM-112-268H8v18H-112z"/>
  <path stroke="#fff3dc" stroke-width="9" stroke-linecap="round" d="M-20-222h40M-14-194h44M0-168
  h46"/><path fill="#2b241d" d="M-124-76h280v20h-280zM140-56h26v26h-26z"/>
  ${[-72,96].map(x=>`<circle cx="${x}" cy="-28" r="32" fill="#c4503a"/>
  <circle cx="${x}" cy="-28" r="12" fill="#fff3dc"/>`).join('')}`,
record:(k)=>`<g class="float"><circle cy="-196" r="156" fill="#1c1512"/>
  ${[132,112,92].map(r=>`<circle cy="-196" r="${r}" fill="none" stroke="#4a3b32"
  stroke-width="4"/>`).join('')}<circle cy="-196" r="62" fill="${k}"/>
  <circle cy="-196" r="11" fill="#1c1512"/><path fill="#fff" opacity=".13" d="M0-196-104-312
  a156 156 0 0 1 58-33zM0-196 104-80a156 156 0 0 1-58 33z"/></g>`,
van:(k)=>`<g class="bump"><path fill="#ffd58a" d="M-160-276h300a14 14 0 0 1 0 22h-300
  q-40-4-54-11 14-7 54-11z"/><path fill="#f6efe2" d="M-196-120v-76c0-28 16-46 46-46h260
  c30 0 48 12 60 40l28 82z"/><path fill="${k}" d="M-196-128H198c8 10 12 24 12 42v44H-196z"/>
  <path fill="#5b7f86" d="M-172-210h84v58h-84zM-72-210H12v58h-84zM28-210h78c18 0 26 6 34 24l14 34H28
  z"/><circle cx="-116" cy="-34" r="38" fill="#1e1712"/>
  <circle cx="126" cy="-34" r="38" fill="#1e1712"/><circle cx="-116" cy="-34" r="15"
  fill="#f6efe2"/><circle cx="126" cy="-34" r="15" fill="#f6efe2"/>
  <circle cx="194" cy="-96" r="12" fill="#ffd58a"/></g>`,
cactus:(k)=>`<g fill="none" stroke="${k}" stroke-linecap="round" stroke-linejoin="round">
  <path stroke-width="78" d="M0 20V-300"/><path stroke-width="46" d="M0-110h-66q-44 0-44-44v-66M0-70
  h66q44 0 44-44v-96"/></g><g stroke="#fff3dc" stroke-width="5" stroke-linecap="round" opacity=".5">
  <path d="M-14-300V0M14-300V0"/></g><circle cx="0" cy="-346" r="20" fill="#e8664a"/>
  <circle cx="-110" cy="-248" r="14" fill="#e8664a"/><circle cx="110" cy="-238" r="14"
  fill="#e8664a"/>`,
whale:(k)=>`<g class="rock"><path fill="none" stroke="#d8f0ee" stroke-width="13"
  stroke-linecap="round" d="M-70-236c0-40-14-66-52-70M-70-236c0-40 14-66 52-70"/>
  <path fill="${k}" d="M-226-70
  c0-90 78-146 168-146 92 0 142 56 168 104 18-20 24-56 10-92 34 4 54 22 62 42 14-18 38-28 64-24-4 56-42 98-88 108-32 50-96 86-192 86-116 0-192-16-192-78z"/><path fill="#f6efe2" d="M-222-52c60 26 150 24 222-10-20 48-70 68-122 68-64 0-96-24-100-58z"/><circle cx="-146" cy="-104" r="10" fill="#f6efe2"/></g>`,
windmill:(k)=>`<path fill="${k}" d="M-46-226h92L78 20H-78z"/>
  <path fill="#c4503a" d="M-54-222c0-46 22-68 54-68s54 22 54 68z"/>
  <path fill="#2b241d" d="M-20 20v-62a20 20 0 0 1 40 0v62z"/>
  <circle cx="0" cy="-150" r="15" fill="#2b241d"/><g transform="translate(0 -236) rotate(24)">
  ${[0,90,180,270].map(a=>`<g transform="rotate(${a})"><path fill="#2b241d" d="M-5 0h10v-176H-5z"/>
  <path fill="#fff3dc" d="M5-170h42v124H5z"/><path stroke="#b99f7a" stroke-width="4" d="M5-139h42
  M5-108h42M5-77h42M26-170v124"/></g>`).join('')}<circle r="14" fill="#c4503a"/></g>`,
lava:(k)=>`<path fill="${k}" d="M-52-300h104l34 214H-86z" opacity=".55"/><g fill="#ff9a3c">
  <path d="M-70-120c10-34 40-36 60-26 26 12 58-6 74 8l12 52H-76z"/>
  <circle class="float" cx="-18" cy="-196" r="25"/><circle class="puff" cx="24" cy="-250" r="17"/>
  </g><path fill="#2b241d" d="M-42-346h84l12 48H-54zM-88-88H88L58-30l26 40H-84l26-40z"/>`,
disco:(k)=>`<path stroke="#2b241d" stroke-width="6" d="M0-420v90"/>
  <path fill="#2b241d" d="M-18-346h36v22h-36z"/><g class="float">
  <circle cy="-190" r="138" fill="${k}"/><g fill="none" stroke="#2b241d" stroke-width="4"
  opacity=".5"><ellipse cy="-190" rx="48" ry="138"/><ellipse cy="-190" rx="98" ry="138"/>
  <path d="M0-328V-52M-138-190h276M-120-258h240M-120-122h240M-76-304H76M-76-76H76"/></g>
  <path fill="#fff" opacity=".6" d="M-90-252h38v56h-46zM6-184h38v58H6z"/>
  <path fill="#ff8420" opacity=".6" d="M54-250h40v54H56zM-88-184h36v58h-26z"/></g>
  <path fill="#fff6df" d="M176-318l8 26 26 8-26 8-8 26-8-26-26-8 26-8zM-184-130
  l6 20 20 6-20 6-6 20-6-20-20-6 20-6z"/>`,
ufo:(k)=>`<path fill="#ffe9b0" opacity=".32" d="M-64-206H64L170 30h-340z"/><g class="float">
  <path fill="#bfe3dc" d="M-78-262c0-62 34-92 78-92s78 30 78 92z"/>
  <ellipse cy="-236" rx="196" ry="46" fill="${k}"/><ellipse cy="-250" rx="112" ry="20"
  fill="#2b241d" opacity=".25"/>${[-130,-68,0,68,130].map(x=>`<circle class="blink" cx="${x}"
  cy="${-222+Math.abs(x)*-.06}" r="12" fill="#ffc52e"/>`).join('')}</g>`,
guitar:(k)=>`<g transform="rotate(18 0 -150)"><path fill="#2b241d" d="M-15-372h30v190h-30z"/>
  <path fill="#4a2f1f" d="M-24-428h48l-6 62h-36z"/><path fill="${k}" d="M0-222
  c40-18 82 4 82 46 0 26-14 34-14 52 0 20 38 34 38 78 0 48-44 74-106 74S-106 2-106-46
  c0-44 38-58 38-78 0-18-14-26-14-52 0-42 42-64 82-46z"/><circle cy="-116" r="31" fill="#2b241d"/>
  <path fill="#2b241d" d="M-40-26h80v14h-80z"/><path stroke="#fff3dc" stroke-width="2.500"
  d="M-7-400V-20M0-400V-20M7-400V-20"/></g>`,
telly:(k)=>`<path stroke="#2b241d" stroke-width="8" stroke-linecap="round" d="M0-256-74-366
  M0-256 84-354M-110-10l-22 40M110-10l22 40"/><circle cx="-74" cy="-366" r="10" fill="#c4503a"/>
  <circle cx="84" cy="-354" r="10" fill="#c4503a"/><rect x="-184" y="-262" width="368" height="256"
  rx="34" fill="${k}"/><rect x="-158" y="-236" width="238" height="204" rx="34" fill="#2b241d"/>
  <path fill="#17a090" d="M-142-202q0-18 18-18h38v172h-38q-18 0-18-18z"/>
  <path fill="#e63e25" d="M-86-220h48v172h-48z"/><path fill="#ff8420" d="M-38-220h48v172h-48z"/>
  <path fill="#ffc52e" d="M10-220h36q18 0 18 18v136q0 18-18 18H10z"/>
  <circle cx="132" cy="-198" r="22" fill="#2b241d"/><circle cx="132" cy="-138" r="22"
  fill="#2b241d"/><path stroke="#2b241d" stroke-width="7" d="M108-92h48M108-74h48M108-56h48"/>`,
phone:(k)=>`<path fill="${k}" d="M-84-196H84c26 0 36 20 48 58L160-20c4 20-4 32-24 32h-272
  c-20 0-28-12-24-32l28-118c12-38 22-58 48-58z"/><path fill="${k}" d="M-196-262c0-36 40-50 196-50
  s196 14 196 50v34c0 16-10 22-24 22h-52c-14 0-22-8-22-22v-20H-98v20c0 14-8 22-22 22h-52
  c-14 0-24-6-24-22z"/><path fill="#2b241d" opacity=".25" d="M-98-248H98v10H-98z"/>
  <circle cy="-96" r="76" fill="#fff3dc"/><circle cy="-96" r="26" fill="${k}"/>
  ${[0,1,2,3,4,5,6,7,8].map(i=>`<circle cx="${(52*Math.cos(i*.62-2.4)).toFixed(1)}"
  cy="${(-96+52*Math.sin(i*.62-2.4)).toFixed(1)}" r="10" fill="#2b241d"/>`).join('')}`,
umbrella:(k)=>`<g class="swing"><path fill="none" stroke="#2b241d" stroke-width="11"
  stroke-linecap="round" d="M0-350V-40c0 44-62 44-62 4"/>
  <path fill="${k}" d="M-196-176C-190-290-100-336 0-336s190 46 196 160
  c-22-26-56-26-78 0-20-28-58-28-78 0-20-26-60-26-80 0-20-28-58-28-78 0-22-26-56-26-78 0z"/>
  <path fill="#fff3dc" d="M0-336c-34 30-46 90-40 160 20-26 60-26 80 0 6-70-6-130-40-160z"/>
  <path fill="#2b241d" d="M-5-364H5v30H-5z"/></g>`,
bike:(k)=>`<g fill="none" stroke="#2b241d" stroke-width="13"><circle cx="-128" cy="-82" r="82"/>
  <circle cx="128" cy="-82" r="82"/></g><g stroke="#2b241d" stroke-width="3" opacity=".5">
  <path d="M-128-164V0M-210-82h164M-186-140l116 116M-70-140l-116 116M128-164V0M46-82h164M70-140
  l116 116M186-140 70-24"/></g>
  <path fill="none" stroke="${k}" stroke-width="16" stroke-linejoin="round" stroke-linecap="round"
  d="M-128-82-62-206H84L-8-82h-120M-8-82-74-232M128-82 74-258"/>
  <path fill="none" stroke="#2b241d" stroke-width="13" stroke-linecap="round" d="M-112-238h72M74-258
  l-20-14h-24"/><path fill="#d9a866" d="M92-262h92l-12 66h-68z"/>
  <circle cx="-8" cy="-82" r="20" fill="#2b241d"/>`,
submarine:(k)=>`<g class="rock"><path fill="none" stroke="#2b241d" stroke-width="15"
  stroke-linejoin="round" d="M22-250v-96h52"/><path fill="${k}" d="M-54-250H64l18 80H-72z"/>
  <path fill="${k}" d="M-128-186h226c66 0 112 34 112 86S164-14 98-14h-226c-34 0-56-26-56-86
  s22-86 56-86z"/><path fill="#2b241d" d="M-184-112h-26v24h26zM-228-156h22v112h-22z"/>
  ${[-86,6,98].map(x=>`<circle cx="${x}" cy="-102" r="31" fill="#fff3dc"/>
  <circle cx="${x}" cy="-102" r="21" fill="#5b9aa0"/>`).join('')}</g>`,
castle:(k)=>`<path fill="${k}" d="M-196 30v-240h24v22h20v-22h24v22h20v-22h24v90h46v-140h22v22h22v-22
  h24v22h22v-22h22v140h46v-90h24v22h20v-22h24v22h20v-22h24V30z"/>
  <path fill="#c4503a" d="M4-352h64l-18 20 18 20H4z"/><path stroke="#2b241d" stroke-width="6"
  d="M4-354v96"/><path fill="#2b241d" d="M-40 30v-74a42 42 0 0 1 84 0v74z"/>
  <path fill="#ffd58a" d="M-152-140a10 10 0 0 1 20 0v30h-20zM144-140a10 10 0 0 1 20 0v30h-20z
  M-10-190a12 12 0 0 1 24 0v36h-24z"/>`,
mushroom:(k)=>`<path fill="#f6e6c8" d="M-52-170H52c-10 60 2 130 26 190H-78c24-60 36-130 26-190z"/>
  <path fill="${k}" d="M-186-150c0-116 82-190 186-190s186 74 186 190c0 22-372 22-372 0z"/>
  <g fill="#fff6e4"><circle cx="-92" cy="-204" r="27"/><circle cx="6" cy="-270" r="33"/>
  <circle cx="104" cy="-206" r="25"/><circle cx="16" cy="-178" r="17"/></g>
  <path fill="#f6e6c8" d="M110 20c6-34 4-56 0-76h36c-4 20-6 42 0 76z"/>
  <path fill="${k}" d="M72-52c0-38 24-60 56-60s56 22 56 60z"/>`,
cone:(k)=>`<path fill="#d99a4e" d="M-78-196H78L0 26z"/>
  <path stroke="#a86f33" stroke-width="5" d="M-58-196 24-46M-14-196 42-98M58-196-24-46
  M14-196-42-98"/><circle cx="-46" cy="-226" r="60" fill="#f6efe2"/>
  <circle cx="46" cy="-226" r="60" fill="#8fcfc4"/><circle cy="-300" r="64" fill="${k}"/>
  <path fill="${k}" d="M-60-290c0 36 22 24 30 40 10 12 26 8 30-6 8 16 24 14 30-2 10-14 32-4 32-34
  z"/><circle cx="14" cy="-368" r="17" fill="#c4302b"/>`,
palm:(k)=>`<path fill="#e9c88a" d="M-250 26c40-54 420-54 500 0z"/>
  <path fill="none" stroke="#6b4226" stroke-width="26" stroke-linecap="round" d="M-10 0
  c-16-90 0-180 44-262"/><path fill="${k}" d="M34-262c-60-58-140-44-176 18 60-24 120-26 176-18z
  M34-262c70-66 150-48 184 14-62-22-124-24-184-14zM34-262c-90-14-140 40-138 108 34-58 80-94 138-108z
  M34-262c90-6 136 50 130 116-30-60-72-100-130-116zM34-262c-14-60-60-90-110-82 48 16 84 44 110 82z
  M34-262c10-62 56-94 108-88-46 18-82 48-108 88z"/><circle cx="24" cy="-244" r="14" fill="#4a2f1f"/>
  <circle cx="48" cy="-240" r="14" fill="#4a2f1f"/>`,
tent:(k)=>`<path fill="${k}" d="M0-280 210 20h-420z"/><path fill="#fff3dc" d="M0-280 96 20H70
  L0-222-70 20H-96z"/><path fill="#2b241d" d="M0-196 62 20H-62z"/>
  <path fill="#ffc97a" d="M0-110 34 20h-68z"/><path stroke="#2b241d" stroke-width="7" d="M0-344
  v66"/><path fill="#c4503a" d="M2-344h58l-16 18 16 18H2z"/>`,
snail:(k)=>`<path fill="#e6c28c" d="M-206 6c-6-30 30-36 80-36h180
  c36 0 50-40 58-96 6-36 30-52 58-48 34 6 42 40 34 78C190-30 150 6 96 6z"/>
  <path stroke="#e6c28c" stroke-width="10" stroke-linecap="round" d="M150-168l-12-66M184-162
  l22-60"/><circle cx="137" cy="-238" r="12" fill="#2b241d"/>
  <circle cx="207" cy="-226" r="12" fill="#2b241d"/><circle cx="-36" cy="-140" r="124" fill="${k}"/>
  <path fill="none" stroke="#fff3dc" stroke-width="15" stroke-linecap="round" d="M-36-140
  c0-20 32-18 32 8 0 40-70 40-70-10 0-62 112-62 112 12 0 84-152 84-154-14"/>`,
owl:(k)=>`<path fill="#4a2f1f" d="M-240-26C-120-46 80-46 240-22v26C90-14-110-14-240 6z"/>
  <path fill="${k}" d="M-112-330c30 22 62 28 112 28s82-6 112-28c14 70 22 130 8 190C106-70 62-24 0-24
  s-106-46-120-116c-14-60-6-120 8-190z"/><path fill="#fff3dc" d="M0-176c40 0 62 30 62 66S38-42 0-42
  s-62-32-62-68 22-66 62-66z"/><path stroke="${k}" stroke-width="7" fill="none" d="M-34-126
  q17 16 34 0 17 16 34 0M-34-94q17 16 34 0 17 16 34 0"/>
  <circle cx="-46" cy="-236" r="45" fill="#fff3dc"/><circle cx="46" cy="-236" r="45"
  fill="#fff3dc"/><circle cx="-42" cy="-234" r="21" fill="#2b241d"/>
  <circle cx="42" cy="-234" r="21" fill="#2b241d"/><path fill="#ff9a3c" d="M-15-214h30L0-182z"/>
  <path fill="#ff9a3c" d="M-52-32h36v20h-36zM16-32h36v20H16z"/>`,
robot:(k)=>`<path stroke="#2b241d" stroke-width="9" d="M0-336v-34"/>
  <circle class="blink" cy="-378" r="14" fill="#e63e25"/>
  <rect x="-78" y="-338" width="156" height="112" rx="20" fill="${k}"/>
  <path fill="#2b241d" d="M-20-226h40v22h-40zM-70-20h44v42h-44zM26-20h44v42H26z"/>
  <rect x="-104" y="-206" width="208" height="188" rx="20" fill="${k}"/>
  <path fill="none" stroke="${k}" stroke-width="28" stroke-linecap="round" d="M-116-172
  c-50 10-56 60-46 96M116-172c50-10 62-60 52-104"/>
  <circle cx="-34" cy="-292" r="20" fill="#ffc52e"/><circle cx="34" cy="-292" r="20"
  fill="#ffc52e"/><path fill="#2b241d" d="M-36-256h72v10h-72z"/>
  <rect x="-72" y="-178" width="144" height="80" rx="10" fill="#2b241d"/>
  <path fill="none" stroke="#17a090" stroke-width="8" d="M-60-136h30l12-26 20 46 14-20h44"/>
  <circle cx="-44" cy="-62" r="14" fill="#e63e25"/><circle cx="0" cy="-62" r="14" fill="#ff8420"/>
  <circle cx="44" cy="-62" r="14" fill="#ffc52e"/>`,
ferris:(k)=>`<path stroke="#2b241d" stroke-width="14" stroke-linecap="round" d="M0-196-92 20
  M0-196 92 20"/><g fill="none" stroke="${k}"><circle cy="-196" r="162" stroke-width="13"/>
  <circle cy="-196" r="112" stroke-width="5"/><path stroke-width="6" d="M0-358V-34M-162-196h324
  M-114-310l228 228M114-310l-228 228"/></g><circle cy="-196" r="19" fill="#c4503a"/>
  ${[0,1,2,3,4,5,6,7].map(i=>`<path fill="${['#17a090','#e63e25','#ff8420','#ffc52e'][i%4]}"
  d="M${(162*Math.cos(i*.7854)-24).toFixed(1)} ${(-196+162*Math.sin(i*.7854)).toFixed(1)}h48
  c0 24-8 38-24 38s-24-14-24-38z"/>`).join('')}`,
penguin:(k)=>`<path fill="${k}" d="M0-344c60 0 88 44 88 98 0 30 44 90 44 150 0 70-54 110-132 110
  S-132-26-132-96c0-60 44-120 44-150 0-54 28-98 88-98z"/>
  <path fill="#fff6e4" d="M0-200c54 0 86 58 86 114S52 6 0 6s-86-36-86-92 32-114 86-114zM-34-296
  c18 0 34 14 34 38 0-24 16-38 34-38s32 14 32 38c0 36-30 46-66 46s-66-10-66-46c0-24 14-38 32-38z"/>
  <circle cx="-28" cy="-262" r="9" fill="#1e1712"/><circle cx="28" cy="-262" r="9" fill="#1e1712"/>
  <path fill="#ff9a3c" d="M-20-246h40L0-218zM-70 2h56v18h-56zM14 2h56v18H14z"/>
  <path fill="#c4503a" d="M-90-214h180v32H-90zM40-190h34v84H40z"/>`,
teapot:(k)=>`<g class="puff" fill="none" stroke="#fff3dc" stroke-width="12" stroke-linecap="round"
  opacity=".6"><path d="M198-258c-20-26 20-42 0-72"/></g>
  <path fill="none" stroke="${k}" stroke-width="24" d="M-116-184c-92-20-92 116 6 118"/>
  <path fill="${k}" d="M96-60c50-16 46-120 100-166l22 14c-36 60-30 156-106 192z"/>
  <path fill="${k}" d="M-130-120c0-70 58-106 130-106s130 36 130 106S76 0 0 0s-130-50-130-120z"/>
  <path fill="#2b241d" opacity=".25" d="M-78-222h156v10H-78z"/>
  <path fill="${k}" d="M-72-226c0-30 32-44 72-44s72 14 72 44z"/>
  <circle cy="-284" r="18" fill="#c4503a"/><g fill="#fff3dc"><circle cx="-66" cy="-112" r="16"/>
  <circle cx="0" cy="-92" r="16"/><circle cx="66" cy="-112" r="16"/></g>`,
cat:(k)=>`<path fill="none" stroke="${k}" stroke-width="28" stroke-linecap="round" d="M70-14
  c80 10 116-40 86-88-18-30-4-58 22-60"/><path fill="${k}" d="M-76-350l46 42h60l46-42
  c10 40 14 70 8 96-6 28-22 44-38 54 40 34 62 96 62 214H-108
  c0-118 22-180 62-214-16-10-32-26-38-54-6-26-2-56 8-96z"/>
  <path fill="#ffc52e" d="M-50-268q18-20 36 0-18 18-36 0zM14-268q18-20 36 0-18 18-36 0z"/>
  <path stroke="#1e1712" stroke-width="6" d="M-32-278v20M32-278v20"/>
  <path fill="#e8836a" d="M-9-240H9L0-229z"/><path fill="#c4503a" d="M-56-204H56v18H-56z"/>
  <circle cy="-178" r="12" fill="#ffc52e"/>`,
chair:(k)=>`<path stroke="#2b241d" stroke-width="16" stroke-linecap="round" d="M-112-20l-16 40
  M112-20l16 40"/><path fill="${k}" d="M-112-120v-130c0-50 30-76 112-76s112 26 112 76v130z"/>
  <g fill="#2b241d" opacity=".35"><circle cx="-44" cy="-250" r="8"/><circle cx="0" cy="-250" r="8"/>
  <circle cx="44" cy="-250" r="8"/><circle cx="-22" cy="-206" r="8"/>
  <circle cx="22" cy="-206" r="8"/></g><path fill="#fff3dc" d="M-96-138H96c12 0 18 8 18 20v40h-228
  v-40c0-12 6-20 18-20z"/><path fill="${k}" d="M-172-142c0-24 14-36 34-36s34 12 34 36v66h208v-66
  c0-24 14-36 34-36s34 12 34 36v106c0 16-10 26-26 26h-292c-16 0-26-10-26-26z"/>`,
kite:(k)=>`<path fill="none" stroke="#2b241d" stroke-width="4" d="M0-110c-30 60 60 70 20 150"/>
  <g class="float"><path fill="${k}" d="M0-392 120-256 0-96-120-256z"/>
  <path fill="#fff3dc" d="M0-392 120-256H0zM0-96-120-256H0z"/>
  <path stroke="#2b241d" stroke-width="5" d="M0-392V-96M-120-256h240"/>
  <path fill="#c4503a" d="M-6-70l-34-16v32zM-6-70l34-16v32z"/>
  <path fill="#17a090" d="M8-26l-34-16v32zM8-26l34-16v32z"/></g>`,
bridge:(k)=>`<path fill="none" stroke="${k}" stroke-width="11" d="M-460-150
  Q-300-120-190-316 0-20 190-316 300-120 460-150"/><path stroke="${k}" stroke-width="5" d="M-150-256
  V-70M-110-206V-70M-70-176V-70M-30-164V-70M10-164V-70M50-170V-70M90-190V-70M130-230V-70M-240-240
  V-70M-290-186V-70M-340-160V-70M240-240V-70M290-186V-70M340-160V-70"/>
  <path fill="${k}" d="M-212-330h16V30h-16zM-178-330h16V30h-16zM-212-250h50v14h-50zM-212-160h50v14
  h-50zM164-330h16V30h-16zM198-330h16V30h-16zM164-250h50v14h-50zM164-160h50v14h-50zM-500-78H500v26
  H-500z"/>`,
clock:(k)=>`<path stroke="#2b241d" stroke-width="18" stroke-linecap="round" d="M-74-46l-34 58M74-46
  l34 58"/><path fill="none" stroke="#2b241d" stroke-width="10" d="M-34-316q34-40 68 0"/>
  <circle cx="-76" cy="-296" r="42" fill="#d9a23c"/><circle cx="76" cy="-296" r="42"
  fill="#d9a23c"/><circle cy="-162" r="138" fill="${k}"/><circle cy="-162" r="108" fill="#fff6e4"/>
  <g stroke="#2b241d" stroke-width="9" stroke-linecap="round">
  <path d="M0-250v10M0-84v10M-88-162h10M78-162h10"/><path stroke-width="12" d="M0-162v-60M0-162
  l44 28"/></g><circle cy="-162" r="11" fill="#c4503a"/>`,
snowman:(k)=>`<path stroke="#4a2f1f" stroke-width="9" stroke-linecap="round" d="M-70-176l-86-52
  M70-176l86-56M-130-212l-6-34M132-216l8-34"/><circle cy="-66" r="92" fill="#fbf6ea"/>
  <circle cy="-186" r="70" fill="#fbf6ea"/><circle cy="-280" r="52" fill="#fbf6ea"/>
  <path fill="${k}" d="M-68-338H68v16H-68zM-42-404h84v70h-84z"/>
  <path fill="#c4503a" d="M-42-354h84v18h-84zM-56-242H56v24H-56zM22-226h26v66H22z"/>
  <circle cx="-18" cy="-290" r="7" fill="#1e1712"/><circle cx="18" cy="-290" r="7" fill="#1e1712"/>
  <path fill="#ff9a3c" d="M0-280l54 14L0-262z"/><g fill="#1e1712"><circle cy="-190" r="7"/>
  <circle cy="-160" r="7"/><circle cy="-88" r="8"/><circle cy="-54" r="8"/></g>`}
let id = 0;
const SIZE = {
  poster: [600, 900, 300, 610, 1.22],
  card: [1600, 900, 800, 620, 1.5],
  big: [1920, 1080, 1400, 560, 1.12],
  sleeve: [1600, 900, 1100, 640, 1.42]
};

function draw(name, t, w, h) {
  const kind = !h ? 'sleeve'
    : w > 1000    ? 'big'
    : w > h       ? 'card'
                  : 'poster',
        [W, H, cx, base, z] = SIZE[kind], [thing, sky] = name,
        [top, low, a, b, c, sun, , , night] = P[sky],
        ink = INK[thing] || P[Object.keys(P).find(each => P[each][7] === thing)][6], n = num(t),
        g = 'g' + (++id)
  const y = base - H * .02, v = (n % 5 - 2) * H * .012, r = Math.min(W, H) * (night ? .105 : .15),
        up = h ? 0 : H * .14, sx = cx + (kind === 'big' ? -W * .13 : (n % 2 ? 1 : -1) * W * .17),
        sy = base - H * (kind === 'big' ? .31 : h ? .4 : .34)
  const hill=(f,i)=>{const p=y+i*H*.1;return `<path class="hill h${i}" fill="${f}"
    d="M${-W*.1} ${p}C${W*.2} ${p-H*.07+v} ${W*.38} ${p+H*.05} ${W*.6} ${p}S${W*.92} ${p-H*.055-v} ${W*1.1} ${p}V${H*1.1}H${-W*.1}z"/>`}
let stars='';
  if (night)
    for (let i = 0; i < 46; i++) stars += `<circle class="${i%6?'':'blink'}" cx="${(i*397+n*31)%W}"
      cy="${(i*211+n*17)%(base*.86)}" r="${W/1920*(1.3+i%3)}" fill="#fff6df"
      opacity="${.35+i%4*.18}"/>`
      return `<svg class="art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"><defs><linearGradient id="${g}" x2="0" y2="1"><stop stop-color="${top}"/>
        <stop offset=".62" stop-color="${low}"/></linearGradient></defs>
        <path class="sky" fill="url(#${g})" d="M0 ${-up}h${W}v${H+up}H0z"/>${stars}<g class="sun">
        <circle cx="${sx}" cy="${sy}" r="${r*1.7}" fill="${sun}" opacity=".18"/>
        <circle cx="${sx}" cy="${sy}" r="${r*1.3}" fill="${sun}" opacity=".28"/>
        <circle cx="${sx}" cy="${sy}" r="${r}" fill="${sun}"/></g>${hill(a,0)}
        <g class="thing" transform="translate(${cx} ${base+H*.045}) scale(${z})">
        ${THING[thing](ink)}</g>${hill(b,1)}${hill(c,2)}</svg>`
}

/** Only for the fixed drawings in this file: of a title nothing but a number comes in. */
export function drawing(code) {
  const holder = make('template');
  holder.innerHTML = code;
  return holder.content.firstElementChild;
}

export const scene = (title, width = 600, height = 900) =>
  drawing(draw(sceneOf(title), title, width, height));

/** One thing by its name, for a page with nothing on it yet. */
export const only = thing => (things(), drawing(draw([thing, SKIES[thing][0]], thing, 1600, 0)));

/**
 * The inside of a scene for a record, 1600 by 900 with room for the title above it. Every number
 * has another thing.
 */
export function forRecord(n) {
  const all = things(), thing = all[(n * 5 + 8) % all.length], skies = SKIES[thing];
  return draw(
           [thing, skies[Math.floor(n / all.length) % skies.length]], 'record ' + n, 1600, 0
  ).replace(/^<svg[^>]*>|<\/svg>$/g, '');
}

/** The sky and the hills of a scene, for what is behind a picture that is still coming. */
export const tint = title => P[sceneOf(title)[1]];

const MOVES = ['sun', 'beam', 'float', 'rock', 'bump', 'puff', 'swing', 'aurora', 'h1', 'h2'];
const TURNS = {
  beam: [0, -300],
  rock: [0, 0]
};  // the point it turns around, in its own drawing
const ROOM = 48;  // for the width of a line, and so that no edge is cut

/**
 * Splits a large scene that is on the page: what stands still is one picture, and each thing that
 * moves is another. Then a frame only moves ready pictures. Drawing the whole scene again for every
 * frame was too slow for a TV.
 */
export function setMoving(art) {
  const [, , W, H] = art.getAttribute('viewBox').split(' ').map(Number),
                world = document.createElement('div');
  world.className = 'world' + (W > H ? '' : ' slim');
  const layers = [];
  const add = (nodes, move, thing) => {
    if (!nodes.length) return;
    const last = layers.at(-1);
    if (!move && last && !last.move && last.thing === thing) last.nodes.push(...nodes);
    else layers.push({nodes: [...nodes], move, thing, box: null});
  };
  const moveOf = node => MOVES.find(name => node.classList.contains(name));
  const lights = [];
  for (const node of [...art.children]) {
    if (node.classList.contains('thing')) {
      for (const part of [...node.children])
        part.classList.contains('blink') ? lights.push({node: part, thing: node})
                                         : add([part], moveOf(part), node);
      if (lights.some(each => each.thing === node))
        layers.push({
          nodes: lights.filter(each => each.thing === node).map(each => each.node),
          move: 'blink',
          thing: node
        });
    } else if (node.classList.contains('blink'))
      lights.push({node, thing: null});
    else {
      if (node.classList.contains('sun') && lights.length)
        layers.push({nodes: lights.map(each => each.node), move: 'blink', thing: null});
      add([node], moveOf(node), null);
    }
  }
  for (const layer of layers)
    layer.box = layer.nodes.filter(node => node.getBBox && node.tagName !== 'defs')
                  .map(node => node.getBBox())
                  .reduce(
                    (all, {x, y, width, height}) =>
                      [Math.min(all[0], x), Math.min(all[1], y), Math.max(all[2], x + width),
                       Math.max(all[3], y + height)],
                    [1e9, 1e9, -1e9, -1e9]
                  );
  world.append(...layers.map(({nodes, move, thing, box}) => {
    const [, tx = 0, ty = 0, z = 1] = thing
        ? thing.getAttribute('transform').match(
        /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/).map(Number) : [];
    let [x, y, right, low] = [tx + box[0] * z - ROOM, ty + box[1] * z - ROOM, tx + box[2] * z
        + ROOM, ty + box[3] * z + ROOM];
    if (move !== 'beam') [x, y, right, low] = [Math.max(x, -ROOM), Math.max(y, -ROOM),
        Math.min(right, W + ROOM), Math.min(low, H + ROOM)];
    const picture = art.cloneNode(false), wide = right - x, tall = low - y;
    picture.setAttribute('viewBox', `${x} ${y} ${wide} ${tall}`);
    picture.setAttribute('preserveAspectRatio', 'none');
    picture.setAttribute('class', 'part ' + (move || ''));
    for (const node of nodes) if (move) node.classList.remove(move);
    if (thing) {
      const holder = thing.cloneNode(false);
      holder.append(...nodes);
      picture.append(holder);
    } else picture.append(...nodes);
    Object.assign(picture.style, {left: `${x / W * 100}%`, top: `${y / H * 100}%`,
        width: `${wide / W * 100}%`, height: `${tall / H * 100}%`});
    // one step in the drawing, on this screen
    picture.style.setProperty('--s', `calc(var(--w) * ${z / W})`);
    const at = TURNS[move] || (move === 'swing' && [box[0] + (box[2] - box[0]) * .4, box[1]]);
    if (at) picture.style.transformOrigin =
        `${(tx + at[0] * z - x) / wide * 100}% ${(ty + at[1] * z - y) / tall * 100}%`;
    return picture;
  }));
  art.replaceWith(world);
}
