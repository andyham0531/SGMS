# 서울미술고등학교+ v2 — 파일 구조와 수정 방법

> **소스를 고치면 꼭 `python3 build.py` 를 실행하고, 원본과 함께 `css/bundle.css` ·
> `js/bundle.js` · `index.html`(빌드 지문) · `sw.js`(const BUILD)를 같이 커밋해 주세요.**
> index.html은 개별 파일을 읽지 않고 번들 2개만 읽습니다. 빌드를 잊으면 화면에 반영되지 않습니다.

## 화면이 뜨는 순서

1. `index.html` — 인라인 스플래시 + `css/bundle.css` + `js/bundle.js` 두 개만 요청 (Safari 로딩 속도)
2. `js/bundle.js` 안에서 `js/db.js`가 Firebase v11 모듈을 필요할 때 동적으로 불러온다
3. `js/app.js`의 `boot()` — Firebase 응답을 기다리지 않고 지금 바로 그리고, 응답이 오면 한 번 더 맞춘다
4. `sw.js` — stale-while-revalidate. 빌드 지문(BUILD)이 바뀌면 새 캐시로 갈아탄다

## 원본 파일 (여기서 고친다)

| 위치 | 내용 |
|---|---|
| `css/tokens.css` → `base` → `components` → `layout` → `views` → `app-screens.css` | 디자인 토큰 → 기본 → 부품 → 레이아웃 → 화면 → 앱 화면 |
| `js/db.js` | Firebase 연동(Firestore `v2_*` 실시간 동기화·로그인·초기값) |
| `js/store.js` | 앱 상태와 화면이 쓰는 모든 조회 함수 |
| `js/views/*.js` | 화면 |
| `js/votes.js` | 학교 투표 — `v2_votes`·`v2_vote_ballots` 직접 연동, 1인 1표·집계·결과표(CSV) |
| `js/push.js` | 실시간 푸시 알림(Web Push · Cloudflare Worker) |
| `js/integrations/neis.js` | 나이스 급식·학사일정·시간표 |
| `js/lib/roster-sheet.js` | 명렬표 엑셀(.xlsx·.xls)·CSV 읽기 → ‘학번,이름’ 정리, 엑셀/CSV 쓰기 |
| `js/vendor/xlsx.full.min.js` | SheetJS — 명렬표 화면에서 엑셀이 필요할 때만 동적으로 부른다(번들에 넣지 않음) |
| `js/app.js` | 부트·라우팅·버튼 동작(`S.actions`) |

## build.py

```bash
python3 build.py           # 번들 생성 + index.html·sw.js 빌드 지문 갱신
python3 build.py --check   # 번들만 만들고 지문은 그대로
```

- 파일 순서는 `build.py`의 `CSS_FILES` / `JS_FILES` 목록이 기준입니다. 새 화면 파일을 만들면
  목록에 넣어야 하고, 빠뜨리면 빌드가 실패합니다(실수 방지). 단, `js/vendor/`는 필요할 때만
  부르는 외부 라이브러리라 번들에 넣지 않고 검사에서도 빠집니다.
- 압축은 하지 않습니다 — GitHub Pages가 gzip으로 내려 줍니다(JS 약 650KB → 전송 184KB).

## 급식선도 운영 기준 (2026-12-07 학생회 확정)

- **시간** 12:00 – 12:25 · 장소 급식실 입구 (`12:20–13:20` 에서 변경)
- **학년 순환** 1학년 → 2학년 주 단위 격주 (`gradeCycle: [1, 2]`, 3학년 제외 · `[2,3,1]` 에서 변경)
- **편성** 학생회가 1·2학년 각 8명 → A~H조 8개 조에 2명씩, 2주 단위 고정
- 기준값은 `js/data/seed.js` 의 `S.lunchStandard` 한 곳에 있고, 화면에서 바꾸지 않는다.
  Firestore `v2_meta/duty` 에 예전 값이 남아 있어도 `store.fixDutyConfig()` 가 불러올 때 맞추고,
  `db.js` 의 `upgradeDutyDoc()` 이 학생회 권한으로 접속할 때 그 항목만 merge 로 고친다(조원 편성은 유지).

