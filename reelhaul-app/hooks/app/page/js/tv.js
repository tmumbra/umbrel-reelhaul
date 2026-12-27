// Reelhaul on another screen at home: a TV, tablet or phone. Only what can be watched, nothing
// else.
import {getFiles, send} from './api.js';
import {icon} from './art.js';
import {begin, focusOn, startArrows} from './arrows.js';
import {button, count, make, onEnd} from './dom.js';
import {mark} from './loom.js';
import {closePlayer, playAddress, showLive, showPlayer, soon} from './player.js';
import {remoteCard} from './remote.js';
import {byName, store} from './store.js';
import {findStreams, showStreams, streamRow} from './streams.js';
import {deal} from './scenes.js';
import {corner} from './seventies.js';
import {about, art, badge, behind, card, link, pic, poster, row, stage} from './theatre.js';
import {setTheme, showTheme, theme} from './theme.js';
import {closeWall, showWall} from './wall.js';

showTheme();

const byId = id => document.getElementById(id);
const byTitle = (a, b) => byName(a.title, b.title);
const byAge = (a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0);
// the specials come last
const order = (a, b) => (a.season || 1e4) - (b.season || 1e4) || a.episode - b.episode;
const AT_ONCE = 60;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = time => new Promise(done => setTimeout(done, time));

// ---------- what there is ----------
let movies = [], shows = [], others = [];  // `shows` are {title, files}

function sort() {
  const seen = new Set();  // one card per film, also when there are two copies of it
  movies = store.files.filter(file => file.kind === 'movie' && !file.extra)
             .sort(byTitle)
             .filter(({title, year}) => !seen.has(title + year) && seen.add(title + year));
  others = store.files.filter(file => file.kind === 'other').sort(byTitle);
  const found = new Map();
  for (const file of store.files.filter(each => each.kind === 'tv' && !each.extra))
    found.set(file.title, [...(found.get(file.title) || []), file]);
  shows = [...found]
            .map(([title, files]) => ({
                   title,
                   files: files.sort(order),
                   created: files.reduce((last, {created}) => (created > last ? created : last), '')
                 }))
            .sort(byTitle);
}

const long = minutes => (minutes >= 60
    ? [`${Math.floor(minutes / 60)} h`, Math.round(minutes % 60)
    && `${Math.round(minutes % 60)} min`].filter(Boolean).join(' ') : `${Math.round(minutes)} min`);
const left = ({minutes, part}) => `${Math.max(1, Math.round(minutes * (1 - part)))} min left`;
const facts =
  file => [file.year, file.minutes && long(file.minutes), file.seen && 'Watched'].filter(
                                                                                   Boolean
  ).join('  ·  ');
const isHalf = file => file.part > .01 && file.part < .92 && file.minutes;

const filmAddress = file => '#title/' + encodeURIComponent(file.key);
const showAddress = title => '#show/' + encodeURIComponent(title);
const marked = (element, file) =>
  (store.status.mac === false ? badge(element, isAway(file) ? 'cloud' : 'umbrel', whereIs(file))
                              : element);
const filmCard = film => marked(
  card(filmAddress(film), poster(film), film.title, facts(film), isHalf(film) ? film.part : 0), film
);
const showCard = ({title, files}) => marked(
  card(showAddress(title), poster(files[0]), title, count(files.length, 'episode')), files[0]
);
const otherCard = file => card(
  playAddress(file), pic(file.title, [art(file.key, 'wide')], true, 0), file.title, facts(file),
  isHalf(file) ? file.part : 0
);

/** A film or episode that was half watched, or the next episode. One press goes on. */
function goOnCard(half) {
  const file = store.files.find(each => each.key === half.key);
  const what = half.episode ? `Season ${half.season}, Episode ${half.episode}` : '';
  const rest = half.duration && Math.max(1, Math.round((half.duration - half.at) / 60));
  return marked(
    card(
      playAddress(file, true), poster(file), half.title,
      half.next ? `Next: ${what}` : what || (rest ? `${rest} min left` : ''),
      half.duration ? half.at / half.duration : 0, true
    ),
    file
  );
}

