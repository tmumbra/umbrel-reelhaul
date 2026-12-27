// The parts of the page on other screens: painted scenes, cards, lines of cards, and the large
// scene on top.
import {icon} from './art.js';
import {make} from './dom.js';
import {scene, setMoving, tint} from './scenes.js';

export const link = (className, href, ...content) =>
  Object.assign(make('a', className, ...content), {href});
export const art = (key, what) => 'api/art?' + new URLSearchParams({key, what});

/** Colours wait under a picture that still comes. */
function colour(element, title) {
  const [top, low] = tint(title);
  element.style.background = `linear-gradient(${top}, ${low})`;
}

/**
 * The first of these pictures that exists, and else a painted scene. `known` pictures carry the
 * title themselves; on any other one it is written.
 */
export function pic(title, addresses, wide = false, known = addresses.length) {
  const element = make('span', 'pic' + (wide ? ' wide' : ''), make('b', 'written', title));
  let painted = false;
  const paint = () => painted || element.classList.contains('named')
    || (painted = true, element.prepend(scene(title, wide ? 320 : 600, wide ? 180 : 900)));
  if (!addresses.length) return paint(), element;
  colour(element, title);
  const image = Object.assign(make('img'), {alt: '', loading: 'lazy', decoding: 'async'});
  let place = 0;
  const next = () => {
    if (place < addresses.length) image.src = addresses[place++];
    else {
      image.remove();
      paint();
    }
  };
  image.onload = async () => {
    await image.decode().catch(() => {});  // unpacked first, so it does not hold up a movement
    image.classList.add('loaded');
    element.classList.toggle('named', place <= known);
  };
  image.onerror = next;
  next();
  // a slow picture comes over the scene
  setTimeout(() => image.isConnected && !image.complete && paint(), 500);
  element.append(image);
  return element;
}

/** A tall poster. Without one, a scene with the name on it. */
export const poster = file =>
  pic(file.title, [art(file.key, 'poster'), art(file.key, 'wide')], false, 1);

/**
 * One thing to choose: its picture, and under it its name and a line about it. Without an address
 * it cannot be pressed.
 */
export function card(href, picture, name, note = '', part = 0) {
  if (part) {
    const bar = make('span', 'progress');
    bar.style.setProperty('--done', `${Math.round(part * 100)}%`);
    picture.append(bar);
  }
  const inside = [picture, make('b', 'name', name), make('span', 'note', note)];
  const element = href ? link('card-of', href, ...inside) : make('div', 'card-of', ...inside);
  return element;
}

/** Where it comes from, in the corner of its picture. */
export function badge(element, name, words) {
  const sign = make('span', 'from-where', icon(name));
  sign.title = words;
  element.querySelector('.pic').append(sign);
  return element;
}

/**
 * A few cards under a title: a page only scrolls up and down. `lines` keeps posters to whole lines
 * on every screen, and the title leads to all of them.
 */
export function row(title, cards, href = '', all = 0, lines = 0) {
  if (!cards.length) return '';
  const wide = cards[0].querySelector('.pic').classList.contains('wide');
  const head = make(
    'div', 'row-head', make('h2', '', title),
    ...(href && all >= cards.length ? [link('all', href, `All ${all.toLocaleString('en')}`)] : [])
  );
  return make(
    'section', 'row-of', head,
    make('div', 'grid' + (wide ? ' wide' : '') + (lines ? ` lines-${lines}` : ''), ...cards)
  );
}

/** One large scene. A real picture of the film lies over it as soon as it is there. */
function layer(title, pictures) {
  const back = make('div', 'lay');
  const split = () => back.isConnected && back.querySelectorAll(':scope > svg').forEach(setMoving);
  const paint = () => {
    if (!back.querySelector('svg')) back.prepend(innerWidth > 720 ? scene(title, 1920, 1080)
        : scene(title));
    split();
  };
  queueMicrotask(split);  // the first scene is made just before it is on the page
  if (!pictures.length) return paint(), {back, split, ready: Promise.resolve()};
  colour(back, title);
  const image = Object.assign(make('img'), {alt: '', decoding: 'async'});
  let place = 0, done = () => {};
  const ready = new Promise(resolve => (done = resolve));
  const next = () => {
    if (place >= pictures.length) return image.remove(), paint(), done();
    const {src, soft} = pictures[place++];
    back.classList.toggle('soft', Boolean(soft));
    image.src = src;
  };
  image.onload = () =>
    image.decode().catch(() => {}).then(() => (image.classList.add('loaded'), done()));
  image.onerror = next;
  back.append(image);
  next();
  setTimeout(() => image.parentNode && !image.classList.contains('loaded') && paint(), 700);
  return {back, split, ready};
}

const told = new Map();  // key -> the story, so it is asked for once
/** An answer that failed, or that knows nothing yet, is asked for again next time. */
export async function about(key) {
  if (!told.has(key)) {
    const asked = fetch('api/about?' + new URLSearchParams({key}))
                    .then(answer => (answer.ok ? answer.json() : {}))
                    .catch(() => ({}));
    told.set(key, asked);
    asked.then(({story, episodes = {}}) =>
        story || Object.keys(episodes).length || told.delete(key));
  }
  return told.get(key);
}

/**
 * The large scene on top: where it is, its name, the story, and what can be done with it. `show`
 * changes it to another film.
 */
export function stage(first, tall = false) {
  const back = make('div', 'behind'), words = make('div', 'words-of');
  const element =
    make('section', 'stage' + (tall ? ' tall' : ''), back, make('div', 'stage-in', words));
  let now = '', isFirst = true;
  element.show = ({kicker = '', title, facts = '', pictures = [], actions = [], key = '',
      story = ''}) => {
    if (now === title + key) return;
    now = title + key;
    const mine = now, {back: lay, split, ready} = layer(title, pictures);
    const enter = () => {
      if (now !== mine || lay.isConnected) return;
      while (back.children.length > 2) back.firstChild.remove();
      back.append(lay);
      split();
      setTimeout(() => {
        while (back.contains(lay) && back.firstChild !== lay) back.firstChild.remove();
      }, 1300);
    };
    if (isFirst) enter();
    // from picture to picture, never over an empty colour
    else Promise.race([ready, new Promise(late => setTimeout(late, 400))]).then(enter);
    const line = make('p', 'facts', facts), tale = make('p', 'story', story);
    const all = make('div', '', ...(kicker ? [make('p', 'kicker', kicker)] : []),
        make('h1', '', title), line, tale, ...(actions.length
        ? [make('div', 'actions-of', ...actions)] : []));
    const old = words.lastElementChild;
    if (old) {
      words.querySelectorAll('.going').forEach(each => each.remove());
      old.className = 'going';
      old.inert = true;
      setTimeout(() => old.remove(), 260);
    }
    words.append(all);
    isFirst = false;
    if (!key) return;
    about(key).then(({story: text, from, genres = []}) => {
      if (!all.isConnected) return;
      if (!tale.textContent) tale.classList.add('told');
      tale.textContent = text || '';
      if (text && from) tale.append(make('span', 'from', from));
      line.textContent = [facts, genres.join(', ')].filter(Boolean).join('  ·  ');
    });
  };
  element.show(first);
  return element;
}

/** What is behind the title: the wide picture, and else the poster, large and soft. */
export const behind = key => [{src: art(key, 'wide')}, {src: art(key, 'poster'), soft: true}];
