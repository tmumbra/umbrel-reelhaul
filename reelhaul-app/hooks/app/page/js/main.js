// Starts the page, shows the right part of it, and keeps it up to date.
import {getStatus, onStatus, send, SIGN_IN} from './api.js';
import {drawArrived, readyTitles} from './arrived.js';
import {icon} from './art.js';
import {mark} from './loom.js';
import {all, button, byId, make} from './dom.js';
import {openMagnet, refreshDownload, showDownload, startPaste} from './download.js';
import {activeDownloads, drawDownloads} from './downloads.js';
import {
  field,
  leaveLibrary,
  refreshLibrary,
  showCloud,
  searchHere,
  showShelf,
  showTitle,
  soft
} from './library.js';
import {showOnDock, tellMac, tellShare} from './mac.js';
import {showManual} from './manual.js';
import {closePlayer, showLive, showPlayer} from './player.js';
import {closeWall, showWall} from './wall.js';
import {showLivePage} from './live.js';
import {remoteCard} from './remote.js';
import {refreshOverview, showOverview} from './overview.js';
import {refreshSettings, showSettings} from './settings.js';
import {CLOUDS, KINDS, onServer, reload, store} from './store.js';
import {drawSchedule} from './schedule.js';
import {refreshCalendar, showCalendar} from './shelf.js';
import {albums, freshMusic, showMusic} from './music.js';
import {books, freshBooks, showBooks} from './books.js';
import {corner} from './seventies.js';
import {refreshWhatson, showWhatson} from './whatson.js';
import {showTheme} from './theme.js';
import {openSearch, startJourney} from './journey.js';

const CHECK_EVERY = 2000;
const LOST = byId('lost').textContent;
const PAGES = {
  overview: {name: 'Overview', show: showOverview, refresh: refreshOverview},
  whatson: {name: 'What’s on', show: showWhatson, refresh: refreshWhatson, picture: 'star'},
  download: {name: 'Downloads', show: showDownload, refresh: refreshDownload},
  calendar: {name: 'Calendar', show: showCalendar, refresh: refreshCalendar},
  ...Object.fromEntries(Object.entries(KINDS).flatMap(
    ([kind, {name}]) => [
      [
        kind,
        {name, show: () => showShelf(kind), refresh: refreshLibrary, group: 'Library', shelf: true}
      ],
      ...(
        kind === 'tv'
          ? [['live', {name: 'Streams', show: showLivePage, refresh: () => {}, group: 'Library'}]]
          : []
      )]
  )),
  ...Object.fromEntries(Object.entries(CLOUDS).map(([service, name]) => [service, {
                                                     name,
                                                     show: () => showCloud(service),
                                                     refresh: refreshLibrary,
                                                     group: 'Sources',
                                                     picture: 'cloud'
                                                   }])),
  music: {name: 'Music', show: showMusic, refresh: () => {}, group: 'Library', shelf: true},
  books: {name: 'Audiobooks', show: showBooks, refresh: () => {}, group: 'Library', shelf: true},
  settings: {name: 'Settings', show: showSettings, refresh: refreshSettings},
  manual: {name: 'Manual', show: showManual, refresh: () => {}, hidden: true},
};
let page = null;        // the page on the screen
let last = 'overview';  // the page in the menu
let seeing = false;
let waiting = 0;  // news the user has not seen
let pageTitle = 'Reelhaul';

// ---------- the menu ----------
function drawMenu() {
  const menu = byId('menu');
  let group;
  const seek = make(
    'button', 'seek', icon('search'), make('span', 'name', 'Search'),
    make('span', 'dim count', '⌘K')
  );
  seek.type = 'button';
  seek.onclick = () => (showMenu(false), openSearch());
  // the other side of the same app: the same films, only to watch
  const sofa = button('sofa', icon('sofa'), () => {
    location.href = 'web.html?mac';
  });
  sofa.id = 'sofa';
  sofa.append('Sofa mode');
  sofa.hidden = true;
  menu.append(seek, sofa);
  for (const [id, each] of Object.entries(PAGES).filter(([, {hidden}]) => !hidden)) {
    if (each.group && each.group !== group) {
      menu.append(make('p', 'dim', each.group));
      menu.lastChild.dataset.group = each.group;
    }
    group = each.group;
    const link = make('a', '', icon(each.picture || id), make('span', 'name', each.name));
    if (each.shelf) link.append(make('span', 'dim count'));
    link.href = '#' + id;
    link.dataset.page = id;
    menu.append(link);
  }
}

