// The names of the rows: one sentence from a film or a show. Ten for each, and every three days the
// next one.
const SAY = {
  movie: {
    'Go on where you stopped': [
      'I’ll be back', 'Play it, Sam', 'Just keep swimming', 'To infinity and beyond',
      'There’s no place like home', 'Tomorrow is another day', 'Get busy living',
      'We’ll always have Paris', 'Just when I thought I was out', 'I’m walking here!'
    ],
    'Action': [
      'Yippee-ki-yay', 'Go ahead, make my day', 'Hasta la vista, baby', 'I feel the need for speed',
      'Shaken, not stirred', 'Get to the chopper', 'Are you not entertained?',
      'This is Sparta!', 'Welcome to the party, pal', 'I live my life a quarter mile at a time'
    ],
    'Comedy': [
      'Surely you can’t be serious', 'I’ll have what she’s having', 'You’re killing me, Smalls',
      'So you’re telling me there’s a chance', 'You stay classy, San Diego', 'I am McLovin',
      'It’s just a flesh wound', 'The Dude abides', 'Party on, Wayne', 'These go to eleven'
    ],
    'Drama': [
      'You can’t handle the truth', 'Say hello to my little friend', 'You had me at hello',
      'Frankly, my dear, I don’t give a damn', 'I coulda been a contender',
      'An offer he can’t refuse', 'Life was like a box of chocolates', 'Carpe diem',
      'You talkin’ to me?', 'I’m the king of the world'
    ],
    'Scary': [
      'I see dead people', 'Here’s Johnny!', 'They’re here', 'Be afraid. Be very afraid',
      'It’s alive!', 'We all go a little mad sometimes', 'Do you like scary movies?',
      'You’re gonna need a bigger boat', 'Whatever you do, don’t fall asleep',
      'They’re coming to get you, Barbara'
    ],
    'Fantasy': [
      'You shall not pass', 'My precious', 'One does not simply walk into Mordor', 'As you wish',
      'Inconceivable!', 'We’re not in Kansas anymore', 'Follow the yellow brick road',
      'Mischief managed', 'You’re a wizard, Harry', 'There can be only one'
    ],
    'Science fiction': [
      'I’ve seen things you people wouldn’t believe', 'May the Force be with you',
      'There is no spoon', 'Open the pod bay doors, HAL', 'E.T. phone home', 'Great Scott!',
      'I am your father', 'We don’t need roads', 'Life finds a way', 'There is no try'
    ],
    'Everything else': [
      'Nobody’s perfect', 'Here’s looking at you, kid', 'I’ll be right here',
      'Round up the usual suspects', 'Houston, we have a problem', 'I’m as mad as hell',
      'Toga! Toga!', 'That’ll do, pig', 'Stella!', 'Bond. James Bond'
    ],
  },
  tv: {
    'Go on where you stopped': [
      'Just one more thing', 'Same Bat-time, same Bat-channel', 'We were on a break', 'Wait for it',
      'Pivot!', 'Yada, yada, yada', 'I’ve made a huge mistake', 'Good night, John-Boy',
      'Did I do that?', 'To be continued'
    ],
    'Action': [
      'I love it when a plan comes together', 'Book ’em, Danno', 'Who loves ya, baby?',
      'Good morning, Angels', 'This tape will self-destruct', 'Events occur in real time',
      'You wouldn’t like me when I’m angry', 'To the Batmobile!', 'Hi-yo, Silver!', 'Details matter'
    ],
    'Comedy': [
      'How you doin’?', 'D’oh!', 'No soup for you!', 'Bazinga!', 'That’s what she said',
      'Don’t have a cow, man', 'What’chu talkin’ ’bout, Willis?', 'Serenity now!', 'Kiss my grits',
      'Suit up!'
    ],
    'Drama': [
      'I am the one who knocks', 'Say my name', 'Clear eyes, full hearts, can’t lose',
      'You come at the king, you best not miss', 'That’s what the money is for',
      'What is a weekend?', 'Pick me. Choose me. Love me', 'Everybody lies',
      'Not great, not terrible', 'Who shot J.R.?'
    ],
    'Scary': [
      'Friends don’t lie', 'The owls are not what they seem', 'Hello, boils and ghouls',
      'The rest is confetti', 'Coffee and contemplation', 'You just crossed into the Twilight Zone',
      'Look at the flowers', 'Good evening', 'Red light, green light', 'Don’t open. Dead inside'
    ],
    'Fantasy': [
      'Winter is coming', 'You know nothing, Jon Snow', 'Hold the door', 'Dracarys',
      'A Lannister always pays his debts', 'I drink and I know things', 'Valar morghulis',
      'Not today', 'Chaos is a ladder', 'The North remembers'
    ],
    'Science fiction': [
      'The truth is out there', 'Live long and prosper', 'Make it so', 'Resistance is futile',
      'Space, the final frontier', 'Exterminate!', 'This is the way', 'I want to believe', 'Engage',
      'So say we all'
    ],
    'Everything else': [
      'And now for something completely different', 'Would you believe it?', 'Nanu nanu',
      'How sweet it is!', 'Dyn-o-mite!', 'Norm!', 'Sock it to me', 'I know nothing!',
      'Say goodnight, Gracie', 'Now cut that out'
    ],
  },
};
const KINDS = ['Action', 'Comedy', 'Drama', 'Scary', 'Fantasy', 'Science fiction'];
export const ACROSS = 7;

