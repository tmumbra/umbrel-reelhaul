// Settings: calm rows. Every change is saved at once.
import {rememberQuality} from './quality.js';
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, checkbox, count, make, segmented, toggle} from './dom.js';
import {activeDownloads} from './downloads.js';
import {chooseRoot, saveInMac} from './mac.js';
import {ask, attempt, notice} from './notice.js';
import {chooseSources} from './sources.js';
import {KINDS, here, store} from './store.js';
import {copyButton, shareAddress, shareCard} from './screens.js';
import {setTheme, theme} from './theme.js';
import {lookNow} from './update.js';
import {endCredits} from './thanks.js';

const SERVICES = {
  putio: {
    name: 'Put.io',
    text: 'Cloud storage. Send things there, bring them home here',
    on: 'Connected. What you send there comes here when you say so',
    mac: [
      'Stream your Put.io films here, or bring them home for the plane',
      'Connected. Stream it here, or download it for the plane'
    ],
    steps: [
      ['Open ', ['app.put.io/oauth', 'https://app.put.io/oauth'], ' and create an app.'],
      ['Press the little key there and copy the long secret under OAuth token'],
      ['Paste it here. We will not read it out loud']
    ]
  },
  offcloud: {
    name: 'Offcloud',
    text: 'Cloud storage, like Put.io',
    on: 'Connected. Works like Put.io',
    steps: [
      ['Open ', ['your Offcloud account', 'https://offcloud.com/#/account'], '.'],
      ['Copy the key called API key. It looks like a cat walked over it'],
      ['Paste it here. We will not read it out loud']
    ]
  },
  emby: {
    name: 'Emby',
    text: 'Tells Emby about every new arrival, so it shows up at once',
    on: 'Connected. Emby hears about every new arrival',
    steps: [
      ['In Emby, open Settings, then Advanced, then API Keys. Bring a torch'],
      ['Copy the key for Reelhaul, or have a new one cut'],
      ['Paste it here. Leave the address alone, it knows where it lives']
    ]
  },
};
const SPEEDS = {
  fast: ['Full', 'As fast as your connection allows'],
  night: ['Scheduled', 'Full speed from midnight to 07:00'],
  slow: ['Limited', 'Gentle, all day']
};
const VPNS = {
  '': 'None',
  proton: 'Proton',
  mullvad: 'Mullvad',
  other: 'Other'
};
let drawn = '';
let more = false;  // the settings most people never need

const settingsOf = ({
  services,
  folders,
  folder_list: list,
  clean_cloud: clean,
  notify,
  updates,
  home,
  search,
  missing,
  subtitles,
  share,
  feed,
  opensubtitles,
  space_guard: space,
  recap,
  speaks,
  tmdb
}) =>
  JSON.stringify([
    Object.values(services).map(each => each.set), folders, list, clean, notify, updates, home.on,
    home.speed, home.vpn, search, missing, subtitles.languages, share, feed, opensubtitles, space,
    recap, speaks, tmdb
  ]);

/**
 * Paste a feed link, or remove it. The one before is not shown: its address can be a personal key.
 */
function chooseFeed() {
  const url = Object.assign(input('url', 'url', 'Paste a feed link'), {required: true});
  const leave = store.status.feed.site && button('', 'Remove', () => attempt(async () => {
    await send('feed', {url: ''});
    byId('dialog').close();
  }));
  form(
    'Feed',
    [
      [
        'Open the site where you follow shows and copy its feed link, called RSS. '
          + 'Think of it as a paper round'
      ],
      ['Paste it here. Whatever lands in it from now on is brought to the door']
    ],
    [url], async ({url: field}) => send('feed', {url: field.value}), undefined, leave, 'Save'
  );
}

/** "Movies and TV shows", "Movies, TV shows and Music". */
const together = kinds => {
  const names = kinds.map(kind => KINDS[kind].name)
      .map((name, i) => (i ? name.replace(/^([MO])(?=[uot])/, letter => letter.toLowerCase())
      : name));
  return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0];
};

