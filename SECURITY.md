# SGMS 보안 정리 노트

2026-12-06 기준 개편 내용입니다. 이 내용은 `main` 브랜치에 커밋되어 GitHub에 올라가 있고, **`students-data.js`는 git 기록에서도 제거했습니다**(3-⑤ 참고).

---

## 1. 무엇이 바뀌었나

| 문제 | 이전 | 지금 |
| --- | --- | --- |
| 431명 명렬표가 공개 GitHub에 커밋됨 | `students-data.js`를 브라우저가 그대로 내려받음 | **파일 삭제.** 명렬표는 Firestore(`app_data/students_roster`)에만 저장 |
| 관리자 페이지 비밀번호 `1234` | 누구나 입력하면 관리자 화면 | **비밀번호 삭제.** Google 로그인 + `councilMembers` 관리자 권한 확인 |
| 학생회 페이지 무인증 접근 | 아무나 급식선도·아침선도·우산·일정 수정 | `auth-guard.js`로 로그인·활성 계정 확인 후에만 진입 |
| Firestore 규칙 없음(테스트 모드 추정) | 누구나 읽고 쓰기 가능 | `firestore.rules`에 컬렉션별 권한 정의 |
| 구성원 추가에 Firebase Console 필요 | 매번 콘솔 접속 | `admin.html`에서 계정 추가·권한 변경·비활성화·삭제 |

### 파일

- **삭제**: `students-data.js` (백업은 `downloads/sgms-students-backup.json`, 431명)
- **추가**: `auth-guard.js`, `students-service.js`, `firestore.rules`, 이 문서
- **수정**: `admin.html`·`admin.js`(전면 개편), `check.js`, `morning.js`, `lunch.js`, `umbrella_check.js`, `umbrella_admin.js`, `umbrella_records.js`, `schedule.html`·`schedule.js`, `login.html`, `index.html`, `style.css`

---

## 2. 데이터 구조

```
councilMembers/{이메일}          { email, name, role: "admin"|"member", active: true|false }
app_data/students_roster        { map: { "10101": "홍길동", ... }, count, updatedAt, updatedBy }
student_lookup/{학번}            { studentId, name }      ← 로그인 없이 "한 명"만 조회하는 사본
students/{학번}                  { studentId, studentName, count }   ← 급식선도 벌점
morning_records/{id}            아침선도 기록
schedule_events/{id}            학생회 일정
umbrella_managers/{id}          { name, phone }
umbrellas/{번호}                 { number, status, studentId, ... }
umbrella_records/{id}           대여 이력(서명 포함)
umbrella_bans/{학번}             { studentId, banUntil, reason }
admin_logs/{id}                 마이너스 처리 로그
```

명렬표를 **문서 1개**에 넣은 이유: 431명 데이터가 약 10KB로 Firestore 문서 제한(1MB)의 1% 수준이고,
읽기가 **1회**로 끝납니다(학생별 문서 431개를 읽는 방식과 비교해 읽기 요금·속도 모두 유리).
대신 로그인하지 않는 학생 페이지는 전체 문서를 읽을 수 없으므로, `student_lookup/{학번}` 사본으로
**한 명씩만** 이름을 확인합니다(목록 조회는 차단).

---

## 3. 배포 순서 (사이트가 끊기지 않는 순서)

> 지금 공개된 옛 코드는 로그인 없이 Firestore에 쓰기 때문에, **규칙을 먼저 게시하면 옛 사이트가 바로 막힙니다.**
> 그래서 아래 순서로 진행합니다. (1~2는 관리자 문서와 코드, 3에서 잠그고, 4에서 데이터를 채웁니다)

### ① 최초 관리자 계정 만들기 (Firebase Console, 1회)
Firestore → 데이터 → `councilMembers` 컬렉션 → 문서 추가
- 문서 ID: **본인 학교 Google 이메일을 소문자로** (예: `andyham0531@gmail.com`)
- 필드

  | 필드 | 타입 | 값 |
  | --- | --- | --- |
  | email | string | 같은 이메일(소문자) |
  | name | string | 이름 |
  | role | string | `admin` |
  | active | boolean | `true` |

> 문서 ID와 `email` 값이 다르면 로그인이 거부됩니다. 콘솔 작업은 규칙과 무관하게 항상 됩니다.

### ② 새 코드 올리기 (승인 후)
```bash
cd SGMS
git add -A
git commit -m "학생 명렬표를 Firestore로 이전, 관리자 인증·보안 규칙 적용"
git push origin main
```
GitHub Pages가 갱신되면 `students-data.js`가 사라지고 로그인 기반 코드가 올라갑니다.
(이 시점에는 아직 옛 규칙이라도 사이트가 정상 동작합니다.)

### ③ Firestore 규칙 게시 (이때부터 잠깁니다)
1. Firebase Console → **Firestore Database** → **규칙(Rules)** 탭
2. 지금 규칙을 복사해 백업해 둡니다(되돌릴 때 필요).
3. 이 저장소의 `firestore.rules` 내용을 그대로 붙여넣고 **게시**.

### ④ 명렬표를 Firestore로 옮기기
1. `admin.html` 접속 → Google 로그인 (관리자 계정)
2. **명렬표 관리** → 파일 선택 → `downloads/sgms-students-backup.json` 선택
3. `431명 인식됨` 확인 → **Firestore에 저장**
4. `현재 431명 · 최종 수정 …` 로 바뀌면 완료. `check.html`에서 학번 하나를 조회해 이름·횟수가 나오는지 확인

