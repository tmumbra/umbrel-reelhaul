// What is behind a page, as a hologram: lines first, then the eyes, then the whole face. It turns,
// breathes and watches you. Records, books and films without a poster have no face, so there it is
// their whole drawing. This screen draws it: from the poster, or from the best close-up of the film
// when nobody is on the poster. The server only gives the picture, so it never gets warm from it.
import {byId} from './dom.js';
import {make, startMaker} from './maker.js';

// seconds until it is all there. What it does afterwards stays slow
const W = 720, H = 1080, KEEP = 12, NOBODY = [.5, .5, .5], ENTRY = .7, QUICK = .2,
      SMALL = 4,
      PATIENT = 500;  // for a face that nobody knows yet. Without it the poster lies calm
const FOIL = {
  day:
    [[62, 134, 124], [134, 132, 92], [186, 132, 68], [190, 104, 62], [164, 84, 76], [122, 92, 112]],
  night: [
    [86, 178, 164], [170, 196, 160], [240, 200, 134], [240, 158, 98], [214, 112, 92],
    [150, 122, 142]
  ]
};
const FRONT =
  'attribute vec2 a;varying vec2 q;void main(){q=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0,1);}';
// all places are those of a screen of 1920 wide. Its light covers the menu, but the picture itself
// begins under it. The picture fills the screen, and beside it it goes on as in a mirror. It is
// light from edge to edge, and quiet right behind the words, the menu and the rows. `calm` is 0 for
// a face, 1 without anybody and 2 for the light alone. `tall` is how high the picture is, for a
// width of 1. `low` is where the words end: 732 beside a poster, 628 above the row of Home
const PAINT = `precision highp float;
varying vec2 q;
uniform sampler2D m, photo;
uniform vec4 at;
uniform vec3 face;
uniform vec2 look;
uniform float tall, t, wake, alpha, born, night, gap, voice, low, calm, ends;
uniform vec3 foil[6];
vec3 col(float x) {
  x = fract(x) * 6.;
  float f = fract(x);
  f = f * f * (3. - 2. * f);
  int i = int(floor(x));
  vec3 a, b;
  for (int k = 0; k < 6; k++) {
    if (k == i)
      a = foil[k];
    if (k == i + 1 || (i == 5 && k == 0))
      b = foil[k];
  }
  return mix(a, b, f);
}
void main() {
  vec2 s = q * vec2(1920., 1080.), uv = (s - at.xy) / at.zw;
  float young = 1. - born;
  uv = face.xy + (uv - face.xy) * (1. - .006 * sin(t * .55) * wake - .035 * young * young);
  uv.x += sin(s.y * .045 + t * 1.1) * .012 * young * young;
  vec2 far = (uv - face.xy) * vec2(1., tall) / face.z;
  float round = exp(-dot(far, far) * 1.1);
  uv -= look * vec2(1., .825 / tall) * wake * face.z *
        (.115 * round - .03);  // the head turns: the nose goes further than the ears
  vec2 out_ = max(-uv, vec2(uv.x - 1., -1.));
  float past = max(smoothstep(-.022, .028, out_.x), smoothstep(-.004, .022, out_.y * tall));
  uv.x = 1. - abs(1. - abs(uv.x));
  // left and right the picture goes on as in a mirror, and what is behind the head goes on above
  uv.y = max(uv.y, .01);
  float h = texture2D(m, uv).r * 2. - 1.;
  uv -= look * wake * face.z * h * .012 * round;
  float v = texture2D(m, uv).r * 2. - 1., l = texture2D(photo, uv).r;
  if (past > 0.) {
    vec2 both = vec2(
        0.
    );  // but only its light and colour: nobody is there twice, and no letter stands backwards
    for (int i = 0; i < 14; i++) {
      float a = float(i) * 2.4, r = sqrt((float(i) + .5) / 14.) * .22 * past;
      vec2 near = uv + vec2(cos(a), sin(a) / tall) * r;
      both += vec2(texture2D(m, near).r * 2. - 1., texture2D(photo, near).r) / 14.;
    }
    v = mix(v, both.x * .25, past);
    l = mix(l, both.y, past);
  }
  // the picture begins under the menu, and only its light goes on behind it
  float menu = smoothstep(165., 84., s.y);
  v *= 1. - menu;
  l = mix(l, .5, menu);
  // and under the rows no printed letter disturbs the names of the films
  v *= mix(.1, 1., smoothstep(low + 260., low + 60., s.y));
  if (calm > 1.5) {
    v = .6 * sin(s.x * .0034 + t * .09 + sin(s.y * .0052 - t * .07) * 1.7);
    l = .5;
  }
  float fade = tall > .9 ? mix(.12, 1., smoothstep(1040., 1480., s.x))
                         : 1. - .66 * smoothstep(1120., 520., s.x) * smoothstep(90., 230., s.y) *
                                    smoothstep(low + 150., low - 20., s.y);
  fade *= mix(.46, 1., smoothstep(0., 210., s.y)) *
          mix(.24, 1., smoothstep(low + 270., low - 40., s.y)) *
          (calm < .5 && tall > .9 ? smoothstep(1., .9, uv.y)
                                  : 1.);  // it is light from edge to edge, and only right behind
                                          // the words, the menu and the rows it keeps quiet
  if (calm > 1.5)
    fade = .8 - .62 * smoothstep(60., 620., s.y);
  else {
    float along = (s.y - low + 33.) / 74.;
    fade *= 1. - .8 * exp(-along * along) * (1. - smoothstep(ends + 10., ends + 260., s.x));
  }  // and along the buttons, as far as they reach
  float p = (s.y + v * 6.) / gap, d = (p - floor(p + .5)) * gap * 2., line = exp(-d * d / 7.);
  vec3 c =
      col(s.x / 950. + s.y / 1050. + v * .17 + l * .10 + t * .006 * wake +
          (look.x * .20 + look.y * .10) * wake);
  float band = (s.x - 1390. + (s.y - 445.) * .4 - look.x * 480.) / 170.,
        shine = exp(-band * band) * wake;
  float much;
  if (night > .5) {
    much = (.05 + .20 * (v + 1.) * (v + 1.)) * (.62 + .80 * l);
    c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, 1.28);
  } else {
    float d = pow(max(0., .80 - v) / 1.80, 1.5);
    much = tall > .9 ? .92 * d + .30 * min(1., 1.25 * (1. - l))
                     : .20 * d + 1.10 * pow(1. - l, 1.35) + .03;
    c = mix(c, vec3(.30, .15, .09), .34 * smoothstep(-.2, -1., v));
  }
  {
    float pass = (s.y - low - 200. + 950. * born) / 95.;
    much *= 1. + .9 * exp(-pass * pass) * smoothstep(0., .15, young);
  }
  much = min(.90 + .1 * voice, much * (1. + .30 * shine + voice * (.25 + .85 * round))) *
         mix(.70 + .36 * line, 1.5 * line, young * young) * fade * alpha *
         smoothstep(
             0., .42,
             born * 1.5 - .62 * min(1., length(far) * .55) -
                 .35 * (night > .5 ? .5 - .5 * v : .5 + .5 * v) * young
         );
  float g = fract(sin(dot(gl_FragCoord.xy, vec2(12.98, 78.23))) * 43758.5) - .5;
  much = max(0., much + g * .004);
  gl_FragColor = vec4(c * much, much);
}`;
const known = new Map();  // the name of a film -> its two pictures on the graphics chip
const still = matchMedia('(prefers-reduced-motion:reduce)'),
      soft = x => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
      between = (x, a, b) => Math.max(a, Math.min(b, x));
