// The window with downloads, and the form that gives a cloud a new link.
import {send} from './api.js';
import {homeCards} from './local.js';
import {byId, count, make, readable} from './dom.js';

let shown = '';

export function drawDownloads({jobs, home}) {
  const latest = JSON.stringify([jobs, home]);
  if (latest === shown) return;
  shown = latest;
  const active = jobs.filter(job => job.state === 'queued' || job.state === 'downloading').length
    + home.items.filter(item => item.state !== 'done').length;
  byId('active').textContent = active;
  byId('active').hidden = !active;
  const focused = document.activeElement?.dataset.job;
  const nothing = make('p', 'card dim', 'Nothing here yet. Choose a movie, then pull it.');
  byId('jobs').replaceChildren(...(jobs.length + home.items.length ? [...homeCards(), ...jobs.map(row)] : [nothing]));
  if (focused) document.querySelector(`[data-job="${focused}"]`)?.focus();
}

function row(job) {
  const element = make('div', 'card', make('p', 'name', job.name), ...DETAILS[job.state](job));
  if (job.state === 'done') element.append(make('p', 'ok', job.emby ? 'Saved, sent to Emby' : 'Saved'));
  if (job.state === 'error' || job.note) element.append(retryButton(job));
  return element;
}

const DETAILS = {
  queued: job => [make('p', 'dim', job.error ? job.error + '. Trying again soon.' : 'Waiting, from ' + job.source)],

  error: job => [make('p', 'bad', job.error), make('p', 'dim', `Nothing was deleted from ${job.source}.`)],

  downloading(job) {
    const bar = make('progress');
    bar.setAttribute('aria-label', 'Progress of ' + job.name);
    if (job.total) {
      bar.max = job.total;
      bar.value = job.done;
    }
    const amount = (readable(job.done) || 'starting') + (job.total ? ' of ' + readable(job.total) : '');
    return [bar, make('p', 'dim', `Saving to ${job.folder}, ${amount}${timeLeft(job)}`)];
  },

  done(job) {
    const lines = job.files.map(file => make('p', 'dim', file));
    const cloud = `${job.gone ? 'Deleted from' : 'Kept on'} ${job.source}.`;
    lines.push(make('p', job.note ? 'bad' : 'dim', job.note || cloud));
    if (!/^(Movies|TV)\//.test(job.files[0] || '')) {
      lines.push(make('p', 'dim', 'Emby shows this folder after you add it as a library there.'));
    }
    return lines;
  },
};

function timeLeft({total, done, speed}) {
  if (!total || !speed) return '';
  const minutes = Math.ceil((total - done) / speed / 60);
  const time = minutes > 90 ? count(Math.round(minutes / 60), 'hour') : count(minutes, 'minute');
  return `, about ${time} left`;
}

function retryButton(job) {
  const button = make('button', '', 'Try again');
  button.dataset.job = job.id;
  button.onclick = async () => {
    button.disabled = true;
    try {
      await send('retry', {id: job.id});
    } catch (error) {
      button.replaceWith(make('p', 'bad', error.message));
    }
  };
  return button;
}

async function addLink(event) {
  event.preventDefault();
  const {url, source} = event.target.elements;
  const result = byId('link-result');
  result.className = 'dim';
  result.textContent = 'Adding…';
  try {
    await send('add', {url: url.value, source: source.value});
    url.value = '';
    result.textContent = 'Added. Choose Refresh in the menu when it is ready.';
  } catch (error) {
    result.className = 'bad';
    result.textContent = error.message;
  }
}

export function startDownloads() {
  byId('add-link').onsubmit = addLink;
}
