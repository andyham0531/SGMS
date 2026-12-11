/* ============================================================
   SGMS v2 — 홈 화면에 추가(PWA 설치) 10초 가이드

   · 이미 홈 화면 앱(standalone · minimal-ui · 전체화면)으로 열었으면 아무것도 띄우지 않는다.
   · 브라우저로 처음 들어온 기기에는 안내 모달을 한 번 띄우되, [웹으로 먼저 둘러보기]로
     언제든 닫고 급식·시간표를 그대로 쓸 수 있다(강제 차단 없음 · 다시 띄우지 않음).
   · 환경별 분기
       ① 카톡·인스타·네이버·페이스북·라인 인앱 브라우저 → 아래 ⋯ 또는 □↑ → Safari로 열기
          · 아이폰 카톡: 맨 아래 오른쪽 ⋯ → 다른 브라우저로 열기 / Safari로 열기
          · 아이패드 카톡: 맨 아래 오른쪽 두 번째 □↑ → Safari로 열기
          · 못 찾겠으면 [📋 앱 주소 복사하기] → Safari 주소창에 붙여넣기
       ② iOS Safari → 공유(□↑) → 홈 화면에 추가 → 추가 3단계 도해
       ③ Android·PC 크롬·엣지(beforeinstallprompt) → [바로 앱 설치하기] 원클릭
          (설치 프롬프트가 없는 브라우저는 메뉴 한 줄 안내)
   · 닫은 뒤에도 로그인 화면 · 안내(가이드) · 계정 메뉴에서 다시 열 수 있다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const ic = (name) => (S.icon ? S.icon(name) : "");

  const LS_DISMISSED = "smhs-plus.install-dismissed";

  let deferred = null;   // beforeinstallprompt 로 받아 둔 설치 프롬프트
  let asked = false;     // 이번 화면에서 첫 방문 안내를 이미 띄웠는지
  let entry = null;      // 열려 있는 안내 모달

  /* ── 환경 판별 ─────────────────────────────────────────── */
  function ua() {
    return navigator.userAgent || "";
  }

  /* 홈 화면 앱으로 열린 창 — display-mode(안드로이드·PC) 또는 navigator.standalone(아이폰).
     하나라도 참이면 '이미 설치한 앱'이므로 안내를 절대 띄우지 않는다. */
  function isStandalone() {
    const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
    return (
      mq("(display-mode: standalone)") ||
      mq("(display-mode: minimal-ui)") ||
      mq("(display-mode: fullscreen)") ||
      mq("(display-mode: window-controls-overlay)") ||
      navigator.standalone === true
    );
  }

  function isIos() {
    return (
      /iPad|iPhone|iPod/.test(ua()) ||
      (/Macintosh/.test(ua()) && navigator.maxTouchPoints > 1)
    );
  }

  function isAndroid() {
    return /Android/i.test(ua());
  }

  /* 인앱 브라우저 — 안에서는 홈 화면 추가·알림이 되지 않는다. Safari로 옮겨야 한다. */
  const INAPP = [
    [/KAKAOTALK/i, "카카오톡"],
    [/Instagram/i, "인스타그램"],
    [/NAVER/i, "네이버"],
    [/FBAN|FBAV|FB_IAB|FBIOS/i, "페이스북"],
    [/\bLine\//i, "라인"],
  ];

  function inApp() {
    const s = ua();
    for (let i = 0; i < INAPP.length; i += 1) {
      if (INAPP[i][0].test(s)) return INAPP[i][1];
    }
    return "";
  }

  /* installed · inapp · prompt(원클릭 설치 가능) · ios · menu(브라우저 메뉴 안내) */
  function platform() {
    if (isStandalone()) return "installed";
    if (inApp()) return "inapp";
    if (deferred) return "prompt";
    if (isIos()) return "ios";
    return "menu";
  }

  function canPrompt() {
    return !!deferred;
  }

  /* ── 닫음 기록 ─────────────────────────────────────────── */
  function dismissed() {
    try {
      return localStorage.getItem(LS_DISMISSED) === "1";
    } catch (e) {
      return false;
    }
  }

  function markDismissed() {
    try {
      localStorage.setItem(LS_DISMISSED, "1");
    } catch (e) {
      /* 시크릿 모드 — 이번 화면에서만 기억한다 */
    }
  }

  /* ── 도해 ───────────────────────────────────────────────
     예시 그림은 눌러도 아무 일이 없는 설명용 그림이다(2026-12-12 제보: 인앱 안내 도해를
     진짜 메뉴로 보고 눌렀는데 아무것도 안 열려 "버튼이 하나도 안 눌린다"고 느꼈다).
     그래서 ①점선 테두리 + 회색 톤 + 「예시 그림」 표찰 ②누르면 설명 토스트를 둔다. */
  function illWrap(inner, foot) {
    return `<div class="ig-ill" data-action="install-ill-tap">
      <div class="ig-ill-cap"><span class="ig-ill-tag">예시 그림</span>눌러도 열리지 않아요</div>
      ${inner}
      ${foot ? `<div class="ig-ill-foot">${foot}</div>` : ""}
    </div>`;
  }

  function iosStepsHtml() {
    return `<div class="ig-illwrap">
      <div class="ig-ill-cap"><span class="ig-ill-tag">예시 그림</span>아래 그림은 실제 화면을 그린 예시예요 · 눌러도 반응하지 않아요</div>
      <ol class="ig-steps">
      <li>
        <span class="ig-n">1</span>
        <div class="ig-step">
          <div class="ig-step-t">화면 아래(또는 위)의 <b>공유 버튼</b>을 눌러요</div>
          <div class="ig-step-s">네모 위로 화살표가 뚫린 모양(<b>□↑</b>)이에요.</div>
          <div class="ig-fig ig-fig-share">
            <span class="ig-share-hi">${ic("upload")}</span>
            <span class="ig-share-cap">공유 버튼</span>
          </div>
        </div>
      </li>
      <li>
        <span class="ig-n">2</span>
        <div class="ig-step">
          <div class="ig-step-t">목록에서 <b>홈 화면에 추가</b>를 골라요</div>
          <div class="ig-step-s">목록을 조금 내리면 나와요.</div>
          <div class="ig-fig ig-fig-list">
            <span class="ig-row">${ic("star")} 즐겨찾기에 추가</span>
            <span class="ig-row is-hi">${ic("plus")} 홈 화면에 추가</span>
            <span class="ig-row">${ic("bookmark")} 책갈피에 추가</span>
          </div>
        </div>
      </li>
      <li>
        <span class="ig-n">3</span>
        <div class="ig-step">
          <div class="ig-step-t">오른쪽 위 <b>추가</b>를 누르면 끝!</div>
          <div class="ig-step-s">홈 화면의 <b>서미고+</b> 아이콘으로 열면 앱처럼 떠요.</div>
          <div class="ig-fig ig-fig-dialog"><span>취소</span><b class="is-hi">추가</b></div>
        </div>
      </li>
      </ol>
    </div>`;
  }

  /* 카톡 인앱 브라우저 한 장 — 맨 아래 오른쪽 ⋯(아이폰)와 오른쪽 두 번째 □↑(아이패드)를 함께 그린다. */
  function inappMockHtml() {
    return `<div class="ig-kk" aria-hidden="true">
      <div class="ig-kk-top">
        <span class="ig-url">andyham0531.github.io/SGMS/v2</span>
        <span class="ig-kk-text">가</span>
      </div>
      <div class="ig-kk-page"><i></i><i></i><i></i></div>
      <div class="ig-kk-bar">
        <span class="ig-kk-ic">‹</span>
        <span class="ig-kk-ic">›</span>
        <span class="ig-kk-ic">↻</span>
        <span class="ig-kk-slot">
          <span class="ig-kk-share is-hit">${ic("upload")}</span>
          <span class="ig-kk-tag">아이패드</span>
        </span>
        <span class="ig-kk-slot">
          <span class="ig-kk-dots is-hit">⋯</span>
          <span class="ig-kk-tag">아이폰</span>
        </span>
      </div>
    </div>`;
  }

  /* 인앱 브라우저에서 Safari로 나가는 세 가지 길 — 기기마다 버튼 자리가 달라서
     "오른쪽 위(또는 아래) ⋯" 처럼 둘 다 되는 것처럼 쓰면 아무도 못 찾는다(2026-12-12 제보).
     기기 이름을 붙여 한 줄씩, 누를 버튼 이름까지 그대로 적는다. */
  function waysHtml() {
    return `<div class="ig-ways">
      <div class="ig-way">
        <span class="ig-way-tag">아이폰 카톡</span>
        <span class="ig-way-b">화면 <b>맨 아래 오른쪽</b>의 <b class="ig-key">⋯</b>(점 세 개)를 눌러요 → <b>다른 브라우저로 열기</b> 또는 <b>Safari로 열기</b></span>
      </div>
      <div class="ig-way">
        <span class="ig-way-tag">아이패드 카톡</span>
        <span class="ig-way-b">화면 <b>맨 아래 오른쪽 두 번째</b>의 <b class="ig-key">□↑</b>(공유 버튼)를 눌러요 → <b>Safari로 열기</b></span>
      </div>
      <div class="ig-way">
        <span class="ig-way-tag">못 찾겠으면</span>
        <span class="ig-way-b">아래 <b>[📋 앱 주소 복사하기]</b>를 누르고 <b>Safari 앱</b>을 직접 열어 주소창에 붙여넣어요. 그다음 Safari에서 <b class="ig-key">□↑</b> → <b>홈 화면에 추가</b>를 고르면 끝이에요.</span>
      </div>
    </div>`;
  }

  function menuMockHtml(items) {
    return `<div class="ig-fig ig-fig-window">
      <div class="ig-toolbar">
        <span class="ig-url">andyham0531.github.io/SGMS/v2</span>
        <span class="ig-dots is-hi" aria-hidden="true">⋯</span>
      </div>
      <div class="ig-fig-menu">
        ${items.map(([iconName, text, hi]) => `<span class="ig-row${hi ? " is-hi" : ""}">${ic(iconName)} ${text}</span>`).join("")}
      </div>
    </div>`;
  }

  function leadHtml(iconName, title, sub) {
    return `<div class="ig-lead">
      <span class="ig-lead-ic">${ic(iconName)}</span>
      <div>
        <div class="ig-lead-t">${title}</div>
        <div class="ig-lead-s">${sub}</div>
      </div>
    </div>`;
  }

  /* ── 모달 본문 — 환경마다 다른 한 장 ─────────────────────── */
  function bodyHtml() {
    const p = platform();

    if (p === "installed") {
      return `<div class="ig-body">
        ${leadHtml("checkCircle", "이미 홈 화면 앱으로 열고 있어요",
          "주소창 없이 뜨는 이 화면이 홈 화면에 추가된 앱이에요. 잠금화면 알림도 이 앱에서 와요.")}
      </div>`;
    }

    if (p === "inapp") {
      const name = inApp() || "카톡·인스타";
      return `<div class="ig-body">
        ${leadHtml("alert", name + " 안에서는 홈 화면 추가가 안 돼요",
          `카톡에는 <b>홈 화면에 추가</b>가 없어요. <b>Safari로 옮긴 뒤</b> 추가해야 해요.`)}
        ${illWrap(inappMockHtml(),
          `맨 아래 오른쪽 <b>⋯</b>(아이폰)나 오른쪽 두 번째 <b>□↑</b>(아이패드)를 누르면 <b>Safari로 열기</b>가 나와요. 카톡 버전에 따라 오른쪽 끝이 <b>⋯</b> 대신 <b>□↑</b>일 수 있어요.`)}
        ${waysHtml()}
        <div class="ig-cta">
          <button type="button" class="btn btn-block btn-lg" data-action="install-copy-url">📋 앱 주소 복사하기</button>
        </div>
        <p class="ig-note">복사한 주소를 <b>Safari 주소창</b>에 붙여넣으면 바로 열려요.</p>
        ${isIos()
          ? `<p class="ig-note">Safari로 옮긴 뒤에는 아래 3단계만 하면 돼요.</p>${iosStepsHtml()}`
          : `<p class="ig-note">안드로이드 카톡은 오른쪽 위 <b>⋮</b> → <b>다른 브라우저로 열기</b>예요. 브라우저로 옮긴 뒤 메뉴에서 <b>앱 설치</b>(또는 <b>홈 화면에 추가</b>)를 골라 주세요.</p>`}
      </div>`;
    }

    if (p === "prompt") {
      return `<div class="ig-body">
        ${leadHtml("download", "한 번 누르면 홈 화면에 설치돼요",
          "설치하면 주소창 없이 앱처럼 열리고, 공지·메시지 알림도 받을 수 있어요.")}
        <div class="ig-cta">
          <button type="button" class="btn btn-block btn-lg" data-action="install-run">📲 바로 앱 설치하기</button>
        </div>
        <p class="ig-note">브라우저가 설치 창을 띄우면 <b>설치</b>를 눌러 주세요. 설치는 10초면 끝나요.</p>
      </div>`;
    }

    if (p === "ios") {
      return `<div class="ig-body">
        ${leadHtml("plus", "홈 화면에 추가하면 앱처럼 열려요",
          "아이폰은 <b>Safari</b>에서 열어야 해요. 아래 3단계면 끝나요.")}
        ${iosStepsHtml()}
        <p class="ig-note">홈 화면에 추가한 앱은 Safari와 저장 공간이 따로라, 처음 한 번은 다시 로그인해야 해요.</p>
      </div>`;
    }

    /* menu — 설치 프롬프트가 없는 브라우저(파이어폭스·사파리 맥 등) */
    return `<div class="ig-body">
      ${leadHtml("download", "브라우저 메뉴에서 홈 화면에 추가를 골라 주세요",
        isAndroid()
          ? "오른쪽 위 <b>⋮</b> → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 누르면 끝나요."
          : "오른쪽 위 <b>⋮</b>(또는 <b>⋯</b>) → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 누르면 끝나요.")}
      ${illWrap(menuMockHtml([
        ["star", "즐겨찾기", false],
        ["download", "앱 설치 · 홈 화면에 추가", true],
        ["refresh", "새로고침", false],
      ]), "실제 브라우저 메뉴에서 <b>앱 설치 · 홈 화면에 추가</b>를 누르면 돼요.")}
      <p class="ig-note">메뉴에 <b>앱 설치</b>가 보이지 않으면 크롬·엣지 최신 버전에서 열어 주세요.</p>
    </div>`;
  }

  /* ── 열기 / 다시 그리기 ─────────────────────────────────── */
  function titleOf(reason) {
    if (platform() === "installed") return "홈 화면 앱";
    if (reason === "push") return "알림은 홈 화면 앱에서만 와요";
    return "홈 화면에 추가";
  }

  function descOf(reason) {
    const p = platform();
    if (p === "installed") return "이미 앱으로 열고 있어요.";
    if (p === "inapp") return "카톡 안에서는 바로 안 돼요 · Safari로 옮기면 10초면 끝나요.";
    if (reason === "push") return "1분이면 끝나요 · 추가한 앱에서 알림을 켤 수 있어요.";
    return "10초면 끝나요 · 주소창 없이 열리고 알림도 받아요.";
  }

  function renderPanel() {
    if (!entry || !entry.wrap || !document.body.contains(entry.wrap)) return;
    const box = entry.wrap.querySelector(".ig-body");
    if (box) box.outerHTML = bodyHtml();   /* .ig-body 가 최상위라 통째로 바꾼다 */
    /* 제목·설명도 환경에 맞춰 다시 적는다(처음엔 인앱이었는데 설치 프롬프트가 늦게 오는 경우 등). */
    const t = entry.wrap.querySelector(".modal-title");
    if (t) t.textContent = titleOf(entry.reason);
    const d = entry.wrap.querySelector(".modal-desc");
    if (d) d.textContent = descOf(entry.reason);
  }

  function openGuide(opts = {}) {
    if (entry && entry.wrap && document.body.contains(entry.wrap)) {
      renderPanel();
      return entry;
    }
    const first = !!opts.firstVisit;
    const reason = opts.reason || "";
    entry = UI.modal({
      title: titleOf(reason),
      desc: descOf(reason),
      className: "modal-install",
      body: bodyHtml(),
      footer: `<button type="button" class="btn btn-secondary btn-block" data-modal-close="1">${
        first ? "웹으로 먼저 둘러보기" : "닫기"
      }</button>`,
      /* 본문 첫 버튼(앱 주소 복사)으로 포커스가 가면 브라우저가 그 자리까지 스크롤해
         안내가 중간부터 열린다 — 처음에 보여 줄 것은 제목·안내 첫 줄이므로 위로 돌린다. */
      onMount(wrap) {
        const body = wrap.querySelector(".modal-body");
        if (body) body.scrollTop = 0;
      },
    });
    entry.reason = reason;
    /* 어떤 방식으로 닫아도(스크림·X·버튼) '봤음'으로 남겨 다시 띄우지 않는다. */
    entry.onClose = () => {
      markDismissed();
      entry = null;
    };
    return entry;
  }

  function closeGuide() {
    if (entry && entry.close) entry.close();
  }

  /* ── 주소 복사 ─────────────────────────────────────────
     공유 버튼을 못 찾아 막힌 사람의 마지막 길 — 복사한 주소를 Safari 주소창에 붙여넣으면 된다.
     카톡 웹뷰처럼 navigator.clipboard 가 없는 곳을 위해 textarea + execCommand 로 한 번 더 시도한다. */
  function appUrl() {
    const href = String((window.location && window.location.href) || "").split("#")[0];
    return href || "https://andyham0531.github.io/SGMS/v2/";
  }

  function legacyCopy(text) {
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        const ok = document.execCommand("copy");
        ta.remove();
        ok ? resolve() : reject(new Error("copy-failed"));
      } catch (e) {
        reject(e);
      }
    });
  }

  function writeClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    }
    return legacyCopy(text);
  }

  async function copyUrl() {
    const url = appUrl();
    try {
      await writeClipboard(url);
      UI.toast("주소를 복사했어요! Safari 주소창에 붙여넣어 주세요");
      return { ok: true, url };
    } catch (e) {
      UI.toast("주소를 복사하지 못했어요 · 주소창에 " + url.replace(/^https?:\/\//, "") + " 를 입력해 주세요", "warn");
      return { ok: false, url };
    }
  }

  /* ── 원클릭 설치 ───────────────────────────────────────── */
  async function run() {
    if (!deferred) {
      /* 프롬프트가 사라졌으면 메뉴 안내로 바꿔 보여 준다. */
      renderPanel();
      return { ok: false, code: "no-prompt" };
    }
    const ev = deferred;
    deferred = null;
    try {
      ev.prompt();
      const choice = await ev.userChoice;
      if (choice && choice.outcome === "accepted") {
        markDismissed();
        closeGuide();
        UI.toast("홈 화면에 추가하는 중이에요 · 잠시 뒤 아이콘이 생겨요");
        return { ok: true, outcome: "accepted" };
      }
      UI.toast("설치를 취소했어요 · 나중에 다시 열어 설치할 수 있어요", "warn");
      renderPanel();
      return { ok: false, code: "dismissed", outcome: "dismissed" };
    } catch (e) {
      renderPanel();
      return { ok: false, code: "prompt-failed", message: (e && e.message) || String(e) };
    }
  }

  /* ── 첫 방문 안내 ───────────────────────────────────────── */
  function maybeFirstVisit() {
    if (asked) return false;
    if (isStandalone()) return false;       /* 설치한 앱으로 열었으면 절대 띄우지 않는다 */
    if (dismissed()) return false;
    const route = S.router && S.router.parse ? S.router.parse() : null;
    if (route && ["login", "welcome", "pending"].includes(route.name)) return false;
    if (UI.isModalOpen && UI.isModalOpen()) return false;
    asked = true;
    openGuide({ firstVisit: true });
    return true;
  }

  /* ── beforeinstallprompt · appinstalled ─────────────────── */
  function bind() {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferred = e;
      renderPanel();   /* 안내를 보고 있는 중이면 [바로 앱 설치하기]가 바로 나타난다 */
    });
    window.addEventListener("appinstalled", () => {
      deferred = null;
      markDismissed();
      closeGuide();
      UI.toast("홈 화면에 추가했어요 · 아이콘으로 열면 앱처럼 떠요");
    });
    /* 이미 홈 화면 앱으로 열린 창이면 첫 방문 안내를 예약하지 않는다. */
    if (isStandalone()) asked = true;
  }

  bind();

  S.install = {
    isStandalone,
    isIos,
    isAndroid,
    inApp,
    platform,
    canPrompt,
    openGuide,
    closeGuide,
    run,
    copyUrl,
    appUrl,
    maybeFirstVisit,
    dismissed,
    markDismissed,
  };
})();
