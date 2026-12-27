// The end credits: why Reelhaul exists, and whose work it uses, with their licences. The texts are
// made by credits.py.
import {CAST, PROGRAMS, SOURCES, STORY} from './credits.js';
import {button, byId, make} from './dom.js';
import {ask, attempt} from './notice.js';
import {store} from './store.js';

const close = (word = 'Close') => button('', word, () => byId('dialog').close());

/** The whole text of a licence, and the way back to the list. */
async function showLicence({name, text}) {
  const answers = await Promise.all(text.split(' ').map(file => fetch('licences/' + file)));
  if (answers.some(answer => !answer.ok)) throw new Error('This page fell out of the book');
  const words = await Promise.all(answers.map(answer => answer.text()));
  const parts = words.join('\n\n').split(/\n\s*\n/).map(part => part.trim().replace(/\s+/g, ' '));
  const paper = make('div', 'licence', ...parts.filter(Boolean).map(part => make('p', '', part)));
  paper.tabIndex = 0;
  ask(name, paper, make('div', 'pair', button('', 'Back', endCredits), close()));
}

function credit(entry) {
  const link = make('a', '', entry.name);
  Object.assign(link, {href: entry.link, target: '_blank', rel: 'noreferrer'});
  return make(
    'div', 'row',
    make(
      'div', 'grow', make('b', '', link), make('p', 'dim', `${entry.does}. By ${entry.by}`),
      make('p', 'dim', entry.licence)
    ),
    ...(entry.text ? [button('quiet', 'Licence', () => attempt(() => showLicence(entry)))] : [])
  );
}

const story = () => make('div', 'story', ...STORY.map(part => make('p', '', part)));

const cast = () => make(
  'dl', 'cast', ...CAST.flatMap(({job, who}) => [make('dt', '', job), make('dd', '', who)])
);

/** Also from the menu of the Mac app. */
export function endCredits() {
  const here = store.status.mac ? 'mac' : 'umbrel';
  const programs = PROGRAMS.filter(entry => entry.in.includes(here));
  ask(
    'End credits',
    make(
      'div', 'credits', story(), cast(),
      make('p', 'thanks', 'Nobody makes a film alone. These people did the hard parts.'),
      ...[...programs, ...SOURCES].map(credit)
    ),
    make('div', 'pair', close())
  );
}

addEventListener('credits', endCredits);
