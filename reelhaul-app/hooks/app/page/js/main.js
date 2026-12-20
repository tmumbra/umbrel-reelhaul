// Starts the page, shows the right part of it, and keeps it up to date.
import {getStatus, onStatus, send} from './api.js';
import {announce, drawArrived} from './arrived.js';
import {icon, sunset} from './art.js';
import {all, byId, make} from './dom.js';
import {openMagnet, showDownload, startPaste} from './download.js';
import {drawDownloads} from './downloads.js';
import {field, leaveLibrary, refreshLibrary, showCloud, searchHere, showShelf, showTitle, soft} from './library.js';
import {tellMac} from './mac.js';
import {showManual} from './manual.js';
import {refreshOverview, showOverview} from './overview.js';
import {refreshSettings, showSettings} from './settings.js';
import {CLOUDS, KINDS, onServer, reload, store} from './store.js';
import {drawSchedule} from './schedule.js';
import {showTheme} from './theme.js';

const CHECK_EVERY = 2000;
const PAGES = {
  overview: {name: 'Overview', show: showOverview, refresh: refreshOverview},
  download: {name: 'Downloads', show: showDownload, refresh: () => {}},
  ...Object.fromEntries(Object.entries(KINDS).map(([kind, {name}]) => [kind, {name, show: () => showShelf(kind), refresh: refreshLibrary, group: 'Library', shelf: true}])),
  ...Object.fromEntries(Object.entries(CLOUDS).map(([service, name]) => [service, {name, show: () => showCloud(service), refresh: refreshLibrary, group: 'Sources', picture: 'cloud'}])),
  settings: {name: 'Settings', show: showSettings, refresh: refreshSettings},
  manual: {name: 'Manual', show: showManual, refresh: () => {}, hidden: true},
};
let page = null;      // the page on the screen
let last = 'overview';  // the page in the menu
let seeing = false;
let waiting = 0;       // new titles the user has not seen
let pageTitle = 'Reelhaul';

// ---------- the menu ----------
function drawMenu() {
  const menu = byId('menu');
  let group;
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
  for (const service of Object.keys(CLOUDS)) document.querySelector(`[data-page="${service}"]`).hidden = !isConnected(service);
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
  for (const kind of Object.keys(KINDS)) document.querySelector(`[data-page="${kind}"] .count`).textContent = onServer(kind).length;
}

// ---------- pages ----------
function open() {
  if (location.hash.startsWith('#get/')) {  // a magnet link that was pressed somewhere on the Mac
    const link = decodeURIComponent(location.hash.slice(5));
    history.replaceState(null, '', '#download');
    open();
    return openMagnet(link);
  }
  const [name, id] = location.hash.slice(1).split('/');
  const title = name === 'open' && id;
  if (!title && (!PAGES[name] || (CLOUDS[name] && !isConnected(name)))) return history.replaceState(null, '', '#overview'), open();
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
  all('[data-page]').forEach(link => (link.dataset.page === last ? link.setAttribute('aria-current', 'page') : link.removeAttribute('aria-current')));
  pageTitle = `${title ? 'Title' : PAGES[last].name}, Reelhaul`;
  nameTab();
  scrollTo(0, 0);
  soft();
}

// ---------- news ----------
/** In another tab, the number of new titles shows in front: "(2) Overview, Reelhaul". */
function nameTab() {
  document.title = (document.hidden && waiting ? `(${waiting}) ` : '') + pageTitle;
}

/** Tells what is ready once, and then clears it from the list. */
async function tellReady({jobs, home, arrived, notify}) {
  const fresh = arrived.filter(each => !each.told && ['ready', 'saved'].includes(each.state));
  const finished = jobs.some(job => job.state === 'done' && !job.note) || home.items.some(item => item.state === 'done');
  waiting = notify ? new Set(fresh.map(each => each.title)).size : 0;
  nameTab();
  if (!(fresh.length || finished) || document.hidden || seeing) return;
  seeing = true;
  if (notify && fresh.length) announce(fresh);
  await send('seen').catch(() => {});  // the next check tries again
  seeing = false;
}

async function draw(status) {
  const first = !store.status;
  store.status = status;
  const changed = status.version !== store.version;
  if (changed) await reload();
  byId('lost').hidden = true;
  drawSources();
  drawCounts();
  drawArrived(status);
  drawDownloads(status);
  drawSchedule(status);
  if (first) {
    open();
    send('refresh').catch(() => {});
  } else if (changed || page.refresh !== refreshLibrary) {
    page.refresh();
  }
  tellMac(status);
  tellReady(status);
}

async function check() {
  try {
    await getStatus();
  } catch {
    byId('lost').hidden = false;
  }
}

showTheme();
byId('sun').append(sunset('Reelhaul'));
drawMenu();
startMenu();
onStatus(draw);
startPaste();
field.oninput = event => searchHere(event.target.value);
addEventListener('hashchange', () => store.status && open());
check();
setInterval(check, CHECK_EVERY);
document.addEventListener('visibilitychange', () => document.hidden || check());