/** One line per folder that was chosen. Kinds that share a folder share a line. */
function folderRows({folder_groups: groups, root}) {
  const one = groups.length === 1;
  return groups.map(([kinds, folder]) => {
    const where = folder ? `${root} / ${folder.replaceAll('/', ' / ')}` : root;
    const text = one ? `${where}. One folder for everything` : where;
    // press the folder itself, and Finder opens it
    const path = store.status.mac ? button('path', text,
        () => attempt(() => send('reveal', {folder}))) : text;
    if (path.title !== undefined) path.title = 'Show in Finder';
    return row(one ? 'folder' : kinds[0], one ? 'Everything' : together(kinds), path,
        button('quiet', 'Change', () => chooseFolder(kinds)));
  });
}

/** Off: what it does. On: the address, to press, to copy, or for the camera of a phone. */
function shareRow(share) {
  const same = store.status.live ? 'Your films and streams' : 'The same films';
  const text = share.on && share.port
    ? make('p', 'dim', shareAddress(), `. ${same} on a TV, tablet or phone at home`)
    : share.on ? 'Somebody is in our seat. Close that other program, then try again'
               : `${same} on a TV, tablet or phone at home`;
  return [row('airplay', 'Watch on other screens', text,
      ...(share.on && share.port ? [copyButton(),
      button('', 'Show code', () => ask('Point your phone at it',
    make('p', 'dim', 'Phone and Reelhaul must share the same Wi-Fi. Family rules'), shareCard(),
        make('div', 'pair', button('', 'Close', () => byId('dialog').close()))))] : []),
  toggle('Watch on other screens', share.on, on => attempt(() => send('share', {on}))))];
}

