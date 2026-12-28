// Talks to the app on the Umbrel or the Mac.

let showStatus = () => {};

/** Every action answers with the new status, which is passed to this function. */
export function onStatus(listener) { showStatus = listener; }

export const SIGN_IN = 'Your Umbrel wants you to sign in again. Reload this page';

async function request(path, options) {
  let response, data;
  try {
    // Reelhaul itself never sends you elsewhere. An Umbrel that wants a password does
    response = await fetch(path, {...options, redirect: 'manual'});
  } catch {
    throw new Error('Reelhaul does not answer. Try again in a moment');
  }
  if (response.type === 'opaqueredirect') throw new Error(SIGN_IN);
  try {
    data = await response.json();
  } catch {
    throw new Error('That did not work. Try again in a moment. Even computers need a breather');
  }
  if (!response.ok)
    throw new Error(
      data.error || 'That did not work. Try again in a moment. Even computers need a breather'
    );
  return data;
}

/** A server that says nothing for this long is asleep. */
const soon = seconds => ({signal: AbortSignal.timeout?.(seconds * 1000)});

export const getFiles = () => request('api/files', soon(60));

export async function getStatus() { await showStatus(await request('api/status', soon(20))); }

export async function send(action, body = {}) {
  const headers = {'Content-Type': 'application/json', 'X-Reelhaul': '1'};
  const {result, ...status} =
    await request('api/' + action, {method: 'POST', headers, body: JSON.stringify(body)});
  // The action worked. If drawing the result fails, the next status check draws it again. To
  // another screen the server answers with the result alone, and that is no news about anything
  // else.
  if ('version' in status) await Promise.resolve(showStatus(status)).catch(console.error);
  return result;
}

/**
 * Says something that nobody waits for. When Reelhaul does not hear it, nothing is lost: it is said
 * again the next time, or it ends by itself.
 */
export const mention = (path, body) => send(path, body).catch(() => {});
