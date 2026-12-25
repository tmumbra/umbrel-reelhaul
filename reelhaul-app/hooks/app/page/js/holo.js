// The film behind its page, as a hologram: lines first, then the eyes, then the whole face. It turns, breathes and watches you.
// This screen draws it. The server only gives the poster, so it never gets warm from it.
import {byId} from './dom.js';

const W = 720, H = 1080, KEEP = 12, NOBODY = [.5, .35, .4];
const FOIL = {day: [[62, 134, 124], [134, 132, 92], [186, 132, 68], [190, 104, 62], [164, 84, 76], [122, 92, 112]], night: [[86, 178, 164], [170, 196, 160], [240, 200, 134], [240, 158, 98], [214, 112, 92], [150, 122, 142]]};
const FRONT = 'attribute vec2 a;varying vec2 q;void main(){q=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0,1);}';
// all places are those of a screen of 1920 wide. The picture is always 1200-1860 by 182-732
const PAINT = `precision highp float;varying vec2 q;uniform sampler2D m,photo;uniform vec4 at;uniform vec3 face;uniform vec2 look;uniform float t,wake,alpha,born,night,gap,voice;uniform vec3 foil[6];
vec3 col(float x){x=fract(x)*6.;float f=fract(x);f=f*f*(3.-2.*f);int i=int(floor(x));vec3 a,b;for(int k=0;k<6;k++){if(k==i)a=foil[k];if(k==i+1||(i==5&&k==0))b=foil[k];}return mix(a,b,f);}
void main(){vec2 s=vec2(840.,90.)+q*vec2(1080.,660.);vec2 uv=(s-at.xy)/at.zw;
float young=1.-born;uv=face.xy+(uv-face.xy)*(1.-.006*sin(t*.55)*wake-.035*young*young);uv.x+=sin(s.y*.045+t*1.1)*.012*young*young;
vec2 far=(uv-face.xy)*vec2(1.,1.5)/face.z;float round=exp(-dot(far,far)*1.1);
uv-=look*vec2(1.,.55)*wake*face.z*(.115*round-.03);          // the head turns: the nose goes further than the ears
float h=texture2D(m,uv).r*2.-1.;uv-=look*wake*face.z*h*.012*round;
float v=texture2D(m,uv).r*2.-1.;
float fade=smoothstep(1200.,1400.,s.x)*smoothstep(1860.,1780.,s.x)*smoothstep(182.,262.,s.y)*smoothstep(732.,622.,s.y);
float p=(s.y+v*6.)/gap,d=(p-floor(p+.5))*gap*2.,line=exp(-d*d/7.);
vec3 c=col(s.x/950.+s.y/1050.+v*.12+t*.006*wake+(look.x*.20+look.y*.10)*wake);
float band=(s.x-1530.+(s.y-457.)*.4-look.x*330.)/120.,shine=exp(-band*band)*wake;
float much;if(night>.5)much=.02+.19*(v+1.)*(v+1.);else{float l=texture2D(photo,uv).r;float d=pow(max(0.,.80-v)/1.80,1.5);much=.70*d+.20*min(1.,1.25*(1.-l));c=mix(c,vec3(.30,.15,.09),.34*smoothstep(-.2,-1.,v));}
{float pass=(s.y-732.+600.*born)/70.;much*=1.+.9*exp(-pass*pass)*smoothstep(0.,.15,young);}much=min(.75+.2*voice,much*(1.+.30*shine+voice*(.25+.85*round)))*mix(.82+.18*line,1.5*line,young*young)*fade*alpha*smoothstep(0.,.42,born*1.5-.62*min(1.,length(far)*.55)-.35*(night>.5?.5-.5*v:.5+.5*v)*young);
float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23)))*43758.5)-.5;much=max(0.,much+g*.004);gl_FragColor=vec4(c*much,much);}`;
const known = new Map();  // the name of a film -> its two pictures on the graphics chip
const still = matchMedia('(prefers-reduced-motion:reduce)'), soft = x => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2), between = (x, a, b) => Math.max(a, Math.min(b, x));
let canvas, gl, at = {}, worker, now = null, before = null, part = 0, old = 0, oldAt = 0, look = [0, 0], aim = null, wake = 0, clock = 0, last = 0, since = 0, wait = 0, voice = 0, says = null, drawn = false, quiet = () => false;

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
  for (const name of ['at', 'face', 'look', 't', 'wake', 'alpha', 'born', 'night', 'gap', 'voice', 'foil', 'photo']) at[name] = gl.getUniformLocation(made, name);
  gl.uniform1i(at.photo, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  return true;
}

function texture(pixels) {
  const made = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, W, H, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, pixels);
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  return made;
}

