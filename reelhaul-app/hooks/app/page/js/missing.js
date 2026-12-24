// The missing episodes of a show, each with the best download that can be had now.
import {send} from './api.js';
import {button, count, make, ranges, readable} from './dom.js';
import {notice} from './notice.js';
import {cover} from './pictures.js';
import {get} from './results.js';
import {chooseSources} from './sources.js';
import {store} from './store.js';
import {turnOn} from './turnon.js';

const FRESH = 20_000;  // how long a card may stay as it is, in milliseconds
const cards = new Map();  // title -> {now, card, again, when}, so nothing is searched or drawn twice
let queue = Promise.resolve();  // one show after the other

const gapsOf = title => store.missing[title] || [];
const hasSources = () => Object.keys(store.status.search.sources).length > 0;

export const missingIn = ({title}) => gapsOf(title).reduce((sum, {episodes}) => sum + episodes.length, 0);

/** Gives Reelhaul something to look for until it is found. True if that worked. */
export async function lookFor(action, body, said) {
  if (!hasSources()) {
    chooseSources(() => hasSources() && lookFor(action, body, said));
    return false;
  }
  if (!store.status.home.on && !await turnOn()) return false;
  try {
    await send(action, body);
    notice(said);
    return true;
  } catch (error) {
    notice(error.message);
    return false;
  }
}

const schedule = (title, pairs) => lookFor('schedule/episodes', {title, episodes: pairs}, 'On the list. It keeps looking until the sticker album is full');

/** One card for one show. It fills itself as soon as it is on the page. */
export function missingCard({title, files}, inside = false) {
  const gaps = gapsOf(title);
  if (!gaps.length) return null;
  const now = JSON.stringify([gaps, hasSources(), inside]);
  const known = cards.get(title);
  if (known?.now === now) {
    if (known.again && !known.card.isConnected && Date.now() - known.when > FRESH) known.again();
    return known.card;
  }
  const all = button('', 'Download all', async () => {
    all.disabled = await schedule(title, gaps.flatMap(({season, episodes}) => episodes.map(number => [season, number])));
    if (all.disabled) [all, ...list.querySelectorAll('button')].forEach(added);
  });
  const list = make('div', 'found');
  const name = inside ? [make('h2', '', 'Holes in the cheese')] : [cover('mini', title, files), make('div', 'grow', make('h2', '', title), make('p', 'dim', `${count(missingIn({title}), 'episode')} missing`))];
  const card = make('section', 'card results show', make('div', 'top', ...name, all), list);
  let again = null;
  if (hasSources()) {
    list.replaceChildren(...gaps.map(gap => line(seasonName(gap), make('p', 'dim', 'Searching…'))));
    again = () => {
      cards.get(title).when = Date.now();
      queue = queue.then(() => fill(title, list, card, all));
    };
  } else {
    list.replaceChildren(...gaps.map(gap => line(seasonName(gap), make('p', 'dim', 'Choose your sources to find it'), button('main', 'Choose', () => chooseSources()))));
  }
  cards.set(title, {now, card, again});
  again?.();
  return card;
}

const added = press => Object.assign(press, {disabled: true, textContent: 'Added'});

const seasonName = ({season, episodes, whole}) => (whole ? `Season ${season}` : `Season ${season}, Episode${episodes.length > 1 ? 's' : ''} ${ranges(episodes)}`);

const line = (name, text, ...buttons) => make('div', 'result', make('div', 'grow', make('b', '', name), text), make('div', 'pair', ...buttons));

async function fill(title, list, card, all) {
  if (!card.isConnected) return cards.delete(title);  // the user has left: no need to search
  try {
    const lines = await send('missing', {title});
    list.replaceChildren(...lines.map(each => draw(title, each)));
    if (lines.every(each => each.coming)) added(all);
    else Object.assign(all, {disabled: false, textContent: 'Download all'});
  } catch (error) {
    list.replaceChildren(make('p', 'bad', error.message));
    cards.delete(title);
  }
}

function draw(title, found) {
  const {version, coming, season, episodes} = found;
  if (!version) {
    const wait = button('', 'Schedule', async () => {
      wait.disabled = await schedule(title, episodes.map(number => [season, number]));
      if (wait.disabled) added(wait);
    });
    if (coming) added(wait);
    return line(seasonName(found), make('p', 'dim', 'Not out yet'), wait);
  }
  const press = get(version);
  if (coming) added(press);
  return line(seasonName(found), make('p', 'dim', [version.quality, readable(version.size), version.source].filter(Boolean).join(', ')), press);
}
