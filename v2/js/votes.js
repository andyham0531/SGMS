/* ============================================================
   SGMS v2 — 학교 투표 (실명 확인형 · 1인 1표)

   · db.js 의 SCHEMA(상태 ↔ Firestore 목록 동기화)에는 넣지 않는다.
     투표는 “본인 응답만 읽기·한 번만 쓰기”가 서버에서 지켜져야 해서,
     일반 목록과 다른 통로(전용 컬렉션 + 보안 규칙)를 쓴다.
        v2_votes/{voteId}                 투표 정보 · 선택지별/학년별 집계
        v2_vote_ballots/{voteId}_{uid}    응답 1건 (문서 ID가 곧 1인 1표 장치)
   · 학생은 자기 응답만, 학생회(기획부·회장단)·선생님은 전체 응답을 읽는다.
     (firestore.rules 의 v2_votes · v2_vote_ballots 규칙 — 콘솔 게시 필요)
   · 화면은 이 모듈만 바라본다. 뷰는 js/views/votes.js.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;

  const COL_VOTES = "v2_votes";
  const COL_BALLOTS = "v2_vote_ballots";

  /* 대상 — 전교생 또는 한 학년. 학년·반은 학번에서만 나온다. */
  const TARGETS = { all: "전교생", "1": "1학년", "2": "2학년", "3": "3학년" };
  const TARGET_ORDER = ["all", "1", "2", "3"];
  const MIN_OPTIONS = 2;
  const MAX_OPTIONS = 6;

  const st = {
    votes: [],        /* 듣고 있는 투표 목록 */
    mine: {},         /* voteId → 내 응답(문서) */
    ready: false,     /* 첫 스냅샷을 받았는지 */
    error: null,      /* "permission" · "offline" · null */
    uid: null,        /* 지금 듣고 있는 사용자 */
    unsubs: [],
  };

  let pickTimer = null;
  function repaint() {
    if (pickTimer) return;
    pickTimer = setTimeout(() => {
      pickTimer = null;
      if (S.app && S.app.refresh) S.app.refresh();
    }, 60);
  }

  /* 마감 시각이 되면 스스로 한 번 다시 그린다 — 학생 홈의 투표 카드가 새로고침 없이 내려가게.
     (Firestore 스냅샷은 시각이 지났다고 저절로 오지 않는다.) */
  let closeTimer = null;
  function scheduleCloseRefresh() {
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    const now = Date.now();
    const next = (st.votes || [])
      .filter((v) => v && String(v.status) === "open")
      .map((v) => closesAtMs(v))
      .filter((ms) => ms > now)
      .sort((a, b) => a - b)[0];
    if (!next) return;
    /* setTimeout 상한(약 24.8일)을 넘지 않게 — 그보다 먼 마감은 그때 다시 잡는다. */
    const wait = Math.min(next - now + 1500, 2147000000);
    closeTimer = setTimeout(() => {
      closeTimer = null;
      repaint();
      scheduleCloseRefresh();
    }, wait);
  }

  /* ── Firestore 통로 ─────────────────────────────────────
     db.js 가 초기화한 Firestore 모듈을 그대로 쓴다.
     검증(Playwright)에서는 같은 모양의 가짜 객체를 S.votes.setBridge 로 넣는다. */
  function bridge() {
    if (S.votes && S.votes.__bridge) return S.votes.__bridge;
    return S.db && S.db.bridge ? S.db.bridge() : null;
  }

  function need() {
    const b = bridge();
    if (!b || !b.api || !b.fs) {
      const err = new Error("아직 연결되지 않았어요");
      err.code = "not-ready";
      throw err;
    }
    return b;
  }

  function errorCode(err) {
    const code = (err && err.code) || "";
    if (code === "permission-denied" || /permission/i.test(String((err && err.message) || ""))) return "permission";
    if (code === "unavailable" || /offline|network/i.test(String((err && err.message) || ""))) return "offline";
    return code || "error";
  }

  function errorText(err) {
    const msg = String((err && err.message) || err || "");
    if (/이미 투표/.test(msg)) return "이미 투표했어요";
    if (/마감/.test(msg)) return "마감된 투표예요";
    if (/대상이 아니/.test(msg)) return "이 투표의 대상 학년이 아니에요";
    const code = errorCode(err);
    if (code === "permission") return "권한이 없어 저장하지 못했어요";
    if (code === "offline") return "연결을 확인해 주세요";
    if (code === "not-ready") return "아직 연결되지 않았어요. 잠시 뒤 다시 시도해 주세요";
    return msg || "저장하지 못했어요";
  }

  /* ── 구독 ─────────────────────────────────────────────── */
  function stop() {
    (st.unsubs || []).forEach((fn) => {
      try { fn(); } catch (e) { /* 무시 */ }
    });
    st.unsubs = [];
    st.uid = null;
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
  }

  function signedApproved() {
    const me = store.me();
    return !!(me && me.status === "approved");
  }

  /* 투표 화면·학생 홈이 그려질 때마다 부른다(여러 번 불러도 한 번만 듣는다). */
  function start() {
    const b = bridge();
    const me = store.me();
    if (!b || !b.api || !b.uid || !me || me.status !== "approved") {
      if (st.uid || st.votes.length || Object.keys(st.mine).length) {
        stop();
        st.votes = [];
        st.mine = {};
        st.ready = false;
      }
      return;
    }
    if (st.uid === b.uid) return;
    stop();
    st.uid = b.uid;
    st.ready = false;
    st.error = null;
    const api = b.api;
    try {
      const unsubVotes = api.onSnapshot(
        api.collection(b.fs, COL_VOTES),
        (snap) => {
          st.votes = (snap.docs || []).map((d) => Object.assign({ id: d.id }, d.data() || {}));
          st.ready = true;
          st.error = null;
          scheduleCloseRefresh();
          repaint();
        },
        (err) => {
          st.ready = true;
          st.error = errorCode(err);
          repaint();
        }
      );
      st.unsubs.push(unsubVotes);
      const unsubMine = api.onSnapshot(
        api.query(api.collection(b.fs, COL_BALLOTS), api.where("uid", "==", b.uid)),
        (snap) => {
          const map = {};
          (snap.docs || []).forEach((d) => {
            const v = d.data() || {};
            if (v.voteId) map[String(v.voteId)] = Object.assign({ id: d.id }, v);
          });
          st.mine = map;
          repaint();
        },
        (err) => {
          /* 내 응답을 못 읽으면 “안 했음”으로 보이면 안 된다 — 오류로 남긴다. */
          st.error = st.error || errorCode(err);
          repaint();
        }
      );
      st.unsubs.push(unsubMine);
    } catch (err) {
      st.ready = true;
      st.error = errorCode(err);
    }
  }

  /* ── 권한 ─────────────────────────────────────────────── */
  /* 개설·마감·재개·삭제·결과표 — 학생회 기획부 · 회장단(전교회장·전교부회장·최고관리자) · 선생님 */
  function isManager() {
    const me = store.me();
    if (!me || me.status !== "approved" || me.transferred) return false;
    if (me.role === "teacher") return true;
    if (["president", "vice", "admin"].includes(me.role)) return true;
    return me.deptId === "planning";
  }

  function myGrade() {
    const p = store.myClass();
    return p ? p.grade : 0;
  }

  /* 투표할 수 있는 사람 — 승인된 재학생(선생님·학생회 포함, 학번이 있어야 한다) */
  function canVote() {
    const me = store.me();
    if (!me || me.status !== "approved" || me.transferred) return false;
    if (me.role === "teacher") return false;
    return !!store.myClass();
  }

  function gradeOfStudentId(studentId) {
    const p = U.parseStudentId(studentId);
    return p ? p.grade : 0;
  }

  function isTargeted(vote, user) {
    if (!vote) return false;
    if (String(vote.target || "all") === "all") return true;
    const u = user || store.me();
    const g = u && u.studentId ? gradeOfStudentId(u.studentId) : myGrade();
    return String(g) === String(vote.target);
  }

  function targetLabel(vote) {
    return TARGETS[String((vote && vote.target) || "all")] || "전교생";
  }

  /* 대상 인원 — 명렬표 기준(학번으로 학년을 읽는다). 명렬표가 비었으면 개설 때 값. */
  function targetTotal(vote) {
    const roster = store.state.roster || {};
    const ids = Object.keys(roster);
    let n = 0;
    if (String((vote && vote.target) || "all") === "all") n = ids.length;
    else n = ids.filter((id) => String(gradeOfStudentId(id)) === String(vote.target)).length;
    if (n) return n;
    return Number(vote && vote.targetTotal) || 0;
  }

  function isClosed(vote) {
    if (!vote) return true;
    if (String(vote.status) !== "open") return true;
    const ms = Number(vote.closesAtMs) || (vote.closesAt ? new Date(vote.closesAt).getTime() : 0);
    return !!ms && ms <= Date.now();
  }

  function closesAtMs(vote) {
    return Number(vote && vote.closesAtMs) || (vote && vote.closesAt ? new Date(vote.closesAt).getTime() : 0);
  }

  function myBallot(voteId) {
    return st.mine[String(voteId)] || null;
  }

  function myChoice(voteId) {
    const b = myBallot(voteId);
    return b ? String(b.choice || "") : "";
  }

  function optionText(vote, optionId) {
    const o = ((vote && vote.options) || []).find((x) => String(x.id) === String(optionId));
    return o ? String(o.text) : "";
  }

  /* 학생에게 보이는 투표 — 대상 학년의 투표만. 관리자는 전부. */
  function visibleVotes() {
    const all = st.votes.filter((v) => v && v.id && v.title);
    const list = isManager() ? all.slice() : all.filter((v) => isTargeted(v));
    return list.sort((a, b) => {
      const ca = isClosed(a) ? 1 : 0;
      const cb = isClosed(b) ? 1 : 0;
      if (ca !== cb) return ca - cb;                       /* 진행 중 먼저 */
      const ma = closesAtMs(a);
      const mb = closesAtMs(b);
      if (ca === 1) return mb - ma;                        /* 마감은 최근 것부터 */
      return ma - mb;                                      /* 진행 중은 마감 임박 순 */
    });
  }

  function vote(id) {
    return st.votes.find((v) => String(v.id) === String(id)) || null;
  }

  function openVotes() {
    return visibleVotes().filter((v) => !isClosed(v));
  }

  /* 내가 지금 투표할 수 있는 진행 중 투표 — 학생 홈 배너용(관리자라도 대상 학년만) */
  function myOpenVotes() {
    if (!canVote()) return [];
    return openVotes().filter((v) => isTargeted(v));
  }

  /* ── 집계 ─────────────────────────────────────────────── */
  /* 저장된 집계(v2_votes.counts) — 학생이 보는 값. */
  function stats(v) {
    const options = (v && v.options) || [];
    const counts = (v && v.counts) || {};
    const total = Number(v && v.totalVotes) || 0;
    return finishStats(v, options.map((o) => ({
      id: String(o.id),
      text: String(o.text),
      count: Number(counts[o.id]) || 0,
    })), total, "stored");
  }

  /* 응답 기록에서 다시 세기 — 관리자 결과표(공식 문서)는 이 값을 쓴다.
     응답 기록을 읽지 못했으면(null) 저장된 집계로 되돌아간다. */
  function tally(v, ballots) {
    if (!Array.isArray(ballots)) return stats(v);
    const options = (v && v.options) || [];
    const counts = {};
    ballots.forEach((b) => {
      const k = String((b && b.choice) || "");
      counts[k] = (counts[k] || 0) + 1;
    });
    const known = options.reduce((n, o) => n + (counts[String(o.id)] || 0), 0);
    return finishStats(v, options.map((o) => ({
      id: String(o.id),
      text: String(o.text),
      count: counts[String(o.id)] || 0,
    })), ballots.length, "ballots", Math.max(0, ballots.length - known), ballots);
  }

  function finishStats(v, rows, total, source, orphan, ballots) {
    const sum = rows.reduce((n, r) => n + r.count, 0);
    rows.forEach((r) => {
      r.pct = sum ? (r.count / sum) * 100 : 0;
      r.pctR = sum ? Math.round(r.pct) : 0;
    });
    const target = targetTotal(v);
    return {
      total,
      sum,
      rows,
      source,
      orphan: orphan || 0,
      ballots: ballots || null,
      targetTotal: target,
      missed: Math.max(0, target - total),
      participation: target ? Math.min(100, (total / target) * 100) : 0,
    };
  }

  /* 학년별 분포 — 이름 있는 표에 쓰려고 1·2·3학년 고정 3칸으로 만든다. */
  function gradeTable(v, ballots) {
    const options = (v && v.options) || [];
    const grades = ["1", "2", "3"];
    const rows = options.map((o) => ({ id: String(o.id), text: String(o.text), cells: {}, total: 0 }));
    const byId = {};
    rows.forEach((r) => { byId[r.id] = r; });
    const list = Array.isArray(ballots) ? ballots : null;
    if (list && list.length) {
      list.forEach((b) => {
        const row = byId[String((b && b.choice) || "")];
        if (!row) return;
        const g = String((b && b.grade) || gradeOfStudentId(b && b.studentId) || "");
        if (!grades.includes(g)) return;
        row.cells[g] = (row.cells[g] || 0) + 1;
        row.total += 1;
      });
    } else {
      const gc = (v && v.gradeCounts) || {};
      rows.forEach((r) => {
        grades.forEach((g) => {
          const n = Number(((gc[g] || {})[r.id]) || 0) || 0;
          if (n) r.cells[g] = n;
          r.total += n;
        });
      });
    }
    const totalByGrade = {};
    grades.forEach((g) => {
      totalByGrade[g] = rows.reduce((n, r) => n + (r.cells[g] || 0), 0);
    });
    return { grades, rows, totalByGrade, total: rows.reduce((n, r) => n + r.total, 0) };
  }

  /* ── 응답 기록 읽기 (관리자만) ──────────────────────────── */
  const ballotCache = {};   /* voteId → [ballot] · 응답이 오면 비운다 */

  async function fetchBallots(voteId, { fresh = false } = {}) {
    const b = bridge();
    if (!b || !b.api || !b.fs) return null;
    if (!fresh && ballotCache[voteId]) return ballotCache[voteId];
    try {
      const snap = await b.api.getDocs(
        b.api.query(b.api.collection(b.fs, COL_BALLOTS), b.api.where("voteId", "==", String(voteId)))
      );
      const list = (snap.docs || []).map((d) => Object.assign({ id: d.id }, d.data() || {}));
      list.sort((a, c) => String(a.studentId || "").localeCompare(String(c.studentId || "")));
      ballotCache[voteId] = list;
      return list;
    } catch (err) {
      st.error = st.error || errorCode(err);
      return null;
    }
  }

  function forgetBallots(voteId) {
    if (voteId) delete ballotCache[voteId];
    else Object.keys(ballotCache).forEach((k) => delete ballotCache[k]);
  }

  /* ── 쓰기 ─────────────────────────────────────────────── */
  function newId() {
    return "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  }

  function ballotId(voteId, uid) {
    return String(voteId) + "_" + String(uid);
  }

  /* 새 투표 — draft: { title, desc, target, options:[{text}], closesAtMs } */
  async function create(draft) {
    const me = store.me();
    if (!isManager()) throw new Error("투표를 만들 권한이 없어요");
    const b = need();
    const options = (draft.options || [])
      .map((o) => String((o && o.text) || o || "").trim())
      .filter(Boolean)
      .map((text, i) => ({ id: "o" + (i + 1), text }));
    if (options.length < MIN_OPTIONS) throw new Error("선택지를 2개 이상 적어 주세요");
    if (options.length > MAX_OPTIONS) throw new Error("선택지는 6개까지 만들 수 있어요");
    const closes = Number(draft.closesAtMs) || 0;
    if (!closes) throw new Error("마감 일시를 골라 주세요");
    if (closes <= Date.now()) throw new Error("마감 일시는 지금보다 뒤여야 해요");
    const id = newId();
    const nowIso = new Date().toISOString();
    const rec = {
      id,
      title: String(draft.title || "").trim(),
      desc: String(draft.desc || "").trim(),
      target: TARGET_ORDER.includes(String(draft.target)) ? String(draft.target) : "all",
      options,
      status: "open",
      createdAt: nowIso,
      createdBy: me ? me.id : "",
      createdByName: me ? me.name || "" : "",
      closesAt: new Date(closes).toISOString(),
      closesAtMs: closes,
      counts: {},
      gradeCounts: {},
      totalVotes: 0,
      targetTotal: targetTotal({ target: draft.target }),
      updatedAt: nowIso,
    };
    if (!rec.title) throw new Error("안건명을 적어 주세요");
    await b.api.setDoc(b.api.doc(b.fs, COL_VOTES, id), rec);
    ballotCache[id] = [];
    return rec;
  }

  /* 1인 1표 — 응답 문서를 만들고 집계를 같은 트랜잭션에서 올린다.
     문서 ID(voteId_uid)가 중복을 막고, 규칙도 “이미 있으면 실패”로 한 번 더 막는다. */
  async function cast(voteId, optionId) {
    const me = store.me();
    if (!canVote()) throw new Error("투표할 수 있는 계정이 아니에요");
    const v = vote(voteId);
    if (!v) throw new Error("투표를 찾을 수 없어요");
    if (isClosed(v)) throw new Error("마감된 투표예요");
    if (!isTargeted(v, me)) throw new Error("이 투표의 대상 학년이 아니에요");
    const option = (v.options || []).find((o) => String(o.id) === String(optionId));
    if (!option) throw new Error("선택지를 골라 주세요");
    const b = need();
    const api = b.api;
    const voteRef = api.doc(b.fs, COL_VOTES, String(voteId));
    const ref = api.doc(b.fs, COL_BALLOTS, ballotId(voteId, b.uid));
    const grade = gradeOfStudentId(me.studentId);
    /* 이름은 명렬표(공식 명단)를 우선한다 — 계정 이름이 다를 때 제출용 명단이 흔들리지 않게. */
    const rosterName = store.nameOf ? store.nameOf(me.studentId) : null;
    const ballot = {
      voteId: String(voteId),
      uid: b.uid,
      studentId: String(me.studentId || ""),
      name: String(rosterName || me.name || ""),
      grade: grade ? String(grade) : "",
      cls: (U.parseStudentId(me.studentId) || {}).cls || 0,
      choice: String(option.id),
      choiceText: String(option.text),
      at: new Date().toISOString(),
    };
    await api.runTransaction(b.fs, async (tx) => {
      const vs = await tx.get(voteRef);
      if (!vs.exists()) throw new Error("투표를 찾을 수 없어요");
      const cur = vs.data() || {};
      const ms = Number(cur.closesAtMs) || 0;
      if (String(cur.status) !== "open" || (ms && ms <= Date.now())) throw new Error("마감된 투표예요");
      const bs = await tx.get(ref);
      if (bs.exists()) throw new Error("이미 투표했어요");
      const counts = Object.assign({}, cur.counts || {});
      counts[option.id] = (Number(counts[option.id]) || 0) + 1;
      const gradeCounts = Object.assign({}, cur.gradeCounts || {});
      const g = grade ? String(grade) : "";
      if (g) {
        const row = Object.assign({}, gradeCounts[g] || {});
        row[option.id] = (Number(row[option.id]) || 0) + 1;
        gradeCounts[g] = row;
      }
      tx.set(ref, ballot);
      tx.update(voteRef, {
        counts,
        gradeCounts,
        totalVotes: (Number(cur.totalVotes) || 0) + 1,
        updatedAt: new Date().toISOString(),
      });
    });
    st.mine[String(voteId)] = Object.assign({ id: ballotId(voteId, b.uid) }, ballot);
    forgetBallots(voteId);
    repaint();
    return ballot;
  }

  async function close(voteId) {
    if (!isManager()) throw new Error("권한이 없어요");
    const b = need();
    await b.api.updateDoc(b.api.doc(b.fs, COL_VOTES, String(voteId)), {
      status: "closed",
      closedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  /* 다시 열기 — 마감 시각이 이미 지났으면 새 마감 시각을 함께 정한다
     (그러지 않으면 화면은 열려 있는데 서버가 응답을 막는다). */
  async function reopen(voteId, closesMs) {
    if (!isManager()) throw new Error("권한이 없어요");
    const b = need();
    const ms = Number(closesMs) || 0;
    if (!ms || ms <= Date.now()) throw new Error("마감 일시는 지금보다 뒤여야 해요");
    await b.api.updateDoc(b.api.doc(b.fs, COL_VOTES, String(voteId)), {
      status: "open",
      closesAt: new Date(ms).toISOString(),
      closesAtMs: ms,
      closedAt: null,
      updatedAt: new Date().toISOString(),
    });
    forgetBallots(voteId);
  }

  async function remove(voteId) {
    if (!isManager()) throw new Error("권한이 없어요");
    const b = need();
    await b.api.deleteDoc(b.api.doc(b.fs, COL_VOTES, String(voteId)));
    forgetBallots(voteId);
  }

  /* ── 알림 ─────────────────────────────────────────────── */
  function targetUsers(v) {
    return store.approvedUsers().filter((u) => u && u.role !== "teacher" && isTargeted(v, u));
  }

  /* 개설 알림 — 대상 학생 기기로. 결과(sent)를 돌려주어 화면에서 바로 보여 준다. */
  function notifyNew(v) {
    if (!S.push || !S.push.notifyUserIds) return Promise.resolve({ ok: false, sent: 0 });
    const users = targetUsers(v);
    if (!users.length) return Promise.resolve({ ok: false, code: "no_user", sent: 0 });
    const when = U.dateLabel(closesAtMs(v), new Date(closesAtMs(v)).getFullYear() !== new Date().getFullYear())
      + " " + U.timeLabel(closesAtMs(v));
    return Promise.resolve(S.push.notifyUserIds(users.map((u) => u.id), {
      title: "새 투표 · " + String(v.title || "").slice(0, 40),
      body: `${targetLabel(v)} · ${when} 마감 · 지금 참여해 주세요`,
      url: S.push.appUrl("/votes/" + v.id),
      tag: "sgms-vote-" + v.id,
      ttl: 43200,
    })).catch(() => ({ ok: false, code: "error", sent: 0 }));
  }

  /* ── 내려받기 · 결과표 ────────────────────────────────── */
  function csvCell(v) {
    const s = String(v == null ? "" : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvRows(rows) {
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }
  function timeStamp(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  /* 결과표 CSV — 요약 · 선택지별 · 학년별 · 참여 학생 명단(학번·이름·선택 항목 우선). */
  function csv(v, t, ballots) {
    const rows = [];
    rows.push(["서울미술고등학교 학생회 · 학교 투표 결과표"]);
    rows.push(["안건명", v.title || ""]);
    rows.push(["안건 설명", v.desc || ""]);
    rows.push(["투표 기간", `${timeStamp(v.createdAt)} ~ ${timeStamp(v.closesAt)}`]);
    rows.push(["대상", targetLabel(v)]);
    rows.push(["상태", isClosed(v) ? "마감" : "진행 중"]);
    rows.push(["대상 인원(명렬표 기준)", t.targetTotal]);
    rows.push(["참여 인원", t.total]);
    rows.push(["참여율", (t.targetTotal ? ((t.total / t.targetTotal) * 100).toFixed(1) : "0.0") + "%"]);
    rows.push(["미참여 인원", t.missed]);
    rows.push([]);
    rows.push(["선택지", "득표수", "비율"]);
    t.rows.forEach((r) => rows.push([r.text, r.count, r.pctR + "%"]));
    rows.push(["합계", t.sum, t.sum ? "100%" : "0%"]);
    rows.push([]);
    const gt = gradeTable(v, ballots);
    rows.push(["학년별 분포", "1학년", "2학년", "3학년", "합계"]);
    gt.rows.forEach((r) => rows.push([r.text, r.cells["1"] || 0, r.cells["2"] || 0, r.cells["3"] || 0, r.total]));
    rows.push(["합계", gt.totalByGrade["1"], gt.totalByGrade["2"], gt.totalByGrade["3"], gt.total]);
    rows.push([]);
    rows.push(["학번", "이름", "학년반", "선택 항목", "투표 시각"]);
    if (Array.isArray(ballots)) {
      ballots.forEach((b) => rows.push([
        b.studentId || "",
        b.name || "",
        studentClassLabel(b),
        b.choiceText || optionText(v, b.choice),
        timeStamp(b.at),
      ]));
    }
    return csvRows(rows);
  }

  function studentClassLabel(b) {
    const p = U.parseStudentId(b && b.studentId);
    return p ? p.label : (b && b.grade ? b.grade + "학년" : "");
  }

  function filename(v, ext) {
    const day = U.ymd(new Date());
    const name = String((v && v.title) || "투표").replace(/[\\/:*?"<>|]/g, "").slice(0, 40);
    return `${day} ${name} 결과표.${ext}`;
  }

  /* ── 공개 API ─────────────────────────────────────────── */
  S.votes = {
    state: st,
    TARGETS,
    TARGET_ORDER,
    MIN_OPTIONS,
    MAX_OPTIONS,
    start,
    stop,
    refresh() { forgetBallots(); start(); },
    isManager,
    canVote,
    isTargeted,
    isClosed,
    closesAtMs,
    targetLabel,
    targetTotal,
    targetUsers,
    visibleVotes,
    openVotes,
    myOpenVotes,
    vote,
    myBallot,
    myChoice,
    optionText,
    stats,
    tally,
    gradeTable,
    fetchBallots,
    forgetBallots,
    create,
    cast,
    close,
    reopen,
    remove,
    notifyNew,
    csv,
    filename,
    timeStamp,
    studentClassLabel,
    errorText,
    setBridge(b) { S.votes.__bridge = b || null; stop(); st.votes = []; st.mine = {}; st.ready = false; st.error = null; },
  };
})();