const LIGHT = {id: 'light', pictures: [''], sure: true, light: true},
      waiting = [];  // pictures that wait to become a shape
let lit = true, lamp = 1, doing = false, asked = 0;
let canvas, gl, at = {}, finder, helper, now = null, next = null, before = null, part = 0, old = 0,
                oldAt = 0, leaves = .8, look = [0, 0], aim = null, wake = 0, clock = 0, last = 0,
                since = 0, wait = 0, voice = 0, floor = 732, ends = 0, hushed = 0,
                looked = 0, says = null, drawn = false, quiet = () => false, lands = 0;

function program() {
  const made = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, FRONT], [gl.FRAGMENT_SHADER, PAINT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) return false;
  gl.useProgram(made);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(made, 'a');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  for (const name of
         ['at', 'face', 'look', 't', 'wake', 'alpha', 'born', 'night', 'gap', 'voice', 'low',
          'calm', 'ends', 'foil', 'photo', 'tall'])
    at[name] = gl.getUniformLocation(made, name);
  gl.uniform1i(at.photo, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  return true;
}

function texture(picture) {
  const made = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);  // the maker leaves it upside down
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  if (picture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, picture);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 1, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE,
      new Uint8Array([128]));
  for (const [name, value] of [
         [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
         [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]])
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  return made;
}

