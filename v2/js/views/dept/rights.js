/* ============================================================
   SGMS v2 — 인권부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function statusKey(s) {
    return s === "done" ? "done" : s === "review" ? "review" : "new";
  }

  S.deptViews.rights = {
    render(tab, dept, { editable }) {
      const asks = store.state.rights.asks;
      const done = asks.filter((a) => a.status === "done");
      const filter = S.ui.askFilter || "all";

      if (tab === "moderation") {
        const posts = store.posts();
        const reported = posts.filter((p) => p.reports > 0).sort((a, b) => b.reports - a.reports);
        const reportedComments = posts.flatMap((p) =>
          p.comments.filter((c) => (c.reports || 0) > 0).map((c) => ({ ...c, postId: p.id, postBody: p.body }))
        ).sort((a, b) => b.reports - a.reports);
        const hidden = posts.filter((p) => p.hidden);
        const words = (store.state.community && store.state.community.bannedWords) || [];
        return h`

          <div class="split-main mt-16">
            <div class="stack-16">
              <section class="card">
                <div class="card-head">
                  <div><h2 class="section-title">신고된 글</h2><div class="section-desc">신고 사유와 글 내용을 확인하고 숨김·삭제·반려를 결정합니다.</div></div>
                  <span class="badge badge-warn">${reported.length}건</span>
                </div>
                <div class="card-body" style="padding-top:8px">
                  ${reported.length ? reported.map((p) => h`
                    <div class="mod-card">
                      <div class="mod-top">
                        <span class="cm-nick">${icon("user")} ${p.nick}</span>
                        <span class="badge badge-neutral">${p.category}</span>
                        <span class="badge badge-danger">신고 ${p.reports}회</span>
                        ${p.hidden ? h`<span class="badge badge-warn">숨김</span>` : ""}
                        <span class="cm-time">${U.relative(p.at)}</span>
                      </div>
                      <p class="mod-body">${p.body}</p>
                      ${p.lastReport ? h`<div class="mod-reason">마지막 신고 사유 · ${p.lastReport}</div>` : ""}
                      <div class="mod-actions">
                        ${editable ? h`
                          <button class="btn btn-secondary btn-sm" data-action="moderate" data-arg="${p.id}|dismiss">신고 반려</button>
                          <button class="btn btn-secondary btn-sm" data-action="moderate" data-arg="${p.id}|${p.hidden ? "show" : "hide"}">${p.hidden ? "다시 표시" : "숨김"}</button>
                          <button class="btn btn-danger btn-sm" data-action="moderate" data-arg="${p.id}|delete">삭제</button>` : h`<span class="faint" style="font-size:11px">읽기 전용</span>`}
                      </div>
                    </div>`) : UI.empty("checkCircle", "신고된 글이 없어요", "신고가 접수되면 이곳에 표시됩니다.")}
                </div>
              </section>

              <section class="card">
                <div class="card-head">
                  <div><h2 class="section-title">신고된 댓글</h2><div class="section-desc">신고 3회면 자동 숨김, 인권부가 최종 판단합니다.</div></div>
                  <span class="badge badge-warn">${reportedComments.length}건</span>
                </div>
                <div class="card-body" style="padding-top:8px">
                  ${reportedComments.length ? reportedComments.map((c) => h`
                    <div class="mod-card">
                      <div class="mod-top">
                        <span class="cm-nick">${icon("user")} ${c.nick}</span>
                        <span class="badge badge-danger">신고 ${c.reports}회</span>
                        ${c.hidden ? `<span class="badge badge-warn">숨김</span>` : ""}
                        <span class="cm-time">${U.relative(c.at)}</span>
                      </div>
                      <p class="mod-body">${c.body}</p>
                      <div class="mod-reason">원문 · ${c.postBody}</div>
                      ${c.lastReport ? h`<div class="mod-reason">신고 사유 · ${c.lastReport}</div>` : ""}
                      <div class="mod-actions">
                        ${editable ? h`
                          <button class="btn btn-secondary btn-sm" data-action="moderate-comment" data-arg="${c.postId}|${c.id}|dismiss">신고 반려</button>
                          <button class="btn btn-secondary btn-sm" data-action="moderate-comment" data-arg="${c.postId}|${c.id}|${c.hidden ? "show" : "hide"}">${c.hidden ? "다시 표시" : "숨김"}</button>
                          <button class="btn btn-danger btn-sm" data-action="moderate-comment" data-arg="${c.postId}|${c.id}|delete">삭제</button>` : ""}
                      </div>
                    </div>`) : UI.empty("checkCircle", "신고된 댓글이 없어요", "댓글 신고가 들어오면 이곳에 표시됩니다.")}
                </div>
              </section>

              <section class="card">
                <div class="card-head">
                  <div><h2 class="section-title">전체 글</h2><div class="section-desc">게시글 상태를 직접 관리할 수 있어요.</div></div>
                  <span class="badge badge-neutral">${posts.length}개</span>
                </div>
                <div class="table-wrap mt-8">
                  <table class="table">
                    <thead><tr><th>글</th><th>분류</th><th>신고</th><th>상태</th><th></th></tr></thead>
                    <tbody>
                      ${posts.slice(0, 8).map((p) => h`
                        <tr>
                          <td style="max-width:300px"><div class="doc-title" style="font-size:12px">${p.body}</div><div class="faint" style="font-size:10.5px">${p.nick} · ${U.relative(p.at)}</div></td>
                          <td><span class="tag-mini">${p.category}</span></td>
                          <td class="num">${p.reports || 0}</td>
                          <td>${p.hidden ? UI.badge("revision", "숨김") : UI.badge("approved", "게시중")}</td>
                          <td class="num"><button class="btn-icon" style="width:26px;height:26px" data-action="moderate" data-arg="${p.id}|${p.hidden ? "show" : "hide"}" aria-label="상태 변경">${icon(p.hidden ? "eye" : "lock")}</button></td>
                        </tr>`)}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            <div class="stack-16">
              <section class="card card-pad">
                <div class="sec-head"><h2>금칙어 관리</h2><span class="badge badge-neutral">자동 필터</span></div>
                <div class="chip-row mt-8">
                  ${words.map((w) => h`<span class="pill">${w}<button class="x-mini" data-action="banned-del" data-arg="${w}" aria-label="삭제">×</button></span>`)}
                  ${words.length === 0 ? h`<span class="faint" style="font-size:11.5px">추가한 금칙어가 없습니다. 기본 목록 ${U.PROFANITY.length}개가 적용 중이에요.</span>` : ""}
                </div>
                <div class="row gap-8 mt-12">
                  <input class="input" id="bannedWord" placeholder="추가할 금칙어" style="height:38px">
                  <button class="btn btn-secondary btn-sm" data-action="banned-add">추가</button>
                </div>
                <div class="helper mt-8">등록하면 새 글과 댓글에서 해당 단어가 자동으로 가려집니다.</div>
              </section>
              <section class="card card-pad">
                <div class="kicker">운영 원칙</div>
                <ul class="rule-list mt-8">
                  <li>신고 3회 → 자동 숨김 후 검토</li>
                  <li>개인정보가 담긴 글은 즉시 삭제</li>
                  <li>반려 시 신고 횟수를 초기화</li>
                  <li>삭제 기록은 30일간 운영 로그에 보관</li>
                </ul>
              </section>
              <div class="callout">${icon("shield")}<div>커뮤니티는 <b>인권부</b>가 운영합니다. 공식 질문·답변은 Ask 게시판을 사용하세요.</div></div>
            </div>
          </div>
        `;
      }

      if (tab === "faq") {
        const all = store.faqs();
        const q = (S.ui.faqQuery || "").trim().toLowerCase();
        const cat = S.ui.faqCat || "전체";
        const cats = ["전체", ...store.faqCategories()];
        const list = all.filter(
          (f) => (cat === "전체" || f.category === cat) &&
            (!q || (f.q + " " + (f.a || "")).toLowerCase().includes(q))
        );
        return h`
          <div class="split-main">
            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">질문과 답변</h2>
                  <div class="section-desc">저장하면 학생 화면의 인권 Ask에 그대로 보입니다.</div>
                </div>
                <button class="btn btn-sm" data-action="faq-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 FAQ</button>
              </div>
              <div class="card-body" style="padding-top:6px">
                <div class="search-bar">
                  ${icon("search")}
                  <input id="faqSearch" class="search-input" placeholder="질문·답변 검색..." value="${S.ui.faqQuery || ""}"
                    data-filter="faq" autocomplete="off" aria-label="FAQ 검색">
                </div>
                <div class="chip-row mt-12">
                  ${cats.map((c) => h`<button class="chip chip-sm ${cat === c ? "is-active" : ""}" data-action="faq-cat" data-arg="${c}">${c}${c === "전체" ? h`<span class="count">${all.length}</span>` : ""}</button>`)}
                </div>
              </div>
              <div class="faq-list">
                ${list.length ? list.map((f) => h`
                  <details class="faq">
                    <summary><span class="faq-num">${f.category || "FAQ"}</span>${f.q}</summary>
                    <p>${f.a || "답변을 준비 중이에요."}</p>
                    <div class="faq-foot">
                      <span class="faint">${f.views || 0}회 조회 · ${f.updatedAt ? U.relative(f.updatedAt) + " 수정" : "인권부 정리"}</span>
                      <span class="grow"></span>
                      ${editable ? h`
                        <button class="btn btn-secondary btn-sm" data-action="faq-edit" data-arg="${f.id}">수정</button>
                        <button class="btn btn-ghost btn-sm text-danger" data-action="faq-del" data-arg="${f.id}">삭제</button>` : ""}
                    </div>
                  </details>`)
                : h`<div style="padding:6px 18px 16px">${UI.empty("heart", "해당하는 FAQ가 없어요", q ? "다른 낱말로 찾아보세요." : "새 FAQ를 만들어 보세요.")}</div>`}
              </div>
            </section>
            <div class="stack-16">
              <section class="card card-pad">
                <div class="kicker">FAQ 분류</div>
                <div class="chip-row mt-8">
                  ${(function () {
                    const byCat = {};
                    all.forEach((f) => { const k = f.category || "기타"; byCat[k] = (byCat[k] || 0) + 1; });
                    const list = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]).slice(0, 6);
                    return list.length
                      ? list.map((k) => h`<span class="pill">${k} <b style="color:var(--brand-700)">${byCat[k]}</b></span>`)
                      : h`<span class="faint" style="font-size:11.5px">아직 올린 FAQ가 없어요</span>`;
                  })()}
                </div>
              </section>
              <section class="card card-pad">
                <div class="kicker">답변 원칙</div>
                <ul class="rule-list mt-8">
                  <li>사실을 확인한 뒤 답변</li>
                  <li>개인을 특정할 수 있는 내용은 수정</li>
                  <li>학교에 전달이 필요하면 처리 경과를 함께 안내</li>
                  <li>반복 질문은 FAQ로 승격</li>
                </ul>
              </section>
              <div class="callout">${icon("info")}<div>FAQ는 저장하는 즉시 학생 화면의 <b>인권 Ask</b>에 보입니다.</div></div>
            </div>
          </div>
        `;
      }

      const list = asks.filter((a) => filter === "all" || a.status === filter);
      return h`

        <div class="split-main mt-16">
          <section class="card">
            <div class="card-head">
              <div><h2 class="section-title">Ask 게시판</h2><div class="section-desc">학생 질문을 확인하고 답변을 남기세요.</div></div>
              <span class="badge badge-info">익명 운영</span>
            </div>
            <div style="padding:12px 18px 0">
              <div class="chip-row">
                ${[["all", "전체", asks.length], ["new", "미답변", asks.filter((a) => a.status === "new").length], ["review", "검토중", asks.filter((a) => a.status === "review").length], ["done", "완료", done.length]].map(([id, label, n]) => h`
                  <button class="chip ${filter === id ? "is-active" : ""}" data-action="ask-filter" data-arg="${id}">${label}<span class="count">${n}</span></button>`)}
              </div>
            </div>
            <div style="margin-top:6px">
              ${list.length ? list.map((a) => h`
                <article class="ask-card">
                  <div class="ask-top">
                    <span class="ask-anon">${icon("user")} ${a.anon}</span>
                    <span class="ask-tag">${a.category}</span>
                    ${UI.badge(statusKey(a.status))}
                    <span class="ask-time">${U.relative(a.createdAt)} · 공감 ${a.empathy}</span>
                  </div>
                  <div class="ask-q">${a.question}</div>
                  ${a.answer ? h`<div class="ask-a"><b>답변</b>${a.answer}</div>` : h`<div class="ask-a" style="border-color:var(--line-strong);color:var(--gray-40)">아직 답변이 없습니다.</div>`}
                  <div class="ask-foot">
                    <span class="faint" style="font-size:11px">${a.answeredAt ? U.relative(a.answeredAt) + " 답변" : "답변 대기"}</span>
                    <span class="grow"></span>
                    ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="ask-answer-open" data-arg="${a.id}">${a.answer ? "답변 수정" : "답변 작성"}</button>
                      ${a.answer ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="ask-answer-del" data-arg="${a.id}">삭제</button>` : ""}` : ""}
                  </div>
                </article>`) : UI.empty("heart", "해당하는 질문이 없어요", "필터를 바꿔 보세요.")}
            </div>
          </section>

          <div class="stack-16">
            <section class="card card-pad">
              <div class="sec-head"><h2>답변 가이드</h2></div>
              <div class="timeline">
                <div class="timeline-item"><b style="font-size:12px">1. 사실 확인</b><div class="faint" style="font-size:11.5px">담당 부서·선생님께 확인</div></div>
                <div class="timeline-item"><b style="font-size:12px">2. 초안 작성</b><div class="faint" style="font-size:11.5px">검토중 상태로 저장</div></div>
                <div class="timeline-item ok"><b style="font-size:12px">3. 게시</b><div class="faint" style="font-size:11.5px">커뮤니티에 공개</div></div>
              </div>
            </section>
            <section class="card card-pad">
              <div class="kicker">이번 주 키워드</div>
              <div class="chip-row mt-8">
                <span class="pill pill-warn">급식 줄 <b>6</b></span>
                <span class="pill">난방 <b>4</b></span>
                <span class="pill">체육관 <b>3</b></span>
                <span class="pill">교칙 <b>2</b></span>
              </div>
            </section>
            <div class="callout">${icon("info")}<div>답변은 <b>검토중</b>으로 저장한 뒤 내부 확인을 거쳐 게시하세요. 게시하면 전교생 Ask 화면에 보입니다.</div></div>
          </div>
        </div>
      `;
    },
  };
  /* ── FAQ 작성·수정 창 ─────────────────────────────── */
  S.views.faqModal = function (id) {
    const f = id ? store.faq(id) : null;
    const cats = Array.from(new Set([...store.faqCategories(), "급식", "생활", "행사", "가입", "인권"]));
    UI.modal({
      title: f ? "FAQ 수정" : "새 FAQ",
      desc: "학생이 자주 묻는 질문과 답변을 정리합니다. 저장하면 인권 Ask 화면에 바로 보입니다.",
      size: "modal-lg",
      body: h`
        <div class="field">
          <label class="label" for="fqQ">질문</label>
          <input class="input" id="fqQ" maxlength="80" value="${f?.q || ""}" placeholder="예: 급식선도 벌점 기준이 어떻게 되나요?">
        </div>
        <div class="field">
          <label class="label" for="fqA">답변</label>
          <textarea class="textarea" id="fqA" style="min-height:120px" placeholder="사실 확인한 내용만 적어 주세요.">${f?.a || ""}</textarea>
        </div>
        <div class="field">
          <label class="label" for="fqCat">분류</label>
          <input class="input" id="fqCat" list="fqCats" maxlength="10" value="${f?.category || "인권"}" placeholder="예: 급식">
          <datalist id="fqCats">${cats.map((c) => h`<option value="${c}"></option>`)}</datalist>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="faq-save" data-arg="${id || ""}">${f ? "저장" : "FAQ 올리기"}</button>`,
    });
  };
})();
