/* ============================================================
   SGMS v2 — 일정 날짜 창 (원본 SGMS schedule.html · schedule.js 흐름)
   · 그날 일정 목록: 학사일정(빨강) · 급식선도 당번(자동) · 학생회 일정
   · 아래에 등록/수정 폼 — 유형(학생회 일정 / 학사일정)을 골라 넣는다
   · 학생회 임원(쓰기 권한)은 학사일정·학생회 일정 모두 등록·수정·삭제
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
  const pad2 = (n) => String(n).padStart(2, "0");

  S.ui.schedEdit = S.ui.schedEdit || null;   // { kind: "school" | "council", id }
  S.ui.schedType = S.ui.schedType || "council";

  function schoolSpan(e) {
    const a = String(e.start).slice(0, 10);
    const b = String(e.end).slice(0, 10);
    return a === b ? "" : `${Number(a.slice(5, 7))}/${Number(a.slice(8, 10))}–${Number(b.slice(5, 7))}/${Number(b.slice(8, 10))}`;
  }

  function dutyOn(dateKey) {
    const duty = S.duty.dutyOn(dateKey);
    return duty && duty.serving ? duty : null;
  }

  /* 급식이 없는 수업일 — 왜 선도가 없는지 한 줄로 알려 준다. */
  function mealOff(dateKey) {
    const d = new Date(dateKey + "T00:00:00");
    const dow = d.getDay();
    if (dow < 1 || dow > 5) return null;
    const meal = S.duty.mealInfo(dateKey);
    return meal.lunch ? null : meal;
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
    const type = editingEv ? (editSchool ? "school" : "council") : S.ui.schedType;
    /* 학생용 창은 학사일정만 — 학생회 일정·급식선도 당번은 학생회 워크스페이스에서만 보인다. */
    const canWrite = context === "council" && canEdit();
    const school = store.schoolEventsOn(dateKey);
    const council = context === "council" ? store.eventsOn(dateKey) : [];
    const duty = context === "council" ? dutyOn(dateKey) : null;
    const mealSkipped = context === "council" ? mealOff(dateKey) : null;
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
        ? `학사일정 ${school.length}건 · 학생회 일정 ${council.length}건${duty ? " · 급식선도 " + duty.team : mealSkipped ? " · 급식 없음" : ""}`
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
              ${canWrite ? h`<div class="sch-actions">
                <button class="btn btn-secondary btn-sm" data-action="sched-edit" data-arg="school|${e.id}">수정</button>
                <button class="btn btn-ghost btn-sm text-danger" data-action="sched-del" data-arg="school|${e.id}">삭제</button>
              </div>` : ""}
            </article>`)}

          ${duty ? h`
            <article class="sch-item is-duty">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-duty">급식선도</span>${duty.team}${duty.friday ? " · 금요일 8주 순환" : ""}</div>
                <div class="sch-meta">
                  <span>${icon("clock")} ${store.state.seondo.duty.lunch.start} – ${store.state.seondo.duty.lunch.end}</span>
                  <span>${icon("users")} ${duty.members.length ? duty.members.map((m) => m.name).join(" · ") : "조원 미배정"}</span>
                </div>
              </div>
              <span class="sch-lock">${icon("refresh")} 자동</span>
            </article>` : ""}

          ${mealSkipped ? h`
            <article class="sch-item is-duty is-off">
              <div class="sch-main">
                <div class="sch-title"><span class="sch-type is-duty">급식선도</span>급식 없음</div>
                <div class="sch-meta">
                  <span>${icon("info")} ${mealSkipped.note ? mealSkipped.note + "로 " : ""}이 날은 급식이 없어 선도가 없어요.</span>
                </div>
              </div>
              <span class="sch-lock">${icon("refresh")} 자동</span>
            </article>` : ""}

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

          ${!school.length && !council.length && !duty && !mealSkipped ? h`<p class="sch-empty">${icon("calendar")} 이 날짜에 등록된 일정이 없어요.</p>` : ""}
        </div>

        ${canWrite ? h`
          <div class="sch-form-head">
            <h3>${editingEv ? "일정 수정" : "새 일정 등록"}</h3>
            ${editingEv ? h`<button class="btn btn-ghost btn-sm" data-action="sched-cancel">수정 취소</button>` : ""}
          </div>
          <div class="type-switch">
            <button type="button" class="type-btn council ${type === "council" ? "is-on" : ""}" data-action="sched-type" data-arg="council">학생회 일정</button>
            <button type="button" class="type-btn school ${type === "school" ? "is-on" : ""}" data-action="sched-type" data-arg="school">학사일정</button>
          </div>
          <div class="sch-form">
            <div class="field">
              <label class="label" for="schTitle">제목</label>
              <input class="input" id="schTitle" value="${v("title")}" placeholder="${type === "school" ? "예: 2학기 기말고사" : "예: 학생회 정기회의"}" autocomplete="off">
            </div>
            ${type === "school" ? h`
              <div class="field-row">
                <div class="field">
                  <label class="label" for="schStart">시작일</label>
                  <input class="input" id="schStart" type="date" value="${editSchool ? String(editSchool.start).slice(0, 10) : draft.start || dateKey}">
                </div>
                <div class="field">
                  <label class="label" for="schEnd">종료일</label>
                  <input class="input" id="schEnd" type="date" value="${editSchool ? String(editSchool.end).slice(0, 10) : draft.end || dateKey}">
                </div>
                <div class="field">
                  <label class="label" for="schCategory">구분</label>
                  <select class="select" id="schCategory">
                    ${["학사", "시험", "행사", "학생회"].map((c) => h`<option ${v("category", "학사") === c ? "selected" : ""}>${c}</option>`)}
                  </select>
                </div>
              </div>` : h`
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
              </div>`}
            <div class="field">
              <label class="label" for="schMemo">${type === "school" ? "안내" : "상세 메모"}</label>
              <textarea class="textarea" id="schMemo" style="min-height:64px" placeholder="준비물·안내 사항 (선택)">${type === "school" ? v("memo") || v("desc") : v("memo")}</textarea>
            </div>
          </div>` : h`<p class="sch-readonly">${icon("lock")} 일정 등록·수정은 학생회 워크스페이스에서 합니다.</p>`}
      `,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${canWrite ? h`<button class="btn" data-action="sched-save" data-arg="${dateKey}">${editingEv ? h`${icon("check")} 수정 완료` : h`${icon("plus")} 일정 등록`}</button>` : ""}`,
    });
  };
})();
