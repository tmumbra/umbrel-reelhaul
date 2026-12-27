// The first visit: three steps, then out of the way for good.
import {icon} from './art.js';
import {button, make} from './dom.js';
import {chooseRoot} from './mac.js';
import {chooseSources} from './sources.js';
import {store} from './store.js';

const DONE = 'welcomed';

const hasSources = () => Object.keys(store.status.search.sources).length > 0;
const hasFilms = () =>
  store.status.home.items.length > 0 || store.files.some(file => file.source === 'Local');
/** All steps are done, or somebody knew the way already. */
export const isSettled = () => Boolean(localStorage.getItem(DONE)) || (hasSources() && hasFilms());

/** Which steps are done, to know when the guide has to be drawn again. */
export const stepsDone = () => [hasSources(), hasFilms()];

/** It leaves by itself after the last step. */
export function welcomeCard() {
  if (isSettled()) return make('div');
  const card = make('section', 'card welcome');
  const close = button('quiet', 'I know my way', () => {
    localStorage.setItem(DONE, 'yes');
    dispatchEvent(new Event('settled'));
  });
  // only the next step has a loud button
  const sources = hasSources(), got = hasFilms(), next = !sources ? 2 : 3;
  const step = (number, text, ready, ...buttons) => make(
    'li', ready ? 'ready' : '', make('span', 'number', ready ? icon('check') : String(number)),
    make('span', 'grow', text), ...buttons
  );
  const find = Object.assign(
    make('a', next === 3 ? 'button main' : 'button quiet', 'Open Downloads'), {href: '#download'}
  );
  card.append(
    make('div', 'beside', make('h2', '', 'Welcome aboard'), close),
    make(
      'ol', '',
      step(
        1, 'A home for your movies', true,
        ...(chooseRoot ? [button('quiet', 'Change', chooseRoot)] : [])
      ),
      step(
        2, 'Places to look for them', sources,
        ...(sources ? [] : [button('main', 'Choose', () => chooseSources())])
      ),
      step(3, 'The first one to bring home', got, ...(got ? [] : [find]))
    )
  );
  return card;
}
