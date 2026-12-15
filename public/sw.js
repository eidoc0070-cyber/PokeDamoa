// 빌드 시 vite.config.ts가 SHELL_CACHE와 PRECACHE_URLS를 실제 해시 및 자산 목록으로 치환합니다.
const SHELL_CACHE = '__SHELL_CACHE_NAME__';
const SHELL_CACHE_PREFIX = 'pokedamoa-shell-';
const LEGACY_CACHE_NAME = 'pokedamoa-v1';
const DATA_CACHE = 'pokedamoa-data-v1';
const SPRITE_CACHE = 'pokedamoa-sprites-v1';
const FONT_CACHE = 'pokedamoa-fonts-v1';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/favicon.ico',
];

function offlineResponse(message, status = 503) {
  return new Response(message, {
    status,
    statusText: 'Service Unavailable',
    headers: new Headers({ 'Content-Type': 'text/plain; charset=utf-8' }),
  });
}

async function migrateLegacyCache() {
  const hasLegacy = await caches.has(LEGACY_CACHE_NAME);
  if (!hasLegacy) return;

  const legacyCache = await caches.open(LEGACY_CACHE_NAME);
  const dataCache = await caches.open(DATA_CACHE);
  const spriteCache = await caches.open(SPRITE_CACHE);
  const requests = await legacyCache.keys();

  const CHUNK_SIZE = 50;
  for (let i = 0; i < requests.length; i += CHUNK_SIZE) {
    const chunk = requests.slice(i, i + CHUNK_SIZE);
    await Promise.all(
      chunk.map(async (request) => {
        try {
          const url = new URL(request.url);
          if (url.origin !== self.location.origin) return;

          if (url.pathname.startsWith('/sprites/')) {
            if (!(await spriteCache.match(request))) {
              const res = await legacyCache.match(request);
              if (res) await spriteCache.put(request, res);
            }
          } else if (url.pathname.startsWith('/data/') && url.pathname.endsWith('.json')) {
            if (!(await dataCache.match(request))) {
              const res = await legacyCache.match(request);
              if (res) await dataCache.put(request, res);
            }
          }
        } catch (_err) {
          // 개별 캐시 항목 이관 실패 시 건너뛰고 나머지 오프라인 자산을 보존
        }
      })
    );
  }

  await caches.delete(LEGACY_CACHE_NAME);
}

async function cleanupOldShellCaches() {
  const cacheNames = await caches.keys();
  await Promise.all(
    cacheNames
      .filter((name) => name.startsWith(SHELL_CACHE_PREFIX) && name !== SHELL_CACHE)
      .map((name) => caches.delete(name))
  );
}

async function networkFirstData(request, noStore) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const networkResponse = await fetch(request, noStore ? { cache: 'no-store' } : undefined);
    if (networkResponse && networkResponse.status === 200) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (_err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    return offlineResponse('Offline data unavailable');
  }
}

async function cacheFirstSprite(request) {
  const cache = await caches.open(SPRITE_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (_err) {
    return offlineResponse('Offline sprite unavailable');
  }
}

async function staleWhileRevalidateFont(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);

  const fetchPromise = fetch(request)
    .then(async (networkResponse) => {
      if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
        await cache.put(request, networkResponse.clone());
      }
      return networkResponse;
    })
    .catch(() => null);

  if (cached) return cached;

  const networkResponse = await fetchPromise;
  if (networkResponse) return networkResponse;
  return new Response('', { status: 200, statusText: 'OK' });
}

async function handleNavigate(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cachedShell = (await cache.match('/index.html')) || (await cache.match('/'));
  if (cachedShell) return cachedShell;

  try {
    return await fetch(request);
  } catch (_err) {
    return offlineResponse('Offline - No Cache Available');
  }
}

async function handleSameOriginAsset(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.status === 200) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (_err) {
    return offlineResponse('Offline and not cached');
  }
}

// 설치 시 App Shell 정적 자원만 프리캐시 (즉시 skipWaiting 하지 않고 사용자 확인/대기 흐름 유지)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
  );
});

// 활성화 시 구버전 캐시 마이그레이션, 이전 Shell 캐시 정리, 클라이언트 제어권 획득
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await migrateLegacyCache();
      await cleanupOldShellCaches();
      await self.clients.claim();
    })()
  );
});

// 페치 이벤트 처리
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. 버전 파일 및 JSON 데이터: Network-First (항상 서버 최신 우선, 오프라인 시 DATA_CACHE 폴백)
  if (
    url.origin === self.location.origin &&
    (url.pathname === '/version.json' || (url.pathname.startsWith('/data/') && url.pathname.endsWith('.json')))
  ) {
    event.respondWith(networkFirstData(event.request, url.pathname === '/version.json'));
    return;
  }

  // 2. 스프라이트 이미지: Cache-First (SPRITE_CACHE)
  if (url.origin === self.location.origin && url.pathname.startsWith('/sprites/')) {
    event.respondWith(cacheFirstSprite(event.request));
    return;
  }

  // 3. Google Fonts: SWR + 오프라인 빈 200 응답 폴백
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidateFont(event.request));
    return;
  }

  // 타 출처 요청은 브라우저 기본 처리에 위임
  if (url.origin !== self.location.origin) return;

  // 4. SPA 페이지 네비게이션: SHELL_CACHE의 index.html 우선 반환
  if (event.request.mode === 'navigate') {
    event.respondWith(handleNavigate(event.request));
    return;
  }

  // 5. 동일 출처 정적 자원(JS, CSS, 아이콘 등): SHELL_CACHE 우선 + 미캐시 시 네트워크 후 적재
  event.respondWith(handleSameOriginAsset(event.request));
});

// 업데이트 승인 메시지 수신 시 대기 중인 새 워커 활성화
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
