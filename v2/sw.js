/* ============================================================
   SGMS v2 — service worker (PWA 오프라인 캐시)
   v4 (2026-12-07): 학생 홈·커뮤니티·공지·시간표 앱 화면 리디자인 → 캐시 이름 교체
   v5 (2026-12-07): 학생회 홈 상단 인사 히어로 → 캐시 이름 교체
   v6 (2026-12-07): 하이브리드 테마 · 부서 도구 허브 · 일정 달력 → 캐시 이름 교체
   v7 (2026-12-07): 로그인·가입 문구 · 새 대화(1:1·그룹방) · 급식선도 버튼 → 캐시 이름 교체
   v8 (2026-12-07): 회장단 부서 · 서브 헤더 · FAQ · 예산 합산 · 체육 보고서 · 메시지 알림 → 캐시 이름 교체
   ============================================================ */
const CACHE = "smhs-plus-shell-v10";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/tokens.css",
  "./css/base.css",
  "./css/components.css",
  "./css/layout.css",
  "./css/views.css",
  "./css/app-screens.css",
  "./js/db.js",
  "./js/lib/util.js",
  "./js/lib/icons.js",
  "./js/lib/ui.js",
  "./js/data/seed.js",
  "./js/store.js",
  "./js/integrations/neis.js",
  "./js/duty.js",
  "./js/metrics.js",
  "./js/router.js",
  "./js/shell.js",
  "./js/views/auth.js",
  "./js/views/student.js",
  "./js/views/community.js",
  "./js/views/council.js",
  "./js/views/messages.js",
  "./js/views/archive.js",
  "./js/views/admin.js",
  "./js/views/guide.js",
  "./js/views/dept.js",
  "./js/views/dept/seondo.js",
  "./js/views/dept/rights.js",
  "./js/views/dept/promo.js",
  "./js/views/dept/budget.js",
  "./js/views/dept/arts.js",
  "./js/views/dept/planning.js",
  "./js/views/dept/sports.js",
  "./js/views/dept/exec.js",
  "./js/app.js",
  "./assets/sahs-emblem.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-64.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS).catch(() => undefined)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  /* 코드(JS·CSS)는 최신 배포를 먼저 보고, 실패하면 캐시로 대체한다. */
  if (/\.(js|mjs|css|json)$/.test(url.pathname)) {
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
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
