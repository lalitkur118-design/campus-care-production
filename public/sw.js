/* global self, caches, URL, fetch */
/* Campus Care service worker. It only makes the app installable and gives an offline page.
   It NEVER touches API calls, logins or any non-GET request, and never stores personal data: only the app shell and static build files are cached. */
const VERSION = 'cc-v1';
const SHELL = ['/', '/offline.html', '/manifest.webmanifest', '/icon-192.png'];

self.addEventListener('install', event => { event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api')) return; // API (usually another origin) is never intercepted
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
    return;
  }
  if (url.pathname.startsWith('/assets/')) { // hashed build files never change, so cache-first is safe
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(request, copy)); } return res; })));
  }
});