const isConnected = service => store.status.services[service].set;

/** A cloud is in the menu only when it is connected. */
function drawSources() {
  for (const service of Object.keys(CLOUDS))
    document.querySelector(`[data-page="${service}"]`).hidden = !isConnected(service);
  document.querySelector('[data-page="live"]').hidden = !store.status.live;
  byId('sofa').hidden = store.status.mac === false;  // the Umbrel only serves
  document.querySelector('[data-group="Sources"]').hidden = !Object.keys(CLOUDS).some(isConnected);
}

/** On a phone the menu slides in from the left. */
function showMenu(on) {
  document.body.classList.toggle('menu-open', on);
  byId('open-menu').setAttribute('aria-expanded', on);
  if (on) byId('menu').querySelector('[aria-current]')?.focus();
}

function startMenu() {
  const opener = byId('open-menu');
  opener.append(icon('menu'));
  opener.onclick = () => showMenu(true);
  byId('shade').onclick = () => showMenu(false);
  byId('menu').onclick = event => event.target.closest('a') && showMenu(false);
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !document.body.classList.contains('menu-open')) return;
    showMenu(false);
    opener.focus();
  });
}

function drawCounts() {
  for (const kind of Object.keys(KINDS))
    document.querySelector(`[data-page="${kind}"] .count`).textContent = kind === 'music'
      ? albums.length
      : kind === 'books' ? books.length
                         : onServer(kind).length;
}

// ---------- pages ----------
function open() {
  if (location.hash.startsWith('#get/')) {  // a magnet link that was pressed somewhere on the Mac
    const link = decodeURIComponent(location.hash.slice(5));
    history.replaceState(null, '', '#download');
    open();
    return openMagnet(link);
  }
  const [name, id, how] = location.hash.slice(1).split('/');
  if (name === 'four' && store.status.live && store.status.mac !== false) return showWall();
  closeWall();
  if (name === 'play' && id && store.status.player)
    return showPlayer(decodeURIComponent(id), how === 'go');
  if (name === 'live' && id && store.status.mac !== false) return showLive(id);
  closePlayer();
  const title = name === 'open' && id;
  if (!title
      && (!PAGES[name] || (CLOUDS[name] && !isConnected(name)) || (name === 'live' && !store.status.live)))
    return history.replaceState(null, '', '#overview'), open();
  if (byId('dialog').open) byId('dialog').close();
  if (title) {
    const entry = showTitle(decodeURIComponent(id));
    if (!entry) return location.replace('#' + last);
    last = Object.keys(CLOUDS).find(service => CLOUDS[service] === entry.source) || entry.kind;
    page = {refresh: refreshLibrary};
  } else {
    if (!['Library', 'Sources'].includes(PAGES[name].group)) leaveLibrary();
    last = name;
    page = PAGES[name];
    page.show();
  }
  all('[data-page]')
    .forEach(
      link =>
        (link.dataset.page === last ? link.setAttribute('aria-current', 'page')
                                    : link.removeAttribute('aria-current'))
    );
  corner(last);
  pageTitle = `${title ? 'Title' : PAGES[last].name}, Reelhaul`;
  nameTab();
  scrollTo(0, 0);
  soft();
}

// ---------- news ----------
// News is never a message over the page. It is a dot next to the place in the menu where it
// happened,
// a number in front of the tab name and on the Dock, and the list on that page shows what it is.

/** The titles that became ready, and the downloads that stopped, that the user has not seen yet. */
function newsOf({jobs, home, arrived}) {
  const ready = readyTitles({arrived}).filter(each => !each.told);
  const stopped = jobs.filter(job => job.state === 'error').length
    + home.items.filter(item => item.state === 'error').length;
  return {
    ready,
    stopped,
    places: new Set([
      ...(ready.length || stopped ? ['download'] : []),
      ...ready.map(each => each.kind).filter(kind => KINDS[kind])
    ])
  };
}

