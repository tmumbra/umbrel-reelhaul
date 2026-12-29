// The names of the rows: one famous sentence from a film or a show, and it fits what stands under
// it. Forty for each, and every day another one.
const SAY = {
  'Go on where you stopped': [
    'I’ll be back', 'Play it, Sam', 'Just keep swimming', 'To infinity and beyond',
    'There’s no place like home', 'Tomorrow is another day', 'Just when I thought I was out',
    'We were on a break', 'Did I do that?', 'To be continued', 'Just one more thing', 'Wait for it',
    'Same Bat-time, same Bat-channel', 'I’m walking here!', 'Get busy living', 'Here we go again',
    'Pivot!', 'I’ll be right here', 'Nobody puts Baby in a corner', 'Run, Forrest, run!',
    'Keep your friends close', 'I’ll never be hungry again', 'Wax on, wax off',
    'Never give up, never surrender', 'Good night, John-Boy', 'I’ve made a huge mistake',
    'You complete me', 'Adventure is out there', 'Nobody’s perfect', 'Hello, gorgeous',
    'Good morning, Vietnam!', 'I’m getting too old for this', 'Are we there yet?',
    'Not quite my tempo', 'Say what again', 'Snap out of it!', 'After all this time? Always',
    'Wake up, Neo', 'Yo, Adrian!', 'Honey, I’m home!'
  ],
  'Action': [
    'Yippee-ki-yay', 'Hasta la vista, baby', 'Go ahead, make my day', 'I feel the need for speed',
    'Get to the chopper!', 'This is Sparta!', 'Are you not entertained?', 'Shaken, not stirred',
    'Bond. James Bond', 'Welcome to the party, pal', 'Do you feel lucky, punk?',
    'Get off my plane!', 'Why so serious?', 'I’m Batman', 'Avengers, assemble!', 'Hulk smash',
    'I am Iron Man', 'Say what again. I dare you', 'I live my life a quarter mile at a time',
    'Consider that a divorce', 'If he dies, he dies', 'Say hello to my little friend',
    'Book ’em, Danno', 'I love it when a plan comes together', 'I pity the fool',
    'This tape will self-destruct', 'Who loves ya, baby?', 'Good morning, Angels',
    'To the Batmobile!', 'You wouldn’t like me when I’m angry',
    'Dead or alive, you’re coming with me', 'I ain’t got time to bleed',
    'Come with me if you want to live', 'Snakes. Why did it have to be snakes?',
    'Show me the money!', 'Freedom!', 'Let off some steam, Bennett',
    'With great power comes great responsibility', 'There can be only one',
    'I’ve got a very particular set of skills'
  ],
  'Comedy': [
    'May the Schwartz be with you', 'Surely you can’t be serious',
    'I am serious. And don’t call me Shirley', 'I’ll have what she’s having', 'How you doin’?',
    'D’oh!', 'Bazinga!', 'That’s what she said', 'No soup for you!', 'You’re killing me, Smalls',
    'So you’re telling me there’s a chance', 'Stay classy, San Diego', 'It’s just a flesh wound',
    'Party on, Wayne', 'These go to eleven', 'The Dude abides',
    'Strange things are afoot at the Circle K', 'Yeah, baby, yeah!',
    'Nobody expects the Spanish Inquisition!', 'Very nice!', 'Who you gonna call?',
    'All righty then!', 'Smokin’!', 'Is this your homework, Larry?', 'Oh, behave!', 'I am McLovin',
    'Don’t have a cow, man', 'Yada, yada, yada', 'Suit up!', 'Serenity now!',
    'What’chu talkin’ ’bout, Willis?', 'And now for something completely different',
    'Don’t mention the war', 'You sit on a throne of lies', 'Merry Christmas, ya filthy animal',
    'That’ll do, donkey', 'Hello, Newman', 'Kiss my grits', 'He’s not the Messiah',
    'I’m kind of a big deal'
  ],
  'Drama': [
    'You talkin’ to me?', 'You can’t handle the truth!', 'An offer he can’t refuse',
    'Frankly, my dear, I don’t give a damn', 'Life is like a box of chocolates',
    'You had me at hello', 'I’m the king of the world!', 'I coulda been a contender',
    'Here’s looking at you, kid', 'Carpe diem', 'Greed is good', 'Stella!', 'Rosebud',
    'I wish I knew how to quit you', 'How do you like them apples?', 'I’m as mad as hell',
    'The first rule of Fight Club', 'Leave the gun. Take the cannoli', 'Funny how?',
    'I drink your milkshake!', 'Coffee is for closers', 'They call me Mister Tibbs!', 'Say my name',
    'I am the one who knocks', 'Better call Saul', 'I’ll never let go, Jack',
    'Houston, we have a problem', 'We’ll always have Paris', 'Why don’t you come up and see me?',
    'I’m ready for my close-up', 'Who shot J.R.?', 'Pick me. Choose me. Love me',
    'Clear eyes, full hearts, can’t lose', 'Everybody lies', 'What is a weekend?',
    'Forget it, Jake. It’s Chinatown', 'Attica! Attica!', 'Et tu, Brute?', 'To be, or not to be',
    'Of all the gin joints in all the towns'
  ],
  'Scary': [
    'I see dead people', 'Here’s Johnny!', 'You’re gonna need a bigger boat', 'They’re here',
    'It’s alive!', 'Do you like scary movies?', 'Be afraid. Be very afraid',
    'We all go a little mad sometimes', 'A boy’s best friend is his mother', 'Redrum', 'Seven days',
    'I want to play a game', 'We have such sights to show you', 'We all float down here',
    'All work and no play', 'Come play with us, Danny', 'Whatever you do, don’t fall asleep',
    'Hello, Clarice', 'The owls are not what they seem', 'It puts the lotion in the basket',
    'The power of Christ compels you', 'Wanna play?', 'Groovy',
    'They’re coming to get you, Barbara', 'Never feed them after midnight',
    'Listen to them. Children of the night', 'I never drink wine',
    'You just crossed into the Twilight Zone', 'Red light, green light', 'Don’t open. Dead inside',
    'Friends don’t lie', 'What’s in the box?', 'In space, no one can hear you scream',
    'I’ll swallow your soul!', 'Have you checked the children?', 'Now you’re in the sunken place',
    'I ate his liver', 'The calls are coming from inside the house', 'Sometimes dead is better',
    'Beetlejuice! Beetlejuice! Beetlejuice!'
  ],
  'Science fiction': [
    'May the Force be with you', 'I am your father', 'E.T. phone home',
    'Do. Or do not. There is no try', 'Live long and prosper', 'Beam me up, Scotty', 'Great Scott!',
    'Where we’re going, we don’t need roads', 'There is no spoon', 'Red pill or blue pill?',
    'Open the pod bay doors, HAL', 'I’m sorry, Dave', 'The truth is out there', 'I want to believe',
    'Resistance is futile', 'Make it so', 'Engage', 'Space, the final frontier', 'Exterminate!',
    'This is the way', 'These aren’t the droids you’re looking for',
    'I’ve got a bad feeling about this', 'Help me, Obi-Wan Kenobi', 'It’s a trap!',
    'Life finds a way', 'Hold on to your butts', 'Welcome to Jurassic Park', 'I am Groot',
    'We come in peace', 'Get your stinking paws off me', 'Klaatu barada nikto',
    'Danger, Will Robinson!', 'So say we all', 'Game over, man!', 'Get away from her',
    'Like tears in rain', 'The spice must flow', 'Soylent Green is people!',
    'Never tell me the odds', 'Number five is alive'
  ],
  'Fantasy': [
    'You shall not pass!', 'My precious', 'You’re a wizard, Harry', 'Winter is coming',
    'One does not simply walk into Mordor', 'You know nothing, Jon Snow', 'Inconceivable!',
    'As you wish', 'My name is Inigo Montoya', 'We’re not in Kansas anymore',
    'Follow the yellow brick road', 'I’ll get you, my pretty', 'Mischief managed',
    'Expecto patronum!', 'It’s leviosa, not leviosar', 'I am no man', 'Fly, you fools!',
    'Second breakfast?', 'One ring to rule them all', 'Po-ta-toes!', 'Hold the door', 'Dracarys',
    'That’s what I do. I drink and I know things', 'A Lannister always pays his debts', 'Not today',
    'The North remembers', 'Mirror, mirror, on the wall', 'Bibbidi-bobbidi-boo',
    'Some people are worth melting for', 'Hakuna matata', 'I solemnly swear I am up to no good',
    'Open sesame', 'Why is the rum gone?', 'I’m melting! Melting!', 'Off with their heads!',
    'We’re all mad here', 'Avada Kedavra', 'Shame! Shame! Shame!', 'I volunteer as tribute!',
    'Dobby is a free elf'
  ],
  'Everything else': [
    'Supercalifragilisticexpialidocious', 'Round up the usual suspects',
    'Elementary, my dear Watson', 'That’ll do, pig', 'That’s all, folks!', 'What’s up, Doc?',
    'Yabba dabba doo!', 'Toga! Toga!', 'Just the facts, ma’am', 'How sweet it is!',
    'Hi-yo, Silver!', 'Norm!', 'Sock it to me', 'Dyn-o-mite!', 'Nanu nanu',
    'Is that your final answer?', 'Come on down!', 'I’ve fallen, and I can’t get up',
    'You’re fired!', 'The tribe has spoken', 'Good evening', 'Let’s get ready to rumble!',
    'Practically perfect in every way', 'Say goodnight, Gracie', 'Would you believe?',
    'I know nothing!', 'All right, Mr. DeMille', 'You ain’t heard nothin’ yet!',
    'Smarter than the average bear', 'If you build it, he will come', 'Cowabunga!', 'Zoinks!',
    'Sufferin’ succotash!', 'I tawt I taw a puddy tat', 'I’m not bad, I’m just drawn that way',
    'Hey, Boo Boo', 'Up, up and away!', 'Go, go, gadget!', 'Survey says!', 'Jinkies!'
  ],
};
// as they stand on the page, and which one a film goes to when it is several: the clearest
const KINDS = ['Action', 'Comedy', 'Drama', 'Scary', 'Science fiction', 'Fantasy'],
      CLEAR = ['Fantasy', 'Scary', 'Science fiction', 'Comedy', 'Action', 'Drama'];
export const ACROSS = 7;

/**
 * Every screen counts the same days, so all of them say the same. A step of 17 mixes the forty
 * before one comes back, and movies and shows never say the same on one day.
 */
export function sentence(kind, row, now = new Date()) {
  const day = Math.floor((now - now.getTimezoneOffset() * 6e4) / 864e5);
  return SAY[row][(day * 17 + (kind === 'tv' ? 20 : 0)) % 40];
}

/**
 * [[name, films], ...]: the kinds one under the other. Every film is in one row and never in two,
 * and what has no kind comes last. `list` comes in the order it is shown, and `kindsOf` says what
 * each one is.
 */
export function rowsOf(list, kindsOf) {
  const rows = new Map();
  let left = list;
  CLEAR.forEach((name, i) => {
    const films = left.filter(film => kindsOf(film).includes(name)),
          others = CLEAR.slice(i + 1);
    // one alone goes to its other kind, where it has company
    if (films.length === 1 && others.some(other => kindsOf(films[0]).includes(other))) return;
    rows.set(name, films);
    left = left.filter(film => !films.includes(film));
  });
  rows.set('Everything else', left);
  return [...KINDS, 'Everything else'].map(name => [name, rows.get(name) || []])
    .filter(([, films]) => films.length);
}
