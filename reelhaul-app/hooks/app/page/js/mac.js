// Talks to the small Mac app, when the page is shown inside it.

import {addressOf, playOf, posterFor} from './arrived.js';
import {fridayNote} from './journey.js';

const app = window.webkit?.messageHandlers?.reelhaul;

/** Opens the Mac's own window for choosing a folder, or is empty outside the Mac app. */
export const chooseRoot = app && (() => app.postMessage({ask: 'folder'}));

/**
 * Asks the Mac app to fetch this version from GitHub, put it in its own place, and open it again.
 */
export const chooseUpdate = app && (version => app.postMessage({update: version}));

/**
 * The number of news and the progress of all downloads together, for the Dock icon. Progress is -1
 * when nothing downloads.
 */
export function showOnDock(news, progress) {
  if (app) app.postMessage({dock: {news, progress}});
}

/** Asks the Mac where to save a small file. */
export const saveInMac = app && ((name, text) => app.postMessage({save: {name, text}}));

let shared = '';

/** While sharing is on, the Mac app gives this Mac the name reelhaul.local at home. */
export function tellShare(share) {
  const now = JSON.stringify(share?.on ? share.port : 0);
  if (!app || now === shared) return;
  shared = now;
  app.postMessage({share: share?.on ? share.port : 0});
}

/** "2 of 3 streams are ready", said before a match. */
export const streamsReady = (good, of) =>
  (of < 1       ? 'Find a seat'
     : good < 1 ? 'Nobody picks up yet. Press Watch, and it keeps ringing'
     : of === 1 ? 'The picture is clear. Nobody touch the antenna'
                : `${good} of ${of} streams are ready`);

let asked = 0;
/**
 * Nobody watches, listens or waits for a download: the Mac app may bring the new version in, once
 * its user is away. Asked every ten minutes at most.
 */
function updateQuietly({update, updates}) {
  if (!updates || !update?.quiet || Date.now() - asked < 6e5 ||
      [...document.querySelectorAll('audio, video')].some(each => !each.paused))
    return;
  asked = Date.now();
  app.postMessage({update: update.version, quiet: true});
}

const told = new Set(JSON.parse(localStorage.getItem('told') || '[]'));

/** Every title that is ready or stopped becomes one Mac notification. */
export async function tellMac({jobs, home, arrived, notify, update, updates, live}) {
  if (!app) return;
  updateQuietly({update, updates});
  if (update && !told.has('update ' + update.version)) {
    told.add('update ' + update.version);
    app.postMessage({
      title: `Reelhaul “${update.title}” is out`,
      text: 'It comes in by itself when nobody is watching. The furniture stays where it is',
      picture: ''
    });
  }
  for (const {id, title: name, when, channel, good, of, live: on, what} of live?.soon || []) {
    if (told.has(id)) continue;
    told.add(id);
    localStorage.setItem('told', JSON.stringify([...told].slice(-200)));
    const time =
      new Date(when * 1000).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
    if (notify)
      app.postMessage({
        title: on ? `${name} is live` : `${name} starts at ${time}`,
        text: on ? what : streamsReady(good, of),
        picture: '',
        open: '#live/' + channel,
        button: 'Watch'
      });
  }
  const news =
    [
      ...jobs.map(job => [job.id, job.title, job.state, job.error || job.note]),
      ...home.items.map(item => [item.id, item.name, item.state, item.error])
    ].filter(([, , , problem]) => problem)
      .filter(([, , state]) => state === 'done' || state === 'error')
      .map(([id, title, state, problem]) => [id + state, title, problem])
      .concat(arrived.filter(
                       each => each.state !== 'checking'
      ).map(each => [each.id + each.state, each.title, each.text, each]));
  // once a week, on Friday evening
  const friday = new Date().getHours() >= 17 && new Date().getDay() === 5 && fridayNote();
  if (friday && !told.has(friday.id)) {
    told.add(friday.id);
    localStorage.setItem('told', JSON.stringify([...told].slice(-200)));
    if (notify)
      app.postMessage(
        {title: friday.title, text: friday.text, picture: '', open: '#download', button: 'Open'}
      );
  }
  const fresh = news.filter(([id]) => !told.has(id));
  if (!fresh.length) return;
  fresh.forEach(([id]) => told.add(id));
  localStorage.setItem('told', JSON.stringify([...told].slice(-200)));
  if (!notify) return;
  for (const [, title, text, arrival] of fresh.slice(0, 5)) {
    const play = arrival && arrival.state !== 'bad' && playOf(arrival);
    app.postMessage({
      title,
      text,
      picture: arrival ? await asText(posterFor(arrival)) : '',
      open: play || (arrival && addressOf(arrival)) || '#overview',
      button: play ? 'Watch' : 'Open'
    });
  }
}

/**
 * The picture as text, because the Mac app has no way to the server of its own. Empty without a
 * picture.
 */
async function asText(address) {
  try {
    const response = await fetch(address);
    if (!response.ok) return '';
    return btoa(
      Array.from(
             new Uint8Array(await response.arrayBuffer()), byte => String.fromCharCode(byte)
      ).join('')
    );
  } catch {
    return '';
  }
}
