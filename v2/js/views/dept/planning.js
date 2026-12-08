/* ============================================================
   SGMS v2 — 기획부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const STEPS = [
    { id: "draft", label: "작성" },
    { id: "submitted", label: "제출" },
    { id: "review", label: "검토" },
    { id: "approved", label: "승인" },
  ];

  function statusBadge(p) {
    const key = p.status === "approved" ? "approvedDoc" : p.status;
    return UI.badge(key);
  }

  function stepIndex(p) {
    if (p.status === "draft") return 0;
    if (p.status === "submitted") return 1;
    if (p.status === "revision") return 2;
    return 3;
  }

  /* ── 공식 「프로젝트 기획안」 한 장 ─────────────────────
     화면 미리보기 · 인쇄 / PDF · .doc 내려받기가 모두 이 값 하나를 쓴다. */
  const kd = (ymd) => {
    if (!ymd) return "";
    const [y, m, d] = String(ymd).slice(0, 10).split("-");
    return `${y}년 ${m}월 ${d}일`;
  };

  function docFields(p) {
    const owner = store.user(p.ownerId);
    const dept = store.dept(p.deptId) || store.dept("planning");
    const start = p.eventDate;
    const end = p.endDate || p.eventDate;
    const content = p.sections.content || [p.sections.overview, p.sections.program].filter(Boolean).join("\n\n");
    return {
      deptName: dept?.id === "planning" ? "기획부" : dept?.name || "기획부",
      writer: owner?.position || "기획부장",
      teacher: p.teacher || "",
      title: p.title || "",
      period: start ? `${kd(start)}부터 ~ ${kd(end)}까지` : "",
      place: p.place || "",
      purpose: p.sections.purpose || "",
      content,
      effect: p.sections.effect || "",
      requests: p.sections.requests || "",
      written: kd(p.writtenAt ? U.ymd(p.writtenAt) : U.ymd(new Date())),
      foot: "서울미술고등학교 기획부",
    };
  }
  S.proposalDocFields = docFields;

  /* 화면용 문서 — 표 구조·data-pf-out 은 기존 양식 작성 미리보기와 같다. */
  function docMarkup(f) {
    return h`
      <div class="pform" id="proposalDoc">
        <div class="pform-top">
          <h1 class="pform-title">프로젝트 기획안</h1>
          <table class="pform-meta">
            <tr><th>담당부서</th><td>${f.deptName}</td></tr>
            <tr><th>작성자</th><td>${f.writer}</td></tr>
            <tr><th>담당교사</th><td data-pf-out="teacher">${f.teacher}</td></tr>
          </table>
        </div>
        <table class="pform-table">
          <tbody>
            <tr><th>행사명</th><td data-pf-out="title">${f.title}</td></tr>
            <tr><th>일시</th><td data-pf-out="period" class="pform-period">${f.period}</td></tr>
            <tr><th>장소</th><td data-pf-out="place">${f.place}</td></tr>
            <tr><th>시행목적</th><td data-pf-out="purpose">${f.purpose}</td></tr>
            <tr class="pform-big"><th>일정<br>및<br>내용</th><td data-pf-out="content">${f.content}</td></tr>
            <tr><th>기대효과</th><td data-pf-out="effect">${f.effect}</td></tr>
            <tr><th>제안 및 요<br>구사항</th><td data-pf-out="requests">${f.requests}</td></tr>
            <tr><th>작성일자</th><td data-pf-out="written">${f.written}</td></tr>
          </tbody>
        </table>
        <div class="pform-foot">${f.foot}</div>
      </div>`;
  }
  S.proposalDocMarkup = docMarkup;

  /* .doc 내려받기용 HTML — 워드·한글·브라우저에서 바로 열린다(UTF-8, 표 테두리 포함). */
  function docHtml(f) {
    const esc = (v) => U.esc(v == null ? "" : String(v));
    const nl = (v) => esc(v).replace(/\r?\n/g, "<br>");
    return `<!DOCTYPE html>
<html lang="ko" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${esc(f.title)} 프로젝트 기획안</title>
<meta name="ProgId" content="Word.Document">
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->
<style>
@page WordSection1 { size: 210mm 297mm; margin: 20mm 18mm; }
div.WordSection1 { page: WordSection1; }
body { font-family: "맑은 고딕", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; color: #191c26; font-size: 11pt; line-height: 1.55; }
h1 { font-size: 20pt; letter-spacing: 4px; text-align: center; margin: 0 0 14pt; font-weight: 700; }
table { border-collapse: collapse; width: 100%; }
table.meta { width: 78mm; margin: 0 0 10pt auto; }
table.meta th, table.meta td { border: 1px solid #000; padding: 3pt 5pt; font-size: 9.5pt; }
table.meta th { width: 24mm; background: #f1f3f9; text-align: left; font-weight: 700; }
table.main th, table.main td { border: 1px solid #000; padding: 6pt 7pt; font-size: 10.5pt; vertical-align: top; }
table.main th { width: 31mm; background: #f1f3f9; text-align: left; font-weight: 700; }
table.main td.big { height: 140mm; }
p.foot { margin-top: 14pt; text-align: center; font-size: 10.5pt; letter-spacing: 1px; }
</style>
</head>
<body>
<div class="WordSection1">
  <h1>프로젝트 기획안</h1>
  <table class="meta">
    <tr><th>담당부서</th><td>${esc(f.deptName)}</td></tr>
    <tr><th>작성자</th><td>${esc(f.writer)}</td></tr>
    <tr><th>담당교사</th><td>${esc(f.teacher)}</td></tr>
  </table>
  <table class="main">
    <tr><th>행사명</th><td>${esc(f.title)}</td></tr>
    <tr><th>일시</th><td>${esc(f.period)}</td></tr>
    <tr><th>장소</th><td>${esc(f.place)}</td></tr>
    <tr><th>시행목적</th><td>${nl(f.purpose)}</td></tr>
    <tr><th>일정<br>및<br>내용</th><td class="big">${nl(f.content)}</td></tr>
    <tr><th>기대효과</th><td>${nl(f.effect)}</td></tr>
    <tr><th>제안 및 요구사항</th><td>${nl(f.requests)}</td></tr>
    <tr><th>작성일자</th><td>${esc(f.written)}</td></tr>
  </table>
  <p class="foot">${esc(f.foot)}</p>
</div>
</body>
</html>`;
  }
  S.proposalDocHtml = docHtml;

  /* 문서 내려받기 (.doc) — 파일 이름은 행사명 기준 */
  S.exportProposalDoc = function (p) {
    if (!p) return;
    const f = docFields(p);
    const name = String(f.title || "프로젝트 기획안").replace(/[\\/:*?"<>|]/g, "-").trim() || "프로젝트 기획안";
    S.downloadFile(`${name} 기획안.doc`, "\uFEFF" + docHtml(f), "application/msword;charset=utf-8");
  };

  function proposalCard(p, editable) {
    const owner = store.user(p.ownerId);
    const dept = store.dept(p.deptId);
    const budget = p.linked?.budgetEventId ? store.budgetEvent(p.linked.budgetEventId) : null;
    const poster = p.linked?.posterId ? store.poster(p.linked.posterId) : null;
    return h`
      <article class="proposal-card">
        <div class="proposal-main">
          <div class="row gap-8" style="flex-wrap:wrap">
            <a class="proposal-title" href="#/dept/planning/${p.id}">${p.title}</a>
            ${statusBadge(p)}
          </div>
          <div class="proposal-sub">
            <span>${dept?.name || "기획부"}</span><span class="dot-sep">·</span>
            <span>${owner?.name || "—"}</span><span class="dot-sep">·</span>
            <span>${U.dateLabel(p.eventDate)} ${U.dday(p.eventDate)}</span><span class="dot-sep">·</span>
            <span>${U.relative(p.updatedAt)} 수정</span>
          </div>
          <div class="proposal-links">
            ${budget ? h`<a class="link-chip" href="#/dept/budget/workspace">${icon("wallet")} ${budget.name} 예산</a>` : ""}
            ${poster ? h`<a class="link-chip" href="#/dept/arts/posters">${icon("palette")} ${poster.title} 포스터</a>` : ""}
            ${p.linked?.postId ? h`<a class="link-chip" href="#/dept/promo">${icon("megaphone")} 홍보 연결</a>` : ""}
          </div>
        </div>
        <div class="proposal-end">
          <span class="badge badge-neutral">${stepIndex(p) + 1}/4 단계</span>
          <a class="btn btn-secondary btn-sm" href="#/dept/planning/${p.id}">${p.status === "draft" ? "이어 쓰기" : "보기"}</a>
          ${editable && p.status === "draft" ? h`<button class="btn btn-sm" data-action="proposal-submit" data-arg="${p.id}">제출</button>` : ""}
        </div>
      </article>`;
  }

  const STATUS_ORDER = { draft: 0, revision: 1, submitted: 2, approved: 3 };

  function hubRow(p, editable) {
    return h`
      <div class="plan-row">
        <div class="plan-row-main">
          <a class="plan-row-title" href="#/dept/planning/${p.id}">${p.title}</a>
          <div class="plan-row-sub">${store.dept(p.deptId)?.name || "기획부"} · ${U.dateLabel(p.eventDate)} ${U.dday(p.eventDate)} · ${U.relative(p.updatedAt)} 수정</div>
        </div>
        ${statusBadge(p)}
        <div class="plan-row-acts">
          <a class="btn btn-secondary btn-sm" href="#/dept/planning/${p.id}">${p.status === "draft" ? "이어 쓰기" : "보기"}</a>
          ${editable && p.status === "draft" ? h`<button class="btn btn-sm" data-action="proposal-submit" data-arg="${p.id}">제출</button>` : ""}
        </div>
      </div>`;
  }

  S.deptViews.planning = {
    /* 기획부 메인 — 기획안이 곧 첫 화면. 설명 카드 없이 목록과 새 작성만. */
    hub(editable) {
      const proposals = store.state.planning.proposals.slice().sort(
        (a, b) =>
          (STATUS_ORDER[a.status] ?? 4) - (STATUS_ORDER[b.status] ?? 4) ||
          String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
      );
      const n = (s2) => proposals.filter((p) => p.status === s2).length;
      return h`
        <section class="plan-head">
          <div>
            <span class="badge badge-info">프로젝트 기획안</span>
            <h2 class="plan-head-title">행사 기획안 작성 · 결재</h2>
            <div class="plan-head-meta">작성 중 ${n("draft")} · 제출 ${n("submitted")} · 승인 ${n("approved")}</div>
          </div>
          <button class="btn plan-head-btn" data-action="proposal-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 기획안 작성</button>
        </section>
        <div class="card plan-list">
          ${proposals.length ? proposals.map((p) => hubRow(p, editable)) : UI.empty("doc", "아직 기획안이 없어요", "새 기획안 작성으로 첫 기획서를 써 보세요.")}
        </div>
        <div class="plan-quiet">
          <a href="#/dept/planning/list">기획안 목록</a><span class="dot-sep">·</span>
          <a href="#/teacher">결재함</a>
        </div>`;
    },

    render(tab, dept, { editable }) {
      const proposals = store.state.planning.proposals;

      /* 편집 / 상세 — 공식 「프로젝트 기획안」 양식 */
      if (tab && /^pl/.test(tab)) {
        const p = store.proposal(tab);
        if (!p) return UI.empty("doc", "기획서를 찾을 수 없어요");
        const owner = store.user(p.ownerId);
        const dept = store.dept(p.deptId) || store.dept("planning");
        const budget = p.linked?.budgetEventId ? store.budgetEvent(p.linked.budgetEventId) : null;
        const poster = p.linked?.posterId ? store.poster(p.linked.posterId) : null;
        const locked = !editable || p.status === "approved";
        const idx = stepIndex(p);
        const start = p.eventDate;
        const end = p.endDate || p.eventDate;
        const content = p.sections.content || [p.sections.overview, p.sections.program].filter(Boolean).join("\n\n");
        const doc = docMarkup(docFields(p));

        const form = locked ? "" : h`
          <section class="card pform-editor srep-editor">
            <div class="sec-head"><div><h2>양식 작성</h2><div class="sec-sub">적는 대로 오른쪽 문서에 바로 반영됩니다.</div></div></div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="pfTitle">행사명</label>
                <input class="input" id="pfTitle" data-pf="title" value="${p.title}">
              </div>
              <div class="field">
                <label class="label" for="pfPlace">장소</label>
                <input class="input" id="pfPlace" data-pf="place" value="${p.place || ""}">
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="pfStart">일시 · 시작</label>
                <input class="input" id="pfStart" type="date" data-pf="start" value="${start}">
              </div>
              <div class="field">
                <label class="label" for="pfEnd">일시 · 끝</label>
                <input class="input" id="pfEnd" type="date" data-pf="end" value="${end}">
              </div>
            </div>
            <div class="field">
              <label class="label" for="pfTeacher">담당교사</label>
              <input class="input" id="pfTeacher" data-pf="teacher" value="${p.teacher || ""}" placeholder="예: 김민수">
            </div>
            <div class="field">
              <label class="label" for="pfPurpose">시행목적</label>
              <textarea class="textarea" id="pfPurpose" data-pf="purpose" style="min-height:76px">${p.sections.purpose || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfContent">일정 및 내용</label>
              <textarea class="textarea" id="pfContent" data-pf="content" style="min-height:150px" placeholder="시간 순서대로 진행 내용을 적어 주세요.">${content}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfEffect">기대효과</label>
              <textarea class="textarea" id="pfEffect" data-pf="effect" style="min-height:76px">${p.sections.effect || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfRequests">제안 및 요구사항</label>
              <textarea class="textarea" id="pfRequests" data-pf="requests" style="min-height:90px" placeholder="필요한 협조·예산·장소 사용 승인을 적어 주세요.">${p.sections.requests || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfWritten">작성일자</label>
              <input class="input" id="pfWritten" type="date" data-pf="written" value="${p.writtenAt ? U.ymd(p.writtenAt) : U.ymd(new Date())}">
            </div>
            <div class="row gap-8 mt-16" style="flex-wrap:wrap">
              <span class="helper">작성한 내용은 오른쪽 문서에 바로 반영됩니다. 저장·제출은 위쪽 문서 막대에서 해요.</span>
            </div>
          </section>`;

        return h`
          <div class="row gap-8 mb-12 pform-topbar" style="flex-wrap:wrap">
            <a class="sec-link" href="#/dept/planning/list">${icon("arrowLeft")} 기획서 목록</a>
            <span class="grow"></span>
            <span class="faint" style="font-size:11px">${owner?.name || ""}</span>
          </div>

          ${UI.docBar({
            badge: statusBadge(p),
            hint: p.status === "revision" && p.feedback.length
              ? h`<span class="doc-bar-hint">${icon("quote")}<span>${p.feedback[p.feedback.length - 1].text}</span></span>` : "",
            actions: h`
              <button class="btn btn-secondary btn-sm" data-action="proposal-doc" data-arg="${p.id}">${icon("download")} 파일 저장</button>
              <button class="btn btn-secondary btn-sm" data-action="proposal-print" data-arg="${p.id}">${icon("file")} 인쇄 / PDF</button>
              ${!locked && (p.status === "draft" || p.status === "revision")
                ? h`<button class="btn btn-sm" data-action="proposal-submit" data-arg="${p.id}">${icon("send")} 선생님께 제출</button>`
                : ""}`,
          })}

          <div class="steps mb-16">
            ${STEPS.map((s2, i) => h`
              <div class="step ${i < idx ? "done" : i === idx ? "current" : ""}">
                <div class="step-dot">${i < idx ? icon("check") : i + 1}</div>
                <div class="step-label">${s2.label}</div>
              </div>`)}
          </div>

          ${locked ? h`<div class="readonly-bar">${icon("lock")}<div>${p.status === "approved" ? "승인된 기획서는 읽기 전용입니다. 수정이 필요하면 새 버전을 만들어 주세요." : "이 기획서를 수정할 권한이 없습니다."}</div></div>` : ""}

          <div class="srep-layout ${locked ? "is-locked" : ""}">
            ${form}
            <div class="srep-preview">
              ${doc}
              ${locked ? "" : h`<p class="pform-hint">${icon("info")}인쇄 / PDF 저장을 누르면 이 문서만 A4 한 장으로 인쇄됩니다.</p>`}
            </div>
          </div>

          <div class="grid grid-2 mt-16 pform-extra">
            <section class="card card-pad">
              <div class="sec-head"><h2 style="font-size:13px">연결된 항목</h2><span class="badge badge-neutral">${[budget, poster, p.linked?.postId].filter(Boolean).length}개</span></div>
              <div class="rail-list mt-8">
                ${budget ? h`<a class="rail-item done" href="#/dept/budget/workspace">${icon("wallet")} ${budget.name} 예산</a>` : h`<div class="rail-item">${icon("wallet")} 예산 미연결</div>`}
                ${poster ? h`<a class="rail-item done" href="#/dept/arts/posters">${icon("palette")} ${poster.title}</a>` : h`<div class="rail-item">${icon("palette")} 포스터 미요청</div>`}
                ${p.linked?.postId ? h`<a class="rail-item done" href="#/dept/promo">${icon("megaphone")} 홍보 게시 예약</a>` : h`<div class="rail-item">${icon("megaphone")} 홍보 미연결</div>`}
              </div>
            </section>
            <section class="card card-pad">
              <div class="sec-head"><h2 style="font-size:13px">선생님 피드백</h2></div>
              ${p.feedback.length ? p.feedback.map((f) => h`
                <div class="fb-mini">
                  <div class="row gap-6">${icon("checkCircle")}<b>${store.user(f.byId)?.name || "선생님"}</b><span class="faint">${U.relative(f.at)}</span></div>
                  <p>${f.text}</p>
                </div>`) : h`<p class="faint" style="font-size:11.5px">아직 피드백이 없습니다.</p>`}
            </section>
          </div>
        `;
      }

      if (tab === "write") {
        const drafts = proposals.filter((p) => p.status === "draft");
        return h`
          <div class="split-even">
            <section class="card card-pad">
              <div class="kicker">새 기획안</div>
              <h2 class="section-title mt-4">어떤 행사를 기획하나요?</h2>
              <p class="section-sub">공식 「프로젝트 기획안」 양식으로 씁니다. 적는 대로 오른쪽 문서 모양이 완성됩니다.</p>
              <div class="tpl-grid mt-12">
                ${[
                  ["sports", "체육 행사", "개회식 → 종목별 경기 → 시상"],
                  ["concert", "공연 · 음악회", "오프닝 → 공연 → 마무리 영상"],
                  ["campaign", "캠페인", "설문 → 배포 → 전시"],
                  ["welcome", "환영회", "학교 소개 → 부서 부스 → 마무리"],
                ].map(([key, label, flow]) => h`
                  <button class="tpl-card" data-action="proposal-new" data-arg="${key}" ${editable ? "" : "disabled"}>
                    <span class="tpl-ic">${icon("doc")}</span>
                    <span class="tpl-t">${label}</span>
                    <span class="tpl-s">${flow}</span>
                  </button>`)}
              </div>
              <button class="btn btn-block mt-12" data-action="proposal-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 기획서 작성</button>
              <div class="callout mt-12">${icon("info")}<div>제출하면 선생님 결재함과 기획부 「결재 현황」에 동시에 올라갑니다.</div></div>
            </section>
            <section class="card card-pad">
              <div class="sec-head"><h2>작성 중인 기획안</h2><span class="badge badge-neutral">${drafts.length}건</span></div>
              <div class="stack-16 mt-8">
                ${drafts.length ? drafts.map((p) => h`
                  <a class="draft-row" href="#/dept/planning/${p.id}">
                    <span class="draft-main">
                      <span class="draft-title">${p.title}</span>
                      <span class="draft-sub">${U.dateLabel(p.eventDate)} · ${U.relative(p.updatedAt)} 수정</span>
                    </span>
                    <span class="badge badge-neutral">작성 중</span>
                    ${icon("chevronRight")}
                  </a>`) : h`<p class="faint" style="font-size:12px">작성 중인 기획안이 없어요.</p>`}
              </div>
            </section>
          </div>
          <div class="sec-head mt-24"><div><h2>전체 기획안</h2><div class="sec-sub">상태를 한눈에 보고 이어서 씁니다.</div></div>
            <a class="sec-link" href="#/dept/planning/list">목록 · 상태 ${icon("arrowRight")}</a></div>
          <div class="card">${proposals.map((p) => proposalCard(p, editable))}</div>`;
      }

      if (tab === "review") {
        return h`

          <div class="sec-head mt-24"><div><h2>결재 현황</h2><div class="sec-sub">작성 → 제출 → 검토 → 승인 단계를 추적합니다.</div></div><a class="sec-link" href="#/teacher">선생님 결재함 ${icon("arrowRight")}</a></div>
          <div class="card">
            ${proposals.map((p) => {
              const idx = stepIndex(p);
              return h`
                <div class="proposal-card">
                  <div class="proposal-main">
                    <div class="row gap-8"><a class="proposal-title" href="#/dept/planning/${p.id}">${p.title}</a>${statusBadge(p)}</div>
                    <div class="proposal-sub"><span>${U.dateLabel(p.eventDate)}</span><span class="dot-sep">·</span><span>${store.user(p.ownerId)?.name}</span></div>
                    <div class="steps mt-12" style="max-width:420px">
                      ${STEPS.map((s, i) => h`
                        <div class="step ${i < idx ? "done" : i === idx ? "current" : ""}">
                          <div class="step-dot">${i < idx ? icon("check") : i + 1}</div>
                          <div class="step-label">${s.label}</div>
                        </div>`)}
                    </div>
                    ${p.feedback.length ? h`<div class="fb-inline mt-12"><b>${store.user(p.feedback[p.feedback.length - 1].byId)?.name || "선생님"}</b><span>${p.feedback[p.feedback.length - 1].text}</span></div>` : ""}
                  </div>
                  <div class="proposal-end">
                    ${p.status === "submitted" && (store.isTeacher() || store.canViewAll()) ? h`<button class="btn btn-secondary btn-sm" data-action="proposal-review" data-arg="${p.id}|approved">검토</button>` : ""}
                  </div>
                </div>`;
            })}
          </div>
        `;
      }

      return h`

        <div class="sec-head mt-24">
          <div><h2>기획서</h2><div class="sec-sub">행사 기획서를 쓰고 선생님께 결재를 올립니다.</div></div>
          <button class="btn btn-sm" data-action="proposal-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 기획서</button>
        </div>
        <div class="card">
          ${proposals.map((p) => proposalCard(p, editable))}
        </div>

        <div class="grid grid-3 mt-16">
          <div class="card card-pad">
            <div class="kicker">공식 서식</div>
            <div class="helper mt-8">행사 이름만 적으면 「프로젝트 기획안」 공식 서식으로 바로 시작합니다. 양식을 고를 필요가 없어요.</div>
            <button class="btn btn-secondary btn-sm btn-block mt-12" data-action="proposal-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 기획안</button>
          </div>
          <div class="card card-pad">
            <div class="kicker">최근 승인</div>
            <div class="stack-16 mt-8">
              ${proposals.filter((p) => p.status === "approved").slice(0, 3).map((p) => h`
                <div class="row gap-8" style="justify-content:space-between"><span style="font-size:12px">${p.title}</span><span class="badge badge-ok">승인</span></div>`)}
            </div>
          </div>
          <div class="callout">${icon("checkCircle")}<div>승인된 기획서는 <b>총무부 예산</b>·<b>문예부 포스터</b>·<b>홍보부 게시</b>와 자동으로 연결됩니다.</div></div>
        </div>
      `;
    },
  };
})();
