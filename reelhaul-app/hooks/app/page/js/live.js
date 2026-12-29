// Streams: the channels from the user's own lists. Search, favourites, and the streams in reserve.
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, checkbox, count, make} from './dom.js';
import {offerUndo} from './journey.js';
import {ask, attempt, notice} from './notice.js';
import {cover} from './pictures.js';
import {store} from './store.js';
import {followed} from './streams.js';
import {travel} from './travel.js';

let query = '', group = null;  // null: favourites when there are any, else all
let channels = [], found = null, asked = 0;

export const liveAddress = channel => '#live/' + channel;

const small = (name, label, press, on = false) => {
  const element = button('round' + (on ? ' on' : ''), icon(name), press);
  element.title = label;
  element.setAttribute('aria-label', label);
  return element;
};

/** The one search in the menu found something here: only that is shown. */
export function seekStreams(text) {
  [query, group] = [text, ''];
  if (location.hash === '#live')
    showLivePage();
  else
    travel('#live');
}

export async function showLivePage() {
  const tools = make('div', 'tools', make('div', 'groups'));
  tools.hidden = true;
  const said = make('p', 'dim', 'Nothing here yet. The sofa is ready');
  said.id = 'live-said';
  const lists = make(
    'div', 'actions',
    ...(
      store.status.mac === false ? [] : [button('', 'Four eyes', () => travel('#four'))]
    ),
    button('main', 'Add or dump streams', () => addMore())
  );
  lists.hidden = true;
  const place = make('div');
  place.id = 'live';
  byId('content').replaceChildren(
    make('div', 'head beside live-head', make('div', '', make('h1', '', 'Streams'), said), lists),
    tools, place
  );
  await load();
}

async function load(more = false) {
  const number = ++asked;
  if (!more) channels = [];
  let answer;
  try {
    answer = await send('live', {query, group: group ?? '', skip: channels.length});
    if (group === null) {
      group = answer.favourites ? '*' : '';
      if (group) answer = await send('live', {query, group, skip: 0});
    }
  } catch (error) {
    byId('live')?.replaceChildren(make('p', 'bad', error.message));
    return;
  }
  if (number !== asked || !byId('live')) return;
  found = answer;
  channels.push(...answer.channels);
  draw();
}

function draw() {
  const place = byId('live');
  const empty = !found.lists.length;
  const tools = byId('content').querySelector('.tools');
  tools.hidden = empty;
  byId('content').querySelector('.head > .actions').hidden = empty;
  byId('live-said').textContent =
    empty ? 'Nothing here yet. The sofa is ready' : count(found.all, 'stream');
  if (empty) return place.replaceChildren(first());
  const what = button(
    '', found.hidden ? `Hide and show, ${found.hidden} hidden` : 'Hide and show', hideAndShow
  );
  what.hidden = found.lists.every(each => each.one) && !found.hidden;
  tools.lastChild.replaceChildren(
    ...(query ? [button('', `“${query}”. Show all`, () => seekStreams(''))] : [choice()]), what
  );
  const more = channels.length < found.total
    ? [make('div', 'end-line', button('', 'Show more', () => load(true)))]
    : [];
  const nothing = query ? `“${query}” is not here`
    : group === '*'     ? 'No favourites yet. Press a star, make somebody famous'
                        : 'Nothing here. Not even dust';
  place.replaceChildren(...(channels.length
      ? [make('div', 'card list', ...channels.map(row)), ...more]
    : [make('div', 'empty', make('p', 'dim nothing', nothing),
        ...(group || query ? [button('main', group ? 'Look in all' : 'Clear search', () => {
      if (group) group = '';
      else query = '';
      load();
    })] : []))]));
}

/** Favourites, everything, or one of the groups of the lists. */
function choice() {
  const select = make('select', 'field');
  select.setAttribute('aria-label', 'Group');
  const option = (value, text) =>
    Object.assign(make('option', '', text), {value, selected: value === group});
  select.append(
    option('*', `Favourites, ${found.favourites}`), option('', `All streams, ${found.all}`),
    ...found.groups.map(([name, number]) => option(name, `${name}, ${number}`))
  );
  select.onchange = () => {
    group = select.value;
    load();
  };
  return select;
}

