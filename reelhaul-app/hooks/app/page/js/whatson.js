// "Anything good on?": what is new, what everybody is watching, and one button to bring it home.
// The poster is the progress: pale at first, and painted from the bottom up.
import {send} from './api.js';
import {button, byId, make, readable, segmented} from './dom.js';
import {openMagnet, searchOnline} from './download.js';
import {followButton} from './journey.js';
import {attempt, notice} from './notice.js';
import {QUALITIES} from './quality.js';
import {scene} from './scenes.js';
import {connectPosters} from './settings.js';
import {chooseSources} from './sources.js';
import {here, store} from './store.js';
import {turnOn} from './turnon.js';

const ROWS = [
  ['new', 'Fresh out of the cinema'], ['services', 'What the neighbours are paying for'],
  ['everybody', 'What everybody’s watching'], ['good', 'Really good, says everybody'],
  ['tonight', 'New episodes tonight'], ['old', 'Older than your sofa, still good']
];
const plain = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const same = (one, other) => one.kind === other.kind && plain(one.title) === plain(other.title)
  && (one.kind === 'tv' || !one.year || !other.year || Math.abs(one.year - other.year) < 2);
let known = null, kind = 'all', channel = '', opened = null, views = new Set(), typed = '',
    asked = 0;
const way = () =>
  (store.status.through && localStorage.getItem('way') === 'cloud' ? 'cloud' : 'home');

// ---------- how far it is ----------
/** Where a film is: {part, text}, or nothing when it is not on its way. */
function progressOf(film) {
  const {home, errands = [], arrived} = store.status,
                             share = each => (each.total ? each.done / each.total : 0);
  const errand = errands.find(each => same(film, each));
  if (errand?.state === 'error') return {text: errand.text, bad: true};
  if (['sent', 'fetching'].includes(errand?.state))
    return {part: .45 * share(errand), text: 'Offcloud is fetching it'};
  if (errand?.state === 'home')
    return share(errand) < 1 ? {part: .45 + .55 * share(errand), text: 'Bringing it home'}
                             : {part: 1, text: 'Checking it, then deleting it from Offcloud'};
  const item = home.items.find(each => each.state !== 'done' && same(film, each));
  if (item?.state === 'error') return {text: item.error, bad: true};
  if (item)
    return {
      part: share(item),
      text: item.state === 'paused' ? 'Paused'
        : item.quiet                ? 'Nobody is sharing it right now. Another one is looked for'
        : item.total                ? 'Downloading to your disk'
                                    : 'Looking for somebody who has it'
    };
  const there = arrived.find(each => same(film, each));
  if (there?.state === 'checking') return {part: 1, text: 'Checking it for scratches'};
  if (there?.state === 'bad') return {text: there.text, bad: true};
  if (there || errand?.state === 'done')
    return {done: true, text: errand?.text || 'It is home. Popcorn?'};
  return null;
}

const watch = (element, draw) => {
  views.add({element, draw});
  draw();
  return element;
};

export function refreshWhatson() {
  for (const view of views) view.element.isConnected ? view.draw() : views.delete(view);
}

// ---------- pieces ----------
/** The first picture that answers. If none does, the drawing stays. */
function picture(film, what) {
  const image = make('img'), addresses = [
    ...(film.id ? ['api/whatson/picture?' + new URLSearchParams({id: film.id, what})] : []),
    ...(
      what === 'poster'
        ? ['api/poster?'
           + new URLSearchParams({kind: film.kind, title: film.title, year: film.year || ''})]
        : []
    )
  ];
  image.alt = '';
  image.loading = 'lazy';
  image.onerror = () => (addresses.length ? (image.src = addresses.shift()) : image.remove());
  image.onerror();
  return image;
}

