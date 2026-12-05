// Says something to screen-reader users without moving their focus: training progress,
// "Training done", test results. One hidden live region for the whole app, so a message
// still gets read when the page it came from changes straight after (as when training
// finishes and the Model step opens).

let region: HTMLElement | null = null;

export function announce(message: string) {
  if (typeof document === 'undefined' || !message) return;
  if (!region) {
    region = document.createElement('div');
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.className = 'sr-only';
    document.body.appendChild(region);
  }
  // Clear first, so the same message twice in a row is still read.
  region.textContent = '';
  const target = region;
  window.setTimeout(() => {
    target.textContent = message;
  }, 50);
}
