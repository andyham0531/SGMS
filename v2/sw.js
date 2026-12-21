/* ============================================================
   SGMS v2 — service worker (PWA 캐시)

   v55 (2026-12-21)
     · **총무부 물품 주문 보고서(예산안)를 불러오지 못하던 버그 수정** —
       v51 공식 서식(.xlsx) 개편 때 js/views/dept/budget.js 에서 입력칸의 숫자를 만들던
       plainNum 도우미를 지우고도 orderEditor 가 계속 써서, 예산안을 열면
       ReferenceError: plainNum is not defined 로 화면이 죽었다(항목이 1개라도 있으면 즉시,
       새 예산안도 첫 항목을 추가하는 순간). 총무부 목록·결재함 「예산안 열기」·예산 합산표에서
       열 때 모두 같은 증상이었고 앱의 안전망 카드(불러오지 못했어요)만 보였다.
       plainNum 을 되살려 저장된 예산안의 항목·총액이 편집기와 미리보기에 정상적으로 불러와진다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v54 (2026-12-18)
     · **QR 체험 모드(?demo=1)** — 로그인 없이 「일반학생 · 학생회 · 선생님」 세 역할을
       눌러 보는 시연 화면. js/demo.js 가 주소에 demo=1 이 있을 때만 켜지고,
       db.js 의 Firebase 초기화를 대신해 메모리 안의 가짜 통로만 쓴다(실제 Firestore·Auth
       읽기/쓰기 없음, 나이스·푸시 요청도 끊는다). 자료는 모두 가상(김미고·박하람·이담당 선생님).
       실제 접속(?demo=1 없는 주소)은 이 파일을 읽지 않아 지금과 똑같이 동작한다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v53 (2026-12-16)
     · **v2_roster/main 명렬표가 빈 문서({})로 덮어써지던 버그 수정** — db.js 의 flush() 가
       Firestore에서 아직 한 번도 읽지 못한 항목(mirror[e.k] === undefined)을 초기 빈 값과
       비교해 "바뀌었다"고 보고 setDoc(merge:false)로 기존 문서를 덮어썼다. 학생회 권한 계정이
       앱을 연 직후 로딩 중(또는 읽기 실패·스냅샷 미수신 상태)에 최초 관리자 bootstrap·화면 저장
       등으로 enqueueSave()→flush()가 돌면 명렬표가 {} 가 됐다.
     · 고침 — ① 서버 값을 한 번 이상 확인한 항목만 쓰도록 loadedKeys 로 구분(문서가 서버에 없음을
       확인한 경우는 기준선을 잡아 정상 생성 가능) ② 명렬표는 명시적 saveRoster(requestWrite)로만
       쓰도록 제한 ③ 계정이 바뀌면 맞춤 기록 초기화.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v52 (2026-12-16)
     · **학생회 임원도 「소통 → 선생님 메시지」** — 지금까지 이 칸은 일반 학생에게만 보였고,
       학생회 임원은 「학생회 → 메시지」에서 선생님과 1:1을 했다. 이제 임원도 학생 화면의
       소통 탭(모바일 세그먼트 · 데스크톱 사이드바)에서 일반 학생과 똑같이 선생님께 메시지를
       보낼 수 있고, 그 화면은 **#/teacher-dm** 으로 따로 열린다(학생회 워크스페이스의
       #/messages 와 다른 화면).
     · **분리** — #/teacher-dm 에서는 선생님과의 1:1 만 보이고 학생회 단체방·부서방·그룹방·
       다른 학생·임원과의 1:1 은 목록에도 없다(새 메시지도 선생님만 고를 수 있다).
       반대로 학생회 → 메시지 목록에서는 선생님과의 1:1 을 뺐다 — 같은 대화가 두 곳에
       겹쳐 보이지 않게. 임원이 #/messages/<선생님 1:1 id>(알림·푸시 링크)로 들어오면
       #/teacher-dm/<id> 로 넘긴다. 선생님 쪽 메시지함은 그대로다.
     · **배지** — 소통 탭·「선생님 메시지」 칸의 안 읽은 수는 선생님 1:1 기준,
       학생회 하단 「메시지」 배지는 워크스페이스 메시지 기준으로 따로 센다.
     · 보안 규칙은 손대지 않았다(학생회는 이미 v2_channels·v2_messages 전체 권한 — 재게시 없음).
     · 새 번들 지문으로 캐시를 갈아탄다.
   v51 (2026-12-15)
     · **기획안(.docx)·물품 주문 보고서(.xlsx) 학교 공식 양식 1:1 통일** — 선생님께 제출하는
       한글 기획안 양식(흰 바탕·검은 선·굴림체·독립 셀)과 엑셀 주문서 양식(구매자·품목·옵션·수량·
       단가·배송비·합계금액·링크 9열, 최소 10행 틀 + 항목 추가 시 테두리·합계 행 자동 확장,
       =E*F+G 및 =SUM(H3:H...) 수식)을 미리보기와 내려받기 모두에 1:1로 적용하고,
       기획안은 칸별 글자 길이에 따라 폰트 크기를 자동 축소해 1장에 딱 들어가게 고쳤다.

   v50 (2026-12-15)
     · **아이패드에서 기획안 인쇄 / PDF 가 겹쳐 찍히던 문제** — 인쇄 미리보기에 어두운 앱 화면과
       모달 제목·바닥 버튼이 문서와 나란히 찍히고, 문서가 오른쪽 좁은 칸에 갇힌 채 아래 몇 줄이
       2쪽으로 밀렸다(사용자 사진 제보). 원인은 ① iOS 사파리가 window.print() 가 돌아온 **뒤에**
       미리보기를 만드는데, 버튼을 누른 순간에만 body.is-print-doc 을 붙였다 떼서 인쇄 시점엔
       클래스가 없던 것 ② 숨기는 대상을 몇 개로만 나열해 그 밖의 요소가 자리를 차지한 것.
       이제 인쇄용 모달이 떠 있는 동안 클래스를 유지하고(syncPrintClass), body 바로 아래를 통째로
       지운 뒤 그 모달 하나만 남긴다. 겹쳐 있던 설치 안내 모달도 함께 가린다.
       기획안의 「일정 및 내용」 430px 고정 높이도 종이 기준 320px 로 줄여 A4 한 장에 들어간다.
     · **기획안 내려받기를 진짜 워드(.docx)로** — HTML 을 application/msword · .doc 으로 저장하던
       방식이라 카카오톡 모바일 뷰어와 아이패드 파일 앱에서 열리지 않았다. 바깥 라이브러리 없이
       OOXML 문서를 zip(무압축 store)으로 직접 만들어 「프로젝트명_기획안.docx」로 내려받는다
       (워드 · 한글 · 카카오톡 · iOS 파일 앱 모두 열림). 버튼도 「워드(.docx)」로 바꿨다.
     · 예산안 · 체육 보고서 · 예산 합산표 · 투표 결과표도 같은 인쇄 규칙을 쓴다(표 머리글 반복,
       줄이 페이지 경계에서 잘리지 않게).
     · 새 번들 지문으로 캐시를 갈아탄다.
   v49 (2026-12-15)
     · **학생회 홈과 내 부서가 같은 화면이던 문제** — 홈 다이어트(v47)로 학생회 홈에 남은 것이
       `내 부서 도구` 네 칸뿐이라, 하단 `내 부서` 탭(#/dept/…)과 내용이 똑같았다
       (사용자: “학생홈과 내부서가 같은 내용인데”, “그냥 기능이 똑같다고”).
       부서 도구 타일은 내 부서에만 두고, 홈은 **① 급식선도 → ② 학교 투표 1줄 → ③ 다가오는 일정 3건**
       순서로 바꿨다(사용자 순서 지시: “급식선도 학교투표 일정순으로”).
     · **급식선도 바로가기** — 홈 맨 위에 오늘 당번(조·학년·조원)과 시간(12:00–12:25)을 한 줄로 보여 주고,
       그 아래 가로 버튼 두 개를 둔다 — 「기록하기」(#/council/lunch) · 「근무표」(#/dept/seondo/duty,
       선도부·회장단·선생님에게만 — 다른 부서원에게는 「기록하기」 하나만 보인다).
       날짜를 넘기는 페이저는 넣지 않았다(사용자 정정: “그 홈에 급식선도 버튼 만들어달라는 거야”).
       급식이 없는 날(주말·고사·방학)은 “오늘 당번 없음 · 다음 12/16(수) G조”로 대신한다.
     · **다가오는 일정** — 오늘 이후 학생회 일정 최대 3건을 날짜 + 제목 한 줄로. 누르면 그 날짜의
       일정 창이 열리고, 머리의 「전체 일정」은 #/council/schedule으로 간다. 일정이 없으면
       “예정된 학생회 일정이 없어요” 한 줄만 둔다.
     · 홈 카드 사이 간격을 16px 하나로 통일했다(인사 배너 아래 여백이 겹쳐 30px로 벌어지던 것).
     · 새 번들 지문으로 캐시를 갈아탄다.
   v48 (2026-12-14)
     · **학생회 하단 바 다섯 칸 — 「전체」 대신 「운영」** — 홈 · 내 부서 · 메시지 · 아카이브 · 전체
       였던 학생회 하단 바를 **홈 · 내 부서 · 메시지 · 운영 · 아카이브** 로 바꿨다. 아카이브
       옆에 있던 「전체」 버튼은 하단 바에서 걷어냈다(전체 메뉴는 상단 헤더의 햄버거와
       왼쪽 스와이프로 그대로 연다). 「운영」은 운영 관리(#/admin)로 가고, 사이드바
       「운영 관리」와 같은 수(가입 승인 + 결재 대기)를 배지로 단다.
     · 어느 화면에서 어느 칸이 켜지는지도 함께 맞췄다 — 운영 관리·선생님 화면은 운영,
       아카이브·메시지·부서·학생회 홈은 각자 칸.
   v47 (2026-12-14)
     · **학생회·선생님 화면에도 상단 세그먼트 바** — 학생 화면에서만 나오던 묶음 탭을
       학생회(홈: 학생회 홈|전체 일정|급식선도 · 내 부서: 내 부서|다른 부서 둘러보기 ·
       운영 관리: 가입 승인|결재함|구성원|명렬표)와 선생님(선도 벌점: 아침|급식 ·
       승인·결재: 서류 결재|가입 승인 · 학교 현황: 명렬표|공지사항|학교 투표|아카이브)에도
       그대로 넣었다. 관리자 콘솔·선도 벌점 화면 안의 중복 탭 줄은 지웠다.
     · **학생회 홈 미니멀리즘** — 인사 배너를 학생 홈 배너와 같은 높이로 줄이고,
       학생회 일정 카드와 「오늘 내 할 일」 카드를 걷어냈다. 홈에는 인사 · 내 부서 도구
       네 칸(아이콘+이름) · (권한이 있으면) 학교 투표 1줄만 남는다. 부서·운영 관리 화면의
       부제·기능 설명 문구도 함께 걷어냈다.
     · **iOS 사파리에서 옆으로 쓸면 화면이 튀던 문제** — html·body·#app 에
       overscroll-behavior-x:none 을 주어 브라우저 뒤로가기 제스처를 막고,
       사이드바 드래그 시작 여백을 30px → 70px 로 넓혔다(실기기 녹화 제보).
     · 새 번들 지문으로 캐시를 갈아탄다.
   v46 (2026-12-14)
     · **학생회 워크스페이스 단순화** — “복잡하다”는 말을 듣고 사이드바를 16개에서 다섯 갈래로
       줄였다. 내 부서 하나만 굵게 두고 나머지 7개는 「다른 부서 둘러보기」로 접었으며,
       가입·인증 승인 · 구성원 관리 · 학년도·명렬표 · 결재함은 「운영 관리」(#/admin) 한 곳에
       탭으로 모았다. 하단 탭도 홈 · 내 부서 · 메시지 · 아카이브 · 전체로 정리.
     · **학생회 홈을 “오늘 내 할 일” 위주로** — 오늘 아침·급식 선도 당번인지, 가입 승인·
       결재 대기 서류가 몇 건인지 한 카드에 모으고, 가운데에는 내 부서 핵심 도구 타일 4개,
       아래에는 학생회 일정과 학교 투표만 콤팩트 카드로 남겼다(급식선도 큰 배너·오늘의 선도
       카드 제거).
     · **선생님 공간 정리** — 사이드바 10개 → 5개(홈 · 승인·결재 · 선도 벌점 관리 · 메시지 ·
       학교 현황). 아침선도와 급식선도는 「선도 벌점 관리」 한 화면의 두 탭으로 묶었고,
       명렬표·공지사항·학교 투표·아카이브는 「학교 현황」으로 접었다. 하단 탭도 5칸.
     · **「학생만 톡」 참여 인원에 일반 학생이 뜨던 문제** — channelMembers 가 type "all" 방에서
       선생님만 빼고 승인된 일반 학생까지 넣고 있었다. 이제 학생회 임원만 넣고,
       일반 학생은 canSeeChannel 에서 메시지 자체를 막으며 #/messages 로 직접 들어오면
       학생 홈으로 돌려보낸다.
     · 운영 관리(구 관리자 콘솔)에 「결재함」 탭 추가 — 결재함 화면과 같은 목록을 쓴다.
     · **상단 세그먼트 바가 안 보이던 문제**(급식·시간표·학사일정) — 트랙을 은은한 연한 남색으로
       칠하고 테두리를 주었으며, 선택 안 된 칸 글씨를 짙은 남색(#3d4575, 다크 #b8c0e6)으로 올렸다.
       선택된 칸만 브랜드 파랑 + 흰 글씨로 확 도드라진다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v45 (2026-12-14)
     · **검색(⌘/Ctrl+K · 상단 「검색」) 모달의 아래쪽 정리** — 푸터(.cmdk-foot)의 작은 반짝이
       아이콘에 크기가 없어 SVG 기본 크기(300×150)로 부풀어 푸터가 통째로 깨지고
       「서미고+ 검색」이 다음 줄로 밀리던 것을 고쳤다(12px · 한 줄 정렬 · 푸터 99px → 37px).
       푸터는 흰 여백 없이 모달 아래 모서리에 붙고(왼쪽 안내 / 오른쪽 브랜드),
       좁은 화면에서 ESC 칩이 모달 밖으로 잘리던 문제(입력칸 min-width)도 함께 고쳤다.
     · 바로가기 줄마다 같게 붙던 오른쪽 라벨 「페이지」를 없앴다(기획·부서·구성원처럼
       다른 종류가 섞였을 때만 표시).
     · 공유 카드 썸네일(assets/og-banner.png)의 타이틀 글꼴을 페이퍼로지(Paperlogy)
       8 ExtraBold 로 교체했다(사용자 확정). 그림만 바뀌고 번들·BUILD 지문은 그대로다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v44 (2026-12-14)
     · **카카오톡·SNS 공유 카드** — index.html <head> 에 Open Graph · Twitter 태그를 넣고
       썸네일 assets/og-banner.png(1200×630, 네이비 #32387A + 흰색 교표)를 함께 올렸다.
     · 앱 껍데기(번들 CSS·JS)는 그대로라 BUILD 지문(a4f5365c)과 캐시 이름은 바꾸지 않는다 —
       공유 카드 태그는 화면(HTML)에 있고, 화면 요청은 v42부터 늘 no-store 로 새로 받는다.
       이 항목은 sw 내용이 바뀌었다는 기록이다.
   v43 (2026-12-14)
     · **학생회 워크스페이스 화면들의 상단 바를 학생 화면과 통일** — 메시지 · 아카이브 ·
       부서(허브·각 도구) · 가입·인증 승인 / 구성원 관리 / 학년도·명렬표 · 학생회 일정 ·
       급식선도 · 결재함이 「← 뒤로가기」 서브 헤더 대신 공통 상단 바(.topbar — 경로 ·
       검색 · 알림 · 안내 · 「함석민」 전환 알약)를 쓴다. 문서 작성·편집(기획안·예산안·
       체육 보고서)은 사이드바를 접는 편집기라 서브 헤더를 그대로 둔다.
     · 경로(crumbs)도 화면마다 맞췄다 — 학생회 / 메시지 · 학생회 / 선도부 ·
       학생회 / 가입 · 인증 승인 · 학생회 / 학생회 일정 · 학생회 / 급식선도.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v42 (2026-12-14)
     · **새 배포가 안 뜨던 문제** — 화면(HTML) 요청의 networkFirst 가 그냥 fetch 를 해서
       GitHub Pages 의 HTTP 캐시(10분)에 남은 옛 index.html 이 계속 떴다(옛 ?v= 지문 → 옛 번들).
       이제 fetch(request, { cache: "no-store" })로 늘 서버에서 새 껍데기를 받는다.
     · 학생회 홈은 1열 세로 스택으로 되돌렸다(2열 대시보드 council-home-grid 제거) —
       아이패드 가로에서도 급식선도 → 학생회 일정 → 오늘의 선도 순서 그대로.
     · 학생 홈·학생회 홈의 본문 폭·좌우 여백을 한 규칙(.home-screen, .council-shared)으로 묶었다 —
       아이패드 가로(1024·1136·1180px)에서 두 화면 모두 양옆이 똑같이 꽉 찬다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v41 (2026-12-14)
     · 학생회 워크스페이스의 좁은 화면 하단 바 5번째 칸을 「내 정보」에서 **「전체」(사이드바 열기)** 로
       되돌렸다(친구가 말해서 바꾸기 전인 ffdd5b4 이전 상태). 다섯 칸 = 홈 · 메시지 · 내 부서 ·
       승인/일정 · 전체. 「전체」를 누르면 드로어가 열린다.
     · 「내 정보」는 학생회 사이드바(맨 아래 「내 정보」)에서 그대로 연다 — 좁은 화면은 「전체」를 눌러
       드로어에서, 넓은 화면은 늘 보이는 사이드바에서.
     · 학생회 홈의 2열 대시보드·아이패드 레이아웃 등 다른 최근 개편은 그대로 두었다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v40 (2026-12-14)
     · 아이패드(가로 1180×820 · 1024×768)에서 학생 홈이 760px 한 줄로만 쌓이던 것을 펼쳤다.
       인사 배너는 전체 폭, 그 아래 왼쪽 = 진행 중인 투표 · 알림 · 오늘의 급식 /
       오른쪽 = 내 반 주간 시간표 두 칸. 7교시까지 스크롤 없이 첫 화면에 들어온다.
     · 학생회 홈도 같은 방식 — 인사 히어로 아래 왼쪽 = 학생회 일정 / 오른쪽 = 급식선도 ·
       오늘의 선도 두 칸. 「등록된 학생회 일정이 없어요」 빈 상자도 낮춰 오늘의 선도가 함께 보인다.
     · 넓은 화면에서 학생 홈 본문 머리글(교표 + 이름 알약)을 감췄다 — 왼쪽 사이드바·위쪽 바와
       같은 말을 세 번 하던 중복. 그 자리는 위쪽 바의 공간 전환 알약이 맡는다(학생회 홈과 동일).
     · 학생 홈 본문 폭·좌우 여백을 학생회 홈(940px)과 똑같이 맞췄다.
     · 사이드바/드로어 경계를 1024 → 1023px 로 한 칸 옮겨, 아이패드 10.2·12.9 가로(1024px)가
       폰처럼 드로어로 떨어지지 않고 사이드바가 보이는 쪽에 서게 했다.
     · 설치 안내 단계의 컬러 이모티콘(📋 · 📤 · ➕ · 📲)을 앱의 단색 라인 아이콘으로 바꿨다
       (copy · upload · more · plus · moreVertical · menu · download).
     · 어두운 테마에서 학생 홈의 「진행 중인 투표」 배너가 흰 바탕 + 밝은 글씨로 제목이 보이지 않던 것을 고쳤다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v39 (2026-12-14)
     · 홈 화면 추가 안내에서 **예시 그림(도해)을 모두 걷어 냈다** — 흉내 낸 화면을 진짜 메뉴로
       보고 누르던 오해(2026-12-12 제보)를 없애고, 이모티콘·아이콘이 붙은 번호 단계만 남겼다.
       같은 말을 그림 설명·목록·하단 노트에 두세 번 되풀이하던 문장도 한 번씩만 남겼다.
     · 아이폰·아이패드 인앱은 4단계 — ①📋 앱 주소 복사하기 → Safari에 붙여넣기(1번 안에 복사 버튼)
       ②📤 Safari에서 공유 버튼 ③⋯ 더보기 ④➕ 아래 5번째 「홈 화면에 추가」 → 오른쪽 위 「추가」.
       Safari 화면은 1번만 빼고 같은 3단계.
     · **설치 전이면 Safari·Chrome 등 브라우저에서도 열 때마다** 안내가 뜬다(사용자 확정
       "사파리에서도 설치 안 했으면 열 때마다 뜨게"). 닫으면 이번 방문에만 유효하고 닫음 기록을
       기기에 남기지 않는다. 홈 화면 앱으로 연 창에서만 뜨지 않는다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v38 (2026-12-14)
     · 홈 화면 추가 안내가 **카톡 인앱에서 바로, 매번** 뜬다. 예전에는 ①로그인 전(welcome·login)
       화면이면 무조건 건너뛰고 ②그 기기에 닫음 기록(localStorage)이 있으면 인앱에서도 건너뛰어
       "카톡에서 들어가면 그냥 웹처럼 열린다"는 제보가 있었다.
       이제 인앱(카톡·인스타·네이버·라인)은 닫음 기록과 무관하게 방문마다 한 번, 화면을 그리자마자
       (예전 1200ms 지연 삭제 · 브라우저는 200ms) 띄우고, 브라우저 첫 방문도 로그인 전 화면에서 함께 띄운다(승인 대기 pending 만 제외).
       인앱에서 닫은 것은 이번 방문에만 유효하다 — Safari·Chrome으로 옮겨 간 첫 방문에서 다시 뜬다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v37 (2026-12-13)
     · 상단 묶음 세그먼트(학교생활 · 소통 · 학교소식)의 켜진 칸을 흰 알약에서
       **학교 대표 파랑(DIC-2412s*1 계열 --brand-fill) 채움 + 흰 글씨**로 바꿨다
       (급식 날짜 상자의 `금 11` 파랑과 같은 톤 · 라이트 10.2:1 · 다크 6.7:1).
     · 학생 홈은 「오늘의 급식」 → 「내 반 주간 시간표」 순서로. 인사 배너·공지 배너·
       카드의 세로 여백을 조금 줄여 390px 첫 화면에서 급식과 시간표 윗부분이 함께 보인다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v36 (2026-12-13)
     · 학생 홈의 「오늘 내 반 시간표」 요약 카드를 **내 반 주간 시간표**(월~금 · 1~7교시)로 바꿔
       홈에서 바로 크게 본다. 오늘 요일 칸과 지금 교시 칸만 조용히 강조한다.
     · 주말(토·일)에는 “오늘 수업이 없어요” 대신 다가오는 등교 주간의 월~금을 그린다 —
       받아 오는 주와 그리는 주가 어긋나지 않게 시간표를 학급+주 단위로 맞춘다.
       홈에는 반 선택 UI를 두지 않는다(다른 반은 학교생활 → 시간표에서).
     · 새 번들 지문으로 캐시를 갈아탄다.
   v35 (2026-12-13)
     · 홈 화면에 추가 안내를 아이폰과 안드로이드로 갈랐다. 맨 위에는 「왜 설치해야 하나요?」
       (웹 50% · 앱 100%)를 먼저 보여 주고, 안드로이드 안내에서는 Safari 를 한 글자도 쓰지 않는다.
       안드로이드 카톡은 오른쪽 위 ⋮ → 다른 브라우저로 열기 → Chrome 에서 앱 설치 3단계,
       안드로이드 크롬은 [바로 앱 설치하기](프롬프트) 또는 ⋮ → 앱 설치, 삼성 인터넷은 ≡ → 현재 페이지 추가.
       아이폰·아이패드는 기존 Safari 3단계를 그대로 두고 왜 설치 블록만 위에 얹었다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v34 (2026-12-13)
     · 학생 하단 바를 다섯 칸으로 — 홈 · 학교생활 · 소통 · 학교소식 · 내 정보.
       학교생활은 급식·시간표·학사일정, 소통은 커뮤니티·메시지·인권 Ask,
       학교소식은 공지사항·학교 투표·우산 대여를 화면 위쪽 세그먼트로 오간다.
       기존 주소(#/meals · #/timetable · #/notices · #/votes …)는 그대로 살아 있고,
       그 주소로 들어와도 하단 탭·세그먼트가 함께 켜진다.
     · 좁은 화면(1024px 이하)에서 왼쪽 사이드바 드로어를 다시 썼다 — 머리끝 `=` 버튼,
       화면 왼쪽 끝에서 오른쪽으로 드래그해 열고, 딤드 배경·왼쪽 드래그로 닫는다.
     · 학생 홈은 바로가기 타일을 걷고 오늘의 급식(중식 메뉴)과 오늘 내 반 시간표를
       큰 카드 두 장으로 보여 준다(누르면 급식·시간표 화면).
     · 새 번들 지문으로 캐시를 갈아탄다.
   v33 (2026-12-12)
     · 학사일정을 「지난달 ~ 두 달 뒤」가 아니라 **이번 학년도 전체(3월 1일 ~ 다음 해 2월 말)**로
       받는다. 달력에서 3월·5월·10월로 넘겨 봐도 그 달 일정이 이미 기기에 있어 빈 달력이 나오지 않는다.
       인증키가 있어 학년도 전체(254행)를 요청 한 번으로 받고, 응답이 잘리면 기간을 반으로 나눠 더 받는다.
       받아온 것이 하나도 없을 때는 기존 나이스 일정을 지우지 않는다(통신 실패로 달력이 비지 않게).
     · 학사일정 기기 캐시 판을 v6 → v7로 올렸다(예전 캐시에는 11~1월분만 있었다).
       새 번들 지문으로 캐시를 갈아탄다.
   v32 (2026-12-12)
     · 홈 화면 추가 안내(카톡 인앱)의 도해를 진짜 버튼으로 착각해 누르는 문제를 고쳤다.
       예시 그림은 점선 테두리·회색 톤·「예시 그림」 표찰로 바꾸고, 누르면 "예시 그림"이라는
       설명 토스트가 뜬다(아무 반응 없이 끝나지 않는다). 카톡 안내는 맨 아래 □↑ 공유 버튼과
       오른쪽 위 ⋯ 둘 다 가리키도록 문구를 고쳤다.
     · 공유 버튼을 못 찾는 사람을 위해 [📋 앱 주소 복사하기] 버튼을 넣었다(클립보드 API +
       카톡 웹뷰용 예전 방식 백, 복사하면 "Safari 주소창에 붙여넣어 주세요" 토스트).
     · 새 번들 지문으로 캐시를 갈아탄다.
   v31 (2026-12-12)
     · 모바일 화면에서 같은 메뉴가 세 번 겹치던 것을 정리했다. 하단 탭바가 뜨는 폭
       (1024px 이하 — 카톡 인앱·아이패드 분할 화면)에서는 왼쪽 사이드바(드로어)·≡ 버튼·
       「전체」 탭을 없애고, 하단 탭은 학생 기준 「홈 · 커뮤니티 · 내 정보」 세 칸만 둔다.
       급식·시간표·학사일정·우산·투표·벌점은 모두 홈 타일에서 들어간다.
     · 사이드바에만 있던 프로필·알림 설정·학생회 모드 전환·로그아웃은 「내 정보」
       (#/me · 학생회 #/me/council) 한 화면에 모았다. 데스크톱 사이드바는 그대로다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v30 (2026-12-12)
     · 홈 화면에 추가(PWA 설치) 10초 가이드를 넣었다. 브라우저로 처음 들어온 기기에
       한 번만 안내 모달을 띄우고 [웹으로 먼저 둘러보기]로 언제든 닫을 수 있다(강제 차단 없음).
       카톡·인스타 등 인앱 브라우저 / iOS Safari 3단계 / 안드로이드·PC 크롬 원클릭 설치로
       나뉘고, 이미 홈 화면 앱으로 열었으면(standalone) 절대 띄우지 않는다.
     · 회원가입 약관 아래 「푸시 알림 받기 (선택)」 스위치(약관과 같은 카드·행·스위치)를
       두고, 켜면 권한을 요청해 가입 뒤 알림 구독으로 이어 붙인다. 아이폰 Safari에서는
       토글을 OFF로 두고 홈 화면 추가 가이드를 연다.
     · 새 번들 지문으로 캐시를 갈아탄다.
   v29 (2026-12-12)
     · 시간표에서 선택기 옆 ‘내 반으로’ 버튼을 없앴다(화면이 복잡해진다는 요청).
       들어올 때마다 본인 학번의 학급으로 열리고, 다른 반을 골라 본 것은 그 화면에서만
       유효한 임시 조회라는 동작은 그대로다 — 나가거나 새로고침하면 내 반으로 돌아온다.
       안내 문구도 버튼 대신 그 동작을 설명하게 고쳤다. 새 번들 지문으로 캐시를 갈아탄다.
   v28 (2026-12-12)
     · 시간표(#/timetable)는 들어올 때마다 본인 학번의 학급(20328 → 2학년 3반)으로 연다.
       친구 반을 골라 보는 것은 그 화면에서만 유효한 임시 조회이고, 선택기 옆 ‘내 반으로’로
       바로 돌아온다. 고른 학급을 기기에 저장하지 않아 새로고침·재진입에서도 내 반으로 열린다.
       새 번들 지문으로 캐시를 갈아탄다.
   v27 (2026-12-12)
     · 학사일정은 월간(달력) 한 가지로만 본다 — '월간/목록' 전환과 목록 보기 화면을 없앴다.
     · 나이스 학사일정의 「토요휴업일」「방학중」은 달력·날짜 창·다가오는 일정 어디에도
       올리지 않고 일반 요일(주말 토요일)로 둔다(방학식·개학식·겨울방학은 그대로).
       새 번들 지문으로 캐시를 갈아탄다.
   v26 (2026-12-12)
     · 학교 투표(#/votes) — 1인 1표·재투표 불가, 본인 선택과 비율만 보이고,
       학생회·선생님은 개설·마감/재개·삭제와 결과표(A4 인쇄/PDF · CSV)를 쓴다.
       새 번들 지문으로 캐시를 갈아탄다.
   v25 (2026-12-10)
     · 푸시가 실제로 도착했는지·화면에 떴는지를 캐시(smhs-plus-push-receipt)에
       남긴다. 푸시 서비스의 201 은 '접수'일 뿐이라, 그걸로 성공이라고 알리던
       것을 앱이 서비스 워커의 확인으로 바꿀 수 있게 했다.
     · showNotification 이 옵션 때문에 거부되면(데스크톱 크롬·엣지에서 조용히
       사라지던 경우) 아이콘·배지·timestamp·renotify 를 뺀 최소 옵션으로 한 번
       더 시도하고, 그래도 실패하면 그 오류 문구를 남긴다.
   v24 (2026-12-09)
     · 인쇄 / PDF 네 곳(예산 합산표·물품 주문 보고서·체육 보고서·기획안)을
       문서 한 장(is-print-doc)으로 통일. 모달 등장 애니메이션(opacity 0 → 1)이
       인쇄 스냅샷에 잡혀 흰 종이만 나오던 문제를 인쇄용 CSS에서 바로잡았다.
     · 총무부 집행 내역 CSV·아카이브 개별 내려받기 실제 파일로, 근무표 내려받기
       자리표시자 제거, 결재함 포스터 썸네일·기획안 .doc 부서명·공지 모달 자동 닫힘.
   v23 (2026-12-09)
     · 모바일 화면 확대 고정 — viewport(maximum-scale=1, user-scalable=no)와
       touch-action: manipulation, 입력칸 16px 하한으로 iOS Safari의 포커스·
       더블탭 자동 확대를 막았다.
   v22 (2026-12-07)
     · 화면(HTML) 요청은 네트워크 우선으로 바꿨다. 새 배포 뒤 첫 방문에도
       바로 새 껍데기가 뜨고, 네트워크가 없을 때만 캐시로 연다.
   v21 (2026-12-07)
     · 명렬표 관리에 엑셀(.xlsx · .xls) 올리기와 엑셀·CSV 내려받기를 붙였다.
       엑셀 라이브러리(js/vendor/xlsx.full.min.js)는 그 화면에서만 동적으로 받고,
       한 번 받은 뒤에는 CACHE_URLS 메시지로 캐시에 넣어 오프라인에서도 쓴다.
   v20 (2026-12-07)
     · CSS·JS를 css/bundle.css · js/bundle.js 두 파일로 묶어 요청 수를 줄였다.
     · 모든 요청을 stale-while-revalidate 로 바꿨다. 재방문·새로고침에서
       캐시된 껍데기를 곧바로 띄우고 최신 버전은 뒤에서 받아 다음 방문에 쓴다.
       (새 배포는 BUILD 값이 바뀌므로 캐시 이름과 파일 주소가 함께 바뀐다.)
   ============================================================ */
