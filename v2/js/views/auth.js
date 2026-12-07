/* ============================================================
   SGMS v2 — 로그인 · 회원가입 · 재학생 인증 · 승인 대기
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.views = S.views || {};

  function authShell(body) {
    return h`
      <div class="auth-page">
        <aside class="auth-brand">
          <div class="auth-brand-top">
            ${UI.emblem()}
            <div>
              <div class="t">서울미술고등학교+</div>
              <div class="s">서울미술고등학교 학생회</div>
            </div>
          </div>
          <div class="auth-brand-main">
            <img class="auth-emblem" src="assets/sahs-emblem.png" alt="서울미술고등학교 교표">
            <h1 class="auth-headline">학교의 모든 순간을,<br><em>한 곳에서.</em></h1>
            <p class="auth-copy">
              급식과 시간표, 학사일정부터 회장단·7개 부서의 행사 운영까지.
              서울미술고등학교 학생회가 만든 통합 앱입니다.
            </p>
            <div class="auth-features">
              <div class="auth-feature"><span class="ic">${icon("meal")}</span><div><b>매일 아침, 오늘의 급식</b>NEIS 급식·학사일정을 자동으로</div></div>
              <div class="auth-feature"><span class="ic">${icon("umbrella")}</span><div><b>비 오는 날 우산 대여</b>학번만 입력하면 바로</div></div>
              <div class="auth-feature"><span class="ic">${icon("heart")}</span><div><b>익명 인권 Ask · 커뮤니티</b>이름 없이 남기는 우리 목소리</div></div>
            </div>
          </div>
          <div class="auth-brand-foot">
            <span>© 2026 서울미술고등학교 학생회 · 서울미술고등학교+</span><span>·</span><span>Since 1972</span>
          </div>
        </aside>
        <main class="auth-panel">
          <div class="auth-box">${body}</div>
        </main>
      </div>`;
  }

  function steps(active) {
    const items = ["가입 신청", "재학생 인증", "승인 완료"];
    return h`
      <div class="auth-steps">
        ${items.map((label, i) => h`
          ${i > 0 ? U.raw('<span class="auth-step-line"></span>') : ""}
          <span class="auth-step ${i === active ? "on" : i < active ? "done" : ""}">
            <span class="n">${i < active ? "✓" : i + 1}</span>${label}
          </span>`)}
      </div>`;
  }

  function tabs(mode) {
    return h`
      <div class="auth-tabs" role="tablist">
        <button class="${mode === "login" ? "is-active" : ""}" data-action="auth-mode" data-arg="login" role="tab">로그인</button>
        <button class="${mode === "signup" ? "is-active" : ""}" data-action="auth-mode" data-arg="signup" role="tab">회원가입</button>
      </div>`;
  }

  function demoAccounts() {
    const ids = ["u1", "u2", "u5", "u13", "u25", "t1", "p1"];
    return ids
      .map((id) => store.user(id))
      .filter(Boolean)
      .map((u) => {
        const dept = store.dept(u.deptId || u.requestedDept);
        const role = u.status === "pending"
          ? "재학생 인증 심사 중 · " + (dept?.name || "일반 학생")
          : u.position || store.roleLabel(u.role);
        return h`
          <button class="demo-account" data-action="demo-login" data-arg="${u.id}">
            ${UI.avatar(u)}
            <span class="m"><span class="n">${u.name}</span><span class="r">${role}</span></span>
            <span class="go">${icon("arrowRight")}</span>
          </button>`;
      });
  }

  /* ============================================================
     진입
     ============================================================ */
  S.views.auth = function () {
    const me = store.me();
    if (me && me.status === "approved") {
      return authShell(h`
        <div class="auth-steps"><span class="auth-step done"><span class="n">✓</span>로그인됨</span></div>
        <h2 class="auth-box-title">이미 로그인되어 있어요</h2>
        <p class="auth-box-sub">현재 계정으로 서울미술고등학교+를 사용할 수 있습니다.</p>
        <div class="signed-card mt-20">
          ${UI.avatar(me, "avatar-lg")}
          <div class="grow">
            <div class="strong">${me.name}</div>
            <div class="faint" style="font-size:11.5px">${me.email || "학교 계정"}</div>
            <div class="row gap-6 mt-8">${UI.badge(me.status)}${me.verified ? U.raw('<span class="badge badge-ok">재학생 인증</span>') : ""}${store.deptOf(me) ? UI.deptChip(store.deptOf(me)) : ""}</div>
          </div>
        </div>
        <div class="auth-form-actions">
          <a class="btn btn-secondary" href="#/home">학생 홈</a>
          ${store.isCouncilMember() ? h`<a class="btn" href="#/council">워크스페이스</a>` : ""}
        </div>
        <a class="auth-foot-link" href="#/home">학생 홈으로 돌아가기</a>
      `);
    }
    if (me && me.status === "pending") return S.views.pendingScreen();
    if (me && me.status === "rejected") return S.views.rejectedScreen();

    const mode = S.ui.authMode || "login";
    return authShell(mode === "signup" ? signupBody() : loginBody());
  };

  /* ── 로그인 ───────────────────────────────────────────── */
  function loginBody() {
    return h`
      ${tabs("login")}
      <h2 class="auth-box-title">다시 만나서 반가워요</h2>
      <p class="auth-box-sub">학번 또는 이메일로 로그인하세요. 일반 학생도 급식·시간표는 로그인 없이 볼 수 있어요.</p>

      <form data-form="login" class="mt-20" novalidate>
        <div class="field">
          <label class="label" for="loginId">학번 또는 이메일</label>
          <div class="input-wrap">
            <span class="input-icon">${icon("user")}</span>
            <input class="input" id="loginId" autocomplete="username" placeholder="예: 20328 또는 name@seoulart.hs.kr">
          </div>
        </div>
        <div class="field">
          <label class="label" for="loginPw">비밀번호</label>
          <div class="input-wrap">
            <span class="input-icon">${icon("lock")}</span>
            <input class="input" id="loginPw" type="password" autocomplete="current-password" placeholder="비밀번호">
            <span class="input-affix"><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-pw" data-arg="loginPw">보기</button></span>
          </div>
        </div>
        <div class="login-error" id="loginError" role="alert"></div>
        <button class="btn btn-block btn-lg" type="submit">로그인</button>
      </form>

      <div class="auth-links">
        <button type="button" data-action="find-pw">비밀번호를 잊었어요</button>
        <span>·</span>
        <button type="button" data-action="auth-mode" data-arg="signup">회원가입</button>
      </div>

      <div class="auth-divider">또는</div>
      <button class="google-btn" data-action="google-signin">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4z"/><path fill="#34A853" d="M12 22c2.7 0 4.9-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1a5.9 5.9 0 0 1-5.5-4.1H3.2v2.6A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.5 14a6 6 0 0 1 0-3.8V7.6H3.2a10 10 0 0 0 0 9z"/><path fill="#EA4335" d="M12 6.1c1.5 0 2.8.5 3.9 1.5l2.9-2.9A10 10 0 0 0 3.2 7.6l3.3 2.6A5.9 5.9 0 0 1 12 6.1z"/></svg>
        Google 계정으로 계속
      </button>

      <details class="demo-details">
        <summary>데모 계정으로 바로 보기</summary>
        <div class="demo-list mt-8">${demoAccounts()}</div>
      </details>

      <a class="auth-foot-link" href="#/home">로그인 없이 학생 홈 둘러보기 →</a>
      <p class="auth-legal">데모에서는 비밀번호를 확인하지 않습니다. 실제 배포에서는 Firebase Auth로 인증하고, 가입은 재학생 인증 사진 확인 후 승인됩니다. 학생회 임원 이름·직책은 실제 명단이고, 나머지 학생·학번·기록은 화면 확인용 가상 데이터예요.</p>
    `;
  }

  /* ── 회원가입 ─────────────────────────────────────────── */
  function signupBody() {
    const g = S.ui.googleAccount;
    const d = S.ui.signupDraft || {};
    const v = S.ui.signupVerification;
    const vType = S.ui.signupType || "riroschool";
    const depts = store.state.departments;
    const val = (key, fallback = "") => (d[key] != null ? d[key] : fallback);

    return h`
      ${tabs("signup")}
      <h2 class="auth-box-title">서울미술고등학교+ 시작하기</h2>
      <p class="auth-box-sub">급식·시간표·커뮤니티는 승인 전에도 쓸 수 있어요. 이미 학생회에서 활동하고 있다면 아래에서 소속 부서를 선택해 주세요. 승인되면 워크스페이스가 함께 열립니다.</p>

      ${g ? h`
        <div class="signed-card mt-16">
          ${UI.avatar(g.name || "?")}
          <div class="grow"><div class="strong">${g.name || "Google 계정"}</div><div class="faint" style="font-size:11.5px">${g.email || ""}</div></div>
          <span class="badge badge-ok">Google 연결</span>
        </div>` : ""}

      <form data-form="signup" class="mt-16" novalidate>
        <div class="field-row">
          <div class="field">
            <label class="label" for="suName">이름</label>
            <input class="input" id="suName" value="${val("name", g?.name || "")}" autocomplete="name" placeholder="이름">
          </div>
          <div class="field">
            <label class="label" for="suId">학번</label>
            <input class="input" id="suId" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="예: 20101" data-lookup="signup" value="${val("studentId")}">
          </div>
        </div>
        <div class="lookup-result ${d.studentId && store.nameOf(d.studentId) ? "ok" : ""}" id="suLookup" style="margin-top:-6px;margin-bottom:12px">
          ${d.studentId && store.nameOf(d.studentId) ? store.nameOf(d.studentId) + " · 명렬표에서 확인했어요" : "학번을 입력하면 명렬표에서 이름을 확인합니다."}
        </div>

        <div class="field">
          <label class="label" for="suEmail">이메일</label>
          <input class="input" id="suEmail" type="email" value="${val("email", g?.email || "")}" autocomplete="email" placeholder="name@seoulart.hs.kr">
        </div>

        ${g ? "" : h`
          <div class="field-row">
            <div class="field">
              <label class="label" for="suPw">비밀번호</label>
              <input class="input" id="suPw" type="password" autocomplete="new-password" placeholder="6자 이상" value="${val("pw")}">
            </div>
            <div class="field">
              <label class="label" for="suPw2">비밀번호 확인</label>
              <input class="input" id="suPw2" type="password" autocomplete="new-password" placeholder="다시 입력" value="${val("pw2")}">
            </div>
          </div>`}

        <div class="field">
          <label class="label" for="suDept">학생회라면 선택 <span class="faint">(선택 사항)</span></label>
          <select class="select" id="suDept">
            <option value="">해당 없음 · 일반 학생으로 가입</option>
            ${depts.map((dept) => h`<option value="${dept.id}" ${val("deptId") === dept.id ? "selected" : ""}>${dept.name} — ${dept.desc}</option>`)}
          </select>
          <div class="helper">이미 학생회에서 활동하고 있다면 소속 부서를 골라 주세요. 관리자가 승인할 때 직책을 확인해 배정합니다. 고르지 않으면 일반 학생으로 시작해요.</div>
        </div>

        <div class="verify-box">
          <div class="verify-head">
            <div>
              <div class="label" style="margin:0">재학생 인증</div>
              <div class="helper">리로스쿨 내 정보 화면 또는 학생증 사진을 올려 주세요.</div>
            </div>
            <span class="badge badge-info">필수</span>
          </div>
          <div class="seg mt-12" role="tablist">
            <button type="button" class="${vType === "riroschool" ? "is-active" : ""}" data-action="verify-type" data-arg="riroschool">리로스쿨 내 정보</button>
            <button type="button" class="${vType === "idcard" ? "is-active" : ""}" data-action="verify-type" data-arg="idcard">학생증</button>
          </div>

          ${v ? h`
            <div class="verify-preview">
              <img src="${v.dataUrl}" alt="재학생 인증 사진 미리보기">
              <div class="vp-meta">
                <div class="strong" style="font-size:12.5px">${v.name}</div>
                <div class="faint" style="font-size:11px">${v.width}×${v.height} · ${U.bytesLabel(v.bytes)} (원본 ${U.bytesLabel(v.originalBytes)})</div>
                <span class="badge badge-ok mt-4">${v.bytes < v.originalBytes ? "압축 완료 · 저장 용량 절약" : "업로드 준비 완료"}</span>
              </div>
              <button type="button" class="icon-btn" data-action="verify-remove" aria-label="사진 삭제">${icon("x")}</button>
            </div>` : h`
            <label class="verify-drop" for="signupPhoto">
              <span class="ic">${icon("image")}</span>
              <span class="t">사진 선택 또는 촬영</span>
              <span class="s">JPG · PNG · 화면 캡처 가능 · 자동으로 압축됩니다</span>
              <input type="file" id="signupPhoto" accept="image/*" capture="environment" hidden data-action="verify-photo">
            </label>`}
          <div class="helper mt-8">${icon("lock")} 인증 사진은 승인 즉시 삭제되며, 승인 전에도 관리자만 확인합니다.</div>
        </div>

        <label class="check consent mt-12">
          <input type="checkbox" id="suConsent" ${d.consent ? "checked" : ""}>
          <span>개인정보 수집·이용에 동의합니다. (이름·학번·이메일·인증 사진 / 목적: 재학생 확인 / 보관: 승인 즉시 사진 삭제)</span>
        </label>

        <div class="login-error" id="signupError" role="alert"></div>
        <button class="btn btn-block btn-lg mt-8" type="submit">재학생 인증 요청 보내기</button>
      </form>

      <a class="auth-foot-link" href="#/home">로그인 없이 둘러보기</a>
      <p class="auth-legal">제출 후 부장단·선생님이 인증 사진과 학번을 확인합니다. 보통 하루 안에 승인됩니다.</p>
    `;
  }

  /* ============================================================
     승인 대기 / 거부
     ============================================================ */
  S.views.pendingScreen = function () {
    const me = store.me();
    if (!me) {
      S.router.go("login", { replace: true });
      return "";
    }
    if (me.status === "approved") {
      S.router.go("home", { replace: true });
      return "";
    }
    const dept = store.dept(me.requestedDept || me.deptId);
    const v = me.verification;
    return authShell(h`
      ${steps(1)}
      <div class="pending-card">
        <div class="pending-icon">${icon("clock")}</div>
        <div class="pending-title">재학생 인증 심사 중이에요</div>
        <p class="pending-desc">부장단(전교회장 · 부서장) 또는 선생님이 인증 사진과 학번을 확인한 뒤 승인합니다. 보통 하루 안에 처리돼요.</p>

        <div class="pending-info">
          <dl>
            <dt>이름</dt><dd>${me.name}</dd>
            <dt>학번</dt><dd>${me.studentId || "—"}</dd>
            <dt>이메일</dt><dd style="word-break:break-all">${me.email || "—"}</dd>
            <dt>학생회</dt><dd>${me.signupRole === "council" && dept ? dept.name + " · 심사 중" : "해당 없음 (일반 학생)"}</dd>
            <dt>신청 시각</dt><dd>${me.appliedAt ? U.dateLabel(me.appliedAt) + " " + U.timeLabel(me.appliedAt) : "—"}</dd>
            <dt>인증 사진</dt><dd>${v?.photo ? "제출 완료 (관리자 확인용)" : "확인 후 삭제됨"}</dd>
          </dl>
        </div>

        ${v?.photo ? h`
          <div class="pending-photo">
            <img src="${v.photo}" alt="제출한 재학생 인증 사진">
            <span class="badge badge-warn">심사 중</span>
          </div>` : h`
          <div class="pending-note" style="display:flex;gap:6px;justify-content:center;align-items:center">${icon("checkCircle")} 인증 사진은 승인과 동시에 삭제됩니다.</div>`}

        <div class="pending-note">승인 전에도 급식·시간표·우산 대여·커뮤니티는 그대로 사용할 수 있어요.</div>
        <div class="auth-form-actions">
          <a class="btn btn-secondary" href="#/home">학생 홈</a>
          <button class="btn" data-action="pending-demo-approve">관리자 화면 미리보기</button>
        </div>
        <a class="auth-foot-link" href="#/login">다른 계정으로 로그인</a>
      </div>
    `);
  };

  S.views.rejectedScreen = function () {
    const me = store.me();
    return authShell(h`
      ${steps(1)}
      <div class="pending-card">
        <div class="pending-icon" style="background:var(--danger-soft);color:var(--danger)">${icon("alert")}</div>
        <div class="pending-title">재학생 인증이 승인되지 않았어요</div>
        <p class="pending-desc">${me?.rejectReason || "인증 사진과 학번을 다시 확인해 주세요."}</p>
        <div class="auth-form-actions">
          <a class="btn btn-secondary" href="#/home">학생 홈</a>
          <button class="btn" data-action="reset-demo">처음부터 다시</button>
        </div>
      </div>
    `);
  };

  /* ============================================================
     Google 계정 선택 모달
     ============================================================ */
  S.views.googleModal = function () {
    const accounts = [
      { name: "함석민", email: "andyham0531@gmail.com", userId: "u1" },
      { name: "박소윤", email: "", userId: "u2" },
      { name: "김도윤", email: "doyun.kim@seoulart.hs.kr", userId: "u25" },
      { name: "서지호", email: "jiho.seo@seoulart.hs.kr", userId: "p1" },
    ];
    UI.modal({
      title: "Google 계정 선택",
      desc: "실제 배포에서는 Google 로그인 화면이 열립니다. 지금은 데모 계정으로 흐름을 확인하세요.",
      size: "modal-lg",
      body: h`
        <div class="google-accounts">
          ${accounts.map((a) => h`
            <button class="google-account" data-action="google-pick" data-arg="${a.userId || ""}|${a.name}|${a.email}">
              ${UI.avatar(a.name, "avatar-lg")}
              <span class="grow" style="text-align:left">
                <span class="strong" style="display:block">${a.name}</span>
                <span class="faint" style="font-size:11.5px">${a.email || "학생회 계정"}</span>
              </span>
              ${icon("chevronRight")}
            </button>`)}
          <button class="google-account" data-action="google-new">
            <span class="avatar avatar-lg" style="background:var(--surface-3);color:var(--gray-70)">${icon("plus")}</span>
            <span class="grow" style="text-align:left">
              <span class="strong" style="display:block">다른 계정으로 계속</span>
              <span class="faint" style="font-size:11.5px">Google 계정으로 새로 가입</span>
            </span>
            ${icon("chevronRight")}
          </button>
        </div>
        <div class="callout mt-16">${icon("lock")}<div>로그인은 <b>이메일 확인</b>에만 쓰입니다. 실제 Firebase Auth 연동은 시험 후 적용됩니다.</div></div>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">취소</button>`,
    });
  };

  S.views.studentProfileModal = function () {
    const st = store.state.student;
    UI.modal({
      title: "학생 정보",
      desc: "홈 인사와 시간표에 쓰이는 정보입니다. 이 브라우저에만 저장돼요.",
      body: h`
        <div class="field"><label class="label" for="spName">이름</label><input class="input" id="spName" value="${st.name}"></div>
        <div class="field"><label class="label" for="spId">학번</label><input class="input" id="spId" inputmode="numeric" maxlength="5" value="${st.studentId}" data-lookup="studentProfile"></div>
        <div class="lookup-result" id="spLookup">학번을 수정하면 명렬표에서 이름을 다시 확인합니다.</div>
        <div class="field"><label class="label" for="spClass">반</label><input class="input" id="spClass" value="${st.className}" placeholder="예: 2학년 3반"></div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="student-profile-save">저장</button>`,
    });
  };

  /* ============================================================
     인증 사진 크게 보기 (관리자)
     ============================================================ */
  S.views.verificationModal = function (userId) {
    const u = store.user(userId);
    if (!u) return;
    const v = u.verification;
    UI.modal({
      title: `${u.name} 재학생 인증`,
      desc: `${u.studentId} · ${u.email} · ${v?.type === "idcard" ? "학생증" : "리로스쿨 내 정보"} · ${v?.uploadedAt ? U.relative(v.uploadedAt) : ""}`,
      size: "modal-lg",
      body: v?.photo
        ? h`<img src="${v.photo}" alt="재학생 인증 사진" style="width:100%;border-radius:12px;border:1px solid var(--line)">
            <div class="callout mt-12">${icon("lock")}<div>확인 후 승인하면 이 사진은 <b>즉시 삭제</b>됩니다. 캡처·저장하지 마세요.</div></div>`
        : h`<div class="empty">${icon("checkCircle")}<p>이미 승인되어 인증 사진이 삭제되었습니다.</p></div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${u.status === "pending" ? h`
          <button class="btn btn-secondary" data-action="approve-open" data-arg="${u.id}">부서 임명</button>
          <button class="btn" data-action="verify-approve" data-arg="${u.id}">재학생 승인</button>` : ""}`,
    });
  };
})();
