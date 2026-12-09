/**
 * PWA registration and update flow.
 *
 * The service worker caches only static application assets. It never caches
 * provider responses, Authorization headers, API keys or workspace data — those
 * live in memory or IndexedDB and are never fetched through the SW cache path.
 */
const BASE = import.meta.env.BASE_URL;

export function registerServiceWorker(onUpdateReady: () => void): void {
  if (!('serviceWorker' in navigator)) return;
  let refreshing = false;
  // A first install also fires controllerchange; reloading then would interrupt
  // whatever the user is doing. Only a replacement of an existing controller
  // (an update the user accepted) reloads.
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing || !hadController) return;
    refreshing = true;
    window.location.reload();
  });
  const start = () => {
    navigator.serviceWorker
      .register(`${BASE}sw.js`, { scope: BASE })
      .then((registration) => {
        if (registration.waiting && navigator.serviceWorker.controller) onUpdateReady();
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) onUpdateReady();
          });
        });
        setInterval(() => {
          registration.update().catch(() => undefined);
        }, 60 * 60 * 1000);
      })
      .catch(() => undefined);
  };
  // The bundle can execute after the load event in a fast navigation, so do
  // not rely on the event alone.
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

export async function applyServiceWorkerUpdate(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration?.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  } else {
    window.location.reload();
  }
}
