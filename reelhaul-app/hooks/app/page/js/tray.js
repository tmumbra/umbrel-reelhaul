// The bar at the bottom: what is selected, where it goes, and the two pull buttons.
import {send} from './api.js';
import {all, byId, count, make, readable} from './dom.js';
import {changed, destination, NEW_FOLDER, onChange, pickedFiles, store} from './store.js';

export function showError(text) {
  byId('error').textContent = text;
}

function draw() {
  const files = pickedFiles();
  const size = readable(files.reduce((sum, file) => sum + file.size, 0));
  byId('summary').textContent = files.length
    ? [count(files.length, 'video') + ' selected', size].filter(Boolean).join(', ')
    : 'Select what you want to pull';
  byId('clear').hidden = byId('choose-folders').hidden = !files.length;
  showError('');
}

// ---------- folders ----------
function openFolders() {
  byId('folder-list').replaceChildren(...pickedFiles().map(folderRow));
  byId('folders').showModal();
}

function folderRow(file) {
  const choice = {folder: '', typed: '', ...store.choices.get(file.key)};
  store.choices.set(file.key, choice);

  const select = make('select');
  select.setAttribute('aria-label', 'Folder for ' + file.name);
  select.add(new Option(file.to, ''));
  store.folders
    .filter(folder => folder !== file.to && !file.to.startsWith(folder + '/'))
    .forEach(folder => select.add(new Option(folder, folder)));
  select.add(new Option('New folder', NEW_FOLDER));
  select.value = choice.folder;
  if (select.selectedIndex < 0) select.value = choice.folder = '';

  const name = make('input');
  name.type = 'text';
  name.placeholder = 'Documentaries';
  name.setAttribute('aria-label', 'New folder name');
  name.value = choice.typed;
  name.oninput = () => {
    choice.typed = name.value;
    showError('');
  };

  const reason = make('p', 'dim');
  const update = () => {
    name.hidden = select.value !== NEW_FOLDER;
    reason.textContent = select.value ? 'Your choice' : file.why;
  };
  select.onchange = () => {
    choice.folder = select.value;
    showError('');
    update();
  };
  update();
  const text = make('div', 'grow', make('p', 'name', file.name), reason);
  return make('div', 'row', text, make('div', 'folder', select, name));
}

// ---------- pulling ----------
async function pull(deleteAfter, onPulled) {
  const buttons = all('.pull');
  buttons.forEach(button => { button.disabled = true; });
  try {
    const files = pickedFiles();
    if (!files.length) throw new Error('Select a video first');
    const items = files.map(file => ({key: file.key, dest: destination(file)}));
    await send('pull', {items, delete: deleteAfter});
    store.picked.clear();
    changed();
    onPulled();
  } catch (error) {
    showError(error.message);
  }
  buttons.forEach(button => { button.disabled = false; });
}

export function startTray(onPulled) {
  onChange(draw);
  byId('choose-folders').onclick = openFolders;
  byId('folders').addEventListener('close', changed);  // the rows show the chosen folders
  byId('clear').onclick = () => {
    store.picked.clear();
    changed();
  };
  all('.pull').forEach(button => { button.onclick = () => pull(button.dataset.delete === 'yes', onPulled); });
}
