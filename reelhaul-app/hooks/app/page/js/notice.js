// The short note under the title, and the question before deleting.
import {button, byId, make} from './dom.js';

let hide = 0;

export function notice(text, picture) {
  const element = byId('notice');
  element.replaceChildren(...(picture ? [picture] : []), make('span', '', text));
  element.hidden = false;
  clearTimeout(hide);
  hide = setTimeout(() => (element.hidden = true), 6000);
}

/** Runs an action. If it fails, the reason is shown. True if it worked. */
export async function attempt(action) {
  try {
    await action();
    return true;
  } catch (error) {
    notice(error.message);
    return false;
  }
}

/** Opens the one dialog of the page with this content. Escape and a press beside it close it. */
export function ask(title, ...content) {
  const dialog = byId('dialog');
  const heading = make('h2', '', title);
  heading.id = 'dialog-title';
  dialog.replaceChildren(heading, ...content);
  dialog.onclick = event => {  // returning false would undo a press on a checkbox
    if (event.target === dialog) dialog.close();
  };
  if (!dialog.open) dialog.showModal();
  dialog.focus();  // no button looks chosen before the user chose
  return dialog;
}

export function confirmDelete(what, where, yes, more = '') {
  const no = button('', 'Cancel', () => byId('dialog').close());
  const go = button('danger', 'Delete', async () => {
    no.disabled = go.disabled = true;
    go.textContent = 'Deleting…';
    await attempt(yes);
    byId('dialog').close();
  });
  ask(
    `Delete ${what}?`,
    make('p', 'dim', `Gone from ${where} for good. No bin, no time machine.${more}`),
    make('div', 'pair', no, go)
  );
  no.focus();
}