function painted(holder, film, what = 'poster') {
  const [w, h] = what === 'poster' ? [600, 900] : [1600, 600],
            pale = make('div', 'pale-one', scene(film.title, w, h), picture(film, what)),
            full = make('div', 'full-one', scene(film.title, w, h), picture(film, what)),
            edge = make('div', 'paint-edge');
  holder.append(pale, full, edge);
  return watch(holder, () => {
    const going = progressOf(film), part = going?.part ?? 1;
    pale.classList.toggle('waits', part < 1);
    full.style.clipPath = `inset(${100 - part * 100}% 0 0 0)`;
    edge.style.top = `${100 - part * 100}%`;
    edge.hidden = part <= 0 || part >= 1;
  });
}

function tile(film, number) {
  const art = painted(make('div', 'wo-art'), film), got = make('span', 'got-it', 'Got it');
  if (number) art.append(make('i', 'rank', String(number)));
  art.append(got);
  const press = button('wo-tile', art, () => openFilm(film));
  press.append(make('b', '', film.title), make('span', 'dim', film.about || film.year || ''));
  return watch(press, () => (got.hidden = !(film.have || progressOf(film)?.done)));
}

const row = (name, films, ...end) => {
  const line = make('div', 'row-of-posters', ...films.map(film => tile(film)));
  return films.length ? [make('section', 'wo-row',
      make('div', 'wo-head', make('h2', '', name), ...end), line)] : [];
};

/**
 * One button. It becomes the news about the film, in the same place. `choose` gives the version
 * when there is a list.
 */
function bring(film, choose) {
  const news = make('p', 'wo-news'),
        again = () => (film.have && film.kind === 'movie' ? 'Fetch it again' : 'Bring it home');
  news.setAttribute('aria-live', 'polite');
  let busy = '';
  const go = button('main', '', async () => {
    if (!Object.keys(store.status.search.sources).length) return chooseSources(() => go.click());
    if (way() === 'home' && !store.status.home.on && !await turnOn()) return;
    busy = 'Looking for the best one';
    draw();
    await attempt(async () => {
      const version = choose ? choose() : (await versionsOf(film))?.best;
      if (!version) return void (busy = '', openFilm(film));
      await send('search/download', {id: version.id, way: way()});
    });
    busy = '';
    draw();
  });
  const box = make('div', 'wo-bring', go, news);
  const draw = () => {
    const going = busy ? {text: busy} : progressOf(film);
    go.textContent = going?.bad ? 'Try another one' : again();
    // of a show there is always another season to fetch
    const more = choose && film.kind === 'tv' && !busy;
    go.hidden = Boolean(going) && !going.bad && !more;
    box.parentElement?.classList.toggle('going', go.hidden);
    news.hidden = !going;
    news.className = 'wo-news' + (going?.bad ? ' bad' : '');
    if (going && news.textContent !== going.text) news.textContent = going.text;
  };
  return watch(box, draw);
}

function big(film, kick) {
  const told = make(
    'div', 'wo-told', make('p', 'kick', kick), button('wo-name', film.title, () => openFilm(film)),
    make(
      'p', 'wo-facts',
      short(film.story) ||
        [film.year, film.kind === 'tv' ? 'TV show' : 'Movie'].filter(Boolean).join('  ·  ')
    ),
    bring(film)
  );
  const box = painted(make('section', 'wo-hero'), film, film.wide ? 'wide' : 'poster');
  box.append(told);
  return box;
}

const short = (text, most = 170) =>
  (!text || text.length <= most ? text : text.slice(0, most).replace(/\s+\S*$/, '') + '…');

// ---------- the catalogue ----------
export async function showWhatson() {
  views = new Set();
  opened = null;
  const field = Object.assign(make('input', 'field'), {
    type: 'search',
    placeholder: 'Search or paste a link',
    autocomplete: 'off',
    spellcheck: false,
    value: typed
  });
  field.setAttribute('aria-label', field.placeholder);
  const list = make('div'), kinds = segmented('What',
      [['all', 'Everything'], ['movie', 'Movies'], ['tv', 'TV shows']], kind, value => {
    kind = value;
    fill(list);
  });
  let soon = 0;
  field.oninput = () => {
    typed = field.value.trim();
    clearTimeout(soon);
    if (/^magnet:/i.test(typed)) return typed = '', openMagnet(field.value);
    soon = setTimeout(() => (typed ? find(list, typed) : fill(list)), typed ? 350 : 0);
  };
  byId('content').replaceChildren(make(
    'div', 'whatson',
    make(
      'div', 'head', make('h1', '', 'Anything good on?'),
      make('p', 'dim', 'You choose. Reelhaul carries')
    ),
    make('div', 'wo-tools', field, kinds), list
  ));
  if (typed) return find(list, typed);
  if (known)
    fill(list);
  else
    list.replaceChildren(make('p', 'dim', 'Reading tonight’s paper'));
  try {
    known = await send('whatson');
  } catch (error) {
    if (!known) return list.replaceChildren(make('p', 'bad', error.message));
  }
  if (list.isConnected && !typed) fill(list);
}