const BUILD = "4b0d4a84";
const CACHE = "smhs-plus-shell-" + BUILD;
/* 이 기기 도착 기록(receipt) 캐시 — 배포 릴리스와 별개로 유지한다. */
const RECEIPT_CACHE = "smhs-plus-push-receipt";
const RECEIPT_PATH = "__push-receipt.json";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/bundle.css?v=" + BUILD,
  "./js/bundle.js?v=" + BUILD,
  "./assets/sahs-emblem.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-64.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      /* 도착 기록(RECEIPT_CACHE)은 배포 릴리스와 별개라 지우지 않는다. */
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== RECEIPT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* 캐시에 넣을 때 쓰는 키 — 주소에 붙은 ?v= 는 캐시 키로만 쓰고 요청은 그대로 보낸다. */
function putCopy(request, response) {
  if (!response || !response.ok) return;
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
}

/* 네트워크 우선 — 화면(HTML)은 새 배포가 바로 반영되게 한다.
   (전에는 stale-while-revalidate 라서 배포 뒤 첫 방문에는 **이전 껍데기**가 떠
    "고친 게 그대로다"처럼 보였다.)
   네트워크가 없거나 실패하면 캐시로 연다. */
function networkFirst(event, fallbackUrl) {
  const request = event.request;
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      /* cache: "no-store" — GitHub Pages가 HTML을 10분간 HTTP 캐시로 내려 주기 때문에,
         그냥 fetch 하면 «새로고침해도 옛 index.html»이 떠 새 번들이 영영 안 뜨는 일이 있었다
         (2026-12-14 아이패드 Safari·PWA에서 v42 배포 뒤에도 v38/v39가 보인 제보).
         탐색 요청은 브라우저 HTTP 캐시를 건너뛰고 늘 서버에서 받아 온다. */
      fetch(request, { cache: "no-store" })
        .then((res) => {
          putCopy(request, res);
          return res;
        })
        .catch(() =>
          cache.match(request).then((hit) =>
            hit || (fallbackUrl ? caches.match(fallbackUrl) : undefined)
          )
        )
    )
  );
}

