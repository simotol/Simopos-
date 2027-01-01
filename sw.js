// Network first so updates arrive; the saved copy is used only when offline.
const CACHE = 'simopos-v19';
const FILES = ["./", "index.html", "manifest.webmanifest", "logo-192.png", "logo-512.png", "logo-mask-192.png", "logo-mask-512.png", "main.js", "project.js", "history.js", "track.js", "tools.js", "music.js", "effects.js", "mixes.js", "style.js", "ask.js", "info.js", "chats.js", "maps.js", "check.js", "repair.js", "library.js", "library-ui.js", "studio.js", "send.js", "agent.js", "formats.js", "fast.js", "webm.js", "timeline.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  // The MP3 encoder never changes (fixed version), so the saved copy comes first.
  if (e.request.url === 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js') {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open('simopos-lib-v1').then(c => c.put(e.request, copy)); }
      return r;
    })));
    return;
  }
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
