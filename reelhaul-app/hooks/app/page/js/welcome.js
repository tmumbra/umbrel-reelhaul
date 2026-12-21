// The first visit: three steps, then out of the way for good.
import {button, make} from './dom.js';
import {chooseRoot} from './mac.js';
import {chooseSources} from './sources.js';
import {here, store} from './store.js';

const DONE = 'welcomed';

/** Hidden once it was closed, or once Reelhaul has been used. */
export function welcomeCard() {
  const {status} = store;
  const used = Object.keys(status.search.sources).length && (status.home.items.length || store.files.some(file => file.source === 'Local'));
  if (localStorage.getItem(DONE) || used) return make('div');
  const card = make('section', 'card welcome');
  const close = button('', 'Done', () => {
    localStorage.setItem(DONE, 'yes');
    card.remove();
  });
  const step = (number, name, text, ready, ...buttons) => make('div', '',
    make('p', ready ? 'state on' : 'state', ready ? `Step ${number}, done` : `Step ${number}`), make('b', '', name), make('p', 'dim', text), ...buttons);
  const sources = Object.keys(status.search.sources).length > 0, got = status.home.items.length > 0;
  const find = make('a', sources && !got ? 'button main' : 'button', 'Open Downloads');  // only the next step stands out
  find.href = '#download';
  card.append(make('div', 'beside', make('div', '', make('h2', '', 'Welcome to Reelhaul'), make('p', 'dim', 'Three steps, about a minute. Nothing is downloaded until you choose it.')), close),
    make('div', 'steps',
      step(1, 'Where things go', `Everything is saved in ${status.root} on ${here()}, sorted into Movies, TV shows, Music and Other.`, true,
        ...(chooseRoot ? [button('', 'Change', chooseRoot)] : [])),
      step(2, 'Where to search', 'Choose two or three sources. You can change them any time in Settings.', sources,
        button(sources ? '' : 'main', 'Choose', () => chooseSources())),
      step(3, 'Get something', 'Type a title on Downloads and press Return, or paste a link anywhere.', got, find)));
  return card;
}
