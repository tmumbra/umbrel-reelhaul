// Painted scenes for everything without a picture of its own: a sky, a sun, three hills and one thing. The large ones move.
import {make} from './dom.js';

// sky top, sky bottom, three hills, sun, colour of the thing, the thing, night
const P={
'The Last Lighthouse':['#1d3a4f','#e39a6b','#3f6470','#27474f','#152c33','#ffd9a0','#f3e4cc','lighthouse',1],
'Popcorn Thieves':['#7c2f2c','#f0b070','#b5523c','#843629','#4d211e','#ffe6b0','#fff3dc','popcorn',0],
'Midnight Downtown':['#141a38','#5d4a78','#3a3560','#262546','#15162c','#f5ecd0','#0e1024','town',1],
'Two Left Shoes':['#e0a34e','#f8e0a8','#c07a35','#8d5226','#54301a','#fffbe6','#8e3b2a','balloon',0],
'The Quiet Volcano':['#3a1d2c','#e2673f','#7a3140','#4f2130','#2a121c','#ffc36b','#3b1a25','volcano',1],
'Grandma Drives Fast':['#d9743f','#fbd48a','#b85a35','#7f3c28','#45231b','#fff2c4','#2f6a66','car',0],
'A Goat Too Far':['#5f9a9b','#f4dfae','#6d8c6c','#47664f','#27402f','#fff6d6','#2b241d','goat',0],
'Paper Moonwalk':['#1b2444','#7d6fa3','#8d86a8','#625d80','#3b3856','#f6efe2','#f3dcae','rocket',1],
'The Slow Heist':['#3d2a22','#d99a58','#7a4a30','#53311f','#2c1a12','#ffdf9c','#1c100b','train',0],
'Soup for Seven':['#a94f30','#f5c283','#9c5a34','#6d3b24','#3f2217','#ffe9bb','#f6efe2','bowl',0],
'Lost Socks':['#6f8f7d','#f0e0b8','#8ba06a','#5f7848','#38492c','#fff8dc','#b8492f','socks',0],
'North of Nowhere':['#10273a','#3f8f86','#2c5960','#1c3d46','#0e232a','#d8f3dc','#0c1e24','pines',1],
'Harbour Street':['#2b5364','#f0b98a','#4d7a80','#315259','#1a3238','#ffe3b3','#a63f2c','boat',0],
'Bad Neighbours Club':['#8a4a5a','#f3c19a','#935063','#643645','#3a1f2a','#fff0cc','#2a141c','town',0],
'Cold Coffee':['#4b3427','#c99a6a','#7b5338','#553726','#2f1d14','#f8e3bd','#f6efe2','cup',0],
'The Night Bakers':['#1a1c3a','#a5607a','#4d3a63','#332848','#1b162b','#f9e0b0','#120e20','town',1],
'Detective Moustache':['#93692f','#f3d089','#8f6a34','#654822','#392812','#ffeebd','#2b1a10','moustache',0],
'Sunday Dads':['#4f8a93','#f6dfae','#86a06c','#5d7a4b','#36492c','#fff8dc','#d0603a','balloon',0],
'Harbour Webcam':['#34677c','#f3cfa0','#528892','#34606a','#1b3a42','#fff0cc','#d06038','boat',0],
'Sunday Football':['#3c6b3c','#cfdc9a','#5c8f45','#3f6d33','#244520','#fdfbe0','#f6efe2','ball',0],
'Jazz at Night':['#1d1740','#9a4a78','#4a2d63','#321f48','#1a102a','#ffd08a','#ffd08a','sax',1],
'News at Noon':['#2f5f8f','#bcd8dc','#5c86a0','#3d6480','#213f55','#fff8dc','#122a3c','town',0],
'sun':['#e9d7b4','#f0e2c2','#b3ab6c','#7f8850','#565f3b','#f6c877','#565f3b','',0]}
const PLAIN = ['The Last Lighthouse', 'Harbour Street', 'A Goat Too Far', 'Midnight Downtown', 'North of Nowhere', 'Paper Moonwalk', 'Two Left Shoes', 'The Slow Heist'];
// A word in the title picks its scene, so a film about a train gets the train.
const WORDS = {'The Last Lighthouse': /light|storm|island|sea|ocean/, 'Popcorn Thieves': /popcorn|cinema|movie/, 'Midnight Downtown': /night|city|town|street/, 'The Quiet Volcano': /fire|volcano|hell|burn/,
  'Grandma Drives Fast': /drive|car|fast|road/, 'A Goat Too Far': /goat|mountain|far|wild/, 'Paper Moonwalk': /moon|star|space|mars|planet/, 'The Slow Heist': /train|heist|west/, 'Soup for Seven': /soup|kitchen|chef|cook/,
  'Lost Socks': /sock|lost/, 'North of Nowhere': /north|winter|snow|ice|forest|wood/, 'Harbour Street': /boat|ship|harbour|water/, 'Cold Coffee': /coffee|cold/, 'Detective Moustache': /detective|sherlock|mystery/,
  'Sunday Football': /ball|match|sport/, 'Jazz at Night': /music|jazz|song|sing/, 'Two Left Shoes': /balloon|fly|sky|up/};