## 가입 거부(rejected) 계정 (2026-12-10)

- 거부되어도 **로그인과 앱 사용은 그대로** 합니다. 홈·급식·시간표·학사일정·공지·가정통신문은 열리고,
  **우산 대여(`#/umbrella`) · 인권 Ask(`#/ask`) · 커뮤니티(`#/community`, 글 상세 포함)** 만
  `S.views.rejectedScreen()` 으로 막습니다(`views/student.js`·`views/community.js` 의 `me.status === "rejected"` 검사).
- 거부 안내 화면에서 바로 **재신청**할 수 있습니다(`S.views.reapplyModal`, `store.reapply`).
  본인은 `status` 를 바꿀 수 없으므로(보안 규칙) 이름·학생증 사진·부서·신청 시각(`appliedAt`)만 merge 로 새로 쓰고,
  `appliedAt > rejectedAt` 이면 재신청으로 봅니다(`store.isReapplied`).
  승인 화면(`#/admin/approvals`)의 검토 큐에 `재신청` 배지로 다시 올라옵니다.
- 같은 학번으로 **회원가입을 다시 시도**해도 막히지 않습니다 — 이미 Auth 계정이 있으면 그 계정으로 로그인해
  재신청으로 접수합니다(`app.js doSignup`). 승인·대기 중인 계정이면 새로 쓰지 않고 그대로 안내합니다.
- **한계**: 그 학번의 Firebase Auth 비밀번호를 모르면 본인 확인이 불가능합니다(클라이언트 SDK로는 남의 Auth 계정을
  지울 수 없고, Spark 요금제에는 Admin SDK·Cloud Functions 가 없습니다). 이때는 Firebase 콘솔 → Authentication 에서
  그 계정을 지운 뒤 다시 가입하게 합니다. 선생님(실제 이메일)은 로그인 화면의 ‘비밀번호를 잊었어요’로 재설정할 수 있습니다.
- 서버(보안 규칙)는 아직 `v2_posts` 쓰기를 `signedIn()` 만 봅니다 — 화면 차단은 앱 안에서만 적용되므로,
  규칙까지 막으려면 `approved()` 로 바꿔 콘솔에 게시해야 합니다(이번 수정에는 규칙 변경 없음).

## 주의

- `v2_channels`·`v2_meta` 같은 Firestore `v2_*` 데이터는 지우거나 덮어쓰지 않습니다.
- 기본 부서 8개·기본 채널 9개는 `js/data/seed.js`가 원본이고, Firestore가 비어 있으면
  `js/db.js`의 `bootstrap()`이 이 값으로 만들어 줍니다. 화면 쪽은 `store.ensureBase()`가
  늘 채워 두므로 채널이 비어도 메시지 화면이 죽지 않습니다.

## 권한·계정 (2026-12-07)

- **신분**은 `store.roleKind(user)` 한 곳에서 정합니다 — `teacher` / `council`(부서 소속 또는 회장단) / `student`(부서 없는 일반 학생). 예전에 `role: "member"`로 저장된 부서 없는 계정도 학생으로 봅니다.
- 가입 신청은 `role: "member"`(보안 규칙상 대기 상태 값)로 저장되고, **재학생 인증 승인**에서 `role: "student"`가 됩니다. 학생회 부서를 배정하면 `member` + `deptId`로 승격됩니다.
- 학생회 활동 목록(급식선도 조원·메시지 상대·구성원 관리)은 `roleKind === "council"`만 씁니다.
- **학번이 바뀌는 진급**: 명렬표를 저장하면 `store.rosterLinkPlan()`이 지금 학번이 새 명렬표에 없는 계정을 이름으로 찾아 `studentId`를 새 학번으로 바꾸고 `authEmail`·`prevStudentIds`를 남깁니다(동명이인은 자동 연결 안 함). 로그인 별칭은 `v2_meta/loginAliases` 문서 `{ map: { "새학번": "옛 이메일" } }`에 저장하며, `v2_meta`의 기존 규칙(읽기 공개·쓰기 학생회)을 그대로 씁니다 — **콘솔 규칙 변경 없음**.
- `db.signIn()`은 새 학번 이메일로 먼저 시도하고, 자격 오류일 때 별칭 이메일로 한 번 더 시도합니다(`signInWithFallback`, 비밀번호는 그대로).