function fill(list) {
  if (!known) return;
  asked++;
  const fits = films => films.filter(film => kind === 'all' || film.kind === kind),
        {rows, services, pick} = known, names = Object.keys(services);
  const parts = ROWS.flatMap(([id, name]) => {
    if (id !== 'services') return row(name, fits(rows[id] || []));
    if (!names.length) return [];
    channel = names.includes(channel) ? channel : names[0];
    const line = make('div', 'row-of-posters'),
        draw = () => line.replaceChildren(...fits(services[channel])
        .map((film, i) => tile(film, i + 1)));
    draw();
    return [make('section', 'wo-row', make('div', 'wo-head', make('h2', '', name),
        segmented('Service', names.map(each => [each, each]), channel,
        value => (channel = value, draw()))), line)];
  });
  const invite = known.key ? [] : [
    make(
      'section', 'card wo-invite',
      make(
        'div', 'grow', make('b', '', 'This is only the front page'),
        make(
          'p', 'dim',
          'With a free key you get the whole paper: what is new, what is good, and what is popular on Netflix, HBO Max, Prime Video and Apple TV'
        )
      ),
      button('main', 'Get the free key', () => connectPosters(() => (known = null, showWhatson())))
    )
  ];
  const credit = known.key
    ? [make(
        'p', 'dim wo-credit',
        'This product uses the TMDB API but is not endorsed or certified by TMDB. What is on which service comes from JustWatch. Tonight’s episodes come from TVmaze.'
      )]
    : [make('p', 'dim wo-credit', 'From Wikipedia and TVmaze')];
  list.replaceChildren(
    ...(pick && kind !== 'tv' ? [big(pick, 'Tonight’s pick')] : []), ...invite,
    ...(parts.length ? parts : [make('p', 'dim', 'Nothing in the paper today. It happens')]),
    ...credit
  );
}

/**
 * The large one is most likely the one that was meant. Films that nobody lists are looked for in
 * the sources.
 */
async function find(list, words) {
  const number = ++asked;
  let films = [];
  try {
    films = await send('whatson/named', {text: words});
    if (number !== asked) return;
    if (!films.length) {
      if (!Object.keys(store.status.search.sources).length)
        return list.replaceChildren(
          make('p', 'dim', 'Choose where Reelhaul may look, and it looks'),
          button('main', 'Choose sources', () => chooseSources(() => find(list, words)))
        );
      list.replaceChildren(make('p', 'dim', `Asking around for “${words}”`));
      await lookFor(words, titles => {
        if (number !== asked || !titles.length) return number !== asked;
        films = titles.filter(({kind: one}) => ['movie', 'tv'].includes(one))
            .map(title => ({kind: title.kind, title: title.title, year: title.year,
            about: title.year, story: '', found: title}));
        return films.length > 2;
      });
    }
  } catch (error) {
    return number === asked && list.replaceChildren(make('p', 'bad', error.message));
  }
  if (number !== asked) return;
  const [best, ...others] = films.filter(film => kind === 'all' || film.kind === kind);
  list.replaceChildren(
    ...(
      best ? [big(best, 'Is it this one?'), ...row('Or one of these', others.slice(0, 7))]
           : [make('p', 'dim', 'Nothing by that name. Try fewer words. We won’t tell')]
    ),
    make('p', 'dim wo-credit', make('span', '', 'Music, books or something odd? '))
  );
  list.lastChild.append(button('wo-link', 'Look for everything', () => searchOnline(words)));
}

