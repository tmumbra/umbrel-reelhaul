// What the screen says while a film loads. Forty lines, at most five words and 28 letters each, and no names of brands or real people.
// EVERY RELEASE GETS FORTY NEW ONES: replace the lines below, nothing else has to change.
const LINES = `
Threading the film
Warming up the sofa
Hiding the good snacks
Asking the neighbours to hush
Almost. Do not blink
Hold my popcorn
The film needs a breath
Do not touch the remote
Ironing the bell bottoms
Polishing the disco ball
Feeding the lava lamp
Rewinding with a pencil
Wiggling the antenna
Slapping the TV, gently
Waking the projectionist
Combing the shag carpet
Looking for side B
Dad is holding the antenna
Blowing dust off the needle
Parking the station wagon
Stirring the cheese fondue
Untangling the phone cord
Growing sideburns. Wait
Winding the cuckoo clock
The hamster is running
Buttering the popcorn
Fluffing the beanbag
Platform shoes take time
Dimming the orange lamp
Groovy things take time
Somebody sat on the remote
Dusting the wooden TV
Moving the fern
Shaking the instant photo
Counting the stripes again
Mum says five minutes
Finding the other slipper
Waxing the roller skates
Keep on trucking
Borrowing sugar next door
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