/**
 * The picture of this film, or its poster, turned into its shape. Tries the next address when
 * there is none at the first.
 */
function load(film) {
  const had = known.get(film.id);
  // somebody read the letters on its poster meanwhile: it is made once more, and stays until then
  const written = String(film.letters || ''), same = had?.from === film.pictures[0];
  if (same && had.written === written) return;
  if (film.light) {
    const [shape, photo] = [0, 1].map(() => texture());
    return known.set(film.id, {from: film.pictures[0], size: [16, 9], shape, photo});
  }
  // the film gave a better picture meanwhile
  if (had && !same) [had.shape, had.photo].forEach(each => each && gl.deleteTexture(each));
  const mine = same ? had : {from: film.pictures[0]};
  mine.written = written;
  known.set(film.id, mine);
  if (known.size > KEEP) {
    const [first] = [...known.keys()].filter(id => ![now?.id, before?.id, LIGHT.id].includes(id));
    const gone = known.get(first);
    known.delete(first);
    [gone.shape, gone.photo].forEach(each => each && gl.deleteTexture(each));
  }
  const image = new Image(), addresses = [...film.pictures];
  image.onerror = () =>
    (addresses.length ? (image.src = addresses.shift()) : (known.delete(film.id), film.lost?.()));
  image.onload = () => {
    waiting.push({id: film.id, work: () => known.get(film.id) === mine && form(film, mine, image)});
    turn();
  };
  image.onerror();
}