const press = (words, href, main = false) => {
  const element = link(main ? 'press main first' : 'press', href, ...(main ? [icon('play')] : []),
      words);
  return element;
};

// ---------- home ----------
const isAway = file => file.source === 'Put.io';
const whereIs = file =>
  (store.status.mac === false ? (isAway(file) ? 'On Put.io' : 'On your Umbrel')
                              : 'Straight from your Mac');
const pick = (title, list) =>
  list[[...title].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % list.length];
const kickOf = file =>
  (isHalf(file)           ? `${count(Math.max(1, Math.round(file.minutes * (1 - file.part))), 'minute')} to the truth`
     : file.kind === 'tv' ? 'Just one episode. Sure'
                          : 'Movie night');
const aboutFilm = file => ({
  kicker: kickOf(file),
  title: file.title,
  facts: facts(file),
  pictures: behind(file.key),
  key: file.key
});

/** The large scene follows the card under the pointer or the remote, a breath later. */
function follow(rows, big) {
  let soon = 0;
  const look = event => {
    const {show} = event.target.closest?.('.card-of') || {};
    if (!show || scrollY > innerHeight * .35) return;
    clearTimeout(soon);
    soon = setTimeout(() => big.isConnected && big.show(show), 160);
  };
  rows.addEventListener('focusin', look);
  if (matchMedia('(hover: hover)').matches) rows.addEventListener('pointerover', look);
}

const shown = (element, about) => Object.assign(element, {show: about});
const newestCard = film => shown(filmCard(film), onHome(film));

/** On the first page the big picture plays at once, or tells more. */
const onHome = file => ({
  ...aboutFilm(file),
  actions: [
    press(isHalf(file) ? `Go on, ${left(file)}` : 'Play', playAddress(file, isHalf(file)), true),
    ...(
      file.kind === 'movie'  ? [press('Tell me more', filmAddress(file))]
        : file.kind === 'tv' ? [press('All episodes', showAddress(file.title))]
                             : []
    )
  ]
});

const showOnHome = ({title, files}) => ({
  ...aboutFilm(files[0]),
  facts: count(files.length, 'episode'),
  actions: [press('Pick an episode', showAddress(title), true)]
});

function drawHome(found) {
  const halves = (store.status.continuing || [])
                   .filter(each => store.files.some(file => file.key === each.key))
                   .slice(0, 8);
  const fresh = [...movies].sort(byAge),
        first = halves[0] ? store.files.find(each => each.key === halves[0].key)
                          : fresh.find(({seen}) => !seen) || fresh[0] || shows[0]?.files[0];
  if (!first && !found) {
    return byId('content').replaceChildren(stage(
      {kicker: 'All quiet here', title: 'Nothing here yet', story: 'The popcorn can wait'}, true
    ));
  }
  const big =
    stage(first ? onHome(first) : {kicker: 'On air', title: found.live?.name || 'Streams'});
  const rows = make(
    'div', 'rows',
    row(
      'Where were we?',
      halves.map(
        half => shown(goOnCard(half), onHome(store.files.find(each => each.key === half.key)))
      ),
      '', 0, 1
    ),
    row('Fresh off the reel', fresh.slice(0, 16).map(newestCard), '#movies', movies.length, 2),
    row(
      'One more episode',
      [...shows].sort(byAge).slice(0, 8).map(show => shown(showCard(show), showOnHome(show))),
      '#shows', shows.length, 1
    ),
    found?.row || '',
    store.status.mac === false
      ? row('On Put.io', fresh.filter(isAway).slice(0, 8).map(newestCard), '', 0, 1)
      : '',
    row('Other media', others.slice(0, 8).map(otherCard), '#others', others.length),
    // a TV is for watching: nobody types a link with a remote
    ...(navigator.maxTouchPoints ? [sendCard()] : [])
  );
  follow(rows, big);
  byId('content').replaceChildren(make('div', 'home', big, rows));
}

