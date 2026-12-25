// Makes the shape of a poster out of its light and dark: what comes forward and what goes back. It works beside the page, so nothing stutters.
const W = 720, H = 1080;

function gauss(from, w, h, sigma) {
  const far = Math.ceil(sigma * 3), weights = Array.from({length: far * 2 + 1}, (_, i) => Math.exp(-((i - far) ** 2) / (2 * sigma * sigma))), sum = weights.reduce((a, b) => a + b);
  const turn = (source, w, h) => {  // along the lines, and turned over, so twice does both directions
    const to = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const line = y * w;
      for (let x = 0; x < w; x++) {
        let all = 0;
        for (let k = -far; k <= far; k++) all += source[line + Math.max(0, Math.min(w - 1, x + k))] * weights[k + far];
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
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) small[Math.floor(y / n) * w + Math.floor(x / n)] += from[y * W + x] / (n * n);
  const soft = gauss(small, w, h, sigma / n);
  for (let y = 0; y < H; y++) {
    const v = Math.max(0, Math.min(h - 1, (y + .5) / n - .5)), a = Math.floor(v), b = Math.min(h - 1, a + 1), p = v - a;
    for (let x = 0; x < W; x++) {
      const u = Math.max(0, Math.min(w - 1, (x + .5) / n - .5)), c = Math.floor(u), d = Math.min(w - 1, c + 1), q = u - c;
      to[y * W + x] = (soft[a * w + c] * (1 - q) + soft[a * w + d] * q) * (1 - p) + (soft[b * w + c] * (1 - q) + soft[b * w + d] * q) * p;
    }
  }
  return to;
}

onmessage = ({data: {id, pixels, sharp}}) => {
  const gray = new Float32Array(W * H), photo = new Uint8Array(W * H), shape = new Uint8Array(W * H);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (pixels[i * 4] * .299 + pixels[i * 4 + 1] * .587 + pixels[i * 4 + 2] * .114) / 255;
    photo[i] = gray[i] * 255;
  }
  const soft = gauss(gray, W, H, 3);
  for (let i = 0; i < gray.length; i++) gray[i] += .55 * (gray[i] - soft[i]);
  const near = gauss(gray, W, H, sharp ? 1.1 : 1.9), far = wide(gray, 46);
  for (let i = 0; i < near.length; i++) near[i] -= far[i];
  const power = wide(near.map(each => each * each), 64);
  for (let i = 0; i < near.length; i++) shape[i] = (Math.tanh(near[i] / (Math.sqrt(Math.max(0, power[i])) + .035) * .62) + 1) * 127.5;
  postMessage({id, shape, photo}, [shape.buffer, photo.buffer]);
};
