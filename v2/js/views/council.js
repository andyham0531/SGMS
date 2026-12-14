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

  function monthCursor() {
    if (!S.ui.csMonth) {
      const now = new Date();
      S.ui.csMonth = { year: now.getFullYear(), month: now.getMonth() };
    }
    return S.ui.csMonth;
  }

  /* 날짜 창 — 통합 일정 창(학사일정 · 학생회 일정 + 등록·수정·삭제)으로 넘긴다. */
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
        sub: "학사일정(학교 기본) 위에 학생회 일정을 얹어 함께 봅니다. 학생회 일정만 추가·수정·삭제할 수 있어요.",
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
            const total = items.length + schoolItems.length;
            const shown = [];
            if (schoolItems.length) shown.push({ kind: "school", e: schoolItems[0] });
            items.slice(0, Math.max(0, 2 - shown.length)).forEach((e) => shown.push({ kind: "council", e }));
            return h`
              <button class="cal-cell ${inMonth ? "" : "is-out"} ${isToday ? "is-today" : ""} ${total ? "has-event" : ""} ${schoolItems.length ? "has-school" : ""}"
                data-action="cs-day" data-arg="${key}" aria-label="${date.getMonth() + 1}월 ${date.getDate()}일 · 학사 ${schoolItems.length}건 · 학생회 ${items.length}건">
                <span class="cal-d ${wd === 0 ? "sun" : wd === 6 ? "sat" : ""}">${date.getDate()}</span>
                ${shown.map(({ kind, e }) => (kind === "school"
                  ? h`<span class="cal-chip is-school" title="학사일정 · ${e.title}">${e.title}</span>`
                  : h`<span class="cal-chip ${e.place ? "" : "is-plain"}" title="학생회 일정 · ${e.title}">${e.title}</span>`))}
                ${total > shown.length ? h`<span class="cal-more">+${total - shown.length}</span>` : ""}
              </button>`;
          })}
        </div>
        <div class="cal-legend">
          <span><i class="lg-dot is-school"></i>학사일정</span>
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

  /* 오늘 내 할 일 — 오늘 내가 아침·급식 선도 당번인지, 운영에서 처리할 건이 몇 건인지
     한 카드에 모은다(2026-12-14 학생회 홈 다이어트). 아래 두 줄은 오늘의 당번,
     그 다음 줄들이 결재·승인 대기다 — 누를 곳에만 화살표를 단다. */
  function todayTodoCard({ me, pendingCount, docCount, plan }) {
    const morning = plan.morning;
    const lunch = plan.lunch;
    const myMorning = morning.leaders.some((u) => u.id === me.id);
    const myLunch = lunch.members.some((u) => u.id === me.id);
    const canApprove = store.canApprove();
    const canDocs = store.canViewAll();
    const nextMonday = `${U.dateLabel(plan.nextMonday)} (월)`;
    const nextLunch = plan.nextServing;
    const nextLunchLabel = nextLunch
      ? `${Number(nextLunch.date.slice(5, 7))}/${Number(nextLunch.date.slice(8, 10))} ${nextLunch.pair}`
      : "다음 수업일";
    const myDuty = (morning.active && myMorning ? 1 : 0) + (lunch.serving && myLunch ? 1 : 0);
    const wait = (canApprove ? pendingCount : 0) + (canDocs ? docCount : 0);
    const total = myDuty + wait;

    const morningState = morning.active ? (myMorning ? "내가 섭니다" : "선도부 당번") : "월요일";
    const lunchWho = lunch.members.length
      ? lunch.members.map((m) => m.name).join(" · ")
      : lunch.grade + "학년 2명";
    const lunchState = lunch.serving ? (myLunch ? "내가 섭니다" : "다른 조") : "오늘 없음";

    return h`
      <section class="card ch-todo" aria-label="오늘 내 할 일">
        <div class="ch-todo-head">
          <div class="ch-todo-headtext">
            <h2 class="ch-todo-title">오늘 내 할 일</h2>
            <div class="ch-todo-sub">${U.dateFull(new Date())} · ${plan.week.grade}학년 주</div>
          </div>
          <span class="ch-todo-badge ${total ? "is-due" : ""}">${total ? total + "건" : "없음"}</span>
        </div>
        <div class="ch-todo-list">
          <div class="ch-todo-row ${morning.active && myMorning ? "is-on" : ""}">
            <span class="ch-todo-ic is-sun">${icon("sun")}</span>
            <span class="ch-todo-body">
              <span class="ch-todo-t">아침선도</span>
              <span class="ch-todo-m">${morning.active
                ? `${morning.start} – ${morning.end} · ${morning.place}`
                : `다음 ${nextMonday} · ${morning.start} – ${morning.end}`}</span>
            </span>
            <span class="ch-todo-state ${morning.active && myMorning ? "is-on" : ""}">${morningState}</span>
          </div>
          <div class="ch-todo-row ${lunch.serving && myLunch ? "is-on" : ""}">
            <span class="ch-todo-ic is-meal">${icon("meal")}</span>
            <span class="ch-todo-body">
              <span class="ch-todo-t">급식선도${lunch.serving && lunch.pair ? " · " + lunch.pair : ""}</span>
              <span class="ch-todo-m">${lunch.serving
                ? `${lunch.start} – ${lunch.end} · ${lunchWho}`
                : `${lunch.weekend ? "주말이에요" : "오늘은 급식선도가 없어요"}${nextLunch ? ` · 다음 ${nextLunchLabel}` : ""}`}</span>
            </span>
            <span class="ch-todo-state ${lunch.serving && myLunch ? "is-on" : ""}">${lunchState}</span>
          </div>
          ${canApprove && pendingCount ? h`
            <a class="ch-todo-row is-link" href="#/admin/approvals">
              <span class="ch-todo-ic is-approve">${icon("userPlus")}</span>
              <span class="ch-todo-body">
                <span class="ch-todo-t">가입 · 인증 승인</span>
                <span class="ch-todo-m">승인을 기다리는 신청이 있어요</span>
              </span>
              <span class="ch-todo-state is-count">${pendingCount}건</span>
              ${icon("chevronRight")}
            </a>` : ""}
          ${canDocs && docCount ? h`
            <a class="ch-todo-row is-link" href="#/admin/review">
              <span class="ch-todo-ic is-doc">${icon("checkCircle")}</span>
              <span class="ch-todo-body">
                <span class="ch-todo-t">결재 대기 서류</span>
                <span class="ch-todo-m">기획안 · 예산안 · 포스터 · 체육 보고서</span>
              </span>
              <span class="ch-todo-state is-count">${docCount}건</span>
              ${icon("chevronRight")}
            </a>` : ""}
          ${!total ? h`<div class="ch-todo-none">${icon("checkCircle")}오늘은 급하지 않은 일만 있어요. 선도 일정은 위에서 확인할 수 있어요.</div>` : ""}
        </div>
      </section>`;
  }

  /* 내 부서 핵심 도구 — 부서 허브의 도구 중 앞의 네 개만 학생회 홈에 모은다. */
  function deptToolsBlock(dept) {
    const tools = ((S.deptTools || {})[dept.id] || []).slice(0, 4);
    if (!tools.length) return "";
    return h`
      <section class="ch-tools">
        <div class="sec-head">
          <div><h2>${dept.name} 도구</h2><div class="sec-sub">자주 쓰는 ${tools.length}개만 모았어요.</div></div>
          <a class="sec-link" href="#/dept/${dept.id}">부서 홈 ${icon("chevronRight")}</a>
        </div>
        <div class="tool-grid is-compact">
          ${tools.map((t) => h`
            <a class="tool-tile" href="#/dept/${dept.id}/${t.id}" data-dept="${dept.id}">
              <span class="tool-ic">${icon(t.icon)}</span>
              <span class="tool-text">
                <span class="tool-label">${t.label}</span>
                <span class="tool-desc">${t.desc}</span>
              </span>
            </a>`)}
        </div>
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
    const pendingCount = store.reviewQueueCount();
    const docWait = (S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount() : { total: 0 });
    const myDept = store.dept(me.deptId);
    const isReadOnly = store.isReadOnly();
    const schedule = store.councilEventsSplit();
    const shownEvents = schedule.upcoming.length
      ? schedule.upcoming.slice(0, 3)
      : schedule.past.slice(0, 3);
    const plan = S.duty.todayPlan();
    const vote = S.votes && S.votes.isManager() ? voteShortcut() : "";
    /* 아래는 학생회 전체 일정과 학교 투표 바로가기 — 둘 다 콤팩트 카드 한 장이다. */
    const scheduleCard = h`
      <section class="card ch-mini">
        <div class="card-head">
          <div><h2 class="section-title">학생회 일정</h2><div class="section-desc">다가오는 ${shownEvents.length}건</div></div>
          <a class="sec-link" href="#/council/schedule">전체 ${icon("chevronRight")}</a>
        </div>
        <div class="card-body ch-mini-body">
          ${shownEvents.length
            ? shownEvents.map((e) => scheduleRow(e, { past: !schedule.upcoming.length }))
            : UI.empty("calendar", "등록된 학생회 일정이 없어요", "새 일정이 잡히면 여기에 가장 먼저 보여요.")}
        </div>
      </section>`;

    return h`
      ${councilHero({ me, dept: myDept, isReadOnly, pendingCount: 0 })}
      ${isReadOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${st.meta.viewYear}학년도 기록을 읽기 전용으로 보고 있어요. 새 기록은 지금 학년도에서만 남길 수 있습니다.</div><button class="btn btn-secondary btn-sm" data-action="year-current">${st.meta.currentYear}학년도로</button></div>` : ""}

      <div class="stack-16 council-shared">
        ${todayTodoCard({ me, pendingCount, docCount: docWait.total, plan })}

        ${myDept ? deptToolsBlock(myDept) : ""}

        ${vote ? h`<div class="ch-cols">${scheduleCard}<div class="ch-mini-col">${vote}</div></div>` : scheduleCard}
      </div>
    `;
  };

  /* 학교 투표 바로가기 — 기획부·회장단·선생님이 학생회 홈에서 바로 연다.
     진행 중/마감 건수는 이 화면이 이미 받아 둔 목록(S.votes.state)에서 센다. */
  function voteShortcut() {
    const all = S.votes.visibleVotes();
    const opened = all.filter((v) => !S.votes.isClosed(v));
    const closed = all.length - opened.length;
    return h`
      <a class="cq-btn is-vote is-wide" href="#/votes">
        <span class="cq-ic">${icon("vote")}</span>
        <span class="cq-text">
          <span class="cq-today">${opened.length ? "진행 중 " + opened.length + "건" : "진행 중인 투표 없음"}${closed ? " · 마감 " + closed + "건" : ""}</span>
          <b>학교 투표</b>
          <em>안건을 열어 전교생에게 알리고, 결과표(인쇄·CSV)로 교무실에 제출해요.</em>
        </span>
        <span class="cq-go"><span>열기</span>${icon("arrowRight")}</span>
      </a>`;
  }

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
    const dept = store.dept(p.deptId);
    /* 빈 값(장소 미정 등)은 빼고 점(·)으로 잇는다 — 끝에 · 가 남지 않게. */
    const meta = [
      dept?.name || "기획부",
      `${store.authorLine(p)}`,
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
          ${p.status === "submitted"
            ? (store.canDecideDocs()
              ? h`<button class="btn btn-secondary btn-sm" data-action="proposal-review" data-arg="${p.id}|revision">수정 요청</button>
                  <button class="btn btn-sm" data-action="proposal-review" data-arg="${p.id}|approved">승인</button>`
              : h`<span class="badge badge-info">선생님 결재 대기</span>`)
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
      `${store.authorLine(rep)}`,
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
          ${st === "submitted"
            ? (store.canDecideDocs()
              ? h`<button class="btn btn-secondary btn-sm" data-action="order-review" data-arg="${rep.id}|revision">수정 요청</button>
                  <button class="btn btn-sm" data-action="order-review" data-arg="${rep.id}|approved">승인</button>`
              : h`<span class="badge badge-info">선생님 결재 대기</span>`)
            : st === "draft" ? ""
            : h`<span class="badge badge-neutral">처리 완료</span>`}
        </div>
      </article>`;
  }

  /* ③ 포스터 — 처리 완료된 포스터 한 줄. 문예부·홍보부 화면처럼 실제 포스터 썸네일을 함께 보여 준다. */
  function posterReviewRow(p) {
    const ok = p.status === "approved" || p.status === "final";
    return h`
      <div class="list-row review-row">
        <span class="review-poster-thumb">${p.image ? h`<img src="${p.image}" alt="${p.title || "포스터"} 썸네일">` : (S.posterArt ? S.posterArt(p) : h`<span class="review-poster-none">${icon("palette")}</span>`)}</span>
        <div class="main">
          <div class="title">${p.title || "이름 없는 포스터"}</div>
          <div class="sub">${[p.event || "행사 미지정", `${store.authorLine(p)}`, p.reviewedAt ? U.relative(p.reviewedAt) + " 결재" : ""].filter(Boolean).join(" · ")}</div>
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
          <div class="sub">${[`${store.authorLine(r)}`, U.dateLabel(r.date), r.place, (r.order || []).length + "단계", (r.events || []).length + "종목"].filter(Boolean).join(" · ")}</div>
        </div>
        <div class="end">
          ${waiting ? "" : h`<span class="badge ${ok ? "badge-ok" : "badge-warn"}">${ok ? "승인" : "수정 요청"}</span>`}
          <button class="btn btn-secondary btn-sm" data-action="sports-report-html" data-arg="${r.id}">${icon("download")} 파일 저장</button>
          <button class="btn btn-secondary btn-sm" data-action="doc-print-sheet" data-arg="sports|${r.id}">${icon("file")} 인쇄 / PDF</button>
          <button class="btn btn-secondary btn-sm" data-action="sports-report-open" data-arg="${r.id}">보고서 보기</button>
          ${waiting && store.canDecideDocs() ? h`<button class="btn btn-sm" data-action="sports-report-review" data-arg="${r.id}">검토</button>` : ""}
          ${waiting && !store.canDecideDocs() ? h`<span class="badge badge-info">선생님 결재 대기</span>` : ""}
        </div>
      </div>`;
  }

  /* ── 결재함 목록 — 결재함 화면과 운영 관리의 「결재함」 탭이 같은 것을 쓴다 ── */
  function reviewLists(tab) {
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

    return {
      proposals, proposalsWaiting, proposalsDone, drafts,
      orders, ordersWaiting, ordersDone,
      postersWaiting, postersDone,
      sportsWaiting, sportsDone,
      waitCount: proposalsWaiting.length + ordersWaiting.length + postersWaiting.length + sportsWaiting.length,
      doneCount: proposalsDone.length + ordersDone.length + postersDone.length + sportsDone.length,
      lists: tab === "done"
        ? { proposal: proposalsDone, order: ordersDone, poster: postersDone, sports: sportsDone }
        : tab === "drafts"
          ? { proposal: drafts, order: [], poster: [], sports: [] }
          : { proposal: proposalsWaiting, order: ordersWaiting, poster: postersWaiting, sports: sportsWaiting },
    };
  }

  /* 목록 본문만 — 결재함 머리 없이 그리는 부분(운영 관리 탭이 이걸 가져다 쓴다). */
  function reviewBody(tab) {
    const r = reviewLists(tab);
    const lists = r.lists;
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
          ${lists.sports.map((r2) => sportsReviewRow(r2, { waiting: tab !== "done" }))}
        </div></section>` : "",
    ].filter(Boolean);

    return h`${shown ? sections : emptyCard}`;
  }

  /* 운영 관리(관리자 콘솔)의 「결재함」 탭이 쓰는 목록 — 결재함 화면과 같은 기준. */
  S.reviewPanel = function (tab) {
    const me = store.me();
    if (!me || me.status !== "approved" || !store.canViewAll()) return "";
    return reviewBody(tab || "inbox");
  };
  S.reviewWaitCount = () => reviewLists("inbox").waitCount;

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
    const r = reviewLists(tab);

    const tabDefs = [
      ["inbox", "검토 대기", r.waitCount],
      ["done", "처리 완료", r.doneCount],
      ["drafts", "임시 저장", r.drafts.length],
    ];
    if (isExec) tabDefs.push(["submissions", "전 부서 제출물", store.submissions().length]);

    const head = h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스",
        title: "결재함",
        sub: isExec
          ? "기획안 · 예산안 · 포스터 · 체육대회 보고서를 이 순서로 확인하고 검토 의견을 남깁니다."
          : "부서에서 올린 기획안 · 예산안 · 포스터 · 체육 보고서를 확인하고 승인하거나 수정을 요청합니다.",
        actions: h`
          <span class="badge badge-info">${store.isTeacher() ? "교사 계정" : isExec ? "회장단 · 관리자" : "부장단"}</span>
          ${store.canApprove() && store.reviewQueueCount() ? h`<a class="btn btn-secondary btn-sm" href="#/admin/approvals">${icon("userPlus")} 가입 승인 ${store.reviewQueueCount()}명</a>` : ""}`,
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

    return h`
      ${head}

      <div class="split-main mt-16">
        <div class="stack-16">
          ${reviewBody(tab)}

          <section class="card card-pad">
            <div class="kicker">결재 처리 기준</div>
            <ul class="rule-list mt-8">
              <li>결재(승인 · 수정 요청 · 반려)는 <b>선생님만</b> 할 수 있어요</li>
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
