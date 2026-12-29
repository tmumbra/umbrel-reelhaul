// The picture of a movie or show: its poster, a scene from the video, or a sunset.
import {scene} from './scenes.js';
import {make} from './dom.js';
import {store} from './store.js';

const KEEP = 400;                // so many good pictures are remembered
// a poster that is not there yet is asked for again after these pauses
const PAUSES = [5000, 10000, 30000, 30000];
const TRIES = 6;                 // how many episodes to try until one has a good picture
const SIDE = 24;                 // a small copy is enough to see how dark a picture is
const LIT = 40;                  // a point brighter than this, of 255, is not black
const ENOUGH = 0.1;              // the part of a picture that must not be black
// the first address of a picture -> the picture that was good. A page that is drawn again has all
// of them at once
const good = new Map();
const canvas = make('canvas');
canvas.width = canvas.height = SIDE;
const copy = canvas.getContext('2d', {willReadFrequently: true});

/**
 * The real picture, on a quiet ground until it is there. A sunset made from the title when there is
 * no good one. `wanted` is a title whose poster can be looked for.
 */
export function cover(className, title, files = [], wanted = null) {
  const element = make('span', 'cover ' + className);
  const addresses =
    files.filter(file => file.picture)
      .slice(0, TRIES)
      .map(file => 'api/picture?' + new URLSearchParams({key: file.picture_of || file.key}));
  if (['movie', 'tv'].includes(wanted?.kind)) {
    addresses.unshift(posterOf(wanted));
    element.classList.add('tall');
  }
  return fill(element, () => scene(title), addresses,
      element.classList.contains('tall') ? PAUSES : []);
}

export const nameOf = ({kind, title, year}) =>
  kind + ':' + title + (kind === 'movie' ? ':' + (year || '') : '');
/** The titles with the best poster there is. It has an address of its own, so it shows at once. */
export const sharp = new Set();
export const posterOf = one => 'api/poster?' + new URLSearchParams({
  kind: one.kind, title: one.title, year: one.year || '', ...sharp.has(nameOf(one)) && {best: 1}
});

/** Puts the first good picture into the element, or what `painting` makes when there is none. */
function fill(element, painting, addresses, [pause, ...others] = []) {
  const [first] = addresses, had = good.get(first), image = make('img');
  let rest = [...addresses];
  const paint = () => element.querySelector('svg') || element.prepend(painting());
  const tryNext = () => {
    if (rest.length) return void (image.src = rest.shift());
    paint();
    image.remove();
    // the server may still be looking for it
    if (pause)
      setTimeout(() => element.isConnected && fill(element, painting, [first], others), pause);
  };
  if (!first) return paint(), element;
  image.alt = '';
  image.onerror = tryNext;
  if (had) {
    Object.assign(image, {className: had.className, src: had.src});
    image.onerror = () => (good.delete(first), image.className = '', tryNext());
  } else {
    image.loading = 'lazy';
    image.onload = () => {
      if (isBlack(image)) return tryNext();
      // a poster is shown whole
      image.classList.toggle('whole', image.naturalHeight > image.naturalWidth * 1.1);
      image.classList.add('loaded');
      good.set(first, {src: image.src, className: image.className});
      if (good.size > KEEP) good.delete(good.keys().next().value);
    };
    tryNext();
  }
  element.append(image);
  return element;
}

function isBlack(image) {
  copy.drawImage(image, 0, 0, SIDE, SIDE);
  const {data} = copy.getImageData(0, 0, SIDE, SIDE);
  let lit = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2] > LIT) lit += 1;
  }
  return lit < SIDE * SIDE * ENOUGH;
}

/**
 * A film that came a moment ago may not have its poster yet. It is asked for a few more times, and
 * only then there is `none`.
 */
export function later(address, found, none, [pause, ...others] = PAUSES) {
  if (!pause) return none?.();
  setTimeout(() => {
    const image = new Image();
    image.onload = found;
    image.onerror = () => later(address, found, none, others);
    image.src = address;
  }, pause);
}

/** The poster itself, large and without anything around it. */
export function bare(title, addresses) {
  const image = Object.assign(make('img', 'bare'), {alt: ''}), rest = [...addresses];
  image.onerror = () => {
    if (rest.length) return void (image.src = rest.shift());
    const painted = scene(title);  // nobody has a poster of it
    painted.setAttribute('class', 'bare');
    painted.style.cssText = image.style.cssText;
    image.replaceWith(painted);
  };
  image.onerror();
  return image;
}

/**
 * The same title as wide as the screen, or a scene of one episode. `scenes` are pictures out of the
 * film: they come before the `poster`, which is the last try and fills the place too. A painting
 * when there is none.
 */
export function wide(className, title, file = null, poster = false, scenes = []) {
  const element = make('span', className),
        one = file || store.files.find(each => each.title === title && each.videos > 0 && [
          'Local', 'Put.io'
        ].includes(each.source));
  const art = what => 'api/art?' + new URLSearchParams({key: one.key, what});
  return fill(element, () => scene(title, 960, 540), one ? [
    ...(file ? [art('still')] : []), art('wide'), ...scenes,
    ...(poster ? [art('poster')] : []),
    ...(poster && ['movie', 'tv'].includes(one.kind) ? [posterOf(one)] : [])
  ] : []);
}

/** A stream by its own picture, when it has one. */
export function wideStream(className, {id, name, picture: has}) {
  return fill(make('span', className), () => scene(name, 960, 540),
      has ? ['api/live/picture?' + new URLSearchParams({id})] : []);
}
