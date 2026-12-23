// Where else to watch: the address for a phone or a TV, with its code, and the Chromecasts at home.
import {send} from './api.js';
import {button, make} from './dom.js';
import {code} from './qr.js';
import {store} from './store.js';

/** On an Umbrel the page knows best how this home calls it. */
export function shareLink() {
  const {share, mac} = store.status;
  if (mac || !share.port) return share;
  const name = `${location.hostname}:${share.port}`;
  return {...share, name, link: 'http://' + name, number: ''};
}

/** The address, to press. */
export function shareAddress() {
  const {name, link} = shareLink();
  const element = make('a', 'address', name);
  Object.assign(element, {href: link, target: '_blank', rel: 'noreferrer'});
  return element;
}

/** Copies the address, and says so for a moment. */
export function copyButton(text = shareLink().link, className = '') {
  const go = button(className, 'Copy', async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {  // a page without encryption may not use the clipboard in the new way
      const field = Object.assign(make('textarea'), {value: text});
      go.after(field);
      field.select();
      document.execCommand('copy');
      field.remove();
    }
    go.textContent = 'Copied';
    setTimeout(() => (go.textContent = 'Copy'), 2000);
  });
  return go;
}

/** The code, the address and Copy, one under the other. */
export function shareCard() {
  const {link, number} = shareLink();
  return make('div', 'share-card', code(number || link), shareAddress(), copyButton());
}

export const findScreens = () => send('cast/devices');
