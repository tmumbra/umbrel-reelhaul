// The player: a film or a live channel fills the window. One thin bar, which leaves when nobody needs it.
// Space pauses, the arrows jump and change the volume, F fills the screen, M is silence, Esc closes.
import {send} from './api.js';
import {icon} from './art.js';
import {button, make} from './dom.js';
import {feed} from './feed.js';
import {curtain, whileStuck} from './loom.js';
import {cover} from './pictures.js';
import {clock, slider} from './remote.js';
import {findScreens, shareCard} from './screens.js';
import {store} from './store.js';
import {joinWall} from './wall.js';

let playing = null;  // what is open: {key, video, box, film or live, ...}
const app = window.webkit?.messageHandlers?.reelhaul;  // the small Mac app around the page
const SIZES = {small: 'Small', middle: 'Medium', large: 'Large'};
const keep = (name, value) => (value === undefined ? localStorage.getItem(name) : localStorage.setItem(name, value));

export const canPlay = file => Boolean(store.status?.player) && (file.source === 'Local' || (store.status.tv && file.source === 'Put.io')) && file.videos > 0;

/** `go` goes on where the film stopped, without the question. */
export const playAddress = (file, go = false) => '#play/' + encodeURIComponent(file.key) + (go ? '/go' : '');

/** A small round button that plays this file. */
export function playButton(file, className = 'play') {
  const element = button(className, icon('play'), event => {
    event.preventDefault();
    event.stopPropagation();
    location.hash = playAddress(file);
  });
  element.setAttribute('aria-label', 'Play ' + file.title);
  element.title = 'Play';
  return element;
}

const languageName = code => {
  try {
    return new Intl.DisplayNames(['en'], {type: 'language'}).of(code);
  } catch {
    return code;
  }
};

// ---------- the parts on the screen ----------
export function round(name, label, press) {
  const element = button('knob', icon(name), press);
  element.look = (picture, words) => {
    if (element.dataset.look === picture + words) return;
    element.dataset.look = picture + words;
    element.replaceChildren(icon(picture));
    if (!store.status.tv) element.title = words;
    element.setAttribute('aria-label', words);
  };
  element.look(name, label);
  return element;
}

/** On a screen in the room nothing disappears with a jump. */
function fadeOut(element, time = 220) {
  if (!store.status.tv || matchMedia('(prefers-reduced-motion: reduce)').matches) return element.remove();
  element.inert = true;
  element.classList.remove('player-ask');
  element.classList.add('player-asked');
  element.animate({opacity: [1, 0]}, {duration: time, easing: 'ease-out', fill: 'forwards'});
  setTimeout(() => element.remove(), time);
}

/** The last picture of the film stays for a moment and fades into the page. */
function leavePicture({video, box}) {
  if (!store.status.tv || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelector('.leaving')?.remove();
  const ghost = make('div', 'leaving'), picture = make('canvas'), stripes = box.querySelector('.curtain:not(.open)');
  if (stripes) ghost.append(stripes);
  else if (video.videoWidth && video.readyState > 1) {
    const size = Math.min(1, 1920 / video.videoWidth);
    Object.assign(picture, {width: video.videoWidth * size, height: video.videoHeight * size});
    try {
      picture.getContext('2d').drawImage(video, 0, 0, picture.width, picture.height);
      ghost.append(picture);
    } catch {}  // then it fades from black
  }
  document.body.append(ghost);
  setTimeout(() => ghost.remove(), 800);
}

function build(key) {
  closePlayer();
  const video = make('video');
  Object.assign(video, {playsInline: true, preload: 'auto', volume: Number(keep('volume') ?? 1), muted: keep('muted') === 'yes'});
  video.setAttribute('x-webkit-airplay', 'allow');
  video.disableRemotePlayback = false;
  const title = make('b', 'grow', 'Opening…');
  const words = make('div', 'words');
  const said = make('p', 'player-said');
  said.setAttribute('role', 'status');
  said.hidden = true;
  const passed = make('span', 'time', '0:00'), left = make('span', 'time', '');
  const peek = make('div', 'peek');
  peek.hidden = true;
  const line = slider('Place in the film', part => seek(part * length()), part => showPeek(part));
  const volume = slider('Volume', part => setVolume(part), part => setVolume(part));
  volume.classList.add('sound');
  const play = round('play', 'Play', toggle);
  const mute = round('sound', 'Mute', () => setMuted(!video.muted));
  const texts = round('captions', 'Subtitles and sound', () => toggleMenu('texts'));
  const where = round('cast', 'Watch on', () => toggleMenu('where'));
  const small = round('small', 'Small window', toggleSmall);
  const full = round('full', 'Full screen', toggleFull);
  texts.hidden = where.hidden = true;
  small.hidden = !app && !canFloat(video);
  full.hidden = !fullable(video);
  const track = make('div', 'track', line, peek), sofa = store.status.tv;
  const back = round('back10', 'Back 10 seconds', () => skip(-10)), ahead = round('ahead10', 'Ahead 10 seconds', () => skip(10));
  const bar = make('div', 'player-bar', ...(sofa ? [track, make('div', 'keys', passed, make('div', 'icons', texts, back, play, ahead, mute, volume, where, small, full), left)] : [play, passed, track, left, mute, volume, texts, where, small, full]));
  if (sofa) for (const [knob, words] of [[texts, 'What did they say?'], [back, 'Wait, what?'], [ahead, 'Boring bit'], [mute, 'Pardon?'], [where, 'Over there'], [small, 'Tiny cinema'], [full, 'Big cinema']]) knob.dataset.say = words;
  const menu = make('div', 'player-menu');
  menu.hidden = true;
  const box = make('div', '', video, words, make('div', 'player-top', round('back', 'Back', leave), title), said, menu, bar);
  box.id = 'player';
  document.body.append(box);
  if (sofa) whileStuck(box);
  document.body.classList.add('watching');
  playing = {key, video, box, menu, bar, title, words, said, passed, left, line, volume, play, mute, texts, where, small, full, peek, timers: [], air: false, menuName: '', screens: null, cards: []};
  video.onclick = () => (playing.menuName ? toggleMenu('') : matchMedia('(pointer: coarse)').matches ? box.classList.toggle('quiet') : toggle());
  video.ondblclick = toggleFull;
  line.onmousemove = event => {
    const {left: start, width} = line.getBoundingClientRect();
    showPeek((event.clientX - start) / width);
  };
  line.onmouseleave = () => (peek.hidden = true);
  for (const name of ['timeupdate', 'durationchange', 'play', 'pause', 'volumechange', 'seeked', 'progress']) video.addEventListener(name, draw);
  for (const name of ['waiting', 'playing']) video.addEventListener(name, () => box.classList.toggle('waiting', name === 'waiting'));
  for (const name of ['webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture', 'webkitbeginfullscreen', 'webkitendfullscreen', 'webkitcurrentplaybacktargetiswirelesschanged']) {
    video.addEventListener(name, showWords);
  }
  video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => playing?.video === video && video.webkitCurrentPlaybackTargetIsWireless && say('On your TV now'));
  if (window.WebKitPlaybackTargetAvailabilityEvent) {
    video.addEventListener('webkitplaybacktargetavailabilitychanged', event => {
      if (playing?.video === video) playing.air = event.availability === 'available';
    });
  }
  quietBar();
  setVolumeLine();
  if (!store.status.tv) listen();
  return playing;
}

