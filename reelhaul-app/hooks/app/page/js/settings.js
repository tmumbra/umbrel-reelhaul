// The window where accounts are connected.
import {send} from './api.js';
import {all, byId} from './dom.js';

const forms = () => all('#settings form');

export function openSettings() {
  if (!byId('settings').open) byId('settings').showModal();
}

export function drawSettings({services, emby_url: embyUrl}) {
  for (const form of forms()) {
    const connected = services[form.dataset.service].set;
    const {key, url} = form.elements;
    key.placeholder = connected ? 'Saved. Paste a new key to change it' : 'Paste your key';
    if (url && !url.value && document.activeElement !== url) url.value = embyUrl;
    if (!form.dataset.busy) showResult(form, 'ok', connected ? 'Connected' : '');
  }
}

function showResult(form, className, text) {
  const result = form.querySelector('[role=status]');
  result.className = className;
  result.textContent = text;
}

async function connect(form) {
  const {key, url} = form.elements;
  const button = form.querySelector('button');
  form.dataset.busy = 'yes';  // keeps an error on screen until the next try
  button.disabled = true;
  showResult(form, 'dim', 'Checking…');
  try {
    await send('connect', {service: form.dataset.service, key: key.value, url: url?.value});
    key.value = '';
    delete form.dataset.busy;
    showResult(form, 'ok', 'Connected');
  } catch (error) {
    showResult(form, 'bad', error.message);
  }
  button.disabled = false;
}

export function startSettings() {
  byId('show-settings').onclick = openSettings;
  for (const form of forms()) {
    form.onsubmit = event => {
      event.preventDefault();
      connect(form);
    };
  }
}
