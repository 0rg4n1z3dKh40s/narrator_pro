// NARRATOR PRO offline helper (service worker).
// Keeps the site's own files and the pinned voice-engine files so the site opens and speaks offline.
// The voice model and voices are cached by w.js itself, so Hugging Face requests pass straight through.
// When you change any site file, bump SHELL so visitors get a fresh copy of the starter files.
const SHELL = 'narrator-shell-v12';
const ENGINE = 'narrator-engine-v1'; // pinned CDN files (never change), cleared by the page's Delete button
const START = ['./', './index.html', './studio.html', './voice.html', './app.css', './ui.js', './w.js', './text.js', './cast.js', './clone.js', './book.js', './align.js', './listen.js', './capture.js', './vocab.json', './fonts/fonts.css', './fonts/lexend.woff2', './manifest.webmanifest', './icons/icon-192.png'];

self.addEventListener('install', e => {
  // Only small files here; the 2 MB engine, the PDF reader (lib/) and the CDN files are kept the first time they're used.
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(START)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('narrator-shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;

  // Pinned versions on jsDelivr never change: use the saved copy, fetch and save it only once.
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.open(ENGINE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }

  // The site's own files: try the network first so updates show up, fall back to the saved copy offline.
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(SHELL);
      try {
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') c.put(req, res.clone());
        return res;
      } catch (err) {
        return (await c.match(req, { ignoreSearch: true })) ||
          (req.mode === 'navigate' && await c.match('./index.html')) ||
          Response.error();
      }
    })());
  }
  // Everything else (Hugging Face) is left alone.
});
