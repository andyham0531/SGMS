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
    { id: "messages", label: "선생님 메시지", icon: "send", href: "#/teacher-dm", show: () => !store.isTeacher() },
    { id: "votes", label: "학교 투표", icon: "vote", href: "#/votes" },
    { id: "my-record", label: "내 벌점", icon: "file", href: "#/my-record" },
    { id: "notices", label: "공지사항", icon: "megaphone", href: "#/notices" },
    { id: "school-news", label: "가정통신문 · 수상", icon: "school", href: "#/school-news" },
  ];

  /* ── 학생 공간의 다섯 칸 (2026-12-13) ─────────────────────
     홈 · 학교생활 · 소통 · 학교소식 · 내 정보. 앞의 네 칸 중 셋은 그 안을
     세그먼트(서브탭)로 나눈다. 화면 주소는 예전 그대로다(#/meals · #/timetable …) —
     묶음은 “지금 어느 하단 탭 안인가”만 알려 주므로, 사이드바·알림·우산 QR로
     바로 들어와도 하단 탭과 세그먼트가 함께 켜지고 기존 링크도 그대로 산다. */
  const STUDENT_GROUPS = [
    { id: "home", label: "홈", icon: "home", href: "#/home" },
    { id: "life", label: "학교생활", icon: "school", href: "#/meals", tabs: [
      { id: "meals", label: "급식", route: "meals" },
      { id: "timetable", label: "시간표", route: "timetable" },
      { id: "calendar", label: "학사일정", route: "calendar" },
    ] },
    { id: "talk", label: "소통", icon: "chat", href: "#/community", tabs: [
      { id: "community", label: "커뮤니티", route: "community" },
      { id: "ask", label: "인권 Ask", route: "ask" },
      /* 선생님과의 1:1 메시지 — 학생·학생회 임원 모두 같은 칸을 쓴다. 학생회 워크스페이스
         메시지(#/messages)와는 다른 화면(#/teacher-dm)이라 두 곳이 섞이지 않는다(2026-12-16). */
      { id: "messages", label: "선생님 메시지", route: "teacher-dm", show: () => !store.isTeacher() },
    ] },
    { id: "news", label: "학교소식", icon: "megaphone", href: "#/notices", tabs: [
      { id: "notices", label: "공지사항", route: "notices" },
      { id: "votes", label: "학교 투표", route: "votes" },
      { id: "umbrella", label: "우산 대여", route: "umbrella" },
    ] },
    { id: "me", label: "내 정보", icon: "user", href: "#/me" },
  ];
  /* 화면 이름 → 어느 묶음의 어느 칸인가. tab이 null이면 묶음의 세부 화면이다
     (공지 안의 가정통신문 · 수상, 내 정보 안의 내 벌점). */
  const GROUP_OF = {};
  STUDENT_GROUPS.forEach((g) => (g.tabs || []).forEach((t) => { GROUP_OF[t.route] = { group: g.id, tab: t.id }; }));
  GROUP_OF["school-news"] = { group: "news", tab: null };
  GROUP_OF["my-record"] = { group: "me", tab: null };
  /* 일반 학생의 기존 주소(#/messages)도 「소통」 탭의 선생님 메시지 자리를 켜 둔다 —
     예전 알림·푸시 링크로 들어와도 하단 탭·세그먼트가 같이 켜지게. */
  GROUP_OF["messages"] = { group: "talk", tab: "messages" };
  const groupDef = (id) => STUDENT_GROUPS.find((g) => g.id === id) || null;
  const tabsOf = (g) => (g && g.tabs ? g.tabs : []);

  /* ── 학생회 · 선생님 워크스페이스의 묶음 (2026-12-14) ────────────
     “학생 페이지들처럼 위에서 묶어 고르게 해 달라”는 요청(#13771)에 따라
     학생 화면의 상단 세그먼트(.seg-bar)를 두 워크스페이스에도 그대로 쓴다.
     화면 주소는 하나도 바꾸지 않는다 — 묶음은 “지금 어느 묶음 안인가”만 알려 주고,
     사이드바·하단 탭·알림·주소로 바로 들어와도 그 자리가 함께 켜진다.
     tab.count 는 알약 안의 수 배지, tab.show=false 면 그 계정에 열리지 않는 칸이라 감춘다. */
  const opsFallback = () => (store.canApprove() ? "approvals" : store.canViewAll() ? "review" : "members");

  function councilGroups() {
    const me = store.me();
    const myDept = me ? store.dept(me.deptId) : null;
    const pendingCount = store.canApprove() ? store.reviewQueueCount() : 0;
    const canDocs = store.canViewAll();
    const reviewCount = canDocs && S.reviewWaitCount ? S.reviewWaitCount() : 0;
    /* 학생회 홈 묶음 — 홈 · 학생회 일정 · 급식선도는 모두 학생회 홈의 화면이다. */
    const homeTab = (id, label, param) => ({
      id, label, href: param ? `#/council/${param}` : "#/council",
      on: (r) => r.name === "council" && (r.param || "") === param,
    });
    return [
      {
        id: "council-home", label: "학생회 홈",
        match: (r) => r.name === "council",
        tabs: [homeTab("home", "학생회 홈", ""), homeTab("schedule", "전체 일정", "schedule"), homeTab("lunch", "급식선도", "lunch")],
      },
      {
        /* 내 부서 — 내 부서 화면과 부서 허브(다른 부서 둘러보기).
           문서 작성·편집(isDocFocus)은 그 문서에만 집중하는 편집기라 묶지 않는다. */
        id: "council-dept", label: "내 부서",
        match: (r) => r.name === "dept" && !isDocFocus(r),
        tabs: [
          { id: "mine", label: "내 부서", href: myDept ? `#/dept/${myDept.id}` : "#/dept",
            on: (r) => !!myDept && r.param === myDept.id },
          { id: "others", label: "다른 부서 둘러보기", href: "#/dept",
            on: (r) => !myDept || r.param !== myDept.id },
        ],
      },
      {
        /* 운영 관리 — 관리자 콘솔의 탭과 같은 순서. 콘솔 안의 탭 줄은 이 묶음이 맡으므로 지웠다. */
        id: "council-ops", label: "운영 관리",
        match: (r) => r.name === "admin" || r.name === "teacher",
        tabs: [
          { id: "approvals", label: "가입 승인", href: "#/admin/approvals", show: store.canApprove(), count: pendingCount,
            on: (r) => r.name === "admin" && (r.param === "approvals" || (!r.param && opsFallback() === "approvals")) },
          { id: "review", label: "결재함", href: "#/admin/review", show: canDocs, count: reviewCount,
            on: (r) => r.name === "teacher" || (r.name === "admin" && (r.param === "review" || (!r.param && opsFallback() === "review"))) },
          { id: "members", label: "구성원", href: "#/admin/members", show: true,
            on: (r) => r.name === "admin" && (r.param === "members" || (!r.param && opsFallback() === "members")) },
          { id: "years", label: "명렬표", href: "#/admin/years", show: store.canApprove(),
            on: (r) => r.name === "admin" && (r.param === "years" || r.param === "roster" || (!r.param && opsFallback() === "years")) },
          { id: "submissions", label: "제출물", href: "#/admin/submissions", show: store.isExecOfficer(),
            on: (r) => r.name === "admin" && r.param === "submissions" },
        ],
      },
    ];
  }

  function teacherGroups(route) {
    const pendingCount = store.reviewQueueCount();
    const docCount = (S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount() : { total: 0 }).total;
    const morningDue = store.morningPendingRecords().length;
    const lunchDue = store.lunchList().filter((r) => Math.floor((r.count || 0) / 2) > 0).length;
    const r0 = route || S.router.parse();
    const adminOn = (r, keys) => r.name === "admin" && (keys.includes(r.param) || (!r.param && keys.includes(opsFallback())));
    return [
      {
        id: "teacher-duty", label: "선도 벌점",
        match: (r) => r.name === "teacher-morning" || r.name === "teacher-lunch",
        tabs: [
          { id: "morning", label: "아침선도 벌점", href: "#/teacher-morning", count: morningDue, on: (r) => r.name === "teacher-morning" },
          { id: "lunch", label: "급식선도", href: "#/teacher-lunch", count: lunchDue, on: (r) => r.name === "teacher-lunch" },
        ],
      },
      {
        id: "teacher-approve", label: "승인 · 결재",
        match: (r) => r.name === "teacher" || adminOn(r, ["approvals", "review"]),
        tabs: [
          { id: "docs", label: "서류 결재", href: "#/teacher", count: docCount,
            on: (r) => r.name === "teacher" || adminOn(r, ["review"]) },
          { id: "users", label: "가입 승인", href: "#/admin/approvals", count: pendingCount,
            on: (r) => adminOn(r, ["approvals"]) },
        ],
      },
      {
        /* 학교 현황 — 명렬표 · 공지사항 · 학교 투표 · 학생회 아카이브.
           학년도 화면은 명렬표의 부모 화면이라 같은 칸을 켜 두고,
           구성원 관리는 이 계정에서 거의 쓰지 않는 화면이라 그 화면에 있을 때만 칸을 붙인다. */
        id: "teacher-school", label: "학교 현황",
        match: (r) => ["notices", "votes", "archive"].includes(r.name) || adminOn(r, ["roster", "years", "members"]),
        tabs: [
          { id: "roster", label: "명렬표", href: "#/admin/roster", on: (r) => adminOn(r, ["roster", "years"]) },
          { id: "members", label: "구성원", href: "#/admin/members", show: !!(r0.name === "admin" && r0.param === "members"),
            on: (r) => adminOn(r, ["members"]) },
          { id: "notices", label: "공지사항", href: "#/notices", on: (r) => r.name === "notices" },
          { id: "votes", label: "학교 투표", href: "#/votes", on: (r) => r.name === "votes" },
          { id: "archive", label: "아카이브", href: "#/archive", on: (r) => r.name === "archive" },
        ],
      },
    ];
  }

  /* 지금 화면이 어는 묶음의 어느 칸인가 — 학생·학생회·선생님을 한 기준으로 푼다.
     묶음이 없거나(메시지·아카이브·내 정보 …) 켤 칸이 하나뿐이면 세그먼트를 그리지 않는다. */
  function segGroup(route) {
    const r = route || S.router.parse();
    const m = mode();
    if (m === "student") {
      const here = GROUP_OF[r.name];
      if (!here || !here.tab) return null;
      const g = groupDef(here.group);
      if (!g || !g.tabs) return null;
      return {
        label: g.label,
        active: here.tab,
        tabs: tabsOf(g).filter((t) => !t.show || t.show()).map((t) => ({
          id: t.id, label: t.label, href: S.router.href(t.route),
          count: t.route === "teacher-dm" ? store.teacherDmUnread() : 0,
        })),
      };
    }
    const groups = m === "teacher" ? teacherGroups(r) : councilGroups();
    const g = groups.find((x) => x.match(r));
    if (!g) return null;
    const tabs = g.tabs.filter((t) => t.show === undefined || t.show);
    if (tabs.length < 2) return null;
    const hit = tabs.find((t) => t.on(r));
    return { label: g.label, active: hit ? hit.id : "", tabs };
  }

  const COUNCIL_ROUTES = ["council", "messages", "archive", "dept", "admin", "teacher"];
  /* 학생회 워크스페이스에서 사이드바·하단 바·학생회 홈으로 바로 여는 화면들.
     2026-12-14부터 이 화면들은 학생 화면처럼 「← 뒤로가기」 서브 헤더 대신
     공통 상단 바(.topbar — 경로 · 검색 · 알림 · 안내 · 「함석민」 전환 알약)를 쓴다.
     `council` 은 홈·학생회 일정·급식선도, `dept` 는 부서 허브와 부서 도구 화면까지다
     (문서 작성·편집은 isTabScreen 안에서 따로 뺀다). */
  const COUNCIL_TAB_ROUTES = ["messages", "archive", "dept", "admin", "teacher"];
  const TEACHER_ROUTES = ["teacher-home", "teacher-morning", "teacher-lunch", "teacher", "admin", "dept", "council"];
  /* 선생님은 어느 화면을 열어도 선생님 메뉴를 본다(학생·학생회 메뉴와 따로). */
  const mode = () => {
    if (store.isTeacher()) return "teacher";
    const cur = S.router.current();
    /* 내 정보는 공간마다 주소가 다르다 — 학생 #/me, 학생회 #/me/council.
       같은 화면이지만 사이드바·하단 탭은 그 공간의 메뉴를 그린다. */
    if (cur.name === "me" && cur.param === "council") return "council";
    /* 메시지는 학생회 임원만 열리는 화면이다(서버 규칙 isCouncil). 임원에게는 워크스페이스의
       대화 공간이라 예전처럼 학생회 메뉴로 그리고, 일반 학생이 주소로 들어와 잠깐 그려지는
       순간에는 학생회 메뉴가 비치지 않게 학생 메뉴로 그린다(곳바로 홈으로 돌려보낸다). */
    if (cur.name === "messages" && !store.isCouncilMember()) return "student";
    return COUNCIL_ROUTES.includes(cur.name) ? "council" : "student";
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
     홈 세 곳(학생 홈 · 학생회 홈 · 선생님 홈)과 학생회 워크스페이스의 화면들은
     공통 브랜드 상단 바(.topbar)를 씁니다. “← 뒤로가기 + 페이지 제목” 한 줄
     서브 헤더(.subbar)는 학생 화면에서 한 단계 더 들어간 상세(글 상세·투표 상세)와
     선생님 화면, 그리고 학생회의 문서 작성·편집 화면에만 남깁니다(2026-12-14). */
  const SUB_TITLES = {
    notices: "공지사항", "school-news": "가정통신문 · 수상 소식", umbrella: "우산 대여", ask: "인권 Ask",
    community: "커뮤니티", "my-record": "내 벌점", archive: "아카이브", teacher: "결재함",
    votes: "학교 투표",
    guide: "서울미술고등학교+ 안내", dept: "부서", admin: "운영 관리", council: "학생회", messages: "메시지", "teacher-dm": "선생님 메시지",
    me: "내 정보",
    meals: "오늘의 급식", "teacher-home": "선생님 홈", "teacher-morning": "선도 벌점 관리", "teacher-lunch": "급식선도",
  };
  const ADMIN_TITLES = { approvals: "가입 · 인증 승인", review: "결재함", members: "구성원 관리", years: "학년도 · 명렬표", roster: "명렬표" };

  function isTabScreen(route) {
    const r = route || S.router.parse();
    /* 학생회 · 선생님 묶음 화면(2026-12-14) — 상단 세그먼트가 있는 화면은
       학생 화면처럼 「← 뒤로가기」 서브 헤더 대신 상단 바(.topbar)와 묶음 바를 쓴다.
       문서 작성·편집(isDocFocus)만 문서에 집중하는 편집기라 뺀다. */
    if (mode() !== "student") {
      if (isDocFocus(r)) return false;
      if (segGroup(r)) return true;
    }
    /* 홈 세 곳과 학생회 홈 — 브랜드 상단 바(.topbar). */
    if (r.name === "home") return true;
    if (r.name === "teacher-home") return true;
    /* 선생님 메시지 — 소통 묶음의 한 칸이라 같은 상단 바를 쓴다.
       (학생회 임원이 여는 #/teacher-dm · 일반 학생의 기존 주소 #/messages) */
    if ((r.name === "teacher-dm" || r.name === "messages") && mode() === "student") return true;
    /* 학생회 홈 · 학생회 일정 · 급식선도는 모두 학생회 홈의 화면이다 — 상단 바를 쓴다. */
    if (r.name === "council" && (!r.param || mode() === "council")) return true;
    /* 내 정보는 하단 탭으로 바로 들어오는 화면이라 「← 뒤로가기」를 두지 않는다. */
    if (r.name === "me") return true;
    /* 학생회 워크스페이스 화면 — 메시지 · 아카이브 · 부서(허브·도구) · 가입/구성원/학년도 · 결재함.
       학생 화면과 같은 공통 상단 바를 쓴다(2026-12-14 사용자 요청: “학생 페이지들처럼 통일해줘,
       뒤로 가기 말고”). 문서 작성·편집(기획안·예산안·체육 보고서)은 사이드바를 접고 그 문서에만
       집중하는 편집기라, 문서 제목과 나가는 길을 한 줄로 주는 서브 헤더를 그대로 둔다. */
    if (mode() === "council" && (r.name === "council" || COUNCIL_TAB_ROUTES.includes(r.name))) {
      return !(r.name === "dept" && isDocFocus(r));
    }
    /* 다섯 칸의 첫 화면(급식·시간표·학사일정 …)도 하단 탭의 한 자리다 —
       「← 뒤로가기」 대신 브랜드 머리끝과 세그먼트를 둔다. 글 상세·투표 상세처럼
       한 단계 더 들어간 화면(param이 있는 화면)만 뒤로가기를 쓴다. */
    const g = GROUP_OF[r.name];
    if (g && g.tab && mode() === "student") {
      return !r.param;
    }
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
    /* 내 벌점은 내 정보 안의 한 화면이다 — 뒤로가기로 내 정보로 돌아간다. */
    if (r.name === "my-record" && !store.isTeacher()) return "me";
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

  /* ── 접이식 메뉴 ───────────────────────────────────────
     자주 쓰지 않는 메뉴(다른 부서 · 학교 현황)는 한 줄로 접어 두고 누르면 펼친다.
     펼친 상태는 S.ui.folds 에 남겨, 화면을 다시 그려도 그대로 유지된다.
     지금 열려 있는 화면이 그 안에 있으면 처음부터 펼쳐 둔다(지금 어디인지 보이게). */
  function navFold({ key, label, ic, items }) {
    const folds = (S.ui.folds = S.ui.folds || {});
    const open = folds[key] === undefined ? items.some((i) => i.active) : !!folds[key];
    return h`
      <button type="button" class="nav-item nav-fold ${open ? "is-open" : ""}" data-action="nav-fold" data-arg="${key}"
        aria-expanded="${open ? "true" : "false"}" aria-controls="navfold-${key}">
        ${icon(ic)}<span class="nav-label">${label}</span>${icon("chevronDown")}
      </button>
      ${open ? h`
        <div class="nav-sub" id="navfold-${key}">
          ${items.map((i) => h`
            <a class="nav-item nav-sub-item ${i.active ? "is-active" : ""}" href="${i.href}"${i.dept ? h` data-dept="${i.dept}"` : ""}>
              ${i.dot ? h`<span class="dept-dot" style="--dc:${i.dot}"></span>` : icon(i.icon)}
              <span class="nav-label">${i.label}</span>
              ${i.count ? h`<span class="nav-count ${i.accent ? "accent" : ""}">${i.count}</span>` : ""}
              ${i.lock ? h`<span class="nav-lock" style="color:var(--gray-40);display:flex">${U.raw(icon("lock"))}</span>` : ""}
            </a>`)}
        </div>` : ""}`;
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
        ${STUDENT_NAV.filter((i) => !i.show || i.show()).map(navItem)}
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

  /* ── 학생회 사이드바 (2026-12-14 단순화) ─────────────────
     “복잡하다”는 말을 듣고 16개에서 다섯 갈래로 줄였다.
       워크스페이스: 학생회 홈 · 메시지 · 아카이브
       내 부서: 내 부서 하나만 굵게 + 「다른 부서 둘러보기」(접이식, 8개 부서)
       운영: 운영 관리 한 곳(승인 · 결재 · 구성원 · 학년도를 안에서 탭으로)
       맨 아래: 내 정보 · 학생 앱으로 돌아가기
     배지(운영 관리)는 승인 대기 + 결재 대기 서류를 합친 수다. */
  function councilSidebar() {
    const route = S.router.current();
    const me = store.me();
    const canAll = store.canViewAll();
    /* 배지는 운영 관리 안의 탭과 같은 수 — 승인 대기(재신청 포함) + 결재 대기 서류. */
    const pending = store.canApprove() ? store.reviewQueueCount() : 0;
    const docs = canAll && S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount().total : 0;
    const opsCount = pending + docs;
    /* 워크스페이스 「메시지」 배지 — 선생님과의 1:1 은 소통 탭에서 따로 센다. */
    const unread = store.councilUnread();
    const myDept = store.deptOf(me);
    const opsActive = route.name === "admin" || route.name === "teacher";
    const deptActive = route.name === "dept" && !!myDept && route.param === myDept.id;
    const deptItems = (store.state.departments || []).map((d) => ({
      label: d.name + (myDept && myDept.id === d.id ? " · 내 부서" : ""),
      href: "#/dept/" + d.id,
      dept: d.id,
      dot: d.color,
      active: route.name === "dept" && route.param === d.id,
      lock: !canAll && !(myDept && myDept.id === d.id),
    }));
    const votesOn = S.votes && S.votes.isManager();
    return h`
      <div class="nav-section">
        <div class="nav-section-label">워크스페이스</div>
        <a class="nav-item ${route.name === "council" ? "is-active" : ""}" href="#/council">${icon("layers")}<span class="nav-label">학생회 홈</span></a>
        <a class="nav-item ${route.name === "messages" ? "is-active" : ""}" href="#/messages">${icon("chat")}<span class="nav-label">메시지</span>${unread ? h`<span class="nav-count accent">${unread}</span>` : ""}</a>
        <a class="nav-item ${route.name === "archive" ? "is-active" : ""}" href="#/archive">${icon("archive")}<span class="nav-label">아카이브</span></a>
      </div>
      <div class="nav-section">
        <div class="nav-section-label">내 부서</div>
        ${myDept ? h`
          <a class="nav-item nav-mine ${deptActive ? "is-active" : ""}" href="#/dept/${myDept.id}" data-dept="${myDept.id}">
            <span class="dept-dot" style="--dc:${myDept.color}"></span>
            <span class="nav-label">${myDept.name}</span>
          </a>` : h`
          <a class="nav-item nav-mine ${route.name === "dept" && !route.param ? "is-active" : ""}" href="#/dept">
            ${icon("building")}<span class="nav-label">부서 고르기</span>
          </a>`}
        ${navFold({ key: "council-depts", label: "다른 부서 둘러보기", ic: "building", items: deptItems })}
      </div>
      ${canAll || votesOn ? h`
      <div class="nav-section">
        <div class="nav-section-label">운영</div>
        ${canAll ? h`
          <a class="nav-item ${opsActive ? "is-active" : ""}" href="#/admin">
            ${icon("settings")}<span class="nav-label">운영 관리</span>
            ${opsCount ? h`<span class="nav-count accent">${opsCount}</span>` : ""}
          </a>` : ""}
        ${votesOn ? h`
          <a class="nav-item ${route.name === "votes" ? "is-active" : ""}" href="#/votes">${icon("vote")}<span class="nav-label">학교 투표</span></a>` : ""}
      </div>` : ""}
      <div class="nav-section">
        <a class="nav-item ${route.name === "me" ? "is-active" : ""}" href="#/me/council">${icon("user")}<span class="nav-label">내 정보</span></a>
        <a class="nav-item back-student" href="#/home">${icon("arrowLeft")}<span class="nav-label">학생 앱으로 돌아가기</span></a>
      </div>`;
  }

  /* ── 선생님 사이드바 (2026-12-14 단순화) ─────────────────
     10개에서 다섯 줄로 줄였다. 아침선도와 급식선도는 「선도 벌점 관리」 한 화면으로 묶고,
     명렬표·공지사항·학교 투표·아카이브는 「학교 현황」 하나로 접어 두었다.
     배지: 승인·결재 = 가입 신청 + 결재 대기 서류, 선도 벌점 = 부여할 아침·급식 벌점. */
  function teacherSidebar() {
    const route = S.router.current();
    const pendingUsers = store.reviewQueueCount();
    const docWait = (S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount() : { total: 0 }).total;
    const dueRows = store.morningPendingRecords().length;
    const lunchDue = store.lunchList().filter((r) => Math.floor((r.count || 0) / 2) > 0).length;
    const unread = store.totalUnread();
    const onDuty = route.name === "teacher-morning" || route.name === "teacher-lunch";
    const item = (label, ic, href, count, active) => h`
      <a class="nav-item ${active ? "is-active" : ""}" href="${href}" aria-current="${active ? "page" : "false"}">
        ${icon(ic)}<span class="nav-label">${label}</span>
        ${count ? h`<span class="nav-count accent">${count}</span>` : ""}
      </a>`;
    const schoolItems = [
      { label: "명렬표", icon: "users", href: "#/admin/roster", active: route.name === "admin" && (route.param === "roster" || route.param === "years") },
      { label: "가입 승인", icon: "userPlus", href: "#/admin/approvals", active: route.name === "admin" && route.param === "approvals", count: pendingUsers, accent: true },
      { label: "공지사항", icon: "megaphone", href: "#/notices", active: route.name === "notices" },
      { label: "학교 투표", icon: "vote", href: "#/votes", active: route.name === "votes" },
      { label: "학생회 아카이브", icon: "archive", href: "#/archive", active: route.name === "archive" },
    ];
    return h`
      <div class="nav-section">
        <div class="nav-section-label">선생님</div>
        ${item("선생님 홈", "home", "#/teacher-home", 0, route.name === "teacher-home")}
        ${item("승인 · 결재", "checkCircle", "#/teacher", pendingUsers + docWait, route.name === "teacher" || (route.name === "admin" && (route.param === "approvals" || route.param === "review")))}
        ${item("선도 벌점 관리", "sun", "#/teacher-morning", dueRows + lunchDue, onDuty)}
        ${item("메시지", "chat", "#/messages", unread, route.name === "messages")}
      </div>
      <div class="nav-section">
        <div class="nav-section-label">학교</div>
        ${navFold({ key: "teacher-school", label: "학교 현황", ic: "school", items: schoolItems })}
      </div>
      <div class="nav-section">
        <a class="nav-item ${route.name === "me" ? "is-active" : ""}" href="#/me">${icon("user")}<span class="nav-label">내 정보</span></a>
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
      council: "학생회 워크스페이스", messages: "메시지", "teacher-dm": "선생님 메시지", archive: "아카이브", admin: "관리자 콘솔", dept: "부서",
      teacher: "결재함", guide: "서울미술고등학교+ 안내", login: "로그인 · 회원가입", pending: store.me()?.signupRole === "teacher" ? "선생님 가입 승인" : "재학생 인증", welcome: "로그인 · 회원가입",
      me: "내 정보",
      "teacher-home": "선생님 홈", "teacher-morning": "아침선도 벌점", "teacher-lunch": "급식선도",
    };
    const isCouncil = mode() === "council";
    const m = mode();
    const root = m === "teacher"
      ? { href: "#/teacher-home", label: "선생님" }
      : isCouncil ? { href: "#/council", label: "학생회" } : { href: "#/home", label: "학생" };
    /* 경로 마지막 칸 — 관리자 콘솔은 탭마다 이름이 다르고(가입 · 인증 승인 / 구성원 관리 /
       학년도 · 명렬표), 학생회 일정·급식선도는 학생회 홈 아래의 화면이다(2026-12-14). */
    let here = dept ? dept.name : labels[route.name] || "서울미술고등학교+";
    if (route.name === "admin" && ADMIN_TITLES[route.param]) here = ADMIN_TITLES[route.param];
    if (route.name === "council" && route.param === "schedule") here = "학생회 일정";
    if (route.name === "council" && route.param === "lunch") here = "급식선도";
    return h`
      <nav class="crumbs" aria-label="현재 위치">
        <a href="${root.href}">${root.label}</a><span class="sep">/</span>
        <span class="here">${here}</span>
      </nav>`;
  }

  function topbar() {
    const me = store.me();
    const notices = store.unreadNotices();
    const unread = me ? store.totalUnread() : 0;
    /* 학생회 임원은 머리끝 오른쪽 프로필이 공간 전환 토글이 된다.
       학생 홈은 좁은 화면에서 홈 머리끝에 같은 토글이 있으므로 거기서는 겹치지 않게 두지 않고,
       넓은 화면(1024px~)은 홈 머리끝을 감추므로 이 토글이 그 자리를 맡는다(2026-12-14).
       좁은 화면에서 홈일 때만 CSS 로 숨긴다(css/tablet.css).
       선생님은 학생·학생회 공간을 오가지 않으므로 전환 알약 없이
       일반 학생과 똑같은 프로필 버튼(아바타)만 둔다. */
    const spacePill = me && store.isCouncilMember() && !store.isTeacher();
    return h`
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="icon-btn menu-btn" data-action="open-drawer" aria-label="메뉴 열기" aria-controls="sidebar" aria-expanded="false">
            ${icon("menu2")}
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
    const route = S.router.current();
    /* 선생님 탭 (2026-12-14): 홈 · 결재·승인 · 선도 벌점 · 메시지 · 전체 — 다섯 칸.
       아침 벌점과 급식선도는 「선도 벌점」 하나로 묶었다(같은 화면의 두 탭). */
    if (m === "teacher") {
      const dueRows = store.morningPendingRecords().length;
      const pendingUsers = store.reviewQueueCount();
      const docWait = (S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount() : { total: 0 }).total;
      const lunchDue = store.lunchList().filter((r) => Math.floor((r.count || 0) / 2) > 0).length;
      const items = [
        { id: "teacher-home", label: "홈", icon: "home", href: "#/teacher-home" },
        { id: "teacher", label: "결재·승인", icon: "checkCircle", href: "#/teacher", count: pendingUsers + docWait },
        { id: "teacher-morning", label: "선도 벌점", icon: "sun", href: "#/teacher-morning", count: dueRows + lunchDue },
        { id: "messages", label: "메시지", icon: "chat", href: "#/messages", count: store.totalUnread() },
      ];
      /* 가입 승인·결재함(관리자 콘솔 안)도 「결재·승인」 한 자리다 — 하단 탭이 같이 켜진다. */
      const adminApprove = route.name === "admin" && (route.param === "approvals" || route.param === "review");
      const activeId = route.name === "teacher-lunch" ? "teacher-morning" : adminApprove ? "teacher" : route.name;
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
    /* 학생회 탭 (2026-12-14): 홈 · 내 부서 · 메시지 · 운영 · 아카이브 — 다섯 칸 모두 링크.
       「전체」 버튼은 하단 바에서 빼고 운영 자리를 넣었다 — 전체 메뉴는 상단 헤더의
       햄버거와 왼쪽 스와이프(드로어)로 연다. 「내 정보」도 드로어(넓은 화면은 사이드바)에서 연다. */
    const councilItems = [
      { id: "council", label: "홈", icon: "layers", href: "#/council" },
      myDept
        ? { id: myDept.id, label: "내 부서", icon: myDept.icon, href: "#/dept/" + myDept.id }
        : { id: "_hub", label: "내 부서", icon: "building", href: "#/dept" },
      { id: "messages", label: "메시지", icon: "chat", href: "#/messages" },
      { id: "admin", label: "운영", icon: "settings", href: "#/admin" },
      { id: "archive", label: "아카이브", icon: "archive", href: "#/archive" },
    ];
    /* 운영 칸의 수 — 사이드바 「운영 관리」 배지와 같은 기준(승인 대기 + 결재 대기 서류). */
    const opsCount = (store.canApprove() ? store.reviewQueueCount() : 0) +
      (store.canViewAll() && S.teacher && S.teacher.docWaitCount ? S.teacher.docWaitCount().total : 0);
    /* 학생 탭: 홈 · 학교생활 · 소통 · 학교소식 · 내 정보 (2026-12-13).
       앞의 네 칸 중 셋은 화면 위쪽 세그먼트로 급식/시간표/학사일정처럼 하위 기능을 오간다.
       예전 개별 주소(#/meals·#/community…)는 그대로 살아 있고, 그 주소로 들어와도
       이 탭과 세그먼트가 함께 켜진다. */
    const here = GROUP_OF[S.router.current().name];
    const studentActive = S.router.current().name === "home"
      ? "home"
      : here ? here.group : S.shell.active;
    /* 소통 탭 — 커뮤니티·인권 Ask·선생님 메시지. 학생·학생회 임원 모두 선생님과의 1:1
       안 읽은 수를 소통 탭에 단다(학생회 워크스페이스 메시지는 다른 자리라 빼 둔다). */
    const studentItems = STUDENT_GROUPS.map((g) => ({
      ...g,
      count: g.id === "talk" && !store.isTeacher() ? store.teacherDmUnread() : 0,
    }));
    const items = m === "council"
      ? councilItems
      : studentItems.map((g) => ({ id: g.id, label: g.label, icon: g.icon, href: g.href, count: g.count }));
    /* 학생회 다섯 칸이 어느 화면에서 켜지는지 (2026-12-14).
       운영 관리·선생님 화면 → 운영, 아카이브 → 아카이브, 메시지 → 메시지,
       부서 화면 → 내 부서, 학생회 홈(일정·급식선도 포함) → 홈. */
    const councilRoute = S.router.current().name;
    const councilActive = councilRoute === "admin" || councilRoute === "teacher"
      ? "admin"
      : councilRoute === "archive"
        ? "archive"
        : councilRoute === "messages"
          ? "messages"
          : councilRoute === "dept"
            ? (myDept ? myDept.id : "_hub")
            : councilRoute === "council"
              ? "council"
              : "";
    const activeId = m === "council" ? councilActive : studentActive;
    return h`
      <nav class="bottom-nav ${m === "student" ? "is-student" : ""}" aria-label="하단 메뉴">
        <div class="bottom-nav-inner">
          ${items.map((i) => {
            const n = m === "council"
              ? (i.id === "messages" ? store.councilUnread() : i.id === "admin" ? opsCount : 0)
              : (i.count || 0);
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

  /* ── 묶음의 세그먼트(서브탭) ──────────────────────────────
     「학교생활 · 소통 · 학교소식」안에서 급식/시간표/학사일정 처럼
     바로 옆 화면으로 건너뛰는 한 줄. 학생회(홈 · 내 부서 · 운영 관리)와
     선생님(선도 벌점 · 승인·결재 · 학교 현황)도 같은 모양을 쓴다.
     탭은 링크라 주소가 그대로 남고, 기존 주소로 들어와도 같은 자리가 켜진다. */
  function groupBar() {
    const seg = segGroup();
    if (!seg) return "";
    /* 다섯 칸이 넘으면 좁은 화면(390px)에서 글자가 잘리므로 조금 조밀하게 그리고,
       수 배지는 그때만 감춘다(칸 이름이 먼저다 — 수는 그 화면 안에 그대로 보인다). */
    const dense = seg.tabs.length >= 5;
    return h`
      <nav class="seg-bar ${dense ? "is-dense" : ""}" aria-label="${seg.label}">
        <div class="seg-track" role="tablist">
          ${seg.tabs.map((t) => h`
            <a class="seg-item ${t.id === seg.active ? "is-active" : ""}" role="tab" href="${t.href}"
              aria-selected="${t.id === seg.active ? "true" : "false"}">
              <span>${t.label}</span>
              ${t.count && !dense ? h`<span class="seg-count">${t.count > 99 ? "99+" : t.count}</span>` : ""}
            </a>`)}
        </div>
      </nav>`;
  }

  /* ── 사이드바 드로어 (좁은 화면) ───────────────────────────
     1023px 이하에서는 왼쪽 사이드바가 화면 밖에 있다가 머리끝 `=` 버튼이나
     왼쪽 끝에서의 오른쪽 드래그로 들어온다. 딤드 배경을 누르거나 왼쪽으로
     밀면 다시 들어간다. 화면을 다시 그리지 않고 클래스만 바꿔 부드럽게 움직인다. */
  let drawerOpen = false;
  const isNarrow = () => !!(window.matchMedia && window.matchMedia("(max-width: 1023px)").matches);
  function drawerWidth() {
    const el = document.querySelector(".sidebar");
    return el ? el.getBoundingClientRect().width || 288 : 288;
  }
  function paintDrawer() {
    const app = U.byId("app");
    if (!app) return;
    app.classList.toggle("drawer-open", drawerOpen);
    if (!drawerOpen) {
      app.classList.remove("is-dragging");
      app.style.removeProperty("--drawer-x");
      app.style.removeProperty("--drawer-p");
    }
    document.body.classList.toggle("drawer-lock", drawerOpen && isNarrow());
    document.querySelectorAll(".menu-btn").forEach((btn) => {
      btn.setAttribute("aria-expanded", drawerOpen ? "true" : "false");
    });
  }
  function setDrawer(open) {
    if (open && !isNarrow()) return;
    drawerOpen = !!open;
    paintDrawer();
  }

  /* 터치 드래그 — 손가락을 따라 사이드바가 움직인다.
     · 세로로 더 많이 움직인 터치(스크롤)와 가로 스크롤 영역에서 시작한 터치는 건드리지 않는다.
     · 왼쪽 70px 안에서 시작한 오른쪽 드래그만 연다(2026-12-14 — 30px은 너무 좁아서
       손가락이 살짝 떨어지면 드로어 대신 사파리 뒤로가기가 먹혔다. 실기기 제보).
     · 열린 뒤에는 사이드바·딤드 배경을 왼쪽으로 밀어 닫는다. */
  let drag = null;
  const EDGE_OPEN = 70;   /* 드로어를 끌어오기 시작할 수 있는 왼쪽 여백(px) */
  const HSCROLL = ".mw-days, .chip-row, .seg-track, .table-wrap, .home-trip, .chan-swipe, .cal-grid, .ttg-card, .hero-news";
  function drawerTouchStart(e) {
    if (!isNarrow() || drag || e.touches.length !== 1) return;
    const t = e.touches[0];
    const target = e.target;
    if (!drawerOpen) {
      if (t.clientX > EDGE_OPEN) return;
      if (target.closest && target.closest(HSCROLL)) return;
      drag = { dir: 1, x0: t.clientX, y0: t.clientY, dx: 0, t0: Date.now(), started: false };
    } else {
      if (!(target.closest && (target.closest(".sidebar") || target.closest(".scrim")))) return;
      drag = { dir: -1, x0: t.clientX, y0: t.clientY, dx: 0, t0: Date.now(), started: false };
    }
  }
  function drawerTouchMove(e) {
    if (!drag) return;
    const t = e.touches[0];
    const dx = t.clientX - drag.x0;
    const dy = t.clientY - drag.y0;
    if (!drag.started) {
      if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
      /* 가로보다 세로로 많이 움직였으면 스크롤이다 — 사이드바를 건드리지 않는다. */
      if (Math.abs(dx) <= Math.abs(dy) * 1.5) { drag = null; return; }
      if (dx * drag.dir <= 0) { drag = null; return; }
      drag.started = true;
      /* 드래그로 판정된 순간 바로 브라우저의 가로 스와이프(뒤로가기)·바운스를 막는다.
         이 한 줄이 늦으면 iOS 사파리가 먼저 제스처를 가로채 화면이 옆으로 튄다. */
      if (e.cancelable) e.preventDefault();
      const app = U.byId("app");
      if (app) {
        app.classList.add("is-dragging");
        app.classList.add("drawer-open");
      }
    }
    if (e.cancelable) e.preventDefault();
    const w = drawerWidth();
    let p = drag.dir === 1 ? dx / w : 1 + dx / w;
    p = Math.max(0, Math.min(1, p));
    drag.dx = dx;
    drag.p = p;
    const app = U.byId("app");
    if (app) {
      app.style.setProperty("--drawer-x", Math.round(-w * (1 - p)) + "px");
      app.style.setProperty("--drawer-p", String(Math.round(p * 100) / 100));
    }
  }
  function drawerTouchEnd() {
    if (!drag) return;
    const d = drag;
    drag = null;
    const app = U.byId("app");
    if (app) {
      app.classList.remove("is-dragging");
      app.style.removeProperty("--drawer-x");
      app.style.removeProperty("--drawer-p");
    }
    if (!d.started) return;
    const elapsed = Math.max(1, Date.now() - d.t0);
    const speed = Math.abs(d.dx) / elapsed;   /* px/ms */
    const p = d.p || 0;
    const willOpen = d.dir === 1 ? (p > 0.4 || speed > 0.45) : !(p < 0.6 || speed > 0.45);
    drawerOpen = willOpen;
    if (app) app.classList.toggle("drawer-open", drawerOpen);
    paintDrawer();
  }

  function scrim() {
    return h`<button type="button" class="scrim" data-action="close-drawer" aria-label="메뉴 닫기" tabindex="-1"></button>`;
  }

  S.shell = {
    active: "home",
    groupBar,
    openDrawer: () => setDrawer(true),
    closeDrawer: () => setDrawer(false),
    toggleDrawer: () => setDrawer(!drawerOpen),
    isDrawerOpen: () => drawerOpen,
    isTabScreen,
    routeTitle,
    parentPath,
    isDocFocus,

    /* 사이드바만 다시 그리기 — 접이식 메뉴(다른 부서 둘러보기 · 학교 현황)를 펼칠 때.
       화면 본문은 그대로라 통째로 다시 그리면 오히려 스크롤·입력칸이 튄다. */
    refreshSidebar() {
      const el = document.querySelector(".sidebar");
      if (!el) return;
      const tmp = document.createElement("div");
      tmp.innerHTML = sidebar();
      const next = tmp.firstElementChild;
      if (!next) return;
      el.replaceWith(next);
      paintDrawer();
    },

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
      const routeNow = S.router.current();
      const seg = segGroup(routeNow);
      const inGroup = !!seg;
      /* 좁은 화면의 사이드바 드로어 — 열린 상태면 다시 그려도 그대로 열려 있게. */
      app.className = "app-shell"
        + (drawerOpen && isNarrow() ? " drawer-open" : "")
        + (inGroup ? " group-screen" : "")
        + (seg && mode() !== "student" ? " group-wide" : "")
        + (isDocFocus(routeNow) ? " is-doc-focus" : "");
      const tabScreen = opts.tabScreen !== false;
      /* 같은 화면을 데이터 변화로 다시 그릴 때는 입장 애니메이션을 다시 돌리지 않는다
         (매번 화면이 위로 올라오며 깜박이는 원인) */
      const animate = opts.animate !== false;
      app.innerHTML = h`
        ${sidebar()}
        <div class="main">
          ${tabScreen ? topbar() : subbar()}
          <main class="content" id="mainContent">
            ${tabScreen ? groupBar() : ""}
            <div class="page ${animate ? "" : "no-anim"}" id="pageRoot">${U.raw(content)}</div>
            ${footer()}
          </main>
        </div>
        ${scrim()}
        ${bottomNav()}`;
      paintDrawer();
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

  /* 드로어 제스처 — 터치 기기에서만 의미가 있다(마우스는 머리끝 `=` 버튼).
     touchmove는 preventDefault로 세로 스크롤을 막아야 해서 passive:false. */
  document.addEventListener("touchstart", drawerTouchStart, { passive: true });
  document.addEventListener("touchmove", drawerTouchMove, { passive: false });
  document.addEventListener("touchend", drawerTouchEnd, { passive: true });
  document.addEventListener("touchcancel", drawerTouchEnd, { passive: true });
  /* 창 폭이 넓어지면(회전·분할화면 해제) 드로어 상태를 풀어 둔다. */
  window.addEventListener("resize", () => {
    if (!isNarrow() && drawerOpen) {
      drawerOpen = false;
      paintDrawer();
    }
    if (!isNarrow()) document.body.classList.remove("drawer-lock");
  });
})();
