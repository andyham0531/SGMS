/* ============================================================
   SGMS v2 — 서비스 안내 (학생 · 학생회 · 선생님 사용 안내)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.views.guide = function () {
    const me = store.me();
    const depts = (store.state.departments || []).filter((d) => d.id !== "exec");
    const council = store.isCouncilMember() || store.isTeacher();
    const studentRows = [
      ["meal", "급식", "이번 주 점심 메뉴를 요일별로 봅니다. 월요일부터 금요일까지예요."],
      ["grid", "시간표", "홈에서 내 반 주간 시간표(월~금 1~7교시)를 바로 봅니다. 주말에는 다음 등교 주가 보이고, 오늘 요일·지금 교시는 색으로 표시해요. 시간표 화면에서는 다른 반도 골라 볼 수 있어요(나갔다 들어오면 다시 내 반)."],
      ["calendar", "학사일정", "시험·행사·휴업일을 한 달력으로 봅니다. 다음 달로 넘겨 볼 수 있고, 내 일정도 함께 넣을 수 있어요."],
      ["megaphone", "공지사항", "학생회 공지와 행사 안내를 봅니다. 학교 홈페이지의 가정통신문·수상 소식은 ‘가정통신문 · 수상’에서 따로 볼 수 있어요."],
      ["heart", "인권 Ask", "인권부에 이름 없이 묻고 답변을 받습니다. 재학생 인증을 마친 계정만 쓸 수 있어요."],
      ["chat", "커뮤니티", "이름을 숨기거나 밝혀서 글과 댓글을 남깁니다. 신고하면 인권부가 확인해요. 재학생 인증 후에 열려요."],
      ["umbrella", "우산 대여", "학생회실 앞에서 우산을 빌리고, 반납할 때는 우산꽂이에 꽂은 사진으로 인증합니다. 재학생 인증 후 본인 학번으로만 가능해요."],
      ["file", "내 벌점", "내 선도 기록과 확정된 벌점을 봅니다. 다른 사람 기록은 보이지 않아요."],
      ["user", "내 정보", "하단 탭 「내 정보」에서 프로필·알림 설정·학생회 모드 전환·로그아웃을 해요."],
    ];
    const teacherRows = [
      ["checkCircle", "결재함", "부서가 올린 기획안·예산안·보고서를 확인하고 승인합니다."],
      ["users", "가입 승인", "재학생·선생님 가입 신청을 확인해 승인합니다. 명렬표도 여기에서 봅니다."],
      ["sun", "아침선도 벌점", "아침선도 기록을 보고 벌점을 부여합니다. 나이스 입력 여부도 표시돼요."],
      ["meal", "급식선도", "급식선도 기록과 누적 횟수를 봅니다."],
      ["chat", "메시지", "부서 방과 1:1 대화로 임원·선생님과 이야기합니다."],
    ];
    return h`
      <div class="app-screen">
        <section class="guide-hero">
          <div class="guide-hero-main">
            <span class="badge badge-ok">서울미술고등학교+</span>
            <h1>학생의 하루와<br>학생회 운영을 한 곳에서</h1>
            <p>급식·시간표·학사일정·공지까지 매일 쓰는 화면을 모은 앱이에요. 학생회는 부서 일정과 문서 결재를 같은 곳에서 처리합니다.</p>
            <div class="row gap-8 mt-16" style="flex-wrap:wrap">
              <a class="btn btn-sm" href="#/home">학생 홈 열기</a>
              ${council ? h`<a class="btn btn-secondary btn-sm" href="#/council">학생회 워크스페이스</a>` : ""}
              ${me ? "" : h`<a class="btn btn-secondary btn-sm" href="#/welcome">로그인 · 가입</a>`}
            </div>
          </div>
          <div class="guide-hero-side">
            <img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표">
            <div class="gh-motto">아름다움을 창조하는<br>참사람이 되자</div>
          </div>
        </section>

        <section class="guide-sec">
          <div class="sec-head"><div><h2>학생 화면</h2><div class="sec-sub">급식·시간표·학사일정·공지사항은 로그인 없이 볼 수 있고, 우산 대여·인권 Ask·커뮤니티는 재학생 인증 후에 열려요.</div></div></div>
          <div class="feature-grid">
            ${studentRows.map(([ic, t, d]) => h`
              <div class="feature-card">
                <span class="f-ic">${icon(ic)}</span>
                <div class="f-t">${t}</div>
                <div class="f-d">${d}</div>
              </div>`)}
          </div>
        </section>

        ${council ? h`
        <section class="guide-sec">
          <div class="sec-head"><div><h2>학생회 워크스페이스</h2><div class="sec-sub">부서 임원과 선생님에게 열리는 운영 화면이에요.</div></div></div>
          <div class="dept-guide-grid">
            ${depts.map((d) => h`
              <a class="dept-guide" href="#/dept/${d.id}" data-dept="${d.id}">
                <span class="dg-ic">${icon(d.icon)}</span>
                <span class="dg-body">
                  <span class="dg-name">${d.name}</span>
                  <span class="dg-desc">${d.desc}</span>
                  <span class="dg-link">열기 ${icon("arrowRight")}</span>
                </span>
              </a>`)}
          </div>
          <div class="grid grid-2 mt-16">
            <div class="card card-pad">
              <div class="kicker">부서에서 하는 일</div>
              <ul class="rule-list mt-8">
                <li><b>일정</b> — 부서 일정을 등록하고 학생회 전체 일정과 함께 봅니다.</li>
                <li><b>문서</b> — 기획안·예산안·보고서를 부서 도구에서 작성해 결재로 올립니다.</li>
                <li><b>선도</b> — 아침선도·급식선도 조를 짜고 기록을 남깁니다.</li>
                <li><b>메시지</b> — 부서 방과 전체 톡에서 이야기합니다.</li>
              </ul>
            </div>
            <div class="card card-pad">
              <div class="kicker">문서가 결재되는 순서</div>
              <ul class="rule-list mt-8">
                <li>1. 부서에서 문서를 작성하고 제출해요.</li>
                <li>2. 담당 부서장이나 선생님이 내용을 확인해 승인하거나 수정을 요청해요.</li>
                <li>3. 승인이 끝나면 결재함에서 처리 결과를 볼 수 있어요.</li>
              </ul>
            </div>
          </div>
        </section>` : ""}

        <section class="guide-sec">
          <div class="sec-head"><div><h2>선생님 화면</h2><div class="sec-sub">선생님 계정으로 로그인하면 아래 메뉴가 열려요.</div></div></div>
          <div class="feature-grid">
            ${teacherRows.map(([ic, t, d]) => h`
              <div class="feature-card">
                <span class="f-ic">${icon(ic)}</span>
                <div class="f-t">${t}</div>
                <div class="f-d">${d}</div>
              </div>`)}
          </div>
        </section>

        <section class="guide-sec">
          <div class="sec-head"><div><h2>계정과 가입</h2><div class="sec-sub">재학생은 학번으로, 선생님은 이메일로 가입하고 학생회·선생님 확인을 거쳐요.</div></div></div>
          <div class="grid grid-2">
            <div class="card card-pad">
              <div class="kicker">가입과 승인</div>
              <div class="stack-16 mt-8">
                ${[
                  ["1. 가입 신청", "재학생은 학번·이름·비밀번호와 학생증(리로스쿨) 사진을, 선생님은 이메일·이름·비밀번호를 넣어요."],
                  ["2. 확인", "부장단과 선생님이 신청 내용을 확인해요."],
                  ["3. 승인", "승인되면 학생 화면을, 학생회는 부서 워크스페이스를 함께 쓸 수 있어요."],
                  ["4. 비밀번호", "잊었을 때는 담임 선생님이나 학생회에 알려 주세요. 선생님은 이메일로 다시 받을 수 있어요."],
                ].map(([t, d]) => h`
                  <div><div style="font-size:12.5px;font-weight:600">${t}</div><div class="faint" style="font-size:10.5px;line-height:1.5">${d}</div></div>`)}
              </div>
              <a class="btn btn-secondary btn-sm btn-block mt-12" href="#/welcome">로그인 · 회원가입</a>
            </div>
            <div class="card card-pad">
              <div class="kicker">알림 켜기</div>
              <p class="muted" style="font-size:12px;line-height:1.7;margin-top:6px">
                아이폰은 <b>공유 → 홈 화면에 추가</b>로 앱을 설치한 뒤 알림을 허용하면 공지·답변·벌점 알림을 받을 수 있어요.
                안드로이드는 브라우저 메뉴에서 <b>홈 화면에 추가</b>를 고르면 됩니다.
              </p>
              <div class="callout callout-muted mt-12">${icon("bell")}<div>알림은 홈 화면에 추가한 앱에서만 와요. 브라우저 탭으로 열면 오지 않습니다.</div></div>
              ${S.install && S.install.isStandalone() ? "" : h`<button type="button" class="btn btn-secondary btn-sm btn-block mt-12" data-action="install-guide">📲 홈 화면에 추가 방법 보기</button>`}
            </div>
          </div>
        </section>

        <section class="guide-sec">
          <div class="sec-head"><div><h2>개인정보</h2><div class="sec-sub">필요한 사람만, 필요한 만큼 봐요.</div></div></div>
          <div class="grid grid-3">
            ${[
              ["lock", "내 기록은 나만", "벌점·우산 기록은 본인 학번으로만 조회돼요."],
              ["users", "명단은 비공개", "명렬표는 앱 안의 권한 있는 화면에서만 보고, 공개 저장소에는 올리지 않아요."],
              ["key", "권한만큼만", "부서원은 자기 부서를, 선생님은 결재와 선도 기록을 봐요."],
            ].map(([ic, t, d]) => h`
              <div class="card card-pad">
                <span class="stat-icon">${icon(ic)}</span>
                <div class="strong mt-12">${t}</div>
                <p class="muted" style="font-size:12px;line-height:1.65;margin-top:4px">${d}</p>
              </div>`)}
          </div>
        </section>
      </div>`;
  };
})();
