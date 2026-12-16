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
  /* k → Firestore의 실제 값을 한 번 이상 확인했는지(true).
     비어 있으면 아직 서버 값을 읽지 못한 항목이므로 flush 가 쓰지 않는다.
     (예전에는 읽기 전 초기 빈 값이 mirror 의 undefined 와 달라, 로딩 중 flush 가 돌면
      기존 서버 문서를 빈 값으로 덮어썼다 — v2_roster/main 덮어쓰기 사고의 원인) */
  let loadedKeys = {};
  /* 명시적인 사용자 저장(saveRoster)으로만 쓰기 허용 — flush 가 임의로 쓰지 않는 항목 */
  let explicitKeys = {};
  /* 마지막으로 데이터를 맞춘 계정(uid) — 계정이 바뀌면 위 기록을 모두 버린다 */
  let authUid = null;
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
    /* 1:1 메시지 — 학생회·선생님은 컬렉션 전체를, 일반 학생은 자기 대화(participants)만
       읽고 쓴다(byParticipant, 2026-12-16). 보안 규칙도 같은 기준이다. */
    { k: "messages", p: ["messages"], col: "v2_messages", kind: "msgs", need: "approved", byParticipant: true },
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

  /* ── “내용이 같은가”를 보는 표준 문자열 ─────────────────
     Firestore 는 목록을 문서 ID 순으로 돌려주므로, 우리가 저장한 순서(새 기획안이 맨 위 등)와
     달라도 같은 내용이다. 예전에는 이 순서 차이를 "데이터가 바뀌었다"로 보고 화면 전체를 다시
     그려서, 자동 저장이 나갈 때마다(내 쓰기가 그대로 되돌아온 에코 스냅샷) 쓰던 칸의 커서가
     튕기고 새로고침처럼 보였다. 그래서 비교는 이 표준 문자열로 한다.
       · 배열 안의 항목이 모두 id 를 가지면 id 순으로 맞춘 뒤 비교(순서는 상관없음)
       · 객체 키는 이름순으로 맞춘다 · undefined·NaN 은 null 로 본다(Firestore 가 저장하지 못하는 값) */
  function cstr(v) {
    const walk = (x) => {
      if (Array.isArray(x)) {
        const arr = x.map(walk);
        if (x.length && x.every((it) => it && typeof it === "object" && !Array.isArray(it) && it.id != null)) {
          arr.sort((a, b) => String(a.id).localeCompare(String(b.id)));
        }
        return arr;
      }
      if (x && typeof x === "object") {
        const out = {};
        Object.keys(x).sort().forEach((k) => {
          /* Firestore 는 undefined 를 저장하지 못해 그 키가 아예 없다(clean 과 같은 기준). */
          if (x[k] !== undefined) out[k] = walk(x[k]);
        });
        return out;
      }
      if (typeof x === "number" && !Number.isFinite(x)) return null;
      return x === undefined ? null : x;
    };
    return JSON.stringify(walk(v === undefined ? null : v));
  }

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
  /* 컬렉션 읽기 대상 — 일반 학생의 1:1 메시지는 자기 대화 것만 읽는다.
     (학생회 임원·선생님은 지금처럼 컬렉션 전체 · 보안 규칙도 같은 조건이다) */
  function readTarget(e) {
    const base = colRef(e);
    if (!e.byParticipant) return base;
    const v = viewer();
    if (isCouncil(v)) return base;
    if (!v.uid) return null;
    return FB.api.query(base, FB.api.where("participants", "array-contains", v.uid));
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
          mirror[e.k] = cstr(v);
          raws[e.k] = clone(v);
        } else {
          /* 서버에 문서가 없음을 확인했다. 지금 화면 상태(초기 기본값)를 기준선으로 두어,
             그 값에서 실제로 바뀐 경우에만 새 문서를 쓰게 한다. */
          mirror[e.k] = cstr(entryValue(e));
        }
        loadedKeys[e.k] = true;
        return;
      }
      const target = readTarget(e);
      if (!target) return;
      const snap = await FB.api.getDocs(target);
      const v = snapshotValue(e, snap.docs);
      applyEntryValue(e, v);
      mirror[e.k] = cstr(v);
      raws[e.k] = clone(v);
      loadedKeys[e.k] = true;
    } catch (err) {
      noteDenied(e, err);
    }
  }

  function subscribeEntry(e) {
    if (!canRead(e)) return;
    const target = readTarget(e);
    if (!target) return;
    const onNext = (snap) => {
      let v;
      if (e.kind === "doc" || e.kind === "profile") {
        if (!snap.exists()) {
          /* 서버에 없는 문서다. 읽기는 확인됐으니(loadedKeys) 아직 기준선이 없을 때만
             현재 화면 상태를 기준선으로 잡는다 — 빈 값으로 기존 문서를 덮어쓰지 않게. */
          if (!loadedKeys[e.k]) {
            loadedKeys[e.k] = true;
            if (mirror[e.k] === undefined) mirror[e.k] = cstr(entryValue(e));
          }
          return;
        }
        v = docValue(e, snap.data());
      } else {
        v = snapshotValue(e, snap.docs);
      }
      const json = cstr(v);
      /* 내용이 그대로면(내 저장이 되돌아온 에코 · 목록 순서만 다른 경우) 상태도 화면도 건드리지 않는다.
         여기서 applyEntryValue·refresh 를 하면 입력 중인 칸의 커서·스크롤이 끊긴다. */
      if (json === mirror[e.k]) { loadedKeys[e.k] = true; return; }
      applyEntryValue(e, v);
      mirror[e.k] = json;
      raws[e.k] = clone(v);
      loadedKeys[e.k] = true;
      scheduleRefresh();
    };
    const onErr = (err) => noteDenied(e, err);
    const unsub = (e.kind === "doc" || e.kind === "profile")
      ? FB.api.onSnapshot(e.kind === "profile" ? FB.api.doc(FB.fs, e.col, user.uid) : docRef(e), onNext, onErr)
      : FB.api.onSnapshot(target, onNext, onErr);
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
        /* Firestore의 실제 값을 아직 한 번도 확인하지 못한 항목은 쓰지 않는다.
           (읽기 전 초기 빈 값이 기존 서버 문서를 덮어쓰던 사고 방지) */
        if (!loadedKeys[e.k]) continue;
        /* 명렬표(v2_roster/main)는 명렬표 화면의 명시적 저장(saveRoster → requestWrite) 때만 쓴다.
           다른 화면의 평범한 저장이 빈 값·예전 값으로 덮어쓰지 않게 한다. */
        if (e.k === "roster" && !explicitKeys[e.k]) continue;
        const val = entryValue(e);
        if (val === undefined) continue;
        const json = cstr(val);
        if (json === mirror[e.k]) {
          if (explicitKeys[e.k]) delete explicitKeys[e.k];
          continue;
        }
        try {
          await pushEntry(e, val);
          if (explicitKeys[e.k]) delete explicitKeys[e.k];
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
      mirror[e.k] = cstr(data);
      return;
    }
    if (e.kind === "profile") {
      await FB.api.setDoc(FB.api.doc(FB.fs, e.col, user.uid), clean(val), { merge: false });
      mirror[e.k] = cstr(val);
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
        if (!before || cstr(before) !== cstr(item)) {
          ops.push((b) => b.set(FB.api.doc(FB.fs, e.col, id), clean(item), { merge: false }));
        }
      });
      Object.keys(prevMap).forEach((id) => {
        if (!nowMap[id]) ops.push((b) => b.delete(FB.api.doc(FB.fs, e.col, id)));
      });
      await commit(ops);
      mirror[e.k] = cstr(val);
      raws[e.k] = clone(val);
      return;
    }
    if (e.kind === "map") {
      const map = val && typeof val === "object" ? val : {};
      const prev = raws[e.k] && typeof raws[e.k] === "object" ? raws[e.k] : {};
      Object.keys(map).forEach((key) => {
        if (cstr(prev[key]) !== cstr(map[key])) {
          ops.push((b) => b.set(FB.api.doc(FB.fs, e.col, key), clean({ value: map[key] }), { merge: false }));
        }
      });
      Object.keys(prev).forEach((key) => {
        if (!(key in map)) ops.push((b) => b.delete(FB.api.doc(FB.fs, e.col, key)));
      });
      await commit(ops);
      mirror[e.k] = cstr(val);
      raws[e.k] = clone(val);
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
          if (!before || cstr(before) !== cstr(m)) {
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
      mirror[e.k] = cstr(val);
      raws[e.k] = clone(val);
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
    const uid = u ? u.uid : null;
    if (authUid !== uid) {
      /* 다른 계정으로 바뀌었거나 로그아웃했다 — 서버와 맞춘 기록을 모두 버린다.
         다시 읽기를 확인(loadedKeys)하기 전까지는 flush 가 아무것도 쓰지 않는다. */
      authUid = uid;
      mirror = {};
      raws = {};
      loadedKeys = {};
      explicitKeys = {};
    }
    if (!u) {
      appState.session = { userId: null };
      mirror = {};
      raws = {};
      loadedKeys = {};
      explicitKeys = {};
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
    mirror.users = cstr(appState.users);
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
    if (mirror.users !== undefined) mirror.users = cstr(appState.users);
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
      mirror.users = cstr(appState.users);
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
      mirror.users = cstr(appState.users);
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
    /* 사용자가 명시적으로 저장한 항목 표시(예: 명렬표 저장).
       flush 는 이 표시가 있는 항목만 해당 키를 쓴다. */
    requestWrite(key) {
      if (key) explicitKeys[key] = true;
      enqueueSave();
    },
    flushNow() { return flush(); },

    signIn, signUp, sendPasswordReset,
    savePushSub, removePushSub,
    reapplyMyApplication,
    async updateUserDoc(uid, patch) {
      if (!FB.fs || !user || !uid || !patch) return { ok: false, code: "no-auth" };
      try {
        const ref = FB.api.doc(FB.fs, "v2_users", uid);
        await FB.api.setDoc(ref, clean(patch), { merge: true });
        const row = (appState.users || []).find((x) => x.id === uid);
        if (row) Object.assign(row, patch);
        if (mirror.users !== undefined) mirror.users = cstr(appState.users);
        raws.users = clone(appState.users);
        return { ok: true };
      } catch (err) {
        return { ok: false, code: (err && err.code) || "write-failed", message: (err && err.message) || String(err) };
      }
    },
    signInWithFallback,
    resolveAuthEmail,
    saveLoginAliases,
    signOut() { return signOutNow(); },
    applyUser,
    emailForStudentId,
    isFounderAuth,

    onChange(cb) { if (typeof cb === "function") changeCbs.push(cb); },

    /* 두 값이 “같은 내용”인지 — 목록 순서·객체 키 순서는 무시하고 본다.
       (Firestore 에코로 화면을 다시 그릴지 판단하는 기준과 같은 함수. 진단·시험용) */
    sameValue(a, b) { return cstr(a) === cstr(b); },

    /* 로그인 상태 표시용 */
    account() {
      if (!user) return null;
      return { uid: user.uid, name: user.displayName || "", email: user.email || "", photo: user.photoURL || "" };
    },

    isCouncil() { return isCouncil(viewer()); },

    /* 다른 모듈(학교 투표)이 Firestore 를 직접 다룰 때 쓰는 최소 통로.
       초기화 전이거나 로그인 전에는 null — 부르는 쪽이 확인하고 쓴다.
       (일반 목록처럼 상태를 통째로 맞추지 않고, 본인 문서만 읽고 한 번만 쓰는
        자료는 이 통로로 직접 다룬다. 예: v2_votes · v2_vote_ballots) */
    bridge() {
      if (!FB.fs || !FB.api) return null;
      return { api: FB.api, fs: FB.fs, uid: user ? user.uid : null };
    },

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
