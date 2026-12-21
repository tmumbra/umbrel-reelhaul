// The player: a film fills the window. Apple's own controls play it, with subtitles, picture in picture and AirPlay.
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

export async function showPlayer(key) {
  closePlayer(false);
  const video = make('video');
  Object.assign(video, {controls: true, autoplay: true, playsInline: true, preload: 'auto'});
  video.setAttribute('x-webkit-airplay', 'allow');
  const name = make('b', '', 'Opening…');
  const close = button('close', icon('back'), leave);
  close.append('Back');
  const top = make('div', 'player-top', close, name);
  if (window.WebKitPlaybackTargetAvailabilityEvent) {
    const air = button('close air', icon('airplay'), () => video.webkitShowPlaybackTargetPicker());
    air.setAttribute('aria-label', 'AirPlay');
    air.hidden = true;
    video.addEventListener('webkitplaybacktargetavailabilitychanged', event => (air.hidden = event.availability !== 'available'));
    top.append(air);
  }
  const box = make('div', '', top, video);
  box.id = 'player';
  document.body.append(box);
  document.body.classList.add('watching');
  playing = {key, video, timer: 0};
  try {
    const film = await send('watch', {key});
    if (playing?.video !== video) return;  // the viewer left before it opened
    name.textContent = film.title;
    document.title = film.title;
    for (const [place, text] of film.texts.entries()) {
      const track = make('track');
      Object.assign(track, {kind: 'subtitles', src: `watch/${film.id}/${text.file}`, srclang: text.language || 'und', label: text.name});
      track.default = place === 0 && wanted(text.language, film);
      video.append(track);
    }
    video.src = `watch/${film.id}/index.m3u8`;
    startAt(video, film.at || 0);  // a video that is still being prepared would else begin near its end
    playing.timer = setInterval(() => remember(film), 15000);
    video.addEventListener('pause', () => remember(film));
    video.addEventListener('ended', () => next(film));
    playing.film = film;
  } catch (error) {
    name.textContent = error.message;
  }
}

/** Subtitles start by themselves only in a language the user asked for. */
const wanted = (language, film) => Boolean(language) && (store.status.subtitles?.languages || []).includes(language) && !film.audio?.includes(language);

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
  if (event.key === 'Escape' && playing && !document.fullscreenElement && !document.webkitFullscreenElement) leave();
});
