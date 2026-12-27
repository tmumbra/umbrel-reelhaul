// Subtitles that are pictures, as on a Blu-ray (PGS), a DVD (VobSub) and European television (DVB).
// The server hands them over as they are in the film, in a Matroska file without the film. The
// screen draws them itself.

// segment, cluster, tracks, one track, a group of blocks
const CONTAINERS = new Set([0x18538067, 0x1F43B675, 0x1654AE6B, 0xAE, 0xA0]);
const words = new TextDecoder();
const two = (data, at) => data[at] << 8 | data[at + 1];
const joined = (a, b) => {
  const all = new Uint8Array(a.length + b.length);
  all.set(a), all.set(b, a.length);
  return all;
};

/**
 * Collects the pictures while the file is still growing, and knows which one belongs to a moment.
 */
export class Painted {
  constructor() {
    Object.assign(this, {rest: new Uint8Array(0), events: [], cluster: 0, reader: null, until: 0});
  }

  feed(data) {
    this.rest = this.rest.length ? joined(this.rest, data) : data;
    let at = 0;
    for (;;) {
      const id = number(this.rest, at, true), size = id && number(this.rest, at + id.length);
      if (!size) break;
      const begin = at + id.length + size.length;
      if (CONTAINERS.has(id.value))
        at = begin;
      else if (begin + size.value > this.rest.length)
        break;
      else {
        this.take(id.value, this.rest.subarray(begin, begin + size.value));
        at = begin + size.value;
      }
    }
    this.rest = this.rest.slice(at);
  }

  take(id, data) {
    if (id === 0x86)
      this.kind = words.decode(data);
    else if (id === 0x63A2)
      this.about = words.decode(data);
    else if (id === 0xE7)
      this.cluster = data.reduce((sum, byte) => sum * 256 + byte, 0);
    else if (id === 0x9B && this.last && this.kind !== 'S_HDMV/PGS') {
      // how long the block before it lasts. A Blu-ray wipes its own pictures away
      this.last.until = Math.min(
        this.last.until, this.last.at + data.reduce((sum, byte) => sum * 256 + byte, 0) / 1000
      );
    } else if (id === 0xA3 || id === 0xA1) {
      this.last = null;
      const track = number(data, 0),
            at = (this.cluster + (two(data, track.length) << 16 >> 16)) / 1000;
      this.reader ||= this.kind === 'S_VOBSUB' ? dvd(this.about || '')
        : this.kind === 'S_DVBSUB'             ? television()
                                               : bluray();
      try {
        for (const event of this.reader(data.slice(track.length + 3), at))
          this.add(this.last = event);
      } catch (error) {
        // a damaged picture is left out
        if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
      }
      this.until = Math.max(this.until, at);
    }
  }

  add(event) {
    let i = this.events.length;
    while (i && this.events[i - 1].at > event.at) i--;
    const same = i > 0 && this.events[i - 1].at === event.at;
    this.events.splice(same ? i - 1 : i, same ? 1 : 0, event);
  }

  /** What stands on the picture at this second, or null. */
  at(seconds) {
    let low = 0, high = this.events.length;
    while (low < high) {
      const middle = low + high >> 1;
      if (this.events[middle].at <= seconds)
        low = middle + 1;
      else
        high = middle;
    }
    const event = this.events[low - 1];
    return event?.parts.length && seconds < (event.until ?? Infinity) ? event : null;
  }
}

/** A number in Matroska says in its first byte how long it is. */
function number(data, at, whole = false) {
  const first = data[at];
  if (!first) return null;
  const length = Math.clz32(first) - 23;
  if (at + length > data.length) return null;
  let value = whole ? first : first & (1 << 8 - length) - 1, all = value === (1 << 8 - length) - 1;
  for (let i = 1; i < length; i++) value = value * 256 + data[at + i], all &&= data[at + i] === 255;
  return {value: all && !whole ? Infinity : value, length};
}

/**
 * Puts one event on a canvas that is just large enough, and says where it goes: {left, top, width,
 * height} in the picture of the film.
 */
export function paint(canvas, event) {
  const left = Math.min(...event.parts.map(part => part.x)),
        top = Math.min(...event.parts.map(part => part.y));
  const right = Math.max(...event.parts.map(part => part.x + part.width)),
        bottom = Math.max(...event.parts.map(part => part.y + part.height));
  Object.assign(canvas, {width: right - left, height: bottom - top});
  const pen = canvas.getContext('2d');
  for (const part of event.parts) {
    const image = pen.createImageData(part.width, part.height),
          dots = new Uint32Array(image.data.buffer), from = part.dots();
    for (let i = 0; i < dots.length; i++) dots[i] = part.colours[from[i]];
    const piece =
      Object.assign(document.createElement('canvas'), {width: part.width, height: part.height});
    piece.getContext('2d').putImageData(image, 0, 0);
    pen.drawImage(piece, part.x - left, part.y - top);  // two parts may lie over each other
  }
  return {left, top, width: right - left, height: bottom - top};
}

