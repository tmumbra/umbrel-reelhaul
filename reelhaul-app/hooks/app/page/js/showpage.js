// A show from a search: its seasons, what is out and what is coming, and each season's episodes in the chosen quality.
// A film that is not out yet: when it comes, and a schedule for that day.
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, checkbox, count, make, readable, segmented} from './dom.js';
import {attempt, notice} from './notice.js';
import {cover} from './pictures.js';
import {CLOUDS, here, store} from './store.js';
import {turnOn} from './turnon.js';

const QUALITIES = ['2160p', '1080p', '720p'];
const day = seconds => new Date(seconds * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'});
const month = seconds => new Date(seconds * 1000).toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
const listed = words => (words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words.at(-1) : words[0] || '');
const sameQuality = (version, quality) => (version.quality || '').toLowerCase() === quality.toLowerCase();

/** The versions of a search that belong to one season: the whole season, and its episodes one by one. */
function versionsOf(parts, season) {
  const whole = parts.filter(part => part.season === season && !part.episode && (!part.until || part.until === season)).flatMap(part => part.versions);
  const episodes = new Map();
  for (const part of parts.filter(part => part.season === season && part.episode)) episodes.set(part.episode, part.versions);
  return {whole, episodes};
}

const qualitiesIn = versions => QUALITIES.filter(quality => versions.some(version => sameQuality(version, quality)));

const label = (title, ...end) => make('div', 'label', make('h2', '', title), ...end);

/** The page of a show. `back` draws the results again. */
export async function openShow(found, back) {
  const place = byId('found');
  place.replaceChildren(make('section', 'card wait', make('b', '', found.title), make('p', 'dim', 'Looking up the seasons…')));
  let show;
  try {
    show = await send('show', {title: found.year ? `${found.title} ${found.year}` : found.title});
  } catch (error) {
    place.replaceChildren(backButton('Results', back), make('section', 'card wait', make('p', 'bad', error.message)));
    return;
  }
  drawShow(show, found, back);
}

function backButton(name, press) {
  const element = button('back with-icon', icon('back'), press);
  element.append(name);
  return element;
}

function drawShow(show, found, back) {
  const out = show.seasons.filter(season => season.out);
  const coming = show.seasons.find(season => !season.out && season.starts > Date.now() / 1000);
  const about = ['TV show', show.year && `since ${show.year}`].filter(Boolean).join(', ') + '. '
    + [`${count(out.length, 'season')} out`, coming && `Season ${coming.season} comes on ${day(coming.starts)}`,
      !coming && show.status === 'Ended' && 'The end. No more seasons'].filter(Boolean).join(', ');
  const follow = button('main', show.following ? 'Following' : 'Follow', async () => {
    if (await attempt(() => send('schedule', {title: show.title, kind: 'tv'}))) {
      Object.assign(follow, {textContent: 'Following', disabled: true});
      notice('Every new episode downloads by itself');
    }
  });
  follow.disabled = show.following || show.status === 'Ended';
  const rows = show.seasons.filter(season => season.out || season.starts > Date.now() / 1000).map(season => {
    const {whole, episodes} = versionsOf(found.parts, season.season);
    const qualities = qualitiesIn([...whole, ...[...episodes.values()].flat()]);
    if (!season.out) {
      const soon = button('', 'Schedule', () => attempt(async () => {
        await send('schedule', {title: show.title, kind: 'tv'});
        Object.assign(soon, {textContent: 'Scheduled', disabled: true});
      }));
      soon.disabled = show.following;
      if (show.following) soon.textContent = 'Scheduled';
      return make('div', 'row', make('span', 'badge', icon('calendar')), make('div', 'grow', make('b', '', `Season ${season.season}`),
        make('p', 'dim', season.starts ? `Not out yet. Comes on ${day(season.starts)}` : 'Not out yet')),
      make('div', 'end', make('span', 'pill-soon', 'Upcoming'), soon));
    }
    const complete = season.out === season.episodes.length;
    const text = [count(season.episodes.length, 'episode'), complete ? 'complete' : `${season.out} out since ${month(season.starts)}`].join(', ')
      + (qualities.length ? `. ${listed(qualities)}` : '. Nothing found yet');
    const have = season.have === season.episodes.length ? 'In your library' : season.have ? `${season.have} in your library` : '';
    const line = button('row season-row', make('span', 'badge', icon('tv')), () => drawSeason(show, season, found, () => drawShow(show, found, back)));
    line.append(make('div', 'grow', make('b', '', `Season ${season.season}`), make('p', 'dim', text)),
      make('div', 'end', ...(have ? [make('span', 'dim', have)] : []), make('span', 'chev', icon('next'))));
    return line;
  });
  byId('found').replaceChildren(backButton('Results', back),
    make('section', 'card hero', cover('poster', show.title, [], {kind: 'tv', title: show.title, year: show.year}),
      make('div', 'grow', make('h1', '', show.title), make('p', 'dim', about), make('div', 'actions', follow))),
    make('section', '', label('Seasons', make('span', 'dim', 'Choose a season to see its episodes')), make('div', 'card list', ...rows)));
}

function drawSeason(show, season, found, back) {
  const {whole, episodes} = versionsOf(found.parts, season.season);
  const offered = qualitiesIn([...whole, ...[...episodes.values()].flat()]);
  let quality = offered.includes(store.status.search.quality) ? store.status.search.quality : offered[0] || store.status.search.quality;
  const missing = season.episodes.filter(episode => episode.out && !episode.have);
  const picked = new Set(missing.map(episode => episode.episode));
  const about = make('p', 'dim');
  const go = button('main', '', () => download());
  const list = make('div', 'episodes');
  const versionFor = number => (episodes.get(number) || []).filter(version => sameQuality(version, quality)).sort((a, b) => b.seeds - a.seeds)[0];
  const packFor = () => whole.filter(version => sameQuality(version, quality)).sort((a, b) => b.seeds - a.seeds)[0];
  const draw = () => {
    const pack = packFor();
    const sizes = [...picked].map(number => versionFor(number)?.size || (pack ? pack.size / season.episodes.length : 0));
    const total = sizes.reduce((a, b) => a + b, 0);
    about.textContent = `${show.title}${show.year ? ', ' + show.year : ''}. ${count(season.episodes.length, 'episode')}`
      + (season.have ? `, ${season.have} in your library` : '')
      + (missing.length && season.have ? `. The other ${missing.length} are` : missing.length ? `. All of them are` : '. All of them are here')
      + (missing.length ? (total ? ` ${readable(total)} in ${quality}` : ` not found in ${quality} yet. Reelhaul keeps looking`) : '');
    go.textContent = picked.size ? `Download ${count(picked.size, 'episode')}` : 'Choose episodes';
    go.disabled = !picked.size;
    list.replaceChildren(...season.episodes.map(episode => {
      const version = versionFor(episode.episode);
      const share = !version && pack ? pack.size / season.episodes.length : 0;
      const detail = episode.have ? '' : !episode.out ? (episode.date ? `Comes on ${day(episode.date)}` : 'Not out yet')
        : version ? `${quality}, ${readable(version.size)}` : share ? `${quality}, about ${readable(share)}` : 'Not found yet';
      const box = checkbox(`Episode ${episode.episode}`, picked.has(episode.episode), on => {
        picked[on ? 'add' : 'delete'](episode.episode);
        draw();
      });
      box.disabled = !episode.out || episode.have;
      return make('label', 'episode', box, make('span', 'name', `Episode ${episode.episode}${episode.name ? ', ' + episode.name : ''}`),
        make('span', 'dim size', detail), make('span', 'have', episode.have ? 'In library' : ''));
    }));
  };
  const qualities = segmented('Quality', QUALITIES.map(each => [each, each]), quality, value => {
    quality = value;
    draw();
  });

  /** A whole season when most of it is wanted, else the episodes one by one. What is not found yet is scheduled. */
  async function download() {
    if (!store.status.home.on && !await turnOn()) return;
    go.disabled = true;
    const pack = packFor();
    const all = [...picked];
    const usePack = pack && all.length > 2 && all.length >= missing.length - 1;
    const single = usePack ? [] : all.map(number => [number, versionFor(number)]).filter(([, version]) => version);
    const later = usePack ? [] : all.filter(number => !versionFor(number));
    const worked = await attempt(async () => {
      if (usePack) await send('search/download', {id: pack.id});
      for (const [, version] of single) await send('search/download', {id: version.id});
      if (later.length) await send('schedule/episodes', {title: show.title, episodes: later.map(number => [season.season, number]), quality});
    });
    if (worked) {
      notice(later.length && !single.length && !usePack ? 'Scheduled. They download as soon as they are found'
        : later.length ? `Added to your downloads. ${count(later.length, 'episode')} follow when found` : 'Added to your downloads');
      picked.clear();
    }
    draw();
  }

  draw();
  const head = make('label', 'section-head', checkbox('All episodes', picked.size === missing.length && missing.length > 0, on => {
    picked.clear();
    if (on) missing.forEach(episode => picked.add(episode.episode));
    draw();
    head.querySelector('input').checked = on;
  }), make('h2', '', 'Episodes'), make('span', 'dim', 'Tick what you want'));
  byId('found').replaceChildren(backButton(show.title, back),
    make('section', 'card hero', cover('poster', show.title, [], {kind: 'tv', title: show.title, year: show.year}),
      make('div', 'grow', make('h1', '', `Season ${season.season}`), about, make('div', 'actions', qualities, go))),
    make('section', 'card', head, list));
}

/** A film that is not out yet: when it comes, and a schedule for that day. Empty when there is no such film. */
export async function comingFilm(query) {
  let film;
  try {
    film = await send('film', {title: query.replace(/\s+(19|20)\d\d$/, ''), year: (query.match(/\s((?:19|20)\d\d)$/) || [])[1] || ''});
  } catch {
    return null;
  }
  if (!film?.date || film.out) return null;
  let quality = store.status.search.quality;
  let to = 'here';
  const clouds = Object.entries(CLOUDS).filter(([service]) => store.status.services[service].set);
  const go = button('main', 'Schedule', () => attempt(async () => {
    await send('schedule', {title: film.title, kind: 'movie', year: film.year, quality, to});
    Object.assign(go, {textContent: 'Scheduled', disabled: true});
    notice(`Scheduled for ${day(film.date)}`);
  }));
  const place = here() === 'this Mac' ? 'This Mac' : 'This server';
  return make('section', 'card hero', cover('poster', film.title, [], {kind: 'movie', title: film.title, year: film.year}),
    make('div', 'grow', make('h1', '', film.title),
      make('p', 'dim', `Movie, ${film.year}. In cinemas on ${day(film.date)}. Reelhaul downloads it as soon as it is out`),
      make('div', 'actions', segmented('Quality', QUALITIES.map(each => [each, each]), quality, value => (quality = value)),
        ...(clouds.length ? [segmented('Save to', [['here', place], ...clouds], to, value => (to = value))] : []), go)));
}
