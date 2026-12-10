/* ============================================================
   SGMS v2 — 문예부 (포스터 아트는 SVG로 생성)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function esc(s) {
    return U.esc(s);
  }

  function posterArt(p) {
    const d = new Date(p.date);
    const dateTxt = `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`;
    const words = (p.title || "").split(" ");
    const t1 = esc(words.slice(0, Math.ceil(words.length / 2)).join(" "));
    const t2 = esc(words.slice(Math.ceil(words.length / 2)).join(" "));
    const W = 300, H = 400;

    if (p.variant === 1) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#efece2"/>
          <circle cx="232" cy="106" r="74" fill="#8a3f3b" opacity=".92"/>
          <circle cx="232" cy="106" r="92" fill="none" stroke="#32387a" stroke-width="1"/>
          <path d="M0 320 L300 230" stroke="#32387a" stroke-width="1.2"/>
          <text x="24" y="40" font-size="9" letter-spacing="2.4" fill="#32387a" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
          <text x="24" y="58" font-size="7.5" letter-spacing="2" fill="#595b60" font-family="Pretendard, sans-serif">2026 · STUDENT COUNCIL</text>
          <text x="22" y="176" font-size="46" font-weight="800" fill="#32387a" letter-spacing="-2" font-family="Pretendard, sans-serif">${t1}</text>
          <text x="22" y="222" font-size="46" font-weight="800" fill="#32387a" letter-spacing="-2" font-family="Pretendard, sans-serif">${t2}</text>
          <text x="24" y="262" font-size="11" fill="#8a3f3b" font-weight="700" font-family="Pretendard, sans-serif">12.14 SUN · 09:00</text>
          <text x="24" y="278" font-size="8.5" fill="#595b60" font-family="Pretendard, sans-serif">운동장 · 체육관</text>
          <rect x="24" y="296" width="46" height="1" fill="#32387a"/>
          <text x="24" y="318" font-size="7.5" fill="#595b60" font-family="Pretendard, sans-serif">종목 신청은 12.11까지 · 학생회 체육부</text>
          <text x="24" y="372" font-size="7" letter-spacing="1" fill="#9ea2aa" font-family="Pretendard, sans-serif">서울미술고등학교+</text>
        </svg>`;
    }
    if (p.variant === 2) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#23285c"/>
          <circle cx="150" cy="188" r="118" fill="none" stroke="#c9b98f" stroke-width=".7" opacity=".7"/>
          <circle cx="150" cy="188" r="96" fill="none" stroke="#c9b98f" stroke-width=".5" opacity=".5"/>
          <circle cx="150" cy="188" r="150" fill="none" stroke="#c9b98f" stroke-width=".4" opacity=".3"/>
          <text x="150" y="52" text-anchor="middle" font-size="8" letter-spacing="4" fill="#c9b98f" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
          <text x="150" y="170" text-anchor="middle" font-size="15" letter-spacing="3" fill="#e8e2cf" font-family="Pretendard, sans-serif">2026 WINTER</text>
          <text x="150" y="216" text-anchor="middle" font-size="40" font-weight="700" fill="#ffffff" letter-spacing="-2" font-family="Pretendard, sans-serif">${t1}</text>
          <text x="150" y="258" text-anchor="middle" font-size="40" font-weight="700" fill="#ffffff" letter-spacing="-2" font-family="Pretendard, sans-serif">${t2}</text>
          <text x="150" y="292" text-anchor="middle" font-size="10" letter-spacing="2" fill="#c9b98f" font-family="Pretendard, sans-serif">12.18 FRI · 17:00 · 강당</text>
          <text x="150" y="356" text-anchor="middle" font-size="7" letter-spacing="2.4" fill="#9aa0c4" font-family="Pretendard, sans-serif">MUSIC · LIGHT · TOGETHER</text>
        </svg>`;
    }
    if (p.variant === 3) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#f7f5f2"/>
          <path d="M0 400 A220 220 0 0 1 220 180 L220 400 Z" fill="#6b4c8a" opacity=".14"/>
          <path d="M300 0 A180 180 0 0 0 120 180 L300 180 Z" fill="#6b4c8a" opacity=".22"/>
          <circle cx="70" cy="70" r="34" fill="none" stroke="#6b4c8a" stroke-width="1"/>
          <text x="24" y="34" font-size="8" letter-spacing="2" fill="#6b4c8a" font-family="Pretendard, sans-serif">HUMAN RIGHTS WEEK</text>
          <text x="24" y="120" font-size="38" font-weight="800" fill="#1b1d22" letter-spacing="-1.6" font-family="Pretendard, sans-serif">${t1}</text>
          <text x="24" y="160" font-size="38" font-weight="800" fill="#1b1d22" letter-spacing="-1.6" font-family="Pretendard, sans-serif">${t2}</text>
          <text x="24" y="192" font-size="10" fill="#6b4c8a" font-weight="600" font-family="Pretendard, sans-serif">익명 설문 · 배지 배포 · Ask 전시</text>
          <rect x="24" y="214" width="252" height="1" fill="#d9d2e5"/>
          <text x="24" y="238" font-size="8.5" fill="#595b60" font-family="Pretendard, sans-serif">12.09 — 12.11 · 점심시간 · 중앙 현관</text>
          <text x="24" y="372" font-size="7" letter-spacing="1.6" fill="#9ea2aa" font-family="Pretendard, sans-serif">서울미고 학생회 인권부</text>
        </svg>`;
    }
    if (p.variant === 4) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#efece2"/>
          <rect x="0" y="0" width="300" height="192" fill="#4b6a48"/>
          <text x="24" y="40" font-size="8" letter-spacing="2.4" fill="#eef5ec" font-family="Pretendard, sans-serif">RECRUIT · 2026</text>
          <text x="24" y="112" font-size="54" font-weight="800" fill="#ffffff" letter-spacing="-3" font-family="Pretendard, sans-serif">함께</text>
          <text x="24" y="166" font-size="54" font-weight="800" fill="#ffffff" letter-spacing="-3" font-family="Pretendard, sans-serif">만들어요</text>
          <text x="24" y="232" font-size="16" font-weight="700" fill="#32387a" font-family="Pretendard, sans-serif">학생회 신입 임원 모집</text>
          <text x="24" y="256" font-size="8.5" fill="#595b60" font-family="Pretendard, sans-serif">7개 부서 · 선도 · 인권 · 홍보 · 총무 · 문예 · 기획 · 체육</text>
          <rect x="24" y="278" width="120" height="36" fill="#32387a"/>
          <text x="84" y="301" text-anchor="middle" font-size="9" fill="#fff" font-family="Pretendard, sans-serif">지원하기 →</text>
          <text x="24" y="344" font-size="8" fill="#595b60" font-family="Pretendard, sans-serif">2월 28일까지 · 학생회 인스타그램 링크</text>
          <text x="24" y="372" font-size="7" letter-spacing="1.6" fill="#9ea2aa" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
        </svg>`;
    }
    if (p.variant === 5) {
      return h`
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
          <rect width="300" height="400" fill="#2f3f3c"/>
          <rect x="24" y="54" width="252" height="196" fill="#efece2"/>
          <rect x="42" y="76" width="100" height="140" fill="#9a5a36" opacity=".85"/>
          <rect x="152" y="76" width="100" height="60" fill="#32387a" opacity=".8"/>
          <rect x="152" y="146" width="100" height="70" fill="#c9b98f"/>
          <text x="24" y="34" font-size="8" letter-spacing="2.4" fill="#c9d6cf" font-family="Pretendard, sans-serif">WINTER READING WEEK</text>
          <text x="24" y="288" font-size="30" font-weight="800" fill="#ffffff" letter-spacing="-1.4" font-family="Pretendard, sans-serif">${t1} ${t2}</text>
          <text x="24" y="316" font-size="8.5" fill="#c9d6cf" font-family="Pretendard, sans-serif">12.01 — 12.05 · 도서관 1층</text>
          <text x="24" y="372" font-size="7" letter-spacing="1.6" fill="#8fa39a" font-family="Pretendard, sans-serif">서울미고 학생회 · 문예부</text>
        </svg>`;
    }
    return h`
      <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(p.title)} 포스터">
        <rect width="300" height="400" fill="#8a3f3b"/>
        <g opacity=".18" stroke="#efece2" stroke-width="14">
          <path d="M-40 80 L340 0"/><path d="M-40 150 L340 70"/><path d="M-40 220 L340 140"/>
        </g>
        <circle cx="150" cy="196" r="86" fill="#efece2"/>
        <text x="150" y="190" text-anchor="middle" font-size="30" font-weight="800" fill="#8a3f3b" letter-spacing="-1" font-family="Pretendard, sans-serif">${t1}</text>
        <text x="150" y="226" text-anchor="middle" font-size="30" font-weight="800" fill="#8a3f3b" letter-spacing="-1" font-family="Pretendard, sans-serif">${t2}</text>
        <text x="150" y="48" text-anchor="middle" font-size="8" letter-spacing="3" fill="#f0d9d4" font-family="Pretendard, sans-serif">CHEER UP · 2026</text>
        <text x="150" y="330" text-anchor="middle" font-size="9" letter-spacing="1.4" fill="#f6e8e4" font-family="Pretendard, sans-serif">12.14 · 운동장 · 응원전</text>
        <text x="150" y="372" text-anchor="middle" font-size="7" letter-spacing="1.6" fill="#e3c1ba" font-family="Pretendard, sans-serif">SEOUL ART HIGH SCHOOL</text>
      </svg>`;
  }

  const P_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    pending: ["선생님 승인 대기", "badge-info"],
    approved: ["승인", "badge-ok"],
    final: ["승인", "badge-ok"],
    rejected: ["반려", "badge-danger"],
  };
  const statusOf = (p) => P_STATUS[p.status] || ["작성 중", "badge-neutral"];

  function posterThumb(p) {
    if (p.image) return h`<img class="ps-thumb-img" src="${p.image}" alt="${p.title} 포스터 이미지">`;
    return h`<div class="ps-thumb-art">${posterArt(p)}</div>`;
  }

  /* 포스터 ↔ 기획안 연결 — 연결한 기획안의 행사명을 포스터 행사명에 채운다.
     연결한 뒤에도 행사명은 직접 고칠 수 있다(총무부 예산안과 같은 방식). */
  const P_LINK_STATUS = {
    draft: "작성 중",
    submitted: "제출",
    revision: "보완 요청",
    approved: "승인",
  };
  const proposalOptions = () => (store.state.planning?.proposals || []).slice();
  const linkedPosterProposal = (p) => (p && p.proposalId ? store.proposal(p.proposalId) : null);
  function posterProposalOptions(selectedId) {
    return proposalOptions().map(
      (pr) => h`<option value="${pr.id}" ${selectedId === pr.id ? "selected" : ""}>${pr.title} · ${P_LINK_STATUS[pr.status] || pr.status}</option>`
    );
  }

  function posterCard(p, editable) {
    const [label, cls] = statusOf(p);
    const author = store.user(p.designerId);
    const canReview = store.canReviewPoster() && p.status === "pending";
    const reviewNote = ((store.state.reviewNotes || {})[`poster:${p.id}`] || []).slice(-1)[0];
    return h`
      <article class="ps-card ${p.status === "pending" ? "is-pending" : ""}">
        <div class="ps-thumb">${posterThumb(p)}</div>
        <div class="ps-body">
          <div class="ps-top">
            <div class="ps-title">${p.title || "이름 없는 포스터"}</div>
            <span class="badge ${cls}">${label}</span>
          </div>
          <div class="ps-meta">
            <span>${p.event || "행사 미지정"}</span>
            ${author ? h`<span class="dot-sep">·</span><span>작성 ${store.authorText(p)}</span>` : ""}
            <span class="dot-sep">·</span><span>${U.relative(p.requestedAt || p.createdAt || p.date)} 요청</span>
          </div>
          ${linkedPosterProposal(p) ? h`<p class="ps-link-line">${icon("pen")} 연결 기획안 · <a href="#/dept/planning/${p.proposalId}">${linkedPosterProposal(p).title}</a></p>` : ""}
          ${editable && p.status !== "pending" ? h`
            <div class="field ps-link-pick">
              <label class="label" for="psLink-${p.id}">연결할 기획안</label>
              <select class="select" id="psLink-${p.id}" aria-label="이 포스터에 연결할 기획안">
                <option value="">— 연결 안 함 —</option>
                ${posterProposalOptions(p.proposalId)}
              </select>
            </div>` : ""}
          ${p.note ? h`<p class="ps-note">${p.note}</p>` : ""}
          ${p.status === "rejected" && p.reviewNote ? h`<p class="ps-review is-rejected">${icon("alert")} ${p.reviewNote}</p>` : ""}
          ${p.status === "approved" && p.reviewNote ? h`<p class="ps-review">${icon("checkCircle")} ${p.reviewNote}</p>` : ""}
          ${reviewNote ? h`<p class="ps-review">${icon("chat")} ${store.user(reviewNote.byId)?.name || "회장단"} · ${reviewNote.text}</p>` : ""}
          <div class="ps-actions">
            <button class="btn btn-secondary btn-sm" data-action="poster-download" data-arg="${p.id}">${icon("download")} 내려받기</button>
            ${p.status === "draft" && editable ? h`<button class="btn btn-sm" data-action="poster-submit" data-arg="${p.id}">${icon("send")} 승인 요청</button>` : ""}
            ${/* 승인된 포스터를 공지로 올리는 일은 홍보부 몫 — 문예부 화면에는 두지 않는다. */ ""}
            ${canReview ? h`
              <button class="btn btn-sm" data-action="poster-review" data-arg="${p.id}|ok">${icon("check")} 승인</button>
              <button class="btn btn-secondary btn-sm" data-action="poster-review" data-arg="${p.id}|no">반려</button>` : ""}
            ${editable && p.status !== "pending" ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="poster-del" data-arg="${p.id}">삭제</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  function postersView(editable) {
    const st = store.state.arts;
    const posters = st.posters;
    const pending = store.pendingPosters();
    const draft = S.ui.posterDraft || null;
    /* 새 포스터에 연결할 기획안 — 화면을 다시 그려도 고른 값이 남도록 S.ui 에 둔다. */
    const pickedId = S.ui.posterProposalId || "";
    const picked = pickedId ? store.proposal(pickedId) : null;
    return h`
      <div class="ps-grid">
        <section class="card card-pad ps-upload">
          <div class="sec-head">
            <div><h2>포스터 올리기</h2><div class="sec-sub">기획안을 먼저 고르면 행사명이 그 기획안 행사명으로 채워집니다. 이미지를 올리고 승인을 요청하면 선생님 승인함으로 갑니다.</div></div>
            ${store.canReviewPoster() ? h`<span class="badge ${pending.length ? "badge-info" : "badge-neutral"}">선생님 승인 대기 ${pending.length}건</span>` : ""}
          </div>
          <div class="bud-link ps-link-bar">
            <div class="bud-link-main">
              <span class="bud-link-label">${icon("pen")} 연결할 기획안</span>
              <select class="select" id="psProposal" ${editable ? "" : "disabled"} aria-label="새 포스터에 연결할 기획안">
                <option value="">— 연결 안 함 —</option>
                ${posterProposalOptions(pickedId)}
              </select>
            </div>
            <div data-pslink-info style="flex-basis:100%">
              ${picked
                ? h`<div class="bud-link-info"><a class="bud-link-title" href="#/dept/planning/${picked.id}">${picked.title}</a><span class="badge badge-neutral">${P_LINK_STATUS[picked.status] || picked.status}</span><span class="bud-link-meta">${store.dept(picked.deptId)?.name || "기획부"} · ${U.dateLabel(picked.eventDate)}</span></div>`
                : h`<p class="bud-link-empty">${icon("info")} 기획안을 고르면 행사명이 채워집니다. 채운 뒤에도 직접 고칠 수 있어요.</p>`}
            </div>
          </div>
          <label class="ps-drop" for="psFile">
            ${draft ? h`<img src="${draft.dataUrl}" alt="올린 포스터 미리보기">` : h`
              <span class="ps-drop-ic">${icon("palette")}</span>
              <span class="ps-drop-t">포스터 이미지를 눌러서 선택</span>
              <span class="ps-drop-s">PNG · JPG · 10MB 이하 · 자동으로 압축해요</span>`}
            <input type="file" id="psFile" accept="image/*" class="ps-file" ${editable ? "" : "disabled"}>
          </label>
          ${draft ? h`<div class="row gap-8 mt-8"><span class="faint" style="font-size:11px">${draft.name || "이미지"} · ${U.bytesLabel(draft.bytes)}</span><span class="grow"></span><button class="btn btn-ghost btn-sm" data-action="poster-clear">다시 고르기</button></div>` : ""}
          <div class="field mt-12">
            <label class="label" for="psTitle">포스터 제목</label>
            <input class="input" id="psTitle" placeholder="예: 체육제 플러스 포스터" ${editable ? "" : "disabled"}>
          </div>
          <div class="field">
            <label class="label" for="psEvent">행사명</label>
            <input class="input" id="psEvent" value="${picked ? esc(picked.title) : ""}" placeholder="예: 체육제 플러스" ${editable ? "" : "disabled"}>
            <div class="helper">${picked ? "연결한 기획안의 행사명을 채웠어요. 직접 고쳐도 됩니다." : "기획안을 연결하면 그 기획안 행사명이 채워집니다."}</div>
          </div>
          <div class="field">
            <label class="label" for="psNote">요청 메모</label>
            <textarea class="textarea" id="psNote" style="min-height:62px" placeholder="확인해 주세요 할 부분 (선택)" ${editable ? "" : "disabled"}></textarea>
          </div>
          <button class="btn btn-block mt-8" data-action="poster-create" ${editable ? "" : "disabled"}>${icon("send")} 승인 요청</button>
          <p class="helper mt-8">이미지 없이 만들면 기본 시안으로 등록됩니다.</p>
        </section>

        <div class="ps-list">
          <div class="sec-head">
            <div><h2>포스터 · 승인 현황</h2><div class="sec-sub">${posters.length}장 · 승인 ${posters.filter((p) => p.status === "approved" || p.status === "final").length}장</div></div>
          </div>
          ${posters.length ? posters.map((p) => posterCard(p, editable)) : h`<div class="card card-pad">${UI.empty("palette", "아직 포스터가 없어요", "왼쪽에서 첫 포스터를 올려 보세요.")}</div>`}
        </div>
      </div>`;
  }

  function minutesView(editable) {
    const list = store.artsMinutes().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return h`
      <div class="sec-head">
        <div><h2>학생회 회의록</h2><div class="sec-sub">날짜·참석자·안건·결정 사항·다음 할 일을 남깁니다.</div></div>
        <button class="btn btn-sm" data-action="minute-new" ${editable ? "" : "disabled"}>${icon("plus")} 회의록 작성</button>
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
                <button class="btn btn-secondary btn-sm" data-action="minute-edit" data-arg="${m.id}">수정</button>
                <button class="btn btn-ghost btn-sm text-danger" data-action="minute-del" data-arg="${m.id}">삭제</button>
              </div>` : ""}
            </div>
            <div class="mn-grid">
              <div><div class="kicker">결정 사항</div><p>${m.decisions || "—"}</p></div>
              <div><div class="kicker">다음 할 일</div><p>${m.nextSteps || "—"}</p></div>
            </div>
          </article>`) : h`<div class="card card-pad">${UI.empty("file", "아직 회의록이 없어요", "첫 학생회 회의록을 남겨 보세요.", editable ? `<button class="btn" data-action="minute-new">회의록 작성</button>` : "")}</div>`}
      </div>`;
  }

  S.posterArt = posterArt;

  /* 포스터 내려받기 — 업로드한 사진은 원본 그대로, 기본 시안은 SVG 파일로. */
  S.downloadPoster = function (p) {
    if (!p) return;
    const name = String(p.title || "poster").replace(/[\\/:*?"<>|]/g, "-").trim() || "poster";
    const file = (ext) => `${name}.${ext}`;
    if (p.image) {
      const m = /^data:image\/([a-zA-Z0-9.+-]+)[;,]/.exec(p.image);
      const kind = m ? m[1].toLowerCase() : "";
      const ext = kind === "jpeg" || kind === "jpg" ? "jpg" : kind === "svg+xml" ? "svg" : kind || "png";
      const a = document.createElement("a");
      a.href = p.image;
      a.download = file(ext);
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 500);
      return;
    }
    const svg = String(posterArt(p)).trim();
    S.downloadFile(file("svg"), svg.startsWith("<svg") ? svg : `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`, "image/svg+xml;charset=utf-8");
  };

  S.deptViews.arts = {
    render(tab, dept, { editable }) {
      if (tab === "minutes") return minutesView(editable);
      return postersView(editable);
    },
  };

  S.views.posterModal = function (id) {
    const p = store.poster(id);
    if (!p) return;
    const [statusLabel] = statusOf(p);
    UI.modal({
      title: p.title || "포스터",
      desc: [p.event || "행사 미지정", p.size || "업로드 이미지", statusLabel].filter(Boolean).join(" · "),
      size: "modal-lg",
      body: h`
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start">
          <div class="poster" style="pointer-events:none;overflow:hidden;border-radius:10px">
            ${p.image ? h`<img src="${p.image}" alt="${p.title || "포스터"} 이미지" style="width:100%;display:block">` : posterArt(p)}
          </div>
          <div>
            ${UI.kv("행사", p.event || "행사 미지정")}
            ${UI.kv("규격", p.size || "업로드 이미지")}
            ${UI.kv("게시일", p.date ? U.dateLabel(p.date, true) : "날짜 미정")}
            ${UI.kv("디자이너", store.authorText(p))}
            ${UI.kv("상태", statusLabel)}
            <div class="callout mt-12">${icon("info")}<div>최종본은 홍보부 게시 요청과 연결되어 있습니다.</div></div>
          </div>
        </div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button><button class="btn" data-action="poster-download" data-arg="${id}">${icon("download")} 내려받기</button>`,
    });
  };
})();

/* ── 회의록 작성·수정 창 ───────────────────────────────── */
(function () {
  const S = window.SGMS;
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;

  S.views.minuteModal = function (id, kind) {
    const k = kind === "exec" ? "exec" : "arts";
    const m = id ? store.minutesOf(k).find((x) => x.id === id) : null;
    const label = k === "exec" ? "회장단 회의록" : "회의록";
    UI.modal({
      title: m ? `${label} 수정` : `${label} 작성`,
      desc: "회의에서 정한 것을 그대로 남겨 두면 다음 기수에 그대로 인수인계됩니다.",
      size: "modal-lg",
      body: h`
        <div class="field-row">
          <div class="field">
            <label class="label" for="mnDate">회의 날짜</label>
            <input class="input" id="mnDate" type="date" value="${m ? m.date : U.ymd(new Date())}">
          </div>
          <div class="field">
            <label class="label" for="mnAttendees">참석자</label>
            <input class="input" id="mnAttendees" value="${m?.attendees || ""}" placeholder="예: 김선민 · 이지현 · 박나은">
          </div>
        </div>
        <div class="field">
          <label class="label" for="mnAgenda">안건</label>
          <textarea class="textarea" id="mnAgenda" style="min-height:70px" placeholder="예: 체육제 포스터 최종안 확정">${m?.agenda || ""}</textarea>
        </div>
        <div class="field">
          <label class="label" for="mnDecisions">결정 사항</label>
          <textarea class="textarea" id="mnDecisions" style="min-height:90px" placeholder="정한 것만 적어 주세요.">${m?.decisions || ""}</textarea>
        </div>
        <div class="field">
          <label class="label" for="mnNext">다음 할 일</label>
          <textarea class="textarea" id="mnNext" style="min-height:80px" placeholder="누가 · 언제까지 · 무엇을">${m?.nextSteps || ""}</textarea>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="minute-save" data-arg="${k}|${id || ""}">${m ? "저장" : "회의록 남기기"}</button>`,
    });
  };
})();
