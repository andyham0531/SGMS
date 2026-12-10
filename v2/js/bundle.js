/* 서울미술고등학교+ v2 — 번들 JS (build.py로 생성, 원본은 js/ 개별 파일) */
/* ===== js/db.js ===== */
/* ============================================================
   SGMS v2 — Firebase 연동 계층 (실서비스)

   · Firebase v11 modular SDK (gstatic ESM)를 동적으로 불러온다.
     → index.html은 일반 script로 이 파일만 먼저 읽으면 된다.
   · 학번 + 비밀번호 로그인/가입 (Firebase 이메일/비밀번호에 내부 이메일로 매핑)
   · Firestore `v2_*` 컬렉션과 실시간(onSnapshot) 동기화
   · 이미지(포스터·학생증 인증)는 Storage 없이 Firestore 문서 안에
     브라우저에서 350KB 이하 JPEG로 압축해 넣는다(0원 Spark 유지).
   · Firebase Storage는 쓰지 않는다.

   데이터 매핑(SCHEMA)은 앱 상태(app_state)와 Firestore 문서를 잇는다.
     list  : [{id, ...}]        → 문서 1개 / 항목
     map   : {key: 값}          → 키별 문서 1개 ({value})
     msgs  : {channelId: [msg]} → 메시지 1개 / 문서 (id = 채널__메시지)
     doc   : 객체 1개           → 고정 문서 1개
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const VERSION = "11.9.1";
  const BASE = "https://www.gstatic.com/firebasejs/" + VERSION + "/";

  /* 기존 SGMS와 같은 Firebase 프로젝트(sgms-cdd40)의 웹 설정 */
  const CONFIG = {
    apiKey: "AIzaSyAY8lTf9ubAbSzjZ-iqlfFTaC7oAnRv8lg",
    authDomain: "sgms-cdd40.firebaseapp.com",
    projectId: "sgms-cdd40",
    storageBucket: "sgms-cdd40.firebasestorage.app",
    messagingSenderId: "414165913171",
    appId: "1:414165913171:web:d8f5e87538f6ab6b49c0a6",
  };

  /* 계정은 학번 + 비밀번호. Firebase Auth에는 학번을 내부 이메일로 매핑해 넣는다.
     선생님은 실제 이메일을 그대로 Auth 계정 이메일로 쓴다(인증코드 없이 관리자 승인). */
  const AUTH_DOMAIN = "seoulart.local";
  const emailForStudentId = (studentId) => String(studentId || "").replace(/\D/g, "").slice(0, 5) + "@" + AUTH_DOMAIN;
  /* 입력값이 이메일인지 — 로그인·가입의 학번/이메일 분기 기준(‘@’ 포함 여부). */
  const looksLikeEmail = (v) => String(v || "").includes("@");
  const normalizeEmail = (v) => String(v || "").trim().toLowerCase();

  /* 최초 관리자 — 이 학번으로 처음 가입하면 자동으로 최고 관리자로 시작한다. */
  const FOUNDER_STUDENT_ID = "20328";
  const FOUNDER_NAME = "함석민";

  /* ── 상태 ───────────────────────────────────────────── */
  const FB = { app: null, fs: null, auth: null, api: null };
  let user = null;
  let appState = null;
  let refreshFn = () => {};
  let mirror = {};        /* k → 마지막으로 Firestore와 맞춘 값(JSON) */
  let raws = {};          /* k → 마지막으로 Firestore와 맞춘 원본 */
  let lastWrite = {};     /* k → 마지막 쓰기 시각 */
  let unsubs = [];
  let saveTimer = null;
  let saving = false;
  let dirty = false;
  let started = false;
  let readyDone = false;
  let resolveReady;
  const readyPromise = new Promise((res) => (resolveReady = res));
  let changeCbs = [];
  let deniedOnce = false;
  let firstAuthDone = false;
  let firstAuthResolve;
  const firstAuth = new Promise((res) => (firstAuthResolve = res));
  let guestWarned = false;
  /* 인증 상태·첫 데이터 읽기가 끝났는지 — app.js가 화면을 먼저 그린 뒤
     "확인 중"과 "로그인 필요"를 구분하는 데 쓴다. */
  let settled = false;

  const nowIso = () => new Date().toISOString();
  const todayYmd = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  /* ── SCHEMA ─────────────────────────────────────────── */
  const SCHEMA = [
    /* 전교생 · 공개 */
    { k: "notices", p: ["studentNotices"], col: "v2_notices", kind: "list", need: "public" },
    { k: "posts", p: ["community", "posts"], col: "v2_posts", kind: "list", need: "approved" },
    { k: "faqs", p: ["rights", "faqs"], col: "v2_faqs", kind: "list", need: "public" },
    { k: "events", p: ["events"], col: "v2_schedules", kind: "list", need: "public" },
    { k: "schoolSchedule", p: ["schoolSchedule"], col: "v2_school_schedule", kind: "list", need: "public" },
    { k: "posters", p: ["arts", "posters"], col: "v2_posters", kind: "list", need: "public" },
    { k: "sports", p: ["sports"], col: "v2_sports", docId: "current", kind: "doc", need: "public", boot: true },
    { k: "channels", p: ["channels"], col: "v2_channels", kind: "list", need: "public", boot: true },
    { k: "umbrellas", p: ["seondo", "umbrellas"], col: "v2_umbrellas", kind: "list", need: "approved", idOf: (x) => String(x.number), boot: true },

    /* 교내 데이터 (로그인 사용자) */
    { k: "users", p: ["users"], col: "v2_users", kind: "list", need: "signed" },
    { k: "asks", p: ["rights", "asks"], col: "v2_suggestions", kind: "list", need: "approved" },
    { k: "penalties", p: ["seondo", "records"], col: "v2_penalties", kind: "list", need: "signed" },
    { k: "morning", p: ["seondo", "morningRecords"], col: "v2_morning", kind: "list", need: "signed" },
    { k: "lunchCounts", p: ["seondo", "lunchCounts"], col: "v2_lunch_counts", kind: "map", need: "signed" },
    { k: "posterFeedback", p: ["arts", "feedback"], col: "v2_poster_feedback", kind: "list", need: "signed" },

    /* 학생회 데이터 */
    { k: "messages", p: ["messages"], col: "v2_messages", kind: "msgs", need: "council" },
    { k: "proposals", p: ["planning", "proposals"], col: "v2_proposals", kind: "list", need: "council" },
    { k: "budgets", p: ["budget", "orderReports"], col: "v2_budgets", kind: "list", need: "council" },
    { k: "minutes", p: ["minutes"], col: "v2_minutes", kind: "list", need: "council" },
    { k: "designRequests", p: ["arts", "requests"], col: "v2_design_requests", kind: "list", need: "council" },
    { k: "promoPosts", p: ["promo", "posts"], col: "v2_promo_posts", kind: "list", need: "council" },
    { k: "promoRequests", p: ["promo", "requests"], col: "v2_promo_requests", kind: "list", need: "council" },
    { k: "promoVideos", p: ["promo", "videos"], col: "v2_promo_videos", kind: "list", need: "council" },
    { k: "archives", p: ["archive"], col: "v2_archives", kind: "list", need: "council" },

    /* 메타 · 설정 (문서 1개) */
    { k: "meta", p: ["meta"], col: "v2_meta", docId: "main", kind: "doc", need: "public", boot: true },
    { k: "departments", p: ["departments"], col: "v2_meta", docId: "departments", kind: "doc", need: "public", boot: true },
    { k: "schoolSite", p: ["schoolSite"], col: "v2_meta", docId: "schoolSite", kind: "doc", need: "public", boot: true },
    { k: "schoolFeed", p: ["schoolFeed"], col: "v2_meta", docId: "schoolFeed", kind: "doc", need: "public", boot: true },
    { k: "duty", p: ["seondo", "duty"], col: "v2_meta", docId: "duty", kind: "doc", need: "public", boot: true },
    /* merge: 같은 객체(community)에 다른 항목(posts)이 따로 실시간으로 들어오므로,
       이 문서가 늦게 도착해도 posts 를 지우지 않고 합친다. */
    { k: "communityMeta", p: ["community"], col: "v2_meta", docId: "community", kind: "doc", omit: ["posts"], merge: true, need: "public", boot: true },
    { k: "meals", p: ["meals"], col: "v2_meta", docId: "meals", kind: "doc", need: "public", boot: true },
    /* 시간표·선택과목은 학급별 개인 화면이라 기기 캐시(localStorage)에만 둔다. */

    { k: "budgetMeta", p: ["budget"], col: "v2_meta", docId: "budget", kind: "doc", omit: ["orderReports"], merge: true, need: "council", boot: true },
    { k: "roster", p: ["roster"], col: "v2_roster", docId: "main", kind: "doc", need: "signed", boot: true },
    { k: "reviewNotes", p: ["reviewNotes"], col: "v2_meta", docId: "reviewNotes", kind: "doc", need: "council", boot: true },

    /* 개인 데이터 (본인 문서) */
    { k: "profile", col: "v2_profiles", kind: "profile", need: "own" },
  ];

  const NEED = SCHEMA.reduce((m, e) => ((m[e.k] = e.need), m), {});

  /* ── 값 읽기/쓰기 도우미 ─────────────────────────────── */
  function getPath(obj, path) {
    let o = obj;
    for (let i = 0; i < path.length; i += 1) {
      if (o == null) return undefined;
      o = o[path[i]];
    }
    return o;
  }
  function setPath(obj, path, val) {
    let o = obj;
    for (let i = 0; i < path.length - 1; i += 1) {
      if (o[path[i]] == null || typeof o[path[i]] !== "object") o[path[i]] = {};
      o = o[path[i]];
    }
    o[path[path.length - 1]] = val;
  }

  /* Firestore는 undefined를 저장하지 못한다 → undefined 키만 제거 */
  function clean(v) {
    if (v === undefined) return undefined;
    if (v === null) return null;
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : clean(x)));
    if (typeof v === "object") {
      const out = {};
      Object.keys(v).forEach((k) => {
        const c = clean(v[k]);
        if (c !== undefined) out[k] = c;
      });
      return out;
    }
    if (typeof v === "number" && !Number.isFinite(v)) return null;
    return v;
  }
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v ?? null)));
  const jstr = (v) => JSON.stringify(v === undefined ? null : v);

  function entryValue(e) {
    if (e.kind === "profile") {
      return {
        student: appState.student,
        personalEvents: appState.personalEvents,
        todos: appState.todos,
        notifications: appState.notifications,
        readAt: appState.readAt,
        myCommunity: appState.myCommunity,
      };
    }
    let v = getPath(appState, e.p);
    if (e.omit && v && typeof v === "object" && !Array.isArray(v)) {
      const c = Object.assign({}, v);
      e.omit.forEach((k) => delete c[k]);
      v = c;
    }
    return v;
  }
  function applyEntryValue(e, v) {
    if (e.kind === "profile") {
      if (v && typeof v === "object") {
        if (v.student) appState.student = v.student;
        if (Array.isArray(v.personalEvents)) appState.personalEvents = v.personalEvents;
        if (Array.isArray(v.todos)) appState.todos = v.todos;
        if (Array.isArray(v.notifications)) appState.notifications = v.notifications;
        if (v.readAt && typeof v.readAt === "object") appState.readAt = v.readAt;
        if (v.myCommunity && typeof v.myCommunity === "object") appState.myCommunity = v.myCommunity;
      }
      return;
    }
    /* merge 항목은 기존 객체에 합친다 — 같은 부모 경로를 나눠 쓰는 항목(posts 등)을
       통째로 덮어써 지우지 않게 한다. */
    if (e.merge) {
      const cur = getPath(appState, e.p);
      if (cur && typeof cur === "object" && !Array.isArray(cur) && v && typeof v === "object" && !Array.isArray(v)) {
        Object.assign(cur, v);
        return;
      }
    }
    setPath(appState, e.p, v);
    /* 급식선도 설정은 코드가 정한 운영 기준(12:00–12:25 · 1→2학년)으로 맞춘다.
       Firestore 에 예전 값(12:20–13:20 · [2,3,1])이 남아 있어도 화면에는 새 기준이 보인다. */
    if (e.k === "duty" && S.store && S.store.fixDutyConfig) S.store.fixDutyConfig();
  }

  /* ── 권한 확인 (보안 규칙과 같은 기준) ───────────────── */
  function viewer() {
    const uid = user ? user.uid : null;
    const me = uid ? (appState.users || []).find((u) => u.id === uid) || null : null;
    return {
      uid,
      signedIn: !!uid,
      me,
      approved: !!(me && me.status === "approved"),
      role: me ? me.role : null,
      deptId: me ? me.deptId : null,
    };
  }
  function isCouncil(v) {
    return !!v.approved && (["president", "vice", "admin", "teacher"].includes(v.role) || !!v.deptId);
  }
  function canRead(e) {
    const v = viewer();
    if (e.need === "public") return true;
    if (e.need === "signed") return v.signedIn;
    /* 승인된 재학생만 읽는 컬렉션 — 보안 규칙(approved())과 같은 기준. */
    if (e.need === "approved") return v.approved;
    if (e.need === "council") return v.signedIn && isCouncil(v);
    if (e.need === "own") return v.signedIn;
    return false;
  }

  /* ── Firebase 초기화 ─────────────────────────────────── */
  async function init() {
    const [appMod, fsMod, authMod] = await Promise.all([
      import(BASE + "firebase-app.js"),
      import(BASE + "firebase-firestore.js"),
      import(BASE + "firebase-auth.js"),
    ]);
    FB.api = Object.assign({}, appMod, fsMod, authMod);
    FB.app = appMod.initializeApp(CONFIG);
    try {
      FB.fs = fsMod.initializeFirestore(FB.app, {
        localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
      });
    } catch (e) {
      FB.fs = fsMod.getFirestore(FB.app);
    }
    FB.auth = authMod.getAuth(FB.app);
    try { FB.auth.languageCode = "ko"; } catch (e) { /* 언어 설정 실패는 무시 */ }
    try { await authMod.setPersistence(FB.auth, authMod.browserLocalPersistence); } catch (e) { /* 무시 */ }

    authMod.onAuthStateChanged(FB.auth, (u) => {
      authTask = queue(() => handleAuth(u));
      authTask.then(() => {
        if (!firstAuthDone) { firstAuthDone = true; firstAuthResolve(); }
      });
    });
  }

  let chain = Promise.resolve();
  /* 마지막 인증 처리(로그인·로그아웃 후 데이터 불러오기) 작업.
     로그인 버튼이 "데이터까지 다 들어왔는지"를 기다릴 때 쓴다. */
  let authTask = Promise.resolve();
  function afterAuthSettled(timeoutMs = 8000) {
    return Promise.race([authTask, new Promise((r) => setTimeout(r, timeoutMs))]);
  }
  function queue(fn) {
    chain = chain.then(fn).catch((err) => {
      console.warn("[SGMS] sync error", err && err.message ? err.message : err);
    });
    return chain;
  }

  /* ── 데이터 읽기 ─────────────────────────────────────── */
  function docRef(e) {
    const id = typeof e.docId === "function" ? e.docId() : e.docId;
    return FB.api.doc(FB.fs, e.col, id);
  }
  function colRef(e) {
    return FB.api.collection(FB.fs, e.col);
  }
  function idOf(e, item) {
    if (e.idOf) return e.idOf(item);
    if (item && item.id != null) return String(item.id);
    return null;
  }

  function snapshotValue(e, docs) {
    if (e.kind === "list") {
      return docs.map((d) => {
        const v = d.data() || {};
        if (v.id == null) v.id = d.id;
        return v;
      });
    }
    if (e.kind === "map") {
      const out = {};
      docs.forEach((d) => {
        const v = d.data() || {};
        out[d.id] = v.value !== undefined ? v.value : v;
      });
      return out;
    }
    if (e.kind === "msgs") {
      const out = {};
      docs.forEach((d) => {
        const v = d.data() || {};
        const ch = v.channelId || String(d.id).split("__")[0];
        if (!ch) return;
        (out[ch] = out[ch] || []).push(v);
      });
      Object.keys(out).forEach((ch) => {
        out[ch].sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
      });
      return out;
    }
    return undefined;
  }

  function docValue(e, data) {
    if (!data) return undefined;
    if (Array.isArray(data.items)) return data.items;
    const c = Object.assign({}, data);
    delete c._updatedAt;
    return c;
  }

  async function loadEntry(e) {
    if (!canRead(e)) return;
    try {
      if (e.kind === "doc" || e.kind === "profile") {
        const ref = e.kind === "profile"
          ? FB.api.doc(FB.fs, e.col, user.uid)
          : docRef(e);
        const snap = await FB.api.getDoc(ref);
        if (snap.exists()) {
          const v = docValue(e, snap.data());
          applyEntryValue(e, v);
          mirror[e.k] = jstr(entryValue(e));
          raws[e.k] = clone(v);
        }
        return;
      }
      const snap = await FB.api.getDocs(colRef(e));
      const v = snapshotValue(e, snap.docs);
      applyEntryValue(e, v);
      mirror[e.k] = jstr(v);
      raws[e.k] = clone(v);
    } catch (err) {
      noteDenied(e, err);
    }
  }

  function subscribeEntry(e) {
    if (!canRead(e)) return;
    const onNext = (snap) => {
      let v;
      if (e.kind === "doc" || e.kind === "profile") {
        if (!snap.exists()) return;
        v = docValue(e, snap.data());
      } else {
        v = snapshotValue(e, snap.docs);
      }
      const json = jstr(e.kind === "doc" || e.kind === "profile" ? (v === undefined ? null : v) : v);
      if (lastWrite[e.k] && Date.now() - lastWrite[e.k] < 4000 && json === mirror[e.k]) return;
      applyEntryValue(e, v);
      mirror[e.k] = json;
      raws[e.k] = clone(v);
      scheduleRefresh();
    };
    const onErr = (err) => noteDenied(e, err);
    const unsub = (e.kind === "doc" || e.kind === "profile")
      ? FB.api.onSnapshot(e.kind === "profile" ? FB.api.doc(FB.fs, e.col, user.uid) : docRef(e), onNext, onErr)
      : FB.api.onSnapshot(colRef(e), onNext, onErr);
    unsubs.push(unsub);
  }

  function noteDenied(e, err) {
    if (err && (err.code === "permission-denied" || /permission/i.test(err.message || ""))) {
      if (!deniedOnce) {
        deniedOnce = true;
        console.info("[SGMS] 일부 데이터 열람 권한이 없어 건너뜁니다:", e.col);
      }
      return;
    }
    console.warn("[SGMS] read failed:", e.col, err && err.message);
  }

  function scheduleRefresh() {
    if (scheduleRefresh.timer) clearTimeout(scheduleRefresh.timer);
    scheduleRefresh.timer = setTimeout(() => {
      scheduleRefresh.timer = null;
      try { refreshFn(); } catch (e) { /* 화면 갱신 실패는 무시 */ }
      changeCbs.forEach((cb) => { try { cb(); } catch (e) { /* 무시 */ } });
    }, 160);
  }

  /* ── 데이터 쓰기 ─────────────────────────────────────── */
  function enqueueSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 220);
  }

  /* 앱을 닫거나 다른 화면으로 넘어갈 때 저장 큐를 바로 비운다.
     저장은 220ms 뒤에 나가므로, 글·기록을 남긴 직후 앱을 닫으면 마지막 한 건이 사라질 수 있다. */
  if (typeof document !== "undefined") {
    const flushNow = () => {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      try { flush(); } catch (e) { /* 닫히는 중 실패는 무시 */ }
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushNow();
    });
    window.addEventListener("pagehide", flushNow);
  }

  async function flush() {
    if (!FB.fs || !user) {
      if (!guestWarned && S.ui && S.ui.toast) {
        guestWarned = true;
      }
      return;
    }
    if (saving) { dirty = true; return; }
    saving = true;
    try {
      for (const e of SCHEMA) {
        if (!canRead(e)) continue;
        const val = entryValue(e);
        if (val === undefined) continue;
        const json = jstr(val);
        if (json === mirror[e.k]) continue;
        try {
          await pushEntry(e, val);
        } catch (err) {
          if (err && err.code === "permission-denied") {
            console.info("[SGMS] 쓰기 권한 없음:", e.col);
          } else {
            console.warn("[SGMS] write failed:", e.col, err && err.message);
            if (S.ui && S.ui.toast) S.ui.toast("저장하지 못했어요. 연결을 확인해 주세요.", "warn");
          }
        }
      }
    } finally {
      saving = false;
      if (dirty) { dirty = false; enqueueSave(); }
    }
  }

  async function pushEntry(e, val) {
    const { writeBatch } = FB.api;
    const ops = [];
    if (e.kind === "doc") {
      const data = Array.isArray(val) ? { items: val } : val;
      ops.push((b) => b.set(FB.api.doc(FB.fs, e.col, e.docId), clean(data), { merge: false }));
      await commit(ops);
      mirror[e.k] = jstr(entryValue(e));
      lastWrite[e.k] = Date.now();
      return;
    }
    if (e.kind === "profile") {
      await FB.api.setDoc(FB.api.doc(FB.fs, e.col, user.uid), clean(val), { merge: false });
      mirror[e.k] = jstr(entryValue(e));
      lastWrite[e.k] = Date.now();
      return;
    }
    if (e.kind === "list") {
      const list = Array.isArray(val) ? val : [];
      const prev = Array.isArray(raws[e.k]) ? raws[e.k] : [];
      const prevMap = {};
      prev.forEach((x) => { const id = idOf(e, x); if (id) prevMap[id] = x; });
      const nowMap = {};
      list.forEach((item) => {
        const id = idOf(e, item);
        if (!id) return;
        nowMap[id] = item;
        const before = prevMap[id];
        if (!before || jstr(before) !== jstr(item)) {
          ops.push((b) => b.set(FB.api.doc(FB.fs, e.col, id), clean(item), { merge: false }));
        }
      });
      Object.keys(prevMap).forEach((id) => {
        if (!nowMap[id]) ops.push((b) => b.delete(FB.api.doc(FB.fs, e.col, id)));
      });
      await commit(ops);
      mirror[e.k] = jstr(val);
      raws[e.k] = clone(val);
      lastWrite[e.k] = Date.now();
      return;
    }
    if (e.kind === "map") {
      const map = val && typeof val === "object" ? val : {};
      const prev = raws[e.k] && typeof raws[e.k] === "object" ? raws[e.k] : {};
      Object.keys(map).forEach((key) => {
        if (jstr(prev[key]) !== jstr(map[key])) {
          ops.push((b) => b.set(FB.api.doc(FB.fs, e.col, key), clean({ value: map[key] }), { merge: false }));
        }
      });
      Object.keys(prev).forEach((key) => {
        if (!(key in map)) ops.push((b) => b.delete(FB.api.doc(FB.fs, e.col, key)));
      });
      await commit(ops);
      mirror[e.k] = jstr(val);
      raws[e.k] = clone(val);
      lastWrite[e.k] = Date.now();
      return;
    }
    if (e.kind === "msgs") {
      const map = val && typeof val === "object" ? val : {};
      const prev = raws[e.k] && typeof raws[e.k] === "object" ? raws[e.k] : {};
      const seen = {};
      Object.keys(map).forEach((ch) => {
        (map[ch] || []).forEach((m) => {
          if (!m || !m.id) return;
          const id = ch + "__" + m.id;
          seen[id] = true;
          const before = (prev[ch] || []).find((x) => x && x.id === m.id);
          if (!before || jstr(before) !== jstr(m)) {
            ops.push((b) => b.set(FB.api.doc(FB.fs, e.col, id), clean(Object.assign({ channelId: ch }, m)), { merge: false }));
          }
        });
      });
      Object.keys(prev).forEach((ch) => {
        (prev[ch] || []).forEach((m) => {
          if (!m || !m.id) return;
          const id = ch + "__" + m.id;
          if (!seen[id]) ops.push((b) => b.delete(FB.api.doc(FB.fs, e.col, id)));
        });
      });
      await commit(ops);
      mirror[e.k] = jstr(val);
      raws[e.k] = clone(val);
      lastWrite[e.k] = Date.now();
    }
  }

  async function commit(ops) {
    if (!ops.length) return;
    const { writeBatch } = FB.api;
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(FB.fs);
      ops.slice(i, i + 400).forEach((fn) => fn(b));
      await b.commit();
    }
  }

  /* ── 최초 실행 초기값(학교 메타·부서·채널 틀) ────────── */
  /* 화면 상태가 아니라 seed(원본 기본값)에서 가져온다.
     예전에는 빈 v2_channels 를 읽어 화면 상태의 채널이 []가 된 뒤라
     초기값을 밀어 넣을 때도 "비어 있음"으로 판단해 기본 채널이
     Firestore에 만들어지지 않았다(메시지 화면이 열리지 않던 원인). */
  function seedValue(e) {
    const blank = typeof S.seed === "function" ? S.seed() : {};
    let v = getPath(blank, e.p);
    if (e.omit && v && typeof v === "object" && !Array.isArray(v)) {
      const c = Object.assign({}, v);
      e.omit.forEach((k) => delete c[k]);
      v = c;
    }
    return clean(clone(v));
  }

  async function bootstrap() {
    const v = viewer();
    if (!v.signedIn) return;
    const targets = SCHEMA.filter((e) => e.boot && canRead(e));
    /* 문서가 있는지 확인하는 읽기는 한꺼번에 보낸다 — 순서대로 기다리면 로그인마다
       RTT가 10번 넘게 쌓여 첫 화면이 느려진다. */
    const empties = await Promise.all(targets.map(async (e) => {
      try {
        if (e.kind === "doc") {
          const snap = await FB.api.getDoc(docRef(e));
          return snap.exists() ? null : e;
        }
        const snap = await FB.api.getDocs(colRef(e));
        return snap.empty ? e : null;
      } catch (err) {
        return null;   /* 확인하지 못했으면 건드리지 않는다(기존 값을 덮어쓰지 않게) */
      }
    }));
    for (const e of empties.filter(Boolean)) {
      try {
        const val = seedValue(e);
        if (val == null) continue;
        if (Array.isArray(val) && !val.length) continue;
        if (typeof val === "object" && !Array.isArray(val) && !Object.keys(val).length) continue;
        /* 기본값을 화면 상태에도 먼저 반영한 뒤 저장한다(저장 후 비교값이 어긋나지 않게). */
        applyEntryValue(e, clone(val));
        await pushEntry(e, val);
      } catch (err) {
        /* 초기값 쓰기는 권한이 없으면 넘어간다(이미 다른 사용자가 만든 경우) */
      }
    }
    /* 최초 관리자: 선도부장 자리를 본인 계정으로 연결 */
    if (isFounderAuth()) {
      const depts = appState.departments || [];
      const seondo = depts.find((d) => d.id === "seondo");
      if (seondo && seondo.leadId !== user.uid) {
        seondo.leadId = user.uid;
        const duty = appState.seondo && appState.seondo.duty && appState.seondo.duty.morning;
        if (duty && !Array.isArray(duty.leaders)) duty.leaders = [];
        if (duty && !duty.leaders.length) duty.leaders = [user.uid];
        enqueueSave();
      }
    }
  }

  /* ── 급식선도 설정 문서 한 번 고치기 ─────────────────
     `v2_meta/duty` 에 예전 기준(12:20–13:20 · [2,3,1])이 저장되어 있으면,
     학생회 권한이 있는 사용자가 앱을 열었을 때 운영 기준 항목만 골라 새 기준으로
     덮어쓴다(merge). 조원 편성(rosters)처럼 사람이 남긴 값은 그대로 두고,
     한 번의 접속에 한 번만 시도한다. */
  let dutyUpped = false;
  async function upgradeDutyDoc() {
    if (dutyUpped || !user) return;
    dutyUpped = true;
    const e = SCHEMA.find((x) => x.k === "duty");
    const std = S.lunchStandard;
    const raw = e ? raws[e.k] : null;
    if (!e || !std || !raw || typeof raw !== "object") return;
    if (!isCouncil(viewer())) return;
    const cur = raw.lunch && typeof raw.lunch === "object" ? raw.lunch : {};
    const patch = {};
    ["cfgVersion", "start", "end", "place", "anchor", "perDay"].forEach((k) => {
      if (std[k] !== undefined && cur[k] !== std[k]) patch[k] = std[k];
    });
    if (std.gradeCycle && jstr(cur.gradeCycle || null) !== jstr(std.gradeCycle)) patch.gradeCycle = std.gradeCycle.slice();
    if (std.teams && jstr(cur.teams || null) !== jstr(std.teams)) patch.teams = std.teams.slice();
    if (!Object.keys(patch).length) return;
    try {
      await FB.api.setDoc(FB.api.doc(FB.fs, e.col, e.docId), { lunch: clean(patch) }, { merge: true });
      lastWrite[e.k] = Date.now();
      console.info("[SGMS] 급식선도 설정을 새 기준으로 맞춤:", Object.keys(patch).join(", "));
    } catch (err) {
      /* 권한이 없거나 연결이 끊겼어도 화면은 이미 새 기준이라 넘어간다. */
      console.info("[SGMS] 급식선도 설정 정리를 건너뜁니다:", err && err.message);
    }
  }

  /* ── 인증 ───────────────────────────────────────────── */
  async function handleAuth(u) {
    user = u;
    clearSubs();
    if (!u) {
      appState.session = { userId: null };
      mirror = {};
      raws = {};
      /* 로그아웃 후에는 빈 초기 상태로 되돌린다 */
      const blank = S.seed();
      Object.keys(appState).forEach((k) => delete appState[k]);
      Object.assign(appState, blank);
      if (S.store && S.store.rememberMe) S.store.rememberMe(null);
      /* 로그인하지 않아도 보이는 공개 정보(공지·학사일정·급식·학교 안내·채널)는 그대로 읽는다.
         보안 규칙도 이 컬렉션들만 읽기 공개라, 게스트 화면이 “아직 올라온 공지가 없어요”로
         비어 보이던 문제가 없어진다. 승인·로그인이 필요한 항목은 canRead 가 막는다. */
      const publicEntries = SCHEMA.filter((e) => e.need === "public");
      await Promise.all(publicEntries.map((e) => loadEntry(e)));
      publicEntries.forEach((e) => subscribeEntry(e));
      scheduleRefresh();
      return;
    }

    /* 계정 문서 확보(없으면 최초 관리자 자동 생성) */
    let rec = null;
    try {
      rec = await ensureUserDoc();
    } catch (err) {
      console.warn("[SGMS] 사용자 문서 확인 실패", err && err.message);
    }

    appState.session = { userId: rec ? u.uid : null };

    /* 계정 문서(v2_users)를 먼저 읽어 권한을 확정하고, 나머지는 한꺼번에 병렬로 읽는다.
       (예전에는 30여 개 컬렉션을 순서대로 읽어 첫 화면이 그만큼 늦었다.) */
    const usersEntry = SCHEMA.find((e) => e.k === "users");
    if (usersEntry) await loadEntry(usersEntry);
    await Promise.all(SCHEMA.filter((e) => e !== usersEntry).map((e) => loadEntry(e)));
    if (S.store && S.store.rememberMe) S.store.rememberMe((appState.users || []).find((x) => x.id === u.uid) || null);

    /* 개인 화면 문서가 없으면 계정 정보로 만들어 둔다 (학생 홈 인사·시간표에 사용)
       학년·반은 학번에서 바로 나온다(20328 → 2학년 3반) — 빈 값을 따로 넣지 않는다. */
    const prof = SCHEMA.find((e) => e.k === "profile");
    if (rec && prof && !raws.profile) {
      const parsed = S.util && S.util.parseStudentId ? S.util.parseStudentId(rec.studentId) : null;
      appState.student = {
        studentId: rec.studentId || "",
        name: rec.name || "",
        className: parsed ? parsed.label : "",
        grade: parsed ? `${parsed.grade}학년` : "",
      };
      try { await pushEntry(prof, entryValue(prof)); } catch (e) { /* 무시 */ }
    }

    await bootstrap();
    /* 예전 급식선도 기준(12:20–13:20 · [2,3,1])이 저장된 문서를 새 기준으로 한 번 맞춘다. */
    await upgradeDutyDoc();
    /* 사용자 문서를 먼저 불러온 뒤라야 권한 판단이 정확하다 → 한 번 더 */
    if (usersEntry && canRead(usersEntry) && !(raws.users || []).length) await loadEntry(usersEntry);

    for (const e of SCHEMA) subscribeEntry(e);
    scheduleRefresh();
  }

  async function ensureUserDoc() {
    const ref = FB.api.doc(FB.fs, "v2_users", user.uid);
    const snap = await FB.api.getDoc(ref);
    if (snap.exists()) return snap.data();
    /* 가입 신청서가 아직 없는 로그인(예: 신청 도중 끊김)은 계정 없음으로 본다. */
    return null;
  }

  function isFounderAuth() {
    if (!user) return false;
    return String(user.email || "").toLowerCase() === emailForStudentId(FOUNDER_STUDENT_ID);
  }

  function clearSubs() {
    unsubs.forEach((fn) => { try { fn(); } catch (e) { /* 무시 */ } });
    unsubs = [];
  }

  /* 학번 + 비밀번호 로그인 (내부적으로 Firebase 이메일/비밀번호) */
  /* ── 진급·학번 변경 로그인 ─────────────────────────────
     Firebase Auth 계정은 가입할 때의 `{학번}@seoulart.local` 그대로 남는다.
     학년도가 바뀌어 학번이 바뀐 학생은 새 학번으로 로그인하므로,
     새 학번 → 원래 계정 이메일을 `v2_meta/loginAliases`에서 찾아 이어서 로그인한다.
     (이 문서만 로그인 전에 읽을 수 있다 — 읽기 공개, 쓰기는 학생회만) */
  const ALIAS_COLLECTION = "v2_meta";
  const ALIAS_DOC_ID = "loginAliases";

  async function readLoginAliases() {
    if (!FB.fs) return {};
    try {
      const snap = await FB.api.getDoc(FB.api.doc(FB.fs, ALIAS_COLLECTION, ALIAS_DOC_ID));
      const data = snap.exists() ? snap.data() : null;
      return (data && data.map && typeof data.map === "object") ? data.map : {};
    } catch (e) {
      return {};
    }
  }

  /* 새 학번 → 원래 로그인 이메일 (없으면 null) */
  async function resolveAuthEmail(studentId) {
    const id = String(studentId || "").trim();
    if (!id) return null;
    const map = await readLoginAliases();
    return map[id] || null;
  }

  /* 별칭 저장 — 학생회(부서 소속)만 쓸 수 있는 v2_meta 문서에 합쳐 쓴다. */
  async function saveLoginAliases(patch) {
    if (!FB.fs || !patch || !Object.keys(patch).length) return null;
    const cur = await readLoginAliases();
    const map = Object.assign({}, cur, patch);
    if (JSON.stringify(map) === JSON.stringify(cur)) return map;
    await FB.api.setDoc(FB.api.doc(FB.fs, ALIAS_COLLECTION, ALIAS_DOC_ID),
      clean({ map, updatedAt: nowIso() }), { merge: false });
    return map;
  }

  const CREDENTIAL_ERRORS = [
    "auth/invalid-credential", "auth/invalid-login-credentials",
    "auth/wrong-password", "auth/user-not-found",
  ];
  const isCredentialError = (err) => !!err && CREDENTIAL_ERRORS.includes(err.code);

  /* 새 학번 이메일로 먼저 시도하고, 자격 오류면 원래 계정 이메일로 한 번 더 시도한다.
     (테스트에서 가짜 signer·lookup을 넣어 같은 흐름을 확인할 수 있게 분리) */
  async function signInWithFallback(studentId, password, trySignIn, lookupAlias) {
    const direct = emailForStudentId(studentId);
    let alias = null;
    try { alias = await lookupAlias(studentId); } catch (e) { alias = null; }
    const emails = alias && alias !== direct ? [direct, alias] : [direct];
    let lastErr = null;
    for (let i = 0; i < emails.length; i += 1) {
      try {
        return await trySignIn(emails[i], password);
      } catch (err) {
        lastErr = err;
        if (!isCredentialError(err)) throw err;
      }
    }
    throw lastErr || new Error("로그인에 실패했어요.");
  }

  /* 로그인 — 학번 5자리 또는 교사 이메일.
     ‘@’가 있으면 그 이메일 그대로(소문자) 로그인하고,
     없으면 기존 학번 흐름({학번}@seoulart.local → 진급 별칭)을 그대로 쓴다. */
  async function signIn(idOrEmail, password) {
    if (!FB.auth) throw new Error("Firebase 연결을 기다려 주세요.");
    if (looksLikeEmail(idOrEmail)) {
      return FB.api.signInWithEmailAndPassword(FB.auth, normalizeEmail(idOrEmail), password);
    }
    return signInWithFallback(
      idOrEmail,
      password,
      (email, pw) => FB.api.signInWithEmailAndPassword(FB.auth, email, pw),
      resolveAuthEmail
    );
  }

  /* 회원가입 신청 (Auth 계정 생성)
     · 재학생 — 학번을 내부 이메일로 매핑
     · 선생님 — 실제 이메일 그대로(인증코드 없음, 승인은 관리자) */
  async function signUp(idOrEmail, password) {
    if (!FB.auth) throw new Error("Firebase 연결을 기다려 주세요.");
    const email = looksLikeEmail(idOrEmail) ? normalizeEmail(idOrEmail) : emailForStudentId(idOrEmail);
    return FB.api.createUserWithEmailAndPassword(FB.auth, email, password);
  }

  /* 비밀번호 재설정 메일 — 교사 이메일 계정용(학번 계정은 내부 이메일이라 메일을 받을 수 없다). */
  async function sendPasswordReset(email) {
    if (!FB.auth) throw new Error("Firebase 연결을 기다려 주세요.");
    return FB.api.sendPasswordResetEmail(FB.auth, normalizeEmail(email));
  }

  async function signOutNow() {
    try { await FB.api.signOut(FB.auth); } catch (e) { /* 무시 */ }
  }

  function authErrorMessage(err) {
    const code = err && err.code;
    return {
      "auth/invalid-credential": "학번(또는 이메일)이나 비밀번호가 맞지 않아요.",
      "auth/wrong-password": "비밀번호가 맞지 않아요.",
      "auth/user-not-found": "이 학번·이메일로 가입된 계정이 없어요. 회원가입 신청을 먼저 해 주세요.",
      "auth/invalid-login-credentials": "학번(또는 이메일)이나 비밀번호가 맞지 않아요.",
      "auth/email-already-in-use": "이미 가입 신청된 학번·이메일이에요. 로그인해 주세요.",
      "auth/weak-password": "비밀번호는 6자 이상이어야 해요.",
      "auth/operation-not-allowed": "이메일/비밀번호 로그인이 아직 사용 설정되지 않았습니다. 관리자에게 알려 주세요.",
      "auth/network-request-failed": "네트워크 연결을 확인해 주세요.",
      "auth/too-many-requests": "시도가 너무 많아요. 잠시 후 다시 시도해 주세요.",
      "auth/missing-password": "비밀번호를 입력해 주세요.",
      "auth/missing-email": "이메일을 입력해 주세요.",
      "auth/invalid-email": "학번 5자리 또는 이메일 형식을 확인해 주세요.",
    }[code] || (err && err.message) || "로그인에 실패했어요.";
  }

  /* ── 가입 신청 ───────────────────────────────────────── */
  async function applyUser(payload) {
    if (!user) throw new Error("계정 연결을 기다려 주세요.");
    const ref = FB.api.doc(FB.fs, "v2_users", user.uid);
    const requested = payload.deptId || null;
    const founder = isFounderAuth();
    const isTeacher = payload.signupRole === "teacher";
    const schoolDept = isTeacher ? String(payload.schoolDept || "").trim() : "";
    const signupRole = isTeacher ? "teacher" : (requested || founder ? "council" : "student");
    const rec = {
      id: user.uid,
      name: String(payload.name || "").trim(),
      /* 선생님은 학번이 없다 — 학번 칸을 비워 두고 이메일로 식별한다. */
      studentId: isTeacher ? "" : String(payload.studentId || "").trim(),
      email: user.email || String(payload.email || "").trim(),
      authEmail: user.email || String(payload.email || "").trim(),
      role: founder ? "admin" : "member",
      position: founder ? "선도부장" : "",
      deptId: founder ? "seondo" : null,
      /* 선생님은 학생회 부서(deptId)가 아니라 학교 소속 부서 이름만 남긴다 —
         승인해도 학생회 부서 명단에 섞이지 않게 deptId 는 비워 둔다. */
      requestedDept: isTeacher ? null : requested,
      schoolDept: isTeacher ? schoolDept : undefined,
      signupRole,
      status: founder ? "approved" : "pending",
      verified: founder,
      founder: founder || undefined,
      /* 선생님은 학생증 사진을 받지 않는다 — 승인은 이메일·이름 확인으로 끝난다. */
      verification: isTeacher ? null : payload.verification || null,
      appliedAt: nowIso(),
      joinedAt: founder ? todayYmd() : undefined,
      lastActive: nowIso(),
      note: payload.note || "",
    };
    await FB.api.setDoc(ref, clean(rec), { merge: false });
    const usersEntry = SCHEMA.find((e) => e.k === "users");
    if (usersEntry) { try { await loadEntry(usersEntry); } catch (e) { /* 무시 */ } }
    if (!(appState.users || []).some((u) => u.id === user.uid)) {
      appState.users = [rec, ...(appState.users || [])];
    }
    appState.session = { userId: user.uid };
    mirror.users = jstr(appState.users);
    raws.users = clone(appState.users);
    scheduleRefresh();
    return (appState.users || []).find((u) => u.id === user.uid) || rec;
  }

  /* ── 가입 거부된 본인의 재신청 ────────────────────────────
     · status·role 은 본인이 바꿀 수 없다(승인은 학생회·선생님 몫). 그래서 재신청은
       ‘거부된 신청서를 새 내용으로 다시 내는’ 것으로 처리한다 — 신청 시각(appliedAt)이
       거부 시각(rejectedAt)보다 뒤면 재신청으로 보고, 승인 화면이 다시 검토 큐에 올린다.
     · Firestore 보안 규칙(v2_users self-update)이 본인에게 열어 둔 항목만 merge 로 쓴다.
       목록에 없는 키를 넣으면 쓰기 전체가 거부되므로 여기서 한 번 더 걸러 낸다. */
  const SELF_APPLY_KEYS = ["name", "studentId", "appliedAt", "verification", "requestedDept", "signupRole", "note"];
  async function reapplyMyApplication(patch) {
    if (!FB.fs || !user) return { ok: false, code: "no-auth" };
    const body = {};
    SELF_APPLY_KEYS.forEach((k) => { if (patch && patch[k] !== undefined) body[k] = patch[k]; });
    if (!Object.keys(body).length) return { ok: false, code: "empty" };
    const ref = FB.api.doc(FB.fs, "v2_users", user.uid);
    await FB.api.setDoc(ref, clean(body), { merge: true });
    const row = (appState.users || []).find((u) => u.id === user.uid);
    if (row) Object.assign(row, body);
    /* 방금 쓴 값은 이미 Firestore에 있으니, 다음 저장(flush)이 같은 문서를 다시 쓰지 않게 맞춰 둔다. */
    if (mirror.users !== undefined) mirror.users = jstr(appState.users);
    raws.users = clone(appState.users);
    return { ok: true };
  }

  /* ── 푸시 구독 (v2_users/{uid}.pushSubs) ────────────────
     · 본인 문서에서 'pushSubs' 필드만 바꾼다(보안 규칙 self-update 허용 키).
       merge 쓰기라 이름·권한 등 다른 필드는 건드리지 않는다.
     · 다른 사람 기기로 보낼 때는 로그인한 재학생이 이 필드를 읽어
       수신자의 구독(endpoint·키)을 찾는다. 기기 4대까지 보관. */
  const PUSH_FIELD = "pushSubs";
  const PUSH_MAX_DEVICES = 4;

  async function savePushSub(rec) {
    if (!FB.fs || !user) return { ok: false, code: "no-auth" };
    if (!rec || !rec.endpoint || !rec.keys || !rec.keys.p256dh || !rec.keys.auth) {
      return { ok: false, code: "invalid-record" };
    }
    const ref = FB.api.doc(FB.fs, "v2_users", user.uid);
    try {
      const snap = await FB.api.getDoc(ref);
      if (!snap.exists()) return { ok: false, code: "no-doc" };
      const cur = Array.isArray(snap.data()[PUSH_FIELD]) ? snap.data()[PUSH_FIELD] : [];
      const next = cur.filter((s) => s && s.endpoint && s.endpoint !== rec.endpoint);
      next.push(clean(Object.assign({}, rec, { uid: user.uid, at: nowIso() })));
      const trimmed = next.slice(-PUSH_MAX_DEVICES);
      await FB.api.setDoc(ref, { [PUSH_FIELD]: trimmed }, { merge: true });
      const row = (appState.users || []).find((u) => u.id === user.uid);
      if (row) row.pushSubs = trimmed;
      mirror.users = jstr(appState.users);
      return { ok: true, count: trimmed.length };
    } catch (err) {
      return { ok: false, code: (err && err.code) || "write-failed", message: (err && err.message) || String(err) };
    }
  }

  async function removePushSub(endpoint) {
    if (!FB.fs || !user) return { ok: false, code: "no-auth" };
    const ref = FB.api.doc(FB.fs, "v2_users", user.uid);
    try {
      const snap = await FB.api.getDoc(ref);
      if (!snap.exists()) return { ok: false, code: "no-doc" };
      const cur = Array.isArray(snap.data()[PUSH_FIELD]) ? snap.data()[PUSH_FIELD] : [];
      const next = cur.filter((s) => s && s.endpoint && s.endpoint !== endpoint);
      await FB.api.setDoc(ref, { [PUSH_FIELD]: next }, { merge: true });
      const row = (appState.users || []).find((u) => u.id === user.uid);
      if (row) row.pushSubs = next;
      mirror.users = jstr(appState.users);
      return { ok: true, count: next.length };
    } catch (err) {
      return { ok: false, code: (err && err.code) || "write-failed", message: (err && err.message) || String(err) };
    }
  }

  /* ── 공개 API ────────────────────────────────────────── */
  S.db = {
    SCHEMA,
    get user() { return user; },
    get authUser() { return user; },
    get ready() { return readyPromise; },
    get started() { return started; },
    readiness: readyPromise,
    errorMessage: authErrorMessage,

    bind(stateObj, refresh) {
      appState = stateObj;
      refreshFn = refresh || (() => {});
    },
    get settled() { return settled; },

    async start() {
      if (started) return readyPromise;
      started = true;
      try {
        await init();
      } catch (err) {
        console.warn("[SGMS] Firebase 초기화 실패", err && err.message);
        if (!readyDone) { readyDone = true; settled = true; resolveReady(false); }
        if (S.ui && S.ui.toast) S.ui.toast("Firebase 연결에 실패했어요. 네트워크를 확인해 주세요.", "warn");
        return readyPromise;
      }
      /* 첫 인증 상태가 결정되고 데이터가 들어올 때까지 기다린다 (각각 최대 10초).
         Safari(iPad)에서는 오프라인 캐시 잠금 등으로 읽기가 끝나지 않을 때가 있어
         기다림에 반드시 제한을 둔다 — 그래야 화면과 버튼이 멈추지 않는다. */
      await Promise.race([firstAuth, new Promise((r) => setTimeout(r, 10000))]);
      await Promise.race([chain, new Promise((r) => setTimeout(r, 10000))]);
      if (!readyDone) { readyDone = true; settled = true; resolveReady(true); }
      return readyPromise;
    },

    save() { enqueueSave(); },
    flushNow() { return flush(); },

    signIn, signUp, sendPasswordReset,
    savePushSub, removePushSub,
    reapplyMyApplication,
    signInWithFallback,
    resolveAuthEmail,
    saveLoginAliases,
    signOut() { return signOutNow(); },
    applyUser,
    emailForStudentId,
    isFounderAuth,

    onChange(cb) { if (typeof cb === "function") changeCbs.push(cb); },

    /* 로그인 상태 표시용 */
    account() {
      if (!user) return null;
      return { uid: user.uid, name: user.displayName || "", email: user.email || "", photo: user.photoURL || "" };
    },

    isCouncil() { return isCouncil(viewer()); },

    /* 로그인 직후 데이터 로딩이 끝날 때까지 기다린다 */
    afterAuth() { return afterAuthSettled(); },
    afterAuthNow() { return authTask; },
    /* 인증 상태가 실제로 바뀌었는지 기다린다 — SDK의 로그인 약속이 늦게 끝날 때
       (iPad Safari) 화면을 먼저 넘길 수 있게 한다. */
    waitForUser(timeoutMs = 15000) {
      if (user) return Promise.resolve(user);
      return new Promise((resolve) => {
        const tick = setInterval(() => {
          if (user) { clearInterval(tick); clearTimeout(stop); resolve(user); }
        }, 150);
        const stop = setTimeout(() => { clearInterval(tick); resolve(null); }, timeoutMs);
      });
    },

    async reload() {
      if (!user) return;
      for (const e of SCHEMA) await loadEntry(e);
      scheduleRefresh();
    },
  };

  /* 앱 부트에서 인증 상태가 정해지면 ready를 풀어 준다 */
  if (FB.auth) { /* noop */ }

  /* 페이지를 떠나기 전에 남은 저장을 밀어 넣는다 */
  window.addEventListener("pagehide", () => { if (user) flush(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && user) flush();
  });
})();
;
/* ===== js/lib/util.js ===== */
/* ============================================================
   SGMS v2 — utilities
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = (S.util = {});

  const RAW = Symbol("raw");
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  U.esc = function (value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ESC[c]);
  };
  U.raw = (value) => ({ [RAW]: String(value == null ? "" : value) });

  function renderValue(v) {
    if (v == null || v === false || v === true) return "";
    if (Array.isArray(v)) return v.map(renderValue).join("");
    if (typeof v === "object") {
      if (RAW in v) return v[RAW];
      if (v.__isHtml) return String(v);
    }
    return U.esc(v);
  }

  /* 안전한 HTML 템플릿: ${값} 은 자동 이스케이프, 조각은 html`` 로 중첩 */
  U.html = function (strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) {
      out += renderValue(values[i]) + strings[i + 1];
    }
    /* String 객체에 표시를 남겨, 다른 html`` 안에서 다시 이스케이프되지 않게 한다. */
    const safe = new String(out);
    safe.__isHtml = true;
    return safe;
  };

  U.cls = (...parts) => parts.filter(Boolean).join(" ");
  U.uid = (prefix = "id") =>
    prefix + "-" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

  U.won = (n) => Number(n || 0).toLocaleString("ko-KR");
  U.pct = (a, b) => (b ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);
  U.clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  U.sum = (arr, fn = (x) => x) => arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
  U.byId = (id) => document.getElementById(id);
  U.qs = (sel, root = document) => root.querySelector(sel);
  U.qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  U.debounce = (fn, ms = 200) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  /* ── 날짜 ─────────────────────────────────────────────── */
  const DAY = 86400000;
  U.DAY = DAY;
  U.startOfDay = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  U.addDays = (d, n) => {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  };
  /* 오늘 기준 offset일 뒤의 로컬 자정 Date */
  U.day = (offset = 0) => U.addDays(U.startOfDay(new Date()), offset);
  U.ymd = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(
      x.getDate()
    ).padStart(2, "0")}`;
  };
  U.dateLabel = (d, withYear = false) => {
    const x = new Date(d);
    /* 날짜가 비었거나 깨진 값이면 "NaN년 NaN월"을 그리지 않고 — 로 둔다. */
    if (Number.isNaN(x.getTime())) return "—";
    const base = `${x.getMonth() + 1}월 ${x.getDate()}일`;
    return withYear ? `${x.getFullYear()}년 ${base}` : base;
  };
  U.dateFull = (d) => {
    const x = new Date(d);
    if (Number.isNaN(x.getTime())) return "—";
    const dow = "일월화수목금토"[x.getDay()];
    return `${x.getFullYear()}년 ${x.getMonth() + 1}월 ${x.getDate()}일 (${dow})`;
  };
  U.timeLabel = (d) => {
    const x = new Date(d);
    if (Number.isNaN(x.getTime())) return "—";
    const h = x.getHours();
    const m = String(x.getMinutes()).padStart(2, "0");
    return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${m}`;
  };
  U.dday = (target) => {
    const t = U.startOfDay(target).getTime();
    const n = U.startOfDay(new Date()).getTime();
    const diff = Math.round((t - n) / DAY);
    if (diff === 0) return "오늘";
    if (diff > 0) return "D-" + diff;
    return "D+" + Math.abs(diff);
  };
  /* 일정 하나에 붙는 날짜 표기 — 기간 일정이면 진행 중/오늘로, 아니면 D-day */
  U.eventDday = (start, end) => {
    const s = U.startOfDay(start).getTime();
    const e = U.startOfDay(end || start).getTime();
    const n = U.startOfDay(new Date()).getTime();
    if (n < s) return U.dday(start);
    if (n > e) return "지남";
    return n === s ? "오늘" : "진행 중";
  };
  U.weekRange = () => {
    const now = new Date();
    let monday = U.addDays(U.startOfDay(now), -((now.getDay() + 6) % 7));
    /* 주말에는 다음 학교 주(월~금)를 보여준다. */
    if (now.getDay() === 0) monday = U.addDays(monday, 1);
    if (now.getDay() === 6) monday = U.addDays(monday, 2);
    return Array.from({ length: 5 }, (_, i) => U.addDays(monday, i));
  };
  U.relative = (iso) => {
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return "";
    const diff = Date.now() - then;
    if (diff < 0) return U.dateLabel(iso);
    const min = Math.floor(diff / 60000);
    if (min < 1) return "방금";
    if (min < 60) return min + "분 전";
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + "시간 전";
    const day = Math.floor(hr / 24);
    if (day === 1) return "어제";
    if (day < 7) return day + "일 전";
    return U.dateLabel(iso);
  };
  U.monthMatrix = (year, month) => {
    /* 일요일 시작 6주 행렬 */
    const first = new Date(year, month, 1);
    const start = U.addDays(first, -first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = U.addDays(start, i);
      return { date: d, inMonth: d.getMonth() === month };
    });
  };

  /* ── 사람 ─────────────────────────────────────────────── */
  U.initial = (name) => String(name || "?").trim().charAt(0);
  const AVATAR_TINTS = [
    ["#eef0fa", "#3b4485"],
    ["#f3eff8", "#6b4c8a"],
    ["#f9eef2", "#96405a"],
    ["#e9f4f4", "#2f6b70"],
    ["#faf0e9", "#9a5a36"],
    ["#eef5ec", "#4b6a48"],
    ["#f8edec", "#8a3f3b"],
    ["#eef0f2", "#4d5560"],
  ];
  U.avatarTint = (key) => {
    let h = 0;
    const s = String(key || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return AVATAR_TINTS[h % AVATAR_TINTS.length];
  };
  U.avatarStyle = (key) => {
    const [bg, fg] = U.avatarTint(key);
    return `background:${bg};color:${fg}`;
  };

  /* ── 학번 ─────────────────────────────────────────────
     학번 5자리는 `학년(1자리) + 반(2자리) + 번호(2자리)` 한 가지 규칙이다.
       20328 → 2학년 3반 28번 / 30105 → 3학년 1반 5번
     학년·반·번호를 따로 묻거나 따로 저장하지 않고, 앱의 모든 화면이 이 함수로만 읽는다.
     (홈 인사 · 시간표 기본 학급 · 내 벌점 · 가입 승인 · 명렬표가 같은 값을 쓴다.) */
  U.STUDENT_ID_RULES = { grades: [1, 2, 3], classes: [1, 2, 3, 4, 5], maxNumber: 99 };
  U.parseStudentId = function (value) {
    const s = String(value == null ? "" : value).replace(/\D/g, "");
    if (!/^\d{5}$/.test(s)) return null;
    const R = U.STUDENT_ID_RULES;
    const grade = Number(s.charAt(0));
    const cls = Number(s.slice(1, 3));
    const number = Number(s.slice(3, 5));
    if (!R.grades.includes(grade) || !R.classes.includes(cls)) return null;
    if (!(number >= 1 && number <= R.maxNumber)) return null;
    return {
      studentId: s,
      grade,
      cls,
      number,
      label: `${grade}학년 ${cls}반`,
      full: `${grade}학년 ${cls}반 ${number}번`,
    };
  };
  /* 학년·반만 필요할 때 — 학번이 아니면 "" */
  U.studentClassLabel = (value) => {
    const p = U.parseStudentId(value);
    return p ? p.label : "";
  };
  U.isStudentId = (value) => !!U.parseStudentId(value);

  /* ── 명렬표 파서 (기존 students-service.js 로직 이식) ───── */
  U.parseRoster = function (text) {
    const raw = String(text || "").trim();
    if (!raw) throw new Error("내용이 비어 있습니다.");
    if (raw.startsWith("{") || raw.startsWith("[")) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new Error("JSON 형식이 올바르지 않습니다.");
      }
      let source = parsed;
      if (!Array.isArray(parsed) && parsed && typeof parsed === "object") {
        source = parsed.map || parsed.students || parsed;
      }
      const map = {};
      if (Array.isArray(source)) {
        source.forEach((item) => {
          if (!item || typeof item !== "object") return;
          const id = String(item.studentId ?? item.id ?? item["학번"] ?? "").trim();
          const name = String(item.studentName ?? item.name ?? item["이름"] ?? "").trim();
          if (id && name) map[id] = name;
        });
      } else if (source && typeof source === "object") {
        Object.entries(source).forEach(([id, name]) => {
          const key = String(id).trim();
          const value = String(name ?? "").trim();
          if (key && value) map[key] = value;
        });
      }
      return validate(map);
    }
    const map = {};
    raw.split(/\r?\n/).forEach((line) => {
      const m = line.trim().match(/^(\d{4,6})[\s,\t]+(.+)$/);
      if (!m) return;
      const name = m[2].trim();
      if (name) map[m[1]] = name;
    });
    return validate(map);
  };

  function validate(map) {
    const cleaned = {};
    Object.entries(map).forEach(([id, name]) => {
      const key = String(id).trim();
      const value = String(name).trim();
      /* 학번 5자리(학년·반·번호)만 받는다 — 화면의 학년·반을 이 값에서 읽기 때문이다. */
      if (!U.isStudentId(key)) return;
      if (!value || value.length > 20) return;
      cleaned[key] = value;
    });
    const count = Object.keys(cleaned).length;
    if (!count) throw new Error("유효한 학번·이름 쌍이 없습니다. 학번은 5자리(예: 20328 → 2학년 3반 28번)로 적어 주세요.");
    return cleaned;
  }

  /* ── 익명 커뮤니티 금칙어 ─────────────────────────────── */
  U.PROFANITY = ["씨발", "시발", "씨바", "병신", "좆", "존나", "꺼져", "죽어버", "개새끼", "미친놈", "fuck", "shit", "bitch"];
  /* 금칙어 치환 — 낱말 하나를 가릴 때 그 낱말만 가린다.
     · 기본 욕설 목록은 낱말 안에서 나와도 가린다(2자 이상만).
     · 관리자가 추가한 금칙어는 **그 낱말이 홀로 쓰였을 때만** 가린다.
       (예: 관리자가 넣은 짧은 낱말이 일반 제목·문장 전체를 ****로 만들던 문제) */
  U.maskWords = function (text, words, { exactOnly = false } = {}) {
    let hit = false;
    let out = String(text || "");
    (words || []).forEach((word) => {
      const w = String(word || "").trim();
      if (w.length < 2) return;
      const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = exactOnly
        ? new RegExp(`(^|[^가-힣a-zA-Z0-9])(${esc})(?=[^가-힣a-zA-Z0-9]|$)`, "gi")
        : new RegExp(esc, "gi");
      out = out.replace(re, (...args) => {
        hit = true;
        const m = args[0];
        const mask = (t) => t[0] + "*".repeat(Math.max(1, t.length - 1));
        if (exactOnly) {
          const [, pre, core] = args;
          return pre + mask(core);
        }
        return mask(m);
      });
    });
    return { text: out, hit };
  };
  U.cleanText = function (text) {
    return U.maskWords(text, U.PROFANITY);
  };

  /* ── 이미지 압축 (업로드 전 클라이언트에서 축소) ───────── */
  U.compressImage = function (file, { max = 1000, quality = 0.72 } = {}) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) {
        reject(new Error("이미지 파일만 올릴 수 있어요."));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error("10MB 이하 사진만 올릴 수 있어요."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("사진을 읽지 못했어요."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("이미지를 열지 못했어요."));
        img.onload = () => {
          const ratio = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.round(img.width * ratio);
          const h = Math.round(img.height * ratio);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          let dataUrl;
          try {
            dataUrl = canvas.toDataURL("image/jpeg", quality);
          } catch (e) {
            reject(new Error("이미지를 변환하지 못했어요."));
            return;
          }
          let bytes = Math.round((dataUrl.length - "data:image/jpeg;base64,".length) * 0.75);
          let finalUrl = dataUrl;
          let finalType = "image/jpeg";
          /* 이미 작은 PNG(화면 캡처)는 다시 압축하면 오히려 커질 수 있어 원본을 유지한다. */
          if (bytes >= file.size * 0.95 && file.type === "image/png") {
            finalUrl = String(reader.result);
            finalType = file.type;
            bytes = file.size;
          }
          resolve({ dataUrl: finalUrl, bytes, width: w, height: h, originalBytes: file.size, name: file.name, type: finalType });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  };
  /* 이미 dataUrl(촬영/첨부 사진)을 Firestore 1MB 문서 안에 넣기 위해
     350KB 이하로 다시 줄인다. 품질을 낮춰가며 목표 용량에 맞춘다. */
  U.shrinkDataUrl = function (dataUrl, { max = 900, targetBytes = 340 * 1024 } = {}) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onerror = () => reject(new Error("사진을 열지 못했어요."));
      img.onload = () => {
        let scale = Math.min(1, max / Math.max(img.width, img.height));
        let quality = 0.66;
        let out = dataUrl;
        let bytes = Math.round((String(out).length - 23) * 0.75);
        for (let i = 0; i < 7 && bytes > targetBytes; i += 1) {
          const w = Math.max(240, Math.round(img.width * scale));
          const h = Math.max(240, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          out = canvas.toDataURL("image/jpeg", quality);
          bytes = Math.round((String(out).length - 23) * 0.75);
          scale *= 0.82;
          quality = Math.max(0.34, quality - 0.07);
        }
        const size = Math.round((String(out).length - 23) * 0.75);
        resolve({ dataUrl: out, bytes: size, width: img.width, height: img.height });
      };
      img.src = dataUrl;
    });
  };

  U.bytesLabel = (n) => (n > 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB");

  /* ── 상태 표기 ────────────────────────────────────────── */
  U.STATUS = {
    pending: ["승인 대기", "badge-warn"],
    approved: ["승인됨", "badge-ok"],
    rejected: ["거부됨", "badge-danger"],
    draft: ["임시 저장", "badge-neutral"],
    submitted: ["검토 요청", "badge-info"],
    revision: ["수정 요청", "badge-warn"],
    review: ["검토중", "badge-warn"],
    approvedDoc: ["승인 완료", "badge-ok"],
    new: ["미답변", "badge-warn"],
    done: ["답변 완료", "badge-ok"],
    planned: ["예정", "badge-info"],
    working: ["제작중", "badge-warn"],
    published: ["게시 완료", "badge-ok"],
    open: ["진행중", "badge-info"],
    closed: ["마감", "badge-neutral"],
    rent: ["대여중", "badge-warn"],
    overdue: ["연체", "badge-danger"],
    free: ["대여 가능", "badge-ok"],
  };
  U.badge = (key, label) => {
    const [text, cls] = U.STATUS[key] || [label || key, "badge-neutral"];
    return `<span class="badge ${cls}">${U.esc(label || text)}</span>`;
  };
  U.ddayClass = (days) => (days <= 2 ? "soon" : days <= 5 ? "mid" : "");
})();
;
/* ===== js/lib/icons.js ===== */
/* ============================================================
   SGMS v2 — inline icon set (stroke)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const P = {
    home: '<path d="M3 9.8 12 3l9 6.8V20a1 1 0 0 1-1 1h-5.2v-6.2H9.2V21H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M21 11.6a8.4 8.4 0 0 1-8.6 8.4 9 9 0 0 1-3.7-.9L3 21l1.9-5.4A8.4 8.4 0 1 1 21 11.6z"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2l2 2.2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    users: '<path d="M16 21v-1.8a4.2 4.2 0 0 0-4.2-4.2H6.2A4.2 4.2 0 0 0 2 19.2V21"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-1.8a4.2 4.2 0 0 0-3.2-4.1"/><path d="M16 3.2a4 4 0 0 1 0 7.6"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.4 12.4 2.4 2.4 4.8-5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M16 3v4M8 3v4M3 10.5h18"/>',
    wallet: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a2 2 0 0 1 2 2v1.2"/><path d="M3 7.5V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9.8a1.8 1.8 0 0 0-1.8-1.8H3"/><path d="M16.5 13.6h.01"/>',
    palette: '<path d="M12 21a9 9 0 1 1 9-9c0 2.3-1.9 3.3-3.6 3.3h-1.6a2 2 0 0 0 0 4c0 1.1-.7 1.7-1.8 1.7z"/><path d="M7.5 9h.01M9.5 6.5h.01M12.5 6h.01M15 8h.01"/>',
    pen: '<path d="M12 20h9"/><path d="M16.6 3.4a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    megaphone: '<path d="M3 10.5v3a1 1 0 0 0 1 1h2.2L11 19V6L6.2 10.5H4a1 1 0 0 0-1 1z"/><path d="M15 8.5a4.5 4.5 0 0 1 0 7"/><path d="M18 5.5a8.5 8.5 0 0 1 0 13"/>',
    shield: '<path d="M12 21.5s7.5-3.8 7.5-9.5V5.4L12 2.5 4.5 5.4v6.6c0 5.7 7.5 9.5 7.5 9.5z"/>',
    heart: '<path d="M20.7 4.9a5.2 5.2 0 0 0-7.4 0L12 6.2l-1.3-1.3a5.2 5.2 0 0 0-7.4 7.4l1.3 1.3L12 21l7.4-7.4 1.3-1.3a5.2 5.2 0 0 0 0-7.4z"/>',
    trophy: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v4.5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-3.8-3.8"/>',
    bell: '<path d="M18 8.5a6 6 0 1 0-12 0c0 6.5-2.5 8-2.5 8h17s-2.5-1.5-2.5-8"/><path d="M13.7 20.5a2 2 0 0 1-3.4 0"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronUp: '<path d="m6 15 6-6 6 6"/>',
    chevronRight: '<path d="m9 6 6 6-6 6"/>',
    chevronLeft: '<path d="m15 6-6 6 6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    arrowRight: '<path d="M4.5 12h15m-6.5-6.5L19.5 12 13 18.5"/>',
    arrowLeft: '<path d="M19.5 12h-15m6.5-6.5L4.5 12 11 18.5"/>',
    arrowUpRight: '<path d="M7 17 17 7M8.5 7H17v8.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 1.8"/>',
    download: '<path d="M12 3.5v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    upload: '<path d="M12 20.5v-12m0 0 4 4m-4-4-4 4M4 6.5V4.8A1.8 1.8 0 0 1 5.8 3h12.4A1.8 1.8 0 0 1 20 4.8v1.7"/>',
    filter: '<path d="M3.5 5h17l-6.8 7.8V19l-3.4 2v-8.2z"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    logout: '<path d="M9.5 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4.5"/><path d="m16 17 5-5-5-5M21 12H9.5"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    alert: '<path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16.5V11.5M12 7.8h.01"/>',
    pin: '<path d="m15.5 3 5.5 5.5-3 3-1-1-4.4 4.4V19l-2 2-2.2-6.8L2 12l2-2h4.1L12.5 5.6l-1-1z"/>',
    send: '<path d="m21.5 2.5-7 20-4.2-9.3-9.3-4.2z"/><path d="M21.5 2.5 10.3 13.2"/>',
    paperclip: '<path d="m21 11.5-9.4 9.4a5.8 5.8 0 0 1-8.2-8.2l9-9a3.9 3.9 0 0 1 5.5 5.5l-9 9a2 2 0 0 1-2.8-2.8l8.3-8.3"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m21 15.5-5-5L5 20"/>',
    camera: '<path d="M4 8.5h2.1l1.3-2.2h9.2l1.3 2.2H20a1.5 1.5 0 0 1 1.5 1.5V18A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5z"/><circle cx="12" cy="13.4" r="3.3"/>',
    file: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5"/>',
    doc: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5M8 12.5h8M8 16.5h8"/>',
    sheet: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 15h18M9.5 4v16M15 4v16"/>',
    video: '<rect x="2.5" y="5.5" width="14" height="13" rx="2.5"/><path d="m16.5 10 5-3v10l-5-3z"/>',
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.2 6.8h.01"/>',
    youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10 9.5 5 2.5-5 2.5z"/>',
    sparkle: '<path d="m12 3 1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7z"/><path d="M18.5 16.5 19 18l1.5.5-1.5.5-.5 1.5-.5-1.5L16.5 19l1.5-.5z"/>',
    list: '<path d="M8.5 6h12M8.5 12h12M8.5 18h12"/><circle cx="4.2" cy="6" r="1.2"/><circle cx="4.2" cy="12" r="1.2"/><circle cx="4.2" cy="18" r="1.2"/>',
    trash: '<path d="M3.5 6.5h17M9 6.5V4.8A1.3 1.3 0 0 1 10.3 3.5h3.4A1.3 1.3 0 0 1 15 4.8v1.7"/><path d="m18.5 6.5-1 13a2 2 0 0 1-2 1.9H8.5a2 2 0 0 1-2-1.9l-1-13"/>',
    lock: '<rect x="4.5" y="10" width="15" height="10.5" rx="2.5"/><path d="M8 10V7.5a4 4 0 0 1 8 0V10"/>',
    unlock: '<rect x="4.5" y="10" width="15" height="10.5" rx="2.5"/><path d="M8 10V7.5a4 4 0 0 1 7.5-1.8"/>',
    refresh: '<path d="M20.5 11a8.5 8.5 0 0 0-15.2-4L3 10"/><path d="M3.5 5.5V10H8"/><path d="M3.5 13a8.5 8.5 0 0 0 15.2 4L21 14"/><path d="M20.5 18.5V14H16"/>',
    external: '<path d="M18 13.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5.5"/><path d="M14.5 3H21v6.5M10 14 21 3"/>',
    menu: '<path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17"/>',
    flag: '<path d="M5 21V4.2c4-2 8 2 12 0v8.6c-4 2-8-2-12 0"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    chart: '<path d="M4 20V11M10 20V4M16 20v-6M22 20H2"/>',
    layers: '<path d="m12 2.5 9 4.8-9 4.8-9-4.8z"/><path d="m3 12.2 9 4.8 9-4.8"/><path d="m3 16.9 9 4.8 9-4.8"/>',
    tag: '<path d="M20.5 12.5 12.5 20.5 3 11V3h8z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
    link: '<path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.6 1.6"/><path d="M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.6-1.6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7.5 8.5 6 8.5-6"/>',
    inbox: '<path d="M21.5 12.5H16l-1.6 2.6H9.6L8 12.5H2.5"/><path d="M5.4 5.5h13.2l2.9 7v6a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2v-6z"/>',
    archive: '<rect x="3" y="4" width="18" height="4.5" rx="1.5"/><path d="M4.5 8.5V19a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8.5"/><path d="M9.5 12.5h5"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/>',
    quote: '<path d="M9.5 6.5C6.5 7.5 5 9.8 5 13v4.5h5.5V12H8c0-2 .6-3.2 2.4-4z"/><path d="M18.5 6.5C15.5 7.5 14 9.8 14 13v4.5h5.5V12H17c0-2 .6-3.2 2.4-4z"/>',
    book: '<path d="M4 4.5A2 2 0 0 1 6 2.5h13.5v17H6a2 2 0 0 0-2 2z"/><path d="M4 19.5V4.5"/>',
    bookmark: '<path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1z"/>',
    key: '<circle cx="8" cy="8" r="4"/><path d="m11 11 8 8M16 16l2-2M18.5 18.5l2-2"/>',
    building: '<path d="M3.5 21h17M5.5 21V4.5A1.5 1.5 0 0 1 7 3h7a1.5 1.5 0 0 1 1.5 1.5V21M15.5 9H19a1.5 1.5 0 0 1 1.5 1.5V21"/><path d="M8.5 7h3M8.5 11h3M8.5 15h3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4 5.2 18.8"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/>',
    school: '<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="M6 9.5V15c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5V9.5"/><path d="M21 7.5V14"/>',
    phone: '<path d="M20.5 16.9v2.6a1.8 1.8 0 0 1-2 1.8 17.8 17.8 0 0 1-15.5-15.5 1.8 1.8 0 0 1 1.8-2h2.6a1.8 1.8 0 0 1 1.8 1.6c.1.9.3 1.7.6 2.5a1.8 1.8 0 0 1-.4 1.9l-1.1 1.1a14.3 14.3 0 0 0 5.5 5.5l1.1-1.1a1.8 1.8 0 0 1 1.9-.4c.8.3 1.6.5 2.5.6a1.8 1.8 0 0 1 1.6 1.8z"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    edit: '<path d="M4 20h4.5L20 8.5a2.1 2.1 0 0 0-3-3L5.5 17z"/><path d="M14.5 5.5 18.5 9.5"/>',
    copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3.5"/>',
    hook: '<path d="M12 3v10a4 4 0 0 0 8 0"/><circle cx="12" cy="3" r="1"/>',
    umbrella: '<path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9z"/><path d="M12 12v6.5a2.5 2.5 0 0 0 5 0"/><path d="M12 3v1"/>',
    meal: '<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0z"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/><path d="M12 3v1.5"/>',
    bus: '<rect x="4" y="3.5" width="16" height="13" rx="2.5"/><path d="M4 10.5h16M7.5 20v-3.5M16.5 20v-3.5"/><circle cx="7.5" cy="13.8" r="1"/><circle cx="16.5" cy="13.8" r="1"/>',
  };

  S.icon = function (name, cls) {
    const body = P[name] || P.info;
    const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${
      cls ? ` class="${cls}"` : ""
    }>${body}</svg>`;
    const safe = new String(svg);
    safe.__isHtml = true;
    return safe;
  };
  S.iconNames = Object.keys(P);
})();
;
/* ===== js/lib/qr.js ===== */
/* ============================================================
   SGMS v2 — 작은 QR 생성기 (외부 CDN 없이 동작)

   · 용도: 학생회실 앞 「우산 대여」 안내판의 QR.
   · 방식: QR 버전 1~6 · 바이트(UTF-8) 모드 · 오류 정정 L/M/Q/H.
     안내판 URL(약 50자)은 버전 4-M 이면 충분히 들어간다.
   · 외부 라이브러리를 부르지 않는다 — 오프라인·보안 환경에서도 깨지지 않게.
   · 만든 뒤에는 화면에 SVG로 그린다(S.postQr.svg).
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  /* ── GF(256) ───────────────────────────────────────────── */
  const EXP = new Array(512);
  const LOG = new Array(256);
  (function init() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;   /* x^8 + x^4 + x^3 + x^2 + 1 */
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gmul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  /* ── RS 블록 표 (버전 1~6, L·M·Q·H) ───────────────────────
     각 항목: [블록 수, 블록 전체 코드워드, 블록 데이터 코드워드] ×1~2 */
  const RS_BLOCKS = {
    1: { L: [[1, 26, 19]], M: [[1, 26, 16]], Q: [[1, 26, 13]], H: [[1, 26, 9]] },
    2: { L: [[1, 44, 34]], M: [[1, 44, 28]], Q: [[1, 44, 22]], H: [[1, 44, 16]] },
    3: { L: [[1, 70, 55]], M: [[1, 70, 44]], Q: [[2, 35, 17]], H: [[2, 35, 13]] },
    4: { L: [[1, 100, 80]], M: [[2, 50, 32]], Q: [[2, 50, 24]], H: [[4, 25, 9]] },
    5: { L: [[1, 134, 108]], M: [[2, 67, 43]], Q: [[2, 33, 15], [2, 34, 16]], H: [[2, 33, 11], [2, 34, 12]] },
    6: { L: [[2, 86, 68]], M: [[4, 43, 27]], Q: [[4, 43, 19]], H: [[4, 43, 15]] },
  };
  const EC_BITS = { L: 1, M: 0, Q: 3, H: 2 };
  const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] };

  function utf8Bytes(text) {
    const out = [];
    const enc = new TextEncoder();
    const bytes = enc.encode(String(text || ""));
    for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
    return out;
  }

  function dataCapacity(version, level) {
    return RS_BLOCKS[version][level].reduce((sum, b) => sum + b[0] * b[2], 0);
  }

  function pickVersion(len, level) {
    for (let v = 1; v <= 6; v++) {
      /* 모드 4비트 + 문자 수 8비트 + 데이터 */
      if (dataCapacity(v, level) * 8 >= 4 + 8 + len * 8) return v;
    }
    return 6;
  }

  /* ── 데이터 코드워드 만들기 ─────────────────────────────── */
  function makeCodewords(version, level, bytes) {
    const spec = RS_BLOCKS[version][level];
    const totalData = dataCapacity(version, level);
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(4, 4);                    /* 바이트 모드 */
    push(bytes.length, 8);         /* 버전 1~9는 8비트 */
    bytes.forEach((b) => push(b, 8));
    /* 종료자(최대 4비트) + 남는 자리 0으로 */
    const cap = totalData * 8;
    push(0, Math.min(4, cap - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }
    /* 패드 코드워드 0xEC · 0x11 번갈아 */
    let pad = 0;
    while (data.length < totalData) {
      data.push(pad % 2 === 0 ? 0xec : 0x11);
      pad++;
    }

    /* 블록 나누기 */
    const blocks = [];
    let offset = 0;
    spec.forEach(([count, total, datacw]) => {
      for (let i = 0; i < count; i++) {
        const d = data.slice(offset, offset + datacw);
        offset += datacw;
        blocks.push({ data: d, ecCount: total - datacw });
      }
    });
    /* 오류 정정 코드워드 */
    blocks.forEach((b) => { b.ec = rsEncode(b.data, b.ecCount); });

    /* 인터리브 */
    const out = [];
    const maxData = Math.max(...blocks.map((b) => b.data.length));
    for (let i = 0; i < maxData; i++) {
      blocks.forEach((b) => { if (i < b.data.length) out.push(b.data[i]); });
    }
    const maxEc = Math.max(...blocks.map((b) => b.ec.length));
    for (let i = 0; i < maxEc; i++) {
      blocks.forEach((b) => { if (i < b.ec.length) out.push(b.ec[i]); });
    }
    return out;
  }

  /* ── RS 오류 정정 ───────────────────────────────────────── */
  function rsEncode(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const res = new Array(data.length + ecCount).fill(0);
    data.forEach((v, i) => { res[i] = v; });
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef === 0) continue;
      for (let j = 0; j < gen.length; j++) res[i + j] ^= gmul(gen[j], coef);
    }
    return res.slice(data.length);
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gmul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  /* ── 매트릭스 ───────────────────────────────────────────── */
  function makeMatrix(version, level, codewords, mask) {
    const size = version * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(null));
    const set = (r, c, v) => { if (r >= 0 && r < size && c >= 0 && c < size) m[r][c] = v; };

    /* 위치 검출 패턴 3개 */
    [[0, 0], [0, size - 7], [size - 7, 0]].forEach(([r0, c0]) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r;
          const cc = c0 + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
            (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4);
          set(rr, cc, !!on);
        }
      }
    });

    /* 타이밍 패턴 */
    for (let i = 8; i < size - 8; i++) {
      if (m[6][i] === null) set(6, i, i % 2 === 0);
      if (m[i][6] === null) set(i, 6, i % 2 === 0);
    }

    /* 정렬 패턴 */
    const pos = ALIGN[version] || [];
    pos.forEach((r0) => {
      pos.forEach((c0) => {
        if (m[r0][c0] !== null) return;
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            const on = Math.max(Math.abs(r), Math.abs(c)) !== 1;
            set(r0 + r, c0 + c, on);
          }
        }
      });
    });

    /* 포맷 정보 자리 미리 잡기 + 다크 모듈.
       (8,6)·(6,8) 은 포맷이 아니라 타이밍 패턴이라 건드리지 않는다 —
       여기를 format 으로 덮으면 타이밍이 끊겨 스캐너가 격자를 못 잡는다. */
    function reserveFormat() {
      [0, 1, 2, 3, 4, 5, 7, 8].forEach((c) => { if (m[8][c] === null) m[8][c] = false; });
      [0, 1, 2, 3, 4, 5, 7, 8].forEach((r) => { if (m[r][8] === null) m[r][8] = false; });
      for (let i = 0; i < 8; i++) {
        if (m[8][size - 1 - i] === null) m[8][size - 1 - i] = false;
        if (m[size - 1 - i][8] === null) m[size - 1 - i][8] = false;
      }
      if (m[size - 8][8] === null) m[size - 8][8] = false;
    }
    reserveFormat();

    /* 데이터 배치 (오른쪽 아래에서 위로 지그재그) */
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    const bitAt = (i) => (i < totalBits ? (codewords[i >> 3] >>> (7 - (i & 7))) & 1 : 0);
    let upward = true;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;   /* 타이밍 열은 건너뛴다 */
      for (let vert = 0; vert < size; vert++) {
        const row = upward ? size - 1 - vert : vert;
        for (let k = 0; k < 2; k++) {
          const col = right - k;
          if (m[row][col] !== null) continue;
          let v = bitAt(bitIndex) === 1;
          if (maskFn(mask, row, col)) v = !v;
          m[row][col] = v;
          bitIndex++;
        }
      }
      upward = !upward;
    }

    /* 포맷 정보 — QR 규격의 자리 그대로.
       ① 왼쪽 위 검출 패턴 옆: 비트 0~5는 (0~5, 8), 6~7은 (7~8, 8), 8~14는 (size-7~size-1, 8)
       ② 왼쪽 위 반대편: 비트 0~7은 (8, size-1~size-8), 8은 (8, 7), 9~14는 (8, 5~0)
       (행·열을 바꿔 놓으면 스캐너가 포맷을 못 읽어 아예 인식하지 않는다) */
    const data = (EC_BITS[level] << 3) | mask;
    let rem = data << 10;
    const digit = (v) => { let n = 0; while (v !== 0) { n++; v >>>= 1; } return n; };
    while (digit(rem) - digit(0x537) >= 0) rem ^= 0x537 << (digit(rem) - digit(0x537));
    const bits = ((data << 10) | rem) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = ((bits >>> i) & 1) === 1;
      if (i < 6) m[i][8] = on;
      else if (i < 8) m[i + 1][8] = on;
      else m[size - 15 + i][8] = on;
    }
    for (let i = 0; i < 15; i++) {
      const on = ((bits >>> i) & 1) === 1;
      if (i < 8) m[8][size - 1 - i] = on;
      else if (i === 8) m[8][7] = on;
      else m[8][15 - i - 1] = on;
    }
    m[size - 8][8] = true;   /* 다크 모듈 */

    return m;
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  /* 마스크 점수 — 규칙 4개(연속·블록·꼴·균형)로 가장 덜 규칙적인 마스크를 고른다. */
  function penalty(m) {
    const size = m.length;
    let score = 0;
    const run = (get) => {
      for (let i = 0; i < size; i++) {
        let last = null;
        let len = 0;
        for (let j = 0; j < size; j++) {
          const v = get(i, j);
          if (v === last) { len++; } else { last = v; len = 1; }
          if (len === 5) score += 3;
          else if (len > 5) score += 1;
        }
      }
    };
    run((i, j) => m[i][j]);
    run((i, j) => m[j][i]);
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }
    const finder = [1, 0, 1, 1, 1, 0, 1];
    const scan = (cells) => {
      for (let i = 0; i + 6 < cells.length; i++) {
        let hit = true;
        for (let k = 0; k < 7; k++) if ((cells[i + k] ? 1 : 0) !== finder[k]) { hit = false; break; }
        if (hit) score += 40;
      }
    };
    for (let i = 0; i < size; i++) {
      scan(Array.from({ length: size }, (_, j) => m[i][j]));
      scan(Array.from({ length: size }, (_, j) => m[j][i]));
    }
    let dark = 0;
    m.forEach((row) => row.forEach((v) => { if (v) dark++; }));
    const ratio = Math.abs((dark * 100) / (size * size) - 50);
    score += Math.floor(ratio / 5) * 10;
    return score;
  }

  /* ── 공개 API ───────────────────────────────────────────── */
  S.qr = {
    /* text → { size, modules: boolean[][], version, level } */
    create(text, level = "M") {
      const lv = RS_BLOCKS[1][level] ? level : "M";
      const bytes = utf8Bytes(text);
      let version = pickVersion(bytes.length, lv);
      if (dataCapacity(version, lv) * 8 < 4 + 8 + bytes.length * 8) {
        throw new Error("QR로 만들기에는 내용이 너무 길어요");
      }
      const codewords = makeCodewords(version, lv, bytes);
      let best = null;
      for (let mask = 0; mask < 8; mask++) {
        const m = makeMatrix(version, lv, codewords, mask);
        const p = penalty(m);
        if (!best || p < best.p) best = { m, p, mask };
      }
      return { size: best.m.length, modules: best.m, version, level: lv, mask: best.mask };
    },
    /* 화면·인쇄용 SVG — 여백(조용한 영역) 4칸 포함 */
    svg(text, { level = "M", scale = 6, margin = 4, title = "QR 코드", dark = "#111418", light = "#ffffff" } = {}) {
      const q = S.qr.create(text, level);
      const dim = (q.size + margin * 2) * scale;
      let path = "";
      for (let r = 0; r < q.size; r++) {
        for (let c = 0; c < q.size; c++) {
          if (!q.modules[r][c]) continue;
          path += `M${(c + margin) * scale} ${(r + margin) * scale}h${scale}v${scale}h-${scale}z`;
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="${title}" shape-rendering="crispEdges">` +
        `<rect width="${dim}" height="${dim}" fill="${light}"/>` +
        `<path d="${path}" fill="${dark}"/></svg>`;
    },
  };
})();
;
/* ===== js/lib/ui.js ===== */
/* ============================================================
   SGMS v2 — UI primitives
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const h = U.html;
  const icon = S.icon;

  const UI = (S.ui = {});
  const modalStack = [];
  let openMenuEl = null;
  let openMenuAnchor = null;

  /* ── 아바타 ───────────────────────────────────────────── */
  UI.avatar = function (person, size = "", extra = "") {
    const name = typeof person === "string" ? person : person?.name || "?";
    const key = typeof person === "string" ? person : person?.id || name;
    return h`<span class="avatar ${size} ${extra}" style="${U.raw(U.avatarStyle(key))}" aria-hidden="true">${U.initial(name)}</span>`;
  };

  UI.avatarStack = function (people, max = 3, size = "avatar-xs") {
    const shown = people.slice(0, max);
    const rest = people.length - shown.length;
    return h`<span class="avatar-stack">${shown.map((p) => UI.avatar(p, size))}${
      rest > 0 ? h`<span class="avatar ${size}" style="background:var(--surface-3);color:var(--gray-70)">+${rest}</span>` : ""
    }</span>`;
  };

  /* ── 부서 표식 ────────────────────────────────────────── */
  UI.deptChip = function (dept, opts = {}) {
    if (!dept) return "";
    return h`<span class="badge badge-dept ${opts.large ? "badge-lg" : ""}" data-dept="${dept.id}"><span class="dot"></span>${dept.name}</span>`;
  };

  UI.deptDot = (dept) => h`<span class="dept-dot" data-dept="${dept.id}" style="--dc:${dept.color}"></span>`;

  /* ── 머리글 ───────────────────────────────────────────── */
  UI.pageHead = function ({ eyebrow, title, sub, actions, dept }) {
    return h`
      <div class="page-head">
        <div class="page-head-main" ${dept ? h`data-dept="${dept}"` : ""}>
          ${eyebrow ? h`<div class="page-eyebrow"><span class="dot"></span>${eyebrow}</div>` : ""}
          <h1 class="page-title">${title}</h1>
          ${sub ? h`<p class="page-sub">${sub}</p>` : ""}
        </div>
        ${actions ? h`<div class="page-head-actions">${actions}</div>` : ""}
      </div>`;
  };

  /* ── 빈 상태 ──────────────────────────────────────────── */
  UI.empty = function (iconName, title, desc, action) {
    return h`
      <div class="empty">
        <div class="empty-icon">${icon(iconName)}</div>
        <h4>${title}</h4>
        ${desc ? h`<p>${desc}</p>` : ""}
        ${action ? h`<div class="mt-12">${typeof action === "string" ? U.raw(action) : action}</div>` : ""}
      </div>`;
  };

  /* ── 진행 바 ──────────────────────────────────────────── */
  UI.bar = function (pct, cls = "") {
    return h`<div class="bar ${cls}"><span style="width:${U.clamp(pct, 0, 100)}%"></span></div>`;
  };

  /* ── 금액 ─────────────────────────────────────────────── */
  UI.money = function (n, unit = true) {
    return h`<span class="money">${U.won(n)}${unit ? h`<span class="won">원</span>` : ""}</span>`;
  };

  /* ── 상태 배지 ────────────────────────────────────────── */
  UI.badge = function (key, label) {
    const [text, cls] = U.STATUS[key] || [label || key, "badge-neutral"];
    return h`<span class="badge ${cls}"><span class="dot"></span>${label || text}</span>`;
  };

  /* ── 통계 카드 ────────────────────────────────────────── */
  UI.stat = function ({ label, value, unit, sub, iconName, tone = "" }) {
    return h`
      <div class="card stat">
        <div class="stat-top">
          <span class="stat-label">${label}</span>
          ${iconName ? h`<span class="stat-icon ${tone}">${icon(iconName)}</span>` : ""}
        </div>
        <div class="stat-value">${value}${unit ? h`<span class="unit">${unit}</span>` : ""}</div>
        ${sub ? h`<div class="stat-sub">${sub}</div>` : ""}
      </div>`;
  };

  /* ── 탭 ───────────────────────────────────────────────── */
  UI.tabs = function (items, activeId, action = "tab", argPrefix = "") {
    return h`
      <div class="tabs" role="tablist">
        ${items.map(
          (t) => h`
          <button type="button" class="tab ${t.id === activeId ? "is-active" : ""}"
            role="tab" aria-selected="${t.id === activeId ? "true" : "false"}"
            data-action="${action}" data-arg="${argPrefix}${t.id}">
            ${t.label}${t.count != null ? h`<span class="tab-count">${t.count}</span>` : ""}
          </button>`
        )}
      </div>`;
  };

  /* ── 토스트 ───────────────────────────────────────────── */
  UI.toast = function (message, kind = "ok") {
    const root = U.byId("toastRoot");
    if (!root) return;
    /* 같은 앱 안에서 마침표를 붙였다 뺐다 하지 않도록 끝의 마침표는 떼고 보여 준다. */
    const text = String(message == null ? "" : message).replace(/\s*[.。]+\s*$/, "");
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.innerHTML = `${icon(kind === "warn" ? "alert" : "checkCircle")}<span>${U.esc(text)}</span>`;
    root.appendChild(el);
    setTimeout(() => {
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 220);
    }, 2500);
  };

  /* ── 인앱 알림 배너 ─────────────────────────────────────
     다른 화면을 보고 있을 때 새 메시지가 오면 화면 위쪽에 잠깐 뜬다.
     누르면 그 대화로 이동하고, 4.5초 뒤 스스로 사라진다. */
  UI.alertBanner = function ({ title, body, onClick, iconName = "chat", timeout = 4500 } = {}) {
    const root = document.body;
    const el = document.createElement("div");
    el.className = "inapp-alert";
    el.innerHTML = `
      <span class="ia-ic">${icon(iconName)}</span>
      <span class="ia-main"><b>${U.esc(title || "새 알림")}</b><span>${U.esc(body || "")}</span></span>
      <button type="button" class="ia-close" aria-label="닫기">${icon("x")}</button>`;
    root.appendChild(el);
    const dismiss = () => {
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 220);
    };
    el.querySelector(".ia-close").addEventListener("click", (e) => {
      e.stopPropagation();
      dismiss();
    });
    el.addEventListener("click", () => {
      dismiss();
      if (onClick) onClick();
    });
    setTimeout(dismiss, timeout);
    return el;
  };

  /* ── 모달 ─────────────────────────────────────────────── */
  UI.modal = function (opts) {
    const {
      title,
      desc,
      body,
      footer,
      size = "",
      onMount,
      className = "",
      closable = true,
    } = opts;

    const root = U.byId("modalRoot");
    /* 내부 UI 조각은 문자열로 넘어오는 경우가 많아 그대로 HTML로 넣는다. */
    const bodyHtml = typeof body === "string" ? U.raw(body) : body;
    const footerHtml = typeof footer === "string" ? U.raw(footer) : footer;
    const wrap = document.createElement("div");
    wrap.className = "modal-root";
    wrap.innerHTML = h`
      <div class="modal-scrim" ${closable ? 'data-modal-close="1"' : ""}></div>
      <div class="modal ${size} ${className}" role="dialog" aria-modal="true" aria-label="${title || "대화상자"}">
        ${title ? h`<div class="modal-head">
          <div>
            <h2 class="modal-title">${title}</h2>
            ${desc ? h`<p class="modal-desc">${desc}</p>` : ""}
          </div>
          ${closable ? h`<button type="button" class="modal-close" data-modal-close="1" aria-label="닫기">${icon("x")}</button>` : ""}
        </div>` : ""}
        <div class="modal-body">${bodyHtml || ""}</div>
        ${footerHtml ? h`<div class="modal-foot ${opts.footerClass || ""}">${footerHtml}</div>` : ""}
      </div>`;
    root.appendChild(wrap);

    const entry = { wrap, resolve: null, opts };
    modalStack.push(entry);
    document.body.style.overflow = "hidden";

    wrap.addEventListener("click", (e) => {
      if (e.target.closest("[data-modal-close]")) close(entry);
    });

    requestAnimationFrame(() => {
      const focusable = wrap.querySelector(
        "input:not([type=hidden]), textarea, select, button:not(.modal-close)"
      );
      (focusable || wrap.querySelector(".modal")).focus?.();
      if (onMount) onMount(wrap);
    });

    function close(ent) {
      const target = ent || entry;
      const idx = modalStack.indexOf(target);
      if (idx === -1) return;
      modalStack.splice(idx, 1);
      target.wrap.remove();
      if (!modalStack.length) document.body.style.overflow = "";
      target.onClose?.();
    }
    entry.close = () => close(entry);
    return entry;
  };

  UI.closeModal = function () {
    const top = modalStack[modalStack.length - 1];
    if (top) top.close();
    return !!top;
  };

  UI.closeAll = function () {
    while (modalStack.length) modalStack[modalStack.length - 1].close();
  };

  UI.confirm = function ({ title, desc, body = "", confirmLabel = "확인", cancelLabel = "취소", danger = false, onConfirm }) {
    const m = UI.modal({
      title,
      desc,
      size: "",
      body,
      footer: h`
        <button type="button" class="btn btn-secondary" data-modal-close="1">${cancelLabel}</button>
        <button type="button" class="btn ${danger ? "btn-danger" : ""}" data-confirm="1">${confirmLabel}</button>`,
      onMount(wrap) {
        wrap.querySelector("[data-confirm]").addEventListener("click", () => {
          m.close();
          onConfirm?.();
        });
      },
    });
    return m;
  };

  UI.isModalOpen = () => modalStack.length > 0;

  /* ── 드롭다운 메뉴 ────────────────────────────────────── */
  UI.menu = function (anchor, items, opts = {}) {
    UI.closeMenu();
    const el = document.createElement("div");
    el.className = "menu";
    el.innerHTML = items
      .map((it) => {
        if (it.sep) return '<div class="menu-sep"></div>';
        if (it.label && !it.action) return h`<div class="menu-label">${it.label}</div>`;
        const inner = `${it.icon ? icon(it.icon) : ""}<span>${U.esc(it.text)}</span>`;
        if (it.href) {
          return h`<a class="menu-item ${it.active ? "is-active" : ""}" href="${U.esc(it.href)}">${U.raw(inner)}</a>`;
        }
        return h`<button type="button" class="menu-item ${it.active ? "is-active" : ""} ${
          it.danger ? "text-danger" : ""
        }" data-menu-action="${U.esc(it.action || "")}" data-arg="${U.esc(it.arg || "")}">${U.raw(inner)}</button>`;
      })
      .join("");
    document.body.appendChild(el);

    const r = anchor.getBoundingClientRect();
    const width = el.offsetWidth;
    let left = opts.align === "right" ? r.right - width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    let top = r.bottom + 6;
    if (top + el.offsetHeight > window.innerHeight - 8) {
      top = Math.max(8, r.top - el.offsetHeight - 6);
    }
    el.style.left = left + "px";
    el.style.top = top + "px";
    if (opts.width) el.style.minWidth = opts.width + "px";

    openMenuEl = el;
    openMenuAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");

    el.addEventListener("click", (e) => {
      if (e.target.closest(".menu-item")) setTimeout(UI.closeMenu, 10);
    });
    return el;
  };

  UI.closeMenu = function () {
    if (openMenuEl) openMenuEl.remove();
    if (openMenuAnchor) openMenuAnchor.setAttribute("aria-expanded", "false");
    openMenuEl = null;
    openMenuAnchor = null;
  };
  UI.isMenuOpen = () => !!openMenuEl;

  /* ── 사람 행 ──────────────────────────────────────────── */
  UI.person = function (user, sub, end) {
    return h`
      <div class="row gap-10">
        ${UI.avatar(user)}
        <div class="grow" style="min-width:0">
          <div style="font-size:13px;font-weight:600">${user.name}</div>
          ${sub ? h`<div class="faint" style="font-size:11px">${sub}</div>` : ""}
        </div>
        ${end || ""}
      </div>`;
  };

  /* ── 작은 정보 행 ─────────────────────────────────────── */
  UI.kv = (k, v) => h`
    <div class="row gap-12" style="justify-content:space-between;padding:7px 0">
      <span class="faint" style="font-size:12px">${k}</span>
      <span style="font-size:12.5px;font-weight:500">${v}</span>
    </div>`;

  /* ── 학년도 전환 ──────────────────────────────────────── */
  UI.yearSwitcher = function () {
    const S2 = window.SGMS;
    const st = S2.store.state;
    const y = st.meta.viewYear;
    const cur = st.meta.currentYear;
    return h`
      <button type="button" class="year-btn" data-action="year-menu" aria-haspopup="menu" aria-expanded="false">
        ${icon("calendar", "cal")}
        <span class="y">${y}학년도${y !== cur ? h`<small>아카이브</small>` : ""}</span>
        ${icon("chevronDown", "chev")}
      </button>`;
  };

  /* ── 공간 전환 프로필 알약 ────────────────────────────────
     학생회 임원에게만 보인다. 학생 모드에서는 [동그라미] 이름,
     학생회 모드에서는 이름 [동그라미]로 미끄러지며 공간을 바꾼다. */
  UI.profileSwitch = function (user, modeValue = "student") {
    const council = modeValue === "council";
    return h`
      <button type="button" class="profile-switch ${council ? "is-on" : ""}"
        data-action="space-toggle" data-mode="${modeValue}" role="switch"
        aria-checked="${council ? "true" : "false"}"
        aria-label="${council ? "학생 공간으로 전환" : "학생회 워크스페이스로 전환"}"
        title="${council ? "학생 홈으로" : "학생회 워크스페이스로"}">
        <span class="ps-track">
          <span class="ps-size" aria-hidden="true">${UI.avatar(user, "avatar-sm")}<span class="ps-name">${user.name}</span></span>
          <span class="ps-abs" aria-hidden="true">
            <span class="ps-avatar">${UI.avatar(user, "avatar-sm")}</span>
            <span class="ps-label">${user.name}</span>
          </span>
        </span>
      </button>`;
  };

  /* ── 문서 상단 액션 바 ────────────────────────────────
     기획안 · 예산안 · 체육대회 보고서가 같은 위치·구성·버튼 크기를 쓴다.
     [상태 배지] [수정 시각] [안내] ........ [내려받기] [인쇄/PDF] [저장] [선생님께 제출]
     actions 에는 버튼(h`…`)을 순서대로 넘긴다. */
  UI.docBar = function ({ badge, meta, hint, actions } = {}) {
    return h`
      <div class="srep-bar doc-bar">
        ${badge || ""}
        <span class="doc-save-state" title="입력하면 1초 뒤 자동으로 저장됩니다"><span class="dot"></span>자동 저장됨</span>
        ${meta ? h`<span class="doc-bar-meta">${meta}</span>` : ""}
        ${hint || ""}
        <span class="grow"></span>
        ${actions || ""}
      </div>`;
  };

  /* ── 로고 ─────────────────────────────────────────────── */
  UI.emblem = function (cls = "") {
    const img = new String(
      `<img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표" class="${cls}" draggable="false">`
    );
    img.__isHtml = true;
    return img;
  };
})();
;
/* ===== js/lib/roster-sheet.js ===== */
/* ============================================================
   SGMS v2 — 명렬표 엑셀(.xlsx · .xls) · CSV 읽기/쓰기

   · SheetJS(xlsx.full.min.js)는 명렬표 화면에서 엑셀이 필요할 때만
     js/vendor/ 에서 동적으로 불러온다(첫 화면 번들 무게는 그대로).
   · 엑셀·CSV에서 쓸 수 있는 행만 골라 { 학번: 이름 } 으로 정리하고,
     시스템이 바로 쓰는 '학번,이름' CSV 문자열로 바꾼다.
   · 지원하는 엑셀 모양
       - 머리글 있음/없음: '학번'·'이름'(또는 '성명') 열 자동 인식
       - '학년'·'반'·'번호' 열이 따로 있으면 학번 5자리로 조합
       - 제목 행("2026학년도 … 명렬표")·빈 행은 건너뜀
       - 그 밖에는 한 행에서 5자리 학번 + 이름을 찾아냄
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const XS = (S.sheet = {});

  const VENDOR = "js/vendor/xlsx.full.min.js";
  const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const CSV_TYPE = "text/csv;charset=utf-8";
  const MAX_NAME = 20;

  let libPromise = null;

  /* ── SheetJS 동적 로드 ───────────────────────────────── */
  XS.loadLib = function () {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (libPromise) return libPromise;
    libPromise = new Promise((resolve, reject) => {
      let url = VENDOR;
      try { url = new URL(VENDOR, document.baseURI).href; } catch (e) { /* 상대 경로 그대로 */ }
      const el = document.createElement("script");
      el.src = url;
      el.async = true;
      el.onload = () => {
        if (window.XLSX) {
          cacheForOffline(url);
          return resolve(window.XLSX);
        }
        libPromise = null;
        el.remove();
        reject(new Error("엑셀 라이브러리를 읽지 못했어요. 새로고침 후 다시 시도해 주세요."));
      };
      el.onerror = () => {
        libPromise = null;
        el.remove();
        reject(new Error("엑셀 기능을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요."));
      };
      document.head.appendChild(el);
    });
    return libPromise;
  };

  /* 명렬표 화면에 들어오면 미리 받아 둔다(엑셀 버튼이 바로 반응하도록). */
  XS.preload = function () {
    if (window.XLSX || libPromise) return;
    const run = () => { XS.loadLib().catch(() => {}); };
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 1200);
  };

  /* 한 번 불러온 라이브러리는 서비스 워커 캐시에도 넣어, 다음부터는 오프라인에서도 쓴다. */
  function cacheForOffline(url) {
    try {
      const sw = navigator.serviceWorker;
      if (sw && sw.controller) sw.controller.postMessage({ type: "CACHE_URLS", urls: [url] });
    } catch (e) { /* 서비스 워커가 없으면 그냥 둔다 */ }
  }

  /* ── 값 다듬기 ───────────────────────────────────────── */
  function norm(v) {
    if (v == null) return "";
    return String(v)
      .replace(/[\u200b-\u200d\ufeff]/g, "")
      .replace(/\u00a0|\u3000/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function headKey(v) {
    return norm(v).replace(/[\s()[\]{}·:.\-_/\\]/g, "").toLowerCase();
  }

  function idDigits(v) {
    let t = norm(v);
    t = t.replace(/^(\d+)\.0+$/, "$1"); // 엑셀이 숫자를 20328.0 으로 준 경우
    if (/^\d+$/.test(t)) return t;
    if (/^[\d,\s]+$/.test(t)) return t.replace(/[,\s]/g, "");
    return "";
  }

  const HEAD = {
    id: (v) => {
      const k = headKey(v);
      return k === "학번" || k.indexOf("학번") === 0 || k === "studentid" || k === "id" || k === "학생번호";
    },
    name: (v) => {
      const k = headKey(v);
      return k === "이름" || k === "성명" || k === "학생명" || k === "성명한글" || k === "name" || k === "studentname";
    },
    grade: (v) => {
      const k = headKey(v);
      return k === "학년" || k === "grade";
    },
    klass: (v) => {
      const k = headKey(v);
      return k === "반" || k === "반명" || k === "학급" || k === "학급명" || k === "class";
    },
    num: (v) => {
      const k = headKey(v);
      return k === "번호" || k === "번" || k === "no" || k === "num" || k === "number";
    },
  };

  function isHeaderCell(v) {
    return HEAD.id(v) || HEAD.name(v) || HEAD.grade(v) || HEAD.klass(v) || HEAD.num(v);
  }

  function validName(v) {
    const t = norm(v);
    if (!t || t.length > MAX_NAME) return false;
    if (/^\d+$/.test(t)) return false;
    if (isHeaderCell(t)) return false;
    if (/^(합계|계|총계|소계|총원|인원)$/.test(t)) return false;
    return true;
  }

  function isTitleRow(cells) {
    const filled = cells.filter(Boolean);
    if (filled.length !== 1) return false;
    const t = filled[0];
    if (/^\d+$/.test(t)) return false;
    return /(명렬표|학년도|서울미술고|학생\s*현황|목록|명단|합계|총계|소계)/.test(t);
  }

  function pushExample(stats, lineNo, cells, why) {
    if (!stats || stats.examples.length >= 3) return;
    const text = cells.filter(Boolean).join(" / ").slice(0, 40);
    stats.examples.push(`${lineNo}행 “${text}” — ${why}`);
  }

  /* ── 행 배열 → { 학번: 이름 } ─────────────────────────── */
  XS.parseRows = function (rows) {
    const grid = (Array.isArray(rows) ? rows : []).map((r) =>
      Array.isArray(r) ? r.map(norm) : [norm(r)]
    );

    let headRow = -1;
    let cols = {};
    let mode = "fallback";
    const scan = Math.min(grid.length, 25);
    for (let i = 0; i < scan; i++) {
      const cells = grid[i];
      if (!cells || !cells.filter(Boolean).length) continue;
      let score = 0;
      const found = {};
      cells.forEach((c, j) => {
        if (!c) return;
        if (found.id == null && HEAD.id(c)) { found.id = j; score++; }
        else if (found.name == null && HEAD.name(c)) { found.name = j; score++; }
        else if (found.grade == null && HEAD.grade(c)) { found.grade = j; score++; }
        else if (found.klass == null && HEAD.klass(c)) { found.klass = j; score++; }
        else if (found.num == null && HEAD.num(c)) { found.num = j; score++; }
      });
      if (score >= 2 && (found.id != null || found.name != null)) {
        headRow = i;
        cols = found;
        break;
      }
    }
    if (headRow >= 0) {
      if (cols.id != null) mode = "id";
      else if (cols.grade != null && cols.klass != null && cols.num != null) mode = "split";
    }

    const map = {};
    const stats = { rows: 0, accepted: 0, empty: 0, skipped: 0, dupes: 0, invalid: 0, examples: [] };
    const start = headRow >= 0 ? headRow + 1 : 0;

    for (let i = start; i < grid.length; i++) {
      const cells = grid[i] || [];
      const filled = cells.filter(Boolean);
      if (!filled.length) { stats.empty++; continue; }
      stats.rows++;

      /* 같은 머리글이 중간에 한 번 더 나오는 표 */
      if ((cols.id != null && HEAD.id(cells[cols.id] || "")) ||
          (cols.name != null && HEAD.name(cells[cols.name] || "")) ||
          (filled.length === 2 && filled.every((c) => isHeaderCell(c)))) {
        stats.skipped++;
        continue;
      }
      if (isTitleRow(cells)) { stats.skipped++; continue; }

      let id = "";
      let name = "";

      /* 1) '학번' 열 */
      if (cols.id != null && cells[cols.id]) {
        id = idDigits(cells[cols.id]);
        if (cols.name != null) name = cells[cols.name] || "";
      }

      /* 2) '학년' + '반' + '번호' 열 → 학번 5자리 */
      if (!id && cols.grade != null && cols.klass != null && cols.num != null) {
        const g = idDigits(cells[cols.grade] || "");
        const c = idDigits(cells[cols.klass] || "");
        const n = idDigits(cells[cols.num] || "");
        if (g.length === 1 && c && n) {
          id = g + c.padStart(2, "0") + n.padStart(2, "0");
          if (!name && cols.name != null) name = cells[cols.name] || "";
        }
      }

      /* 3) 한 칸에 "20101 김도윤" 처럼 들어 있는 경우 */
      if (!id) {
        const single = filled.find((c) => /^\d{4,6}\s*[,\/\t ]\s*\S+/.test(c));
        if (single) {
          const m = single.match(/^(\d{4,6})\s*[,\/\t ]\s*(.+)$/);
          if (m) {
            id = m[1];
            if (!name) name = m[2];
          }
        }
      }

      /* 4) 그 밖에는 첫 5자리 숫자 칸 + 이름 칸 */
      if (!id) {
        const idIdx = cells.findIndex((c) => {
          const d = idDigits(c);
          return d.length >= 4 && d.length <= 6 && norm(c).replace(/[\d,.\s]/g, "") === "";
        });
        if (idIdx >= 0) {
          id = idDigits(cells[idIdx]);
          if (!name) {
            name = cells.find((c, j) => j !== idIdx && c && validName(c)) || "";
          }
        }
      }

      if (!id) { stats.invalid++; pushExample(stats, i + 1, filled, "학번 없음"); continue; }
      if (!/^\d{5}$/.test(id)) { stats.invalid++; pushExample(stats, i + 1, filled, "학번이 5자리가 아님"); continue; }
      /* 학번에서 학년·반을 읽으므로, 읽히지 않는 학번(학년 1~3·반 1~5·번호 1~99 밖)은 보내지 않는다. */
      if (S.util && S.util.isStudentId && !S.util.isStudentId(id)) {
        stats.invalid++;
        pushExample(stats, i + 1, filled, "학년·반 확인(1~3학년 · 1~5반)");
        continue;
      }
      const nm = norm(name);
      if (!validName(nm)) { stats.invalid++; pushExample(stats, i + 1, filled, nm ? "이름 형식 확인" : "이름 없음"); continue; }
      if (Object.prototype.hasOwnProperty.call(map, id)) stats.dupes++;
      map[id] = nm;
    }

    stats.accepted = Object.keys(map).length;
    stats.mode = mode;
    const result = { map, stats, mode, headerFound: headRow >= 0 };
    if (!stats.accepted) {
      const err = new Error(
        stats.rows
          ? "학번 5자리와 이름을 찾지 못했어요. ‘학번’·‘이름’ 열이 있는지(또는 ‘학년’·‘반’·‘번호’ 열), 학번이 5자리인지 확인해 주세요."
          : "엑셀 시트가 비어 있어요. 첫 시트에 학번과 이름을 적어 주세요."
      );
      err.stats = stats;
      throw err;
    }
    return result;
  };

  /* ── CSV 문자열 ↔ 행 배열 ────────────────────────────── */
  function parseCsv(text) {
    const s = String(text || "").replace(/^\ufeff/, "");
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cell += '"'; i++; continue; }
          quoted = false;
          continue;
        }
        cell += ch;
        continue;
      }
      if (ch === '"') { quoted = true; continue; }
      if (ch === ",") { row.push(cell); cell = ""; continue; }
      if (ch === "\r") continue;
      if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; continue; }
      cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  function csvCell(v) {
    const t = String(v == null ? "" : v);
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  /* 정리된 '학번,이름' CSV — 학번 순 */
  XS.toCsv = function (map, opts = {}) {
    const rows = Object.keys(map || {})
      .sort((a, b) => String(a).localeCompare(String(b), "en", { numeric: true }))
      .map((id) => [id, map[id]]);
    if (opts.header !== false) rows.unshift(["학번", "이름"]);
    return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
  };

  /* ── 미리보기 안내 문구 ──────────────────────────────── */
  XS.statsLine = function (stats) {
    if (!stats) return "";
    const bits = [];
    if (stats.accepted != null) bits.push(`인식 ${stats.accepted}명`);
    const skipped = (stats.empty || 0) + (stats.skipped || 0);
    if (skipped) bits.push(`빈 행·제목 ${skipped}행 건너뜀`);
    if (stats.dupes) bits.push(`중복 ${stats.dupes}건(마지막 값 사용)`);
    if (stats.invalid) bits.push(`형식 오류 ${stats.invalid}건`);
    return bits.join(" · ");
  };

  XS.modeLabel = function (mode) {
    if (mode === "id") return "‘학번’·‘이름’ 열 인식";
    if (mode === "split") return "‘학년’·‘반’·‘번호’로 학번 조합";
    if (mode === "text") return "텍스트에서 인식";
    if (mode === "current") return "현재 명렬표 그대로";
    return "5자리 학번·이름 자동 인식";
  };

  /* ── 파일 읽기 ───────────────────────────────────────── */
  function readArrayBuffer(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("파일을 읽지 못했어요."));
      reader.readAsArrayBuffer(file);
    });
  }

  async function readText(file) {
    let text = new TextDecoder("utf-8").decode(await readArrayBuffer(file));
    if (text.indexOf("\ufffd") >= 0) {
      /* 행정실 CSV는 EUC-KR(CP949)인 경우가 많다. */
      try {
        const alt = new TextDecoder("euc-kr").decode(await readArrayBuffer(file));
        if (alt.indexOf("\ufffd") < 0) text = alt;
      } catch (e) { /* 브라우저가 euc-kr을 모르면 UTF-8 결과 그대로 */ }
    }
    return text.replace(/^\ufeff/, "");
  }

  XS.isExcel = function (file) {
    const name = (file && file.name ? file.name : "").toLowerCase();
    const type = (file && file.type ? file.type : "").toLowerCase();
    return /\.(xlsx|xlsm|xlsb|xls)$/.test(name) || /spreadsheet|ms-excel/.test(type);
  };

  /**
   * 명렬표 파일 하나를 읽어 { map, csv, stats, kind, fileName, sheetName } 을 돌려준다.
   * 엑셀(.xlsx·.xls)·CSV는 열을 해석해 '학번,이름' 으로 정리하고,
   * JSON·TXT는 기존 파서(U.parseRoster)를 그대로 쓴다.
   */
  XS.readRosterFile = async function (file) {
    if (!file) throw new Error("파일을 선택해 주세요.");
    const name = file.name || "명렬표";
    const lower = name.toLowerCase();

    if (XS.isExcel(file)) {
      const XLSX = await XS.loadLib();
      let wb;
      try {
        wb = XLSX.read(new Uint8Array(await readArrayBuffer(file)), { type: "array" });
      } catch (e) {
        throw new Error(`“${name}” 을(를) 엑셀로 읽지 못했어요. .xlsx 또는 .xls 파일인지 확인해 주세요.`);
      }
      if (!wb.SheetNames || !wb.SheetNames.length) throw new Error("엑셀에 시트가 없어요.");
      const sheetName = wb.SheetNames[0];
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false, defval: "" });
      const out = XS.parseRows(rows);
      out.kind = "excel";
      out.fileName = name;
      out.sheetName = sheetName;
      out.csv = XS.toCsv(out.map);
      return out;
    }

    const text = await readText(file);

    if (lower.endsWith(".csv") || (file.type || "").toLowerCase() === "text/csv") {
      try {
        const out = XS.parseRows(parseCsv(text));
        out.kind = "csv";
        out.fileName = name;
        out.sheetName = "";
        out.csv = XS.toCsv(out.map);
        return out;
      } catch (err) {
        const map = U.parseRoster(text); // 마지막 안전망 — "20101,김도윤" 목록
        return {
          kind: "csv",
          fileName: name,
          sheetName: "",
          map,
          csv: XS.toCsv(map),
          stats: { accepted: Object.keys(map).length, mode: "text", examples: [] },
        };
      }
    }

    const map = U.parseRoster(text);
    return {
      kind: "text",
      fileName: name,
      sheetName: "",
      map,
      csv: text,
      stats: { accepted: Object.keys(map).length, mode: "text", examples: [] },
    };
  };

  /* ── 내려받기 ────────────────────────────────────────── */
  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 3000);
  }

  XS.filename = function (ext) {
    return `서울미술고등학교_명렬표_${U.ymd(new Date())}.${ext}`;
  };

  function aoaOf(map) {
    const rows = Object.keys(map || {})
      .sort((a, b) => String(a).localeCompare(String(b), "en", { numeric: true }))
      .map((id) => [String(id), map[id]]);
    return [["학번", "이름"]].concat(rows);
  }

  function sheetOf(XLSX, aoa) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 12 }, { wch: 20 }];
    if (ws["!ref"]) ws["!autofilter"] = { ref: ws["!ref"] };
    return ws;
  }

  /** 현재 명렬표(또는 비어 있으면 머리글만)를 .xlsx 로 내려받는다. */
  XS.downloadXlsx = async function (map, filename) {
    const XLSX = await XS.loadLib();
    const aoa = aoaOf(map);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheetOf(XLSX, aoa), "명렬표");
    const data = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    saveBlob(new Blob([data], { type: MIME_XLSX }), filename || XS.filename("xlsx"));
    return aoa.length - 1;
  };

  /** 빈 '학번·이름' 시트 + 작성 안내 시트가 담긴 양식. */
  XS.downloadTemplate = async function (filename) {
    const XLSX = await XS.loadLib();
    const aoa = [["학번", "이름"]];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheetOf(XLSX, aoa), "명렬표");
    const guide = [
      ["서울미술고등학교 명렬표 양식 — 작성 안내"],
      [""],
      ["1. 첫 시트 ‘명렬표’에 학번과 이름을 적습니다. (둘째 시트는 안내용이라 읽지 않습니다)"],
      ["2. 학번은 5자리 숫자입니다. 학년 1자리 + 반 2자리 + 번호 2자리"],
      ["   예) 2학년 3반 28번 → 20328"],
      ["3. ‘학년’·‘반’·‘번호’를 따로 적어도 앱이 학번으로 합칩니다."],
      ["4. 제목 행이 있어도 되고 없어도 됩니다. 빈 행은 자동으로 건너뜁니다."],
      ["5. 이 파일을 명렬표 관리 화면에 올리면 ‘학번,이름’ CSV로 정리해 미리보기로 보여 줍니다."],
      ["6. ‘저장’을 눌러야 명렬표에 반영됩니다."],
    ];
    const gs = XLSX.utils.aoa_to_sheet(guide);
    gs["!cols"] = [{ wch: 72 }];
    XLSX.utils.book_append_sheet(wb, gs, "작성 안내");
    const data = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    saveBlob(new Blob([data], { type: MIME_XLSX }), filename || "서울미술고등학교_명렬표_양식.xlsx");
  };

  /** 정리된 '학번,이름' CSV (엑셀에서 바로 열리도록 BOM 포함). */
  XS.downloadCsv = function (map, filename) {
    const text = XS.toCsv(map);
    saveBlob(new Blob(["\ufeff" + text], { type: CSV_TYPE }), filename || XS.filename("csv"));
    return Object.keys(map || {}).length;
  };
})();
;
/* ===== js/data/council-schedule.js ===== */
/* ============================================================
   SGMS v2 — 학생회 일정 기본값 (기존 SGMS 일정 화면의 형식)

   원본 `andyham0531/SGMS`의 `schedule.html` · `schedule.js`에서 가져온 것은
   **일정의 형식과 사용 흐름**이다.
     · 월 달력(일~토 7열) + 날짜 칸의 일정 미리보기
     · 날짜를 누르면 그날 일정 목록 + 등록/수정/삭제
     · 항목: 날짜 · 제목 · 시간/메모 · 장소 · 담당
   원본 Firestore에 있던 8~11월 지난 일정 17건은 옮기지 않았다.
   대신 앱을 열었을 때 바로 써 볼 수 있도록 다가오는 일정 2건만 둔다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const pad = (n) => String(n).padStart(2, "0");
  const offsetDay = (n) => {
    const x = new Date();
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() + n);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  };

  const ITEMS = [
    {
      id: "cs01",
      date: offsetDay(1),
      title: "학생회 정기회의",
      place: "도서관 세미나실",
      owner: "박소윤",
      time: "16:30",
      memo: "부서별 진행 상황 한 줄씩 준비",
    },
    {
      id: "cs02",
      date: offsetDay(7),
      title: "체육제 플러스",
      place: "운동장 · 체육관",
      owner: "고승우",
      time: "09:00~15:30",
      memo: "우천 시 체육관·강당으로 축소 운영",
    },
  ];

  S.councilSchedule = {
    year: new Date().getFullYear(),
    source: "기존 SGMS 일정 화면(schedule.html · schedule.js)의 형식",
    checkedAt: "2026-12-07",
    items: ITEMS,
  };
})();
;
/* ===== js/data/seed.js ===== */
/* ============================================================
   SGMS v2 — 초기 상태 (실서비스용)

   · 실제 사용을 시작할 때의 "빈" 상태만 만든다.
     공지·게시글·제출물·포스터·예산·아카이브·메시지·벌점·우산 대여 기록은
     모두 0건에서 시작하고, 실제 사용자가 Firestore에 쌓는다.
   · 남기는 것: 학교 기본 메타(학교명·주소·대표번호), 부서 8개,
     기본 채널 틀(전체 1 + 부서 8), 선도 근무 규칙, 우산 15자루(전부 대여 가능).
   · 계정은 함석민(andyham0531@gmail.com) 1명만 로그인 시 자동으로 최초 관리자로
     연결되고, 나머지 임원·학생은 Google 로그인 → 가입 신청 → 승인으로 들어온다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  /* ── 급식선도 운영 기준 (2026-12-07 학생회 확정) ────────────
     · 학생회는 1·2학년이 각 8명씩 — 8개 조(A~H조)에 2명씩 들어간다.
     · 시간은 12:00 – 12:25 (급식실 입구).
     · 학년은 1학년 → 2학년 순서로 주 단위 격주 (3학년은 서지 않는다).
     이 값은 화면에서 바꾸는 설정이 아니라 학생회가 정한 운영 기준이라 코드에 둔다.
     Firestore `v2_meta/duty` 에 예전 값(12:20–13:20 · [2,3,1])이 저장돼 있어도
     store.js(불러올 때 맞추기)와 db.js(문서 한 번 고치기)가 이 기준으로 맞춘다. */
  const LUNCH_STANDARD = {
    cfgVersion: 2,
    start: "12:00",
    end: "12:25",
    place: "급식실 입구",
    anchor: "2026-12-07",
    gradeCycle: [1, 2],
    teams: ["A조", "B조", "C조", "D조", "E조", "F조", "G조", "H조"],
    perDay: 2,
  };
  S.lunchStandard = LUNCH_STANDARD;

  const now = () => new Date();
  const ymd = (d) => {
    const x = d || now();
    const p = (n) => String(n).padStart(2, "0");
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
  };

  S.seed = function () {
    const currentYear = now().getFullYear();

    /* 부서 8개 — 학생회 조직도. 부서장(leadId)은 실제 계정이 승인될 때 지정한다. */
    const departments = [
      { id: "exec", name: "회장단", short: "회장", icon: "star", color: "#2b3f6b",
        desc: "전교회장·전교부회장이 학생회 전체 운영을 총괄합니다.", purpose: "학생회 운영 총괄 · 일정·결재·회의 조율", leadId: null },
      { id: "seondo", name: "선도부", short: "선도", icon: "shield", color: "#3d4a8f",
        desc: "아침·급식 선도와 우산 대여를 운영합니다.", purpose: "학생 생활 지도와 학교 시설 운영 지원", leadId: null },
      { id: "rights", name: "인권부", short: "인권", icon: "heart", color: "#6b4c8a",
        desc: "학생회 공식 Ask로 학생의 목소리를 듣습니다.", purpose: "학생 권리 보호 · 의견 수렴", leadId: null },
      { id: "promo", name: "홍보부", short: "홍보", icon: "megaphone", color: "#96405a",
        desc: "공식 인스타그램과 유튜브를 운영합니다.", purpose: "학생회 활동 기록과 홍보", leadId: null },
      { id: "budget", name: "총무부", short: "총무", icon: "wallet", color: "#2f6b70",
        desc: "예산 관리표와 행사별 예산안을 작성합니다.", purpose: "학생회 예산의 투명한 집행", leadId: null },
      { id: "arts", name: "문예부", short: "문예", icon: "palette", color: "#9a5a36",
        desc: "모든 행사의 포스터와 디자인 자산을 만듭니다.", purpose: "행사 시각 디자인과 아카이빙", leadId: null },
      { id: "planning", name: "기획부", short: "기획", icon: "pen", color: "#4b6a48",
        desc: "행사 기획서를 쓰고 선생님께 결재를 올립니다.", purpose: "행사 기획과 교내 결재", leadId: null },
      { id: "sports", name: "체육부", short: "체육", icon: "trophy", color: "#8a3f3b",
        desc: "체육제를 총괄하고 매년 기록을 인수인계합니다.", purpose: "체육 행사 운영과 연도별 아카이브", leadId: null },
    ];

    /* 기본 채널 틀 — 전체 공지 1개 + 부서 8개. 대화는 비어 있다. */
    const channels = [
      { id: "general", name: "전체 공지", type: "all", desc: "학생회 공지" },
      ...departments.map((d) => ({
        id: "dept-" + d.id,
        name: d.name,
        type: "dept",
        deptId: d.id,
        desc: d.name + " 업무 채널",
      })),
    ];

    /* 학교 공식 홈페이지(seoul-art.sen.hs.kr)에서 확인한 학교 기본 정보 */
    const schoolSite = {
      name: "서울미술고등학교",
      url: "https://seoul-art.sen.hs.kr/",
      address: "[08802] 서울 관악구 남부순환로247길 26 (봉천동, 서울미술고등학교)",
      phone: "02-872-2111",
      phoneNote: "02-872-2111 ~3",
      fax: "02-872-2115",
      mapUrl: "https://seoul-art.sen.hs.kr/14973/subMenu.do",
      mealUrl: "https://seoul-art.sen.hs.kr/51438/subMenu.do",
      boards: {
        letter: { label: "가정통신문", url: "https://seoul-art.sen.hs.kr/30187/subMenu.do" },
        award: { label: "외부 실기대회 / 공모전 수상내역", url: "https://seoul-art.sen.hs.kr/30448/subMenu.do" },
      },
      verified: "2026-12-07",
    };

    /* 선도 근무 규칙 (2026학년도 학생회 확인 사항 — 기록이 아니라 운영 규칙) */
    const seondo = {
      duty: {
        morning: {
          weekday: 1, start: "07:30", end: "08:55",
          place: "정문 · 중앙 현관",
          leaders: [],
          teacher: "학생부 선생님",
          note: "선도부장과 차장이 함께 서고, 학생부 선생님이 지도합니다.",
        },
        lunch: Object.assign({}, LUNCH_STANDARD, {
          gradeCycle: LUNCH_STANDARD.gradeCycle.slice(),
          teams: LUNCH_STANDARD.teams.slice(),
          /* 조원은 개인정보라 비워 둔다 — 선도부가 화면에서 정한다. */
          rosters: { "A조": [], "B조": [], "C조": [], "D조": [], "E조": [], "F조": [], "G조": [], "H조": [] },
          rostersSavedAt: null,
        }),
      },
      records: [],
      lunchCounts: {},
      morningRecords: [],
      /* 학교 비품 — 우산 15자루. 대여 기록은 비어 있다. */
      umbrellas: Array.from({ length: 15 }, (_, i) => ({ number: i + 1, status: "free" })),
    };

    return {
      version: 4,
      meta: {
        createdAt: now().toISOString(),
        currentYear,
        viewYear: currentYear,
        mode: "live",
        school: "서울미술고등학교",
        motto: "아름다움을 창조하는 참사람이 되자",
      },
      session: { userId: null },

      /* 전교생 화면 */
      student: { studentId: "", name: "", className: "", grade: "" },
      meals: [],
      timetable: { className: "", days: [] },
      electives: [],
      personalEvents: [],

      /* 공지 · 커뮤니티 · 일정 */
      studentNotices: [],
      community: { blocked: [], posts: [] },
      /* 내 계정에만 저장되는 개인 상태 (좋아요·북마크·숨김·차단한 닉네임)
         — 게시글 문서(v2_posts)에 넣으면 모두에게 보이므로 프로필 문서에 둔다. */
      myCommunity: { liked: [], bookmarked: [], hidden: [], blocked: [] },
      schoolSchedule: [],
      events: [],
      notifications: [],
      todos: [],
      activity: [],

      /* 학교 정보 */
      schoolSite,
      schoolFeed: [],

      /* 학생회 */
      departments,
      channels,
      users: [],
      roster: {},
      messages: {},
      readAt: {},
      reviewNotes: {},

      /* 선도부 */
      seondo,

      /* 부서 워크스페이스 */
      rights: { asks: [], faqs: [] },
      promo: { posts: [], requests: [], videos: [] },
      budget: { year: currentYear, total: 0, events: [], expenses: [], orderReports: [] },
      arts: { requests: [], posters: [], feedback: [] },
      planning: { proposals: [] },
      exec: { minutes: [] },
      minutes: [],
      sports: {
        title: "", date: "", place: "",
        teams: [],
        bracket: { quarters: [], semis: [], final: [] },
        timeline: [],
        archive: [],
        sportsList: ["피구", "농구", "줄다리기", "계주", "응원전", "이어달리기"],
        checklist: [],
        reports: [],
      },
      archive: [],
    };
  };
})();
;
/* ===== js/store.js ===== */
/* ============================================================
   SGMS v2 — store
   앱의 모든 화면은 이 모듈만 바라본다.

   · 상태는 메모리(state)에 두고, 저장은 js/db.js가 Firestore `v2_*`
     컬렉션과 실시간(onSnapshot)으로 맞춘다. store.save() → S.db.save()
   · 초기 상태는 js/data/seed.js(실서비스용 빈 상태)에서 온다.
     실제 데이터는 Google 로그인 후 Firestore에서 채워진다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;

  /* 급식선도 조 편성 — A~H 8개 조, 2주 단위 고정.
     · 1주차(홀수 주) 월~목 = A·B·C·D / 2주차(짝수 주) 월~목 = E·F·G·H
     · 금요일은 8주 주기: 1주=A, 2주=E, 3주=B, 4주=F, 5주=C, 6주=G, 7주=D, 8주=H
     duty.js와 이 스토어가 같은 규칙을 쓰도록 여기에 한 번만 둔다. */
  const WEEK_MS = 7 * 86400000;
  function mondayOf(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  }
  function weekIndexOn(dateYmd, lunch) {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateYmd || ""));
    if (!d) return null;
    const day = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
    const anchor = lunch && lunch.anchor ? new Date(lunch.anchor + "T00:00:00") : mondayOf(day);
    return Math.round((mondayOf(day) - mondayOf(anchor)) / WEEK_MS);
  }
  function lunchTeamFor(dateYmd, lunch) {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateYmd || ""));
    if (!d || !lunch || !Array.isArray(lunch.teams) || !lunch.teams.length) return null;
    const day = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
    const dow = day.getDay();
    if (dow < 1 || dow > 5) return null;
    const teams = lunch.teams;
    const half = Math.floor(teams.length / 2) || teams.length;
    const weeks = weekIndexOn(dateYmd, lunch);
    const firstWeek = ((weeks % 2) + 2) % 2 === 0;
    const base = firstWeek ? 0 : half;
    if (dow <= 4) return teams[base + (dow - 1)] || null;
    const block = Math.floor(weeks / 2);
    return teams[base + (((block % half) + half) % half)] || null;
  }

  /* ── 시간표 학급 선택 (이 기기에만 저장) ───────────────── */
  const TT_KEY = "smhs-plus.tt-class";
  /* 우리 학교는 학년마다 1~5반까지다 — 저장된 선택값도 이 범위만 받는다. */
  const CLASS_LIMITS = { grades: [1, 2, 3], classes: [1, 2, 3, 4, 5] };

  /* 나이스가 돌려주는 학급 이름("2학년 3반")을 읽는 함수.
     학생의 학년·반은 이 함수가 아니라 학번(20328)에서 나온다 — 아래 timetableMine 참고. */
  function parseClassLabel(label) {
    const m = /(\d)\s*학년\s*(\d)\s*반/.exec(String(label || ""));
    return m ? { grade: Number(m[1]), cls: Number(m[2]) } : null;
  }

  /* 저장한 시간표 학급 선택 — 누가 골랐는지(studentId)도 함께 남긴다.
     같은 기기에 다른 학생이 로그인하거나 진급해 학번이 바뀌면 그 값을 버리고
     새 학번의 학급을 기본값으로 쓴다. */
  function readTtPref() {
    try {
      const raw = localStorage.getItem(TT_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      const grade = Number(p && p.grade);
      const cls = Number(p && p.cls);
      if (CLASS_LIMITS.grades.includes(grade) && CLASS_LIMITS.classes.includes(cls)) {
        return { grade, cls, studentId: String((p && p.studentId) || "").trim() };
      }
    } catch (e) {
      /* 저장값이 없거나 망가졌으면 기본값을 쓴다. */
    }
    return null;
  }

  /* ── 상태 ─────────────────────────────────────────────
     실서비스 초기 상태(빈 상태)로 시작하고, 로그인 후 Firestore에서 채운다. */
  const state = S.seed();
  /* 기본값 원본 — Firestore 컬렉션이 비어 있거나 일부만 있어도
     부서 8개와 기본 채널(전체 + 부서)은 늘 화면에 있어야 한다.
     (예전에는 v2_channels 가 빈 컬렉션이면 화면 상태의 채널도 []가 되어
      메시지 화면이 채널을 찾지 못하고 열리지 않았다.) */
  const BASE_SEED = S.seed();
  const BASE = { departments: BASE_SEED.departments, channels: BASE_SEED.channels };

  /* ── 급식선도 운영 기준 맞추기 ────────────
     기준은 seed.js의 `S.lunchStandard`(12:00–12:25 · 1→2학년 · A~H조 2명) 하나뿐이다.
     Firestore `v2_meta/duty` 에 예전 값(12:20–13:20 · [2,3,1])이 저장되어 있으면
     그 값이 코드 기본값을 덮어쓰므로, 불러온 설정에서 운영 기준 항목만 다시 맞춘다.
     조원 편성(rosters)·저장 시각처럼 사람이 남긴 값은 건드리지 않는다. */
  const LUNCH_KEYS = ["cfgVersion", "start", "end", "place", "anchor", "perDay"];
  function normalizeLunchConfig() {
    const std = S.lunchStandard;
    const duty = state.seondo && state.seondo.duty;
    if (!std || !duty) return false;
    const lunch = duty.lunch || (duty.lunch = {});
    let changed = false;
    LUNCH_KEYS.forEach((k) => {
      if (std[k] !== undefined && lunch[k] !== std[k]) { lunch[k] = std[k]; changed = true; }
    });
    if (std.gradeCycle && JSON.stringify(lunch.gradeCycle || null) !== JSON.stringify(std.gradeCycle)) {
      lunch.gradeCycle = std.gradeCycle.slice();
      changed = true;
    }
    if (std.teams && JSON.stringify(lunch.teams || null) !== JSON.stringify(std.teams)) {
      lunch.teams = std.teams.slice();
      changed = true;
    }
    return changed;
  }

  /* 기본 항목 중 빠진 것만 뒤에 붙인다 — 사용자가 고친 이름·설정은 그대로 둔다. */
  function fillMissing(list, base) {
    base.forEach((b) => {
      if (!list.some((x) => x && x.id === b.id)) list.push(Object.assign({}, b));
    });
    return list;
  }

  /* 마지막 로그인 사용자만 이 기기에 기억해 둔다. Safari 재진입·새로고침 때
     Firebase 응답을 기다리지 않고 바로 그 사용자의 화면(학생회 모드 등)을 그리기 위해서다.
     명렬표나 다른 학생의 정보는 저장하지 않는다. */
  const SESSION_KEY = "smhs-plus.me";
  const ME_FIELDS = ["id", "name", "studentId", "role", "position", "deptId", "status", "verified", "transferred", "founder"];
  function restoreMe() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const me = JSON.parse(raw);
      if (!me || !me.id) return;
      const user = {};
      ME_FIELDS.forEach((k) => { if (me[k] !== undefined) user[k] = me[k]; });
      state.session = { userId: user.id };
      if (!state.users.some((u) => u.id === user.id)) state.users.push(user);
    } catch (e) {
      /* 기억해 둔 값이 망가졌으면 그냥 로그인 전 화면부터 시작한다 */
    }
  }
  restoreMe();

  /* 세션에서 쓰는 비밀번호·토큰은 저장하지 않는다. 계정은 Firebase Auth가 관리한다. */
  S.store = {
    state,
    /* 저장은 Firestore로 — db.js가 바뀐 항목만 골라 쓴다. */
    save() {
      if (S.db) S.db.save(state);
    },
    reset() {
      const fresh = S.seed();
      Object.keys(state).forEach((k) => delete state[k]);
      Object.assign(state, fresh);
    },
    /* db.js가 로그인 직후·로그아웃 때 부른다 */
    rememberMe(me) {
      try {
        if (!me || !me.id) {
          localStorage.removeItem(SESSION_KEY);
          return;
        }
        const slim = {};
        ME_FIELDS.forEach((k) => { if (me[k] !== undefined) slim[k] = me[k]; });
        localStorage.setItem(SESSION_KEY, JSON.stringify(slim));
      } catch (e) {
        /* 저장 실패는 무시 (시크릿 모드 등) */
      }
    },

    /* ── 세션 ───────────────────────────────────────────
       로그인 상태는 Firebase Auth가 정한다(db.js). 여기서는 그 uid로
       v2_users 문서를 찾기만 한다. */
    me() {
      const id = state.session?.userId;
      return id ? state.users.find((u) => u.id === id) || null : null;
    },
    login() {
      /* 실서비스에서는 Google 로그인만 쓴다 — 계정 전환 UI 없음 */
    },
    logout() {
      state.session = state.session || {};
      state.session.userId = null;
      if (S.db) S.db.signOut();
    },
    /* 가입 신청 — 실제 Firestore(v2_users) 문서를 만든다. */
    async apply(payload) {
      if (!S.db) throw new Error("Firebase 연결을 기다려 주세요.");
      const user = await S.db.applyUser(payload);
      this.save();
      return user;
    },

    /* ── 권한 ─────────────────────────────────────────── */
    isPending() {
      return this.me()?.status === "pending";
    },
    isRejected() {
      return this.me()?.status === "rejected";
    },
    /* 재학생 전용 기능(우산·인권 Ask·커뮤니티)을 쓸 수 있는 계정인지 —
       화면을 막는 것과 별개로 저장 직전에 한 번 더 확인한다. */
    isApprovedUser() {
      const me = this.me();
      return !!me && me.status === "approved";
    },
    /* 거부된 계정이 다시 신청했는지 — 거부 시각보다 신청 시각이 뒤면 재신청으로 본다.
       본인은 status 를 바꿀 수 없으므로(보안 규칙) status 는 rejected 그대로 두고,
       신청서 내용과 appliedAt 만 새로 쓰는 방식이다. */
    isReapplied(user) {
      const u = user || this.me();
      if (!u || u.status !== "rejected" || !u.appliedAt || !u.rejectedAt) return false;
      const applied = Date.parse(u.appliedAt);
      const rejected = Date.parse(u.rejectedAt);
      return Number.isFinite(applied) && Number.isFinite(rejected) && applied > rejected;
    },
    /* 거부된 뒤 다시 신청한 계정 — 승인 화면의 검토 큐에 다시 올린다. */
    reapplyQueue() {
      return state.users.filter((u) => u.status === "rejected" && !u.transferred && this.isReapplied(u));
    },
    /* 가입이 거부된 본인의 재신청 — 거부 사유를 확인한 뒤 신청서(사진·부서·이름)를 새로 낸다.
       승인·거부는 그대로 학생회·선생님이 하고, 승인되면 바로 들어올 수 있다. */
    async reapply(payload = {}) {
      const me = this.me();
      if (!me || me.status !== "rejected") return null;
      const isTeacher = me.signupRole === "teacher";
      const patch = {
        name: String(payload.name || me.name || "").trim(),
        appliedAt: new Date().toISOString(),
        note: String(payload.note || "").trim(),
      };
      if (!isTeacher) {
        /* 사진은 두 모양으로 들어온다 — 신청 폼은 압축 결과({dataUrl,bytes,name}),
           저장된 문서는 {photo,size,fileName}. 둘 다 받아 문서 모양으로 맞춘다. */
        const src = payload.verification || me.verification;
        patch.verification = src ? {
          type: src.type || "idcard",
          photo: src.photo || src.dataUrl || null,
          fileName: src.fileName || src.name || "camera.jpg",
          size: src.size != null ? src.size : src.bytes,
          uploadedAt: new Date().toISOString(),
          purged: false,
        } : null;
        patch.requestedDept = payload.requestedDept || null;
        patch.signupRole = me.signupRole || "student";
      }
      if (S.db && S.db.reapplyMyApplication) {
        await S.db.reapplyMyApplication(patch);
      }
      Object.assign(me, patch);
      state.users = state.users.map((u) => (u.id === me.id ? Object.assign({}, u, patch) : u));
      this.rememberMe(this.me());
      return this.me();
    },
    /* 승인 권한 — 전교회장 · 7개 부서장(부장단) · 선생님.
       차장·임원·일반 학생은 승인할 수 없다. */
    canApprove() {
      const me = this.me();
      if (!me || me.status !== "approved" || me.transferred) return false;
      return ["president", "admin"].includes(me.role) || me.role === "teacher" || this.isDeptHead(me);
    },
    /* 선생님 가입 승인 권한 — 회장단(전교회장·전교부회장) · 최고관리자 · 기존 교사만.
       부서장(부장단)은 학생 가입만 승인하고, 교사 권한은 줄 수 없다. */
    canApproveTeacher() {
      const me = this.me();
      if (!me || me.status !== "approved" || me.transferred) return false;
      return ["president", "vice", "admin", "teacher"].includes(me.role);
    },
    /* 교사 가입 신청인지 — 화면 분기용 */
    isTeacherApplicant(user) {
      return user?.signupRole === "teacher";
    },
    /* 부서장(부장)인지 — 부서의 leadId와 내 id가 같은지로 판단하고,
       leadId가 비어 있는 부서는 직책에 "부장"이 적힌 부서원을 부서장으로 본다.
       (구성원 관리에는 선도부장으로 보이는데 회장단·결재함에는 "부서장 미정"으로
        보이던 불일치를 한 기준으로 맞춘다.) */
    isDeptHead(user) {
      const u = user || this.me();
      if (!u || !u.deptId) return false;
      const d = this.dept(u.deptId);
      if (!d) return false;
      if (d.leadId) return d.leadId === u.id;
      return /부장/.test(String(u.position || ""));
    },
    /* 부장단(전교회장 포함) — 승인·전체 열람을 함께 쓰는 운영진 */
    isLeader(user) {
      const u = user || this.me();
      if (!u) return false;
      return ["president", "admin"].includes(u.role) || this.isDeptHead(u);
    },
    /* 신분 — 화면·필터가 같은 기준을 쓰도록 한 곳에서 정한다.
       선생님 · 학생회(부서 소속 또는 회장단) · 일반 학생.
       예전에 일반 학생이 role 'member'(부서 없음)로 저장된 계정도 학생으로 본다. */
    roleKind(user) {
      const u = user || this.me();
      if (!u) return "student";
      if (u.role === "teacher") return "teacher";
      if (u.role === "president" || u.role === "vice" || u.role === "admin") return "council";
      if (u.deptId) return "council";
      return "student";
    },
    /* 화면에 보여 줄 권한 이름 */
    leaderLabel(user) {
      const u = user || this.me();
      if (!u) return "—";
      if (u.role === "teacher") return "선생님";
      if (["admin", "president", "vice"].includes(u.role)) return this.roleLabel(u.role);
      if (this.roleKind(u) === "student") return "일반 학생";
      if (this.isDeptHead(u)) return "부장";
      if (/차장/.test(String(u.position || ""))) return "차장";
      return "부원";
    },
    isCouncilMember() {
      const me = this.me();
      if (!me || me.status !== "approved" || me.verified !== true || me.transferred) return false;
      return !!me.deptId || ["president", "vice", "teacher", "admin"].includes(me.role);
    },
    /* 회장단(전교회장·전교부회장) — 학생회 최고 관리자.
       부서를 가리지 않고 모든 부서의 화면과 제출물을 본다. */
    isExecOfficer(user) {
      const u = user || this.me();
      if (!u || u.transferred) return false;
      if (["president", "vice", "admin"].includes(u.role)) return true;
      return u.deptId === "exec" && /회장/.test(String(u.position || ""));
    },
    canViewAll() {
      const me = this.me();
      if (!me || me.transferred) return false;
      return this.isExecOfficer(me) || me.role === "teacher" || this.isDeptHead(me);
    },
    /* 제출물 검토 의견 — 전체를 보는 사람(회장단·부서장·교사)이 남긴다. */
    canReviewSubmissions() {
      const me = this.me();
      if (!me || me.status !== "approved" || this.isReadOnly()) return false;
      return this.canViewAll();
    },
    /* 게시판 신고·숨김 검토 — 인권부 · 전교회장 · 선생님 */
    canModerate() {
      const me = this.me();
      if (!me || me.transferred) return false;
      return ["president", "admin"].includes(me.role) || me.role === "teacher" || me.deptId === "rights";
    },
    isTeacher() {
      return this.me()?.role === "teacher";
    },
    isReadOnly() {
      return state.meta.viewYear !== state.meta.currentYear;
    },
    /* 권한 이름의 단일 기준 — 드롭다운·배지·안내 표가 모두 이 값을 쓴다.
       president 전교회장 · vice 전교부회장 · admin 최고 관리자 ·
       head 부장 · deputy 차장 · member 부원(부서가 없으면 일반 학생) ·
       teacher 선생님 · student 일반 학생 */
    /* 화면에 보여 줄 직책 — 회장단은 권한 이름(전교회장·전교부회장·최고 관리자)으로,
       부서 사람은 저장된 직책(예: 선도부장)으로 보여 준다. */
    roleDisplay(user) {
      const u = user || this.me();
      if (!u) return "";
      if (u.role === "teacher") return u.position || "선생님";
      if (["president", "vice", "admin"].includes(u.role)) return this.roleLabel(u.role);
      return String(u.position || "").replace(/^\S+부\s+/, "") || this.roleLabel(u.role, u);
    },
    roleLabel(role, user) {
      const u = role && typeof role === "object" ? role : user;
      const key = role && typeof role === "object" ? role.role : role;
      if (!key) return "구성원";
      if (key === "teacher") return "선생님";
      if (key === "admin") return "최고 관리자";
      if (key === "president") return "전교회장";
      if (key === "vice") return "전교부회장";
      if (key === "head") return "부장";
      if (key === "deputy") return "차장";
      if (key === "member") return u && u.deptId ? "부원" : "일반 학생";
      if (key === "student") return "일반 학생";
      return "구성원";
    },
    canEdit(deptId) {
      if (this.isReadOnly()) return false;
      if (this.canViewAll()) return true;
      return this.me()?.deptId === deptId;
    },

    /* ── 조회 ─────────────────────────────────────────── */
    dept(id) {
      return state.departments.find((d) => d.id === id) || null;
    },
    deptOf(user) {
      return user?.deptId ? this.dept(user.deptId) : null;
    },
    usersInDept(id) {
      return state.users.filter((u) => u.deptId === id && u.status === "approved" && !u.transferred);
    },
    leadOf(deptId) {
      const d = this.dept(deptId);
      return state.users.find((u) => u.id === d?.leadId) || null;
    },
    /* 부서 대표의 직함 — 맡은 사람의 직책을 먼저 쓰고, 없으면 부서 기준(회장단은 전교회장) */
    /* 부서장 표시 — 부서 leadId가 비어 있어도 직책이 "부장"인 부서원을 부서장으로 보여 준다.
       (구성원 관리의 직책과 부서 화면의 부서장 표시가 서로 달라 보이던 문제) */
    deptLeadName(deptId) {
      const lead = this.leadOf(deptId);
      if (lead) return lead.name;
      const members = this.usersInDept(deptId);
      const head = members.find((u) => /부장/.test(String(u.position || "")));
      return head ? head.name : "";
    },
    leadTitle(deptId) {
      const lead = this.leadOf(deptId) || this.usersInDept(deptId).find((u) => /부장/.test(String(u.position || "")));
      const pos = String(lead?.position || "").trim();
      if (pos) return pos.replace(/^\S+부\s+/, "").replace(/^회장단\s+/, "") || pos;
      return deptId === "exec" ? "전교회장" : "부장";
    },
    user(id) {
      return state.users.find((u) => u.id === id) || null;
    },
    pendingUsers() {
      return state.users.filter((u) => u.status === "pending");
    },
    /* 승인 화면에서 확인해야 할 건수 — 새로 낸 신청(pending) + 거부 뒤 다시 낸 신청(rejected·재신청).
       사이드바·하단 탭 배지가 관리자 콘솔 탭 숫자와 같은 값을 쓰도록 한 곳에서 쉈다. */
    reviewQueueCount() {
      return this.pendingUsers().length + this.reapplyQueue().length;
    },
    approvedUsers() {
      return state.users.filter((u) => u.status === "approved" && !u.transferred);
    },
    /* 학생회 명단(전출자 포함) — 구성원 화면에서 전출 표시를 위해.
       일반 학생(role 'student', 부서 없음)은 절대 들어가지 않는다. */
    councilMembers() {
      return state.users.filter(
        (u) => u.status === "approved" && u.role !== "teacher" &&
          (!!u.deptId || ["president", "vice", "admin"].includes(u.role))
      );
    },
    /* 구성원 화면용: 승인된 전원(전출자·교사 포함) */
    directory() {
      return state.users.filter((u) => u.status === "approved");
    },
    councilStats() {
      const list = this.councilMembers();
      return {
        total: list.length,
        active: list.filter((u) => !u.transferred).length,
        transferred: list.filter((u) => u.transferred).length,
      };
    },
    nameOf(studentId) {
      return state.roster[String(studentId || "").trim()] || null;
    },
    /* 가입 신청 이름 ↔ 명렬표 이름 대조 — 가입 승인 화면에서만 보여 준다.
       · match    : 이름이 같다(앞뒤 공백은 빼고 비교)
       · mismatch : 같은 학번인데 이름이 다르다 → 신청·명렬표 이름을 함께 보여 준다
       · missing  : 명렬표에 그 학번이 없다
       · noroster : 명렬표가 아직 비어 있어 대조할 수 없다
       · none     : 학번이 없는 계정(선생님) */
    rosterCheck(user) {
      const id = String((user && user.studentId) || "").trim();
      const signupName = String((user && user.name) || "").trim();
      if (!id) return { state: "none", studentId: "", signupName };
      const entries = Object.keys(state.roster || {}).length;
      if (!entries) return { state: "noroster", studentId: id, signupName };
      const rosterName = String(this.nameOf(id) || "").trim();
      if (!rosterName) return { state: "missing", studentId: id, signupName };
      if (rosterName === signupName) return { state: "match", studentId: id, signupName, rosterName };
      return { state: "mismatch", studentId: id, signupName, rosterName };
    },
    /* 부서 8개 · 기본 채널(전체 공지 + 부서 8)을 빠짐없이 채운다.
       Firestore가 비었거나 일부만 있어도 앱은 늘 같은 틀로 동작한다. */
    ensureBase() {
      if (!Array.isArray(state.departments)) state.departments = BASE.departments.map((d) => Object.assign({}, d));
      else fillMissing(state.departments, BASE.departments);
      if (!Array.isArray(state.channels)) state.channels = [];
      fillMissing(state.channels, BASE.channels);
      if (!state.messages || typeof state.messages !== "object") state.messages = {};
      if (!state.readAt || typeof state.readAt !== "object") state.readAt = {};
      return state.channels;
    },
    channel(id) {
      this.ensureBase();
      return state.channels.find((c) => c.id === id) || null;
    },
    /* 어디로 들어와도 열 수 있는 첫 채널 — 전체 공지 → 첫 부서 순 */
    defaultChannel() {
      this.ensureBase();
      const visible = state.channels.filter((c) => this.canSeeChannel(c));
      return state.channels.find((c) => c.id === "general" && this.canSeeChannel(c)) || visible[0] || null;
    },
    /* 채널이 보이는 범위 — 전체는 모두, 부서 채널은 내 소속 부서만(선생님은 전체),
       1:1·프로젝트 그룹방은 참여자만. 다른 부서 채널은 목록에도 열리지 않는다. */
    canSeeChannel(channel) {
      const c = channel;
      const me = this.me();
      if (!c || !me) return false;
      if (c.type === "all") return true;
      if (c.type === "dept") {
        if (me.role === "teacher") return true;
        return !!me.deptId && me.deptId === c.deptId;
      }
      if (c.type === "dm" || c.type === "group") return this.participants(c).includes(me.id);
      return true;
    },
    channelsForMe() {
      this.ensureBase();
      return state.channels.filter((c) => this.canSeeChannel(c));
    },
    unread(channelId) {
      const list = state.messages[channelId] || [];
      const since = state.readAt?.[channelId] || 0;
      const me = this.me();
      return list.filter((m) => new Date(m.at).getTime() > since && m.userId !== me?.id).length;
    },
    totalUnread() {
      return this.channelsForMe().reduce((n, c) => n + this.unread(c.id), 0);
    },
    notices() {
      return state.notifications || [];
    },
    unreadNotices() {
      return this.notices().filter((n) => !n.read).length;
    },

    /* ── 학번 → 학년·반·번호 (한 곳에서만 계산) ───────────────
       학번 5자리는 학년(1) + 반(2) + 번호(2)다(20328 → 2학년 3반 28번).
       홈 인사·시간표·내 벌점·가입 승인·명렬표가 모두 이 함수를 거친다. */
    parseStudentId(value) {
      return U.parseStudentId(value);
    },
    /* 로그인한 학생의 학번 — 선생님·게스트는 "" */
    myStudentId() {
      const me = this.me();
      return String((me && me.studentId) || "").trim();
    },
    /* 내 학급 — 학번에서 파생한다(따로 저장해 둔 값을 쓰지 않는다). */
    myClass() {
      return U.parseStudentId(this.myStudentId());
    },
    myClassLabel() {
      const p = this.myClass();
      return p ? p.label : "";
    },
    /* ── 전교생 앱 ────────────────────────────────────── */
    student() {
      return state.student;
    },
    setStudent(patch) {
      state.student = { ...state.student, ...patch };
      this.save();
    },
    lookup(studentId) {
      const id = String(studentId || "").trim();
      if (!id) return null;
      const name = this.nameOf(id);
      if (!name) return null;
      return { studentId: id, name };
    },
    mealToday(offset = 0) {
      const ymd = U.ymd(U.day(offset));
      return state.meals.find((m) => m.date === ymd) || null;
    },
    timetableToday() {
      let target = new Date();
      if (target.getDay() === 0) target = U.addDays(target, 1);
      if (target.getDay() === 6) target = U.addDays(target, 2);
      const ymd = U.ymd(target);
      return state.timetable.days.find((d) => d.date === ymd) || state.timetable.days[0] || null;
    },
    /* 우산 목록 — 번호를 숫자로 정렬한다(문자열 정렬이면 1, 10, 11, 2 …로 섞인다). */
    umbrellaList() {
      const num = (u) => Number(u && u.number) || 0;
      return [...(state.seondo.umbrellas || [])].sort((a, b) => num(a) - num(b));
    },
    umbrellaStats() {
      const list = state.seondo.umbrellas || [];
      return {
        total: list.length,
        free: list.filter((u) => u.status === "free").length,
        rented: list.filter((u) => u.status === "rent").length,
        /* 연체는 저장값이 아니라 오늘 날짜로 계산한다(예전에 0으로 남은 값 무시) */
        overdue: list.filter((u) => u.status === "rent" && this.umbrellaDueInfo(u).overdue > 0).length,
      };
    },
    umbrellaOf(studentId) {
      return state.seondo.umbrellas.find(
        (u) => u.status === "rent" && u.studentId === String(studentId)
      ) || null;
    },
    /* 우산 반납 기한 정보 — 오늘 기준 경과일·연체일과 독촉 단계.
       대여하면 기한은 다음 날(due)이고, 그날까지는 연체 0일이다.
       · stage "due"   : 빌린 다음 날 — 오늘이 반납일
       · stage "over1" : 1일 연체 / "over2" : 2일 연체 / "over3" : 3일 이상 연체
       rentedAt 이 없는 예전 기록은 기한 하루 전을 대여일로 본다(대여=due-1). */
    umbrellaDueInfo(u) {
      const blank = { rentedDays: 0, overdue: 0, stage: null, dueAt: null, rentedAtYmd: null };
      if (!u || u.status !== "rent") return blank;
      const today = U.startOfDay(new Date());
      const parse = (ymd, fallback) => {
        const d = new Date(String(ymd || "") + "T00:00:00");
        return Number.isFinite(d.getTime()) ? d : fallback;
      };
      const dueAt = parse(u.due, U.addDays(today, 1));
      const overdue = Math.max(0, Math.round((today - dueAt) / U.DAY));
      const rentedAt = parse(u.rentedAt, U.addDays(dueAt, -1));
      const rentedDays = Math.max(0, Math.round((today - rentedAt) / U.DAY));
      let stage = null;
      if (overdue >= 3) stage = "over3";
      else if (overdue === 2) stage = "over2";
      else if (overdue === 1) stage = "over1";
      else if (rentedDays >= 1) stage = "due";
      return { rentedDays, overdue, stage, dueAt: U.ymd(dueAt), rentedAtYmd: U.ymd(rentedAt) };
    },
    /* 저장된 overdue 값을 오늘 기준으로 다시 계산해 맞춘다.
       (지금까지는 대여할 때 0으로만 두고 다시 계산하지 않아, 기한이 지나도
        화면·통계가 계속 「대여중」으로 보였다.) 값이 바뀔 때만 저장한다. */
    syncUmbrellaOverdue() {
      let changed = false;
      (state.seondo.umbrellas || []).forEach((u) => {
        const info = this.umbrellaDueInfo(u);
        const next = u.status === "rent" ? info.overdue : 0;
        if ((Number(u.overdue) || 0) !== next) {
          u.overdue = next;
          changed = true;
        }
      });
      if (changed) this.save();
      return changed;
    },
    /* 반납 독촉을 보낼 수 있는 사람 — 선도부·회장단·관리자(선생님 포함).
       우산 대여 화면의 관리 카드와 선도부 우산 관리가 같은 기준을 쓴다. */
    canManageUmbrella(user) {
      const u = user || this.me();
      if (!u || u.status !== "approved" || u.transferred) return false;
      if (["admin", "president", "vice"].includes(u.role)) return true;
      return u.deptId === "seondo";
    },
    /* 우산 대여 — 로그인한 본인의 학번으로만. 다른 학번으로 대신 빌릴 수 없다.
       · 번호를 고를 수 있고(비우면 빌릴 수 있는 첫 우산), 대여 전 책임 확인(ack)이 필요하다.
       (화면에서 입력칸을 잠그는 것과 별개로 저장 직전에 한 번 더 확인한다) */
    rentUmbrella(studentId, name, { number, ack } = {}) {
      const me = this.me();
      if (!me || me.status !== "approved") {
        return { ok: false, reason: "로그인한 재학생만 우산을 빌릴 수 있어요." };
      }
      const myId = String(me.studentId || "").trim();
      const id = String(studentId || "").trim();
      if (!myId) return { ok: false, reason: "계정에 학번이 없어 대여할 수 없어요. 학생회에 알려 주세요." };
      if (id !== myId) return { ok: false, reason: "본인 학번으로만 빌릴 수 있어요." };
      if (this.umbrellaOf(id)) return { ok: false, reason: "이미 대여 중인 우산이 있어요." };
      if (ack !== true) return { ok: false, reason: "분실·미반납 시 책임 확인에 먼저 동의해 주세요." };
      const list = this.umbrellaList();
      let free = null;
      if (number != null && String(number).trim() !== "") {
        free = list.find((u) => String(u.number) === String(number).trim()) || null;
        if (!free) return { ok: false, reason: "그 번호의 우산을 찾지 못했어요." };
        if (free.status !== "free") return { ok: false, reason: `${free.number}번 우산은 지금 빌릴 수 없어요. 다른 번호를 골라 주세요.` };
      } else {
        free = list.find((u) => u.status === "free") || null;
      }
      if (!free) return { ok: false, reason: "대여 가능한 우산이 없습니다." };
      Object.assign(free, {
        status: "rent",
        studentId: id,
        name: this.nameOf(id) || me.name || name || "",
        rentedAt: U.ymd(new Date()),
        due: U.ymd(U.day(1)),
        overdue: 0,
        lastRemindedYmd: null,
        lastRemindStatus: null,
        /* 대여 확인(책임 동의) 시각 — 나중에 분실·미반납 분쟁 때 근거가 된다. */
        rentAckAt: new Date().toISOString(),
        returnPhoto: null,
        returnedAt: null,
      });
      this.save();
      return { ok: true, umbrella: free };
    },
    /* 우산 반납 — 사진 인증이 필수다(우산꽂이에 꽂은 모습).
       사진은 선도부가 「확인 완료」를 누를 때까지 보관하고, 그때 바로 지운다. */
    returnUmbrellaOf(studentId, { photo } = {}) {
      const me = this.me();
      const id = String(studentId || "").trim();
      if (!me || me.status !== "approved") {
        return { ok: false, reason: "로그인한 재학생만 반납할 수 있어요." };
      }
      if (this.roleKind(me) !== "council" && id !== String(me.studentId || "").trim()) {
        return { ok: false, reason: "본인 우산만 반납할 수 있어요." };
      }
      const u = this.umbrellaOf(id);
      if (!u) return { ok: false, reason: "대여 중인 우산이 없습니다." };
      if (!photo || !photo.dataUrl) {
        return { ok: false, reason: "우산꽂이에 꽂은 사진을 올려야 반납할 수 있어요." };
      }
      const overdue = this.umbrellaDueInfo(u).overdue;
      this.returnUmbrella(u.number, { photo, by: "student" });
      return { ok: true, umbrella: u, overdue };
    },
    /* 선도부가 현장에서 바로 처리하는 반납 — 사진 없이도 반납 처리만 한다. */
    returnUmbrellaByStaff(number) {
      if (!this.canManageUmbrella()) return { ok: false, reason: "선도부·회장단만 처리할 수 있어요." };
      const u = this.umbrellaList().find((x) => String(x.number) === String(number));
      if (!u) return { ok: false, reason: "그 번호의 우산을 찾지 못했어요." };
      if (u.status !== "rent") return { ok: false, reason: "지금 대여 중인 우산이 아니에요." };
      this.returnUmbrella(u.number, { by: "staff" });
      return { ok: true, umbrella: u };
    },
    /* 반납 사진 확인 — 사진을 확인한 즉시 데이터에서 지운다(용량 절약).
       확인 시각·확인한 사람만 남긴다. */
    confirmUmbrellaReturn(number) {
      if (!this.canManageUmbrella()) return { ok: false, reason: "선도부·회장단만 확인할 수 있어요." };
      const u = this.umbrellaList().find((x) => String(x.number) === String(number));
      if (!u || !u.returnPhoto || !u.returnPhoto.dataUrl) {
        return { ok: false, reason: "확인할 반납 사진이 없어요." };
      }
      const bytes = Number(u.returnPhoto.bytes) || 0;
      u.returnPhoto = null;
      u.returnCheckedAt = new Date().toISOString();
      u.returnCheckedBy = this.me()?.name || "";
      this.save();
      return { ok: true, bytes };
    },
    /* 아직 확인하지 않은 반납 사진 — 선도부 우산 관리 카드가 쓴다. */
    pendingReturnPhotos() {
      return this.umbrellaList().filter((u) => u.returnPhoto && u.returnPhoto.dataUrl);
    },

    /* 학생 한 명의 벌점 요약 — 「내 벌점」 화면이 쓰는 한 곳.
       · records(최종 부여 완료) : seondo.records(v2_penalties)에 확정된 벌점
       · pending(선생님 부여 대기) : 아침선도 기록 중 아직 settledAt 이 없는 것
       · lunchNow : 급식선도 누적 횟수(2회당 1점) — 아직 부여 전인 대기분
       같은 학번으로 여러 번 조회해도 항상 같은 기준을 쓰도록 여기서만 계산한다. */
    penaltyOf(studentId, fallbackName = "") {
      const id = String(studentId || "").trim();
      /* 본인 기록은 계정 이름으로도 열어 준다 — 진급해 새 학번이 되고 새 명렬표가
         올라오기 전 사이에도 자기 기록을 볼 수 있게. */
      const name = this.nameOf(id) || String(fallbackName || "").trim();
      if (!name) return null;
      const records = (state.seondo.records || [])
        .filter((r) => String(r.studentId || "").trim() === id)
        .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))
          || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      const pending = (state.seondo.morningRecords || [])
        .filter((r) => String(r.studentId || "").trim() === id && !r.settledAt)
        .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      const lunchNow = this.lunchEntry(id);
      const lunchNowCount = lunchNow ? Number(lunchNow.count) || 0 : 0;
      return {
        name,
        studentId: id,
        lunch: U.sum(records.filter((r) => r.type === "급식"), (r) => r.count),
        morning: U.sum(records.filter((r) => r.type === "아침"), (r) => r.count),
        points: U.sum(records, (r) => r.points),
        records,
        pending,
        pendingPoints: U.sum(pending, (r) => r.score),
        lunchNow: lunchNowCount,
        lunchNowAt: lunchNow ? lunchNow.lastAt || null : null,
      };
    },
    addAsk({ category, question, grade }) {
      if (!this.isApprovedUser()) return { ok: false, reason: "승인된 재학생만 인권 Ask를 남길 수 있어요." };
      const id = U.uid("a");
      state.rights.asks.unshift({
        id,
        category,
        anon: grade ? grade + "학년" : "익명",
        question,
        answer: "",
        status: "new",
        createdAt: new Date().toISOString(),
        empathy: 0,
      });
      this.save();
      return { id, ticket: "ASK-" + String(state.rights.asks.length).padStart(3, "0") };
    },

    /* ── 학년도 ───────────────────────────────────────── */
    setYear(year) {
      state.meta.viewYear = Number(year);
      this.save();
    },

    /* ── 학생회 일정 (기존 SGMS에서 그대로 옮긴 실제 일정) ──
       학사일정(state.schoolSchedule)과는 별도 목록이다. */
    councilEvents() {
      return [...(state.events || [])]
        .filter((e) => e.type !== "school")
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
    },
    councilEventsSplit() {
      const today = U.ymd(new Date());
      const all = this.councilEvents();
      return {
        upcoming: all.filter((e) => e.date >= today),
        past: all.filter((e) => e.date < today).reverse(),
      };
    },
    event(id) {
      return (state.events || []).find((e) => e.id === id) || null;
    },
    /* 학사일정 — 학교가 정한 기본 일정(읽기 전용). 학생회 일정의 바탕 레이어. */
    schoolSchedule() {
      return Array.isArray(state.schoolSchedule) ? state.schoolSchedule : [];
    },
    schoolEventsOn(dateKey) {
      return this.schoolSchedule().filter(
        (e) => dateKey >= String(e.start).slice(0, 10) && dateKey <= String(e.end).slice(0, 10)
      );
    },
    schoolEvent(id) {
      return this.schoolSchedule().find((e) => e.id === id) || null;
    },
    /* 학사일정도 일정 화면에서 바로 고친다(원본 SGMS 일정표와 같은 등록·수정·삭제 흐름). */
    addSchoolEvent({ date, endDate, title, place, owner, memo, category }) {
      const day = String(date || U.ymd(new Date())).slice(0, 10);
      const end = String(endDate || day).slice(0, 10);
      const ev = {
        id: U.uid("sc"),
        title: String(title || "").trim(),
        start: day,
        end: end < day ? day : end,
        category: String(category || "학사"),
        desc: String(memo || place || "").trim(),
        place: String(place || "").trim(),
        owner: String(owner || "").trim(),
        memo: String(memo || "").trim(),
        type: "school",
        createdAt: new Date().toISOString(),
      };
      state.schoolSchedule = Array.isArray(state.schoolSchedule) ? state.schoolSchedule : [];
      state.schoolSchedule.push(ev);
      this.save();
      return ev;
    },
    updateSchoolEvent(id, patch = {}) {
      const ev = this.schoolEvent(id);
      if (!ev) return null;
      ["title", "category", "desc", "place", "owner", "memo"].forEach((k) => {
        if (patch[k] != null) ev[k] = String(patch[k]).trim();
      });
      if (patch.date) {
        const day = String(patch.date).slice(0, 10);
        ev.start = day;
        if (!patch.endDate || String(patch.endDate).slice(0, 10) < day) ev.end = day;
      }
      if (patch.endDate && patch.date) {
        const day = String(patch.date).slice(0, 10);
        ev.end = String(patch.endDate).slice(0, 10) < day ? day : String(patch.endDate).slice(0, 10);
      }
      ev.updatedAt = new Date().toISOString();
      this.save();
      return ev;
    },
    removeSchoolEvent(id) {
      state.schoolSchedule = this.schoolSchedule().filter((e) => e.id !== id);
      this.save();
    },
    eventsOn(date) {
      return this.councilEvents().filter((e) => e.date === date);
    },
    addEvent({ date, title, place, owner, time, memo }) {
      const ev = {
        id: U.uid("cs"),
        date: String(date || U.ymd(new Date())),
        title: String(title || "").trim(),
        place: String(place || "").trim(),
        owner: String(owner || "").trim(),
        time: String(time || "").trim(),
        memo: String(memo || "").trim(),
        deptId: null,
        type: "council",
      };
      state.events = state.events || [];
      state.events.push(ev);
      this.save();
      return ev;
    },
    updateEvent(id, patch = {}) {
      const ev = this.event(id);
      if (!ev) return null;
      ["date", "title", "place", "owner", "time", "memo"].forEach((k) => {
        if (patch[k] != null) ev[k] = String(patch[k]).trim();
      });
      this.save();
      return ev;
    },
    removeEvent(id) {
      state.events = (state.events || []).filter((e) => e.id !== id);
      this.save();
    },

    /* ── 가입 승인 ────────────────────────────────────── */
    approve(id, { deptId, position, role, verifyOnly = false } = {}) {
      const u = this.user(id);
      if (!u) return null;
      /* 교사 신청과 「선생님」 권한 부여는 회장단·최고관리자·기존 교사만 승인한다.
         화면에서 버튼을 숨기는 것과 별개로, 권한이 없으면 여기서 막는다. */
      if ((u.signupRole === "teacher" || role === "teacher") && !this.canApproveTeacher()) return null;
      u.status = "approved";
      u.verified = true;
      if (u.signupRole === "teacher" || role === "teacher") {
        /* 선생님 — 학생회 부서(deptId)에 넣지 않는다. 학교 소속 부서는 schoolDept 로만
           남겨서 학생회 부서 명단·인원 통계에 섞이지 않게 한다.
           role teacher 자체가 전 부서 열람·결재 권한이라 deptId 없이도 권한은 그대로다. */
        u.deptId = null;
        u.schoolDept = String(u.schoolDept || (role === "teacher" ? "" : u.requestedDept) || "").trim();
        u.position = u.schoolDept ? `${u.schoolDept} 선생님` : "선생님";
        u.role = "teacher";
      } else if (verifyOnly) {
        /* 재학생 인증만 승인 — 부서 없는 일반 학생 권한을 준다. */
        u.deptId = null;
        u.position = "학생";
        u.role = "student";
      } else {
        u.deptId = deptId || u.requestedDept || null;
        /* 직책은 부서의 부장·차장뿐이다. 승인 창에서 고른 직책에 부서 이름을 붙인다. */
        u.position = `${this.dept(u.deptId)?.name || ""} ${position || "차장"}`.trim();
        u.role = role === "vice" ? "vice" : "member";
      }
      u.joinedAt = U.ymd(new Date());
      u.approvedAt = new Date().toISOString();
      u.reviewedBy = this.me()?.name || u.reviewedBy || "";
      u.requestedDept = null;
      /* 개인정보 보호: 승인 즉시 인증 사진 삭제 */
      if (u.verification) {
        u.verification = {
          ...u.verification,
          photo: null,
          purged: true,
          purgedAt: new Date().toISOString(),
        };
      }
      this.save();
      return u;
    },
    findByLogin(login) {
      const q = String(login || "").trim().toLowerCase();
      if (!q) return null;
      return (
        state.users.find((u) => (u.studentId || "").toLowerCase() === q) ||
        state.users.find((u) => (u.email || "").toLowerCase() === q) ||
        null
      );
    },
    reject(id, reason = "") {
      const u = this.user(id);
      if (!u) return null;
      u.status = "rejected";
      u.rejectReason = reason;
      u.rejectedAt = new Date().toISOString();
      u.reviewedBy = this.me()?.name || u.reviewedBy || "";
      this.save();
      return u;
    },
    updateUser(id, patch) {
      const u = this.user(id);
      if (!u) return;
      Object.assign(u, patch);
      this.save();
    },
    /* ── 구성원 삭제(내보내기) ───────────────────────────────
       계정 문서를 지우면 그 사람은 앱에서 사라지고, 다시 로그인하면
       가입 승인 대기로 돌아온다(승인해야 다시 들어올 수 있다).
       나 자신·최고 관리자 계정은 지우지 않는다. */
    canRemoveMember(u) {
      const me = this.me();
      if (!me || me.status !== "approved" || this.isReadOnly()) return false;
      if (!u || u.id === me.id) return false;
      if (u.role === "admin") return false;
      return this.canViewAll();
    },
    removeUser(id) {
      const u = this.user(id);
      if (!this.canRemoveMember(u)) return false;
      state.users = state.users.filter((x) => x.id !== id);
      this.save();
      return true;
    },

    /* ── 선도부 기록 ──────────────────────────────────── */
    addRecord({ studentId, type }) {
      const id = String(studentId || "").trim();
      const name = this.nameOf(id);
      if (!name) return { ok: false, reason: "명렬표에 없는 학번입니다." };
      const today = U.ymd(new Date());
      let rec = state.seondo.records.find(
        (r) => r.studentId === id && r.type === type && r.date === today
      );
      if (rec) {
        rec.count += 1;
        rec.points += 1;
      } else {
        rec = { id: U.uid("r"), studentId: id, name, type, count: 1, points: 1, date: today };
        state.seondo.records.unshift(rec);
      }
      this.save();
      return { ok: true, record: rec, name };
    },
    adjustRecord(id, delta) {
      const rec = state.seondo.records.find((r) => r.id === id);
      if (!rec) return;
      rec.count = Math.max(0, rec.count + delta);
      rec.points = Math.max(0, rec.points + delta);
      if (rec.count === 0) {
        state.seondo.records = state.seondo.records.filter((r) => r.id !== id);
      }
      this.save();
    },
    removeRecord(id) {
      state.seondo.records = state.seondo.records.filter((r) => r.id !== id);
      this.save();
    },
    /* ── 급식선도 기록 (원본 SGMS lunch.html · students 컬렉션과 같은 동작) ──
       학생별 누적 횟수 하나를 들고, 2회당 벌점 1점. '부여'하면 2로 나눈 나머지만 남는다. */
    lunchBoard() {
      const board = state.seondo.lunchCounts || (state.seondo.lunchCounts = {});
      return Object.values(board)
        .filter((x) => x && (x.count || 0) > 0)
        .sort((a, b) => (b.count || 0) - (a.count || 0) || String(a.studentId).localeCompare(String(b.studentId)));
    },
    /* 선생님 급식선도 화면이 쓰는 목록 — lunchBoard와 같은 순서(횟수 많은 순) */
    lunchList() {
      return this.lunchBoard();
    },
    lunchEntry(studentId) {
      const id = String(studentId || "").trim();
      return (state.seondo.lunchCounts || {})[id] || null;
    },
    lunchRegister({ studentId, studentName }) {
      const id = String(studentId || "").trim();
      let name = String(studentName || "").trim();
      if (!id || !name) return { ok: false, reason: "학번과 이름을 모두 입력해주세요." };
      const known = this.nameOf(id);
      if (known) name = known;
      state.seondo.lunchCounts = state.seondo.lunchCounts || {};
      const cur = state.seondo.lunchCounts[id];
      const now = new Date().toISOString();
      if (cur) {
        cur.studentName = name;
        cur.count = (cur.count || 0) + 1;
        cur.lastAt = now;
      } else {
        state.seondo.lunchCounts[id] = { studentId: id, studentName: name, count: 1, lastAt: now };
      }
      this.save();
      return { ok: true, entry: state.seondo.lunchCounts[id] };
    },
    lunchAdjust(studentId, delta) {
      const id = String(studentId || "").trim();
      const cur = (state.seondo.lunchCounts || {})[id];
      if (!cur) return null;
      const next = Math.max(0, (cur.count || 0) + delta);
      if (next === 0) {
        delete state.seondo.lunchCounts[id];
        this.save();
        return null;
      }
      cur.count = next;
      cur.lastAt = new Date().toISOString();
      this.save();
      return cur;
    },
    /* 벌점 부여 — 2회당 1점, 남는 횟수는 2로 나눈 나머지.
       부여한 벌점은 학생의 「내 벌점」에 보이도록 오늘 날짜의 「급식」 기록으로 남긴다. */
    lunchGrant(studentId) {
      const id = String(studentId || "").trim();
      const cur = (state.seondo.lunchCounts || {})[id];
      if (!cur) return { ok: false, reason: "목록에 없는 학생이에요." };
      const count = cur.count || 0;
      const penalty = Math.floor(count / 2);
      if (penalty === 0) return { ok: false, reason: "벌점이 아직 없어요. 2회 이상이어야 1점입니다." };
      const remain = count % 2;
      const name = cur.studentName;
      const now = new Date().toISOString();
      const today = U.ymd(new Date());
      state.seondo.records = state.seondo.records || [];
      let rec = state.seondo.records.find(
        (r) => String(r.studentId || "").trim() === id && r.type === "급식" && r.date === today
      );
      if (!rec) {
        rec = { id: U.uid("r"), studentId: id, name, type: "급식", count: 0, points: 0, date: today, createdAt: now };
        state.seondo.records.unshift(rec);
      }
      rec.count = (Number(rec.count) || 0) + penalty * 2;
      rec.points = (Number(rec.points) || 0) + penalty;
      if (remain === 0) delete state.seondo.lunchCounts[id];
      else {
        cur.count = remain;
        cur.lastAt = now;
      }
      this.save();
      return { ok: true, penalty, remain, name, record: rec };
    },
    lunchClear() {
      state.seondo.lunchCounts = {};
      this.save();
      return true;
    },

    /* ── 아침선도 기록 (원본 SGMS morning.html · morning_records 컬렉션과 같은 동작) ── */
    morningList() {
      const list = Array.isArray(state.seondo.morningRecords) ? state.seondo.morningRecords : (state.seondo.morningRecords = []);
      return [...list].sort((a, b) => {
        const scoreDiff = (b.score || 0) - (a.score || 0);
        if (scoreDiff !== 0) return scoreDiff;
        return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      });
    },
    morningAdd({ studentId, studentName, reason, score }) {
      const id = String(studentId || "").trim();
      let name = String(studentName || "").trim();
      const why = String(reason || "").trim();
      const pts = Number(score);
      if (!id || !name) return { ok: false, reason: "학번과 이름을 모두 입력해주세요." };
      if (!why) return { ok: false, reason: "사유를 입력해주세요." };
      if (!Number.isFinite(pts) || pts <= 0 || pts > 20) return { ok: false, reason: "점수는 1~20점 사이로 입력해 주세요." };
      const known = this.nameOf(id);
      if (known) name = known;
      state.seondo.morningRecords = state.seondo.morningRecords || [];
      const rec = { id: U.uid("mr"), studentId: id, studentName: name, reason: why, score: pts, createdAt: new Date().toISOString() };
      state.seondo.morningRecords.unshift(rec);
      this.save();
      return { ok: true, record: rec };
    },
    morningRemove(id) {
      state.seondo.morningRecords = (state.seondo.morningRecords || []).filter((r) => r.id !== id);
      this.save();
    },
    morningClear() {
      state.seondo.morningRecords = [];
      this.save();
    },

    /* ── 기록 한 건에 벌점 바로 부여 (선생님 · 아침선도 기록 목록) ──
       아침선도 기록의 점수가 곧 벌점이다(정복미착용 1점 · 사복착용 2점).
       「벌점 부여」를 누르면 확인·대기 없이 그 점수를 seondo.records 에
       오늘 날짜의 「아침」 벌점으로 더하고, 그 기록에 settledAt 을 찍는다.
       부여한 기록은 목록에서 「부여됨」으로 남아 다시 부여되지 않는다. */
    morningGrantRecord(recordId) {
      const rec = (state.seondo.morningRecords || []).find((r) => r.id === recordId);
      if (!rec) return { ok: false, reason: "기록을 찾을 수 없어요." };
      if (rec.settledAt) return { ok: false, reason: "이미 벌점을 부여한 기록이에요." };
      const pts = Number(rec.score) || 0;
      const id = String(rec.studentId || "").trim();
      const name = rec.studentName || this.nameOf(id) || id;
      if (!(pts > 0)) return { ok: false, reason: "부여할 점수가 없는 기록이에요." };
      const now = new Date().toISOString();
      const today = U.ymd(new Date());
      state.seondo.records = state.seondo.records || [];
      let p = state.seondo.records.find(
        (r) => String(r.studentId || "").trim() === id && r.type === "아침" && r.date === today
      );
      if (!p) {
        p = { id: U.uid("r"), studentId: id, name, type: "아침", count: 0, points: 0, date: today, createdAt: now };
        state.seondo.records.unshift(p);
      }
      p.name = p.name || name;
      p.count = (Number(p.count) || 0) + 1;
      p.points = (Number(p.points) || 0) + pts;
      rec.settledAt = now;
      rec.settledRecordId = p.id;
      this.save();
      return { ok: true, name, points: pts, record: p };
    },
    /* 아직 벌점을 부여하지 않은 기록 — 선생님 화면·배지용 */
    morningPendingRecords() {
      return (state.seondo.morningRecords || []).filter(
        (r) => !r.settledAt && (Number(r.score) || 0) > 0
      );
    },

    /* ── 아침선도 벌점 (선생님 · 나이스 입력용) ───────────────
       아침선도 기록은 학생별로 쌓이고, 2회당 벌점 1점이다.
       · 아직 정산하지 않은 기록 = settledAt 이 없는 기록
       · 「벌점 부여」를 누르면 그중 2회씩을 묶어 seondo.records 에 아침 벌점으로 남긴다
         (학생 화면 「내 벌점」에 그대로 보인다). 정산한 기록에는 settledAt 을 찍는다.
       · 나이스 입력 완료는 그 벌점 기록의 neisAt 으로 표시한다(자료 구조를 새로 만들지 않는다). */
    morningPending(studentId) {
      const id = String(studentId || "").trim();
      return (state.seondo.morningRecords || [])
        .filter((r) => String(r.studentId || "").trim() === id && !r.settledAt)
        .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    },
    /* 학생 한 명의 아침선도 요약 — 누적 횟수 · 미정산 횟수 · 부여할 벌점 · 최근 기록 */
    morningRow(studentId) {
      const id = String(studentId || "").trim();
      const recs = (state.seondo.morningRecords || []).filter(
        (r) => String(r.studentId || "").trim() === id
      );
      if (!recs.length) return null;
      const sorted = [...recs].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      const last = sorted[0];
      const pending = recs.filter((r) => !r.settledAt);
      const penalties = (state.seondo.records || []).filter(
        (r) => String(r.studentId || "").trim() === id && r.type === "아침"
      );
      const neisPending = penalties.some((r) => r.neisPending);
      const neisAt = penalties.map((r) => r.neisAt).filter(Boolean).sort().slice(-1)[0] || null;
      return {
        studentId: id,
        name: last.studentName || this.nameOf(id) || id,
        count: recs.length,
        pending: pending.length,
        penalty: Math.floor(pending.length / 2),
        spare: pending.length % 2,
        score: U.sum(recs, (r) => r.score),
        lastAt: last.createdAt || "",
        lastReason: last.reason || "",
        points: U.sum(penalties, (r) => r.points),
        grantedAt: penalties.map((r) => r.createdAt).filter(Boolean).sort().slice(-1)[0] || null,
        neisPending,
        neisAt,
      };
    },
    /* 선생님 화면 목록 — 부여할 벌점이 많은 학생부터, 그다음 누적 횟수·최근 날짜 순.
       “벌점 대상”은 미정산 기록이 2회 이상인 학생이다. */
    morningTargets() {
      const ids = Array.from(
        new Set((state.seondo.morningRecords || []).map((r) => String(r.studentId || "").trim()))
      ).filter(Boolean);
      return ids
        .map((id) => this.morningRow(id))
        .filter(Boolean)
        .sort(
          (a, b) =>
            b.penalty - a.penalty || b.count - a.count || String(b.lastAt).localeCompare(String(a.lastAt))
        );
    },
    /* 벌점 부여 — 2회당 1점. 남는 1회는 다음 기록과 함께 다시 계산된다. */
    giveMorningPenalty(studentId) {
      const id = String(studentId || "").trim();
      const row = this.morningRow(id);
      if (!row) return { ok: false, reason: "아침선도 기록이 없는 학생이에요." };
      if (row.penalty < 1) return { ok: false, reason: "벌점이 아직 없어요. 2회 이상이어야 1점입니다." };
      const used = this.morningPending(id).slice(0, row.penalty * 2);
      const now = new Date().toISOString();
      const today = U.ymd(new Date());
      state.seondo.records = state.seondo.records || [];
      let rec = state.seondo.records.find(
        (r) => String(r.studentId || "").trim() === id && r.type === "아침" && r.date === today
      );
      if (!rec) {
        rec = { id: U.uid("r"), studentId: id, name: row.name, type: "아침", count: 0, points: 0, date: today, createdAt: now };
        state.seondo.records.unshift(rec);
      }
      rec.count = (Number(rec.count) || 0) + used.length;
      rec.points = (Number(rec.points) || 0) + row.penalty;
      /* 새로 부여했으니 나이스에는 아직 입력하지 않은 상태가 된다. */
      rec.neisAt = null;
      rec.neisPending = true;
      used.forEach((r) => {
        r.settledAt = now;
        r.settledRecordId = rec.id;
      });
      this.save();
      return { ok: true, penalty: row.penalty, used: used.length, name: row.name, record: rec };
    },
    /* 나이스 입력 완료 체크 — 부여한 아침 벌점 전체에 입력 시각을 남긴다. */
    markMorningNeis(studentId, done = true) {
      const id = String(studentId || "").trim();
      const list = (state.seondo.records || []).filter(
        (r) => String(r.studentId || "").trim() === id && r.type === "아침"
      );
      if (!list.length) return { ok: false, reason: "부여한 벌점이 없어요." };
      const now = new Date().toISOString();
      list.forEach((r) => {
        r.neisAt = done ? now : null;
        r.neisPending = !done;
      });
      this.save();
      return { ok: true, count: list.length, name: this.nameOf(id) || id };
    },

    returnUmbrella(number, { photo, by } = {}) {
      const u = state.seondo.umbrellas.find((x) => x.number === number);
      if (!u) return;
      /* 누가 빌렸던 우산인지·얼마나 연체됐는지는 반납 기록으로 남긴다. */
      const prev = {
        studentId: u.studentId || "",
        name: u.name || "",
        due: u.due || null,
        rentedAt: u.rentedAt || null,
        overdue: Number(u.overdue) || 0,
      };
      Object.assign(u, {
        status: "free", studentId: null, name: null, due: null, rentedAt: null,
        overdue: 0, lastRemindedYmd: null, lastRemindStatus: null,
        returnedAt: new Date().toISOString(),
        returnedStudentId: prev.studentId,
        returnedName: prev.name,
        returnedRentedAt: prev.rentedAt,
        returnOverdue: prev.overdue,
        returnBy: by || "student",
        /* 반납 사진 — 선도부가 확인하면 confirmUmbrellaReturn 이 지운다. */
        returnPhoto: photo && photo.dataUrl
          ? { dataUrl: photo.dataUrl, bytes: Number(photo.bytes) || 0, at: new Date().toISOString() }
          : null,
        returnCheckedAt: null,
        returnCheckedBy: null,
      });
      this.save();
    },

    /* ── 인권부 ───────────────────────────────────────── */
    /* FAQ — 인권부가 관리하고 전교생이 본다. 질문·답변·분류·수정일을 갖는다. */
    faqs() {
      state.rights = state.rights || {};
      if (!Array.isArray(state.rights.faqs)) state.rights.faqs = [];
      return state.rights.faqs;
    },
    faq(id) {
      return this.faqs().find((f) => f.id === id) || null;
    },
    faqCategories() {
      return Array.from(new Set(this.faqs().map((f) => f.category).filter(Boolean)));
    },
    addFaq({ q, a, category }) {
      const question = String(q || "").trim();
      if (!question) return null;
      const faq = {
        id: U.uid("fq"),
        category: String(category || "인권").trim() || "인권",
        q: question,
        a: String(a || "").trim(),
        views: 0,
        authorId: this.me()?.id || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this.faqs().unshift(faq);
      this.save();
      return faq;
    },
    updateFaq(id, patch = {}) {
      const f = this.faq(id);
      if (!f) return null;
      if (patch.q != null && String(patch.q).trim()) f.q = String(patch.q).trim();
      if (patch.a != null) f.a = String(patch.a).trim();
      if (patch.category != null) f.category = String(patch.category).trim() || "인권";
      f.updatedAt = new Date().toISOString();
      this.save();
      return f;
    },
    removeFaq(id) {
      state.rights.faqs = this.faqs().filter((f) => f.id !== id);
      this.save();
    },
    faqView(id) {
      const f = this.faq(id);
      if (!f) return;
      f.views = (f.views || 0) + 1;
      this.save();
    },
    answerAsk(id, text, publish) {
      const a = state.rights.asks.find((x) => x.id === id);
      if (!a) return;
      a.answer = text;
      a.status = publish ? "done" : a.answer ? "review" : "new";
      a.answeredAt = new Date().toISOString();
      this.save();
    },
    /* 답변 삭제 — 질문은 그대로 두고 답변만 지워 미답변 상태로 되돌린다. */
    clearAskAnswer(id) {
      const a = state.rights.asks.find((x) => x.id === id);
      if (!a) return false;
      a.answer = "";
      a.answeredAt = null;
      a.status = "new";
      this.save();
      return true;
    },
    setAskStatus(id, status) {
      const a = state.rights.asks.find((x) => x.id === id);
      if (a) {
        a.status = status;
        this.save();
      }
    },

    /* ── 홍보부 ───────────────────────────────────────── */
    removePromoPost(id) {
      state.promo = state.promo && typeof state.promo === "object" ? state.promo : {};
      if (!Array.isArray(state.promo.posts)) state.promo.posts = [];
      const before = state.promo.posts.length;
      state.promo.posts = state.promo.posts.filter((p) => p.id !== id);
      if (state.promo.posts.length === before) return false;
      this.save();
      return true;
    },
    addPost({ title, channel, date }) {
      state.promo.posts.push({
        id: U.uid("po"),
        title,
        channel,
        date,
        time: "18:00",
        status: "planned",
        ownerId: this.me()?.id,
        kind: channel === "yt" ? "영상" : "피드",
      });
      this.save();
    },
    advanceRequest(id) {
      const r = state.promo.requests.find((x) => x.id === id);
      if (!r) return;
      r.status = r.status === "planned" ? "working" : r.status === "working" ? "published" : "working";
      this.save();
    },
    /* 영상 제작 파이프라인에 새 영상 추가 — 기획 단계에서 시작한다. */
    addVideo({ title, due } = {}) {
      state.promo = state.promo || {};
      if (!Array.isArray(state.promo.videos)) state.promo.videos = [];
      const name = String(title || "").trim();
      if (!name) return null;
      const video = {
        id: U.uid("vd"),
        title: name,
        stage: "plan",
        ownerId: this.me()?.id || null,
        due: String(due || U.ymd(U.addDays(new Date(), 7))).slice(0, 10),
        createdAt: new Date().toISOString(),
      };
      state.promo.videos.push(video);
      this.save();
      return video;
    },
    removeVideo(id) {
      state.promo = state.promo || {};
      const before = (state.promo.videos || []).length;
      state.promo.videos = (state.promo.videos || []).filter((v) => v.id !== id);
      if (state.promo.videos.length === before) return false;
      this.save();
      return true;
    },
    advanceVideo(id) {
      const order = ["plan", "edit", "thumb", "upload"];
      const v = state.promo.videos.find((x) => x.id === id);
      if (!v) return;
      const i = order.indexOf(v.stage);
      v.stage = order[Math.min(order.length - 1, i + 1)];
      this.save();
    },

    /* ── 총무부 ───────────────────────────────────────── */
    /* 예산 행사 목록 — Firestore 문서가 비어 있어도 항상 배열(빈 배열)로 돌려준다. */
    budgetEvents() {
      state.budget = state.budget && typeof state.budget === "object" ? state.budget : {};
      if (!Array.isArray(state.budget.events)) state.budget.events = [];
      return state.budget.events;
    },
    budgetEvent(id) {
      if (!id) return null;
      return this.budgetEvents().find((e) => e.id === id) || null;
    },
    addBudgetItem(eventId, { label, unit, qty }) {
      const ev = this.budgetEvent(eventId);
      if (!ev) return;
      if (!Array.isArray(ev.items)) ev.items = [];
      ev.items.push({ id: U.uid("i"), label, unit: Number(unit) || 0, qty: Number(qty) || 1, spent: false });
      this.save();
    },
    removeBudgetItem(eventId, itemId) {
      const ev = this.budgetEvent(eventId);
      if (!ev) return;
      ev.items = ev.items.filter((i) => i.id !== itemId);
      this.save();
    },
    toggleSpent(eventId, itemId) {
      const ev = this.budgetEvent(eventId);
      const item = (ev?.items || []).find((i) => i.id === itemId);
      if (!item) return;
      item.spent = !item.spent;
      this.save();
    },
    itemAmount(i) {
      return (Number(i.unit) || 0) * (Number(i.qty) || 0);
    },
    eventSpent(ev) {
      return U.sum((ev?.items || []).filter((i) => i.spent), (i) => this.itemAmount(i));
    },
    eventPlanned(ev) {
      return U.sum(ev?.items || [], (i) => this.itemAmount(i));
    },
    budgetSpent() {
      return U.sum(this.budgetEvents(), (e) => this.eventSpent(e));
    },
    /* ── 전체 행사 예산 합산 ──────────────────────────────
       물품 주문 보고서(예산안)의 합계금액을 모두 더해 총 예산 대비 집행을 본다. */
    budgetTotal() {
      return Math.max(0, Number(state.budget?.total) || 0);
    },
    setBudgetTotal(value) {
      state.budget = state.budget || {};
      state.budget.total = Math.max(0, Math.round(Number(value) || 0));
      this.save();
      return state.budget.total;
    },
    budgetOrderSum() {
      return U.sum(this.orderReports(), (r) => this.orderReportTotal(r));
    },

    /* ── 공지 정렬: 중요 먼저, 그 다음 새로 올린 것, 그 다음 날짜 ── */
    sortedNotices() {
      return [...state.studentNotices].sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          (Number(b.seq) || 0) - (Number(a.seq) || 0) ||
          new Date(b.date) - new Date(a.date)
      );
    },
    /* ── 공지 작성 (학생회·선생님) ─────────────────────────
       images — 포스터·사진(dataURL) 최대 3장. 올릴 때 화면에서 먼저 줄여 둔다. */
    addNotice({ title, body, deptId = null, type = "공지", pinned = false, images = [] }) {
      const me = this.me();
      const notice = {
        id: U.uid("sn"),
        title: String(title || "").trim(),
        body: String(body || "").trim(),
        deptId: deptId || null,
        authorId: me?.id || null,
        date: new Date().toISOString(),
        seq: Date.now(),
        pinned: !!pinned,
        type: type || "공지",
        images: Array.isArray(images) ? images.filter(Boolean).slice(0, 3) : [],
      };
      state.studentNotices.unshift(notice);
      this.save();
      return notice;
    },
    /* ── 공지 수정 권한 ─────────────────────────────────────
       적은 사람, 회장단·관리자·선생님, 홍보부(공지 담당). */
    canEditNotice(notice) {
      const me = this.me();
      if (!me || me.status !== "approved" || this.isReadOnly()) return false;
      if (!notice) return false;
      if (notice.authorId && me.id && notice.authorId === me.id) return true;
      if (["president", "vice", "admin", "teacher"].includes(me.role)) return true;
      return me.deptId === "promo";
    },
    /* ── 공지 수정 ──────────────────────────────────────────
       제목 · 본문 · 중요 고정 · 카테고리(부서) · 유형만 바꾼다.
       언제 · 누가 고쳤는지 남겨 카드에 「수정됨」으로 보여 준다. */
    updateNotice(id, patch = {}) {
      const notice = state.studentNotices.find((n) => n.id === id);
      if (!notice) return null;
      if (!this.canEditNotice(notice)) return null;
      const me = this.me();
      if ("title" in patch) notice.title = String(patch.title || "").trim();
      if ("body" in patch) notice.body = String(patch.body || "").trim();
      if ("type" in patch) notice.type = patch.type || "공지";
      if ("deptId" in patch) notice.deptId = patch.deptId || null;
      if ("pinned" in patch) notice.pinned = !!patch.pinned;
      if ("images" in patch) notice.images = Array.isArray(patch.images) ? patch.images.filter(Boolean).slice(0, 3) : [];
      notice.updatedAt = new Date().toISOString();
      notice.updatedBy = me?.id || null;
      this.save();
      return notice;
    },
    /* ── 공지 삭제 ──────────────────────────────────────────
       고칠 수 있는 사람(적은 사람·회장단·홍보부·선생님)이 지울 수 있다.
       목록에서 빼면 Firestore 문서도 함께 지워진다(db.js 목록 동기화). */
    removeNotice(id) {
      const notice = state.studentNotices.find((n) => n.id === id);
      if (!notice || !this.canEditNotice(notice)) return false;
      state.studentNotices = state.studentNotices.filter((n) => n.id !== id);
      this.save();
      return true;
    },

    /* ── 총무부 · 물품 주문 보고서 ───────────────────────────
       실제 엑셀 서식 「{행사명} 물품 주문 보고서」 한 장을 그대로 다룬다.
       행사마다 보고서를 따로 두고, 각 보고서는 9개 열의 항목 목록을 갖는다. */
    orderReports() {
      state.budget = state.budget && typeof state.budget === "object" ? state.budget : {};
      if (!Array.isArray(state.budget.orderReports)) state.budget.orderReports = [];
      return state.budget.orderReports;
    },
    orderReport(id) {
      return this.orderReports().find((r) => r.id === id) || null;
    },
    orderTitle(report) {
      const name = String(report?.eventName || "")
        .replace(/\s*물품\s*주문\s*보고서\s*$/, "")
        .trim();
      return name ? `${name} 물품 주문 보고서` : "물품 주문 보고서";
    },
    orderRow(report, rowId) {
      return report?.rows.find((r) => r.id === rowId) || null;
    },
    /* 합계금액 = 수량 × 단가 + 배송비 (직접 적은 값이 있으면 그 값) */
    orderRowTotal(row) {
      if (!row) return 0;
      if (row.total != null && row.total !== "") return Math.max(0, Math.round(Number(row.total) || 0));
      return (
        (Number(row.unit) || 0) * (Number(row.qty) || 0) + (Number(row.ship) || 0)
      );
    },
    orderReportTotal(report) {
      return U.sum(report?.rows || [], (r) => this.orderRowTotal(r));
    },
    addOrderReport(eventName) {
      const stamp = new Date().toISOString();
      const rep = {
        id: U.uid("or"),
        eventName: String(eventName || "").trim() || "새 행사",
        rows: [],
        /* 예산안도 기획안과 같은 결재 단계를 갖는다 — 작성(draft) → 제출(submitted)
           → 승인(approved) / 수정 요청(revision). */
        status: "draft",
        submittedAt: null,
        feedback: [],
        createdAt: stamp,
        updatedAt: stamp,
      };
      this.orderReports().unshift(rep);
      this.save();
      return rep;
    },
    renameOrderReport(id, eventName, { save = true } = {}) {
      const rep = this.orderReport(id);
      if (!rep) return null;
      rep.eventName = String(eventName || "");
      rep.updatedAt = new Date().toISOString();
      if (save) this.save();
      return rep;
    },
    removeOrderReport(id) {
      state.budget.orderReports = this.orderReports().filter((r) => r.id !== id);
      this.save();
    },
    addOrderRow(reportId) {
      const rep = this.orderReport(reportId);
      if (!rep) return null;
      const row = {
        id: U.uid("row"),
        name: "",
        option: "",
        qty: 1,
        unit: 0,
        ship: 0,
        total: null,
        site: "",
        url: "",
      };
      rep.rows.push(row);
      rep.updatedAt = new Date().toISOString();
      this.save();
      return row;
    },
    updateOrderRow(reportId, rowId, patch = {}, { save = true } = {}) {
      const rep = this.orderReport(reportId);
      const row = this.orderRow(rep, rowId);
      if (!row) return null;
      ["name", "option", "site", "url"].forEach((k) => {
        if (patch[k] != null) row[k] = String(patch[k]);
      });
      ["qty", "unit", "ship"].forEach((k) => {
        if (patch[k] != null) row[k] = Math.max(0, Math.round(Number(patch[k]) || 0));
      });
      if ("total" in patch) {
        row.total = patch.total == null || patch.total === ""
          ? null
          : Math.max(0, Math.round(Number(patch.total) || 0));
      }
      rep.updatedAt = new Date().toISOString();
      if (save) this.save();
      return row;
    },
    removeOrderRow(reportId, rowId) {
      const rep = this.orderReport(reportId);
      if (!rep) return;
      rep.rows = rep.rows.filter((r) => r.id !== rowId);
      rep.updatedAt = new Date().toISOString();
      this.save();
    },

    /* ── 예산안 결재 ────────────────────────────────────
       예전에 만든 보고서에는 status가 없다. 그때는 연결된 기획안이 승인됐으면
       승인으로 읽어, 이전 화면(기획안 상태를 그대로 보여 주던 때)과 같게 둔다. */
    orderStatus(report) {
      if (!report) return "draft";
      if (["draft", "submitted", "revision", "approved"].includes(report.status)) return report.status;
      const pr = report.proposalId ? this.proposal(report.proposalId) : null;
      return pr && pr.status === "approved" ? "approved" : "draft";
    },
    pendingOrderReports() {
      return this.orderReports().filter((r) => this.orderStatus(r) === "submitted");
    },
    submitOrderReport(id) {
      const rep = this.orderReport(id);
      if (!rep) return null;
      rep.status = "submitted";
      rep.submittedAt = new Date().toISOString();
      rep.updatedAt = rep.submittedAt;
      this.save();
      return rep;
    },
    reviewOrderReport(id, decision, text = "") {
      const rep = this.orderReport(id);
      if (!rep) return null;
      rep.status = decision === "approved" ? "approved" : "revision";
      rep.reviewedAt = new Date().toISOString();
      rep.reviewedBy = this.me()?.id || null;
      rep.feedback = Array.isArray(rep.feedback) ? rep.feedback : [];
      const body = String(text || "").trim();
      if (body) rep.feedback.push({ byId: this.me()?.id, text: body, at: rep.reviewedAt, decision });
      rep.updatedAt = rep.reviewedAt;
      this.save();
      return rep;
    },

    /* 물품 주문 보고서 ↔ 기획안 연결 */
    linkOrderProposal(reportId, proposalId) {
      const rep = this.orderReport(reportId);
      if (!rep) return null;
      rep.proposalId = proposalId || null;
      rep.updatedAt = new Date().toISOString();
      this.save();
      return rep;
    },

    /* ── 체육부 ─────────────────────────────────────────
       종목·팀·대진·진행표·준비물을 화면에서 직접 만들고 고친다. */
    sports() {
      return state.sports;
    },
    updateSportsInfo(patch = {}) {
      const sp = state.sports;
      ["title", "date", "place"].forEach((k) => {
        if (patch[k] != null) sp[k] = String(patch[k]).trim();
      });
      this.save();
      return sp;
    },
    addSport(name) {
      const v = String(name || "").trim();
      if (!v) return null;
      state.sports.sportsList.push(v);
      this.save();
      return v;
    },
    removeSport(index) {
      state.sports.sportsList.splice(Number(index), 1);
      this.save();
    },
    addTeam(name) {
      const v = String(name || "").trim();
      if (!v) return null;
      const colors = ["#3d4a8f", "#6b4c8a", "#96405a", "#2f6b70", "#9a5a36", "#4b6a48", "#8a3f3b", "#454f92"];
      const team = { id: U.uid("t"), name: v, color: colors[state.sports.teams.length % colors.length] };
      state.sports.teams.push(team);
      this.save();
      return team;
    },
    removeTeam(id) {
      state.sports.teams = state.sports.teams.filter((t) => t.id !== id);
      this.save();
    },
    matches(round) {
      return (state.sports.bracket[round] || []);
    },
    addMatch(round) {
      const list = state.sports.bracket[round] || (state.sports.bracket[round] = []);
      const m = { id: U.uid("m"), a: "", b: "", sa: null, sb: null, win: null, time: "", court: "" };
      list.push(m);
      this.save();
      return m;
    },
    updateMatch(round, id, patch = {}) {
      const m = this.matches(round).find((x) => x.id === id);
      if (!m) return null;
      ["a", "b", "time", "court"].forEach((k) => {
        if (patch[k] != null) m[k] = String(patch[k]).trim();
      });
      ["sa", "sb"].forEach((k) => {
        if (patch[k] != null) m[k] = patch[k] === "" ? null : Math.max(0, Math.round(Number(patch[k]) || 0));
      });
      if ("win" in patch) m.win = patch.win || null;
      this.save();
      return m;
    },
    removeMatch(round, id) {
      state.sports.bracket[round] = this.matches(round).filter((m) => m.id !== id);
      this.save();
    },
    addTimelineItem(payload = {}) {
      const item = {
        id: U.uid("tl"),
        time: String(payload.time || "").trim(),
        title: String(payload.title || "").trim(),
        place: String(payload.place || "").trim(),
        owner: String(payload.owner || "").trim(),
        status: payload.status || "planned",
      };
      state.sports.timeline.push(item);
      this.save();
      return item;
    },
    updateTimelineItem(id, patch = {}) {
      const it = state.sports.timeline.find((x) => x.id === id);
      if (!it) return null;
      ["time", "title", "place", "owner", "status"].forEach((k) => {
        if (patch[k] != null) it[k] = String(patch[k]).trim();
      });
      this.save();
      return it;
    },
    removeTimelineItem(id) {
      state.sports.timeline = state.sports.timeline.filter((x) => x.id !== id);
      this.save();
    },
    checklist() {
      if (!Array.isArray(state.sports.checklist)) state.sports.checklist = [];
      return state.sports.checklist;
    },
    addChecklistItem(text) {
      const v = String(text || "").trim();
      if (!v) return null;
      const item = { id: U.uid("ck"), text: v, done: false };
      this.checklist().push(item);
      this.save();
      return item;
    },
    toggleChecklistItem(id) {
      const it = this.checklist().find((x) => x.id === id);
      if (!it) return null;
      it.done = !it.done;
      this.save();
      return it;
    },
    removeChecklistItem(id) {
      state.sports.checklist = this.checklist().filter((x) => x.id !== id);
      this.save();
    },
    /* ── 체육부 · 진행 보고서 (선생님 결재용) ──────────────
       체육대회 운영 계획을 한 장의 보고서로 정리해 제출한다.
       진행 순서·종목·준비물은 이미 만든 진행표·준비물에서 불러와 채운다. */
    sportsReports() {
      state.sports = state.sports || {};
      if (!Array.isArray(state.sports.reports)) state.sports.reports = [];
      return state.sports.reports;
    },
    sportsReport(id) {
      return this.sportsReports().find((r) => r.id === id) || null;
    },
    addSportsReport(payload = {}) {
      const sp = state.sports || {};
      const now = new Date().toISOString();
      const rep = {
        id: U.uid("sr"),
        title: String(payload.title || `${sp.title || "체육대회"} 운영 보고서`).trim(),
        eventTitle: String(payload.eventTitle || sp.title || "체육대회").trim(),
        date: payload.date || sp.date || U.ymd(new Date()),
        endDate: payload.endDate || payload.date || sp.date || U.ymd(new Date()),
        place: String(payload.place || sp.place || "").trim(),
        teacher: String(payload.teacher || "").trim(),
        status: "draft",
        order: (sp.timeline || []).map((t) => ({ time: t.time || "", title: t.title || "", place: t.place || "", owner: t.owner || "" })),
        events: (sp.sportsList || []).map((name) => ({ name, rule: "", place: "", staff: "" })),
        safety: "",
        staff: "",
        items: (sp.checklist || []).map((c) => c.text).join(" · "),
        submittedAt: null,
        updatedAt: now,
        feedback: [],
      };
      this.sportsReports().unshift(rep);
      this.save();
      return rep;
    },
    saveSportsReport(id, patch = {}) {
      const rep = this.sportsReport(id);
      if (!rep) return null;
      ["title", "eventTitle", "place", "teacher", "safety", "staff", "items"].forEach((k) => {
        if (patch[k] != null) rep[k] = String(patch[k]).trim();
      });
      ["date", "endDate"].forEach((k) => {
        if (patch[k] != null) rep[k] = String(patch[k]).slice(0, 10);
      });
      if (Array.isArray(patch.order)) rep.order = patch.order;
      if (Array.isArray(patch.events)) rep.events = patch.events;
      rep.updatedAt = new Date().toISOString();
      this.save();
      return rep;
    },
    submitSportsReport(id) {
      const rep = this.sportsReport(id);
      if (!rep) return null;
      rep.status = "submitted";
      rep.submittedAt = new Date().toISOString();
      rep.updatedAt = rep.submittedAt;
      this.save();
      return rep;
    },
    reviewSportsReport(id, decision, text = "") {
      const rep = this.sportsReport(id);
      if (!rep) return null;
      rep.status = decision === "approved" ? "approved" : "revision";
      rep.reviewedAt = new Date().toISOString();
      rep.reviewedBy = this.me()?.id || null;
      rep.feedback = rep.feedback || [];
      /* 승인 시 의견이 비어 있으면 피드백 줄을 만들지 않는다. */
      const body = String(text || "").trim();
      if (body) {
        rep.feedback.push({ byId: this.me()?.id, text: body, at: rep.reviewedAt, decision });
      }
      this.save();
      return rep;
    },
    pendingSportsReports() {
      return this.sportsReports().filter((r) => r.status === "submitted");
    },
    removeSportsReport(id) {
      state.sports.reports = this.sportsReports().filter((r) => r.id !== id);
      this.save();
    },

    archiveSportsCurrent(note = "") {      const sp = state.sports;
      const d = new Date(sp.date);
      const year = d.getFullYear();
      const exists = sp.archive.some((a) => a.year === year && a.date === U.ymd(sp.date));
      if (exists) return null;
      const entry = {
        year,
        title: sp.title,
        date: U.ymd(sp.date),
        teams: sp.teams.length,
        sports: sp.sportsList.length,
        winner: S.ui && S.ui.sportsWinner ? S.ui.sportsWinner : "—",
        note: String(note || "").trim() || "현재 대진·진행표를 그대로 보관했습니다.",
        improvements: [],
      };
      sp.archive.unshift(entry);
      this.save();
      return entry;
    },
    removeSportsArchive(year, date) {
      state.sports.archive = state.sports.archive.filter((a) => !(a.year === year && a.date === date));
      this.save();
    },
    /* 진행 보고서 삭제 — 그 부서를 고칠 수 있는 사람. 승인된 보고서는 전체 열람 권한만. */
    canRemoveSportsReport(rep) {
      if (!rep || this.isReadOnly()) return false;
      if (!this.canEdit("sports")) return false;
      if (rep.status === "approved" && !this.canViewAll()) return false;
      return true;
    },
    removeSportsReportSafe(id) {
      const rep = this.sportsReport(id);
      if (!this.canRemoveSportsReport(rep)) return false;
      this.removeSportsReport(id);
      return true;
    },

    /* ── 문예부 ───────────────────────────────────────── */
    posters() {
      state.arts = state.arts && typeof state.arts === "object" ? state.arts : {};
      if (!Array.isArray(state.arts.posters)) state.arts.posters = [];
      return state.arts.posters;
    },
    poster(id) {
      if (!id) return null;
      return this.posters().find((p) => p.id === id) || null;
    },
    feedbackOf(posterId) {
      return state.arts.feedback.filter((f) => f.posterId === posterId);
    },
    /* 포스터 승인 요청 — 부장단·선생님 승인 큐와 연결된다.
       status: draft(작성) → pending(승인 요청) → approved(승인) / rejected(반려) */
    addPoster({ title, event, image, note }) {
      const poster = {
        id: U.uid("ps"),
        title: String(title || "").trim(),
        event: String(event || "").trim(),
        image: image || null,
        note: String(note || "").trim(),
        size: "업로드 이미지",
        variant: 0,
        status: "draft",
        designerId: this.me()?.id || null,
        date: U.ymd(new Date()),
        createdAt: new Date().toISOString(),
      };
      this.posters().unshift(poster);
      this.save();
      return poster;
    },
    updatePoster(id, patch = {}) {
      const p = this.poster(id);
      if (!p) return null;
      Object.assign(p, patch);
      this.save();
      return p;
    },
    submitPoster(id) {
      const p = this.poster(id);
      if (!p) return null;
      p.status = "pending";
      p.requestedAt = new Date().toISOString();
      p.requestedBy = this.me()?.id || null;
      this.save();
      return p;
    },
    /* 포스터 승인·반려는 선생님 전용 (부장단 승인 = 가입·부서 승인과 분리) */
    canReviewPoster() {
      const me = this.me();
      return !!me && me.status === "approved" && me.role === "teacher" && !this.isReadOnly();
    },
    reviewPoster(id, ok, note = "") {
      const p = this.poster(id);
      if (!p) return null;
      p.status = ok ? "approved" : "rejected";
      p.reviewedAt = new Date().toISOString();
      p.reviewedBy = this.me()?.id || null;
      p.reviewNote = String(note || "").trim();
      if (ok) p.final = true;
      this.save();
      return p;
    },
    pendingPosters() {
      return this.posters().filter((p) => p.status === "pending");
    },
    removePoster(id) {
      state.arts.posters = this.posters().filter((p) => p.id !== id);
      this.save();
    },

    /* ── 회의록 (문예부 · 회장단) ─────────────────────── */
    /* kind: "arts"(문예부) | "exec"(회장단). 회의록은 같은 형식을 쓴다. */
    /* 회의록은 부서(문예부·회장단) 구분만 다르고 한 목록(v2_minutes)에 모아 둔다. */
    minutesOf(kind) {
      const k = kind === "exec" ? "exec" : "arts";
      if (!Array.isArray(state.minutes)) state.minutes = [];
      return state.minutes.filter((m) => (m.kind || "arts") === k);
    },
    addMinuteOf(kind, payload = {}) {
      if (!Array.isArray(state.minutes)) state.minutes = [];
      const k = kind === "exec" ? "exec" : "arts";
      const m = {
        id: U.uid(k === "exec" ? "em" : "mn"),
        kind: k,
        date: payload.date || U.ymd(new Date()),
        attendees: String(payload.attendees || "").trim(),
        agenda: String(payload.agenda || "").trim(),
        decisions: String(payload.decisions || "").trim(),
        nextSteps: String(payload.nextSteps || "").trim(),
        authorId: this.me()?.id || null,
        createdAt: new Date().toISOString(),
      };
      state.minutes.unshift(m);
      this.save();
      return m;
    },
    updateMinuteOf(kind, id, patch = {}) {
      const m = this.minutesOf(kind).find((x) => x.id === id);
      if (!m) return null;
      ["date", "attendees", "agenda", "decisions", "nextSteps"].forEach((k) => {
        if (patch[k] != null) m[k] = String(patch[k]).trim();
      });
      m.updatedAt = new Date().toISOString();
      this.save();
      return m;
    },
    removeMinuteOf(kind, id) {
      state.minutes = (state.minutes || []).filter((m) => m.id !== id);
      this.save();
    },

    artsMinutes() {
      return this.minutesOf("arts");
    },
    addMinute(payload = {}) {
      return this.addMinuteOf("arts", payload);
    },
    updateMinute(id, patch = {}) {
      return this.updateMinuteOf("arts", id, patch);
    },
    removeMinute(id) {
      this.removeMinuteOf("arts", id);
    },
    execMinutes() {
      return this.minutesOf("exec");
    },

    /* ── 기획부 ───────────────────────────────────────── */
    proposal(id) {
      return state.planning.proposals.find((p) => p.id === id) || null;
    },
    saveProposal(id, patch = {}) {
      const p = this.proposal(id);
      if (!p) return;
      const { title, sections, ...fields } = patch;
      if (title != null) p.title = title;
      if (sections) p.sections = { ...p.sections, ...sections };
      ["place", "eventDate", "endDate", "teacher", "writtenAt", "summary"].forEach((k) => {
        if (fields[k] != null) p[k] = fields[k];
      });
      p.updatedAt = new Date().toISOString();
      this.save();
    },
    /* 새 기획안 — 행사 이름만 받아 공식 「프로젝트 기획안」 서식으로 바로 만든다. */
    addProposal({ title }) {
      const p = {
        id: U.uid("pl"),
        title: title || "새 기획서",
        status: "draft",
        ownerId: this.me()?.id,
        deptId: this.me()?.deptId || "planning",
        eventDate: U.ymd(U.addDays(new Date(), 30)),
        endDate: U.ymd(U.addDays(new Date(), 30)),
        place: "",
        teacher: "",        /* 담당교사는 작성자가 적는다 — 예시 이름을 미리 채우지 않는다. */
        writtenAt: new Date().toISOString(),
        summary: "",
        updatedAt: new Date().toISOString(),
        submittedAt: null,
        linked: { budgetEventId: null, posterId: null, postId: null },
        sections: {
          purpose: "",
          overview: "",
          program: "",
          budget: "",
          safety: "",
          effect: "",
          requests: "",
        },
        feedback: [],
      };
      state.planning.proposals.unshift(p);
      this.save();
      return p;
    },
    submitProposal(id) {
      const p = this.proposal(id);
      if (!p) return;
      p.status = "submitted";
      p.submittedAt = new Date().toISOString();
      p.updatedAt = p.submittedAt;
      this.save();
    },
    /* 기획안 삭제 — 그 부서를 고칠 수 있는 사람. 승인된 기획안은 전체 열람 권한만. */
    canRemoveProposal(p) {
      if (!p || this.isReadOnly()) return false;
      if (!this.canEdit(p.deptId)) return false;
      if (p.status === "approved" && !this.canViewAll()) return false;
      return true;
    },
    removeProposal(id) {
      const p = this.proposal(id);
      if (!this.canRemoveProposal(p)) return false;
      state.planning.proposals = state.planning.proposals.filter((x) => x.id !== id);
      this.save();
      return true;
    },
    reviewProposal(id, decision, text) {
      const p = this.proposal(id);
      if (!p) return;
      p.status = decision === "approved" ? "approved" : "revision";
      p.feedback = p.feedback || [];
      p.reviewedAt = new Date().toISOString();
      p.reviewedBy = this.me()?.id || null;
      /* 승인은 의견 없이도 된다 — 빈 피드백 줄을 남기지 않는다. */
      const body = String(text || "").trim();
      if (body) {
        p.feedback.push({ byId: this.me()?.id, text: body, at: p.reviewedAt, decision });
      }
      this.save();
    },

    /* ── 개인 일정 · D-Day ────────────────────────────── */
    addPersonalEvent({ title, date, type, subject }) {
      const ev = {
        id: U.uid("pe"),
        title,
        date,
        type: type || "수행평가",
        subject: subject || "",
        time: "",
        done: false,
      };
      state.personalEvents.push(ev);
      this.save();
      return ev;
    },
    togglePersonalEvent(id) {
      const ev = state.personalEvents.find((e) => e.id === id);
      if (ev) {
        ev.done = !ev.done;
        this.save();
      }
    },
    removePersonalEvent(id) {
      const before = state.personalEvents.length;
      state.personalEvents = state.personalEvents.filter((e) => e.id !== id);
      if (state.personalEvents.length === before) return false;
      this.save();
      return true;
    },
    personalUpcoming(limit = 3) {
      return [...state.personalEvents]
        .filter((e) => !e.done && new Date(e.date) >= U.startOfDay(new Date()))
        .sort((a, b) => new Date(a.date) - new Date(b.date))
        .slice(0, limit);
    },

    /* ── 익명 커뮤니티 ──────────────────────────────────
       게시글은 Firestore v2_posts 에 올라가 모두가 같은 문서를 본다.
       그래서 「내 글·좋아요·북마크·숨김·차단」 같은 개인 상태를 게시글 문서에 넣으면
       남의 화면에도 내 상태가 그대로 보인다. 개인 상태는 내 계정 문서(v2_profiles)의
       myCommunity 에만 두고, 게시글에는 작성자만 authorId 로 남긴다(화면에는 표시하지 않음). */
    myCommunity() {
      state.myCommunity = state.myCommunity && typeof state.myCommunity === "object" ? state.myCommunity : {};
      const m = state.myCommunity;
      ["liked", "bookmarked", "hidden", "blocked"].forEach((k) => {
        if (!Array.isArray(m[k])) m[k] = [];
      });
      return m;
    },
    addCommunityPost({ category, body, title }) {
      if (!this.isApprovedUser()) return null;
      const post = {
        id: U.uid("cm"),
        category: category || "자유",
        nick: "익명 " + String(10 + Math.floor(Math.random() * 90)),
        title: title || String(body).split("\n")[0].slice(0, 44),
        body,
        at: new Date().toISOString(),
        likes: 0,
        views: 0,
        reports: 0,
        comments: [],
        /* 작성자 식별은 이 한 칸으로만 — 다른 사람 화면에는 절대 드러내지 않는다. */
        authorId: this.me()?.id || null,
      };
      this.posts().unshift(post);
      this.save();
      return post;
    },
    /* 내가 쓴 글인지 — authorId가 없던 예전 글(mine: true 만 저장된 문서)은
       남의 글로 본다. 그래야 다른 사람에게 「내 글」로 보이지 않는다. */
    isMyPost(p) {
      const me = this.me();
      if (!me || !p) return false;
      return p.authorId ? p.authorId === me.id : false;
    },
    /* 내 글 삭제 — 적은 사람이거나, 인권부·회장단·선생님. */
    canDeletePost(p) {
      return !!p && (this.isMyPost(p) || this.canModerate());
    },
    removeCommunityPost(id) {
      const p = this.post(id);
      if (!this.canDeletePost(p)) return false;
      state.community.posts = this.posts().filter((x) => x.id !== id);
      this.save();
      return true;
    },
    postLiked(p) {
      return !!(p && this.myCommunity().liked.includes(p.id));
    },
    postBookmarked(p) {
      return !!(p && this.myCommunity().bookmarked.includes(p.id));
    },
    postHiddenByMe(p) {
      return !!(p && this.myCommunity().hidden.includes(p.id));
    },
    toggleLike(id) {
      if (!this.isApprovedUser()) return null;
      const p = this.posts().find((x) => x.id === id);
      if (!p) return null;
      const m = this.myCommunity();
      const on = m.liked.includes(id);
      m.liked = on ? m.liked.filter((x) => x !== id) : m.liked.concat(id);
      p.likes = Math.max(0, (Number(p.likes) || 0) + (on ? -1 : 1));
      this.save();
      return !on;
    },
    addComment(postId, body, opts = {}) {
      if (!this.isApprovedUser()) return;
      const p = this.posts().find((x) => x.id === postId);
      if (!p) return;
      const nick = opts.nick || "익명 " + String(10 + Math.floor(Math.random() * 90));
      p.comments.push({ id: U.uid("c"), nick, body, at: new Date().toISOString(), reports: 0 });
      this.save();
    },

    /* ── 공지 북마크 ─────────────────────────────────── */
    noticeBookmarked(id) {
      return !!(state.noticeBookmarks && state.noticeBookmarks[id]);
    },
    toggleNoticeBookmark(id) {
      state.noticeBookmarks = state.noticeBookmarks || {};
      if (state.noticeBookmarks[id]) delete state.noticeBookmarks[id];
      else state.noticeBookmarks[id] = true;
      this.save();
      return !!state.noticeBookmarks[id];
    },

    /* ── 게시판 보조 (조회·북마크·숨기기·차단) ────────── */
    post(id) {
      return this.posts().find((x) => x.id === id) || null;
    },
    viewPost(id) {
      const p = this.post(id);
      if (!p) return null;
      p.views = (p.views || 0) + 1;
      this.save();
      return p;
    },
    toggleBookmark(id) {
      const p = this.post(id);
      if (!p) return null;
      const m = this.myCommunity();
      const on = m.bookmarked.includes(id);
      m.bookmarked = on ? m.bookmarked.filter((x) => x !== id) : m.bookmarked.concat(id);
      this.save();
      return !on;
    },
    /* 숨김도 나만의 상태 — 내 계정 문서에만 남긴다. */
    hidePost(id) {
      const p = this.post(id);
      if (!p) return null;
      const m = this.myCommunity();
      if (!m.hidden.includes(id)) m.hidden = m.hidden.concat(id);
      this.save();
      return p;
    },
    unhidePost(id) {
      const m = this.myCommunity();
      m.hidden = m.hidden.filter((x) => x !== id);
      this.save();
    },
    /* 게시글 배열 — community.posts 가 아직/늦게 들어와도 항상 배열을 돌려준다. */
    posts() {
      state.community = state.community && typeof state.community === "object" ? state.community : {};
      if (!Array.isArray(state.community.posts)) state.community.posts = [];
      return state.community.posts;
    },
    /* 차단한 닉네임도 개인 설정이라 내 계정 문서에만 둔다(공용 문서에 두면
       한 사람이 차단한 닉네임이 모두의 목록에서 사라진다). */
    blockedNicks() {
      return this.myCommunity().blocked;
    },
    isBlocked(nick) {
      return this.blockedNicks().includes(nick);
    },
    blockNick(nick) {
      const m = this.myCommunity();
      if (!m.blocked.includes(nick)) m.blocked = m.blocked.concat(nick);
      this.save();
    },
    unblockNick(nick) {
      const m = this.myCommunity();
      m.blocked = m.blocked.filter((n) => n !== nick);
      this.save();
    },
    visiblePosts() {
      /* 내가 숨긴 글·차단한 닉네임은 내 화면에서만 뺀다. */
      const posts = this.posts();
      const me = this.myCommunity();
      return posts.filter((p) => p && !me.hidden.includes(p.id) && !me.blocked.includes(p.nick));
    },
    reportComment(postId, commentId, reason) {
      const post = this.posts().find((x) => x.id === postId);
      const c = post?.comments.find((x) => x.id === commentId);
      if (!c) return;
      c.reports = (c.reports || 0) + 1;
      c.lastReport = reason;
      c.hidden = c.reports >= 3;
      this.save();
      return c;
    },
    moderateComment(postId, commentId, action) {
      const post = this.posts().find((x) => x.id === postId);
      if (!post) return;
      const idx = post.comments.findIndex((x) => x.id === commentId);
      if (idx === -1) return;
      const c = post.comments[idx];
      if (action === "hide") c.hidden = true;
      if (action === "show") { c.hidden = false; c.reports = 0; }
      if (action === "delete") post.comments.splice(idx, 1);
      if (action === "dismiss") { c.reports = 0; c.hidden = false; c.dismissed = (c.dismissed || 0) + 1; }
      this.save();
    },
    reportPost(id, reason) {
      if (!this.isApprovedUser()) return;
      const p = this.posts().find((x) => x.id === id);
      if (!p) return;
      p.reports = (p.reports || 0) + 1;
      p.lastReport = reason;
      p.hidden = p.reports >= 3;
      this.save();
      return p;
    },

    /* ── 메시지 ───────────────────────────────────────── */
    sendMessage(channelId, text) {
      const me = this.me();
      if (!me || !text.trim()) return null;
      const msg = { id: U.uid("m"), userId: me.id, text: text.trim(), at: new Date().toISOString() };
      (state.messages[channelId] = state.messages[channelId] || []).push(msg);
      state.readAt[channelId] = Date.now() + 1000;
      this.save();
      return msg;
    },
    markRead(channelId) {
      if (!channelId) return;
      /* 읽음 처리는 화면을 그릴 때마다 불린다.
         바뀔 것이 없을 때도 readAt 을 새로 쓰면 저장→스냅샷→다시 그리기→다시 쓰기가
         끝없이 돌아 화면이 계속 깜박인다(메시지 화면). 안 읽은 메시지가 있을 때만,
         한 번만 기록한다. */
      state.readAt = state.readAt || {};
      const msgs = state.messages[channelId] || [];
      let last = 0;
      msgs.forEach((m) => { const t = Date.parse(m && m.at); if (Number.isFinite(t) && t > last) last = t; });
      const cur = Number(state.readAt[channelId] || 0);
      if (last ? cur >= last : cur > 0) return;
      state.readAt[channelId] = Date.now() + 1000;
      this.save();
    },
    /* 기본 채널(전체·부서)은 실수로 지워지지 않도록 삭제 대상에서 뺀다. */
    canDeleteChannel(channel) {
      return !!channel && (channel.type === "dm" || channel.type === "group");
    },
    /* 1:1·프로젝트 그룹방 삭제 — 방과 메시지, 읽음 위치를 함께 지운다. */
    removeChannel(channelId) {
      const ch = this.channel(channelId);
      if (!this.canDeleteChannel(ch)) return false;
      state.channels = state.channels.filter((c) => c.id !== channelId);
      if (state.messages) delete state.messages[channelId];
      if (state.readAt) delete state.readAt[channelId];
      this.save();
      return true;
    },

    /* ── 메시지 알림 ─────────────────────────────────────
       새 메시지가 들어오면 읽지 않음 배지·알림 목록·인앱 배너가 함께 움직인다.
       방별 알림은 끄고 켤 수 있고, 전체 스위치도 따로 둔다. */
    messageAlerts() {
      state.settings = state.settings || {};
      return state.settings.messageAlerts !== false;
    },
    setMessageAlerts(on) {
      state.settings = state.settings || {};
      state.settings.messageAlerts = !!on;
      this.save();
      return state.settings.messageAlerts;
    },
    isChannelMuted(channelId) {
      return !!(state.mutedChannels && state.mutedChannels[channelId]);
    },
    toggleChannelMute(channelId) {
      state.mutedChannels = state.mutedChannels || {};
      if (state.mutedChannels[channelId]) delete state.mutedChannels[channelId];
      else state.mutedChannels[channelId] = true;
      this.save();
      return !state.mutedChannels[channelId];
    },
    unreadMessagesTotal() {
      return this.totalUnread();
    },
    /* 상대가 보낸 메시지 — 알림 기록까지 함께 남긴다. */
    incomingMessage(channelId, userId, text) {
      const ch = this.channel(channelId);
      const me = this.me();
      if (!ch || !me) return null;
      const body = String(text || "").trim();
      if (!body) return null;
      const msg = { id: U.uid("m"), userId, text: body, at: new Date().toISOString() };
      (state.messages[channelId] = state.messages[channelId] || []).push(msg);
      const sender = this.user(userId);
      const title = this.channelTitle(ch);
      const notice = {
        id: U.uid("nt"),
        icon: "chat",
        title: ch.type === "dm" ? `${sender?.name || "메시지"} 님의 새 메시지` : `${title} 새 메시지`,
        body: `${sender?.name || "학생회"}: ${body}`,
        at: msg.at,
        read: false,
        href: `#/messages/${channelId}`,
      };
      state.notifications = state.notifications || [];
      state.notifications.unshift(notice);
      this.save();
      return { channel: ch, message: msg, notice, sender };
    },

    /* ── 새 대화 (1:1 · 프로젝트 그룹) ─────────────────── */
    /* 메시지를 쓸 수 있는 사람 — 승인된 학생회 임원과 선생님 */
    canChat() {
      return this.isCouncilMember() || this.isTeacher();
    },
    participants(channel) {
      if (!channel) return [];
      if (Array.isArray(channel.participantIds)) return channel.participantIds;
      if (channel.type === "dm" && channel.userId) return [channel.userId];
      return [];
    },
    /* 1:1 채널에서 나를 뺀 상대 */
    dmPartner(channel) {
      const me = this.me();
      const ids = this.participants(channel).filter((id) => id !== me?.id);
      return ids.length ? this.user(ids[0]) : null;
    },
    /* 화면에 보일 이름 — 1:1은 상대 이름, 나머지는 채널 이름 */
    channelTitle(channel) {
      if (!channel) return "";
      if (channel.type === "dm") return this.dmPartner(channel)?.name || channel.name;
      return channel.name;
    },
    channelMembers(channel) {
      if (!channel) return [];
      if (channel.type === "all") return this.approvedUsers();
      if (channel.type === "dept") return this.usersInDept(channel.deptId);
      return this.participants(channel).map((id) => this.user(id)).filter(Boolean);
    },
    /* 대화 상대 후보 — 학생회 임원·선생님(나 제외). 일반 학생은 들어가지 않는다. */
    chatCandidates() {
      const me = this.me();
      return this.approvedUsers().filter(
        (u) => u.id !== me?.id && this.roleKind(u) !== "student"
      );
    },
    dmWith(otherId) {
      const me = this.me();
      if (!me || !otherId) return null;
      return (
        state.channels.find((c) => {
          if (c.type !== "dm") return false;
          const ids = this.participants(c);
          return ids.length === 2 && ids.includes(me.id) && ids.includes(otherId);
        }) || null
      );
    },
    createDm(otherId) {
      const me = this.me();
      const other = this.user(otherId);
      if (!me || !other || other.id === me.id) return null;
      const existing = this.dmWith(other.id);
      if (existing) return existing;
      const ch = {
        id: "dm-" + U.uid("x").replace(/^x/, ""),
        name: other.name,
        type: "dm",
        participantIds: [me.id, other.id],
        desc: "1:1 메시지",
        createdBy: me.id,
        createdAt: new Date().toISOString(),
      };
      state.channels.push(ch);
      state.messages[ch.id] = state.messages[ch.id] || [];
      this.save();
      return ch;
    },
    createGroup(name, memberIds) {
      const me = this.me();
      const title = String(name || "").trim();
      if (!me || !title) return null;
      const ids = [...new Set([me.id, ...(memberIds || []).filter(Boolean)])];
      const ch = {
        id: "grp-" + U.uid("x").replace(/^x/, ""),
        name: title,
        type: "group",
        participantIds: ids,
        desc: "프로젝트 그룹방",
        createdBy: me.id,
        createdAt: new Date().toISOString(),
      };
      state.channels.push(ch);
      state.messages[ch.id] = state.messages[ch.id] || [];
      this.save();
      return ch;
    },

    cleanCommunityText(text) {
      const own = U.maskWords(text, state.community.bannedWords || [], { exactOnly: true });
      const base = U.maskWords(own.text, U.PROFANITY);
      return { text: base.text, hit: own.hit || base.hit };
    },
    moderatePost(id, action) {
      const p = this.posts().find((x) => x.id === id);
      if (!p) return;
      if (action === "hide") p.hidden = true;
      if (action === "show") { p.hidden = false; p.reports = 0; }
      if (action === "delete") state.community.posts = this.posts().filter((x) => x.id !== id);
      if (action === "dismiss") { p.reports = 0; p.hidden = false; p.dismissed = (p.dismissed || 0) + 1; }
      this.save();
    },
    addBannedWord(word) {
      const w = String(word || "").trim();
      if (!w) return;
      state.community.bannedWords = Array.from(new Set([...(state.community.bannedWords || []), w]));
      this.save();
    },
    removeBannedWord(word) {
      state.community.bannedWords = (state.community.bannedWords || []).filter((w) => w !== word);
      this.save();
    },

    /* ── 자료실(아카이브) ─────────────────────────────── */
    archiveDoc(id) {
      return (state.archive || []).find((d) => d.id === id) || null;
    },
    /* 학생회 자료는 올린 부서 사람·회장단·선생님이 지울 수 있다. */
    canRemoveArchive(d) {
      const me = this.me();
      if (!me || me.status !== "approved" || this.isReadOnly()) return false;
      if (!d) return false;
      if (Number(d.year) && state.meta && Number(d.year) < Number(state.meta.currentYear)) return false;
      if (this.canViewAll()) return true;
      return this.isCouncilMember() && (d.ownerId === me.id || d.deptId === me.deptId);
    },
    removeArchive(id) {
      const d = this.archiveDoc(id);
      if (!this.canRemoveArchive(d)) return false;
      state.archive = (state.archive || []).filter((x) => x.id !== id);
      this.save();
      return true;
    },

    /* ── 시간표 학급 선택 ─────────────────────────────── */
    timetableDemo() {
      return parseClassLabel(state.timetable?.className) || { grade: 1, cls: 1 };
    },
    /* 내 반 — 학번에서 바로 나온다(20328 → 2학년 3반).
       진급·학번 수정으로 학번이 바뀌면 저장해 둔 값과 상관없이 새 학급이 된다. */
    timetableMine() {
      const me = this.me();
      if (!me || me.status !== "approved") return null;
      const mine = U.parseStudentId(me.studentId);
      return mine ? { grade: mine.grade, cls: mine.cls } : null;
    },
    /* 시간표에 보여 줄 학급 — ① 내가(같은 학번으로) 고른 학급 ② 내 학번의 학급 ③ 1학년 1반.
       학번이 바뀌었거나 다른 학생이 로그인했으면 ①은 버린다(이전 학년으로 고정되던 문제). */
    timetablePref() {
      const mine = this.timetableMine();
      const saved = readTtPref();
      if (saved) {
        const guest = !mine;
        const owner = String(saved.studentId || "");
        if (guest || owner === this.myStudentId()) return { grade: saved.grade, cls: saved.cls };
      }
      return mine || { grade: 1, cls: 1 };
    },
    isDemoTimetable() {
      const p = this.timetablePref();
      const d = this.timetableDemo();
      return p.grade === d.grade && p.cls === d.cls;
    },
    setTimetablePref(grade, cls) {
      const g = Number(grade);
      const c = Number(cls);
      if (!CLASS_LIMITS.grades.includes(g) || !CLASS_LIMITS.classes.includes(c)) return null;
      try {
        localStorage.setItem(TT_KEY, JSON.stringify({ grade: g, cls: c, studentId: this.myStudentId() }));
      } catch (e) {
        /* 저장이 막힌 환경에서는 이번 화면에서만 적용 */
      }
      return { grade: g, cls: c };
    },
    clearTimetablePref() {
      try {
        localStorage.removeItem(TT_KEY);
      } catch (e) {
        /* 무시 */
      }
    },
    classLabel(pref) {
      const p = pref || this.timetablePref();
      return `${p.grade}학년 ${p.cls}반`;
    },

    /* ── 학교 공식 홈페이지 소식 ─────────────────────── */
    schoolSite() {
      return state.schoolSite || null;
    },
    schoolFeed(kind) {
      const list = Array.isArray(state.schoolFeed) ? state.schoolFeed : [];
      return list
        .filter((n) => !kind || n.kind === kind)
        .sort((a, b) => new Date(b.date) - new Date(a.date));
    },

    /* ── 선도 근무 조원 배정 ─────────────────────────── */
    /* 불러온 급식선도 설정을 운영 기준으로 맞춘다(db.js가 문서를 읽은 뒤 부른다). */
    fixDutyConfig() {
      return normalizeLunchConfig();
    },
    /* 급식선도 A~H조 고정 편성 — 날짜가 아니라 조 단위로 저장한다.
       한 번 저장하면 선도부가 바꿀 때까지 모든 주에 그대로 쓰인다. */
    dutyLunch() {
      normalizeLunchConfig();
      const lunch = (state.seondo.duty && state.seondo.duty.lunch) || {};
      lunch.rosters = lunch.rosters || {};
      (lunch.teams || []).forEach((team) => {
        if (!Array.isArray(lunch.rosters[team])) lunch.rosters[team] = [];
      });
      return lunch;
    },
    dutyTeamForDate(dateYmd) {
      return lunchTeamFor(dateYmd, this.dutyLunch());
    },
    dutyRoster(team) {
      const lunch = this.dutyLunch();
      const ids = (lunch.rosters && lunch.rosters[team]) || [];
      /* 조원은 학생회 임원(부서 소속)만 — 일반 학생이 섞여 있어도 보여 주지 않는다. */
      return ids.filter((id) => {
        const u = state.users.find((x) => x.id === id);
        return !!u && u.status === "approved" && this.roleKind(u) === "council";
      }).slice(0, lunch.perDay || 2);
    },
    setDutyRoster(team, ids) {
      const lunch = this.dutyLunch();
      const max = lunch.perDay || 2;
      const known = new Set(state.users.filter((u) => u.status === "approved" && this.roleKind(u) === "council").map((u) => u.id));
      const clean = Array.from(new Set((ids || []).filter((id) => id && known.has(id)))).slice(0, max);
      lunch.rosters[team] = clean;
      lunch.rostersSavedAt = clean.length ? new Date().toISOString() : null;
      this.save();
      return clean;
    },
    /* 그 날짜에 실제로 서는 조원 — 요일이 조를 정하고, 금요일은 주차 순서를 따른다. */
    dutyMembers(dateYmd) {
      const team = lunchTeamFor(dateYmd, this.dutyLunch());
      return team ? this.dutyRoster(team) : [];
    },
    setDutyMembers(dateYmd, ids) {
      const team = lunchTeamFor(dateYmd, this.dutyLunch());
      if (!team) return [];
      return this.setDutyRoster(team, ids);
    },

    /* ── 전 부서 제출물 ───────────────────────────────────
       회장단이 모든 부서가 올린 것을 한 화면에서 본다.
       기획안 · 체육 보고서 · 포스터 · 물품 주문(예산) 보고서를
       같은 모양(부서 · 종류 · 상태)으로 펴 놓는다. */
    submissionKinds() {
      return [
        { id: "proposal", label: "기획안" },
        { id: "sports", label: "체육 보고서" },
        { id: "poster", label: "포스터" },
        { id: "order", label: "예산안" },
      ];
    },
    submissionStatus(kind, status) {
      if (kind === "poster") {
        return {
          draft: ["작성 중", "draft", "badge-neutral"],
          pending: ["선생님 승인 대기", "wait", "badge-info"],
          approved: ["승인", "approved", "badge-ok"],
          final: ["승인", "approved", "badge-ok"],
          rejected: ["반려", "revision", "badge-danger"],
        }[status] || ["작성 중", "draft", "badge-neutral"];
      }
      return {
        draft: ["작성 중", "draft", "badge-neutral"],
        submitted: ["검토 대기", "wait", "badge-info"],
        approved: ["승인", "approved", "badge-ok"],
        revision: ["수정 요청", "revision", "badge-warn"],
      }[status] || ["작성 중", "draft", "badge-neutral"];
    },
    submissions() {
      const out = [];
      const list = [];

      (state.planning.proposals || []).forEach((p) => {
        const [label, phase, tone] = this.submissionStatus("proposal", p.status);
        out.push({
          key: "proposal:" + p.id, kind: "proposal", kindLabel: "기획안", id: p.id,
          deptId: p.deptId || "planning", title: p.title || "이름 없는 기획안",
          ownerId: p.ownerId, status: p.status, statusLabel: label, phase, tone,
          at: p.submittedAt || p.updatedAt || p.writtenAt, submitted: !!p.submittedAt,
          note: p.summary || "",
          meta: [p.place, p.eventDate ? U.dateLabel(p.eventDate) : "", (p.sections && p.sections.budget) || ""],
          download: null, print: true,
          href: `#/dept/planning/${p.id}`,
        });
      });

      this.sportsReports().forEach((r) => {
        const [label, phase, tone] = this.submissionStatus("sports", r.status);
        out.push({
          key: "sports:" + r.id, kind: "sports", kindLabel: "체육 보고서", id: r.id,
          deptId: "sports", title: r.title || "체육대회 운영 보고서",
          ownerId: null, status: r.status, statusLabel: label, phase, tone,
          at: r.submittedAt || r.updatedAt, submitted: !!r.submittedAt,
          note: r.safety || "",
          meta: [r.place, r.date ? U.dateLabel(r.date) : "", `${(r.order || []).length}단계 · ${(r.events || []).length}종목`],
          download: "sports", print: true, href: `#/dept/sports/${r.id}`,
        });
      });

      (state.arts.posters || []).forEach((p) => {
        const [label, phase, tone] = this.submissionStatus("poster", p.status);
        out.push({
          key: "poster:" + p.id, kind: "poster", kindLabel: "포스터", id: p.id,
          deptId: "arts", title: p.title || "이름 없는 포스터",
          ownerId: p.designerId || p.requestedBy, status: p.status, statusLabel: label, phase, tone,
          at: p.requestedAt || p.createdAt || p.updatedAt, submitted: p.status !== "draft",
          note: p.note || "",
          meta: [p.event, p.size, p.date ? U.dateLabel(p.date) : ""],
          download: "poster", print: true, href: null,
        });
      });

      this.orderReports().forEach((r) => {
        const pr = r.proposalId ? this.proposal(r.proposalId) : null;
        const st = this.orderStatus(r);
        const [label, phase, tone] = this.submissionStatus("order", st);
        const total = this.orderReportTotal(r);
        out.push({
          key: "order:" + r.id, kind: "order", kindLabel: "예산안", id: r.id,
          deptId: "budget", title: this.orderTitle(r),
          ownerId: null, status: st, statusLabel: label, phase, tone,
          at: r.submittedAt || r.updatedAt || r.createdAt, submitted: !!r.submittedAt,
          note: pr ? `연결 기획안 · ${pr.title}` : "기획안에 연결되지 않은 예산안",
          meta: [`품목 ${(r.rows || []).length}개`, `${U.won(total)}원`],
          download: "order", print: true, href: `#/dept/budget/${r.id}`,
        });
      });

      return out.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
    },
    submission(kind, id) {
      return this.submissions().find((s) => s.kind === kind && s.id === id) || null;
    },
    /* 제출물에 남은 의견 — 각 부서가 이미 쓰던 피드백과 회장단 검토 의견을 합친다. */
    submissionNotes(kind, id) {
      const notes = [];
      if (kind === "proposal") {
        const p = this.proposal(id);
        (p?.feedback || []).forEach((f) => notes.push({ byId: f.byId, text: f.text, at: f.at, decision: f.decision }));
      } else if (kind === "sports") {
        const r = this.sportsReport(id);
        (r?.feedback || []).forEach((f) => notes.push({ byId: f.byId, text: f.text, at: f.at, decision: f.decision }));
      } else if (kind === "order") {
        const r = this.orderReport(id);
        (r?.feedback || []).forEach((f) => notes.push({ byId: f.byId, text: f.text, at: f.at, decision: f.decision }));
      } else if (kind === "poster") {
        const p = this.poster(id);
        if (p?.reviewNote) notes.push({ byId: p.reviewedBy || null, text: p.reviewNote, at: p.reviewedAt, decision: p.status });
        this.feedbackOf(id).forEach((f) => notes.push({ byId: f.authorId, text: f.text, at: f.at, decision: "note" }));
      }
      ((state.reviewNotes || {})[`${kind}:${id}`] || []).forEach((n) => notes.push(n));
      return notes
        .filter((n) => String(n.text || "").trim())
        .sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
    },
    addSubmissionNote(kind, id, text) {
      const t = String(text || "").trim();
      if (!t) return null;
      state.reviewNotes = state.reviewNotes || {};
      const key = `${kind}:${id}`;
      const note = { id: U.uid("rn"), byId: this.me()?.id || null, text: t, at: new Date().toISOString(), decision: "note" };
      (state.reviewNotes[key] = state.reviewNotes[key] || []).push(note);
      this.save();
      return note;
    },

    /* ── 기타 ─────────────────────────────────────────── */
    toggleTodo(id) {
      const t = state.todos.find((x) => x.id === id);
      if (!t) return;
      t.done = !t.done;
      this.save();
    },
    markNoticeRead(id) {
      const n = state.notifications.find((x) => x.id === id);
      if (n) {
        n.read = true;
        this.save();
      }
    },
    markAllNoticesRead() {
      state.notifications.forEach((n) => (n.read = true));
      this.save();
    },
    saveRoster(map) {
      state.roster = map;
      this.save();
    },

    /* ── 새 학년도 명렬표 ↔ 기존 계정 잇기 ─────────────────
       명렬표가 새 학번으로 바뀌면 지금 학번이 새 명렬표에 없는 계정을
       이름으로 찾아 새 학번으로 이어 준다(비밀번호는 그대로, Auth 계정은 옛 이메일 유지).
       동명이인은 자동으로 잇지 않고 목록으로 돌려 준다. */
    rosterLinkPlan(map) {
      const roster = map || {};
      const norm = (v) => String(v || "").replace(/\s+/g, "").trim();
      const has = (id) => Object.prototype.hasOwnProperty.call(roster, String(id));
      const idsByName = {};
      Object.keys(roster).forEach((id) => {
        const key = norm(roster[id]);
        if (!key) return;
        (idsByName[key] = idsByName[key] || []).push(String(id));
      });
      const targets = state.users.filter((u) =>
        u.status === "approved" && u.role !== "teacher" && u.studentId && !has(u.studentId)
      );
      const byName = {};
      targets.forEach((u) => {
        const key = norm(u.name);
        if (!key) return;
        (byName[key] = byName[key] || []).push(u);
      });
      const links = [];
      const ambiguous = [];
      const missing = [];
      Object.keys(byName).forEach((key) => {
        const users = byName[key];
        const ids = (idsByName[key] || []).slice().sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
        if (!ids.length) {
          missing.push(...users);
          return;
        }
        if (users.length > 1 || ids.length > 1) {
          ambiguous.push({ name: users[0].name, users: users.length, ids: ids.length });
          return;
        }
        links.push({ user: users[0], from: String(users[0].studentId), to: ids[0] });
      });
      return { links, ambiguous, missing };
    },
    /* 계정의 로그인 이메일 — 없으면 가입 당시 만들어진 `{학번}@seoulart.local` */
    authEmailOf(user, studentId) {
      if (!user) return null;
      if (user.authEmail) return String(user.authEmail);
      if (user.email && /@seoulart\.local$/i.test(String(user.email))) return String(user.email);
      const id = String(studentId || user.studentId || "").trim();
      return id ? `${id}@seoulart.local` : null;
    },
    applyRosterLinks(plan) {
      const links = (plan && plan.links) || [];
      if (!links.length) return { linked: 0, aliases: {} };
      const aliases = {};
      links.forEach(({ user, from, to }) => {
        const authEmail = this.authEmailOf(user, from);
        if (authEmail) user.authEmail = authEmail;
        user.prevStudentIds = Array.from(new Set([].concat(user.prevStudentIds || [], [from]).filter(Boolean)));
        user.studentId = String(to);
        user.studentIdUpdatedAt = new Date().toISOString();
        if (authEmail && authEmail !== `${to}@seoulart.local`) aliases[String(to)] = authEmail;
      });
      this.save();
      if (Object.keys(aliases).length && S.db && S.db.saveLoginAliases) {
        Promise.resolve(S.db.saveLoginAliases(aliases)).catch(() => {});
      }
      return { linked: links.length, aliases };
    },
    /* 구성원 관리에서 한 사람의 학번을 직접 바꿀 때 — 같은 별칭 규칙을 쓴다. */
    linkAccountToStudentId(userId, newStudentId, oldStudentId) {
      const u = this.user(userId);
      if (!u) return null;
      const from = String(oldStudentId || "").trim();
      const to = String(newStudentId || "").trim();
      if (!to || to === from) return null;
      const authEmail = this.authEmailOf(u, from);
      if (authEmail) u.authEmail = authEmail;
      u.prevStudentIds = Array.from(new Set([].concat(u.prevStudentIds || [], from ? [from] : []).filter(Boolean)));
      u.studentId = to;
      u.studentIdUpdatedAt = new Date().toISOString();
      this.save();
      if (authEmail && authEmail !== `${to}@seoulart.local` && S.db && S.db.saveLoginAliases) {
        Promise.resolve(S.db.saveLoginAliases({ [to]: authEmail })).catch(() => {});
      }
      return { from, to, authEmail };
    },
    setMode(mode) {
      state.meta.mode = mode;
      this.save();
    },
  };

  /* ── 공통 포맷터 ─────────────────────────────────────── */
  S.fmt = {
    money(n) {
      return U.won(n) + "원";
    },
    date(iso) {
      return U.dateLabel(iso);
    },
  };
})();
;
/* ===== js/integrations/neis.js ===== */
/* ============================================================
   SGMS v2 — NEIS(나이스 교육정보 개방 포털) 실연동

   · 학교: 서울미술고등학교 (서울특별시교육청 B10 / 학교코드 7010185)
   · 급식(mealServiceDietInfo) · 학사일정(SchoolSchedule) · 학급 시간표(hisTimetable)
   · open.neis.go.kr 은 CORS(Access-Control-Allow-Origin: *)를 허용하므로
     브라우저에서 바로 호출한다. 인증키 없이도 위 3개 서비스는 조회된다.
     (키를 발급받으면 CONFIG.key 에 넣기만 하면 자동으로 함께 전송된다.)
   · 응답은 localStorage에 캐시(급식 6시간 · 학사일정 12시간 · 시간표 12시간)해
     오프라인·재방문에서도 화면이 비지 않게 한다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const CONFIG = {
    base: "https://open.neis.go.kr/hub",
    key: "",                 /* 선택: open.neis.go.kr 인증키 (없어도 조회 가능) */
    office: "B10",           /* 서울특별시교육청 */
    school: "7010185",       /* 서울미술고등학교 */
    schoolName: "서울미술고등학교",
    schoolKind: "고등학교",
    address: "서울특별시 관악구 남부순환로247길 26",
    homepage: "https://seoul-art.sen.hs.kr/",
  };

  const CACHE_PREFIX = "sgms.neis.v3.";
  const TTL = { meal: 6 * 3600 * 1000, schedule: 12 * 3600 * 1000, timetable: 12 * 3600 * 1000 };

  const pad = (n) => String(n).padStart(2, "0");
  const ymdOf = (d) => {
    const x = d instanceof Date ? d : new Date(d);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  };
  const compact = (ymd) => String(ymd || "").replace(/-/g, "").slice(0, 8);
  const expand = (ymd) => {
    const s = String(ymd || "");
    return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s;
  };

  function readCache(name, params) {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + name + "." + JSON.stringify(params));
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || Date.now() - saved.at > (TTL[name] || 3600000)) return null;
      return saved.data;
    } catch (e) {
      return null;
    }
  }
  function writeCache(name, params, data) {
    try {
      localStorage.setItem(CACHE_PREFIX + name + "." + JSON.stringify(params), JSON.stringify({ at: Date.now(), data }));
    } catch (e) {
      /* 저장 실패는 무시 (시크릿 모드 등) */
    }
  }

  async function request(path, params) {
    const qs = new URLSearchParams({
      Type: "json",
      pIndex: "1",
      pSize: "100",
      ATPT_OFCDC_SC_CODE: CONFIG.office,
      SD_SCHUL_CODE: CONFIG.school,
      ...params,
    });
    if (CONFIG.key) qs.set("KEY", CONFIG.key);
    const res = await fetch(`${CONFIG.base}/${path}?${qs.toString()}`, { cache: "no-store" });
    if (!res.ok) throw new Error("NEIS 요청 실패 (" + res.status + ")");
    const json = await res.json();
    const wrap = json[path];
    if (!wrap) throw new Error("NEIS 응답 형식 오류");
    const head = Array.isArray(wrap) ? wrap[0] : null;
    const code = head && head.RESULT ? head.RESULT.CODE : "INFO-000";
    if (code && code !== "INFO-000" && code !== "INFO-200") {
      throw new Error("NEIS: " + (head.RESULT.MESSAGE || code));
    }
    const body = Array.isArray(wrap) ? wrap[1] : null;
    return (body && body.row) || [];
  }

  /* ── 메뉴 파싱: "참치비빔밥/달걀프라이 (1.5.6.13) 건새우아욱국 (5.6.9)" ── */
  function parseDish(str) {
    const allergens = [];
    const menu = String(str || "")
      .split(/<br\s*\/?>|\*/i)
      .map((line) =>
        line
          .replace(/\(([\d.\s]+)\)/g, (_, nums) => {
            nums.split(".").forEach((n) => {
              const v = Number(n.trim());
              if (v) allergens.push(v);
            });
            return "";
          })
          .replace(/\s+/g, " ")
          .trim()
      )
      .filter(Boolean);
    return { menu, allergens: Array.from(new Set(allergens)) };
  }

  const kcalOf = (s) => {
    const m = String(s || "").match(/[\d.]+/);
    return m ? Math.round(Number(m[0])) : null;
  };

  function mealFromRows(ymd, rows) {
    const out = {
      date: ymd,
      breakfast: [], lunch: [], dinner: [],
      kcal: null, lunchKcal: null, dinnerKcal: null,
      allergens: { breakfast: [], lunch: [], dinner: [] },
    };
    rows.forEach((r) => {
      const parsed = parseDish(r.DDISH_NM);
      const kcal = kcalOf(r.CAL_INFO);
      if (r.MMEAL_SC_CODE === "1") { out.breakfast = parsed.menu; out.kcal = kcal; out.allergens.breakfast = parsed.allergens; }
      if (r.MMEAL_SC_CODE === "2") { out.lunch = parsed.menu; out.lunchKcal = kcal; out.allergens.lunch = parsed.allergens; }
      if (r.MMEAL_SC_CODE === "3") { out.dinner = parsed.menu; out.dinnerKcal = kcal; out.allergens.dinner = parsed.allergens; }
    });
    return out;
  }

  function categoryOf(name) {
    const n = String(name || "");
    if (/고사|시험|평가/.test(n)) return "시험";
    if (/휴업|공휴일|재량|방학|개교기념/.test(n)) return "학사";
    if (/행사|축제|체육|예술제|음악회|캠프|수련/.test(n)) return "행사";
    return "학사";
  }

  /* 같은 이름 일정이 붙어 있으면 시작~종료로 묶는다 (예: 기말고사 12/8~12/11) */
  function groupSchedule(rows) {
    const sorted = rows
      .map((r) => ({ date: expand(r.AA_YMD), title: String(r.EVENT_NM || "").trim(), desc: String(r.EVENT_CNTNT || "").trim() }))
      .filter((r) => r.date && r.title)
      .sort((a, b) => a.date.localeCompare(b.date));
    const out = [];
    sorted.forEach((r) => {
      const last = out[out.length - 1];
      if (last && last.title === r.title && last.category === categoryOf(r.title)) {
        const prev = new Date(last.end + "T00:00:00");
        const cur = new Date(r.date + "T00:00:00");
        if (Math.round((cur - prev) / 86400000) === 1) {
          last.end = r.date;
          return;
        }
      }
      out.push({
        id: "neis-" + r.date + "-" + out.length,
        title: r.title,
        start: r.date,
        end: r.date,
        category: categoryOf(r.title),
        desc: r.desc,
        source: "neis",
        type: "school",
      });
    });
    return out;
  }

  /* ── 월간 급식 유무 색인 ────────────────────────────────
     급식선도는 그날 "중식이 있는지"만 알면 된다. NEIS는 날짜 범위로
     조회하면 한 번에 5일치까지만 돌려주므로(인증키 없이 조회할 때),
     달을 주 단위(월~금 = 최대 5일)로 끊어 불러 합친다.
     결과는 날짜별 true/false로 localStorage에 6시간 캐시하고,
     같은 달을 여러 화면에서 물어도 요청은 한 번만 나간다. */
  const LUNCH_PREFIX = "sgms.lunch.v1.";
  const lunchIndex = {};   /* 'YYYY-MM-DD' → true | false (모르면 없음) */
  const lunchMonths = {};  /* 'YYYY-MM' → { at, days } */
  const lunchLoading = {}; /* 'YYYY-MM' → 진행 중인 요청 */

  const monthOf = (ymd) => String(ymd || "").slice(0, 7);

  function readLunchMonth(ym) {
    if (lunchMonths[ym]) return lunchMonths[ym];
    try {
      const raw = localStorage.getItem(LUNCH_PREFIX + ym);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || !saved.days) return null;
      lunchMonths[ym] = saved;
      Object.keys(saved.days).forEach((k) => { lunchIndex[k] = !!saved.days[k]; });
      return saved;
    } catch (e) {
      return null;
    }
  }

  async function monthMeals(ym) {
    const key = monthOf(ym);
    const m = /^(\d{4})-(\d{2})$/.exec(key);
    if (!m) return null;
    const saved = readLunchMonth(key);
    if (saved && Date.now() - (saved.at || 0) < TTL.meal) return saved;
    if (lunchLoading[key]) return lunchLoading[key];

    const run = (async () => {
      const year = Number(m[1]);
      const month = Number(m[2]) - 1;
      const first = new Date(year, month, 1);
      const last = new Date(year, month + 1, 0);
      const days = Object.assign({}, saved ? saved.days : {});
      let complete = true;
      for (let cursor = new Date(first); cursor <= last; ) {
        const mon = mondayOf(cursor);
        const from = mon < first ? first : mon;
        const fri = new Date(mon.getTime() + 4 * 86400000);
        const to = fri > last ? last : fri;
        const next = new Date(mon.getTime() + 7 * 86400000);
        if (from > to) { cursor = next; continue; }
        try {
          const rows = await request("mealServiceDietInfo", {
            MLSV_FROM_YMD: compact(ymdOf(from)),
            MLSV_TO_YMD: compact(ymdOf(to)),
          });
          const lunch = new Set(
            rows.filter((r) => String(r.MMEAL_SC_CODE) === "2").map((r) => expand(r.MLSV_YMD))
          );
          const endKey = ymdOf(to);
          for (let d = new Date(from); ; d = new Date(d.getTime() + 86400000)) {
            const k = ymdOf(d);
            days[k] = lunch.has(k);
            if (k >= endKey) break;
          }
        } catch (e) {
          /* 그 주는 확인하지 못했다 — 모르는 날로 남겨 두고 다음에 다시 받는다 */
          complete = false;
        }
        cursor = next;
      }
      const record = { at: Date.now(), days, complete };
      lunchMonths[key] = record;
      Object.keys(days).forEach((k) => { lunchIndex[k] = !!days[k]; });
      try {
        localStorage.setItem(LUNCH_PREFIX + key, JSON.stringify(record));
      } catch (e) {
        /* 저장 실패는 무시 */
      }
      return record;
    })();

    lunchLoading[key] = run;
    try {
      return await run;
    } finally {
      delete lunchLoading[key];
    }
  }

  /* 기존 SGMS 시간표(periodTimes)와 같은 교시 시각 */
  const PERIOD_TIMES = ["08:40", "09:40", "10:40", "11:40", "13:20", "14:20", "15:20"];

  /* NEIS 응답 → [{date, periods:[{period, subject, time}]}]
     같은 교시가 여러 번 오는 경우(같은 반 시간표가 중복으로 등록된 날)가 있어
     날짜+교시 기준으로 한 번만 남긴다. */
  function timetableDays(rows) {
    const byDate = {};
    rows.forEach((r) => {
      const date = expand(r.ALL_TI_YMD);
      const period = Number(r.PERIO) || 0;
      if (!date || !period) return;
      const list = (byDate[date] = byDate[date] || []);
      if (list.some((p) => p.period === period)) return;
      list.push({
        period,
        subject: String(r.ITRT_CNTNT || "").trim() || "—",
        room: "",
        teacher: "",
        moving: false,
      });
    });
    return Object.keys(byDate)
      .sort()
      .map((date) => ({
        date,
        periods: byDate[date]
          .sort((a, b) => a.period - b.period)
          .map((p) => ({ ...p, time: PERIOD_TIMES[p.period - 1] || "" })),
      }));
  }

  /* 학사일정 한 구간 — 키 없이 조회하면 5건까지만 오므로, 결과가 5건으로
     가득 차면 기간을 반으로 나눠 더 받는다(같은 날짜·이름은 한 번만). */
  async function scheduleRows(fromYmd, toYmd, depth = 0) {
    const from = ymdOf(fromYmd);
    const to = ymdOf(toYmd);
    let rows;
    try {
      rows = await request("SchoolSchedule", {
        AA_FROM_YMD: compact(from),
        AA_TO_YMD: compact(to),
        pSize: "1000",
      });
    } catch (e) {
      return [];
    }
    if (rows.length >= 5 && depth < 5 && from !== to) {
      const a = new Date(from + "T00:00:00");
      const b = new Date(to + "T00:00:00");
      const mid = new Date((a.getTime() + b.getTime()) / 2);
      const left = await scheduleRows(a, mid, depth + 1);
      const right = await scheduleRows(new Date(mid.getTime() + 86400000), b, depth + 1);
      if (left.length + right.length > rows.length) {
        const seen = new Set();
        return [...left, ...right].filter((r) => {
          const k = r.AA_YMD + "|" + r.EVENT_NM;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
    }
    return rows;
  }

  const api = {
    CONFIG,
    ready: false,
    lastSync: null,
    lastError: null,

    /** 그날 중식이 있는지 — true(있음) · false(없음) · null(아직 모름) */
    hasLunch(ymd) {
      const k = String(ymd || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return null;
      if (k in lunchIndex) return lunchIndex[k];
      const saved = readLunchMonth(monthOf(k));
      if (saved && k in lunchIndex) return lunchIndex[k];
      return null;
    },

    /** 한 달 급식 유무를 받아 색인에 채운다 (필요할 때 화면이 부른다) */
    ensureLunchMonth(ymd) {
      const key = monthOf(ymd);
      if (!/^\d{4}-\d{2}$/.test(key)) return null;
      const saved = readLunchMonth(key);
      if (saved && Date.now() - (saved.at || 0) < TTL.meal) return null;
      if (lunchLoading[key]) return lunchLoading[key];
      return monthMeals(key)
        .then((record) => {
          /* 새로 받았으면 화면이 스스로 다시 그려진다 */
          if (record && S.app && S.app.refresh) S.app.refresh();
          return record;
        })
        .catch(() => null);
    },

    monthMeals,

    /** 하루 급식 */
    async meal(ymd) {
      const key = { ymd: compact(ymd) };
      const cached = readCache("meal", key);
      if (cached) return cached;
      const rows = await request("mealServiceDietInfo", { MLSV_YMD: key.ymd });
      const meal = mealFromRows(expand(key.ymd), rows);
      writeCache("meal", key, meal);
      return meal;
    },

    /** 기간 급식 (월~금) — 하루씩 조회해 합친다(기간 조회는 서버에서 무시되는 경우가 있다) */
    async meals(fromYmd, toYmd) {
      const key = { from: compact(fromYmd), to: compact(toYmd) };
      const cached = readCache("meal", key);
      if (cached) return cached;
      const out = [];
      const start = new Date(String(fromYmd).slice(0, 10) + "T00:00:00");
      const end = new Date(String(toYmd).slice(0, 10) + "T00:00:00");
      for (let d = start; d <= end; d = new Date(d.getTime() + 86400000)) {
        const ymd = ymdOf(d);
        try {
          const one = await api.meal(ymd);
          if ((one.breakfast || []).length || (one.lunch || []).length || (one.dinner || []).length) out.push(one);
        } catch (e) {
          /* 급식이 없는 날(주말·방학)은 건너뛴다 */
        }
      }
      writeCache("meal", key, out);
      return out;
    },

    /** 학사일정 (기간) — 달 단위로 나눠 받아 100건 제한에 잘리지 않게 한다 */
    async schedule(fromYmd, toYmd) {
      const key = { from: compact(fromYmd), to: compact(toYmd) };
      const cached = readCache("schedule", key);
      if (cached) return cached;
      const from = new Date(String(fromYmd).slice(0, 10) + "T00:00:00");
      const to = new Date(String(toYmd).slice(0, 10) + "T00:00:00");
      /* 주 단위로 나눠 받는다 — 한 번에 5건까지만 오기 때문에 달 단위로
         받으면 그 달의 앞 5건만 남는다(예: 12월이면 기말고사까지만). */
      let cursor = mondayOf(from);
      const rows = [];
      while (cursor <= to) {
        const weekEnd = new Date(cursor.getTime() + 6 * 86400000);
        const a = cursor < from ? from : cursor;
        const b = weekEnd > to ? to : weekEnd;
        rows.push(...(await scheduleRows(a, b)));
        cursor = new Date(cursor.getTime() + 7 * 86400000);
      }
      const out = groupSchedule(rows);
      writeCache("schedule", key, out);
      return out;
    },

    /** 학급 시간표 (한 주 · 월~금)
        NEIS는 인증키 없이 한 번에 5행까지만 돌려주기 때문에, 한 주를 통째로
        부르면 월요일(또는 월·화)만 받는다. 그래서 하루씩 나눠 부르고 합친다. */
    async timetable(weekStartYmd, grade, cls) {
      const start = new Date(weekStartYmd + "T00:00:00");
      const key = { from: compact(ymdOf(start)), grade: Number(grade), cls: Number(cls) };
      const cached = readCache("timetable", key);
      if (cached) return Array.isArray(cached) ? { days: cached, capped: false } : cached;
      const daysOfWeek = Array.from({ length: 5 }, (_, i) => new Date(start.getTime() + i * 86400000));
      const rows = [];
      let capped = false;
      for (const d of daysOfWeek) {
        const ymd = compact(ymdOf(d));
        try {
          const part = await request("hisTimetable", {
            TI_FROM_YMD: ymd,
            TI_TO_YMD: ymd,
            GRADE: String(grade),
            CLASS_NM: String(cls),
          });
          /* 인증키 없이 부르면 NEIS가 한 번에 5행까지만 준다 — 5행이 꽉 차면
             그날 시간표가 잘렸을 수 있다는 표시(화면에서 한 줄로 알려 준다). */
          if (part.length >= 5) capped = true;
          rows.push(...part);
        } catch (e) {
          /* 그날만 실패해도 나머지 날은 보여 준다 */
        }
      }
      const days = timetableDays(rows);
      if (days.length) writeCache("timetable", key, { days, capped });
      return { days, capped };
    },
  };

  /* ── 앱 상태에 반영 ───────────────────────────────────── */
  function store() {
    return S.store;
  }

  function mondayOf(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  }

  /** 이번 주(월~금) 급식을 state.meals 에 채운다 */
  async function syncMeals({ force = false, silent = false } = {}) {
    const st = store();
    const monday = mondayOf(new Date());
    const friday = new Date(monday.getTime() + 4 * 86400000);
    try {
      const list = await api.meals(ymdOf(monday), ymdOf(friday));
      if (!list.length) {
        if (!silent && S.ui) S.ui.toast("이번 주 급식 정보가 아직 없어요", "warn");
        return [];
      }
      st.state.meals = list;
      st.save();
      api.lastSync = new Date().toISOString();
      api.lastError = null;
      if (force && S.ui) S.ui.toast(list.length > 1 ? `이번 주 급식 ${list.length}일치를 가져왔어요` : "오늘 급식을 가져왔어요");
      if (S.app) S.app.refresh();
      return list;
    } catch (err) {
      api.lastError = err.message || String(err);
      if (force && S.ui) S.ui.toast("급식을 가져오지 못했어요: " + api.lastError, "warn");
      return [];
    }
  }

  /** 학사일정(이번 달 ~ 두 달 뒤)을 state.schoolSchedule 에 채운다 (NEIS 항목만 교체) */
  async function syncSchedule({ months = 3, silent = false } = {}) {
    const st = store();
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = new Date(now.getFullYear(), now.getMonth() + months, 0);
    try {
      const list = await api.schedule(ymdOf(from), ymdOf(to));
      /* 나이스에서 온 일정은 늘 새로 받은 것으로 갈아 끼우고, 직접 넣은 학교 일정만 남긴다. */
      const kept = (st.state.schoolSchedule || []).filter((e) => !String(e.id || "").startsWith("neis-") && e.source !== "neis");
      const merged = [...list, ...kept];
      /* 같은 이름·같은 시작일이 겹쳐 들어온 경우(예전 부분 동기화의 흔적)는 기간이 긴 쪽만 남긴다. */
      const byKey = new Map();
      merged.forEach((e) => {
        const k = `${String(e.title || "").trim()}|${String(e.start || "").slice(0, 10)}`;
        const prev = byKey.get(k);
        if (!prev) { byKey.set(k, e); return; }
        const endOf = (x) => String(x.end || x.start || "").slice(0, 10);
        if (endOf(e) > endOf(prev)) byKey.set(k, e);
      });
      st.state.schoolSchedule = Array.from(byKey.values());
      st.save();
      api.lastSync = new Date().toISOString();
      api.lastError = null;
      if (!silent && S.ui) S.ui.toast(`학사일정 ${list.length}건을 나이스에서 가져왔어요`);
      if (S.app) S.app.refresh();
      return list;
    } catch (err) {
      api.lastError = err.message || String(err);
      if (!silent && S.ui) S.ui.toast("학사일정을 가져오지 못했어요: " + api.lastError, "warn");
      return [];
    }
  }

  /** 선택한 학년·반의 이번 주 시간표를 state.timetable 에 채운다 */
  async function syncTimetable(grade, cls, { silent = false } = {}) {
    const st = store();
    const g = Number(grade) || 2;
    const c = Number(cls) || 3;
    try {
      const { days, capped } = await api.timetable(ymdOf(mondayOf(new Date())), g, c);
      st.state.timetable = { className: `${g}학년 ${c}반`, days, capped: !!capped };
      /* 어느 학급을 언제 확인했는지 — 자료가 비어 있거나 실패했을 때
         화면이 “불러오는 중”에 머물지 않고 “아직 없어요/못 가져왔어요”로 끝낼 수 있게 한다. */
      st.state.ttSync = { className: `${g}학년 ${c}반`, at: new Date().toISOString(), error: null };
      if (!silent && S.ui) {
        S.ui.toast(days.length ? `${g}학년 ${c}반 시간표를 나이스에서 가져왔어요` : "이번 주 시간표가 아직 없어요", days.length ? "ok" : "warn");
      }
      api.lastError = null;
      if (S.app) S.app.refresh();
      return days;
    } catch (err) {
      api.lastError = err.message || String(err);
      /* 실패도 기록해 둔다 — 화면이 계속 “불러오는 중”에 머물지 않게(기존 자료는 그대로 둔다). */
      st.state.ttSync = { className: `${g}학년 ${c}반`, at: new Date().toISOString(), error: api.lastError };
      if (!silent && S.ui) S.ui.toast("시간표를 가져오지 못했어요: " + api.lastError, "warn");
      return [];
    }
  }

  /** 부팅 시: 캐시된 급식·학사일정을 먼저 보여 주고, 없으면 조용히 새로 받는다 */
  async function boot() {
    const st = store();
    try {
      const monday = mondayOf(new Date());
      const cachedMeals = readCache("meal", { from: compact(ymdOf(monday)), to: compact(ymdOf(new Date(monday.getTime() + 4 * 86400000))) });
      if (cachedMeals && cachedMeals.length && !(st.state.meals || []).length) st.state.meals = cachedMeals;
      /* 학사일정도 이 기기에 받아 둔 것이 있으면 먼저 보여 준다.
         (로그아웃해도 첫 화면의 「다가오는 일정」이 비지 않게) */
      const now = new Date();
      const schedFrom = ymdOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      const schedTo = ymdOf(new Date(now.getFullYear(), now.getMonth() + 3, 0));
      const cachedSchedule = readCache("schedule", { from: compact(schedFrom), to: compact(schedTo) });
      if (cachedSchedule && cachedSchedule.length && !(st.state.schoolSchedule || []).length) {
        st.state.schoolSchedule = cachedSchedule;
      }
    } catch (e) { /* 무시 */ }
    api.ready = true;
    if (!(st.state.meals || []).length) syncMeals({ silent: true });
    /* 학사일정은 매번 조용히 한 번 맞춘다 — 12시간 캐시가 남아 있으면 요청 없이
       저장된 목록을 다시 정리(중복·부분 동기화 제거)하고, 오래됐을 때만 새로 받는다. */
    syncSchedule({ silent: true });
    /* 급식선도는 "급식 있는 날"만 서므로 이번 달·다음 달 급식을 미리 받아 둔다 */
    const thisMonth = new Date();
    api.ensureLunchMonth(ymdOf(thisMonth));
    api.ensureLunchMonth(ymdOf(new Date(thisMonth.getFullYear(), thisMonth.getMonth() + 1, 1)));
  }

  S.neis = Object.assign(api, {
    schoolCode: CONFIG.school,
    officeCode: CONFIG.office,
    syncMeals,
    syncSchedule,
    syncTimetable,
    boot,
    groupSchedule,
    mealFromRows,
    timetableDays,
    ymdOf,
    mondayOf,
  });
})();
;
/* ===== js/duty.js ===== */
/* ============================================================
   SGMS v2 — 선도 근무 규칙과 위젯 (2026-12-07)
   · 아침선도: 매주 월요일 07:30~08:55, 선도부장·차장 + 학생부 선생님
   · 급식선도: 12:00~12:25 · 1·2학년 격주(1학년 → 2학년) · A~H조 8개를 2주 단위로 고정
     1주차 월~목 = A·B·C·D, 2주차 월~목 = E·F·G·H (각 조 2명, 서로 겹치지 않음)
     금요일은 8주 주기: A → E → B → F → C → G → D → H (홀수 주 A~D, 짝수 주 E~H)
   · A~H조 편성은 한 번 정하면 바꾸기 전까지 그대로 쓴다. 조원은 날짜별이 아니라
     조 단위로 저장하고(store.dutyRoster), 선도부가 화면에서 저장할 때만 갱신한다.
   조원 이름은 개인정보라 기본값을 비워 두고, 선도부가 화면에서 배정한다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const h = U.html;
  const icon = S.icon;
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];

  function config() {
    /* 불러온 설정을 운영 기준(12:00–12:25 · 1→2학년)으로 먼저 맞춘다. */
    if (S.store && S.store.fixDutyConfig) S.store.fixDutyConfig();
    return S.store.state.seondo.duty;
  }

  function mondayOf(date) {
    const d = U.startOfDay(date);
    return U.addDays(d, -((d.getDay() + 6) % 7));
  }

  function mod(n, m) {
    return ((n % m) + m) % m;
  }

  /* 요일 → 조 (금요일은 주차 순서) — 스토어와 같은 규칙을 쓴다. */
  function teamFor(date) {
    return S.store.dutyTeamForDate(U.ymd(date));
  }

  function rosterOf(team) {
    return team ? S.store.dutyRoster(team).map((id) => S.store.user(id)).filter(Boolean) : [];
  }

  /* ── 그날 급식(중식)이 있는지 ──────────────────────────
     급식선도는 급식이 있는 날에만 선다.
     · NEIS 월간 급식을 먼저 믿는다(neis.hasLunch → true/false).
     · 아직 안 받은 달(로딩 중·먼 달)은 학사일정으로 걸러 낸다 —
       고사·시험·방학·휴업·공휴일·재량휴업일이 있는 날은 급식이 없다고 본다.
     · NEIS 응답이 도착하면 neis.ensureLunchMonth가 화면을 다시 그려 준다. */
  const CLOSED_DAY = /고사|시험|평가|방학|휴업|공휴일|재량|개교기념|성탄|신정|설날|추석|어린이날|현충일|광복절|개천절|한글날|삼일절|석가탄신일|근로자의날/;

  function mealInfo(dateYmd) {
    const ymd = String(dateYmd || "").slice(0, 10);
    const d = new Date(ymd + "T00:00:00");
    const dow = d.getDay();
    if (dow === 0 || dow === 6) return { lunch: false, known: true, note: "주말" };
    const neis = S.neis;
    if (neis && neis.ensureLunchMonth) neis.ensureLunchMonth(ymd);
    const known = neis && neis.hasLunch ? neis.hasLunch(ymd) : null;
    const events = S.store && S.store.schoolEventsOn ? S.store.schoolEventsOn(ymd) : [];
    const blocking = events.find((e) => CLOSED_DAY.test(String(e.title || "")));
    if (known === true) return { lunch: true, known: true, note: "" };
    /* NEIS가 없음으로 확인된 날도 왜 없는지(기말고사 등)는 학사일정에서 가져온다 */
    if (known === false) return { lunch: false, known: true, note: blocking ? blocking.title : "" };
    if (blocking) return { lunch: false, known: false, note: blocking.title };
    return { lunch: true, known: false, note: "" };
  }

  /* 달력·날짜 창에서 쓰는 당번 — 급식이 없는 날은 serving: false로 돌려준다. */
  function dutyOn(dateKey) {
    const ymd = String(dateKey || "").slice(0, 10);
    const d = new Date(ymd + "T00:00:00");
    const dow = d.getDay();
    if (dow < 1 || dow > 5) return null;
    const meal = mealInfo(ymd);
    if (!meal.lunch) return { team: null, members: [], friday: dow === 5, serving: false, mealNote: meal.note, mealKnown: meal.known };
    const team = teamFor(d);
    if (!team) return null;
    const members = S.store.dutyRoster(team).map((id) => S.store.user(id)).filter(Boolean);
    return { team, members, friday: dow === 5, serving: true, mealNote: "", mealKnown: meal.known };
  }

  /* 다음에 실제로 서는 날 — 급식이 없는 날은 건너뛴다. */
  function nextServing(date = new Date(), max = 21) {
    const base = U.startOfDay(date);
    for (let i = 1; i <= max; i += 1) {
      const d = U.addDays(base, i);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const ymd = U.ymd(d);
      if (!mealInfo(ymd).lunch) continue;
      const team = teamFor(d);
      if (!team) continue;
      return { date: ymd, day: d, pair: team };
    }
    return null;
  }

  /* 한 주의 급식선도 계획 */
  function week(date = new Date()) {
    const c = config();
    const monday = mondayOf(date);
    const anchor = mondayOf(new Date(c.lunch.anchor + "T00:00:00"));
    const weeks = Math.round((monday - anchor) / (7 * U.DAY));
    const cycle = c.lunch.gradeCycle;
    const grade = cycle[mod(weeks, cycle.length)];
    const teams = c.lunch.teams;
    const half = Math.floor(teams.length / 2) || teams.length;
    const cycleWeek = mod(weeks, 2) + 1; /* 1 = 홀수 주, 2 = 짝수 주 */
    const group = cycleWeek === 1 ? teams.slice(0, half) : teams.slice(half);
    const fridayIdx = (((Math.floor(weeks / 2) % half) + half) % half) + (cycleWeek === 1 ? 0 : half);
    const todayYmd = U.ymd(new Date());
    const days = [0, 1, 2, 3, 4].map((i) => {
      const d = U.addDays(monday, i);
      const ymd = U.ymd(d);
      const pair = teamFor(d);
      const ids = pair ? S.store.dutyRoster(pair) : [];
      const meal = mealInfo(ymd);
      return {
        date: ymd,
        day: d,
        dow: d.getDay(),
        label: DOW[d.getDay()],
        pair,
        friday: i === 4,
        isToday: ymd === todayYmd,
        isPast: ymd < todayYmd,
        serving: meal.lunch,
        mealKnown: meal.known,
        mealNote: meal.note,
        members: meal.lunch ? ids.map((id) => S.store.user(id)).filter(Boolean) : [],
      };
    });
    return { monday, weeks, grade, fridayIdx, days, cycle, teams, cycleWeek, group };
  }

  function nextMonday(date = new Date()) {
    const d = U.startOfDay(date);
    const add = (8 - d.getDay()) % 7 || 7;
    return U.addDays(d, d.getDay() === 1 ? 7 : add);
  }

  function todayPlan(date = new Date()) {
    const w = week(date);
    const c = config();
    const d = U.startOfDay(date);
    const cell = w.days.find((x) => x.date === U.ymd(d)) || null;
    const morning = {
      ...c.morning,
      active: d.getDay() === c.morning.weekday,
      leaders: c.morning.leaders.map((id) => S.store.user(id)).filter(Boolean),
    };
    const lunch = {
      ...c.lunch,
      grade: w.grade,
      pair: cell && cell.serving ? cell.pair : null,
      friday: cell ? cell.friday : false,
      members: cell ? cell.members : [],
      off: !cell || !cell.serving,
      weekend: !cell,
      serving: cell ? cell.serving : false,
      mealKnown: cell ? cell.mealKnown : true,
      mealNote: cell ? cell.mealNote : "",
    };
    return { week: w, morning, lunch, nextMonday: nextMonday(d), nextServing: nextServing(d) };
  }

  /* 앞으로 n주 순환 */
  function upcoming(n = 2, from = new Date()) {
    const base = week(from);
    return Array.from({ length: n }, (_, i) => {
      const monday = U.addDays(base.monday, 7 * (i + 1));
      return week(monday);
    });
  }

  function weekLabel(w) {
    const a = new Date(w.monday);
    const b = U.addDays(w.monday, 4);
    return `${a.getMonth() + 1}월 ${a.getDate()}일 – ${b.getMonth() + 1}월 ${b.getDate()}일`;
  }

  function names(ids) {
    return ids.map((id) => S.store.user(id)?.name).filter(Boolean);
  }

  function savedLabel() {
    const at = config().lunch.rostersSavedAt;
    if (!at) return "";
    const d = new Date(at);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} 저장`;
  }

  /* ── 위젯: 이번 주 급식선도 ─────────────────────────── */
  function weekCard(opts = {}) {
    const w = opts.week || week();
    const editable = opts.editable !== false;
    const c = config();
    const offDays = w.days.filter((d) => !d.serving);
    const servingCount = w.days.length - offDays.length;
    const offByNote = {};
    offDays.forEach((d) => {
      const k = d.mealNote || "급식 없음";
      (offByNote[k] = offByNote[k] || []).push(d.label);
    });
    const offText = Object.keys(offByNote).map((k) => `${offByNote[k].join("·")} ${k}`).join(", ");
    return h`
      <section class="card duty-week-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">이번 주 급식선도</h2>
            <div class="section-desc">${weekLabel(w)} · ${w.grade}학년 주 · ${w.cycleWeek}주차 (${w.group.join(" · ")})</div>
          </div>
          <span class="badge badge-info">${c.lunch.start} – ${c.lunch.end}</span>
        </div>
        <div class="card-body">
          <div class="dw-grid">
            ${w.days.map((cell) => h`
              <button class="dw-day ${cell.isToday ? "is-today" : ""} ${cell.friday ? "is-fri" : ""} ${cell.isPast ? "is-past" : ""} ${cell.serving ? "" : "is-off"}"
                data-action="${editable ? "duty-assign" : "duty-day"}" data-arg="${cell.date}"
                ${editable ? "" : "disabled"}
                aria-label="${cell.label}요일 ${cell.serving ? cell.pair || "" : "급식 없음"} ${cell.serving ? cell.members.map((m) => m.name).join(" ") : cell.mealNote}">
                <span class="dw-dow">${cell.label}</span>
                <span class="dw-date">${cell.day.getMonth() + 1}/${cell.day.getDate()}</span>
                <span class="dw-pair ${cell.serving ? "" : "is-off"}">${cell.serving ? cell.pair : "급식 없음"}</span>
                <span class="dw-people">
                  ${!cell.serving
                    ? h`<span class="dw-empty">${cell.mealNote || "—"}</span>`
                    : cell.members.length
                      ? cell.members.map((m) => h`<span class="dw-name">${m.name}</span>`)
                      : h`<span class="dw-empty">미배정</span>`}
                </span>
                ${cell.friday && cell.serving ? h`<span class="dw-flag">8주 순환</span>` : ""}
                ${cell.isToday ? h`<span class="dw-now">오늘</span>` : ""}
              </button>`)}
          </div>
          ${offDays.length ? h`
            <div class="dw-off-note">
              ${icon("info")}
              <span>이 주는 <b>${servingCount}일만 급식</b>이 있어요${offText ? ` · ${offText}` : ""}. 급식이 없는 날은 서지 않고, <b>그 조가 다음 주로 밀리지 않아요</b> — 다음 주는 원래 순서 그대로예요.</span>
            </div>` : ""}
          <div class="dw-rule">
            <span>${icon("users")}이번 주는 <b>${w.grade}학년 주</b> · <b>${w.cycleWeek}주차</b> — 월~목은 <b>${w.days.slice(0, 4).map((d) => d.pair).join(" · ")}</b>가 2명씩 서고, 금요일은 <b>A → E → B → F → C → G → D → H</b> 8주 순서로 돌아가며 맡아요. 학년은 <b>${w.cycle.map((g) => g + "학년").join(" → ")}</b> 순서로 격주이고, 조 편성은 바꿀 때까지 그대로예요.</span>
          </div>
        </div>
        <div class="panel-foot">
          <span class="faint" style="font-size:11px">${editable ? "요일을 누르면 그 조의 조원을 바꿀 수 있어요." : "조원은 선도부가 정합니다."}</span>
          <span class="grow"></span>
          <a class="sec-link" href="#/dept/seondo/duty">선도부 근무표 ${icon("arrowRight")}</a>
        </div>
      </section>`;
  }

  /* ── 위젯: A~H조 편성 (2주 단위 고정) ───────────────── */
  function rostersCard(opts = {}) {
    const c = config();
    const editable = opts.editable !== false;
    const w = opts.week || week();
    const half = Math.floor(c.lunch.teams.length / 2);
    const groups = [
      { key: 1, label: "1주차", teams: c.lunch.teams.slice(0, half) },
      { key: 2, label: "2주차", teams: c.lunch.teams.slice(half) },
    ];
    const todayTeam = w.days.find((d) => d.isToday && d.serving && d.pair)?.pair;
    return h`
      <section class="card duty-roster-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">A~H조 편성</h2>
            <div class="section-desc">2주 단위 고정 — 한 번 정하면 바꾸기 전까지 모든 주에 그대로 씁니다.</div>
          </div>
          <span class="badge badge-neutral">고정 편성</span>
        </div>
        <div class="card-body">
          ${groups.map((g) => h`
            <div class="dt-group ${w.cycleWeek === g.key ? "is-now" : ""}">
              <div class="dt-group-head">
                <span class="dt-group-title">${g.label} · ${g.key === 1 ? "홀수 주" : "짝수 주"} 월~목</span>
                ${w.cycleWeek === g.key ? h`<span class="badge badge-info">이번 주</span>` : ""}
              </div>
              <div class="dt-grid">
                ${g.teams.map((team, i) => {
                  const members = rosterOf(team);
                  return h`
                    <div class="dt-team ${todayTeam === team ? "is-today" : ""}">
                      <div class="dt-head">
                        <span class="dt-name">${team}</span>
                        <span class="dt-day">${DOW[i + 1]}요일</span>
                      </div>
                      <div class="dt-members">
                        ${members.length
                          ? members.map((m) => h`<span class="dt-chip">${UI.avatar(m, "avatar-xs")}${m.name}</span>`)
                          : h`<span class="dt-empty">미배정</span>`}
                      </div>
                      ${editable
                        ? h`<button class="btn btn-secondary btn-sm dt-edit" data-action="duty-edit-team" data-arg="${team}">${icon("edit")} 조원 수정</button>`
                        : ""}
                    </div>`;
                })}
              </div>
            </div>`)}
          <div class="dt-fri">
            <div class="dt-fri-head">
              <span class="dt-fri-title">${icon("refresh")} 금요일 8주 순환</span>
              <span class="dt-now">이번 주 <b>${w.days[4].serving ? w.days[4].pair : "급식 없음"}</b></span>
            </div>
            <div class="dt-fri-track">
              ${c.lunch.teams.map((_, i) => {
                const cycle = [0, 4, 1, 5, 2, 6, 3, 7][i] ?? i;
                const team = c.lunch.teams[cycle];
                return h`<span class="dt-fri-step ${w.days[4].pair === team ? "is-now" : ""}"><em>${i + 1}주</em>${team}</span>`;
              })}
            </div>
          </div>
          <div class="helper mt-8">${savedLabel() || "아직 저장된 조원이 없어요. 조원 수정으로 조마다 2명씩 정해 주세요."}</div>
        </div>
      </section>`;
  }

  /* ── 위젯: 아침선도 (매주 월요일) ──────────────────── */
  function morningCard(opts = {}) {
    const plan = opts.todayPlan || todayPlan();
    const m = plan.morning;
    const when = m.active
      ? `오늘 ${m.start} – ${m.end}`
      : `${U.dateLabel(plan.nextMonday)} (월) ${m.start} – ${m.end}`;
    return h`
      <section class="card duty-morning-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">아침선도</h2>
            <div class="section-desc">매주 월요일 · ${m.start} – ${m.end}</div>
          </div>
          <span class="badge ${m.active ? "badge-warn" : "badge-neutral"}">${m.active ? "오늘" : "다음 월요일"}</span>
        </div>
        <div class="card-body">
          <div class="dm-when">${icon("sun")}${when} · ${m.place}</div>
          <div class="dm-people">
            ${UI.avatarStack(m.leaders, 2, "avatar-sm")}
            <span class="dm-names">${m.leaders.map((u, i) => h`${i ? " · " : ""}<b>${u.name}</b>`)}</span>
            <span class="dm-with">+ ${m.teacher}</span>
          </div>
          <div class="dm-note">${m.note}</div>
        </div>
        <div class="panel-foot">
          <span class="faint" style="font-size:11px">학번과 사유로 기록을 남깁니다.</span>
          <span class="grow"></span>
          <a class="sec-link" href="#/dept/seondo/morning">아침선도 기록 ${icon("arrowRight")}</a>
        </div>
      </section>`;
  }

  /* ── 위젯: 오늘의 선도 (학생회 홈 요약) ─────────────── */
  function todayCard() {
    const plan = todayPlan();
    const l = plan.lunch;
    const m = plan.morning;
    const today = new Date();
    const next = plan.nextServing;
    const nextLabel = next
      ? `${Number(next.date.slice(5, 7))}/${Number(next.date.slice(8, 10))}(${DOW[next.day.getDay()]}) ${next.pair}`
      : "다음 수업일";
    return h`
      <section class="card duty-today-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">오늘의 선도</h2>
            <div class="section-desc">${U.dateFull(today)} · ${plan.week.grade}학년 주</div>
          </div>
          <span class="badge badge-info">선도부</span>
        </div>
        <div class="card-body duty-rows">
          <div class="duty-row ${m.active ? "is-now" : ""}">
            <span class="dr-ic sun">${icon("sun")}</span>
            <span class="dr-body">
              <span class="dr-t">아침선도 ${m.active ? "· 오늘" : `· ${U.dateLabel(plan.nextMonday)} 월요일`}</span>
              <span class="dr-m">${m.start} – ${m.end} · ${m.place}</span>
            </span>
            <span class="dr-who">${m.leaders.map((u) => u.name).join(" · ")}<em>+ ${m.teacher}</em></span>
          </div>
          <div class="duty-row ${!l.off ? "is-now" : "is-off"}">
            <span class="dr-ic meal">${icon("meal")}</span>
            <span class="dr-body">
              <span class="dr-t">급식선도 ${l.pair ? "· " + l.pair : l.serving ? "" : "· 급식 없음"}</span>
              <span class="dr-m">${l.serving ? `${l.start} – ${l.end} · ${l.place}` : `${l.mealNote ? l.mealNote + " · " : l.weekend ? "주말 · " : ""}오늘은 급식선도가 없어요`}</span>
            </span>
            <span class="dr-who">${l.serving
              ? (l.members.length ? names(l.members.map((u) => u.id)).join(" · ") : l.grade + "학년 · 2명") + (l.friday ? "<em>금요일 순환</em>" : "")
              : `다음 ${nextLabel}`}</span>
          </div>
        </div>
        <div class="duty-next">
          ${icon("refresh")}
          <span>다음 주 <b>${upcoming(1)[0].grade}학년 주</b> · 금요일은 <b>${config().lunch.teams[upcoming(1)[0].fridayIdx]}</b> 차례 · 급식 없는 날은 다음 주로 밀리지 않아요</span>
        </div>
      </section>`;
  }

  S.duty = {
    week,
    weekLabel,
    todayPlan,
    upcoming,
    nextMonday,
    nextServing,
    mealInfo,
    dutyOn,
    hasLunch: (ymd) => mealInfo(ymd).lunch,
    names,
    teamFor,
    rosterOf,
    widgets: { weekCard, rostersCard, morningCard, todayCard },
  };
})();
;
/* ===== js/metrics.js ===== */
/* ============================================================
   SGMS v2 — 화면 공용 지표 계산
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const store = S.store;

  S.metrics = {
    dept(deptId) {
      const st = store.state;
      if (deptId === "seondo") {
        /* 근무 완료는 기록으로 판단하기 어려워, A~H조 고정 편성이 채워진 정도를 보여 준다. */
        const lunch = store.dutyLunch();
        const teams = lunch.teams || [];
        const filled = teams.filter((t) => store.dutyRoster(t).length >= (lunch.perDay || 2)).length;
        const records = st.seondo.records.filter((r) => r.date === U.ymd(new Date())).length;
        return { pct: U.pct(filled, teams.length || 4), label: `조 편성 ${filled}/${teams.length || 4}` };
      }
      if (deptId === "rights") {
        const all = st.rights.asks;
        const done = all.filter((a) => a.status === "done").length;
        return { pct: U.pct(done, all.length), label: `답변 ${done}/${all.length}건` };
      }
      if (deptId === "promo") {
        const all = st.promo.posts;
        const done = all.filter((p) => p.status === "published").length;
        return { pct: U.pct(done, all.length), label: `게시 ${done}/${all.length}건` };
      }
      if (deptId === "budget") {
        const spent = store.budgetSpent();
        return { pct: U.pct(spent, st.budget.total), label: `집행 ${U.won(spent)}원` };
      }
      if (deptId === "arts") {
        const all = st.arts.posters;
        const done = all.filter((p) => p.status === "final").length;
        return { pct: U.pct(done, all.length), label: `최종 ${done}/${all.length}건` };
      }
      if (deptId === "planning") {
        const all = st.planning.proposals;
        const done = all.filter((p) => p.status === "approved").length;
        return { pct: U.pct(done, all.length), label: `승인 ${done}/${all.length}건` };
      }
      if (deptId === "sports") {
        const sports = st.sports.sportsList.length;
        return { pct: 64, label: `종목 ${sports}개 확정` };
      }
      return { pct: 0, label: "" };
    },

    pendingCount() {
      return store.pendingUsers().length;
    },
    openAsks() {
      return store.state.rights.asks.filter((a) => a.status !== "done").length;
    },
    proposalsToReview() {
      return store.state.planning.proposals.filter((p) => p.status === "submitted").length;
    },
    weekEvents() {
      const start = U.startOfDay(new Date());
      const end = U.addDays(start, 7);
      return store.state.schoolSchedule.filter((e) => {
        const s = new Date(e.start);
        return s >= start && s < end;
      });
    },
    nextEvent() {
      return [...store.state.schoolSchedule]
        .filter((e) => new Date(e.end) >= U.startOfDay(new Date()))
        .sort((a, b) => new Date(a.start) - new Date(b.start))[0];
    },
    budgetRate() {
      return U.pct(store.budgetSpent(), store.state.budget.total);
    },
  };
})();
;
/* ===== js/push.js ===== */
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
     · 제출 · 가입 신청 → 승인 담당자(선생님 · 회장단 · 부장단)
     · 승인 / 수정 요청(반려) → 그 문서를 쓴 사람(없으면 해당 부서원)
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
     학생회는 승인 콘솔(#/admin/approvals)로 열리게 나눠 보낸다. */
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
    notifyStudentById,
    notifyUserIds,
    notifyApprovers,
    notifyTeachers,
    notifyUmbrellaOverdue,
    sendUmbrellaReminders,
    autoUmbrellaReminders,
    umbrellaReminderTargets,
    umbrellaStageMessage,
    umbrellaResult() { return lastUmbrellaResult; },
    appUrl,
  };
})();
;
/* ===== js/router.js ===== */
/* ============================================================
   SGMS v2 — router (hash based)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  function parse(hash) {
    const raw = String(hash || location.hash || "").replace(/^#\/?/, "");
    const [path] = raw.split("?");
    const seg = path.split("/").filter(Boolean).map(decodeURIComponent);
    return {
      seg,
      name: seg[0] || "home",
      param: seg[1] || "",
      tab: seg[2] || "",
      raw,
    };
  }

  S.router = {
    parse,
    current() {
      return parse();
    },
    go(path, { replace = false } = {}) {
      const target = "#/" + String(path).replace(/^#?\/?/, "");
      if (replace) {
        history.replaceState(null, "", target);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      } else if (location.hash === target) {
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      } else {
        location.hash = target;
      }
    },
    href(path) {
      return "#/" + String(path).replace(/^#?\/?/, "");
    },
    onChange(fn) {
      window.addEventListener("hashchange", () => fn(parse()));
    },
  };

  S.route = S.router;
})();
;
/* ===== js/shell.js ===== */
/* ============================================================
   SGMS v2 — app shell (두 공간: 학생 / 학생회)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const h = U.html;
  const icon = S.icon;
  const store = S.store;

  const STUDENT_NAV = [
    { id: "home", label: "홈", icon: "home", href: "#/home" },
    { id: "meals", label: "오늘의 급식", icon: "meal", href: "#/meals" },
    { id: "timetable", label: "내 시간표", icon: "grid", href: "#/timetable" },
    { id: "calendar", label: "학사일정 · D-Day", icon: "calendar", href: "#/calendar" },
    { id: "umbrella", label: "우산 대여", icon: "umbrella", href: "#/umbrella" },
    { id: "ask", label: "인권 Ask", icon: "heart", href: "#/ask" },
    { id: "community", label: "커뮤니티", icon: "chat", href: "#/community" },
    { id: "my-record", label: "내 벌점", icon: "file", href: "#/my-record" },
    { id: "notices", label: "공지사항", icon: "megaphone", href: "#/notices" },
    { id: "school-news", label: "가정통신문 · 수상", icon: "school", href: "#/school-news" },
  ];

  const COUNCIL_ROUTES = ["council", "messages", "archive", "dept", "admin", "teacher"];
  const TEACHER_ROUTES = ["teacher-home", "teacher-morning", "teacher-lunch", "teacher", "admin", "dept", "council"];
  /* 선생님은 어느 화면을 열어도 선생님 메뉴를 본다(학생·학생회 메뉴와 따로). */
  const mode = () => {
    if (store.isTeacher()) return "teacher";
    return COUNCIL_ROUTES.includes(S.router.current().name) ? "council" : "student";
  };

  /* 선생님 전용 메뉴 — 선생님 홈 · 승인/결재 · 아침선도 벌점 · 급식선도 · 메시지 */
  const TEACHER_NAV = [
    { id: "teacher-home", label: "선생님 홈", icon: "home", href: "#/teacher-home" },
    { id: "teacher", label: "승인 · 결재", icon: "checkCircle", href: "#/teacher" },
    { id: "teacher-morning", label: "아침선도 벌점", icon: "sun", href: "#/teacher-morning" },
    { id: "teacher-lunch", label: "급식선도", icon: "meal", href: "#/teacher-lunch" },
    { id: "messages", label: "메시지", icon: "chat", href: "#/messages/general" },
  ];

  /* ── 상단 머리 ─────────────────────────────────────────
     두 홈(학생 홈 · 학생회 홈)만 브랜드 상단 바를 쓰고,
     거기서 한 단계 더 들어가는 화면은 모두 “← 뒤로가기 + 페이지 제목”
     한 줄 서브 헤더로 통일합니다. 하단 탭에 있는 화면이어도 같습니다. */
  const SUB_TITLES = {
    notices: "공지사항", "school-news": "가정통신문 · 수상 소식", umbrella: "우산 대여", ask: "인권 Ask",
    community: "커뮤니티", "my-record": "내 벌점", archive: "아카이브", teacher: "결재함",
    guide: "서울미술고등학교+ 안내", dept: "부서", admin: "관리자", council: "학생회", messages: "메시지",
    meals: "오늘의 급식", "teacher-home": "선생님 홈", "teacher-morning": "아침선도 벌점", "teacher-lunch": "급식선도",
  };
  const ADMIN_TITLES = { approvals: "가입 · 인증 승인", members: "구성원 관리", years: "학년도 · 명렬표", roster: "명렬표" };

  function isTabScreen(route) {
    const r = route || S.router.parse();
    /* 홈 세 곳만 브랜드 상단 바 — 학생 홈 · 학생회 홈 · 선생님 홈. */
    if (r.name === "home") return true;
    if (r.name === "teacher-home") return true;
    if (r.name === "council" && !r.param) return true;
    return false;
  }

  /* 문서 작성 화면 — 왼쪽 편집기 / 오른쪽 미리보기를 쓰는 화면.
     아이패드·데스크톱에서도 사이드바를 접고 화면 폭을 문서에 다 내준다.
     (기획안 작성·편집 · 예산안 편집 · 체육대회 보고서 편집) */
  function isDocFocus(route) {
    const r = route || S.router.parse();
    if (r.name !== "dept") return false;
    const tab = r.tab || "";
    if (r.param === "planning") return tab === "write" || /^pl/.test(tab);
    if (r.param === "budget") return /^or/.test(tab);
    if (r.param === "sports") return /^sr/.test(tab);
    return false;
  }

  function routeTitle(route) {
    const r = route || S.router.parse();    if (r.name === "admin") return ADMIN_TITLES[r.param] || "관리자";
    if (r.name === "council" && r.param === "schedule") return "학생회 일정";
    if (r.name === "council" && r.param === "lunch") return "급식선도";
    if (r.name === "dept" && r.param) return store.dept(r.param)?.name || "부서";
    return SUB_TITLES[r.name] || "서울미술고등학교+";
  }

  function parentPath(route) {
    const r = route || S.router.parse();
    if (TEACHER_ROUTES.includes(r.name) && store.isTeacher()) {
      if (r.name === "teacher-home") return "teacher-home";
      if (r.name === "dept") return r.tab ? `dept/${r.param}` : "teacher-home";
      return "teacher-home";
    }
    if (r.name === "dept") {
      if (!r.param) return mode() === "council" ? "council" : "home";
      /* 문서 한 건·작성 화면의 한 단계 위는 그 목록 화면 */
      if (r.tab && (r.param === "planning" || r.param === "budget" || r.param === "sports")) {
        const listTab = { planning: "list", budget: "workspace", sports: "report" }[r.param];
        if (r.tab !== listTab && (/^(pl|or|sr)/.test(r.tab) || r.tab === "write")) return `dept/${r.param}/${listTab}`;
      }
      return r.tab ? `dept/${r.param}` : (mode() === "council" ? "council" : "home");
    }
    if (r.name === "community" && r.param) return "community";
    if (r.name === "admin") return "council";
    if (r.name === "council" && r.param) return "council";
    return mode() === "council" ? "council" : "home";
  }

  function navItem(item) {
    const active = S.shell.active === item.id;
    return h`
      <a class="nav-item ${active ? "is-active" : ""}" href="${item.href}" aria-current="${active ? "page" : "false"}">
        ${icon(item.icon)}<span class="nav-label">${item.label}</span>
        ${item.count ? h`<span class="nav-count ${item.accent ? "accent" : ""}">${item.count}</span>` : ""}
      </a>`;
  }

  function deptNavItem(d) {
    const route = S.router.current();
    const active = route.name === "dept" && route.param === d.id;
    const locked = !store.canViewAll() && store.me()?.deptId !== d.id;
    return h`
      <a class="nav-item dept-item ${active ? "is-active" : ""}" href="#/dept/${d.id}" data-dept="${d.id}">
        <span class="dept-dot" style="--dc:${d.color}"></span>
        <span class="nav-label">${d.name}</span>
        ${locked ? h`<span class="nav-lock" style="color:var(--gray-40);display:flex">${U.raw(icon("lock"))}</span>` : ""}
      </a>`;
  }

  function brandBlock() {
    const m = mode();
    const council = m === "council";
    const teacher = m === "teacher";
    const home = teacher ? "#/teacher-home" : council ? "#/council" : "#/home";
    return h`
      <a class="brand" href="${home}" aria-label="${teacher ? "선생님 홈" : council ? "학생회 워크스페이스 홈" : "서울미술고등학교+ 홈"}">
        <span class="brand-mark">${UI.emblem()}</span>
        <span class="brand-text">
          <span class="brand-name">서울미술고등학교+</span>
          <span class="brand-sub">${teacher ? "선생님" : council ? "학생회 워크스페이스" : "학생 앱"} <span class="badge badge-info" style="height:16px;padding:0 5px;font-size:9.5px">v2</span></span>
        </span>
      </a>`;
  }

  function modeSwitch() {
    const council = store.isCouncilMember();
    /* 선생님은 학생·학생회 공간을 오가지 않는다 — 전용 메뉴만. */
    if (store.isTeacher()) return "";
    /* 학생회 스위처는 승인된 학생회 임원에게만 보인다. 게스트·일반 학생의 학생 앱에는 학생회 UI를 두지 않는다. */
    if (!council) return "";
    const m = mode();
    return h`
      <div class="mode-switch" role="tablist" aria-label="공간 전환">
        <a class="${m === "student" ? "is-active" : ""}" href="#/home" role="tab">${icon("home")} 학생</a>
        <a class="${m === "council" ? "is-active" : ""}" href="#/council" role="tab">
          ${icon("layers")} 학생회
        </a>
      </div>`;
  }

  function sidebarUser() {
    const me = store.me();
    if (!me) {
      return h`
        <div class="sidebar-user">
          <a class="user-btn" href="#/login" aria-label="로그인">
            <span class="avatar" style="background:var(--surface-3);color:var(--gray-70)">${icon("user")}</span>
            <span class="user-meta"><span class="user-name">게스트</span><span class="user-role">로그인하고 내 기록까지 보기</span></span>
          </a>
        </div>`;
    }
    const dept = store.deptOf(me);
    const pending = me.status === "pending";
    return h`
      <div class="sidebar-user">
        ${pending ? h`<a class="side-pending" href="#/pending"><span class="badge badge-warn">인증 심사 중</span><span>승인 후 학생회가 열려요</span></a>` : ""}
        <button type="button" class="user-btn" data-action="account-menu" aria-haspopup="menu" aria-expanded="false">
          ${UI.avatar(me)}
          <span class="user-meta">
            <span class="user-name">${me.name} ${me.verified && !pending ? U.raw('<span class="verified-mark" title="재학생 인증">✓</span>') : ""}</span>
            <span class="user-role">${pending ? "재학생 인증 심사 중" : store.roleDisplay(me)}${dept && !pending ? " · " + dept.name : ""}</span>
          </span>
          ${icon("chevronUp")}
        </button>
      </div>`;
  }

  function studentSidebar() {
    const me = store.me();
    const council = store.isCouncilMember();
    return h`
      <div class="nav-section">
        <div class="nav-section-label">학생 서비스</div>
        ${STUDENT_NAV.map(navItem)}
      </div>
      <div class="nav-section">
        ${council ? h`
          <div class="side-council-card">
            <div class="kicker">STUDENT COUNCIL</div>
            <div class="scc-title">학생회 워크스페이스</div>
            <p>부서 운영과 승인 콘솔은 학생회 모드에서만 열립니다.</p>
            <a class="btn btn-secondary btn-sm btn-block mt-8" href="#/council">${icon("layers")} 학생회 모드로 전환</a>
          </div>` : me?.status === "pending" ? h`
          <div class="side-council-card">
            <div class="kicker">STUDENT COUNCIL</div>
            <div class="scc-title">인증 심사 중이에요</div>
            <p>승인되면 계정이 확인되고, 학생회 소속이면 워크스페이스도 함께 열립니다.</p>
            <a class="btn btn-secondary btn-sm btn-block mt-8" href="#/pending">심사 상태 보기</a>
          </div>` : ""}
      </div>`;
  }

  function councilSidebar() {
    const route = S.router.current();
    /* 배지는 관리자 콘솔 「승인 대기」 탭과 같은 수 — 재신청 건도 포함한다. */
    const pending = store.reviewQueueCount();
    const unread = store.totalUnread();
    return h`
      <div class="nav-section">
        <div class="nav-section-label">워크스페이스</div>
        <a class="nav-item ${route.name === "council" ? "is-active" : ""}" href="#/council">${icon("layers")}<span class="nav-label">학생회 홈</span></a>
        <a class="nav-item ${route.name === "messages" ? "is-active" : ""}" href="#/messages/general">${icon("chat")}<span class="nav-label">메시지</span>${unread ? h`<span class="nav-count accent">${unread}</span>` : ""}</a>
        <a class="nav-item ${route.name === "archive" ? "is-active" : ""}" href="#/archive">${icon("archive")}<span class="nav-label">아카이브</span></a>
      </div>
      <div class="nav-section">
        <div class="nav-section-label">${store.canViewAll() ? "부서" : "내 부서"}</div>
        ${(store.canViewAll() ? store.state.departments : [store.dept(store.me()?.deptId)].filter(Boolean)).map(deptNavItem)}
      </div>
      <div class="nav-section">
        <div class="nav-section-label">운영</div>
        ${store.canApprove() ? h`
          <a class="nav-item ${route.name === "admin" && route.param === "approvals" ? "is-active" : ""}" href="#/admin/approvals">
            ${icon("userPlus")}<span class="nav-label">가입 · 인증 승인</span>
            ${pending ? h`<span class="nav-count accent">${pending}</span>` : ""}
          </a>` : ""}
        ${store.canViewAll() ? h`
          <a class="nav-item ${route.name === "admin" && route.param === "members" ? "is-active" : ""}" href="#/admin/members">${icon("users")}<span class="nav-label">구성원 관리</span></a>` : ""}
        ${store.canApprove() ? h`
          <a class="nav-item ${route.name === "admin" && route.param === "years" ? "is-active" : ""}" href="#/admin/years">${icon("refresh")}<span class="nav-label">학년도 · 명렬표</span></a>` : ""}
        <a class="nav-item ${route.name === "teacher" ? "is-active" : ""}" href="#/teacher">${icon("checkCircle")}<span class="nav-label">결재함</span></a>
      </div>
      <div class="nav-section">
        <a class="nav-item back-student" href="#/home">${icon("arrowLeft")}<span class="nav-label">학생 앱으로 돌아가기</span></a>
      </div>`;
  }

  /* 선생님 사이드바 — 선생님 홈 · 승인/결재 · 아침선도 벌점 · 급식선도.
     배지에는 “결재 대기 + 가입 신청”과 “벌점 대상” 수를 바로 보여 준다. */
  function teacherSidebar() {
    const route = S.router.current();
    /* 승인·결재 배지 — 신규 신청 + 재신청(관리자 콘솔 승인 대기 탭과 같은 수) */
    const pendingUsers = store.reviewQueueCount();
    const docWait = (S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount() : { total: 0 }).total;
    const dueRows = store.morningPendingRecords().length;
    const lunchRows = store.lunchList();
    const lunchDue = lunchRows.filter((r) => Math.floor((r.count || 0) / 2) > 0).length;
    const unread = store.totalUnread();
    const isLunch = route.name === "teacher-lunch";
    const item = (id, label, ic, href, count, active) => h`
      <a class="nav-item ${active ? "is-active" : ""}" href="${href}" aria-current="${active ? "page" : "false"}">
        ${icon(ic)}<span class="nav-label">${label}</span>
        ${count ? h`<span class="nav-count accent">${count}</span>` : ""}
      </a>`;
    return h`
      <div class="nav-section">
        <div class="nav-section-label">선생님</div>
        ${item("teacher-home", "선생님 홈", "home", "#/teacher-home", 0, route.name === "teacher-home")}
        ${item("teacher", "승인 · 결재", "checkCircle", "#/teacher", pendingUsers + docWait, route.name === "teacher")}
        ${item("teacher-morning", "아침선도 벌점", "sun", "#/teacher-morning", dueRows, route.name === "teacher-morning")}
        ${item("teacher-lunch", "급식선도", "meal", "#/teacher-lunch", lunchDue, isLunch)}
        ${item("messages", "메시지", "chat", "#/messages/general", unread, route.name === "messages")}
      </div>
      <div class="nav-section">
        <div class="nav-section-label">학생 화면</div>
        <a class="nav-item ${route.name === "admin" && route.param === "approvals" ? "is-active" : ""}" href="#/admin/approvals">${icon("userPlus")}<span class="nav-label">가입 승인</span>${pendingUsers ? h`<span class="nav-count accent">${pendingUsers}</span>` : ""}</a>
        <a class="nav-item ${route.name === "notices" ? "is-active" : ""}" href="#/notices">${icon("megaphone")}<span class="nav-label">공지사항</span></a>
        <a class="nav-item ${route.name === "admin" && route.param === "years" ? "is-active" : ""}" href="#/admin/roster">${icon("users")}<span class="nav-label">명렬표</span></a>
        <a class="nav-item ${route.name === "archive" ? "is-active" : ""}" href="#/archive">${icon("archive")}<span class="nav-label">아카이브</span></a>
      </div>`;
  }

  function sidebar() {
    return h`
      <aside class="sidebar" id="sidebar" aria-label="주 메뉴">
        <div class="sidebar-inner">
          ${brandBlock()}
          ${modeSwitch()}
          <div class="sidebar-scroll">
            ${mode() === "teacher" ? teacherSidebar() : mode() === "council" ? councilSidebar() : studentSidebar()}

          </div>
          ${sidebarUser()}
        </div>
      </aside>`;
  }

  function crumbs() {
    const route = S.router.current();
    const dept = route.name === "dept" ? store.dept(route.param) : null;
    const labels = {
      home: "학생 홈", meals: "오늘의 급식", timetable: "내 시간표", calendar: "학사일정 · D-Day",
      umbrella: "우산 대여", ask: "인권 Ask", community: "커뮤니티", "my-record": "내 벌점", notices: "공지사항",
      council: "학생회 워크스페이스", messages: "메시지", archive: "아카이브", admin: "관리자 콘솔", dept: "부서",
      teacher: "결재함", guide: "서울미술고등학교+ 안내", login: "로그인 · 회원가입", pending: store.me()?.signupRole === "teacher" ? "선생님 가입 승인" : "재학생 인증", welcome: "로그인 · 회원가입",
      "teacher-home": "선생님 홈", "teacher-morning": "아침선도 벌점", "teacher-lunch": "급식선도",
    };
    const isCouncil = mode() === "council";
    const m = mode();
    const root = m === "teacher"
      ? { href: "#/teacher-home", label: "선생님" }
      : isCouncil ? { href: "#/council", label: "학생회" } : { href: "#/home", label: "학생" };
    return h`
      <nav class="crumbs" aria-label="현재 위치">
        <a href="${root.href}">${root.label}</a><span class="sep">/</span>
        <span class="here">${dept ? dept.name : labels[route.name] || "서울미술고등학교+"}</span>
      </nav>`;
  }

  function topbar() {
    const me = store.me();
    const notices = store.unreadNotices();
    const unread = me ? store.totalUnread() : 0;
    /* 학생회 임원은 머리끝 오른쪽 프로필이 공간 전환 토글이 된다.
       학생 홈은 홈 머리끝에 같은 토글이 있으므로 여기서는 겹치지 않게 둔다.
       선생님은 학생·학생회 공간을 오가지 않으므로 전환 알약 없이
       일반 학생과 똑같은 프로필 버튼(아바타)만 둔다. */
    const spacePill = me && store.isCouncilMember() && !store.isTeacher() && S.router.current().name !== "home";
    return h`
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="icon-btn menu-btn" data-action="open-drawer" aria-label="메뉴 열기" style="display:none">
            ${icon("menu")}
          </button>
          <a class="mobile-brand" href="${mode() === "teacher" ? "#/teacher-home" : mode() === "council" ? "#/council" : "#/home"}" aria-label="${mode() === "teacher" ? "선생님 홈" : mode() === "council" ? "학생회 워크스페이스 홈" : "서울미술고등학교+ 홈"}">
            ${UI.emblem()}<span>${mode() === "teacher" ? "선생님" : mode() === "council" ? "학생회" : "서미고+"}</span>
          </a>
          <div class="topbar-crumbs">${crumbs()}</div>
        </div>
        <div class="topbar-right">
          <button type="button" class="topbar-search" data-action="open-search" aria-label="검색">
            ${icon("search")}<span>검색</span>
          </button>
          <button type="button" class="icon-btn bell-btn" data-action="notices-menu" aria-label="알림 ${notices + unread}건" aria-haspopup="menu" aria-expanded="false">
            ${icon("bell")}
            ${notices && unread ? h`<span class="bell-count">${notices + unread > 99 ? "99+" : notices + unread}</span>`
              : notices ? U.raw('<span class="dot"></span>')
              : unread ? h`<span class="bell-count is-quiet">${unread > 99 ? "99+" : unread}</span>` : ""}
          </button>
          <a class="icon-btn" href="#/guide" aria-label="안내">${icon("info")}</a>
          ${spacePill ? UI.profileSwitch(me, mode()) : ""}
          ${me ? h`
            <button type="button" class="topbar-avatar ${spacePill ? "has-switch" : ""}" data-action="account-menu" aria-label="계정 메뉴" aria-haspopup="menu" aria-expanded="false">
              ${UI.avatar(me, "avatar-sm")}
            </button>` : h`
            <a class="btn btn-secondary btn-sm topbar-login" href="#/login">${icon("key")} 로그인</a>`}
        </div>
      </header>`;
  }

  function subbar() {
    return h`
      <header class="subbar" id="subbar">
        <button type="button" class="subbar-back" data-action="nav-back">${icon("chevronLeft")} 뒤로가기</button>
        <h1 class="subbar-title" id="subbarTitle"></h1>
        <div class="subbar-actions" id="subbarActions"></div>
      </header>`;
  }

  function footer() {
    const me = store.me();
    const council = mode() === "council";
    /* 워크스페이스·아카이브는 학생회 공간의 입구다 — 선생님에게는 보여 주지 않는다. */
    const councilUser = store.isCouncilMember() && !store.isTeacher();
    const site = store.schoolSite() || {};
    const depts = store.canViewAll()
      ? store.state.departments
      : [store.dept(me?.deptId)].filter(Boolean);
    return h`
      <footer class="site-footer">
        <div class="footer-grid ${council ? "" : "cols-3"}">
          <div class="footer-brand">
            ${UI.emblem()}
            <div>
              <div class="footer-brand-name">서울미술고등학교 학생회</div>
              <div class="footer-brand-sub">Seoul Art High School · 서울미술고등학교+</div>
              <p class="footer-motto">“아름다움을 창조하는 참사람이 되자”</p>
              <div class="footer-school">
                <span class="fs-addr">${site.address || "[08802] 서울 관악구 남부순환로247길 26 (봉천동, 서울미술고등학교)"}</span>
                <span class="fs-line">
                  <a href="tel:${(site.phone || "02-872-2111").replace(/[^\d]/g, "")}">${icon("phone")}${site.phoneNote || "02-872-2111 ~3"}</a>
                  <button type="button" data-action="school-info">학교 정보</button>
                </span>
              </div>
            </div>
          </div>
          ${council ? h`
          <div class="footer-col">
            <h4>부서</h4>
            <div class="footer-links">${depts.map((d) => h`<a href="#/dept/${d.id}">${d.name}</a>`)}</div>
          </div>` : ""}
          <div class="footer-col">
            <h4>학생 서비스</h4>
            <div class="footer-links">
              <a href="#/meals">오늘의 급식</a><a href="#/timetable">내 시간표</a>
              <a href="#/calendar">학사일정</a><a href="#/umbrella">우산 대여</a>
              <a href="#/ask">인권 Ask</a><a href="#/community">커뮤니티</a>
            </div>
          </div>
          <div class="footer-col">
            <h4>${councilUser ? "학생회 · 안내" : "안내"}</h4>
            <div class="footer-links">
              ${councilUser ? h`<a href="#/council">워크스페이스</a><a href="#/archive">아카이브</a>` : ""}
              <a href="#/guide">서미고+ 안내</a><a href="#/login">로그인 · 가입</a>
              <a href="#/school-news">가정통신문 · 수상</a>
              ${site.url ? h`<a href="${site.url}" target="_blank" rel="noopener">학교 홈페이지</a>` : ""}
            </div>
          </div>
        </div>
        <div class="footer-bottom">
          <div class="copy">
            <span>© 2026 서울미술고등학교 학생회</span>
          </div>
          <div class="footer-credit">Designed &amp; Developed by <b>함석민</b></div>
        </div>
      </footer>`;
  }

  function bottomNav() {
    const m = mode();
    const myDept = store.dept(store.me()?.deptId);
    /* 선생님 탭: 선생님 홈 · 승인/결재 · 아침 벌점 · 급식선도 (학생 메뉴 없음) */
    if (m === "teacher") {
      const dueRows = store.morningPendingRecords().length;
      const pendingUsers = store.reviewQueueCount();
      const docWait = (S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount() : { total: 0 }).total;
      const route = S.router.current();
      const lunchDue = store.lunchList().filter((r) => Math.floor((r.count || 0) / 2) > 0).length;
      const items = [
        { id: "teacher-home", label: "홈", icon: "home", href: "#/teacher-home" },
        { id: "messages", label: "메시지", icon: "chat", href: "#/messages/general", count: store.totalUnread() },
        { id: "teacher", label: "승인·결재", icon: "checkCircle", href: "#/teacher", count: pendingUsers + docWait },
        { id: "teacher-morning", label: "아침 벌점", icon: "sun", href: "#/teacher-morning", count: dueRows },
        { id: "teacher-lunch", label: "급식선도", icon: "meal", href: "#/teacher-lunch", count: lunchDue },
      ];
      const activeId = route.name;
      return h`
        <nav class="bottom-nav" aria-label="하단 메뉴">
          <div class="bottom-nav-inner">
            ${items.map((i) => h`<a class="bnav-item ${activeId === i.id ? "is-active" : ""}" href="${i.href}" aria-current="${activeId === i.id ? "page" : "false"}">
              ${icon(i.icon)}<span>${i.label}</span>${i.count ? h`<span class="bnav-badge">${i.count > 99 ? "99+" : i.count}</span>` : ""}</a>`)}
            <button type="button" class="bnav-item" data-action="open-drawer">
              ${icon("menu")}<span>전체</span>
            </button>
          </div>
        </nav>`;
    }
    /* 학생회 탭: 홈 · 메시지 · 내 부서(가운데) · 승인(권한자만) · 전체.
       아카이브는 전체 메뉴(사이드바·드로어)의 공유 도구로 옮겼다. */
    const councilItems = [
      { id: "council", label: "홈", icon: "layers", href: "#/council" },
      { id: "messages", label: "메시지", icon: "chat", href: "#/messages/general" },
      myDept
        ? { id: myDept.id, label: "내 부서", icon: myDept.icon, href: "#/dept/" + myDept.id }
        : { id: "_hub", label: "내 부서", icon: "building", href: "#/dept" },
    ];
    if (store.canApprove()) {
      councilItems.push({ id: "admin", label: "승인", icon: "userPlus", href: "#/admin/approvals" });
    } else {
      /* 승인 권한이 없는 차장단은 네 번째 자리를 학생회 일정으로 채워 5칸을 맞춘다. */
      councilItems.push({ id: "council-schedule", label: "일정", icon: "calendar", href: "#/council/schedule" });
    }
    const items = m === "council"
      ? councilItems
      : [
          { id: "home", label: "홈", icon: "home", href: "#/home" },
          { id: "meals", label: "급식", icon: "meal", href: "#/meals" },
          { id: "timetable", label: "시간표", icon: "grid", href: "#/timetable" },
          { id: "calendar", label: "일정", icon: "calendar", href: "#/calendar" },
        ];
    /* 학생회 일정 화면에서는 4번째 탭(일정)이 켜지고 홈은 꺼진다. */
    const onSchedule = S.router.current().name === "council" && S.router.current().param === "schedule";
    const activeId = onSchedule && m === "council" ? "council-schedule" : S.shell.active;
    return h`
      <nav class="bottom-nav" aria-label="하단 메뉴">
        <div class="bottom-nav-inner">
          ${items.map((i) => {
            const n = i.id === "messages" ? store.totalUnread() : 0;
            return h`<a class="bnav-item ${activeId === i.id ? "is-active" : ""}" href="${i.href}" aria-current="${activeId === i.id ? "page" : "false"}">
            ${icon(i.icon)}<span>${i.label}</span>${n ? h`<span class="bnav-badge">${n > 99 ? "99+" : n}</span>` : ""}</a>`;
          })}
          <button type="button" class="bnav-item" data-action="open-drawer">
            ${icon("menu")}<span>전체</span>
          </button>
        </div>
      </nav>`;
  }

  /* 계정 메뉴의 “실시간 푸시 알림” 라벨 — 메뉴는 동기로 그리므로
     이 기기에 저장된 구독 기록(localStorage)만 보고 정한다.
     실제 상태는 누르면 열리는 설정 화면에서 다시 확인한다. */
  function pushMenuLabel() {
    let on = false;
    try {
      on = !!localStorage.getItem("sgms.push.sub");
    } catch (e) {
      on = false;
    }
    return on ? "실시간 푸시 알림 · 켜짐" : "실시간 푸시 알림 켜기";
  }

  S.shell = {
    active: "home",
    isTabScreen,
    routeTitle,
    parentPath,
    isDocFocus,

    /* 서브 헤더 한 줄 — 본문 첫 머리(제목·액션)를 서브 헤더로 옮기고
       본문에 남는 중복 제목 줄은 지운다. 화면마다 머리 구조가 달라
       (page-head · app-bar · tool-head · pd-bar) 있는 것만 처리한다. */
    decorateSubbar() {
      const bar = U.byId("subbar");
      const page = U.byId("pageRoot");
      if (!bar || !page) return;
      const titleEl = bar.querySelector(".subbar-title");
      const slot = bar.querySelector(".subbar-actions");
      let title = "";

      const head = page.querySelector(".page-head");
      if (head) {
        const t = head.querySelector(".page-title");
        if (t) title = t.textContent.trim();
        const acts = head.querySelector(".page-head-actions");
        if (acts && slot) slot.appendChild(acts);
        head.remove();
      }

      const appbar = page.querySelector(".app-bar");
      if (appbar) {
        const t = appbar.querySelector(".app-bar-title");
        if (t && !title) title = t.textContent.trim();
        if (slot) appbar.querySelectorAll(".app-bar-action, .pill-btn").forEach((n) => slot.appendChild(n));
        appbar.remove();
      }

      const toolHead = page.querySelector(".tool-head");
      if (toolHead) {
        const back = toolHead.querySelector(".tool-back");
        if (back) back.remove();
        const t = toolHead.querySelector(".tool-title");
        if (t && !title) title = t.textContent.trim();
        const text = toolHead.querySelector(".tool-head-text");
        if (text) text.remove();
        const chips = toolHead.querySelector(".tool-head-tools");
        if (chips && !chips.children.length) chips.remove();
      }

      /* 커뮤니티 글 상세 — 본문 안 “← 뒤로가기” 줄은 서브 헤더와 겹치므로 뺌다 */
      const pdBar = page.querySelector(".pd-bar");
      if (pdBar) {
        const back = pdBar.querySelector(".pd-back");
        if (back) back.remove();
      }

      if (!title) title = routeTitle();
      /* 관리자 콘솔은 탭마다 이름이 다르다 — 페이지 머리보다 탭 이름을 쓴다. */
      const route = S.router.current();
      if (route.name === "admin" && ADMIN_TITLES[route.param]) title = ADMIN_TITLES[route.param];
      if (titleEl) titleEl.textContent = title;
    },

    render(content, opts = {}) {
      S.shell.active = opts.active || "home";
      const app = U.byId("app");
      app.className = "app-shell" + (S.ui.drawerOpen ? " drawer-open" : "") + (isDocFocus(S.router.current()) ? " is-doc-focus" : "");
      const tabScreen = opts.tabScreen !== false;
      /* 같은 화면을 데이터 변화로 다시 그릴 때는 입장 애니메이션을 다시 돌리지 않는다
         (매번 화면이 위로 올라오며 깜박이는 원인) */
      const animate = opts.animate !== false;
      app.innerHTML = h`
        ${sidebar()}
        <div class="main">
          ${tabScreen ? topbar() : subbar()}
          <main class="content" id="mainContent">
            <div class="page ${animate ? "" : "no-anim"}" id="pageRoot">${U.raw(content)}</div>
            ${footer()}
          </main>
        </div>
        ${S.ui.drawerOpen ? h`<button class="scrim" data-action="close-drawer" aria-label="메뉴 닫기"></button>` : ""}
        ${bottomNav()}`;
      if (!tabScreen) S.shell.decorateSubbar();
    },

    noticesMenu(anchor) {
      const list = store.notices();
      const el = UI.menu(anchor, [
        { label: "알림" },
        ...(list.length
          ? list.map((n) => ({
              text: `${n.title} — ${n.body}`,
              action: "notice-open",
              arg: n.id,
              icon: n.icon === "userPlus" ? "userPlus" : n.icon === "doc" ? "doc" : "bell",
            }))
          : [{ text: "새 알림이 없어요", inert: true, icon: "bell" }]),
        ...(list.length ? [{ sep: true }, { text: "모두 읽음 처리", action: "notices-read-all", icon: "checkCircle" }] : []),
      ], { align: "right", width: "340px" });
      el.classList.add("menu-notices");
      return el;
    },

    accountMenu(anchor) {
      const me = store.me();
      const items = me
        ? [
            { label: me.name + " · " + (me.position || store.roleLabel(me.role)) },
            { text: "프로필 보기", action: "profile", icon: "user" },
            { text: store.messageAlerts() ? "앱 안에서 메시지 알림 끄기" : "앱 안에서 메시지 알림 켜기", action: "toggle-message-alerts", icon: "bell" },
            { text: pushMenuLabel(), action: "push-settings", icon: "send" },
            { sep: true },
            { text: "로그아웃", action: "logout", icon: "logout" },
          ]
        : [
            { label: "게스트 · 학생 모드" },
            { text: "로그인 · 회원가입", action: "goto-login", icon: "key" },
            { text: "학생 정보 변경", action: "student-profile", icon: "user" },
          ];
      return UI.menu(anchor, items, { align: "right", width: "240px" });
    },
  };
})();
;
/* ===== js/views/auth.js ===== */
/* ============================================================
   SGMS v2 — 로그인 · 회원가입 신청 · 재학생 인증 · 승인 대기

   · 계정은 학번 + 비밀번호(인앱). Firebase Auth의 이메일/비밀번호 공급업체에
     학번을 내부 이메일({학번}@seoulart.local)로 매핑해 연결한다.
     → 사용자에게는 학번만 보이고, request.auth != null 보안 규칙이 그대로 동작한다.
   · 인증 사진은 카메라 촬영만 받는다(앨범 선택 불가).
     촬영한 사진은 브라우저에서 350KB 이하 JPEG로 줄여 Firestore에 저장한다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.views = S.views || {};

  function authShell(body) {
    return h`
      <div class="auth-page">
        <aside class="auth-brand">
          <div class="auth-brand-top">
            ${UI.emblem()}
            <div>
              <div class="t">서울미술고등학교+</div>
              <div class="s">서울미술고등학교 학생회</div>
            </div>
          </div>
          <div class="auth-brand-main">
            <img class="auth-emblem" src="assets/sahs-emblem.png" alt="서울미술고등학교 교표">
            <h1 class="auth-headline">학교의 모든 순간을,<br><em>한 곳에서.</em></h1>
            <p class="auth-copy">
              급식과 시간표, 학사일정부터 회장단·7개 부서의 행사 운영까지.
              서울미술고등학교 학생회가 만든 통합 앱입니다.
            </p>
            <div class="auth-features">
              <div class="auth-feature"><span class="ic">${icon("meal")}</span><div><b>매일 아침, 오늘의 급식</b>NEIS 급식·학사일정을 자동으로</div></div>
              <div class="auth-feature"><span class="ic">${icon("umbrella")}</span><div><b>비 오는 날 우산 대여</b>로그인한 본인 학번으로 바로</div></div>
              <div class="auth-feature"><span class="ic">${icon("heart")}</span><div><b>인권 Ask · 커뮤니티</b>이름을 숨기고 남기는 우리 목소리</div></div>
            </div>
          </div>
          <div class="auth-brand-foot">
            <span>© 2026 서울미술고등학교 학생회</span>
          </div>
        </aside>
        <main class="auth-panel">
          <div class="auth-box">${body}</div>
        </main>
      </div>`;
  }

  function steps(active, kind) {
    const items = kind === "teacher"
      ? ["가입 신청", "선생님 확인", "승인 완료"]
      : ["가입 신청", "재학생 인증", "승인 완료"];
    return h`
      <div class="auth-steps">
        ${items.map((label, i) => h`
          ${i > 0 ? U.raw('<span class="auth-step-line"></span>') : ""}
          <span class="auth-step ${i === active ? "on" : i < active ? "done" : ""}">
            <span class="n">${i < active ? "✓" : i + 1}</span>${label}
          </span>`)}
      </div>`;
  }

  function tabs(mode) {
    return h`
      <div class="auth-tabs" role="tablist">
        <button class="${mode === "login" ? "is-active" : ""}" data-action="auth-mode" data-arg="login" role="tab">로그인</button>
        <button class="${mode === "signup" ? "is-active" : ""}" data-action="auth-mode" data-arg="signup" role="tab">회원가입 신청</button>
      </div>`;
  }

  /* ============================================================
     진입
     ============================================================ */
  S.views.auth = function () {
    const me = store.me();
    if (me && me.status === "approved") {
      return authShell(h`
        <div class="auth-steps"><span class="auth-step done"><span class="n">✓</span>로그인됨</span></div>
        <h2 class="auth-box-title">이미 로그인되어 있어요</h2>
        <p class="auth-box-sub">현재 계정으로 서울미술고등학교+를 사용할 수 있습니다.</p>
        <div class="signed-card mt-20">
          ${UI.avatar(me, "avatar-lg")}
          <div class="grow">
            <div class="strong">${me.name}</div>
            <div class="faint" style="font-size:11.5px">${me.studentId || ""}${me.studentId ? " · " : ""}${store.roleLabel(me.role)}</div>
            <div class="row gap-6 mt-8">${UI.badge(me.status)}${me.verified ? U.raw('<span class="badge badge-ok">재학생 인증</span>') : ""}${store.deptOf(me) ? UI.deptChip(store.deptOf(me)) : ""}</div>
          </div>
        </div>
        <div class="auth-form-actions">
          <a class="btn btn-secondary" href="#/home">학생 홈</a>
          ${store.isCouncilMember() ? h`<a class="btn" href="#/council">워크스페이스</a>` : ""}
        </div>
        <a class="auth-foot-link" href="#/home">학생 홈으로 돌아가기</a>
      `);
    }
    if (me && me.status === "pending") return S.views.pendingScreen();
    if (me && me.status === "rejected") return S.views.rejectedScreen();

    /* 로그인은 했지만 가입 신청 문서가 아직 없는 경우 → 가입 신청으로 안내 */
    if (S.db && S.db.user && !store.me()) S.ui.authMode = "signup";

    const mode = S.ui.authMode || "login";
    return authShell(mode === "signup" ? signupBody() : loginBody());
  };

  /* ── 로그인 ───────────────────────────────────────────── */
  function loginBody() {
    const isTeacher = S.ui.loginType === "teacher";
    const draft = (S.ui.loginDraft || {})[isTeacher ? "teacher" : "student"] || "";
    /* QR·권한 화면에서 로그인하러 온 경우 — 로그인 뒤 어디로 가는지 미리 알린다. */
    const NEXT_LABEL = { umbrella: "우산 대여", ask: "인권 Ask", community: "커뮤니티", council: "학생회 워크스페이스", date: "" };
    const nextKey = String(S.ui.nextRoute || "").split("/")[0];
    const nextLabel = NEXT_LABEL[nextKey] || "";
    return h`
      ${tabs("login")}
      <h2 class="auth-box-title">다시 만나서 반가워요</h2>
      ${nextLabel ? h`<div class="callout callout-muted mt-8">${icon("logout")}<div>로그인하면 <b>${nextLabel}</b> 화면으로 바로 이동해요.</div></div>` : ""}
      <p class="auth-box-sub">${isTeacher
        ? "선생님 이메일과 비밀번호로 로그인하세요. 결재함·전 부서 열람은 승인 후 바로 열립니다."
        : "학번 5자리와 비밀번호로 로그인하세요. 로그인하지 않아도 급식·시간표·학사일정·공지사항은 볼 수 있어요."}</p>

      <div class="auth-tabs auth-role mt-16" role="tablist" aria-label="로그인 종류">
        <button type="button" class="${isTeacher ? "" : "is-active"}" data-action="login-type" data-arg="student" role="tab" aria-selected="${isTeacher ? "false" : "true"}">재학생</button>
        <button type="button" class="${isTeacher ? "is-active" : ""}" data-action="login-type" data-arg="teacher" role="tab" aria-selected="${isTeacher ? "true" : "false"}">선생님</button>
      </div>

      <form data-form="login" class="mt-4" novalidate autocomplete="on">
        <div class="field">
          <label class="label" for="loginId">${isTeacher ? "이메일" : "학번"}</label>
          <div class="input-wrap">
            <span class="input-icon">${icon("user")}</span>
            ${isTeacher
              ? h`<input class="input" id="loginId" type="email" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="선생님 이메일 (예: teacher@example.com)" value="${draft}">`
              : h`<input class="input" id="loginId" inputmode="numeric" maxlength="5" autocomplete="username" placeholder="학번 5자리 (예: 20328)" value="${draft}">`}
          </div>
        </div>
        <div class="field">
          <label class="label" for="loginPw">비밀번호</label>
          <div class="input-wrap">
            <span class="input-icon">${icon("lock")}</span>
            <input class="input" id="loginPw" type="password" autocomplete="current-password" placeholder="비밀번호">
            <span class="input-affix"><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-pw" data-arg="loginPw">보기</button></span>
          </div>
        </div>
        <div class="login-error" id="loginError" role="alert"></div>
        <button class="btn btn-block btn-lg" type="submit">로그인</button>
      </form>

      <div class="auth-links">
        <button type="button" data-action="find-pw">비밀번호를 잊었어요</button>
      </div>

      <div class="auth-divider">또는</div>
      <button class="btn btn-secondary btn-block btn-lg" data-action="auth-mode" data-arg="signup">${isTeacher ? "선생님" : "재학생"} 회원가입</button>

      <a class="auth-foot-link" href="#/home">로그인 없이 학생 홈 둘러보기 →</a>
      <p class="auth-legal">${isTeacher
        ? "선생님 계정은 이메일로 가입 신청한 뒤 회장단·기존 선생님 승인으로 사용할 수 있습니다. 비밀번호는 암호화해 보관하고 앱에서는 볼 수 없어요."
        : "계정은 서울미술고등학교 재학생 인증을 거쳐 승인됩니다. 비밀번호는 암호화해 보관하고 앱에서는 볼 수 없어요."}</p>
    `;
  }

  /* ── 약관 ─────────────────────────────────────────────── */
  const TERMS = {
    service: {
      title: "서비스 이용약관",
      items: [
        "본 서비스는 서울미술고등학교 학생회가 재학생·교직원을 위해 운영하는 교내 통합 서비스입니다.",
        "계정은 본인만 사용할 수 있고, 타인에게 빌려주거나 학번을 대신 사용하게 할 수 없습니다.",
        "급식·시간표·공지·커뮤니티·부서 워크스페이스는 학교 교육활동과 학생회 운영을 위해 제공됩니다.",
        "서비스 운영을 방해하거나 허위 정보를 올리는 경우 이용이 제한될 수 있습니다.",
        "운영자는 점검·개선을 위해 기능을 바꿀 수 있으며, 중요한 변경은 앱 공지로 안내합니다.",
        "졸업·전출·퇴학 등 재학 상태가 끝나면 계정 이용이 제한될 수 있습니다.",
      ],
    },
    privacy: {
      title: "개인정보 처리방침",
      items: [
        "수집 항목: 이름, 학번, 비밀번호(암호화 저장, 앱은 열람 불가), 본인 확인용 학생증(리로스쿨) 촬영 사진, 학생회 신청 시 소속 부서.",
        "수집 목적: 서울미술고등학교 재학생 확인, 학생회 승인, 서비스 부정 이용 방지.",
        "보유 및 이용 기간: 회원 탈퇴 또는 졸업 시까지 보관하며, 이후 지체 없이 파기합니다.",
        "인증 사진은 가입 승인 즉시 삭제되고, 승인 전에도 승인 권한이 있는 부장단·선생님만 확인합니다.",
        "데이터는 Firebase(Google) 클라우드에 암호화되어 저장되며, 학교 밖 제3자에게 제공하지 않습니다.",
        "이용자는 언제든 자신의 정보 열람·정정·삭제를 학생회 또는 담당 선생님께 요청할 수 있습니다.",
      ],
    },
    eula: {
      title: "커뮤니티 이용 정책 (EULA)",
      items: [
        "익명 게시판이라도 욕설·비방·차별·개인정보 노출·허위 사실 유포는 금지됩니다.",
        "신고된 글과 댓글은 24시간 이내에 인권부·회장단이 검토하고, 위반 시 숨김·삭제·이용 제한 조치를 합니다.",
        "모든 글과 댓글에는 신고 기능이 있고, 원하지 않는 작성자는 차단할 수 있습니다.",
        "학교폭력·성폭력 등 중대한 사안은 담당 선생님과 학교 규정에 따라 처리됩니다.",
        "게시글과 댓글의 책임은 작성자에게 있으며, 작성 기록은 분쟁 대응을 위해 보관될 수 있습니다.",
      ],
    },
  };

  S.views.termsModal = function (key) {
    const t = TERMS[key];
    if (!t) return;
    UI.modal({
      title: t.title,
      body: h`<ol class="terms-list">${t.items.map((x) => h`<li>${x}</li>`)}</ol>`,
      footer: h`<button class="btn btn-block" data-modal-close="1">확인</button>`,
    });
  };

  /* ── 회원가입 신청 ────────────────────────────────────────
     재학생(학번·학생증 사진) / 선생님(이메일·이름, 인증코드 없이 관리자 승인) 두 가지.
     재학생 폼은 예전과 같은 순서·같은 항목을 그대로 쓴다. */
  function signupBody() {
    const d = S.ui.signupDraft || {};
    const v = S.ui.signupVerification;
    const depts = (store.state.departments || []).slice();
    const isCouncil = !!S.ui.signupCouncil;
    const isTeacher = S.ui.signupType === "teacher";
    const val = (key, fallback = "") => (d[key] != null ? d[key] : fallback);
    const agreed = S.ui.signupAgree || {};

    const nameField = h`
        <div class="field">
          <label class="label" for="suName">이름</label>
          <input class="input" id="suName" autocomplete="name" placeholder="이름" value="${val("name")}">
        </div>`;

    const pwFields = h`
        <div class="field">
          <label class="label" for="suPw">비밀번호</label>
          <input class="input" id="suPw" type="password" autocomplete="new-password" placeholder="비밀번호" value="${val("pw")}">
          <div class="helper">* 영문+숫자로 이루어진 혼합 형태여야 합니다. (6자 이상)</div>
        </div>

        <div class="field">
          <label class="label" for="suPw2">비밀번호 확인</label>
          <input class="input" id="suPw2" type="password" autocomplete="new-password" placeholder="비밀번호 다시 입력" value="${val("pw2")}">
          <div class="helper" id="suPwMatch" data-pw-match="${d.pw && d.pw2 ? (d.pw === d.pw2 ? "ok" : "diff") : ""}"></div>
        </div>`;

    const studentFields = h`
        <div class="field">
          <label class="label" for="suId">학번</label>
          <input class="input" id="suId" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="학번 5자리" value="${val("studentId")}">
          <div class="helper" id="suIdHint">${U.parseStudentId(val("studentId")) ? `${U.parseStudentId(val("studentId")).full} · 학번 5자리가 학년·반·번호예요` : "학번 5자리를 넣으면 학년·반이 자동으로 정해져요 (예: 20328 → 2학년 3반 28번)"}</div>
        </div>
        ${nameField}
        ${pwFields}

        <div class="verify-box mt-16">
          ${v ? h`
            <div class="verify-preview">
              <img src="${v.dataUrl}" alt="학생증 사진">
              <div class="vp-meta">
                <div class="strong" style="font-size:12.5px">학생증 · 리로스쿨</div>
                <div class="faint" style="font-size:11px">${v.width}×${v.height} · ${U.bytesLabel(v.bytes)}</div>
                <span class="badge badge-ok mt-4">등록 완료</span>
              </div>
              <button type="button" class="icon-btn" data-action="verify-remove" aria-label="사진 다시 등록">${icon("x")}</button>
            </div>` : h`
            <div class="verify-drop">
              <span class="t">📸 학생증(리로스쿨) 사진 등록</span>
              <span class="s">카메라 촬영 · 사진 첨부 모두 가능</span>
              <div class="row gap-8 mt-12" style="justify-content:center;flex-wrap:wrap">
                <label class="btn btn-secondary btn-sm" for="signupPhotoCam">${icon("camera")} 카메라로 촬영</label>
                <label class="btn btn-secondary btn-sm" for="signupPhotoFile">${icon("image")} 사진 첨부</label>
              </div>
              <input type="file" id="signupPhotoCam" accept="image/*" capture="environment" hidden data-action="verify-photo">
              <input type="file" id="signupPhotoFile" accept="image/*" hidden data-action="verify-photo">
            </div>`}
          <div class="helper mt-8">${icon("lock")} 등록한 사진은 승인 즉시 삭제되며, 승인 전에도 승인 권한이 있는 부장단·선생님만 확인합니다.</div>
        </div>`;

    const teacherFields = h`
        <div class="field">
          <label class="label" for="suEmail">이메일</label>
          <input class="input" id="suEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="teacher@example.com" value="${val("email")}">
          <div class="helper">가입·승인 확인에 쓰는 이메일이에요. 비밀번호를 잊으면 이 주소로 재설정 메일을 받을 수 있어요.</div>
        </div>
        ${nameField}
        <div class="field">
          <label class="label" for="suTeacherDept">소속 학교 부서</label>
          <input class="input" id="suTeacherDept" maxlength="24" autocomplete="off" placeholder="소속 학교 부서 (예: 학생부, 교무부)" value="${val("teacherDept")}">
          <div class="helper">학생회 부서가 아니라 학교 소속 부서예요. 승인할 때 회장단·선생님이 확인합니다. (선택)</div>
        </div>
        ${pwFields}`;

    return h`
      ${tabs("signup")}
      <h2 class="auth-box-title">회원가입 신청</h2>
      <p class="auth-box-sub">${isTeacher
        ? "이메일과 이름으로 신청하면 회장단 또는 선생님이 확인해 승인합니다. 인증코드는 필요 없어요."
        : "학생 인증을 위해 학생증(리로스쿨) 사진 촬영이 필요합니다."}</p>

      <div class="auth-tabs auth-role" role="tablist" aria-label="가입 종류">
        <button type="button" class="${isTeacher ? "" : "is-active"}" data-action="signup-type" data-arg="student" role="tab" aria-selected="${isTeacher ? "false" : "true"}">재학생</button>
        <button type="button" class="${isTeacher ? "is-active" : ""}" data-action="signup-type" data-arg="teacher" role="tab" aria-selected="${isTeacher ? "true" : "false"}">선생님</button>
      </div>

      <form data-form="signup" class="mt-8" novalidate autocomplete="off">
        ${isTeacher ? teacherFields : studentFields}

        <div class="agree-box mt-16">
          ${[
            ["service", "[필수] 서비스 이용약관 동의"],
            ["privacy", "[필수] 개인정보 처리방침 동의"],
            ["eula", "[필수] 커뮤니티 이용 정책 동의 (EULA)"],
          ].map(([key, label]) => h`
            <div class="agree-row">
              <button type="button" class="agree-more" data-action="terms-open" data-arg="${key}">자세히</button>
              <span class="agree-label">${label}</span>
              <button type="button" class="switch ${agreed[key] ? "is-on" : ""}" role="switch" aria-checked="${agreed[key] ? "true" : "false"}" data-action="agree-toggle" data-arg="${key}" aria-label="${label}"></button>
            </div>`)}
        </div>

        ${isTeacher ? "" : h`
        <div class="switch-row mt-16">
          <span class="switch-copy"><b>학생회이신가요?</b><span>켜면 소속 부서를 고르고, 부장단·선생님 승인을 거쳐 활동을 시작합니다.</span></span>
          <button type="button" class="switch ${isCouncil ? "is-on" : ""}" role="switch" aria-checked="${isCouncil ? "true" : "false"}" data-action="signup-council" aria-label="학생회 여부"></button>
        </div>

        ${isCouncil ? h`
          <div class="field mt-8">
            <label class="label" for="suDept">소속 부서</label>
            <select class="select" id="suDept">
              <option value="">부서를 선택해 주세요</option>
              ${depts.map((dept) => h`<option value="${dept.id}" ${val("deptId") === dept.id ? "selected" : ""}>${dept.name} — ${dept.desc}</option>`)}
            </select>
            <div class="helper">회장단은 전교회장·전교부회장이 소속된 부서입니다. 승인 시 직책을 확인해 배정합니다.</div>
          </div>` : ""}`}

        <div class="login-error" id="signupError" role="alert"></div>
        <button class="btn btn-block btn-lg mt-8" type="submit">가입 신청하기</button>
      </form>

      <div class="auth-divider">또는</div>
      <button class="btn btn-secondary btn-block btn-lg" data-action="auth-mode" data-arg="login">이미 계정이 있으신가요? 로그인하기</button>
      <p class="auth-legal">${isTeacher
        ? "제출 후 회장단 또는 기존 선생님이 이메일과 이름을 확인해 승인합니다. 보통 하루 안에 처리됩니다."
        : "제출 후 부장단 또는 선생님이 촬영한 학생증 사진과 학번을 확인합니다. 보통 하루 안에 승인됩니다."}</p>
    `;
  }

  /* ============================================================
     승인 대기 / 거부
     ============================================================ */
  S.views.pendingScreen = function () {
    const me = store.me();
    if (!me) return "";
    if (me.status === "approved") return "";
    const isTeacher = me.signupRole === "teacher";
    const dept = store.dept(me.requestedDept || me.deptId);
    const schoolDept = me.schoolDept || "";
    const v = me.verification;
    return authShell(h`
      ${steps(1, isTeacher ? "teacher" : "student")}
      <div class="pending-card">
        <div class="pending-icon">${icon("clock")}</div>
        <div class="pending-title">${isTeacher ? "선생님 가입 승인 대기 중이에요" : "재학생 인증 심사 중이에요"}</div>
        <p class="pending-desc">${isTeacher
          ? "회장단 또는 기존 선생님이 이메일과 이름을 확인하면 바로 승인됩니다. 보통 하루 안에 처리돼요."
          : "부장단(전교회장 · 부서장) 또는 선생님이 촬영한 학생증 사진과 학번을 확인한 뒤 승인합니다. 보통 하루 안에 처리돼요."}</p>

        ${S.push && S.push.pendingCardHtml ? U.raw(S.push.pendingCardHtml()) : ""}

        <div class="pending-info">
          <dl>
            <dt>이름</dt><dd>${me.name}</dd>
            ${isTeacher
              ? h`<dt>이메일</dt><dd>${me.email || me.authEmail || "—"}</dd>
                <dt>소속 학교 부서</dt><dd>${schoolDept || "미입력 (승인 시 확인)"}</dd>`
              : h`<dt>학번</dt><dd>${me.studentId || "—"}</dd>`}
            ${isTeacher ? "" : h`<dt>학생회</dt><dd>${me.signupRole === "council" && dept ? dept.name + " · 승인 대기" : "해당 없음 (일반 학생)"}</dd>`}
            <dt>신청 시각</dt><dd>${me.appliedAt ? U.dateLabel(me.appliedAt) + " " + U.timeLabel(me.appliedAt) : "—"}</dd>
            ${isTeacher ? "" : h`<dt>인증 사진</dt><dd>${v?.photo ? "제출 완료 (심사 중)" : "확인 후 삭제됨"}</dd>`}
          </dl>
        </div>

        ${isTeacher ? "" : (v?.photo ? h`
          <div class="pending-photo">
            <img src="${v.photo}" alt="제출한 학생증 사진">
            <span class="badge badge-warn">심사 중</span>
          </div>` : h`
          <div class="pending-note" style="display:flex;gap:6px;justify-content:center;align-items:center">${icon("checkCircle")} 인증 사진은 승인과 동시에 삭제됩니다.</div>`)}

        <div class="pending-note">${isTeacher
          ? "승인되면 결재함과 부서 열람을 바로 쓸 수 있어요."
          : "승인 전에도 급식·시간표·학사일정·공지사항은 그대로 볼 수 있어요. 우산 대여·인권 Ask·커뮤니티는 승인 후에 열립니다."}</div>
        <div class="auth-form-actions">
          <a class="btn btn-secondary" href="#/home">학생 홈</a>
          <button class="btn" data-action="logout">로그아웃</button>
        </div>
      </div>
    `);
  };

  S.views.rejectedScreen = function ({ title } = {}) {
    const me = store.me();
    if (!me) return "";
    /* 승인된 계정이 이 화면을 직접 열었다면 거부 화면을 보여 줄 이유가 없다. */
    if (me.status === "approved") return "";
    const isTeacher = me?.signupRole === "teacher";
    const reapplied = store.isReapplied(me);
    const dept = store.dept(me.requestedDept || me.deptId);
    const v = me.verification;
    const reason = me?.rejectReason || (isTeacher
      ? "이메일과 이름을 다시 확인해 주세요. 학교 이메일로 다시 신청하거나 학생회에 문의해 주세요."
      : "촬영한 학생증 사진과 학번을 다시 확인해 주세요.");
    /* 앱 안 화면(커뮤니티·인권 Ask·우산)에서 부를 때는 셸 안에 들어가는 카드로,
       #/login 주소로 들어왔을 때는 로그인 페이지 모양(authShell)으로 그린다. */
    const route = S.router.parse();
    const inApp = !["login", "welcome", "pending"].includes(route.name);
    if (inApp) {
      return h`
        ${UI.pageHead({ eyebrow: "가입", title: title || "가입이 승인되지 않았어요", sub: "재학생 인증이 거부된 계정이에요." })}
        <div class="card card-pad">
          ${UI.empty("lock", isTeacher ? "선생님 가입이 승인되지 않았어요" : "재학생 인증이 승인되지 않았어요",
            `${reason} · 우산 대여·인권 Ask·커뮤니티는 승인된 재학생만 쓸 수 있어요.`,
            h`<div class="row gap-8" style="justify-content:center;flex-wrap:wrap">
              <button class="btn" data-action="reapply-open">${reapplied ? "재신청 내용 고치기" : "다시 신청하기"}</button>
              <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
            </div>`)}
        </div>
        ${reapplied ? h`<div class="callout mt-12">${icon("clock")}<div>${me.appliedAt ? U.relative(me.appliedAt) : ""} 다시 신청했어요 · 학생회 승인을 기다리는 중이에요.</div></div>` : ""}`;
    }
    return authShell(h`
      ${steps(1, isTeacher ? "teacher" : "student")}
      <div class="pending-card">
        <div class="pending-icon" style="background:var(--danger-soft);color:var(--danger)">${icon("alert")}</div>
        <div class="pending-title">${isTeacher ? "선생님 가입이 승인되지 않았어요" : "재학생 인증이 승인되지 않았어요"}</div>
        <p class="pending-desc">${reason}</p>

        ${reapplied ? h`
          <div class="pending-note" style="display:flex;gap:6px;justify-content:center;align-items:center">
            ${icon("clock")} ${me.appliedAt ? U.relative(me.appliedAt) : ""} 다시 신청했어요 · 학생회 승인을 기다리는 중이에요.
          </div>` : ""}

        <div class="pending-info">
          <dl>
            <dt>이름</dt><dd>${me.name || "—"}</dd>
            ${isTeacher
              ? h`<dt>이메일</dt><dd>${me.email || me.authEmail || "—"}</dd>`
              : h`<dt>학번</dt><dd>${me.studentId || "—"}</dd>
                <dt>학생회</dt><dd>${me.signupRole === "council" && dept ? dept.name : "해당 없음 (일반 학생)"}</dd>`}
            <dt>거부 시각</dt><dd>${me.rejectedAt ? U.dateLabel(me.rejectedAt) + " " + U.timeLabel(me.rejectedAt) : "—"}</dd>
            ${me.reviewedBy ? h`<dt>처리</dt><dd>${me.reviewedBy}</dd>` : ""}
            ${isTeacher ? "" : h`<dt>인증 사진</dt><dd>${v?.photo ? (reapplied ? "다시 제출함 (검토 중)" : "제출된 사진 있음") : "없음 · 재신청하려면 다시 등록"}</dd>`}
          </dl>
        </div>

        ${(!isTeacher && v?.photo) ? h`
          <div class="pending-photo">
            <img src="${v.photo}" alt="제출한 학생증 사진">
            <span class="badge badge-warn">${reapplied ? "재검토 중" : "거부됨"}</span>
          </div>` : ""}

        <div class="pending-note">${reapplied
          ? "학생회가 다시 확인하면 바로 들어올 수 있어요. 그 전까지 우산·인권 Ask·커뮤니티는 쓸 수 없어요."
          : "사진이나 이름을 고쳐 다시 신청하거나, 학생회에 문의해 주세요. 우산·인권 Ask·커뮤니티는 승인된 재학생만 쓸 수 있어요."}</div>

        <div class="auth-form-actions">
          <button class="btn" data-action="reapply-open">${reapplied ? "재신청 내용 고치기" : "다시 신청하기"}</button>
          <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
          <button class="btn btn-ghost" data-action="logout">다른 계정으로 로그인</button>
        </div>
      </div>
    `);
  };

  /* ============================================================
     승인된 재학생 전용 기능 게이트
     우산 대여(#/umbrella) · 인권 Ask(#/ask) · 커뮤니티(#/community)는
     승인된(approved) 계정만 쓸 수 있다. 화면마다 다른 안내가 나오지 않도록
     세 상태를 한 곳에서 정한다.
       · 승인      → null (화면을 그대로 그린다)
       · 승인 대기 → 승인 대기 안내(심사 중 + 학생 홈)
       · 가입 거부 → 거부 안내(사유 + 다시 신청 + 학생 홈)
       · 비로그인  → 재학생 로그인 필요 안내(로그인 + 학생 홈)
     ============================================================ */
  S.views.approvedGate = function ({ title } = {}) {
    const me = store.me();
    if (me && me.status === "approved") return null;
    const label = title || "";
    if (me && me.status === "pending") return pendingGate(label);
    if (me && me.status === "rejected") return S.views.rejectedScreen({ title: label });
    return guestGate(label);
  };
  /* 이 화면이 재학생 전용이라는 것을 셸 안 카드로 알린다. */
  function gateShell(label, empty) {
    return h`
      ${label ? UI.pageHead({ eyebrow: "학생 서비스", title: label, sub: "재학생 인증을 마친 계정만 쓸 수 있어요." }) : ""}
      <div class="card card-pad">${empty}</div>`;
  }
  function pendingGate(label) {
    return gateShell(label, UI.empty("clock", "재학생 인증을 확인하고 있어요",
      `승인되면 ${label ? label + "를" : "이 기능을"} 바로 쓸 수 있어요. 보통 하루 안에 처리돼요.`,
      h`<div class="row gap-8" style="justify-content:center;flex-wrap:wrap">
        <a class="btn" href="#/pending">심사 상태 보기</a>
        <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
      </div>`));
  }
  function guestGate(label) {
    return gateShell(label, UI.empty("lock", "재학생 로그인 후 이용할 수 있어요",
      "우산 대여·인권 Ask·커뮤니티는 재학생 인증을 마친 계정만 쓸 수 있어요. 급식·시간표·학사일정·공지사항은 로그인 없이 볼 수 있어요.",
      h`<div class="row gap-8" style="justify-content:center;flex-wrap:wrap">
        <a class="btn" href="#/login" data-action="goto-login">로그인하기</a>
        <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
      </div>`));
  }

  /* ── 재신청 ───────────────────────────────────────────────
     거부된 계정은 status 를 스스로 바꿀 수 없다(보안 규칙). 그래서 신청서 내용과
     신청 시각만 새로 내고, 승인·거부는 학생회·선생님이 그대로 본다. */
  S.views.reapplyModal = function () {
    const me = store.me();
    if (!me || me.status !== "rejected") return;
    const isTeacher = me.signupRole === "teacher";
    const depts = (store.state.departments || []).slice();
    const photo = S.ui.reapplyPhoto || null;
    /* 사진을 올리며 모달을 다시 그릴 때 적어 둔 값이 날아가지 않게 채워 둔다. */
    const fill = S.ui.reapplyFill || {};
    const nameVal = fill.name != null ? fill.name : (me.name || "");
    const noteVal = fill.note != null ? fill.note : (me.note || "");
    const picked = fill.dept != null ? fill.dept : (me.requestedDept || "");
    const canPhoto = !isTeacher;
    UI.modal({
      title: "다시 신청하기",
      desc: isTeacher
        ? "이름과 메모를 새로 적어 다시 신청하면 회장단·선생님이 확인합니다."
        : "학생증 사진과 이름을 다시 확인해 올려 주세요. 학생회가 확인하면 바로 들어올 수 있어요.",
      size: "modal-lg",
      body: h`
        ${me.rejectReason ? h`<div class="callout">${icon("alert")}<div>이전 신청이 거부된 사유 — <b>${me.rejectReason}</b></div></div>` : ""}
        <div class="field">
          <label class="label" for="reapplyName">이름</label>
          <input class="input" id="reapplyName" autocomplete="name" value="${nameVal}" placeholder="이름">
        </div>
        ${isTeacher
          ? h`<div class="field"><label class="label">이메일</label><div class="class-readout">${me.email || me.authEmail || "—"}</div></div>`
          : h`<div class="field"><label class="label">학번</label><div class="class-readout">${me.studentId || "—"}</div></div>`}
        ${canPhoto ? h`
          <div class="verify-box">
            ${photo ? h`
              <div class="verify-preview">
                <img src="${photo.dataUrl}" alt="학생증 사진">
                <div class="vp-meta">
                  <div class="strong" style="font-size:12.5px">학생증 · 리로스쿨</div>
                  <div class="faint" style="font-size:11px">${photo.width}×${photo.height} · ${U.bytesLabel(photo.bytes)}</div>
                  <span class="badge badge-ok mt-4">등록 완료</span>
                </div>
                <button type="button" class="icon-btn" data-action="reapply-photo-remove" aria-label="사진 다시 등록">${icon("x")}</button>
              </div>` : h`
              <div class="verify-drop">
                <span class="t">📸 학생증(리로스쿨) 사진 다시 등록</span>
                <span class="s">거부 사유를 확인하고, 이름·학번이 잘 보이는 사진으로 올려 주세요</span>
                <div class="row gap-8 mt-12" style="justify-content:center;flex-wrap:wrap">
                  <label class="btn btn-secondary btn-sm" for="reapplyPhotoCam">${icon("camera")} 카메라로 촬영</label>
                  <label class="btn btn-secondary btn-sm" for="reapplyPhotoFile">${icon("image")} 사진 첨부</label>
                </div>
                <input type="file" id="reapplyPhotoCam" accept="image/*" capture="environment" hidden data-action="reapply-photo">
                <input type="file" id="reapplyPhotoFile" accept="image/*" hidden data-action="reapply-photo">
              </div>`}
            ${(me.verification?.photo && !photo) ? h`
              <div class="helper mt-8">이전에 낸 사진이 있어요. 사진을 새로 올리지 않으면 그 사진으로 다시 심사해요.</div>` : ""}
          </div>` : ""}
        ${isTeacher ? "" : h`
          <div class="field mt-8">
            <label class="label" for="reapplyDept">학생회 소속 (선택)</label>
            <select class="select" id="reapplyDept">
              <option value="">해당 없음 (일반 학생)</option>
              ${depts.map((d) => h`<option value="${d.id}" ${picked === d.id ? "selected" : ""}>${d.name}</option>`)}
            </select>
          </div>`}
        <div class="field">
          <label class="label" for="reapplyNote">하고 싶은 말 (선택)</label>
          <textarea class="textarea" id="reapplyNote" style="min-height:72px" placeholder="예: 학생증 사진이 흐려서 다시 올렸어요.">${noteVal}</textarea>
        </div>
        <div class="login-error" id="reapplyError" role="alert"></div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="reapply-submit">재신청 보내기</button>`,
    });
  };

  /* ============================================================
     학생 정보 · 인증 사진 크게 보기(관리자)
     ============================================================ */
  S.views.studentProfileModal = function () {
    const st = store.state.student;
    const me = store.me();
    /* 학년·반은 학번에서만 나온다 — 반을 따로 물어보는 칸은 없다(20328 → 2학년 3반).
       학번은 로그인 계정과 묶여 있어 여기서 바꾸지 않는다(진급은 학생회가 일괄로 바꿔 준다). */
    const name = me?.name || st.name || "";
    const id = me?.studentId || st.studentId || "";
    const parsed = U.parseStudentId(id);
    UI.modal({
      title: "학생 정보",
      desc: "홈 인사와 시간표·내 벌점에 쓰이는 정보입니다.",
      body: h`
        <div class="field"><label class="label" for="spName">이름</label><input class="input" id="spName" value="${name}"></div>
        <div class="field"><label class="label">학번</label>
          <div class="class-readout">${id || "학번 없음"}</div>
          <div class="helper">학번은 로그인 계정과 묶여 있어 여기서 바뀌지 않아요. 진급하면 학생회가 학번을 바꾸고, 학년·반도 그 학번을 따라 함께 바뀝니다.</div>
        </div>
        <div class="field"><label class="label">학년 · 반</label>
          <div class="class-readout ${parsed ? "ok" : ""}">${parsed ? `${parsed.full} · 학번으로 확인됨` : "학번이 없어 학년·반을 알 수 없어요"}</div>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="student-profile-save">저장</button>`,
    });
  };

  S.views.verificationModal = function (userId) {
    const u = store.user(userId);
    if (!u) return;
    const v = u.verification;
    /* 학번에서 학년·반을 바로 보여 주고, 명렬표 이름과 대조한 결과도 함께 둔다. */
    const cls = U.studentClassLabel(u.studentId);
    UI.modal({
      title: `${u.name} 재학생 인증`,
      desc: `${[u.studentId || "—", cls].filter(Boolean).join(" · ")} · ${v?.type === "idcard" ? "학생증" : "학생증 · 리로스쿨"} · ${v?.uploadedAt ? U.relative(v.uploadedAt) : ""}`,
      size: "modal-lg",
      body: h`
        ${v?.photo
          ? h`<img src="${v.photo}" alt="재학생 인증 사진" style="width:100%;border-radius:12px;border:1px solid var(--line)">
              <div class="callout mt-12">${icon("lock")}<div>확인 후 승인하면 이 사진은 <b>즉시 삭제</b>됩니다. 캡처·저장하지 마세요.</div></div>`
          : h`<div class="empty">${icon("checkCircle")}<p>이미 승인되어 인증 사진이 삭제되었습니다.</p></div>`}
        ${S.views.rosterCheckBlock ? S.views.rosterCheckBlock(u) : ""}`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${u.status === "pending" ? (u.signupRole === "teacher" ? h`
          ${store.canApproveTeacher()
            ? h`<button class="btn" data-action="verify-approve" data-arg="${u.id}">선생님 승인</button>`
            : h`<span class="badge badge-warn">회장단 · 선생님 확인 대기</span>`}` : h`
          <button class="btn btn-secondary" data-action="approve-open" data-arg="${u.id}">부서 임명</button>
          <button class="btn" data-action="verify-approve" data-arg="${u.id}">재학생 승인</button>`) : ""}`,
    });
  };
})();
;
/* ===== js/views/student.js ===== */
/* ============================================================
   SGMS v2 — 전교생 화면 (학생 홈 · 급식 · 시간표 · 일정 · 우산 · Ask · 내 기록 · 소식)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const mod = (n, m) => ((n % m) + m) % m;

  function isSchoolDay(d = new Date()) {
    return d.getDay() !== 0 && d.getDay() !== 6;
  }

  function currentPeriodIndex() {
    const now = new Date();
    if (!isSchoolDay(now)) return -1;
    const mins = now.getHours() * 60 + now.getMinutes();
    let idx = -1;
    (store.state.timetable.days[0]?.periods || []).forEach((p, i) => {
      const [hh, mm] = p.time.split(":").map(Number);
      if (mins >= hh * 60 + mm) idx = i;
    });
    return idx;
  }

  function nextPeriod() {
    const today = store.timetableToday();
    if (!today) return null;
    const periods = today.periods;
    const idx = isSchoolDay() ? currentPeriodIndex() : -1;
    if (idx < 0) return periods[0];
    if (idx >= periods.length - 1) return null;
    return periods[idx + 1];
  }

  function upcomingEvents(limit = 4) {
    const list = [...store.state.schoolSchedule]
      .filter((e) => new Date(e.end) >= U.startOfDay(new Date()))
      .sort((a, b) => new Date(a.start) - new Date(b.start));
    return list.slice(0, limit);
  }

  function mealMenu(items) {
    return h`<ul class="meal-menu">${items.map((m) => h`<li>${m}</li>`)}</ul>`;
  }

  function examEvent() {
    return store.state.schoolSchedule.find((e) => e.category === "시험") || null;
  }

  /* ── 학교 공식 홈페이지 소식 (가정통신문 · 수상) ─────── */
  const FEED_KIND = {
    letter: { label: "가정통신문", icon: "doc", cls: "" },
    award: { label: "수상", icon: "trophy", cls: "award" },
  };

  function feedRow(n) {
    const k = FEED_KIND[n.kind] || FEED_KIND.letter;
    const tag = n.kind === "award" ? n.result || "" : n.no || "";
    return h`
      <button class="sf-row" data-action="school-news-view" data-arg="${n.id}">
        <span class="sf-ic ${k.cls}">${icon(k.icon)}</span>
        <span class="sf-body">
          <span class="sf-title">${n.kind === "award" && n.major ? h`<em class="sf-major">${n.major}</em>` : ""}${n.title}</span>
          <span class="sf-meta">
            ${tag ? h`<span class="sf-tag ${k.cls}">${tag}</span>` : ""}
            <span class="sf-date">${U.dateLabel(n.date, true)}</span>
          </span>
        </span>
        <span class="sf-go">${icon("chevronRight")}</span>
      </button>`;
  }

  /* ============================================================
     학생 홈
     ============================================================ */
  S.views = S.views || {};

  /* ── 홈 배너 ───────────────────────────────────────────
     1번은 늘 인사 + 가장 가까운 시험(없으면 학사일정) D-Day,
     2번부터는 중요 공지(없으면 최신 공지)를 돌아가며 보여 준다. */
  function nearestSchoolEvent() {
    const today = U.ymd(new Date());
    const list = [...(store.schoolSchedule() || [])]
      .filter((e) => String(e.end || e.start || "").slice(0, 10) >= today)
      .sort((a, b) => String(a.start).localeCompare(String(b.start)));
    return list.find((e) => e.category === "시험") || list[0] || null;
  }

  function ddayBadge(ev) {
    if (!ev) return null;
    const start = U.startOfDay(new Date(ev.start)).getTime();
    const end = U.startOfDay(new Date(ev.end || ev.start)).getTime();
    const now = U.startOfDay(new Date()).getTime();
    if (now < start) return { text: U.dday(ev.start), tone: "soon" };
    if (now > end) return null;
    return { text: now === start ? "오늘" : "진행 중", tone: "now" };
  }

  function greetSlide() {
    const me = store.me();
    return {
      id: "__greet__",
      kind: "greet",
      greetName: me && me.name ? `${me.name}님, 안녕하세요` : "안녕하세요",
      ev: nearestSchoolEvent(),
    };
  }

  S.views.heroList = function () {
    /* 배너에는 짧은 소식만 — 본문이 긴 안내문(예전 앱 기능 설명)은 배너에 싣지 않는다. */
    const notices = store.sortedNotices().filter((n) => !/가이드|어플|앱 주요/.test(String(n.title || "")));
    const pinned = notices.filter((n) => n.pinned);
    const list = (pinned.length ? pinned : notices).slice(0, 5);
    return { items: [greetSlide(), ...list], pinned: pinned.length > 0 };
  };

  S.views.heroCard = function (items, index, isPinned) {
    if (!items.length) return "";
    const i = ((index || 0) % items.length + items.length) % items.length;
    const hero = items[i];
    if (!hero) return "";

    /* 1번 — 인사 + 시험 D-Day */
    if (hero.kind === "greet") {
      const ev = hero.ev;
      const badge = ddayBadge(ev);
      const range = ev
        ? U.dateLabel(ev.start) + (ev.end && String(ev.end).slice(0, 10) !== String(ev.start).slice(0, 10) ? " – " + U.dateLabel(ev.end) : "")
        : "";
      return h`
        <div class="hero-news hero-greet" data-action="hero-next" role="button" tabindex="0" aria-label="인사와 다가오는 시험">
          <div class="hg-main">
            <span class="hn-label">${icon("sparkle")} 서울미술고등학교+</span>
            <span class="hn-title">${hero.greetName}</span>
          </div>
          ${ev && badge ? h`
            <div class="hg-dday">
              <span class="hg-dday-text">${ev.title}</span>
              <span class="hg-dday-badge ${badge.tone}">${badge.text}</span>
              <span class="hg-dday-date">${range}</span>
            </div>` : ""}
          ${items.length > 1 ? h`<span class="hn-foot">
            <span class="hn-count">${i + 1} / ${items.length}</span>
            <span class="hn-more">다음 소식 ${icon("chevronRight")}</span>
          </span>` : ""}
        </div>`;
    }

    const dept = store.dept(hero.deptId);
    const previewText = String(hero.body || "").replace(/\s+/g, " ").trim();
    const preview = previewText.length > 70 ? previewText.slice(0, 70) + "…" : previewText;
    const hasPhoto = !!(hero.images && hero.images.length);
    const pinnedNow = !!hero.pinned;
    return h`
      <div class="hero-news ${hasPhoto ? "has-photo" : ""}" data-action="hero-open" role="button" tabindex="0" aria-label="${pinnedNow ? "중요 공지" : "새 소식"}: ${hero.title}">
        <span class="hn-label">${icon("pin")} ${pinnedNow ? "중요 공지" : "새 소식"}${dept ? h`<span class="hn-dept">${dept.name}</span>` : ""}</span>
        <span class="hn-title">${hero.title}</span>
        <span class="hn-preview">${preview}</span>
        ${hasPhoto ? h`<span class="hn-thumb"><img src="${hero.images[0]}" alt="" aria-hidden="true"></span>` : ""}
        <span class="hn-foot">
          ${items.length > 1 ? h`<span class="hn-count" role="button" tabindex="0" data-action="hero-next" aria-label="다음 소식">${i + 1} / ${items.length}</span>` : h`<span></span>`}
          <span class="hn-more">자세히 보기 ${icon("chevronRight")}</span>
        </span>
      </div>`;
  };
  S.views.heroRefresh = function () {
    const slot = document.querySelector(".hero-slot");
    if (!slot) return;
    const { items, pinned } = S.views.heroList();
    slot.innerHTML = items.length ? String(S.views.heroCard(items, S.ui.heroIndex, pinned)) : "";
  };

  /* 오늘의 급식 · 다가오는 학사일정 — 나이스에서 받은 실제 데이터로 채운다 */
  function homeTodayCard() {
    const meal = store.mealToday(0);
    const today = U.ymd(new Date());
    const next = (store.schoolSchedule() || [])
      .filter((e) => String(e.end || e.start).slice(0, 10) >= today)
      .sort((a, b) => String(a.start).localeCompare(String(b.start)))[0];
    const menu = (meal && (meal.lunch || []).length ? meal.lunch : []).filter(Boolean);
    /* 첫 방문(게스트)에도 두 카드 자리가 비지 않게 — 자료가 없으면 불러오는 중으로 둔다 */
    return h`
      <div class="home-today">
        ${meal ? h`
          <a class="ht-card" href="#/meals">
            <span class="ht-kicker">${icon("meal")} 오늘의 중식</span>
            <span class="ht-main">${menu[0] || "오늘은 급식이 없어요"}${menu.length > 1 ? h`<em> 외 ${menu.length - 1}가지</em>` : ""}</span>
            <span class="ht-sub">${meal.lunchKcal ? meal.lunchKcal + " kcal" : "급식 보기"}</span>
          </a>` : h`
          <a class="ht-card" href="#/meals">
            <span class="ht-kicker">${icon("meal")} 오늘의 중식</span>
            <span class="ht-main">${(store.state.meals || []).length ? "오늘은 급식이 없어요" : "급식을 불러오는 중이에요"}</span>
            <span class="ht-sub">${(store.state.meals || []).length ? "이번 주 급식 보기" : "잠시 뒤 다시 봐 주세요"}</span>
          </a>`}
        ${next ? h`
          <a class="ht-card" href="#/calendar">
            <span class="ht-kicker">${icon("calendar")} 다가오는 일정</span>
            <span class="ht-main">${next.title}</span>
            <span class="ht-sub">${U.dateLabel(next.start, true)} · ${U.eventDday(next.start, next.end)}</span>
          </a>` : h`
          <a class="ht-card" href="#/calendar">
            <span class="ht-kicker">${icon("calendar")} 다가오는 일정</span>
            <span class="ht-main">${S.db && S.db.settled === false ? "학사일정을 불러오는 중이에요" : "예정된 학사일정이 없어요"}</span>
            <span class="ht-sub">학사일정 열기</span>
          </a>`}
      </div>`;
  }

  S.views.home = function () {
    const me = store.me();
    const guest = !me;
    /* 학년·반은 학번에서만 나온다(20328 → 2학년 3반). 진급해 학번이 바뀌면 여기도 바로 바뀐다. */
    const myClass = guest ? "" : store.myClassLabel();
    const { items: heroItems, pinned: heroPinned } = S.views.heroList();
    const heroIndex = heroItems.length ? mod(S.ui.heroIndex || 0, heroItems.length) : 0;
    /* 학교 생활 타일 — 순서는 사용자 지정(2026-12-07 #2332):
       공지사항 · 급식 / 시간표 · 학사일정 / 건의함 · 커뮤니티 / 우산 대여 · 내 벌점
       (학교 홈페이지 가정통신문·수상 소식은 공지사항 안에서 본다.) */
    const tiles = [
      { label: "공지사항", href: "#/notices", icon: "megaphone", tone: "brand" },
      { label: "급식", href: "#/meals", icon: "meal", tone: "arts" },
      { label: "시간표", href: "#/timetable", icon: "grid", tone: "seondo" },
      { label: "학사일정", href: "#/calendar", icon: "calendar", tone: "promo" },
      { label: "인권 Ask", href: "#/ask", icon: "heart", tone: "rights", approved: true },
      { label: "커뮤니티", href: "#/community", icon: "chat", tone: "planning", approved: true },
      { label: "우산 대여", href: "#/umbrella", icon: "umbrella", tone: "budget", approved: true },
      { label: "내 벌점", href: "#/my-record", icon: "shield", tone: "sports" },
    ];
    /* 재학생 전용 타일(우산·인권 Ask·커뮤니티)은 승인된 계정에만 열린다.
       잠긴 타일은 자물쇠를 달고, 왜 잠겼는지 한 줄로 알린다. */
    const approved = !!me && me.status === "approved";
    const lockNote = approved ? "" : !me
      ? { text: "우산 대여·인권 Ask·커뮤니티는 재학생 로그인 후 쓸 수 있어요.", label: "로그인", href: "#/login" }
      : me.status === "pending"
        ? { text: "재학생 인증을 확인하고 있어요. 승인되면 우산 대여·인권 Ask·커뮤니티가 열려요.", label: "심사 상태 보기", href: "#/pending" }
        : { text: "가입이 승인되지 않아 우산 대여·인권 Ask·커뮤니티가 잠겨 있어요.", label: "사유 보기 · 다시 신청", href: "#/login" };
    return h`
      <div class="app-screen home-screen">
        <header class="home-head">
          <span class="hh-mark"><img src="assets/sahs-emblem.png" alt="" aria-hidden="true"></span>
          <div class="hh-text">
            <div class="hh-name">서울미술고등학교+</div>
            <div class="hh-sub">${guest ? "로그인하면 내 기록까지 볼 수 있어요" : [me.name, myClass].filter(Boolean).join(" · ")}</div>
          </div>
          ${guest
            ? h`<a class="hh-login" href="#/welcome">로그인 ${icon("logout")}</a>`
            : store.isCouncilMember() && !store.isTeacher()
              ? UI.profileSwitch(me, "student")
              : h`<button class="hh-profile" data-action="account-menu">${UI.avatar(me, "avatar-sm")}<span>${me.name}</span></button>`}
        </header>

        <div class="hero-slot">${heroItems.length ? S.views.heroCard(heroItems, heroIndex, heroPinned) : ""}</div>

        ${me && me.status === "approved" && S.push && S.push.nudgeHtml ? U.raw(S.push.nudgeHtml()) : ""}

        ${homeTodayCard()}

        ${lockNote ? h`<div class="callout home-note mt-12">${icon("lock")}<div>${lockNote.text} <a href="${lockNote.href}">${lockNote.label}</a></div></div>` : ""}

        <h2 class="home-sec">학교 생활</h2>
        <div class="tile-grid">
          ${tiles.map((t) => h`
            <a class="home-tile ${t.approved && !approved ? "is-locked" : ""}" href="${t.href}" data-tone="${t.tone}"
              aria-label="${t.approved && !approved ? t.label + " — 승인 후 이용" : t.label}">
              <span class="tile-ic">${icon(t.icon)}</span>
              <span class="tile-label">${t.label}</span>
              ${t.approved && !approved ? h`<span class="tile-lock">${icon("lock")}</span>` : ""}
            </a>`)}
        </div>
      </div>`;
  };

  /* ============================================================
     급식
     ============================================================ */
  /* ── 급식 — 월~금 주간 스트립 ────────────────────────────────
     서울미술고는 조식·석식이 없으므로 점심(중식) 카드 하나만 보여 준다.
     이번 주는 이미 받아 둔 state.meals, 다른 주는 나이스에서 주 단위로 받아 온다. */
  const MEAL_WEEKS = {};     /* 'YYYY-MM-DD'(월요일) → [meal, …] */
  const MEAL_LOADING = {};   /* 같은 주를 두 번 요청하지 않는다 */
  const WEEK_DOW = ["월", "화", "수", "목", "금"];

  function weekMonday(offset = 0) {
    const now = new Date();
    const base = U.addDays(U.startOfDay(now), -((now.getDay() + 6) % 7));
    return U.addDays(base, 7 * offset);
  }
  /* 그 주에서 처음 보여 줄 날 — 오늘이 있으면 오늘, 지난 주면 금요일, 다음 주면 월요일 */
  function defaultDayOf(monday) {
    const today = U.startOfDay(new Date());
    const mon = U.startOfDay(monday);
    const days = Array.from({ length: 5 }, (_, i) => U.addDays(mon, i));
    const hit = days.find((d) => U.ymd(d) === U.ymd(today));
    if (hit) return U.ymd(hit);
    if (mon.getTime() > today.getTime()) return U.ymd(mon);
    return U.ymd(days[4]);
  }
  function mealsOfWeek(monday) {
    const key = U.ymd(monday);
    if (MEAL_WEEKS[key]) return MEAL_WEEKS[key];
    if (key === U.ymd(weekMonday(0)) && Array.isArray(store.state.meals) && store.state.meals.length) {
      MEAL_WEEKS[key] = store.state.meals;
      return MEAL_WEEKS[key];
    }
    if (!MEAL_LOADING[key] && S.neis && S.neis.meals) {
      MEAL_LOADING[key] = true;
      Promise.resolve(S.neis.meals(key, U.ymd(U.addDays(monday, 4))))
        .then((list) => { MEAL_WEEKS[key] = Array.isArray(list) ? list : []; })
        .catch(() => { MEAL_WEEKS[key] = []; })
        .then(() => {
          delete MEAL_LOADING[key];
          if (S.app && S.app.refresh) S.app.refresh();
        });
    }
    return MEAL_WEEKS[key] || null;
  }
  S.views.meals = function () {
    const offset = Number(S.ui.mealWeek) || 0;
    const monday = weekMonday(offset);
    const days = Array.from({ length: 5 }, (_, i) => U.addDays(monday, i));
    const ymdList = days.map((d) => U.ymd(d));
    let picked = String(S.ui.mealSel || "");
    if (!ymdList.includes(picked)) picked = defaultDayOf(monday);
    S.ui.mealSel = picked;

    const list = mealsOfWeek(monday);
    const todayYmd = U.ymd(new Date());
    const selected = new Date(picked + "T00:00:00");
    const meal = (list || []).find((m) => String(m.date).slice(0, 10) === picked) || null;
    const menu = (meal?.lunch || []).filter(Boolean);
    const loading = !list && !!MEAL_LOADING[U.ymd(monday)];
    const monthLabel = U.addDays(monday, 3).getMonth() + 1 + "월";
    /* 같은 달이면 월을 두 번 쓰지 않는다(12월 · 12월 7일 – 12월 11일 → 12월 · 7일 – 11일) */
    const range = monday.getMonth() === days[4].getMonth()
      ? `${monday.getDate()}일 – ${days[4].getDate()}일`
      : `${monday.getMonth() + 1}월 ${monday.getDate()}일 – ${days[4].getMonth() + 1}월 ${days[4].getDate()}일`;
    const allergens = meal && meal.allergens && meal.allergens.lunch ? meal.allergens.lunch : [];

    return h`
      ${UI.pageHead({
        eyebrow: "학생 서비스",
        title: "급식",
        sub: "이번 주 점심 메뉴예요.",
        actions: h`<button class="btn btn-secondary btn-sm" data-action="meals-sync">${icon("refresh")} 새로 고침</button>`,
      })}

      <section class="meal-week" aria-label="주간 급식">
        <div class="mw-top">
          <span class="mw-month">${monthLabel}</span>
          <span class="mw-range">${range}</span>
        </div>
        <div class="mw-strip">
          <button class="mw-nav" data-action="meal-week" data-arg="-1" aria-label="지난 주">${icon("chevronLeft")}</button>
          <div class="mw-days" role="tablist" aria-label="요일 선택">
            ${days.map((d, i) => {
              const y = ymdList[i];
              const isSel = y === picked;
              const isToday = y === todayYmd;
              const hasLunch = !!list && list.some((m) => String(m.date).slice(0, 10) === y && (m.lunch || []).length);
              return h`
                <button class="mw-day ${isSel ? "is-sel" : ""} ${isToday ? "is-today" : ""}"
                  data-action="meal-day" data-arg="${y}" role="tab"
                  aria-selected="${isSel ? "true" : "false"}"
                  aria-label="${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK_DOW[i]}요일${isToday ? " · 오늘" : ""}">
                  <span class="mwd-dow">${WEEK_DOW[i]}</span>
                  <span class="mwd-date">${d.getDate()}</span>
                  <span class="mwd-dot ${hasLunch ? "is-on" : ""}" aria-hidden="true"></span>
                </button>`;
            })}
          </div>
          <button class="mw-nav" data-action="meal-week" data-arg="1" aria-label="다음 주">${icon("chevronRight")}</button>
        </div>
      </section>

      <div class="meal-dayhead">
        <h2 class="mdh-date">${picked.replace(/-/g, ".")} ${WEEK_DOW[(selected.getDay() + 6) % 7]}요일</h2>
        ${picked === todayYmd ? h`<span class="badge badge-info">오늘</span>` : ""}
      </div>

      <article class="lunch-card ${menu.length ? "" : "is-empty"}">
        <div class="lc-head">
          <span class="lc-chip">점심</span>
          ${menu.length && meal.lunchKcal ? h`<span class="lc-kcal">${meal.lunchKcal} kcal</span>` : ""}
        </div>
        ${menu.length
          ? h`<p class="lc-menu">${menu.join(", ")}</p>
             ${allergens.length ? h`<div class="lc-foot">${icon("alert")}알레르기 ${allergens.join(" · ")}</div>` : ""}`
          : h`<p class="lc-empty">${loading
              ? "급식을 불러오는 중이에요…"
              : "이 날은 급식이 없어요."}</p>`}
      </article>
    `;
  };

  /* ============================================================
     시간표
     ============================================================ */
  S.views.timetable = function () {
    const tt = Object.assign({ className: "", days: [] }, store.state.timetable || {});
    const todayYmd = U.ymd(new Date());
    const nowIdx = currentPeriodIndex();
    const pref = store.timetablePref();
    const days = Array.isArray(tt.days) ? tt.days : [];
    /* 지금 자료가 고른 학급 것인지 — 아니면 동기화가 끝날 때까지 기다린다 */
    const loaded = days.length > 0 && store.isDemoTimetable();
    const prefLabel = store.classLabel(pref);
    /* 이 학급 시간표를 한 번 확인한 결과 — 자료가 비었는지, 못 가져왔는지에 따라
       화면을 끝낸다(계속 “불러오는 중”에 머물지 않게). */
    const syncInfo = store.state.ttSync || {};
    const checkedPref = syncInfo.className === prefLabel && !!syncInfo.at;
    const syncFailed = !loaded && checkedPref && !!syncInfo.error && (tt.className === prefLabel ? !days.length : true);
    const checkedEmpty = !loaded && !syncFailed && checkedPref && !syncInfo.error && !days.length;
    const gradePills = [1, 2, 3].map((g) => h`
      <button class="num-pill ${pref.grade === g ? "is-active" : ""}" data-action="tt-grade" data-arg="${g}" aria-pressed="${pref.grade === g ? "true" : "false"}">${g}</button>`);
    const classPills = [1, 2, 3, 4, 5].map((c) => h`
      <button class="num-pill ${pref.cls === c ? "is-active" : ""}" data-action="tt-class" data-arg="${c}" aria-pressed="${pref.cls === c ? "true" : "false"}">${c}</button>`);

    /* 월~금 다섯 칸을 늘 그리고, 받아 온 날만 채운다(받은 날이 적어도 칸이 줄지 않는다) */
    const monday = U.addDays(U.startOfDay(new Date()), -((new Date().getDay() + 6) % 7));
    const week = Array.from({ length: 5 }, (_, i) => {
      const d = U.addDays(monday, i);
      const ymd = U.ymd(d);
      const day = days.find((x) => String(x.date).slice(0, 10) === ymd) || null;
      return { date: d, ymd, dow: DOW[d.getDay()], day };
    });
    const maxPeriod = Math.max(7, ...week.map((w) => (w.day ? w.day.periods.reduce((m, p) => Math.max(m, p.period || 0), 0) : 0)));

    return h`
      <div class="app-screen">
        <div class="app-bar">
          <div class="app-bar-main">
            <h1 class="app-bar-title">나의 시간표</h1>
            <span class="app-bar-sub">${prefLabel} · ${monday.getMonth() + 1}월 ${monday.getDate()}일 주</span>
          </div>
        </div>

        <div class="tt-toolbar">
          <div class="tt-pickers">
            <div class="tt-pick-group"><span class="tp-label">학년</span><div class="num-pills">${gradePills}</div></div>
            <div class="tt-pick-group"><span class="tp-label">반</span><div class="num-pills">${classPills}</div></div>
          </div>
          <button class="sync-btn" data-action="tt-sync">${icon("refresh")} 새로 고침</button>
        </div>

        ${loaded ? h`
          <div class="ttg-card">
            <div class="ttg-head">
              <span class="ttg-corner"></span>
              ${week.map((w) => h`<span class="ttg-dow ${w.ymd === todayYmd ? "is-today" : ""}">${w.dow}</span>`)}
            </div>
            ${Array.from({ length: maxPeriod }, (_, i) => i + 1).map((period) => h`
              <div class="ttg-row">
                <span class="ttg-period">${period}</span>
                ${week.map((w) => {
                  const cell = w.day ? w.day.periods.find((p) => p.period === period) : null;
                  const isToday = w.ymd === todayYmd;
                  const isNow = isToday && period - 1 === nowIdx;
                  return h`<div class="ttg-cell ${cell ? "" : "is-empty"} ${isToday ? "is-today" : ""} ${isNow ? "is-now" : ""}">
                    ${cell ? h`<b>${cell.subject}</b>${cell.room ? h`<span>${cell.room}</span>` : ""}${cell.moving ? h`<em>이동</em>` : ""}` : ""}
                  </div>`;
                })}
              </div>`)}
            ${tt.capped ? h`<p class="ttg-note">${icon("info")} 학교 시간표에 아직 올라오지 않은 교시가 있어 비어 보일 수 있어요.</p>` : ""}
          </div>` : h`
          <section class="card card-pad">
            ${syncFailed
              ? UI.empty("alert", `${prefLabel} 시간표를 가져오지 못했어요`,
                  `${syncInfo.error || "나이스 연결을 확인해 주세요."} 잠시 뒤 ‘새로 고침’을 눌러 다시 받아 보세요.`,
                  `<button class="btn" data-action="tt-sync">새로 고침</button>`)
              : checkedEmpty
                ? UI.empty("grid", `${prefLabel} 시간표가 아직 없어요`,
                    `나이스에 ${prefLabel} 시간표가 올라오면 이 화면에 자동으로 채워집니다. 다른 학년·반을 골라 볼 수도 있어요.`,
                    `<button class="btn btn-secondary" data-action="tt-sync">새로 고침</button>`)
                : UI.empty("grid", `${prefLabel} 시간표를 불러오는 중이에요`,
                    "잠시 뒤에도 그대로면 ‘새로 고침’을 눌러 주세요.",
                    `<button class="btn" data-action="tt-sync">새로 고침</button>`)}
          </section>`}
      </div>`;
  };

  /* ============================================================
     학사일정
     ============================================================ */
  S.views.calendar = function () {
    const base = S.ui.calMonth || { year: new Date().getFullYear(), month: new Date().getMonth() };
    const cells = U.monthMatrix(base.year, base.month);
    const cat = S.ui.calCategory || "전체";
    const view = S.ui.calView === "list" ? "list" : "month";
    const cats = ["전체", "학사", "시험", "행사", "학생회", "내 일정"];
    const personal = store.state.personalEvents || [];
    const showPersonal = cat === "전체" || cat === "내 일정";
    /* 학생 일정은 학사일정(학교)과 내 D-Day만 — 학생회 내부 일정은 학생회 워크스페이스에서만 본다. */
    const schoolAll = store.schoolSchedule().filter((e) => cat !== "내 일정" && (cat === "전체" || e.category === cat));
    const schoolOn = (ymd) => schoolAll.filter((e) => ymd >= String(e.start).slice(0, 10) && ymd <= String(e.end).slice(0, 10));
    const personalOn = (ymd) => (showPersonal ? personal.filter((e) => e.date === ymd) : []);
    const todayKey = U.ymd(new Date());
    const monthPrefix = `${base.year}-${String(base.month + 1).padStart(2, "0")}`;

    /* 이번 달 목록 — 달력과 같은 자료를 날짜 순으로 */
    const agenda = [];
    cells.filter((c) => c.inMonth).forEach(({ date }) => {
      const key = U.ymd(date);
      schoolOn(key).forEach((e) => agenda.push({ kind: "school", key, e }));
      personalOn(key).forEach((e) => agenda.push({ kind: "personal", key, e }));
    });
    const agendaByDate = {};
    agenda.forEach((item) => { (agendaByDate[item.key] = agendaByDate[item.key] || []).push(item); });

    /* ‘내 일정’ 필터에서는 아래 ‘다가오는 일정’도 내 D-Day만 보여 준다.
       (달력은 내 일정만인데 옆 목록에는 학사일정이 그대로 남아 서로 어긋나던 문제) */
    const upcoming = (cat === "내 일정"
      ? personal
        .filter((e) => !e.done && String(e.date) >= todayKey)
        .map((e) => ({ kind: "personal", e, date: e.date }))
      : store.schoolSchedule()
        .map((e) => ({ kind: "school", e, date: String(e.end).slice(0, 10) >= todayKey ? (String(e.start).slice(0, 10) < todayKey ? todayKey : String(e.start).slice(0, 10)) : null }))
        .filter((x) => x.date))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);

    return h`
      ${UI.pageHead({
        eyebrow: "학생 서비스",
        title: "학사일정",
        sub: "학사일정과 내 D-Day를 한 달력에서 봐요.",
      })}
      <div class="chip-row mb-16">
        ${cats.map((c) => h`<button class="chip ${cat === c ? "is-active" : ""}" data-action="cal-filter" data-arg="${c}">${c}</button>`)}
      </div>

      <div class="split-main">
        <section class="card cal-card">
          <div class="cal-toolbar">
            <div class="row gap-8">
              <button class="icon-btn" data-action="cal-month" data-arg="-1" aria-label="이전 달">${icon("chevronLeft")}</button>
              <h2 class="cal-title">${base.year}년 ${base.month + 1}월</h2>
              <button class="icon-btn" data-action="cal-month" data-arg="1" aria-label="다음 달">${icon("chevronRight")}</button>
            </div>
            <div class="row gap-8">
              <div class="seg seg-sm">
                <button class="${view === "month" ? "is-active" : ""}" data-action="cal-view" data-arg="month">월간</button>
                <button class="${view === "list" ? "is-active" : ""}" data-action="cal-view" data-arg="list">목록</button>
              </div>
              <button class="btn btn-ghost btn-sm" data-action="cal-today">오늘</button>
              <button class="btn btn-ghost btn-sm" data-action="schedule-sync">${icon("refresh")} 나이스에서 가져오기</button>
            </div>
          </div>

          ${view === "month" ? h`
            <div class="cal">
              <div class="cal-head">
                ${DOW.map((d, i) => h`<div class="cal-dow ${i === 0 ? "sun" : ""}">${d}</div>`)}
              </div>
              <div class="cal-grid is-titled">
                ${cells.map(({ date, inMonth }) => {
                  const ymd = U.ymd(date);
                  const sch = schoolOn(ymd);
                  const per = personalOn(ymd);
                  const chips = [
                    ...sch.map((e) => ({ kind: "school", title: e.title })),
                    ...per.map((e) => ({ kind: "personal", title: e.title })),
                  ];
                  return h`<button class="cal-cell ${inMonth ? "" : "out"} ${ymd === todayKey ? "today" : ""} ${sch.length ? "has-school" : ""}"
                    data-action="cal-day" data-arg="${ymd}" aria-label="${date.getMonth() + 1}월 ${date.getDate()}일 · 일정 ${chips.length}건">
                    <div class="cal-n"><span>${date.getDate()}</span></div>
                    <div class="cal-items">
                      ${chips.slice(0, 2).map((c) => h`<span class="cal-chip ${c.kind}">${c.title}</span>`)}
                      ${chips.length > 2 ? h`<span class="cal-more">+${chips.length - 2}</span>` : ""}
                    </div>
                  </button>`;
                })}
              </div>
              <div class="cal-legend is-inline">
                <span><i class="lg-dot is-school"></i>학사일정</span>
                <span><i class="lg-dot is-personal"></i>내 일정</span>
              </div>
            </div>`
          : h`
            <div class="cal-agenda">
              ${Object.keys(agendaByDate).sort().length ? Object.keys(agendaByDate).sort().map((key) => h`
                <div class="ag-day">
                  <div class="ag-date"><b>${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}</b><span>${DOW[new Date(key + "T00:00:00").getDay()]}</span></div>
                  <div class="ag-items">
                    ${agendaByDate[key].map((it) => h`
                      <button class="ag-item" data-action="cal-day" data-arg="${key}">
                        <span class="cal-chip ${it.kind}">${it.e.title}</span>
                        <span class="ag-meta">${it.kind === "school" ? it.e.category || "학사" : "내 일정"}</span>
                      </button>`)}
                  </div>
                </div>`) : h`<p class="faint" style="padding:22px;text-align:center;font-size:12px">이번 달에는 일정이 없어요.</p>`}
            </div>`}
        </section>

        <div class="stack-16">
          <section class="card">
            <div class="card-head">
              <div><h2 class="section-title">내 D-Day</h2><div class="section-desc">수행평가 · 시험 · 과제 · 개인</div></div>
              <button class="btn btn-ghost btn-sm" data-action="dday-add">${icon("plus")} 추가</button>
            </div>
            <div class="card-body" style="padding-top:4px">
              ${store.personalUpcoming(4).length ? store.personalUpcoming(4).map((e) => h`
                <div class="dday-row">
                  <span class="dday-num ${U.ddayClass(Math.round((U.startOfDay(e.date) - U.startOfDay(new Date())) / U.DAY))}">${U.dday(e.date)}</span>
                  <span class="dday-body"><b>${e.title}</b><span>${e.type}${e.subject ? " · " + e.subject : ""}</span></span>
                  <button class="todo-check" data-action="dday-toggle" data-arg="${e.id}" aria-label="완료">${icon("check")}</button>
                  <button class="btn-icon dday-del" style="width:26px;height:26px" data-action="dday-del" data-arg="${e.id}" aria-label="${e.title} 삭제">${icon("trash")}</button>
                </div>`) : h`<p class="faint" style="font-size:11.5px">개인 일정을 추가해 보세요.</p>`}
            </div>
          </section>
          <section class="card">
            <div class="card-head"><h2 class="section-title">다가오는 일정</h2><span class="faint" style="font-size:11px">${upcoming.length}개</span></div>
            <div class="card-body" style="padding-top:6px">
              ${upcoming.map(({ kind, e, date }) => h`
                <button class="agenda-row" data-action="cal-day" data-arg="${date}">
                  <span class="agenda-date"><b>${new Date(date + "T00:00:00").getDate()}</b><span>${new Date(date + "T00:00:00").getMonth() + 1}월</span></span>
                  <span class="agenda-body">
                    <span class="agenda-title">${e.title}</span>
                    <span class="agenda-meta">${(kind === "personal" ? "내 D-Day" + (e.subject ? " · " + e.subject : "") : (e.category || "학사일정") + (e.desc ? " · " + e.desc : ""))}</span>
                  </span>
                  <span class="badge ${kind === "personal" ? "badge-info" : "badge-danger"}">${kind === "personal" ? U.dday(e.date) : U.eventDday(e.start, e.end)}</span>
                </button>`)}
            </div>
          </section>
        </div>
      </div>
    `;
  };

  /* ============================================================
     우산 대여
     ============================================================ */
  /* 반납 독촉 카드 — 선도부·회장단·관리자만 보인다.
     우산 대여 화면과 선도부 우산 관리가 같은 카드를 쓴다(S.umbRemindCard). */
  function umbRemindCard() {
    const targets = S.push && S.push.umbrellaReminderTargets ? S.push.umbrellaReminderTargets() : [];
    const last = S.push && S.push.umbrellaResult ? S.push.umbrellaResult() : null;
    const todayResult = last && last.remindedAt === U.ymd(new Date()) ? last : null;
    const dueCount = targets.filter((t) => t.message.stage === "due").length;
    const overCount = targets.length - dueCount;
    const detail = [
      overCount ? "연체 " + overCount + "건" : "",
      dueCount ? "반납일 " + dueCount + "건" : "",
    ].filter(Boolean).join(" · ");
    return h`
      <section class="card card-pad umb-remind-card mt-16">
        <div class="umb-remind-head">
          <div>
            <h2 class="section-title">반납 독촉 알림</h2>
            <div class="sec-sub">오늘 아직 독촉을 보내지 않은 대여 건${targets.length ? " — " + detail : "이 없어요"}</div>
          </div>
          <span class="badge ${targets.length ? "badge-warn" : "badge-neutral"}"><span class="dot"></span>${targets.length ? "대상 " + targets.length + "명" : "보낼 대상 없음"}</span>
        </div>
        <button class="btn btn-block mt-12" data-action="umb-remind" ${targets.length ? "" : "disabled"}>
          ${icon("send")} 반납 독촉 알림 보내기${targets.length ? " (" + targets.length + "명)" : ""}
        </button>
        <div class="helper mt-8">반납일에는 반납 안내, 연체 1·2일에는 경고, 3일부터는 최종 경고가 가요. 하루 한 번만 보내고, 알림을 안 켜 둔 학생은 건너뛰었다가 다음 날 다시 대상으로 잡아요.</div>
        ${!targets.length && todayResult ? h`<div class="helper mt-8"><b>오늘 ${todayResult.targets}건 중 ${todayResult.sent}대에 보냈어요</b>${todayResult.skipped ? ` · ${todayResult.skipped}명은 알림 미등록` : ""}</div>` : ""}
      </section>`;
  }
  S.umbRemindCard = umbRemindCard;

  S.views.umbrella = function () {
    const stats = store.umbrellaStats();
    const umbrellas = store.umbrellaList();
    /* 우산 대여는 승인된 재학생만 — 대여·반납 모두 본인 학번으로 한다.
       승인 대기·가입 거부·비로그인은 상태별 안내로 막는다. */
    const gate = S.views.approvedGate({ title: "우산 대여" });
    if (gate != null) return gate;
    const me = store.me();
    const mine = me && me.status === "approved" ? String(me.studentId || "").trim() : "";
    const myName = mine ? (store.nameOf(mine) || me.name || "") : "";
    const canReturnOthers = !!mine && store.roleKind(me) === "council";
    const rented = mine ? store.umbrellaOf(mine) : null;
    const dueInfo = rented ? store.umbrellaDueInfo(rented) : null;
    const freeList = umbrellas.filter((u) => u.status === "free").map((u) => u.number);
    const picked = String(S.ui.umbPick || "") || (freeList.length ? String(freeList[0]) : "");
    const ack = S.ui.umbAck === true;
    const photo = S.ui.umbReturnPhoto || null;
    return h`
      ${UI.pageHead({
        eyebrow: "학생 서비스",
        title: "우산 대여",
        sub: "학생회실 앞에서 빌리고, 반납할 때는 사진으로 인증해요.",
        actions: h`<span class="badge badge-ok"><span class="dot"></span>${stats.free}개 대여 가능</span>`,
      })}

      <div class="callout umb-notice">${icon("info")}<div>
        <b>학생회실 앞에서 우산을 빌려 가세요.</b> 17,000원 고가 우산이라 분실·미반납 시 책임이 따릅니다.
        반납할 때는 <b>우산꽂이에 꽂은 사진 인증</b>이 필요합니다.
      </div></div>

      <section class="umb-hero mt-16">
        <div class="umb-hero-num">
          <span class="n">${stats.free}</span><span class="of"> / ${stats.total}</span>
          <div class="l">지금 빌릴 수 있는 우산</div>
        </div>
        <div class="umb-hero-bar">
          ${UI.bar((stats.rented / stats.total) * 100, "bar-warn")}
          <div class="row" style="justify-content:space-between;margin-top:8px">
            <span class="faint" style="font-size:11.5px">대여중 ${stats.rented}개</span>
            <span class="faint" style="font-size:11.5px">연체 ${stats.overdue}개</span>
          </div>
        </div>
        <div class="umb-hero-note">${icon("clock")} 반납은 다음 날까지 · 연체 시 30일 대여 제한</div>
      </section>

      <div class="split-even mt-16">
        <section class="card card-pad">
          <div class="sec-head">
            <div><h2>우산 빌리기</h2><div class="sec-sub">로그인한 본인 학번으로만 빌릴 수 있어요.</div></div>
            <span class="q-ic">${icon("umbrella")}</span>
          </div>
          <div class="field">
            <span class="label">학번</span>
            <div class="input-wrap">
              <span class="input-icon">${icon("user")}</span>
              <input class="input" id="umbId" value="${mine}" readonly aria-readonly="true">
              <span class="input-affix">${icon("lock")}</span>
            </div>
            <div class="lookup-result ok">${myName ? `${myName} · 본인 계정으로 대여해요` : "본인 계정으로 대여해요"}</div>
          </div>
          ${rented ? h`
            <div class="callout callout-warn mt-12">${icon("alert")}<div><b>${rented.number}번 우산</b>을 대여 중이에요. ${U.dateLabel(rented.due)}까지 반납해 주세요${dueInfo && dueInfo.overdue ? h` · <b>${dueInfo.overdue}일 연체</b>` : ""}.</div></div>
            <button class="btn btn-block mt-12" disabled>이미 대여 중이에요</button>`
          : h`
            <div class="field">
              <label class="label" for="umbPick">우산 번호</label>
              <select class="select" id="umbPick" ${freeList.length ? "" : "disabled"}>
                ${freeList.length
                  ? freeList.map((n) => h`<option value="${n}" ${String(n) === picked ? "selected" : ""}>${n}번 우산</option>`)
                  : h`<option>빌릴 수 있는 우산이 없어요</option>`}
              </select>
              <div class="helper">보관함에서 지금 빌릴 수 있는 번호만 고를 수 있어요.</div>
            </div>
            <label class="check umb-ack">
              <input type="checkbox" id="umbAck" ${ack ? "checked" : ""} ${freeList.length ? "" : "disabled"}>
              <span>학생회실 앞에서 해당 우산을 수령했으며, 분실·미반납 시 책임이 있음을 확인했습니다.</span>
            </label>
            <button class="btn btn-block mt-12" data-action="umb-rent" ${ack && freeList.length ? "" : "disabled"}>우산 대여하기</button>`}
        </section>

        <section class="card card-pad">
          <div class="sec-head">
            <div><h2>우산 반납하기</h2><div class="sec-sub">우산꽂이에 꽂은 사진을 올려야 반납이 끝나요.</div></div>
            <span class="q-ic">${icon("checkCircle")}</span>
          </div>
          ${!rented ? h`
            <div class="callout callout-muted">${icon("info")}<div>지금 빌린 우산이 없어요. 대여하면 이 자리에서 사진으로 반납할 수 있어요.</div></div>`
          : h`
            <div class="umb-return-head">
              <span class="umb-return-no">${rented.number}번</span>
              <span class="umb-return-meta">${U.dateLabel(rented.due)}까지${dueInfo && dueInfo.overdue ? h` · <b class="text-danger">${dueInfo.overdue}일 연체</b>` : ""}</span>
            </div>
            ${photo ? h`
              <div class="umb-photo">
                <img src="${photo.dataUrl}" alt="반납 인증 사진">
                <div class="umb-photo-meta">
                  <b>사진 준비 완료</b>
                  <span>${U.bytesLabel(photo.bytes)} · 선도부 확인 후 바로 삭제돼요</span>
                  <button class="btn btn-secondary btn-sm mt-8" data-action="umb-return-photo-clear">사진 다시 고르기</button>
                </div>
              </div>` : h`
              <div class="umb-photo-drop">
                <span class="t">우산꽂이에 꽂은 모습을 찍어 주세요</span>
                <span class="s">번호가 보이게 찍으면 확인이 빨라요 · 10MB 이하</span>
                <div class="row gap-8 mt-12" style="justify-content:center;flex-wrap:wrap">
                  <label class="btn btn-secondary btn-sm" for="umbReturnCam">${icon("camera")} 카메라로 촬영</label>
                  <label class="btn btn-secondary btn-sm" for="umbReturnFile">${icon("image")} 사진 선택</label>
                </div>
                <input type="file" id="umbReturnCam" accept="image/*" capture="environment" hidden>
                <input type="file" id="umbReturnFile" accept="image/*" hidden>
              </div>`}
            <button class="btn btn-block mt-12" data-action="umb-return" ${photo ? "" : "disabled"}>우산 반납하기</button>
            <div class="helper mt-8">사진은 선도부가 확인하는 즉시 지워지고, 확인 완료 기록만 남아요.</div>`}
          ${canReturnOthers ? h`<div class="helper mt-8">다른 학생 우산은 <a href="#/dept/seondo/umbrella">선도부 · 우산 관리</a>에서 처리해요.</div>` : ""}
        </section>
      </div>

      ${store.canManageUmbrella() ? umbRemindCard() : ""}

      <div class="sec-head mt-24">
        <div><h2>우산 보관함</h2><div class="sec-sub">번호마다 지금 빌릴 수 있는지 보여 주고, 누가 빌렸는지는 보여 주지 않아요.</div></div>
        <span class="badge badge-neutral">총 ${stats.total}개</span>
      </div>
      <div class="card card-pad">
        <div class="umbrella-grid">
          ${umbrellas.map((u) => {
            const info = store.umbrellaDueInfo(u);
            return h`
            <div class="umbrella ${u.status === "rent" ? (info.overdue ? "overdue" : "rented") : ""}">
              <div class="no"><span>${u.number}번</span><span class="dot"></span></div>
              <div class="st">${u.status === "free" ? "대여 가능" : info.overdue ? "연체 " + info.overdue + "일" : "대여중"}</div>
            </div>`;
          })}
        </div>
        <div class="umb-legend">
          <span><i class="lg-free"></i>대여 가능</span>
          <span><i class="lg-rent"></i>대여중</span>
          <span><i class="lg-over"></i>연체</span>
        </div>
      </div>
    `;
  };

  /* ============================================================
     인권 Ask
     ============================================================ */
  S.views.ask = function () {
    /* 인권 Ask 도 재학생 전용 — 대기·거부·비로그인는 상태별 안내로 막는다. */
    const gate = S.views.approvedGate({ title: "인권 Ask" });
    if (gate != null) return gate;
    const me = store.me();
    const asks = store.state.rights.asks || [];
    /* 답변이 달린 질문은 상태값과 상관없이 보여 준다 — 학생과 선생님 화면의 건수가 달라지지 않게. */
    const answered = asks.filter((a) => String(a.answer || "").trim());
    const open = asks.filter((a) => !String(a.answer || "").trim());
    const ticket = S.ui.askTicket;
    /* 학년 표시 기본값도 학번에서 나온다 — 따로 저장해 둔 학년을 쓰지 않는다. */
    const mine = store.myClass();
    const grade = mine ? String(mine.grade) : "";
    /* 평균 답변 시간 — 실제로 답변이 달린 질문만으로 계산하고, 없으면 표시하지 않는다. */
    const spans = answered
      .map((a) => (a.createdAt && a.answeredAt ? (new Date(a.answeredAt) - new Date(a.createdAt)) / U.DAY : null))
      .filter((v) => v != null && v >= 0);
    const avgDays = spans.length ? spans.reduce((x, y) => x + y, 0) / spans.length : null;
    return h`
      ${UI.pageHead({
        eyebrow: "학생 서비스",
        title: "인권 Ask",
        sub: "건의·인권 이야기를 이름 없이 보내는 곳이에요.",
      })}
      <div class="split-main">
        <div class="stack-16">
          ${!me ? h`
            <section class="card card-pad">
              ${UI.empty("lock", "로그인하면 질문을 보낼 수 있어요",
                "질문에는 학번·이름이 붙지 않아요. 답변은 이 화면에 올라옵니다.",
                `<a class="btn" href="#/login">로그인</a>`)}
            </section>` : ticket ? h`
            <section class="ask-success card">
              <div class="ask-success-ic">${icon("checkCircle")}</div>
              <div>
                <div class="strong">질문이 접수됐어요</div>
                <p class="muted" style="font-size:12.5px;margin-top:3px">접수번호 <b>${ticket}</b> · 답변은 인권부 검토 후 Ask 게시판에 올라갑니다.</p>
              </div>
              <button class="btn btn-secondary btn-sm" data-action="ask-again">새 질문</button>
            </section>` : h`
            <section class="card card-pad">
              <div class="sec-head">
                <div><h2>익명으로 질문하기</h2><div class="sec-sub">학번·이름은 답변에 쓰지 않아요.</div></div>
                <span class="q-ic">${icon("heart")}</span>
              </div>
              <div class="field-row">
                <div class="field">
                  <label class="label" for="askCategory">분류</label>
                  <select class="select" id="askCategory">
                    ${["급식", "시설", "교칙", "행사", "생활", "기타"].map((c) => h`<option>${c}</option>`)}
                  </select>
                </div>
                <div class="field">
                  <label class="label" for="askGrade">학년 표시</label>
                  <select class="select" id="askGrade">
                    <option value="">표시 안 함</option>
                    <option value="1" ${grade === "1" ? "selected" : ""}>1학년</option>
                    <option value="2" ${grade === "2" ? "selected" : ""}>2학년</option>
                    <option value="3" ${grade === "3" ? "selected" : ""}>3학년</option>
                  </select>
                </div>
              </div>
              <div class="field">
                <label class="label" for="askText">질문 내용</label>
                <textarea class="textarea" id="askText" maxlength="500" placeholder="예) 급식실 줄이 너무 길어요. 학년별 시간을 나눌 수 있을까요?"></textarea>
                <div class="helper"><span id="askCount">0</span>/500자 · 학년을 골라도 학번은 표시되지 않아요.</div>
              </div>
              <button class="btn btn-block" data-action="ask-submit">${icon("send")} 익명으로 보내기</button>
            </section>`}

          <section class="card">
            <div class="card-head">
              <div><h2 class="section-title">답변 완료</h2><div class="section-desc">인권부가 확인한 질문과 답변입니다.</div></div>
              <span class="badge badge-ok">${answered.length}건</span>
            </div>
            <div style="padding:0">
              ${answered.slice(0, 6).map((a) => h`
                <article class="ask-card">
                  <div class="ask-top">
                    <span class="ask-anon">${icon("user")} ${a.anon}</span>
                    <span class="ask-tag">${a.category}</span>
                    <span class="ask-time">${U.relative(a.createdAt)}</span>
                  </div>
                  <div class="ask-q">${a.question}</div>
                  <div class="ask-a"><b>인권부 답변</b>${a.answer}</div>
                </article>`)}
              ${answered.length === 0 ? UI.empty("heart", "아직 답변한 질문이 없어요", "첫 질문을 남겨보세요.") : ""}
            </div>
          </section>
        </div>

        <div class="stack-16">
          <section class="ask-stat card">
            <div class="kicker">이번 달</div>
            <div class="ask-stat-row"><span>접수된 질문</span><b>${asks.length}</b></div>
            <div class="ask-stat-row"><span>답변 완료</span><b>${answered.length}</b></div>
            ${avgDays != null ? h`<div class="ask-stat-row"><span>평균 답변 시간</span><b>${avgDays < 1 ? Math.max(1, Math.round(avgDays * 24)) + "시간" : Math.round(avgDays * 10) / 10 + "일"}</b></div>` : ""}
          </section>
          ${store.faqs().length ? h`<section class="card">
            <div class="card-head"><h2 class="section-title">자주 묻는 질문</h2></div>
            <div class="card-body" style="padding-top:4px">
              ${store.faqs().map((f, i) => h`
                <details class="faq" data-faq-id="${f.id}">
                  <summary><span class="faq-num">${f.category || "Q" + (i + 1)}</span>${f.q}</summary>
                  <p>${f.a || "인권부가 답변을 준비 중이에요."}</p>
                </details>`)}
            </div>
          </section>` : ""}
          ${open.length ? h`<div class="callout callout-muted">${icon("clock")}<div>인권부가 지금 <b>${open.length}건</b>의 질문을 확인하고 있어요.</div></div>` : ""}
        </div>
      </div>
    `;
  };

  /* ============================================================
     내 벌점 조회
     선도 기록은 두 갈래로 보인다.
      ① 학생회 기록 (선생님 부여 대기) — 아직 settledAt 이 없는 아침선도 기록과 급식선도 누적 횟수
      ② 선생님 최종 부여 완료 — seondo.records(v2_penalties)에 확정된 벌점
     ============================================================ */
  S.views["my-record"] = function () {
    /* 로그인한 학생이면 자기 기록을 바로 보여 준다(학번을 다시 치지 않아도 된다).
       다른 학번을 조회할 때만 아래 입력칸을 쓴다. */
    const me = store.me();
    const own = me && me.studentId ? store.penaltyOf(me.studentId, me.name) : null;
    const staff = store.isCouncilMember() || store.isTeacher();
    const result = S.ui.recordResult || own;
    /* 학급 표시는 조회한 학번에서 바로 계산한다(다른 학번을 조회해도 그 학생의 학급이 나온다). */
    const resultClass = result ? U.studentClassLabel(result.studentId) : "";
    const umbrella = result ? (result.umbrella || store.umbrellaOf(result.studentId)) : null;
    const granted = result && Array.isArray(result.records) ? result.records : [];
    const waiting = result && Array.isArray(result.pending) ? result.pending : [];
    const lunchNow = result ? Number(result.lunchNow) || 0 : 0;
    const waitPoints = result ? Number(result.pendingPoints) || 0 : 0;
    const waitCount = waiting.length + (lunchNow > 0 ? 1 : 0);
    return h`
      ${UI.pageHead({
        eyebrow: "학생 서비스",
        title: "내 벌점 조회",
        sub: "로그인한 계정의 기록을 바로 보여 드려요. 선도부·선생님은 학번으로 다른 학생도 조회합니다.",
        actions: h`<button class="btn btn-secondary btn-sm" data-action="student-profile">${icon("user")} 내 정보 변경</button>`,
      })}
      <div class="split-side">
        <section class="card card-pad">
          <div class="sec-head"><h2>조회하기</h2></div>
          ${!me ? h`
            ${UI.empty("lock", "로그인하면 내 기록을 볼 수 있어요", "선도 기록과 확정된 벌점은 로그인한 본인만 볼 수 있어요.", `<a class="btn" href="#/login">로그인</a>`)}`
          : h`
          <div class="field">
            <label class="label" for="recordId">학번</label>
            <div class="input-wrap">
              <span class="input-icon">${icon(staff ? "search" : "key")}</span>
              <input class="input" id="recordId" inputmode="numeric" maxlength="5" placeholder="예: 20328"
                value="${result ? result.studentId : ""}" ${staff ? "" : "readonly"} autocomplete="off">
            </div>
          </div>
          <button class="btn btn-block" data-action="record-lookup">조회하기</button>
          <p class="faint" style="font-size:11.5px;margin-top:8px;line-height:1.55">${staff
            ? "선도부·선생님은 학번을 바꿔 조회할 수 있어요."
            : `로그인한 계정(${me.studentId}) 기록이에요.`} ${(!staff && me && result && String(me.name || "").trim() && String(me.name).trim() !== String(result.name || "").trim())
              ? h`계정 이름은 <b>${me.name}</b>이고, 기록에는 명렬표 이름 <b>${result.name}</b>으로 나와요. 이름이 다르면 선도부에 알려 주세요.`
              : h`이름은 <b>${result ? result.name : own ? own.name : "—"}</b>으로 표시돼요.`}</p>
          <div class="callout callout-muted mt-16">${icon("lock")}<div>다른 학생의 기록은 보이지 않아요. 선도부와 선생님만 확인합니다.</div></div>`}
        </section>

        <div class="stack-16">
          ${!result ? h`
            <section class="card card-pad">
              ${UI.empty("file", "학번을 입력해 주세요", "벌점과 우산 대여 상태를 한 번에 확인할 수 있어요.")}
            </section>` : h`
            <section class="record-hero">
              <div>
                <div class="kicker">${[result.studentId, resultClass].filter(Boolean).join(" · ")}</div>
                <div class="record-name">${result.name}</div>
                <div class="record-sub">${result.points > 0 ? "확정 벌점 " + result.points + "점" : "확정 벌점 없음"}${waitCount ? " · 부여 대기 " + waitCount + "건" : ""}</div>
              </div>
              <div class="record-score ${result.points > 0 ? "has" : ""}">
                <span class="n">${result.points}</span><span class="l">벌점</span>
              </div>
            </section>
            <div class="grid rec-stats">
              ${UI.stat({ label: "급식선도 부여", value: result.lunch, unit: "회", sub: "확정된 횟수" })}
              ${UI.stat({ label: "아침선도 부여", value: result.morning, unit: "회", sub: "확정된 횟수" })}
              ${UI.stat({ label: "우산", value: umbrella ? umbrella.number + "번" : "없음", sub: umbrella ? (store.umbrellaDueInfo(umbrella).overdue ? "연체 " + store.umbrellaDueInfo(umbrella).overdue + "일" : "대여중") : "대여 기록 없음", tone: umbrella ? "soft-warn" : "" , iconName: "umbrella"})}
            </div>

            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">선생님 최종 부여 완료</h2>
                  <div class="section-desc">선생님이 확인해 확정한 벌점입니다. 나이스에 입력되는 기록과 같아요.</div>
                </div>
                <span class="badge badge-ok"><span class="dot"></span>${granted.length}건 · ${result.points}점</span>
              </div>
              <div class="table-wrap only-wide">
                <table class="table rec-table">
                  <thead><tr><th>날짜</th><th>구분</th><th class="num">횟수</th><th class="num">부여 점수</th><th>상태</th></tr></thead>
                  <tbody>
                    ${granted.length ? granted.map((r) => h`
                      <tr>
                        <td>${U.dateLabel(r.date, true)}</td>
                        <td>${r.type}선도</td>
                        <td class="num">${Number(r.count) || 0}</td>
                        <td class="num t-strong">${Number(r.points) || 0}점</td>
                        <td><span class="badge badge-ok">최종 부여 완료</span></td>
                      </tr>`)
                      : h`<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">아직 선생님이 확정한 벌점이 없어요.</td></tr>`}
                  </tbody>
                </table>
              </div>
              <div class="rec-list">
                ${granted.length ? granted.map((r) => h`
                  <div class="rec-row">
                    <div class="main">
                      <div class="title">${r.type}선도 · ${Number(r.points) || 0}점</div>
                      <div class="sub">${U.dateLabel(r.date, true)} · ${Number(r.count) || 0}회</div>
                    </div>
                    <span class="end"><span class="badge badge-ok">최종 부여 완료</span></span>
                  </div>`)
                  : h`<div class="rec-none">${icon("info")}<span>아직 선생님이 확정한 벌점이 없어요.</span></div>`}
              </div>
            </section>

            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">학생회 선도 기록</h2>
                  <div class="section-desc">선도부가 잡은 기록입니다. 선생님이 확인해 벌점을 부여하기 전까지는 위 “최종 부여 완료”에 들어가지 않아요.</div>
                </div>
                <span class="badge badge-warn"><span class="dot"></span>${waitCount ? "부여 대기 " + waitCount + "건" : "대기 없음"}</span>
              </div>
              <div class="card-body" style="padding-top:6px">
                <div class="rec-sub-head">${icon("sun")}아침선도${waiting.length ? h`<span class="badge badge-warn">${waiting.length}건 · 예정 ${waitPoints}점</span>` : ""}</div>
                ${waiting.length ? waiting.map((r) => h`
                  <div class="list-row" style="padding:10px 0">
                    <div class="main">
                      <div class="title">${r.reason || "아침선도 기록"}</div>
                      <div class="sub">${U.dateLabel(r.createdAt, true)} · 예정 ${Number(r.score) || 0}점</div>
                    </div>
                    <span class="end"><span class="badge badge-warn">선생님 부여 대기</span></span>
                  </div>`)
                  : h`<div class="rec-none">${icon("checkCircle")}<span>선생님 부여를 기다리는 아침선도 기록이 없어요.</span></div>`}

                <div class="rec-sub-head mt-16">${icon("meal")}급식선도${lunchNow > 0 ? h`<span class="badge badge-warn">${lunchNow}회 누적</span>` : ""}</div>
                ${lunchNow > 0 ? h`
                  <div class="list-row" style="padding:10px 0">
                    <div class="main">
                      <div class="title">현재 누적 ${lunchNow}회 · 2회당 1점</div>
                      <div class="sub">${Math.floor(lunchNow / 2)}점 부여 대상${lunchNow % 2 ? ` · ${lunchNow % 2}회는 남아 다음 기록과 합쳐져요` : ""}</div>
                    </div>
                    <span class="end"><span class="badge badge-warn">선생님 부여 대기</span></span>
                  </div>`
                  : h`<div class="rec-none">${icon("checkCircle")}<span>선생님 부여를 기다리는 급식선도 누적이 없어요.</span></div>`}

                ${!waitCount ? h`<div class="callout mt-16">${icon("info")}<div>지금은 대기 중인 기록이 없어요. 선도부가 새 기록을 남기면 이 자리에 “선생님 부여 대기”로 보입니다.</div></div>` : ""}
              </div>
            </section>

            <div class="callout">${icon("info")}<div>기록에 이의가 있으면 선도부나 담임 선생님께 알려주세요. 확인 뒤 잘못된 기록은 지워 드려요.</div></div>`}
        </div>
      </div>
    `;
  };

  /* ============================================================
     학생회 소식
     ============================================================ */
  S.views.notices = function () {
    const filter = S.ui.noticeFilter || "전체";
    const all = store.sortedNotices();
    const council = filter === "학교" ? [] : all;
    const letters = filter === "학생회" ? [] : store.schoolFeed("letter");
    const awards = filter === "학생회" ? [] : store.schoolFeed("award");
    /* 공지 작성은 학생회 임원과 선생님만 — 게스트·일반 학생은 읽기만 한다. */
    const canWrite = store.isCouncilMember() || store.isTeacher();

    const row = ({ id, action, badge, label, title, meta, bookmarked, notice }) => h`
      <article class="ni">
        <button class="ni-main" data-action="${action}" data-arg="${id}" aria-label="${badge.text}${label ? " · " + label : ""} · ${title}">
          <span class="ni-badge ${badge.cls || ""}">${badge.text}</span>
          <span class="ni-body">
            <span class="ni-title">${label ? h`<span class="ni-dept">${label}</span>` : ""}${title}${notice && notice.updatedAt ? h`<span class="ni-edited">수정됨</span>` : ""}</span>
            <span class="ni-meta">${meta}${notice && notice.images && notice.images.length ? h` · 사진 ${notice.images.length}장` : ""}</span>
          </span>
        </button>
        ${notice && notice.images && notice.images.length ? h`
          <button type="button" class="ni-photo" data-action="notice-image-open" data-arg="${id}|0" aria-label="첨부 사진 크게 보기">
            <img src="${notice.images[0]}" alt="${notice.title} 사진">
            ${notice.images.length > 1 ? h`<span class="ni-photo-n">+${notice.images.length - 1}</span>` : ""}
          </button>` : ""}
        <span class="ni-side">
          ${notice && store.canEditNotice(notice) ? h`<button class="ni-edit" data-action="notice-edit" data-arg="${id}" aria-label="공지 수정" title="수정">${icon("edit")}</button>
            <button class="ni-edit ni-del" data-action="notice-del" data-arg="${id}" aria-label="공지 삭제" title="삭제">${icon("trash")}</button>` : ""}
          <button class="ni-book ${bookmarked ? "is-on" : ""}" data-action="notice-bookmark" data-arg="${id}" aria-label="북마크" aria-pressed="${bookmarked ? "true" : "false"}">${icon("bookmark")}</button>
          <button class="ni-go" data-action="${action}" data-arg="${id}" aria-label="열기">${icon("chevronRight")}</button>
        </span>
      </article>`;

    return h`
      <div class="app-screen">
        <div class="app-bar">
          <div class="app-bar-main">
            <h1 class="app-bar-title">공지사항</h1>
            <span class="app-bar-sub">학생회 공지와 학교 공식 소식을 한 곳에</span>
          </div>
          ${canWrite ? h`<button class="btn btn-sm app-bar-action" data-action="notice-compose">${icon("plus")} 공지 작성</button>` : ""}
        </div>

        <div class="chip-row cm-chips">
          ${[["전체", "전체"], ["학생회", "학생회 공지"], ["학교", "가정통신문 · 수상"]].map(([c, label]) => h`<button class="chip chip-sm ${filter === c ? "is-active" : ""}" data-action="notice-filter" data-arg="${c}">${label}</button>`)}
        </div>

        <div class="notice-list">
          ${council.map((n) => {
            const dept = store.dept(n.deptId);
            return row({
              id: n.id,
              action: "notice-view",
              badge: n.pinned ? { text: "중요", cls: "important" } : { text: n.type },
              label: dept ? dept.name : "",
              title: n.title,
              meta: `${store.user(n.authorId)?.name || "학생회"} · ${U.dateLabel(n.date, true)}${n.updatedAt ? " · " + U.dateLabel(n.updatedAt, true) + " 수정" : ""}`,
              bookmarked: store.noticeBookmarked(n.id),
              notice: n,
            });
          })}
          ${!council.length && !letters.length && !awards.length
            ? h`<div class="card card-pad">${UI.empty("megaphone", "아직 올라온 공지가 없어요",
                filter === "학교" ? "학교 홈페이지 소식은 ‘가정통신문 · 수상’ 화면에서 볼 수 있어요." : "학생회가 공지를 올리면 여기에 보여요.")}</div>`
            : (!council.length && filter === "학생회" ? h`<div class="card card-pad">${UI.empty("megaphone", "학생회 공지가 없어요", "학교 소식은 아래에서 볼 수 있어요.")}</div>` : "")}
        </div>

        ${letters.length ? h`
          <div class="ni-sec-head"><span>학교 홈페이지 · 가정통신문</span><span class="line"></span></div>
          <div class="notice-list">
            ${letters.map((n) => row({
              id: n.id,
              action: "school-news-view",
              badge: { text: "가정통신문", cls: "school" },
              title: n.title,
              meta: `${n.no ? n.no + " · " : ""}${U.dateLabel(n.date, true)}`,
              bookmarked: store.noticeBookmarked(n.id),
            }))}
          </div>` : ""}

        ${awards.length ? h`
          <div class="ni-sec-head"><span>학교 홈페이지 · 실기대회 수상</span><span class="line"></span></div>
          <div class="notice-list">
            ${awards.map((n) => row({
              id: n.id,
              action: "school-news-view",
              badge: { text: "수상", cls: "award" },
              label: n.major || "",
              title: n.title,
              meta: [n.result, U.dateLabel(n.date, true)].filter(Boolean).join(" · "),
              bookmarked: store.noticeBookmarked(n.id),
            }))}
          </div>` : ""}

      </div>`;
  };

  /* ── 공용: 공지 상세 모달 ─────────────────────────── */
  S.views.noticeModal = function (id) {
    const n = store.state.studentNotices.find((x) => x.id === id);
    if (!n) return;
    const dept = store.dept(n.deptId);
    const canEdit = store.canEditNotice(n);
    UI.modal({
      title: n.title,
      desc: `${n.type} · ${U.dateLabel(n.date)}${dept ? " · " + dept.name : ""}${n.updatedAt ? " · " + U.dateLabel(n.updatedAt) + " 수정" : ""}`,
      body: h`
        ${n.images && n.images.length ? h`
          <div class="nm-imgs ${n.images.length === 1 ? "is-single" : ""}">
            ${n.images.map((src, i) => h`
              <button type="button" class="nm-img" data-action="notice-image-open" data-arg="${n.id}|${i}" aria-label="사진 ${i + 1} 크게 보기">
                <img src="${src}" alt="${n.title} 사진 ${i + 1}">
              </button>`)}
          </div>` : ""}
        <p style="font-size:13.5px;line-height:1.75;color:var(--ink-2);white-space:pre-line">${n.body}</p>
        <div class="notice-card-foot mt-16">
          ${UI.avatar(store.user(n.authorId), "avatar-xs")}
          <span>${store.user(n.authorId)?.name || "학생회"}</span>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${canEdit ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="notice-del" data-arg="${n.id}">${icon("trash")} 삭제</button>` : ""}
        ${canEdit ? h`<button class="btn" data-action="notice-edit" data-arg="${n.id}">${icon("edit")} 수정</button>` : ""}`,
    });
  };

  /* ============================================================
     학교 소식 — 공식 홈페이지 가정통신문 · 수상내역
     ============================================================ */
  S.views["school-news"] = function () {
    const site = store.schoolSite() || {};
    const letters = store.schoolFeed("letter");
    const awards = store.schoolFeed("award");
    const verified = site.verified ? U.dateLabel(site.verified, true) : "";
    const board = (key, list, title, desc) => h`
      <section class="card">
        <div class="card-head">
          <div>
            <h2 class="section-title">${title}</h2>
            <div class="section-desc">${desc}</div>
          </div>
          <span class="badge badge-neutral">${list.length}건</span>
        </div>
        <div class="card-body sf-list" style="padding-top:4px">
          ${list.length ? list.map(feedRow) : h`<p class="faint" style="font-size:12px">확인된 소식이 없어요.</p>`}
        </div>
      </section>`;
    return h`
      ${UI.pageHead({
        eyebrow: "학교 소식",
        title: "가정통신문 · 수상 소식",
        sub: "서울미술고등학교 공식 홈페이지에 올라온 최근 소식입니다.",
        actions: h`<a class="btn btn-secondary btn-sm" href="${site.url || "https://seoul-art.sen.hs.kr/"}" target="_blank" rel="noopener">${icon("globe")} 학교 홈페이지</a>`,
      })}
      <div class="school-board">
        ${board("letter", letters, "가정통신문", "학부모·학생에게 내려온 안내문을 최신순으로")}
        ${board("award", awards, "실기대회 · 공모전 수상", "전공별 외부 대회 수상 소식")}
      </div>
      <div class="school-source">
        <span class="sso-ic">${icon("school")}</span>
        <div class="sso-body">
          <div class="sso-title">출처 · ${site.name || "서울미술고등학교"}</div>
          <p>${letters.length || awards.length
            ? (verified ? verified + "에 " : "") + "학교 홈페이지 게시판에서 확인한 가정통신문과 수상 소식이에요. 원문과 첨부파일은 학교 홈페이지에서 볼 수 있어요."
            : "지금은 앱에서 확인된 새 소식이 없어요. 아래 게시판에서 바로 볼 수 있어요."}</p>
        </div>
      </div>
      <div class="row gap-8 mt-12" style="flex-wrap:wrap">
        ${site.boards?.letter ? h`<a class="btn btn-secondary btn-sm" href="${site.boards.letter.url}" target="_blank" rel="noopener">${icon("external")} 가정통신문 게시판</a>` : ""}
        ${site.boards?.award ? h`<a class="btn btn-secondary btn-sm" href="${site.boards.award.url}" target="_blank" rel="noopener">${icon("external")} 수상내역 게시판</a>` : ""}
      </div>
    `;
  };

  S.views.schoolNewsModal = function (id) {
    const n = store.schoolFeed().find((x) => x.id === id);
    if (!n) return;
    const site = store.schoolSite() || {};
    const isAward = n.kind === "award";
    const board = isAward ? site.boards?.award : site.boards?.letter;
    UI.modal({
      title: n.title,
      desc: `${isAward ? "실기대회 · 공모전 수상" : "가정통신문"} · ${U.dateLabel(n.date, true)}`,
      body: h`
        <div>
          ${n.no ? UI.kv("문서 번호", n.no) : ""}
          ${isAward && n.major ? UI.kv("전공", n.major) : ""}
          ${isAward && n.result ? UI.kv("수상", n.result) : ""}
          ${UI.kv("게시일", U.dateLabel(n.date, true))}
          ${UI.kv("출처", `${site.name || "서울미술고등학교"} 홈페이지`)}
        </div>
        <p class="mt-12" style="font-size:12px;line-height:1.7;color:var(--gray-70)">
          앱에는 제목과 날짜만 담았습니다. 안내문 본문·첨부파일과 수상자 명단은 원문 게시판에서 확인해 주세요.
        </p>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${board ? h`<a class="btn" href="${board.url}" target="_blank" rel="noopener">${icon("external")} 원문 보기</a>` : ""}`,
    });
  };
})();
;
/* ===== js/views/community.js ===== */
/* ============================================================
   SGMS v2 — 커뮤니티 (익명 게시판)
   목록: 검색 · 글쓰기 · 카드 목록 / 상세: 본문 · 댓글 · 하단 댓글 바
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const CATS = ["전체", "자유", "질문", "정보"];

  function titleOf(p) {
    const t = String(p.title || "").trim();
    if (t) return t;
    /* 제목 없이 저장된 예전 글도 빈 카드로 보이지 않게 첫 줄을 제목처럼 쓴다. */
    const first = String(p.body || "").split("\n")[0].trim();
    return first.slice(0, 44) || "제목 없음";
  }

  function previewOf(p) {
    const body = String(p.body || "").replace(/\s+/g, " ").trim();
    const title = titleOf(p);
    const rest = body.startsWith(title) ? body.slice(title.length).replace(/^[\s?!.,·…~]+/, "").trim() : body;
    return (rest || body).slice(0, 70);
  }

  function countComments(p) {
    return (p.comments || []).filter((c) => !c.hidden).length;
  }

  function canModerate() {
    return store.canModerate();
  }

  function postCard(p) {
    const mine = store.isMyPost(p);
    const bookmarked = store.postBookmarked(p);
    return h`
      <article class="post-card ${p.hidden ? "is-review" : ""}" data-action="community-open" data-arg="${p.id}" role="button" tabindex="0">
        <div class="pc-top">
          <span class="pc-cat"><b>${p.category}</b> · ${mine ? "내 글" : "익명"}</span>
          <button class="pc-book ${bookmarked ? "is-on" : ""}" data-action="community-bookmark" data-arg="${p.id}"
            aria-label="북마크" aria-pressed="${bookmarked ? "true" : "false"}">${icon("bookmark")}</button>
        </div>
        <h3 class="pc-title">${titleOf(p)}</h3>
        ${previewOf(p) ? h`<p class="pc-ex">${previewOf(p)}</p>` : ""}
        ${p.hidden ? h`<span class="pc-review">신고 누적으로 검토 중</span>` : ""}
        <div class="pc-foot">
          <span class="pc-stat">${icon("eye")}${p.views || 0}</span>
          <span class="pc-stat">${icon("chat")}${countComments(p)}</span>
          <span class="pc-stat ${store.postLiked(p) ? "is-liked" : ""}">${icon("heart")}${p.likes}</span>
          <span class="pc-time">${U.relative(p.at)}</span>
        </div>
      </article>`;
  }

  /* ============================================================
     목록
     ============================================================ */
  S.views.community = function () {
    /* 커뮤니티는 승인된 재학생만 쓰는 공간이다(게스트도 열람 불가).
       승인 대기·가입 거부·비로그인은 상태별 안내로 막는다. */
    const gate = S.views.approvedGate({ title: "커뮤니티" });
    if (gate != null) return gate;
    const cat = S.ui.communityCat || "전체";
    const q = (S.ui.communityQuery || "").trim().toLowerCase();
    const all = store.visiblePosts();
    const list = all
      .filter((p) => cat === "전체" || p.category === cat)
      .filter((p) => !q || (titleOf(p) + " " + p.body).toLowerCase().includes(q));

    return h`
      <div class="app-screen">
        <div class="app-bar">
          <div class="app-bar-main">
            <h1 class="app-bar-title">커뮤니티</h1>
            <span class="app-bar-sub">이름 없이 이야기해요</span>
          </div>
          <button class="pill-btn" data-action="community-compose">${icon("pen")} 글쓰기</button>
        </div>

        <div class="search-bar">
          ${icon("search")}
          <input id="cmSearch" class="search-input" placeholder="게시글 검색..." value="${S.ui.communityQuery || ""}"
            autocomplete="off" data-filter="community" aria-label="게시글 검색">
        </div>

        <div class="chip-row cm-chips">
          ${CATS.map((c) => h`<button class="chip chip-sm ${cat === c ? "is-active" : ""}" data-action="community-cat" data-arg="${c}">
            ${c}${c === "전체" ? h`<span class="count">${all.length}</span>` : ""}</button>`)}
        </div>

        <div class="post-list">
          ${list.length
            ? list.map(postCard)
            : h`<div class="card card-pad">${UI.empty("chat", q ? "검색 결과가 없어요" : "아직 글이 없어요", q ? "다른 낱말로 찾아보세요." : "첫 번째 이야기를 남겨보세요.")}</div>`}
        </div>

        <p class="app-foot-note">${icon("shield")}신고 3회면 인권부 검토로 넘어가요. 개인정보·욕설은 자동으로 가려집니다.</p>
      </div>`;
  };

  /* ============================================================
     상세
     ============================================================ */
  S.views.communityPost = function (id) {
    /* 글 상세(댓글·좋아요·신고)도 승인된 재학생만. */
    const gate = S.views.approvedGate({ title: "커뮤니티" });
    if (gate != null) return gate;
    const p = store.post(id);
    if (!p) {
      return h`${UI.pageHead({ title: "글을 찾을 수 없어요" })}
        <div class="card card-pad">${UI.empty("chat", "삭제되었거나 숨겨진 글이에요", "목록으로 돌아가 다시 확인해 주세요.", `<a class="btn btn-secondary" href="#/community">커뮤니티로</a>`)}</div>`;
    }
    const comments = (p.comments || []).filter((c) => !c.hidden);
    const moderation = canModerate();
    const anon = S.ui.commentAnon !== false;
    const mine = store.isMyPost(p);
    const bookmarked = store.postBookmarked(p);
    const liked = store.postLiked(p);

    return h`
      <div class="app-screen post-detail">
        <div class="pd-bar">
          <a class="pd-back" href="#/community">${icon("chevronLeft")} 뒤로가기</a>
          <div class="pd-acts">
            <button class="pd-act ${bookmarked ? "is-on" : ""}" data-action="community-bookmark" data-arg="${p.id}" aria-label="북마크">${icon("bookmark")}</button>
            <button class="pd-act" data-action="community-hide" data-arg="${p.id}">숨기기</button>
            ${store.canDeletePost(p) ? h`<button class="pd-act danger" data-action="community-delete" data-arg="${p.id}">삭제</button>` : ""}
            <button class="pd-act danger" data-action="community-report" data-arg="${p.id}">신고하기</button>
            <button class="pd-act danger" data-action="community-block" data-arg="${p.id}">차단</button>
          </div>
        </div>

        <div class="pd-cat">${p.category}${mine ? " · 내 글" : ""}</div>
        <h1 class="pd-title">${titleOf(p)}</h1>
        <div class="pd-meta">${mine ? "내가 쓴 글" : "익명"} · ${p.views || 0} 조회 · ${U.dateLabel(p.at, true)} ${U.timeLabel(p.at)}</div>

        <div class="pd-body">${p.body || "가려진 내용이 있어 본문을 보여 드릴 수 없어요."}</div>

        <button class="like-pill ${liked ? "is-on" : ""}" data-action="community-like" data-arg="${p.id}">
          ${icon("heart")} 좋아요 ${p.likes}
        </button>

        ${moderation ? h`
          <div class="pd-mod">
            <span class="pd-mod-label">${icon("shield")}인권부 도구</span>
            <button class="btn btn-ghost btn-sm" data-action="moderate" data-arg="${p.id}|hide">숨김</button>
            <button class="btn btn-ghost btn-sm" data-action="moderate" data-arg="${p.id}|delete">삭제</button>
            ${p.reports ? h`<span class="faint" style="font-size:11px">신고 ${p.reports}회${p.lastReport ? " · " + p.lastReport : ""}</span>` : ""}
          </div>` : ""}

        <div class="pd-divider"></div>
        <h2 class="pd-comments-head">댓글 ${comments.length}</h2>

        <div class="cm-list">
          ${comments.length ? comments.map((c) => h`
            <div class="cm-row">
              <div class="cm-row-head">
                <b>${c.nick}</b>
                <span class="cm-row-time">${U.dateLabel(c.at, true)} ${U.timeLabel(c.at)}</span>
                <span class="cm-row-acts">
                  <button data-action="comment-hide" data-arg="${p.id}|${c.id}">숨기기</button>
                  <button data-action="comment-report" data-arg="${p.id}|${c.id}">신고</button>
                  <button data-action="comment-block" data-arg="${p.id}|${c.id}" class="danger">차단</button>
                </span>
              </div>
              <p class="cm-row-body">${c.body}</p>
              <button class="cm-reply" data-action="comment-reply" data-arg="${p.id}|${c.nick}">${icon("chat")} 답글 쓰기</button>
            </div>`) : h`<p class="cm-empty">첫 댓글을 남겨보세요.</p>`}
        </div>

        <div class="comment-bar">
          <label class="anon-switch ${anon ? "" : "is-off"}" title="${anon ? "익명으로 남기기" : "이름을 보여 주고 남기기"}">
            <input type="checkbox" id="cmAnon" ${anon ? "checked" : ""}>
            <span class="as-track"><span class="as-knob"></span></span>
            <span class="as-label">${anon ? "익명으로 남기기" : `${store.me()?.name || "내 이름"} · 이름 보이기`}</span>
          </label>
          <input class="comment-input" id="commentBody" maxlength="200" placeholder="댓글을 입력하세요..." autocomplete="off">
          <button class="btn btn-sm comment-send" data-action="comment-submit" data-arg="${p.id}">등록</button>
        </div>
      </div>`;
  };

  /* ============================================================
     글쓰기 모달
     ============================================================ */
  S.views.communityCompose = function () {
    UI.modal({
      title: "글쓰기",
      desc: "이름 없이 올라갑니다. 개인정보·욕설은 자동으로 가려져요.",
      body: h`
        <div class="chip-row">
          ${["자유", "질문", "정보"].map((c) => h`<button class="chip chip-sm ${S.ui.communityWriteCat === c ? "is-active" : ""}" data-action="community-write-cat" data-arg="${c}">${c}</button>`)}
        </div>
        <div class="field mt-12">
          <label class="label" for="cmTitle">제목</label>
          <input class="input" id="cmTitle" maxlength="60" placeholder="예: 금요일 5교시 시간표 바뀐 것 같은데 아는 사람?" autocomplete="off">
        </div>
        <div class="field">
          <label class="label" for="cmBody">내용</label>
          <textarea class="textarea" id="cmBody" maxlength="400" style="min-height:120px" placeholder="하고 싶은 이야기를 적어 주세요."></textarea>
          <div class="helper"><span id="cmCount">0</span>/400자 · 신고 3회면 인권부 검토로 넘어가요.</div>
        </div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="community-post">올리기</button>`,
    });
  };

  S.views.commentModal = function (postId) {
    const p = store.post(postId);
    if (!p) return;
    S.router.go("community/" + postId);
  };
})();
;
/* ===== js/views/council.js ===== */
/* ============================================================
   SGMS v2 — 학생회 워크스페이스 홈 · 결재함
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.views = S.views || {};

  /* 학생회 일정 한 줄 — 기존 SGMS 일정의 제목·장소·담당·메모를 그대로 보여 준다. */
  function scheduleRow(e, { past = false, withWeekday = false, showTag = true } = {}) {
    const d = new Date(e.date);
    const meta = [
      withWeekday ? "일월화수목금토"[d.getDay()] + "요일" : "",
      e.owner ? "담당 " + e.owner : "",
      e.place || "",
      e.memo || "",
    ].filter(Boolean).join(" · ") || "학생회 공통";
    return h`
      <div class="event-row">
        <div class="event-date"><span class="d">${d.getDate()}</span><span class="m">${d.getMonth() + 1}월</span></div>
        <div class="event-body">
          <div class="event-title">${e.title}</div>
          <div class="event-meta">${meta}</div>
        </div>
        ${showTag ? h`<span class="badge ${past ? "badge-neutral" : "badge-info"}">${past ? "지난 일정" : U.dday(e.date)}</span>` : ""}
      </div>`;
  }

  const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
  const pad2 = (n) => String(n).padStart(2, "0");

  /* 학사일정 — 학교 기본 일정(기간 일정이면 그 사이 날짜 모두에 걸어 둠) */
  const schoolSpan = (e) => {
    const a = String(e.start).slice(0, 10);
    const b = String(e.end).slice(0, 10);
    return a === b ? "" : `${Number(a.slice(5, 7))}/${Number(a.slice(8, 10))}–${Number(b.slice(5, 7))}/${Number(b.slice(8, 10))}`;
  };

  /* 급식선도 당번 — 근무 일정의 A~H조 편성에서 가져오되, 급식이 없는 날은 비운다(duty.js 규칙). */
  function dutyOn(dateKey) {
    const duty = S.duty.dutyOn(dateKey);
    return duty && duty.serving ? duty : null;
  }

  function monthCursor() {
    if (!S.ui.csMonth) {
      const now = new Date();
      S.ui.csMonth = { year: now.getFullYear(), month: now.getMonth() };
    }
    return S.ui.csMonth;
  }

  /* 날짜 창 — 통합 일정 창(학사일정 · 급식선도 당번 · 학생회 일정 + 등록·수정·삭제)으로 넘긴다. */
  S.views.scheduleDayModal = function (dateKey) {
    S.views.dayScheduleModal(dateKey, { context: "council" });
  };

  S.views.councilSchedule = function () {
    const me = store.me();
    if (!me) {
      S.router.go("login", { replace: true });
      return "";
    }
    if (me.status === "pending") return S.views.pendingScreen();
    if (!store.isCouncilMember()) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "학생회 일정", sub: "승인된 학생회 임원만 열 수 있어요." })}
        <div class="card card-pad">${UI.empty("lock", "아직 학생회 임원이 아니에요", "학생회 소속이라면 가입할 때 부서를 선택하거나, 관리자에게 부서 배정을 요청해 주세요.", `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
    }

    const all = store.councilEvents();
    const schoolAll = store.schoolSchedule();
    const todayKey = U.ymd(new Date());
    const cur = monthCursor();
    const cells = U.monthMatrix(cur.year, cur.month);
    const inThisMonth = (iso) => {
      const d = new Date(String(iso).slice(0, 10) + "T00:00:00");
      return d.getFullYear() === cur.year && d.getMonth() === cur.month;
    };
    const monthCount = all.filter((e) => inThisMonth(e.date)).length;
    const schoolMonthCount = schoolAll.filter((e) => inThisMonth(e.start) || inThisMonth(e.end) || (String(e.start) < `${cur.year}-${pad2(cur.month + 1)}-01` && String(e.end) > `${cur.year}-${pad2(cur.month + 1)}-31`)).length;
    const byDate = {};
    all.forEach((e) => {
      (byDate[e.date] = byDate[e.date] || []).push(e);
    });
    /* 학사일정 레이어 — 기간 일정은 걸친 날짜 전부에 캐칩을 그린다. */
    const schoolByDate = {};
    schoolAll.forEach((e) => {
      const a = new Date(String(e.start).slice(0, 10) + "T00:00:00");
      const b = new Date(String(e.end).slice(0, 10) + "T00:00:00");
      for (let d = a; d <= b; d = U.addDays(d, 1)) {
        const key = U.ymd(d);
        (schoolByDate[key] = schoolByDate[key] || []).push(e);
      }
    });

    /* 다가오는 일정 — 학사일정과 학생회 일정을 날짜 순으로 섮는다. */
    const upcomingSchool = schoolAll
      .map((e) => ({ kind: "school", e, date: String(e.end).slice(0, 10) >= todayKey ? (String(e.start).slice(0, 10) < todayKey ? todayKey : String(e.start).slice(0, 10)) : null }))
      .filter((x) => x.date && x.date >= todayKey)
      .sort((a, b) => a.date.localeCompare(b.date));
    const upcomingCouncil = all.filter((e) => e.date >= todayKey).map((e) => ({ kind: "council", e, date: e.date }));
    const upcoming = [...upcomingSchool, ...upcomingCouncil].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
    const past = all.filter((e) => e.date < todayKey).reverse().slice(0, 3);

    return h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스 · 일정",
        title: "학생회 일정",
        sub: "학사일정(학교 기본)과 급식선도 당번 위에 학생회 일정을 얹어 함께 봅니다. 학생회 일정만 추가·수정·삭제할 수 있어요.",
        actions: h`
          <a class="btn btn-secondary btn-sm" href="#/calendar">${icon("calendar")} 학사일정 전체</a>
          <button class="btn btn-sm" data-action="cs-new">${icon("plus")} 새 일정</button>`,
      })}

      <section class="cal-card">
        <div class="cal-nav">
          <button class="cal-nav-btn" data-action="cs-month" data-arg="-1" aria-label="이전 달">‹</button>
          <div class="cal-month">
            <b>${cur.year}. ${pad2(cur.month + 1)}</b>
            <span class="badge badge-neutral">학사 ${schoolMonthCount} · 학생회 ${monthCount}</span>
          </div>
          <div class="row gap-6">
            <button class="cal-today-btn" data-action="cs-today">오늘</button>
            <button class="cal-nav-btn" data-action="cs-month" data-arg="1" aria-label="다음 달">›</button>
          </div>
        </div>
        <div class="cal-week">
          ${WEEK.map((w, i) => h`<span class="cal-wd ${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</span>`)}
        </div>
        <div class="cal-grid is-layered">
          ${cells.map(({ date, inMonth }) => {
            const key = U.ymd(date);
            const items = byDate[key] || [];
            const schoolItems = schoolByDate[key] || [];
            const isToday = key === todayKey;
            const wd = date.getDay();
            const duty = dutyOn(key);
            const total = items.length + schoolItems.length + (duty ? 1 : 0);
            const shown = [];
            if (schoolItems.length) shown.push({ kind: "school", e: schoolItems[0] });
            if (duty) shown.push({ kind: "duty", duty });
            items.slice(0, Math.max(0, 2 - shown.length)).forEach((e) => shown.push({ kind: "council", e }));
            return h`
              <button class="cal-cell ${inMonth ? "" : "is-out"} ${isToday ? "is-today" : ""} ${total ? "has-event" : ""} ${schoolItems.length ? "has-school" : ""}"
                data-action="cs-day" data-arg="${key}" aria-label="${date.getMonth() + 1}월 ${date.getDate()}일 · 학사 ${schoolItems.length}건 · 급식 ${duty ? 1 : 0}건 · 학생회 ${items.length}건">
                <span class="cal-d ${wd === 0 ? "sun" : wd === 6 ? "sat" : ""}">${date.getDate()}</span>
                ${shown.map(({ kind, e, duty: d }) => (kind === "school"
                  ? h`<span class="cal-chip is-school" title="학사일정 · ${e.title}">${e.title}</span>`
                  : kind === "duty"
                    ? h`<span class="cal-chip is-duty" title="급식선도 ${d.team} · ${d.members.map((m) => m.name).join(" ") || "조원 미배정"}">${d.team}</span>`
                    : h`<span class="cal-chip ${e.place ? "" : "is-plain"}" title="학생회 일정 · ${e.title}">${e.title}</span>`))}
                ${total > shown.length ? h`<span class="cal-more">+${total - shown.length}</span>` : ""}
              </button>`;
          })}
        </div>
        <div class="cal-legend">
          <span><i class="lg-dot is-school"></i>학사일정</span>
          <span><i class="lg-dot is-duty"></i>급식선도 당번 <span class="cal-lock-note">(자동)</span></span>
          <span><i class="lg-dot is-council"></i>학생회 일정</span>
          <span><i class="lg-dot is-today"></i>오늘</span>
          <span class="cal-help">${icon("info")} 칸을 누르면 그날 일정을 봐요</span>
        </div>
      </section>

      <div class="sec-head mt-24">
        <div><h2>다가오는 일정</h2><div class="sec-sub">학사일정과 학생회 일정을 날짜 순으로 모아 보여 드려요.</div></div>
        <span class="badge badge-neutral">${upcoming.length}건 예정</span>
      </div>
      <div class="cs-upcoming">
        ${upcoming.length ? upcoming.map(({ kind, e, date }) => {
          const d = new Date(date + "T00:00:00");
          if (kind === "school") {
            return h`
              <button class="cs-up-item is-school" data-action="cs-jump" data-arg="${date}">
                <span class="cs-up-date is-school"><b>${d.getDate()}</b><span>${d.getMonth() + 1}월</span></span>
                <span class="cs-up-body">
                  <span class="cs-up-title">${e.title}</span>
                  <span class="cs-up-meta">${[e.category, e.desc].filter(Boolean).join(" · ") || "학사일정"}</span>
                </span>
                <span class="badge badge-danger">학사</span>
              </button>`;
          }
          return h`
            <button class="cs-up-item" data-action="cs-jump" data-arg="${e.date}">
              <span class="cs-up-date"><b>${d.getDate()}</b><span>${d.getMonth() + 1}월</span></span>
              <span class="cs-up-body">
                <span class="cs-up-title">${e.title}</span>
                <span class="cs-up-meta">${[e.time, e.place, e.owner ? "담당 " + e.owner : ""].filter(Boolean).join(" · ") || "학생회 공통"}</span>
              </span>
              <span class="badge badge-info">${U.dday(e.date)}</span>
            </button>`;
        }) : h`<div class="card card-pad">${UI.empty("calendar", "예정된 일정이 없어요", "위 달력에서 날짜를 고르고 첫 일정을 등록해 보세요.")}</div>`}
      </div>

      ${past.length ? h`
        <div class="sec-head mt-24"><div><h2>지난 일정</h2><div class="sec-sub">최근 3건</div></div></div>
        <div class="cs-upcoming is-past">
          ${past.map((e) => {
            const d = new Date(e.date + "T00:00:00");
            return h`
              <button class="cs-up-item" data-action="cs-jump" data-arg="${e.date}">
                <span class="cs-up-date"><b>${d.getDate()}</b><span>${d.getMonth() + 1}월</span></span>
                <span class="cs-up-body">
                  <span class="cs-up-title">${e.title}</span>
                  <span class="cs-up-meta">${[e.time, e.place, e.owner ? "담당 " + e.owner : ""].filter(Boolean).join(" · ") || "학생회 공통"}</span>
                </span>
                <span class="badge badge-neutral">지난 일정</span>
              </button>`;
          })}
        </div>` : ""}
    `;
  };

  /* 학생회 홈 상단 인사 히어로 — 학생 홈 머리글의 “교표 + 이름 인사”를
     학생회 공간의 히어로로 키웠다. 카드 오른쪽 아래에 교표를 옅게 깔고,
     앞에는 오늘 날짜·이름 인사·직책/부서 칩만 둔다. */
  function councilHero({ me, dept, isReadOnly, pendingCount }) {
    const teacher = store.isTeacher();
    const role = store.roleDisplay(me);
    const second = teacher ? me.position : dept ? dept.name : "";
    const sub = isReadOnly
      ? "지난 학년도 기록을 읽기 전용으로 보고 있어요."
      : teacher
        ? "오늘의 선도 기록과 부서별 결재를 한자리에서 확인하세요."
        : "모든 부서가 함께 보는 일정과 오늘의 선도를 모았어요.";
    return h`
      <section class="ch-hero council-shared" aria-label="학생회 홈 인사">
        <img class="ch-watermark" src="assets/sahs-emblem.png" alt="" aria-hidden="true" draggable="false">
        <div class="ch-main">
          <span class="ch-mark"><img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표" draggable="false"></span>
          <div class="ch-text">
            <div class="ch-eyebrow">${U.dateFull(new Date())} · 학생회 워크스페이스</div>
            <h1 class="ch-greet">${me.name} 님, 안녕하세요!</h1>
            <div class="ch-chips">
              <span class="ch-chip is-role">${role}</span>
              ${second ? h`<span class="ch-chip" ${dept && !teacher ? h`data-dept="${dept.id}"` : ""}><span class="ch-dot"></span>${second}</span>` : ""}
              ${isReadOnly ? h`<span class="ch-chip is-quiet">${store.state.meta.viewYear}학년도 기록</span>` : ""}
            </div>
            <p class="ch-sub">${sub}</p>
          </div>
        </div>
        ${store.canApprove() && pendingCount ? h`
          <div class="ch-actions">
            <a class="btn btn-sm" href="#/admin/approvals">${icon("userPlus")} 가입 승인 ${pendingCount}건</a>
          </div>` : ""}
      </section>`;
  }

  S.views.council = function () {
    const me = store.me();
    if (!me) {
      S.router.go("login", { replace: true });
      return "";
    }
    if (me.status === "pending") return S.views.pendingScreen();
    if (!store.isCouncilMember()) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "학생회 워크스페이스", sub: "승인된 학생회 임원만 열 수 있어요." })}
        <div class="card card-pad">${UI.empty("lock", "아직 학생회 임원이 아니에요", "학생회 소속이라면 가입할 때 부서를 선택하거나, 관리자에게 부서 배정을 요청해 주세요.", `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
    }
    if (me.status === "rejected") return S.views.rejectedScreen();

    const st = store.state;
    /* 가입 승인 배지 — 관리자 콘솔 승인 대기 탭과 같은 수(신규 + 재신청). */
    const pendingCount = store.reviewQueueCount();
    const myDept = store.dept(me.deptId);
    const isReadOnly = store.isReadOnly();
    const canWrite = !isReadOnly && !store.isTeacher();
    const today = U.ymd(new Date());
    const todayRecords = st.seondo.records.filter((r) => r.date === today);
    /* 학생회 일정 — 기존 SGMS 웹(schedule_events)에서 그대로 옮긴 실제 일정.
       예정된 일정이 있으면 그것부터, 없으면 최근 지난 일정을 보여 준다. */
    const schedule = store.councilEventsSplit();
    const shownEvents = schedule.upcoming.length
      ? schedule.upcoming.slice(0, 4)
      : schedule.past.slice(0, 4);
    const dutyPlan = S.duty.todayPlan();
    const lunch = dutyPlan.lunch;
    const lunchWho = lunch.members.length
      ? lunch.members.map((m) => m.name).join(" · ")
      : lunch.grade + "학년 · 2명";
    const nextLunch = dutyPlan.nextServing;
    const canAll = store.canViewAll();

    return h`
      ${councilHero({ me, dept: myDept, isReadOnly, pendingCount })}
      ${isReadOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${st.meta.viewYear}학년도 기록을 읽기 전용으로 보고 있어요. 새 기록은 지금 학년도에서만 남길 수 있습니다.</div><button class="btn btn-secondary btn-sm" data-action="year-current">${st.meta.currentYear}학년도로</button></div>` : ""}

      <div class="stack-16 council-shared">
          <a class="cq-btn is-meal is-wide is-hero" href="#/council/lunch">
            <img class="cq-watermark" src="assets/sahs-emblem.png" alt="" aria-hidden="true" draggable="false">
            <span class="cq-ic">${icon("meal")}</span>
            <span class="cq-text">
              <span class="cq-today">${lunch.serving ? "오늘 " + lunch.pair : lunch.weekend ? "주말 · 다음 수업일" : "급식 없음"}</span>
              <b>급식선도</b>
              <em>${lunch.serving
                ? `${lunch.start} – ${lunch.end} · ${lunchWho}`
                : `${lunch.mealNote ? lunch.mealNote + " · " : ""}오늘은 급식선도가 없어요.${nextLunch ? ` 다음은 ${Number(nextLunch.date.slice(5, 7))}/${Number(nextLunch.date.slice(8, 10))} ${nextLunch.pair}` : " 다음 수업일에 다시 열립니다."}`}</em>
            </span>
            <span class="cq-go"><span>기록하기</span>${icon("arrowRight")}</span>
          </a>
          <section class="card">
            <div class="card-head">
              <div><h2 class="section-title">학생회 일정</h2><div class="section-desc">학사일정을 바탕에 깔고 그 위에 학생회 일정을 얹어 함께 봅니다.</div></div>
              <a class="sec-link" href="#/council/schedule">전체 ${icon("chevronRight")}</a>
            </div>
            <div class="card-body" style="padding-top:6px">
              ${shownEvents.length
                ? shownEvents.map((e) => scheduleRow(e, { past: !schedule.upcoming.length }))
                : UI.empty("calendar", "등록된 학생회 일정이 없어요", "새 일정이 잡히면 여기에 가장 먼저 보여요.")}
            </div>
            <div class="panel-foot">
              <span class="faint" style="font-size:11px">학생회 일정 ${store.councilEvents().length}건</span>
              <span class="grow"></span>
              <a class="sec-link" href="#/council/schedule">학생회 일정 전체 ${icon("arrowRight")}</a>
            </div>
          </section>

          ${S.duty.widgets.todayCard()}
        </div>
    `;
  };

  /* ============================================================
     선생님 · 관리자 결재함
     표시 순서는 정해 둔 그대로 고정한다 —
     ① 기획안 → ② 예산안 → ③ 포스터 → ④ 체육대회 보고서.
     검토 대기 · 처리 완료 어느 탭에서든 섹션을 이 순서로 놓는다.
     ============================================================ */
  const REVIEW_ORDER = ["proposal", "order", "poster", "sports"];

  function reviewSectionHead(title, sub, count) {
    return h`
      <div class="sec-head mt-20">
        <div><h2>${title}</h2><div class="sec-sub">${sub}</div></div>
        <span class="badge badge-neutral">${count}건</span>
      </div>`;
  }

  /* ① 기획안 카드 — 보기 · 문서 내려받기(.doc) · 인쇄 · 승인/수정 요청 */
  function proposalReviewCard(p) {
    const owner = store.user(p.ownerId);
    const dept = store.dept(p.deptId);
    /* 빈 값(장소 미정 등)은 빼고 점(·)으로 잇는다 — 끝에 · 가 남지 않게. */
    const meta = [
      dept?.name || "기획부",
      owner?.name || "—",
      `${U.dateLabel(p.eventDate, new Date(p.eventDate).getFullYear() !== new Date().getFullYear())} ${U.dday(p.eventDate)}`.trim(),
      p.place,
    ].filter((t) => String(t || "").trim());
    return h`
      <article class="review-card">
        <div class="review-top">
          <div>
            <div class="row gap-8" style="flex-wrap:wrap">
              <h3 class="review-title">${p.title}</h3>
              ${UI.badge(p.status === "submitted" ? "submitted" : p.status === "approved" ? "approvedDoc" : p.status === "revision" ? "revision" : "draft")}
            </div>
            <div class="review-meta">
              ${meta.map((t, i) => h`${i ? h`<span class="dot-sep">·</span>` : ""}<span>${t}</span>`)}
            </div>
          </div>
          <a class="btn btn-secondary btn-sm" href="#/dept/planning/${p.id}">기획서 보기</a>
        </div>
        ${String(p.summary || "").trim() ? h`<p class="review-summary">${p.summary}</p>` : ""}
        ${p.feedback.length ? h`
          <div class="fb-inline">
            <b>최근 피드백</b>
            <span>${p.feedback[p.feedback.length - 1].text}</span>
          </div>` : ""}
        <div class="review-foot">
          <span class="faint" style="font-size:11px">${p.submittedAt ? U.relative(p.submittedAt) + " 제출" : "임시 저장"}</span>
          <span class="grow"></span>
          <button class="btn btn-secondary btn-sm" data-action="proposal-doc" data-arg="${p.id}">${icon("download")} 파일 저장</button>
          <button class="btn btn-secondary btn-sm" data-action="doc-print-sheet" data-arg="proposal|${p.id}">${icon("file")} 인쇄 / PDF</button>
          ${p.status === "submitted" ? h`
            <button class="btn btn-secondary btn-sm" data-action="proposal-review" data-arg="${p.id}|revision">수정 요청</button>
            <button class="btn btn-sm" data-action="proposal-review" data-arg="${p.id}|approved">승인</button>`
            : p.status === "draft" ? ""
            : h`<span class="badge badge-neutral">처리 완료</span>`}
        </div>
      </article>`;
  }

  /* ② 예산안 카드 — 엑셀용 CSV · 인쇄 · 검토(승인 / 수정 요청) */
  function orderReviewCard(rep) {
    const pr = rep.proposalId ? store.proposal(rep.proposalId) : null;
    const st = store.orderStatus(rep);
    const [label, , tone] = store.submissionStatus("order", st);
    const rows = rep.rows || [];
    const last = (rep.feedback || []).filter((f) => String(f.text || "").trim()).slice(-1)[0];
    const meta = [
      "총무부",
      `품목 ${rows.length}개`,
      `총액 ${U.won(store.orderReportTotal(rep))}원`,
      pr ? `연결 기획안 ${pr.title}` : "",
    ].filter(Boolean);
    return h`
      <article class="review-card" data-kind="order">
        <div class="review-top">
          <div>
            <div class="row gap-8" style="flex-wrap:wrap">
              <h3 class="review-title">${store.orderTitle(rep)}</h3>
              <span class="badge ${tone}">${label}</span>
            </div>
            <div class="review-meta">
              <span>${meta[0]}</span>
              ${meta.slice(1).map((t) => h`<span class="dot-sep">·</span><span>${t}</span>`)}
            </div>
          </div>
          <button class="btn btn-secondary btn-sm" data-action="budget-open-report" data-arg="${rep.id}">예산안 열기</button>
        </div>
        ${rows.length ? h`
          <div class="orpt-mini mt-8">
            ${rows.slice(0, 4).map((r, i) => h`
              <span class="orpt-mini-item">${i + 1}. ${r.name || "이름 없음"}${r.option ? " · " + r.option : ""} × ${U.won(r.qty)} · ${U.won(store.orderRowTotal(r))}원</span>`)}
            ${rows.length > 4 ? h`<span class="faint" style="font-size:11px">외 ${rows.length - 4}개 항목</span>` : ""}
          </div>` : h`<p class="faint" style="font-size:11.5px">아직 담긴 항목이 없어요.</p>`}
        ${last ? h`
          <div class="fb-inline">
            <b>최근 피드백</b>
            <span>${last.text}</span>
          </div>` : ""}
        <div class="review-foot">
          <span class="faint" style="font-size:11px">${rep.submittedAt ? U.relative(rep.submittedAt) + " 제출" : U.relative(rep.updatedAt) + " 수정"}</span>
          <span class="grow"></span>
          <button class="btn btn-secondary btn-sm" data-action="order-csv" data-arg="${rep.id}">${icon("download")} 엑셀 (CSV)</button>
          <button class="btn btn-secondary btn-sm" data-action="doc-print-sheet" data-arg="order|${rep.id}">${icon("file")} 인쇄 / PDF</button>
          ${st === "submitted" ? h`
            <button class="btn btn-secondary btn-sm" data-action="order-review" data-arg="${rep.id}|revision">수정 요청</button>
            <button class="btn btn-sm" data-action="order-review" data-arg="${rep.id}|approved">승인</button>`
            : st === "draft" ? ""
            : h`<span class="badge badge-neutral">처리 완료</span>`}
        </div>
      </article>`;
  }

  /* ③ 포스터 — 처리 완료된 포스터 한 줄. 문예부·홍보부 화면처럼 실제 포스터 썸네일을 함께 보여 준다. */
  function posterReviewRow(p) {
    const author = store.user(p.requestedBy || p.designerId);
    const ok = p.status === "approved" || p.status === "final";
    return h`
      <div class="list-row review-row">
        <span class="review-poster-thumb">${p.image ? h`<img src="${p.image}" alt="${p.title || "포스터"} 썸네일">` : (S.posterArt ? S.posterArt(p) : h`<span class="review-poster-none">${icon("palette")}</span>`)}</span>
        <div class="main">
          <div class="title">${p.title || "이름 없는 포스터"}</div>
          <div class="sub">${[p.event || "행사 미지정", author?.name || "—", p.reviewedAt ? U.relative(p.reviewedAt) + " 결재" : ""].filter(Boolean).join(" · ")}</div>
        </div>
        <div class="end">
          <span class="badge ${ok ? "badge-ok" : "badge-danger"}">${ok ? "승인" : "반려"}</span>
          <button class="btn btn-secondary btn-sm" data-action="poster-download" data-arg="${p.id}">${icon("download")} 내려받기</button>
          <button class="btn btn-secondary btn-sm" data-action="poster-view" data-arg="${p.id}">보기</button>
        </div>
      </div>`;
  }

  /* ④ 체육대회 보고서 한 줄 */
  function sportsReviewRow(r, { waiting = false } = {}) {
    const ok = r.status === "approved";
    return h`
      <div class="list-row review-row">
        <span class="mini-dept-ic" style="width:30px;height:30px" data-dept="sports">${icon("doc")}</span>
        <div class="main">
          <div class="title">${r.title}</div>
          <div class="sub">${[U.dateLabel(r.date), r.place, (r.order || []).length + "단계", (r.events || []).length + "종목"].filter(Boolean).join(" · ")}</div>
        </div>
        <div class="end">
          ${waiting ? "" : h`<span class="badge ${ok ? "badge-ok" : "badge-warn"}">${ok ? "승인" : "수정 요청"}</span>`}
          <button class="btn btn-secondary btn-sm" data-action="sports-report-html" data-arg="${r.id}">${icon("download")} 파일 저장</button>
          <button class="btn btn-secondary btn-sm" data-action="doc-print-sheet" data-arg="sports|${r.id}">${icon("file")} 인쇄 / PDF</button>
          <button class="btn btn-secondary btn-sm" data-action="sports-report-open" data-arg="${r.id}">보고서 보기</button>
          ${waiting ? h`<button class="btn btn-sm" data-action="sports-report-review" data-arg="${r.id}">검토</button>` : ""}
        </div>
      </div>`;
  }

  S.views.teacher = function () {
    const me = store.me();
    if (!me || me.status !== "approved") return S.views.council();
    if (!store.canViewAll()) {
      return h`
        ${UI.pageHead({ eyebrow: "학생회", title: "결재함", sub: "결재함은 선생님과 학생회 관리자만 볼 수 있어요." })}
        <div class="card card-pad">${UI.empty("lock", "접근 권한이 없습니다", "선생님 또는 관리자 계정으로 로그인해 주세요.")}</div>`;
    }
    const route = S.router.current();
    const tab = route.tab || route.param || "inbox";
    const isExec = store.isExecOfficer();

    const proposals = store.state.planning.proposals;
    const proposalsWaiting = proposals.filter((p) => p.status === "submitted");
    const proposalsDone = proposals.filter((p) => ["approved", "revision"].includes(p.status));
    const drafts = proposals.filter((p) => p.status === "draft");

    const orders = store.orderReports();
    const ordersWaiting = orders.filter((r) => store.orderStatus(r) === "submitted");
    const ordersDone = orders.filter((r) => ["approved", "revision"].includes(store.orderStatus(r)));

    const postersWaiting = store.pendingPosters();
    const postersDone = store.posters().filter((p) => ["approved", "rejected", "final"].includes(p.status));

    const sportsWaiting = store.pendingSportsReports();
    const sportsDone = store.sportsReports().filter((r) => ["approved", "revision"].includes(r.status));

    const waitCount = proposalsWaiting.length + ordersWaiting.length + postersWaiting.length + sportsWaiting.length;
    const doneCount = proposalsDone.length + ordersDone.length + postersDone.length + sportsDone.length;
    const tabDefs = [
      ["inbox", "검토 대기", waitCount],
      ["done", "처리 완료", doneCount],
      ["drafts", "임시 저장", drafts.length],
    ];
    if (isExec) tabDefs.push(["submissions", "전 부서 제출물", store.submissions().length]);

    const head = h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스",
        title: "결재함",
        sub: isExec
          ? "기획안 · 예산안 · 포스터 · 체육대회 보고서를 이 순서로 확인하고 검토 의견을 남깁니다."
          : "부서에서 올린 기획안 · 예산안 · 포스터 · 체육 보고서를 확인하고 승인하거나 수정을 요청합니다.",
        actions: h`<span class="badge badge-info">${store.isTeacher() ? "교사 계정" : isExec ? "회장단 · 관리자" : "부장단"}</span>`,
      })}
      <div class="tabs mt-20">
        ${tabDefs.map(([id, label, count]) => h`
          <button class="tab ${tab === id ? "is-active" : ""}" data-action="teacher-tab" data-arg="${id}">
            ${label}<span class="tab-count">${count}</span>
          </button>`)}
      </div>`;

    /* 회장단 — 모든 부서의 제출물을 부서별 · 상태별로 */
    if (isExec && tab === "submissions") {
      return h`${head}${S.views.execSubmissionsPanel({ compact: true })}`;
    }

    /* 탭별 목록 — 섹션은 언제나 정해진 순서로만 놓는다. */
    const lists = tab === "done"
      ? { proposal: proposalsDone, order: ordersDone, poster: postersDone, sports: sportsDone }
      : tab === "drafts"
        ? { proposal: drafts, order: [], poster: [], sports: [] }
        : { proposal: proposalsWaiting, order: ordersWaiting, poster: postersWaiting, sports: sportsWaiting };
    const shown = REVIEW_ORDER.reduce((n, k) => n + lists[k].length, 0);

    const emptyCard = h`<div class="card card-pad">${UI.empty(
      "checkCircle",
      tab === "done" ? "처리한 결재가 아직 없어요" : tab === "drafts" ? "임시 저장한 기획안이 없어요" : "처리할 결재가 없어요",
      tab === "done"
        ? "승인·수정 요청한 기획안과 예산안이 이곳에 순서대로 쌓입니다."
        : tab === "drafts"
          ? "기획부에서 작성 중인 기획안이 이곳에 보입니다."
          : "새 기획안이나 예산안이 제출되면 이곳에 표시됩니다."
    )}</div>`;

    const sections = [
      lists.proposal.length ? h`
        ${reviewSectionHead("기획안", "기획부가 올린 “프로젝트 기획안”입니다. 문서 내려받기(.doc)와 인쇄는 승인 전후 언제든 됩니다.", lists.proposal.length)}
        <div class="stack-16">${lists.proposal.map(proposalReviewCard)}</div>` : "",
      lists.order.length ? h`
        ${reviewSectionHead("예산안", "총무부가 올린 물품 주문 보고서(예산안)입니다. 승인 전후로 CSV·인쇄를 바로 받을 수 있습니다.", lists.order.length)}
        <div class="stack-16">${lists.order.map(orderReviewCard)}</div>` : "",
      lists.poster.length ? h`
        ${reviewSectionHead("포스터", "문예부가 올린 포스터입니다. 승인·반려는 선생님만 할 수 있고, 다른 부서는 확인·내려받기만 합니다.", lists.poster.length)}
        ${tab === "inbox"
          ? h`<section class="card teacher-approve"><div class="card-body" style="padding-top:10px"><div class="stack-12">${lists.poster.map(S.posterApprovalCard)}</div></div></section>`
          : h`<section class="card"><div class="card-body" style="padding-top:6px">${lists.poster.map((p) => posterReviewRow(p))}</div></section>`}` : "",
      lists.sports.length ? h`
        ${reviewSectionHead("체육대회 보고서", "체육부가 올린 대회 운영 보고서입니다. 파일로 내려받아 그대로 쓸 수 있습니다.", lists.sports.length)}
        <section class="card"><div class="card-body" style="padding-top:6px">
          ${lists.sports.map((r) => sportsReviewRow(r, { waiting: tab !== "done" }))}
        </div></section>` : "",
    ].filter(Boolean);

    return h`
      ${head}

      <div class="split-main mt-16">
        <div class="stack-16">
          ${shown ? sections : emptyCard}

          <section class="card card-pad">
            <div class="kicker">결재 처리 기준</div>
            <ul class="rule-list mt-8">
              <li>안전 인원과 우천 대비가 적혀 있는지 확인</li>
              <li>예산이 배정 범위 안에 있는지, 품목·수량이 맞는지 확인</li>
              <li>수정 요청 시 <b>구체적인 항목</b>을 적어 주세요</li>
              <li>승인 후에는 읽기 전용으로 보관됩니다</li>
            </ul>
          </section>
        </div>

        <div class="stack-16">
          <section class="card">
            <div class="card-head"><h2 class="section-title">부서 바로가기</h2></div>
            <div class="card-body" style="padding-top:6px">
              ${store.state.departments.map((d) => h`
                <a class="list-row dept-link-row" href="#/dept/${d.id}" data-dept="${d.id}">
                  <span class="mini-dept-ic" style="width:30px;height:30px" data-dept="${d.id}">${icon(d.icon)}</span>
                  <div class="main"><div class="title">${d.name}</div><div class="sub">${store.deptLeadName(d.id) ? store.deptLeadName(d.id) + " " + store.leadTitle(d.id) : "부서장 미정"} · ${store.usersInDept(d.id).length}명</div></div>
                  ${icon("chevronRight")}
                </a>`)}
            </div>
          </section>
          <div class="callout">${icon("lock")}<div>선생님 계정은 결재와 부서 현황, 나이스 입력에 쓰는 <b>아침선도 벌점 명단</b>을 봐요. 학생의 개인 벌점·우산 이력은 보이지 않아요.</div></div>
        </div>
      </div>
    `;
  };
})();
;
/* ===== js/views/teacher.js ===== */
/* ============================================================
   SGMS v2 — 선생님 화면
   · 선생님 홈(#/teacher-home)  승인·결재 / 아침선도 벌점 / 급식선도 세 가지만 크게
   · 아침선도 벌점(#/teacher-morning)  원본 SGMS 아침선도 “기록 목록” 그대로
     학번 · 이름 · 사유 · 점수 · 시각 (점수 높은 순 → 최근 등록 순)
     → 기록마다 “벌점 부여”를 누르면 확인 창 없이 즉시 학생 “내 벌점”에 반영
   · 급식선도(#/teacher-lunch)  당번표·입력 폼 없이 목록만
     학번 · 이름 · 누적 횟수 · 부여할 벌점 → 2회 이상이면 원클릭 즉시 부여
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 결재 대기 — 기획안 · 예산안 · 포스터 · 체육 보고서 (결재함과 같은 기준) */
  function docWaitCount() {
    const proposals = (store.state.planning?.proposals || []).filter((p) => p.status === "submitted").length;
    const orders = store.orderReports().filter((r) => store.orderStatus(r) === "submitted").length;
    const posters = store.pendingPosters().length;
    const sports = store.pendingSportsReports().length;
    return { total: proposals + orders + posters + sports, proposals, orders, posters, sports };
  }

  function shortDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  /* 선도 기록의 시각 표기 — 원본 아침선도 기록 목록과 같은 형식 */
  function timeLabel(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || "";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  }

  /* 선생님 계정만 — 아니면 학생 홈으로 돌려보낸다(화면 자체도 열리지 않게). */
  function teacherOnly() {
    const me = store.me();
    if (!me) {
      S.router.go("login", { replace: true });
      return null;
    }
    if (me.status === "pending") return "pending";
    if (!store.isTeacher()) return "denied";
    return me;
  }

  function deniedCard(title, sub) {
    return h`${UI.pageHead({ eyebrow: "선생님", title, sub: "선생님 계정만 열 수 있어요." })}
      <div class="card card-pad">${UI.empty("lock", "선생님 계정으로 로그인해 주세요", sub, `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
  }

  /* ============================================================
     선생님 홈 — 세 가지 큰 버튼
     ============================================================ */
  S.views.teacherHome = function () {
    const me = teacherOnly();
    if (!me) return "";
    if (me === "pending") return S.views.pendingScreen();

    /* 가입 신청 — 신규 대기 + 거부 뒤 다시 낸 재신청을 함께 센다.
       사이드바·관리자 콘솔 「승인 대기」 배지와 같은 수(reviewQueueCount)를 쓴다. */
    const pendingUsers = store.reviewQueueCount();
    const docs = docWaitCount();
    const waitTotal = pendingUsers + docs.total;

    /* 아침선도 — 아직 벌점을 주지 않은 기록 수/점수 */
    const morning = store.morningList();
    const morningPending = store.morningPendingRecords();
    const morningPts = U.sum(morningPending, (r) => Number(r.score) || 0);
    const morningDone = morning.filter((r) => r.settledAt).length;

    /* 급식선도 — 당번표 대신 벌점을 줄 수 있는 학생(2회 이상) 수/점수 */
    const lunchRows = store.lunchList();
    const lunchDue = lunchRows.filter((r) => Math.floor((r.count || 0) / 2) > 0);
    const lunchPts = U.sum(lunchDue, (r) => Math.floor((r.count || 0) / 2));

    return h`
      <div class="app-screen teacher-home">
        <section class="th-hero" aria-label="선생님 홈 인사">
          <img class="th-watermark" src="assets/sahs-emblem.png" alt="" aria-hidden="true" draggable="false">
          <div class="th-hero-main">
            <span class="th-mark"><img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표" draggable="false"></span>
            <div class="th-hero-text">
              <div class="th-eyebrow">${U.dateFull(new Date())} · 선생님</div>
              <h1 class="th-greet">${me.name} 선생님, 안녕하세요</h1>
              <div class="th-chips">
                <span class="th-chip is-role">${me.position || "교사"}</span>
                <span class="th-chip ${waitTotal ? "is-due" : ""}">오늘 처리할 일 ${waitTotal}건</span>
              </div>
            </div>
          </div>
        </section>

        <div class="th-grid">
          <section class="tc-card" data-tone="approve">
            <div class="tc-top">
              <span class="tc-ic">${icon("checkCircle")}</span>
              <span class="tc-kicker">승인 · 결재</span>
              ${waitTotal ? h`<span class="tc-count">${waitTotal}</span>` : ""}
            </div>
            <b class="tc-title">${waitTotal ? "기다리는 서류가 " + waitTotal + "건 있어요" : "기다리는 결재가 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">가입 신청 <b>${pendingUsers}건</b> · 문서 결재 <b>${docs.total}건</b></span>
              ${docs.total ? h`<span class="tc-line is-sub">기획안 ${docs.proposals} · 예산안 ${docs.orders} · 포스터 ${docs.posters} · 체육 ${docs.sports}</span>` : ""}
            </span>
            <div class="tc-foot">
              <a class="tc-btn" href="#/teacher">${icon("file")} 결재함 열기</a>
              <a class="tc-btn is-quiet" href="#/admin/approvals">${icon("userPlus")} 가입 승인${pendingUsers ? " " + pendingUsers + "건" : ""}</a>
            </div>
          </section>

          <a class="tc-card" data-tone="morning" href="#/teacher-morning">
            <span class="tc-top">
              <span class="tc-ic">${icon("sun")}</span>
              <span class="tc-kicker">아침선도 벌점</span>
              ${morningPending.length ? h`<span class="tc-count">${morningPending.length}건</span>` : ""}
            </span>
            <b class="tc-title">${morningPending.length ? "부여할 벌점 " + morningPending.length + "건 · " + morningPts + "점" : morning.length ? "새로 부여할 기록이 없어요" : "아침선도 기록이 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">기록 <b>${morning.length}건</b> · 부여 완료 <b>${morningDone}건</b></span>
              <span class="tc-line is-sub">기록마다 바로 벌점 부여</span>
            </span>
            <span class="tc-go">기록 목록 열기 ${icon("arrowRight")}</span>
          </a>

          <a class="tc-card" data-tone="lunch" href="#/teacher-lunch">
            <span class="tc-top">
              <span class="tc-ic">${icon("meal")}</span>
              <span class="tc-kicker">급식선도</span>
              ${lunchDue.length ? h`<span class="tc-count">${lunchDue.length}명</span>` : ""}
            </span>
            <b class="tc-title">${lunchDue.length ? "벌점 대상 " + lunchDue.length + "명 · " + lunchPts + "점" : lunchRows.length ? "부여할 급식선도 벌점이 없어요" : "급식선도 기록이 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">급식선도 <b>${lunchRows.length}명</b> · 2회 이상 <b>${lunchDue.length}명</b></span>
              <span class="tc-line is-sub">2회당 1점 · 목록에서 바로 부여</span>
            </span>
            <span class="tc-go">급식선도 열기 ${icon("arrowRight")}</span>
          </a>
        </div>

        <p class="th-note">
          ${icon("info")}
          <span>선생님 계정은 결재와 선도 기록만 볼 수 있어요. 학생의 개인 벌점·우산 이력은 보이지 않아요.</span>
        </p>
      </div>`;
  };

  /* ============================================================
     아침선도 벌점 — 기록 목록 그대로 + 기록마다 바로 부여
     ============================================================ */
  function grantCell(r) {
    if (r.settledAt) return h`<span class="tm-badge is-done">${icon("checkCircle")} 부여됨</span>`;
    if (!(Number(r.score) > 0)) return h`<span class="tm-badge">0점</span>`;
    return h`<button class="btn btn-sm" data-action="morning-give" data-arg="${r.id}">벌점 부여</button>`;
  }

  function copyTextOf(rows) {
    const head = "학번\t이름\t사유\t점수\t시각\t벌점";
    const body = rows.map((r) =>
      [
        r.studentId,
        r.studentName,
        r.reason || "",
        (Number(r.score) || 0) + "점",
        timeLabel(r.createdAt),
        r.settledAt ? "부여됨" : "",
      ].join("\t")
    );
    return [head, ...body].join("\n");
  }

  function printSheet(rows) {
    UI.modal({
      title: "아침선도 기록",
      desc: `${U.dateFull(new Date())} · 점수 높은 순 → 최근 등록 순`,
      body: h`
        <div class="doc-print-sheet">
          <h2 class="tms-title">아침선도 기록</h2>
          <div class="tms-sub">서울미술고등학교 · ${U.dateFull(new Date())} · ${rows.length}건</div>
          <table class="tms-table">
            <thead>
              <tr><th>학번</th><th>이름</th><th>사유</th><th class="num">점수</th><th>시각</th><th>벌점</th></tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r) => h`
                <tr>
                  <td>${r.studentId}</td><td>${r.studentName}</td><td>${r.reason || ""}</td>
                  <td class="num">${Number(r.score) || 0}점</td><td>${timeLabel(r.createdAt)}</td>
                  <td>${r.settledAt ? "부여됨" : ""}</td>
                </tr>`)
                : h`<tr><td colspan="6" class="tms-empty">기록이 없습니다.</td></tr>`}
            </tbody>
          </table>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <button class="btn" data-action="doc-print-run">${icon("file")} 인쇄 / PDF</button>`,
    });
  }

  S.views.teacherMorning = function () {
    const me = teacherOnly();
    if (!me) return "";
    if (me === "pending") return S.views.pendingScreen();
    if (me === "denied") return deniedCard("아침선도 벌점", "아침선도 기록 목록은 선생님만 볼 수 있어요.");

    /* 선도부 원본 목록(morningList)은 그대로 두고, 선생님 화면에서는
       벌점을 부여한 기록(settledAt)을 급식선도처럼 바로 걷어 낸다. */
    const all = store.morningList();
    const rows = all.filter((r) => !r.settledAt);
    const pendingPts = U.sum(rows, (r) => Number(r.score) || 0);
    const grantedCount = all.length - rows.length;

    return h`
      ${UI.pageHead({
        eyebrow: "선생님 · 아침선도",
        title: "아침선도 벌점",
        sub: "선도부가 남긴 아침선도 기록이에요. 벌점을 부여하면 학생의 내 벌점에 바로 들어가요.",
        actions: h`
          <button class="btn btn-secondary btn-sm" data-action="morning-print">${icon("file")} 인쇄</button>
          <button class="btn btn-sm" data-action="morning-copy">${icon("copy")} 목록 복사</button>`,
      })}

      ${!rows.length
        ? h`<div class="card card-pad">${UI.empty(
            "sun",
            all.length ? "부여할 아침선도 기록이 없어요" : "아침선도 기록이 아직 없어요",
            all.length
              ? `기록 ${all.length}건에 모두 벌점을 부여해 목록이 비었어요. 선도부가 새 기록을 남기면 다시 여기에 쌓입니다.`
              : "선도부가 아침선도 화면에서 학번과 사유로 기록하면 이 목록에 쌓입니다.",
            ""
          )}</div>`
        : h`
        <section class="card tm-card">
          <div class="card-head">
            <div>
              <h2 class="section-title">기록 목록</h2>
              <div class="section-desc">아직 벌점을 주지 않은 기록 <b>${rows.length}건 · ${pendingPts}점</b>${grantedCount ? ` · 이미 부여한 ${grantedCount}건은 목록에서 빠졌어요` : ""}</div>
            </div>
            <span class="badge badge-neutral">${rows.length}건</span>
          </div>

          <div class="table-wrap only-wide">
            <table class="table tm-table">
              <thead><tr><th>학번</th><th>이름</th><th>사유</th><th class="num">점수</th><th>시각</th><th class="col-act">부여</th></tr></thead>
              <tbody>
                ${rows.map((r) => h`
                  <tr class="is-due">
                    <td class="t-strong nowrap">${r.studentId}</td>
                    <td class="nowrap"><b>${r.studentName}</b></td>
                    <td>${r.reason || ""}</td>
                    <td class="num"><span class="tm-pen ${Number(r.score) > 0 ? "has" : ""}">${Number(r.score) || 0}</span>점</td>
                    <td class="nowrap faint">${timeLabel(r.createdAt)}</td>
                    <td class="col-act"><div class="tm-acts">${grantCell(r)}</div></td>
                  </tr>`)}
              </tbody>
            </table>
          </div>

          <div class="dm-list">
            ${rows.map((r) => h`
              <div class="dm-row">
                <span class="dm-row-main"><b>${r.studentName}</b><em>${r.studentId} · ${r.reason || ""} · ${timeLabel(r.createdAt)}</em></span>
                <span class="dm-row-score">${Number(r.score) || 0}점</span>
                ${grantCell(r)}
              </div>`)}
          </div>

          <div class="panel-foot">
            <span class="faint" style="font-size:11px">점수 높은 순 → 최근 등록 순 · 부여한 기록은 목록에서 사라져요.</span>
            <span class="grow"></span>
            <button class="btn btn-ghost btn-sm" data-action="morning-copy">${icon("copy")} 목록 복사</button>
            <button class="btn btn-ghost btn-sm" data-action="morning-print">${icon("file")} 인쇄</button>
          </div>
        </section>`}

      <div class="callout callout-muted mt-16">
        ${icon("info")}
        <div>벌점을 부여하면 그 기록은 이 목록에서 빠지고 학생의 <b>내 벌점</b>에 들어가요. 선도부의 원본 기록은 그대로 남습니다.</div>
      </div>`;
  };

  /* ============================================================
     급식선도 — 목록만 깔끔하게 + 원클릭 즉시 부여
     ============================================================ */
  function lunchGrantCell(r) {
    const penalty = Math.floor((r.count || 0) / 2);
    if (penalty > 0) {
      return h`<button class="btn btn-sm" data-action="lunch-grant" data-arg="${r.studentId}">벌점 부여</button>`;
    }
    return h`<button class="btn btn-sm" data-action="lunch-grant" data-arg="${r.studentId}" disabled>벌점 부여</button>`;
  }

  S.views.teacherLunch = function () {
    const me = teacherOnly();
    if (!me) return "";
    if (me === "pending") return S.views.pendingScreen();
    if (me === "denied") return deniedCard("급식선도", "급식선도 목록은 선생님만 볼 수 있어요.");

    const rows = store.lunchList();
    const due = rows.filter((r) => Math.floor((r.count || 0) / 2) > 0);
    const duePoints = U.sum(due, (r) => Math.floor((r.count || 0) / 2));

    return h`
      ${UI.pageHead({
        eyebrow: "선생님 · 급식선도",
        title: "급식선도",
        sub: "학생별 누적 횟수입니다. 2회 이상이면 “벌점 부여”로 바로 벌점을 줄 수 있어요.",
      })}

      ${!rows.length
        ? h`<div class="card card-pad">${UI.empty(
            "meal",
            "급식선도 기록이 아직 없어요",
            "선도부가 급식선도 화면에서 학번을 등록하면 이 목록에 쌓입니다.",
            `<a class="btn btn-secondary" href="#/council/lunch">${icon("plus")} 급식선도 기록 입력</a>`
          )}</div>`
        : h`
        <section class="card tm-card">
          <div class="card-head">
            <div>
              <h2 class="section-title">급식선도 목록</h2>
              <div class="section-desc">횟수가 많은 학생부터 보여 드려요.</div>
            </div>
            <span class="badge badge-neutral">${rows.length}명</span>
          </div>

          <div class="table-wrap only-wide">
            <table class="table tm-table">
              <thead><tr><th>학번</th><th>이름</th><th class="num">누적 횟수</th><th class="num">부여할 벌점</th><th class="col-act">부여</th></tr></thead>
              <tbody>
                ${rows.map((r) => {
                  const penalty = Math.floor((r.count || 0) / 2);
                  return h`
                    <tr class="${penalty > 0 ? "is-due" : ""}">
                      <td class="t-strong nowrap">${r.studentId}</td>
                      <td class="nowrap"><b>${r.studentName}</b></td>
                      <td class="num"><b class="tm-num">${r.count}</b>회</td>
                      <td class="num"><span class="tm-pen ${penalty > 0 ? "has" : ""}">${penalty}</span>점</td>
                      <td class="col-act"><div class="tm-acts">${lunchGrantCell(r)}</div></td>
                    </tr>`;
                })}
              </tbody>
            </table>
          </div>

          <div class="lu-list">
            ${rows.map((r) => {
              const penalty = Math.floor((r.count || 0) / 2);
              return h`
                <div class="lu-lrow">
                  <span class="lu-lmain"><b>${r.studentName}</b><em>${r.studentId}</em></span>
                  <span class="lu-lcount">${r.count}회</span>
                  <span class="lu-lpen ${penalty > 0 ? "is-on" : ""}">${penalty > 0 ? `벌점 ${penalty}점` : "-"}</span>
                  ${lunchGrantCell(r)}
                </div>`;
            })}
          </div>

          <div class="panel-foot">
            <span class="faint" style="font-size:11px">2회당 1점 · 부여하면 남는 횟수만 다시 쌓입니다.</span>
            <span class="grow"></span>
            <span class="faint" style="font-size:11px">벌점 대상 <b>${due.length}명</b> · <b>${duePoints}점</b></span>
          </div>
        </section>`}

      <div class="callout callout-muted mt-16">
        ${icon("info")}
        <div>벌점을 부여하면 학생의 <b>내 벌점</b>에 바로 들어가고, 남는 횟수만 목록에 남아요.
        기록 입력·횟수 조정은 선도부의 급식선도 화면에서 합니다.</div>
      </div>`;
  };

  S.teacher = { docWaitCount, copyTextOf, printSheet, shortDate, timeLabel };
})();
;
/* ===== js/views/schedule-modal.js ===== */
/* ============================================================
   SGMS v2 — 일정 날짜 창 (원본 SGMS schedule.html · schedule.js 흐름)
   · 그날 일정 목록: 학사일정(빨강) · 급식선도 당번(자동) · 학생회 일정
   · 아래에 학생회 일정 등록/수정 폼
   · 학사일정(나이스)은 읽기 전용 — 학생회는 학생회 일정만 등록·수정·삭제한다
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
  const pad2 = (n) => String(n).padStart(2, "0");

  S.ui.schedEdit = S.ui.schedEdit || null;   // { kind: "school" | "council", id }
  S.ui.schedType = "council";

  function schoolSpan(e) {
    const a = String(e.start).slice(0, 10);
    const b = String(e.end).slice(0, 10);
    return a === b ? "" : `${Number(a.slice(5, 7))}/${Number(a.slice(8, 10))}–${Number(b.slice(5, 7))}/${Number(b.slice(8, 10))}`;
  }

  function dutyOn(dateKey) {
    const duty = S.duty.dutyOn(dateKey);
    return duty && duty.serving ? duty : null;
  }

  /* 급식이 없는 수업일 — 왜 선도가 없는지 한 줄로 알려 준다. */
  function mealOff(dateKey) {
    const d = new Date(dateKey + "T00:00:00");
    const dow = d.getDay();
    if (dow < 1 || dow > 5) return null;
    const meal = S.duty.mealInfo(dateKey);
    return meal.lunch ? null : meal;
  }

  function canEdit() {
    return store.isCouncilMember() && !store.isReadOnly();
  }

  S.views.dayScheduleModal = function (dateKey, opts = {}) {
    const context = opts.context || "student";
    const editing = S.ui.schedEdit;
    const editSchool = editing && editing.kind === "school" ? store.schoolEvent(editing.id) : null;
    const editCouncil = editing && editing.kind === "council" ? store.event(editing.id) : null;
    const editingEv = editSchool || editCouncil || null;
    const type = editingEv ? (editSchool ? "school" : "council") : S.ui.schedType;
    /* 학생용 창은 학사일정만 — 학생회 일정·급식선도 당번은 학생회 워크스페이스에서만 보인다. */
    const canWrite = context === "council" && canEdit();
    const school = store.schoolEventsOn(dateKey);
    const council = context === "council" ? store.eventsOn(dateKey) : [];
    const duty = context === "council" ? dutyOn(dateKey) : null;
    const mealSkipped = context === "council" ? mealOff(dateKey) : null;
    const d = new Date(dateKey + "T00:00:00");
    const label = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
    const draft = S.ui.schedDraft || {};
    S.ui.schedDate = dateKey;
    const v = (key, fallback = "") =>
      editingEv && editingEv[key] != null ? editingEv[key] : draft[key] != null && draft[key] !== "" ? draft[key] : fallback;

    UI.closeModal();
    UI.modal({
      title: label,
      desc: context === "council"
        ? `학사일정 ${school.length}건 · 학생회 일정 ${council.length}건${duty ? " · 급식선도 " + duty.team : mealSkipped ? " · 급식 없음" : ""}`
        : `학사일정 ${school.length}건`,
      size: "modal-lg",
      body: h`
        <div class="sch-list">
          ${school.map((e) => h`
            <article class="sch-item is-school ${editSchool && editSchool.id === e.id ? "is-editing" : ""}">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-school">학사일정</span>${e.title}${schoolSpan(e) ? h`<span class="sch-span">${schoolSpan(e)}</span>` : ""}</div>
                <div class="sch-meta">
                  ${e.category ? h`<span>${e.category}</span>` : ""}
                  ${e.place ? h`<span>${icon("mapPin")} ${e.place}</span>` : ""}
                  ${e.owner ? h`<span>${icon("user")} ${e.owner}</span>` : ""}
                  ${e.memo || e.desc ? h`<span>${e.memo || e.desc}</span>` : ""}
                </div>
              </div>
              <span class="sch-lock">${icon("lock")} 학교 일정</span>
            </article>`)}

          ${duty ? h`
            <article class="sch-item is-duty">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-duty">급식선도</span>${duty.team}${duty.friday ? " · 금요일 8주 순환" : ""}</div>
                <div class="sch-meta">
                  <span>${icon("clock")} ${store.state.seondo.duty.lunch.start} – ${store.state.seondo.duty.lunch.end}</span>
                  <span>${icon("users")} ${duty.members.length ? duty.members.map((m) => m.name).join(" · ") : "조원 미배정"}</span>
                </div>
              </div>
              <span class="sch-lock">${icon("refresh")} 자동</span>
            </article>` : ""}

          ${mealSkipped ? h`
            <article class="sch-item is-duty is-off">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-duty">급식선도</span>급식 없음</div>
                <div class="sch-meta">
                  <span>${icon("info")} ${mealSkipped.note ? mealSkipped.note + "로 " : ""}이 날은 급식이 없어 선도가 없어요.</span>
                </div>
              </div>
              <span class="sch-lock">${icon("refresh")} 자동</span>
            </article>` : ""}

          ${council.map((e) => h`
            <article class="sch-item is-council ${editCouncil && editCouncil.id === e.id ? "is-editing" : ""}">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-council">학생회</span>${e.title}</div>
                <div class="sch-meta">
                  ${e.time ? h`<span>${icon("clock")} ${e.time}</span>` : ""}
                  ${e.place ? h`<span>${icon("mapPin")} ${e.place}</span>` : ""}
                  ${e.owner ? h`<span>${icon("user")} ${e.owner}</span>` : ""}
                </div>
                ${e.memo ? h`<p class="sch-memo">${e.memo}</p>` : ""}
              </div>
              ${canWrite ? h`<div class="sch-actions">
                <button class="btn btn-secondary btn-sm" data-action="sched-edit" data-arg="council|${e.id}">수정</button>
                <button class="btn btn-ghost btn-sm text-danger" data-action="sched-del" data-arg="council|${e.id}">삭제</button>
              </div>` : ""}
            </article>`)}

          ${!school.length && !council.length && !duty && !mealSkipped ? h`<p class="sch-empty">${icon("calendar")} 이 날짜에 등록된 일정이 없어요.</p>` : ""}
        </div>

        ${canWrite ? h`
          <div class="sch-form-head">
            <h3>${editingEv ? "일정 수정" : "새 일정 등록"}</h3>
            ${editingEv ? h`<button class="btn btn-ghost btn-sm" data-action="sched-cancel">수정 취소</button>` : ""}
          </div>
          <div class="sch-form">
            <div class="field">
              <label class="label" for="schTitle">제목</label>
              <input class="input" id="schTitle" value="${v("title")}" placeholder="예: 학생회 정기회의" autocomplete="off">
            </div>
            <div class="field-row">
                <div class="field">
                  <label class="label" for="schTime">시간 · 메모</label>
                  <input class="input" id="schTime" value="${v("time")}" placeholder="예: 16:30" autocomplete="off">
                </div>
                <div class="field">
                  <label class="label" for="schPlace">장소</label>
                  <input class="input" id="schPlace" value="${v("place")}" placeholder="예: 도서관 세미나실" autocomplete="off">
                </div>
              </div>
              <div class="field">
                <label class="label" for="schOwner">담당</label>
                <input class="input" id="schOwner" value="${v("owner")}" placeholder="예: 박소윤 · 기획부" autocomplete="off">
              </div>
            </div>
            <div class="field">
              <label class="label" for="schMemo">상세 메모</label>
              <textarea class="textarea" id="schMemo" style="min-height:64px" placeholder="준비물·안내 사항 (선택)">${v("memo")}</textarea>
            </div>
          </div>` : h`<p class="sch-readonly">${icon("lock")} 일정 등록·수정은 학생회 워크스페이스에서 합니다.</p>`}
      `,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${canWrite ? h`<button class="btn" data-action="sched-save" data-arg="${dateKey}">${editingEv ? h`${icon("check")} 수정 완료` : h`${icon("plus")} 일정 등록`}</button>` : ""}`,
    });
  };
})();
;
/* ===== js/views/messages.js ===== */
/* ============================================================
   SGMS v2 — 메시지 (전체 · 부서 · 프로젝트 그룹 · 1:1)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function channelGroups() {
    const list = store.channelsForMe();
    return [
      { label: "전체", items: list.filter((c) => c.type === "all") },
      { label: "부서", items: list.filter((c) => c.type === "dept") },
      { label: "프로젝트 그룹", items: list.filter((c) => c.type === "group") },
      { label: "1:1 메시지", items: list.filter((c) => c.type === "dm") },
    ].filter((g) => g.items.length);
  }

  /* 채널 왼쪽 표식 — 부서 점 · 상대 아바타 · 그룹 아이콘 · # */
  function channelMark(c) {
    if (c.type === "dept") return h`<span class="dept-dot" style="background:${store.dept(c.deptId)?.color}"></span>`;
    if (c.type === "dm") return UI.avatar(store.dmPartner(c) || "?", "avatar-xs");
    if (c.type === "group") return h`<span class="grp-ic">${icon("users")}</span>`;
    return h`<span class="hash">#</span>`;
  }

  /* 채널 한 줄 — 직접 만든 1:1·그룹방은 왼쪽으로 밀면 “삭제”가 드러난다.
     전체·부서 기본 채널은 실수로 지워지지 않도록 스와이프 대상에서 뺀다. */
  function channelRow(c, active) {
    const unread = store.unread(c.id);
    const row = h`
      <a class="chan-item ${active ? "is-active" : ""}" href="#/messages/${c.id}" draggable="false">
        ${channelMark(c)}
        <span class="nm">${store.channelTitle(c)}</span>
        ${unread ? h`<span class="badge">${unread}</span>` : ""}
      </a>`;
    if (!store.canDeleteChannel(c)) return row;
    return h`
      <div class="chan-swipe" data-swipe-id="${c.id}">
        <div class="chan-swipe-actions">
          <button type="button" class="chan-swipe-del" data-action="chat-delete" data-arg="${c.id}" aria-label="${store.channelTitle(c)} 대화 삭제">
            ${icon("trash")}<span>삭제</span>
          </button>
        </div>
        ${row}
      </div>`;
  }

  S.views.messages = function (channelId) {
    const me = store.me();
    if (!me || me.status !== "approved") return S.views.council();
    const groups = channelGroups();
    const picked = store.channel(channelId);
    /* 볼 수 없는 방(다른 부서 채널 등)의 주소로 들어오면 전체 공지 → 첫 채널 순으로 보낸다.
       채널 목록이 아직 비어 있어도(초기화 직후 · 동기화 전) 화면이 멈추지 않도록 한다. */
    const ch = (picked && store.canSeeChannel(picked) ? picked : store.defaultChannel());
    if (!ch) {
      return h`
        ${UI.pageHead({ eyebrow: "학생회", title: "메시지", sub: "학생회 임원끼리 나누는 대화" })}
        <div class="card card-pad">
          ${UI.empty("chat", "메시지방을 준비하고 있어요", "잠시 뒤 다시 열어 주세요. 계속 이러면 새로고침해 주세요.",
            `<button type="button" class="btn btn-secondary" data-action="reload-data">새로고침</button>`)}
        </div>`;
    }
    const messages = store.state.messages[ch.id] || [];
    const members = store.channelMembers(ch);
    const title = store.channelTitle(ch);
    const partner = ch.type === "dm" ? store.dmPartner(ch) : null;
    const dept = store.dept(ch.deptId);
    const isDm = ch.type === "dm";
    const isGroup = ch.type === "group";

    /* 읽음 처리 */
    store.markRead(ch.id);

    let lastDay = "";
    let lastUser = "";
    let lastAt = 0;

    return h`
      <div class="msg-layout ${channelId ? "has-chat" : ""}">
        <aside class="chan-side">
          <div class="chan-head">
            <span class="chan-title">메시지</span>
            <span class="badge badge-neutral">${store.totalUnread()} 안읽음</span>
          </div>
          <div class="chan-actions">
            <button type="button" class="btn btn-secondary btn-sm btn-block chan-new" data-action="chat-new">
              ${icon("plus")} 새 대화 · 방 만들기
            </button>
            ${groups.some((g) => g.items.some((c) => store.canDeleteChannel(c))) ? h`
              <div class="chan-tip">${icon("info")} 1:1·그룹방은 왼쪽으로 밀면 삭제할 수 있어요</div>` : ""}
          </div>
          <div class="chan-scroll">
            ${groups.map((g) => h`
              <div class="chan-group">${g.label}</div>
              ${g.items.map((c) => channelRow(c, c.id === ch.id))}`)}
          </div>
        </aside>

        <section class="chat">
          <header class="chat-head">
            <a class="icon-btn mobile-chat-back" href="#/messages" aria-label="채널 목록" style="display:none">${icon("chevronLeft")}</a>
            <div class="grow" style="min-width:0">
              <div class="chat-title">
                ${ch.type === "all" ? h`<span class="hash">#</span>` : ""}
                ${isDm && partner ? UI.avatar(partner, "avatar-xs") : ""}
                ${isGroup ? h`<span class="grp-ic">${icon("users")}</span>` : ""}
                ${title}
                ${dept ? UI.deptChip(dept) : ""}
              </div>
              <div class="chat-sub">${isDm
                ? "1:1 메시지 · 나와 " + title + " 님만 볼 수 있어요"
                : isGroup
                  ? `${members.length}명 참여 · 프로젝트 그룹방`
                  : `${members.length}명 참여 · ${ch.desc}`}</div>
            </div>
            <div class="avatar-stack">${members.slice(0, 3).map((u) => UI.avatar(u, "avatar-xs"))}</div>
            <button type="button" class="icon-btn mobile-chat-new" data-action="chat-new" aria-label="새 대화 · 방 만들기" style="display:none">${icon("plus")}</button>
            <button class="icon-btn" data-action="chat-info" data-arg="${ch.id}" aria-label="채널 정보">${icon("info")}</button>
            <button class="icon-btn" data-action="push-settings" aria-label="실시간 푸시 알림" title="알림 설정">${icon("bell")}</button>
          </header>

          <div class="chat-body" id="chatBody">
            <div class="chat-intro">
              <h3>${ch.type === "all" ? "전체 공지" : title}</h3>
              <p>${ch.type === "all"
                ? "모든 학생회 임원이 함께 보는 공간이에요."
                : ch.type === "dept"
                  ? "부서 업무 논의와 파일 공유"
                  : isDm
                    ? `${partner?.position || "학생회"} · 둘만 보는 대화예요.`
                    : `프로젝트 그룹방 · ${members.map((u) => u.name).join(" · ")}`}</p>
            </div>
            ${messages.length ? messages.map((m) => {
              const u = store.user(m.userId);
              const d = new Date(m.at);
              const ymd = U.ymd(d);
              const showDay = ymd !== lastDay;
              const cont = !showDay && m.userId === lastUser && d.getTime() - lastAt < 5 * 60000;
              lastDay = ymd;
              lastUser = m.userId;
              lastAt = d.getTime();
              return h`
                ${showDay ? h`<div class="msg-day">${U.dateLabel(d)} ${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]}요일</div>` : ""}
                <div class="msg ${cont ? "cont" : ""}">
                  <div class="msg-avatar">${cont ? "" : UI.avatar(u, "avatar-sm")}</div>
                  <div class="msg-body">
                    ${cont ? "" : h`<div class="msg-head"><span class="msg-name">${u?.name || "알 수 없음"}</span><span class="msg-time">${U.timeLabel(d)}</span></div>`}
                    <div class="msg-text">${m.text}</div>
                    ${m.attach ? h`<div class="msg-attach">${icon("file")}<span>${m.attach.name}</span><span class="faint">${m.attach.size}</span>${icon("download")}</div>` : ""}
                  </div>
                </div>`;
            }) : UI.empty("chat", "첫 메시지를 남겨보세요", isDm ? `${title} 님에게 먼저 인사를 건네 보세요.` : isGroup ? "함께할 사람에게 첫 메시지를 보내 보세요." : "부서원에게 인사해 보세요.")}
          </div>

          <div class="composer">
            <div class="composer-box">
              <textarea id="msgInput" rows="1" placeholder="${title}에 메시지 보내기" aria-label="메시지 입력"></textarea>
              <div class="composer-tools">
                <button class="icon-btn" data-action="composer-attach" aria-label="파일 첨부">${icon("paperclip")}</button>
                <button class="composer-send" data-action="msg-send" data-arg="${ch.id}" aria-label="보내기">${icon("send")}</button>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;
  };

  /* ============================================================
     새 대화 — 1:1 메시지 · 프로젝트 그룹방
     ============================================================ */
  S.views.newChatModal = function (mode) {
    const me = store.me();
    if (!me) return;
    const st = S.ui.chatNew || (S.ui.chatNew = { mode: "dm", name: "", picks: [] });
    if (mode) st.mode = mode;
    const dmMode = st.mode !== "group";
    const picked = new Set(st.picks || []);

    const people = store.chatCandidates();
    const teachers = people.filter((u) => u.role === "teacher");
    const deptGroups = store.state.departments
      .map((dept) => ({ dept, list: people.filter((u) => u.deptId === dept.id) }))
      .filter((g) => g.list.length);
    const noDept = people.filter((u) => u.role !== "teacher" && !u.deptId);
    const nobody = people.length === 0;

    const personRow = (u) => dmMode
      ? h`<button type="button" class="dp-row is-pick" data-action="chat-pick-dm" data-arg="${u.id}">
          ${UI.avatar(u, "avatar-sm")}
          <span class="dp-name">${u.name}<em>${u.position || store.roleLabel(u.role)}</em></span>
          ${store.dmWith(u.id) ? h`<span class="badge badge-neutral">대화 있음</span>` : h`<span class="pick-go">${icon("chevronRight")}</span>`}
        </button>`
      : h`<label class="dp-row ${picked.has(u.id) ? "is-on" : ""}">
          <input type="checkbox" name="chatPick" value="${u.id}" ${picked.has(u.id) ? "checked" : ""}>
          ${UI.avatar(u, "avatar-sm")}
          <span class="dp-name">${u.name}<em>${u.position || store.roleLabel(u.role)}</em></span>
        </label>`;

    const groupBlock = (label, list, deptId) => (list.length
      ? h`<div class="dp-group">
          <div class="dp-label" ${deptId ? h`data-dept="${deptId}"` : ""}><span class="dot"></span>${label}</div>
          ${list.map(personRow)}
        </div>`
      : "");

    UI.modal({
      title: "새 대화",
      desc: dmMode
        ? "학생회 임원·선생님 중 한 명을 고르면 1:1 대화가 열립니다. 이미 나눈 대화가 있으면 그 방으로 이어집니다."
        : "방 이름을 정하고 함께할 사람을 고르면 프로젝트 그룹방이 만들어집니다.",
      size: "modal-lg",
      className: "chat-new-modal",
      body: h`
        <div class="seg chat-new-seg" role="tablist">
          <button type="button" class="${dmMode ? "is-active" : ""}" data-action="chat-new-mode" data-arg="dm">1:1 메시지</button>
          <button type="button" class="${dmMode ? "" : "is-active"}" data-action="chat-new-mode" data-arg="group">프로젝트 그룹방</button>
        </div>

        ${nobody ? h`
          <div class="callout mt-16">${icon("userPlus")}<div>
            <b>승인된 다른 학생회 임원이 아직 없습니다.</b>
            <div class="faint" style="margin-top:4px">선생님이나 임원이 가입해 승인되면 여기에서 1:1 대화와 그룹방을 만들 수 있어요. 그전에는 부서 채널과 전체 공지를 쓰면 돼요.</div>
          </div></div>
          ${dmMode ? "" : h`
          <div class="field mt-12">
            <label class="label" for="chatGroupName">방 이름</label>
            <input class="input" id="chatGroupName" maxlength="30" autocomplete="off" placeholder="예: 체육제 준비" value="${st.name || ""}">
          </div>`}` : h`
        ${dmMode ? h`
          <div class="duty-pick mt-12">
            ${deptGroups.map((g) => groupBlock(g.dept.name, g.list, g.dept.id))}
            ${groupBlock("회장단", noDept)}
            ${groupBlock("선생님", teachers)}
          </div>` : h`
          <div class="field mt-12">
            <label class="label" for="chatGroupName">방 이름</label>
            <input class="input" id="chatGroupName" maxlength="30" autocomplete="off" placeholder="예: 체육제 준비" value="${st.name || ""}">
          </div>
          <div class="chat-pick-head mt-12">
            <span class="label" style="margin:0">함께할 사람</span>
            <span class="grow"></span>
            <span class="badge badge-info" id="chatPickCount">${picked.size}명 선택</span>
          </div>
          <div class="duty-pick chat-pick mt-4">
            ${deptGroups.map((g) => groupBlock(g.dept.name, g.list, g.dept.id))}
            ${groupBlock("회장단", noDept)}
            ${groupBlock("선생님", teachers)}
          </div>`}`}`,
      footer: dmMode || nobody
        ? `<button class="btn btn-secondary" data-modal-close="1">닫기</button>`
        : h`<button class="btn btn-secondary" data-modal-close="1">취소</button>
            <button class="btn" data-action="chat-create-group">${icon("plus")} 방 만들기</button>`,
    });
  };

  S.views.chatInfoModal = function (channelId) {
    const ch = store.channel(channelId);
    if (!ch) return;
    const dept = store.dept(ch.deptId);
    const members = store.channelMembers(ch);
    const title = store.channelTitle(ch);
    UI.modal({
      title,
      desc: ch.type === "all" || ch.type === "dept" ? ch.desc : ch.type === "group" ? "프로젝트 그룹방" : "1:1 메시지",
      body: h`
        ${dept ? h`<div class="row gap-8">${UI.deptChip(dept)}<span class="faint" style="font-size:11.5px">${dept.desc}</span></div>` : ""}
        <div class="kicker mt-16">참여 인원 ${members.length}명</div>
        <div class="stack-16 mt-8">
          ${members.slice(0, 8).map((u) => h`
            <div class="row gap-10">${UI.avatar(u, "avatar-sm")}<div class="grow"><div style="font-size:12.5px;font-weight:600">${u.name}</div><div class="faint" style="font-size:10.5px">${u.position || store.roleLabel(u.role)}</div></div>${u.id === store.me()?.id ? h`<span class="badge badge-info">나</span>` : ""}</div>`)}
        </div>
        <div class="callout mt-16">${icon("lock")}<div>${ch.type === "dm" || ch.type === "group" ? "이 대화는 참여한 사람에게만 보입니다." : "채널 기록은 자동으로 아카이브에 보관되어 연도별로 검색할 수 있어요."}</div></div>
        <div class="row gap-10 mt-16">
          <span class="grow"><b style="font-size:12.5px">이 대화 알림</b><div class="faint" style="font-size:11px">끄면 새 메시지 배너가 뜨지 않아요</div></span>
          <button type="button" class="switch ${store.isChannelMuted(ch.id) ? "" : "on"}" role="switch" aria-checked="${store.isChannelMuted(ch.id) ? "false" : "true"}" data-action="chat-mute" data-arg="${ch.id}" aria-label="이 대화 알림"></button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm mt-12" data-action="enable-browser-notify">${icon("bell")} 브라우저 알림 켜기</button>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button>`,
    });
  };
})();

/* ============================================================
   메시지 목록 — 1:1 · 그룹방 행 스와이프 삭제
   왼쪽으로 끌면 오른쪽에 빨간 “삭제”가 드러난다. 터치와 마우스(포인터)
   드래그를 같은 포인터 이벤트로 다루고, 세로로 움직이면 목록 스크롤에
   자리를 양보한다. 다른 행을 미는 순간이나 목록을 누르면 열린 행은 닫힌다.
   ============================================================ */
(function () {
  const S = window.SGMS;
  const U = S.util;
  const OPEN = 76;   /* 드러난 삭제 버튼 너비(px) — CSS 와 같게 둔다 */
  const SLOP = 8;    /* 이만큼 움직여야 스와이프로 본다 */
  const SNAP = 38;   /* 이만큼 넘기면 열린 채로 붙는다 */

  let drag = null;      /* 지금 끄는 중인 행 */
  let openWrap = null;  /* 열린 채로 남아 있는 행 */
  let suppressUntil = 0; /* 스와이프 직후의 클릭(이동) 막기 */

  function rowOf(wrap) {
    return wrap ? wrap.querySelector(".chan-item") : null;
  }

  function setReveal(wrap, px) {
    const row = rowOf(wrap);
    if (!row) return;
    const p = Math.max(0, Math.round(px));
    /* 행을 왼쪽으로 밀지 않고 오른쪽 끝을 줄여, 이름·아바타가 잘리지 않게 한다. */
    row.style.width = p ? `calc(100% - ${p}px)` : "";
  }

  function closeRow(wrap) {
    const w = wrap || openWrap;
    if (!w) return;
    w.classList.remove("is-open");
    setReveal(w, 0);
    if (openWrap === w) openWrap = null;
  }

  function openRow(wrap) {
    if (openWrap && openWrap !== wrap) closeRow(openWrap);
    wrap.classList.add("is-open");
    setReveal(wrap, OPEN);
    openWrap = wrap;
  }

  function wrapOf(target) {
    const w = target.closest ? target.closest(".chan-swipe") : null;
    return w && w.isConnected ? w : null;
  }

  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const wrap = wrapOf(e.target);
    if (!wrap) {
      /* 목록 밖을 눌러도 열린 스와이프는 닫는다 */
      if (openWrap) closeRow(openWrap);
      return;
    }
    drag = {
      wrap,
      pid: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      base: wrap.classList.contains("is-open") ? OPEN : 0,
      axis: null,
    };
  });

  document.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (!drag.axis) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      /* 가로로 더 움직였을 때만 스와이프 — 아니면 목록 스크롤에 맡긴다 */
      drag.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? "x" : "y";
      if (drag.axis === "y") {
        drag = null;
        return;
      }
      drag.wrap.classList.add("is-dragging");
      if (openWrap && openWrap !== drag.wrap) closeRow(openWrap);
    }
    let reveal = drag.base - dx;
    if (reveal < 0) reveal = 0;                                   /* 오른쪽으로는 늘어나지 않는다 */
    else if (reveal > OPEN) reveal = OPEN + Math.min((reveal - OPEN) * 0.18, 26);
    if (e.cancelable) e.preventDefault();
    setReveal(drag.wrap, reveal);
  });

  function finish(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.wrap.classList.remove("is-dragging");
    if (d.axis !== "x") return;   /* 제자리 탭 — 클릭 처리는 아래 capture 에서 */
    suppressUntil = Date.now() + 400;
    const reveal = d.base - (e.clientX - d.sx);
    if (reveal > SNAP) openRow(d.wrap);
    else closeRow(d.wrap);
  }
  document.addEventListener("pointerup", finish);
  document.addEventListener("pointercancel", () => {
    if (!drag) return;
    const w = drag.wrap;
    drag = null;
    w.classList.remove("is-dragging");
    setReveal(w, w.classList.contains("is-open") ? OPEN : 0);
  });

  /* 스와이프 다음에 따라오는 클릭은 이동으로 보지 않고, 열린 행을 누르면 닫기만 한다.
     삭제 버튼은 그대로 data-action="chat-delete" 로 넘긴다. */
  document.addEventListener("click", (e) => {
    const onAction = e.target.closest && e.target.closest(".chan-swipe-actions");
    if (onAction) return;   /* 드러난 삭제 버튼은 늘 그대로 동작한다 */
    if (Date.now() < suppressUntil) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const wrap = wrapOf(e.target);
    if (openWrap && (!wrap || wrap === openWrap)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeRow(openWrap);
      return;
    }
    if (wrap && openWrap) closeRow(openWrap);
  }, true);

  /* 키보드로 삭제 버튼에 닿으면 그 행을 펼쳐 준다 */
  document.addEventListener("focusin", (e) => {
    const btn = e.target.closest && e.target.closest(".chan-swipe-del");
    const wrap = btn ? wrapOf(btn) : null;
    if (wrap) openRow(wrap);
  });
})();
;
/* ===== js/views/archive.js ===== */
/* ============================================================
   SGMS v2 — 아카이브
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const TYPE = {
    doc: { label: "문서", icon: "doc", cls: "doc" },
    img: { label: "이미지", icon: "image", cls: "img" },
    sheet: { label: "시트", icon: "sheet", cls: "sheet" },
    video: { label: "영상", icon: "video", cls: "video" },
  };

  S.views.archive = function () {
    const me = store.me();
    if (!me) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "아카이브", sub: "연도·부서·행사별 자료를 모아 둡니다." })}
        <div class="card card-pad">${UI.empty("lock", "학생회 로그인이 필요해요", "아카이브는 학생회 임원과 선생님만 열람할 수 있습니다.", `<a class="btn btn-secondary" href="#/login">로그인</a>`)}</div>`;
    }
    if (me.status !== "approved") return S.views.pendingScreen();

    const f = S.ui.archiveFilters || (S.ui.archiveFilters = { year: "all", dept: "all", type: "all", q: "" });
    const st = store.state;
    const years = [2026, 2025, 2024];
    const docs = st.archive;
    const filtered = docs.filter((d) => {
      if (f.year !== "all" && d.year !== Number(f.year)) return false;
      if (f.dept !== "all" && d.deptId !== f.dept) return false;
      if (f.type !== "all" && d.type !== f.type) return false;
      if (f.q) {
        const q = f.q.toLowerCase();
        if (!(d.title + " " + d.event).toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const yearReadOnly = f.year !== "all" && Number(f.year) < st.meta.currentYear;
    const countOf = (fn) => docs.filter(fn).length;

    return h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스",
        title: "아카이브",
        sub: "기획서·예산표·포스터·영상을 행사와 연도별로 모아 둡니다. 새 학년도에는 읽기 전용으로 보관됩니다.",
        actions: h`
          ${UI.yearSwitcher()}
          <button class="btn btn-secondary btn-sm" data-action="archive-upload">${icon("upload")} 자료 올리기</button>`,
      })}

      ${yearReadOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${f.year}학년도 기록은 읽기 전용 아카이브입니다. 새 자료는 지금 학년도(${store.state.meta.currentYear}학년도)에만 올릴 수 있어요.</div></div>` : ""}

      <div class="split-side">
        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">학년도</div>
            <div class="facet-list mt-8">
              ${[["all", "전체 연도", docs.length], ...years.map((y) => [String(y), y + "학년도", countOf((d) => d.year === y)])].map(([id, label, n]) => h`
                <button class="facet ${f.year === id ? "is-active" : ""}" data-action="archive-year" data-arg="${id}">
                  ${label}<span class="n">${n}</span>
                </button>`)}
            </div>
          </section>
          <section class="card card-pad">
            <div class="kicker">부서</div>
            <div class="facet-list mt-8">
              <button class="facet ${f.dept === "all" ? "is-active" : ""}" data-action="archive-dept" data-arg="all">전체 부서<span class="n">${docs.length}</span></button>
              ${st.departments.map((d) => h`
                <button class="facet ${f.dept === d.id ? "is-active" : ""}" data-action="archive-dept" data-arg="${d.id}" data-dept="${d.id}">
                  <span class="dot"></span>${d.name}<span class="n">${countOf((x) => x.deptId === d.id)}</span>
                </button>`)}
            </div>
          </section>
          <section class="card card-pad">
            <div class="kicker">유형</div>
            <div class="facet-list mt-8">
              ${[["all", "전체"], ...Object.entries(TYPE).map(([k, v]) => [k, v.label])].map(([id, label]) => h`
                <button class="facet ${f.type === id ? "is-active" : ""}" data-action="archive-type" data-arg="${id}">
                  ${label}<span class="n">${id === "all" ? docs.length : countOf((d) => d.type === id)}</span>
                </button>`)}
            </div>
          </section>
        </div>

        <div class="stack-16">
          <div class="row gap-8" style="flex-wrap:wrap">
            <div class="input-wrap" style="flex:1;min-width:200px">
              <span class="input-icon">${icon("search")}</span>
              <input class="input" id="archiveSearch" placeholder="파일 이름 · 행사 검색" value="${f.q || ""}" data-filter="archive">
            </div>
            <span class="badge badge-neutral">${filtered.length}개 파일</span>
            <div class="seg">
              <button class="is-active">격자</button>
              <button data-action="archive-list">목록</button>
            </div>
          </div>

          <div class="doc-grid">
            ${filtered.map((d) => {
              const t = TYPE[d.type] || TYPE.doc;
              const dept = store.dept(d.deptId);
              return h`
                <article class="doc-card">
                  <div class="doc-thumb ${t.cls}">${icon(t.icon)}</div>
                  <div class="doc-info">
                    <div class="doc-title">${d.title}</div>
                    <div class="doc-meta">
                      ${dept ? h`<span class="badge badge-dept" data-dept="${dept.id}" style="height:18px;padding:0 5px;font-size:9.5px">${dept.name}</span>` : ""}
                      <span>${d.event}</span><span class="dot-sep">·</span><span>${U.dateLabel(d.date)}</span>
                    </div>
                    <div class="doc-meta">
                      <span>${d.size}</span><span class="dot-sep">·</span><span>${store.user(d.ownerId)?.name || ""}</span>
                      <span class="doc-actions">
                        ${S.archiveHasDownload && S.archiveHasDownload(d) ? h`<button class="btn-icon" style="width:26px;height:26px" data-action="archive-download" data-arg="${d.id}" aria-label="내려받기">${icon("download")}</button>` : h`<span class="faint" style="font-size:10px">파일 없음</span>`}
                        <button class="btn-icon" style="width:26px;height:26px" data-action="archive-info" data-arg="${d.id}" aria-label="정보">${icon("more")}</button>
                      </span>
                    </div>
                  </div>
                </article>`;
            })}
          </div>
          ${filtered.length === 0 ? h`<div class="card card-pad">${UI.empty("folder", "조건에 맞는 파일이 없어요", "학년도나 검색어를 바꿔 보세요. 새 파일은 부서에서 올립니다.")}</div>` : ""}
          <div class="callout">${icon("folder")}<div>파일은 <b>행사 → 연도 → 부서</b> 순서로 자동 정리됩니다. 학년도가 바뀌면 이전 기록은 읽기 전용으로 잠깁니다.</div></div>
        </div>
      </div>
    `;
  };

  S.views.archiveInfoModal = function (id) {
    const d = store.state.archive.find((x) => x.id === id);
    if (!d) return;
    const dept = store.dept(d.deptId);
    UI.modal({
      title: d.title,
      desc: `${d.event} · ${U.dateLabel(d.date)}`,
      body: h`
        <div class="doc-card" style="border:0;padding:0">
          <div class="doc-thumb ${TYPE[d.type]?.cls}" style="width:64px;height:78px">${icon(TYPE[d.type]?.icon || "doc")}</div>
          <div class="doc-info">
            <div class="mt-4">${UI.kv("유형", TYPE[d.type]?.label)}${UI.kv("부서", dept?.name || "공통")}${UI.kv("크기", d.size)}${UI.kv("올린 사람", store.user(d.ownerId)?.name || "—")}${UI.kv("학년도", d.year + "학년도")}</div>
          </div>
        </div>
        <div class="callout mt-16">${icon("lock")}<div>다운로드 기록은 학생회 운영 로그에 남습니다.</div></div>
        ${S.archiveHasDownload && S.archiveHasDownload(d) ? "" : h`<div class="callout mt-12">${icon("info")}<div>이 기록에는 내려받을 파일이 없어요. 자료 정보만 아카이브에 남아 있습니다.</div></div>`}`,
      footer: h`
        ${store.canRemoveArchive(d) ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="archive-del" data-arg="${id}">${icon("trash")} 삭제</button>` : ""}
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>${S.archiveHasDownload && S.archiveHasDownload(d) ? h`<button class="btn" data-action="archive-download" data-arg="${id}">${icon("download")} 내려받기</button>` : ""}`,
    });
  };
})();
;
/* ===== js/views/admin.js ===== */
/* ============================================================
   SGMS v2 — 관리자 콘솔 (승인 · 구성원 · 학년도 · 명렬표)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function guard() {
    const me = store.me();
    if (!me || me.status !== "approved") return S.views.council();
    if (!store.canViewAll()) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "관리자 콘솔" })}
        <div class="card card-pad">${UI.empty("lock", "관리자만 열 수 있어요", "전교회장·전교부회장·부서장(부장단)·선생님 계정으로 로그인해 주세요.")}</div>`;
    }
    return null;
  }

  /* 가입 신청 이름 ↔ 명렬표 이름 대조 결과 — 승인 권한자 화면에서만 그린다.
     명렬표(v2_roster)는 승인 권한이 있는 계정만 읽으므로 일반 학생에게는 나오지 않는다.
     승인 카드와 ‘인증 사진 크게 보기’ 창이 같은 판단을 쓰도록 여기 한 곳에 둔다. */
  function rosterCheckBlock(u) {
    if (!u || u.signupRole === "teacher") return "";
    const chk = store.rosterCheck(u);
    if (!chk || chk.state === "none") return "";
    if (chk.state === "match") {
      return h`<div class="roster-check is-ok">${icon("checkCircle")}<div><b>명렬표 일치</b><span>${chk.rosterName}</span></div></div>`;
    }
    if (chk.state === "mismatch") {
      return h`<div class="roster-check is-bad">${icon("alert")}<div>
        <b>명렬표 이름과 달라요</b>
        <span>신청: <b>${chk.signupName || "이름 없음"}</b> · 명렬표: <b>${chk.rosterName}</b></span>
      </div></div>`;
    }
    if (chk.state === "missing") {
      return h`<div class="roster-check is-warn">${icon("alert")}<div>
        <b>명렬표에 없는 학번</b>
        <span>${chk.studentId} 학번으로는 명렬표에서 이름을 찾지 못했어요. 학번을 확인하거나 명렬표를 먼저 올려 주세요.</span>
      </div></div>`;
    }
    return h`<div class="roster-check is-warn">${icon("info")}<div>
      <b>명렬표가 없어 대조할 수 없어요</b>
      <span>관리자 콘솔 → 학년도 · 명렬표에서 명렬표를 올리면 이름이 자동으로 대조됩니다.</span>
    </div></div>`;
  }
  S.views.rosterCheckBlock = rosterCheckBlock;

  function approvalCard(u) {
    const dept = store.dept(u.requestedDept);
    const v = u.verification;
    /* 교사 가입 신청 — 학생증 사진 대신 이메일로 확인하고, 승인은 회장단·선생님만.
       소속 부서는 학생회 부서가 아니라 학교 부서 이름(schoolDept)이다. */
    const isTeacher = u.signupRole === "teacher";
    /* 학년·반은 학번에서 바로 나온다(20328 → 2학년 3반) — 따로 저장해 둔 값을 쓰지 않는다. */
    const cls = isTeacher ? "" : U.studentClassLabel(u.studentId);
    const schoolDept = String(u.schoolDept || u.requestedDept || "").trim();
    const canTeacher = store.canApproveTeacher();
    return h`
      <article class="approval-card">
        ${(!isTeacher && v?.photo)
          ? h`<button class="verify-thumb" data-action="verify-view" data-arg="${u.id}" aria-label="인증 사진 크게 보기">
              <img src="${v.photo}" alt="${u.name} 재학생 인증 사진">
              <span class="zoom">${icon("search")}</span>
            </button>`
          : UI.avatar(u, "avatar-lg")}
        <div class="approval-main">
          <div class="approval-name">${u.name}
            ${store.isReapplied(u) ? h`<span class="badge badge-danger">재신청</span>` : ""}
            ${isTeacher
              ? h`<span class="badge badge-info">교사 신청</span>`
              : h`<span class="faint" style="font-weight:400;font-size:11px">${[u.studentId, cls].filter(Boolean).join(" · ")}</span>${v?.type ? h`<span class="badge badge-neutral">${v.type === "idcard" ? "학생증" : "리로스쿨"}</span>` : ""}`}
          </div>
          <div class="approval-meta">
            <span>${u.email}</span><span class="dot-sep">·</span>
            <span>${isTeacher
              ? h`교사 · ${schoolDept || "소속 부서 미입력"}`
              : h`${u.signupRole === "council" ? h`학생회 <b>${dept?.name || "미지정"}</b>` : "일반 학생"}`}</span><span class="dot-sep">·</span>
            <span>${U.relative(u.appliedAt)} 신청</span>
          </div>
          ${store.isReapplied(u) ? h`<div class="approval-note">이전에 거부된 신청을 고쳐 다시 냈어요${u.rejectReason ? ` · 거부 사유: ${u.rejectReason}` : ""}</div>` : ""}
          ${u.note ? h`<div class="approval-note">“${u.note}”</div>` : ""}
          ${rosterCheckBlock(u)}
          <div class="verify-line">${isTeacher
            ? h`${icon("user")} 이메일·이름을 확인하면 승인됩니다. 소속 — <b>${schoolDept || "미입력"}</b>`
            : h`${icon("image")} 인증 사진 확인 후 승인하면 <b>즉시 삭제</b>됩니다${v?.size ? " · " + U.bytesLabel(v.size) : ""}`}</div>
        </div>
        <div class="approval-actions">
          ${isTeacher
            ? (canTeacher
              ? h`<button class="btn btn-sm" data-action="verify-approve" data-arg="${u.id}">선생님 승인</button>`
              : h`<span class="badge badge-warn">회장단 · 선생님 확인 대기</span>`)
            : h`<button class="btn btn-sm" data-action="verify-approve" data-arg="${u.id}">재학생 승인</button>`}
          ${u.signupRole === "council" ? h`<button class="btn btn-secondary btn-sm" data-action="approve-open" data-arg="${u.id}">부서 임명</button>` : ""}
          <button class="btn btn-ghost btn-sm" data-action="reject-open" data-arg="${u.id}">거부</button>
        </div>
      </article>`;
  }

  S.views.admin = function (tab) {
    const blocked = guard();
    if (blocked) return blocked;
    const me = store.me();
    const st = store.state;
    const pending = store.pendingUsers();
    /* 거부 뒤 다시 신청한 계정도 다시 검토 큐에 올린다(본인은 status 를 바꿀 수 없어 rejected 그대로). */
    const reaffirmed = store.reapplyQueue().filter((u) => !pending.some((p) => p.id === u.id));
    const reviewQueue = [...reaffirmed, ...pending];
    const members = store.directory();
    const tabs = [
      { id: "approvals", label: "승인 대기", count: reviewQueue.length, show: store.canApprove() },
      { id: "members", label: "구성원", count: members.length, show: true },
      { id: "years", label: "학년도 · 명렬표", count: null, show: store.canApprove() },
      { id: "submissions", label: "전 부서 제출물", count: store.isExecOfficer() ? store.submissions().length : null, show: store.isExecOfficer() },
    ].filter((t) => t.show);
    const asked = String(tab || "").trim();
    const allowed = !asked || tabs.some((t) => t.id === asked);
    const active = allowed ? (asked || tabs[0].id) : "";
    /* 주소로 들어온 탭이 이 계정에 열리지 않는 탭이면 다른 탭 내용을 대신 보여 주지 않는다. */
    if (!allowed) {
      const reason = {
        approvals: "가입 승인은 부장단과 선생님만 처리할 수 있어요.",
        years: "학년도 전환과 명렬표 관리는 부장단과 선생님만 할 수 있어요.",
        submissions: "전 부서 제출물은 회장단만 볼 수 있어요.",
        members: "구성원 관리는 학생회 전체를 볼 수 있는 계정만 열 수 있어요.",
      }[asked] || "이 계정에는 열리지 않는 화면이에요.";
      return h`
        ${UI.pageHead({ eyebrow: "학생회 워크스페이스", title: "관리자 콘솔", sub: "이 화면은 볼 수 있는 권한이 없어요." })}
        <div class="card card-pad">${UI.empty("lock", "열 수 없는 화면이에요", reason,
          `<a class="btn btn-secondary" href="#/council">학생회 홈으로</a>`)}</div>`;
    }

    return h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스",
        title: "관리자 콘솔",
        sub: "가입 승인과 부서 배정, 학년도 전환, 명렬표를 웹에서 관리합니다.",
        actions: h`${store.canApprove() && reviewQueue.length ? h`<span class="badge badge-warn">가입 승인 ${reviewQueue.length}명</span>` : ""}${store.canReviewPoster() && store.pendingPosters().length ? h`<span class="badge badge-info">선생님 승인 · 포스터 ${store.pendingPosters().length}건</span>` : ""}`,
      })}
      <div class="tabs mb-20">
        ${tabs.map((t) => h`
          <a class="tab ${active === t.id ? "is-active" : ""}" href="#/admin/${t.id}">
            ${t.label}${t.count != null ? h`<span class="tab-count">${t.count}</span>` : ""}
          </a>`)}
      </div>

      ${active === "approvals" ? renderApprovals(reviewQueue) : ""}
      ${active === "members" ? renderMembers(members) : ""}
      ${active === "years" ? renderYears() : ""}
      ${active === "submissions" && store.isExecOfficer() ? S.views.execSubmissionsPanel({ compact: true }) : ""}
    `;
  };

  /* 포스터 승인 카드 — 승인·반려는 선생님만. 회장단·관리자가 보면 상태 안내만 보여 준다. */
  function posterApprovalCard(p) {
    const author = store.user(p.requestedBy || p.designerId);
    const canReview = store.canReviewPoster();
    return h`
      <article class="pa-card">
        <div class="pa-thumb">
          ${p.image
            ? h`<img src="${p.image}" alt="${p.title || "포스터"}">`
            : (S.posterArt ? h`<span class="pa-art">${S.posterArt(p)}</span>` : h`<span class="pa-noimg">${icon("palette")}</span>`)}
        </div>
        <div class="pa-main">
          <div class="pa-title">${p.title || "이름 없는 포스터"}</div>
          <div class="pa-meta">${p.event || "행사 미지정"} · ${author?.name || "—"} · ${U.relative(p.requestedAt || p.createdAt || p.date)} 요청</div>
          ${p.note ? h`<p class="pa-note">${p.note}</p>` : ""}
          ${canReview ? "" : h`<p class="pa-note pa-lock">선생님 승인 대기 중이에요. 승인·반려는 선생님만 할 수 있습니다.</p>`}
        </div>
        <div class="pa-actions">
          <button class="btn btn-secondary btn-sm" data-action="poster-download" data-arg="${p.id}">${icon("download")} 내려받기</button>
          <button class="btn btn-secondary btn-sm" data-action="poster-view" data-arg="${p.id}">${icon("search")} 크게 보기</button>
          ${canReview ? h`
            <button class="btn btn-sm" data-action="poster-review" data-arg="${p.id}|ok">${icon("check")} 승인</button>
            <button class="btn btn-secondary btn-sm" data-action="poster-review" data-arg="${p.id}|no">반려</button>` : h`<span class="badge badge-info">선생님 승인 대기</span>`}
        </div>
      </article>`;
  }

  S.posterApprovalCard = posterApprovalCard;

  /* 이번 주(최근 7일) 승인·거부 처리와 평균 처리 시간 — 실제 계정 기록만 센다. */
  function approvalStats() {
    const since = Date.now() - 7 * 86400000;
    const inWeek = (iso) => {
      const t = new Date(iso || 0).getTime();
      return t && t >= since;
    };
    const users = store.state.users || [];
    const approved = users.filter((u) => u.status === "approved" && inWeek(u.approvedAt));
    const rejected = users.filter((u) => u.status === "rejected" && inWeek(u.rejectedAt));
    const spans = [...approved, ...rejected]
      .map((u) => {
        const end = new Date(u.approvedAt || u.rejectedAt || 0).getTime();
        const start = new Date(u.createdAt || 0).getTime();
        return end && start && end > start ? end - start : null;
      })
      .filter((v) => v != null);
    const avgMs = spans.length ? spans.reduce((a, b) => a + b, 0) / spans.length : null;
    const hours = avgMs == null ? null : avgMs / 3600000;
    return {
      approved: approved.length,
      rejected: rejected.length,
      avgLabel: hours == null ? "—" : hours < 1 ? Math.max(1, Math.round(hours * 60)) + "분" : hours < 48 ? Math.round(hours) + "시간" : Math.round(hours / 24) + "일",
    };
  }

  function renderApprovals(pending) {
    const reviewStats = approvalStats();
    return h`

      <div class="split-main mt-16">
        <section class="card">
          <div class="card-head">
            <div><h2 class="section-title">가입 승인 대기</h2><div class="section-desc">승인하면 부서와 직책을 함께 배정합니다.</div></div>
            <span class="badge badge-warn">${pending.length}건</span>
          </div>
          <div class="card-body" style="padding-top:10px">
            ${pending.length ? h`<div class="stack-16">${pending.map(approvalCard)}</div>` : UI.empty("checkCircle", "대기 중인 신청이 없어요", "새 신청이 오면 이곳에 표시됩니다.")}
          </div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">승인 절차</div>
            <div class="timeline mt-8">
              <div class="timeline-item"><b style="font-size:12px">1. 가입 신청</b><div class="faint" style="font-size:11.5px">재학생 학번·학생증 / 교사 이메일</div></div>
              <div class="timeline-item"><b style="font-size:12px">2. 확인과 승인</b><div class="faint" style="font-size:11.5px">부서와 직책을 정해 승인해요</div></div>
              <div class="timeline-item ok"><b style="font-size:12px">3. 워크스페이스 사용</b><div class="faint" style="font-size:11.5px">부서 화면 자동 오픈</div></div>
            </div>
          </section>
          <div class="callout">${icon("lock")}<div>가입 승인은 부장단과 선생님이 처리해요. 선생님 가입은 회장단과 기존 선생님이 승인해요.</div></div>
          <section class="card card-pad">
            <div class="kicker">이번 주 처리</div>
            <div class="stack-16 mt-8">
              ${UI.kv("승인", reviewStats.approved ? reviewStats.approved + "명" : "—")}
              ${UI.kv("거부", reviewStats.rejected ? reviewStats.rejected + "명" : "—")}
              ${UI.kv("평균 처리 시간", reviewStats.avgLabel)}
            </div>
          </section>
        </div>
      </div>

      ${store.canReviewPoster() ? h`
        <div class="sec-head mt-24 tech-only">
          <div><h2>선생님 승인 — 포스터</h2><div class="sec-sub">문예부가 올린 포스터는 선생님만 승인·반려할 수 있어요. 가입·부서 승인과 따로 처리됩니다.</div></div>
          <span class="badge ${store.pendingPosters().length ? "badge-info" : "badge-neutral"}">${store.pendingPosters().length}건</span>
        </div>
        <section class="card teacher-approve">
          <div class="card-body" style="padding-top:8px">
            ${store.pendingPosters().length
              ? h`<div class="stack-12">${store.pendingPosters().map(posterApprovalCard)}</div>`
              : UI.empty("palette", "선생님 승인을 기다리는 포스터가 없어요", "문예부가 승인을 요청하면 이곳에 표시됩니다.")}
          </div>
        </section>` : ""}
    `;
  }

  function renderMembers(members) {
    const f = S.ui.memberFilter || (S.ui.memberFilter = { q: "", dept: "all", role: "all" });
    const kindOf = (u) => store.roleKind(u);
    const counts = {
      all: members.length,
      council: members.filter((u) => kindOf(u) === "council").length,
      student: members.filter((u) => kindOf(u) === "student").length,
      teacher: members.filter((u) => kindOf(u) === "teacher").length,
    };
    const list = members.filter((u) => {
      /* 소속 필터 — 일반 학생 / 선생님 / 학생회 부서 */
      if (f.dept === "student" && kindOf(u) !== "student") return false;
      else if (f.dept === "teacher" && kindOf(u) !== "teacher") return false;
      else if (f.dept !== "all" && f.dept !== "student" && f.dept !== "teacher" && u.deptId !== f.dept) return false;
      /* 권한 필터 */
      if (f.role === "leader") {
        if (!(u.role === "president" || u.role === "teacher" || store.isDeptHead(u))) return false;
      } else if (f.role === "council") {
        if (kindOf(u) !== "council") return false;
      } else if (f.role === "student") {
        if (kindOf(u) !== "student") return false;
      } else if (f.role === "teacher") {
        if (kindOf(u) !== "teacher") return false;
      } else if (f.role !== "all" && u.role !== f.role) return false;
      if (f.q && !(u.name + u.email + (u.studentId || "")).toLowerCase().includes(f.q.toLowerCase())) return false;
      return true;
    });
    /* 학번 오름차순(1학년 → 3학년, 번호순). 학번이 없는 교사·계정은 뒤로. */
    const idKey = (u) => String(u.studentId || "").replace(/\D/g, "");
    list.sort((a, b) => {
      const x = idKey(a), y = idKey(b);
      if (!x && !y) return String(a.name).localeCompare(String(b.name), "ko");
      if (!x) return 1;
      if (!y) return -1;
      return x.localeCompare(y, "en", { numeric: true });
    });
    const deptLabel = (u) => {
      const kind = kindOf(u);
      if (kind === "teacher") return h`<span class="badge badge-neutral">선생님</span>`;
      if (kind === "student") return h`<span class="badge badge-neutral">일반 학생</span>`;
      const d = store.dept(u.deptId);
      return d ? h`<span class="badge badge-dept" data-dept="${d.id}"><span class="dot"></span>${d.name}</span>` : h`<span class="badge badge-info">회장단</span>`;
    };
    return h`
      <div class="row gap-8 mb-16" style="flex-wrap:wrap">
        <div class="input-wrap" style="flex:1;min-width:200px">
          <span class="input-icon">${icon("search")}</span>
          <input class="input" id="memberSearch" placeholder="이름 · 학번 · 이메일 검색" value="${f.q}" data-filter="member">
        </div>
        <select class="select" id="memberDept" style="width:170px" data-filter-select="memberDept">
          <option value="all">전체 소속</option>
          <option value="council" disabled>— 학생회 —</option>
          ${store.state.departments.map((d) => h`<option value="${d.id}" ${f.dept === d.id ? "selected" : ""}>${d.name}</option>`)}
          <option value="student" ${f.dept === "student" ? "selected" : ""}>일반 학생</option>
          <option value="teacher" ${f.dept === "teacher" ? "selected" : ""}>선생님</option>
        </select>
        <select class="select" id="memberRole" style="width:150px" data-filter-select="memberRole">
          <option value="all">전체 권한</option>
          <option value="leader" ${f.role === "leader" ? "selected" : ""}>부장단</option>
          <option value="council" ${f.role === "council" ? "selected" : ""}>학생회 부원</option>
          <option value="student" ${f.role === "student" ? "selected" : ""}>${store.roleLabel("student")}</option>
          <option value="teacher" ${f.role === "teacher" ? "selected" : ""}>${store.roleLabel("teacher")}</option>
          <option value="president" ${f.role === "president" ? "selected" : ""}>${store.roleLabel("president")}</option>
          <option value="vice" ${f.role === "vice" ? "selected" : ""}>${store.roleLabel("vice")}</option>
          <option value="admin" ${f.role === "admin" ? "selected" : ""}>${store.roleLabel("admin")}</option>
        </select>
        <span class="badge badge-neutral">${list.length}명</span>
      </div>

      <div class="chip-row member-kinds">
        <button class="chip chip-sm ${f.dept === "all" && f.role === "all" ? "is-active" : ""}" data-action="member-kind" data-arg="all">전체 <span class="count">${counts.all}</span></button>
        <button class="chip chip-sm ${f.role === "council" ? "is-active" : ""}" data-action="member-kind" data-arg="council">학생회 <span class="count">${counts.council}</span></button>
        <button class="chip chip-sm ${f.role === "student" || f.dept === "student" ? "is-active" : ""}" data-action="member-kind" data-arg="student">일반 학생 <span class="count">${counts.student}</span></button>
        <button class="chip chip-sm ${f.role === "teacher" || f.dept === "teacher" ? "is-active" : ""}" data-action="member-kind" data-arg="teacher">선생님 <span class="count">${counts.teacher}</span></button>
      </div>

      <div class="card table-wrap mt-12">
        <table class="table">
          <thead><tr><th>구성원</th><th>소속</th><th>직책</th><th>권한</th><th>최근 활동</th><th></th></tr></thead>
          <tbody>
            ${list.length ? list.map((u) => {
              const d = store.dept(u.deptId);
              const kind = kindOf(u);
              return h`
                <tr>
                  <td>
                    <div class="member-cell">
                      ${UI.avatar(u, "avatar-sm")}
                      <div><div class="n">${u.name}${u.id === store.me().id ? U.raw(' <span class="badge badge-info">나</span>') : ""}${u.transferred ? U.raw(' <span class="badge badge-neutral">전출</span>') : ""}</div><div class="e">${u.studentId || (u.role === "teacher" ? "교사" : "학번 비공개")}${u.email ? " · " + u.email : ""}</div></div>
                    </div>
                  </td>
                  <td>${deptLabel(u)}</td>
                  <td>${kind === "student" ? h`<span class="faint">—</span>` : (u.position || "—")}</td>
                  <td>${UI.badge(kind === "student" ? "neutral" : "approved", store.leaderLabel(u))}</td>
                  <td class="faint" style="font-size:11.5px">${U.relative(u.lastActive)}</td>
                  <td class="num"><button class="btn-icon" data-action="member-edit" data-arg="${u.id}" aria-label="${u.name} 정보 수정">${icon("more")}</button></td>
                </tr>`;
            }) : h`<tr><td colspan="6" style="padding:22px;text-align:center" class="faint">조건에 맞는 구성원이 없어요.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="callout mt-16">${icon("users")}<div>${store.roleLabel("student")}은 학생 앱만 쓰고, 학생회 부서를 배정하면 워크스페이스·선도·승인 기능이 함께 열립니다. 학년도가 바뀌면 새 명렬표를 올리고 부서를 일괄 교체할 수 있어요.</div></div>
    `;
  }

  function renderYears() {
    const st = store.state;
    const size = Object.keys(st.roster).length;
    return h`
      <section class="card card-pad">
        <div class="sec-head">
          <div><h2>지금 학년도</h2><div class="sec-sub">학년도 전환과 지난 기록 보기는 아카이브에서 합니다.</div></div>
          <span class="badge badge-ok">운영 중</span>
        </div>
        <div class="year-current-row">
          <div class="yc-y">${st.meta.currentYear}</div>
          <div class="yc-meta">
            <div>현재 학년도 · 운영 중</div>
            <div class="faint">부서 ${st.departments.length}개 · 명렬표 ${size}명</div>
          </div>
          <a class="btn btn-secondary btn-sm" href="#/archive">${icon("archive")} 지난 학년도 기록 보기</a>
        </div>
      </section>

      <div class="split-main mt-16">
        <section class="card card-pad">
          <div class="sec-head">
            <div><h2>새 학년도 준비</h2><div class="sec-sub">진급 전에 다음 학년도 데이터를 미리 준비합니다.</div></div>
            <span class="badge badge-info">미리보기</span>
          </div>
          <div class="grid grid-2 mt-12">
            <div class="box-soft">
              <div class="kicker" style="color:var(--ok)">이어지는 것</div>
              <ul class="rule-list mt-8">
                <li>부서 구조와 권한 템플릿</li>
                <li>기획서 · 예산 · 체육제 기록</li>
                <li>아카이브 파일 (읽기 전용)</li>
                <li>학생회 공용 계정</li>
              </ul>
            </div>
            <div class="box-soft">
              <div class="kicker" style="color:var(--warn)">새로 시작하는 것</div>
              <ul class="rule-list mt-8">
                <li>명렬표 (새 학년도)</li>
                <li>부서원 · 직책</li>
                <li>급식 · 아침 선도 기록</li>
                <li>예산 집행 내역</li>
              </ul>
            </div>
          </div>
          <div class="row gap-8 mt-16">
            <button class="btn" data-action="new-year-prepare">${icon("refresh")} 새 학년도 준비하기</button>
            <button class="btn btn-secondary" data-action="archive-open">${icon("archive")} 지난 기록 보기</button>
          </div>
          <div class="callout callout-warn mt-16">${icon("alert")}<div>학년도 전환은 <b>되돌릴 수 없는 작업</b>입니다. 지난 학년도 기록은 아카이브에 보관됩니다.</div></div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">명렬표</div>
            <div class="row" style="justify-content:space-between;margin-top:8px">
              <div><div class="num-lg">${size}<span style="font-size:13px;color:var(--gray-40)">명</span></div><div class="faint" style="font-size:11px">명렬표에 등록된 학생</div></div>
              <span class="badge badge-ok">최신</span>
            </div>
            <a class="btn btn-secondary btn-sm btn-block mt-12" href="#/admin/roster">${icon("upload")} 명렬표 관리</a>
          </section>
          <div class="callout">${icon("info")}<div>명렬표는 앱 안에만 저장하고, 임원·선생님만 조회할 수 있어요.</div></div>
        </div>
      </div>
    `;
  }

  /* ── 명렬표 관리 (별도 탭) ─────────────────────────── */

  /* 저장된 명렬표 관리 상태 — 검색어 · 학년 필터 · 더 보기 수 · 편집/삭제 중인 행.
     화면은 상태가 바뀔 때마다 다시 그려지므로(검색 입력·Firestore 동기화) 이런 값은
     S.ui 에 둔다. 입력 중인 값도 여기에 적어 두어 다시 그려도 사라지지 않는다. */
  const RM_PAGE = 40;
  const RM_MORE = 120;

  function mgrState() {
    const m = (S.ui.rosterMgr = S.ui.rosterMgr || {});
    if (typeof m.q !== "string") m.q = "";
    if (!m.grade) m.grade = "all";
    if (!m.limit) m.limit = RM_PAGE;
    if (m.edit === undefined) m.edit = null;
    if (m.confirm === undefined) m.confirm = null;
    if (typeof m.addId !== "string") m.addId = "";
    if (typeof m.addName !== "string") m.addName = "";
    if (m.flash === undefined) m.flash = null;
    if (m.reveal === undefined) m.reveal = null;
    if (typeof m.scroll !== "number") m.scroll = 0;
    return m;
  }

  /* 학년은 학번에서 나온다 (20328 → 2학년). 학번 규칙에 맞지 않는 값은 ‘기타’. */
  function gradeOf(id) {
    const p = U.parseStudentId(id);
    return p ? String(p.grade) : "etc";
  }

  /* app.js의 버튼 동작(수정·추가·삭제)이 같은 상태와 규칙을 쓰도록 내보낸다. */
  S.rosterManage = { state: mgrState, gradeOf, page: RM_PAGE, more: RM_MORE };

  function rosterRow(rec, m) {
    const editing = !!m.edit && m.edit.original === rec.id;
    const asking = m.confirm === rec.id;
    const flash = m.flash === rec.id;
    /* 학년·반은 학번에서 바로 나온다 — 저장된 별도 값을 쓰지 않는다. */
    const parsed = U.parseStudentId(rec.id);
    if (editing) {
      return h`
        <div class="rm-row is-editing ${flash ? "is-flash" : ""}" data-row="${rec.id}" role="row">
          <div class="rm-edit">
            <input class="input rm-in-id" id="rosterEditId" value="${m.edit.id}" inputmode="numeric" maxlength="5" autocomplete="off" aria-label="학번">
            <input class="input rm-in-name" id="rosterEditName" value="${m.edit.name}" maxlength="20" autocomplete="off" aria-label="이름">
            <div class="rm-edit-btns">
              <button class="btn btn-sm" data-action="roster-edit-save" data-arg="${rec.id}">${icon("check")} 저장</button>
              <button class="btn btn-ghost btn-sm" data-action="roster-edit-cancel">취소</button>
            </div>
          </div>
        </div>`;
    }
    return h`
      <div class="rm-row ${asking ? "is-confirm" : ""} ${flash ? "is-flash" : ""}" data-row="${rec.id}" role="row">
        <span class="rm-id">${rec.id}${parsed
          ? h`<em class="rm-cls" title="${parsed.full}" aria-label="${parsed.full}">${parsed.grade}-${parsed.cls}</em>`
          : h`<em class="rm-cls is-bad" title="학번 규칙에 맞지 않음" aria-label="학번 규칙에 맞지 않음">확인</em>`}</span>
        <span class="rm-name">${rec.name || h`<span class="faint">이름 없음</span>`}</span>
        <span class="rm-actions">
          ${asking
            ? h`<span class="rm-ask">지울까요?</span>
                <button class="btn btn-danger btn-sm" data-action="roster-delete-confirm" data-arg="${rec.id}">삭제</button>
                <button class="btn btn-ghost btn-sm" data-action="roster-delete-cancel">취소</button>`
            : h`<button class="btn btn-ghost btn-sm" data-action="roster-edit" data-arg="${rec.id}" aria-label="${rec.id} ${rec.name} 수정">${icon("edit")} 수정</button>
                <button class="btn btn-ghost btn-sm rm-del" data-action="roster-delete" data-arg="${rec.id}" aria-label="${rec.id} ${rec.name} 삭제">${icon("trash")} 삭제</button>`}
        </span>
      </div>`;
  }

  /* 저장된 명렬표 — 검색·학년 필터·인라인 수정·삭제·1명 추가.
     400명이 넘어도 화면이 무거워지지 않도록 처음 40명만 그리고
     ‘더 보기’로 120명씩 이어 붙인다(목록 안에서만 스크롤). */
  function rosterManageCard(size) {
    const st = store.state;
    const m = mgrState();
    const ids = Object.keys(st.roster || {});
    const byGrade = { all: ids.length };
    ids.forEach((id) => {
      const g = gradeOf(id);
      byGrade[g] = (byGrade[g] || 0) + 1;
    });
    const q = m.q.trim().toLowerCase();
    let rows = ids.map((id) => ({ id, name: String(st.roster[id] == null ? "" : st.roster[id]) }));
    if (m.grade !== "all") rows = rows.filter((r) => gradeOf(r.id) === m.grade);
    if (q) rows = rows.filter((r) => r.id.toLowerCase().indexOf(q) >= 0 || r.name.toLowerCase().indexOf(q) >= 0);
    rows.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
    const shown = rows.slice(0, m.limit);
    const chips = [["all", "전체", byGrade.all], ["1", "1학년", byGrade["1"] || 0], ["2", "2학년", byGrade["2"] || 0], ["3", "3학년", byGrade["3"] || 0]];
    if (byGrade.etc) chips.push(["etc", "기타", byGrade.etc]);

    /* 다시 그린 뒤 목록 스크롤 위치를 되살리고, 방금 고친 행은 그 자리로 데려간다. */
    const revealId = m.reveal;
    m.reveal = null;
    S.app.after(() => {
      const box = U.qs(".rm-list");
      if (!box) return;
      if (revealId) {
        const row = box.querySelector(`.rm-row[data-row="${revealId}"]`);
        if (row) {
          const offset = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
          box.scrollTop = Math.max(0, box.scrollTop + offset - Math.max(0, (box.clientHeight - row.offsetHeight) / 2));
        }
      } else if (m.scroll) {
        box.scrollTop = m.scroll;
      }
    });

    return h`
      <section class="card card-roster-mgr mt-16" id="rosterManage">
        <div class="card-head">
          <div>
            <h2 class="section-title">저장된 명렬표</h2>
            <div class="section-desc">지금 저장된 ${size}명입니다. 이름·학번을 바로 고치거나 지우고, 빠진 학생을 넣을 수 있어요. 바꾸면 바로 저장됩니다.</div>
          </div>
          <span class="badge ${size ? "badge-ok" : "badge-warn"}">${size}명</span>
        </div>
        <div class="card-body">
          <div class="rm-add">
            <div class="rm-add-row">
              <input class="input rm-add-id" id="rosterAddId" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="학번" value="${m.addId}" aria-label="추가할 학생 학번 5자리">
              <input class="input rm-add-name" id="rosterAddName" maxlength="20" autocomplete="off" placeholder="이름" value="${m.addName}" aria-label="추가할 학생 이름">
              <button class="btn btn-sm rm-add-btn" data-action="roster-add">${icon("plus")} 추가</button>
            </div>
            <div class="helper mt-8" id="rosterAddHint">전학생·빠진 학생을 엑셀 없이 한 명씩 넣습니다. <b>학번 5자리</b>와 이름을 적고 <b>추가</b>를 누르세요.</div>
          </div>

          <div class="rm-tools">
            <div class="input-wrap rm-search">
              <span class="input-icon">${icon("search")}</span>
              <input class="input" id="rosterSearch" autocomplete="off" placeholder="이름 · 학번 검색" value="${m.q}" data-filter="roster-manage" aria-label="명렬표에서 이름 또는 학번 검색">
            </div>
            <div class="chip-row">
              ${chips.map(([key, label, count]) => h`
                <button class="chip chip-sm ${m.grade === key ? "is-active" : ""}" data-action="roster-grade" data-arg="${key}" aria-pressed="${m.grade === key ? "true" : "false"}">
                  ${label}<span class="count">${count}</span>
                </button>`)}
            </div>
            <button class="btn btn-secondary btn-sm rm-load" data-action="roster-load-current">${icon("edit")} 현재 명렬표 불러와 일괄 수정</button>
          </div>

          ${size === 0
            ? h`<div class="mt-12">${UI.empty("users", "아직 명렬표가 없어요", "아래 ‘명렬표 올리기’에서 엑셀을 올리거나, 위에서 한 명씩 추가해 주세요.")}</div>`
            : rows.length === 0
              ? h`<div class="rm-none">
                  <span>${q ? `“${m.q.trim()}”에 맞는 학생이 없어요` : "이 학년에는 학생이 없어요"}</span>
                  <button class="btn btn-secondary btn-sm" data-action="roster-search-clear">검색·필터 지우기</button>
                </div>`
              : h`
                <div class="rm-list" role="table" aria-label="저장된 명렬표">
                  <div class="rm-head" role="row">
                    <span role="columnheader">학번</span><span role="columnheader">이름</span><span class="rm-head-act" role="columnheader">관리</span>
                  </div>
                  ${shown.map((rec) => rosterRow(rec, m))}
                </div>
                <div class="rm-foot">
                  <span class="helper">${rows.length === size ? `${size}명 중 ${shown.length}명 표시` : `검색 결과 ${rows.length}명 중 ${shown.length}명 표시`}</span>
                  ${rows.length > shown.length
                    ? h`<button class="btn btn-secondary btn-sm" data-action="roster-more">더 보기 (외 ${rows.length - shown.length}명)</button>`
                    : ""}
                </div>`}
        </div>
      </section>`;
  }

  S.views.adminRoster = function () {
    const blocked = guard();
    if (blocked) return blocked;
    const st = store.state;
    const size = Object.keys(st.roster || {}).length;
    const previewMap = S.ui.rosterPreview || null;
    /* 미리보기도 학번 숫자 오름차순 — 붙여넣은 순서와 상관없이 1학년 → 3학년, 번호순 */
    const entries = previewMap
      ? Object.entries(previewMap).sort((a, b) => String(a[0]).localeCompare(String(b[0]), "en", { numeric: true }))
      : [];
    const meta = S.ui.rosterMeta || null;
    const stats = meta && meta.stats ? meta.stats : null;
    const skipped = stats ? (stats.empty || 0) + (stats.skipped || 0) : 0;
    const csvText = S.ui.rosterCsv || "";
    const sourceLabel = meta && meta.fileName
      ? `${meta.fileName}${meta.sheetName ? ` · ${meta.sheetName} 시트` : ""}`
      : "직접 붙여넣기";
    S.sheet.preload();
    return h`
      ${UI.pageHead({
        eyebrow: "관리자 콘솔",
        title: "명렬표 관리",
        sub: "저장된 명렬표를 바로 고치고, 엑셀을 올려 한 번에 교체할 수 있습니다. 저장하면 가입 신청 시 이름이 자동으로 채워집니다.",
        actions: h`<a class="btn btn-secondary btn-sm" href="#/admin/years">${icon("arrowLeft")} 학년도</a>`,
      })}
      <div class="grid grid-stats">
        ${UI.stat({ label: "등록된 학생", value: size, unit: "명", sub: "명렬표 기준", iconName: "users" })}
        ${UI.stat({ label: "마지막 수정", value: "오늘", sub: "함석민", iconName: "clock" })}
        ${UI.stat({ label: "가입 신청 자동완성", value: "정상", sub: "학번 → 이름", iconName: "checkCircle", tone: "soft-ok" })}
        ${UI.stat({ label: "공개 여부", value: "비공개", sub: "임원·선생님만 조회", iconName: "lock" })}
      </div>

      ${rosterManageCard(size)}

      <div class="split-main mt-16">
        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><div><h2>명렬표 올리기</h2><div class="sec-sub">엑셀(.xlsx · .xls) · CSV · JSON을 올리면 시스템이 쓰는 ‘학번,이름’으로 정리합니다.</div></div><span class="badge badge-info">관리자 전용</span></div>
            <label class="roster-drop mt-12" for="rosterFile" data-roster-drop style="cursor:pointer">
              <span class="ic">${icon("upload")}</span>
              <span class="t">엑셀 파일 선택 또는 끌어다 놓기</span>
              <span class="s" data-default="명렬표.xlsx · 명렬표.xls · 명렬표.csv">명렬표.xlsx · 명렬표.xls · 명렬표.csv</span>
              <input type="file" id="rosterFile" accept=".xlsx,.xls,.xlsm,.csv,.json,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden data-action="roster-file">
            </label>
            <div class="helper mt-8">‘학번’과 ‘이름’ 열이 있는 파일을 올려 주세요. 없으면 ‘학년·반·번호’ 열로 학번을 만들어요.</div>

            <div class="field mt-16">
              <div class="roster-label-row">
                <label class="label" for="rosterText">정리된 명렬표 — ‘학번,이름’ CSV</label>
                <button class="btn btn-ghost btn-sm" data-action="roster-copy-csv">${icon("copy")} CSV 복사</button>
              </div>
              <textarea class="textarea roster-text" id="rosterText" rows="8" spellcheck="false" aria-label="정리된 명렬표 CSV" placeholder="엑셀을 올리면 여기에 ‘학번,이름’으로 정리됩니다.
20101,김도윤
20102,서예준">${csvText}</textarea>
              <div class="helper mt-8">저장 전에 여기서 직접 고칠 수 있습니다. 한 줄에 <b>학번,이름</b> 하나씩. 위의 <b>현재 명렬표 불러와 일괄 수정</b>을 누르면 지금 명렬표가 여기에 채워집니다.</div>
            </div>

            <div class="roster-actions mt-12">
              <button class="btn btn-secondary" data-action="roster-parse">${icon("eye")} 미리보기</button>
              <button class="btn" data-action="roster-save">${icon("check")} 저장</button>
              <span class="grow"></span>
              <button class="btn btn-ghost btn-sm" data-action="roster-download-csv">${icon("file")} CSV</button>
              <button class="btn btn-ghost btn-sm" data-action="roster-download">${icon("download")} 현재 명렬표 (.xlsx)</button>
            </div>
            <div class="helper mt-8">‘현재 명렬표’는 엑셀(.xlsx)로 내려받습니다. 비어 있으면 머리글만 있는 빈 양식이 내려갑니다.</div>
          </section>

          ${previewMap ? h`
            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">미리보기</h2>
                  <div class="section-desc">${sourceLabel} · ${entries.length}명${stats && stats.mode ? " · " + S.sheet.modeLabel(stats.mode) : ""}</div>
                </div>
                <span class="badge ${stats && stats.invalid ? "badge-warn" : "badge-ok"}">${stats && stats.invalid ? "확인 필요" : "저장 가능"}</span>
              </div>
              ${stats ? h`<div class="roster-chips mt-8">
                <span class="badge badge-ok">인식 ${entries.length}명</span>
                ${skipped ? h`<span class="badge badge-neutral">건너뜀 ${skipped}행</span>` : ""}
                ${stats.dupes ? h`<span class="badge badge-warn">중복 ${stats.dupes}건</span>` : ""}
                ${stats.invalid ? h`<span class="badge badge-warn">형식 오류 ${stats.invalid}건</span>` : ""}
              </div>` : ""}
              <div class="roster-preview mt-12">
                <table class="table table-compact">
                  <thead><tr><th>학번</th><th>이름</th><th>상태</th></tr></thead>
                  <tbody>
                    ${entries.slice(0, 12).map(([id, name]) => h`<tr><td>${id}</td><td class="t-strong">${name}</td><td><span class="badge badge-ok">정상</span></td></tr>`)}
                  </tbody>
                </table>
              </div>
              ${entries.length > 12 ? h`<div class="helper mt-8">외 ${entries.length - 12}명은 저장 후 확인할 수 있어요.</div>` : ""}
              ${stats && stats.examples && stats.examples.length ? h`<div class="helper roster-examples mt-8">
                <b>저장에서 빠지는 행</b>
                ${stats.examples.map((e) => h`<span>· ${e}</span>`)}
                <span class="faint">위 CSV를 고쳐 다시 붙여넣으면 반영됩니다.</span>
              </div>` : ""}
              <div class="roster-save-foot mt-12">
                <button class="btn btn-sm" data-action="roster-save">${icon("check")} 이 명렬표로 저장</button>
                <span class="helper">저장하면 <b>지금 명렬표를 이 내용으로 통째로 바꿉니다</b>. 가입 신청 자동완성·선도부 조회에 바로 반영됩니다.</span>
              </div>
            </section>` : ""}
        </div>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">학번으로 이름 찾기</div>
            <div class="field mt-8">
              <input class="input" id="rosterLookupId" inputmode="numeric" maxlength="5" placeholder="예: 20328" data-lookup="roster">
            </div>
            <div class="lookup-result" id="rosterLookup">학번을 입력하면 명렬표에서 이름을 확인합니다.</div>
          </section>
          <section class="card card-pad">
            <div class="kicker">엑셀 양식</div>
            <div class="helper mt-8">‘학번’·‘이름’ 열과 작성 안내 시트가 담긴 빈 양식입니다. 받아서 채운 뒤 그대로 올리면 됩니다.</div>
            <button class="btn btn-secondary btn-sm btn-block mt-12" data-action="roster-template">${icon("sheet")} 양식(.xlsx) 받기</button>
          </section>
          <section class="card card-pad">
            <div class="kicker">현재 명렬표</div>
            <div class="stack-16 mt-8">
              ${UI.kv("등록 인원", size + "명")}
              ${UI.kv("형식", "학번 5자리 · 이름")}
              ${UI.kv("내려받기", "엑셀(.xlsx) · CSV")}

            </div>
            <button class="btn btn-secondary btn-sm btn-block mt-12" data-action="roster-load-current">${icon("edit")} 일괄 수정으로 불러오기</button>
            <div class="callout mt-12">${icon("lock")}<div>명렬표는 로그인한 임원과 선생님만 볼 수 있어요. 공개된 곳에는 올리지 않아요.</div></div>
          </section>
          <div class="callout">${icon("info")}<div>저장하면 가입 신청 화면의 자동완성과 선도부 기록 조회에 즉시 반영됩니다.</div></div>
        </div>
      </div>
    `;
  };
})();
;
/* ===== js/views/guide.js ===== */
/* ============================================================
   SGMS v2 — 서비스 안내 (학생 · 학생회 · 선생님 사용 안내)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.views.guide = function () {
    const me = store.me();
    const depts = (store.state.departments || []).filter((d) => d.id !== "exec");
    const council = store.isCouncilMember() || store.isTeacher();
    const studentRows = [
      ["meal", "급식", "이번 주 점심 메뉴를 요일별로 봅니다. 월요일부터 금요일까지예요."],
      ["grid", "시간표", "학년과 반을 골라 이번 주 수업을 봅니다. 오늘 수업은 색으로 표시해요."],
      ["calendar", "학사일정", "시험·행사·휴업일을 달력과 목록으로 봅니다. 내 일정도 함께 넣을 수 있어요."],
      ["megaphone", "공지사항", "학생회 공지와 행사 안내를 봅니다. 학교 홈페이지의 가정통신문·수상 소식은 ‘가정통신문 · 수상’에서 따로 볼 수 있어요."],
      ["heart", "인권 Ask", "인권부에 이름 없이 묻고 답변을 받습니다. 재학생 인증을 마친 계정만 쓸 수 있어요."],
      ["chat", "커뮤니티", "이름을 숨기거나 밝혀서 글과 댓글을 남깁니다. 신고하면 인권부가 확인해요. 재학생 인증 후에 열려요."],
      ["umbrella", "우산 대여", "학생회실 앞에서 우산을 빌리고, 반납할 때는 우산꽂이에 꽂은 사진으로 인증합니다. 재학생 인증 후 본인 학번으로만 가능해요."],
      ["file", "내 벌점", "내 선도 기록과 확정된 벌점을 봅니다. 다른 사람 기록은 보이지 않아요."],
    ];
    const teacherRows = [
      ["checkCircle", "결재함", "부서가 올린 기획안·예산안·보고서를 확인하고 승인합니다."],
      ["users", "가입 승인", "재학생·선생님 가입 신청을 확인해 승인합니다. 명렬표도 여기에서 봅니다."],
      ["sun", "아침선도 벌점", "아침선도 기록을 보고 벌점을 부여합니다. 나이스 입력 여부도 표시돼요."],
      ["meal", "급식선도", "급식선도 기록과 누적 횟수를 봅니다."],
      ["chat", "메시지", "부서 방과 1:1 대화로 임원·선생님과 이야기합니다."],
    ];
    return h`
      <div class="app-screen">
        <section class="guide-hero">
          <div class="guide-hero-main">
            <span class="badge badge-ok">서울미술고등학교+</span>
            <h1>학생의 하루와<br>학생회 운영을 한 곳에서</h1>
            <p>급식·시간표·학사일정·공지까지 매일 쓰는 화면을 모은 앱이에요. 학생회는 부서 일정과 문서 결재를 같은 곳에서 처리합니다.</p>
            <div class="row gap-8 mt-16" style="flex-wrap:wrap">
              <a class="btn btn-sm" href="#/home">학생 홈 열기</a>
              ${council ? h`<a class="btn btn-secondary btn-sm" href="#/council">학생회 워크스페이스</a>` : ""}
              ${me ? "" : h`<a class="btn btn-secondary btn-sm" href="#/welcome">로그인 · 가입</a>`}
            </div>
          </div>
          <div class="guide-hero-side">
            <img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표">
            <div class="gh-motto">아름다움을 창조하는<br>참사람이 되자</div>
          </div>
        </section>

        <section class="guide-sec">
          <div class="sec-head"><div><h2>학생 화면</h2><div class="sec-sub">급식·시간표·학사일정·공지사항은 로그인 없이 볼 수 있고, 우산 대여·인권 Ask·커뮤니티는 재학생 인증 후에 열려요.</div></div></div>
          <div class="feature-grid">
            ${studentRows.map(([ic, t, d]) => h`
              <div class="feature-card">
                <span class="f-ic">${icon(ic)}</span>
                <div class="f-t">${t}</div>
                <div class="f-d">${d}</div>
              </div>`)}
          </div>
        </section>

        ${council ? h`
        <section class="guide-sec">
          <div class="sec-head"><div><h2>학생회 워크스페이스</h2><div class="sec-sub">부서 임원과 선생님에게 열리는 운영 화면이에요.</div></div></div>
          <div class="dept-guide-grid">
            ${depts.map((d) => h`
              <a class="dept-guide" href="#/dept/${d.id}" data-dept="${d.id}">
                <span class="dg-ic">${icon(d.icon)}</span>
                <span class="dg-body">
                  <span class="dg-name">${d.name}</span>
                  <span class="dg-desc">${d.desc}</span>
                  <span class="dg-link">열기 ${icon("arrowRight")}</span>
                </span>
              </a>`)}
          </div>
          <div class="grid grid-2 mt-16">
            <div class="card card-pad">
              <div class="kicker">부서에서 하는 일</div>
              <ul class="rule-list mt-8">
                <li><b>일정</b> — 부서 일정을 등록하고 학생회 전체 일정과 함께 봅니다.</li>
                <li><b>문서</b> — 기획안·예산안·보고서를 부서 도구에서 작성해 결재로 올립니다.</li>
                <li><b>선도</b> — 아침선도·급식선도 조를 짜고 기록을 남깁니다.</li>
                <li><b>메시지</b> — 부서 방과 전체 공지방에서 이야기합니다.</li>
              </ul>
            </div>
            <div class="card card-pad">
              <div class="kicker">문서가 결재되는 순서</div>
              <ul class="rule-list mt-8">
                <li>1. 부서에서 문서를 작성하고 제출해요.</li>
                <li>2. 담당 부서장이나 선생님이 내용을 확인해 승인하거나 수정을 요청해요.</li>
                <li>3. 승인이 끝나면 결재함에서 처리 결과를 볼 수 있어요.</li>
              </ul>
            </div>
          </div>
        </section>` : ""}

        <section class="guide-sec">
          <div class="sec-head"><div><h2>선생님 화면</h2><div class="sec-sub">선생님 계정으로 로그인하면 아래 메뉴가 열려요.</div></div></div>
          <div class="feature-grid">
            ${teacherRows.map(([ic, t, d]) => h`
              <div class="feature-card">
                <span class="f-ic">${icon(ic)}</span>
                <div class="f-t">${t}</div>
                <div class="f-d">${d}</div>
              </div>`)}
          </div>
        </section>

        <section class="guide-sec">
          <div class="sec-head"><div><h2>계정과 가입</h2><div class="sec-sub">재학생은 학번으로, 선생님은 이메일로 가입하고 학생회·선생님 확인을 거쳐요.</div></div></div>
          <div class="grid grid-2">
            <div class="card card-pad">
              <div class="kicker">가입과 승인</div>
              <div class="stack-16 mt-8">
                ${[
                  ["1. 가입 신청", "재학생은 학번·이름·비밀번호와 학생증(리로스쿨) 사진을, 선생님은 이메일·이름·비밀번호를 넣어요."],
                  ["2. 확인", "부장단과 선생님이 신청 내용을 확인해요."],
                  ["3. 승인", "승인되면 학생 화면을, 학생회는 부서 워크스페이스를 함께 쓸 수 있어요."],
                  ["4. 비밀번호", "잊었을 때는 담임 선생님이나 학생회에 알려 주세요. 선생님은 이메일로 다시 받을 수 있어요."],
                ].map(([t, d]) => h`
                  <div><div style="font-size:12.5px;font-weight:600">${t}</div><div class="faint" style="font-size:10.5px;line-height:1.5">${d}</div></div>`)}
              </div>
              <a class="btn btn-secondary btn-sm btn-block mt-12" href="#/welcome">로그인 · 회원가입</a>
            </div>
            <div class="card card-pad">
              <div class="kicker">알림 켜기</div>
              <p class="muted" style="font-size:12px;line-height:1.7;margin-top:6px">
                아이폰은 <b>공유 → 홈 화면에 추가</b>로 앱을 설치한 뒤 알림을 허용하면 공지·답변·벌점 알림을 받을 수 있어요.
                안드로이드는 브라우저 메뉴에서 <b>홈 화면에 추가</b>를 고르면 됩니다.
              </p>
              <div class="callout callout-muted mt-12">${icon("bell")}<div>알림은 홈 화면에 추가한 앱에서만 와요. 브라우저 탭으로 열면 오지 않습니다.</div></div>
            </div>
          </div>
        </section>

        <section class="guide-sec">
          <div class="sec-head"><div><h2>개인정보</h2><div class="sec-sub">필요한 사람만, 필요한 만큼 봐요.</div></div></div>
          <div class="grid grid-3">
            ${[
              ["lock", "내 기록은 나만", "벌점·우산 기록은 본인 학번으로만 조회돼요."],
              ["users", "명단은 비공개", "명렬표는 앱 안의 권한 있는 화면에서만 보고, 공개 저장소에는 올리지 않아요."],
              ["key", "권한만큼만", "부서원은 자기 부서를, 선생님은 결재와 선도 기록을 봐요."],
            ].map(([ic, t, d]) => h`
              <div class="card card-pad">
                <span class="stat-icon">${icon(ic)}</span>
                <div class="strong mt-12">${t}</div>
                <p class="muted" style="font-size:12px;line-height:1.65;margin-top:4px">${d}</p>
              </div>`)}
          </div>
        </section>
      </div>`;
  };
})();
;
/* ===== js/views/dept.js ===== */
/* ============================================================
   SGMS v2 — 부서 워크스페이스 공통 틀
   부서에 들어오면 “도구 타일 허브”가 먼저 열리고,
   타일을 누르면 그 도구만 있는 하위 화면(#/dept/{id}/{tool})이 열린다.
   하위 화면 머리에는 “← 부서명”으로 돌아가는 길을 둔다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 부서별 도구 — 타일 하나가 하위 화면 하나다. */
  const TOOLS = {
    exec: [
      { id: "overview", label: "회장단 요약", desc: "부서 현황·승인·결재·일정을 한 화면에서", icon: "chart" },
      { id: "submissions", label: "전 부서 제출물", desc: "모든 부서가 올린 기획안·보고서·포스터·예산안", icon: "layers" },
      { id: "schedule", label: "학생회 일정", desc: "다가오는 일정과 부서별 준비 상황", icon: "calendar" },
      { id: "review", label: "기획서 결재", desc: "제출된 기획서를 먼저 확인하고 승인", icon: "checkCircle" },
      { id: "minutes", label: "회의록", desc: "회의 안건·결정 사항·다음 할 일 기록", icon: "file" },
    ],
    seondo: [
      { id: "duty", label: "근무 일정", desc: "아침·급식 선도 조 편성과 이번 주 근무표", icon: "calendar" },
      { id: "morning", label: "아침선도", desc: "학번·사유로 아침선도를 기록하고 목록 관리", icon: "sun" },
      { id: "records", label: "선도 · 벌점 기록", desc: "오늘의 아침·급식 선도 기록과 벌점 확인", icon: "shield" },
      { id: "umbrella", label: "우산 대여 관리", desc: "대여·반납·연체 현황을 한눈에", icon: "umbrella" },
    ],
    rights: [
      { id: "ask", label: "공식 Ask 답변", desc: "익명으로 들어온 질문에 답하고 공개", icon: "heart" },
      { id: "community", label: "익명 커뮤니티 관리", desc: "신고된 글을 검토하고 숨김 처리", icon: "chat" },
      { id: "faq", label: "FAQ · 아카이브", desc: "자주 묻는 질문을 모아 두기", icon: "file" },
    ],
    promo: [
      { id: "compose", label: "공지 · 홍보 작성", desc: "학생회 공지를 쓰고 게시를 요청", icon: "megaphone" },
      { id: "posters", label: "문예부 포스터", desc: "문예부가 만든 포스터를 확인하고 내려받기", icon: "palette" },
      { id: "channels", label: "공식 채널 · 링크", desc: "인스타그램·유튜브와 바로가기 링크", icon: "external" },
      { id: "calendar", label: "콘텐츠 캘린더", desc: "이번 달 게시 계획과 게시 요청", icon: "calendar" },
    ],
    budget: [
      { id: "workspace", label: "물품 주문 보고서 · 예산 작성", desc: "기획안에 연결해 주문서와 예산을 한 화면에서 작성", icon: "wallet" },
      { id: "summary", label: "예산 합산 · 집행 현황", desc: "모든 행사 예산을 합쳐 총 예산과 잔액 보기", icon: "chart" },
      { id: "expenses", label: "집행 내역", desc: "예산안에 담긴 품목별 지출 기록을 보고 CSV로 내보내기", icon: "list" },
    ],
    arts: [
      { id: "posters", label: "포스터 업로드 · 승인 요청", desc: "시안을 올리고 선생님께 승인 요청", icon: "palette" },
      { id: "minutes", label: "회의록 작성", desc: "회의 날짜·참석자·안건·결정 사항 기록", icon: "file" },
    ],
    planning: [
      { id: "write", label: "프로젝트 기획안 작성", desc: "공식 양식으로 새 기획안을 씁니다", icon: "pen" },
      { id: "list", label: "기획안 목록 · 상태", desc: "작성·제출·검토·승인 상태를 추적", icon: "doc" },
    ],
    sports: [
      { id: "report", label: "진행 보고서", desc: "체육대회 운영 계획을 보고서로 정리해 결재 올리기", icon: "doc" },
      { id: "bracket", label: "종목 · 대진 작성", desc: "종목·팀·대진표를 직접 만들고 고치기", icon: "trophy" },
      { id: "schedule", label: "체육대회 운영 일정", desc: "진행표·준비물 체크·연도 아카이브", icon: "calendar" },
    ],
  };

  /* 문서 한 건의 주소 — 목록 도구의 하위 화면이다.
     기획부 기획안(pl…) · 총무부 예산안(or…) · 체육부 진행 보고서(sr…). */
  const DOC_PREFIX = { planning: "pl", budget: "or", sports: "sr" };
  const DOC_LIST = { planning: "list", budget: "workspace", sports: "report" };

  /* 도구 id → 각 부서 화면이 쓰던 탭 이름 */
  const MODULE_TAB = {
    exec: { overview: "overview", submissions: "submissions", schedule: "schedule", review: "review", minutes: "minutes" },
    seondo: { duty: "duty", morning: "morning", records: "today", umbrella: "umbrella" },
    rights: { ask: "board", community: "moderation", faq: "faq" },
    promo: { compose: "compose", posters: "posters", channels: "youtube", calendar: "calendar" },
    budget: { workspace: "workspace", summary: "summary", expenses: "expenses" },
    arts: { posters: "posters", minutes: "minutes" },
    planning: { write: "write", list: "list" },
    sports: { report: "report", bracket: "master", schedule: "timeline" },
  };

  S.deptTools = TOOLS;
  S.deptViews = {};

  function toolOf(deptId, toolId) {
    return (TOOLS[deptId] || []).find((t) => t.id === toolId) || null;
  }

  /* 부서 하나를 고르지 않고 들어왔을 때(대표·부서 없는 계정) */
  function deptHub() {
    const me = store.me();
    const canAll = store.canViewAll();
    const mine = store.dept(me?.deptId);
    const list = canAll ? store.state.departments : [mine].filter(Boolean);
    return h`
      ${UI.pageHead({
        eyebrow: "학생회",
        title: "부서",
        sub: canAll ? "부서를 고르면 그 부서 워크스페이스가 열립니다." : "내 부서 워크스페이스로 이동합니다.",
      })}
      <div class="dept-hub-grid">
        ${list.map((d) => h`
          <a class="dept-hub-card" href="#/dept/${d.id}" data-dept="${d.id}">
            <span class="dh-icon">${icon(d.icon)}</span>
            <span class="dh-text">
              <span class="dh-name">${d.name}${mine && mine.id === d.id ? h`<span class="badge badge-neutral">내 부서</span>` : ""}</span>
              <span class="dh-desc">${d.desc}</span>
              <span class="dh-meta">${store.deptLeadName(d.id) ? store.deptLeadName(d.id) + " " + store.leadTitle(d.id) : "부서장 미정"} · ${store.usersInDept(d.id).length}명</span>
            </span>
            ${icon("chevronRight")}
          </a>`)}
      </div>`;
  }

  /* 부서 머리글 — 부서 색 점·아이콘·부장·인원 */
  function deptHero(dept, { readOnly, editable }) {
    const members = store.usersInDept(dept.id);
    const lead = store.leadOf(dept.id);
    return h`
      <section class="dept-hero" data-dept="${dept.id}">
        <div class="dept-hero-main">
          <div class="dept-hero-ic">${icon(dept.icon)}</div>
          <div class="dept-hero-text">
            <div class="dept-hero-name">
              <h1>${dept.name}</h1>
              ${readOnly ? h`<span class="badge badge-warn">읽기 전용</span>` : h`<span class="badge badge-ok"><span class="dot"></span>운영 중</span>`}
            </div>
            <p class="dept-hero-desc">${dept.desc}</p>
            <div class="dept-hero-meta">
              <span class="dept-meta-item">${icon("user")} ${(lead ? lead.name : store.deptLeadName(dept.id)) ? (lead ? lead.name : store.deptLeadName(dept.id)) + " " + store.leadTitle(dept.id) : "부서장 미정"}</span>
              <span class="dept-meta-item">${icon("users")} ${members.length}명</span>
            </div>
          </div>
        </div>
        <div class="dept-members">
          <span class="avatar-stack">${members.slice(0, 6).map((u) => UI.avatar(u, "avatar-xs"))}</span>
          <span class="faint" style="font-size:11px">${members.map((u) => u.name).join(" · ") || "부서원 없음"}</span>
          ${editable && store.canViewAll() ? h`<a class="sec-link" style="margin-left:auto" href="#/admin/members">부서원 관리 ${icon("chevronRight")}</a>` : ""}
        </div>
      </section>`;
  }

  /* 도구 허브 — 학생 홈 타일과 같은 결의 카드 타일 */
  function toolGrid(dept, tools) {
    return h`
      <div class="tool-grid">
        ${tools.map((t) => h`
          <a class="tool-tile" href="#/dept/${dept.id}/${t.id}" data-dept="${dept.id}">
            <span class="tool-ic">${icon(t.icon)}</span>
            <span class="tool-text">
              <span class="tool-label">${t.label}</span>
              <span class="tool-desc">${t.desc}</span>
            </span>
            ${icon("chevronRight")}
          </a>`)}
      </div>`;
  }

  /* ── 목록 · 상태 ────────────────────────────────────────
     기획부 기획안 · 총무부 예산안 · 체육부 진행 보고서가 같은 틀을 쓴다.
     목록에서 한 줄을 누르면 그 문서의 편집기(왼쪽) · 미리보기(오른쪽)가 열린다. */

  /* 목록 머리 — 무엇을 쓰는 화면인지, 몇 건인지, 새로 만들기 */
  S.deptDocHead = function ({ badge, title, meta, action, actionLabel, editable }) {
    return h`
      <section class="plan-head">
        <div>
          <span class="badge badge-info">${badge}</span>
          <h2 class="plan-head-title">${title}</h2>
          <div class="plan-head-meta">${meta}</div>
        </div>
        <button class="btn plan-head-btn" data-action="${action}" ${editable ? "" : "disabled"}>${icon("plus")} ${actionLabel}</button>
      </section>`;
  };

  /* 목록 한 줄 — 제목 · 요약 · 상태 배지 · 진행 단계 · 열기 · (작성 중이면) 제출 · (권한 있으면) 삭제 */
  S.deptDocRow = function ({ href, title, sub, badge, step, openLabel, submit, del }) {
    return h`
      <div class="plan-row">
        <div class="plan-row-main">
          <a class="plan-row-title" href="${href}">${title}</a>
          <div class="plan-row-sub">${sub}</div>
        </div>
        <div class="plan-row-state">
          ${badge || ""}
          ${step != null ? h`<span class="plan-step">${step + 1}/4 단계</span>` : ""}
        </div>
        <div class="plan-row-acts">
          <a class="btn btn-secondary btn-sm" href="${href}">${openLabel || "열기"}</a>
          ${submit ? h`<button class="btn btn-sm" data-action="${submit.action}" data-arg="${submit.arg}">${submit.label}</button>` : ""}
          ${del ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="${del.action}" data-arg="${del.arg}" aria-label="${del.label || "삭제"}" title="${del.label || "삭제"}">${icon("trash")}</button>` : ""}
        </div>
      </div>`;
  };

  /* 문서 한 건의 주소를 부서 도구의 하위 화면으로 읽는다. 도구 id면 null. */
  function resolveDoc(deptId, tool) {
    if (!tool) return null;
    if ((TOOLS[deptId] || []).some((t) => t.id === tool)) return null;
    const prefix = DOC_PREFIX[deptId];
    if (!prefix || !new RegExp("^" + prefix, "i").test(tool)) return null;
    const back = `#/dept/${deptId}/${DOC_LIST[deptId]}`;
    if (deptId === "planning") {
      const p = store.proposal(tool);
      return { title: p?.title || "프로젝트 기획안", desc: "프로젝트 기획안 · 작성과 결재", back };
    }
    if (deptId === "budget") {
      const r = store.orderReport(tool);
      return { title: r ? store.orderTitle(r) : "물품 주문 보고서", desc: "물품 주문 보고서 · 예산안 결재", back };
    }
    const r = store.sportsReport(tool);
    return { title: r?.title || "체육대회 진행 보고서", desc: "체육대회 진행 보고서 · 결재", back };
  }

  /* 하위 화면 머리 — “← 부서명”과 도구 이름 */
  function toolHead(dept, tool, backHref) {
    const tools = TOOLS[dept.id] || [];
    return h`
      <div class="tool-head" data-dept="${dept.id}">
        <a class="tool-back" href="${backHref || `#/dept/${dept.id}`}">${icon("arrowLeft")} ${dept.name}</a>
        <div class="tool-head-row">
          <div class="tool-head-text">
            <h1 class="tool-title">${tool.label}</h1>
            <p class="tool-sub">${tool.desc}</p>
          </div>
          <div class="tool-head-tools">
            ${tools.filter((t) => t.id !== tool.id).map((t) => h`
              <a class="chip" href="#/dept/${dept.id}/${t.id}">${icon(t.icon)} ${t.label}</a>`)}
          </div>
        </div>
      </div>`;
  }

  S.views.dept = function (id, tool) {
    const me = store.me();
    if (!id) return deptHub();
    const dept = store.dept(id);
    if (!dept) {
      return h`${UI.pageHead({ title: "부서를 찾을 수 없어요", sub: "주소를 다시 확인해 주세요." })}
        <div class="card card-pad">${UI.empty("alert", "없는 부서입니다", "부서 목록에서 다시 골라 주세요.")}</div>`;
    }

    if (!me) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: dept.name, sub: dept.desc })}
        <div class="card card-pad">${UI.empty("lock", "학생회 로그인이 필요해요", "부서 워크스페이스는 학생회 임원과 관리자만 열 수 있습니다.", `<a class="btn btn-secondary" href="#/login">학생회 로그인</a>`)}</div>`;
    }
    if (me.status === "pending") return S.views.pendingScreen();
    if (me.status !== "approved") return S.views.rejectedScreen();

    if (!store.canViewAll() && me.deptId !== dept.id) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: dept.name, sub: dept.desc })}
        <div class="card card-pad">
          ${UI.empty("lock", "이 부서는 부서원만 열 수 있어요", "다른 부서의 화면은 부서장·관리자에게 문의해 주세요.", `<a class="btn btn-secondary" href="#/dept/${me.deptId || ""}">내 부서로</a>`)}
        </div>`;
    }

    const tools = TOOLS[dept.id] || [];
    const readOnly = store.isReadOnly();
    const editable = store.canEdit(dept.id);
    const module = S.deptViews[dept.id];

    /* 1) 도구를 고르지 않았으면 허브 — 부서가 자기 메인 화면을 갖고 있으면 그것을 먼저 */
    if (!tool) {
      return h`
        ${deptHero(dept, { readOnly, editable })}
        ${readOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${store.state.meta.viewYear}학년도 기록을 읽기 전용으로 보고 있어요. 새 기록은 지금 학년도에서만 남길 수 있습니다.</div><button class="btn btn-secondary btn-sm" data-action="year-current">${store.state.meta.currentYear}학년도로</button></div>` : ""}
        ${module && module.hub ? module.hub(editable, dept) : h`
          <div class="tool-hub-head">
            <h2>부서 도구</h2>
            <span class="faint" style="font-size:11.5px">필요한 도구만 열어서 씁니다 · ${tools.length}개</span>
          </div>
          ${toolGrid(dept, tools)}`}
        ${store.canViewAll() ? h`<div class="tool-hub-foot"><a class="sec-link" href="#/dept">${icon("layers")} 다른 부서 보기</a></div>` : ""}
      `;
    }

    /* 2) 하위 화면 — 문서 한 건(pl… · or… · sr… )은 목록 도구의 하위로 본다 */
    const doc = resolveDoc(dept.id, tool);
    const toolDef = doc
      ? { id: tool, label: doc.title, desc: doc.desc }
      : toolOf(dept.id, tool);
    if (!toolDef) {
      return h`${UI.pageHead({ eyebrow: dept.name, title: "없는 도구예요", sub: "부서 홈에서 도구를 다시 골라 주세요." })}
        <div class="card card-pad">${UI.empty("alert", "이 도구는 없어요", "주소를 확인하거나 부서 홈으로 돌아가 주세요.", `<a class="btn btn-secondary" href="#/dept/${dept.id}">${dept.name} 홈으로</a>`)}</div>`;
    }

    const moduleTab = doc ? tool : (MODULE_TAB[dept.id] || {})[tool] || tool;

    return h`
      ${toolHead(dept, toolDef, doc ? doc.back : "")}
      ${readOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${store.state.meta.viewYear}학년도 기록을 읽기 전용으로 보고 있어요. 새 기록은 지금 학년도에서만 남길 수 있습니다.</div><button class="btn btn-secondary btn-sm" data-action="year-current">${store.state.meta.currentYear}학년도로</button></div>` : ""}
      <div class="dept-body">
        ${module ? module.render(moduleTab, dept, { editable, tool }) : UI.empty("layers", "준비 중인 화면입니다")}
      </div>
    `;
  };
})();
;
/* ===== js/views/dept/seondo.js ===== */
/* ============================================================
   SGMS v2 — 선도부
   아침선도(매주 월요일) · 급식선도(1·2학년 격주, 월~목 2명씩) · 우산 대여
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 다음 2주 순환 — 학년 주와 금요일 조 */
  function rotationList() {
    const [n1, n2] = S.duty.upcoming(2);
    return h`
      <section class="card card-pad">
        <div class="sec-head"><h2>다음 순환</h2><span class="badge badge-neutral">2주 뒤까지</span></div>
        ${[n1, n2].map((w) => h`
          <div class="rot-row">
            <span class="rot-week">${S.duty.weekLabel(w)}</span>
            <span class="rot-grade">${w.grade}학년 주</span>
            <span class="rot-fri">금요일 ${w.days[4].serving ? w.days[4].pair : "급식 없음"}</span>
          </div>`)}
        <div class="helper mt-8">학년은 격주, 금요일은 A→E→B→F→C→G→D→H 8주 순환 — 급식이 없는 날은 서지 않고 다음 주 순서도 밀리지 않아요.</div>
      </section>`;
  }

  S.deptViews.seondo = {
    render(tab, dept, { editable }) {
      const st = store.state.seondo;
      const today = U.ymd(new Date());
      const stats = store.umbrellaStats();
      const plan = S.duty.todayPlan();

      if (tab === "morning") {
        return S.views.morningDuty({ editable });
      }

      if (tab === "umbrella") {
        store.syncUmbrellaOverdue();
        const umbrellaList = store.umbrellaList();
        const overdue = umbrellaList.filter((u) => u.overdue > 0);
        /* 학생이 사진으로 반납한 건 — 선도부가 확인하면 사진을 지운다. */
        const pendingPhotos = umbrellaList.filter((u) => u.returnPhoto && u.returnPhoto.dataUrl);
        const recentReturns = umbrellaList
          .filter((u) => u.status === "free" && u.returnedAt)
          .sort((a, b) => String(b.returnedAt).localeCompare(String(a.returnedAt)))
          .slice(0, 4);
        return h`
          ${store.canManageUmbrella() && S.umbRemindCard ? S.umbRemindCard() : ""}

          <div class="sec-head sec-head-wrap mt-16">
            <div><h2>반납 확인</h2><div class="sec-sub">학생이 올린 반납 사진을 확인하면 그 즉시 사진이 삭제돼요.</div></div>
            <div class="sec-head-actions">
              <span class="badge ${pendingPhotos.length ? "badge-warn" : "badge-neutral"}">확인 대기 ${pendingPhotos.length}건</span>
              <button class="btn btn-secondary btn-sm" data-action="umb-qr-sheet">${icon("file")} QR 안내판 인쇄</button>
            </div>
          </div>
          <section class="card card-pad">
            ${pendingPhotos.length ? h`
              <div class="umb-check-list">
                ${pendingPhotos.map((u) => h`
                  <div class="umb-check-row">
                    <button class="umb-check-photo" data-action="umb-photo-view" data-arg="${u.number}" aria-label="${u.number}번 우산 반납 사진 크게 보기">
                      <img src="${u.returnPhoto.dataUrl}" alt="${u.number}번 우산 반납 사진">
                    </button>
                    <div class="grow">
                      <div class="umb-check-title"><b>${u.number}번 우산</b> · ${u.returnedName || "이름 없음"}${u.returnedStudentId ? h`<span class="faint" style="font-size:11px"> ${u.returnedStudentId}</span>` : ""}</div>
                      <div class="umb-check-sub">${u.returnedAt ? U.dateLabel(u.returnedAt) + " " + U.timeLabel(u.returnedAt) : ""} 반납${u.returnOverdue ? ` · ${u.returnOverdue}일 연체` : ""}${u.returnPhoto.bytes ? ` · 사진 ${U.bytesLabel(u.returnPhoto.bytes)}` : ""}</div>
                    </div>
                    <button class="btn btn-sm" data-action="umb-confirm-return" data-arg="${u.number}">${icon("check")} 확인 완료</button>
                  </div>`)}
              </div>` : h`<div class="callout callout-muted">${icon("checkCircle")}<div>확인할 반납 사진이 없어요. 학생이 우산을 반납하면 이 자리에 사진이 올라와요.</div></div>`}
            ${recentReturns.length ? h`
              <div class="umb-check-recent">
                <span class="faint" style="font-size:11px">최근 반납</span>
                ${recentReturns.map((u) => h`<span class="umb-check-chip">${u.number}번 · ${u.returnedName || "—"} · ${u.returnCheckedAt ? "확인 완료(사진 삭제)" : u.returnPhoto ? "확인 대기" : "서면 반납"}</span>`)}
              </div>` : ""}
          </section>

          <div class="split-main mt-16">
            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">우산 보관함</h2><div class="section-desc">대여자 이름은 선도부만 볼 수 있습니다.</div></div>
                <span class="badge badge-neutral">15번까지</span>
              </div>
              <div class="card-body" style="padding-top:10px">
                <div class="umbrella-grid">
                  ${umbrellaList.map((u) => h`
                    <div class="umbrella ${u.status === "rent" ? (u.overdue ? "overdue" : "rented") : ""}">
                      <div class="no"><span>${u.number}번</span><span class="dot" style="width:5px;height:5px;border-radius:50%;background:currentColor"></span></div>
                      <div class="st">${u.status === "free" ? "대여 가능" : u.name + " · " + (u.overdue ? "연체 " + u.overdue + "일" : U.dateLabel(u.due) + " 반납")}</div>
                      ${u.status === "rent" && editable
                        ? h`<button class="btn btn-secondary btn-sm mt-8" style="height:26px;width:100%;font-size:11px" data-action="sd-umbrella-return" data-arg="${u.number}">반납 처리</button>`
                        : ""}
                    </div>`)}
                </div>
              </div>
            </section>

            <div class="stack-16">
              <section class="card">
                <div class="card-head"><h2 class="section-title">연체 관리</h2><span class="badge badge-danger">${overdue.length}건</span></div>
                <div class="card-body" style="padding-top:4px">
                  ${overdue.length ? overdue.map((u) => h`
                    <div class="list-row" style="padding:10px 0">
                      ${UI.avatar(u.name, "avatar-sm")}
                      <div class="main"><div class="title">${u.name} <span class="faint" style="font-size:10.5px">${u.studentId}</span></div><div class="sub">${u.number}번 우산 · ${u.overdue}일 연체</div></div>
                      <button class="btn btn-secondary btn-sm" data-action="sd-umbrella-return" data-arg="${u.number}">반납</button>
                    </div>`) : UI.empty("checkCircle", "연체가 없어요", "모두 기한 안에 반납했습니다.")}
                </div>
              </section>
              <div class="callout callout-warn">${icon("alert")}<div>연체 1일부터 <b>30일 대여 제한</b>이 적용됩니다. 위 “반납 독촉 알림”으로 학생 기기에 바로 알릴 수 있어요(문자 발송은 따로).</div></div>
            </div>
          </div>

          <div class="sec-head mt-24"><h2>대여 기록</h2><span class="faint" style="font-size:11.5px">최근 대여·반납</span></div>
          <div class="card table-wrap">
            <table class="table">
              <thead><tr><th>번호</th><th>학생</th><th>학번</th><th>대여</th><th>반납 기한</th><th>상태</th></tr></thead>
              <tbody>
                ${umbrellaList.filter((u) => u.status === "rent").map((u) => h`
                  <tr>
                    <td class="t-strong">${u.number}번</td>
                    <td>${u.name}</td>
                    <td>${u.studentId}</td>
                    <td>${U.dateLabel(store.umbrellaDueInfo(u).rentedAtYmd, true)}</td>
                    <td>${U.dateLabel(u.due)}</td>
                    <td>${u.overdue ? h`<span class="badge badge-danger">${u.overdue}일 연체</span>` : UI.badge("rent")}</td>
                  </tr>`)}
              </tbody>
            </table>
          </div>
        `;
      }

      if (tab === "duty") {
        const week = S.duty.week();
        /* 아침선도는 선도부장·차장이 함께 선다 — 이름을 코드에 박지 않고 부서 명단에서 뽑는다. */
        const seondoMembers = store.usersInDept("seondo");
        const morningNames = [
          ...seondoMembers.filter((u) => /부장/.test(String(u.position || ""))),
          ...seondoMembers.filter((u) => /차장/.test(String(u.position || ""))),
        ].slice(0, 2).map((u) => u.name);
        return h`
          <div class="grid grid-2 duty-rule-grid">
            ${S.duty.widgets.morningCard({ todayPlan: plan })}
            <section class="card card-pad">
              <div class="sec-head"><h2>급식선도 규칙</h2><span class="badge badge-info">1→2학년 격주</span></div>
              <details class="duty-rules">
                <summary>규칙 자세히 보기</summary>
              <ul class="rule-list">
                <li>학생회는 <b>1·2학년이 각 8명</b>이라, <b>A~H조 8개 조에 2명씩</b> 들어갑니다.</li>
                <li>한 주는 <b>한 학년</b>이 맡고, 다음 주에 다음 학년으로 넘어갑니다 — <b>1학년 → 2학년</b> 순서입니다(3학년은 서지 않습니다).</li>
                <li><b>2주 단위 8개 조</b>입니다. <b>1주차(홀수 주)</b> 월~목 = A·B·C·D조, <b>2주차(짝수 주)</b> 월~목 = E·F·G·H조 — 각 <b>2명</b>이라 서로 겹치지 않습니다.</li>
                <li><b>A~H조 편성은 한 번 정하면 바꾸기 전까지 그대로</b>입니다. 날짜마다 다시 정하지 않습니다.</li>
                <li>금요일은 <b>8주 순환</b> — 1주 A → 2주 E → 3주 B → 4주 F → 5주 C → 6주 G → 7주 D → 8주 H.</li>
                <li><b>급식이 있는 날만</b> 섭니다. 기말고사·휴업일·공휴일·방학처럼 급식이 없는 날은 빠지고, <b>그 조가 다음 주로 밀리지 않아요</b> — 다음 주는 원래 순서 그대로 이어집니다.</li>
                <li>시간은 ${store.state.seondo.duty.lunch.start} – ${store.state.seondo.duty.lunch.end}, 장소는 ${store.state.seondo.duty.lunch.place}입니다.</li>
              </ul>
              </details>
              <div class="helper mt-8">한 주는 한 학년(1→2학년), 월~목은 A~D·E~H조가 2주씩, 금요일은 8주 순환으로 맡아요.</div>
            </section>
          </div>

          ${S.duty.widgets.weekCard({ editable })}

          ${S.duty.widgets.rostersCard({ editable, week })}

          <div class="split-main mt-16">
            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">이번 주 근무표</h2><div class="section-desc">${S.duty.weekLabel(week)}</div></div>
              </div>
              <div class="table-wrap duty-table-wrap">
              <table class="table duty-table">
                <thead><tr><th>날짜</th><th>아침선도 (07:30–08:55)</th><th>급식선도 (${store.state.seondo.duty.lunch.start})</th><th>조원</th></tr></thead>
                <tbody>
                  ${week.days.map((d) => h`
                    <tr class="${d.isToday ? "is-today" : ""} ${d.serving ? "" : "is-off"}">
                      <td class="t-strong">${d.label} ${d.day.getMonth() + 1}/${d.day.getDate()}${d.isToday ? U.raw(' <span class="badge badge-info">오늘</span>') : ""}</td>
                      <td>${d.dow === 1 ? (morningNames.length ? morningNames.join(" · ") : h`<span class="faint">미배정</span>`) : h`<span class="faint">—</span>`}</td>
                      <td>${d.serving
                        ? h`${d.pair}${d.friday ? h` <span class="faint">순환</span>` : ""}`
                        : h`<span class="faint">급식 없음${d.mealNote ? " · " + d.mealNote : ""}</span>`}</td>
                      <td>${d.serving
                        ? (d.members.length ? d.members.map((u) => u.name).join(" · ") : h`<span class="faint">미배정</span>`)
                        : h`<span class="faint">—</span>`}</td>
                    </tr>`)}
                </tbody>
              </table>
              </div>
              <div class="duty-list">
                ${week.days.map((d) => h`
                  <div class="dl-row ${d.isToday ? "is-today" : ""} ${d.serving ? "" : "is-off"}">
                    <span class="dl-day">${d.label}<b>${d.day.getMonth() + 1}/${d.day.getDate()}</b></span>
                    <span class="dl-info">
                      ${d.serving ? h`<b>${d.pair}</b>${d.friday ? " · 월~목 순환" : ""}` : h`<b class="is-off">급식 없음</b>${d.mealNote ? " · " + d.mealNote : ""}`}
                      <span>${d.serving ? (d.members.length ? d.members.map((u) => u.name).join(" · ") : "미배정") : "이 날은 서지 않아요"}</span>
                    </span>
                    <span class="dl-morning">${d.dow === 1 ? "아침선도" : ""}</span>
                  </div>`)}
              </div>
              <div class="panel-foot">
                <div class="row gap-8"><span class="faint" style="font-size:11px">근무 변경은 선도부 채널에서 공유한 뒤 반영해 주세요.</span><span class="grow"></span><a class="sec-link" href="#/messages/dept-seondo">선도부 채널 ${icon("arrowRight")}</a></div>
              </div>
            </section>

            <div class="stack-16">
              ${rotationList()}
              <section class="card card-pad">
                <div class="sec-head"><h2>선도부</h2><span class="faint" style="font-size:11.5px">${store.usersInDept("seondo").length}명</span></div>
                <div class="stack-16">
                  ${store.usersInDept("seondo").map((u) => h`
                    <div class="row gap-10">
                      ${UI.avatar(u, "avatar-sm")}
                      <div class="grow"><div style="font-size:12.5px;font-weight:600">${u.name}</div><div class="faint" style="font-size:10.5px">${u.position}</div></div>
                    </div>`)}
                  ${UI.kv("학생부", "담당 선생님이 함께 지도")}
                  ${UI.kv("아침선도", "매주 월요일 07:30 – 08:55")}
                </div>
              </section>
              <div class="callout">${icon("info")}<div><b>조원 수정</b>에서 A~H조에 2명씩 정하면 선도부·회장단·선생님 화면에 함께 저장돼요. 개인정보라 기본은 비워 두었어요.</div></div>
            </div>
          </div>
        `;
      }

      /* 오늘의 기록 — 아침선도 · 급식선도 기록을 한자리에 모아 구분 배지로 보여 준다. */
      const localDay = (iso) => {
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? String(iso || "").slice(0, 10) : U.ymd(d);
      };
      const hhmm = (iso) => {
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      };
      const dayRows = [];
      st.records.filter((r) => r.date === today).forEach((r) => {
        dayRows.push({ key: r.id, type: r.type, studentId: r.studentId, name: r.name, detail: `${r.count}회`, score: r.points ? `벌점 ${r.points}점` : "-", at: "", ts: 0 });
      });
      (st.morningRecords || []).filter((r) => localDay(r.createdAt) === today).forEach((r) => {
        dayRows.push({ key: r.id, type: "아침", studentId: r.studentId, name: r.studentName, detail: r.reason, score: `${r.score}점`, at: hhmm(r.createdAt), ts: new Date(r.createdAt).getTime() || 0 });
      });
      Object.values(st.lunchCounts || {}).filter((e) => localDay(e.lastAt) === today).forEach((e) => {
        const penalty = Math.floor((e.count || 0) / 2);
        dayRows.push({ key: "l" + e.studentId, type: "급식", studentId: e.studentId, name: e.studentName, detail: `누적 ${e.count}회`, score: penalty ? `벌점 ${penalty}점` : "-", at: hhmm(e.lastAt), ts: new Date(e.lastAt).getTime() || 0 });
      });
      dayRows.sort((a, b) => b.ts - a.ts);
      const morningCount = dayRows.filter((r) => r.type === "아침").length;
      const lunchCount = dayRows.filter((r) => r.type === "급식").length;

      return h`

        <div class="rec-bar">
          <div class="rec-bar-text">
            <b>오늘의 기록</b>
            <span>아침 ${morningCount}건 · 급식 ${lunchCount}건</span>
          </div>
          <div class="rec-bar-actions">
            <a class="btn btn-secondary btn-sm" href="#/dept/seondo/morning">${icon("sun")} 아침선도</a>
            <a class="btn btn-sm" href="#/council/lunch">${icon("meal")} 급식선도</a>
          </div>
        </div>

        <section class="card only-wide">
          <div class="table-wrap">
            <table class="table record-table">
              <thead><tr><th>구분</th><th>학번</th><th>이름</th><th>내용</th><th class="num">점수</th><th class="num">시각</th></tr></thead>
              <tbody>
                ${dayRows.length ? dayRows.map((r) => h`
                  <tr>
                    <td><span class="rec-badge ${r.type === "아침" ? "is-morning" : "is-lunch"}">${r.type}</span></td>
                    <td class="t-strong">${r.studentId}</td>
                    <td>${r.name}</td>
                    <td>${r.detail}</td>
                    <td class="num ${/벌점/.test(r.score) ? "penalty-cell" : ""}">${r.score}</td>
                    <td class="num faint nowrap">${r.at || "—"}</td>
                  </tr>`) : h`<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">오늘 기록이 없습니다. 아침선도·급식선도 화면에서 기록해 주세요.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>

        <div class="rec-list">
          ${dayRows.length ? dayRows.map((r) => h`
            <div class="rec-row">
              <span class="rec-badge ${r.type === "아침" ? "is-morning" : "is-lunch"}">${r.type}</span>
              <span class="rec-main"><b>${r.name}</b><em>${r.studentId} · ${r.detail}${r.at ? " · " + r.at : ""}</em></span>
              <span class="rec-score ${/벌점/.test(r.score) ? "is-pen" : ""}">${r.score}</span>
            </div>`) : h`<p class="faint" style="padding:18px;text-align:center;font-size:12px">오늘 기록이 없습니다. 아침선도·급식선도 화면에서 기록해 주세요.</p>`}
        </div>
      `;
    },
  };
})();
;
/* ===== js/views/duty-pages.js ===== */
/* ============================================================
   SGMS v2 — 선도 기록 화면 (원본 SGMS 화면 그대로 이식)
   · 아침선도: SGMS/morning.html · morning.js
     학번 입력 → 명렬표 이름 자동완성, 사유(정복미착용 1점 / 사복착용 2점 / 기타 직접입력) → 등록,
     기록 목록(점수 높은 순 → 최근 순), 전체 삭제
   · 급식선도: SGMS/lunch.html · lunch.js
     학번 입력 → 명렬표 이름 자동완성, 등록(횟수 +1), 학생 목록(횟수 많은 순),
     선택 후 －/＋ 조정(0이면 목록에서 사라짐), 2회당 벌점 1점 '부여', 전체 삭제(비밀번호)
   저장은 Firestore(v2_morning · v2_lunch_counts)로 해 선도부·선생님 화면에 함께 보인다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.ui.morningReason = S.ui.morningReason || "정복미착용";
  S.ui.lunchSel = S.ui.lunchSel || null;

  const REASONS = [
    { value: "정복미착용", score: 1 },
    { value: "사복착용", score: 2 },
    { value: "기타", score: null },
  ];

  function timeLabel(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || "";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  }

  /* ── 아침선도 ─────────────────────────────────────────── */
  S.views.morningDuty = function ({ editable = true } = {}) {
    const rows = store.morningList();
    const reason = REASONS.find((r) => r.value === S.ui.morningReason) ? S.ui.morningReason : "정복미착용";
    const isCustom = reason === "기타";

    return h`
      <div class="duty-board">
        <div class="duty-board-head">
          <div>
            <h2 class="section-title">기록 입력</h2>
            <div class="section-desc">학번과 사유로 아침선도 기록을 남깁니다.</div>
          </div>
          <span class="rec-badge is-morning">아침선도</span>
        </div>

        <div class="split-main is-single">
          <div class="stack-16">
            <section class="card card-pad">
              <form data-form="morning" autocomplete="off">
                <div class="field-row">
                  <div class="field">
                    <label class="label" for="mnId">학번</label>
                    <div class="input-wrap">
                      <span class="input-icon">${icon("user")}</span>
                      <input class="input" id="mnId" inputmode="numeric" maxlength="5" placeholder="예: 20101" data-lookup="mn" ${editable ? "" : "disabled"}>
                    </div>
                    <div class="lookup-result" id="mnLookup">학번을 입력하면 이름을 확인합니다.</div>
                  </div>
                  <div class="field">
                    <label class="label" for="mnName">이름</label>
                    <input class="input" id="mnName" placeholder="이름 입력" ${editable ? "" : "disabled"}>
                  </div>
                </div>

                <div class="field">
                  <span class="label">사유</span>
                  <div class="reason-grid">
                    ${REASONS.map((r) => h`
                      <label class="reason-opt ${reason === r.value ? "is-on" : ""}">
                        <input type="radio" name="mnReason" value="${r.value}" ${reason === r.value ? "checked" : ""} ${editable ? "" : "disabled"}>
                        <span class="ro-name">${r.value}${r.score != null ? h`<em>${r.score}점</em>` : h`<em>직접입력</em>`}</span>
                      </label>`)}
                  </div>
                </div>

                <div class="field-row ${isCustom ? "" : "hidden"}" id="mnCustomFields">
                  <div class="field">
                    <label class="label" for="mnCustomReason">사유 직접 입력</label>
                    <input class="input" id="mnCustomReason" maxlength="20" placeholder="예: 교복 미착용" ${editable ? "" : "disabled"}>
                  </div>
                  <div class="field">
                    <label class="label" for="mnCustomScore">점수</label>
                    <input class="input" id="mnCustomScore" type="number" min="0" inputmode="numeric" placeholder="점수 입력" ${editable ? "" : "disabled"}>
                  </div>
                </div>

                <button class="btn btn-block mt-8" type="submit" ${editable ? "" : "disabled"}>${icon("plus")} 등록</button>
              </form>
              <div class="helper mt-8">등록하면 목록이 <b>점수 높은 순 → 최근 등록 순</b>으로 정리됩니다.</div>
            </section>

            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">기록 목록</h2><div class="section-desc">오늘 기록과 지난 기록을 함께 봅니다.</div></div>
                <span class="badge badge-neutral">${rows.length}건</span>
              </div>
              <div class="table-wrap only-wide">
                <table class="table">
                  <thead><tr><th>학번</th><th>이름</th><th>사유</th><th class="num">점수</th><th>시각</th><th></th></tr></thead>
                  <tbody>
                    ${rows.length ? rows.map((r) => h`
                      <tr>
                        <td class="t-strong">${r.studentId}</td>
                        <td>${r.studentName}</td>
                        <td>${r.reason}</td>
                        <td class="num">${r.score}점</td>
                        <td class="nowrap faint">${timeLabel(r.createdAt)}</td>
                        <td class="num nowrap">
                          ${editable ? h`<button class="btn-icon" style="width:26px;height:26px" data-action="morning-del" data-arg="${r.id}" aria-label="삭제">${icon("trash")}</button>` : ""}
                        </td>
                      </tr>`) : h`<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">아직 아침선도 기록이 없습니다.</td></tr>`}
                  </tbody>
                </table>
              </div>
              <div class="dm-list">
                ${rows.length ? rows.map((r) => h`
                  <div class="dm-row">
                    <span class="dm-row-main"><b>${r.studentName}</b><em>${r.studentId} · ${r.reason} · ${timeLabel(r.createdAt)}</em></span>
                    <span class="dm-row-score">${r.score}점</span>
                    ${editable ? h`<button class="btn-icon" style="width:28px;height:28px" data-action="morning-del" data-arg="${r.id}" aria-label="삭제">${icon("trash")}</button>` : ""}
                  </div>`) : h`<p class="faint" style="padding:14px;text-align:center;font-size:12px">아직 아침선도 기록이 없습니다.</p>`}
              </div>
              <div class="panel-foot">
                <span class="faint" style="font-size:11px">선도부와 선생님이 같은 목록을 봐요.</span>
                <span class="grow"></span>
                ${editable && rows.length ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="morning-clear">${icon("trash")} 전체 삭제</button>` : ""}
              </div>
            </section>
          </div>

        </div>
      </div>`;
  };

  /* ── 급식선도 (학생회 워크스페이스) ────────────────────── */
  S.views.councilLunch = function () {
    const me = store.me();
    if (!me) {
      S.router.go("login", { replace: true });
      return "";
    }
    if (me.status === "pending") return S.views.pendingScreen();
    if (!store.isCouncilMember()) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "급식선도", sub: "승인된 학생회 임원만 열 수 있어요." })}
        <div class="card card-pad">${UI.empty("lock", "아직 학생회 임원이 아니에요", "학생회 소속이라면 가입할 때 부서를 선택하거나, 관리자에게 부서 배정을 요청해 주세요.", `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
    }
    const editable = !store.isReadOnly() && !store.isTeacher();
    const board = store.lunchBoard();
    const sel = S.ui.lunchSel ? store.lunchEntry(S.ui.lunchSel) : null;
    if (S.ui.lunchSel && !sel) S.ui.lunchSel = null;

    return h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스 · 급식선도",
        title: "급식선도",
        sub: "학번을 입력해 등록하면 학생별 횟수가 쌓이고, 2회당 벌점 1점을 부여합니다.",
      })}

      <div class="split-main">
        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><h2>급식선도 기록</h2><span class="rec-badge is-lunch">급식선도</span></div>
            <form data-form="lunch" autocomplete="off">
              <div class="field-row">
                <div class="field">
                  <label class="label" for="luId">학번</label>
                  <div class="input-wrap">
                    <span class="input-icon">${icon("user")}</span>
                    <input class="input" id="luId" inputmode="numeric" maxlength="5" placeholder="예: 20101" data-lookup="lu" ${editable ? "" : "disabled"}>
                  </div>
                  <div class="lookup-result" id="luLookup">학번을 입력하면 이름을 확인합니다.</div>
                </div>
                <div class="field">
                  <label class="label" for="luName">이름</label>
                  <input class="input" id="luName" placeholder="이름 입력" ${editable ? "" : "disabled"}>
                </div>
              </div>
              <button class="btn btn-block" type="submit" ${editable ? "" : "disabled"}>${icon("plus")} 등록 (+1회)</button>
            </form>
            <div class="helper mt-8">등록할 때마다 그 학생의 횟수가 1 늘어납니다. 이름은 명렬표에서 자동으로 채워집니다.</div>
          </section>

          <section class="card">
            <div class="card-head">
              <div><h2 class="section-title">학생 목록</h2><div class="section-desc">횟수가 많은 학생부터 보여 줍니다. 행을 누르면 아래에서 조정할 수 있어요.</div></div>
              <span class="badge badge-neutral">${board.length}명</span>
            </div>
            <div class="table-wrap only-wide">
              <table class="table lunch-table">
                <thead><tr><th></th><th>학번</th><th>이름</th><th class="num">횟수</th><th class="num">벌점</th><th></th></tr></thead>
                <tbody>
                  ${board.length ? board.map((r) => {
                    const penalty = Math.floor((r.count || 0) / 2);
                    return h`
                      <tr class="${sel && sel.studentId === r.studentId ? "is-sel" : ""}" data-action="lunch-select" data-arg="${r.studentId}">
                        <td><input type="checkbox" ${sel && sel.studentId === r.studentId ? "checked" : ""} aria-label="선택" readonly></td>
                        <td class="t-strong">${r.studentId}</td>
                        <td>${r.studentName}</td>
                        <td class="num">${r.count}</td>
                        <td class="num ${penalty > 0 ? "penalty-cell" : ""}">${penalty > 0 ? `벌점 ${penalty}점` : "-"}</td>
                        <td class="num">
                          ${penalty > 0 && editable
                            ? h`<button class="btn btn-secondary btn-sm" data-action="lunch-grant" data-arg="${r.studentId}">부여</button>`
                            : h`<span class="faint">-</span>`}
                        </td>
                      </tr>`;
                  }) : h`<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">아직 등록된 학생이 없습니다.</td></tr>`}
                </tbody>
              </table>
            </div>
            <div class="lu-list">
              ${board.length ? board.map((r) => {
                const penalty = Math.floor((r.count || 0) / 2);
                return h`
                  <div class="lu-lrow ${sel && sel.studentId === r.studentId ? "is-sel" : ""}" data-action="lunch-select" data-arg="${r.studentId}">
                    <span class="lu-lmain"><b>${r.studentName}</b><em>${r.studentId}</em></span>
                    <span class="lu-lcount">${r.count}회</span>
                    <span class="lu-lpen ${penalty > 0 ? "is-on" : ""}">${penalty > 0 ? `벌점 ${penalty}점` : "-"}</span>
                    ${penalty > 0 && editable
                      ? h`<button class="btn btn-secondary btn-sm" data-action="lunch-grant" data-arg="${r.studentId}">부여</button>`
                      : ""}
                  </div>`;
              }) : h`<p class="faint" style="padding:14px;text-align:center;font-size:12px">아직 등록된 학생이 없습니다.</p>`}
            </div>
            <div class="panel-foot">
              <span class="faint" style="font-size:11px">벌점은 <b>2회당 1점</b>, 부여하면 남는 횟수는 2로 나눈 나머지입니다.</span>
              <span class="grow"></span>
              ${editable && board.length ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="lunch-clear">${icon("trash")} 전체 삭제</button>` : ""}
            </div>
          </section>
        </div>

        <div class="stack-16">
          <section class="card card-pad lunch-side">
            <div class="sec-head"><h2>선택한 학생</h2><span class="badge badge-neutral">${sel ? "선택됨" : "없음"}</span></div>
            ${sel ? h`
              <div class="lu-sel-name">${UI.avatar(sel.studentName, "avatar-sm")}<b>${sel.studentName}</b><span class="faint">${sel.studentId}</span></div>
              <div class="lu-adjust">
                <button class="lu-circle minus" data-action="lunch-minus" data-arg="${sel.studentId}" aria-label="횟수 줄이기" ${editable ? "" : "disabled"}>−</button>
                <span class="lu-count"><b>${sel.count}</b>회</span>
                <button class="lu-circle plus" data-action="lunch-plus" data-arg="${sel.studentId}" aria-label="횟수 늘리기" ${editable ? "" : "disabled"}>＋</button>
              </div>
              <div class="helper">− 를 눌러 0회가 되면 목록에서 사라집니다.</div>
              <button class="btn btn-secondary btn-block mt-12" data-action="lunch-grant" data-arg="${sel.studentId}" ${editable ? "" : "disabled"}>${icon("shield")} 벌점 부여</button>
              <button class="btn btn-ghost btn-block mt-8" data-action="lunch-deselect">선택 해제</button>
            ` : h`<p class="faint" style="font-size:12px">목록에서 학생을 누르면 여기에서 횟수를 －/＋로 조정하고 벌점을 부여할 수 있어요.</p>`}
          </section>

        </div>
      </div>`;
  };
})();
;
/* ===== js/views/dept/rights.js ===== */
/* ============================================================
   SGMS v2 — 인권부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function statusKey(s) {
    return s === "done" ? "done" : s === "review" ? "review" : "new";
  }

  S.deptViews.rights = {
    render(tab, dept, { editable }) {
      const asks = store.state.rights.asks;
      const done = asks.filter((a) => a.status === "done");
      const filter = S.ui.askFilter || "all";

      if (tab === "moderation") {
        const posts = store.posts();
        const reported = posts.filter((p) => p.reports > 0).sort((a, b) => b.reports - a.reports);
        const reportedComments = posts.flatMap((p) =>
          p.comments.filter((c) => (c.reports || 0) > 0).map((c) => ({ ...c, postId: p.id, postBody: p.body }))
        ).sort((a, b) => b.reports - a.reports);
        const hidden = posts.filter((p) => p.hidden);
        const words = (store.state.community && store.state.community.bannedWords) || [];
        return h`

          <div class="split-main mt-16">
            <div class="stack-16">
              <section class="card">
                <div class="card-head">
                  <div><h2 class="section-title">신고된 글</h2><div class="section-desc">신고 사유와 글 내용을 확인하고 숨김·삭제·반려를 결정합니다.</div></div>
                  <span class="badge badge-warn">${reported.length}건</span>
                </div>
                <div class="card-body" style="padding-top:8px">
                  ${reported.length ? reported.map((p) => h`
                    <div class="mod-card">
                      <div class="mod-top">
                        <span class="cm-nick">${icon("user")} ${p.nick}</span>
                        <span class="badge badge-neutral">${p.category}</span>
                        <span class="badge badge-danger">신고 ${p.reports}회</span>
                        ${p.hidden ? h`<span class="badge badge-warn">숨김</span>` : ""}
                        <span class="cm-time">${U.relative(p.at)}</span>
                      </div>
                      <p class="mod-body">${p.body}</p>
                      ${p.lastReport ? h`<div class="mod-reason">마지막 신고 사유 · ${p.lastReport}</div>` : ""}
                      <div class="mod-actions">
                        ${editable ? h`
                          <button class="btn btn-secondary btn-sm" data-action="moderate" data-arg="${p.id}|dismiss">신고 반려</button>
                          <button class="btn btn-secondary btn-sm" data-action="moderate" data-arg="${p.id}|${p.hidden ? "show" : "hide"}">${p.hidden ? "다시 표시" : "숨김"}</button>
                          <button class="btn btn-danger btn-sm" data-action="moderate" data-arg="${p.id}|delete">삭제</button>` : h`<span class="faint" style="font-size:11px">읽기 전용</span>`}
                      </div>
                    </div>`) : UI.empty("checkCircle", "신고된 글이 없어요", "신고가 접수되면 이곳에 표시됩니다.")}
                </div>
              </section>

              <section class="card">
                <div class="card-head">
                  <div><h2 class="section-title">신고된 댓글</h2><div class="section-desc">신고 3회면 자동 숨김, 인권부가 최종 판단합니다.</div></div>
                  <span class="badge badge-warn">${reportedComments.length}건</span>
                </div>
                <div class="card-body" style="padding-top:8px">
                  ${reportedComments.length ? reportedComments.map((c) => h`
                    <div class="mod-card">
                      <div class="mod-top">
                        <span class="cm-nick">${icon("user")} ${c.nick}</span>
                        <span class="badge badge-danger">신고 ${c.reports}회</span>
                        ${c.hidden ? `<span class="badge badge-warn">숨김</span>` : ""}
                        <span class="cm-time">${U.relative(c.at)}</span>
                      </div>
                      <p class="mod-body">${c.body}</p>
                      <div class="mod-reason">원문 · ${c.postBody}</div>
                      ${c.lastReport ? h`<div class="mod-reason">신고 사유 · ${c.lastReport}</div>` : ""}
                      <div class="mod-actions">
                        ${editable ? h`
                          <button class="btn btn-secondary btn-sm" data-action="moderate-comment" data-arg="${c.postId}|${c.id}|dismiss">신고 반려</button>
                          <button class="btn btn-secondary btn-sm" data-action="moderate-comment" data-arg="${c.postId}|${c.id}|${c.hidden ? "show" : "hide"}">${c.hidden ? "다시 표시" : "숨김"}</button>
                          <button class="btn btn-danger btn-sm" data-action="moderate-comment" data-arg="${c.postId}|${c.id}|delete">삭제</button>` : ""}
                      </div>
                    </div>`) : UI.empty("checkCircle", "신고된 댓글이 없어요", "댓글 신고가 들어오면 이곳에 표시됩니다.")}
                </div>
              </section>

              <section class="card">
                <div class="card-head">
                  <div><h2 class="section-title">전체 글</h2><div class="section-desc">게시글 상태를 직접 관리할 수 있어요.</div></div>
                  <span class="badge badge-neutral">${posts.length}개</span>
                </div>
                <div class="table-wrap mt-8">
                  <table class="table">
                    <thead><tr><th>글</th><th>분류</th><th>신고</th><th>상태</th><th></th></tr></thead>
                    <tbody>
                      ${posts.slice(0, 8).map((p) => h`
                        <tr>
                          <td style="max-width:300px"><div class="doc-title" style="font-size:12px">${p.body}</div><div class="faint" style="font-size:10.5px">${p.nick} · ${U.relative(p.at)}</div></td>
                          <td><span class="tag-mini">${p.category}</span></td>
                          <td class="num">${p.reports || 0}</td>
                          <td>${p.hidden ? UI.badge("revision", "숨김") : UI.badge("approved", "게시중")}</td>
                          <td class="num"><button class="btn-icon" style="width:26px;height:26px" data-action="moderate" data-arg="${p.id}|${p.hidden ? "show" : "hide"}" aria-label="상태 변경">${icon(p.hidden ? "eye" : "lock")}</button></td>
                        </tr>`)}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            <div class="stack-16">
              <section class="card card-pad">
                <div class="sec-head"><h2>금칙어 관리</h2><span class="badge badge-neutral">자동 필터</span></div>
                <div class="chip-row mt-8">
                  ${words.map((w) => h`<span class="pill">${w}<button class="x-mini" data-action="banned-del" data-arg="${w}" aria-label="삭제">×</button></span>`)}
                  ${words.length === 0 ? h`<span class="faint" style="font-size:11.5px">추가한 금칙어가 없습니다. 기본 목록 ${U.PROFANITY.length}개가 적용 중이에요.</span>` : ""}
                </div>
                <div class="row gap-8 mt-12">
                  <input class="input" id="bannedWord" placeholder="추가할 금칙어" style="height:38px">
                  <button class="btn btn-secondary btn-sm" data-action="banned-add">추가</button>
                </div>
                <div class="helper mt-8">등록하면 새 글과 댓글에서 해당 단어가 자동으로 가려집니다.</div>
              </section>
              <section class="card card-pad">
                <div class="kicker">운영 원칙</div>
                <ul class="rule-list mt-8">
                  <li>신고 3회 → 자동 숨김 후 검토</li>
                  <li>개인정보가 담긴 글은 즉시 삭제</li>
                  <li>반려 시 신고 횟수를 초기화</li>
                  <li>삭제 기록은 30일간 운영 로그에 보관</li>
                </ul>
              </section>
              <div class="callout">${icon("shield")}<div>커뮤니티는 <b>인권부</b>가 운영합니다. 공식 질문·답변은 Ask 게시판을 사용하세요.</div></div>
            </div>
          </div>
        `;
      }

      if (tab === "faq") {
        const all = store.faqs();
        const q = (S.ui.faqQuery || "").trim().toLowerCase();
        const cat = S.ui.faqCat || "전체";
        const cats = ["전체", ...store.faqCategories()];
        const list = all.filter(
          (f) => (cat === "전체" || f.category === cat) &&
            (!q || (f.q + " " + (f.a || "")).toLowerCase().includes(q))
        );
        return h`
          <div class="split-main">
            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">질문과 답변</h2>
                  <div class="section-desc">저장하면 학생 화면의 인권 Ask에 그대로 보입니다.</div>
                </div>
                <button class="btn btn-sm" data-action="faq-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 FAQ</button>
              </div>
              <div class="card-body" style="padding-top:6px">
                <div class="search-bar">
                  ${icon("search")}
                  <input id="faqSearch" class="search-input" placeholder="질문·답변 검색..." value="${S.ui.faqQuery || ""}"
                    data-filter="faq" autocomplete="off" aria-label="FAQ 검색">
                </div>
                <div class="chip-row mt-12">
                  ${cats.map((c) => h`<button class="chip chip-sm ${cat === c ? "is-active" : ""}" data-action="faq-cat" data-arg="${c}">${c}${c === "전체" ? h`<span class="count">${all.length}</span>` : ""}</button>`)}
                </div>
              </div>
              <div class="faq-list">
                ${list.length ? list.map((f) => h`
                  <details class="faq">
                    <summary><span class="faq-num">${f.category || "FAQ"}</span>${f.q}</summary>
                    <p>${f.a || "답변을 준비 중이에요."}</p>
                    <div class="faq-foot">
                      <span class="faint">${f.views || 0}회 조회 · ${f.updatedAt ? U.relative(f.updatedAt) + " 수정" : "인권부 정리"}</span>
                      <span class="grow"></span>
                      ${editable ? h`
                        <button class="btn btn-secondary btn-sm" data-action="faq-edit" data-arg="${f.id}">수정</button>
                        <button class="btn btn-ghost btn-sm text-danger" data-action="faq-del" data-arg="${f.id}">삭제</button>` : ""}
                    </div>
                  </details>`)
                : h`<div style="padding:6px 18px 16px">${UI.empty("heart", "해당하는 FAQ가 없어요", q ? "다른 낱말로 찾아보세요." : "새 FAQ를 만들어 보세요.")}</div>`}
              </div>
            </section>
            <div class="stack-16">
              <section class="card card-pad">
                <div class="kicker">FAQ 분류</div>
                <div class="chip-row mt-8">
                  ${(function () {
                    const byCat = {};
                    all.forEach((f) => { const k = f.category || "기타"; byCat[k] = (byCat[k] || 0) + 1; });
                    const list = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]).slice(0, 6);
                    return list.length
                      ? list.map((k) => h`<span class="pill">${k} <b style="color:var(--brand-700)">${byCat[k]}</b></span>`)
                      : h`<span class="faint" style="font-size:11.5px">아직 올린 FAQ가 없어요</span>`;
                  })()}
                </div>
              </section>
              <section class="card card-pad">
                <div class="kicker">답변 원칙</div>
                <ul class="rule-list mt-8">
                  <li>사실을 확인한 뒤 답변</li>
                  <li>개인을 특정할 수 있는 내용은 수정</li>
                  <li>학교에 전달이 필요하면 처리 경과를 함께 안내</li>
                  <li>반복 질문은 FAQ로 승격</li>
                </ul>
              </section>
              <div class="callout">${icon("info")}<div>FAQ는 저장하는 즉시 학생 화면의 <b>인권 Ask</b>에 보입니다.</div></div>
            </div>
          </div>
        `;
      }

      const list = asks.filter((a) => filter === "all" || a.status === filter);
      return h`

        <div class="split-main mt-16">
          <section class="card">
            <div class="card-head">
              <div><h2 class="section-title">Ask 게시판</h2><div class="section-desc">학생 질문을 확인하고 답변을 남기세요.</div></div>
              <span class="badge badge-info">익명 운영</span>
            </div>
            <div style="padding:12px 18px 0">
              <div class="chip-row">
                ${[["all", "전체", asks.length], ["new", "미답변", asks.filter((a) => a.status === "new").length], ["review", "검토중", asks.filter((a) => a.status === "review").length], ["done", "완료", done.length]].map(([id, label, n]) => h`
                  <button class="chip ${filter === id ? "is-active" : ""}" data-action="ask-filter" data-arg="${id}">${label}<span class="count">${n}</span></button>`)}
              </div>
            </div>
            <div style="margin-top:6px">
              ${list.length ? list.map((a) => h`
                <article class="ask-card">
                  <div class="ask-top">
                    <span class="ask-anon">${icon("user")} ${a.anon}</span>
                    <span class="ask-tag">${a.category}</span>
                    ${UI.badge(statusKey(a.status))}
                    <span class="ask-time">${U.relative(a.createdAt)} · 공감 ${a.empathy}</span>
                  </div>
                  <div class="ask-q">${a.question}</div>
                  ${a.answer ? h`<div class="ask-a"><b>답변</b>${a.answer}</div>` : h`<div class="ask-a" style="border-color:var(--line-strong);color:var(--gray-40)">아직 답변이 없습니다.</div>`}
                  <div class="ask-foot">
                    <span class="faint" style="font-size:11px">${a.answeredAt ? U.relative(a.answeredAt) + " 답변" : "답변 대기"}</span>
                    <span class="grow"></span>
                    ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="ask-answer-open" data-arg="${a.id}">${a.answer ? "답변 수정" : "답변 작성"}</button>
                      ${a.answer ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="ask-answer-del" data-arg="${a.id}">삭제</button>` : ""}` : ""}
                  </div>
                </article>`) : UI.empty("heart", "해당하는 질문이 없어요", "필터를 바꿔 보세요.")}
            </div>
          </section>

          <div class="stack-16">
            <section class="card card-pad">
              <div class="sec-head"><h2>답변 가이드</h2></div>
              <div class="timeline">
                <div class="timeline-item"><b style="font-size:12px">1. 사실 확인</b><div class="faint" style="font-size:11.5px">담당 부서·선생님께 확인</div></div>
                <div class="timeline-item"><b style="font-size:12px">2. 초안 작성</b><div class="faint" style="font-size:11.5px">검토중 상태로 저장</div></div>
                <div class="timeline-item ok"><b style="font-size:12px">3. 게시</b><div class="faint" style="font-size:11.5px">커뮤니티에 공개</div></div>
              </div>
            </section>
            <section class="card card-pad">
              <div class="kicker">이번 주 키워드</div>
              <div class="chip-row mt-8">
                <span class="pill pill-warn">급식 줄 <b>6</b></span>
                <span class="pill">난방 <b>4</b></span>
                <span class="pill">체육관 <b>3</b></span>
                <span class="pill">교칙 <b>2</b></span>
              </div>
            </section>
            <div class="callout">${icon("info")}<div>답변은 <b>검토중</b>으로 저장한 뒤 내부 확인을 거쳐 게시하세요. 게시하면 전교생 Ask 화면에 보입니다.</div></div>
          </div>
        </div>
      `;
    },
  };
  /* ── FAQ 작성·수정 창 ─────────────────────────────── */
  S.views.faqModal = function (id) {
    const f = id ? store.faq(id) : null;
    const cats = Array.from(new Set([...store.faqCategories(), "급식", "생활", "행사", "가입", "인권"]));
    UI.modal({
      title: f ? "FAQ 수정" : "새 FAQ",
      desc: "학생이 자주 묻는 질문과 답변을 정리합니다. 저장하면 인권 Ask 화면에 바로 보입니다.",
      size: "modal-lg",
      body: h`
        <div class="field">
          <label class="label" for="fqQ">질문</label>
          <input class="input" id="fqQ" maxlength="80" value="${f?.q || ""}" placeholder="예: 급식선도 벌점 기준이 어떻게 되나요?">
        </div>
        <div class="field">
          <label class="label" for="fqA">답변</label>
          <textarea class="textarea" id="fqA" style="min-height:120px" placeholder="사실 확인한 내용만 적어 주세요.">${f?.a || ""}</textarea>
        </div>
        <div class="field">
          <label class="label" for="fqCat">분류</label>
          <input class="input" id="fqCat" list="fqCats" maxlength="10" value="${f?.category || "인권"}" placeholder="예: 급식">
          <datalist id="fqCats">${cats.map((c) => h`<option value="${c}"></option>`)}</datalist>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="faq-save" data-arg="${id || ""}">${f ? "저장" : "FAQ 올리기"}</button>`,
    });
  };
})();
;
/* ===== js/views/dept/promo.js ===== */
/* ============================================================
   SGMS v2 — 홍보부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 공식 채널 — 2026-12-09에 학생회가 알려 준 실제 주소.
     팔로워·구독자·영상 수는 앱이 알 수 없으므로 숫자를 적지 않고 주소만 둔다. */
  const PROMO_CH = {
    instagram: {
      handle: "@seoul.art.high",
      url: "https://www.instagram.com/seoul.art.high",
      host: "instagram.com",
    },
    youtube: {
      name: "유튜브 공식 채널",
      url: "https://youtube.com/channel/UC9siqwm_MpthRpB6rgQdb2w",
      host: "youtube.com",
    },
  };

  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const STAGES = [
    { id: "plan", label: "기획" },
    { id: "edit", label: "촬영 · 편집" },
    { id: "thumb", label: "썸네일" },
    { id: "upload", label: "업로드" },
  ];

  function postChip(p) {
    const cls = p.channel === "ig" ? "ig" : p.channel === "yt" ? "yt" : "ev";
    return h`<span class="cal-chip ${cls}" title="${p.title} · ${p.time}">${p.title}</span>`;
  }

  /* ============================================================
     문예부 포스터 — 홍보부에서 확인하고 그대로 내려받는다.
     목록은 문예부가 올린 포스터(store.state.arts.posters)를 그대로 쓴다.
     ============================================================ */
  const POSTER_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    pending: ["선생님 승인 대기", "badge-info"],
    approved: ["승인", "badge-ok"],
    final: ["승인", "badge-ok"],
    rejected: ["반려", "badge-danger"],
  };
  const posterStatusOf = (p) => POSTER_STATUS[p.status] || ["작성 중", "badge-neutral"];
  const isApprovedPoster = (p) => p.status === "approved" || p.status === "final";

  /* 작성일 — 날짜가 비어 있거나 잘못돼도 화면에 NaN이 뜨지 않게 */
  function posterDate(p) {
    const raw = p.date || String(p.createdAt || p.requestedAt || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}/.test(String(raw || "")) ? String(raw).slice(0, 10) : "";
  }
  const posterDateLabel = (p) => (posterDate(p) ? U.dateLabel(posterDate(p), true) : "날짜 미정");

  function posterShot(p) {
    if (p.image) return h`<img src="${p.image}" alt="${p.title || "포스터"} 포스터 이미지">`;
    return S.posterArt ? S.posterArt(p) : "";
  }

  function promoPosterCard(p) {
    const [label, cls] = posterStatusOf(p);
    const designer = store.user(p.designerId);
    return h`
      <article class="pp-card">
        <button class="pp-shot" type="button" data-action="poster-view" data-arg="${p.id}" aria-label="${p.title || "포스터"} 크게 보기">
          ${posterShot(p)}
        </button>
        <div class="pp-body">
          <div class="ps-top">
            <div class="ps-title">${p.title || "이름 없는 포스터"}</div>
            <span class="badge ${cls}">${label}</span>
          </div>
          <div class="pp-meta">
            <span>${p.event || "행사 미지정"}</span>
            <span class="dot-sep">·</span><span>${posterDateLabel(p)}</span>
            ${designer ? h`<span class="dot-sep">·</span><span>${designer.name}</span>` : ""}
          </div>
          <div class="pp-acts">
            <button class="btn btn-sm" type="button" data-action="poster-download" data-arg="${p.id}">${icon("download")} 내려받기</button>
            <button class="btn btn-secondary btn-sm" type="button" data-action="poster-view" data-arg="${p.id}">${icon("search")} 크게 보기</button>
            ${(store.isCouncilMember() || store.isTeacher())
              ? h`<button class="btn btn-secondary btn-sm" type="button" data-action="poster-to-notice" data-arg="${p.id}">${icon("megaphone")} 공지로 올리기</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  function postersView() {
    const all = (store.state.arts?.posters || []).slice();
    const filter = S.ui.promoPosterFilter || "approved";
    const approved = all.filter(isApprovedPoster);
    const pending = all.filter((p) => p.status === "pending");
    const shown = (filter === "all" ? all : approved).slice().sort((a, b) => String(posterDate(b)).localeCompare(String(posterDate(a))));
    const chips = [
      { id: "approved", label: "승인된 포스터", count: approved.length },
      { id: "all", label: "전체", count: all.length },
    ];

    return h`
      <div class="sec-head">
        <div>
          <h2>문예부 포스터</h2>
          <div class="sec-sub">문예부가 만든 포스터를 확인하고 그대로 내려받아 공식 채널에 올립니다.</div>
        </div>
        <div class="row gap-6" style="flex-wrap:wrap">
          ${pending.length ? h`<span class="badge badge-info">승인 대기 ${pending.length}장</span>` : ""}
          ${store.canViewAll() ? h`<a class="sec-link" href="#/dept/arts/posters">문예부 포스터 화면 ${icon("chevronRight")}</a>` : ""}
        </div>
      </div>

      <div class="chip-row" style="margin-bottom:14px">
        ${chips.map((c) => h`
          <button class="chip chip-sm ${filter === c.id ? "is-active" : ""}" data-action="promo-poster-filter" data-arg="${c.id}">
            ${c.label}<span class="count">${c.count}</span>
          </button>`)}
      </div>

      ${shown.length
        ? h`<div class="pp-grid">${shown.map(promoPosterCard)}</div>`
        : h`<div class="card card-pad">${UI.empty(
            "palette",
            filter === "all" ? "아직 문예부 포스터가 없어요" : all.length ? "승인된 포스터가 아직 없어요" : "아직 문예부 포스터가 없어요",
            filter === "all"
              ? "문예부가 포스터를 올리면 여기에서 바로 내려받을 수 있어요."
              : all.length
                ? "문예부 포스터가 선생님 승인을 받으면 여기에 표시됩니다. “전체”에서 검토 중인 포스터도 볼 수 있어요."
                : "문예부가 행사 포스터를 올리면 여기에서 바로 내려받을 수 있어요.",
            all.length && filter !== "all" ? `<button class="btn btn-secondary" data-action="promo-poster-filter" data-arg="all">전체 포스터 보기</button>` : ""
          )}</div>`}

      <p class="app-foot-note" style="margin-top:14px">${icon("shield")}내려받은 포스터는 공식 인스타그램·유튜브 게시에만 씁니다. 최종안은 문예부·선생님 승인을 받은 파일입니다.</p>`;
  }

  S.deptViews.promo = {
    render(tab, dept, { editable }) {
      const st = store.state.promo;
      const posts = st.posts;
      const now = new Date();

      if (tab === "posters") return postersView();

      if (tab === "compose") {
        const recent = (store.state.studentNotices || [])
          .filter((n) => !n.deptId || n.deptId === "promo")
          .slice(0, 5);
        /* 작성 화면을 그릴 때 첨부 초안을 새로 시작한다(다른 화면에서 붙인 사진이 남지 않게). */
        if (S.notice) S.notice.reset("pc", []);
        return h`
          <div class="split-even">
            <section class="card card-pad">
              <div class="sec-head">
                <div><h2>공지 · 홍보 작성</h2><div class="sec-sub">올리면 공지사항 맨 위에 나타나고, 중요로 고정하면 학생 홈 배너에도 먼저 보여요.</div></div>
              </div>
              <div class="field">
                <label class="label" for="pcTitle">제목</label>
                <input class="input" id="pcTitle" maxlength="60" placeholder="예: 12월 학생회 정기회의 안내" ${editable ? "" : "disabled"}>
              </div>
              <div class="field">
                <label class="label" for="pcBody">본문</label>
                <textarea class="textarea" id="pcBody" style="min-height:120px" placeholder="일시 · 장소 · 준비물을 학생이 읽기 쉽게 적어 주세요." ${editable ? "" : "disabled"}></textarea>
              </div>
              ${S.notice ? S.notice.field("pc") : ""}
              <div class="field-row">
                <div class="field">
                  <label class="label" for="pcType">종류</label>
                  <select class="select" id="pcType" ${editable ? "" : "disabled"}>
                    <option value="공지">공지</option><option value="홍보">홍보</option><option value="행사">행사</option>
                  </select>
                </div>
                <div class="field" style="justify-content:flex-end">
                  <label class="check" style="margin-top:22px"><input type="checkbox" id="pcPin" ${editable ? "" : "disabled"}> 중요 공지로 고정</label>
                </div>
              </div>
              <button class="btn btn-block mt-8" data-action="promo-notice-create" ${editable ? "" : "disabled"}>${icon("megaphone")} 게시하기</button>
              <p class="helper mt-8">학생회 임원·선생님이 올린 공지는 공지사항과 학생 홈에 바로 반영됩니다.</p>
            </section>

            <section class="card card-pad">
              <div class="sec-head"><h2>최근 게시</h2><a class="sec-link" href="#/notices">공지사항 ${icon("chevronRight")}</a></div>
              <div class="stack-12 mt-8">
                ${recent.length ? recent.map((n) => h`
                  <div class="pn-item">
                    <button class="pn-row" data-action="notice-view" data-arg="${n.id}">
                      <span class="pn-main">
                        <span class="pn-title">${n.pinned ? icon("pin") : ""} ${n.title}</span>
                        <span class="pn-sub">${n.type || "공지"} · ${U.relative(n.date)}${n.updatedAt ? " · 수정됨" : ""}</span>
                      </span>
                      ${n.pinned ? h`<span class="badge badge-info">중요</span>` : ""}
                    </button>
                    ${store.canEditNotice(n) ? h`
                      <button class="btn-icon pn-edit" data-action="notice-edit" data-arg="${n.id}" aria-label="공지 수정" title="수정">${icon("edit")}</button>
                      <button class="btn-icon pn-edit" data-action="notice-del" data-arg="${n.id}" aria-label="공지 삭제" title="삭제">${icon("trash")}</button>` : ""}
                  </div>`) : h`<p class="faint" style="font-size:12px">아직 게시한 공지가 없어요.</p>`}
              </div>
              <div class="callout mt-16">${icon("info")}<div>인스타그램·유튜브 게시는 <b>공식 채널 · 링크</b>에서 게시 요청과 함께 관리합니다.</div></div>
            </section>
          </div>`;
      }

      if (tab === "requests") {
        return h`

          <div class="sec-head mt-24">
            <div><h2>부서 게시 요청</h2><div class="sec-sub">문구 · 이미지 · 희망일을 확인하고 게시 완료까지 추적합니다.</div></div>
            <span class="badge badge-neutral">${st.requests.length}건</span>
          </div>
          <div class="grid grid-2">
            ${st.requests.map((r) => {
              const from = store.dept(r.deptId);
              return h`
                <article class="request-card" data-dept="${r.deptId}">
                  <div class="request-head">
                    <div>
                      <div class="request-title">${r.title}</div>
                      <div class="row gap-6 mt-4">${from ? UI.deptChip(from) : ""}<span class="faint" style="font-size:10.5px">${U.dday(r.date)} 희망</span></div>
                    </div>
                    ${UI.badge(r.status === "published" ? "published" : r.status === "working" ? "working" : "planned")}
                  </div>
                  <p class="muted" style="font-size:12px;line-height:1.65;margin-top:9px">${r.copy}</p>
                  <div class="request-meta">
                    <div>이미지 <b>${r.image}</b></div>
                    <div>담당 <b>${store.user(r.ownerId)?.name || "—"}</b></div>
                    <div>희망일 <b>${U.dateLabel(r.date)}</b></div>
                  </div>
                  <div class="row gap-8 mt-12">
                    <button class="btn btn-secondary btn-sm" data-action="promo-req-advance" data-arg="${r.id}" ${editable ? "" : "disabled"}>
                      ${r.status === "planned" ? "제작 시작" : r.status === "working" ? "게시 완료" : "완료됨"}
                    </button>
                    <a class="sec-link" href="#/messages/dept-promo">채널에서 논의 ${icon("arrowRight")}</a>
                  </div>
                </article>`;
            })}
          </div>
        `;
      }

      if (tab === "youtube") {
        return h`
          <div class="grid grid-2">
            <a class="channel-card" href="${PROMO_CH.instagram.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.instagram.url}">
              <span class="channel-ic ig">${icon("instagram")}</span>
              <div class="m"><div class="n">${PROMO_CH.instagram.handle}</div><div class="s">인스타그램 · ${PROMO_CH.instagram.host}</div></div>
              <span class="channel-go">열기${icon("external")}</span>
            </a>
            <a class="channel-card" href="${PROMO_CH.youtube.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.youtube.url}">
              <span class="channel-ic yt">${icon("youtube")}</span>
              <div class="m"><div class="n">${PROMO_CH.youtube.name}</div><div class="s">유튜브 · ${PROMO_CH.youtube.host}</div></div>
              <span class="channel-go">열기${icon("external")}</span>
            </a>
          </div>

          <div class="sec-head mt-24">
            <div><h2>영상 제작 파이프라인</h2><div class="sec-sub">기획 → 촬영·편집 → 썸네일 → 업로드</div></div>
            <button class="btn btn-secondary btn-sm" data-action="promo-add-video">${icon("plus")} 영상 추가</button>
          </div>
          <div class="kanban">
            ${STAGES.map((stage) => {
              const items = st.videos.filter((v) => v.stage === stage.id);
              return h`
                <div class="kanban-col">
                  <div class="kanban-head">
                    <span class="kanban-title"><span class="dot"></span>${stage.label}</span>
                    <span class="kanban-count">${items.length}</span>
                  </div>
                  ${items.map((v) => {
                    const owner = store.user(v.ownerId);
                    const late = new Date(v.due) < U.startOfDay(new Date());
                    return h`
                      <div class="kanban-card">
                        <div class="t">${v.title}</div>
                        <div class="meta">
                          <span class="due ${late ? "late" : ""}">${icon("clock")} ${U.dday(v.due)}</span>
                          ${UI.avatar(owner, "avatar-xs")}
                        </div>
                        ${editable && stage.id !== "upload" ? h`<button class="btn btn-ghost btn-sm mt-8" style="width:100%;height:26px;font-size:11px" data-action="promo-video-advance" data-arg="${v.id}">다음 단계로 →</button>` : ""}
                      </div>`;
                  })}
                  ${items.length === 0 ? h`<div class="faint" style="font-size:11px;text-align:center;padding:12px 0">비어 있음</div>` : ""}
                </div>`;
            })}
          </div>

          <div class="grid grid-2 mt-16">
            <div class="card card-pad">
              <div class="sec-head"><h2>이번 달 업로드</h2><span class="badge badge-info">${now.getMonth() + 1}월</span></div>
              <div class="stack-16">
                ${posts.filter((p) => p.channel === "yt").slice(0, 4).map((p) => h`
                  <div class="row gap-10" style="justify-content:space-between">
                    <div class="row gap-8"><span class="notice-type">${p.kind}</span><span style="font-size:12.5px">${p.title}</span></div>
                    <span class="faint" style="font-size:11px">${U.dateLabel(p.date)}</span>
                  </div>`)}
              </div>
            </div>
            <div class="callout callout-muted">${icon("youtube")}<div>학생회 공용 Google 계정으로 채널을 운영합니다. 업로드 권한은 홍보부장과 부서원 2명에게만 부여합니다.</div></div>
          </div>
        `;
      }

      /* 캘린더 */
      const base = S.ui.promoMonth || { year: now.getFullYear(), month: now.getMonth() };
      const cells = U.monthMatrix(base.year, base.month);
      const channel = S.ui.promoChannel || "all";
      const visible = posts.filter((p) => channel === "all" || p.channel === channel);
      const postsOn = (ymd) => visible.filter((p) => p.date === ymd);
      const weekPosts = visible.filter((p) => {
        const d = new Date(p.date);
        const diff = Math.round((U.startOfDay(d) - U.startOfDay(now)) / U.DAY);
        return diff >= -1 && diff <= 7;
      });

      return h`
        <div class="split-main">
          <section class="card" style="padding:16px">
            <div class="cal-toolbar">
              <div class="row gap-8">
                <button class="icon-btn" data-action="promo-month" data-arg="-1" aria-label="이전 달">${icon("chevronLeft")}</button>
                <h2 class="cal-title">${base.year}년 ${base.month + 1}월</h2>
                <button class="icon-btn" data-action="promo-month" data-arg="1" aria-label="다음 달">${icon("chevronRight")}</button>
              </div>
              <div class="chip-row">
                ${[["all", "전체"], ["ig", "인스타"], ["yt", "유튜브"]].map(([id, label]) => h`
                  <button class="chip chip-sm ${channel === id ? "is-active" : ""}" data-action="promo-channel" data-arg="${id}">${label}</button>`)}
              </div>
            </div>
            <div class="cal">
              <div class="cal-head">${DOW.map((d, i) => h`<div class="cal-dow ${i === 0 ? "sun" : ""}">${d}</div>`)}</div>
              <div class="cal-grid">
                ${cells.map(({ date, inMonth }) => {
                  const ymd = U.ymd(date);
                  const list = postsOn(ymd);
                  return h`
                    <div class="cal-cell ${inMonth ? "" : "out"} ${ymd === U.ymd(now) ? "today" : ""}">
                      <div class="cal-n"><span>${date.getDate()}</span></div>
                      <div class="cal-items">
                        ${list.slice(0, 2).map(postChip)}
                        ${list.length > 2 ? h`<span class="cal-more">+${list.length - 2}</span>` : ""}
                      </div>
                    </div>`;
                })}
              </div>
            </div>
            <div class="cal-legend">
              <span><i class="lg-ig"></i>인스타그램</span><span><i class="lg-yt"></i>유튜브</span><span><i class="lg-ev"></i>행사</span>
            </div>
          </section>

          <div class="stack-16">
            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">이번 주 콘텐츠</h2><div class="section-desc">${weekPosts.length}건 예정</div></div>
                <button class="btn btn-secondary btn-sm" data-action="promo-add-post">${icon("plus")} 추가</button>
              </div>
              <div class="card-body" style="padding-top:6px">
                ${weekPosts.length ? weekPosts.map((p) => h`
                  <div class="content-row">
                    <span class="content-date"><b>${new Date(p.date).getDate()}</b><span>${new Date(p.date).getMonth() + 1}월</span></span>
                    <div class="grow">
                      <div style="font-size:12.5px;font-weight:600">${p.title}</div>
                      <div class="faint" style="font-size:10.5px">${p.kind} · ${p.time} · ${store.user(p.ownerId)?.name || ""}</div>
                    </div>
                    ${UI.badge(p.status === "published" ? "published" : p.status === "working" ? "working" : "planned")}
                    <button class="btn-icon" style="width:26px;height:26px" data-action="promo-post-del" data-arg="${p.id}" aria-label="${p.title} 삭제" title="삭제">${icon("trash")}</button>
                  </div>`) : UI.empty("calendar", "이번 주 콘텐츠가 없어요")}
              </div>
            </section>

            <section class="card card-pad">
              <div class="kicker">채널 현황</div>
              <div class="mt-8">
                <a class="ch-link" href="${PROMO_CH.instagram.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.instagram.url}">
                  <span class="ch-ic ig">${icon("instagram")}</span>
                  <div class="ch-m"><div class="ch-n">${PROMO_CH.instagram.handle}</div><div class="ch-s">인스타그램</div></div>
                  ${icon("external")}
                </a>
                <a class="ch-link" href="${PROMO_CH.youtube.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.youtube.url}">
                  <span class="ch-ic yt">${icon("youtube")}</span>
                  <div class="ch-m"><div class="ch-n">${PROMO_CH.youtube.name}</div><div class="ch-s">${PROMO_CH.youtube.host}</div></div>
                  ${icon("external")}
                </a>
                <div class="ch-div"></div>
                ${UI.kv("이번 주 게시", weekPosts.length ? weekPosts.length + "건 예정" : "예정 없음")}
              </div>
              <a class="btn btn-secondary btn-sm btn-block mt-12" href="#/dept/promo/channels">유튜브 제작 보기</a>
            </section>
            <div class="callout">${icon("instagram")}<div>게시 전 <b>교내 행사 사진 사용 동의</b>를 확인해 주세요. 얼굴이 나온 사진은 동의 받은 것만 사용합니다.</div></div>
          </div>
        </div>
      `;
    },
  };
})();
;
/* ===== js/views/dept/budget.js ===== */
/* ============================================================
   SGMS v2 — 총무부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function totals(ev) {
    const planned = store.eventPlanned(ev);
    const spent = store.eventSpent(ev);
    return { planned, spent, left: ev.allocated - spent, over: planned > ev.allocated };
  }

  /* ============================================================
     물품 주문 보고서 — 실제 엑셀 서식
     “{행사명} 물품 주문 보고서” / no. 내용 옵션 수량 단가 배송비 합계금액 구매사이트 링크 / 총액
     ============================================================ */
  const numText = (v) => Number(v || 0).toLocaleString("ko-KR");
  const plainNum = (v) => String(Math.max(0, Math.round(Number(v) || 0)));

  function linkCell(row) {
    const url = String(row?.url || "").trim();
    if (!/^https?:\/\//i.test(url)) return h`<span class="orpt-nolink">—</span>`;
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch (e) {
      host = "";
    }
    return h`<a class="orpt-link" href="${url}" target="_blank" rel="noreferrer noopener" title="${url}">${host || "링크"}${icon("arrowUpRight")}</a>`;
  }
  S.orderLinkCell = linkCell;

  /* CSV — 엑셀에서 바로 열리도록 UTF-8 BOM · 쉼표 구분 · 숫자는 서식 없이 */
  function csvField(v) {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  /* 링크 열 — 엑셀·구글 시트에서 바로 눌리는 하이퍼링크 수식으로 내보낸다.
     =HYPERLINK("https://…","구매링크") · 주소가 없으면 빈 칸 · 쉼표/따옴표는 csvField가 이스케이프한다. */
  function csvLink(url) {
    const u = String(url || "").trim();
    if (!/^https?:\/\//i.test(u)) return "";
    return `=HYPERLINK("${u}","구매링크")`;
  }
  S.csvLink = csvLink;
  function orderCsv(rep) {
    const head = ["no.", "내용", "옵션", "수량", "단가(원)", "배송비", "합계금액(원)", "구매사이트", "링크"];
    const lines = [csvField(store.orderTitle(rep))];
    lines.push(head.map(csvField).join(","));
    (rep.rows || []).forEach((r, i) => {
      lines.push(
        [
          i + 1,
          r.name,
          r.option,
          Number(r.qty) || 0,
          Number(r.unit) || 0,
          Number(r.ship) || 0,
          store.orderRowTotal(r),
          r.site,
          csvLink(r.url),
        ]
          .map(csvField)
          .join(",")
      );
    });
    lines.push(["", "", "", "", "", "총액", store.orderReportTotal(rep), "", ""].map(csvField).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }
  S.orderCsv = orderCsv;

  S.exportOrderCsv = function (rep) {
    if (!rep) return;
    const blob = new Blob([orderCsv(rep)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = store.orderTitle(rep).replace(/[\\/:*?"<>|]/g, "-") + ".csv";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 800);
  };

  function orderDoc(rep) {
    const rows = rep.rows || [];
    return h`
      <div class="orpt-wrap">
        <div class="orpt" id="orderDoc">
          <div class="orpt-title" data-orout="title"><span data-orout="event">${rep.eventName}</span> 물품 주문 보고서</div>
          <div class="orpt-tablescroll">
            <table class="orpt-table">
            <colgroup>
              <col class="c-no"><col class="c-name"><col class="c-opt"><col class="c-qty">
              <col class="c-unit"><col class="c-ship"><col class="c-total"><col class="c-site"><col class="c-link">
            </colgroup>
            <thead>
              <tr><th>no.</th><th>내용</th><th>옵션</th><th>수량</th><th>단가(원)</th><th>배송비</th><th>합계금액(원)</th><th>구매사이트</th><th>링크</th></tr>
            </thead>
            <tbody>
              ${rows.length
                ? rows.map((r, i) => h`
                  <tr>
                    <td class="c">${i + 1}</td>
                    <td data-orout="${r.id}|name">${r.name || ""}</td>
                    <td class="c" data-orout="${r.id}|option">${r.option || ""}</td>
                    <td class="num" data-orout="${r.id}|qty">${numText(r.qty)}</td>
                    <td class="num" data-orout="${r.id}|unit">${numText(r.unit)}</td>
                    <td class="num" data-orout="${r.id}|ship">${numText(r.ship)}</td>
                    <td class="num" data-orout="${r.id}|total">${numText(store.orderRowTotal(r))}</td>
                    <td class="c" data-orout="${r.id}|site">${r.site || ""}</td>
                    <td class="c" data-orlink="${r.id}">${linkCell(r)}</td>
                  </tr>`)
                : h`<tr><td class="c orpt-empty" colspan="9">아직 담긴 항목이 없습니다.</td></tr>`}
            </tbody>
            <tfoot>
              <tr class="total">
                <td class="orpt-sumlabel" colspan="6">총액</td>
                <td class="num" data-orout="sum">${numText(store.orderReportTotal(rep))}</td>
                <td colspan="2"></td>
              </tr>
            </tfoot>
            </table>
          </div>
        </div>
      </div>`;
  }

  S.orderDocMarkup = orderDoc;

  /* 예산안 결재 상태 — 제출물 상태 표기(submissionStatus)와 같은 말을 쓴다. */
  const orderStatusOf = (rep) => store.submissionStatus("order", store.orderStatus(rep));
  const orderBadge = (rep) => {
    const [label, , tone] = orderStatusOf(rep);
    return h`<span class="badge ${tone}">${label}</span>`;
  };
  S.orderBadge = orderBadge;

  function orderEditor(rep, editable) {
    const rows = rep.rows || [];
    const ro = editable ? "" : " disabled";
    return h`
      <section class="card card-pad orpt-editor srep-editor">
        <div class="sec-head">
          <div><h2 style="font-size:14px">보고서 작성</h2><div class="sec-sub">적는 대로 문서에 바로 반영됩니다.</div></div>
          <span class="badge badge-neutral">항목 ${rows.length}</span>
        </div>
        <div class="field">
          <label class="label" for="orEvent">행사명</label>
          <input class="input" id="orEvent" data-or="event" value="${rep.eventName}" placeholder="예: 2026 동아리제"${editable ? "" : " disabled"}>
          <div class="helper">제목은 “행사명 물품 주문 보고서”로 만들어집니다.</div>
        </div>

        <div class="orpt-rows">
          ${rows.map((r, i) => h`
            <article class="orpt-row" data-row="${r.id}">
              <div class="orpt-row-head">
                <span class="orpt-no">${i + 1}</span>
                <span class="orpt-row-total" data-orout="${r.id}|sum">${numText(store.orderRowTotal(r))}원</span>
                <button class="btn-icon del" type="button" data-action="order-del-row" data-arg="${rep.id}|${r.id}" title="이 항목 삭제" aria-label="이 항목 삭제"${editable ? "" : " disabled"}>${icon("trash")}</button>
              </div>
              <div class="orpt-grid2">
                <div class="field" style="grid-column:1/-1">
                  <label class="label" for="orName-${r.id}">내용</label>
                  <input class="input" id="orName-${r.id}" data-or="${r.id}|name" value="${r.name}" placeholder="상품 이름"${ro}>
                </div>
                <div class="field" style="grid-column:1/-1">
                  <label class="label" for="orOpt-${r.id}">옵션</label>
                  <input class="input" id="orOpt-${r.id}" data-or="${r.id}|option" value="${r.option}" placeholder="색상 · 사이즈 · 구성"${ro}>
                </div>
              </div>
              <div class="orpt-grid4">
                <div class="field">
                  <label class="label" for="orQty-${r.id}">수량</label>
                  <input class="input" id="orQty-${r.id}" inputmode="numeric" data-or="${r.id}|qty" value="${plainNum(r.qty)}"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orUnit-${r.id}">단가(원)</label>
                  <input class="input" id="orUnit-${r.id}" inputmode="numeric" data-or="${r.id}|unit" value="${plainNum(r.unit)}"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orShip-${r.id}">배송비</label>
                  <input class="input" id="orShip-${r.id}" inputmode="numeric" data-or="${r.id}|ship" value="${plainNum(r.ship)}"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orTotal-${r.id}">합계금액</label>
                  <div class="orpt-total-input">
                    <input class="input" id="orTotal-${r.id}" inputmode="numeric" data-or="${r.id}|total" value="${plainNum(store.orderRowTotal(r))}"${ro}>
                    <button class="btn-icon orpt-reset ${r.total == null ? "is-off" : ""}" type="button" data-orreset="${r.id}" data-action="order-total-reset" data-arg="${rep.id}|${r.id}" title="수량 × 단가 + 배송비로 자동 계산" aria-label="자동 계산으로"${editable ? "" : " disabled"}>${icon("refresh")}</button>
                  </div>
                  <span class="orpt-flag ${r.total == null ? "" : "is-manual"}" data-orflag="${r.id}">${r.total == null ? "자동" : "직접 입력"}</span>
                </div>
              </div>
              <div class="orpt-grid2">
                <div class="field">
                  <label class="label" for="orSite-${r.id}">구매사이트</label>
                  <input class="input" id="orSite-${r.id}" data-or="${r.id}|site" value="${r.site}" placeholder="쿠팡 · 네이버" list="orptSites"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orUrl-${r.id}">링크</label>
                  <input class="input" id="orUrl-${r.id}" data-or="${r.id}|url" value="${r.url}" placeholder="https://" inputmode="url"${ro}>
                </div>
              </div>
            </article>`)}
          ${rows.length ? "" : h`<div class="orpt-rows-empty">항목이 없습니다. 아래에서 첫 항목을 추가해 주세요.</div>`}
        </div>

        <datalist id="orptSites">
          <option value="쿠팡"></option><option value="네이버"></option><option value="11번가"></option>
          <option value="지마켓"></option><option value="문화상품권"></option><option value="오늘의집"></option>
        </datalist>

        <button class="btn btn-secondary btn-block mt-12" type="button" data-action="order-add-row" data-arg="${rep.id}"${editable ? "" : " disabled"}>${icon("plus")} 항목 추가</button>
        <div class="helper mt-8">합계금액은 <b>수량 × 단가 + 배송비</b>로 자동 계산됩니다. 직접 고친 값이 있으면 그 값이 우선합니다.</div>

        <div class="row gap-8 mt-16" style="flex-wrap:wrap">
          <span class="helper">내려받기 · 인쇄 · 제출은 위쪽 문서 막대에서 해요.</span>
        </div>
        ${editable
          ? h`<div class="mt-12"><button class="btn btn-ghost btn-sm text-danger" type="button" data-action="order-del-report" data-arg="${rep.id}">${icon("trash")} 이 보고서 삭제</button></div>`
          : ""}
      </section>`;
  }

  /* ── 예산 합산 · 집행 현황 ───────────────────────────────
     모든 행사 물품 주문 보고서(예산안)를 한 표로 합쳐 총 예산 대비 집행을 본다. */
  const P_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    submitted: ["제출", "badge-info"],
    revision: ["보완 요청", "badge-warn"],
    approved: ["승인", "badge-ok"],
  };

  function summaryRows() {
    return store.orderReports().map((rep) => {
      const pr = rep.proposalId ? store.proposal(rep.proposalId) : null;
      return { rep, sum: store.orderReportTotal(rep), items: (rep.rows || []).length, proposal: pr };
    });
  }

  function summaryCsv(rows, total) {
    const cell = (v) => {
      const t = v == null ? "" : String(v);
      return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const spent = rows.reduce((n, x) => n + x.sum, 0);
    const lines = [`${store.state.budget?.year || new Date().getFullYear()}학년도 학생회 예산 합산`];
    lines.push(["행사 · 보고서", "연결 기획안", "품목 수", "총액(원)"].map(cell).join(","));
    rows.forEach((x) => lines.push([store.orderTitle(x.rep), x.proposal ? x.proposal.title : "미연결", x.items, x.sum].map(cell).join(",")));
    lines.push(["합계", "", rows.reduce((n, x) => n + x.items, 0), spent].map(cell).join(","));
    lines.push(["총 예산", "", "", total].map(cell).join(","));
    lines.push(["남은 잔액", "", "", total - spent].map(cell).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  function summaryView(editable) {
    const total = store.budgetTotal();
    const rows = summaryRows();
    const spent = rows.reduce((n, x) => n + x.sum, 0);
    const left = total - spent;
    const pct = total > 0 ? Math.round((spent / total) * 100) : 0;
    const items = rows.reduce((n, x) => n + x.items, 0);
    const linked = rows.filter((x) => x.proposal).length;
    return h`
      <div class="bud-sum-head">
        <div>
          <span class="badge badge-info">${store.state.budget?.year || new Date().getFullYear()}학년도 학생회 예산</span>
          <div class="bud-sum-sub">물품 주문 보고서 ${rows.length}건 · 품목 ${items}개 · 기획안 연결 ${linked}건</div>
        </div>
        <div class="row gap-6" style="flex-wrap:wrap">
          ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="budget-edit-total">${icon("pen")} 총 예산 수정</button>` : ""}
          <button class="btn btn-secondary btn-sm" data-action="budget-summary-csv">${icon("download")} 합산표 CSV</button>
          <button class="btn btn-secondary btn-sm" data-action="budget-summary-print">${icon("file")} 인쇄 / PDF</button>
          <a class="btn btn-sm" href="#/dept/budget/workspace">${icon("sheet")} 예산안 작성</a>
        </div>
      </div>

      <section class="card card-pad bud-sum-top">
        <div class="bud-sum-stats">
          ${[["총 예산", total, "올해 학생회 예산"],
             ["누적 사용액", spent, `보고서 ${rows.length}건 합계`],
             ["남은 잔액", left, left < 0 ? "예산 초과" : `사용률 ${pct}%`]].map(([label, v, sub], i) => h`
            <div class="bud-sum-stat ${i === 2 && left < 0 ? "is-over" : ""}">
              <span class="l">${label}</span>
              <b>${U.won(v)}<small>원</small></b>
              <span class="s">${sub}</span>
            </div>`)}
        </div>
        <div class="bud-sum-bar-wrap">
          <div class="row gap-8" style="justify-content:space-between">
            <span class="bud-sum-bar-label">집행률</span>
            <span class="bud-sum-bar-pct" style="color:${pct > 100 ? "var(--danger)" : "var(--brand-700)"}">${pct}%</span>
          </div>
          <div class="bud-sum-bar"><span class="${pct > 100 ? "is-over" : ""}" style="width:${U.clamp(pct, 0, 100)}%"></span></div>
          <div class="bud-sum-bar-foot">
            <span>${U.won(spent)}원 사용</span>
            <span>${U.won(Math.max(0, total - spent))}원 남음</span>
          </div>
        </div>
      </section>

      <div class="sec-head mt-20">
        <div><h2>전체 행사 합산표</h2><div class="sec-sub">행사를 누르면 그 예산안으로 바로 이동합니다.</div></div>
        <span class="badge badge-neutral">${rows.length}건</span>
      </div>
      <div class="card table-wrap">
        <table class="table bud-sum-table">
          <thead><tr><th>행사 · 보고서</th><th>연결 기획안</th><th class="num">품목</th><th class="num">총액</th><th>상태</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((x) => {
              const [label, , tone] = orderStatusOf(x.rep);
              return h`
                <tr data-action="budget-open-report" data-arg="${x.rep.id}" style="cursor:pointer">
                  <td class="t-strong">${store.orderTitle(x.rep)}</td>
                  <td>${x.proposal ? x.proposal.title : h`<span class="faint">미연결</span>`}</td>
                  <td class="num">${x.items}</td>
                  <td class="num">${U.won(x.sum)}원</td>
                  <td><span class="badge ${tone}">${label}</span></td>
                </tr>`;
            }) : h`<tr><td colspan="5" style="padding:18px"><span class="faint">아직 작성한 예산안이 없어요.</span></td></tr>`}
          </tbody>
          <tfoot>
            <tr>
              <td class="t-strong">합계</td>
              <td></td>
              <td class="num">${items}</td>
              <td class="num t-strong">${U.won(spent)}원</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>`;
  }

  S.summaryRows = summaryRows;
  S.summaryCsv = summaryCsv;

  /* 예산 합산표 — 앱 화면을 통째로 인쇄하지 않고, 이 표 한 장만 A4 문서로 인쇄한다. */
  function summaryDocMarkup() {
    const total = store.budgetTotal();
    const rows = summaryRows();
    const spent = rows.reduce((n, x) => n + x.sum, 0);
    const items = rows.reduce((n, x) => n + x.items, 0);
    const year = store.state.budget?.year || new Date().getFullYear();
    const pct = total > 0 ? Math.round((spent / total) * 100) : 0;
    return h`
      <div class="bud-doc" id="budgetSummaryDoc">
        <div class="bud-doc-head">
          <div class="bud-doc-school">서울미술고등학교 학생회 · 총무부</div>
          <h1 class="bud-doc-title">${year}학년도 학생회 예산 합산표</h1>
          <div class="bud-doc-sub">물품 주문 보고서 ${rows.length}건 · 품목 ${items}개 · ${U.dateLabel(new Date(), true)} 기준</div>
        </div>
        <table class="bud-doc-sum">
          <thead><tr><th>총 예산</th><th>누적 사용액</th><th>남은 잔액</th><th>집행률</th></tr></thead>
          <tbody><tr>
            <td>${numText(total)}원</td>
            <td>${numText(spent)}원</td>
            <td>${numText(total - spent)}원</td>
            <td>${pct}%</td>
          </tr></tbody>
        </table>
        <table class="bud-doc-table">
          <thead><tr><th class="c" style="width:34px">no.</th><th>행사 · 보고서</th><th>연결 기획안</th><th class="num" style="width:46px">품목</th><th class="num" style="width:96px">총액(원)</th><th class="c" style="width:66px">상태</th></tr></thead>
          <tbody>
            ${rows.length
              ? rows.map((x, i) => {
                  const [label] = orderStatusOf(x.rep);
                  return h`<tr>
                    <td class="c">${i + 1}</td>
                    <td>${store.orderTitle(x.rep)}</td>
                    <td>${x.proposal ? x.proposal.title : "미연결"}</td>
                    <td class="num">${x.items}</td>
                    <td class="num">${numText(x.sum)}</td>
                    <td class="c">${label}</td>
                  </tr>`;
                })
              : h`<tr><td colspan="6" class="c">아직 작성한 예산안이 없습니다.</td></tr>`}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="3" class="c">합계</td>
              <td class="num">${items}</td>
              <td class="num">${numText(spent)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <div class="bud-doc-foot">서울미술고등학교 학생회 총무부</div>
      </div>`;
  }
  S.summaryDocMarkup = summaryDocMarkup;

  /* 집행 내역 — 실제로 남은 두 갈래를 한 목록으로 모은다.
     ① 따로 남긴 지출 기록(budget.expenses) ② 예산안(물품 주문 보고서)에 담긴 품목 */
  function expenseRows() {
    const out = [];
    (store.state.budget?.expenses || []).forEach((e) => {
      const ev = store.budgetEvent(e.eventId);
      out.push({
        date: e.date || "",
        event: ev?.name || "행사 미지정",
        label: e.label || "-",
        kind: e.receipt === false ? "지출 · 영수증 없음" : "지출 기록",
        by: store.user(e.byId)?.name || "-",
        amount: Number(e.amount) || 0,
      });
    });
    store.orderReports().forEach((rep) => {
      const stLabel = store.submissionStatus("order", store.orderStatus(rep))[0];
      const date = rep.submittedAt || rep.updatedAt || rep.createdAt || "";
      (rep.rows || []).forEach((r) => {
        out.push({
          date,
          event: store.orderTitle(rep),
          label: [r.name, r.option].filter(Boolean).join(" · ") || "-",
          kind: `예산안 · ${stLabel}`,
          by: store.user(rep.ownerId)?.name || "총무부",
          amount: store.orderRowTotal(r),
        });
      });
    });
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  S.budgetExpenseRows = expenseRows;

  /* 집행 내역 CSV — 엑셀에서 바로 열리도록 UTF-8 BOM · 쉼표 구분 · 숫자는 서식 없이. */
  function expenseCsv(rows) {
    const list = rows || expenseRows();
    const cell = (v) => {
      const t = v == null ? "" : String(v);
      return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const year = store.state.budget?.year || new Date().getFullYear();
    const lines = [`${year}학년도 학생회 집행 내역`];
    lines.push(["날짜", "행사", "내용", "구분", "담당", "금액(원)"].map(cell).join(","));
    list.forEach((r) => lines.push([r.date ? U.ymd(r.date) : "", r.event, r.label, r.kind, r.by, r.amount].map(cell).join(",")));
    lines.push(["합계", "", "", "", "", list.reduce((n, r) => n + r.amount, 0)].map(cell).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }
  S.budgetExpenseCsv = expenseCsv;

  /* 행사 목록이 아직 없는(빈 DB) 상태에서도 화면이 열리도록 항상 배열로 다룬다. */
  const eventsOf = () => (Array.isArray(store.state.budget?.events) ? store.state.budget.events : []);

  /* 예산 행사가 하나도 없을 때 — 예산안 작성으로 이어지는 빈 상태 안내 */
  function noEventCard(editable) {
    return h`<div class="card card-pad">${UI.empty(
      "wallet",
      "아직 예산 행사가 없어요",
      "물품 주문 보고서를 만들면 행사별 예산과 집행 내역이 여기에 함께 정리됩니다.",
      `<a class="btn btn-secondary" href="#/dept/budget/workspace">${icon("sheet")} 예산안 작성으로</a>`
    )}</div>`;
  }

  /* 결재 단계 — 작성 → 제출 → 검토 → 승인 */
  const ORDER_STEP = { draft: 0, submitted: 1, revision: 2, approved: 3 };
  const orderStep = (rep) => ORDER_STEP[store.orderStatus(rep)] ?? 0;

  /* 목록 · 상태 — 총무부 도구 “물품 주문 보고서 · 예산 작성”의 첫 화면.
     기획부 기획안과 같은 틀(dept.js 의 deptDocHead · deptDocRow)을 쓴다.
     한 줄을 누르면 그 보고서의 편집기(왼쪽) · 미리보기(오른쪽)가 열린다. */
  function orderList(editable) {
    const reps = store.orderReports();
    const total = reps.reduce((n, r) => n + store.orderReportTotal(r), 0);
    const n = (st2) => reps.filter((r) => store.orderStatus(r) === st2).length;
    /* 배지와 같은 낱말로 센다 */
    const label = (st2) => store.submissionStatus("order", st2)[0];
    return h`
      ${S.deptDocHead({
        badge: "물품 주문 보고서",
        title: "예산안 작성 · 결재",
        meta: `전체 ${reps.length}건 · ${label("draft")} ${n("draft")} · ${label("submitted")} ${n("submitted")} · ${label("approved")} ${n("approved")} · 합계 ${U.won(total)}원`,
        action: "order-add-report",
        actionLabel: "새 예산안",
        editable,
      })}
      <div class="card plan-list">
        ${reps.length
          ? reps.map((r) => {
              const st = store.orderStatus(r);
              const items = (r.rows || []).length;
              return S.deptDocRow({
                href: `#/dept/budget/${r.id}`,
                title: store.orderTitle(r),
                sub: [
                  items ? `품목 ${items}개` : "품목 없음",
                  `총액 ${U.won(store.orderReportTotal(r))}원`,
                  r.updatedAt ? `${U.relative(r.updatedAt)} 수정` : "",
                ].filter(Boolean).join(" · "),
                badge: orderBadge(r),
                step: orderStep(r),
                openLabel: st === "approved" ? "보기" : items ? "이어 쓰기" : "작성하기",
                submit: editable && (st === "draft" || st === "revision") ? { action: "order-submit", arg: r.id, label: st === "revision" ? "다시 제출" : "제출" } : null,
              });
            })
          : UI.empty("sheet", "아직 예산안이 없어요", "“새 예산안”으로 첫 물품 주문 보고서를 만들어 보세요.")}
      </div>
      <div class="plan-quiet">
        <a href="#/dept/budget/workspace">예산안 작성</a><span class="dot-sep">·</span>
        <a href="#/dept/budget/summary">예산 합산 · 집행 현황</a>
      </div>`;
  }

  S.deptViews.budget = {
    render(tab, dept, { editable }) {
      const b = store.state.budget || (store.state.budget = {});
      const events = eventsOf();

      if (tab === "summary") return summaryView(editable);

      const selectedId = S.ui.budgetEventId || (events[0] && events[0].id) || null;
      const selected = (selectedId && store.budgetEvent(selectedId)) || events[0] || null;

      /* 목록 · 상태 — 예산안 목록(총무부 도구의 첫 번째 버튼) */
      if (tab === "workspace" || tab === "orders") return orderList(editable);

      /* 예산안 한 건 — 왼쪽 편집기 / 오른쪽 미리보기 */
      if (/^or/.test(tab)) {
        const selected = store.orderReport(tab);
        if (!selected) {
          return h`<div class="card card-pad">${UI.empty("sheet", "예산안을 찾을 수 없어요", "목록에서 다시 골라 주세요.", `<a class="btn btn-secondary" href="#/dept/budget/workspace">예산안 목록</a>`)}</div>`;
        }
        S.ui.orderReportId = selected.id;
        const proposals = store.state.planning.proposals;
        const sum = store.orderReportTotal(selected);
        const linked = selected.proposalId ? store.proposal(selected.proposalId) : null;
        const linkedBudget = linked?.linked?.budgetEventId
          ? store.budgetEvent(linked.linked.budgetEventId)
          : (events.find((e) => e.name === selected.eventName) || null);
        const pStatus = {
          draft: ["작성 중", "badge-neutral"],
          submitted: ["제출", "badge-info"],
          revision: ["보완 요청", "badge-warn"],
          approved: ["승인", "badge-ok"],
        };
        const reviewNotes = store.submissionNotes("order", selected.id);
        const st = store.orderStatus(selected);
        const canEdit = editable && st !== "approved";
        const stHint = {
          draft: "작성한 예산안을 선생님 결재함으로 보낼 수 있어요.",
          submitted: "선생님 검토를 기다리고 있어요. 승인 전까지는 고칠 수 있습니다.",
          revision: "수정 요청을 받았어요. 고친 뒤 다시 제출해 주세요.",
          approved: "승인된 예산안은 읽기 전용으로 보관됩니다.",
        }[st] || "";
        return h`
          <div class="bud-link">
            <div class="bud-link-main">
              <span class="bud-link-label">${icon("pen")} 연결 기획안</span>
              <select class="select" id="orProposal" ${canEdit ? "" : "disabled"} aria-label="이 보고서에 연결할 기획안">
                <option value="">— 연결 안 함 —</option>
                ${proposals.map((pr) => h`<option value="${pr.id}" ${selected.proposalId === pr.id ? "selected" : ""}>${pr.title} · ${(pStatus[pr.status] || [pr.status])[0]}</option>`)}
              </select>
            </div>
            ${linked ? h`
              <div class="bud-link-info" data-dept="${linked.deptId || ""}">
                <a class="bud-link-title" href="#/dept/planning/${linked.id}">${linked.title}</a>
                <span class="badge ${(pStatus[linked.status] || ["", "badge-neutral"])[1]}">${(pStatus[linked.status] || [linked.status])[0]}</span>
                <span class="bud-link-meta">${store.dept(linked.deptId)?.name || "기획부"} · ${U.dateLabel(linked.eventDate)} ${U.dday(linked.eventDate)}</span>
                <a class="sec-link" href="#/dept/planning/${linked.id}">기획안 보기 ${icon("chevronRight")}</a>
              </div>` : h`<p class="bud-link-empty">${icon("info")} 기획안을 연결하면 이 보고서가 그 기획안의 예산과 함께 묶여 보입니다.</p>`}
          </div>

          <div class="row gap-8 mb-12 pform-topbar" style="flex-wrap:wrap">
            <a class="sec-link" href="#/dept/budget/workspace">${icon("arrowLeft")} 예산안 목록</a>
            <span class="grow"></span>
            <span class="faint" style="font-size:11px">항목 ${selected.rows.length}개 · 총액 ${numText(sum)}원</span>
          </div>

          ${UI.docBar({
            badge: orderBadge(selected),
            hint: stHint ? h`<span class="doc-bar-hint">${icon(st === "approved" ? "lock" : "info")}<span>${stHint}</span></span>` : "",
            actions: h`
              <button class="btn btn-secondary btn-sm" data-action="order-csv" data-arg="${selected.id}">${icon("download")} 엑셀 (CSV)</button>
              <button class="btn btn-secondary btn-sm" data-action="order-print" data-arg="${selected.id}">${icon("file")} 인쇄 / PDF</button>
              ${canEdit && (st === "draft" || st === "revision")
                ? h`<button class="btn btn-sm" data-action="order-submit" data-arg="${selected.id}">${icon("send")} ${st === "revision" ? "다시 제출" : "선생님께 제출"}</button>`
                : ""}`,
          })}

          ${reviewNotes.length ? h`
            <section class="card card-pad mt-16">
              <div class="sec-head">
                <div><h2 style="font-size:13px">검토 의견</h2><div class="sec-sub">선생님·회장단이 이 예산안에 남긴 의견입니다.</div></div>
                <span class="badge badge-neutral">${reviewNotes.length}</span>
              </div>
              <div class="stack-12">
                ${reviewNotes.map((n) => h`
                  <div class="fb-mini">
                    <div class="row gap-6" style="flex-wrap:wrap"><b>${store.user(n.byId)?.name || "회장단"}</b><span class="faint">${n.at ? U.relative(n.at) : ""}</span></div>
                    <p>${n.text}</p>
                  </div>`)}
              </div>
            </section>` : ""}

          <div class="srep-layout">
            ${orderEditor(selected, canEdit)}
            <div class="srep-preview orpt-preview">
              ${orderDoc(selected)}
              <p class="orpt-scroll-hint">표는 손가락으로 옆으로 밀어서 볼 수 있어요.</p>
              <p class="pform-hint">${icon("info")}실제 엑셀 서식과 같은 A4 한 장입니다. “인쇄 / PDF 저장”을 누르면 이 문서만 인쇄되고, CSV는 엑셀에서 그대로 열립니다.</p>
            </div>
          </div>

          <section class="card card-pad mt-16 bud-summary">
            <div class="sec-head">
              <div><h2>예산</h2><div class="sec-sub">${linkedBudget ? linkedBudget.name + " 예산에 이 보고서를 묶어 봅니다." : "연결된 행사 예산이 없어 전체 예산 현황을 보여 드려요."}</div></div>
              <a class="sec-link" href="#/dept/budget/summary">예산 합산 보기 ${icon("chevronRight")}</a>
            </div>
            ${linkedBudget ? (() => {
              const t = totals(linkedBudget);
              return h`
                <div class="bud-stats">
                  <div class="bud-stat"><span class="l">배정</span><b>${U.won(linkedBudget.allocated)}<small>원</small></b></div>
                  <div class="bud-stat"><span class="l">집행</span><b>${U.won(t.spent)}<small>원</small></b></div>
                  <div class="bud-stat"><span class="l">남은 금액</span><b class="${t.left < 0 ? "is-over" : ""}">${U.won(t.left)}<small>원</small></b></div>
                  <div class="bud-stat"><span class="l">이 보고서 총액</span><b>${U.won(sum)}<small>원</small></b></div>
                </div>
                <div class="mt-12">${UI.bar(U.pct(t.spent, linkedBudget.allocated), t.over ? "bar-danger" : "")}</div>
                <div class="helper mt-8">집행 ${U.pct(t.spent, linkedBudget.allocated)}% · 이 보고서 총액은 배정의 ${U.pct(sum, linkedBudget.allocated)}%</div>`; })()
              : (events.length ? h`<div class="bud-mini-list">${events.map((e) => { const t = totals(e); return h`
                  <div class="bud-mini-row">
                    <span class="n">${e.name}</span>
                    <span class="faint">${U.dateLabel(e.date)}</span>
                    <span class="v">${U.won(t.spent)} / ${U.won(e.allocated)}원</span>
                    <span class="w">${UI.bar(U.pct(t.spent, e.allocated), t.over ? "bar-danger" : "")}</span>
                  </div>`; })}</div>`
                : h`<p class="bud-link-empty">${icon("info")} 아직 배정된 행사 예산이 없어요. 행사를 추가하면 이 보고서를 행사 예산과 묶어 볼 수 있습니다. <a class="sec-link" href="#/dept/budget/workspace">예산안 작성</a></p>`)}
          </section>`;
      }

      if (tab === "expenses") {
        const rows = expenseRows();
        const sum = rows.reduce((n, r) => n + r.amount, 0);
        return h`
          <div class="bud-sum-head">
            <div>
              <span class="badge badge-info">집행 내역</span>
              <div class="bud-sum-sub">예산안에 담긴 품목 ${rows.length}건 · 합계 ${U.won(sum)}원</div>
            </div>
            <div class="row gap-6" style="flex-wrap:wrap">
              <button class="btn btn-secondary btn-sm" data-action="budget-export" ${rows.length ? "" : "disabled"}>${icon("download")} 내보내기</button>
              <a class="btn btn-sm" href="#/dept/budget/summary">${icon("chart")} 예산 합산</a>
            </div>
          </div>
          <div class="card exp-card">
            ${rows.length
              ? rows.map((r) => h`
                <div class="list-row exp-row">
                  <div class="main">
                    <div class="title">${r.event}</div>
                    <div class="sub">${r.label}</div>
                  </div>
                  <div class="exp-end">
                    <b class="exp-amt">${UI.money(r.amount)}</b>
                    <span class="faint">${U.dateLabel(r.date)} · ${r.kind}</span>
                  </div>
                </div>`)
              : h`<div class="card-pad" style="padding:18px"><span class="faint">아직 남긴 집행 기록이 없어요. 예산안에 품목을 담으면 날짜·행사·금액별로 여기에 모입니다.</span></div>`}
            ${rows.length ? h`<div class="exp-foot"><span>합계</span><b>${UI.money(sum)}</b></div>` : ""}
          </div>
          <div class="callout mt-16">${icon("info")}<div>예산안(물품 주문 보고서)의 품목과 따로 남긴 지출 기록을 날짜순으로 모은 목록입니다. 인쇄가 필요하면 <a class="sec-link" href="#/dept/budget/summary">예산 합산</a>에서 인쇄 / PDF를 쓰세요.</div></div>
        `;
      }

      if (tab === "event") {
        if (!selected) return h`${noEventCard(editable)}`;
        const t = totals(selected);
        const items = selected.items || [];
        return h`
          <div class="chip-row mt-16">
            ${events.map((e) => h`
              <button class="chip ${e.id === selected.id ? "is-active" : ""}" data-action="budget-select" data-arg="${e.id}">
                ${e.name}<span class="count">${U.pct(store.eventSpent(e), e.allocated)}%</span>
              </button>`)}
          </div>

          <div class="split-main mt-16">
            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">${selected.name} 예산안</h2>
                  <div class="section-desc">${U.dateLabel(selected.date)} · 배정 ${U.won(selected.allocated)}원</div>
                </div>
                ${t.over ? h`<span class="badge badge-danger">예산 초과</span>` : h`<span class="badge badge-ok">예산 내</span>`}
              </div>
              <div class="card-body">
                <div class="item-editor">
                  <div class="item-row head">
                    <span>항목</span><span>단가</span><span>수량</span><span class="amt">합계</span><span></span>
                  </div>
                  ${items.map((i) => h`
                    <div class="item-row">
                      <span style="font-size:12.5px">${i.label}</span>
                      <span class="faint" style="font-size:12px">${U.won(i.unit)}원</span>
                      <span class="faint" style="font-size:12px">${i.qty}</span>
                      <span class="amt">${U.won(store.itemAmount(i))}원</span>
                      <span class="row gap-4">
                        <button class="btn-icon" style="width:24px;height:24px" data-action="budget-toggle" data-arg="${selected.id}|${i.id}" title="${i.spent ? "집행 취소" : "집행 완료"}" ${editable ? "" : "disabled"}>
                          ${i.spent ? icon("checkCircle") : icon("check")}
                        </button>
                        <button class="btn-icon del" data-action="budget-del" data-arg="${selected.id}|${i.id}" title="삭제" ${editable ? "" : "disabled"}>${icon("trash")}</button>
                      </span>
                    </div>`)}
                  <div class="item-total">
                    <span>항목 합계 <span class="faint">(집행 ${U.won(t.spent)}원)</span></span>
                    <span class="v">${U.won(t.planned)}원</span>
                  </div>
                </div>

                <div class="add-item mt-16">
                  <div class="kicker">항목 추가</div>
                  <div class="add-item-row">
                    <input class="input" id="biLabel" placeholder="예: 응원 도구" style="flex:1.4">
                    <input class="input" id="biUnit" inputmode="numeric" placeholder="단가" style="width:100px">
                    <input class="input" id="biQty" inputmode="numeric" placeholder="수량" style="width:70px">
                    <button class="btn btn-secondary" data-action="budget-add" data-arg="${selected.id}" ${editable ? "" : "disabled"}>추가</button>
                  </div>
                </div>
              </div>
            </section>

            <div class="stack-16">
              <section class="card card-pad">
                <div class="kicker">예산 요약</div>
                <div class="stack-16 mt-8">
                  ${UI.kv("배정", U.won(selected.allocated) + "원")}
                  ${UI.kv("계획 합계", U.won(t.planned) + "원")}
                  ${UI.kv("집행 완료", U.won(t.spent) + "원")}
                  ${UI.kv("남은 금액", U.won(t.left) + "원")}
                </div>
                <div class="mt-12">${UI.bar(U.pct(t.spent, selected.allocated), "bar-ok")}</div>
                <div class="helper mt-8">집행 ${U.pct(t.spent, selected.allocated)}% · 계획 기준 ${U.pct(t.planned, selected.allocated)}%</div>
              </section>
              <div class="callout ${t.over ? "callout-warn" : ""}">${icon(t.over ? "alert" : "info")}<div>${t.over ? "계획 합계가 배정 예산을 초과했습니다. 항목을 조정하거나 총무부에 증액을 요청하세요." : "집행 체크는 영수증을 받은 뒤 눌러 주세요. 체크한 항목만 집행액에 반영됩니다."}</div></div>
              <section class="card card-pad">
                <div class="kicker">연결</div>
                <div class="row gap-8 mt-8" style="flex-wrap:wrap">
                  <a class="link-chip" href="#/dept/planning">${icon("pen")} 기획서</a>
                  <a class="link-chip" href="#/dept/arts">${icon("palette")} 포스터</a>
                  <a class="link-chip" href="#/archive">${icon("folder")} 영수증</a>
                </div>
              </section>
            </div>
          </div>
        `;
      }

      return h`
        <div class="sec-head">
          <div><h2>행사별 예산</h2><div class="sec-sub">배정 · 집행 · 잔액을 행사 단위로 관리합니다.</div></div>
          <button class="btn btn-secondary btn-sm" data-action="budget-add-event">${icon("plus")} 행사 추가</button>
        </div>
        <div class="card table-wrap">
          <table class="table">
            <thead><tr><th>행사</th><th>날짜</th><th class="num">배정</th><th class="num">집행</th><th class="num">잔액</th><th style="width:160px">진행률</th></tr></thead>
            <tbody>
              ${events.length ? events.map((e) => {
                const t = totals(e);
                return h`
                  <tr data-action="budget-select" data-arg="${e.id}" style="cursor:pointer">
                    <td class="t-strong">${e.name}</td>
                    <td>${U.dateLabel(e.date)}</td>
                    <td class="num">${U.won(e.allocated)}원</td>
                    <td class="num">${U.won(t.spent)}원</td>
                    <td class="num" style="color:${t.left < 0 ? "var(--danger)" : "var(--ink-2)"}">${U.won(t.left)}원</td>
                    <td><div class="row gap-8">${UI.bar(U.pct(t.spent, e.allocated), t.over ? "bar-danger" : "")}<span class="faint" style="font-size:11px;width:32px">${U.pct(t.spent, e.allocated)}%</span></div></td>
                  </tr>`;
              }) : h`<tr><td colspan="6" style="padding:20px">${UI.empty(
                "wallet",
                "아직 행사 예산이 없어요",
                "물품 주문 보고서를 만들면 행사별 배정·집행·잔액이 여기에 표로 정리됩니다.",
                `<a class="btn btn-secondary" href="#/dept/budget/workspace">${icon("sheet")} 예산안 작성으로</a>`
              )}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
    },
  };
})();
;
/* ===== js/views/dept/arts.js ===== */
/* ============================================================
   SGMS v2 — 문예부 (포스터 아트는 SVG로 생성)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function esc(s) {
    return U.esc(s);
  }

  function posterArt(p) {
    const d = new Date(p.date);
    const dateTxt = `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`;
    const words = (p.title || "").split(" ");
    const t1 = esc(words.slice(0, Math.ceil(words.length / 2)).join(" "));
    const t2 = esc(words.slice(Math.ceil(words.length / 2)).join(" "));
    const W = 300, H = 400;

    if (p.variant === 1) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#efece2"/>
          <circle cx="232" cy="106" r="74" fill="#8a3f3b" opacity=".92"/>
          <circle cx="232" cy="106" r="92" fill="none" stroke="#32387a" stroke-width="1"/>
          <path d="M0 320 L300 230" stroke="#32387a" stroke-width="1.2"/>
          <text x="24" y="40" font-size="9" letter-spacing="2.4" fill="#32387a" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
          <text x="24" y="58" font-size="7.5" letter-spacing="2" fill="#595b60" font-family="Pretendard, sans-serif">2026 · STUDENT COUNCIL</text>
          <text x="22" y="176" font-size="46" font-weight="800" fill="#32387a" letter-spacing="-2" font-family="Pretendard, sans-serif">${t1}</text>
          <text x="22" y="222" font-size="46" font-weight="800" fill="#32387a" letter-spacing="-2" font-family="Pretendard, sans-serif">${t2}</text>
          <text x="24" y="262" font-size="11" fill="#8a3f3b" font-weight="700" font-family="Pretendard, sans-serif">12.14 SUN · 09:00</text>
          <text x="24" y="278" font-size="8.5" fill="#595b60" font-family="Pretendard, sans-serif">운동장 · 체육관</text>
          <rect x="24" y="296" width="46" height="1" fill="#32387a"/>
          <text x="24" y="318" font-size="7.5" fill="#595b60" font-family="Pretendard, sans-serif">종목 신청은 12.11까지 · 학생회 체육부</text>
          <text x="24" y="372" font-size="7" letter-spacing="1" fill="#9ea2aa" font-family="Pretendard, sans-serif">서울미술고등학교+</text>
        </svg>`;
    }
    if (p.variant === 2) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#23285c"/>
          <circle cx="150" cy="188" r="118" fill="none" stroke="#c9b98f" stroke-width=".7" opacity=".7"/>
          <circle cx="150" cy="188" r="96" fill="none" stroke="#c9b98f" stroke-width=".5" opacity=".5"/>
          <circle cx="150" cy="188" r="150" fill="none" stroke="#c9b98f" stroke-width=".4" opacity=".3"/>
          <text x="150" y="52" text-anchor="middle" font-size="8" letter-spacing="4" fill="#c9b98f" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
          <text x="150" y="170" text-anchor="middle" font-size="15" letter-spacing="3" fill="#e8e2cf" font-family="Pretendard, sans-serif">2026 WINTER</text>
          <text x="150" y="216" text-anchor="middle" font-size="40" font-weight="700" fill="#ffffff" letter-spacing="-2" font-family="Pretendard, sans-serif">${t1}</text>
          <text x="150" y="258" text-anchor="middle" font-size="40" font-weight="700" fill="#ffffff" letter-spacing="-2" font-family="Pretendard, sans-serif">${t2}</text>
          <text x="150" y="292" text-anchor="middle" font-size="10" letter-spacing="2" fill="#c9b98f" font-family="Pretendard, sans-serif">12.18 FRI · 17:00 · 강당</text>
          <text x="150" y="356" text-anchor="middle" font-size="7" letter-spacing="2.4" fill="#9aa0c4" font-family="Pretendard, sans-serif">MUSIC · LIGHT · TOGETHER</text>
        </svg>`;
    }
    if (p.variant === 3) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#f7f5f2"/>
          <path d="M0 400 A220 220 0 0 1 220 180 L220 400 Z" fill="#6b4c8a" opacity=".14"/>
          <path d="M300 0 A180 180 0 0 0 120 180 L300 180 Z" fill="#6b4c8a" opacity=".22"/>
          <circle cx="70" cy="70" r="34" fill="none" stroke="#6b4c8a" stroke-width="1"/>
          <text x="24" y="34" font-size="8" letter-spacing="2" fill="#6b4c8a" font-family="Pretendard, sans-serif">HUMAN RIGHTS WEEK</text>
          <text x="24" y="120" font-size="38" font-weight="800" fill="#1b1d22" letter-spacing="-1.6" font-family="Pretendard, sans-serif">${t1}</text>
          <text x="24" y="160" font-size="38" font-weight="800" fill="#1b1d22" letter-spacing="-1.6" font-family="Pretendard, sans-serif">${t2}</text>
          <text x="24" y="192" font-size="10" fill="#6b4c8a" font-weight="600" font-family="Pretendard, sans-serif">익명 설문 · 배지 배포 · Ask 전시</text>
          <rect x="24" y="214" width="252" height="1" fill="#d9d2e5"/>
          <text x="24" y="238" font-size="8.5" fill="#595b60" font-family="Pretendard, sans-serif">12.09 — 12.11 · 점심시간 · 중앙 현관</text>
          <text x="24" y="372" font-size="7" letter-spacing="1.6" fill="#9ea2aa" font-family="Pretendard, sans-serif">서울미고 학생회 인권부</text>
        </svg>`;
    }
    if (p.variant === 4) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#efece2"/>
          <rect x="0" y="0" width="300" height="192" fill="#4b6a48"/>
          <text x="24" y="40" font-size="8" letter-spacing="2.4" fill="#eef5ec" font-family="Pretendard, sans-serif">RECRUIT · 2026</text>
          <text x="24" y="112" font-size="54" font-weight="800" fill="#ffffff" letter-spacing="-3" font-family="Pretendard, sans-serif">함께</text>
          <text x="24" y="166" font-size="54" font-weight="800" fill="#ffffff" letter-spacing="-3" font-family="Pretendard, sans-serif">만들어요</text>
          <text x="24" y="232" font-size="16" font-weight="700" fill="#32387a" font-family="Pretendard, sans-serif">학생회 신입 임원 모집</text>
          <text x="24" y="256" font-size="8.5" fill="#595b60" font-family="Pretendard, sans-serif">7개 부서 · 선도 · 인권 · 홍보 · 총무 · 문예 · 기획 · 체육</text>
          <rect x="24" y="278" width="120" height="36" fill="#32387a"/>
          <text x="84" y="301" text-anchor="middle" font-size="9" fill="#fff" font-family="Pretendard, sans-serif">지원하기 →</text>
          <text x="24" y="344" font-size="8" fill="#595b60" font-family="Pretendard, sans-serif">2월 28일까지 · 학생회 인스타그램 링크</text>
          <text x="24" y="372" font-size="7" letter-spacing="1.6" fill="#9ea2aa" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
        </svg>`;
    }
    if (p.variant === 5) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#2f3f3c"/>
          <rect x="24" y="54" width="252" height="196" fill="#efece2"/>
          <rect x="42" y="76" width="100" height="140" fill="#9a5a36" opacity=".85"/>
          <rect x="152" y="76" width="100" height="60" fill="#32387a" opacity=".8"/>
          <rect x="152" y="146" width="100" height="70" fill="#c9b98f"/>
          <text x="24" y="34" font-size="8" letter-spacing="2.4" fill="#c9d6cf" font-family="Pretendard, sans-serif">WINTER READING WEEK</text>
          <text x="24" y="288" font-size="30" font-weight="800" fill="#ffffff" letter-spacing="-1.4" font-family="Pretendard, sans-serif">${t1} ${t2}</text>
          <text x="24" y="316" font-size="8.5" fill="#c9d6cf" font-family="Pretendard, sans-serif">12.01 — 12.05 · 도서관 1층</text>
          <text x="24" y="372" font-size="7" letter-spacing="1.6" fill="#8fa39a" font-family="Pretendard, sans-serif">서울미고 학생회 · 문예부</text>
        </svg>`;
    }
    return h`
      <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
        <rect width="300" height="400" fill="#8a3f3b"/>
        <g opacity=".18" stroke="#efece2" stroke-width="14">
          <path d="M-40 80 L340 0"/><path d="M-40 150 L340 70"/><path d="M-40 220 L340 140"/>
        </g>
        <circle cx="150" cy="196" r="86" fill="#efece2"/>
        <text x="150" y="190" text-anchor="middle" font-size="30" font-weight="800" fill="#8a3f3b" letter-spacing="-1" font-family="Pretendard, sans-serif">${t1}</text>
        <text x="150" y="226" text-anchor="middle" font-size="30" font-weight="800" fill="#8a3f3b" letter-spacing="-1" font-family="Pretendard, sans-serif">${t2}</text>
        <text x="150" y="48" text-anchor="middle" font-size="8" letter-spacing="3" fill="#f0d9d4" font-family="Pretendard, sans-serif">CHEER UP · 2026</text>
        <text x="150" y="330" text-anchor="middle" font-size="9" letter-spacing="1.4" fill="#f6e8e4" font-family="Pretendard, sans-serif">12.14 · 운동장 · 응원전</text>
        <text x="150" y="372" text-anchor="middle" font-size="7" letter-spacing="1.6" fill="#e3c1ba" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
      </svg>`;
  }

  const P_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    pending: ["선생님 승인 대기", "badge-info"],
    approved: ["승인", "badge-ok"],
    final: ["승인", "badge-ok"],
    rejected: ["반려", "badge-danger"],
  };
  const statusOf = (p) => P_STATUS[p.status] || ["작성 중", "badge-neutral"];

  function posterThumb(p) {
    if (p.image) return h`<img class="ps-thumb-img" src="${p.image}" alt="${p.title} 포스터 이미지">`;
    return h`<div class="ps-thumb-art">${posterArt(p)}</div>`;
  }

  function posterCard(p, editable) {
    const [label, cls] = statusOf(p);
    const author = store.user(p.designerId);
    const canReview = store.canReviewPoster() && p.status === "pending";
    const reviewNote = ((store.state.reviewNotes || {})[`poster:${p.id}`] || []).slice(-1)[0];
    return h`
      <article class="ps-card ${p.status === "pending" ? "is-pending" : ""}">
        <div class="ps-thumb">${posterThumb(p)}</div>
        <div class="ps-body">
          <div class="ps-top">
            <div class="ps-title">${p.title || "이름 없는 포스터"}</div>
            <span class="badge ${cls}">${label}</span>
          </div>
          <div class="ps-meta">
            <span>${p.event || "행사 미지정"}</span>
            ${author ? h`<span class="dot-sep">·</span><span>${author.name}</span>` : ""}
            <span class="dot-sep">·</span><span>${U.relative(p.requestedAt || p.createdAt || p.date)} 요청</span>
          </div>
          ${p.note ? h`<p class="ps-note">${p.note}</p>` : ""}
          ${p.status === "rejected" && p.reviewNote ? h`<p class="ps-review is-rejected">${icon("alert")} ${p.reviewNote}</p>` : ""}
          ${p.status === "approved" && p.reviewNote ? h`<p class="ps-review">${icon("checkCircle")} ${p.reviewNote}</p>` : ""}
          ${reviewNote ? h`<p class="ps-review">${icon("chat")} ${store.user(reviewNote.byId)?.name || "회장단"} · ${reviewNote.text}</p>` : ""}
          <div class="ps-actions">
            <button class="btn btn-secondary btn-sm" data-action="poster-download" data-arg="${p.id}">${icon("download")} 내려받기</button>
            ${p.status === "draft" && editable ? h`<button class="btn btn-sm" data-action="poster-submit" data-arg="${p.id}">${icon("send")} 승인 요청</button>` : ""}
            ${(p.status === "approved" || p.status === "final") && (store.isCouncilMember() || store.isTeacher())
              ? h`<button class="btn btn-sm" data-action="poster-to-notice" data-arg="${p.id}">${icon("megaphone")} 공지로 올리기</button>` : ""}
            ${canReview ? h`
              <button class="btn btn-sm" data-action="poster-review" data-arg="${p.id}|ok">${icon("check")} 승인</button>
              <button class="btn btn-secondary btn-sm" data-action="poster-review" data-arg="${p.id}|no">반려</button>` : ""}
            ${editable && p.status !== "pending" ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="poster-del" data-arg="${p.id}">삭제</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  function postersView(editable) {
    const st = store.state.arts;
    const posters = st.posters;
    const pending = store.pendingPosters();
    const draft = S.ui.posterDraft || null;
    return h`
      <div class="ps-grid">
        <section class="card card-pad ps-upload">
          <div class="sec-head">
            <div><h2>포스터 올리기</h2><div class="sec-sub">이미지를 올리고 승인을 요청하면 선생님 승인함으로 갑니다.</div></div>
            ${store.canReviewPoster() ? h`<span class="badge ${pending.length ? "badge-info" : "badge-neutral"}">선생님 승인 대기 ${pending.length}건</span>` : ""}
          </div>
          <label class="ps-drop" for="psFile">
            ${draft ? h`<img src="${draft.dataUrl}" alt="올린 포스터 미리보기">` : h`
              <span class="ps-drop-ic">${icon("palette")}</span>
              <span class="ps-drop-t">포스터 이미지를 눌러서 선택</span>
              <span class="ps-drop-s">PNG · JPG · 10MB 이하 · 자동으로 압축해요</span>`}
            <input type="file" id="psFile" accept="image/*" class="ps-file" ${editable ? "" : "disabled"}>
          </label>
          ${draft ? h`<div class="row gap-8 mt-8"><span class="faint" style="font-size:11px">${draft.name || "이미지"} · ${U.bytesLabel(draft.bytes)}</span><span class="grow"></span><button class="btn btn-ghost btn-sm" data-action="poster-clear">다시 고르기</button></div>` : ""}
          <div class="field mt-12">
            <label class="label" for="psTitle">포스터 제목</label>
            <input class="input" id="psTitle" placeholder="예: 체육제 플러스 포스터" ${editable ? "" : "disabled"}>
          </div>
          <div class="field">
            <label class="label" for="psEvent">행사</label>
            <input class="input" id="psEvent" placeholder="예: 체육제 플러스" ${editable ? "" : "disabled"}>
          </div>
          <div class="field">
            <label class="label" for="psNote">요청 메모</label>
            <textarea class="textarea" id="psNote" style="min-height:62px" placeholder="확인해 주세요 할 부분 (선택)" ${editable ? "" : "disabled"}></textarea>
          </div>
          <button class="btn btn-block mt-8" data-action="poster-create" ${editable ? "" : "disabled"}>${icon("send")} 승인 요청</button>
          <p class="helper mt-8">이미지 없이 만들면 기본 시안으로 등록됩니다.</p>
        </section>

        <div class="ps-list">
          <div class="sec-head">
            <div><h2>포스터 · 승인 현황</h2><div class="sec-sub">${posters.length}장 · 승인 ${posters.filter((p) => p.status === "approved" || p.status === "final").length}장</div></div>
          </div>
          ${posters.length ? posters.map((p) => posterCard(p, editable)) : h`<div class="card card-pad">${UI.empty("palette", "아직 포스터가 없어요", "왼쪽에서 첫 포스터를 올려 보세요.")}</div>`}
        </div>
      </div>`;
  }

  function minutesView(editable) {
    const list = store.artsMinutes().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return h`
      <div class="sec-head">
        <div><h2>학생회 회의록</h2><div class="sec-sub">날짜·참석자·안건·결정 사항·다음 할 일을 남깁니다.</div></div>
        <button class="btn btn-sm" data-action="minute-new" ${editable ? "" : "disabled"}>${icon("plus")} 회의록 작성</button>
      </div>
      <div class="mn-list">
        ${list.length ? list.map((m) => h`
          <article class="card mn-card">
            <div class="mn-head">
              <div class="mn-date">
                <b>${new Date(m.date + "T00:00:00").getDate()}</b>
                <span>${new Date(m.date + "T00:00:00").getMonth() + 1}월</span>
              </div>
              <div class="mn-title">
                <div class="mn-agenda">${m.agenda || "안건 없음"}</div>
                <div class="mn-meta">${m.attendees ? "참석 " + m.attendees : "참석자 미기록"}${m.authorId ? " · 작성 " + (store.user(m.authorId)?.name || "") : ""}</div>
              </div>
              ${editable ? h`<div class="mn-actions">
                <button class="btn btn-secondary btn-sm" data-action="minute-edit" data-arg="${m.id}">수정</button>
                <button class="btn btn-ghost btn-sm text-danger" data-action="minute-del" data-arg="${m.id}">삭제</button>
              </div>` : ""}
            </div>
            <div class="mn-grid">
              <div><div class="kicker">결정 사항</div><p>${m.decisions || "—"}</p></div>
              <div><div class="kicker">다음 할 일</div><p>${m.nextSteps || "—"}</p></div>
            </div>
          </article>`) : h`<div class="card card-pad">${UI.empty("file", "아직 회의록이 없어요", "첫 학생회 회의록을 남겨 보세요.", editable ? `<button class="btn" data-action="minute-new">회의록 작성</button>` : "")}</div>`}
      </div>`;
  }

  S.posterArt = posterArt;

  /* 포스터 내려받기 — 업로드한 사진은 원본 그대로, 기본 시안은 SVG 파일로. */
  S.downloadPoster = function (p) {
    if (!p) return;
    const name = String(p.title || "poster").replace(/[\\/:*?"<>|]/g, "-").trim() || "poster";
    const file = (ext) => `${name}.${ext}`;
    if (p.image) {
      const m = /^data:image\/([a-zA-Z0-9.+-]+)[;,]/.exec(p.image);
      const kind = m ? m[1].toLowerCase() : "";
      const ext = kind === "jpeg" || kind === "jpg" ? "jpg" : kind === "svg+xml" ? "svg" : kind || "png";
      const a = document.createElement("a");
      a.href = p.image;
      a.download = file(ext);
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 500);
      return;
    }
    const svg = String(posterArt(p)).trim();
    S.downloadFile(file("svg"), svg.startsWith("<svg") ? svg : `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`, "image/svg+xml;charset=utf-8");
  };

  S.deptViews.arts = {
    render(tab, dept, { editable }) {
      if (tab === "minutes") return minutesView(editable);
      return postersView(editable);
    },
  };

  S.views.posterModal = function (id) {
    const p = store.poster(id);
    if (!p) return;
    const [statusLabel] = statusOf(p);
    UI.modal({
      title: p.title || "포스터",
      desc: [p.event || "행사 미지정", p.size || "업로드 이미지", statusLabel].filter(Boolean).join(" · "),
      size: "modal-lg",
      body: h`
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start">
          <div class="poster" style="pointer-events:none;overflow:hidden;border-radius:10px">
            ${p.image ? h`<img src="${p.image}" alt="${p.title || "포스터"} 이미지" style="width:100%;display:block">` : posterArt(p)}
          </div>
          <div>
            ${UI.kv("행사", p.event || "행사 미지정")}
            ${UI.kv("규격", p.size || "업로드 이미지")}
            ${UI.kv("게시일", p.date ? U.dateLabel(p.date, true) : "날짜 미정")}
            ${UI.kv("디자이너", store.user(p.designerId)?.name || "—")}
            ${UI.kv("상태", statusLabel)}
            <div class="callout mt-12">${icon("info")}<div>최종본은 홍보부 게시 요청과 연결되어 있습니다.</div></div>
          </div>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button><button class="btn" data-action="poster-download" data-arg="${id}">${icon("download")} 내려받기</button>`,
    });
  };
})();

/* ── 회의록 작성·수정 창 ───────────────────────────────── */
(function () {
  const S = window.SGMS;
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;

  S.views.minuteModal = function (id, kind) {
    const k = kind === "exec" ? "exec" : "arts";
    const m = id ? store.minutesOf(k).find((x) => x.id === id) : null;
    const label = k === "exec" ? "회장단 회의록" : "회의록";
    UI.modal({
      title: m ? `${label} 수정` : `${label} 작성`,
      desc: "회의에서 정한 것을 그대로 남겨 두면 다음 기수에 그대로 인수인계됩니다.",
      size: "modal-lg",
      body: h`
        <div class="field-row">
          <div class="field">
            <label class="label" for="mnDate">회의 날짜</label>
            <input class="input" id="mnDate" type="date" value="${m ? m.date : U.ymd(new Date())}">
          </div>
          <div class="field">
            <label class="label" for="mnAttendees">참석자</label>
            <input class="input" id="mnAttendees" value="${m?.attendees || ""}" placeholder="예: 김선민 · 이지현 · 박나은">
          </div>
        </div>
        <div class="field">
          <label class="label" for="mnAgenda">안건</label>
          <textarea class="textarea" id="mnAgenda" style="min-height:70px" placeholder="예: 체육제 포스터 최종안 확정">${m?.agenda || ""}</textarea>
        </div>
        <div class="field">
          <label class="label" for="mnDecisions">결정 사항</label>
          <textarea class="textarea" id="mnDecisions" style="min-height:90px" placeholder="정한 것만 적어 주세요.">${m?.decisions || ""}</textarea>
        </div>
        <div class="field">
          <label class="label" for="mnNext">다음 할 일</label>
          <textarea class="textarea" id="mnNext" style="min-height:80px" placeholder="누가 · 언제까지 · 무엇을">${m?.nextSteps || ""}</textarea>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="minute-save" data-arg="${k}|${id || ""}">${m ? "저장" : "회의록 남기기"}</button>`,
    });
  };
})();
;
/* ===== js/views/dept/planning.js ===== */
/* ============================================================
   SGMS v2 — 기획부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const STEPS = [
    { id: "draft", label: "작성" },
    { id: "submitted", label: "제출" },
    { id: "review", label: "검토" },
    { id: "approved", label: "승인" },
  ];

  function statusBadge(p) {
    const key = p.status === "approved" ? "approvedDoc" : p.status;
    return UI.badge(key);
  }

  function stepIndex(p) {
    if (p.status === "draft") return 0;
    if (p.status === "submitted") return 1;
    if (p.status === "revision") return 2;
    return 3;
  }

  /* ── 공식 “프로젝트 기획안” 한 장 ─────────────────────
     화면 미리보기 · 인쇄 / PDF · .doc 내려받기가 모두 이 값 하나를 쓴다. */
  const kd = (ymd) => {
    if (!ymd) return "";
    const [y, m, d] = String(ymd).slice(0, 10).split("-");
    return `${y}년 ${m}월 ${d}일`;
  };

  function docFields(p) {
    const owner = store.user(p.ownerId);
    const dept = store.dept(p.deptId) || store.dept("planning");
    /* 문서에 찍히는 부서명은 그 기획안을 실제로 올린 부서 — 푸터도 같은 이름을 쓴다. */
    const deptName = dept?.name || "기획부";
    const start = p.eventDate;
    const end = p.endDate || p.eventDate;
    const content = p.sections.content || [p.sections.overview, p.sections.program].filter(Boolean).join("\n\n");
    return {
      deptName,
      writer: owner?.position || "기획부장",
      teacher: p.teacher || "",
      title: p.title || "",
      period: start ? `${kd(start)}부터 ~ ${kd(end)}까지` : "",
      place: p.place || "",
      purpose: p.sections.purpose || "",
      content,
      effect: p.sections.effect || "",
      requests: p.sections.requests || "",
      written: kd(p.writtenAt ? U.ymd(p.writtenAt) : U.ymd(new Date())),
      foot: `서울미술고등학교 ${deptName}`,
    };
  }
  S.proposalDocFields = docFields;

  /* 화면용 문서 — 표 구조·data-pf-out 은 기존 양식 작성 미리보기와 같다. */
  function docMarkup(f) {
    return h`
      <div class="pform" id="proposalDoc">
        <div class="pform-top">
          <h1 class="pform-title">프로젝트 기획안</h1>
          <table class="pform-meta">
            <tr><th>담당부서</th><td>${f.deptName}</td></tr>
            <tr><th>작성자</th><td>${f.writer}</td></tr>
            <tr><th>담당교사</th><td data-pf-out="teacher">${f.teacher}</td></tr>
          </table>
        </div>
        <table class="pform-table">
          <tbody>
            <tr><th>행사명</th><td data-pf-out="title">${f.title}</td></tr>
            <tr><th>일시</th><td data-pf-out="period" class="pform-period">${f.period}</td></tr>
            <tr><th>장소</th><td data-pf-out="place">${f.place}</td></tr>
            <tr><th>시행목적</th><td data-pf-out="purpose">${f.purpose}</td></tr>
            <tr class="pform-big"><th>일정<br>및<br>내용</th><td data-pf-out="content">${f.content}</td></tr>
            <tr><th>기대효과</th><td data-pf-out="effect">${f.effect}</td></tr>
            <tr><th>제안 및 요<br>구사항</th><td data-pf-out="requests">${f.requests}</td></tr>
            <tr><th>작성일자</th><td data-pf-out="written">${f.written}</td></tr>
          </tbody>
        </table>
        <div class="pform-foot">${f.foot}</div>
      </div>`;
  }
  S.proposalDocMarkup = docMarkup;

  /* .doc 내려받기용 HTML — 워드·한글·브라우저에서 바로 열린다(UTF-8, 표 테두리 포함). */
  function docHtml(f) {
    const esc = (v) => U.esc(v == null ? "" : String(v));
    const nl = (v) => esc(v).replace(/\r?\n/g, "<br>");
    return `<!DOCTYPE html>
<html lang="ko" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${esc(f.title)} 프로젝트 기획안</title>
<meta name="ProgId" content="Word.Document">
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->
<style>
@page WordSection1 { size: 210mm 297mm; margin: 20mm 18mm; }
div.WordSection1 { page: WordSection1; }
body { font-family: "맑은 고딕", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; color: #191c26; font-size: 11pt; line-height: 1.55; }
h1 { font-size: 20pt; letter-spacing: 4px; text-align: center; margin: 0 0 14pt; font-weight: 700; }
table { border-collapse: collapse; width: 100%; }
table.meta { width: 78mm; margin: 0 0 10pt auto; }
table.meta th, table.meta td { border: 1px solid #000; padding: 3pt 5pt; font-size: 9.5pt; }
table.meta th { width: 24mm; background: #f1f3f9; text-align: left; font-weight: 700; }
table.main th, table.main td { border: 1px solid #000; padding: 6pt 7pt; font-size: 10.5pt; vertical-align: top; }
table.main th { width: 31mm; background: #f1f3f9; text-align: left; font-weight: 700; }
table.main td.big { height: 140mm; }
p.foot { margin-top: 14pt; text-align: center; font-size: 10.5pt; letter-spacing: 1px; }
</style>
</head>
<body>
<div class="WordSection1">
  <h1>프로젝트 기획안</h1>
  <table class="meta">
    <tr><th>담당부서</th><td>${esc(f.deptName)}</td></tr>
    <tr><th>작성자</th><td>${esc(f.writer)}</td></tr>
    <tr><th>담당교사</th><td>${esc(f.teacher)}</td></tr>
  </table>
  <table class="main">
    <tr><th>행사명</th><td>${esc(f.title)}</td></tr>
    <tr><th>일시</th><td>${esc(f.period)}</td></tr>
    <tr><th>장소</th><td>${esc(f.place)}</td></tr>
    <tr><th>시행목적</th><td>${nl(f.purpose)}</td></tr>
    <tr><th>일정<br>및<br>내용</th><td class="big">${nl(f.content)}</td></tr>
    <tr><th>기대효과</th><td>${nl(f.effect)}</td></tr>
    <tr><th>제안 및 요구사항</th><td>${nl(f.requests)}</td></tr>
    <tr><th>작성일자</th><td>${esc(f.written)}</td></tr>
  </table>
  <p class="foot">${esc(f.foot)}</p>
</div>
</body>
</html>`;
  }
  S.proposalDocHtml = docHtml;

  /* 문서 내려받기 (.doc) — 파일 이름은 행사명 기준 */
  S.exportProposalDoc = function (p) {
    if (!p) return;
    const f = docFields(p);
    const name = String(f.title || "프로젝트 기획안").replace(/[\\/:*?"<>|]/g, "-").trim() || "프로젝트 기획안";
    S.downloadFile(`${name} 기획안.doc`, "\uFEFF" + docHtml(f), "application/msword;charset=utf-8");
  };

  const STATUS_ORDER = { draft: 0, revision: 1, submitted: 2, approved: 3 };

  /* 기획안 정렬 — 처리할 것이 위로(작성 중 → 보완 → 제출 → 승인), 그 안에서는 최근 수정순. */
  function sortedProposals() {
    return store.state.planning.proposals.slice().sort(
      (a, b) =>
        (STATUS_ORDER[a.status] ?? 4) - (STATUS_ORDER[b.status] ?? 4) ||
        String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
    );
  }

  /* 목록 · 상태 — 기획부 도구 “기획안 목록 · 상태”의 첫 화면.
     진행 상태 요약과 기획안 목록을 한 화면에 두고, 한 줄을 누르면 작성 화면(좌 편집기 · 우 미리보기)이 열린다.
     총무부 예산안 · 체육부 진행 보고서도 같은 틀(dept.js 의 deptDocHead · deptDocRow)을 쓴다. */
  function listView(editable) {
    const proposals = sortedProposals();
    const n = (s2) => proposals.filter((p) => p.status === s2).length;
    /* 배지와 같은 낱말로 센다 — 한 화면에서 상태 이름이 엇갈리지 않게 */
    const st = (s2) => (U.STATUS[s2 === "approved" ? "approvedDoc" : s2] || [s2])[0];
    return h`
      ${S.deptDocHead({
        badge: "프로젝트 기획안",
        title: "행사 기획안 작성 · 결재",
        meta: `전체 ${proposals.length}건 · ${st("draft")} ${n("draft")} · ${st("submitted")} ${n("submitted")} · ${st("approved")} ${n("approved")}`,
        action: "proposal-new",
        actionLabel: "새 기획안 작성",
        editable,
      })}
      <div class="card plan-list">
        ${proposals.length
          ? proposals.map((p) => S.deptDocRow({
              href: `#/dept/planning/${p.id}`,
              title: p.title,
              sub: `${store.dept(p.deptId)?.name || "기획부"} · ${U.dateLabel(p.eventDate)} ${U.dday(p.eventDate)} · ${U.relative(p.updatedAt)} 수정`,
              badge: statusBadge(p),
              step: stepIndex(p),
              openLabel: p.status === "draft" ? "이어 쓰기" : "보기",
              submit: editable && p.status === "draft" ? { action: "proposal-submit", arg: p.id, label: "제출" } : null,
              del: store.canRemoveProposal(p) ? { action: "proposal-del", arg: p.id, label: `${p.title} 삭제` } : null,
            }))
          : UI.empty("doc", "아직 기획안이 없어요", "새 기획안 작성으로 첫 기획서를 써 보세요.")}
      </div>
      <div class="plan-quiet">
        <a href="#/dept/planning/write">새 기획안 작성</a><span class="dot-sep">·</span>
        <a href="#/teacher">선생님 결재함</a>
      </div>`;
  }

  S.deptViews.planning = {

    render(tab, dept, { editable }) {
      const proposals = store.state.planning.proposals;

      /* 편집 / 상세 — 공식 “프로젝트 기획안” 양식 */
      if (tab && /^pl/.test(tab)) {
        const p = store.proposal(tab);
        if (!p) return UI.empty("doc", "기획서를 찾을 수 없어요");
        const owner = store.user(p.ownerId);
        const dept = store.dept(p.deptId) || store.dept("planning");
        const budget = p.linked?.budgetEventId ? store.budgetEvent(p.linked.budgetEventId) : null;
        /* 총무부가 이 기획안에 붙인 예산안(물품 주문 보고서) — 예산안 쪽에서 기획안을 고르면
           기획안 화면에도 “예산 미연결”이 아니라 그 예산안이 보여야 한다. */
        const linkedOrder = (store.orderReports() || []).filter((r) => r.proposalId === p.id).slice(-1)[0] || null;
        const linkedOrderTotal = linkedOrder ? store.orderReportTotal(linkedOrder) : 0;
        const poster = p.linked?.posterId ? store.poster(p.linked.posterId) : null;
        const locked = !editable || p.status === "approved";
        const idx = stepIndex(p);
        const start = p.eventDate;
        const end = p.endDate || p.eventDate;
        const content = p.sections.content || [p.sections.overview, p.sections.program].filter(Boolean).join("\n\n");
        const doc = docMarkup(docFields(p));

        const form = locked ? "" : h`
          <section class="card pform-editor srep-editor">
            <div class="sec-head"><div><h2>양식 작성</h2><div class="sec-sub">적는 대로 오른쪽 문서에 바로 반영됩니다.</div></div></div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="pfTitle">행사명</label>
                <input class="input" id="pfTitle" data-pf="title" value="${p.title}">
              </div>
              <div class="field">
                <label class="label" for="pfPlace">장소</label>
                <input class="input" id="pfPlace" data-pf="place" value="${p.place || ""}">
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="pfStart">일시 · 시작</label>
                <input class="input" id="pfStart" type="date" data-pf="start" value="${start}">
              </div>
              <div class="field">
                <label class="label" for="pfEnd">일시 · 끝</label>
                <input class="input" id="pfEnd" type="date" data-pf="end" value="${end}">
              </div>
            </div>
            <div class="field">
              <label class="label" for="pfTeacher">담당교사</label>
              <input class="input" id="pfTeacher" data-pf="teacher" value="${p.teacher || ""}" placeholder="담당 선생님 성함">
            </div>
            <div class="field">
              <label class="label" for="pfPurpose">시행목적</label>
              <textarea class="textarea" id="pfPurpose" data-pf="purpose" style="min-height:76px">${p.sections.purpose || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfContent">일정 및 내용</label>
              <textarea class="textarea" id="pfContent" data-pf="content" style="min-height:150px" placeholder="시간 순서대로 진행 내용을 적어 주세요.">${content}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfEffect">기대효과</label>
              <textarea class="textarea" id="pfEffect" data-pf="effect" style="min-height:76px">${p.sections.effect || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfRequests">제안 및 요구사항</label>
              <textarea class="textarea" id="pfRequests" data-pf="requests" style="min-height:90px" placeholder="필요한 협조·예산·장소 사용 승인을 적어 주세요.">${p.sections.requests || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfWritten">작성일자</label>
              <input class="input" id="pfWritten" type="date" data-pf="written" value="${p.writtenAt ? U.ymd(p.writtenAt) : U.ymd(new Date())}">
            </div>
            <div class="row gap-8 mt-16" style="flex-wrap:wrap">
              <span class="helper">작성한 내용은 오른쪽 문서에 바로 반영됩니다. 저장·제출은 위쪽 문서 막대에서 해요.</span>
            </div>
          </section>`;

        return h`
          <div class="row gap-8 mb-12 pform-topbar" style="flex-wrap:wrap">
            <a class="sec-link" href="#/dept/planning/list">${icon("arrowLeft")} 기획서 목록</a>
            <span class="grow"></span>
            <span class="faint" style="font-size:11px">${owner?.name || ""}</span>
          </div>

          ${UI.docBar({
            badge: statusBadge(p),
            hint: p.status === "revision" && p.feedback.length
              ? h`<span class="doc-bar-hint">${icon("quote")}<span>${p.feedback[p.feedback.length - 1].text}</span></span>` : "",
            actions: h`
              <button class="btn btn-secondary btn-sm" data-action="proposal-doc" data-arg="${p.id}">${icon("download")} 파일 저장</button>
              <button class="btn btn-secondary btn-sm" data-action="proposal-print" data-arg="${p.id}">${icon("file")} 인쇄 / PDF</button>
              ${!locked && (p.status === "draft" || p.status === "revision")
                ? h`<button class="btn btn-sm" data-action="proposal-submit" data-arg="${p.id}">${icon("send")} 선생님께 제출</button>`
                : ""}
              ${store.canRemoveProposal(p)
                ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="proposal-del" data-arg="${p.id}">${icon("trash")} 삭제</button>`
                : ""}`,
          })}

          <div class="steps mb-16">
            ${STEPS.map((s2, i) => h`
              <div class="step ${i < idx ? "done" : i === idx ? "current" : ""}">
                <div class="step-dot">${i < idx ? icon("check") : i + 1}</div>
                <div class="step-label">${s2.label}</div>
              </div>`)}
          </div>

          ${locked ? h`<div class="readonly-bar">${icon("lock")}<div>${p.status === "approved" ? "승인된 기획서는 읽기 전용입니다. 수정이 필요하면 새 버전을 만들어 주세요." : "이 기획서를 수정할 권한이 없습니다."}</div></div>` : ""}

          <div class="srep-layout ${locked ? "is-locked" : ""}">
            ${form}
            <div class="srep-preview">
              ${doc}
              ${locked ? "" : h`<p class="pform-hint">${icon("info")}인쇄 / PDF 저장을 누르면 이 문서만 A4 한 장으로 인쇄됩니다.</p>`}
            </div>
          </div>

          <div class="grid grid-2 mt-16 pform-extra">
            <section class="card card-pad">
              <div class="sec-head"><h2 style="font-size:13px">연결된 항목</h2><span class="badge badge-neutral">${[budget || linkedOrder, poster, p.linked?.postId].filter(Boolean).length}개</span></div>
              <div class="rail-list mt-8">
                ${budget
                  ? h`<a class="rail-item done" href="#/dept/budget/workspace">${icon("wallet")} ${budget.name} 예산</a>`
                  : linkedOrder
                    ? h`<a class="rail-item done" href="#/dept/budget/${linkedOrder.id}">${icon("wallet")} ${store.orderTitle(linkedOrder)} 예산안 · ${U.won(linkedOrderTotal)}원</a>`
                    : store.canEdit("budget")
                      ? h`<button type="button" class="rail-item rail-btn" data-action="proposal-make-budget" data-arg="${p.id}">${icon("wallet")} 이 기획안으로 예산안 만들기</button>`
                      : h`<div class="rail-item">${icon("wallet")} 예산 미연결</div>`}
                ${poster ? h`<a class="rail-item done" href="#/dept/arts/posters">${icon("palette")} ${poster.title}</a>` : h`<div class="rail-item">${icon("palette")} 포스터 미요청</div>`}
                ${p.linked?.postId ? h`<a class="rail-item done" href="#/dept/promo">${icon("megaphone")} 홍보 게시 예약</a>` : h`<div class="rail-item">${icon("megaphone")} 홍보 미연결</div>`}
              </div>
            </section>
            <section class="card card-pad">
              <div class="sec-head"><h2 style="font-size:13px">선생님 피드백</h2></div>
              ${p.feedback.length ? p.feedback.map((f) => h`
                <div class="fb-mini">
                  <div class="row gap-6">${icon("checkCircle")}<b>${store.user(f.byId)?.name || "선생님"}</b><span class="faint">${U.relative(f.at)}</span></div>
                  <p>${f.text}</p>
                </div>`) : h`<p class="faint" style="font-size:11.5px">아직 피드백이 없습니다.</p>`}
            </section>
          </div>
        `;
      }

      if (tab === "write") {
        const drafts = proposals.filter((p) => p.status === "draft");
        return h`
          <div class="split-even">
            <section class="card card-pad">
              <div class="kicker">새 기획안</div>
              <h2 class="section-title mt-4">어떤 행사를 기획하나요?</h2>
              <p class="section-sub">공식 “프로젝트 기획안” 양식으로 씁니다. 적는 대로 오른쪽 문서 모양이 완성됩니다.</p>
              <div class="tpl-grid mt-12">
                ${[
                  ["sports", "체육 행사", "개회식 → 종목별 경기 → 시상"],
                  ["concert", "공연 · 음악회", "오프닝 → 공연 → 마무리 영상"],
                  ["campaign", "캠페인", "설문 → 배포 → 전시"],
                  ["welcome", "환영회", "학교 소개 → 부서 부스 → 마무리"],
                ].map(([key, label, flow]) => h`
                  <button class="tpl-card" data-action="proposal-new" data-arg="${key}" ${editable ? "" : "disabled"}>
                    <span class="tpl-ic">${icon("doc")}</span>
                    <span class="tpl-t">${label}</span>
                    <span class="tpl-s">${flow}</span>
                  </button>`)}
              </div>
              <button class="btn btn-block mt-12" data-action="proposal-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 기획서 작성</button>
              <div class="callout mt-12">${icon("info")}<div>제출하면 선생님 결재함에 올라가고, “기획안 목록 · 상태”에서 진행 단계를 함께 볼 수 있어요.</div></div>
            </section>
            <section class="card card-pad">
              <div class="sec-head"><h2>작성 중인 기획안</h2><span class="badge badge-neutral">${drafts.length}건</span></div>
              <div class="stack-16 mt-8">
                ${drafts.length ? drafts.map((p) => h`
                  <a class="draft-row" href="#/dept/planning/${p.id}">
                    <span class="draft-main">
                      <span class="draft-title">${p.title}</span>
                      <span class="draft-sub">${U.dateLabel(p.eventDate)} · ${U.relative(p.updatedAt)} 수정</span>
                    </span>
                    <span class="badge badge-neutral">작성 중</span>
                    ${icon("chevronRight")}
                  </a>`) : h`<p class="faint" style="font-size:12px">작성 중인 기획안이 없어요.</p>`}
              </div>
            </section>
          </div>
          <div class="plan-quiet">
            <a href="#/dept/planning/list">기획안 목록 · 상태</a><span class="dot-sep">·</span>
            <a href="#/dept/planning/write">새 기획안 작성</a>
          </div>`;
      }

      /* 목록 · 상태 — 진행 상태 요약 + 기획안 목록(기획부 도구의 두 번째 버튼) */
      return listView(editable);
    },
  };
})();
;
/* ===== js/views/dept/sports.js ===== */
/* ============================================================
   SGMS v2 — 체육부
   · 종목 · 대진 작성 : 종목·팀·대진표를 화면에서 직접 만들고 고친다.
   · 체육대회 운영 일정 : 진행표·준비물 체크·연도 아카이브.
   모든 변경은 store를 거쳐 localStorage에 저장된다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const ROUNDS = [
    { id: "quarters", label: "8강" },
    { id: "semis", label: "4강" },
    { id: "final", label: "결승" },
  ];

  function matchCard(m, round, editable) {
    const team = (name, score, win) => h`
      <div class="match-team ${win ? "win" : ""}">
        <span>${name || "—"}</span><span class="score">${score == null ? "–" : score}</span>
      </div>`;
    return h`
      <div class="match ${editable ? "is-editable" : ""}">
        ${team(m.a, m.sa, m.win === "a")}
        ${team(m.b, m.sb, m.win === "b")}
        <div class="match-meta">
          <span>${[m.time, m.court ? m.court + " 코트" : ""].filter(Boolean).join(" · ") || "시간 미정"}</span>
          ${editable ? h`<button class="match-edit" data-action="sports-match-edit" data-arg="${round}|${m.id}" aria-label="경기 수정">${icon("pen")}</button>` : ""}
        </div>
      </div>`;
  }

  function bracketView(sp, editable) {
    const totalMatches = ROUNDS.reduce((n, r) => n + (sp.bracket[r.id] || []).length, 0);
    return h`
      <section class="sports-hero">
        <div class="sports-hero-top">
          <div>
            <div class="sports-kicker">2026 WINTER SPORTS FESTIVAL</div>
            <h1 class="sports-title">${sp.title}</h1>
            <p class="sports-sub">${U.dateFull(sp.date)} · ${sp.place}</p>
          </div>
          <div class="row gap-8" style="align-items:flex-start">
            <div class="sports-dday"><div class="n">${U.dday(sp.date)}</div><div class="l">체육제까지</div></div>
            ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="sports-info-edit">${icon("pen")} 행사 정보</button>` : ""}
          </div>
        </div>
        <div class="sports-progress">
          <div class="sports-p"><div class="l"><span>종목</span><b>${sp.sportsList.length}개</b></div>${UI.bar(Math.min(100, sp.sportsList.length * 16))}</div>
          <div class="sports-p"><div class="l"><span>참가 팀</span><b>${sp.teams.length}팀</b></div>${UI.bar(Math.min(100, sp.teams.length * 12))}</div>
          <div class="sports-p"><div class="l"><span>대진</span><b>${totalMatches}경기</b></div>${UI.bar(Math.min(100, totalMatches * 10))}</div>
        </div>
      </section>

      <div class="split-main mt-16">
        <section class="card">
          <div class="card-head">
            <div><h2 class="section-title">대진표</h2><div class="section-desc">경기를 눌러 팀·점수·시간을 고칩니다. 아직 정해지지 않은 자리는 비워 두세요.</div></div>
            <div class="row gap-6">
              ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="sports-add-match" data-arg="quarters">${icon("plus")} 경기</button>` : ""}
            </div>
          </div>
          <div class="stack-16" style="padding:16px 18px 18px">
            ${ROUNDS.map((r) => h`
              <div class="br-round">
                <div class="br-round-head">
                  <span class="br-round-label">${r.label}</span>
                  <span class="badge badge-neutral">${(sp.bracket[r.id] || []).length}경기</span>
                </div>
                <div class="br-round-matches">
                  ${(sp.bracket[r.id] || []).length
                    ? sp.bracket[r.id].map((m) => h`<div class="br-slot">${matchCard(m, r.id, editable)}${editable ? h`<button class="br-del" data-action="sports-match-del" data-arg="${r.id}|${m.id}" title="경기 삭제" aria-label="경기 삭제">${icon("trash")}</button>` : ""}</div>`)
                    : h`<button class="br-empty" data-action="sports-add-match" data-arg="${r.id}" ${editable ? "" : "disabled"}>${icon("plus")} ${r.label} 경기 추가</button>`}
                </div>
              </div>`)}
          </div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><h2>종목</h2><span class="badge badge-neutral">${sp.sportsList.length}개</span></div>
            <div class="sports-list">
              ${sp.sportsList.map((s, i) => h`
                <div class="sports-list-row">
                  <span class="tag-mini">${String(i + 1).padStart(2, "0")}</span>
                  <span class="grow" style="font-size:12.5px">${s}</span>
                  ${editable ? h`<button class="btn-icon del" data-action="sports-del-sport" data-arg="${i}" aria-label="${s} 삭제">${icon("trash")}</button>` : ""}
                </div>`)}
              ${sp.sportsList.length ? "" : h`<p class="faint" style="font-size:11.5px">등록된 종목이 없어요.</p>`}
            </div>
            ${editable ? h`<div class="row gap-6 mt-12">
              <input class="input" id="sportName" placeholder="예: 피구" style="flex:1">
              <button class="btn btn-secondary btn-sm" data-action="sports-add-sport">추가</button>
            </div>` : ""}
          </section>

          <section class="card card-pad">
            <div class="sec-head"><h2>참가 팀</h2><span class="badge badge-neutral">${sp.teams.length}팀</span></div>
            <div class="chip-row mt-8">
              ${sp.teams.map((t) => h`<span class="pill">${t.name}${editable ? h`<button class="pill-x" data-action="sports-del-team" data-arg="${t.id}" aria-label="${t.name} 삭제">×</button>` : ""}</span>`)}
              ${sp.teams.length ? "" : h`<p class="faint" style="font-size:11.5px">등록된 팀이 없어요.</p>`}
            </div>
            ${editable ? h`<div class="row gap-6 mt-12">
              <input class="input" id="teamName" placeholder="예: 2-4" style="flex:1">
              <button class="btn btn-secondary btn-sm" data-action="sports-add-team">추가</button>
            </div>` : ""}
          </section>
        </div>
      </div>`;
  }

  function scheduleView(sp, editable) {
    const list = sp.timeline || [];
    return h`
      <div class="split-main">
        <section class="card">
          <div class="card-head">
            <div><h2 class="section-title">행사 진행표</h2><div class="section-desc">${U.dateLabel(sp.date)} · ${sp.place}</div></div>
            <div class="row gap-6">
              <span class="badge badge-info">${U.dday(sp.date)}</span>
              ${editable ? h`<button class="btn btn-sm" data-action="sports-tl-new">${icon("plus")} 진행 항목</button>` : ""}
            </div>
          </div>
          <div class="tl-list">
            ${list.length ? list.map((t) => h`
              <div class="tl-row">
                <span class="tl-time">${t.time || "--:--"}</span>
                <span class="tl-main">
                  <span class="tl-title">${t.title || "이름 없는 항목"}</span>
                  <span class="tl-meta">${[t.place, t.owner ? "담당 " + t.owner : ""].filter(Boolean).join(" · ") || "—"}</span>
                </span>
                <span class="badge ${t.status === "done" ? "badge-ok" : t.status === "open" ? "badge-info" : "badge-neutral"}">${t.status === "done" ? "완료" : t.status === "open" ? "진행 중" : "예정"}</span>
                ${editable ? h`<span class="row gap-4">
                  <button class="btn-icon" data-action="sports-tl-edit" data-arg="${t.id}" aria-label="수정">${icon("pen")}</button>
                  <button class="btn-icon del" data-action="sports-tl-del" data-arg="${t.id}" aria-label="삭제">${icon("trash")}</button>
                </span>` : ""}
              </div>`) : h`<div style="padding:18px">${UI.empty("calendar", "진행 항목이 없어요", editable ? null : "체육부 차장이 진행표를 채웁니다.")}</div>`}
          </div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><h2>준비물 체크</h2><span class="badge badge-neutral">${store.checklist().filter((c) => c.done).length} / ${store.checklist().length}</span></div>
            <div class="stack-16 mt-8">
              ${store.checklist().map((c) => h`
                <div class="ck-row ${c.done ? "is-done" : ""}">
                  <button class="ck-box" data-action="sports-ck-toggle" data-arg="${c.id}" aria-label="${c.text} ${c.done ? "해제" : "완료"}" aria-pressed="${c.done ? "true" : "false"}">${c.done ? icon("check") : ""}</button>
                  <span class="ck-text">${c.text}</span>
                  ${editable ? h`<button class="btn-icon del" data-action="sports-ck-del" data-arg="${c.id}" aria-label="삭제">${icon("x")}</button>` : ""}
                </div>`)}
              ${store.checklist().length ? "" : h`<p class="faint" style="font-size:11.5px">준비물 목록이 비어 있어요.</p>`}
            </div>
            ${editable ? h`<div class="row gap-6 mt-12">
              <input class="input" id="ckText" placeholder="예: 호루라기 · 기록지" style="flex:1">
              <button class="btn btn-secondary btn-sm" data-action="sports-ck-add">추가</button>
            </div>` : ""}
          </section>

          <section class="card card-pad">
            <div class="sec-head"><h2>연도 아카이브</h2><span class="badge badge-neutral">${sp.archive.length}개 연도</span></div>
            ${editable ? h`<button class="btn btn-secondary btn-sm btn-block mt-8" data-action="sports-archive">${icon("archive")} 올해 대진·진행표 보관</button>` : ""}
            <div class="ar-list mt-12">
              ${sp.archive.map((a) => h`
                <div class="ar-row">
                  <div class="ar-year">${a.year}</div>
                  <div class="ar-main">
                    <div class="ar-title">${a.title}</div>
                    <div class="ar-meta">${a.date} · ${a.teams}팀 · ${a.sports}종목 · 우승 ${a.winner}</div>
                  </div>
                </div>`)}
            </div>
          </section>

          <div class="callout">${icon("trophy")}<div>대진표와 진행표는 <b>저장 즉시 이 브라우저에 보관</b>됩니다. 학년도가 바뀌면 위의 “보관”으로 연도별 기록을 남겨 두세요.</div></div>
        </div>
      </div>`;
  }

  /* ============================================================
     진행 보고서 — 체육대회 운영 계획을 A4 한 장으로 정리해 결재 올린다.
     ============================================================ */
  const R_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    submitted: ["선생님 결재 대기", "badge-info"],
    approved: ["승인 완료", "badge-ok"],
    revision: ["수정 요청", "badge-warn"],
  };

  function rStatus(rep) {
    const [label, cls] = R_STATUS[rep.status] || R_STATUS.draft;
    return h`<span class="badge ${cls}">${label}</span>`;
  }

  function kd(ymd) {
    if (!ymd) return "";
    const [y, m, d] = String(ymd).slice(0, 10).split("-");
    return `${y}년 ${m}월 ${d}일`;
  }

  function reportDoc(rep) {
    const period = rep.endDate && rep.endDate !== rep.date ? `${kd(rep.date)} ~ ${kd(rep.endDate)}` : kd(rep.date);
    return h`
      <div class="sreport" id="sportsReportDoc">
        <div class="srep-doc-head">
          <div class="srep-school">서울미술고등학교 학생회 · 체육부</div>
          <h1 class="srep-doc-title">체육대회 진행 보고서</h1>
          <div class="srep-doc-sub">${rep.eventTitle || rep.title}</div>
        </div>
        <table class="srep-meta">
          <tr><th>행사명</th><td data-sr-out="title">${rep.title}</td></tr>
          <tr><th>일시</th><td data-sr-out="period">${period}</td></tr>
          <tr><th>장소</th><td data-sr-out="place">${rep.place || ""}</td></tr>
          <tr><th>담당교사</th><td data-sr-out="teacher">${rep.teacher || ""}</td></tr>
        </table>
        <h2 class="srep-doc-h">1. 진행 순서</h2>
        <table class="srep-table">
          <thead><tr><th style="width:64px">시간</th><th>내용</th><th style="width:110px">장소</th><th style="width:90px">담당</th></tr></thead>
          <tbody>
            ${(rep.order || []).length ? rep.order.map((o, i) => h`<tr><td data-sro-out="${i}|time">${o.time || "—"}</td><td data-sro-out="${i}|title">${o.title || ""}</td><td data-sro-out="${i}|place">${o.place || ""}</td><td data-sro-out="${i}|owner">${o.owner || ""}</td></tr>`)
              : h`<tr><td colspan="4">진행 순서가 비어 있어요.</td></tr>`}
          </tbody>
        </table>
        <h2 class="srep-doc-h">2. 종목별 운영 계획</h2>
        <table class="srep-table">
          <thead><tr><th style="width:80px">종목</th><th>운영 방식</th><th style="width:110px">장소</th><th style="width:110px">담당</th></tr></thead>
          <tbody>
            ${(rep.events || []).length ? rep.events.map((e, i) => h`<tr><td data-sre-out="${i}|name">${e.name || ""}</td><td data-sre-out="${i}|rule">${e.rule || ""}</td><td data-sre-out="${i}|place">${e.place || ""}</td><td data-sre-out="${i}|staff">${e.staff || ""}</td></tr>`)
              : h`<tr><td colspan="4">종목이 비어 있어요.</td></tr>`}
          </tbody>
        </table>
        <h2 class="srep-doc-h">3. 안전 · 비상 대책</h2>
        <p class="srep-doc-p" data-sr-out="safety">${rep.safety || "—"}</p>
        <h2 class="srep-doc-h">4. 인력 배치</h2>
        <p class="srep-doc-p" data-sr-out="staff">${rep.staff || "—"}</p>
        <h2 class="srep-doc-h">5. 준비물</h2>
        <p class="srep-doc-p" data-sr-out="items">${rep.items || "—"}</p>
        <div class="srep-doc-foot">서울미술고등학교 학생회 체육부 · ${U.dateLabel(new Date())}</div>
      </div>`;
  }

  /* 결재함·다른 화면에서도 같은 보고서 한 장을 인쇄할 수 있게 내보낸다. */
  S.sportsDocMarkup = reportDoc;

  /* 결재 단계 — 작성 → 제출 → 검토 → 승인 */
  const REPORT_STEP = { draft: 0, submitted: 1, revision: 2, approved: 3 };

  /* 목록 · 상태 — 체육부 도구 “진행 보고서”의 첫 화면.
     기획부 기획안·총무부 예산안과 같은 틀(dept.js 의 deptDocHead · deptDocRow)을 쓴다.
     한 줄을 누르면 그 보고서의 편집기(왼쪽) · 미리보기(오른쪽)가 열린다. */
  function reportList(editable) {
    const reports = store.sportsReports();
    const n = (st) => reports.filter((r) => r.status === st).length;
    /* 배지와 같은 낱말로 센다 */
    const label = (st) => (R_STATUS[st] || R_STATUS.draft)[0];
    return h`
      ${S.deptDocHead({
        badge: "체육대회 진행 보고서",
        title: "진행 보고서 작성 · 결재",
        meta: `전체 ${reports.length}건 · ${label("draft")} ${n("draft")} · ${label("submitted")} ${n("submitted")} · ${label("approved")} ${n("approved")}`,
        action: "sports-report-new",
        actionLabel: "새 보고서",
        editable,
      })}
      <div class="card plan-list">
        ${reports.length
          ? reports.map((r) => S.deptDocRow({
              href: `#/dept/sports/${r.id}`,
              title: r.title || "체육대회 운영 보고서",
              sub: [`${(r.order || []).length}단계 · ${(r.events || []).length}종목`, r.date ? U.dateLabel(r.date) : "", r.updatedAt ? `${U.relative(r.updatedAt)} 수정` : ""].filter(Boolean).join(" · "),
              badge: rStatus(r),
              step: REPORT_STEP[r.status] ?? 0,
              openLabel: r.status === "draft" ? "이어 쓰기" : r.status === "revision" ? "다시 쓰기" : "보기",
              submit: editable && (r.status === "draft" || r.status === "revision") ? { action: "sports-report-submit", arg: r.id, label: r.status === "revision" ? "다시 제출" : "제출" } : null,
              del: store.canRemoveSportsReport(r) ? { action: "sports-report-del", arg: r.id, label: `${r.title || "진행 보고서"} 삭제` } : null,
            }))
          : UI.empty("doc", "아직 진행 보고서가 없어요", "“새 보고서”를 누르면 진행표·종목·준비물을 불러와 보고서를 채웁니다.")}
      </div>
      <div class="plan-quiet">
        <a href="#/dept/sports/report">진행 보고서</a><span class="dot-sep">·</span>
        <a href="#/dept/sports/timeline">체육대회 운영 일정</a>
      </div>`;
  }

  function reportView(id, editable) {
    const rep = store.sportsReport(id);
    if (!rep) {
      return h`<div class="card card-pad">${UI.empty("doc", "보고서를 찾을 수 없어요", "목록에서 다시 골라 주세요.", `<a class="btn btn-secondary" href="#/dept/sports/report">진행 보고서 목록</a>`)}</div>`;
    }
    S.ui.sportsReportId = rep.id;
    const locked = !editable || rep.status === "approved";
    const lastFb = (rep.feedback || [])[rep.feedback.length - 1];
    return h`
      <div class="row gap-8 mb-12 pform-topbar" style="flex-wrap:wrap">
        <a class="sec-link" href="#/dept/sports/report">${icon("arrowLeft")} 진행 보고서 목록</a>
        <span class="grow"></span>
        <span class="faint" style="font-size:11px">진행 ${(rep.order || []).length}단계 · 종목 ${(rep.events || []).length}개</span>
      </div>

      ${UI.docBar({
        badge: rStatus(rep),
        hint: lastFb ? h`<span class="doc-bar-hint">${icon("quote")}<span>${lastFb.text}</span></span>` : "",
        actions: h`
          <button class="btn btn-secondary btn-sm" data-action="sports-report-html" data-arg="${rep.id}">${icon("download")} 파일 저장</button>
          <button class="btn btn-secondary btn-sm" data-action="sports-report-print" data-arg="${rep.id}">${icon("file")} 인쇄 / PDF</button>
          ${!locked && (rep.status === "draft" || rep.status === "revision")
            ? h`<button class="btn btn-sm" data-action="sports-report-submit" data-arg="${rep.id}">${icon("send")} 선생님께 제출</button>`
            : ""}
          ${store.canRemoveSportsReport(rep)
            ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="sports-report-del" data-arg="${rep.id}">${icon("trash")} 삭제</button>`
            : ""}`,
      })}

      <div class="srep-layout ${locked ? "is-locked" : ""}">
        ${locked ? "" : h`
        <section class="card card-pad srep-editor">
          <div class="field-row">
            <div class="field"><label class="label" for="srTitle">행사명</label><input class="input" id="srTitle" data-sr="title" value="${rep.title}"></div>
            <div class="field"><label class="label" for="srPlace">장소</label><input class="input" id="srPlace" data-sr="place" value="${rep.place || ""}"></div>
          </div>
          <div class="field-row">
            <div class="field"><label class="label" for="srDate">시작일</label><input class="input" id="srDate" type="date" value="${rep.date || ""}"></div>
            <div class="field"><label class="label" for="srEnd">끝일</label><input class="input" id="srEnd" type="date" value="${rep.endDate || rep.date || ""}"></div>
          </div>
          <div class="field">
            <label class="label" for="srTeacher">담당교사</label>
            <input class="input" id="srTeacher" data-sr="teacher" value="${rep.teacher || ""}" placeholder="담당 선생님 성함">
          </div>

          <div class="sec-head mt-16"><h2 style="font-size:13px">진행 순서</h2>
            <button class="btn btn-ghost btn-sm" data-action="sports-report-add-order" data-arg="${rep.id}">${icon("plus")} 줄 추가</button>
          </div>
          <div class="srep-rows">
            ${(rep.order || []).map((o, i) => h`
              <div class="srep-row">
                <input class="input srep-time" data-sro="${i}|time" value="${o.time || ""}" placeholder="09:00" aria-label="시간">
                <input class="input" data-sro="${i}|title" value="${o.title || ""}" placeholder="내용" aria-label="내용">
                <input class="input srep-place" data-sro="${i}|place" value="${o.place || ""}" placeholder="장소" aria-label="장소">
                <input class="input srep-owner" data-sro="${i}|owner" value="${o.owner || ""}" placeholder="담당" aria-label="담당">
                <button class="btn-icon del" type="button" data-action="sports-report-del-order" data-arg="${rep.id}|${i}" title="이 줄 삭제" aria-label="${i + 1}번째 줄 삭제">${icon("trash")}</button>
              </div>`)}
          </div>

          <div class="sec-head mt-16"><h2 style="font-size:13px">종목별 운영 계획</h2>
            <button class="btn btn-ghost btn-sm" data-action="sports-report-add-event" data-arg="${rep.id}">${icon("plus")} 종목 추가</button>
          </div>
          <div class="srep-rows">
            ${(rep.events || []).map((e, i) => h`
              <div class="srep-row">
                <input class="input srep-place" data-sre="${i}|name" value="${e.name || ""}" placeholder="종목" aria-label="종목">
                <input class="input" data-sre="${i}|rule" value="${e.rule || ""}" placeholder="운영 방식" aria-label="운영 방식">
                <input class="input srep-place" data-sre="${i}|place" value="${e.place || ""}" placeholder="장소" aria-label="장소">
                <input class="input srep-owner" data-sre="${i}|staff" value="${e.staff || ""}" placeholder="담당" aria-label="담당">
                <button class="btn-icon del" type="button" data-action="sports-report-del-event" data-arg="${rep.id}|${i}" title="이 종목 삭제" aria-label="${i + 1}번째 종목 삭제">${icon("trash")}</button>
              </div>`)}
          </div>

          <div class="field mt-16"><label class="label" for="srSafety">안전 · 비상 대책</label>
            <textarea class="textarea" id="srSafety" data-sr="safety" style="min-height:80px" placeholder="안전 요원 배치, 보건실 연계, 우천 시 운영">${rep.safety || ""}</textarea>
          </div>
          <div class="field"><label class="label" for="srStaff">인력 배치</label>
            <textarea class="textarea" id="srStaff" data-sr="staff" style="min-height:64px" placeholder="총괄 · 진행 · 기록 · 안전 인원">${rep.staff || ""}</textarea>
          </div>
          <div class="field"><label class="label" for="srItems">준비물</label>
            <textarea class="textarea" id="srItems" data-sr="items" style="min-height:64px" placeholder="경기용품 · 기록지 · 상품">${rep.items || ""}</textarea>
          </div>
        </section>`}
        <div class="srep-preview">
          ${reportDoc(rep)}
          <p class="pform-hint">${icon("info")}인쇄 / PDF를 누르면 이 보고서만 A4로 인쇄됩니다. “파일 저장”은 바로 열어 볼 수 있는 문서(.html)로 내려받아요.</p>
        </div>
      </div>`;
  }

  S.deptViews.sports = {
    render(tab, dept, { editable }) {
      const sp = store.sports();
      if (tab === "report") return reportList(editable);
      if (/^sr/.test(tab)) return reportView(tab, editable);
      return tab === "timeline" ? scheduleView(sp, editable) : bracketView(sp, editable);
    },
  };

  /* ── 보고서 내려받기 — 바로 여는 .html · 표 .csv ─────── */
  function downloadFile(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 800);
  }

  function reportHtml(rep) {
    const period = rep.endDate && rep.endDate !== rep.date ? `${kd(rep.date)} ~ ${kd(rep.endDate)}` : kd(rep.date);
    const esc = (v) => U.esc(v == null ? "" : String(v));
    const orderRows = (rep.order || []).map((o) => `<tr><td>${esc(o.time)}</td><td>${esc(o.title)}</td><td>${esc(o.place)}</td><td>${esc(o.owner)}</td></tr>`).join("");
    const eventRows = (rep.events || []).map((e) => `<tr><td>${esc(e.name)}</td><td>${esc(e.rule)}</td><td>${esc(e.place)}</td><td>${esc(e.staff)}</td></tr>`).join("");
    return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${esc(rep.title)}</title>
<style>
  body { font-family: "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; color:#191c26; margin:32px; line-height:1.6; }
  h1 { font-size:22px; margin:0 0 4px; letter-spacing:-.5px; }
  .sub { color:#5f6472; font-size:13px; margin-bottom:18px; }
  .school { font-size:11px; letter-spacing:2px; color:#32387a; }
  table { width:100%; border-collapse:collapse; margin:8px 0 20px; font-size:12.5px; }
  th, td { border:1px solid #c9d0e0; padding:7px 9px; text-align:left; vertical-align:top; }
  th { background:#f1f3f9; font-weight:700; }
  h2 { font-size:14px; margin:20px 0 6px; }
  .foot { margin-top:26px; font-size:11px; color:#5f6472; }
</style></head>
<body>
  <div class="school">서울미술고등학교 학생회 · 체육부</div>
  <h1>${esc(rep.title)}</h1>
  <div class="sub">${esc(rep.eventTitle)} 진행 계획 보고 · ${esc(period)} · ${esc(rep.place)}</div>
  <table>
    <tr><th style="width:96px">담당교사</th><td>${esc(rep.teacher)}</td><th style="width:96px">결재 상태</th><td>${esc((R_STATUS[rep.status] || R_STATUS.draft)[0])}</td></tr>
  </table>
  <h2>1. 진행 순서</h2>
  <table><thead><tr><th style="width:70px">시간</th><th>내용</th><th style="width:120px">장소</th><th style="width:100px">담당</th></tr></thead><tbody>${orderRows}</tbody></table>
  <h2>2. 종목별 운영 계획</h2>
  <table><thead><tr><th style="width:90px">종목</th><th>운영 방식</th><th style="width:120px">장소</th><th style="width:120px">담당</th></tr></thead><tbody>${eventRows}</tbody></table>
  <h2>3. 안전 · 비상 대책</h2><p>${esc(rep.safety)}</p>
  <h2>4. 인력 배치</h2><p>${esc(rep.staff)}</p>
  <h2>5. 준비물</h2><p>${esc(rep.items)}</p>
  <div class="foot">서울미술고등학교 학생회 체육부 · ${U.dateLabel(new Date())}</div>
</body></html>`;
  }

  function reportCsv(rep) {
    const cell = (v) => {
      const s2 = v == null ? "" : String(v);
      return /[",\r\n]/.test(s2) ? '"' + s2.replace(/"/g, '""') + '"' : s2;
    };
    const lines = [cell(rep.title)];
    lines.push(["구분", "시간/종목", "내용/운영 방식", "장소", "담당"].map(cell).join(","));
    (rep.order || []).forEach((o) => lines.push(["진행", o.time, o.title, o.place, o.owner].map(cell).join(",")));
    (rep.events || []).forEach((e) => lines.push(["종목", e.name, e.rule, e.place, e.staff].map(cell).join(",")));
    lines.push(["안전 · 비상 대책", rep.safety].map(cell).join(","));
    lines.push(["인력 배치", rep.staff].map(cell).join(","));
    lines.push(["준비물", rep.items].map(cell).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  S.reportHtml = reportHtml;
  S.reportCsv = reportCsv;
  S.downloadFile = downloadFile;


  /* ── 경기 수정 창 ─────────────────────────────────────── */
  S.views.sportsMatchModal = function (round, id) {
    const m = store.matches(round).find((x) => x.id === id);
    if (!m) return;
    const label = (ROUNDS.find((r) => r.id === round) || {}).label || round;
    UI.modal({
      title: `${label} 경기 수정`,
      desc: "팀 이름과 점수를 고르고 승자를 표시합니다.",
      body: h`
        <div class="field-row">
          <div class="field"><label class="label" for="smA">A 팀</label><input class="input" id="smA" value="${m.a || ""}"></div>
          <div class="field"><label class="label" for="smB">B 팀</label><input class="input" id="smB" value="${m.b || ""}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label class="label" for="smSA">A 점수</label><input class="input" id="smSA" inputmode="numeric" value="${m.sa == null ? "" : m.sa}"></div>
          <div class="field"><label class="label" for="smSB">B 점수</label><input class="input" id="smSB" inputmode="numeric" value="${m.sb == null ? "" : m.sb}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label class="label" for="smTime">시간</label><input class="input" id="smTime" value="${m.time || ""}" placeholder="예: 09:30"></div>
          <div class="field"><label class="label" for="smCourt">코트</label><input class="input" id="smCourt" value="${m.court || ""}" placeholder="예: A"></div>
        </div>
        <div class="field">
          <label class="label" for="smWin">승자</label>
          <select class="select" id="smWin">
            <option value="" ${m.win ? "" : "selected"}>미정</option>
            <option value="a" ${m.win === "a" ? "selected" : ""}>A 팀</option>
            <option value="b" ${m.win === "b" ? "selected" : ""}>B 팀</option>
          </select>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="sports-match-save" data-arg="${round}|${id}">저장</button>`,
    });
  };

  /* ── 진행 항목 창 ─────────────────────────────────────── */
  S.views.sportsTimelineModal = function (id) {
    const it = id ? (store.sports().timeline || []).find((x) => x.id === id) : null;
    UI.modal({
      title: it ? "진행 항목 수정" : "진행 항목 추가",
      desc: "시간·프로그램·장소·담당을 적습니다.",
      body: h`
        <div class="field-row">
          <div class="field"><label class="label" for="tlTime">시간</label><input class="input" id="tlTime" value="${it?.time || ""}" placeholder="예: 09:30"></div>
          <div class="field"><label class="label" for="tlOwner">담당</label><input class="input" id="tlOwner" value="${it?.owner || ""}" placeholder="예: 체육부"></div>
        </div>
        <div class="field"><label class="label" for="tlTitle">프로그램</label><input class="input" id="tlTitle" value="${it?.title || ""}" placeholder="예: 피구 8강"></div>
        <div class="field"><label class="label" for="tlPlace">장소</label><input class="input" id="tlPlace" value="${it?.place || ""}" placeholder="예: 운동장"></div>
        <div class="field"><label class="label" for="tlStatus">상태</label>
          <select class="select" id="tlStatus">
            <option value="planned" ${it?.status === "planned" || !it ? "selected" : ""}>예정</option>
            <option value="open" ${it?.status === "open" ? "selected" : ""}>진행 중</option>
            <option value="done" ${it?.status === "done" ? "selected" : ""}>완료</option>
          </select>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="sports-tl-save" data-arg="${id || ""}">${it ? "저장" : "추가"}</button>`,
    });
  };

  /* ── 행사 정보 창 ─────────────────────────────────────── */
  S.views.sportsInfoModal = function () {
    const sp = store.sports();
    UI.modal({
      title: "행사 정보",
      desc: "체육대회 이름·날짜·장소를 고칩니다.",
      body: h`
        <div class="field"><label class="label" for="spTitle">행사 이름</label><input class="input" id="spTitle" value="${sp.title}"></div>
        <div class="field"><label class="label" for="spDate">날짜</label><input class="input" id="spDate" type="date" value="${U.ymd(sp.date)}"></div>
        <div class="field"><label class="label" for="spPlace">장소</label><input class="input" id="spPlace" value="${sp.place}"></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="sports-info-save">저장</button>`,
    });
  };
})();
;
/* ===== js/views/dept/exec.js ===== */
/* ============================================================
   SGMS v2 — 회장단 (전교회장 · 전교부회장)
   다른 부서와 같은 틀(도구 타일 허브)을 쓰되, 도구는 학생회 전체를
   보는 사람의 것(요약 · 일정 · 결재 · 회의록)으로 둔다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const others = () => store.state.departments.filter((d) => d.id !== "exec");

  /* 전 부서 제출물 — 종류별 아이콘과 상태 이름 */
  const KIND_ICON = { proposal: "doc", sports: "trophy", poster: "palette", order: "sheet" };
  const subFilter = () => S.ui.submissionFilter || (S.ui.submissionFilter = { dept: "all", kind: "all", status: "all" });

  function submissionRow(s) {
    const dept = store.dept(s.deptId);
    const owner = s.ownerId ? store.user(s.ownerId) : null;
    const notes = store.submissionNotes(s.kind, s.id);
    const last = notes[notes.length - 1];
    return h`
      <article class="sub-item" data-kind="${s.kind}">
        <span class="mini-dept-ic" style="width:32px;height:32px" data-dept="${s.deptId}">${icon(KIND_ICON[s.kind] || "doc")}</span>
        <div class="si-main">
          <div class="si-title">${s.title}</div>
          <div class="si-meta">
            <span class="badge badge-neutral">${s.kindLabel}</span>
            <span>${dept?.name || "부서 미지정"}</span>
            ${owner ? h`<span class="dot-sep">·</span><span>${owner.name}</span>` : ""}
            <span class="dot-sep">·</span><span>${s.at ? U.relative(s.at) + (s.submitted ? " 제출" : " 수정") : "기록 없음"}</span>
          </div>
          ${s.note ? h`<div class="si-note">${s.note}</div>` : ""}
          ${last ? h`<div class="si-lastnote">${icon("chat")}<span><b>${store.user(last.byId)?.name || "검토"}</b> ${last.text}</span></div>` : ""}
        </div>
        <div class="si-end">
          <span class="badge ${s.tone}">${s.statusLabel}</span>
          <div class="si-actions">
            <button class="btn btn-secondary btn-sm" data-action="submission-open" data-arg="${s.kind}|${s.id}">보기 · 의견</button>
            ${s.download === "poster" ? h`<button class="btn btn-secondary btn-sm" data-action="poster-download" data-arg="${s.id}">${icon("download")} 내려받기</button>` : ""}
            ${s.download === "sports" ? h`<button class="btn btn-secondary btn-sm" data-action="sports-report-html" data-arg="${s.id}">${icon("download")} 파일</button>` : ""}
            ${s.download === "order" ? h`<button class="btn btn-secondary btn-sm" data-action="order-csv" data-arg="${s.id}">${icon("download")} CSV</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  /* 회장단 · 결재함이 같이 쓰는 전 부서 제출물 판 */
  function submissionsPanel({ compact = false } = {}) {
    const all = store.submissions();
    const f = subFilter();
    const depts = store.state.departments;
    const shown = all.filter((s) =>
      (f.dept === "all" || s.deptId === f.dept) &&
      (f.kind === "all" || s.kind === f.kind) &&
      (f.status === "all" || s.phase === f.status)
    );
    const groups = (f.dept === "all" ? depts.map((d) => ({ dept: d, list: shown.filter((s) => s.deptId === d.id) })) : [{ dept: store.dept(f.dept), list: shown }])
      .filter((g) => g.dept);
    const kindCount = (id) => all.filter((s) => s.kind === id).length;
    const waiting = all.filter((s) => s.phase === "wait").length;
    return h`
      ${compact ? "" : h`
        <div class="sec-head">
          <div>
            <h2>전 부서 제출물</h2>
            <div class="sec-sub">8개 부서가 올린 기획안 · 보고서 · 포스터 · 예산안을 한곳에서 확인합니다.</div>
          </div>
          <span class="badge ${waiting ? "badge-info" : "badge-neutral"}">${waiting ? "검토 대기 " + waiting + "건" : "모두 확인"}</span>
        </div>`}

      <div class="sub-stat-row">
        ${store.submissionKinds().map((k) => h`
          <button class="sub-stat ${f.kind === k.id ? "is-active" : ""}" data-action="submission-kind" data-arg="${k.id}">
            <span class="ss-ic">${icon(KIND_ICON[k.id])}</span>
            <span class="ss-label">${k.label}</span>
            <b>${kindCount(k.id)}</b>
          </button>`)}
      </div>

      <div class="sub-filters mt-16">
        <div class="chip-row" role="group" aria-label="부서 선택">
          <button class="chip ${f.dept === "all" ? "is-active" : ""}" data-action="submission-dept" data-arg="all">
            전체<span class="count">${all.length}</span>
          </button>
          ${depts.map((d) => h`
            <button class="chip ${f.dept === d.id ? "is-active" : ""}" data-action="submission-dept" data-arg="${d.id}">
              ${d.name}<span class="count">${all.filter((s) => s.deptId === d.id).length}</span>
            </button>`)}
        </div>
        <div class="row gap-8 mt-8" style="flex-wrap:wrap">
          <select class="select" id="subKind" style="width:150px" aria-label="제출물 종류">
            <option value="all">종류 전체</option>
            ${store.submissionKinds().map((k) => h`<option value="${k.id}" ${f.kind === k.id ? "selected" : ""}>${k.label}</option>`)}
          </select>
          <select class="select" id="subStatus" style="width:150px" aria-label="제출 상태">
            <option value="all">상태 전체</option>
            <option value="wait" ${f.status === "wait" ? "selected" : ""}>검토 대기</option>
            <option value="approved" ${f.status === "approved" ? "selected" : ""}>승인</option>
            <option value="revision" ${f.status === "revision" ? "selected" : ""}>수정 요청 · 반려</option>
            <option value="draft" ${f.status === "draft" ? "selected" : ""}>작성 중</option>
          </select>
          <span class="badge badge-neutral">${shown.length}건</span>
          ${f.dept !== "all" || f.kind !== "all" || f.status !== "all" ? h`<button class="btn btn-ghost btn-sm" data-action="submission-reset">필터 초기화</button>` : ""}
        </div>
      </div>

      <div class="sub-groups mt-16">
        ${groups.map((g) => h`
          <section class="card sub-group">
            <div class="sub-group-head">
              <span class="mini-dept-ic" style="width:26px;height:26px" data-dept="${g.dept.id}">${icon(g.dept.icon)}</span>
              <b>${g.dept.name}</b>
              <span class="badge badge-neutral">${g.list.length}</span>
              ${g.list.length ? "" : h`<span class="faint" style="font-size:11.5px">아직 제출된 것이 없어요</span>`}
            </div>
            ${g.list.map(submissionRow)}
          </section>`)}
      </div>
      ${f.status === "wait" && shown.length ? h`
        <div class="callout mt-16">${icon("info")}<div>문예부 포스터는 회장단이 확인한 뒤에도 <b>선생님 최종 승인</b>을 거쳐 게시됩니다.</div></div>` : ""}`;
  }

  function upcomingEvents(limit) {
    const list = store.councilEventsSplit().upcoming;
    return limit ? list.slice(0, limit) : list;
  }

  function statCard(label, value, sub) {
    return h`
      <div class="bud-stat">
        <span class="l">${label}</span>
        <b>${value}</b>
        ${sub ? h`<span class="ex-stat-sub">${sub}</span>` : ""}
      </div>`;
  }

  /* ── 1) 회장단 요약 ─────────────────────────────────── */
  function overviewView() {
    const depts = others();
    const subs = store.submissions();
    const waiting = subs.filter((s) => s.phase === "wait");
    const pending = store.pendingUsers();
    const members = store.councilMembers().filter((u) => !u.transferred);
    const up = upcomingEvents(3);

    return h`
      <div class="sec-head">
        <div>
          <h2>회장단 요약</h2>
          <div class="sec-sub">부서 운영·가입 승인·결재·일정을 한 화면에서 확인합니다.</div>
        </div>
        <span class="badge badge-info">${store.usersInDept("exec").map((u) => u.position || u.name).join(" · ") || "회장단"}</span>
      </div>

      <div class="bud-stats">
        ${statCard("부서", `${depts.length}개`, "부서별 화면에서 관리")}
        ${statCard("학생회 인원", `${members.length}명`, "승인된 임원")}
        ${statCard("가입 승인 대기", `${pending.length}명`, pending.length ? "확인 필요" : "모두 처리")}
        ${statCard("검토 대기", `${waiting.length}건`, waiting.length ? "기획안 · 보고서 · 포스터" : "모두 확인")}
      </div>

      <div class="split-main mt-16">
        <section class="card">
          <div class="card-head">
            <h2 class="section-title">부서 현황</h2>
            <span class="faint" style="font-size:11.5px">부서를 누르면 그 부서 화면이 열립니다</span>
          </div>
          <div class="card-body" style="padding-top:6px">
            ${depts.map((d) => {
              const lead = store.leadOf(d.id);
              const mine = subs.filter((s) => s.deptId === d.id);
              const open = mine.filter((s) => s.phase === "wait").length;
              const leadName = lead ? lead.name : store.deptLeadName(d.id);
              const meta = [leadName ? `${leadName} ${store.leadTitle(d.id)}` : "부서장 미정", `${store.usersInDept(d.id).length}명`];
              if (mine.length) meta.push(open ? `검토 대기 ${open}` : `제출물 ${mine.length}`);
              else meta.push("제출물 없음");
              return h`
                <a class="list-row dept-link-row" href="#/dept/${d.id}" data-dept="${d.id}">
                  <span class="mini-dept-ic" style="width:30px;height:30px" data-dept="${d.id}">${icon(d.icon)}</span>
                  <div class="main">
                    <div class="title">${d.name}</div>
                    <div class="sub">${meta.join(" · ")}</div>
                  </div>
                  ${icon("chevronRight")}
                </a>`;
            })}
          </div>
        </section>

        <div class="stack-16">
          <section class="card">
            <div class="card-head">
              <h2 class="section-title">다가오는 일정</h2>
              <a class="sec-link" href="#/council/schedule">일정 전체 ${icon("arrowRight")}</a>
            </div>
            <div class="card-body" style="padding-top:4px">
              ${up.length ? up.map(eventRow) : h`<p class="faint" style="font-size:12px">예정된 학생회 일정이 없어요.</p>`}
            </div>
          </section>

          <section class="card card-pad">
            <div class="kicker">바로가기</div>
            <div class="ex-links mt-8">
              <a class="ex-link" href="#/dept/exec/submissions">${icon("layers")} 전 부서 제출물</a>
              <a class="ex-link" href="#/dept/exec/review">${icon("checkCircle")} 기획서 결재</a>
              <a class="ex-link" href="#/dept/exec/minutes">${icon("file")} 회의록</a>
              <a class="ex-link" href="#/messages/dept-exec">${icon("chat")} 회장단 채널</a>
              <a class="ex-link" href="#/admin/approvals">${icon("userPlus")} 가입 승인</a>
            </div>
          </section>

          <section class="card card-pad">
            <div class="row" style="justify-content:space-between">
              <div class="kicker">전 부서 제출물</div>
              <a class="sec-link" href="#/dept/exec/submissions">전체 보기 ${icon("arrowRight")}</a>
            </div>
            <div class="sub-mini mt-8">
              ${store.submissionKinds().map((k) => h`
                <a class="sub-mini-row" href="#/dept/exec/submissions">
                  <span class="sub-mini-ic">${icon(KIND_ICON[k.id])}</span>
                  <span>${k.label}</span>
                  <b>${subs.filter((s) => s.kind === k.id).length}</b>
                </a>`)}
            </div>
          </section>
        </div>
      </div>`;
  }

  function eventRow(e) {
    const d = new Date(String(e.date).slice(0, 10) + "T00:00:00");
    const meta = [U.dday(e.date), e.time, e.place, e.owner].filter((t) => String(t || "").trim());
    return h`
      <div class="ex-ev">
        <div class="ex-ev-date"><b>${d.getDate()}</b><span>${d.getMonth() + 1}월</span></div>
        <div class="grow" style="min-width:0">
          <div class="ex-ev-title">${e.title}</div>
          <div class="ex-ev-meta">${meta.join(" · ")}</div>
        </div>
      </div>`;
  }

  /* ── 2) 학생회 일정 ─────────────────────────────────── */
  function scheduleView() {
    const split = store.councilEventsSplit();
    return h`
      <div class="sec-head">
        <div>
          <h2>학생회 일정</h2>
          <div class="sec-sub">회의·행사 일정을 확인하고, 등록과 수정은 일정 화면에서 합니다.</div>
        </div>
        <a class="btn btn-secondary btn-sm" href="#/council/schedule">${icon("calendar")} 일정 화면</a>
      </div>
      <section class="card">
        <div class="card-head"><h2 class="section-title">다가오는 일정</h2><span class="badge badge-neutral">${split.upcoming.length}건</span></div>
        <div class="card-body" style="padding-top:4px">
          ${split.upcoming.length ? split.upcoming.map(eventRow) : h`<p class="faint" style="font-size:12px">예정된 일정이 없어요. 일정 화면에서 등록해 주세요.</p>`}
        </div>
      </section>
      ${split.past.length ? h`
        <section class="card mt-16">
          <div class="card-head"><h2 class="section-title">지난 일정</h2><span class="badge badge-neutral">${split.past.length}건</span></div>
          <div class="card-body" style="padding-top:4px">
            ${split.past.slice(0, 6).map(eventRow)}
          </div>
        </section>` : ""}`;
  }

  /* ── 3) 기획서 결재 ─────────────────────────────────── */
  function reviewView(editable) {
    const list = store.state.planning.proposals;
    const submitted = list.filter((p) => p.status === "submitted");
    const done = list.filter((p) => p.status === "approved" || p.status === "revision").slice(0, 5);
    const subs = store.submissions();
    const pendingOther = subs.filter((s) => s.phase === "wait" && s.kind !== "proposal");
    const rowOf = (p, withAction) => {
      const dept = store.dept(p.deptId);
      const owner = store.user(p.ownerId);
      const meta = [dept?.name, owner?.name, `${U.dateLabel(p.eventDate)} ${U.dday(p.eventDate)}`.trim(), p.place]
        .filter((t) => String(t || "").trim());
      return h`
        <div class="list-row">
          <span class="mini-dept-ic" style="width:30px;height:30px" data-dept="${p.deptId || "exec"}">${icon("doc")}</span>
          <div class="main">
            <div class="title">${p.title}</div>
            <div class="sub">${meta.join(" · ")}</div>
          </div>
          <div class="end">
            ${p.status === "approved"
              ? h`<span class="badge badge-ok">승인</span>`
              : p.status === "revision"
                ? h`<span class="badge badge-warn">수정 요청</span>`
                : h`<span class="badge badge-info">검토 대기</span>`}
            <a class="btn btn-secondary btn-sm" href="#/dept/planning/${p.id}">보기</a>
            ${withAction && editable ? h`<button class="btn btn-sm" data-action="proposal-review" data-arg="${p.id}|approved">결재</button>` : ""}
          </div>
        </div>`;
    };
    /* 모든 부서의 기획안을 부서별로 묶어 보여 준다 — 기획부 것만 모이지 않게. */
    const grouped = (items) => store.state.departments
      .map((d) => ({ dept: d, items: items.filter((p) => (p.deptId || "planning") === d.id) }))
      .filter((g) => g.items.length);
    return h`
      <div class="sec-head">
        <div>
          <h2>기획서 결재</h2>
          <div class="sec-sub">모든 부서가 올린 기획서를 부서별로 확인하고, 선생님 결재로 넘기기 전에 정리합니다.</div>
        </div>
        <a class="btn btn-secondary btn-sm" href="#/dept/exec/submissions">${icon("layers")} 전 부서 제출물</a>
      </div>
      ${pendingOther.length ? h`
        <div class="callout mb-16">${icon("info")}<div>기획서 외에 <b>체육 보고서 · 포스터 · 예산안 ${pendingOther.length}건</b>이 검토를 기다리고 있어요. <a class="sec-link" href="#/dept/exec/submissions">전 부서 제출물에서 보기</a></div></div>` : ""}
      <section class="card">
        <div class="card-head"><h2 class="section-title">검토 대기</h2><span class="badge ${submitted.length ? "badge-info" : "badge-neutral"}">${submitted.length}건</span></div>
        <div class="card-body" style="padding-top:6px">
          ${submitted.length
            ? grouped(submitted).map((g) => h`
              <div class="sub-group">
                <div class="sub-group-head">
                  <span class="mini-dept-ic" style="width:26px;height:26px" data-dept="${g.dept.id}">${icon(g.dept.icon)}</span>
                  <b>${g.dept.name}</b><span class="badge badge-neutral">${g.items.length}</span>
                </div>
                ${g.items.map((p) => rowOf(p, true))}
              </div>`)
            : UI.empty("checkCircle", "검토할 기획서가 없어요", "부서에서 기획서를 제출하면 이곳에 표시됩니다.")}
        </div>
      </section>
      <section class="card mt-16">
        <div class="card-head"><h2 class="section-title">최근 처리</h2><span class="faint" style="font-size:11.5px">승인 · 수정 요청</span></div>
        <div class="card-body" style="padding-top:6px">
          ${done.length ? done.map((p) => rowOf(p, false)) : h`<p class="faint" style="font-size:12px">아직 처리한 기획서가 없어요.</p>`}
        </div>
      </section>`;
  }

  /* ── 4) 회의록 ──────────────────────────────────────── */
  function minutesView(editable) {
    const list = store.execMinutes().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return h`
      <div class="sec-head">
        <div><h2>회장단 회의록</h2><div class="sec-sub">회의에서 정한 결정과 다음 할 일을 남겨 부서에 공유합니다.</div></div>
        <button class="btn btn-sm" data-action="minute-new" data-arg="exec" ${editable ? "" : "disabled"}>${icon("plus")} 회의록 작성</button>
      </div>
      <div class="mn-list">
        ${list.length ? list.map((m) => h`
          <article class="card mn-card">
            <div class="mn-head">
              <div class="mn-date">
                <b>${new Date(m.date + "T00:00:00").getDate()}</b>
                <span>${new Date(m.date + "T00:00:00").getMonth() + 1}월</span>
              </div>
              <div class="mn-title">
                <div class="mn-agenda">${m.agenda || "안건 없음"}</div>
                <div class="mn-meta">${m.attendees ? "참석 " + m.attendees : "참석자 미기록"}${m.authorId ? " · 작성 " + (store.user(m.authorId)?.name || "") : ""}</div>
              </div>
              ${editable ? h`<div class="mn-actions">
                <button class="btn btn-secondary btn-sm" data-action="minute-edit" data-arg="exec|${m.id}">수정</button>
                <button class="btn btn-ghost btn-sm text-danger" data-action="minute-del" data-arg="exec|${m.id}">삭제</button>
              </div>` : ""}
            </div>
            <div class="mn-grid">
              <div><div class="kicker">결정 사항</div><p>${m.decisions || "—"}</p></div>
              <div><div class="kicker">다음 할 일</div><p>${m.nextSteps || "—"}</p></div>
            </div>
          </article>`) : h`<div class="card card-pad">${UI.empty("file", "아직 회의록이 없어요", "첫 회장단 회의록을 남겨 보세요.", editable ? `<button class="btn" data-action="minute-new" data-arg="exec">회의록 작성</button>` : "")}</div>`}
      </div>`;
  }

  S.deptViews.exec = {
    render(tab, dept, { editable }) {
      if (tab === "submissions") return submissionsPanel();
      if (tab === "schedule") return scheduleView();
      if (tab === "review") return reviewView(editable);
      if (tab === "minutes") return minutesView(editable);
      return overviewView();
    },
  };

  /* 결재함 · 관리자 콘솔에서도 같은 판을 쓴다. */
  S.views.execSubmissionsPanel = submissionsPanel;

  /* 제출물 하나 — 내용 · 검토 의견 · 다운로드 · 인쇄 */
  S.views.submissionModal = function (kind, id) {
    const s = store.submission(kind, id);
    if (!s) return UI.toast("제출물을 찾을 수 없어요", "warn");
    const dept = store.dept(s.deptId);
    const owner = s.ownerId ? store.user(s.ownerId) : null;
    const notes = store.submissionNotes(kind, id);
    const poster = kind === "poster" ? store.poster(id) : null;
    const canNote = store.canReviewSubmissions();
    const meta = [dept?.name, s.kindLabel, owner?.name, s.at ? U.relative(s.at) : ""].filter((t) => String(t || "").trim());
    return UI.modal({
      title: s.title,
      desc: meta.join(" · "),
      size: "modal-lg",
      body: h`
        <div class="row gap-8" style="flex-wrap:wrap;align-items:center">
          <span class="badge ${s.tone}">${s.statusLabel}</span>
          ${(s.meta || []).filter((t) => String(t || "").trim()).map((t) => h`<span class="badge badge-neutral">${t}</span>`)}
        </div>
        ${poster ? h`
          <div class="sub-poster mt-16">
            ${poster.image ? h`<img src="${poster.image}" alt="${poster.title} 포스터">` : S.posterArt(poster)}
          </div>` : ""}
        ${s.note ? h`<p class="muted mt-12" style="font-size:12.5px;line-height:1.65">${s.note}</p>` : ""}

        <div class="sec-head mt-16">
          <div><h2 style="font-size:13px">검토 의견</h2><div class="sec-sub">회장단이 남긴 의견은 그 부서 화면에도 함께 보입니다.</div></div>
          <span class="badge badge-neutral">${notes.length}</span>
        </div>
        <div class="stack-12">
          ${notes.length ? notes.map((n) => h`
            <div class="fb-mini">
              <div class="row gap-6" style="flex-wrap:wrap"><b>${store.user(n.byId)?.name || "선생님"}</b><span class="faint">${n.at ? U.relative(n.at) : ""}</span>${n.decision === "revision" || n.decision === "rejected" ? h`<span class="badge badge-warn">수정 요청</span>` : n.decision === "approved" ? h`<span class="badge badge-ok">승인</span>` : ""}</div>
              <p>${n.text}</p>
            </div>`) : h`<p class="faint" style="font-size:11.5px">아직 남긴 의견이 없습니다.</p>`}
        </div>
        ${canNote ? h`
          <div class="field mt-16">
            <label class="label" for="subNote">검토 의견 남기기</label>
            <textarea class="textarea" id="subNote" placeholder="예: 예산 항목을 품목별로 나눠서 다시 올려 주세요."></textarea>
          </div>` : ""}`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${s.download === "poster" ? h`<button class="btn btn-secondary" data-action="poster-download" data-arg="${id}">${icon("download")} 포스터 내려받기</button>` : ""}
        ${s.download === "sports" ? h`<button class="btn btn-secondary" data-action="sports-report-html" data-arg="${id}">${icon("download")} 파일 내려받기</button>` : ""}
        ${s.download === "order" ? h`<button class="btn btn-secondary" data-action="order-csv" data-arg="${id}">${icon("download")} CSV 내려받기</button>` : ""}
        ${s.print ? h`<button class="btn btn-secondary" data-action="submission-print" data-arg="${kind}|${id}">${icon("file")} 인쇄 / PDF</button>` : ""}
        ${canNote ? h`<button class="btn" data-action="submission-note-save" data-arg="${kind}|${id}">의견 남기기</button>` : ""}`,
    });
  };
})();
;
/* ===== js/app.js ===== */
/* ============================================================
   SGMS v2 — app bootstrap, routing, actions
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.ui.mealTab = S.ui.mealTab || "lunch";
  S.ui.authMode = S.ui.authMode || "login";
  /* 가입 종류 — 재학생(학번·학생증) / 선생님(이메일, 관리자 승인) */
  S.ui.signupType = S.ui.signupType || "student";
  /* 로그인 종류 — 재학생(학번) / 선생님(이메일) */
  S.ui.loginType = S.ui.loginType || "student";
  S.ui.ttView = S.ui.ttView || "mine";
  S.ui.communityCat = S.ui.communityCat || "전체";
  S.ui.communityWriteCat = S.ui.communityWriteCat || "자유";
  S.ui.archiveFilters = S.ui.archiveFilters || { year: "all", dept: "all", type: "all", q: "" };
  S.ui.memberFilter = S.ui.memberFilter || { q: "", dept: "all", role: "all" };
  S.ui.drawerOpen = false;

  const COUNCIL_ROUTES = ["council", "messages", "archive", "dept", "admin", "teacher"];
  /* 승인된 재학생만 쓰는 화면 — 우산 대여 · 인권 Ask · 커뮤니티(목록·상세).
     승인 대기·가입 거부·비로그인은 각 상태에 맞는 안내로 막는다(app.js render 참고). */
  const APPROVED_ROUTES = ["umbrella", "ask", "community"];
  /* 선생님 전용 화면 — 로그인·승인과 별개로 “선생님 계정”만 열린다. */
  const TEACHER_ROUTES = ["teacher-home", "teacher-morning", "teacher-lunch"];
  const TITLES = {
    home: "학생 홈", meals: "오늘의 급식", timetable: "시간표", calendar: "학사일정",
    umbrella: "우산 대여", ask: "인권 Ask", community: "커뮤니티", "my-record": "내 벌점", notices: "공지사항",
    "school-news": "학교 소식",
    council: "학생회 워크스페이스", messages: "메시지", archive: "아카이브",
    admin: "관리자 콘솔", teacher: "결재함", guide: "서울미술고등학교+ 안내",
    "teacher-home": "선생님 홈", "teacher-morning": "아침선도 벌점", "teacher-lunch": "급식선도",
    login: "로그인", welcome: "로그인", pending: "승인 대기",
  };

  /* ── 서비스 워커 ─────────────────────────────────────── */
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }

  /* ── 알림 배너(설치) ─────────────────────────────────── */
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
  });
  S.installApp = function () {
    if (!installPrompt) {
      UI.toast("브라우저 메뉴에서 '홈 화면에 추가'를 선택해 주세요.");
      return;
    }
    installPrompt.prompt();
    installPrompt = null;
  };

  /* ============================================================
     렌더
     ============================================================ */
  let lastRouteRaw = null;
  let lastContent = null;
  let lastTabScreen = null;

  function viewFor(route) {
    if (route.name === "login" || route.name === "welcome") return S.views.auth();
    if (route.name === "pending") return S.views.pendingScreen();
    /* 재학생 전용 화면 — 승인된 계정만 그린다. 주소(#/community 등)로 바로 들어와도 같다. */
    if (APPROVED_ROUTES.includes(route.name)) {
      const gate = S.views.approvedGate({ title: TITLES[route.name] || "" });
      if (gate != null) return gate;
    }
    if (route.name === "home") return S.views.home();
    if (route.name === "meals") return S.views.meals();
    if (route.name === "timetable") return S.views.timetable();
    if (route.name === "calendar") return S.views.calendar();
    if (route.name === "umbrella") return S.views.umbrella();
    if (route.name === "ask") return S.views.ask();
    if (route.name === "community") return route.param ? S.views.communityPost(route.param) : S.views.community();
    if (route.name === "pending") return S.views.pendingScreen();
    if (route.name === "my-record") return S.views["my-record"]();
    if (route.name === "notices") return S.views.notices();
    if (route.name === "school-news") return S.views["school-news"]();
    if (route.name === "council") {
      if (route.param === "schedule") return S.views.councilSchedule();
      if (route.param === "lunch") return S.views.councilLunch();
      return S.views.council();
    }
    if (route.name === "messages") return S.views.messages(route.param);
    if (route.name === "archive") return S.views.archive();
    if (route.name === "teacher-home") return S.views.teacherHome();
    if (route.name === "teacher-morning") return S.views.teacherMorning();
    if (route.name === "teacher-lunch") return S.views.teacherLunch();
    if (route.name === "teacher") return S.views.teacher();
    if (route.name === "dept") return S.views.dept(route.param, route.tab);
    if (route.name === "admin") return route.param === "roster" ? S.views.adminRoster() : S.views.admin(route.param);
    if (route.name === "guide") return S.views.guide();
    return h`${UI.pageHead({ title: "페이지를 찾을 수 없어요", sub: "주소를 다시 확인해 주세요." })}
      <div class="card card-pad">${UI.empty("alert", "404", "요청한 화면이 없습니다.", `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
  }

  function render() {
    const route = S.router.parse();
    const me = store.me();
    const app = U.byId("app");
    const isAuthScreen = ["login", "welcome", "pending"].includes(route.name);
    const scrollY = window.scrollY;
    const sameRoute = lastRouteRaw === route.raw;

    /* 모바일 드로어(사이드바)에서 다른 메뉴를 골랐으면 드로어를 닫는다.
       열어 둔 채로 다음 화면을 그리면 어두운 스크림이 화면을 덮고 메뉴가 그대로 보여
       “눌러도 안 들어가진다”고 느낀다(새로고침해야 들어가던 원인). */
    if (S.ui.drawerOpen && !sameRoute) S.ui.drawerOpen = false;

    /* 화면(라우트)이 바뀌면 열려 있던 모달은 함께 닫는다 — 공지 상세·편집 창을 열어 둔 채
       다른 화면으로 넘어갔을 때 이전 화면의 창이 그대로 덮여 있던 문제. */
    if (!sameRoute && lastRouteRaw !== null && UI.isModalOpen()) UI.closeAll();

    /* 가입이 거부된(rejected) 계정 — 앱 전체를 막지는 않는다. 홈·급식·시간표·학사일정·공지 같은
       공개 화면은 그대로 쓰고, 우산·인권 Ask·커뮤니티처럼 승인된 재학생만 쓰는 기능만
       각 화면에서 rejectedScreen 으로 막는다(views/community.js·views/student.js). */

    /* 선생님은 앱을 열자마자 학생 홈이 아니라 선생님 홈에서 시작한다. */
    if (route.name === "home" && store.isTeacher() && me && me.status === "approved") {
      S.router.go("teacher-home", { replace: true });
      return;
    }

    /* 선생님은 학생회 홈(공간 전환 지점)으로 들어가지 않는다 — 선생님 홈으로 돌려보낸다.
       결재함·메시지처럼 선생님이 쓰는 화면은 그대로 열린다. */
    if (route.name === "council" && !route.param && store.isTeacher() && me && me.status === "approved") {
      S.router.go("teacher-home", { replace: true });
      return;
    }

    /* 선생님 전용 화면 — 선생님 계정만 */
    if (TEACHER_ROUTES.includes(route.name) && !store.isTeacher()) {
      if ((!me || me.status !== "approved") && S.db && S.db.settled === false) {
        S.shell.render(h`<div class="card card-pad">${UI.empty("lock", "확인 중이에요", "로그인 상태를 확인하고 있어요. 잠시만 기다려 주세요.")}</div>`,
          { active: route.name, tabScreen: false });
        return;
      }
      if (!me || me.status !== "approved") {
        S.ui.nextRoute = route.raw;
        S.router.go("login", { replace: true });
      } else {
        UI.toast("선생님 계정만 열 수 있어요", "warn");
        S.router.go(store.isCouncilMember() ? "council" : "home", { replace: true });
      }
      return;
    }

    /* 학생 홈에 새로 들어오면 배너는 늘 1번(인사 · 시험 D-Day)부터 시작한다. */
    if (!sameRoute && route.name === "home") S.ui.heroIndex = 0;
    /* 급식은 들어올 때마다 오늘(이번 주)로, 학사일정은 필터를 전체·월간으로 연다.
       지난번에 고른 주/요일·필터가 남아 엉뚱한 날이나 빈 달력이 열리던 문제. */
    if (!sameRoute && route.name === "meals") {
      S.ui.mealWeek = 0;
      S.ui.mealSel = "";
    }
    if (!sameRoute && route.name === "calendar") {
      S.ui.calCategory = "전체";
      S.ui.calView = "month";
    }

    /* #/pending — 가입 신청 직후의 “승인 대기” 화면. 대기(pending) 계정만 열린다.
       비로그인은 로그인으로, 승인된 계정은 자기 홈으로 돌린다(빈 화면이 열리지 않게). */
    if (route.name === "pending") {
      if (!me && S.db && S.db.settled === false) {
        S.shell.render(h`<div class="card card-pad">${UI.empty("lock", "확인 중이에요", "로그인 상태를 확인하고 있어요. 잠시만 기다려 주세요.")}</div>`,
          { active: route.name, tabScreen: false });
        return;
      }
      if (!me || me.status === "rejected") {
        S.ui.nextRoute = "pending";
        S.router.go("login", { replace: true });
        return;
      }
      if (me.status === "approved") {
        S.router.go(store.isTeacher() ? "teacher-home" : "home", { replace: true });
        return;
      }
    }

    /* #/messages — 방을 고르지 않고 들어오면 기본 방(전체 공지)을 연다. */
    if (route.name === "messages" && !route.param) {
      const ch = store.defaultChannel ? store.defaultChannel() : null;
      S.router.go("messages/" + (ch?.id || "general"), { replace: true });
      return;
    }

    /* 재학생 전용 화면(우산·인권 Ask·커뮤니티)로 비로그인 상태에서 바로 들어왔으면
       로그인 뒤 이 화면으로 돌아오게 적어 둔다(학생회실 앞 QR → #/umbrella). */
    if (APPROVED_ROUTES.includes(route.name) && !me) S.ui.nextRoute = route.raw;

    /* 재학생 전용 화면(우산·인권 Ask·커뮤니티) — 앱을 켠 직후 인증 확인 전에는
       게스트로 단정하지 않고 잠깐 기다린다(로그인 사용자에게 "로그인 필요"가 스쳤다 사라지던 문제). */
    if (APPROVED_ROUTES.includes(route.name) && !me && S.db && S.db.settled === false) {
      S.shell.render(h`<div class="card card-pad">${UI.empty("lock", "확인 중이에요", "로그인 상태를 확인하고 있어요. 잠시만 기다려 주세요.")}</div>`,
        { active: route.name, tabScreen: false });
      return;
    }

    /* 학생회 전용 화면 진입: 로그인 + 승인 + 학생회 소속 필요 */
    if (COUNCIL_ROUTES.includes(route.name) && (!me || me.status !== "approved" || !store.isCouncilMember())) {
      /* 앱을 켠 직후(인증 상태 확인 전)에는 로그인으로 밀어내지 않고 잠깐 기다린다. */
      if ((!me || me.status !== "approved") && S.db && S.db.settled === false) {
        S.shell.render(h`<div class="card card-pad">${UI.empty("lock", "확인 중이에요", "로그인 상태를 확인하고 있어요. 잠시만 기다려 주세요.")}</div>`,
          { active: route.name, tabScreen: false });
        return;
      }
      if (!me || me.status !== "approved") {
        S.ui.nextRoute = route.raw;
        S.router.go("login", { replace: true });
      } else {
        UI.toast("학생회 임원만 열 수 있는 공간이에요", "warn");
        S.router.go("home", { replace: true });
      }
      return;
    }

    /* 화면 하나가 예외로 죽어도 이전 화면에 멈춰 있지 않게 — 새 화면으로 넘어가고,
       그 자리에 안내 카드와 “다시 불러오기”를 보여 준다. */
    let content;
    try {
      content = viewFor(route);
    } catch (err) {
      console.error(err);
      content = h`${UI.pageHead({ title: "화면을 여는 중 문제가 생겼어요", sub: "잠시 후 다시 불러와 주세요." })}
        <div class="card card-pad">${UI.empty("alert", "불러오지 못했어요", "이 화면을 그리는 중 오류가 났어요. 다시 불러오면 대부분 해결됩니다.", `<button class="btn btn-secondary" data-action="reload-data">다시 불러오기</button>`)}</div>`;
    }
    if (content == null) return;

    /* 같은 화면을 다시 그릴 때 내용이 하나도 안 바뀌었으면 DOM을 건드리지 않는다.
       (메시지·알림처럼 데이터가 자주 들어오는 화면에서 통째로 다시 그리며
        로고·헤더까지 깜박이고 스크롤이 튀는 것을 막는다) */
    const tabScreenNow = isAuthScreen ? false : S.shell.isTabScreen(route);
    /* h`` 는 String 객체를 돌려주므로 값으로 비교한다. 드로어(사이드바) 열림처럼
       내용 밖 껍데기 상태가 바뀌는 경우도 함께 본다. */
    const contentStr = String(content) + (S.ui.drawerOpen ? "|drawer" : "|");
    if (sameRoute && contentStr === lastContent && tabScreenNow === lastTabScreen) {
      /* 화면을 그리지 않아도 예약된 후처리(모달 열기 등)는 그대로 실행한다. */
      const pending = S.app.afterFns.splice(0);
      pending.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
      return;
    }
    lastContent = contentStr;
    lastTabScreen = tabScreenNow;

    if (isAuthScreen) {
      document.body.classList.add("auth-mode");
      app.className = "auth-shell";
      app.innerHTML = content;
    } else {
      document.body.classList.remove("auth-mode");
      const active = route.name === "dept" ? (route.param || "") : route.name === "admin" ? "admin" : route.name;
      const tabScreen = tabScreenNow;
      S.shell.render(content, { active: route.name === "home" ? "home" : active, tabScreen, animate: !sameRoute });
      document.body.classList.toggle("subbar-mode", !tabScreen);
    }

    document.title = `${TITLES[route.name] || "서울미술고등학교+"} · 서울미술고등학교 학생회`;
    document.body.dataset.appscreen = ["home", "community", "notices", "timetable", "teacher-home"].includes(route.name) ? route.name : "";
    /* 학생회 공간에서는 워크스페이스 테마(소프트 딥 인디고).
       선생님은 학생회 공간의 화면을 열어도 밝은 선생님 톤을 유지한다
       (선생님 홈 · 아침선도 · 급식선도와 같은 흰 배경). */
    document.body.classList.toggle("council-mode", COUNCIL_ROUTES.includes(route.name) && !store.isTeacher());

    /* 학생 홈 — 중요 공지 배너 자동 넘김 (4.5초, 마우스를 올리거나 손가락이 닿으면 멈춤) */
    if (S.ui.heroTimer) {
      clearInterval(S.ui.heroTimer);
      S.ui.heroTimer = null;
    }
    if (route.name === "home") {
      const heroItems = S.views.heroList().items;
      if (heroItems.length > 1) {
        S.ui.heroTimer = setInterval(() => {
          if (S.ui.heroPaused || S.router.current().name !== "home") return;
          const el = document.querySelector(".hero-news");
          if (el && el.matches(":hover")) return;
          S.ui.heroIndex = ((S.ui.heroIndex || 0) + 1) % heroItems.length;
          S.views.heroRefresh();
        }, 4500);
      }
    }
    lastRouteRaw = route.raw;

    if (!sameRoute) window.scrollTo({ top: 0, behavior: "auto" });
    else window.scrollTo({ top: scrollY, behavior: "auto" });

    if (route.name === "messages") {
      const body = U.byId("chatBody");
      if (body) body.scrollTop = body.scrollHeight;
    }

    /* 홈 배너에서 넘어온 공지 — 공지사항 화면에서 그 공지의 상세를 바로 연다 */
    if (route.name === "notices" && S.ui.pendingNotice) {
      const pendingId = S.ui.pendingNotice;
      S.ui.pendingNotice = null;
      S.app.after(() => S.views.noticeModal(pendingId));
    }

    const queue = S.app.afterFns.splice(0);
    queue.forEach((fn) => {
      try { fn(); } catch (e) { console.error(e); }
    });

    maybeAutoUmbrellaReminders(route);
    ensureTimetableFor(route);
  }

  /* 시간표 화면 — 지금 고른 학급 자료가 없으면 그 학급으로 한 번 받아 온다.
     로그인 전에 기본 학급(1학년 1반)으로 받아 둔 자료가 남아 있으면
     화면이 “불러오는 중”에 머물던 문제를 막는다(학급이 바뀔 때만 요청). */
  let ttSyncKey = null;
  let ttSyncing = false;
  function ensureTimetableFor(route) {
    if (!route || route.name !== "timetable" || !S.neis || !S.neis.syncTimetable) return;
    if (S.db && S.db.settled === false) return;
    if (store.isDemoTimetable()) { ttSyncKey = null; return; }
    const pref = store.timetablePref();
    const key = pref.grade + "-" + pref.cls;
    if (ttSyncing || ttSyncKey === key) return;
    ttSyncKey = key;
    ttSyncing = true;
    Promise.resolve(S.neis.syncTimetable(pref.grade, pref.cls, { silent: true }))
      .catch(() => {})
      .finally(() => { ttSyncing = false; });
  }

  /* 선도부·회장단·관리자가 우산/선도 화면을 열면 — 오늘 아직 독촉을 안 보낸
     반납일·연체 건이 있을 때 한 번만 자동 발송한다.
     (같은 날 중복은 push.js가 lastRemindedYmd로 막고, 화면을 다시 그려도 하루 한 번) */
  function maybeAutoUmbrellaReminders(route) {
    if (!S.push || !S.push.autoUmbrellaReminders) return;
    if (!route || !store.canManageUmbrella()) return;
    const onUmbrellaScreen =
      route.name === "umbrella" ||
      route.name === "council" ||
      (route.name === "dept" && route.param === "seondo");
    if (!onUmbrellaScreen) return;
    /* 승인 명단·구독 정보가 아직 안 들어왔으면 다음 그릴 때로 미룬다 */
    if (S.db && S.db.settled === false) return;
    if (!Array.isArray(store.state.users) || !store.state.users.length) return;
    S.push.autoUmbrellaReminders()
      .then((r) => {
        if (r && r.sent > 0) S.app.refresh();
      })
      .catch(() => {});
  }

  S.app = {
    afterFns: [],
    after(fn) { S.app.afterFns.push(fn); },
    refresh({ focus } = {}) {
      const scrollY = window.scrollY;
      render();
      window.scrollTo({ top: scrollY, behavior: "auto" });
      if (focus) {
        const el = U.byId(focus);
        if (el) {
          el.focus();
          if (el.setSelectionRange) {
            const len = el.value.length;
            el.setSelectionRange(len, len);
          }
        }
      }
    },
    go(path) { S.router.go(path); },
    render,
  };

  /* ============================================================
     액션
     ============================================================ */
  const A = (S.actions = {});

  /* 재학생 전용 기능(우산·인권 Ask·커뮤니티)의 동작 앞 공통 확인.
     화면은 가려져 있어도 버튼·주소로 동작이 불릴 수 있으므로 저장 직전에 한 번 더 본다. */
  function requireApproved(feature) {
    if (store.isApprovedUser()) return true;
    const me = store.me();
    UI.toast(!me ? `재학생 로그인 후 ${feature}을(를) 쓸 수 있어요`
      : me.status === "rejected" ? `가입이 승인되지 않아 ${feature}을(를) 쓸 수 없어요`
      : `승인되면 ${feature}을(를) 쓸 수 있어요`, "warn");
    return false;
  }

  /* ── 공통 ─────────────────────────────────────────────── */
  A["account-menu"] = (arg, el) => S.shell.accountMenu(el);
  A["notices-menu"] = (arg, el) => S.shell.noticesMenu(el);
  /* 프로필 알약 — 학생회 임원만. 먼저 알약이 미끄러지고, 그 다음 공간을 바꾼다. */
  A["space-toggle"] = (arg, el) => {
    if (!el || el.dataset.busy) return;
    const onCouncil = el.getAttribute("data-mode") === "council";
    el.dataset.busy = "1";
    el.classList.toggle("is-on", !onCouncil);
    el.setAttribute("aria-checked", onCouncil ? "false" : "true");
    setTimeout(() => S.router.go(onCouncil ? "home" : "council"), 300);
  };
  A["sports-export"] = () => UI.toast("진행표는 인쇄로 저장할 수 있어요");
  /* 메시지방이 비어 보이거나 동기화가 멈춘 느낌일 때 — Firestore에서 다시 읽어 온다. */
  A["reload-data"] = () => {
    if (S.db && S.db.reload) S.db.reload();
    S.app.refresh();
    UI.toast("최신 상태로 다시 불러왔어요");
  };

  /* ── 체육부 — 진행 보고서 (작성 · 결재 · 파일 내보내기) ── */
  function readReportForm() {
    const val = (id) => (U.byId(id)?.value || "").trim();
    const collect = (attr) => {
      const out = [];
      U.qsa(`[${attr}]`).forEach((el) => {
        const [idx, key] = String(el.getAttribute(attr)).split("|");
        const i = Number(idx);
        out[i] = out[i] || {};
        out[i][key] = el.value.trim();
      });
      return out.filter(Boolean);
    };
    return {
      title: val("srTitle"),
      place: val("srPlace"),
      date: val("srDate"),
      endDate: val("srEnd"),
      teacher: val("srTeacher"),
      safety: val("srSafety"),
      staff: val("srStaff"),
      items: val("srItems"),
      order: collect("data-sro"),
      events: collect("data-sre"),
    };
  }
  const reportFile = (rep, ext) => String(rep.title || "체육대회 운영 보고서").replace(/[\\/:*?"<>|]/g, "-") + ext;
  A["sports-report-select"] = (arg) => {
    if (!store.sportsReport(arg)) return;
    S.ui.sportsReportId = arg;
    S.router.go(`dept/sports/${arg}`);
  };
  /* 결재함에서 그 보고서를 골라 보고서 화면으로 바로 간다. */
  A["sports-report-open"] = (arg) => {
    if (!store.sportsReport(arg)) return UI.toast("보고서를 찾을 수 없어요", "warn");
    S.ui.sportsReportId = arg;
    S.router.go(`dept/sports/${arg}`);
  };
  A["sports-report-new"] = () => {
    const rep = store.addSportsReport();
    S.ui.sportsReportId = rep.id;
    S.router.go(`dept/sports/${rep.id}`);
    S.app.refresh();
    UI.toast("진행표·종목·준비물을 불러와 보고서를 만들었어요");
  };
  A["sports-report-save"] = (arg) => {
    if (!store.sportsReport(arg)) return;
    store.saveSportsReport(arg, readReportForm());
    S.app.refresh();
    UI.toast("보고서를 저장했어요");
  };
  A["sports-report-submit"] = (arg) => {
    const rep = store.sportsReport(arg);
    if (!rep) return;
    if (U.byId("srTitle")) store.saveSportsReport(arg, readReportForm());
    UI.confirm({
      title: "선생님께 보고서를 제출할까요?",
      desc: "제출하면 결재함으로 올라갑니다. 승인 전까지는 다시 고칠 수 있어요.",
      confirmLabel: "제출",
      onConfirm() {
        store.submitSportsReport(arg);
        pushSubmitted("sports", rep);
        S.app.refresh();
        UI.toast("선생님께 제출했어요");
      },
    });
  };
  A["sports-report-add-order"] = (arg) => {
    const rep = store.sportsReport(arg);
    if (!rep) return;
    /* 저장 전에 적어 둔 값도 함께 살린다(자동 저장 전에 ＋를 눌러도 잃지 않게) */
    const base = U.byId("srTitle") ? readReportForm() : rep;
    store.saveSportsReport(arg, Object.assign({}, base, { order: [...(base.order || []), { time: "", title: "", place: "", owner: "" }] }));
    S.app.refresh();
  };
  A["sports-report-add-event"] = (arg) => {
    const rep = store.sportsReport(arg);
    if (!rep) return;
    const base = U.byId("srTitle") ? readReportForm() : rep;
    store.saveSportsReport(arg, Object.assign({}, base, { events: [...(base.events || []), { name: "", rule: "", place: "", staff: "" }] }));
    S.app.refresh();
  };
  /* ── 진행 보고서 줄·종목·보고서 삭제 ─────────────────── */
  A["sports-report-del-order"] = (arg) => {
    const [id, idx] = String(arg).split("|");
    const rep = store.sportsReport(id);
    if (!rep) return;
    const base = U.byId("srTitle") ? readReportForm() : rep;
    store.saveSportsReport(id, Object.assign({}, base, { order: (base.order || []).filter((_, i) => i !== Number(idx)) }));
    S.app.refresh();
    UI.toast("진행 순서에서 지웠어요");
  };
  A["sports-report-del-event"] = (arg) => {
    const [id, idx] = String(arg).split("|");
    const rep = store.sportsReport(id);
    if (!rep) return;
    const base = U.byId("srTitle") ? readReportForm() : rep;
    store.saveSportsReport(id, Object.assign({}, base, { events: (base.events || []).filter((_, i) => i !== Number(idx)) }));
    S.app.refresh();
    UI.toast("종목에서 지웠어요");
  };
  A["sports-report-del"] = (arg) => {
    const rep = store.sportsReport(arg);
    if (!rep) return;
    if (!store.canRemoveSportsReport(rep)) return UI.toast("이 보고서를 지울 권한이 없어요", "warn");
    UI.confirm({
      title: "이 진행 보고서를 삭제할까요?",
      desc: `“${rep.title || "체육대회 운영 보고서"}” 와 결재 기록이 함께 사라집니다. 되돌릴 수 없어요.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.removeSportsReportSafe(rep.id);
        if (ok) S.router.go("dept/sports/report");
        S.app.refresh();
        UI.toast(ok ? "보고서를 삭제했어요" : "보고서를 삭제하지 못했어요", ok ? undefined : "warn");
      },
    });
  };
  /* 인쇄 / PDF — 화면 전체가 아니라 “체육대회 진행 보고서” 한 장만 A4로 인쇄한다.
     기획안·결재함과 같은 방식(is-print-doc + doc-print-sheet)을 쓴다.
     작성 중이면 아직 저장하지 않은 입력값도 그대로 반영한다. */
  A["sports-report-print"] = (arg) => {
    const id = arg || S.ui.sportsReportId;
    const rep = id ? store.sportsReport(id) : null;
    if (!rep) return UI.toast("인쇄할 보고서를 찾을 수 없어요", "warn");
    if (U.byId("srTitle")) store.saveSportsReport(id, readReportForm());
    openDocPrintSheet("sports", id);
    UI.toast("인쇄 창에서 'PDF로 저장'을 고르면 파일로 받을 수 있어요");
    setTimeout(() => A["doc-print-run"](), 350);
  };
  A["sports-report-html"] = (arg) => {
    const rep = store.sportsReport(arg);
    if (!rep) return;
    S.downloadFile(reportFile(rep, ".html"), S.reportHtml(rep), "text/html;charset=utf-8");
    UI.toast("바로 열 수 있는 보고서 파일을 내려받았어요");
  };
  A["sports-report-csv"] = (arg) => {
    const rep = store.sportsReport(arg);
    if (!rep) return;
    S.downloadFile(reportFile(rep, ".csv"), S.reportCsv(rep), "text/csv;charset=utf-8");
    UI.toast("표(.csv)로 내려받았어요");
  };
  A["sports-report-review"] = (arg) => {
    const rep = store.sportsReport(arg);
    if (!rep) return;
    UI.modal({
      title: `${rep.title} 결재`,
      desc: "체육대회 운영 계획을 확인하고 승인하거나 수정을 요청합니다.",
      size: "modal-lg",
      body: h`
        <div class="review-meta">${[U.dateLabel(rep.date), rep.place, "담당교사 " + (rep.teacher || "—")].filter((t) => String(t || "").trim()).join(" · ")}</div>
        <div class="callout mt-12">${icon("info")}<div>진행 순서 ${(rep.order || []).length}줄 · 종목 ${(rep.events || []).length}개 · 안전 대책이 적혀 있습니다.</div></div>
        <div class="field mt-16">
          <label class="label" for="srepReviewText">피드백 <span class="faint" style="font-weight:500">(수정 요청 시 필수 · 승인 시 선택)</span></label>
          <textarea class="textarea" id="srepReviewText" placeholder="예: 우천 시 축소 운영 인원을 보완해 주세요."></textarea>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn btn-secondary" data-action="sports-report-review-save" data-arg="${rep.id}|revision">수정 요청</button>
        <button class="btn" data-action="sports-report-review-save" data-arg="${rep.id}|approved">승인</button>`,
    });
  };
  A["sports-report-review-save"] = (arg) => {
    const [id, decision] = String(arg).split("|");
    const text = (U.byId("srepReviewText")?.value || "").trim();
    /* 수정 요청일 때만 피드백을 필수로 — 승인은 바로 된다. */
    if (decision !== "approved" && !text) return UI.toast("수정 요청에는 피드백을 남겨 주세요", "warn");
    store.reviewSportsReport(id, decision, text);
    const reviewedReport = store.sportsReport(id);
    if (reviewedReport) pushReviewed("sports", reviewedReport, decision, text, `/dept/sports/${reviewedReport.id}`);
    UI.closeModal();
    S.app.refresh();
    UI.toast(decision === "approved" ? "보고서를 승인했어요" : "수정 요청을 보냈어요");
  };
  A["open-drawer"] = () => { S.ui.drawerOpen = true; S.app.refresh(); };
  A["close-drawer"] = () => { S.ui.drawerOpen = false; S.app.refresh(); };
  /* 서브 헤더 “← 뒤로가기” — 이전 화면으로, 기록이 없으면 상위 화면으로 */
  A["nav-back"] = () => {
    const route = S.router.parse();
    const parent = S.shell.parentPath(route);
    if (window.history.length > 1) window.history.back();
    else S.router.go(parent);
  };
  A["goto-login"] = () => { UI.closeMenu(); S.ui.authStep = "signin"; S.router.go("login"); };
  A.logout = async () => {
    UI.closeMenu();
    /* 같이 쓰는 기기에서 로그아웃하면 이 기기 푸시 구독도 계정에서 뗀다 */
    if (S.push) await S.push.forgetDevice();
    store.logout();
    S.ui.authStep = "signin";
    UI.toast("로그아웃했어요");
    S.router.go("home");
    S.app.refresh();
  };
  A.profile = () => {
    UI.closeMenu();
    const me = store.me();
    if (!me) return;
    const dept = store.deptOf(me);
    const kind = store.roleKind(me);
    /* 학번 계정은 내부에서 만든 주소(@seoulart.local)를 보여 주지 않는다. */
    const mail = String(me.email || "");
    const showMail = mail && !/@seoulart\.local$/i.test(mail);
    UI.modal({
      title: me.name,
      desc: kind === "student" ? "재학생" : store.roleDisplay(me),
      body: h`
        <div class="row gap-12">
          ${UI.avatar(me, "avatar-xl")}
          <div class="grow">
            <div class="strong">${me.name}</div>
            ${showMail ? h`<div class="faint" style="font-size:11.5px">${mail}</div>` : ""}
            <div class="row gap-6 mt-8">${UI.badge(me.status)}${dept ? UI.deptChip(dept) : ""}</div>
          </div>
        </div>
        <div class="mt-16">
          ${UI.kv("학번", me.studentId || "—")}
          ${kind === "student" ? "" : UI.kv("부서", dept?.name || "—")}
          ${kind === "student" || !me.position ? "" : UI.kv("직책", me.position)}
          ${UI.kv("권한", store.roleLabel(me.role))}
          ${UI.kv("가입일", me.joinedAt || "—")}
        </div>
        <div class="callout mt-12">${icon("lock")}<div>부서와 권한은 학생회 부장단·선생님이 바꿀 수 있어요.</div></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button><button class="btn" data-action="logout">로그아웃</button>`,
    });
  };
  A["student-profile"] = () => { UI.closeMenu(); S.views.studentProfileModal(); };
  A["student-profile-save"] = () => {
    const me = store.me();
    const name = U.byId("spName")?.value.trim();
    if (!name) return UI.toast("이름을 입력해 주세요", "warn");
    if (!me) return UI.toast("로그인하면 학생 정보를 저장할 수 있어요", "warn");
    /* 이름은 계정과 개인 문서 양쪽에 남긴다(가입 승인 때 명렬표와 대조하는 이름).
       학번은 계정에 묶인 값이라 화면에서 바꿀 수 없다.
       학년·반은 학번에서 계산해 개인 문서에 함께 적어 둔다(예전 문서를 읽는 곳이 있어도 어그러지지 않게). */
    const parsed = U.parseStudentId(me.studentId);
    if (me.name !== name) store.updateUser(me.id, { name });
    store.setStudent({
      name,
      studentId: me.studentId || "",
      className: parsed ? parsed.label : "",
      grade: parsed ? `${parsed.grade}학년` : "",
    });
    UI.closeModal();
    UI.toast("학생 정보를 저장했어요");
    S.app.refresh();
  };
  A["mode-info"] = () => {
    const u = S.db && S.db.account ? S.db.account() : null;
    const me = store.me();
    UI.modal({
      title: "데이터 연결 상태",
      desc: "서울미술고등학교+는 Firebase(sgms-cdd40)와 실시간으로 연결되어 있습니다.",
      body: h`
        <div class="row gap-10" style="justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)">
          <div><div class="strong" style="font-size:13px">Cloud Firestore</div><div class="faint" style="font-size:11px">v2_* 컬렉션 · 실시간 동기화</div></div>
          <span class="badge badge-ok">연결됨</span>
        </div>
        <div class="row gap-10" style="justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)">
          <div><div class="strong" style="font-size:13px">로그인</div><div class="faint" style="font-size:11px">${me ? me.studentId + " · " + me.name : u ? "가입 신청 필요" : "로그인하지 않음"}</div></div>
          <span class="badge ${me ? "badge-ok" : "badge-neutral"}">${me ? store.roleLabel(me.role) : "게스트"}</span>
        </div>
        <div class="row gap-10" style="justify-content:space-between;padding:10px 0">
          <div><div class="strong" style="font-size:13px">이미지 저장</div><div class="faint" style="font-size:11px">브라우저에서 350KB 이하로 압축해 문서에 저장</div></div>
          <span class="badge badge-info">Storage 미사용</span>
        </div>
        <div class="callout mt-12">${icon("lock")}<div>보안 규칙으로 보호되며, 학생 기록·예산·회의록은 학생회 승인 계정만 열람할 수 있습니다.</div></div>
        <div class="stack-16 mt-12">
          ${UI.kv("프로젝트", "sgms-cdd40")}
          ${UI.kv("요금제", "Firebase Spark")}
          ${UI.kv("호스팅", "GitHub Pages")}
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button>`,
    });
  };
  A["year-menu"] = (arg, el) => {
    const y = store.state.meta.viewYear;
    /* 학년도 목록은 해가 바뀌어도 그대로 쓰도록 지금 학년도 기준으로 만든다. */
    const thisYear = store.state.meta.currentYear || new Date().getFullYear();
    UI.menu(el, [
      { label: "학년도" },
      { text: `${thisYear + 1}학년도 · 자료 없음`, action: "year-future", icon: "calendar" },
      ...[thisYear, thisYear - 1, thisYear - 2].map((year) => ({
        text: year + "학년도" + (year < thisYear ? " · 아카이브" : ""),
        action: "year-set",
        arg: String(year),
        icon: year === y ? "check" : "calendar",
        active: year === y,
      })),
    ], { width: "180px" });
  };
  A["year-future"] = () => {
    UI.closeMenu();
    UI.toast(`${new Date().getFullYear() + 1}학년도 기록은 아직 없어요. 학년도가 바뀌면 새 기록이 여기에 쌓입니다.`);
  };
  A["year-set"] = (arg) => {
    UI.closeMenu();
    const thisYear = store.state.meta.currentYear || new Date().getFullYear();
    store.setYear(Number(arg));
    UI.toast(Number(arg) < thisYear ? `${arg}학년도 아카이브를 보고 있어요` : `${arg}학년도로 돌아왔어요`);
    S.app.refresh();
  };
  A["year-current"] = () => {
    const thisYear = store.state.meta.currentYear || new Date().getFullYear();
    store.setYear(thisYear);
    S.app.refresh();
    UI.toast(`${thisYear}학년도로 돌아왔어요`);
  };

  /* ── 네비게이션 탭 ───────────────────────────────────── */
  A["teacher-tab"] = (arg) => S.router.go(`teacher/${arg}`);  /* ── 회장단 · 전 부서 제출물 ─────────────────────────── */
  const subFilter = () => (S.ui.submissionFilter = S.ui.submissionFilter || { dept: "all", kind: "all", status: "all" });
  A["submission-dept"] = (arg) => {
    subFilter().dept = arg || "all";
    S.app.refresh();
  };
  A["submission-kind"] = (arg) => {
    const f = subFilter();
    f.kind = f.kind === arg ? "all" : arg || "all";
    S.app.refresh();
  };
  A["submission-reset"] = () => {
    S.ui.submissionFilter = { dept: "all", kind: "all", status: "all" };
    S.app.refresh();
  };
  A["submission-open"] = (arg) => {
    const [kind, id] = String(arg).split("|");
    S.views.submissionModal(kind, id);
  };
  A["submission-note-save"] = (arg) => {
    const [kind, id] = String(arg).split("|");
    if (!store.canReviewSubmissions()) return UI.toast("검토 의견은 관리자만 남길 수 있어요", "warn");
    const text = (U.byId("subNote")?.value || "").trim();
    if (!text) return UI.toast("의견을 입력해 주세요", "warn");
    store.addSubmissionNote(kind, id, text);
    UI.closeModal();
    S.app.refresh();
    UI.toast("검토 의견을 남겼어요");
  };
  /* 인쇄 · PDF — 그 문서 화면으로 가서 인쇄한다(포스터는 인쇄용 한 장으로). */
  const printPosterSheet = (id) => {
    const p = store.poster(id);
    if (!p) return;
    UI.modal({
      title: p.title,
      desc: "인쇄 창에서 'PDF로 저장'을 고르면 파일로 받을 수 있어요.",
      className: "poster-print-modal",
      body: h`<div class="poster-print-sheet">${p.image ? h`<img src="${p.image}" alt="${p.title}">` : S.posterArt(p)}</div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <button class="btn" data-action="poster-print-run">${icon("file")} 인쇄 / PDF</button>`,
    });
  };
  A["submission-print"] = (arg) => {
    const [kind, id] = String(arg).split("|");
    if (!store.submission(kind, id)) return;
    if (kind === "poster") return printPosterSheet(id);
    UI.closeModal();
    if (kind === "proposal") S.router.go(`dept/planning/${id}`);
    else if (kind === "sports") {
      S.ui.sportsReportId = id;
      S.router.go(`dept/sports/${id}`);
    } else if (kind === "order") {
      S.ui.orderReportId = id;
      S.router.go(`dept/budget/${id}`);
    }
    UI.toast("인쇄 창에서 'PDF로 저장'을 고를 수 있어요");
    setTimeout(() => window.print(), 700);
  };
  A["poster-print-run"] = () => {
    document.body.classList.add("is-print-poster");
    setTimeout(() => {
      window.print();
      document.body.classList.remove("is-print-poster");
    }, 120);
  };

  A["meal-tab"] = (arg) => { S.ui.mealTab = arg; S.app.refresh(); };
  /* 오늘의 급식 — 월~금 주간 스트립. “<” “>”는 주 단위로 옮기고,
     날짜를 누르면 그 날의 점심 카드가 바뀐다. */
  A["meal-week"] = (arg) => {
    const step = Number(arg) || 0;
    S.ui.mealWeek = (Number(S.ui.mealWeek) || 0) + step;
    S.ui.mealSel = null;   /* 주가 바뀌면 그 주의 기본 날짜(오늘·월·금)로 맞춘다 */
    S.app.refresh();
  };
  A["meal-day"] = (arg) => {
    S.ui.mealSel = String(arg || "");
    S.app.refresh();
  };
  A["cal-view"] = (arg) => { S.ui.calView = arg; S.app.refresh(); };
  A["cal-day"] = (arg) => {
    S.ui.schedEdit = null;
    S.ui.schedDraft = null;
    S.ui.schedType = "council";
    S.views.dayScheduleModal(arg, { context: "student" });
  };
  A["cal-filter"] = (arg) => { S.ui.calCategory = arg; S.app.refresh(); };
  A["cal-month"] = (arg) => {
    const base = S.ui.calMonth || { year: new Date().getFullYear(), month: new Date().getMonth() };
    const d = new Date(base.year, base.month + Number(arg), 1);
    S.ui.calMonth = { year: d.getFullYear(), month: d.getMonth() };
    S.app.refresh();
  };
  A["cal-today"] = () => { S.ui.calMonth = null; S.app.refresh(); };
  A["promo-month"] = (arg) => {
    const base = S.ui.promoMonth || { year: new Date().getFullYear(), month: new Date().getMonth() };
    const d = new Date(base.year, base.month + Number(arg), 1);
    S.ui.promoMonth = { year: d.getFullYear(), month: d.getMonth() };
    S.app.refresh();
  };
  A["promo-channel"] = (arg) => { S.ui.promoChannel = arg; S.app.refresh(); };
  A["notice-filter"] = (arg) => { S.ui.noticeFilter = arg; S.app.refresh(); };
  A["ask-filter"] = (arg) => { S.ui.askFilter = arg; S.app.refresh(); };
  A["sports-year"] = (arg) => { S.ui.sportsYear = Number(arg); S.app.refresh(); };
  A["archive-year"] = (arg) => { S.ui.archiveFilters.year = arg; S.app.refresh(); };
  A["archive-dept"] = (arg) => { S.ui.archiveFilters.dept = arg; S.app.refresh(); };
  A["archive-type"] = (arg) => { S.ui.archiveFilters.type = arg; S.app.refresh(); };
  A["archive-open"] = () => S.router.go("archive");
  A["set-year"] = (arg) => { store.setYear(Number(arg)); S.app.refresh(); };

  /* ── 학생회 일정 — 달력에서 날짜를 골라 등록·수정·삭제 ── */
  function activeMonthDate() {
    const c = S.ui.csMonth;
    const now = new Date();
    if (!c) return U.ymd(now);
    const day = c.year === now.getFullYear() && c.month === now.getMonth() ? now.getDate() : 1;
    return U.ymd(new Date(c.year, c.month, day));
  }
  /* ── 일정 날짜 창(통합) — 학사일정 · 학생회 일정 등록·수정·삭제 ── */
  function openSchedDay(dateKey, { edit = null, type = null } = {}) {
    if (edit === null) S.ui.schedEdit = null;
    else S.ui.schedEdit = edit;
    S.ui.schedDraft = null;
    if (type) S.ui.schedType = type;
    else if (!edit) S.ui.schedType = "council";
    S.views.dayScheduleModal(dateKey, { context: "council" });
  }
  function captureSchedDraft() {
    const val = (id) => U.byId(id)?.value || "";
    S.ui.schedDraft = {
      title: val("schTitle"),
      time: val("schTime"),
      place: val("schPlace"),
      owner: val("schOwner"),
      memo: val("schMemo"),
      start: val("schStart"),
      end: val("schEnd"),
      category: U.byId("schCategory")?.value || "",
    };
  }

  A["cs-day"] = (arg) => openSchedDay(arg);
  A["cs-new"] = () => openSchedDay(activeMonthDate());
  A["sched-edit"] = (arg) => {
    const [kind, id] = String(arg).split("|");
    const ev = kind === "school" ? store.schoolEvent(id) : store.event(id);
    if (!ev) return;
    openSchedDay(kind === "school" ? String(ev.start).slice(0, 10) : ev.date, { edit: { kind, id }, type: kind });
  };
  A["sched-type"] = (arg) => {
    if (S.ui.schedType === arg) return;
    captureSchedDraft();
    S.ui.schedType = arg;
    S.views.dayScheduleModal(S.ui.schedDate || activeMonthDate(), { context: "council" });
  };
  A["sched-cancel"] = () => {
    const date = S.ui.schedDate || activeMonthDate();
    S.ui.schedEdit = null;
    S.ui.schedDraft = null;
    S.views.dayScheduleModal(date, { context: "council" });
  };
  A["sched-save"] = (dateKey) => {
    const val = (id) => (U.byId(id)?.value || "").trim();
    const title = val("schTitle");
    if (!title) return UI.toast("일정 제목을 입력해 주세요", "warn");
    /* 학사일정(나이스)은 학교 자료라 학생회 화면에서 고치지 않는다 — 학생회 일정만 저장한다. */
    const editing = S.ui.schedEdit;
    if (editing && editing.kind === "school") return UI.toast("학사일정은 학교 자료라 고칠 수 없어요", "warn");
    {
      const payload = {
        date: dateKey,
        title,
        time: val("schTime"),
        place: val("schPlace"),
        owner: val("schOwner"),
        memo: val("schMemo"),
      };
      if (editing && editing.kind === "council") store.updateEvent(editing.id, payload);
      else store.addEvent(payload);
      UI.toast(editing ? "일정을 수정했어요" : "일정을 등록했어요");
    }
    S.ui.schedEdit = null;
    S.ui.schedDraft = null;
    S.app.refresh();
    S.views.dayScheduleModal(dateKey, { context: "council" });
  };
  A["cs-save"] = (dateKey) => A["sched-save"](dateKey);
  A["cs-cancel-edit"] = () => A["sched-cancel"]();
  A["cs-edit"] = (arg) => A["sched-edit"](`council|${arg}`);
  A["sched-del"] = (arg) => {
    const [kind, id] = String(arg).split("|");
    if (kind === "school") return UI.toast("학사일정은 학교 자료라 삭제할 수 없어요", "warn");
    const ev = store.event(id);
    if (!ev) return;
    const date = kind === "school" ? String(ev.start).slice(0, 10) : ev.date;
    UI.confirm({
      title: kind === "school" ? "학사일정을 삭제할까요?" : "이 일정을 삭제할까요?",
      desc: `“${ev.title}” · ${U.dateLabel(date)}`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        if (kind === "school") store.removeSchoolEvent(id);
        else store.removeEvent(id);
        S.ui.schedEdit = null;
        S.ui.schedDraft = null;
        UI.toast("일정을 삭제했어요");
        S.app.refresh();
        S.views.dayScheduleModal(date, { context: "council" });
      },
    });
  };
  A["cs-del"] = (arg) => A["sched-del"](`council|${arg}`);
  A["cs-month"] = (arg) => {
    const c = S.ui.csMonth || { year: new Date().getFullYear(), month: new Date().getMonth() };
    const d = new Date(c.year, c.month + Number(arg), 1);
    S.ui.csMonth = { year: d.getFullYear(), month: d.getMonth() };
    S.app.refresh();
  };
  A["cs-today"] = () => {
    const n = new Date();
    S.ui.csMonth = { year: n.getFullYear(), month: n.getMonth() };
    S.app.refresh();
  };
  A["cs-jump"] = (arg) => {
    const d = new Date(arg + "T00:00:00");
    S.ui.csMonth = { year: d.getFullYear(), month: d.getMonth() };
    S.ui.csEditId = null;
    S.app.refresh();
    S.views.scheduleDayModal(arg);
  };

  /* ── 문예부 — 포스터 승인 요청 · 회의록 ───────────────── */
  A["poster-clear"] = () => {
    S.ui.posterDraft = null;
    S.app.refresh();
  };
  A["poster-create"] = () => {
    const title = (U.byId("psTitle")?.value || "").trim();
    if (!title) return UI.toast("포스터 제목을 입력해 주세요", "warn");
    const p = store.addPoster({
      title,
      event: (U.byId("psEvent")?.value || "").trim(),
      image: S.ui.posterDraft?.dataUrl || null,
      note: (U.byId("psNote")?.value || "").trim(),
    });
    store.submitPoster(p.id);
    pushSubmitted("poster", p);
    S.ui.posterDraft = null;
    UI.toast("포스터를 승인 요청했어요 · 선생님 승인 큐에 올라갑니다");
    S.app.refresh();
  };
  A["poster-submit"] = (arg) => {
    const poster = store.poster(arg);
    store.submitPoster(arg);
    if (poster) pushSubmitted("poster", poster);
    UI.toast("승인 요청했어요");
    S.app.refresh();
  };
  A["poster-review"] = (arg) => {
    if (!store.canReviewPoster()) return UI.toast("포스터 승인은 선생님만 할 수 있어요", "warn");
    const [id, mode] = String(arg).split("|");
    if (mode === "ok") {
      store.reviewPoster(id, true, "승인했습니다.");
      const poster = store.poster(id);
      if (poster) pushReviewed("poster", poster, "approved", "", "/dept/arts/posters");
      UI.toast("포스터를 승인했어요");
      S.app.refresh();
      return;
    }
    UI.modal({
      title: "포스터 반려",
      desc: "무엇을 고쳐야 하는지 적어 주세요. 문예부 화면에 그대로 보입니다.",
      body: h`<div class="field"><label class="label" for="prNote">반려 사유</label>
        <textarea class="textarea" id="prNote" style="min-height:88px" placeholder="예: 행사 날짜가 빠졌어요. QR 여백도 확보해 주세요."></textarea></div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn btn-danger" data-action="poster-reject-save" data-arg="${id}">반려하기</button>`,
    });
  };
  A["poster-reject-save"] = (arg) => {
    if (!store.canReviewPoster()) return UI.toast("포스터 승인은 선생님만 할 수 있어요", "warn");
    const note = (U.byId("prNote")?.value || "").trim();
    store.reviewPoster(arg, false, note || "수정이 필요합니다.");
    const rejected = store.poster(arg);
    if (rejected) pushReviewed("poster", rejected, "revision", note || "수정이 필요합니다.", "/dept/arts/posters");
    UI.closeModal();
    UI.toast("포스터를 반려했어요");
    S.app.refresh();
  };
  A["poster-del"] = (arg) => {
    const p = store.poster(arg);
    if (!p) return;
    UI.confirm({
      title: "포스터를 삭제할까요?",
      desc: `“${p.title}” · 되돌릴 수 없어요.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        store.removePoster(arg);
        UI.toast("포스터를 삭제했어요");
        S.app.refresh();
      },
    });
  };
  /* 회의록 액션 인자 — "arts|mn1" / "mn1"(=문예부) / "exec|em1"(=회장단) */
  function parseMinuteArg(arg) {
    const s = String(arg || "");
    const i = s.indexOf("|");
    if (i === -1) return { kind: "arts", id: s };
    return { kind: s.slice(0, i) || "arts", id: s.slice(i + 1) };
  }
  A["minute-new"] = (arg) => S.views.minuteModal(null, arg || "arts");
  A["minute-edit"] = (arg) => {
    const { kind, id } = parseMinuteArg(arg);
    S.views.minuteModal(id, kind);
  };
  A["minute-save"] = (arg) => {
    const { kind, id } = parseMinuteArg(arg);
    const payload = {
      date: U.byId("mnDate")?.value || U.ymd(new Date()),
      attendees: (U.byId("mnAttendees")?.value || "").trim(),
      agenda: (U.byId("mnAgenda")?.value || "").trim(),
      decisions: (U.byId("mnDecisions")?.value || "").trim(),
      nextSteps: (U.byId("mnNext")?.value || "").trim(),
    };
    if (!payload.agenda && !payload.decisions) return UI.toast("안건이나 결정 사항을 적어 주세요", "warn");
    if (id) {
      store.updateMinuteOf(kind, id, payload);
      UI.toast("회의록을 저장했어요");
    } else {
      store.addMinuteOf(kind, payload);
      UI.toast("회의록을 남겼어요");
    }
    UI.closeModal();
    S.app.refresh();
  };
  A["minute-del"] = (arg) => {
    const { kind, id } = parseMinuteArg(arg);
    UI.confirm({
      title: "회의록을 삭제할까요?",
      desc: "되돌릴 수 없어요.",
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        store.removeMinuteOf(kind, id);
        UI.toast("회의록을 삭제했어요");
        S.app.refresh();
      },
    });
  };

  /* ── 인권부 — FAQ (작성·수정·삭제, 학생 화면에 바로 반영) ── */
  A["faq-new"] = () => {
    if (!store.canEdit("rights")) return UI.toast("인권부·선생님만 FAQ를 고칠 수 있어요", "warn");
    S.views.faqModal(null);
  };
  A["faq-edit"] = (arg) => {
    if (!store.canEdit("rights")) return UI.toast("인권부·선생님만 FAQ를 고칠 수 있어요", "warn");
    S.views.faqModal(arg);
  };
  A["faq-save"] = (arg) => {
    const payload = {
      q: (U.byId("fqQ")?.value || "").trim(),
      a: (U.byId("fqA")?.value || "").trim(),
      category: (U.byId("fqCat")?.value || "").trim() || "인권",
    };
    if (!payload.q) return UI.toast("질문을 적어 주세요", "warn");
    if (!payload.a) return UI.toast("답변을 적어 주세요", "warn");
    if (arg) store.updateFaq(arg, payload);
    else store.addFaq(payload);
    UI.closeModal();
    S.app.refresh();
    UI.toast(arg ? "FAQ를 저장했어요" : "FAQ를 올렸어요");
  };
  A["faq-del"] = (arg) => {
    const f = store.faq(arg);
    if (!f) return;
    UI.confirm({
      title: "FAQ를 삭제할까요?",
      desc: `‘${f.q}’ 질문과 답변이 학생 화면에서도 사라집니다.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        store.removeFaq(arg);
        S.app.refresh();
        UI.toast("FAQ를 삭제했어요");
      },
    });
  };
  A["faq-cat"] = (arg) => {
    S.ui.faqCat = arg || "전체";
    S.app.refresh();
  };

  /* ── 체육부 — 종목·대진·진행표·준비물 ─────────────────── */
  A["sports-info-edit"] = () => S.views.sportsInfoModal();
  A["sports-info-save"] = () => {
    const title = (U.byId("spTitle")?.value || "").trim();
    if (!title) return UI.toast("행사 이름을 입력해 주세요", "warn");
    store.updateSportsInfo({
      title,
      date: U.byId("spDate")?.value || U.ymd(new Date()),
      place: (U.byId("spPlace")?.value || "").trim(),
    });
    UI.closeModal();
    UI.toast("행사 정보를 저장했어요");
    S.app.refresh();
  };
  A["sports-add-sport"] = () => {
    const el = U.byId("sportName");
    const v = (el?.value || "").trim();
    if (!v) return UI.toast("종목 이름을 입력해 주세요", "warn");
    store.addSport(v);
    S.app.refresh({ focus: "sportName" });
  };
  A["sports-del-sport"] = (arg) => {
    store.removeSport(Number(arg));
    UI.toast("종목을 삭제했어요");
    S.app.refresh();
  };
  A["sports-add-team"] = () => {
    const v = (U.byId("teamName")?.value || "").trim();
    if (!v) return UI.toast("팀 이름을 입력해 주세요", "warn");
    store.addTeam(v);
    S.app.refresh({ focus: "teamName" });
  };
  A["sports-del-team"] = (arg) => {
    store.removeTeam(arg);
    UI.toast("팀을 삭제했어요");
    S.app.refresh();
  };
  A["sports-add-match"] = (arg) => {
    const m = store.addMatch(arg);
    UI.toast("경기를 추가했어요 · 눌러서 팀과 점수를 채워 주세요");
    S.app.refresh();
    if (m) S.views.sportsMatchModal(arg, m.id);
  };
  A["sports-match-edit"] = (arg) => {
    const [round, id] = String(arg).split("|");
    S.views.sportsMatchModal(round, id);
  };
  A["sports-match-save"] = (arg) => {
    const [round, id] = String(arg).split("|");
    store.updateMatch(round, id, {
      a: U.byId("smA")?.value || "",
      b: U.byId("smB")?.value || "",
      sa: U.byId("smSA")?.value || "",
      sb: U.byId("smSB")?.value || "",
      time: U.byId("smTime")?.value || "",
      court: U.byId("smCourt")?.value || "",
      win: U.byId("smWin")?.value || "",
    });
    UI.closeModal();
    UI.toast("경기를 저장했어요");
    S.app.refresh();
  };
  A["sports-match-del"] = (arg) => {
    const [round, id] = String(arg).split("|");
    store.removeMatch(round, id);
    UI.toast("경기를 삭제했어요");
    S.app.refresh();
  };
  A["sports-tl-new"] = () => S.views.sportsTimelineModal(null);
  A["sports-tl-edit"] = (arg) => S.views.sportsTimelineModal(arg);
  A["sports-tl-save"] = (arg) => {
    const payload = {
      time: U.byId("tlTime")?.value || "",
      title: U.byId("tlTitle")?.value || "",
      place: U.byId("tlPlace")?.value || "",
      owner: U.byId("tlOwner")?.value || "",
      status: U.byId("tlStatus")?.value || "planned",
    };
    if (!String(payload.title).trim()) return UI.toast("프로그램 이름을 입력해 주세요", "warn");
    if (arg) store.updateTimelineItem(arg, payload);
    else store.addTimelineItem(payload);
    UI.closeModal();
    UI.toast(arg ? "진행 항목을 저장했어요" : "진행 항목을 추가했어요");
    S.app.refresh();
  };
  A["sports-tl-del"] = (arg) => {
    store.removeTimelineItem(arg);
    UI.toast("진행 항목을 삭제했어요");
    S.app.refresh();
  };
  A["sports-ck-add"] = () => {
    const v = (U.byId("ckText")?.value || "").trim();
    if (!v) return UI.toast("준비물을 입력해 주세요", "warn");
    store.addChecklistItem(v);
    S.app.refresh({ focus: "ckText" });
  };
  A["sports-ck-toggle"] = (arg) => {
    store.toggleChecklistItem(arg);
    S.app.refresh();
  };
  A["sports-ck-del"] = (arg) => {
    store.removeChecklistItem(arg);
    S.app.refresh();
  };
  A["sports-archive"] = () => {
    const r = store.archiveSportsCurrent();
    if (!r) return UI.toast("이미 보관된 행사예요", "warn");
    UI.toast(`${r.year} ${r.title} 기록을 보관했어요`);
    S.app.refresh();
  };

  /* ── 홍보부 — 공지·홍보 작성 ──────────────────────────── */
  /* 공지 작성 → 푸시 발송 → 결과 안내(공지 작성 두 화면이 함께 쓴다) */
  function announceNotice(notice, baseText) {
    if (!notice) return;
    if (!S.push) return UI.toast(baseText);
    Promise.resolve(S.push.notifyNotice(notice))
      .then((res) => {
        if (res && res.sent > 0) UI.toast(`${baseText} · 알림 ${res.sent}대 발송`);
        else if (res && res.code === "no_subscribers") UI.toast(`${baseText} · 알림 받을 기기가 아직 없어요`);
        else if (res && (res.error || res.ok === false)) UI.toast(`${baseText} · 알림은 보내지 못했어요`, "warn");
        else UI.toast(baseText);
      })
      .catch(() => UI.toast(baseText));
  }

  A["promo-notice-create"] = () => {
    const title = (U.byId("pcTitle")?.value || "").trim();
    const body = (U.byId("pcBody")?.value || "").trim();
    if (!title) return UI.toast("공지 제목을 입력해 주세요", "warn");
    if (!body) return UI.toast("공지 내용을 입력해 주세요", "warn");
    const notice = store.addNotice({
      title,
      body,
      deptId: "promo",
      type: U.byId("pcType")?.value || "공지",
      pinned: !!U.byId("pcPin")?.checked,
      images: S.notice.images("pc"),
    });
    S.notice.reset("pc", []);
    S.notice.paint("pc");
    /* 일반 공지도 알림을 보낸다 — 올리면 잠금화면에 바로 울린다. */
    announceNotice(notice, "공지를 게시했어요");
    S.app.refresh();
  };

  /* ── 로그인 · 가입 ───────────────────────────────────── */
  A["auth-mode"] = (arg) => {
    S.ui.authMode = arg;
    /* 선택한 재학생/선생님 구분을 가입·로그인 사이에서 이어 준다. */
    if (arg === "signup") S.ui.signupType = S.ui.loginType === "teacher" ? "teacher" : "student";
    else if (arg === "login") S.ui.loginType = S.ui.signupType === "teacher" ? "teacher" : "student";
    S.ui.signupDraft = null;
    /* 로그인 칸에 적어 둔 선생님 이메일은 가입 신청서로 그대로 넘긴다. */
    const typed = (S.ui.loginDraft || {})[S.ui.loginType] || "";
    if (arg === "signup" && S.ui.signupType === "teacher" && typed) S.ui.signupDraft = { email: typed };
    S.router.go("welcome");
    S.app.refresh();
  };
  A["login-type"] = (arg) => {
    const el = U.byId("loginId");
    const prev = S.ui.loginType === "teacher" ? "teacher" : "student";
    S.ui.loginDraft = Object.assign({}, S.ui.loginDraft || {});
    if (el) S.ui.loginDraft[prev] = el.value;
    S.ui.loginType = arg === "teacher" ? "teacher" : "student";
    setFormError("loginError", "");
    S.app.refresh();
  };
  A["signup-type"] = (arg) => {
    captureSignupDraft();
    S.ui.signupType = arg === "teacher" ? "teacher" : "student";
    /* 로그인 화면으로 돌아갈 때도 같은 구분으로 보이게 */
    S.ui.loginType = S.ui.signupType;
    setFormError("signupError", "");
    S.app.refresh();
  };
  A["toggle-pw"] = (arg) => {
    const el = U.byId(arg);
    if (!el) return;
    el.type = el.type === "password" ? "text" : "password";
  };
  A["find-pw"] = () => {
    UI.modal({
      title: "비밀번호를 잊었어요",
      desc: "선생님은 이메일로 재설정 메일을 받을 수 있어요. 학생 계정은 학번으로 관리되어 메일을 보낼 수 없습니다.",
      body: h`
        <div class="field">
          <label class="label" for="fpEmail">교사 이메일</label>
          <input class="input" id="fpEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="teacher@example.com">
          <div class="helper">가입할 때 쓴 이메일로 재설정 링크를 보내 드립니다.</div>
        </div>
        <div class="login-error" id="fpError" role="alert"></div>
        <button class="btn btn-secondary btn-block" data-action="find-pw-send">재설정 메일 보내기</button>
        <div class="callout mt-12">${icon("info")}<div><b>학생(학번) 계정</b>은 담당 선생님 또는 학생회 부장단에게 <b>학번과 이름</b>을 알려 주세요. 확인 후 다시 가입 신청할 수 있도록 도와드립니다.</div></div>
        <div class="callout mt-8">${icon("lock")}<div>비밀번호는 Firebase Auth가 암호화해 보관하며, 학생회를 포함해 누구도 열람할 수 없습니다.</div></div>`,
      footer: `<button class="btn" data-modal-close="1">닫기</button>`,
    });
  };
  A["find-pw-send"] = async () => {
    const email = (U.byId("fpEmail")?.value || "").trim();
    setFormError("fpError", "");
    if (!isEmailLike(email)) return setFormError("fpError", "이메일 주소를 정확히 입력해 주세요.");
    if (!S.db || !S.db.sendPasswordReset) return setFormError("fpError", "연결을 준비하고 있어요. 잠시 후 다시 시도해 주세요.");
    const btn = document.querySelector('[data-action="find-pw-send"]');
    if (btn) { btn.disabled = true; btn.textContent = "보내는 중…"; }
    try {
      await S.db.sendPasswordReset(email);
      UI.toast(`${email}로 재설정 메일을 보냈어요`);
      UI.closeAll();
    } catch (err) {
      const code = err && err.code;
      if (code === "auth/user-not-found") {
        setFormError("fpError", "이 이메일로 가입된 계정이 없어요. 이메일을 확인하거나 회원가입 신청을 해 주세요.");
      } else if (code === "auth/invalid-email") {
        setFormError("fpError", "이메일 형식을 확인해 주세요.");
      } else {
        setFormError("fpError", S.db.errorMessage(err));
      }
    } finally {
      const b = document.querySelector('[data-action="find-pw-send"]');
      if (b) { b.disabled = false; b.textContent = "재설정 메일 보내기"; }
    }
  };
  A["verify-remove"] = () => {
    captureSignupDraft();
    S.ui.signupVerification = null;
    S.app.refresh();
  };
  /* ── 거부된 계정의 재신청 ─────────────────────────────── */
  A["reapply-open"] = () => {
    S.ui.reapplyPhoto = null;
    S.ui.reapplyFill = null;
    S.views.reapplyModal();
  };
  A["reapply-photo-remove"] = () => {
    S.ui.reapplyPhoto = null;
    S.views.reapplyModal();
  };
  A["reapply-submit"] = async () => {
    const me = store.me();
    if (!me || me.status !== "rejected") {
      UI.closeAll();
      return;
    }
    const name = (U.byId("reapplyName")?.value || "").trim();
    const note = (U.byId("reapplyNote")?.value || "").trim();
    const deptSel = U.byId("reapplyDept");
    const photo = S.ui.reapplyPhoto;
    const errBox = U.byId("reapplyError");
    const fail = (msg) => { if (errBox) errBox.textContent = msg; };
    const isTeacher = me.signupRole === "teacher";
    fail("");
    if (!name) return fail("이름을 입력해 주세요.");
    if (!isTeacher && !photo && !me.verification?.photo) {
      return fail("학생증(리로스쿨) 사진을 다시 등록해 주세요.");
    }
    const btn = document.querySelector('[data-action="reapply-submit"]');
    if (btn) { btn.disabled = true; btn.textContent = "보내는 중…"; }
    try {
      await store.reapply({
        name,
        note,
        requestedDept: deptSel ? (deptSel.value || null) : null,
        verification: photo ? {
          type: "idcard",
          photo: photo.dataUrl,
          uploadedAt: new Date().toISOString(),
          purged: false,
          fileName: photo.name || "camera.jpg",
          size: photo.bytes,
        } : null,
      });
      S.ui.reapplyPhoto = null;
      S.ui.reapplyFill = null;
      UI.closeAll();
      UI.toast("재신청을 접수했어요 · 학생회 승인을 기다려 주세요");
      S.app.refresh();
    } catch (err) {
      const code = err && (err.code || "");
      fail(/permission/i.test(code) || /permission/i.test((err && err.message) || "")
        ? "재신청을 저장하지 못했어요. 잠시 후 다시 시도하거나 학생회에 알려 주세요."
        : (S.db && S.db.errorMessage ? S.db.errorMessage(err) : "재신청을 보내지 못했어요."));
      if (btn) { btn.disabled = false; btn.textContent = "재신청 보내기"; }
    }
  };
  A["terms-open"] = (arg) => S.views.termsModal(arg);
  A["agree-toggle"] = (arg, el) => {
    captureSignupDraft();
    S.ui.signupAgree = S.ui.signupAgree || {};
    S.ui.signupAgree[arg] = !S.ui.signupAgree[arg];
    if (el) {
      el.classList.toggle("is-on", S.ui.signupAgree[arg]);
      el.setAttribute("aria-checked", S.ui.signupAgree[arg] ? "true" : "false");
    }
  };
  A["signup-council"] = (arg, el) => {
    captureSignupDraft();
    S.ui.signupCouncil = !S.ui.signupCouncil;
    if (!S.ui.signupCouncil) {
      S.ui.signupDraft = S.ui.signupDraft || {};
      S.ui.signupDraft.deptId = "";
    }
    S.app.refresh();
  };
  A["verify-view"] = (arg) => S.views.verificationModal(arg);
  A["verify-approve"] = (arg) => {
    const target = store.user(arg);
    if (!target) return;
    /* 교사 가입 승인 — 회장단·최고관리자·기존 교사만. 부서장은 교사 권한을 줄 수 없다. */
    if (target.signupRole === "teacher") {
      if (!store.canApproveTeacher()) {
        UI.closeAll();
        return UI.toast("선생님 가입 승인은 회장단·선생님만 할 수 있어요", "warn");
      }
      const t = store.approve(arg, { verifyOnly: true });
      if (!t) return UI.toast("승인하지 못했어요. 권한을 확인해 주세요.", "warn");
      notifyApproved(t, true);
      UI.closeAll();
      S.app.refresh();
      UI.toast(`${t.name} 선생님 가입을 승인했어요`);
      return;
    }
    /* 승인 버튼을 누른 순간에도 한 번 더 — 신청 이름이 명렬표와 다르거나 학번이 명렬표에 없으면
       담당자가 그 사실을 알고 승인하게 한다(카드의 경고를 놓쳤을 때를 대비). */
    const chk = store.rosterCheck(target);
    if (chk.state === "mismatch" || chk.state === "missing") {
      return UI.confirm({
        title: chk.state === "mismatch" ? "명렬표 이름과 달라요" : "명렬표에 없는 학번이에요",
        desc: chk.state === "mismatch"
          ? "신청한 이름과 명렬표 이름이 달라요. 명렬표를 확인하고 승인해 주세요."
          : "이 학번이 지금 명렬표에 없어요. 학번이 맞는지 확인한 뒤 승인해 주세요.",
        body: S.views.rosterCheckBlock ? S.views.rosterCheckBlock(target) : "",
        confirmLabel: "그대로 승인",
        onConfirm() { approveNow(); },
      });
    }
    approveNow();

    function approveNow() {
      if (target.signupRole === "council") {
        UI.confirm({
          title: "부서 없이 승인할까요?",
          desc: `${target.name}님은 가입할 때 학생회 부서(${store.dept(target.requestedDept)?.name || "미지정"})를 선택했어요. 지금 승인하면 일반 학생으로만 시작하고, 부서는 나중에 구성원 관리에서 배정할 수 있습니다.`,
          confirmLabel: "일반 학생으로 승인",
          onConfirm() {
            const u = store.approve(arg, { verifyOnly: true });
            notifyApproved(u, false);
            UI.closeAll();
            S.app.refresh();
            UI.toast(`${u.name}님을 일반 학생으로 승인했어요 (부서 미배정)`);
          },
        });
        return;
      }
      const u = store.approve(arg, { verifyOnly: true });
      notifyApproved(u, false);
      UI.closeAll();
      S.app.refresh();
      UI.toast(`${u.name}님을 일반 학생으로 승인하고 사진을 삭제했어요`);
    }
  };
  A["apply-find"] = () => {
    const id = U.byId("suId")?.value.trim();
    const name = store.nameOf(id);
    if (!name) {
      setLookup(U.byId("suLookup"), false, "명렬표에 없는 학번이에요. 다시 확인해 주세요.");
      return;
    }
    const input = U.byId("suName");
    if (input && !input.value) input.value = name;
    setLookup(U.byId("suLookup"), true, `${name} · 명렬표에서 확인했어요`);
  };
  /* 가입 승인 알림 — 거부 알림(pushToUsers "🔴 [가입 거절]")과 짝을 이룬다.
     승인된 학생·선생님은 대기 화면에 머물러 있으므로 바로 알려 준다. */
  function notifyApproved(u, isTeacher) {
    if (!u || !u.id) return;
    pushToUsers([u.id], {
      title: "✅ [가입 승인]",
      body: isTeacher
        ? "선생님 계정이 승인됐어요. 결재함과 선도 벌점 화면을 쓸 수 있습니다."
        : "재학생 인증이 끝났어요. 우산 대여·인권 Ask·커뮤니티를 이제 쓸 수 있습니다.",
      url: S.push && S.push.appUrl ? S.push.appUrl("/home") : null,
      tag: "sgms-signup-result",
    });
  }

  /* ── 회원가입 · 로그인 제출 ───────────────────────────── */
  function captureSignupDraft() {
    const d = S.ui.signupDraft || {};
    const get = (id) => U.byId(id)?.value;
    S.ui.signupDraft = {
      name: get("suName") ?? d.name ?? "",
      studentId: get("suId") ?? d.studentId ?? "",
      email: get("suEmail") ?? d.email ?? "",
      teacherDept: get("suTeacherDept") ?? d.teacherDept ?? "",
      deptId: get("suDept") ?? d.deptId ?? "",
      pw: get("suPw") ?? d.pw ?? "",
      pw2: get("suPw2") ?? d.pw2 ?? "",
    };
  }

  function setFormError(id, message) {
    const el = U.byId(id);
    if (!el) return;
    el.textContent = message || "";
    el.style.display = message ? "flex" : "none";
  }

  /* 이메일 형식 — 로그인·가입·비밀번호 찾기가 같은 기준을 쓴다. */
  function isEmailLike(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || "").trim());
  }

  /* 응답이 끝나지 않아도 화면이 멈추지 않도록 기다림에 상한을 둔다. */
  function withTimeout(promise, ms, reason) {
    let timer;
    return Promise.race([
      Promise.resolve(promise).finally(() => clearTimeout(timer)),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          const err = new Error(reason || "timeout");
          err.code = reason || "timeout";
          reject(err);
        }, ms);
      }),
    ]);
  }

  function goAfterLogin() {
    const me = store.me();
    /* 로그인 전에 열려던 화면 — QR로 #/umbrella 에 바로 들어왔거나 권한 화면을 눌렀을 때
       로그인 뒤 그 화면으로 돌아간다. 한 번 쓰면 지운다(다음 로그인에 남지 않게). */
    const next = S.ui.nextRoute && S.ui.nextRoute !== "login" ? S.ui.nextRoute : "";
    S.ui.nextRoute = null;
    /* 거부된 계정도 홈은 열린다 — 우산·인권 Ask·커뮤니티만 각 화면에서 막는다. */
    if (me && me.status === "pending") S.router.go("pending");
    /* 선생님은 학생 홈·학생회 홈 대신 선생님 전용 홈으로 바로 들어간다. */
    else if (me && store.isTeacher()) S.router.go(next || "teacher-home");
    else if (me && store.isCouncilMember()) S.router.go(next || "council");
    else S.router.go(next || "home");
  }

  async function doLogin() {
    /* 재학생(학번 5자리) / 선생님(이메일) — 선택한 종류에 맞춰 검사하되,
       db.signIn은 ‘@’가 있으면 이메일, 숫자 5자리면 학번으로 그대로 받는다. */
    const loginType = S.ui.loginType === "teacher" ? "teacher" : "student";
    const raw = (U.byId("loginId")?.value || "").trim();
    const asEmail = loginType === "teacher" || raw.includes("@");
    const id = asEmail ? raw.toLowerCase() : raw.replace(/\D/g, "").slice(0, 5);
    const pw = U.byId("loginPw")?.value || "";
    setFormError("loginError", "");
    if (!raw) {
      return setFormError("loginError", loginType === "teacher" ? "선생님 이메일을 입력해 주세요." : "학번 5자리를 입력해 주세요.");
    }
    if (asEmail) {
      if (!isEmailLike(raw)) {
        return setFormError("loginError", loginType === "teacher" && !raw.includes("@")
          ? "선생님은 이메일로 로그인해요. 이메일을 입력해 주세요."
          : "이메일 형식을 확인해 주세요. (예: teacher@example.com)");
      }
    } else if (!/^\d{5}$/.test(id)) {
      return setFormError("loginError", loginType === "teacher" ? "선생님은 이메일로 로그인해요. 이메일을 입력해 주세요." : "학번 5자리를 입력해 주세요.");
    }
    if (!pw) return setFormError("loginError", "비밀번호를 입력해 주세요.");
    if (!S.db) return setFormError("loginError", "연결을 준비하고 있어요. 잠시 후 다시 시도해 주세요.");
    const btn = document.querySelector('[data-form="login"] button[type="submit"]');
    if (btn) { btn.disabled = true; btn.classList.add("is-loading"); btn.textContent = "로그인 중…"; }
    try {
      /* 1) 인증 — 네트워크가 멈춰도 버튼이 갇히지 않게 상한을 둔다.
            iPad(Safari)에서는 Firebase 읽기가 끝나지 않을 때가 있어,
            "인증 상태가 실제로 바뀌었는지"를 함께 지켜보다 먼저 오는 쪽으로 진행한다. */
      const signInPromise = withTimeout(S.db.signIn(id, pw), 15000, "auth/timeout");
      const authSeen = (S.db.waitForUser ? S.db.waitForUser(15000) : new Promise(() => {}));
      await Promise.race([signInPromise, authSeen]);

      /* 2) 계정 데이터 불러오기 — 기다리되 6초를 넘기면 화면을 먼저 넘긴다.
            (로그인은 이미 성공했으므로 데이터는 뒤에서 채워진다) */
      let slow = false;
      try {
        await withTimeout(S.db.afterAuth ? S.db.afterAuth() : Promise.resolve(), 6000, "auth/data-timeout");
      } catch (e) {
        if (e && (e.code === "auth/data-timeout" || e.message === "auth/data-timeout")) slow = true;
        else throw e;
      }
      S.ui.authMode = "login";
      UI.toast(slow ? "로그인했어요 · 화면 정보를 불러오는 중이에요" : "로그인했어요");
      goAfterLogin();
      S.app.refresh();
    } catch (err) {
      const code = err && (err.code || err.message);
      /* 인증 자체는 됐는데 데이터만 늦은 경우 — 이미 로그인된 상태이므로 화면을 넘긴다. */
      if (S.db.user) {
        UI.toast("로그인했어요 · 화면 정보를 불러오는 중이에요");
        goAfterLogin();
        S.app.refresh();
        return;
      }
      if (code === "auth/timeout") {
        setFormError("loginError", "응답이 너무 늦어요. 네트워크를 확인한 뒤 다시 시도해 주세요. 이미 로그인됐다면 새로고침하면 이어집니다.");
      } else {
        setFormError("loginError", S.db.errorMessage(err));
      }
    } finally {
      const b = document.querySelector('[data-form="login"] button[type="submit"]');
      if (b) { b.disabled = false; b.classList.remove("is-loading"); b.textContent = "로그인"; }
    }
  }

  function updateLoginIdHint() {
    const el = U.byId("loginId");
    if (!el) return;
    /* 이메일을 칠 때는 건드리지 않는다(예전에는 숫자만 남겨 이메일이 지워졌다). */
    if (el.value.includes("@")) return;
    const digits = el.value.replace(/\D/g, "").slice(0, 5);
    if (el.value !== digits) el.value = digits;
  }

  async function doSignup() {
    captureSignupDraft();
    const d = S.ui.signupDraft || {};
    const agree = S.ui.signupAgree || {};
    const v = S.ui.signupVerification;
    const isTeacher = S.ui.signupType === "teacher";
    const council = !isTeacher && !!S.ui.signupCouncil;
    const email = String(d.email || "").trim().toLowerCase();
    const teacherDept = String(d.teacherDept || "").trim();
    setFormError("signupError", "");

    if (isTeacher) {
      if (!isEmailLike(email)) return setFormError("signupError", "이메일 주소를 정확히 입력해 주세요. (예: teacher@example.com)");
    } else if (!/^\d{5}$/.test(d.studentId || "")) {
      return setFormError("signupError", "학번 5자리를 입력해 주세요.");
    } else if (!U.isStudentId(d.studentId)) {
      /* 학번이 곲 학년·반이므로, 읽히지 않는 학번은 가입 전에 돌려보낸다. */
      return setFormError("signupError", "학번 5자리를 확인해 주세요. 20328처럼 학년(1~3)·반(01~05)·번호(01~99)로 읽혀야 해요.");
    }
    if (!d.name.trim()) return setFormError("signupError", "이름을 입력해 주세요.");
    if (!/^(?=.*[A-Za-z])(?=.*\d).{6,}$/.test(d.pw || "")) {
      return setFormError("signupError", "비밀번호는 영문+숫자를 섞어 6자 이상으로 만들어 주세요.");
    }
    if (d.pw !== d.pw2) return setFormError("signupError", "비밀번호가 서로 일치하지 않아요.");
    if (!(agree.service && agree.privacy && agree.eula)) {
      return setFormError("signupError", "필수 약관 3가지에 모두 동의해 주세요.");
    }
    /* 학생증 사진·부서는 재학생만 확인한다(선생님은 이메일·이름으로 승인). */
    if (!isTeacher && !v) return setFormError("signupError", "학생증(리로스쿨) 사진을 촬영하거나 첨부해 주세요.");
    if (council && !d.deptId) return setFormError("signupError", "소속 부서를 선택해 주세요.");
    if (!S.db) return setFormError("signupError", "연결을 준비하고 있어요. 잠시 후 다시 시도해 주세요.");

    const btn = document.querySelector('[data-form="signup"] button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = "신청 중…"; }
    const clearDraft = () => {
      S.ui.signupDraft = null;
      S.ui.signupVerification = null;
      S.ui.signupAgree = {};
      S.ui.signupCouncil = false;
      S.ui.signupType = "student";
    };
    const verification = isTeacher ? null : {
      type: "idcard",
      photo: v.dataUrl,
      uploadedAt: new Date().toISOString(),
      purged: false,
      fileName: v.name || "camera.jpg",
      size: v.bytes,
    };
    try {
      /* 1) Firebase Auth 계정 생성 (재학생: 학번 → 내부 이메일 / 선생님: 실제 이메일)
            이 학번·이메일로 이미 Auth 계정이 있으면(예전에 거부됐거나 계정만 남은 경우)
            그 계정으로 로그인해 신청서만 다시 낸다.
            → 같은 학번이면 정말 그 사람이 다시 가입 신청할 수 있어야 한다. */
      const loginKey = isTeacher ? email : d.studentId;
      let existing = null;
      try {
        await withTimeout(S.db.signUp(loginKey, d.pw), 20000, "auth/timeout");
      } catch (e) {
        if (e && e.code === "auth/email-already-in-use") {
          try {
            await withTimeout(S.db.signIn(loginKey, d.pw), 20000, "auth/timeout");
          } catch (e2) {
            /* 계정은 있는데 비밀번호가 다르다 — 클라이언트 SDK로는 남의 Auth 계정을 지울 수 없다.
               그때 쓴 비밀번호를 알아야 이어갈 수 있으므로 아래에서 그대로 알린다. */
            throw Object.assign(new Error("signup/id-taken"), { code: "auth/id-taken" });
          }
          await withTimeout(S.db.afterAuth ? S.db.afterAuth() : Promise.resolve(), 8000, "auth/data-timeout").catch(() => {});
          existing = store.me();
          /* 로그인은 됐는데 명단이 아직 안 들어온 경우 — 한 번 더 읽어 보고 판단한다. */
          if (!existing && S.db.reload) {
            await S.db.reload().catch(() => {});
            existing = store.me();
          }
        } else {
          throw e;
        }
      }

      /* 2) 이미 신청서가 남아 있는 학번 — 거부된 계정이면 ‘재신청’으로 받는다.
            status 는 본인이 바꿀 수 없으므로(보안 규칙) 신청서 내용과 신청 시각만 새로 쓰고,
            승인·거부는 학생회·선생님이 다시 본다. */
      if (existing && existing.status === "rejected") {
        await withTimeout(store.reapply({
          name: d.name,
          note: "",
          requestedDept: isTeacher ? null : (council ? d.deptId : null),
          verification,
        }), 15000, "auth/signup-timeout");
        clearDraft();
        pushApproval({
          title: "🔁 [재신청]",
          body: `${d.name} 님이 거부 후 다시 가입 신청했어요.`,
          tag: "sgms-signup",
        });
        S.router.go("home");
        UI.toast(`${d.name}님, 재신청을 접수했어요 · 승인되면 우산·인권 Ask·커뮤니티가 열려요`);
        S.app.refresh();
        return;
      }
      /* 이미 승인됐거나 승인을 기다리는 계정 — 새로 신청할 것이 없다. */
      if (existing) {
        clearDraft();
        if (existing.status === "approved") {
          goAfterLogin();
          UI.toast("이미 가입된 계정이에요 · 그대로 로그인됐어요");
        } else {
          S.router.go("pending");
          UI.toast("이미 가입 신청한 학번이에요 · 승인을 기다리는 중이에요");
        }
        S.app.refresh();
        return;
      }

      /* 3) 신청서가 없는 학번 — 정상 접수 (학생회면 승인 대기 큐로, 선생님도 승인 대기로) */
      await withTimeout(store.apply({
        name: d.name,
        studentId: isTeacher ? "" : d.studentId,
        email: isTeacher ? email : "",
        signupRole: isTeacher ? "teacher" : "student",
        /* 재학생은 학생회일 때만 부서를 남긴다. 선생님은 학생회 부서가 아니라
           학교 소속 부서(학생부·교무부 등)를 글자 그대로 남겨 승인 때 확인한다. */
        deptId: isTeacher ? null : (council ? d.deptId : null),
        schoolDept: isTeacher ? teacherDept : "",
        verification,
        note: "",
      }), 15000, "auth/signup-timeout");
      const applied = store.me();
      clearDraft();
      if (applied && applied.status !== "approved") {
        pushApproval({
          title: "👤 [가입 신청]",
          body: `${applied.name || d.name} 님의 가입 승인이 대기 중이에요.`,
          tag: "sgms-signup",
        });
      }
      if (applied && applied.status === "approved") {
        S.router.go("council");
        UI.toast("최고 관리자 계정으로 시작합니다");
      } else {
        S.router.go("pending");
        UI.toast(isTeacher
          ? `${applied ? applied.name : d.name} 선생님, 가입 신청을 접수했어요`
          : `${applied ? applied.name : d.name}님, 가입 신청을 접수했어요`);
      }
      S.app.refresh();
    } catch (err) {
      const code = err && err.code;
      if (code === "auth/id-taken") {
        setFormError("signupError", isTeacher
          ? "이 이메일로 이미 가입한 계정이 있어요. 그때 쓴 비밀번호를 넣으면 이어서 다시 신청됩니다. 비밀번호를 잊었다면 로그인 화면의 ‘비밀번호를 잊었어요’로 재설정해 주세요."
          : "이 학번으로 이미 신청한 계정이 있어요. 그때 쓴 비밀번호와 같아야 이어서 다시 신청할 수 있습니다. 비밀번호를 모르면 학생회에 알려 주세요 — 거부된 계정을 정리한 뒤 다시 가입할 수 있어요.");
      } else {
        const msg = S.db.errorMessage(err);
        setFormError("signupError", msg);
        if (code === "auth/email-already-in-use") {
          setFormError("signupError", msg + (isTeacher ? " 비밀번호를 잊었다면 로그인 화면의 ‘비밀번호를 잊었어요’에서 재설정할 수 있어요." : " 비밀번호를 잊었다면 담당 선생님께 알려 주세요."));
        }
      }
    } finally {
      const b = document.querySelector('[data-form="signup"] button[type="submit"]');
      if (b) { b.disabled = false; b.textContent = "가입 신청하기"; }
    }
  }

  /* ── 홈 · 학생 기능 ──────────────────────────────────── */
  A["todo-toggle"] = (arg) => { store.toggleTodo(arg); S.app.refresh(); };
  A["notice-view"] = (arg) => S.views.noticeModal(arg);

  /* ── 공지 작성 (학생회 · 선생님 전용) ─────────────────── */
  /* 공지 작성 창 — 포스터에서 넘어올 때는 제목·본문·사진을 미리 채운다. */
  function openNoticeCompose(prefill = {}) {
    const depts = store.state.departments;
    S.notice.reset("nc", prefill.images || []);
    UI.modal({
      title: prefill.fromPoster ? "포스터를 공지로 올리기" : "공지 작성",
      desc: prefill.fromPoster
        ? "승인된 포스터를 공지사항에 함께 올립니다. 문구를 다듬고 올려 주세요."
        : "올리면 공지사항 맨 위에 나타나고, 중요로 표시하면 학생 홈 배너에도 먼저 보입니다.",
      body: h`
        <div class="field">
          <label class="label" for="ncTitle">제목</label>
          <input class="input" id="ncTitle" maxlength="60" placeholder="예: 12월 학생회 정기회의 안내" autocomplete="off" value="${prefill.title || ""}">
        </div>
        <div class="field-row">
          <div class="field">
            <label class="label" for="ncDept">카테고리 · 부서</label>
            <select class="select" id="ncDept">
              <option value="" ${prefill.deptId ? "" : "selected"}>학생회 공통</option>
              ${depts.map((d) => h`<option value="${d.id}" ${prefill.deptId === d.id ? "selected" : ""}>${d.name}</option>`)}
            </select>
          </div>
          <div class="field">
            <label class="label" for="ncType">유형</label>
            <select class="select" id="ncType"><option>공지</option><option>행사</option><option>안내</option></select>
          </div>
        </div>
        <div class="switch-row">
          <span class="switch-copy"><b>중요 공지</b><span>목록 맨 위에 고정되고 학생 홈 배너에 먼저 보입니다.</span></span>
          <button type="button" class="switch" id="ncPin" role="switch" aria-checked="false" data-action="notice-pin-toggle" aria-label="중요 공지"></button>
        </div>
        <div class="field">
          <label class="label" for="ncBody">내용</label>
          <textarea class="textarea" id="ncBody" style="min-height:150px" placeholder="날짜 · 장소 · 준비할 것을 한 줄씩 적어 주세요.">${prefill.body || ""}</textarea>
        </div>
        ${S.notice.field("nc")}`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="notice-create">올리기</button>`,
    });
  }
  A["notice-compose"] = () => {
    if (!(store.isCouncilMember() || store.isTeacher())) {
      return UI.toast("공지 작성은 학생회 임원과 선생님만 할 수 있어요", "warn");
    }
    openNoticeCompose();
  };
  /* 승인된 포스터 → 공지사항 (홍보부·문예부·회장단·선생님이 이어서 올린다) */
  A["poster-to-notice"] = (arg) => {
    const p = store.poster(arg);
    if (!p) return UI.toast("포스터를 찾을 수 없어요", "warn");
    if (!(store.isCouncilMember() || store.isTeacher())) return UI.toast("공지 작성은 학생회 임원과 선생님만 할 수 있어요", "warn");
    if (!(p.status === "approved" || p.status === "final")) return UI.toast("선생님 승인이 끝난 포스터만 공지로 올릴 수 있어요", "warn");
    openNoticeCompose({
      fromPoster: true,
      title: p.title || "",
      body: [p.event, p.note].filter((x) => String(x || "").trim()).join("\n"),
      deptId: "arts",
      images: p.image ? [p.image] : [],
    });
  };
  A["notice-pin-toggle"] = (arg, el) => {
    if (!el) return;
    const on = el.getAttribute("aria-checked") === "true";
    el.setAttribute("aria-checked", on ? "false" : "true");
  };
  A["notice-create"] = () => {
    if (!(store.isCouncilMember() || store.isTeacher())) return;
    const title = U.byId("ncTitle")?.value.trim();
    const body = U.byId("ncBody")?.value.trim();
    const deptId = U.byId("ncDept")?.value || null;
    const type = U.byId("ncType")?.value || "공지";
    const pinned = U.byId("ncPin")?.getAttribute("aria-checked") === "true";
    if (!title) return UI.toast("제목을 입력해 주세요", "warn");
    if (!body) return UI.toast("내용을 입력해 주세요", "warn");
    const notice = store.addNotice({ title, body, deptId, type, pinned, images: S.notice.images("nc") });
    S.notice.reset("nc", []);
    UI.closeModal();
    S.ui.noticeFilter = "전체";
    if (pinned) S.ui.heroIndex = 0;
    S.app.refresh();
    /* 공지는 일반·중요 모두 잠금화면으로 알린다(앱을 닫아 둔 재학생에게).
       발송 결과(알림 N대)를 토스트로 바로 보여 준다. */
    announceNotice(notice, pinned ? "중요 공지를 올렸어요 · 홈 배너에 먼저 보여요" : "공지를 올렸어요");
  };
  /* ── 공지 사진(포스터) 첨부 — 작성·수정·홍보부 작성이 함께 쓴다 ────
     이미지는 이 기기에서 먼저 줄인다(긴 변 1200px · 장당 260KB 이하) —
     Firestore 문서 1MB 한도 안에 3장까지 들어간다.
     초안은 S.ui.noticeImages[prefix] 에 모아 두고, 저장할 때 images 로 넘긴다. */
  const NOTICE_IMG_MAX = 3;

  function imgList(prefix) {
    S.ui.noticeImages = S.ui.noticeImages || {};
    if (!Array.isArray(S.ui.noticeImages[prefix])) S.ui.noticeImages[prefix] = [];
    return S.ui.noticeImages[prefix];
  }

  function imgThumbs(prefix) {
    const list = imgList(prefix);
    if (!list.length) return h`<p class="nt-empty">아직 붙인 사진이 없어요.</p>`;
    return list.map((src, i) => h`
      <div class="nt-thumb">
        <img src="${src}" alt="첨부 사진 ${i + 1}">
        <button type="button" class="nt-del" data-action="notice-image-del" data-arg="${prefix}|${i}" aria-label="사진 빼기">${icon("x")}</button>
      </div>`);
  }

  function paintImgs(prefix) {
    const box = U.byId(prefix + "Imgs");
    if (box) box.innerHTML = String(imgThumbs(prefix));
  }

  function imgField(prefix) {
    return h`
      <div class="field">
        <span class="label">포스터 · 사진 <em class="nt-hint">최대 ${NOTICE_IMG_MAX}장 · 올리면 자동으로 줄여 저장해요</em></span>
        <div class="nt-imgs" id="${prefix}Imgs">${imgThumbs(prefix)}</div>
        <div class="nt-pick">
          <input type="file" id="${prefix}Files" accept="image/*" multiple data-img-prefix="${prefix}" hidden>
          <button type="button" class="btn btn-secondary btn-sm" data-action="notice-image-pick" data-arg="${prefix}">${icon("image")} 사진 첨부</button>
          <span class="nt-help">공지 카드·상세에 그대로 보이고, 누르면 크게 볼 수 있어요.</span>
        </div>
      </div>`;
  }

  /* 사진을 크게 보는 화면 — 모달 위에 따로 띄운다(닫으면 보던 공지로 돌아온다). */
  function closeLightbox() {
    const el = U.byId("lightbox");
    if (el) el.remove();
  }

  function openLightbox(notice, idx) {
    const imgs = (notice && notice.images) || [];
    if (!imgs.length) return;
    const i = Math.max(0, Math.min(imgs.length - 1, Number(idx) || 0));
    closeLightbox();
    const el = document.createElement("div");
    el.className = "lb";
    el.id = "lightbox";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", notice.title + " 사진");
    el.innerHTML = `
      <div class="lb-bar">
        <span class="lb-count">${imgs.length > 1 ? `${i + 1} / ${imgs.length}` : "사진"}</span>
        <button type="button" class="lb-close" aria-label="닫기">${icon("x")}</button>
      </div>
      <div class="lb-stage"><img src="${U.esc(imgs[i])}" alt="${U.esc(notice.title)} 사진 ${i + 1}"></div>
      ${imgs.length > 1 ? `<div class="lb-dots">${imgs.map((_, n) => `<button type="button" class="lb-dot ${n === i ? "is-on" : ""}" data-lb="${n}" aria-label="${n + 1}번째 사진"></button>`).join("")}</div>` : ""}`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      const dot = e.target.closest("[data-lb]");
      if (dot) {
        openLightbox(notice, Number(dot.getAttribute("data-lb")));
        return;
      }
      closeLightbox();
    });
  }

  /* 홍보부 화면 등 다른 파일에서도 같은 첨부 UI를 쓰도록 내보낸다. */
  S.notice = {
    field: imgField,
    paint: paintImgs,
    reset(prefix, images) {
      S.ui.noticeImages = S.ui.noticeImages || {};
      S.ui.noticeImages[prefix] = Array.isArray(images) ? images.filter(Boolean).slice(0, NOTICE_IMG_MAX) : [];
      return S.ui.noticeImages[prefix];
    },
    images(prefix) { return imgList(prefix).slice(0, NOTICE_IMG_MAX); },
    openLightbox,
  };

  A["notice-image-pick"] = (arg) => {
    const el = U.byId(String(arg || "") + "Files");
    if (el) el.click();
  };
  A["notice-image-del"] = (arg) => {
    const [prefix, idx] = String(arg).split("|");
    imgList(prefix).splice(Number(idx), 1);
    paintImgs(prefix);
  };
  A["notice-image-open"] = (arg) => {
    const [id, idx] = String(arg).split("|");
    const notice = store.state.studentNotices.find((n) => n.id === id);
    if (notice) openLightbox(notice, Number(idx) || 0);
  };
  A["notice-image-close"] = () => closeLightbox();

  /* 사진 고르기 — 고른 파일을 줄여서 미리보기에 담는다. */
  document.addEventListener("change", async (e) => {
    const el = e.target;
    const prefix = el && el.getAttribute && el.getAttribute("data-img-prefix");
    if (!prefix) return;
    const files = Array.from(el.files || []);
    if (!files.length) return;
    const list = imgList(prefix);
    for (const f of files) {
      if (list.length >= NOTICE_IMG_MAX) {
        UI.toast(`사진은 ${NOTICE_IMG_MAX}장까지 붙일 수 있어요`, "warn");
        break;
      }
      try {
        const shot = await U.compressImage(f, { max: 1200, quality: 0.72 });
        const small = await U.shrinkDataUrl(shot.dataUrl, { max: 1200, targetBytes: 260 * 1024 });
        list.push(small.dataUrl);
      } catch (err) {
        UI.toast(err.message || "사진을 붙이지 못했어요", "warn");
      }
    }
    el.value = "";
    paintImgs(prefix);
  });

  /* ── 공지 수정 (적은 사람 · 회장단 · 홍보부 · 선생님) ──────
     올린 공지를 같은 폼에 채워 열고, 저장하면 제목·본문·중요·부서가 그대로 바뀐다. */
  A["notice-edit"] = (arg) => {
    const notice = store.state.studentNotices.find((n) => n.id === arg);
    if (!notice) return UI.toast("공지를 찾을 수 없어요", "warn");
    if (!store.canEditNotice(notice)) return UI.toast("이 공지는 적은 사람·홍보부·회장단·선생님만 고칠 수 있어요", "warn");
    UI.closeModal();
    const depts = store.state.departments;
    const types = ["공지", "행사", "안내", "홍보"];
    if (!types.includes(notice.type)) types.unshift(notice.type);
    S.notice.reset("ne", notice.images || []);
    UI.modal({
      title: "공지 수정",
      desc: "제목 · 본문 · 중요 고정 · 카테고리를 고칩니다. 저장하면 목록에 바로 반영돼요.",
      body: h`
        <div class="field">
          <label class="label" for="neTitle">제목</label>
          <input class="input" id="neTitle" maxlength="60" autocomplete="off" value="${notice.title}">
        </div>
        <div class="field-row">
          <div class="field">
            <label class="label" for="neDept">카테고리 · 부서</label>
            <select class="select" id="neDept">
              <option value="" ${notice.deptId ? "" : "selected"}>학생회 공통</option>
              ${depts.map((d) => h`<option value="${d.id}" ${notice.deptId === d.id ? "selected" : ""}>${d.name}</option>`)}
            </select>
          </div>
          <div class="field">
            <label class="label" for="neType">유형</label>
            <select class="select" id="neType">
              ${types.map((t) => h`<option ${notice.type === t ? "selected" : ""}>${t}</option>`)}
            </select>
          </div>
        </div>
        <div class="switch-row">
          <span class="switch-copy"><b>중요 공지</b><span>목록 맨 위에 고정되고 학생 홈 배너에 먼저 보입니다.</span></span>
          <button type="button" class="switch" id="nePin" role="switch" aria-checked="${notice.pinned ? "true" : "false"}" data-action="notice-pin-toggle" aria-label="중요 공지"></button>
        </div>
        <div class="field">
          <label class="label" for="neBody">내용</label>
          <textarea class="textarea" id="neBody" style="min-height:150px">${notice.body}</textarea>
        </div>
        ${S.notice.field("ne")}`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="notice-update" data-arg="${notice.id}">수정 저장</button>`,
    });
  };
  A["notice-update"] = (arg) => {
    const notice = store.state.studentNotices.find((n) => n.id === arg);
    if (!notice) return UI.toast("공지를 찾을 수 없어요", "warn");
    if (!store.canEditNotice(notice)) return UI.toast("이 공지를 고칠 권한이 없어요", "warn");
    const title = (U.byId("neTitle")?.value || "").trim();
    const body = (U.byId("neBody")?.value || "").trim();
    if (!title) return UI.toast("제목을 입력해 주세요", "warn");
    if (!body) return UI.toast("내용을 입력해 주세요", "warn");
    const updated = store.updateNotice(notice.id, {
      title,
      body,
      deptId: U.byId("neDept")?.value || null,
      type: U.byId("neType")?.value || "공지",
      pinned: U.byId("nePin")?.getAttribute("aria-checked") === "true",
      images: S.notice.images("ne"),
    });
    if (!updated) return UI.toast("공지를 고치지 못했어요", "warn");
    S.notice.reset("ne", []);
    UI.closeModal();
    S.app.refresh();
    UI.toast("공지를 수정했어요");
  };
  /* ── 공지 삭제 (적은 사람 · 회장단 · 홍보부 · 선생님) ──── */
  A["notice-del"] = (arg) => {
    const notice = store.state.studentNotices.find((n) => n.id === arg);
    if (!notice) return UI.toast("공지를 찾을 수 없어요", "warn");
    if (!store.canEditNotice(notice)) return UI.toast("이 공지를 지울 권한이 없어요", "warn");
    UI.closeAll();
    UI.confirm({
      title: "이 공지를 삭제할까요?",
      desc: `“${notice.title}” 공지가 학생·선생님 화면에서 사라집니다. 되돌릴 수 없어요.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.removeNotice(notice.id);
        S.app.refresh();
        UI.toast(ok ? "공지를 삭제했어요" : "공지를 삭제하지 못했어요", ok ? undefined : "warn");
      },
    });
  };

  A["event-view"] = (arg) => {
    const e = store.state.schoolSchedule.find((x) => x.id === arg);
    if (!e) return;
    UI.modal({
      title: e.title,
      desc: `${U.dateFull(e.start)}${e.end !== e.start ? " ~ " + U.dateFull(e.end) : ""} · ${e.category}`,
      body: h`
        <p style="font-size:13px;line-height:1.7;color:var(--ink-2)">${e.desc || "상세 내용이 없습니다."}</p>
        <div class="mt-12">${UI.kv("구분", e.category)}${UI.kv("D-day", U.dday(e.start))}</div>
        <div class="callout mt-12">${icon("info")}<div>${String(e.source) === "neis" ? "나이스 학사일정에서 자동으로 받아 온 일정이에요. 학교에서 일정을 고치면 다음에 열 때 반영됩니다." : "직접 등록한 일정이에요. 학교 일정은 학사일정 메뉴에서 관리합니다."}</div></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button><a class="btn" href="#/calendar" data-modal-close="1">달력에서 보기</a>`,
    });
  };
  A["timetable-info"] = () => {
    UI.modal({
      title: "시간표 안내",
      desc: "나이스 학급 시간표에서 받아 와요",
      body: h`<p style="font-size:13px;line-height:1.7;color:var(--ink-2)">학년·반을 고르면 <b>나이스 학급 시간표</b>를 그대로 받아 보여 줍니다. 학교에서 시간표를 올리면 다음에 열 때 자동으로 채워집니다.</p>
        <div class="callout mt-12">${icon("info")}<div>나이스에 아직 올라오지 않은 학급은 “아직 없어요”로 표시되고, 새로 고침으로 다시 확인할 수 있어요.</div></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button>`,
    });
  };
  A["notice-view-open"] = A["notice-view"];
  A["notices-read-all"] = () => { UI.closeMenu(); store.markAllNoticesRead(); S.app.refresh(); UI.toast("알림을 모두 읽음 처리했어요"); };
  A["notice-open"] = (arg) => {
    UI.closeMenu();
    const n = store.notices().find((x) => x.id === arg);
    if (!n) return;
    store.markNoticeRead(arg);
    if (n.href) S.router.go(n.href.replace(/^#\//, ""));
    S.app.refresh();
  };

  /* 우산 — 대여(번호 선택 + 책임 확인) · 반납(사진 인증) · 선도부 확인(사진 삭제) */
  A["umb-rent"] = () => {
    /* 대여는 로그인한 본인 학번으로만 — 입력칸 값이 아니라 계정의 학번을 쓴다. */
    const me = store.me();
    const id = me && me.status === "approved" ? String(me.studentId || "").trim() : "";
    if (!id) return UI.toast("로그인한 재학생만 우산을 빌릴 수 있어요", "warn");
    const number = U.byId("umbPick")?.value || "";
    const ack = !!U.byId("umbAck")?.checked;
    if (!ack) return UI.toast("분실·미반납 시 책임 확인에 먼저 체크해 주세요", "warn");
    const name = store.nameOf(id) || me.name || "";
    const res = store.rentUmbrella(id, name, { number, ack });
    if (!res.ok) return UI.toast(res.reason, "warn");
    UI.toast(`${res.umbrella.number}번 우산을 대여했어요 · ${U.dateLabel(res.umbrella.due)}까지 반납`);
    S.ui.umbPick = null;
    S.ui.umbAck = false;
    S.ui.umbReturnPhoto = null;
    S.app.refresh();
  };
  A["umb-return"] = () => {
    const me = store.me();
    const mine = me && me.status === "approved" ? String(me.studentId || "").trim() : "";
    if (!mine) return UI.toast("로그인한 재학생만 우산을 반납할 수 있어요", "warn");
    const photo = S.ui.umbReturnPhoto;
    if (!photo || !photo.dataUrl) return UI.toast("우산꽂이에 꽂은 사진을 올려야 반납할 수 있어요", "warn");
    const res = store.returnUmbrellaOf(mine, { photo });
    if (!res.ok) return UI.toast(res.reason, "warn");
    UI.toast(res.overdue ? `${res.umbrella.number}번 우산 반납 · ${res.overdue}일 연체` : `${res.umbrella.number}번 우산을 반납했어요`, res.overdue ? "warn" : "ok");
    S.ui.umbReturnPhoto = null;
    S.app.refresh();
  };
  A["umb-return-photo-clear"] = () => {
    S.ui.umbReturnPhoto = null;
    S.app.refresh();
  };
  /* 반납 사진 확인 — 확인하는 즉시 사진 데이터를 지운다. */
  A["umb-confirm-return"] = (arg) => {
    const res = store.confirmUmbrellaReturn(Number(arg));
    if (!res.ok) return UI.toast(res.reason, "warn");
    S.app.refresh();
    UI.toast(`${arg}번 우산 반납을 확인했어요${res.bytes ? ` · 사진 ${U.bytesLabel(res.bytes)} 삭제` : ""}`);
  };
  A["umb-photo-view"] = (arg) => {
    const u = store.umbrellaList().find((x) => String(x.number) === String(arg));
    if (!u || !u.returnPhoto || !u.returnPhoto.dataUrl) return;
    UI.modal({
      title: `${u.number}번 우산 반납 사진`,
      desc: `${u.returnedName || "학생"} · ${u.returnedAt ? U.dateLabel(u.returnedAt) + " " + U.timeLabel(u.returnedAt) : ""} 반납`,
      size: "modal-lg",
      body: h`<div class="umb-photo-view"><img src="${u.returnPhoto.dataUrl}" alt="${u.number}번 우산 반납 사진"></div>
        <div class="helper mt-8">확인 완료를 누르면 이 사진은 바로 삭제됩니다${u.returnPhoto.bytes ? ` (${U.bytesLabel(u.returnPhoto.bytes)})` : ""}.</div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <button class="btn" data-action="umb-confirm-return" data-arg="${u.number}">확인 완료 · 사진 삭제</button>`,
    });
  };
  /* 학생회실 앞 QR 안내판 — A4 한 장으로 인쇄한다(외부 QR 서비스 없이 앱 안에서 생성). */
  A["umb-qr-sheet"] = () => {
    const url = "https://andyham0531.github.io/SGMS/v2/#/umbrella";
    let svg = "";
    try {
      svg = S.qr.svg(url, { level: "M", scale: 9, margin: 3, title: "우산 대여 QR 코드" });
    } catch (err) {
      console.warn(err);
    }
    UI.modal({
      title: "학생회실 앞 QR 안내판",
      desc: "인쇄해서 학생회실 앞에 붙여 주세요. 휴대폰 카메라로 QR을 비추면 대여 화면이 바로 열려요.",
      size: "modal-lg",
      body: h`
        <div class="qr-sheet poster-print-sheet">
          <div class="qr-head">
            <span class="qr-brand">서울미술고등학교+</span>
            <h2>우산 대여</h2>
            <p>학생회실 앞 · 비 오는 날 빌려 가세요</p>
          </div>
          <div class="qr-body">
            ${svg ? U.raw(svg) : h`<div class="qr-fallback">QR을 만들지 못했어요. 주소를 직접 입력해 주세요.</div>`}
          </div>
          <div class="qr-url">${url}</div>
          <ul class="qr-rules">
            <li>휴대폰 카메라로 QR을 비추면 대여 화면이 열려요.</li>
            <li>17,000원 고가 우산입니다. 분실·미반납 시 책임이 따릅니다.</li>
            <li>반납은 <b>우산꽂이에 꽂은 사진</b>으로 인증해 주세요.</li>
            <li>반납은 다음 날까지 · 연체하면 30일 동안 빌릴 수 없어요.</li>
          </ul>
          <div class="qr-foot">서울미술고등학교 학생회 · 선도부</div>
        </div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <button class="btn" data-action="umb-qr-print">${icon("file")} 인쇄 / PDF</button>`,
    });
  };
  A["umb-qr-print"] = () => {
    document.body.classList.add("is-print-poster");
    setTimeout(() => {
      window.print();
      document.body.classList.remove("is-print-poster");
    }, 150);
  };
  /* 반납 독촉 — 오늘 아직 안 보낸 대여일·연체 건에만 간다(하루 한 번). */
  A["umb-remind"] = async () => {
    if (!store.canManageUmbrella()) return UI.toast("선도부·회장단만 보낼 수 있어요", "warn");
    if (!S.push || !S.push.sendUmbrellaReminders) return;
    const targets = S.push.umbrellaReminderTargets();
    if (!targets.length) return UI.toast("오늘 보낼 반납 독촉 대상이 없어요", "warn");
    const res = await S.push.sendUmbrellaReminders();
    S.app.refresh();
    if (res.sent > 0) {
      UI.toast(
        `${res.targets}건 중 ${res.sent}대에 독촉 알림을 보냈어요${res.skipped ? ` · ${res.skipped}명은 알림 미등록` : ""}`,
        "ok"
      );
    } else {
      UI.toast(`보낼 대상 ${res.targets}명이 모두 알림을 켜 두지 않아 보내지 못했어요`, "warn");
    }
  };
  A["record-lookup"] = () => {
    const me = store.me();
    const id = U.byId("recordId")?.value.trim();
    if (!me) {
      UI.toast("로그인하면 내 벌점을 볼 수 있어요", "warn");
      return S.router.go("login");
    }
    /* 자기 기록은 본인만 — 학생회·선생님은 선도 확인을 위해 다른 학번도 볼 수 있다. */
    const staff = store.isCouncilMember() || store.isTeacher();
    const own = String(me.studentId || "");
    if (!staff && id && id !== own) {
      return UI.toast("내 학번 기록만 볼 수 있어요", "warn");
    }
    const target = id || own;
    const res = store.penaltyOf(target, target === own ? me.name : "");
    if (!res) return UI.toast("명렬표에서 학번을 찾지 못했어요", "warn");
    S.ui.recordResult = { ...res, umbrella: store.umbrellaOf(target) };
    S.app.refresh();
  };

  /* Ask */
  A["ask-submit"] = () => {
    if (!requireApproved("인권 Ask")) return;
    const text = U.byId("askText")?.value.trim();
    const category = U.byId("askCategory")?.value;
    const grade = U.byId("askGrade")?.value;
    if (!text || text.length < 10) return UI.toast("질문을 10자 이상 적어 주세요", "warn");
    const { ticket } = store.addAsk({ category, question: text, grade });
    S.ui.askTicket = ticket;
    S.app.refresh();
    UI.toast("질문을 접수했어요");
  };
  A["ask-again"] = () => { S.ui.askTicket = null; S.app.refresh(); };
  A["ask-answer-open"] = (arg) => {
    const a = store.state.rights.asks.find((x) => x.id === arg);
    if (!a) return;
    UI.modal({
      title: "답변 작성",
      desc: `${a.category} · ${a.anon}`,
      size: "modal-lg",
      body: h`
        <div class="ask-a" style="margin-top:0"><b>질문</b>${a.question}</div>
        <div class="field mt-16">
          <label class="label" for="askAnswerText">답변</label>
          <textarea class="textarea" id="askAnswerText" style="min-height:120px" placeholder="사실 확인 후 답변을 적어주세요.">${a.answer || ""}</textarea>
          <div class="helper">게시하면 전교생 Ask 화면에 익명으로 표시됩니다.</div>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        ${a.answer ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="ask-answer-del" data-arg="${a.id}">${icon("trash")} 답변 삭제</button>` : ""}
        <button class="btn btn-secondary" data-action="ask-answer-save" data-arg="${a.id}|0">검토중 저장</button>
        <button class="btn" data-action="ask-answer-save" data-arg="${a.id}|1">게시</button>`,
    });
  };
  A["ask-answer-save"] = (arg) => {
    const [id, publish] = String(arg).split("|");
    const text = U.byId("askAnswerText")?.value.trim();
    if (!text) return UI.toast("답변을 입력해 주세요", "warn");
    store.answerAsk(id, text, publish === "1");
    UI.closeModal();
    S.app.refresh();
    UI.toast(publish === "1" ? "답변을 게시했어요" : "검토중으로 저장했어요");
  };
  /* 답변 삭제 — 질문은 그대로 두고 답변만 지워 미답변으로 돌린다. */
  A["ask-answer-del"] = (arg) => {
    const a = store.state.rights.asks.find((x) => x.id === arg);
    if (!a) return;
    if (!store.canEdit("rights")) return UI.toast("답변은 인권부·선생님만 지울 수 있어요", "warn");
    UI.closeAll();
    UI.confirm({
      title: "답변을 삭제할까요?",
      desc: "질문은 그대로 두고 답변만 지워 ‘미답변’으로 돌아갑니다.",
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.clearAskAnswer(a.id);
        S.app.refresh();
        UI.toast(ok ? "답변을 삭제했어요" : "답변을 삭제하지 못했어요", ok ? undefined : "warn");
      },
    });
  };

  /* ── 선도부 ──────────────────────────────────────────── */
  A["sd-add"] = () => {
    const id = U.byId("sdId")?.value.trim();
    const type = U.byId("sdType")?.value || "급식";
    const res = store.addRecord({ studentId: id, type });
    if (!res.ok) return UI.toast(res.reason, "warn");
    S.ui.sdLookup = null;
    S.app.refresh();
    UI.toast(`${res.name} · ${type}선도 기록 ${res.record.count}회`);
  };
  A["sd-plus"] = (arg) => { store.adjustRecord(arg, 1); S.app.refresh(); };
  A["sd-minus"] = (arg) => { store.adjustRecord(arg, -1); S.app.refresh(); };
  A["sd-del"] = (arg) => { store.removeRecord(arg); S.app.refresh(); UI.toast("기록을 삭제했어요"); };
  A["sd-umbrella-return"] = (arg) => {
    /* 선도부가 현장에서 처리하는 반납 — 사진 없이 반납만 처리한다(사진은 학생 앱 반납에만). */
    const res = store.returnUmbrellaByStaff(Number(arg));
    if (!res.ok) return UI.toast(res.reason, "warn");
    S.app.refresh();
    UI.toast(`${arg}번 우산을 반납 처리했어요`);
  };

  /* ── 선도 근무 조 편성 (A~H조 고정) ─────────────────── */
  function dutyRosterModal(team, opts = {}) {
    if (!store.canEdit("seondo")) return UI.toast("선도부만 조원을 정할 수 있어요", "warn");
    const lunch = store.state.seondo.duty.lunch;
    if (!lunch.teams.includes(team)) return;
    const chosen = new Set(store.dutyRoster(team));
    const max = lunch.perDay || 2;
    const idx = lunch.teams.indexOf(team);
    const dayName = ["월", "화", "수", "목"][idx % 4] || "";
    /* 다른 조에 이미 들어간 학생 — 조끼리 겹치지 않게 고를 수 없게 둔다. */
    const busyIn = {};
    lunch.teams.forEach((t) => {
      if (t === team) return;
      store.dutyRoster(t).forEach((id) => { busyIn[id] = t; });
    });
    /* 학생회 활동 목록에는 부서에 소속된 승인 임원만 올린다.
       일반 학생이나 부서 없는 계정은 여기에 뜨지 않는다. */
    const groups = store.state.departments.map((dept) => ({
      dept,
      list: store.usersInDept(dept.id).filter((u) => store.roleKind(u) === "council"),
    })).filter((g) => g.list.length);
    UI.modal({
      title: `${team} 조원 — ${dayName}요일 급식선도`,
      desc: `${max}명까지 정할 수 있어요. 저장하면 ${team}가 서는 모든 주에 그대로 적용되고, 다음에 바꿀 때까지 유지됩니다.`,
      body: h`
        <div class="duty-pick">
          <p class="dp-hint">${icon("info")} 다른 조에 들어간 학생은 조끼리 겹치지 않게 고를 수 없어요.</p>
          ${groups.map((g) => h`
            <div class="dp-group">
              <div class="dp-label" data-dept="${g.dept.id}"><span class="dot"></span>${g.dept.name}</div>
              ${g.list.map((u) => h`
                <label class="dp-row ${busyIn[u.id] && !chosen.has(u.id) ? "is-busy" : ""}">
                  <input type="checkbox" value="${u.id}" ${chosen.has(u.id) ? "checked" : ""} ${busyIn[u.id] && !chosen.has(u.id) ? "disabled" : ""}>
                  ${UI.avatar(u, "avatar-sm")}
                  <span class="dp-name">${u.name}<em>${busyIn[u.id] && !chosen.has(u.id) ? busyIn[u.id] + " 소속" : u.position}</em></span>
                </label>`)}
            </div>`)}
          ${groups.length ? "" : h`<div class="callout">${icon("info")}<div>아직 부서에 배정된 학생회 임원이 없어요. 구성원 관리에서 부서를 배정하면 여기에 표시됩니다.</div></div>`}
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        ${chosen.size ? h`<button class="btn btn-ghost" data-action="duty-clear" data-arg="${team}">조원 비우기</button>` : ""}
        <button class="btn" data-action="duty-save" data-arg="${team}">${icon("check")} 저장</button>`,
    });
  }

  A["duty-assign"] = (arg) => {
    /* 날짜를 눌러도 그 요일의 조(팀) 편성을 연다 — 조원은 날짜가 아니라 조에 붙어 있다.
       급식이 없는 날(시험·휴업·공휴일·방학)은 그날 선도가 없으므로 열지 않는다. */
    const ymd = String(arg || "");
    const meal = S.duty.mealInfo(ymd);
    if (!meal.lunch) {
      return UI.toast(meal.note ? `${ymd.slice(5, 7)}/${ymd.slice(8, 10)}은 ${meal.note}로 급식이 없어요` : "급식이 없는 날에는 급식선도가 없어요", "warn");
    }
    const team = store.dutyTeamForDate(ymd);
    if (!team) return UI.toast("주말에는 급식선도가 없어요", "warn");
    dutyRosterModal(team);
  };
  A["duty-edit-team"] = (arg) => dutyRosterModal(String(arg || ""));
  A["duty-save"] = (arg) => {
    const team = String(arg || "");
    const lunch = store.state.seondo.duty.lunch;
    const max = lunch.perDay || 2;
    let ids = U.qsa(".duty-pick input:checked").map((b) => b.value);
    if (ids.length > max) return UI.toast(`한 조는 ${max}명까지예요`, "warn");
    /* 조끼리 겹치지 않게 — 다른 조 명단에 있는 학생은 뺀다. */
    const others = new Set();
    lunch.teams.forEach((t) => { if (t !== team) store.dutyRoster(t).forEach((id) => others.add(id)); });
    const dropped = ids.filter((id) => others.has(id));
    if (dropped.length) ids = ids.filter((id) => !others.has(id));
    store.setDutyRoster(team, ids);
    UI.closeModal();
    S.app.refresh();
    if (dropped.length) UI.toast(`${dropped.length}명은 다른 조에 있어서 빼고 저장했어요. 조끼리 겹치지 않게 해 주세요.`, "warn");
    else UI.toast(ids.length ? `${team} 조원 ${ids.length}명을 저장했어요 · 바꿀 때까지 그대로 적용돼요` : `${team} 조원을 비웠어요`);
  };
  A["duty-clear"] = (arg) => {
    store.setDutyRoster(String(arg || ""), []);
    UI.closeModal();
    S.app.refresh();
    UI.toast(`${arg} 조원을 비웠어요`);
  };
  A["duty-day"] = (arg) => UI.toast(`${U.dateLabel(arg)} 근무는 선도부가 정합니다`);

  /* ── 선도·벌점 당사자 알림 ─────────────────────────────
     기록이 생기면 그 학번 학생의 기기로만 보낸다(다른 학생에게 가지 않는다).
     발송이 늦어도 화면 기록을 막지 않도록 기다리지 않고 보낸다. */
  /* 학번 한 명(당사자)에게 알림 — 결과(sent·code)를 그대로 돌려준다.
     같은 tag 를 쓰면 iOS 사파리·홈화면 앱이 앞 알림을 조용히 덮어써서 안 온 것처럼 보인다.
     그래서 알림마다 tag 뒤에 시각을 붙여 고유하게 만든다. */
  function notifyStudentRecord(studentId, payload) {
    if (!studentId || !S.push || !S.push.notifyStudentById) return Promise.resolve({ ok: false, code: "no_push", sent: 0 });
    const body = Object.assign({ ttl: 43200 }, payload);
    if (body.tag) body.tag = String(body.tag).slice(0, 40) + "-" + Date.now().toString(36);
    return S.push.notifyStudentById(studentId, body)
      .then((r) => {
        if (r && r.sent > 0) console.info("[SGMS] 당사자 알림", studentId, r.sent, "대");
        else console.info("[SGMS] 당사자 알림 건너뜀", studentId, (r && r.code) || "");
        return r || { ok: false, code: "no_result", sent: 0 };
      })
      .catch((e) => {
        console.info("[SGMS] 당사자 알림 실패", (e && e.message) || e);
        return { ok: false, code: "error", sent: 0, message: (e && e.message) || String(e) };
      });
  }
  /* 알림이 어디까지 갔는지 한 줄로 — 기록 토스트 뒤에 붙인다 */
  function pushNote(r) {
    if (!r) return "";
    if (r.sent > 0) return ` · 알림 ${r.sent}대 발송`;
    if (r.code === "no_user") return " · 앱에 가입하지 않은 학번 — 알림 없음";
    if (r.code === "no_subscribers") return " · 알림을 켜 둔 기기가 없음";
    if (r.code === "no_push") return " · 알림 기능을 쓸 수 없음";
    return " · 알림 발송 실패";
  }
  /* 알림 결과를 기다리되 너무 오래 걸리면 기다리지 않는다(기록 자체는 이미 저장됨) */
  function settledPush(p, ms = 3500) {
    return Promise.race([p || Promise.resolve(null), new Promise((res) => setTimeout(() => res(null), ms))]).catch(() => null);
  }
  function recordPushUrl() {
    return S.push && S.push.appUrl ? S.push.appUrl("/my-record") : null;
  }

  /* ── 결재 · 가입 승인 알림 (양방향) ─────────────────────
     제출·가입 신청은 승인 담당자에게, 승인·수정 요청은 그 문서를 쓴 사람에게.
     대상이 없거나 푸시를 안 켜 둔 기기뿐이면 조용히 건너뛴다. */
  function pushApproval(payload) {
    if (!S.push || !S.push.notifyApprovers) return;
    S.push.notifyApprovers(payload)
      .then((r) => console.info("[SGMS] 승인 담당자 알림", (r && r.sent) || 0, "대"))
      .catch((e) => console.info("[SGMS] 승인 담당자 알림 실패", (e && e.message) || e));
  }
  function pushToUsers(ids, payload) {
    if (!S.push || !S.push.notifyUserIds) return;
    S.push.notifyUserIds(ids, payload)
      .then((r) => console.info("[SGMS] 결재 결과 알림", (r && r.sent) || 0, "대"))
      .catch((e) => console.info("[SGMS] 결재 결과 알림 실패", (e && e.message) || e));
  }
  /* 그 문서를 쓴 사람 — 없으면 그 부서 사람들. 예산안은 연결 기획안 작성자도 포함. */
  function docRecipientIds(kind, doc) {
    const deptOf = { proposal: "planning", order: "budget", poster: "arts", sports: "sports" };
    const direct = doc && (doc.ownerId || doc.createdBy || doc.submittedBy || doc.authorId || doc.designerId || doc.requestedBy);
    const ids = new Set();
    if (direct) ids.add(String(direct));
    else (store.usersInDept ? store.usersInDept(deptOf[kind]) : []).forEach((u) => ids.add(String(u.id)));
    if (kind === "order" && doc && doc.proposalId) {
      const pr = store.proposal(doc.proposalId);
      if (pr && pr.ownerId) ids.add(String(pr.ownerId));
    }
    return Array.from(ids).filter(Boolean);
  }
  const DOC_LABEL = { proposal: "기획안", order: "예산안", poster: "포스터", sports: "체육 보고서" };
  function pushSubmitted(kind, doc) {
    const name = kind === "order" ? store.orderTitle(doc) : (doc.title || DOC_LABEL[kind]);
    pushApproval({
      title: "📋 [결재 요청]",
      body: `${name} (${DOC_LABEL[kind]})이 제출됐어요.`,
      tag: "sgms-approval",
    });
  }
  function pushReviewed(kind, doc, decision, feedback, href) {
    const name = kind === "order" ? store.orderTitle(doc) : (doc.title || DOC_LABEL[kind]);
    const approved = decision === "approved";
    const note = String(feedback || "").replace(/\s+/g, " ").trim();
    const payload = approved
      ? { title: "✅ [결재 승인]", body: `'${name}'이(가) 승인됐어요.` }
      : { title: "✏️ [수정 요청]", body: `'${name}'에 검토 의견이 도착했어요.${note ? " · " + note.slice(0, 100) : ""}` };
    payload.url = S.push && S.push.appUrl ? S.push.appUrl(href) : null;
    payload.tag = "sgms-approval-result";
    pushToUsers(docRecipientIds(kind, doc), payload);
  }

  /* ── 아침선도 기록 (원본 SGMS morning.html 그대로) ────── */
  A["morning-add"] = async () => {
    const id = (U.byId("mnId")?.value || "").trim();
    const name = (U.byId("mnName")?.value || "").trim();
    const radio = document.querySelector('input[name="mnReason"]:checked');
    let reason = radio ? radio.value : "정복미착용";
    let score = radio ? Number(radio.dataset.score || 0) : 1;
    if (reason === "기타") {
      reason = (U.byId("mnCustomReason")?.value || "").trim();
      score = Number(U.byId("mnCustomScore")?.value || 0);
      if (!reason || !score) return UI.toast("사유와 점수를 모두 입력해주세요.", "warn");
    } else if (reason === "정복미착용") {
      score = 1;
    } else if (reason === "사복착용") {
      score = 2;
    }
    const res = store.morningAdd({ studentId: id, studentName: name, reason, score });
    if (!res.ok) return UI.toast(res.reason, "warn");
    const pushed = await settledPush(notifyStudentRecord(res.record.studentId, {
      title: "아침선도 기록",
      body: `아침선도 기록이 등록됐어요 · ${res.record.reason} (${res.record.score}점)`,
      url: recordPushUrl(),
      tag: "sgms-penalty",
    }));
    S.ui.morningReason = "정복미착용";
    S.app.refresh();
    UI.toast(`${res.record.studentName} · ${res.record.reason} ${res.record.score}점을 기록했어요${pushNote(pushed)}`);
  };
  A["morning-del"] = (arg) => {
    const rec = (store.state.seondo.morningRecords || []).find((r) => r.id === arg);
    if (!rec) return;
    UI.confirm({
      title: "이 기록을 삭제할까요?",
      desc: `${rec.studentName}(${rec.studentId}) · ${rec.reason} ${rec.score}점`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        store.morningRemove(arg);
        S.app.refresh();
        UI.toast("기록을 삭제했어요");
      },
    });
  };
  A["morning-clear"] = () => {
    UI.confirm({
      title: "아침선도 기록을 모두 삭제할까요?",
      desc: "이 작업은 되돌릴 수 없습니다.",
      confirmLabel: "전체 삭제",
      danger: true,
      onConfirm() {
        store.morningClear();
        S.app.refresh();
        UI.toast("아침선도 기록을 모두 지웠어요");
      },
    });
  };

  /* ── 선생님 · 아침선도 벌점 (나이스 입력용) ───────────── */
  A["morning-filter"] = (arg) => {
    S.ui.morningFilter = arg === "due" ? "due" : "all";
    S.app.refresh();
  };
  A["morning-give"] = async (arg) => {
    if (!store.isTeacher()) return UI.toast("선생님 계정만 벌점을 부여할 수 있어요", "warn");
    /* 기록 한 건에 바로 부여 — 확인 창·대기 단계 없음 */
    const res = store.morningGrantRecord(arg);
    S.app.refresh();
    let pushed = null;
    if (res.ok) {
      pushed = await settledPush(notifyStudentRecord(res.record.studentId, {
        title: "벌점 최종 부여",
        body: `아침선도 벌점 ${res.points}점이 최종 부여됐어요.`,
        url: recordPushUrl(),
        tag: "sgms-penalty",
      }));
    }
    UI.toast(
      res.ok ? `${res.name} · 벌점 ${res.points}점을 부여했어요${pushNote(pushed)}` : res.reason,
      res.ok ? "ok" : "warn"
    );
  };
  A["morning-neis"] = (arg) => {
    if (!store.isTeacher()) return UI.toast("선생님 계정만 체크할 수 있어요", "warn");
    const res = store.markMorningNeis(arg, true);
    S.app.refresh();
    UI.toast(res.ok ? `${res.name} · 나이스 입력 완료로 표시했어요` : res.reason, res.ok ? "ok" : "warn");
  };
  A["morning-neis-undo"] = (arg) => {
    if (!store.isTeacher()) return;
    const res = store.markMorningNeis(arg, false);
    S.app.refresh();
    UI.toast(res.ok ? `${res.name} · 나이스 입력을 다시 대기로 돌렸어요` : res.reason, res.ok ? "ok" : "warn");
  };
  A["morning-copy"] = () => {
    /* 선생님 화면에 보이는 목록과 같은 기준 — 부여한 기록은 빠진다. */
    const rows = store.morningList().filter((r) => !r.settledAt);
    if (!rows.length) return UI.toast("복사할 기록이 없어요", "warn");
    const text = S.teacher.copyTextOf(rows);
    copyText(text).then(
      () => UI.toast(`${rows.length}건 기록을 복사했어요 · 엑셀·메모에 붙여 넣으세요`),
      () => UI.toast("복사하지 못했어요. 인쇄로 남겨 주세요", "warn")
    );
  };
  A["morning-print"] = () => {
    if (!store.isTeacher()) return UI.toast("선생님 계정만 인쇄할 수 있어요", "warn");
    S.teacher.printSheet(store.morningList().filter((r) => !r.settledAt));
  };

  /* ── 급식선도 기록 (원본 SGMS lunch.html 그대로) ─────── */
  A["lunch-register"] = async () => {
    const id = (U.byId("luId")?.value || "").trim();
    const name = (U.byId("luName")?.value || "").trim();
    const res = store.lunchRegister({ studentId: id, studentName: name });
    if (!res.ok) return UI.toast(res.reason, "warn");
    const pushed = await settledPush(notifyStudentRecord(res.entry.studentId, {
      title: "급식선도 기록",
      body: `급식선도 1회가 기록됐어요 (현재 누적 ${res.entry.count}회)`,
      url: recordPushUrl(),
      tag: "sgms-penalty",
    }));
    S.app.refresh();
    UI.toast(`${res.entry.studentName} · ${res.entry.count}회로 등록했어요${pushNote(pushed)}`);
  };
  A["lunch-select"] = (arg) => {
    S.ui.lunchSel = S.ui.lunchSel === arg ? null : arg;
    S.app.refresh();
  };
  A["lunch-deselect"] = () => {
    S.ui.lunchSel = null;
    S.app.refresh();
  };
  A["lunch-plus"] = async (arg) => {
    const cur = store.lunchAdjust(arg, 1);
    if (!cur) S.ui.lunchSel = null;
    S.app.refresh();
    if (cur) {
      const pushed = await settledPush(notifyStudentRecord(arg, {
        title: "급식선도 기록",
        body: `급식선도 1회가 기록됐어요 (현재 누적 ${cur.count}회)`,
        url: recordPushUrl(),
        tag: "sgms-penalty",
      }));
      UI.toast(`${cur.studentName} · ${cur.count}회${pushNote(pushed)}`);
    }
  };
  A["lunch-minus"] = (arg) => {
    const cur = store.lunchAdjust(arg, -1);
    S.app.refresh();
    if (!cur) {
      S.ui.lunchSel = null;
      S.app.refresh();
      UI.toast("0회가 되어 목록에서 지웠어요");
    } else {
      UI.toast(`${cur.studentName} · ${cur.count}회`);
    }
  };
  A["lunch-grant"] = async (arg) => {
    /* 확인 창 없이 바로 부여 — 학생 “내 벌점”에 즉시 반영된다. */
    const entry = store.lunchEntry(arg);
    if (!entry) return;
    const res = store.lunchGrant(arg);
    if (!res.ok) return UI.toast(res.reason, "warn");
    let pushed = null;
    if (res.record) {
      pushed = await settledPush(notifyStudentRecord(res.record.studentId, {
        title: "벌점 최종 부여",
        body: `급식선도 벌점 ${res.penalty}점이 최종 부여됐어요.`,
        url: recordPushUrl(),
        tag: "sgms-penalty",
      }));
    }
    if (res.remain === 0) S.ui.lunchSel = null;
    S.app.refresh();
    UI.toast(`${res.name} · 벌점 ${res.penalty}점을 부여했어요${res.remain ? ` (남은 ${res.remain}회)` : ""}${pushNote(pushed)}`);
  };
  A["lunch-clear"] = () => {
    const rows = store.lunchList();
    UI.modal({
      title: "급식선도 목록 전체 삭제",
      desc: "이번 학년도에 쌓인 누적 횟수를 모두 지웁니다. 되돌릴 수 없어요.",
      body: h`
        <div class="callout">${icon("alert")}<div>학생 ${rows.length}명의 누적 횟수${rows.length ? ` (${rows.reduce((n, r) => n + (Number(r.count) || 0), 0)}회)` : ""}가 사라집니다. 지우기 전에 선생님께 부여할 벌점이 남아 있지 않은지 확인해 주세요.</div></div>
        <div class="field mt-12">
          <label class="label" for="luPw">확인을 위해 <b>전체 삭제</b>라고 적어 주세요</label>
          <input class="input" id="luPw" placeholder="전체 삭제" autocomplete="off">
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn btn-danger" data-action="lunch-clear-confirm">전체 삭제</button>`,
    });
  };
  A["lunch-clear-confirm"] = () => {
    const typed = (U.byId("luPw")?.value || "").replace(/\s+/g, "");
    if (typed !== "전체삭제") return UI.toast("확인 문구가 달라요. ‘전체 삭제’라고 적어 주세요.", "warn");
    store.lunchClear();
    S.ui.lunchSel = null;
    UI.closeModal();
    S.app.refresh();
    UI.toast("급식선도 목록을 모두 지웠어요");
  };

  /* ── 홍보부 ──────────────────────────────────────────── */
  A["promo-req-advance"] = (arg) => { store.advanceRequest(arg); S.app.refresh(); };
  A["promo-video-advance"] = (arg) => { store.advanceVideo(arg); S.app.refresh(); };
  A["promo-add-post"] = () => {
    UI.modal({
      title: "콘텐츠 추가",
      desc: "인스타그램·유튜브 게시 일정을 캘린더에 추가합니다.",
      body: h`
        <div class="field"><label class="label" for="postTitle">제목</label><input class="input" id="postTitle" placeholder="예: 체육제 응원 영상"></div>
        <div class="field-row">
          <div class="field"><label class="label" for="postChannel">채널</label><select class="select" id="postChannel"><option value="ig">인스타그램</option><option value="yt">유튜브</option></select></div>
          <div class="field"><label class="label" for="postDate">게시일</label><input class="input" id="postDate" type="date" value="${U.ymd(U.day(3))}"></div>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="promo-post-save">추가</button>`,
    });
  };
  A["promo-post-save"] = () => {
    const title = U.byId("postTitle")?.value.trim();
    if (!title) return UI.toast("제목을 입력해 주세요", "warn");
    store.addPost({ title, channel: U.byId("postChannel").value, date: U.byId("postDate").value });
    UI.closeModal();
    S.app.refresh();
    UI.toast("콘텐츠를 추가했어요");
  };
  A["promo-add-video"] = () => {
    UI.modal({
      title: "영상 추가",
      desc: "기획 단계에 새 영상을 넣고, 단계마다 ‘다음 단계로’를 눌러 진행합니다.",
      body: h`
        <div class="field"><label class="label" for="vdTitle">제목</label><input class="input" id="vdTitle" placeholder="예: 체육제 하이라이트"></div>
        <div class="field"><label class="label" for="vdDue">마감일</label><input class="input" id="vdDue" type="date" value="${U.ymd(U.day(7))}"></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="promo-video-save">추가</button>`,
    });
  };
  A["promo-video-save"] = () => {
    const title = (U.byId("vdTitle")?.value || "").trim();
    if (!title) return UI.toast("영상 제목을 적어 주세요", "warn");
    const video = store.addVideo({ title, due: U.byId("vdDue")?.value });
    UI.closeModal();
    S.app.refresh();
    UI.toast(video ? "영상을 추가했어요" : "영상을 추가하지 못했어요", video ? undefined : "warn");
  };
  A["promo-video-del"] = (arg) => {
    const ok = store.removeVideo(arg);
    S.app.refresh();
    UI.toast(ok ? "영상을 지웠어요" : "영상을 지우지 못했어요", ok ? undefined : "warn");
  };
  A["promo-post-del"] = (arg) => {
    const post = (store.state.promo?.posts || []).find((p) => p.id === arg);
    if (!post) return;
    UI.confirm({
      title: "이 콘텐츠를 삭제할까요?",
      desc: `“${post.title}” 게시 일정을 캘린더에서 지웁니다.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.removePromoPost(post.id);
        S.app.refresh();
        UI.toast(ok ? "콘텐츠를 삭제했어요" : "콘텐츠를 삭제하지 못했어요", ok ? undefined : "warn");
      },
    });
  };

  /* ── 총무부 ──────────────────────────────────────────── */
  A["budget-select"] = (arg) => {
    S.ui.budgetEventId = arg;
    const route = S.router.parse();
    if (!route.tab || route.tab === "overview") S.router.go(`dept/budget/event`);
    else S.app.refresh();
  };
  A["budget-add"] = (arg) => {
    const label = U.byId("biLabel")?.value.trim();
    const unit = Number(U.byId("biUnit")?.value);
    const qty = Number(U.byId("biQty")?.value);
    if (!label) return UI.toast("항목 이름을 입력해 주세요", "warn");
    if (!unit || unit <= 0) return UI.toast("단가를 입력해 주세요", "warn");
    store.addBudgetItem(arg, { label, unit, qty: qty || 1 });
    S.app.refresh();
    UI.toast("예산 항목을 추가했어요");
  };
  A["budget-del"] = (arg) => {
    const [eventId, itemId] = String(arg).split("|");
    store.removeBudgetItem(eventId, itemId);
    S.app.refresh();
  };
  A["budget-toggle"] = (arg) => {
    const [eventId, itemId] = String(arg).split("|");
    store.toggleSpent(eventId, itemId);
    S.app.refresh();
  };
  /* 집행 내역 내보내기 — 예산안 품목과 지출 기록을 그대로 CSV로.
     실제 데이터(날짜·행사·내용·구분·담당·금액)만 적고, 없으면 없다고 알린다. */
  A["budget-export"] = () => {
    const rows = S.budgetExpenseRows ? S.budgetExpenseRows() : [];
    if (!rows.length) return UI.toast("아직 내보낼 집행 내역이 없어요", "warn");
    const year = store.state.budget?.year || new Date().getFullYear();
    S.downloadFile(`${year}학년도 학생회 집행 내역.csv`, S.budgetExpenseCsv(rows), "text/csv;charset=utf-8");
    UI.toast(`집행 내역 ${rows.length}건을 CSV로 내보냈어요`);
  };
  A["budget-add-event"] = () => UI.toast("새 행사 예산은 총무부장이 추가합니다.");
  /* 예산 합산 — 연간 총 예산 수정 · 합산표 CSV/인쇄 · 예산안으로 이동 */
  A["budget-edit-total"] = () => {
    UI.modal({
      title: "학생회 총 예산",
      desc: "올해 학생회 예산을 적으면 누적 사용액·잔액이 바로 다시 계산됩니다.",
      body: h`
        <div class="field">
          <label class="label" for="bdTotal">총 예산 (원)</label>
          <input class="input" id="bdTotal" inputmode="numeric" value="${store.budgetTotal()}" placeholder="예: 4500000">
          <div class="helper">물품 주문 보고서의 합계금액과 비교해 사용률을 보여 줍니다.</div>
        </div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="budget-save-total">저장</button>`,
    });
  };
  A["budget-save-total"] = () => {
    const v = Number(String(U.byId("bdTotal")?.value || "").replace(/[^\d]/g, ""));
    if (!Number.isFinite(v)) return UI.toast("금액을 숫자로 적어 주세요", "warn");
    store.setBudgetTotal(v);
    UI.closeModal();
    S.app.refresh();
    UI.toast("총 예산을 저장했어요");
  };
  A["budget-open-report"] = (arg) => {
    S.ui.orderReportId = arg;
    S.router.go(`dept/budget/${arg}`);
  };
  A["budget-summary-csv"] = () => {
    if (!S.summaryCsv) return;
    const rows = S.summaryRows();
    S.downloadFile(`${store.state.budget?.year || new Date().getFullYear()}학년도 학생회 예산 합산.csv`, S.summaryCsv(rows, store.budgetTotal()), "text/csv;charset=utf-8");
    UI.toast("합산표를 CSV로 내려받았어요");
  };
  /* 인쇄 / PDF — 예산 합산표도 앱 화면이 아니라 문서 한 장(A4)으로 인쇄한다. */
  A["budget-summary-print"] = () => {
    openDocPrintSheet("budget-summary");
    UI.toast("인쇄 창에서 'PDF로 저장'을 고르면 파일로 받을 수 있어요");
    setTimeout(() => A["doc-print-run"](), 350);
  };

  /* ── 총무부 · 물품 주문 보고서 ─────────────────────────── */
  A["order-report-select"] = (arg) => {
    if (!store.orderReport(arg)) return;
    S.ui.orderReportId = arg;
    S.router.go(`dept/budget/${arg}`);
  };
  A["order-add-report"] = () => {
    UI.modal({
      title: "새 물품 주문 보고서",
      desc: "행사 이름을 적으면 “행사명 물품 주문 보고서”로 만들어집니다.",
      body: h`
        <div class="field">
          <label class="label" for="orderEvent">행사명</label>
          <input class="input" id="orderEvent" placeholder="예: 2026 체육제" autocomplete="off">
          <div class="helper">나중에 보고서 안에서 언제든 고칠 수 있습니다.</div>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="order-report-create">만들기</button>`,
    });
  };
  A["order-report-create"] = () => {
    const name = U.byId("orderEvent")?.value.trim();
    if (!name) return UI.toast("행사명을 입력해 주세요", "warn");
    const rep = store.addOrderReport(name);
    S.ui.orderReportId = rep.id;
    UI.closeModal();
    S.router.go(`dept/budget/${rep.id}`);
    S.app.refresh();
    UI.toast(`“${store.orderTitle(rep)}”를 만들었어요`);
  };
  A["order-add-row"] = (arg) => {
    const row = store.addOrderRow(arg);
    if (!row) return;
    S.app.refresh();
    const input = U.byId(`orName-${row.id}`);
    if (input) input.focus();
    UI.toast("항목을 추가했어요");
  };
  A["order-del-row"] = (arg) => {
    const [reportId, rowId] = String(arg).split("|");
    store.removeOrderRow(reportId, rowId);
    S.app.refresh();
    UI.toast("항목을 지웠어요");
  };
  A["order-total-reset"] = (arg) => {
    const [reportId, rowId] = String(arg).split("|");
    store.updateOrderRow(reportId, rowId, { total: null });
    S.app.refresh();
    UI.toast("수량 × 단가 + 배송비로 다시 계산했어요");
  };
  A["order-del-report"] = (arg) => {
    const rep = store.orderReport(arg);
    if (!rep) return;
    UI.confirm({
      title: "이 보고서를 삭제할까요?",
      desc: `“${store.orderTitle(rep)}”와 항목 ${rep.rows.length}개가 함께 지워집니다. 되돌릴 수 없어요.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        store.removeOrderReport(arg);
        S.ui.orderReportId = null;
        S.router.go("dept/budget/workspace");
        S.app.refresh();
        UI.toast("보고서를 삭제했어요");
      },
    });
  };
  A["order-csv"] = (arg) => {
    const rep = store.orderReport(arg);
    if (!rep) return;
    S.exportOrderCsv(rep);
    UI.toast("엑셀용 CSV를 만들었어요");
  };
  /* 인쇄 / PDF — 화면 전체가 아니라 “물품 주문 보고서” 한 장만 A4로 인쇄한다. */
  A["order-print"] = (arg) => {
    const id = arg || S.ui.orderReportId;
    const rep = id ? store.orderReport(id) : null;
    if (!rep) return UI.toast("인쇄할 예산안을 찾을 수 없어요", "warn");
    openDocPrintSheet("order", id);
    UI.toast("인쇄 창에서 'PDF로 저장'을 고르면 파일로 받을 수 있어요");
    setTimeout(() => A["doc-print-run"](), 350);
  };
  /* 예산안을 선생님 결재함으로 — 제출하면 결재함 “검토 대기”에 바로 뜬다. */
  A["order-submit"] = (arg) => {
    const rep = store.orderReport(arg);
    if (!rep) return;
    if (!(rep.rows || []).length) return UI.toast("주문할 항목을 먼저 적어 주세요", "warn");
    const total = store.orderReportTotal(rep);
    UI.confirm({
      title: "예산안을 선생님께 제출할까요?",
      desc: `“${store.orderTitle(rep)}” 총액 ${U.won(total)}원이 결재함으로 올라갑니다. 승인 전까지는 다시 고칠 수 있어요.`,
      confirmLabel: "제출",
      onConfirm() {
        store.submitOrderReport(arg);
        pushSubmitted("order", rep);
        S.app.refresh();
        UI.toast("선생님께 예산안을 제출했어요");
      },
    });
  };
  A["order-review"] = (arg) => {
    const [id, preset] = String(arg).split("|");
    const rep = store.orderReport(id);
    if (!rep) return;
    const rows = rep.rows || [];
    const pr = rep.proposalId ? store.proposal(rep.proposalId) : null;
    const last = (rep.feedback || []).filter((f) => f.decision === "revision").slice(-1)[0];
    UI.modal({
      title: `${store.orderTitle(rep)} 결재`,
      desc: preset === "revision"
        ? "고칠 부분을 적어 수정 요청을 보냅니다. 예산안 내용은 위 표에서 확인하세요."
        : "예산안 내용을 확인하고 승인하거나 수정을 요청합니다.",
      size: "modal-lg",
      body: h`
        <div class="review-meta">${["총무부", `품목 ${rows.length}개`, `총액 ${U.won(store.orderReportTotal(rep))}원`].join(" · ")}</div>
        ${pr ? h`<p class="muted" style="font-size:12px;margin-top:6px">연결 기획안 · ${pr.title}</p>` : ""}
        <div class="table-wrap mt-12">
          <table class="table">
            <thead><tr><th>no.</th><th>내용</th><th>옵션</th><th class="num">수량</th><th class="num">단가</th><th class="num">배송비</th><th class="num">합계</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((r, i) => h`
                <tr>
                  <td>${i + 1}</td>
                  <td class="t-strong">${r.name || "—"}</td>
                  <td>${r.option || ""}</td>
                  <td class="num">${U.won(r.qty)}</td>
                  <td class="num">${U.won(r.unit)}</td>
                  <td class="num">${U.won(r.ship)}</td>
                  <td class="num">${U.won(store.orderRowTotal(r))}</td>
                </tr>`) : h`<tr><td colspan="7" class="faint">담긴 항목이 없어요.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="field mt-16">
          <label class="label" for="orderReviewText">피드백 <span class="faint" style="font-weight:500">(수정 요청 시 필수 · 승인 시 선택)</span></label>
          <textarea class="textarea" id="orderReviewText" placeholder="예: 배송비를 품목별로 나눠 적어 주세요.">${last ? last.text : ""}</textarea>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn btn-secondary" data-action="order-review-save" data-arg="${rep.id}|revision">수정 요청</button>
        <button class="btn" data-action="order-review-save" data-arg="${rep.id}|approved">승인</button>`,
    });
  };
  A["order-review-save"] = (arg) => {
    const [id, decision] = String(arg).split("|");
    const text = (U.byId("orderReviewText")?.value || "").trim();
    if (decision !== "approved" && !text) return UI.toast("수정 요청에는 피드백을 남겨 주세요", "warn");
    store.reviewOrderReport(id, decision, text);
    const reviewedOrder = store.orderReport(id);
    if (reviewedOrder) pushReviewed("order", reviewedOrder, decision, text, `/dept/budget/${reviewedOrder.id}`);
    UI.closeModal();
    S.app.refresh();
    UI.toast(decision === "approved" ? "예산안을 승인했어요" : "수정 요청을 보냈어요");
  };

  /* ── 문예부 · 홍보부 포스터 ───────────────────────────── */
  A["poster-open"] = (arg) => S.views.posterModal(arg);
  A["poster-view"] = (arg) => S.views.posterModal(arg);
  /* 홍보부 문예부 포스터 — 승인된 것만 / 전체 보기 */
  A["promo-poster-filter"] = (arg) => {
    S.ui.promoPosterFilter = arg === "all" ? "all" : "approved";
    S.app.refresh();
  };
  A["poster-download"] = (arg) => {
    const p = store.poster(arg);
    if (!p) return;
    S.downloadPoster(p);
    UI.toast("포스터 파일을 내려받았어요");
  };
  A["arts-req-advance"] = (arg) => {
    const r = store.state.arts.requests.find((x) => x.id === arg);
    if (!r) return;
    r.status = r.status === "open" ? "working" : r.status === "working" ? "done" : "done";
    store.save();
    S.app.refresh();
  };
  A["arts-feedback-add"] = (arg) => {
    const text = U.byId("fbText")?.value.trim();
    if (!text) return UI.toast("피드백을 입력해 주세요", "warn");
    store.state.arts.feedback.push({
      id: U.uid("f"),
      posterId: arg,
      authorId: store.me().id,
      text,
      at: new Date().toISOString(),
      version: "v2",
    });
    store.save();
    S.app.refresh();
    UI.toast("피드백을 남겼어요");
  };
  A["feedback-select"] = (arg) => { S.ui.feedbackPoster = arg; S.app.refresh(); };
  A["arts-new"] = () => UI.toast("새 포스터 요청은 제작 요청 탭에서 받습니다.");

  /* ── 기획부 ──────────────────────────────────────────── */
  A["proposal-new"] = () => {
    UI.modal({
      title: "새 기획안",
      desc: "행사 이름만 적으면 공식 “프로젝트 기획안” 서식으로 바로 만들어집니다.",
      body: h`
        <div class="field"><label class="label" for="npTitle">행사 이름</label>
          <input class="input" id="npTitle" placeholder="예: 신입생 환영회" autocomplete="off">
          <div class="helper">만들면 바로 작성 화면이 열립니다. 담당교사·일정·내용은 그 화면에서 채우세요.</div>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="proposal-create">기획안 만들기</button>`,
      onMount(wrap) {
        const el = wrap.querySelector("#npTitle");
        if (el) el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); A["proposal-create"](); } });
      },
    });
  };
  A["proposal-create"] = () => {
    const title = U.byId("npTitle")?.value.trim();
    if (!title) return UI.toast("행사 이름을 입력해 주세요", "warn");
    const p = store.addProposal({ title });
    UI.closeModal();
    S.router.go(`dept/planning/${p.id}`);
    S.app.refresh();
    UI.toast("새 기획서를 만들었어요");
  };
  /* 기획안 삭제 — 결재 중이어도 그 부서를 고칠 수 있는 사람이면 지울 수 있다. */
  A["proposal-del"] = (arg) => {
    const p = store.proposal(arg);
    if (!p) return;
    if (!store.canRemoveProposal(p)) return UI.toast("이 기획안을 지울 권한이 없어요", "warn");
    UI.confirm({
      title: "이 기획안을 삭제할까요?",
      desc: `“${p.title}” 기획안과 결재 기록이 함께 사라집니다. 되돌릴 수 없어요.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.removeProposal(p.id);
        if (ok) S.router.go("dept/planning/list");
        S.app.refresh();
        UI.toast(ok ? "기획안을 삭제했어요" : "기획안을 삭제하지 못했어요", ok ? undefined : "warn");
      },
    });
  };
  function readProposalForm() {
    const val = (id) => U.byId(id)?.value;
    const written = val("pfWritten");
    return {
      title: (val("pfTitle") || "").trim(),
      place: val("pfPlace") || "",
      eventDate: val("pfStart") || undefined,
      endDate: val("pfEnd") || undefined,
      teacher: val("pfTeacher") || "",
      writtenAt: written ? new Date(written + "T09:00:00").toISOString() : undefined,
      sections: {
        purpose: (val("pfPurpose") || "").trim(),
        content: (val("pfContent") || "").trim(),
        effect: (val("pfEffect") || "").trim(),
        requests: (val("pfRequests") || "").trim(),
      },
    };
  }
  A["proposal-save"] = (arg) => {
    const form = readProposalForm();
    if (!form.title) return UI.toast("행사명을 적어 주세요", "warn");
    store.saveProposal(arg, form);
    S.app.refresh();
    UI.toast("임시 저장했어요");
  };
  /* 인쇄 / PDF — 화면 전체가 아니라 “프로젝트 기획안” 한 장만 A4로 인쇄한다.
     체육대회 보고서·결재함과 같은 방식(is-print-doc + doc-print-sheet)을 쓴다.
     작성 중이면 아직 저장하지 않은 입력값도 그대로 반영한다. */
  A["proposal-print"] = (arg) => {
    const route = S.router.parse();
    const id = arg || (/^pl/.test(route.tab || "") ? route.tab : "");
    if (!id) return UI.toast("인쇄할 기획서를 찾을 수 없어요", "warn");
    const p = store.proposal(id);
    if (!p) return UI.toast("기획서를 찾을 수 없어요", "warn");
    /* 화면에 작성 중인 양식이 있으면 그 값을 먼저 저장해 문서에 넣는다 */
    let form = null;
    if (U.byId("pfTitle")) {
      const typed = readProposalForm();
      if (typed.title) {
        form = typed;
        store.saveProposal(id, typed);
      }
    }
    openDocPrintSheet("proposal", id, form);
    UI.toast("인쇄 창에서 'PDF로 저장'을 고르면 파일로 받을 수 있어요");
    setTimeout(() => A["doc-print-run"](), 350);
  };
  /* 기획안 문서(.doc) 내려받기 — 승인 완료(잠금) 상태에서도 받을 수 있다. */
  A["proposal-doc"] = (arg) => {
    const p = store.proposal(arg);
    if (!p) return UI.toast("기획서를 찾을 수 없어요", "warn");
    S.exportProposalDoc(p);
    UI.toast("기획안 문서(.doc)를 내려받았어요");
  };
  /* 문서 한 장 인쇄 — 결재함처럼 그 문서 화면이 아닌 곳에서도 같은 서식으로 인쇄한다.
     form 을 넘기면 저장 전 입력값도 반영한다(기획안 작성 화면의 인쇄 / PDF). */
  const openDocPrintSheet = (kind, id, form) => {
    let title = "";
    let doc = "";
    if (kind === "proposal") {
      const p = store.proposal(id);
      if (!p) return UI.toast("기획서를 찾을 수 없어요", "warn");
      title = p.title;
      doc = S.proposalDocMarkup(S.proposalDocFields(form ? Object.assign({}, p, form) : p));
    } else if (kind === "order") {
      const rep = store.orderReport(id);
      if (!rep) return UI.toast("예산안을 찾을 수 없어요", "warn");
      title = store.orderTitle(rep);
      doc = S.orderDocMarkup(rep);
    } else if (kind === "sports") {
      const rep = store.sportsReport(id);
      if (!rep) return UI.toast("보고서를 찾을 수 없어요", "warn");
      title = rep.title || "체육대회 진행 보고서";
      doc = S.sportsDocMarkup(rep);
    } else if (kind === "budget-summary") {
      title = `${store.state.budget?.year || new Date().getFullYear()}학년도 학생회 예산 합산표`;
      doc = S.summaryDocMarkup();
    } else return;
    UI.modal({
      title,
      desc: "인쇄 창에서 'PDF로 저장'을 고르면 파일로 받을 수 있어요.",
      size: "modal-lg",
      className: "doc-print-modal",
      body: h`<div class="doc-print-sheet">${doc}</div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <button class="btn" data-action="doc-print-run">${icon("file")} 인쇄 / PDF</button>`,
    });
  };
  A["doc-print-sheet"] = (arg) => {
    const [kind, id] = String(arg).split("|");
    openDocPrintSheet(kind, id);
  };
  A["doc-print-run"] = () => {
    document.body.classList.add("is-print-doc");
    setTimeout(() => {
      window.print();
      document.body.classList.remove("is-print-doc");
    }, 120);
  };
  A["proposal-submit"] = (arg) => {
    const p = store.proposal(arg);
    if (!p) return;
    const editing = S.router.parse().name === "dept" && S.router.parse().tab === arg;
    if (editing && U.byId("pfTitle")) {
      const form = readProposalForm();
      if (!form.title) return UI.toast("행사명을 적어 주세요", "warn");
      if (!form.sections.purpose) return UI.toast("시행목적을 적어 주세요", "warn");
      store.saveProposal(arg, form);
    }
    UI.confirm({
      title: "기획서를 제출할까요?",
      desc: "제출하면 선생님 결재함으로 이동하고, 승인 전까지 수정할 수 있어요.",
      confirmLabel: "제출",
      onConfirm() {
        store.submitProposal(arg);
        pushSubmitted("proposal", p);
        UI.toast("선생님께 기획서를 제출했어요");
        S.router.go("dept/planning/list");
        S.app.refresh();
      },
    });
  };
  /* 기획안 → 예산안: 기획안 화면에서 바로 예산안(물품 주문 보고서)을 만들어 연결한다.
     예산을 다루는 부서(총무부)와 회장단·부장단·선생님만 만들 수 있다. */
  A["proposal-make-budget"] = (arg) => {
    const p = store.proposal(arg);
    if (!p) return;
    if (!store.canEdit("budget")) return UI.toast("예산안은 총무부와 부장단·선생님이 만들 수 있어요", "warn");
    const existing = (store.orderReports() || []).filter((r) => r.proposalId === p.id).slice(-1)[0];
    if (existing) {
      S.router.go("dept/budget/" + existing.id);
      return UI.toast("이미 연결된 예산안이 있어 그 예산안을 열었어요");
    }
    const rep = store.addOrderReport(p.title || "새 행사");
    store.linkOrderProposal(rep.id, p.id);
    S.router.go("dept/budget/" + rep.id);
    S.app.refresh();
    UI.toast("예산안을 만들어 연결했어요 · 품목과 금액을 채워 주세요");
  };
  A["proposal-review"] = (arg) => {
    const [id, preset] = String(arg).split("|");
    const p = store.proposal(id);
    if (!p) return;
    UI.modal({
      title: `${p.title} 결재`,
      desc: "승인 또는 수정 요청을 남깁니다.",
      size: "modal-lg",
      body: h`
        <div class="review-meta">${[U.dateLabel(p.eventDate), p.place].filter((t) => String(t || "").trim()).join(" · ")}</div>
        <p class="muted" style="font-size:12.5px;line-height:1.65;margin-top:8px">${p.summary}</p>
        <div class="field mt-16">
          <label class="label" for="reviewText">피드백 <span class="faint" style="font-weight:500">(수정 요청 시 필수 · 승인 시 선택)</span></label>
          <textarea class="textarea" id="reviewText" placeholder="예: 안전 인원 부분을 보완해서 다시 올려주세요.">${p.feedback[p.feedback.length - 1]?.decision === "revision" ? p.feedback[p.feedback.length - 1].text : ""}</textarea>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn btn-secondary" data-action="proposal-review-save" data-arg="${id}|revision">수정 요청</button>
        <button class="btn" data-action="proposal-review-save" data-arg="${id}|approved">승인</button>`,
    });
  };
  A["proposal-review-save"] = (arg) => {
    const [id, decision] = String(arg).split("|");
    const text = U.byId("reviewText")?.value.trim() || "";
    /* 수정 요청은 무엇을 고쳐야 하는지 꼭 남기게 하고, 승인은 의견 없이도 바로 된다. */
    if (decision !== "approved" && !text) return UI.toast("수정 요청에는 피드백을 남겨 주세요", "warn");
    store.reviewProposal(id, decision, text);
    const reviewed = store.proposal(id);
    if (reviewed) pushReviewed("proposal", reviewed, decision, text, "/dept/planning/" + id);
    UI.closeModal();
    S.app.refresh();
    UI.toast(decision === "approved" ? "기획서를 승인했어요" : "수정 요청을 보냈어요");
  };

  /* ── 메시지 ──────────────────────────────────────────── */
  /* 새 메시지 처리 — 배지·알림 목록을 갱신하고, 다른 화면을 보고 있으면 인앱 배너를 띄운다. */
  S.onIncomingMessage = function (payload) {
    if (!payload) return;
    const me = store.me();
    if (!me || payload.sender?.id === me.id) return;
    const route = S.router.parse();
    const viewing = route.name === "messages" && route.param === payload.channel.id;
    S.app.refresh();                      /* 배지·알림 개수 갱신 */
    if (viewing) {
      store.markRead(payload.channel.id);
      return;
    }
    if (!store.messageAlerts() || store.isChannelMuted(payload.channel.id)) return;
    const title = payload.channel.type === "dm" ? `${payload.sender?.name || "새"} 님` : store.channelTitle(payload.channel);
    const text = `${payload.sender?.name || "학생회"}: ${payload.message.text}`;
    UI.alertBanner({
      title: `${title} 새 메시지`,
      body: text,
      onClick: () => S.router.go("messages/" + payload.channel.id),
    });
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(`${title} 새 메시지`, { body: text, tag: "sgms-" + payload.channel.id });
      } catch (e) { /* 일부 브라우저는 페이지 알림을 막는다 — 인앱 배너로 대신한다 */ }
    }
  };

  function sendMessage(channelId) {
    const input = U.byId("msgInput");
    const text = input?.value.trim();
    if (!text) return;
    const msg = store.sendMessage(channelId, text);
    /* 앱을 닫아 둔 수신자에게는 Cloudflare Worker로 푸시를 보낸다(실패해도 저장은 그대로) */
    if (msg && S.push) S.push.notifyChannel(store.channel(channelId), msg);
    input.value = "";
    S.app.refresh();
    const body = U.byId("chatBody");
    if (body) body.scrollTop = body.scrollHeight;
  }
  A["msg-send"] = (arg) => sendMessage(arg);
  A.chat = (arg) => sendMessage(arg);
  A["chat-info"] = (arg) => S.views.chatInfoModal(arg);
  /* 방별 알림 끄기/켜기 · 브라우저 알림 허용 */
  A["chat-mute"] = (arg) => {
    const on = store.toggleChannelMute(arg);
    /* 방별 알림 설정은 기기마다 다르므로 이 기기의 구독 기록에도 같이 적는다 */
    if (S.push) S.push.syncMutes();
    UI.closeModal();
    S.app.refresh();
    UI.toast(on ? "이 대화 알림을 켰어요" : "이 대화 알림을 껐어요");
  };
  A["enable-browser-notify"] = () => {
    if (!("Notification" in window)) return UI.toast("이 브라우저는 알림을 지원하지 않아요", "warn");
    if (Notification.permission === "granted") return UI.toast("브라우저 알림이 이미 켜져 있어요");
    Notification.requestPermission().then((p2) => {
      UI.toast(p2 === "granted" ? "브라우저 알림을 켰어요" : "알림 권한이 허용되지 않았어요", p2 === "granted" ? "ok" : "warn");
    }).catch(() => UI.toast("브라우저 알림을 켜지 못했어요", "warn"));
  };
  A["toggle-message-alerts"] = () => {
    UI.closeMenu();
    const on = store.setMessageAlerts(!store.messageAlerts());
    S.app.refresh();
    UI.toast(on ? "메시지 알림을 켰어요" : "메시지 알림을 껐어요");
  };

  /* ── 실시간 푸시 알림(Web Push) ───────────────────────────
     계정 메뉴·메시지 상단 종에서 연다. 켜기·끄기·이 기기로 테스트. */
  function pushErrorText(res) {
    const code = (res && res.code) || (res && res.error) || "";
    return {
      unsupported: "이 브라우저는 알림을 지원하지 않아요",
      "ios-needs-home": "아이폰은 홈 화면에 추가한 앱에서만 알림을 켤 수 있어요",
      denied: "브라우저에서 알림이 차단되어 있어요. 설정에서 허용해 주세요",
      "subscribe-failed": "알림을 켜지 못했어요. 잠시 뒤 다시 시도해 주세요",
      "no-subscription": "먼저 실시간 푸시 알림을 켜 주세요",
      network: "네트워크 연결을 확인해 주세요",
    }[code] || "알림을 켜지 못했어요";
  }
  A["push-settings"] = () => {
    UI.closeMenu();
    if (S.push) S.push.openSettings();
  };
  /* 학생 홈 배너의 “방법 보기” — 아이폰 홈 화면 추가 순서만 담은 안내 */
  A["push-install-guide"] = () => {
    UI.closeMenu();
    if (S.push) S.push.openInstallGuide();
  };
  /* 승인 대기 화면 카드 · 학생 홈 배너의 “실시간 알림 켜기”
     (같은 동작이지만 누른 버튼이 잠긐 로딩 표시를 보이고, 결과 문구를 그 자리에서 알려 준다) */
  A["push-enable"] = async (arg, el) => {
    if (!S.push) return;
    if (el && el.disabled) return;
    if (el) {
      el.disabled = true;
      el.classList.add("is-loading");
    }
    const res = await S.push.enable();
    if (el) {
      el.disabled = false;
      el.classList.remove("is-loading");
    }
    if (res && res.ok) {
      S.push.closeNudge();
      UI.toast("이 기기에서 알림을 켰어요", "ok");
    } else {
      UI.toast(pushErrorText(res), "warn");
    }
    S.app.refresh();
    S.push.refreshPanel();
  };
  /* 학생 홈 알림 배너 닫기 — 다시는 띄우지 않는다(localStorage). */
  A["push-nudge-close"] = () => {
    if (S.push) S.push.closeNudge();
    S.app.refresh();
  };
  A["push-toggle"] = async (arg) => {
    if (!S.push) return;
    const on = String(arg) !== "off";
    if (on) {
      const res = await S.push.enable();
      if (res.ok) UI.toast(res.cloud ? "실시간 푸시 알림을 켰어요" : "이 기기에서 알림을 켰어요", "ok");
      else UI.toast(pushErrorText(res), "warn");
    } else {
      await S.push.disable();
      UI.toast("실시간 푸시 알림을 껐어요");
    }
    S.app.refresh();
    S.push.refreshPanel();
  };
  A["push-test"] = async () => {
    if (!S.push) return;
    UI.toast("테스트 알림을 보내는 중이에요…");
    const res = await S.push.sendTest();
    const one = res && res.results && res.results[0];
    if (one && (one.status === 200 || one.status === 201)) {
      UI.toast("보냈어요 · 잠금화면에서 확인해 주세요", "ok");
    } else if ((res && res.error === "no_subscription") || (one && one.error === "invalid_subscription")) {
      UI.toast("먼저 알림을 켜 주세요", "warn");
    } else {
      UI.toast("보내지 못했어요" + (one && one.status ? " (" + one.status + ")" : ""), "warn");
    }
  };
  /* 스와이프로 드러난 삭제 버튼 — 확인 창을 한 번 거친 뒤 방과 메시지를 지운다. */
  A["chat-delete"] = (arg) => {
    const ch = store.channel(arg);
    if (!ch) return;
    if (!store.canDeleteChannel(ch)) return UI.toast("기본 채널은 삭제할 수 없어요", "warn");
    const title = store.channelTitle(ch);
    const group = ch.type === "group";
    UI.confirm({
      title: group ? "이 그룹방을 삭제할까요?" : "이 대화를 삭제할까요?",
      desc: group
        ? `‘${title}’ 그룹방과 대화가 목록에서 모두 사라져요. 되돌릴 수 없어요.`
        : `${title} 님과의 1:1 대화와 메시지가 모두 사라져요. 되돌릴 수 없어요.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const route = S.router.parse();
        const wasOpen = route.name === "messages" && route.param === ch.id;
        store.removeChannel(ch.id);
        if (wasOpen) S.router.go("messages");
        S.app.refresh();
        UI.toast(group ? "그룹방을 삭제했어요" : "대화를 삭제했어요");
      },
    });
  };
  A["composer-attach"] = () => UI.toast("파일 첨부는 실제 Firebase Storage 연결 후 동작합니다.");

  /* ── 새 대화 (1:1 · 프로젝트 그룹) ──────────────────── */
  A["chat-new"] = () => {
    if (!store.canChat()) return UI.toast("메시지는 학생회 임원과 선생님만 쓸 수 있어요", "warn");
    S.ui.chatNew = { mode: "dm", name: "", picks: [] };
    S.views.newChatModal();
  };
  A["chat-new-mode"] = (arg) => {
    const st = S.ui.chatNew || (S.ui.chatNew = { mode: "dm", name: "", picks: [] });
    const nameInput = U.byId("chatGroupName");
    if (nameInput) st.name = nameInput.value;
    const picks = U.qsa('input[name="chatPick"]:checked').map((b) => b.value);
    if (picks.length) st.picks = picks;
    st.mode = arg === "group" ? "group" : "dm";
    UI.closeAll();
    S.views.newChatModal();
  };
  A["chat-pick-dm"] = (arg) => {
    const other = store.user(arg);
    if (!other) return;
    const had = store.dmWith(other.id);
    const ch = store.createDm(other.id);
    if (!ch) return;
    S.ui.chatNew = null;
    UI.closeAll();
    S.router.go("messages/" + ch.id);
    S.app.refresh();
    UI.toast(had ? `${other.name} 님과의 대화로 이동했어요` : `${other.name} 님과의 1:1 대화를 열었어요`);
  };
  A["chat-create-group"] = () => {
    const st = S.ui.chatNew || {};
    const name = (U.byId("chatGroupName")?.value || st.name || "").trim();
    const picks = U.qsa('input[name="chatPick"]:checked').map((b) => b.value);
    if (!name) {
      UI.toast("방 이름을 먼저 적어 주세요", "warn");
      U.byId("chatGroupName")?.focus();
      return;
    }
    if (!picks.length) return UI.toast("함께할 사람을 한 명 이상 골라 주세요", "warn");
    const ch = store.createGroup(name, picks);
    if (!ch) return;
    S.ui.chatNew = null;
    UI.closeAll();
    S.router.go("messages/" + ch.id);
    S.app.refresh();
    UI.toast(`‘${name}’ 그룹방을 만들었어요 · ${ch.participantIds.length}명`);
  };

  /* ── 아카이브 ────────────────────────────────────────── */
  /* 내려받을 파일(주소·첨부 데이터)이 있는 자료인지 — 없으면 화면에서 내려받기 버튼을 숨긴다. */
  function archiveFileSrc(d) {
    if (!d) return "";
    const f = d.file || {};
    return String(d.url || d.fileUrl || d.dataUrl || f.url || f.dataUrl || "").trim();
  }
  S.archiveFileSrc = archiveFileSrc;
  S.archiveHasDownload = (d) => !!(archiveFileSrc(d) || String(d?.text || d?.body || d?.summary || d?.note || d?.description || "").trim());

  /* 개별 내려받기 — 첨부 파일이 있으면 그 파일을, 없고 글이 남아 있으면 읽을 수 있는 .txt로 받는다. */
  A["archive-download"] = (arg) => {
    const d = store.archiveDoc(arg);
    if (!d) return UI.toast("자료를 찾을 수 없어요", "warn");
    const nameBase = String(d.title || "아카이브 자료").replace(/[\\/:*?"<>|]/g, "-").trim() || "아카이브 자료";
    const src = archiveFileSrc(d);
    if (src) {
      const a = document.createElement("a");
      a.href = src;
      a.download = d.fileName || d.fileNameText || nameBase;
      a.rel = "noreferrer noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 800);
      UI.toast(`‘${d.title}’ 파일을 내려받았어요`);
      return;
    }
    const text = String(d.text || d.body || d.summary || d.note || d.description || "").trim();
    if (!text) return UI.toast("이 자료에는 내려받을 파일이 없어요", "warn");
    const dept = store.dept(d.deptId);
    const head = [
      "서울미술고등학교 학생회 아카이브",
      "",
      `자료명: ${d.title || "-"}`,
      `행사: ${d.event || "-"}`,
      `부서: ${dept?.name || "공통"}`,
      `날짜: ${U.dateLabel(d.date, true)}`,
      `학년도: ${d.year || "-"}학년도`,
      `올린 사람: ${store.user(d.ownerId)?.name || "-"}`,
      `유형: ${d.type || "doc"}`,
      "",
      "─ 내용 ─",
      "",
    ].join("\r\n");
    S.downloadFile(`${nameBase}.txt`, "\uFEFF" + head + text + "\r\n", "text/plain;charset=utf-8");
    UI.toast(`‘${d.title}’ 기록을 문서로 내려받았어요`);
  };
  A["archive-info"] = (arg) => S.views.archiveInfoModal(arg);
  A["archive-del"] = (arg) => {
    const d = store.archiveDoc(arg);
    if (!d) return;
    if (!store.canRemoveArchive(d)) return UI.toast("이 자료를 지울 권한이 없어요", "warn");
    UI.closeAll();
    UI.confirm({
      title: "이 자료를 삭제할까요?",
      desc: `“${d.title}” 를 아카이브에서 지웁니다. 되돌릴 수 없어요.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.removeArchive(d.id);
        S.app.refresh();
        UI.toast(ok ? "자료를 삭제했어요" : "자료를 삭제하지 못했어요", ok ? undefined : "warn");
      },
    });
  };
  A["archive-upload"] = () => UI.toast("자료 업로드는 실제 Firebase Storage 연결 후 동작합니다.");
  A["archive-list"] = () => UI.toast("목록 보기는 다음 버전에서 추가됩니다.");

  /* ── 개인 D-Day · 시간표 ─────────────────────────────── */
  A["dday-add"] = () => {
    UI.modal({
      title: "내 D-Day 추가",
      desc: "수행평가·시험·과제·개인 일정을 내 달력에 등록해요.",
      body: h`
        <div class="field"><label class="label" for="ddTitle">일정 이름</label><input class="input" id="ddTitle" maxlength="60" placeholder="예: 동시대 미술 수행평가"></div>
        <div class="field-row">
          <div class="field"><label class="label" for="ddDate">날짜</label><input class="input" id="ddDate" type="date" value="${U.ymd(new Date())}"></div>
          <div class="field"><label class="label" for="ddType">종류</label>
            <select class="select" id="ddType"><option>수행평가</option><option>시험</option><option>과제</option><option>개인</option></select>
          </div>
        </div>
        <div class="field"><label class="label" for="ddSubject">과목 <span class="faint">(선택)</span></label><input class="input" id="ddSubject" maxlength="30" placeholder="예: 동시대 미술"></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="dday-save">추가</button>`,
    });
  };
  A["dday-save"] = () => {
    const title = U.byId("ddTitle")?.value.trim();
    const date = U.byId("ddDate")?.value;
    if (!title) return UI.toast("일정 이름을 입력해 주세요", "warn");
    if (!date) return UI.toast("날짜를 선택해 주세요", "warn");
    store.addPersonalEvent({ title, date, type: U.byId("ddType").value, subject: U.byId("ddSubject").value.trim() });
    UI.closeModal();
    S.app.refresh();
    UI.toast("내 D-Day에 추가했어요");
  };
  A["dday-toggle"] = (arg) => { store.togglePersonalEvent(arg); S.app.refresh(); };
  A["dday-del"] = (arg) => {
    const ev = (store.state.personalEvents || []).find((e) => e.id === arg);
    if (!ev) return;
    UI.confirm({
      title: "내 D-Day에서 지울까요?",
      desc: `“${ev.title}” 일정이 내 달력에서 사라집니다.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        store.removePersonalEvent(ev.id);
        S.app.refresh();
        UI.toast("일정을 지웠어요");
      },
    });
  };
  A["tt-view"] = (arg) => { S.ui.ttView = arg; S.app.refresh(); };
  A["tt-grade"] = (arg) => {
    const pref = store.timetablePref();
    store.setTimetablePref(arg, pref.cls);
    S.app.refresh();
    if (S.neis) S.neis.syncTimetable(Number(arg), pref.cls, { silent: true });
  };
  A["tt-class"] = (arg) => {
    const pref = store.timetablePref();
    store.setTimetablePref(pref.grade, arg);
    S.app.refresh();
    if (S.neis) S.neis.syncTimetable(pref.grade, Number(arg), { silent: true });
  };
  /* ── 학교 소식 ─────────────────────────────────────────── */
  A["school-news-view"] = (arg) => S.views.schoolNewsModal(arg);
  A["school-info"] = () => {
    const site = store.schoolSite() || {};
    UI.modal({
      title: site.name || "서울미술고등학교",
      desc: "학교 대표 정보",
      body: h`
        <div>
          ${UI.kv("주소", site.address || "—")}
          ${UI.kv("대표전화", site.phoneNote || site.phone || "—")}
          ${UI.kv("팩스", site.fax || "—")}
          ${UI.kv("홈페이지", site.url || "seoul-art.sen.hs.kr")}
        </div>
        <p class="mt-12" style="font-size:11.5px;line-height:1.6;color:var(--gray-40)">
          학교 공식 홈페이지 하단에 적힌 정보를 그대로 옮겼습니다. 방문 전에 홈페이지에서 다시 확인해 주세요.
        </p>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${site.url ? h`<a class="btn" href="${site.url}" target="_blank" rel="noopener">${icon("external")} 홈페이지 열기</a>` : ""}`,
    });
  };

  /* ── 학생 홈 히어로 · 공지 북마크 · 시간표 동기화 ─────── */
  /* 배너를 누르면 공지사항 화면으로 가서 그 공지의 상세를 바로 연다. */
  A["hero-open"] = () => {
    const { items } = S.views.heroList();
    if (!items.length) return;
    const idx = ((S.ui.heroIndex || 0) % items.length + items.length) % items.length;
    const notice = items[idx];
    if (!notice) return;
    /* 1번 인사 슬라이드는 공지가 아니므로 누르면 다음 소식으로 넘긴다. */
    if (notice.kind === "greet") {
      if (items.length > 1) {
        S.ui.heroIndex = (idx + 1) % items.length;
        S.views.heroRefresh();
      }
      return;
    }
    S.ui.pendingNotice = notice.id;
    if (S.router.current().name === "notices") {
      S.ui.pendingNotice = null;
      S.views.noticeModal(notice.id);
    } else {
      S.router.go("notices");
    }
  };
  A["hero-next"] = () => {
    const { items } = S.views.heroList();
    if (items.length < 2) return;
    S.ui.heroIndex = ((S.ui.heroIndex || 0) + 1) % items.length;
    S.views.heroRefresh();
  };
  A["notice-bookmark"] = (arg) => {
    const on = store.toggleNoticeBookmark(arg);
    S.app.refresh();
    UI.toast(on ? "북마크에 저장했어요" : "북마크를 해제했어요");
  };
  A["tt-sync"] = () => {
    const pref = store.timetablePref();
    if (!S.neis) return UI.toast("NEIS 연동을 준비하고 있어요", "warn");
    UI.toast("나이스에서 시간표를 가져오는 중이에요…");
    S.neis.syncTimetable(pref.grade, pref.cls);
  };
  A["meals-sync"] = () => {
    if (!S.neis) return UI.toast("NEIS 연동을 준비하고 있어요", "warn");
    UI.toast("나이스에서 급식을 가져오는 중이에요…");
    S.neis.syncMeals({ force: true });
  };
  A["schedule-sync"] = () => {
    if (!S.neis) return UI.toast("NEIS 연동을 준비하고 있어요", "warn");
    UI.toast("나이스에서 학사일정을 가져오는 중이에요…");
    S.neis.syncSchedule();
  };

  /* ── 커뮤니티 ─────────────────────────────────────────── */
  A["community-cat"] = (arg) => { S.ui.communityCat = arg; S.app.refresh(); };
  A["community-write-cat"] = (arg) => { S.ui.communityWriteCat = arg; S.app.refresh(); };
  A["community-open"] = (arg) => { store.viewPost(arg); S.router.go("community/" + arg); };
  A["community-compose"] = () => {
    if (!requireApproved("커뮤니티")) return;
    S.ui.communityWriteCat = S.ui.communityWriteCat || "자유";
    S.views.communityCompose();
  };
  A["community-post"] = () => {
    if (!requireApproved("커뮤니티")) return;
    const title = (U.byId("cmTitle")?.value || "").trim();
    const body = U.byId("cmBody")?.value.trim();
    if (!title) return UI.toast("제목을 적어 주세요", "warn");
    if (!body || body.length < 5) return UI.toast("내용을 5자 이상 적어 주세요", "warn");
    const cleaned = store.cleanCommunityText(body);
    store.addCommunityPost({ category: S.ui.communityWriteCat, title: store.cleanCommunityText(title).text, body: cleaned.text });
    UI.closeModal();
    S.app.refresh();
    UI.toast(cleaned.hit ? "일부 표현을 가리고 올렸어요" : "글을 올렸어요");
  };
  A["community-like"] = (arg) => { if (!requireApproved("커뮤니티")) return; store.toggleLike(arg); S.app.refresh(); };
  A["community-bookmark"] = (arg) => {
    const on = store.toggleBookmark(arg);
    S.app.refresh();
    UI.toast(on ? "북마크에 저장했어요" : "북마크를 해제했어요");
  };
  A["community-hide"] = (arg) => {
    store.hidePost(arg);
    S.router.go("community");
    UI.toast("이 글을 숨겼어요");
  };
  /* 내가 쓴 글 삭제 (적은 사람 · 인권부 · 회장단 · 선생님) */
  A["community-delete"] = (arg) => {
    const p = store.post(arg);
    if (!p) return;
    if (!store.canDeletePost(p)) return UI.toast("이 글을 지울 권한이 없어요", "warn");
    UI.confirm({
      title: "이 글을 삭제할까요?",
      desc: "댓글도 함께 사라지고 되돌릴 수 없어요.",
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.removeCommunityPost(p.id);
        if (ok) S.router.go("community");
        S.app.refresh();
        UI.toast(ok ? "글을 삭제했어요" : "글을 삭제하지 못했어요", ok ? undefined : "warn");
      },
    });
  };
  A["community-block"] = (arg) => {
    const p = store.post(arg);
    if (!p) return;
    store.blockNick(p.nick);
    S.router.go("community");
    UI.toast(`${p.nick} 님의 글을 더 보지 않아요`, "warn");
  };
  A["comment-hide"] = (arg) => {
    const [postId, commentId] = String(arg).split("|");
    store.moderateComment(postId, commentId, "hide");
    S.app.refresh();
    UI.toast("댓글을 숨겼어요");
  };
  A["comment-block"] = (arg) => {
    const [postId, commentId] = String(arg).split("|");
    const p = store.post(postId);
    const c = p?.comments.find((x) => x.id === commentId);
    if (!c) return;
    store.blockNick(c.nick);
    S.app.refresh();
    UI.toast(`${c.nick} 님의 댓글을 더 보지 않아요`, "warn");
  };
  A["comment-reply"] = (arg) => {
    const [, nick] = String(arg).split("|");
    const input = U.byId("commentBody");
    if (!input) return;
    input.value = `@${nick} `;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };
  A["comment-submit"] = (arg) => {
    if (!requireApproved("커뮤니티")) return;
    const input = U.byId("commentBody");
    const body = input?.value.trim();
    if (!body) return UI.toast("댓글을 입력해 주세요", "warn");
    const cleaned = store.cleanCommunityText(body);
    const me = store.me();
    const anon = S.ui.commentAnon !== false;
    const nick = anon || !me ? null : `${me.name}`;
    store.addComment(arg, cleaned.text, nick ? { nick } : {});
    S.app.refresh();
    UI.toast(cleaned.hit ? "일부 표현을 가리고 등록했어요" : "댓글을 등록했어요");
  };
  A["community-comments"] = (arg) => S.router.go("community/" + arg);

  A["community-report"] = (arg) => {
    UI.modal({
      title: "신고하기",
      desc: "신고 내용은 인권부만 확인합니다.",
      body: h`
        <div class="report-reasons">
          ${["욕설 · 비방", "개인정보 노출", "광고 · 도배", "허위 사실", "기타"].map((r, i) => h`
            <label class="check" style="padding:8px 0;border-bottom:1px solid var(--line-soft)">
              <input type="radio" name="reportReason" value="${r}" ${i === 0 ? "checked" : ""}>${r}
            </label>`)}
        </div>
        <div class="callout mt-12">${icon("shield")}<div>신고 3회가 쌓이면 글이 자동으로 숨겨지고 인권부가 검토합니다.</div></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn btn-danger" data-action="community-report-submit" data-arg="${arg}">신고 접수</button>`,
    });
  };
  A["comment-report"] = (arg) => {
    const [postId, commentId] = String(arg).split("|");
    const reasonHtml = h`
      <div class="report-reasons">
        ${["욕설 · 비방", "개인정보 노출", "광고 · 도배", "허위 사실", "기타"].map((r, i) => h`
          <label class="check" style="padding:8px 0;border-bottom:1px solid var(--line-soft)">
            <input type="radio" name="commentReportReason" value="${r}" ${i === 0 ? "checked" : ""}>${r}
          </label>`)}
      </div>`;
    UI.modal({
      title: "댓글 신고",
      desc: "신고 내용은 인권부만 확인합니다.",
      body: h`${reasonHtml}<div class="callout mt-12">${icon("shield")}<div>신고 3회가 쌓이면 댓글이 자동으로 숨겨지고 인권부가 검토합니다.</div></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn btn-danger" data-action="comment-report-submit" data-arg="${postId}|${commentId}">신고 접수</button>`,
    });
  };
  A["comment-report-submit"] = (arg) => {
    if (!requireApproved("커뮤니티")) return;
    const [postId, commentId] = String(arg).split("|");
    const reason = document.querySelector('input[name="commentReportReason"]:checked')?.value || "기타";
    const c = store.reportComment(postId, commentId, reason);
    UI.closeAll();
    S.app.refresh();
    UI.toast(c?.hidden ? "신고가 누적되어 댓글이 숨김 처리됐어요" : "댓글 신고를 접수했어요");
  };

  A["community-report-submit"] = (arg) => {
    if (!requireApproved("커뮤니티")) return;
    const reason = document.querySelector('input[name="reportReason"]:checked')?.value || "기타";
    const p = store.reportPost(arg, reason);
    UI.closeModal();
    S.app.refresh();
    UI.toast(p?.hidden ? "신고가 누적되어 인권부 검토로 넘겼어요" : "신고를 접수했어요. 인권부가 확인합니다.");
  };

  /* ── 인권부 익명 게시판 관리 ──────────────────────────── */
  A.moderate = (arg) => {
    const [id, action] = String(arg).split("|");
    if (action === "delete") {
      UI.confirm({
        title: "글을 삭제할까요?",
        desc: "삭제한 글은 학생 화면에서 사라지고 복구할 수 없습니다.",
        confirmLabel: "삭제",
        danger: true,
        onConfirm() {
          store.moderatePost(id, "delete");
          S.app.refresh();
          UI.toast("글을 삭제했어요");
        },
      });
      return;
    }
    store.moderatePost(id, action);
    S.app.refresh();
    UI.toast(action === "hide" ? "글을 숨김 처리했어요" : action === "show" ? "다시 표시했어요" : "신고를 반려했어요");
  };
  A["moderate-comment"] = (arg) => {
    const [postId, commentId, action] = String(arg).split("|");
    if (action === "delete") {
      UI.confirm({
        title: "댓글을 삭제할까요?",
        desc: "삭제한 댓글은 복구할 수 없습니다.",
        confirmLabel: "삭제",
        danger: true,
        onConfirm() {
          store.moderateComment(postId, commentId, "delete");
          S.app.refresh();
          UI.toast("댓글을 삭제했어요");
        },
      });
      return;
    }
    store.moderateComment(postId, commentId, action);
    S.app.refresh();
    UI.toast(action === "hide" ? "댓글을 숨김 처리했어요" : action === "show" ? "다시 표시했어요" : "신고를 반려했어요");
  };
  A["banned-add"] = () => {
    const w = U.byId("bannedWord")?.value.trim();
    if (!w) return UI.toast("금칙어를 입력해 주세요", "warn");
    store.addBannedWord(w);
    S.app.refresh();
    UI.toast("금칙어를 추가했어요");
  };
  A["banned-del"] = (arg) => { store.removeBannedWord(arg); S.app.refresh(); };

  /* ── 관리자 ──────────────────────────────────────────── */
  A["approve-open"] = (arg) => {
    const u = store.user(arg);
    if (!u) return;
    /* 교사 신청은 부서 배정 화면을 쓰지 않는다 — 바로 선생님 승인으로 보낸다. */
    if (u.signupRole === "teacher") return A["verify-approve"](arg);
    const canTeacher = store.canApproveTeacher();
    UI.closeModal();
    UI.modal({
      title: `${u.name} 승인`,
      desc: "부서와 직책을 배정하면 바로 워크스페이스가 열립니다.",
      body: h`
        <div class="row gap-10 mb-12">
          ${UI.avatar(u, "avatar-lg")}
          <div><div class="strong">${u.name}</div><div class="faint" style="font-size:11.5px">${[u.studentId, U.studentClassLabel(u.studentId)].filter(Boolean).join(" · ")} · ${u.email}</div></div>
        </div>
        ${S.views.rosterCheckBlock ? S.views.rosterCheckBlock(u) : ""}
        <div class="field mt-12">
          <label class="label" for="apDept">부서</label>
          <select class="select" id="apDept">
            ${store.state.departments.map((d) => h`<option value="${d.id}" ${u.requestedDept === d.id ? "selected" : ""}>${d.name}</option>`)}
          </select>
        </div>
        <div class="field-row">
          <div class="field"><label class="label" for="apPosition">직책</label>
            <select class="select" id="apPosition"><option>차장</option><option>부장</option></select>
          </div>
          <div class="field"><label class="label" for="apRole">권한</label>
            <select class="select" id="apRole">
              <option value="member">${store.roleLabel("member", { deptId: "x" })} (부서 임원)</option>
              <option value="vice">${store.roleLabel("vice")} (전체 열람)</option>
              ${canTeacher ? h`<option value="teacher">${store.roleLabel("teacher")}</option>` : ""}
            </select>
          </div>
        </div>
        ${canTeacher ? h`<div class="helper">‘선생님’을 고르면 학생회 부서 없이 전 부서를 열람·결재하는 선생님 계정이 됩니다.</div>` : ""}
        <div class="callout">${icon("info")}<div>승인 후에도 구성원 관리에서 부서·직책을 바꿀 수 있어요.</div></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="approve-confirm" data-arg="${u.id}">승인하고 부서 배정</button>`,
    });
  };
  A["approve-confirm"] = (arg) => {
    const deptId = U.byId("apDept").value;
    const position = U.byId("apPosition").value;
    const role = U.byId("apRole").value;
    const u = store.approve(arg, { deptId, position, role });
    UI.closeModal();
    if (!u) return UI.toast("승인하지 못했어요. 권한을 확인해 주세요.", "warn");
    pushToUsers([u.id], {
      title: "✅ [가입 승인]",
      body: `${u.name} 님의 가입이 승인됐어요. 이제 서울미술고등학교+를 쓸 수 있어요.`,
      url: S.push && S.push.appUrl ? S.push.appUrl("/home") : null,
      tag: "sgms-signup-result",
    });
    S.app.refresh();
    UI.toast(role === "teacher" ? `${u.name}님을 선생님으로 승인했어요` : `${u.name}님을 ${u.position}(으)로 승인했어요`);
  };
  A["reject-open"] = (arg) => {
    const u = store.user(arg);
    UI.modal({
      title: `${u.name} 가입 거부`,
      desc: "거부 사유는 학생에게 안내됩니다.",
      body: h`<div class="field"><label class="label" for="rejectReason">사유</label><textarea class="textarea" id="rejectReason" style="min-height:80px" placeholder="예: 이번 학기 부서 정원이 마감되었습니다."></textarea></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn btn-danger" data-action="reject-confirm" data-arg="${arg}">거부</button>`,
    });
  };
  A["reject-confirm"] = (arg) => {
    const reason = U.byId("rejectReason")?.value.trim() || "가입이 승인되지 않았습니다.";
    store.reject(arg, reason);
    pushToUsers([arg], {
      title: "🔴 [가입 거절]",
      body: `가입이 승인되지 않았어요. 사유: ${reason}`,
      url: S.push && S.push.appUrl ? S.push.appUrl("/pending") : null,
      tag: "sgms-signup-result",
    });
    UI.closeAll();
    S.app.refresh();
    UI.toast("가입을 거부했어요");
  };
  /* 구성원 관리 — 신분 칩(전체 / 학생회 / 일반 학생 / 선생님) */
  A["member-kind"] = (arg) => {
    const f = (S.ui.memberFilter = S.ui.memberFilter || { q: "", dept: "all", role: "all" });
    if (arg === "council") { f.dept = "all"; f.role = "council"; }
    else if (arg === "student") { f.dept = "student"; f.role = "all"; }
    else if (arg === "teacher") { f.dept = "teacher"; f.role = "all"; }
    else { f.dept = "all"; f.role = "all"; }
    S.app.refresh();
  };
  A["member-edit"] = (arg) => {
    const u = store.user(arg);
    if (!u) return;
    const canTeacher = store.canApproveTeacher();
    UI.modal({
      title: `${u.name} 정보`,
      desc: u.email,
      body: h`
        <div class="field"><label class="label" for="meStudentId">학번</label>
          <input class="input" id="meStudentId" inputmode="numeric" maxlength="5" value="${u.studentId || ""}" placeholder="예: 20328" autocomplete="off">
          <div class="helper" id="meClassLabel">${U.parseStudentId(u.studentId) ? `${U.parseStudentId(u.studentId).full} · 학번으로 확인됨` : "학번을 넣으면 학년·반이 자동으로 표시됩니다"}</div>
          <div class="helper">학번을 바꾸면 그 학번으로 로그인해도 같은 계정으로 이어집니다(비밀번호 그대로). 학년·반도 새 학번을 따라 바뀝니다.</div>
        </div>
        <div class="field"><label class="label" for="meDept">소속</label>
          <select class="select" id="meDept">
            <option value="" ${u.deptId ? "" : "selected"}>일반 학생 (부서 없음)</option>
            ${store.state.departments.map((d) => h`<option value="${d.id}" ${u.deptId === d.id ? "selected" : ""}>학생회 · ${d.name}</option>`)}
          </select>
          <div class="helper">학생회 부서를 고르면 학생회 워크스페이스가 열리고, ‘일반 학생’이면 학생 앱만 씁니다.</div>
        </div>
        <div class="field"><label class="label" for="mePosition">직책</label>
          <input class="input" id="mePosition" list="mePositions" value="${u.position || ""}" placeholder="예: 선도부 차장">
          <datalist id="mePositions"><option value="부장"></option><option value="차장"></option><option value="전교회장"></option><option value="전교부회장"></option><option value="선생님"></option></datalist>
        </div>
        <div class="field"><label class="label" for="meRole">권한</label>
          <select class="select" id="meRole">
            <option value="student" ${u.role === "student" || (!u.deptId && u.role === "member") ? "selected" : ""}>${store.roleLabel("student")}</option>
            <option value="member" ${u.deptId && u.role === "member" ? "selected" : ""}>${store.roleLabel("member", { deptId: "x" })} (학생회 부서)</option>
            <option value="vice" ${u.role === "vice" ? "selected" : ""}>${store.roleLabel("vice")} (전체 열람)</option>
            ${u.role === "admin" ? h`<option value="admin" selected>${store.roleLabel("admin")}</option>` : ""}
            ${canTeacher ? h`<option value="teacher" ${u.role === "teacher" ? "selected" : ""}>${store.roleLabel("teacher")}</option>` : ""}
          </select>
          <div class="helper">‘${store.roleLabel("student")}’은 학생 앱만, ‘부원’은 학생회 워크스페이스까지 씁니다. ‘${store.roleLabel("teacher")}’은 학생회 부서 없이 전 부서를 열람·결재합니다.</div>
        </div>`,
      footer: h`
        ${store.canRemoveMember(u) ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="member-del" data-arg="${u.id}">${icon("trash")} 구성원 삭제</button>` : ""}
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="member-save" data-arg="${u.id}">저장</button>`,
    });
  };
  A["member-save"] = (arg) => {
    const u = store.user(arg);
    const deptId = U.byId("meDept").value || null;
    const role = U.byId("meRole").value;
    const position = U.byId("mePosition").value.trim();
    const oldId = String(u?.studentId || "").trim();
    const typedId = (U.byId("meStudentId")?.value || "").replace(/\D/g, "").slice(0, 5);
    /* 학번에는 학년·반이 실려 있다 — 읽히지 않는 5자리는 저장하지 않는다. */
    if (typedId && !U.isStudentId(typedId)) {
      return UI.toast("학번 5자리를 확인해 주세요 — 20328처럼 학년(1~3)·반(01~05)·번호(01~99)로 읽혀야 해요", "warn");
    }
    /* 선생님 권한은 회장단·최고관리자·기존 교사만 줄 수 있다(화면에서 숨기는 것과 별개로 여기서도 막는다). */
    if (role === "teacher" && !store.canApproveTeacher()) {
      return UI.toast("선생님 권한은 회장단·선생님만 줄 수 있어요", "warn");
    }
    let nextRole = role;
    let nextDept = deptId;
    let nextPosition = position;
    if (role === "teacher") {
      /* 선생님은 학생회 부서(deptId)에 넣지 않는다 — 학교 소속 부서는 schoolDept 로만 남긴다.
         직책도 학생 직책(부장·차장) 대신 “선생님”으로 둔다. */
      nextRole = "teacher";
      nextDept = null;
      if (!/선생님/.test(nextPosition)) nextPosition = "선생님";
    } else {
      /* 소속과 권한을 서로 맞춘다 — 부서가 없으면 일반 학생, 부서가 있으면 학생회 임원. */
      if (!deptId && ["student", "member"].includes(role)) nextRole = "student";
      if (deptId && role === "student") nextRole = "member";
    }
    store.updateUser(arg, {
      deptId: nextDept,
      position: !nextDept && nextRole === "student" ? (nextPosition || "학생") : nextPosition,
      role: nextRole,
      ...(typedId ? { studentId: typedId } : {}),
    });    if (typedId && typedId !== oldId) {
      /* 새 학번으로 로그인해도 같은 계정으로 이어지게 별칭을 남긴다. */
      const link = store.linkAccountToStudentId(arg, typedId, oldId);
      if (link) UI.toast(`${link.to} 학번으로 이어 두었어요. 새 학번 + 기존 비밀번호로 로그인할 수 있어요`);
    }
    UI.closeModal();
    S.app.refresh();
    UI.toast("구성원 정보를 저장했어요");
  };
  /* ── 구성원 삭제(내보내기) ─────────────────────────────
     계정 문서를 지우면 앱에서 사라지고, 다시 로그인하면 가입 승인 대기로 돌아온다. */
  A["member-del"] = (arg) => {
    const u = store.user(arg);
    if (!u) return;
    if (!store.canRemoveMember(u)) {
      return UI.toast("이 구성원을 지울 권한이 없어요(본인·최고 관리자 계정은 지울 수 없습니다)", "warn");
    }
    UI.closeAll();
    UI.confirm({
      title: `${u.name} 님을 구성원에서 지울까요?`,
      desc: `${u.studentId ? u.studentId + " · " : ""}${store.roleDisplay(u)} 계정이 앱에서 빠집니다. 다시 로그인하면 가입 승인 대기로 돌아오고, 승인해야 다시 들어올 수 있어요.`,
      confirmLabel: "구성원 삭제",
      danger: true,
      onConfirm() {
        const ok = store.removeUser(u.id);
        S.app.refresh();
        UI.toast(ok ? `${u.name} 님을 구성원에서 지웠어요` : "구성원을 지우지 못했어요", ok ? undefined : "warn");
      },
    });
  };
  A["new-year-prepare"] = () => {
    const thisYear = store.state.meta.currentYear || new Date().getFullYear();
    UI.modal({
      title: `${thisYear + 1}학년도 준비`,
      desc: "학년도가 바뀔 때 아래 순서로 넘기면 됩니다. 지금은 한 단계씩 직접 하면 돼요.",
      body: h`
        <div class="timeline">
          <div class="timeline-item ok"><b>1. 새 명렬표 올리기</b><div class="faint">${thisYear + 1}학년도 학번·이름 — 올리면 이름이 같은 계정의 학번이 자동으로 이어져요.</div></div>
          <div class="timeline-item"><b>2. 부서·직책 정리</b><div class="faint">졸업생은 구성원 관리에서 전출 처리하고, 신입 임원의 부서·직책을 배정해요.</div></div>
          <div class="timeline-item"><b>3. 지난 기록 보관</b><div class="faint">${thisYear}학년도 기록은 아카이브에서 읽기 전용으로 남습니다.</div></div>
          <div class="timeline-item"><b>4. 선도·예산 새로 시작</b><div class="faint">선도 근무표와 급식선도 누적, 예산 집행 내역은 새 학년도에 새로 쌓입니다.</div></div>
        </div>
        <div class="callout callout-warn mt-16">${icon("alert")}<div>명렬표를 저장하면 계정의 학번이 바뀌니, 진급 명단이 확정된 뒤에 올려 주세요.</div></div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <a class="btn" href="#/admin/roster" data-modal-close="1">명렬표 관리로 가기</a>`,
    });
  };
  A["roster-parse"] = () => {
    const text = U.byId("rosterText")?.value || "";
    try {
      const map = U.parseRoster(text);
      /* 붙여넣기에서 빠진 줄을 그대로 알려 준다 — 학번이 5자리 규칙(학년·반·번호)에
         맞지 않으면 저장되지 않으므로, 조용히 사라지면 반·번호가 빈 학생이 생긴다. */
      const examples = [];
      if (!/^\s*[\[{]/.test(text)) {
        text.split(/\r?\n/).forEach((line) => {
          const raw = line.trim();
          if (!raw || examples.length >= 6) return;
          const m = raw.match(/^(\d{4,6})[\s,\t]+(.+)$/);
          if (!m) { examples.push(`${raw.slice(0, 24)} — 형식 확인`); return; }
          const name = String(m[2]).trim();
          if (!U.isStudentId(m[1])) examples.push(`${m[1]} ${name} — 학번 확인(1~3학년 · 1~5반)`);
          else if (!name || name.length > 20) examples.push(`${m[1]} — 이름 확인`);
        });
      }
      S.ui.rosterPreview = map;
      S.ui.rosterCsv = S.sheet.toCsv(map);
      S.ui.rosterMeta = {
        fileName: "", sheetName: "", kind: "text",
        stats: { accepted: Object.keys(map).length, mode: "text", examples },
      };
      S.app.refresh();
      UI.toast(`${Object.keys(map).length}명을 ‘학번,이름’ CSV로 정리했어요`);
    } catch (e) {
      UI.toast(e.message, "warn");
    }
  };
  /* 명렬표를 저장한 뒤 — 새 학번으로 바뀐 계정을 그대로 이어 준다.
     (이름이 명렬표에서 유일할 때만. 동명이인은 목록으로 알려 준다) */
  function linkRosterAccounts(map, { quiet = false } = {}) {
    /* 같은 명렬표를 그대로 다시 저장했을 때는 조용히 넘어간다(안내가 반복되지 않게). */
    const ids = Object.keys(map).sort().join(",");
    const seen = S.ui.rosterLinkSeen;
    S.ui.rosterLinkSeen = { ids };
    const unchanged = !!(seen && seen.ids === ids);
    const plan = store.rosterLinkPlan(map);
    if (!plan.links.length && (quiet || unchanged || !plan.ambiguous.length)) return;
    const res = store.applyRosterLinks(plan);
    if (res.linked) {
      UI.toast(`${res.linked}명의 계정을 새 학번에 이어 줬어요. 새 학번 + 기존 비밀번호로 로그인합니다`);
    }
    if (plan.ambiguous.length) {
      UI.modal({
        title: "학번을 자동으로 잇지 못한 계정이 있어요",
        desc: "이름이 겹쳐 자동으로 연결하지 않았습니다. 구성원 관리에서 학번을 직접 바꿔 주세요.",
        body: h`<div class="stack-12">${plan.ambiguous.map((a) => h`
          <div class="row gap-8" style="justify-content:space-between">
            <span style="font-weight:600">${a.name}</span>
            <span class="faint" style="font-size:11.5px">명렬표 ${a.ids}명 · 계정 ${a.users}명</span>
          </div>`)}</div>`,
        footer: h`<button class="btn btn-secondary" data-modal-close="1">닫기</button>
          <a class="btn" href="#/admin/members" data-modal-close="1">구성원 관리로</a>`,
      });
    } else if (res.linked && plan.missing.length) {
      UI.toast(`${plan.missing.length}명은 새 명렬표에서 이름을 찾지 못해 연결하지 못했어요`, "warn");
    }
  }

  A["roster-save"] = () => {
    const text = U.byId("rosterText")?.value;
    let map = S.ui.rosterPreview;
    if (text && text.trim()) {
      try { map = U.parseRoster(text); } catch (e) { return UI.toast(e.message, "warn"); }
    }
    if (!map || !Object.keys(map).length) return UI.toast("먼저 명렬표를 올리거나 붙여넣고 미리보기를 확인해 주세요", "warn");
    store.saveRoster(map);
    linkRosterAccounts(map);
    S.ui.rosterPreview = null;
    S.ui.rosterCsv = "";
    S.ui.rosterMeta = null;
    S.app.refresh();
    UI.toast(`${Object.keys(map).length}명 명렬표를 저장했어요`);
  };
  A["roster-download"] = async () => {
    const map = store.state.roster || {};
    const n = Object.keys(map).length;
    try {
      await S.sheet.downloadXlsx(map, S.sheet.filename("xlsx"));
      UI.toast(n ? `현재 명렬표 ${n}명을 엑셀(.xlsx)로 내려받았어요` : "머리글만 있는 빈 양식(.xlsx)을 내려받았어요");
    } catch (e) {
      UI.toast(e.message || "엑셀로 내려받지 못했어요", "warn");
    }
  };
  A["roster-template"] = async () => {
    try {
      await S.sheet.downloadTemplate();
      UI.toast("명렬표 양식(.xlsx)을 내려받았어요");
    } catch (e) {
      UI.toast(e.message || "양식을 내려받지 못했어요", "warn");
    }
  };
  A["roster-download-csv"] = () => {
    const map = S.ui.rosterPreview || store.state.roster || {};
    const n = Object.keys(map).length;
    if (!n) return UI.toast("내려받을 명렬표가 없어요. 엑셀을 올리거나 먼저 저장해 주세요", "warn");
    S.sheet.downloadCsv(map, S.sheet.filename("csv"));
    UI.toast(`${n}명을 ‘학번,이름’ CSV로 내려받았어요`);
  };
  A["roster-copy-csv"] = () => {
    const area = U.byId("rosterText");
    const text = (area?.value || "").trim() || S.sheet.toCsv(S.ui.rosterPreview || store.state.roster || {}).trim();
    if (!text) return UI.toast("복사할 명렬표가 없어요", "warn");
    copyText(text)
      .then(() => UI.toast("‘학번,이름’ CSV를 복사했어요"))
      .catch(() => UI.toast("복사하지 못했어요. 입력창을 길게 눌러 직접 복사해 주세요", "warn"));
  };

  /* ── 저장된 명렬표 — 한 명씩 고치기 · 지우기 · 추가 ─────────
     저장 경로는 새로 만들지 않고 기존 roster-save와 same store.saveRoster()를 쓴다.
     (state.roster 전체를 Firestore v2_roster/main 문서 하나로 다시 쓴다) */
  const rmState = () => S.rosterManage.state();
  const rmMap = () => Object.assign({}, store.state.roster || {});
  const rmId = (v) => String(v == null ? "" : v).replace(/[^\d]/g, "").slice(0, 5);
  const rmName = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 20);
  const rmSorted = (list) => list.sort((a, b) => String(a).localeCompare(String(b), "en", { numeric: true }));
  /* 명렬표 학번은 5자리이면서 학년(1~3)·반(01~05)·번호(01~99)로 읽혀야 한다.
     학번이 곲 학년·반이므로, 읽히지 않는 학번을 넣으면 그 학생은 반을 잃는다. */
  function rmIdProblem(id) {
    if (!/^\d{5}$/.test(id)) return "학번은 숫자 5자리로 넣어 주세요 (예: 20328)";
    if (!U.isStudentId(id)) return "학번 5자리를 확인해 주세요 — 20328처럼 학년(1~3)·반(01~05)·번호(01~99)로 읽혀야 해요";
    return "";
  }

  /* 다시 그리기 전에 목록 스크롤 위치를 기억하고, 방금 바꾼 행은 그 자리로 데려간다. */
  function rmSnapScroll() {
    const box = U.qs(".rm-list");
    if (box) rmState().scroll = box.scrollTop;
  }
  function rmFlash(id) {
    const m = rmState();
    m.flash = id;
    m.reveal = id;
    setTimeout(() => {
      if (rmState().flash === id) rmState().flash = null;
    }, 1800);
  }

  A["roster-add"] = () => {
    const m = rmState();
    const idEl = U.byId("rosterAddId");
    const nameEl = U.byId("rosterAddName");
    const id = rmId(idEl ? idEl.value : m.addId);
    const name = rmName(nameEl ? nameEl.value : m.addName);
    m.addId = id;
    m.addName = name;
    if (!/^\d{5}$/.test(id)) {
      UI.toast("학번은 숫자 5자리로 넣어 주세요 (예: 20328)", "warn");
      if (idEl) idEl.focus();
      return;
    }
    const problem = rmIdProblem(id);
    if (problem) {
      UI.toast(problem, "warn");
      if (idEl) idEl.focus();
      return;
    }
    if (!name) {
      UI.toast("이름을 넣어 주세요", "warn");
      if (nameEl) nameEl.focus();
      return;
    }
    const map = rmMap();
    if (Object.prototype.hasOwnProperty.call(map, id)) {
      UI.toast(`${id} 학번은 이미 ${map[id]} 님으로 등록되어 있어요`, "warn");
      rmSnapScroll();
      m.confirm = null;
      m.edit = { original: id, id, name: map[id] };
      m.reveal = id;
      S.app.refresh();
      return;
    }
    map[id] = name;
    rmSnapScroll();
    store.saveRoster(map);
    m.addId = "";
    m.addName = "";
    m.edit = null;
    m.confirm = null;
    /* 새 학생이 지금 목록에 보이도록 검색·학년 필터를 풀고, 필요하면 더 보여 준다. */
    m.q = "";
    m.grade = "all";
    const idx = rmSorted(Object.keys(map)).indexOf(id);
    if (idx >= 0 && idx >= m.limit) m.limit = idx + 20;
    rmFlash(id);
    S.app.refresh({ focus: "rosterAddId" });
    UI.toast(`${name} (${id}) 님을 명렬표에 추가했어요`);
  };

  A["roster-edit"] = (arg) => {
    const m = rmState();
    const map = rmMap();
    if (!(arg in map)) return UI.toast("이미 지워진 학생이에요", "warn");
    rmSnapScroll();
    m.confirm = null;
    m.flash = null;
    m.edit = { original: arg, id: arg, name: map[arg] };
    m.reveal = arg;
    /* focus는 다시 그리기 전에 예약해야 이번 렌더가 끝난 뒤 실행된다. */
    S.app.after(() => {
      const el = U.byId("rosterEditName");
      if (!el) return;
      el.focus({ preventScroll: true });
      const n = el.value.length;
      if (el.setSelectionRange) el.setSelectionRange(n, n);
    });
    S.app.refresh();
  };

  A["roster-edit-cancel"] = () => {
    const m = rmState();
    m.edit = null;
    S.app.refresh();
  };

  A["roster-edit-save"] = (arg) => {
    const m = rmState();
    const map = rmMap();
    const original = m.edit ? m.edit.original : arg;
    if (!original || !(original in map)) {
      m.edit = null;
      S.app.refresh();
      return UI.toast("이미 지워진 학생이에요", "warn");
    }
    const idEl = U.byId("rosterEditId");
    const nameEl = U.byId("rosterEditName");
    const id = rmId(idEl ? idEl.value : m.edit.id);
    const name = rmName(nameEl ? nameEl.value : m.edit.name);
    if (!name) {
      UI.toast("이름을 넣어 주세요", "warn");
      if (nameEl) nameEl.focus();
      return;
    }
    if (id !== original && !/^\d{5}$/.test(id)) {
      UI.toast("학번은 숫자 5자리로 넣어 주세요 (예: 20328)", "warn");
      if (idEl) idEl.focus();
      return;
    }
    if (id !== original) {
      const problem = rmIdProblem(id);
      if (problem) {
        UI.toast(problem, "warn");
        if (idEl) idEl.focus();
        return;
      }
    }
    if (id !== original && Object.prototype.hasOwnProperty.call(map, id)) {
      UI.toast(`${id} 학번은 이미 ${map[id]} 님으로 등록되어 있어요`, "warn");
      if (idEl) idEl.focus();
      return;
    }
    if (id === original && name === map[original]) {
      m.edit = null;
      S.app.refresh();
      return UI.toast("바뀐 내용이 없어요");
    }
    const next = {};
    Object.keys(map).forEach((key) => {
      if (key === original) next[id] = name;
      else next[key] = map[key];
    });
    rmSnapScroll();
    store.saveRoster(next);
    if (id !== original) linkRosterAccounts(next, { quiet: true });
    m.edit = null;
    rmFlash(id);
    S.app.refresh();
    UI.toast(`${name} (${id}) 님의 정보를 고쳤어요`);
  };

  A["roster-delete"] = (arg) => {
    const m = rmState();
    if (!(arg in rmMap())) return UI.toast("이미 지워진 학생이에요", "warn");
    rmSnapScroll();
    m.edit = null;
    m.flash = null;
    m.confirm = arg;
    S.app.after(() => {
      const el = U.qs(`[data-action="roster-delete-confirm"][data-arg="${arg}"]`);
      if (el) el.focus({ preventScroll: true });
    });
    S.app.refresh();
  };

  A["roster-delete-cancel"] = () => {
    rmState().confirm = null;
    S.app.refresh();
  };

  A["roster-delete-confirm"] = (arg) => {
    const m = rmState();
    const map = rmMap();
    if (!(arg in map)) {
      m.confirm = null;
      S.app.refresh();
      return UI.toast("이미 지워진 학생이에요", "warn");
    }
    const name = map[arg];
    delete map[arg];
    rmSnapScroll();
    store.saveRoster(map);
    m.confirm = null;
    m.reveal = null;
    S.app.refresh();
    UI.toast(`${name} (${arg}) 님을 명렬표에서 지웠어요`);
  };

  A["roster-grade"] = (arg) => {
    const m = rmState();
    m.grade = arg || "all";
    m.limit = S.rosterManage.page;
    rmSnapScroll();
    S.app.refresh();
  };

  A["roster-search-clear"] = () => {
    const m = rmState();
    m.q = "";
    m.grade = "all";
    m.limit = S.rosterManage.page;
    S.app.refresh({ focus: "rosterSearch" });
  };

  A["roster-more"] = () => {
    const m = rmState();
    m.limit = (m.limit || S.rosterManage.page) + S.rosterManage.more;
    rmSnapScroll();
    S.app.refresh();
  };

  /* 지금 저장된 명렬표를 아래 편집창(‘학번,이름’ CSV)으로 불러온다.
     고친 뒤 기존 ‘저장’(roster-save)을 누르면 통째로 교체된다. */
  A["roster-load-current"] = () => {
    const map = rmMap();
    const n = Object.keys(map).length;
    if (!n) return UI.toast("아직 저장된 명렬표가 없어요. 엑셀을 먼저 올려 주세요", "warn");
    S.ui.rosterPreview = Object.assign({}, map);
    S.ui.rosterCsv = S.sheet.toCsv(map);
    S.ui.rosterMeta = {
      fileName: "현재 명렬표", sheetName: "", kind: "current",
      stats: { accepted: n, mode: "current", examples: [] },
    };
    S.app.after(() => {
      const el = U.byId("rosterText");
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.focus({ preventScroll: true });
      const len = el.value.length;
      if (el.setSelectionRange) el.setSelectionRange(len, len);
    });
    S.app.refresh();
    UI.toast(`현재 명렬표 ${n}명을 편집창에 불러왔어요. 고친 뒤 ‘저장’을 눌러 주세요`);
  };

  /* ── 검색 팔레트 ─────────────────────────────────────── */
  function searchIndex() {
    const items = [];
    const pages = [
      ["학생 홈", "home", "home"], ["오늘의 급식", "meals", "sun"], ["시간표", "timetable", "grid"],
      ["학사일정", "calendar", "calendar"], ["우산 대여", "umbrella", "umbrella"], ["인권 Ask", "ask", "heart"],
      ["커뮤니티", "community", "chat"], ["내 벌점", "my-record", "file"], ["공지사항", "notices", "megaphone"],
      ["가정통신문 · 수상", "school-news", "school"], ["서울미술고등학교+ 안내", "guide", "info"],
    ];
    pages.forEach(([t, route, ic]) => items.push({ group: "바로가기", title: t, type: "페이지", href: "#/" + route, icon: ic }));
    if (store.isCouncilMember()) {
      const canAll = store.canViewAll();
      const myDept = store.dept(store.me()?.deptId);
      /* 선생님에게는 학생회 공간 입구(워크스페이스)를 찾기 목록에도 두지 않는다. */
      if (!store.isTeacher()) items.push({ group: "바로가기", title: "학생회 워크스페이스", type: "페이지", href: "#/council", icon: "layers" });
      items.push({ group: "바로가기", title: "메시지", type: "페이지", href: "#/messages/general", icon: "chat" });
      items.push({ group: "바로가기", title: "아카이브", type: "페이지", href: "#/archive", icon: "archive" });
      (canAll ? store.state.departments : [myDept].filter(Boolean)).forEach((d) => items.push({ group: "부서", title: d.name, type: "부서", href: "#/dept/" + d.id, icon: d.icon }));
      if (canAll) {
        store.state.planning.proposals.forEach((p) => items.push({ group: "기획서", title: p.title, type: "기획", href: "#/dept/planning/" + p.id, icon: "doc" }));
        store.approvedUsers().forEach((u) => items.push({ group: "구성원", title: u.name, type: u.position || store.roleLabel(u.role), href: "#/admin/members", icon: "user" }));
      }
      if (store.isExecOfficer()) {
        items.push({ group: "바로가기", title: "전 부서 제출물", type: "회장단 · 결재", href: "#/dept/exec/submissions", icon: "layers" });
        store.submissions().forEach((s) => items.push({
          group: "전 부서 제출물",
          title: s.title,
          type: `${s.kindLabel} · ${s.statusLabel}`,
          href: s.href || "#/dept/exec/submissions",
          icon: s.kind === "poster" ? "palette" : s.kind === "sports" ? "trophy" : s.kind === "order" ? "wallet" : "doc",
        }));
      }
      store.state.archive.slice(0, 12).forEach((d) => items.push({ group: "아카이브", title: d.title, type: "파일", href: "#/archive", icon: "folder" }));
    }
    store.state.studentNotices.forEach((n) => items.push({ group: "소식", title: n.title, type: n.type, href: "#/notices", icon: "megaphone" }));
    store.schoolFeed().forEach((n) => items.push({
      group: "가정통신문 · 수상",
      title: n.title,
      type: n.kind === "award" ? "수상" : "가정통신문",
      href: "#/school-news",
      icon: n.kind === "award" ? "trophy" : "doc",
    }));
    return items;
  }

  A["open-search"] = () => {
    const m = UI.modal({
      title: "",
      className: "cmdk",
      body: h`
        <div class="cmdk-input">
          ${icon("search")}
          <input id="cmdkInput" placeholder="화면, 부서, 기획서, 파일 검색" autocomplete="off" aria-label="검색">
          <kbd>ESC</kbd>
        </div>
        <div class="cmdk-list" id="cmdkList"></div>
        <div class="cmdk-foot"><span>화면 이름이나 부서를 적어 보세요</span><span>${icon("sparkle")} 서미고+ 검색</span></div>`,
      onMount(wrap) {
        const input = wrap.querySelector("#cmdkInput");
        const list = wrap.querySelector("#cmdkList");
        const all = searchIndex();
        let active = 0;
        let shown = all.slice(0, 8);

        function update() {
          const q = input.value.trim().toLowerCase();
          const filtered = q ? all.filter((x) => (x.title + " " + x.type).toLowerCase().includes(q)) : all;
          shown = filtered.slice(0, 30);
          active = 0;
          if (!shown.length) {
            list.innerHTML = `<div class="empty" style="padding:28px"><p>검색 결과가 없습니다.</p></div>`;
            return;
          }
          let lastGroup = "";
          list.innerHTML = shown.map((x, i) => {
            const group = x.group !== lastGroup ? `<div class="cmdk-group-label">${U.esc(x.group)}</div>` : "";
            lastGroup = x.group;
            return `${group}<button class="cmdk-item ${i === active ? "is-active" : ""}" data-action="cmdk-go" data-arg="${x.href}">
              ${icon(x.icon)}<span>${U.esc(x.title)}</span><span class="cmdk-type">${U.esc(x.type)}</span></button>`;
          }).join("");
        }

        input.addEventListener("input", update);
        input.addEventListener("keydown", (e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); updateActive(); }
          if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); updateActive(); }
          if (e.key === "Enter") {
            e.preventDefault();
            const item = shown[active];
            if (item) {
              m.close();
              S.router.go(item.href.replace(/^#\//, ""));
            }
          }
        });
        function updateActive() {
          const buttons = list.querySelectorAll(".cmdk-item");
          buttons.forEach((b, i) => b.classList.toggle("is-active", i === active));
          buttons[active]?.scrollIntoView({ block: "nearest" });
        }
        update();
        input.focus();
      },
    });
  };
  A["cmdk-go"] = (href) => {
    UI.closeModal();
    S.router.go(String(href).replace(/^#\//, ""));
  };

  /* ============================================================
     이벤트
     ============================================================ */
  function closestAction(el) {
    return el.closest?.("[data-action]");
  }

  document.addEventListener("click", (e) => {
    /* 드로어 안 메뉴를 누르면 드로어를 바로 닫는다.
       이미 그 화면이라 hash가 바뀌지 않는 경우에도 메뉴가 열린 채 남지 않게 다시 그린다. */
    const drawerLink = e.target.closest?.(".sidebar a[href]");
    if (drawerLink && S.ui.drawerOpen) {
      S.ui.drawerOpen = false;
      const href = drawerLink.getAttribute("href") || "";
      if (href.charAt(0) === "#" && location.hash === href) {
        e.preventDefault();
        S.app.refresh();
        return;
      }
    }
    const actionEl = closestAction(e.target);
    if (actionEl) {
      const name = actionEl.getAttribute("data-action");
      const arg = actionEl.getAttribute("data-arg") || "";
      if (name && A[name]) {
        e.preventDefault();
        A[name](arg, actionEl, e);
        return;
      }
    }
    const menuEl = e.target.closest("[data-menu-action]");
    if (menuEl) {
      const name = menuEl.getAttribute("data-menu-action");
      if (name && A[name]) {
        e.preventDefault();
        A[name](menuEl.getAttribute("data-arg") || "", menuEl, e);
        return;
      }
    }
    if (!e.target.closest(".menu")) UI.closeMenu();
    if (UI.isModalOpen() && e.target.classList.contains("modal-scrim")) {
      /* 모달 자체 처리 */
    }
  });

  document.addEventListener("submit", (e) => {
    const form = e.target.closest?.("[data-form]");
    if (!form) return;
    e.preventDefault();
    const kind = form.getAttribute("data-form");
    if (kind === "login") doLogin();
    if (kind === "signup") doSignup();
    if (kind === "morning") A["morning-add"]();
    if (kind === "lunch") A["lunch-register"]();
  });

  function setLookup(el, ok, text) {
    if (!el) return;
    el.textContent = text;
    el.classList.remove("ok", "err");
    el.classList.add(ok ? "ok" : "err");
  }

  const debouncedRefresh = U.debounce((focus) => S.app.refresh({ focus }), 260);
  const debouncedArchive = U.debounce(() => S.app.refresh({ focus: "archiveSearch" }), 300);
  const debouncedMember = U.debounce(() => S.app.refresh({ focus: "memberSearch" }), 300);
  const debouncedCommunity = U.debounce(() => S.app.refresh({ focus: "cmSearch" }), 280);
  const debouncedRoster = U.debounce(() => S.app.refresh({ focus: "rosterSearch" }), 280);
  const debouncedFaq = U.debounce(() => S.app.refresh({ focus: "faqSearch" }), 280);
  const orderSave = U.debounce(() => { store.save(); paintSaveState("saved"); }, 500);

  /* ── 문서 자동 저장 ─────────────────────────────────────
     기획안·체육대회 보고서는 “저장” 버튼 없이 입력이 멈추면 1.2초 뒤 저장한다.
     예산안은 행이 바뀌는 즉시 상태에 들어가고 orderSave(0.5초)가 Firestore로 보낸다.
     화면을 다시 그리지 않아 커서·포커스가 유지되고, 바에 “자동 저장됨”으로 상태를 보여 준다. */
  function docKindNow() {
    const r = S.router.parse();
    if (r.name === "dept" && r.param === "planning" && /^pl/.test(r.tab || "")) return { kind: "proposal", id: r.tab };
    if (r.name === "dept" && r.param === "sports" && (r.tab === "report" || /^sr/.test(r.tab || ""))) {
      const reps = store.sportsReports ? store.sportsReports() : [];
      const id = /^sr/.test(r.tab || "") ? r.tab : (S.ui.sportsReportId || (reps[0] && reps[0].id));
      return id ? { kind: "sports", id } : null;
    }
    if (r.name === "dept" && r.param === "budget" && (r.tab === "workspace" || /^or/.test(r.tab || ""))) {
      const reps = store.orderReports ? store.orderReports() : [];
      const id = /^or/.test(r.tab || "") ? r.tab : (S.ui.orderReportId || (reps[0] && reps[0].id));
      return id ? { kind: "order", id } : null;
    }
    return null;
  }
  function paintSaveState(state) {
    const saving = state === "saving";
    U.qsa(".doc-save-state").forEach((el) => {
      el.classList.toggle("is-saving", saving);
      el.innerHTML = `<span class="dot"></span>${saving ? "저장 중…" : "자동 저장됨"}`;
    });
  }
  function saveDocNow() {
    const t = docKindNow();
    if (!t) return false;
    if (t.kind === "proposal") {
      if (!U.byId("pfTitle")) return false;
      const form = readProposalForm();
      if (!form.title) return false;
      store.saveProposal(t.id, form);
    } else if (t.kind === "sports") {
      if (!U.byId("srTitle")) return false;
      store.saveSportsReport(t.id, readReportForm());
    } else {
      store.save();
    }
    paintSaveState("saved");
    return true;
  }
  const autoSaveDoc = U.debounce(() => saveDocNow(), 1200);
  function touchDocSave() {
    paintSaveState("saving");
    autoSaveDoc();
  }

  /* 학번을 넣는 칸 옆에 학년·반을 바로 보여 준다.
     학번 5자리 = 학년(1) + 반(2) + 번호(2) 라는 규칙을 화면에서 바로 확인시켜 주고,
     규칙에 맞지 않는 학번은 그 자리에서 알려 준다(승인 화면까지 가지 않게). */
  function paintIdHint(el) {
    const target = {
      suId: { id: "suIdHint", empty: "학번 5자리를 넣으면 학년·반이 자동으로 정해져요 (예: 20328 → 2학년 3반 28번)" },
      meStudentId: { id: "meClassLabel", empty: "학번을 넣으면 학년·반이 자동으로 표시됩니다" },
      rosterAddId: { id: "rosterAddHint", empty: "전학생·빠진 학생을 엑셀 없이 한 명씩 넣습니다. 학번 5자리와 이름을 적고 추가를 누르세요." },
    }[el.id];
    if (!target) return;
    const id = String(el.value || "").replace(/\D/g, "").slice(0, 5);
    if (el.value !== id) el.value = id;
    const hint = U.byId(target.id);
    if (!hint) return;
    hint.classList.remove("ok", "err");
    const parsed = U.parseStudentId(id);
    if (!id) hint.textContent = target.empty;
    else if (parsed) { hint.textContent = `${parsed.full} · 학번으로 확인됨`; hint.classList.add("ok"); }
    else { hint.textContent = "학번 5자리를 확인해 주세요 — 학년 1~3 · 반 01~05 · 번호 01~99로 읽혀야 해요"; hint.classList.add("err"); }
  }

  document.addEventListener("input", (e) => {
    const el = e.target;
    /* 학번 칸 — 학년·반 안내를 바로 갱신하고, 가입 신청 초안도 함께 저장한다. */
    if (["suId", "meStudentId", "rosterAddId"].includes(el.id)) {
      paintIdHint(el);
      if (el.id === "suId") captureSignupDraft();
      return;
    }
    if (el.id === "suPw" || el.id === "suPw2") {
      const pw = U.byId("suPw")?.value || "";
      const pw2 = U.byId("suPw2")?.value || "";
      const hint = U.byId("suPwMatch");
      if (hint) {
        if (!pw2) { hint.textContent = ""; hint.className = "helper"; }
        else if (pw === pw2) { hint.textContent = "비밀번호가 일치합니다."; hint.className = "helper ok"; }
        else { hint.textContent = "비밀번호가 일치하지 않습니다."; hint.className = "helper err"; }
      }
      return;
    }
    const lookup = el.getAttribute?.("data-lookup");
    if (lookup) {
      const id = el.value.replace(/\D/g, "").slice(0, 5);
      if (el.value !== id) el.value = id;
      const name = store.nameOf(id);
      if (lookup === "sd") {
        if (id.length === 5) {
          if (name) {
            S.ui.sdLookup = { studentId: id, name };
            setLookup(U.byId("sdLookup"), true, `${name} · 확인됨`);
          } else {
            S.ui.sdLookup = null;
            setLookup(U.byId("sdLookup"), false, "명렬표에 없는 학번이에요");
          }
        } else {
          S.ui.sdLookup = null;
          U.byId("sdLookup").textContent = "학번을 입력하면 이름을 확인합니다.";
          U.byId("sdLookup").classList.remove("ok", "err");
        }
      }
      if (lookup === "mn" || lookup === "lu") {
        const nameInput = U.byId(lookup === "mn" ? "mnName" : "luName");
        const hint = U.byId(lookup === "mn" ? "mnLookup" : "luLookup");
        if (id.length === 5) {
          if (name) {
            if (nameInput) {
              nameInput.value = name;
              nameInput.dataset.auto = name;   /* 자동으로 채운 이름 — 학번을 지우면 함께 지운다 */
            }
            setLookup(hint, true, `${name} · 확인됨`);
          } else {
            setLookup(hint, false, "명렬표에 없는 학번이에요");
          }
        } else {
          /* 학번을 지웠으면 자동으로 채워 둔 이름도 지운다(이름만 남아 잘못 기록되는 문제) */
          if (nameInput && nameInput.dataset.auto && nameInput.value === nameInput.dataset.auto) {
            nameInput.value = "";
          }
          if (nameInput) delete nameInput.dataset.auto;
          if (hint) {
            hint.textContent = "학번을 입력하면 명렬표에서 이름을 확인합니다.";
            hint.classList.remove("ok", "err");
          }
        }
      }
      if (lookup === "umb") {
        const ok = id.length === 5 && !!name;
        S.ui.umbLookup = ok ? { studentId: id, name } : null;
        const res = U.byId("umbLookup");
        if (res) {
          if (!id) { res.textContent = "학번을 입력하면 명렬표에서 이름을 확인합니다."; res.classList.remove("ok", "err"); }
          else if (ok) setLookup(res, true, `${name} · 확인됨`);
          else if (!store.me()) setLookup(res, false, "로그인하면 학번을 확인할 수 있어요");
          else setLookup(res, false, "명렬표에 없는 학번이에요");
        }
        const btn = document.querySelector('[data-action="umb-rent"]');
        if (btn) btn.disabled = !ok || !!store.umbrellaOf(id);
      }
      if (lookup === "umbReturn") {
        const ok = id.length === 5 && !!name;
        S.ui.umbReturnLookup = ok ? { studentId: id, name } : null;
        const res = U.byId("umbReturnLookup");
        if (res) {
          if (!id) { res.textContent = "대여 기록이 있는 학번만 반납할 수 있어요."; res.classList.remove("ok", "err"); }
          else if (ok) setLookup(res, true, `${name} · 확인됨`);
          else if (!store.me()) setLookup(res, false, "로그인하면 반납할 수 있어요");
          else setLookup(res, false, "명렬표에 없는 학번이에요");
        }
        const btn = document.querySelector('[data-action="umb-return"]');
        if (btn) btn.disabled = !ok;
      }
      if (lookup === "signup" && id.length === 5) {
        if (name) {
          const input = U.byId("suName");
          if (input && !input.value) input.value = name;
          setLookup(U.byId("suLookup"), true, `${name} · 명렬표에서 확인했어요`);
        } else {
          setLookup(U.byId("suLookup"), false, "명렬표에 없는 학번이에요");
        }
      }
      if (lookup === "roster" && id.length === 5) {
        const parsed = U.parseStudentId(id);
        const cls = parsed ? parsed.label : "";
        setLookup(U.byId("rosterLookup"), !!name,
          name ? `${name}${cls ? " · " + cls : ""} · 확인됨` : `명렬표에 없는 학번이에요${cls ? " (" + cls + ")" : ""}`);
      }
      if (lookup === "studentProfile" && id.length === 5 && name) {
        setLookup(U.byId("spLookup"), true, `${name} · 확인됨`);
      }
    }

    if (el.id === "askText") {
      const counter = U.byId("askCount");
      if (counter) counter.textContent = el.value.length;
    }

    if (["suName", "suId", "suEmail", "suTeacherDept", "suDept"].includes(el.id)) {
      captureSignupDraft();
    }
    if (el.id === "cmBody") {
      const c = U.byId("cmCount");
      if (c) c.textContent = el.value.length;
    }
    if (el.getAttribute?.("data-filter") === "archive") {
      S.ui.archiveFilters.q = el.value;
      debouncedArchive();
    }
    if (el.getAttribute?.("data-filter") === "member") {
      S.ui.memberFilter.q = el.value;
      debouncedMember();
    }
    if (el.getAttribute?.("data-filter") === "community") {
      S.ui.communityQuery = el.value;
      debouncedCommunity();
    }
    if (el.getAttribute?.("data-filter") === "roster-manage") {
      const m = rmState();
      m.q = el.value;
      m.limit = S.rosterManage.page;
      debouncedRoster();
    }
    /* 명렬표 — 입력 중인 값은 상태에도 적어 두어, 화면이 다시 그려져도 사라지지 않게 한다. */
    if (el.id === "rosterText") S.ui.rosterCsv = el.value;
    if (el.id === "rosterAddId") rmState().addId = rmId(el.value);
    if (el.id === "rosterAddName") rmState().addName = el.value;
    if (el.id === "rosterEditId" && rmState().edit) rmState().edit.id = rmId(el.value);
    if (el.id === "rosterEditName" && rmState().edit) rmState().edit.name = el.value;
    if (el.getAttribute?.("data-filter") === "faq") {
      S.ui.faqQuery = el.value;
      debouncedFaq();
    }
    /* 체육부 진행 보고서 — 적는 대로 오른쪽 보고서에 바로 반영 */
    const srKey = el.getAttribute?.("data-sr");
    if (srKey) {
      const out = document.querySelector(`[data-sr-out="${srKey}"]`);
      if (out) out.textContent = el.value;
    }
    /* 진행 순서·종목별 운영 계획 — 표의 그 칸만 바로 바뀐다(화면을 다시 그리지 않음) */
    const sroKey = el.getAttribute?.("data-sro");
    if (sroKey) {
      const cell = document.querySelector(`[data-sro-out="${sroKey}"]`);
      if (cell) cell.textContent = el.value || (sroKey.endsWith("|time") ? "—" : "");
    }
    const sreKey = el.getAttribute?.("data-sre");
    if (sreKey) {
      const cell = document.querySelector(`[data-sre-out="${sreKey}"]`);
      if (cell) cell.textContent = el.value;
    }
    /* 보고서 일시 — 시작·끝을 고치면 문서의 “일시”가 바로 바뀐다 */
    if (el.id === "srDate" || el.id === "srEnd") {
      const kd2 = (v) => {
        if (!v) return "";
        const [y, m, d] = String(v).split("-");
        return `${y}년 ${m}월 ${d}일`;
      };
      const a = U.byId("srDate")?.value || "";
      const b = U.byId("srEnd")?.value || a;
      const out = document.querySelector('[data-sr-out="period"]');
      if (out) out.textContent = b && b !== a ? `${kd2(a)} ~ ${kd2(b)}` : kd2(a);
    }
    const pf = el.getAttribute?.("data-pf");
    if (pf) {
      const kd = (v) => {
        if (!v) return "";
        const [y, m, d] = String(v).split("-");
        return `${y}년 ${m}월 ${d}일`;
      };
      const out = (key, text) => {
        U.qsa(`[data-pf-out="${key}"]`).forEach((node) => { node.textContent = text; });
      };
      if (pf === "start" || pf === "end") {
        const a = U.byId("pfStart")?.value || "";
        const b = U.byId("pfEnd")?.value || a;
        out("period", `${kd(a)}부터 ~ ${kd(b)}까지`);
      } else if (pf === "written") {
        out("written", kd(el.value));
      } else {
        out(pf, el.value);
      }
    }

    /* 물품 주문 보고서 — 입력하는 즉시 오른쪽 서식·총액에 반영한다(화면을 다시 그리지 않음) */
    const orKey = el.getAttribute?.("data-or");
    if (orKey) {
      const rep = store.orderReport(S.ui.orderReportId);
      if (!rep) return;
      const [rowId, field] = orKey === "event" ? [null, null] : orKey.split("|");
      if (!rowId) {
        store.renameOrderReport(rep.id, el.value, { save: false });
        const evSpan = document.querySelector('[data-orout="event"]');
        if (evSpan) {
          evSpan.textContent = String(el.value || "").replace(/\s*물품\s*주문\s*보고서\s*$/, "").trim();
        }
      } else {
        const digits = (v) => String(v == null ? "" : v).replace(/[^\d]/g, "");
        const patch = {};
        if (field === "total") {
          patch.total = digits(el.value) === "" ? null : Number(digits(el.value));
        } else if (["qty", "unit", "ship"].includes(field)) {
          patch[field] = digits(el.value) === "" ? 0 : Number(digits(el.value));
        } else {
          patch[field] = el.value;
        }
        const row = store.updateOrderRow(rep.id, rowId, patch, { save: false });
        if (row) {
          const setText = (key, text) => {
            U.qsa(`[data-orout="${rowId}|${key}"]`).forEach((node) => {
              node.textContent = text;
            });
          };
          setText("name", row.name);
          setText("option", row.option);
          setText("site", row.site);
          setText("qty", U.won(row.qty));
          setText("unit", U.won(row.unit));
          setText("ship", U.won(row.ship));
          setText("total", U.won(store.orderRowTotal(row)));
          setText("sum", `${U.won(store.orderRowTotal(row))}원`);
          if (["qty", "unit", "ship"].includes(field)) {
            const totalInput = U.byId(`orTotal-${rowId}`);
            if (totalInput && row.total == null) totalInput.value = String(store.orderRowTotal(row));
          }
          if (field === "url") {
            const linkBox = document.querySelector(`[data-orlink="${rowId}"]`);
            if (linkBox) linkBox.innerHTML = String(S.orderLinkCell(row));
          }
          const flag = document.querySelector(`[data-orflag="${rowId}"]`);
          if (flag) {
            const manual = row.total != null;
            flag.textContent = manual ? "직접 입력" : "자동";
            flag.classList.toggle("is-manual", manual);
          }
          const rst = document.querySelector(`[data-orreset="${rowId}"]`);
          if (rst) rst.classList.toggle("is-off", row.total == null);
          const sumEl = document.querySelector('[data-orout="sum"]');
          if (sumEl) sumEl.textContent = U.won(store.orderReportTotal(rep));
        }
      }
      paintSaveState("saving");
      orderSave();
    }

    /* 기획안 · 체육대회 보고서 — 입력이 멈추면 1.2초 뒤 자동 저장 */
    if (
      el.hasAttribute?.("data-pf") || el.hasAttribute?.("data-sr") ||
      el.hasAttribute?.("data-sro") || el.hasAttribute?.("data-sre") ||
      el.id === "srDate" || el.id === "srEnd"
    ) {
      touchDocSave();
    }
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.name === "chatPick") {
      el.closest(".dp-row")?.classList.toggle("is-on", el.checked);
      const picked = U.qsa('input[name="chatPick"]:checked');
      if (S.ui.chatNew) S.ui.chatNew.picks = picked.map((b) => b.value);
      const cnt = U.byId("chatPickCount");
      if (cnt) cnt.textContent = `${picked.length}명 선택`;
      return;
    }
    if (el.id === "orProposal") {
      store.linkOrderProposal(S.ui.orderReportId, el.value || null);
      UI.toast(el.value ? "기획안을 연결했어요" : "기획안 연결을 해제했어요");
      S.app.refresh();
      return;
    }
    if (el.id === "psFile") {
      const file = el.files?.[0];
      if (!file) return;
      UI.toast("포스터 이미지를 준비하는 중이에요…");
      U.compressImage(file, { max: 1200, quality: 0.78 })
        .then((v) => {
          S.ui.posterDraft = v;
          S.app.refresh();
          UI.toast(`이미지를 ${U.bytesLabel(v.bytes)}로 준비했어요`);
        })
        .catch((err) => UI.toast(err.message, "warn"));
      return;
    }
    /* 우산 대여 — 번호 선택·책임 확인 체크는 화면을 다시 그리지 않고 버튼만 켠다. */
    if (el.id === "umbPick") { S.ui.umbPick = el.value; return; }
    if (el.id === "umbAck") {
      S.ui.umbAck = !!el.checked;
      const btn = document.querySelector('[data-action="umb-rent"]');
      if (btn) btn.disabled = !el.checked;
      return;
    }
    /* 우산 반납 사진 — 올리면 100KB 안팎으로 줄여 보관한다(선도부 확인 뒤 삭제). */
    if (el.id === "umbReturnCam" || el.id === "umbReturnFile") {
      const file = el.files?.[0];
      if (!file) return;
      UI.toast("반납 사진을 준비하는 중이에요…");
      U.compressImage(file, { max: 900, quality: 0.55 })
        .then((v) => (v.bytes > 120 * 1024
          ? U.shrinkDataUrl(v.dataUrl, { max: 900, targetBytes: 100 * 1024 }).then((small) => ({ ...v, ...small }))
          : v))
        .then((v) => {
          S.ui.umbReturnPhoto = v;
          S.app.refresh();
          UI.toast(`반납 사진을 ${U.bytesLabel(v.bytes)}로 준비했어요`);
        })
        .catch((err) => UI.toast(err.message || "사진을 준비하지 못했어요", "warn"));
      return;
    }
    if (el.name === "mnReason") {
      S.ui.morningReason = el.value;
      const box = U.byId("mnCustomFields");
      if (box) box.classList.toggle("hidden", el.value !== "기타");
      document.querySelectorAll(".reason-opt").forEach((opt) => opt.classList.toggle("is-on", opt.contains(el)));
      return;
    }
    if (el.id === "cmAnon") S.ui.commentAnon = el.checked;
    if (el.id === "memberDept") {
      const f = S.ui.memberFilter;
      if (el.value === "council") return;
      f.dept = el.value;
      f.role = "all";
      S.app.refresh({ focus: "memberSearch" });
    }
    if (el.id === "memberRole") {
      const f = S.ui.memberFilter;
      f.role = el.value;
      if (["student", "teacher"].includes(el.value)) f.dept = "all";
      S.app.refresh({ focus: "memberSearch" });
    }
    if (el.id === "subKind") { (S.ui.submissionFilter = S.ui.submissionFilter || {}).kind = el.value; S.app.refresh(); }
    if (el.id === "subStatus") { (S.ui.submissionFilter = S.ui.submissionFilter || {}).status = el.value; S.app.refresh(); }
    if (el.id === "signupPhoto" || el.id === "signupPhotoCam" || el.id === "signupPhotoFile") {
      const file = el.files?.[0];
      if (!file) return;
      captureSignupDraft();
      UI.toast("사진을 준비하는 중이에요…");
      U.compressImage(file, { max: 1000, quality: 0.62 })
        .then((v) => {
          if (v.bytes > 350 * 1024) {
            return U.shrinkDataUrl(v.dataUrl, { max: 900, targetBytes: 340 * 1024 }).then((small) => ({ ...v, ...small }));
          }
          return v;
        })
        .then((v) => {
          S.ui.signupVerification = v;
          S.app.refresh();
          UI.toast(`학생증 사진을 ${U.bytesLabel(v.bytes)}로 준비했어요`);
        })
        .catch((err) => UI.toast(err.message, "warn"));
      el.value = "";
      return;
    }
    if (el.id === "reapplyPhotoCam" || el.id === "reapplyPhotoFile") {
      const file = el.files?.[0];
      if (!file) return;
      const nameInput = U.byId("reapplyName");
      const noteInput = U.byId("reapplyNote");
      const deptInput = U.byId("reapplyDept");
      /* 모달을 다시 그리기 전에 지금 적은 값을 기억해 둔다. */
      S.ui.reapplyFill = {
        name: nameInput ? nameInput.value : undefined,
        note: noteInput ? noteInput.value : undefined,
        dept: deptInput ? deptInput.value : undefined,
      };
      UI.toast("사진을 준비하는 중이에요…");
      U.compressImage(file, { max: 1000, quality: 0.62 })
        .then((v) => {
          if (v.bytes > 350 * 1024) {
            return U.shrinkDataUrl(v.dataUrl, { max: 900, targetBytes: 340 * 1024 }).then((small) => ({ ...v, ...small }));
          }
          return v;
        })
        .then((v) => {
          S.ui.reapplyPhoto = v;
          UI.closeAll();
          S.views.reapplyModal();
          UI.toast(`학생증 사진을 ${U.bytesLabel(v.bytes)}로 준비했어요`);
        })
        .catch((err) => UI.toast(err.message, "warn"));
      el.value = "";
      return;
    }
    if (el.id === "suDept") {
      captureSignupDraft();
    }
    if (el.id === "suPw" || el.id === "suPw2") {
      const pw = U.byId("suPw")?.value || "";
      const pw2 = U.byId("suPw2")?.value || "";
      const hint = U.byId("suPwMatch");
      if (hint) {
        if (!pw2) { hint.textContent = ""; hint.className = "helper"; }
        else if (pw === pw2) { hint.textContent = "비밀번호가 일치합니다."; hint.className = "helper ok"; }
        else { hint.textContent = "비밀번호가 일치하지 않습니다."; hint.className = "helper err"; }
      }
      captureSignupDraft();
    }
    if (el.id === "rosterFile") {
      const file = el.files?.[0];
      el.value = ""; /* 같은 파일을 다시 골라도 읽도록 */
      if (file) handleRosterFile(file);
      return;
    }
  });

  /* 명렬표 — 파일을 끌어다 놓아도 바로 읽는다 */
  ["dragenter", "dragover"].forEach((type) => {
    document.addEventListener(type, (e) => {
      const zone = e.target.closest?.("[data-roster-drop]");
      if (!zone || !e.dataTransfer) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      zone.classList.add("is-drag");
    });
  });
  document.addEventListener("dragleave", (e) => {
    const zone = e.target.closest?.("[data-roster-drop]");
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove("is-drag");
  });
  document.addEventListener("drop", (e) => {
    const zone = e.target.closest?.("[data-roster-drop]");
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove("is-drag");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleRosterFile(file);
    else UI.toast("파일을 찾지 못했어요. 다시 시도해 주세요", "warn");
  });

  /* 홈 배너 — 손가락이 닿아 있는 동안은 자동 넘김을 멈춘다 */
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest?.(".hero-news")) return;
    S.ui.heroPaused = true;
    clearTimeout(S.ui.heroResume);
  });
  document.addEventListener("pointerup", () => {
    if (!S.ui.heroPaused) return;
    clearTimeout(S.ui.heroResume);
    S.ui.heroResume = setTimeout(() => {
      S.ui.heroPaused = false;
    }, 4000);
  });
  document.addEventListener("pointercancel", () => {
    S.ui.heroPaused = false;
  });

  /* 학생이 FAQ를 펼치면 조회 수를 하나 올린다(화면은 그대로 둔다). */
  document.addEventListener("toggle", (e) => {
    const el = e.target;
    if (!el || !el.classList || !el.classList.contains("faq") || !el.open) return;
    const id = el.getAttribute("data-faq-id");
    if (id) store.faqView(id);
  }, true);

  document.addEventListener("keydown", (e) => {
    /* 명렬표 — 학번·이름을 적고 Enter로 바로 추가·저장 */
    if (e.key === "Enter") {
      const tid = e.target && e.target.id;
      if (tid === "rosterAddId" || tid === "rosterAddName") {
        e.preventDefault();
        A["roster-add"]();
        return;
      }
      if (tid === "rosterEditId" || tid === "rosterEditName") {
        e.preventDefault();
        const m = rmState();
        A["roster-edit-save"](m.edit ? m.edit.original : "");
        return;
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      A["open-search"]();
      return;
    }
    if (e.key === "Escape") {
      if (UI.closeModal()) return;
      if (UI.isMenuOpen()) { UI.closeMenu(); return; }
      if (S.ui.drawerOpen) { S.ui.drawerOpen = false; S.app.refresh(); }
      return;
    }
    if (e.target.id === "msgInput" && e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const route = S.router.parse();
      sendMessage(route.param || "general");
      return;
    }
    if (e.target.id === "cmdkInput") return;
  });

  function downloadText(filename, text) {
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }
  S.downloadText = downloadText;

  /* ── 명렬표 파일 읽기 — 엑셀은 ‘학번,이름’ CSV로 정리해 미리보기까지 ── */
  async function handleRosterFile(file) {
    const zone = U.qs("[data-roster-drop]");
    const setBusy = (on) => {
      if (!zone) return;
      zone.classList.toggle("is-busy", on);
      const sub = zone.querySelector(".s");
      if (!sub) return;
      if (on) sub.textContent = `“${file.name}” 읽는 중…`;
      else if (sub.dataset.default) sub.textContent = sub.dataset.default;
    };
    setBusy(true);
    /* 읽는 데 시간이 걸릴 때만 안내한다(빠르면 결과 토스트 하나만). */
    const slowNotice = setTimeout(() => UI.toast(`${file.name} · 엑셀을 읽는 중이에요…`), 700);
    try {
      const out = await S.sheet.readRosterFile(file);
      clearTimeout(slowNotice);
      const count = Object.keys(out.map).length;
      S.ui.rosterPreview = out.map;
      S.ui.rosterCsv = out.csv || S.sheet.toCsv(out.map);
      S.ui.rosterMeta = { fileName: out.fileName, sheetName: out.sheetName || "", kind: out.kind, stats: out.stats };
      S.app.refresh();
      const tail = S.sheet.statsLine(out.stats);
      UI.toast(`${tail ? tail + " · " : ""}‘학번,이름’ CSV로 정리했어요`, out.stats && out.stats.invalid ? "warn" : "ok");
    } catch (err) {
      clearTimeout(slowNotice);
      setBusy(false);
      UI.toast(err.message || "파일을 읽지 못했어요", "warn");
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        ok ? resolve() : reject(new Error("copy failed"));
      } catch (e) {
        reject(e);
      }
    });
  }

  /* ============================================================
     부트
     ============================================================ */
  S.router.onChange(() => render());

  /* 첫 화면은 index.html에 인라인으로 넣어 두었다 — 번들이 실행되기 전에도
     빈 화면 대신 브랜드 화면이 바로 보인다. (예전 splash()는 그 자리를 대신한다) */

  function boot() {
    if (!location.hash) {
      history.replaceState(null, "", "#/home");
    }
    /* Firebase·NEIS 응답을 기다리지 않고 지금 바로 그린다.
       이 기기에 기억해 둔 로그인 사용자(store.restoreMe)로는 곧바로 그 사용자의
       화면(학생회 모드 포함)이 뜨고, 응답이 오면 아래에서 한 번 더 맞춘다. */
    render();
    if (S.db) {
      S.db.start().then(() => {
        document.body.classList.remove("auth-mode");
        render();
        /* 이 기기 푸시 구독을 서버 기록과 맞춘다(이미 켜 둔 사람만 해당) */
        if (S.push) S.push.autosync();
        if (S.neis) {
          S.neis.boot();
          const pref = store.timetablePref();
          S.neis.syncTimetable(pref.grade, pref.cls, { silent: true });
        }
      });
    }
  }

  /* Firebase에서 데이터가 바뀌면 화면을 다시 그린다 */
  if (S.db) S.db.bind(store.state, () => { if (S.app && S.app.refresh) S.app.refresh(); });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
;