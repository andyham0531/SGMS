/* ============================================================
   SGMS v2 — 선도 근무 규칙과 위젯 (2026-12-07)
   · 아침선도: 매주 월요일 07:30~08:55, 선도부장·차장 + 학생부 선생님
   · 급식선도: 12:00~12:25 · 1·2학년 격주(1학년 → 2학년) · A~H조 8개를 2주 단위로 고정
     1주차 월~목 = A·B·C·D, 2주차 월~목 = E·F·G·H (각 조 2명, 서로 겹치지 않음)
     금요일은 8주 주기: A → E → B → F → C → G → D → H (홀수 주 A~D, 짝수 주 E~H)
   · A~H조 편성은 한 번 정하면 바꾸기 전까지 그대로 쓴다. 조원은 날짜별이 아니라
     조 단위로 저장하고(store.dutyRoster), 선도부가 화면에서 저장할 때만 갱신한다.
   조원 이름은 개인정보라 기본값을 비워 두고, 선도부가 화면에서 배정한다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const h = U.html;
  const icon = S.icon;
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];

  function config() {
    /* 불러온 설정을 운영 기준(12:00–12:25 · 1→2학년)으로 먼저 맞춘다. */
    if (S.store && S.store.fixDutyConfig) S.store.fixDutyConfig();
    return S.store.state.seondo.duty;
  }

  function mondayOf(date) {
    const d = U.startOfDay(date);
    return U.addDays(d, -((d.getDay() + 6) % 7));
  }

  function mod(n, m) {
    return ((n % m) + m) % m;
  }

  /* 요일 → 조 (금요일은 주차 순서) — 스토어와 같은 규칙을 쓴다. */
  function teamFor(date) {
    return S.store.dutyTeamForDate(U.ymd(date));
  }

  function rosterOf(team) {
    return team ? S.store.dutyRoster(team).map((id) => S.store.user(id)).filter(Boolean) : [];
  }

  /* ── 그날 급식(중식)이 있는지 ──────────────────────────
     급식선도는 급식이 있는 날에만 선다.
     · NEIS 월간 급식을 먼저 믿는다(neis.hasLunch → true/false).
     · 아직 안 받은 달(로딩 중·먼 달)은 학사일정으로 걸러 낸다 —
       고사·시험·방학·휴업·공휴일·재량휴업일이 있는 날은 급식이 없다고 본다.
       이 판정은 schoolScheduleRaw(원본)를 본다. 화면 달력에서는 「방학중」·
       「토요휴업일」을 빼지만, “그날 급식이 없다”는 판단에는 여전히 써야 하기 때문이다.
     · NEIS 응답이 도착하면 neis.ensureLunchMonth가 화면을 다시 그려 준다. */
  const CLOSED_DAY = /고사|시험|평가|방학|휴업|공휴일|재량|개교기념|성탄|신정|설날|추석|어린이날|현충일|광복절|개천절|한글날|삼일절|석가탄신일|근로자의날/;

  function mealInfo(dateYmd) {
    const ymd = String(dateYmd || "").slice(0, 10);
    const d = new Date(ymd + "T00:00:00");
    const dow = d.getDay();
    if (dow === 0 || dow === 6) return { lunch: false, known: true, note: "주말" };
    const neis = S.neis;
    if (neis && neis.ensureLunchMonth) neis.ensureLunchMonth(ymd);
    const known = neis && neis.hasLunch ? neis.hasLunch(ymd) : null;
    const events = S.store && S.store.schoolScheduleRaw ? S.store.schoolScheduleRaw() : [];
    const onDay = events.filter((e) => ymd >= String(e.start).slice(0, 10) && ymd <= String(e.end).slice(0, 10));
    const blocking = onDay.find((e) => CLOSED_DAY.test(String(e.title || "")));
    if (known === true) return { lunch: true, known: true, note: "" };
    /* NEIS가 없음으로 확인된 날도 왜 없는지(기말고사 등)는 학사일정에서 가져온다 */
    if (known === false) return { lunch: false, known: true, note: blocking ? blocking.title : "" };
    if (blocking) return { lunch: false, known: false, note: blocking.title };
    return { lunch: true, known: false, note: "" };
  }

  /* 달력·날짜 창에서 쓰는 당번 — 급식이 없는 날은 serving: false로 돌려준다. */
  function dutyOn(dateKey) {
    const ymd = String(dateKey || "").slice(0, 10);
    const d = new Date(ymd + "T00:00:00");
    const dow = d.getDay();
    if (dow < 1 || dow > 5) return null;
    const meal = mealInfo(ymd);
    if (!meal.lunch) return { team: null, members: [], friday: dow === 5, serving: false, mealNote: meal.note, mealKnown: meal.known };
    const team = teamFor(d);
    if (!team) return null;
    const members = S.store.dutyRoster(team).map((id) => S.store.user(id)).filter(Boolean);
    return { team, members, friday: dow === 5, serving: true, mealNote: "", mealKnown: meal.known };
  }

  /* 다음에 실제로 서는 날 — 급식이 없는 날은 건너뛴다. */
  function nextServing(date = new Date(), max = 21) {
    const base = U.startOfDay(date);
    for (let i = 1; i <= max; i += 1) {
      const d = U.addDays(base, i);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const ymd = U.ymd(d);
      if (!mealInfo(ymd).lunch) continue;
      const team = teamFor(d);
      if (!team) continue;
      return { date: ymd, day: d, pair: team };
    }
    return null;
  }

  /* 한 주의 급식선도 계획 */
  function week(date = new Date()) {
    const c = config();
    const monday = mondayOf(date);
    const anchor = mondayOf(new Date(c.lunch.anchor + "T00:00:00"));
    const weeks = Math.round((monday - anchor) / (7 * U.DAY));
    const cycle = c.lunch.gradeCycle;
    const grade = cycle[mod(weeks, cycle.length)];
    const teams = c.lunch.teams;
    const half = Math.floor(teams.length / 2) || teams.length;
    const cycleWeek = mod(weeks, 2) + 1; /* 1 = 홀수 주, 2 = 짝수 주 */
    const group = cycleWeek === 1 ? teams.slice(0, half) : teams.slice(half);
    const fridayIdx = (((Math.floor(weeks / 2) % half) + half) % half) + (cycleWeek === 1 ? 0 : half);
    const todayYmd = U.ymd(new Date());
    const days = [0, 1, 2, 3, 4].map((i) => {
      const d = U.addDays(monday, i);
      const ymd = U.ymd(d);
      const pair = teamFor(d);
      const ids = pair ? S.store.dutyRoster(pair) : [];
      const meal = mealInfo(ymd);
      return {
        date: ymd,
        day: d,
        dow: d.getDay(),
        label: DOW[d.getDay()],
        pair,
        friday: i === 4,
        isToday: ymd === todayYmd,
        isPast: ymd < todayYmd,
        serving: meal.lunch,
        mealKnown: meal.known,
        mealNote: meal.note,
        members: meal.lunch ? ids.map((id) => S.store.user(id)).filter(Boolean) : [],
      };
    });
    return { monday, weeks, grade, fridayIdx, days, cycle, teams, cycleWeek, group };
  }

  function nextMonday(date = new Date()) {
    const d = U.startOfDay(date);
    const add = (8 - d.getDay()) % 7 || 7;
    return U.addDays(d, d.getDay() === 1 ? 7 : add);
  }

  function todayPlan(date = new Date()) {
    const w = week(date);
    const c = config();
    const d = U.startOfDay(date);
    const cell = w.days.find((x) => x.date === U.ymd(d)) || null;
    const morning = {
      ...c.morning,
      active: d.getDay() === c.morning.weekday,
      leaders: c.morning.leaders.map((id) => S.store.user(id)).filter(Boolean),
    };
    const lunch = {
      ...c.lunch,
      grade: w.grade,
      pair: cell && cell.serving ? cell.pair : null,
      friday: cell ? cell.friday : false,
      members: cell ? cell.members : [],
      off: !cell || !cell.serving,
      weekend: !cell,
      serving: cell ? cell.serving : false,
      mealKnown: cell ? cell.mealKnown : true,
      mealNote: cell ? cell.mealNote : "",
    };
    return { week: w, morning, lunch, nextMonday: nextMonday(d), nextServing: nextServing(d) };
  }

  /* 앞으로 n주 순환 */
  function upcoming(n = 2, from = new Date()) {
    const base = week(from);
    return Array.from({ length: n }, (_, i) => {
      const monday = U.addDays(base.monday, 7 * (i + 1));
      return week(monday);
    });
  }

  function weekLabel(w) {
    const a = new Date(w.monday);
    const b = U.addDays(w.monday, 4);
    return `${a.getMonth() + 1}월 ${a.getDate()}일 – ${b.getMonth() + 1}월 ${b.getDate()}일`;
  }

  function names(ids) {
    return ids.map((id) => S.store.user(id)?.name).filter(Boolean);
  }

  function savedLabel() {
    const at = config().lunch.rostersSavedAt;
    if (!at) return "";
    const d = new Date(at);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} 저장`;
  }

  /* ── 위젯: 이번 주 급식선도 ─────────────────────────── */
  function weekCard(opts = {}) {
    const w = opts.week || week();
    const editable = opts.editable !== false;
    const c = config();
    const offDays = w.days.filter((d) => !d.serving);
    const servingCount = w.days.length - offDays.length;
    const offByNote = {};
    offDays.forEach((d) => {
      const k = d.mealNote || "급식 없음";
      (offByNote[k] = offByNote[k] || []).push(d.label);
    });
    const offText = Object.keys(offByNote).map((k) => `${offByNote[k].join("·")} ${k}`).join(", ");
    return h`
      <section class="card duty-week-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">이번 주 급식선도</h2>
            <div class="section-desc">${weekLabel(w)} · ${w.grade}학년 주 · ${w.cycleWeek}주차 (${w.group.join(" · ")})</div>
          </div>
          <span class="badge badge-info">${c.lunch.start} – ${c.lunch.end}</span>
        </div>
        <div class="card-body">
          <div class="dw-grid">
            ${w.days.map((cell) => h`
              <button class="dw-day ${cell.isToday ? "is-today" : ""} ${cell.friday ? "is-fri" : ""} ${cell.isPast ? "is-past" : ""} ${cell.serving ? "" : "is-off"}"
                data-action="${editable ? "duty-assign" : "duty-day"}" data-arg="${cell.date}"
                ${editable ? "" : "disabled"}
                aria-label="${cell.label}요일 ${cell.serving ? cell.pair || "" : "급식 없음"} ${cell.serving ? cell.members.map((m) => m.name).join(" ") : cell.mealNote}">
                <span class="dw-dow">${cell.label}</span>
                <span class="dw-date">${cell.day.getMonth() + 1}/${cell.day.getDate()}</span>
                <span class="dw-pair ${cell.serving ? "" : "is-off"}">${cell.serving ? cell.pair : "급식 없음"}</span>
                <span class="dw-people">
                  ${!cell.serving
                    ? h`<span class="dw-empty">${cell.mealNote || "—"}</span>`
                    : cell.members.length
                      ? cell.members.map((m) => h`<span class="dw-name">${m.name}</span>`)
                      : h`<span class="dw-empty">미배정</span>`}
                </span>
                ${cell.friday && cell.serving ? h`<span class="dw-flag">8주 순환</span>` : ""}
                ${cell.isToday ? h`<span class="dw-now">오늘</span>` : ""}
              </button>`)}
          </div>
          ${offDays.length ? h`
            <div class="dw-off-note">
              ${icon("info")}
              <span>이 주는 <b>${servingCount}일만 급식</b>이 있어요${offText ? ` · ${offText}` : ""}. 급식이 없는 날은 서지 않고, <b>그 조가 다음 주로 밀리지 않아요</b> — 다음 주는 원래 순서 그대로예요.</span>
            </div>` : ""}
          <div class="dw-rule">
            <span>${icon("users")}이번 주는 <b>${w.grade}학년 주</b> · <b>${w.cycleWeek}주차</b> — 월~목은 <b>${w.days.slice(0, 4).map((d) => d.pair).join(" · ")}</b>가 2명씩 서고, 금요일은 <b>A → E → B → F → C → G → D → H</b> 8주 순서로 돌아가며 맡아요. 학년은 <b>${w.cycle.map((g) => g + "학년").join(" → ")}</b> 순서로 격주이고, 조 편성은 바꿀 때까지 그대로예요.</span>
          </div>
        </div>
        <div class="panel-foot">
          <span class="faint" style="font-size:11px">${editable ? "요일을 누르면 그 조의 조원을 바꿀 수 있어요." : "조원은 선도부가 정합니다."}</span>
          <span class="grow"></span>
          <a class="sec-link" href="#/dept/seondo/duty">선도부 근무표 ${icon("arrowRight")}</a>
        </div>
      </section>`;
  }

  /* ── 위젯: A~H조 편성 (2주 단위 고정) ───────────────── */
  function rostersCard(opts = {}) {
    const c = config();
    const editable = opts.editable !== false;
    const w = opts.week || week();
    const half = Math.floor(c.lunch.teams.length / 2);
    const groups = [
      { key: 1, label: "1주차", teams: c.lunch.teams.slice(0, half) },
      { key: 2, label: "2주차", teams: c.lunch.teams.slice(half) },
    ];
    const todayTeam = w.days.find((d) => d.isToday && d.serving && d.pair)?.pair;
    return h`
      <section class="card duty-roster-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">A~H조 편성</h2>
            <div class="section-desc">2주 단위 고정 — 한 번 정하면 바꾸기 전까지 모든 주에 그대로 씁니다.</div>
          </div>
          <span class="badge badge-neutral">고정 편성</span>
        </div>
        <div class="card-body">
          ${groups.map((g) => h`
            <div class="dt-group ${w.cycleWeek === g.key ? "is-now" : ""}">
              <div class="dt-group-head">
                <span class="dt-group-title">${g.label} · ${g.key === 1 ? "홀수 주" : "짝수 주"} 월~목</span>
                ${w.cycleWeek === g.key ? h`<span class="badge badge-info">이번 주</span>` : ""}
              </div>
              <div class="dt-grid">
                ${g.teams.map((team, i) => {
                  const members = rosterOf(team);
                  return h`
                    <div class="dt-team ${todayTeam === team ? "is-today" : ""}">
                      <div class="dt-head">
                        <span class="dt-name">${team}</span>
                        <span class="dt-day">${DOW[i + 1]}요일</span>
                      </div>
                      <div class="dt-members">
                        ${members.length
                          ? members.map((m) => h`<span class="dt-chip">${UI.avatar(m, "avatar-xs")}${m.name}</span>`)
                          : h`<span class="dt-empty">미배정</span>`}
                      </div>
                      ${editable
                        ? h`<button class="btn btn-secondary btn-sm dt-edit" data-action="duty-edit-team" data-arg="${team}">${icon("edit")} 조원 수정</button>`
                        : ""}
                    </div>`;
                })}
              </div>
            </div>`)}
          <div class="dt-fri">
            <div class="dt-fri-head">
              <span class="dt-fri-title">${icon("refresh")} 금요일 8주 순환</span>
              <span class="dt-now">이번 주 <b>${w.days[4].serving ? w.days[4].pair : "급식 없음"}</b></span>
            </div>
            <div class="dt-fri-track">
              ${c.lunch.teams.map((_, i) => {
                const cycle = [0, 4, 1, 5, 2, 6, 3, 7][i] ?? i;
                const team = c.lunch.teams[cycle];
                return h`<span class="dt-fri-step ${w.days[4].pair === team ? "is-now" : ""}"><em>${i + 1}주</em>${team}</span>`;
              })}
            </div>
          </div>
          <div class="helper mt-8">${savedLabel() || "아직 저장된 조원이 없어요. 조원 수정으로 조마다 2명씩 정해 주세요."}</div>
        </div>
      </section>`;
  }

  /* ── 위젯: 아침선도 (매주 월요일) ──────────────────── */
  function morningCard(opts = {}) {
    const plan = opts.todayPlan || todayPlan();
    const m = plan.morning;
    const when = m.active
      ? `오늘 ${m.start} – ${m.end}`
      : `${U.dateLabel(plan.nextMonday)} (월) ${m.start} – ${m.end}`;
    return h`
      <section class="card duty-morning-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">아침선도</h2>
            <div class="section-desc">매주 월요일 · ${m.start} – ${m.end}</div>
          </div>
          <span class="badge ${m.active ? "badge-warn" : "badge-neutral"}">${m.active ? "오늘" : "다음 월요일"}</span>
        </div>
        <div class="card-body">
          <div class="dm-when">${icon("sun")}${when} · ${m.place}</div>
          <div class="dm-people">
            ${UI.avatarStack(m.leaders, 2, "avatar-sm")}
            <span class="dm-names">${m.leaders.map((u, i) => h`${i ? " · " : ""}<b>${u.name}</b>`)}</span>
            <span class="dm-with">+ ${m.teacher}</span>
          </div>
          <div class="dm-note">${m.note}</div>
        </div>
        <div class="panel-foot">
          <span class="faint" style="font-size:11px">학번과 사유로 기록을 남깁니다.</span>
          <span class="grow"></span>
          <a class="sec-link" href="#/dept/seondo/morning">아침선도 기록 ${icon("arrowRight")}</a>
        </div>
      </section>`;
  }

  /* ── 위젯: 오늘의 선도 (학생회 홈 요약) ─────────────── */
  function todayCard() {
    const plan = todayPlan();
    const l = plan.lunch;
    const m = plan.morning;
    const today = new Date();
    const next = plan.nextServing;
    const nextLabel = next
      ? `${Number(next.date.slice(5, 7))}/${Number(next.date.slice(8, 10))}(${DOW[next.day.getDay()]}) ${next.pair}`
      : "다음 수업일";
    return h`
      <section class="card duty-today-card">
        <div class="card-head">
          <div>
            <h2 class="section-title">오늘의 선도</h2>
            <div class="section-desc">${U.dateFull(today)} · ${plan.week.grade}학년 주</div>
          </div>
          <span class="badge badge-info">선도부</span>
        </div>
        <div class="card-body duty-rows">
          <div class="duty-row ${m.active ? "is-now" : ""}">
            <span class="dr-ic sun">${icon("sun")}</span>
            <span class="dr-body">
              <span class="dr-t">아침선도 ${m.active ? "· 오늘" : `· ${U.dateLabel(plan.nextMonday)} 월요일`}</span>
              <span class="dr-m">${m.start} – ${m.end} · ${m.place}</span>
            </span>
            <span class="dr-who">${m.leaders.map((u) => u.name).join(" · ")}<em>+ ${m.teacher}</em></span>
          </div>
          <div class="duty-row ${!l.off ? "is-now" : "is-off"}">
            <span class="dr-ic meal">${icon("meal")}</span>
            <span class="dr-body">
              <span class="dr-t">급식선도 ${l.pair ? "· " + l.pair : l.serving ? "" : "· 급식 없음"}</span>
              <span class="dr-m">${l.serving ? `${l.start} – ${l.end} · ${l.place}` : `${l.mealNote ? l.mealNote + " · " : l.weekend ? "주말 · " : ""}오늘은 급식선도가 없어요`}</span>
            </span>
            <span class="dr-who">${l.serving
              ? (l.members.length ? names(l.members.map((u) => u.id)).join(" · ") : l.grade + "학년 · 2명") + (l.friday ? "<em>금요일 순환</em>" : "")
              : `다음 ${nextLabel}`}</span>
          </div>
        </div>
        <div class="duty-next">
          ${icon("refresh")}
          <span>다음 주 <b>${upcoming(1)[0].grade}학년 주</b> · 금요일은 <b>${config().lunch.teams[upcoming(1)[0].fridayIdx]}</b> 차례 · 급식 없는 날은 다음 주로 밀리지 않아요</span>
        </div>
      </section>`;
  }

  S.duty = {
    week,
    weekLabel,
    todayPlan,
    upcoming,
    nextMonday,
    nextServing,
    mealInfo,
    dutyOn,
    hasLunch: (ymd) => mealInfo(ymd).lunch,
    names,
    teamFor,
    rosterOf,
    widgets: { weekCard, rostersCard, morningCard, todayCard },
  };
})();
