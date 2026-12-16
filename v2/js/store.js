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
  /* 학생이 친구 반 시간표를 볼 때만 쓰는 임시 선택 — 저장하지 않는다.
     화면을 나갔다 다시 들어오거나 새로고침하면 지워져 본인 학번의 학급으로 돌아온다.
     (비로그인·선생님처럼 학번이 없는 계정은 예전처럼 TT_KEY에 남긴다.) */
  let ttPickSession = null;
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

  /* 기본 메시지방 이름 — 학생에게는 「학생만 톡」이 「전체 톡」보다 위에 보인다. */
  const CHANNEL_NAMES = { students: "학생만 톡", general: "전체 톡" };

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
    /* 권한 단계 — 표의 배지·권한 필터·드롭다운이 모두 이 한 기준을 쓴다.
       student 일반 학생 · deputy 차장 · head 부장 · teacher 선생님 · admin 최고 관리자.
       회장단(전교회장·전교부회장)과 부서장(홍보부 부장 등)은 모두 '부장' 단계다 —
       전교부회장·홍보부 부장 같은 세부 직책은 직책 칸(roleDisplay·position)에서 보여 준다. */
    roleLevel(user) {
      const u = user || this.me();
      if (!u) return "student";
      if (u.role === "teacher") return "teacher";
      if (u.role === "admin") return "admin";
      if (this.roleKind(u) === "student") return "student";
      if (u.role === "president" || u.role === "vice") return "head";
      if (this.isDeptHead(u)) return "head";
      if (/부장/.test(String(u.position || ""))) return "head";
      return "deputy";
    },
    /* 화면에 보여 줄 권한 이름 — 일반 학생 · 차장 · 부장 · 선생님 · 최고 관리자 */
    leaderLabel(user) {
      const u = user || this.me();
      if (!u) return "—";
      return this.roleLabel(this.roleLevel(u));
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
    /* 서류 결재(승인 · 수정 요청 · 반려) — 선생님만.
       기획안 · 예산안 · 포스터 · 체육대회 보고서가 모두 이 한 기준을 쓴다.
       학생회(회장단·부장단)는 문서를 보고 검토 의견을 남길 수는 있지만 결재는 하지 않는다.
       화면에서 버튼을 감추는 것과 별개로, 저장 직전에도 이 기준으로 한 번 더 막는다. */
    canDecideDocs() {
      const me = this.me();
      if (!me || me.status !== "approved" || me.transferred) return false;
      return me.role === "teacher" && !this.isReadOnly();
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
    /* 화면에 보여 줄 직책 — 저장된 직책(예: 전교부회장·선도부장)을 그대로 쓰고,
       없으면 권한 이름을 쓴다. 회장단도 직책 칸에는 전교회장·전교부회장으로 보인다. */
    roleDisplay(user) {
      const u = user || this.me();
      if (!u) return "";
      if (u.role === "teacher") return u.position || "선생님";
      if (u.role === "admin") return "최고 관리자";
      const pos = String(u.position || "").trim();
      if (pos) return pos.replace(/^\S+부\s+/, "") || pos;
      if (u.role === "president") return "전교회장";
      if (u.role === "vice") return "전교부회장";
      return this.roleLabel(u);
    },
    /* 권한 이름의 단일 기준 — 표의 배지·권한 필터·안내 문구가 모두 이 값을 쓴다.
       일반 학생 · 차장 · 부장 · 선생님 · 최고 관리자 다섯 가지만 쓴다.
       (전교회장·전교부회장·홍보부 부장 같은 직책은 roleDisplay가 보여 준다.) */
    roleLabel(role, user) {
      if (role && typeof role === "object") return this.roleLabel(this.roleLevel(role));
      const key = String(role || "");
      if (!key) return "구성원";
      if (key === "teacher") return "선생님";
      if (key === "admin") return "최고 관리자";
      if (key === "head" || key === "president" || key === "vice") return "부장";
      if (key === "member") return user ? this.roleLabel(this.roleLevel(user)) : "차장";
      if (key === "deputy") return "차장";
      if (key === "student") return "일반 학생";
      if (user) return this.roleLabel(this.roleLevel(user));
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

    /* ── 제출물 작성자 ─────────────────────────────────────
       기획안·예산안·포스터·체육대회 보고서는 “누가 올렸는지”를 로그인 계정 그대로 남긴다.
       이름과 함께 계정 id·직책·부서를 두어, 다른 사람이 이름을 바꾸거나 계정이 빠져도
       그때 올린 사람을 정확히 되짚을 수 있게 한다.
       학번은 저장 데이터(계정 식별)에만 두고 화면·서식에는 쓰지 않는다 — 화면에는 부서 이름으로 보여 준다. */
    authorStamp(who) {
      const u = who || this.me();
      if (!u) return null;
      const isTeacher = u.role === "teacher";
      return {
        id: u.id || null,
        name: String(u.name || "").trim(),
        studentId: String(u.studentId || "").trim(),
        /* 저장된 직책을 그대로(예: “문예부 부원”·“선도부장”·“전교회장”) — 없으면 권한 이름 */
        position: String(u.position || "").trim() || this.roleDisplay(u) || "",
        role: u.role || "",
        deptId: u.deptId || null,
        deptName: isTeacher ? String(u.schoolDept || "").trim() : (this.dept(u.deptId)?.name || ""),
        at: new Date().toISOString(),
      };
    },
    /* 문서의 작성자 — 새로 남긴 author 가 먼저, 없으면 예전 필드(ownerId·designerId·requestedBy)로
       되짚는다. 예전 문서에 작성자가 비어 있어도 화면이 깨지지 않는다.
       부서·직책이 비어 있는 예전 문서는 계정 id로 채운다(학번은 화면에 쓰지 않으므로 채우지 않는다). */
    authorOf(doc) {
      if (!doc) return { id: null, name: "", position: "", deptName: "", at: null };
      const a = doc.author;
      if (a && (a.name || a.id)) {
        if (!a.id) return a;
        const u = this.user(a.id);
        if (!u) return a;
        const full = this.authorStamp(u);
        return Object.assign({}, a, {
          position: a.position || full.position,
          deptName: a.deptName || full.deptName,
          role: a.role || full.role,
        });
      }
      const id = doc.authorId || doc.ownerId || doc.designerId || doc.requestedBy || null;
      const u = id ? this.user(id) : null;
      if (u) return this.authorStamp(u);
      return { id, name: "", position: "", deptName: "", at: null };
    },
    /* 작성자 한 줄 — 학번 대신 부서 이름으로. “함석민 · 회장단 · 전교회장” /
       “임수인 · 문예부 부원” / “이수현 · 학생부 선생님” / “작성자 미기록” */
    authorText(doc) {
      const a = this.authorOf(doc);
      if (!a.name) return "작성자 미기록";
      const dept = String(a.deptName || "").trim();
      const pos = String(a.position || "").trim();
      const parts = [a.name];
      if (pos && dept && pos.indexOf(dept) >= 0) {
        /* 직책에 부서 이름이 이미 들어 있으면(“선도부장”·“문예부 부원”·“학생부 선생님”) 그대로 */
        parts.push(pos);
      } else if (dept && pos) {
        /* 짧은 직급(부원·부장·차장·선생님)은 부서 이름 뒤에 붙여 “문예부 부원” */
        if (pos.length <= 3) parts.push(dept + " " + pos);
        /* 그 밖의 직책은 나누 — “함석민 · 회장단 · 전교회장” */
        else parts.push(dept, pos);
      } else if (dept || pos) {
        parts.push(dept || pos);
      }
      return parts.filter(Boolean).join(" · ");
    },
    authorName(doc) {
      const a = this.authorOf(doc);
      return a.name || "작성자 미기록";
    },
    /* 화면·서식에 그대로 넣는 한 줄 — “작성 함석민 · 회장단 · 전교회장” / “작성자 미기록” */
    authorLine(doc) {
      const a = this.authorOf(doc);
      return a.name ? `작성 ${this.authorText(doc)}` : "작성자 미기록";
    },
    /* 제출 직전 한 번 더 남긴다 — 작성자가 아니라 제출한 사람이 다를 수 있는 경우까지 구분한다. */
    stampSubmitter(doc) {
      if (!doc) return doc;
      doc.submittedBy = this.authorStamp();
      return doc;
    },
    /* 공개 읽기 문서(포스터)에 남기는 작성자 — 학번은 넣지 않는다.
       v2_posters 는 비로그인도 읽으므로 학번을 실으면 그대로 공개된다.
       화면 표시는 계정 id로 되짚은 이름·부서·직책으로 하고, 학번은 어느 화면에도 쓰지 않는다. */
    publicAuthorStamp() {
      const a = this.authorStamp();
      if (a) delete a.studentId;
      return a;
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
    /* 부서 8개 · 기본 채널(학생만 톡 + 전체 톡 + 부서 8)을 빠짐없이 채운다.
       Firestore가 비었거나 일부만 있어도 앱은 늘 같은 틀로 동작한다. */
    ensureBase() {
      if (!Array.isArray(state.departments)) state.departments = BASE.departments.map((d) => Object.assign({}, d));
      else fillMissing(state.departments, BASE.departments);
      if (!Array.isArray(state.channels)) state.channels = [];
      fillMissing(state.channels, BASE.channels);
      /* 기본 방 이름은 화면에서 늘 같아야 한다 — Firestore에 예전 이름(학생 전체방 ·
         전체 공지)으로 저장된 문서가 있어도 읽어 들일 때 지금 이름으로 맞춘다(저장은 건드리지 않는다). */
      state.channels.forEach((c) => {
        if (!c || c.type !== "all") return;
        if (CHANNEL_NAMES[c.id]) c.name = CHANNEL_NAMES[c.id];
      });
      if (!state.messages || typeof state.messages !== "object") state.messages = {};
      if (!state.readAt || typeof state.readAt !== "object") state.readAt = {};
      return state.channels;
    },
    channel(id) {
      this.ensureBase();
      return state.channels.find((c) => c.id === id) || null;
    },
    /* 메시지방의 주인 — 학생은 「학생만 톡」, 선생님은 「전체 톡」.
       그 방이 없으면 예전처럼 전체 톡 → 첫 채널 순으로 연다. */
    mainChannel() {
      this.ensureBase();
      const me = this.me();
      const visible = state.channels.filter((c) => this.canSeeChannel(c));
      const alls = visible.filter((c) => c.type === "all");
      if (me && me.role === "teacher") return alls.find((c) => !c.studentsOnly) || alls[0] || null;
      return alls.find((c) => c.studentsOnly) || alls.find((c) => c.id === "general") || alls[0] || null;
    },
    /* 어디로 들어와도 열 수 있는 첫 채널 */
    defaultChannel() {
      this.ensureBase();
      const visible = state.channels.filter((c) => this.canSeeChannel(c));
      return this.mainChannel() || visible[0] || null;
    },
    /* 채널이 보이는 범위 — 전체는 모두, 부서 채널은 내 소속 부서만(선생님은 전체),
       1:1·프로젝트 그룹방은 참여자만. 다른 부서 채널은 목록에도 열리지 않는다.
       학생만 있는 방(studentsOnly)은 선생님에게 보이지 않는다.
       일반 학생은 학생회 방(전체·부서·그룹)을 볼 수 없고, 선생님과의 1:1 대화만 본다.
       (승인된 일반 학생까지 방 목록·참여 인원에 섮히던 문제를 막는 방어선, 2026-12-14) */
    canSeeChannel(channel) {
      const c = channel;
      const me = this.me();
      if (!c || !me) return false;
      /* 일반 학생 — 선생님과의 1:1 대화만 (2026-12-16) */
      if (this.roleKind(me) === "student") {
        if (c.type !== "dm" || !this.participants(c).includes(me.id)) return false;
        return !!this.teacherOfDm(c);
      }
      if (c.type === "all") return c.studentsOnly ? me.role !== "teacher" : true;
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
    /* 선생님과의 1:1 대화만 — 「소통 → 선생님 메시지」가 보여 주는 목록(2026-12-16).
       일반 학생은 이것이 전부이고, 학생회 임원은 워크스페이스 메시지와 따로 센다. */
    teacherDms() {
      return this.channelsForMe().filter((c) => c.type === "dm" && !!this.teacherOfDm(c));
    },
    /* 그 목록의 안 읽은 수 — 소통 탭·선생님 메시지 칸 배지가 이 값을 쓴다. */
    teacherDmUnread() {
      return this.teacherDms().reduce((n, c) => n + this.unread(c.id), 0);
    },
    /* 학생회 워크스페이스 메시지(#/messages)의 안 읽은 수 — 선생님과의 1:1 은
       「소통 → 선생님 메시지」에서 따로 세므로 여기서 뺀다(2026-12-16).
       선생님 계정은 그런 구분이 없으므로 totalUnread() 를 쓴다. */
    councilUnread() {
      return this.channelsForMe()
        .filter((c) => !(c.type === "dm" && this.teacherOfDm(c)))
        .reduce((n, c) => n + this.unread(c.id), 0);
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
    /* 학사일정 — 학교가 정한 기본 일정(읽기 전용). 학생회 일정의 바탕 레이어.
       나이스가 하루마다 내려 주는 「토요휴업일」「방학중」은 일정이 아니라
       “오늘은 쉬는 날”이라는 반복 표시라 화면에 울리지 않는다(일반 요일로 보인다).
       화면을 그리는 모든 곳이 이 함수를 거치므로, 나이스에서만이 아니라 예전에
       Firestore·기기에 들어가 있던 같은 이름도 함께 걸러진다.
       (급식선도처럼 “쉬는 날” 정보가 필요한 곳은 schoolScheduleRaw를 쓴다.) */
    schoolSchedule() {
      const all = Array.isArray(state.schoolSchedule) ? state.schoolSchedule : [];
      const noisy = S.neis && S.neis.isNoiseEventName;
      return noisy ? all.filter((e) => !noisy(e && e.title)) : all;
    },
    /* 걸러 내기 전 원본 — 학사일정 동기화·급식선도 판정용 */
    schoolScheduleRaw() {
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
    rejectAsk(id) {
      const a = state.rights.asks.find((x) => x.id === id);
      if (!a) return false;
      if (a.status === "rejected") {
        a.status = "new";
      } else {
        a.status = "rejected";
        a.answer = "";
        a.answeredAt = null;
      }
      this.save();
      return true;
    },
    deleteAsk(id) {
      const before = state.rights.asks.length;
      state.rights.asks = state.rights.asks.filter((x) => x.id !== id);
      if (state.rights.asks.length === before) return false;
      this.save();
      return true;
    },

    /* ── 홍보부 ───────────────────────────────────────── */
    removePromoPost(id) {
      state.promo = state.promo && typeof state.promo === "object" ? state.promo : {};
      if (!Array.isArray(state.promo.posts)) state.promo.posts = [];
      const before = state.promo.posts.length;
      state.promo.posts = state.promo.posts.filter((p) => p.id !== id);
      if (state.promo.posts.length === before) return false;
      state.events = (state.events || []).filter((e) => e.promoPostId !== id);
      this.save();
      return true;
    },
    addPost({ title, channel, date }) {
      const post = {
        id: U.uid("po"),
        title,
        channel,
        date,
        time: "18:00",
        status: "planned",
        ownerId: this.me()?.id,
        kind: channel === "yt" ? "영상" : "피드",
      };
      state.promo.posts.push(post);
      state.events = state.events || [];
      state.events.push({
        id: U.uid("cs"),
        date: String(date || U.ymd(new Date())).slice(0, 10),
        title: `[홍보] ${String(title || "").trim()}`,
        place: channel === "yt" ? "유튜브" : "인스타그램",
        owner: "홍보부",
        time: "18:00",
        memo: "홍보 캘린더에서 자동 반영됨",
        deptId: "promo",
        type: "council",
        promoPostId: post.id,
        createdAt: new Date().toISOString(),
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
      state.events = state.events || [];
      state.events.push({
        id: U.uid("cs"),
        date: U.ymd(new Date()),
        title: `[${notice.type}] ${notice.title}`,
        place: "",
        owner: this.dept(notice.deptId)?.name || "학생회",
        time: "",
        memo: "공지·홍보 작성에서 자동 반영됨",
        deptId: notice.deptId || null,
        type: "council",
        noticeId: notice.id,
        createdAt: new Date().toISOString(),
      });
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
        ownerId: this.me()?.id || null,
        author: this.authorStamp(),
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
      this.stampSubmitter(rep);
      rep.updatedAt = rep.submittedAt;
      this.save();
      return rep;
    },
    reviewOrderReport(id, decision, text = "") {
      if (!this.canDecideDocs()) return null;   /* 결재는 선생님만 */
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
        ownerId: this.me()?.id || null,
        author: this.authorStamp(),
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
      this.stampSubmitter(rep);
      rep.updatedAt = rep.submittedAt;
      this.save();
      return rep;
    },
    reviewSportsReport(id, decision, text = "") {
      if (!this.canDecideDocs()) return null;   /* 결재는 선생님만 */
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
    addPoster({ title, event, image, note, proposalId }) {
      const poster = {
        id: U.uid("ps"),
        title: String(title || "").trim(),
        event: String(event || "").trim(),
        image: image || null,
        note: String(note || "").trim(),
        /* 올린 사람 — 로그인 계정 그대로(이름·직책·부서). 포스터 문서는 공개 읽기라 학번은 넣지 않는다. */
        author: this.publicAuthorStamp(),
        /* 연결한 기획안 — 기획안 화면에도 이 포스터가 보인다. */
        proposalId: proposalId || null,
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
    /* 포스터 ↔ 기획안 연결 — 고른 기획안의 행사명을 포스터 행사명에 채운다.
       채운 뒤에 직접 고친 행사명은 그대로 두고, 연결을 바꿀 때만 새 제목으로 다시 채운다. */
    linkPosterProposal(id, proposalId, { fillEvent = true } = {}) {
      const p = this.poster(id);
      if (!p) return null;
      const pr = proposalId ? this.proposal(proposalId) : null;
      p.proposalId = pr ? pr.id : null;
      if (pr && fillEvent && String(pr.title || "").trim()) p.event = String(pr.title).trim();
      p.updatedAt = new Date().toISOString();
      this.save();
      return p;
    },
    submitPoster(id) {
      const p = this.poster(id);
      if (!p) return null;
      p.status = "pending";
      p.requestedAt = new Date().toISOString();
      p.requestedBy = this.me()?.id || null;
      /* 포스터 문서는 공개 읽기 — 제출자도 학번 없이 남긴다. */
      p.submittedBy = this.publicAuthorStamp();
      this.save();
      return p;
    },
    /* 포스터 승인·반려는 선생님 전용 (부장단 승인 = 가입·부서 승인과 분리)
       — 기획안·예산안·체육 보고서와 같은 기준(canDecideDocs)을 쓴다. */
    canReviewPoster() {
      return this.canDecideDocs();
    },
    reviewPoster(id, ok, note = "") {
      if (!this.canDecideDocs()) return null;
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
        author: this.authorStamp(),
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
      this.stampSubmitter(p);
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
      if (!this.canDecideDocs()) return null;   /* 결재는 선생님만 */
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
    sendMessage(channelId, text, attachments) {
      const me = this.me();
      const body = String(text == null ? "" : text).trim();
      /* Firebase Storage 없이 Firestore 문서 안에 넣는 첨부 — 화면에 필요한 값만 남긴다. */
      const list = (Array.isArray(attachments) ? attachments : [])
        .filter((a) => a && a.dataUrl)
        .slice(0, U.CHAT_ATTACH_MAX_COUNT || 6)
        .map((a) => {
          const out = {
            kind: a.kind === "image" ? "image" : "file",
            name: String(a.name || (a.kind === "image" ? "사진" : "파일")).slice(0, 80),
            type: String(a.type || "application/octet-stream"),
            size: Math.max(0, Number(a.size) || 0),
            dataUrl: String(a.dataUrl),
          };
          if (out.kind === "image" && a.width && a.height) {
            out.w = Number(a.width);
            out.h = Number(a.height);
          }
          return out;
        });
      /* 글자도 없고 첨부도 없으면 보내지 않는다. */
      if (!me || (!body && !list.length)) return null;
      /* 볼 수 없는 방(학생 전용방에 들어온 선생님 등)에는 쓰지 않는다. */
      const target = this.channel(channelId);
      if (target && !this.canSeeChannel(target)) return null;
      const msg = { id: U.uid("m"), userId: me.id, text: body, at: new Date().toISOString() };
      if (list.length) msg.attach = list;
      /* 1:1 대화 메시지에는 두 사람의 uid를 함께 남긴다 — 일반 학생은 보안 규칙상
         이 값으로 자기 대화만 읽고 쓸 수 있다(2026-12-16). */
      if (target && target.type === "dm") msg.participants = this.participants(target).filter(Boolean).slice(0, 2);
      (state.messages[channelId] = state.messages[channelId] || []).push(msg);
      state.readAt[channelId] = Date.now() + 1000;
      this.save();
      return msg;
    },
    /* 알림·배너에 쓸 한 줄 요약 — 글자 없이 사진·파일만 보낸 메시지도
       “사진 2장”처럼 내용이 보이게 한다. */
    messagePreview(m) {
      const t = String((m && m.text) || "").replace(/\s+/g, " ").trim();
      if (t) return t.slice(0, 160);
      const at = m && Array.isArray(m.attach) ? m.attach.filter(Boolean) : [];
      if (!at.length) return "";
      const imgs = at.filter((a) => a.kind === "image").length;
      const firstFile = at.find((a) => a.kind !== "image");
      if (imgs && !firstFile) return `사진 ${imgs}장`;
      if (imgs && firstFile) return `사진 ${imgs}장 · ${firstFile.name || "파일"}`;
      return (firstFile && firstFile.name) || "첨부파일";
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
    /* 기본 채널(전체·부서)은 실수로 지워지지 않도록 삭제 대상에서 뺀다.
       선생님과의 1:1 은 선생님 목록에서도 함께 사라지므로 일반 학생은 지우지 않는다. */
    canDeleteChannel(channel) {
      if (!channel || (channel.type !== "dm" && channel.type !== "group")) return false;
      if (channel.type === "dm" && this.roleKind(this.me()) === "student") return false;
      return true;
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
    /* 메시지를 쓸 수 있는 사람 — 승인된 재학생과 선생님.
       일반 학생은 선생님과의 1:1 대화만 열 수 있다(학생끼리 대화는 없다). */
    canChat() {
      return this.isCouncilMember() || this.isTeacher() || this.isRegularStudent();
    },
    /* 일반 학생 계정 — 학생회 소속도 선생님도 아닌 승인된 재학생 */
    isRegularStudent(user) {
      const u = user || this.me();
      return !!u && u.status === "approved" && this.roleKind(u) === "student";
    },
    /* 1:1 대화의 참여자 중 선생님 — 일반 학생이 열 수 있는 유일한 대화다.
       보는 사람이 아니라 방 자체를 보므로 양쪽에서 같은 답이 나온다. */
    teacherOfDm(channel) {
      if (!channel) return null;
      const ids = this.participants(channel);
      if (ids.length !== 2) return null;
      return ids.map((id) => this.user(id)).find((u) => u && u.role === "teacher") || null;
    },
    /* 선생님이 학생 1:1 메시지 받기를 꺼 두었는가 — 기본은 받는다. */
    acceptsStudentDm(user) {
      const u = user || this.me();
      return !!u && u.studentDmOff !== true;
    },
    /* 선생님 본인 설정 — 켜고 끄면 내 계정 문서에만 남는다. */
    setStudentDmAccept(on) {
      const me = this.me();
      if (!me || me.role !== "teacher") return this.acceptsStudentDm();
      const off = !on;
      state.users = state.users.map((u) => (u.id === me.id ? Object.assign({}, u, { studentDmOff: off }) : u));
      this.save();
      return !!on;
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
      if (channel.type === "all") {
        const list = this.approvedUsers();
        /* 「학생만 톡」(studentsOnly) — 선생님도, 일반 학생도 구성원이 아니다. 학생회 임원만.
           「전체 톡」 — 학생회 임원 + 선생님. 승인된 일반 학생은 두 방 어느 쪽에도 넣지 않는다.
           (일반 학생 손영주가 「학생만 톡」 참여 인원에 뜨던 문제, 2026-12-14) */
        return channel.studentsOnly
          ? list.filter((u) => this.roleKind(u) === "council")
          : list.filter((u) => this.roleKind(u) !== "student");
      }
      if (channel.type === "dept") return this.usersInDept(channel.deptId);
      return this.participants(channel).map((id) => this.user(id)).filter(Boolean);
    },
    /* 대화 상대 후보 — 학생회 임원·선생님(나 제외). 일반 학생은 들어가지 않는다.
       일반 학생이 대화를 열 수 있는 상대는 선생님뿐이다(학생끼리는 열 수 없다). */
    chatCandidates() {
      const me = this.me();
      if (this.isRegularStudent()) {
        return this.approvedUsers().filter((u) => u.id !== me?.id && u.role === "teacher");
      }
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
      /* 일반 학생은 선생님과만 새 대화를 열 수 있다 — 학생끼리 1:1 은 만들지 않는다. */
      if (this.roleKind(me) === "student") {
        if (other.role !== "teacher") return null;
        if (!this.acceptsStudentDm(other)) return null;
      }
      const teacher = [me, other].find((u) => u && u.role === "teacher");
      const ch = {
        id: "dm-" + U.uid("x").replace(/^x/, ""),
        name: other.name,
        type: "dm",
        participantIds: [me.id, other.id],
        desc: "1:1 메시지",
        createdBy: me.id,
        createdAt: new Date().toISOString(),
      };
      /* 보안 규칙이 ‘학생 ↔ 선생님 방’인지 확인할 때 쓰는 값 */
      if (teacher) ch.teacherId = teacher.id;
      state.channels.push(ch);
      state.messages[ch.id] = state.messages[ch.id] || [];
      this.save();
      return ch;
    },
    createGroup(name, memberIds) {
      const me = this.me();
      const title = String(name || "").trim();
      if (!me || !title) return null;
      /* 일반 학생은 그룹방을 만들지 않는다 — 선생님과의 1:1 뿐이다. */
      if (this.isRegularStudent()) return null;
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
    /* 시간표에 보여 줄 학급 — ① 이 화면에서 잠깐 고른 학급 ② 내 학번의 학급 ③ 1학년 1반.
       학생에게 ①은 저장되지 않는다. 시간표 화면은 들어올 때마다 본인 학번의 학급
       (20328 → 2학년 3반)으로 열리고, 친구 반을 골라 본 것은 그 화면에서만 유효하다.
       학번이 없는 계정(비로그인·선생님)은 예전처럼 이 기기에 남긴 선택을 쓴다. */
    timetablePref() {
      const mine = this.timetableMine();
      if (mine) return this.timetablePick() || mine;
      const saved = readTtPref();
      if (saved) return { grade: saved.grade, cls: saved.cls };
      return { grade: 1, cls: 1 };
    },
    /* 이 화면에서 잠깐 고른 학급(친구 반 조회) — 없으면 null.
       학번이 바뀌었거나 다른 학생이 로그인했으면 버린다. */
    timetablePick() {
      const mine = this.timetableMine();
      if (!mine || !ttPickSession) return null;
      if (ttPickSession.studentId !== this.myStudentId()) {
        ttPickSession = null;
        return null;
      }
      if (ttPickSession.grade === mine.grade && ttPickSession.cls === mine.cls) return null;
      return { grade: ttPickSession.grade, cls: ttPickSession.cls };
    },
    /* 내 반으로 — 잠깐 고른 학급을 버리고 본인 학번의 학급으로 돌아간다 */
    clearTimetablePick() {
      ttPickSession = null;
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
      /* 학생 — 저장하지 않고 이 화면에서만 바뀐다(나갔다 들어오면 다시 내 반). */
      const mine = this.timetableMine();
      if (mine) {
        ttPickSession = g === mine.grade && c === mine.cls
          ? null
          : { grade: g, cls: c, studentId: this.myStudentId() };
        return { grade: g, cls: c };
      }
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
      /* 명렬표는 이 명시적 저장 때만 Firestore(v2_roster/main)에 쓴다 —
         평범한 save() 의 flush 가 명렬표를 임의로 쓰지 않는다. */
      if (S.db && S.db.requestWrite) S.db.requestWrite("roster");
      else this.save();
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
