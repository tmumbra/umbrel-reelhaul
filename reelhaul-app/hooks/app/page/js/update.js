// A newer Reelhaul: one line on Overview, with the one button that gets it.
import {icon} from './art.js';
import {button, make} from './dom.js';
import {chooseUpdate} from './mac.js';
import {store} from './store.js';

const LATER = 'update-later';

/** On a Mac the app updates itself. On Umbrel the update comes from the app store, as for every app there. */
export function updateLine(place) {
  const {update} = store.status;
  const shown = place.dataset.version || '';
  const wanted = update && localStorage.getItem(LATER) !== update.version ? update.version : '';
  if (shown === wanted) return;
  place.dataset.version = wanted;
  if (!wanted) return place.replaceChildren();
  const later = button('', 'Later', () => {
    localStorage.setItem(LATER, update.version);
    place.dataset.version = '';
    place.replaceChildren();
  });
  let get;
  if (chooseUpdate) {
    get = button('main', 'Update', () => {
      get.disabled = later.disabled = true;
      get.textContent = 'Updating…';
      chooseUpdate(update.version);
    });
  } else {
    get = make('a', 'button main', 'App Store');
    get.href = `${location.protocol}//${location.hostname}/community-app-store/reelhaul/reelhaul-app`;
    Object.assign(get, {target: '_blank', rel: 'noreferrer'});
  }
  place.replaceChildren(make('div', 'update', icon('up'), make('p', 'grow', make('b', '', `Reelhaul ${update.version} is out.`), ' ', update.notes || 'Your settings and downloads stay as they are.'),
    later, get));
}
