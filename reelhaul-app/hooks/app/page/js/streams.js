// Streams on a screen across the room: living pictures, the saved Four eyes, and a page with all of
// them. Only watching.
import {send} from './api.js';
import {icon} from './art.js';
import {make, onEnd} from './dom.js';
import {store} from './store.js';
import {card, pic, row} from './theatre.js';

/** What a followed YouTube channel does now. */
export function followed({on, title, starts}) {
  if (on) return `On air${title ? `: ${title}` : ''}`;
  if (!starts) return 'YouTube, tells you when it is live';
  const when = new Date(starts * 1000), today = when.toDateString() === new Date().toDateString();
  const day = when.toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'});
  const time = when.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
  return `Live ${today ? 'today' : day} at ${time}${title ? `: ${title}` : ''}`;
}

const isOff = ({follow, reserve}) => Boolean(follow && !follow.on && !reserve);
const looks = ({id, name, picture}, live = false) => {
  const element = pic(name, picture ? ['api/live/picture?' + new URLSearchParams({id})] : [], true);
  if (picture === 'logo') element.classList.add('logo');
  if (live) element.append(make('span', 'on-air', 'On air'));
  return element;
};

/** One stream. What is not live now cannot be pressed, and says when it will be. */
function streamCard(each) {
  const {id, name, group, site, follow} = each;
  const element = card(
    isOff(each) ? '' : '#live/' + id, looks(each, follow?.on), name,
    follow ? (follow.on ? follow.title : followed(follow)) : group || site || ''
  );
  if (isOff(each)) element.classList.add('off');
  return element;
}

/** A saved Four eyes: its four pictures in one. */
function eyesCard({id, name, streams}) {
  const four = make(
    'span', 'pic wide four',
    ...streams.map(each => (each ? looks(each) : make('span', 'pic wide nobody')))
  );
  return card('#four/' + id, four, name, streams.filter(Boolean).map(each => each.name).join(', '));
}

const allEyes = () => send('live/eyes').catch(() => []);
const newEyes = () => card(
  '#four', make('span', 'pic wide new-eyes', icon('grid')), 'Four eyes', 'Four streams at once'
);

/**
 * For the first page: what is live now and the stars, then the saved sets. Also the one that
 * deserves the big picture.
 */
export async function streamRow() {
  const [{all, channels}, sets] =
    await Promise.all([send('live', {query: '', group: '', skip: 0}), allEyes()]);
  if (!all) return null;
  // whole lines
  const on = channels.filter(each => !isOff(each)), shown = on.slice(0, on.length < 7 ? 3 : 7);
  return {
    live: channels.find(({follow}) => follow?.on),
    row: row(
      'Streams', [sets.length ? eyesCard(sets[0]) : newEyes(), ...shown.map(streamCard)],
      '#streams', all
    )
  };
}

export const findStreams = async query =>
  (await send('live', {query, group: '', skip: 0})).channels.map(streamCard);

let query = '', group = '';
const here = () => (store.status.mac === false ? 'Umbrel' : 'Mac');

/** Every stream, with a search and the groups. */
export async function showStreams(place, head) {
  let rows = [], asked = 0, waiting = 0;
  const field = Object.assign(make('input', 'field'), {
    type: 'search',
    placeholder: 'Search streams',
    value: query,
    autocomplete: 'off',
    spellcheck: false
  });
  field.setAttribute('aria-label', field.placeholder);
  const select = make('select', 'field');
  select.setAttribute('aria-label', 'Group');
  const grid = make('div', 'grid wide'), list = make('div', '', grid), eyes = make('div');
  const load = async (more = false) => {
    const number = ++asked;
    let found;
    try {
      found = await send('live', {query, group, skip: more ? rows.length : 0});
    } catch (error) {
      return grid.replaceChildren(make('p', 'dim', error.message));
    }
    if (number !== asked) return;
    if (!found.all) return place.replaceChildren(head,
        make('div', 'page', make('p', 'dim',
        `Nothing here yet. Add your own streams in Reelhaul on your ${here()}, under Streams`)));
    rows = more ? [...rows, ...found.channels] : found.channels;
    const option = (value, text) => Object.assign(make('option', '', text),
        {value, selected: value === group});
    if (!more) select.replaceChildren(option('', `All streams, ${found.all}`),
        option('*', `Favourites, ${found.favourites}`),
        ...found.groups.map(([name, count]) => option(name, `${name}, ${count}`)));
    const cards = found.channels.map(streamCard);
    if (more) grid.append(...cards);
    else grid.replaceChildren(...(cards.length ? cards
        : [make('p', 'dim', group === '*'
            ? `No favourites yet. Press the star in Reelhaul on your ${here()}`
            : 'Not here. Perhaps it changed its name')]));
    onEnd(list, rows.length < found.total && found.channels.length && (() => load(true)));
  };
  field.oninput = () => {
    query = field.value;
    clearTimeout(waiting);
    waiting = setTimeout(load, 200);
  };
  select.onchange = () => {
    group = select.value;
    load();
  };
  place.replaceChildren(
    head, eyes, make('div', 'finders', make('label', 'find', icon('search'), field), select), list
  );
  const [sets] = await Promise.all([allEyes(), load()]);
  eyes.replaceChildren(row('Four eyes', [...sets.map(eyesCard), newEyes()]));
}
