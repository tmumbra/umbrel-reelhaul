// The videos, and what the user has selected.
import {getFiles} from './api.js';

export const NEW_FOLDER = '+';

export const store = {
  files: [],
  folders: [],
  version: 0,
  emby: null,          // {connected, url}
  picked: new Set(),   // keys of selected files
  choices: new Map(),  // key -> {folder, typed}; no entry means the suggestion
};

const listeners = [];

export const onChange = listener => listeners.push(listener);
export const changed = () => listeners.forEach(listener => listener());
export const pickedFiles = () => store.files.filter(file => store.picked.has(file.key));

export async function reload() {
  const {files, folders, version} = await getFiles();
  Object.assign(store, {files, folders, version});
  const available = new Set(files.filter(file => file.ready).map(file => file.key));
  store.picked.forEach(key => available.has(key) || store.picked.delete(key));
  changed();
}

export function pick(keys, on) {
  keys.forEach(key => (on ? store.picked.add(key) : store.picked.delete(key)));
  changed();
}

/** The folder to show: the user's choice, or the suggestion. */
export function folderShown(file) {
  const {folder, typed} = store.choices.get(file.key) || {};
  return (folder === NEW_FOLDER ? typed.trim() : folder) || file.to;
}

/** The folder to send to the app: empty for the suggestion. */
export function destination(file) {
  const {folder = '', typed = ''} = store.choices.get(file.key) || {};
  if (folder !== NEW_FOLDER) return folder;
  if (!typed.trim()) throw new Error('Enter a name for the new folder: ' + file.title);
  return typed.trim();
}