// ---------- the versions ----------
/** Asks the sources, and gives every answer to `look` until it says that it is enough. */
async function lookFor(words, look) {
  let result = await send('search', {query: words});
  while (!look(result.titles) && result.busy.length)
    result = await send('search', {id: result.id, known: result.known});
  return result;
}

const partsOf = (film, titles) => titles.find(title => same(film, title))?.parts || [];
/** What there is of a film: {parts, best}. It is asked only when somebody wants the film. */
async function versionsOf(film, look = () => {}) {
  if (film.found)
    return look(film.found.parts, false),
           {parts: film.found.parts, best: bestOf(film.found.parts[0])};
  const words = film.title + (film.kind === 'movie' && film.year ? ' ' + film.year : ''),
        result = await lookFor(words, titles => look(partsOf(film, titles), true));
  const parts = partsOf(film, result.titles);
  look(parts, false);
  return parts.length ? {parts, best: bestOf(parts[0])} : null;
}

const bestOf = part => part && (part.versions.find(({id}) => id === part.best) || part.versions[0]);
const timeOf = ({minutes}) =>
  (!minutes         ? ''
     : minutes < 90 ? `home in about ${minutes} min`
                    : `home in about ${Math.round(minutes / 60)} hours`);

/** One version for each sharpness: the one that is home first. */
function perQuality(part) {
  const best = bestOf(part), found = new Map([[best.quality, best]]);
  for (const version of [...part.versions].sort(
         (a, b) => b.fits - a.fits || (a.minutes || 1e9) - (b.minutes || 1e9) || b.seeds - a.seeds
       ))
    if (!found.has(version.quality)) found.set(version.quality, version);
  return QUALITIES.filter(quality => found.has(quality)).map(quality => found.get(quality));
}

/** What fits the speed of this house. The others are one press away. */
function chooser(part, chosen) {
  const box = make('div', 'wo-best'), best = bestOf(part), all = perQuality(part);
  let now = best, open = false;
  const line = version => {
    const higher = QUALITIES.indexOf(version.quality) < QUALITIES.indexOf(best.quality);
    return make('div', 'wo-words', make('b', '', version.quality),
        make('span', 'dim', [readable(version.size), timeOf(version)].filter(Boolean)
        .join('  ·  ')),
      ...(!version.fits ? [make('em', 'bad', 'Does not fit on the disk')] : version === best
          ? [make('em', '', best.minutes ? 'Best for your speed' : 'The best one to take')]
          : higher ? [make('em', 'late', 'Worth the wait')] : []));
  };
  const draw = () => {
    box.classList.toggle('open', open);
    box.replaceChildren(...(open ? all.map(version => {
      const pick = button('wo-pick', line(version), () => {
        now = version;
        open = false;
        chosen(now);
        draw();
      });
      pick.setAttribute('aria-pressed', version === now);
      return pick;
    }) : [line(now), ...(all.length > 1
        ? [button('wo-link', 'Change', () => (open = true, draw()))] : [])]));
  };
  chosen(now);
  draw();
  return box;
}

function ways() {
  const all = {
    home: ['Straight home', `Downloads directly to ${here()}`],
    cloud: ['Through Offcloud', 'Offcloud fetches it, then it is deleted there']
  };
  if (!store.status.through) return [];
  const box = make('div', 'wo-ways', ...Object.entries(all).map(([id, [name, text]]) => {
    const press = button('wo-pick', make('b', '', name), () => {
      localStorage.setItem('way', id);
      mark();
    });
    press.append(make('span', 'dim', text));
    press.dataset.way = id;
    return press;
  }));
  const mark = () => [...box.children].forEach(
    each => each.setAttribute('aria-pressed', each.dataset.way === way())
  );
  mark();
  return [box];
}