## 학번 = 학년·반·번호 (2026-12-09 · 단일 기준)

- 학번 5자리는 **`학년(1자리) + 반(2자리) + 번호(2자리)`** 다. `20328` → **2학년 3반 28번**, `30105` → **3학년 1반 5번**.
- 읽는 곳은 `SGMS.util.parseStudentId()`(`js/lib/util.js`) 하나뿐이다. 학년·반을 따로 저장하거나 따로 묻지 않는다.
  (`U.studentClassLabel(id)` · `store.myClass()` · `store.myStudentId()`가 이 값을 감싼다.)
- 이 값을 쓰는 화면: 학생 홈 인사, 시간표 기본 학급, 내 벌점 머리글, 가입 승인 카드(학번 옆 학년·반), 구성원 수정 창, 명렬표 목록·학번 조회.
- **시간표 학급 선택**(`localStorage: smhs-plus.tt-class`)은 누가 골랐는지(`studentId`)를 함께 저장한다. 학번이 바뀌면(진급·명렬표 교체·구성원 수정) 예전 선택은 버리고 새 학번의 학급을 기본값으로 쓴다. 같은 학번이 다른 반을 눌러 보는 것은 그대로 유지된다. 예전 형식(studentId 없는 값)은 쓰지 않는다.
- 학번이 5자리 규칙(1~3학년 · 1~5반 · 1~99번)으로 읽히지 않으면 **가입 신청·구성원 수정·명렬표 추가/수정/불러오기에서 그 자리에서 막고** 이유를 보여 준다(명렬표에서 조용히 빠지는 줄도 미리보기에 적는다).
- 진급은 계정의 `studentId`를 새 학번으로 바꾸는 것으로 끝난다 — 홈·시간표·내 벌점·승인 화면이 모두 새 학번을 따라간다.

## 선생님 계정 (2026-12-08)

- **로그인 화면**은 「재학생 / 선생님」 두 탭이다(`S.ui.loginType`). 재학생은 학번 5자리(`inputmode=numeric` · `maxlength=5`),
  선생님은 이메일(`type=email`)을 받는다. `db.signIn(idOrEmail, password)`는 **`@`가 있으면 그 이메일 그대로(소문자)**, 없으면 기존 학번 흐름을 쓴다.
- **선생님 가입**은 인증코드 없이 **이메일 · 이름 · 담당 부서 · 비밀번호 · 약관 3종**으로 신청하고(`S.ui.signupType`),
  학생증 사진·학번·학생회 토글은 받지 않는다. 담당 부서는 `v2_users.requestedDept`에 저장된다(‘학생회 전체(총괄)’는 비움).
- **승인**은 `role: "teacher"` · `status: "approved"` · `verified: true` · `deptId: requestedDept` ·
  `position: "{부서} 담당교사"`(부서 없으면 `"선생님"`)로 처리된다. 교사 신청은 **회장단 · 최고관리자 · 기존 교사**만 승인할 수 있고
  (`store.canApproveTeacher()`), 부서장(부장단)은 학생 가입만 승인한다.