/** The bar and the pointer leave after two seconds, and come back when the pointer moves. */
function quietBar() {
  const {box, video} = playing;
  let timer = 0;
  const wake = () => {
    box.classList.remove('quiet');
    clearTimeout(timer);
    timer = setTimeout(() => !video.paused && !playing?.menuName && !playing?.line.held && box.classList.add('quiet'), 2200);
  };
  ['pointermove', 'keydown'].forEach(name => box.addEventListener(name, wake));
  playing.wake = wake;
  video.addEventListener('play', wake);
  video.addEventListener('pause', () => box.classList.remove('quiet'));
}

/** A film in pieces begins somewhere in the middle, so its own clock begins there too. This is the place in the whole film. */
const place = () => playing.video.currentTime + (playing.film?.from || 0);
const readyTo = ({video, fed}) => (fed ? fed.end : video.readyState && video.seekable.length ? video.seekable.end(video.seekable.length - 1) : -1);

const length = () => playing.film?.duration || (Number.isFinite(playing.video.duration) ? playing.video.duration : 0);

function draw() {
  if (!playing) return;
  const {video, play, passed, left, line, live, film} = playing;
  play.look(video.paused ? 'play' : 'pause', video.paused ? 'Play' : 'Pause');
  play.dataset.say = video.paused ? 'Back to it' : 'Tea break';
  if (live) return drawLive();
  const all = length();
  const at = playing.aim ?? place();
  if (!line.held) passed.textContent = clock(at);
  left.textContent = all ? '-' + clock(all - at) : '';
  line.show(all ? at / all : 0);
  if (film) offerNext(all && all - at);
}

function showPeek(part) {
  if (!playing.film || part < 0 || part > 1) return;
  const {peek, film} = playing;
  const at = part * length();
  const number = String(Math.min(59, Math.floor(part * 60))).padStart(2, '0');
  peek.hidden = false;
  peek.style.left = `${part * 100}%`;
  if (film.shots && peek.dataset.shot !== number) {
    peek.dataset.shot = number;
    const image = Object.assign(make('img'), {src: `shots/${film.shots}/${number}.jpg`, alt: ''});
    peek.replaceChildren(image, make('span'));
  } else if (!peek.children.length) peek.append(make('span'));
  peek.lastChild.textContent = clock(at);
  if (playing.line.held) playing.passed.textContent = clock(at);
}

/** One quiet line that says what just happened. */
function say(text, ...more) {
  if (!playing) return;
  const {said} = playing;
  clearTimeout(playing.saying);
  said.replaceChildren(make('span', '', text), ...more);
  said.hidden = !text;
  if (text) playing.saying = setTimeout(() => (said.hidden = true), more.length ? 9000 : 5000);
}

// ---------- the buttons ----------
function toggle() {
  const {video} = playing;
  if (playing.question) return;
  if (video.paused) video.play().catch(() => {});
  else video.pause();
}

function seek(seconds) {
  if (!playing || playing.live) return;
  const {video} = playing;
  const wanted = Math.max(0, Math.min(seconds, (length() || 1e9) - 1)), here = wanted - (playing.film?.from || 0);
  const ready = readyTo(playing);
  if (playing.film?.pieces && (playing.aim !== undefined || here < 0 || here > ready + 1 || here < video.currentTime - 240)) makeFrom(wanted);
  else if (here > ready + 1) startAt(wanted);  // that part is still being prepared
  else video.currentTime = here;
  playing.peek.hidden = true;
}

const skip = by => playing.live || seek((playing.aim ?? place()) + by);

function setVolume(part) {
  const {video} = playing;
  video.volume = Math.max(0, Math.min(1, part));
  video.muted = video.volume === 0;
  keep('volume', video.volume || 1);
  keep('muted', video.muted ? 'yes' : 'no');
  setVolumeLine();
}

function setMuted(on) {
  playing.video.muted = on;
  keep('muted', on ? 'yes' : 'no');
  setVolumeLine();
}

function setVolumeLine() {
  const {video, volume, mute} = playing;
  volume.show(video.muted ? 0 : video.volume);
  mute.look(video.muted ? 'mute' : 'sound', video.muted ? 'Sound on' : 'Mute');
}

export const fullNow = () => document.fullscreenElement || document.webkitFullscreenElement;
export const fullable = video => Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled || video?.webkitEnterFullscreen);

function toggleFull() {
  if (playing.isSmall) toggleSmall();
  toggleFullOf(playing.box, playing.video);
}

