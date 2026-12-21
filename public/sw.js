/*
 * Service Worker（規格書 5.2、N-PERF-2）：快取 App 本體，第二次之後從這台電腦載入，離線時也打得開。
 *
 * 只處理同一個網站的 GET 請求：
 * - /assets/…（檔名含雜湊，內容不會變）：先用快取，沒有才下載並存起來
 * - 頁面（/、/open、/v/…/f/… 等，都是同一個 index.html）：先上網拿最新的，離線時改用快取
 * - 其他同網站的檔案（圖示等）：先上網，離線時用快取
 * Google Drive、Google 登入等其他網站的請求完全不經過這裡，所以筆記內容、登入憑證都不會被快取。
 * 「登出並清除本機資料」會取消註冊並刪除這些快取（N-SEC-7）。
 */
const CACHE = 'md-editor-app-v1';

self.addEventListener('install', (event) => {
  // 先把首頁存起來，第一次離線也打得開；新版本裝好就立刻生效
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add('/'))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // 刪掉舊版本的快取
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('md-editor-app-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // 登入轉址回來的網址含有憑證（在 # 之後，不會送到伺服器），也不快取
  if (url.pathname.startsWith('/auth/')) return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) void cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }

  // 頁面：所有網址都是同一個 index.html，快取時一律存在「/」
  const key = request.mode === 'navigate' ? '/' : request;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) void caches.open(CACHE).then((cache) => cache.put(key, response.clone()));
        return response;
      })
      .catch(async () => (await caches.match(key)) ?? Response.error()),
  );
});
