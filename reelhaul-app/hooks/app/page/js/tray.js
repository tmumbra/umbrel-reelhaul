// The bar at the bottom: what is selected, where it goes, and the two pull buttons.
import {send} from './api.js';
import {all, byId, count, make, readable} from './dom.js';
import {changed, destination, NEW_FOLDER, onChange, pickedFiles, store} from './store.js';

let pulling = false;

/** The panel slides up when something is selected, and away when nothing is. */
function showTray(on) {
  byId('tray').classList.toggle('up', on);
  byId('tray').inert = !on;
}

function showError(text) {
  byId('error').textContent = text;
}

function draw() {
  const files = pickedFiles();
  showTray(files.length > 0);
  if (!files.length) return;  // the text stays while the panel slides away
  const size = readable(files.reduce((sum, file) => sum + file.size, 0));
  byId('summary').textContent = [count(files.length, 'video'), size].filter(Boolean).join(', ');
  for (const button of [byId('clear'), byId('choose-folders'), ...all('.pull')]) button.disabled = pulling;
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
  const files = pickedFiles();
  let problem = '';
  pulling = true;
  draw();
  try {
    const items = files.map(file => ({key: file.key, dest: destination(file)}));
    await send('pull', {items, delete: deleteAfter});
    store.picked.clear();
    onPulled();
  } catch (error) {
    problem = error.message;
  }
  pulling = false;
  changed();
  showError(problem);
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