/** The part of the poster that is shown becomes a shape. */
async function form(film, mine, image) {
  const [bar = 0, side = 0] = film.bars || [], wide = image.naturalWidth * (1 - 2 * side),
        high = image.naturalHeight * (1 - 2 * bar), flat = wide > high * 1.2;
  const [W, H] = mine.size = flat ? [Math.round(Math.min(2.4, wide / high) * 60) * 12, 720]
      : film.sure ? [720, Math.round(high / wide * 60) * 12] : [720, 1080];
  const z = Math.max(W / wide, H / high), w = wide * z, h = high * z, [x, y] = film.face || [];
  const cuts = (film.face ? [[between(x * w - W / 2, 0, w - W), between(y * h - H / 2, 0, h - H)]]
      : (w * h > W * H * 1.1 ? [0, .5, 1] : [.5]).map(part => [(w - W) * part, (h - H) * part]))
      .map(([left, top]) => [left / w, top / h, W / w, H / h]);
  mine.dots = W / z;  // so many dots of the poster lie side by side in the part that is shown
  /** This part of the poster, as many times smaller. */
  const draw = ([left, top], less = 1) => {
    const part = document.createElement('canvas'), n = z / less;
    Object.assign(part, {width: Math.ceil(W / less), height: Math.ceil(H / less)});
    const pen = part.getContext('2d', {willReadFrequently: less > 1});
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, (-left * w / z - image.naturalWidth * side) * n,
        (-top * h / z - image.naturalHeight * bar) * n, image.naturalWidth * n,
        image.naturalHeight * n);
    return part;
  };
  const dotsOf = part => part.getContext('2d').getImageData(0, 0, part.width, part.height).data;
  mine.nobody ||= film.face ? null : film.nobody;
  film.seen?.(image.src);
  let which = cuts.length >> 1, found, around = null;
  if (!film.face && !film.sure) {
    const search = ask(finder, {parts: cuts.map(cut => dotsOf(draw(cut))), strict: film.strict,
        w: W, h: H});
    const answer = await Promise.race([search, pause(PATIENT)]);
    if (answer) [which, found] = [answer.which, answer.face];
    else search.then(late => (mine.late = late.which === which && late.face));
    if (answer && !found) mine.nobody?.();
  }
  const cut = cuts[which];
  if (film.letters?.length) {
    const [left, top, wide, high] = cut, small = draw(cut, SMALL), a = small.width,
          b = small.height, here = film.face
              ? [(film.face[0] - left) / wide, (film.face[1] - top) / high, film.face[2] / wide]
              : found;
    const letters = {dots: dotsOf(small), face: here && [here[0] * a, here[1] * b, here[2] * a],
        lines: film.letters.map(([x, y, w, h]) =>
            [(x - left) / wide * a, (y - top) / high * b, w / wide * a, h / high * b])};
    around = {w: a, h: b, dots: await ask(helper, {letters, w: a, h: b})};
  }
  if (known.get(film.id) !== mine) return;
  [mine.shape, mine.photo].forEach(each => each && gl.deleteTexture(each));
  Object.assign(mine, {found, cut});
  make(draw(cut), around, flat ? .9 : image.naturalWidth > 700 ? .7 : 1.15,
      (name, box) => (mine[name] = texture(box)));
}

/** A question for somebody who works beside the page. */
function ask(worker, question) {
  const number = ++asked;
  return new Promise((done, fail) => {
    const hear = ({data}) => {
      if (data?.ask !== number) return;
      ['message', 'error'].forEach(kind => worker.removeEventListener(kind, hear));
      data.answer ? done(data.answer) : fail(new Error('No answer'));
    };
    worker.addEventListener('message', hear);
    worker.addEventListener('error', fail, {once: true});
    worker.postMessage({ask: number, ...question});
  });
}
const pause = time => new Promise(done => setTimeout(done, time));

/** One picture after the other becomes a shape, and the one for the screen goes first. */
async function turn() {
  if (doing || !waiting.length) return;
  const wanted = waiting.findIndex(({id}) => id === (next || now)?.id),
        [{work}] = waiting.splice(Math.max(0, wanted), 1);
  doing = true;
  try {
    await work();
  } catch (error) {
    console.warn(error);
  }
  doing = false;
  turn();
}

/**
 * Where the face is in the part that is shown, or nothing. It is remembered in parts of the whole
 * poster.
 */
function faceIn({cut, found}, film) {
  if (!film.face) return film.sure ? null : found;
  const [x, y, wide] = film.face, [left, top, w, h] = cut,
               at = [(x - left) / w, (y - top) / h, wide / w];
  return at[0] < 0 || at[0] > 1 || at[1] < 0 || at[1] > 1 ? found : at;
}

/**
 * Where the picture lies on the screen. It always reaches the edges, and it never comes closer
 * than its dots can carry. A drawing always lies at the same place, so its thing stands between the
 * menu and the first row on every page, with some air above it. `top` is where the hair begins, in
 * parts of the whole picture.
 */
