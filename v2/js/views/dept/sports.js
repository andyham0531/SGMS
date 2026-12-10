/* ============================================================
   SGMS v2 — 체육부
   · 종목 · 대진 작성 : 종목·팀·대진표를 화면에서 직접 만들고 고친다.
   · 체육대회 운영 일정 : 진행표·준비물 체크·연도 아카이브.
   모든 변경은 store를 거쳐 localStorage에 저장된다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const ROUNDS = [
    { id: "quarters", label: "8강" },
    { id: "semis", label: "4강" },
    { id: "final", label: "결승" },
  ];

  function matchCard(m, round, editable) {
    const team = (name, score, win) => h`
      <div class="match-team ${win ? "win" : ""}">
        <span>${name || "—"}</span><span class="score">${score == null ? "–" : score}</span>
      </div>`;
    return h`
      <div class="match ${editable ? "is-editable" : ""}">
        ${team(m.a, m.sa, m.win === "a")}
        ${team(m.b, m.sb, m.win === "b")}
        <div class="match-meta">
          <span>${[m.time, m.court ? m.court + " 코트" : ""].filter(Boolean).join(" · ") || "시간 미정"}</span>
          ${editable ? h`<button class="match-edit" data-action="sports-match-edit" data-arg="${round}|${m.id}" aria-label="경기 수정">${icon("pen")}</button>` : ""}
        </div>
      </div>`;
  }

  function bracketView(sp, editable) {
    const totalMatches = ROUNDS.reduce((n, r) => n + (sp.bracket[r.id] || []).length, 0);
    return h`
      <section class="sports-hero">
        <div class="sports-hero-top">
          <div>
            <div class="sports-kicker">2026 WINTER SPORTS FESTIVAL</div>
            <h1 class="sports-title">${sp.title}</h1>
            <p class="sports-sub">${U.dateFull(sp.date)} · ${sp.place}</p>
          </div>
          <div class="row gap-8" style="align-items:flex-start">
            <div class="sports-dday"><div class="n">${U.dday(sp.date)}</div><div class="l">체육제까지</div></div>
            ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="sports-info-edit">${icon("pen")} 행사 정보</button>` : ""}
          </div>
        </div>
        <div class="sports-progress">
          <div class="sports-p"><div class="l"><span>종목</span><b>${sp.sportsList.length}개</b></div>${UI.bar(Math.min(100, sp.sportsList.length * 16))}</div>
          <div class="sports-p"><div class="l"><span>참가 팀</span><b>${sp.teams.length}팀</b></div>${UI.bar(Math.min(100, sp.teams.length * 12))}</div>
          <div class="sports-p"><div class="l"><span>대진</span><b>${totalMatches}경기</b></div>${UI.bar(Math.min(100, totalMatches * 10))}</div>
        </div>
      </section>

      <div class="split-main mt-16">
        <section class="card">
          <div class="card-head">
            <div><h2 class="section-title">대진표</h2><div class="section-desc">경기를 눌러 팀·점수·시간을 고칩니다. 아직 정해지지 않은 자리는 비워 두세요.</div></div>
            <div class="row gap-6">
              ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="sports-add-match" data-arg="quarters">${icon("plus")} 경기</button>` : ""}
            </div>
          </div>
          <div class="stack-16" style="padding:16px 18px 18px">
            ${ROUNDS.map((r) => h`
              <div class="br-round">
                <div class="br-round-head">
                  <span class="br-round-label">${r.label}</span>
                  <span class="badge badge-neutral">${(sp.bracket[r.id] || []).length}경기</span>
                </div>
                <div class="br-round-matches">
                  ${(sp.bracket[r.id] || []).length
                    ? sp.bracket[r.id].map((m) => h`<div class="br-slot">${matchCard(m, r.id, editable)}${editable ? h`<button class="br-del" data-action="sports-match-del" data-arg="${r.id}|${m.id}" title="경기 삭제" aria-label="경기 삭제">${icon("trash")}</button>` : ""}</div>`)
                    : h`<button class="br-empty" data-action="sports-add-match" data-arg="${r.id}" ${editable ? "" : "disabled"}>${icon("plus")} ${r.label} 경기 추가</button>`}
                </div>
              </div>`)}
          </div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><h2>종목</h2><span class="badge badge-neutral">${sp.sportsList.length}개</span></div>
            <div class="sports-list">
              ${sp.sportsList.map((s, i) => h`
                <div class="sports-list-row">
                  <span class="tag-mini">${String(i + 1).padStart(2, "0")}</span>
                  <span class="grow" style="font-size:12.5px">${s}</span>
                  ${editable ? h`<button class="btn-icon del" data-action="sports-del-sport" data-arg="${i}" aria-label="${s} 삭제">${icon("trash")}</button>` : ""}
                </div>`)}
              ${sp.sportsList.length ? "" : h`<p class="faint" style="font-size:11.5px">등록된 종목이 없어요.</p>`}
            </div>
            ${editable ? h`<div class="row gap-6 mt-12">
              <input class="input" id="sportName" placeholder="예: 피구" style="flex:1">
              <button class="btn btn-secondary btn-sm" data-action="sports-add-sport">추가</button>
            </div>` : ""}
          </section>

          <section class="card card-pad">
            <div class="sec-head"><h2>참가 팀</h2><span class="badge badge-neutral">${sp.teams.length}팀</span></div>
            <div class="chip-row mt-8">
              ${sp.teams.map((t) => h`<span class="pill">${t.name}${editable ? h`<button class="pill-x" data-action="sports-del-team" data-arg="${t.id}" aria-label="${t.name} 삭제">×</button>` : ""}</span>`)}
              ${sp.teams.length ? "" : h`<p class="faint" style="font-size:11.5px">등록된 팀이 없어요.</p>`}
            </div>
            ${editable ? h`<div class="row gap-6 mt-12">
              <input class="input" id="teamName" placeholder="예: 2-4" style="flex:1">
              <button class="btn btn-secondary btn-sm" data-action="sports-add-team">추가</button>
            </div>` : ""}
          </section>
        </div>
      </div>`;
  }

  function scheduleView(sp, editable) {
    const list = sp.timeline || [];
    return h`
      <div class="split-main">
        <section class="card">
          <div class="card-head">
            <div><h2 class="section-title">행사 진행표</h2><div class="section-desc">${U.dateLabel(sp.date)} · ${sp.place}</div></div>
            <div class="row gap-6">
              <span class="badge badge-info">${U.dday(sp.date)}</span>
              ${editable ? h`<button class="btn btn-sm" data-action="sports-tl-new">${icon("plus")} 진행 항목</button>` : ""}
            </div>
          </div>
          <div class="tl-list">
            ${list.length ? list.map((t) => h`
              <div class="tl-row">
                <span class="tl-time">${t.time || "--:--"}</span>
                <span class="tl-main">
                  <span class="tl-title">${t.title || "이름 없는 항목"}</span>
                  <span class="tl-meta">${[t.place, t.owner ? "담당 " + t.owner : ""].filter(Boolean).join(" · ") || "—"}</span>
                </span>
                <span class="badge ${t.status === "done" ? "badge-ok" : t.status === "open" ? "badge-info" : "badge-neutral"}">${t.status === "done" ? "완료" : t.status === "open" ? "진행 중" : "예정"}</span>
                ${editable ? h`<span class="row gap-4">
                  <button class="btn-icon" data-action="sports-tl-edit" data-arg="${t.id}" aria-label="수정">${icon("pen")}</button>
                  <button class="btn-icon del" data-action="sports-tl-del" data-arg="${t.id}" aria-label="삭제">${icon("trash")}</button>
                </span>` : ""}
              </div>`) : h`<div style="padding:18px">${UI.empty("calendar", "진행 항목이 없어요", editable ? null : "체육부 차장이 진행표를 채웁니다.")}</div>`}
          </div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><h2>준비물 체크</h2><span class="badge badge-neutral">${store.checklist().filter((c) => c.done).length} / ${store.checklist().length}</span></div>
            <div class="stack-16 mt-8">
              ${store.checklist().map((c) => h`
                <div class="ck-row ${c.done ? "is-done" : ""}">
                  <button class="ck-box" data-action="sports-ck-toggle" data-arg="${c.id}" aria-label="${c.text} ${c.done ? "해제" : "완료"}" aria-pressed="${c.done ? "true" : "false"}">${c.done ? icon("check") : ""}</button>
                  <span class="ck-text">${c.text}</span>
                  ${editable ? h`<button class="btn-icon del" data-action="sports-ck-del" data-arg="${c.id}" aria-label="삭제">${icon("x")}</button>` : ""}
                </div>`)}
              ${store.checklist().length ? "" : h`<p class="faint" style="font-size:11.5px">준비물 목록이 비어 있어요.</p>`}
            </div>
            ${editable ? h`<div class="row gap-6 mt-12">
              <input class="input" id="ckText" placeholder="예: 호루라기 · 기록지" style="flex:1">
              <button class="btn btn-secondary btn-sm" data-action="sports-ck-add">추가</button>
            </div>` : ""}
          </section>

          <section class="card card-pad">
            <div class="sec-head"><h2>연도 아카이브</h2><span class="badge badge-neutral">${sp.archive.length}개 연도</span></div>
            ${editable ? h`<button class="btn btn-secondary btn-sm btn-block mt-8" data-action="sports-archive">${icon("archive")} 올해 대진·진행표 보관</button>` : ""}
            <div class="ar-list mt-12">
              ${sp.archive.map((a) => h`
                <div class="ar-row">
                  <div class="ar-year">${a.year}</div>
                  <div class="ar-main">
                    <div class="ar-title">${a.title}</div>
                    <div class="ar-meta">${a.date} · ${a.teams}팀 · ${a.sports}종목 · 우승 ${a.winner}</div>
                  </div>
                </div>`)}
            </div>
          </section>

          <div class="callout">${icon("trophy")}<div>대진표와 진행표는 <b>저장 즉시 이 브라우저에 보관</b>됩니다. 학년도가 바뀌면 위의 “보관”으로 연도별 기록을 남겨 두세요.</div></div>
        </div>
      </div>`;
  }

  /* ============================================================
     진행 보고서 — 체육대회 운영 계획을 A4 한 장으로 정리해 결재 올린다.
     ============================================================ */
  const R_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    submitted: ["선생님 결재 대기", "badge-info"],
    approved: ["승인 완료", "badge-ok"],
    revision: ["수정 요청", "badge-warn"],
  };

  function rStatus(rep) {
    const [label, cls] = R_STATUS[rep.status] || R_STATUS.draft;
    return h`<span class="badge ${cls}">${label}</span>`;
  }

  function kd(ymd) {
    if (!ymd) return "";
    const [y, m, d] = String(ymd).slice(0, 10).split("-");
    return `${y}년 ${m}월 ${d}일`;
  }

  function reportDoc(rep) {
    const period = rep.endDate && rep.endDate !== rep.date ? `${kd(rep.date)} ~ ${kd(rep.endDate)}` : kd(rep.date);
    return h`
      <div class="sreport" id="sportsReportDoc">
        <div class="srep-doc-head">
          <div class="srep-school">서울미술고등학교 학생회 · 체육부</div>
          <h1 class="srep-doc-title">체육대회 진행 보고서</h1>
          <div class="srep-doc-sub">${rep.eventTitle || rep.title}</div>
        </div>
        <table class="srep-meta">
          <tr><th>행사명</th><td data-sr-out="title">${rep.title}</td></tr>
          <tr><th>일시</th><td data-sr-out="period">${period}</td></tr>
          <tr><th>장소</th><td data-sr-out="place">${rep.place || ""}</td></tr>
          <tr><th>담당교사</th><td data-sr-out="teacher">${rep.teacher || ""}</td></tr>
        </table>
        <h2 class="srep-doc-h">1. 진행 순서</h2>
        <table class="srep-table">
          <thead><tr><th style="width:64px">시간</th><th>내용</th><th style="width:110px">장소</th><th style="width:90px">담당</th></tr></thead>
          <tbody>
            ${(rep.order || []).length ? rep.order.map((o, i) => h`<tr><td data-sro-out="${i}|time">${o.time || "—"}</td><td data-sro-out="${i}|title">${o.title || ""}</td><td data-sro-out="${i}|place">${o.place || ""}</td><td data-sro-out="${i}|owner">${o.owner || ""}</td></tr>`)
              : h`<tr><td colspan="4">진행 순서가 비어 있어요.</td></tr>`}
          </tbody>
        </table>
        <h2 class="srep-doc-h">2. 종목별 운영 계획</h2>
        <table class="srep-table">
          <thead><tr><th style="width:80px">종목</th><th>운영 방식</th><th style="width:110px">장소</th><th style="width:110px">담당</th></tr></thead>
          <tbody>
            ${(rep.events || []).length ? rep.events.map((e, i) => h`<tr><td data-sre-out="${i}|name">${e.name || ""}</td><td data-sre-out="${i}|rule">${e.rule || ""}</td><td data-sre-out="${i}|place">${e.place || ""}</td><td data-sre-out="${i}|staff">${e.staff || ""}</td></tr>`)
              : h`<tr><td colspan="4">종목이 비어 있어요.</td></tr>`}
          </tbody>
        </table>
        <h2 class="srep-doc-h">3. 안전 · 비상 대책</h2>
        <p class="srep-doc-p" data-sr-out="safety">${rep.safety || "—"}</p>
        <h2 class="srep-doc-h">4. 인력 배치</h2>
        <p class="srep-doc-p" data-sr-out="staff">${rep.staff || "—"}</p>
        <h2 class="srep-doc-h">5. 준비물</h2>
        <p class="srep-doc-p" data-sr-out="items">${rep.items || "—"}</p>
        <div class="srep-doc-foot">작성 ${store.authorText(rep)} · 서울미술고등학교 학생회 체육부 · ${U.dateLabel(new Date())}</div>
      </div>`;
  }

  /* 결재함·다른 화면에서도 같은 보고서 한 장을 인쇄할 수 있게 내보낸다. */
  S.sportsDocMarkup = reportDoc;

  /* 결재 단계 — 작성 → 제출 → 검토 → 승인 */
  const REPORT_STEP = { draft: 0, submitted: 1, revision: 2, approved: 3 };

  /* 목록 · 상태 — 체육부 도구 “진행 보고서”의 첫 화면.
     기획부 기획안·총무부 예산안과 같은 틀(dept.js 의 deptDocHead · deptDocRow)을 쓴다.
     한 줄을 누르면 그 보고서의 편집기(왼쪽) · 미리보기(오른쪽)가 열린다. */
  function reportList(editable) {
    const reports = store.sportsReports();
    const n = (st) => reports.filter((r) => r.status === st).length;
    /* 배지와 같은 낱말로 센다 */
    const label = (st) => (R_STATUS[st] || R_STATUS.draft)[0];
    return h`
      ${S.deptDocHead({
        badge: "체육대회 진행 보고서",
        title: "진행 보고서 작성 · 결재",
        meta: `전체 ${reports.length}건 · ${label("draft")} ${n("draft")} · ${label("submitted")} ${n("submitted")} · ${label("approved")} ${n("approved")}`,
        action: "sports-report-new",
        actionLabel: "새 보고서",
        editable,
      })}
      <div class="card plan-list">
        ${reports.length
          ? reports.map((r) => S.deptDocRow({
              href: `#/dept/sports/${r.id}`,
              title: r.title || "체육대회 운영 보고서",
              sub: [`${(r.order || []).length}단계 · ${(r.events || []).length}종목`, `작성 ${store.authorName(r)}`, r.date ? U.dateLabel(r.date) : "", r.updatedAt ? `${U.relative(r.updatedAt)} 수정` : ""].filter(Boolean).join(" · "),
              badge: rStatus(r),
              step: REPORT_STEP[r.status] ?? 0,
              openLabel: r.status === "draft" ? "이어 쓰기" : r.status === "revision" ? "다시 쓰기" : "보기",
              submit: editable && (r.status === "draft" || r.status === "revision") ? { action: "sports-report-submit", arg: r.id, label: r.status === "revision" ? "다시 제출" : "제출" } : null,
              del: store.canRemoveSportsReport(r) ? { action: "sports-report-del", arg: r.id, label: `${r.title || "진행 보고서"} 삭제` } : null,
            }))
          : UI.empty("doc", "아직 진행 보고서가 없어요", "“새 보고서”를 누르면 진행표·종목·준비물을 불러와 보고서를 채웁니다.")}
      </div>
      <div class="plan-quiet">
        <a href="#/dept/sports/report">진행 보고서</a><span class="dot-sep">·</span>
        <a href="#/dept/sports/timeline">체육대회 운영 일정</a>
      </div>`;
  }

  function reportView(id, editable) {
    const rep = store.sportsReport(id);
    if (!rep) {
      return h`<div class="card card-pad">${UI.empty("doc", "보고서를 찾을 수 없어요", "목록에서 다시 골라 주세요.", `<a class="btn btn-secondary" href="#/dept/sports/report">진행 보고서 목록</a>`)}</div>`;
    }
    S.ui.sportsReportId = rep.id;
    const locked = !editable || rep.status === "approved";
    const lastFb = (rep.feedback || [])[rep.feedback.length - 1];
    return h`
      <div class="row gap-8 mb-12 pform-topbar" style="flex-wrap:wrap">
        <a class="sec-link" href="#/dept/sports/report">${icon("arrowLeft")} 진행 보고서 목록</a>
        <span class="grow"></span>
        <span class="faint pform-author" style="font-size:11px">${icon("pen")} 작성 ${store.authorText(rep)}</span>
        <span class="faint" style="font-size:11px">진행 ${(rep.order || []).length}단계 · 종목 ${(rep.events || []).length}개</span>
      </div>

      ${UI.docBar({
        badge: rStatus(rep),
        hint: lastFb ? h`<span class="doc-bar-hint">${icon("quote")}<span>${lastFb.text}</span></span>` : "",
        actions: h`
          <button class="btn btn-secondary btn-sm" data-action="sports-report-html" data-arg="${rep.id}">${icon("download")} 파일 저장</button>
          <button class="btn btn-secondary btn-sm" data-action="sports-report-print" data-arg="${rep.id}">${icon("file")} 인쇄 / PDF</button>
          ${!locked && (rep.status === "draft" || rep.status === "revision")
            ? h`<button class="btn btn-sm" data-action="sports-report-submit" data-arg="${rep.id}">${icon("send")} 선생님께 제출</button>`
            : ""}
          ${store.canRemoveSportsReport(rep)
            ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="sports-report-del" data-arg="${rep.id}">${icon("trash")} 삭제</button>`
            : ""}`,
      })}

      <div class="srep-layout ${locked ? "is-locked" : ""}">
        ${locked ? "" : h`
        <section class="card card-pad srep-editor">
          <div class="field-row">
            <div class="field"><label class="label" for="srTitle">행사명</label><input class="input" id="srTitle" data-sr="title" value="${rep.title}"></div>
            <div class="field"><label class="label" for="srPlace">장소</label><input class="input" id="srPlace" data-sr="place" value="${rep.place || ""}"></div>
          </div>
          <div class="field-row">
            <div class="field"><label class="label" for="srDate">시작일</label><input class="input" id="srDate" type="date" value="${rep.date || ""}"></div>
            <div class="field"><label class="label" for="srEnd">끝일</label><input class="input" id="srEnd" type="date" value="${rep.endDate || rep.date || ""}"></div>
          </div>
          <div class="field">
            <label class="label" for="srTeacher">담당교사</label>
            <input class="input" id="srTeacher" data-sr="teacher" value="${rep.teacher || ""}" placeholder="담당 선생님 성함">
          </div>

          <div class="sec-head mt-16"><h2 style="font-size:13px">진행 순서</h2>
            <button class="btn btn-ghost btn-sm" data-action="sports-report-add-order" data-arg="${rep.id}">${icon("plus")} 줄 추가</button>
          </div>
          <div class="srep-rows">
            ${(rep.order || []).map((o, i) => h`
              <div class="srep-row">
                <input class="input srep-time" data-sro="${i}|time" value="${o.time || ""}" placeholder="09:00" aria-label="시간">
                <input class="input" data-sro="${i}|title" value="${o.title || ""}" placeholder="내용" aria-label="내용">
                <input class="input srep-place" data-sro="${i}|place" value="${o.place || ""}" placeholder="장소" aria-label="장소">
                <input class="input srep-owner" data-sro="${i}|owner" value="${o.owner || ""}" placeholder="담당" aria-label="담당">
                <button class="btn-icon del" type="button" data-action="sports-report-del-order" data-arg="${rep.id}|${i}" title="이 줄 삭제" aria-label="${i + 1}번째 줄 삭제">${icon("trash")}</button>
              </div>`)}
          </div>

          <div class="sec-head mt-16"><h2 style="font-size:13px">종목별 운영 계획</h2>
            <button class="btn btn-ghost btn-sm" data-action="sports-report-add-event" data-arg="${rep.id}">${icon("plus")} 종목 추가</button>
          </div>
          <div class="srep-rows">
            ${(rep.events || []).map((e, i) => h`
              <div class="srep-row">
                <input class="input srep-place" data-sre="${i}|name" value="${e.name || ""}" placeholder="종목" aria-label="종목">
                <input class="input" data-sre="${i}|rule" value="${e.rule || ""}" placeholder="운영 방식" aria-label="운영 방식">
                <input class="input srep-place" data-sre="${i}|place" value="${e.place || ""}" placeholder="장소" aria-label="장소">
                <input class="input srep-owner" data-sre="${i}|staff" value="${e.staff || ""}" placeholder="담당" aria-label="담당">
                <button class="btn-icon del" type="button" data-action="sports-report-del-event" data-arg="${rep.id}|${i}" title="이 종목 삭제" aria-label="${i + 1}번째 종목 삭제">${icon("trash")}</button>
              </div>`)}
          </div>

          <div class="field mt-16"><label class="label" for="srSafety">안전 · 비상 대책</label>
            <textarea class="textarea" id="srSafety" data-sr="safety" style="min-height:80px" placeholder="안전 요원 배치, 보건실 연계, 우천 시 운영">${rep.safety || ""}</textarea>
          </div>
          <div class="field"><label class="label" for="srStaff">인력 배치</label>
            <textarea class="textarea" id="srStaff" data-sr="staff" style="min-height:64px" placeholder="총괄 · 진행 · 기록 · 안전 인원">${rep.staff || ""}</textarea>
          </div>
          <div class="field"><label class="label" for="srItems">준비물</label>
            <textarea class="textarea" id="srItems" data-sr="items" style="min-height:64px" placeholder="경기용품 · 기록지 · 상품">${rep.items || ""}</textarea>
          </div>
        </section>`}
        <div class="srep-preview">
          ${reportDoc(rep)}
          <p class="pform-hint">${icon("info")}인쇄 / PDF를 누르면 이 보고서만 A4로 인쇄됩니다. “파일 저장”은 바로 열어 볼 수 있는 문서(.html)로 내려받아요.</p>
        </div>
      </div>`;
  }

  S.deptViews.sports = {
    render(tab, dept, { editable }) {
      const sp = store.sports();
      if (tab === "report") return reportList(editable);
      if (/^sr/.test(tab)) return reportView(tab, editable);
      return tab === "timeline" ? scheduleView(sp, editable) : bracketView(sp, editable);
    },
  };

  /* ── 보고서 내려받기 — 바로 여는 .html · 표 .csv ─────── */
  function downloadFile(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 800);
  }

  function reportHtml(rep) {
    const period = rep.endDate && rep.endDate !== rep.date ? `${kd(rep.date)} ~ ${kd(rep.endDate)}` : kd(rep.date);
    const esc = (v) => U.esc(v == null ? "" : String(v));
    const orderRows = (rep.order || []).map((o) => `<tr><td>${esc(o.time)}</td><td>${esc(o.title)}</td><td>${esc(o.place)}</td><td>${esc(o.owner)}</td></tr>`).join("");
    const eventRows = (rep.events || []).map((e) => `<tr><td>${esc(e.name)}</td><td>${esc(e.rule)}</td><td>${esc(e.place)}</td><td>${esc(e.staff)}</td></tr>`).join("");
    return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${esc(rep.title)}</title>
<style>
  body { font-family: "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; color:#191c26; margin:32px; line-height:1.6; }
  h1 { font-size:22px; margin:0 0 4px; letter-spacing:-.5px; }
  .sub { color:#5f6472; font-size:13px; margin-bottom:18px; }
  .school { font-size:11px; letter-spacing:2px; color:#32387a; }
  table { width:100%; border-collapse:collapse; margin:8px 0 20px; font-size:12.5px; }
  th, td { border:1px solid #c9d0e0; padding:7px 9px; text-align:left; vertical-align:top; }
  th { background:#f1f3f9; font-weight:700; }
  h2 { font-size:14px; margin:20px 0 6px; }
  .foot { margin-top:26px; font-size:11px; color:#5f6472; }
</style></head>
<body>
  <div class="school">서울미술고등학교 학생회 · 체육부</div>
  <h1>${esc(rep.title)}</h1>
  <div class="sub">${esc(rep.eventTitle)} 진행 계획 보고 · ${esc(period)} · ${esc(rep.place)}</div>
  <table>
    <tr><th style="width:96px">담당교사</th><td>${esc(rep.teacher)}</td><th style="width:96px">결재 상태</th><td>${esc((R_STATUS[rep.status] || R_STATUS.draft)[0])}</td></tr>
    <tr><th>작성자</th><td colspan="3">${esc(store.authorText(rep))}</td></tr>
  </table>
  <h2>1. 진행 순서</h2>
  <table><thead><tr><th style="width:70px">시간</th><th>내용</th><th style="width:120px">장소</th><th style="width:100px">담당</th></tr></thead><tbody>${orderRows}</tbody></table>
  <h2>2. 종목별 운영 계획</h2>
  <table><thead><tr><th style="width:90px">종목</th><th>운영 방식</th><th style="width:120px">장소</th><th style="width:120px">담당</th></tr></thead><tbody>${eventRows}</tbody></table>
  <h2>3. 안전 · 비상 대책</h2><p>${esc(rep.safety)}</p>
  <h2>4. 인력 배치</h2><p>${esc(rep.staff)}</p>
  <h2>5. 준비물</h2><p>${esc(rep.items)}</p>
  <div class="foot">작성 ${esc(store.authorText(rep))} · 서울미술고등학교 학생회 체육부 · ${U.dateLabel(new Date())}</div>
</body></html>`;
  }

  function reportCsv(rep) {
    const cell = (v) => {
      const s2 = v == null ? "" : String(v);
      return /[",\r\n]/.test(s2) ? '"' + s2.replace(/"/g, '""') + '"' : s2;
    };
    const lines = [cell(rep.title)];
    lines.push(["작성자", store.authorText(rep)].map(cell).join(","));
    lines.push(["구분", "시간/종목", "내용/운영 방식", "장소", "담당"].map(cell).join(","));
    (rep.order || []).forEach((o) => lines.push(["진행", o.time, o.title, o.place, o.owner].map(cell).join(",")));
    (rep.events || []).forEach((e) => lines.push(["종목", e.name, e.rule, e.place, e.staff].map(cell).join(",")));
    lines.push(["안전 · 비상 대책", rep.safety].map(cell).join(","));
    lines.push(["인력 배치", rep.staff].map(cell).join(","));
    lines.push(["준비물", rep.items].map(cell).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  S.reportHtml = reportHtml;
  S.reportCsv = reportCsv;
  S.downloadFile = downloadFile;


  /* ── 경기 수정 창 ─────────────────────────────────────── */
  S.views.sportsMatchModal = function (round, id) {
    const m = store.matches(round).find((x) => x.id === id);
    if (!m) return;
    const label = (ROUNDS.find((r) => r.id === round) || {}).label || round;
    UI.modal({
      title: `${label} 경기 수정`,
      desc: "팀 이름과 점수를 고르고 승자를 표시합니다.",
      body: h`
        <div class="field-row">
          <div class="field"><label class="label" for="smA">A 팀</label><input class="input" id="smA" value="${m.a || ""}"></div>
          <div class="field"><label class="label" for="smB">B 팀</label><input class="input" id="smB" value="${m.b || ""}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label class="label" for="smSA">A 점수</label><input class="input" id="smSA" inputmode="numeric" value="${m.sa == null ? "" : m.sa}"></div>
          <div class="field"><label class="label" for="smSB">B 점수</label><input class="input" id="smSB" inputmode="numeric" value="${m.sb == null ? "" : m.sb}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label class="label" for="smTime">시간</label><input class="input" id="smTime" value="${m.time || ""}" placeholder="예: 09:30"></div>
          <div class="field"><label class="label" for="smCourt">코트</label><input class="input" id="smCourt" value="${m.court || ""}" placeholder="예: A"></div>
        </div>
        <div class="field">
          <label class="label" for="smWin">승자</label>
          <select class="select" id="smWin">
            <option value="" ${m.win ? "" : "selected"}>미정</option>
            <option value="a" ${m.win === "a" ? "selected" : ""}>A 팀</option>
            <option value="b" ${m.win === "b" ? "selected" : ""}>B 팀</option>
          </select>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="sports-match-save" data-arg="${round}|${id}">저장</button>`,
    });
  };

  /* ── 진행 항목 창 ─────────────────────────────────────── */
  S.views.sportsTimelineModal = function (id) {
    const it = id ? (store.sports().timeline || []).find((x) => x.id === id) : null;
    UI.modal({
      title: it ? "진행 항목 수정" : "진행 항목 추가",
      desc: "시간·프로그램·장소·담당을 적습니다.",
      body: h`
        <div class="field-row">
          <div class="field"><label class="label" for="tlTime">시간</label><input class="input" id="tlTime" value="${it?.time || ""}" placeholder="예: 09:30"></div>
          <div class="field"><label class="label" for="tlOwner">담당</label><input class="input" id="tlOwner" value="${it?.owner || ""}" placeholder="예: 체육부"></div>
        </div>
        <div class="field"><label class="label" for="tlTitle">프로그램</label><input class="input" id="tlTitle" value="${it?.title || ""}" placeholder="예: 피구 8강"></div>
        <div class="field"><label class="label" for="tlPlace">장소</label><input class="input" id="tlPlace" value="${it?.place || ""}" placeholder="예: 운동장"></div>
        <div class="field"><label class="label" for="tlStatus">상태</label>
          <select class="select" id="tlStatus">
            <option value="planned" ${it?.status === "planned" || !it ? "selected" : ""}>예정</option>
            <option value="open" ${it?.status === "open" ? "selected" : ""}>진행 중</option>
            <option value="done" ${it?.status === "done" ? "selected" : ""}>완료</option>
          </select>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="sports-tl-save" data-arg="${id || ""}">${it ? "저장" : "추가"}</button>`,
    });
  };

  /* ── 행사 정보 창 ─────────────────────────────────────── */
  S.views.sportsInfoModal = function () {
    const sp = store.sports();
    UI.modal({
      title: "행사 정보",
      desc: "체육대회 이름·날짜·장소를 고칩니다.",
      body: h`
        <div class="field"><label class="label" for="spTitle">행사 이름</label><input class="input" id="spTitle" value="${sp.title}"></div>
        <div class="field"><label class="label" for="spDate">날짜</label><input class="input" id="spDate" type="date" value="${U.ymd(sp.date)}"></div>
        <div class="field"><label class="label" for="spPlace">장소</label><input class="input" id="spPlace" value="${sp.place}"></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button><button class="btn" data-action="sports-info-save">저장</button>`,
    });
  };
})();
