/* ============================================================
   SGMS v2 — NEIS(나이스 교육정보 개방 포털) 실연동

   · 학교: 서울미술고등학교 (서울특별시교육청 B10 / 학교코드 7010185)
   · 급식(mealServiceDietInfo) · 학사일정(SchoolSchedule) · 학급 시간표(hisTimetable)
   · open.neis.go.kr 은 CORS(Access-Control-Allow-Origin: *)를 허용하므로
     브라우저에서 바로 호출한다. 인증키 없이도 위 3개 서비스는 조회되지만
     한 번에 5건까지만 내려와서 6·7교시가 잘린다. 2026-12-11에 학교 운영계정
     인증키를 발급받아 CONFIG.key 에 넣었고, 이제 한 번에 1,000건(한 주·한 달치)을
     받는다 — 시간표는 7교시까지, 급식·학사일정은 기간을 한 번에 조회한다.
   · 학사일정은 **한국 학년도 전체(3월 1일 ~ 다음 해 2월 말)**를 받는다. 달력에서
     지난 3월·5월·10월로 넘겨 봐도 그 달 자료가 이미 기기에 있다는 뜻이다
     (인증키 적용 전의 “지난달 ~ 두 달 뒤”만 받던 판은 학년도 전체 요청 한 번으로 바뀌었다).
   · 응답은 localStorage에 캐시(급식 6시간 · 학사일정 12시간 · 시간표 12시간)해
     오프라인·재방문에서도 화면이 비지 않게 한다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const CONFIG = {
    base: "https://open.neis.go.kr/hub",
    key: "f2dd7826e6da45bdbfa6b0649c0f4381", /* open.neis.go.kr 인증키 — 서울미술고등학교+ 운영계정 (2026-12-11 발급) */
    office: "B10",           /* 서울특별시교육청 */
    school: "7010185",       /* 서울미술고등학교 */
    schoolName: "서울미술고등학교",
    schoolKind: "고등학교",
    address: "서울특별시 관악구 남부순환로247길 26",
    homepage: "https://seoul-art.sen.hs.kr/",
  };

  /* v7 — 학사일정 조회 범위를 「지난달 ~ 두 달 뒤」에서 **학년도 전체(3월~2월)**로
     넓히면서 올렸다. v6 캐시에는 11~1월분만 들어 있어서, 그대로 두면 3월·5월·10월
     달력이 빈 채로 남는다. (v6은 학사일정에서 「토요휴업일」·「방학중」을 빼며,
     v5는 교시에 분반 두 과목을 함께 담는 지금 모양으로 바꾸며 올린 것.)
     같은 접두어를 쓰는 급식·시간표 캐시도 이때 한 번 다시 받는다. */
  const CACHE_PREFIX = "sgms.neis.v7.";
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

  /* ── 한국 학년도 경계 ────────────────────────────────────
     3월 1일 ~ 다음 해 2월 말(윤년이면 29일). 1~2월은 해가 바뀌었어도 아직
     지난해 3월에 시작한 학년도 안이므로 시작 연도를 하나 앞으로 잡는다.
     달력·학사일정이 이 범위를 한 번에 받아 두면, 학기 중 어느 달로 넘겨 봐도
     다시 나이스를 부르지 않고 그 달 일정이 그대로 나온다. */
  function academicYearRange(date) {
    const d = date instanceof Date ? date : new Date(date || Date.now());
    const startYear = d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return {
      startYear,
      label: `${startYear}학년도`,
      from: `${startYear}-03-01`,
      to: ymdOf(new Date(startYear + 1, 2, 0)),   /* 2월 말일 — new Date(2028, 2, 0) = 2028-02-29 */
    };
  }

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

  /* NEIS 한 번 호출 — { rows, total } 을 돌려준다.
     total(list_total_count)과 rows 길이를 비교하면 "잘렸는지"를 알 수 있다.
     인증키가 없으면 total 8인 날도 5행만 오므로 그 차이가 곧 잘림이다. */
  async function requestRaw(path, params) {
    const qs = new URLSearchParams({
      Type: "json",
      pIndex: "1",
      pSize: "1000",
      ATPT_OFCDC_SC_CODE: CONFIG.office,
      SD_SCHUL_CODE: CONFIG.school,
      ...params,
    });
    if (CONFIG.key) qs.set("KEY", CONFIG.key);
    const res = await fetch(`${CONFIG.base}/${path}?${qs.toString()}`, { cache: "no-store" });
    if (!res.ok) throw new Error("NEIS 요청 실패 (" + res.status + ")");
    const json = await res.json();
    /* 인증키 오류(ERROR-290)·일일 트래픽 초과(ERROR-337)는 목록 대신 바깥 RESULT 로 온다 */
    if (json && json.RESULT && json.RESULT.CODE) {
      throw new Error("NEIS: " + (json.RESULT.MESSAGE || json.RESULT.CODE));
    }
    const wrap = json[path];
    if (!Array.isArray(wrap)) throw new Error("NEIS 응답 형식 오류");
    const head = wrap[0] && Array.isArray(wrap[0].head) ? wrap[0].head : [];
    const result = (head[1] && head[1].RESULT) || {};
    const code = result.CODE || "INFO-000";
    if (code !== "INFO-000" && code !== "INFO-200") {
      throw new Error("NEIS: " + (result.MESSAGE || code));
    }
    const body = wrap[1];
    const rows = (body && body.row) || [];
    const total = Number(head[0] && head[0].list_total_count);
    return { rows, total: Number.isFinite(total) ? total : rows.length, code };
  }

  async function request(path, params) {
    return (await requestRaw(path, params)).rows;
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

  /* ── 달력에 올리지 않는 나이스 학사일정 이름 ──────────────────
     나이스 학사일정은 “쉬는 날”도 하루마다 한 줄씩 내려 준다.
       · 토요휴업일 — 쉬는 토요일마다 (2026-11~2027-02 실측 17건)
       · 방학중   — 방학 기간 내내 하루씩 (같은 기간 실측 55건)
     그대로 두면 한 달 달력이 같은 이름으로 덮이고, “토요일은 원래 쉬는 날”·
     “방학이면 학교를 안 간다”는 당연한 사실만 반복된다. 그래서 이 두 이름은
     일정으로 만들지 않고 아무 표시 없는 일반 요일(주말 토요일)로 둔다.
     반대로 방학식·개학식·겨울방학·여름방학·재량휴업일처럼 하루를 짚어 주는
     일정은 그대로 남긴다. 그래서 이름을 느슬하게(“토요휴업으로 시작하면”) 잡지 않고,
     공백·괄호만 없앤 뒤 정확히 그 이름일 때만 뺀다 — 「토요휴업일 보강수업」처럼
     그날 실제로 하는 일이 이름에 붙은 일정을 지워 버리지 않으려는 것이다. */
  function isNoiseEventName(name) {
    const t = String(name || "").replace(/[\s\u00a0\u3000]+/g, "").replace(/[\[\]()【】〈〉<>]/g, "");
    if (!t) return false;
    if (t === "토요휴업일" || t === "토요휴업") return true;   /* 토요 휴업일·[토요휴업일] 포함 */
    return t === "방학중";                                        /* 정확히 방학중 — 방학식·겨울방학은 남긴다 */
  }

  /* 같은 이름 일정이 붙어 있으면 시작~종료로 묶는다 (예: 기말고사 12/8~12/11) */
  function groupSchedule(rows) {
    const sorted = rows
      .filter((r) => !isNoiseEventName(r && r.EVENT_NM))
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
  /* v2 — 인증키 적용 전(한 주 5건까지만 오던 때) 색인을 버린다. 그때는 목~금이
     "급식 없음"으로 남아 있었을 수 있다. */
  const LUNCH_PREFIX = "sgms.lunch.v2.";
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
      /* 인증키가 있으면 그 달을 한 번에 받는다 — 주 단위로 다섯 번 부를 필요가 없다. */
      if (CONFIG.key) {
        try {
          const part = await requestRaw("mealServiceDietInfo", {
            MLSV_FROM_YMD: compact(ymdOf(first)),
            MLSV_TO_YMD: compact(ymdOf(last)),
          });
          const lunch = new Set(
            part.rows.filter((r) => String(r.MMEAL_SC_CODE) === "2").map((r) => expand(r.MLSV_YMD))
          );
          if (part.rows.length < part.total) complete = false;
          for (let d = new Date(first); d <= last; d = new Date(d.getTime() + 86400000)) {
            const k = ymdOf(d);
            days[k] = lunch.has(k);
          }
        } catch (e) {
          complete = false;
        }
      }
      for (let cursor = new Date(first); !CONFIG.key && cursor <= last; ) {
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
     · 같은 교시가 두 줄로 오는 날이 있다 — 2학년 3반처럼 한 반이 선택과목으로
       갈라지면(여행지리 / 윤리문제 탐구) 같은 PERIO 가 두 번 내려온다.
       한 과목만 남기면 나머지 쪽 학생에게는 틀린 시간표가 되므로 둘 다 남긴다.
       화면은 첫 과목을 크게, 나머지를 작은 줄로 적는다(좁은 폰에서도 칸이 안 넘치게).
     · 같은 과목이 그대로 두 번 온 경우(중복 등록)는 한 번만 남긴다. */
  function timetableDays(rows) {
    const byDate = {};
    rows.forEach((r) => {
      const date = expand(r.ALL_TI_YMD);
      const period = Number(r.PERIO) || 0;
      const subject = String(r.ITRT_CNTNT || "").trim() || "—";
      if (!date || !period) return;
      const list = (byDate[date] = byDate[date] || []);
      const hit = list.find((p) => p.period === period);
      if (hit) {
        if (!hit.subjects.includes(subject)) hit.subjects.push(subject);
        return;
      }
      list.push({ period, subjects: [subject], room: "", teacher: "", moving: false });
    });
    return Object.keys(byDate)
      .sort()
      .map((date) => ({
        date,
        periods: byDate[date]
          .sort((a, b) => a.period - b.period)
          .map((p) => ({
            period: p.period,
            subject: p.subjects.join(" / "),
            subjectFirst: p.subjects[0],
            subjectAlt: p.subjects.slice(1).join(" / "),
            room: p.room,
            teacher: p.teacher,
            moving: p.moving,
            time: PERIOD_TIMES[p.period - 1] || "",
          })),
      }));
  }

  /* 학사일정 한 구간 — 응답이 잘렸으면(받은 건수 < 전체 건수) 기간을 반으로
     나눠 더 받는다(같은 날짜·이름은 한 번만). 인증키가 없을 때는 5건에서,
     있을 때는 1,000건에서 잘리므로 같은 규칙이 그대로 통한다. */
  async function scheduleRows(fromYmd, toYmd, depth = 0) {
    const from = ymdOf(fromYmd);
    const to = ymdOf(toYmd);
    let part;
    try {
      part = await requestRaw("SchoolSchedule", {
        AA_FROM_YMD: compact(from),
        AA_TO_YMD: compact(to),
        pSize: "1000",
      });
    } catch (e) {
      return [];
    }
    const rows = part.rows;
    if (rows.length < part.total && depth < 5 && from !== to) {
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

    /** 기간 급식 (한 주 · 한 달) — 인증키가 있으면 기간을 한 번에 받고,
        없으면 하루씩 조회해 합친다(키가 없으면 기간 조회도 5건까지만 온다). */
    async meals(fromYmd, toYmd) {
      const key = { from: compact(fromYmd), to: compact(toYmd) };
      const cached = readCache("meal", key);
      if (cached) return cached;
      const out = [];
      const start = new Date(String(fromYmd).slice(0, 10) + "T00:00:00");
      const end = new Date(String(toYmd).slice(0, 10) + "T00:00:00");
      if (CONFIG.key) {
        try {
          const part = await requestRaw("mealServiceDietInfo", {
            MLSV_FROM_YMD: compact(ymdOf(start)),
            MLSV_TO_YMD: compact(ymdOf(end)),
          });
          const byDate = {};
          part.rows.forEach((r) => {
            const d = expand(r.MLSV_YMD);
            (byDate[d] = byDate[d] || []).push(r);
          });
          Object.keys(byDate).sort().forEach((d) => {
            const one = mealFromRows(d, byDate[d]);
            if ((one.breakfast || []).length || (one.lunch || []).length || (one.dinner || []).length) out.push(one);
          });
          /* 그 주에 급식이 아예 없을 수도 있다(방학·시험) — 그때는 하루씩 또 묻지 않는다. */
          writeCache("meal", key, out);
          return out;
        } catch (e) {
          /* 기간 조회가 안 되면(서버가 기간을 무시하는 경우) 아래에서 하루씩 받는다 */
        }
      }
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

    /** 학사일정 (기간) — 인증키가 있으면 기간을 한 번에 받고(학년도 전체여도
        한 번), 응답이 잘리면 기간을 반으로 나눠 더 받는다. */
    async schedule(fromYmd, toYmd) {
      const key = { from: compact(fromYmd), to: compact(toYmd) };
      const cached = readCache("schedule", key);
      if (cached) {
        /* 예전 판(캐시)에 남은 토요휴업일·방학중도 읽을 때 걸러 낸다 */
        const clean = Array.isArray(cached) ? cached.filter((e) => !isNoiseEventName(e && e.title)) : cached;
        if (Array.isArray(clean) && clean.length !== (cached || []).length) writeCache("schedule", key, clean);
        return clean;
      }
      const from = new Date(String(fromYmd).slice(0, 10) + "T00:00:00");
      const to = new Date(String(toYmd).slice(0, 10) + "T00:00:00");
      const rows = [];
      if (CONFIG.key) {
        /* 인증키가 있으면 기간을 한 번에 받는다 — 학년도 전체(2026-03-01~2027-02-28)도
           254행이라 1,000건 안쪽이다. 잘리면 scheduleRows가 반씩 나눠 더 받는다.
           기간 조회가 통째로 실패하면(빈 응답) 달 단위로 나눠 다시 시도한다. */
        rows.push(...(await scheduleRows(from, to)));
        if (!rows.length) {
          let cursor = new Date(from.getFullYear(), from.getMonth(), 1);
          while (cursor <= to) {
            const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
            const a = cursor < from ? from : cursor;
            const b = monthEnd > to ? to : monthEnd;
            rows.push(...(await scheduleRows(a, b)));
            cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
          }
        }
      } else {
        /* 인증키가 없으면 한 번에 5건까지만 오므로 주 단위로 나누어 받는다
           (달 단위로 받으면 그 달의 앞 5건만 남는다 — 예: 12월이면 기말고사까지만). */
        let cursor = mondayOf(from);
        while (cursor <= to) {
          const weekEnd = new Date(cursor.getTime() + 6 * 86400000);
          const a = cursor < from ? from : cursor;
          const b = weekEnd > to ? to : weekEnd;
          rows.push(...(await scheduleRows(a, b)));
          cursor = new Date(cursor.getTime() + 7 * 86400000);
        }
      }
      const out = groupSchedule(rows);
      writeCache("schedule", key, out);
      return out;
    },

    /** 학급 시간표 (한 주 · 월~금)
        인증키가 있으면 한 주를 한 번에 받는다(월~금·7교시까지 30행 안팎).
        키가 없거나 한 주 조회가 실패하면 하루씩 나눠 부른다 — 그때는 NEIS가
        한 번에 5행까지만 주므로 6·7교시가 잘릴 수 있다. */
    async timetable(weekStartYmd, grade, cls) {
      const start = new Date(weekStartYmd + "T00:00:00");
      const key = { from: compact(ymdOf(start)), grade: Number(grade), cls: Number(cls) };
      const cached = readCache("timetable", key);
      if (cached) {
        const out = Array.isArray(cached) ? { days: cached, capped: false } : cached;
        return { ...out, days: fillMajorPractice(out.days, weekStartYmd, grade) };
      }
      const daysOfWeek = Array.from({ length: 5 }, (_, i) => new Date(start.getTime() + i * 86400000));
      const rows = [];
      let capped = false;
      const query = { GRADE: String(grade), CLASS_NM: String(cls), pSize: "1000" };
      if (CONFIG.key) {
        try {
          const part = await requestRaw("hisTimetable", {
            ...query,
            TI_FROM_YMD: compact(ymdOf(daysOfWeek[0])),
            TI_TO_YMD: compact(ymdOf(daysOfWeek[4])),
          });
          rows.push(...part.rows);
          /* 받은 행이 서버가 말한 전체 건수보다 적으면 잘린 것이다 */
          capped = part.rows.length < part.total;
        } catch (e) {
          /* 한 주 조회가 실패하면 아래에서 하루씩 받는다 */
        }
      }
      if (!rows.length) {
        for (const d of daysOfWeek) {
          const ymd = compact(ymdOf(d));
          try {
            const part = await requestRaw("hisTimetable", { ...query, TI_FROM_YMD: ymd, TI_TO_YMD: ymd });
            if (part.rows.length < part.total) capped = true;
            rows.push(...part.rows);
          } catch (e) {
            /* 그날만 실패해도 나머지 날은 보여 준다 */
          }
        }
      }
      const days = timetableDays(rows);
      if (days.length) writeCache("timetable", key, { days, capped });
      return { days: fillMajorPractice(days, weekStartYmd, grade), capped };
    },
  };

  function fillMajorPractice(days, weekStartYmd, grade) {
    if (Number(grade) !== 2 || !Array.isArray(days) || !days.length) return days;
    const start = new Date(String(weekStartYmd).slice(0, 10) + "T00:00:00");
    const slots = [
      { offset: 0, periods: [4, 5, 6] },
      { offset: 1, periods: [4, 5, 6, 7] },
    ];
    const next = days.map((d) => ({
      ...d,
      periods: Array.isArray(d.periods) ? d.periods.slice() : [],
    }));
    slots.forEach(({ offset, periods }) => {
      const ymd = ymdOf(new Date(start.getTime() + offset * 86400000));
      let day = next.find((d) => String(d.date).slice(0, 10) === ymd);
      if (!day) {
        day = { date: ymd, periods: [] };
        next.push(day);
      }
      periods.forEach((period) => {
        if (day.periods.some((p) => p.period === period)) return;
        day.periods.push({
          period,
          subject: "전공실기",
          subjectFirst: "전공실기",
          subjectAlt: "",
          room: "",
          teacher: "",
          moving: false,
          time: PERIOD_TIMES[period - 1] || "",
        });
      });
      day.periods.sort((a, b) => a.period - b.period);
    });
    next.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return next;
  }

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

  /** 학사일정(**이 학년도 전체** 3월 1일 ~ 다음 해 2월 말)을 state.schoolSchedule 에 채운다
      (NEIS 항목만 교체) */
  async function syncSchedule({ silent = false } = {}) {
    const st = store();
    const range = academicYearRange();
    try {
      const list = await api.schedule(range.from, range.to);
      /* 받아온 것이 하나도 없으면 기존 나이스 일정을 지우지 않는다 —
         통신 실패·나이스 점검 때 달력이 통째로 비는 것을 막는다. */
      if (!list.length) {
        api.lastError = "학사일정을 받아오지 못했어요";
        if (!silent && S.ui) S.ui.toast("학사일정을 가져오지 못했어요. 잠시 뒤 다시 시도해요", "warn");
        return [];
      }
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
      st.state.schoolSchedule = Array.from(byKey.values()).filter((e) => !isNoiseEventName(e && e.title));
      st.save();
      api.lastSync = new Date().toISOString();
      api.lastError = null;
      if (!silent && S.ui) S.ui.toast(`학사일정 ${list.length}건을 나이스에서 가져왔어요 (${range.label} 전체)`);
      if (S.app) S.app.refresh();
      return list;
    } catch (err) {
      api.lastError = err.message || String(err);
      if (!silent && S.ui) S.ui.toast("학사일정을 가져오지 못했어요: " + api.lastError, "warn");
      return [];
    }
  }

  /** 선택한 학년·반의 한 주(월~금) 시간표를 state.timetable 에 채운다
      weekStart — 그릴 주의 월요일(YYYY-MM-DD·Date). 없으면 이번 주.
      주말·월요일 아침에는 홈·시간표가 다가오는 등교 주간(U.schoolWeekMonday)을
      그리므로, 받아 오는 주와 그리는 주가 어긋나지 않게 함께 넘긴다. */
  async function syncTimetable(grade, cls, { silent = false, weekStart = null } = {}) {
    const st = store();
    const g = Number(grade) || 2;
    const c = Number(cls) || 3;
    const base = weekStart
      ? (weekStart instanceof Date ? weekStart : new Date(String(weekStart).slice(0, 10) + "T00:00:00"))
      : (S.util && S.util.schoolWeekMonday ? S.util.schoolWeekMonday() : new Date());
    const monday = mondayOf(base);
    const mondayYmd = ymdOf(monday);
    try {
      const { days, capped } = await api.timetable(mondayYmd, g, c);
      st.state.timetable = { className: `${g}학년 ${c}반`, days, capped: !!capped, weekStart: mondayYmd };
      /* 어느 학급의 어느 주를 언제 확인했는지 — 자료가 비어 있거나 실패했을 때
         화면이 “불러오는 중”에 머물지 않고 “아직 없어요/못 가져왔어요”로 끝낼 수 있게 한다. */
      st.state.ttSync = { className: `${g}학년 ${c}반`, weekStart: mondayYmd, at: new Date().toISOString(), error: null };
      if (!silent && S.ui) {
        S.ui.toast(days.length ? `${g}학년 ${c}반 시간표를 나이스에서 가져왔어요` : "이번 주 시간표가 아직 없어요", days.length ? "ok" : "warn");
      }
      api.lastError = null;
      if (S.app) S.app.refresh();
      return days;
    } catch (err) {
      api.lastError = err.message || String(err);
      /* 실패도 기록해 둔다 — 화면이 계속 “불러오는 중”에 머물지 않게(기존 자료는 그대로 둔다). */
      st.state.ttSync = { className: `${g}학년 ${c}반`, weekStart: mondayYmd, at: new Date().toISOString(), error: api.lastError };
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
         (로그아웃해도 첫 화면의 「다가오는 일정」이 비지 않게)
         syncSchedule과 **같은 기간(학년도 전체)** 으로 읽어야 캐시가 맞는다. */
      const schedRange = academicYearRange();
      const cachedSchedule = readCache("schedule", { from: compact(schedRange.from), to: compact(schedRange.to) });
      if (cachedSchedule && cachedSchedule.length && !(st.state.schoolSchedule || []).length) {
        st.state.schoolSchedule = cachedSchedule.filter((e) => !isNoiseEventName(e && e.title));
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
    academicYearRange,
    groupSchedule,
    isNoiseEventName,
    mealFromRows,
    timetableDays,
    ymdOf,
    mondayOf,
  });
})();
