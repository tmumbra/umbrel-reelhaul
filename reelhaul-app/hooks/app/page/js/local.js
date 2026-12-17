// Local: the field for a magnet, the videos that are arriving, and its settings.
import {send} from './api.js';
import {all, byId, count, make, readable} from './dom.js';
import {cover} from './pictures.js';

const SPEEDS = {night: 'Fast at night', fast: 'Always fast', slow: 'Always slow'};
const VPNS = {'': 'No VPN', proton: 'Proton VPN', mullvad: 'Mullvad', airvpn: 'AirVPN', nord: 'NordVPN',
  surfshark: 'Surfshark', other: 'Other'};
const tiles = new Map();  // id -> the tile of an arriving video
let home = {on: false, items: []};
const landed = new Map(); // id -> the time it finished, for the moment it is shown
const LANDING = 2600;
let chosenVpn = null;     // chosen in the list, but not connected yet

// ---------- arriving videos ----------
const isLanding = item => Date.now() - (landed.get(item.id) || 0) < LANDING;
const arriving = () => home.items.filter(item => item.state !== 'done' || isLanding(item)).reverse();

/** True for a file of a video that is being shown as it lands. */
export const landing = file => home.items.some(item => isLanding(item) && item.files.includes(file.key.slice(6)));

/** Tiles for what is on its way, in the order it was added. */
export const arrivingTiles = () => arriving().map(tileOf);

function tileOf(item) {
  if (!tiles.has(item.id)) {
    const icon = cover('icon', item.name, []);
    icon.append(make('span', 'veil'));
    const tile = make('button', 'tile', icon, make('b'), make('span', 'dim details'), make('span', 'dim folder-name'));
    tile.dataset.tile = 'home:' + item.id;
    tiles.set(item.id, tile);
  }
  const tile = tiles.get(item.id);
  tile.querySelector('b').textContent = tile.title = item.name;
  tile.querySelector('.details').textContent = shortState(item);
  tile.querySelector('.veil').style.setProperty('--done', (item.state === 'done' ? 100 : item.total ? 100 * item.done / item.total : 0) + '%');
  tile.classList.toggle('landed', item.state === 'done');
  tile.classList.toggle('stopped', item.state === 'error' || item.state === 'asking');
  tile.onclick = () => (item.state === 'downloading' || item.state === 'waiting' || item.state === 'paused'
    ? act(item.state === 'paused' ? 'resume' : 'pause', item)
    : item.state !== 'done' && byId('downloads').showModal());
  return tile;
}

function shortState({state, done, total, speed}) {
  if (state === 'done') return 'Home';
  if (state === 'error') return 'Needs you';
  if (state === 'asking') return 'Movie or show?';
  if (state === 'paused') return 'Paused';
  if (home.waiting) return home.vpn ? 'Waiting for VPN' : 'Starting';
  if (!total) return 'Finding it';
  return speed ? timeLeft((total - done) / speed) : 'Waiting';
}

function timeLeft(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes > 90 ? Math.round(minutes / 60) + ' hours left' : minutes + ' min left';
}

const act = (action, item, more = {}) => send('home/' + action, {id: item.id, ...more});

// ---------- the same videos in the Downloads window ----------
export function homeCards() {
  return home.items.map(item => {
    const card = make('div', 'card', make('p', 'name', item.name));
    const button = (text, action, more) => {
      const element = make('button', '', text);
      element.dataset.job = item.id + text;
      element.onclick = () => act(action, item, more).catch(error => card.append(make('p', 'bad', error.message)));
      return element;
    };
    if (item.state === 'done') {
      card.append(...item.files.slice(0, 3).map(path => make('p', 'dim', path)));
      if (item.files.length > 3) card.append(make('p', 'dim', `and ${count(item.files.length - 3, 'file')} more`));
      card.append(make('p', 'ok', item.emby ? 'Saved, sent to Emby' : 'Saved'));
      return card;
    }
    if (item.state === 'asking') {
      card.append(make('p', 'dim', 'Movie or TV show?'),
        make('div', 'pair', button('Movie', 'answer', {kind: 'movie'}), button('TV show', 'answer', {kind: 'tv'})));
      return card;
    }
    if (item.state === 'error') {
      card.append(make('p', 'bad', item.error));
    } else {
      const bar = make('progress');
      bar.setAttribute('aria-label', 'Progress of ' + item.name);
      if (item.total) Object.assign(bar, {max: item.total, value: item.done});
      const amount = item.total ? `${readable(item.done) || '0 MB'} of ${readable(item.total)}, ` : '';
      card.append(bar, make('p', 'dim', amount + shortState(item).toLowerCase().replace('vpn', 'VPN')));
    }
    const other = {error: ['Try again', 'retry'], paused: ['Continue', 'resume']}[item.state] || ['Pause', 'pause'];
    card.append(make('div', 'pair', button(...other), button('Remove', 'remove')));
    return card;
  });
}

