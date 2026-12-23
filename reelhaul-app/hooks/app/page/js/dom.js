// Small helpers for building the page.

export const byId = id => document.getElementById(id);
export const all = (selector, inside = document) => [...inside.querySelectorAll(selector)];

/** Create an element. Text is always set as text, so a file name can never become HTML. */
export function make(tag, className = '', ...content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...content);
  return element;
}

export function button(className, content, press) {
  const element = make('button', className, content);
  element.type = 'button';
  element.onclick = press;
  return element;
}

export function readable(bytes) {
  if (!bytes) return '';
  if (bytes >= 1e12) return (bytes / 1e12).toFixed(1) + ' TB';
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(bytes >= 1e11 ? 0 : 1) + ' GB';
  return Math.max(1, Math.round(bytes / 1e6)) + ' MB';
}

export const count = (number, word) => `${number} ${number === 1 ? word : word.replace(/([^aeiou])y$/, '$1ie') + 's'}`;

/** "3, 5 and 7 to 9" */
export function ranges(numbers) {
  const found = [];
  for (const number of numbers) {
    if (found.at(-1)?.[1] === number - 1) found.at(-1)[1] = number;
    else found.push([number, number]);
  }
  const texts = found.flatMap(([first, last]) => (last - first > 1 ? [`${first} to ${last}`] : first === last ? [`${first}`] : [`${first}`, `${last}`]));
  return texts.length > 1 ? `${texts.slice(0, -1).join(', ')} and ${texts.at(-1)}` : texts[0];
}

/** One choice out of a few, with a highlight that slides. `options` holds [value, label or icon, spoken name]. */
export function segmented(label, options, value, choose) {
  const bar = make('div', 'bar');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', label);
  bar.style.setProperty('--n', options.length);
  const show = now => {
    const place = options.findIndex(([each]) => each === now);
    bar.classList.toggle('none', place < 0);
    bar.style.setProperty('--at', Math.max(0, place));
    all('button', bar).forEach((each, i) => each.setAttribute('aria-pressed', i === place));
  };
  bar.append(...options.map(([each, content, spoken]) => {
    const element = button('', content, () => {
      show(each);
      choose(each);
    });
    if (spoken) element.title = spoken;
    if (spoken) element.setAttribute('aria-label', spoken);
    return element;
  }));
  show(value);
  bar.show = show;
  return bar;
}

export function toggle(label, on, change) {
  const element = button('switch', '', () => {
    const now = element.getAttribute('aria-checked') !== 'true';
    element.setAttribute('aria-checked', now);
    change(now);
  });
  element.setAttribute('role', 'switch');
  element.setAttribute('aria-label', label);
  element.setAttribute('aria-checked', on);
  return element;
}

export function checkbox(label, checked, change) {
  const box = make('input', 'check');
  box.type = 'checkbox';
  box.checked = checked;
  box.setAttribute('aria-label', label);
  box.onchange = () => change(box.checked);
  return box;
}

/** Thousands of posters are drawn a screenful at a time. `more` runs once, just before the end of `parent` comes into view. */
export function onEnd(parent, more) {
  parent.querySelector(':scope > .the-end')?.remove();
  if (!more) return;
  const end = make('div', 'the-end');
  parent.append(end);
  const near = new IntersectionObserver(seen => {
    if (!seen.some(each => each.isIntersecting)) return;
    near.disconnect();
    if (end.isConnected) more();
  }, {rootMargin: '1500px'});
  near.observe(end);
}

/** A soft entrance for a new page. */
export function enter(element) {
  element.classList.remove('enter');
  void element.offsetWidth;  // starts the animation again
  element.classList.add('enter');
}
