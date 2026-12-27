// What plays on another screen, with its buttons: on the Mac for a Chromecast, on a phone for both.
import {send} from './api.js';
import {icon} from './art.js';
import {button, make} from './dom.js';
import {cover} from './pictures.js';
import {store} from './store.js';

export const clock = seconds => {
  const all = Math.max(0, Math.floor(seconds || 0));
  const [hours, minutes, rest] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  return (hours ? `${hours}:${String(minutes).padStart(2, '0')}` : minutes) + ':'
      + String(rest).padStart(2, '0');
};

/** A thin line to slide on. `slide` is called while it moves, and `set` when it is let go. */
export function slider(label, set, slide = () => {}) {
  const line = make('input', 'slide');
  Object.assign(line, {type: 'range', min: 0, max: 1000, value: 0});
  line.setAttribute('aria-label', label);
  line.show = part => {
    if (line.held) return;
    line.value = Math.round(1000 * Math.min(1, Math.max(0, part || 0)));
    line.style.setProperty('--done', line.value / 10 + '%');
  };
  line.oninput = () => {
    line.held = true;
    line.style.setProperty('--done', line.value / 10 + '%');
    slide(line.value / 1000);
  };
  line.onchange = () => {
    line.held = false;
    set(line.value / 1000);
    line.blur();  // the arrow keys belong to the film again
  };
  return line;
}

/** One card that is kept: `show` gets what plays now, or null. */
export function remoteCard() {
  const card = make('section', 'card remote');
  card.hidden = true;
  let now = null, drawn = '', since = 0;
  const order = (what, value) => {
    if (what === 'play' || what === 'pause') now.paused = what === 'pause';
    tick();
    return send('remote', {do: what, value}).catch(() => {});
  };
  const press = (name, label, action) => {
    const element = button('round', typeof name === 'string' ? icon(name) : name, action);
    element.title = label;
    element.setAttribute('aria-label', label);
    return element;
  };
  const at = () => Math.min(
    now.duration || 1e9,
    now.at + (now.paused || now.state !== 'playing' ? 0 : (Date.now() - since) / 1000)
  );
  const title = make('b'), said = make('p', 'dim'), passed = make('span', 'dim'),
        left = make('span', 'dim');
  const line = slider(
    'Place in the film',
    part => ((now.at = part * now.duration), (since = Date.now()), order('seek', now.at)),
    part => (passed.textContent = clock(part * now.duration))
  );
  const play = press('pause', 'Pause', () => {
    order(now.paused ? 'play' : 'pause');
  });
  const sound = slider('Volume', part => order('volume', part));
  sound.classList.add('sound');
  const stop = press('close', 'Stop', () => order('stop').then(() => show(null)));
  const move = make(
    'div', 'moves', press('back10', '10 seconds back', () => jump(-10)), play,
    press('ahead10', '10 seconds ahead', () => jump(10))
  );
  const jump = by => {
    now.at = Math.max(0, at() + by);
    since = Date.now();
    order(by < 0 ? 'back' : 'ahead');
  };
  const place = make('div', 'place', passed, line, left);
  function tick() {
    if (!now) return;
    const {duration, state, paused} = now;
    const playing = state === 'playing';
    place.hidden = !duration || !playing;
    move.hidden = !playing;
    sound.hidden = !playing || now.fixed;
    move.firstChild.hidden = move.lastChild.hidden = now.live;
    line.show(at() / duration);
    if (!line.held) passed.textContent = clock(at());
    left.textContent = '-' + clock(duration - at());
    play.replaceChildren(icon(paused ? 'play' : 'pause'));
    play.title = paused ? 'Play' : 'Pause';
    play.setAttribute('aria-label', play.title);
  }
  function show(next) {
    now = next && {...next};
    since = Date.now();
    card.hidden = !now;
    if (!now) return (drawn = '');
    const file = store.files.find(each => each.key === now.key);
    if (drawn !== now.title + now.key + !file) {
      drawn = now.title + now.key + !file;
      card.replaceChildren(
        cover('mini', file?.title || now.title, file ? [file] : [], file),
        make('div', 'grow', title, said), move, sound, stop, place
      );
    }
    title.textContent = now.title;
    said.textContent = now.said || (now.where === 'cast' ? `On ${now.screen}` : 'On the Mac');
    said.className = now.state === 'problem' ? 'bad' : 'dim';
    sound.show(now.volume);
    tick();
  }
  setInterval(() => !card.hidden && tick(), 1000);
  return {card, show};
}
