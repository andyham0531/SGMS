/* ============================================================
   SGMS v2 — 선생님 화면
   · 선생님 홈(#/teacher-home)  승인·결재 / 아침선도 벌점 / 급식선도 세 가지만 크게
   · 아침선도 벌점(#/teacher-morning)  나이스에 입력할 명단을 한 표로
     학번 · 이름 · 누적 횟수 · 부여할 벌점(2회당 1점) · 최근 날짜/사유
     → 벌점 부여(학생 「내 벌점」에 바로 반영) · 나이스 입력 완료 체크 · 전체 복사/인쇄
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const DOW = ["일", "월", "화", "수", "목", "금", "토"];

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

  /* ============================================================
     선생님 홈 — 세 가지 큰 버튼
     ============================================================ */
  S.views.teacherHome = function () {
    const me = teacherOnly();
    if (!me) return "";
    if (me === "pending") return S.views.pendingScreen();

    const pendingUsers = store.pendingUsers().length;
    const docs = docWaitCount();
    const waitTotal = pendingUsers + docs.total;

    const rows = store.morningTargets();
    const dueRows = rows.filter((r) => r.penalty > 0);
    const duePoints = U.sum(dueRows, (r) => r.penalty);
    const neisLeft = rows.filter((r) => r.neisPending).length;

    const plan = S.duty.todayPlan();
    const lunch = plan.lunch;
    const lunchWho = lunch.members.length ? lunch.members.map((m) => m.name).join(" · ") : "";
    const next = plan.nextServing;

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
              ${dueRows.length ? h`<span class="tc-count">${dueRows.length}명</span>` : ""}
            </span>
            <b class="tc-title">${dueRows.length ? "벌점 대상 " + dueRows.length + "명 · " + duePoints + "점" : rows.length ? "새로 부여할 벌점이 없어요" : "아침선도 기록이 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">아침선도 기록 <b>${rows.length}명</b> · 나이스 입력 대기 <b>${neisLeft}명</b></span>
              <span class="tc-line is-sub">2회당 1점 · 학번·이름·횟수·벌점을 한 표로</span>
            </span>
            <span class="tc-go">명단 열기 ${icon("arrowRight")}</span>
          </a>

          <a class="tc-card" data-tone="lunch" href="#/council/lunch">
            <span class="tc-top">
              <span class="tc-ic">${icon("meal")}</span>
              <span class="tc-kicker">급식선도</span>
              <span class="tc-count is-quiet">${lunch.serving ? "오늘" : "다음"}</span>
            </span>
            <b class="tc-title">${lunch.serving ? lunch.pair + " · " + lunch.start + " – " + lunch.end : "오늘은 급식선도가 없어요"}</b>
            <span class="tc-meta">
              <span class="tc-line">${lunch.serving
                ? h`${lunchWho || "조원 미정"}${lunch.grade ? " · " + lunch.grade + "학년 주" : ""}`
                : h`${lunch.mealNote ? lunch.mealNote + " · " : ""}${next ? "다음은 " + shortDate(next.date) + " " + next.pair : "다음 수업일에 다시 열립니다."}`}</span>
              <span class="tc-line is-sub">당번표 · 오늘의 선도 · 기록 확인</span>
            </span>
            <span class="tc-go">급식선도 열기 ${icon("arrowRight")}</span>
          </a>
        </div>

        <p class="th-note">
          ${icon("info")}
          <span>선생님 계정은 결재와 선도 명단(학번·이름·횟수·벌점)만 봅니다. 학생의 개인 벌점·우산 이력 화면은 열지 않아요.</span>
        </p>
      </div>`;
  };

  /* ============================================================
     아침선도 벌점 — 나이스 입력용 명단
     ============================================================ */
  function statusOf(row) {
    if (row.penalty > 0) return { key: "due", label: "부여 전" };
    if (row.neisPending) return { key: "neis", label: "나이스 입력 전" };
    if (row.neisAt) return { key: "done", label: "입력 완료" };
    if (row.count === 1) return { key: "single", label: "1회 · 대상 아님" };
    return { key: "settled", label: "부여 완료" };
  }

  function copyTextOf(rows) {
    const head = "학번\t이름\t누적 횟수\t부여할 벌점\t최근 날짜\t사유";
    const body = rows.map((r) =>
      [r.studentId, r.name, r.count + "회", r.penalty + "점", r.lastAt ? shortDate(r.lastAt) : "", r.lastReason || ""].join("\t")
    );
    return [head, ...body].join("\n");
  }

  function printSheet(rows) {
    UI.modal({
      title: "아침선도 벌점 대상자 명단",
      desc: `${U.dateFull(new Date())} · 2회당 벌점 1점`,
      body: h`
        <div class="doc-print-sheet">
          <h2 class="tms-title">아침선도 벌점 대상자 명단</h2>
          <div class="tms-sub">서울미술고등학교 · ${U.dateFull(new Date())} · 총 ${rows.length}명</div>
          <table class="tms-table">
            <thead>
              <tr><th>학번</th><th>이름</th><th class="num">누적</th><th class="num">벌점</th><th>최근</th><th>사유</th><th>나이스</th></tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r) => h`
                <tr>
                  <td>${r.studentId}</td><td>${r.name}</td>
                  <td class="num">${r.count}회</td><td class="num">${r.penalty}점</td>
                  <td>${r.lastAt ? shortDate(r.lastAt) : ""}</td><td>${r.lastReason || ""}</td>
                  <td>${r.neisPending ? "입력 필요" : r.neisAt ? shortDate(r.neisAt) + " 완료" : ""}</td>
                </tr>`)
                : `<tr><td colspan="7" class="tms-empty">기록이 없습니다.</td></tr>`}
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
    if (me === "denied") {
      return h`${UI.pageHead({ eyebrow: "선생님", title: "아침선도 벌점", sub: "선생님 계정만 열 수 있어요." })}
        <div class="card card-pad">${UI.empty("lock", "선생님 계정으로 로그인해 주세요", "벌점 명단은 선생님만 볼 수 있어요.", `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
    }

    const all = store.morningTargets();
    const filter = S.ui.morningFilter === "due" ? "due" : "all";
    const due = all.filter((r) => r.penalty > 0);
    const shown = filter === "due" ? due : all;
    const duePoints = U.sum(due, (r) => r.penalty);
    const neisLeft = all.filter((r) => r.neisPending).length;
    const totalRecords = U.sum(all, (r) => r.count);

    return h`
      ${UI.pageHead({
        eyebrow: "선생님 · 아침선도",
        title: "아침선도 벌점",
        sub: "나이스에 입력할 명단입니다. 2회당 벌점 1점으로 계산합니다.",
        actions: h`
          <button class="btn btn-secondary btn-sm" data-action="morning-print">${icon("file")} 인쇄</button>
          <button class="btn btn-sm" data-action="morning-copy">${icon("copy")} 명단 복사</button>`,
      })}

      <div class="tm-stats">
        ${UI.stat({ label: "벌점 대상", value: due.length, unit: "명", sub: "미정산 2회 이상", tone: "soft-warn", iconName: "sun" })}
        ${UI.stat({ label: "부여할 벌점", value: duePoints, unit: "점", sub: "2회당 1점", iconName: "shield" })}
        ${UI.stat({ label: "나이스 입력 대기", value: neisLeft, unit: "명", sub: neisLeft ? "입력 완료로 체크" : "모두 입력했어요", iconName: "checkCircle" })}
        ${UI.stat({ label: "아침선도 기록", value: totalRecords, unit: "건", sub: all.length + "명", iconName: "list" })}
      </div>

      <div class="tm-head">
        <div class="chip-row">
          ${[["all", "전체 " + all.length], ["due", "벌점 대상 " + due.length]].map(([id, label]) => h`
            <button class="chip chip-sm ${filter === id ? "is-active" : ""}" data-action="morning-filter" data-arg="${id}">${label}</button>`)}
        </div>
        <span class="tm-head-note">${icon("info")} 학번 순서가 아니라 <b>부여할 벌점이 많은 학생부터</b> 보여 드려요.</span>
      </div>

      ${!shown.length
        ? h`<div class="card card-pad">${UI.empty(
            "sun",
            filter === "due" ? "지금 부여할 벌점이 없어요" : "아침선도 기록이 아직 없어요",
            filter === "due"
              ? "기록이 2회 이상 쌓이면 여기에 나타납니다. 아래 「전체」에서 1회 기록도 볼 수 있어요."
              : "선도부가 아침선도 화면에서 학번과 사유로 기록하면 이 표에 쌓입니다.",
            `<a class="btn btn-secondary" href="#/dept/seondo/morning">${icon("plus")} 아침선도 기록 입력</a>`
          )}</div>`
        : h`
        <section class="card tm-card">
          <div class="table-wrap only-wide">
            <table class="table tm-table">
              <thead>
                <tr>
                  <th class="col-id">학번</th><th>이름</th>
                  <th class="num">누적 횟수</th><th class="num">부여할 벌점</th>
                  <th>최근 날짜 · 사유</th><th class="col-act">처리</th>
                </tr>
              </thead>
              <tbody>
                ${shown.map((r) => {
                  const st = statusOf(r);
                  return h`
                    <tr class="${st.key === "due" ? "is-due" : ""}">
                      <td class="t-strong nowrap">${r.studentId}</td>
                      <td class="nowrap"><b>${r.name}</b>${r.points ? h`<span class="tm-total">누적 벌점 ${r.points}점</span>` : ""}</td>
                      <td class="num"><b class="tm-num">${r.count}</b>회${r.spare ? h`<span class="tm-spare">${r.spare}회 미정산</span>` : ""}</td>
                      <td class="num"><span class="tm-pen ${r.penalty ? "has" : ""}">${r.penalty}</span>점</td>
                      <td class="tm-last">
                        ${r.lastAt ? h`${icon("clock")}<span>${shortDate(r.lastAt)} · ${r.lastReason || "사유 없음"}</span>` : "—"}
                      </td>
                      <td class="col-act">
                        <div class="tm-acts">
                          ${r.penalty > 0
                            ? h`<button class="btn btn-sm" data-action="morning-give" data-arg="${r.studentId}">벌점 부여</button>`
                            : ""}
                          ${r.penalty === 0 && r.neisPending
                            ? h`<button class="btn btn-secondary btn-sm" data-action="morning-neis" data-arg="${r.studentId}">${icon("check")} 나이스 입력 완료</button>`
                            : ""}
                          ${r.penalty === 0 && !r.neisPending && r.neisAt
                            ? h`<span class="tm-badge is-done">${icon("checkCircle")} 입력 완료 ${shortDate(r.neisAt)}</span>
                                <button class="btn-icon tm-undo" data-action="morning-neis-undo" data-arg="${r.studentId}" aria-label="나이스 입력 완료 되돌리기">${icon("refresh")}</button>`
                            : ""}
                          ${r.penalty === 0 && !r.neisPending && !r.neisAt
                            ? h`<span class="tm-badge">${st.label}</span>`
                            : ""}
                        </div>
                      </td>
                    </tr>`;
                })}
              </tbody>
            </table>
          </div>

          <div class="tm-list">
            ${shown.map((r) => {
              const st = statusOf(r);
              return h`
                <article class="tm-row ${st.key === "due" ? "is-due" : ""}">
                  <div class="tm-row-top">
                    <span class="tm-row-who"><b>${r.name}</b><em>${r.studentId}</em></span>
                    <span class="tm-pen ${r.penalty ? "has" : ""}">${r.penalty}점</span>
                  </div>
                  <div class="tm-row-meta">
                    <span class="tm-row-count">누적 <b>${r.count}회</b>${r.spare ? " · " + r.spare + "회 미정산" : ""}</span>
                    <span class="tm-row-last">${r.lastAt ? shortDate(r.lastAt) + " · " + (r.lastReason || "") : ""}</span>
                  </div>
                  <div class="tm-acts">
                    ${r.penalty > 0 ? h`<button class="btn btn-sm" data-action="morning-give" data-arg="${r.studentId}">벌점 부여</button>` : ""}
                    ${r.penalty === 0 && r.neisPending ? h`<button class="btn btn-secondary btn-sm" data-action="morning-neis" data-arg="${r.studentId}">${icon("check")} 나이스 입력 완료</button>` : ""}
                    ${r.penalty === 0 && !r.neisPending && r.neisAt ? h`<span class="tm-badge is-done">${icon("checkCircle")} 입력 완료 ${shortDate(r.neisAt)}</span>` : ""}
                    ${r.penalty === 0 && !r.neisPending && !r.neisAt ? h`<span class="tm-badge">${st.label}</span>` : ""}
                  </div>
                </article>`;
            })}
          </div>

          <div class="panel-foot">
            <span class="faint" style="font-size:11px">2회당 1점 · 남는 1회는 다음 기록과 함께 다시 계산됩니다.</span>
            <span class="grow"></span>
            <a class="btn btn-ghost btn-sm" href="#/dept/seondo/morning">${icon("plus")} 기록 입력</a>
            <button class="btn btn-ghost btn-sm" data-action="morning-copy">${icon("copy")} 명단 복사</button>
            <button class="btn btn-ghost btn-sm" data-action="morning-print">${icon("file")} 인쇄</button>
          </div>
        </section>`}

      <div class="callout callout-muted mt-16">
        ${icon("info")}
        <div>「벌점 부여」를 누르면 그 2회가 정산되어 학생의 「내 벌점」에 <b>아침 N회 · N점</b>으로 보입니다.
        나이스에 입력한 뒤 <b>나이스 입력 완료</b>를 눌러 두면 다음에 누가 남았는지 한눈에 보입니다.</div>
      </div>`;
  };

  S.teacher = { docWaitCount, copyTextOf, printSheet, shortDate };
})();
