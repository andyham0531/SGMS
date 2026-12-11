/* ============================================================
   SGMS v2 — 학교 투표 화면
   · 학생(#/votes)  : 진행 중인 투표에 1인 1표 · 제출 뒤에는 내 선택과 비율만
   · 학생회·선생님 : 같은 화면에서 개설 · 마감/재개 · 삭제 · 결과표(인쇄/CSV)
   자료·집계는 js/votes.js(S.votes)가 맡고, 여기서는 그리기만 한다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.views = S.views || {};
  const V = S.votes;

  function two(n) {
    return String(n).padStart(2, "0");
  }

  /* 마감 시각 — 오늘이면 "오늘 오후 6:00", 아니면 "12월 15일 오후 6:00" */
  function closesLabel(v) {
    const ms = V.closesAtMs(v);
    if (!ms) return "";
    const d = new Date(ms);
    const now = new Date();
    if (U.ymd(d) === U.ymd(now)) return "오늘 " + U.timeLabel(d);
    return U.dateLabel(d, d.getFullYear() !== now.getFullYear()) + " " + U.timeLabel(d);
  }

  function closesFull(v) {
    const ms = V.closesAtMs(v);
    if (!ms) return "";
    const d = new Date(ms);
    const withYear = d.getFullYear() !== new Date().getFullYear();
    return U.dateLabel(d, withYear) + " " + U.timeLabel(d);
  }

  function statusBadge(v) {
    return V.isClosed(v)
      ? h`<span class="badge badge-neutral"><span class="dot"></span>마감</span>`
      : h`<span class="badge badge-info"><span class="dot"></span>진행 중</span>`;
  }

  function barRow(row, mineChoice) {
    const isMine = mineChoice && String(mineChoice) === String(row.id);
    return h`
      <div class="vr-row ${isMine ? "is-mine" : ""}">
        <span class="vr-label">${row.text}${isMine ? h`<em class="vr-mine">내 선택</em>` : ""}</span>
        <span class="vr-pct">${row.pctR}%</span>
        <div class="vr-bar">${UI.bar(row.pct, isMine ? "bar-dept" : "")}</div>
        <span class="vr-n">${row.count}명</span>
      </div>`;
  }

  function resultBlock(v, mine) {
    const t = V.stats(v);
    return h`
      <div class="vote-result">
        ${t.rows.map((r) => barRow(r, mine ? mine.choice : ""))}
        <div class="vr-foot">
          <span>참여 <b>${t.total}</b>명</span>
          ${t.targetTotal ? h`<span>대상 ${t.targetTotal}명</span>` : ""}
          <span class="vr-approx">약 ${Math.round(t.participation)}% 참여</span>
        </div>
      </div>`;
  }

  function adminBar(v) {
    const closed = V.isClosed(v);
    return h`
      <div class="vote-admin">
        <button class="btn btn-secondary btn-sm" data-action="vote-sheet" data-arg="${v.id}">${icon("file")} 결과표 / 인쇄</button>
        ${closed
          ? h`<button class="btn btn-secondary btn-sm" data-action="vote-reopen" data-arg="${v.id}">${icon("refresh")} 다시 열기</button>`
          : h`<button class="btn btn-secondary btn-sm" data-action="vote-close" data-arg="${v.id}">${icon("lock")} 마감하기</button>`}
        <button class="btn btn-ghost btn-sm text-danger" data-action="vote-del" data-arg="${v.id}">${icon("trash")} 삭제</button>
      </div>`;
  }

  function voteCard(v, { focus = false } = {}) {
    const closed = V.isClosed(v);
    const mine = V.myBallot(v.id);
    const manager = V.isManager();
    const eligible = V.isTargeted(v) && V.canVote();
    const picked = String((S.ui.votePick || {})[v.id] || "");
    const canPick = !closed && !mine && eligible;
    return h`
      <article class="card card-pad vote-card ${closed ? "is-closed" : ""} ${focus ? "is-focus" : ""}" data-vote-card="${v.id}">
        <div class="vote-head">
          <div class="vote-head-main">
            <div class="vote-badges">
              ${statusBadge(v)}
              <span class="vote-target">${V.targetLabel(v)}</span>
              ${v.closesAt ? h`<span class="vote-close-at">${icon("clock")}${closed ? closesFull(v) + " 마감" : closesLabel(v) + " 마감"}</span>` : ""}
            </div>
            <h2 class="vote-title">${v.title}</h2>
            ${v.desc ? h`<p class="vote-desc">${v.desc}</p>` : ""}
          </div>
          ${mine ? h`<span class="vote-done-badge">${icon("checkCircle")} 투표 완료</span>` : ""}
        </div>

        ${mine
          ? h`
            <div class="vote-mine">
              <span class="vm-label">${icon("check")} 내가 선택한 항목</span>
              <b class="vm-value">${mine.choiceText || V.optionText(v, mine.choice) || "—"}</b>
              ${mine.at ? h`<span class="vm-at">${V.timeStamp(mine.at)}</span>` : ""}
            </div>
            ${resultBlock(v, mine)}`
          : closed
            ? h`
              ${eligible ? h`<div class="vote-missed">${icon("info")} 마감되어 참여하지 못했어요. 결과만 볼 수 있어요.</div>` : ""}
              ${resultBlock(v, null)}`
            : h`
              <div class="vote-options" role="radiogroup" aria-label="${v.title} 선택지">
                ${(v.options || []).map((o) => h`
                  <button type="button" class="vote-opt ${picked === String(o.id) ? "is-sel" : ""}"
                    data-action="vote-pick" data-arg="${v.id}|${o.id}" role="radio"
                    aria-checked="${picked === String(o.id) ? "true" : "false"}"
                    ${canPick ? "" : "disabled"}>
                    <span class="vo-mark"></span><span class="vo-text">${o.text}</span>
                  </button>`)}
              </div>
              ${eligible
                ? h`
                  <button class="btn btn-block vote-submit" data-action="vote-submit" data-arg="${v.id}" ${picked ? "" : "disabled"}>
                    ${icon("vote")} 투표 제출
                  </button>
                  <p class="vote-warn">${icon("alert")} 한 번 제출하면 선택을 바꾸거나 다시 투표할 수 없어요.</p>`
                : h`<p class="vote-note">${icon("lock")} ${V.canVote()
                  ? "이 투표는 " + V.targetLabel(v) + " 대상이에요."
                  : "선생님 계정은 투표에 참여하지 않아요. 결과표만 볼 수 있어요."}</p>`}
              <div class="vr-foot is-quiet"><span>지금까지 <b>${Number(v.totalVotes) || 0}</b>명 참여</span><span class="vr-approx">비율은 투표를 마치면 보여 드려요</span></div>`}

        ${manager ? adminBar(v) : ""}
      </article>`;
  }

  S.views.votes = function () {
    const gate = S.views.approvedGate({ title: "학교 투표" });
    if (gate != null) return gate;
    V.start();

    const manager = V.isManager();
    const route = S.router.current();
    const focusId = route.param || "";
    /* 학생은 ‘진행 중’부터, 관리자는 마감된 투표도 바로 관리해야 하므로 ‘전체’부터. */
    const tabs = manager ? ["all", "open", "closed"] : ["open", "closed"];
    let tab = focusId ? "all" : (S.ui.voteTab || (manager ? "all" : "open"));
    if (!tabs.includes(tab)) tab = manager ? "all" : "open";
    const all = V.visibleVotes();
    const opened = all.filter((v) => !V.isClosed(v));
    const done = all.filter((v) => V.isClosed(v));
    const list = tab === "closed" ? done : tab === "open" ? opened : all;
    const st = V.state;
    const tabLabel = { all: "전체", open: "진행 중", closed: "마감" };

    let emptyCard = null;
    if (!list.length) {
      emptyCard = h`<div class="card card-pad">${UI.empty(
        "vote",
        st.error ? "투표를 불러오지 못했어요" : tab === "closed" ? "마감된 투표가 없어요" : "진행 중인 투표가 없어요",
        st.error
          ? (manager
            ? "Firebase 보안 규칙에 v2_votes · v2_vote_ballots 규칙을 게시하면 열려요."
            : "잠시 뒤 다시 열어 주세요. 계속 그러면 학생회에 알려 주세요.")
          : manager
            ? "새 투표를 만들면 대상 학생에게 알림이 가요."
            : "학생회가 투표를 열면 이 자리에 보이고 알림으로도 알려 드려요.",
        manager && !st.error ? `<button class="btn" data-action="vote-new">${icon("plus")} 새 투표 만들기</button>` : ""
      )}</div>`;
    }

    return h`
      ${UI.pageHead({
        eyebrow: manager ? "학생회 · 투표 관리" : "학생 서비스",
        title: "학교 투표",
        sub: manager
          ? "안건을 열어 대상 학생에게 알리고, 결과표(인쇄·CSV)로 교무실에 제출해요."
          : "학생회가 연 학교 투표에 참여해요. 1인 1표, 제출한 뒤에는 바꿀 수 없어요.",
        actions: manager
          ? h`<button class="btn btn-sm" data-action="vote-new">${icon("plus")} 새 투표 만들기</button>`
          : h`<span class="badge badge-neutral"><span class="dot"></span>실명 확인 투표</span>`,
      })}

      ${st.error && list.length ? h`<div class="callout callout-warn mb-16">${icon("alert")}<div>일부 투표 정보를 불러오지 못했어요. ${manager ? "보안 규칙 게시 상태를 확인해 주세요." : "잠시 뒤 다시 열어 주세요."}</div></div>` : ""}

      ${focusId ? "" : h`<div class="chip-row mb-16 vote-tabs">
        ${tabs.map((t) => h`
          <button class="chip ${tab === t ? "is-active" : ""}" data-action="vote-tab" data-arg="${t}">
            ${tabLabel[t]} ${t === "open" ? opened.length : t === "closed" ? done.length : all.length}
          </button>`)}
      </div>`}

      ${list.length
        ? h`<div class="vote-list">${list.map((v) => voteCard(v, { focus: String(v.id) === String(focusId) }))}</div>`
        : emptyCard || ""}

      ${manager ? h`
        <div class="callout callout-muted mt-16">${icon("lock")}<div>
          <b>결과표에는 참여 학생 명단(학번 · 이름 · 선택 항목)이 들어갑니다.</b>
          일반 학생에게는 누가 무엇을 골랐는지 보이지 않고, 본인 선택과 전체 비율만 보여요.
        </div></div>` : h`
        <div class="callout callout-muted mt-16">${icon("info")}<div>
          투표는 <b>실명 확인형</b>이에요 — 응답은 본인과 학생회·선생님만 볼 수 있고, 학생 화면에는 본인이 고른 항목만 나와요.
        </div></div>`}
    `;
  };

  /* ============================================================
     결과표 (교무실 제출용 · A4 인쇄 / PDF / CSV)
     ============================================================ */
  S.views.voteResultDoc = function (v, ballots) {
    const t = V.tally(v, ballots);
    const gt = V.gradeTable(v, ballots);
    const printed = V.timeStamp(new Date().toISOString());
    const rate = t.targetTotal ? ((t.total / t.targetTotal) * 100).toFixed(1) : "0.0";
    const names = Array.isArray(ballots) ? ballots : [];
    return h`
      <div class="vot-doc">
        <div class="vot-doc-head">
          <div class="vd-school">서울미술고등학교 학생회</div>
          <h2 class="vd-title">학교 투표 결과표</h2>
          <div class="vd-sub">교무실 제출용 · ${t.source === "ballots" ? "응답 기록 기준 집계" : "저장된 집계"} · 출력 ${printed}</div>
        </div>

        <table class="vd-table vd-meta">
          <tbody>
            <tr><th>안건명</th><td colspan="3">${v.title || ""}</td></tr>
            ${v.desc ? h`<tr><th>안건 설명</th><td colspan="3" class="vd-desc">${v.desc}</td></tr>` : ""}
            <tr><th>투표 기간</th><td colspan="3">${V.timeStamp(v.createdAt)} ~ ${V.timeStamp(v.closesAt)}</td></tr>
            <tr><th>대상</th><td>${V.targetLabel(v)}</td><th>상태</th><td>${V.isClosed(v) ? "마감" : "진행 중"}</td></tr>
            <tr><th>대상 인원</th><td>${t.targetTotal}명 (명렬표 기준)</td><th>참여 인원</th><td><b>${t.total}명</b></td></tr>
            <tr><th>참여율</th><td><b>${rate}%</b></td><th>미참여</th><td>${t.missed}명</td></tr>
          </tbody>
        </table>

        <h3 class="vd-sec">1. 선택지별 득표</h3>
        <table class="vd-table">
          <thead><tr><th>선택지</th><th class="num">득표수</th><th class="num">비율</th><th class="vd-bar-col">분포</th></tr></thead>
          <tbody>
            ${t.rows.map((r) => h`
              <tr>
                <td class="vd-opt">${r.text}</td>
                <td class="num">${r.count}</td>
                <td class="num"><b>${r.pctR}%</b></td>
                <td class="vd-bar-col"><span class="vd-bar"><i style="width:${U.clamp(r.pct, 0, 100)}%"></i></span></td>
              </tr>`)}
            <tr class="vd-sum"><th>합계</th><th class="num">${t.sum}</th><th class="num">${t.sum ? "100%" : "0%"}</th><th></th></tr>
          </tbody>
        </table>
        ${t.orphan ? h`<p class="vd-note">선택지가 사라진 응답 ${t.orphan}건은 위 합계에 넣지 않았어요.</p>` : ""}

        <h3 class="vd-sec">2. 학년별 분포</h3>
        <table class="vd-table">
          <thead><tr><th>선택지</th>${gt.grades.map((g) => h`<th class="num">${g}학년</th>`)}<th class="num">합계</th></tr></thead>
          <tbody>
            ${gt.rows.map((r) => h`
              <tr>
                <td class="vd-opt">${r.text}</td>
                ${gt.grades.map((g) => h`<td class="num">${r.cells[g] || 0}</td>`)}
                <td class="num"><b>${r.total}</b></td>
              </tr>`)}
            <tr class="vd-sum">
              <th>합계</th>
              ${gt.grades.map((g) => h`<th class="num">${gt.totalByGrade[g]}</th>`)}
              <th class="num">${gt.total}</th>
            </tr>
          </tbody>
        </table>

        <h3 class="vd-sec">3. 참여 학생 명단 <span class="vd-sec-n">${names.length}명</span></h3>
        ${Array.isArray(ballots)
          ? h`<table class="vd-table vd-names">
              <thead><tr><th class="col-id">학번</th><th class="col-name">이름</th><th class="col-opt">선택 항목</th><th class="col-class">학년반</th><th class="col-at">투표 시각</th></tr></thead>
              <tbody>
                ${names.length
                  ? names.map((b) => h`
                    <tr>
                      <td class="col-id">${b.studentId || ""}</td>
                      <td class="col-name"><b>${b.name || ""}</b></td>
                      <td class="col-opt vd-opt">${b.choiceText || V.optionText(v, b.choice)}</td>
                      <td class="col-class">${V.studentClassLabel(b)}</td>
                      <td class="col-at">${V.timeStamp(b.at)}</td>
                    </tr>`)
                  : h`<tr><td colspan="5" class="vd-empty">참여한 학생이 없습니다.</td></tr>`}
              </tbody>
            </table>`
          : h`<p class="vd-note">응답 기록을 읽지 못해 명단을 넣지 못했어요. 보안 규칙 게시 상태를 확인한 뒤 다시 열어 주세요.</p>`}

        <div class="vot-doc-foot">
          <div class="vd-sign">위와 같이 투표 결과를 확인합니다.</div>
          <div class="vd-sign-date">${U.dateFull(new Date())}</div>
          <div class="vd-sign-line">서울미술고등학교 학생회 &nbsp; (인)</div>
        </div>
      </div>`;
  };

  /* ============================================================
     새 투표 만들기 · 다시 열기 · 삭제 (모달)
     ============================================================ */
  function defaultClose() {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    d.setHours(18, 0, 0, 0);
    return {
      date: U.ymd(d),
      time: "18:00",
    };
  }

  function optRow(index, text) {
    return h`
      <div class="vote-opt-row" data-row>
        <span class="vor-n">${index}</span>
        <input class="input" data-vote-opt maxlength="40" placeholder="선택지 (예: 찬성)" value="${text || ""}" autocomplete="off">
        <button type="button" class="vote-row-x" data-vote-opt-del aria-label="선택지 삭제" title="삭제">${icon("x")}</button>
      </div>`;
  }

  S.views.voteCreateModal = function () {
    const d = defaultClose();
    const minDate = U.ymd(new Date());
    const m = UI.modal({
      title: "새 투표 만들기",
      desc: "대상 학생에게 알림이 가고, 1인 1표로 한 번만 제출할 수 있어요.",
      size: "modal-lg",
      body: h`
        <div class="vote-form">
          <div class="field">
            <label class="label" for="voteTitle">안건명</label>
            <input class="input" id="voteTitle" maxlength="60" placeholder="예: 체육대회 종목 추가 찬반" autocomplete="off">
          </div>
          <div class="field">
            <label class="label" for="voteDesc">안건 설명 <span class="faint" style="font-weight:500">(선택)</span></label>
            <textarea class="textarea" id="voteDesc" maxlength="500" rows="3" placeholder="무엇을 정하는 투표인지 알아보기 쉽게 적어 주세요."></textarea>
          </div>
          <div class="field-row">
            <div class="field">
              <label class="label" for="voteTarget">대상</label>
              <select class="select" id="voteTarget">
                ${V.TARGET_ORDER.map((k) => h`<option value="${k}">${V.TARGETS[k]}</option>`)}
              </select>
              <div class="helper" id="voteTargetHint"></div>
            </div>
          </div>
          <div class="field">
            <label class="label">선택지 <span class="faint" style="font-weight:500">(2~6개)</span></label>
            <div class="vote-opt-list" id="voteOptList">
              ${optRow(1, "")}
              ${optRow(2, "")}
            </div>
            <div class="row gap-8 mt-8">
              <button type="button" class="btn btn-secondary btn-sm" id="voteOptAdd">${icon("plus")} 선택지 추가</button>
              <span class="helper" id="voteOptCount">2 / 6</span>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label class="label" for="voteDate">마감 날짜</label>
              <input class="input" type="date" id="voteDate" value="${d.date}" min="${minDate}">
            </div>
            <div class="field">
              <label class="label" for="voteTime">마감 시각</label>
              <input class="input" type="time" id="voteTime" value="${d.time}" step="300">
            </div>
          </div>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="vote-create-save">${icon("vote")} 투표 열기</button>`,
      onMount(wrap) {
        const list = wrap.querySelector("#voteOptList");
        const count = wrap.querySelector("#voteOptCount");
        const addBtn = wrap.querySelector("#voteOptAdd");
        const target = wrap.querySelector("#voteTarget");
        const hint = wrap.querySelector("#voteTargetHint");
        const sync = () => {
          const rows = Array.from(list.querySelectorAll("[data-row]"));
          rows.forEach((row, i) => {
            row.querySelector(".vor-n").textContent = String(i + 1);
            row.querySelector("[data-vote-opt-del]").style.visibility = rows.length > S.votes.MIN_OPTIONS ? "visible" : "hidden";
          });
          count.textContent = `${rows.length} / ${S.votes.MAX_OPTIONS}`;
          addBtn.disabled = rows.length >= S.votes.MAX_OPTIONS;
        };
        const syncTarget = () => {
          const t = target.value;
          const n = S.votes.targetTotal({ target: t });
          hint.textContent = n ? `대상 ${n}명 (명렬표 기준)` : "명렬표가 비어 있어 대상 인원은 나중에 채워져요";
        };
        addBtn.addEventListener("click", () => {
          if (list.querySelectorAll("[data-row]").length >= S.votes.MAX_OPTIONS) return;
          const tmp = document.createElement("div");
          tmp.innerHTML = String(optRow(0, ""));
          list.appendChild(tmp.firstElementChild);
          sync();
          const inputs = list.querySelectorAll("[data-vote-opt]");
          inputs[inputs.length - 1].focus();
        });
        list.addEventListener("click", (e) => {
          const del = e.target.closest("[data-vote-opt-del]");
          if (!del) return;
          if (list.querySelectorAll("[data-row]").length <= S.votes.MIN_OPTIONS) return;
          del.closest("[data-row]").remove();
          sync();
        });
        target.addEventListener("change", syncTarget);
        sync();
        syncTarget();
        setTimeout(() => {
          const t = wrap.querySelector("#voteTitle");
          if (t) t.focus();
        }, 60);
      },
    });
    return m;
  };

  S.views.voteReopenModal = function (v) {
    const base = Math.max(Date.now() + 3600000, V.closesAtMs(v) || 0);
    const d = new Date(base);
    const date = U.ymd(d);
    const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
    const m = UI.modal({
      title: "투표 다시 열기",
      desc: "다시 열면 이전에 투표한 사람은 그대로 1표이고, 새로 참여할 수 있어요.",
      body: h`
        <div class="callout callout-muted mb-16">${icon("info")}<div>마감 시각을 지금보다 뒤로 정해 주세요. 그 전까지 응답을 받아요.</div></div>
        <div class="field-row">
          <div class="field">
            <label class="label" for="voteReDate">마감 날짜</label>
            <input class="input" type="date" id="voteReDate" value="${date}" min="${U.ymd(new Date())}">
          </div>
          <div class="field">
            <label class="label" for="voteReTime">마감 시각</label>
            <input class="input" type="time" id="voteReTime" value="${time}" step="300">
          </div>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="vote-reopen-save" data-arg="${v.id}">${icon("refresh")} 다시 열기</button>`,
    });
    return m;
  };
})();