/* stale-while-revalidate — 캐시가 있으면 즉시 주고, 없으면 네트워크를 기다린다. */
function staleWhileRevalidate(event, fallbackUrl) {
  const request = event.request;
  event.respondWith(
    caches.match(request, { ignoreSearch: false }).then((hit) => {
      const network = fetch(request)
        .then((res) => {
          putCopy(request, res);
          return res;
        })
        .catch(() => hit || (fallbackUrl ? caches.match(fallbackUrl) : undefined));
      return hit || network;
    })
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  /* Firebase·NEIS 등 바깥 서비스 요청은 서비스 워커가 건드리지 않는다. */
  if (url.origin !== location.origin) return;

  if (req.mode === "navigate") {
    networkFirst(event, "./index.html");
    return;
  }
  staleWhileRevalidate(event);
});

/* 새 버전이 준비되면 앱이 알려 준다(앱은 다음 방문에 새 껍데기를 쓴다).
   CACHE_URLS — 명렬표 엑셀 라이브러리처럼 나중에 쓰는 파일을 첫 사용 뒤 캐시에 넣어 둔다. */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data && event.data.type === "CACHE_URLS" && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((u) => typeof u === "string" && u.indexOf(location.origin) === 0);
    event.waitUntil(
      caches.open(CACHE).then((cache) =>
        Promise.all(urls.map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => undefined)))
      )
    );
  }
});

