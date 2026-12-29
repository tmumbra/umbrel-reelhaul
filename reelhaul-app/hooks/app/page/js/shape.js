// Makes the shape of a poster out of its light and dark: what comes forward and what goes back. It
// works beside the page, so nothing stutters.
import {faceOn} from './faces.js';

let W = 720, H = 1080;
const SURE = 7;  // a scene has more that looks like a face than a poster has

function gauss(from, w, h, sigma) {
  const far = Math.ceil(sigma * 3),
        weights = Array.from(
          {length: far * 2 + 1}, (_, i) => Math.exp(-((i - far) ** 2) / (2 * sigma * sigma))
        ),
        sum = weights.reduce((a, b) => a + b);
  const turn = (source, w, h) => {
    // along the lines, and turned over, so twice does both directions
    const to = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const line = y * w;
      for (let x = 0; x < w; x++) {
        let all = 0;
        for (let k = -far; k <= far; k++) all += source[line
            + Math.max(0, Math.min(w - 1, x + k))] * weights[k + far];
        to[x * h + y] = all / sum;
      }
    }
    return to;
  };
  return turn(turn(from, w, h), h, w);
}

/** A very wide blur, made small first: nobody sees the difference, and it is fast. */
function wide(from, sigma) {
  const n = 12, w = W / n, h = H / n, small = new Float32Array(w * h), to = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      small[Math.floor(y / n) * w + Math.floor(x / n)] += from[y * W + x] / (n * n);
  const soft = gauss(small, w, h, sigma / n);
  for (let y = 0; y < H; y++) {
    const v = Math.max(0, Math.min(h - 1, (y + .5) / n - .5)), a = Math.floor(v),
          b = Math.min(h - 1, a + 1), p = v - a;
    for (let x = 0; x < W; x++) {
      const u = Math.max(0, Math.min(w - 1, (x + .5) / n - .5)), c = Math.floor(u),
            d = Math.min(w - 1, c + 1), q = u - c;
      to[y * W + x] = (soft[a * w + c] * (1 - q) + soft[a * w + d] * q) * (1 - p)
        + (soft[b * w + c] * (1 - q) + soft[b * w + d] * q) * p;
    }
  }
  return to;
}

/**
 * A close-up in a picture of the film: the surest face in one of its parts that is whole, large
 * and in the light. Without any face, how good it is as a scene: light and full of things.
 */
function lookAt(parts) {
  let best = {}, faces = 0;
  parts.forEach((part, which) => {
    const here = faceOn(part);
    if (!here) return;
    faces += here.sure > SURE / 2;
    const [x, y, wide] = here.face, high = wide * W / H;
    if (wide < .2 || x < wide * .6 || x + wide * .6 > 1 || y < high * .6 || y
        + high * .6 > 1) return;
    let light = 0, n = 0;
    for (let v = Math.round((y - high / 2) * H); v < (y + high / 2) * H; v += 8) for (
        let u = Math.round((x - wide / 2) * W); u < (x + wide / 2) * W; u += 8,
        n++) light += part[(v * W + u) * 4 + 1] / 255;
    const good = here.sure * (.25 + .75 * Math.min(1, light / n / .45));
    if (here.sure > SURE && good > (best.good ?? 0)) best = {good, which, face: here.face};
  });
  if (faces) return best;
  let sum = 0, square = 0, n = 0;
  for (const part of parts)
    for (let i = 1; i < part.length; i += 404, n++)
      [sum, square] = [sum + part[i] / 255, square + (part[i] / 255) ** 2];
  return {
    ...best,
    scene: Math.min(1, sum / n / .35) * Math.sqrt(Math.max(0, square / n - (sum / n) ** 2))
  };
}

/**
 * Paints over the letters with what is around them, softly. A hologram shows who is there, and
 * never half a title. The face stays as it is. `lines` ([left, top, width, height]) and `face`
 * ([middle, from the top, width]) are in dots of this picture. The same as in Letters.swift.
 */
function erase(lines, picture, face) {
  const kept = new Float32Array(W * H).fill(1), between = x => Math.max(0, Math.min(1, x));
  for (const [x0, y0, w, h] of lines) {
    // the letters are a little larger than their line, and their edge is soft
    const air = Math.max(6, h * .3), soft = Math.max(6, h * .4), left = x0 - air, top = y0 - air,
          right = x0 + w + air, foot = y0 + h + air;
    for (let y = Math.max(0, Math.floor(top - soft)); y < Math.min(H, foot + soft + 1); y++)
      for (let x = Math.max(0, Math.floor(left - soft)); x < Math.min(W, right + soft + 1); x++) {
        const far = Math.max(left - x, x - right, top - y, y - foot), at = y * W + x;
        kept[at] = Math.min(kept[at], between(far / soft));
      }
  }
  if (face)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const at = y * W + x, near = 1.15
            - Math.hypot((x - face[0]) / (.5 * face[2]), (y - face[1]) / (.42 * face[2]));
        if (near > 0 && kept[at] < 1) kept[at] = Math.max(kept[at], between(near / .15));
      }
  const around = fill(picture, kept, W, H);
  for (let i = 0; i < picture.length; i++)
    if (kept[i] < 1) picture[i] = picture[i] * kept[i] + around[i] * (1 - kept[i]);
}

