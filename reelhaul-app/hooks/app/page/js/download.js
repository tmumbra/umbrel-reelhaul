// The page that finds a title or takes a magnet link, and shows what is on its way.
import {mention, send} from './api.js';
import {icon} from './art.js';
import {arrivedCard} from './arrived.js';
import {button, byId, make, segmented} from './dom.js';
import {busyText, downloadsCard} from './downloads.js';
import {attempt, notice} from './notice.js';
import {resultsCard} from './results.js';
import {comingFilm} from './showpage.js';
import {drawSchedule, scheduleCard} from './schedule.js';
import {cover} from './pictures.js';
import {chooseSources} from './sources.js';
import {KINDS, here, store} from './store.js';
import {travel} from './travel.js';

const isMagnet = text => /^magnet:\?/i.test(text.trim());
let asked = '';  // the link that is being read, or the title that is being searched
// the last search and its results, so they are still there after a look at another page
let last = null;

export function showDownload() {
  const field = make('input', 'field');
  field.type = 'search';
  field.id = 'get';
  field.placeholder = 'Search or paste a link';
  field.setAttribute('aria-label', field.placeholder);
  field.enterKeyHint = 'search';
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.oninput = () => read(field.value);
  // the search is ready when the title is typed
  field.onfocus = () => mention('search/wake');
  // Return searches
  const form = make('form', 'finder', make('label', 'find', icon('search'), field));
  form.onsubmit = event => {
    event.preventDefault();
    search(field.value.trim());
  };
  const found = make('div');
  found.id = 'found';
  const said = make('p', 'dim', busyText(store.status) || `Everything is saved on ${here()}`);
  said.id = 'busy';
  byId('content').replaceChildren(
    make('div', 'head', make('h1', '', 'Downloads'), said), form, found, downloadsCard(true),
    scheduleCard(), arrivedCard()
  );
  drawSchedule(store.status);
  if (last && !last.done) {
    field.value = last.query;
    found.append(last.card);
  }
  // a phone would open its keyboard
  if (matchMedia('(min-width: 721px)').matches) field.focus({preventScroll: true});
}

/**
 * Something was added: the search makes room, so the downloads are what the user sees. One press
 * brings the results back.
 */
addEventListener('added', ({detail: {text, more}}) => {
  if (byId('dialog').open) byId('dialog').close();
  const found = byId('found');
  if (!found) return;
  const again = (name, press) => button('', name, () => {
    if (last) last.done = false;
    byId('get').value = last?.query || '';
    press();
  });
  if (last) last.done = true;
  byId('get').value = '';
  found.replaceChildren(make('section', 'added', icon('check'), make('p', 'grow', text),
      ...(more ? [again(...more)] : []),
    ...(last ? [again('Back to results', () => found.replaceChildren(last.card))] : [])));
  scrollTo({top: 0, behavior: 'smooth'});
});

async function read(text) {
  const link = text.trim();
  asked = link;
  if (!isMagnet(link)) {
    if (!link) last = null;
    if (!link || byId('found').querySelector('.offer, .wait')) byId('found').replaceChildren();
    return;
  }
  try {
    const what = await send('preview', {url: link});
    if (asked === link && byId('found')) offer(link, what);
  } catch (error) {
    byId('found')?.replaceChildren(make('p', 'bad said', error.message));
  }
}

/** Searches from another page. */
export function searchOnline(query) {
  travel('#download');
  setTimeout(() => {
    byId('get').value = query;
    search(query);
  });
}

async function search(query) {
  if (!query || isMagnet(query)) return;
  const {sources} = store.status.search;
  if (!Object.keys(sources).length) {
    const choose = button('main', 'Choose sources', () => chooseSources(() => search(query)));
    byId('found').replaceChildren(
      make('section', 'card wait', make('b', '', 'Where should Reelhaul search?'), choose)
    );
    return;
  }
  asked = query;
  last = null;
  let result, draw;
  const said = make('p', 'dim', `Searching ${Object.values(sources).join(', ')}`);
  byId('found').replaceChildren(make('section', 'card wait', make('b', '', query), said));
  const patience = setTimeout(
    () =>
      (said.textContent = 'Still searching. The first one is always slow, like the first pancake'),
    8000
  );
  try {
    const coming = comingFilm(query);  // a film that is not out yet comes first, with its date
    result = await send('search', {query});
    if (asked !== query) return;
    const page = make('div', 'found-page');
    const {card, show} = resultsCard(query, () => byId('found')?.replaceChildren(page));
    draw = show;
    show(result);
    page.append(card);
    last = {query, card: page};
    byId('found')?.replaceChildren(page);
    coming.then(hero => hero && last?.card === page && page.prepend(hero));
    while (result.busy.length) {
      result = await send('search', {id: result.id, known: result.known});
      if (last?.card !== page) return;  // the user searched something else
      show(result);
    }
  } catch (error) {
    // what was found stays, and nobody keeps digging
    if (result?.busy.length && draw)
      draw({...result, busy: [], silent: [...result.silent, ...result.busy]});
    else if (asked === query && !last)
      byId('found')?.replaceChildren(make('section', 'card wait', make('p', 'bad', error.message)));
  } finally {
    clearTimeout(patience);
  }
}

function offer(link, {title, details, kind: guess}) {
  let kind = guess;
  const saves = make('p', 'dim');
  const picture = cover('mini', title || 'Download', [], {kind: guess, title});
  const draw = () => {
    const place = [store.status.root, store.status.folders[kind]].filter(Boolean);
    saves.textContent = `Saves to ${place.join(' / ')}`;
  };
  const off = !store.status.home.on;
  const go = button('main', off ? 'Turn on and download' : 'Download', async () => {
    go.disabled = true;
    const worked = await attempt(async () => {
      if (off) await send('home', {on: true});
      await send('add', {url: link, source: 'local', kind: kind === guess ? '' : kind});
    });
    go.disabled = false;
    if (!worked) return;
    byId('get').value = '';
    byId('found').replaceChildren();
    byId('get').focus();
  });
  const choice = segmented('Type', Object.entries(KINDS).map(([value, {one}]) => [value, one]),
      kind, value => {
    kind = value;
    draw();
  });
  draw();
  choice.hidden = true;
  const change = button('', 'Change', () => {
    choice.hidden = false;
    change.remove();
  });
  byId('found').replaceChildren(make(
    'section', 'card offer', picture,
    make(
      'div', 'grow', make('b', '', title), ...(details ? [make('p', 'dim', details)] : []), saves
    ),
    change, choice, go
  ));
}

/**
 * Shows a magnet link that comes from another page or from the Mac. The user still presses
 * Download.
 */
export function openMagnet(text) {
  if (!isMagnet(text)) return;
  if (byId('dialog').open) byId('dialog').close();
  travel('#download');
  setTimeout(() => {
    byId('get').value = text.trim();
    read(text);
  });
}

/** A magnet link can be pasted on any page. */
export function startPaste() {
  document.addEventListener('paste', event => {
    const text = event.clipboardData.getData('text');
    if (event.target.closest?.('input, textarea') || !isMagnet(text)) return;
    event.preventDefault();
    if (byId('dialog').open) return notice('One thing at a time. Close this window first');
    openMagnet(text);
  });
}

/** Keeps the line under the title up to date. */
export function refreshDownload() {
  const said = byId('busy');
  if (said) said.textContent = busyText(store.status) || `Everything is saved on ${here()}`;
}
