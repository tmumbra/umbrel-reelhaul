// The player: a film fills the window. Apple's own controls play it; one menu chooses subtitles, sound and the screen.
// Esc closes it.
import {send} from './api.js';
import {icon} from './art.js';
import {button, make} from './dom.js';
import {store} from './store.js';

let playing = null;  // {key, video, timer}

export const canPlay = file => Boolean(store.status?.player) && file.source === 'Local' && file.videos > 0;

export const playAddress = file => '#play/' + encodeURIComponent(file.key);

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

export async function showPlayer(key) {
  closePlayer(false);
  const video = make('video');
  Object.assign(video, {controls: true, autoplay: true, playsInline: true, preload: 'auto'});
  video.setAttribute('x-webkit-airplay', 'allow');
  const name = make('b', 'grow', 'Opening…');
  const choose = button('close', icon('captions'), () => toggleMenu());
  choose.append(make('span', '', 'Off'));
  choose.setAttribute('aria-haspopup', 'true');
  choose.hidden = true;
  const top = make('div', 'player-top', name, choose);
  if (matchMedia('(pointer: coarse)').matches) top.prepend(button('close', 'Done', leave));  // no Esc key on a tablet
  const menu = make('div', 'player-menu');
  menu.hidden = true;
  const box = make('div', '', top, video, menu);
  box.id = 'player';
  document.body.append(box);
  document.body.classList.add('watching');
  playing = {key, video, timer: 0, air: false, menu, choose};
  if (window.WebKitPlaybackTargetAvailabilityEvent) {
    video.addEventListener('webkitplaybacktargetavailabilitychanged', event => {
      playing.air = event.availability === 'available';
      drawMenu();
    });
  }
  quietBars(box, video);
  try {
    const film = await send('watch', {key});
    if (playing?.video !== video) return;  // the viewer left before it opened
    name.textContent = film.title;
    document.title = film.title;
    playing.film = film;
    film.texts.forEach((text, place) => addTrack(text, place === 0 && wanted(text.language, film)));
    video.src = `watch/${film.id}/index.m3u8`;
    startAt(video, film.at || 0);  // a video that is still being prepared would else begin near its end
    playing.timer = setInterval(() => remember(film), 15000);
    video.addEventListener('pause', () => remember(playing?.film || film));
    video.addEventListener('ended', () => next(playing?.film || film));
    video.textTracks.addEventListener('change', drawMenu);
    choose.hidden = false;
    drawMenu();
  } catch (error) {
    name.textContent = error.message;
  }
}

function addTrack(text, on = false) {
  const track = make('track');
  Object.assign(track, {kind: 'subtitles', src: `watch/${playing.film.id}/${text.file}`, srclang: text.language || 'und', label: text.name});
  track.default = on;
  playing.video.append(track);
  if (on) track.track.mode = 'showing';
}

/** The bars fade away while the film plays, and come back when the pointer moves. */
function quietBars(box, video) {
  let timer = 0;
  const wake = () => {
    box.classList.remove('quiet');
    clearTimeout(timer);
    timer = setTimeout(() => !video.paused && playing?.menu.hidden && box.classList.add('quiet'), 2500);
  };
  ['pointermove', 'pointerdown', 'keydown'].forEach(name => box.addEventListener(name, wake));
  video.addEventListener('play', wake);
  video.addEventListener('pause', () => box.classList.remove('quiet'));
}

function toggleMenu(open = playing.menu.hidden) {
  playing.menu.hidden = !open;
  playing.video.controls = !open;  // Safari's own controls would show through the menu
  playing.choose.classList.toggle('on', open);
  if (open) {
    playing.more = false;
    drawMenu();
  }
}

/** One menu: subtitles, sound, and where to watch. */
function drawMenu() {
  if (!playing?.film) return;
  const {film, video, menu, choose} = playing;
  const tracks = [...video.textTracks];
  const shown = tracks.find(track => track.mode === 'showing');
  choose.lastChild.textContent = shown ? shown.label : 'Subtitles';
  if (menu.hidden) return;
  const item = (on, words, detail, press) => {
    const line = button('item' + (on ? ' on' : ''), make('span', 'tick', on ? icon('check') : ''), press);
    line.append(make('span', 'grow', words), ...(detail ? [make('span', 'detail', detail)] : []));
    line.setAttribute('role', 'menuitemradio');
    line.setAttribute('aria-checked', on);
    return line;
  };
  const show = track => {
    for (const each of tracks) each.mode = each === track ? 'showing' : 'disabled';
    drawMenu();
  };
  const subtitles = store.status.subtitles || {};
  if (playing.more) {
    const have = new Set(film.texts.map(text => text.language));
    const said = make('p', 'detail', 'Open Subtitles');
    const list = (subtitles.all || []).filter(code => !have.has(code)).sort((a, b) => languageName(a).localeCompare(languageName(b)))
      .map(code => item(false, languageName(code), '', async () => {
        said.textContent = `Looking for ${languageName(code)}…`;
        try {
          const texts = await send('watch/subtitles', {key: film.key, language: code});
          if (playing?.film !== film) return;
          const fresh = texts.filter(text => !film.texts.some(old => old.file === text.file));
          film.texts = texts;
          fresh.forEach(text => addTrack(text, text.language === code));
          playing.more = false;
          drawMenu();
        } catch (error) {
          said.textContent = error.message;
        }
      }));
    menu.replaceChildren(make('h3', '', 'Another language'), said, make('div', 'scroll', ...list),
      make('hr'), item(false, 'Back to the menu', '', () => ((playing.more = false), drawMenu())));
    return;
  }
  const where = text => (text?.where === 'inside' ? 'inside the film' : 'beside the film');
  menu.replaceChildren(make('h3', '', 'Subtitles'), item(!shown, 'Off', '', () => show(null)),
    ...tracks.map((track, i) => item(track === shown, track.label, where(film.texts[i]), () => show(track))),
    item(false, 'Another language…', 'Open Subtitles', subtitles.fetch ? () => ((playing.more = true), drawMenu())
      : event => event.currentTarget.nextElementSibling?.matches('.say') || event.currentTarget.after(make('p', 'say',
        store.status.tv ? 'Connect Open Subtitles in Settings on the Mac first.' : 'Connect Open Subtitles in Settings first. It is free.'))),
    ...(film.audio.length > 1 ? [make('hr'), make('h3', '', 'Sound'),
      ...film.audio.map(sound => item(sound.index === film.sound, sound.name, sound.detail, () => changeSound(sound.index)))] : []),
    make('hr'), make('h3', '', 'Watch on'), item(true, store.status.tv ? 'This screen' : 'This Mac', '', () => toggleMenu(false)),
    ...(playing.air ? [item(false, 'Apple TV', 'AirPlay', () => (toggleMenu(false), video.webkitShowPlaybackTargetPicker()))] : []),
    ...(store.status.tv || !store.status.share?.ready ? [] : [item(false, 'TV, iPad or phone', 'reelhaul.local', shareThis)]));
}

