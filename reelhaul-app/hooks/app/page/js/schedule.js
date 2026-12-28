// Titles that download by themselves as soon as they are available.
import {send} from './api.js';
import {icon} from './art.js';
import {button, byId, make, ranges, segmented} from './dom.js';
import {ask, notice} from './notice.js';
import {cover} from './pictures.js';
import {CLOUDS, store} from './store.js';
import {turnOn} from './turnon.js';
import {drop} from './journey.js';
import {QUALITIES, lastQuality, rememberQuality} from './quality.js';

const list = make('div', 'jobs');
const card = make(
  'section', '', make('div', 'label', make('h2', '', 'Next in line')),
  make('div', 'card list', list)
);
let drawn = '';

export const scheduleCard = () => card;

const TEXTS = {
  movie: 'Comes home once, as soon as a decent copy exists',
  tv: 'Every new episode comes home by itself. Like a good dog'
};

/** "Season 2, Episodes 3 and 5" */
function chosen(only) {
  const seasons = [...new Set(only.map(([season]) => season))];
  if (seasons.length > 1) return `${only.length} episodes in ${seasons.length} seasons`;
  const numbers = only.map(([, number]) => number).sort((a, b) => a - b);
  return `Season ${seasons[0]}, Episode${only.length > 1 ? 's' : ''} ${ranges(numbers)}`;
}

const PLACES = {
  putio: 'to Put.io',
  offcloud: 'to Offcloud'
};

/** How often it is looked for, once it is out or when nobody knows the day. */
export const looks = ({pace}) =>
  (pace && pace <= 3600     ? 'looks every hour'
     : pace && pace < 86400 ? 'looks every 6 hours'
                            : 'looks once a day');

function about({kind, year, date, pace, checked, last, problem, only, better, other, quality, to}) {
  if (problem) return problem;
  const day = new Date(date * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'long'});
  const when = !checked ? 'first look in a moment'
    : date && !pace     ? `looks again on ${day}`
                        : [date && 'out already', looks({pace})].filter(Boolean).join(', ');
  const what = only.length ? chosen(only)
    : kind === 'movie'     ? 'Movie'
    : last?.[0] && last[1] ? `New episodes after Season ${last[0]}, Episode ${last[1]}`
    : last?.[0]            ? `New episodes after Season ${last[0]}`
                           : 'New episodes';
  return [
    what, year, quality, PLACES[to], better && `better than ${better}`, other && 'another version',
    when
  ].filter(Boolean)
    .join(', ');
}

export function drawSchedule({schedule}) {
  const now = JSON.stringify(schedule);
  if (now === drawn) return;
  drawn = now;
  card.hidden = !schedule.length;
  list.replaceChildren(...schedule.map(wish => {
    const remove = button('round', icon('close'), () => drop(wish));
    remove.title = 'Remove';
    remove.setAttribute('aria-label', 'Remove ' + wish.title);
    return make('div', 'job', cover('mini', wish.title, [], wish),
        make('div', 'grow', make('b', '', wish.title), make('p', 'dim', about(wish))),
        make('div', 'buttons', remove));
  }));
}

/** One labelled choice in a window: the name on the left, the buttons on the right. */
const choice = (name, control) => make('div', 'choice', make('span', 'dim', name), control);

export function askSchedule(query, likely = 'movie') {
  const typed = query.match(/^(.+?) \(?((?:19|20)\d\d)\)?$/);  // "Some Film 2027"
  const coming = typed && Number(typed[2]) <= new Date().getFullYear() + 3;
  const field = (name, value, label) => {
    const element = make('input', 'field');
    Object.assign(element, {name, value, placeholder: label, autocomplete: 'off',
        spellcheck: false});
    element.setAttribute('aria-label', label);
    return element;
  };
  const title =
    field('title', coming ? typed[1] : query.replace(/ s\d{1,2}(e\d{1,3})?$/i, ''), 'Title');
  const year = field('year', coming ? typed[2] : '', 'Year, if you know it');
  year.inputMode = 'numeric';
  let kind = / s\d{1,2}(e\d{1,3})?$/i.test(query) ? 'tv' : likely;
  const text = make('p', 'dim');
  const said = make('p', 'bad');
  const draw = () => {
    text.textContent = TEXTS[kind];
    year.hidden = kind === 'tv';
  };
  const go = make('button', 'main', 'Schedule');
  let quality = lastQuality();
  let to = 'here';
  const clouds = Object.entries(CLOUDS).filter(([service]) => store.status.services[service].set);
  const choices = [
    choice(
      'Quality',
      segmented(
        'Quality', QUALITIES.map(each => [each, each]), quality,
        value => rememberQuality(quality = value)
      )
    ),
    ...(
      clouds.length
        ? [choice(
            'Download to',
            segmented(
              'Download to', [['here', store.status.mac ? 'This Mac' : 'This Umbrel'], ...clouds],
              to, value => (to = value)
            )
          )]
        : []
    )
  ];
  const form = make('form', 'plan', segmented('Type', [['movie', 'Movie'], ['tv', 'TV show']], kind,
      value => {
    kind = value;
    draw();
  }), title, year, text, ...choices, said,
      make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), go));
  form.onsubmit = async event => {
    event.preventDefault();
    const wish = {title: title.value.trim(), kind, year: kind === 'movie' ? year.value.trim() : '',
        quality, to};
    if (to === 'here' && !store.status.home.on && !await turnOn()) return;
    try {
      await send('schedule', wish);
      byId('dialog').close();
      notice(`${wish.title} is scheduled`);
    } catch (error) {
      if (form.isConnected) said.textContent = error.message;
      else notice(error.message);
    }
  };
  draw();
  ask('Save me a seat', make('p', 'dim', 'Name it now, get it the day it is out'), form);
}
