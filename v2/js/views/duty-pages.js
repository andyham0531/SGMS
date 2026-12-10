/* ============================================================
   SGMS v2 — 선도 기록 화면 (원본 SGMS 화면 그대로 이식)
   · 아침선도: SGMS/morning.html · morning.js
     학번 입력 → 명렬표 이름 자동완성, 사유(정복미착용 1점 / 사복착용 2점 / 기타 직접입력) → 등록,
     기록 목록(점수 높은 순 → 최근 순), 전체 삭제
   · 급식선도: SGMS/lunch.html · lunch.js
     학번 입력 → 명렬표 이름 자동완성, 등록(횟수 +1), 학생 목록(횟수 많은 순),
     선택 후 －/＋ 조정(0이면 목록에서 사라짐), 2회당 벌점 1점 '부여', 전체 삭제(비밀번호)
   저장은 Firestore(v2_morning · v2_lunch_counts)로 해 선도부·선생님 화면에 함께 보인다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.ui.morningReason = S.ui.morningReason || "정복미착용";
  S.ui.lunchSel = S.ui.lunchSel || null;

  const REASONS = [
    { value: "정복미착용", score: 1 },
    { value: "사복착용", score: 2 },
    { value: "기타", score: null },
  ];

  function timeLabel(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || "";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  }

  /* ── 아침선도 ─────────────────────────────────────────── */
  S.views.morningDuty = function ({ editable = true } = {}) {
    const rows = store.morningList();
    const reason = REASONS.find((r) => r.value === S.ui.morningReason) ? S.ui.morningReason : "정복미착용";
    const isCustom = reason === "기타";

    return h`
      <div class="duty-board">
        <div class="duty-board-head">
          <div>
            <h2 class="section-title">기록 입력</h2>
            <div class="section-desc">학번과 사유로 아침선도 기록을 남깁니다.</div>
          </div>
          <span class="rec-badge is-morning">아침선도</span>
        </div>

        <div class="split-main is-single">
          <div class="stack-16">
            <section class="card card-pad">
              <form data-form="morning" autocomplete="off">
                <div class="field-row">
                  <div class="field">
                    <label class="label" for="mnId">학번</label>
                    <div class="input-wrap">
                      <span class="input-icon">${icon("user")}</span>
                      <input class="input" id="mnId" inputmode="numeric" maxlength="5" placeholder="예: 20101" data-lookup="mn" ${editable ? "" : "disabled"}>
                    </div>
                    <div class="lookup-result" id="mnLookup">학번을 입력하면 이름을 확인합니다.</div>
                  </div>
                  <div class="field">
                    <label class="label" for="mnName">이름</label>
                    <input class="input" id="mnName" placeholder="이름 입력" ${editable ? "" : "disabled"}>
                  </div>
                </div>

                <div class="field">
                  <span class="label">사유</span>
                  <div class="reason-grid">
                    ${REASONS.map((r) => h`
                      <label class="reason-opt ${reason === r.value ? "is-on" : ""}">
                        <input type="radio" name="mnReason" value="${r.value}" ${reason === r.value ? "checked" : ""} ${editable ? "" : "disabled"}>
                        <span class="ro-name">${r.value}${r.score != null ? h`<em>${r.score}점</em>` : h`<em>직접입력</em>`}</span>
                      </label>`)}
                  </div>
                </div>

                <div class="field-row ${isCustom ? "" : "hidden"}" id="mnCustomFields">
                  <div class="field">
                    <label class="label" for="mnCustomReason">사유 직접 입력</label>
                    <input class="input" id="mnCustomReason" maxlength="20" placeholder="예: 교복 미착용" ${editable ? "" : "disabled"}>
                  </div>
                  <div class="field">
                    <label class="label" for="mnCustomScore">점수</label>
                    <input class="input" id="mnCustomScore" type="number" min="0" inputmode="numeric" placeholder="점수 입력" ${editable ? "" : "disabled"}>
                  </div>
                </div>

                <button class="btn btn-block mt-8" type="submit" ${editable ? "" : "disabled"}>${icon("plus")} 등록</button>
              </form>
              <div class="helper mt-8">등록하면 목록이 <b>점수 높은 순 → 최근 등록 순</b>으로 정리됩니다.</div>
            </section>

            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">기록 목록</h2><div class="section-desc">오늘 기록과 지난 기록을 함께 봅니다.</div></div>
                <span class="badge badge-neutral">${rows.length}건</span>
              </div>
              <div class="table-wrap only-wide">
                <table class="table">
                  <thead><tr><th>학번</th><th>이름</th><th>사유</th><th class="num">점수</th><th>시각</th><th></th></tr></thead>
                  <tbody>
                    ${rows.length ? rows.map((r) => h`
                      <tr>
                        <td class="t-strong">${r.studentId}</td>
                        <td>${r.studentName}</td>
                        <td>${r.reason}</td>
                        <td class="num">${r.score}점</td>
                        <td class="nowrap faint">${timeLabel(r.createdAt)}</td>
                        <td class="num nowrap">
                          ${editable ? h`<button class="btn-icon" style="width:26px;height:26px" data-action="morning-del" data-arg="${r.id}" aria-label="삭제">${icon("trash")}</button>` : ""}
                        </td>
                      </tr>`) : h`<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">아직 아침선도 기록이 없습니다.</td></tr>`}
                  </tbody>
                </table>
              </div>
              <div class="dm-list">
                ${rows.length ? rows.map((r) => h`
                  <div class="dm-row">
                    <span class="dm-row-main"><b>${r.studentName}</b><em>${r.studentId} · ${r.reason} · ${timeLabel(r.createdAt)}</em></span>
                    <span class="dm-row-score">${r.score}점</span>
                    ${editable ? h`<button class="btn-icon" style="width:28px;height:28px" data-action="morning-del" data-arg="${r.id}" aria-label="삭제">${icon("trash")}</button>` : ""}
                  </div>`) : h`<p class="faint" style="padding:14px;text-align:center;font-size:12px">아직 아침선도 기록이 없습니다.</p>`}
              </div>
              <div class="panel-foot">
                <span class="faint" style="font-size:11px">선도부와 선생님이 같은 목록을 봐요.</span>
                <span class="grow"></span>
                ${editable && rows.length ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="morning-clear">${icon("trash")} 전체 삭제</button>` : ""}
              </div>
            </section>
          </div>

        </div>
      </div>`;
  };

  /* ── 급식선도 (학생회 워크스페이스) ────────────────────── */
  S.views.councilLunch = function () {
    const me = store.me();
    if (!me) {
      S.router.go("login", { replace: true });
      return "";
    }
    if (me.status === "pending") return S.views.pendingScreen();
    if (!store.isCouncilMember()) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "급식선도", sub: "승인된 학생회 임원만 열 수 있어요." })}
        <div class="card card-pad">${UI.empty("lock", "아직 학생회 임원이 아니에요", "학생회 소속이라면 가입할 때 부서를 선택하거나, 관리자에게 부서 배정을 요청해 주세요.", `<a class="btn btn-secondary" href="#/home">학생 홈으로</a>`)}</div>`;
    }
    const editable = !store.isReadOnly() && !store.isTeacher();
    const board = store.lunchBoard();
    const sel = S.ui.lunchSel ? store.lunchEntry(S.ui.lunchSel) : null;
    if (S.ui.lunchSel && !sel) S.ui.lunchSel = null;

    return h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스 · 급식선도",
        title: "급식선도",
        sub: "학번을 입력해 등록하면 학생별 횟수가 쌓이고, 2회당 벌점 1점을 부여합니다.",
      })}

      <div class="split-main">
        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><h2>급식선도 기록</h2><span class="rec-badge is-lunch">급식선도</span></div>
            <form data-form="lunch" autocomplete="off">
              <div class="field-row">
                <div class="field">
                  <label class="label" for="luId">학번</label>
                  <div class="input-wrap">
                    <span class="input-icon">${icon("user")}</span>
                    <input class="input" id="luId" inputmode="numeric" maxlength="5" placeholder="예: 20101" data-lookup="lu" ${editable ? "" : "disabled"}>
                  </div>
                  <div class="lookup-result" id="luLookup">학번을 입력하면 이름을 확인합니다.</div>
                </div>
                <div class="field">
                  <label class="label" for="luName">이름</label>
                  <input class="input" id="luName" placeholder="이름 입력" ${editable ? "" : "disabled"}>
                </div>
              </div>
              <button class="btn btn-block" type="submit" ${editable ? "" : "disabled"}>${icon("plus")} 등록 (+1회)</button>
            </form>
            <div class="helper mt-8">등록할 때마다 그 학생의 횟수가 1 늘어납니다. 이름은 명렬표에서 자동으로 채워집니다.</div>
          </section>

          <section class="card">
            <div class="card-head">
              <div><h2 class="section-title">학생 목록</h2><div class="section-desc">횟수가 많은 학생부터 보여 줍니다. 행을 누르면 아래에서 조정할 수 있어요.</div></div>
              <span class="badge badge-neutral">${board.length}명</span>
            </div>
            <div class="table-wrap only-wide">
              <table class="table lunch-table">
                <thead><tr><th></th><th>학번</th><th>이름</th><th class="num">횟수</th><th class="num">벌점</th><th></th></tr></thead>
                <tbody>
                  ${board.length ? board.map((r) => {
                    const penalty = Math.floor((r.count || 0) / 2);
                    return h`
                      <tr class="${sel && sel.studentId === r.studentId ? "is-sel" : ""}" data-action="lunch-select" data-arg="${r.studentId}">
                        <td><input type="checkbox" ${sel && sel.studentId === r.studentId ? "checked" : ""} aria-label="선택" readonly></td>
                        <td class="t-strong">${r.studentId}</td>
                        <td>${r.studentName}</td>
                        <td class="num">${r.count}</td>
                        <td class="num ${penalty > 0 ? "penalty-cell" : ""}">${penalty > 0 ? `벌점 ${penalty}점` : "-"}</td>
                        <td class="num">
                          ${penalty > 0 && editable
                            ? h`<button class="btn btn-secondary btn-sm" data-action="lunch-grant" data-arg="${r.studentId}">부여</button>`
                            : h`<span class="faint">-</span>`}
                        </td>
                      </tr>`;
                  }) : h`<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">아직 등록된 학생이 없습니다.</td></tr>`}
                </tbody>
              </table>
            </div>
            <div class="lu-list">
              ${board.length ? board.map((r) => {
                const penalty = Math.floor((r.count || 0) / 2);
                return h`
                  <div class="lu-lrow ${sel && sel.studentId === r.studentId ? "is-sel" : ""}" data-action="lunch-select" data-arg="${r.studentId}">
                    <span class="lu-lmain"><b>${r.studentName}</b><em>${r.studentId}</em></span>
                    <span class="lu-lcount">${r.count}회</span>
                    <span class="lu-lpen ${penalty > 0 ? "is-on" : ""}">${penalty > 0 ? `벌점 ${penalty}점` : "-"}</span>
                    ${penalty > 0 && editable
                      ? h`<button class="btn btn-secondary btn-sm" data-action="lunch-grant" data-arg="${r.studentId}">부여</button>`
                      : ""}
                  </div>`;
              }) : h`<p class="faint" style="padding:14px;text-align:center;font-size:12px">아직 등록된 학생이 없습니다.</p>`}
            </div>
            <div class="panel-foot">
              <span class="faint" style="font-size:11px">벌점은 <b>2회당 1점</b>, 부여하면 남는 횟수는 2로 나눈 나머지입니다.</span>
              <span class="grow"></span>
              ${editable && board.length ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="lunch-clear">${icon("trash")} 전체 삭제</button>` : ""}
            </div>
          </section>
        </div>

        <div class="stack-16">
          <section class="card card-pad lunch-side">
            <div class="sec-head"><h2>선택한 학생</h2><span class="badge badge-neutral">${sel ? "선택됨" : "없음"}</span></div>
            ${sel ? h`
              <div class="lu-sel-name">${UI.avatar(sel.studentName, "avatar-sm")}<b>${sel.studentName}</b><span class="faint">${sel.studentId}</span></div>
              <div class="lu-adjust">
                <button class="lu-circle minus" data-action="lunch-minus" data-arg="${sel.studentId}" aria-label="횟수 줄이기" ${editable ? "" : "disabled"}>−</button>
                <span class="lu-count"><b>${sel.count}</b>회</span>
                <button class="lu-circle plus" data-action="lunch-plus" data-arg="${sel.studentId}" aria-label="횟수 늘리기" ${editable ? "" : "disabled"}>＋</button>
              </div>
              <div class="helper">− 를 눌러 0회가 되면 목록에서 사라집니다.</div>
              <button class="btn btn-secondary btn-block mt-12" data-action="lunch-grant" data-arg="${sel.studentId}" ${editable ? "" : "disabled"}>${icon("shield")} 벌점 부여</button>
              <button class="btn btn-ghost btn-block mt-8" data-action="lunch-deselect">선택 해제</button>
            ` : h`<p class="faint" style="font-size:12px">목록에서 학생을 누르면 여기에서 횟수를 －/＋로 조정하고 벌점을 부여할 수 있어요.</p>`}
          </section>

        </div>
      </div>`;
  };
})();