/* ============================================================
   실시간 푸시 알림 — 앱을 닫아 둔 기기의 잠금화면·알림센터에 뜨는 알림
   Cloudflare Worker(`sgms-push`)가 RFC 8291로 암호화해 보낸 JSON을 그대로 띄운다.
     data = { title, body, url, tag, icon?, badge?, ts? }
   알림을 누르면 이미 열려 있는 앱 창을 찾아 그 화면으로 옮기고,
   없으면 새 창으로 앱을 연다.
   ============================================================ */
const VAPID_PUBLIC_KEY =
  "BAbjCbSoApLGyX_w49FZ7FOUoTS_nruz_CVHqtUg385fPeyB2M05gFxhsuG5oVgIG1mZhSg_03QVpf68K1E1xSs";
const PUSH_ICON = "./assets/icons/icon-192.png";
const PUSH_BADGE = "./assets/icons/favicon-64.png";

/* ── 이 기기 도착 기록(receipt) ───────────────────────────────
   푸시 서비스가 201 을 돌려줘도 그건 '접수했다'는 뜻일 뿐이고, 브라우저가
   복호화·표시에 실패하면 알림은 아무 표시 없이 사라진다. 그래서 서비스 워커가
   받은 시각·띄웠는지·실패했다면 그 오류를 캐시에 남긴다.
   앱(js/push.js)은 같은 캐시를 읽어 「내 기기로 테스트」가 진짜 도착을 확인한다. */

