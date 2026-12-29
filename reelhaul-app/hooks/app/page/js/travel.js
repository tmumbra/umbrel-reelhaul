// From page to page. A browser may load everything anew when a page at home changes its own address,
// so the address is written down here, and the page hears of it as it always did.

function tell(from) {
  // a moment later, as a browser does it
  setTimeout(() => dispatchEvent(new HashChangeEvent('hashchange',
      {oldURL: from, newURL: location.href})));
}

/** To this page. The one before is one step back. */
export function travel(address) {
  const from = location.href, to = address[0] === '#' ? address : '#' + address;
  if (to === (location.hash || '#')) return;
  history.pushState(null, '', to);
  tell(from);
}

/** This page takes the place of the one that is open. */
export function swapFor(address) {
  const from = location.href;
  if (address === (location.hash || '#')) return;
  history.replaceState(null, '', address);
  tell(from);
}

// every link to a page in here takes the same way
addEventListener('click', event => {
  const link = event.target.closest?.('a[href^="#"]');
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey
      || event.shiftKey || event.altKey || link.target) return;
  event.preventDefault();
  travel(link.getAttribute('href'));
});
