// The picture of a movie or show: its poster, a scene from the video, or a sunset.
import {sunset} from './art.js';
import {make} from './dom.js';

const TRIES = 6;      // how many episodes to try until one has a good picture
const SIDE = 24;      // a small copy is enough to see how dark a picture is
const LIT = 40;       // a point brighter than this, of 255, is not black
const ENOUGH = 0.1;   // the part of a picture that must not be black
const canvas = make('canvas');
canvas.width = canvas.height = SIDE;
const copy = canvas.getContext('2d', {willReadFrequently: true});

/** A sunset made from the title, with a real picture over it if there is a good one. */
export function cover(className, title, files = []) {
  const element = make('span', 'cover ' + className, sunset(title));
  const keys = files.filter(file => file.picture).slice(0, TRIES).map(file => file.picture_of || file.key);
  if (keys.length) element.append(picture(keys));
  return element;
}

/** Shows the first good picture. If there is none, the sunset behind it stays. */
function picture(keys) {
  const image = make('img');
  const tryNext = () => {
    if (keys.length) image.src = 'api/picture?key=' + encodeURIComponent(keys.shift());
    else image.remove();
  };
  image.alt = '';
  image.loading = 'lazy';
  image.onload = () => (isBlack(image) ? tryNext() : image.classList.add('loaded'));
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
