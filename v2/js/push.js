/* ============================================================
   SGMS v2 — 실시간 푸시 알림 (Web Push)

   · 앱을 닫아도 잠금화면·알림센터에 알림이 온다.
     아이폰(iOS 16.4+ 홈 화면에 추가한 앱) · 안드로이드 Chrome · 데스크톱 Chrome/Edge
   · 발송은 Cloudflare Worker(무료) `sgms-push` 가 한다.
     Worker가 RFC 8291(aes128gcm) 암호화 + VAPID(ES256) 서명을 붙여 각 기기로 보낸다.
   · 이 기기의 구독(endpoint·키)은
       ① 이 기기 localStorage  — 프로필 없이도 '내 기기로 테스트'가 되도록
       ② Firestore v2_users/{내 uid}.pushSubs — 다른 사람에게 보낼 때 수신자 구독을 찾도록
     두 곳에 둔다. (v2_users 는 로그인한 재학생이 읽을 수 있는 문서다.)
   · 방별 알림 끄기는 기기별 설정이므로 구독 기록의 mutes 에 담아 보내고,
     발송할 때 그 방이 꺼진 기기는 건너뛴다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;

  const WORKER = "https://sgms-push.andyham0531.workers.dev";
  const VAPID_PUBLIC_KEY =
    "BAbjCbSoApLGyX_w49FZ7FOUoTS_nruz_CVHqtUg385fPeyB2M05gFxhsuG5oVgIG1mZhSg_03QVpf68K1E1xSs";
  const LS_SUB = "sgms.push.sub";
  /* 가입할 때 「푸시 알림 받기」를 켠 기록 — 계정이 생긴 뒤 구독을 이어 붙일 때 쓴다.
     (알림을 명시적으로 끄면 같이 지운다. 로그아웃으로는 지우지 않는다 — 그건 기기 기록만 뗀다.) */
  const LS_CONSENT = "smhs-plus.push.consent";
  const MAX_SUBS = 240;          // Worker 한 요청 상한(500) 안에서 여유 있게
  const MAX_DEVICES = 4;         // 한 사람이 등록할 수 있는 기기 수

  let panelEntry = null;         // 열려 있는 설정 모달
  let cloudState = null;         // 마지막 Firestore 저장 결과(null=모름)
  let lastUmbrellaResult = null; // 마지막 우산 독촉 발송 결과(화면·디버깅용)

  /* ── 환경 판별 ─────────────────────────────────────────── */
  const isIos = () =>
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone = () =>
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    window.navigator.standalone === true;
  const supported = () =>
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  function deviceName() {
    const ua = navigator.userAgent || "";
    if (/iPhone/.test(ua)) return "아이폰";
    if (/iPad/.test(ua)) return "아이패드";
    if (/Android/.test(ua)) return "안드로이드";
    if (/Macintosh/.test(ua)) return "맥";
    if (/Windows/.test(ua)) return "윈도우 PC";
    return "이 기기";
  }

  function appUrl(hash) {
    const base = location.origin + location.pathname.replace(/[^/]*$/, "");
    return base + "index.html" + (hash ? "#" + hash : "");
  }

  function urlB64ToUint8(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const s = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(s);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }

  /* ── 구독 가져오기 ─────────────────────────────────────── */
  async function registration() {
    if (!("serviceWorker" in navigator)) return null;
    try {
      return await navigator.serviceWorker.ready;
    } catch (e) {
      return null;
    }
  }

  async function current() {
    const reg = await registration();
    if (!reg || !reg.pushManager) return null;
    try {
      return await reg.pushManager.getSubscription();
    } catch (e) {
      return null;
    }
  }

  function localRecord() {
    try {
      return JSON.parse(localStorage.getItem(LS_SUB) || "null");
    } catch (e) {
      return null;
    }
  }
  function saveLocal(rec) {
    try {
      localStorage.setItem(LS_SUB, JSON.stringify(rec));
    } catch (e) {
      /* 저장 실패는 무시(시크릿 모드) */
    }
  }

  /* 가입 화면의 「푸시 알림 받기」 스위치가 남기는 동의 표시 */
  function consent() {
    try {
      return localStorage.getItem(LS_CONSENT) === "1";
    } catch (e) {
      return false;
    }
  }

  function setConsent(on) {
    try {
      if (on) localStorage.setItem(LS_CONSENT, "1");
      else localStorage.removeItem(LS_CONSENT);
    } catch (e) {
      /* 무시 */
    }
    return !!on;
  }

  /* ── 이 기기 도착 기록(receipt) ─────────────────────────────
     서비스 워커(sw.js)가 push 를 받았을 때 캐시에 남기는 기록.
     푸시 서비스의 200·201 은 '접수'일 뿐이라, 이 기록이 있어야
     "이 기기에 실제로 도착했는가"를 알 수 있다. */
  const RECEIPT_CACHE = "smhs-plus-push-receipt";

  function receiptUrl() {
    return location.origin + location.pathname.replace(/[^/]*$/, "") + "__push-receipt.json";
  }

  async function readReceipt() {
    try {
      if (!("caches" in window)) return null;
      const cache = await caches.open(RECEIPT_CACHE);
      const hit = await cache.match(receiptUrl());
      return hit ? await hit.json() : null;
    } catch (e) {
      return null;
    }
  }

  /* 방금 보낸 푸시가 이 기기에 도착했는지 기다린다(서비스 워커 메시지 + 캐시 확인).
     도착한 기록이 없으면 null — '안 왔다'는 것도 중요한 답이다. */
  function waitForReceipt(since, ms) {
    return new Promise((resolve) => {
      let done = false;
      let timer = null;
      let deadline = null;
      const finish = (v) => {
        if (done) return;
        done = true;
        if (timer) clearInterval(timer);
        if (deadline) clearTimeout(deadline);
        try {
          navigator.serviceWorker.removeEventListener("message", onMessage);
        } catch (e) {
          /* 무시 */
        }
        resolve(v);
      };
      const accept = (r) => {
        if (r && Number(r.at) >= since) finish(r);
        return !!(r && Number(r.at) >= since);
      };
      const onMessage = (e) => {
        if (e.data && e.data.type === "PUSH_RECEIVED") accept(e.data.receipt);
      };
      try {
        navigator.serviceWorker.addEventListener("message", onMessage);
      } catch (e) {
        /* 무시 */
      }
      timer = setInterval(() => {
        readReceipt().then(accept);
      }, 1200);
      deadline = setTimeout(() => finish(null), ms);
      readReceipt().then(accept);
    });
  }

  function readExpiry(sub) {
    const j = sub && typeof sub.toJSON === "function" ? sub.toJSON() : sub;
    return {
      json: j,
      expired: !!(j && typeof j.expirationTime === "number" && j.expirationTime > 0 && j.expirationTime < Date.now()),
      brokenKeys: !(j && j.keys && j.keys.p256dh && j.keys.auth),
    };
  }

  function mutedChannelIds() {
    const map = (S.store && S.store.state && S.store.state.mutedChannels) || {};
    return Object.keys(map).filter((k) => map[k]);
  }

  function recordFrom(sub) {
    const j = typeof sub.toJSON === "function" ? sub.toJSON() : sub;
    const me = S.store && S.store.me ? S.store.me() : null;
    return {
      endpoint: j.endpoint,
      keys: { p256dh: j.keys && j.keys.p256dh, auth: j.keys && j.keys.auth },
      uid: me ? me.id : null,
      ua: deviceName(),
      mutes: mutedChannelIds(),
      at: new Date().toISOString(),
    };
  }

  /* ── 켜기 / 끄기 ───────────────────────────────────────── */
  async function enable() {
    if (!supported()) return { ok: false, code: "unsupported" };
    if (isIos() && !isStandalone()) return { ok: false, code: "ios-needs-home" };
    const reg = await registration();
    if (!reg || !reg.pushManager) return { ok: false, code: "unsupported" };

    let perm = Notification.permission;
    if (perm === "denied") return { ok: false, code: "denied" };
    if (perm !== "granted") {
      try {
        perm = await Notification.requestPermission();
      } catch (e) {
        perm = "default";
      }
    }
    if (perm !== "granted") return { ok: false, code: "denied" };

    let sub = null;
    try {
      sub = await reg.pushManager.getSubscription();
      /* 만료됐거나 키가 비어 있는 구독은 브라우저에 남아 있어도 알림이 오지 않는다.
         (그런 endpoint 에도 푸시 서비스는 한동안 200·201 을 돌려준다) */
      if (sub) {
        const st = readExpiry(sub);
        if (st.expired || st.brokenKeys) {
          try {
            await sub.unsubscribe();
          } catch (e) {
            /* 이미 만료된 구독이면 그대로 둔다 */
          }
          sub = null;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToUint8(VAPID_PUBLIC_KEY),
        });
      }
    } catch (e) {
      return { ok: false, code: "subscribe-failed", message: (e && e.message) || String(e) };
    }
    if (!sub) return { ok: false, code: "subscribe-failed" };

    const rec = recordFrom(sub);
    saveLocal(rec);
    const saved = await saveToCloud(rec);
    return { ok: true, endpoint: rec.endpoint, cloud: saved.ok, cloudCode: saved.code || null };
  }

  async function disable() {
    const sub = await current();
    const rec = localRecord();
    const endpoint = (sub && sub.endpoint) || (rec && rec.endpoint);
    if (sub) {
      try {
        await sub.unsubscribe();
      } catch (e) {
        /* 이미 만료된 구독이면 그대로 둔다 */
      }
    }
    try {
      localStorage.removeItem(LS_SUB);
    } catch (e) {
      /* 무시 */
    }
    if (endpoint && S.db && S.db.removePushSub) await S.db.removePushSub(endpoint);
    cloudState = false;
    return { ok: true };
  }

  /* ── Firestore 저장 (v2_users/{uid}.pushSubs) ──────────── */
  async function saveToCloud(rec) {
    if (!S.db || !S.db.savePushSub) return { ok: false, code: "no_db" };
    const res = await S.db.savePushSub(rec).catch((e) => ({ ok: false, code: "error", message: String(e) }));
    cloudState = !!(res && res.ok);
    return res || { ok: false };
  }

  /* 방별 알림 설정이 바뀌면 이 기기 기록의 mutes 를 서버에도 맞춘다 */
  async function syncMutes() {
    const sub = await current();
    const rec = sub ? recordFrom(sub) : localRecord();
    if (!rec || !rec.endpoint) return { ok: false, code: "no_subscription" };
    rec.mutes = mutedChannelIds();
    saveLocal(rec);
    return saveToCloud(rec);
  }

  /* ── 발송 ─────────────────────────────────────────────── */
  async function post(path, body) {
    try {
      const res = await fetch(WORKER + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      return Object.assign({ httpOk: res.ok, httpStatus: res.status }, data);
    } catch (e) {
      return { ok: false, error: "network", message: (e && e.message) || String(e) };
    }
  }

  /* 메시지 알림 수신자 — 승인된 재학생 중 그 방을 볼 수 있는 사람만.
     일반 학생은 선생님과의 1:1 방의 당사자일 때만 받는다(2026-12-16).
     '전체 톡' 채널은 모든 로그인 사용자가 목록에서 보지만 실제 대화는 학생회 전용이라,
     일반 학생에게 학생회 대화 미리보기가 알림으로 새지 않게 수신자를 걸러 낸다. */
  function canReceiveMessages(u, channel) {
    if (!u || u.status !== "approved" || u.transferred) return false;
    if (channel && S.store && S.store.participants && S.store.participants(channel).includes(u.id)) return true;
    if (u.role === "teacher") return true;
    return ["president", "vice", "admin"].indexOf(u.role) >= 0 || !!u.deptId;
  }

  function subsOf(user, channelId) {
    const list = Array.isArray(user && user.pushSubs) ? user.pushSubs : [];
    return list.filter(
      (s) =>
        s && typeof s.endpoint === "string" && s.keys && s.keys.p256dh && s.keys.auth &&
        (!channelId || !(Array.isArray(s.mutes) && s.mutes.indexOf(channelId) >= 0))
    );
  }

  /* opts.includeMe — 작성자 본인 기기에도 보낼지.
     메시지는 내가 보낸 것을 나에게 다시 알리지 않지만, 공지(전교생 발송)는
     작성자 폰에도 울려야 혼자 켜 두고 바로 확인할 수 있다. */
  function collect(users, channelId, opts = {}) {
    const seen = {};
    const out = [];
    const me = S.store && S.store.me ? S.store.me() : null;
    (users || []).forEach((u) => {
      if (!u) return;
      if (me && u.id === me.id && !opts.includeMe) return;   /* 내 메시지는 나에게 보내지 않는다 */
      subsOf(u, channelId).forEach((s) => {
        if (seen[s.endpoint]) return;
        seen[s.endpoint] = true;
        out.push({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });
      });
    });
    return out.slice(0, MAX_SUBS);
  }

  async function fanout(subs, payload) {
    if (!subs.length) return { ok: false, code: "no_subscribers" };
    /* Workers 무료 플랜은 '워커 1회 실행당 서뱄리퀘스트 50개'까지만 허용한다.
       전교생(약 400명)에게 보낼 때를 대비해 45개씩 나누어 순서대로 보낸다. */
    const BATCH = 45;
    const total = { ok: false, sent: 0, failed: 0, gone: 0, total: 0, batches: 0, results: [] };
    for (let i = 0; i < subs.length; i += BATCH) {
      const chunk = subs.slice(i, i + BATCH);
      const res = await post("/send", Object.assign({ ttl: 3600 }, payload, { subscriptions: chunk }));
      total.batches += 1;
      if (res && typeof res.sent === "number") {
        total.sent += res.sent;
        total.failed += res.failed || 0;
        total.gone += res.gone || 0;
        total.total += res.total || chunk.length;
        if (Array.isArray(res.results)) total.results = total.results.concat(res.results);
      } else {
        total.failed += chunk.length;
        total.total += chunk.length;
        if (res && res.error) total.error = res.error;
      }
    }
    total.ok = total.sent > 0;
    return total;
  }

  /* 새 메시지 — 그 방을 볼 수 있는 사람 중 나·알림 끈 기기 제외 */
  function notifyChannel(channel, msg) {
    if (!channel || !msg || !S.store) return null;
    const users = S.store.channelMembers ? S.store.channelMembers(channel) : [];
    const subs = collect(users.filter((u) => canReceiveMessages(u, channel)), channel.id);
    if (!subs.length) return null;
    const sender = S.store.user ? S.store.user(msg.userId) : null;
    const who = (sender && sender.name) || "학생회";
    const title =
      channel.type === "dm" ? who + " 님의 새 메시지"
        : channel.type === "all" && !channel.studentsOnly ? "전체 톡 새 메시지"
          : (S.store.channelTitle(channel) || "메시지") + " 새 메시지";
    return fanout(subs, {
      title,
      body: who + ": " + (S.store.messagePreview ? S.store.messagePreview(msg) : String(msg.text || "").slice(0, 160)),
      url: appUrl("/messages/" + channel.id),
      tag: "sgms-ch-" + channel.id,
      ttl: 3600,
    });
  }

  /* 공지 — 승인된 재학생 전원 + 글쓴이 본인 기기.
     일반 공지도, 중요 공지도 모두 알린다. 결과(sent·total)를 돌려주어 화면에서
     「알림 N대 발송」처럼 바로 확인할 수 있게 한다. */
  function notifyNotice(notice) {
    if (!notice || !S.store) return Promise.resolve({ ok: false, code: "no_store", sent: 0 });
    const users = S.store.approvedUsers ? S.store.approvedUsers() : [];
    const subs = collect(users, null, { includeMe: true });
    if (!subs.length) return Promise.resolve({ ok: false, code: "no_subscribers", sent: 0, total: 0 });
    const head = String(notice.title || "").replace(/\s+/g, " ").trim();
    const rest = String(notice.body || "").replace(/\s+/g, " ").trim();
    return fanout(subs, {
      title: notice.pinned ? "중요 공지 · 서울미술고등학교+" : "새 공지 · 서울미술고등학교+",
      body: rest ? `${head} · ${rest}`.slice(0, 140) : head.slice(0, 120),
      url: appUrl("/notices"),
      tag: "sgms-notice",
      ttl: 43200,
    });
  }

  /* ── 학번 한 명에게만 — 선도·벌점 당사자 알림 ────────────
     v2_users 에서 studentId 가 같고 승인된 계정의 기기로 보낸다.
     같은 학번 계정이 둘 이상이면(중복 가입) 모두에게 보낸다.
     로그인하지 않은 학번·푸시를 안 켜 둔 학생은 조용히 건너뛴다. */
  function studentsOf(studentId) {
    const id = String(studentId || "").trim();
    if (!id || !S.store || !S.store.state) return [];
    return (S.store.state.users || []).filter(
      (u) => u && String(u.studentId || "").trim() === id && u.status === "approved" && !u.transferred
    );
  }

  function notifyStudentById(studentId, payload) {
    const users = studentsOf(studentId);
    if (!users.length) return Promise.resolve({ ok: false, code: "no_user", sent: 0, total: 0 });
    /* includeMe — 내가 나에게 보내는 경우(선도부원 본인 기록)에도 울려야 한다 */
    const subs = collect(users, null, { includeMe: true });
    if (!subs.length) return Promise.resolve({ ok: false, code: "no_subscribers", sent: 0, total: 0 });
    return fanout(subs, Object.assign({ ttl: 43200 }, payload));
  }

  /* ── 결재·가입 승인 알림 (양방향) ──────────────────────
     · 서류 제출 → 승인된 선생님만 (결재는 선생님만 한다)
     · 서류 승인 → 학생회 구성원 전원 (선생님 · 일반 학생 제외)
     · 수정 요청 · 반려 → 그 문서를 쓴 사람(없으면 해당 부서원)
     · 가입 신청 · 재신청 → 승인 담당자(선생님 · 회장단 · 부장단)
     계정 id로 찾아 그 계정의 기기(pushSubs)로만 보낸다. */
  function approvedAll() {
    if (!S.store) return [];
    if (S.store.approvedUsers) return S.store.approvedUsers() || [];
    return (S.store.state && S.store.state.users) || [];
  }

  function usersByIds(ids) {
    const want = new Set((ids || []).filter(Boolean).map(String));
    if (!want.size || !S.store || !S.store.state) return [];
    /* 상태는 보지 않는다 — 가입 거절 알림은 「거절된」 신청자에게 가야 한다. */
    return (S.store.state.users || []).filter((u) => u && want.has(String(u.id)) && !u.transferred);
  }

  function notifyUserIds(ids, payload) {
    const users = usersByIds(ids);
    if (!users.length) return Promise.resolve({ ok: false, code: "no_user", sent: 0, total: 0 });
    const subs = collect(users, null, {});   /* 결재하는 사람 본인에게는 보내지 않는다 */
    if (!subs.length) return Promise.resolve({ ok: false, code: "no_subscribers", sent: 0, total: 0 });
    return fanout(subs, Object.assign({ ttl: 43200 }, payload));
  }

  /* 승인 권한자 — 선생님 · 회장단 · 부장단(부서장). 선생님 기기는 결재함(#/teacher),
     학생회는 승인 콘솔(#/admin/approvals)로 열리게 나눠 보낸다.
     지금은 가입 신청·재신청 알림만 쓴다 — 서류 제출은 notifyDocSubmitted(선생님만). */
  function isApprover(u) {
    if (!u || u.status !== "approved" || u.transferred) return false;
    if (["president", "vice", "admin", "teacher"].includes(u.role)) return true;
    return !!(S.store && S.store.isDeptHead && S.store.isDeptHead(u));
  }

  function notifyApprovers(payload) {
    const approvers = approvedAll().filter(isApprover);
    if (!approvers.length) return Promise.resolve({ ok: false, code: "no_approver", sent: 0, total: 0 });
    const teachers = approvers.filter((u) => u.role === "teacher");
    const others = approvers.filter((u) => u.role !== "teacher");
    const one = (list, url) => {
      /* 제출한 본인(부장단 겸임)에게는 보내지 않는다 */
      const subs = collect(list, null, {});
      if (!subs.length) return Promise.resolve({ ok: false, code: "no_subscribers", sent: 0, total: 0 });
      return fanout(subs, Object.assign({}, payload, { url }));
    };
    const jobs = [];
    if (teachers.length) jobs.push(one(teachers, appUrl("/teacher")));
    if (others.length) jobs.push(one(others, appUrl("/admin/approvals")));
    return Promise.all(jobs).then((rs) => rs.reduce(
      (acc, r) => ({ ok: acc.ok || !!(r && r.ok), sent: acc.sent + ((r && r.sent) || 0), total: acc.total + ((r && r.total) || 0) }),
      { ok: false, sent: 0, total: 0 }
    ));
  }

  /* 서류 제출 — 승인된 선생님에게만. 회장단·부장단(학생)에게는 가지 않는다.
     결재를 선생님만 하므로 알림도 선생님 기기로만 보내고, 제출한 본인 기기는 뺀다. */
  function notifyDocSubmitted(payload) {
    const teachers = approvedAll().filter(
      (u) => u && u.role === "teacher" && u.status === "approved" && !u.transferred
    );
    if (!teachers.length) return Promise.resolve({ ok: false, code: "no_teacher", sent: 0, total: 0 });
    const subs = collect(teachers, null, {});
    if (!subs.length) return Promise.resolve({ ok: false, code: "no_subscribers", sent: 0, total: 0 });
    return fanout(subs, Object.assign({ ttl: 43200 }, payload, { url: appUrl("/teacher") }));
  }

  /* 서류 승인 — 학생회 구성원 전원(승인된 학생회 학생)에게.
     선생님과 일반 학생에게는 가지 않고, 결재한 선생님 기기·승인한 본인 기기도 뺀다. */
  function notifyCouncilApproved(payload) {
    const list = (S.store && S.store.councilMembers ? S.store.councilMembers() : []).filter(
      (u) => u && u.status === "approved" && !u.transferred && u.role !== "teacher"
    );
    if (!list.length) return Promise.resolve({ ok: false, code: "no_council", sent: 0, total: 0 });
    const subs = collect(list, null, {});
    if (!subs.length) return Promise.resolve({ ok: false, code: "no_subscribers", sent: 0, total: 0 });
    return fanout(subs, Object.assign({ ttl: 43200 }, payload));
  }

  /* 교사 전체 — 결재 요청 */
  function notifyTeachers(payload) {
    const teachers = approvedAll().filter((u) => u.role === "teacher" && u.status === "approved" && !u.transferred);
    if (!teachers.length) return Promise.resolve({ ok: false, code: "no_teacher", sent: 0, total: 0 });
    const subs = collect(teachers, null, { includeMe: true });
    if (!subs.length) return Promise.resolve({ ok: false, code: "no_subscribers", sent: 0, total: 0 });
    return fanout(subs, Object.assign({ ttl: 43200 }, payload));
  }

  /* ── 우산 반납 독촉 ─────────────────────────────────────
     단계는 store.umbrellaDueInfo 가 정한다(반납일 · 연체1 · 연체2 · 연체3+).
     문구는 단계마다 고정 — 급할수록 더 강하게 간다. */
  function umbrellaStageMessage(u, info) {
    const n = u && u.number;
    if (!info || !info.stage) return null;
    if (info.stage === "due") {
      return {
        stage: "due",
        title: "☂️ [우산 반납 안내]",
        body: `${n}번 우산 반납일입니다! 오늘 안에 꼭 반납해 주세요.`,
      };
    }
    if (info.stage === "over1") {
      return {
        stage: "over1",
        title: "⚠️ [우산 연체 1일]",
        body: `${n}번 우산이 연체되었습니다! 즉시 반납하지 않으면 30일 대여 제한이 적용됩니다.`,
      };
    }
    if (info.stage === "over2") {
      return {
        stage: "over2",
        title: "🚨 [우산 연체 2일 경고]",
        body: `${n}번 우산 미반납 중! 오늘 중 반납하지 않으면 선도부·학생부 확인 대상이 됩니다.`,
      };
    }
    return {
      stage: "over3",
      title: `⛔ [최종 경고 · ${info.overdue}일 연체]`,
      body: `${n}번 우산 장기 미반납! 지금 즉시 반납하세요. 지연 시 30일 이용 정지 및 선도 처리됩니다.`,
    };
  }

  /* 대여 중이면서 오늘이 반납일이거나 연체인 우산 — 오늘 이미 독촉한 건은 뺀다.
     (연체 중이면 날짜가 바뀌는 순간 다시 대상이 된다) */
  function umbrellaReminderTargets() {
    if (!S.store || !S.store.umbrellaList) return [];
    const today = U.ymd(new Date());
    const out = [];
    S.store.umbrellaList().forEach((u) => {
      if (!u || u.status !== "rent") return;
      const info = S.store.umbrellaDueInfo(u);
      const msg = umbrellaStageMessage(u, info);
      if (!msg) return;
      if (u.lastRemindedYmd === today) return;
      out.push({
        umbrella: u,
        info,
        message: Object.assign(msg, { text: `${msg.title} ${msg.body}` }),
        student: studentsOf(u.studentId)[0] || null,
        studentId: String(u.studentId || "").trim(),
        name: u.name || "",
      });
    });
    return out;
  }

  /* 한 건 — 그 학생 기기로 보내고 오늘 날짜를 남긴다(하루 한 번).
     푸시를 안 켜 둔 학생은 보내지 못하지만 오늘 자체는 '시도함'으로 남겨,
     버튼을 누를 때마다 같은 실패를 되풀이하지 않는다. 다음 날 다시 대상이 된다. */
  async function notifyUmbrellaOverdue(umbrella, studentUser) {
    if (!umbrella) return { ok: false, code: "no_umbrella", sent: 0 };
    const info = S.store.umbrellaDueInfo(umbrella);
    const msg = umbrellaStageMessage(umbrella, info);
    if (!msg) return { ok: false, code: "not_due", sent: 0 };
    const today = U.ymd(new Date());
    const users = studentUser ? [studentUser] : studentsOf(umbrella.studentId);
    const subs = users.length ? collect(users, null, { includeMe: true }) : [];
    let res;
    if (!users.length) res = { ok: false, code: "no_user", sent: 0 };
    else if (!subs.length) res = { ok: false, code: "no_subscribers", sent: 0 };
    else {
      res = await fanout(subs, {
        title: msg.title,
        body: msg.body,
        url: appUrl("/umbrella"),
        tag: "sgms-umb-" + umbrella.number,
        ttl: 43200,
      });
    }
    if (res && (res.sent > 0 || res.code === "no_user" || res.code === "no_subscribers")) {
      umbrella.lastRemindedYmd = today;
      umbrella.lastRemindStatus = res.sent > 0 ? "sent" : res.code === "no_user" ? "no-user" : "no-subs";
      if (S.store.save) S.store.save();
    }
    return Object.assign({ code: null, stage: msg.stage, text: `${msg.title} ${msg.body}` }, res || {});
  }

  /* 오늘 대상 전원에게 순서대로 — 한 명씩 보내 다음 사람에게 가지 않도록.
     결과: 대상 수 · 발송(기기) 수 · 건너뜀(미가입·푸시 미등록) 수 */
  async function sendUmbrellaReminders(opts = {}) {
    if (!S.store) return { ok: false, code: "no_store", targets: 0, sent: 0, skipped: 0, results: [] };
    if (S.store.syncUmbrellaOverdue) S.store.syncUmbrellaOverdue();
    const targets = umbrellaReminderTargets();
    const results = [];
    let sent = 0;
    let skipped = 0;
    for (const t of targets) {
      const r = await notifyUmbrellaOverdue(t.umbrella, t.student).catch((e) => ({
        ok: false, code: "error", message: (e && e.message) || String(e), sent: 0,
      }));
      if (r && r.sent > 0) sent += r.sent;
      else skipped += 1;
      results.push({
        studentId: t.studentId,
        name: t.name,
        number: t.umbrella.number,
        stage: t.message.stage,
        text: t.message.text,
        ok: !!(r && r.sent > 0),
        sent: (r && r.sent) || 0,
        code: (r && r.code) || null,
      });
    }
    const out = {
      ok: sent > 0,
      code: targets.length ? (sent > 0 ? null : "no_delivery") : "no_targets",
      targets: targets.length,
      sent,
      skipped,
      remindedAt: U.ymd(new Date()),
      results,
    };
    lastUmbrellaResult = out;
    if (opts.silent !== true) {
      console.info("[SGMS] 우산 독촉 알림", out.targets, "건 · 발송", out.sent, "대 · 건너뜀", out.skipped);
    }
    return out;
  }

  /* 선도부·회장단이 우산/선도 화면을 열 때 — 오늘 아직 안 보낸 건이 있으면 한 번만.
     같은 화면을 여러 번 다시 그려도 하루 한 번을 넘기지 않는다. */
  let autoRanYmd = null;
  async function autoUmbrellaReminders() {
    const today = U.ymd(new Date());
    if (autoRanYmd === today) return { ok: false, code: "already_ran", targets: 0, sent: 0, skipped: 0, results: [] };
    autoRanYmd = today;
    return sendUmbrellaReminders({ silent: true });
  }

  /* 이 기기로 테스트 — 구독만 있으면 Firestore 없이도 동작한다.

     예전에는 푸시 서비스가 200·201 을 돌려주면 "보냈어요"라고 알렸는데,
     그건 '접수됐다'는 뜻일 뿐이라 브라우저가 복호화·표시에 실패하면
     아무 일도 일어나지 않는다. 이제는 서비스 워커가 남긴 도착 기록을 기다려
     정말 이 기기에 왔는지(delivered)까지 확인해서 돌려준다. */
  async function sendTest() {
    if (!supported()) return { ok: false, code: "unsupported" };
    if (isIos() && !isStandalone()) return { ok: false, code: "ios-needs-home" };
    if (!("Notification" in window) || Notification.permission !== "granted") {
      return { ok: false, code: "denied", permission: "Notification" in window ? Notification.permission : "unsupported" };
    }
    const reg = await registration();
    if (!reg || !reg.pushManager) return { ok: false, code: "unsupported" };

    let sub = await current();
    let resubscribed = false;
    if (sub) {
      const st = readExpiry(sub);
      if (st.expired || st.brokenKeys) {
        try {
          await sub.unsubscribe();
        } catch (e) {
          /* 무시 */
        }
        sub = null;
      }
    }
    if (!sub) {
      /* 알림을 끈 적이 있거나 구독이 만료·손상된 상태 — 이 자리에서 다시 등록한다.
         localStorage 기록만 믿고 죽은 endpoint 로 보내면 201 이 와도 아무 일도 없다. */
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToUint8(VAPID_PUBLIC_KEY),
        });
        resubscribed = true;
      } catch (e) {
        return { ok: false, code: "subscribe-failed", message: (e && e.message) || String(e) };
      }
      if (!sub) return { ok: false, code: "no_subscription" };
      saveLocal(recordFrom(sub));
    }

    const j = typeof sub.toJSON === "function" ? sub.toJSON() : sub;
    if (!j || !j.endpoint || !j.keys || !j.keys.p256dh || !j.keys.auth) {
      return { ok: false, code: "no_subscription" };
    }
    const sentAt = Date.now();
    const res = await post("/send", {
      title: "서울미술고등학교+ 알림 테스트",
      body: "이 알림이 잠금화면에 보이면 설정이 끝났어요.",
      url: appUrl("/home"),
      /* 테스트마다 태그를 새로 준다 — 같은 태그면 브라우저가 '교체'로 처리해
         데스크톱에서 배너 없이 조용히 넘어갈 수 있다. */
      tag: "sgms-test-" + sentAt,
      ttl: 300,
      subscriptions: [{ endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } }],
    });
    const one = res && res.results && res.results[0];
    const accepted = !!(one && (one.status === 200 || one.status === 201));
    const receipt = accepted ? await waitForReceipt(sentAt - 1500, 8000) : null;
    let transport = null;
    if (accepted && !(receipt && receipt.ok)) {
      /* 내용 있는 푸시가 확인되지 않았다. 이 기기가 푸시 자체를 못 받는 것인지,
         받았는데 내용을 못 푸는 것인지 가르기 위해 본문 없는 푸시를 한 번 더 보낸다. */
      transport = await probeTransport(sub);
    }
    return Object.assign({}, res, {
      accepted: accepted,
      delivered: !!(receipt && receipt.ok),
      receipt: receipt,
      transport: transport,
      resubscribed: resubscribed,
      endpoint: j.endpoint,
    });
  }

  /* 본문 없는 푸시로 '이 기기가 푸시를 받는지'만 확인한다(원인 구분용).
     서비스 워커는 본문이 없으면 기본 문구로 알림을 띄우고 receipt 에 payload:false 를 남긴다. */
  async function probeTransport(sub) {
    const j = sub && typeof sub.toJSON === "function" ? sub.toJSON() : sub;
    if (!j || !j.endpoint) return { ok: false, code: "no_subscription", received: false };
    const sentAt = Date.now();
    const res = await post("/send", { noPayload: true, ttl: 120, subscriptions: [{ endpoint: j.endpoint }] });
    const one = res && res.results && res.results[0];
    const accepted = !!(one && (one.status === 200 || one.status === 201));
    const receipt = accepted ? await waitForReceipt(sentAt - 1500, 8000) : null;
    return { accepted: accepted, received: !!(receipt && receipt.at), receipt: receipt };
  }

  /* ── 가입·로그인 직후 이어 붙이기 ─────────────────────────
     회원가입 화면에서 「푸시 알림 받기」를 켠 기기는 그 순간 구독이 만들어지지만,
     그때는 아직 계정이 없어 서버(v2_users.pushSubs)에 올리지 못한다.
     가입·로그인이 끝난 지금 그 구독을 이 계정에 붙인다.
       · 권한이 이미 허용돼 있으면 다시 묻지 않고 구독만 맞춘다.
       · 권한 창을 스스로 띄우지는 않는다 — 가입할 때 켜 두지 않은 사람에게는 아무것도 하지 않는다.
       · 아이폰 Safari(홈 화면 앱 아님)·미지원 브라우저는 조용히 건너뛴다. */
  async function resumeAfterAuth() {
    if (!supported()) return { ok: false, code: "unsupported" };
    if (isIos() && !isStandalone()) return { ok: false, code: "ios-needs-home" };
    const perm = "Notification" in window ? Notification.permission : "unsupported";
    if (perm === "denied") return { ok: false, code: "denied" };
    if (perm !== "granted") return { ok: false, code: "needs-permission" };
    if (!consent() && !localRecord()) return { ok: false, code: "no-consent" };
    return enable();
  }

  /* 앱을 열 때마다: 이 기기 구독이 아직 살아 있으면 서버 기록도 맞춘다
     (브라우저가 endpoint를 바꾼 경우 스스로 복구된다) */
  async function autosync() {
    if (!supported()) return { ok: false, code: "unsupported" };
    const sub = await current();
    if (!sub) return { ok: false, code: "no_subscription" };
    const rec = recordFrom(sub);
    saveLocal(rec);
    const me = S.store && S.store.me ? S.store.me() : null;
    if (!me) return { ok: false, code: "no_user" };
    const row = Array.isArray(me.pushSubs) ? me.pushSubs.find((s) => s && s.endpoint === rec.endpoint) : null;
    const same = row && JSON.stringify(row.mutes || []) === JSON.stringify(rec.mutes || []);
    if (same) return { ok: true, skipped: true };
    return saveToCloud(rec);
  }

  /* 로그아웃 — 이 기기 구독을 계정에서 떼어 낸다.
     같이 쓰는 기기에서 로그아웃한 뒤에도 그 사람의 알림이 계속 오지 않도록.
     브라우저 구독 자체는 남겨 두어, 다시 로그인해 켜면 한 번에 붙는다. */
  async function forgetDevice() {
    const sub = await current();
    const rec = localRecord();
    const endpoint = (sub && sub.endpoint) || (rec && rec.endpoint);
    if (endpoint && S.db && S.db.removePushSub) {
      try {
        await S.db.removePushSub(endpoint);
      } catch (e) {
        /* 이미 로그아웃됐거나 권한이 없으면 무시 — 다음 로그인 때 정리된다 */
      }
    }
    try {
      localStorage.removeItem(LS_SUB);
    } catch (e) {
      /* 무시 */
    }
    return { ok: true };
  }

  /* ── 상태 ─────────────────────────────────────────────── */
  async function status() {
    const sub = await current();
    const rec = localRecord();
    const endpoint = (sub && sub.endpoint) || (rec && rec.endpoint) || "";
    const me = S.store && S.store.me ? S.store.me() : null;
    const inDoc = me && Array.isArray(me.pushSubs)
      ? me.pushSubs.some((s) => s && s.endpoint === endpoint) : false;
    return {
      supported: supported(),
      ios: isIos(),
      standalone: isStandalone(),
      permission: ("Notification" in window) ? Notification.permission : "unsupported",
      subscribed: !!endpoint,
      endpoint,
      cloud: inDoc || cloudState === true,
      device: deviceName(),
      lastReceipt: await readReceipt(),
    };
  }

  /* ── 설정 모달 ─────────────────────────────────────────── */
  function statusCard(st) {
    const on = st.subscribed;
    const label = on ? "켜짐" : "꺼짐";
    const sub = on ? `${st.device}에서 알림을 받고 있어요` : "이 기기는 아직 알림을 받지 않아요";
    return `
      <div class="push-state ${on ? "on" : "off"}">
        <span class="dot"></span>
        <div class="grow">
          <div class="push-state-title">${label}</div>
          <div class="push-state-sub">${U.esc(sub)}</div>
        </div>
        ${on ? `<span class="badge badge-neutral">${U.esc(st.device)}</span>` : ""}
      </div>`;
  }

  function guideHtml(st) {
    if (!st.supported) {
      return `<div class="callout">${S.icon ? S.icon("info") : ""}<div>이 브라우저는 실시간 알림을 지원하지 않아요. 아이폰은 iOS 16.4 이상 Safari에서 <b>홈 화면에 추가</b>한 뒤 열어 주세요.</div></div>`;
    }
    if (st.ios && !st.standalone) {
      return `<div class="callout callout-warn">${S.icon ? S.icon("info") : ""}<div>
        <b>아이폰은 홈 화면에 추가한 앱에서만 알림을 받을 수 있어요.</b>
        <ol class="push-steps">
          <li>Safari에서 이 페이지를 연 뒤 아래 <b>공유</b> 버튼을 눌러요.</li>
          <li><b>홈 화면에 추가</b>를 선택해요.</li>
          <li>홈 화면의 <b>서울미술고등학교+</b> 아이콘으로 다시 열어 주세요.</li>
          <li>이 화면에서 <b>실시간 푸시 켜기</b>를 누르면 끝나요.</li>
        </ol>
      </div></div>`;
    }
    if (st.permission === "denied") {
      return `<div class="callout callout-warn">${S.icon ? S.icon("alert") : ""}<div>브라우저에서 이 앱의 알림이 차단되어 있어요. 주소창 옆 자물쇠(또는 설정 &gt; 알림)에서 <b>알림 허용</b>으로 바꾼 뒤 다시 시도해 주세요.</div></div>`;
    }
    if (st.subscribed && !st.cloud) {
      return `<div class="callout">${S.icon ? S.icon("info") : ""}<div>지금은 <b>이 기기로만</b> 테스트할 수 있어요. 다른 기기로 보내는 알림은 서버 저장 권한이 열리면 함께 켜져요.</div></div>`;
    }
    return "";
  }

  /* 이 기기 진단 한 줄 — 크롬·엣지에서 알림이 조용히 사라질 때 원인을 짚기 위한
     최소 정보(관리자 화면에 보여 줄 개인정보는 없다: 권한 상태·마지막 도착 시각·오류). */
  function two(n) {
    return String(n).padStart(2, "0");
  }

  function deviceDiagHtml(st) {
    const perm =
      st.permission === "granted" ? "허용"
        : st.permission === "denied" ? "차단"
          : st.permission === "unsupported" ? "지원 안 함" : "아직 묻지 않음";
    const r = st.lastReceipt;
    let last = "이 기기에서 받은 푸시 기록이 없어요";
    if (r && r.at) {
      const d = new Date(Number(r.at));
      const when = two(d.getMonth() + 1) + "/" + two(d.getDate()) + " " + two(d.getHours()) + ":" + two(d.getMinutes());
      last = r.ok
        ? when + " 푸시 도착 · 표시 성공" + (r.recovered ? " (간단한 옵션으로 표시)" : "")
        : when + " 푸시 도착 · 표시 실패" + (r.error ? " — " + r.error : "");
    }
    return `<div class="helper mt-8">이 기기 진단 · 알림 권한 <b>${U.esc(perm)}</b> · ${U.esc(last)}</div>`;
  }

  function bodyHtml(st) {
    const canEnable = st.supported && !(st.ios && !st.standalone) && st.permission !== "denied";
    const canTest = st.permission === "granted";
    const testBtn = canTest
      ? `<button type="button" class="btn btn-block" data-action="push-test">${S.icon ? S.icon("send") : ""} 내 기기로 푸시 테스트 보내기</button>`
      : `<div class="helper">지금은 이 사이트의 알림이 브라우저에서 차단되어 있어 테스트할 수 없어요. 위 안내대로 <b>허용</b>으로 바꾸고 새로고침해 주세요.</div>`;
    const buttons = st.subscribed
      ? `${testBtn}
         <button type="button" class="btn btn-secondary btn-block mt-8" data-action="push-toggle" data-arg="off">알림 끄기</button>`
      : `<button type="button" class="btn btn-block" data-action="push-toggle" data-arg="on" ${canEnable ? "" : "disabled"}>${S.icon ? S.icon("bell") : ""} 실시간 푸시 알림 켜기</button>`;
    return `
      <div class="push-panel">
        ${statusCard(st)}
        ${guideHtml(st)}
        <div class="push-actions">${buttons}</div>
        <ul class="push-notes">
          <li>앱을 닫아도 새 메시지·중요 공지를 잠금화면과 알림센터로 알려 드려요.</li>
          <li>방마다 오는 알림은 대화 정보에서 방별로 끌 수 있어요.</li>
          <li>알림은 이 기기마다 따로 켜요. 아이폰·맥·안드로이드 각각 켜면 모두 받아요.</li>
        </ul>
        ${deviceDiagHtml(st)}
      </div>`;
  }

  async function openSettings() {
    const st = await status();
    panelEntry = UI.modal({
      title: "실시간 푸시 알림",
      desc: "앱을 닫아도 오는 알림",
      body: `<div id="pushPanel">${bodyHtml(st)}</div>`,
      footer: `<button type="button" class="btn btn-secondary" data-modal-close="1">닫기</button>`,
    });
    return panelEntry;
  }

  async function refreshPanel() {
    if (!panelEntry || !panelEntry.wrap || !document.body.contains(panelEntry.wrap)) return;
    const box = panelEntry.wrap.querySelector("#pushPanel");
    if (!box) return;
    const st = await status();
    box.innerHTML = bodyHtml(st);
  }

  /* ── 알림 안내 카드 (가입 승인 대기 화면 · 학생 홈) ──────────
     승인 대기 화면은 화면을 그리는 함수가 동기라서 status() 처럼
     navigator.serviceWorker.ready 를 기다릴 수 없다. 구독 여부는
     enable()·autosync() 가 이 기기에 남기는 기록(localStorage sgms.push.sub)으로
     바로 판별한다 — 그 기록은 켜기·끄기·자동 맞춤과 함께 움직인다. */
  const LS_NUDGE = "sgms.push.nudge.closed";

  const ic = (name) => (S.icon ? S.icon(name) : "");

  function quickStatus() {
    const rec = localRecord();
    return {
      supported: supported(),
      ios: isIos(),
      standalone: isStandalone(),
      permission: "Notification" in window ? Notification.permission : "unsupported",
      subscribed: !!(rec && rec.endpoint),
      endpoint: (rec && rec.endpoint) || "",
      cloud: false,
      device: deviceName(),
    };
  }

  /* 학생 홈 배너를 닫았는지 — 한 번 닫으면 다시 띄우지 않는다. */
  function nudgeClosed() {
    try {
      return localStorage.getItem(LS_NUDGE) === "1";
    } catch (e) {
      return false;
    }
  }
  function closeNudge() {
    try {
      localStorage.setItem(LS_NUDGE, "1");
    } catch (e) {
      /* 무시(시크릿 모드) */
    }
  }

  /* 아이폰·아이패드 Safari 순서 — 공유 버튼(네모에 위쪽 화살표)을 그림으로 짚어 준다 */
  function iosStepsHtml() {
    return `<ol class="np-steps">
      <li><span class="np-n">1</span><span>Safari 아래(또는 위)의 <b>공유 버튼</b><span class="np-share">${ic("upload")}</span>을 눌러요.</span></li>
      <li><span class="np-n">2</span><span>목록을 아래로 내려 <b>홈 화면에 추가</b>를 골라요.</span></li>
      <li><span class="np-n">3</span><span>홈 화면에 생긴 <b>서울미술고등학교+</b> 아이콘으로 다시 열어 로그인해요.</span></li>
    </ol>`;
  }

  /* 승인 대기 화면 카드 — 이 기기 상태에 따라 네 가지로 나뉜다. */
  function pendingCardHtml(st) {
    const s = st || quickStatus();

    /* ① 아이폰·아이패드 Safari(홈 화면 앱 아님) — 추가해야 알림을 켤 수 있다 */
    if (s.ios && !s.standalone) {
      return `<div class="np-card is-steps">
        <div class="np-head">
          <span class="np-ic">${ic("bell")}</span>
          <div class="np-text">
            <div class="np-title">알림을 받으려면 홈 화면에 추가해 주세요</div>
            <div class="np-sub">승인 완료 · 공지 · 메시지 알림은 아이폰에서 <b>홈 화면에 추가한 앱</b>에만 와요. 1분이면 끝나요.</div>
          </div>
        </div>
        ${iosStepsHtml()}
        <div class="np-foot">${ic("checkCircle")}<span>승인되기 전에 미리 추가해 두면 승인되는 즉시 알림이 와요.</span></div>
      </div>`;
    }

    /* ② 알림 자체를 지원하지 않는 브라우저 (iOS 16.4 미만 등) */
    if (!s.supported) {
      return `<div class="np-card is-note">
        <div class="np-head">
          <span class="np-ic">${ic("info")}</span>
          <div class="np-text">
            <div class="np-title">이 브라우저에서는 알림을 켤 수 없어요</div>
            <div class="np-sub">아이폰은 iOS 16.4 이상 Safari에서 홈 화면에 추가하면 알림을 받을 수 있어요. 승인 결과는 앱을 열면 바로 보여요.</div>
          </div>
        </div>
      </div>`;
    }

    /* ③ 브라우저에서 알림을 차단해 둔 경우 */
    if (s.permission === "denied") {
      return `<div class="np-card is-note">
        <div class="np-head">
          <span class="np-ic">${ic("alert")}</span>
          <div class="np-text">
            <div class="np-title">알림이 차단되어 있어요</div>
            <div class="np-sub">브라우저 설정에서 이 앱의 알림을 <b>허용</b>으로 바꾼 뒤 다시 켜 주세요.</div>
          </div>
        </div>
        <div class="np-actions"><button type="button" class="btn btn-secondary btn-sm btn-block" data-action="push-settings">설정 방법 보기</button></div>
      </div>`;
    }

    /* ④ 이미 이 기기에서 켜 둔 경우 */
    if (s.subscribed) {
      return `<div class="np-card is-done">
        <div class="np-head">
          <span class="np-ic">${ic("checkCircle")}</span>
          <div class="np-text">
            <div class="np-title">이 기기에서 알림을 받을 준비가 됐어요</div>
            <div class="np-sub">승인 완료 · 공지 · 메시지가 ${U.esc(s.device)} 잠금화면과 알림센터로 와요.</div>
          </div>
        </div>
      </div>`;
    }

    /* ⑤ 아직 안 켠 기기 — 한 번 누르면 끝 */
    return `<div class="np-card is-action">
      <div class="np-head">
        <span class="np-ic">${ic("bell")}</span>
        <div class="np-text">
          <div class="np-title">실시간 알림을 켜 두세요</div>
          <div class="np-sub">승인되면 바로 알려드려요. 공지 · 메시지도 앱을 닫아 둔 채로 받아요.</div>
        </div>
      </div>
      <div class="np-actions"><button type="button" class="btn btn-block" data-action="push-enable">${ic("bell")} 실시간 알림 켜기</button></div>
    </div>`;
  }

  /* 학생 홈 한 줄 배너 — 승인된 계정이 알림을 모른 채 지나가지 않게.
     이미 켰거나 닫았으면 아무것도 그리지 않는다. */
  function nudgeHtml() {
    if (nudgeClosed()) return "";
    const s = quickStatus();
    if (s.subscribed) return "";

    let text = "";
    let sub = "";
    let action = "";
    let label = "";
    if (s.ios && !s.standalone) {
      text = "홈 화면에 추가하고 알림 받기";
      sub = "아이폰은 홈 화면에 추가한 앱에서만 알림이 와요";
      action = "push-install-guide";
      label = "방법 보기";
    } else if (s.supported && s.permission !== "denied") {
      text = "실시간 알림을 켜 두세요";
      sub = "공지 · 승인 결과를 잠금화면으로 알려 드려요";
      action = "push-enable";
      label = "켜기";
    } else {
      return "";
    }

    return `<div class="push-nudge">
      <span class="pn-ic">${ic("bell")}</span>
      <span class="pn-text"><b>${U.esc(text)}</b><span>${U.esc(sub)}</span></span>
      <button type="button" class="pn-go" data-action="${action}">${U.esc(label)}</button>
      <button type="button" class="pn-x" data-action="push-nudge-close" aria-label="알림 안내 닫기">${ic("x")}</button>
    </div>`;
  }

  /* 아이폰 홈 화면 추가 안내 — 학생 홈 배너의 「방법 보기」.
     설정 모달(상태 카드 + 켜기 버튼)은 아직 추가하지 않은 사람에게는 "꺼짐"부터 보여
     헷갈리므로, 추가 순서만 담은 짧은 안내를 따로 연다. */
  function openInstallGuide() {
    return UI.modal({
      title: "홈 화면에 추가",
      desc: "아이폰 · 아이패드는 홈 화면에 추가한 앱에서만 알림을 받아요.",
      body: `<div class="push-panel">
        <div class="np-card is-steps" style="margin:0">
          <div class="np-head">
            <span class="np-ic">${ic("bell")}</span>
            <div class="np-text">
              <div class="np-title">승인 · 공지 알림을 잠금화면으로 받기</div>
              <div class="np-sub">아래 순서대로 하면 1분이면 끝나요.</div>
            </div>
          </div>
          ${iosStepsHtml()}
        </div>
        <ul class="push-notes">
          <li>홈 화면에 추가한 앱은 Safari와 저장 공간이 따로라, 처음 한 번은 다시 로그인해야 해요.</li>
          <li>추가한 뒤 앱을 열어 <b>실시간 알림 켜기</b>를 한 번 누르면 끝나요.</li>
        </ul>
      </div>`,
      footer: `<button type="button" class="btn btn-block" data-modal-close="1">확인</button>`,
    });
  }

  /* ── 메뉴 라벨 ─────────────────────────────────────────── */
  async function menuLabel() {
    const st = await status().catch(() => null);
    return st && st.subscribed ? "실시간 푸시 알림 · 켜짐" : "실시간 푸시 알림 켜기";
  }

  S.push = {
    workerUrl: WORKER,
    publicKey: VAPID_PUBLIC_KEY,
    supported,
    isIos,
    isStandalone,
    deviceName,
    status,
    openSettings,
    refreshPanel,
    enable,
    disable,
    autosync,
    resumeAfterAuth,
    consent,
    setConsent,
    forgetDevice,
    sendTest,
    syncMutes,
    quickStatus,
    pendingCardHtml,
    nudgeHtml,
    openInstallGuide,
    nudgeClosed,
    closeNudge,
    notifyChannel,
    notifyNotice,
    notifyStudentById,
    notifyUserIds,
    notifyApprovers,
    notifyTeachers,
    notifyDocSubmitted,
    notifyCouncilApproved,
    notifyUmbrellaOverdue,
    sendUmbrellaReminders,
    autoUmbrellaReminders,
    umbrellaReminderTargets,
    umbrellaStageMessage,
    umbrellaResult() { return lastUmbrellaResult; },
    appUrl,
  };
})();
