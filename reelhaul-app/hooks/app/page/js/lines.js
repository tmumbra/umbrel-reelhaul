// What the screen says while a film loads. Forty lines, at most five words and 28 letters each, and
// no names of brands or real people.
// EVERY RELEASE GETS FORTY NEW ONES: replace the lines below, nothing else has to change.
const LINES = `
Rewinding with a pencil
Untangling the headphones
Dad is reading the manual
Ironing the bell bottoms
Beating the rug outside
Polishing the hubcaps
Thumbing a ride
Sliding down the banister
Sorting the marbles
Finding the other clog
Waiting by the phone
Wrong number. Dialing again
Borrowing a cup of sugar
Defrosting the freezer
Blow on it. Try again
Shuffling the deck
Buttering the popcorn
Combing the sideburns
Spraying more hairspray
Stacking the firewood
Chasing the ice cream truck
Patching the jeans
Emptying the ashtrays
Turning down the disco
Aunt Betty is parking
Uncle Bob is dancing again
Changing the flash cube
Developing the holiday snaps
Fluffing the orange pillows
Sit back. Not that close
Your sister had it last
Coats on. Coats off again
Paging through the catalog
Skipping the last stair
Rolling up the garden hose
Oiling the bicycle chain
Setting up the card table
Hunting for batteries
Unjamming the gumball machine
Good things take a minute
`.trim().split('\n');

let said = [];
try {
  said = JSON.parse(localStorage.getItem('said')) || [];
} catch {}

/**
 * Another line, at random. None comes back before all the others had their turn, also after the
 * page was closed.
 */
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
