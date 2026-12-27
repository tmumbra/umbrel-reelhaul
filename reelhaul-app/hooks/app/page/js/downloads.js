// The list of what is on its way. Its rows are kept, so a bar only grows and nothing flashes.
import {send} from './api.js';
import {icon} from './art.js';
import {button, count, make, readable} from './dom.js';
import {attempt} from './notice.js';
import {cover} from './pictures.js';
import {store} from './store.js';

const rows = new Map();
const speed = make('span', 'dim');
const list = make('div', 'jobs');
const heading = make('h2', '', 'Coming down the pipe');
const empty = make(
  'p', 'dim',
  'Nothing downloading. The internet is having a quiet night. Type a title above and press Return.'
);
const box = make('div', 'card list', list);
const label = make('div', 'label', heading, speed);
// Only shown while something is on its way. On Downloads an empty list says so in one line.
const card = make('section', 'downloading', label, box, empty);

/** Episodes of one season that come from one cloud are one line. */
function lines({jobs, home, arrived, errands = []}) {
  // one film is one line, also when it comes through Offcloud
  const found = new Map(), carried = new Set(errands.map(each => each.job));
  for (const job of jobs.filter(each => !carried.has(each.id))
         .filter(each => each.state === 'queued' || each.state === 'downloading')
         .reverse()) {
    const id = job.kind === 'tv' ? [job.source, job.title, job.season].join('|') : job.id;
    const line = found.get(id) || {
      id,
      title: job.title,
      kind: job.kind,
      name: job.title + (job.kind === 'tv' && job.season ? `, Season ${job.season}` : ''),
      folder: job.folder,
      keys: [],
      jobs: [],
      done: 0,
      total: 0,
      speed: 0,
      said: ''
    };
    line.jobs.push(job);
    line.keys.push(job.key);
    line.done += job.done;
    line.total += job.total;
    line.speed += job.speed;
    if (job.error) line.said = 'Trying again';
    found.set(id, line);
  }
  const local = home.items.filter(
                            each => ['waiting', 'downloading', 'paused'].includes(each.state)
  ).reverse().map(item => ({
                    ...item,
                    item,
                    keys: [],
                    jobs: [],
                    said: item.state === 'paused' ? 'Paused'
                      : home.waiting              ? (home.vpn ? 'Waiting for VPN' : 'Starting')
                      : !home.on                  ? 'Waiting, Reelhaul is off'
                      : item.quiet                ? 'Nobody is sharing it right now'
                      : item.total                ? ''
                                                  : 'Searching'
                  }));
  const checking =
    arrived.filter(each => each.state === 'checking').map(each => ({
                                                            ...each,
                                                            name: each.title,
                                                            check: each.id,
                                                            folder: '',
                                                            keys: ['local:' + each.file],
                                                            jobs: [],
                                                            done: 1,
                                                            total: 1,
                                                            speed: 0,
                                                            said: 'Checking it plays'
                                                          }));
  const through = errands.filter(
                           each => ['sent', 'fetching', 'home'].includes(each.state)
  ).map(errand => ({
          ...errand,
          name: errand.title,
          errand: errand.id,
          folder: store.status.folders[errand.kind] ?? '',
          keys: [],
          jobs: [],
          to: errand.state === 'home' ? 'Bringing it home from Offcloud'
                                      : 'Offcloud is fetching it',
          said: errand.state === 'home' ? ''
            : errand.total              ? ''
                                        : 'Just a moment'
        }));
  return [...found.values(), ...through, ...local, ...checking];
}

export const activeDownloads = status => lines(status).filter(line => !line.check).length;

function timeLeft({total, done, speed: pace, said}) {
  if (said && !pace) return said;
  if (!total || !pace) return 'Queued';
  const minutes = Math.max(1, Math.ceil((total - done) / pace / 60));
  return minutes > 90 ? Math.round(minutes / 60) + ' h left' : minutes + ' min left';
}

