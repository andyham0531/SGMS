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

  const COUNCIL_ROUTES = ["council", "messages", "archive", "dept", "admin", "teacher"];
  /* 승인된 재학생만 쓰는 화면 — 우산 대여 · 인권 Ask · 커뮤니티(목록·상세) · 학교 투표.
     승인 대기·가입 거부·비로그인은 각 상태에 맞는 안내로 막는다(app.js render 참고). */
  const APPROVED_ROUTES = ["umbrella", "ask", "community", "votes"];
  /* 선생님 전용 화면 — 로그인·승인과 별개로 “선생님 계정”만 열린다. */
  const TEACHER_ROUTES = ["teacher-home", "teacher-morning", "teacher-lunch"];
  const TITLES = {
    home: "학생 홈", meals: "오늘의 급식", timetable: "시간표", calendar: "학사일정",
    umbrella: "우산 대여", ask: "인권 Ask", community: "커뮤니티", "my-record": "내 벌점", notices: "공지사항",
    "school-news": "학교 소식", votes: "학교 투표", me: "내 정보",
    council: "학생회 워크스페이스", messages: "메시지", "teacher-dm": "선생님 메시지", archive: "아카이브",
    admin: "운영 관리", teacher: "결재함", guide: "서울미술고등학교+ 안내",
    "teacher-home": "선생님 홈", "teacher-morning": "선도 벌점 관리", "teacher-lunch": "급식선도",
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

  /* ── 쓰던 칸을 지키는 장치 ─────────────────────────────────
     자동 저장·Firestore 에코 스냅샷이 올 때마다 화면을 통째로 다시 그리면
     쓰던 칸의 포커스·커서·스크롤이 끈겨 “새로고침된 것처럼” 느꼈다.
     ① 문서 편집기(.srep-editor) 안에 커서가 있는 동안은 아예 다시 그리지 않고
        미뤄 두었다가, 입력칸에서 손을 뗐을 때 한 번만 반영한다.
     ② 그래도 다시 그려야 할 때는 포커스·선택 영역·내부 스크롤·아직 저장 전인 글자를
        그대로 되삐린다. */
  const LIVE_EDITOR = ".srep-editor";
  /* 사용자가 직접 고친 칸 — 화면을 다시 그릴 때 이 칸의 글자만 되살린다.
     (다른 사람이 바꾼 값이나 프로그램이 채운 값은 그대로 새로 그려진 값을 쓴다) */
  const dirtyDocFields = new Set();
  const SCROLL_KEEP = ["#mainContent", ".content", ".srep-editor", ".orpt-rows", ".srep-preview", ".table-wrap"];

  function focusedField() {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    const tag = String(el.tagName || "").toLowerCase();
    if (tag !== "input" && tag !== "textarea" && !el.isContentEditable) return null;
    return el;
  }
  /* 지금 커서가 문서 작성용 입력칸(기획안·예산안·체육 보고서) 안에 있는지 */
  function editingDoc() {
    const el = focusedField();
    return el && el.closest ? el.closest(LIVE_EDITOR) : null;
  }
  /* 다시 그린 뒤 같은 칸을 찾기 위한 열쇠 — id, 없으면 자동 저장 칸의 data-* 속성 */
  function fieldKey(el) {
    if (!el) return null;
    if (el.id) return "#" + el.id;
    const attrs = ["data-pf", "data-sr", "data-sro", "data-sre", "data-or"];
    for (let i = 0; i < attrs.length; i += 1) {
      const v = el.getAttribute && el.getAttribute(attrs[i]);
      if (v != null) return "[" + attrs[i] + "=\"" + String(v).replace(/"/g, '\\"') + "\"]";
    }
    return null;
  }
  function captureEditing() {
    const cap = { key: null, sel: null, values: [], scroll: [] };
    const el = focusedField();
    if (el) {
      cap.key = fieldKey(el);
      try { cap.sel = [el.selectionStart, el.selectionEnd, el.selectionDirection || "none"]; } catch (e) { cap.sel = null; }
    }
    /* 아직 저장 전인, 사용자가 직접 고친 칸의 글자를 들고 있다가 되살린다.
       (화면이 다시 그려질 때 방금 쓴 글자를 읽어 버리는 것을 막는다) */
    if (U.qs(LIVE_EDITOR) && dirtyDocFields.size) {
      U.qsa("[data-pf], [data-sr], [data-sro], [data-sre], [data-or]").forEach((f) => {
        const k = fieldKey(f);
        if (k && dirtyDocFields.has(k)) cap.values.push([k, f.value]);
      });
    }
    SCROLL_KEEP.forEach((sel) => {
      const node = document.querySelector(sel);
      if (node && (node.scrollTop || node.scrollLeft)) cap.scroll.push([sel, node.scrollTop, node.scrollLeft]);
    });
    return cap;
  }
  function restoreEditing(cap) {
    if (!cap) return;
    cap.values.forEach(([key, val]) => {
      const node = document.querySelector(key);
      if (node && node.value !== val) {
        node.value = val;
        /* 미리보기·합계는 다시 그리기 전 값으로 돌아가 있으므로 방금 되삐린 값으로 맞춘다.
           (입력 처리기를 그대로 쓰되, 저장은 다음 자동 저장에 맡긴다) */
        node.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    if (cap.key) {
      const el = document.querySelector(cap.key);
      if (el) {
        if (document.activeElement !== el) {
          try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* 무시 */ } }
        }
        if (cap.sel && el.setSelectionRange) {
          try { el.setSelectionRange(cap.sel[0], cap.sel[1], cap.sel[2]); } catch (e) { /* 무시 */ }
        }
      }
    }
    cap.scroll.forEach(([sel, top, left]) => {
      const node = document.querySelector(sel);
      if (node) { node.scrollTop = top; node.scrollLeft = left; }
    });
  }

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
    if (route.name === "me") return S.views.me();
    if (route.name === "votes") return S.views.votes();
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
    if (route.name === "teacher-dm") return S.views.messages(route.param);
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

    /* 문서를 쓰는 중이면(칸 안에 커서가 있으면) 화면을 다시 그리지 않는다.
       자동 저장과 그 저장이 Firestore에서 되돌아오는 에코가 오면 화면이 통째로 다시 그려져
       쓰던 칸이 풀리고 커서가 처음으로 돌아가는(“새로고침처럼 튀는”) 원인이었다.
       미뤄 둔 갱신은 입력칸에서 손을 떼면(focusout) 한 번만 반영한다. */
    if (sameRoute && editingDoc()) {
      S.app.pendingRefresh = true;
      return;
    }

    /* 화면(라우트)이 바뀌면 열려 있던 모달은 함께 닫는다 — 공지 상세·편집 창을 열어 둔 채
       다른 화면으로 넘어갔을 때 이전 화면의 창이 그대로 덮여 있던 문제. */
    if (!sameRoute && lastRouteRaw !== null && UI.isModalOpen()) UI.closeAll();
    /* 다른 화면으로 넘어가면 드로어도 닫는다 — 열어 둔 채 다음 화면을 그리면
       어두운 딤드가 화면을 덮은 채 남는다(알림·링크로 들어오는 경우). */
    if (!sameRoute && S.shell.isDrawerOpen()) S.shell.closeDrawer();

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
    /* 급식은 들어올 때마다 오늘(이번 주)로, 학사일정은 필터를 전체로 연다.
       지난번에 고른 주/요일·필터가 남아 엉뚱한 날이나 빈 달력이 열리던 문제. */
    if (!sameRoute && route.name === "meals") {
      S.ui.mealWeek = 0;
      S.ui.mealSel = "";
    }
    if (!sameRoute && route.name === "calendar") {
      S.ui.calCategory = "전체";
    }
    /* 시간표는 들어올 때마다 본인 학번의 학급(20328 → 2학년 3반)으로 연다.
       친구 반을 골라 본 것은 그 화면에서만 유효한 임시 조회다(저장하지 않는다). */
    if (!sameRoute && route.name === "timetable") store.clearTimetablePick();
    /* 투표도 들어올 때마다 기본 탭(학생 진행 중 · 관리자 전체)으로 연다 */
    if (!sameRoute && route.name === "votes") S.ui.voteTab = "";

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

    /* #/teacher-dm — 「소통 → 선생님 메시지」. 학생·학생회 임원이 같은 화면을 쓴다
       (선생님과의 1:1 만. 학생회 워크스페이스 메시지 #/messages 와는 다른 화면, 2026-12-16).
       선생님 계정은 자기 메시지함에서 보므로 이 주소로 오면 그쪽으로 돌려보낸다. */
    if (route.name === "teacher-dm") {
      if (!me || me.status !== "approved") {
        if (S.db && S.db.settled === false) {
          S.shell.render(h`<div class="card card-pad">${UI.empty("lock", "확인 중이에요", "로그인 상태를 확인하고 있어요. 잠시만 기다려 주세요.")}</div>`,
            { active: route.name, tabScreen: false });
          return;
        }
        if (me && me.status === "pending") { S.router.go("pending", { replace: true }); return; }
        if (me) {
          UI.toast("승인된 계정만 메시지를 쓸 수 있어요", "warn");
          S.router.go("home", { replace: true });
          return;
        }
        S.ui.nextRoute = route.raw;
        S.router.go("login", { replace: true });
        return;
      }
      if (store.isTeacher()) {
        S.router.go("messages" + (route.param ? "/" + route.param : ""), { replace: true });
        return;
      }
      /* 방을 고르지 않고 들어오면 대화 목록부터. */
      S.ui.msgList = !route.param;
      /* 볼 수 없는 방(학생회 방 · 다른 사람 대화) 주소는 목록으로 돌린다. */
      if (route.param) {
        const ch0 = store.channel(route.param);
        if (ch0 && (!store.canSeeChannel(ch0) || !store.teacherOfDm(ch0))) S.router.go("teacher-dm", { replace: true });
      }
    }

    /* #/messages — 승인된 계정이면 누구나 연다(일반 학생은 선생님과의 1:1 만 보인다).
       방을 고르지 않고 들어오면 학생회 임원·선생님은 기본 방(「학생만 톡」·「전체 톡」)을,
       일반 학생은 대화 목록을 연다. 주소로 방을 콕 집어 들어온 경우는 그 방을 그대로 연다. */
    if (route.name === "messages") {
      if (!me || me.status !== "approved") {
        if (S.db && S.db.settled === false) {
          S.shell.render(h`<div class="card card-pad">${UI.empty("lock", "확인 중이에요", "로그인 상태를 확인하고 있어요. 잠시만 기다려 주세요.")}</div>`,
            { active: route.name, tabScreen: false });
          return;
        }
        /* 승인 대기 — 심사 화면으로. 거부·기타는 홈으로 돌려보낸다. */
        if (me && me.status === "pending") { S.router.go("pending", { replace: true }); return; }
        if (me) {
          UI.toast("승인된 계정만 메시지를 쓸 수 있어요", "warn");
          S.router.go("home", { replace: true });
          return;
        }
        S.ui.nextRoute = route.raw;
        S.router.go("login", { replace: true });
        return;
      }
      if (route.param) {
        S.ui.msgList = false;
        /* 학생회 임원이 선생님과의 1:1 주소(#/messages/<id> — 알림·푸시 링크)로 들어오면
           소통 탭의 그 대화(#/teacher-dm/<id>)로 보낸다 — 두 화면이 섞이지 않게.
           선생님 계정은 자기 메시지함 그대로이므로 돌리지 않는다. */
        if (store.isCouncilMember() && !store.isTeacher() && store.teacherOfDm(store.channel(route.param))) {
          S.router.go("teacher-dm/" + route.param, { replace: true });
          return;
        }
      }
      else if (store.isRegularStudent()) S.ui.msgList = true;   /* 일반 학생 — 대화 목록에서 시작 */
      else if (!S.ui.msgList) {
        const ch = store.defaultChannel ? store.defaultChannel() : null;
        const fallback = store.isTeacher && store.isTeacher() ? "general" : "students";
        S.router.go("messages/" + (ch?.id || fallback), { replace: true });
        return;
      }
    }
    /* 메시지를 벗어나면 목록 상태는 풀어 둔다 — 다시 들어올 때는 메인방부터. */
    if (!sameRoute && route.name !== "messages" && route.name !== "teacher-dm") S.ui.msgList = false;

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

    /* 학생회 전용 화면 진입: 로그인 + 승인 + 학생회 소속 필요
       (메시지는 일반 학생도 쓰는 화면이라 위에서 따로 막았다) */
    if (COUNCIL_ROUTES.includes(route.name) && route.name !== "messages" && (!me || me.status !== "approved" || !store.isCouncilMember())) {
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
    /* h`` 는 String 객체를 돌려주므로 값으로 비교한다. */
    const contentStr = String(content);
    if (sameRoute && contentStr === lastContent && tabScreenNow === lastTabScreen) {
      /* 화면을 그리지 않아도 예약된 후처리(모달 열기 등)는 그대로 실행한다. */
      const pending = S.app.afterFns.splice(0);
      pending.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
      return;
    }
    lastContent = contentStr;
    lastTabScreen = tabScreenNow;

    /* 다시 그리기 직전의 포커스·커서·스크롤·아직 저장 전인 글자를 들고 있다가, 그린 뒤 되삐린다.
       사용자가 방금 고친 칸이 있으면 먼저 상태에 담아 둔다 — 자동 저장이 아직 돌지 않았는데
       화면이 다시 그려지면 방금 쓴 글자가 사라지기 때문이다.
       (프로그램이 채운 값·다른 사람이 고친 값을 덮어쓰지 않도록, 손대지 않은 칸은 건드리지 않는다) */
    if (sameRoute && dirtyDocFields.size && U.qs(LIVE_EDITOR)) saveDocNow();
    const keepEdit = sameRoute ? captureEditing() : null;

    if (isAuthScreen) {
      document.body.classList.add("auth-mode");
      app.className = "auth-shell";
      app.innerHTML = content;
    } else {
      document.body.classList.remove("auth-mode");
      const active = route.name === "dept" ? (route.param || "") : route.name === "admin" ? "admin" : route.name === "teacher-dm" ? "messages" : route.name;
      const tabScreen = tabScreenNow;
      S.shell.render(content, { active: route.name === "home" ? "home" : active, tabScreen, animate: !sameRoute });
      document.body.classList.toggle("subbar-mode", !tabScreen);
    }
    if (keepEdit) restoreEditing(keepEdit);

    /* 자동 저장 때문에 편집기에서 그리지 않고 미뤄 둔 갱신이 있으면 이제 반영한다. */
    S.app.pendingRefresh = false;

    document.title = `${TITLES[route.name] || "서울미술고등학교+"} · 서울미술고등학교 학생회`;
    document.body.dataset.appscreen = ["home", "community", "notices", "timetable", "teacher-home"].includes(route.name)
      ? route.name
      : route.name === "council" && !route.param ? "council" : "";
    /* 학생회 공간에서는 워크스페이스 테마(소프트 딥 인디고).
       선생님은 학생회 공간의 화면을 열어도 밝은 선생님 톤을 유지한다
       (선생님 홈 · 아침선도 · 급식선도와 같은 흰 배경).
       메시지도 일반 학생에게는 학생 화면 톤 그대로다(선생님과의 1:1 만 보인다). */
    document.body.classList.toggle("council-mode",
      ((COUNCIL_ROUTES.includes(route.name) && (route.name !== "messages" || store.isCouncilMember()))
        || (route.name === "me" && route.param === "council")) && !store.isTeacher());
    /* 학생회 공간인지에 따라 화면 테마를 다시 맞춘다(상태바 색 포함) —
       학생회는 고유의 남색 화면을 쓰고, 학생 공간으로 돌아오면 저장된 테마로. */
    if (S.theme) S.theme.apply();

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

    if (route.name === "messages" || route.name === "teacher-dm") {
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

  /* 시간표 화면·홈 — 지금 그릴 학급의 그 주 자료가 없으면 한 번 받아 온다.
     로그인 전에 기본 학급(1학년 1반)으로 받아 둔 자료가 남아 있으면
     화면이 “불러오는 중”에 머물던 문제를 막는다(학급·주가 바뀔 때만 요청). */
  let ttSyncKey = null;
  let ttSyncing = false;
  function ensureTimetableFor(route) {
    /* 홈의 「내 반 주간 시간표」도 같은 자료를 쓴다(2026-12-13).
       학생 홈에서만, 학번이 있는 승인 계정에 한해 조용히 받아 둔다. */
    if (!route || (route.name !== "timetable" && route.name !== "home")) return;
    if (!S.neis || !S.neis.syncTimetable) return;
    if (route.name === "home" && !store.timetableMine()) return;
    if (S.db && S.db.settled === false) return;
    if (store.isDemoTimetable()) { ttSyncKey = null; return; }
    const pref = store.timetablePref();
    /* 주말이면 다가오는 등교 주간을 그린다 — 학급뿐 아니라 주가 바뀌어도 다시 받는다. */
    const weekStart = S.util.ymd(S.util.schoolWeekMonday());
    const key = pref.grade + "-" + pref.cls + "-" + weekStart;
    if (ttSyncing || ttSyncKey === key) return;
    ttSyncKey = key;
    ttSyncing = true;
    Promise.resolve(S.neis.syncTimetable(pref.grade, pref.cls, { silent: true, weekStart }))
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
    /* 문서를 쓰는 동안 미뤄 둔 화면 갱신이 있는지 */
    pendingRefresh: false,
    refresh({ focus } = {}) {
      const scrollY = window.scrollY;
      render();
      window.scrollTo({ top: scrollY, behavior: "auto" });
      if (focus) {
        const el = U.byId(focus);
        /* 그리면서 포커스·커서를 이미 되살렸으면 건드리지 않는다(글 중간에서 커서가 끝으로 튀는 것 방지). */
        if (el && document.activeElement !== el) {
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

  /* 문서 편집 중 미뤄 둔 화면 갱신 — 입력칸에서 손을 뗐을 때(다른 칸으로 옮겨 가는 중일 수 있어
     잠깐 기다렸다가) 커서가 편집기 밖으로 나갔으면 그때 한 번만 반영한다. */
  let deferredFlushTimer = null;
  function scheduleDeferredRefresh() {
    if (deferredFlushTimer) clearTimeout(deferredFlushTimer);
    deferredFlushTimer = setTimeout(() => {
      deferredFlushTimer = null;
      if (!S.app.pendingRefresh || editingDoc()) return;
      S.app.pendingRefresh = false;
      S.app.refresh();
    }, 500);
  }
  document.addEventListener("focusout", () => { if (S.app.pendingRefresh) scheduleDeferredRefresh(); });
  document.addEventListener("click", () => { if (S.app.pendingRefresh) scheduleDeferredRefresh(); });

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
    if (!store.canDecideDocs()) return UI.toast("서류 결재(승인·수정 요청·반려)는 선생님만 할 수 있어요. 검토 의견은 남길 수 있어요.", "warn");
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
    if (!store.canDecideDocs()) return UI.toast("서류 결재(승인·수정 요청·반려)는 선생님만 할 수 있어요. 검토 의견은 남길 수 있어요.", "warn");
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
  A["goto-login"] = () => { UI.closeMenu(); S.ui.authStep = "signin"; S.router.go("login"); };
  /* 좁은 화면 왼쪽 사이드바 드로어 — 화면을 다시 그리지 않고 클래스만 바꿔 움직인다. */
  A["open-drawer"] = () => S.shell.openDrawer();
  A["close-drawer"] = () => S.shell.closeDrawer();
  A["toggle-drawer"] = () => S.shell.toggleDrawer();
  /* 사이드바 접이식 메뉴(다른 부서 둘러보기 · 학교 현황) — 누를 때마다 펼치고 접는다. */
  A["nav-fold"] = (arg) => {
    const key = String(arg || "").trim();
    if (!key) return;
    S.ui.folds = S.ui.folds || {};
    S.ui.folds[key] = !S.ui.folds[key];
    /* 화면 본문은 그대로라 S.app.refresh() 는 다시 그리지 않는다(같은 내용이면 건드리지 않음).
       접히는 건 사이드바뿐이므로 사이드바만 새로 그린다. */
    if (S.shell.refreshSidebar) S.shell.refreshSidebar();
    else S.app.refresh();
  };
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
          ${UI.kv("권한", store.roleLabel(me))}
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
          <span class="badge ${me ? "badge-ok" : "badge-neutral"}">${me ? store.roleLabel(me) : "게스트"}</span>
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
    /* 문서 인쇄와 같은 이유로 클래스는 모달이 닫힐 때 뗀다(syncPrintClass). */
    setTimeout(() => window.print(), 120);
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
    const proposalId = S.ui.posterProposalId || null;
    const pr = proposalId ? store.proposal(proposalId) : null;
    const p = store.addPoster({
      title,
      event: (U.byId("psEvent")?.value || "").trim(),
      image: S.ui.posterDraft?.dataUrl || null,
      note: (U.byId("psNote")?.value || "").trim(),
      proposalId: pr ? pr.id : null,
    });
    store.submitPoster(p.id);
    pushSubmitted("poster", p);
    S.ui.posterDraft = null;
    S.ui.posterProposalId = null;
    UI.toast(pr ? `“${pr.title}” 기획안에 연결해 포스터를 승인 요청했어요` : "포스터를 승인 요청했어요 · 선생님 승인 큐에 올라갑니다");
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

  /* ── 회원가입 「푸시 알림 받기 (선택)」 토글 ────────────────
     약관과 같은 스위치를 쓰지만 이 항목만 필수가 아니다.
       · 지원 환경: OFF→ON으로 켜는 순간 Notification.requestPermission()을 요청하고,
         허용되면 ON을 유지한 뒤 이 기기 구독(push.enable)까지 바로 만든다.
         가입이 끝나면 그 구독을 새 계정에 이어 붙인다(push.resumeAfterAuth).
       · 거부·차단: 다시 OFF로 되돌리고 안내 토스트.
       · 아이폰 Safari(홈 화면 앱 아님)·알림 미지원: 토글은 OFF로 두고
         홈 화면 추가 가이드를 바로 연다. */
  A["signup-push"] = (arg, el) => {
    captureSignupDraft();
    const paint = (on) => {
      S.ui.signupPush = on;
      if (!el) return;
      el.classList.toggle("is-on", on);
      el.setAttribute("aria-checked", on ? "true" : "false");
    };
    if (S.ui.signupPush) {                       /* 켜져 있으면 누를 때 끈다 */
      paint(false);
      if (S.push && S.push.setConsent) S.push.setConsent(false);
      return UI.toast("가입할 때 푸시 알림을 켜지 않아요 · 나중에 설정에서 켤 수 있어요");
    }
    const st = S.push && S.push.quickStatus ? S.push.quickStatus() : null;
    if (!st || !st.supported || (st.ios && !st.standalone)) {
      paint(false);
      const iosOnly = !!(st && st.ios && !st.standalone);
      UI.toast(iosOnly
        ? "아이폰은 홈 화면에 앱을 추가해서 열어야 알림을 켤 수 있어요!"
        : "이 브라우저에서는 알림을 켤 수 없어요", "warn");
      if (S.install) S.install.openGuide({ reason: "push" });
      return;
    }
    if (st.permission === "denied") {
      paint(false);
      return UI.toast("브라우저에서 이 앱의 알림이 차단되어 있어요 · 주소창 옆 설정에서 허용으로 바꿔 주세요", "warn");
    }
    /* 이미 허용된 기기 — 권한 창 없이 바로 켜고 구독을 만든다. */
    const granted = () => {
      paint(true);
      if (S.push) {
        if (S.push.setConsent) S.push.setConsent(true);
        S.push.enable().catch(() => {});
      }
      UI.toast("알림을 켰어요 · 가입이 끝나면 이 기기로 알림이 와요");
    };
    if (st.permission === "granted") return granted();
    /* 아직 묻지 않은 상태 — 누른 순간 바로 물어본다(사용자 제스처 안에서 호출해야 한다). */
    let ask;
    try {
      ask = Notification.requestPermission();
    } catch (e) {
      paint(false);
      return UI.toast("알림 권한을 확인하지 못했어요 · 잠시 뒤 다시 시도해 주세요", "warn");
    }
    Promise.resolve(ask).then((perm) => {
      if (perm === "granted") return granted();
      paint(false);
      if (S.push && S.push.setConsent) S.push.setConsent(false);
      UI.toast("알림 권한을 허용하지 않아 꺼 두었어요 · 나중에 설정에서 켤 수 있어요", "warn");
    }).catch(() => {
      paint(false);
      UI.toast("알림 권한을 확인하지 못했어요 · 잠시 후 다시 시도해 주세요", "warn");
    });
  };

  /* ── 홈 화면에 추가(PWA 설치) 안내 ────────────────────────
     계정 메뉴 · 로그인 화면 · 안내(가이드)에서 다시 열 수 있다. */
  A["install-guide"] = () => {
    UI.closeMenu();
    if (S.install) S.install.openGuide({ reason: "open" });
  };
  A["install-run"] = () => {
    if (S.install) S.install.run();
  };
  /* 공유·메뉴 버튼을 못 찾는 사람을 위한 실제 동작 — 주소를 복사해 브라우저 주소창에 붙여넣게 한다
     (아이폰은 Safari, 안드로이드는 Chrome — 어떤 이름으로 안내할지는 install.js 가 기기로 골라 준다). */
  A["install-copy-url"] = () => {
    if (S.install && S.install.copyUrl) S.install.copyUrl();
  };
  /* 안내 도해(예시 그림)를 눌렀을 때 — 아무 반응이 없으면 "버튼이 고장 났다"로 읽히므로 설명을 준다. */
  A["install-ill-tap"] = () => {
    UI.toast(S.install && S.install.illTapMessage
      ? S.install.illTapMessage()
      : "이건 예시 그림이에요 · 실제 화면의 버튼을 눌러 주세요", "warn");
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
    /* 가입할 때 푸시 알림을 켰던 기기 — 이제 계정에 구독을 이어 붙인다(권한 창은 다시 띄우지 않는다). */
    if (S.push && S.push.resumeAfterAuth) S.push.resumeAfterAuth().catch(() => {});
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
      S.ui.signupPush = false;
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
      /* 가입할 때 알림을 켜 둔 기기면, 계정이 만들어진 지금 구독을 이 계정에 이어 붙인다. */
      if (S.push && S.push.resumeAfterAuth) S.push.resumeAfterAuth().catch(() => {});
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
  /* 승인된 포스터 → 공지사항 (홍보부가 올린다 · 회장단·선생님도 올릴 수 있다) */
  A["poster-to-notice"] = (arg) => {
    const p = store.poster(arg);
    if (!p) return UI.toast("포스터를 찾을 수 없어요", "warn");
    if (!(store.isCouncilMember() || store.isTeacher())) return UI.toast("공지 작성은 학생회 임원과 선생님만 할 수 있어요", "warn");
    if (!(p.status === "approved" || p.status === "final")) return UI.toast("선생님 승인이 끝난 포스터만 공지로 올릴 수 있어요", "warn");
    openNoticeCompose({
      fromPoster: true,
      title: p.title || "",
      body: [p.event, p.note].filter((x) => String(x || "").trim()).join("\n"),
      deptId: "promo",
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
    const e = store.schoolSchedule().find((x) => x.id === arg);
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
    setTimeout(() => window.print(), 150);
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
  A["ask-reject"] = (arg) => {
    const a = store.state.rights.asks.find((x) => x.id === arg);
    if (!a) return;
    if (!store.canEdit("rights")) return UI.toast("인권부·선생님만 거부할 수 있어요", "warn");
    const isRejected = a.status === "rejected";
    const ok = store.rejectAsk(a.id);
    S.app.refresh();
    UI.toast(ok ? (isRejected ? "거부를 취소했어요" : "질문을 거부했어요") : "처리하지 못했어요", ok ? undefined : "warn");
  };
  A["ask-delete"] = (arg) => {
    const a = store.state.rights.asks.find((x) => x.id === arg);
    if (!a) return;
    if (!store.canEdit("rights")) return UI.toast("인권부·선생님만 삭제할 수 있어요", "warn");
    UI.closeAll();
    UI.confirm({
      title: "질문을 영구 삭제할까요?",
      desc: "거부 목록에서도 완전히 사라집니다.",
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.deleteAsk(a.id);
        S.app.refresh();
        UI.toast(ok ? "질문을 삭제했어요" : "삭제하지 못했어요", ok ? undefined : "warn");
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

  A["duty-assign"] = (arg) => {    /* 날짜를 눌러도 그 요일의 조(팀) 편성을 연다 — 조원은 날짜가 아니라 조에 붙어 있다.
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
  /* 서류 제출 — 승인된 선생님에게만 */
  function pushDocSubmitted(payload) {
    if (!S.push || !S.push.notifyDocSubmitted) return;
    S.push.notifyDocSubmitted(payload)
      .then((r) => console.info("[SGMS] 서류 제출 알림(선생님)", (r && r.sent) || 0, "대"))
      .catch((e) => console.info("[SGMS] 서류 제출 알림 실패", (e && e.message) || e));
  }
  /* 서류 승인 — 학생회 구성원 전원(선생님 · 일반 학생 제외) */
  function pushCouncilApproved(payload) {
    if (!S.push || !S.push.notifyCouncilApproved) return;
    S.push.notifyCouncilApproved(payload)
      .then((r) => console.info("[SGMS] 서류 승인 알림(학생회)", (r && r.sent) || 0, "대"))
      .catch((e) => console.info("[SGMS] 서류 승인 알림 실패", (e && e.message) || e));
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
    pushDocSubmitted({
      title: "📋 [결재 요청]",
      body: `${name} (${DOC_LABEL[kind]})이 제출됐어요.`,
      tag: "sgms-approval-" + kind,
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
    payload.tag = "sgms-approval-result-" + kind + "-" + (doc && doc.id ? doc.id : "");
    /* 승인은 학생회 학생 모두에게(작성자 포함), 수정 요청·반려는 그 문서를 쓴 사람에게. */
    if (approved) pushCouncilApproved(payload);
    else pushToUsers(docRecipientIds(kind, doc), payload);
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
      title: "홍보 일정 추가",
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
    UI.toast("홍보 일정을 추가했어요");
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
      title: "이 홍보 일정을 삭제할까요?",
      desc: `“${post.title}” 게시 일정을 캘린더에서 지웁니다.`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        const ok = store.removePromoPost(post.id);
        S.app.refresh();
        UI.toast(ok ? "홍보 일정을 삭제했어요" : "홍보 일정을 삭제하지 못했어요", ok ? undefined : "warn");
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
    UI.toast("엑셀(.xlsx) 파일을 만들었어요");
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
    if (!store.canDecideDocs()) return UI.toast("서류 결재(승인·수정 요청·반려)는 선생님만 할 수 있어요. 검토 의견은 남길 수 있어요.", "warn");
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
    if (!store.canDecideDocs()) return UI.toast("서류 결재(승인·수정 요청·반려)는 선생님만 할 수 있어요. 검토 의견은 남길 수 있어요.", "warn");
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
  /* 기획안 문서(한글 .hwpx) 내려받기 — 승인 완료(잠금) 상태에서도 받을 수 있다. */
  A["proposal-doc"] = (arg) => {
    const p = store.proposal(arg);
    if (!p) return UI.toast("기획서를 찾을 수 없어요", "warn");
    S.exportProposalDoc(p);
    UI.toast("기획안 한글 파일(.hwpx)을 내려받았어요");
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
  /* 인쇄용 모달이 떠 있는 동안 body 에 인쇄 클래스를 붙여 둔다.
     iOS 사파리는 window.print() 가 돌아온 **뒤에** 미리보기를 만든다. 버튼을 누른
     순간에만 클래스를 붙였다 떼면, 인쇄 시점엔 이미 클래스가 없어 앱 화면·모달 머리가
     문서와 겹쳐 찍히고 문서가 좁은 칸으로 밀렸다(2026-12-15 아이패드 제보).
     · 문서 인쇄 모달(.doc-print-sheet) → is-print-doc
     · 포스터·QR 인쇄 모달(.poster-print-sheet) → is-print-poster
     모달이 닫히면 함께 떼므로, 화면을 인쇄할 때는 예전과 같다. */
  const syncPrintClass = () => {
    const root = U.byId("modalRoot");
    if (!root) return;
    const sheet = root.querySelector(".doc-print-sheet");
    document.body.classList.toggle("is-print-doc", !!sheet);
    document.body.classList.toggle("is-print-poster", !!root.querySelector(".poster-print-sheet"));
    /* 인쇄용 모달 뒤에 다른 모달(설치 안내 등)이 겹쳐 떠 있으면 그 내용까지
       종이에 찍혔다 — 인쇄할 모달 하나만 표시한다. */
    root.querySelectorAll(":scope > .modal-root").forEach((el) => {
      el.classList.toggle("is-print-active", !!sheet && el.contains(sheet));
    });
  };
  const modalRootEl = U.byId("modalRoot");
  if (modalRootEl) {
    new MutationObserver(syncPrintClass).observe(modalRootEl, { childList: true, subtree: true });
    window.addEventListener("beforeprint", syncPrintClass);
    window.addEventListener("afterprint", syncPrintClass);
  }
  A["doc-print-run"] = () => {
    document.body.classList.add("is-print-doc");
    /* 클래스는 여기서 떼지 않는다 — 인쇄용 모달을 닫을 때 syncPrintClass 가 정리한다. */
    setTimeout(() => window.print(), 120);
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
  /* 기획안 → 예산안은 기획안 화면에서 만들지 않는다. 예산안은 총무부 화면 위쪽의
     “연결할 기획안”에서 고르고, 그 자리에서 행사명이 채워진다(proposal-make-budget 은 없앰). */
  A["proposal-review"] = (arg) => {
    if (!store.canDecideDocs()) return UI.toast("서류 결재(승인·수정 요청·반려)는 선생님만 할 수 있어요. 검토 의견은 남길 수 있어요.", "warn");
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
    if (!store.canDecideDocs()) return UI.toast("서류 결재(승인·수정 요청·반려)는 선생님만 할 수 있어요. 검토 의견은 남길 수 있어요.", "warn");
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
    const viewing = (route.name === "messages" || route.name === "teacher-dm") && route.param === payload.channel.id;
    S.app.refresh();                      /* 배지·알림 개수 갱신 */
    if (viewing) {
      store.markRead(payload.channel.id);
      return;
    }
    if (!store.messageAlerts() || store.isChannelMuted(payload.channel.id)) return;
    const title = payload.channel.type === "dm" ? `${payload.sender?.name || "새"} 님` : store.channelTitle(payload.channel);
    const text = `${payload.sender?.name || "학생회"}: ${store.messagePreview ? store.messagePreview(payload.message) : payload.message.text}`;
    /* 선생님과의 1:1은 「소통 → 선생님 메시지」로, 나머지는 학생회 메시지방으로 연다. */
    const openAt = payload.channel.type === "dm" && store.teacherOfDm(payload.channel) && !store.isTeacher()
      ? "teacher-dm/" : "messages/";
    UI.alertBanner({
      title: `${title} 새 메시지`,
      body: text,
      onClick: () => S.router.go(openAt + payload.channel.id),
    });
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(`${title} 새 메시지`, { body: text, tag: "sgms-" + payload.channel.id });
      } catch (e) { /* 일부 브라우저는 페이지 알림을 막는다 — 인앱 배너로 대신한다 */ }
    }
  };

  /* ============================================================
     메시지 첨부 — 사진(자동 축소) · 일반 파일 · 붙여넣기 · 끌어다 놓기
     Firebase Storage(유료)를 쓰지 않고 Firestore 문서(1MB) 안에 넣는다.
       · 사진: 긴 변 1280px JPEG — dataUrl 264KB 이하로 줄임
       · 파일: 원본 600KB 이하만 (Base64 로 약 800KB)
       · 한 메시지 첨부 합계 900KB 이하 → 문서 여유 약 148KB
     입력창 위에 붙는 칩은 `#msgAttachList` 만 다시 그려, 치던 글자가 사라지지 않는다.
     ============================================================ */
  S.chatAttach = (function () {
    const st = { channelId: "", items: [] };
    let seq = 0;
    const newId = () => "ca-" + (seq += 1).toString(36) + Date.now().toString(36).slice(-4);

    function list(channelId) {
      if (channelId && st.channelId !== channelId) return [];
      return st.items;
    }
    function bind(channelId) {
      if (!channelId || st.channelId === channelId) return;
      st.channelId = channelId;
      st.items = [];
    }
    function paint() {
      const box = U.byId("msgAttachList");
      if (!box) return;
      box.innerHTML = String((S.views.msgAttachChips && S.views.msgAttachChips(st.channelId)) || "");
    }
    const encodedTotal = (arr) => (arr || st.items).reduce((s, a) => s + String(a.dataUrl || "").length, 0);
    function remove(id) {
      st.items = st.items.filter((a) => a.id !== id);
      paint();
    }
    function clear() {
      st.items = [];
      paint();
    }

    async function add(files) {
      const picked = Array.from(files || []).filter(Boolean);
      if (!picked.length) return { added: 0 };
      const route = S.router.parse();
      const chId = (route.name === "messages" || route.name === "teacher-dm") ? (route.param || st.channelId) : "";
      if (!chId) {
        UI.toast("메시지방을 먼저 열어 주세요", "warn");
        return { added: 0 };
      }
      bind(chId);
      let added = 0;
      for (const f of picked) {
        if (st.items.length >= U.CHAT_ATTACH_MAX_COUNT) {
          UI.toast(`첨부는 한 메시지에 ${U.CHAT_ATTACH_MAX_COUNT}개까지 넣을 수 있어요`, "warn");
          break;
        }
        const isImg = /^image\//.test(f.type || "") && !/svg/.test(f.type || "");
        try {
          let item;
          if (isImg) {
            const r = await U.compressChatImage(f);
            item = {
              id: newId(),
              kind: "image",
              name: (f.name || "사진").replace(/\.[^.]+$/, "") + "." + (r.ext || "jpg"),
              type: r.type || "image/jpeg",
              size: U.dataUrlBytes(r.dataUrl),
              dataUrl: r.dataUrl,
              width: r.width,
              height: r.height,
              originalBytes: f.size,
            };
          } else {
            /* 무료 Spark 플랜 — 일반 파일은 원본 600KB까지만 받는다. */
            if (f.size > U.CHAT_FILE_MAX_BYTES) {
              UI.toast("무료 서버 용량 제한으로 일반 파일은 600KB 이하만 첨부할 수 있어요", "warn");
              continue;
            }
            const dataUrl = await U.readFileAsDataUrl(f);
            if (U.encodedLen(dataUrl) > U.CHAT_FILE_MAX_BYTES * 1.4) {
              UI.toast("무료 서버 용량 제한으로 일반 파일은 600KB 이하만 첨부할 수 있어요", "warn");
              continue;
            }
            item = {
              id: newId(),
              kind: "file",
              name: f.name || "파일",
              type: f.type || "application/octet-stream",
              size: f.size,
              dataUrl,
            };
          }
          const room = U.CHAT_TOTAL_MAX_ENCODED - encodedTotal();
          if (U.encodedLen(item.dataUrl) > room) {
            UI.toast("첨부 합계가 너무 커요 · 한 메시지에 사진·파일을 합쳐 약 660KB까지만 담을 수 있어요", "warn");
            continue;
          }
          st.items.push(item);
          added += 1;
          paint();
        } catch (err) {
          UI.toast((err && err.message) || "첨부하지 못했어요", "warn");
        }
      }
      if (added) {
        const last = st.items[st.items.length - 1];
        const note = last.originalBytes && last.kind === "image" && last.originalBytes > last.size * 1.3
          ? ` · ${U.bytesLabel(last.originalBytes)} → ${U.bytesLabel(last.size)}로 줄였어요`
          : ` · ${U.bytesLabel(last.size)}`;
        UI.toast(`${last.kind === "image" ? "사진" : last.name} 첨부${note}`);
        /* 마우스·키보드 환경에서는 바로 글을 이어 쓸 수 있게 입력창으로 돌아간다.
           터치 기기에서는 키보드가 저절로 올라오지 않게 하지 않는다. */
        try {
          if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) U.byId("msgInput")?.focus();
        } catch (e) { /* focus 실패는 무시 */ }
      }
      return { added };
    }

    return { list, bind, paint, remove, clear, add, encodedTotal, channelId: () => st.channelId };
  })();

  /* 입력 중이던 글 — 새 메시지가 도착해 화면을 다시 그려도 사라지지 않게 방 단위로 들고 있는다.
     (첨부 대기 칩과 같은 이유. 보내면 비운다.) */
  S.chatDraft = (function () {
    const st = { channelId: "", text: "" };
    return {
      bind(channelId) {
        if (!channelId || st.channelId === channelId) return;
        st.channelId = channelId;
        st.text = "";
      },
      value(channelId) {
        return channelId && channelId === st.channelId ? st.text : "";
      },
      set(channelId, text) {
        st.channelId = channelId || st.channelId;
        st.text = String(text == null ? "" : text);
      },
      clear() {
        st.text = "";
      },
    };
  })();

  /* 첨부 찾기 — data-arg = "방|메시지|번호" */
  function findChatAttach(arg) {
    const [chanId, msgId, idx] = String(arg || "").split("|");
    const m = (store.state.messages[chanId] || []).find((x) => x && x.id === msgId);
    const list = m && Array.isArray(m.attach) ? m.attach : [];
    const a = list[Number(idx)];
    return a && a.dataUrl ? a : null;
  }

  /* dataUrl → Blob 다운로드. iOS Safari 에서도 「파일」앱으로 저장된다. */
  function downloadDataUrl(dataUrl, name) {
    try {
      const s = String(dataUrl || "");
      const comma = s.indexOf(",");
      const head = s.slice(0, comma);
      const b64 = s.slice(comma + 1);
      const mime = (head.match(/^data:([^;]+)/) || [])[1] || "application/octet-stream";
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name || "첨부파일";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
    } catch (e) {
      UI.toast("파일을 내려받지 못했어요", "warn");
    }
  }
  S.downloadDataUrl = downloadDataUrl;

  function sendMessage(channelId) {
    const input = U.byId("msgInput");
    const text = (input?.value || "").trim();
    const atts = S.chatAttach.list(channelId).slice();
    if (!text && !atts.length) return;
    /* Firestore 문서 1MB 안에 들어가는지 마지막으로 잰다(UTF-8 실제 바이트). */
    if (atts.length) {
      const probe = {
        id: "probe", userId: "probe", text, at: new Date().toISOString(),
        attach: atts.map((a) => ({ kind: a.kind, name: a.name, type: a.type, size: a.size, dataUrl: a.dataUrl, w: a.w, h: a.h })),
      };
      const size = new Blob([JSON.stringify(probe)]).size;
      if (size > 950000) {
        UI.toast(`첨부가 너무 커서 보낼 수 없어요 (${U.bytesLabel(size)} / 한 메시지 900KB까지)`, "warn");
        return;
      }
    }
    const msg = store.sendMessage(channelId, text, atts);
    if (!msg) return;
    S.chatAttach.clear();
    if (S.chatDraft) S.chatDraft.clear();
    /* 앱을 닫아 둔 수신자에게는 Cloudflare Worker로 푸시를 보낸다(실패해도 저장은 그대로) */
    if (S.push) S.push.notifyChannel(store.channel(channelId), msg);
    if (input) input.value = "";
    S.app.refresh();
    const body = U.byId("chatBody");
    if (body) body.scrollTop = body.scrollHeight;
  }
  A["msg-send"] = (arg) => sendMessage(arg);
  A.chat = (arg) => sendMessage(arg);
  /* 모바일 대화 화면 왼쪽 화살표 — 방 목록으로 돌아간다.
     #/messages 로만 가면 render()가 “기본 방”으로 되돌려 보내 화살표가 듣지 않던 문제를
     목록 표시 상태(S.ui.msgList)로 구분해 고쳤다. 선생님 메시지(#/teacher-dm)는 그 주소로. */
  A["chat-back"] = () => {
    S.ui.msgList = true;
    S.router.go(S.router.current().name === "teacher-dm" ? "teacher-dm" : "messages");
  };
  A["chat-info"] = (arg) => S.views.chatInfoModal(arg);
  /* 선생님 — 학생 1:1 메시지 받기 켜고 끄기 */
  A["chat-student-dm"] = () => {
    const on = store.setStudentDmAccept(store.me()?.studentDmOff === true);
    S.app.refresh();
    UI.toast(on ? "학생 메시지를 받아요" : "학생 메시지를 받지 않아요");
  };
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

  /* ── 화면 테마 (자동 · 항상 밝게 · 항상 어둡게) ─────────────
     이 기기에만 저장하는 표시 설정이다. 고르면 새로고침 없이 바로 바뀐다
     (js/theme.js 가 html[data-theme] · 상태바 색을 함께 맞춘다). */
  const THEME_OPTIONS = [
    { v: "auto", ic: "device", t: "자동 (기기 설정)", d: "아이폰·아이패드의 다크 모드를 따라가요. 기기에서 켜고 끄면 바로 바뀌어요." },
    { v: "light", ic: "sun", t: "항상 밝게", d: "기기 설정과 상관없이 항상 밝은 화면으로 봐요." },
    { v: "dark", ic: "moon", t: "항상 어둡게", d: "기기 설정과 상관없이 항상 어두운 화면으로 봐요." },
  ];
  function themeOptionsHtml() {
    const cur = S.theme ? S.theme.get() : "auto";
    return THEME_OPTIONS.map((o) => h`
      <button type="button" class="theme-opt ${cur === o.v ? "is-on" : ""}" data-action="theme-set" data-arg="${o.v}"
        role="radio" aria-checked="${cur === o.v ? "true" : "false"}">
        <span class="to-ic">${icon(o.ic)}</span>
        <span class="to-main"><b>${o.t}</b><span>${o.d}</span></span>
        <span class="to-radio" aria-hidden="true"></span>
      </button>`).join("");
  }
  A["theme-settings"] = () => {
    if (!S.theme) return;
    UI.modal({
      title: "화면 테마",
      desc: "이 기기에서만 바뀌어요.",
      body: h`
        <div class="theme-opts" role="radiogroup" aria-label="화면 테마">${U.raw(themeOptionsHtml())}</div>
        <p class="theme-note">${icon("info")}<span>「자동」은 기기 설정의 다크 모드(아이폰은 설정 › 화면 및 밝기, 제어 센터)를 따라가요. 학생회 공간은 고유의 남색 화면을 그대로 써요.</span></p>`,
      footer: h`<button type="button" class="btn btn-secondary" data-modal-close="1">닫기</button>`,
    });
  };
  A["theme-set"] = (arg) => {
    if (!S.theme) return;
    S.theme.set(arg);
    /* 열려 있는 시트의 선택 표시를 그 자리에서 바꾼다(시트는 닫지 않는다) */
    document.querySelectorAll(".theme-opt").forEach((el) => {
      const on = el.getAttribute("data-arg") === arg;
      el.classList.toggle("is-on", on);
      el.setAttribute("aria-checked", on ? "true" : "false");
    });
    /* 시트 뒤의 「내 정보」 줄도 지금 값을 바로 보여 주게 다시 그린다(모달은 그대로) */
    S.app.refresh();
    UI.toast(arg === "dark" ? "어두운 화면으로 바꿨어요"
      : arg === "light" ? "밝은 화면으로 바꿨어요"
      : "이제 기기 화면 모드를 따라가요");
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
    const code = (res && res.code) || "";
    const receipt = res && res.receipt;
    if (code === "denied") {
      UI.toast("브라우저가 이 사이트의 알림을 막고 있어요 · 주소창 옆 아이콘 → 알림 → 허용", "warn");
    } else if (code === "ios-needs-home") {
      UI.toast("아이폰은 홈 화면에 추가한 앱에서만 알림을 켤 수 있어요", "warn");
    } else if (code === "subscribe-failed" || code === "unsupported") {
      UI.toast("이 기기에서 알림을 등록하지 못했어요 · 잠시 뒤 다시 시도해 주세요", "warn");
    } else if (res && res.delivered) {
      UI.toast("이 기기로 알림이 도착했어요 · 잠금화면·알림센터를 확인해 주세요", "ok");
    } else if (receipt && receipt.error) {
      UI.toast("푸시는 도착했는데 화면에 못 띄웠어요 — " + String(receipt.error).slice(0, 50), "warn");
    } else if (res && res.transport && res.transport.received) {
      UI.toast("이 기기는 푸시를 받는데 알림 내용을 풀지 못하고 있어요 · 개발자에게 알려 주세요", "warn");
    } else if (res && res.transport && res.transport.accepted === false) {
      UI.toast("이 기기가 푸시를 받지 못하고 있어요 · 잠시 뒤 다시 시도해 주세요", "warn");
    } else if (res && res.transport) {
      UI.toast("이 기기가 푸시를 받지 못하고 있어요 · 브라우저를 꺼 두지 말고 다시 시도해 주세요", "warn");
    } else if ((res && res.accepted) || (one && (one.status === 200 || one.status === 201))) {
      UI.toast(
        (res && res.resubscribed ? "알림을 새로 등록했어요 · " : "") +
          "보냈지만 이 기기에 도착하지 않았어요 · 한 번 더 눌러 주세요",
        "warn"
      );
    } else if (code === "no_subscription" || (one && one.error === "invalid_subscription")) {
      UI.toast("먼저 알림을 켜 주세요", "warn");
    } else {
      UI.toast("보내지 못했어요" + (one && one.status ? " (" + one.status + ")" : ""), "warn");
    }
    if (S.push.refreshPanel) S.push.refreshPanel();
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
        const base = route.name === "teacher-dm" ? "teacher-dm" : "messages";
        const wasOpen = (route.name === "messages" || route.name === "teacher-dm") && route.param === ch.id;
        store.removeChannel(ch.id);
        if (wasOpen) S.router.go(base);
        S.app.refresh();
        UI.toast(group ? "그룹방을 삭제했어요" : "대화를 삭제했어요");
      },
    });
  };
  /* 클립 버튼 — 사진 보관함·카메라·파일을 모두 고를 수 있게 accept 없이 연다.
     (accept 를 걸면 iOS 에서 사진 보관함이 막히거나 “파일”만 열린다) */
  A["composer-attach"] = () => {
    const picker = U.byId("msgFileInput");
    if (!picker) return UI.toast("메시지방을 먼저 열어 주세요", "warn");
    picker.value = "";
    picker.click();
  };
  A["msg-attach-remove"] = (arg) => S.chatAttach.remove(arg);
  A["msg-image"] = (arg) => {
    const a = findChatAttach(arg);
    if (!a) return;
    UI.modal({
      title: a.name || "사진",
      desc: `${a.w && a.h ? a.w + "×" + a.h + " · " : ""}${U.bytesLabel(a.size)}`,
      size: "modal-lg",
      className: "msg-img-modal",
      body: h`<div class="msg-img-view"><img src="${a.dataUrl}" alt="${a.name || "사진"}"></div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">닫기</button>
               <button class="btn" data-action="msg-download" data-arg="${arg}">${icon("download")} 내려받기</button>`,
    });
  };
  A["msg-download"] = (arg) => {
    const a = findChatAttach(arg);
    if (!a) return UI.toast("첨부를 찾지 못했어요", "warn");
    downloadDataUrl(a.dataUrl, a.name || "첨부파일");
  };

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
    const route = S.router.parse();
    /* 선생님 메시지 화면에서는 선생님하고만 대화를 연다 — 학생끼리·학생회 임원끼리는 열지 않는다. */
    const dmOnly = store.isRegularStudent() || route.name === "teacher-dm";
    if (dmOnly && other.role !== "teacher") return UI.toast("선생님과만 대화를 열 수 있어요", "warn");
    const had = store.dmWith(other.id);
    const ch = store.createDm(other.id);
    /* 학생끼리, 또는 받기를 끈 선생님과는 새 대화를 열지 않는다. */
    if (!ch) return UI.toast("이 사람과는 대화를 열 수 없어요", "warn");
    S.ui.chatNew = null;
    UI.closeAll();
    S.router.go((route.name === "teacher-dm" ? "teacher-dm/" : "messages/") + ch.id);
    S.app.refresh();
    UI.toast(had ? `${other.name} 님과의 대화로 이동했어요` : `${other.name} 님과의 1:1 대화를 열었어요`);
  };
  A["chat-create-group"] = () => {
    const routeNow = S.router.parse();
    if (store.isRegularStudent() || routeNow.name === "teacher-dm") return;   /* 선생님과의 1:1 뿐이다 */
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
  A["mod-detail"] = (arg) => {
    const [kind, postId, commentId, editFlag] = String(arg).split("|");
    const post = store.posts().find((p) => p.id === postId);
    if (!post) return UI.toast("원본 글을 찾을 수 없어요", "warn");
    const isComment = kind === "comment";
    const comment = isComment ? (post.comments || []).find((c) => c.id === commentId) : null;
    if (isComment && !comment) return UI.toast("댓글을 찾을 수 없어요", "warn");
    const target = isComment ? comment : post;
    const editable = editFlag === "1";
    const modAction = isComment ? "moderate-comment" : "moderate";
    const modArgBase = isComment ? `${post.id}|${comment.id}` : post.id;
    UI.modal({
      title: isComment ? "신고된 댓글" : "신고된 글",
      desc: isComment ? "커뮤니티 댓글 신고 내용이에요." : "커뮤니티 게시글 신고 내용이에요.",
      body: h`
        <div class="stack-12">
          <div class="row gap-8" style="flex-wrap:wrap;align-items:center">
            <span class="badge ${isComment ? "badge-info" : "badge-neutral"}">${isComment ? "댓글" : "글"}</span>
            ${!isComment && post.category ? h`<span class="badge badge-neutral">${post.category}</span>` : ""}
            <span class="badge badge-danger">신고 ${target.reports || 0}회</span>
            ${target.hidden ? h`<span class="badge badge-warn">숨김</span>` : ""}
            <span class="faint" style="font-size:12px">${target.nick || "익명"} · ${U.relative(target.at)}</span>
          </div>
          <div class="card card-pad" style="background:var(--gray-5)">
            <div class="kicker">${isComment ? "신고된 댓글 내용" : "신고된 글 내용"}</div>
            <p style="margin:6px 0 0;white-space:pre-wrap;line-height:1.55">${target.body}</p>
          </div>
          ${isComment ? h`
            <div class="card card-pad" style="background:var(--bg)">
              <div class="kicker">달린 원문 글 (${post.nick || "익명"})</div>
              <p class="faint" style="margin:6px 0 0;white-space:pre-wrap;line-height:1.5">${post.body}</p>
            </div>` : ""}
          ${target.lastReport ? h`<div class="mod-reason">신고 사유 · ${target.lastReport}</div>` : ""}
        </div>
      `,
      foot: editable ? h`
        <button class="btn btn-secondary" data-action="${modAction}" data-arg="${modArgBase}|dismiss" onclick="SGMS.ui.closeModal()">신고 반려</button>
        <button class="btn btn-secondary" data-action="${modAction}" data-arg="${modArgBase}|${target.hidden ? "show" : "hide"}" onclick="SGMS.ui.closeModal()">${target.hidden ? "다시 표시" : "숨김"}</button>
        <button class="btn btn-danger" data-action="${modAction}" data-arg="${modArgBase}|delete" onclick="SGMS.ui.closeModal()">삭제</button>
      ` : h`<button class="btn btn-primary" data-action="modal-close">닫기</button>`,
    });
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
              <option value="member">차장 (부서 임원)</option>
              <option value="vice">부장 (전체 열람)</option>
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
  /* ── 구성원 수정 — 직책 · 권한 · 소속을 서로 맞춘다 ──────────────
     직책에 ‘선생님 · 교사’를 적으면 권한을 선생님으로 바꿔 주고, 선생님일 때는
     소속을 ‘교사 (학생회 부서 없음)’으로 고정한다. 직책만 적었는데 일반 학생으로
     저장되던 문제(#8886)와, 선생님을 골라도 소속이 ‘일반 학생 (부서 없음)’으로
     보이던 혼동을 화면에서 먼저 없앤다. 저장 직전에도 member-save에서 한 번 더 막는다. */
  const ME_DEPT_NONE_LABEL = "일반 학생 (부서 없음)";
  const ME_DEPT_TEACHER_LABEL = "교사 (학생회 부서 없음)";
  const ME_TEACHER_POSITION = /선생님|교사/;
  function memberEditNote(text, kind) {
    const note = U.byId("meRoleNote");
    if (!note) return;
    note.textContent = text || "";
    note.className = "helper" + (text && kind ? " " + kind : "");
    note.style.display = text ? "" : "none";
  }
  /* 소속 선택창을 지금 권한에 맞춘다 — 선생님이면 부서 없음으로 잠근다. */
  function applyMemberEditDept() {
    const roleEl = U.byId("meRole");
    const deptEl = U.byId("meDept");
    if (!roleEl || !deptEl) return;
    const empty = deptEl.querySelector('option[value=""]');
    const help = U.byId("meDeptHelp");
    const isTeacher = roleEl.value === "teacher";
    if (isTeacher) {
      /* 선생님으로 바꾸기 전에 고른 학생회 부서는 기억해 두었다가 되돌릴 때 살린다. */
      if (!deptEl.disabled && deptEl.value) S.ui.meDeptBackup = deptEl.value;
      deptEl.value = "";
      if (empty) empty.textContent = ME_DEPT_TEACHER_LABEL;
      deptEl.disabled = true;
      if (help) help.textContent = "선생님은 학생회 부서 없이 모든 부서를 열람·결재합니다(학교 소속 부서는 가입할 때 적은 값).";
    } else {
      const wasLocked = deptEl.disabled;
      deptEl.disabled = false;
      if (empty) empty.textContent = ME_DEPT_NONE_LABEL;
      if (help) help.textContent = "학생회 부서를 고르면 학생회 워크스페이스가 열리고, ‘일반 학생’이면 학생 앱만 씁니다.";
      if (wasLocked && S.ui.meDeptBackup) {
        deptEl.value = S.ui.meDeptBackup;
        S.ui.meDeptBackup = null;
      }
    }
  }
  /* 직책에 ‘선생님 · 교사’가 들어오면 권한을 선생님으로 넘긴다(바뀌면 true).
     부장단·전교회장·최고 관리자처럼 이미 다른 권한을 고른 상태에서는 건드리지 않는다. */
  function syncMemberEditTeacher() {
    const posEl = U.byId("mePosition");
    const roleEl = U.byId("meRole");
    if (!posEl || !roleEl) return false;
    if (!store.canApproveTeacher()) return false;
    if (!ME_TEACHER_POSITION.test(posEl.value)) return false;
    if (!["student", "member"].includes(roleEl.value)) return false;
    roleEl.value = "teacher";
    applyMemberEditDept();
    return true;
  }
  /* 직책과 권한이 서로 어긋나면 그 자리에서 알려 준다 — 저장 결과와 화면이 달라 보이지 않게. */
  function paintMemberEditNote() {
    const posEl = U.byId("mePosition");
    const roleEl = U.byId("meRole");
    if (!posEl || !roleEl) return;
    const teacherLike = ME_TEACHER_POSITION.test(posEl.value);
    const role = roleEl.value;
    const noDept = !U.byId("meDept")?.value;
    if (role === "teacher") {
      memberEditNote(teacherLike ? "" : "직책에 ‘선생님’이 없어 저장하면 직책이 ‘선생님’으로 바뀌어요.", "");
      return;
    }
    if (["student", "member"].includes(role) && noDept && teacherLike && store.canApproveTeacher()) {
      memberEditNote("직책에 ‘선생님·교사’가 들어 있어 저장하면 선생님 계정이 돼요. 학생 계정으로 두려면 직책에서 ‘선생님·교사’를 빼 주세요.", "err");
      return;
    }
    memberEditNote("");
  }
  A["member-edit"] = (arg) => {
    const u = store.user(arg);
    if (!u) return;
    const canTeacher = store.canApproveTeacher();
    /* 모달을 새로 열 때마다 부서 기억을 초기화한다. */
    S.ui.meDeptBackup = null;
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
          <div class="helper" id="meDeptHelp">학생회 부서를 고르면 학생회 워크스페이스가 열리고, ‘일반 학생’이면 학생 앱만 씁니다.</div>
        </div>
        <div class="field"><label class="label" for="mePosition">직책</label>
          <input class="input" id="mePosition" list="mePositions" value="${u.position || ""}" placeholder="예: 선도부 차장">
          <datalist id="mePositions"><option value="부장"></option><option value="차장"></option><option value="전교회장"></option><option value="전교부회장"></option><option value="선생님"></option></datalist>
        </div>
        <div class="field"><label class="label" for="meRole">권한</label>
          <select class="select" id="meRole">
            <option value="student" ${u.role === "student" || (!u.deptId && u.role === "member") ? "selected" : ""}>${store.roleLabel("student")}</option>
            <option value="member" ${u.deptId && u.role === "member" ? "selected" : ""}>${u.deptId && u.role === "member" && store.roleLevel(u) === "head" ? "부장 (부서장)" : "차장 (학생회 부서)"}</option>
            ${u.role === "president" ? h`<option value="president" selected>부장 (전체 열람)</option>` : h`<option value="vice" ${u.role === "vice" ? "selected" : ""}>부장 (전체 열람)</option>`}
            ${u.role === "admin" ? h`<option value="admin" selected>${store.roleLabel("admin")}</option>` : ""}
            ${canTeacher || u.role === "teacher" ? h`<option value="teacher" ${u.role === "teacher" ? "selected" : ""} ${canTeacher ? "" : "disabled"}>${store.roleLabel("teacher")}</option>` : ""}
          </select>
          <div class="helper">‘${store.roleLabel("student")}’은 학생 앱만, ‘차장’은 학생회 워크스페이스까지 씁니다. ‘${store.roleLabel("head")}’은 전 부서를 열람하고, ‘${store.roleLabel("teacher")}’은 결재까지 합니다.</div>
          <div class="helper ok" id="meRoleNote" style="display:none"></div>
        </div>`,
      onMount: () => { applyMemberEditDept(); paintMemberEditNote(); },
      footer: h`
        ${store.canRemoveMember(u) ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="member-del" data-arg="${u.id}">${icon("trash")} 구성원 삭제</button>` : ""}
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="member-save" data-arg="${u.id}">저장</button>`,
    });
  };
  A["member-save"] = async (arg) => {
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
    /* 선생님 권한은 회장단·최고관리자·기존 교사만 줄 수 있다(화면에서 숨기는 것과 별개로 여기서도 막는다).
       이미 선생님인 계정을 그대로 두고 다른 칸만 고치는 것은 막지 않는다. */
    if (role === "teacher" && u?.role !== "teacher" && !store.canApproveTeacher()) {
      return UI.toast("선생님 권한은 회장단·선생님만 줄 수 있어요", "warn");
    }
    let nextRole = role;
    let nextDept = deptId;
    let nextPosition = position;
    /* 안전망 — 직책에 ‘선생님·교사’를 적었는데 권한이 일반 학생이고 부서도 없으면
       선생님으로 저장한다(화면에서 자동 전환을 놓쳤을 때도 결과가 어긋나지 않게). */
    if (!deptId && ["student", "member"].includes(role) && ME_TEACHER_POSITION.test(position) && store.canApproveTeacher()) {
      nextRole = "teacher";
      nextDept = null;
    }
    if (nextRole === "teacher") {
      /* 선생님은 학생회 부서(deptId)에 넣지 않는다 — 학교 소속 부서는 schoolDept 로만 남긴다.
         직책도 학생 직책(부장·차장) 대신 “선생님”으로 둔다. */
      nextRole = "teacher";
      nextDept = null;
      if (!ME_TEACHER_POSITION.test(nextPosition)) nextPosition = "선생님";
    } else {
      /* 소속과 권한을 서로 맞춘다 — 부서가 없으면 일반 학생, 부서가 있으면 학생회 임원. */
      if (!deptId && ["student", "member"].includes(role)) nextRole = "student";
      if (deptId && role === "student") nextRole = "member";
    }
    /* 선생님 계정은 교사 권한을 줄 수 있는 사람만 권한을 바꾼다 — 부장단이 열어 저장해도
       선생님이 일반 학생으로 내려가지 않게 한다(직책 등 다른 칸은 그대로 고칠 수 있다). */
    if (u?.role === "teacher" && !store.canApproveTeacher()) {
      nextRole = "teacher";
      nextDept = null;
    }
    const prevSnapshot = u ? { deptId: u.deptId ?? null, position: u.position || "", role: u.role, studentId: u.studentId } : null;
    const patch = {
      deptId: nextDept,
      position: !nextDept && nextRole === "student" ? (nextPosition || "학생") : nextPosition,
      role: nextRole,
      ...(typedId ? { studentId: typedId } : {}),
    };
    store.updateUser(arg, patch);
    if (S.db && S.db.updateUserDoc) {
      const res = await S.db.updateUserDoc(arg, patch);
      if (!res || !res.ok) {
        if (prevSnapshot) store.updateUser(arg, prevSnapshot);
        UI.toast(res && res.code === "permission-denied"
          ? "저장 권한이 없어 반영되지 않았어요"
          : "서버에 저장하지 못했어요. 네트워크를 확인해 주세요", "warn");
        return;
      }
    }
    if (typedId && typedId !== oldId) {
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
      items.push({ group: "바로가기", title: "메시지", type: "페이지", href: "#/messages", icon: "chat" });
      items.push({ group: "바로가기", title: "아카이브", type: "페이지", href: "#/archive", icon: "archive" });
      (canAll ? store.state.departments : [myDept].filter(Boolean)).forEach((d) => items.push({ group: "부서", title: d.name, type: "부서", href: "#/dept/" + d.id, icon: d.icon }));
      if (canAll) {
        store.state.planning.proposals.forEach((p) => items.push({ group: "기획서", title: p.title, type: "기획", href: "#/dept/planning/" + p.id, icon: "doc" }));
        store.approvedUsers().forEach((u) => items.push({ group: "구성원", title: u.name, type: u.position || store.roleLabel(u), href: "#/admin/members", icon: "user" }));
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
            /* 「페이지」는 바로가기 줄마다 같은 말이 반복돼 오른쪽 라벨을 비운다. */
            const type = x.type && x.type !== "페이지" ? `<span class="cmdk-type">${U.esc(x.type)}</span>` : "";
            return `${group}<button class="cmdk-item ${i === active ? "is-active" : ""}" data-action="cmdk-go" data-arg="${x.href}">
              ${icon(x.icon)}<span>${U.esc(x.title)}</span>${type}</button>`;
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
     학교 투표 — 참여 · 개설 · 마감/재개 · 삭제 · 결과표
     자료·검사는 js/votes.js(S.votes), 화면은 js/views/votes.js 가 그린다.
     ============================================================ */
  const voteVal = (id) => {
    const el = U.byId(id);
    return el ? String(el.value || "").trim() : "";
  };
  /* 날짜·시각 두 칸 → 밀리초(그 기기의 지역 시간) */
  function voteWhen(dateId, timeId) {
    const d = voteVal(dateId);
    const t = voteVal(timeId) || "23:59";
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    const tm = /^(\d{2}):(\d{2})/.exec(t);
    if (!dm || !tm) return 0;
    return new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]), 0, 0).getTime();
  }

  A["vote-tab"] = (arg) => {
    S.ui.voteTab = ["all", "open", "closed"].includes(arg) ? arg : "open";
    S.app.refresh();
  };
  /* 선택지만 고른다 — 제출은 확인 창을 거쳐 한 번만 */
  A["vote-pick"] = (arg) => {
    const [id, optId] = String(arg).split("|");
    const v = S.votes.vote(id);
    if (!v) return;
    if (S.votes.isClosed(v)) return UI.toast("마감된 투표예요", "warn");
    if (S.votes.myBallot(id)) return UI.toast("이미 투표했어요", "warn");
    S.ui.votePick = S.ui.votePick || {};
    S.ui.votePick[id] = optId;
    S.app.refresh();
  };
  A["vote-submit"] = (arg) => {
    const v = S.votes.vote(arg);
    if (!v) return UI.toast("투표를 찾을 수 없어요", "warn");
    const optId = (S.ui.votePick || {})[arg];
    if (!optId) return UI.toast("선택지를 먼저 골라 주세요", "warn");
    const opt = (v.options || []).find((o) => String(o.id) === String(optId));
    if (!opt) return UI.toast("선택지를 다시 골라 주세요", "warn");
    /* 1인 1표 · 되돌릴 수 없음 — 누르기 전에 한 번 더 확인한다. */
    UI.confirm({
      title: "이 항목으로 투표할까요?",
      desc: "한 번 제출하면 선택을 바꾸거나 다시 투표할 수 없어요.",
      body: h`
        <div class="vote-confirm">
          <div class="vc-q">${v.title}</div>
          <div class="vc-a">${opt.text}</div>
        </div>`,
      confirmLabel: "투표 제출",
      onConfirm() {
        S.votes.cast(v.id, opt.id)
          .then(() => {
            delete (S.ui.votePick || {})[v.id];
            UI.toast("투표를 제출했어요");
            S.app.refresh();
          })
          .catch((err) => {
            UI.toast(S.votes.errorText(err), "warn");
            if (/이미 투표/.test(String((err && err.message) || ""))) S.app.refresh();
          });
      },
    });
  };
  A["vote-new"] = () => {
    if (!S.votes.isManager()) return UI.toast("투표 개설은 학생회 기획부·회장단·선생님만 할 수 있어요", "warn");
    S.views.voteCreateModal();
  };
  A["vote-create-save"] = () => {
    if (!S.votes.isManager()) return UI.toast("투표 개설 권한이 없어요", "warn");
    const options = U.qsa("#voteOptList [data-vote-opt]").map((el) => String(el.value || "").trim()).filter(Boolean);
    const draft = {
      title: voteVal("voteTitle"),
      desc: voteVal("voteDesc"),
      target: voteVal("voteTarget") || "all",
      options: options.map((text) => ({ text })),
      closesAtMs: voteWhen("voteDate", "voteTime"),
    };
    if (!draft.title) return UI.toast("안건명을 적어 주세요", "warn");
    if (options.length < S.votes.MIN_OPTIONS) return UI.toast("선택지를 2개 이상 적어 주세요", "warn");
    if (draft.closesAtMs <= Date.now()) return UI.toast("마감 일시는 지금보다 뒤로 정해 주세요", "warn");
    UI.toast("투표를 여는 중이에요…");
    S.votes.create(draft)
      .then((rec) => {
        UI.closeModal();
        UI.toast("투표를 열었어요");
        S.ui.voteTab = "open";
        S.app.refresh();
        return S.votes.notifyNew(rec).then((r) => {
          if (r && r.sent > 0) UI.toast(`${r.sent}대에 알림을 보냈어요`);
          else if (r && r.code === "no_subscribers") UI.toast("알림을 켜 둔 대상 학생이 없어 알림은 가지 않았어요", "warn");
        });
      })
      .catch((err) => UI.toast(S.votes.errorText(err), "warn"));
  };
  A["vote-close"] = (arg) => {
    const v = S.votes.vote(arg);
    if (!v) return;
    if (!S.votes.isManager()) return UI.toast("마감은 학생회 기획부·회장단·선생님만 할 수 있어요", "warn");
    UI.confirm({
      title: "투표를 마감할까요?",
      desc: "마감하면 더 이상 투표할 수 없고, 결과를 바로 볼 수 있어요.",
      confirmLabel: "마감",
      onConfirm() {
        S.votes.close(v.id)
          .then(() => { S.ui.voteTab = "all"; UI.toast("투표를 마감했어요"); S.app.refresh(); })
          .catch((err) => UI.toast(S.votes.errorText(err), "warn"));
      },
    });
  };
  A["vote-reopen"] = (arg) => {
    const v = S.votes.vote(arg);
    if (!v) return;
    if (!S.votes.isManager()) return UI.toast("다시 열기는 학생회 기획부·회장단·선생님만 할 수 있어요", "warn");
    S.views.voteReopenModal(v);
  };
  A["vote-reopen-save"] = (arg) => {
    const ms = voteWhen("voteReDate", "voteReTime");
    if (ms <= Date.now()) return UI.toast("마감 일시는 지금보다 뒤로 정해 주세요", "warn");
    S.votes.reopen(arg, ms)
      .then(() => { UI.closeModal(); UI.toast("투표를 다시 열었어요"); S.ui.voteTab = "open"; S.app.refresh(); })
      .catch((err) => UI.toast(S.votes.errorText(err), "warn"));
  };
  A["vote-del"] = (arg) => {
    const v = S.votes.vote(arg);
    if (!v) return;
    if (!S.votes.isManager()) return UI.toast("삭제는 학생회 기획부·회장단·선생님만 할 수 있어요", "warn");
    UI.confirm({
      title: "투표를 삭제할까요?",
      desc: "삭제하면 결과표도 함께 사라지고 되돌릴 수 없어요.",
      body: h`<div class="callout callout-warn">${icon("alert")}<div><b>${v.title}</b> 투표를 지웁니다. 제출된 응답 기록은 통계에서 빠지고 화면에도 남지 않아요.</div></div>`,
      confirmLabel: "삭제",
      danger: true,
      onConfirm() {
        S.votes.remove(v.id)
          .then(() => { UI.toast("투표를 삭제했어요"); S.app.refresh(); })
          .catch((err) => UI.toast(S.votes.errorText(err), "warn"));
      },
    });
  };
  /* 결과표 — 응답 기록을 먼저 받아 명단·집계를 만든다(인쇄·PDF · CSV). */
  A["vote-sheet"] = async (arg) => {
    const v = S.votes.vote(arg);
    if (!v) return UI.toast("투표를 찾을 수 없어요", "warn");
    if (!S.votes.isManager()) return UI.toast("결과표는 학생회 기획부·회장단·선생님만 볼 수 있어요", "warn");
    const ballots = await S.votes.fetchBallots(v.id, { fresh: true });
    UI.modal({
      title: `${v.title} 결과표`,
      desc: "인쇄 창에서 'PDF로 저장'을 고르면 파일로 받을 수 있어요.",
      size: "modal-lg",
      className: "doc-print-modal vot-sheet-modal",
      body: h`<div class="doc-print-sheet">${S.views.voteResultDoc(v, ballots)}</div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <button class="btn btn-secondary" data-action="vote-csv" data-arg="${v.id}">${icon("download")} CSV 저장</button>
        <button class="btn" data-action="doc-print-run">${icon("file")} 인쇄 / PDF</button>`,
    });
  };
  A["vote-csv"] = async (arg) => {
    const v = S.votes.vote(arg);
    if (!v) return UI.toast("투표를 찾을 수 없어요", "warn");
    if (!S.votes.isManager()) return UI.toast("결과표는 학생회 기획부·회장단·선생님만 볼 수 있어요", "warn");
    const ballots = await S.votes.fetchBallots(v.id, { fresh: true });
    const t = S.votes.tally(v, ballots);
    /* 엑셀에서 바로 열리도록 UTF-8 BOM 을 붙인다. */
    S.downloadFile(S.votes.filename(v, "csv"), "\ufeff" + S.votes.csv(v, t, ballots), "text/csv;charset=utf-8");
    UI.toast("결과표를 CSV로 내려받았어요");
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
    if (drawerLink && S.shell.isDrawerOpen()) {
      S.shell.closeDrawer();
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

  /* 사진·파일 고르기 — 클립 버튼이 연 <input type="file"> 의 결과.
     화면을 다시 그려도 input 이 새로 생기므로 문서에 한 번만 붙인다. */
  /* 입력 중이던 글을 방 단위로 기억한다 — 다시 그려져도 그대로 남는다. */
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (!el || el.id !== "msgInput" || !S.chatDraft) return;
    const route = S.router.parse();
    if (route.name !== "messages" && route.name !== "teacher-dm") return;
    S.chatDraft.set(route.param || S.chatAttach.channelId(), el.value);
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (!el || el.id !== "msgFileInput") return;
    const files = Array.from(el.files || []);
    el.value = "";
    if (files.length) S.chatAttach.add(files);
  });

  /* 붙여넣기 — 스크린샷·복사한 사진을 입력창에서 바로 첨부한다.
     글이 같이 붙은 경우에는 기본 동작(글자 입력)을 막지 않고 사진만 첨부한다. */
  document.addEventListener("paste", (e) => {
    const t = e.target;
    const inComposer = t && (t.id === "msgInput" || (t.closest && t.closest(".composer")));
    if (!inComposer) return;
    if (!["messages", "teacher-dm"].includes(S.router.parse().name)) return;
    const dt = e.clipboardData || window.clipboardData;
    if (!dt) return;
    const files = [];
    let hasText = false;
    Array.from(dt.items || []).forEach((item) => {
      if (item.kind === "file") {
        const f = item.getAsFile && item.getAsFile();
        if (f) files.push(f);
      } else if (item.kind === "string" && item.type === "text/plain") {
        hasText = true;
      }
    });
    /* iOS 처럼 items 대신 files 로만 주는 경우도 있다. */
    if (!files.length && dt.files && dt.files.length) {
      Array.from(dt.files).forEach((f) => { if (f) files.push(f); });
    }
    if (!files.length) return;
    if (!hasText) e.preventDefault();
    S.chatAttach.add(files);
  });

  /* 끌어다 놓기 — 대화 화면 위로 파일을 떨어뜨리면 첨부된다. */
  document.addEventListener("dragover", (e) => {
    const chatEl = e.target.closest && e.target.closest(".chat");
    if (!chatEl) return;
    const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
    if (!types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    chatEl.classList.add("is-drop");
  });
  document.addEventListener("dragleave", (e) => {
    const chatEl = e.target.closest && e.target.closest(".chat");
    if (chatEl && !chatEl.contains(e.relatedTarget)) chatEl.classList.remove("is-drop");
  });
  document.addEventListener("drop", (e) => {
    const chatEl = e.target.closest && e.target.closest(".chat");
    if (!chatEl) return;
    chatEl.classList.remove("is-drop");
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if (!files.length) return;
    e.preventDefault();
    S.chatAttach.add(files);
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
    dirtyDocFields.clear();   /* 고친 칸이 모두 상태에 들어갔다 */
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
    if (el.id === "mePosition") {
      /* 직책에 ‘선생님 · 교사’를 적으면 권한을 그 자리에서 선생님으로 바꾼다. */
      if (syncMemberEditTeacher()) memberEditNote("직책에 ‘선생님’이 들어 있어 권한을 ‘선생님’으로 바꿨어요.", "ok");
      else paintMemberEditNote();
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
      const k = fieldKey(el);
      if (k) dirtyDocFields.add(k);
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
      const pr = el.value ? store.proposal(el.value) : null;
      store.linkOrderProposal(S.ui.orderReportId, pr ? pr.id : null);
      /* 연결하면 그 기획안 행사명을 채워 둔다 — 이후에 직접 고친 값은 그대로 저장된다. */
      if (pr) store.renameOrderReport(S.ui.orderReportId, pr.title || "");
      UI.toast(pr ? `“${pr.title}” 기획안에 연결했어요 · 행사명을 채웠습니다` : "기획안 연결을 해제했어요 · 행사명은 직접 고칠 수 있어요");
      S.app.refresh();
      return;
    }
    /* 문예부 포스터 — 새 포스터에 연결할 기획안을 고르면 행사명을 채운다(그 자리에서 고칠 수 있음). */
    if (el.id === "psProposal") {
      const pr = el.value ? store.proposal(el.value) : null;
      S.ui.posterProposalId = pr ? pr.id : null;
      const ev = U.byId("psEvent");
      if (pr && ev) ev.value = pr.title || "";
      const ti = U.byId("psTitle");
      if (pr && ti && !ti.value.trim()) ti.value = pr.title || "";
      const box = document.querySelector("[data-pslink-info]");
      if (box) {
        box.innerHTML = pr
          ? String(h`<div class="bud-link-info"><a class="bud-link-title" href="#/dept/planning/${pr.id}">${pr.title}</a><span class="bud-link-meta">${store.dept(pr.deptId)?.name || "기획부"} · ${U.dateLabel(pr.eventDate)}</span><a class="sec-link" href="#/dept/planning/${pr.id}">기획안 보기</a></div>`)
          : String(h`<p class="bud-link-empty">${icon("info")} 기획안을 고르면 행사명이 채워집니다. 채운 뒤에도 직접 고칠 수 있어요.</p>`);
      }
      UI.toast(pr ? `“${pr.title}” 기획안에 연결했어요 · 행사명을 채웠습니다` : "기획안 연결을 해제했어요 · 행사명은 직접 고칠 수 있어요");
      return;
    }
    /* 이미 올린 포스터의 연결 기획안을 바꿀 때 — 행사명도 새 기획안 행사명으로 다시 채운다. */
    if (el.id && el.id.indexOf("psLink-") === 0) {
      const id = el.id.slice(7);
      const pr = el.value ? store.proposal(el.value) : null;
      store.linkPosterProposal(id, pr ? pr.id : null);
      UI.toast(pr ? `“${pr.title}” 기획안에 연결했어요 · 행사명을 채웠습니다` : "기획안 연결을 해제했어요 · 행사명은 직접 고칠 수 있어요");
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
    if (el.id === "meRole") {
      applyMemberEditDept();
      paintMemberEditNote();
      return;
    }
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
    if (el.id === "subDept") { (S.ui.submissionFilter = S.ui.submissionFilter || {}).dept = el.value; S.app.refresh(); }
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
      if (S.shell.isDrawerOpen && S.shell.isDrawerOpen()) { S.shell.closeDrawer(); return; }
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
    /* 첫 방문 · 인앱 — 홈 화면 추가 안내. 예전 1200ms 는 카톡에서 "그냥 웹처럼 열린다"는
       제보의 원인이었다. 인앱(카톡 등)에서는 화면을 그리자마자 바로 띄우고, 일반 브라우저는
       첫 화면이 먼저 눈에 들어오도록 200ms 뒤에 띄운다.
       (홈 화면 앱으로 열었으면 install 모듈이, 다른 모달이 떠 있으면 그 모듈이 스스로 건너뛴다.) */
    const showInstallGuide = () => {
      try {
        if (S.install) S.install.maybeFirstVisit();
      } catch (e) {
        console.warn("[SGMS] 홈 화면 추가 안내를 열지 못했어요", e);
      }
    };
    if (S.install && S.install.inApp && S.install.inApp()) showInstallGuide();
    else setTimeout(showInstallGuide, 200);
    if (S.db) {
      S.db.start().then(() => {
        document.body.classList.remove("auth-mode");
        render();
        /* 학교 투표 — 승인된 계정이면 투표 목록·내 응답을 듣는다(학생 홈 배너도 이 값을 쓴다) */
        if (S.votes) S.votes.start();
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
  if (S.db) S.db.bind(store.state, () => {
    /* 로그인·승인 상태가 바뀌면 투표 구독도 새 계정으로 다시 건다(같은 계정이면 그대로) */
    if (S.votes) S.votes.start();
    if (S.app && S.app.refresh) S.app.refresh();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