// ---------- settings ----------
function drawChoice(id, value, shown) {
  const box = byId(id);
  box.querySelector('.state').textContent = shown;
  box.querySelectorAll('.options button').forEach(button =>
    button.setAttribute('aria-pressed', button.dataset.value === value));
}

function drawSettings() {
  const vpn = chosenVpn ?? home.vpn;
  const asking = chosenVpn !== null && chosenVpn !== home.vpn;
  byId('home-on').checked = home.on;
  byId('home-more').classList.toggle('shut', !home.on);
  byId('vpn-key').classList.toggle('shut', !asking);
  byId('vpn-name').textContent = vpn === 'other' ? 'VPN' : VPNS[vpn] || '';
  drawChoice('vpn', vpn, !vpn ? 'Choose' : vpn === 'other' && !asking ? 'Connected' : VPNS[vpn]);
  drawChoice('speed', home.speed, SPEEDS[home.speed]);
  byId('home-said').textContent = !home.on ? 'Paste a link, and the movie comes home.'
    : asking ? 'Paste your key to finish.'
      : home.vpn ? 'Your home address is hidden. If the VPN stops, downloads stop.'
        : 'Without a VPN, others can see your home address.';
}

function startChoice(id, names, choose) {
  const box = byId(id);
  box.querySelector('.options').append(...Object.entries(names).map(([value, name]) => {
    const button = make('button', '', name);
    button.type = 'button';
    button.dataset.value = value;
    button.onclick = () => {
      box.open = false;
      choose(value);
    };
    return button;
  }));
}

const change = settings => send('home', settings).catch(error => { byId('home-said').textContent = error.message; });

async function connectVpn(event) {
  event.preventDefault();
  const {key} = event.target.elements;
  const result = event.target.querySelector('[role=status]');
  try {
    await send('home', {vpn: chosenVpn, key: key.value});
    key.value = result.textContent = '';
    chosenVpn = null;
    drawSettings();
  } catch (error) {
    result.textContent = error.message;
  }
}

/** Pasting works anywhere on the Local page, not only in the field. */
function pasteAnywhere(event) {
  const field = byId('magnet');
  const typing = event.target.closest?.('input, textarea');
  if (byId('magnet-form').hidden || typing || document.querySelector('dialog[open]')) return;
  field.value = event.clipboardData.getData('text');
  pasted();
}

async function pasted() {
  const field = byId('magnet');
  const link = field.value.trim();
  const said = byId('magnet-said');
  said.textContent = '';
  if (!/^magnet:\?/i.test(link)) {
    if (link.length > 8) said.textContent = 'That link does not work here. It must start with magnet.';
    return;
  }
  try {
    await send('add', {url: link, source: 'local'});
    field.value = '';
    field.placeholder = 'Got it';
    setTimeout(() => { field.placeholder = 'Paste a link'; }, 2500);
  } catch (error) {
    said.textContent = error.message;
  }
}

export function drawLocal(status) {
  for (const item of status.items) {
    const before = home.items.find(each => each.id === item.id);
    if (item.state === 'done' && before && before.state !== 'done') landed.set(item.id, Date.now());
  }
  home = status;
  const known = new Set(home.items.map(item => item.id));
  [...tiles.keys()].filter(id => !known.has(id)).forEach(id => tiles.delete(id));
  drawSettings();
}

export function startLocal() {
  startChoice('vpn', VPNS, value => {
    chosenVpn = value && value !== home.vpn ? value : null;
    if (!value && home.vpn) change({vpn: ''});
    drawSettings();
  });
  startChoice('speed', SPEEDS, speed => change({speed}));
  byId('home-on').onchange = event => change({on: event.target.checked});
  byId('vpn-form').onsubmit = connectVpn;
  byId('magnet').oninput = pasted;
  document.addEventListener('paste', pasteAnywhere);
  byId('magnet-form').onsubmit = event => event.preventDefault();
  all('#settings [data-close]').forEach(button => button.addEventListener('click', () => { chosenVpn = null; }));
}
