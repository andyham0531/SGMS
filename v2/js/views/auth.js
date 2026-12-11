/* ============================================================
   SGMS v2 — 로그인 · 회원가입 신청 · 재학생 인증 · 승인 대기

   · 계정은 학번 + 비밀번호(인앱). Firebase Auth의 이메일/비밀번호 공급업체에
     학번을 내부 이메일({학번}@seoulart.local)로 매핑해 연결한다.
     → 사용자에게는 학번만 보이고, request.auth != null 보안 규칙이 그대로 동작한다.
   · 인증 사진은 카메라 촬영만 받는다(앨범 선택 불가).
     촬영한 사진은 브라우저에서 350KB 이하 JPEG로 줄여 Firestore에 저장한다.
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
              <div class="auth-feature"><span class="ic">${icon("umbrella")}</span><div><b>비 오는 날 우산 대여</b>로그인한 본인 학번으로 바로</div></div>
              <div class="auth-feature"><span class="ic">${icon("heart")}</span><div><b>인권 Ask · 커뮤니티</b>이름을 숨기고 남기는 우리 목소리</div></div>
            </div>
          </div>
          <div class="auth-brand-foot">
            <span>© 2026 서울미술고등학교 학생회</span>
          </div>
        </aside>
        <main class="auth-panel">
          <div class="auth-box">${body}</div>
        </main>
      </div>`;
  }

  function steps(active, kind) {
    const items = kind === "teacher"
      ? ["가입 신청", "선생님 확인", "승인 완료"]
      : ["가입 신청", "재학생 인증", "승인 완료"];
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
        <button class="${mode === "signup" ? "is-active" : ""}" data-action="auth-mode" data-arg="signup" role="tab">회원가입 신청</button>
      </div>`;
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
            <div class="faint" style="font-size:11.5px">${me.studentId || ""}${me.studentId ? " · " : ""}${store.roleLabel(me)}</div>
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

    /* 로그인은 했지만 가입 신청 문서가 아직 없는 경우 → 가입 신청으로 안내 */
    if (S.db && S.db.user && !store.me()) S.ui.authMode = "signup";

    const mode = S.ui.authMode || "login";
    return authShell(mode === "signup" ? signupBody() : loginBody());
  };

  /* 이미 홈 화면 앱으로 열었으면 '추가' 안내를 걸지 않는다. */
  function installed() {
    return !!(S.install && S.install.isStandalone && S.install.isStandalone());
  }

  /* ── 로그인 ───────────────────────────────────────────── */
  function loginBody() {
    const isTeacher = S.ui.loginType === "teacher";
    const draft = (S.ui.loginDraft || {})[isTeacher ? "teacher" : "student"] || "";
    /* QR·권한 화면에서 로그인하러 온 경우 — 로그인 뒤 어디로 가는지 미리 알린다. */
    const NEXT_LABEL = { umbrella: "우산 대여", ask: "인권 Ask", community: "커뮤니티", council: "학생회 워크스페이스", date: "" };
    const nextKey = String(S.ui.nextRoute || "").split("/")[0];
    const nextLabel = NEXT_LABEL[nextKey] || "";
    return h`
      ${tabs("login")}
      <h2 class="auth-box-title">다시 만나서 반가워요</h2>
      ${nextLabel ? h`<div class="callout callout-muted mt-8">${icon("logout")}<div>로그인하면 <b>${nextLabel}</b> 화면으로 바로 이동해요.</div></div>` : ""}
      <p class="auth-box-sub">${isTeacher
        ? "선생님 이메일과 비밀번호로 로그인하세요. 결재함·전 부서 열람은 승인 후 바로 열립니다."
        : "학번 5자리와 비밀번호로 로그인하세요. 로그인하지 않아도 급식·시간표·학사일정·공지사항은 볼 수 있어요."}</p>

      <div class="auth-tabs auth-role mt-16" role="tablist" aria-label="로그인 종류">
        <button type="button" class="${isTeacher ? "" : "is-active"}" data-action="login-type" data-arg="student" role="tab" aria-selected="${isTeacher ? "false" : "true"}">재학생</button>
        <button type="button" class="${isTeacher ? "is-active" : ""}" data-action="login-type" data-arg="teacher" role="tab" aria-selected="${isTeacher ? "true" : "false"}">선생님</button>
      </div>

      <form data-form="login" class="mt-4" novalidate autocomplete="on">
        <div class="field">
          <label class="label" for="loginId">${isTeacher ? "이메일" : "학번"}</label>
          <div class="input-wrap">
            <span class="input-icon">${icon("user")}</span>
            ${isTeacher
              ? h`<input class="input" id="loginId" type="email" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="선생님 이메일 (예: teacher@example.com)" value="${draft}">`
              : h`<input class="input" id="loginId" inputmode="numeric" maxlength="5" autocomplete="username" placeholder="학번 5자리 (예: 20328)" value="${draft}">`}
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
      </div>

      <div class="auth-divider">또는</div>
      <button class="btn btn-secondary btn-block btn-lg" data-action="auth-mode" data-arg="signup">${isTeacher ? "선생님" : "재학생"} 회원가입</button>

      ${installed() ? "" : h`<p class="auth-foot-link"><button type="button" data-action="install-guide">📲 홈 화면에 앱으로 추가하기</button></p>`}
      <a class="auth-foot-link" href="#/home">로그인 없이 학생 홈 둘러보기 →</a>
      <p class="auth-legal">${isTeacher
        ? "선생님 계정은 이메일로 가입 신청한 뒤 회장단·기존 선생님 승인으로 사용할 수 있습니다. 비밀번호는 암호화해 보관하고 앱에서는 볼 수 없어요."
        : "계정은 서울미술고등학교 재학생 인증을 거쳐 승인됩니다. 비밀번호는 암호화해 보관하고 앱에서는 볼 수 없어요."}</p>
    `;
  }

  /* ── 약관 ─────────────────────────────────────────────── */
  const TERMS = {
    service: {
      title: "서비스 이용약관",
      items: [
        "본 서비스는 서울미술고등학교 학생회가 재학생·교직원을 위해 운영하는 교내 통합 서비스입니다.",
        "계정은 본인만 사용할 수 있고, 타인에게 빌려주거나 학번을 대신 사용하게 할 수 없습니다.",
        "급식·시간표·공지·커뮤니티·부서 워크스페이스는 학교 교육활동과 학생회 운영을 위해 제공됩니다.",
        "서비스 운영을 방해하거나 허위 정보를 올리는 경우 이용이 제한될 수 있습니다.",
        "운영자는 점검·개선을 위해 기능을 바꿀 수 있으며, 중요한 변경은 앱 공지로 안내합니다.",
        "졸업·전출·퇴학 등 재학 상태가 끝나면 계정 이용이 제한될 수 있습니다.",
      ],
    },
    privacy: {
      title: "개인정보 처리방침",
      items: [
        "수집 항목: 이름, 학번, 비밀번호(암호화 저장, 앱은 열람 불가), 본인 확인용 학생증(리로스쿨) 촬영 사진, 학생회 신청 시 소속 부서.",
        "수집 목적: 서울미술고등학교 재학생 확인, 학생회 승인, 서비스 부정 이용 방지.",
        "보유 및 이용 기간: 회원 탈퇴 또는 졸업 시까지 보관하며, 이후 지체 없이 파기합니다.",
        "인증 사진은 가입 승인 즉시 삭제되고, 승인 전에도 승인 권한이 있는 부장단·선생님만 확인합니다.",
        "데이터는 Firebase(Google) 클라우드에 암호화되어 저장되며, 학교 밖 제3자에게 제공하지 않습니다.",
        "이용자는 언제든 자신의 정보 열람·정정·삭제를 학생회 또는 담당 선생님께 요청할 수 있습니다.",
      ],
    },
    eula: {
      title: "커뮤니티 이용 정책 (EULA)",
      items: [
        "익명 게시판이라도 욕설·비방·차별·개인정보 노출·허위 사실 유포는 금지됩니다.",
        "신고된 글과 댓글은 24시간 이내에 인권부·회장단이 검토하고, 위반 시 숨김·삭제·이용 제한 조치를 합니다.",
        "모든 글과 댓글에는 신고 기능이 있고, 원하지 않는 작성자는 차단할 수 있습니다.",
        "학교폭력·성폭력 등 중대한 사안은 담당 선생님과 학교 규정에 따라 처리됩니다.",
        "게시글과 댓글의 책임은 작성자에게 있으며, 작성 기록은 분쟁 대응을 위해 보관될 수 있습니다.",
      ],
    },
    /* 회원가입의 「푸시 알림 받기 (선택)」 행 — 자세히.
       필수 약관이 아니므로 이 항목만 꺼도 가입과 앱 사용에는 아무 제한이 없다. */
    push: {
      title: "푸시 알림 안내",
      items: [
        "가입 승인 결과, 공지사항, 메시지, 선도·벌점, 결재 알림을 잠금화면과 알림센터로 받습니다.",
        "선택 항목입니다. 꺼 두어도 급식·시간표·학사일정·공지사항 등 앱의 모든 화면을 그대로 쓸 수 있습니다.",
        "알림은 이 기기에서 한 번만 허용하면 되고, 브라우저·휴대폰 설정에서 언제든 끌 수 있습니다.",
        "아이폰·아이패드는 홈 화면에 추가한 앱에서 열었을 때만 알림을 켤 수 있습니다.",
        "가입할 때 켜 두면 가입이 끝난 뒤 이 기기의 알림 등록까지 이어서 마무리됩니다.",
      ],
    },
  };

  S.views.termsModal = function (key) {
    const t = TERMS[key];
    if (!t) return;
    UI.modal({
      title: t.title,
      body: h`<ol class="terms-list">${t.items.map((x) => h`<li>${x}</li>`)}</ol>`,
      footer: h`<button class="btn btn-block" data-modal-close="1">확인</button>`,
    });
  };

  /* ── 회원가입 신청 ────────────────────────────────────────
     재학생(학번·학생증 사진) / 선생님(이메일·이름, 인증코드 없이 관리자 승인) 두 가지.
     재학생 폼은 예전과 같은 순서·같은 항목을 그대로 쓴다. */
  function signupBody() {
    const d = S.ui.signupDraft || {};
    const v = S.ui.signupVerification;
    const depts = (store.state.departments || []).slice();
    const isCouncil = !!S.ui.signupCouncil;
    const isTeacher = S.ui.signupType === "teacher";
    const val = (key, fallback = "") => (d[key] != null ? d[key] : fallback);
    const agreed = S.ui.signupAgree || {};
    /* 푸시 알림 받기 — 약관과 같은 카드·행·스위치를 쓰되 기본값은 OFF(선택). */
    const pushOn = !!S.ui.signupPush;

    const nameField = h`
        <div class="field">
          <label class="label" for="suName">이름</label>
          <input class="input" id="suName" autocomplete="name" placeholder="이름" value="${val("name")}">
        </div>`;

    const pwFields = h`
        <div class="field">
          <label class="label" for="suPw">비밀번호</label>
          <input class="input" id="suPw" type="password" autocomplete="new-password" placeholder="비밀번호" value="${val("pw")}">
          <div class="helper">* 영문+숫자로 이루어진 혼합 형태여야 합니다. (6자 이상)</div>
        </div>

        <div class="field">
          <label class="label" for="suPw2">비밀번호 확인</label>
          <input class="input" id="suPw2" type="password" autocomplete="new-password" placeholder="비밀번호 다시 입력" value="${val("pw2")}">
          <div class="helper" id="suPwMatch" data-pw-match="${d.pw && d.pw2 ? (d.pw === d.pw2 ? "ok" : "diff") : ""}"></div>
        </div>`;

    const studentFields = h`
        <div class="field">
          <label class="label" for="suId">학번</label>
          <input class="input" id="suId" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="학번 5자리" value="${val("studentId")}">
          <div class="helper" id="suIdHint">${U.parseStudentId(val("studentId")) ? `${U.parseStudentId(val("studentId")).full} · 학번 5자리가 학년·반·번호예요` : "학번 5자리를 넣으면 학년·반이 자동으로 정해져요 (예: 20328 → 2학년 3반 28번)"}</div>
        </div>
        ${nameField}
        ${pwFields}

        <div class="verify-box mt-16">
          ${v ? h`
            <div class="verify-preview">
              <img src="${v.dataUrl}" alt="학생증 사진">
              <div class="vp-meta">
                <div class="strong" style="font-size:12.5px">학생증 · 리로스쿨</div>
                <div class="faint" style="font-size:11px">${v.width}×${v.height} · ${U.bytesLabel(v.bytes)}</div>
                <span class="badge badge-ok mt-4">등록 완료</span>
              </div>
              <button type="button" class="icon-btn" data-action="verify-remove" aria-label="사진 다시 등록">${icon("x")}</button>
            </div>` : h`
            <div class="verify-drop">
              <span class="t">📸 학생증(리로스쿨) 사진 등록</span>
              <span class="s">카메라 촬영 · 사진 첨부 모두 가능</span>
              <div class="row gap-8 mt-12" style="justify-content:center;flex-wrap:wrap">
                <label class="btn btn-secondary btn-sm" for="signupPhotoCam">${icon("camera")} 카메라로 촬영</label>
                <label class="btn btn-secondary btn-sm" for="signupPhotoFile">${icon("image")} 사진 첨부</label>
              </div>
              <input type="file" id="signupPhotoCam" accept="image/*" capture="environment" hidden data-action="verify-photo">
              <input type="file" id="signupPhotoFile" accept="image/*" hidden data-action="verify-photo">
            </div>`}
          <div class="helper mt-8">${icon("lock")} 등록한 사진은 승인 즉시 삭제되며, 승인 전에도 승인 권한이 있는 부장단·선생님만 확인합니다.</div>
        </div>`;

    const teacherFields = h`
        <div class="field">
          <label class="label" for="suEmail">이메일</label>
          <input class="input" id="suEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="teacher@example.com" value="${val("email")}">
          <div class="helper">가입·승인 확인에 쓰는 이메일이에요. 비밀번호를 잊으면 이 주소로 재설정 메일을 받을 수 있어요.</div>
        </div>
        ${nameField}
        <div class="field">
          <label class="label" for="suTeacherDept">소속 학교 부서</label>
          <input class="input" id="suTeacherDept" maxlength="24" autocomplete="off" placeholder="소속 학교 부서 (예: 학생부, 교무부)" value="${val("teacherDept")}">
          <div class="helper">학생회 부서가 아니라 학교 소속 부서예요. 승인할 때 회장단·선생님이 확인합니다. (선택)</div>
        </div>
        ${pwFields}`;

    return h`
      ${tabs("signup")}
      <h2 class="auth-box-title">회원가입 신청</h2>
      <p class="auth-box-sub">${isTeacher
        ? "이메일과 이름으로 신청하면 회장단 또는 선생님이 확인해 승인합니다. 인증코드는 필요 없어요."
        : "학생 인증을 위해 학생증(리로스쿨) 사진 촬영이 필요합니다."}</p>

      <div class="auth-tabs auth-role" role="tablist" aria-label="가입 종류">
        <button type="button" class="${isTeacher ? "" : "is-active"}" data-action="signup-type" data-arg="student" role="tab" aria-selected="${isTeacher ? "false" : "true"}">재학생</button>
        <button type="button" class="${isTeacher ? "is-active" : ""}" data-action="signup-type" data-arg="teacher" role="tab" aria-selected="${isTeacher ? "true" : "false"}">선생님</button>
      </div>

      <form data-form="signup" class="mt-8" novalidate autocomplete="off">
        ${isTeacher ? teacherFields : studentFields}

        <div class="agree-box mt-16">
          ${[
            ["service", "[필수] 서비스 이용약관 동의"],
            ["privacy", "[필수] 개인정보 처리방침 동의"],
            ["eula", "[필수] 커뮤니티 이용 정책 동의 (EULA)"],
          ].map(([key, label]) => h`
            <div class="agree-row">
              <button type="button" class="agree-more" data-action="terms-open" data-arg="${key}">자세히</button>
              <span class="agree-label">${label}</span>
              <button type="button" class="switch ${agreed[key] ? "is-on" : ""}" role="switch" aria-checked="${agreed[key] ? "true" : "false"}" data-action="agree-toggle" data-arg="${key}" aria-label="${label}"></button>
            </div>`)}
          <div class="agree-row">
            <button type="button" class="agree-more" data-action="terms-open" data-arg="push">자세히</button>
            <span class="agree-label">푸시 알림 받기 <span class="agree-opt">(선택)</span></span>
            <button type="button" class="switch ${pushOn ? "is-on" : ""}" role="switch" aria-checked="${pushOn ? "true" : "false"}" data-action="signup-push" aria-label="푸시 알림 받기"></button>
          </div>
        </div>

        ${isTeacher ? "" : h`
        <div class="switch-row mt-16">
          <span class="switch-copy"><b>학생회이신가요?</b><span>켜면 소속 부서를 고르고, 부장단·선생님 승인을 거쳐 활동을 시작합니다.</span></span>
          <button type="button" class="switch ${isCouncil ? "is-on" : ""}" role="switch" aria-checked="${isCouncil ? "true" : "false"}" data-action="signup-council" aria-label="학생회 여부"></button>
        </div>

        ${isCouncil ? h`
          <div class="field mt-8">
            <label class="label" for="suDept">소속 부서</label>
            <select class="select" id="suDept">
              <option value="">부서를 선택해 주세요</option>
              ${depts.map((dept) => h`<option value="${dept.id}" ${val("deptId") === dept.id ? "selected" : ""}>${dept.name} — ${dept.desc}</option>`)}
            </select>
            <div class="helper">회장단은 전교회장·전교부회장이 소속된 부서입니다. 승인 시 직책을 확인해 배정합니다.</div>
          </div>` : ""}`}

        <div class="login-error" id="signupError" role="alert"></div>
        <button class="btn btn-block btn-lg mt-8" type="submit">가입 신청하기</button>
      </form>

      <div class="auth-divider">또는</div>
      <button class="btn btn-secondary btn-block btn-lg" data-action="auth-mode" data-arg="login">이미 계정이 있으신가요? 로그인하기</button>
      <p class="auth-legal">${isTeacher
        ? "제출 후 회장단 또는 기존 선생님이 이메일과 이름을 확인해 승인합니다. 보통 하루 안에 처리됩니다."
        : "제출 후 부장단 또는 선생님이 촬영한 학생증 사진과 학번을 확인합니다. 보통 하루 안에 승인됩니다."}</p>
    `;
  }

  /* ============================================================
     승인 대기 / 거부
     ============================================================ */
  S.views.pendingScreen = function () {
    const me = store.me();
    if (!me) return "";
    if (me.status === "approved") return "";
    const isTeacher = me.signupRole === "teacher";
    const dept = store.dept(me.requestedDept || me.deptId);
    const schoolDept = me.schoolDept || "";
    const v = me.verification;
    return authShell(h`
      ${steps(1, isTeacher ? "teacher" : "student")}
      <div class="pending-card">
        <div class="pending-icon">${icon("clock")}</div>
        <div class="pending-title">${isTeacher ? "선생님 가입 승인 대기 중이에요" : "재학생 인증 심사 중이에요"}</div>
        <p class="pending-desc">${isTeacher
          ? "회장단 또는 기존 선생님이 이메일과 이름을 확인하면 바로 승인됩니다. 보통 하루 안에 처리돼요."
          : "부장단(전교회장 · 부서장) 또는 선생님이 촬영한 학생증 사진과 학번을 확인한 뒤 승인합니다. 보통 하루 안에 처리돼요."}</p>

        ${S.push && S.push.pendingCardHtml ? U.raw(S.push.pendingCardHtml()) : ""}

        <div class="pending-info">
          <dl>
            <dt>이름</dt><dd>${me.name}</dd>
            ${isTeacher
              ? h`<dt>이메일</dt><dd>${me.email || me.authEmail || "—"}</dd>
                <dt>소속 학교 부서</dt><dd>${schoolDept || "미입력 (승인 시 확인)"}</dd>`
              : h`<dt>학번</dt><dd>${me.studentId || "—"}</dd>`}
            ${isTeacher ? "" : h`<dt>학생회</dt><dd>${me.signupRole === "council" && dept ? dept.name + " · 승인 대기" : "해당 없음 (일반 학생)"}</dd>`}
            <dt>신청 시각</dt><dd>${me.appliedAt ? U.dateLabel(me.appliedAt) + " " + U.timeLabel(me.appliedAt) : "—"}</dd>
            ${isTeacher ? "" : h`<dt>인증 사진</dt><dd>${v?.photo ? "제출 완료 (심사 중)" : "확인 후 삭제됨"}</dd>`}
          </dl>
        </div>

        ${isTeacher ? "" : (v?.photo ? h`
          <div class="pending-photo">
            <img src="${v.photo}" alt="제출한 학생증 사진">
            <span class="badge badge-warn">심사 중</span>
          </div>` : h`
          <div class="pending-note" style="display:flex;gap:6px;justify-content:center;align-items:center">${icon("checkCircle")} 인증 사진은 승인과 동시에 삭제됩니다.</div>`)}

        <div class="pending-note">${isTeacher
          ? "승인되면 결재함과 부서 열람을 바로 쓸 수 있어요."
          : "승인 전에도 급식·시간표·학사일정·공지사항은 그대로 볼 수 있어요. 우산 대여·인권 Ask·커뮤니티는 승인 후에 열립니다."}</div>
        <div class="auth-form-actions">
          <a class="btn btn-secondary" href="#/home">학생 홈</a>
          <button class="btn" data-action="logout">로그아웃</button>
        </div>
      </div>
    `);
  };

  S.views.rejectedScreen = function ({ title } = {}) {
    const me = store.me();
    if (!me) return "";
    /* 승인된 계정이 이 화면을 직접 열었다면 거부 화면을 보여 줄 이유가 없다. */
    if (me.status === "approved") return "";
    const isTeacher = me?.signupRole === "teacher";
    const reapplied = store.isReapplied(me);
    const dept = store.dept(me.requestedDept || me.deptId);
    const v = me.verification;
    const reason = me?.rejectReason || (isTeacher
      ? "이메일과 이름을 다시 확인해 주세요. 학교 이메일로 다시 신청하거나 학생회에 문의해 주세요."
      : "촬영한 학생증 사진과 학번을 다시 확인해 주세요.");
    /* 앱 안 화면(커뮤니티·인권 Ask·우산)에서 부를 때는 셸 안에 들어가는 카드로,
       #/login 주소로 들어왔을 때는 로그인 페이지 모양(authShell)으로 그린다. */
    const route = S.router.parse();
    const inApp = !["login", "welcome", "pending"].includes(route.name);
    if (inApp) {
      return h`
        ${UI.pageHead({ eyebrow: "가입", title: title || "가입이 승인되지 않았어요", sub: "재학생 인증이 거부된 계정이에요." })}
        <div class="card card-pad">
          ${UI.empty("lock", isTeacher ? "선생님 가입이 승인되지 않았어요" : "재학생 인증이 승인되지 않았어요",
            `${reason} · 우산 대여·인권 Ask·커뮤니티는 승인된 재학생만 쓸 수 있어요.`,
            h`<div class="row gap-8" style="justify-content:center;flex-wrap:wrap">
              <button class="btn" data-action="reapply-open">${reapplied ? "재신청 내용 고치기" : "다시 신청하기"}</button>
              <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
            </div>`)}
        </div>
        ${reapplied ? h`<div class="callout mt-12">${icon("clock")}<div>${me.appliedAt ? U.relative(me.appliedAt) : ""} 다시 신청했어요 · 학생회 승인을 기다리는 중이에요.</div></div>` : ""}`;
    }
    return authShell(h`
      ${steps(1, isTeacher ? "teacher" : "student")}
      <div class="pending-card">
        <div class="pending-icon" style="background:var(--danger-soft);color:var(--danger)">${icon("alert")}</div>
        <div class="pending-title">${isTeacher ? "선생님 가입이 승인되지 않았어요" : "재학생 인증이 승인되지 않았어요"}</div>
        <p class="pending-desc">${reason}</p>

        ${reapplied ? h`
          <div class="pending-note" style="display:flex;gap:6px;justify-content:center;align-items:center">
            ${icon("clock")} ${me.appliedAt ? U.relative(me.appliedAt) : ""} 다시 신청했어요 · 학생회 승인을 기다리는 중이에요.
          </div>` : ""}

        <div class="pending-info">
          <dl>
            <dt>이름</dt><dd>${me.name || "—"}</dd>
            ${isTeacher
              ? h`<dt>이메일</dt><dd>${me.email || me.authEmail || "—"}</dd>`
              : h`<dt>학번</dt><dd>${me.studentId || "—"}</dd>
                <dt>학생회</dt><dd>${me.signupRole === "council" && dept ? dept.name : "해당 없음 (일반 학생)"}</dd>`}
            <dt>거부 시각</dt><dd>${me.rejectedAt ? U.dateLabel(me.rejectedAt) + " " + U.timeLabel(me.rejectedAt) : "—"}</dd>
            ${me.reviewedBy ? h`<dt>처리</dt><dd>${me.reviewedBy}</dd>` : ""}
            ${isTeacher ? "" : h`<dt>인증 사진</dt><dd>${v?.photo ? (reapplied ? "다시 제출함 (검토 중)" : "제출된 사진 있음") : "없음 · 재신청하려면 다시 등록"}</dd>`}
          </dl>
        </div>

        ${(!isTeacher && v?.photo) ? h`
          <div class="pending-photo">
            <img src="${v.photo}" alt="제출한 학생증 사진">
            <span class="badge badge-warn">${reapplied ? "재검토 중" : "거부됨"}</span>
          </div>` : ""}

        <div class="pending-note">${reapplied
          ? "학생회가 다시 확인하면 바로 들어올 수 있어요. 그 전까지 우산·인권 Ask·커뮤니티는 쓸 수 없어요."
          : "사진이나 이름을 고쳐 다시 신청하거나, 학생회에 문의해 주세요. 우산·인권 Ask·커뮤니티는 승인된 재학생만 쓸 수 있어요."}</div>

        <div class="auth-form-actions">
          <button class="btn" data-action="reapply-open">${reapplied ? "재신청 내용 고치기" : "다시 신청하기"}</button>
          <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
          <button class="btn btn-ghost" data-action="logout">다른 계정으로 로그인</button>
        </div>
      </div>
    `);
  };

  /* ============================================================
     승인된 재학생 전용 기능 게이트
     우산 대여(#/umbrella) · 인권 Ask(#/ask) · 커뮤니티(#/community)는
     승인된(approved) 계정만 쓸 수 있다. 화면마다 다른 안내가 나오지 않도록
     세 상태를 한 곳에서 정한다.
       · 승인      → null (화면을 그대로 그린다)
       · 승인 대기 → 승인 대기 안내(심사 중 + 학생 홈)
       · 가입 거부 → 거부 안내(사유 + 다시 신청 + 학생 홈)
       · 비로그인  → 재학생 로그인 필요 안내(로그인 + 학생 홈)
     ============================================================ */
  S.views.approvedGate = function ({ title } = {}) {
    const me = store.me();
    if (me && me.status === "approved") return null;
    const label = title || "";
    if (me && me.status === "pending") return pendingGate(label);
    if (me && me.status === "rejected") return S.views.rejectedScreen({ title: label });
    return guestGate(label);
  };
  /* 이 화면이 재학생 전용이라는 것을 셸 안 카드로 알린다. */
  function gateShell(label, empty) {
    return h`
      ${label ? UI.pageHead({ eyebrow: "학생 서비스", title: label, sub: "재학생 인증을 마친 계정만 쓸 수 있어요." }) : ""}
      <div class="card card-pad">${empty}</div>`;
  }
  function pendingGate(label) {
    return gateShell(label, UI.empty("clock", "재학생 인증을 확인하고 있어요",
      `승인되면 ${label ? label + "를" : "이 기능을"} 바로 쓸 수 있어요. 보통 하루 안에 처리돼요.`,
      h`<div class="row gap-8" style="justify-content:center;flex-wrap:wrap">
        <a class="btn" href="#/pending">심사 상태 보기</a>
        <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
      </div>`));
  }
  function guestGate(label) {
    return gateShell(label, UI.empty("lock", "재학생 로그인 후 이용할 수 있어요",
      "우산 대여·인권 Ask·커뮤니티는 재학생 인증을 마친 계정만 쓸 수 있어요. 급식·시간표·학사일정·공지사항은 로그인 없이 볼 수 있어요.",
      h`<div class="row gap-8" style="justify-content:center;flex-wrap:wrap">
        <a class="btn" href="#/login" data-action="goto-login">로그인하기</a>
        <a class="btn btn-secondary" href="#/home">학생 홈으로</a>
      </div>`));
  }

  /* ── 재신청 ───────────────────────────────────────────────
     거부된 계정은 status 를 스스로 바꿀 수 없다(보안 규칙). 그래서 신청서 내용과
     신청 시각만 새로 내고, 승인·거부는 학생회·선생님이 그대로 본다. */
  S.views.reapplyModal = function () {
    const me = store.me();
    if (!me || me.status !== "rejected") return;
    const isTeacher = me.signupRole === "teacher";
    const depts = (store.state.departments || []).slice();
    const photo = S.ui.reapplyPhoto || null;
    /* 사진을 올리며 모달을 다시 그릴 때 적어 둔 값이 날아가지 않게 채워 둔다. */
    const fill = S.ui.reapplyFill || {};
    const nameVal = fill.name != null ? fill.name : (me.name || "");
    const noteVal = fill.note != null ? fill.note : (me.note || "");
    const picked = fill.dept != null ? fill.dept : (me.requestedDept || "");
    const canPhoto = !isTeacher;
    UI.modal({
      title: "다시 신청하기",
      desc: isTeacher
        ? "이름과 메모를 새로 적어 다시 신청하면 회장단·선생님이 확인합니다."
        : "학생증 사진과 이름을 다시 확인해 올려 주세요. 학생회가 확인하면 바로 들어올 수 있어요.",
      size: "modal-lg",
      body: h`
        ${me.rejectReason ? h`<div class="callout">${icon("alert")}<div>이전 신청이 거부된 사유 — <b>${me.rejectReason}</b></div></div>` : ""}
        <div class="field">
          <label class="label" for="reapplyName">이름</label>
          <input class="input" id="reapplyName" autocomplete="name" value="${nameVal}" placeholder="이름">
        </div>
        ${isTeacher
          ? h`<div class="field"><label class="label">이메일</label><div class="class-readout">${me.email || me.authEmail || "—"}</div></div>`
          : h`<div class="field"><label class="label">학번</label><div class="class-readout">${me.studentId || "—"}</div></div>`}
        ${canPhoto ? h`
          <div class="verify-box">
            ${photo ? h`
              <div class="verify-preview">
                <img src="${photo.dataUrl}" alt="학생증 사진">
                <div class="vp-meta">
                  <div class="strong" style="font-size:12.5px">학생증 · 리로스쿨</div>
                  <div class="faint" style="font-size:11px">${photo.width}×${photo.height} · ${U.bytesLabel(photo.bytes)}</div>
                  <span class="badge badge-ok mt-4">등록 완료</span>
                </div>
                <button type="button" class="icon-btn" data-action="reapply-photo-remove" aria-label="사진 다시 등록">${icon("x")}</button>
              </div>` : h`
              <div class="verify-drop">
                <span class="t">📸 학생증(리로스쿨) 사진 다시 등록</span>
                <span class="s">거부 사유를 확인하고, 이름·학번이 잘 보이는 사진으로 올려 주세요</span>
                <div class="row gap-8 mt-12" style="justify-content:center;flex-wrap:wrap">
                  <label class="btn btn-secondary btn-sm" for="reapplyPhotoCam">${icon("camera")} 카메라로 촬영</label>
                  <label class="btn btn-secondary btn-sm" for="reapplyPhotoFile">${icon("image")} 사진 첨부</label>
                </div>
                <input type="file" id="reapplyPhotoCam" accept="image/*" capture="environment" hidden data-action="reapply-photo">
                <input type="file" id="reapplyPhotoFile" accept="image/*" hidden data-action="reapply-photo">
              </div>`}
            ${(me.verification?.photo && !photo) ? h`
              <div class="helper mt-8">이전에 낸 사진이 있어요. 사진을 새로 올리지 않으면 그 사진으로 다시 심사해요.</div>` : ""}
          </div>` : ""}
        ${isTeacher ? "" : h`
          <div class="field mt-8">
            <label class="label" for="reapplyDept">학생회 소속 (선택)</label>
            <select class="select" id="reapplyDept">
              <option value="">해당 없음 (일반 학생)</option>
              ${depts.map((d) => h`<option value="${d.id}" ${picked === d.id ? "selected" : ""}>${d.name}</option>`)}
            </select>
          </div>`}
        <div class="field">
          <label class="label" for="reapplyNote">하고 싶은 말 (선택)</label>
          <textarea class="textarea" id="reapplyNote" style="min-height:72px" placeholder="예: 학생증 사진이 흐려서 다시 올렸어요.">${noteVal}</textarea>
        </div>
        <div class="login-error" id="reapplyError" role="alert"></div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="reapply-submit">재신청 보내기</button>`,
    });
  };

  /* ============================================================
     학생 정보 · 인증 사진 크게 보기(관리자)
     ============================================================ */
  S.views.studentProfileModal = function () {
    const st = store.state.student;
    const me = store.me();
    /* 학년·반은 학번에서만 나온다 — 반을 따로 물어보는 칸은 없다(20328 → 2학년 3반).
       학번은 로그인 계정과 묶여 있어 여기서 바꾸지 않는다(진급은 학생회가 일괄로 바꿔 준다). */
    const name = me?.name || st.name || "";
    const id = me?.studentId || st.studentId || "";
    const parsed = U.parseStudentId(id);
    UI.modal({
      title: "학생 정보",
      desc: "홈 인사와 시간표·내 벌점에 쓰이는 정보입니다.",
      body: h`
        <div class="field"><label class="label" for="spName">이름</label><input class="input" id="spName" value="${name}"></div>
        <div class="field"><label class="label">학번</label>
          <div class="class-readout">${id || "학번 없음"}</div>
          <div class="helper">학번은 로그인 계정과 묶여 있어 여기서 바뀌지 않아요. 진급하면 학생회가 학번을 바꾸고, 학년·반도 그 학번을 따라 함께 바뀝니다.</div>
        </div>
        <div class="field"><label class="label">학년 · 반</label>
          <div class="class-readout ${parsed ? "ok" : ""}">${parsed ? `${parsed.full} · 학번으로 확인됨` : "학번이 없어 학년·반을 알 수 없어요"}</div>
        </div>`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">취소</button>
        <button class="btn" data-action="student-profile-save">저장</button>`,
    });
  };

  S.views.verificationModal = function (userId) {
    const u = store.user(userId);
    if (!u) return;
    const v = u.verification;
    /* 학번에서 학년·반을 바로 보여 주고, 명렬표 이름과 대조한 결과도 함께 둔다. */
    const cls = U.studentClassLabel(u.studentId);
    UI.modal({
      title: `${u.name} 재학생 인증`,
      desc: `${[u.studentId || "—", cls].filter(Boolean).join(" · ")} · ${v?.type === "idcard" ? "학생증" : "학생증 · 리로스쿨"} · ${v?.uploadedAt ? U.relative(v.uploadedAt) : ""}`,
      size: "modal-lg",
      body: h`
        ${v?.photo
          ? h`<img src="${v.photo}" alt="재학생 인증 사진" style="width:100%;border-radius:12px;border:1px solid var(--line)">
              <div class="callout mt-12">${icon("lock")}<div>확인 후 승인하면 이 사진은 <b>즉시 삭제</b>됩니다. 캡처·저장하지 마세요.</div></div>`
          : h`<div class="empty">${icon("checkCircle")}<p>이미 승인되어 인증 사진이 삭제되었습니다.</p></div>`}
        ${S.views.rosterCheckBlock ? S.views.rosterCheckBlock(u) : ""}`,
      footer: h`
        <button class="btn btn-secondary" data-modal-close="1">닫기</button>
        ${u.status === "pending" ? (u.signupRole === "teacher" ? h`
          ${store.canApproveTeacher()
            ? h`<button class="btn" data-action="verify-approve" data-arg="${u.id}">선생님 승인</button>`
            : h`<span class="badge badge-warn">회장단 · 선생님 확인 대기</span>`}` : h`
          <button class="btn btn-secondary" data-action="approve-open" data-arg="${u.id}">부서 임명</button>
          <button class="btn" data-action="verify-approve" data-arg="${u.id}">재학생 승인</button>`) : ""}`,
    });
  };
})();