function saveFile(name, text) {
  const link = Object.assign(
    make('a'),
    {href: URL.createObjectURL(new Blob([text], {type: 'application/json'})), download: name}
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function saveSetup() {
  await attempt(async () => {
    const text = JSON.stringify(await send('setup'), null, 1);
    if (saveInMac) saveInMac('Reelhaul setup.json', text);
    else saveFile('Reelhaul setup.json', text);
  });
}

function useSetup() {
  const file = Object.assign(make('input'), {type: 'file', accept: '.json,application/json'});
  file.onchange = () => attempt(async () => {
    let setup;
    try {
      setup = JSON.parse(await file.files[0].text());
    } catch {
      throw new Error('This is not a Reelhaul setup. Nice try');
    }
    const {followed} = await send('setup/use', {setup});
    notice(followed ? `Done. ${count(followed, 'title')} followed here too`
        : 'Done. This Reelhaul knows your choices now');
  });
  file.click();
}

async function makeReport() {
  let text;
  if (!await attempt(async () => (text = await send('report')))) return;
  const field = Object.assign(make('textarea', 'field report'), {value: text, readOnly: true});
  field.setAttribute('aria-label', 'The report');
  ask(
    'The whole story, briefly',
    make('p', 'dim', 'Copy it and send it to whoever helps you. Nothing leaves by itself'), field,
    make('div', 'pair', button('', 'Close', () => byId('dialog').close()), copyButton(text, 'main'))
  );
}

export function showSettings() {
  const {status} = store;
  drawn = settingsOf(status);
  const {home, services, search} = status;
  const speedText = make('p', 'dim', SPEEDS[home.speed][1]);
  const news = !status.updates ? 'It does not look by itself'
    : status.mac ? 'A newer one comes in by itself, when nobody is watching'
                 : 'You will hear when there is a newer one';
  const vpn = home.vpn in VPNS ? home.vpn : 'other';
  const vpnText = make(
    'p', 'dim',
    home.vpn ? 'Your IP address is hidden'
             : 'Your IP address is visible to everyone you download from'
  );
  const speeds = segmented('Download speed',
      Object.entries(SPEEDS).map(([value, [name]]) => [value, name]), home.speed, speed => {
    speedText.textContent = SPEEDS[speed][1];
    attempt(() => send('home', {speed}));
  });
  const vpns = segmented('VPN', Object.entries(VPNS), vpn, value => {
    if (value === '') attempt(() => send('home', {vpn: ''}));
    else connectVpn(value, () => vpns.show(vpn));
  });
  const option = (name, label) =>
    toggle(label, status[name], on => attempt(() => send('options', {[name]: on})));
  const languages = status.subtitles.languages.map(languageName).join(', ');
  const subtitles = status.opensubtitles;
  const shared = status.folder_groups.length === 1;
  byId('content').replaceChildren(make('div', 'settings',
    make('div', 'head', make('h1', '', 'Settings'),
        make('p', 'dim', 'Changes save themselves. There is no button to forget')),
    ...group('Home sweet folder', ...folderRows(status)),
    ...(shared ? [make('p', 'note', 'Want Movies, TV shows, Music and Audiobooks apart? '
      + 'Press Change and give each its own folder. '
      + 'What is already downloaded stays where it is.')] : []),
    ...group('The art of fetching',
      row('search', 'Search sources', Object.values(search.sources).join(', ')
          || 'None yet. Choose where Reelhaul may look',
        button(Object.keys(search.sources).length ? 'quiet' : '',
            Object.keys(search.sources).length ? 'Change' : 'Choose', () => chooseSources())),
      row('quality', 'Preferred quality', 'Shown first in the results',
          segmented('Preferred quality',
        ['2160p', '1080p', '720p'].map(each => [each, each]), search.quality,
            quality => attempt(() => {
          rememberQuality(quality);
          return send('options', {quality});
        }))),
      row('captions', 'Subtitles', languages ? `${languages}. They arrive with the film`
          : 'None yet. Choose your languages, and they arrive with the film',
        button(languages ? 'quiet' : '', languages ? 'Change' : 'Choose', chooseLanguages)),
      ...(status.mac ? [] : [row('download', 'Download to this Umbrel',
          'Links come straight here, without a cloud in between',
        toggle('Download to this Umbrel', home.on, on => attempt(() => send('home', {on}))))]),
      ...(status.mac ? [] : [row('shield', 'VPN', vpnText, vpns)])),
    ...group('Friends with keys', ...Object.entries(SERVICES)
        .map(([service, {name, text, on, mac}]) => {
      const {set} = services[service];
      if (mac && status.player) [text, on] = mac;
      return row(service === 'emby' ? 'tv' : 'cloud', name,
          make('span', set ? 'state on' : 'state', set ? on : text),
        button(set ? 'quiet' : '', set ? 'Manage' : 'Connect', () => connect(service)));
    }), row('captions', 'Open Subtitles',
        make('span', subtitles.set ? 'state on' : 'state', subtitles.set
      ? `Connected as ${subtitles.username}. Subtitles in your languages, for everything`
      : 'Free account. Finds subtitles in your languages for everything you download'),
    button(subtitles.set ? 'quiet' : '', subtitles.set ? 'Manage' : 'Connect', connectSubtitles)),
    row('star', 'TMDB', make('span', status.tmdb ? 'state on' : 'state', status.tmdb
        ? 'Connected. New posters every morning, for What’s on'
        : 'Free key. What is new, good and popular, for What’s on'),
      button(status.tmdb ? 'quiet' : '', status.tmdb ? 'Manage' : 'Connect',
          () => connectPosters()))),
    ...group('More rooms, same films',
      ...shareRow(status.share),
      row('ask', 'Where was I?',
          'Away for a week? Three lines about the episodes before yours, no spoilers',
          option('recap', 'Where was I?')),
      row('sound', 'Posters with a big mouth', 'They only talk when you ask. Unlike some people',
          option('speaks', 'Posters with a big mouth')),
      row('sun', 'Appearance', 'Light or dark, on every page',
          segmented('Appearance', [['day', 'Light'], ['night', 'Dark']], theme(),
          name => setTheme(name)))),
    ...group('Fresh from the projector',
      row('up', 'Updates', `This is Reelhaul “${status.running}”. ${news}`,
        ...(status.updates ? [checkNow()] : []), option('updates', 'Updates'))),
    ...(more ? group('Under the bonnet',
      row('list', 'Feed', status.feed.problem
          || (status.feed.site ? 'From ' + status.feed.site
          : 'Paste a feed once, and what lands in it arrives here'),
        button('quiet', status.feed.site ? 'Change' : 'Add', chooseFeed)),
      row('gauge', 'Download speed', speedText, speeds),
      ...(services.putio.set || services.offcloud.set ? [row('cloud', 'Clean up the cloud',
        `Deletes the cloud copy once the one on ${here()} is complete`,
            option('clean_cloud', 'Clean up the cloud'))] : []),
      row('tv', 'Missing episodes', 'Compares your shows with TVmaze and tells you what is missing',
          option('missing', 'Missing episodes')),
      row('disk', 'Space guard',
          'Speaks up before the disk is full, and points at what you have seen',
          option('space_guard', 'Space guard')),
      row('bookmark', 'Watchlist', 'Bring your Letterboxd or IMDb list',
          button('quiet', 'Import', importWatchlist)),
      row('bell', 'Notifications', 'When something is ready, or stuck',
          option('notify', 'Notifications')),
      row('bookmark', 'Your setup', 'Your choices and shows in one small file, without the keys',
          button('quiet', 'Use one', useSetup), button('quiet', 'Save', saveSetup)),
      row('ask', 'Something is wrong?',
          'A short note for whoever helps you, without titles or names',
          button('quiet', 'Make a report', makeReport))) : []),
    ...group('Roll credits',
      row('star', 'End credits', 'Nobody makes a film alone. These people did the hard parts',
        button('quiet', 'Show', endCredits))),
    make('div', 'end-line middle', button('', more ? 'Show less' : 'Show more', () => {
      more = !more;
      showSettings();
    }))));
}

function checkNow() {
  const press = button('quiet', 'Check now', async () => {
    press.disabled = true;
    press.textContent = 'Checking…';
    await lookNow();
    press.disabled = false;
    press.textContent = 'Check now';
  });
  return press;
}

/** Draws the page again only if a setting changed, so nothing moves under the pointer. */
export function refreshSettings() {
  if (settingsOf(store.status) !== drawn) showSettings();
}

const group = (name, ...rows) => [make('h2', '', name), make('section', 'card', ...rows)];

function row(picture, name, text, ...end) {
  const said = typeof text === 'string' ? make('p', 'dim', text) : text;
  return make(
    'div', 'row', ...(picture ? [make('span', 'badge', icon(picture))] : []),
    make('div', 'grow', make('b', '', name), said), ...end
  );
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
  const element = make(
    'form', '', steps(list), ...fields, said,
    make('div', 'pair', leave || button('', 'Cancel', () => byId('dialog').close()), go)
  );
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
  const address =
    service === 'emby' ? [input('text', 'url', 'Emby address', store.status.emby_url)] : [];
  const leave = store.status.services[service].set
      && button('', 'Disconnect', () => attempt(async () => {
    await send('disconnect', {service});
    byId('dialog').close();
  }));
  form(
    name, list,
    [
      ...address,
      input(
        'password', 'key',
        store.status.services[service].set ? 'New key, same door. Paste it here' : 'Paste your key'
      )
    ],
    fields => send('connect', {service, key: fields.key.value, url: fields.url?.value}), undefined,
    leave
  );
}

/** Open Subtitles: a free account, its key, and the user's sign-in. */
function connectSubtitles() {
  const set = store.status.opensubtitles.set;
  const leave = set && button('', 'Disconnect', () => attempt(async () => {
    await send('opensubtitles/disconnect');
    byId('dialog').close();
  }));
  const key = input('password', 'key', set ? 'New key, same door. Paste it here' : 'API key');
  const username = input('text', 'username', 'User name', store.status.opensubtitles.username);
  const password = input('password', 'password', 'Password');
  form(
    'Open Subtitles',
    [
      [
        'Make a free account at ',
        ['opensubtitles.com', 'https://www.opensubtitles.com/en/users/sign_up'],
        '. Two minutes, no card.'
      ],
      [
        'In your profile, open ', ['API consumers', 'https://www.opensubtitles.com/en/consumers'],
        ', press New consumer and copy the key.'
      ],
      ['Paste the key here, with your user name and password. Then breathe']
    ],
    [key, username, password],
    fields => send(
      'opensubtitles',
      {key: fields.key.value, username: fields.username.value, password: fields.password.value}
    ),
    undefined, leave
  );
  byId('dialog').querySelector('form').append(
    make('p', 'dim small', `Kept on ${here()}, locked. Reelhaul only uses it to fetch subtitles.`)
  );
  key.focus();
}

/**
 * A watchlist exported from Letterboxd or IMDb: a CSV file with a title and a year on every line.
 */
function importWatchlist() {
  const file = make('input');
  Object.assign(file, {type: 'file', accept: '.csv,text/csv'});
  file.onchange = async () => {
    const text = await file.files[0]?.text();
    if (!text) return;
    const items = readWatchlist(text);
    if (!items.length)
      return notice('No films in this file. Somebody handed you the shopping list');
    try {
      const {added, had} = await send('watchlist', {items});
      notice(`${added} scheduled${had ? `. ${had} you already have, or wait for` : ''}`);
    } catch (error) {
      notice(error.message);
    }
  };
  file.click();
}

function readWatchlist(text) {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(line => {
    const cells = [];
    let cell = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted && c === '"' && line[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = !quoted;
      else if (c === ',' && !quoted) cells.push(cell), (cell = '');
      else cell += c;
    }
    return [...cells, cell];
  });
  const head = (rows.shift() || []).map(name => name.trim().toLowerCase());
  const at = names => head.findIndex(name => names.includes(name));
  const title = at(['title', 'name', 'original title']), year = at(['year']),
        type = at(['title type', 'type']);
  if (title < 0) return [];
  return rows
    .map(row => ({
           title: row[title]?.trim(),
           year: (row[year] || '').trim().slice(0, 4),
           kind: /series/i.test(row[type] || '') ? 'tv' : 'movie'
         }))
    .filter(item => item.title);
}

function connectVpn(vpn, closed) {
  const name = VPNS[vpn] === 'Other' ? 'VPN' : VPNS[vpn];
  form(
    name,
    [
      [`Open your ${name} account and create a WireGuard file.`],
      ['Open the file and copy all of it. Yes, the ugly bits too'],
      ['Paste it here. We will not read it out loud']
    ],
    [input('textarea', 'key', 'WireGuard file')],
    fields => send('home', {vpn, key: fields.key.value}), closed
  );
}

const names = new Intl.DisplayNames(['en'], {type: 'language'});
const languageName = code => names.of(code);

function chooseLanguages() {
  const {languages, all} = store.status.subtitles;
  const picked = new Set(languages);
  const rows =
    [...all]
      .sort(
        (a, b) => picked.has(b) - picked.has(a) || languageName(a).localeCompare(languageName(b))
      )
      .map(
        code => make(
          'label', 'source',
          checkbox(languageName(code), picked.has(code), on => picked[on ? 'add' : 'delete'](code)),
          make('span', 'grow', languageName(code))
        )
      );
  const said = make('p', 'bad');
  const save = button('main', 'Save', async () => {
    try {
      await send('subtitles', {languages: [...picked]});
      byId('dialog').close();
    } catch (error) {
      said.textContent = error.message;
    }
  });
  ask(
    'Subtitles',
    make(
      'p', 'dim',
      store.status.opensubtitles.set
        ? 'Missing subtitles in these languages come along with the film. '
          + 'No more leaning in and asking what he said'
        : 'Missing subtitles in these languages arrive with the film. '
          + 'Connect Open Subtitles below, or let Emby fetch them with its own.'
    ),
    make('div', 'folder-list', ...rows), said,
    make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), save)
  );
}

