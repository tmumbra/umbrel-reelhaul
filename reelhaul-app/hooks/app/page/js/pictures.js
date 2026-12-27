// The picture of a movie or show: its poster, a scene from the video, or a sunset.
import {scene} from './scenes.js';
import {make} from './dom.js';
import {store} from './store.js';

const AGAIN = 4, LATER = 30000;  // a poster that is not there yet is asked for a few more times
const TRIES = 6;                 // how many episodes to try until one has a good picture
const SIDE = 24;                 // a small copy is enough to see how dark a picture is
const LIT = 40;                  // a point brighter than this, of 255, is not black
const ENOUGH = 0.1;              // the part of a picture that must not be black
const canvas = make('canvas');
canvas.width = canvas.height = SIDE;
const copy = canvas.getContext('2d', {willReadFrequently: true});

/**
 * A sunset made from the title, with a real picture over it if there is a good one. `wanted` is a
 * title whose poster can be looked for.
 */
export function cover(className, title, files = [], wanted = null) {
  const element = make('span', 'cover ' + className, scene(title));
  const addresses =
    files.filter(file => file.picture)
      .slice(0, TRIES)
      .map(file => 'api/picture?' + new URLSearchParams({key: file.picture_of || file.key}));
  if (['movie', 'tv'].includes(wanted?.kind)) {
    addresses.unshift(posterOf(wanted));
    element.classList.add('tall');
  }
  if (addresses.length)
    element.append(picture(addresses, element.classList.contains('tall') ? AGAIN : 0));
  return element;
}

export const posterOf = ({kind, title, year}) =>
  'api/poster?' + new URLSearchParams({kind, title, year: year || ''});

/** Shows the first good picture. If there is none, the sunset behind it stays. */
function picture(addresses, again = 0) {
  const image = make('img'), first = addresses[0], box = () => image.parentElement;
  const tryNext = () => {
    if (addresses.length) return void (image.src = addresses.shift());
    const place = box();
    image.remove();
    // the server may still be looking for it
    if (again) setTimeout(() => place?.isConnected && place.append(picture([first], again - 1)),
        LATER);
  };
  image.alt = '';
  image.loading = 'lazy';
  image.onload = () => {
    if (isBlack(image)) return tryNext();
    if (image.naturalHeight > image.naturalWidth * 1.1) {  // a poster is shown whole
      image.classList.add('whole');
    }
    image.classList.add('loaded');
  };
  image.onerror = tryNext;
  tryNext();
  return image;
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
 * The same title as wide as the screen, or a scene of one episode. `poster` is the last try, and
 * fills the place too. A painting when there is none.
 */
export function wide(className, title, file = null, poster = false) {
  const element = make('span', className, scene(title, 960, 540)),
        one = file || store.files.find(each => each.title === title && each.videos > 0 && [
          'Local', 'Put.io'
        ].includes(each.source));
  if (one)
    element.append(
      picture([...(file ? ['still'] : []), 'wide', ...(poster ? ['poster'] : [])]
                .map(what => 'api/art?' + new URLSearchParams({key: one.key, what}))
                .concat(poster && ['movie', 'tv'].includes(one.kind) ? posterOf(one) : []))
    );
  return element;
}

/** A stream by its own picture, when it has one. */
export function wideStream(className, {id, name, picture: has}) {
  const element = make('span', className, scene(name, 960, 540));
  if (has) element.append(picture(['api/live/picture?' + new URLSearchParams({id})]));
  return element;
}