function drawDots(news) {
  for (const link of all('#menu [data-page]')) {
    const wanted = news.places.has(link.dataset.page) && link.dataset.page !== last;
    const dot = link.querySelector('.news');
    if (wanted && !dot) {
      const element = make('span', 'news');
      element.setAttribute('aria-label', 'New');
      link.querySelector('.name').after(element);
    } else if (!wanted && dot)
      dot.remove();
  }
}

/** "(2) Downloads, Reelhaul", and the same dot on the tab icon. */
function nameTab() {
  document.title = (waiting ? `(${waiting}) ` : '') + pageTitle;
  const tabIcon = document.getElementById('tab-icon');
  const wanted = waiting ? 'icon-news.svg?wheel' : 'icon.svg?wheel';
  if (!tabIcon.href.endsWith(wanted)) tabIcon.href = wanted;
}

/** What the user saw on Downloads is not news any more. */
async function tellReady(status) {
  const news = newsOf(status);
  waiting = news.ready.length + news.stopped;
  drawDots(news);
  nameTab();
  const lines = status.jobs.filter(
                             job => job.state === 'downloading'
  ).concat(status.home.items.filter(item => item.state === 'downloading'));
  const total = lines.reduce((sum, line) => sum + (line.total || 0), 0);
  showOnDock(
    waiting,
    activeDownloads(status) && total
      ? lines.reduce((sum, line) => sum + (line.done || 0), 0) / total
      : -1
  );
  if (!news.ready.length || document.hidden || seeing
      || !(last === 'download' || news.places.has(last)))
    return;
  seeing = true;
  await send('seen').catch(() => {});  // the next check tries again
  seeing = false;
}

async function draw(status) {
  const first = !store.status;
  store.status = status;
  const changed = status.version !== store.version;
  if (changed) await reload();
  const fresh =
    (await Promise.all([freshMusic(status.sounds), freshBooks(status.sounds)]).catch(() => []))
      .some(Boolean);
  byId('lost').hidden = true;
  drawSources();
  drawCounts();
  drawArrived(status);
  drawDownloads(status);
  drawSchedule(status);
  if (first) {
    open();
    startJourney();
    send('refresh').catch(() => {});
  } else if (fresh && ['music', 'books'].includes(last) && !byId('dialog').open
             && !location.hash.startsWith('#open')) {
    const at = scrollY;
    page.show();
    scrollTo(0, at);
  } else if (page && (changed || page.refresh !== refreshLibrary)) {
    page.refresh();
  }
  elsewhere.show(status.now?.where === 'cast' ? status.now : null);
  tellMac(status);
  tellShare(status.share);
  tellReady(status);
}

/** On a Mac, films also arrive without Reelhaul: whoever comes back to the window sees them. */
let looked = Date.now();
addEventListener('focus', () => {
  if (!store.status?.mac || Date.now() - looked < 15000) return;
  looked = Date.now();
  send('refresh', {disk: true}).catch(() => {});
});

async function check() {
  try {
    await getStatus();
  } catch (error) {
    byId('lost').textContent = error.message === SIGN_IN ? SIGN_IN : LOST;
    byId('lost').hidden = false;
  }
}

const elsewhere = remoteCard();
byId('content').before(elsewhere.card);
showTheme();
byId('sun').append(mark(true));
drawMenu();
startMenu();
onStatus(draw);
startPaste();
field.oninput = event => searchHere(event.target.value);
/** One page flows into the next, and the menu stays where it is. A film has its own way to open. */
function turnPage() {
  if (!store.status) return;
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches
      || /^#(play|live\/|four|get)/.test(location.hash)
      || document.querySelector('#player, #wall, .music-bar'))
    return open();
  const turning = document.startViewTransition(() => {
    open();
    all('.enter').forEach(each => each.classList.remove('enter'));  // the page itself moves already
  });
  turning.ready.catch(() => {});  // a quick second press skips the first movement
  turning.updateCallbackDone.catch(console.error);
}
addEventListener('hashchange', turnPage);
check();
setInterval(check, CHECK_EVERY);
document.addEventListener('visibilitychange', () => document.hidden || check());
