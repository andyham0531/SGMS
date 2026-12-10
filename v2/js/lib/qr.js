/* ============================================================
   SGMS v2 — 작은 QR 생성기 (외부 CDN 없이 동작)

   · 용도: 학생회실 앞 「우산 대여」 안내판의 QR.
   · 방식: QR 버전 1~6 · 바이트(UTF-8) 모드 · 오류 정정 L/M/Q/H.
     안내판 URL(약 50자)은 버전 4-M 이면 충분히 들어간다.
   · 외부 라이브러리를 부르지 않는다 — 오프라인·보안 환경에서도 깨지지 않게.
   · 만든 뒤에는 화면에 SVG로 그린다(S.postQr.svg).
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  /* ── GF(256) ───────────────────────────────────────────── */
  const EXP = new Array(512);
  const LOG = new Array(256);
  (function init() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;   /* x^8 + x^4 + x^3 + x^2 + 1 */
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gmul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  /* ── RS 블록 표 (버전 1~6, L·M·Q·H) ───────────────────────
     각 항목: [블록 수, 블록 전체 코드워드, 블록 데이터 코드워드] ×1~2 */
  const RS_BLOCKS = {
    1: { L: [[1, 26, 19]], M: [[1, 26, 16]], Q: [[1, 26, 13]], H: [[1, 26, 9]] },
    2: { L: [[1, 44, 34]], M: [[1, 44, 28]], Q: [[1, 44, 22]], H: [[1, 44, 16]] },
    3: { L: [[1, 70, 55]], M: [[1, 70, 44]], Q: [[2, 35, 17]], H: [[2, 35, 13]] },
    4: { L: [[1, 100, 80]], M: [[2, 50, 32]], Q: [[2, 50, 24]], H: [[4, 25, 9]] },
    5: { L: [[1, 134, 108]], M: [[2, 67, 43]], Q: [[2, 33, 15], [2, 34, 16]], H: [[2, 33, 11], [2, 34, 12]] },
    6: { L: [[2, 86, 68]], M: [[4, 43, 27]], Q: [[4, 43, 19]], H: [[4, 43, 15]] },
  };
  const EC_BITS = { L: 1, M: 0, Q: 3, H: 2 };
  const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] };

  function utf8Bytes(text) {
    const out = [];
    const enc = new TextEncoder();
    const bytes = enc.encode(String(text || ""));
    for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
    return out;
  }

  function dataCapacity(version, level) {
    return RS_BLOCKS[version][level].reduce((sum, b) => sum + b[0] * b[2], 0);
  }

  function pickVersion(len, level) {
    for (let v = 1; v <= 6; v++) {
      /* 모드 4비트 + 문자 수 8비트 + 데이터 */
      if (dataCapacity(v, level) * 8 >= 4 + 8 + len * 8) return v;
    }
    return 6;
  }

  /* ── 데이터 코드워드 만들기 ─────────────────────────────── */
  function makeCodewords(version, level, bytes) {
    const spec = RS_BLOCKS[version][level];
    const totalData = dataCapacity(version, level);
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(4, 4);                    /* 바이트 모드 */
    push(bytes.length, 8);         /* 버전 1~9는 8비트 */
    bytes.forEach((b) => push(b, 8));
    /* 종료자(최대 4비트) + 남는 자리 0으로 */
    const cap = totalData * 8;
    push(0, Math.min(4, cap - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }
    /* 패드 코드워드 0xEC · 0x11 번갈아 */
    let pad = 0;
    while (data.length < totalData) {
      data.push(pad % 2 === 0 ? 0xec : 0x11);
      pad++;
    }

    /* 블록 나누기 */
    const blocks = [];
    let offset = 0;
    spec.forEach(([count, total, datacw]) => {
      for (let i = 0; i < count; i++) {
        const d = data.slice(offset, offset + datacw);
        offset += datacw;
        blocks.push({ data: d, ecCount: total - datacw });
      }
    });
    /* 오류 정정 코드워드 */
    blocks.forEach((b) => { b.ec = rsEncode(b.data, b.ecCount); });

    /* 인터리브 */
    const out = [];
    const maxData = Math.max(...blocks.map((b) => b.data.length));
    for (let i = 0; i < maxData; i++) {
      blocks.forEach((b) => { if (i < b.data.length) out.push(b.data[i]); });
    }
    const maxEc = Math.max(...blocks.map((b) => b.ec.length));
    for (let i = 0; i < maxEc; i++) {
      blocks.forEach((b) => { if (i < b.ec.length) out.push(b.ec[i]); });
    }
    return out;
  }

  /* ── RS 오류 정정 ───────────────────────────────────────── */
  function rsEncode(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const res = new Array(data.length + ecCount).fill(0);
    data.forEach((v, i) => { res[i] = v; });
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef === 0) continue;
      for (let j = 0; j < gen.length; j++) res[i + j] ^= gmul(gen[j], coef);
    }
    return res.slice(data.length);
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gmul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  /* ── 매트릭스 ───────────────────────────────────────────── */
  function makeMatrix(version, level, codewords, mask) {
    const size = version * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(null));
    const set = (r, c, v) => { if (r >= 0 && r < size && c >= 0 && c < size) m[r][c] = v; };

    /* 위치 검출 패턴 3개 */
    [[0, 0], [0, size - 7], [size - 7, 0]].forEach(([r0, c0]) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r;
          const cc = c0 + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
            (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4);
          set(rr, cc, !!on);
        }
      }
    });

    /* 타이밍 패턴 */
    for (let i = 8; i < size - 8; i++) {
      if (m[6][i] === null) set(6, i, i % 2 === 0);
      if (m[i][6] === null) set(i, 6, i % 2 === 0);
    }

    /* 정렬 패턴 */
    const pos = ALIGN[version] || [];
    pos.forEach((r0) => {
      pos.forEach((c0) => {
        if (m[r0][c0] !== null) return;
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            const on = Math.max(Math.abs(r), Math.abs(c)) !== 1;
            set(r0 + r, c0 + c, on);
          }
        }
      });
    });

    /* 포맷 정보 자리 미리 잡기 + 다크 모듈.
       (8,6)·(6,8) 은 포맷이 아니라 타이밍 패턴이라 건드리지 않는다 —
       여기를 format 으로 덮으면 타이밍이 끊겨 스캐너가 격자를 못 잡는다. */
    function reserveFormat() {
      [0, 1, 2, 3, 4, 5, 7, 8].forEach((c) => { if (m[8][c] === null) m[8][c] = false; });
      [0, 1, 2, 3, 4, 5, 7, 8].forEach((r) => { if (m[r][8] === null) m[r][8] = false; });
      for (let i = 0; i < 8; i++) {
        if (m[8][size - 1 - i] === null) m[8][size - 1 - i] = false;
        if (m[size - 1 - i][8] === null) m[size - 1 - i][8] = false;
      }
      if (m[size - 8][8] === null) m[size - 8][8] = false;
    }
    reserveFormat();

    /* 데이터 배치 (오른쪽 아래에서 위로 지그재그) */
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    const bitAt = (i) => (i < totalBits ? (codewords[i >> 3] >>> (7 - (i & 7))) & 1 : 0);
    let upward = true;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;   /* 타이밍 열은 건너뛴다 */
      for (let vert = 0; vert < size; vert++) {
        const row = upward ? size - 1 - vert : vert;
        for (let k = 0; k < 2; k++) {
          const col = right - k;
          if (m[row][col] !== null) continue;
          let v = bitAt(bitIndex) === 1;
          if (maskFn(mask, row, col)) v = !v;
          m[row][col] = v;
          bitIndex++;
        }
      }
      upward = !upward;
    }

    /* 포맷 정보 — QR 규격의 자리 그대로.
       ① 왼쪽 위 검출 패턴 옆: 비트 0~5는 (0~5, 8), 6~7은 (7~8, 8), 8~14는 (size-7~size-1, 8)
       ② 왼쪽 위 반대편: 비트 0~7은 (8, size-1~size-8), 8은 (8, 7), 9~14는 (8, 5~0)
       (행·열을 바꿔 놓으면 스캐너가 포맷을 못 읽어 아예 인식하지 않는다) */
    const data = (EC_BITS[level] << 3) | mask;
    let rem = data << 10;
    const digit = (v) => { let n = 0; while (v !== 0) { n++; v >>>= 1; } return n; };
    while (digit(rem) - digit(0x537) >= 0) rem ^= 0x537 << (digit(rem) - digit(0x537));
    const bits = ((data << 10) | rem) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = ((bits >>> i) & 1) === 1;
      if (i < 6) m[i][8] = on;
      else if (i < 8) m[i + 1][8] = on;
      else m[size - 15 + i][8] = on;
    }
    for (let i = 0; i < 15; i++) {
      const on = ((bits >>> i) & 1) === 1;
      if (i < 8) m[8][size - 1 - i] = on;
      else if (i === 8) m[8][7] = on;
      else m[8][15 - i - 1] = on;
    }
    m[size - 8][8] = true;   /* 다크 모듈 */

    return m;
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  /* 마스크 점수 — 규칙 4개(연속·블록·꼴·균형)로 가장 덜 규칙적인 마스크를 고른다. */
  function penalty(m) {
    const size = m.length;
    let score = 0;
    const run = (get) => {
      for (let i = 0; i < size; i++) {
        let last = null;
        let len = 0;
        for (let j = 0; j < size; j++) {
          const v = get(i, j);
          if (v === last) { len++; } else { last = v; len = 1; }
          if (len === 5) score += 3;
          else if (len > 5) score += 1;
        }
      }
    };
    run((i, j) => m[i][j]);
    run((i, j) => m[j][i]);
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }
    const finder = [1, 0, 1, 1, 1, 0, 1];
    const scan = (cells) => {
      for (let i = 0; i + 6 < cells.length; i++) {
        let hit = true;
        for (let k = 0; k < 7; k++) if ((cells[i + k] ? 1 : 0) !== finder[k]) { hit = false; break; }
        if (hit) score += 40;
      }
    };
    for (let i = 0; i < size; i++) {
      scan(Array.from({ length: size }, (_, j) => m[i][j]));
      scan(Array.from({ length: size }, (_, j) => m[j][i]));
    }
    let dark = 0;
    m.forEach((row) => row.forEach((v) => { if (v) dark++; }));
    const ratio = Math.abs((dark * 100) / (size * size) - 50);
    score += Math.floor(ratio / 5) * 10;
    return score;
  }

  /* ── 공개 API ───────────────────────────────────────────── */
  S.qr = {
    /* text → { size, modules: boolean[][], version, level } */
    create(text, level = "M") {
      const lv = RS_BLOCKS[1][level] ? level : "M";
      const bytes = utf8Bytes(text);
      let version = pickVersion(bytes.length, lv);
      if (dataCapacity(version, lv) * 8 < 4 + 8 + bytes.length * 8) {
        throw new Error("QR로 만들기에는 내용이 너무 길어요");
      }
      const codewords = makeCodewords(version, lv, bytes);
      let best = null;
      for (let mask = 0; mask < 8; mask++) {
        const m = makeMatrix(version, lv, codewords, mask);
        const p = penalty(m);
        if (!best || p < best.p) best = { m, p, mask };
      }
      return { size: best.m.length, modules: best.m, version, level: lv, mask: best.mask };
    },
    /* 화면·인쇄용 SVG — 여백(조용한 영역) 4칸 포함 */
    svg(text, { level = "M", scale = 6, margin = 4, title = "QR 코드", dark = "#111418", light = "#ffffff" } = {}) {
      const q = S.qr.create(text, level);
      const dim = (q.size + margin * 2) * scale;
      let path = "";
      for (let r = 0; r < q.size; r++) {
        for (let c = 0; c < q.size; c++) {
          if (!q.modules[r][c]) continue;
          path += `M${(c + margin) * scale} ${(r + margin) * scale}h${scale}v${scale}h-${scale}z`;
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="${title}" shape-rendering="crispEdges">` +
        `<rect width="${dim}" height="${dim}" fill="${light}"/>` +
        `<path d="${path}" fill="${dark}"/></svg>`;
    },
  };
})();
