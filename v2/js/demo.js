/* ============================================================
   SGMS v2 — 체험(데모) 모드 · ?demo=1

   QR로 앱을 처음 보는 사람이 로그인 없이 3분 안에 전부 눌러 볼 수 있게 한다.
   · 주소에 ?demo=1 이 있을 때만 켜진다. 없으면 이 파일은 아무것도 하지 않는다.
   · 실제 Firebase(Firestore/Auth)를 **한 번도 부르지 않는다** — db.js 의 초기화
     (import firebase-*) 자체를 하지 않으므로 실제 명렬표·게시글·메시지에
     읽기/쓰기가 나갈 수 없다. 상태는 이 탭의 메모리에만 있고 새로고침하면 처음으로 돌아간다.
   · 화면에 보이는 사람·글·투표는 모두 가상의 시연용 자료다(김미고·박하람·이담당 선생님 등).
     실제 재학생 437명 명렬표는 쓰지 않고, 이 모드 전용 가상 명렬표(120명)만 쓴다.
   · 위쪽에 「체험 모드: 일반학생 / 학생회 / 선생님」 전환 바를 띄운다.

   붙이는 방법: build.py 의 JS_FILES 마지막(app.js 바로 앞), CSS_FILES 마지막(css/demo.css).
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  let on = false;
  try {
    on = new URLSearchParams(location.search).get("demo") === "1";
  } catch (e) {
    on = /[?&]demo=1(&|$)/.test(location.search);
  }
  if (!on) {
    if (!S.demo) S.demo = { enabled: false };
    return;
  }

  const U = S.util;
  const store = S.store;

  const D = {
    enabled: true,
    role: "student",
    switchTo: null,
  };
  S.demo = D;

  /* ── 날짜 도우미 ────────────────────────────────────────── */
  const DAY = 86400000;
  const pad = (n) => String(n).padStart(2, "0");
  function ymd(d) {
    const x = d instanceof Date ? d : new Date(d);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  }
  function addDays(d, n) {
    return new Date((d instanceof Date ? d : new Date(d)).getTime() + n * DAY);
  }
  function mondayOf(d) {
    const x = new Date((d || new Date()).getTime());
    x.setHours(0, 0, 0, 0);
    return new Date(x.getTime() - ((x.getDay() + 6) % 7) * DAY);
  }
  const nowMs = () => Date.now();
  const isoAt = (msAgo) => new Date(nowMs() - msAgo).toISOString();
  const TODAY = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();
  const MONDAY = mondayOf(TODAY);

  /* ============================================================
     1. 가상의 사람들
     ============================================================ */
  const PERSONAS = {
    student: { id: "d-20301", name: "김미고", studentId: "20301", role: "member", position: "", deptId: null },
    council: { id: "d-20302", name: "박하람", studentId: "20302", role: "president", position: "전교회장", deptId: "exec" },
    teacher: { id: "d-teacher", name: "이담당", studentId: "", role: "teacher", position: "선생님", deptId: null, schoolDept: "학생부" },
  };

  const COUNCIL_USERS = [
    { id: "d-20303", name: "서도윤", studentId: "20303", role: "vice", position: "전교부회장", deptId: "exec" },
    { id: "d-20304", name: "정유진", studentId: "20304", role: "member", position: "선도부장", deptId: "seondo" },
    { id: "d-20305", name: "최가온", studentId: "20305", role: "member", position: "선도부 차장", deptId: "seondo" },
    { id: "d-20306", name: "한도윤", studentId: "20306", role: "member", position: "인권부장", deptId: "rights" },
    { id: "d-20307", name: "오세린", studentId: "20307", role: "member", position: "홍보부장", deptId: "promo" },
    { id: "d-20308", name: "문채원", studentId: "20308", role: "member", position: "총무부장", deptId: "budget" },
    { id: "d-20309", name: "강민재", studentId: "20309", role: "member", position: "문예부장", deptId: "arts" },
    { id: "d-20310", name: "윤서진", studentId: "20310", role: "member", position: "기획부장", deptId: "planning" },
    { id: "d-20311", name: "임하늘", studentId: "20311", role: "member", position: "체육부장", deptId: "sports" },
  ];

  const PENDING_USERS = [
    { id: "d-p-1", name: "신하윤", studentId: "20312", role: "member", position: "", deptId: null,
      status: "pending", verified: false, signupRole: "student", requestedDept: "promo",
      appliedAt: isoAt(5 * 3600e3), note: "홍보부에서 일하고 싶어요." },
    { id: "d-p-2", name: "권도현", studentId: "20313", role: "member", position: "", deptId: null,
      status: "pending", verified: false, signupRole: "student", requestedDept: null,
      appliedAt: isoAt(26 * 3600e3), note: "" },
  ];

  function fullUser(p) {
    return Object.assign({
      status: "approved", verified: true, joinedAt: "2026-03-02",
      email: p.id + "@seoulart.local", authEmail: p.id + "@seoulart.local",
      signupRole: p.role === "teacher" ? "teacher" : "student",
      lastActive: isoAt(60e3),
    }, p);
  }

  /* 가상 명렬표 — 실제 학생 이름이 아니다. 학년·반·번호 형식만 실제와 같게 둔다. */
  const SURNAME = ["김", "박", "서", "정", "최", "한", "오", "문", "강", "윤", "임", "신", "권", "황", "구", "배", "송", "홍", "남", "조"];
  const GIVEN = ["미고", "하람", "도윤", "유진", "가온", "세린", "채원", "민재", "서진", "하늘", "도현", "시온", "예린", "지훈", "아름", "재하", "유나", "본우", "서우", "하윤",
    "다온", "은호", "지안", "태윤", "소율", "하준", "윤아", "건우", "나윤", "시우"];
  const PERSONA_NAMES = ["김미고", "박하람", "서도윤", "정유진", "최가온", "한도윤", "오세린", "문채원", "강민재", "윤서진", "임하늘", "신하윤", "권도현"];
  const ROSTER_NAMES = (function () {
    /* 이름이 겹치지 않게 조합을 하나씩만 쓴다. */
    const out = [];
    for (let g = 0; g < GIVEN.length; g += 1) {
      for (let s = 0; s < SURNAME.length; s += 1) {
        const name = SURNAME[s] + GIVEN[g];
        if (PERSONA_NAMES.includes(name)) continue;
        out.push(name);
      }
    }
    return out;
  })();
  function buildRoster() {
    const map = {};
    let k = 0;
    for (let g = 1; g <= 3; g += 1) {
      for (let c = 1; c <= 5; c += 1) {
        for (let n = 1; n <= 30; n += 1) {
          const id = String(g) + pad(c) + pad(n);
          map[id] = ROSTER_NAMES[k] || SURNAME[k % 20] + GIVEN[k % GIVEN.length];
          k += 1;
        }
      }
    }
    /* 체험 모드 인물은 자기 이름 그대로 */
    map["20301"] = "김미고";
    map["20302"] = "박하람";
    map["20303"] = "서도윤";
    map["20304"] = "정유진";
    map["20305"] = "최가온";
    map["20306"] = "한도윤";
    map["20307"] = "오세린";
    map["20308"] = "문채원";
    map["20309"] = "강민재";
    map["20310"] = "윤서진";
    map["20311"] = "임하늘";
    return map;
  }
  const ROSTER = buildRoster();

  /* ============================================================
     2. 가상 Firestore — 투표 모듈이 쓰는 최소 통로
        (모양은 votes.js 의 검증용 가짜 bridge 와 같다 — 메모리 배열에만 쓴다)
     ============================================================ */
  const fake = (function makeFake() {
    const db = { v2_votes: {}, v2_vote_ballots: {} };
    const listeners = [];
    const fs = { __demo: true };
    const api = {};
    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
    const colOf = (c) => (c && c.__t ? c.col : String(c));
    api.doc = (x, col, id) => ({ __t: "doc", col: colOf(col), id: String(id) });
    api.collection = (x, col) => ({ __t: "col", col: colOf(col) });
    api.where = (field, op, value) => ({ __t: "where", field, op, value });
    api.query = (col, ...clauses) => ({ __t: "query", col: colOf(col), clauses: clauses.filter((c) => c && c.__t === "where") });
    function rowsOf(col, clauses) {
      let rows = Object.keys(db[col] || {}).map((id) => ({ id, data: () => clone(db[col][id]) }));
      (clauses || []).forEach((w) => { rows = rows.filter((r) => (r.data() || {})[w.field] === w.value); });
      return rows;
    }
    function snapOf(t) {
      if (t.__t === "doc") {
        const v = (db[t.col] || {})[t.id];
        return { id: t.id, exists: () => v !== undefined, data: () => (v === undefined ? undefined : clone(v)), docs: [] };
      }
      const rows = rowsOf(t.col, t.clauses);
      return { docs: rows, empty: rows.length === 0, size: rows.length, forEach: (f) => rows.forEach(f) };
    }
    function emit() {
      listeners.slice().forEach((l) => { try { l.next(snapOf(l.target)); } catch (e) { /* 무시 */ } });
    }
    api.onSnapshot = (t, next) => {
      const l = { target: t, next };
      listeners.push(l);
      setTimeout(() => { try { next(snapOf(t)); } catch (e) { /* 무시 */ } }, 0);
      return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
    };
    api.getDocs = (t) => Promise.resolve(snapOf(t));
    api.getDoc = (ref) => Promise.resolve(snapOf(ref));
    api.setDoc = (ref, data) => { (db[ref.col] = db[ref.col] || {})[ref.id] = clone(data); emit(); return Promise.resolve(); };
    api.updateDoc = (ref, patch) => {
      const col = (db[ref.col] = db[ref.col] || {});
      col[ref.id] = Object.assign(col[ref.id] || {}, clone(patch));
      emit();
      return Promise.resolve();
    };
    api.deleteDoc = (ref) => { if (db[ref.col]) delete db[ref.col][ref.id]; emit(); return Promise.resolve(); };
    api.runTransaction = async (x, fn) => {
      const tx = {
        get: (ref) => Promise.resolve({ id: ref.id, exists: () => (db[ref.col] || {})[ref.id] !== undefined, data: () => clone((db[ref.col] || {})[ref.id] || null) }),
        set: (ref, d) => { (db[ref.col] = db[ref.col] || {})[ref.id] = clone(d); },
        update: (ref, p) => {
          const col = (db[ref.col] = db[ref.col] || {});
          col[ref.id] = Object.assign(col[ref.id] || {}, clone(p));
        },
        delete: (ref) => { if (db[ref.col]) delete db[ref.col][ref.id]; },
      };
      const out = await fn(tx);
      emit();
      return out;
    };
    api.serverTimestamp = () => new Date().toISOString();
    api.writeBatch = () => ({
      set: (ref, d) => { (db[ref.col] = db[ref.col] || {})[ref.id] = clone(d); },
      update: (ref, p) => {
        const col = (db[ref.col] = db[ref.col] || {});
        col[ref.id] = Object.assign(col[ref.id] || {}, clone(p));
      },
      commit: () => { emit(); return Promise.resolve(); },
    });
    return { api, fs, db, emit };
  })();

  /* ============================================================
     3. 실제 Firebase 차단 — db.js 대신 이 가짜 통로만 쓴다
     ============================================================ */
  const realDb = S.db || {};
  const demoBridge = () => ({ api: fake.api, fs: fake.fs, uid: store.me() ? store.me().id : null });

  S.db = {
    get SCHEMA() { return []; },
    get ready() { return Promise.resolve(true); },
    get readiness() { return Promise.resolve(true); },
    get started() { return true; },
    get settled() { return true; },
    get user() {
      const me = store.me();
      return me ? { uid: me.id, email: me.email || "", displayName: me.name, photoURL: "" } : null;
    },
    get authUser() { return this.user; },
    bind() { /* 상태는 store.state 하나뿐 — 맞출 서버가 없다 */ },
    start() { return Promise.resolve(true); },
    save() { /* 메모리에만 있다 */ },
    requestWrite() { /* 메모리에만 있다 */ },
    flushNow() { return Promise.resolve(); },
    onChange() {},
    reload() { return Promise.resolve(); },
    afterAuth() { return Promise.resolve(); },
    afterAuthNow() { return Promise.resolve(); },
    waitForUser() { return Promise.resolve(this.user); },
    account() { return this.user; },
    isCouncil() { return !!(store.isCouncilMember && store.isCouncilMember()); },
    bridge() { return demoBridge(); },
    errorMessage(err) { return (err && err.message) || "체험 모드에서는 저장되지 않아요."; },
    async signIn() { throw new Error("체험 모드에서는 로그인 없이 바로 쓸 수 있어요."); },
    async signUp() { throw new Error("체험 모드에서는 가입 신청을 받지 않아요."); },
    async sendPasswordReset() { throw new Error("체험 모드에서는 비밀번호를 바꿀 수 없어요."); },
    async signOut() { /* 체험 모드에는 로그아웃이 없다 */ },
    async savePushSub() { return { ok: false, code: "demo" }; },
    async removePushSub() { return { ok: false, code: "demo" }; },
    async applyUser() { return null; },
    async reapplyMyApplication() { return { ok: true }; },
    async updateUserDoc(uid, patch) {
      const row = (store.state.users || []).find((u) => u.id === uid);
      if (row && patch) Object.assign(row, patch);
      return { ok: true };
    },
    async saveLoginAliases() { return {}; },
    async resolveAuthEmail() { return null; },
    emailForStudentId: realDb.emailForStudentId || ((id) => id + "@seoulart.local"),
    isFounderAuth() { return false; },
    sameValue: realDb.sameValue || ((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  };

  /* localStorage 는 건드리지 않는다 — 이 기기로 실제 앱을 다시 열었을 때
     체험 모드의 가상 사용자가 남아 있으면 안 된다. */
  if (store && store.rememberMe) store.rememberMe = function () {};
  if (store) {
    store.save = function () {};
    store.logout = function () { D.switchTo("student"); };
  }

  /* 나이스(실제 학교 데이터)·푸시 서버로 나가는 요청도 끊는다 — 체험은 이 탭 안에서만. */
  if (S.neis) {
    S.neis.ready = true;
    S.neis.boot = async function () { this.ready = true; };
    S.neis.syncMeals = async function () { return null; };
    S.neis.syncSchedule = async function () { return null; };
    S.neis.syncTimetable = async function () { return null; };
    S.neis.ensureLunchMonth = function () { return null; };
    S.neis.hasLunch = function (date) {
      const d = new Date(String(date || "").slice(0, 10) + "T00:00:00");
      if (!Number.isFinite(d.getTime())) return null;
      const wd = d.getDay();
      return wd >= 1 && wd <= 5;
    };
  }
  if (S.push) {
    ["autosync", "enable", "sendTest", "sendUmbrellaReminders", "autoUmbrellaReminders", "resumeAfterAuth", "forgetDevice", "disable"]
      .forEach((k) => { if (typeof S.push[k] === "function") S.push[k] = async function () { return { ok: false, code: "demo" }; }; });
    Object.keys(S.push).forEach((k) => {
      if (/^notify/.test(k) && typeof S.push[k] === "function") S.push[k] = async function () { return { ok: true, sent: 0 }; };
    });
  }
  if (S.install) {
    if (S.install.maybeFirstVisit) S.install.maybeFirstVisit = function () {};
    if (S.install.openGuide) S.install.openGuide = function () {};
  }

  /* ============================================================
     4. 시간표 — 학급별 자료를 메모리에 만든다(나이스 대신)
     ============================================================ */
  const PERIOD_TIME = [["08:40", "09:30"], ["09:40", "10:30"], ["10:40", "11:30"], ["11:40", "12:30"], ["13:20", "14:10"], ["14:20", "15:10"], ["15:20", "16:10"]];
  const SUBJECTS = {
    1: [
      ["국어", "수학", "영어", "통합사회", "미술", "전공 탐색", "자율"],
      ["수학", "국어", "영어", "통합과학", "미술", "스포츠 생활1", "동아리"],
      ["국어", "수학", "영어", "한국사", "미술", "전공 탐색", "자율"],
      ["수학", "국어", "영어", "통합사회", "미술", "전공 탐색", "자율"],
      ["영어", "수학", "국어", "통합과학", "미술", "스포츠 생활1", "자율"],
    ],
    2: [
      ["미적분", "화법과 언어", "영어Ⅱ", "동시대 미술", "전공 캠프스튜디오 디자인", "", "자율"],
      ["여행지리", "화법과 언어", "영어Ⅱ", "동시대 미술", "기후변화와 환경생태", "스포츠 생활1", "동아리"],
      ["미적분", "여행지리", "영어Ⅱ", "컴퓨터그래픽 심화 실습", "기후변화와 환경생태", "", "자율"],
      ["전공 캠프스튜디오 디자인", "영어Ⅱ", "스포츠 생활1", "기후변화와 환경생태", "동시대 미술", "", "자율"],
      ["여행지리", "미적분", "동시대 미술", "컴퓨터그래픽 심화 실습", "스포츠 생활1", "", "자율"],
    ],
    3: [
      ["화법과 언어", "미적분", "영어Ⅱ", "미술사", "전공 심화 실습", "전공 심화 실습", "자율"],
      ["미적분", "영어Ⅱ", "화법과 언어", "미술사", "전공 심화 실습", "", "동아리"],
      ["영어Ⅱ", "미적분", "화법과 언어", "전공 심화 실습", "미술사", "", "자율"],
      ["화법과 언어", "영어Ⅱ", "미적분", "전공 심화 실습", "전공 심화 실습", "", "자율"],
      ["미적분", "화법과 언어", "영어Ⅱ", "미술사", "전공 심화 실습", "", "자율"],
    ],
  };
  function buildTimetable(grade, cls) {
    const table = SUBJECTS[grade] || SUBJECTS[2];
    const days = [0, 1, 2, 3, 4].map((i) => {
      const periods = table[i]
        .map((subject, k) => ({ subject, k }))
        .filter((x) => x.subject)
        .map((x) => ({
          period: x.k + 1,
          subject: x.subject,
          teacher: "",
          time: PERIOD_TIME[x.k % 7][0],
          end: PERIOD_TIME[x.k % 7][1],
        }));
      return { date: ymd(addDays(MONDAY, i)), periods };
    });
    return { className: `${grade}학년 ${cls}반`, weekStart: ymd(MONDAY), days };
  }
  let ttPick = { grade: 2, cls: 3 };
  function applyTimetable(grade, cls) {
    store.state.timetable = buildTimetable(grade, cls);
    store.state.ttSync = {
      className: `${grade}학년 ${cls}반`,
      weekStart: ymd(MONDAY),
      at: new Date().toISOString(),
      error: null,
    };
  }
  /* 학급 바꾸기 — 나이스 대신 메모리의 학급 자료로 바꾼다 */
  if (store) {
    store.timetablePref = function () {
      const mine = this.timetableMine();
      if (mine) return this.timetablePick() || mine;
      return { grade: ttPick.grade, cls: ttPick.cls };
    };
    store.timetablePick = function () {
      const mine = this.timetableMine();
      if (!mine) return null;
      if (ttPick.grade === mine.grade && ttPick.cls === mine.cls) return null;
      return { grade: ttPick.grade, cls: ttPick.cls };
    };
    store.setTimetablePref = function (grade, cls) {
      const g = Number(grade);
      const c = Number(cls);
      if (![1, 2, 3].includes(g) || ![1, 2, 3, 4, 5].includes(c)) return null;
      ttPick = { grade: g, cls: c };
      applyTimetable(g, c);
      return { grade: g, cls: c };
    };
    store.clearTimetablePick = function () {
      const mine = this.timetableMine();
      if (mine) ttPick = { grade: mine.grade, cls: mine.cls };
      applyTimetable(ttPick.grade, ttPick.cls);
    };
  }

  /* ============================================================
     5. 시연용 자료
     ============================================================ */
  const MEAL_MENU = [
    [["치킨마요덮밥", "미소된장국", "계란말이", "배추김치", "요구르트"], 845],
    [["쇠고기카레라이스", "콘수프", "감자튀김", "깍두기", "과일주스"], 812],
    [["돈육불고기", "잡채", "된장찌개", "총각김치", "귤"], 790],
    [["짜장면", "군만두", "단무지", "양배추샐러드", "요구르트"], 860],
    [["닭갈비볶음밥", "팽이버섯국", "김말이튀김", "백김치", "바나나"], 830],
  ];
  function mealFor(dateYmd) {
    const d = new Date(dateYmd + "T00:00:00");
    const wd = d.getDay();
    if (wd < 1 || wd > 5) return null;
    const [menu, kcal] = MEAL_MENU[wd - 1];
    return { date: dateYmd, lunch: menu.slice(), lunchKcal: kcal, allergens: { lunch: ["5.대두", "6.밀", "10.돼지고기"] } };
  }
  function weekMeals(offsetWeeks) {
    const mon = addDays(MONDAY, (offsetWeeks || 0) * 7);
    return [0, 1, 2, 3, 4].map((i) => mealFor(ymd(addDays(mon, i)))).filter(Boolean);
  }
  if (S.neis) {
    S.neis.meals = async function (from) {
      const d = from ? new Date(String(from).slice(0, 10) + "T00:00:00") : MONDAY;
      return weekMeals(Math.round((mondayOf(d) - MONDAY) / (7 * DAY)));
    };
  }

  const NOTICES = [
    { id: "n-1", title: "2학기 기말고사 시간표·시험 범위 안내", category: "공지", pinned: true, deptId: "exec",
      authorId: "d-20302", at: isoAt(3 * 3600e3),
      body: "12월 23일(수)부터 25일(금)까지 사흘간 기말고사를 봅니다.\n\n· 1일차: 미적분 · 화법과 언어\n· 2일차: 영어Ⅱ · 동시대 미술\n· 3일차: 전공 캠프스튜디오 디자인\n\n반별 시험실 배치는 학사일정 화면에서 확인할 수 있어요." },
    { id: "n-2", title: "겨울 축제 '서미전' 작품 접수", category: "행사", pinned: true, deptId: "arts",
      authorId: "d-20309", at: isoAt(27 * 3600e3),
      body: "올해 서미전은 'NEGATIVE TO POSITIVE'를 주제로 12월 30일 본관 1층 갤러리에서 열립니다.\n작품 접수는 12월 19일(토) 18:00까지 문예부에 제출해 주세요. 설치 작품은 반입 시간을 따로 안내합니다." },
    { id: "n-3", title: "12월 급식 만족도 설문", category: "공지", pinned: false, deptId: "rights",
      authorId: "d-20306", at: isoAt(50 * 3600e3),
      body: "인권부에서 12월 급식 만족도 설문을 받고 있어요. 학교 투표 화면에서 참여할 수 있습니다." },
  ];

  const SCHOOL_SCHEDULE = [
    { id: "s-1", start: ymd(addDays(TODAY, 5)), end: ymd(addDays(TODAY, 7)), title: "2학기 기말고사", category: "시험" },
    { id: "s-2", start: ymd(addDays(TODAY, 1)), end: ymd(addDays(TODAY, 1)), title: "서미전 작품 접수 마감", category: "행사" },
    { id: "s-3", start: ymd(addDays(TODAY, 12)), end: ymd(addDays(TODAY, 12)), title: "겨울 축제 '서미전'", category: "행사" },
    { id: "s-4", start: ymd(addDays(TODAY, 21)), end: ymd(addDays(TODAY, 21)), title: "종업식", category: "학사" },
    { id: "s-5", start: ymd(addDays(TODAY, 22)), end: ymd(addDays(TODAY, 52)), title: "겨울방학", category: "학사" },
  ];

  const COUNCIL_EVENTS = [
    { id: "e-1", date: ymd(TODAY), title: "학생회 정기회의", time: "16:30", place: "본관 3층 회의실", owner: "회장단", type: "회의" },
    { id: "e-2", date: ymd(addDays(TODAY, 1)), title: "서미전 작품 접수 마감", time: "18:00", place: "본관 갤러리", owner: "문예부", type: "행사" },
    { id: "e-3", date: ymd(addDays(TODAY, 4)), title: "교복·사복 협의회 준비", time: "12:30", place: "학생회실", owner: "회장단", type: "회의" },
    { id: "e-4", date: ymd(addDays(TODAY, 12)), title: "겨울 축제 서미전 운영", time: "10:00", place: "본관 1층", owner: "문예부", type: "행사" },
  ];

  const COMMENTS = (pid, rows) => rows.map((r, i) => ({
    id: `${pid}-c${i + 1}`, nick: r[0], body: r[1], at: isoAt(r[2]), reports: 0, hidden: false,
  }));

  const POSTS = [
    { id: "p-1", category: "질문", title: "미술관 답사 신청은 어디서 하나요?",
      body: "2학년인데 이번 달 미술관 답사 신청 링크를 못 찾겠어요. 아는 사람 있으면 알려 주세요.",
      at: isoAt(40 * 60e3), likes: 23, views: 186, reports: 0, hidden: false, authorId: "d-20301",
      comments: COMMENTS("p-1", [["익명 12", "홈 화면 학사일정에 신청 링크 올라와 있어요!", 30 * 60e3], ["익명 33", "학생회 공지에도 있어요", 12 * 60e3]]) },
    { id: "p-2", category: "자유", title: "급식 잔반 줄이기 캠페인 같이 해요",
      body: "배식량을 처음부터 조금씩 담는 방식으로 다음 주부터 2학년에서 먼저 해 보려고 합니다. 의견 주세요.",
      at: isoAt(5 * 3600e3), likes: 41, views: 402, reports: 0, hidden: false, authorId: "d-20306",
      comments: COMMENTS("p-2", [["익명 07", "찬성합니다. 국물은 따로 담게 해 주세요", 4 * 3600e3]]) },
    { id: "p-3", category: "정보", title: "조소실 대여 시간표 정리해 봤어요",
      body: "방과 후에 조소실을 쓰려는 사람이 많아서 요일별로 빈 시간을 정리했습니다. 화·목은 18시 이후가 비어 있어요.",
      at: isoAt(22 * 3600e3), likes: 35, views: 290, reports: 0, hidden: false, authorId: "d-20309",
      comments: [] },
    { id: "p-4", category: "질문", title: "겨울 축제 준비 때문에 야자 끝나고 남아도 되나요?",
      body: "문예부 작품 설치를 도와야 하는데 야자 끝나고 30분 정도 남아도 되는지 궁금합니다.",
      at: isoAt(2 * 86400e3 + 3 * 3600e3), likes: 8, views: 97, reports: 0, hidden: false, authorId: "d-20310",
      comments: COMMENTS("p-4", [["익명 51", "담당 선생님께 미리 말씀드리면 된다고 들었어요", 2 * 86400e3]]) },
  ];

  const ASKS = [
    { id: "a-1", category: "시설", anon: "2학년", question: "체육관 사용 신청 답이 항상 늦어요. 절차를 줄일 수 있을까요?",
      answer: "체육관 신청은 담당 선생님 확인 뒤 이틀 안에 답이 가도록 정리했습니다. 이제 앱에서 진행 상황도 볼 수 있어요.",
      status: "answered", createdAt: isoAt(5 * 86400e3), answeredAt: isoAt(3 * 86400e3), empathy: 6 },
    { id: "a-2", category: "급식", anon: "익명", question: "급식 메뉴 의견은 어디에 내면 반영되나요?",
      answer: "학교 투표의 급식 만족도 설문에 남겨 주세요. 결과는 매달 총무부가 정리합니다.",
      status: "answered", createdAt: isoAt(8 * 86400e3), answeredAt: isoAt(6 * 86400e3), empathy: 3 },
    { id: "a-3", category: "생활", anon: "1학년", question: "야자 시간에 조용히 그림 그릴 수 있는 공간이 있으면 좋겠어요.",
      answer: "", status: "new", createdAt: isoAt(6 * 3600e3), empathy: 2 },
    { id: "a-4", category: "교칙", anon: "2학년", question: "겨울철 실내복으로 후드티를 입어도 되나요?",
      answer: "", status: "new", createdAt: isoAt(20 * 3600e3), empathy: 9 },
  ];

  const FAQS = [
    { id: "f-1", category: "급식", q: "급식 메뉴는 언제 올라오나요?", a: "나이스에서 받아 온 이번 주 메뉴가 급식 화면에 바로 보입니다." },
    { id: "f-2", category: "시설", q: "우산은 어떻게 빌리나요?", a: "학생회실 앞 우산꽂이의 QR을 찍으면 대여 화면이 열립니다. 17,000원 책임이며, 반납할 때 우산꽂이 사진을 남겨 주세요." },
    { id: "f-3", category: "앱", q: "알림이 오지 않아요", a: "아이폰은 홈 화면에 추가한 뒤 알림을 켜야 잠금화면 알림이 옵니다. 내 정보 → 알림에서 켤 수 있어요." },
  ];

  const UMBRELLAS = (function () {
    const list = Array.from({ length: 15 }, (_, i) => ({ number: i + 1, status: "free", studentId: null, name: null, rentedAt: null, due: null, overdue: 0 }));
    const rent = (num, studentId, name, rentedDaysAgo, dueOffset) => {
      const u = list[num - 1];
      u.status = "rent";
      u.studentId = studentId;
      u.name = name;
      u.rentedAt = ymd(addDays(TODAY, -rentedDaysAgo));
      u.due = ymd(addDays(TODAY, dueOffset));
      u.overdue = Math.max(0, -dueOffset);
    };
    rent(11, "20305", ROSTER["20305"], 1, 1);
    rent(14, "20308", ROSTER["20308"], 2, 0);
    rent(2, "20311", ROSTER["20311"], 4, -2);
    rent(7, "20312", ROSTER["20312"], 0, 1);
    return list;
  })();

  function diner(id, count, hoursAgo) {
    return { studentId: id, studentName: ROSTER[id] || "", count, lastAt: isoAt(hoursAgo * 3600e3) };
  }

  const MESSAGES = {
    general: [
      { id: "m-g1", userId: "d-teacher", text: "이번 주 금요일 4시 학생회 정기회의 있습니다. 각 부서 안건 하나씩 준비해 주세요.", at: isoAt(26 * 3600e3) },
      { id: "m-g2", userId: "d-20302", text: "네, 회장단은 협의회 준비 상황 정리해서 가겠습니다.", at: isoAt(25 * 3600e3) },
      { id: "m-g3", userId: "d-20309", text: "문예부는 서미전 작품 접수 현황 공유드릴게요.", at: isoAt(24 * 3600e3) },
    ],
    students: [
      { id: "m-s1", userId: "d-20301", text: "기말고사 시험 범위 공지 올라왔어요. 학사일정에서 확인하세요!", at: isoAt(3 * 3600e3) },
      { id: "m-s2", userId: "d-20305", text: "우산 11번 빌린 사람 있으면 오늘까지 반납 부탁해요.", at: isoAt(2 * 3600e3) },
    ],
    "dept-exec": [
      { id: "m-e1", userId: "d-20302", text: "오늘 회의 안건: 교복·사복 협의회 준비, 서미전 운영 분담.", at: isoAt(5 * 3600e3) },
      { id: "m-e2", userId: "d-20303", text: "부서별로 의견 취합해서 3시까지 올려 주세요.", at: isoAt(4 * 3600e3) },
    ],
    "dm-ts": [
      { id: "m-t1", userId: "d-20301", text: "선생님, 서미전 설치 작품 반입 시간을 내일 오후로 잡아도 될까요?", at: isoAt(6 * 3600e3) },
      { id: "m-t2", userId: "d-teacher", text: "네, 4시 이후로 하면 갤러리 정리가 끝나 있어요. 조명은 문예부와 함께 맞춰 주세요.", at: isoAt(5 * 3600e3) },
    ],
    "dm-tc": [
      { id: "m-t3", userId: "d-20302", text: "선생님, 2027 교복·사복 협의회 자료 정리해서 오늘 안으로 공유드리겠습니다.", at: isoAt(9 * 3600e3) },
      { id: "m-t4", userId: "d-teacher", text: "좋아요. 학생 의견은 근거와 함께 정리해 주세요.", at: isoAt(8 * 3600e3) },
    ],
  };

  function stamp(id, at) {
    const u = (store.state.users || []).find((x) => x.id === id) || {};
    const dept = store.dept(u.deptId);
    return {
      id: u.id || null,
      name: u.name || "",
      studentId: "",
      position: u.position || store.roleDisplay(u) || "",
      role: u.role || "",
      deptId: u.deptId || null,
      deptName: u.schoolDept || (dept ? dept.name : ""),
      at: at || new Date().toISOString(),
    };
  }

  const PROPOSALS = [
    { id: "pl-1", title: "겨울 축제 '서미전' 운영 기획안", status: "submitted", ownerId: "d-20309",
      deptId: "arts", eventDate: ymd(addDays(TODAY, 12)), endDate: ymd(addDays(TODAY, 12)), place: "본관 1층 갤러리",
      teacher: "이담당", writtenAt: isoAt(2 * 86400e3), submittedAt: isoAt(2 * 86400e3), updatedAt: isoAt(2 * 86400e3),
      summary: "12월 30일 하루, 본관 1층 갤러리에서 1·2학년 작품과 설치 작품을 함께 겁니다.",
      sections: {
        purpose: "한 해 동안 만든 작품을 전교생이 함께 보는 자리를 만든다.",
        overview: "12월 30일 10:00–17:00 · 본관 1층 갤러리 · 1·2학년 42점 전시",
        program: "1부 개막(10:00) → 2부 관람(10:30–16:00) → 3부 정리(16:00–17:00)",
        budget: "전시 설치비 32만 원 · 조명 대여 12만 원",
        safety: "설치 작품은 통행 동선 밖에 고정, 미끄럼 방지 테이프 사용",
        effect: "전교생이 참여하는 유일한 전시 행사로, 학년 간 작업을 서로 볼 수 있다.",
        requests: "갤러리 사용 허가 · 조명 대여 · 방과 후 설치 인원 6명",
      },
      linked: { budgetEventId: null, posterId: null, postId: null },
      feedback: [] },
    { id: "pl-2", title: "급식 잔반 줄이기 캠페인", status: "approved", ownerId: "d-20306",
      deptId: "rights", eventDate: ymd(addDays(TODAY, 4)), endDate: ymd(addDays(TODAY, 11)), place: "급식실",
      teacher: "이담당", writtenAt: isoAt(7 * 86400e3), submittedAt: isoAt(7 * 86400e3), updatedAt: isoAt(4 * 86400e3),
      summary: "2학년부터 배식량을 선택하게 하고, 일주일 뒤 설문으로 확인합니다.",
      sections: {
        purpose: "남기는 양을 줄이고 먹고 싶은 만큼 담는 습관을 만든다.",
        overview: "2학년 5개 반 대상 · 12월 22일–28일 · 배식대 안내판 부착",
        program: "1주차 안내 → 2주차 설문 → 결과 공지",
        budget: "안내판 인쇄 4만 원",
        safety: "배식 줄 혼잡 방지를 위해 반별 시간 유지",
        effect: "잔반량을 줄이고 급식 만족도를 함께 확인할 수 있다.",
        requests: "급식실 안내판 부착 허가",
      },
      linked: { budgetEventId: null, posterId: null, postId: null },
      feedback: [{ id: "fb-1", text: "좋습니다. 안내 문구는 홍보부와 함께 맞춰 주세요.", status: "approved", at: isoAt(4 * 86400e3), by: "이담당" }] },
    { id: "pl-3", title: "체육대회 종목 편성안", status: "revision", ownerId: "d-20311",
      deptId: "sports", eventDate: ymd(addDays(TODAY, -1)), endDate: ymd(addDays(TODAY, -1)), place: "운동장",
      teacher: "이담당", writtenAt: isoAt(9 * 86400e3), submittedAt: isoAt(8 * 86400e3), updatedAt: isoAt(3 * 86400e3),
      summary: "피구·계주·줄다리기를 기본으로, 응원전은 마지막 순서로 둡니다.",
      sections: {
        purpose: "학년이 섞여 참여하는 체육 행사를 만든다.",
        overview: "12월 17일 방과 후 · 운동장 · 12개 반",
        program: "오리엔테이션 → 피구 → 계주 → 줄다리기 → 응원전",
        budget: "라인테이프·호루라기 등 12만 원",
        safety: "각 종목마다 안전 요원 2명 배치",
        effect: "학년 간 교류와 체력 증진",
        requests: "운동장 사용 허가",
      },
      linked: { budgetEventId: null, posterId: null, postId: null },
      feedback: [{ id: "fb-2", text: "줄다리기는 안전 요원 배치를 한 줄 더 넣어 주세요.", status: "revision", at: isoAt(3 * 86400e3), by: "이담당" }] },
  ];

  const ORDER_REPORTS = [
    { id: "or-1", eventName: "겨울 축제 '서미전'", ownerId: "d-20308", author: null,
      status: "submitted", submittedAt: isoAt(30 * 3600e3), createdAt: isoAt(2 * 86400e3), updatedAt: isoAt(30 * 3600e3),
      feedback: [],
      rows: [
        { id: "row-1", name: "전시 패널", option: "1200×2400", qty: 4, unit: 28000, ship: 0, total: null, site: "OO전시", url: "" },
        { id: "row-2", name: "LED 조명", option: "30W", qty: 6, unit: 15000, ship: 3000, total: null, site: "OO조명", url: "" },
        { id: "row-3", name: "테이프·케이블", option: "", qty: 1, unit: 12000, ship: 2500, total: null, site: "문구몰", url: "" },
      ] },
  ];

  const ARCHIVE = [
    { id: "ad-1", title: "2025 겨울 축제 예산표", event: "2025 서미전", deptId: "budget", type: "sheet", year: 2025,
      date: "2025-12-22", size: "12 KB", ownerId: "d-20308", fileName: "2025 서미전 예산표.csv",
      dataUrl: "data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF날짜,내용,금액\r\n2025-12-20,전시 패널,112000\r\n2025-12-21,조명 대여,48000\r\n") },
    { id: "ad-2", title: "2025 서미전 운영 회의록", event: "2025 서미전", deptId: "arts", type: "doc", year: 2025,
      date: "2025-12-15", size: "4 KB", ownerId: "d-20309",
      text: "2025 서미전 운영 회의록\n\n1. 일시: 2025년 12월 15일 16:30\n2. 참석: 문예부 5명 · 회장단 2명\n3. 결정: 설치 작품 반입은 전날 오후, 조명은 문예부가 준비\n4. 다음 단계: 접수 마감 뒤 배치도 확정" },
  ];

  /* ============================================================
     6. 상태 채우기
     ============================================================ */
  function seedState() {
    const st = store.state;
    const blank = S.seed();
    Object.keys(st).forEach((k) => { delete st[k]; });
    Object.assign(st, blank);

    /* 사람 */
    st.users = [
      fullUser(PERSONAS.student),
      fullUser(PERSONAS.council),
      fullUser(PERSONAS.teacher),
      ...COUNCIL_USERS.map(fullUser),
      ...PENDING_USERS.map((u) => Object.assign({ note: "" }, u)),
    ];
    st.roster = ROSTER;
    st.student = { studentId: "20301", name: "김미고", className: "2학년 3반", grade: "2학년" };

    /* 부서장 연결 */
    (st.departments || []).forEach((d) => {
      const head = st.users.find((u) => u.deptId === d.id && /부장|회장/.test(u.position || "") && d.id !== "exec");
      if (head) d.leadId = head.id;
      if (d.id === "exec") d.leadId = PERSONAS.council.id;
    });

    /* 학사 · 급식 · 시간표 */
    st.meals = weekMeals(0);
    st.schoolSchedule = SCHOOL_SCHEDULE;
    st.events = COUNCIL_EVENTS;
    applyTimetable(2, 3);

    /* 공지 · 커뮤니티 · Ask */
    st.studentNotices = NOTICES;
    st.community = { blocked: [], posts: POSTS };
    st.myCommunity = { liked: ["p-2"], bookmarked: ["p-3"], hidden: [], blocked: [] };
    st.rights = { asks: ASKS, faqs: FAQS };

    /* 선도부 · 우산 */
    st.seondo.umbrellas = UMBRELLAS;
    st.seondo.duty.morning.leaders = [PERSONAS.council.studentId, "20303"];
    /* 급식선도 A~H조 — 학생회 임원(가상)으로 채워 둔다. */
    (function fillLunchRosters() {
      const lunch = st.seondo.duty.lunch;
      const ids = [PERSONAS.council.id, ...COUNCIL_USERS.map((u) => u.id)];
      lunch.rosters = {};
      (lunch.teams || []).forEach((team, i) => {
        lunch.rosters[team] = [ids[(i * 2) % ids.length], ids[(i * 2 + 1) % ids.length]];
      });
      lunch.rostersSavedAt = isoAt(3 * 86400e3);
    })();
    st.seondo.morningRecords = [
      { id: "mr-1", studentId: "20312", studentName: ROSTER["20312"], reason: "교복 미착용", score: 2, createdAt: isoAt(2 * 3600e3) },
      { id: "mr-2", studentId: "10104", studentName: ROSTER["10104"], reason: "지각", score: 1, createdAt: isoAt(3 * 3600e3) },
      { id: "mr-3", studentId: "30106", studentName: ROSTER["30106"], reason: "명찰 미착용", score: 1, createdAt: isoAt(26 * 3600e3), settledAt: isoAt(25 * 3600e3) },
      { id: "mr-4", studentId: "20307", studentName: ROSTER["20307"], reason: "두발 규정", score: 1, createdAt: isoAt(50 * 3600e3), settledAt: isoAt(49 * 3600e3) },
    ];
    st.seondo.lunchCounts = {
      "20305": diner("20305", 5, 3),
      "10104": diner("10104", 3, 4),
      "30106": diner("30106", 2, 5),
      "20307": diner("20307", 1, 6),
    };
    st.seondo.records = [
      { id: "r-1", studentId: "20301", name: ROSTER["20301"], type: "급식", count: 2, points: 1, date: ymd(addDays(TODAY, -1)), createdAt: isoAt(26 * 3600e3) },
      { id: "r-2", studentId: "20301", name: ROSTER["20301"], type: "아침", count: 1, points: 1, date: ymd(addDays(TODAY, -6)), createdAt: isoAt(7 * 86400e3) },
      { id: "r-3", studentId: "20305", name: ROSTER["20305"], type: "급식", count: 2, points: 1, date: ymd(addDays(TODAY, -2)), createdAt: isoAt(2 * 86400e3) },
    ];

    /* 메시지 — 선생님과의 1:1 두 개(학생·학생회) */
    st.channels = (st.channels || []).concat([
      { id: "dm-ts", name: "이담당 선생님", type: "dm", teacherId: "d-teacher", participantIds: ["d-20301", "d-teacher"], desc: "1:1 메시지" },
      { id: "dm-tc", name: "이담당 선생님", type: "dm", teacherId: "d-teacher", participantIds: ["d-20302", "d-teacher"], desc: "1:1 메시지" },
    ]);
    st.messages = MESSAGES;
    st.readAt = { general: Date.parse(isoAt(30 * 3600e3)) };

    /* 부서 · 결재 */
    st.planning.proposals = PROPOSALS;
    PROPOSALS.forEach((p) => { p.author = stamp(p.ownerId, p.writtenAt); });
    st.budget.orderReports = ORDER_REPORTS;
    ORDER_REPORTS.forEach((r) => { r.author = stamp(r.ownerId, r.createdAt); });
    st.budget.year = TODAY.getFullYear();
    st.budget.total = 1200000;
    st.minutes = [
      { id: "em-1", kind: "exec", date: ymd(addDays(TODAY, -3)), attendees: "전교회장 · 전교부회장 · 8개 부서장",
        agenda: "12월 행사 일정 정리", decisions: "서미전 운영 분담 확정 · 교복 협의회는 18일", nextSteps: "부서별 의견 18일까지 제출",
        authorId: "d-20302", createdAt: isoAt(3 * 86400e3) },
    ];
    st.archive = ARCHIVE;
    st.arts.posters = [
      { id: "ps-1", title: "서미전 포스터 시안", event: "2025 서미전", status: "approved", ownerId: "d-20309", designerId: "d-20309",
        createdAt: isoAt(9 * 86400e3), note: "A3 인쇄용 · 검정 배경" },
      { id: "ps-2", title: "교복 캠페인 안내 카드", event: "12월 교복 캠페인", status: "pending", ownerId: "d-20304", designerId: "d-20304",
        createdAt: isoAt(20 * 3600e3), note: "카드뉴스 3장" },
    ];
    st.arts.requests = [
      { id: "dr-1", title: "급식 잔반 캠페인 안내판", status: "pending", requestedBy: "d-20306", deptId: "rights",
        due: ymd(addDays(TODAY, 3)), createdAt: isoAt(28 * 3600e3), note: "급식실 입구 A2 1장" },
    ];
    st.promo.posts = [
      { id: "pp-1", title: "서미전 작품 접수 안내", channel: "instagram", date: ymd(addDays(TODAY, 1)), status: "planned" },
    ];
    st.promo.videos = [
      { id: "pv-1", title: "12월 학생회 활동 영상", due: ymd(addDays(TODAY, 10)), status: "planned" },
    ];

    /* 개인 */
    st.notifications = [
      { id: "nt-1", icon: "chat", title: "이담당 선생님 답장", body: "이담당: 네, 4시 이후로 하면 갤러리 정리가 끝나 있어요.", at: isoAt(5 * 3600e3), read: false, href: "#/teacher-dm/dm-ts" },
      { id: "nt-2", icon: "vote", title: "새 학교 투표", body: "2학년 전공실기 시간 변경 안내", at: isoAt(26 * 3600e3), read: false, href: "#/votes" },
    ];
    st.todos = [
      { id: "td-1", text: "서미전 설치 동선 정리", done: false },
      { id: "td-2", text: "학생회 회의 안건 공유", done: true },
    ];
    st.personalEvents = [
      { id: "pe-1", date: ymd(addDays(TODAY, 2)), title: "전공 실기 보충", time: "16:30", place: "조소실" },
    ];
    st.reviewNotes = {};
    st.meta.currentYear = TODAY.getFullYear();
    st.meta.viewYear = TODAY.getFullYear();
  }

  /* ── 학교 투표 시연 자료 ───────────────────────────────── */
  function seedVotes() {
    const rosterIds = Object.keys(ROSTER);
    const grade2 = rosterIds.filter((id) => id[0] === "2");
    const voteDefs = [
      { id: "v-1", title: "체육대회 종목 추가 찬반", target: "all", status: "open",
        desc: "이번 체육대회에 줄다리기를 정식 종목으로 넣을지 정합니다.",
        options: [{ id: "o1", text: "찬성 — 종목에 추가" }, { id: "o2", text: "반대 — 지금 종목 유지" }],
        closesIn: 26 * 3600e3, createdBy: "d-20310", byName: "윤서진",
        share: { o1: 0.72 } },
      { id: "v-2", title: "겨울 축제 기간 연장 여부", target: "all", status: "closed",
        desc: "겨울 축제 '서미전'을 사흘로 늘릴지 정합니다.",
        options: [{ id: "a", text: "사흘로 연장" }, { id: "b", text: "하루 유지" }],
        closesIn: -2 * 86400e3, createdBy: "d-20310", byName: "윤서진",
        share: { a: 0.79 } },
      { id: "v-3", title: "2학년 전공실기 시간 변경", target: "2", status: "open",
        desc: "2학년 전공실기를 6·7교시에서 5·6교시로 옮길지 정합니다.",
        options: [{ id: "x", text: "5·6교시로 변경" }, { id: "y", text: "지금대로 유지" }, { id: "z", text: "다른 시간 제안" }],
        closesIn: 3 * 86400e3, createdBy: "d-20310", byName: "윤서진",
        share: { x: 0.55, y: 0.38 } },
    ];
    const now = nowMs();
    voteDefs.forEach((def, vi) => {
      const pool = def.target === "2" ? grade2 : rosterIds;
      const voted = pool.filter((id, i) => (i + vi * 3) % 5 !== 0);   /* 대략 80% 참여 */
      const counts = {};
      def.options.forEach((o) => { counts[o.id] = 0; });
      const ballots = {};
      voted.forEach((studentId, i) => {
        const uid = "d-r-" + studentId;
        let choice = def.options[0].id;
        if (def.options.length === 2) {
          const share = def.share[def.options[0].id] || 0.7;
          const bucket = ((i * 37) % 100) / 100;
          choice = bucket < share ? def.options[0].id : def.options[1].id;
        } else {
          const bucket = ((i * 37) % 100) / 100;
          let acc = 0;
          choice = def.options[def.options.length - 1].id;
          def.options.forEach((o) => {
            const s = def.share[o.id] || 0;
            if (choice === def.options[def.options.length - 1].id && bucket >= acc && bucket < acc + s) choice = o.id;
            acc += s;
          });
        }
        counts[choice] += 1;
        ballots[def.id + "__" + uid] = {
          voteId: def.id, uid, choice, studentId,
          name: ROSTER[studentId] || "", grade: Number(studentId[0]),
          cls: Number(studentId.slice(1, 3)),
          at: new Date(now - (3 * 3600e3 + i * 60e3)).toISOString(),
        };
      });
      /* 체험 인물의 응답도 하나 넣어 둔다(김미고 = v-1 찬성) */
      if (def.id === "v-1") {
        ballots[def.id + "__d-20301"] = { voteId: def.id, uid: "d-20301", choice: "o1", studentId: "20301", name: "김미고", grade: 2, cls: 3, at: new Date(now - 2 * 3600e3).toISOString() };
      }
      const total = Object.keys(ballots).length;
      fake.db.v2_votes[def.id] = {
        id: def.id, title: def.title, desc: def.desc, target: def.target, status: def.status,
        options: def.options, counts, totalVotes: total, targetTotal: pool.length,
        createdAt: new Date(now - (vi + 1) * 86400e3).toISOString(),
        createdBy: def.createdBy, createdByName: def.byName,
        closesAt: new Date(now + def.closesIn).toISOString(),
        closesAtMs: now + def.closesIn,
        updatedAt: new Date(now).toISOString(),
      };
      Object.keys(ballots).forEach((k) => { fake.db.v2_vote_ballots[k] = ballots[k]; });
    });
  }

  /* ============================================================
     7. 역할 전환
     ============================================================ */
  const ROLE_LABEL = { student: "일반학생", council: "학생회", teacher: "선생님" };

  /* 로그인·가입 화면 주소로 들어와도 체험에서는 역할 홈으로 보낸다(체험은 로그인이 없다). */
  function homeFor(key) {
    return key === "teacher" ? "teacher-home" : key === "council" ? "council" : "home";
  }
  function guardAuthRoute() {
    const r = S.router.parse();
    if (["login", "welcome", "pending"].includes(r.name)) {
      S.router.go(homeFor(D.role), { replace: true });
    }
  }
  window.addEventListener("hashchange", guardAuthRoute);

  function applyPersona(key, { navigate = true } = {}) {
    const p = PERSONAS[key] || PERSONAS.student;
    D.role = key;
    store.state.session = { userId: p.id };
    const mine = U.parseStudentId(p.studentId);
    ttPick = mine ? { grade: mine.grade, cls: mine.cls } : { grade: 2, cls: 3 };
    applyTimetable(ttPick.grade, ttPick.cls);
    /* 화면별 임시 상태를 비운다 — 다른 역할의 화면이 남아 있지 않게 */
    S.ui.msgList = false;
    S.ui.voteTab = "";
    S.ui.askTicket = null;
    S.ui.communityQuery = "";
    S.ui.communityCat = "전체";
    S.ui.heroIndex = 0;
    S.ui.archiveFilters = { year: "all", dept: "all", type: "all", q: "" };
    if (S.votes) {
      S.votes.setBridge({ api: fake.api, fs: fake.fs, uid: p.id });
      S.votes.start();
    }
    paintBar();
    if (navigate) {
      S.router.go(homeFor(key), { replace: true });
    }
    if (S.app && S.app.refresh) S.app.refresh();
  }
  D.switchTo = (key) => applyPersona(key);

  /* ============================================================
     8. 체험 모드 바
     ============================================================ */
  function barHtml() {
    return `<span class="demo-tag">체험</span>
      <span class="demo-title">체험 모드</span>
      <span class="demo-roles">
        ${Object.keys(ROLE_LABEL).map((k) => `<button type="button" class="demo-role" data-demo-role="${k}">${ROLE_LABEL[k]}</button>`).join("")}
      </span>
      <span class="demo-note">가상 자료 · 실제 학교 정보와 연결되지 않아요</span>`;
  }

  function paintBar() {
    const bar = document.getElementById("demoBar");
    if (!bar) return;
    bar.querySelectorAll("[data-demo-role]").forEach((b) => {
      const on2 = b.getAttribute("data-demo-role") === D.role;
      b.classList.toggle("is-on", on2);
      b.setAttribute("aria-pressed", on2 ? "true" : "false");
    });
    bar.setAttribute("data-role", D.role);
  }

  function mountBar() {
    if (document.getElementById("demoBar")) return;
    document.body.classList.add("demo-mode");
    const bar = document.createElement("div");
    bar.id = "demoBar";
    bar.className = "demo-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "체험 모드 역할 전환");
    bar.innerHTML = barHtml();
    bar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-demo-role]");
      if (!btn) return;
      const key = btn.getAttribute("data-demo-role");
      if (key === D.role) return;
      applyPersona(key);
      if (S.ui && S.ui.toast) S.ui.toast(`${ROLE_LABEL[key]} 화면으로 바꿨어요`, "ok");
    });
    document.body.insertBefore(bar, document.body.firstChild);
    paintBar();
  }

  /* ============================================================
     9. 시작
     ============================================================ */
  seedState();
  seedVotes();
  /* 처음 들어온 사람은 일반학생 화면에서 시작한다(로그인 화면 없이 바로 홈). */
  applyPersona("student", { navigate: false });
  if (document.body) mountBar();
  else document.addEventListener("DOMContentLoaded", mountBar);
  /* 부트가 끝난 뒤(라우트가 정해진 뒤) 한 번 더 로그인 화면을 막는다. */
  setTimeout(guardAuthRoute, 0);
})();
