/* ============================================================
   SGMS v2 — 홈 화면에 추가(PWA 설치) 안내

   · 이미 홈 화면 앱(standalone · minimal-ui · 전체화면)으로 열었으면 아무것도 띄우지 않는다.
   · 브라우저로 처음 들어온 기기에는 안내 모달을 한 번 띄우되, [웹으로 먼저 둘러보기]로
     언제든 닫고 급식·시간표를 그대로 쓸 수 있다(강제 차단 없음 · 다시 띄우지 않음).
   · 카톡 등 인앱 브라우저로 들어오면 «매 방문 한 번» 바로 띄운다(2026-12-14).
     인앱에서는 홈 화면 추가 자체가 안 되므로, 웹에서 예전에 닫아 둔 기록이 있어도 보여 준다.
     로그인 전(welcome · login) 화면에서도 띄우고, 승인 대기(pending)만 비켜 준다.
     인앱에서 닫은 것은 이번 방문에만 유효하다(기기에 닫음 기록을 남기지 않는다) —
     그 기록이 남으면 Safari·Chrome으로 옮겨 간 첫 방문에서 안내가 사라지기 때문("웹으로 옮겨가도 그럼").
   · 맨 위에는 늘 「왜 설치해야 하나요?」 — 웹 50% / 앱 100% 비교 한 장(2026-12-13).
     "왜 해야 하는지 모르겠다"는 말에 답하도록, 환경별 안내보다 먼저 이유를 보여 준다.
   · 그 아래는 아이폰과 안드로이드를 완전히 갈라 놓는다(2026-12-13).
       안드로이드에는 「Safari」라는 말이 한 번도 나오지 않는다.
       ① 안드로이드 인앱(카톡·인스타·네이버·라인)
          → 오른쪽 위 ⋮ → 다른 브라우저로 열기 / Chrome으로 열기
          → 못 찾으면 [📋 앱 주소 복사하기] → Chrome 주소창에 붙여넣기 → Chrome에서 앱 설치
       ② 안드로이드 브라우저(Chrome·삼성 인터넷)
          → beforeinstallprompt 가 있으면 [📲 바로 앱 설치하기] 원클릭
          → 없으면 Chrome ⋮ → 앱 설치 / 삼성 인터넷 ≡ → 현재 페이지 추가 → 홈 화면
       ③ 아이폰·아이패드 인앱(카톡 등)
          → 아이폰 카톡: 맨 아래 오른쪽 ⋯ → Safari로 열기
          → 아이패드 카톡: 맨 아래 오른쪽 두 번째 □↑ → Safari로 열기
          → 못 찾으면 [📋 앱 주소 복사하기] → Safari 주소창에 붙여넣기 → 3단계
       ④ 아이폰·아이패드 Safari → 공유(□↑) → 홈 화면에 추가 → 추가 3단계
   · 예시 그림에는 「예시 그림 · 눌러도 열리지 않아요」 표찰을 붙여 진짜 버튼으로 오해하지 않게 한다.
   · 닫은 뒤에도 로그인 화면 · 안내(가이드) · 계정 메뉴에서 다시 열 수 있다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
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

  /* 태블릿 — 아이패드는 카톡 버튼 자리가 아이폰과 다르고, 안드로이드 태블릿은 폰과 같다. */
  function isIpad() {
    return /iPad/.test(ua()) || (/Macintosh/.test(ua()) && navigator.maxTouchPoints > 1);
  }

  /* 안드로이드 브라우저 이름 — 삼성 인터넷은 메뉴가 오른쪽 '아래'(≡)에 있어서 안내가 다르다. */
  function androidBrowser() {
    if (/SamsungBrowser/i.test(ua())) return "samsung";
    if (/Chrome\//i.test(ua())) return "chrome";
    return "browser";
  }

  /* 인앱 브라우저 — 안에서는 홈 화면 추가·알림이 되지 않는다. 브라우저로 옮겨야 한다. */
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

  /* 인앱에서 나가야 할 브라우저 이름 — 아이폰은 Safari, 안드로이드는 Chrome(삼성 인터넷).
     안내 문구는 전부 이 함수를 거쳐 쓴다(안드로이드 화면에 Safari 가 새지 않게). */
  function outBrowser() {
    if (isIos()) return "Safari";
    return androidBrowser() === "samsung" ? "삼성 인터넷" : "Chrome";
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

  /* ── 「왜 설치해야 하나요?」 — 모달 맨 위 ───────────────────
     2026-12-13: "왜 해야 하는지도 모르겠고, 웹으로 보면 기능을 50%만 쓸 수 있어요,
     앱을 설치하면 알람부터 모든 기능을 쓸 수 있어요 이러면서 이유를 나타내 달라"는 요청.
     빽빽한 글 대신 두 줄 비교(웹 50% · 앱 100%)로 한눈에 읽히게 한다. */
  function whyHtml() {
    return `<div class="ig-why">
      <div class="ig-why-head">왜 설치해야 하나요?</div>
      <div class="ig-why-row is-web">
        <span class="ig-why-ic">${ic("globe")}</span>
        <span class="ig-why-b"><b>웹으로 보면</b> 알림이 오지 않고, 매번 주소를 찾아 열어요</span>
        <span class="ig-why-pct">50%</span>
      </div>
      <div class="ig-why-row is-app">
        <span class="ig-why-ic">${ic("bell")}</span>
        <span class="ig-why-b"><b>앱으로 설치하면</b> 급식·공지·메시지 알림부터 아이콘 눌러 바로 실행까지</span>
        <span class="ig-why-pct">100%</span>
      </div>
    </div>`;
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

  /* 번호가 붙은 3단계 목록 — [제목 / 설명 / 그림] 세 덩이로 받는다. */
  function stepsHtml(steps) {
    return `<div class="ig-illwrap">
      <div class="ig-ill-cap"><span class="ig-ill-tag">예시 그림</span>아래 그림은 실제 화면을 그린 예시예요 · 눌러도 반응하지 않아요</div>
      <ol class="ig-steps">
        ${steps.map((s, i) => `<li>
          <span class="ig-n">${i + 1}</span>
          <div class="ig-step">
            <div class="ig-step-t">${s.t}</div>
            ${s.s ? `<div class="ig-step-s">${s.s}</div>` : ""}
            ${s.fig ? `<div class="ig-fig" data-action="install-ill-tap">${s.fig}</div>` : ""}
          </div>
        </li>`).join("")}
      </ol>
    </div>`;
  }

  /* ── 아이폰·아이패드 Safari 3단계 ─────────────────────────── */
  function iosStepsHtml() {
    return stepsHtml([
      {
        t: `화면 아래(또는 위)의 <b>공유 버튼</b>을 눌러요`,
        s: `네모 위로 화살표가 뚫린 모양(<b>□↑</b>)이에요.`,
        fig: `<div class="ig-fig-share">
            <span class="ig-share-hi">${ic("upload")}</span>
            <span class="ig-share-cap">공유 버튼</span>
          </div>`,
      },
      {
        t: `목록에서 <b>홈 화면에 추가</b>를 골라요`,
        s: `목록을 조금 내리면 나와요.`,
        fig: `<div class="ig-fig-list">
            <span class="ig-row">${ic("star")} 즐겨찾기에 추가</span>
            <span class="ig-row is-hi">${ic("plus")} 홈 화면에 추가</span>
            <span class="ig-row">${ic("bookmark")} 책갈피에 추가</span>
          </div>`,
      },
      {
        t: `오른쪽 위 <b>추가</b>를 누르면 끝!`,
        s: `홈 화면의 <b>서미고+</b> 아이콘으로 열면 앱처럼 떠요.`,
        fig: `<div class="ig-fig-dialog"><span>취소</span><b class="is-hi">추가</b></div>`,
      },
    ]);
  }

  /* ── 카톡 인앱(아이폰·아이패드) 한 장 ────────────────────────
     맨 아래 오른쪽 ⋯(아이폰)와 오른쪽 두 번째 □↑(아이패드)를 함께 그린다. */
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

  /* 인앱에서 Safari로 나가는 길 — 기기마다 버튼 자리가 달라서
     "오른쪽 위(또는 아래) ⋯" 처럼 둘 다 되는 것처럼 쓰면 아무도 못 찾는다(2026-12-12 제보). */
  function iosWaysHtml() {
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

  /* ── 안드로이드 인앱(카톡·인스타·네이버·라인) 한 장 ───────────
     안드로이드 인앱 브라우저의 메뉴는 Safari 가 아니라 오른쪽 위 ⋮ 다.
     ⋮ 를 눌러 펼친 메뉴에서 「다른 브라우저로 열기」를 고르는 화면을 그대로 그린다.
     맨 아래 ◁ ○ □ 는 안드로이드 폰의 시스템 버튼이라 이 그림만 보고도 안드로이드임이 보인다. */
  function androidInappMockHtml() {
    return `<div class="ig-an" aria-hidden="true">
      <div class="ig-an-top">
        <span class="ig-an-lock">${ic("lock")}</span>
        <span class="ig-url">andyham0531.github.io/SGMS/v2</span>
        <span class="ig-an-hit">⋮</span>
      </div>
      <div class="ig-an-menu">
        <span class="ig-row">새로고침</span>
        <span class="ig-row is-hi">다른 브라우저로 열기</span>
        <span class="ig-row">설정</span>
      </div>
      <div class="ig-an-page"><i></i><i></i><i></i></div>
      <div class="ig-an-nav"><b>◁</b><b>○</b><b>□</b></div>
    </div>`;
  }

  /* 안드로이드 카톡에서 브라우저로 나가는 길 — 폰은 ⋮, 태블릿·삼성 폰은 메뉴 이름이 다를 수 있다. */
  function androidWaysHtml() {
    return `<div class="ig-ways">
      <div class="ig-way">
        <span class="ig-way-tag">안드로이드 카톡</span>
        <span class="ig-way-b">오른쪽 위 <b class="ig-key">⋮</b>를 눌러요 → <b>다른 브라우저로 열기</b>(또는 <b>Chrome으로 열기</b>)</span>
      </div>
      <div class="ig-way">
        <span class="ig-way-tag">못 찾겠으면</span>
        <span class="ig-way-b">아래 <b>[📋 앱 주소 복사하기]</b>를 누르고 <b>Chrome 앱</b>을 직접 열어 주소창에 붙여넣어요. 그러면 지금 화면 그대로 Chrome에서 열려요.</span>
      </div>
    </div>`;
  }

  /* 안드로이드 브라우저 메뉴(Chrome) — 설치 프롬프트가 없을 때.
     오른쪽 위 ⋮ 를 눌러 「앱 설치」를 고르는 화면. */
  function androidMenuMockHtml() {
    return `<div class="ig-an" aria-hidden="true">
      <div class="ig-an-top">
        <span class="ig-an-lock">${ic("lock")}</span>
        <span class="ig-url">andyham0531.github.io/SGMS/v2</span>
        <span class="ig-an-hit">⋮</span>
      </div>
      <div class="ig-an-menu">
        <span class="ig-row">새 탭</span>
        <span class="ig-row is-hi">${ic("download")} 앱 설치</span>
        <span class="ig-row">설정</span>
      </div>
      <div class="ig-an-page"><i></i><i></i><i></i></div>
      <div class="ig-an-nav"><b>◁</b><b>○</b><b>□</b></div>
    </div>`;
  }

  /* 크롬 주소창에 붙여넣는 장면 — 복사한 주소를 붙여넣는 칸을 점선으로 짚는다. */
  function androidPasteMockHtml() {
    return `<div class="ig-an" aria-hidden="true">
      <div class="ig-an-top">
        <span class="ig-an-lock">${ic("lock")}</span>
        <span class="ig-an-paste">andyham0531.github.io/SGMS/v2</span>
        <span class="ig-an-pill">붙여넣기</span>
      </div>
      <div class="ig-an-page"><i></i><i></i><i></i></div>
      <div class="ig-an-nav"><b>◁</b><b>○</b><b>□</b></div>
    </div>`;
  }

  /* 삼성 인터넷 — 메뉴(≡)가 오른쪽 '아래'에 있어서 크롬과 그림이 다르다. */
  function samsungMockHtml() {
    return `<div class="ig-an" aria-hidden="true">
      <div class="ig-an-top">
        <span class="ig-url">andyham0531.github.io/SGMS/v2</span>
      </div>
      <div class="ig-an-page"><i></i><i></i><i></i></div>
      <div class="ig-an-bot">
        <b>‹</b><b>›</b><b>⌂</b>
        <span class="ig-an-hit is-bot">≡</span>
      </div>
      <div class="ig-an-menu is-bot">
        <span class="ig-row is-hi">${ic("plus")} 현재 페이지 추가</span>
        <span class="ig-row">북마크</span>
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

  function copyBtn() {
    return `<div class="ig-cta">
      <button type="button" class="btn btn-block btn-lg" data-action="install-copy-url">📋 앱 주소 복사하기</button>
    </div>`;
  }

  /* ── 모달 본문 — 환경마다 다른 한 장 ─────────────────────── */
  function bodyHtml() {
    const p = platform();

    if (p === "installed") {
      return `<div class="ig-body">
        ${leadHtml("checkCircle", "홈 화면 앱으로 열고 있어요",
          "주소창 없이 뜨는 이 화면이 홈 화면에 추가된 앱이에요. 알림은 <b>내 정보</b>에서 켤 수 있어요.")}
      </div>`;
    }

    /* ── ① 아이폰·아이패드 인앱(카톡 등) ─────────────────── */
    if (p === "inapp" && isIos()) {
      const name = inApp() || "카톡·인스타";
      return `<div class="ig-body">
        ${whyHtml()}
        ${leadHtml("alert", `${name} 안에서는 홈 화면 추가가 안 돼요`,
          `${name}에는 <b>홈 화면에 추가</b>가 없어요. <b>Safari로 옮긴 뒤</b> 추가하면 10초면 끝나요.`)}
        ${illWrap(inappMockHtml(),
          `맨 아래 오른쪽 <b>⋯</b>(아이폰)나 오른쪽 두 번째 <b>□↑</b>(아이패드)를 누르면 <b>Safari로 열기</b>가 나와요. 카톡 버전에 따라 오른쪽 끝이 <b>⋯</b> 대신 <b>□↑</b>일 수 있어요.`)}
        ${iosWaysHtml()}
        ${copyBtn()}
        <p class="ig-note">복사한 주소를 <b>Safari 주소창</b>에 붙여넣으면 바로 열려요.</p>
        <p class="ig-note">Safari로 옮긴 뒤에는 아래 3단계만 하면 돼요.</p>
        ${iosStepsHtml()}
      </div>`;
    }

    /* ── ② 안드로이드 인앱(카톡·인스타·네이버·라인) ───────────
       ★ 여기에는 Safari 라는 말이 한 번도 나오면 안 된다(2026-12-13 요청). */
    if (p === "inapp") {
      const name = inApp() || "카톡·인스타";
      const br = outBrowser();
      return `<div class="ig-body">
        ${whyHtml()}
        ${leadHtml("alert", `${name} 안에서는 홈 화면 추가가 안 돼요`,
          `${name}에는 <b>앱 설치</b>가 없어요. <b>${br}로 옮긴 뒤</b> 설치하면 10초면 끝나요.`)}
        ${stepsHtml([
          {
            t: `오른쪽 위 <b class="ig-key">⋮</b>를 눌러요`,
            s: `메뉴에서 <b>다른 브라우저로 열기</b>(또는 <b>Chrome으로 열기</b>)를 골라요.`,
            fig: androidInappMockHtml(),
          },
          {
            t: `안 보이면 <b>주소를 복사</b>해요`,
            s: `아래 <b>[📋 앱 주소 복사하기]</b>를 누르고 <b>${br} 앱</b>을 열어 주소창에 붙여넣어요.`,
            fig: androidPasteMockHtml(),
          },
          {
            t: `${br}에서 <b>앱 설치</b>를 눌러요`,
            s: `화면에 <b>[📲 바로 앱 설치하기]</b>가 보이면 그걸 누르면 끝이에요. 없으면 오른쪽 위 <b class="ig-key">⋮</b> → <b>앱 설치</b>를 골라요.`,
            fig: `<div class="ig-fig-list">
                <span class="ig-row">새 탭</span>
                <span class="ig-row is-hi">${ic("download")} 앱 설치</span>
                <span class="ig-row">설정</span>
              </div>`,
          },
        ])}
        ${copyBtn()}
        <p class="ig-note">복사한 주소를 <b>${br} 주소창</b>에 붙여넣으면 지금 화면 그대로 열려요.</p>
        <p class="ig-note">삼성 폰에서 「인터넷으로 열기」가 보이면 삼성 인터넷 <b>≡ → 현재 페이지 추가 → 홈 화면</b>을 골라 주세요.</p>
      </div>`;
    }

    /* ── ③ 안드로이드·PC 브라우저 — 원클릭 설치가 되는 경우 ───── */
    if (p === "prompt") {
      return `<div class="ig-body">
        ${whyHtml()}
        ${leadHtml("download", "한 번 누르면 홈 화면에 설치돼요",
          "설치하면 주소창 없이 앱처럼 열리고, 공지·메시지 알림도 받을 수 있어요.")}
        <div class="ig-cta">
          <button type="button" class="btn btn-block btn-lg" data-action="install-run">📲 바로 앱 설치하기</button>
        </div>
        <p class="ig-note">브라우저가 설치 창을 띄우면 <b>설치</b>를 눌러 주세요. 설치는 10초면 끝나요.</p>
        <p class="ig-note">${isAndroid()
          ? `설치 창이 안 뜨면 오른쪽 위 <b>⋮</b> → <b>앱 설치</b>를 눌러도 돼요.`
          : `설치 창이 안 뜨면 주소창 오른쪽의 <b>설치 아이콘</b>이나 <b>⋮</b> → <b>앱 설치</b>를 눌러 주세요.`}</p>
      </div>`;
    }

    /* ── ④ 아이폰·아이패드 Safari ─────────────────────────── */
    if (p === "ios") {
      return `<div class="ig-body">
        ${whyHtml()}
        ${leadHtml("plus", "Safari에서 3단계면 앱처럼 써요",
          "아이폰은 <b>Safari</b>에서 열어야 홈 화면에 추가할 수 있어요.")}
        ${iosStepsHtml()}
        <p class="ig-note">홈 화면에 추가한 앱은 Safari와 저장 공간이 따로라, 처음 한 번은 다시 로그인해야 해요.</p>
      </div>`;
    }

    /* ── ⑤ 안드로이드 브라우저 메뉴(설치 프롬프트 없음) ────────
       크롬과 삼성 인터넷은 메뉴 자리가 달라서 그림을 따로 보여 준다. */
    if (isAndroid()) {
      const samsung = androidBrowser() === "samsung";
      return `<div class="ig-body">
        ${whyHtml()}
        ${leadHtml("download", "브라우저 메뉴에서 앱 설치를 골라 주세요",
          samsung
            ? "오른쪽 아래 <b>≡</b> → <b>현재 페이지 추가</b> → <b>홈 화면</b>을 누르면 끝나요."
            : "오른쪽 위 <b>⋮</b> → <b>앱 설치</b>(또는 <b>홈 화면에 추가</b>)를 누르면 끝나요.")}
        ${samsung ? illWrap(samsungMockHtml(), "오른쪽 아래 <b>≡</b> → <b>현재 페이지 추가</b> → <b>홈 화면</b>을 고르면 돼요.")
          : illWrap(androidMenuMockHtml(), "오른쪽 위 <b>⋮</b> → <b>앱 설치</b>를 누르면 돼요.")}
        <div class="ig-ways">
          <div class="ig-way">
            <span class="ig-way-tag">${samsung ? "크롬을 쓴다면" : "삼성 인터넷을 쓴다면"}</span>
            <span class="ig-way-b">${samsung
              ? `크롬은 오른쪽 위 <b class="ig-key">⋮</b> → <b>앱 설치</b>예요.`
              : `삼성 인터넷은 오른쪽 아래 <b class="ig-key">≡</b> → <b>현재 페이지 추가</b> → <b>홈 화면</b>이에요.`}</span>
          </div>
        </div>
        <p class="ig-note">메뉴에 <b>앱 설치</b>가 보이지 않으면 Chrome 최신 버전에서 다시 열어 주세요.</p>
      </div>`;
    }

    /* ── ⑥ PC·기타 브라우저(파이어폭스·사파리 맥 등) ─────────── */
    return `<div class="ig-body">
      ${whyHtml()}
      ${leadHtml("download", "브라우저 메뉴에서 홈 화면에 추가를 골라 주세요",
        "오른쪽 위 <b>⋮</b>(또는 <b>⋯</b>) → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 누르면 끝나요.")}
      ${illWrap(`<div class="ig-fig ig-fig-window">
        <div class="ig-toolbar">
          <span class="ig-url">andyham0531.github.io/SGMS/v2</span>
          <span class="ig-dots is-hi" aria-hidden="true">⋯</span>
        </div>
        <div class="ig-fig-menu">
          <span class="ig-row">${ic("star")} 즐겨찾기</span>
          <span class="ig-row is-hi">${ic("download")} 앱 설치 · 홈 화면에 추가</span>
          <span class="ig-row">${ic("refresh")} 새로고침</span>
        </div>
      </div>`, "실제 브라우저 메뉴에서 <b>앱 설치 · 홈 화면에 추가</b>를 누르면 돼요.")}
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
    if (p === "installed") return "주소창 없이 뜨는 이 화면이 홈 화면에 추가된 앱이에요.";
    if (p === "inapp") {
      return isIos()
        ? "카톡 안에서는 바로 안 돼요 · Safari로 옮기면 10초면 끝나요."
        : `카톡 안에서는 바로 안 돼요 · ${outBrowser()}로 옮기면 10초면 끝나요.`;
    }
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
        /* 첫 버튼(주소 복사 · 바로 설치)에 포커스를 두면 그 버튼에 포커스 링이 두껍게 둘러
           "이미 눌린 것처럼" 보인다. 안내를 읽는 자리로 포커스만 옮긴다. */
        const box = wrap.querySelector(".modal");
        if (box) {
          box.setAttribute("tabindex", "-1");
          box.focus({ preventScroll: true });
        }
      },
    });
    entry.reason = reason;
    /* 어떤 방식으로 닫아도(스크림·X·버튼) '봤음'으로 남겨 다시 띄우지 않는다. */
    entry.onClose = () => {
      /* 닫음 기록은 브라우저용이다. 인앱에서 닫은 것은 «이번 방문»(asked)에만 유효하게 두어,
         카톡에서 닫고 Safari·Chrome으로 옮겨 간 첫 방문에서는 다시 안내가 뜨게 한다. */
      if (!inApp()) markDismissed();
      entry = null;
    };
    return entry;
  }

  function closeGuide() {
    if (entry && entry.close) entry.close();
  }

  /* ── 주소 복사 ─────────────────────────────────────────
     공유·메뉴 버튼을 못 찾아 막힌 사람의 마지막 길 — 복사한 주소를 주소창에 붙여넣으면 된다.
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
    const br = outBrowser();
    try {
      await writeClipboard(url);
      UI.toast(`주소를 복사했어요! ${br} 주소창에 붙여넣어 주세요`);
      return { ok: true, url };
    } catch (e) {
      UI.toast(`주소를 복사하지 못했어요 · 주소창에 ${url.replace(/^https?:\/\//, "")} 를 입력해 주세요`, "warn");
      return { ok: false, url };
    }
  }

  /* 예시 그림을 눌렀을 때 — 아이폰은 공유(□↑), 안드로이드는 오른쪽 위 ⋮. */
  function illTapMessage() {
    return isIos()
      ? "이건 예시 그림이에요 · 실제 화면의 공유(□↑) 버튼을 눌러 주세요"
      : "이건 예시 그림이에요 · 실제 화면의 오른쪽 위 ⋮ 메뉴를 눌러 주세요";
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

  /* ── 첫 방문 안내 ─────────────────────────────────────────
     2026-12-14 제보: "홈화면 설치하는거 카톡에서 들어가면 바로 뜨게 하는거 작동 안 해 · 그냥 쓸 수 있어".
     원인 둘 — ①로그인 전(welcome·login) 화면은 무조건 건너뛰었다 ②카톡에서도 닫음 기록이 있으면
     건너뛰었다. 인앱에서는 설치가 아예 안 되므로 둘 다 인앱에는 적용하지 않는다.
       인앱  : 매 방문 1회(asked) · 닫음 기록 무시 · welcome·login 포함 · pending 만 제외
       브라우저: 예전처럼 첫 방문 1회(닫음 기록이 없을 때) · 이제 welcome·login 에서도 띄운다
       둘 다  : 홈 화면 앱(standalone)이면 절대 안 띄우고, 다른 모달이 떠 있으면 비켜 준다. */
  function maybeFirstVisit() {
    if (asked) return false;
    if (isStandalone()) return false;       /* 설치한 앱으로 열었으면 절대 띄우지 않는다 */
    const app = !!inApp();
    if (!app && dismissed()) return false;  /* 브라우저는 닫았으면 다시 띄우지 않는다 */
    const route = S.router && S.router.parse ? S.router.parse() : null;
    if (route && route.name === "pending") return false;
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
    isIpad,
    isAndroid,
    androidBrowser,
    inApp,
    outBrowser,
    platform,
    canPrompt,
    openGuide,
    closeGuide,
    run,
    copyUrl,
    appUrl,
    illTapMessage,
    maybeFirstVisit,
    dismissed,
    markDismissed,
  };
})();
