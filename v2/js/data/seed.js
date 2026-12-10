/* ============================================================
   SGMS v2 — 초기 상태 (실서비스용)

   · 실제 사용을 시작할 때의 "빈" 상태만 만든다.
     공지·게시글·제출물·포스터·예산·아카이브·메시지·벌점·우산 대여 기록은
     모두 0건에서 시작하고, 실제 사용자가 Firestore에 쌓는다.
   · 남기는 것: 학교 기본 메타(학교명·주소·대표번호), 부서 8개,
     기본 채널 틀(전체 1 + 부서 8), 선도 근무 규칙, 우산 15자루(전부 대여 가능).
   · 계정은 함석민(andyham0531@gmail.com) 1명만 로그인 시 자동으로 최초 관리자로
     연결되고, 나머지 임원·학생은 Google 로그인 → 가입 신청 → 승인으로 들어온다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  /* ── 급식선도 운영 기준 (2026-12-07 학생회 확정) ────────────
     · 학생회는 1·2학년이 각 8명씩 — 8개 조(A~H조)에 2명씩 들어간다.
     · 시간은 12:00 – 12:25 (급식실 입구).
     · 학년은 1학년 → 2학년 순서로 주 단위 격주 (3학년은 서지 않는다).
     이 값은 화면에서 바꾸는 설정이 아니라 학생회가 정한 운영 기준이라 코드에 둔다.
     Firestore `v2_meta/duty` 에 예전 값(12:20–13:20 · [2,3,1])이 저장돼 있어도
     store.js(불러올 때 맞추기)와 db.js(문서 한 번 고치기)가 이 기준으로 맞춘다. */
  const LUNCH_STANDARD = {
    cfgVersion: 2,
    start: "12:00",
    end: "12:25",
    place: "급식실 입구",
    anchor: "2026-12-07",
    gradeCycle: [1, 2],
    teams: ["A조", "B조", "C조", "D조", "E조", "F조", "G조", "H조"],
    perDay: 2,
  };
  S.lunchStandard = LUNCH_STANDARD;

  const now = () => new Date();
  const ymd = (d) => {
    const x = d || now();
    const p = (n) => String(n).padStart(2, "0");
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
  };

  S.seed = function () {
    const currentYear = now().getFullYear();

    /* 부서 8개 — 학생회 조직도. 부서장(leadId)은 실제 계정이 승인될 때 지정한다. */
    const departments = [
      { id: "exec", name: "회장단", short: "회장", icon: "star", color: "#2b3f6b",
        desc: "전교회장·전교부회장이 학생회 전체 운영을 총괄합니다.", purpose: "학생회 운영 총괄 · 일정·결재·회의 조율", leadId: null },
      { id: "seondo", name: "선도부", short: "선도", icon: "shield", color: "#3d4a8f",
        desc: "아침·급식 선도와 우산 대여를 운영합니다.", purpose: "학생 생활 지도와 학교 시설 운영 지원", leadId: null },
      { id: "rights", name: "인권부", short: "인권", icon: "heart", color: "#6b4c8a",
        desc: "학생회 공식 Ask로 학생의 목소리를 듣습니다.", purpose: "학생 권리 보호 · 의견 수렴", leadId: null },
      { id: "promo", name: "홍보부", short: "홍보", icon: "megaphone", color: "#96405a",
        desc: "공식 인스타그램과 유튜브를 운영합니다.", purpose: "학생회 활동 기록과 홍보", leadId: null },
      { id: "budget", name: "총무부", short: "총무", icon: "wallet", color: "#2f6b70",
        desc: "예산 관리표와 행사별 예산안을 작성합니다.", purpose: "학생회 예산의 투명한 집행", leadId: null },
      { id: "arts", name: "문예부", short: "문예", icon: "palette", color: "#9a5a36",
        desc: "모든 행사의 포스터와 디자인 자산을 만듭니다.", purpose: "행사 시각 디자인과 아카이빙", leadId: null },
      { id: "planning", name: "기획부", short: "기획", icon: "pen", color: "#4b6a48",
        desc: "행사 기획서를 쓰고 선생님께 결재를 올립니다.", purpose: "행사 기획과 교내 결재", leadId: null },
      { id: "sports", name: "체육부", short: "체육", icon: "trophy", color: "#8a3f3b",
        desc: "체육제를 총괄하고 매년 기록을 인수인계합니다.", purpose: "체육 행사 운영과 연도별 아카이브", leadId: null },
    ];

    /* 기본 채널 틀 — 학생만 톡 1개 + 전체 톡(학생·선생님) 1개 + 부서 8개. 대화는 비어 있다.
       · students : 학생만 있는 방(선생님에게는 목록에도 열리지 않는다). 학생의 메인방.
       · general  : 학생과 선생님이 함께 있는 방. 선생님의 메인방. */
    const channels = [
      { id: "students", name: "학생만 톡", type: "all", studentsOnly: true, desc: "학생만 보는 방" },
      { id: "general", name: "전체 톡", type: "all", desc: "학생·선생님 함께 보는 방" },
      ...departments.map((d) => ({
        id: "dept-" + d.id,
        name: d.name,
        type: "dept",
        deptId: d.id,
        desc: d.name + " 업무 채널",
      })),
    ];

    /* 학교 공식 홈페이지(seoul-art.sen.hs.kr)에서 확인한 학교 기본 정보 */
    const schoolSite = {
      name: "서울미술고등학교",
      url: "https://seoul-art.sen.hs.kr/",
      address: "[08802] 서울 관악구 남부순환로247길 26 (봉천동, 서울미술고등학교)",
      phone: "02-872-2111",
      phoneNote: "02-872-2111 ~3",
      fax: "02-872-2115",
      mapUrl: "https://seoul-art.sen.hs.kr/14973/subMenu.do",
      mealUrl: "https://seoul-art.sen.hs.kr/51438/subMenu.do",
      boards: {
        letter: { label: "가정통신문", url: "https://seoul-art.sen.hs.kr/30187/subMenu.do" },
        award: { label: "외부 실기대회 / 공모전 수상내역", url: "https://seoul-art.sen.hs.kr/30448/subMenu.do" },
      },
      verified: "2026-12-07",
    };

    /* 선도 근무 규칙 (2026학년도 학생회 확인 사항 — 기록이 아니라 운영 규칙) */
    const seondo = {
      duty: {
        morning: {
          weekday: 1, start: "07:30", end: "08:55",
          place: "정문 · 중앙 현관",
          leaders: [],
          teacher: "학생부 선생님",
          note: "선도부장과 차장이 함께 서고, 학생부 선생님이 지도합니다.",
        },
        lunch: Object.assign({}, LUNCH_STANDARD, {
          gradeCycle: LUNCH_STANDARD.gradeCycle.slice(),
          teams: LUNCH_STANDARD.teams.slice(),
          /* 조원은 개인정보라 비워 둔다 — 선도부가 화면에서 정한다. */
          rosters: { "A조": [], "B조": [], "C조": [], "D조": [], "E조": [], "F조": [], "G조": [], "H조": [] },
          rostersSavedAt: null,
        }),
      },
      records: [],
      lunchCounts: {},
      morningRecords: [],
      /* 학교 비품 — 우산 15자루. 대여 기록은 비어 있다. */
      umbrellas: Array.from({ length: 15 }, (_, i) => ({ number: i + 1, status: "free" })),
    };

    return {
      version: 4,
      meta: {
        createdAt: now().toISOString(),
        currentYear,
        viewYear: currentYear,
        mode: "live",
        school: "서울미술고등학교",
        motto: "아름다움을 창조하는 참사람이 되자",
      },
      session: { userId: null },

      /* 전교생 화면 */
      student: { studentId: "", name: "", className: "", grade: "" },
      meals: [],
      timetable: { className: "", days: [] },
      electives: [],
      personalEvents: [],

      /* 공지 · 커뮤니티 · 일정 */
      studentNotices: [],
      community: { blocked: [], posts: [] },
      /* 내 계정에만 저장되는 개인 상태 (좋아요·북마크·숨김·차단한 닉네임)
         — 게시글 문서(v2_posts)에 넣으면 모두에게 보이므로 프로필 문서에 둔다. */
      myCommunity: { liked: [], bookmarked: [], hidden: [], blocked: [] },
      schoolSchedule: [],
      events: [],
      notifications: [],
      todos: [],
      activity: [],

      /* 학교 정보 */
      schoolSite,
      schoolFeed: [],

      /* 학생회 */
      departments,
      channels,
      users: [],
      roster: {},
      messages: {},
      readAt: {},
      reviewNotes: {},

      /* 선도부 */
      seondo,

      /* 부서 워크스페이스 */
      rights: { asks: [], faqs: [] },
      promo: { posts: [], requests: [], videos: [] },
      budget: { year: currentYear, total: 0, events: [], expenses: [], orderReports: [] },
      arts: { requests: [], posters: [], feedback: [] },
      planning: { proposals: [] },
      exec: { minutes: [] },
      minutes: [],
      sports: {
        title: "", date: "", place: "",
        teams: [],
        bracket: { quarters: [], semis: [], final: [] },
        timeline: [],
        archive: [],
        sportsList: ["피구", "농구", "줄다리기", "계주", "응원전", "이어달리기"],
        checklist: [],
        reports: [],
      },
      archive: [],
    };
  };
})();
