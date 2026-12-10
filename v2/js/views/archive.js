/* ============================================================
   SGMS v2 — 아카이브
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const TYPE = {
    doc: { label: "문서", icon: "doc", cls: "doc" },
    img: { label: "이미지", icon: "image", cls: "img" },
    sheet: { label: "시트", icon: "sheet", cls: "sheet" },
    video: { label: "영상", icon: "video", cls: "video" },
  };

  S.views.archive = function () {
    const me = store.me();
    if (!me) {
      return h`${UI.pageHead({ eyebrow: "학생회", title: "아카이브", sub: "연도·부서·행사별 자료를 모아 둡니다." })}
        <div class="card card-pad">${UI.empty("lock", "학생회 로그인이 필요해요", "아카이브는 학생회 임원과 선생님만 열람할 수 있습니다.", `<a class="btn btn-secondary" href="#/login">로그인</a>`)}</div>`;
    }
    if (me.status !== "approved") return S.views.pendingScreen();

    const f = S.ui.archiveFilters || (S.ui.archiveFilters = { year: "all", dept: "all", type: "all", q: "" });
    const st = store.state;
    const years = [2026, 2025, 2024];
    const docs = st.archive;
    const filtered = docs.filter((d) => {
      if (f.year !== "all" && d.year !== Number(f.year)) return false;
      if (f.dept !== "all" && d.deptId !== f.dept) return false;
      if (f.type !== "all" && d.type !== f.type) return false;
      if (f.q) {
        const q = f.q.toLowerCase();
        if (!(d.title + " " + d.event).toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const yearReadOnly = f.year !== "all" && Number(f.year) < st.meta.currentYear;
    const countOf = (fn) => docs.filter(fn).length;

    return h`
      ${UI.pageHead({
        eyebrow: "학생회 워크스페이스",
        title: "아카이브",
        sub: "기획서·예산표·포스터·영상을 행사와 연도별로 모아 둡니다. 새 학년도에는 읽기 전용으로 보관됩니다.",
        actions: h`
          ${UI.yearSwitcher()}
          <button class="btn btn-secondary btn-sm" data-action="archive-upload">${icon("upload")} 자료 올리기</button>`,
      })}

      ${yearReadOnly ? h`<div class="readonly-bar">${icon("lock")}<div>${f.year}학년도 기록은 읽기 전용 아카이브입니다. 새 자료는 지금 학년도(${store.state.meta.currentYear}학년도)에만 올릴 수 있어요.</div></div>` : ""}

      <div class="split-side">
        <div class="stack-16">
          <section class="card card-pad">
            <div class="kicker">학년도</div>
            <div class="facet-list mt-8">
              ${[["all", "전체 연도", docs.length], ...years.map((y) => [String(y), y + "학년도", countOf((d) => d.year === y)])].map(([id, label, n]) => h`
                <button class="facet ${f.year === id ? "is-active" : ""}" data-action="archive-year" data-arg="${id}">
                  ${label}<span class="n">${n}</span>
                </button>`)}
            </div>
          </section>
          <section class="card card-pad">
            <div class="kicker">부서</div>
            <div class="facet-list mt-8">
              <button class="facet ${f.dept === "all" ? "is-active" : ""}" data-action="archive-dept" data-arg="all">전체 부서<span class="n">${docs.length}</span></button>
              ${st.departments.map((d) => h`
                <button class="facet ${f.dept === d.id ? "is-active" : ""}" data-action="archive-dept" data-arg="${d.id}" data-dept="${d.id}">
                  <span class="dot"></span>${d.name}<span class="n">${countOf((x) => x.deptId === d.id)}</span>
                </button>`)}
            </div>
          </section>
          <section class="card card-pad">
            <div class="kicker">유형</div>
            <div class="facet-list mt-8">
              ${[["all", "전체"], ...Object.entries(TYPE).map(([k, v]) => [k, v.label])].map(([id, label]) => h`
                <button class="facet ${f.type === id ? "is-active" : ""}" data-action="archive-type" data-arg="${id}">
                  ${label}<span class="n">${id === "all" ? docs.length : countOf((d) => d.type === id)}</span>
                </button>`)}
            </div>
          </section>
        </div>

        <div class="stack-16">
          <div class="row gap-8" style="flex-wrap:wrap">
            <div class="input-wrap" style="flex:1;min-width:200px">
              <span class="input-icon">${icon("search")}</span>
              <input class="input" id="archiveSearch" placeholder="파일 이름 · 행사 검색" value="${f.q || ""}" data-filter="archive">
            </div>
            <span class="badge badge-neutral">${filtered.length}개 파일</span>
            <div class="seg">
              <button class="is-active">격자</button>
              <button data-action="archive-list">목록</button>
            </div>
          </div>

          <div class="doc-grid">
            ${filtered.map((d) => {
              const t = TYPE[d.type] || TYPE.doc;
              const dept = store.dept(d.deptId);
              return h`
                <article class="doc-card">
                  <div class="doc-thumb ${t.cls}">${icon(t.icon)}</div>
                  <div class="doc-info">
                    <div class="doc-title">${d.title}</div>
                    <div class="doc-meta">
                      ${dept ? h`<span class="badge badge-dept" data-dept="${dept.id}" style="height:18px;padding:0 5px;font-size:9.5px">${dept.name}</span>` : ""}
                      <span>${d.event}</span><span class="dot-sep">·</span><span>${U.dateLabel(d.date)}</span>
                    </div>
                    <div class="doc-meta">
                      <span>${d.size}</span><span class="dot-sep">·</span><span>${store.user(d.ownerId)?.name || ""}</span>
                      <span class="doc-actions">
                        ${S.archiveHasDownload && S.archiveHasDownload(d) ? h`<button class="btn-icon" style="width:26px;height:26px" data-action="archive-download" data-arg="${d.id}" aria-label="내려받기">${icon("download")}</button>` : h`<span class="faint" style="font-size:10px">파일 없음</span>`}
                        <button class="btn-icon" style="width:26px;height:26px" data-action="archive-info" data-arg="${d.id}" aria-label="정보">${icon("more")}</button>
                      </span>
                    </div>
                  </div>
                </article>`;
            })}
          </div>
          ${filtered.length === 0 ? h`<div class="card card-pad">${UI.empty("folder", "조건에 맞는 파일이 없어요", "학년도나 검색어를 바꿔 보세요. 새 파일은 부서에서 올립니다.")}</div>` : ""}
          <div class="callout">${icon("folder")}<div>파일은 <b>행사 → 연도 → 부서</b> 순서로 자동 정리됩니다. 학년도가 바뀌면 이전 기록은 읽기 전용으로 잠깁니다.</div></div>
        </div>
      </div>
    `;
  };

  S.views.archiveInfoModal = function (id) {
    const d = store.state.archive.find((x) => x.id === id);
    if (!d) return;
    const dept = store.dept(d.deptId);
    UI.modal({
      title: d.title,
      desc: `${d.event} · ${U.dateLabel(d.date)}`,
      body: h`
        <div class="doc-card" style="border:0;padding:0">
          <div class="doc-thumb ${TYPE[d.type]?.cls}" style="width:64px;height:78px">${icon(TYPE[d.type]?.icon || "doc")}</div>
          <div class="doc-info">
            <div class="mt-4">${UI.kv("유형", TYPE[d.type]?.label)}${UI.kv("부서", dept?.name || "공통")}${UI.kv("크기", d.size)}${UI.kv("올린 사람", store.user(d.ownerId)?.name || "—")}${UI.kv("학년도", d.year + "학년도")}</div>
          </div>
        </div>
        <div class="callout mt-16">${icon("lock")}<div>다운로드 기록은 학생회 운영 로그에 남습니다.</div></div>
        ${S.archiveHasDownload && S.archiveHasDownload(d) ? "" : h`<div class="callout mt-12">${icon("info")}<div>이 기록에는 내려받을 파일이 없어요. 자료 정보만 아카이브에 남아 있습니다.</div></div>`}`,
      footer: h`
        ${store.canRemoveArchive(d) ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="archive-del" data-arg="${id}">${icon("trash")} 삭제</button>` : ""}
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>${S.archiveHasDownload && S.archiveHasDownload(d) ? h`<button class="btn" data-action="archive-download" data-arg="${id}">${icon("download")} 내려받기</button>` : ""}`,
    });
  };
})();
