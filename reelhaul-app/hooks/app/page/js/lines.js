// What the screen says while a film loads. Forty lines, at most five words and 28 letters each, and no names of brands or real people.
// EVERY RELEASE GETS FORTY NEW ONES: replace the lines below, nothing else has to change.
const LINES = `
Changing the reel, slowly
Tuning the kitchen radio
Dad knows a shortcut
Brushing the velvet curtains
Looking for the ticket stub
Oiling the squeaky seat
The usher lost his torch
Folding the road map
Winding the tape back in
Turning the record over
Warming up the tubes
Saving you the good seat
The cat sits on it
Grandma is still talking
Setting the egg timer
Pressing the corduroy
Licking the stamp
Dialing. All seven digits
Hanging the bead curtain
Untwisting the macrame
Filling the ice cube tray
Popping corn the slow way
Refilling the lemonade
Fixing it with a hairpin
Checking behind the sofa
Pulling up the knee socks
Adjusting the big collar
Trimming the moustache
Cranking the car window down
Flipping the mattress
Passing notes in class
Trading baseball cards
Blowing up the paddling pool
Catching the last bus
Airing the sleeping bag
Mending the kite
Rolling out the lino
Knocking three times
One more chapter, then bed
Rinsing the thermos flask
`.trim().split('\n');

let said = [];
try {
  said = JSON.parse(localStorage.getItem('said')) || [];
} catch {}

/** Another line, at random. None comes back before all the others had their turn, also after the page was closed. */
export function line() {
  let left = LINES.filter(each => !said.includes(each));
  if (!left.length) {
    said = said.slice(-5);  // a new round never begins with what was just there
    left = LINES.filter(each => !said.includes(each));
  }
  const next = left[Math.floor(Math.random() * left.length)];
  said.push(next);
  try {
    localStorage.setItem('said', JSON.stringify(said));
  } catch {}
  return next;
}
