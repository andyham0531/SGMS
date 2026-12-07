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
    notifyChannel,
    notifyNotice,
    appUrl,
  };
})();
