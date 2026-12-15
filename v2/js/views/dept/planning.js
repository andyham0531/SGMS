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
    /* 작성자 — 올린 계정의 이름·직책(가운뎃점 '·' 대신 줄바꿈으로 두 줄 표기). 학번은 쓰지 않는다. */
    const writer = store.authorText(p).replace(/\s*·\s*/g, "\n");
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
            <tr><th>작성자</th><td style="white-space:pre-line">${f.writer}</td></tr>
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

  /* ── 한글(.hwpx) 파일 만들기 ─────────────────────────────
     선생님께 제출하는 한글 기획안 양식과 1:1 동일한 OWPML(.hwpx) 파일을
     외부 라이브러리 없이 순수 JS + zipStore 로 생성한다.
     각 항목을 독립된 표 셀(<hp:tc>)로 배치하고 긴 글은 글자 크기(charPr)를
     자동으로 줄여 1장 안에 밀림 없이 들어간다. */

  const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
  const HWPX_MIME = "application/hwp+zip";
  const xmlEsc = (v) => String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  /* zip(무압축 store) — 기획안·예산안 한 장은 15~40KB라 압축 없이도 충분하다. */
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

  const HWPX_NS =
    'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" '
    + 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" '
    + 'xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" '
    + 'xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" '
    + 'xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" '
    + 'xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" '
    + 'xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" '
    + 'xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" '
    + 'xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" '
    + 'xmlns:dc="http://purl.org/dc/elements/1.1/" '
    + 'xmlns:opf="http://www.idpf.org/2007/opf/" '
    + 'xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" '
    + 'xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" '
    + 'xmlns:epub="http://www.idpf.org/2007/ops" '
    + 'xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"';

  const HWPX_VERSION = XML_HEAD
    + '<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" '
    + 'tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="1" os="1" xmlVersion="1.5" '
    + 'application="Hancom Office Hangul" appVersion="11, 0, 0, 3524 WIN32LEWindows_8"/>';
  const HWPX_SETTINGS = XML_HEAD
    + '<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">'
    + '<ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>';
  const HWPX_CONTAINER = XML_HEAD
    + '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf">'
    + '<ocf:rootfiles>'
    + '<ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/>'
    + '<ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/>'
    + '<ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/>'
    + '</ocf:rootfiles></ocf:container>';
  const HWPX_MANIFEST = XML_HEAD + '<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>';
  const HWPX_RDF = XML_HEAD
    + '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    + '<rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/header.xml"/></rdf:Description>'
    + '<rdf:Description rdf:about="Contents/header.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#HeaderFile"/></rdf:Description>'
    + '<rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/section0.xml"/></rdf:Description>'
    + '<rdf:Description rdf:about="Contents/section0.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#SectionFile"/></rdf:Description>'
    + '<rdf:Description rdf:about=""><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#Document"/></rdf:Description>'
    + '</rdf:RDF>';
  const HWPX_HPF = XML_HEAD
    + `<opf:package ${HWPX_NS} version="" unique-identifier="" id="">`
    + '<opf:metadata><opf:title/><opf:language>ko</opf:language>'
    + '<opf:meta name="creator" content="text">SGMS</opf:meta>'
    + '<opf:meta name="CreatedDate" content="text"/><opf:meta name="ModifiedDate" content="text"/></opf:metadata>'
    + '<opf:manifest>'
    + '<opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>'
    + '<opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/>'
    + '<opf:item id="settings" href="settings.xml" media-type="application/xml"/>'
    + '</opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>';

  function hwpxHeader() {
    const fonts = ["HANGUL", "LATIN", "HANJA", "JAPANESE", "OTHER", "SYMBOL", "USER"]
      .map((l) => `<hh:fontface lang="${l}" fontCnt="1"><hh:font id="0" face="굴림체" type="TTF" isEmbedded="0"/></hh:fontface>`).join("");
    const charPr = (id, height) =>
      `<hh:charPr id="${id}" height="${height}" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1">`
      + '<hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>'
      + '<hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>'
      + '<hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>'
      + '<hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>'
      + '<hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>'
      + '<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/>'
      + '<hh:outline type="NONE"/><hh:shadow type="NONE" color="#000000" offsetX="0" offsetY="0"/></hh:charPr>';
    const paraPr = (id, align, linePct = 145) =>
      `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">`
      + `<hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/>`
      + '<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>'
      + '<hh:autoSpacing eAsianEng="0" eAsianNum="0"/>'
      + `<hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="0" unit="HWPUNIT"/><hc:next value="0" unit="HWPUNIT"/></hh:margin>`
      + `<hh:lineSpacing type="PERCENT" value="${linePct}" unit="HWPUNIT"/>`
      + '<hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>';
    return XML_HEAD
      + `<hh:head ${HWPX_NS} version="1.2" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>`
      + `<hh:fontfaces itemCnt="7">${fonts}</hh:fontfaces>`
      + '<hh:borderFills itemCnt="2">'
      + '<hh:borderFill id="1" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/><hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/><hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/><hh:topBorder type="NONE" width="0.1 mm" color="#000000"/><hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/></hh:borderFill>'
      + '<hh:borderFill id="2" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/><hh:leftBorder type="SOLID" width="0.15 mm" color="#000000"/><hh:rightBorder type="SOLID" width="0.15 mm" color="#000000"/><hh:topBorder type="SOLID" width="0.15 mm" color="#000000"/><hh:bottomBorder type="SOLID" width="0.15 mm" color="#000000"/></hh:borderFill>'
      + '</hh:borderFills>'
      + `<hh:charProperties itemCnt="6">${charPr(0, 1000)}${charPr(1, 2200)}${charPr(2, 900)}${charPr(3, 800)}${charPr(4, 700)}${charPr(5, 1100)}</hh:charProperties>`
      + `<hh:paraProperties itemCnt="4">${paraPr(0, "LEFT", 145)}${paraPr(1, "CENTER", 145)}${paraPr(2, "LEFT", 125)}${paraPr(3, "RIGHT", 145)}</hh:paraProperties>`
      + '<hh:styles itemCnt="1"><hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/></hh:styles>'
      + '</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument>'
      + '<hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption><hh:trackchageConfig flags="56"/></hh:head>';
  }

  /* 글자 길이에 맞춰 HWPX charPrIDRef (0=10pt, 2=9pt, 3=8pt, 4=7pt) 선택 */
  function fitCharPr(text, charsPerLine, maxLines) {
    const lines = String(text || "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
    if (lines <= maxLines) return 0;
    const ratio = maxLines / lines;
    if (ratio >= 0.88) return 2;
    if (ratio >= 0.76) return 3;
    return 4;
  }

  function hwpxSection(f) {
    let pid = 10;
    const nextP = () => pid++;
    const pXml = (text, { paraPr = 0, charPr = 0 } = {}) =>
      String(text == null ? "" : text).replace(/\r\n/g, "\n").split("\n")
        .map((line) => `<hp:p id="${nextP()}" paraPrIDRef="${paraPr}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${charPr}"><hp:t>${xmlEsc(line)}</hp:t></hp:run></hp:p>`)
        .join("");
    const tcXml = (col, row, w, h2, innerXml, { bf = 2, valign = "CENTER", margin = "340,340,120,120" } = {}) => {
      const [ml, mr, mt, mb] = margin.split(",");
      return `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${bf}">`
        + `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${valign}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${innerXml}</hp:subList>`
        + `<hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="1"/>`
        + `<hp:cellSz width="${w}" height="${h2}"/><hp:cellMargin left="${ml}" right="${mr}" top="${mt}" bottom="${mb}"/></hp:tc>`;
    };
    const tblXml = (id, rowsArr, totalW, totalH, colCnt, rowCnt, { bf = 2, outM = 0 } = {}) =>
      `<hp:tbl id="${id}" zOrder="0" numberingType="NONE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="${rowCnt}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="${bf}" noAdjust="1">`
      + `<hp:sz width="${totalW}" widthRelTo="ABSOLUTE" height="${totalH}" heightRelTo="ABSOLUTE" protect="0"/>`
      + '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
      + `<hp:outMargin left="${outM}" right="${outM}" top="${outM}" bottom="${outM}"/>`
      + '<hp:inMargin left="340" right="340" top="120" bottom="120"/>'
      + rowsArr.map((r) => `<hp:tr>${r}</hp:tr>`).join("")
      + '</hp:tbl>';

    /* 우측 상단 3행 메타표 (담당부서/작성자/담당교사) — 오른쪽 테두리가 잘리지 않도록 본문 폭(44500)보다 살짝 안쪽으로 배치 */
    const metaRows = [
      ["담당부서", f.deptName, 1500],
      ["작성자", f.writer, 2100],
      ["담당교사", f.teacher, 1500],
    ].map(([k, v, mh], r) =>
      tcXml(0, r, 4500, mh, pXml(k, { paraPr: 1, charPr: 2 }), { margin: "180,180,80,80" })
      + tcXml(1, r, 8500, mh, pXml(v, { paraPr: 0, charPr: 2 }), { margin: "200,180,80,80" })
    );
    const metaTbl = tblXml(2, metaRows, 13000, 5100, 2, 3, { bf: 2 });

    /* 상단 헤더 (좌: 프로젝트 기획안 / 우: 3행 메타표) */
    const headRow =
      tcXml(0, 0, 30700, 5200, pXml("프로젝트 기획안", { paraPr: 0, charPr: 1 }), { bf: 1, valign: "CENTER", margin: "0,200,0,0" })
      + tcXml(1, 0, 13400, 5200, `<hp:p id="${nextP()}" paraPrIDRef="3" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0">${metaTbl}</hp:run></hp:p>`, { bf: 1, valign: "TOP", margin: "0,150,0,0" });
    const headTbl = tblXml(1, [headRow], 44100, 5200, 2, 1, { bf: 1 });

    /* 본문 8행 표 — 독립된 표 셀 + 길이에 따른 글자 크기 자동 축소 (폭 44100으로 우측 테두리 여유 확보) */
    const LW = 6400;
    const VW = 37700;
    const pCp = fitCharPr(f.purpose, 34, 2);
    const cCp = fitCharPr(f.content, 38, 17);
    const eCp = fitCharPr(f.effect, 34, 2);
    const rCp = fitCharPr(f.requests, 34, 2);
    const mainSpecs = [
      ["행사명", f.title, 2600, "CENTER", fitCharPr(f.title, 34, 1)],
      ["일시", f.period, 2600, "CENTER", 0],
      ["장소", f.place, 2600, "CENTER", 0],
      ["시행목적", f.purpose, 3600, "CENTER", pCp],
      ["일정\n및\n내용", f.content, 28500, "TOP", cCp],
      ["기대효과", f.effect, 3600, "CENTER", eCp],
      ["제안 및\n요구사항", f.requests, 3800, "CENTER", rCp],
      ["작성일자", f.written, 2600, "CENTER", 0],
    ];
    const mainRows = mainSpecs.map(([label, val, rh, valign, cp], r) =>
      tcXml(0, r, LW, rh, pXml(label, { paraPr: 1, charPr: 0 }), { valign: "CENTER" })
      + tcXml(1, r, VW, rh, pXml(val, { paraPr: cp >= 2 ? 2 : 0, charPr: cp }), { valign })
    );
    const mainTbl = tblXml(3, mainRows, LW + VW, 49900, 2, 8, { bf: 2 });

    const secPr = '<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="0" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="0" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">'
      + '<hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>'
      + '<hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>'
      + '<hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>'
      + '<hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY"><hp:margin header="2800" footer="2800" gutter="0" left="7514" right="7514" top="4800" bottom="3800"/></hp:pagePr>'
      + '<hp:footNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="0" type="NONE" width="0.1 mm" color="#000000"/><hp:noteSpacing betweenNotes="0" belowLine="0" aboveLine="0"/><hp:numbering type="CONTINUOUS" newNum="0"/><hp:placement place="EACH_COLUMN" beneathText="0"/></hp:footNotePr>'
      + '<hp:endNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="0" type="NONE" width="0.1 mm" color="#000000"/><hp:noteSpacing betweenNotes="0" belowLine="0" aboveLine="0"/><hp:numbering type="CONTINUOUS" newNum="0"/><hp:placement place="END_OF_DOCUMENT" beneathText="0"/></hp:endNotePr>'
      + '<hp:pageBorderFill type="BOTH" borderFillIDRef="1" textBorder="CONTENT" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>'
      + '</hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>';

    return XML_HEAD
      + `<hs:sec ${HWPX_NS}>`
      + `<hp:p id="0" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0">${secPr}</hp:run><hp:run charPrIDRef="0">${headTbl}</hp:run></hp:p>`
      + `<hp:p id="1" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0">${mainTbl}</hp:run></hp:p>`
      + pXml(f.foot, { paraPr: 1, charPr: 5 })
      + '</hs:sec>';
  }

  function proposalHwpx(f) {
    const prv = [f.title, f.period, f.place, f.purpose, f.content, f.foot].filter(Boolean).join("\n");
    return zipStore([
      { name: "mimetype", data: utf8("application/hwp+zip") },
      { name: "version.xml", data: utf8(HWPX_VERSION) },
      { name: "settings.xml", data: utf8(HWPX_SETTINGS) },
      { name: "META-INF/container.xml", data: utf8(HWPX_CONTAINER) },
      { name: "META-INF/manifest.xml", data: utf8(HWPX_MANIFEST) },
      { name: "META-INF/container.rdf", data: utf8(HWPX_RDF) },
      { name: "Contents/content.hpf", data: utf8(HWPX_HPF) },
      { name: "Contents/header.xml", data: utf8(hwpxHeader()) },
      { name: "Contents/section0.xml", data: utf8(hwpxSection(f)) },
      { name: "Preview/PrvText.txt", data: utf8(prv) },
    ]);
  }

  /* 문서 내려받기 — 진짜 한글(.hwpx) 파일, 이름은 「프로젝트명_기획안.hwpx」 */
  S.exportProposalDoc = function (p) {
    if (!p) return;
    const f = docFields(p);
    const name = String(f.title || "프로젝트 기획안")
      .replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim() || "프로젝트 기획안";
    S.downloadFile(`${name}_기획안.hwpx`, proposalHwpx(f), HWPX_MIME);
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
              <button class="btn btn-secondary btn-sm" data-action="proposal-doc" data-arg="${p.id}">${icon("download")} 한글(.hwpx)</button>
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