/** The poster of this film, turned into its shape. Tries the next address when there is none at the first. */
function load(film) {
  if (known.has(film.id)) return;
  const mine = {};
  known.set(film.id, mine);
  if (known.size > KEEP) {
    const [first] = [...known.keys()].filter(id => id !== now?.id && id !== before?.id);
    const gone = known.get(first);
    known.delete(first);
    [gone.shape, gone.photo].forEach(each => each && gl.deleteTexture(each));
  }
  const image = new Image(), addresses = [...film.pictures];
  image.onerror = () => (addresses.length ? (image.src = addresses.shift()) : known.delete(film.id));
  image.onload = () => {
    const small = document.createElement('canvas'), z = Math.max(W / image.naturalWidth, H / image.naturalHeight), w = image.naturalWidth * z, h = image.naturalHeight * z;
    Object.assign(small, {width: W, height: H});
    const pen = small.getContext('2d', {willReadFrequently: true});
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, (W - w) / 2, (H - h) / 2, w, h);
    const pixels = pen.getImageData(0, 0, W, H).data;
    worker.postMessage({id: film.id, pixels, sharp: image.naturalWidth > 700}, [pixels.buffer]);
    film.seen?.(image.src);
  };
  image.onerror();
}

/** The face is always in the middle of the picture, and always as large. */
function placeOf([x, y, wide]) {
  const w = 330 / between(wide, .2, .5), h = w * 1.5;
  return [between(1530 - x * w, 1860 - w, 1200), between(457 - y * h, 732 - h, 182), w, h];
}

function paint(time) {
  requestAnimationFrame(paint);
  if (time - last < 30) return;  // soft and slow needs no more, and this computer stays cool
  const step = Math.min(.05, (time - last) / 1000), dim = Math.max(0, 1 - scrollY / (canvas.clientWidth / 1080 * 300)), ready = !now || (known.get(now.id)?.shape && !(now.hold > time));
  last = time;
  if (document.hidden || quiet() || (!now && !before) || dim < .01) {
    if (drawn) gl.clear(gl.COLOR_BUFFER_BIT), (drawn = false);
    return;
  }
  old = Math.max(0, old - step / .8);
  if (!old) before = null;
  if (ready && !before) part = Math.min(1, part + step / 3.6);
  const mouse = aim && time - aim[2] < 6000, x = mouse ? aim[0] : Math.sin(clock * .26), y = mouse ? aim[1] : Math.sin(clock * .17) * .5, k = 1 - Math.exp(-step / (mouse ? 1.1 : 2.2));
  look = [look[0] + (x - look[0]) * k, look[1] + (y - look[1]) * k];
  wake += ((time - since > 250 && !still.matches ? 1 : 0) - wake) * Math.min(1, step * .35);
  clock += step;
  voice += ((says && says.id === now?.id ? Number(says.light[Math.floor(says.at() * 10)] || 0) / 9 : 0) - voice) * (1 - Math.exp(-step / .09));
  const sharp = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * sharp), h = Math.round(canvas.clientHeight * sharp), night = document.documentElement.classList.contains('night');
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, {width: w, height: h});
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(at.look, ...look);
  gl.uniform3fv(at.foil, FOIL[night ? 'night' : 'day'].flat().map(each => each / 255));
  for (const [name, value] of [['night', night ? 1 : 0], ['t', clock], ['wake', wake], ['voice', voice], ['gap', Math.max(4, 3.4 * 1080 / w)]]) gl.uniform1f(at[name], value);
  for (const [film, much, born] of [[before, soft(old), oldAt * (2 - oldAt)], [now, 1, 1 - (1 - part) * (1 - part)]]) {
    const {shape, photo} = known.get(film?.id) || {}, face = film?.face || NOBODY;
    if (!shape || !much || !born) continue;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, photo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shape);
    gl.uniform4fv(at.at, placeOf(face));
    gl.uniform3f(at.face, face[0], face[1], between(face[2], .2, .5));
    gl.uniform1f(at.born, born);
    gl.uniform1f(at.alpha, much * dim);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawn = true;
  }
}

/** This film comes alive behind the page, or nothing does. {id, pictures: addresses of its poster, face: [middle, from the top, width]} */
export function glow(film, at_once = false) {
  if (!gl) return;
  clearTimeout(wait);
  if (film) load(film);
  else {  // a page without a film has nothing behind it, from its first moment
    [now, before, part, old] = [null, null, 0, 0];
    if (drawn) gl.clear(gl.COLOR_BUFFER_BIT), (drawn = false);
    return;
  }
  wait = setTimeout(() => {
    if (film?.id === now?.id) return;
    if (now) [before, old, oldAt] = [now, 1, part];
    [now, part, look, since] = [film, 0, [-.95, -.35], performance.now()];
  }, at_once ? 0 : 160);
}
/** The film speaks: its face lights up with the voice. Only the light moves, never the face. {id, light: ten numbers a second, at: () => second}, or nothing */
export const speaks = line => (says = line);
/** The face was found a moment later. */
export const faceOf = (id, face) => now?.id === id && !part && Object.assign(now, {face, hold: 0});

export function startHolo(rest) {
  canvas = byId('holo');
  gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false});
  if (gl && !program()) gl = null;
  if (!gl) return;
  quiet = rest;
  worker = new Worker('js/shape.js');
  worker.onmessage = ({data: {id, shape, photo}}) => known.has(id) && Object.assign(known.get(id), {photo: texture(photo), shape: texture(shape)});
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => (known.clear(), program(), now && load(now)));
  addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    const box = canvas.getBoundingClientRect(), z = box.width / 1080;
    aim = [between(((event.clientX - box.left) / z - 690) / 700, -1, 1), between(((event.clientY - box.top) / z - 367) / 400, -1, 1), performance.now()];
  }, {passive: true});
  requestAnimationFrame(paint);
}