function row(channel) {
  const {follow} = channel;
  const off = follow && !follow.on && !channel.reserve;
  const watch = button(
    off ? '' : 'main', off ? 'Not live' : 'Watch', () => travel(liveAddress(channel.id))
  );
  watch.disabled = Boolean(off);
  const star = small('star', channel.favourite ? 'Take off favourites' : 'Add to favourites',
      async () => {
    if (!await attempt(() => send('live/favourite',
        {id: channel.id, on: !channel.favourite}))) return;
    channel.favourite = !channel.favourite;
    found.favourites += channel.favourite ? 1 : -1;
    draw();
  }, channel.favourite);
  const reserve = channel.reserve ? count(channel.reserve, 'backup') : '';
  return make(
    'div', 'row channel', cover('mini', channel.name),
    make(
      'div', 'grow', make('b', '', channel.name),
      make(
        'p', follow?.on ? 'dim live-now' : 'dim',
        [follow ? followed(follow) : channel.group || channel.site, reserve].filter(Boolean).join(
          ', '
        )
      )
    ),
    // the Umbrel plays on its watching page
    make(
      'div', 'end', star, small('more', 'Name, backups, hide', () => manage(channel)),
      ...(store.status.mac === false ? [] : [watch])
    )
  );
}

// ---------- adding ----------
const links = text => text.split(/\s+/).filter(Boolean);

/** A field for links, one or many. It grows with them. */
function linkField(label, value = '') {
  const field = Object.assign(
    make('textarea', 'field links'),
    {value, placeholder: label, autocomplete: 'off', spellcheck: false, rows: 1}
  );
  field.setAttribute('aria-label', label);
  field.grow = () => (field.rows = Math.min(6, Math.max(1, field.value.split('\n').length)));
  field.addEventListener('input', field.grow);
  field.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    field.form.requestSubmit();
  });
  field.grow();
  return field;
}

function addForm(done, link = '') {
  const field = linkField('Paste a link, or several', link);
  const name = Object.assign(make('input', 'field'), {
    type: 'text',
    placeholder: 'Give it a name. The cat has one too',
    autocomplete: 'off',
    maxLength: 80
  });
  name.setAttribute('aria-label', 'Name');
  const go = make('button', 'main', 'Add');
  const said = make('p', 'bad');
  said.setAttribute('role', 'status');
  let one = true;
  const many = make('label', 'source');
  const draws = () => {
    const number = links(field.value).length;
    many.hidden = number < 2;
    many.replaceChildren(checkbox('One show', one, on => (one = on)),
        make(
          'span', 'grow',
          `One show. If a link stops, it hops to the other ${number > 2 ? number - 1 : 'one'}`
        ));
  };
  field.addEventListener('input', draws);
  draws();
  const form = make('form', 'add-stream', field, many, make('div', 'add-link', name, go));
  form.onsubmit = async event => {
    event.preventDefault();
    const urls = links(field.value);
    if (!urls.length) return field.focus();
    go.disabled = true;
    go.textContent = 'Reading…';
    said.textContent = '';
    try {
      if (one || urls.length < 2) done(await send('live/add', {urls, name: name.value}));
      else {
        let last;
        for (const url of urls) {
          last = await send('live/add', {url});
          field.value = field.value.replace(url, '').trim();  // what is left was not added yet
        }
        done(last, urls.length);
      }
    } catch (error) {
      said.textContent = error.message;
      field.grow();
      draws();
    }
    go.disabled = false;
    go.textContent = 'Add';
  };
  return [form, said];
}

const welcomeText =
  'A list (M3U) from your provider, one stream, or a YouTube or Twitch channel. '
    + 'Reelhaul brings no streams of its own, and never records.';

/** The first visit: one field, and nothing else. */
function first() {
  return make(
    'section', 'card first', make('h2', '', 'Bring your own streams'),
    make('p', 'dim', welcomeText), ...addForm(added)
  );
}