- `role === "teacher"` 권한은 `deptId` 유무와 무관하게 그대로다 — `roleKind` · `isCouncilMember` · `canViewAll` · 결재함 · 채널 열람 모두 역할 기준이고,
  `councilMembers()`에는 교사가 들어가지 않는다. 담당 부서를 가진 교사는 그 부서 명단(`usersInDept`)에 담당교사로 보인다.
- **비밀번호 재설정**은 교사 이메일에만 `sendPasswordResetEmail`로 보낸다. 학번 계정은 내부 이메일이라 기존처럼 담당 선생님·부장단 안내.
- Firestore `v2_users` 규칙은 교사 신청 생성(pending·member·이메일 일치)과 승인(회장단·교사) 모두 통과한다.
  부서장이 교사 권한을 주지 못하게 막는 조건(`isTeacherApprover()`)은 `firestore.rules`에만 넣어 두었고, **콘솔 게시는 별도**다.

## 학교 투표 (2026-12-12)

- **화면**: `#/votes` (학생) · 같은 화면에서 학생회 기획부·회장단·선생님이 개설·마감·재개·삭제·결과표.
  학생 홈 위쪽 배너(아직 안 한 진행 중 투표)와 학교소식 탭, 사이드바(넓은 화면), 학생회 홈 카드, 선생님 홈 하단 링크로도 들어간다.
- **자료**: `js/votes.js` 가 `v2_votes`·`v2_vote_ballots` 를 직접 읽고 쓴다(`S.db.bridge()` 로 Firestore 모듈을 받아 쓴다).
  db.js 의 SCHEMA(상태 통째 동기화)에는 넣지 않는다 — 투표는 “본인 응답만 읽기·한 번만 쓰기”가 서버에서 지켜져야 해서다.
- **1인 1표**: 응답 문서 ID가 `{voteId}_{uid}` 라 같은 사람이 두 번 만들 수 없다. 앱은 제출 전에 확인 창을 띄우고,
  화면(선택지 숨김)·저장 함수(`S.votes.cast`)·보안 규칙 세 곳에서 막는다. 응답은 `update`·`delete` 불가.
- **보이지 않는 것**: 학생은 **자기 응답만** 읽는다(비율은 `v2_votes.counts` 집계만). 전체 명단은 권한자만 읽는다.
  학생 화면에는 “내가 선택한 항목 + 선택지별 대략 %”만 나오고 다른 학생의 선택은 나오지 않는다.
- **집계**: 응답할 때 `counts`·`gradeCounts`·`totalVotes` 를 같은 트랜잭션에서 올린다(Spark 요금제에는 서버 함수가 없다).
  그래서 학생에게는 이 네 항목만 쓰도록 규칙을 열어 두었다. **공식 결과표는 응답 문서를 다시 세어** 만들기 때문에,
  집계 값이 틀려도 제출용 숫자는 흔들리지 않는다.
- **결과표**: `[결과표 / 인쇄]` → 안건명·설명·기간·대상·대상 인원(명렬표 기준)·참여 인원·참여율·미참여,
  선택지별 득표·비율·막대, 학년별(1·2·3) 분포, **참여 학생 명단(학번 · 이름 · 선택 항목 · 학년반 · 투표 시각)**.
  A4 인쇄/PDF(`doc-print-run` 과 같은 `is-print-doc` 방식)와 UTF-8 BOM CSV(`vote-csv`)를 지원한다.
- **개설 알림**: 대상 학년의 승인된 학생 기기로 `S.push.notifyUserIds` 로 보낸다(`push.js` 기존 패턴, 문구·딥링크 `#/votes/<id>`).

### 보안 규칙 — 콘솔 게시 필요

`firestore.rules` 의 `v2_votes` · `v2_vote_ballots` 블록(함수 `isVoteManager`·`voteDoc`·`voteTargetsMe`)을
**Firebase 콘솔 → Firestore → 규칙**에 붙여 넣고 게시해야 실제로 동작한다. 게시 전에는 투표 화면이
“투표를 불러오지 못했어요”로 끝난다(다른 화면은 그대로).