/** Every screen counts the same days, so all of them say the same. */
export const sentence = (kind, row, now = new Date()) =>
  SAY[kind][row][Math.floor((now - now.getTimezoneOffset() * 6e4) / 864e5 / 3) % 10];

/**
   [[name, films], ...]: the kinds one under the other, seven across. Every film is in one row and
   never in two. The rows of the kinds are full, and what is left over comes last. `list` comes in
   the order it is shown, and `kindsOf` says what each one is.
 */
export function rowsOf(list, kindsOf) {
  const place = new Map(list.map((film, i) => [film, i])),
        byPlace = (a, b) => place.get(a) - place.get(b),
        many = name => list.filter(film => kindsOf(film).includes(name)).length;
  // the rarest kind says most: a scary drama is scary
  const rare = KINDS.map((name, i) => [many(name), i, name])
                 .sort((a, b) => a[0] - b[0] || a[1] - b[1])
                 .map(each => each[2]);
  const groups = new Map(KINDS.map(name => [name, []])),
        spare = films => films.slice(films.length - (films.length % ACROSS));
  for (const film of list) groups.get(rare.find(name => kindsOf(film).includes(name)))?.push(film);
  for (const [name, films] of groups) {  // what does not fill a row in one kind fills it in another
    const open = (ACROSS - (films.length % ACROSS)) % ACROSS,
          fits =
            [...groups]
              .filter(([other]) => other !== name)
              .flatMap(
                ([other, its]) =>
                  spare(its).filter(film => kindsOf(film).includes(name)).map(film => [film, other])
              )
              .sort((a, b) => byPlace(a[0], b[0]))
              .slice(0, open);
    if (!open || fits.length < open) continue;
    for (const [film, other] of fits)
      groups.set(other, groups.get(other).filter(each => each !== film));
    groups.set(name, [...groups.get(name), ...fits.map(([film]) => film)].sort(byPlace));
  }
  const rows =
    KINDS
      .map(
        name =>
          [name,
           groups.get(name).slice(0, groups.get(name).length - (groups.get(name).length % ACROSS))]
      )
      .filter(([, films]) => films.length);
  const shown = new Set(rows.flatMap(([, films]) => films)),
        rest = list.filter(film => !shown.has(film));
  return rest.length ? [...rows, ['Everything else', rest]] : rows;
}