### ⑤ GitHub 기록 정리 — 완료 (2026-12-06)
`students-data.js`는 2026-07-07에 처음 올라가 2026-12-06까지 공개 저장소 기록에 남아 있었습니다.
2026-12-06에 `main`의 전체 기록(157개 커밋)에서 파일을 제거하고(`git filter-branch --index-filter`) 강제 push했습니다.
확인: `git log --all --name-only | grep students-data.js` 결과가 비어 있어야 합니다.

> 강제 push 이전에 내려받은 사본(포크·클론·캐시)에는 옛 기록이 남을 수 있습니다. 이 저장소에는 포크가 없었습니다.
> GitHub는 이전 커밋을 SHA로 한동안 보관할 수 있으므로, 완전 삭제가 필요하면 GitHub 지원팀에 민감 데이터 제거(purge)를 요청합니다.

---

## 4. 누가 무엇을 볼 수 있나

### 로그인 없이 (학생)
| 페이지 | 가능한 것 |
| --- | --- |
| `index.html` | 오늘의 일정 팝업, 다가오는 학생회 일정 |
| `check.html` | 자기 학번 1건의 이름·벌점 조회 |
| `umbrella-check.html` | 우산 대여·반납 (학번+이름이 명렬표와 일치해야 진행) |
| `rhythm.html` | 박자게임 |
| `login.html` | 학생회 로그인 |

### 학생회 로그인 필요
`lunch.html`, `morning.html`, `umbrella_admin.html`, `umbrella_records.html`, `schedule.html`(수정),
`admin.html`(관리자만)

### 컬렉션별 규칙
| 컬렉션 | 읽기 | 쓰기 |
| --- | --- | --- |
| `councilMembers` | 본인 / 관리자 전체 | 관리자 |
| `app_data` | 학생회 | 관리자 |
| `student_lookup` | **공개(문서 1건 get만)** | 관리자 |
| `students` | **공개(get 1건)**, 목록은 학생회 | 학생회 |
| `morning_records` | 학생회 | 학생회 |
| `schedule_events` | 공개 | 학생회 |
| `umbrella_managers` | 공개 | 관리자 |
| `umbrellas` | 공개 | 학생회 + 검증된 공개 대여/반납 |
| `umbrella_records` | 학생회 | 학생회 + 검증된 공개 대여/반납 |
| `umbrella_bans` | 공개(get 1건) | 학생회 |
| `admin_logs` | 학생회 | 학생회(생성·삭제) |
| 그 외 | 전부 차단 | 전부 차단 |

---

## 5. 남겨 둔 공개 범위 (알고 계셔야 할 것)

1. **학번 하나로 이름 1건 조회** — `check.html`·`umbrella-check.html`이 로그인 없이 동작해야 해서
   `student_lookup`·`students`에 문서 1건 `get`을 허용했습니다. 학번을 계속 바꿔 가며 한 명씩
   조회하는 것은 기술적으로 가능합니다(목록 통째로 내려받는 것은 차단). 완전히 막으려면 두 페이지를
   로그인 필수로 바꿔야 합니다.
2. **우산 현황 공개** — 대여 가능 여부를 보여줘야 해서 `umbrellas`를 공개 읽기로 두었습니다.
   여기에는 현재 대여자의 이름·학번이 들어 있습니다(기존 화면과 동일).
3. **담당자 이름·연락처 공개** — 학생이 담당자에게 문자를 보내는 흐름이라 `umbrella_managers` 읽기를
   공개로 두었습니다. 감추려면 우산 대여 페이지를 로그인 필수로 바꾸고 규칙을 학생회 전용으로 바꾸면 됩니다.
4. **우산 대여/반납은 로그인 없이 쓰기 허용** — 다만 규칙에서 아래를 모두 검사합니다.
   학번·이름이 명렬표와 일치, 대여 제한 중이 아닐 것, 이미 대여 중인 우산이 아닐 것, 대여 이력 문서와
   연결될 것, 반납은 대여 중인 문서만 상태 변경. 대여 이력은 반납 시 서명·이름·대여일을 바꿀 수 없습니다.

---

## 6. 자주 막히는 곳

| 증상 | 원인 / 해결 |
| --- | --- |
| 로그인 후 "등록된 학생회 계정이 아닙니다" | `councilMembers` 문서 ID·email이 대소문자까지 같은지, `active`가 `true`인지 확인 |
| `Missing or insufficient permissions` | 규칙 게시 전이거나, 로그인 계정이 `active`가 아님. 브라우저 콘솔에서 어느 컬렉션인지 확인 |
| 관리자 페이지가 "이 페이지는 학생회 관리자만" | `role` 값이 `admin`인지 확인 |
| 명렬표 저장이 실패 | 관리자 계정인지, 규칙의 `app_data`/`student_lookup` 쓰기 허용 확인 |
| 우산 대여가 안 됨 | 명렬표에 학번·이름이 있는지(= 명렬표 업로드 완료), 대여 제한(`umbrella_bans`) 여부 확인 |

---

## 7. 되돌리기

코드는 `git revert` 또는 이전 커밋으로 되돌리고, Firestore 규칙은 ①에서 백업한 내용을 다시 게시하면 됩니다.
`students-data.js`는 이제 git 기록에 없어 복구되지 않습니다. 명렬표 원본은 `downloads/sgms-students-backup.json`(431명)에
그대로 남아 있고, Firestore에 올린 뒤에는 `app_data/students_roster`가 원본이 됩니다.
