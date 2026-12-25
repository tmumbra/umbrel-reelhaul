// What the screen says while a film loads. Forty lines, at most five words and 28 letters each, and no names of brands or real people.
// EVERY RELEASE GETS FORTY NEW ONES: replace the lines below, nothing else has to change.
const LINES = `
Stretching the phone cord
Sharpening the pencil first
Shaking the snow globe
Asking the magic ball
Smacking the television
Antenna. Left a bit
Hold still. Now it works
Feeding the parking meter
Hemming the flared trousers
Raking the long carpet
Stirring the fondue
Turning the lava lamp around
Lacing up the roller skates
Dusting the glitter ball
Finding the sticky tape end
Returning a borrowed ladder
Counting the green stamps
Opening the good biscuits
Waiting for the kettle
Letting the dog out
Letting the dog back in
Turning the cushions over
Training the pet rock
Hiding the last cookie
Mom said ask Dad
Unfolding the deck chairs
Waxing the station wagon
Blaming little brother
Finishing the crossword
Pumping up the space hopper
Vacation slides. All 400
Watering the plastic plants
Straightening the wallpaper
Say cheese. Again
Peeling off the platforms
Tightening the headband
Looking under the rug
Wiping the fondue off Dad
Drying the tie-dye
It was fine in 1974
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
