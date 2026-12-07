/* ============================================================
   SGMS v2 — store
   브라우저 localStorage에 저장되는 데모 상태.
   Firebase 연동 시 js/integrations/firebase-adapter.js 의 같은 이름
   함수들로 교체할 수 있도록 화면은 이 모듈만 바라본다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const KEY = "sgms.v2.prototype";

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

  let memoryFallback = null;

  function readSaved() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return memoryFallback;
    }
  }
  function writeSaved(obj) {
    memoryFallback = obj;
    try {
      localStorage.setItem(KEY, JSON.stringify(obj));
    } catch (e) {
      /* file:// 등 저장이 막힌 환경에서는 메모리에만 유지 */
    }
  }

  const state = (function () {
    const saved = readSaved();
    if (saved && saved.version === S.seed().version && saved.users && saved.departments) {
      /* 이전 버전에서 저장된 데모 상태에 없는 새 항목만 채워 넣는다.
         로그인·기록 같은 기존 저장값은 건드리지 않는다. */
      const needsOrders = !saved.budget || !Array.isArray(saved.budget.orderReports);
      /* 학생회 일정: 기존 SGMS에서 옮긴 실제 일정으로 한 번 갱신한다.
         (이미 저장된 로그인·기록·학급 선택은 그대로 둔다.) */
      const freshMeta = S.seed().meta;
      const needsSchedule = !saved.meta || saved.meta.scheduleImport !== freshMeta.scheduleImport;
      /* 역할 표기 변경: 저장된 데모 상태의 '창립자'를 선도부장으로 한 번 바꾼다. */
      const needsLeader = !saved.meta || saved.meta.leaderRoles !== "2026-12-07";
      /* 부서 도구 개편(2026-12-07b): 회의록·준비물 체크·주문 보고서↔기획안 연결 */
      const needsFeaturePack = !saved.meta || saved.meta.featurePack !== "2026-12-07b";
      /* 급식선도 A~H조 2주 단위 고정 편성(2026-12-07d): 조 8개 + 선도 기록 화면 데이터 */
      const needsDutyTeams = !saved.meta || saved.meta.dutyTeams !== "2026-12-07d";
      /* 회장단 부서 신설(2026-12-07e): 전교회장·전교부회장 소속 + #회장단 채널 + 회장단 회의록 */
      const needsExec = !saved.meta || saved.meta.execDept !== "2026-12-07e";
      /* 인권부 FAQ 개편(2026-12-07f): 질문·답변·분류·수정일을 갖춘 FAQ */
      const needsFaq = !saved.meta || saved.meta.faqPack !== "2026-12-07f";
      /* 체육부 진행 보고서(2026-12-07g) */
      const needsSportsReport = !saved.meta || saved.meta.sportsReport !== "2026-12-07g";
      if (!Array.isArray(saved.schoolFeed) || !saved.schoolSite || needsOrders || needsSchedule || needsLeader || needsFeaturePack || needsDutyTeams || needsExec || needsFaq || needsSportsReport) {
        const fresh = S.seed();
        if (!Array.isArray(saved.schoolFeed)) saved.schoolFeed = fresh.schoolFeed;
        if (!saved.schoolSite) saved.schoolSite = fresh.schoolSite;
        if (needsOrders) {
          saved.budget = saved.budget || fresh.budget;
          saved.budget.orderReports = fresh.budget.orderReports;
        }
        if (needsSchedule) {
          saved.events = fresh.events;
          saved.meta = { ...(saved.meta || {}), scheduleImport: fresh.meta.scheduleImport };
        }
        if (needsLeader) {
          saved.users = (saved.users || []).map((u) => {
            if (u.role !== "founder") return u;
            const position = String(u.position || "").replace(/^창립자\s*·\s*/, "") || "선도부장";
            return { ...u, role: "member", position };
          });
          saved.meta = { ...(saved.meta || {}), leaderRoles: "2026-12-07" };
        }
        if (needsFeaturePack) {
          const freshPack = S.seed();
          saved.arts = saved.arts || freshPack.arts;
          if (!Array.isArray(saved.arts.minutes)) saved.arts.minutes = freshPack.arts.minutes;
          saved.sports = saved.sports || freshPack.sports;
          if (!Array.isArray(saved.sports.checklist)) saved.sports.checklist = freshPack.sports.checklist;
          saved.budget = saved.budget || freshPack.budget;
          if (Array.isArray(saved.budget.orderReports)) {
            saved.budget.orderReports = saved.budget.orderReports.map((r) => ({
              ...r,
              proposalId:
                r.proposalId !== undefined
                  ? r.proposalId
                  : (freshPack.budget.orderReports.find((x) => x.id === r.id) || {}).proposalId || null,
            }));
          }
          if (saved.planning && Array.isArray(saved.planning.proposals)) {
            if (!saved.planning.proposals.some((p) => p.id === "pl6")) {
              saved.planning.proposals = [
                ...saved.planning.proposals,
                ...freshPack.planning.proposals.filter((p) => p.id === "pl6"),
              ];
            }
          }
          saved.meta = { ...(saved.meta || {}), featurePack: "2026-12-07b" };
        }
        if (needsDutyTeams) {
          /* 이전 조 편성(A~D 4개)은 그대로 살리고, 새로 생긴 조(E~H)와 선도 기록만 채운다. */
          const freshSeondo = S.seed().seondo;
          const freshDuty = freshSeondo.duty;
          const prev = (saved.seondo && saved.seondo.duty) || {};
          const prevLunch = prev.lunch || {};
          const oldMembers = prevLunch.members || {};
          const rosters = {};
          freshDuty.lunch.teams.forEach((team) => {
            rosters[team] = Array.isArray(prevLunch.rosters && prevLunch.rosters[team]) ? prevLunch.rosters[team] : [];
          });
          const empty = !Object.keys(rosters).some((team) => rosters[team].length);
          if (empty) {
            Object.keys(oldMembers).forEach((ymd) => {
              const team = lunchTeamFor(ymd, freshDuty.lunch);
              if (team && !rosters[team].length && Array.isArray(oldMembers[ymd])) rosters[team] = oldMembers[ymd];
            });
          }
          saved.seondo = saved.seondo || {};
          saved.seondo.duty = {
            ...freshDuty,
            ...prev,
            lunch: { ...freshDuty.lunch, ...prevLunch, rosters, rostersSavedAt: prevLunch.rostersSavedAt || null },
          };
          delete saved.seondo.duty.lunch.members;
          if (!saved.seondo.lunchCounts) saved.seondo.lunchCounts = freshSeondo.lunchCounts;
          if (!Array.isArray(saved.seondo.morningRecords)) saved.seondo.morningRecords = freshSeondo.morningRecords;
          saved.meta = { ...(saved.meta || {}), dutyTeams: "2026-12-07d" };
        }
        if (needsExec) {
          const freshExec = S.seed();
          const execDept = freshExec.departments.find((d) => d.id === "exec");
          saved.departments = saved.departments || [];
          if (execDept && !saved.departments.some((d) => d.id === "exec")) {
            saved.departments = [execDept, ...saved.departments];
          }
          /* 전교회장·전교부회장은 회장단 부서로 옮긴다(전출자 포함 — 명단에는 남아 있다). */
          saved.users = (saved.users || []).map((u) =>
            ["president", "vice"].includes(u.role) ? { ...u, deptId: "exec" } : u
          );
          saved.channels = saved.channels || [];
          if (!saved.channels.some((c) => c.id === "dept-exec")) {
            saved.channels.push({ id: "dept-exec", name: "회장단", type: "dept", deptId: "exec", desc: "회장단 업무 채널" });
          }
          saved.messages = saved.messages || {};
          if (!Array.isArray(saved.messages["dept-exec"])) {
            saved.messages["dept-exec"] = (freshExec.messages || {})["dept-exec"] || [];
          }
          if (!saved.exec || !Array.isArray(saved.exec.minutes)) {
            saved.exec = { ...(saved.exec || {}), minutes: (freshExec.exec && freshExec.exec.minutes) || [] };
          }
          saved.meta = { ...(saved.meta || {}), execDept: "2026-12-07e" };
        }
        if (needsFaq) {
          const freshFaq = S.seed();
          saved.rights = saved.rights || {};
          /* 이전 FAQ는 질문만 있었으므로 답변·분류가 있는 새 목록으로 한 번 바꿗다. */
          saved.rights.faqs = (freshFaq.rights && freshFaq.rights.faqs) || [];
          saved.meta = { ...(saved.meta || {}), faqPack: "2026-12-07f" };
        }
        if (needsSportsReport) {
          const freshSports = S.seed();
          saved.sports = saved.sports || {};
          if (!Array.isArray(saved.sports.reports)) {
            saved.sports.reports = (freshSports.sports && freshSports.sports.reports) || [];
          }
          saved.meta = { ...(saved.meta || {}), sportsReport: "2026-12-07g" };
        }
        writeSaved(saved);
      }
      return saved;
    }
    return S.seed();
  })();

  /* 예전 1:1 채널(dm-u2 등)에는 상대 id만 적혀 있다. 참여자 배열을 채워
     당사자에게만 보이고, 화면에서 상대 이름을 찾을 수 있게 한다. */
  state.channels.forEach((c) => {
    if (c.type === "dm" && !Array.isArray(c.participantIds)) {
      c.participantIds = ["u1", c.userId].filter(Boolean);
    }
  });

  /* ── 시간표 학급 선택 (이 기기에 저장) ─────────────────
     데모 상태(sgms.v2.prototype)와 따로 저장해, 학급을 바꿔도
     저장된 기록·로그인 상태를 다시 쓰지 않는다. */
  const TT_KEY = "smhs-plus.tt-class";
  const CLASS_LIMITS = { grades: [1, 2, 3], classes: [1, 2, 3, 4, 5, 6] };

  function parseClassLabel(label) {
    const m = /(\d)\s*학년\s*(\d)\s*반/.exec(String(label || ""));
    return m ? { grade: Number(m[1]), cls: Number(m[2]) } : null;
  }

  function readTtPref() {
    try {
      const raw = localStorage.getItem(TT_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      const grade = Number(p && p.grade);
      const cls = Number(p && p.cls);
      if (CLASS_LIMITS.grades.includes(grade) && CLASS_LIMITS.classes.includes(cls)) {
        return { grade, cls };
      }
    } catch (e) {
      /* 저장값이 없거나 망가졌으면 기본값을 쓴다. */
    }
    return null;
  }

  S.store = {
    state,
    save() {
      writeSaved(state);
    },
    reset() {
      const fresh = S.seed();
      Object.keys(state).forEach((k) => delete state[k]);
      Object.assign(state, fresh);
      writeSaved(state);
    },

    /* ── 세션 ─────────────────────────────────────────── */
    me() {
      const id = state.session?.userId;
      return id ? state.users.find((u) => u.id === id) || null : null;
    },
    login(userId) {
      state.session = state.session || {};
      state.session.userId = userId;
      this.save();
    },
    logout() {
      state.session = state.session || {};
      state.session.userId = null;
      this.save();
    },
    apply(payload) {
      const id = "u-" + U.uid("").replace(/^-/, "");
      const requested = payload.deptId || null;
      const user = {
        id,
        name: payload.name,
        studentId: payload.studentId,
        email: payload.email,
        role: "member",
        position: "",
        deptId: null,
        requestedDept: requested,
        signupRole: requested ? "council" : "student",
        status: "pending",
        verified: false,
        verification: payload.verification || null,
        appliedAt: new Date().toISOString(),
        note: payload.note || "",
        lastActive: new Date().toISOString(),
      };
      state.users.push(user);
      state.session.userId = id;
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
    /* 승인 권한 — 전교회장 · 7개 부서장(부장단) · 선생님.
       차장·임원·일반 학생은 승인할 수 없다. */
    canApprove() {
      const me = this.me();
      if (!me || me.status !== "approved" || me.transferred) return false;
      return me.role === "president" || me.role === "teacher" || this.isDeptHead(me);
    },
    /* 부서장(부장)인지 — 부서의 leadId와 내 id가 같은지로 판단한다. */
    isDeptHead(user) {
      const u = user || this.me();
      if (!u || !u.deptId) return false;
      const d = this.dept(u.deptId);
      return !!(d && d.leadId === u.id);
    },
    /* 부장단(전교회장 포함) — 승인·전체 열람을 함께 쓰는 운영진 */
    isLeader(user) {
      const u = user || this.me();
      if (!u) return false;
      return u.role === "president" || this.isDeptHead(u);
    },
    /* 화면에 보여 줄 권한 이름 */
    leaderLabel(user) {
      const u = user || this.me();
      if (!u) return "—";
      if (u.role === "teacher") return "교사";
      if (u.role === "president") return "전교회장";
      if (this.isDeptHead(u)) return "부장단";
      if (u.role === "vice") return "전교부회장";
      return "임원";
    },
    isCouncilMember() {
      const me = this.me();
      if (!me || me.status !== "approved" || me.verified !== true || me.transferred) return false;
      return !!me.deptId || ["president", "vice", "teacher"].includes(me.role);
    },
    /* 회장단(전교회장·전교부회장) — 학생회 최고 관리자.
       부서를 가리지 않고 모든 부서의 화면과 제출물을 본다. */
    isExecOfficer(user) {
      const u = user || this.me();
      if (!u || u.transferred) return false;
      if (u.role === "president" || u.role === "vice") return true;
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
      return me.role === "president" || me.role === "teacher" || me.deptId === "rights";
    },
    isTeacher() {
      return this.me()?.role === "teacher";
    },
    isReadOnly() {
      return state.meta.viewYear !== state.meta.currentYear;
    },
    roleLabel(role) {
      return {
        president: "전교회장",
        vice: "전교부회장",
        teacher: "교사",
        member: "임원",
      }[role] || "구성원";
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
    /* 부서 대표의 직함 — 회장단은 부서장이 아니라 전교회장이 맡는다. */
    leadTitle(deptId) {
      return deptId === "exec" ? "전교회장" : "부장";
    },
    user(id) {
      return state.users.find((u) => u.id === id) || null;
    },
    pendingUsers() {
      return state.users.filter((u) => u.status === "pending");
    },
    approvedUsers() {
      return state.users.filter((u) => u.status === "approved" && !u.transferred);
    },
    /* 학생회 명단(전출자 포함) — 구성원 화면에서 전출 표시를 위해 */
    councilMembers() {
      return state.users.filter(
        (u) => u.status === "approved" && u.role !== "teacher" &&
          (!!u.deptId || ["president", "vice"].includes(u.role))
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
    channel(id) {
      return state.channels.find((c) => c.id === id) || null;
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
    umbrellaStats() {
      const list = state.seondo.umbrellas;
      return {
        total: list.length,
        free: list.filter((u) => u.status === "free").length,
        rented: list.filter((u) => u.status === "rent").length,
        overdue: list.filter((u) => u.overdue > 0).length,
      };
    },
    umbrellaOf(studentId) {
      return state.seondo.umbrellas.find(
        (u) => u.status === "rent" && u.studentId === String(studentId)
      ) || null;
    },
    rentUmbrella(studentId, name) {
      const free = state.seondo.umbrellas.find((u) => u.status === "free");
      if (!free) return { ok: false, reason: "대여 가능한 우산이 없습니다." };
      const due = U.day(1);
      Object.assign(free, {
        status: "rent",
        studentId: String(studentId),
        name,
        due: U.ymd(due),
        overdue: 0,
      });
      this.save();
      return { ok: true, umbrella: free };
    },
    returnUmbrellaOf(studentId) {
      const u = this.umbrellaOf(studentId);
      if (!u) return { ok: false, reason: "대여 중인 우산이 없습니다." };
      const overdue = Math.max(0, Math.round((U.startOfDay(new Date()) - U.startOfDay(u.due)) / U.DAY));
      this.returnUmbrella(u.number);
      return { ok: true, umbrella: u, overdue };
    },
    penaltyOf(studentId) {
      const id = String(studentId || "").trim();
      const name = this.nameOf(id);
      if (!name) return null;
      const records = state.seondo.records.filter((r) => r.studentId === id);
      return {
        name,
        studentId: id,
        lunch: U.sum(records.filter((r) => r.type === "급식"), (r) => r.count),
        morning: U.sum(records.filter((r) => r.type === "아침"), (r) => r.count),
        points: U.sum(records, (r) => r.points),
        records: records.slice(0, 6),
      };
    },
    addAsk({ category, question, grade }) {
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
    approve(id, { deptId, position, role, verifyOnly = false }) {
      const u = this.user(id);
      if (!u) return null;
      u.status = "approved";
      u.verified = true;
      if (verifyOnly) {
        u.deptId = null;
        u.position = "학생";
        u.role = "member";
      } else {
        u.deptId = deptId || u.requestedDept || null;
        /* 직책은 부서의 부장·차장뿐이다. 승인 창에서 고른 직책에 부서 이름을 붙인다. */
        u.position = `${this.dept(u.deptId)?.name || ""} ${position || "차장"}`.trim();
        u.role = role === "vice" ? "vice" : "member";
      }
      u.joinedAt = U.ymd(new Date());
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
      this.save();
      return u;
    },
    updateUser(id, patch) {
      const u = this.user(id);
      if (!u) return;
      Object.assign(u, patch);
      this.save();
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
    /* 벌점 부여 — 2회당 1점, 남는 횟수는 2로 나눈 나머지 */
    lunchGrant(studentId) {
      const id = String(studentId || "").trim();
      const cur = (state.seondo.lunchCounts || {})[id];
      if (!cur) return { ok: false, reason: "목록에 없는 학생이에요." };
      const count = cur.count || 0;
      const penalty = Math.floor(count / 2);
      if (penalty === 0) return { ok: false, reason: "벌점이 아직 없어요. 2회 이상이어야 1점입니다." };
      const remain = count % 2;
      const name = cur.studentName;
      if (remain === 0) delete state.seondo.lunchCounts[id];
      else {
        cur.count = remain;
        cur.lastAt = new Date().toISOString();
      }
      this.save();
      return { ok: true, penalty, remain, name };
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
      if (!Number.isFinite(pts) || pts < 0) return { ok: false, reason: "점수를 확인해 주세요." };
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

    returnUmbrella(number) {
      const u = state.seondo.umbrellas.find((x) => x.number === number);
      if (!u) return;
      Object.assign(u, { status: "free", studentId: null, name: null, due: null, overdue: 0 });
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
    setAskStatus(id, status) {
      const a = state.rights.asks.find((x) => x.id === id);
      if (a) {
        a.status = status;
        this.save();
      }
    },

    /* ── 홍보부 ───────────────────────────────────────── */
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
    advanceVideo(id) {
      const order = ["plan", "edit", "thumb", "upload"];
      const v = state.promo.videos.find((x) => x.id === id);
      if (!v) return;
      const i = order.indexOf(v.stage);
      v.stage = order[Math.min(order.length - 1, i + 1)];
      this.save();
    },

    /* ── 총무부 ───────────────────────────────────────── */
    budgetEvent(id) {
      return state.budget.events.find((e) => e.id === id) || null;
    },
    addBudgetItem(eventId, { label, unit, qty }) {
      const ev = this.budgetEvent(eventId);
      if (!ev) return;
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
      const item = ev?.items.find((i) => i.id === itemId);
      if (!item) return;
      item.spent = !item.spent;
      this.save();
    },
    itemAmount(i) {
      return (Number(i.unit) || 0) * (Number(i.qty) || 0);
    },
    eventSpent(ev) {
      return U.sum(ev.items.filter((i) => i.spent), (i) => this.itemAmount(i));
    },
    eventPlanned(ev) {
      return U.sum(ev.items, (i) => this.itemAmount(i));
    },
    budgetSpent() {
      return U.sum(state.budget.events, (e) => this.eventSpent(e));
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
    /* ── 공지 작성 (학생회·선생님) ───────────────────────── */
    addNotice({ title, body, deptId = null, type = "공지", pinned = false }) {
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
      };
      state.studentNotices.unshift(notice);
      this.save();
      return notice;
    },

    /* ── 총무부 · 물품 주문 보고서 ───────────────────────────
       실제 엑셀 서식 「{행사명} 물품 주문 보고서」 한 장을 그대로 다룬다.
       행사마다 보고서를 따로 두고, 각 보고서는 9개 열의 항목 목록을 갖는다. */
    orderReports() {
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
        teacher: String(payload.teacher || "김민수").trim(),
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
      rep.feedback = rep.feedback || [];
      rep.feedback.push({ byId: this.me()?.id, text: String(text || "").trim(), at: rep.reviewedAt, decision });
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

    /* ── 문예부 ───────────────────────────────────────── */
    poster(id) {
      return state.arts.posters.find((p) => p.id === id) || null;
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
      state.arts.posters.unshift(poster);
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
      return state.arts.posters.filter((p) => p.status === "pending");
    },
    removePoster(id) {
      state.arts.posters = state.arts.posters.filter((p) => p.id !== id);
      this.save();
    },

    /* ── 회의록 (문예부 · 회장단) ─────────────────────── */
    /* kind: "arts"(문예부) | "exec"(회장단). 회의록은 같은 형식을 쓴다. */
    minutesOf(kind) {
      if (kind === "exec") {
        state.exec = state.exec || {};
        if (!Array.isArray(state.exec.minutes)) state.exec.minutes = [];
        return state.exec.minutes;
      }
      if (!Array.isArray(state.arts.minutes)) state.arts.minutes = [];
      return state.arts.minutes;
    },
    addMinuteOf(kind, payload = {}) {
      const m = {
        id: U.uid(kind === "exec" ? "em" : "mn"),
        date: payload.date || U.ymd(new Date()),
        attendees: String(payload.attendees || "").trim(),
        agenda: String(payload.agenda || "").trim(),
        decisions: String(payload.decisions || "").trim(),
        nextSteps: String(payload.nextSteps || "").trim(),
        authorId: this.me()?.id || null,
        createdAt: new Date().toISOString(),
      };
      this.minutesOf(kind).unshift(m);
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
      if (kind === "exec") {
        if (state.exec) state.exec.minutes = this.minutesOf("exec").filter((m) => m.id !== id);
      } else {
        state.arts.minutes = this.minutesOf("arts").filter((m) => m.id !== id);
      }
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
    addProposal({ title, template }) {
      const templates = {
        sports: "개회식 → 종목별 경기 → 시상",
        concert: "오프닝 → 공연 → 마무리 영상",
        campaign: "설문 → 배포 → 전시",
        welcome: "학교 소개 → 부서 부스 → 마무리",
      };
      const p = {
        id: U.uid("pl"),
        title: title || "새 기획서",
        status: "draft",
        ownerId: this.me()?.id,
        deptId: this.me()?.deptId || "planning",
        eventDate: U.ymd(U.addDays(new Date(), 30)),
        endDate: U.ymd(U.addDays(new Date(), 30)),
        place: "",
        teacher: "김민수",
        writtenAt: new Date().toISOString(),
        summary: "",
        updatedAt: new Date().toISOString(),
        submittedAt: null,
        linked: { budgetEventId: null, posterId: null, postId: null },
        sections: {
          purpose: "",
          overview: "",
          program: templates[template] || "",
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
    reviewProposal(id, decision, text) {
      const p = this.proposal(id);
      if (!p) return;
      p.status = decision === "approved" ? "approved" : "revision";
      p.feedback = p.feedback || [];
      p.feedback.push({
        byId: this.me()?.id,
        text,
        at: new Date().toISOString(),
        decision,
      });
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
    personalUpcoming(limit = 3) {
      return [...state.personalEvents]
        .filter((e) => !e.done && new Date(e.date) >= U.startOfDay(new Date()))
        .sort((a, b) => new Date(a.date) - new Date(b.date))
        .slice(0, limit);
    },

    /* ── 익명 커뮤니티 ────────────────────────────────── */
    addCommunityPost({ category, body, title }) {
      const post = {
        id: U.uid("cm"),
        category: category || "자유",
        nick: "익명 " + String(10 + Math.floor(Math.random() * 90)),
        title: title || String(body).split("\n")[0].slice(0, 44),
        body,
        at: new Date().toISOString(),
        likes: 0,
        liked: false,
        views: 0,
        bookmarked: false,
        reports: 0,
        comments: [],
        mine: true,
      };
      state.community.posts.unshift(post);
      this.save();
      return post;
    },
    toggleLike(id) {
      const p = state.community.posts.find((x) => x.id === id);
      if (!p) return;
      p.liked = !p.liked;
      p.likes += p.liked ? 1 : -1;
      this.save();
    },
    addComment(postId, body, opts = {}) {
      const p = state.community.posts.find((x) => x.id === postId);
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
      return state.community.posts.find((x) => x.id === id) || null;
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
      p.bookmarked = !p.bookmarked;
      this.save();
      return p.bookmarked;
    },
    hidePost(id) {
      const p = this.post(id);
      if (!p) return null;
      p.hiddenByMe = true;
      this.save();
      return p;
    },
    unhidePost(id) {
      const p = this.post(id);
      if (p) p.hiddenByMe = false;
      this.save();
    },
    blockedNicks() {
      state.community.blocked = state.community.blocked || [];
      return state.community.blocked;
    },
    isBlocked(nick) {
      return this.blockedNicks().includes(nick);
    },
    blockNick(nick) {
      const list = this.blockedNicks();
      if (!list.includes(nick)) list.push(nick);
      this.save();
    },
    unblockNick(nick) {
      state.community.blocked = this.blockedNicks().filter((n) => n !== nick);
      this.save();
    },
    visiblePosts() {
      const blocked = this.blockedNicks();
      return state.community.posts.filter((p) => !p.hiddenByMe && !blocked.includes(p.nick));
    },
    reportComment(postId, commentId, reason) {
      const post = state.community.posts.find((x) => x.id === postId);
      const c = post?.comments.find((x) => x.id === commentId);
      if (!c) return;
      c.reports = (c.reports || 0) + 1;
      c.lastReport = reason;
      c.hidden = c.reports >= 3;
      this.save();
      return c;
    },
    moderateComment(postId, commentId, action) {
      const post = state.community.posts.find((x) => x.id === postId);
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
      const p = state.community.posts.find((x) => x.id === id);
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
    /* 대화 상대 후보 — 학생회 임원·선생님(나 제외) */
    chatCandidates() {
      const me = this.me();
      return this.approvedUsers().filter(
        (u) => u.id !== me?.id && (u.role === "teacher" || !!u.deptId || ["president", "vice"].includes(u.role))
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
      const words = [...U.PROFANITY, ...(state.community.bannedWords || [])];
      let hit = false;
      let out = String(text || "");
      words.forEach((word) => {
        if (!word) return;
        const re = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
        if (re.test(out)) {
          hit = true;
          out = out.replace(re, (m) => m[0] + "*".repeat(Math.max(1, m.length - 1)));
        }
      });
      return { text: out, hit };
    },
    moderatePost(id, action) {
      const p = state.community.posts.find((x) => x.id === id);
      if (!p) return;
      if (action === "hide") p.hidden = true;
      if (action === "show") { p.hidden = false; p.reports = 0; }
      if (action === "delete") state.community.posts = state.community.posts.filter((x) => x.id !== id);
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

    /* ── 시간표 학급 선택 ─────────────────────────────── */
    timetableDemo() {
      return parseClassLabel(state.timetable?.className) || { grade: 2, cls: 3 };
    },
    timetableMine() {
      return parseClassLabel(state.student?.className) || this.timetableDemo();
    },
    timetablePref() {
      return readTtPref() || this.timetableMine();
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
        localStorage.setItem(TT_KEY, JSON.stringify({ grade: g, cls: c }));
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
    /* 급식선도 A~H조 고정 편성 — 날짜가 아니라 조 단위로 저장한다.
       한 번 저장하면 선도부가 바꿀 때까지 모든 주에 그대로 쓰인다. */
    dutyLunch() {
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
      return ids.filter((id) => state.users.some((u) => u.id === id)).slice(0, lunch.perDay || 2);
    },
    setDutyRoster(team, ids) {
      const lunch = this.dutyLunch();
      const max = lunch.perDay || 2;
      const known = new Set(state.users.map((u) => u.id));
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
        { id: "order", label: "예산 보고서" },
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
          download: "sports", print: true, href: "#/dept/sports/report",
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
        const [label, phase, tone] = this.submissionStatus("order", pr ? pr.status : "draft");
        const total = this.orderReportTotal(r);
        out.push({
          key: "order:" + r.id, kind: "order", kindLabel: "예산 보고서", id: r.id,
          deptId: "budget", title: this.orderTitle(r),
          ownerId: null, status: pr ? pr.status : "draft", statusLabel: label, phase, tone,
          at: r.updatedAt || r.createdAt, submitted: !!pr && pr.status !== "draft",
          note: pr ? `연결 기획안 · ${pr.title}` : "기획안에 연결되지 않은 예산안",
          meta: [`품목 ${(r.rows || []).length}개`, `${U.won(total)}원`],
          download: "order", print: true, href: "#/dept/budget/workspace",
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
