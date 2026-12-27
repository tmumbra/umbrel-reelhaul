// The quality the user picked last. It is remembered on this device, and starts as the one in
// Settings.
import {send} from './api.js';
import {button, make, segmented} from './dom.js';
import {attempt} from './notice.js';
import {store} from './store.js';

const KEY = 'quality';
export const QUALITIES = ['2160p', '1080p', '720p'];

export const lastQuality = () =>
  (QUALITIES.includes(localStorage.getItem(KEY)) ? localStorage.getItem(KEY)
                                                 : store.status.search.quality);
export const rememberQuality = quality => localStorage.setItem(KEY, quality);

/** "New episodes come in 1080p", and Change. For a followed show the change counts at once. */
export function qualityLine(wish) {
  const line = make('div', 'quality-line');
  const draw = () => {
    const quality = wish()?.quality || lastQuality();
    line.replaceChildren(make('span', 'dim', `New episodes come in ${quality}`),
        button('', 'Change', () =>
      line.replaceChildren(segmented('Quality', QUALITIES.map(each => [each, each]), quality,
          async value => {
        rememberQuality(value);
        const now = wish();
        if (now) await attempt(() => send('schedule/change',
            {id: now.id, quality: value, to: now.to || 'here'}));
        draw();
      }))));
  };
  draw();
  line.redraw = draw;
  return line;
}
