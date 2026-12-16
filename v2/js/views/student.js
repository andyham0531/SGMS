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
    const list = [...store.schoolSchedule()]
      .filter((e) => new Date(e.end) >= U.startOfDay(new Date()))
      .sort((a, b) => new Date(a.start) - new Date(b.start));
    return list.slice(0, limit);
  }

  function mealMenu(items) {
    return h`<ul class="meal-menu">${items.map((m) => h`<li>${m}</li>`)}</ul>`;
  }

  function examEvent() {
    return store.schoolSchedule().find((e) => e.category === "시험") || null;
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

  /* ── 홈의 두 덩이 (2026-12-13) ─────────────────────────
     ① 오늘의 급식(중식) — 메뉴를 그대로 보여 주고 누르면 급식 화면으로 간다.
     ② 내 반 주간 시간표 — 월~금 1~7교시 전체를 홈에서 바로 크게 본다.
     2026-12-13 밤: 매일 먼저 보는 급식을 위로 올리고, 인사 배너·카드의 세로 여백을
     조금 줄여 390px 폰의 첫 화면에서 급식과 시간표 윗부분이 함께 보이게 했다.
     시간표는 「오늘 몇 교시」 요약이 아니라 그 주 전체라서, 주말에도 빈 화면이 아니라
     다가오는 등교 주간이 그려지고 오늘 칸·지금 교시만 조용히 강조된다.
     반 선택 UI 는 홈에 두지 않는다(다른 반은 학교생활 → 시간표에서). */
  function todayLabel() {
    const d = new Date();
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`;
  }

  function homeMealCard() {
    const meal = store.mealToday(0);
    const menu = (meal && Array.isArray(meal.lunch) ? meal.lunch : []).filter(Boolean);
    const known = (store.state.meals || []).length > 0;
    return h`
      <a class="hc-card" href="#/meals" aria-label="오늘의 급식 ${menu.length ? menu.join(", ") : "보기"}">
        <span class="hc-head">
          <span class="hc-ic">${icon("meal")}</span>
          <span class="hc-kicker">오늘의 급식</span>
          <span class="hc-meta">${meal && meal.lunchKcal ? meal.lunchKcal + " kcal" : "중식"}</span>
          <span class="hc-go">${icon("chevronRight")}</span>
        </span>
        <span class="hc-date">${todayLabel()}</span>
        ${menu.length
          ? h`<ul class="hc-menu">${menu.map((m) => h`<li>${m}</li>`)}</ul>`
          : h`<span class="hc-empty">${known ? "오늘은 급식이 없어요" : "급식을 불러오는 중이에요"}</span>
              <span class="hc-sub">${known ? "이번 주 급식 보기" : "잠시 뒤 다시 봐 주세요"}</span>`}
      </a>`;
  }

  function homeTimetableCard() {
    const mine = store.timetableMine();
    const tt = store.state.timetable || {};
    const label = mine ? `${mine.grade}학년 ${mine.cls}반` : "";
    /* 지금 그릴 주 — 평일이면 이번 주, 토·일이면 다가오는 등교 주간(U.schoolWeekMonday).
       주말·방학에 "오늘 수업이 없어요" 빈 화면 대신 월~금 전체를 그린다. */
    const monday = U.schoolWeekMonday();
    const friday = U.addDays(monday, 4);
    const mondayYmd = U.ymd(monday);
    const todayYmd = U.ymd(new Date());
    const thisMonday = U.addDays(U.startOfDay(new Date()), -((new Date().getDay() + 6) % 7));
    const weekTag = Math.round((monday - thisMonday) / U.DAY) === 7 ? "다음 주" : "이번 주";
    const weekRange = monday.getMonth() === friday.getMonth()
      ? `${monday.getMonth() + 1}월 ${monday.getDate()}일 – ${friday.getDate()}일`
      : `${monday.getMonth() + 1}월 ${monday.getDate()}일 – ${friday.getMonth() + 1}월 ${friday.getDate()}일`;
    /* 지금 기기·상태의 시간표가 내 반·이번에 그릴 주의 것인지 — 아니면 동기화가 끝날 때까지 기다린다. */
    const matched = !!(mine && tt.className === label && (!tt.weekStart || tt.weekStart === mondayYmd));
    const days = matched && Array.isArray(tt.days) ? tt.days : [];
    const week = Array.from({ length: 5 }, (_, i) => {
      const d = U.addDays(monday, i);
      const ymd = U.ymd(d);
      return { date: d, ymd, dow: WEEK_DOW[i], day: days.find((x) => String(x.date).slice(0, 10) === ymd) || null };
    });
    const hasCells = week.some((w) => w.day && w.day.periods.length);
    const syncInfo = store.state.ttSync || {};
    const checked = matched && syncInfo.className === label && !!syncInfo.at
      && (!syncInfo.weekStart || syncInfo.weekStart === mondayYmd);
    const failed = checked && !!syncInfo.error;
    const maxPeriod = Math.max(7, ...week.map((w) => (w.day ? w.day.periods.reduce((m, p) => Math.max(m, p.period || 0), 0) : 0)));
    const nowIdx = currentPeriodIndex();

    const todayIdx = week.findIndex((w) => w.ymd === todayYmd);

    let body;
    if (!mine) {
      body = h`<div class="hw-empty">
        <b>로그인하면 내 반 시간표가 보여요</b>
        <span>학번으로 로그인하고 이번 주 수업을 확인해요</span>
      </div>`;
    } else if (hasCells) {
      body = h`<div class="hwg" role="table" aria-label="${label} ${weekRange} 주간 시간표">
        ${todayIdx >= 0 ? h`<div class="hwg-today-frame" aria-hidden="true" style="grid-column:${todayIdx + 2};grid-row:1 / ${maxPeriod + 2}"></div>` : ""}
        <div class="hwg-head" role="row">
          <span class="hwg-corner" aria-hidden="true" style="grid-column:1;grid-row:1"></span>
          ${week.map((w, di) => h`<span class="hwg-dow ${w.ymd === todayYmd ? "is-today" : ""}" role="columnheader" style="grid-column:${di + 2};grid-row:1">
            <b>${w.dow}</b><i>${w.date.getDate()}</i>
          </span>`)}
        </div>
        ${Array.from({ length: maxPeriod }, (_, i) => i + 1).map((period) => h`
          <div class="hwg-row" role="row">
            <span class="hwg-period" role="rowheader" style="grid-column:1;grid-row:${period + 1}">${period}</span>
            ${week.map((w, di) => {
              const cell = w.day ? w.day.periods.find((p) => p.period === period) : null;
              const isToday = w.ymd === todayYmd;
              const isNow = isToday && period - 1 === nowIdx;
              return h`<div class="hwg-cell ${cell ? "" : "is-empty"} ${isToday ? "is-today" : ""} ${isNow ? "is-now" : ""}"
                style="grid-column:${di + 2};grid-row:${period + 1}"
                role="cell" aria-label="${w.dow}요일 ${period}교시 ${cell ? (cell.subjectFirst || cell.subject) : "수업 없음"}">
                ${cell ? h`<b>${cell.subjectFirst || cell.subject}</b>${cell.subjectAlt ? h`<span class="hwg-alt">${cell.subjectAlt}</span>` : ""}${cell.moving ? h`<em>이동</em>` : ""}` : ""}
              </div>`;
            })}
          </div>`)}
      </div>`;
    } else if (failed) {
      body = h`<div class="hw-empty">
        <b>시간표를 가져오지 못했어요</b>
        <span>학교생활 → 시간표에서 새로 고침을 눌러 주세요</span>
      </div>`;
    } else if (checked) {
      body = h`<div class="hw-empty">
        <b>${weekTag} 시간표가 아직 없어요</b>
        <span>학교 시간표에 올라오면 여기에 바로 채워집니다</span>
      </div>`;
    } else {
      body = h`<div class="hw-empty">
        <b>시간표를 불러오는 중이에요</b>
        <span>잠시 뒤 다시 봐 주세요</span>
      </div>`;
    }

    return h`
      <section class="hw-card">
        <div class="hw-head">
          <span class="hw-ic">${icon("grid")}</span>
          <span class="hw-kicker">내 반 주간 시간표</span>
          ${label ? h`<span class="hw-meta">${label}</span>` : ""}
        </div>
        <div class="hw-sub"><b>${weekTag}</b><span>${weekRange}</span></div>
        ${body}
      </section>`;
  }

  /* ── 진행 중인 학교 투표 — 인사 배너 아래 · 학교 상황(급식·일정) 바로 위 ──
     진행 중(open·마감 전)이면서 내가 참여할 수 있는 투표가 있을 때만 그린다.
     마감되거나 지운 투표는 myOpenVotes()에서 빠지므로 카드도 같이 사라지고,
     그때는 학교 상황(오늘의 중식·다가오는 일정)이 자연스럽게 맨 위로 올라온다.
     참여 전에는 「투표 참여하기」, 참여한 뒤에는 「참여 완료 · 현황 보기」로 알린다.
     여러 건이면 아직 안 한 투표부터 최대 3건까지 한 카드에 모으고 나머지는 「외 N건」. */
  function homeVoteBanner() {
    if (!S.votes || !S.votes.canVote()) return "";
    const open = S.votes.myOpenVotes();
    if (!open.length) return "";
    const isDone = (v) => !!S.votes.myBallot(v.id);
    const list = [...open.filter((v) => !isDone(v)), ...open.filter(isDone)];
    const rows = list.slice(0, 3);
    const rest = list.length - rows.length;
    const dday = (v) => U.dday(S.votes.closesAtMs(v));

    if (list.length === 1) {
      const v = list[0];
      const done = isDone(v);
      return h`
        <a class="home-vote ${done ? "is-done" : "is-todo"}" href="#/votes/${v.id}" aria-label="${done ? "참여 완료한 투표 현황 보기" : "투표 참여하기"}: ${v.title}">
          <span class="hv-ic">${icon(done ? "checkCircle" : "vote")}</span>
          <span class="hv-body">
            <span class="hv-kicker">${done ? "참여 완료 · 진행 중인 투표" : "진행 중인 투표"}</span>
            <b class="hv-title">${v.title}</b>
            <span class="hv-cta">${done ? "현황 보기" : "투표 참여하기"}</span>
          </span>
          <span class="hv-dday">${dday(v)}</span>
          <span class="hv-go">${icon("arrowRight")}</span>
        </a>`;
    }

    return h`
      <div class="home-vote is-group">
        <div class="hvg-head">
          <span class="hvg-kicker">${icon("vote")} 진행 중인 투표 <b>${list.length}</b>건</span>
          <a class="hvg-all" href="#/votes">전체 보기 ${icon("chevronRight")}</a>
        </div>
        ${rows.map((v) => {
          const done = isDone(v);
          return h`
            <a class="hvg-row ${done ? "is-done" : ""}" href="#/votes/${v.id}" aria-label="${done ? "참여 완료 · 현황 보기" : "투표 참여하기"}: ${v.title}">
              <span class="hvg-mark">${icon(done ? "checkCircle" : "vote")}</span>
              <span class="hvg-body">
                <b class="hvg-title">${v.title}</b>
                <span class="hvg-cta">${done ? "참여 완료 · 현황 보기" : "투표 참여하기"}</span>
              </span>
              <span class="hvg-dday">${dday(v)}</span>
            </a>`;
        })}
        ${rest > 0 ? h`<a class="hvg-more" href="#/votes">외 ${rest}건 더 보기 ${icon("chevronRight")}</a>` : ""}
      </div>`;
  }

  S.views.home = function () {
    const me = store.me();
    const guest = !me;
    /* 학년·반은 학번에서만 나온다(20328 → 2학년 3반). 진급해 학번이 바뀌면 여기도 바로 바뀐다. */
    const myClass = guest ? "" : store.myClassLabel();
    const { items: heroItems, pinned: heroPinned } = S.views.heroList();
    const heroIndex = heroItems.length ? mod(S.ui.heroIndex || 0, heroItems.length) : 0;
    /* 학교 투표 — 승인된 계정이면 목록·내 응답을 듣고, 진행 중인 투표를 맨 위에 띄운다. */
    if (S.votes) S.votes.start();
    /* 재학생만 쓰는 화면(우산·인권 Ask·커뮤니티·학교 투표)은 승인된 계정에만 열린다.
       잠겨 있을 때는 왜 잠겼는지 한 줄로 알린다. */
    const approved = !!me && me.status === "approved";
    const lockNote = approved ? "" : !me
      ? { text: "우산 대여·인권 Ask·커뮤니티·학교 투표는 재학생 로그인 후 쓸 수 있어요.", label: "로그인", href: "#/login" }
      : me.status === "pending"
        ? { text: "재학생 인증을 확인하고 있어요. 승인되면 우산·인권 Ask·커뮤니티가 열려요.", label: "심사 상태 보기", href: "#/pending" }
        : { text: "가입이 승인되지 않아 우산·인권 Ask·커뮤니티가 잠겨 있어요.", label: "사유 보기 · 다시 신청", href: "#/login" };
    /* 내 반 주간 시간표 카드가 쓰는 자료 — 학번이 있으면 이 화면에서도 조용히 받아 둔다
       (app.js 의 ensureTimetableFor).
       2026-12-14: 넓은 화면(아이패드 가로)에서는 인사 배너를 전체 폭으로 두고
       그 아래를 「왼쪽 = 투표·알림·급식 / 오른쪽 = 주간 시간표」 두 칸으로 펼친다.
       좁은 화면에서는 지금까지처럼 한 줄로 쌓인다(css/tablet.css). */
    return h`
      <div class="app-screen home-screen">
        <header class="home-head">
          <button type="button" class="icon-btn menu-btn" data-action="open-drawer" aria-label="메뉴 열기" aria-controls="sidebar" aria-expanded="false">
            ${icon("menu2")}
          </button>
          <span class="hh-mark"><img src="assets/sahs-emblem.png" alt="" aria-hidden="true"></span>
          <div class="hh-text">
            <div class="hh-name">서울미술고등학교+</div>
            <div class="hh-sub">${guest ? "로그인하면 내 기록도 볼 수 있어요" : [me.name, myClass].filter(Boolean).join(" · ")}</div>
          </div>
          ${guest
            ? h`<a class="hh-login" href="#/welcome">로그인 ${icon("logout")}</a>`
            : store.isCouncilMember() && !store.isTeacher()
              ? UI.profileSwitch(me, "student")
              : h`<button class="hh-profile" data-action="account-menu">${UI.avatar(me, "avatar-sm")}<span>${me.name}</span></button>`}
        </header>

        <div class="home-dash">
          <div class="hero-slot">${heroItems.length ? S.views.heroCard(heroItems, heroIndex, heroPinned) : ""}</div>

          <div class="home-dash-main">
            ${homeVoteBanner()}

            ${me && me.status === "approved" && S.push && S.push.nudgeHtml ? U.raw(S.push.nudgeHtml()) : ""}

            <div class="home-cards">
              ${homeMealCard()}
            </div>

            ${lockNote ? h`<div class="callout home-note mt-12">${icon("lock")}<div>${lockNote.text} <a href="${lockNote.href}">${lockNote.label}</a></div></div>` : ""}
          </div>

          ${homeTimetableCard()}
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
    /* 지금 자료가 고른 학급·그릴 주의 것인지 — 아니면 동기화가 끝날 때까지 기다린다.
       주말에는 다가오는 등교 주간(월요일)을 그린다 — 홈과 같은 주다. */
    const monday = U.schoolWeekMonday();
    const mondayYmd = U.ymd(monday);
    const weekOk = !tt.weekStart || tt.weekStart === mondayYmd;
    const loaded = days.length > 0 && store.isDemoTimetable() && weekOk;
    const prefLabel = store.classLabel(pref);
    /* 이 학급 시간표를 한 번 확인한 결과 — 자료가 비었는지, 못 가져왔는지에 따라
       화면을 끝낸다(계속 “불러오는 중”에 머물지 않게). */
    const syncInfo = store.state.ttSync || {};
    const checkedPref = syncInfo.className === prefLabel && !!syncInfo.at
      && (!syncInfo.weekStart || syncInfo.weekStart === mondayYmd);
    const syncFailed = !loaded && checkedPref && !!syncInfo.error && (tt.className === prefLabel ? !days.length : true);
    const checkedEmpty = !loaded && !syncFailed && checkedPref && !syncInfo.error && !days.length;
    const gradePills = [1, 2, 3].map((g) => h`
      <button class="num-pill ${pref.grade === g ? "is-active" : ""}" data-action="tt-grade" data-arg="${g}" aria-pressed="${pref.grade === g ? "true" : "false"}">${g}</button>`);
    const classPills = [1, 2, 3, 4, 5].map((c) => h`
      <button class="num-pill ${pref.cls === c ? "is-active" : ""}" data-action="tt-class" data-arg="${c}" aria-pressed="${pref.cls === c ? "true" : "false"}">${c}</button>`);

    /* 월~금 다섯 칸을 늘 그리고, 받아 온 날만 채운다(받은 날이 적어도 칸이 줄지 않는다) */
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
          <div class="tt-actions">
            <button class="sync-btn" data-action="tt-sync">${icon("refresh")} 새로 고침</button>
          </div>
        </div>

        ${loaded ? h`
          <div class="ttg-card">
            <div class="ttg-grid">
              ${(() => {
                const ti = week.findIndex((w) => w.ymd === todayYmd);
                return ti >= 0 ? h`<div class="ttg-today-frame" aria-hidden="true" style="grid-column:${ti + 2};grid-row:1 / ${maxPeriod + 2}"></div>` : "";
              })()}
              <div class="ttg-head">
                <span class="ttg-corner" style="grid-column:1;grid-row:1"></span>
                ${week.map((w, di) => h`<span class="ttg-dow ${w.ymd === todayYmd ? "is-today" : ""}" style="grid-column:${di + 2};grid-row:1">${w.dow}</span>`)}
              </div>
              ${Array.from({ length: maxPeriod }, (_, i) => i + 1).map((period) => h`
                <div class="ttg-row">
                  <span class="ttg-period" style="grid-column:1;grid-row:${period + 1}">${period}</span>
                  ${week.map((w, di) => {
                    const cell = w.day ? w.day.periods.find((p) => p.period === period) : null;
                    const isToday = w.ymd === todayYmd;
                    const isNow = isToday && period - 1 === nowIdx;
                    return h`<div class="ttg-cell ${cell ? "" : "is-empty"} ${isToday ? "is-today" : ""} ${isNow ? "is-now" : ""}" style="grid-column:${di + 2};grid-row:${period + 1}">
                      ${cell ? h`<b>${cell.subjectFirst || cell.subject}</b>${cell.subjectAlt ? h`<span class="ttg-alt">${cell.subjectAlt}</span>` : cell.room ? h`<span>${cell.room}</span>` : ""}${cell.moving ? h`<em>이동</em>` : ""}` : ""}
                    </div>`;
                  })}
                </div>`)}
            </div>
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
     학사일정 — 월간(달력) 한 가지로만 본다
     목록 보기는 달력과 같은 자료를 다시 늘어놓은 것이라, 보기 전환을 없애고
     달력 안에 학사일정 칩을 모두 보이게 했다(칸을 누르면 그날 전체가 열린다).
     ============================================================ */
  S.views.calendar = function () {
    const base = S.ui.calMonth || { year: new Date().getFullYear(), month: new Date().getMonth() };
    const cells = U.monthMatrix(base.year, base.month);
    const cat = S.ui.calCategory || "전체";
    const cats = ["전체", "학사", "시험", "행사", "학생회", "내 일정"];
    const personal = store.state.personalEvents || [];
    const showPersonal = cat === "전체" || cat === "내 일정";
    /* 학생 일정은 학사일정(학교)과 내 D-Day만 — 학생회 내부 일정은 학생회 워크스페이스에서만 본다. */
    const schoolAll = store.schoolSchedule().filter((e) => cat !== "내 일정" && (cat === "전체" || e.category === cat));
    const schoolOn = (ymd) => schoolAll.filter((e) => ymd >= String(e.start).slice(0, 10) && ymd <= String(e.end).slice(0, 10));
    const personalOn = (ymd) => (showPersonal ? personal.filter((e) => e.date === ymd) : []);
    const todayKey = U.ymd(new Date());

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
              <button class="btn btn-ghost btn-sm" data-action="cal-today">오늘</button>
              <button class="btn btn-ghost btn-sm" data-action="schedule-sync">${icon("refresh")} 나이스에서 가져오기</button>
            </div>
          </div>

          <div class="cal">
            <div class="cal-head">
              ${DOW.map((d, i) => h`<div class="cal-dow ${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${d}</div>`)}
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
                const wd = date.getDay();
                return h`<button class="cal-cell ${inMonth ? "" : "out"} ${ymd === todayKey ? "today" : ""} ${sch.length ? "has-school" : ""}"
                  data-action="cal-day" data-arg="${ymd}" aria-label="${date.getMonth() + 1}월 ${date.getDate()}일 · 일정 ${chips.length}건">
                  <div class="cal-n"><span class="${wd === 0 ? "is-sun" : wd === 6 ? "is-sat" : ""}">${date.getDate()}</span></div>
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
          </div>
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
    const asks = (store.state.rights.asks || []).filter((a) => a.status !== "rejected");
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
