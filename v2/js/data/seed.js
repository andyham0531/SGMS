/* ============================================================
   SGMS v2 — demo seed data
   모든 인물·학번은 화면 확인용 가상 데이터입니다.
   (실제 명렬표는 시험 후 Firebase에만 업로드하며 이 파일에 넣지 않습니다.)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;

  S.seed = function () {
    const at = (offset, hour = 9, min = 0) => {
      const d = U.day(offset);
      d.setHours(hour, min, 0, 0);
      return d.toISOString();
    };
    const day = (offset) => U.ymd(U.day(offset));

    const departments = [
      { id: "exec", name: "회장단", short: "회장", icon: "star", color: "#2b3f6b",
        desc: "전교회장·전교부회장이 학생회 전체 운영을 총괄합니다.", purpose: "학생회 운영 총괄 · 일정·결재·회의 조율", leadId: "u2" },
      { id: "seondo", name: "선도부", short: "선도", icon: "shield", color: "#3d4a8f",
        desc: "아침·급식 선도와 우산 대여를 운영합니다.", purpose: "학생 생활 지도와 학교 시설 운영 지원", leadId: "u1" },
      { id: "rights", name: "인권부", short: "인권", icon: "heart", color: "#6b4c8a",
        desc: "학생회 공식 Ask로 학생의 목소리를 듣습니다.", purpose: "학생 권리 보호 · 의견 수렴", leadId: "u5" },
      { id: "promo", name: "홍보부", short: "홍보", icon: "megaphone", color: "#96405a",
        desc: "공식 인스타그램과 유튜브를 운영합니다.", purpose: "학생회 활동 기록과 홍보", leadId: "u7" },
      { id: "budget", name: "총무부", short: "총무", icon: "wallet", color: "#2f6b70",
        desc: "예산 관리표와 행사별 예산안을 작성합니다.", purpose: "학생회 예산의 투명한 집행", leadId: "u9" },
      { id: "arts", name: "문예부", short: "문예", icon: "palette", color: "#9a5a36",
        desc: "모든 행사의 포스터와 디자인 자산을 만듭니다.", purpose: "행사 시각 디자인과 아카이빙", leadId: "u11" },
      { id: "planning", name: "기획부", short: "기획", icon: "pen", color: "#4b6a48",
        desc: "행사 기획서를 쓰고 선생님께 결재를 올립니다.", purpose: "행사 기획과 교내 결재", leadId: "u13" },
      { id: "sports", name: "체육부", short: "체육", icon: "trophy", color: "#8a3f3b",
        desc: "체육제를 총괄하고 매년 기록을 인수인계합니다.", purpose: "체육 행사 운영과 연도별 아카이브", leadId: "u15" },
    ];

    const verificationImg = (name, id, kind = "riroschool") => {
      const label = kind === "idcard" ? "STUDENT ID" : "RIROSCHOOL";
      const title = kind === "idcard" ? "서울미술고등학교 학생증" : "리로스쿨 · 내 정보";
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="220" viewBox="0 0 360 220">
        <rect width="360" height="220" fill="#f2f3f7"/>
        <rect width="360" height="54" fill="#32387a"/>
        <text x="18" y="24" font-family="sans-serif" font-size="10" fill="#c9cdec" letter-spacing="2">${label}</text>
        <text x="18" y="43" font-family="sans-serif" font-size="15" font-weight="700" fill="#ffffff">${title}</text>
        <rect x="18" y="74" width="70" height="88" rx="6" fill="#dfe3f3"/>
        <circle cx="53" cy="104" r="16" fill="#b7bfe0"/>
        <rect x="33" y="126" width="40" height="6" rx="3" fill="#b7bfe0"/>
        <text x="104" y="90" font-family="sans-serif" font-size="9" fill="#8b8f99">이름</text>
        <text x="104" y="108" font-family="sans-serif" font-size="15" font-weight="700" fill="#1b1d22">${name}</text>
        <text x="104" y="132" font-family="sans-serif" font-size="9" fill="#8b8f99">학번</text>
        <text x="104" y="150" font-family="sans-serif" font-size="13" fill="#32387a">${id}</text>
        <text x="104" y="174" font-family="sans-serif" font-size="8" fill="#9ea2aa">2026학년도 · 재학생 확인용 예시 이미지</text>
        <text x="286" y="196" font-family="sans-serif" font-size="7" fill="#b6bac2">DEMO</text>
      </svg>`;
      return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    };

    /* ── 2026학년도 학생회 임원 (16명 · 활동 15명) ──
       이름·직책은 학생회가 확인해 준 실제 명단이고,
       학번·이메일은 앱에 올리지 않는다(개인정보 최소 수집).
       함석민(선도부장)만 본인 계정 정보를 그대로 쓴다. */
    const users = [
      { id: "u1", name: "함석민", studentId: "20328", email: "andyham0531@gmail.com", role: "member",
        position: "선도부장", deptId: "seondo", status: "approved", verified: true, joinedAt: "2026-03-02",
        lastActive: at(0, 22, 40), note: "서울미술고등학교+를 만들고 운영합니다." },
      { id: "u2", name: "박소윤", studentId: "", email: "", role: "president",
        position: "전교회장", deptId: "exec", status: "approved", verified: true, joinedAt: "2026-03-02",
        lastActive: at(0, 21, 10), note: "" },
      { id: "u3", name: "서민성", studentId: "", email: "", role: "vice",
        position: "전교부회장", deptId: "exec", status: "approved", verified: true, joinedAt: "2026-03-02",
        transferred: true, transferredAt: "2026-11", lastActive: at(-31, 18, 0), note: "전출로 자리가 비었습니다." },
      { id: "u4", name: "백승주", studentId: "", email: "", role: "member",
        position: "선도부 차장", deptId: "seondo", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 19, 20), note: "" },
      { id: "u5", name: "김태린", studentId: "", email: "", role: "member",
        position: "인권부장", deptId: "rights", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 18, 45), note: "" },
      { id: "u6", name: "김해림", studentId: "", email: "", role: "member",
        position: "인권부 차장", deptId: "rights", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(-1, 17, 20), note: "" },
      { id: "u7", name: "권세현", studentId: "", email: "", role: "member",
        position: "홍보부장", deptId: "promo", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 17, 30), note: "" },
      { id: "u8", name: "박나은", studentId: "", email: "", role: "member",
        position: "홍보부 차장", deptId: "promo", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 16, 10), note: "" },
      { id: "u9", name: "김선민", studentId: "", email: "", role: "member",
        position: "총무부장", deptId: "budget", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(-1, 20, 30), note: "" },
      { id: "u10", name: "이지현", studentId: "", email: "", role: "member",
        position: "총무부 차장", deptId: "budget", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 15, 50), note: "" },
      { id: "u11", name: "신유진", studentId: "", email: "", role: "member",
        position: "문예부장", deptId: "arts", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 14, 25), note: "" },
      { id: "u12", name: "임수인", studentId: "", email: "", role: "member",
        position: "문예부 차장", deptId: "arts", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 12, 5), note: "" },
      { id: "u13", name: "김가현", studentId: "", email: "", role: "member",
        position: "기획부장", deptId: "planning", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 11, 40), note: "" },
      { id: "u14", name: "강혜인", studentId: "", email: "", role: "member",
        position: "기획부 차장", deptId: "planning", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(-1, 13, 35), note: "" },
      { id: "u15", name: "고승우", studentId: "", email: "", role: "member",
        position: "체육부장", deptId: "sports", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(0, 10, 10), note: "" },
      { id: "u16", name: "이윤빈", studentId: "", email: "", role: "member",
        position: "체육부 차장", deptId: "sports", status: "approved", verified: true, joinedAt: "2026-03-05",
        lastActive: at(-1, 15, 45), note: "" },
      { id: "u25", name: "김도윤", studentId: "20101", email: "doyun.kim@seoulart.hs.kr", role: "member",
        position: "학생", deptId: null, status: "approved", verified: true, joinedAt: "2026-03-02",
        lastActive: at(0, 8, 20), note: "일반 학생 계정" },
      { id: "t1", name: "김민수", studentId: "", email: "kim.ms@seoulart.hs.kr", role: "teacher",
        position: "학생자치 담당 교사", deptId: null, status: "approved", verified: true, joinedAt: "2026-03-02",
        lastActive: at(0, 9, 5), note: "기획서 결재와 부서 현황을 확인합니다." },
      /* 가입 승인 대기 */
      { id: "p1", name: "서지호", studentId: "10107", email: "jiho.seo@seoulart.hs.kr", role: "member",
        position: "", deptId: null, requestedDept: "promo", status: "pending", signupRole: "council", appliedAt: at(-1, 21, 12),
        verification: { type: "riroschool", photo: verificationImg("서지호", "10107", "riroschool"), uploadedAt: at(-1, 21, 10), purged: false, fileName: "riroschool_10107.jpg", size: 48213 },
        note: "인스타 릴스 편집을 배워보고 싶어요. 주말에도 작업 가능합니다." },
      { id: "p2", name: "문채원", studentId: "10215", email: "chaewon.m@seoulart.hs.kr", role: "member",
        position: "", deptId: null, requestedDept: "arts", status: "pending", signupRole: "council", appliedAt: at(0, 8, 46),
        verification: { type: "idcard", photo: verificationImg("문채원", "10215", "idcard"), uploadedAt: at(0, 8, 44), purged: false, fileName: "student_id_10215.jpg", size: 61890 },
        note: "포스터 일러스트 작업에 참여하고 싶습니다." },
      { id: "p3", name: "강민재", studentId: "30104", email: "minjae.k@seoulart.hs.kr", role: "member",
        position: "", deptId: null, requestedDept: "sports", status: "pending", signupRole: "council", appliedAt: at(0, 13, 20),
        verification: { type: "riroschool", photo: verificationImg("강민재", "30104", "riroschool"), uploadedAt: at(0, 13, 18), purged: false, fileName: "riro_30104.png", size: 55310 },
        note: "작년 체육제 운영 경험이 있어 대진표 작성을 도울 수 있습니다." },
    ];

    const roster = {
      "10101": "김하람", "10102": "박시온", "10103": "이가은", "10104": "조민서", "10105": "한유겸",
      "10106": "오지안", "10107": "서지호", "10108": "윤서진", "10109": "백도현", "10215": "문채원",
      "20101": "김도윤", "20102": "서예준", "20103": "홍지민", "20104": "김나연", "20105": "최유진",
      "20106": "정시우", "20107": "최하윤", "20108": "이준혁", "20109": "조은결", "20110": "박소민",
      "20111": "김예성", "20112": "이현우", "20113": "최서아", "20114": "윤태양", "20115": "강지훈",
      "20122": "신도현",
      "20201": "김채원", "20202": "이도현", "20203": "박하은", "20204": "정민재", "20205": "김서우",
      "20206": "이지호", "20207": "정하람", "20208": "최유나", "20209": "박건우", "20210": "김다인",
      "20211": "이서준", "20212": "정하윤", "20213": "서지우", "20214": "김민준", "20215": "오세훈",
      "20216": "한지민", "20217": "임서연", "20218": "조현우", "20219": "백시온", "20220": "윤채원",
      "20221": "백준서", "20222": "남지우", "20223": "홍서준", "20224": "차예린", "20225": "유하린",
      "20226": "신예준", "20227": "차윤서",
      "20301": "구지안", "20302": "진서윤", "20303": "마도현", "20304": "박도윤", "20305": "김하은",
      "20306": "이시우", "20307": "박채린", "20308": "정예준", "20309": "최민서", "20310": "한도윤",
      "20311": "오지호", "20312": "윤서아", "20313": "배하준", "20314": "서지안", "20315": "문예준",
      "20316": "강수아", "20317": "한지우", "20318": "임도훈", "20319": "조하린", "20320": "백서진",
      "20321": "남주원", "20322": "홍도현", "20323": "유진서", "20324": "신채은", "20325": "구본우",
      "20326": "차지원", "20327": "구예린", "20328": "함석민", "20329": "문태호", "20330": "서하린",
      "20401": "김서윤", "20402": "이준영", "20403": "박서현", "20404": "정우진", "20405": "최예린",
      "20406": "한지호", "20407": "오수민", "20408": "오세린", "20409": "배서준", "20410": "윤하은",
      "20411": "남도윤", "20412": "김서연", "20413": "홍지수", "20414": "유민재", "20415": "신하람",
      "20416": "차은서", "20417": "임하늘", "20418": "구도현", "20419": "진예린", "20420": "마하준",
      "20421": "김유진", "20422": "홍세빈", "20423": "이시안", "20424": "박가온", "20425": "정서우",
      "20426": "진소율",
      "20501": "김도현", "20502": "이서윤", "20503": "이서아", "20504": "박준서", "20505": "정하린",
      "20506": "최도윤", "20507": "한서진", "20508": "오유나", "20509": "배지호", "20510": "윤채린",
      "20511": "배준호", "20512": "남하윤", "20513": "홍시우", "20514": "유서연", "20515": "유가온",
      "20516": "신도윤", "20517": "차민서", "20518": "구하린", "20519": "진서호", "20520": "마유진",
      "20521": "김태윤", "20522": "이수현", "20523": "박준혁", "20524": "최다연", "20525": "정우석",
      "20526": "한서아", "20527": "마서준",
      "30101": "김태오", "30102": "이수빈", "30103": "박준영", "30104": "강민재", "30105": "최다인", "30106": "정우진",
    };

    const asks = [
      { id: "a1", category: "급식", anon: "2학년", question: "급식 배식 시간이 3학년과 겹쳐서 줄이 너무 길어요. 학년별 시간을 조금 나눌 수 있을까요?", answer: "", status: "new", createdAt: at(0, 8, 12), empathy: 24 },
      { id: "a2", category: "시설", anon: "1학년", question: "미술실 복도에 있는 정수기 온수가 계속 미지근한데 수리 요청이 가능한가요?", answer: "", status: "new", createdAt: at(0, 10, 40), empathy: 11 },
      { id: "a3", category: "교칙", anon: "3학년", question: "체육복 위에 후드티를 입는 게 단속 대상인지 기준이 애매해요. 명확히 알려주세요.", answer: "생활복 규정상 후드티 착용은 허용되지만, 교복 위에 겉옷을 입는 것은 지도 대상입니다. 선도부 회의 후 학기 초 안내문에 기준을 다시 적어두겠습니다.", status: "review", createdAt: at(-1, 15, 22), empathy: 18 },
      { id: "a4", category: "행사", anon: "2학년", question: "송년 음악회에 1학년도 무대 신청할 수 있나요?", answer: "네, 학년 구분 없이 신청 가능합니다. 12월 12일까지 홍보부 인스타그램 링크로 신청해 주세요.", status: "done", createdAt: at(-2, 9, 5), empathy: 32 },
      { id: "a5", category: "생활", anon: "1학년", question: "도서관 1층 열람실이 방과 후에 너무 추워요. 난방 시간을 늘려주실 수 있나요?", answer: "", status: "new", createdAt: at(-1, 17, 48), empathy: 9 },
      { id: "a6", category: "급식", anon: "3학년", question: "알레르기 유발 식품 표시가 식단표에 잘 안 보여요. 게시 위치를 바꿔주세요.", answer: "급식실 입구와 온라인 식단표 모두 같은 위치로 통일해 달라고 행정실에 전달했습니다.", status: "done", createdAt: at(-3, 12, 30), empathy: 15 },
      { id: "a7", category: "시설", anon: "2학년", question: "체육관 농구 골대 그물이 찢어져 있는데 교체 예정이 있나요?", answer: "체육부에서 재고 확인 후 다음 주까지 교체 요청할 예정입니다.", status: "review", createdAt: at(-4, 13, 15), empathy: 7 },
      { id: "a8", category: "행사", anon: "1학년", question: "체육제 때 학년별 응원전 음악은 언제 정해지나요?", answer: "", status: "new", createdAt: at(-2, 16, 2), empathy: 21 },
      { id: "a9", category: "생활", anon: "3학년", question: "교실 사물함 비밀번호를 잊어버렸을 때 담임 선생님 외에 문의할 곳이 있나요?", answer: "행정실에 학생증을 가지고 방문하면 됩니다. 점심시간에도 처리 가능합니다.", status: "done", createdAt: at(-5, 10, 10), empathy: 12 },
      { id: "a10", category: "교칙", anon: "1학년", question: "지각을 3번 하면 선도부 기록이 남나요? 기준을 알고 싶어요.", answer: "지각 3회부터 생활기록부에 기재되며, 선도부는 확인만 하고 별도 벌점은 부여하지 않습니다.", status: "done", createdAt: at(-6, 8, 55), empathy: 28 },
    ];

    const faqs = [
      { id: "fq1", category: "급식", q: "급식선도 벌점 기준이 어떻게 되나요?",
        a: "급식선도에 한 번 빠지면 기록 1회가 남고, 2회마다 벌점 1점이 부여됩니다. 홀수로 남은 1회는 다음 기록으로 이어집니다.",
        views: 12, authorId: "u5", updatedAt: at(-6, 15, 10) },
      { id: "fq2", category: "생활", q: "우산 대여 후 반납이 늦으면 어떻게 되나요?",
        a: "우산은 빌린 다음 날까지 반납합니다. 하루 늦을 때마다 연체 1일로 기록되고, 연체가 3일을 넘으면 다음 대여가 제한됩니다.",
        views: 9, authorId: "u5", updatedAt: at(-6, 15, 20) },
      { id: "fq3", category: "행사", q: "체육제 종목 신청은 어디서 하나요?",
        a: "체육부가 공지한 신청 기간에 학급 체육부장이 종목을 신청합니다. 신청서는 체육부 채널과 공지사항 게시글에서 받습니다.",
        views: 7, authorId: "u5", updatedAt: at(-5, 11, 0) },
      { id: "fq4", category: "가입", q: "학생회 가입은 언제까지 받나요?",
        a: "신입 임원은 2월 말까지 상시로 받습니다. 앱에서 회원가입할 때 '학생회라면 선택'에서 부서를 고르면, 승인 후 학생회 워크스페이스가 열립니다.",
        views: 6, authorId: "u5", updatedAt: at(-4, 9, 30) },
      { id: "fq5", category: "인권", q: "인권부 Ask는 익명으로 남나요?",
        a: "네. Ask는 익명으로 접수되고 학번·이름을 저장하지 않습니다. 답변을 게시하기 전에 개인을 특정할 수 있는 내용은 수정합니다.",
        views: 5, authorId: "u5", updatedAt: at(-3, 10, 15) },
    ];

    const promoPosts = [
      { id: "po1", title: "겨울 체육제 티저 릴스", channel: "ig", date: day(2), time: "18:00", status: "working", ownerId: "u7", kind: "릴스" },
      { id: "po2", title: "인권 주간 카드뉴스 1편", channel: "ig", date: day(3), time: "12:20", status: "planned", ownerId: "u8", kind: "카드뉴스" },
      { id: "po3", title: "체육제 하이라이트 영상", channel: "yt", date: day(9), time: "19:00", status: "planned", ownerId: "u8", kind: "영상" },
      { id: "po4", title: "학생회 임원 소개 스토리", channel: "ig", date: day(-1), time: "08:30", status: "published", ownerId: "u7", kind: "스토리" },
      { id: "po5", title: "송년 음악회 포스터 공개", channel: "ig", date: day(4), time: "17:00", status: "planned", ownerId: "u7", kind: "피드" },
      { id: "po6", title: "체육제 응원 영상 티저", channel: "yt", date: day(6), time: "20:00", status: "working", ownerId: "u8", kind: "쇼츠" },
      { id: "po7", title: "12월 학사일정 안내", channel: "ig", date: day(-3), time: "09:00", status: "published", ownerId: "u7", kind: "카드뉴스" },
      { id: "po8", title: "체육제 준비 브이로그", channel: "yt", date: day(12), time: "18:00", status: "planned", ownerId: "u8", kind: "영상" },
    ];

    const promoRequests = [
      { id: "pr1", deptId: "sports", title: "체육제 대진표 공지 이미지", copy: "12월 14일 체육제 대진표를 카드뉴스 3장으로 제작해 주세요. 신청 마감 문구 필수.", image: "대진표 초안 PNG", date: day(3), status: "working", ownerId: "u7" },
      { id: "pr2", deptId: "rights", title: "인권 주간 캠페인 릴스", copy: "익명 인터뷰 15초 클립 3개. 자막 포함, 12월 8일 게시 희망.", image: "인터뷰 원본 3개", date: day(2), status: "working", ownerId: "u8" },
      { id: "pr3", deptId: "arts", title: "송년 음악회 포스터 게시", copy: "최종 시안 v3를 인스타그램 피드와 스토리에 게시해 주세요.", image: "poster_v3.png", date: day(4), status: "planned", ownerId: "u7" },
      { id: "pr4", deptId: "planning", title: "신입생 환영회 모집 공고", copy: "모집 기간·지원 방법 중심으로 2월 첫째 주 게시.", image: "없음", date: day(20), status: "planned", ownerId: "u7" },
    ];

    const videos = [
      { id: "v1", title: "체육제 하이라이트", stage: "plan", ownerId: "u8", due: day(9), type: "영상" },
      { id: "v2", title: "체육제 티저 쇼츠", stage: "edit", ownerId: "u8", due: day(3), type: "쇼츠" },
      { id: "v3", title: "인권 주간 인터뷰", stage: "edit", ownerId: "u7", due: day(2), type: "영상" },
      { id: "v4", title: "임원 소개 스토리", stage: "thumb", ownerId: "u7", due: day(1), type: "스토리" },
      { id: "v5", title: "송년 음악회 예고", stage: "plan", ownerId: "u8", due: day(6), type: "쇼츠" },
      { id: "v6", title: "12월 학사일정", stage: "upload", ownerId: "u7", due: day(-3), type: "카드뉴스" },
    ];

    const budgetEvents = [
      {
        id: "b1", name: "체육제 플러스", deptId: "sports", allocated: 1800000, date: day(12),
        items: [
          { id: "i1", label: "경기용품 대여", unit: 120000, qty: 3, spent: true },
          { id: "i2", label: "현수막·배너 제작", unit: 90000, qty: 2, spent: true },
          { id: "i3", label: "종목 상품", unit: 25000, qty: 12, spent: false },
          { id: "i4", label: "응원 도구", unit: 15000, qty: 20, spent: false },
          { id: "i5", label: "간식·음료", unit: 3500, qty: 80, spent: false },
        ],
      },
      {
        id: "b2", name: "송년 음악회", deptId: "arts", allocated: 900000, date: day(16),
        items: [
          { id: "i6", label: "무대 꽃장식", unit: 120000, qty: 1, spent: true },
          { id: "i7", label: "음향 장비 대여", unit: 250000, qty: 1, spent: true },
          { id: "i8", label: "프로그램북 인쇄", unit: 4000, qty: 120, spent: false },
          { id: "i9", label: "출연자 다과", unit: 6000, qty: 20, spent: false },
        ],
      },
      {
        id: "b3", name: "인권 주간 캠페인", deptId: "rights", allocated: 350000, date: day(3),
        items: [
          { id: "i10", label: "포스터 인쇄", unit: 2500, qty: 40, spent: true },
          { id: "i11", label: "배지 제작", unit: 1800, qty: 100, spent: true },
          { id: "i12", label: "설문 응답 간식", unit: 2500, qty: 30, spent: false },
        ],
      },
      {
        id: "b4", name: "신입생 환영회", deptId: "planning", allocated: 600000, date: day(58),
        items: [
          { id: "i13", label: "환영 키트", unit: 5000, qty: 60, spent: false },
          { id: "i14", label: "행사 소품", unit: 80000, qty: 1, spent: false },
        ],
      },
      {
        id: "b5", name: "학생회 운영비", deptId: "budget", allocated: 850000, date: day(30),
        items: [
          { id: "i15", label: "사무용품", unit: 45000, qty: 2, spent: true },
          { id: "i16", label: "복사·인쇄", unit: 30000, qty: 3, spent: true },
          { id: "i17", label: "회의 다과", unit: 12000, qty: 4, spent: false },
        ],
      },
    ];

    /* 총무부 「물품 주문 보고서」 — 실제 엑셀 서식(행사명 · 9개 열 · 총액)을 그대로 쓴다. */
    const orderReports = [
      {
        id: "or1", eventName: "2026 동아리제", proposalId: "pl6", createdAt: at(-3, 16, 20), updatedAt: at(-1, 14, 10),
        rows: [
          {
            id: "r1",
            name: "거영아이앤디 1000 고리걸기 수중 워터 게임기 4종 x 4p, 혼합색상, 16개",
            option: "16개", qty: 1, unit: 10280, ship: 0, total: null, site: "쿠팡",
            url: "https://www.coupang.com/vp/products/5238730679",
          },
          {
            id: "r2",
            name: "토이랄라 물고기 불빛 공 LED 스팽글 탱탱볼 얌체공 워터볼, 랜덤 낱개",
            option: "랜덤 x 낱개", qty: 10, unit: 750, ship: 3000, total: null, site: "쿠팡",
            url: "https://www.coupang.com/vp/products/7559363010",
          },
          {
            id: "r3",
            name: "탱탱공 탱탱볼 체육용품 얌체공 2.5mm, 20개",
            option: "20개", qty: 1, unit: 9980, ship: 0, total: null, site: "쿠팡",
            url: "https://www.coupang.com/vp/products/9409814102",
          },
        ],
      },
      {
        id: "or2", eventName: "2026 체육제", proposalId: "pl1", createdAt: at(-6, 11, 5), updatedAt: at(-2, 18, 40),
        rows: [
          {
            id: "r4",
            name: "[파티생각] 터트리기 이벤트 인쇄 풍선 500개입 게임용 행사 라텍스풍선",
            option: "레드", qty: 1, unit: 10000, ship: 3000, total: null, site: "쿠팡",
            url: "https://www.coupang.com/vp/products/9670233578",
          },
          {
            id: "r5",
            name: "1991프로젝트 클래식 다트 핀 5종 x 3p 세트, 1세트",
            option: "1세트", qty: 1, unit: 7910, ship: 0, total: null, site: "쿠팡",
            url: "https://www.coupang.com/vp/products/9591421705",
          },
        ],
      },
    ];

    const expenses = [
      { id: "e1", date: day(-2), eventId: "b3", label: "포스터 인쇄 (40매)", amount: 100000, byId: "u9" },
      { id: "e2", date: day(-4), eventId: "b1", label: "경기용품 대여", amount: 360000, byId: "u10" },
      { id: "e3", date: day(-5), eventId: "b2", label: "음향 장비 대여", amount: 250000, byId: "u9" },
      { id: "e4", date: day(-8), eventId: "b5", label: "사무용품", amount: 90000, byId: "u10" },
      { id: "e5", date: day(-9), eventId: "b2", label: "무대 꽃장식", amount: 120000, byId: "u9" },
    ];

    const artsRequests = [
      { id: "ar1", title: "체육제 포스터", event: "체육제 플러스", due: day(4), size: "A2 · 420×594mm", copy: "일시 · 장소 · 종목 신청 QR 필수", status: "working", assigneeId: "u12", deptId: "sports" },
      { id: "ar2", title: "송년 음악회 포스터", event: "송년 음악회", due: day(2), size: "A2 · 420×594mm", copy: "공연명 · 출연진 · 관람 안내", status: "working", assigneeId: "u12", deptId: "planning" },
      { id: "ar3", title: "인권 주간 캠페인 배너", event: "인권 주간", due: day(-1), size: "현수막 6×1m", copy: "캠페인 슬로건 · 참여 방법", status: "done", assigneeId: "u12", deptId: "rights" },
      { id: "ar4", title: "신입생 환영회 안내문", event: "신입생 환영회", due: day(21), size: "A4 리플릿", copy: "일정 · 장소 · 준비물", status: "open", assigneeId: "", deptId: "planning" },
    ];

    const posters = [
      { id: "ps1", title: "체육제 플러스", event: "체육제 플러스", date: day(12), status: "draft", variant: 1, designerId: "u12", size: "A2" },
      { id: "ps2", title: "송년 음악회", event: "송년 음악회", date: day(16), status: "final", variant: 2, designerId: "u12", size: "A2" },
      { id: "ps3", title: "인권 주간 캠페인", event: "인권 주간", date: day(3), status: "final", variant: 3, designerId: "u12", size: "A3" },
      { id: "ps4", title: "학생회 신입 임원 모집", event: "신입 임원 모집", date: day(-14), status: "final", variant: 4, designerId: "u12", size: "A3" },
      { id: "ps5", title: "겨울 독서 주간", event: "겨울 독서 주간", date: day(-6), status: "final", variant: 5, designerId: "u12", size: "A2" },
      { id: "ps6", title: "체육제 응원전", event: "체육제 플러스", date: day(12), status: "draft", variant: 6, designerId: "u12", size: "스토리 9:16" },
      {
        id: "ps7", title: "겨울 축제 포스터", event: "겨울 축제", date: day(9), status: "pending",
        variant: 5, designerId: "u12", size: "A2", image: null,
        note: "행사 날짜와 장소를 확인해 주세요. QR은 하단에 넣었습니다.",
        requestedAt: at(-1, 15, 30), requestedBy: "u12",
      },
    ];

    const feedback = [
      { id: "f1", posterId: "ps1", authorId: "u1", text: "제목이 조금 작아서 멀리서 안 보여요. 20% 정도 키우고 하단 QR 여백을 확보해 주세요.", at: at(-1, 19, 40), version: "v1" },
      { id: "f2", posterId: "ps1", authorId: "u15", text: "종목 아이콘을 6개로 줄이고, 날짜를 가장 크게 배치하면 좋겠습니다.", at: at(-1, 20, 15), version: "v1" },
      { id: "f3", posterId: "ps1", authorId: "u12", text: "피드백 반영해서 v2 올렸습니다. 제목 키우고 QR 영역 정리했어요.", at: at(0, 11, 5), version: "v2" },
    ];

    const proposals = [
      {
        id: "pl1", title: "체육제 플러스", status: "approved", ownerId: "u15", deptId: "sports",
        eventDate: day(12), endDate: day(12), place: "운동장 · 체육관", teacher: "김민수",
        writtenAt: at(-6, 9, 0), summary: "전교생이 참여하는 겨울 체육 행사. 8개 반 대항 종목과 응원전으로 구성합니다.",
        updatedAt: at(-2, 17, 30), submittedAt: at(-5, 10, 0),
        linked: { budgetEventId: "b1", posterId: "ps1", postId: "po1" },
        sections: {
          purpose: "학기 말 학업 스트레스를 해소하고 학년 간 교류를 늘린다.",
          overview: "12월 14일 09:00~15:30, 운동장과 체육관에서 진행. 우천 시 체육관·강당으로 축소 운영.",
          program: "개회식 → 8강 토너먼트(피구·농구) → 점심 → 계주 → 응원전 → 시상",
          budget: "총 1,800,000원 (경기용품 360,000 / 현수막 180,000 / 상품 300,000 / 응원도구 300,000 / 간식 280,000 / 예비비 380,000)",
          safety: "각 종목별 안전 요원 2명 배치, 보건실 연계, 비상 연락망 사전 공유.",
          effect: "학기 말 학업 스트레스를 해소하고 학년 간 교류가 늘어난다. 8개 반이 함께 준비하며 반별 협동심을 기른다.",
          requests: "운동장·체육관 사용 승인, 보건실 1명 협조, 방송 마이크 2대와 이동식 스피커 대여, 상품 구입비 30만 원 집행 승인.",
        },
        feedback: [
          { byId: "t1", text: "안전 요원 배치와 우천 시 축소 운영 계획이 구체적이어서 승인합니다. 당일 보건실과 인원을 다시 확인해 주세요.", at: at(-2, 9, 20), decision: "approved" },
        ],
      },
      {
        id: "pl2", title: "송년 음악회", status: "submitted", ownerId: "u13", deptId: "planning",
        eventDate: day(16), endDate: day(16), place: "강당", teacher: "김민수",
        writtenAt: at(-1, 9, 0), summary: "학생 밴드·솔로 공연과 영상 상영으로 한 해를 마무리하는 음악회.",
        updatedAt: at(0, 9, 10), submittedAt: at(0, 9, 10),
        linked: { budgetEventId: "b2", posterId: "ps2", postId: "po5" },
        sections: {
          purpose: "한 해 동안의 학생회 활동을 돌아보고 전교생이 함께 즐기는 문화 행사를 연다.",
          overview: "12월 18일 17:00~19:00, 강당. 관람 인원 250명 예상.",
          program: "오프닝 영상 → 밴드 3팀 → 솔로 2팀 → 학생회 영상 → 앵콜",
          budget: "총 900,000원 (음향 250,000 / 꽃장식 120,000 / 프로그램북 480,000 / 다과 120,000)",
          safety: "입장 인원 계수, 비상구 2곳 개방, 공연 중 조명 안전 확인.",
          effect: "한 해 학생회 활동을 돌아보고, 공연을 준비한 학생에게 무대 경험을 준다. 관람 인원 250명 예상.",
          requests: "강당 사용 승인과 음향 장비 대여, 공연 당일 19시까지 조명 사용 허가, 프로그램북 인쇄비 48만 원 승인.",
        },
        feedback: [],
      },
      {
        id: "pl3", title: "인권 주간 캠페인", status: "revision", ownerId: "u5", deptId: "rights",
        eventDate: day(2), endDate: day(4), place: "중앙 현관 · 각 반", teacher: "김민수",
        writtenAt: at(-4, 10, 0), summary: "익명 설문과 배지 배포로 학생 권리 인식을 높이는 주간 캠페인.",
        updatedAt: at(-1, 14, 0), submittedAt: at(-3, 11, 0),
        linked: { budgetEventId: "b3", posterId: "ps3", postId: "po2" },
        sections: {
          purpose: "학생이 자신의 권리를 알고 의견을 낼 수 있는 문화를 만든다.",
          overview: "12월 9일~11일, 아침 등교 시간과 점심시간에 진행.",
          program: "익명 설문 → 배지 배포 → Ask 우수 질문 전시",
          budget: "총 350,000원 (포스터 100,000 / 배지 180,000 / 간식 75,000)",
          safety: "개인정보가 드러나지 않도록 익명 수집함 사용.",
          effect: "학생 권리에 대한 인식이 높아지고, Ask 질문이 늘어 학생회가 의견을 더 많이 듣게 된다.",
          requests: "중앙 현관 부스 설치 허가, 아침 등교 시간 방송 1회 협조, 배지 제작비 18만 원 승인.",
        },
        feedback: [
          { byId: "t1", text: "설문 문항에 개인을 특정할 수 있는 표현이 있습니다. 3번 문항을 수정하고, 배포 시간을 점심으로 조정해 다시 올려주세요.", at: at(-1, 10, 30), decision: "revision" },
        ],
      },
      {
        id: "pl4", title: "신입생 환영회", status: "draft", ownerId: "u13", deptId: "planning",
        eventDate: day(58), endDate: day(58), place: "강당 · 교실", teacher: "김민수",
        writtenAt: at(-4, 16, 40), summary: "2027학년도 신입생을 위한 학교 소개와 학생회 활동 안내.",
        updatedAt: at(-4, 16, 40), submittedAt: null,
        linked: { budgetEventId: "b4", posterId: null, postId: "pr4" },
        sections: {
          purpose: "새로 들어오는 후배들이 학교 생활과 학생회 활동을 미리 이해하도록 돕는다.",
          overview: "2027년 3월 초, 강당에서 1부 학교 소개 · 2부 부스 체험.",
          program: "학교 소개 영상 → 학생회 소개 → 부서별 부스 → 마무리",
          budget: "총 600,000원 (환영 키트 300,000 / 소품 80,000 / 예비비 220,000)",
          safety: "부스 이동 동선 분리, 안전 요원 4명 배치.",
          effect: "신입생이 학교 생활과 학생회 활동을 미리 이해해 적응이 빨라진다.",
          requests: "2027년 3월 강당·교실 사용 승인, 부스 운영 인원 20명, 환영 키트 예산 30만 원 승인.",
        },
        feedback: [],
      },
      {
        id: "pl5", title: "2학기 학생회 워크숍", status: "approved", ownerId: "u1", deptId: "planning",
        eventDate: day(-20), endDate: day(-20), place: "도서관 세미나실", teacher: "김민수",
        writtenAt: at(-36, 15, 0), summary: "부서별 운영 점검과 2학기 행사 계획을 맞추는 워크숍.",
        updatedAt: at(-30, 15, 0), submittedAt: at(-35, 10, 0),
        linked: { budgetEventId: "b5", posterId: null, postId: null },
        sections: {
          purpose: "부서 간 역할을 정리하고 2학기 행사 일정을 조율한다.",
          overview: "9월 중, 3시간 진행.",
          program: "부서 발표 → 일정 조율 → 공통 규칙 정리",
          budget: "총 120,000원 (다과)",
          safety: "해당 없음",
          effect: "부서 간 역할이 정리되고 2학기 행사 일정이 겹치지 않게 된다.",
          requests: "도서관 세미나실 3시간 사용, 다과비 12만 원 승인.",
        },
        feedback: [{ byId: "t1", text: "승인합니다. 회의록을 아카이브에 남겨주세요.", at: at(-33, 9, 0), decision: "approved" }],
      },
      {
        id: "pl6", title: "2026 동아리제", status: "approved", ownerId: "u13", deptId: "planning",
        eventDate: day(-3), endDate: day(-3), place: "서울미술고 체육관 · 교실",
        teacher: "김민수", writtenAt: at(-9, 14, 0),
        summary: "동아리별 부스와 무대 발표를 한자리에서 여는 겨울 동아리제.",
        updatedAt: at(-3, 16, 20), submittedAt: at(-8, 10, 0),
        linked: { budgetEventId: null, posterId: null, postId: null },
        sections: {
          purpose: "동아리 활동 결과를 전교생과 나누고 신입 임원을 모집한다.",
          overview: "체육관 부스 12개, 교실 체험 6개, 중앙 무대 발표 8팀.",
          program: "개막 → 부스 운영 → 무대 발표 → 폐회",
          budget: "총 64,000원 (물품 주문 보고서 참고)",
          safety: "부스별 소화기 배치, 체험 인원 20명 제한.",
          effect: "동아리 참여율이 높아지고 활동 기록이 남는다.",
          requests: "체육관·교실 사용 승인, 부스 운영 인원 24명.",
        },
        feedback: [],
      },
    ];

    const sportsTeams = [
      { id: "t1", name: "2-1", color: "#3d4a8f" },
      { id: "t2", name: "2-2", color: "#6b4c8a" },
      { id: "t3", name: "2-3", color: "#96405a" },
      { id: "t4", name: "2-4", color: "#2f6b70" },
      { id: "t5", name: "1-1", color: "#9a5a36" },
      { id: "t6", name: "1-2", color: "#4b6a48" },
      { id: "t7", name: "3-1", color: "#8a3f3b" },
      { id: "t8", name: "3-2", color: "#454f92" },
    ];

    const bracket = {
      quarters: [
        { id: "q1", a: "2-1", b: "1-2", sa: 2, sb: 0, win: "a", time: "09:30", court: "A" },
        { id: "q2", a: "2-3", b: "3-1", sa: 1, sb: 2, win: "b", time: "09:30", court: "B" },
        { id: "q3", a: "2-2", b: "1-1", sa: 2, sb: 1, win: "a", time: "10:10", court: "A" },
        { id: "q4", a: "2-4", b: "3-2", sa: 0, sb: 2, win: "b", time: "10:10", court: "B" },
      ],
      semis: [
        { id: "s1", a: "2-1", b: "3-1", sa: null, sb: null, win: null, time: "11:00", court: "A" },
        { id: "s2", a: "2-2", b: "3-2", sa: null, sb: null, win: null, time: "11:00", court: "B" },
      ],
      final: [{ id: "f1", a: "4강 승자", b: "4강 승자", sa: null, sb: null, win: null, time: "13:30", court: "중앙" }],
    };

    const sportsTimeline = [
      { time: "09:00", title: "개회식 · 준비운동", place: "운동장", owner: "전체" },
      { time: "09:30", title: "피구 8강 (A/B 코트)", place: "운동장", owner: "체육부" },
      { time: "10:10", title: "농구 8강", place: "체육관", owner: "체육부" },
      { time: "11:00", title: "4강 · 줄다리기", place: "운동장", owner: "체육부" },
      { time: "12:00", title: "점심 시간", place: "급식실", owner: "선도부" },
      { time: "13:00", title: "계주 · 응원전", place: "운동장", owner: "응원단" },
      { time: "14:30", title: "결승 · 시상", place: "운동장", owner: "전체" },
    ];

    const sportsArchive = [
      {
        year: 2025, title: "체육제", date: "2025-12-19", teams: 8, sports: 6, winner: "3-1",
        note: "우천으로 2시간 축소 운영. 실내 종목 비중을 늘린 것이 주효했다.",
        improvements: ["대진표를 하루 전 확정", "응원 도구 사전 배부", "보건실 인력 1명 추가"],
      },
      {
        year: 2024, title: "체육제", date: "2024-12-20", teams: 8, sports: 5, winner: "2-4",
        note: "첫 체육제. 종목 신청이 몰려 대기 시간이 길었다.",
        improvements: ["종목별 인원 상한 공지", "진행표를 게시판에 실시간 공유"],
      },
      {
        year: 2023, title: "체육대회", date: "2023-12-15", teams: 6, sports: 4, winner: "3-2",
        note: "학년 통합 팀 구성으로 참여율이 높았다.",
        improvements: ["학년 혼합 팀 유지", "점심시간 운영 인력 확보"],
      },
    ];

    const archive = [
      { id: "d1", year: 2026, deptId: "sports", type: "doc", title: "체육제 플러스 운영 기획서 v2", event: "체육제 플러스", date: day(-2), size: "248KB", ownerId: "u15" },
      { id: "d2", year: 2026, deptId: "arts", type: "img", title: "송년 음악회 포스터 최종안", event: "송년 음악회", date: day(-1), size: "3.1MB", ownerId: "u12" },
      { id: "d3", year: 2026, deptId: "budget", type: "sheet", title: "2026 학생회 예산 집행표", event: "공통", date: day(-3), size: "84KB", ownerId: "u9" },
      { id: "d4", year: 2026, deptId: "rights", type: "doc", title: "인권 주간 설문 결과 정리", event: "인권 주간", date: day(-4), size: "132KB", ownerId: "u5" },
      { id: "d5", year: 2026, deptId: "promo", type: "video", title: "체육제 티저 릴스 원본", event: "체육제 플러스", date: day(-1), size: "48.2MB", ownerId: "u7" },
      { id: "d6", year: 2026, deptId: "planning", type: "doc", title: "송년 음악회 기획서 (결재본)", event: "송년 음악회", date: day(0), size: "196KB", ownerId: "u13" },
      { id: "d7", year: 2026, deptId: "seondo", type: "sheet", title: "12월 선도부 근무표", event: "공통", date: day(-7), size: "42KB", ownerId: "u1" },
      { id: "d8", year: 2026, deptId: "arts", type: "img", title: "인권 주간 배너 시안 3종", event: "인권 주간", date: day(-5), size: "5.6MB", ownerId: "u12" },
      { id: "d9", year: 2025, deptId: "sports", type: "doc", title: "2025 체육제 결과 보고서", event: "체육제", date: "2025-12-22", size: "310KB", ownerId: "u15" },
      { id: "d10", year: 2025, deptId: "budget", type: "sheet", title: "2025 학생회 결산표", event: "공통", date: "2025-12-28", size: "78KB", ownerId: "u9" },
      { id: "d11", year: 2025, deptId: "promo", type: "video", title: "2025 체육제 하이라이트", event: "체육제", date: "2025-12-24", size: "112MB", ownerId: "u7" },
      { id: "d12", year: 2025, deptId: "planning", type: "doc", title: "2025 송년 음악회 기획서", event: "송년 음악회", date: "2025-12-10", size: "168KB", ownerId: "u13" },
      { id: "d13", year: 2025, deptId: "arts", type: "img", title: "2025 체육제 포스터", event: "체육제", date: "2025-12-01", size: "2.8MB", ownerId: "u11" },
      { id: "d14", year: 2025, deptId: "rights", type: "doc", title: "인권부 Ask 운영 기록", event: "공통", date: "2025-11-20", size: "96KB", ownerId: "u5" },
      { id: "d15", year: 2024, deptId: "sports", type: "doc", title: "2024 체육제 기획·결과", event: "체육제", date: "2024-12-23", size: "288KB", ownerId: "u15" },
      { id: "d16", year: 2024, deptId: "planning", type: "doc", title: "2024 학생회 활동 백서", event: "공통", date: "2025-01-10", size: "4.2MB", ownerId: "u13" },
      { id: "d17", year: 2024, deptId: "budget", type: "sheet", title: "2024 예산 집행 내역", event: "공통", date: "2024-12-30", size: "66KB", ownerId: "u9" },
      { id: "d18", year: 2024, deptId: "arts", type: "img", title: "2024 겨울 축제 포스터", event: "겨울 축제", date: "2024-12-05", size: "2.2MB", ownerId: "u11" },
      { id: "d19", year: 2024, deptId: "promo", type: "img", title: "2024 학생회 임원 단체 사진", event: "공통", date: "2024-11-11", size: "6.4MB", ownerId: "u7" },
      { id: "d20", year: 2024, deptId: "seondo", type: "sheet", title: "2024 우산 대여 기록", event: "공통", date: "2024-12-31", size: "52KB", ownerId: "u1" },
    ];

    const channels = [
      { id: "general", name: "전체 공지", type: "all", desc: "학생회 전체 공지방" },
      { id: "dept-exec", name: "회장단", type: "dept", deptId: "exec", desc: "회장단 업무 채널" },
      { id: "dept-seondo", name: "선도부", type: "dept", deptId: "seondo", desc: "선도부 업무 채널" },
      { id: "dept-rights", name: "인권부", type: "dept", deptId: "rights", desc: "인권부 업무 채널" },
      { id: "dept-promo", name: "홍보부", type: "dept", deptId: "promo", desc: "홍보부 업무 채널" },
      { id: "dept-budget", name: "총무부", type: "dept", deptId: "budget", desc: "총무부 업무 채널" },
      { id: "dept-arts", name: "문예부", type: "dept", deptId: "arts", desc: "문예부 업무 채널" },
      { id: "dept-planning", name: "기획부", type: "dept", deptId: "planning", desc: "기획부 업무 채널" },
      { id: "dept-sports", name: "체육부", type: "dept", deptId: "sports", desc: "체육부 업무 채널" },
      { id: "dm-u2", name: "박소윤", type: "dm", userId: "u2", desc: "1:1 메시지" },
      { id: "dm-u3", name: "서민성", type: "dm", userId: "u3", desc: "1:1 메시지" },
      { id: "dm-t1", name: "김민수 선생님", type: "dm", userId: "t1", desc: "1:1 메시지" },
    ];

    const messages = {
      general: [
        { id: "m1", userId: "u2", text: "12월 8일(화) 16:30 학생회 정기회의가 도서관 세미나실에서 있습니다. 부서별 진행 상황 한 줄씩 준비해 주세요.", at: at(0, 8, 32) },
        { id: "m2", userId: "u3", text: "회의 자료는 각 부서 아카이브에 올려주시면 제가 하나로 묶겠습니다.", at: at(0, 8, 40) },
        { id: "m3", userId: "u15", text: "체육부는 대진표 초안과 진행표 v2 올렸습니다. 확인 부탁드려요.", at: at(0, 9, 15), attach: { name: "체육제_진행표_v2.pdf", size: "312KB" } },
        { id: "m4", userId: "u7", text: "홍보부는 체육제 티저 릴스 편집 중입니다. 목요일까지 1차 시안 공유할게요.", at: at(0, 9, 48) },
        { id: "m5", userId: "u1", text: "정기회의 전까지 승인 대기 3명 처리하겠습니다. 부서 배정 의견 있으면 알려주세요.", at: at(0, 10, 12) },
        { id: "m6", userId: "t1", text: "송년 음악회 기획서 확인했습니다. 안전 인원 부분만 보완해서 다시 올려주세요.", at: at(0, 11, 5) },
        { id: "m7", userId: "u5", text: "인권 주간 설문 문항 수정본 공유했습니다. 배포는 점심시간으로 조정합니다.", at: at(0, 11, 40) },
      ],
      "dept-exec": [
        { id: "x1", userId: "u2", text: "12월 8일 정기회의 안건 정리했습니다. 부서별 진행 상황과 1월 행사 일정을 회의 전까지 올려주세요.", at: at(0, 8, 50) },
        { id: "x2", userId: "u1", text: "선도부는 회의 전까지 승인 대기자 배정을 마무리하겠습니다.", at: at(0, 10, 5) },
      ],
      "dept-seondo": [
        { id: "s1", userId: "u1", text: "이번 주 아침선도 조 편성 올렸습니다. 12월 7일은 2-3, 2-4 조입니다.", at: at(-1, 16, 20) },
        { id: "s2", userId: "u4", text: "우산 7번, 12번 연체 확인했습니다. 내일 아침에 문자 안내할게요.", at: at(-1, 17, 5) },
        { id: "s3", userId: "u4", text: "급식선도 오늘 12:40 조에 제가 들어갑니다.", at: at(0, 8, 15) },
        { id: "s4", userId: "u1", text: "아침 기록은 정리해서 올렸어요. 지각 2명, 우산 반납 3건입니다.", at: at(0, 8, 52) },
        { id: "s5", userId: "u1", text: "확인했습니다. 우산 8번은 반납 처리하고 연체 기록 남겨주세요.", at: at(0, 9, 3) },
      ],
      "dept-planning": [
        { id: "p1", userId: "u13", text: "송년 음악회 기획서 결재 올렸습니다. 선생님 피드백 기다리는 중입니다.", at: at(0, 9, 12) },
        { id: "p2", userId: "u2", text: "프로그램 순서는 밴드 → 솔로 → 영상 → 앵콜로 확정했어요.", at: at(0, 9, 30) },
        { id: "p3", userId: "u3", text: "예산은 총무부에서 90만 원 배정 확인했습니다.", at: at(0, 9, 42) },
        { id: "p4", userId: "u14", text: "포스터 최종안 나오면 인스타 게시 요청까지 연결해 둘게요.", at: at(0, 10, 5) },
      ],
      "dept-rights": [
        { id: "r1", userId: "u5", text: "이번 주 Ask 5건 접수됐습니다. 미답변 3건 먼저 정리해요.", at: at(-1, 15, 30) },
        { id: "r2", userId: "u6", text: "급식 줄 관련 질문은 작년 FAQ와 겹칩니다. 답변 초안 작성했습니다.", at: at(0, 9, 20) },
      ],
      "dept-promo": [
        { id: "pr1", userId: "u7", text: "이번 주 콘텐츠 캘린더 확정했습니다. 릴스 2편, 카드뉴스 1편입니다.", at: at(-1, 18, 0) },
        { id: "pr2", userId: "u8", text: "인권 주간 릴스 자막 작업 중입니다. 오늘 밤까지 올릴게요.", at: at(0, 10, 25) },
      ],
      "dept-budget": [
        { id: "b1", userId: "u9", text: "체육제 예산안 집행률 52%입니다. 상품 구매 전에 확인 부탁드려요.", at: at(-1, 14, 10) },
        { id: "b2", userId: "u10", text: "경기용품 대여 영수증 아카이브에 올렸습니다.", at: at(0, 9, 5) },
      ],
      "dept-arts": [
        { id: "a1", userId: "u11", text: "체육제 포스터 v2 시안 공유했습니다. 피드백은 오늘 18시까지 받습니다.", at: at(0, 11, 15) },
        { id: "a2", userId: "u12", text: "송년 음악회 포스터 최종본 전달 완료했습니다.", at: at(0, 12, 0) },
      ],
      "dept-sports": [
        { id: "sp1", userId: "u15", text: "대진표 추첨 결과 올렸습니다. 4강은 11시에 시작합니다.", at: at(-1, 16, 45) },
        { id: "sp2", userId: "u16", text: "체육관 바닥 라인 테이프 오늘 오후에 붙이겠습니다.", at: at(0, 8, 30) },
      ],
      "dm-u2": [
        { id: "d1", userId: "u2", text: "석민아, 정기회의 자료 취합 언제까지 가능해?", at: at(-1, 20, 10) },
        { id: "d2", userId: "u1", text: "내일 오전까지 부서별로 받아서 하나로 묶을게. 승인 대기자 처리도 같이 할까?", at: at(-1, 20, 22) },
        { id: "d3", userId: "u2", text: "응, 승인은 네가 맡아줘. 나는 기획서 결재 상태만 볼게.", at: at(-1, 20, 31) },
      ],
      "dm-u3": [
        { id: "d4", userId: "u3", text: "예산표 최신본 아카이브에 올려뒀어. 회의 전에 확인해줘.", at: at(-1, 17, 0) },
      ],
      "dm-t1": [
        { id: "d5", userId: "t1", text: "함석민 학생, 승인 대기자 명단은 오늘 정리 가능할까요?", at: at(0, 8, 55) },
        { id: "d6", userId: "u1", text: "네, 점심 전까지 처리하고 결과 공유드리겠습니다.", at: at(0, 9, 2) },
      ],
    };

    const notifications = [
      { id: "n1", icon: "userPlus", title: "가입 승인 요청 3건", body: "서지호 · 문채원 · 강민재 님이 승인을 기다리고 있어요.", at: at(0, 8, 46), read: false, href: "#/admin/approvals" },
      { id: "n2", icon: "doc", title: "기획서 결재 요청", body: "박소윤 님이 '송년 음악회' 기획서를 제출했습니다.", at: at(0, 9, 10), read: false, href: "#/teacher" },
      { id: "n3", icon: "message", title: "선도부 새 메시지", body: "백승주: 우산 7번, 12번 연체 확인했습니다.", at: at(0, 9, 4), read: false, href: "#/messages/dept-seondo" },
      { id: "n4", icon: "clock", title: "체육제 준비 D-12", body: "대진표와 진행표를 이번 주까지 확정해 주세요.", at: at(-1, 18, 0), read: true, href: "#/dept/sports" },
    ];

    const todos = [
      { id: "td1", text: "승인 대기 3명 부서 배정", done: false, due: day(0), deptId: "seondo" },
      { id: "td2", text: "체육제 진행표 확인", done: false, due: day(1), deptId: "sports" },
      { id: "td3", text: "정기회의 자료 취합", done: false, due: day(1), deptId: "planning" },
      { id: "td4", text: "12월 아침선도 근무표 공유", done: true, due: day(-1), deptId: "seondo" },
    ];

    const activity = [
      { id: "ac1", userId: "u13", text: "<b>송년 음악회</b> 기획서를 선생님께 제출했어요.", at: at(0, 9, 10), deptId: "planning" },
      { id: "ac2", userId: "u12", text: "<b>송년 음악회 포스터</b> 최종본을 아카이브에 올렸어요.", at: at(0, 12, 0), deptId: "arts" },
      { id: "ac3", userId: "u9", text: "<b>체육제 예산안</b> 집행률을 52%로 업데이트했어요.", at: at(-1, 14, 10), deptId: "budget" },
      { id: "ac4", userId: "u1", text: "<b>12월 아침선도 근무표</b>를 공유했어요.", at: at(-1, 16, 20), deptId: "seondo" },
      { id: "ac5", userId: "u5", text: "<b>인권 주간 설문</b> 문항 수정본을 올렸어요.", at: at(0, 11, 40), deptId: "rights" },
    ];

    /* ── 선도 근무 규칙 (2026학년도 학생회 확인) ──────────
       · 아침선도: 매주 월요일 07:30~08:55, 선도부장·차장 + 학생부 선생님
       · 급식선도: 학년별 격주(주 단위로 학년이 바뀐다). 그 주는 한 학년이 맡고,
         2주 단위로 월~목은 서로 겹치지 않는 2명씩 A~H조, 금요일은 8주 순환으로 맡는다.
       · A~H조 편성은 한 번 정하면 바꾸기 전까지 그대로 쓴다(2026-12-07 사용자 확인).
         날짜별 배정이 아니라 조(팀) 단위 rosters에 저장하고, 선도부가 화면에서 고칠 때만 갱신한다.
       조원 이름은 개인정보라 앱에 넣지 않고, 선도부가 화면에서 배정한다. */
    const seondo = {
      duty: {
        morning: {
          weekday: 1, start: "07:30", end: "08:55",
          place: "정문 · 중앙 현관",
          leaders: ["u1", "u4"],
          teacher: "학생부 선생님",
          note: "선도부장과 차장이 함께 서고, 학생부 선생님이 지도합니다.",
        },
        lunch: {
          start: "12:20", end: "13:20",
          place: "급식실 입구",
          anchor: "2026-12-07",
          gradeCycle: [2, 3, 1],
          /* A~H조 8개 — 2주 단위 고정 편성.
             1주차(홀수 주) 월~목 = A·B·C·D, 2주차(짝수 주) 월~목 = E·F·G·H.
             금요일은 8주 주기: 1주=A, 2주=E, 3주=B, 4주=F, 5주=C, 6주=G, 7주=D, 8주=H. */
          teams: ["A조", "B조", "C조", "D조", "E조", "F조", "G조", "H조"],
          perDay: 2,
          /* 조별 고정 조원 — 한 번 정하면 바꿀 때까지 모든 주에 그대로 적용된다. */
          rosters: {
            "A조": [], "B조": [], "C조": [], "D조": [],
            "E조": [], "F조": [], "G조": [], "H조": [],
          },
          rostersSavedAt: null,
        },
      },
      records: [
        { id: "r1", studentId: "20101", name: "김도윤", type: "급식", count: 2, points: 1, date: day(0) },
        { id: "r2", studentId: "20214", name: "김민준", type: "급식", count: 1, points: 1, date: day(0) },
        { id: "r3", studentId: "20321", name: "남주원", type: "아침", count: 1, points: 1, date: day(0) },
        { id: "r4", studentId: "10107", name: "서지호", type: "아침", count: 1, points: 1, date: day(0) },
        { id: "r5", studentId: "20502", name: "이서윤", type: "급식", count: 3, points: 2, date: day(-1) },
        { id: "r6", studentId: "30101", name: "김태오", type: "급식", count: 1, points: 1, date: day(-1) },
        { id: "r7", studentId: "20105", name: "최유진", type: "아침", count: 2, points: 1, date: day(-1) },
      ],
      /* 기존 SGMS 급식선도 화면(students 컬렉션)과 같은 모양 — 학생별 누적 횟수. */
      lunchCounts: {
        "20101": { studentId: "20101", studentName: "김도윤", count: 3 },
        "20502": { studentId: "20502", studentName: "이서윤", count: 2 },
        "20214": { studentId: "20214", studentName: "김민준", count: 1 },
      },
      /* 기존 SGMS 아침선도 화면(morning_records 컬렉션)과 같은 모양 — 사유·점수 기록. */
      morningRecords: [
        { id: "mr1", studentId: "20321", studentName: "남주원", reason: "사복착용", score: 2, createdAt: at(0, 8, 12) },
        { id: "mr2", studentId: "10107", studentName: "서지호", reason: "정복미착용", score: 1, createdAt: at(0, 8, 18) },
        { id: "mr3", studentId: "20105", studentName: "최유진", reason: "정복미착용", score: 1, createdAt: at(-1, 8, 20) },
      ],
      umbrellas: [
        { number: 1, status: "free" },
        { number: 2, status: "free" },
        { number: 3, status: "rent", studentId: "20101", name: "김도윤", due: day(0) },
        { number: 4, status: "free" },
        { number: 5, status: "rent", studentId: "20214", name: "김민준", due: day(1) },
        { number: 6, status: "free" },
        { number: 7, status: "rent", studentId: "20321", name: "남주원", due: day(-2), overdue: 2 },
        { number: 8, status: "rent", studentId: "20502", name: "이서윤", due: day(-1), overdue: 1 },
        { number: 9, status: "free" },
        { number: 10, status: "free" },
        { number: 11, status: "rent", studentId: "10107", name: "서지호", due: day(2) },
        { number: 12, status: "rent", studentId: "30101", name: "김태오", due: day(-4), overdue: 4 },
        { number: 13, status: "free" },
        { number: 14, status: "free" },
        { number: 15, status: "free" },
      ],
    };


    /* ── 전교생 앱 데이터 (NEIS 연동 예정 · 지금은 예시) ── */
    const weekDays = U.weekRange();
    const mealWeek = [
      { breakfast: ["토스트", "삶은 달걀", "우유", "방울토마토"], kcal: 612,
        lunch: ["쌀밥", "미역국", "돈육불고기", "콩나물무침", "배추김치"], lunchKcal: 742,
        dinner: ["차조밥", "된장찌개", "계란말이", "깍두기"], dinnerKcal: 588 },
      { breakfast: ["시리얼", "우유", "바나나"], kcal: 548,
        lunch: ["차조밥", "육개장", "닭갈비", "감자조림", "깍두기"], lunchKcal: 768,
        dinner: ["쌀밥", "어묵국", "소시지야채볶음", "김치"], dinnerKcal: 621 },
      { breakfast: ["주먹밥", "계란국", "우유"], kcal: 596,
        lunch: ["카레라이스", "계란파국", "치킨가라아게", "양배추샐러드", "단무지"], lunchKcal: 801,
        dinner: ["보리밥", "콩나물국", "제육볶음", "김"], dinnerKcal: 674 },
      { breakfast: ["샌드위치", "주스", "과일"], kcal: 571,
        lunch: ["보리밥", "된장찌개", "고등어구이", "시금치나물", "배추김치"], lunchKcal: 735,
        dinner: ["쌀밥", "떡국", "잡채", "깍두기"], dinnerKcal: 639 },
      { breakfast: ["죽", "삶은 달걀", "우유"], kcal: 524,
        lunch: ["김치볶음밥", "계란후라이", "어묵국", "떡볶이", "과일"], lunchKcal: 790,
        dinner: ["카레밥", "맑은국", "샐러드", "요구르트"], dinnerKcal: 602 },
    ];
    const meals = weekDays.map((d, i) => ({
      date: U.ymd(d),
      ...mealWeek[i],
      allergens: {
        lunch: [1, 5, 6, 10, 13],
        dinner: [1, 5, 6, 9],
      },
    }));

    const subjectWeek = [
      ["화법과 언어", "영어Ⅱ", "동시대 미술", "미적분Ⅰ", "지구과학", "디자인 일반", "창체"],
      ["영어Ⅱ", "화법과 언어", "미적분Ⅰ", "동시대 미술", "체육", "디자인 일반", "자율"],
      ["동시대 미술", "지구과학", "화법과 언어", "영어Ⅱ", "미적분Ⅰ", "체육", "동아리"],
      ["미적분Ⅰ", "동시대 미술", "영어Ⅱ", "화법과 언어", "디자인 일반", "지구과학", "자율"],
      ["지구과학", "디자인 일반", "체육", "화법과 언어", "영어Ⅱ", "미적분Ⅰ", "창체"],
    ];
    const periodTimes = ["08:40", "09:40", "10:40", "11:40", "13:20", "14:20", "15:20"];
    const timetable = {
      className: "2학년 3반",
      days: weekDays.map((d, i) => ({
        date: U.ymd(d),
        periods: subjectWeek[i].map((subject, p) => ({
          subject,
          time: periodTimes[p],
          room: subject === "체육" ? "체육관" : subject === "동시대 미술" ? "미술실 3" : subject === "디자인 일반" ? "디자인실" : subject === "미적분Ⅰ" ? "수학실 2" : "2-3 교실",
          teacher: { "화법과 언어": "이정민", "영어Ⅱ": "박소현", "동시대 미술": "박지현", "미적분Ⅰ": "최우성", "지구과학": "한지영", "디자인 일반": "김도현", "체육": "정민수", "창체": "담임", "자율": "담임", "동아리": "조기원" }[subject] || "",
          moving: ["동시대 미술", "디자인 일반", "미적분Ⅰ"].includes(subject),
        })),
      })),
    };

    const schoolSchedule = [
      { id: "sc1", title: "2학기 기말고사", start: day(2), end: day(5), category: "시험", desc: "2학년: 동시대 미술 · 화법과 언어 · 영어Ⅱ" },
      { id: "sc2", title: "인권 주간 캠페인", start: day(3), end: day(5), category: "학생회", desc: "중앙 현관 · 점심시간" },
      { id: "sc3", title: "체육제 플러스", start: day(12), end: day(12), category: "행사", desc: "운동장 · 체육관" },
      { id: "sc4", title: "송년 음악회", start: day(16), end: day(16), category: "행사", desc: "강당 17:00" },
      { id: "sc5", title: "2학기 종업식", start: day(20), end: day(20), category: "학사", desc: "각 반" },
      { id: "sc6", title: "겨울방학식", start: day(25), end: day(25), category: "학사", desc: "방송실" },
      { id: "sc7", title: "신년 기획 회의", start: day(26), end: day(26), category: "학생회", desc: "도서관 14:00" },
    ];

    const studentNotices = [
      { id: "sn1", title: "12월 학생회 정기회의 안내", body: "12월 8일(화) 16:30, 도서관 세미나실에서 학생회 정기회의가 열립니다. 부서별 진행 상황을 한 줄씩 준비해 주세요.", deptId: null, authorId: "u2", date: at(0, 8, 32), pinned: true, type: "공지" },
      { id: "sn2", title: "송년 음악회 관람 신청 (~12/12)", body: "12월 18일 강당에서 열리는 송년 음악회 관람 신청을 받습니다. 홍보부 인스타그램 프로필 링크에서 신청해 주세요.", deptId: "arts", authorId: "u11", date: at(0, 9, 10), pinned: true, type: "행사" },
      { id: "sn3", title: "체육제 종목 신청 D-8", body: "체육제 플러스 종목 신청이 12월 11일까지입니다. 반별 체육부장에게 인원과 종목을 전달해 주세요.", deptId: "sports", authorId: "u15", date: at(-1, 16, 40), pinned: false, type: "행사" },
      { id: "sn4", title: "인권 주간 익명 설문 참여", body: "이번 주 인권부에서 학교 생활에 대한 익명 설문을 진행합니다. 점심시간 중앙 현관 부스에서 참여할 수 있어요.", deptId: "rights", authorId: "u5", date: at(-1, 12, 15), pinned: false, type: "공지" },
      { id: "sn5", title: "우산 대여 연체 안내", body: "대여한 우산을 기한 내 반납하지 않으면 30일간 대여가 제한됩니다. 7번·12번 우산 연체자는 오늘까지 반납해 주세요.", deptId: "seondo", authorId: "u1", date: at(-2, 8, 5), pinned: false, type: "공지" },
      { id: "sn6", title: "학생회 공식 인스타그램 오픈", body: "서울미고 학생회 공식 인스타그램(@sahs.council)이 문을 열었습니다. 행사 소식과 뒷이야기를 가장 먼저 만나보세요.", deptId: "promo", authorId: "u7", date: at(-3, 18, 30), pinned: false, type: "공지" },
    ];

    /* ── 학교 공식 홈페이지(seoul-art.sen.hs.kr)에서 2026-12-07에 확인한 소식 ──
       제목·날짜는 홈페이지 게시판에 적힌 그대로이고, 주소·전화는 홈페이지 하단의
       학교 정보를 옮겨 적었다. 새 소식은 자동으로 들어오지 않으므로
       화면에는 '확인한 날짜'를 함께 표시한다. */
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

    const schoolFeed = [
      { id: "sf1", kind: "letter", no: "제26-193호", title: "스마트기기 활용 부정행위 예방을 위한 유의사항 안내", date: "2026-12-01", major: "" },
      { id: "sf2", kind: "letter", no: "제 26-188", title: "12월 보건소식지", date: "2026-11-30", major: "" },
      { id: "sf3", kind: "letter", no: "", title: "2027년 입학준비금 신청 사전 안내", date: "2026-11-30", major: "" },
      { id: "sf4", kind: "letter", no: "제26-189호", title: "'2026년 국가교육과정 조사·분석·점검' 설문 요청", date: "2026-11-25", major: "" },
      { id: "sf5", kind: "award", no: "", title: "한남대학교 실기대회 수상", result: "최우수상 1명 외 다수", date: "2026-12-03", major: "조소" },
      { id: "sf6", kind: "award", no: "", title: "목원대학교 실기대회 수상", result: "장려상 1명 외 다수", date: "2026-12-03", major: "조소" },
      { id: "sf7", kind: "award", no: "", title: "2026 네이버웹툰 고등 최강자전 우수상 수상", result: "", date: "2026-09-29", major: "만화" },
      { id: "sf8", kind: "award", no: "", title: "2026 청강문화산업대학교 콘텐츠 실기대전 수상", result: "", date: "2026-08-27", major: "" },
    ];

    const student = { studentId: "20328", name: "함석민", className: "2학년 3반", grade: "2학년" };

    const personalEvents = [
      { id: "pe1", title: "동시대 미술 수행평가", date: day(2), type: "수행평가", subject: "동시대 미술", time: "3교시", done: false },
      { id: "pe2", title: "영어Ⅱ 기말고사", date: day(5), type: "시험", subject: "영어Ⅱ", time: "2교시", done: false },
      { id: "pe3", title: "디자인 일반 포트폴리오 제출", date: day(9), type: "과제", subject: "디자인 일반", time: "23:59", done: false },
      { id: "pe4", title: "화법과 언어 발표", date: day(-1), type: "수행평가", subject: "화법과 언어", time: "1교시", done: true },
    ];

    const electives = [
      { id: "el1", subject: "동시대 미술", room: "미술실 3", teacher: "박지현", type: "전공", when: "월 3교시 · 수 1교시" },
      { id: "el2", subject: "디자인 일반", room: "디자인실", teacher: "김도현", type: "전공", when: "월 6교시 · 금 2교시" },
      { id: "el3", subject: "미적분Ⅰ", room: "수학실 2", teacher: "최우성", type: "일반", when: "화 3교시 · 목 1교시" },
    ];

    const community = {
      blocked: [],
      posts: [
        { id: "cm1", category: "자유", nick: "익명 12",
          title: "체육제 응원전 곡 공지 어디에 올라와요?",
          body: "체육제 응원전 때 학년별로 곡 정하는 거 공지 어디에 올라와요? 못 찾겠어요 ㅠㅠ",
          at: at(0, 12, 40), likes: 18, liked: false, views: 82, bookmarked: false,
          reports: 2, lastReport: "욕설 · 비방", comments: [
          { id: "c1", nick: "익명 04", body: "홍보부 인스타 스토리에 올라왔어요!", at: at(0, 12, 48), reports: 0 },
          { id: "c2", nick: "익명 21", body: "체육부 채널에도 공지됐어요", at: at(0, 13, 2), reports: 0 },
        ] },
        { id: "cm2", category: "질문", nick: "익명 07",
          title: "미술실 3 정수기 온수 계속 미지근해요",
          body: "미술실 3 정수기 온수 계속 미지근한데, 수도과에 요청하면 고쳐주나요?",
          at: at(0, 11, 5), likes: 9, liked: false, views: 146, bookmarked: false, reports: 0, comments: [
          { id: "c3", nick: "익명 18", body: "인권부 Ask에 올리면 선생님이 확인해 주세요", at: at(0, 11, 20), reports: 0 },
        ] },
        { id: "cm3", category: "정보", nick: "익명 03",
          title: "도서관 새 디자인 잡지 목록 공유합니다",
          body: "도서관 2층 새로 들어온 디자인 잡지 목록 공유합니다. 《GRAPHIC》 12월호도 있어요.",
          at: at(-1, 16, 20), likes: 26, liked: true, views: 227, bookmarked: true, reports: 0, comments: [] },
        { id: "cm4", category: "자유", nick: "익명 19",
          title: "이번 송년 음악회 포스터 진짜 예쁘지 않나요",
          body: "이번 송년 음악회 포스터 진짜 예쁘지 않나요? 문예부 최고",
          at: at(-1, 15, 10), likes: 34, liked: false, views: 305, bookmarked: false, reports: 0, comments: [
          { id: "c4", nick: "익명 08", body: "포스터 보고 관람 신청했어요", at: at(-1, 15, 30), reports: 0 },
        ] },
        { id: "cm5", category: "질문", nick: "익명 11",
          title: "2학년 3반 금요일 5교시 뭐예요?",
          body: "2학년 3반 시간표에서 금요일 5교시 뭐예요? 시간표가 바뀐 것 같아서요.",
          at: at(-2, 9, 30), likes: 4, liked: false, views: 64, bookmarked: false, reports: 0, comments: [
          { id: "c5", nick: "익명 09", body: "2학년 3반 담임이 알려줬어요", at: at(-2, 10, 5), reports: 2, lastReport: "개인정보 노출" },
        ] },
        { id: "cm6", category: "자유", nick: "익명 25",
          title: "체육제 응원 도구 같이 만들 사람?",
          body: "체육제 때 반별 응원 도구 같이 만들 사람? 점심에 미술실 앞에서 모여요.",
          at: at(-2, 8, 55), likes: 12, liked: false, views: 38, bookmarked: false, reports: 0, comments: [] },
      ],
    };

    return {
      version: 3,
      meta: {
        createdAt: new Date().toISOString(),
        currentYear: 2026,
        viewYear: 2026,
        mode: "demo",
        /* 학생회 일정 기본값을 새로 넣은 표식 (store가 예전 저장값을 한 번 갱신한다) */
        scheduleImport: "2026-12-07b",
        featurePack: "2026-12-07b",
        execDept: "2026-12-07e",
        faqPack: "2026-12-07f",
        sportsReport: "2026-12-07g",
        school: "서울미술고등학교",
        motto: "아름다움을 창조하는 참사람이 되자",
      },
      session: { userId: null },
      student,
      meals,
      timetable,
      electives,
      personalEvents,
      community,
      schoolSchedule,
      studentNotices,
      schoolSite,
      schoolFeed,
      departments,
      users,
      roster,
      /* 학생회 일정 — 기존 SGMS 일정 화면의 형식(날짜·제목·시간·장소·담당)을 그대로 쓰고,
         내용은 앱에서 바로 추가·수정·삭제한다. 학사일정(state.schoolSchedule)과는 별개. */
      events: ((S.councilSchedule && S.councilSchedule.items) || []).map((e) => ({
        id: e.id,
        title: e.title,
        date: e.date,
        time: e.time || e.memo || "",
        place: e.place,
        owner: e.owner,
        memo: e.memo,
        deptId: null,
        type: "council",
      })),
      notifications,
      todos,
      activity,
      seondo,
      rights: { asks, faqs },
      promo: { posts: promoPosts, requests: promoRequests, videos },
      budget: { year: 2026, total: 4500000, events: budgetEvents, expenses, orderReports },
      arts: {
        requests: artsRequests, posters, feedback,
        /* 문예부 회의록 — 날짜·참석자·안건·결정 사항·다음 할 일 */
        minutes: [
          {
            id: "mn1", date: day(-4), attendees: "김선민 · 이지현 · 김해림 · 박나은",
            agenda: "체육제 포스터 최종안 확정 · 송년 음악회 인쇄 일정",
            decisions: "체육제 포스터는 제목을 20% 키운 v2로 확정. 송년 음악회 포스터는 12월 10일까지 인쇄소 전달.",
            nextSteps: "이지현 — 인쇄소 견적 2곳 비교 · 김해림 — QR 여백 수정본 공유",
            authorId: "u11", createdAt: at(-4, 17, 20),
          },
        ],
      },
      planning: { proposals },
      /* 회장단 — 회의록 (문예부 회의록과 같은 형식) */
      exec: {
        minutes: [
          {
            id: "em1", date: day(-3), attendees: "박소윤 · 함석민 · 김태린 · 김가현",
            agenda: "12월 정기회의 준비 · 부서별 진행 상황 점검",
            decisions: "회의는 12월 8일 16:30 도서관 세미나실. 부서별 진행 상황은 채널에 미리 올리고, 회의에서는 결정만 다룬다.",
            nextSteps: "부서장 전원 — 12/7까지 진행 상황 공유 · 박소윤 — 회의 자료 취합",
            authorId: "u2", createdAt: at(-3, 18, 10),
          },
        ],
      },
      sports: {
        title: "체육제 플러스", date: day(12), place: "운동장 · 체육관",
        teams: sportsTeams, bracket, timeline: sportsTimeline, archive: sportsArchive,
        sportsList: ["피구", "농구", "줄다리기", "계주", "응원전", "이어달리기"],
        checklist: [
          { id: "ck1", text: "경기용품 (피구·농구공)", done: true },
          { id: "ck2", text: "호루라기 · 기록지", done: true },
          { id: "ck3", text: "현수막 · 배너", done: false },
          { id: "ck4", text: "상품 · 간식", done: false },
          { id: "ck5", text: "보건 키트", done: false },
        ],
        /* 진행 보고서 — 체육대회 계획을 선생님께 결재 올리는 문서 */
        reports: [
          {
            id: "sr1",
            title: "2026 체육제 플러스 운영 보고서",
            eventTitle: "체육제 플러스",
            date: day(12), endDate: day(12), place: "운동장 · 체육관", teacher: "김민수",
            status: "submitted", submittedAt: at(-1, 16, 30), updatedAt: at(-1, 16, 30),
            order: sportsTimeline.map((t) => ({ time: t.time, title: t.title, place: t.place, owner: t.owner })),
            events: [
              { name: "피구", rule: "8강 토너먼트 · 10분 단판", place: "운동장 A코트", staff: "고승우 · 이윤빈" },
              { name: "농구", rule: "8강 토너먼트 · 전반/후반 5분", place: "체육관", staff: "이윤빈 · 임수인" },
              { name: "계주", rule: "반별 4인 릴레이", place: "운동장 트랙", staff: "박나은" },
              { name: "응원전", rule: "반별 3분 무대", place: "운동장 중앙", staff: "홍보부" },
            ],
            safety: "종목별 안전 요원 2명 배치, 보건실과 상시 연계, 우천 시 체육관·강당으로 축소 운영합니다.",
            staff: "총괄 고승우 · 진행 이윤빈 · 기록 2명 · 안전 4명 · 방송 1명",
            items: "경기용품(피구공·농구공) · 호루라기·기록지 · 현수막·배너 · 상품·간식 · 보건 키트",
            feedback: [],
          },
        ],
      },
      archive,
      channels,
      messages,
      readAt: {},
    };
  };
})();