function placeOf(face, low, {drawing, sure}, {cut, size: [w0, h0], dots}, top) {
  if (drawing) return [540, 25, 1380, 776.25];
  const tall = h0 / w0, flat = tall < .9;
  // nobody looked yet, and it may be one close-up: all of it shows
  const whole = [1920 - 1080 / tall, 0, 1080 / tall, 1080];
  if (!face && !sure && !flat) return whole;
  // nobody there: from right under the menu, so nothing is cut
  if (!face)
    return ((w = flat ? Math.max(1920, 980 / tall) : 1240) => [1920 - w, 100, w, w * tall])();
  // a poster that is one close-up cuts off the head itself: all of it shows, so the eyes stand
  // above the first row
  if (!flat && face[2] > .75) return whole;
  // it fills the screen, and the whole head with its hair stands between the menu and the end of
  // the words. Where nobody measured it, there is room for a hat
  const [x, y, wide] = face, first = 152, room = low + 20 - first,
               head = top === undefined ? Math.max(0, y - 1.2 * wide / tall)
                                        : Math.max(0, (top - cut[1]) / cut[3]),
               chin = Math.min(1, y + .6 * wide / tall);
  const w = Math.max(
          flat ? 1920 : 900, 1080 / tall,
          Math.min(room / (chin - head) / tall, dots * (flat ? 1.7 : 5.5), 520 / wide)
        ),
        h = w * tall,
        // a face too large for that goes up, but only until its hair is under the menu
        hair = top === undefined ? y - .85 * wide / tall : head,
        up = Math.max(first - hair * h, Math.min(first - head * h, low + 20 - chin * h));
  // a face at the foot of a poster would lie behind the first row. There the poster ends higher,
  // and its lower edge fades out behind the row
  const deep = !flat && 1080 - h + y * h > low + 60;
  return [
    Math.max(1920 - w, (flat ? 1450 : 1390) - x * w), deep ? up : Math.max(1080 - h, up), w, h
  ];
}

function paint(time) {
  requestAnimationFrame(paint);
  if (time - last < 30) return;  // soft and slow needs no more, and this computer stays cool
  const step = Math.min(.12, (time - last) / 1000),
        dim = Math.max(0, 1 - scrollY / (canvas.clientWidth / 1920 * 300)),
        ready = !now || (known.get(now.id)?.shape && !(now.hold > time));
  last = time;
  if (document.hidden || quiet() || (!now && !before && !lit) || dim < .01) {
    if (drawn) gl.clear(gl.COLOR_BUFFER_BIT), (drawn = false);
    return;
  }
  old = Math.max(0, old - step / leaves);
  if (!old) before = null;
  if (ready && now) {  // it comes while the one before goes, and together with its page
    now.pace ||= now.lands ? between((now.lands - time) / 1000, QUICK, ENTRY) : ENTRY;
    part = Math.min(1, part + step / now.pace);
  }
  const mouse = aim && time - aim[2] < 6000, x = mouse ? aim[0] : Math.sin(clock * .26),
        y = mouse ? aim[1] : Math.sin(clock * .17) * .5,
        k = 1 - Math.exp(-step / (mouse ? 1.1 : 2.2));
  look = [look[0] + (x - look[0]) * k, look[1] + (y - look[1]) * k];
  wake += ((time - since > 250 && !still.matches ? 1 : 0) - wake) * Math.min(1, step * .35);
  clock += still.matches ? 0 : step;
  lamp += ((lit ? 1 : 0) - lamp) * (1 - Math.exp(-step * 5));
  if (time - looked > 300) {  // how far the buttons reach
    const last = document.querySelector('.stage .actions')?.lastElementChild;
    looked = time;
    ends = last ? (last.getBoundingClientRect().right / canvas.clientWidth) * 1920 : 0;
  }
  hushed += (ends - hushed) * (part ? 1 - Math.exp(-step * 5) : 1);
  voice +=
    ((says && says.id === now?.id ? Number(says.light[Math.floor(says.at() * 10)] || 0) / 9 : 0)
     - voice)
    * (1 - Math.exp(-step / .09));
  const sharp = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * sharp),
        h = Math.round(canvas.clientHeight * sharp),
        night = document.documentElement.classList.contains('night');
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, {width: w, height: h});
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(at.look, ...look);
  gl.uniform3fv(at.foil, FOIL[night ? 'night' : 'day'].flat().map(each => each / 255));
  for (const [name, value] of [
         ['night', night ? 1 : 0], ['t', clock], ['wake', wake], ['voice', voice],
         ['ends', hushed], ['gap', Math.max(4, 3.4 * 1920 / w)]])
    gl.uniform1f(at[name], value);
  // the light is there from the first moment, and wherever no picture is
  const there = 1 - (1 - part) * (1 - part), gone = oldAt * (2 - oldAt),
        dark = (now && !now.light ? 1 - there : 1)
          * (before && !before.light ? 1 - soft(old) * gone : 1);
  for (const [film, much, born] of [
         [LIGHT, lamp * dark, 1], [before, soft(old), gone], [now, 1, there]]) {
    const mine = known.get(film?.id) || {}, {shape, photo} = mine;
    if (!shape || much < .004 || !born || (film.light && film !== LIGHT)) continue;
    const seen = faceIn(mine, film), face = seen || NOBODY,
          drawing = film.pictures[0].startsWith('data:');
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, photo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shape);
    const {low = floor} = film;
    gl.uniform1f(at.low, low);
    gl.uniform4fv(at.at, placeOf(seen, low, {drawing, sure: film.sure}, mine, film.face?.[3]));
    gl.uniform1f(at.tall, mine.size[1] / mine.size[0]);
    gl.uniform1f(at.calm, seen ? 0 : film.light ? 2 : 1);
    gl.uniform3f(at.face, face[0], face[1], between(face[2], .14, .5));
    gl.uniform1f(at.born, born);
    gl.uniform1f(at.alpha, much * dim);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawn = true;
  }
}