- `v2_votes`: 읽기는 승인된 사용자, 개설·삭제는 기획부·회장단·선생님, 수정은 권한자 또는 집계 네 항목만.
- `v2_vote_ballots`: 읽기는 권한자 또는 본인 응답(`uid == request.auth.uid`, 목록은 `where uid == 내 uid` 조건),
  만들기는 본인·열린 투표·마감 전·대상 학년일 때만, 수정·삭제는 불가.
- **게시 뒤 꼭 확인할 것**: ① 학생이 `#/votes` 에서 투표·비율을 본다 ② 학생이 전체 명단을 못 읽는다
  (콘솔에서 `where('voteId','==',...)` 조회가 permission-denied) ③ 학생회·선생님이 결과표 명단을 읽는다.

## 모바일 메뉴 — 다섯 칸 하단 바 · 사이드바 드로어 · 홈 두 카드 (2026-12-13)

- **브레이크포인트는 1024px 하나다.** 1025px 이상은 왼쪽 사이드바(고정), 1024px 이하는 하단 탭바 + 드로어.
  카톡·인스타 인앱 브라우저와 아이패드 분할 화면이 모두 1024px 이하로 들어온다.
- **하단 탭(학생)**: `홈 · 학교생활 · 소통 · 학교소식 · 내 정보` (`js/shell.js`의 `STUDENT_GROUPS` · `bottomNav()`).
  - **학교생활** 급식 · 시간표 · 학사일정 / **소통** 커뮤니티 · 메시지* · 인권 Ask /
    **학교소식** 공지사항 · 학교 투표 · 우산 대여 / **내 정보** 는 그 화면 그대로(서브탭 없음).
  - 묶음 화면 위쪽에 세그먼트(`groupBar()`)가 서고, 하단 탭을 누르면 그 묶음의 첫 화면으로 간다.
  - *메시지는 학생회 임원만 열리는 화면이라(서버 규칙 `isCouncil()`) 일반 학생에게는 그 칸을 숨긴다 —
    보이면 누를 때마다 홈으로 되돌아오는 빈 칸이 되기 때문. 학생회 임원은 세 칸 모두 본다.
  - **주소는 예전 그대로다** (`#/meals` `#/timetable` `#/calendar` `#/notices` `#/votes` `#/community`
    `#/messages` `#/ask` `#/umbrella` `#/me`). `GROUP_OF`가 “화면 이름 → 묶음·칸”을 정하므로 사이드바·알림·
    우산 QR로 바로 들어와도 하단 탭과 세그먼트가 함께 켜진다.
  - 글 상세(`#/community/<id>`) · 투표 상세(`#/votes/<id>`) · 내 벌점 · 가정통신문·수상은 한 단계 안쪽 화면이라
    서브 헤더(`← 뒤로가기`)를 쓴다. 내 벌점의 뒤로가기는 「내 정보」다.
- **사이드바 드로어(1024px 이하)** — `js/shell.js`의 `setDrawer` · `drawerTouchStart/Move/End`,
  `css/layout.css`의 `@media (max-width: 1024px)`.
  - 머리끝 **`=`(두 줄) 버튼**(`.menu-btn`, 홈은 홈 머리글 안) 또는 화면 **왼쪽 끝 30px** 안에서 오른쪽
    드래그로 열고, 딤드 배경 · 왼쪽 드래그 · `Esc` · 다른 화면으로 이동하면 닫힌다.
  - 손가락을 따라오는 동안은 `--drawer-x`(사이드바 위치) · `--drawer-p`(딤드 농도)를 직접 맞추고(`.is-dragging`),
    손을 떼면 40%·속도로 열지 닫을지 정한다. 세로로 더 움직인 터치(스크롤)와 가로 스크롤 영역
    (`.mw-days` · `.chip-row` · `.ttg-card` 등)에서 시작한 터치는 건드리지 않는다.
  - 사이드바 내용은 2026-12-12 이전 그대로 — 학생 서비스 11개 항목 + 학생회 전환 카드(임원) /
    섹션별 학생회 메뉴 / 선생님 메뉴.
