/* ============================================================
   SGMS v2 — 회장단 (전교회장 · 전교부회장)
   다른 부서와 같은 틀(도구 타일 허브)을 쓰되, 도구는 학생회 전체를
   보는 사람의 것(요약 · 일정 · 결재 · 회의록)으로 둔다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const others = () => store.state.departments.filter((d) => d.id !== "exec");

  /* 전 부서 제출물 — 종류별 아이콘과 상태 이름 */
  const KIND_ICON = { proposal: "doc", sports: "trophy", poster: "palette", order: "sheet" };
  const subFilter = () => S.ui.submissionFilter || (S.ui.submissionFilter = { dept: "all", kind: "all", status: "all" });

  function submissionRow(s) {
    const dept = store.dept(s.deptId);
    const owner = s.ownerId ? store.user(s.ownerId) : null;
    const notes = store.submissionNotes(s.kind, s.id);
    const last = notes[notes.length - 1];
    return h`
      <article class="sub-item" data-kind="${s.kind}">
        <span class="mini-dept-ic" style="width:32px;height:32px" data-dept="${s.deptId}">${icon(KIND_ICON[s.kind] || "doc")}</span>
        <div class="si-main">
          <div class="si-title">${s.title}</div>
          <div class="si-meta">
            <span class="badge badge-neutral">${s.kindLabel}</span>
            <span>${dept?.name || "부서 미지정"}</span>
            ${owner ? h`<span class="dot-sep">·</span><span>${owner.name}</span>` : ""}
            <span class="dot-sep">·</span><span>${s.at ? U.relative(s.at) + (s.submitted ? " 제출" : " 수정") : "기록 없음"}</span>
          </div>
          ${s.note ? h`<div class="si-note">${s.note}</div>` : ""}
          ${last ? h`<div class="si-lastnote">${icon("chat")}<span><b>${store.user(last.byId)?.name || "검토"}</b> ${last.text}</span></div>` : ""}
        </div>
        <div class="si-end">
          <span class="badge ${s.tone}">${s.statusLabel}</span>
          <div class="si-actions">
            <button class="btn btn-secondary btn-sm" data-action="submission-open" data-arg="${s.kind}|${s.id}">보기 · 의견</button>
            ${s.download === "poster" ? h`<button class="btn btn-secondary btn-sm" data-action="poster-download" data-arg="${s.id}">${icon("download")} 내려받기</button>` : ""}
            ${s.download === "sports" ? h`<button class="btn btn-secondary btn-sm" data-action="sports-report-html" data-arg="${s.id}">${icon("download")} 파일</button>` : ""}
            ${s.download === "order" ? h`<button class="btn btn-secondary btn-sm" data-action="order-csv" data-arg="${s.id}">${icon("download")} 엑셀 (.xlsx)</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  /* 회장단 · 결재함이 같이 쓰는 전 부서 제출물 판 */
  function submissionsPanel({ compact = false } = {}) {
    const all = store.submissions();
    const f = subFilter();
    const depts = store.state.departments;
    const shown = all.filter((s) =>
      (f.dept === "all" || s.deptId === f.dept) &&
      (f.kind === "all" || s.kind === f.kind) &&
      (f.status === "all" || s.phase === f.status)
    );
    const groups = (f.dept === "all" ? depts.map((d) => ({ dept: d, list: shown.filter((s) => s.deptId === d.id) })) : [{ dept: store.dept(f.dept), list: shown }])
      .filter((g) => g.dept);
    const kindCount = (id) => all.filter((s) => s.kind === id).length;
    const waiting = all.filter((s) => s.phase === "wait").length;
    return h`
      ${compact ? "" : h`
        <div class="sec-head">
          <div>
            <h2>전 부서 제출물</h2>
            <div class="sec-sub">8개 부서가 올린 기획안 · 보고서 · 포스터 · 예산안을 한곳에서 확인합니다.</div>
          </div>
          <span class="badge ${waiting ? "badge-info" : "badge-neutral"}">${waiting ? "검토 대기 " + waiting + "건" : "모두 확인"}</span>
        </div>`}

      <div class="sub-stat-row">
        ${store.submissionKinds().map((k) => h`
          <button class="sub-stat ${f.kind === k.id ? "is-active" : ""}" data-action="submission-kind" data-arg="${k.id}">
            <span class="ss-ic">${icon(KIND_ICON[k.id])}</span>
            <span class="ss-label">${k.label}</span>
            <b>${kindCount(k.id)}</b>
          </button>`)}
      </div>

      <div class="sub-filters mt-16">
        <div class="chip-row" role="group" aria-label="부서 선택">
          <button class="chip ${f.dept === "all" ? "is-active" : ""}" data-action="submission-dept" data-arg="all">
            전체<span class="count">${all.length}</span>
          </button>
          ${depts.map((d) => h`
            <button class="chip ${f.dept === d.id ? "is-active" : ""}" data-action="submission-dept" data-arg="${d.id}">
              ${d.name}<span class="count">${all.filter((s) => s.deptId === d.id).length}</span>
            </button>`)}
        </div>
        <div class="row gap-8 mt-8" style="flex-wrap:wrap">
          <select class="select" id="subKind" style="width:150px" aria-label="제출물 종류">
            <option value="all">종류 전체</option>
            ${store.submissionKinds().map((k) => h`<option value="${k.id}" ${f.kind === k.id ? "selected" : ""}>${k.label}</option>`)}
          </select>
          <select class="select" id="subStatus" style="width:150px" aria-label="제출 상태">
            <option value="all">상태 전체</option>
            <option value="wait" ${f.status === "wait" ? "selected" : ""}>검토 대기</option>
            <option value="approved" ${f.status === "approved" ? "selected" : ""}>승인</option>
            <option value="revision" ${f.status === "revision" ? "selected" : ""}>수정 요청 · 반려</option>
            <option value="draft" ${f.status === "draft" ? "selected" : ""}>작성 중</option>
          </select>
          <span class="badge badge-neutral">${shown.length}건</span>
          ${f.dept !== "all" || f.kind !== "all" || f.status !== "all" ? h`<button class="btn btn-ghost btn-sm" data-action="submission-reset">필터 초기화</button>` : ""}
        </div>
      </div>

      <div class="sub-groups mt-16">
        ${groups.map((g) => h`
          <section class="card sub-group">
            <div class="sub-group-head">
              <span class="mini-dept-ic" style="width:26px;height:26px" data-dept="${g.dept.id}">${icon(g.dept.icon)}</span>
              <b>${g.dept.name}</b>
              <span class="badge badge-neutral">${g.list.length}</span>
              ${g.list.length ? "" : h`<span class="faint" style="font-size:11.5px">아직 제출된 것이 없어요</span>`}
            </div>
            ${g.list.map(submissionRow)}
          </section>`)}
      </div>
      ${f.status === "wait" && shown.length ? h`
        <div class="callout mt-16">${icon("info")}<div>문예부 포스터는 회장단이 확인한 뒤에도 <b>선생님 최종 승인</b>을 거쳐 게시됩니다.</div></div>` : ""}`;
  }

  function upcomingEvents(limit) {
    const list = store.councilEventsSplit().upcoming;
    return limit ? list.slice(0, limit) : list;
  }

  function statCard(label, value, sub) {
    return h`
      <div class="bud-stat">
        <span class="l">${label}</span>
        <b>${value}</b>
        ${sub ? h`<span class="ex-stat-sub">${sub}</span>` : ""}
      </div>`;
  }

  /* ── 1) 회장단 요약 ─────────────────────────────────── */
  function overviewView() {
    const depts = others();
    const subs = store.submissions();
    const waiting = subs.filter((s) => s.phase === "wait");
    const pending = store.pendingUsers();
    const members = store.councilMembers().filter((u) => !u.transferred);
    const up = upcomingEvents(3);

    return h`
      <div class="sec-head">
        <div>
          <h2>회장단 요약</h2>
          <div class="sec-sub">부서 운영·가입 승인·결재·일정을 한 화면에서 확인합니다.</div>
        </div>
        <span class="badge badge-info">${store.usersInDept("exec").map((u) => u.position || u.name).join(" · ") || "회장단"}</span>
      </div>

      <div class="bud-stats">
        ${statCard("부서", `${depts.length}개`, "부서별 화면에서 관리")}
        ${statCard("학생회 인원", `${members.length}명`, "승인된 임원")}
        ${statCard("가입 승인 대기", `${pending.length}명`, pending.length ? "확인 필요" : "모두 처리")}
        ${statCard("검토 대기", `${waiting.length}건`, waiting.length ? "기획안 · 보고서 · 포스터" : "모두 확인")}
      </div>

      <div class="split-main mt-16">
        <section class="card">
          <div class="card-head">
            <h2 class="section-title">부서 현황</h2>
            <span class="faint" style="font-size:11.5px">부서를 누르면 그 부서 화면이 열립니다</span>
          </div>
          <div class="card-body" style="padding-top:6px">
            ${depts.map((d) => {
              const lead = store.leadOf(d.id);
              const mine = subs.filter((s) => s.deptId === d.id);
              const open = mine.filter((s) => s.phase === "wait").length;
              const leadName = lead ? lead.name : store.deptLeadName(d.id);
              const meta = [leadName ? `${leadName} ${store.leadTitle(d.id)}` : "부서장 미정", `${store.usersInDept(d.id).length}명`];
              if (mine.length) meta.push(open ? `검토 대기 ${open}` : `제출물 ${mine.length}`);
              else meta.push("제출물 없음");
              return h`
                <a class="list-row dept-link-row" href="#/dept/${d.id}" data-dept="${d.id}">
                  <span class="mini-dept-ic" style="width:30px;height:30px" data-dept="${d.id}">${icon(d.icon)}</span>
                  <div class="main">
                    <div class="title">${d.name}</div>
                    <div class="sub">${meta.join(" · ")}</div>
                  </div>
                  ${icon("chevronRight")}
                </a>`;
            })}
          </div>
        </section>

        <div class="stack-16">
          <section class="card">
            <div class="card-head">
              <h2 class="section-title">다가오는 일정</h2>
              <a class="sec-link" href="#/council/schedule">일정 전체 ${icon("arrowRight")}</a>
            </div>
            <div class="card-body" style="padding-top:4px">
              ${up.length ? up.map(eventRow) : h`<p class="faint" style="font-size:12px">예정된 학생회 일정이 없어요.</p>`}
            </div>
          </section>

          <section class="card card-pad">
            <div class="kicker">바로가기</div>
            <div class="ex-links mt-8">
              <a class="ex-link" href="#/dept/exec/submissions">${icon("layers")} 전 부서 제출물</a>
              <a class="ex-link" href="#/dept/exec/review">${icon("checkCircle")} 기획서 결재</a>
              <a class="ex-link" href="#/dept/exec/minutes">${icon("file")} 회의록</a>
              <a class="ex-link" href="#/messages/dept-exec">${icon("chat")} 회장단 채널</a>
              <a class="ex-link" href="#/admin/approvals">${icon("userPlus")} 가입 승인</a>
            </div>
          </section>

          <section class="card card-pad">
            <div class="row" style="justify-content:space-between">
              <div class="kicker">전 부서 제출물</div>
              <a class="sec-link" href="#/dept/exec/submissions">전체 보기 ${icon("arrowRight")}</a>
            </div>
            <div class="sub-mini mt-8">
              ${store.submissionKinds().map((k) => h`
                <a class="sub-mini-row" href="#/dept/exec/submissions">
                  <span class="sub-mini-ic">${icon(KIND_ICON[k.id])}</span>
                  <span>${k.label}</span>
                  <b>${subs.filter((s) => s.kind === k.id).length}</b>
                </a>`)}
            </div>
          </section>
        </div>
      </div>`;
  }

  function eventRow(e) {
    const d = new Date(String(e.date).slice(0, 10) + "T00:00:00");
    const meta = [U.dday(e.date), e.time, e.place, e.owner].filter((t) => String(t || "").trim());
    return h`
      <div class="ex-ev">
        <div class="ex-ev-date"><b>${d.getDate()}</b><span>${d.getMonth() + 1}월</span></div>
        <div class="grow" style="min-width:0">
          <div class="ex-ev-title">${e.title}</div>
          <div class="ex-ev-meta">${meta.join(" · ")}</div>
        </div>
      </div>`;
  }

  /* ── 2) 학생회 일정 ─────────────────────────────────── */
  function scheduleView() {
    const split = store.councilEventsSplit();
    return h`
      <div class="sec-head">
        <div>
          <h2>학생회 일정</h2>
          <div class="sec-sub">회의·행사 일정을 확인하고, 등록과 수정은 일정 화면에서 합니다.</div>
        </div>
        <a class="btn btn-secondary btn-sm" href="#/council/schedule">${icon("calendar")} 일정 화면</a>
      </div>
      <section class="card">
        <div class="card-head"><h2 class="section-title">다가오는 일정</h2><span class="badge badge-neutral">${split.upcoming.length}건</span></div>
        <div class="card-body" style="padding-top:4px">
          ${split.upcoming.length ? split.upcoming.map(eventRow) : h`<p class="faint" style="font-size:12px">예정된 일정이 없어요. 일정 화면에서 등록해 주세요.</p>`}
        </div>
      </section>
      ${split.past.length ? h`
        <section class="card mt-16">
          <div class="card-head"><h2 class="section-title">지난 일정</h2><span class="badge badge-neutral">${split.past.length}건</span></div>
          <div class="card-body" style="padding-top:4px">
            ${split.past.slice(0, 6).map(eventRow)}
          </div>
        </section>` : ""}`;
  }

  /* ── 3) 기획서 결재 ─────────────────────────────────── */
  function reviewView(editable) {
    const list = store.state.planning.proposals;
    const submitted = list.filter((p) => p.status === "submitted");
    const done = list.filter((p) => p.status === "approved" || p.status === "revision").slice(0, 5);
    const subs = store.submissions();
    const pendingOther = subs.filter((s) => s.phase === "wait" && s.kind !== "proposal");
    const rowOf = (p, withAction) => {
      const dept = store.dept(p.deptId);
      const owner = store.user(p.ownerId);
      const meta = [dept?.name, owner?.name, `${U.dateLabel(p.eventDate)} ${U.dday(p.eventDate)}`.trim(), p.place]
        .filter((t) => String(t || "").trim());
      return h`
        <div class="list-row">
          <span class="mini-dept-ic" style="width:30px;height:30px" data-dept="${p.deptId || "exec"}">${icon("doc")}</span>
          <div class="main">
            <div class="title">${p.title}</div>
            <div class="sub">${meta.join(" · ")}</div>
          </div>
          <div class="end">
            ${p.status === "approved"
              ? h`<span class="badge badge-ok">승인</span>`
              : p.status === "revision"
                ? h`<span class="badge badge-warn">수정 요청</span>`
                : h`<span class="badge badge-info">검토 대기</span>`}
            <a class="btn btn-secondary btn-sm" href="#/dept/planning/${p.id}">보기</a>
            ${withAction && editable && store.canDecideDocs() ? h`<button class="btn btn-sm" data-action="proposal-review" data-arg="${p.id}|approved">결재</button>` : ""}
          </div>
        </div>`;
    };
    /* 모든 부서의 기획안을 부서별로 묶어 보여 준다 — 기획부 것만 모이지 않게. */
    const grouped = (items) => store.state.departments
      .map((d) => ({ dept: d, items: items.filter((p) => (p.deptId || "planning") === d.id) }))
      .filter((g) => g.items.length);
    return h`
      <div class="sec-head">
        <div>
          <h2>기획서 결재</h2>
          <div class="sec-sub">모든 부서가 올린 기획서를 부서별로 확인하고, 선생님 결재로 넘기기 전에 정리합니다.</div>
        </div>
        <a class="btn btn-secondary btn-sm" href="#/dept/exec/submissions">${icon("layers")} 전 부서 제출물</a>
      </div>
      ${pendingOther.length ? h`
        <div class="callout mb-16">${icon("info")}<div>기획서 외에 <b>체육 보고서 · 포스터 · 예산안 ${pendingOther.length}건</b>이 검토를 기다리고 있어요. <a class="sec-link" href="#/dept/exec/submissions">전 부서 제출물에서 보기</a></div></div>` : ""}
      <section class="card">
        <div class="card-head"><h2 class="section-title">검토 대기</h2><span class="badge ${submitted.length ? "badge-info" : "badge-neutral"}">${submitted.length}건</span></div>
        <div class="card-body" style="padding-top:6px">
          ${submitted.length
            ? grouped(submitted).map((g) => h`
              <div class="sub-group">
                <div class="sub-group-head">
                  <span class="mini-dept-ic" style="width:26px;height:26px" data-dept="${g.dept.id}">${icon(g.dept.icon)}</span>
                  <b>${g.dept.name}</b><span class="badge badge-neutral">${g.items.length}</span>
                </div>
                ${g.items.map((p) => rowOf(p, true))}
              </div>`)
            : UI.empty("checkCircle", "검토할 기획서가 없어요", "부서에서 기획서를 제출하면 이곳에 표시됩니다.")}
        </div>
      </section>
      <section class="card mt-16">
        <div class="card-head"><h2 class="section-title">최근 처리</h2><span class="faint" style="font-size:11.5px">승인 · 수정 요청</span></div>
        <div class="card-body" style="padding-top:6px">
          ${done.length ? done.map((p) => rowOf(p, false)) : h`<p class="faint" style="font-size:12px">아직 처리한 기획서가 없어요.</p>`}
        </div>
      </section>`;
  }

  /* ── 4) 회의록 ──────────────────────────────────────── */
  function minutesView(editable) {
    const list = store.execMinutes().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return h`
      <div class="sec-head">
        <div><h2>회장단 회의록</h2><div class="sec-sub">회의에서 정한 결정과 다음 할 일을 남겨 부서에 공유합니다.</div></div>
        <button class="btn btn-sm" data-action="minute-new" data-arg="exec" ${editable ? "" : "disabled"}>${icon("plus")} 회의록 작성</button>
      </div>
      <div class="mn-list">
        ${list.length ? list.map((m) => h`
          <article class="card mn-card">
            <div class="mn-head">
              <div class="mn-date">
                <b>${new Date(m.date + "T00:00:00").getDate()}</b>
                <span>${new Date(m.date + "T00:00:00").getMonth() + 1}월</span>
              </div>
              <div class="mn-title">
                <div class="mn-agenda">${m.agenda || "안건 없음"}</div>
                <div class="mn-meta">${m.attendees ? "참석 " + m.attendees : "참석자 미기록"}${m.authorId ? " · 작성 " + (store.user(m.authorId)?.name || "") : ""}</div>
              </div>
              ${editable ? h`<div class="mn-actions">
                <button class="btn btn-secondary btn-sm" data-action="minute-edit" data-arg="exec|${m.id}">수정</button>
                <button class="btn btn-ghost btn-sm text-danger" data-action="minute-del" data-arg="exec|${m.id}">삭제</button>
              </div>` : ""}
            </div>
            <div class="mn-grid">
              <div><div class="kicker">결정 사항</div><p>${m.decisions || "—"}</p></div>
              <div><div class="kicker">다음 할 일</div><p>${m.nextSteps || "—"}</p></div>
            </div>
          </article>`) : h`<div class="card card-pad">${UI.empty("file", "아직 회의록이 없어요", "첫 회장단 회의록을 남겨 보세요.", editable ? `<button class="btn" data-action="minute-new" data-arg="exec">회의록 작성</button>` : "")}</div>`}
      </div>`;
  }

  S.deptViews.exec = {
    render(tab, dept, { editable }) {
      if (tab === "submissions") return submissionsPanel();
      if (tab === "schedule") return scheduleView();
      if (tab === "review") return reviewView(editable);
      if (tab === "minutes") return minutesView(editable);
      return overviewView();
    },
  };

  /* 결재함 · 관리자 콘솔에서도 같은 판을 쓴다. */
  S.views.execSubmissionsPanel = submissionsPanel;

  /* 제출물 하나 — 내용 · 검토 의견 · 다운로드 · 인쇄 */
  S.views.submissionModal = function (kind, id) {
    const s = store.submission(kind, id);
    if (!s) return UI.toast("제출물을 찾을 수 없어요", "warn");
    const dept = store.dept(s.deptId);
    const owner = s.ownerId ? store.user(s.ownerId) : null;
    const notes = store.submissionNotes(kind, id);
    const poster = kind === "poster" ? store.poster(id) : null;
    const canNote = store.canReviewSubmissions();
    const meta = [dept?.name, s.kindLabel, owner?.name, s.at ? U.relative(s.at) : ""].filter((t) => String(t || "").trim());
    return UI.modal({
      title: s.title,
      desc: meta.join(" · "),
      size: "modal-lg",
      body: h`
        <div class="row gap-8" style="flex-wrap:wrap;align-items:center">
          <span class="badge ${s.tone}">${s.statusLabel}</span>
          ${(s.meta || []).filter((t) => String(t || "").trim()).map((t) => h`<span class="badge badge-neutral">${t}</span>`)}
        </div>
        ${poster ? h`
          <div class="sub-poster mt-16">
            ${poster.image ? h`<img src="${poster.image}" alt="${poster.title} 포스터">` : S.posterArt(poster)}
          </div>` : ""}
        ${s.note ? h`<p class="muted mt-12" style="font-size:12.5px;line-height:1.65">${s.note}</p>` : ""}

        <div class="sec-head mt-16">
          <div><h2 style="font-size:13px">검토 의견</h2><div class="sec-sub">회장단이 남긴 의견은 그 부서 화면에도 함께 보입니다.</div></div>
          <span class="badge badge-neutral">${notes.length}</span>
        </div>
        <div class="stack-12">
          ${notes.length ? notes.map((n) => h`
            <div class="fb-mini">
              <div class="row gap-6" style="flex-wrap:wrap"><b>${store.user(n.byId)?.name || "선생님"}</b><span class="faint">${n.at ? U.relative(n.at) : ""}</span>${n.decision === "revision" || n.decision === "rejected" ? h`<span class="badge badge-warn">수정 요청</span>` : n.decision === "approved" ? h`<span class="badge badge-ok">승인</span>` : ""}</div>
              <p>${n.text}</p>
            </div>`) : h`<p class="faint" style="font-size:11.5px">아직 남긴 의견이 없습니다.</p>`}
        </div>
        ${canNote ? h`
          <div class="field mt-16">
            <label class="label" for="subNote">검토 의견 남기기</label>
            <textarea class="textarea" id="subNote" placeholder="예: 예산 항목을 품목별로 나눠서 다시 올려 주세요."></textarea>
          </div>` : ""}`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${s.download === "poster" ? h`<button class="btn btn-secondary" data-action="poster-download" data-arg="${id}">${icon("download")} 포스터 내려받기</button>` : ""}
        ${s.download === "sports" ? h`<button class="btn btn-secondary" data-action="sports-report-html" data-arg="${id}">${icon("download")} 파일 내려받기</button>` : ""}
        ${s.download === "order" ? h`<button class="btn btn-secondary" data-action="order-csv" data-arg="${id}">${icon("download")} 엑셀 (.xlsx)</button>` : ""}
        ${s.print ? h`<button class="btn btn-secondary" data-action="submission-print" data-arg="${kind}|${id}">${icon("file")} 인쇄 / PDF</button>` : ""}
        ${canNote ? h`<button class="btn" data-action="submission-note-save" data-arg="${kind}|${id}">의견 남기기</button>` : ""}`,
    });
  };
})();
