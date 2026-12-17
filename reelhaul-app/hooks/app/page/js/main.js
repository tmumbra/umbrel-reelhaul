// Starts the page and keeps it up to date.
import {getStatus, onStatus} from './api.js';
import {all, byId, make, readable} from './dom.js';
import {drawDownloads, startDownloads} from './downloads.js';
import {refresh, startLibrary} from './library.js';
import {drawSettings, openSettings, startSettings} from './settings.js';
import {reload, store} from './store.js';
import {startTray} from './tray.js';

const CHECK_EVERY = 2000;
let place = 'library';
let connected = false;
let started = false;

function showPlace(name) {
  place = name;
  byId('library').hidden = place !== 'library' || !connected;
  byId('tray').hidden = place !== 'library' || !connected;
  byId('downloads').hidden = place !== 'downloads';
  byId('show-library').setAttribute('aria-pressed', place === 'library');
  byId('show-downloads').setAttribute('aria-pressed', place === 'downloads');
}

function drawWarnings(texts) {
  byId('warnings').replaceChildren(...texts.filter(Boolean).map(text => make('p', '', text)));
}

async function draw(status) {
  const {services, disk, jobs, version} = status;
  connected = services.putio.set || services.offcloud.set;
  drawWarnings([disk.problem, ...Object.values(services).map(service => service.problem)]);
  byId('free').textContent = disk.free ? readable(disk.free) + ' free on your disk' : '';
  drawSettings(status);
  drawDownloads(jobs);
  showPlace(place);
  if (version !== store.version) await reload();
  if (!started) {
    started = true;
    if (connected) refresh(); else openSettings();
  }
}

async function check() {
  try {
    await getStatus();
  } catch {
    drawWarnings(['Lost connection to the app. Trying again.']);
  }
}

onStatus(draw);
startLibrary();
startTray(() => showPlace('downloads'));
startDownloads();
startSettings();
byId('show-library').onclick = () => showPlace('library');
byId('show-downloads').onclick = () => showPlace('downloads');
byId('search').addEventListener('input', () => showPlace('library'));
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