export function toggleFullOf(box, video) {
  if (fullNow()) return void (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  const go = box.requestFullscreen || box.webkitRequestFullscreen;
  if (go && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) Promise.resolve(go.call(box)).catch(() => {});
  else video?.webkitEnterFullscreen?.();  // an iPhone fills the screen with the video alone
}

const canFloat = video => Boolean(document.pictureInPictureEnabled || video.webkitSupportsPresentationMode?.('picture-in-picture'));

/** On the Mac the window itself becomes small and stays above the others. In a browser the film leaves the page. */
function toggleSmall() {
  const {video, box, small} = playing;
  if (app) {
    playing.isSmall = !playing.isSmall;
    if (playing.isSmall && fullNow()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    app.postMessage({small: playing.isSmall});
    box.classList.toggle('floating', playing.isSmall);
    small.look(playing.isSmall ? 'large' : 'small', playing.isSmall ? 'Large window' : 'Small window');
    return toggleMenu('');
  }
  if (document.pictureInPictureEnabled) {
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    else video.requestPictureInPicture().catch(() => {});
  } else video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
}

// ---------- a film ----------
export async function showPlayer(key, go = false) {
  const now = build(key);
  const {video, title} = now;
  const veil = store.status.tv ? curtain(now.box) : null;  // the stripes, for a moment, while the film gets ready
  if (veil) {
    now.bar.prepend(title);
    now.veil = veil;
    veil.seen.then(() => setTimeout(veil.end, 20000));
  }
  try {
    const film = await send('watch', {key, hevc: hasHevc(video), ...(go === 'new' ? {at: 0} : {})});
    if (playing !== now) return void send('watch/stop', {id: film.id}).catch(() => {});  // the viewer left before it opened
    use(film);
    title.textContent = document.title = film.title;
    now.next = after(film);
    now.timers.push(setInterval(() => !video.paused && remember(), 15000));
    video.addEventListener('pause', () => remember());
    video.addEventListener('ended', () => (now.next && !now.stay ? location.replace(playAddress(now.next)) : leave()));
    video.addEventListener('error', () => cannot(now));
    video.addEventListener('playing', () => setTimeout(() => video.currentTime > 1 && !video.videoWidth && cannot(now), 3000));  // only sound: this screen does not know the picture
    now.texts.hidden = false;
    now.where.hidden = Boolean(store.status.tv) && !store.status.cast && !window.WebKitPlaybackTargetAvailabilityEvent;
    if (veil) {
      await veil.seen;
      if (playing !== now) return;
      video.addEventListener('playing', veil.end, {once: true});
      video.addEventListener('error', veil.end, {once: true});
    }
    if (film.at > 60 && !go) {
      veil?.end();
      askResume(film);
    } else begin(go === 'new' ? 0 : film.at || 0);
  } catch (error) {
    veil?.end();
    title.textContent = error.message;
  }
}

/** This film, in this form, is what the video shows. */
function use(film, at = film.at) {
  const {video} = playing;
  const wish = keep('words');
  video.querySelectorAll('track').forEach(track => track.remove());
  for (const {track, grows} of playing.film?.texts || []) if (grows && track) track.mode = 'disabled';
  playing.fed?.stop();
  playing.fed = null;
  playing.film = Object.assign(film, {at});
  playing.shown = null;
  const chosen = wish === 'off' ? null : film.texts.find(text => text.language && text.language === wish) || (film.texts[0] && wanted(film.texts[0].language, film) ? film.texts[0] : null);
  film.texts.forEach(text => addTrack(text, text === chosen));
  const now = playing;
  if (!film.direct && fedByHand) now.fed = feed(video, film.src, () => cannot(now));
  else video.src = (playing.base || '') + film.src;
}

/** Safari and the Apple TV read a growing film from its start. Chrome takes it for live television and skips ahead, and Firefox cannot open it, so they get it part by part. */
const fedByHand = Boolean(window.MediaSource) && !window.WebKitPlaybackTargetAvailabilityEvent;

/** An empty answer means no. Then the film comes with a picture this screen knows, instead of a black one. */
const hasHevc = video => Boolean(video.canPlayType('video/mp4; codecs="hvc1.1.6.L120.B0"'));

/** To a part of the film that is not ready: it is made from there. Several presses in a row count as one, and one is made at a time. */
async function makeFrom(seconds) {
  const now = playing, {video} = now;
  now.aim = seconds;
  now.box.classList.add('waiting');
  draw();
  if (now.making) return;
  now.making = true;
  try {
    for (let film, target; now.aim !== undefined;) {
      do {
        target = now.aim;
        await new Promise(done => setTimeout(done, 350));
        if (playing !== now) return;
      } while (now.aim !== target);
      film = await send('watch', {key: now.key, at: target, sound: now.film.sound, convert: Boolean(now.converted), hevc: hasHevc(video), instead: now.film.id});
      if (playing !== now) return void send('watch/stop', {id: film.id}).catch(() => {});
      if (now.aim !== target) now.film.id = film.id;  // the viewer is already on the way to another place
      else {
        use(film, target);
        now.aim = undefined;
        begin(target);
      }
    }
  } catch (error) {
    if (playing !== now) return;
    now.aim = undefined;
    now.box.classList.remove('waiting');
    say(error.message);
  } finally {
    now.making = false;
  }
}

function begin(seconds) {
  startAt(seconds);
  playing.video.play().catch(() => {  // a browser may want a press first
    playing?.veil?.end();
    playing?.box.classList.remove('quiet');
  });
}

function askResume(film) {
  const question = make('div', 'player-ask', make('b', '', 'Where were we?'), make('div', 'pair',
    button('', 'Start over', () => answer(0)), button('main', `Resume at ${clock(film.at)}`, () => answer(film.at))));
  const answer = seconds => {
    fadeOut(question);
    playing.question = null;
    begin(seconds);
  };
  playing.question = {yes: () => answer(film.at)};
  startAt(film.at);  // the picture behind the question is the right one already
  playing.box.append(question);
}

/** This screen does not show the picture as it is. The Mac or the Umbrel makes one that every screen shows. */
async function cannot(now) {
  if (playing !== now || !now.video.getAttribute('src') || now.aim !== undefined) return;
  const at = now.video.currentTime ? place() : now.film.at || 0;
  if (now.base) {  // that address does not work: on with the film here
    now.base = '';
    say('That screen could not reach this Mac');
    use(now.film, at);
    return begin(at);
  }
  if (now.film.pieces && (now.lost || 0) < 5 && !(await fetch(now.film.src, {cache: 'no-store'}).catch(() => ({}))).ok) {
    now.lost = (now.lost || 0) + 1;  // it was put away while nobody watched, or the internet stopped for a moment
    return playing === now && makeFrom(at);
  }
  if (now.converted || (store.status.tv && !store.status.converts)) {
    return (now.title.textContent = store.status.mac === false ? 'This screen cannot play this film. Emby can' : 'This film does not play here');
  }
  now.converted = true;
  say('One moment, Reelhaul makes it fit this screen');
  try {
    const old = now.film.id;
    const film = await send('watch', {key: now.key, convert: true, at, sound: now.film.sound, ...(now.film.pieces ? {instead: old} : {})});
    if (!now.film.pieces) send('watch/stop', {id: old}).catch(() => {});
    if (playing !== now) return;
    use(film, at);
    begin(at);
  } catch (error) {
    now.title.textContent = error.message;
  }
}

/** A film that was half watched goes on where it stopped, once that part is ready. */
function startAt(seconds) {
  const now = playing, {video, film} = now, here = Math.max(0, seconds - (film?.from || 0));
  if (film?.pieces && seconds < film.from - 1) return makeFrom(seconds);
  now.start = seconds;
  const go = () => {
    if (playing !== now || now.start !== seconds || now.film !== film) return;
    if (video.readyState && readyTo(now) >= here) video.currentTime = here;
    else setTimeout(go, 400);
  };
  go();
  // Safari treats a video that is still being prepared as live, and jumps near its end once it plays.
  video.addEventListener('playing', () => now.start === seconds && Math.abs(video.currentTime - here) > 2 && go(), {once: true});
}

function remember() {
  const {film, video} = playing || {};
  if (!film || !video.currentTime || playing.question || playing.aim !== undefined) return;
  send('watch/where', {key: film.key, seconds: place(), duration: film.duration || length() || 0}).catch(() => {});
}

/** The next episode of the same show, or nothing. */
function after(film) {
  const now = store.files.find(file => file.key === film.key);
  if (!now?.episode) return null;
  return store.files.filter(file => canPlay(file) && file.kind === 'tv' && file.title === now.title && !file.extra && !file.worse
    && (file.season > now.season || (file.season === now.season && file.episode > now.episode)))
    .sort((a, b) => a.season - b.season || a.episode - b.episode)[0] || null;
}

/** In the last half minute: the next episode, and a way to say no. */
function offerNext(left) {
  const now = playing;
  if (!now.next || now.stay || now.offer || !left || left > 30 || now.video.paused) return;
  const count = make('span', 'dim');
  const no = button('', 'Cancel', () => {
    now.stay = true;
    now.offer.remove();
  });
  now.offer = make('div', 'player-next', cover('mini', now.next.title, [now.next], now.next), make('div', 'grow', make('b', '', `Season ${now.next.season}, Episode ${now.next.episode}`), count),
    no, button('main', 'Play now', () => {
      send('watch/where', {key: now.film.key, seconds: now.film.duration, duration: now.film.duration}).catch(() => {});
      location.replace(playAddress(now.next));
    }));
  now.box.append(now.offer);
  now.timers.push(setInterval(() => {
    const rest = Math.max(0, Math.ceil(length() - place()));
    count.textContent = `Next, in ${rest} s`;
    now.offer.hidden = rest > 32;  // the viewer went back
  }, 250));
}

// ---------- the words under the picture ----------
/** Subtitles start by themselves only in a language the user asked for, and not when the sound is in it already. */
const wanted = (language, film) => Boolean(language) && (store.status.subtitles?.languages || []).includes(language)
  && !film.audio.some(sound => sound.index === film.sound && languageName(language) === sound.name);

const moved = () => JSON.parse(keep('moved') || '{}');  // key of a film -> how many seconds later its words come

function addTrack(text, on = false) {
  if (text.grows) return grow(text, on);
  const element = make('track');
  Object.assign(element, {kind: 'subtitles', src: `watch/${playing.film.id}/${text.file}`, srclang: text.language || 'und', label: text.name});
  playing.video.append(element);
  const {track} = element;
  text.track = track;
  track.mode = 'disabled';
  element.onload = () => {
    track.base = -(playing?.film?.from || 0);
    shift(track, moved()[playing?.key] || 0);
    showWords();
  };
  track.oncuechange = showWords;
  if (on) showTrack(text);
}

/** Words inside a film in pieces arrive with the picture, a few minutes ahead. */
function grow(text, on) {
  const now = playing, {film, video} = now;
  const track = text.track = video.addTextTrack('subtitles', text.name, text.language || 'und');
  track.mode = 'disabled';
  track.oncuechange = showWords;
  let have = 0, last = '';
  const look = async () => {
    if (playing !== now || now.film !== film) return clearInterval(timer);
    if (now.shown !== text) return;
    const words = await fetch(`watch/${film.id}/${text.file}`, {cache: 'no-store'}).then(answer => (answer.ok ? answer.text() : '')).catch(() => '');
    const found = [...words.matchAll(/(?:(\d+):)?(\d\d):(\d\d\.\d{3}) --> (?:(\d+):)?(\d\d):(\d\d\.\d{3})[^\n]*\n((?:[^\n]+\n?)*)/g)];
    const sure = words === last ? found.length : found.length - 1;  // the last one may still be half written
    last = words;
    const time = (hours, minutes, seconds) => (hours || 0) * 3600 + minutes * 60 + Number(seconds), by = track.shift || 0;
    for (; have < sure; have++) {
      const [, a, b, c, d, e, f, line] = found[have], cue = new VTTCue(Math.max(0, time(a, b, c) + by), Math.max(.01, time(d, e, f) + by), line.trim());
      cue.was = [time(a, b, c), time(d, e, f)];
      track.addCue(cue);
    }
    showWords();
  };
  text.look = look;
  const timer = setInterval(look, 4000);
  now.timers.push(timer);
  shift(track, moved()[now.key] || 0);
  if (on) showTrack(text);
}

function showTrack(text) {
  const {film} = playing;
  playing.shown = text;
  for (const each of film.texts) if (each.track) each.track.mode = each === text ? 'hidden' : 'disabled';
  text?.look?.();
  showWords();
}

function shift(track, seconds) {
  track.shift = seconds;
  for (const cue of [...track.cues || []]) {
    cue.was ||= [cue.startTime, cue.endTime];
    const by = seconds + (track.base || 0);
    cue.startTime = Math.max(0, cue.was[0] + by);
    cue.endTime = Math.max(.01, cue.was[1] + by);
  }
}

/** The page writes the words itself, in the chosen size. Where the video leaves the page, the screen there does it. */
function showWords() {
  if (!playing) return;
  const {video, words, shown} = playing;
  const away = video.webkitDisplayingFullscreen || document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture' || video.webkitCurrentPlaybackTargetIsWireless;
  words.className = 'words ' + (keep('size') || 'middle');
  if (!shown?.track) return words.replaceChildren();
  shown.track.mode = away ? 'showing' : 'hidden';
  words.replaceChildren(...(away ? [] : [...shown.track.activeCues || []].map(cue => {
    const line = make('p');
    line.append(cue.getCueAsHTML ? cue.getCueAsHTML() : cue.text);
    return line;
  })));
}

// ---------- the menus ----------
function toggleMenu(name) {
  if (!playing) return;
  const {menu, texts, where} = playing;
  playing.menuName = playing.menuName === name ? '' : name;
  menu.hidden = !playing.menuName;
  texts.classList.toggle('on', playing.menuName === 'texts');
  where.classList.toggle('on', playing.menuName === 'where');
  playing.more = false;
  if (playing.menuName === 'texts') drawTexts();
  if (playing.menuName === 'where') drawWhere();
  if (playing.menuName === 'streams') drawStreams();
  playing.wake();
}

function item(on, words, detail, press) {
  const line = button('item' + (on ? ' on' : ''), make('span', 'tick', on ? icon('check') : ''), press);
  line.append(make('span', 'grow', words), ...(detail ? [make('span', 'detail', detail)] : []));
  line.setAttribute('role', 'menuitemradio');
  line.setAttribute('aria-checked', on);
  return line;
}

/** Minus, the value, plus. */
function stepper(label, value, less, more) {
  const by = (name, press) => {
    const element = button('step-by', name, press);
    element.setAttribute('aria-label', `${label}, ${name === '−' ? 'less' : 'more'}`);
    return element;
  };
  return make('div', 'item stepper', make('span', 'grow', label), by('−', less), make('span', 'value', value), by('+', more));
}

function drawTexts() {
  const {film, menu, shown, key} = playing;
  if (playing.more) return drawLanguages();
  const pick = text => {
    keep('words', text ? text.language || 'on' : 'off');
    showTrack(text);
    drawTexts();
  };
  const offset = moved()[key] || 0;
  const setOffset = seconds => {
    const all = moved();
    delete all[key];
    if (seconds) all[key] = Math.round(seconds * 2) / 2;
    keep('moved', JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200))));
    film.texts.forEach(text => text.track && shift(text.track, all[key] || 0));
    showWords();
    drawTexts();
  };
  const sizes = Object.keys(SIZES), size = keep('size') || 'middle';
  const setSize = by => {
    keep('size', sizes[Math.max(0, Math.min(2, sizes.indexOf(size) + by))]);
    showWords();
    drawTexts();
  };
  const where = text => (text.where === 'inside' ? 'In the film' : 'Beside it');
  menu.replaceChildren(make('h3', '', 'Subtitles'), item(!shown, 'Off', '', () => pick(null)),
    ...film.texts.map(text => item(text === shown, text.name, where(text), () => pick(text))),
    ...(store.status.subtitles?.fetch ? [item(false, 'Another language…', '', () => ((playing.more = true), drawTexts()))] : []),
    ...(shown ? [stepper('Size', SIZES[size], () => setSize(-1), () => setSize(1)),
      stepper('Timing', offset ? `${offset > 0 ? '+' : '−'}${Math.abs(offset)} s` : 'As it is', () => setOffset(offset - .5), () => setOffset(offset + .5))] : []),
    ...(film.audio.length > 1 ? [make('hr'), make('h3', '', 'Sound'), ...film.audio.map(sound => item(sound.index === film.sound, sound.name, sound.detail, () => changeSound(sound.index)))] : []));
}

