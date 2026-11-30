// Offline support. With signal, always loads the newest version from the
// server (and saves a copy). Without signal, or if the server takes longer
// than a few seconds, uses the saved copy.
// Bump VERSION when changing the list of files.
const VERSION = 'v51';
const CACHE = 'shift-profit-' + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'calc.js', 'diagnostics.js', 'offer-ocr.js', 'eta-model.js', 'summary-model.js', 'match-model.js', 'track-model.js', 'import-model.js', 'traffic-model.js', 'traffic-settings.js', 'traffic.js', 'privacy.html', 'terms.html', 'areas.js', 'postcode-centres.js', 'zone-model.js', 'areas-ui.js', 'learning-model.js', 'learning-ui.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
const TIMEOUT_MS = 4000;
// The offline screenshot reader (~15 MB) lives in its own cache that survives app updates,
// so a normal version bump never makes the phone download it again. Bump OCR_CACHE only if these files change.
const OCR_CACHE = 'shift-profit-ocr-1';
const OCR_FILES = ['vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js', 'vendor/tesseract/lang/eng.traineddata.gz',
  'vendor/tesseract/tesseract-core-lstm.wasm.js', 'vendor/tesseract/tesseract-core-simd-lstm.wasm.js', 'vendor/tesseract/tesseract-core-relaxedsimd-lstm.wasm.js'];
const isOcrFile = (url) => new URL(url).pathname.includes('/vendor/tesseract/');

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so we never save a stale copy.
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

// Background, best effort: the page asks for this once it has loaded, so a slow or failed
// OCR download never delays installing or updating the app itself.
const warmOcr = async () => { const c = await caches.open(OCR_CACHE); for (const f of OCR_FILES) { if (!(await c.match(f))) await c.add(f).catch(() => {}); } };
self.addEventListener('message', (e) => { if (e.data === 'warm-ocr') e.waitUntil(warmOcr().catch(() => {})); });

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OCR_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (isOcrFile(e.request.url)) {
    // Large, versioned, never-changing files: cache first, fetch and keep if missing.
    e.respondWith((async () => {
      const cache = await caches.open(OCR_CACHE);
      return (await cache.match(e.request, { ignoreSearch: true })) || fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; });
    })());
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // 'no-cache' asks the server whether the file changed instead of trusting the HTTP cache.
    const network = fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS));
    try {
      const res = await Promise.race([network, timeout]);
      if (res) return res;
    } catch {
      // Offline: fall through to the saved copy.
    }
    return (await cache.match(e.request, { ignoreSearch: true })) || network;
  })());
});
