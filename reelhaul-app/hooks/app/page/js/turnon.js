// The one question before Reelhaul downloads to this server for the first time.
import {send} from './api.js';
import {button, byId, make} from './dom.js';
import {ask, attempt} from './notice.js';
import {here, store} from './store.js';

/** Downloading to the server is off until the user turns it on once. */
export function turnOn() {
  return new Promise(answer => {
    let on = false;
    const yes = button('main', 'Turn on', async () => {
      on = await attempt(() => send('home', {on: true}));
      byId('dialog').close();
    });
    const vpn = store.status.mac
      ? 'Others can see your address on the internet, unless this Mac uses a VPN. Curtains help'
        : store.status.home.vpn ? 'Your address stays hidden. Curtains closed'
        : 'You have no VPN, so others can see your address on the internet. The curtains are open';
    ask(`Download to ${here()}?`, make('p', 'dim',
        `Reelhaul downloads directly to ${here()}. ${vpn}`),
      make('div', 'pair', button('', 'Cancel', () => byId('dialog').close()), yes))
          .addEventListener('close', () => answer(on), {once: true});
  });
}
