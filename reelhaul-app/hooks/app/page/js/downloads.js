// The list of downloads, and the form that gives a cloud a new link.
import {send} from './api.js';
import {byId, make, readable} from './dom.js';

let shown = '';

export function drawDownloads(jobs) {
  const latest = JSON.stringify(jobs);
  if (latest === shown) return;
  shown = latest;
  const active = jobs.filter(job => job.state === 'queued' || job.state === 'downloading').length;
  byId('show-downloads').textContent = active ? `Downloads (${active})` : 'Downloads';
  const focused = document.activeElement?.dataset.job;
  byId('jobs').replaceChildren(...(jobs.length ? jobs.map(row) : [make('p', 'row dim', 'Nothing pulled yet.')]));
  if (focused) document.querySelector(`[data-job="${focused}"]`)?.focus();
}

function row(job) {
  const element = make('div', 'row', make('div', 'grow', make('p', 'name', job.name), ...DETAILS[job.state](job)));
  if (job.state === 'done') element.append(make('span', 'ok', job.emby ? 'Saved, sent to Emby' : 'Saved'));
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
    const speed = job.speed ? `, ${readable(job.speed)} per second` : '';
    return [bar, make('p', 'dim', `Saving to ${job.folder}, ${amount}${speed}`)];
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
    result.textContent = 'Added. Press Refresh in your library when it is ready.';
  } catch (error) {
    result.className = 'bad';
    result.textContent = error.message;
  }
}

export function startDownloads() {
  byId('add-link').onsubmit = addLink;
}