/**
 * Somebody looks at this poster and may open it: its shape is ready then. The server is not asked
 * for more.
 */
export const warm = film => gl && load({...film, nobody: null});

/** Only the light, on a page full of posters. */
export const glowLight = () => glow(LIGHT);

/**
 * This film comes alive behind the page, or nothing does. {id, pictures: addresses of its poster,
 * face: [middle, from the top, width, where the hair begins], bars: black above and below, black
 * left and right, letters: the lines on it, that are painted over}. `above` a row, it ends where
 * the row begins.
 */
export function glow(film, at_once = false, above = false) {
  if (!gl) return;
  lit = Boolean(film);
  floor = above ? 628 : 732;
  clearTimeout(wait);
  next = film;
  if (film) {
    const had = known.get(film.id);
    if (had?.shape && !had.found && !film.face)
      film.nobody?.();
    else if (had && !had.shape)
      had.nobody = film.face ? null : film.nobody;
    load(film);
    again(film);
  } else {  // it goes softly, and it is gone before anybody reads the new page
    if (now) [before, old, oldAt, leaves] = [now, 1, part, .4];
    [now, part] = [null, 0];
    return;
  }
  wait = setTimeout(() => {
    const same = film.id === now?.id;
    // on another page the same film may lie at another height. It fades there, and never slides
    if (same && (film.light || now.low === floor)) return;
    if (now) [before, old, oldAt, leaves] = [now, 1, part, .4];
    [now, part] = [{...film, low: floor, lands: performance.now() < lands ? lands : 0}, 0];
    if (!same) [look, since] = [[-.95, -.35], performance.now()];
    const mine = known.get(film.id);  // its face was found after it had to go on
    if (!same && mine?.late) [mine.found, mine.late] = [mine.late, null];
  }, at_once ? 0 : 40);
}

/** The page is there after so many milliseconds, and its hologram arrives at the same moment. */
export const together = time => (lands = performance.now() + time);

/** This film is on the screen, or on its way there, and there is news about its picture. */
export function again(film) {
  const here = [now, next].filter(each => each?.id === film.id);
  here.forEach(each => Object.assign(each, film));
  if (here.length) load(here[0]);
}

/** A drawing, 1600 by 900, as a picture for the hologram. */
export function printed(drawing) {
  for (const [name, value] of Object.entries(
         {xmlns: 'http://www.w3.org/2000/svg', width: 1600, height: 900}
       ))
    drawing.setAttribute(name, value);
  return 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(drawing));
}

/**
 * Who among these pictures of a film becomes its hologram: {shot, face} of the best close-up, or
 * of the best scene without anybody, or {}.
 */
