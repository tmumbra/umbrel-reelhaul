// Settings: calm rows. Every change is saved at once.
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, checkbox, make, segmented, toggle} from './dom.js';
import {activeDownloads} from './downloads.js';
import {chooseRoot} from './mac.js';
import {ask, attempt, notice} from './notice.js';
import {chooseSources} from './sources.js';
import {KINDS, here, store} from './store.js';
import {setTheme, theme} from './theme.js';

const SERVICES = {
  putio: {name: 'Put.io', text: 'Cloud storage', steps: [
    ['Open ', ['app.put.io/oauth', 'https://app.put.io/oauth'], ' and create an app.'], ['Select its key icon and copy the OAuth token.'], ['Paste it here.']]},
  offcloud: {name: 'Offcloud', text: 'Cloud storage', steps: [
    ['Open ', ['your Offcloud account', 'https://offcloud.com/#/account'], '.'], ['Copy the API key.'], ['Paste it here.']]},
  emby: {name: 'Emby', text: 'Media server', steps: [
    ['In Emby, open Settings, Advanced, API Keys.'], ['Copy the key for Reelhaul, or create a new one.'], ['Paste it here. Leave the address as it is.']]},
};
const SPEEDS = {fast: ['Full', 'No speed limit'], night: ['Scheduled', 'Full speed from 00:00 to 07:00'], slow: ['Limited', 'Reduced speed at all times']};
const VPNS = {'': 'None', proton: 'Proton', mullvad: 'Mullvad', other: 'Other'};
let drawn = '';

const settingsOf = ({services, folders, folder_list: list, clean_cloud: clean, notify, updates, home, search, missing, subtitles, share, feed}) =>
  JSON.stringify([Object.values(services).map(each => each.set), folders, list, clean, notify, updates, home.on, home.speed, home.vpn, search, missing, subtitles.languages, share, feed]);

/** A feed is named by its site, so its private address stays off the screen. */
const feedName = url => {
  try {
    return 'From ' + new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Feed';
  }
};

/** Paste a feed link, or remove it. */
function chooseFeed() {
  const url = input('url', 'url', 'Paste a feed link', store.status.feed.url);
  const leave = store.status.feed.url && button('', 'Remove', () => attempt(async () => {
    await send('feed', {url: ''});
    byId('dialog').close();
  }));
  form('Feed', [['Open the site where you follow shows, and copy its feed link (RSS).'], ['Paste it here. What appears in the feed from now on downloads by itself.']],
    [url], async ({url: field}) => send('feed', {url: field.value}), undefined, leave, 'Save');
}

/** Where a TV, tablet or phone in the same home finds the films. */
const shareText = ({on, port}) => (on && port ? `Open reelhaul.local${port === 80 ? '' : ':' + port} on a TV, iPad or phone` : 'Watch your films on a TV, iPad or phone at home');

