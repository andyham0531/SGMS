/* ============================================================
   SGMS v2 — NEIS(나이스 교육정보 개방 포털) 실연동

   · 학교: 서울미술고등학교 (서울특별시교육청 B10 / 학교코드 7010185)
   · 급식(mealServiceDietInfo) · 학사일정(SchoolSchedule) · 학급 시간표(hisTimetable)
   · open.neis.go.kr 은 CORS(Access-Control-Allow-Origin: *)를 허용하므로
     브라우저에서 바로 호출한다. 인증키 없이도 위 3개 서비스는 조회된다.
     (키를 발급받으면 CONFIG.key 에 넣기만 하면 자동으로 함께 전송된다.)
   · 응답은 localStorage에 캐시(급식 6시간 · 학사일정 12시간 · 시간표 12시간)해
     오프라인·재방문에서도 화면이 비지 않게 한다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const CONFIG = {
    base: "https://open.neis.go.kr/hub",
    key: "",                 /* 선택: open.neis.go.kr 인증키 (없어도 조회 가능) */
    office: "B10",           /* 서울특별시교육청 */
    school: "7010185",       /* 서울미술고등학교 */
    schoolName: "서울미술고등학교",
    schoolKind: "고등학교",
    address: "서울특별시 관악구 남부순환로247길 26",
    homepage: "https://seoul-art.sen.hs.kr/",
  };

  const CACHE_PREFIX = "sgms.neis.v3.";
  const TTL = { meal: 6 * 3600 * 1000, schedule: 12 * 3600 * 1000, timetable: 12 * 3600 * 1000 };

  const pad = (n) => String(n).padStart(2, "0");
  const ymdOf = (d) => {
    const x = d instanceof Date ? d : new Date(d);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  };
  const compact = (ymd) => String(ymd || "").replace(/-/g, "").slice(0, 8);
  const expand = (ymd) => {
    const s = String(ymd || "");
    return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s;
  };

  function readCache(name, params) {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + name + "." + JSON.stringify(params));
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || Date.now() - saved.at > (TTL[name] || 3600000)) return null;
      return saved.data;
    } catch (e) {
      return null;
    }
  }
  function writeCache(name, params, data) {
    try {
      localStorage.setItem(CACHE_PREFIX + name + "." + JSON.stringify(params), JSON.stringify({ at: Date.now(), data }));
    } catch (e) {
      /* 저장 실패는 무시 (시크릿 모드 등) */
    }
  }

  async function request(path, params) {
    const qs = new URLSearchParams({
      Type: "json",
      pIndex: "1",
      pSize: "100",
      ATPT_OFCDC_SC_CODE: CONFIG.office,
      SD_SCHUL_CODE: CONFIG.school,
      ...params,
    });
    if (CONFIG.key) qs.set("KEY", CONFIG.key);
    const res = await fetch(`${CONFIG.base}/${path}?${qs.toString()}`, { cache: "no-store" });
    if (!res.ok) throw new Error("NEIS 요청 실패 (" + res.status + ")");
    const json = await res.json();
    const wrap = json[path];
    if (!wrap) throw new Error("NEIS 응답 형식 오류");
    const head = Array.isArray(wrap) ? wrap[0] : null;
    const code = head && head.RESULT ? head.RESULT.CODE : "INFO-000";
    if (code && code !== "INFO-000" && code !== "INFO-200") {
      throw new Error("NEIS: " + (head.RESULT.MESSAGE || code));
    }
    const body = Array.isArray(wrap) ? wrap[1] : null;
    return (body && body.row) || [];
  }

  /* ── 메뉴 파싱: "참치비빔밥/달걀프라이 (1.5.6.13) 건새우아욱국 (5.6.9)" ── */
  function parseDish(str) {
    const allergens = [];
    const menu = String(str || "")
      .split(/<br\s*\/?>|\*/i)
      .map((line) =>
        line
          .replace(/\(([\d.\s]+)\)/g, (_, nums) => {
            nums.split(".").forEach((n) => {
              const v = Number(n.trim());
              if (v) allergens.push(v);
            });
            return "";
          })
          .replace(/\s+/g, " ")
          .trim()
      )
      .filter(Boolean);
    return { menu, allergens: Array.from(new Set(allergens)) };
  }

  const kcalOf = (s) => {
    const m = String(s || "").match(/[\d.]+/);
    return m ? Math.round(Number(m[0])) : null;
  };

  function mealFromRows(ymd, rows) {
    const out = {
      date: ymd,
      breakfast: [], lunch: [], dinner: [],
      kcal: null, lunchKcal: null, dinnerKcal: null,
      allergens: { breakfast: [], lunch: [], dinner: [] },
    };
    rows.forEach((r) => {
      const parsed = parseDish(r.DDISH_NM);
      const kcal = kcalOf(r.CAL_INFO);
      if (r.MMEAL_SC_CODE === "1") { out.breakfast = parsed.menu; out.kcal = kcal; out.allergens.breakfast = parsed.allergens; }
      if (r.MMEAL_SC_CODE === "2") { out.lunch = parsed.menu; out.lunchKcal = kcal; out.allergens.lunch = parsed.allergens; }
      if (r.MMEAL_SC_CODE === "3") { out.dinner = parsed.menu; out.dinnerKcal = kcal; out.allergens.dinner = parsed.allergens; }
    });
    return out;
  }

  function categoryOf(name) {
    const n = String(name || "");
    if (/고사|시험|평가/.test(n)) return "시험";
    if (/휴업|공휴일|재량|방학|개교기념/.test(n)) return "학사";
    if (/행사|축제|체육|예술제|음악회|캠프|수련/.test(n)) return "행사";
    return "학사";
  }

  /* 같은 이름 일정이 붙어 있으면 시작~종료로 묶는다 (예: 기말고사 12/8~12/11) */
  function groupSchedule(rows) {
    const sorted = rows
      .map((r) => ({ date: expand(r.AA_YMD), title: String(r.EVENT_NM || "").trim(), desc: String(r.EVENT_CNTNT || "").trim() }))
      .filter((r) => r.date && r.title)
      .sort((a, b) => a.date.localeCompare(b.date));
    const out = [];
    sorted.forEach((r) => {
      const last = out[out.length - 1];
      if (last && last.title === r.title && last.category === categoryOf(r.title)) {
        const prev = new Date(last.end + "T00:00:00");
        const cur = new Date(r.date + "T00:00:00");
        if (Math.round((cur - prev) / 86400000) === 1) {
          last.end = r.date;
          return;
        }
      }
      out.push({
        id: "neis-" + r.date + "-" + out.length,
        title: r.title,
        start: r.date,
        end: r.date,
        category: categoryOf(r.title),
        desc: r.desc,
        source: "neis",
        type: "school",
      });
    });
    return out;
  }

  /* ── 월간 급식 유무 색인 ────────────────────────────────
     급식선도는 그날 "중식이 있는지"만 알면 된다. NEIS는 날짜 범위로
     조회하면 한 번에 5일치까지만 돌려주므로(인증키 없이 조회할 때),
     달을 주 단위(월~금 = 최대 5일)로 끊어 불러 합친다.
     결과는 날짜별 true/false로 localStorage에 6시간 캐시하고,
     같은 달을 여러 화면에서 물어도 요청은 한 번만 나간다. */
  const LUNCH_PREFIX = "sgms.lunch.v1.";
  const lunchIndex = {};   /* 'YYYY-MM-DD' → true | false (모르면 없음) */
  const lunchMonths = {};  /* 'YYYY-MM' → { at, days } */
  const lunchLoading = {}; /* 'YYYY-MM' → 진행 중인 요청 */

  const monthOf = (ymd) => String(ymd || "").slice(0, 7);

  function readLunchMonth(ym) {
    if (lunchMonths[ym]) return lunchMonths[ym];
    try {
      const raw = localStorage.getItem(LUNCH_PREFIX + ym);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || !saved.days) return null;
      lunchMonths[ym] = saved;
      Object.keys(saved.days).forEach((k) => { lunchIndex[k] = !!saved.days[k]; });
      return saved;
    } catch (e) {
      return null;
    }
  }

  async function monthMeals(ym) {
    const key = monthOf(ym);
    const m = /^(\d{4})-(\d{2})$/.exec(key);
    if (!m) return null;
    const saved = readLunchMonth(key);
    if (saved && Date.now() - (saved.at || 0) < TTL.meal) return saved;
    if (lunchLoading[key]) return lunchLoading[key];

    const run = (async () => {
      const year = Number(m[1]);
      const month = Number(m[2]) - 1;
      const first = new Date(year, month, 1);
      const last = new Date(year, month + 1, 0);
      const days = Object.assign({}, saved ? saved.days : {});
      let complete = true;
      for (let cursor = new Date(first); cursor <= last; ) {
        const mon = mondayOf(cursor);
        const from = mon < first ? first : mon;
        const fri = new Date(mon.getTime() + 4 * 86400000);
        const to = fri > last ? last : fri;
        const next = new Date(mon.getTime() + 7 * 86400000);
        if (from > to) { cursor = next; continue; }
        try {
          const rows = await request("mealServiceDietInfo", {
            MLSV_FROM_YMD: compact(ymdOf(from)),
            MLSV_TO_YMD: compact(ymdOf(to)),
          });
          const lunch = new Set(
            rows.filter((r) => String(r.MMEAL_SC_CODE) === "2").map((r) => expand(r.MLSV_YMD))
          );
          const endKey = ymdOf(to);
          for (let d = new Date(from); ; d = new Date(d.getTime() + 86400000)) {
            const k = ymdOf(d);
            days[k] = lunch.has(k);
            if (k >= endKey) break;
          }
        } catch (e) {
          /* 그 주는 확인하지 못했다 — 모르는 날로 남겨 두고 다음에 다시 받는다 */
          complete = false;
        }
        cursor = next;
      }
      const record = { at: Date.now(), days, complete };
      lunchMonths[key] = record;
      Object.keys(days).forEach((k) => { lunchIndex[k] = !!days[k]; });
      try {
        localStorage.setItem(LUNCH_PREFIX + key, JSON.stringify(record));
      } catch (e) {
        /* 저장 실패는 무시 */
      }
      return record;
    })();

    lunchLoading[key] = run;
    try {
      return await run;
    } finally {
      delete lunchLoading[key];
    }
  }

  /* 기존 SGMS 시간표(periodTimes)와 같은 교시 시각 */
  const PERIOD_TIMES = ["08:40", "09:40", "10:40", "11:40", "13:20", "14:20", "15:20"];

  /* NEIS 응답 → [{date, periods:[{period, subject, time}]}]
     같은 교시가 여러 번 오는 경우(같은 반 시간표가 중복으로 등록된 날)가 있어
     날짜+교시 기준으로 한 번만 남긴다. */
  function timetableDays(rows) {
    const byDate = {};
    rows.forEach((r) => {
      const date = expand(r.ALL_TI_YMD);
      const period = Number(r.PERIO) || 0;
      if (!date || !period) return;
      const list = (byDate[date] = byDate[date] || []);
      if (list.some((p) => p.period === period)) return;
      list.push({
        period,
        subject: String(r.ITRT_CNTNT || "").trim() || "—",
        room: "",
        teacher: "",
        moving: false,
      });
    });
    return Object.keys(byDate)
      .sort()
      .map((date) => ({
        date,
        periods: byDate[date]
          .sort((a, b) => a.period - b.period)
          .map((p) => ({ ...p, time: PERIOD_TIMES[p.period - 1] || "" })),
      }));
  }

  /* 학사일정 한 구간 — 키 없이 조회하면 5건까지만 오므로, 결과가 5건으로
     가득 차면 기간을 반으로 나눠 더 받는다(같은 날짜·이름은 한 번만). */
  async function scheduleRows(fromYmd, toYmd, depth = 0) {
    const from = ymdOf(fromYmd);
    const to = ymdOf(toYmd);
    let rows;
    try {
      rows = await request("SchoolSchedule", {
        AA_FROM_YMD: compact(from),
        AA_TO_YMD: compact(to),
        pSize: "1000",
      });
    } catch (e) {
      return [];
    }
    if (rows.length >= 5 && depth < 5 && from !== to) {
      const a = new Date(from + "T00:00:00");
      const b = new Date(to + "T00:00:00");
      const mid = new Date((a.getTime() + b.getTime()) / 2);
      const left = await scheduleRows(a, mid, depth + 1);
      const right = await scheduleRows(new Date(mid.getTime() + 86400000), b, depth + 1);
      if (left.length + right.length > rows.length) {
        const seen = new Set();
        return [...left, ...right].filter((r) => {
          const k = r.AA_YMD + "|" + r.EVENT_NM;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
    }
    return rows;
  }

  const api = {
    CONFIG,
    ready: false,
    lastSync: null,
    lastError: null,

    /** 그날 중식이 있는지 — true(있음) · false(없음) · null(아직 모름) */
    hasLunch(ymd) {
      const k = String(ymd || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return null;
      if (k in lunchIndex) return lunchIndex[k];
      const saved = readLunchMonth(monthOf(k));
      if (saved && k in lunchIndex) return lunchIndex[k];
      return null;
    },

    /** 한 달 급식 유무를 받아 색인에 채운다 (필요할 때 화면이 부른다) */
    ensureLunchMonth(ymd) {
      const key = monthOf(ymd);
      if (!/^\d{4}-\d{2}$/.test(key)) return null;
      const saved = readLunchMonth(key);
      if (saved && Date.now() - (saved.at || 0) < TTL.meal) return null;
      if (lunchLoading[key]) return lunchLoading[key];
      return monthMeals(key)
        .then((record) => {
          /* 새로 받았으면 화면이 스스로 다시 그려진다 */
          if (record && S.app && S.app.refresh) S.app.refresh();
          return record;
        })
        .catch(() => null);
    },

    monthMeals,

    /** 하루 급식 */
    async meal(ymd) {
      const key = { ymd: compact(ymd) };
      const cached = readCache("meal", key);
      if (cached) return cached;
      const rows = await request("mealServiceDietInfo", { MLSV_YMD: key.ymd });
      const meal = mealFromRows(expand(key.ymd), rows);
      writeCache("meal", key, meal);
      return meal;
    },

    /** 기간 급식 (월~금) — 하루씩 조회해 합친다(기간 조회는 서버에서 무시되는 경우가 있다) */
    async meals(fromYmd, toYmd) {
      const key = { from: compact(fromYmd), to: compact(toYmd) };
      const cached = readCache("meal", key);
      if (cached) return cached;
      const out = [];
      const start = new Date(String(fromYmd).slice(0, 10) + "T00:00:00");
      const end = new Date(String(toYmd).slice(0, 10) + "T00:00:00");
      for (let d = start; d <= end; d = new Date(d.getTime() + 86400000)) {
        const ymd = ymdOf(d);
        try {
          const one = await api.meal(ymd);
          if ((one.breakfast || []).length || (one.lunch || []).length || (one.dinner || []).length) out.push(one);
        } catch (e) {
          /* 급식이 없는 날(주말·방학)은 건너뛴다 */
        }
      }
      writeCache("meal", key, out);
      return out;
    },

    /** 학사일정 (기간) — 달 단위로 나눠 받아 100건 제한에 잘리지 않게 한다 */
    async schedule(fromYmd, toYmd) {
      const key = { from: compact(fromYmd), to: compact(toYmd) };
      const cached = readCache("schedule", key);
      if (cached) return cached;
      const from = new Date(String(fromYmd).slice(0, 10) + "T00:00:00");
      const to = new Date(String(toYmd).slice(0, 10) + "T00:00:00");
      /* 주 단위로 나눠 받는다 — 한 번에 5건까지만 오기 때문에 달 단위로
         받으면 그 달의 앞 5건만 남는다(예: 12월이면 기말고사까지만). */
      let cursor = mondayOf(from);
      const rows = [];
      while (cursor <= to) {
        const weekEnd = new Date(cursor.getTime() + 6 * 86400000);
        const a = cursor < from ? from : cursor;
        const b = weekEnd > to ? to : weekEnd;
        rows.push(...(await scheduleRows(a, b)));
        cursor = new Date(cursor.getTime() + 7 * 86400000);
      }
      const out = groupSchedule(rows);
      writeCache("schedule", key, out);
      return out;
    },

    /** 학급 시간표 (한 주 · 월~금)
        NEIS는 인증키 없이 한 번에 5행까지만 돌려주기 때문에, 한 주를 통째로
        부르면 월요일(또는 월·화)만 받는다. 그래서 하루씩 나눠 부르고 합친다. */
    async timetable(weekStartYmd, grade, cls) {
      const start = new Date(weekStartYmd + "T00:00:00");
      const key = { from: compact(ymdOf(start)), grade: Number(grade), cls: Number(cls) };
      const cached = readCache("timetable", key);
      if (cached) return Array.isArray(cached) ? { days: cached, capped: false } : cached;
      const daysOfWeek = Array.from({ length: 5 }, (_, i) => new Date(start.getTime() + i * 86400000));
      const rows = [];
      let capped = false;
      for (const d of daysOfWeek) {
        const ymd = compact(ymdOf(d));
        try {
          const part = await request("hisTimetable", {
            TI_FROM_YMD: ymd,
            TI_TO_YMD: ymd,
            GRADE: String(grade),
            CLASS_NM: String(cls),
          });
          /* 인증키 없이 부르면 NEIS가 한 번에 5행까지만 준다 — 5행이 꽉 차면
             그날 시간표가 잘렸을 수 있다는 표시(화면에서 한 줄로 알려 준다). */
          if (part.length >= 5) capped = true;
          rows.push(...part);
        } catch (e) {
          /* 그날만 실패해도 나머지 날은 보여 준다 */
        }
      }
      const days = timetableDays(rows);
      if (days.length) writeCache("timetable", key, { days, capped });
      return { days, capped };
    },
  };

  /* ── 앱 상태에 반영 ───────────────────────────────────── */
  function store() {
    return S.store;
  }

  function mondayOf(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  }

  /** 이번 주(월~금) 급식을 state.meals 에 채운다 */
  async function syncMeals({ force = false, silent = false } = {}) {
    const st = store();
    const monday = mondayOf(new Date());
    const friday = new Date(monday.getTime() + 4 * 86400000);
    try {
      const list = await api.meals(ymdOf(monday), ymdOf(friday));
      if (!list.length) {
        if (!silent && S.ui) S.ui.toast("이번 주 급식 정보가 아직 없어요", "warn");
        return [];
      }
      st.state.meals = list;
      st.save();
      api.lastSync = new Date().toISOString();
      api.lastError = null;
      if (force && S.ui) S.ui.toast(list.length > 1 ? `이번 주 급식 ${list.length}일치를 가져왔어요` : "오늘 급식을 가져왔어요");
      if (S.app) S.app.refresh();
      return list;
    } catch (err) {
      api.lastError = err.message || String(err);
      if (force && S.ui) S.ui.toast("급식을 가져오지 못했어요: " + api.lastError, "warn");
      return [];
    }
  }

  /** 학사일정(이번 달 ~ 두 달 뒤)을 state.schoolSchedule 에 채운다 (NEIS 항목만 교체) */
  async function syncSchedule({ months = 3, silent = false } = {}) {
    const st = store();
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = new Date(now.getFullYear(), now.getMonth() + months, 0);
    try {
      const list = await api.schedule(ymdOf(from), ymdOf(to));
      /* 나이스에서 온 일정은 늘 새로 받은 것으로 갈아 끼우고, 직접 넣은 학교 일정만 남긴다. */
      const kept = (st.state.schoolSchedule || []).filter((e) => !String(e.id || "").startsWith("neis-") && e.source !== "neis");
      const merged = [...list, ...kept];
      /* 같은 이름·같은 시작일이 겹쳐 들어온 경우(예전 부분 동기화의 흔적)는 기간이 긴 쪽만 남긴다. */
      const byKey = new Map();
      merged.forEach((e) => {
        const k = `${String(e.title || "").trim()}|${String(e.start || "").slice(0, 10)}`;
        const prev = byKey.get(k);
        if (!prev) { byKey.set(k, e); return; }
        const endOf = (x) => String(x.end || x.start || "").slice(0, 10);
        if (endOf(e) > endOf(prev)) byKey.set(k, e);
      });
      st.state.schoolSchedule = Array.from(byKey.values());
      st.save();
      api.lastSync = new Date().toISOString();
      api.lastError = null;
      if (!silent && S.ui) S.ui.toast(`학사일정 ${list.length}건을 나이스에서 가져왔어요`);
      if (S.app) S.app.refresh();
      return list;
    } catch (err) {
      api.lastError = err.message || String(err);
      if (!silent && S.ui) S.ui.toast("학사일정을 가져오지 못했어요: " + api.lastError, "warn");
      return [];
    }
  }

  /** 선택한 학년·반의 이번 주 시간표를 state.timetable 에 채운다 */
  async function syncTimetable(grade, cls, { silent = false } = {}) {
    const st = store();
    const g = Number(grade) || 2;
    const c = Number(cls) || 3;
    try {
      const { days, capped } = await api.timetable(ymdOf(mondayOf(new Date())), g, c);
      st.state.timetable = { className: `${g}학년 ${c}반`, days, capped: !!capped };
      /* 어느 학급을 언제 확인했는지 — 자료가 비어 있거나 실패했을 때
         화면이 “불러오는 중”에 머물지 않고 “아직 없어요/못 가져왔어요”로 끝낼 수 있게 한다. */
      st.state.ttSync = { className: `${g}학년 ${c}반`, at: new Date().toISOString(), error: null };
      if (!silent && S.ui) {
        S.ui.toast(days.length ? `${g}학년 ${c}반 시간표를 나이스에서 가져왔어요` : "이번 주 시간표가 아직 없어요", days.length ? "ok" : "warn");
      }
      api.lastError = null;
      if (S.app) S.app.refresh();
      return days;
    } catch (err) {
      api.lastError = err.message || String(err);
      /* 실패도 기록해 둔다 — 화면이 계속 “불러오는 중”에 머물지 않게(기존 자료는 그대로 둔다). */
      st.state.ttSync = { className: `${g}학년 ${c}반`, at: new Date().toISOString(), error: api.lastError };
      if (!silent && S.ui) S.ui.toast("시간표를 가져오지 못했어요: " + api.lastError, "warn");
      return [];
    }
  }

  /** 부팅 시: 캐시된 급식·학사일정을 먼저 보여 주고, 없으면 조용히 새로 받는다 */
  async function boot() {
    const st = store();
    try {
      const monday = mondayOf(new Date());
      const cachedMeals = readCache("meal", { from: compact(ymdOf(monday)), to: compact(ymdOf(new Date(monday.getTime() + 4 * 86400000))) });
      if (cachedMeals && cachedMeals.length && !(st.state.meals || []).length) st.state.meals = cachedMeals;
      /* 학사일정도 이 기기에 받아 둔 것이 있으면 먼저 보여 준다.
         (로그아웃해도 첫 화면의 「다가오는 일정」이 비지 않게) */
      const now = new Date();
      const schedFrom = ymdOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      const schedTo = ymdOf(new Date(now.getFullYear(), now.getMonth() + 3, 0));
      const cachedSchedule = readCache("schedule", { from: compact(schedFrom), to: compact(schedTo) });
      if (cachedSchedule && cachedSchedule.length && !(st.state.schoolSchedule || []).length) {
        st.state.schoolSchedule = cachedSchedule;
      }
    } catch (e) { /* 무시 */ }
    api.ready = true;
    if (!(st.state.meals || []).length) syncMeals({ silent: true });
    /* 학사일정은 매번 조용히 한 번 맞춘다 — 12시간 캐시가 남아 있으면 요청 없이
       저장된 목록을 다시 정리(중복·부분 동기화 제거)하고, 오래됐을 때만 새로 받는다. */
    syncSchedule({ silent: true });
    /* 급식선도는 "급식 있는 날"만 서므로 이번 달·다음 달 급식을 미리 받아 둔다 */
    const thisMonth = new Date();
    api.ensureLunchMonth(ymdOf(thisMonth));
    api.ensureLunchMonth(ymdOf(new Date(thisMonth.getFullYear(), thisMonth.getMonth() + 1, 1)));
  }

  S.neis = Object.assign(api, {
    schoolCode: CONFIG.school,
    officeCode: CONFIG.office,
    syncMeals,
    syncSchedule,
    syncTimetable,
    boot,
    groupSchedule,
    mealFromRows,
    timetableDays,
    ymdOf,
    mondayOf,
  });
})();
