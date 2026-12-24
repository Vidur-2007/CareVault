// Dose reminders by push, loaded into the service worker (vite.config.ts, workbox.importScripts).
// Every push shows the same words, whatever it carries: the server never sends anything else, and
// this file never shows anything else, so no medicine, person or time can reach the lock screen.
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('CareVault', {
    body: 'A dose is due. Open CareVault to see which.',
    tag: 'cv-dose',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  }));
});

// Tapping it opens CareVault: the window already open, or a new one on Home (where today's doses are).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
    if (open) return open.focus();
    return self.clients.openWindow('/');
  })());
});
