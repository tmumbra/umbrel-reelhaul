// The window where the user chooses which sources are searched.
import {send} from './api.js';
import {button, byId, checkbox, count, make} from './dom.js';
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
  const said = make('p', 'dim said', 'Loading the list. The first time takes about a minute.');
  const dialog = ask('Search sources', said);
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
  const rows = [...list].sort((a, b) => picked.has(b.id) - picked.has(a.id) || a.name.localeCompare(b.name, 'en', {numeric: true})).map(source => {
    const row = make('label', 'source', checkbox(source.name, picked.has(source.id), on => {
      picked[on ? 'add' : 'delete'](source.id);
      label();
    }), make('span', 'grow', source.name), make('span', 'dim', languageOf(source.language)));
    row.dataset.name = source.name.toLowerCase();
    return row;
  });
  const filter = make('input', 'field');
  Object.assign(filter, {type: 'search', placeholder: 'Filter by name', autocomplete: 'off', spellcheck: false});
  filter.setAttribute('aria-label', 'Filter sources by name');
  filter.oninput = () => rows.forEach(row => (row.hidden = !row.dataset.name.includes(filter.value.trim().toLowerCase())));
  const said = make('p', 'bad');
  const no = button('', 'Cancel', () => byId('dialog').close());
  const save = button('main', '', async () => {
    save.disabled = true;
    save.textContent = 'Checking…';
    said.textContent = '';
    try {
      const silent = await send('sources/choose', {sources: [...picked]});
      byId('dialog').close();
      if (silent.length) notice(`Not available right now: ${silent.join(', ')}`);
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
  ask('Search sources', make('p', 'dim', 'You decide where Reelhaul searches. Two or three are enough. Download only what you have the right to.'),
    filter, make('div', 'folder-list', ...rows), said, make('div', 'pair', no, save));
}
