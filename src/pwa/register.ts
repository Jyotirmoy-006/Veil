/**
 * Registers the PWA Service Worker in production builds only.
 * In development, unregisters any existing service workers for this origin
 * so Vite HMR and dev assets are never intercepted.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {
        // Offline cache registration failure must never block app usage.
      });
      return;
    }

    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) =>
        Promise.all(registrations.map((registration) => registration.unregister())),
      )
      .catch(() => {
        // Ignore dev cleanup errors.
      });
  });
}