/** Found something on the phone? Its magnet link goes to the Mac, which downloads it. */
function sendCard() {
  const where = store.status.mac === false ? 'the Umbrel' : 'the Mac';
  const field = make('input', 'field');
  Object.assign(
    field, {type: 'url', placeholder: 'Paste a magnet link', autocomplete: 'off', spellcheck: false}
  );
  field.setAttribute('aria-label', 'Magnet link');
  const said = make('p', 'dim', `Found something on your phone? Send it home, and ${where} downloads it`);
  const go = button('main', 'Send', async () => {
    go.disabled = true;
    try {
      await send('send', {url: field.value});
      field.value = '';
      said.textContent = `Sent. ${where.replace(/^t/, 'T')} is on it`;
    } catch (error) {
      said.textContent = error.message;
    }
    go.disabled = false;
  });
  return make(
    'section', 'row-of send-home', make('div', 'row-head', make('h2', '', 'Phone home')),
    make('div', 'finders', field, go), said
  );
}

// ---------- the other pages ----------
const head = (title, ...more) => make('div', 'page-head', make('h1', '', title), ...more);

let source = '';  // '' is everything, else only the films of the Umbrel or of Put.io

function drawGrid(title, list, draw, wide = false) {
  const both = store.status.mac === false && list.some(each => isAway(each.files?.[0] || each))
    && list.some(each => !isAway(each.files?.[0] || each));
  const page = make('div', 'page'), picks = make('div', 'pick');
  const fill = event => {
    const some = both && source ? list.filter(each =>
        isAway(each.files?.[0] || each) === (source === 'cloud')) : list,
        grid = make('div', 'grid' + (wide ? ' wide' : ''));
    if (event) grid.classList.add('fresh');
    page.replaceChildren(grid);
    const more = () => {
      const from = grid.children.length;
      grid.append(...some.slice(from, from + AT_ONCE).map(draw));
      onEnd(page, grid.children.length < some.length && more);
    };
    more();
    [...picks.children].forEach(each => each.setAttribute('aria-pressed', each.value === source));
  };
  if (both)
    picks.append(...[['', 'Everything'], ['umbrel', 'Umbrel'], ['cloud', 'Put.io']]
        .map(([value, name]) => {
    const element = button('press', name, () => {
      if (source === value) return;
      source = value;
      fill(true);
    });
    element.value = value;
    if (value) element.prepend(icon(value));
    return element;
  }));
  byId('content').replaceChildren(head(title, picks), page);
  if (!list.length)
    return page.replaceChildren(make('p', 'dim', 'Nothing here yet. The popcorn can wait'));
  fill();
}

function drawFilm(key) {
  const film = store.files.find(file => file.key === key);
  if (!film) return location.replace('#');
  soon(film.key, true);
  const big = stage({...aboutFilm(film),
    actions: isHalf(film) ? [press(`Go on, ${left(film)}`, playAddress(film, true), true),
        press('From the start', playAddress(film) + '/new')]
        : [press(film.seen ? 'Play again' : 'Play', playAddress(film), true)]}, true);
  const more = [...movies]
                 .filter(each => each.title !== film.title)
                 .sort((a, b) => a.seen - b.seen || byAge(a, b))
                 .slice(0, 8);
  byId('content').replaceChildren(
    big,
    make(
      'div', 'rows', row('More movies', film.kind === 'movie' ? more.map(filmCard) : [], '', 0, 1)
    )
  );
}