const colour = (red, green, blue, seen) => (seen << 24 | blue << 16 | green << 8 | red) >>> 0;
const within = value => Math.max(0, Math.min(255, Math.round(value)));
function television709(y, cr, cb, seen, fine) {
  const light = 1.164 * (y - 16),
        [a, b, c, d] = fine ? [1.793, .213, .533, 2.112] : [1.596, .392, .813, 2.017];
  return colour(
    within(light + a * (cr - 128)), within(light - b * (cb - 128) - c * (cr - 128)),
    within(light + d * (cb - 128)), seen
  );
}

// ---------- Blu-ray ----------
function bluray() {
  let objects = new Map(), palettes = new Map(), now = null;
  return function* read(data, at) {
    for (let i = 0; i + 3 <= data.length;) {
      const kind = data[i], length = two(data, i + 1), body = data.subarray(i + 3, i + 3 + length);
      i += 3 + length;
      if (kind === 0x16) {
        now = {width: two(body, 0), height: two(body, 2), palette: body[9], places: []};
        // a new scene begins with a clean table
        if (body[7] & 0xC0) objects = new Map(), palettes = new Map();
        for (let n = 0, p = 11; n < body[10]; n++) {
          const cut = body[p + 3] & 0x80;
          now.places.push({
            object: two(body, p),
            x: two(body, p + 4),
            y: two(body, p + 6),
            cut: cut && [two(body, p + 8), two(body, p + 10), two(body, p + 12), two(body, p + 14)]
          });
          p += cut ? 16 : 8;
        }
      } else if (kind === 0x14) {
        const colours = (palettes.get(body[0]) || new Uint32Array(256)).slice();
        for (let p = 2; p + 5 <= body.length; p += 5)
          colours[body[p]] = television709(
            body[p + 1], body[p + 2], body[p + 3], body[p + 4], (now?.height || 1080) > 576
          );
        palettes.set(body[0], colours);
      } else if (kind === 0x15) {
        const id = two(body, 0);
        if (body[3] & 0x80)
          objects.set(id, {width: two(body, 7), height: two(body, 9), runs: body.subarray(11)});
        else if (objects.has(id))
          objects.set(
            id, {...objects.get(id), runs: joined(objects.get(id).runs, body.subarray(4))}
          );
      } else if (kind === 0x80 && now) {
        const {width, height, palette, places} = now, parts = [];
        for (const {object, x, y, cut} of places) {
          const picture = objects.get(object), colours = palettes.get(palette);
          // the film was entered in the middle of this one
          if (!picture?.width || !colours) continue;
          const [left, top, wide, high] = cut || [0, 0, picture.width, picture.height];
          parts.push({
            x,
            y,
            width: wide,
            height: high,
            colours,
            dots: () => piece(unroll(picture), picture.width, left, top, wide, high)
          });
        }
        yield {at, width, height, whole: true, parts};
        now = null;
      }
    }
  };
}

function piece(dots, across, left, top, width, height) {
  if (!left && !top && width === across) return dots;
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    out.set(dots.subarray((top + y) * across + left, (top + y) * across + left + width), y * width);
  return out;
}

function unroll({width, height, runs}) {
  const out = new Uint8Array(width * height);
  for (let i = 0, y = 0, x = 0; i < runs.length && y < height;) {
    const first = runs[i++];
    if (first) {
      out[y * width + x++] = first;
      continue;
    }
    const kind = runs[i++];
    if (!kind) {
      y++, x = 0;
      continue;
    }
    const length = kind & 0x40 ? (kind & 0x3F) << 8 | runs[i++] : kind & 0x3F,
          dot = kind & 0x80 ? runs[i++] : 0;
    if (dot) out.fill(dot, y * width + x, Math.min(y * width + x + length, (y + 1) * width));
    x += length;
  }
  return out;
}

