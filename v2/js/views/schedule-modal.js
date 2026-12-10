/* ============================================================
   SGMS v2 — 일정 날짜 창 (원본 SGMS schedule.html · schedule.js 흐름)
   · 그날 일정 목록: 학사일정(빨강) · 학생회 일정
   · 아래에 학생회 일정 등록/수정 폼
   · 학사일정(나이스)은 읽기 전용 — 학생회는 학생회 일정만 등록·수정·삭제한다
   · 급식선도(급식지도)는 달력에서 빼고 전용 메뉴(#/council/lunch · 선도부)에서만 본다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

  S.ui.schedEdit = S.ui.schedEdit || null;   // { kind: "school" | "council", id }
  S.ui.schedType = "council";

  function schoolSpan(e) {
    const a = String(e.start).slice(0, 10);
    const b = String(e.end).slice(0, 10);
    return a === b ? "" : `${Number(a.slice(5, 7))}/${Number(a.slice(8, 10))}–${Number(b.slice(5, 7))}/${Number(b.slice(8, 10))}`;
  }

  function canEdit() {
    return store.isCouncilMember() && !store.isReadOnly();
  }

  S.views.dayScheduleModal = function (dateKey, opts = {}) {
    const context = opts.context || "student";
    const editing = S.ui.schedEdit;
    const editSchool = editing && editing.kind === "school" ? store.schoolEvent(editing.id) : null;
    const editCouncil = editing && editing.kind === "council" ? store.event(editing.id) : null;
    const editingEv = editSchool || editCouncil || null;
    /* 학생용 창은 학사일정만 — 학생회 일정은 학생회 워크스페이스에서만 보인다. */
    const canWrite = context === "council" && canEdit();
    const school = store.schoolEventsOn(dateKey);
    const council = context === "council" ? store.eventsOn(dateKey) : [];
    const d = new Date(dateKey + "T00:00:00");
    const label = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
    const draft = S.ui.schedDraft || {};
    S.ui.schedDate = dateKey;
    const v = (key, fallback = "") =>
      editingEv && editingEv[key] != null ? editingEv[key] : draft[key] != null && draft[key] !== "" ? draft[key] : fallback;

    UI.closeModal();
    UI.modal({
      title: label,
      desc: context === "council"
        ? `학사일정 ${school.length}건 · 학생회 일정 ${council.length}건`
        : `학사일정 ${school.length}건`,
      size: "modal-lg",
      body: h`
        <div class="sch-list">
          ${school.map((e) => h`
            <article class="sch-item is-school ${editSchool && editSchool.id === e.id ? "is-editing" : ""}">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-school">학사일정</span>${e.title}${schoolSpan(e) ? h`<span class="sch-span">${schoolSpan(e)}</span>` : ""}</div>
                <div class="sch-meta">
                  ${e.category ? h`<span>${e.category}</span>` : ""}
                  ${e.place ? h`<span>${icon("mapPin")} ${e.place}</span>` : ""}
                  ${e.owner ? h`<span>${icon("user")} ${e.owner}</span>` : ""}
                  ${e.memo || e.desc ? h`<span>${e.memo || e.desc}</span>` : ""}
                </div>
              </div>
              <span class="sch-lock">${icon("lock")} 학교 일정</span>
            </article>`)}

          ${council.map((e) => h`
            <article class="sch-item is-council ${editCouncil && editCouncil.id === e.id ? "is-editing" : ""}">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-council">학생회</span>${e.title}</div>
                <div class="sch-meta">
                  ${e.time ? h`<span>${icon("clock")} ${e.time}</span>` : ""}
                  ${e.place ? h`<span>${icon("mapPin")} ${e.place}</span>` : ""}
                  ${e.owner ? h`<span>${icon("user")} ${e.owner}</span>` : ""}
                </div>
                ${e.memo ? h`<p class="sch-memo">${e.memo}</p>` : ""}
              </div>
              ${canWrite ? h`<div class="sch-actions">
                <button class="btn btn-secondary btn-sm" data-action="sched-edit" data-arg="council|${e.id}">수정</button>
                <button class="btn btn-ghost btn-sm text-danger" data-action="sched-del" data-arg="council|${e.id}">삭제</button>
              </div>` : ""}
            </article>`)}

          ${!school.length && !council.length ? h`<p class="sch-empty">${icon("calendar")} 이 날짜에 등록된 일정이 없어요.</p>` : ""}
        </div>

        ${canWrite ? h`
          <div class="sch-form-head">
            <h3>${editingEv ? "일정 수정" : "새 일정 등록"}</h3>
            ${editingEv ? h`<button class="btn btn-ghost btn-sm" data-action="sched-cancel">수정 취소</button>` : ""}
          </div>
          <div class="sch-form">
            <div class="field">
              <label class="label" for="schTitle">제목</label>
              <input class="input" id="schTitle" value="${v("title")}" placeholder="예: 학생회 정기회의" autocomplete="off">
            </div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="schTime">시간 · 메모</label>
                <input class="input" id="schTime" value="${v("time")}" placeholder="예: 16:30" autocomplete="off">
              </div>
              <div class="field">
                <label class="label" for="schPlace">장소</label>
                <input class="input" id="schPlace" value="${v("place")}" placeholder="예: 도서관 세미나실" autocomplete="off">
              </div>
            </div>
            <div class="field">
              <label class="label" for="schOwner">담당</label>
              <input class="input" id="schOwner" value="${v("owner")}" placeholder="예: 박소윤 · 기획부" autocomplete="off">
            </div>
            <div class="field">
              <label class="label" for="schMemo">상세 메모</label>
              <textarea class="textarea" id="schMemo" style="min-height:64px" placeholder="준비물·안내 사항 (선택)">${v("memo")}</textarea>
            </div>
          </div>` : h`<p class="sch-readonly">${icon("lock")} 일정 등록·수정은 학생회 워크스페이스에서 합니다.</p>`}
      `,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${canWrite ? h`<button class="btn" data-action="sched-save" data-arg="${dateKey}">${editingEv ? h`${icon("check")} 수정 완료` : h`${icon("plus")} 일정 등록`}</button>` : ""}`,
    });
  };
})();
