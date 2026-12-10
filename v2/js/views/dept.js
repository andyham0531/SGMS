/* ============================================================
   SGMS v2 — 부서 워크스페이스 공통 틀
   부서에 들어오면 “도구 타일 허브”가 먼저 열리고,
   타일을 누르면 그 도구만 있는 하위 화면(#/dept/{id}/{tool})이 열린다.
   하위 화면 머리에는 “← 부서명”으로 돌아가는 길을 둔다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 부서별 도구 — 타일 하나가 하위 화면 하나다. */
  const TOOLS = {
    exec: [
      { id: "overview", label: "회장단 요약", desc: "부서 현황·승인·결재·일정을 한 화면에서", icon: "chart" },
      { id: "submissions", label: "전 부서 제출물", desc: "모든 부서가 올린 기획안·보고서·포스터·예산안", icon: "layers" },
      { id: "schedule", label: "학생회 일정", desc: "다가오는 일정과 부서별 준비 상황", icon: "calendar" },
      { id: "review", label: "기획서 결재", desc: "제출된 기획서를 먼저 확인하고 승인", icon: "checkCircle" },
      { id: "minutes", label: "회의록", desc: "회의 안건·결정 사항·다음 할 일 기록", icon: "file" },
    ],
    seondo: [
      { id: "duty", label: "근무 일정", desc: "아침·급식 선도 조 편성과 이번 주 근무표", icon: "calendar" },
      { id: "morning", label: "아침선도", desc: "학번·사유로 아침선도를 기록하고 목록 관리", icon: "sun" },
      { id: "records", label: "선도 · 벌점 기록", desc: "오늘의 아침·급식 선도 기록과 벌점 확인", icon: "shield" },
      { id: "umbrella", label: "우산 대여 관리", desc: "대여·반납·연체 현황을 한눈에", icon: "umbrella" },
    ],
    rights: [
      { id: "ask", label: "공식 Ask 답변", desc: "익명으로 들어온 질문에 답하고 공개", icon: "heart" },
      { id: "community", label: "익명 커뮤니티 관리", desc: "신고된 글을 검토하고 숨김 처리", icon: "chat" },
      { id: "faq", label: "FAQ · 아카이브", desc: "자주 묻는 질문을 모아 두기", icon: "file" },
    ],
    promo: [
      { id: "compose", label: "공지 · 홍보 작성", desc: "학생회 공지를 쓰고 게시를 요청", icon: "megaphone" },
      { id: "posters", label: "문예부 포스터", desc: "문예부가 만든 포스터를 확인하고 내려받기", icon: "palette" },
      { id: "channels", label: "공식 채널 · 링크", desc: "인스타그램·유튜브와 바로가기 링크", icon: "external" },
      { id: "calendar", label: "콘텐츠 캘린더", desc: "이번 달 게시 계획과 게시 요청", icon: "calendar" },
    ],
    budget: [
      { id: "workspace", label: "물품 주문 보고서 · 예산 작성", desc: "기획안에 연결해 주문서와 예산을 한 화면에서 작성", icon: "wallet" },
      { id: "summary", label: "예산 합산 · 집행 현황", desc: "모든 행사 예산을 합쳐 총 예산과 잔액 보기", icon: "chart" },
      { id: "expenses", label: "집행 내역", desc: "예산안에 담긴 품목별 지출 기록을 보고 CSV로 내보내기", icon: "list" },
    ],
    arts: [
      { id: "posters", label: "포스터 업로드 · 승인 요청", desc: "시안을 올리고 선생님께 승인 요청", icon: "palette" },
      { id: "minutes", label: "회의록 작성", desc: "회의 날짜·참석자·안건·결정 사항 기록", icon: "file" },
    ],
    planning: [
      { id: "write", label: "프로젝트 기획안 작성", desc: "공식 양식으로 새 기획안을 씁니다", icon: "pen" },
      { id: "list", label: "기획안 목록 · 상태", desc: "작성·제출·검토·승인 상태를 추적", icon: "doc" },
    ],
    sports: [
      { id: "report", label: "진행 보고서", desc: "체육대회 운영 계획을 보고서로 정리해 결재 올리기", icon: "doc" },
      { id: "bracket", label: "종목 · 대진 작성", desc: "종목·팀·대진표를 직접 만들고 고치기", icon: "trophy" },
      { id: "schedule", label: "체육대회 운영 일정", desc: "진행표·준비물 체크·연도 아카이브", icon: "calendar" },
    ],
  };

  /* 문서 한 건의 주소 — 목록 도구의 하위 화면이다.
     기획부 기획안(pl…) · 총무부 예산안(or…) · 체육부 진행 보고서(sr…). */
  const DOC_PREFIX = { planning: "pl", budget: "or", sports: "sr" };
  const DOC_LIST = { planning: "list", budget: "workspace", sports: "report" };

  /* 도구 id → 각 부서 화면이 쓰던 탭 이름 */
  const MODULE_TAB = {
    exec: { overview: "overview", submissions: "submissions", schedule: "schedule", review: "review", minutes: "minutes" },
    seondo: { duty: "duty", morning: "morning", records: "today", umbrella: "umbrella" },
    rights: { ask: "board", community: "moderation", faq: "faq" },
    promo: { compose: "compose", posters: "posters", channels: "youtube", calendar: "calendar" },
    budget: { workspace: "workspace", summary: "summary", expenses: "expenses" },
    arts: { posters: "posters", minutes: "minutes" },
    planning: { write: "write", list: "list" },
    sports: { report: "report", bracket: "master", schedule: "timeline" },
  };

  S.deptTools = TOOLS;
  S.deptViews = {};

  function toolOf(deptId, toolId) {
    return (TOOLS[deptId] || []).find((t) => t.id === toolId) || null;
  }

  /* 부서 하나를 고르지 않고 들어왔을 때(대표·부서 없는 계정) */
  function deptHub() {
    const me = store.me();
    const canAll = store.canViewAll();
    const mine = store.dept(me?.deptId);
    const list = canAll ? store.state.departments : [mine].filter(Boolean);
    return h`
      ${UI.pageHead({
        eyebrow: "학생회",
        title: "부서",
        sub: canAll ? "부서를 고르면 그 부서 워크스페이스가 열립니다." : "내 부서 워크스페이스로 이동합니다.",
      })}
      <div class="dept-hub-grid">
        ${list.map((d) => h`
          <a class="dept-hub-card" href="#/dept/${d.id}" data-dept="${d.id}">
            <span class="dh-icon">${icon(d.icon)}</span>
            <span class="dh-text">
              <span class="dh-name">${d.name}${mine && mine.id === d.id ? h`<span class="badge badge-neutral">내 부서</span>` : ""}</span>
              <span class="dh-desc">${d.desc}</span>
              <span class="dh-meta">${store.deptLeadName(d.id) ? store.deptLeadName(d.id) + " " + store.leadTitle(d.id) : "부서장 미정"} · ${store.usersInDept(d.id).length}명</span>
            </span>
            ${icon("chevronRight")}
          </a>`)}
      </div>`;
  }

  /* 부서 머리글 — 부서 색 점·아이콘·부장·인원 */
  function deptHero(dept, { readOnly, editable }) {
    const members = store.usersInDept(dept.id);
    const lead = store.leadOf(dept.id);
    return h`
      <section class="dept-hero" data-dept="${dept.id}">
        <div class="dept-hero-main">
          <div class="dept-hero-ic">${icon(dept.icon)}</div>
          <div class="dept-hero-text">
            <div class="dept-hero-name">
              <h1>${dept.name}</h1>
              ${readOnly ? h`<span class="badge badge-warn">읽기 전용</span>` : h`<span class="badge badge-ok"><span class="dot"></span>운영 중</span>`}
            </div>
            <p class="dept-hero-desc">${dept.desc}</p>
            <div class="dept-hero-meta">
              <span class="dept-meta-item">${icon("user")} ${(lead ? lead.name : store.deptLeadName(dept.id)) ? (lead ? lead.name : store.deptLeadName(dept.id)) + " " + store.leadTitle(dept.id) : "부서장 미정"}</span>
              <span class="dept-meta-item">${icon("users")} ${members.length}명</span>
            </div>
          </div>
        </div>
        <div class="dept-members">
          <span class="avatar-stack">${members.slice(0, 6).map((u) => UI.avatar(u, "avatar-xs"))}</span>
          <span class="faint" style="font-size:11px">${members.map((u) => u.name).join(" · ") || "부서원 없음"}</span>
          ${editable && store.canViewAll() ? h`<a class="sec-link" style="margin-left:auto" href="#/admin/members">부서원 관리 ${icon("chevronRight")}</a>` : ""}
        </div>
      </section>`;
  }

  /* 도구 허브 — 학생 홈 타일과 같은 결의 카드 타일 */
  function toolGrid(dept, tools) {
    return h`
      <div class="tool-grid">
        ${tools.map((t) => h`
          <a class="tool-tile" href="#/dept/${dept.id}/${t.id}" data-dept="${dept.id}">
            <span class="tool-ic">${icon(t.icon)}</span>
            <span class="tool-text">
              <span class="tool-label">${t.label}</span>
              <span class="tool-desc">${t.desc}</span>
            </span>
            ${icon("chevronRight")}
          </a>`)}
      </div>`;
  }

  /* ── 목록 · 상태 ────────────────────────────────────────
     기획부 기획안 · 총무부 예산안 · 체육부 진행 보고서가 같은 틀을 쓴다.
     목록에서 한 줄을 누르면 그 문서의 편집기(왼쪽) · 미리보기(오른쪽)가 열린다. */

  /* 목록 머리 — 무엇을 쓰는 화면인지, 몇 건인지, 새로 만들기 */
  S.deptDocHead = function ({ badge, title, meta, action, actionLabel, editable }) {
    return h`
      <section class="plan-head">
        <div>
          <span class="badge badge-info">${badge}</span>
          <h2 class="plan-head-title">${title}</h2>
          <div class="plan-head-meta">${meta}</div>
        </div>
        <button class="btn plan-head-btn" data-action="${action}" ${editable ? "" : "disabled"}>${icon("plus")} ${actionLabel}</button>
      </section>`;
  };

  /* 목록 한 줄 — 제목 · 요약 · 상태 배지 · 진행 단계 · 열기 · (작성 중이면) 제출 · (권한 있으면) 삭제 */
  S.deptDocRow = function ({ href, title, sub, badge, step, openLabel, submit, del }) {
    return h`
      <div class="plan-row">
        <div class="plan-row-main">
          <a class="plan-row-title" href="${href}">${title}</a>
          <div class="plan-row-sub">${sub}</div>
        </div>
        <div class="plan-row-state">
          ${badge || ""}
          ${step != null ? h`<span class="plan-step">${step + 1}/4 단계</span>` : ""}
        </div>
        <div class="plan-row-acts">
          <a class="btn btn-secondary btn-sm" href="${href}">${openLabel || "열기"}</a>
          ${submit ? h`<button class="btn btn-sm" data-action="${submit.action}" data-arg="${submit.arg}">${submit.label}</button>` : ""}
          ${del ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="${del.action}" data-arg="${del.arg}" aria-label="${del.label || "삭제"}" title="${del.label || "삭제"}">${icon("trash")}</button>` : ""}
        </div>
      </div>`;
  };

  /* 문서 한 건의 주소를 부서 도구의 하위 화면으로 읽는다. 도구 id면 null. */
  function resolveDoc(deptId, tool) {
    if (!tool) return null;
    if ((TOOLS[deptId] || []).some((t) => t.id === tool)) return null;
    const prefix = DOC_PREFIX[deptId];
    if (!prefix || !new RegExp("^" + prefix, "i").test(tool)) return null;
    const back = `#/dept/${deptId}/${DOC_LIST[deptId]}`;
    if (deptId === "planning") {
      const p = store.proposal(tool);
      return { title: p?.title || "프로젝트 기획안", desc: "프로젝트 기획안 · 작성과 결재", back };
    }
    if (deptId === "budget") {
      const r = store.orderReport(tool);
      return { title: r ? store.orderTitle(r) : "물품 주문 보고서", desc: "물품 주문 보고서 · 예산안 결재", back };
    }
    const r = store.sportsReport(tool);
    return { title: r?.title || "체육대회 진행 보고서", desc: "체육대회 진행 보고서 · 결재", back };
  }

  /* 하위 화면 머리 — “← 부서명”과 도구 이름 */
  function toolHead(dept, tool, backHref) {
    const tools = TOOLS[dept.id] || [];
    return h`
      <div class="tool-head" data-dept="${dept.id}">
        <a class="tool-back" href="${backHref || `#/dept/${dept.id}`}">${icon("arrowLeft")} ${dept.name}</a>
        <div class="tool-head-row">
          <div class="tool-head-text">
            <h1 class="tool-title">${tool.label}</h1>
            <p class="tool-sub">${tool.desc}</p>
          </div>
          <div class="tool-head-tools">
            ${tools.filter((t) => t.id !== tool.id).map((t) => h`
              <a class="chip" href="#/dept/${dept.id}/${t.id}">${icon(t.icon)} ${t.label}</a>`)}
          </div>
        </div>
      </div>`;
  }

  S.views.dept = function (id, tool) {
    const me = store.me();
    if (!id) return deptHub();
    const dept = store.dept(id);
    if (!dept) {
      return h`${UI.pageHead({ title: "부서를 찾을 수 없어요", sub: "주소를 다시 확인해 주세요." })}
        <div class="card card-pad">${UI.empty("alert", "없는 부서입니다", "부서 목록에서 다시 골라 주세요.")}</div>`;
    }

    if (!me) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: dept.name, sub: dept.desc })}
        <div class="card card-pad">${UI.empty("lock", "학생회 로그인이 필요해요", "부서 워크스페이스는 학생회 임원과 관리자만 열 수 있습니다.", `<a class="btn btn-secondary" href="#/login">학생회 로그인</a>`)}</div>`;
    }
    if (me.status === "pending") return S.views.pendingScreen();
    if (me.status !== "approved") return S.views.rejectedScreen();

    if (!store.canViewAll() && me.deptId !== dept.id) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: dept.name, sub: dept.desc })}
        <div class="card card-pad">
          ${UI.empty("lock", "이 부서는 부서원만 열 수 있어요", "다른 부서의 화면은 부서장·관리자에게 문의해 주세요.", `<a class="btn btn-secondary" href="#/dept/${me.deptId || ""}">내 부서로</a>`)}
        </div>`;
    }

    const tools = TOOLS[dept.id] || [];
    const readOnly = store.isReadOnly();
    const editable = store.canEdit(dept.id);
    const module = S.deptViews[dept.id];

    /* 1) 도구를 고르지 않았으면 허브 — 부서가 자기 메인 화면을 갖고 있으면 그것을 먼저 */
    if (!tool) {
      return h`
        ${deptHero(dept, { readOnly, editable })}
        ${readOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${store.state.meta.viewYear}학년도 기록을 읽기 전용으로 보고 있어요. 새 기록은 지금 학년도에서만 남길 수 있습니다.</div><button class="btn btn-secondary btn-sm" data-action="year-current">${store.state.meta.currentYear}학년도로</button></div>` : ""}
        ${module && module.hub ? module.hub(editable, dept) : h`
          <div class="tool-hub-head">
            <h2>부서 도구</h2>
            <span class="faint" style="font-size:11.5px">필요한 도구만 열어서 씁니다 · ${tools.length}개</span>
          </div>
          ${toolGrid(dept, tools)}`}
        ${store.canViewAll() ? h`<div class="tool-hub-foot"><a class="sec-link" href="#/dept">${icon("layers")} 다른 부서 보기</a></div>` : ""}
      `;
    }

    /* 2) 하위 화면 — 문서 한 건(pl… · or… · sr… )은 목록 도구의 하위로 본다 */
    const doc = resolveDoc(dept.id, tool);
    const toolDef = doc
      ? { id: tool, label: doc.title, desc: doc.desc }
      : toolOf(dept.id, tool);
    if (!toolDef) {
      return h`${UI.pageHead({ eyebrow: dept.name, title: "없는 도구예요", sub: "부서 홈에서 도구를 다시 골라 주세요." })}
        <div class="card card-pad">${UI.empty("alert", "이 도구는 없어요", "주소를 확인하거나 부서 홈으로 돌아가 주세요.", `<a class="btn btn-secondary" href="#/dept/${dept.id}">${dept.name} 홈으로</a>`)}</div>`;
    }

    const moduleTab = doc ? tool : (MODULE_TAB[dept.id] || {})[tool] || tool;

    return h`
      ${toolHead(dept, toolDef, doc ? doc.back : "")}
      ${readOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${store.state.meta.viewYear}학년도 기록을 읽기 전용으로 보고 있어요. 새 기록은 지금 학년도에서만 남길 수 있습니다.</div><button class="btn btn-secondary btn-sm" data-action="year-current">${store.state.meta.currentYear}학년도로</button></div>` : ""}
      <div class="dept-body">
        ${module ? module.render(moduleTab, dept, { editable, tool }) : UI.empty("layers", "준비 중인 화면입니다")}
      </div>
    `;
  };
})();
