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
    { id: "votes", label: "학교 투표", icon: "vote", href: "#/votes" },
    { id: "my-record", label: "내 벌점", icon: "file", href: "#/my-record" },
    { id: "notices", label: "공지사항", icon: "megaphone", href: "#/notices" },
    { id: "school-news", label: "가정통신문 · 수상", icon: "school", href: "#/school-news" },
  ];

  const COUNCIL_ROUTES = ["council", "messages", "archive", "dept", "admin", "teacher"];
  const TEACHER_ROUTES = ["teacher-home", "teacher-morning", "teacher-lunch", "teacher", "admin", "dept", "council"];
  /* 선생님은 어느 화면을 열어도 선생님 메뉴를 본다(학생·학생회 메뉴와 따로). */
  const mode = () => {
    if (store.isTeacher()) return "teacher";
    /* 내 정보는 공간마다 주소가 다르다 — 학생 #/me, 학생회 #/me/council.
       같은 화면이지만 사이드바·하단 탭은 그 공간의 메뉴를 그린다. */
    if (S.router.current().name === "me" && S.router.current().param === "council") return "council";
    return COUNCIL_ROUTES.includes(S.router.current().name) ? "council" : "student";
  };

  /* 선생님 전용 메뉴 — 선생님 홈 · 승인/결재 · 아침선도 벌점 · 급식선도 · 메시지 */
  const TEACHER_NAV = [
    { id: "teacher-home", label: "선생님 홈", icon: "home", href: "#/teacher-home" },
    { id: "teacher", label: "승인 · 결재", icon: "checkCircle", href: "#/teacher" },
    { id: "teacher-morning", label: "아침선도 벌점", icon: "sun", href: "#/teacher-morning" },
    { id: "teacher-lunch", label: "급식선도", icon: "meal", href: "#/teacher-lunch" },
    { id: "messages", label: "메시지", icon: "chat", href: "#/messages" },
  ];

  /* ── 상단 머리 ─────────────────────────────────────────
     두 홈(학생 홈 · 학생회 홈)만 브랜드 상단 바를 쓰고,
     거기서 한 단계 더 들어가는 화면은 모두 “← 뒤로가기 + 페이지 제목”
     한 줄 서브 헤더로 통일합니다. 하단 탭에 있는 화면이어도 같습니다. */
  const SUB_TITLES = {
    notices: "공지사항", "school-news": "가정통신문 · 수상 소식", umbrella: "우산 대여", ask: "인권 Ask",
    community: "커뮤니티", "my-record": "내 벌점", archive: "아카이브", teacher: "결재함",
    votes: "학교 투표",
    guide: "서울미술고등학교+ 안내", dept: "부서", admin: "관리자", council: "학생회", messages: "메시지",
    me: "내 정보",
    meals: "오늘의 급식", "teacher-home": "선생님 홈", "teacher-morning": "아침선도 벌점", "teacher-lunch": "급식선도",
  };
  const ADMIN_TITLES = { approvals: "가입 · 인증 승인", members: "구성원 관리", years: "학년도 · 명렬표", roster: "명렬표" };

  function isTabScreen(route) {
    const r = route || S.router.parse();
    /* 홈 세 곳만 브랜드 상단 바 — 학생 홈 · 학생회 홈 · 선생님 홈. */
    if (r.name === "home") return true;
    if (r.name === "teacher-home") return true;
    if (r.name === "council" && !r.param) return true;
    /* 내 정보는 하단 탭으로 바로 들어오는 화면이라 「← 뒤로가기」를 두지 않는다. */
    if (r.name === "me") return true;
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
    /* 내 정보의 한 단계 위 — 그 공간의 홈 */
    if (r.name === "me") {
      if (store.isTeacher()) return "teacher-home";
      return mode() === "council" ? "council" : "home";
    }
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
        <a class="nav-item ${route.name === "messages" ? "is-active" : ""}" href="#/messages">${icon("chat")}<span class="nav-label">메시지</span>${unread ? h`<span class="nav-count accent">${unread}</span>` : ""}</a>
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
        ${S.votes && S.votes.isManager() ? h`
          <a class="nav-item ${route.name === "votes" ? "is-active" : ""}" href="#/votes">${icon("vote")}<span class="nav-label">학교 투표</span></a>` : ""}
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
        ${item("messages", "메시지", "chat", "#/messages", unread, route.name === "messages")}
      </div>
      <div class="nav-section">
        <div class="nav-section-label">학생 화면</div>
        <a class="nav-item ${route.name === "admin" && route.param === "approvals" ? "is-active" : ""}" href="#/admin/approvals">${icon("userPlus")}<span class="nav-label">가입 승인</span>${pendingUsers ? h`<span class="nav-count accent">${pendingUsers}</span>` : ""}</a>
        <a class="nav-item ${route.name === "notices" ? "is-active" : ""}" href="#/notices">${icon("megaphone")}<span class="nav-label">공지사항</span></a>
        <a class="nav-item ${route.name === "votes" ? "is-active" : ""}" href="#/votes">${icon("vote")}<span class="nav-label">학교 투표</span></a>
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
      votes: "학교 투표",
      council: "학생회 워크스페이스", messages: "메시지", archive: "아카이브", admin: "관리자 콘솔", dept: "부서",
      teacher: "결재함", guide: "서울미술고등학교+ 안내", login: "로그인 · 회원가입", pending: store.me()?.signupRole === "teacher" ? "선생님 가입 승인" : "재학생 인증", welcome: "로그인 · 회원가입",
      me: "내 정보",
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
              <a href="#/votes">학교 투표</a>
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
    /* 선생님 탭: 선생님 홈 · 메시지 · 승인/결재 · 아침 벌점 · 급식선도 · 내 정보 */
    if (m === "teacher") {
      const dueRows = store.morningPendingRecords().length;
      const pendingUsers = store.reviewQueueCount();
      const docWait = (S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount() : { total: 0 }).total;
      const route = S.router.current();
      const lunchDue = store.lunchList().filter((r) => Math.floor((r.count || 0) / 2) > 0).length;
      const items = [
        { id: "teacher-home", label: "홈", icon: "home", href: "#/teacher-home" },
        { id: "messages", label: "메시지", icon: "chat", href: "#/messages", count: store.totalUnread() },
        { id: "teacher", label: "승인·결재", icon: "checkCircle", href: "#/teacher", count: pendingUsers + docWait },
        { id: "teacher-morning", label: "아침 벌점", icon: "sun", href: "#/teacher-morning", count: dueRows },
        { id: "teacher-lunch", label: "급식선도", icon: "meal", href: "#/teacher-lunch", count: lunchDue },
        { id: "me", label: "내 정보", icon: "user", href: "#/me" },
      ];
      const activeId = route.name;
      return h`
        <nav class="bottom-nav" aria-label="하단 메뉴">
          <div class="bottom-nav-inner">
            ${items.map((i) => h`<a class="bnav-item ${activeId === i.id ? "is-active" : ""}" href="${i.href}" aria-current="${activeId === i.id ? "page" : "false"}">
              ${icon(i.icon)}<span>${i.label}</span>${i.count ? h`<span class="bnav-badge">${i.count > 99 ? "99+" : i.count}</span>` : ""}</a>`)}
          </div>
        </nav>`;
    }
    /* 학생회 탭: 홈 · 메시지 · 내 부서(가운데) · 승인(권한자만) · 내 정보.
       좁은 화면에서는 사이드바(드로어)를 쓰지 않으므로 아카이브·구성원 관리·
       학년도·명렬표·결재함처럼 사이드바에만 있던 것은 「내 정보」에서 연다. */
    const councilItems = [
      { id: "council", label: "홈", icon: "layers", href: "#/council" },
      { id: "messages", label: "메시지", icon: "chat", href: "#/messages" },
      myDept
        ? { id: myDept.id, label: "내 부서", icon: myDept.icon, href: "#/dept/" + myDept.id }
        : { id: "_hub", label: "내 부서", icon: "building", href: "#/dept" },
    ];
    if (store.canApprove()) {
      councilItems.push({ id: "admin", label: "승인", icon: "userPlus", href: "#/admin/approvals" });
    } else {
      /* 승인 권한이 없는 차장단은 네 번째 자리를 학생회 일정으로 채운다. */
      councilItems.push({ id: "council-schedule", label: "일정", icon: "calendar", href: "#/council/schedule" });
    }
    councilItems.push({ id: "me", label: "내 정보", icon: "user", href: "#/me/council" });
    /* 학생 탭: 홈 · 커뮤니티 · 내 정보 — 급식·시간표·학사일정·우산·투표·내 벌점은
       모두 홈 타일에서 들어간다. 하단 탭은 매일 쓰는 세 칸만 둔다. */
    const items = m === "council"
      ? councilItems
      : [
          { id: "home", label: "홈", icon: "home", href: "#/home" },
          { id: "community", label: "커뮤니티", icon: "chat", href: "#/community" },
          { id: "me", label: "내 정보", icon: "user", href: "#/me" },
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
      /* 좁은 화면(하단 탭바가 뜨는 폭)에서는 사이드바를 열지 않는다 —
         홈 타일·하단 탭과 같은 메뉴가 세 번째로 겹치지 않게. */
      app.className = "app-shell" + (isDocFocus(S.router.current()) ? " is-doc-focus" : "");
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
      /* 이미 홈 화면 앱으로 열었으면 「홈 화면에 추가」는 넣지 않는다. */
      const canInstall = !(S.install && S.install.isStandalone && S.install.isStandalone());
      const installItem = canInstall
        ? [{ text: "홈 화면에 추가", action: "install-guide", icon: "download" }]
        : [];
      const items = me
        ? [
            { label: me.name + " · " + (me.position || store.roleLabel(me)) },
            { text: "프로필 보기", action: "profile", icon: "user" },
            { text: store.messageAlerts() ? "앱 안에서 메시지 알림 끄기" : "앱 안에서 메시지 알림 켜기", action: "toggle-message-alerts", icon: "bell" },
            { text: pushMenuLabel(), action: "push-settings", icon: "send" },
            ...installItem,
            { sep: true },
            { text: "로그아웃", action: "logout", icon: "logout" },
          ]
        : [
            { label: "게스트 · 학생 모드" },
            { text: "로그인 · 회원가입", action: "goto-login", icon: "key" },
            { text: "학생 정보 변경", action: "student-profile", icon: "user" },
            ...installItem,
          ];
      return UI.menu(anchor, items, { align: "right", width: "240px" });
    },
  };
})();
