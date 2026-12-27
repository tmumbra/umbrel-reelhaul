// Search: the sign glides open where it stands, what is found drops under it, and the page stays
// where it is.
import {icon} from './art.js';
import {button, byId, make} from './dom.js';

let open = false, asked = 0, sign, box, field, drop, find;
/** As tall as what is in it, up to what the look allows. It glides there from the height it has. */
function show() {
  const before = drop.offsetHeight;
  drop.style.height = 'auto';
  const wanted = open && drop.children.length ? drop.offsetHeight : 0;
  drop.style.height = `${before}px`;
  void drop.offsetHeight;
  drop.style.height = `${wanted}px`;
}

const hits = () => [...drop.querySelectorAll('.hit')];

/** The same letters without signs, so "carry on" finds "Carry-On". */
const plain = text => text.toLowerCase().normalize('NFD').replace(
                                                           /[\u0300-\u036f’'.:!?,-]/g, ''
).replace(/\s+/g, ' ').trim();
/**
 * A name that begins with these letters comes first, then one with a word that does, then the
 * rest. 9 is not found.
 */
export function rank(name, words) {
  const text = plain(name), wanted = plain(words);
  return !wanted                  ? 9
    : text.startsWith(wanted)     ? 0
    : text.includes(' ' + wanted) ? 1
    : text.includes(wanted)       ? 2
                                  : 9;
}

function where() {
  const from = sign.getBoundingClientRect(), base = box.offsetParent.getBoundingClientRect();
  Object.assign(box.style, {left: `${from.left - base.left}px`, width: `${from.width}px`});
}

export function shutSeek(quietly = false) {
  if (!open) return;
  open = false;
  asked += 1;
  document.body.classList.remove('seeking');
  field.blur();
  field.tabIndex = -1;
  where();
  show();
  if (!quietly) sign.focus({preventScroll: true});
}

function openSeek() {
  if (open) return;
  box.style.transition = 'none';
  where();
  void box.offsetWidth;
  box.style.transition = '';
  open = true;
  document.body.classList.add('seeking');
  Object.assign(box.style, {left: '', width: ''});
  field.value = '';
  field.tabIndex = 0;
  drop.replaceChildren();
  field.focus({preventScroll: true});
  show();
}

async function look() {
  const words = field.value.trim(), number = ++asked, found = words ? await find(words) : [];
  if (number !== asked || !open) return;
  const list = Array.isArray(found) ? found.map(({name, text, picture, take}) => {
    const hit = button('hit', '', () => {
      take(hit.querySelector('.cover'));
      shutSeek(true);
    });
    hit.append(picture, make('span', '', make('em', '', name), make('small', '', text)));
    return hit;
  }) : [found];
  drop.replaceChildren(...(
    list.length ? list
      : words   ? [make('p', '', 'These aren’t the films you’re looking for')]
                : []
  ));
  drop.scrollTop = 0;
  show();
}

function keys(event) {
  if (!open) return;
  const list = hits(), now = list.indexOf(document.activeElement), to = element => {
    event.preventDefault();
    element?.focus({preventScroll: true});
    element?.scrollIntoView?.({block: 'nearest'});
  };
  event.stopImmediatePropagation();  // the page under it does not hear these
  if (event.key === 'Escape') return event.preventDefault(), shutSeek();
  if (event.key === 'ArrowDown') return to(list[now + 1] || list[now] || field);
  if (event.key === 'ArrowUp') return to(now > 0 ? list[now - 1] : field);
  if (event.key === 'Enter' && document.activeElement === field)
    return event.preventDefault(), (list[0] || drop.querySelector('button'))?.click();
  // whoever types goes on with the word
  if (now >= 0 && (event.key === 'Backspace'
      || (event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey)))
    field.focus();
}

export const seeking = () => open;
/** `finds` gives what fits these words, or one element that says something else. */
export function startSeek(place, finds) {
  find = finds;
  sign = button('sign round', icon('search'), openSeek);
  sign.title = 'Search';
  sign.setAttribute('aria-label', 'Search');
  field = Object.assign(make('input'), {
    type: 'search',
    placeholder: 'Search',
    autocomplete: 'off',
    spellcheck: false,
    tabIndex: -1,
    oninput: look
  });
  field.setAttribute('aria-label', 'Search');
  box = make('label', '', icon('search'), field);
  box.id = 'seek';
  drop = make('div');
  drop.id = 'drop';
  place.append(sign);
  byId('top').append(box, drop);
  addEventListener('keydown', keys, true);
  addEventListener(
    'pointerdown', event => open && !event.target.closest('#seek, #drop') && shutSeek(true)
  );
  addEventListener('resize', show);
}