export function showSettings() {
  const {status} = store;
  drawn = settingsOf(status);
  const {home, folders, services, root, search} = status;
  const speedText = make('p', 'dim', SPEEDS[home.speed][1]);
  const vpn = home.vpn in VPNS ? home.vpn : 'other';
  const vpnText = make('p', 'dim', home.vpn ? 'Your IP address is hidden' : 'Your IP address is visible');
  const speeds = segmented('Speed', Object.entries(SPEEDS).map(([value, [name]]) => [value, name]), home.speed, speed => {
    speedText.textContent = SPEEDS[speed][1];
    attempt(() => send('home', {speed}));
  });
  const vpns = segmented('VPN', Object.entries(VPNS), vpn, value => {
    if (value === '') attempt(() => send('home', {vpn: ''}));
    else connectVpn(value, () => vpns.show(vpn));
  });
  const option = (name, label) => toggle(label, status[name], on => attempt(() => send('options', {[name]: on})));
  const folderRows = chooseRoot
    ? [row('folder', 'Save to', `${root}, sorted into ${Object.values(folders).join(', ')}`, button('', 'Change', changeRoot))]
    : Object.entries(KINDS).map(([kind, {name}]) => row(kind, name, root + ' / ' + folders[kind].replaceAll('/', ' / ') + (kind === 'other' ? ', for books and everything else' : ''),
      button('', 'Change', () => chooseFolder(kind))));
  byId('content').replaceChildren(make('div', 'settings',
    make('div', 'head', make('h1', '', 'Settings'), make('p', 'dim', 'Changes are saved automatically')),
    ...group('Downloads', ...folderRows,
      row('search', 'Search sources', Object.values(search.sources).join(', ') || 'None selected', button('', 'Change', () => chooseSources())),
      row('list', 'Feed', status.feed.problem || (status.feed.url ? feedName(status.feed.url) : 'New items in a feed you paste download by themselves'),
        button('', status.feed.url ? 'Change' : 'Add', chooseFeed)),
      row('quality', 'Preferred quality', 'Shown first in the results', segmented('Preferred quality',
        ['2160p', '1080p', '720p'].map(each => [each, each]), search.quality, quality => attempt(() => send('options', {quality})))),
      ...(status.mac ? [] : [row('download', 'Local downloads', `Download links directly to ${here()}`, toggle('Local downloads', home.on, on => attempt(() => send('home', {on}))))]),
      row('gauge', 'Speed', speedText, speeds),
      ...(status.mac ? [] : [row('shield', 'VPN', vpnText, vpns)]),
      ...(services.putio.set || services.offcloud.set ? [row('cloud', 'Delete from cloud after download', `Only when the copy on ${here()} is complete`, option('clean_cloud', 'Delete from cloud after download'))] : [])),
    ...group('Library',
      row('tv', 'Missing episodes', 'Compares your shows with the episode lists of TVmaze', option('missing', 'Missing episodes')),
      ...(services.emby.set ? [row('captions', 'Automatic subtitles', status.subtitles.languages.map(languageName).join(', ') || 'None selected', button('', 'Change', chooseLanguages))] : [])),
    ...group('Accounts', ...Object.entries(SERVICES).map(([service, {name, text}]) => {
      const {set} = services[service];
      return row(service === 'emby' ? 'tv' : 'cloud', name, make('span', set ? 'state on' : 'state', set ? 'Connected' : text),
        button('', set ? 'Manage' : 'Connect', () => connect(service)));
    })),
    ...group('App',
      row('bell', 'Notifications', 'When a title is ready, or a download stops', option('notify', 'Notifications')),
      ...(status.share?.ready ? [row('airplay', 'Share to TV', shareText(status.share), toggle('Share to TV', status.share.on, on => attempt(() => send('share', {on}))))] : []),
      row('up', 'Updates', `Reelhaul ${status.running}. Tells you when a new version is out`, option('updates', 'Updates')),
      row('sun', 'Theme', 'Light or dark', segmented('Theme', [['day', 'Light'], ['night', 'Dark']], theme(), setTheme)))));
}

/** Draws the page again only if a setting changed, so nothing moves under the pointer. */
export function refreshSettings() {
  if (settingsOf(store.status) !== drawn) showSettings();
}

const group = (name, ...rows) => [make('h2', '', name), make('section', 'card', ...rows)];

function row(picture, name, text, ...end) {
  const said = typeof text === 'string' ? make('p', 'dim', text) : text;
  return make('div', 'row', ...(picture ? [make('span', 'badge', icon(picture))] : []), make('div', 'grow', make('b', '', name), said), ...end);
}

function steps(list) {
  return make('ol', '', ...list.map(parts => make('li', '', ...parts.map(part => {
    if (typeof part === 'string') return part;
    const link = make('a', '', part[0]);
    Object.assign(link, {href: part[1], target: '_blank', rel: 'noreferrer'});
    return link;
  }))));
}

function input(type, name, label, value = '') {
  const element = make(type === 'textarea' ? 'textarea' : 'input', 'field');
  if (type !== 'textarea') element.type = type;
  Object.assign(element, {name, value, placeholder: label, autocomplete: 'off', spellcheck: false});
  element.setAttribute('aria-label', label);
  return element;
}