function drawLanguages() {
  const {film, menu} = playing;
  const have = new Set(film.texts.map(text => text.language));
  const said = make('p', 'detail', 'From Open Subtitles');
  const list = (store.status.subtitles.all || []).filter(code => !have.has(code)).sort((a, b) => languageName(a).localeCompare(languageName(b)))
    .map(code => item(false, languageName(code), '', async () => {
      said.textContent = `Looking for ${languageName(code)}…`;
      try {
        const texts = await send('watch/subtitles', {key: film.key, language: code});
        if (playing?.film !== film) return;
        const fresh = texts.filter(text => !film.texts.some(old => old.file === text.file));
        film.texts.push(...fresh);
        fresh.forEach(text => addTrack(text, text.language === code));
        if (fresh.length) keep('words', code);
        playing.more = false;
        drawTexts();
      } catch (error) {
        said.textContent = error.message;
      }
    }));
  menu.replaceChildren(make('h3', '', 'Another language'), said, make('div', 'scroll', ...list), make('hr'), item(false, 'Back', '', () => ((playing.more = false), drawTexts())));
}

/** Another sound track means another copy of the film, from the same moment. */
async function changeSound(sound) {
  const now = playing;
  const at = place(), old = now.film.id, {pieces} = now.film;
  toggleMenu('');
  say('Changing the sound');
  try {
    const film = await send('watch', {key: now.key, sound, at, hevc: hasHevc(now.video), convert: Boolean(now.converted), ...(pieces ? {instead: old} : {})});
    if (!pieces) send('watch/stop', {id: old}).catch(() => {});
    if (playing !== now) return;
    use(film, at);
    begin(at);
  } catch (error) {
    say(error.message);
  }
}

