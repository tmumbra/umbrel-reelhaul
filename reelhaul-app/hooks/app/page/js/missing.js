// The missing episodes of a show, each with the best download that can be had now.
import {send} from './api.js';
import {button, count, make, ranges, readable} from './dom.js';
import {notice} from './notice.js';
import {cover} from './pictures.js';
import {get} from './results.js';
import {chooseSources} from './sources.js';
import {store} from './store.js';
import {turnOn} from './turnon.js';

const FRESH = 20_000;     // how long a card may stay as it is while nobody sees it, in milliseconds
const cards = new Map();  // show -> its card, so nothing is searched or drawn twice

const gapsOf = title => store.missing[title] || [];
const hasSources = () => Object.keys(store.status.search.sources).length > 0;

export const missingIn = ({title}) =>
  gapsOf(title).reduce((sum, {episodes}) => sum + episodes.length, 0);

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

const schedule = (title, pairs) => lookFor(
  'schedule/episodes', {title, episodes: pairs},
  'On the list. It keeps looking until the sticker album is full'
);

// Two seasons at a time: quick for the user, and light for the server. A season says what it has as
// soon as it is found.
const waiting = [];
let running = 0;

function inLine(job) {
  waiting.push(job);
  queueMicrotask(next);  // the card is on the page by then
}

function next() {
  while (running < 2 && waiting.length) {
    running += 1;
    waiting.shift()().finally(() => {
      running -= 1;
      next();
    });
  }
}

/**
 * One card for one show. It fills itself as soon as it is on the page, and stays the same card
 * while episodes arrive.
 */
export function missingCard({title, files}, inside = false) {
  const gaps = gapsOf(title);
  if (!gaps.length) return null;
  const id = JSON.stringify([title, inside, hasSources()]);
  let show = cards.get(id);
  if (!show) {
    show = makeCard(title, files, inside);
    cards.set(id, show);
  }
  show.update(gaps);
  return show.card;
}

function makeCard(title, files, inside) {
  const seasons = new Map();  // number of the season -> what is known about it
  const list = make('div', 'found');
  const missed = make('p', 'dim');
  let looks = 30;  // episodes that are searched one by one without a press on a button
  const all = button('', 'Download all', async () => {
    all.disabled = await schedule(title,
        gapsOf(title).flatMap(({season, episodes}) => episodes.map(number => [season, number])));
    if (all.disabled) [all, ...list.querySelectorAll('button')].forEach(added);
  });
  const name = inside
    ? [make('h2', '', 'Holes in the cheese')]
    : [cover('mini', title, files), make('div', 'grow', make('h2', '', title), missed)];
  const card = make('section', 'card results show', make('div', 'top', ...name, all), list);

  /** Finds the downloads of one season. What it shows stays until there is something newer. */
  const find = async (each, wanted) => {
    if (!card.isConnected) return void (each.when = 0);  // the user has left: no need to search
    if (!each.lines) each.box.replaceChildren(
        line(seasonName(each.gap), make('p', 'dim', 'Searching…')));
    const {now} = each;
    try {
      const lines = await send('missing', {title, season: each.gap.season, looks: wanted});
      // an episode arrived meanwhile, and the next search is in line already
      if (each.now !== now) return;
      each.lines = lines;
      each.when = Date.now();
      const more = lines.some(found => found.later) && looks > 0;
      each.box.replaceChildren(...draw(each, more));
      if (more) {
        looks -= 3;
        inLine(() => find(each, 3));
      }
    } catch (error) {
      if (each.now !== now) return;
      each.lines = null;
      each.box.replaceChildren(line(seasonName(each.gap), make('p', 'dim', error.message),
          button('', 'Try again', () => start(each))));
    }
    const known = [...seasons.values()].flatMap(({lines}) => lines || [null]);
    if (known.every(found => found?.coming)) added(all);
    else Object.assign(all, {disabled: false, textContent: 'Download all'});
  };

  const start = each => {
    each.when = Date.now();
    if (!each.lines) each.box.replaceChildren(
        line(seasonName(each.gap), make('p', 'dim', 'Next in line')));
    inLine(() => find(each, 0));
  };

  /**
   * The lines of a season. Episodes that were not found, and those that were not looked for yet,
   * share a line.
   */
  const draw = ({lines, gap}, more) => {
    const together = wanted => {
      const same = lines.filter(wanted);
      return same.length ? [{...same[0], season: gap.season,
          episodes: same.flatMap(({episodes}) => episodes),
          silent: [...new Set(same.flatMap(({silent}) => silent || []))]}] : [];
    };
    const lost = coming => together(found => !found.version && !found.later
        && found.coming === coming).map(found => offer(title, found));
    const shown = [...lines.filter(found => found.version).map(found => offer(title, found)),
        ...lost(true), ...lost(false)];
    const [later] = together(found => found.later);
    if (!later) return shown;
    if (more) return [...shown, line(seasonName(later), make('p', 'dim', 'Searching…'))];
    const go = button('', 'Search', () => {
      looks = 10;
      go.disabled = true;
      inLine(() => find(seasons.get(gap.season), 3));
    });
    return [...shown, line(seasonName(later), make('p', 'dim', 'Not searched yet'), go)];
  };

  const update = gaps => {
    missed.textContent = `${count(missingIn({title}), 'episode')} missing`;
    if (!hasSources()) {
      return list.replaceChildren(...gaps.map(gap =>
          line(seasonName(gap), make('p', 'dim', 'Choose your sources to find it'),
          button('main', 'Choose', () => chooseSources()))));
    }
    const wanted = new Set(gaps.map(({season}) => season));
    for (const season of [...seasons.keys()]) if (!wanted.has(season)) seasons.delete(season);
    for (const gap of gaps) {
      const now = JSON.stringify(gap);
      const each = seasons.get(gap.season)
          || {box: make('div', 'found'), lines: null, when: 0, now: ''};
      seasons.set(gap.season, each);
      const old = !card.isConnected && Date.now() - each.when > FRESH;
      if (each.now === now && !old) continue;
      Object.assign(each, {gap, now});
      start(each);
    }
    const boxes = gaps.map(({season}) => seasons.get(season).box);
    if (boxes.length !== list.children.length
        || boxes.some((box, i) => box !== list.children[i])) list.replaceChildren(...boxes);
  };
  return {card, update};
}

const added = press => Object.assign(press, {disabled: true, textContent: 'Added'});

const seasonName = ({season, episodes, whole}) =>
  whole ? `Season ${season}`
        : `Season ${season}, Episode${episodes.length > 1 ? 's' : ''} ${ranges(episodes)}`;

const line = (name, text, ...buttons) => make(
  'div', 'result', make('div', 'grow', make('b', '', name), text), make('div', 'pair', ...buttons)
);

function offer(title, found) {
  const {version, coming, season, episodes, silent = []} = found;
  if (!version) {
    const wait = button('', 'Schedule', async () => {
      wait.disabled = await schedule(title, episodes.map(number => [season, number]));
      if (wait.disabled) added(wait);
    });
    if (coming) added(wait);
    return line(
      seasonName(found),
      make(
        'p', 'dim',
        ['Not found yet', silent.length && `${silent.join(', ')} did not come to the phone`]
          .filter(Boolean)
          .join('. ')
      ),
      wait
    );
  }
  const press = get(version);
  if (coming) added(press);
  return line(
    seasonName(found),
    make(
      'p', 'dim',
      [version.quality, readable(version.size), version.source].filter(Boolean).join(', ')
    ),
    press
  );
}