function receiptUrl() {
  try {
    return new URL("./" + RECEIPT_PATH, self.registration.scope).href;
  } catch (e) {
    return self.location.href.replace(/sw\.js.*$/, "") + RECEIPT_PATH;
  }
}

function errText(e) {
  if (!e) return "unknown";
  const name = e.name ? e.name + ": " : "";
  return String(name + (e.message || e)).slice(0, 300);
}

function saveReceipt(rec) {
  try {
    return caches
      .open(RECEIPT_CACHE)
      .then((cache) =>
        cache.put(
          new Request(receiptUrl()),
          new Response(JSON.stringify(rec), {
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          })
        )
      )
      .catch(() => undefined);
  } catch (e) {
    return Promise.resolve(undefined);
  }
}

function scopeUrl(path) {
  try {
    return new URL(path || "./index.html#/home", self.registration.scope).href;
  } catch (e) {
    return self.registration.scope;
  }
}

self.addEventListener("push", (event) => {
  const at = Date.now();
  let raw = null;
  let data = {};
  try {
    raw = event.data ? event.data.text() : null;
    data = raw ? JSON.parse(raw) : {};
    if (!data || typeof data !== "object") data = { body: raw || "" };
  } catch (e) {
    data = { body: raw || "" };
  }
  const str = (v, fallback) => (typeof v === "string" && v.trim() ? v : fallback);
  const title = str(data.title, "서울미술고등학교+");
  const tag = str(data.tag, "sgms-alert");
  const tsRaw = Number(data.ts);
  const timestamp = Number.isFinite(tsRaw) && tsRaw > 0 ? tsRaw : at;
  const link = scopeUrl(data.url);

  /* 데스크톱 크롬·엣지에서 문제가 될 수 있는 옵션(아이콘·배지·timestamp·renotify)을
     모두 담은 기본안과, 그것들을 뺀 최소안. 기본안이 거부되면 최소안으로 한 번 더. */
  const full = {
    body: str(data.body, "새 소식이 도착했어요."),
    icon: scopeUrl(data.icon || PUSH_ICON),
    badge: scopeUrl(data.badge || PUSH_BADGE),
    tag: tag,
    renotify: true,
    data: { url: link },
    timestamp: timestamp,
    lang: "ko-KR",
  };
  const minimal = { body: full.body, tag: tag, data: { url: link } };

  event.waitUntil(
    (async () => {
      const rec = { at: at, title: title, tag: tag, payload: !!raw, ok: false, mode: "full", error: null };
      try {
        await self.registration.showNotification(title, full);
        rec.ok = true;
      } catch (e1) {
        rec.mode = "minimal";
        rec.error = errText(e1);
        try {
          await self.registration.showNotification(title, minimal);
          rec.ok = true;
          rec.recovered = true;
        } catch (e2) {
          rec.error = errText(e2);
        }
      }
      if (rec.ok) rec.shownAt = Date.now();
      await saveReceipt(rec);
      /* 열려 있는 창(설정 화면)에도 바로 알린다 — 앱이 기다리지 않고 결과를 보여 준다. */
      try {
        const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        list.forEach((c) => {
          try {
            c.postMessage({ type: "PUSH_RECEIVED", receipt: rec });
          } catch (e) {
            /* 창이 닫히는 중이면 무시 */
          }
        });
      } catch (e) {
        /* clients API 실패는 무시 */
      }
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = scopeUrl((event.notification.data && event.notification.data.url) || "./index.html#/messages");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const mine = list.filter((c) => c.url && c.url.indexOf(self.registration.scope) === 0);
      const client = mine[0] || list[0];
      if (client) {
        return client.focus().then(() => {
          if (client.navigate) return client.navigate(target).catch(() => undefined);
          return undefined;
        }).catch(() => (self.clients.openWindow ? self.clients.openWindow(target) : undefined));
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    })
  );
});

/* 브라우저가 구독을 갈아치우면(만료·갱신) 새 구독으로 다시 등록한다. */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.registration.pushManager
      .subscribe({
        userVisibleOnly: true,
        applicationServerKey: (function () {
          const pad = "=".repeat((4 - (VAPID_PUBLIC_KEY.length % 4)) % 4);
          const s = (VAPID_PUBLIC_KEY + pad).replace(/-/g, "+").replace(/_/g, "/");
          const raw = atob(s);
          const out = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
          return out;
        })(),
      })
      .then((sub) =>
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) =>
          list.forEach((c) => c.postMessage({ type: "PUSH_RESUBSCRIBED", subscription: sub.toJSON() }))
        )
      )
      .catch(() => undefined)
  );
});
