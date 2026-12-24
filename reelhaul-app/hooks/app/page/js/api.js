// Talks to the app on the Umbrel or the Mac.

let showStatus = () => {};

/** Every action answers with the new status, which is passed to this function. */
export function onStatus(listener) {
  showStatus = listener;
}

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'That did not work. Try again in a moment. Even computers need a breather');
  return data;
}

export const getFiles = () => request('api/files');

export async function getStatus() {
  await showStatus(await request('api/status'));
}

export async function send(action, body = {}) {
  const headers = {'Content-Type': 'application/json', 'X-Reelhaul': '1'};
  const {result, ...status} = await request('api/' + action, {method: 'POST', headers, body: JSON.stringify(body)});
  // The action worked. If drawing the result fails, the next status check draws it again.
  // To another screen the server answers with the result alone, and that is no news about anything else.
  if ('version' in status) await Promise.resolve(showStatus(status)).catch(console.error);
  return result;
}
