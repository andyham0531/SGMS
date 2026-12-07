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
