// The first page: how much there is, what is on its way, and what needs the user.
import {send} from './api.js';
import {addressOf, arrivedCard} from './arrived.js';
import {icon} from './art.js';
import {button, byId, count, make, readable} from './dom.js';
import {activeDownloads, downloadsCard} from './downloads.js';
import {confess} from './manual.js';
import {attempt} from './notice.js';
import {CLOUDS, onServer, reload, store} from './store.js';

const SERVICES = {...CLOUDS, emby: 'Emby'};
let drawn = '';

export function showOverview() {
  drawn = '';
  const today = new Date().toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'});
  const box = (id, name, address) => {
    const element = make(address ? 'a' : 'div', 'card number', make('p', 'dim', name), make('p', 'big'));
    if (address) element.href = address;
    element.lastChild.id = id;
    return element;
  };
  const card = (id, name) => {
    const element = make('section', 'card', make('h2', '', name), make('div'));
    element.lastChild.id = id;
    return element;
  };
  byId('content').replaceChildren(make('div', 'head beside', make('div', '', make('h1', '', 'Overview'), make('p', 'dim', today)),
    ...(store.status.mac ? [button('', 'I’m an idiot', confess)] : [])),
    make('div', 'four', box('movies', 'Movies', '#movie'), box('shows', 'TV shows', '#tv'), box('active', 'Active downloads', '#download'), box('free', 'Available storage')),
    downloadsCard('Downloads'), arrivedCard(), card('needs', 'Needs attention'), card('services', 'Services'));
  refreshOverview();
}

export function refreshOverview() {
  const {status} = store;
  byId('movies').textContent = onServer('movie').length;
  byId('shows').textContent = onServer('tv').length;
  byId('active').textContent = activeDownloads(status);
  byId('free').textContent = readable(status.disk.free) || 'None';
  const questions = issues();
  const now = JSON.stringify([questions.map(({name, text}) => [name, text]), status.services]);
  if (now === drawn) return;
  drawn = now;
  byId('needs').replaceChildren(...(questions.length ? questions.map(drawIssue) : [line('check', 'No open issues')]));
  const connected = Object.entries(SERVICES).filter(([service]) => status.services[service].set);
  byId('services').parentElement.hidden = !connected.length;
  byId('services').replaceChildren(...connected.map(([service, name]) => {
    const {problem} = status.services[service];
    const box = make('a', 'service', make('span', 'badge', icon(problem ? 'alert' : 'check')), make('b', '', name),
      make('span', problem ? 'bad' : 'dim', problem ? 'Error' : 'Connected'));
    box.href = '#settings';
    return box;
  }));
}

function line(picture, name, text = '') {
  return make('div', 'issue', make('span', 'badge', icon(picture)), make('div', 'grow', make('b', '', name), ...(text ? [make('p', 'dim', text)] : [])));
}

/** Everything only the user can solve. */
function issues() {
  const {disk, services, jobs, home, arrived} = store.status;
  const found = [];
  const add = (name, text, ...buttons) => found.push({name, text, buttons});
  if (disk.problem) add('Media folder', disk.problem);
  for (const [service, {problem}] of Object.entries(services)) if (problem) add(SERVICES[service], problem);
  if (store.status.subtitles.problem) add('Subtitles', store.status.subtitles.problem);
  for (const item of home.items) {
    if (item.state === 'asking') add(item.name, 'Select the media type', ...kinds(kind => send('home/answer', {id: item.id, kind})));
    if (item.state === 'error') add(item.name, item.error, ['Try again', () => send('home/retry', {id: item.id})], ['Remove', () => send('home/remove', {id: item.id})]);
  }
  for (const each of arrived.filter(({state}) => state === 'bad')) {
    const address = addressOf(each);
    add(each.title, each.text, ['Keep it', () => send('keep', {id: each.id})], ...(address ? [['Open', () => (location.hash = address)]] : []));
  }
  const stopped = new Map();  // episodes of one show with the same trouble are one line
  for (const job of jobs.filter(each => each.state === 'error' || (each.state === 'done' && each.note))) {
    const id = job.title + (job.note || job.error);
    stopped.set(id, [...stopped.get(id) || [], job]);
  }
  for (const group of stopped.values()) {
    const [{title, note, error}] = group;
    const each = action => async () => {
      for (const {id} of group) await send(action, {id});
    };
    add(group.length > 1 ? `${title}, ${count(group.length, 'episode')}` : title, note || error, ['Try again', each('retry')], ['Remove', each('remove')]);
  }
  const asked = new Set();
  for (const file of store.files.filter(each => each.ask && !asked.has(each.ask))) {
    asked.add(file.ask);
    add(file.title, 'Select the media type', ...kinds(async kind => {
      await send('sort', {key: file.key, kind});
      await reload();
    }));
  }
  return found;
}

const kinds = choose => [['Movie', () => choose('movie')], ['TV show', () => choose('tv')]];

function drawIssue({name, text, buttons}) {
  const drawnButtons = buttons.map(([label, action]) => button('', label, async () => {
    if (await attempt(action)) refreshOverview();
  }));
  const issue = line(buttons[0]?.[0] === 'Movie' ? 'ask' : 'alert', name, text);
  if (drawnButtons.length) issue.append(make('div', 'pair', ...drawnButtons));
  return issue;
}