/** Where to watch: here, AirPlay, a Chromecast, or a phone or TV with its own browser. */
function drawWhere() {
  const now = playing, {menu, video, live} = now;
  const {tv, share, cast} = store.status;
  if (!now.screens && cast) {
    now.screens = {looking: true, screens: [], airplay: []};
    findScreens().catch(() => ({screens: [], airplay: []})).then(found => {
      now.screens = found;
      if (playing === now && now.menuName === 'where') drawWhere();
    });
  }
  const {screens, airplay, looking, blocked} = now.screens || {screens: [], airplay: []};
  const away = Boolean(video.webkitCurrentPlaybackTargetIsWireless);
  const again = () => {
    now.screens = null;
    drawWhere();
  };
  menu.replaceChildren(make('h3', '', 'Watch on'), item(!away, tv ? 'This screen' : 'This Mac', '', () => (away ? airPlay() : toggleMenu(''))),
    ...(app || now.air ? [item(away, 'AirPlay', airplay.join(', ') || 'Apple TV', airPlay)] : []),
    ...screens.map(each => item(false, each.name, 'Chromecast', () => castTo(each))),
    ...(!cast || screens.length ? [] : blocked ? [item(false, 'Chromecast', app ? 'Not allowed yet. Open settings' : 'Not allowed yet', () => {
      app?.postMessage({settings: 'network'});
      now.screens = null;  // the next look may find one
      toggleMenu('');
    })] : [item(false, 'Chromecast', looking ? 'Looking…' : 'None found. Look again', () => looking || again())]),
    ...(tv ? [] : [make('hr'), ...(share.on && now.code ? [make('h3', '', 'Phone, tablet or TV'), shareCard()]
      : [item(false, 'Phone, tablet or TV', 'Show code', async () => {
        now.code = true;
        if (!share.on) await send('share', {on: true}).catch(error => say(error.message));
        if (playing === now) drawWhere();
      })])]));
}