function drawShow(title) {
  const show = shows.find(each => each.title === title);
  if (!show) return location.replace('#');
  const {files} = show;
  const next = files.find(file => isHalf(file)) || files.find(file => !file.seen) || files[0];
  const seasons = [...new Set(files.map(({season}) => season))],
        all = files.every(({seen}) => seen);
  soon(next.key, true);
  const named = season => (season ? `Season ${season}` : 'Specials');
  const big = stage(
    {
      kicker: kickOf(next),
      title,
      key: files[0].key,
      facts: [
        files[0].year, count(seasons.filter(Boolean).length || 1, 'season'),
        count(files.length, 'episode')
      ].filter(Boolean)
               .join('  ·  '),
      pictures: behind(files[0].key),
      actions: [press(
        `${isHalf(next) ? 'Go on with' : all ? 'Play again:' : 'Play'} ${named(next.season)}, Episode ${next.episode}`, playAddress(next, true), true
      )]
    },
    true
  );
  const grid = make('div', 'grid wide'), tabs = make('div', 'seasons');
  let told = {};
  const draw = season => {
    [...tabs.children].forEach((tab, place) =>
        tab.setAttribute('aria-pressed', seasons[place] === season));
    grid.replaceChildren(...files.filter(file => file.season === season).map(file => {
      const {name = '', story = ''} = told.episodes?.[`${file.season}.${file.episode}`] || {};
      const element = card(playAddress(file),
          pic(`Episode ${file.episode}`, [art(file.key, 'still')], true),
          `${file.episode}. ${name || `Episode ${file.episode}`}`, story
          || (file.seen ? 'Seen it' : facts(file)), file.seen ? 0 : file.part);
      element.classList.add('tells');
      if (file.seen) element.firstChild.append(make('span', 'done', icon('check')));
      return element;
    }));
  };
  tabs.append(...seasons.map(season => button('', named(season), () => {
    draw(season);
    grid.getAnimations().forEach(each => each.cancel());
    if (!calm()) grid.animate({opacity: [0, 1], transform: ['translateY(10px)', 'none']},
        {duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)'});
  })));
  tabs.hidden = seasons.length < 2;
  byId('content').replaceChildren(
    big,
    make(
      'div', 'rows',
      make('section', 'row-of', make('div', 'row-head', make('h2', '', 'Episodes')), tabs, grid)
    )
  );
  draw(next.season);
  about(files[0].key).then(found => {
    if (!grid.isConnected) return;
    told = found;
    const held = grid.contains(document.activeElement)
        && document.activeElement.getAttribute('href');
    if (found.episodes && Object.keys(found.episodes).length) draw(
        seasons[[...tabs.children].findIndex(tab => tab.getAttribute('aria-pressed') === 'true')]);
    if (held) grid.querySelector(`[href="${CSS.escape(held)}"]`)?.focus({preventScroll: true});
  });
}

let words = '';

function drawSearch() {
  const field = Object.assign(
    make('input', 'field first'),
    {type: 'search', placeholder: 'Search', value: words, autocomplete: 'off', spellcheck: false}
  );
  field.setAttribute('aria-label', 'Search');
  const found = make('div', 'rows');
  const plain = text => text.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N} ]/gu, '');
  let waiting = 0, asked = 0;
  // a card that stays on the page while typing is the same card, so nothing blinks
  const made = new Map();
  const kept = draw => each => made.get(each) || made.set(each, draw(each)).get(each);
  const look = async () => {
    words = field.value;
    const number = ++asked, wanted = plain(words).split(' ').filter(Boolean);
    if (!wanted.length) return found.replaceChildren(
        row('Fresh off the reel', [...movies].sort(byAge).slice(0, 16).map(kept(filmCard)), '', 0,
        2));
    const fits = ({title}) => wanted.every(word => plain(title).includes(word)
        || plain(title).replaceAll(' ', '').includes(word));
    const rows = [row('Movies', movies.filter(fits).slice(0, 40).map(kept(filmCard))),
        row('TV shows', shows.filter(fits).slice(0, 40).map(kept(showCard))),
        row('Other media', others.filter(fits).slice(0, 40).map(kept(otherCard)))];
    found.replaceChildren(...rows);
    const streams = store.status.live ? await findStreams(words).catch(() => []) : [];
    if (number !== asked) return;
    found.append(row('Streams', streams.slice(0, 40)));
    if (!found.children.length) found.replaceChildren(
        make('p', 'dim', 'Not here. Perhaps it changed its name'));
  };
  field.oninput = () => {
    clearTimeout(waiting);
    waiting = setTimeout(look, 200);
  };
  byId('content').replaceChildren(
    head('Found it?', make('label', 'find', icon('search'), field)), found
  );
  look();
  field.focus();
}

// ---------- the menu ----------
const PAGES = {
  '': ['Home'],
  movies: ['Movies'],
  shows: ['TV shows'],
  streams: ['Streams', () => store.status.live],
  others: ['Other', () => others.length]
};

