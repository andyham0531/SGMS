/* ============================================================
   SGMS v2 — UI primitives
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const h = U.html;
  const icon = S.icon;

  const UI = (S.ui = {});
  const modalStack = [];
  let openMenuEl = null;
  let openMenuAnchor = null;

  /* ── 아바타 ───────────────────────────────────────────── */
  UI.avatar = function (person, size = "", extra = "") {
    const name = typeof person === "string" ? person : person?.name || "?";
    const key = typeof person === "string" ? person : person?.id || name;
    return h`<span class="avatar ${size} ${extra}" style="${U.raw(U.avatarStyle(key))}" aria-hidden="true">${U.initial(name)}</span>`;
  };

  UI.avatarStack = function (people, max = 3, size = "avatar-xs") {
    const shown = people.slice(0, max);
    const rest = people.length - shown.length;
    return h`<span class="avatar-stack">${shown.map((p) => UI.avatar(p, size))}${
      rest > 0 ? h`<span class="avatar ${size}" style="background:var(--surface-3);color:var(--gray-70)">+${rest}</span>` : ""
    }</span>`;
  };

  /* ── 부서 표식 ────────────────────────────────────────── */
  UI.deptChip = function (dept, opts = {}) {
    if (!dept) return "";
    return h`<span class="badge badge-dept ${opts.large ? "badge-lg" : ""}" data-dept="${dept.id}"><span class="dot"></span>${dept.name}</span>`;
  };

  UI.deptDot = (dept) => h`<span class="dept-dot" data-dept="${dept.id}" style="--dc:${dept.color}"></span>`;

  /* ── 머리글 ───────────────────────────────────────────── */
  UI.pageHead = function ({ eyebrow, title, sub, actions, dept }) {
    return h`
      <div class="page-head">
        <div class="page-head-main" ${dept ? h`data-dept="${dept}"` : ""}>
          ${eyebrow ? h`<div class="page-eyebrow"><span class="dot"></span>${eyebrow}</div>` : ""}
          <h1 class="page-title">${title}</h1>
          ${sub ? h`<p class="page-sub">${sub}</p>` : ""}
        </div>
        ${actions ? h`<div class="page-head-actions">${actions}</div>` : ""}
      </div>`;
  };

  /* ── 빈 상태 ──────────────────────────────────────────── */
  UI.empty = function (iconName, title, desc, action) {
    return h`
      <div class="empty">
        <div class="empty-icon">${icon(iconName)}</div>
        <h4>${title}</h4>
        ${desc ? h`<p>${desc}</p>` : ""}
        ${action ? h`<div class="mt-12">${typeof action === "string" ? U.raw(action) : action}</div>` : ""}
      </div>`;
  };

  /* ── 진행 바 ──────────────────────────────────────────── */
  UI.bar = function (pct, cls = "") {
    return h`<div class="bar ${cls}"><span style="width:${U.clamp(pct, 0, 100)}%"></span></div>`;
  };

  /* ── 금액 ─────────────────────────────────────────────── */
  UI.money = function (n, unit = true) {
    return h`<span class="money">${U.won(n)}${unit ? h`<span class="won">원</span>` : ""}</span>`;
  };

  /* ── 상태 배지 ────────────────────────────────────────── */
  UI.badge = function (key, label) {
    const [text, cls] = U.STATUS[key] || [label || key, "badge-neutral"];
    return h`<span class="badge ${cls}"><span class="dot"></span>${label || text}</span>`;
  };

  /* ── 통계 카드 ────────────────────────────────────────── */
  UI.stat = function ({ label, value, unit, sub, iconName, tone = "" }) {
    return h`
      <div class="card stat">
        <div class="stat-top">
          <span class="stat-label">${label}</span>
          ${iconName ? h`<span class="stat-icon ${tone}">${icon(iconName)}</span>` : ""}
        </div>
        <div class="stat-value">${value}${unit ? h`<span class="unit">${unit}</span>` : ""}</div>
        ${sub ? h`<div class="stat-sub">${sub}</div>` : ""}
      </div>`;
  };

  /* ── 탭 ───────────────────────────────────────────────── */
  UI.tabs = function (items, activeId, action = "tab", argPrefix = "") {
    return h`
      <div class="tabs" role="tablist">
        ${items.map(
          (t) => h`
          <button type="button" class="tab ${t.id === activeId ? "is-active" : ""}"
            role="tab" aria-selected="${t.id === activeId ? "true" : "false"}"
            data-action="${action}" data-arg="${argPrefix}${t.id}">
            ${t.label}${t.count != null ? h`<span class="tab-count">${t.count}</span>` : ""}
          </button>`
        )}
      </div>`;
  };

  /* ── 토스트 ───────────────────────────────────────────── */
  UI.toast = function (message, kind = "ok") {
    const root = U.byId("toastRoot");
    if (!root) return;
    /* 같은 앱 안에서 마침표를 붙였다 뺐다 하지 않도록 끝의 마침표는 떼고 보여 준다. */
    const text = String(message == null ? "" : message).replace(/\s*[.。]+\s*$/, "");
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.innerHTML = `${icon(kind === "warn" ? "alert" : "checkCircle")}<span>${U.esc(text)}</span>`;
    root.appendChild(el);
    setTimeout(() => {
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 220);
    }, 2500);
  };

  /* ── 인앱 알림 배너 ─────────────────────────────────────
     다른 화면을 보고 있을 때 새 메시지가 오면 화면 위쪽에 잠깐 뜬다.
     누르면 그 대화로 이동하고, 4.5초 뒤 스스로 사라진다. */
  UI.alertBanner = function ({ title, body, onClick, iconName = "chat", timeout = 4500 } = {}) {
    const root = document.body;
    const el = document.createElement("div");
    el.className = "inapp-alert";
    el.innerHTML = `
      <span class="ia-ic">${icon(iconName)}</span>
      <span class="ia-main"><b>${U.esc(title || "새 알림")}</b><span>${U.esc(body || "")}</span></span>
      <button type="button" class="ia-close" aria-label="닫기">${icon("x")}</button>`;
    root.appendChild(el);
    const dismiss = () => {
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 220);
    };
    el.querySelector(".ia-close").addEventListener("click", (e) => {
      e.stopPropagation();
      dismiss();
    });
    el.addEventListener("click", () => {
      dismiss();
      if (onClick) onClick();
    });
    setTimeout(dismiss, timeout);
    return el;
  };

  /* ── 모달 ─────────────────────────────────────────────── */
  UI.modal = function (opts) {
    const {
      title,
      desc,
      body,
      footer,
      size = "",
      onMount,
      className = "",
      closable = true,
    } = opts;

    const root = U.byId("modalRoot");
    /* 내부 UI 조각은 문자열로 넘어오는 경우가 많아 그대로 HTML로 넣는다. */
    const bodyHtml = typeof body === "string" ? U.raw(body) : body;
    const footerHtml = typeof footer === "string" ? U.raw(footer) : footer;
    const wrap = document.createElement("div");
    wrap.className = "modal-root";
    wrap.innerHTML = h`
      <div class="modal-scrim" ${closable ? 'data-modal-close="1"' : ""}></div>
      <div class="modal ${size} ${className}" role="dialog" aria-modal="true" aria-label="${title || "대화상자"}">
        ${title ? h`<div class="modal-head">
          <div>
            <h2 class="modal-title">${title}</h2>
            ${desc ? h`<p class="modal-desc">${desc}</p>` : ""}
          </div>
          ${closable ? h`<button type="button" class="modal-close" data-modal-close="1" aria-label="닫기">${icon("x")}</button>` : ""}
        </div>` : ""}
        <div class="modal-body">${bodyHtml || ""}</div>
        ${footerHtml ? h`<div class="modal-foot ${opts.footerClass || ""}">${footerHtml}</div>` : ""}
      </div>`;
    root.appendChild(wrap);

    const entry = { wrap, resolve: null, opts };
    modalStack.push(entry);
    document.body.style.overflow = "hidden";

    wrap.addEventListener("click", (e) => {
      if (e.target.closest("[data-modal-close]")) close(entry);
    });

    requestAnimationFrame(() => {
      const focusable = wrap.querySelector(
        "input:not([type=hidden]), textarea, select, button:not(.modal-close)"
      );
      (focusable || wrap.querySelector(".modal")).focus?.();
      if (onMount) onMount(wrap);
    });

    function close(ent) {
      const target = ent || entry;
      const idx = modalStack.indexOf(target);
      if (idx === -1) return;
      modalStack.splice(idx, 1);
      target.wrap.remove();
      if (!modalStack.length) document.body.style.overflow = "";
      target.onClose?.();
    }
    entry.close = () => close(entry);
    return entry;
  };

  UI.closeModal = function () {
    const top = modalStack[modalStack.length - 1];
    if (top) top.close();
    return !!top;
  };

  UI.closeAll = function () {
    while (modalStack.length) modalStack[modalStack.length - 1].close();
  };

  UI.confirm = function ({ title, desc, body = "", confirmLabel = "확인", cancelLabel = "취소", danger = false, onConfirm }) {
    const m = UI.modal({
      title,
      desc,
      size: "",
      body,
      footer: h`
        <button type="button" class="btn btn-secondary" data-modal-close="1">${cancelLabel}</button>
        <button type="button" class="btn ${danger ? "btn-danger" : ""}" data-confirm="1">${confirmLabel}</button>`,
      onMount(wrap) {
        wrap.querySelector("[data-confirm]").addEventListener("click", () => {
          m.close();
          onConfirm?.();
        });
      },
    });
    return m;
  };

  UI.isModalOpen = () => modalStack.length > 0;

  /* ── 드롭다운 메뉴 ────────────────────────────────────── */
  UI.menu = function (anchor, items, opts = {}) {
    UI.closeMenu();
    const el = document.createElement("div");
    el.className = "menu";
    el.innerHTML = items
      .map((it) => {
        if (it.sep) return '<div class="menu-sep"></div>';
        if (it.label && !it.action) return h`<div class="menu-label">${it.label}</div>`;
        const inner = `${it.icon ? icon(it.icon) : ""}<span>${U.esc(it.text)}</span>`;
        if (it.href) {
          return h`<a class="menu-item ${it.active ? "is-active" : ""}" href="${U.esc(it.href)}">${U.raw(inner)}</a>`;
        }
        return h`<button type="button" class="menu-item ${it.active ? "is-active" : ""} ${
          it.danger ? "text-danger" : ""
        }" data-menu-action="${U.esc(it.action || "")}" data-arg="${U.esc(it.arg || "")}">${U.raw(inner)}</button>`;
      })
      .join("");
    document.body.appendChild(el);

    const r = anchor.getBoundingClientRect();
    const width = el.offsetWidth;
    let left = opts.align === "right" ? r.right - width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    let top = r.bottom + 6;
    if (top + el.offsetHeight > window.innerHeight - 8) {
      top = Math.max(8, r.top - el.offsetHeight - 6);
    }
    el.style.left = left + "px";
    el.style.top = top + "px";
    if (opts.width) el.style.minWidth = opts.width + "px";

    openMenuEl = el;
    openMenuAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");

    el.addEventListener("click", (e) => {
      if (e.target.closest(".menu-item")) setTimeout(UI.closeMenu, 10);
    });
    return el;
  };

  UI.closeMenu = function () {
    if (openMenuEl) openMenuEl.remove();
    if (openMenuAnchor) openMenuAnchor.setAttribute("aria-expanded", "false");
    openMenuEl = null;
    openMenuAnchor = null;
  };
  UI.isMenuOpen = () => !!openMenuEl;

  /* ── 사람 행 ──────────────────────────────────────────── */
  UI.person = function (user, sub, end) {
    return h`
      <div class="row gap-10">
        ${UI.avatar(user)}
        <div class="grow" style="min-width:0">
          <div style="font-size:13px;font-weight:600">${user.name}</div>
          ${sub ? h`<div class="faint" style="font-size:11px">${sub}</div>` : ""}
        </div>
        ${end || ""}
      </div>`;
  };

  /* ── 작은 정보 행 ─────────────────────────────────────── */
  UI.kv = (k, v) => h`
    <div class="row gap-12" style="justify-content:space-between;padding:7px 0">
      <span class="faint" style="font-size:12px">${k}</span>
      <span style="font-size:12.5px;font-weight:500">${v}</span>
    </div>`;

  /* ── 학년도 전환 ──────────────────────────────────────── */
  UI.yearSwitcher = function () {
    const S2 = window.SGMS;
    const st = S2.store.state;
    const y = st.meta.viewYear;
    const cur = st.meta.currentYear;
    return h`
      <button type="button" class="year-btn" data-action="year-menu" aria-haspopup="menu" aria-expanded="false">
        ${icon("calendar", "cal")}
        <span class="y">${y}학년도${y !== cur ? h`<small>아카이브</small>` : ""}</span>
        ${icon("chevronDown", "chev")}
      </button>`;
  };

  /* ── 공간 전환 프로필 알약 ────────────────────────────────
     학생회 임원에게만 보인다. 학생 모드에서는 [동그라미] 이름,
     학생회 모드에서는 이름 [동그라미]로 미끄러지며 공간을 바꾼다. */
  UI.profileSwitch = function (user, modeValue = "student") {
    const council = modeValue === "council";
    return h`
      <button type="button" class="profile-switch ${council ? "is-on" : ""}"
        data-action="space-toggle" data-mode="${modeValue}" role="switch"
        aria-checked="${council ? "true" : "false"}"
        aria-label="${council ? "학생 공간으로 전환" : "학생회 워크스페이스로 전환"}"
        title="${council ? "학생 홈으로" : "학생회 워크스페이스로"}">
        <span class="ps-track">
          <span class="ps-size" aria-hidden="true">${UI.avatar(user, "avatar-sm")}<span class="ps-name">${user.name}</span></span>
          <span class="ps-abs" aria-hidden="true">
            <span class="ps-avatar">${UI.avatar(user, "avatar-sm")}</span>
            <span class="ps-label">${user.name}</span>
          </span>
        </span>
      </button>`;
  };

  /* ── 문서 상단 액션 바 ────────────────────────────────
     기획안 · 예산안 · 체육대회 보고서가 같은 위치·구성·버튼 크기를 쓴다.
     [상태 배지] [수정 시각] [안내] ........ [내려받기] [인쇄/PDF] [저장] [선생님께 제출]
     actions 에는 버튼(h`…`)을 순서대로 넘긴다. */
  UI.docBar = function ({ badge, meta, hint, actions } = {}) {
    return h`
      <div class="srep-bar doc-bar">
        ${badge || ""}
        <span class="doc-save-state" title="입력하면 1초 뒤 자동으로 저장됩니다"><span class="dot"></span>자동 저장됨</span>
        ${meta ? h`<span class="doc-bar-meta">${meta}</span>` : ""}
        ${hint || ""}
        <span class="grow"></span>
        ${actions || ""}
      </div>`;
  };

  /* ── 로고 ─────────────────────────────────────────────── */
  UI.emblem = function (cls = "") {
    const img = new String(
      `<img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표" class="${cls}" draggable="false">`
    );
    img.__isHtml = true;
    return img;
  };
})();
