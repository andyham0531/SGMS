/* ============================================================
   SGMS v2 — inline icon set (stroke)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const P = {
    home: '<path d="M3 9.8 12 3l9 6.8V20a1 1 0 0 1-1 1h-5.2v-6.2H9.2V21H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M21 11.6a8.4 8.4 0 0 1-8.6 8.4 9 9 0 0 1-3.7-.9L3 21l1.9-5.4A8.4 8.4 0 1 1 21 11.6z"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2l2 2.2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    users: '<path d="M16 21v-1.8a4.2 4.2 0 0 0-4.2-4.2H6.2A4.2 4.2 0 0 0 2 19.2V21"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-1.8a4.2 4.2 0 0 0-3.2-4.1"/><path d="M16 3.2a4 4 0 0 1 0 7.6"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    vote: '<path d="M4 12.5h16V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M7.6 12.5V7a1.6 1.6 0 0 1 1.6-1.6h5.6A1.6 1.6 0 0 1 16.4 7v5.5"/><path d="m9.9 9.2 1.7 1.7 3.1-3.3"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.4 12.4 2.4 2.4 4.8-5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M16 3v4M8 3v4M3 10.5h18"/>',
    wallet: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a2 2 0 0 1 2 2v1.2"/><path d="M3 7.5V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9.8a1.8 1.8 0 0 0-1.8-1.8H3"/><path d="M16.5 13.6h.01"/>',
    palette: '<path d="M12 21a9 9 0 1 1 9-9c0 2.3-1.9 3.3-3.6 3.3h-1.6a2 2 0 0 0 0 4c0 1.1-.7 1.7-1.8 1.7z"/><path d="M7.5 9h.01M9.5 6.5h.01M12.5 6h.01M15 8h.01"/>',
    pen: '<path d="M12 20h9"/><path d="M16.6 3.4a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    megaphone: '<path d="M3 10.5v3a1 1 0 0 0 1 1h2.2L11 19V6L6.2 10.5H4a1 1 0 0 0-1 1z"/><path d="M15 8.5a4.5 4.5 0 0 1 0 7"/><path d="M18 5.5a8.5 8.5 0 0 1 0 13"/>',
    shield: '<path d="M12 21.5s7.5-3.8 7.5-9.5V5.4L12 2.5 4.5 5.4v6.6c0 5.7 7.5 9.5 7.5 9.5z"/>',
    heart: '<path d="M20.7 4.9a5.2 5.2 0 0 0-7.4 0L12 6.2l-1.3-1.3a5.2 5.2 0 0 0-7.4 7.4l1.3 1.3L12 21l7.4-7.4 1.3-1.3a5.2 5.2 0 0 0 0-7.4z"/>',
    trophy: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v4.5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-3.8-3.8"/>',
    bell: '<path d="M18 8.5a6 6 0 1 0-12 0c0 6.5-2.5 8-2.5 8h17s-2.5-1.5-2.5-8"/><path d="M13.7 20.5a2 2 0 0 1-3.4 0"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronUp: '<path d="m6 15 6-6 6 6"/>',
    chevronRight: '<path d="m9 6 6 6-6 6"/>',
    chevronLeft: '<path d="m15 6-6 6 6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    arrowRight: '<path d="M4.5 12h15m-6.5-6.5L19.5 12 13 18.5"/>',
    arrowLeft: '<path d="M19.5 12h-15m6.5-6.5L4.5 12 11 18.5"/>',
    arrowUpRight: '<path d="M7 17 17 7M8.5 7H17v8.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 1.8"/>',
    download: '<path d="M12 3.5v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    upload: '<path d="M12 20.5v-12m0 0 4 4m-4-4-4 4M4 6.5V4.8A1.8 1.8 0 0 1 5.8 3h12.4A1.8 1.8 0 0 1 20 4.8v1.7"/>',
    filter: '<path d="M3.5 5h17l-6.8 7.8V19l-3.4 2v-8.2z"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    logout: '<path d="M9.5 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4.5"/><path d="m16 17 5-5-5-5M21 12H9.5"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    /* 안드로이드의 오른쪽 위 메뉴(⋮) — more 의 세로판 (2026-12-14 설치 안내에서 씀) */
    moreVertical: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>',
    alert: '<path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16.5V11.5M12 7.8h.01"/>',
    pin: '<path d="m15.5 3 5.5 5.5-3 3-1-1-4.4 4.4V19l-2 2-2.2-6.8L2 12l2-2h4.1L12.5 5.6l-1-1z"/>',
    send: '<path d="m21.5 2.5-7 20-4.2-9.3-9.3-4.2z"/><path d="M21.5 2.5 10.3 13.2"/>',
    paperclip: '<path d="m21 11.5-9.4 9.4a5.8 5.8 0 0 1-8.2-8.2l9-9a3.9 3.9 0 0 1 5.5 5.5l-9 9a2 2 0 0 1-2.8-2.8l8.3-8.3"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m21 15.5-5-5L5 20"/>',
    camera: '<path d="M4 8.5h2.1l1.3-2.2h9.2l1.3 2.2H20a1.5 1.5 0 0 1 1.5 1.5V18A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5z"/><circle cx="12" cy="13.4" r="3.3"/>',
    file: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5"/>',
    doc: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5M8 12.5h8M8 16.5h8"/>',
    sheet: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 15h18M9.5 4v16M15 4v16"/>',
    video: '<rect x="2.5" y="5.5" width="14" height="13" rx="2.5"/><path d="m16.5 10 5-3v10l-5-3z"/>',
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.2 6.8h.01"/>',
    youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10 9.5 5 2.5-5 2.5z"/>',
    sparkle: '<path d="m12 3 1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7z"/><path d="M18.5 16.5 19 18l1.5.5-1.5.5-.5 1.5-.5-1.5L16.5 19l1.5-.5z"/>',
    list: '<path d="M8.5 6h12M8.5 12h12M8.5 18h12"/><circle cx="4.2" cy="6" r="1.2"/><circle cx="4.2" cy="12" r="1.2"/><circle cx="4.2" cy="18" r="1.2"/>',
    trash: '<path d="M3.5 6.5h17M9 6.5V4.8A1.3 1.3 0 0 1 10.3 3.5h3.4A1.3 1.3 0 0 1 15 4.8v1.7"/><path d="m18.5 6.5-1 13a2 2 0 0 1-2 1.9H8.5a2 2 0 0 1-2-1.9l-1-13"/>',
    lock: '<rect x="4.5" y="10" width="15" height="10.5" rx="2.5"/><path d="M8 10V7.5a4 4 0 0 1 8 0V10"/>',
    unlock: '<rect x="4.5" y="10" width="15" height="10.5" rx="2.5"/><path d="M8 10V7.5a4 4 0 0 1 7.5-1.8"/>',
    refresh: '<path d="M20.5 11a8.5 8.5 0 0 0-15.2-4L3 10"/><path d="M3.5 5.5V10H8"/><path d="M3.5 13a8.5 8.5 0 0 0 15.2 4L21 14"/><path d="M20.5 18.5V14H16"/>',
    external: '<path d="M18 13.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5.5"/><path d="M14.5 3H21v6.5M10 14 21 3"/>',
    menu: '<path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17"/>',
    /* 피클 앱처럼 두 줄 `=` — 모바일 머리끝의 메뉴 버튼(사이드바 드로어) */
    menu2: '<path d="M4 9.2h16M4 14.8h16"/>',
    flag: '<path d="M5 21V4.2c4-2 8 2 12 0v8.6c-4 2-8-2-12 0"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    chart: '<path d="M4 20V11M10 20V4M16 20v-6M22 20H2"/>',
    layers: '<path d="m12 2.5 9 4.8-9 4.8-9-4.8z"/><path d="m3 12.2 9 4.8 9-4.8"/><path d="m3 16.9 9 4.8 9-4.8"/>',
    tag: '<path d="M20.5 12.5 12.5 20.5 3 11V3h8z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
    link: '<path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.6 1.6"/><path d="M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.6-1.6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7.5 8.5 6 8.5-6"/>',
    inbox: '<path d="M21.5 12.5H16l-1.6 2.6H9.6L8 12.5H2.5"/><path d="M5.4 5.5h13.2l2.9 7v6a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2v-6z"/>',
    archive: '<rect x="3" y="4" width="18" height="4.5" rx="1.5"/><path d="M4.5 8.5V19a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8.5"/><path d="M9.5 12.5h5"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/>',
    quote: '<path d="M9.5 6.5C6.5 7.5 5 9.8 5 13v4.5h5.5V12H8c0-2 .6-3.2 2.4-4z"/><path d="M18.5 6.5C15.5 7.5 14 9.8 14 13v4.5h5.5V12H17c0-2 .6-3.2 2.4-4z"/>',
    book: '<path d="M4 4.5A2 2 0 0 1 6 2.5h13.5v17H6a2 2 0 0 0-2 2z"/><path d="M4 19.5V4.5"/>',
    bookmark: '<path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1z"/>',
    key: '<circle cx="8" cy="8" r="4"/><path d="m11 11 8 8M16 16l2-2M18.5 18.5l2-2"/>',
    building: '<path d="M3.5 21h17M5.5 21V4.5A1.5 1.5 0 0 1 7 3h7a1.5 1.5 0 0 1 1.5 1.5V21M15.5 9H19a1.5 1.5 0 0 1 1.5 1.5V21"/><path d="M8.5 7h3M8.5 11h3M8.5 15h3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4 5.2 18.8"/>',
    moon: '<path d="M20.5 14.2A8.6 8.6 0 0 1 9.8 3.5 8.6 8.6 0 1 0 20.5 14.2z"/>',
    device: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.5 18.2h3"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/>',
    school: '<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="M6 9.5V15c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5V9.5"/><path d="M21 7.5V14"/>',
    phone: '<path d="M20.5 16.9v2.6a1.8 1.8 0 0 1-2 1.8 17.8 17.8 0 0 1-15.5-15.5 1.8 1.8 0 0 1 1.8-2h2.6a1.8 1.8 0 0 1 1.8 1.6c.1.9.3 1.7.6 2.5a1.8 1.8 0 0 1-.4 1.9l-1.1 1.1a14.3 14.3 0 0 0 5.5 5.5l1.1-1.1a1.8 1.8 0 0 1 1.9-.4c.8.3 1.6.5 2.5.6a1.8 1.8 0 0 1 1.6 1.8z"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    edit: '<path d="M4 20h4.5L20 8.5a2.1 2.1 0 0 0-3-3L5.5 17z"/><path d="M14.5 5.5 18.5 9.5"/>',
    copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3.5"/>',
    hook: '<path d="M12 3v10a4 4 0 0 0 8 0"/><circle cx="12" cy="3" r="1"/>',
    umbrella: '<path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9z"/><path d="M12 12v6.5a2.5 2.5 0 0 0 5 0"/><path d="M12 3v1"/>',
    meal: '<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0z"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/><path d="M12 3v1.5"/>',
    bus: '<rect x="4" y="3.5" width="16" height="13" rx="2.5"/><path d="M4 10.5h16M7.5 20v-3.5M16.5 20v-3.5"/><circle cx="7.5" cy="13.8" r="1"/><circle cx="16.5" cy="13.8" r="1"/>',
  };

  S.icon = function (name, cls) {
    const body = P[name] || P.info;
    const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${
      cls ? ` class="${cls}"` : ""
    }>${body}</svg>`;
    const safe = new String(svg);
    safe.__isHtml = true;
    return safe;
  };
  S.iconNames = Object.keys(P);
})();
