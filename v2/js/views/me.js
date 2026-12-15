/* ============================================================
   SGMS v2 — 내 정보 (프로필 · 설정 · 공간 전환 · 로그아웃)
   ============================================================
   좁은 화면(하단 탭바가 뜨는 폭)에서는 왼쪽 사이드바(드로어)를 쓰지 않는다.
   그래서 사이드바에만 있던 것들 — 프로필 · 알림 설정 · 학생회 모드 전환 ·
   로그아웃 — 을 하단 탭 「내 정보」에서 모두 열 수 있게 한 화면이다.

   주소
     #/me           학생 공간의 내 정보
     #/me/council   학생회 공간의 내 정보(사이드바·하단 탭이 학생회 메뉴로 그려진다)
   선생님 계정은 어느 주소로 들어와도 선생님 메뉴로 그린다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 이 기기의 푸시 구독 기록 — 계정 메뉴와 같은 기준(동기로 읽는 localStorage). */
  function pushOn() {
    try {
      return !!localStorage.getItem("sgms.push.sub");
    } catch (e) {
      return false;
    }
  }

  /* 설정 한 줄 — 아이콘 · 제목 · 설명 · 오른쪽(스위치 또는 화살표)
     깜박임(스위치)은 줄 전체가 하나의 스위치 역할을 한다 — 줄을 누르면 켜지고 꺼진다. */
  function row({ ic, title, sub, href, action, arg, end, on, cls = "" }) {
    const isSwitch = on !== undefined;
    const inner = h`
      <span class="me-ic">${icon(ic)}</span>
      <span class="me-row-main">
        <span class="me-row-t">${title}</span>
        ${sub ? h`<span class="me-row-s">${sub}</span>` : ""}
      </span>
      <span class="me-row-end">${isSwitch
        ? h`<span class="switch" aria-hidden="true" aria-checked="${on ? "true" : "false"}"></span>`
        : end || (href || action ? icon("chevronRight") : "")}</span>`;
    if (href) return h`<a class="me-row ${cls}" href="${href}">${inner}</a>`;
    return h`<button type="button" class="me-row ${cls}" data-action="${action}" ${arg ? h`data-arg="${arg}"` : ""}
      ${isSwitch ? h`role="switch" aria-checked="${on ? "true" : "false"}"` : ""}>${inner}</button>`;
  }
  function sectionLabel(text) {
    return h`<h2 class="me-sec">${text}</h2>`;
  }

  S.views.me = function () {
    const me = store.me();
    const guest = !me;
    const councilSpace = S.router.current().param === "council";
    const teacher = store.isTeacher();
    const council = store.isCouncilMember() && !teacher;
    const approved = !!me && me.status === "approved";
    const pending = !!me && me.status === "pending";
    const rejected = !!me && me.status === "rejected";
    const dept = me ? store.deptOf(me) : null;
    const myClass = guest ? "" : store.myClassLabel();
    const kind = me ? store.roleKind(me) : "";
    const canInstall = !(S.install && S.install.isStandalone && S.install.isStandalone());
    const alertsOn = store.messageAlerts();
    /* 학생 화면의 안 읽은 메시지는 선생님과의 1:1 뿐이다 — 학생회 공간은 워크스페이스 메시지.
       (머리끝 「메시지 N」 알약이 그 자리로 간다, 2026-12-16) */
    const dmOnly = !teacher && !councilSpace;
    const unread = me ? (dmOnly ? store.teacherDmUnread() : store.totalUnread()) : 0;

    /* ── 프로필 ─────────────────────────────────────────── */
    const hero = guest
      ? h`
        <section class="me-hero is-guest">
          <span class="me-ava">${icon("user")}</span>
          <div class="me-hero-main">
            <div class="me-name">게스트</div>
            <div class="me-sub">로그인하면 학번·부서·내 기록이 함께 열려요</div>
          </div>
          <a class="btn btn-sm" href="#/welcome">로그인</a>
        </section>`
      : h`
        <section class="me-hero">
          <span class="me-ava">${UI.avatar(me, "avatar-xl")}</span>
          <div class="me-hero-main">
            <div class="me-name">
              ${me.name}
              ${me.verified && !pending ? U.raw('<span class="verified-mark" title="재학생 인증">✓</span>') : ""}
            </div>
            <div class="me-sub">${[
              myClass,
              pending ? "재학생 인증 심사 중" : rejected ? "가입 승인되지 않음" : store.roleDisplay(me),
              dept && !pending && kind !== "student" ? dept.name : "",
            ].filter(Boolean).join(" · ")}</div>
            <div class="me-chips">
              ${approved ? "" : UI.badge(me.status)}
              ${dept && kind !== "student" ? UI.deptChip(dept) : ""}
              ${me.studentId ? h`<span class="me-chip">${me.studentId}</span>` : ""}
            </div>
          </div>
        </section>`;

    /* ── 공간 전환 · 심사 안내 ───────────────────────────── */
    let space = "";
    if (teacher) {
      space = "";
    } else if (pending || rejected) {
      space = h`
        <a class="me-space" href="${pending ? "#/pending" : "#/login"}">
          <span class="me-ic is-brand">${icon(pending ? "clock" : "lock")}</span>
          <span class="me-row-main">
            <span class="me-row-t">${pending ? "재학생 인증을 확인하고 있어요" : "가입이 승인되지 않았어요"}</span>
            <span class="me-row-s">${pending ? "승인되면 우산 대여·인권 Ask·커뮤니티가 열려요" : "사유를 확인하고 다시 신청할 수 있어요"}</span>
          </span>
          <span class="me-row-end">${icon("chevronRight")}</span>
        </a>`;
    } else if (council) {
      space = councilSpace
        ? h`
          <a class="me-space" href="#/home">
            <span class="me-ic is-brand">${icon("arrowLeft")}</span>
            <span class="me-row-main">
              <span class="me-row-t">학생 화면으로 돌아가기</span>
              <span class="me-row-s">급식·시간표·공지처럼 학생 화면을 봐요</span>
            </span>
            <span class="me-row-end">${icon("chevronRight")}</span>
          </a>`
        : h`
          <a class="me-space" href="#/council">
            <span class="me-ic is-brand">${icon("layers")}</span>
            <span class="me-row-main">
              <span class="me-row-t">학생회 워크스페이스로 전환</span>
              <span class="me-row-s">부서 운영·결재·메시지는 학생회 공간에서 열려요</span>
            </span>
            <span class="me-row-end">${icon("chevronRight")}</span>
          </a>`;
    }

    /* ── 설정 ───────────────────────────────────────────── */
    const settings = [];
    if (guest) {
      settings.push(row({ ic: "key", title: "로그인 · 회원가입", sub: "학번으로 가입하고 재학생 인증을 받아요", href: "#/welcome" }));
      settings.push(row({ ic: "user", title: "학생 정보 변경", sub: "이 기기에 적어 둔 이름·학번", action: "student-profile" }));
    } else {      settings.push(row({
        ic: "user", title: "프로필 보기",
        sub: kind === "student" ? "이름 · 학번 · 권한 확인" : [me.studentId, me.position].filter(Boolean).join(" · "),
        action: "profile",
      }));
      settings.push(row({
        ic: "shield", title: "내 벌점",
        sub: "선도 벌점 기록 확인",
        href: "#/my-record",
      }));
      settings.push(row({
        ic: "bell", title: "앱 안에서 메시지 알림",
        sub: alertsOn ? "새 메시지가 오면 화면 안에서 알려 줘요" : "화면 안 알림을 꺼 두었어요",
        action: "toggle-message-alerts",
        on: alertsOn,
      }));
      settings.push(row({
        ic: "send", title: "실시간 푸시 알림",
        sub: pushOn() ? "이 기기에서 알림을 받고 있어요" : "공지·답변·벌점 알림을 기기로 받아요",
        action: "push-settings",
      }));
    }
    /* 화면 테마 — 이 기기에만 저장되는 표시 설정. 로그인 전에도 바꿀 수 있다. */
    if (S.theme) {
      const mode = S.theme.get();
      const label = { auto: "자동 (기기 설정)", light: "항상 밝게", dark: "항상 어둡게" }[mode] || "자동 (기기 설정)";
      const sub = councilSpace
        ? `${label} · 학생 화면으로 돌아가면 적용돼요`
        : mode === "auto"
          ? `${label} · 지금 ${S.theme.systemDark() ? "어둡게" : "밝게"}`
          : `${label} · 기기 설정과 상관없이`;
      settings.push(row({ ic: "palette", title: "화면 테마", sub, action: "theme-settings" }));
    }
    if (canInstall) {
      settings.push(row({ ic: "download", title: "홈 화면에 추가", sub: "앱처럼 열고 알림도 받아요", action: "install-guide" }));
    }
    settings.push(row({ ic: "info", title: "서울미술고등학교+ 안내", sub: "화면과 메뉴 사용법", href: "#/guide" }));

    /* ── 학생회 · 선생님 도구 (사이드바에만 있던 것들) ───── */
    const tools = [];
    if (council && approved) {
      const pendingCount = store.reviewQueueCount();
      if (councilSpace) {
        tools.push(row({ ic: "archive", title: "아카이브", sub: "지난 문서·기록 모아 보기", href: "#/archive" }));
        if (store.canApprove()) {
          tools.push(row({
            ic: "userPlus", title: "가입 · 인증 승인",
            sub: pendingCount ? `기다리는 신청 ${pendingCount}건` : "신규·재신청 건 확인",
            href: "#/admin/approvals",
            end: pendingCount ? h`<span class="me-count">${pendingCount}</span>` : "",
          }));
        }
        if (store.canViewAll()) {
          tools.push(row({ ic: "users", title: "구성원 관리", sub: "부서·직책·권한 바꾸기", href: "#/admin/members" }));
        }
        tools.push(row({ ic: "checkCircle", title: "결재함", sub: "부서가 올린 문서 확인", href: "#/teacher" }));
        if (store.canApprove()) {
          tools.push(row({ ic: "refresh", title: "학년도 · 명렬표", sub: "새 학년도로 넘기기", href: "#/admin/years" }));
        }
        const depts = store.canViewAll()
          ? store.state.departments
          : [store.dept(me.deptId)].filter(Boolean);
        depts.forEach((d) => tools.push(row({ ic: d.icon, title: d.name, sub: "부서 화면 열기", href: "#/dept/" + d.id })));
      } else {
        tools.push(row({ ic: "layers", title: "학생회 워크스페이스", sub: "부서 운영·결재·메시지", href: "#/council" }));
      }
    }
    if (teacher && approved) {
      const pendingCount = store.reviewQueueCount();
      tools.push(row({
        ic: "userPlus", title: "가입 승인",
        sub: pendingCount ? `기다리는 신청 ${pendingCount}건` : "신규·재신청 건 확인",
        href: "#/admin/approvals",
        end: pendingCount ? h`<span class="me-count">${pendingCount}</span>` : "",
      }));
      tools.push(row({ ic: "users", title: "명렬표", sub: "학생 명단 확인", href: "#/admin/roster" }));
      tools.push(row({ ic: "megaphone", title: "공지사항", sub: "학생회 공지 보기", href: "#/notices" }));
      tools.push(row({ ic: "vote", title: "학교 투표", sub: "진행 중인 투표", href: "#/votes" }));
      tools.push(row({ ic: "archive", title: "아카이브", sub: "지난 문서·기록 모아 보기", href: "#/archive" }));
    }

    return h`
      <div class="app-screen me-screen">
        <div class="app-bar">
          <div class="app-bar-main">
            <h1 class="app-bar-title">내 정보</h1>
            <span class="app-bar-sub">${teacher ? "선생님 계정" : councilSpace ? "학생회 계정" : "내 계정과 알림 설정"}</span>
          </div>
          ${unread ? h`<a class="pill-ghost" href="#/${dmOnly ? "teacher-dm" : "messages"}">${icon("chat")} 메시지 ${unread > 99 ? "99+" : unread}</a>` : ""}
        </div>

        ${hero}
        ${space}

        ${sectionLabel("설정")}
        <div class="me-list">${settings}</div>

        ${tools.length ? h`${sectionLabel(teacher ? "선생님 도구" : council ? "학생회 운영" : "바로가기")}<div class="me-list">${tools}</div>` : ""}

        ${guest ? "" : h`
          <button type="button" class="me-logout" data-action="logout">${icon("logout")} 로그아웃</button>`}
        <p class="app-foot-note">${icon("info")}<span>서울미술고등학교+ v2 · 알림은 홈 화면에 추가한 앱에서 받을 수 있어요.</span></p>
      </div>`;
  };
})();
