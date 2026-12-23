// Asks the ADS-B networks tab to show every network, so a link from elsewhere
// (the feed plan's "Review setup") finds the card even when the tab would
// open on the networks being fed.
const EVENT = "airwaves:reveal-network";
let pending = false;

/** Call before navigating to the ADS-B tab. */
export function requestReveal(): void {
  pending = true;
  window.dispatchEvent(new Event(EVENT));
}

/** True once per request: for a tab that mounts after the request. */
export function takeReveal(): boolean {
  const was = pending;
  pending = false;
  return was;
}

/** Calls `show` for each request while the tab is mounted. */
export function onReveal(show: () => void): () => void {
  const handler = () => {
    pending = false;
    show();
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
