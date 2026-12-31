// Service Worker for Offline_Translator- (GitHub Pages & Local PC)
// 1. Injects COOP / COEP / CORP headers so SharedArrayBuffer & multi-threaded WebAssembly work on static GitHub Pages.
// 2. Precaches the full app shell, TinyASR WASM binaries, VAD/LID/Para models, and ONNX Runtime WASM for 100% offline boot.

const CACHE_NAME = "tinyasr-offline-translator-v1";

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./css/styles.css",
  "./js/languages.js",
  "./js/storage.js",
  "./js/translator-worker.js",
  "./js/app.js",
  "./models/local-manifest.json",
  "./models/silero_vad.onnx.gz",
  "./models/tinylid.bin.gz",
  "./models/tinypar.tpar.gz",
  "./vendor/tinyasr/tinyasr.wasm",
  "./vendor/tinyasr/tinyasr-relaxed.wasm",
  "./vendor/tinyasr/tinyasr-mt.wasm",
  "./vendor/tinyasr/tinyasr-mt-relaxed.wasm",
  "./vendor/transformers/transformers.js",
  "./vendor/transformers/ort-wasm-simd-threaded.asyncify.mjs",
  "./vendor/transformers/ort-wasm-simd-threaded.asyncify.wasm"
];

function withIsolationHeaders(res) {
  if (!res || res.status === 0 || res.type === "opaque") return res;
  const headers = new Headers(res.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Cache items individually so a single optional item never blocks SW install
      await Promise.all(
        APP_SHELL.map(async (url) => {
          try {
            const req = new Request(url, { cache: "reload" });
            const res = await fetch(req);
            if (res.ok) await cache.put(url, res);
          } catch (err) {
            console.warn("[SW] Precache skipped:", url, err);
          }
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k.startsWith("tinyasr-offline-translator-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;

  // Do not store large .tzf.gz or ./models/translation/* weights in APP_SHELL cache
  // (TinyASR stores .tzf.gz in IndexedDB; Transformers.js stores ONNX weights in 'transformers-cache')
  const isLargeLocalModel =
    isSameOrigin &&
    (url.pathname.endsWith(".tzf") ||
     url.pathname.endsWith(".tzf.gz") ||
     url.pathname.includes("/models/translation/"));

  const isDynamicLocalManifest =
    isSameOrigin && url.pathname.endsWith("/models/local-manifest.json");

  if (isSameOrigin && !isLargeLocalModel && !isDynamicLocalManifest) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        // For navigation requests, fall back to cached ./index.html when offline
        const cached = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
        if (cached) {
          // Refresh in background when online
          fetch(req).then((fresh) => {
            if (fresh && fresh.ok) cache.put(req, fresh.clone());
          }).catch(() => {});
          return withIsolationHeaders(cached);
        }
        try {
          const netRes = await fetch(req);
          if (netRes && netRes.ok) {
            cache.put(req, netRes.clone());
          }
          return withIsolationHeaders(netRes);
        } catch (err) {
          if (req.mode === "navigate") {
            const fallback = await cache.match("./index.html");
            if (fallback) return withIsolationHeaders(fallback);
          }
          throw err;
        }
      })()
    );
    return;
  }

  // Dynamic local-manifest.json: network-first (so local PC server sees newly dropped models), fallback to cache
  if (isDynamicLocalManifest) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const fresh = await fetch(req, { cache: "no-store" });
          if (fresh && fresh.ok) {
            cache.put(req, fresh.clone());
            return withIsolationHeaders(fresh);
          }
        } catch {}
        const cached = await cache.match(req);
        if (cached) return withIsolationHeaders(cached);
        return withIsolationHeaders(
          new Response(JSON.stringify({ asr: [], translation: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          })
        );
      })()
    );
    return;
  }

  // External requests (Hugging Face Hub downloads) or large local disk models: stream through with COOP/COEP/CORP headers
  event.respondWith(
    fetch(req).then((res) => withIsolationHeaders(res))
  );
});