// ---------- the page of one film ----------
async function openFilm(film) {
  views = new Set();
  opened = film;
  asked++;
  const back = button('wo-back', '‹ Back to What’s on', showWhatson),
        facts = make(
          'p', 'wo-facts dim',
          [film.year, film.kind === 'tv' && 'TV show'].filter(Boolean).join('  ·  ')
        ),
        story = make('p', 'wo-story', film.story || ''),
        how = make('div', 'card wo-how', make('p', 'dim', 'Asking around')), under = make('div');
  const no = button('wo-link', 'Not for me', async () => {
    if (!await attempt(() => send('whatson/never', {id: film.id, on: true}))) return;
    known = null;
    await showWhatson();
    notice(`${film.title} is gone. We never speak of it again`);
  });
  byId('content').replaceChildren(make(
    'div', 'whatson', back,
    make(
      'div', 'wo-film', painted(make('div', 'wo-art'), film),
      make(
        'div', '', make('h1', '', film.title), facts, story, how,
        ...(film.id && !film.have ? [no] : [])
      )
    ),
    under
  ));
  scrollTo(0, 0);
  const still = () => opened === film && how.isConnected;
  if (film.id)
    send('whatson/about', {id: film.id}).then(more => {
    if (!still()) return;
    const long = more.minutes ? [more.minutes >= 60 && `${Math.floor(more.minutes / 60)} h`,
        more.minutes % 60 && `${more.minutes % 60} min`].filter(Boolean).join(' ') : '';
    facts.textContent = [film.year, film.kind === 'tv' && 'TV show', long, more.genres.join(', '),
        more.rating && `${more.rating} out of 10`].filter(Boolean).join('  ·  ');
    story.textContent = more.story;
    under.replaceChildren(...row('Also worth the popcorn', more.like));
  }).catch(() => {});
  if (!Object.keys(store.status.search.sources).length)
    return how.replaceChildren(
      make('p', 'dim', 'Choose where Reelhaul may look, and it looks'),
      button('main', 'Choose sources', () => chooseSources(() => openFilm(film)))
    );
  let shown = '', picked = null, chosen = null;
  const draw = parts => {
    const now = parts.map(part => [part.label, part.best, part.versions.length]).join();
    if (!parts.length || shown === now) return;
    shown = now;
    const holder = make('div'), use = part => {
      picked = part.label;
      holder.replaceChildren(chooser(part, version => (chosen = version)));
    };
    const start = parts.find(part => part.label === picked) || parts[0];
    use(start);
    const list = film.kind === 'tv' && parts.length > 1
        ? [select('Which part', parts.slice(0, 60)
        .map(part => [part.label, part.label + (part.have ? ', got it' : '')]), start.label,
        label => use(parts.find(part => part.label === label)))] : [];
    how.replaceChildren(...list, holder, ...ways(), bring(film, () => chosen),
        ...(film.kind === 'tv' ? [make('div', 'wo-follow',
        make('span', 'dim', 'Only the new episodes, from now on'), followButton(film.title))]
        : []));
  };
  try {
    const found = await versionsOf(film, parts => (still() && draw(parts), !still()));
    if (still() && !found)
      how.replaceChildren(make('b', '', 'Not out yet'),
          make('p', 'dim', 'Shall I keep an eye out? It comes home by itself, in a proper copy. Never one filmed in a cinema'),
          button('main', 'Keep an eye out', async event => {
      if (!store.status.home.on && !await turnOn()) return;
      if (await attempt(() => send('schedule',
          {title: film.title, kind: film.kind, year: film.year || '',
          quality: store.status.search.quality, ...way() === 'cloud'
          && {to: 'offcloud'}}))) how.replaceChildren(make('b', '', 'Next in line'),
          make('p', 'dim', 'Reelhaul looks every day, and calls when it is here'));
    }));
  } catch (error) {
    if (still())
      how.replaceChildren(
        make('p', 'bad', error.message), button('', 'Try again', () => openFilm(film))
      );
  }
}

function select(label, options, value, choose) {
  const element = make(
    'select', 'field',
    ...options.map(([id, name]) => Object.assign(make('option', '', name), {value: id}))
  );
  element.setAttribute('aria-label', label);
  element.value = value;
  element.onchange = () => choose(element.value);
  return element;
}
