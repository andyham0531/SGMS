/* ============================================================
   SGMS v2 — 홈 화면에 추가(PWA 설치) 10초 가이드

   · 이미 홈 화면 앱(standalone · minimal-ui · 전체화면)으로 열었으면 아무것도 띄우지 않는다.
   · 브라우저로 처음 들어온 기기에는 안내 모달을 한 번 띄우되, [웹으로 먼저 둘러보기]로
     언제든 닫고 급식·시간표를 그대로 쓸 수 있다(강제 차단 없음 · 다시 띄우지 않음).
   · 환경별 분기
       ① 카톡·인스타·네이버·페이스북·라인 인앱 브라우저 → ⋯ → Safari(기본 브라우저)로 열기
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

  /* ── 도해 ─────────────────────────────────────────────── */
  function iosStepsHtml() {
    return `<ol class="ig-steps">
      <li>
        <span class="ig-n">1</span>
        <div class="ig-step">
          <div class="ig-step-t">화면 아래(또는 위)의 <b>공유 버튼</b>을 눌러요</div>
          <div class="ig-step-s">네모 위로 화살표가 뚫린 모양이에요.</div>
          <div class="ig-fig ig-fig-share">
            <span class="ig-share-hi">${ic("upload")}</span>
            <span class="ig-share-cap">공유</span>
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
    </ol>`;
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
          `오른쪽 위(또는 아래) <b>⋯</b> → <b>Safari</b>(또는 기본 브라우저)로 열기를 먼저 눌러 주세요!`)}
        ${menuMockHtml([
          ["external", "Safari로 열기", true],
          ["copy", "링크 복사", false],
          ["refresh", "새로고침", false],
        ])}
        ${isIos()
          ? `<p class="ig-note">Safari로 옮긴 뒤 아래 순서대로 하면 10초면 끝나요.</p>${iosStepsHtml()}`
          : `<p class="ig-note">브라우저로 옮긴 뒤 오른쪽 위 메뉴에서 <b>앱 설치</b>(또는 <b>홈 화면에 추가</b>)를 골라 주세요.</p>`}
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
      ${menuMockHtml([
        ["star", "즐겨찾기", false],
        ["download", "앱 설치 · 홈 화면에 추가", true],
        ["refresh", "새로고침", false],
      ])}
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
    if (platform() === "installed") return "이미 앱으로 열고 있어요.";
    if (reason === "push") return "1분이면 끝나요 · 추가한 앱에서 알림을 켤 수 있어요.";
    return "10초면 끝나요 · 주소창 없이 열리고 알림도 받아요.";
  }

  function renderPanel() {
    if (!entry || !entry.wrap || !document.body.contains(entry.wrap)) return;
    const box = entry.wrap.querySelector(".ig-body");
    if (!box) return;
    box.outerHTML = bodyHtml();   /* .ig-body 가 최상위라 통째로 바꾼다 */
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
    });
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
    maybeFirstVisit,
    dismissed,
    markDismissed,
  };
})();
