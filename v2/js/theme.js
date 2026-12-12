/* ============================================================
   SGMS v2 — 화면 테마 (자동 · 항상 밝게 · 항상 어둡게)

   내 정보 → 화면 테마에서 고른 값을 이 기기에 저장하고(localStorage),
   실제로 화면에 적용되는 테마를 정한다.

     자동(기본)  기기의 다크 모드를 따라간다 — window.matchMedia
                 ('(prefers-color-scheme: dark)')를 구독해 두었다가
                 기기 설정이 바뀌면 새로고침 없이 바로 바뀐다.
                 아이폰·아이패드는 해가 지면 자동으로, 또는 제어 센터에서
                 바로 다크 모드를 켜고 끌 수 있다.
     항상 밝게   기기 설정과 상관없이 밝은 화면
     항상 어둡게 기기 설정과 상관없이 어두운 화면

   적용은 <html data-theme="dark|light"> + <body class="dark-mode"> 두 곳에
   표시한다. 첫 화면이 깜빡이지 않도록 같은 판단을 index.html 헤드의
   인라인 스크립트가 먼저 한 번 한다(이 모듈은 그 상태를 이어받아 맞춘다).

   학생회 공간(body.council-mode)은 고유의 '어두운 남색 액자 + 흰 카드'
   화면이라 화면 테마를 적용하지 않는다. 저장된 설정은 그대로 두고,
   학생 공간으로 돌아오면 다시 적용된다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const KEY = "sgms.theme";
  const MODES = ["auto", "light", "dark"];
  /* iOS 홈 화면 앱 · Safari 상태바 색 — 화면 위쪽 띠의 실제 색 */
  const THEME_COLOR = { light: "#32387A", dark: "#12151c", council: "#14183a" };
  const QUERY = "(prefers-color-scheme: dark)";

  function readPref() {
    try {
      const v = localStorage.getItem(KEY);
      return MODES.indexOf(v) >= 0 ? v : "auto";
    } catch (e) {
      return "auto";
    }
  }

  let pref = readPref();

  const mql = window.matchMedia ? window.matchMedia(QUERY) : null;
  function systemDark() {
    return !!(mql && mql.matches);
  }
  function councilOn() {
    return !!(document.body && document.body.classList.contains("council-mode"));
  }
  /* 저장값이 실제로 어떤 테마가 되는지 — 자동이면 기기 설정을 따른다 */
  function resolved(mode) {
    const p = mode || pref;
    return p === "auto" ? (systemDark() ? "dark" : "light") : p;
  }

  let applying = false;
  function apply() {
    if (applying) return;
    applying = true;
    try {
      const council = councilOn();
      const dark = resolved() === "dark" && !council;
      const root = document.documentElement;

      if (root.getAttribute("data-theme") !== (dark ? "dark" : "light")) {
        root.setAttribute("data-theme", dark ? "dark" : "light");
      }
      if (document.body) document.body.classList.toggle("dark-mode", dark);

      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        const color = council ? THEME_COLOR.council : dark ? THEME_COLOR.dark : THEME_COLOR.light;
        if (meta.getAttribute("content") !== color) meta.setAttribute("content", color);
      }
      return dark;
    } finally {
      applying = false;
    }
  }

  /* 고르기 — 저장하고 바로 적용. 화면을 다시 그리지 않아도 색은 즉시 바뀐다. */
  function set(mode) {
    pref = MODES.indexOf(mode) >= 0 ? mode : "auto";
    try {
      if (pref === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, pref);
    } catch (e) {
      /* 저장을 못 해도 이번 화면에는 적용한다 */
    }
    apply();
    return pref;
  }

  /* 기기 다크 모드가 켜지고 꺼질 때 — 자동일 때만 따라간다 */
  if (mql) {
    const onSystemChange = () => {
      if (pref === "auto") apply();
    };
    if (mql.addEventListener) mql.addEventListener("change", onSystemChange);
    else if (mql.addListener) mql.addListener(onSystemChange);
  }

  S.theme = {
    KEY,
    MODES,
    get: () => pref,
    resolved,
    systemDark,
    isDark: () => document.documentElement.getAttribute("data-theme") === "dark",
    set,
    apply,
  };

  /* 번들을 읽는 순간 이미 body 가 있으므로 첫 적용은 바로 한다. */
  apply();
})();
