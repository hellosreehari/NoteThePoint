const CACHE_NAME = 'notethepoint-v2';
const APP_SHELL = [
    '/',
    '/index.html',
    '/favicon.svg',
    '/manifest.json',
    '/404.html'
];

const CDN_ASSETS = [
    'https://cdn.quilljs.com/1.3.6/quill.snow.css',
    'https://cdn.quilljs.com/1.3.6/quill.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/localforage/1.10.0/localforage.min.js'
];

const CACHEABLE_CDN_HOSTS = [
    'cdn.quilljs.com',
    'cdnjs.cloudflare.com'
];

const BYPASS_HOSTS = [
    'googletagmanager.com',
    'google-analytics.com',
    'googlesyndication.com',
    'doubleclick.net',
    'googleadservices.com',
    'adservice.google.com'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            await Promise.allSettled(
                APP_SHELL.map((url) =>
                    fetch(url).then((res) => {
                        if (res && res.ok) return cache.put(url, res);
                    })
                )
            );
            // Proactively warm critical editor CDN assets so offline reload works after visit #1
            await Promise.allSettled(
                CDN_ASSETS.map((url) =>
                    fetch(url, { mode: 'cors' })
                        .then((res) => {
                            if (res && res.ok) return cache.put(url, res);
                        })
                        .catch(() => fetch(url, { mode: 'no-cors' }).then((res) => cache.put(url, res)))
                )
            );
        }).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    let url;
    try {
        url = new URL(req.url);
    } catch (e) {
        return;
    }

    if (BYPASS_HOSTS.some((h) => url.hostname.endsWith(h))) {
        return;
    }

    // Cache essential editor libraries from CDN (stale-while-revalidate)
    if (CACHEABLE_CDN_HOSTS.includes(url.hostname)) {
        event.respondWith(
            caches.open(CACHE_NAME).then((cache) =>
                cache.match(req).then((cached) => {
                    const networkFetch = fetch(req)
                        .then((res) => {
                            if (res && (res.ok || res.type === 'opaque')) {
                                cache.put(req, res.clone());
                            }
                            return res;
                        })
                        .catch(() => cached || Response.error());
                    return cached || networkFetch;
                })
            )
        );
        return;
    }

    // Same-origin requests: network-first with cache fallback for offline reloads
    if (url.origin === self.location.origin) {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res && res.ok) {
                        const clone = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
                    }
                    return res;
                })
                .catch(() =>
                    caches.match(req).then((cached) => {
                        if (cached) return cached;
                        if (req.mode === 'navigate') {
                            return caches.match('/index.html').then((fallback) => fallback || Response.error());
                        }
                        return Response.error();
                    })
                )
        );
    }
});
