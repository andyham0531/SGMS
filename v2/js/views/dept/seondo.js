/* ============================================================
   SGMS v2 — 선도부
   아침선도(매주 월요일) · 급식선도(1·2학년 격주, 월~목 2명씩) · 우산 대여
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* 다음 2주 순환 — 학년 주와 금요일 조 */
  function rotationList() {
    const [n1, n2] = S.duty.upcoming(2);
    return h`
      <section class="card card-pad">
        <div class="sec-head"><h2>다음 순환</h2><span class="badge badge-neutral">2주 뒤까지</span></div>
        ${[n1, n2].map((w) => h`
          <div class="rot-row">
            <span class="rot-week">${S.duty.weekLabel(w)}</span>
            <span class="rot-grade">${w.grade}학년 주</span>
            <span class="rot-fri">금요일 ${w.days[4].serving ? w.days[4].pair : "급식 없음"}</span>
          </div>`)}
        <div class="helper mt-8">학년은 격주, 금요일은 A→E→B→F→C→G→D→H 8주 순환 — 급식이 없는 날은 서지 않고 다음 주 순서도 밀리지 않아요.</div>
      </section>`;
  }

  S.deptViews.seondo = {
    render(tab, dept, { editable }) {
      const st = store.state.seondo;
      const today = U.ymd(new Date());
      const stats = store.umbrellaStats();
      const plan = S.duty.todayPlan();

      if (tab === "morning") {
        return S.views.morningDuty({ editable });
      }

      if (tab === "umbrella") {
        store.syncUmbrellaOverdue();
        const umbrellaList = store.umbrellaList();
        const overdue = umbrellaList.filter((u) => u.overdue > 0);
        /* 학생이 사진으로 반납한 건 — 선도부가 확인하면 사진을 지운다. */
        const pendingPhotos = umbrellaList.filter((u) => u.returnPhoto && u.returnPhoto.dataUrl);
        const recentReturns = umbrellaList
          .filter((u) => u.status === "free" && u.returnedAt)
          .sort((a, b) => String(b.returnedAt).localeCompare(String(a.returnedAt)))
          .slice(0, 4);
        return h`
          ${store.canManageUmbrella() && S.umbRemindCard ? S.umbRemindCard() : ""}

          <div class="sec-head sec-head-wrap mt-16">
            <div><h2>반납 확인</h2><div class="sec-sub">학생이 올린 반납 사진을 확인하면 그 즉시 사진이 삭제돼요.</div></div>
            <div class="sec-head-actions">
              <span class="badge ${pendingPhotos.length ? "badge-warn" : "badge-neutral"}">확인 대기 ${pendingPhotos.length}건</span>
              <button class="btn btn-secondary btn-sm" data-action="umb-qr-sheet">${icon("file")} QR 안내판 인쇄</button>
            </div>
          </div>
          <section class="card card-pad">
            ${pendingPhotos.length ? h`
              <div class="umb-check-list">
                ${pendingPhotos.map((u) => h`
                  <div class="umb-check-row">
                    <button class="umb-check-photo" data-action="umb-photo-view" data-arg="${u.number}" aria-label="${u.number}번 우산 반납 사진 크게 보기">
                      <img src="${u.returnPhoto.dataUrl}" alt="${u.number}번 우산 반납 사진">
                    </button>
                    <div class="grow">
                      <div class="umb-check-title"><b>${u.number}번 우산</b> · ${u.returnedName || "이름 없음"}${u.returnedStudentId ? h`<span class="faint" style="font-size:11px"> ${u.returnedStudentId}</span>` : ""}</div>
                      <div class="umb-check-sub">${u.returnedAt ? U.dateLabel(u.returnedAt) + " " + U.timeLabel(u.returnedAt) : ""} 반납${u.returnOverdue ? ` · ${u.returnOverdue}일 연체` : ""}${u.returnPhoto.bytes ? ` · 사진 ${U.bytesLabel(u.returnPhoto.bytes)}` : ""}</div>
                    </div>
                    <button class="btn btn-sm" data-action="umb-confirm-return" data-arg="${u.number}">${icon("check")} 확인 완료</button>
                  </div>`)}
              </div>` : h`<div class="callout callout-muted">${icon("checkCircle")}<div>확인할 반납 사진이 없어요. 학생이 우산을 반납하면 이 자리에 사진이 올라와요.</div></div>`}
            ${recentReturns.length ? h`
              <div class="umb-check-recent">
                <span class="faint" style="font-size:11px">최근 반납</span>
                ${recentReturns.map((u) => h`<span class="umb-check-chip">${u.number}번 · ${u.returnedName || "—"} · ${u.returnCheckedAt ? "확인 완료(사진 삭제)" : u.returnPhoto ? "확인 대기" : "서면 반납"}</span>`)}
              </div>` : ""}
          </section>

          <div class="split-main mt-16">
            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">우산 보관함</h2><div class="section-desc">대여자 이름은 선도부만 볼 수 있습니다.</div></div>
                <span class="badge badge-neutral">15번까지</span>
              </div>
              <div class="card-body" style="padding-top:10px">
                <div class="umbrella-grid">
                  ${umbrellaList.map((u) => h`
                    <div class="umbrella ${u.status === "rent" ? (u.overdue ? "overdue" : "rented") : ""}">
                      <div class="no"><span>${u.number}번</span><span class="dot" style="width:5px;height:5px;border-radius:50%;background:currentColor"></span></div>
                      <div class="st">${u.status === "free" ? "대여 가능" : u.name + " · " + (u.overdue ? "연체 " + u.overdue + "일" : U.dateLabel(u.due) + " 반납")}</div>
                      ${u.status === "rent" && editable
                        ? h`<button class="btn btn-secondary btn-sm mt-8" style="height:26px;width:100%;font-size:11px" data-action="sd-umbrella-return" data-arg="${u.number}">반납 처리</button>`
                        : ""}
                    </div>`)}
                </div>
              </div>
            </section>

            <div class="stack-16">
              <section class="card">
                <div class="card-head"><h2 class="section-title">연체 관리</h2><span class="badge badge-danger">${overdue.length}건</span></div>
                <div class="card-body" style="padding-top:4px">
                  ${overdue.length ? overdue.map((u) => h`
                    <div class="list-row" style="padding:10px 0">
                      ${UI.avatar(u.name, "avatar-sm")}
                      <div class="main"><div class="title">${u.name} <span class="faint" style="font-size:10.5px">${u.studentId}</span></div><div class="sub">${u.number}번 우산 · ${u.overdue}일 연체</div></div>
                      <button class="btn btn-secondary btn-sm" data-action="sd-umbrella-return" data-arg="${u.number}">반납</button>
                    </div>`) : UI.empty("checkCircle", "연체가 없어요", "모두 기한 안에 반납했습니다.")}
                </div>
              </section>
              <div class="callout callout-warn">${icon("alert")}<div>연체 1일부터 <b>30일 대여 제한</b>이 적용됩니다. 위 “반납 독촉 알림”으로 학생 기기에 바로 알릴 수 있어요(문자 발송은 따로).</div></div>
            </div>
          </div>

          <div class="sec-head mt-24"><h2>대여 기록</h2><span class="faint" style="font-size:11.5px">최근 대여·반납</span></div>
          <div class="card table-wrap">
            <table class="table">
              <thead><tr><th>번호</th><th>학생</th><th>학번</th><th>대여</th><th>반납 기한</th><th>상태</th></tr></thead>
              <tbody>
                ${umbrellaList.filter((u) => u.status === "rent").map((u) => h`
                  <tr>
                    <td class="t-strong">${u.number}번</td>
                    <td>${u.name}</td>
                    <td>${u.studentId}</td>
                    <td>${U.dateLabel(store.umbrellaDueInfo(u).rentedAtYmd, true)}</td>
                    <td>${U.dateLabel(u.due)}</td>
                    <td>${u.overdue ? h`<span class="badge badge-danger">${u.overdue}일 연체</span>` : UI.badge("rent")}</td>
                  </tr>`)}
              </tbody>
            </table>
          </div>
        `;
      }

      if (tab === "duty") {
        const week = S.duty.week();
        /* 아침선도는 선도부장·차장이 함께 선다 — 이름을 코드에 박지 않고 부서 명단에서 뽑는다. */
        const seondoMembers = store.usersInDept("seondo");
        const morningNames = [
          ...seondoMembers.filter((u) => /부장/.test(String(u.position || ""))),
          ...seondoMembers.filter((u) => /차장/.test(String(u.position || ""))),
        ].slice(0, 2).map((u) => u.name);
        return h`
          <div class="grid grid-2 duty-rule-grid">
            ${S.duty.widgets.morningCard({ todayPlan: plan })}
            <section class="card card-pad">
              <div class="sec-head"><h2>급식선도 규칙</h2><span class="badge badge-info">1→2학년 격주</span></div>
              <details class="duty-rules">
                <summary>규칙 자세히 보기</summary>
              <ul class="rule-list">
                <li>학생회는 <b>1·2학년이 각 8명</b>이라, <b>A~H조 8개 조에 2명씩</b> 들어갑니다.</li>
                <li>한 주는 <b>한 학년</b>이 맡고, 다음 주에 다음 학년으로 넘어갑니다 — <b>1학년 → 2학년</b> 순서입니다(3학년은 서지 않습니다).</li>
                <li><b>2주 단위 8개 조</b>입니다. <b>1주차(홀수 주)</b> 월~목 = A·B·C·D조, <b>2주차(짝수 주)</b> 월~목 = E·F·G·H조 — 각 <b>2명</b>이라 서로 겹치지 않습니다.</li>
                <li><b>A~H조 편성은 한 번 정하면 바꾸기 전까지 그대로</b>입니다. 날짜마다 다시 정하지 않습니다.</li>
                <li>금요일은 <b>8주 순환</b> — 1주 A → 2주 E → 3주 B → 4주 F → 5주 C → 6주 G → 7주 D → 8주 H.</li>
                <li><b>급식이 있는 날만</b> 섭니다. 기말고사·휴업일·공휴일·방학처럼 급식이 없는 날은 빠지고, <b>그 조가 다음 주로 밀리지 않아요</b> — 다음 주는 원래 순서 그대로 이어집니다.</li>
                <li>시간은 ${store.state.seondo.duty.lunch.start} – ${store.state.seondo.duty.lunch.end}, 장소는 ${store.state.seondo.duty.lunch.place}입니다.</li>
              </ul>
              </details>
              <div class="helper mt-8">한 주는 한 학년(1→2학년), 월~목은 A~D·E~H조가 2주씩, 금요일은 8주 순환으로 맡아요.</div>
            </section>
          </div>

          ${S.duty.widgets.weekCard({ editable })}

          ${S.duty.widgets.rostersCard({ editable, week })}

          <div class="split-main mt-16">
            <section class="card">
              <div class="card-head">
                <div><h2 class="section-title">이번 주 근무표</h2><div class="section-desc">${S.duty.weekLabel(week)}</div></div>
              </div>
              <div class="table-wrap duty-table-wrap">
              <table class="table duty-table">
                <thead><tr><th>날짜</th><th>아침선도 (07:30–08:55)</th><th>급식선도 (${store.state.seondo.duty.lunch.start})</th><th>조원</th></tr></thead>
                <tbody>
                  ${week.days.map((d) => h`
                    <tr class="${d.isToday ? "is-today" : ""} ${d.serving ? "" : "is-off"}">
                      <td class="t-strong">${d.label} ${d.day.getMonth() + 1}/${d.day.getDate()}${d.isToday ? U.raw(' <span class="badge badge-info">오늘</span>') : ""}</td>
                      <td>${d.dow === 1 ? (morningNames.length ? morningNames.join(" · ") : h`<span class="faint">미배정</span>`) : h`<span class="faint">—</span>`}</td>
                      <td>${d.serving
                        ? h`${d.pair}${d.friday ? h` <span class="faint">순환</span>` : ""}`
                        : h`<span class="faint">급식 없음${d.mealNote ? " · " + d.mealNote : ""}</span>`}</td>
                      <td>${d.serving
                        ? (d.members.length ? d.members.map((u) => u.name).join(" · ") : h`<span class="faint">미배정</span>`)
                        : h`<span class="faint">—</span>`}</td>
                    </tr>`)}
                </tbody>
              </table>
              </div>
              <div class="duty-list">
                ${week.days.map((d) => h`
                  <div class="dl-row ${d.isToday ? "is-today" : ""} ${d.serving ? "" : "is-off"}">
                    <span class="dl-day">${d.label}<b>${d.day.getMonth() + 1}/${d.day.getDate()}</b></span>
                    <span class="dl-info">
                      ${d.serving ? h`<b>${d.pair}</b>${d.friday ? " · 월~목 순환" : ""}` : h`<b class="is-off">급식 없음</b>${d.mealNote ? " · " + d.mealNote : ""}`}
                      <span>${d.serving ? (d.members.length ? d.members.map((u) => u.name).join(" · ") : "미배정") : "이 날은 서지 않아요"}</span>
                    </span>
                    <span class="dl-morning">${d.dow === 1 ? "아침선도" : ""}</span>
                  </div>`)}
              </div>
              <div class="panel-foot">
                <div class="row gap-8"><span class="faint" style="font-size:11px">근무 변경은 선도부 채널에서 공유한 뒤 반영해 주세요.</span><span class="grow"></span><a class="sec-link" href="#/messages/dept-seondo">선도부 채널 ${icon("arrowRight")}</a></div>
              </div>
            </section>

            <div class="stack-16">
              ${rotationList()}
              <section class="card card-pad">
                <div class="sec-head"><h2>선도부</h2><span class="faint" style="font-size:11.5px">${store.usersInDept("seondo").length}명</span></div>
                <div class="stack-16">
                  ${store.usersInDept("seondo").map((u) => h`
                    <div class="row gap-10">
                      ${UI.avatar(u, "avatar-sm")}
                      <div class="grow"><div style="font-size:12.5px;font-weight:600">${u.name}</div><div class="faint" style="font-size:10.5px">${u.position}</div></div>
                    </div>`)}
                  ${UI.kv("학생부", "담당 선생님이 함께 지도")}
                  ${UI.kv("아침선도", "매주 월요일 07:30 – 08:55")}
                </div>
              </section>
              <div class="callout">${icon("info")}<div><b>조원 수정</b>에서 A~H조에 2명씩 정하면 선도부·회장단·선생님 화면에 함께 저장돼요. 개인정보라 기본은 비워 두었어요.</div></div>
            </div>
          </div>
        `;
      }

      /* 오늘의 기록 — 아침선도 · 급식선도 기록을 한자리에 모아 구분 배지로 보여 준다. */
      const localDay = (iso) => {
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? String(iso || "").slice(0, 10) : U.ymd(d);
      };
      const hhmm = (iso) => {
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      };
      const dayRows = [];
      st.records.filter((r) => r.date === today).forEach((r) => {
        dayRows.push({ key: r.id, type: r.type, studentId: r.studentId, name: r.name, detail: `${r.count}회`, score: r.points ? `벌점 ${r.points}점` : "-", at: "", ts: 0 });
      });
      (st.morningRecords || []).filter((r) => localDay(r.createdAt) === today).forEach((r) => {
        dayRows.push({ key: r.id, type: "아침", studentId: r.studentId, name: r.studentName, detail: r.reason, score: `${r.score}점`, at: hhmm(r.createdAt), ts: new Date(r.createdAt).getTime() || 0 });
      });
      Object.values(st.lunchCounts || {}).filter((e) => localDay(e.lastAt) === today).forEach((e) => {
        const penalty = Math.floor((e.count || 0) / 2);
        dayRows.push({ key: "l" + e.studentId, type: "급식", studentId: e.studentId, name: e.studentName, detail: `누적 ${e.count}회`, score: penalty ? `벌점 ${penalty}점` : "-", at: hhmm(e.lastAt), ts: new Date(e.lastAt).getTime() || 0 });
      });
      dayRows.sort((a, b) => b.ts - a.ts);
      const morningCount = dayRows.filter((r) => r.type === "아침").length;
      const lunchCount = dayRows.filter((r) => r.type === "급식").length;

      return h`

        <div class="rec-bar">
          <div class="rec-bar-text">
            <b>오늘의 기록</b>
            <span>아침 ${morningCount}건 · 급식 ${lunchCount}건</span>
          </div>
          <div class="rec-bar-actions">
            <a class="btn btn-secondary btn-sm" href="#/dept/seondo/morning">${icon("sun")} 아침선도</a>
            <a class="btn btn-sm" href="#/council/lunch">${icon("meal")} 급식선도</a>
          </div>
        </div>

        <section class="card only-wide">
          <div class="table-wrap">
            <table class="table record-table">
              <thead><tr><th>구분</th><th>학번</th><th>이름</th><th>내용</th><th class="num">점수</th><th class="num">시각</th></tr></thead>
              <tbody>
                ${dayRows.length ? dayRows.map((r) => h`
                  <tr>
                    <td><span class="rec-badge ${r.type === "아침" ? "is-morning" : "is-lunch"}">${r.type}</span></td>
                    <td class="t-strong">${r.studentId}</td>
                    <td>${r.name}</td>
                    <td>${r.detail}</td>
                    <td class="num ${/벌점/.test(r.score) ? "penalty-cell" : ""}">${r.score}</td>
                    <td class="num faint nowrap">${r.at || "—"}</td>
                  </tr>`) : h`<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">오늘 기록이 없습니다. 아침선도·급식선도 화면에서 기록해 주세요.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>

        <div class="rec-list">
          ${dayRows.length ? dayRows.map((r) => h`
            <div class="rec-row">
              <span class="rec-badge ${r.type === "아침" ? "is-morning" : "is-lunch"}">${r.type}</span>
              <span class="rec-main"><b>${r.name}</b><em>${r.studentId} · ${r.detail}${r.at ? " · " + r.at : ""}</em></span>
              <span class="rec-score ${/벌점/.test(r.score) ? "is-pen" : ""}">${r.score}</span>
            </div>`) : h`<p class="faint" style="padding:18px;text-align:center;font-size:12px">오늘 기록이 없습니다. 아침선도·급식선도 화면에서 기록해 주세요.</p>`}
        </div>
      `;
    },
  };
})();
