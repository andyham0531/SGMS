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
  const MAX_SUBS = 240;          // Worker 한 요청 상한(500) 안에서 여유 있게
  const MAX_DEVICES = 4;         // 한 사람이 등록할 수 있는 기기 수

  let panelEntry = null;         // 열려 있는 설정 모달
  let cloudState = null;         // 마지막 Firestore 저장 결과(null=모름)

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

  /* 메시지(v2_messages)는 학생회만 읽을 수 있다(보안 규칙 isCouncil).
     '전체 공지' 채널은 모든 로그인 사용자가 목록에서 보지만 실제 대화는 학생회 전용이라,
     일반 학생에게 학생회 대화 미리보기가 알림으로 새지 않게 수신자를 걸러 낸다. */
  function canReceiveMessages(u) {
    if (!u || u.status !== "approved" || u.transferred) return false;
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
    const subs = collect(users.filter(canReceiveMessages), channel.id);
    if (!subs.length) return null;
    const sender = S.store.user ? S.store.user(msg.userId) : null;
    const who = (sender && sender.name) || "학생회";
    const title =
      channel.type === "dm" ? who + " 님의 새 메시지"
        : channel.type === "all" ? "전체 공지 새 메시지"
          : (S.store.channelTitle(channel) || "메시지") + " 새 메시지";
    return fanout(subs, {
      title,
      body: who + ": " + String(msg.text || "").slice(0, 160),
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

  /* 이 기기로 테스트 — 구독만 있으면 Firestore 없이도 동작 */
  async function sendTest() {
    const sub = await current();
    const j = sub && typeof sub.toJSON === "function" ? sub.toJSON() : sub;
    const rec = localRecord();
    const endpoint = (j && j.endpoint) || (rec && rec.endpoint);
    const keys = (j && j.keys) || (rec && rec.keys);
    if (!endpoint || !keys || !keys.p256dh) return { ok: false, code: "no_subscription" };
    const res = await post("/send", {
      title: "서울미술고등학교+ 알림 테스트",
      body: "이 알림이 잠금화면에 보이면 설정이 끝났어요.",
      url: appUrl("/home"),
      tag: "sgms-test",
      ttl: 300,
      subscriptions: [{ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }],
    });
    return res;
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

  function bodyHtml(st) {
    const canEnable = st.supported && !(st.ios && !st.standalone) && st.permission !== "denied";
    const buttons = st.subscribed
      ? `<button type="button" class="btn btn-block" data-action="push-test">${S.icon ? S.icon("send") : ""} 내 기기로 푸시 테스트 보내기</button>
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
    appUrl,
  };
})();
