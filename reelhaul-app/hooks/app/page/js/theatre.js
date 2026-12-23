// The parts of the page on other screens: pictures, cards, rows that slide, and the big picture on top.
import {sunset} from './art.js';
import {make} from './dom.js';

export const link = (className, href, ...content) => Object.assign(make('a', className, ...content), {href});
export const art = (key, what) => 'api/art?' + new URLSearchParams({key, what});

/** The first of these pictures that exists, over a sunset. `known` pictures carry the title themselves; over any other one it is written. */
export function pic(title, addresses, wide = false, known = addresses.length) {
  const element = make('span', 'pic' + (wide ? ' wide' : ''), sunset(title, wide ? 320 : 200, wide ? 180 : 300), make('b', 'written', title));
  if (!addresses.length) return element;
  const image = Object.assign(make('img'), {alt: '', loading: 'lazy', decoding: 'async'});
  let place = 0;
  const next = () => {
    if (place < addresses.length) image.src = addresses[place++];
    else image.remove();
  };
  image.onload = () => {
    image.classList.add('loaded');
    element.classList.toggle('named', place <= known);
  };
  image.onerror = next;
  next();
  element.append(image);
  return element;
}

/** A tall poster. Without one, a scene of the film with its name on it. */
export const poster = file => pic(file.title, [art(file.key, 'poster'), art(file.key, 'wide')], false, 1);

/** One thing to choose: its picture, its name, and a line about it. Without an address it cannot be pressed. */
export function card(href, picture, name, note = '', part = 0) {
  if (part) {
    const bar = make('span', 'progress');
    bar.style.setProperty('--done', `${Math.round(part * 100)}%`);
    picture.append(bar);
  }
  const inside = [picture, make('b', 'name', name), make('span', 'note', note)];
  return href ? link('card-of', href, ...inside) : make('div', 'card-of', ...inside);
}

/** A row that slides sideways. Its title leads to everything, when there is more. */
export function row(title, cards, href = '', all = 0) {
  if (!cards.length) return '';
  const head = make('div', 'row-head', make('h2', '', title), ...(href ? [link('all', href, `All ${all.toLocaleString('en')}`)] : []));
  return make('section', 'row-of' + (cards[0].querySelector('.pic').classList.contains('wide') ? ' wide' : ''), head, make('div', 'slider', ...cards));
}

/** The big picture: what it is, one line of facts, the story, and what can be done with it. */
export function stage({kicker = '', title, facts = '', pictures, actions, tall = false, beside = ''}) {
  const back = make('div', 'behind');
  const image = Object.assign(make('img'), {alt: '', decoding: 'async'});
  let place = 0;
  const next = () => {
    if (place >= pictures.length) return image.remove();
    const {src, soft} = pictures[place++];
    back.classList.toggle('soft', Boolean(soft));
    image.src = src;
  };
  image.onload = () => image.classList.add('loaded');
  image.onerror = next;
  back.append(sunset(title, 1600, 900), image);
  if (pictures.length) next();
  const story = make('p', 'story'), line = make('p', 'facts', facts);
  const element = make('section', 'stage' + (tall ? ' tall' : ''), back, make('div', 'stage-in', beside,
    make('div', 'words-of', ...(kicker ? [make('p', 'kicker', kicker)] : []), make('h1', '', title), line, story, make('div', 'actions-of', ...actions))));
  /** The story comes a moment later, and the page does not jump. */
  element.tell = ({story: text, from, genres = []}) => {
    story.textContent = text || '';
    if (text && from) story.append(make('span', 'from', from));
    line.textContent = [facts, genres.join(', ')].filter(Boolean).join('  ·  ');
  };
  return element;
}

/** What plays behind the title: the wide picture, and else the poster, large and soft. */
export const behind = key => [{src: art(key, 'wide')}, {src: art(key, 'poster'), soft: true}];
