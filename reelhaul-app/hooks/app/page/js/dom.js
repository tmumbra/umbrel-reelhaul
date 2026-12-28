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

/**
 * A large title stays on one line: a long one gets smaller letters. Only one that would become too
 * small to read takes two lines.
 */
const SMALLEST = 28;
function fitTitle(title) {
  title.style.fontSize = '';
  title.classList.add('one-line');
  const room = title.clientWidth, needs = title.scrollWidth,
        usual = parseFloat(getComputedStyle(title).fontSize);
  if (!room || needs <= room) return;
  let size = Math.ceil(usual * room / needs);
  // small letters are a little wider than large ones
  do title.style.fontSize = `${size}px`;
  while (title.scrollWidth > room && --size >= SMALLEST);
  if (size >= SMALLEST) return;
  title.style.fontSize = `${Math.min(SMALLEST, usual)}px`;
  title.classList.remove('one-line');
}

/** Where the words of the title end. What is behind them stays quiet up to there. */
function shade(title) {
  const words = document.createRange();
  words.selectNodeContents(title);
  document.documentElement.style.setProperty(
    '--words', `${Math.round(words.getBoundingClientRect().right)}px`
  );
}
const fitting = new ResizeObserver(seen => {
  for (const {target, contentRect: {width}} of seen) {
    if (!target.isConnected) fitting.unobserve(target);
    else if (target.fitted !== width + target.textContent) target.fitted = width
        + target.textContent, fitTitle(target), shade(target);
  }
});

export function headline(text = '') {
  const title = make('h1', 'one-line', text);
  fitting.observe(title);
  return title;
}

/** The titles of a page that was drawn just now have their size before anybody sees them. */
export const fitTitles = () => all('#content h1.one-line').forEach(fitTitle);

/** Another text in the same large title. */
export function retitle(title, text) {
  if (title.textContent === text) return;
  title.textContent = text;
  title.fitted = '';
  fitTitle(title);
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

/** "1 h 40 min" */
export function long(minutes) {
  const all = Math.max(1, Math.round(minutes));
  return [all >= 60 && `${Math.floor(all / 60)} h`, all % 60 && `${all % 60} min`]
      .filter(Boolean).join(' ');
}

export const wait = time => new Promise(done => setTimeout(done, time));

/** The page for watching, and not the back office. */
export const isWeb = () => Boolean(document.body.dataset.web);

/** The name over a card, and what stands at the end of its line. */
export const label = (title, ...end) => make('div', 'label', make('h2', '', title), ...end);

/** A title as it is compared: only its letters and numbers. */
export const bare = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export const count = (number, word) =>
  `${number} ${number === 1 ? word : word.replace(/([^aeiou])y$/, '$1ie') + 's'}`;

/** "3, 5 and 7 to 9" */
export function ranges(numbers) {
  const found = [];
  for (const number of numbers) {
    if (found.at(-1)?.[1] === number - 1)
      found.at(-1)[1] = number;
    else
      found.push([number, number]);
  }
  const texts = found.flatMap(
    ([first, last]) =>
      (last - first > 1   ? [`${first} to ${last}`]
         : first === last ? [`${first}`]
                          : [`${first}`, `${last}`])
  );
  return texts.length > 1 ? `${texts.slice(0, -1).join(', ')} and ${texts.at(-1)}` : texts[0];
}

/**
 * One choice out of a few, with a highlight that slides. `options` holds [value, label or icon,
 * spoken name].
 */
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

/**
 * Thousands of posters are drawn a screenful at a time. `more` runs once, just before the end of
 * `parent` comes into view.
 */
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

/** Every page comes in the same way, in the back office too: a short breath, then it fades in. */
const BREATH = 50, FADE = 300;
export const ARRIVES = BREATH + FADE;
let coming = null;
export function comeIn() {
  coming?.cancel();
  coming = null;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  coming = byId('content').animate(
    [{opacity: 0}, {opacity: 1}],
    {duration: FADE, delay: BREATH, easing: 'ease-in-out', fill: 'backwards'}
  );
}

/**
 * Plays a film or a song. A browser may refuse until somebody has pressed something. The
 * Play button is there for that, so it is no error.
 */
export const playOn = media => media.play().catch(() => {});