const num = title => [...title].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 9973, 0);

/** The same title always gets the same scene. */
function sceneOf(title) {
  if (Object.hasOwn(P, title)) return title;
  const words = title.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return Object.keys(WORDS).find(name => words.some(word => new RegExp(`^(${WORDS[name].source})s?$`).test(word))) || PLAIN[num(title) % PLAIN.length];
}

const box=(x,y,w,h,f)=>`<path fill="${f}" d="M${x} ${y}h${w}v${h}h${-w}z"/>`
const THING={'':()=>'',
lighthouse:(k)=>`<g class="beam"><path fill="#ffe9b0" opacity=".34" d="M0-300-2200-620v460z"/><path fill="#ffe9b0" opacity=".2" d="M0-300 1600-480v290z"/></g><path fill="${k}" d="M-34 0-22-262h44L34 0z"/><path fill="#c4503a" d="M-31-60l3-60h56l3 60zM-26-170l3-60h46l3 60z"/>${box(-30,-272,60,12,'#2b241d')}${box(-17,-318,34,46,'#ffe9b0')}<path fill="#c4503a" d="M-26-318 0-350l26 32z"/>`,
popcorn:(k)=>`${[[-60,-215,34],[-20,-250,40],[32,-240,36],[70,-212,30],[5,-212,40],[-95,-300,17],[88,-330,19],[20,-360,15]].map(([x,y,q])=>`<circle cx="${x}" cy="${y}" r="${q}" fill="${k}"/>`).join('')}<path fill="#c4402f" d="M-92-205H92L64 10H-64z"/>${[-62,-8,46].map(x=>`<path fill="${k}" d="M${x}-205h24L${x*.72+20} 10h-18z"/>`).join('')}`,
town:(k)=>{let o='';[[-230,60,150],[-165,75,215],[-85,55,130],[-25,85,265],[65,60,180],[130,80,235],[215,55,140]].forEach(([x,w,h],i)=>{o+=box(x,-h,w,h+40,k)+(i%2?`<path fill="${k}" d="M${x-6}-${h}l${w/2+6}-46 ${w/2+6} 46z"/>`:'');for(let y=0;y<h-40;y+=36)for(let c=0;c<2;c++)if((i*7+y+c*5)%4!==1)o+=`<rect class="${(i+y+c)%5?'':'blink'}" x="${x+w*.22+c*w*.36}" y="${-h+22+y}" width="11" height="16" fill="#ffd58a"/>`});return o},
balloon:(k)=>`<g class="float"><path fill="${k}" d="M0-370c-100 0-128 72-112 128 14 48 62 78 84 112h56c22-34 70-64 84-112 16-56-12-128-112-128z"/><path fill="#f6efe2" d="M0-370c-42 0-52 72-46 128 6 48 24 78 32 112h28c8-34 26-64 32-112 6-56-4-128-46-128z"/><path stroke="#2b241d" stroke-width="4" d="M-24-130l6 44M24-130l-6 44"/>${box(-22,-88,44,34,'#6b4226')}</g>`,
volcano:(k)=>`<g class="puff"><circle cx="10" cy="-318" r="38" fill="#f3b48a" opacity=".55"/><circle cx="52" cy="-368" r="54" fill="#f3b48a" opacity=".38"/><circle cx="-24" cy="-380" r="40" fill="#f3b48a" opacity=".3"/></g><path fill="${k}" d="M-330 30C-190-10-110-170-56-262H56C110-170 190-10 330 30z"/><path fill="#ff8a4a" d="M-56-262H56l14 30-22 62-16-44-20 96-24-84-22 30-24-58z"/>`,
car:(k)=>`<g class="bump"><path fill="${k}" d="M-190-24v-52c0-22 20-30 60-34l46-62c8-10 18-14 32-14H50c16 0 26 6 34 16l44 56c46 4 72 18 72 50v40z"/><path fill="#fbe7b8" d="M-100-112l32-44c4-6 8-8 16-8h38v52zM4-164h42c8 0 14 2 18 8l34 44H4z"/><circle cx="-108" cy="-22" r="36" fill="#1e1712"/><circle cx="118" cy="-22" r="36" fill="#1e1712"/><circle cx="-108" cy="-22" r="14" fill="#f6efe2"/><circle cx="118" cy="-22" r="14" fill="#f6efe2"/></g><path stroke="#fff2c4" stroke-width="8" stroke-linecap="round" opacity=".7" d="M-250-60h-90M-240-100h-150M-250-24h-60"/>`,
goat:(k)=>`<path fill="#3d5a4c" d="M-280 40-40-215 10-180 60-215 270 40z"/><path fill="${k}" d="M-54-228v-50c-14-4-18-14-16-24 14 8 30 10 46 10h54c8-26 22-40 44-44l8-34 8 32c22 2 30 14 40 28l-10 14-26 2c-6 26-18 40-32 48v44H46v-38H-20v38h-16v-38h-6v36zM70-300l-14 28"/>`,
rocket:(k)=>`<g class="float"><path fill="${k}" d="M0-380c46 44 56 110 46 200h-92c-10-90 0-156 46-200z"/><path fill="#c4503a" d="M-46-230l-44 66v40l46-30zM46-230l44 66v40l-46-30z"/><circle cy="-280" r="19" fill="#3b3856"/><path fill="#ffb15c" d="M-26-176h52L0-90z"/></g>`,
train:(k)=>`<g class="puff"><circle cx="-150" cy="-250" r="34" fill="#f3d9b4" opacity=".6"/><circle cx="-90" cy="-300" r="46" fill="#f3d9b4" opacity=".4"/></g>${box(-180,-180,48,70,k)}${box(-210,-120,190,90,k)}${box(-40,-190,90,160,k)}${box(-22,-168,54,46,'#ffcf7d')}${box(68,-150,190,116,k)}${[84,142,200].map(x=>box(x,-130,42,42,'#ffcf7d')).join('')}${[-170,-110,-10,100,220].map(x=>`<circle cx="${x}" cy="-22" r="25" fill="${k}" stroke="#d99a58" stroke-width="6"/>`).join('')}${box(-420,2,900,8,k)}`,
bowl:(k)=>`<g class="puff" fill="none" stroke="#fff3dc" stroke-width="13" stroke-linecap="round" opacity=".65"><path d="M-60-225c-24-30 24-50 0-84M0-235c-24-30 24-56 0-94M60-225c-24-30 24-50 0-84"/></g><ellipse cy="-168" rx="170" ry="26" fill="#d8703a"/><path fill="${k}" d="M-170-168C-164-60-90-4 0-4s164-56 170-164c-40 32-300 32-340 0z"/>${box(-62,-10,124,22,k)}`,
cup:(k)=>`<g class="puff" fill="none" stroke="#fff3dc" stroke-width="12" stroke-linecap="round" opacity=".6"><path d="M-36-240c-22-28 22-46 0-78M30-240c-22-28 22-46 0-78"/></g><path fill="none" stroke="${k}" stroke-width="24" d="M104-164c74-6 74 92-14 94"/><path fill="${k}" d="M-116-196h232c0 110-34 186-74 186h-84c-40 0-74-76-74-186z"/><ellipse cy="-194" rx="106" ry="13" fill="#3a2114"/><ellipse cy="2" rx="170" ry="16" fill="${k}"/>`,
socks:(k)=>`<path d="M-420-270Q0-190 420-290" fill="none" stroke="#38492c" stroke-width="6"/>${[[-210,k],[-60,'#f6efe2'],[90,'#2f6a66'],[230,'#e0a34e']].map(([x,f],i)=>`<g class="swing"><path fill="${f}" d="M${x}-238h52v112c0 12 20 20 48 30 26 10 22 46-6 46h-54c-28 0-40-14-40-40z"/>${box(x,-218,52,16,i%2?'#c4503a':'#fff8dc')}</g>`).join('')}`,
pines:(k)=>`<g class="aurora"><path fill="none" stroke="#8fe3b8" stroke-width="60" opacity=".28" d="M-900-330Q-450-460 0-350T800-420"/><path fill="none" stroke="#c9a7e0" stroke-width="34" opacity=".25" d="M-900-270Q-400-400 60-300T800-350"/></g>${[[-250,.8],[-160,1.1],[-60,.9],[60,1.3],[170,.95],[260,1.15]].map(([x,z])=>`<path fill="${k}" transform="translate(${x} 20) scale(${z})" d="M0-240 44-160H24L66-90H38L84-10H-84L-38-90H-66L-24-160H-44z"/>`).join('')}`,
boat:(k)=>`<g class="rock"><path fill="#f6efe2" d="M-6-330V-80H-150zM12-290 134-80H12z"/>${box(-4,-340,9,290,'#2b1a12')}<path fill="${k}" d="M-190-62H186c-14 48-50 76-86 76H-110c-38 0-68-28-80-76z"/></g>`,
moustache:(k)=>`<path fill="${k}" d="M0-150c30-50 96-54 130-16 24 26 56 26 78-2-2 66-54 100-112 94-46-4-78-28-96-46-18 18-50 42-96 46-58 6-110-28-112-94 22 28 54 28 78 2 34-38 100-34 130 16z"/>${box(-76,-330,152,96,k)}${box(-120,-238,240,18,k)}`,
ball:(k)=>`<g class="float"><circle cy="-190" r="96" fill="${k}"/><path fill="#2b241d" d="M0-232l40 29-15 47h-50l-15-47zM-84-236l30-34 20 14-20 40zM84-236l-30-34-20 14 20 40zM-50-110l-14-34 34 8 8 32zM50-110l14-34-34 8-8 32z"/></g>`,
sax:(k)=>`<g class="rock"><path fill="none" stroke="${k}" stroke-width="30" stroke-linecap="round" d="M-70-330h40c26 0 32 18 32 40v170c0 70 100 70 100 0v-40"/><path fill="${k}" d="M50-190h104l-26 60H82z"/>${[-250,-200,-150].map(y=>`<circle cx="2" cy="${y}" r="9" fill="#321f48"/>`).join('')}</g>`}
let id = 0;
const SIZE={poster:[600,900,300,610,1.22],card:[1600,900,800,620,1.5],big:[1920,1080,1400,560,1.12]}
function draw(name,t,w,h){const kind=w>1000?'big':w>h?'card':'poster',[W,H,cx,base,z]=SIZE[kind],[top,low,a,b,c,sun,ink,thing,night]=P[name],n=num(t),g='g'+(++id)
const y=base-H*.02,v=(n%5-2)*H*.012,r=Math.min(W,H)*(night?.105:.15),sx=cx+(kind==='big'?-W*.13:(n%2?1:-1)*W*.17),sy=base-H*(kind==='big'?.31:.4)
const hill=(f,i)=>{const p=y+i*H*.1;return `<path class="hill h${i}" fill="${f}" d="M${-W*.1} ${p}C${W*.2} ${p-H*.07+v} ${W*.38} ${p+H*.05} ${W*.6} ${p}S${W*.92} ${p-H*.055-v} ${W*1.1} ${p}V${H*1.1}H${-W*.1}z"/>`}
let stars='';if(night)for(let i=0;i<46;i++)stars+=`<circle class="${i%6?'':'blink'}" cx="${(i*397+n*31)%W}" cy="${(i*211+n*17)%(base*.86)}" r="${W/1920*(1.3+i%3)}" fill="#fff6df" opacity="${.35+i%4*.18}"/>`
return `<svg class="art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="${g}" x2="0" y2="1"><stop stop-color="${top}"/><stop offset=".62" stop-color="${low}"/></linearGradient></defs><path class="sky" fill="url(#${g})" d="M0 0h${W}v${H}H0z"/>${stars}<g class="sun"><circle cx="${sx}" cy="${sy}" r="${r*1.7}" fill="${sun}" opacity=".18"/><circle cx="${sx}" cy="${sy}" r="${r*1.3}" fill="${sun}" opacity=".28"/><circle cx="${sx}" cy="${sy}" r="${r}" fill="${sun}"/></g>${hill(a,0)}<g class="thing" transform="translate(${cx} ${base+H*.045}) scale(${z})">${THING[thing](ink)}</g>${hill(b,1)}${hill(c,2)}</svg>`}

