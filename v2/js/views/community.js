/* ============================================================
   SGMS v2 — 커뮤니티 (익명 게시판)
   목록: 검색 · 글쓰기 · 카드 목록 / 상세: 본문 · 댓글 · 하단 댓글 바
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const CATS = ["전체", "자유", "질문", "정보"];

  function titleOf(p) {
    const t = String(p.title || "").trim();
    if (t) return t;
    /* 제목 없이 저장된 예전 글도 빈 카드로 보이지 않게 첫 줄을 제목처럼 쓴다. */
    const first = String(p.body || "").split("\n")[0].trim();
    return first.slice(0, 44) || "제목 없음";
  }

  function previewOf(p) {
    const body = String(p.body || "").replace(/\s+/g, " ").trim();
    const title = titleOf(p);
    const rest = body.startsWith(title) ? body.slice(title.length).replace(/^[\s?!.,·…~]+/, "").trim() : body;
    return (rest || body).slice(0, 70);
  }

  function countComments(p) {
    return (p.comments || []).filter((c) => !c.hidden).length;
  }

  function canModerate() {
    return store.canModerate();
  }

  function postCard(p) {
    const mine = store.isMyPost(p);
    const bookmarked = store.postBookmarked(p);
    return h`
      <article class="post-card ${p.hidden ? "is-review" : ""}" data-action="community-open" data-arg="${p.id}" role="button" tabindex="0">
        <div class="pc-top">
          <span class="pc-cat"><b>${p.category}</b> · ${mine ? "내 글" : "익명"}</span>
          <button class="pc-book ${bookmarked ? "is-on" : ""}" data-action="community-bookmark" data-arg="${p.id}"
            aria-label="북마크" aria-pressed="${bookmarked ? "true" : "false"}">${icon("bookmark")}</button>
        </div>
        <h3 class="pc-title">${titleOf(p)}</h3>
        ${previewOf(p) ? h`<p class="pc-ex">${previewOf(p)}</p>` : ""}
        ${p.hidden ? h`<span class="pc-review">신고 누적으로 검토 중</span>` : ""}
        <div class="pc-foot">
          <span class="pc-stat">${icon("eye")}${p.views || 0}</span>
          <span class="pc-stat">${icon("chat")}${countComments(p)}</span>
          <span class="pc-stat ${store.postLiked(p) ? "is-liked" : ""}">${icon("heart")}${p.likes}</span>
          <span class="pc-time">${U.relative(p.at)}</span>
        </div>
      </article>`;
  }

  /* ============================================================
     목록
     ============================================================ */
  S.views.community = function () {
    /* 커뮤니티는 승인된 재학생만 쓰는 공간이다(게스트도 열람 불가).
       승인 대기·가입 거부·비로그인은 상태별 안내로 막는다. */
    const gate = S.views.approvedGate({ title: "커뮤니티" });
    if (gate != null) return gate;
    const cat = S.ui.communityCat || "전체";
    const q = (S.ui.communityQuery || "").trim().toLowerCase();
    const all = store.visiblePosts();
    const list = all
      .filter((p) => cat === "전체" || p.category === cat)
      .filter((p) => !q || (titleOf(p) + " " + p.body).toLowerCase().includes(q));

    return h`
      <div class="app-screen">
        <div class="app-bar">
          <div class="app-bar-main">
            <h1 class="app-bar-title">커뮤니티</h1>
            <span class="app-bar-sub">이름 없이 이야기해요</span>
          </div>
          <button class="pill-btn" data-action="community-compose">${icon("pen")} 글쓰기</button>
        </div>

        <div class="search-bar">
          ${icon("search")}
          <input id="cmSearch" class="search-input" placeholder="게시글 검색..." value="${S.ui.communityQuery || ""}"
            autocomplete="off" data-filter="community" aria-label="게시글 검색">
        </div>

        <div class="chip-row cm-chips">
          ${CATS.map((c) => h`<button class="chip chip-sm ${cat === c ? "is-active" : ""}" data-action="community-cat" data-arg="${c}">
            ${c}${c === "전체" ? h`<span class="count">${all.length}</span>` : ""}</button>`)}
        </div>

        <div class="post-list">
          ${list.length
            ? list.map(postCard)
            : h`<div class="card card-pad">${UI.empty("chat", q ? "검색 결과가 없어요" : "아직 글이 없어요", q ? "다른 낱말로 찾아보세요." : "첫 번째 이야기를 남겨보세요.")}</div>`}
        </div>

        <p class="app-foot-note">${icon("shield")}신고 3회면 인권부 검토로 넘어가요. 개인정보·욕설은 자동으로 가려집니다.</p>
      </div>`;
  };

  /* ============================================================
     상세
     ============================================================ */
  S.views.communityPost = function (id) {
    /* 글 상세(댓글·좋아요·신고)도 승인된 재학생만. */
    const gate = S.views.approvedGate({ title: "커뮤니티" });
    if (gate != null) return gate;
    const p = store.post(id);
    if (!p) {
      return h`${UI.pageHead({ title: "글을 찾을 수 없어요" })}
        <div class="card card-pad">${UI.empty("chat", "삭제되었거나 숨겨진 글이에요", "목록으로 돌아가 다시 확인해 주세요.", `<a class="btn btn-secondary" href="#/community">커뮤니티로</a>`)}</div>`;
    }
    const comments = (p.comments || []).filter((c) => !c.hidden);
    const moderation = canModerate();
    const anon = S.ui.commentAnon !== false;
    const mine = store.isMyPost(p);
    const bookmarked = store.postBookmarked(p);
    const liked = store.postLiked(p);

    return h`
      <div class="app-screen post-detail">
        <div class="pd-bar">
          <a class="pd-back" href="#/community">${icon("chevronLeft")} 뒤로가기</a>
          <div class="pd-acts">
            <button class="pd-act ${bookmarked ? "is-on" : ""}" data-action="community-bookmark" data-arg="${p.id}" aria-label="북마크">${icon("bookmark")}</button>
            <button class="pd-act" data-action="community-hide" data-arg="${p.id}">숨기기</button>
            ${store.canDeletePost(p) ? h`<button class="pd-act danger" data-action="community-delete" data-arg="${p.id}">삭제</button>` : ""}
            <button class="pd-act danger" data-action="community-report" data-arg="${p.id}">신고하기</button>
            <button class="pd-act danger" data-action="community-block" data-arg="${p.id}">차단</button>
          </div>
        </div>

        <div class="pd-cat">${p.category}${mine ? " · 내 글" : ""}</div>
        <h1 class="pd-title">${titleOf(p)}</h1>
        <div class="pd-meta">${mine ? "내가 쓴 글" : "익명"} · ${p.views || 0} 조회 · ${U.dateLabel(p.at, true)} ${U.timeLabel(p.at)}</div>

        <div class="pd-body">${p.body || "가려진 내용이 있어 본문을 보여 드릴 수 없어요."}</div>

        <button class="like-pill ${liked ? "is-on" : ""}" data-action="community-like" data-arg="${p.id}">
          ${icon("heart")} 좋아요 ${p.likes}
        </button>

        ${moderation ? h`
          <div class="pd-mod">
            <span class="pd-mod-label">${icon("shield")}인권부 도구</span>
            <button class="btn btn-ghost btn-sm" data-action="moderate" data-arg="${p.id}|hide">숨김</button>
            <button class="btn btn-ghost btn-sm" data-action="moderate" data-arg="${p.id}|delete">삭제</button>
            ${p.reports ? h`<span class="faint" style="font-size:11px">신고 ${p.reports}회${p.lastReport ? " · " + p.lastReport : ""}</span>` : ""}
          </div>` : ""}

        <div class="pd-divider"></div>
        <h2 class="pd-comments-head">댓글 ${comments.length}</h2>

        <div class="cm-list">
          ${comments.length ? comments.map((c) => h`
            <div class="cm-row">
              <div class="cm-row-head">
                <b>${c.nick}</b>
                <span class="cm-row-time">${U.dateLabel(c.at, true)} ${U.timeLabel(c.at)}</span>
                <span class="cm-row-acts">
                  <button data-action="comment-hide" data-arg="${p.id}|${c.id}">숨기기</button>
                  <button data-action="comment-report" data-arg="${p.id}|${c.id}">신고</button>
                  <button data-action="comment-block" data-arg="${p.id}|${c.id}" class="danger">차단</button>
                </span>
              </div>
              <p class="cm-row-body">${c.body}</p>
              <button class="cm-reply" data-action="comment-reply" data-arg="${p.id}|${c.nick}">${icon("chat")} 답글 쓰기</button>
            </div>`) : h`<p class="cm-empty">첫 댓글을 남겨보세요.</p>`}
        </div>

        <div class="comment-bar">
          <label class="anon-switch ${anon ? "" : "is-off"}" title="${anon ? "익명으로 남기기" : "이름을 보여 주고 남기기"}">
            <input type="checkbox" id="cmAnon" ${anon ? "checked" : ""}>
            <span class="as-track"><span class="as-knob"></span></span>
            <span class="as-label">${anon ? "익명으로 남기기" : `${store.me()?.name || "내 이름"} · 이름 보이기`}</span>
          </label>
          <input class="comment-input" id="commentBody" maxlength="200" placeholder="댓글을 입력하세요..." autocomplete="off">
          <button class="btn btn-sm comment-send" data-action="comment-submit" data-arg="${p.id}">등록</button>
        </div>
      </div>`;
  };

  /* ============================================================
     글쓰기 모달
     ============================================================ */
  S.views.communityCompose = function () {
    UI.modal({
      title: "글쓰기",
      desc: "이름 없이 올라갑니다. 개인정보·욕설은 자동으로 가려져요.",
      body: h`
        <div class="chip-row">
          ${["자유", "질문", "정보"].map((c) => h`<button class="chip chip-sm ${S.ui.communityWriteCat === c ? "is-active" : ""}" data-action="community-write-cat" data-arg="${c}">${c}</button>`)}
        </div>
        <div class="field mt-12">
          <label class="label" for="cmTitle">제목</label>
          <input class="input" id="cmTitle" maxlength="60" placeholder="예: 금요일 5교시 시간표 바뀐 것 같은데 아는 사람?" autocomplete="off">
        </div>
        <div class="field">
          <label class="label" for="cmBody">내용</label>
          <textarea class="textarea" id="cmBody" maxlength="400" style="min-height:120px" placeholder="하고 싶은 이야기를 적어 주세요."></textarea>
          <div class="helper"><span id="cmCount">0</span>/400자 · 신고 3회면 인권부 검토로 넘어가요.</div>
        </div>`,
      footer: h`<button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="community-post">올리기</button>`,
    });
  };

  S.views.commentModal = function (postId) {
    const p = store.post(postId);
    if (!p) return;
    S.router.go("community/" + postId);
  };
})();
