// Starts the page and keeps it up to date.
import {getStatus, onStatus} from './api.js';
import {all, byId, make, readable} from './dom.js';
import {drawDownloads, startDownloads} from './downloads.js';
import {redraw, refresh, startLibrary} from './library.js';
import {drawLocal, startLocal} from './local.js';
import {drawSettings, openSettings, startSettings} from './settings.js';
import {reload, store} from './store.js';
import {startTheme} from './theme.js';
import {startTray} from './tray.js';

const CHECK_EVERY = 2000;
let started = false;

function drawWarnings(texts) {
  byId('warnings').replaceChildren(...texts.filter(Boolean).map(text => make('p', '', text)));
}

async function draw(status) {
  const {services, disk, version, home} = status;
  const sources = {'Put.io': services.putio.set, Offcloud: services.offcloud.set, Local: home.on || home.videos > 0};
  const connected = Object.values(sources).some(Boolean);
  byId('library').hidden = !connected;
  byId('welcome').hidden = connected;
  byId('open-search').hidden = byId('layout').hidden = !connected;
  document.body.classList.toggle('one-cloud', !home.on && Object.values(sources).filter(Boolean).length < 2);
  for (const [name, on] of Object.entries(sources)) document.querySelector(`[data-cloud="${name}"]`).hidden = !on;
  drawWarnings([disk.problem, ...Object.values(services).map(service => service.problem)]);
  byId('free').textContent = disk.free ? readable(disk.free) + ' free' : '';
  store.emby = {connected: services.emby.set, url: status.emby_url};
  drawSettings(status);
  drawLocal(home);
  drawDownloads(status);
  byId('no-emby').hidden = !connected || services.emby.set;
  byId('open-menu').classList.toggle('attention', connected && !services.emby.set);
  byId('show-settings').classList.toggle('attention', connected && !services.emby.set);
  if (version !== store.version) await reload();
  else redraw();
  if (!started) {
    started = true;
    if (connected) refresh();
  }
}

async function check() {
  try {
    await getStatus();
  } catch {
    drawWarnings(['Lost connection to the app. Trying again.']);
  }
}

startTheme();
onStatus(draw);
startLibrary();
startTray(() => byId('downloads').showModal());
startDownloads();
startSettings();
startLocal();

function openFromMenu(id, open) {
  byId(id).onclick = () => {
    byId('menu').hidePopover();
    open();
  };
}
openFromMenu('refresh', refresh);
openFromMenu('open-link', () => byId('link').showModal());
openFromMenu('show-settings', () => openSettings());
byId('show-downloads').onclick = () => byId('downloads').showModal();
byId('connect-cloud').onclick = () => openSettings('putio');
byId('connect-emby').onclick = () => {
  byId('downloads').close();
  openSettings('emby');
};
for (const dialog of all('dialog')) {
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.onclick = event => {
    const box = dialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right
      && event.clientY >= box.top && event.clientY <= box.bottom;
    if (event.target === dialog && !inside) dialog.close();
  };
}
check();
setInterval(check, CHECK_EVERY);
