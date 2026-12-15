/* ============================================================
   SGMS v2 — 기획부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  const STEPS = [
    { id: "draft", label: "작성" },
    { id: "submitted", label: "제출" },
    { id: "review", label: "검토" },
    { id: "approved", label: "승인" },
  ];

  function statusBadge(p) {
    const key = p.status === "approved" ? "approvedDoc" : p.status;
    return UI.badge(key);
  }

  function stepIndex(p) {
    if (p.status === "draft") return 0;
    if (p.status === "submitted") return 1;
    if (p.status === "revision") return 2;
    return 3;
  }

  /* ── 공식 “프로젝트 기획안” 한 장 ─────────────────────
     화면 미리보기 · 인쇄 / PDF · 워드(.docx) 내려받기가 모두 이 값 하나를 쓴다. */
  const kd = (ymd) => {
    if (!ymd) return "";
    const [y, m, d] = String(ymd).slice(0, 10).split("-");
    return `${y}년 ${m}월 ${d}일`;
  };

  function docFields(p) {
    const dept = store.dept(p.deptId) || store.dept("planning");
    /* 문서에 찍히는 부서명은 그 기획안을 실제로 올린 부서 — 푸터도 같은 이름을 쓴다. */
    const deptName = dept?.name || "기획부";
    /* 작성자 — 올린 계정의 이름·부서·직책(예전 문서는 ownerId로 되짚는다). 학번은 쓰지 않는다. */
    const writer = store.authorText(p);
    const start = p.eventDate;
    const end = p.endDate || p.eventDate;
    const content = p.sections.content || [p.sections.overview, p.sections.program].filter(Boolean).join("\n\n");
    return {
      deptName,
      writer,
      teacher: p.teacher || "",
      title: p.title || "",
      period: start ? `${kd(start)}부터 ~ ${kd(end)}까지` : "",
      place: p.place || "",
      purpose: p.sections.purpose || "",
      content,
      effect: p.sections.effect || "",
      requests: p.sections.requests || "",
      written: kd(p.writtenAt ? U.ymd(p.writtenAt) : U.ymd(new Date())),
      foot: `서울미술고등학교 ${deptName}`,
    };
  }
  S.proposalDocFields = docFields;

  /* 글자 수에 맞춰 칸 안에 들어가도록 폰트 크기(px)를 자동 조절한다. */
  function fitPreviewPx(text, charsPerLine, maxLines, basePx = 12, minPx = 9) {
    const lines = String(text || "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
    if (lines <= maxLines) return basePx;
    const scaled = Math.floor((basePx * maxLines / lines) * 10) / 10;
    return Math.max(minPx, Math.min(basePx, scaled));
  }

  /* 화면용 문서 — 선생님께 제출하는 한글 기획안 양식과 1:1 동일(흰 바탕 · 검은 선 · 굴림 · 독립 셀) */
  function docMarkup(f) {
    const pSz = fitPreviewPx(f.purpose, 34, 2, 12, 9.5);
    const cSz = fitPreviewPx(f.content, 36, 17, 12, 8.5);
    const eSz = fitPreviewPx(f.effect, 34, 2, 12, 9.5);
    const rSz = fitPreviewPx(f.requests, 34, 2, 12, 9.5);
    return h`
      <div class="pform" id="proposalDoc">
        <div class="pform-top">
          <h1 class="pform-title">프로젝트 기획안</h1>
          <table class="pform-meta">
            <tr><th>담당부서</th><td>${f.deptName}</td></tr>
            <tr><th>작성자</th><td>${f.writer}</td></tr>
            <tr><th>담당교사</th><td data-pf-out="teacher">${f.teacher}</td></tr>
          </table>
        </div>
        <table class="pform-table">
          <tbody>
            <tr><th>행사명</th><td data-pf-out="title">${f.title}</td></tr>
            <tr><th>일시</th><td data-pf-out="period" class="pform-period">${f.period}</td></tr>
            <tr><th>장소</th><td data-pf-out="place">${f.place}</td></tr>
            <tr><th>시행목적</th><td data-pf-out="purpose" style="font-size:${pSz}px">${f.purpose}</td></tr>
            <tr class="pform-big"><th>일정<br>및<br>내용</th><td data-pf-out="content" style="font-size:${cSz}px">${f.content}</td></tr>
            <tr><th>기대효과</th><td data-pf-out="effect" style="font-size:${eSz}px">${f.effect}</td></tr>
            <tr><th>제안 및<br>요구사항</th><td data-pf-out="requests" style="font-size:${rSz}px">${f.requests}</td></tr>
            <tr><th>작성일자</th><td data-pf-out="written">${f.written}</td></tr>
          </tbody>
        </table>
        <div class="pform-foot">${f.foot}</div>
      </div>`;
  }
  S.proposalDocMarkup = docMarkup;

  /* ── 워드(.docx) 파일 만들기 ─────────────────────────────
     예전에는 HTML 한 덩어리를 application/msword · .doc 으로 저장했다. 그 파일은
     카카오톡 모바일 뷰어와 아이패드·아이폰 파일 앱이 열지 못했다(2026-12-15 제보).
     바깥 라이브러리 없이 OOXML(Word 2007+) 문서를 zip(무압축 store)으로 직접 만든다.
     [Content_Types].xml · _rels/.rels · word/document.xml(+styles.xml) 만 있으면
     워드 · 한글 · 카카오톡 · iOS 파일 앱 · 구글 문서가 모두 연다. */

  const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
  const NS_W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const xmlEsc = (v) => String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  /* 한 칸의 글 — 줄바꿈은 <w:br/> 로 남겨 엔터가 사라지지 않게 한다. */
  const wRuns = (text, { bold = false, size = 20, font = "굴림체" } = {}) => {
    const rpr = `<w:rPr><w:rFonts w:ascii="${font}" w:eastAsia="${font}" w:hAnsi="${font}" w:cs="${font}"/>`
      + (bold ? "<w:b/>" : "")
      + `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`;
    return String(text == null ? "" : text).replace(/\r\n/g, "\n").split("\n")
      .map((line, i) => `<w:r>${rpr}${i ? "<w:br/>" : ""}<w:t xml:space="preserve">${xmlEsc(line)}</w:t></w:r>`)
      .join("");
  };
  const wPara = (runs, { jc = "", before = 0, after = 0, line = 260 } = {}) => {
    const ppr = (jc ? `<w:jc w:val="${jc}"/>` : "")
      + `<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="auto"/>`;
    return `<w:p><w:pPr>${ppr}</w:pPr>${runs}</w:p>`;
  };
  const wCell = (text, { w = 2000, fill = "", bold = false, size = 20, jc = "", valign = "center", line = 260 } = {}) =>
    "<w:tc><w:tcPr>"
    + `<w:tcW w:w="${w}" w:type="dxa"/>`
    + (fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : "")
    + `<w:vAlign w:val="${valign}"/></w:tcPr>`
    + wPara(wRuns(text, { bold, size }), { jc, line })
    + "</w:tc>";
  const wRow = (cells, { minH = 0 } = {}) =>
    "<w:tr>" + (minH ? `<w:trPr><w:trHeight w:val="${minH}" w:hRule="atLeast"/></w:trPr>` : "") + cells.join("") + "</w:tr>";
  const wTable = (rows, { w, widths, jc = "", outerSz = 12, innerSz = 4, borderless = false } = {}) =>
    "<w:tbl><w:tblPr>"
    + `<w:tblW w:w="${w}" w:type="dxa"/>`
    + (jc ? `<w:jc w:val="${jc}"/>` : "")
    + "<w:tblBorders>"
    + (borderless
      ? ["top", "left", "bottom", "right", "insideH", "insideV"].map((s2) => `<w:${s2} w:val="none"/>`).join("")
      : ["top", "left", "bottom", "right"].map((s2) => `<w:${s2} w:val="single" w:sz="${outerSz}" w:space="0" w:color="000000"/>`).join("")
        + ["insideH", "insideV"].map((s2) => `<w:${s2} w:val="single" w:sz="${innerSz}" w:space="0" w:color="000000"/>`).join(""))
    + "</w:tblBorders>"
    + '<w:tblLayout w:type="fixed"/></w:tblPr>'
    + `<w:tblGrid>${widths.map((x) => `<w:gridCol w:w="${x}"/>`).join("")}</w:tblGrid>`
    + rows.join("")
    + "</w:tbl>";

  /* zip(무압축 store) — 기획안 한 장은 20~40KB라 압축 없이도 충분하고 구현이 짧다. */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  const utf8 = (str) => new TextEncoder().encode(str);
  const b16 = (n) => new Uint8Array([n & 0xFF, (n >>> 8) & 0xFF]);
  const b32 = (n) => new Uint8Array([n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF]);
  function joinBytes(list) {
    const total = list.reduce((n, b) => n + b.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    list.forEach((b) => { out.set(b, at); at += b.length; });
    return out;
  }
  function zipStore(files) {
    const chunks = [];
    const dir = [];
    let offset = 0;
    files.forEach((f) => {
      const name = utf8(f.name);
      const data = f.data;
      const crc = crc32(data);
      const local = joinBytes([b32(0x04034b50), b16(20), b16(0x0800), b16(0), b16(0), b16(0),
        b32(crc), b32(data.length), b32(data.length), b16(name.length), b16(0), name]);
      dir.push(joinBytes([b32(0x02014b50), b16(20), b16(20), b16(0x0800), b16(0), b16(0), b16(0),
        b32(crc), b32(data.length), b32(data.length), b16(name.length), b16(0), b16(0),
        b16(0), b16(0), b32(0), b32(offset), name]));
      chunks.push(local, data);
      offset += local.length + data.length;
    });
    const central = joinBytes(dir);
    chunks.push(central, joinBytes([b32(0x06054b50), b16(0), b16(0), b16(files.length), b16(files.length),
      b32(central.length), b32(offset), b16(0)]));
    return joinBytes(chunks);
  }

  S.zipStore = zipStore;
  S.utf8 = utf8;
  S.xmlEsc = xmlEsc;

  const CONTENT_TYPES = XML_HEAD
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    + "</Types>";
  const ROOT_RELS = XML_HEAD
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + "</Relationships>";
  const DOC_RELS = XML_HEAD
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + "</Relationships>";
  const STYLES = XML_HEAD
    + `<w:styles ${NS_W}>`
    + "<w:docDefaults><w:rPrDefault><w:rPr>"
    + '<w:rFonts w:ascii="굴림체" w:eastAsia="굴림체" w:hAnsi="굴림체" w:cs="굴림체"/>'
    + '<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault>'
    + '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="260" w:lineRule="auto"/></w:pPr></w:pPrDefault>'
    + "</w:docDefaults>"
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + "</w:styles>";

  /* 칸 높이를 넘지 않도록 긴 글은 half-pt 단위로 자동 축소한다. */
  function fitHalfPt(text, charsPerLine, maxLines, baseHalfPt = 20, minHalfPt = 14) {
    const lines = String(text || "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
    if (lines <= maxLines) return baseHalfPt;
    const scaled = Math.floor((baseHalfPt * maxLines) / lines);
    return Math.max(minHalfPt, Math.min(baseHalfPt, scaled));
  }

  /* A4 한 장 · 여백 18mm — 한글 기획안 양식과 1:1 동일(흰 바탕 · 검은 선 · 굴림체 · 독립 셀) */
  function docxDocument(f) {
    const LABEL_W = 1450;
    const VALUE_W = 8450;
    const th = (label) => wCell(label, { w: LABEL_W, jc: "center", size: 20 });
    const td = (value, opts = {}) => wCell(value, Object.assign({ w: VALUE_W, size: 20 }, opts));
    const meta = wTable([
      wRow([wCell("담당부서", { w: 1150, jc: "center", size: 18 }), wCell(f.deptName, { w: 1950, size: 18 })], { minH: 340 }),
      wRow([wCell("작성자", { w: 1150, jc: "center", size: 18 }), wCell(f.writer, { w: 1950, size: 18 })], { minH: 340 }),
      wRow([wCell("담당교사", { w: 1150, jc: "center", size: 18 }), wCell(f.teacher, { w: 1950, size: 18 })], { minH: 340 }),
    ], { w: 3100, widths: [1150, 1950], jc: "right", outerSz: 8, innerSz: 4 });
    const header = `<w:tbl><w:tblPr><w:tblW w:w="9900" w:type="dxa"/><w:tblBorders>`
      + ["top", "left", "bottom", "right", "insideH", "insideV"].map((s2) => `<w:${s2} w:val="none"/>`).join("")
      + `</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="6600"/><w:gridCol w:w="3300"/></w:tblGrid>`
      + `<w:tr><w:tc><w:tcPr><w:tcW w:w="6600" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>`
      + wPara(wRuns("프로젝트 기획안", { size: 44 }), { jc: "left", after: 60 })
      + `</w:tc><w:tc><w:tcPr><w:tcW w:w="3300" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>${meta}<w:p/></w:tc></w:tr></w:tbl>`;
    const pSz = fitHalfPt(f.purpose, 34, 2, 20, 15);
    const cSz = fitHalfPt(f.content, 38, 18, 20, 14);
    const eSz = fitHalfPt(f.effect, 34, 2, 20, 15);
    const rSz = fitHalfPt(f.requests, 34, 2, 20, 15);
    const main = wTable([
      wRow([th("행사명"), td(f.title, { size: fitHalfPt(f.title, 34, 1, 20, 16) })], { minH: 540 }),
      wRow([th("일시"), td(f.period)], { minH: 540 }),
      wRow([th("장소"), td(f.place)], { minH: 540 }),
      wRow([th("시행목적"), td(f.purpose, { size: pSz, line: pSz < 18 ? 220 : 250 })], { minH: 760 }),
      wRow([th("일정\n및\n내용"), td(f.content, { valign: "top", size: cSz, line: cSz < 18 ? 220 : 250 })], { minH: 5200 }),
      wRow([th("기대효과"), td(f.effect, { size: eSz, line: eSz < 18 ? 220 : 250 })], { minH: 760 }),
      wRow([th("제안 및\n요구사항"), td(f.requests, { size: rSz, line: rSz < 18 ? 220 : 250 })], { minH: 820 }),
      wRow([th("작성일자"), td(f.written)], { minH: 540 }),
    ], { w: LABEL_W + VALUE_W, widths: [LABEL_W, VALUE_W], outerSz: 12, innerSz: 4 });
    return XML_HEAD
      + `<w:document ${NS_W}><w:body>`
      + header
      + wPara(wRuns("", { size: 10 }), { after: 60 })
      + main
      + wPara(wRuns(f.foot, { size: 22 }), { jc: "center", before: 220 })
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
      + '<w:pgMar w:top="1020" w:right="1000" w:bottom="960" w:left="1000" w:header="720" w:footer="720" w:gutter="0"/>'
      + "</w:sectPr></w:body></w:document>";
  }

  function proposalDocx(f) {
    return zipStore([
      { name: "[Content_Types].xml", data: utf8(CONTENT_TYPES) },
      { name: "_rels/.rels", data: utf8(ROOT_RELS) },
      { name: "word/document.xml", data: utf8(docxDocument(f)) },
      { name: "word/_rels/document.xml.rels", data: utf8(DOC_RELS) },
      { name: "word/styles.xml", data: utf8(STYLES) },
    ]);
  }

  /* 문서 내려받기 — 진짜 .docx 파일, 이름은 「프로젝트명_기획안.docx」 */
  S.exportProposalDoc = function (p) {
    if (!p) return;
    const f = docFields(p);
    const name = String(f.title || "프로젝트 기획안")
      .replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim() || "프로젝트 기획안";
    S.downloadFile(`${name}_기획안.docx`, proposalDocx(f), DOCX_MIME);
  };

  const STATUS_ORDER = { draft: 0, revision: 1, submitted: 2, approved: 3 };

  /* 기획안 정렬 — 처리할 것이 위로(작성 중 → 보완 → 제출 → 승인), 그 안에서는 최근 수정순. */
  function sortedProposals() {
    return store.state.planning.proposals.slice().sort(
      (a, b) =>
        (STATUS_ORDER[a.status] ?? 4) - (STATUS_ORDER[b.status] ?? 4) ||
        String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
    );
  }

  /* 목록 · 상태 — 기획부 도구 “기획안 목록 · 상태”의 첫 화면.
     진행 상태 요약과 기획안 목록을 한 화면에 두고, 한 줄을 누르면 작성 화면(좌 편집기 · 우 미리보기)이 열린다.
     총무부 예산안 · 체육부 진행 보고서도 같은 틀(dept.js 의 deptDocHead · deptDocRow)을 쓴다. */
  function listView(editable) {
    const proposals = sortedProposals();
    const n = (s2) => proposals.filter((p) => p.status === s2).length;
    /* 배지와 같은 낱말로 센다 — 한 화면에서 상태 이름이 엇갈리지 않게 */
    const st = (s2) => (U.STATUS[s2 === "approved" ? "approvedDoc" : s2] || [s2])[0];
    return h`
      ${S.deptDocHead({
        badge: "프로젝트 기획안",
        title: "행사 기획안 작성 · 결재",
        meta: `전체 ${proposals.length}건 · ${st("draft")} ${n("draft")} · ${st("submitted")} ${n("submitted")} · ${st("approved")} ${n("approved")}`,
        action: "proposal-new",
        actionLabel: "새 기획안 작성",
        editable,
      })}
      <div class="card plan-list">
        ${proposals.length
          ? proposals.map((p) => S.deptDocRow({
              href: `#/dept/planning/${p.id}`,
              title: p.title,
              sub: `${store.dept(p.deptId)?.name || "기획부"} · ${store.authorLine(p)} · ${U.dateLabel(p.eventDate)} ${U.dday(p.eventDate)} · ${U.relative(p.updatedAt)} 수정`,
              badge: statusBadge(p),
              step: stepIndex(p),
              openLabel: p.status === "draft" ? "이어 쓰기" : "보기",
              submit: editable && p.status === "draft" ? { action: "proposal-submit", arg: p.id, label: "제출" } : null,
              del: store.canRemoveProposal(p) ? { action: "proposal-del", arg: p.id, label: `${p.title} 삭제` } : null,
            }))
          : UI.empty("doc", "아직 기획안이 없어요", "새 기획안 작성으로 첫 기획서를 써 보세요.")}
      </div>
      <div class="plan-quiet">
        <a href="#/dept/planning/write">새 기획안 작성</a><span class="dot-sep">·</span>
        <a href="#/teacher">선생님 결재함</a>
      </div>`;
  }

  S.deptViews.planning = {

    render(tab, dept, { editable }) {
      const proposals = store.state.planning.proposals;

      /* 편집 / 상세 — 공식 “프로젝트 기획안” 양식 */
      if (tab && /^pl/.test(tab)) {
        const p = store.proposal(tab);
        if (!p) return UI.empty("doc", "기획서를 찾을 수 없어요");
        const budget = p.linked?.budgetEventId ? store.budgetEvent(p.linked.budgetEventId) : null;
        /* 총무부가 이 기획안에 붙인 예산안(물품 주문 보고서) — 예산안 쪽에서 기획안을 고르면
           기획안 화면에도 “예산 미연결”이 아니라 그 예산안이 보여야 한다. */
        const linkedOrder = (store.orderReports() || []).filter((r) => r.proposalId === p.id).slice(-1)[0] || null;
        const linkedOrderTotal = linkedOrder ? store.orderReportTotal(linkedOrder) : 0;
        const poster = (store.posters() || []).find((x) => x.proposalId === p.id)
          || (p.linked?.posterId ? store.poster(p.linked.posterId) : null);
        const locked = !editable || p.status === "approved";
        const idx = stepIndex(p);
        const start = p.eventDate;
        const end = p.endDate || p.eventDate;
        const content = p.sections.content || [p.sections.overview, p.sections.program].filter(Boolean).join("\n\n");
        const doc = docMarkup(docFields(p));

        const form = locked ? "" : h`
          <section class="card pform-editor srep-editor">
            <div class="sec-head"><div><h2>양식 작성</h2><div class="sec-sub">적는 대로 오른쪽 문서에 바로 반영됩니다.</div></div></div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="pfTitle">행사명</label>
                <input class="input" id="pfTitle" data-pf="title" value="${p.title}">
              </div>
              <div class="field">
                <label class="label" for="pfPlace">장소</label>
                <input class="input" id="pfPlace" data-pf="place" value="${p.place || ""}">
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="pfStart">일시 · 시작</label>
                <input class="input" id="pfStart" type="date" data-pf="start" value="${start}">
              </div>
              <div class="field">
                <label class="label" for="pfEnd">일시 · 끝</label>
                <input class="input" id="pfEnd" type="date" data-pf="end" value="${end}">
              </div>
            </div>
            <div class="field">
              <label class="label" for="pfTeacher">담당교사</label>
              <input class="input" id="pfTeacher" data-pf="teacher" value="${p.teacher || ""}" placeholder="담당 선생님 성함">
            </div>
            <div class="field">
              <label class="label" for="pfPurpose">시행목적</label>
              <textarea class="textarea" id="pfPurpose" data-pf="purpose" style="min-height:76px">${p.sections.purpose || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfContent">일정 및 내용</label>
              <textarea class="textarea" id="pfContent" data-pf="content" style="min-height:150px" placeholder="시간 순서대로 진행 내용을 적어 주세요.">${content}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfEffect">기대효과</label>
              <textarea class="textarea" id="pfEffect" data-pf="effect" style="min-height:76px">${p.sections.effect || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfRequests">제안 및 요구사항</label>
              <textarea class="textarea" id="pfRequests" data-pf="requests" style="min-height:90px" placeholder="필요한 협조·예산·장소 사용 승인을 적어 주세요.">${p.sections.requests || ""}</textarea>
            </div>
            <div class="field">
              <label class="label" for="pfWritten">작성일자</label>
              <input class="input" id="pfWritten" type="date" data-pf="written" value="${p.writtenAt ? U.ymd(p.writtenAt) : U.ymd(new Date())}">
            </div>
            <div class="row gap-8 mt-16" style="flex-wrap:wrap">
              <span class="helper">작성한 내용은 오른쪽 문서에 바로 반영됩니다. 저장·제출은 위쪽 문서 막대에서 해요.</span>
            </div>
          </section>`;

        return h`
          <div class="row gap-8 mb-12 pform-topbar" style="flex-wrap:wrap">
            <a class="sec-link" href="#/dept/planning/list">${icon("arrowLeft")} 기획서 목록</a>
            <span class="grow"></span>
            <span class="faint pform-author" style="font-size:11px">${icon("pen")} ${store.authorLine(p)}</span>
          </div>

          ${UI.docBar({
            badge: statusBadge(p),
            hint: p.status === "revision" && p.feedback.length
              ? h`<span class="doc-bar-hint">${icon("quote")}<span>${p.feedback[p.feedback.length - 1].text}</span></span>` : "",
            actions: h`
              <button class="btn btn-secondary btn-sm" data-action="proposal-doc" data-arg="${p.id}">${icon("download")} 워드(.docx)</button>
              <button class="btn btn-secondary btn-sm" data-action="proposal-print" data-arg="${p.id}">${icon("file")} 인쇄 / PDF</button>
              ${!locked && (p.status === "draft" || p.status === "revision")
                ? h`<button class="btn btn-sm" data-action="proposal-submit" data-arg="${p.id}">${icon("send")} 선생님께 제출</button>`
                : ""}
              ${store.canRemoveProposal(p)
                ? h`<button class="btn btn-ghost btn-sm text-danger" data-action="proposal-del" data-arg="${p.id}">${icon("trash")} 삭제</button>`
                : ""}`,
          })}

          <div class="steps mb-16">
            ${STEPS.map((s2, i) => h`
              <div class="step ${i < idx ? "done" : i === idx ? "current" : ""}">
                <div class="step-dot">${i < idx ? icon("check") : i + 1}</div>
                <div class="step-label">${s2.label}</div>
              </div>`)}
          </div>

          ${locked ? h`<div class="readonly-bar">${icon("lock")}<div>${p.status === "approved" ? "승인된 기획서는 읽기 전용입니다. 수정이 필요하면 새 버전을 만들어 주세요." : "이 기획서를 수정할 권한이 없습니다."}</div></div>` : ""}

          <div class="srep-layout ${locked ? "is-locked" : ""}">
            ${form}
            <div class="srep-preview">
              ${doc}
              ${locked ? "" : h`<p class="pform-hint">${icon("info")}인쇄 / PDF 저장을 누르면 이 문서만 A4 한 장으로 인쇄됩니다.</p>`}
            </div>
          </div>

          <div class="grid grid-2 mt-16 pform-extra">
            <section class="card card-pad">
              <div class="sec-head"><h2 style="font-size:13px">연결된 항목</h2><span class="badge badge-neutral">${[budget || linkedOrder, poster, p.linked?.postId].filter(Boolean).length}개</span></div>
              <div class="rail-list mt-8">
                ${budget
                  ? h`<a class="rail-item done" href="#/dept/budget/workspace">${icon("wallet")} ${budget.name} 예산</a>`
                  : linkedOrder
                    ? h`<a class="rail-item done" href="#/dept/budget/${linkedOrder.id}">${icon("wallet")} ${store.orderTitle(linkedOrder)} 예산안 · ${U.won(linkedOrderTotal)}원</a>`
                    : h`<div class="rail-item">${icon("wallet")} 예산 미연결</div>`}
                ${poster ? h`<a class="rail-item done" href="#/dept/arts/posters">${icon("palette")} ${poster.title}</a>` : h`<div class="rail-item">${icon("palette")} 포스터 미연결</div>`}
                ${p.linked?.postId ? h`<a class="rail-item done" href="#/dept/promo">${icon("megaphone")} 홍보 게시 예약</a>` : h`<div class="rail-item">${icon("megaphone")} 홍보 미연결</div>`}
              </div>
            </section>
            <section class="card card-pad">
              <div class="sec-head"><h2 style="font-size:13px">선생님 피드백</h2></div>
              ${p.feedback.length ? p.feedback.map((f) => h`
                <div class="fb-mini">
                  <div class="row gap-6">${icon("checkCircle")}<b>${store.user(f.byId)?.name || "선생님"}</b><span class="faint">${U.relative(f.at)}</span></div>
                  <p>${f.text}</p>
                </div>`) : h`<p class="faint" style="font-size:11.5px">아직 피드백이 없습니다.</p>`}
            </section>
          </div>
        `;
      }

      if (tab === "write") {
        const drafts = proposals.filter((p) => p.status === "draft");
        return h`
          <div class="split-even">
            <section class="card card-pad">
              <div class="kicker">새 기획안</div>
              <h2 class="section-title mt-4">어떤 행사를 기획하나요?</h2>
              <p class="section-sub">공식 “프로젝트 기획안” 양식으로 씁니다. 적는 대로 오른쪽 문서 모양이 완성됩니다.</p>
              <div class="tpl-grid mt-12">
                ${[
                  ["sports", "체육 행사", "개회식 → 종목별 경기 → 시상"],
                  ["concert", "공연 · 음악회", "오프닝 → 공연 → 마무리 영상"],
                  ["campaign", "캠페인", "설문 → 배포 → 전시"],
                  ["welcome", "환영회", "학교 소개 → 부서 부스 → 마무리"],
                ].map(([key, label, flow]) => h`
                  <button class="tpl-card" data-action="proposal-new" data-arg="${key}" ${editable ? "" : "disabled"}>
                    <span class="tpl-ic">${icon("doc")}</span>
                    <span class="tpl-t">${label}</span>
                    <span class="tpl-s">${flow}</span>
                  </button>`)}
              </div>
              <button class="btn btn-block mt-12" data-action="proposal-new" ${editable ? "" : "disabled"}>${icon("plus")} 새 기획서 작성</button>
              <div class="callout mt-12">${icon("info")}<div>제출하면 선생님 결재함에 올라가고, “기획안 목록 · 상태”에서 진행 단계를 함께 볼 수 있어요.</div></div>
            </section>
            <section class="card card-pad">
              <div class="sec-head"><h2>작성 중인 기획안</h2><span class="badge badge-neutral">${drafts.length}건</span></div>
              <div class="stack-16 mt-8">
                ${drafts.length ? drafts.map((p) => h`
                  <a class="draft-row" href="#/dept/planning/${p.id}">
                    <span class="draft-main">
                      <span class="draft-title">${p.title}</span>
                      <span class="draft-sub">${U.dateLabel(p.eventDate)} · ${U.relative(p.updatedAt)} 수정</span>
                    </span>
                    <span class="badge badge-neutral">작성 중</span>
                    ${icon("chevronRight")}
                  </a>`) : h`<p class="faint" style="font-size:12px">작성 중인 기획안이 없어요.</p>`}
              </div>
            </section>
          </div>
          <div class="plan-quiet">
            <a href="#/dept/planning/list">기획안 목록 · 상태</a><span class="dot-sep">·</span>
            <a href="#/dept/planning/write">새 기획안 작성</a>
          </div>`;
      }

      /* 목록 · 상태 — 진행 상태 요약 + 기획안 목록(기획부 도구의 두 번째 버튼) */
      return listView(editable);
    },
  };
})();
