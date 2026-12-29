// The player: a film or a live channel fills the window. One thin bar, which leaves when nobody
// needs it. Space pauses, the arrows jump and change the volume, F fills the screen, M is silence,
// Esc closes.
import {Painted, paint} from './painted.js';
import {mention, send} from './api.js';
import {icon} from './art.js';
import {button, isWeb, make, playOn, wait} from './dom.js';
import {feed} from './feed.js';
import {curtainIfSlow, whileStuck} from './loom.js';
import {cover} from './pictures.js';
import {clock, slider} from './remote.js';
import {findScreens, shareCard} from './screens.js';
import {store} from './store.js';
import {about} from './theatre.js';
import {joinWall} from './wall.js';
import {swapFor, travel} from './travel.js';

// one subtitle: from when, until when, and its words
const A_LINE = new RegExp([
  /(?:(\d+):)?(\d\d):(\d\d\.\d{3}) --> /, /(?:(\d+):)?(\d\d):(\d\d\.\d{3})[^\n]*\n/,
  /((?:[^\n]+\n?)*)/
].map(each => each.source).join(''), 'g');

let playing = null;  // what is open: {key, video, box, film or live, ...}
const app = window.webkit?.messageHandlers?.reelhaul;  // the small Mac app around the page
// this window, also after a reload
const screen = (sessionStorage.screen ||= Math.random().toString(36).slice(2));
const keep = (name, value) =>
  (value === undefined ? localStorage.getItem(name) : localStorage.setItem(name, value));

export const canPlay = file => Boolean(store.status?.player)
  && (file.source === 'Local' || (file.source === 'Put.io' && file.ready !== false && !file.have))
  && file.videos > 0;

/**
 * A film that the viewer looks at gets ready a little, so that Play is quick. Resting on it for a
 * moment is enough.
 */
let glance = 0, glanced = '';
export function soon(key, page = false) {
  clearTimeout(glance);
  if (!store.status?.player || !key?.startsWith('putio:') || key + page === glanced || playing)
    return;
  glance = setTimeout(() => {
    glanced = key + page;
    send('watch/soon', {key, page, ...hears(), hevc: hasHevc(document.createElement('video'))})
        .catch(() => (glanced = ''));
  }, 300);
}
for (const what of ['pointerover', 'focusin'])
  addEventListener(what, ({target}) => {
  const link = target.closest?.('a[href^="#play/"]');
  if (link) soon(decodeURIComponent(link.getAttribute('href').split('/')[1]));
});

/** `go` goes on where the film stopped, without the question. */
export const playAddress = (file, go = false) =>
  '#play/' + encodeURIComponent(file.key) + (go ? '/go' : '');

