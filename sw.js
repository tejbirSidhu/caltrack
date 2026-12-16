// Bump this name whenever files change so phones pick up the new version.
const CACHE = 'track-v5';
const ASSETS = [
  '/caltrack/',
  '/caltrack/index.html',
  '/caltrack/manifest.json',
  '/caltrack/icon.png',
  '/caltrack/asaDiVaarClip.m4a'
];

self.addEventListener('install', e => {
  // cache:'reload' skips the browser's HTTP cache so we never store a stale copy.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  // Safari asks for audio in byte ranges. Answering with the whole file (status 200)
  // makes it refuse to play, which is why the goal song often stayed silent.
  if (req.headers.has('range')) {
    e.respondWith(rangeResponse(req));
    return;
  }

  // The page itself: try the network first so updates show up, fall back to cache offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => {
          const copy = res.clone();
          if (res.ok) caches.open(CACHE).then(c => c.put('/caltrack/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/caltrack/index.html').then(r => r || caches.match('/caltrack/')))
    );
    return;
  }

  // Everything else: serve from cache fast, refresh it in the background.
  e.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req)
        .then(res => {
          const u = new URL(req.url);
          // Cache our own files plus the Google Fonts files, so the app looks right offline.
          if ((res.ok && u.origin === location.origin) || ((res.ok || res.type === 'opaque') && /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

async function rangeResponse(req) {
  const cached = await caches.match(req.url);
  if (!cached) return fetch(req);
  const buf = await cached.arrayBuffer();
  const size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let start = 0, end = size - 1;
  if (m) {
    if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); }
    else {
      start = Number(m[1] || 0);
      if (m[2] !== '') end = Math.min(Number(m[2]), size - 1);
    }
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'audio/mp4',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}
