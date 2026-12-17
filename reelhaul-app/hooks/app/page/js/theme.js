// Day, night, or the same as the device. Remembered on this device.
import {all, smoothly} from './dom.js';

const deviceIsDark = matchMedia('(prefers-color-scheme: dark)');
let theme = localStorage.getItem('theme') || 'day';

function draw() {
  const night = theme === 'night' || (theme === 'auto' && deviceIsDark.matches);
  document.documentElement.classList.toggle('night', night);
  document.querySelector('meta[name=theme-color]').content = night ? '#33261c' : '#f8e8cd';
  all('[data-theme]').forEach(button => button.setAttribute('aria-pressed', button.dataset.theme === theme));
}

export function startTheme() {
  draw();
  deviceIsDark.onchange = draw;
  for (const button of all('[data-theme]')) {
    button.onclick = () => {
      theme = button.dataset.theme;
      localStorage.setItem('theme', theme);
      smoothly(draw);
    };
  }
}
