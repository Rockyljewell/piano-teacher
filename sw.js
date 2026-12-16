// Keep the first visit usable offline, including the listener modules that aren't
// requested until mic setup. Cache names include the app path: GitHub Pages sites
// under one account share the same origin and the same CacheStorage.
const SCOPE = self.registration.scope;
const PREFIX = 'maestro:' + SCOPE;
const CACHE = PREFIX + 'v5';

const modules = (dir, names) => names.split(' ').map((name) => 'js/' + dir + name + '.js');
const SHELL = new Set([
  'index.html', 'manifest.webmanifest', 'css/style.css', 'css/home.css', 'css/responsive.css', 'css/songs.css',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'assets/fonts/fredoka-latin-wght-normal.woff2', 'assets/fonts/fredoka-latin-ext-wght-normal.woff2',
  'assets/fonts/nunito-latin-wght-normal.woff2', 'assets/fonts/nunito-latin-ext-wght-normal.woff2',
  'assets/models/piano-nn.bin',
  ...modules('', 'app coach placement voice'),
  ...modules('audio/', 'audio capture-worklet fft lesson-files lesson-take listener-worker listener sfx transcriber wav'),
  ...modules('audio/nn/', 'arbiter-model arbiter frontend hybrid-transcriber model nn-transcriber'),
  ...modules('game/', 'engine'),
  ...modules('music/', 'curriculum fingering generator keylesson listentest midi rng songs theory'),
  ...modules('render/', 'glyphs stage'),
  ...modules('ui/', 'brand concert core diagnostics glide home keylesson listening listentest placement play prep recordings results screens songart songs'),
]);

self.addEventListener('install', (event) => {
  // addAll is atomic. A failed install leaves the last working app in place.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...SHELL])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && /^v\d+$/.test(name.slice(PREFIX.length)) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE) || request.headers.has('range')) return;
  const path = request.url.slice(SCOPE.length).split('?')[0] || 'index.html';
  // Samples account for most of the download. Cache them only when used.
  const sample = /^assets\/piano\/\w+\.mp3$/.test(path);
  if (!sample && !SHELL.has(path)) return;
  event.respondWith(serve(event, path, sample || path.startsWith('assets/fonts/')));
});

async function serve(event, path, immutable) {
  const cache = await caches.open(CACHE).catch(() => null);
  if (!cache) return fetch(event.request);
  const cached = () => cache.match(path).catch(() => null);
  if (immutable) {
    const hit = await cached();
    if (hit) return hit;
  }
  // Network first for code so new releases don't need a manual cache bump.
  let response;
  try {
    response = await fetch(event.request);
  } catch (error) {
    const hit = await cached();
    if (hit) return hit;
    throw error;
  }
  if (!response.ok) return (await cached()) || response;
  if (response.status === 200 && !response.redirected) {
    // Keep the worker alive for the write. Storage limits mustn't break playback.
    event.waitUntil(cache.put(path, response.clone()).catch(() => {}));
  }
  return response;
}