function added({name, count: number, channel, links: all, good, follow}, several) {
  if (byId('dialog').open) byId('dialog').close();
  const answering = good === all ? 'All of them answer' : `${good} of them answer now`;
  notice(
    follow      ? `You follow ${name} now. Reelhaul tells you when it is live`
      : several ? `${several} streams are here`
      : all     ? `${name} is here, with ${count(all, 'link')}. ${answering}`
      : channel ? `${name} is here`
                : `${name} is here, with ${count(number, 'stream')}`
  );
  group = query = '';  // the new one is near the top
  byId('live-search').value = '';
  load();
}

/** One window for both: add another one, and see what is there. */
export function addMore(link) {
  const rows = found.lists.map(
    ({id, name, count: number, problem, one}) => make(
      'div', 'row',
      make(
        'div', 'grow', make('b', '', name),
        make(
          'p', problem ? 'bad' : 'dim', problem || (one ? 'One stream' : count(number, 'stream'))
        )
      ),
      button('', 'Remove', () => remove(id, name))
    )
  );
  ask(
    'Who’s in, who’s out?',
    make(
      'p', 'dim',
      'A list (M3U), a stream, or a YouTube or Twitch channel. '
        + 'Several links for the same show? Paste them all at once'
    ),
    ...addForm(added, link), make('h3', '', 'The guest list'), make('div', 'lists', ...rows),
    make('div', 'pair', button('', 'Close', () => byId('dialog').close()))
  );
}

async function remove(id, name) {
  if (!await attempt(() => send('live/remove', {id}))) return;
  byId('dialog').close();
  offerUndo(`${name} has left the party`, async () => {
    if (await attempt(() => send('live/undo', {id}))) notice(`${name} is back. No hard feelings`);
    if (byId('live')) load();
  });
  load();
}

// ---------- one stream: its name, its backups, and the way out ----------
async function manage(channel) {
  let all;
  if (!await attempt(async () => (all = await send('live/streams', {id: channel.id})))) return;
  const known = new Map();
  let order = [];
  const take = answer => {
    answer.channels.forEach(each => known.set(each.id, each));
    order = answer.reserve.slice();
  };
  take(all);
  const said = make('p', 'bad');
  said.setAttribute('role', 'status');
  const tell = async action => {
    said.textContent = '';
    try {
      await action();
    } catch (error) {
      said.textContent = error.message;
    }
    draws();
  };
  const keepOrder = next => tell(async () => {
    await send('live/reserve', {id: channel.id, reserve: next});
    order = next;
  });
  const list = make('div', 'backups');
  const line = (each, place) => make('div', 'backup', make('span', 'place', place + 1),
      make('span', 'grow', make('b', '', place && each.name === each.site ? `Backup ${place}`
      : each.name), make('span', 'dim', place ? each.address : `Plays first, ${each.address}`)),
    ...(place ? [...(place > 1 ? [small('up', 'Earlier', () => {
      const next = order.slice();
      next.splice(place - 2, 0, next.splice(place - 1, 1)[0]);
      keepOrder(next);
    })] : []), small('close', 'Take it off',
        () => keepOrder(order.filter(id => id !== each.id)))] : []));
  const draws = () => {
    list.replaceChildren(...[all.first, ...order.map(id => known.get(id)).filter(Boolean)]
        .map(line));
    if (search.value.trim()) search.oninput();
  };

  const name = Object.assign(
    make('input', 'field'), {type: 'text', value: all.name, autocomplete: 'off', maxLength: 80}
  );
  name.setAttribute('aria-label', 'Name');
  name.onchange = () => tell(
    async () =>
      (all.first.name = name.value =
         (await send('live/rename', {id: channel.id, name: name.value})).name)
  );

  const field = linkField('Paste more links');
  const go = make('button', 'main', 'Add');
  const form = make('form', 'add-link', field, go);
  form.onsubmit = event => {
    event.preventDefault();
    const urls = links(field.value);
    if (!urls.length) return field.focus();
    go.disabled = true;
    tell(async () => {
      take(await send('live/backup', {id: channel.id, urls}));
      field.value = '';
      field.grow();
    }).then(() => (go.disabled = false));
  };

  const search = Object.assign(make('input', 'field'), {
    type: 'search',
    placeholder: 'Or find one in your streams',
    autocomplete: 'off',
    spellcheck: false
  });
  search.setAttribute('aria-label', search.placeholder);
  const results = make('div', 'backups');
  search.oninput = async () => {
    const words = search.value.trim();
    const answer = words ? await send('live', {query: words}).catch(() => null) : null;
    if (words !== search.value.trim()) return;
    const others = (answer?.channels || [])
        .filter(each => each.id !== channel.id && !order.includes(each.id)).slice(0, 20);
    results.replaceChildren(...others.map(each =>
        make('div', 'backup', make('span', 'grow', make('b', '', each.name),
        make('span', 'dim', each.address)), button('', 'Add', () => {
      known.set(each.id, each);
      keepOrder([...order, each.id]);
    }))), ...(words && !others.length ? [
        make('p', 'dim', 'One of a kind. Nothing else has that name')] : []));
  };

  const away = channel.own ? button('', 'Remove', () => remove(channel.own, name.value))
      : button('', 'Hide', async () => {
    if (!await attempt(() => send('live/hide', {id: channel.id, on: true}))) return;
    byId('dialog').close();
    offerUndo(`${channel.name} is hidden`, async () => {
      await attempt(() => send('live/hide', {id: channel.id, on: false}));
      if (byId('live')) load();
    });
    load();
  });
  const whose = channel.own && channel.site === 'YouTube' && !channel.follow
      ? [button('wide-one', 'Follow this YouTube channel', () => tell(async () => {
    const {name: who} = await send('live/follow', {id: channel.id});
    byId('dialog').close();
    notice(`You follow ${who} now`);
  }))] : [];
  draws();
  ask(
    'The show must go on', name,
    make(
      'p', 'dim',
      'When one stops, Reelhaul hops to the next one that works. Add as many as you like'
    ),
    list, form, search, results, ...whose, said,
    make('div', 'pair', away, button('main', 'Done', () => byId('dialog').close()))
  );
  byId('dialog').addEventListener('close', () => byId('live') && load(), {once: true});
}