/** Another sound track means another copy of the film, from the same moment. */
async function changeSound(sound) {
  const {film, video} = playing;
  const at = video.currentTime;
  toggleMenu(false);
  try {
    const again = await send('watch', {key: film.key, sound});
    if (playing?.film !== film) return;
    const showing = [...video.textTracks].findIndex(track => track.mode === 'showing');
    video.querySelectorAll('track').forEach(track => track.remove());
    playing.film = Object.assign(again, {at});
    again.texts.forEach((text, place) => addTrack(text, place === showing));
    video.src = `watch/${again.id}/index.m3u8`;
    startAt(video, at);
    video.play().catch(() => {});
    drawMenu();
  } catch (error) {
    playing.choose.lastChild.textContent = error.message;
  }
}

/** The same film on a TV, tablet or phone at home: sharing goes on, and the film waits there. */
async function shareThis() {
  const {share} = store.status;
  playing.video.pause();
  if (!share.on) await send('share', {on: true}).catch(() => {});
  const port = store.status.share.port || share.port;
  playing.menu.replaceChildren(make('h3', '', 'Watch on'), make('p', 'say',
    `Open reelhaul.local${port && port !== 80 ? ':' + port : ''} on the TV, iPad or phone. The film is there, and remembers where you stopped.`));
}

/** Subtitles start by themselves only in a language the user asked for, and not when the sound is in it already. */
const wanted = (language, film) => Boolean(language) && (store.status.subtitles?.languages || []).includes(language)
  && !film.audio.some(sound => sound.index === film.sound && languageName(language) === sound.name);

/** A film that was half watched goes on where it stopped, once that part is ready. */
function startAt(video, seconds) {
  let waiting = false;
  const go = () => {
    const ready = video.seekable.length ? video.seekable.end(video.seekable.length - 1) : 0;
    if (ready >= seconds) video.currentTime = seconds;
    else if (!waiting && playing?.video === video) {
      waiting = true;
      setTimeout(() => {
        waiting = false;
        go();
      }, 500);
    }
  };
  video.addEventListener('loadedmetadata', go, {once: true});
  // Safari treats a video that is still being prepared as live, and jumps near its end once it plays.
  video.addEventListener('playing', () => Math.abs(video.currentTime - seconds) > 2 && go(), {once: true});
}

function remember(film) {
  const video = playing?.video;
  if (!video || !video.currentTime) return;
  send('watch/where', {key: film.key, seconds: video.currentTime, duration: film.duration || video.duration || 0}).catch(() => {});
}

/** After an episode, the next one of the same show. */
function next(film) {
  remember(film);
  const now = store.files.find(file => file.key === film.key);
  if (!now?.episode) return leave();
  const after = store.files.filter(file => canPlay(file) && file.title === now.title && !file.extra
    && (file.season > now.season || (file.season === now.season && file.episode > now.episode)))
    .sort((a, b) => a.season - b.season || a.episode - b.episode)[0];
  if (after) location.replace(playAddress(after));
  else leave();
}

function leave() {
  history.length > 1 ? history.back() : (location.hash = '#overview');
}

/** Called when the viewer goes elsewhere. */
export function closePlayer(stop = true) {
  if (!playing) return;
  if (playing.film) remember(playing.film);
  clearInterval(playing.timer);
  playing.video.pause();
  playing.video.removeAttribute('src');
  playing.video.load();
  document.getElementById('player')?.remove();
  document.body.classList.remove('watching');
  playing = null;
  if (stop) send('watch/stop').catch(() => {});
}

export const isPlaying = () => Boolean(playing);

addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !playing || document.fullscreenElement || document.webkitFullscreenElement) return;
  if (!playing.menu.hidden) toggleMenu(false);
  else leave();
});
addEventListener('pointerdown', event => {
  if (playing && !playing.menu.hidden && !event.target.closest('.player-menu, .player-top')) toggleMenu(false);
});
