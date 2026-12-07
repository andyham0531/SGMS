/* ============================================================
   SGMS v2 — NEIS 오픈 API 연동 골격 (아직 앱에 로드하지 않음)
   실제 배포 시 index.html에서 이 파일을 추가하고 neis.connect() 호출.

   문서: docs/neis-integration.md
   주의: API 키를 이 파일에 하드코딩한 채 공개 저장소에 올리지 말 것.
         GitHub Actions 캐시를 쓰면 사이트는 정적 JSON만 읽으면 된다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const CONFIG = {
    key: "",              // open.neis.go.kr 인증키
    officeCode: "B10",     // 시도교육청 코드
    schoolCode: "",        // 학교 코드
    year: "2026",
    semester: "2",
    base: "https://open.neis.go.kr/hub",
  };

  const cacheKey = (name, params) => "sgms.neis." + name + "." + JSON.stringify(params);

  function cached(name, params, ttl, loader) {
    try {
      const raw = localStorage.getItem(cacheKey(name, params));
      if (raw) {
        const saved = JSON.parse(raw);
        if (Date.now() - saved.at < ttl) return Promise.resolve(saved.data);
      }
    } catch (e) {}
    return loader().then((data) => {
      try {
        localStorage.setItem(cacheKey(name, params), JSON.stringify({ at: Date.now(), data }));
      } catch (e) {}
      return data;
    });
  }

  async function request(path, params) {
    if (!CONFIG.key) throw new Error("NEIS API 키가 설정되지 않았습니다.");
    const qs = new URLSearchParams({
      KEY: CONFIG.key,
      Type: "json",
      pIndex: "1",
      pSize: "100",
      ATPT_OFCDC_SC_CODE: CONFIG.officeCode,
      SD_SCHUL_CODE: CONFIG.schoolCode,
      ...params,
    });
    const res = await fetch(`${CONFIG.base}/${path}?${qs}`);
    if (!res.ok) throw new Error("NEIS 요청 실패: " + res.status);
    const json = await res.json();
    return json[path]?.[1]?.row || [];
  }

  function parseDish(str) {
    if (!str) return { menu: [], allergens: [] };
    const allergens = [];
    const menu = String(str)
      .split(/<br\s*\/?>/i)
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

  S.neis = {
    CONFIG,
    configured: () => !!CONFIG.key && !!CONFIG.schoolCode,

    /** 하루 급식 (조식·중식·석식) */
    async meals(ymd) {
      return cached("meals", { ymd }, 6 * 3600 * 1000, async () => {
        const rows = await request("mealServiceDietInfo", { MLSV_YMD: ymd.replace(/-/g, "") });
        const out = { date: ymd, breakfast: [], lunch: [], dinner: [], kcal: null, lunchKcal: null, allergens: {} };
        rows.forEach((r) => {
          const parsed = parseDish(r.DDISH_NM);
          const kcal = Number(String(r.CAL_INFO || "").replace(/[^\d.]/g, "")) || null;
          if (r.MMEAL_SC_CODE === "1") { out.breakfast = parsed.menu; out.kcal = kcal; out.allergens.breakfast = parsed.allergens; }
          if (r.MMEAL_SC_CODE === "2") { out.lunch = parsed.menu; out.lunchKcal = kcal; out.allergens.lunch = parsed.allergens; }
          if (r.MMEAL_SC_CODE === "3") { out.dinner = parsed.menu; out.allergens.dinner = parsed.allergens; }
        });
        return out;
      });
    },

    /** 기간 학사일정 */
    async schedule(fromYmd, toYmd) {
      return cached("schedule", { fromYmd, toYmd }, 12 * 3600 * 1000, async () => {
        const rows = await request("SchoolSchedule", {
          AA_FROM_YMD: fromYmd.replace(/-/g, ""),
          AA_TO_YMD: toYmd.replace(/-/g, ""),
        });
        return rows.map((r, i) => ({
          id: "neis-" + (r.AA_YMD || "") + "-" + i,
          title: r.EVENT_NM,
          desc: r.EVENT_CNTNT,
          start: `${r.AA_YMD.slice(0, 4)}-${r.AA_YMD.slice(4, 6)}-${r.AA_YMD.slice(6, 8)}`,
          end: `${r.AA_YMD.slice(0, 4)}-${r.AA_YMD.slice(4, 6)}-${r.AA_YMD.slice(6, 8)}`,
          category: /고사|시험/.test(r.EVENT_NM) ? "시험" : "학사",
        }));
      });
    },

    /** 학급 시간표 (하루) */
    async timetable(ymd, grade, classNm) {
      return cached("timetable", { ymd, grade, classNm }, 12 * 3600 * 1000, async () => {
        const rows = await request("hisTimetable", {
          ALL_TI_YMD: ymd.replace(/-/g, ""),
          GRADE: String(grade),
          CLASS_NM: String(classNm),
        });
        return rows
          .sort((a, b) => Number(a.PERIO) - Number(b.PERIO))
          .map((r) => ({
            period: Number(r.PERIO),
            subject: r.ITRT_CNTNT,
            room: r.CLASS_NM ? `${r.CLASS_NM}반` : "",
          }));
      });
    },
  };
})();