/** Reelhaul starts again with the new folder, so nothing may be on its way. */
function changeRoot() {
  if (activeDownloads(store.status))
    notice('Not while the van is still unloading. Finish or remove your downloads first');
  else
    chooseRoot();
}

/**
 * Where some kinds go from now on: the main folder itself, a folder in it, or a new one. Nothing
 * that is there already moves.
 */
function chooseFolder(kinds) {
  const {folders, folder_list: list, root} = store.status;
  const picked = new Set(kinds);
  let chosen = folders[kinds[0]];
  const which = make(
    'div', 'kinds',
    ...Object.entries(KINDS).map(
      ([kind, {name}]) => make(
        'label', 'source',
        checkbox(name, picked.has(kind), on => picked[on ? 'add' : 'delete'](kind)),
        make('span', 'grow', name)
      )
    )
  );
  const places =
    [
      ...(store.status.mac ? [''] : []),
      ...new Set([...list, ...Object.values(folders).filter(Boolean)])
    ]
      .sort(
        (a, b) => !a ? -1
          : !b       ? 1
                     : a.localeCompare(b)
      );
  const name = input('text', 'folder', 'Or name a new folder. Avoid \u201cnew folder (2)\u201d');
  const said = make('p', 'bad');
  const options = places.map(folder => {
    const option = button('folder', icon('folder'), () => {
      chosen = folder;
      name.value = '';
      show();
    });
    option.append(folder ? `${root} / ${folder.replaceAll('/', ' / ')}` : `${root} itself`);
    return option;
  });
  const show = () => options.forEach(
    (option, i) => option.setAttribute('aria-pressed', places[i] === chosen && !name.value.trim())
  );
  name.oninput = show;
  const use = button('main', 'Use this folder', async () => {
    if (!picked.size) return (said.textContent =
        'Tick at least one. This is not a philosophy exam');
    try {
      const folder = name.value.trim() || chosen;
      await send('folder', {folders: Object.fromEntries([...picked].map(kind => [kind, folder]))});
      byId('dialog').close();
    } catch (error) {
      said.textContent = error.message;
    }
  });
  show();
  const elsewhere = chooseRoot
    ? [make(
        'p', 'dim', `All of it lives in ${root}. `, make('a', '', 'Choose another main folder')
      )]
    : [];
  if (chooseRoot)
    Object.assign(elsewhere[0].lastChild, {
      href: '#settings',
      onclick: event => (event.preventDefault(), byId('dialog').close(), changeRoot())
    });
  ask(
    'A place for everything',
    make(
      'p', 'dim',
      'New things go in here. The old ones stay where they are: moving house is your job'
    ),
    which, make('div', 'folder-list', ...options), name, ...elsewhere, said,
    make('div', 'pair wide', button('', 'Cancel', () => byId('dialog').close()), use)
  );
}

/**
 * The free key for What's on. The country of this browser says which films the services have
 * there.
 */
export function connectPosters(done = () => {}) {
  const leave = store.status.tmdb && button('', 'Disconnect', () => attempt(async () => {
    await send('whatson/disconnect');
    byId('dialog').close();
  }));
  form('TMDB', [['Make a free account at ', ['themoviedb.org', 'https://www.themoviedb.org/signup'],
      '. Two minutes, no card.'],
    ['Open ', ['the page with the keys', 'https://www.themoviedb.org/settings/api'],
        ', ask for one for yourself, and copy it. The short or the long one, both fit'],
        ['Paste it here. We will not read it out loud']],
  [input('password', 'key', store.status.tmdb ? 'New key, same door. Paste it here'
      : 'Paste your key')], async ({key}) => {
    let region = '';
    try {
      region = new Intl.Locale(navigator.language).maximize().region;
    } catch {}
    await send('whatson/connect', {key: key.value, region});
    done();
  }, undefined, leave);
}