/** The light under the menu slides to where you are. */
function shine() {
  const bar = byId('menu-of'), now = bar.querySelector('[aria-current]'),
        light = bar.querySelector('.light');
  light.hidden = !now;
  light.style.transition = light.style.width ? '' : 'none';  // the first time it is simply there
  if (now)
    Object.assign(
      light.style, {width: now.offsetWidth + 'px', transform: `translateX(${now.offsetLeft}px)`}
    );
}

let drawn = '';
function drawMenu(now) {
  const pages = Object.entries(PAGES).filter(([, [, there]]) => !there || there()),
        bar = byId('menu-of');
  if (drawn !== String(pages.map(([page]) => page))) {
    drawn = String(pages.map(([page]) => page));
    const search = link('seek-link', '#search', icon('search'), make('span', '', 'Search'));
    bar.replaceChildren(
      make('i', 'light'), search,
      ...pages.map(([page, [name]]) => link(page === 'others' ? 'odd' : '', '#' + page, name))
    );
  }
  for (const each of bar.querySelectorAll('a'))
    each.getAttribute('href') === '#' + now ? each.setAttribute('aria-current', 'page')
                                            : each.removeAttribute('aria-current');
  shine();
  if (byId('when').children.length) return;
  const light = button('round', '', () => {
    setTheme(theme() === 'night' ? 'day' : 'night', drawLight);
  });
  const drawLight = () => {
    const night = theme() === 'night';
    light.replaceChildren(icon(night ? 'sun' : 'moon'));
    light.setAttribute('aria-label', light.title = night ? 'Light' : 'Dark');
  };
  drawLight();
  byId('when').append(light);
}
addEventListener('resize', () => byId('menu-of').querySelector('.light') && shine());

/**
 * One page flows into the next. A poster grows into the page of its film, and shrinks back to its
 * place on the way home.
 */
let pressed = null;
async function turnPage(change, last) {
  const from = pressed;
  pressed = null;
  // the page itself moves already
  const still = () =>
    document.querySelectorAll('.lay, .words-of > div').forEach(each => each.classList.add('still'));
  if (document.querySelector('.leaving')) return change(), still();  // a film fades away over it
  if (!document.startViewTransition || calm()) {
    change();
    if (!calm()) byId('content').animate({opacity: [0, 1]}, {duration: 350, easing: 'ease-out'});
    return;
  }
  const name = (element, word) => element && (element.style.viewTransitionName = word);
  const inView = element => {
    const {top, bottom} = element?.getBoundingClientRect() || {top: 1, bottom: 0};
    return bottom > 0 && top < innerHeight && element;
  };
  const start = from?.isConnected ? from
                                  : /^#(title|show)\//.test(last) && scrollY < innerHeight * .4
      && document.querySelector('.stage .behind');
  let end = null;
  name(start, 'shot');
  const turning = document.startViewTransition(() => {
    name(start, '');
    change();
    still();
    end = start && (from ? document.querySelector('.stage .behind')
        : inView(document.querySelector(`#content .card-of[href="${CSS.escape(last)}"] .pic`)));
    name(end, 'shot');
  });
  turning.finished.catch(() => {}).finally(() => name(end, ''));
  turning.ready.catch(() => {});  // a quick second press skips the first movement
  await turning.updateCallbackDone.catch(console.error);
}

const places = new Map();  // address -> where the viewer was on that page
const isDeep = address => /^#(play|live|title|show|four)\b/.test(address);
let before = location.hash, opened = 0;