// ---------- DVD ----------
function dvd(about) {
  const size = about.match(/size:\s*(\d+)x(\d+)/),
        named =
          about.match(/palette:\s*([0-9a-f, ]+)/i)?.[1].split(',').map(each => parseInt(each, 16));
  const [width, height] = size ? [Number(size[1]), Number(size[2])] : [720, 576];
  return function* read(data, at) {
    let next = two(data, 2), before = -1, inks = [0, 0, 0, 0], seen = [0, 0, 0, 0], place = null,
        lines = null, begin = null, end = null;
    while (next !== before && next + 4 <= data.length) {
      const when = at + two(data, next) * 1024 / 90000;
      let i = next + 4;
      before = next;
      next = two(data, next + 2);
      for (let order = data[i++]; order !== undefined && order !== 0xFF; order = data[i++]) {
        if (order === 0 || order === 1)
          begin ??= when;
        else if (order === 2)
          end ??= when;
        else if (order === 3)
          inks = [data[i + 1] & 15, data[i + 1] >> 4, data[i] & 15, data[i] >> 4], i += 2;
        else if (order === 4)
          seen = [data[i + 1] & 15, data[i + 1] >> 4, data[i] & 15, data[i] >> 4], i += 2;
        else if (order === 5)
          place =
            [
              data[i] << 4 | data[i + 1] >> 4, (data[i + 1] & 15) << 8 | data[i + 2],
              data[i + 3] << 4 | data[i + 4] >> 4, (data[i + 4] & 15) << 8 | data[i + 5]
            ],
          i += 6;
        else if (order === 6)
          lines = [two(data, i), two(data, i + 2)], i += 4;
        else if (order === 7)
          i += two(data, i);
        else
          break;
      }
    }
    if (!place || !lines || begin === null) return;
    const [left, right, top, bottom] = place, wide = right - left + 1, high = bottom - top + 1;
    const colours = named?.length === 16 && !named.some(Number.isNaN)
      ? inks.map(
          (ink, i) =>
            colour(named[ink] >> 16, named[ink] >> 8 & 255, named[ink] & 255, seen[i] * 17)
        )
      : greys(inks, seen);
    yield {
      at: begin,
      until: end ?? begin + 8,
      width,
      height,
      parts: [{
        x: left,
        y: top,
        width: wide,
        height: high,
        colours,
        dots: () => stripes(data, lines, wide, high)
      }]
    };
  };
}

/** Without its colours a subtitle gets an edge that is black and letters that are white. */
function greys(inks, seen) {
  const kinds = [...new Set(inks.filter((_, i) => seen[i]))],
        steps = [[], [255], [0, 255], [0, 128, 255], [0, 85, 170, 255]][kinds.length];
  return inks.map(
    (ink, i) => (seen[i] ? colour(...Array(3).fill(steps[kinds.indexOf(ink)]), seen[i] * 17) : 0)
  );
}

function stripes(data, lines, width, height) {
  const out = new Uint8Array(width * height);
  for (const odd of [0, 1]) {
    let at = lines[odd] * 2;
    const half = () => (at & 1 ? data[at++ >> 1] & 15 : data[at++ >> 1] >> 4);
    for (let y = odd; y < height; y += 2, at += at & 1) {
      for (let x = 0; x < width && at >> 1 < data.length;) {
        let run = half();
        if (run < 4) run = run << 4 | half();
        if (run < 16) run = run << 4 | half();
        if (run < 64) run = run << 4 | half();
        const length = run >> 2 || width - x;
        out.fill(run & 3, y * width + x, y * width + Math.min(width, x + length));
        x += length;
      }
    }
  }
  return out;
}

// ---------- television ----------
const PLAIN = {
  1: [0, colour(255, 255, 255, 255), colour(0, 0, 0, 255), colour(127, 127, 127, 255)],
  2: Array.from(
    {length: 16},
    (_, i) => (i ? colour(...[1, 2, 4].map(bit => (i & bit ? (i > 7 ? 127 : 255) : 0)), 255) : 0)
  )
};
PLAIN[3] = Array.from({length: 256}, (_, i) => PLAIN[2][i & 15]);