/**
 * What is not kept gets the light of what is around it: from a picture of half the size, and that
 * one from the next.
 */
function fill(picture, kept, w, h) {
  const a = (w + 1) >> 1, b = (h + 1) >> 1, sum = new Float32Array(a * b);
  let small = new Float32Array(a * b);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const at = (y >> 1) * a + (x >> 1), part = kept[y * w + x];
      small[at] += picture[y * w + x] * part;
      sum[at] += part;
    }
  for (let i = 0; i < small.length; i++) if (sum[i]) small[i] /= sum[i];
  if (a > 2 || b > 2) small = fill(small, sum.map(each => Math.min(1, each)), a, b);
  const out = picture.slice();
  for (let y = 0; y < h; y++) {
    const v = Math.max(0, Math.min(b - 1, (y + .5) / 2 - .5)), up = Math.floor(v), q = v - up,
          low = Math.min(b - 1, up + 1);
    for (let x = 0; x < w; x++) {
      const part = kept[y * w + x];
      if (part === 1) continue;
      const u = Math.max(0, Math.min(a - 1, (x + .5) / 2 - .5)), left = Math.floor(u),
            p = u - left, right = Math.min(a - 1, left + 1),
            above = small[up * a + left] * (1 - p) + small[up * a + right] * p,
            below = small[low * a + left] * (1 - p) + small[low * a + right] * p;
      out[y * w + x] = picture[y * w + x] * part + (above * (1 - q) + below * q) * (1 - part);
    }
  }
  return out;
}

/**
 * `parts` are the parts of the poster that may be shown: one, or three of a poster that is very
 * wide or very tall. The one with the clearest face wins. `sure`: nobody is there, so nobody is
 * looked for.
 */
onmessage = ({data: {parts, sharp, face, sure, look, strict, film, letters, cuts,
    W: w = 720, H: h = 1080}}) => {
  [W, H] = [w, h];
  if (look) return postMessage({act: lookAt(look)});
  let found = null, which = parts.length >> 1;
  if (!face && !sure) parts.forEach((part, i) => {
    const here = faceOn(part);
    if (!here || strict && here.sure < SURE) return;  // on a sleeve, a mountain is soon a face
    const [x, y, wide] = here.face;
    // it is cut here, and whole in another part
    if (parts.length > 1 && (x < wide / 2 || x + wide / 2 > 1 || y < wide / 3 || y
        + wide / 3 > 1)) here.sure /= 4;
    if (here.sure > (found?.sure ?? 0)) [found, which] = [here, i];
  });
  const pixels = parts[which];
  const gray = new Float32Array(W * H), photo = new Uint8Array(W * H),
      shape = new Uint8Array(W * H);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (pixels[i * 4] * .299 + pixels[i * 4 + 1] * .587 + pixels[i * 4 + 2] * .114) / 255;
  }
  if (letters?.length) {
    const [left, top, wide, high] = cuts[which],
          here = face ? [(face[0] - left) / wide, (face[1] - top) / high, face[2] / wide]
              : found?.face;
    erase(letters.map(([x, y, w, h]) => [(x - left) / wide * W, (y - top) / high * H, w / wide * W,
        h / high * H]), gray, here && [here[0] * W, here[1] * H, here[2] * W]);
  }
  for (let i = 0; i < gray.length; i++) photo[i] = gray[i] * 255;
  const many = new Uint32Array(256);  // a dark film gets the whole range of light too
  for (const each of photo) many[each]++;
  let low = 0, high = 255;
  for (let sum = 0; low < 200 && (sum += many[low]) < photo.length * .02;) low++;
  for (let sum = 0; high > 60 && (sum += many[high]) < photo.length * .01;) high--;
  for (let i = 0; i < photo.length; i++) photo[i] =
      255 * Math.pow(Math.max(0, Math.min(1, (photo[i] - low) / Math.max(40, high - low))), .66);
  const soft = gauss(gray, W, H, 1.8);
  for (let i = 0; i < gray.length; i++) gray[i] += .55 * (gray[i] - soft[i]);
  const near = gauss(gray, W, H, film ? .9 : sharp ? .7 : 1.15), far = wide(gray, 28);
  for (let i = 0; i < near.length; i++) near[i] -= far[i];
  const power = wide(near.map(each => each * each), 38);
  for (let i = 0; i < near.length; i++) shape[i] = (
      Math.tanh(near[i] / (Math.sqrt(Math.max(0, power[i])) + .035) * .62) + 1) * 127.5;
  postMessage({shape, photo, which, face: found?.face}, [shape.buffer, photo.buffer]);
};
