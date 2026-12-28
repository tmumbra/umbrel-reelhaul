// What a search found: one tile for each movie or show. Its other versions, seasons and episodes
// open in a window.
import {send} from './api.js';
import {button, byId, count, make, readable} from './dom.js';
import {ask, attempt} from './notice.js';
import {cover} from './pictures.js';
import {askSchedule} from './schedule.js';
import {trailerLink} from './shelf.js';
import {openShow} from './showpage.js';
import {here, store} from './store.js';
import {turnOn} from './turnon.js';

const added = new Set();  // versions that were downloaded, so their buttons keep saying it

/**
 * The results of one search. `show` is called again when another source answers: what is there
 * stays in its place, and new titles follow. A show opens its own page; `back` brings the results
 * back from there.
 */
export function resultsCard(query, back = () => {}) {
  const total = make('span', 'dim');
  const tiles = make('div', 'tiles');
  const said = make('p', 'dim');
  const later = make('div', 'later');
  const known = new Map();  // title -> {now, tile}
  const card = make(
    'section', 'card results',
    make('div', 'top', make('h2', '', 'Look what the cat dragged in'), total), tiles, said, later
  );
  const show = ({titles, silent, busy, resting = []}) => {
    const fresh = new Set();
    for (const title of titles) {
      const id = [title.kind, title.title, title.year].join('|');
      const now = JSON.stringify(title.parts);
      fresh.add(id);
      const old = known.get(id);
      if (old?.now === now) continue;
      const tile = titleTile(title, back);
      if (old) old.tile.replaceWith(tile);
      else tiles.append(tile);
      known.set(id, {now, tile});
    }
    for (const [id, {tile}] of known) {
      if (fresh.has(id)) continue;
      tile.remove();
      known.delete(id);
    }
    total.textContent = known.size ? count(known.size, 'title') : '';
    const texts = [!known.size && !busy.length
        && `Nothing found for “${query}”. Try fewer words, or check the spelling. We won’t tell`,
      busy.length && `Still digging in ${busy.join(', ')}`,
      silent.length && `${silent.join(', ')} did not come to the phone`,
      resting.length && `${resting.join(', ')} ${resting.length > 1 ? 'are' : 'is'} skipped `
        + `for half an hour, because ${resting.length > 1 ? 'they' : 'it'} did not answer twice`
    ].filter(Boolean);
    said.textContent = texts.join('. ');
    said.hidden = !texts.length;
    later.replaceChildren(make('p', 'dim', 'Not out yet? Reelhaul waits, so you don’t have to'),
      button('', 'Schedule', () => askSchedule(query, titles[0]?.kind === 'tv' ? 'tv' : 'movie')));
  };
  return {card, show};
}

/** Every tile has the same parts in the same places. */
function titleTile(title, back) {
  const {title: name, year, kind, parts} = title;
  const [{label, versions, have}] = parts;
  const single = parts.length === 1 && kind !== 'tv';
  const press = () => (kind === 'tv' ? openShow(title, back) : openTitle(title));
  const open = button('title', cover('poster', name, [], {kind, title: name, year}), press);
  open.title = name;
  open.append(
    make('b', '', name),
    make(
      'span', 'dim',
      (single ? [year, ...about(versions[0])]
              : [year, kind === 'tv' ? 'TV show' : `${parts.length} versions`])
        .filter(Boolean)
        .join(', ')
    ),
    make(
      'span', 'dim',
      single            ? have ? `On ${here()}` : label || count(versions.length, 'version')
                   : kind === 'tv' ? 'Binge responsibly'
                        : 'Same film, different outfits'
    )
  );
  return make(
    'div', 'tile', open,
    single ? get(versions[0], name)
           : button('', kind === 'tv' ? 'Pick seasons' : 'Pick a version', press)
  );
}

/** Everything that can be downloaded of one title. */
function openTitle({title, year, parts}) {
  const single = parts.length === 1;
  const lines = single ? parts[0].versions.map(version => versionLine(version, title))
                       : parts.map(part => partLine(part, title));
  ask(
    title,
    make(
      'p', 'dim',
      [
        year, single && parts[0].label,
        single ? count(lines.length, 'version') : `${parts.length} seasons and episodes`
      ].filter(Boolean)
        .join(', ')
    ),
    make('div', 'versions', ...lines),
    make('div', 'pair', trailerLink(title, year), button('', 'Close', () => byId('dialog').close()))
  );
}

const about =
  ({quality, size, filmed}) => [quality, readable(size), filmed && 'filmed in a cinema'];
const words = (name, details) =>
  make('div', 'grow', make('b', '', name), make('p', 'dim', details.filter(Boolean).join(', ')));

const versionLine = (version, name) => make(
  'div', 'result',
  words(about(version).filter(Boolean).join(', '), [`${version.seeds} sharing`, version.source]),
  make('div', 'pair', get(version, name))
);

/** A season or an episode. The best version comes first, and the others are one press away. */
function partLine({label, have, versions}, name) {
  const [best, ...others] = versions;
  const line = make('div', 'result', words(label, [...about(best), have && `on ${here()}`]));
  if (!others.length) {
    line.append(make('div', 'pair', get(best, name)));
    return line;
  }
  const inside = make('div', 'inside');
  inside.hidden = true;
  const opener = button('', 'More versions', () => {
    if (!inside.children.length) inside.append(
        ...others.map(version => versionLine(version, name)));
    inside.hidden = !inside.hidden;
    opener.textContent = inside.hidden ? 'More versions' : 'Fewer versions';
    opener.setAttribute('aria-expanded', !inside.hidden);
  });
  opener.setAttribute('aria-expanded', false);
  line.append(make('div', 'pair', opener, get(best, name)));
  return make('div', '', line, inside);
}

/** The button that downloads one version. */
export function get(version, name) {
  const show = text => Object.assign(press, {textContent: text, disabled: text !== 'Download'});
  const press = button('main', '', async () => {
    if (!store.status.home.on && !await turnOn()) return;
    show('Starting…');
    const worked = await attempt(() => send('search/download', {id: version.id}));
    if (worked) added.add(version.id);
    show(worked ? 'Added' : 'Download');
    if (worked) dispatchEvent(new CustomEvent('added', {detail: {text: `${name} is on its way`}}));
  });
  return show(added.has(version.id) ? 'Added' : 'Download');
}
