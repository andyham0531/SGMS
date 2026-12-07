/* ============================================================
   SGMS v2 — service worker (PWA 캐시)

   v21 (2026-12-07)
     · 명렬표 관리에 엑셀(.xlsx · .xls) 올리기와 엑셀·CSV 내려받기를 붙였다.
       엑셀 라이브러리(js/vendor/xlsx.full.min.js)는 그 화면에서만 동적으로 받고,
       한 번 받은 뒤에는 CACHE_URLS 메시지로 캐시에 넣어 오프라인에서도 쓴다.
   v20 (2026-12-07)
     · CSS·JS를 css/bundle.css · js/bundle.js 두 파일로 묶어 요청 수를 줄였다.
     · 모든 요청을 stale-while-revalidate 로 바꿨다. 재방문·새로고침에서
       캐시된 껍데기를 곧바로 띄우고 최신 버전은 뒤에서 받아 다음 방문에 쓴다.
       (새 배포는 BUILD 값이 바뀌므로 캐시 이름과 파일 주소가 함께 바뀐다.)
   ============================================================ */
const BUILD = "a4eec2f8";
const CACHE = "smhs-plus-shell-" + BUILD;
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/bundle.css?v=" + BUILD,
  "./js/bundle.js?v=" + BUILD,
  "./assets/sahs-emblem.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-64.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* 캐시에 넣을 때 쓰는 키 — 주소에 붙은 ?v= 는 캐시 키로만 쓰고 요청은 그대로 보낸다. */
function putCopy(request, response) {
  if (!response || !response.ok) return;
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
}

/* stale-while-revalidate — 캐시가 있으면 즉시 주고, 없으면 네트워크를 기다린다. */
function staleWhileRevalidate(event, fallbackUrl) {
  const request = event.request;
  event.respondWith(
    caches.match(request, { ignoreSearch: false }).then((hit) => {
      const network = fetch(request)
        .then((res) => {
          putCopy(request, res);
          return res;
        })
        .catch(() => hit || (fallbackUrl ? caches.match(fallbackUrl) : undefined));
      return hit || network;
    })
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  /* Firebase·NEIS 등 바깥 서비스 요청은 서비스 워커가 건드리지 않는다. */
  if (url.origin !== location.origin) return;

  if (req.mode === "navigate") {
    staleWhileRevalidate(event, "./index.html");
    return;
  }
  staleWhileRevalidate(event);
});

/* 새 버전이 준비되면 앱이 알려 준다(앱은 다음 방문에 새 껍데기를 쓴다).
   CACHE_URLS — 명렬표 엑셀 라이브러리처럼 나중에 쓰는 파일을 첫 사용 뒤 캐시에 넣어 둔다. */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data && event.data.type === "CACHE_URLS" && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((u) => typeof u === "string" && u.indexOf(location.origin) === 0);
    event.waitUntil(
      caches.open(CACHE).then((cache) =>
        Promise.all(urls.map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => undefined)))
      )
    );
  }
});

/* ============================================================
   메시지 알림 — 푸시 수신 · 알림을 누르면 그 대화로 이동
   지금은 앱 안(인앱 배너)에서 알림이 먼저 울리고, 시험 후 Firebase를
   연결하면 같은 서비스 워커가 Web Push/FCM 메시지를 이 경로로 받는다.
   ============================================================ */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "서울미술고등학교+";
  const options = {
    body: data.body || "새 메시지가 도착했어요.",
    icon: "./assets/icons/icon-192.png",
    badge: "./assets/icons/icon-192.png",
    tag: data.tag || "sgms-message",
    data: { url: data.url || "#/messages" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "#/messages";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) {
          if (client.navigate) client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