/** A window with steps, fields and one button. `save` gets the fields. */
function form(title, list, fields, save, closed = () => {}, leave = null, word = 'Connect') {
  const said = make('p', 'bad');
  said.setAttribute('role', 'status');
  const go = make('button', 'main', word);
  const element = make('form', '', steps(list), ...fields, said, make('div', 'pair', leave || button('', 'Cancel', () => byId('dialog').close()), go));
  const dialog = ask(title, element);
  dialog.addEventListener('close', closed, {once: true});
  fields.at(-1).focus();
  element.onsubmit = async event => {
    event.preventDefault();
    go.disabled = true;
    go.textContent = word === 'Connect' ? 'Connecting…' : 'Saving…';
    said.textContent = '';
    try {
      await save(element.elements);
      dialog.close();
    } catch (error) {
      said.textContent = error.message;
    }
    go.disabled = false;
    go.textContent = word;
  };
}

function connect(service) {
  const {name, steps: list} = SERVICES[service];
  const address = service === 'emby' ? [input('text', 'url', 'Emby address', store.status.emby_url)] : [];
  const leave = store.status.services[service].set && button('', 'Disconnect', () => attempt(async () => {
    await send('disconnect', {service});
    byId('dialog').close();
  }));
  form(name, list, [...address, input('password', 'key', store.status.services[service].set ? 'Paste a new key to change it' : 'Paste your key')],
    fields => send('connect', {service, key: fields.key.value, url: fields.url?.value}), undefined, leave);
}

function connectVpn(vpn, closed) {
  const name = VPNS[vpn] === 'Other' ? 'VPN' : VPNS[vpn];
  form(name, [[`Open your ${name} account and create a WireGuard file.`], ['Open the file and copy everything in it.'], ['Paste it here.']],
    [input('textarea', 'key', 'WireGuard file')], fields => send('home', {vpn, key: fields.key.value}), closed);
}

const names = new Intl.DisplayNames(['en'], {type: 'language'});
const languageName = code => names.of(code);

function chooseLanguages() {
  const {languages, all} = store.status.subtitles;
  const picked = new Set(languages);
  const rows = [...all].sort((a, b) => picked.has(b) - picked.has(a) || languageName(a).localeCompare(languageName(b)))
    .map(code => make('label', 'source', checkbox(languageName(code), picked.has(code), on => picked[on ? 'add' : 'delete'](code)), make('span', 'grow', languageName(code))));
  const said = make('p', 'bad');
  const save = button('main', 'Save', async () => {
    try {
      await send('subtitles', {languages: [...picked]});
      byId('dialog').close();
    } catch (error) {
      said.textContent = error.message;
    }
  });
  ask('Automatic subtitles', make('p', 'dim', 'Emby finds and saves missing subtitles in these languages. Sign in to Open Subtitles in Emby once.'),
    make('div', 'folder-list', ...rows), said, make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), save));
}

/** Reelhaul starts again with the new folder, so nothing may be on its way. */
function changeRoot() {
  if (activeDownloads(store.status)) notice('Finish or remove your downloads first');
  else chooseRoot();
}

function chooseFolder(kind) {
  const {folders, folder_list: list} = store.status;
  let chosen = folders[kind];
  const taken = Object.entries(folders).filter(([other]) => other !== kind).map(([, folder]) => folder);
  const free = [...new Set([...list, chosen])].filter(folder => !taken.includes(folder)).sort();
  const name = input('text', 'folder', 'New folder');
  const said = make('p', 'bad');
  const options = free.map(folder => {
    const option = button('folder', icon('folder'), () => {
      chosen = folder;
      name.value = '';
      show();
    });
    option.append(folder);
    return option;
  });
  const show = () => options.forEach((option, i) => option.setAttribute('aria-pressed', free[i] === chosen && !name.value.trim()));
  name.oninput = show;
  const use = button('main', 'Use this folder', async () => {
    try {
      await send('folder', {kind, folder: name.value.trim() || chosen});
      byId('dialog').close();
    } catch (error) {
      said.textContent = error.message;
    }
  });
  show();
  ask(`Folder for ${KINDS[kind].name.replace(/^([MO])(?=[uot])/, letter => letter.toLowerCase())}`, make('p', 'dim', 'New downloads are saved here. Existing files stay where they are.'),
    make('div', 'folder-list', ...options), name, said, make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), use));
}
