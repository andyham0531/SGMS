/* ============================================================
   SGMS v2 — 선생님 화면
   · 선생님 홈(#/teacher-home)  승인·결재 / 아침선도 벌점 / 급식선도 세 가지만 크게
   · 아침선도 벌점(#/teacher-morning)  원본 SGMS 아침선도 “기록 목록” 그대로
     학번 · 이름 · 사유 · 점수 · 시각 (점수 높은 순 → 최근 등록 순)
     → 기록마다 “벌점 부여”를 누르면 확인 창 없이 즉시 학생 “내 벌점”에 반영
   · 급식선도(#/teacher-lunch)  당번표·입력 폼 없이 목록만
     학번 · 이름 · 누적 횟수 · 부여할 벌점 → 2회 이상이면 원클릭 즉시 부여
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 결재 대기 — 기획안 · 예산안 · 포스터 · 체육 보고서 (결재함과 같은 기준) */
  function docWaitCount() {
    const proposals = (store.state.planning?.proposals || []).filter((p) => p.status === "submitted").length;
    const orders = store.orderReports().filter((r) => store.orderStatus(r) === "submitted").length;
    const posters = store.pendingPosters().length;
    const sports = store.pendingSportsReports().length;
    return { total: proposals + orders + posters + sports, proposals, orders, posters, sports };
  }

  function shortDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  /* 선도 기록의 시각 표기 — 원본 아침선도 기록 목록과 같은 형식 */
  function timeLabel(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || "";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  }

  /* 선생님 계정만 — 아니면 학생 홈으로 돌려보낸다(화면 자체도 열리지 않게). */
  function teacherOnly() {
    const me = store.me();
    if (!me) {
      S.router.go("login", { replace: true });
      return null;
    }
    if (me.status === "pending") return "pending";
    if (!store.isTeacher()) return "denied";
    return me;
  }

  function deniedCard(title, sub) {
    return h`${UI.pageHead({ eyebrow: "선생님", title, sub: "선생님 계정만 열 수 있어요." })}
      <div class="card card-pad">${UI.empty("lock", "선생님 계정으로 로그인해 주세요", sub, `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
  }

  /* 선도 벌점 관리 — 아침선도와 급식선도를 한 화면의 두 탭으로 묶었다(2026-12-14 단순화).
     사이드바·하단 탭은 「선도 벌점 관리」 하나만 두고, 여기서 아침/급식만 오간다. */
  function dutyTabs(active) {
    const items = [
      { id: "morning", label: "아침선도 벌점", href: "#/teacher-morning", count: store.morningPendingRecords().length },
      { id: "lunch", label: "급식선도", href: "#/teacher-lunch", count: store.lunchList().filter((r) => Math.floor((r.count || 0) / 2) > 0).length },
    ];
    return h`
      <div class="tabs mb-20">
        ${items.map((t) => h`
          <a class="tab ${active === t.id ? "is-active" : ""}" href="${t.href}" aria-current="${active === t.id ? "page" : "false"}">
            ${t.label}${t.count ? h`<span class="tab-count">${t.count}</span>` : ""}
          </a>`)}
      </div>`;
  }

  /* ============================================================
     선생님 홈 — 세 가지 큰 버튼
     ============================================================ */
  S.views.teacherHome = function () {
    const me = teacherOnly();
    if (!me) return "";
    if (me === "pending") return S.views.pendingScreen();

    /* 가입 신청 — 신규 대기 + 거부 뒤 다시 낸 재신청을 함께 센다.
       사이드바·관리자 콘솔 「승인 대기」 배지와 같은 수(reviewQueueCount)를 쓴다. */
    const pendingUsers = store.reviewQueueCount();
    const docs = docWaitCount();
    const waitTotal = pendingUsers + docs.total;

    /* 아침선도 — 아직 벌점을 주지 않은 기록 수/점수 */
    const morning = store.morningList();
    const morningPending = store.morningPendingRecords();
    const morningPts = U.sum(morningPending, (r) => Number(r.score) || 0);
    const morningDone = morning.filter((r) => r.settledAt).length;

    /* 급식선도 — 당번표 대신 벌점을 줄 수 있는 학생(2회 이상) 수/점수 */
    const lunchRows = store.lunchList();
    const lunchDue = lunchRows.filter((r) => Math.floor((r.count || 0) / 2) > 0);
    const lunchPts = U.sum(lunchDue, (r) => Math.floor((r.count || 0) / 2));

    return h`
      <div class="app-screen teacher-home">
        <section class="th-hero" aria-label="선생님 홈 인사">
          <img class="th-watermark" src="assets/sahs-emblem.png" alt="" aria-hidden="true" draggable="false">
          <div class="th-hero-main">
            <span class="th-mark"><img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표" draggable="false"></span>
            <div class="th-hero-text">
              <div class="th-eyebrow">${U.dateFull(new Date())} · 선생님</div>
              <h1 class="th-greet">${me.name} 선생님, 안녕하세요</h1>
              <div class="th-chips">
                <span class="th-chip is-role">${me.position || "교사"}</span>
                <span class="th-chip ${waitTotal ? "is-due" : ""}">오늘 처리할 일 ${waitTotal}건</span>
              </div>
            </div>
          </div>
        </section>

        <div class="th-grid">
          <section class="tc-card" data-tone="approve">
            <div class="tc-top">
              <span class="tc-ic">${icon("checkCircle")}</span>
              <span class="tc-kicker">승인 · 결재</span>
              ${waitTotal ? h`<span class="tc-count">${waitTotal}</span>` : ""}
            </div>
            <b class="tc-title">${waitTotal ? "기다리는 서류가 " + waitTotal + "건 있어요" : "기다리는 결재가 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">가입 신청 <b>${pendingUsers}건</b> · 문서 결재 <b>${docs.total}건</b></span>
              ${docs.total ? h`<span class="tc-line is-sub">기획안 ${docs.proposals} · 예산안 ${docs.orders} · 포스터 ${docs.posters} · 체육 ${docs.sports}</span>` : ""}
            </span>
            <div class="tc-foot">
              <a class="tc-btn" href="#/teacher">${icon("file")} 결재함 열기</a>
              <a class="tc-btn is-quiet" href="#/admin/approvals">${icon("userPlus")} 가입 승인${pendingUsers ? " " + pendingUsers + "건" : ""}</a>
            </div>
          </section>

          <a class="tc-card" data-tone="morning" href="#/teacher-morning">
            <span class="tc-top">
              <span class="tc-ic">${icon("sun")}</span>
              <span class="tc-kicker">아침선도 벌점</span>
              ${morningPending.length ? h`<span class="tc-count">${morningPending.length}건</span>` : ""}
            </span>
            <b class="tc-title">${morningPending.length ? "부여할 벌점 " + morningPending.length + "건 · " + morningPts + "점" : morning.length ? "새로 부여할 기록이 없어요" : "아침선도 기록이 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">기록 <b>${morning.length}건</b> · 부여 완료 <b>${morningDone}건</b></span>
              <span class="tc-line is-sub">기록마다 바로 벌점 부여</span>
            </span>
            <span class="tc-go">기록 목록 열기 ${icon("arrowRight")}</span>
          </a>

          <a class="tc-card" data-tone="lunch" href="#/teacher-lunch">
            <span class="tc-top">
              <span class="tc-ic">${icon("meal")}</span>
              <span class="tc-kicker">급식선도</span>
              ${lunchDue.length ? h`<span class="tc-count">${lunchDue.length}명</span>` : ""}
            </span>
            <b class="tc-title">${lunchDue.length ? "벌점 대상 " + lunchDue.length + "명 · " + lunchPts + "점" : lunchRows.length ? "부여할 급식선도 벌점이 없어요" : "급식선도 기록이 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">급식선도 <b>${lunchRows.length}명</b> · 2회 이상 <b>${lunchDue.length}명</b></span>
              <span class="tc-line is-sub">2회당 1점 · 목록에서 바로 부여</span>
            </span>
            <span class="tc-go">급식선도 열기 ${icon("arrowRight")}</span>
          </a>
        </div>

        <p class="th-note">
          ${icon("info")}
          <span>선생님 계정은 결재와 선도 기록만 볼 수 있어요. 학생의 개인 벌점·우산 이력은 보이지 않아요.</span>
        </p>

        <a class="th-vote" href="#/votes">
          <span class="tv-ic">${icon("vote")}</span>
          <span class="tv-body">
            <b>학교 투표 · 결과표</b>
            <span>${S.votes && S.votes.isManager() ? (S.votes.openVotes().length ? "진행 중 " + S.votes.openVotes().length + "건 · 결과표를 열어 인쇄·CSV로 받을 수 있어요" : "투표를 열거나 결과표를 인쇄·CSV로 받을 수 있어요") : "투표 결과표는 학생회 기획부·회장단과 선생님만 볼 수 있어요"}</span>
          </span>
          <span class="tv-go">${icon("chevronRight")}</span>
        </a>
      </div>`;
  };

  /* ============================================================
     아침선도 벌점 — 기록 목록 그대로 + 기록마다 바로 부여
     ============================================================ */
  function grantCell(r) {
    if (r.settledAt) return h`<span class="tm-badge is-done">${icon("checkCircle")} 부여됨</span>`;
    if (!(Number(r.score) > 0)) return h`<span class="tm-badge">0점</span>`;
    return h`<button class="btn btn-sm" data-action="morning-give" data-arg="${r.id}">벌점 부여</button>`;
  }

  function copyTextOf(rows) {
    const head = "학번\t이름\t사유\t점수\t시각\t벌점";
    const body = rows.map((r) =>
      [
        r.studentId,
        r.studentName,
        r.reason || "",
        (Number(r.score) || 0) + "점",
        timeLabel(r.createdAt),
        r.settledAt ? "부여됨" : "",
      ].join("\t")
    );
    return [head, ...body].join("\n");
  }

  function printSheet(rows) {
    UI.modal({
      title: "아침선도 기록",
      desc: `${U.dateFull(new Date())} · 점수 높은 순 → 최근 등록 순`,
      body: h`
        <div class="doc-print-sheet">
          <h2 class="tms-title">아침선도 기록</h2>
          <div class="tms-sub">서울미술고등학교 · ${U.dateFull(new Date())} · ${rows.length}건</div>
          <table class="tms-table">
            <thead>
              <tr><th>학번</th><th>이름</th><th>사유</th><th class="num">점수</th><th>시각</th><th>벌점</th></tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r) => h`
                <tr>
                  <td>${r.studentId}</td><td>${r.studentName}</td><td>${r.reason || ""}</td>
                  <td class="num">${Number(r.score) || 0}점</td><td>${timeLabel(r.createdAt)}</td>
                  <td>${r.settledAt ? "부여됨" : ""}</td>
                </tr>`)
                : h`<tr><td colspan="6" class="tms-empty">기록이 없습니다.</td></tr>`}
            </tbody>
          </table>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        <button class="btn" data-action="doc-print-run">${icon("file")} 인쇄 / PDF</button>`,
    });
  }

  S.views.teacherMorning = function () {
    const me = teacherOnly();
    if (!me) return "";
    if (me === "pending") return S.views.pendingScreen();
    if (me === "denied") return deniedCard("아침선도 벌점", "아침선도 기록 목록은 선생님만 볼 수 있어요.");

    /* 선도부 원본 목록(morningList)은 그대로 두고, 선생님 화면에서는
       벌점을 부여한 기록(settledAt)을 급식선도처럼 바로 걷어 낸다. */
    const all = store.morningList();
    const rows = all.filter((r) => !r.settledAt);
    const pendingPts = U.sum(rows, (r) => Number(r.score) || 0);
    const grantedCount = all.length - rows.length;

    return h`
      ${UI.pageHead({
        eyebrow: "선생님 · 선도 벌점 관리",
        title: "아침선도 벌점",
        sub: "선도부가 남긴 아침선도 기록이에요. 벌점을 부여하면 학생의 내 벌점에 바로 들어가요.",
        actions: h`
          <button class="btn btn-secondary btn-sm" data-action="morning-print">${icon("file")} 인쇄</button>
          <button class="btn btn-sm" data-action="morning-copy">${icon("copy")} 목록 복사</button>`,
      })}
      ${dutyTabs("morning")}

      ${!rows.length
        ? h`<div class="card card-pad">${UI.empty(
            "sun",
            all.length ? "부여할 아침선도 기록이 없어요" : "아침선도 기록이 아직 없어요",
            all.length
              ? `기록 ${all.length}건에 모두 벌점을 부여해 목록이 비었어요. 선도부가 새 기록을 남기면 다시 여기에 쌓입니다.`
              : "선도부가 아침선도 화면에서 학번과 사유로 기록하면 이 목록에 쌓입니다.",
            ""
          )}</div>`
        : h`
        <section class="card tm-card">
          <div class="card-head">
            <div>
              <h2 class="section-title">기록 목록</h2>
              <div class="section-desc">아직 벌점을 주지 않은 기록 <b>${rows.length}건 · ${pendingPts}점</b>${grantedCount ? ` · 이미 부여한 ${grantedCount}건은 목록에서 빠졌어요` : ""}</div>
            </div>
            <span class="badge badge-neutral">${rows.length}건</span>
          </div>

          <div class="table-wrap only-wide">
            <table class="table tm-table">
              <thead><tr><th>학번</th><th>이름</th><th>사유</th><th class="num">점수</th><th>시각</th><th class="col-act">부여</th></tr></thead>
              <tbody>
                ${rows.map((r) => h`
                  <tr class="is-due">
                    <td class="t-strong nowrap">${r.studentId}</td>
                    <td class="nowrap"><b>${r.studentName}</b></td>
                    <td>${r.reason || ""}</td>
                    <td class="num"><span class="tm-pen ${Number(r.score) > 0 ? "has" : ""}">${Number(r.score) || 0}</span>점</td>
                    <td class="nowrap faint">${timeLabel(r.createdAt)}</td>
                    <td class="col-act"><div class="tm-acts">${grantCell(r)}</div></td>
                  </tr>`)}
              </tbody>
            </table>
          </div>

          <div class="dm-list">
            ${rows.map((r) => h`
              <div class="dm-row">
                <span class="dm-row-main"><b>${r.studentName}</b><em>${r.studentId} · ${r.reason || ""} · ${timeLabel(r.createdAt)}</em></span>
                <span class="dm-row-score">${Number(r.score) || 0}점</span>
                ${grantCell(r)}
              </div>`)}
          </div>

          <div class="panel-foot">
            <span class="faint" style="font-size:11px">점수 높은 순 → 최근 등록 순 · 부여한 기록은 목록에서 사라져요.</span>
            <span class="grow"></span>
            <button class="btn btn-ghost btn-sm" data-action="morning-copy">${icon("copy")} 목록 복사</button>
            <button class="btn btn-ghost btn-sm" data-action="morning-print">${icon("file")} 인쇄</button>
          </div>
        </section>`}

      <div class="callout callout-muted mt-16">
        ${icon("info")}
        <div>벌점을 부여하면 그 기록은 이 목록에서 빠지고 학생의 <b>내 벌점</b>에 들어가요. 선도부의 원본 기록은 그대로 남습니다.</div>
      </div>`;
  };

  /* ============================================================
     급식선도 — 목록만 깔끔하게 + 원클릭 즉시 부여
     ============================================================ */
  function lunchGrantCell(r) {
    const penalty = Math.floor((r.count || 0) / 2);
    if (penalty > 0) {
      return h`<button class="btn btn-sm" data-action="lunch-grant" data-arg="${r.studentId}">벌점 부여</button>`;
    }
    return h`<button class="btn btn-sm" data-action="lunch-grant" data-arg="${r.studentId}" disabled>벌점 부여</button>`;
  }

  S.views.teacherLunch = function () {
    const me = teacherOnly();
    if (!me) return "";
    if (me === "pending") return S.views.pendingScreen();
    if (me === "denied") return deniedCard("급식선도", "급식선도 목록은 선생님만 볼 수 있어요.");

    const rows = store.lunchList();
    const due = rows.filter((r) => Math.floor((r.count || 0) / 2) > 0);
    const duePoints = U.sum(due, (r) => Math.floor((r.count || 0) / 2));

    return h`
      ${UI.pageHead({
        eyebrow: "선생님 · 선도 벌점 관리",
        title: "급식선도",
        sub: "학생별 누적 횟수입니다. 2회 이상이면 “벌점 부여”로 바로 벌점을 줄 수 있어요.",
      })}
      ${dutyTabs("lunch")}

      ${!rows.length
        ? h`<div class="card card-pad">${UI.empty(
            "meal",
            "급식선도 기록이 아직 없어요",
            "선도부가 급식선도 화면에서 학번을 등록하면 이 목록에 쌓입니다.",
            `<a class="btn btn-secondary" href="#/council/lunch">${icon("plus")} 급식선도 기록 입력</a>`
          )}</div>`
        : h`
        <section class="card tm-card">
          <div class="card-head">
            <div>
              <h2 class="section-title">급식선도 목록</h2>
              <div class="section-desc">횟수가 많은 학생부터 보여 드려요.</div>
            </div>
            <span class="badge badge-neutral">${rows.length}명</span>
          </div>

          <div class="table-wrap only-wide">
            <table class="table tm-table">
              <thead><tr><th>학번</th><th>이름</th><th class="num">누적 횟수</th><th class="num">부여할 벌점</th><th class="col-act">부여</th></tr></thead>
              <tbody>
                ${rows.map((r) => {
                  const penalty = Math.floor((r.count || 0) / 2);
                  return h`
                    <tr class="${penalty > 0 ? "is-due" : ""}">
                      <td class="t-strong nowrap">${r.studentId}</td>
                      <td class="nowrap"><b>${r.studentName}</b></td>
                      <td class="num"><b class="tm-num">${r.count}</b>회</td>
                      <td class="num"><span class="tm-pen ${penalty > 0 ? "has" : ""}">${penalty}</span>점</td>
                      <td class="col-act"><div class="tm-acts">${lunchGrantCell(r)}</div></td>
                    </tr>`;
                })}
              </tbody>
            </table>
          </div>

          <div class="lu-list">
            ${rows.map((r) => {
              const penalty = Math.floor((r.count || 0) / 2);
              return h`
                <div class="lu-lrow">
                  <span class="lu-lmain"><b>${r.studentName}</b><em>${r.studentId}</em></span>
                  <span class="lu-lcount">${r.count}회</span>
                  <span class="lu-lpen ${penalty > 0 ? "is-on" : ""}">${penalty > 0 ? `벌점 ${penalty}점` : "-"}</span>
                  ${lunchGrantCell(r)}
                </div>`;
            })}
          </div>

          <div class="panel-foot">
            <span class="faint" style="font-size:11px">2회당 1점 · 부여하면 남는 횟수만 다시 쌓입니다.</span>
            <span class="grow"></span>
            <span class="faint" style="font-size:11px">벌점 대상 <b>${due.length}명</b> · <b>${duePoints}점</b></span>
          </div>
        </section>`}

      <div class="callout callout-muted mt-16">
        ${icon("info")}
        <div>벌점을 부여하면 학생의 <b>내 벌점</b>에 바로 들어가고, 남는 횟수만 목록에 남아요.
        기록 입력·횟수 조정은 선도부의 급식선도 화면에서 합니다.</div>
      </div>`;
  };

  S.teacher = { docWaitCount, copyTextOf, printSheet, shortDate, timeLabel };
})();
