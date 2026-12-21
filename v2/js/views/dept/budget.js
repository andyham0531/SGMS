/* ============================================================
   SGMS v2 — 총무부
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  function totals(ev) {
    const planned = store.eventPlanned(ev);
    const spent = store.eventSpent(ev);
    return { planned, spent, left: ev.allocated - spent, over: planned > ev.allocated };
  }

  /* ============================================================
     물품 주문 보고서 — 학교 공식 엑셀(.xlsx) 서식 1:1 동일
     ============================================================ */
  const numText = (v) => Number(v || 0).toLocaleString("ko-KR");
  /* 입력칸(수량·단가·배송비·합계금액)에는 쉼표 없는 숫자만 넣는다 — 천 단위 쉼표가 들어가면 inputmode="numeric" 칸에서 다시 읽을 때 숫자가 깨진다. */
  const plainNum = (v) => String(Math.max(0, Math.round(Number(v) || 0)));
  const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const xEsc = (v) => String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function linkCell(row) {
    const url = String(row?.url || "").trim();
    if (!/^https?:\/\//i.test(url)) return h`<span class="orpt-nolink"></span>`;
    let host = "";
    try { host = new URL(url).hostname.replace(/^www\./, ""); } catch (e) { host = ""; }
    return h`<a class="orpt-link" href="${url}" target="_blank" rel="noreferrer noopener" title="${url}">${host || "링크"}${icon("arrowUpRight")}</a>`;
  }
  S.orderLinkCell = linkCell;

  function buyerLabel(rep) {
    return String(store.authorText(rep) || "").trim();
  }

  /* 진짜 .xlsx 생성기 — 담은 항목 수에 딱 맞춰 행 · 테두리 · 합계 행을 맞춘다. */
  function orderXlsx(rep) {
    const rows = rep.rows || [];
    const slotCount = Math.max(1, rows.length);
    const sumRow = 3 + slotCount;
    const defaultBuyer = buyerLabel(rep);
    const title = store.orderTitle(rep);

    const colWidths = [4.13, 6.63, 54.38, 52.13, 7.13, 11.755, 13.0, 18.63, 20.38];
    const colsXml = colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
    const strCell = (ref, sIdx, val) =>
      `<c r="${ref}" s="${sIdx}" t="inlineStr"><is><t xml:space="preserve">${xEsc(val)}</t></is></c>`;
    const numCell = (ref, sIdx, val) =>
      `<c r="${ref}" s="${sIdx}"><v>${Number(val) || 0}</v></c>`;
    const fmlCell = (ref, sIdx, formula, cached) =>
      `<c r="${ref}" s="${sIdx}"><f>${xEsc(formula)}</f><v>${Number(cached) || 0}</v></c>`;

    const sheetRows = [];
    /* 1행: 제목 (A1:I1 병합 · 20pt Bold · 아래 실선) */
    sheetRows.push(`<row r="1" ht="39" customHeight="1">${strCell("A1", 1, title)}${"BCDEFGHI".split("").map((c) => `<c r="${c}1" s="2"/>`).join("")}</row>`);
    /* 2행: 헤더 (A2 빈칸 · B2~I2) */
    const headers = ["", "구매자", "품목", "옵션", "수량", "단가(원)", "배송비", "합계금액(원)", "링크"];
    sheetRows.push(`<row r="2" ht="29.25" customHeight="1">${headers.map((t, i) => strCell(`${"ABCDEFGHI"[i]}2`, 3, t)).join("")}</row>`);

    /* 3..(2+slotCount)행: 품목 (최소 10행, 항목 추가 시 자동 확장 + 테두리 유지) */
    let grandTotal = 0;
    for (let i = 0; i < slotCount; i += 1) {
      const rNum = 3 + i;
      const r = rows[i];
      if (r) {
        const qty = Number(r.qty) || 0;
        const unit = Number(r.unit) || 0;
        const ship = Number(r.ship) || 0;
        const rowTotal = qty * unit + ship;
        grandTotal += rowTotal;
        sheetRows.push(
          `<row r="${rNum}" ht="16.5" customHeight="1">`
          + numCell(`A${rNum}`, 4, i + 1)
          + strCell(`B${rNum}`, 5, r.buyer || defaultBuyer)
          + strCell(`C${rNum}`, 4, r.name || "")
          + strCell(`D${rNum}`, 4, r.option || "")
          + numCell(`E${rNum}`, 4, qty)
          + numCell(`F${rNum}`, 6, unit)
          + numCell(`G${rNum}`, 6, ship)
          + fmlCell(`H${rNum}`, 6, `E${rNum}*F${rNum}+G${rNum}`, rowTotal)
          + strCell(`I${rNum}`, 5, r.url || "")
          + `</row>`
        );
      } else {
        sheetRows.push(
          `<row r="${rNum}" ht="16.5" customHeight="1">`
          + numCell(`A${rNum}`, 4, i + 1)
          + strCell(`B${rNum}`, 5, "")
          + strCell(`C${rNum}`, 4, "")
          + strCell(`D${rNum}`, 4, "")
          + strCell(`E${rNum}`, 4, "")
          + strCell(`F${rNum}`, 6, "")
          + strCell(`G${rNum}`, 6, "")
          + fmlCell(`H${rNum}`, 6, `E${rNum}*F${rNum}+G${rNum}`, 0)
          + strCell(`I${rNum}`, 5, "")
          + `</row>`
        );
      }
    }
    /* 마지막 행: 합계 (A{sumRow}:G{sumRow} 병합 + H{sumRow}=SUM(H3:H{sumRow-1})) */
    sheetRows.push(
      `<row r="${sumRow}" ht="16.5" customHeight="1">`
      + strCell(`A${sumRow}`, 4, "합계")
      + "BCDEFG".split("").map((c) => `<c r="${c}${sumRow}" s="4"/>`).join("")
      + fmlCell(`H${sumRow}`, 6, `SUM(H3:H${sumRow - 1})`, grandTotal)
      + `<c r="${"I"}${sumRow}" s="6"/>`
      + `</row>`
    );

    const XML_H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
    const contentTypes = XML_H
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + '</Types>';
    const rootRels = XML_H
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>';
    const wbRels = XML_H
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      + '</Relationships>';
    const workbook = XML_H
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const styles = XML_H
      + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<numFmts count="1"><numFmt numFmtId="164" formatCode="_-* #,##0_-;\\-* #,##0_-;_-* &quot;-&quot;_-;_-@"/></numFmts>'
      + '<fonts count="3">'
      + '<font><sz val="11"/><name val="Malgun Gothic"/></font>'
      + '<font><b/><sz val="20"/><name val="Malgun Gothic"/></font>'
      + '<font><b/><sz val="11"/><name val="Malgun Gothic"/></font>'
      + '</fonts>'
      + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
      + '<borders count="3">'
      + '<border><left/><right/><top/><bottom/><diagonal/></border>'
      + '<border><left/><right/><top/><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>'
      + '<border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>'
      + '</borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="7">'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>'
      + '<xf numFmtId="0" fontId="2" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
      + '<xf numFmtId="164" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
      + '</cellXfs>'
      + '</styleSheet>';
    const sheet = XML_H
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + `<cols>${colsXml}</cols>`
      + `<sheetData>${sheetRows.join("")}</sheetData>`
      + `<mergeCells count="2"><mergeCell ref="A1:I1"/><mergeCell ref="A${sumRow}:G${sumRow}"/></mergeCells>`
      + '</worksheet>';

    return S.zipStore([
      { name: "[Content_Types].xml", data: S.utf8(contentTypes) },
      { name: "_rels/.rels", data: S.utf8(rootRels) },
      { name: "xl/workbook.xml", data: S.utf8(workbook) },
      { name: "xl/_rels/workbook.xml.rels", data: S.utf8(wbRels) },
      { name: "xl/styles.xml", data: S.utf8(styles) },
      { name: "xl/worksheets/sheet1.xml", data: S.utf8(sheet) },
    ]);
  }
  S.orderXlsx = orderXlsx;

  S.exportOrderCsv = function (rep) {
    if (!rep) return;
    const base = String(rep.eventName || "물품_주문_보고서").replace(/[\\/:*?"<>|]/g, "-").trim() || "물품_주문_보고서";
    S.downloadFile(`(주문)${base}.xlsx`, orderXlsx(rep), XLSX_MIME);
  };

  function orderDoc(rep) {
    const rows = rep.rows || [];
    const slotCount = Math.max(1, rows.length);
    const defaultBuyer = buyerLabel(rep);
    const slots = Array.from({ length: slotCount }, (_, i) => rows[i] || null);
    return h`
      <div class="orpt-wrap">
        <div class="orpt" id="orderDoc">
          <div class="orpt-title" data-orout="title"><span data-orout="event">${rep.eventName}</span> 물품 주문 보고서</div>
          <div class="orpt-tablescroll">
            <table class="orpt-table">
            <colgroup>
              <col class="c-no"><col class="c-buyer"><col class="c-name"><col class="c-opt"><col class="c-qty">
              <col class="c-unit"><col class="c-ship"><col class="c-total"><col class="c-link">
            </colgroup>
            <thead>
              <tr><th></th><th>구매자</th><th>품목</th><th>옵션</th><th>수량</th><th>단가(원)</th><th>배송비</th><th>합계금액(원)</th><th>링크</th></tr>
            </thead>
            <tbody>
              ${slots.map((r, i) => r
                ? h`
                  <tr>
                    <td class="c">${i + 1}</td>
                    <td class="c">${r.buyer || defaultBuyer}</td>
                    <td class="c" data-orout="${r.id}|name">${r.name || ""}</td>
                    <td class="c" data-orout="${r.id}|option">${r.option || ""}</td>
                    <td class="c" data-orout="${r.id}|qty">${numText(r.qty)}</td>
                    <td class="c" data-orout="${r.id}|unit">${numText(r.unit)}</td>
                    <td class="c" data-orout="${r.id}|ship">${numText(r.ship)}</td>
                    <td class="c" data-orout="${r.id}|total">${numText(store.orderRowTotal(r))}</td>
                    <td class="l" data-orlink="${r.id}">${linkCell(r)}</td>
                  </tr>`
                : h`
                  <tr class="orpt-blank">
                    <td class="c">${i + 1}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
                  </tr>`)}
            </tbody>
            <tfoot>
              <tr class="total">
                <td class="orpt-sumlabel" colspan="7">합계</td>
                <td class="c" data-orout="sum">${numText(store.orderReportTotal(rep))}</td>
                <td></td>
              </tr>
            </tfoot>
            </table>
          </div>
        </div>
      </div>`;
  }

  S.orderDocMarkup = orderDoc;

  /* 예산안 결재 상태 — 제출물 상태 표기(submissionStatus)와 같은 말을 쓴다. */
  const orderStatusOf = (rep) => store.submissionStatus("order", store.orderStatus(rep));
  const orderBadge = (rep) => {
    const [label, , tone] = orderStatusOf(rep);
    return h`<span class="badge ${tone}">${label}</span>`;
  };
  S.orderBadge = orderBadge;

  function orderEditor(rep, editable) {
    const rows = rep.rows || [];
    const ro = editable ? "" : " disabled";
    return h`
      <section class="card card-pad orpt-editor srep-editor">
        <div class="sec-head">
          <div><h2 style="font-size:14px">보고서 작성</h2><div class="sec-sub">적는 대로 문서에 바로 반영됩니다.</div></div>
          <span class="badge badge-neutral">항목 ${rows.length}</span>
        </div>
        <div class="field">
          <label class="label" for="orEvent">행사명</label>
          <input class="input" id="orEvent" data-or="event" value="${rep.eventName}" placeholder="예: 2026 동아리제"${editable ? "" : " disabled"}>
          <div class="helper">제목은 “행사명 물품 주문 보고서”로 만들어집니다.</div>
        </div>

        <div class="orpt-rows">
          ${rows.map((r, i) => h`
            <article class="orpt-row" data-row="${r.id}">
              <div class="orpt-row-head">
                <span class="orpt-no">${i + 1}</span>
                <span class="orpt-row-total" data-orout="${r.id}|sum">${numText(store.orderRowTotal(r))}원</span>
                <button class="btn-icon del" type="button" data-action="order-del-row" data-arg="${rep.id}|${r.id}" title="이 항목 삭제" aria-label="이 항목 삭제"${editable ? "" : " disabled"}>${icon("trash")}</button>
              </div>
              <div class="orpt-grid2">
                <div class="field" style="grid-column:1/-1">
                  <label class="label" for="orName-${r.id}">내용</label>
                  <input class="input" id="orName-${r.id}" data-or="${r.id}|name" value="${r.name}" placeholder="상품 이름"${ro}>
                </div>
                <div class="field" style="grid-column:1/-1">
                  <label class="label" for="orOpt-${r.id}">옵션</label>
                  <input class="input" id="orOpt-${r.id}" data-or="${r.id}|option" value="${r.option}" placeholder="색상 · 사이즈 · 구성"${ro}>
                </div>
              </div>
              <div class="orpt-grid4">
                <div class="field">
                  <label class="label" for="orQty-${r.id}">수량</label>
                  <input class="input" id="orQty-${r.id}" inputmode="numeric" data-or="${r.id}|qty" value="${plainNum(r.qty)}"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orUnit-${r.id}">단가(원)</label>
                  <input class="input" id="orUnit-${r.id}" inputmode="numeric" data-or="${r.id}|unit" value="${plainNum(r.unit)}"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orShip-${r.id}">배송비</label>
                  <input class="input" id="orShip-${r.id}" inputmode="numeric" data-or="${r.id}|ship" value="${plainNum(r.ship)}"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orTotal-${r.id}">합계금액</label>
                  <div class="orpt-total-input">
                    <input class="input" id="orTotal-${r.id}" inputmode="numeric" data-or="${r.id}|total" value="${plainNum(store.orderRowTotal(r))}"${ro}>
                    <button class="btn-icon orpt-reset ${r.total == null ? "is-off" : ""}" type="button" data-orreset="${r.id}" data-action="order-total-reset" data-arg="${rep.id}|${r.id}" title="수량 × 단가 + 배송비로 자동 계산" aria-label="자동 계산으로"${editable ? "" : " disabled"}>${icon("refresh")}</button>
                  </div>
                  <span class="orpt-flag ${r.total == null ? "" : "is-manual"}" data-orflag="${r.id}">${r.total == null ? "자동" : "직접 입력"}</span>
                </div>
              </div>
              <div class="orpt-grid2">
                <div class="field">
                  <label class="label" for="orSite-${r.id}">구매사이트</label>
                  <input class="input" id="orSite-${r.id}" data-or="${r.id}|site" value="${r.site}" placeholder="쿠팡 · 네이버" list="orptSites"${ro}>
                </div>
                <div class="field">
                  <label class="label" for="orUrl-${r.id}">링크</label>
                  <input class="input" id="orUrl-${r.id}" data-or="${r.id}|url" value="${r.url}" placeholder="https://" inputmode="url"${ro}>
                </div>
              </div>
            </article>`)}
          ${rows.length ? "" : h`<div class="orpt-rows-empty">항목이 없습니다. 아래에서 첫 항목을 추가해 주세요.</div>`}
        </div>

        <datalist id="orptSites">
          <option value="쿠팡"></option><option value="네이버"></option><option value="11번가"></option>
          <option value="지마켓"></option><option value="문화상품권"></option><option value="오늘의집"></option>
        </datalist>

        <button class="btn btn-secondary btn-block mt-12" type="button" data-action="order-add-row" data-arg="${rep.id}"${editable ? "" : " disabled"}>${icon("plus")} 항목 추가</button>
        <div class="helper mt-8">합계금액은 <b>수량 × 단가 + 배송비</b>로 자동 계산됩니다. 직접 고친 값이 있으면 그 값이 우선합니다.</div>

        <div class="row gap-8 mt-16" style="flex-wrap:wrap">
          <span class="helper">내려받기 · 인쇄 · 제출은 위쪽 문서 막대에서 해요.</span>
        </div>
        ${editable
          ? h`<div class="mt-12"><button class="btn btn-ghost btn-sm text-danger" type="button" data-action="order-del-report" data-arg="${rep.id}">${icon("trash")} 이 보고서 삭제</button></div>`
          : ""}
      </section>`;
  }

  /* ── 예산 합산 · 집행 현황 ───────────────────────────────
     모든 행사 물품 주문 보고서(예산안)를 한 표로 합쳐 총 예산 대비 집행을 본다. */
  const P_STATUS = {
    draft: ["작성 중", "badge-neutral"],
    submitted: ["제출", "badge-info"],
    revision: ["보완 요청", "badge-warn"],
    approved: ["승인", "badge-ok"],
  };

  function summaryRows() {
    return store.orderReports().map((rep) => {
      const pr = rep.proposalId ? store.proposal(rep.proposalId) : null;
      return { rep, sum: store.orderReportTotal(rep), items: (rep.rows || []).length, proposal: pr };
    });
  }

  function summaryCsv(rows, total) {
    const cell = (v) => {
      const t = v == null ? "" : String(v);
      return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const spent = rows.reduce((n, x) => n + x.sum, 0);
    const lines = [`${store.state.budget?.year || new Date().getFullYear()}학년도 학생회 예산 합산`];
    lines.push(["행사 · 보고서", "연결 기획안", "품목 수", "총액(원)"].map(cell).join(","));
    rows.forEach((x) => lines.push([store.orderTitle(x.rep), x.proposal ? x.proposal.title : "미연결", x.items, x.sum].map(cell).join(",")));
    lines.push(["합계", "", rows.reduce((n, x) => n + x.items, 0), spent].map(cell).join(","));
    lines.push(["총 예산", "", "", total].map(cell).join(","));
    lines.push(["남은 잔액", "", "", total - spent].map(cell).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  function summaryView(editable) {
    const total = store.budgetTotal();
    const rows = summaryRows();
    const spent = rows.reduce((n, x) => n + x.sum, 0);
    const left = total - spent;
    const pct = total > 0 ? Math.round((spent / total) * 100) : 0;
    const items = rows.reduce((n, x) => n + x.items, 0);
    const linked = rows.filter((x) => x.proposal).length;
    return h`
      <div class="bud-sum-head">
        <div>
          <span class="badge badge-info">${store.state.budget?.year || new Date().getFullYear()}학년도 학생회 예산</span>
          <div class="bud-sum-sub">물품 주문 보고서 ${rows.length}건 · 품목 ${items}개 · 기획안 연결 ${linked}건</div>
        </div>
        <div class="row gap-6" style="flex-wrap:wrap">
          ${editable ? h`<button class="btn btn-secondary btn-sm" data-action="budget-edit-total">${icon("pen")} 총 예산 수정</button>` : ""}
          <button class="btn btn-secondary btn-sm" data-action="budget-summary-csv">${icon("download")} 합산표 CSV</button>
          <button class="btn btn-secondary btn-sm" data-action="budget-summary-print">${icon("file")} 인쇄 / PDF</button>
          <a class="btn btn-sm" href="#/dept/budget/workspace">${icon("sheet")} 예산안 작성</a>
        </div>
      </div>

      <section class="card card-pad bud-sum-top">
        <div class="bud-sum-stats">
          ${[["총 예산", total, "올해 학생회 예산"],
             ["누적 사용액", spent, `보고서 ${rows.length}건 합계`],
             ["남은 잔액", left, left < 0 ? "예산 초과" : `사용률 ${pct}%`]].map(([label, v, sub], i) => h`
            <div class="bud-sum-stat ${i === 2 && left < 0 ? "is-over" : ""}">
              <span class="l">${label}</span>
              <b>${U.won(v)}<small>원</small></b>
              <span class="s">${sub}</span>
            </div>`)}
        </div>
        <div class="bud-sum-bar-wrap">
          <div class="row gap-8" style="justify-content:space-between">
            <span class="bud-sum-bar-label">집행률</span>
            <span class="bud-sum-bar-pct" style="color:${pct > 100 ? "var(--danger)" : "var(--brand-700)"}">${pct}%</span>
          </div>
          <div class="bud-sum-bar"><span class="${pct > 100 ? "is-over" : ""}" style="width:${U.clamp(pct, 0, 100)}%"></span></div>
          <div class="bud-sum-bar-foot">
            <span>${U.won(spent)}원 사용</span>
            <span>${U.won(Math.max(0, total - spent))}원 남음</span>
          </div>
        </div>
      </section>

      <div class="sec-head mt-20">
        <div><h2>전체 행사 합산표</h2><div class="sec-sub">행사를 누르면 그 예산안으로 바로 이동합니다.</div></div>
        <span class="badge badge-neutral">${rows.length}건</span>
      </div>
      <div class="card table-wrap">
        <table class="table bud-sum-table">
          <thead><tr><th>행사 · 보고서</th><th>연결 기획안</th><th class="num">품목</th><th class="num">총액</th><th>상태</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((x) => {
              const [label, , tone] = orderStatusOf(x.rep);
              return h`
                <tr data-action="budget-open-report" data-arg="${x.rep.id}" style="cursor:pointer">
                  <td class="t-strong">${store.orderTitle(x.rep)}</td>
                  <td>${x.proposal ? x.proposal.title : h`<span class="faint">미연결</span>`}</td>
                  <td class="num">${x.items}</td>
                  <td class="num">${U.won(x.sum)}원</td>
                  <td><span class="badge ${tone}">${label}</span></td>
                </tr>`;
            }) : h`<tr><td colspan="5" style="padding:18px"><span class="faint">아직 작성한 예산안이 없어요.</span></td></tr>`}
          </tbody>
          <tfoot>
            <tr>
              <td class="t-strong">합계</td>
              <td></td>
              <td class="num">${items}</td>
              <td class="num t-strong">${U.won(spent)}원</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>`;
  }

  S.summaryRows = summaryRows;
  S.summaryCsv = summaryCsv;

  /* 예산 합산표 — 앱 화면을 통째로 인쇄하지 않고, 이 표 한 장만 A4 문서로 인쇄한다. */
  function summaryDocMarkup() {
    const total = store.budgetTotal();
    const rows = summaryRows();
    const spent = rows.reduce((n, x) => n + x.sum, 0);
    const items = rows.reduce((n, x) => n + x.items, 0);
    const year = store.state.budget?.year || new Date().getFullYear();
    const pct = total > 0 ? Math.round((spent / total) * 100) : 0;
    return h`
      <div class="bud-doc" id="budgetSummaryDoc">
        <div class="bud-doc-head">
          <div class="bud-doc-school">서울미술고등학교 학생회 · 총무부</div>
          <h1 class="bud-doc-title">${year}학년도 학생회 예산 합산표</h1>
          <div class="bud-doc-sub">물품 주문 보고서 ${rows.length}건 · 품목 ${items}개 · ${U.dateLabel(new Date(), true)} 기준</div>
        </div>
        <table class="bud-doc-sum">
          <thead><tr><th>총 예산</th><th>누적 사용액</th><th>남은 잔액</th><th>집행률</th></tr></thead>
          <tbody><tr>
            <td>${numText(total)}원</td>
            <td>${numText(spent)}원</td>
            <td>${numText(total - spent)}원</td>
            <td>${pct}%</td>
          </tr></tbody>
        </table>
        <table class="bud-doc-table">
          <thead><tr><th class="c" style="width:34px">no.</th><th>행사 · 보고서</th><th>연결 기획안</th><th class="num" style="width:46px">품목</th><th class="num" style="width:96px">총액(원)</th><th class="c" style="width:66px">상태</th></tr></thead>
          <tbody>
            ${rows.length
              ? rows.map((x, i) => {
                  const [label] = orderStatusOf(x.rep);
                  return h`<tr>
                    <td class="c">${i + 1}</td>
                    <td>${store.orderTitle(x.rep)}</td>
                    <td>${x.proposal ? x.proposal.title : "미연결"}</td>
                    <td class="num">${x.items}</td>
                    <td class="num">${numText(x.sum)}</td>
                    <td class="c">${label}</td>
                  </tr>`;
                })
              : h`<tr><td colspan="6" class="c">아직 작성한 예산안이 없습니다.</td></tr>`}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="3" class="c">합계</td>
              <td class="num">${items}</td>
              <td class="num">${numText(spent)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <div class="bud-doc-foot">서울미술고등학교 학생회 총무부</div>
      </div>`;
  }
  S.summaryDocMarkup = summaryDocMarkup;

  /* 집행 내역 — 실제로 남은 두 갈래를 한 목록으로 모은다.
     ① 따로 남긴 지출 기록(budget.expenses) ② 예산안(물품 주문 보고서)에 담긴 품목 */
  function expenseRows() {
    const out = [];
    (store.state.budget?.expenses || []).forEach((e) => {
      const ev = store.budgetEvent(e.eventId);
      out.push({
        date: e.date || "",
        event: ev?.name || "행사 미지정",
        label: e.label || "-",
        kind: e.receipt === false ? "지출 · 영수증 없음" : "지출 기록",
        by: store.user(e.byId)?.name || "-",
        amount: Number(e.amount) || 0,
      });
    });
    store.orderReports().forEach((rep) => {
      const stLabel = store.submissionStatus("order", store.orderStatus(rep))[0];
      const date = rep.submittedAt || rep.updatedAt || rep.createdAt || "";
      const items = rep.rows || [];
      const total = items.reduce((n, r) => n + store.orderRowTotal(r), 0);
      if (!items.length && !total) return;
      out.push({
        date,
        event: store.orderTitle(rep),
        label: `품목 ${items.length}건`,
        kind: `예산안 · ${stLabel}`,
        by: store.authorOf(rep).name || "총무부",
        amount: total,
      });
    });
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  S.budgetExpenseRows = expenseRows;

  /* 집행 내역 CSV — 엑셀에서 바로 열리도록 UTF-8 BOM · 쉼표 구분 · 숫자는 서식 없이. */
  function expenseCsv(rows) {
    const list = rows || expenseRows();
    const cell = (v) => {
      const t = v == null ? "" : String(v);
      return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const year = store.state.budget?.year || new Date().getFullYear();
    const lines = [`${year}학년도 학생회 집행 내역`];
    lines.push(["날짜", "행사", "내용", "구분", "담당", "금액(원)"].map(cell).join(","));
    list.forEach((r) => lines.push([r.date ? U.ymd(r.date) : "", r.event, r.label, r.kind, r.by, r.amount].map(cell).join(",")));
    lines.push(["합계", "", "", "", "", list.reduce((n, r) => n + r.amount, 0)].map(cell).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }
  S.budgetExpenseCsv = expenseCsv;

  /* 행사 목록이 아직 없는(빈 DB) 상태에서도 화면이 열리도록 항상 배열로 다룬다. */
  const eventsOf = () => (Array.isArray(store.state.budget?.events) ? store.state.budget.events : []);

  /* 예산 행사가 하나도 없을 때 — 예산안 작성으로 이어지는 빈 상태 안내 */
  function noEventCard(editable) {
    return h`<div class="card card-pad">${UI.empty(
      "wallet",
      "아직 예산 행사가 없어요",
      "물품 주문 보고서를 만들면 행사별 예산과 집행 내역이 여기에 함께 정리됩니다.",
      `<a class="btn btn-secondary" href="#/dept/budget/workspace">${icon("sheet")} 예산안 작성으로</a>`
    )}</div>`;
  }

  /* 결재 단계 — 작성 → 제출 → 검토 → 승인 */
  const ORDER_STEP = { draft: 0, submitted: 1, revision: 2, approved: 3 };
  const orderStep = (rep) => ORDER_STEP[store.orderStatus(rep)] ?? 0;

  /* 목록 · 상태 — 총무부 도구 “물품 주문 보고서 · 예산 작성”의 첫 화면.
     기획부 기획안과 같은 틀(dept.js 의 deptDocHead · deptDocRow)을 쓴다.
     한 줄을 누르면 그 보고서의 편집기(왼쪽) · 미리보기(오른쪽)가 열린다. */
  function orderList(editable) {
    const reps = store.orderReports();
    const total = reps.reduce((n, r) => n + store.orderReportTotal(r), 0);
    const n = (st2) => reps.filter((r) => store.orderStatus(r) === st2).length;
    /* 배지와 같은 낱말로 센다 */
    const label = (st2) => store.submissionStatus("order", st2)[0];
    return h`
      ${S.deptDocHead({
        badge: "물품 주문 보고서",
        title: "예산안 작성 · 결재",
        meta: `전체 ${reps.length}건 · ${label("draft")} ${n("draft")} · ${label("submitted")} ${n("submitted")} · ${label("approved")} ${n("approved")} · 합계 ${U.won(total)}원`,
        action: "order-add-report",
        actionLabel: "새 예산안",
        editable,
      })}
      <div class="card plan-list">
        ${reps.length
          ? reps.map((r) => {
              const st = store.orderStatus(r);
              const items = (r.rows || []).length;
              return S.deptDocRow({
                href: `#/dept/budget/${r.id}`,
                title: store.orderTitle(r),
                sub: [
                  items ? `품목 ${items}개` : "품목 없음",
                  `총액 ${U.won(store.orderReportTotal(r))}원`,
                  `${store.authorLine(r)}`,
                  r.updatedAt ? `${U.relative(r.updatedAt)} 수정` : "",
                ].filter(Boolean).join(" · "),
                badge: orderBadge(r),
                step: orderStep(r),
                openLabel: st === "approved" ? "보기" : items ? "이어 쓰기" : "작성하기",
                submit: editable && (st === "draft" || st === "revision") ? { action: "order-submit", arg: r.id, label: st === "revision" ? "다시 제출" : "제출" } : null,
              });
            })
          : UI.empty("sheet", "아직 예산안이 없어요", "“새 예산안”으로 첫 물품 주문 보고서를 만들어 보세요.")}
      </div>
      <div class="plan-quiet">
        <a href="#/dept/budget/workspace">예산안 작성</a><span class="dot-sep">·</span>
        <a href="#/dept/budget/summary">예산 합산 · 집행 현황</a>
      </div>`;
  }

  S.deptViews.budget = {
    render(tab, dept, { editable }) {
      const b = store.state.budget || (store.state.budget = {});
      const events = eventsOf();

      if (tab === "summary") return summaryView(editable);

      const selectedId = S.ui.budgetEventId || (events[0] && events[0].id) || null;
      const selected = (selectedId && store.budgetEvent(selectedId)) || events[0] || null;

      /* 목록 · 상태 — 예산안 목록(총무부 도구의 첫 번째 버튼) */
      if (tab === "workspace" || tab === "orders") return orderList(editable);

      /* 예산안 한 건 — 왼쪽 편집기 / 오른쪽 미리보기 */
      if (/^or/.test(tab)) {
        const selected = store.orderReport(tab);
        if (!selected) {
          return h`<div class="card card-pad">${UI.empty("sheet", "예산안을 찾을 수 없어요", "목록에서 다시 골라 주세요.", `<a class="btn btn-secondary" href="#/dept/budget/workspace">예산안 목록</a>`)}</div>`;
        }
        S.ui.orderReportId = selected.id;
        const proposals = store.state.planning.proposals;
        const sum = store.orderReportTotal(selected);
        const linked = selected.proposalId ? store.proposal(selected.proposalId) : null;
        const linkedBudget = linked?.linked?.budgetEventId
          ? store.budgetEvent(linked.linked.budgetEventId)
          : (events.find((e) => e.name === selected.eventName) || null);
        const pStatus = {
          draft: ["작성 중", "badge-neutral"],
          submitted: ["제출", "badge-info"],
          revision: ["보완 요청", "badge-warn"],
          approved: ["승인", "badge-ok"],
        };
        const reviewNotes = store.submissionNotes("order", selected.id);
        const st = store.orderStatus(selected);
        const canEdit = editable && st !== "approved";
        const stHint = {
          draft: "작성한 예산안을 선생님 결재함으로 보낼 수 있어요.",
          submitted: "선생님 검토를 기다리고 있어요. 승인 전까지는 고칠 수 있습니다.",
          revision: "수정 요청을 받았어요. 고친 뒤 다시 제출해 주세요.",
          approved: "승인된 예산안은 읽기 전용으로 보관됩니다.",
        }[st] || "";
        return h`
          <div class="bud-link">
            <div class="bud-link-main">
              <span class="bud-link-label">${icon("pen")} 연결 기획안</span>
              <select class="select" id="orProposal" ${canEdit ? "" : "disabled"} aria-label="이 보고서에 연결할 기획안">
                <option value="">— 연결 안 함 —</option>
                ${proposals.map((pr) => h`<option value="${pr.id}" ${selected.proposalId === pr.id ? "selected" : ""}>${pr.title} · ${(pStatus[pr.status] || [pr.status])[0]}</option>`)}
              </select>
            </div>
            ${linked ? h`
              <div class="bud-link-info" data-dept="${linked.deptId || ""}">
                <a class="bud-link-title" href="#/dept/planning/${linked.id}">${linked.title}</a>
                <span class="badge ${(pStatus[linked.status] || ["", "badge-neutral"])[1]}">${(pStatus[linked.status] || [linked.status])[0]}</span>
                <span class="bud-link-meta">${store.dept(linked.deptId)?.name || "기획부"} · ${U.dateLabel(linked.eventDate)} ${U.dday(linked.eventDate)}</span>
                <a class="sec-link" href="#/dept/planning/${linked.id}">기획안 보기 ${icon("chevronRight")}</a>
              </div>` : h`<p class="bud-link-empty">${icon("info")} 기획안을 고르면 행사명이 그 기획안 행사명으로 채워집니다. 채운 뒤에도 직접 고칠 수 있어요.</p>`}
            <p class="bud-link-note">${icon("pen")} 연결을 바꾸면 행사명도 새 기획안 행사명으로 다시 채워집니다.</p>
          </div>

          <div class="row gap-8 mb-12 pform-topbar" style="flex-wrap:wrap">
            <a class="sec-link" href="#/dept/budget/workspace">${icon("arrowLeft")} 예산안 목록</a>
            <span class="grow"></span>
            <span class="faint pform-author" style="font-size:11px">${icon("pen")} ${store.authorLine(selected)}</span>
            <span class="faint" style="font-size:11px">항목 ${selected.rows.length}개 · 총액 ${numText(sum)}원</span>
          </div>

          ${UI.docBar({
            badge: orderBadge(selected),
            hint: stHint ? h`<span class="doc-bar-hint">${icon(st === "approved" ? "lock" : "info")}<span>${stHint}</span></span>` : "",
            actions: h`
              <button class="btn btn-secondary btn-sm" data-action="order-csv" data-arg="${selected.id}">${icon("download")} 엑셀 (.xlsx)</button>
              <button class="btn btn-secondary btn-sm" data-action="order-print" data-arg="${selected.id}">${icon("file")} 인쇄 / PDF</button>
              ${canEdit && (st === "draft" || st === "revision")
                ? h`<button class="btn btn-sm" data-action="order-submit" data-arg="${selected.id}">${icon("send")} ${st === "revision" ? "다시 제출" : "선생님께 제출"}</button>`
                : ""}`,
          })}

          ${reviewNotes.length ? h`
            <section class="card card-pad mt-16">
              <div class="sec-head">
                <div><h2 style="font-size:13px">검토 의견</h2><div class="sec-sub">선생님·회장단이 이 예산안에 남긴 의견입니다.</div></div>
                <span class="badge badge-neutral">${reviewNotes.length}</span>
              </div>
              <div class="stack-12">
                ${reviewNotes.map((n) => h`
                  <div class="fb-mini">
                    <div class="row gap-6" style="flex-wrap:wrap"><b>${store.user(n.byId)?.name || "회장단"}</b><span class="faint">${n.at ? U.relative(n.at) : ""}</span></div>
                    <p>${n.text}</p>
                  </div>`)}
              </div>
            </section>` : ""}

          <div class="srep-layout">
            ${orderEditor(selected, canEdit)}
            <div class="srep-preview orpt-preview">
              ${orderDoc(selected)}
              <p class="orpt-scroll-hint">표는 손가락으로 옆으로 밀어서 볼 수 있어요.</p>
              <p class="pform-hint">${icon("info")}실제 엑셀 서식과 같은 A4 한 장입니다. “인쇄 / PDF 저장”을 누르면 이 문서만 인쇄되고, CSV는 엑셀에서 그대로 열립니다.</p>
            </div>
          </div>

          <section class="card card-pad mt-16 bud-summary">
            <div class="sec-head">
              <div><h2>예산</h2><div class="sec-sub">${linkedBudget ? linkedBudget.name + " 예산에 이 보고서를 묶어 봅니다." : "연결된 행사 예산이 없어 전체 예산 현황을 보여 드려요."}</div></div>
              <a class="sec-link" href="#/dept/budget/summary">예산 합산 보기 ${icon("chevronRight")}</a>
            </div>
            ${linkedBudget ? (() => {
              const t = totals(linkedBudget);
              return h`
                <div class="bud-stats">
                  <div class="bud-stat"><span class="l">배정</span><b>${U.won(linkedBudget.allocated)}<small>원</small></b></div>
                  <div class="bud-stat"><span class="l">집행</span><b>${U.won(t.spent)}<small>원</small></b></div>
                  <div class="bud-stat"><span class="l">남은 금액</span><b class="${t.left < 0 ? "is-over" : ""}">${U.won(t.left)}<small>원</small></b></div>
                  <div class="bud-stat"><span class="l">이 보고서 총액</span><b>${U.won(sum)}<small>원</small></b></div>
                </div>
                <div class="mt-12">${UI.bar(U.pct(t.spent, linkedBudget.allocated), t.over ? "bar-danger" : "")}</div>
                <div class="helper mt-8">집행 ${U.pct(t.spent, linkedBudget.allocated)}% · 이 보고서 총액은 배정의 ${U.pct(sum, linkedBudget.allocated)}%</div>`; })()
              : (events.length ? h`<div class="bud-mini-list">${events.map((e) => { const t = totals(e); return h`
                  <div class="bud-mini-row">
                    <span class="n">${e.name}</span>
                    <span class="faint">${U.dateLabel(e.date)}</span>
                    <span class="v">${U.won(t.spent)} / ${U.won(e.allocated)}원</span>
                    <span class="w">${UI.bar(U.pct(t.spent, e.allocated), t.over ? "bar-danger" : "")}</span>
                  </div>`; })}</div>`
                : h`<p class="bud-link-empty">${icon("info")} 아직 배정된 행사 예산이 없어요. 행사를 추가하면 이 보고서를 행사 예산과 묶어 볼 수 있습니다. <a class="sec-link" href="#/dept/budget/workspace">예산안 작성</a></p>`)}
          </section>`;
      }

      if (tab === "expenses") {
        const rows = expenseRows();
        const sum = rows.reduce((n, r) => n + r.amount, 0);
        return h`
          <div class="bud-sum-head">
            <div>
              <span class="badge badge-info">집행 내역</span>
              <div class="bud-sum-sub">${rows.length}건 · 합계 ${U.won(sum)}원</div>
            </div>
            <div class="row gap-6" style="flex-wrap:wrap">
              <button class="btn btn-secondary btn-sm" data-action="budget-export" ${rows.length ? "" : "disabled"}>${icon("download")} 내보내기</button>
              <a class="btn btn-sm" href="#/dept/budget/summary">${icon("chart")} 예산 합산</a>
            </div>
          </div>
          <div class="card exp-card">
            ${rows.length
              ? rows.map((r) => h`
                <div class="list-row exp-row">
                  <div class="main">
                    <div class="title">${r.event}</div>
                    <div class="sub">${r.label}</div>
                  </div>
                  <div class="exp-end">
                    <b class="exp-amt">${UI.money(r.amount)}</b>
                    <span class="faint">${U.dateLabel(r.date)} · ${r.kind}</span>
                  </div>
                </div>`)
              : h`<div class="card-pad" style="padding:18px"><span class="faint">아직 남긴 집행 기록이 없어요. 예산안에 품목을 담으면 날짜·행사·금액별로 여기에 모입니다.</span></div>`}
            ${rows.length ? h`<div class="exp-foot"><span>합계</span><b>${UI.money(sum)}</b></div>` : ""}
          </div>
          <div class="callout mt-16">${icon("info")}<div>예산안(물품 주문 보고서)의 품목과 따로 남긴 지출 기록을 날짜순으로 모은 목록입니다. 인쇄가 필요하면 <a class="sec-link" href="#/dept/budget/summary">예산 합산</a>에서 인쇄 / PDF를 쓰세요.</div></div>
        `;
      }

      if (tab === "event") {
        if (!selected) return h`${noEventCard(editable)}`;
        const t = totals(selected);
        const items = selected.items || [];
        return h`
          <div class="chip-row mt-16">
            ${events.map((e) => h`
              <button class="chip ${e.id === selected.id ? "is-active" : ""}" data-action="budget-select" data-arg="${e.id}">
                ${e.name}<span class="count">${U.pct(store.eventSpent(e), e.allocated)}%</span>
              </button>`)}
          </div>

          <div class="split-main mt-16">
            <section class="card">
              <div class="card-head">
                <div>
                  <h2 class="section-title">${selected.name} 예산안</h2>
                  <div class="section-desc">${U.dateLabel(selected.date)} · 배정 ${U.won(selected.allocated)}원</div>
                </div>
                ${t.over ? h`<span class="badge badge-danger">예산 초과</span>` : h`<span class="badge badge-ok">예산 내</span>`}
              </div>
              <div class="card-body">
                <div class="item-editor">
                  <div class="item-row head">
                    <span>항목</span><span>단가</span><span>수량</span><span class="amt">합계</span><span></span>
                  </div>
                  ${items.map((i) => h`
                    <div class="item-row">
                      <span style="font-size:12.5px">${i.label}</span>
                      <span class="faint" style="font-size:12px">${U.won(i.unit)}원</span>
                      <span class="faint" style="font-size:12px">${i.qty}</span>
                      <span class="amt">${U.won(store.itemAmount(i))}원</span>
                      <span class="row gap-4">
                        <button class="btn-icon" style="width:24px;height:24px" data-action="budget-toggle" data-arg="${selected.id}|${i.id}" title="${i.spent ? "집행 취소" : "집행 완료"}" ${editable ? "" : "disabled"}>
                          ${i.spent ? icon("checkCircle") : icon("check")}
                        </button>
                        <button class="btn-icon del" data-action="budget-del" data-arg="${selected.id}|${i.id}" title="삭제" ${editable ? "" : "disabled"}>${icon("trash")}</button>
                      </span>
                    </div>`)}
                  <div class="item-total">
                    <span>항목 합계 <span class="faint">(집행 ${U.won(t.spent)}원)</span></span>
                    <span class="v">${U.won(t.planned)}원</span>
                  </div>
                </div>

                <div class="add-item mt-16">
                  <div class="kicker">항목 추가</div>
                  <div class="add-item-row">
                    <input class="input" id="biLabel" placeholder="예: 응원 도구" style="flex:1.4">
                    <input class="input" id="biUnit" inputmode="numeric" placeholder="단가" style="width:100px">
                    <input class="input" id="biQty" inputmode="numeric" placeholder="수량" style="width:70px">
                    <button class="btn btn-secondary" data-action="budget-add" data-arg="${selected.id}" ${editable ? "" : "disabled"}>추가</button>
                  </div>
                </div>
              </div>
            </section>

            <div class="stack-16">
              <section class="card card-pad">
                <div class="kicker">예산 요약</div>
                <div class="stack-16 mt-8">
                  ${UI.kv("배정", U.won(selected.allocated) + "원")}
                  ${UI.kv("계획 합계", U.won(t.planned) + "원")}
                  ${UI.kv("집행 완료", U.won(t.spent) + "원")}
                  ${UI.kv("남은 금액", U.won(t.left) + "원")}
                </div>
                <div class="mt-12">${UI.bar(U.pct(t.spent, selected.allocated), "bar-ok")}</div>
                <div class="helper mt-8">집행 ${U.pct(t.spent, selected.allocated)}% · 계획 기준 ${U.pct(t.planned, selected.allocated)}%</div>
              </section>
              <div class="callout ${t.over ? "callout-warn" : ""}">${icon(t.over ? "alert" : "info")}<div>${t.over ? "계획 합계가 배정 예산을 초과했습니다. 항목을 조정하거나 총무부에 증액을 요청하세요." : "집행 체크는 영수증을 받은 뒤 눌러 주세요. 체크한 항목만 집행액에 반영됩니다."}</div></div>
              <section class="card card-pad">
                <div class="kicker">연결</div>
                <div class="row gap-8 mt-8" style="flex-wrap:wrap">
                  <a class="link-chip" href="#/dept/planning">${icon("pen")} 기획서</a>
                  <a class="link-chip" href="#/dept/arts">${icon("palette")} 포스터</a>
                  <a class="link-chip" href="#/archive">${icon("folder")} 영수증</a>
                </div>
              </section>
            </div>
          </div>
        `;
      }

      return h`
        <div class="sec-head">
          <div><h2>행사별 예산</h2><div class="sec-sub">배정 · 집행 · 잔액을 행사 단위로 관리합니다.</div></div>
          <button class="btn btn-secondary btn-sm" data-action="budget-add-event">${icon("plus")} 행사 추가</button>
        </div>
        <div class="card table-wrap">
          <table class="table">
            <thead><tr><th>행사</th><th>날짜</th><th class="num">배정</th><th class="num">집행</th><th class="num">잔액</th><th style="width:160px">진행률</th></tr></thead>
            <tbody>
              ${events.length ? events.map((e) => {
                const t = totals(e);
                return h`
                  <tr data-action="budget-select" data-arg="${e.id}" style="cursor:pointer">
                    <td class="t-strong">${e.name}</td>
                    <td>${U.dateLabel(e.date)}</td>
                    <td class="num">${U.won(e.allocated)}원</td>
                    <td class="num">${U.won(t.spent)}원</td>
                    <td class="num" style="color:${t.left < 0 ? "var(--danger)" : "var(--ink-2)"}">${U.won(t.left)}원</td>
                    <td><div class="row gap-8">${UI.bar(U.pct(t.spent, e.allocated), t.over ? "bar-danger" : "")}<span class="faint" style="font-size:11px;width:32px">${U.pct(t.spent, e.allocated)}%</span></div></td>
                  </tr>`;
              }) : h`<tr><td colspan="6" style="padding:20px">${UI.empty(
                "wallet",
                "아직 행사 예산이 없어요",
                "물품 주문 보고서를 만들면 행사별 배정·집행·잔액이 여기에 표로 정리됩니다.",
                `<a class="btn btn-secondary" href="#/dept/budget/workspace">${icon("sheet")} 예산안 작성으로</a>`
              )}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
    },
  };
})();
