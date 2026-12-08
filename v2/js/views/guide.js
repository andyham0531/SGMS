/* ============================================================
   SGMS v2 — 서비스 안내 (전교생 앱 · 0원 구조 · 로드맵)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  S.views.guide = function () {
    const depts = store.state.departments;
    const me = store.me();
    return h`
      <section class="guide-hero">
        <div class="guide-hero-main">
          <span class="badge badge-ok">서미고+ v2 · 실서비스</span>
          <h1>학생의 하루부터<br>학생회 8개 부서의 운영까지</h1>
          <p>서울미술고등학교 학생회가 만든 통합 앱입니다. 급식·시간표·학사일정은 전교생이 로그인 없이 보고, 부서 운영은 권한이 있는 임원만 사용합니다.</p>
          <div class="row gap-8 mt-16" style="flex-wrap:wrap">
            <a class="btn btn-sm" href="#/home">학생 홈 열기</a>
            ${store.isTeacher() ? "" : h`<a class="btn btn-secondary btn-sm" href="#/council">워크스페이스</a>`}
            <a class="btn btn-secondary btn-sm" href="#/login">로그인 흐름 보기</a>
          </div>
        </div>
        <div class="guide-hero-side">
          <img src="assets/sahs-emblem.png" alt="서울미술고등학교 교표">
          <div class="gh-motto">아름다움을 창조하는<br>참사람이 되자</div>
          <div class="gh-since">SINCE 1972</div>
        </div>
      </section>

      <div class="guide-stats">
        ${[["전교생", "약 450명", "로그인 없이 기본 서비스"], ["학생회", "15명", "회장단 · 7개 부서"], ["인프라 비용", "0원", "GitHub Pages + Firebase Spark"], ["설치", "PWA", "홈 화면에 추가"]].map(([k, v, s]) => h`
          <div class="guide-stat"><span class="k">${k}</span><span class="v">${v}</span><span class="s">${s}</span></div>`)}
      </div>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>학생 화면</h2><div class="sec-sub">로그인 없이 누구나 사용하는 기본 서비스</div></div></div>
        <div class="feature-grid">
          ${[
            ["sun", "오늘의 급식", "NEIS 급식 API로 월~금 점심(중식)을 매일 자동 갱신"],
            ["grid", "시간표", "우리 반 시간표와 오늘 수업, 준비물까지"],
            ["calendar", "학사일정", "시험·행사·방학을 월간/목록으로"],
            ["umbrella", "우산 대여 현황", "학번만 입력하면 대여·반납, 잔여 수량 확인"],
            ["heart", "인권부 Ask", "이름 없이 남기는 질문과 인권부 답변"],
            ["megaphone", "공지사항", "학생회 공지와 학교 홈페이지 가정통신문·수상을 한 목록에"],
            ["school", "학교 소식", "가정통신문·실기대회 수상 소식을 학교 홈페이지에서 모아서"],
            ["file", "내 벌점 조회", "본인 학번으로만 확인하는 선도 기록"],
            ["chat", "커뮤니티", "익명 글·댓글, 금칙어 필터·신고·인권부 모더레이션"],
            ["key", "재학생 인증", "리로스쿨·학생증 사진으로 가입, 승인 후 사진 삭제"],
            ["archive", "행사 아카이브", "체육제·음악회 기록과 사진을 연도별로"],
          ].map(([ic, t, d]) => h`
            <div class="feature-card">
              <span class="f-ic">${icon(ic)}</span>
              <div class="f-t">${t}</div>
              <div class="f-d">${d}</div>
            </div>`)}
        </div>
      </section>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>학생회 워크스페이스</h2><div class="sec-sub">권한이 있는 임원에게만 열리는 운영 화면</div></div><a class="sec-link" href="#/council">워크스페이스 ${icon("arrowRight")}</a></div>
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
      </section>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>역할과 권한</h2><div class="sec-sub">승인은 부장단(부장)과 선생님이 처리합니다.</div></div></div>
        <div class="card table-wrap">
          <table class="table">
            <thead><tr><th>역할</th><th>가입 승인</th><th>부서 배정</th><th>전체 열람</th><th>기획서 결재</th></tr></thead>
            <tbody>
              ${[
                [store.roleLabel("admin"), "가능", "가능", "가능", "가능"],
                [store.roleLabel("president"), "가능", "가능", "가능", "가능"],
                [store.roleLabel("vice"), "—", "—", "전체 열람", "열람"],
                ["부장단 (부서장)", "가능", "가능", "가능", "가능"],
                [store.roleLabel("teacher"), "가능", "—", "가능", "승인 · 피드백"],
                [store.roleLabel("deputy"), "—", "—", "내 부서", "—"],
                [store.roleLabel("member", { deptId: "x" }), "—", "—", "내 부서", "—"],
                [store.roleLabel("student"), "—", "—", "학생 화면", "—"],
              ].map((row) => h`<tr>${row.map((c, i) => h`<td class="${i === 0 ? "t-strong" : ""}">${c}</td>`)}</tr>`)}
            </tbody>
          </table>
        </div>
      </section>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>0원 인프라 구조</h2><div class="sec-sub">학교 예산 없이 전교생에게 배포하는 구성</div></div><span class="badge badge-ok">월 0원</span></div>
        <div class="arch-grid">
          <div class="arch-card">
            <span class="arch-ic">${icon("globe")}</span>
            <div class="arch-t">GitHub Pages</div>
            <div class="arch-d">정적 웹 호스팅 무료. 지금 쓰는 GitHub 저장소를 그대로 사용합니다.</div>
            <div class="arch-meta">HTTPS · 커스텀 도메인 선택 가능</div>
          </div>
          <div class="arch-card">
            <span class="arch-ic">${icon("lock")}</span>
            <div class="arch-t">Firebase Spark</div>
            <div class="arch-d">Google 로그인(Auth)과 Firestore 무료 한도. 450명 규모의 읽기·쓰기는 Spark로 충분합니다.</div>
            <div class="arch-meta">일일 읽기 5만 · 쓰기 2만 (무료)</div>
          </div>
          <div class="arch-card">
            <span class="arch-ic">${icon("globe")}</span>
            <div class="arch-t">Cloudflare Workers</div>
            <div class="arch-d">무료 프록시 하나로 3곳(NEIS·컴시간·학교 홈페이지)을 대신 불러, 키를 숨기고 캐시합니다.</div>
            <div class="arch-meta">하루 10만 요청 무료 · 서버 관리 없음</div>
          </div>
          <div class="arch-card">
            <span class="arch-ic">${icon("meal")}</span>
            <div class="arch-t">NEIS 오픈 API</div>
            <div class="arch-d">급식·학사일정을 교육정보 개방 포털에서 무료로 받아옵니다.</div>
            <div class="arch-meta">무료 API 키 발급 · 일 호출 제한 내 사용</div>
          </div>
          <div class="arch-card">
            <span class="arch-ic">${icon("grid")}</span>
            <div class="arch-t">PWA</div>
            <div class="arch-d">홈 화면에 추가하면 앱처럼 열립니다. 설치 비용·심사 없이 배포됩니다.</div>
            <div class="arch-meta">manifest + service worker</div>
          </div>
        </div>
        <div class="callout mt-12">${icon("info")}<div>무료 한도는 <b>2026년 기준 Firebase Spark 정책</b>이며, 사용량이 늘면 Blaze 전환 또는 캐시·페이지네이션으로 조정합니다. 현재 구조(Storage 미사용 · 이미지 압축 저장)는 Spark 한도 안에서 동작합니다.</div></div>

        <div class="sec-head mt-24">
          <div>
            <h2>학교 데이터가 앱까지 오는 길</h2>
            <div class="sec-sub">급식·학사일정·시간표·소식은 세 곳에서 오고, 모두 같은 무료 Worker를 지나갑니다.</div>
          </div>
          <span class="badge badge-info">설계도 · 아직 연결 전</span>
        </div>
        <div class="card card-pad">
          <div class="timeline">
            <div class="timeline-item ok"><b>1. 학생 기기 (PWA)</b><div class="faint">화면은 저장된 캐시를 먼저 그리고, 없거나 오래됐을 때만 Worker에 요청합니다. 실패하면 마지막 값을 그대로 보여 줍니다.</div></div>
            <div class="timeline-item ok"><b>2. Cloudflare Worker (무료)</b><div class="faint">NEIS 인증키를 환경변수에 보관하고, 원본 사이트의 응답을 풀어(디코딩·HTML 추출) 필요한 모양의 JSON으로 바꿉니다. 같은 요청은 6시간 동안 캐시해 원본에는 하루 몇 번만 갑니다.</div></div>
            <div class="timeline-item"><b>3. 원본 3곳</b><div class="faint">NEIS(급식·학사일정) · 컴시간 알리미(학급 시간표) · 서울미술고등학교 홈페이지(가정통신문·수상내역)</div></div>
          </div>
        </div>
        <div class="card table-wrap mt-12">
          <table class="table">
            <thead><tr><th>원본</th><th>가져오는 것</th><th>Worker가 하는 일</th><th class="num">캐시</th></tr></thead>
            <tbody>
              ${[
                ["NEIS 오픈 API", "오늘 급식 · 학사일정", "인증키를 붙여 호출하고, 급식의 줄바꿈 태그와 알레르기 번호((5.6.10))를 배열로 나눠 정리", "6시간"],
                ["컴시간 알리미", "학년·반 시간표", "학교 코드 조회 → 학급 시간표 요청 → 원본 인코딩을 풀어 과목·교시 배열로", "1시간"],
                ["학교 홈페이지", "가정통신문 · 실기대회 수상", "홈페이지 HTML의 게시판 목록에서 제목·날짜 쌍만 추출(아래 구조)", "6시간"],
              ].map(([a, b, c, d]) => h`<tr><td class="t-strong">${a}</td><td>${b}</td><td>${c}</td><td class="num">${d}</td></tr>`)}
            </tbody>
          </table>
        </div>
        <div class="grid grid-2 mt-12">
          <div class="card card-pad">
            <div class="kicker">왜 프록시를 거치나</div>
            <ul class="rule-list mt-8">
              <li><b>키 노출 방지</b> — NEIS 인증키를 앱 코드에 넣으면 누구나 볼 수 있어, Worker 환경변수에만 둔다.</li>
              <li><b>CORS</b> — 브라우저에서 다른 사이트를 직접 부르면 막히는 경우가 많아, Worker가 대신 받아 온다.</li>
              <li><b>호출량</b> — 450명이 각자 부르면 하루 수천 번. Worker가 캐시해 원본에는 6시간에 한 번만 간다.</li>
              <li><b>한 곳만 고치기</b> — 사이트 구조가 바뀌어도 고칠 곳은 Worker 한 파일이다.</li>
            </ul>
          </div>
          <div class="card card-pad">
            <div class="kicker">학교 홈페이지에서 읽는 부분</div>
            <p class="muted" style="font-size:11.5px;line-height:1.7;margin-top:6px">
              서울미술고등학교 홈페이지 첫 화면은 게시판 목록을 <b>서버에서 그려서</b> 내려줍니다.
              가정통신문·수상내역 칸마다 <code>.ellipsis</code>(제목)와 <code>p.date</code>(날짜)가 한 쌍으로 있어,
              이 둘만 읽으면 목록이 됩니다. 원문 보기는 게시판으로 링크합니다.
            </p>
            <div class="callout callout-muted mt-12">${icon("alert")}<div>학교 홈페이지와 컴시간 알리미는 공식 오픈 API가 아닙니다. 구조가 바뀌면 수집이 멈출 수 있어, 실패하면 앱은 마지막 목록과 “확인한 날짜”를 그대로 보여 줍니다.</div></div>
          </div>
        </div>
        <div class="callout mt-12">${icon("info")}<div>Cloudflare Workers 무료 한도(2026년 기준 하루 10만 요청)와 각 사이트의 이용 조건은 배포 전에 다시 확인합니다. 원본 사이트는 하루 몇 번만 부르도록 간격을 두고, 수집한 것은 제목·날짜처럼 공개된 정보만 담습니다.</div></div>
        <div class="grid grid-2 mt-12">
          <div class="card card-pad">
            <div class="kicker">0원 푸시 알림</div>
            <p class="muted" style="font-size:12px;line-height:1.65;margin-top:6px">Android Chrome과 iOS 16.4+ 홈 화면 PWA는 <b>FCM Web Push</b>를 무료로 받을 수 있어요. 공지·D-Day·Ask 답변·결재 결과만 보냅니다.</p>
          </div>
          <div class="callout">${icon("bell")}<div>iPhone은 <b>공유 → 홈 화면에 추가 → 알림 허용</b> 3단계로 설정합니다.</div></div>
        </div>
      </section>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>확장 로드맵</h2><div class="sec-sub">웹 → PWA → 앱스토어</div></div></div>
        <div class="roadmap">
          ${[
            ["01", "웹 배포", "GitHub Pages · Firebase 실시간 연동", "적용 완료", "done"],
            ["02", "PWA 설치", "홈 화면 추가 · 오프라인 캐시", "적용 완료", "now"],
            ["03", "Capacitor 래핑", "Android · iOS 네이티브 껍데기", "학생회 요청 시", ""],
            ["04", "스토어 출시", "Play Store · App Store 심사", "장기 계획", ""],
          ].map(([n, t, d, s, cls]) => h`
            <div class="road-step ${cls}">
              <span class="n">${n}</span>
              <div><div class="t">${t}</div><div class="d">${d}</div><div class="s">${s}</div></div>
            </div>`)}
        </div>
        <div class="grid grid-2 mt-12">
          <div class="card card-pad">
            <div class="kicker">스토어 심사에서 준비할 것</div>
            <ul class="rule-list mt-8">
              <li>앱다운 화면과 오프라인 동작 (기능 부족 지적 방지)</li>
              <li>개인정보 처리방침 · 계정 삭제 경로</li>
              <li>학교 공식 앱임을 확인할 수 있는 자료</li>
              <li>만 14세 미만 계정 처리 정책 (보호자 동의)</li>
              <li>테스트 계정과 심사용 안내문</li>
            </ul>
          </div>
          <div class="callout callout-warn">${icon("alert")}<div>스토어 출시는 <b>학교·학생회의 공식 승인</b>이 필요합니다. 개인 계정으로 학교 이름을 사용한 앱을 올리면 심사에서 거절될 수 있어요. 그전까지는 PWA로 배포합니다.</div></div>
        </div>
      </section>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>개인정보와 보안</h2><div class="sec-sub">명렬표 노출 사고 이후 정리한 원칙</div></div></div>
        <div class="grid grid-3">
          ${[
            ["lock", "명렬표 비공개", "431명 명단은 Firestore에만 저장하고 GitHub에는 올리지 않습니다."],
            ["key", "Google 로그인", "학생회 계정은 학교 Google 계정으로 인증하고, 관리자가 승인합니다."],
            ["users", "최소 권한", "부서원은 자기 부서만, 선생님은 결재와 현황만 열람합니다."],
          ].map(([ic, t, d]) => h`
            <div class="card card-pad">
              <span class="stat-icon">${icon(ic)}</span>
              <div class="strong mt-12">${t}</div>
              <p class="muted" style="font-size:12px;line-height:1.65;margin-top:4px">${d}</p>
            </div>`)}
        </div>
        <div class="callout mt-12">${icon("info")}<div>이 앱은 <b>Firebase(sgms-cdd40) 실서비스</b>로 동작합니다. 공지·게시글·제출물·기록은 실제 사용자가 만든 것만 쌓이며, <b>처음 상태는 0건</b>입니다. 학교 주소·전화는 학교 공식 홈페이지에서 확인한 정보입니다.</div></div>
      </section>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>계정과 권한</h2><div class="sec-sub">재학생은 학번으로, 선생님은 이메일로 가입 신청하고 승인 후 사용합니다.</div></div></div>
        <div class="grid grid-2">
          <div class="card card-pad">
            <div class="kicker">가입과 승인</div>
            <div class="stack-16 mt-8">
              ${[["1. 회원가입 신청", "재학생 — 학번·이름·비밀번호 + 학생증(리로스쿨) 사진 / 선생님 — 이메일·이름·비밀번호"], ["2. 확인", "재학생은 부장단·선생님이 사진과 학번을, 선생님은 회장단·선생님이 이메일과 이름을 확인"], ["3. 승인", "일반 학생은 앱 전체, 학생회는 부서 워크스페이스, 선생님은 결재함·전 부서 열람"], ["4. 최초 관리자", "20328 함석민 · 승인 없이 최고 관리자로 시작"]].map(([t, d]) => h`
                <div><div style="font-size:12.5px;font-weight:600">${t}</div><div class="faint" style="font-size:10.5px;line-height:1.5">${d}</div></div>`)}
            </div>
            <a class="btn btn-secondary btn-sm btn-block mt-12" href="#/login">로그인 · 회원가입 화면</a>
          </div>
          <div class="card card-pad">
            <div class="kicker">디자인 기준</div>
            <div class="stack-16 mt-8">
              ${UI.kv("메인 컬러", "DIC-2412s*1 · #32387A")}
              ${UI.kv("보조", "gray-70 #595B60 · gray-40 #9EA2AA")}
              ${UI.kv("서체", "Pretendard")}
              ${UI.kv("교표", "서울미술고 상징 · 원본 사용")}
              ${UI.kv("접근성", "포커스 링 · reduced motion 대응")}
            </div>
          </div>
        </div>
      </section>

      <section class="guide-sec">
        <div class="sec-head"><div><h2>연동 상태</h2><div class="sec-sub">계정·데이터·나이스 연동이 모두 실제 서비스로 연결되어 있습니다.</div></div></div>
        <div class="card card-pad">
          <div class="timeline">
            <div class="timeline-item ok"><b>1. Firebase 실시간 연동</b><div class="faint">Cloud Firestore v2_* · 실시간 동기화</div></div>
            <div class="timeline-item ok"><b>2. 계정 · 승인 체계</b><div class="faint">학번 로그인 · 재학생 인증 · 부서 승인</div></div>
            <div class="timeline-item ok"><b>3. 보안 규칙 게시</b><div class="faint">기존 8개 컬렉션 유지 + v2_* 규칙</div></div>
            <div class="timeline-item ok"><b>4. 나이스 연동</b><div class="faint">급식 · 학사일정 · 학급 시간표 (B10 / 7010185)</div></div>
            <div class="timeline-item"><b>5. 명렬표 업로드</b><div class="faint">관리자 콘솔 → 명렬표 (431명)</div></div>
            <div class="timeline-item"><b>6. GitHub Pages 배포 · PWA</b><div class="faint">홈 화면 추가 · 오프라인 캐시</div></div>
            <div class="timeline-item"><b>7. 주 1회 소식 확인 루틴</b><div class="faint">새 가정통신문·수상이 있으면 목록 교체</div></div>
          </div>
          <div class="callout mt-16">${icon("checkCircle")}<div>1~4번은 이미 실제로 동작합니다. 명렬표만 관리자 콘솔에서 한 번 올리면 가입 신청의 이름 확인과 선도부 기록 조회가 켜집니다.</div></div>
        </div>
      </section>
    `;
  };
})();