/** Only for the fixed drawings in this file: of a title nothing but a number comes in. */
export function drawing(code) {
  const holder = make('template');
  holder.innerHTML = code;
  return holder.content.firstElementChild;
}

export const scene = (title, width = 600, height = 900) => drawing(draw(sceneOf(title), title, width, height));

/** The sky and the hills of a scene, for what is behind a picture that is still coming. */
export const tint = title => P[sceneOf(title)];

const MOVES = ['sun', 'beam', 'float', 'rock', 'bump', 'puff', 'swing', 'aurora', 'h1', 'h2'];
const TURNS = {beam: [0, -300], rock: [0, 0]};  // the point it turns around, in its own drawing
const ROOM = 48;  // for the width of a line, and so that no edge is cut

/** Splits a large scene that is on the page: what stands still is one picture, and each thing that moves is another.
 *  Then a frame only moves ready pictures. Drawing the whole scene again for every frame was too slow for a TV. */
export function setMoving(art) {
  const [, , W, H] = art.getAttribute('viewBox').split(' ').map(Number), world = document.createElement('div');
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
      for (const part of [...node.children]) part.classList.contains('blink') ? lights.push({node: part, thing: node}) : add([part], moveOf(part), node);
      if (lights.some(each => each.thing === node)) layers.push({nodes: lights.filter(each => each.thing === node).map(each => each.node), move: 'blink', thing: node});
    } else if (node.classList.contains('blink')) lights.push({node, thing: null});
    else {
      if (node.classList.contains('sun') && lights.length) layers.push({nodes: lights.map(each => each.node), move: 'blink', thing: null});
      add([node], moveOf(node), null);
    }
  }
  for (const layer of layers) layer.box = layer.nodes.filter(node => node.getBBox && node.tagName !== 'defs').map(node => node.getBBox()).reduce((all, {x, y, width, height}) => [Math.min(all[0], x), Math.min(all[1], y), Math.max(all[2], x + width), Math.max(all[3], y + height)], [1e9, 1e9, -1e9, -1e9]);
  world.append(...layers.map(({nodes, move, thing, box}) => {
    const [, tx = 0, ty = 0, z = 1] = thing ? thing.getAttribute('transform').match(/translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/).map(Number) : [];
    let [x, y, right, low] = [tx + box[0] * z - ROOM, ty + box[1] * z - ROOM, tx + box[2] * z + ROOM, ty + box[3] * z + ROOM];
    if (move !== 'beam') [x, y, right, low] = [Math.max(x, -ROOM), Math.max(y, -ROOM), Math.min(right, W + ROOM), Math.min(low, H + ROOM)];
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
    Object.assign(picture.style, {left: `${x / W * 100}%`, top: `${y / H * 100}%`, width: `${wide / W * 100}%`, height: `${tall / H * 100}%`});
    picture.style.setProperty('--s', `calc(var(--w) * ${z / W})`);  // one step in the drawing, on this screen
    const at = TURNS[move] || (move === 'swing' && [box[0] + (box[2] - box[0]) * .4, box[1]]);
    if (at) picture.style.transformOrigin = `${(tx + at[0] * z - x) / wide * 100}% ${(ty + at[1] * z - y) / tall * 100}%`;
    return picture;
  }));
  art.replaceWith(world);
}