- **학생 홈**: 2열 바로가기 타일을 없애고 「오늘」 카드 두 장만 둔다.
  - **오늘의 급식** — 오늘 중식 메뉴 전체와 kcal. 급식이 없는 날은 “오늘은 급식이 없어요”.
  - **오늘 내 반 시간표** — 학번에서 나온 내 반(20328 → 2학년 3반)의 오늘 교시 목록.
    수업이 없는 날 · 불러오는 중 · 실패를 구분해 적는다.
  - 시간표 자료는 홈에서도 조용히 받아 둔다 — `app.js`의 `ensureTimetableFor()`가 `home`도 처리
    (승인 + 학번 있는 계정만).
  - 카드를 누르면 `#/meals` · `#/timetable`로 간다.
- **「내 정보」 화면** — `js/views/me.js`, `S.views.me`.
  - 주소: 학생 `#/me`, 학생회 `#/me/council` (같은 화면이지만 `mode()`가 공간을 알아야
    사이드바·하단 탭·테마가 그 공간으로 그려진다). 선생님은 어느 주소든 선생님 메뉴.
  - 담는 것: 프로필(이름·학번·학급·권한·부서) · 프로필 보기 · **내 벌점** · 앱 안 메시지 알림 스위치 ·
    실시간 푸시 알림 · 화면 테마 · 홈 화면에 추가 · 안내 · **학생회 모드로 전환 / 학생 화면으로** · 로그아웃.
  - 학생회 공간에서는 사이드바에만 있던 **아카이브 · 가입·인증 승인 · 구성원 관리 · 결재함 ·
    학년도·명렬표 · 부서 목록**을, 선생님은 **가입 승인 · 명렬표 · 공지사항 · 학교 투표 · 아카이브**를
    같은 화면 아래에 모아 둔다.
  - 하단 탭에서 바로 들어오는 화면이라 서브 헤더(← 뒤로가기) 대신 브랜드 상단 바를 쓴다
    (`isTabScreen()`에 `me` 포함).
- 데스크톱(1025px 이상)은 그대로다 — 사이드바 항목·계정 메뉴·`학생회 모드로 전환` 카드 모두 이전과 같다.
  다만 묶음 화면(급식·시간표·학사일정·공지·투표·우산·커뮤니티·인권 Ask)은 세그먼트와 같은 760px 한 줄로
  모은다(`.group-screen .content`).

## 메시지 두 곳 — 「소통 → 선생님 메시지」와 「학생회 → 메시지」 (2026-12-16)

- **같은 화면, 다른 주소**
  - `#/teacher-dm` — 학생 화면 「소통 → 선생님 메시지」. **학생·학생회 임원 모두** 이 칸을 본다
    (선생님 계정만 안 본다). 선생님과의 1:1 만 보이고, 새 메시지도 선생님만 고를 수 있다.
  - `#/messages` — 학생회 워크스페이스 메시지(전체 톡 · 부서 · 프로젝트 그룹 · 학생회 1:1).
    일반 학생이 이 주소로 들어오면 예전처럼 선생님과의 1:1 화면이 열린다(기존 알림·푸시 링크 유지).
  - 화면 코드는 `js/views/messages.js` 하나다. `dmOnlyMode()` 가 "선생님 1:1 만" 모드인지 정하고
    (일반 학생이면 늘, 아니면 지금 주소가 `#/teacher-dm` 일 때), `baseRoute()` 가 방 링크·뒤로가기
    주소를 `#/teacher-dm/…` / `#/messages/…` 로 맞춘다.
