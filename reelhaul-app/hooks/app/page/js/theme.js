// Light or dark. Remembered on this device.

export const theme = () => (localStorage.getItem('theme') === 'night' ? 'night' : 'day');

let turns = 0;

/**
 * The whole page fades over at once. Without this some parts come later than others, and that
 * looks like a jump.
 */
export function setTheme(name, also = () => {}) {
  const root = document.documentElement, change = () => {
    localStorage.setItem('theme', name);
    showTheme();
    also();
  };
  root.classList.add('dimming');
  // a fast second press takes over
  const mine = ++turns, done = () => mine === turns && root.classList.remove('dimming');
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    change();
    return void requestAnimationFrame(() => requestAnimationFrame(done));
  }
  document.startViewTransition(change).finished.then(done, done);
}

export function showTheme() {
  const night = theme() === 'night';
  document.documentElement.classList.toggle('night', night);
  document.querySelector('meta[name=theme-color]').content = night ? '#28231d' : '#f9e9c9';
}
