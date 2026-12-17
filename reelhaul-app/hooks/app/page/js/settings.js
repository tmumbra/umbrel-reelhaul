// Settings: one line for each account. Only one is open at a time.
import {send} from './api.js';
import {all, byId} from './dom.js';

const accounts = () => all('#settings details[data-service]');

/** Open Settings, with one account open if it is named. */
export function openSettings(service) {
  for (const account of accounts()) account.open = account.dataset.service === service;
  if (!byId('settings').open) byId('settings').showModal();
}

export function drawSettings({services, emby_url: embyUrl}) {
  for (const account of accounts()) {
    const connected = services[account.dataset.service].set;
    const {key, url} = account.querySelector('form').elements;
    const state = account.querySelector('.state');
    state.textContent = connected ? 'Connected' : 'Not connected';
    state.classList.toggle('on', connected);
    key.placeholder = connected ? 'Paste a new key to change it' : 'Paste your key';
    if (url && !url.value && document.activeElement !== url) url.value = embyUrl;
  }
}

async function connect(account) {
  const form = account.querySelector('form');
  const {key, url} = form.elements;
  const button = form.querySelector('button');
  const result = form.querySelector('[role=status]');
  const show = (className, text) => {
    result.className = className;
    result.textContent = text;
  };
  button.disabled = true;
  show('dim', 'Checking…');
  try {
    await send('connect', {service: account.dataset.service, key: key.value, url: url?.value});
    key.value = '';
    show('', '');
    account.open = false;  // its line now says Connected
  } catch (error) {
    show('bad', error.message);
  }
  button.disabled = false;
}

export function startSettings() {
  for (const account of accounts()) {
    account.querySelector('form').onsubmit = event => {
      event.preventDefault();
      connect(account);
    };
  }
}
