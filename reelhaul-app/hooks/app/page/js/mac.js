// Talks to the small Mac app, when the page is shown inside it.

const app = window.webkit?.messageHandlers?.reelhaul;
const told = new Set(JSON.parse(localStorage.getItem('told') || '[]'));

/** Every title that is ready or stopped becomes one Mac notification. Reelhaul on this same Mac already does that itself. */
export function tellMac({jobs, home, notify, mac}) {
  if (!app) return;
  const news = [...jobs.map(job => [job.id, job.title, job.state, job.error || job.note]), ...home.items.map(item => [item.id, item.name, item.state, item.error])]
    .filter(([, , state]) => state === 'done' || state === 'error').map(([id, title, state, problem]) => [id + state, title, problem || 'Ready']);
  const fresh = news.filter(([id]) => !told.has(id));
  if (notify && !mac) fresh.slice(0, 5).forEach(([, title, text]) => app.postMessage({title, text}));
  if (!fresh.length) return;
  fresh.forEach(([id]) => told.add(id));
  localStorage.setItem('told', JSON.stringify([...told].slice(-200)));
}
