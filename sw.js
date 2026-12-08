/* 플리 공방 서비스 워커 (PWA 설치용 최소 구성)
 *
 * 원칙: 모든 요청은 ****네트워크 우선 통과****(fetch)이고, 네트워크가 실패했을 때만
 * caches.match(request) 로 넘어간다. HTML 을 미리 캐시(precache)하지 않고
 * cache-first 도 쓰지 않는다. 그래서 같은 /plstudio/ 범위를 쓰는 index.html ·
 * senior.html · reels.html 이 이 워커 때문에 옛 화면으로 고정되거나 깨지지 않는다.
 *
 * 곁들여 두는 것: 성공한 정적 파일(스크립트·스타일·이미지·글꼴·매니페스트)만
 * 조용히 복사해 두었다가, 그 요청이 실패했을 때만 꺼내 쓴다. 문서(HTML)와
 * 음악·영상 파일은 캐시하지 않는다(용량·최신성 때문).
 */
const CACHE = 'plshop-v1';
const CACHEABLE = ['script', 'style', 'image', 'font', 'manifest'];

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // 저장·전송(POST 등) 요청은 손대지 않는다

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && CACHEABLE.includes(req.destination)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req)) // 실패했을 때만 캐시
  );
});
