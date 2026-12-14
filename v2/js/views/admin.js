/* ============================================================
   SGMS v2 — 관리자 콘솔 (승인 · 구성원 · 학년도 · 명렬표)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function guard() {
    const me = store.me();
    if (!me || me.status !== "approved") return S.views.council();
    if (!store.canViewAll()) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "운영 관리" })}
        <div class="card card-pad">${UI.empty("lock", "관리자만 열 수 있어요", "전교회장·전교부회장·부서장(부장단)·선생님 계정으로 로그인해 주세요.")}</div>`;
    }
    return null;
  }

  /* 가입 신청 이름 ↔ 명렬표 이름 대조 결과 — 승인 권한자 화면에서만 그린다.
     명렬표(v2_roster)는 승인 권한이 있는 계정만 읽으므로 일반 학생에게는 나오지 않는다.
     승인 카드와 ‘인증 사진 크게 보기’ 창이 같은 판단을 쓰도록 여기 한 곳에 둔다. */
  function rosterCheckBlock(u) {
    if (!u || u.signupRole === "teacher") return "";
    const chk = store.rosterCheck(u);
    if (!chk || chk.state === "none") return "";
    if (chk.state === "match") {
      return h`<div class="roster-check is-ok">${icon("checkCircle")}<div><b>명렬표 일치</b><span>${chk.rosterName}</span></div></div>`;
    }
    if (chk.state === "mismatch") {
      return h`<div class="roster-check is-bad">${icon("alert")}<div>
        <b>명렬표 이름과 달라요</b>
        <span>신청: <b>${chk.signupName || "이름 없음"}</b> · 명렬표: <b>${chk.rosterName}</b></span>
      </div></div>`;
    }
    if (chk.state === "missing") {
      return h`<div class="roster-check is-warn">${icon("alert")}<div>
        <b>명렬표에 없는 학번</b>
        <span>${chk.studentId} 학번으로는 명렬표에서 이름을 찾지 못했어요. 학번을 확인하거나 명렬표를 먼저 올려 주세요.</span>
      </div></div>`;
    }
    return h`<div class="roster-check is-warn">${icon("info")}<div>
      <b>명렬표가 없어 대조할 수 없어요</b>
      <span>관리자 콘솔 → 학년도 · 명렬표에서 명렬표를 올리면 이름이 자동으로 대조됩니다.</span>
    </div></div>`;
  }
  S.views.rosterCheckBlock = rosterCheckBlock;

  function approvalCard(u) {
    const dept = store.dept(u.requestedDept);
    const v = u.verification;
    /* 교사 가입 신청 — 학생증 사진 대신 이메일로 확인하고, 승인은 회장단·선생님만.
       소속 부서는 학생회 부서가 아니라 학교 부서 이름(schoolDept)이다. */
    const isTeacher = u.signupRole === "teacher";
    /* 학년·반은 학번에서 바로 나온다(20328 → 2학년 3반) — 따로 저장해 둔 값을 쓰지 않는다. */
    const cls = isTeacher ? "" : U.studentClassLabel(u.studentId);
    const schoolDept = String(u.schoolDept || u.requestedDept || "").trim();
    const canTeacher = store.canApproveTeacher();
    return h`
      <article class="approval-card">
        ${(!isTeacher && v?.photo)
          ? h`<button class="verify-thumb" data-action="verify-view" data-arg="${u.id}" aria-label="인증 사진 크게 보기">
              <img src="${v.photo}" alt="${u.name} 재학생 인증 사진">
              <span class="zoom">${icon("search")}</span>
            </button>`
          : UI.avatar(u, "avatar-lg")}
        <div class="approval-main">
          <div class="approval-name">${u.name}
            ${store.isReapplied(u) ? h`<span class="badge badge-danger">재신청</span>` : ""}
            ${isTeacher
              ? h`<span class="badge badge-info">교사 신청</span>`
              : h`<span class="faint" style="font-weight:400;font-size:11px">${[u.studentId, cls].filter(Boolean).join(" · ")}</span>${v?.type ? h`<span class="badge badge-neutral">${v.type === "idcard" ? "학생증" : "리로스쿨"}</span>` : ""}`}
          </div>
          <div class="approval-meta">
            <span>${u.email}</span><span class="dot-sep">·</span>
            <span>${isTeacher
              ? h`교사 · ${schoolDept || "소속 부서 미입력"}`
              : h`${u.signupRole === "council" ? h`학생회 <b>${dept?.name || "미지정"}</b>` : "일반 학생"}`}</span><span class="dot-sep">·</span>
            <span>${U.relative(u.appliedAt)} 신청</span>
          </div>
          ${store.isReapplied(u) ? h`<div class="approval-note">이전에 거부된 신청을 고쳐 다시 냈어요${u.rejectReason ? ` · 거부 사유: ${u.rejectReason}` : ""}</div>` : ""}
          ${u.note ? h`<div class="approval-note">“${u.note}”</div>` : ""}
          ${rosterCheckBlock(u)}
          <div class="verify-line">${isTeacher
            ? h`${icon("user")} 이메일·이름을 확인하면 승인됩니다. 소속 — <b>${schoolDept || "미입력"}</b>`
            : h`${icon("image")} 인증 사진 확인 후 승인하면 <b>즉시 삭제</b>됩니다${v?.size ? " · " + U.bytesLabel(v.size) : ""}`}</div>
        </div>
        <div class="approval-actions">
          ${isTeacher
            ? (canTeacher
              ? h`<button class="btn btn-sm" data-action="verify-approve" data-arg="${u.id}">선생님 승인</button>`
              : h`<span class="badge badge-warn">회장단 · 선생님 확인 대기</span>`)
            : h`<button class="btn btn-sm" data-action="verify-approve" data-arg="${u.id}">재학생 승인</button>`}
          ${u.signupRole === "council" ? h`<button class="btn btn-secondary btn-sm" data-action="approve-open" data-arg="${u.id}">부서 임명</button>` : ""}
          <button class="btn btn-ghost btn-sm" data-action="reject-open" data-arg="${u.id}">거부</button>
        </div>
      </article>`;
  }

  S.views.admin = function (tab) {
    const blocked = guard();
    if (blocked) return blocked;
    const me = store.me();
    const st = store.state;
    const pending = store.pendingUsers();
    /* 거부 뒤 다시 신청한 계정도 다시 검토 큐에 올린다(본인은 status 를 바꿀 수 없어 rejected 그대로). */
    const reaffirmed = store.reapplyQueue().filter((u) => !pending.some((p) => p.id === u.id));
    const reviewQueue = [...reaffirmed, ...pending];
    const members = store.directory();
    /* 결재 대기 서류 — 결재함의 「검토 대기」와 같은 수. */
    const docWait = S.reviewWaitCount ? S.reviewWaitCount() : 0;
    const tabs = [
      { id: "approvals", label: "가입 승인", count: reviewQueue.length, show: store.canApprove() },
      { id: "review", label: "결재함", count: docWait, show: store.canViewAll() },
      { id: "members", label: "구성원 관리", count: members.length, show: true },
      { id: "years", label: "학년도 · 명렬표", count: null, show: store.canApprove() },
      { id: "submissions", label: "전 부서 제출물", count: store.isExecOfficer() ? store.submissions().length : null, show: store.isExecOfficer() },
    ].filter((t) => t.show);
    const asked = String(tab || "").trim();
    const allowed = !asked || tabs.some((t) => t.id === asked);
    /* #/admin — 「운영 관리」로 들어오면 가장 먼저 볼 것(처리할 일)부터 연다.
       승인 대기 → 결재함 → 구성원 순서로, 그 계정에 열리는 첫 탭을 고른다. */
    const fallback = tabs[0].id;
    const active = allowed ? (asked || fallback) : "";
    /* 주소로 들어온 탭이 이 계정에 열리지 않는 탭이면 다른 탭 내용을 대신 보여 주지 않는다. */
    if (!allowed) {
      const reason = {
        approvals: "가입 승인은 부장단과 선생님만 처리할 수 있어요.",
        review: "결재함은 학생회 임원과 선생님만 볼 수 있어요.",
        years: "학년도 전환과 명렬표 관리는 부장단과 선생님만 할 수 있어요.",
        submissions: "전 부서 제출물은 회장단만 볼 수 있어요.",
        members: "구성원 관리는 학생회 전체를 볼 수 있는 계정만 열 수 있어요.",
      }[asked] || "이 계정에는 열리지 않는 화면이에요.";
      return h`
        ${UI.pageHead({ eyebrow: "학생회 워크스페이스", title: "운영 관리", sub: "이 화면은 볼 수 있는 권한이 없어요." })}
        <div class="card card-pad">${UI.empty("lock", "열 수 없는 화면이에요", reason,
          `<a class="btn btn-secondary" href="#/council">학생회 홈으로</a>`)}</div>`;
    }

    return h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스",
        title: "운영 관리",
        sub: "가입 승인 · 결재함 · 구성원 · 학년도를 이 한 곳에서 처리합니다.",
        actions: h`${store.canApprove() && reviewQueue.length ? h`<span class="badge badge-warn">가입 승인 ${reviewQueue.length}명</span>` : ""}${docWait ? h`<span class="badge badge-info">결재 대기 ${docWait}건</span>` : ""}${store.canReviewPoster() && store.pendingPosters().length ? h`<span class="badge badge-info">선생님 승인 · 포스터 ${store.pendingPosters().length}건</span>` : ""}`,
      })}
      <div class="tabs tabs-wrap mb-20">
        ${tabs.map((t) => h`
          <a class="tab ${active === t.id ? "is-active" : ""}" href="#/admin/${t.id}">
            ${t.label}${t.count != null ? h`<span class="tab-count">${t.count}</span>` : ""}
          </a>`)}
      </div>

      ${active === "approvals" ? renderApprovals(reviewQueue) : ""}
      ${active === "review" ? h`
        ${S.reviewPanel ? S.reviewPanel("inbox") : ""}
        <div class="tool-hub-foot"><a class="sec-link" href="#/teacher">처리 완료 · 임시 저장까지 보기 ${icon("arrowRight")}</a></div>` : ""}
      ${active === "members" ? renderMembers(members) : ""}
      ${active === "years" ? renderYears() : ""}
      ${active === "submissions" && store.isExecOfficer() ? S.views.execSubmissionsPanel({ compact: true }) : ""}
    `;
  };

  /* 포스터 승인 카드 — 승인·반려는 선생님만. 회장단·관리자가 보면 상태 안내만 보여 준다. */
  function posterApprovalCard(p) {
    const canReview = store.canReviewPoster();
    return h`
      <article class="pa-card">
        <div class="pa-thumb">
          ${p.image
            ? h`<img src="${p.image}" alt="${p.title || "포스터"}">`
            : (S.posterArt ? h`<span class="pa-art">${S.posterArt(p)}</span>` : h`<span class="pa-noimg">${icon("palette")}</span>`)}
        </div>
        <div class="pa-main">
          <div class="pa-title">${p.title || "이름 없는 포스터"}</div>
          <div class="pa-meta">${p.event || "행사 미지정"} · ${store.authorLine(p)} · ${U.relative(p.requestedAt || p.createdAt || p.date)} 요청</div>
          ${p.note ? h`<p class="pa-note">${p.note}</p>` : ""}
          ${canReview ? "" : h`<p class="pa-note pa-lock">선생님 승인 대기 중이에요. 승인·반려는 선생님만 할 수 있습니다.</p>`}
        </div>
        <div class="pa-actions">
          <button class="btn btn-secondary btn-sm" data-action="poster-download" data-arg="${p.id}">${icon("download")} 내려받기</button>
          <button class="btn btn-secondary btn-sm" data-action="poster-view" data-arg="${p.id}">${icon("search")} 크게 보기</button>
          ${canReview ? h`
            <button class="btn btn-sm" data-action="poster-review" data-arg="${p.id}|ok">${icon("check")} 승인</button>
            <button class="btn btn-secondary btn-sm" data-action="poster-review" data-arg="${p.id}|no">반려</button>` : h`<span class="badge badge-info">선생님 승인 대기</span>`}
        </div>
      </article>`;
  }

  S.posterApprovalCard = posterApprovalCard;

  /* 이번 주(최근 7일) 승인·거부 처리와 평균 처리 시간 — 실제 계정 기록만 센다. */
  function approvalStats() {
    const since = Date.now() - 7 * 86400000;
    const inWeek = (iso) => {
      const t = new Date(iso || 0).getTime();
      return t && t >= since;
    };
    const users = store.state.users || [];
    const approved = users.filter((u) => u.status === "approved" && inWeek(u.approvedAt));
    const rejected = users.filter((u) => u.status === "rejected" && inWeek(u.rejectedAt));
    const spans = [...approved, ...rejected]
      .map((u) => {
        const end = new Date(u.approvedAt || u.rejectedAt || 0).getTime();
        const start = new Date(u.createdAt || 0).getTime();
        return end && start && end > start ? end - start : null;
      })
      .filter((v) => v != null);
    const avgMs = spans.length ? spans.reduce((a, b) => a + b, 0) / spans.length : null;
    const hours = avgMs == null ? null : avgMs / 3600000;
    return {
      approved: approved.length,
      rejected: rejected.length,
      avgLabel: hours == null ? "—" : hours < 1 ? Math.max(1, Math.round(hours * 60)) + "분" : hours < 48 ? Math.round(hours) + "시간" : Math.round(hours / 24) + "일",
    };
  }

  function renderApprovals(pending) {
    const reviewStats = approvalStats();
    return h`

      <div class="split-main mt-16">
        <section class="card">
          <div class="card-head">
            <div><h2 class="section-title">가입 승인 대기</h2><div class="section-desc">승인하면 부서와 직책을 함께 배정합니다.</div></div>
            <span class="badge badge-warn">${pending.length}건</span>
          </div>
          <div class="card-body" style="padding-top:10px">
            ${pending.length ? h`<div class="stack-16">${pending.map(approvalCard)}</div>` : UI.empty("checkCircle", "대기 중인 신청이 없어요", "새 신청이 오면 이곳에 표시됩니다.")}
          </div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">승인 절차</div>
            <div class="timeline mt-8">
              <div class="timeline-item"><b style="font-size:12px">1. 가입 신청</b><div class="faint" style="font-size:11.5px">재학생 학번·학생증 / 교사 이메일</div></div>
              <div class="timeline-item"><b style="font-size:12px">2. 확인과 승인</b><div class="faint" style="font-size:11.5px">부서와 직책을 정해 승인해요</div></div>
              <div class="timeline-item ok"><b style="font-size:12px">3. 워크스페이스 사용</b><div class="faint" style="font-size:11.5px">부서 화면 자동 오픈</div></div>
            </div>
          </section>
          <div class="callout">${icon("lock")}<div>가입 승인은 부장단과 선생님이 처리해요. 선생님 가입은 회장단과 기존 선생님이 승인해요.</div></div>
          <section class="card card-pad">
            <div class="kicker">이번 주 처리</div>
            <div class="stack-16 mt-8">
              ${UI.kv("승인", reviewStats.approved ? reviewStats.approved + "명" : "—")}
              ${UI.kv("거부", reviewStats.rejected ? reviewStats.rejected + "명" : "—")}
              ${UI.kv("평균 처리 시간", reviewStats.avgLabel)}
            </div>
          </section>
        </div>
      </div>

      ${store.canReviewPoster() ? h`
        <div class="sec-head mt-24 tech-only">
          <div><h2>선생님 승인 — 포스터</h2><div class="sec-sub">문예부가 올린 포스터는 선생님만 승인·반려할 수 있어요. 가입·부서 승인과 따로 처리됩니다.</div></div>
          <span class="badge ${store.pendingPosters().length ? "badge-info" : "badge-neutral"}">${store.pendingPosters().length}건</span>
        </div>
        <section class="card teacher-approve">
          <div class="card-body" style="padding-top:8px">
            ${store.pendingPosters().length
              ? h`<div class="stack-12">${store.pendingPosters().map(posterApprovalCard)}</div>`
              : UI.empty("palette", "선생님 승인을 기다리는 포스터가 없어요", "문예부가 승인을 요청하면 이곳에 표시됩니다.")}
          </div>
        </section>` : ""}
    `;
  }

  function renderMembers(members) {
    const f = S.ui.memberFilter || (S.ui.memberFilter = { q: "", dept: "all", role: "all" });
    /* 예전 값(부장단·학생회 부원·전교회장·전교부회장)이 남아 있으면 '전체 권한'으로 되돌린다. */
    if (!["all", "council", "student", "deputy", "head", "teacher", "admin"].includes(f.role)) f.role = "all";
    const kindOf = (u) => store.roleKind(u);
    const counts = {
      all: members.length,
      council: members.filter((u) => kindOf(u) === "council").length,
      student: members.filter((u) => kindOf(u) === "student").length,
      teacher: members.filter((u) => kindOf(u) === "teacher").length,
    };
    const list = members.filter((u) => {
      /* 소속 필터 — 일반 학생 / 선생님 / 학생회 부서 */
      if (f.dept === "student" && kindOf(u) !== "student") return false;
      else if (f.dept === "teacher" && kindOf(u) !== "teacher") return false;
      else if (f.dept !== "all" && f.dept !== "student" && f.dept !== "teacher" && u.deptId !== f.dept) return false;
      /* 권한 필터 — 표의 배지와 같은 기준(store.roleLevel)으로 거른다.
         일반 학생 · 차장 · 부장 · 선생님 · 최고 관리자 (+ 신분 칩 '학생회') */
      if (f.role === "council") {
        if (kindOf(u) !== "council") return false;
      } else if (f.role !== "all" && store.roleLevel(u) !== f.role) return false;
      if (f.q && !(u.name + u.email + (u.studentId || "")).toLowerCase().includes(f.q.toLowerCase())) return false;
      return true;
    });
    /* 학번 오름차순(1학년 → 3학년, 번호순). 학번이 없는 교사·계정은 뒤로. */
    const idKey = (u) => String(u.studentId || "").replace(/\D/g, "");
    list.sort((a, b) => {
      const x = idKey(a), y = idKey(b);
      if (!x && !y) return String(a.name).localeCompare(String(b.name), "ko");
      if (!x) return 1;
      if (!y) return -1;
      return x.localeCompare(y, "en", { numeric: true });
    });
    const deptLabel = (u) => {
      const kind = kindOf(u);
      if (kind === "teacher") return h`<span class="badge badge-neutral">선생님</span>`;
      if (kind === "student") return h`<span class="badge badge-neutral">일반 학생</span>`;
      const d = store.dept(u.deptId);
      return d ? h`<span class="badge badge-dept" data-dept="${d.id}"><span class="dot"></span>${d.name}</span>` : h`<span class="badge badge-info">회장단</span>`;
    };
    return h`
      <div class="row gap-8 mb-16" style="flex-wrap:wrap">
        <div class="input-wrap" style="flex:1;min-width:200px">
          <span class="input-icon">${icon("search")}</span>
          <input class="input" id="memberSearch" placeholder="이름 · 학번 · 이메일 검색" value="${f.q}" data-filter="member">
        </div>
        <select class="select" id="memberDept" style="width:170px" data-filter-select="memberDept">
          <option value="all">전체 소속</option>
          <option value="council" disabled>— 학생회 —</option>
          ${store.state.departments.map((d) => h`<option value="${d.id}" ${f.dept === d.id ? "selected" : ""}>${d.name}</option>`)}
          <option value="student" ${f.dept === "student" ? "selected" : ""}>일반 학생</option>
          <option value="teacher" ${f.dept === "teacher" ? "selected" : ""}>선생님</option>
        </select>
        <select class="select" id="memberRole" style="width:150px" data-filter-select="memberRole">
          <option value="all">전체 권한</option>
          ${f.role === "council" ? h`<option value="council" selected>학생회</option>` : ""}
          <option value="student" ${f.role === "student" ? "selected" : ""}>${store.roleLabel("student")}</option>
          <option value="deputy" ${f.role === "deputy" ? "selected" : ""}>${store.roleLabel("deputy")}</option>
          <option value="head" ${f.role === "head" ? "selected" : ""}>${store.roleLabel("head")}</option>
          <option value="teacher" ${f.role === "teacher" ? "selected" : ""}>${store.roleLabel("teacher")}</option>
          <option value="admin" ${f.role === "admin" ? "selected" : ""}>${store.roleLabel("admin")}</option>
        </select>
        <span class="badge badge-neutral">${list.length}명</span>
      </div>

      <div class="chip-row member-kinds">
        <button class="chip chip-sm ${f.dept === "all" && f.role === "all" ? "is-active" : ""}" data-action="member-kind" data-arg="all">전체 <span class="count">${counts.all}</span></button>
        <button class="chip chip-sm ${f.role === "council" ? "is-active" : ""}" data-action="member-kind" data-arg="council">학생회 <span class="count">${counts.council}</span></button>
        <button class="chip chip-sm ${f.role === "student" || f.dept === "student" ? "is-active" : ""}" data-action="member-kind" data-arg="student">일반 학생 <span class="count">${counts.student}</span></button>
        <button class="chip chip-sm ${f.role === "teacher" || f.dept === "teacher" ? "is-active" : ""}" data-action="member-kind" data-arg="teacher">선생님 <span class="count">${counts.teacher}</span></button>
      </div>

      <div class="card table-wrap mt-12">
        <table class="table">
          <thead><tr><th>구성원</th><th>소속</th><th>직책</th><th>권한</th><th>최근 활동</th><th></th></tr></thead>
          <tbody>
            ${list.length ? list.map((u) => {
              const d = store.dept(u.deptId);
              const kind = kindOf(u);
              return h`
                <tr>
                  <td>
                    <div class="member-cell">
                      ${UI.avatar(u, "avatar-sm")}
                      <div><div class="n">${u.name}${u.id === store.me().id ? U.raw(' <span class="badge badge-info">나</span>') : ""}${u.transferred ? U.raw(' <span class="badge badge-neutral">전출</span>') : ""}</div><div class="e">${u.studentId || (u.role === "teacher" ? "교사" : "학번 비공개")}${u.email ? " · " + u.email : ""}</div></div>
                    </div>
                  </td>
                  <td>${deptLabel(u)}</td>
                  <td>${kind === "student" ? h`<span class="faint">—</span>` : (u.position || "—")}</td>
                  <td>${UI.badge(kind === "student" ? "neutral" : "approved", store.leaderLabel(u))}</td>
                  <td class="faint" style="font-size:11.5px">${U.relative(u.lastActive)}</td>
                  <td class="num"><button class="btn-icon" data-action="member-edit" data-arg="${u.id}" aria-label="${u.name} 정보 수정">${icon("more")}</button></td>
                </tr>`;
            }) : h`<tr><td colspan="6" style="padding:22px;text-align:center" class="faint">조건에 맞는 구성원이 없어요.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="callout mt-16">${icon("users")}<div>${store.roleLabel("student")}은 학생 앱만 쓰고, 학생회 부서를 배정하면 워크스페이스·선도·승인 기능이 함께 열립니다. 학년도가 바뀌면 새 명렬표를 올리고 부서를 일괄 교체할 수 있어요.</div></div>
    `;
  }

  function renderYears() {
    const st = store.state;
    const size = Object.keys(st.roster).length;
    return h`
      <section class="card card-pad">
        <div class="sec-head">
          <div><h2>지금 학년도</h2><div class="sec-sub">학년도 전환과 지난 기록 보기는 아카이브에서 합니다.</div></div>
          <span class="badge badge-ok">운영 중</span>
        </div>
        <div class="year-current-row">
          <div class="yc-y">${st.meta.currentYear}</div>
          <div class="yc-meta">
            <div>현재 학년도 · 운영 중</div>
            <div class="faint">부서 ${st.departments.length}개 · 명렬표 ${size}명</div>
          </div>
          <a class="btn btn-secondary btn-sm" href="#/archive">${icon("archive")} 지난 학년도 기록 보기</a>
        </div>
      </section>

      <div class="split-main mt-16">
        <section class="card card-pad">
          <div class="sec-head">
            <div><h2>새 학년도 준비</h2><div class="sec-sub">진급 전에 다음 학년도 데이터를 미리 준비합니다.</div></div>
            <span class="badge badge-info">미리보기</span>
          </div>
          <div class="grid grid-2 mt-12">
            <div class="box-soft">
              <div class="kicker" style="color:var(--ok)">이어지는 것</div>
              <ul class="rule-list mt-8">
                <li>부서 구조와 권한 템플릿</li>
                <li>기획서 · 예산 · 체육제 기록</li>
                <li>아카이브 파일 (읽기 전용)</li>
                <li>학생회 공용 계정</li>
              </ul>
            </div>
            <div class="box-soft">
              <div class="kicker" style="color:var(--warn)">새로 시작하는 것</div>
              <ul class="rule-list mt-8">
                <li>명렬표 (새 학년도)</li>
                <li>부서원 · 직책</li>
                <li>급식 · 아침 선도 기록</li>
                <li>예산 집행 내역</li>
              </ul>
            </div>
          </div>
          <div class="row gap-8 mt-16">
            <button class="btn" data-action="new-year-prepare">${icon("refresh")} 새 학년도 준비하기</button>
            <button class="btn btn-secondary" data-action="archive-open">${icon("archive")} 지난 기록 보기</button>
          </div>
          <div class="callout callout-warn mt-16">${icon("alert")}<div>학년도 전환은 <b>되돌릴 수 없는 작업</b>입니다. 지난 학년도 기록은 아카이브에 보관됩니다.</div></div>
        </section>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">명렬표</div>
            <div class="row" style="justify-content:space-between;margin-top:8px">
              <div><div class="num-lg">${size}<span style="font-size:13px;color:var(--gray-40)">명</span></div><div class="faint" style="font-size:11px">명렬표에 등록된 학생</div></div>
              <span class="badge badge-ok">최신</span>
            </div>
            <a class="btn btn-secondary btn-sm btn-block mt-12" href="#/admin/roster">${icon("upload")} 명렬표 관리</a>
          </section>
          <div class="callout">${icon("info")}<div>명렬표는 앱 안에만 저장하고, 임원·선생님만 조회할 수 있어요.</div></div>
        </div>
      </div>
    `;
  }

  /* ── 명렬표 관리 (별도 탭) ─────────────────────────── */

  /* 저장된 명렬표 관리 상태 — 검색어 · 학년 필터 · 더 보기 수 · 편집/삭제 중인 행.
     화면은 상태가 바뀔 때마다 다시 그려지므로(검색 입력·Firestore 동기화) 이런 값은
     S.ui 에 둔다. 입력 중인 값도 여기에 적어 두어 다시 그려도 사라지지 않는다. */
  const RM_PAGE = 40;
  const RM_MORE = 120;

  function mgrState() {
    const m = (S.ui.rosterMgr = S.ui.rosterMgr || {});
    if (typeof m.q !== "string") m.q = "";
    if (!m.grade) m.grade = "all";
    if (!m.limit) m.limit = RM_PAGE;
    if (m.edit === undefined) m.edit = null;
    if (m.confirm === undefined) m.confirm = null;
    if (typeof m.addId !== "string") m.addId = "";
    if (typeof m.addName !== "string") m.addName = "";
    if (m.flash === undefined) m.flash = null;
    if (m.reveal === undefined) m.reveal = null;
    if (typeof m.scroll !== "number") m.scroll = 0;
    return m;
  }

  /* 학년은 학번에서 나온다 (20328 → 2학년). 학번 규칙에 맞지 않는 값은 ‘기타’. */
  function gradeOf(id) {
    const p = U.parseStudentId(id);
    return p ? String(p.grade) : "etc";
  }

  /* app.js의 버튼 동작(수정·추가·삭제)이 같은 상태와 규칙을 쓰도록 내보낸다. */
  S.rosterManage = { state: mgrState, gradeOf, page: RM_PAGE, more: RM_MORE };

  function rosterRow(rec, m) {
    const editing = !!m.edit && m.edit.original === rec.id;
    const asking = m.confirm === rec.id;
    const flash = m.flash === rec.id;
    /* 학년·반은 학번에서 바로 나온다 — 저장된 별도 값을 쓰지 않는다. */
    const parsed = U.parseStudentId(rec.id);
    if (editing) {
      return h`
        <div class="rm-row is-editing ${flash ? "is-flash" : ""}" data-row="${rec.id}" role="row">
          <div class="rm-edit">
            <input class="input rm-in-id" id="rosterEditId" value="${m.edit.id}" inputmode="numeric" maxlength="5" autocomplete="off" aria-label="학번">
            <input class="input rm-in-name" id="rosterEditName" value="${m.edit.name}" maxlength="20" autocomplete="off" aria-label="이름">
            <div class="rm-edit-btns">
              <button class="btn btn-sm" data-action="roster-edit-save" data-arg="${rec.id}">${icon("check")} 저장</button>
              <button class="btn btn-ghost btn-sm" data-action="roster-edit-cancel">취소</button>
            </div>
          </div>
        </div>`;
    }
    return h`
      <div class="rm-row ${asking ? "is-confirm" : ""} ${flash ? "is-flash" : ""}" data-row="${rec.id}" role="row">
        <span class="rm-id">${rec.id}${parsed
          ? h`<em class="rm-cls" title="${parsed.full}" aria-label="${parsed.full}">${parsed.grade}-${parsed.cls}</em>`
          : h`<em class="rm-cls is-bad" title="학번 규칙에 맞지 않음" aria-label="학번 규칙에 맞지 않음">확인</em>`}</span>
        <span class="rm-name">${rec.name || h`<span class="faint">이름 없음</span>`}</span>
        <span class="rm-actions">
          ${asking
            ? h`<span class="rm-ask">지울까요?</span>
                <button class="btn btn-danger btn-sm" data-action="roster-delete-confirm" data-arg="${rec.id}">삭제</button>
                <button class="btn btn-ghost btn-sm" data-action="roster-delete-cancel">취소</button>`
            : h`<button class="btn btn-ghost btn-sm" data-action="roster-edit" data-arg="${rec.id}" aria-label="${rec.id} ${rec.name} 수정">${icon("edit")} 수정</button>
                <button class="btn btn-ghost btn-sm rm-del" data-action="roster-delete" data-arg="${rec.id}" aria-label="${rec.id} ${rec.name} 삭제">${icon("trash")} 삭제</button>`}
        </span>
      </div>`;
  }

  /* 저장된 명렬표 — 검색·학년 필터·인라인 수정·삭제·1명 추가.
     400명이 넘어도 화면이 무거워지지 않도록 처음 40명만 그리고
     ‘더 보기’로 120명씩 이어 붙인다(목록 안에서만 스크롤). */
  function rosterManageCard(size) {
    const st = store.state;
    const m = mgrState();
    const ids = Object.keys(st.roster || {});
    const byGrade = { all: ids.length };
    ids.forEach((id) => {
      const g = gradeOf(id);
      byGrade[g] = (byGrade[g] || 0) + 1;
    });
    const q = m.q.trim().toLowerCase();
    let rows = ids.map((id) => ({ id, name: String(st.roster[id] == null ? "" : st.roster[id]) }));
    if (m.grade !== "all") rows = rows.filter((r) => gradeOf(r.id) === m.grade);
    if (q) rows = rows.filter((r) => r.id.toLowerCase().indexOf(q) >= 0 || r.name.toLowerCase().indexOf(q) >= 0);
    rows.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
    const shown = rows.slice(0, m.limit);
    const chips = [["all", "전체", byGrade.all], ["1", "1학년", byGrade["1"] || 0], ["2", "2학년", byGrade["2"] || 0], ["3", "3학년", byGrade["3"] || 0]];
    if (byGrade.etc) chips.push(["etc", "기타", byGrade.etc]);

    /* 다시 그린 뒤 목록 스크롤 위치를 되살리고, 방금 고친 행은 그 자리로 데려간다. */
    const revealId = m.reveal;
    m.reveal = null;
    S.app.after(() => {
      const box = U.qs(".rm-list");
      if (!box) return;
      if (revealId) {
        const row = box.querySelector(`.rm-row[data-row="${revealId}"]`);
        if (row) {
          const offset = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
          box.scrollTop = Math.max(0, box.scrollTop + offset - Math.max(0, (box.clientHeight - row.offsetHeight) / 2));
        }
      } else if (m.scroll) {
        box.scrollTop = m.scroll;
      }
    });

    return h`
      <section class="card card-roster-mgr mt-16" id="rosterManage">
        <div class="card-head">
          <div>
            <h2 class="section-title">저장된 명렬표</h2>
            <div class="section-desc">지금 저장된 ${size}명입니다. 이름·학번을 바로 고치거나 지우고, 빠진 학생을 넣을 수 있어요. 바꾸면 바로 저장됩니다.</div>
          </div>
          <span class="badge ${size ? "badge-ok" : "badge-warn"}">${size}명</span>
        </div>
        <div class="card-body">
          <div class="rm-add">
            <div class="rm-add-row">
              <input class="input rm-add-id" id="rosterAddId" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="학번" value="${m.addId}" aria-label="추가할 학생 학번 5자리">
              <input class="input rm-add-name" id="rosterAddName" maxlength="20" autocomplete="off" placeholder="이름" value="${m.addName}" aria-label="추가할 학생 이름">
              <button class="btn btn-sm rm-add-btn" data-action="roster-add">${icon("plus")} 추가</button>
            </div>
            <div class="helper mt-8" id="rosterAddHint">전학생·빠진 학생을 엑셀 없이 한 명씩 넣습니다. <b>학번 5자리</b>와 이름을 적고 <b>추가</b>를 누르세요.</div>
          </div>

          <div class="rm-tools">
            <div class="input-wrap rm-search">
              <span class="input-icon">${icon("search")}</span>
              <input class="input" id="rosterSearch" autocomplete="off" placeholder="이름 · 학번 검색" value="${m.q}" data-filter="roster-manage" aria-label="명렬표에서 이름 또는 학번 검색">
            </div>
            <div class="chip-row">
              ${chips.map(([key, label, count]) => h`
                <button class="chip chip-sm ${m.grade === key ? "is-active" : ""}" data-action="roster-grade" data-arg="${key}" aria-pressed="${m.grade === key ? "true" : "false"}">
                  ${label}<span class="count">${count}</span>
                </button>`)}
            </div>
            <button class="btn btn-secondary btn-sm rm-load" data-action="roster-load-current">${icon("edit")} 현재 명렬표 불러와 일괄 수정</button>
          </div>

          ${size === 0
            ? h`<div class="mt-12">${UI.empty("users", "아직 명렬표가 없어요", "아래 ‘명렬표 올리기’에서 엑셀을 올리거나, 위에서 한 명씩 추가해 주세요.")}</div>`
            : rows.length === 0
              ? h`<div class="rm-none">
                  <span>${q ? `“${m.q.trim()}”에 맞는 학생이 없어요` : "이 학년에는 학생이 없어요"}</span>
                  <button class="btn btn-secondary btn-sm" data-action="roster-search-clear">검색·필터 지우기</button>
                </div>`
              : h`
                <div class="rm-list" role="table" aria-label="저장된 명렬표">
                  <div class="rm-head" role="row">
                    <span role="columnheader">학번</span><span role="columnheader">이름</span><span class="rm-head-act" role="columnheader">관리</span>
                  </div>
                  ${shown.map((rec) => rosterRow(rec, m))}
                </div>
                <div class="rm-foot">
                  <span class="helper">${rows.length === size ? `${size}명 중 ${shown.length}명 표시` : `검색 결과 ${rows.length}명 중 ${shown.length}명 표시`}</span>
                  ${rows.length > shown.length
                    ? h`<button class="btn btn-secondary btn-sm" data-action="roster-more">더 보기 (외 ${rows.length - shown.length}명)</button>`
                    : ""}
                </div>`}
        </div>
      </section>`;
  }

  S.views.adminRoster = function () {
    const blocked = guard();
    if (blocked) return blocked;
    const st = store.state;
    const size = Object.keys(st.roster || {}).length;
    const previewMap = S.ui.rosterPreview || null;
    /* 미리보기도 학번 숫자 오름차순 — 붙여넣은 순서와 상관없이 1학년 → 3학년, 번호순 */
    const entries = previewMap
      ? Object.entries(previewMap).sort((a, b) => String(a[0]).localeCompare(String(b[0]), "en", { numeric: true }))
      : [];
    const meta = S.ui.rosterMeta || null;
    const stats = meta && meta.stats ? meta.stats : null;
    const skipped = stats ? (stats.empty || 0) + (stats.skipped || 0) : 0;
    const csvText = S.ui.rosterCsv || "";
    const sourceLabel = meta && meta.fileName
      ? `${meta.fileName}${meta.sheetName ? ` · ${meta.sheetName} 시트` : ""}`
      : "직접 붙여넣기";
    S.sheet.preload();
    return h`
      ${UI.pageHead({
        eyebrow: "관리자 콘솔",
        title: "명렬표 관리",
        sub: "저장된 명렬표를 바로 고치고, 엑셀을 올려 한 번에 교체할 수 있습니다. 저장하면 가입 신청 시 이름이 자동으로 채워집니다.",
        actions: h`<a class="btn btn-secondary btn-sm" href="#/admin/years">${icon("arrowLeft")} 학년도</a>`,
      })}
      <div class="grid grid-stats">
        ${UI.stat({ label: "등록된 학생", value: size, unit: "명", sub: "명렬표 기준", iconName: "users" })}
        ${UI.stat({ label: "마지막 수정", value: "오늘", sub: "함석민", iconName: "clock" })}
        ${UI.stat({ label: "가입 신청 자동완성", value: "정상", sub: "학번 → 이름", iconName: "checkCircle", tone: "soft-ok" })}
        ${UI.stat({ label: "공개 여부", value: "비공개", sub: "임원·선생님만 조회", iconName: "lock" })}
      </div>

      ${rosterManageCard(size)}

      <div class="split-main mt-16">
        <div class="stack-16">
          <section class="card card-pad">
            <div class="sec-head"><div><h2>명렬표 올리기</h2><div class="sec-sub">엑셀(.xlsx · .xls) · CSV · JSON을 올리면 시스템이 쓰는 ‘학번,이름’으로 정리합니다.</div></div><span class="badge badge-info">관리자 전용</span></div>
            <label class="roster-drop mt-12" for="rosterFile" data-roster-drop style="cursor:pointer">
              <span class="ic">${icon("upload")}</span>
              <span class="t">엑셀 파일 선택 또는 끌어다 놓기</span>
              <span class="s" data-default="명렬표.xlsx · 명렬표.xls · 명렬표.csv">명렬표.xlsx · 명렬표.xls · 명렬표.csv</span>
              <input type="file" id="rosterFile" accept=".xlsx,.xls,.xlsm,.csv,.json,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden data-action="roster-file">
            </label>
            <div class="helper mt-8">‘학번’과 ‘이름’ 열이 있는 파일을 올려 주세요. 없으면 ‘학년·반·번호’ 열로 학번을 만들어요.</div>

            <div class="field mt-16">
              <div class="roster-label-row">
                <label class="label" for="rosterText">정리된 명렬표 — ‘학번,이름’ CSV</label>
                <button class="btn btn-ghost btn-sm" data-action="roster-copy-csv">${icon("copy")} CSV 복사</button>
              </div>
              <textarea class="textarea roster-text" id="rosterText" rows="8" spellcheck="false" aria-label="정리된 명렬표 CSV" placeholder="엑셀을 올리면 여기에 ‘학번,이름’으로 정리됩니다.
20101,김도윤
20102,서예준">${csvText}</textarea>
              <div class="helper mt-8">저장 전에 여기서 직접 고칠 수 있습니다. 한 줄에 <b>학번,이름</b> 하나씩. 위의 <b>현재 명렬표 불러와 일괄 수정</b>을 누르면 지금 명렬표가 여기에 채워집니다.</div>
            </div>

            <div class="roster-actions mt-12">
              <button class="btn btn-secondary" data-action="roster-parse">${icon("eye")} 미리보기</button>
              <button class="btn" data-action="roster-save">${icon("check")} 저장</button>
              <span class="grow"></span>
              <button class="btn btn-ghost btn-sm" data-action="roster-download-csv">${icon("file")} CSV</button>
              <button class="btn btn-ghost btn-sm" data-action="roster-download">${icon("download")} 현재 명렬표 (.xlsx)</button>
            </div>
            <div class="helper mt-8">‘현재 명렬표’는 엑셀(.xlsx)로 내려받습니다. 비어 있으면 머리글만 있는 빈 양식이 내려갑니다.</div>
          </section>

          ${previewMap ? h`
            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">미리보기</h2>
                  <div class="section-desc">${sourceLabel} · ${entries.length}명${stats && stats.mode ? " · " + S.sheet.modeLabel(stats.mode) : ""}</div>
                </div>
                <span class="badge ${stats && stats.invalid ? "badge-warn" : "badge-ok"}">${stats && stats.invalid ? "확인 필요" : "저장 가능"}</span>
              </div>
              ${stats ? h`<div class="roster-chips mt-8">
                <span class="badge badge-ok">인식 ${entries.length}명</span>
                ${skipped ? h`<span class="badge badge-neutral">건너뜀 ${skipped}행</span>` : ""}
                ${stats.dupes ? h`<span class="badge badge-warn">중복 ${stats.dupes}건</span>` : ""}
                ${stats.invalid ? h`<span class="badge badge-warn">형식 오류 ${stats.invalid}건</span>` : ""}
              </div>` : ""}
              <div class="roster-preview mt-12">
                <table class="table table-compact">
                  <thead><tr><th>학번</th><th>이름</th><th>상태</th></tr></thead>
                  <tbody>
                    ${entries.slice(0, 12).map(([id, name]) => h`<tr><td>${id}</td><td class="t-strong">${name}</td><td><span class="badge badge-ok">정상</span></td></tr>`)}
                  </tbody>
                </table>
              </div>
              ${entries.length > 12 ? h`<div class="helper mt-8">외 ${entries.length - 12}명은 저장 후 확인할 수 있어요.</div>` : ""}
              ${stats && stats.examples && stats.examples.length ? h`<div class="helper roster-examples mt-8">
                <b>저장에서 빠지는 행</b>
                ${stats.examples.map((e) => h`<span>· ${e}</span>`)}
                <span class="faint">위 CSV를 고쳐 다시 붙여넣으면 반영됩니다.</span>
              </div>` : ""}
              <div class="roster-save-foot mt-12">
                <button class="btn btn-sm" data-action="roster-save">${icon("check")} 이 명렬표로 저장</button>
                <span class="helper">저장하면 <b>지금 명렬표를 이 내용으로 통째로 바꿉니다</b>. 가입 신청 자동완성·선도부 조회에 바로 반영됩니다.</span>
              </div>
            </section>` : ""}
        </div>

        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">학번으로 이름 찾기</div>
            <div class="field mt-8">
              <input class="input" id="rosterLookupId" inputmode="numeric" maxlength="5" placeholder="예: 20328" data-lookup="roster">
            </div>
            <div class="lookup-result" id="rosterLookup">학번을 입력하면 명렬표에서 이름을 확인합니다.</div>
          </section>
          <section class="card card-pad">
            <div class="kicker">엑셀 양식</div>
            <div class="helper mt-8">‘학번’·‘이름’ 열과 작성 안내 시트가 담긴 빈 양식입니다. 받아서 채운 뒤 그대로 올리면 됩니다.</div>
            <button class="btn btn-secondary btn-sm btn-block mt-12" data-action="roster-template">${icon("sheet")} 양식(.xlsx) 받기</button>
          </section>
          <section class="card card-pad">
            <div class="kicker">현재 명렬표</div>
            <div class="stack-16 mt-8">
              ${UI.kv("등록 인원", size + "명")}
              ${UI.kv("형식", "학번 5자리 · 이름")}
              ${UI.kv("내려받기", "엑셀(.xlsx) · CSV")}

            </div>
            <button class="btn btn-secondary btn-sm btn-block mt-12" data-action="roster-load-current">${icon("edit")} 일괄 수정으로 불러오기</button>
            <div class="callout mt-12">${icon("lock")}<div>명렬표는 로그인한 임원과 선생님만 볼 수 있어요. 공개된 곳에는 올리지 않아요.</div></div>
          </section>
          <div class="callout">${icon("info")}<div>저장하면 가입 신청 화면의 자동완성과 선도부 기록 조회에 즉시 반영됩니다.</div></div>
        </div>
      </div>
    `;
  };
})();
