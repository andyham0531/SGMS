/* ============================================================
   SGMS v2 — utilities
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = (S.util = {});

  const RAW = Symbol("raw");
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  U.esc = function (value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ESC[c]);
  };
  U.raw = (value) => ({ [RAW]: String(value == null ? "" : value) });

  function renderValue(v) {
    if (v == null || v === false || v === true) return "";
    if (Array.isArray(v)) return v.map(renderValue).join("");
    if (typeof v === "object") {
      if (RAW in v) return v[RAW];
      if (v.__isHtml) return String(v);
    }
    return U.esc(v);
  }

  /* 안전한 HTML 템플릿: ${값} 은 자동 이스케이프, 조각은 html`` 로 중첩 */
  U.html = function (strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) {
      out += renderValue(values[i]) + strings[i + 1];
    }
    /* String 객체에 표시를 남겨, 다른 html`` 안에서 다시 이스케이프되지 않게 한다. */
    const safe = new String(out);
    safe.__isHtml = true;
    return safe;
  };

  U.cls = (...parts) => parts.filter(Boolean).join(" ");
  U.uid = (prefix = "id") =>
    prefix + "-" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

  U.won = (n) => Number(n || 0).toLocaleString("ko-KR");
  U.pct = (a, b) => (b ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);
  U.clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  U.sum = (arr, fn = (x) => x) => arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
  U.byId = (id) => document.getElementById(id);
  U.qs = (sel, root = document) => root.querySelector(sel);
  U.qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  U.debounce = (fn, ms = 200) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  /* ── 날짜 ─────────────────────────────────────────────── */
  const DAY = 86400000;
  U.DAY = DAY;
  U.startOfDay = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  U.addDays = (d, n) => {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  };
  /* 오늘 기준 offset일 뒤의 로컬 자정 Date */
  U.day = (offset = 0) => U.addDays(U.startOfDay(new Date()), offset);
  U.ymd = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(
      x.getDate()
    ).padStart(2, "0")}`;
  };
  U.dateLabel = (d, withYear = false) => {
    const x = new Date(d);
    /* 날짜가 비었거나 깨진 값이면 "NaN년 NaN월"을 그리지 않고 — 로 둔다. */
    if (Number.isNaN(x.getTime())) return "—";
    const base = `${x.getMonth() + 1}월 ${x.getDate()}일`;
    return withYear ? `${x.getFullYear()}년 ${base}` : base;
  };
  U.dateFull = (d) => {
    const x = new Date(d);
    if (Number.isNaN(x.getTime())) return "—";
    const dow = "일월화수목금토"[x.getDay()];
    return `${x.getFullYear()}년 ${x.getMonth() + 1}월 ${x.getDate()}일 (${dow})`;
  };
  U.timeLabel = (d) => {
    const x = new Date(d);
    if (Number.isNaN(x.getTime())) return "—";
    const h = x.getHours();
    const m = String(x.getMinutes()).padStart(2, "0");
    return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${m}`;
  };
  U.dday = (target) => {
    const t = U.startOfDay(target).getTime();
    const n = U.startOfDay(new Date()).getTime();
    const diff = Math.round((t - n) / DAY);
    if (diff === 0) return "오늘";
    if (diff > 0) return "D-" + diff;
    return "D+" + Math.abs(diff);
  };
  /* 일정 하나에 붙는 날짜 표기 — 기간 일정이면 진행 중/오늘로, 아니면 D-day */
  U.eventDday = (start, end) => {
    const s = U.startOfDay(start).getTime();
    const e = U.startOfDay(end || start).getTime();
    const n = U.startOfDay(new Date()).getTime();
    if (n < s) return U.dday(start);
    if (n > e) return "지남";
    return n === s ? "오늘" : "진행 중";
  };
  /* 등교 주간의 월요일 — 평일이면 이번 주 월요일, 토·일이면 **다가오는 월요일**.
     주말에도 홈·시간표가 “오늘 수업이 없어요”가 아니라 곧 등교할 주의 시간표를
     보여 주도록, 어느 주를 그릴지는 이 함수 하나로 정한다.
     (토·일은 이번 주 월요일에 7일을 더한다 — 12/13(일)이면 12/7 + 7 = 12/14 월.) */
  U.schoolWeekMonday = (base) => {
    const now = base ? new Date(base) : new Date();
    const monday = U.addDays(U.startOfDay(now), -((now.getDay() + 6) % 7));
    return now.getDay() === 0 || now.getDay() === 6 ? U.addDays(monday, 7) : monday;
  };
  U.weekRange = () => {
    const monday = U.schoolWeekMonday();
    return Array.from({ length: 5 }, (_, i) => U.addDays(monday, i));
  };
  U.relative = (iso) => {
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return "";
    const diff = Date.now() - then;
    if (diff < 0) return U.dateLabel(iso);
    const min = Math.floor(diff / 60000);
    if (min < 1) return "방금";
    if (min < 60) return min + "분 전";
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + "시간 전";
    const day = Math.floor(hr / 24);
    if (day === 1) return "어제";
    if (day < 7) return day + "일 전";
    return U.dateLabel(iso);
  };
  U.monthMatrix = (year, month) => {
    /* 일요일 시작 6주 행렬 */
    const first = new Date(year, month, 1);
    const start = U.addDays(first, -first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = U.addDays(start, i);
      return { date: d, inMonth: d.getMonth() === month };
    });
  };

  /* ── 사람 ─────────────────────────────────────────────── */
  U.initial = (name) => String(name || "?").trim().charAt(0);
  const AVATAR_TINTS = [
    ["#eef0fa", "#3b4485"],
    ["#f3eff8", "#6b4c8a"],
    ["#f9eef2", "#96405a"],
    ["#e9f4f4", "#2f6b70"],
    ["#faf0e9", "#9a5a36"],
    ["#eef5ec", "#4b6a48"],
    ["#f8edec", "#8a3f3b"],
    ["#eef0f2", "#4d5560"],
  ];
  U.avatarTint = (key) => {
    let h = 0;
    const s = String(key || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return AVATAR_TINTS[h % AVATAR_TINTS.length];
  };
  U.avatarStyle = (key) => {
    const [bg, fg] = U.avatarTint(key);
    return `background:${bg};color:${fg}`;
  };

  /* ── 학번 ─────────────────────────────────────────────
     학번 5자리는 `학년(1자리) + 반(2자리) + 번호(2자리)` 한 가지 규칙이다.
       20328 → 2학년 3반 28번 / 30105 → 3학년 1반 5번
     학년·반·번호를 따로 묻거나 따로 저장하지 않고, 앱의 모든 화면이 이 함수로만 읽는다.
     (홈 인사 · 시간표 기본 학급 · 내 벌점 · 가입 승인 · 명렬표가 같은 값을 쓴다.) */
  U.STUDENT_ID_RULES = { grades: [1, 2, 3], classes: [1, 2, 3, 4, 5], maxNumber: 99 };
  U.parseStudentId = function (value) {
    const s = String(value == null ? "" : value).replace(/\D/g, "");
    if (!/^\d{5}$/.test(s)) return null;
    const R = U.STUDENT_ID_RULES;
    const grade = Number(s.charAt(0));
    const cls = Number(s.slice(1, 3));
    const number = Number(s.slice(3, 5));
    if (!R.grades.includes(grade) || !R.classes.includes(cls)) return null;
    if (!(number >= 1 && number <= R.maxNumber)) return null;
    return {
      studentId: s,
      grade,
      cls,
      number,
      label: `${grade}학년 ${cls}반`,
      full: `${grade}학년 ${cls}반 ${number}번`,
    };
  };
  /* 학년·반만 필요할 때 — 학번이 아니면 "" */
  U.studentClassLabel = (value) => {
    const p = U.parseStudentId(value);
    return p ? p.label : "";
  };
  U.isStudentId = (value) => !!U.parseStudentId(value);

  /* ── 명렬표 파서 (기존 students-service.js 로직 이식) ───── */
  U.parseRoster = function (text) {
    const raw = String(text || "").trim();
    if (!raw) throw new Error("내용이 비어 있습니다.");
    if (raw.startsWith("{") || raw.startsWith("[")) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new Error("JSON 형식이 올바르지 않습니다.");
      }
      let source = parsed;
      if (!Array.isArray(parsed) && parsed && typeof parsed === "object") {
        source = parsed.map || parsed.students || parsed;
      }
      const map = {};
      if (Array.isArray(source)) {
        source.forEach((item) => {
          if (!item || typeof item !== "object") return;
          const id = String(item.studentId ?? item.id ?? item["학번"] ?? "").trim();
          const name = String(item.studentName ?? item.name ?? item["이름"] ?? "").trim();
          if (id && name) map[id] = name;
        });
      } else if (source && typeof source === "object") {
        Object.entries(source).forEach(([id, name]) => {
          const key = String(id).trim();
          const value = String(name ?? "").trim();
          if (key && value) map[key] = value;
        });
      }
      return validate(map);
    }
    const map = {};
    raw.split(/\r?\n/).forEach((line) => {
      const m = line.trim().match(/^(\d{4,6})[\s,\t]+(.+)$/);
      if (!m) return;
      const name = m[2].trim();
      if (name) map[m[1]] = name;
    });
    return validate(map);
  };

  function validate(map) {
    const cleaned = {};
    Object.entries(map).forEach(([id, name]) => {
      const key = String(id).trim();
      const value = String(name).trim();
      /* 학번 5자리(학년·반·번호)만 받는다 — 화면의 학년·반을 이 값에서 읽기 때문이다. */
      if (!U.isStudentId(key)) return;
      if (!value || value.length > 20) return;
      cleaned[key] = value;
    });
    const count = Object.keys(cleaned).length;
    if (!count) throw new Error("유효한 학번·이름 쌍이 없습니다. 학번은 5자리(예: 20328 → 2학년 3반 28번)로 적어 주세요.");
    return cleaned;
  }

  /* ── 익명 커뮤니티 금칙어 ─────────────────────────────── */
  U.PROFANITY = ["씨발", "시발", "씨바", "병신", "좆", "존나", "꺼져", "죽어버", "개새끼", "미친놈", "fuck", "shit", "bitch"];
  /* 금칙어 치환 — 낱말 하나를 가릴 때 그 낱말만 가린다.
     · 기본 욕설 목록은 낱말 안에서 나와도 가린다(2자 이상만).
     · 관리자가 추가한 금칙어는 **그 낱말이 홀로 쓰였을 때만** 가린다.
       (예: 관리자가 넣은 짧은 낱말이 일반 제목·문장 전체를 ****로 만들던 문제) */
  U.maskWords = function (text, words, { exactOnly = false } = {}) {
    let hit = false;
    let out = String(text || "");
    (words || []).forEach((word) => {
      const w = String(word || "").trim();
      if (w.length < 2) return;
      const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = exactOnly
        ? new RegExp(`(^|[^가-힣a-zA-Z0-9])(${esc})(?=[^가-힣a-zA-Z0-9]|$)`, "gi")
        : new RegExp(esc, "gi");
      out = out.replace(re, (...args) => {
        hit = true;
        const m = args[0];
        const mask = (t) => t[0] + "*".repeat(Math.max(1, t.length - 1));
        if (exactOnly) {
          const [, pre, core] = args;
          return pre + mask(core);
        }
        return mask(m);
      });
    });
    return { text: out, hit };
  };
  U.cleanText = function (text) {
    return U.maskWords(text, U.PROFANITY);
  };

  /* ── 이미지 압축 (업로드 전 클라이언트에서 축소) ───────── */
  U.compressImage = function (file, { max = 1000, quality = 0.72 } = {}) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) {
        reject(new Error("이미지 파일만 올릴 수 있어요."));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error("10MB 이하 사진만 올릴 수 있어요."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("사진을 읽지 못했어요."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("이미지를 열지 못했어요."));
        img.onload = () => {
          const ratio = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.round(img.width * ratio);
          const h = Math.round(img.height * ratio);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          let dataUrl;
          try {
            dataUrl = canvas.toDataURL("image/jpeg", quality);
          } catch (e) {
            reject(new Error("이미지를 변환하지 못했어요."));
            return;
          }
          let bytes = Math.round((dataUrl.length - "data:image/jpeg;base64,".length) * 0.75);
          let finalUrl = dataUrl;
          let finalType = "image/jpeg";
          /* 이미 작은 PNG(화면 캡처)는 다시 압축하면 오히려 커질 수 있어 원본을 유지한다. */
          if (bytes >= file.size * 0.95 && file.type === "image/png") {
            finalUrl = String(reader.result);
            finalType = file.type;
            bytes = file.size;
          }
          resolve({ dataUrl: finalUrl, bytes, width: w, height: h, originalBytes: file.size, name: file.name, type: finalType });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  };
  /* 이미 dataUrl(촬영/첨부 사진)을 Firestore 1MB 문서 안에 넣기 위해
     350KB 이하로 다시 줄인다. 품질을 낮춰가며 목표 용량에 맞춘다. */
  U.shrinkDataUrl = function (dataUrl, { max = 900, targetBytes = 340 * 1024 } = {}) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onerror = () => reject(new Error("사진을 열지 못했어요."));
      img.onload = () => {
        let scale = Math.min(1, max / Math.max(img.width, img.height));
        let quality = 0.66;
        let out = dataUrl;
        let bytes = Math.round((String(out).length - 23) * 0.75);
        for (let i = 0; i < 7 && bytes > targetBytes; i += 1) {
          const w = Math.max(240, Math.round(img.width * scale));
          const h = Math.max(240, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          out = canvas.toDataURL("image/jpeg", quality);
          bytes = Math.round((String(out).length - 23) * 0.75);
          scale *= 0.82;
          quality = Math.max(0.34, quality - 0.07);
        }
        const size = Math.round((String(out).length - 23) * 0.75);
        resolve({ dataUrl: out, bytes: size, width: img.width, height: img.height });
      };
      img.src = dataUrl;
    });
  };

  U.bytesLabel = (n) => (n > 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB");

  /* ── 메시지 첨부 — 사진 압축 · 파일 읽기 ─────────────────
     Firebase Storage(유료) 없이 Firestore 문서(1MB) 안에 넣어야 하므로
     사진은 긴 변 1280px·JPEG로 줄이고, 일반 파일은 원본 600KB까지만 받는다.
     용량은 모두 “문서에 실제로 들어가는 문자열 길이(=base64 글자 수)” 로 잰다. */
  U.encodedLen = (dataUrl) => String(dataUrl || "").length;
  U.dataUrlBytes = (dataUrl) => {
    const s = String(dataUrl || "");
    const i = s.indexOf(",");
    return i < 0 ? 0 : Math.round((s.length - i - 1) * 0.75);
  };
  U.CHAT_IMG_MAX_EDGE = 1280;
  U.CHAT_IMG_MAX_ENCODED = 270 * 1024;   /* 사진 1장이 문서에서 차지하는 글자 수 상한(~264KB) */
  U.CHAT_FILE_MAX_BYTES = 600 * 1024;    /* 일반 파일 원본 크기 상한 */
  U.CHAT_TOTAL_MAX_ENCODED = 900 * 1024; /* 한 메시지 첨부 합계(문서 1MB 안쪽) */
  U.CHAT_ATTACH_MAX_COUNT = 6;

  /* 사진 1장 → 첨부용 dataUrl. 품질을 낮추고 크기를 줄여가며 목표 용량에 맞춘다. */
  U.compressChatImage = function (file, { maxEdge = U.CHAT_IMG_MAX_EDGE, target = U.CHAT_IMG_MAX_ENCODED } = {}) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type || "")) {
        reject(new Error("사진 파일이 아니에요"));
        return;
      }
      if (file.size > 30 * 1024 * 1024) {
        reject(new Error("사진이 너무 커요 (30MB 이하만 올릴 수 있어요)"));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("사진을 읽지 못했어요"));
      reader.onload = () => {
        const src = String(reader.result || "");
        const img = new Image();
        img.onerror = () => reject(new Error("이 사진 형식은 열 수 없어요. 아이폰 사진은 「사진 보관함」에서 고르면 JPEG로 바뀌어요"));
        img.onload = () => {
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          if (!iw || !ih) {
            reject(new Error("사진 크기를 확인하지 못했어요"));
            return;
          }
          /* GIF(움직이는 그림)와 작은 PNG(스크린샷)는 원본이 더 작으면 그대로 쓴다. */
          const keepOriginal = () => (file.type === "image/gif" || file.type === "image/png") && U.encodedLen(src) <= target;
          let scale = Math.min(1, maxEdge / Math.max(iw, ih));
          let quality = 0.82;
          let out = "";
          let w = iw;
          let h = ih;
          for (let i = 0; i < 10; i += 1) {
            w = Math.max(1, Math.round(iw * scale));
            h = Math.max(1, Math.round(ih * scale));
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            /* 투명 PNG를 JPEG로 바꾸면 검게 나오므로 흰 바탕을 깐다. */
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            out = canvas.toDataURL("image/jpeg", quality);
            if (U.encodedLen(out) <= target) break;
            if (quality > 0.52) quality -= 0.1;
            else scale *= 0.82;
          }
          /* 원본(PNG·GIF)을 그대로 쓰는 경우에는 형식·확장자도 원본에 맞춘다. */
          let type = "image/jpeg";
          if (keepOriginal() && U.encodedLen(src) < U.encodedLen(out)) {
            out = src;
            w = iw;
            h = ih;
            type = file.type === "image/gif" ? "image/gif" : "image/png";
          }
          resolve({
            dataUrl: out,
            encoded: U.encodedLen(out),
            width: w,
            height: h,
            type,
            ext: type === "image/png" ? "png" : type === "image/gif" ? "gif" : "jpg",
            originalBytes: file.size,
          });
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });
  };

  /* 일반 파일 1개 → dataUrl (Base64). */
  U.readFileAsDataUrl = function (file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("파일을 읽지 못했어요"));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(file);
    });
  };

  /* ── 상태 표기 ────────────────────────────────────────── */
  U.STATUS = {
    pending: ["승인 대기", "badge-warn"],
    approved: ["승인됨", "badge-ok"],
    rejected: ["거부됨", "badge-danger"],
    draft: ["임시 저장", "badge-neutral"],
    submitted: ["검토 요청", "badge-info"],
    revision: ["수정 요청", "badge-warn"],
    review: ["검토중", "badge-warn"],
    approvedDoc: ["승인 완료", "badge-ok"],
    new: ["미답변", "badge-warn"],
    done: ["답변 완료", "badge-ok"],
    planned: ["예정", "badge-info"],
    working: ["제작중", "badge-warn"],
    published: ["게시 완료", "badge-ok"],
    open: ["진행중", "badge-info"],
    closed: ["마감", "badge-neutral"],
    rent: ["대여중", "badge-warn"],
    overdue: ["연체", "badge-danger"],
    free: ["대여 가능", "badge-ok"],
  };
  U.badge = (key, label) => {
    const [text, cls] = U.STATUS[key] || [label || key, "badge-neutral"];
    return `<span class="badge ${cls}">${U.esc(label || text)}</span>`;
  };
  U.ddayClass = (days) => (days <= 2 ? "soon" : days <= 5 ? "mid" : "");
})();