export async function audition(addresses) {
  const box = document.createElement('canvas'),
        pen =
          Object.assign(box, {width: W, height: H}).getContext('2d', {willReadFrequently: true}),
        pictures = [];
  // it has a hand of its own, so the hologram never waits for it
  for (const address of addresses) {
    const image = Object.assign(new Image(), {src: address});
    await image.decode();
    pictures.push(image);
  }
  const bars = barsOf(pictures), [bar, side] = bars, round = each => Math.round(each * 1000) / 1000;
  let best = {}, scene = {};
  for (const [shot, image] of pictures.entries()) {
    const wide = image.naturalWidth * (1 - 2 * side), high = image.naturalHeight * (1 - 2 * bar),
          z = H / high, w = wide * z, parts = [0, .25, .5, .75, 1].map(part => (w - W) * part);
    const pixels = parts.map(
      left =>
        (pen.drawImage(
           image, -left - image.naturalWidth * side * z, -image.naturalHeight * bar * z,
           image.naturalWidth * z, image.naturalHeight * z
         ),
         pen.getImageData(0, 0, W, H).data)
    );
    const act = await ask(finder, {look: pixels, w: W, h: H});
    if (act.scene > (scene.good || 0))
      scene = {good: act.scene, shot, face: [.5, .5, 0, 0, ...bars]};
    if (!(act.good > (best.good || 0))) continue;
    const face = [(act.face[0] * W + parts[act.which]) / w, act.face[1], act.face[2] * W / w],
          hair = face[1] - 1.2 * face[2] * w / H;
    // no hologram cuts off somebody's hair
    if (hair > .012) best = {good: act.good, shot, face: [...face, hair, ...bars].map(round)};
  }
  return best.shot === undefined ? scene : best;
}

/**
 * The black bars that are inside some films, the same for the whole film: [above and below, left
 * and right], in parts of the picture.
 */
function barsOf(pictures) {
  const N = 256, box = document.createElement('canvas'),
        pen =
          Object.assign(box, {width: N, height: N}).getContext('2d', {willReadFrequently: true}),
        least = [N, N, N, N];
  for (const image of pictures) {
    pen.drawImage(image, 0, 0, N, N);
    const {data} = pen.getImageData(0, 0, N, N),
          black = at => [...Array(32).keys()].every(i => data[at(i * 8 + 4) * 4 + 1] < 22);
    [i => black(k => i * N + k), i => black(k => (N - 1 - i) * N + k), i => black(k => k * N + i),
        i => black(k => k * N + N - 1 - i)].forEach((line, edge) => {
      let i = 0;
      while (i < least[edge] && line(i)) i++;
      least[edge] = i;
    });
  }
  return [[0, 1], [2, 3]].map(
                           ([a, b]) => Math.min(least[a], least[b])
  ).map(both => (both > 1 && both < 70 ? Math.round((both + 2) / N * 1000) / 1000 : 0));
}
/**
 * The film speaks: its face lights up with the voice. Only the light moves, never the face. {id,
 * light: ten numbers a second, at: () => second}, or nothing
 */
export const speaks = line => (says = line);
/** The face was found a moment later. With null, nobody is there for sure. */
export const faceOf = (id, face) =>
  face !== undefined && now?.id === id && !part && Object.assign(now, {face, hold: 0, sure: !face});

export function startHolo(rest) {
  canvas = byId('holo');
  gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false});
  if (gl && !(program() && startMaker())) gl = null;
  if (!gl) return;
  quiet = rest;
  [finder, helper] = [0, 1].map(() => new Worker('js/shape.js', {type: 'module'}));
  load(LIGHT);
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener(
    'webglcontextrestored',
    () => (known.clear(), program(), load(LIGHT), now && load(now))
  );
  addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    const box = canvas.getBoundingClientRect(), z = box.width / 1920;
    aim = [between(((event.clientX - box.left) / z - 710) / 700, -1, 1),
        between(((event.clientY - box.top) / z - 445) / 400, -1, 1), performance.now()];
  }, {passive: true});
  requestAnimationFrame(paint);
}
