/* ============================================================
   SGMS v2 — 홍보부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 공식 채널 — 2026-12-09에 학생회가 알려 준 실제 주소.
     팔로워·구독자·영상 수는 앱이 알 수 없으므로 숫자를 적지 않고 주소만 둔다. */
  const PROMO_CH = {
    instagram: {
      handle: "@seoul.art.high",
      url: "https://www.instagram.com/seoul.art.high",
      host: "instagram.com",
    },
    youtube: {
      name: "유튜브 공식 채널",
      url: "https://youtube.com/channel/UC9siqwm_MpthRpB6rgQdb2w",
      host: "youtube.com",
    },
  };

  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const STAGES = [
    { id: "plan", label: "기획" },
    { id: "edit", label: "촬영 · 편집" },
    { id: "thumb", label: "썸네일" },
    { id: "upload", label: "업로드" },
  ];

  function postChip(p) {
    const cls = p.channel === "ig" ? "ig" : p.channel === "yt" ? "yt" : "ev";
    return h`<span class="cal-chip ${cls}" title="${p.title} · ${p.time}">${p.title}</span>`;
  }

  /* ============================================================
     문예부 포스터 — 홍보부에서 확인하고 그대로 내려받는다.
     목록은 문예부가 올린 포스터(store.state.arts.posters)를 그대로 쓴다.
     ============================================================ */
  const POSTER_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    pending: ["선생님 승인 대기", "badge-info"],
    approved: ["승인", "badge-ok"],
    final: ["승인", "badge-ok"],
    rejected: ["반려", "badge-danger"],
  };
  const posterStatusOf = (p) => POSTER_STATUS[p.status] || ["작성 중", "badge-neutral"];
  const isApprovedPoster = (p) => p.status === "approved" || p.status === "final";

  /* 작성일 — 날짜가 비어 있거나 잘못돼도 화면에 NaN이 뜨지 않게 */
  function posterDate(p) {
    const raw = p.date || String(p.createdAt || p.requestedAt || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}/.test(String(raw || "")) ? String(raw).slice(0, 10) : "";
  }
  const posterDateLabel = (p) => (posterDate(p) ? U.dateLabel(posterDate(p), true) : "날짜 미정");

  function posterShot(p) {
    if (p.image) return h`<img src="${p.image}" alt="${p.title || "포스터"} 포스터 이미지">`;
    return S.posterArt ? S.posterArt(p) : "";
  }

  function promoPosterCard(p) {
    const [label, cls] = posterStatusOf(p);
    return h`
      <article class="pp-card">
        <button class="pp-shot" type="button" data-action="poster-view" data-arg="${p.id}" aria-label="${p.title || "포스터"} 크게 보기">
          ${posterShot(p)}
        </button>
        <div class="pp-body">
          <div class="ps-top">
            <div class="ps-title">${p.title || "이름 없는 포스터"}</div>
            <span class="badge ${cls}">${label}</span>
          </div>
          <div class="pp-meta">
            <span>${p.event || "행사 미지정"}</span>
            <span class="dot-sep">·</span><span>${posterDateLabel(p)}</span>
            <span class="dot-sep">·</span><span>작성 ${store.authorText(p)}</span>
          </div>
          <div class="pp-acts">
            <button class="btn btn-sm" type="button" data-action="poster-download" data-arg="${p.id}">${icon("download")} 내려받기</button>
            <button class="btn btn-secondary btn-sm" type="button" data-action="poster-view" data-arg="${p.id}">${icon("search")} 크게 보기</button>
            ${/* 승인된 포스터를 공지로 올리는 일은 홍보부 몫 — 문예부 화면에서는 빠지고 여기에만 둔다. */ ""}
            ${isApprovedPoster(p) && (store.isCouncilMember() || store.isTeacher())
              ? h`<button class="btn btn-secondary btn-sm" type="button" data-action="poster-to-notice" data-arg="${p.id}">${icon("megaphone")} 공지로 올리기</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  function postersView() {
    const all = (store.state.arts?.posters || []).slice();
    const filter = S.ui.promoPosterFilter || "approved";
    const approved = all.filter(isApprovedPoster);
    const pending = all.filter((p) => p.status === "pending");
    const shown = (filter === "all" ? all : approved).slice().sort((a, b) => String(posterDate(b)).localeCompare(String(posterDate(a))));
    const chips = [
      { id: "approved", label: "승인된 포스터", count: approved.length },
      { id: "all", label: "전체", count: all.length },
    ];

    return h`
      <div class="sec-head">
        <div>
          <h2>문예부 포스터</h2>
          <div class="sec-sub">문예부가 만든 포스터를 확인하고 그대로 내려받아 공식 채널에 올립니다. 승인된 포스터는 공지로도 바로 올릴 수 있어요.</div>
        </div>
        <div class="row gap-6" style="flex-wrap:wrap">
          ${pending.length ? h`<span class="badge badge-info">승인 대기 ${pending.length}장</span>` : ""}
          ${store.canViewAll() ? h`<a class="sec-link" href="#/dept/arts/posters">문예부 포스터 화면 ${icon("chevronRight")}</a>` : ""}
        </div>
      </div>

      <div class="chip-row" style="margin-bottom:14px">
        ${chips.map((c) => h`
          <button class="chip chip-sm ${filter === c.id ? "is-active" : ""}" data-action="promo-poster-filter" data-arg="${c.id}">
            ${c.label}<span class="count">${c.count}</span>
          </button>`)}
      </div>

      ${shown.length
        ? h`<div class="pp-grid">${shown.map(promoPosterCard)}</div>`
        : h`<div class="card card-pad">${UI.empty(
            "palette",
            filter === "all" ? "아직 문예부 포스터가 없어요" : all.length ? "승인된 포스터가 아직 없어요" : "아직 문예부 포스터가 없어요",
            filter === "all"
              ? "문예부가 포스터를 올리면 여기에서 바로 내려받을 수 있어요."
              : all.length
                ? "문예부 포스터가 선생님 승인을 받으면 여기에 표시됩니다. “전체”에서 검토 중인 포스터도 볼 수 있어요."
                : "문예부가 행사 포스터를 올리면 여기에서 바로 내려받을 수 있어요.",
            all.length && filter !== "all" ? `<button class="btn btn-secondary" data-action="promo-poster-filter" data-arg="all">전체 포스터 보기</button>` : ""
          )}</div>`}

      <p class="app-foot-note" style="margin-top:14px">${icon("shield")}내려받은 포스터는 공식 인스타그램·유튜브 게시에만 씁니다. 최종안은 문예부·선생님 승인을 받은 파일입니다.</p>`;
  }

  S.deptViews.promo = {
    render(tab, dept, { editable }) {
      const st = store.state.promo;
      const posts = st.posts;
      const now = new Date();

      if (tab === "posters") return postersView();

      if (tab === "compose") {
        const recent = (store.state.studentNotices || [])
          .filter((n) => !n.deptId || n.deptId === "promo")
          .slice(0, 5);
        /* 작성 화면을 그릴 때 첨부 초안을 새로 시작한다(다른 화면에서 붙인 사진이 남지 않게). */
        if (S.notice) S.notice.reset("pc", []);
        return h`
          <div class="split-even">
            <section class="card card-pad">
              <div class="sec-head">
                <div><h2>공지 · 홍보 작성</h2><div class="sec-sub">올리면 공지사항 맨 위에 나타나고, 중요로 고정하면 학생 홈 배너에도 먼저 보여요.</div></div>
              </div>
              <div class="field">
                <label class="label" for="pcTitle">제목</label>
                <input class="input" id="pcTitle" maxlength="60" placeholder="예: 12월 학생회 정기회의 안내" ${editable ? "" : "disabled"}>
              </div>
              <div class="field">
                <label class="label" for="pcBody">본문</label>
                <textarea class="textarea" id="pcBody" style="min-height:120px" placeholder="일시 · 장소 · 준비물을 학생이 읽기 쉽게 적어 주세요." ${editable ? "" : "disabled"}></textarea>
              </div>
              ${S.notice ? S.notice.field("pc") : ""}
              <div class="field-row">
                <div class="field">
                  <label class="label" for="pcType">종류</label>
                  <select class="select" id="pcType" ${editable ? "" : "disabled"}>
                    <option value="공지">공지</option><option value="홍보">홍보</option><option value="행사">행사</option>
                  </select>
                </div>
                <div class="field" style="justify-content:flex-end">
                  <label class="check" style="margin-top:22px"><input type="checkbox" id="pcPin" ${editable ? "" : "disabled"}> 중요 공지로 고정</label>
                </div>
              </div>
              <button class="btn btn-block mt-8" data-action="promo-notice-create" ${editable ? "" : "disabled"}>${icon("megaphone")} 게시하기</button>
              <p class="helper mt-8">학생회 임원·선생님이 올린 공지는 공지사항과 학생 홈에 바로 반영됩니다.</p>
            </section>

            <section class="card card-pad">
              <div class="sec-head"><h2>최근 게시</h2><a class="sec-link" href="#/notices">공지사항 ${icon("chevronRight")}</a></div>
              <div class="stack-12 mt-8">
                ${recent.length ? recent.map((n) => h`
                  <div class="pn-item">
                    <button class="pn-row" data-action="notice-view" data-arg="${n.id}">
                      <span class="pn-main">
                        <span class="pn-title">${n.pinned ? icon("pin") : ""} ${n.title}</span>
                        <span class="pn-sub">${n.type || "공지"} · ${U.relative(n.date)}${n.updatedAt ? " · 수정됨" : ""}</span>
                      </span>
                      ${n.pinned ? h`<span class="badge badge-info">중요</span>` : ""}
                    </button>
                    ${store.canEditNotice(n) ? h`
                      <button class="btn-icon pn-edit" data-action="notice-edit" data-arg="${n.id}" aria-label="공지 수정" title="수정">${icon("edit")}</button>
                      <button class="btn-icon pn-edit" data-action="notice-del" data-arg="${n.id}" aria-label="공지 삭제" title="삭제">${icon("trash")}</button>` : ""}
                  </div>`) : h`<p class="faint" style="font-size:12px">아직 게시한 공지가 없어요.</p>`}
              </div>
              <div class="callout mt-16">${icon("info")}<div>인스타그램·유튜브 게시는 <b>공식 채널 · 링크</b>에서 게시 요청과 함께 관리합니다.</div></div>
            </section>
          </div>`;
      }

      if (tab === "requests") {
        return h`

          <div class="sec-head mt-24">
            <div><h2>부서 게시 요청</h2><div class="sec-sub">문구 · 이미지 · 희망일을 확인하고 게시 완료까지 추적합니다.</div></div>
            <span class="badge badge-neutral">${st.requests.length}건</span>
          </div>
          <div class="grid grid-2">
            ${st.requests.map((r) => {
              const from = store.dept(r.deptId);
              return h`
                <article class="request-card" data-dept="${r.deptId}">
                  <div class="request-head">
                    <div>
                      <div class="request-title">${r.title}</div>
                      <div class="row gap-6 mt-4">${from ? UI.deptChip(from) : ""}<span class="faint" style="font-size:10.5px">${U.dday(r.date)} 희망</span></div>
                    </div>
                    ${UI.badge(r.status === "published" ? "published" : r.status === "working" ? "working" : "planned")}
                  </div>
                  <p class="muted" style="font-size:12px;line-height:1.65;margin-top:9px">${r.copy}</p>
                  <div class="request-meta">
                    <div>이미지 <b>${r.image}</b></div>
                    <div>담당 <b>${store.user(r.ownerId)?.name || "—"}</b></div>
                    <div>희망일 <b>${U.dateLabel(r.date)}</b></div>
                  </div>
                  <div class="row gap-8 mt-12">
                    <button class="btn btn-secondary btn-sm" data-action="promo-req-advance" data-arg="${r.id}" ${editable ? "" : "disabled"}>
                      ${r.status === "planned" ? "제작 시작" : r.status === "working" ? "게시 완료" : "완료됨"}
                    </button>
                    <a class="sec-link" href="#/messages/dept-promo">채널에서 논의 ${icon("arrowRight")}</a>
                  </div>
                </article>`;
            })}
          </div>
        `;
      }

      if (tab === "youtube") {
        return h`
          <div class="grid grid-2">
            <a class="channel-card" href="${PROMO_CH.instagram.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.instagram.url}">
              <span class="channel-ic ig">${icon("instagram")}</span>
              <div class="m"><div class="n">${PROMO_CH.instagram.handle}</div><div class="s">인스타그램 · ${PROMO_CH.instagram.host}</div></div>
              <span class="channel-go">열기${icon("external")}</span>
            </a>
            <a class="channel-card" href="${PROMO_CH.youtube.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.youtube.url}">
              <span class="channel-ic yt">${icon("youtube")}</span>
              <div class="m"><div class="n">${PROMO_CH.youtube.name}</div><div class="s">유튜브 · ${PROMO_CH.youtube.host}</div></div>
              <span class="channel-go">열기${icon("external")}</span>
            </a>
          </div>

          <div class="sec-head mt-24">
            <div><h2>영상 제작 파이프라인</h2><div class="sec-sub">기획 → 촬영·편집 → 썸네일 → 업로드</div></div>
            <button class="btn btn-secondary btn-sm" data-action="promo-add-video">${icon("plus")} 영상 추가</button>
          </div>
          <div class="kanban">
            ${STAGES.map((stage) => {
              const items = st.videos.filter((v) => v.stage === stage.id);
              return h`
                <div class="kanban-col">
                  <div class="kanban-head">
                    <span class="kanban-title"><span class="dot"></span>${stage.label}</span>
                    <span class="kanban-count">${items.length}</span>
                  </div>
                  ${items.map((v) => {
                    const owner = store.user(v.ownerId);
                    const late = new Date(v.due) < U.startOfDay(new Date());
                    return h`
                      <div class="kanban-card">
                        <div class="t">${v.title}</div>
                        <div class="meta">
                          <span class="due ${late ? "late" : ""}">${icon("clock")} ${U.dday(v.due)}</span>
                          ${UI.avatar(owner, "avatar-xs")}
                        </div>
                        ${editable && stage.id !== "upload" ? h`<button class="btn btn-ghost btn-sm mt-8" style="width:100%;height:26px;font-size:11px" data-action="promo-video-advance" data-arg="${v.id}">다음 단계로 →</button>` : ""}
                      </div>`;
                  })}
                  ${items.length === 0 ? h`<div class="faint" style="font-size:11px;text-align:center;padding:12px 0">비어 있음</div>` : ""}
                </div>`;
            })}
          </div>

          <div class="grid grid-2 mt-16">
            <div class="card card-pad">
              <div class="sec-head"><h2>이번 달 업로드</h2><span class="badge badge-info">${now.getMonth() + 1}월</span></div>
              <div class="stack-16">
                ${posts.filter((p) => p.channel === "yt").slice(0, 4).map((p) => h`
                  <div class="row gap-10" style="justify-content:space-between">
                    <div class="row gap-8"><span class="notice-type">${p.kind}</span><span style="font-size:12.5px">${p.title}</span></div>
                    <span class="faint" style="font-size:11px">${U.dateLabel(p.date)}</span>
                  </div>`)}
              </div>
            </div>
            <div class="callout callout-muted">${icon("youtube")}<div>학생회 공용 Google 계정으로 채널을 운영합니다. 업로드 권한은 홍보부장과 부서원 2명에게만 부여합니다.</div></div>
          </div>
        `;
      }

      /* 캘린더 */
      const base = S.ui.promoMonth || { year: now.getFullYear(), month: now.getMonth() };
      const cells = U.monthMatrix(base.year, base.month);
      const channel = S.ui.promoChannel || "all";
      const visible = posts.filter((p) => channel === "all" || p.channel === channel);
      const postsOn = (ymd) => visible.filter((p) => p.date === ymd);
      const weekPosts = visible.filter((p) => {
        const d = new Date(p.date);
        const diff = Math.round((U.startOfDay(d) - U.startOfDay(now)) / U.DAY);
        return diff >= -1 && diff <= 7;
      });

      return h`
        <div class="split-main">
          <section class="card" style="padding:16px">
            <div class="cal-toolbar">
              <div class="row gap-8">
                <button class="icon-btn" data-action="promo-month" data-arg="-1" aria-label="이전 달">${icon("chevronLeft")}</button>
                <h2 class="cal-title">${base.year}년 ${base.month + 1}월</h2>
                <button class="icon-btn" data-action="promo-month" data-arg="1" aria-label="다음 달">${icon("chevronRight")}</button>
              </div>
              <div class="chip-row">
                ${[["all", "전체"], ["ig", "인스타"], ["yt", "유튜브"]].map(([id, label]) => h`
                  <button class="chip chip-sm ${channel === id ? "is-active" : ""}" data-action="promo-channel" data-arg="${id}">${label}</button>`)}
              </div>
            </div>
            <div class="cal">
              <div class="cal-head">${DOW.map((d, i) => h`<div class="cal-dow ${i === 0 ? "sun" : ""}">${d}</div>`)}</div>
              <div class="cal-grid">
                ${cells.map(({ date, inMonth }) => {
                  const ymd = U.ymd(date);
                  const list = postsOn(ymd);
                  return h`
                    <div class="cal-cell ${inMonth ? "" : "out"} ${ymd === U.ymd(now) ? "today" : ""}">
                      <div class="cal-n"><span>${date.getDate()}</span></div>
                      <div class="cal-items">
                        ${list.slice(0, 2).map(postChip)}
                        ${list.length > 2 ? h`<span class="cal-more">+${list.length - 2}</span>` : ""}
                      </div>
                    </div>`;
                })}
              </div>
            </div>
            <div class="cal-legend">
              <span><i class="lg-ig"></i>인스타그램</span><span><i class="lg-yt"></i>유튜브</span><span><i class="lg-ev"></i>행사</span>
            </div>
          </section>

          <div class="stack-16">
            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">이번 주 콘텐츠</h2><div class="section-desc">${weekPosts.length}건 예정</div></div>
                <button class="btn btn-secondary btn-sm" data-action="promo-add-post">${icon("plus")} 추가</button>
              </div>
              <div class="card-body" style="padding-top:6px">
                ${weekPosts.length ? weekPosts.map((p) => h`
                  <div class="content-row">
                    <span class="content-date"><b>${new Date(p.date).getDate()}</b><span>${new Date(p.date).getMonth() + 1}월</span></span>
                    <div class="grow">
                      <div style="font-size:12.5px;font-weight:600">${p.title}</div>
                      <div class="faint" style="font-size:10.5px">${p.kind} · ${p.time} · ${store.user(p.ownerId)?.name || ""}</div>
                    </div>
                    ${UI.badge(p.status === "published" ? "published" : p.status === "working" ? "working" : "planned")}
                    <button class="btn-icon" style="width:26px;height:26px" data-action="promo-post-del" data-arg="${p.id}" aria-label="${p.title} 삭제" title="삭제">${icon("trash")}</button>
                  </div>`) : UI.empty("calendar", "이번 주 콘텐츠가 없어요")}
              </div>
            </section>

            <section class="card card-pad">
              <div class="kicker">채널 현황</div>
              <div class="mt-8">
                <a class="ch-link" href="${PROMO_CH.instagram.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.instagram.url}">
                  <span class="ch-ic ig">${icon("instagram")}</span>
                  <div class="ch-m"><div class="ch-n">${PROMO_CH.instagram.handle}</div><div class="ch-s">인스타그램</div></div>
                  ${icon("external")}
                </a>
                <a class="ch-link" href="${PROMO_CH.youtube.url}" target="_blank" rel="noopener noreferrer" title="${PROMO_CH.youtube.url}">
                  <span class="ch-ic yt">${icon("youtube")}</span>
                  <div class="ch-m"><div class="ch-n">${PROMO_CH.youtube.name}</div><div class="ch-s">${PROMO_CH.youtube.host}</div></div>
                  ${icon("external")}
                </a>
                <div class="ch-div"></div>
                ${UI.kv("이번 주 게시", weekPosts.length ? weekPosts.length + "건 예정" : "예정 없음")}
              </div>
              <a class="btn btn-secondary btn-sm btn-block mt-12" href="#/dept/promo/channels">유튜브 제작 보기</a>
            </section>
            <div class="callout">${icon("instagram")}<div>게시 전 <b>교내 행사 사진 사용 동의</b>를 확인해 주세요. 얼굴이 나온 사진은 동의 받은 것만 사용합니다.</div></div>
          </div>
        </div>
      `;
    },
  };
})();