/** The Apple TV fetches the film itself, so it first gets an address that exists at home. Then macOS asks which screen. */
async function airPlay() {
  const now = playing, {video, live, film} = now;
  toggleMenu('');
  if (!app) return video.webkitShowPlaybackTargetPicker();
  if (!now.base) {
    try {
      now.base = (await send('cast/home', {on: true})).base;
    } catch (error) {
      return say(error.message);
    }
    if (playing !== now) return;
    const at = film ? place() : video.currentTime, still = video.paused;
    const known = new Promise(done => {
      video.addEventListener('loadedmetadata', done, {once: true});
      setTimeout(done, 8000);
    });
    video.src = now.base + (live || film).src;
    if (film) startAt(at);
    if (!still) video.play().catch(() => {});
    await known;
    if (playing !== now) return;
  }
  app.postMessage({airplay: true});
}

async function castTo({id, name}) {
  const {key, video, film, live, shown} = playing;
  const at = film ? place() : video.currentTime;
  video.pause();
  toggleMenu('');
  try {
    await send('cast', {device: id, ...(live ? {channel: live.channel} : {key, at, text: shown?.file || ''})});
    if (film) remember();
    leave();
  } catch (error) {
    say(error.message || `${name} does not answer`);
    video.play().catch(() => {});
  }
}

// ---------- a live channel ----------
/** Firefox and some old TVs cannot show a stream at all. */
export const noStreams = video => !video.canPlayType('application/vnd.apple.mpegurl');

export async function showLive(channel) {
  const now = build('');
  const {box, title} = now;
  box.classList.add('is-live');
  try {
    const live = await send('live/watch', {id: channel});
    if (playing !== now) return void (live.id && send('live/stop', {id: live.id}).catch(() => {}));
    title.textContent = document.title = live.name;
    now.title.after(now.four = button('next-stream', 'Four eyes', () => joinWall({id: channel, name: live.name})));
    if (live.webs?.length && !live.id) return showWeb(live.webs, channel, false);
    now.live = Object.assign(live, {turn: 0, channel});
    if (noStreams(now.video)) return (title.textContent = 'This browser cannot play streams. Safari and Chrome can');
    now.where.hidden = Boolean(store.status.tv) && !store.status.cast && !window.WebKitPlaybackTargetAvailabilityEvent;
    now.video.addEventListener('error', () => now.live && (now.live.broken = true));
    now.video.addEventListener('timeupdate', () => now.live && now.video.currentTime > .1 && now.video.readyState > 2 && arrived(now));
    box.classList.add('waiting');
    follow(now);
  } catch (error) {
    title.textContent = error.message;
  }
}

/** YouTube and Twitch play in their own player, which does not say when it stops. So the next one is a button. */
function showWeb(webs, channel, others, place = 0) {
  const now = playing, {box, video, bar} = now, {site} = webs[place];
  const frame = frameOf(webs[place]);
  if (now.live) send('live/stop', {id: now.live.id}).catch(() => {});
  now.live = null;
  now.menu.hidden = true;
  now.menuName = '';
  box.classList.remove('waiting', 'quiet');
  video.pause();
  if (webs.length > 1 || others) {
    now.nextWeb?.remove();
    now.nextWeb = button('next-stream', 'Next stream', () => {
      if (place + 1 < webs.length || !others) return showWeb(webs, channel, others, (place + 1) % webs.length);
      closePlayer();
      showLive(channel);
    });
    now.title.after(now.nextWeb);
  }
  if (!frame) return (now.title.textContent = `${site} plays only on the Mac itself`);
  (now.frame || video).replaceWith(frame);
  now.frame = frame;
  bar.hidden = true;
  box.classList.add('web');
}

