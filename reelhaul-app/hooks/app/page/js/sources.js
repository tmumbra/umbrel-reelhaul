// The window where the user chooses which sources are searched.
import {send} from './api.js';
import {button, byId, checkbox, count, make, toggle} from './dom.js';
import {ask, notice} from './notice.js';
import {store} from './store.js';

const languages = new Intl.DisplayNames(['en'], {type: 'language'});

function languageOf(code) {
  try {
    return languages.of(code.split('-')[0]);
  } catch {
    return '';
  }
}

/** `done` runs after the choice is saved. */
export async function chooseSources(done = () => {}) {
  const said = make(
    'p', 'dim said', 'Fetching the list. The first time takes a minute. The kettle is over there'
  );
  const dialog = ask('Where shall we dig?', said);
  try {
    const list = await send('sources');
    if (dialog.open && said.isConnected) showList(list, done);
  } catch (error) {
    said.className = 'bad said';
    said.textContent = error.message;
  }
}

function showList(list, done) {
  const picked = new Set(Object.keys(store.status.search.sources));
  let all = false;
  const rows = [...list].sort((a, b) => picked.has(b.id) - picked.has(a.id)
      || a.account - b.account || a.name.localeCompare(b.name, 'en', {numeric: true}))
      .map(source => {
    const box = checkbox(source.name, picked.has(source.id), on => {
      picked[on ? 'add' : 'delete'](source.id);
      label();
    });
    box.disabled = source.account;
    const row = make('label', source.account ? 'source off' : 'source', box,
        make('span', 'grow', source.name),
      make('span', 'dim', source.account ? 'Account needed' : languageOf(source.language)));
    return {row, name: source.name.toLowerCase(), account: source.account};
  });
  const filter = make('input', 'field');
  Object.assign(
    filter, {type: 'search', placeholder: 'Filter by name', autocomplete: 'off', spellcheck: false}
  );
  filter.setAttribute('aria-label', 'Filter sources by name');
  const show = () => {
    const name = filter.value.trim().toLowerCase();
    for (const each of rows) each.row.hidden = (each.account && !all) || !each.name.includes(name);
    total.textContent = count(rows.filter(each => !each.row.hidden).length, 'source');
  };
  const total = make('span', 'dim');
  const advanced = make('div', 'source all', make('b', '', 'Show all sources'),
      make('span', 'grow'), total, toggle('Show all sources', all, on => {
    all = on;
    show();
  }));
  filter.oninput = show;
  show();
  const said = make('p', 'bad');
  const no = button('', 'Cancel', () => byId('dialog').close());
  const save = button('main', '', async () => {
    save.disabled = true;
    save.textContent = 'Checking…';
    said.textContent = '';
    try {
      const silent = await send('sources/choose', {sources: [...picked]});
      byId('dialog').close();
      if (silent.length) notice(`Out to lunch: ${silent.join(', ')}`);
      done();
    } catch (error) {
      said.textContent = error.message;
      label();
    }
  });
  const label = () => {
    save.disabled = false;
    save.textContent = picked.size ? `Use ${count(picked.size, 'source')}` : 'Save';
  };
  label();
  ask(
    'Where shall we dig?',
    make(
      'p', 'dim',
      'You decide where it searches. Two or three are plenty. '
        + 'Bring home only what you have the right to'
    ),
    filter, advanced, make('div', 'folder-list', ...rows.map(each => each.row)), said,
    make('div', 'pair', no, save)
  );
}
