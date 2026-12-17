// Small helpers for building the page.

export const byId = id => document.getElementById(id);
export const all = selector => [...document.querySelectorAll(selector)];

/** Create an element. Text is always set as text, so a file name can never become HTML. */
export function make(tag, className = '', ...content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...content);
  return element;
}

export function readable(bytes) {
  if (!bytes) return '';
  if (bytes >= 1e12) return (bytes / 1e12).toFixed(1) + ' TB';
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB';
  return Math.max(1, Math.round(bytes / 1e6)) + ' MB';
}

export const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** Fade from how the page looks now to how it looks after `change`. */
export function smoothly(change) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still || !document.startViewTransition) change();
  else document.startViewTransition(change).ready.catch(() => {});  // a newer fade may replace this one
}