- **분리 규칙**
  - `#/teacher-dm` 목록: `store.teacherDms()` — 선생님이 참여한 1:1 만.
  - `#/messages` 목록(학생회·선생님): 학생회 쪽은 선생님과의 1:1 을 뺀다(같은 대화가 두 곳에
    겹쳐 보이지 않게). 선생님 계정은 예전 그대로 전부 본다.
  - 학생회 임원이 `#/messages/<선생님 1:1 id>`(알림·푸시 링크)로 들어오면 `#/teacher-dm/<id>` 로
    넘긴다(`js/app.js` render 의 `#/messages` 분기).
  - 학생끼리 1:1 은 여전히 없다 — `#/teacher-dm` 에서 `chat-pick-dm` 은 선생님만 통과한다.
- **배지** — 「소통」 탭·「선생님 메시지」 칸·내 정보의 「메시지 N」 알약은 `store.teacherDmUnread()`
  (선생님 1:1 기준), 학생회 하단 「메시지」·사이드바는 `store.councilUnread()`
  (워크스페이스 방들만 — 선생님 1:1 은 뺀 수). 상단 종 아이콘은 예전처럼 알림 + 전체 메시지 수.
- **보안 규칙은 그대로다** — 학생회는 `isCouncil()` 로 `v2_channels`·`v2_messages` 전체 권한이 있고,
  선생님과의 1:1 방 만들기는 `teacherId`·참여자 2명 조건을 이미 통과한다. 콘솔 재게시 불필요.

## 인쇄 / PDF · 워드(.docx) 내려받기 (2026-12-15)

- **인쇄는 「모달이 떠 있는 동안」이 기준이다.** iOS 사파리는 `window.print()` 가 돌아온 **뒤에**
  미리보기를 만들기 때문에, 버튼을 누른 순간에만 `body.is-print-doc` 을 붙였다 떼면 인쇄 시점엔
  클래스가 없어 앱 화면·모달 머리가 문서와 겹쳐 찍힌다(2026-12-15 아이패드 제보).
  `js/app.js` 의 `syncPrintClass()` 가 `#modalRoot` 를 `MutationObserver` 로 지켜보며
  `.doc-print-sheet` → `is-print-doc`, `.poster-print-sheet` → `is-print-poster` 를 붙이고,
  모달이 닫히면 뗀다. `beforeprint`·`afterprint` 에서도 한 번 더 맞춘다.
- **인쇄 규칙은 `css/views.css` 의 「문서 한 장 인쇄」 한 곳에만 있다.** `body.is-print-doc > *` 를
  통째로 `display: none` 으로 지우고 `#modalRoot` 안에서 실제 인쇄할 모달 하나(`.is-print-active`)만
  남긴다 — `visibility: hidden` 은 자리를 차지해 겹침·2쪽을 만들므로 쓰지 않는다.
  새 인쇄 화면을 만들 때는 `.doc-print-sheet` 안에 서식을 넣기만 하면 이 규칙을 그대로 탄다.
- **인쇄 버튼(`doc-print-run`·`poster-print-run`·`umb-qr-print`)은 클래스를 직접 떼지 않는다.**
  떼는 일은 모달이 닫힐 때 `syncPrintClass` 가 한다. 여기에 타이머로 제거를 넣으면 위 버그가 되살아난다.
- **기획안 내려받기는 진짜 OOXML `.docx`** (`js/views/dept/planning.js` 의 `proposalDocx`).
  외부 라이브러리 없이 무압축 zip(store)으로 `[Content_Types].xml` · `_rels/.rels` ·
  `word/document.xml` · `word/_rels/document.xml.rels` · `word/styles.xml` 을 만든다.
  HTML 을 `application/msword`·`.doc` 으로 저장하던 방식은 카카오톡·아이패드 파일 앱에서 열리지 않았다.
  파일 이름은 `프로젝트명_기획안.docx`, 버튼 이름은 「워드(.docx)」.