function television() {
  let regions = new Map(), colours = new Map(), size = [720, 576];
  return function* read(data, at) {
    let page = null;
    for (let i = data[0] === 0x20 ? 2 : 0; data[i] === 0x0F && i + 6 <= data.length;) {
      const kind = data[i + 1], length = two(data, i + 4), body = data.slice(i + 6, i + 6 + length);
      i += 6 + length;
      if (kind === 0x14)
        size = [two(body, 1) + 1, two(body, 3) + 1];
      else if (kind === 0x10) {
        if (body[1] >> 2 & 3) regions = new Map(), colours = new Map();
        page = {seconds: body[0], places: []};
        for (let p = 2; p + 6 <= body.length; p += 6)
          page.places.push({region: body[p], x: two(body, p + 2), y: two(body, p + 4)});
      } else if (kind === 0x11) {
        const width = two(body, 2), height = two(body, 4), deep = body[6] >> 2 & 7,
              old = regions.get(body[0]);
        const region = old?.width === width && old.height === height
          ? {...old, dots: old.dots.slice()}
          : {width, height, dots: new Uint8Array(width * height)};
        if (body[1] & 8)
          region.dots.fill(deep === 3 ? body[8] : deep === 2 ? body[9] >> 4 : body[9] >> 2 & 3);
        Object.assign(region, {deep, table: body[7], objects: []});
        for (let p = 10; p + 6 <= body.length; p += (body[p + 2] >> 6) % 3 ? 8 : 6)
          region.objects.push(
            {id: two(body, p), x: two(body, p + 2) & 0xFFF, y: two(body, p + 4) & 0xFFF}
          );
        regions.set(body[0], region);
      } else if (kind === 0x12) {
        const table = Object.fromEntries(
          Object.entries(colours.get(body[0]) || {}).map(([deep, all]) => [deep, all.slice()])
        );
        for (let p = 2; p + 4 <= body.length;) {
          const which = body[p], flags = body[p + 1], full = flags & 1;
          const [y, cr, cb, clear] = full ? body.subarray(p + 2, p + 6) : [
            body[p + 2] & 0xFC, (body[p + 2] & 3) << 6 | (body[p + 3] & 0xC0) >> 2,
            (body[p + 3] & 0x3C) << 2, (body[p + 3] & 3) << 6
          ];
          for (const [bit, deep] of [[0x80, 1], [0x40, 2], [0x20, 3]])
            if (flags & bit)
              (table[deep] ||= PLAIN[deep].slice())[which] =
                y ? television709(y, cr, cb, 255 - clear, false) : 0;
          p += full ? 6 : 4;
        }
        colours.set(body[0], table);
      } else if (kind === 0x13 && !(body[2] >> 2 & 3)) {
        const top = two(body, 3), bottom = two(body, 5);
        for (const region of regions.values()) {
          for (const {id, x, y} of region.objects) {
            if (id !== two(body, 0)) continue;
            fields(region, x, y, body.subarray(7, 7 + top));
            fields(
              region, x, y + 1,
              bottom ? body.subarray(7 + top, 7 + top + bottom) : body.subarray(7, 7 + top)
            );
          }
        }
      }
    }
    if (!page) return;
    const parts = page.places.filter(({region}) => regions.has(region)).map(({region, x, y}) => {
      const {width, height, deep, table, dots} = regions.get(region);
      return {x, y, width, height, colours: colours.get(table)?.[deep] || PLAIN[deep] || PLAIN[2],
          dots: () => dots};
    });
    yield {at, until: at + (page.seconds || 30), width: size[0], height: size[1], parts};
  };
}

/** Every second line of one object. */
function fields(region, left, y, data) {
  let x = left, at = 0;
  const put = (dot, length) => {
    if (y < region.height) region.dots.fill(dot, y * region.width + Math.min(x, region.width),
        y * region.width + Math.min(x + length, region.width));
    x += length;
  };
  while (at < data.length) {
    const kind = data[at++];
    if (kind === 0xF0)
      x = left, y += 2;
    else if (kind === 0x12) {
      for (;;) {
        const dot = data[at++];
        if (dot === undefined) return;
        if (dot)
          put(dot, 1);
        else {
          const run = data[at++];
          if (!run) break;
          put(run & 0x80 ? data[at++] : 0, run & 0x7F);
        }
      }
    } else if (kind === 0x10 || kind === 0x11) {
      let bit = at * 8;
      const take = count => {
        let value = 0;
        for (; count--; bit++) value = value << 1 | (data[bit >> 3] ?? 0) >> 7 - (bit & 7) & 1;
        return value;
      };
      (kind === 0x10 ? twoBits : fourBits)(take, put, () => bit >> 3 >= data.length);
      at = bit + 7 >> 3;
    } else
      at += {0x20: 2, 0x21: 4, 0x22: 16}[kind] || 0;  // tables for screens with fewer colours
  }
}

function twoBits(take, put, over) {
  while (!over()) {
    const dot = take(2);
    if (dot)
      put(dot, 1);
    else if (take(1))
      put(...swap(3 + take(3), take(2)));
    else if (take(1))
      put(0, 1);
    else {
      const kind = take(2);
      if (!kind) return;
      if (kind === 1)
        put(0, 2);
      else
        put(...swap(kind === 2 ? 12 + take(4) : 29 + take(8), take(2)));
    }
  }
}

function fourBits(take, put, over) {
  while (!over()) {
    const dot = take(4);
    if (dot)
      put(dot, 1);
    else if (!take(1)) {
      const run = take(3);
      if (!run) return;
      put(0, run + 2);
    } else if (!take(1))
      put(...swap(4 + take(2), take(4)));
    else {
      const kind = take(2);
      if (kind < 2)
        put(0, kind + 1);
      else
        put(...swap(kind === 2 ? 9 + take(4) : 25 + take(8), take(4)));
    }
  }
}

const swap = (length, dot) => [dot, length];  // the film names the length first
