import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { useMLStore } from '../store/useMLStore';

// The longest to hold the service worker back for the model (see below).
const MAX_WAIT_MS = 60000;

// Waits until the model has loaded (or failed, or MAX_WAIT_MS has passed), then until
// the page is idle.
function afterModelLoads(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      unsubscribe();
      clearTimeout(timer);
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 3000 });
      else setTimeout(resolve, 500);
    };
    const unsubscribe = useMLStore.subscribe((s) => {
      if (s.mobilenet || s.modelLoadFailed) finish();
    });
    const timer = setTimeout(finish, MAX_WAIT_MS);
    const s = useMLStore.getState();
    if (s.mobilenet || s.modelLoadFailed) finish();
  });
}

export function usePWA() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined;

    // On a first visit the service worker downloads everything the app needs offline
    // (the example library, challenge pictures, the model...), over 10 MB. Started
    // straight away, that download shares the connection with the model the page is
    // loading, and on a slow phone link the model took several times longer to be
    // ready. So register it once the model is in. On later visits it is already
    // installed and serves the app from the phone, so the wait costs nothing.
    afterModelLoads().then(() => {
      if (cancelled) return;
      updateSW = registerSW({
        onNeedRefresh() {
          setNeedRefresh(true);
        },
        onOfflineReady() {
          setOfflineReady(true);
        },
      });
    });

    return () => {
      cancelled = true;
      updateSW?.();
    };
  }, []);

  return {
    needRefresh,
    offlineReady,
  };
}