/** The player of the site itself. Twitch answers only pages on the same computer. `silent` starts without sound, and can be told later. */
export function frameOf({site, id}, silent = false) {
  if (site !== 'YouTube' && store.status.tv && !['localhost', '127.0.0.1'].includes(location.hostname)) return null;
  const frame = make('iframe');
  Object.assign(frame, {allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowFullscreen: true, referrerPolicy: 'strict-origin-when-cross-origin', title: site,
    src: site === 'YouTube' ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0${silent ? '&mute=1&enablejsapi=1' : ''}` : `https://player.twitch.tv/?${new URLSearchParams({channel: id, parent: location.hostname, autoplay: 'true', ...(silent ? {muted: 'true'} : {})})}`});
  return frame;
}

/** The last picture stays until the next stream moves, so the screen never goes black in between. */
function holdPicture({video, live}) {
  if (live.held || video.readyState < 2 || !video.videoWidth) return;
  live.held = Object.assign(make('canvas', 'held'), {width: video.videoWidth, height: video.videoHeight});
  live.held.getContext('2d').drawImage(video, 0, 0);
  video.after(live.held);
}

/** The new stream moves: take the old picture away, and only now say what happened. */
function arrived({live}) {
  live.held?.remove();
  live.held = null;
  if (live.news) say(...live.news);
  live.news = null;
}

/** Looks at the picture once a second. Answers true when it stood still for ten seconds, once every two minutes at most. */
export function watcher() {
  let still = 0, last = '', changed = Date.now();
  const eye = make('canvas');
  Object.assign(eye, {width: 32, height: 18});
  const sight = eye.getContext('2d', {willReadFrequently: true});
  const look = (video, others) => {
    if (video.paused || video.readyState < 3 || !others) return void (changed = Date.now());
    try {
      sight.drawImage(video, 0, 0, 32, 18);
      const points = sight.getImageData(0, 0, 32, 18).data;
      const now = points.join();
      const plain = points.every((point, i) => point === points[i % 4]);  // one even color says nothing, and some screens show nothing else here
      if (now !== last || plain) (last = now), (changed = Date.now());
      else if (Date.now() - changed > 10000 && Date.now() - still > 120000) {
        still = changed = Date.now();
        return true;
      }
    } catch {
      changed = Date.now();
    }
    return false;
  };
  look.again = () => (last = '', changed = Date.now());
  return look;
}

/** The show goes on: when the server moves to another stream, the picture follows. */
async function follow(now) {
  const isStill = watcher();
  while (playing === now) {
    let state;
    try {
      state = await (await fetch('api/live/state?' + new URLSearchParams({id: now.live.id}))).json();
    } catch {
      await new Promise(go => setTimeout(go, 1000));
      continue;
    }
    if (playing !== now || !now.live) return;
    const {live, video} = now;
    Object.assign(live, {links: state.links, webs: state.webs});
    if (state.gone && state.webs.length) {
      const {channel} = live;
      showWeb(state.webs, channel, true);
      return say(`The others stopped. On to ${state.webs[0].site}`);
    }
    if (state.gone) {
      now.box.classList.remove('waiting');
      if (!now.lost) {
        now.lost = make('div', 'player-ask', make('b', '', 'This stream does not answer'), make('div', 'pair', button('', 'Close', leave), button('main', 'Try again', () => {
          const {channel} = live;
          closePlayer();
          showLive(channel);
        })));
        now.box.append(now.lost);
      }
      return;
    }
    if (state.ready && (state.turn !== live.turn || live.broken)) {
      const first = !live.seen, before = live.place;
      holdPicture(now);
      Object.assign(live, state, {broken: false});
      video.src = (now.base || '') + state.src;
      video.play().catch(() => playing === now && now.box.classList.remove('waiting', 'quiet'));  // a phone may want a press first
      isStill.again();
      if (!first && live.place !== before) {
        live.news = [`Switched to stream ${live.place + 1}`, button('', 'Go back', () => jump(before))];
      } else if (!first) live.news ||= ['Picked it up again'];
    } else if (!state.ready && live.turn && state.turn !== live.turn && !live.telling) {
      live.telling = true;
      say(state.streams > 1 && state.place !== live.place ? `Trying stream ${state.place + 1}…` : 'The stream stopped. Picking it up again…');
      setTimeout(() => (live.telling = false), 5000);
    }
    live.streams = state.streams;
    live.seen ||= video.currentTime > 1;
    // A picture that stands still counts as stopped too.
    if (isStill(video, state.streams > 1)) send('live/jump', {id: live.id}).catch(() => {});
    drawLive();
    await new Promise(go => setTimeout(go, 1000));
  }
}

const jump = place => send('live/jump', {id: playing.live.id, place}).catch(error => say(error.message));

/** On a live channel the line has no end. A press on "Live" goes back to now after a pause. */
function drawLive() {
  const {video, live, passed, left} = playing;
  const end = video.seekable.length ? video.seekable.end(video.seekable.length - 1) : 0;
  const behind = end - video.currentTime;
  const look = [live.place, live.streams, live.webs?.length, behind > 20].join();
  if (playing.liveLook === look) return;
  playing.liveLook = look;
  const now = button('now-live' + (behind > 20 ? '' : ' on'), 'Live', () => {
    video.currentTime = Math.max(0, video.seekable.end(video.seekable.length - 1) - 6);
    video.play().catch(() => {});
  });
  passed.replaceChildren(now);
  const all = live.streams + (live.webs?.length || 0);
  left.replaceChildren(...(all > 1 ? [button('next-stream', `Stream ${live.place + 1} of ${all}`, () => toggleMenu('streams'))] : []));
  if (playing.menuName === 'streams') drawStreams();
}

/** Every stream of this show, to choose one by hand. */
function drawStreams() {
  const {menu, live} = playing;
  menu.replaceChildren(make('h3', '', 'If this one stops, it hops by itself'), make('div', 'scroll',
    ...live.links.map((name, place) => item(place === live.place, `${place + 1}. ${name}`, '', () => (toggleMenu(''), place !== live.place && jump(place)))),
    ...live.webs.map((web, place) => item(false, `${live.links.length + place + 1}. ${web.site}`, '', () => (toggleMenu(''), showWeb(live.webs, live.channel, true, place))))));
}

// ---------- the phone as a remote ----------
/** What a phone presses arrives here at once, and the phone hears what plays. */
async function listen() {
  const now = playing;
  const tell = () => playing === now && (now.film || now.live) && !now.question && send('remote/now', {title: now.film?.title || now.live.name, key: now.key, at: now.video.currentTime,
    duration: now.live ? 0 : length(), paused: now.video.paused, volume: now.video.muted ? 0 : now.video.volume, live: Boolean(now.live)}).catch(() => {});
  now.timers.push(setInterval(tell, 5000));
  ['play', 'pause', 'seeked', 'volumechange'].forEach(name => now.video.addEventListener(name, tell));
  let last = -1;
  while (playing === now) {
    try {
      const news = await (await fetch('api/remote/wait?after=' + last)).json();
      last = news.last;
      if (playing !== now) return;
      for (const [, what, value] of news.orders) obey(what, value);
    } catch {
      await new Promise(go => setTimeout(go, 3000));
    }
  }
}

function obey(what, value) {
  if (!playing) return;
  const {video} = playing;
  if (what === 'play') playing.question ? playing.question.yes() : video.play().catch(() => {});
  if (what === 'pause') video.pause();
  if (what === 'back') skip(-10);
  if (what === 'ahead') skip(10);
  if (what === 'seek') seek(value);
  if (what === 'volume') setVolume(value);
  if (what === 'stop') leave();
}

// ---------- the end ----------
const isPlayer = address => /^#((play|live)\/.|four(\/|$))/.test(address);
let page = isPlayer(location.hash) ? '' : location.hash;  // the page behind the player
let entered = false;  // the player was opened from a page here, so that page is one step back
addEventListener('hashchange', ({oldURL}) => {
  if (!isPlayer(location.hash)) (page = location.hash), (entered = false);
  else if (!isPlayer(new URL(oldURL).hash)) entered = true;
});
const goBack = () => (store.status.tv && entered ? history.back() : location.replace(page || '#'));  // with a remote, Back is pressed all the time

/** From the four streams back to the page behind them. */
export const leaveTo = goBack;

/** Back to the page it was opened from. */
function leave() {
  if (playing && isPlayer(location.hash)) goBack();
}

/** Called when the viewer goes elsewhere. */
export function closePlayer() {
  if (!playing) return;
  const now = playing;
  remember();
  now.timers.forEach(clearInterval);
  clearTimeout(now.saying);
  now.fed?.stop();
  if (now.isSmall) app.postMessage({small: false});
  if (fullNow()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  leavePicture(now);
  now.video.pause();
  now.video.removeAttribute('src');
  now.video.load();
  now.box.remove();
  document.body.classList.remove('watching');
  playing = null;
  if (now.base) send('cast/home', {on: false}).catch(() => {});
  if (now.film) send('watch/stop', {id: now.film.id}).catch(() => {});
  if (now.live) send('live/stop', {id: now.live.id}).catch(() => {});
  if (!store.status.tv) send('remote/now', {title: ''}).catch(() => {});
}

/** A closed page cannot wait for an answer, but the machine at home should know that nobody watches. */
addEventListener('pagehide', () => playing?.film && fetch('api/watch/stop', {method: 'POST', keepalive: true, headers: {'X-Reelhaul': '1', 'Content-Type': 'application/json'}, body: JSON.stringify({id: playing.film.id})}).catch(() => {}));

export const isPlaying = () => Boolean(playing);

const KEYS = {
  ' ': toggle, k: toggle, f: toggleFull, m: () => setMuted(!playing.video.muted),
  ArrowLeft: () => skip(-10), ArrowRight: () => skip(10),
  ArrowUp: () => setVolume(playing.video.volume + .1), ArrowDown: () => setVolume(playing.video.volume - .1),
};
/** On a TV there is no mouse: down goes to the buttons, left and right move there, up goes back to the film. True if it was for that. */
function byRemote(event) {
  const {box} = playing, {key, target} = event;
  const knobs = [...box.querySelectorAll('button')].filter(each => each.getClientRects().length);
  const at = knobs.indexOf(target), menu = box.querySelector('.player-menu:not([hidden]), .player-ask');
  const media = {MediaPlayPause: toggle, MediaPlay: () => obey('play'), MediaPause: () => obey('pause'), MediaStop: leave, MediaRewind: () => obey('back'), MediaFastForward: () => obey('ahead')}[key];
  const top = target.closest?.('.player-top');
  let to = null;
  if (media) media();
  else if (key === 'Enter' && at < 0) toggle();
  else if (menu && /^Arrow/.test(key)) {
    const items = knobs.filter(each => menu.contains(each)), now = items.indexOf(target);
    to = items[Math.max(0, Math.min(items.length - 1, now + (now < 0 || /Down|Right/.test(key) ? 1 : -1)))];
  } else if (at >= 0 && /Left|Right/.test(key)) {
    const same = knobs.filter(each => each.closest(top ? '.player-top' : '.player-bar'));
    to = same[same.indexOf(target) + (key === 'ArrowRight' ? 1 : -1)];
  } else if (at >= 0 && (top ? key === 'ArrowDown' : key === 'ArrowUp')) target.blur();
  else if (/Up|Down/.test(key)) to = at >= 0 ? null : knobs.find(each => each.closest(key === 'ArrowUp' ? '.player-top' : '.player-bar')) || knobs[0];
  else return false;
  to?.focus();
  event.preventDefault();
  playing?.wake();
  return true;
}

addEventListener('keydown', event => {
  if (!playing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'Escape') {
    if (fullNow()) return;  // the browser leaves the full screen by itself
    if (playing.menuName) toggleMenu('');
    else leave();
    return;
  }
  if (store.status.tv && byRemote(event)) return;
  const press = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!press || (event.key === ' ' && event.target.closest?.('button')) || event.target.matches?.('textarea, input:not([type=range])')) return;
  event.preventDefault();
  press();
  playing?.wake();
});
