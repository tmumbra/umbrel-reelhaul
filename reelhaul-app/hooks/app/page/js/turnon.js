// The one question before Reelhaul downloads to this server for the first time.
import {send} from './api.js';
import {button, byId, make} from './dom.js';
import {ask, attempt} from './notice.js';
import {store} from './store.js';

/** Downloading to the server is off until the user turns it on once. */
export function turnOn() {
  return new Promise(answer => {
    let on = false;
    const yes = button('main', 'Turn on', async () => {
      on = await attempt(() => send('home', {on: true}));
      byId('dialog').close();
    });
    const vpn = store.status.home.vpn ? 'Your IP address stays hidden.' : 'You have no VPN, so your IP address is visible to others.';
    ask('Turn on local downloads?', make('p', 'dim', `Reelhaul downloads directly to this server. ${vpn}`),
      make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), yes)).addEventListener('close', () => answer(on), {once: true});
  });
}
