// Light or dark. Remembered on this device.

export const theme = () => (localStorage.getItem('theme') === 'night' ? 'night' : 'day');

export function setTheme(name) {
  localStorage.setItem('theme', name);
  showTheme();
}

export function showTheme() {
  const night = theme() === 'night';
  document.documentElement.classList.toggle('night', night);
  document.querySelector('meta[name=theme-color]').content = night ? '#28231d' : '#f6ead6';
}
