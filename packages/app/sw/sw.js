/*
 * Service worker of the installable offline app. The build (vite.config.ts)
 * replaces __VERSION__ and __FILES__ with a hash and the list of all files
 * of the build, so every deploy produces a new worker and a fresh cache.
 *
 * Strategy: everything of the build is precached on install; requests are
 * served from the cache first. Navigations fall back to the cached app shell.
 */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `boardsketch-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(['./', ...FILES])));
});

async function deleteOldCaches() {
  const keys = await caches.keys();
  const old = keys.filter((k) => k.startsWith('boardsketch-') && k !== CACHE);
  await Promise.all(old.map((k) => caches.delete(k)));
}

self.addEventListener('activate', (event) => {
  event.waitUntil(deleteOldCaches());
});

// The page asks the new worker to take over after the user agreed to reload.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) {
    return;
  }
  if (request.mode === 'navigate') {
    // Fresh page when online, cached app shell when offline. The fragment
    // (#doc=… share links) is never part of the request.
    event.respondWith(fetch(request).catch(() => caches.match('./')));
    return;
  }
  event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)));
});
