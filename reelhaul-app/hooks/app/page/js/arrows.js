// The remote of a TV: the arrows go to the nearest thing on the screen, OK presses it, and Back
// goes back.
const SIDES = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
};
// LG and Samsung have their own numbers
const BACK_NAMES = new Set(['GoBack', 'BrowserBack', 'XF86Back', 'Back']),
      BACK_CODES = new Set([461, 10009]);
const TOP = '.top, .player-top, #top';
const CAN = 'a[href], button:not(:disabled), input, select';

const inside = () =>
  document.querySelector('.wall-shade') || document.querySelector('#wall') || document.body;
const seen = element =>
  element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';

/** How far it is to this one, in the direction of the arrow. Infinity if it is not there. */
function distance(from, to, [x, y]) {
  const [ahead, overlap, aside] = x
    ? [x > 0 ? to.left - from.right : from.left - to.right,
        Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top),
        Math.abs((from.top + from.bottom - to.top - to.bottom) / 2)]
    : [y > 0 ? to.top - from.bottom : from.top - to.bottom,
        Math.min(from.right, to.right) - Math.max(from.left, to.left),
        Math.abs((from.left + from.right - to.left - to.right) / 2)];
  if (ahead < -4 || (x && overlap <= 0)) return Infinity;  // sideways stays in its own row
  return Math.max(0, ahead) * 2 + aside * (overlap > 0 ? .3 : 1);
}

export function focusOn(element, calm = true) {
  if (!element) return;
  element.focus({preventScroll: true});
  if (element.closest('.stage, .home .row-of:first-child'))
    return scrollTo({top: 0, behavior: calm ? 'smooth' : 'instant'});
  if (!element.closest('.top'))
    element.scrollIntoView(
      {block: 'center', inline: 'center', behavior: calm ? 'smooth' : 'instant'}
    );
}

function go(side, focusOn) {
  const root = inside(), now = document.activeElement;
  const all = [...root.querySelectorAll(CAN)].filter(seen);
  if (!now || now === document.body || !root.contains(now))
    return focusOn(
      all.find(each => each.matches('.first')) || all.find(each => each.matches('.card-of, .go'))
      || all.find(each => !each.closest(TOP)) || all[0]
    );
  const from = now.getBoundingClientRect(), top = now.closest(TOP);
  let best = null, least = Infinity;
  const look = list => list.forEach(each => {
    const far = each === now ? Infinity : distance(from, each.getBoundingClientRect(), side);
    if (far < least) (best = each), (least = far);
  });
  look(all.filter(each => Boolean(each.closest(TOP)) === Boolean(top && side[0])));
  if (!best && !side[0]) look(all);  // the menu on top is always there, so it comes last
  focusOn(best);
}

let keys = false;  // the viewer holds a remote, not a mouse
addEventListener('pointerdown', () => (keys = false), true);

/** On a new page the remote is on its main button at once, so OK plays. */
export function begin() {
  if (keys)
    focusOn(
      document.querySelector('#content .first') || document.querySelector('#content .grid a'), false
    );
}

export function startArrows(back, land = focusOn) {
  addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (BACK_NAMES.has(event.key) || BACK_CODES.has(event.keyCode)) {
      event.preventDefault();
      if (document.querySelector('#player, #wall')) dispatchEvent(
          new KeyboardEvent('keydown', {key: 'Escape'}));
      else back();
      return;
    }
    keys = true;
    if (event.key === 'Enter' && document.activeElement === document.body
        && !document.querySelector('#player, #wall')) return document.querySelector(
        '#content .first')?.click();
    const side = SIDES[event.key], {activeElement: now} = document;
    if (!side || document.querySelector('#player')) return;
    if (now.matches('input, textarea, [role=slider]') && side[0]) return;  // moves in the text
    event.preventDefault();
    go(side, land);
  });
}
