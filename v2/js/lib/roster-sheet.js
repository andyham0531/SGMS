/* ============================================================
   SGMS v2 — 명렬표 엑셀(.xlsx · .xls) · CSV 읽기/쓰기

   · SheetJS(xlsx.full.min.js)는 명렬표 화면에서 엑셀이 필요할 때만
     js/vendor/ 에서 동적으로 불러온다(첫 화면 번들 무게는 그대로).
   · 엑셀·CSV에서 쓸 수 있는 행만 골라 { 학번: 이름 } 으로 정리하고,
     시스템이 바로 쓰는 '학번,이름' CSV 문자열로 바꾼다.
   · 지원하는 엑셀 모양
       - 머리글 있음/없음: '학번'·'이름'(또는 '성명') 열 자동 인식
       - '학년'·'반'·'번호' 열이 따로 있으면 학번 5자리로 조합
       - 제목 행("2026학년도 … 명렬표")·빈 행은 건너뜀
       - 그 밖에는 한 행에서 5자리 학번 + 이름을 찾아냄
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const XS = (S.sheet = {});

  const VENDOR = "js/vendor/xlsx.full.min.js";
  const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const CSV_TYPE = "text/csv;charset=utf-8";
  const MAX_NAME = 20;

  let libPromise = null;

  /* ── SheetJS 동적 로드 ───────────────────────────────── */
  XS.loadLib = function () {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (libPromise) return libPromise;
    libPromise = new Promise((resolve, reject) => {
      let url = VENDOR;
      try { url = new URL(VENDOR, document.baseURI).href; } catch (e) { /* 상대 경로 그대로 */ }
      const el = document.createElement("script");
      el.src = url;
      el.async = true;
      el.onload = () => {
        if (window.XLSX) {
          cacheForOffline(url);
          return resolve(window.XLSX);
        }
        libPromise = null;
        el.remove();
        reject(new Error("엑셀 라이브러리를 읽지 못했어요. 새로고침 후 다시 시도해 주세요."));
      };
      el.onerror = () => {
        libPromise = null;
        el.remove();
        reject(new Error("엑셀 기능을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요."));
      };
      document.head.appendChild(el);
    });
    return libPromise;
  };

  /* 명렬표 화면에 들어오면 미리 받아 둔다(엑셀 버튼이 바로 반응하도록). */
  XS.preload = function () {
    if (window.XLSX || libPromise) return;
    const run = () => { XS.loadLib().catch(() => {}); };
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 1200);
  };

  /* 한 번 불러온 라이브러리는 서비스 워커 캐시에도 넣어, 다음부터는 오프라인에서도 쓴다. */
  function cacheForOffline(url) {
    try {
      const sw = navigator.serviceWorker;
      if (sw && sw.controller) sw.controller.postMessage({ type: "CACHE_URLS", urls: [url] });
    } catch (e) { /* 서비스 워커가 없으면 그냥 둔다 */ }
  }

  /* ── 값 다듬기 ───────────────────────────────────────── */
  function norm(v) {
    if (v == null) return "";
    return String(v)
      .replace(/[\u200b-\u200d\ufeff]/g, "")
      .replace(/\u00a0|\u3000/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function headKey(v) {
    return norm(v).replace(/[\s()[\]{}·:.\-_/\\]/g, "").toLowerCase();
  }

  function idDigits(v) {
    let t = norm(v);
    t = t.replace(/^(\d+)\.0+$/, "$1"); // 엑셀이 숫자를 20328.0 으로 준 경우
    if (/^\d+$/.test(t)) return t;
    if (/^[\d,\s]+$/.test(t)) return t.replace(/[,\s]/g, "");
    return "";
  }

  const HEAD = {
    id: (v) => {
      const k = headKey(v);
      return k === "학번" || k.indexOf("학번") === 0 || k === "studentid" || k === "id" || k === "학생번호";
    },
    name: (v) => {
      const k = headKey(v);
      return k === "이름" || k === "성명" || k === "학생명" || k === "성명한글" || k === "name" || k === "studentname";
    },
    grade: (v) => {
      const k = headKey(v);
      return k === "학년" || k === "grade";
    },
    klass: (v) => {
      const k = headKey(v);
      return k === "반" || k === "반명" || k === "학급" || k === "학급명" || k === "class";
    },
    num: (v) => {
      const k = headKey(v);
      return k === "번호" || k === "번" || k === "no" || k === "num" || k === "number";
    },
  };

  function isHeaderCell(v) {
    return HEAD.id(v) || HEAD.name(v) || HEAD.grade(v) || HEAD.klass(v) || HEAD.num(v);
  }

  function validName(v) {
    const t = norm(v);
    if (!t || t.length > MAX_NAME) return false;
    if (/^\d+$/.test(t)) return false;
    if (isHeaderCell(t)) return false;
    if (/^(합계|계|총계|소계|총원|인원)$/.test(t)) return false;
    return true;
  }

  function isTitleRow(cells) {
    const filled = cells.filter(Boolean);
    if (filled.length !== 1) return false;
    const t = filled[0];
    if (/^\d+$/.test(t)) return false;
    return /(명렬표|학년도|서울미술고|학생\s*현황|목록|명단|합계|총계|소계)/.test(t);
  }

  function pushExample(stats, lineNo, cells, why) {
    if (!stats || stats.examples.length >= 3) return;
    const text = cells.filter(Boolean).join(" / ").slice(0, 40);
    stats.examples.push(`${lineNo}행 “${text}” — ${why}`);
  }

  /* ── 행 배열 → { 학번: 이름 } ─────────────────────────── */
  XS.parseRows = function (rows) {
    const grid = (Array.isArray(rows) ? rows : []).map((r) =>
      Array.isArray(r) ? r.map(norm) : [norm(r)]
    );

    let headRow = -1;
    let cols = {};
    let mode = "fallback";
    const scan = Math.min(grid.length, 25);
    for (let i = 0; i < scan; i++) {
      const cells = grid[i];
      if (!cells || !cells.filter(Boolean).length) continue;
      let score = 0;
      const found = {};
      cells.forEach((c, j) => {
        if (!c) return;
        if (found.id == null && HEAD.id(c)) { found.id = j; score++; }
        else if (found.name == null && HEAD.name(c)) { found.name = j; score++; }
        else if (found.grade == null && HEAD.grade(c)) { found.grade = j; score++; }
        else if (found.klass == null && HEAD.klass(c)) { found.klass = j; score++; }
        else if (found.num == null && HEAD.num(c)) { found.num = j; score++; }
      });
      if (score >= 2 && (found.id != null || found.name != null)) {
        headRow = i;
        cols = found;
        break;
      }
    }
    if (headRow >= 0) {
      if (cols.id != null) mode = "id";
      else if (cols.grade != null && cols.klass != null && cols.num != null) mode = "split";
    }

    const map = {};
    const stats = { rows: 0, accepted: 0, empty: 0, skipped: 0, dupes: 0, invalid: 0, examples: [] };
    const start = headRow >= 0 ? headRow + 1 : 0;

    for (let i = start; i < grid.length; i++) {
      const cells = grid[i] || [];
      const filled = cells.filter(Boolean);
      if (!filled.length) { stats.empty++; continue; }
      stats.rows++;

      /* 같은 머리글이 중간에 한 번 더 나오는 표 */
      if ((cols.id != null && HEAD.id(cells[cols.id] || "")) ||
          (cols.name != null && HEAD.name(cells[cols.name] || "")) ||
          (filled.length === 2 && filled.every((c) => isHeaderCell(c)))) {
        stats.skipped++;
        continue;
      }
      if (isTitleRow(cells)) { stats.skipped++; continue; }

      let id = "";
      let name = "";

      /* 1) '학번' 열 */
      if (cols.id != null && cells[cols.id]) {
        id = idDigits(cells[cols.id]);
        if (cols.name != null) name = cells[cols.name] || "";
      }

      /* 2) '학년' + '반' + '번호' 열 → 학번 5자리 */
      if (!id && cols.grade != null && cols.klass != null && cols.num != null) {
        const g = idDigits(cells[cols.grade] || "");
        const c = idDigits(cells[cols.klass] || "");
        const n = idDigits(cells[cols.num] || "");
        if (g.length === 1 && c && n) {
          id = g + c.padStart(2, "0") + n.padStart(2, "0");
          if (!name && cols.name != null) name = cells[cols.name] || "";
        }
      }

      /* 3) 한 칸에 "20101 김도윤" 처럼 들어 있는 경우 */
      if (!id) {
        const single = filled.find((c) => /^\d{4,6}\s*[,\/\t ]\s*\S+/.test(c));
        if (single) {
          const m = single.match(/^(\d{4,6})\s*[,\/\t ]\s*(.+)$/);
          if (m) {
            id = m[1];
            if (!name) name = m[2];
          }
        }
      }

      /* 4) 그 밖에는 첫 5자리 숫자 칸 + 이름 칸 */
      if (!id) {
        const idIdx = cells.findIndex((c) => {
          const d = idDigits(c);
          return d.length >= 4 && d.length <= 6 && norm(c).replace(/[\d,.\s]/g, "") === "";
        });
        if (idIdx >= 0) {
          id = idDigits(cells[idIdx]);
          if (!name) {
            name = cells.find((c, j) => j !== idIdx && c && validName(c)) || "";
          }
        }
      }

      if (!id) { stats.invalid++; pushExample(stats, i + 1, filled, "학번 없음"); continue; }
      if (!/^\d{5}$/.test(id)) { stats.invalid++; pushExample(stats, i + 1, filled, "학번이 5자리가 아님"); continue; }
      /* 학번에서 학년·반을 읽으므로, 읽히지 않는 학번(학년 1~3·반 1~5·번호 1~99 밖)은 보내지 않는다. */
      if (S.util && S.util.isStudentId && !S.util.isStudentId(id)) {
        stats.invalid++;
        pushExample(stats, i + 1, filled, "학년·반 확인(1~3학년 · 1~5반)");
        continue;
      }
      const nm = norm(name);
      if (!validName(nm)) { stats.invalid++; pushExample(stats, i + 1, filled, nm ? "이름 형식 확인" : "이름 없음"); continue; }
      if (Object.prototype.hasOwnProperty.call(map, id)) stats.dupes++;
      map[id] = nm;
    }

    stats.accepted = Object.keys(map).length;
    stats.mode = mode;
    const result = { map, stats, mode, headerFound: headRow >= 0 };
    if (!stats.accepted) {
      const err = new Error(
        stats.rows
          ? "학번 5자리와 이름을 찾지 못했어요. ‘학번’·‘이름’ 열이 있는지(또는 ‘학년’·‘반’·‘번호’ 열), 학번이 5자리인지 확인해 주세요."
          : "엑셀 시트가 비어 있어요. 첫 시트에 학번과 이름을 적어 주세요."
      );
      err.stats = stats;
      throw err;
    }
    return result;
  };

  /* ── CSV 문자열 ↔ 행 배열 ────────────────────────────── */
  function parseCsv(text) {
    const s = String(text || "").replace(/^\ufeff/, "");
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cell += '"'; i++; continue; }
          quoted = false;
          continue;
        }
        cell += ch;
        continue;
      }
      if (ch === '"') { quoted = true; continue; }
      if (ch === ",") { row.push(cell); cell = ""; continue; }
      if (ch === "\r") continue;
      if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; continue; }
      cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  function csvCell(v) {
    const t = String(v == null ? "" : v);
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  /* 정리된 '학번,이름' CSV — 학번 순 */
  XS.toCsv = function (map, opts = {}) {
    const rows = Object.keys(map || {})
      .sort((a, b) => String(a).localeCompare(String(b), "en", { numeric: true }))
      .map((id) => [id, map[id]]);
    if (opts.header !== false) rows.unshift(["학번", "이름"]);
    return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
  };

  /* ── 미리보기 안내 문구 ──────────────────────────────── */
  XS.statsLine = function (stats) {
    if (!stats) return "";
    const bits = [];
    if (stats.accepted != null) bits.push(`인식 ${stats.accepted}명`);
    const skipped = (stats.empty || 0) + (stats.skipped || 0);
    if (skipped) bits.push(`빈 행·제목 ${skipped}행 건너뜀`);
    if (stats.dupes) bits.push(`중복 ${stats.dupes}건(마지막 값 사용)`);
    if (stats.invalid) bits.push(`형식 오류 ${stats.invalid}건`);
    return bits.join(" · ");
  };

  XS.modeLabel = function (mode) {
    if (mode === "id") return "‘학번’·‘이름’ 열 인식";
    if (mode === "split") return "‘학년’·‘반’·‘번호’로 학번 조합";
    if (mode === "text") return "텍스트에서 인식";
    if (mode === "current") return "현재 명렬표 그대로";
    return "5자리 학번·이름 자동 인식";
  };

  /* ── 파일 읽기 ───────────────────────────────────────── */
  function readArrayBuffer(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("파일을 읽지 못했어요."));
      reader.readAsArrayBuffer(file);
    });
  }

  async function readText(file) {
    let text = new TextDecoder("utf-8").decode(await readArrayBuffer(file));
    if (text.indexOf("\ufffd") >= 0) {
      /* 행정실 CSV는 EUC-KR(CP949)인 경우가 많다. */
      try {
        const alt = new TextDecoder("euc-kr").decode(await readArrayBuffer(file));
        if (alt.indexOf("\ufffd") < 0) text = alt;
      } catch (e) { /* 브라우저가 euc-kr을 모르면 UTF-8 결과 그대로 */ }
    }
    return text.replace(/^\ufeff/, "");
  }

  XS.isExcel = function (file) {
    const name = (file && file.name ? file.name : "").toLowerCase();
    const type = (file && file.type ? file.type : "").toLowerCase();
    return /\.(xlsx|xlsm|xlsb|xls)$/.test(name) || /spreadsheet|ms-excel/.test(type);
  };

  /**
   * 명렬표 파일 하나를 읽어 { map, csv, stats, kind, fileName, sheetName } 을 돌려준다.
   * 엑셀(.xlsx·.xls)·CSV는 열을 해석해 '학번,이름' 으로 정리하고,
   * JSON·TXT는 기존 파서(U.parseRoster)를 그대로 쓴다.
   */
  XS.readRosterFile = async function (file) {
    if (!file) throw new Error("파일을 선택해 주세요.");
    const name = file.name || "명렬표";
    const lower = name.toLowerCase();

    if (XS.isExcel(file)) {
      const XLSX = await XS.loadLib();
      let wb;
      try {
        wb = XLSX.read(new Uint8Array(await readArrayBuffer(file)), { type: "array" });
      } catch (e) {
        throw new Error(`“${name}” 을(를) 엑셀로 읽지 못했어요. .xlsx 또는 .xls 파일인지 확인해 주세요.`);
      }
      if (!wb.SheetNames || !wb.SheetNames.length) throw new Error("엑셀에 시트가 없어요.");
      const sheetName = wb.SheetNames[0];
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false, defval: "" });
      const out = XS.parseRows(rows);
      out.kind = "excel";
      out.fileName = name;
      out.sheetName = sheetName;
      out.csv = XS.toCsv(out.map);
      return out;
    }

    const text = await readText(file);

    if (lower.endsWith(".csv") || (file.type || "").toLowerCase() === "text/csv") {
      try {
        const out = XS.parseRows(parseCsv(text));
        out.kind = "csv";
        out.fileName = name;
        out.sheetName = "";
        out.csv = XS.toCsv(out.map);
        return out;
      } catch (err) {
        const map = U.parseRoster(text); // 마지막 안전망 — "20101,김도윤" 목록
        return {
          kind: "csv",
          fileName: name,
          sheetName: "",
          map,
          csv: XS.toCsv(map),
          stats: { accepted: Object.keys(map).length, mode: "text", examples: [] },
        };
      }
    }

    const map = U.parseRoster(text);
    return {
      kind: "text",
      fileName: name,
      sheetName: "",
      map,
      csv: text,
      stats: { accepted: Object.keys(map).length, mode: "text", examples: [] },
    };
  };

  /* ── 내려받기 ────────────────────────────────────────── */
  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 3000);
  }

  XS.filename = function (ext) {
    return `서울미술고등학교_명렬표_${U.ymd(new Date())}.${ext}`;
  };

  function aoaOf(map) {
    const rows = Object.keys(map || {})
      .sort((a, b) => String(a).localeCompare(String(b), "en", { numeric: true }))
      .map((id) => [String(id), map[id]]);
    return [["학번", "이름"]].concat(rows);
  }

  function sheetOf(XLSX, aoa) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 12 }, { wch: 20 }];
    if (ws["!ref"]) ws["!autofilter"] = { ref: ws["!ref"] };
    return ws;
  }

  /** 현재 명렬표(또는 비어 있으면 머리글만)를 .xlsx 로 내려받는다. */
  XS.downloadXlsx = async function (map, filename) {
    const XLSX = await XS.loadLib();
    const aoa = aoaOf(map);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheetOf(XLSX, aoa), "명렬표");
    const data = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    saveBlob(new Blob([data], { type: MIME_XLSX }), filename || XS.filename("xlsx"));
    return aoa.length - 1;
  };

  /** 빈 '학번·이름' 시트 + 작성 안내 시트가 담긴 양식. */
  XS.downloadTemplate = async function (filename) {
    const XLSX = await XS.loadLib();
    const aoa = [["학번", "이름"]];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheetOf(XLSX, aoa), "명렬표");
    const guide = [
      ["서울미술고등학교 명렬표 양식 — 작성 안내"],
      [""],
      ["1. 첫 시트 ‘명렬표’에 학번과 이름을 적습니다. (둘째 시트는 안내용이라 읽지 않습니다)"],
      ["2. 학번은 5자리 숫자입니다. 학년 1자리 + 반 2자리 + 번호 2자리"],
      ["   예) 2학년 3반 28번 → 20328"],
      ["3. ‘학년’·‘반’·‘번호’를 따로 적어도 앱이 학번으로 합칩니다."],
      ["4. 제목 행이 있어도 되고 없어도 됩니다. 빈 행은 자동으로 건너뜁니다."],
      ["5. 이 파일을 명렬표 관리 화면에 올리면 ‘학번,이름’ CSV로 정리해 미리보기로 보여 줍니다."],
      ["6. ‘저장’을 눌러야 명렬표에 반영됩니다."],
    ];
    const gs = XLSX.utils.aoa_to_sheet(guide);
    gs["!cols"] = [{ wch: 72 }];
    XLSX.utils.book_append_sheet(wb, gs, "작성 안내");
    const data = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    saveBlob(new Blob([data], { type: MIME_XLSX }), filename || "서울미술고등학교_명렬표_양식.xlsx");
  };

  /** 정리된 '학번,이름' CSV (엑셀에서 바로 열리도록 BOM 포함). */
  XS.downloadCsv = function (map, filename) {
    const text = XS.toCsv(map);
    saveBlob(new Blob(["\ufeff" + text], { type: CSV_TYPE }), filename || XS.filename("csv"));
    return Object.keys(map || {}).length;
  };
})();
