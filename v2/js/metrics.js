/* ============================================================
   SGMS v2 — 화면 공용 지표 계산
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const store = S.store;

  S.metrics = {
    dept(deptId) {
      const st = store.state;
      if (deptId === "seondo") {
        /* 근무 완료는 기록으로 판단하기 어려워, A~H조 고정 편성이 채워진 정도를 보여 준다. */
        const lunch = store.dutyLunch();
        const teams = lunch.teams || [];
        const filled = teams.filter((t) => store.dutyRoster(t).length >= (lunch.perDay || 2)).length;
        const records = st.seondo.records.filter((r) => r.date === U.ymd(new Date())).length;
        return { pct: U.pct(filled, teams.length || 4), label: `조 편성 ${filled}/${teams.length || 4}` };
      }
      if (deptId === "rights") {
        const all = st.rights.asks;
        const done = all.filter((a) => a.status === "done").length;
        return { pct: U.pct(done, all.length), label: `답변 ${done}/${all.length}건` };
      }
      if (deptId === "promo") {
        const all = st.promo.posts;
        const done = all.filter((p) => p.status === "published").length;
        return { pct: U.pct(done, all.length), label: `게시 ${done}/${all.length}건` };
      }
      if (deptId === "budget") {
        const spent = store.budgetSpent();
        return { pct: U.pct(spent, st.budget.total), label: `집행 ${U.won(spent)}원` };
      }
      if (deptId === "arts") {
        const all = st.arts.posters;
        const done = all.filter((p) => p.status === "final").length;
        return { pct: U.pct(done, all.length), label: `최종 ${done}/${all.length}건` };
      }
      if (deptId === "planning") {
        const all = st.planning.proposals;
        const done = all.filter((p) => p.status === "approved").length;
        return { pct: U.pct(done, all.length), label: `승인 ${done}/${all.length}건` };
      }
      if (deptId === "sports") {
        const sports = st.sports.sportsList.length;
        return { pct: 64, label: `종목 ${sports}개 확정` };
      }
      return { pct: 0, label: "" };
    },

    pendingCount() {
      return store.pendingUsers().length;
    },
    openAsks() {
      return store.state.rights.asks.filter((a) => a.status !== "done" && a.status !== "rejected").length;
    },
    proposalsToReview() {
      return store.state.planning.proposals.filter((p) => p.status === "submitted").length;
    },
    weekEvents() {
      const start = U.startOfDay(new Date());
      const end = U.addDays(start, 7);
      return store.schoolSchedule().filter((e) => {
        const s = new Date(e.start);
        return s >= start && s < end;
      });
    },
    nextEvent() {
      return [...store.schoolSchedule()]
        .filter((e) => new Date(e.end) >= U.startOfDay(new Date()))
        .sort((a, b) => new Date(a.start) - new Date(b.start))[0];
    },
    budgetRate() {
      return U.pct(store.budgetSpent(), store.state.budget.total);
    },
  };
})();
