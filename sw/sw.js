// 숨비 서비스 워커: 한 번 받아 두면 인터넷 없이도 바다에 들어갈 수 있어요.
// 이 파일은 빌드할 때 vite.config.ts가 버전과 받을 파일 목록을 채워서 dist/sw.js로 내보내요.
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `sumbi-${VERSION}`;

// 새 버전: 파일을 모두 받아 두고 기다려요. 페이지가 "다시 열기"를 누르면 그때 바꿔요 (다이빙 중에 갑자기 바뀌지 않게)
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

// 바뀐 뒤엔 예전 버전 파일을 지워요
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sumbi-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 의견 보내기 같은 다른 주소는 건드리지 않아요
  if (url.origin !== self.location.origin) return;

  // 첫 페이지: 인터넷이 되면 늘 새것, 안 되면 받아 둔 것
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(CACHE).then((c) => c.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/', { cacheName: CACHE, ignoreVary: true }).then((r) => r || caches.match('/', { ignoreVary: true }))),
    );
    return;
  }

  // 나머지(코드·모델·아이콘): 받아 둔 게 있으면 바로, 없으면 받아서 넣어 둬요.
  // 게임 코드는 cors 방식으로 요청돼서 받아 둘 때와 머리글이 달라요. 그래서 Vary는 보지 않고 주소로만 찾아요
  event.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