// ---------- what to see ----------
async function hideAndShow() {
  let all;
  if (!await attempt(async () => (all = await send('live/hidden', {})))) return;
  const list = make('div', 'folder-list'), single = make('div', 'backups');
  const search = Object.assign(
    make('input', 'field'),
    {type: 'search', placeholder: 'Search groups', autocomplete: 'off', spellcheck: false}
  );
  search.setAttribute('aria-label', search.placeholder);
  const fits = () =>
    all.groups.filter(([name]) => name.toLowerCase().includes(search.value.trim().toLowerCase()));
  const keep = () => attempt(
    () => send('live/hide', {groups: all.groups.filter(each => !each[2]).map(each => each[0])})
  );
  const every = button('', '', () => {
    const on = !fits().some(each => each[2]);
    fits().forEach(each => (each[2] = on));
    draws();
    keep();
  });
  const draws = () => {
    list.replaceChildren(...fits().map(each =>
        make('label', 'source', checkbox(each[0], each[2], on => {
      each[2] = on;
      draws();
      keep();
    }), make('span', 'grow', each[0]), make('span', 'dim', each[1]))));
    every.textContent = fits().some(each => each[2]) ? 'Hide all' : 'Show all';
    every.disabled = !fits().length;
    single.replaceChildren(...(all.streams.length ? [make('h3', '', 'Hidden one by one')] : []),
        ...all.streams.map(each => make('div', 'backup',
        make('span', 'grow', make('b', '', each.name), make('span', 'dim', each.list)),
      button('', 'Show', async () => {
        if (!await attempt(() => send('live/hide', {id: each.id, on: false}))) return;
        all.streams = all.streams.filter(other => other !== each);
        draws();
      }))));
  };
  search.oninput = draws;
  draws();
  ask(
    'Not in my living room',
    make(
      'p', 'dim',
      'Untick what you never watch. Your stars stay, and so does everything you brought yourself'
    ),
    search, list, single,
    make('div', 'pair', every, button('main', 'Done', () => byId('dialog').close()))
  );
  byId('dialog').addEventListener('close', () => {
    if (group && group !== '*') group = '';  // its group may be hidden now
    if (byId('live')) load();
  }, {once: true});
}
