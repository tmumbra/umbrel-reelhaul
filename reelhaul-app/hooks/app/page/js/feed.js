// Firefox and some older browsers cannot open a film that comes in parts. This reads the list of
// parts and hands them over one by one.
import {wait} from './dom.js';

// the mark of a sound in the file, and what a browser calls it
const SOUNDS = [
  ['mp4a', 'mp4a.40.2'], ['ec-3', 'ec-3'], ['ac-3', 'ac-3'], ['fLaC', 'flac'], ['alac', 'alac']
];

const AHEAD = 60;  // seconds of film in the browser before it rests

/** What is inside the parts, in the words a browser asks for. */
function kindOf(start) {
  const text = new TextDecoder('latin1').decode(start), at = text.indexOf('avcC');
  const hex = place => start[place].toString(16).padStart(2, '0');
  const high = text.indexOf('hvcC') + 4,
        marks = high > 4 ? [2, 3, 4, 5].reduce((all, i) => all * 256 + start[high + i], 0) : 0;
  // this is how the name of such a picture is written
  const turned =
    parseInt(marks.toString(2).padStart(32, '0').split('').reverse().join(''), 2).toString(16);
  const box = name => text.indexOf(name) + 4, two = number => String(number).padStart(2, '0');
  const av1 = box('av1C'), vp9 = box('vpcC');
  const ten = start[av1 + 2] & 64 ? '10' : '08', tier = start[av1 + 2] & 128 ? 'H' : 'M';
  const newer = av1 > 4 ? `av01.${start[av1 + 1] >> 5}.${two(start[av1 + 1] & 31)}${tier}.${ten}`
    : vp9 > 4 ? `vp09.${two(start[vp9 + 4])}.${two(start[vp9 + 5])}.${two(start[vp9 + 6] >> 4)}`
              : '';
  const level = `${start[high + 1] & 32 ? 'H' : 'L'}${start[high + 12]}`;
  const picture = at > 0 ? `avc1.${hex(at + 5)}${hex(at + 6)}${hex(at + 7)}`
    : high > 4           ? `hvc1.${start[high + 1] & 31}.${turned}.${level}.B0`
                         : newer;
  const sound = SOUNDS.find(([mark]) => text.includes(mark))?.[1];
  return `video/mp4; codecs="${[picture, sound].filter(Boolean).join(', ')}"`;
}

/**
 * Plays the list at `address`. `broken` is called when this browser cannot. Answers {end, stop}:
 * how far the film is ready.
 */
export function feed(video, address, broken) {
  const media = new MediaSource(), base = address.slice(0, address.lastIndexOf('/') + 1),
        source = URL.createObjectURL(media);
  let stopped = false, parts = [], whole = false, wake = null;
  const jumped = () => wake?.();  // a jump does not wait for the next look
  const it = {end: 0, stop: () => {
    stopped = true;
    video.removeEventListener('seeking', jumped);
  }};
  video.addEventListener('seeking', jumped);
  const load = async name => {
    const answer = await fetch(base + name, {cache: 'no-store'});
    if (!answer.ok) throw new Error('gone');
    return answer;
  };
  const list = async () => {
    const text = await (await load('index.m3u8')).text();
    let at = 0;
    parts = [...text.matchAll(/#EXTINF:([\d.]+),[^\n]*\n([^\n#]+)/g)]
        .map(([, long, name]) => ({name, from: at, to: (at += Number(long))}));
    it.end = at;
    whole = text.includes('#EXT-X-ENDLIST');
  };
  const run = async () => {
    await new Promise(done => media.addEventListener('sourceopen', done, {once: true}));
    URL.revokeObjectURL(source);  // the video has it now
    await list();
    const start = new Uint8Array(await (await load('init.mp4')).arrayBuffer()),
        kind = kindOf(start);
    if (!MediaSource.isTypeSupported(kind)) throw new Error('kind');
    // it can go to its place before the first picture shows
    media.duration = Infinity;
    media.setLiveSeekableRange?.(0, 1e6);
    const buffer = media.addSourceBuffer(kind);
    const put = data => new Promise((done, fail) => {
      buffer.addEventListener('updateend', done, {once: true});
      buffer.addEventListener('error', () => fail(new Error('part')), {once: true});
      buffer.appendBuffer(data);
    });
    await put(start);
    for (let looked = Date.now(); !stopped;) {
      if (!whole && Date.now() - looked > (it.end - video.currentTime < 20 ? 300 : 1500)) {
        looked = Date.now();
        await list();
      }
      const now = video.currentTime, {buffered} = video;
      let to = now;
      for (let i = 0; i < buffered.length; i++) if (buffered.start(i) <= to + .3
          && buffered.end(i) > to) to = buffered.end(i);
      const next = to - now < AHEAD && parts.find(part => part.to > to + .2);
      if (next) {
        const data = await (await load(next.name)).arrayBuffer();
        try {
          await put(data);
        } catch (error) {
          if (error.name !== 'QuotaExceededError') throw error;
          await new Promise(done => {
            buffer.addEventListener('updateend', done, {once: true});
            buffer.remove(0, Math.max(.1, video.currentTime - 15));
          });
        }
        continue;
      }
      if (whole && to >= it.end - .3 && media.readyState === 'open') media.endOfStream();
      await Promise.race([wait(250), new Promise(done => (wake = done))]);
    }
  };
  video.src = source;
  run().catch(() => !stopped && broken());
  return it;
}