async function open() {
  const now = location.hash, last = before, number = ++opened;
  before = now;
  const [name, id, how] = now.slice(1).split('/');
  if (name === 'four' && store.status.live) return showWall(id);
  closeWall();
  if (name === 'live' && id) return showLive(id);
  if (name === 'play' && id)
    return showPlayer(decodeURIComponent(id), how === 'new' ? how : how === 'go');
  closePlayer();
  document.title = 'Reelhaul';
  const here = () => number === opened,
        stateNow = () => store.files.length + JSON.stringify(store.status.continuing || []);
  let fresh = false;
  const news = Promise.all([getFiles(), look()]).then(([{files}]) => {
    if (!here()) return;
    store.files = files;
    deal(files);
    sort();
    fresh = true;
  });
  // a slow answer never holds up a press
  await (number > 1 && store.files.length ? Promise.race([news, wait(150)]) : news);
  if (!here()) return;
  const live = store.status.live && !name ? await streamRow().catch(() => null) : null;
  if (!here()) return;
  const draw = () => {
    drawMenu({title: 'movies', show: 'shows'}[name] ?? name);
    document.body.dataset.page = name || 'home';
    corner({'': 'overview', movies: 'movie', title: 'movie', shows: 'tv', show: 'tv',
        streams: 'live', others: 'other', search: 'overview'}[name]);
    if (name === 'title' && id) drawFilm(decodeURIComponent(id));
    else if (name === 'show' && id) drawShow(decodeURIComponent(id));
    else if (name === 'movies') drawGrid('Movies', movies, filmCard);
    else if (name === 'shows') drawGrid('TV shows', shows, showCard);
    else if (name === 'others') drawGrid('Other media', others, otherCard, true);
    else if (name === 'search') drawSearch();
    else if (!isStreams) drawHome(live);
  };
  const settle = () => {
    const place = isDeep(last) && places.get(now);  // back from a film: the same place, not the top
    scrollTo(0, place ? place.y : 0);
    if (!place) return name !== 'search' && begin();
    if (place.href) document.querySelector(`#content [href="${CSS.escape(place.href)}"]`)?.focus(
        {preventScroll: true});
  };
  const isStreams = name === 'streams' && store.status.live;
  if (isStreams) {
    draw();
    await showStreams(byId('content'), head('Streams'));
    if (!here()) return;
    settle();
    if (!calm()) byId('content').animate({opacity: [0, 1]}, {duration: 350, easing: 'ease-out'});
  } else if (number === 1)
    draw(), settle();
  else
    await turnPage(() => (draw(), settle()), last);
  if (fresh || name) return void news.catch(() => {});
  const known = stateNow();
  news.then(() => {  // the answer came after the page: only what changed is worth drawing again
    if (!here() || known === stateNow()) return;
    const {scrollY: y} = window, held = document.activeElement?.getAttribute?.('href');
    drawHome(live);
    document.querySelectorAll('.lay, .words-of > div').forEach(each => each.classList.add('still'));
    scrollTo(0, y);
    if (held) document.querySelector(`#content [href="${CSS.escape(held)}"]`)?.focus(
        {preventScroll: true});
  }).catch(() => {});
}

/** Remember the place just before leaving it. */
addEventListener('click', event => {
  const to = event.target.closest?.('#content a[href]');
  pressed = to && /^#(title|show)\//.test(to.getAttribute('href')) ? to.querySelector('.pic')
      : null;
  if (to) places.set(location.hash, {y: scrollY, href: to.getAttribute('href')});
}, true);

// ---------- this phone is the remote ----------
const elsewhere = remoteCard();
document.body.append(elsewhere.card);

async function look() {
  const status = await fetch('api/status').then(answer => answer.json()).catch(() => null);
  if (!status) return;
  Object.assign(store.status, status);
  elsewhere.show(status.now);
}

/** What plays on the Mac or a Chromecast, so this phone can pause it. */
setInterval(async () => {
  if (document.hidden || document.body.classList.contains('watching')) return;
  const answer = await fetch('api/now').then(each => each.json()).catch(() => null);
  if (answer) elsewhere.show(answer.now);
}, 2000);

store.status = {
  player: true,
  tv: true,
  subtitles: {languages: []}
};
byId('sun').append(mark());
addEventListener(
  'scroll', () => document.querySelector('.top').classList.toggle('solid', scrollY > 20),
  {passive: true}
);
startArrows(
  () =>
    (location.hash && location.hash !== '#' ? history.back()
                                            : focusOn(document.querySelector('.first')))
);
addEventListener('hashchange', open);
look().then(open);
