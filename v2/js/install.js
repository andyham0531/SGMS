/* ============================================================
   SGMS v2 — 홈 화면에 추가(PWA 설치) 안내

   · 이미 홈 화면 앱(standalone · minimal-ui · 전체화면)으로 열었으면 아무것도 띄우지 않는다.
   · 그 밖에는 «새로 열 때마다» 한 번 띄운다(2026-12-14 사용자 확정: "사파리에서도 설치 안 했으면
     열 때마다 뜨게 바꿔줘"). 카톡 등 인앱도 같다 — 인앱에서는 홈 화면 추가 자체가 안 되므로
     거기서 닫았다고 다음 방문에 감추지 않는다.
     [웹으로 먼저 둘러보기]로 닫으면 «이번 방문»에만 다시 뜨지 않고(asked), 기기에 닫음 기록을
     남기지 않는다. 닫음 기록이 남으면 Safari·Chrome으로 옮겨 간 다음 방문에서 안내가 사라진다
     ("웹으로 옮겨가도 그럼"). 승인 대기(pending) 화면에서만 비켜 준다.
   · 맨 위에는 늘 「왜 설치해야 하나요?」 — 웹 50% / 앱 100% 비교 한 장(2026-12-13).
     "왜 해야 하는지 모르겠다"는 말에 답하도록, 환경별 안내보다 먼저 이유를 보여 준다.
   · 그 아래는 아이폰과 안드로이드를 완전히 갈라 놓는다(2026-12-13).
       안드로이드에는 「Safari」라는 말이 한 번도 나오지 않는다.
       ① 아이폰·아이패드 인앱(카톡 등) → 4단계
          1 [앱 주소 복사하기] → Safari에 붙여넣기  (아이콘 copy · 버튼이 1번 안에 있다)
          2 Safari에서 공유 버튼(□↑) 누르기 (아이콘 upload)
          3 맨 아래 더보기 ⋯ 누르기 (아이콘 more)
          4 아래 5번째 「홈 화면에 추가」 → 오른쪽 위 「추가」 (아이콘 plus)
       ② 아이폰·아이패드 Safari → 3단계(1번 주소 복사만 빼고 같다)
       ③ 안드로이드 인앱 → 1 ⋮ → 다른 브라우저로 열기 / 2 주소 복사 → Chrome 주소창 /
          3 바로 앱 설치하기(또는 Chrome ⋮ → 앱 설치 · 삼성 인터넷 ≡ → 현재 페이지 추가 → 홈 화면)
          — 표시는 모두 단색 라인 아이콘(moreVertical · copy · download)
       ④ 안드로이드 브라우저 → beforeinstallprompt 가 있으면 [바로 앱 설치하기] 원클릭,
          없으면 메뉴 안내(Chrome ⋮ → 앱 설치 · 삼성 인터넷 ≡ → 현재 페이지 추가 → 홈 화면)
       ⑤ PC·기타 브라우저 → ⋮ → 앱 설치 · 홈 화면에 추가
   · 2026-12-14: 예시 그림(도해)을 모두 걷어 냈다("예시그림빼고"). 흉내 낸 화면을 진짜 메뉴로
     보고 누르는 일(2026-12-12 제보)이 없도록, 번호·이모티콘·아이콘만으로 읽히는 목록으로 바꿨다.
     같은 말을 그림 설명·목록·하단 노트에 두세 번 되풀이하던 문장도 한 번씩만 남겼다.
   · 닫은 뒤에도 로그인 화면 · 안내(가이드) · 계정 메뉴에서 다시 열 수 있다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const UI = S.ui;
  const ic = (name) => (S.icon ? S.icon(name) : "");

  /* 닫음 기록 — 2026-12-14부터는 «안내를 감추는 데 쓰지 않는다».
     설치 안내는 설치 전이면 열 때마다 뜨고, 닫음은 이번 방문(asked)에만 유효하다.
     기록만 남겨 두면 나중에 「이미 안내를 본 적 있음」 표시로 쓸 수 있어 남겨 둔다. */
  const LS_DISMISSED = "smhs-plus.install-dismissed";

  let deferred = null;   // beforeinstallprompt 로 받아 둔 설치 프롬프트
  let asked = false;     // 이번 화면에서 설치 안내를 이미 띄웠는지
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

  /* ── 번호가 붙은 단계 목록 ─────────────────────────────────
     한 단계는 { ic: 아이콘 이름, t: 제목, s: 보충 한 줄, x: 버튼 같은 덧붙임 }으로 준다.
     예시 그림은 넣지 않는다 — 2026-12-14 "예시그림 빼고" 요청.
     표시는 앱의 단색 라인 아이콘(ic) 하나로 통일한다 — 컬러 이모티콘(📋 · 📤 · ➕ · 📲)은
     앱의 다른 아이콘과 결이 달라 튀었다(2026-12-14 "색없는 깔끔한거로" 요청).
     화면에 실제로 있는 기호를 가리키는 단계는 그 모양의 아이콘을 쓴다:
     더보기 ⋯ = more · 안드로이드 메뉴 ⋮ = moreVertical · 삼성 인터넷 ≡ = menu. */
  function stepsHtml(steps) {
    return `<ol class="ig-steps">
      ${steps.map((s, i) => `<li>
        <span class="ig-n">${i + 1}</span>
        <div class="ig-step">
          <div class="ig-step-h">
            ${s.ic ? `<span class="ig-si" aria-hidden="true">${ic(s.ic)}</span>` : ""}
            <span class="ig-step-t">${s.t}</span>
          </div>
          ${s.s ? `<div class="ig-step-s">${s.s}</div>` : ""}
          ${s.x || ""}
        </div>
      </li>`).join("")}
    </ol>`;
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

  /* [앱 주소 복사하기] — 공유·메뉴 버튼을 못 찾아 막힌 사람의 마지막 길.
     compact=true 면 단계 목록 안(1번)에 들어가는 작은 버튼이 된다. */
  function copyBtn(compact) {
    return `<div class="ig-cta${compact ? " is-in" : ""}">
      <button type="button" class="btn btn-block${compact ? "" : " btn-lg"}" data-action="install-copy-url">${ic("copy")} 앱 주소 복사하기</button>
    </div>`;
  }

  /* 아이폰·아이패드 Safari의 3단계 — 인앱 4단계에서 1번(주소 복사)만 뺀 같은 흐름이다.
     두 화면이 어긋나지 않도록 한 곳에서 만든다. */
  function safariSteps() {
    return [
      {
        ic: "upload",
        t: `<b>Safari에서 공유 버튼</b> 누르기`,
        s: `주소창 옆(아래)의 네모 위로 화살표 <b>□↑</b> 모양이에요.`,
      },
      {
        ic: "more",
        t: `맨 아래 <b>더보기</b> 누르기`,
        s: `공유 목록을 조금 내리면 맨 끝에 있어요.`,
      },
      {
        ic: "plus",
        t: `아래 <b>5번째</b>에 <b>「홈 화면에 추가」</b> 누르기`,
        s: `고른 뒤 오른쪽 위 <b>추가</b>를 누르면 끝이에요.`,
      },
    ];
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

    /* ── ① 아이폰·아이패드 인앱(카톡 등) — 4단계 ─────────────── */
    if (p === "inapp" && isIos()) {
      return `<div class="ig-body">
        ${whyHtml()}
        <p class="ig-note">카톡 맨 아래 <b>⋯</b> (아이패드는 오른쪽 두 번째 <b>□↑</b>) → <b>Safari로 열기</b>로 바로 옮겨도 돼요.</p>
        ${stepsHtml([
          {
            ic: "copy",
            t: `<b>앱 주소 복사하기</b> → <b>Safari</b>에 붙여넣기`,
            s: `아래 버튼으로 주소를 복사하고, <b>Safari 앱</b>을 열어 주소창에 붙여넣어요.`,
            x: copyBtn(true),
          },
        ].concat(safariSteps()))}
      </div>`;
    }

    /* ── ② 아이폰·아이패드 Safari — 3단계 ───────────────────── */
    if (p === "ios") {
      return `<div class="ig-body">
        ${whyHtml()}
        ${stepsHtml(safariSteps())}
        <p class="ig-note">홈 화면에 추가한 앱은 Safari와 저장 공간이 따로라, 처음 한 번은 다시 로그인해야 해요.</p>
      </div>`;
    }

    /* ── ③ 안드로이드 인앱(카톡·인스타·네이버·라인) — 3단계 ──────
       ★ 여기에는 Safari 라는 말이 한 번도 나오면 안 된다(2026-12-13 요청). */
    if (p === "inapp") {
      const br = outBrowser();
      return `<div class="ig-body">
        ${whyHtml()}
        ${stepsHtml([
          {
            ic: "moreVertical",
            t: `오른쪽 위 <b>메뉴</b> → <b>다른 브라우저로 열기</b>`,
            s: `메뉴에 <b>Chrome으로 열기</b>로 적혀 있어도 같아요.`,
          },
          {
            ic: "copy",
            t: `안 보이면 <b>앱 주소 복사하기</b> → <b>${br}</b> 주소창에 붙여넣기`,
            s: `아래 버튼으로 주소를 복사해요.`,
            x: copyBtn(true),
          },
          {
            ic: "download",
            t: `<b>바로 앱 설치하기</b> 누르기`,
            s: `없으면 오른쪽 위 ⋮ → <b>앱 설치</b>. 삼성 인터넷은 ≡ → <b>현재 페이지 추가</b> → <b>홈 화면</b>이에요.`,
          },
        ])}
      </div>`;
    }

    /* ── ④ 안드로이드·PC 브라우저 — 원클릭 설치가 되는 경우 ───── */
    if (p === "prompt") {
      return `<div class="ig-body">
        ${whyHtml()}
        <div class="ig-cta">
          <button type="button" class="btn btn-block btn-lg" data-action="install-run">${ic("download")} 바로 앱 설치하기</button>
        </div>
        <p class="ig-note">브라우저가 설치 창을 띄우면 <b>설치</b>를 눌러 주세요. ${isAndroid()
          ? `설치 창이 안 뜨면 오른쪽 위 ⋮ → <b>앱 설치</b>를 눌러도 돼요.`
          : `설치 창이 안 뜨면 주소창 오른쪽의 <b>설치 아이콘</b>이나 ⋮ → <b>앱 설치</b>를 눌러 주세요.`}</p>
      </div>`;
    }

    /* ── ⑤ 안드로이드 브라우저 메뉴(설치 프롬프트 없음) ──────────
       크롬은 오른쪽 위 ⋮, 삼성 인터넷은 오른쪽 아래 ≡ — 메뉴 자리가 달라 순서를 바꾼다. */
    if (isAndroid()) {
      const samsung = androidBrowser() === "samsung";
      return `<div class="ig-body">
        ${whyHtml()}
        ${stepsHtml(samsung ? [
          {
            ic: "menu",
            t: `오른쪽 아래 <b>메뉴</b> 누르기`,
          },
          {
            ic: "plus",
            t: `<b>현재 페이지 추가</b> → <b>홈 화면</b> 누르기`,
            s: `마지막에 <b>추가</b>를 누르면 홈 화면에 아이콘이 생겨요.`,
          },
        ] : [
          {
            ic: "moreVertical",
            t: `오른쪽 위 <b>메뉴</b> → <b>앱 설치</b>`,
            s: `<b>「홈 화면에 추가」</b>로 적혀 있어도 같은 기능이에요.`,
          },
          {
            ic: "download",
            t: `설치 창에서 <b>설치</b> 누르기`,
            s: `10초면 끝나고, 홈 화면 아이콘으로 앱처럼 열려요.`,
          },
        ])}
        <p class="ig-note">${samsung
          ? `크롬은 오른쪽 위 ⋮ → <b>앱 설치</b>예요.`
          : `삼성 인터넷은 오른쪽 아래 ≡ → <b>현재 페이지 추가</b> → <b>홈 화면</b>이에요.`}</p>
      </div>`;
    }

    /* ── ⑥ PC·기타 브라우저(파이어폭스·사파리 맥 등) ─────────── */
    return `<div class="ig-body">
      ${whyHtml()}
      ${stepsHtml([
        {
          ic: "moreVertical",
          t: `오른쪽 위 <b>메뉴</b> 누르기`,
          s: `⋮ 또는 ⋯ 모양이에요.`,
        },
        {
          ic: "plus",
          t: `<b>앱 설치</b> 또는 <b>홈 화면에 추가</b> 누르기`,
          s: `10초면 끝나고, 아이콘을 눌러 앱처럼 열 수 있어요.`,
        },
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
    const p = platform();
    if (p === "installed") return "주소창 없이 뜨는 이 화면이 홈 화면에 추가된 앱이에요.";
    if (p === "inapp") {
      /* 제목 아래 한 줄이 «왜 여기서는 안 되는지»를 맡는다 — 본문에서 같은 말을 또 하지 않는다. */
      const name = inApp() || "카톡";
      return isIos()
        ? `${name} 안에서는 바로 안 돼요 · Safari로 옮기면 10초면 끝나요.`
        : `${name} 안에서는 바로 안 돼요 · ${outBrowser()}로 옮기면 10초면 끝나요.`;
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
    /* 어떤 방식으로 닫아도(스크림·X·버튼) 이번 방문에만 유효하다 — 기기에 닫음 기록을 남기지
       않는다. 설치하지 않았으면 다음에 앱을 열 때 다시 안내가 뜬다(2026-12-14 확정). */
    entry.onClose = () => {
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

  /* 예전 도해를 눌렀을 때 쓰던 안내 — 지금은 그림이 없지만, app.js 의
     install-ill-tap 동작이 남아 있어 함수는 그대로 둔다. */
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

  /* ── 설치 안내 띄우기 ─────────────────────────────────────
     2026-12-14 제보 ①: "홈화면 설치하는거 카톡에서 들어가면 바로 뜨게 하는거 작동 안 해 ·
     그냥 쓸 수 있어" → 로그인 전(welcome·login) 화면에서도, 닫음 기록이 있어도 인앱은 띄웠다.
     2026-12-14 확정 ②: "사파리에서도 설치 안 했으면 열 때마다 뜨게 바꿔줘"
     → 인앱이든 Safari·Chrome이든, 홈 화면 앱으로 열기 전(!isStandalone)이면 새로 열 때마다
       한 번 띄운다. 닫음은 이번 방문(asked)에만 유효하고 기기에 기록을 남기지 않는다.
       비켜 주는 때 : 홈 화면 앱으로 연 창 · 승인 대기(pending) · 다른 모달이 이미 떠 있을 때. */
  function maybeFirstVisit() {
    if (asked) return false;                /* 이번 방문에 이미 띄웠다 */
    if (isStandalone()) return false;       /* 설치한 앱으로 열었으면 절대 띄우지 않는다 */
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
      markDismissed();   /* 설치됨 표시 — 이제는 창을 여는 조건으로 쓰지 않는다 */
      closeGuide();
      UI.toast("홈 화면에 추가했어요 · 아이콘으로 열면 앱처럼 떠요");
    });
    /* 이미 홈 화면 앱으로 열린 창이면 설치 안내를 예약하지 않는다. */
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
