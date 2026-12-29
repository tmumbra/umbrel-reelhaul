// Turns a picture into its shape: what comes forward and what goes back, out of its light and dark.
// The graphics chip does it, as on the Apple TV, so it is there at once on every screen. A browser
// may run the code of a page at home many times slower than usual, and that never slows the chip.
const FRONT = `#version 300 es
in vec2 a;
out vec2 q;
void main() {
  q = a * .5 + .5;
  gl_Position = vec4(a, 0, 1);
}`;
const HEAD = `#version 300 es
precision highp float;
in vec2 q;
uniform sampler2D one, two;
uniform vec4 set;
out vec4 to;
`;
/** Each step reads one or two pictures and writes the next one. */
const STEPS = {
  // the light of the picture. Where letters were, `two` has what is around them, and what stays
  gray: `void main() {
    float light = dot(texture(one, q).rgb, vec3(.299, .587, .114));
    vec2 kept = texture(two, q).rg;
    to = vec4(set.x > .5 ? mix(kept.x, light, kept.y) : light);
  }`,
  // soft along one line: `set` is the step from dot to dot, how wide, and how far it reaches
  soft: `void main() {
    vec2 all = vec2(0.);
    for (float i = -set.w; i <= set.w; i++)
      all += vec2(texture(one, q + set.xy * i).r, 1.) * exp(-i * i / (2. * set.z * set.z));
    to = vec4(all.x / all.y);
  }`,
  // twelve by twelve dots become one, as they are or each times itself
  small: `void main() {
    float all = 0.;
    for (float y = -5.5; y < 6.; y++)
      for (float x = -5.5; x < 6.; x++) {
        float each = texture(one, q + set.xy * vec2(x, y)).r;
        all += set.z > .5 ? each * each : each;
      }
    to = vec4(all / 144.);
  }`,
  // set.x times the first, and set.y times the second
  sum: `void main() { to = vec4(texture(one, q).r * set.x + texture(two, q).r * set.y); }`,
  // a dark film gets the whole range of light too
  photo: `void main() {
    float light = clamp((texture(one, q).r - set.x) / set.y, 0., 1.);
    to = vec4(vec3(pow(light, .66)), 1.);
  }`,
  shape: `void main() {
    float rough = sqrt(max(0., texture(two, q).r)) + .035;
    to = vec4(vec3(tanh(texture(one, q).r / rough * .62) * .5 + .5), 1.);
  }`,
  as_it_is: 'void main() { to = vec4(texture(one, q).rrr, 1.); }',
};

let gl, box;
const steps = {}, spare = new Map();

/** False when this screen cannot do it. */
export function startMaker() {
  box = document.createElement('canvas');
  gl = box.getContext('webgl2', {alpha: false, antialias: false, depth: false});
  if (!gl || !(gl.getExtension('EXT_color_buffer_float')
      || gl.getExtension('EXT_color_buffer_half_float'))) return false;
  spare.clear();
  box.addEventListener('webglcontextlost', () => (box = null), {once: true});
  for (const [name, text] of Object.entries(STEPS)) {
    const made = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, FRONT], [gl.FRAGMENT_SHADER, HEAD + text]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
    }
    gl.bindAttribLocation(made, 0, 'a');
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) return false;
    gl.useProgram(made);
    gl.uniform1i(gl.getUniformLocation(made, 'two'), 1);
    steps[name] = {made, set: gl.getUniformLocation(made, 'set')};
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return true;
}

function texture() {
  const made = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, made);
  for (const [name, value] of [
         [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
         [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]])
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  return made;
}

/** An empty picture of this size, one that was used before when there is one. */
function empty(w, h) {
  const size = w + 'x' + h, there = spare.get(size) || [];
  spare.set(size, there);
  if (there.length) return there.pop();
  const picture = texture(), frame = gl.createFramebuffer();
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(
      gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
  return {picture, frame, w, h};
}
const back = (...used) => used.forEach(each => spare.get(each.w + 'x' + each.h).push(each));

/** One step, into a picture of this size or, without one, onto the canvas. */
function run(name, set, [one, two], w, h, here = empty(w, h)) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, here?.frame || null);
  gl.viewport(0, 0, w, h);
  gl.useProgram(steps[name].made);
  gl.uniform4f(steps[name].set, ...set, ...Array(4 - set.length).fill(0));
  [one, two].forEach((each, at) => {
    gl.activeTexture(gl.TEXTURE0 + at);
    gl.bindTexture(gl.TEXTURE_2D, each ? each.picture : null);
  });
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return here;
}

function soft(from, sigma) {
  const {w, h} = from, far = Math.ceil(sigma * 3),
        half = run('soft', [1 / w, 0, sigma, far], [from], w, h),
        all = run('soft', [0, 1 / h, sigma, far], [half], w, h);
  back(half);
  return all;
}

/** A very wide blur, made small first: nobody sees the difference, and it is fast. */
function wide(from, sigma, square) {
  const small = run('small', [1 / from.w, 1 / from.h, square ? 1 : 0], [from],
      from.w / 12, from.h / 12), all = soft(small, sigma / 12);
  back(small);
  return all;
}

/** The darkest and the lightest that count, from a small look at the picture. */
function rangeOf(gray) {
  const w = Math.floor(gray.w / 8), h = Math.floor(gray.h / 8),
        dots = new Uint8Array(w * h * 4), many = Array(256).fill(0);
  run('as_it_is', [], [gray], w, h, null);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, dots);
  for (let i = 0; i < dots.length; i += 4) many[dots[i]]++;
  let low = 0, high = 255;
  for (let sum = 0; low < 200 && (sum += many[low]) < w * h * .02;) low++;
  for (let sum = 0; high > 60 && (sum += many[high]) < w * h * .01;) high--;
  return [low / 255, Math.max(40, high - low) / 255];
}

/**
 * The shape and the light of the picture on this canvas. Each is handed over as a canvas that lies
 * upside down, and it must be taken at once. `around` is {w, h, dots}: what is around its letters.
 */
export function make(picture, around, fine, take) {
  if (!box && !startMaker()) return;  // the chip was busy elsewhere, and lost everything
  const {width: w, height: h} = picture, source = {picture: texture()};
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  const kept = {picture: texture()};
  if (around) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, around.w, around.h, 0, gl.RGBA, gl.FLOAT,
      around.dots);
  if (box.width !== w || box.height !== h) Object.assign(box, {width: w, height: h});
  const gray = run('gray', [around ? 1 : 0], [source, around && kept], w, h),
        a = soft(gray, 1.8), clear = run('sum', [1.55, -.55], [gray, a], w, h),
        near = soft(clear, fine), far = wide(clear, 28),
        rise = run('sum', [1, -1], [near, far], w, h), power = wide(rise, 38, true),
        range = rangeOf(gray);
  run('shape', [], [rise, power], w, h, null);
  take('shape', box);
  run('photo', range, [gray], w, h, null);
  take('photo', box);
  back(gray, a, clear, near, far, rise, power);
  [source, kept].forEach(each => gl.deleteTexture(each.picture));
}
