// What a search found: one line for each movie or show, with its other versions, seasons and episodes inside.
import {send} from './api.js';
import {button, count, make, readable} from './dom.js';
import {attempt, notice} from './notice.js';
import {cover} from './pictures.js';
import {askSchedule} from './schedule.js';
import {store} from './store.js';
import {turnOn} from './turnon.js';

export function resultsCard(query, {titles, silent}) {
  const lines = titles.length ? titles.map(titleLine) : [make('p', 'dim nothing', `Nothing found for “${query}”`)];
  return make('section', 'card results', make('div', 'top', make('h2', '', 'Results'), make('span', 'dim', titles.length ? count(titles.length, 'title') : '')),
    ...lines, later(query, titles[0]?.kind === 'tv' ? 'tv' : 'movie'), ...(silent.length ? [make('p', 'dim silent', `No answer from ${silent.join(', ')}`)] : []));
}

/** For what is not there yet. */
const later = (query, kind) => make('div', 'result later', make('div', 'grow', make('b', '', 'Not available yet?'), make('p', 'dim', 'Schedule it, and it downloads as soon as it is')),
  make('div', 'pair', button('', 'Schedule', () => askSchedule(query, kind))));

function titleLine({title, year, kind, parts}) {
  const picture = cover('mini', title, [], {kind, title, year});
  if (parts.length === 1) return offerLine([title, parts[0].label].filter(Boolean).join(', '), year, kind, parts[0], picture);
  const line = make('div', 'result', picture, words(title, [year, `${parts.length} seasons and episodes`]));
  const inside = make('div', 'inside');
  return openable(line, inside, 'Show all', () => parts.map(part => offerLine(part.label, '', kind, part)));
}

const words = (name, details) => make('div', 'grow', make('b', '', name), make('p', 'dim', details.filter(Boolean).join(', ')));

const about = ({quality, size, filmed}) => [quality, readable(size), filmed && 'filmed in a cinema'];

/** One thing that can be downloaded. The best version comes first, and the others are one press away. */
function offerLine(name, year, kind, {have, versions}, picture) {
  const [best, ...others] = versions;
  const line = make('div', 'result', ...(picture ? [picture] : []), words(name, [year, ...about(best), have && 'on this server']));
  if (!others.length) {
    line.append(make('div', 'pair', get(best)));
    return line;
  }
  return openable(line, make('div', 'inside'), 'Versions', () => others.map(version => {
    const row = make('div', 'result', words(about(version).filter(Boolean).join(', '), [`${version.seeds} sharing`, version.source]));
    row.append(make('div', 'pair', get(version)));
    return row;
  }), get(best));
}

/** A line with a button that opens what is inside it. */
function openable(line, inside, label, fill, ...more) {
  inside.hidden = true;
  const opener = button('', label, () => {
    if (!inside.children.length) inside.append(...fill());
    inside.hidden = !inside.hidden;
    opener.textContent = inside.hidden ? label : 'Hide';
    opener.setAttribute('aria-expanded', !inside.hidden);
  });
  opener.setAttribute('aria-expanded', false);
  line.append(make('div', 'pair', opener, ...more));
  return make('div', '', line, inside);
}

/** The button that downloads one version. */
export function get(version) {
  const press = button('main', 'Download', async () => {
    if (!store.status.home.on && !await turnOn()) return;
    press.disabled = true;
    press.textContent = 'Starting…';
    const worked = await attempt(() => send('search/download', {id: version.id}));
    press.disabled = worked;
    press.textContent = worked ? 'Added' : 'Download';
    if (worked) notice('Added to your downloads');
  });
  return press;
}
