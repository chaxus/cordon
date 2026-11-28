// Service Worker：构建时由 vite.config.ts 的 serviceWorker 插件填入版本号与预缓存清单，输出为 dist/sw.js。
// /assets/ 下的文件名带内容哈希，内容永不变：缓存优先；页面本身网络优先，断网时用缓存。新版本激活后删掉旧缓存。
// 两处都只缓存成功的响应；public/404.html 让 Pages 对不存在的路径回 404（没有它时 Pages 会回 index.html 和 200）。
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `cordon-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/', ...PRECACHE]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('cordon-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              void caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // 只缓存正常的入口页本身：一次 5xx、404，或直接打开 /sw.js 之类的地址，都不能顶掉断网时用的那份
          if (response.ok && url.pathname === '/') {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put('/', copy));
          }
          return response;
        })
        .catch(() => caches.match('/').then((hit) => hit ?? Response.error())),
    );
  }
});