/** A small round button that plays this file. */
export function playButton(file, className = 'play') {
  const element = button(className, icon('play'), event => {
    event.preventDefault();
    event.stopPropagation();
    travel(playAddress(file));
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

/** The last picture of the film stays for a moment and fades into the page. */
function leavePicture({video, box}) {
  if (!store.status.tv || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelector('.leaving')?.remove();
  const ghost = make('div', 'leaving'), picture = make('canvas'),
        stripes = box.querySelector('.curtain:not(.open)');
  if (stripes)
    ghost.append(stripes);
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
  Object.assign(video, {
    playsInline: true,
    preload: 'auto',
    volume: Number(keep('volume') ?? 1),
    muted: keep('muted') === 'yes'
  });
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
  const chapters = round('list', 'Pick an episode', () => toggleMenu('chapters'));
  chapters.hidden = true;
  const small = round('small', 'Small window', toggleSmall);
  const full = round('full', 'Full screen', toggleFull);
  texts.hidden = where.hidden = true;
  small.hidden = !app && !canFloat(video);
  full.hidden = !fullable(video);
  const track = make('div', 'track', line, peek);
  const back = round('back10', 'Back 10 seconds', () => skip(-10)),
        ahead = round('ahead10', 'Ahead 10 seconds', () => skip(10));
  const stop = button('stop', 'Stop', leave);  // straight back to the page, like Escape
  // what is needed once a film, behind one button
  const {tv} = store.status, rest = round('more', 'More', () => toggleMenu('rest'));
  const bar = make('div', 'player-bar console',
    make('div', 'console-keys', make('div', 'left-keys', stop, ...(tv ? [mute, volume] : [])),
        make('div', 'mid-keys', back, play, ahead),
      make('div', 'right-keys', ...(tv ? [chapters, texts, where, small, full]
          : [make('div', 'loud', mute, make('div', 'loud-line', volume)), texts, rest, small,
          full]))),
    make('div', 'console-line', passed, track, left));
  const menu = make('div', 'player-menu');
  menu.hidden = true;
  const box = make(
    'div', '', video, words, make('div', 'player-top', wayBack(leave, full), title), said, menu, bar
  );
  Object.assign(box, {id: 'player', tabIndex: -1});
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Opening');
  // over the tune, or over what you saw last time. It comes and goes with the controls
  const hop = button('hop', '', jumpOver);
  hop.hidden = true;
  box.append(hop);
  // the page under the film hears no key until it is over
  const opener = document.activeElement,
        resting = [...document.body.children].filter(each => !each.inert);
  resting.forEach(each => (each.inert = true));
  document.body.append(box);
  box.focus({preventScroll: true});
  whileStuck(box);
  document.body.classList.add('watching');
  playing = {
    hop,
    chapters,
    rest,
    key,
    video,
    box,
    menu,
    bar,
    title,
    words,
    said,
    passed,
    left,
    line,
    volume,
    play,
    mute,
    texts,
    where,
    small,
    full,
    peek,
    timers: [],
    air: false,
    menuName: '',
    opener,
    resting,
    card: null,
    spare: [],  // subtitle tracks to use again: a video never lets go of one
    screens: null,
    cards: []
  };
  video.onclick = () =>
    (playing.menuName                            ? toggleMenu('')
       : matchMedia('(pointer: coarse)').matches ? box.classList.toggle('quiet')
                                                 : toggle());
  video.ondblclick = toggleFull;
  video.addEventListener(
    'pause',
    () => playing?.video === video && !playing.card && !video.ended && !video.seeking
      && length() - place() > 2
      && say('We’re on a break')
  );
  // after a click the space bar belongs to the film again
  if (!store.status.tv)
    box.addEventListener('click', event => event.detail && event.target.closest('button')?.blur());
  line.onmousemove = event => {
    const {left: start, width} = line.getBoundingClientRect();
    showPeek((event.clientX - start) / width);
  };
  line.onmouseleave = () => (peek.hidden = true);
  for (const name
         of ['timeupdate', 'durationchange', 'play', 'pause', 'volumechange', 'seeked', 'progress'])
    video.addEventListener(name, draw);
  for (const name of ['waiting', 'playing'])
    video.addEventListener(name, () => box.classList.toggle('waiting', name === 'waiting'));
  const now = playing;
  video.addEventListener('playing', () => (now.begun = true), {once: true});
  for (const name of
         ['webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture',
          'webkitbeginfullscreen', 'webkitendfullscreen',
          'webkitcurrentplaybacktargetiswirelesschanged']) {
    video.addEventListener(name, showWords);
  }
  video.addEventListener(
    'webkitcurrentplaybacktargetiswirelesschanged',
    () => playing?.video === video && video.webkitCurrentPlaybackTargetIsWireless
      && say('On your TV now')
  );
  if (window.WebKitPlaybackTargetAvailabilityEvent) {
    video.addEventListener('webkitplaybacktargetavailabilitychanged', event => {
      if (playing?.video === video) playing.air = event.availability === 'available';
    });
  }
  quietBar();
  setVolumeLine();
  if (!store.status.tv && !store.status.guest) listen();
  return playing;
}

/** The bar and the pointer leave after a moment, and come back when the pointer moves. */
function quietBar() {
  const {box, video} = playing;
  let timer = 0, greeting = 0;
  const wake = () => {
    box.classList.remove('quiet');
    clearTimeout(timer);
    const rest = () => {
      // the picture belongs to the film: also in a pause, and a forgotten menu closes
      if (playing?.box !== box) return;
      if (playing.line.held || playing.volume.held) return void wake();
      if (playing.menuName) toggleMenu('');
      clearTimeout(timer);
      box.classList.add('quiet');
      // OK on the remote is Play again
      if (store.status.tv && box.contains(document.activeElement)) document.activeElement.blur();
    };
    timer = setTimeout(rest, Math.max(playing?.menuName ? 5000 : video.paused ? 3000 : 1500,
        greeting - Date.now()));
  };
  box.addEventListener('pointermove', wake);
  // a key that means nothing to the film does not call the controls
  box.addEventListener(
    'keydown', event => (event.target !== box || event.key === 'Tab') && wake()
  );
  playing.wake = wake;
  playing.greet = () => {
    // a film begins with its controls for four seconds: subtitles and sound without a search
    greeting = Date.now() + 4000;
    wake();
  };
  box.classList.add('quiet');
  video.addEventListener('pause', wake);
}

/**
 * A film in pieces begins somewhere in the middle, so its own clock begins there too. This is the
 * place in the whole film.
 */
const place = () => playing.video.currentTime + (playing.film?.from || 0);
const readyTo = ({video, fed}) =>
  (fed                                           ? fed.end
     : video.readyState && video.seekable.length ? video.seekable.end(video.seekable.length - 1)
                                                 : -1);

const length = () =>
  playing.film?.duration || (Number.isFinite(playing.video.duration) ? playing.video.duration : 0);

function draw() {
  if (!playing) return;
  const {video, play, passed, left, line, live, film} = playing;
  play.look(video.paused ? 'play' : 'pause', video.paused ? 'Play' : 'Pause');
  play.dataset.say = video.paused ? 'Back to it' : 'Tea break';
  playing.rest.hidden = playing.chapters.hidden && playing.where.hidden && playing.small.hidden;
  if (live) return drawLive();
  const all = length();
  const at = playing.aim ?? place();
  if (!line.held) passed.textContent = clock(at);
  left.textContent =
    all ? (store.status.tv ? '-' + clock(all - at) : clock(all - at) + ' left') : '';
  line.show(all ? at / all : 0);
  const part = film?.skip?.find(
          ({from, to, what}) =>
            at >= from && at < to - 1 && (what !== 'end' || playing.next || all - to > 20)
        ),
        look = part && !playing.offer ? part.what + part.to : '';
  if (look !== playing.partLook) {
    Object.assign(playing, {part: look ? part : null, partLook: look});
    playing.hop.hidden = !look;
    clearTimeout(playing.hopTimer);
    // it shows itself for a few seconds, and after that only with the other buttons
    playing.hop.classList.toggle('fresh', Boolean(look));
    if (look)
      playing.hopTimer = setTimeout(hop => hop.classList.remove('fresh'), 8000, playing.hop);
    if (look)
      playing.hop.replaceChildren(
        part.what === 'recap'    ? 'I remember all that'
          : part.what === 'tune' ? 'Skip the tune'
          : all - part.to > 20   ? 'Skip the names'
                                 : 'One more. Just one',
        icon('onward')
      );
  }
  if (film) offerNext(all && all - at);
}

/**
 * Over the tune, over what you saw last time, or over the names at the end: to the scene after
 * them, or to the next episode.
 */
function jumpOver() {
  const {part, next} = playing || {};
  if (!part) return;
  if (part.what !== 'end' || length() - part.to > 20) return seek(part.to);
  goOn(next);
}

/** The names at the end are left out: this one counts as seen, and the next one begins. */
function goOn(next) {
  playing.finished = true;
  swap(playAddress(next));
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
  } else if (!peek.children.length)
    peek.append(make('span'));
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
  if (text)
    playing.saying = setTimeout(
      () => (said.hidden = true),
      more.length         ? (store.status.tv ? 9000 : 12000)
        : store.status.tv ? 5000
                          : 3000
    );
}

/** What the server says is written for people. What the browser says is not. */
const reason = error => (error.constructor === Error ? error.message
  : 'That did not work. Try again in a moment. Even computers need a breather');

/**
 * The film or stream cannot go on: its name, the reason, and what can be done. `press` is the
 * second button.
 */
function sorry(now, text, press, label = 'Try again') {
  if (playing !== now) return;
  now.veil?.end();
  say('');
  if (now.menuName) toggleMenu('');
  now.box.classList.remove('waiting');
  now.card?.remove();
  const main = press && button('main', label, press), close = button('', 'Close', leave);
  now.card = make(
    'div', 'player-ask', ...(now.name ? [make('b', '', now.name)] : []),
    make('p', now.name ? 'why' : 'why alone', text),
    make('div', main ? 'pair' : 'pair one', close, ...(main ? [main] : []))
  );
  now.card.setAttribute('role', 'alert');
  now.box.append(now.card);
  now.video.pause();
  now.box.classList.remove('quiet');
  now.wake();
  (main || close).focus({preventScroll: true});
}

/** The film or stream has a name: for the window, and for whoever listens to the screen. */
function call(now, name) {
  now.name = now.title.textContent = document.title = name;
  now.box.setAttribute('aria-label', name);
}

// ---------- the buttons ----------
function toggle() {
  const {video} = playing;
  if (playing.card) return;
  if (video.paused)
    playOn(video);
  else
    video.pause();
}

function seek(seconds) {
  if (!playing || playing.live) return;
  const {video} = playing;
  const wanted = Math.max(0, Math.min(seconds, (length() || 1e9) - 1)),
        here = wanted - (playing.film?.from || 0);
  const ready = readyTo(playing);
  if (playing.film?.pieces
      && (playing.aim !== undefined || here < 0 || here > ready + 1
          || here < video.currentTime - 240))
    makeFrom(wanted);
  else if (here > ready + 1)
    startAt(wanted);  // that part is still being prepared
  else {
    playing.start = wanted;  // where it once began counts no more
    video.currentTime = here;
  }
  playing.peek.hidden = true;
  clearTimeout(playing.noting);  // several presses in a row are one jump
  playing.noting = setTimeout(remember, 800);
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
export const fullable = video => Boolean(
  document.fullscreenEnabled || document.webkitFullscreenEnabled || video?.webkitEnterFullscreen
);

let wide = false;  // the window of the Mac app fills the screen, which only the app knows
export const isFull = () => Boolean(fullNow() || wide);
export function leaveFull() {
  if (fullNow())
    (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  else if (wide)
    app.postMessage({full: false});
}

/**
 * Back, for the corner on the left. In full screen there is only the film: no arrow and no title,
 * and Escape leaves. `full` is the other button for it.
 */
export function wayBack(back, full) {
  const arrow = round('back', 'Back', back);
  arrow.dress = () => {
    arrow.hidden = isFull();
    arrow.closest('#player')?.classList.toggle('alone', isFull());
    full.look(isFull() ? 'unfull' : 'full', isFull() ? 'Exit full screen' : 'Full screen');
    if (full.dataset.say) full.dataset.say = isFull() ? 'Back to normal' : 'Big cinema';
  };
  setTimeout(arrow.dress);
  return arrow;
}

function dressAll() {
  document.querySelectorAll('.player-top .knob').forEach(each => each.dress?.());
}
for (const name of ['fullscreenchange', 'webkitfullscreenchange'])
  document.addEventListener(name, dressAll);
addEventListener('windowfull', ({detail}) => {
  wide = detail === true;
  dressAll();
});

function toggleFull() {
  if (playing.isSmall) toggleSmall();
  toggleFullOf(playing.box, playing.video);
}

export function toggleFullOf(box, video) {
  if (isFull()) {
    if (playing) playing.staysOpen = true;
    return leaveFull();
  }
  const go = box.requestFullscreen || box.webkitRequestFullscreen;
  if (go && (document.fullscreenEnabled || document.webkitFullscreenEnabled))
    Promise.resolve(go.call(box)).catch(() => {});
  else
    video?.webkitEnterFullscreen?.();  // an iPhone fills the screen with the video alone
}

const canFloat = video => Boolean(
  document.pictureInPictureEnabled || video.webkitSupportsPresentationMode?.('picture-in-picture')
);

/**
 * On the Mac the window itself becomes small and stays above the others. In a browser the film
 * leaves the page.
 */
function toggleSmall() {
  const {video, box, small} = playing;
  if (app) {
    if (wide) return leaveFull();  // a window that fills the screen first becomes a window again
    playing.isSmall = !playing.isSmall;
    if (playing.isSmall && fullNow())
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    app.postMessage({small: playing.isSmall});
    box.classList.toggle('floating', playing.isSmall);
    small.look(
      playing.isSmall ? 'large' : 'small', playing.isSmall ? 'Large window' : 'Small window'
    );
    return toggleMenu('');
  }
  if (document.pictureInPictureEnabled) {
    if (document.pictureInPictureElement)
      document.exitPictureInPicture().catch(() => {});
    else
      video.requestPictureInPicture().catch(() => {});
  } else
    video.webkitSetPresentationMode(
      video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture'
    );
}

// ---------- a film ----------
export async function showPlayer(key, go = false) {
  const now = build(key), {video} = now, file = store.files.find(each => each.key === key);
  if (file) call(now, file.title);
  const veil = curtainIfSlow(now.box);  // the wheel, only when the film is not there at once
  now.veil = veil;
  try {
    const film = await send(
      'watch', {
        key,
        screen,
        ...hears(),
        hevc: hasHevc(video),
        few: fedByHand,
        ...(go === 'new' ? {at: 0} : {})
      }
    );
    // the viewer left before it opened
    if (playing !== now) return void mention('watch/stop', {id: film.id});
    use(film);
    call(now, film.title);
    now.next = after(film);
    now.timers.push(setInterval(() => !video.paused && remember(), 15000));
    video.addEventListener('pause', () => remember());
    video.addEventListener(
      'ended',
      () =>
        (brokeOff()                ? tornOff()
           : now.next && !now.stay ? swap(playAddress(now.next))
                                   : leave())
    );
    video.addEventListener('error', () => cannot(now));
    // only sound: this screen does not know the picture
    video.addEventListener(
      'playing',
      () => setTimeout(() => video.currentTime > 1 && !video.videoWidth && cannot(now), 3000)
    );
    now.texts.hidden = false;
    now.chapters.hidden = episodesOf(film).length < 2;
    now.where.hidden = Boolean(store.status.tv) && !store.status.cast
      && !window.WebKitPlaybackTargetAvailabilityEvent;
    {
      await veil.seen;
      if (playing !== now) return;
      video.addEventListener('playing', () => {
        const slow = now.box.querySelector('.curtain');
        veil.end();
        // after the wheel has opened
        setTimeout(() => playing === now && now.greet(), slow ? 900 : 0);
      }, {once: true});
      video.addEventListener('error', veil.end, {once: true});
    }
    if (film.at > 60 && !go) {
      // no question: the film goes on, and starting over is one press away
      begin(film.at);
      say(
        `Where you nodded off, ${clock(film.at)}`,
        button('', 'Start over', () => (say(''), seek(0)))
      );
    } else
      begin(go === 'new' ? 0 : film.at || 0);
  } catch (error) {
    veil.end();
    sorry(now, reason(error), () => openAgain(now, go));
  }
}

/** Once more from nothing. A film that ran already goes on where it stopped. */
function openAgain(now, go) {
  closePlayer();
  showPlayer(now.key, now.begun ? true : go);
}

/** This film, in this form, is what the video shows. */
function use(film, at = film.at) {
  const {video} = playing;
  // this show, as it was chosen last time, on every screen
  const [wish, role = ''] = (film.choice?.words ?? keep('words') ?? '').split('/'),
                      before = playing.film?.key === film.key ? playing.shown : undefined;
  video.querySelectorAll('track').forEach(track => track.remove());
  shelve(playing);
  playing.fed?.stop();
  playing.fed = null;
  playing.film = Object.assign(film, {at});
  playing.shown = null;
  const mine = film.texts.filter(text => (text.language || 'on') === wish), first = film.texts[0];
  // a jump or another sound changes nothing about the words
  const chosen = before !== undefined ? film.texts.find(text => text.file === before?.file)
    : wish === 'off'
    ? null
    : mine.find(text => text.role === role) || mine.find(text => text.role !== 'signs')
      || (first && first.role !== 'signs' && wanted(first.language, film) ? first : null);
  film.texts.forEach(text => addTrack(text, text === chosen));
  const now = playing;
  if (!film.direct && fedByHand)
    now.fed = feed(video, film.src, () => cannot(now));
  else
    video.src = (playing.base || '') + film.src;
}

/** The words of the film before: nobody asks for them again, and their tracks are free. */
function shelve({film, spare}) {
  for (const {track, grows, timer} of film?.texts || []) {
    if (!grows) continue;
    clearInterval(timer);
    if (!track) continue;
    track.oncuechange = null;
    track.mode = 'hidden';  // a disabled one hides its lines from us as well
    for (const cue of [...track.cues || []]) track.removeCue(cue);
    track.mode = 'disabled';
    spare.push(track);
  }
}

/**
 * Safari and the Apple TV read a growing film from its start. Chrome takes it for live television
 * and skips ahead, and Firefox cannot open it, so they get it part by part.
 */
const fedByHand = Boolean(window.MediaSource) && !window.WebKitPlaybackTargetAvailabilityEvent;

/**
 * An empty answer means no. Then the film comes with a picture this screen knows, instead of a
 * black one.
 */
/**
 * More than two speakers. Apple's own player also makes the sound of a whole room for headphones
 * and small speakers. Everybody else gets the sound for two.
 */
let speakers;
function hasMany() {
  if (speakers === undefined) {
    try {
      const sound = new AudioContext();
      speakers = sound.destination.maxChannelCount;
      sound.close();
    } catch {
      speakers = 2;
    }
  }
  return speakers >= 6 || !fedByHand;
}

/**
 * The kinds of sound this screen plays by itself. The server leaves those as they are, and makes
 * anything else into FLAC, which loses nothing.
 */
function hears(plain) {
  if (plain) return {};  // something did not work here, so now the sound that every screen knows
  const video = document.createElement('video');
  const plays = kind =>
    (fedByHand ? MediaSource.isTypeSupported(`video/mp4; codecs="avc1.640028, ${kind}"`)
               : Boolean(video.canPlayType(`video/mp4; codecs="${kind}"`)));
  const shows = kind =>
    (fedByHand ? MediaSource.isTypeSupported(`video/mp4; codecs="${kind}"`)
               : kind.startsWith('av01')
         && video.canPlayType(`video/mp4; codecs="${kind}"`) === 'probably');
  const newer =
    [['av1', 'av01.0.12M.10'], ['vp9', 'vp09.00.51.08']].filter(
                                                          ([, kind]) => shows(kind)
    ).map(([name]) => name);
  return {
    around: hasMany(),
    takes: ['aac', ...['ec-3', 'ac-3', 'flac', 'alac'].filter(plays), ...newer]
  };
}

const hasHevc = video => Boolean(video.canPlayType('video/mp4; codecs="hvc1.1.6.L120.B0"'));

/**
 * To a part of the film that is not ready: it is made from there, at once. More presses right after
 * it count as one, and one is made at a time. `stuck` when there is no film to go back to.
 */
async function makeFrom(seconds, stuck = false) {
  const now = playing, {video} = now;
  now.aim = seconds;
  now.box.classList.add('waiting');
  draw();
  if (now.making) return;
  now.making = true;
  let first = performance.now() - (now.made || -1e4) > 700;
  try {
    for (let film, target; now.aim !== undefined; first = false) {
      do {
        target = now.aim;
        if (!first) await wait(350);
        if (playing !== now) return;
      } while (now.aim !== target);
      film = await send('watch', {
        key: now.key,
        screen,
        at: target,
        sound: now.film.sound,
        convert: Boolean(now.converted),
        ...hears(now.converted),
        hevc: hasHevc(video),
        few: fedByHand,
        instead: now.film.id
      });
      if (playing !== now) return void mention('watch/stop', {id: film.id});
      // the viewer is already on the way to another place
      if (now.aim !== target)
        now.film.id = film.id;
      else {
        const still = isResting(now);
        use(film, target);
        now.aim = undefined;
        begin(target, still);
      }
    }
  } catch (error) {
    if (playing !== now) return;
    now.aim = undefined;
    now.box.classList.remove('waiting');
    if (stuck) sorry(now, reason(error), () => openAgain(now, true));
    else say(error.message);
  } finally {
    now.making = false;
    now.made = performance.now();
  }
}

/** The viewer has paused it. A film that did not begin yet, or that is over, is no pause. */
const isResting = ({begun, video}) => Boolean(begun && video.paused && !video.ended);

/** From here on. A film in a pause shows its picture there, and waits. */
function begin(seconds, still = false) {
  const {video, box} = playing;
  startAt(seconds);
  if (still) return void video.addEventListener(
      'loadeddata', () => box.classList.remove('waiting'), {once: true});
  video.play().catch(() => {  // a browser may want a press first
    playing?.veil?.end();
    playing?.box.classList.remove('quiet');
  });
}

/**
 * This screen does not show the picture as it is. The Mac or the Umbrel makes one that every
 * screen shows.
 */
async function cannot(now) {
  if (playing !== now || now.card || !now.video.getAttribute('src') || now.aim !== undefined)
    return;
  const at = now.video.currentTime ? place() : now.film.at || 0, still = isResting(now);
  if (now.base) {  // that address does not work: on with the film here
    now.base = '';
    say('That screen does not hear this Mac. Same Wi-Fi?');
    use(now.film, at);
    return begin(at, still);
  }
  if (now.film.pieces && (now.lost || 0) < 5
      && !(await fetch(now.film.src, {cache: 'no-store'}).catch(() => ({}))).ok) {
    // it was put away while nobody watched, or the internet stopped for a moment
    now.lost = (now.lost || 0) + 1;
    return playing === now && makeFrom(at, true);
  }
  if (now.converted || (store.status.tv && !store.status.converts)) {
    return sorry(
      now,
      store.status.mac === false ? 'This screen cannot play this film. Emby can'
                                 : 'This film refuses to perform here',
      () => openAgain(now, true)
    );
  }
  now.converted = true;
  say('One moment. Taking it in at the waist for this screen');
  try {
    const old = now.film.id;
    const film = await send('watch', {
      key: now.key,
      screen,
      convert: true,
      at,
      few: fedByHand,
      sound: now.film.sound,
      ...(now.film.pieces ? {instead: old} : {})
    });
    if (!now.film.pieces) mention('watch/stop', {id: old});
    if (playing !== now) return;
    use(film, at);
    begin(at, still);
  } catch (error) {
    sorry(now, reason(error), () => openAgain(now, true));
  }
}

/** A film that was half watched goes on where it stopped, once that part is ready. */
function startAt(seconds) {
  const now = playing, {video, film} = now, here = Math.max(0, seconds - (film?.from || 0));
  if (film?.pieces && seconds < film.from - 1) return makeFrom(seconds);
  now.start = seconds;
  const go = () => {
    if (playing !== now || now.start !== seconds || now.film !== film) return;
    // at once, or the first picture would be one from another place
    if (!video.readyState) video.addEventListener('loadedmetadata', go, {once: true});
    else if (readyTo(now) < here) setTimeout(go, 100);
    // Safari says that it is at the beginning, and then begins somewhere else
    else if (Math.abs(video.currentTime - here) > .3 || film?.pieces && !now.fed)
      video.currentTime = Math.max(.05, here);
  };
  go();
  // Safari treats a video that is still being prepared as live, and jumps near its end once it
  // plays.
  video.addEventListener(
    'playing', () => now.start === seconds && Math.abs(video.currentTime - here) > 2 && go(),
    {once: true}
  );
}

/** What the server keeps of this film: where the viewer is, or is on the way to. */
function whereabouts() {
  const {film, video, aim, start, finished} = playing || {};
  if (!film) return null;
  const duration = film.duration || length() || 0,
        seconds = finished ? duration : aim ?? (video.currentTime ? place() : start);
  return seconds ? {key: film.key, seconds, duration} : null;
}

function remember() {
  const here = whereabouts(), film = playing?.film;
  if (!here) return;
  send('watch/where', here)
    // the tune may have been found meanwhile
    .then(found => found?.skip && (film.skip = found.skip))
    .catch(() => {});
}

/** The next episode of the same show, or nothing. */
function after(film) {
  const now = store.files.find(file => file.key === film.key);
  if (!now?.episode) return null;
  return store.files
           .filter(
             file => canPlay(file) && file.kind === 'tv' && file.title === now.title && !file.extra
               && !file.worse
               && (file.season > now.season
                   || (file.season === now.season && file.episode > now.episode))
           )
           .sort((a, b) => a.season - b.season || a.episode - b.episode)[0]
    || null;
}

const episodesOf = film => {
  const now = store.files.find(file => file.key === film.key);
  return now?.episode ? store.files.filter(file => canPlay(file) && file.kind === 'tv'
      && file.title === now.title && !file.extra && !file.worse)
      .sort((a, b) => a.season - b.season || a.episode - b.episode) : [];
};

/**
 * Every episode, without leaving the film. The one that plays is in the middle, and a green
 * tick says what was seen.
 */
async function drawChapters() {
  const now = playing, {menu, film} = now, list = episodesOf(film);
  const fillIn = (names, places, seen) => {
    let season;
    menu.replaceChildren(...list.flatMap(file => {
      const name = names[`${file.season}.${file.episode}`]?.name, [at, all] = places[file.key]
          || [];
      const line = item(file.key === film.key,
          `${file.episode}. ${name || 'Episode ' + file.episode}`, file.key === film.key
          ? 'You are here' : at ? `${Math.max(1, Math.round((all - at) / 60))} min left`
          : '', () => {
        toggleMenu('');
        if (file.key !== film.key) swap(playAddress(file, true));
      });
      const watched = seen.includes(file.key), tick = line.querySelector('.tick');
      tick.classList.toggle('watched', watched);
      tick.replaceChildren(...(watched ? [icon('check')] : []));
      const heads = file.season === season ? []
          : [make('h3', '', file.season ? `Season ${file.season}` : 'Specials')];
      season = file.season;
      return [...heads, line];
    }));
    const here = menu.querySelector('.on');
    if (here) menu.scrollTop = here.offsetTop - menu.clientHeight / 2;
  };
  fillIn({}, {}, []);
  const [{episodes = {}}, {places = {}, seen = []}] =
    await Promise.all([about(list[0].key).catch(() => ({})), send('shelf').catch(() => ({}))]);
  if (playing === now && now.menuName === 'chapters')
    fillIn(episodes, places, seen), beside(knobOf('chapters'));
}

/**
 * True when the file stops long before the film does. That is not the end: the place is kept, and
 * nothing else begins.
 */
const brokeOff = () => playing.film.torn
  || (playing.film.duration || 0) - place() > Math.max(30, playing.film.duration * .03);

function tornOff() {
  say('The rest of this film never made it here', button('', 'Leave', leave));
  clearTimeout(playing.saying);  // it stays: nothing else will happen here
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
  now.offer = make('div', 'player-next', cover('mini', now.next.title, [now.next], now.next),
      make('div', 'grow', make('b', '', 'Just when you thought you were out'), count),
    no, button('main', 'Play now', () => goOn(now.next)));
  now.box.append(now.offer);
  now.timers.push(setInterval(() => {
    const rest = Math.max(0, Math.ceil(length() - place()));
    count.textContent = `Season ${now.next.season}, Episode ${now.next.episode}, in ${rest} s`;
    now.offer.hidden = rest > 32;  // the viewer went back
  }, 250));
}

// ---------- the words under the picture ----------
/**
 * Subtitles start by themselves only in a language the user asked for, and not when the sound is
 * in it already.
 */
const wanted = (language, film) => Boolean(language)
  && (store.status.subtitles?.languages || []).includes(language)
  && !film.audio.some(sound => sound.index === film.sound && languageName(language) === sound.name);

function addTrack(text, on = false) {
  if (text.grows) return grow(text, on);
  const element = make('track'), from = playing.film.from || 0;
  Object.assign(element, {
    kind: 'subtitles',
    src: `watch/${playing.film.id}/${text.file}`,
    srclang: text.language || 'und',
    label: text.name
  });
  playing.video.append(element);
  const {track} = element;
  text.track = track;
  track.mode = 'disabled';
  element.onload = () => {
    for (const cue of [...track.cues || []]) {  // a film in pieces has a clock that begins later
      cue.was ||= [cue.startTime, cue.endTime];
      cue.startTime = Math.max(0, cue.was[0] - from);
      cue.endTime = Math.max(.01, cue.was[1] - from);
    }
    showWords();
  };
  track.oncuechange = showWords;
  if (on) showTrack(text);
}

/**
 * Words inside a film in pieces arrive with the picture, a few minutes ahead. They have the clock
 * of the whole film.
 */
function grow(text, on) {
  if (text.painted) return drawn(text, on);
  const now = playing, {film, video} = now;
  const language = text.language || 'und',
        old = now.spare.findIndex(each => each.label === text.name && each.language === language);
  const track = text.track =
    old < 0 ? video.addTextTrack('subtitles', text.name, language) : now.spare.splice(old, 1)[0];
  track.mode = 'disabled';
  track.oncuechange = showWords;
  let have = 0, last = '', until = 0, asked = 0;
  const look = async () => {
    if (playing !== now || now.film !== film) return;
    if (now.shown !== text || (until > video.currentTime + 30 && Date.now() - asked < 5000)) return;
    asked = Date.now();
    const words = await fetch(`watch/${film.id}/${text.file}`, {cache: 'no-store'})
        .then(answer => (answer.ok ? answer.text() : '')).catch(() => '');
    const found = [...words.matchAll(A_LINE)];
    // the last one may still be half written
    const sure = words === last ? found.length : found.length - 1;
    last = words;
    const time = (hours, minutes, seconds) =>
        Math.max(0, (hours || 0) * 3600 + minutes * 60 + Number(seconds) - (film.from || 0));
    for (; have < sure; have++) {
      const [, a, b, c, d, e, f, line] = found[have];
      track.addCue(new VTTCue(time(a, b, c), until = Math.max(.01, time(d, e, f)), line.trim()));
    }
    showWords();
  };
  text.look = look;
  text.timer = setInterval(look, 1000);
  if (on) showTrack(text);
}

/**
 * Words that are pictures: from a Blu-ray, a DVD or television. They arrive in the same way, and
 * lie where the disc wants them.
 */
function drawn(text, on) {
  const now = playing, {film} = now, painted = text.painted = new Painted();
  let have = 0, asking = false, asked = 0;
  text.look = async () => {
    if (asking || playing !== now || now.film !== film || now.shown !== text) return;
    asking = true;
    asked = Date.now();
    for (let more = true; more;) {
      const data = await fetch(`watch/${film.id}/${text.file.replace('.', `@${have}.`)}`,
          {cache: 'no-store'}).then(answer => (answer.ok ? answer.arrayBuffer() : null))
          .catch(() => null);
      more = data?.byteLength > 3_000_000;
      if (data?.byteLength) have += data.byteLength, painted.feed(new Uint8Array(data));
    }
    asking = false;
    showWords();
  };
  text.timer = setInterval(() => {
    if (now.shown !== text || playing !== now || now.film !== film) return;
    if (Date.now() - asked > (painted.until > place() + 60 ? 8000 : 1500)) text.look();
    showPainted();
  }, 100);
  if (on) showTrack(text);
}

function showPainted() {
  const {video, words, shown} = playing, event = shown.painted.at(place());
  if (!event || !video.videoWidth) return words.replaceChildren();
  let canvas = words.querySelector('canvas');
  if (!canvas) words.replaceChildren(canvas = make('canvas'));
  if (canvas.event !== event) Object.assign(canvas, {event, spot: paint(canvas, event)});
  const wide = video.clientWidth, high = video.clientHeight,
        scale = Math.min(wide / video.videoWidth, high / video.videoHeight);
  // a DVD has dots that are not square
  const across = video.videoWidth * scale, x = across / event.width,
        y = event.whole ? x : video.videoHeight * scale / event.height;
  const {left, top, width, height} = canvas.spot,
                           up =
                             Math.min((high - event.height * y) / 2 + top * y, high - height * y);
  Object.assign(canvas.style, {
    left: `${(wide - across) / 2 + left * x}px`,
    top: `${Math.max(0, up)}px`,
    width: `${width * x}px`,
    height: `${height * y}px`
  });
}

function showTrack(text) {
  const {film} = playing;
  playing.shown = text;
  for (const each of film.texts)
    if (each.track) each.track.mode = each === text ? 'hidden' : 'disabled';
  text?.look?.();
  showWords();
}

/** The page writes the words itself. Where the video leaves the page, the screen there does it. */
function showWords() {
  if (!playing) return;
  const {video, words, shown} = playing;
  words.classList.toggle('painted', Boolean(shown?.painted));
  if (shown?.painted) return showPainted();
  const away = video.webkitDisplayingFullscreen || document.pictureInPictureElement === video
    || video.webkitPresentationMode === 'picture-in-picture'
    || video.webkitCurrentPlaybackTargetIsWireless;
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
  const {menu, texts, where, chapters, streams, rest} = playing;
  playing.menuName = playing.menuName === name ? '' : name;
  menu.hidden = !playing.menuName;
  texts.classList.toggle('on', playing.menuName === 'texts');
  where.classList.toggle('on', playing.menuName === 'where');
  chapters.classList.toggle('on', playing.menuName === 'chapters');
  streams?.classList.toggle('on', playing.menuName === 'streams');
  rest.classList.toggle('on', ['rest', 'where', 'chapters'].includes(playing.menuName));
  menu.classList.toggle('wide', playing.menuName === 'chapters');
  playing.more = false;
  if (playing.menuName === 'texts') drawTexts();
  if (playing.menuName === 'rest') drawRest();
  if (playing.menuName === 'where') drawWhere();
  if (playing.menuName === 'chapters') drawChapters();
  if (playing.menuName === 'streams') drawStreams();
  playing.words.style.left = playing.words.style.right = '';
  if (playing.menuName) beside(knobOf(playing.menuName));
  playing.wake();
}

/** The button that a menu belongs to. */
const knobOf = name =>
  (!store.status.tv && ['where', 'chapters'].includes(name) ? playing.rest : playing[name]);

function drawRest() {
  const {menu, chapters, where, small} = playing;
  menu.replaceChildren(...[[chapters, 'Pick an episode', () => toggleMenu('chapters')],
      [where, 'Watch on…', () => toggleMenu('where')],
      [small, 'Small window', () => (toggleMenu(''), toggleSmall())]]
    .filter(([knob]) => !knob.hidden).map(([, name, press]) => {
      const line = button('item', make('span', 'grow', name), press);
      line.setAttribute('role', 'menuitem');
      return line;
    }));
}

/** The menu opens right above the button that was pressed, and never outside the window. */
function beside(knob) {
  const {menu, bar, box, words} = playing;
  if (!knob) return void (menu.style.left = menu.style.bottom = '');
  const all = box.getBoundingClientRect(), at = knob.getBoundingClientRect(),
        half = menu.offsetWidth / 2 + 16;
  const middle = at.left + at.width / 2 - all.left;
  menu.style.left = `${Math.max(half, Math.min(all.width - half, middle))}px`;
  menu.style.bottom = `${all.bottom - bar.getBoundingClientRect().top + 8}px`;
  // the subtitles stay low and make room beside the menu
  const room = parseFloat(menu.style.left) - menu.offsetWidth / 2 - 16;
  if (room > 360) Object.assign(words.style, {left: '16px', right: `${all.width - room}px`});
}

function item(on, words, detail, press) {
  const line =
    button('item' + (on ? ' on' : ''), make('span', 'tick', on ? icon('check') : ''), press);
  line.append(make('span', 'grow', words), ...(detail ? [make('span', 'detail', detail)] : []));
  line.setAttribute('role', 'menuitemradio');
  line.setAttribute('aria-checked', on);
  return line;
}

function drawTexts() {
  const {film, menu, shown} = playing;
  if (playing.more) return drawLanguages();
  const pick = text => {
    const words = text ? `${text.language || 'on'}/${text.role || ''}` : 'off';
    keep('words', words);
    mention('watch/choice', {key: film.key, words});
    showTrack(text);
    if (store.status.tv) drawTexts();
    else toggleMenu('');  // chosen is done: one press opens, one press chooses
  };
  const choices = [
    make('h3', '', 'Subtitles'), item(!shown, 'Off', '', () => pick(null)),
    ...film.texts.map(text => item(text === shown, text.name, text.detail, () => pick(text))),
    ...(
      store.status.subtitles?.fetch
        ? [item(false, 'Another language…', '', () => ((playing.more = true), drawTexts()))]
        : []
    )
  ];
  const sounds = film.audio.length > 1
      ? [make('h3', '', 'Sound'), ...film.audio.map(sound =>
      item(sound.index === film.sound, sound.name, sound.detail, () => changeSound(sound)))] : [];
  if (film.audio.length && store.status.converts)
    sounds.push(
      ...(sounds.length ? [] : [make('h3', '', 'Sound')]),
      item(Boolean(film.choice?.clear), 'Speak up, darling', '', speakUp)
    );
  // with a mouse, what is chosen most often stands closest to the button
  menu.replaceChildren(...(
    sounds.length ? (store.status.tv ? [...choices, make('hr'), ...sounds]
                                     : [...sounds, make('hr'), ...choices])
                  : choices
  ));
}

function drawLanguages() {
  const {film, menu} = playing;
  const have = new Set(film.texts.map(text => text.language));
  const said = make('p', 'detail', 'From Open Subtitles');
  const list = (store.status.subtitles.all || []).filter(code => !have.has(code))
      .sort((a, b) => languageName(a).localeCompare(languageName(b)))
    .map(code => item(false, languageName(code), '', async () => {
      said.textContent = `Asking around for ${languageName(code)}…`;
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
  menu.replaceChildren(
    make('h3', '', 'Another language'), said, make('div', 'scroll', ...list), make('hr'),
    item(false, 'Back', '', () => ((playing.more = false), drawTexts()))
  );
}

/** Another sound track means another copy of the film, from the same moment. */
function changeSound({index: sound, name, detail}) {
  return otherSound(sound, {sound: `${name}|${detail || ''}`}, 'Turning the record over');
}

/** Voices forward, explosions softer, or everything as it was. The server mixes it. */
function speakUp() {
  const clear = !playing.film.choice?.clear;
  return otherSound(
    playing.film.sound, {clear}, clear ? 'Shushing the explosions' : 'Letting them shout again'
  );
}

async function otherSound(sound, chosen, words) {
  const now = playing;
  const at = place(), old = now.film.id, {pieces} = now.film;
  toggleMenu('');
  say(words);
  try {
    // the whole show remembers it, on every screen
    await send('watch/choice', {key: now.key, ...chosen});
    const film = await send('watch', {
      key: now.key,
      sound,
      at,
      ...hears(now.converted),
      hevc: hasHevc(now.video),
      convert: Boolean(now.converted),
      few: fedByHand,
      ...(pieces ? {instead: old} : {})
    });
    if (!pieces) mention('watch/stop', {id: old});
    if (playing !== now) return;
    const still = isResting(now);
    use(film, at);
    begin(at, still);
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
  menu.replaceChildren(make('h3', '', 'Watch on'),
      item(!away, tv || isWeb() ? 'This screen' : 'This Mac', '',
      () => (away ? airPlay() : toggleMenu(''))),
    ...(app || now.air ? [item(away, 'AirPlay', airplay.join(', ') || 'Apple TV', airPlay)] : []),
    ...screens.map(each => item(false, each.name, 'Chromecast', () => castTo(each))),
    ...(!cast || screens.length ? [] : blocked
        ? [item(false, 'Chromecast', app ? 'Not allowed yet. Open settings' : 'Not allowed yet',
        () => {
      app?.postMessage({settings: 'network'});
      now.screens = null;  // the next look may find one
      toggleMenu('');
    })] : [item(false, 'Chromecast', looking ? 'Looking…' : 'Nobody home. Knock again',
        () => looking || again())]),
    ...(tv || isWeb() ? []
        : [make('hr'), ...(share.on && now.code
        ? [make('h3', '', 'Phone, tablet or TV'), shareCard()]
      : [item(false, 'Phone or tablet', 'Show code', async () => {
        now.code = true;
        if (!share.on) await send('share', {on: true}).catch(error => say(error.message));
        if (playing === now) drawWhere();
      })])]));
}

/**
 * The Apple TV fetches the film itself, so it first gets an address that exists at home. Then
 * macOS asks which screen.
 */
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
    if (!still) playOn(video);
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
    await send(
      'cast', {device: id, ...(live ? {channel: live.channel} : {key, at, text: shown?.file || ''})}
    );
    if (film) remember();
    leave();
  } catch (error) {
    say(error.message || `${name} does not pick up`);
    playOn(video);
  }
}

// ---------- a live channel ----------
/** Firefox and some old TVs cannot show a stream at all. */
export const noStreams = video => !video.canPlayType('application/vnd.apple.mpegurl');

export async function showLive(channel) {
  const now = build('');
  const {box} = now, veil = now.veil = curtainIfSlow(box), retry = () => {
    closePlayer();
    showLive(channel);
  };
  box.classList.add('is-live');
  try {
    const live = await send('live/watch', {id: channel});
    if (playing !== now) return void (live.id && mention('live/stop', {id: live.id}));
    call(now, live.name);
    const four = () => (swapped = true, joinWall({id: channel, name: live.name}));
    liveKeys(now, four);
    if (live.webs?.length && !live.id) return veil?.end(), showWeb(live.webs, channel, false);
    now.live = Object.assign(live, {turn: 0, channel});
    if (noStreams(now.video))
      return sorry(now, 'This browser never learned streams. Safari and Chrome did');
    now.where.hidden = Boolean(store.status.tv) && !store.status.cast
      && !window.WebKitPlaybackTargetAvailabilityEvent;
    now.video.addEventListener('error', () => now.live && (now.live.broken = true));
    now.video.addEventListener(
      'timeupdate',
      () => now.live && now.video.currentTime > .1 && now.video.readyState > 2
        && (veil?.end(), arrived(now))
    );
    box.classList.add('waiting');
    setTimeout(() => veil?.end(), 25000);  // then it says what is wrong
    follow(now, retry);
  } catch (error) {
    veil.end();
    sorry(now, reason(error), retry);
  }
}

/**
 * YouTube and Twitch play in their own player, which does not say when it stops. So the next one
 * is a button.
 */
function showWeb(webs, channel, others, place = 0) {
  const now = playing, {box, video, bar} = now, {site} = webs[place];
  const frame = frameOf(webs[place]);
  if (now.live) mention('live/stop', {id: now.live.id});
  now.live = null;
  now.menu.hidden = true;
  now.menuName = '';
  box.classList.remove('waiting', 'quiet');
  video.pause();
  now.card?.remove();
  now.card = null;
  now.nextWeb?.remove();
  const next = (webs.length > 1 || others) && (() => {
    if (place + 1 < webs.length || !others) return showWeb(webs, channel, others,
        (place + 1) % webs.length);
    closePlayer();
    showLive(channel);
  });
  if (!frame) return sorry(now, `${site} plays only on the Mac itself`, next, 'Next stream');
  if (next) now.title.after(now.nextWeb = button('next-stream', 'Next stream', next));
  (now.frame || video).replaceWith(frame);
  now.frame = frame;
  bar.hidden = true;
  box.classList.add('web');
}

/**
 * The player of the site itself. Twitch answers only pages on the same computer. `silent` starts
 * without sound, and can be told later.
 */
export function frameOf({site, id}, silent = false) {
  if (site !== 'YouTube' && (store.status.tv || store.status.guest)
      && !['localhost', '127.0.0.1'].includes(location.hostname))
    return null;
  const youtube = `autoplay=1&rel=0${silent ? '&mute=1&enablejsapi=1' : ''}`;
  const twitch = new URLSearchParams({
    channel: id, parent: location.hostname, autoplay: 'true', ...(silent ? {muted: 'true'} : {})
  });
  const frame = make('iframe');
  Object.assign(frame, {
    allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture',
    allowFullscreen: true,
    referrerPolicy: 'strict-origin-when-cross-origin',
    title: site,
    src: site === 'YouTube' ? `https://www.youtube-nocookie.com/embed/${id}?${youtube}`
                            : `https://player.twitch.tv/?${twitch}`
  });
  return frame;
}

/**
 * The last picture stays until the next stream moves, so the screen never goes black in between.
 */
function holdPicture({video, live}) {
  if (live.held || video.readyState < 2 || !video.videoWidth) return;
  live.held =
    Object.assign(make('canvas', 'held'), {width: video.videoWidth, height: video.videoHeight});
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

/**
 * Looks at the picture once a second. Answers true when it stood still for ten seconds, once every
 * two minutes at most.
 */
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
      // one even color says nothing, and some screens show nothing else here
      const plain = points.every((point, i) => point === points[i % 4]);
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
async function follow(now, retry) {
  const isStill = watcher();
  while (playing === now) {
    let state;
    try {
      state =
        await (await fetch('api/live/state?' + new URLSearchParams({id: now.live.id}))).json();
    } catch {
      await wait(1000);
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
    if (state.gone) return sorry(now, 'This stream does not answer', retry);
    if (state.ready && (state.turn !== live.turn || live.broken)) {
      const first = !live.seen, before = live.place;
      holdPicture(now);
      Object.assign(live, state, {broken: false});
      video.src = (now.base || '') + state.src;
      // a phone may want a press first
      video.play().catch(() => playing === now && now.box.classList.remove('waiting', 'quiet'));
      isStill.again();
      if (!first && live.place !== before) {
        live.news =
          [`Switched to stream ${live.place + 1}`, button('', 'Go back', () => jump(before))];
      } else if (!first)
        live.news ||= ['Got it back. Nobody noticed'];
    } else if (!state.ready && live.turn && state.turn !== live.turn && !live.telling) {
      live.telling = true;
      say(
        state.streams > 1 && state.place !== live.place
          ? `Wiggling the antenna, stream ${state.place + 1}…`
          : 'Somebody tripped over the cable. Plugging it back in…'
      );
      setTimeout(() => (live.telling = false), 5000);
    }
    live.streams = state.streams;
    live.seen ||= video.currentTime > 1;
    // A picture that stands still counts as stopped too.
    if (isStill(video, state.streams > 1)) mention('live/jump', {id: live.id});
    drawLive();
    await wait(1000);
  }
}

const jump = place =>
  send('live/jump', {id: playing.live.id, place}).catch(error => say(error.message));

/**
 * A stream has no beginning and no end, so its controls are one row: no line, no time, and no ten
 * seconds back.
 */
function liveKeys(now, four) {
  const keys = now.bar.querySelector('.console-keys'), mid = keys.querySelector('.mid-keys'),
        side = keys.querySelector('.right-keys');
  now.catchUp = round('onward', 'Catch up', () => {
    // only after a pause: back to what is on the air now
    const {video} = now;
    now.held = false;
    video.currentTime = Math.max(0, video.seekable.end(video.seekable.length - 1) - 6);
    playOn(video);
  });
  now.video.addEventListener('pause', () => (now.held = true));
  now.catchUp.classList.add('gone');
  now.streams = round('live', 'Other streams', () => toggleMenu('streams'));
  now.streams.hidden = true;
  mid.replaceChildren(make('span', 'knob gone'), now.play, now.catchUp);
  side.prepend(now.streams, round('grid', 'Four eyes', four));
  now.bar.replaceChildren(keys);
}

/** The two buttons of a stream that are only there when they have something to do. */
function drawLive() {
  const {video, live} = playing;
  const end = video.seekable.length ? video.seekable.end(video.seekable.length - 1) : 0;
  const behind = end - video.currentTime;
  const look = [live.place, live.streams, live.webs?.length, behind > 20, playing.held].join();
  if (playing.liveLook === look) return;
  playing.liveLook = look;
  playing.catchUp.classList.toggle('gone', behind <= 20 || !playing.held);
  playing.streams.hidden = live.streams + (live.webs?.length || 0) < 2;
  if (playing.menuName === 'streams') drawStreams();
}

/** Every stream of this show, to choose one by hand. */
function drawStreams() {
  const {menu, live} = playing;
  menu.replaceChildren(
    make('h3', '', 'If this one stops, it hops by itself'),
    make(
      'div', 'scroll',
      ...live.links.map(
        (name, place) => item(
          place === live.place, `${place + 1}. ${name}`, '',
          () => (toggleMenu(''), place !== live.place && jump(place))
        )
      ),
      ...live.webs.map(
        (web, place) => item(
          false, `${live.links.length + place + 1}. ${web.site}`, '',
          () => (toggleMenu(''), showWeb(live.webs, live.channel, true, place))
        )
      )
    )
  );
}

// ---------- the phone as a remote ----------
/** What a phone presses arrives here at once, and the phone hears what plays. */
async function listen() {
  const now = playing;
  const tell = () => playing === now && (now.film || now.live) && !now.card
    && mention('remote/now', {
         title: now.film?.title || now.live.name,
         key: now.key,
         at: now.live ? now.video.currentTime : place(),
         duration: now.live ? 0 : length(),
         paused: now.video.paused,
         volume: now.video.muted ? 0 : now.video.volume,
         live: Boolean(now.live)
       });
  now.timers.push(setInterval(tell, 5000));
  ['play', 'pause', 'seeked', 'volumechange'].forEach(
    name => now.video.addEventListener(name, tell)
  );
  let last = -1;
  while (playing === now) {
    try {
      const news = await (await fetch('api/remote/wait?after=' + last)).json();
      last = news.last;
      if (playing !== now) return;
      for (const [, what, value] of news.orders) obey(what, value);
    } catch {
      await wait(3000);
    }
  }
}

function obey(what, value) {
  if (!playing) return;
  const {video} = playing;
  if (what === 'play' && !playing.card) playOn(video);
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
let swapped = false;  // the next film takes the place of this one, so it still is
addEventListener('hashchange', ({oldURL}) => {
  if (!isPlayer(location.hash)) (page = location.hash), (entered = false);
  else entered = !isPlayer(new URL(oldURL).hash) || (entered && swapped);
  swapped = false;
});
const swap = address => ((swapped = true), swapFor(address));
let going = 0;
function goBack() {                      // with a remote, Back is pressed all the time
  if (Date.now() - going < 600) return;  // Escape pressed twice goes back once, not out of the page
  going = Date.now();
  if (entered)
    history.back();
  else
    swapFor(page || '#');
}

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
  (now.film?.texts || []).forEach(({timer}) => clearInterval(timer));
  clearTimeout(now.saying);
  clearTimeout(now.noting);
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
  now.resting.forEach(each => (each.inert = false));
  setTimeout(() => now.veil?.end(), 800);  // also of a film that never began
  giveBack(now.opener);
  if (now.base) mention('cast/home', {on: false});
  if (now.film) mention('watch/stop', {id: now.film.id});
  if (now.live) mention('live/stop', {id: now.live.id});
  if (!store.status.tv && !store.status.guest) mention('remote/now', {title: ''});
}

/** The keys go back to what opened the film, or to the same thing on a page drawn anew. */
function giveBack(opener) {
  const address = opener?.getAttribute?.('href');
  if (opener !== document.body) opener?.focus?.({preventScroll: true});
  setTimeout(() => {
    if (playing || !address || document.activeElement !== document.body) return;
    document.querySelector(`#content a[href="${CSS.escape(address)}"]`)
        ?.focus({preventScroll: true});
  });
}

/**
 * A closed page cannot wait for an answer, but the machine at home should know that nobody
 * watches.
 */
const lastWord = (action, body) => fetch('api/' + action, {
  method: 'POST',
  keepalive: true,
  headers: {'X-Reelhaul': '1', 'Content-Type': 'application/json'},
  body: JSON.stringify(body)
}).catch(() => {});
addEventListener('pagehide', () => {
  if (!playing?.film) return;
  const here = whereabouts();
  if (here) lastWord('watch/where', here);
  lastWord('watch/stop', {id: playing.film.id});
});

export const isPlaying = () => Boolean(playing);

const KEYS = {
  s: jumpOver,
  ' ': toggle,
  k: toggle,
  f: toggleFull,
  m: () => setMuted(!playing.video.muted),
  ArrowLeft: () => skip(-10),
  ArrowRight: () => skip(10),
  ArrowUp: () => setVolume(playing.video.volume + .1),
  ArrowDown: () => setVolume(playing.video.volume - .1),
};

/**
 * On a TV there is no mouse: down goes to the buttons, left and right move there, up goes back to
 * the film. True if it was for that.
 */
function byRemote(event) {
  const {box} = playing, {key, target} = event;
  const knobs = [...box.querySelectorAll('button')].filter(each => each.getClientRects().length);
  const at = knobs.indexOf(target),
        menu = box.querySelector('.player-menu:not([hidden]), .player-ask');
  const media = {
    MediaPlayPause: toggle,
    MediaPlay: () => obey('play'),
    MediaPause: () => obey('pause'),
    MediaStop: leave,
    MediaRewind: () => obey('back'),
    MediaFastForward: () => obey('ahead')
  }[key];
  const top = target.closest?.('.player-top');
  let to = null;
  if (media)
    media();
  else if (key === 'Enter' && at < 0)
    toggle();
  else if (menu && /^Arrow/.test(key)) {
    const items = knobs.filter(each => menu.contains(each)), now = items.indexOf(target);
    to = items[Math.max(
      0, Math.min(items.length - 1, now + (now < 0 || /Down|Right/.test(key) ? 1 : -1))
    )];
  } else if (at >= 0 && /Left|Right/.test(key)) {
    const same = knobs.filter(each => each.closest(top ? '.player-top' : '.player-bar'));
    to = same[same.indexOf(target) + (key === 'ArrowRight' ? 1 : -1)];
  } else if (at >= 0 && (top ? key === 'ArrowDown' : key === 'ArrowUp'))
    target.blur();
  else if (/Up|Down/.test(key))
    to = at >= 0 ? null : knobs.includes(playing.play) ? playing.play : knobs[0];
  else
    return false;
  to?.focus();
  event.preventDefault();
  playing?.wake();
  return true;
}

/** Escape in the full screen closes the film too. The button and F only make it smaller. */
let filled = null;  // what filled the screen. The next film is not closed by the end of this one
for (const name of ['fullscreenchange', 'webkitfullscreenchange'])
  document.addEventListener(name, () => {
  const last = filled;
  filled = fullNow();
  if (!playing || store.status.tv || filled || last !== playing.box) return;
  if (!playing.staysOpen) leave();
  if (playing) playing.staysOpen = false;
});

addEventListener('keydown', event => {
  if (!playing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'Escape') {
    if (event.repeat || fullNow()) return;  // the browser leaves the full screen by itself
    if (playing.menuName) toggleMenu('');
    else if (wide) leaveFull();
    else leave();
    return;
  }
  if (store.status.tv && byRemote(event) || playing.card) return;
  const press = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!press || (event.key === ' ' && event.target.closest?.('button'))
      || event.target.matches?.('textarea, input:not([type=range])')) return;
  event.preventDefault();
  press();
  playing?.wake();
});