function makeRow(line) {
  const files = store.files.filter(file => line.keys.includes(file.key));
  const bar = make('div', 'line', make('i'));
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', 'Progress of ' + line.name);
  const row = make(
    'div', 'job', cover('mini', line.title, files, line),
    make(
      'div', 'grow', make('div', 'ends', make('b'), make('span', 'dim time')), bar,
      make('div', 'ends dim', make('span', 'to'), make('span', 'part'))
    ),
    make('div', 'buttons')
  );
  rows.set(line.id, row);
  return row;
}

function fillRow(line) {
  const row = rows.get(line.id) || makeRow(line);
  const part = line.total ? Math.min(100, 100 * line.done / line.total) : 0;
  row.querySelector('b').textContent = line.name;
  row.querySelector('.to').textContent = line.check ? 'Checking it for scratches' : line.to
      ? line.to
    : [line.jobs.length > 1 && count(line.jobs.length, 'episode'), 'Saving to '
        + shelfOf(line.folder)].filter(Boolean).join(', ');
  row.querySelector('.to').title = line.folder;
  row.querySelector('.part').textContent = line.total ? Math.round(part) + '%' : '';
  row.querySelector('.line').style.setProperty('--done', part + '%');
  row.querySelector('.line').setAttribute('aria-valuenow', Math.round(part));
  row.querySelector('.time').textContent = timeLeft(line);
  const buttons = row.querySelector('.buttons');
  const state = line.item?.state === 'paused' ? 'resume' : 'pause';
  if (buttons.dataset.state !== state) {
    buttons.dataset.state = state;
    buttons.replaceChildren(
      ...(
        line.item ? [act(
                      state, state === 'pause' ? 'Pause' : 'Continue',
                      () => send('home/' + state, {id: line.item.id})
                    )]
                  : []
      ),
      act('close', line.check ? 'Skip the check' : 'Stop and remove', () => remove(row.line))
    );
  }
  row.line = line;
  return row;
}

/** The folder from Settings this is saved in. The whole path shows when the pointer rests on it. */
function shelfOf(folder) {
  const shelves = Object.values(
                          store.status.folders
  ).filter(shelf => !shelf || (folder + '/').startsWith(shelf + '/'));
  const closest = shelves.sort((a, b) => b.length - a.length)[0];
  return closest === undefined ? folder : closest ? closest.split('/').at(-1) : store.status.root;
}

async function remove(line) {
  if (line.check) return send('keep', {id: line.check});
  if (line.errand) return send('errand/remove', {id: line.errand});
  if (line.item) return send('home/remove', {id: line.item.id});
  for (const job of line.jobs) await send('remove', {id: job.id});
}

function act(name, label, action) {
  const element = button('round', icon(name), () => attempt(action));
  element.title = label;
  element.setAttribute('aria-label', label);
  return element;
}

export function drawDownloads(status) {
  const now = lines(status);
  const ids = now.map(line => line.id);
  [...rows.keys()].filter(id => !ids.includes(id)).forEach(id => rows.delete(id));
  const wanted = now.map(line => fillRow(line));
  if (wanted.length !== list.children.length || wanted.some((row, i) => row !== list.children[i]))
    list.replaceChildren(...wanted);
  label.hidden = box.hidden = !wanted.length;
  empty.hidden = wanted.length > 0 || !card.classList.contains('say-empty');
  card.hidden = !wanted.length && empty.hidden;
  const total = now.reduce((sum, line) => sum + line.speed, 0);
  speed.textContent = total ? readable(total) + '/s' : '';
}

/**
 * The same list on every page that shows it. `sayEmpty` keeps one line when nothing is on its way.
 */
export function downloadsCard(sayEmpty = false) {
  card.classList.toggle('say-empty', sayEmpty);
  if (store.status) drawDownloads(store.status);
  return card;
}

/** "2 downloading, 14 MB/s", or empty. */
export function busyText(status) {
  const now = lines(status).filter(line => !line.check);
  const pace = now.reduce((sum, line) => sum + line.speed, 0);
  return now.length ? `${now.length} downloading${pace ? ', ' + readable(pace) + '/s' : ''}` : '';
}
