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

## 주의

- `v2_channels`·`v2_meta` 같은 Firestore `v2_*` 데이터는 지우거나 덮어쓰지 않습니다.
- 기본 부서 8개·기본 채널 9개는 `js/data/seed.js`가 원본이고, Firestore가 비어 있으면
  `js/db.js`의 `bootstrap()`이 이 값으로 만들어 줍니다. 화면 쪽은 `store.ensureBase()`가
  늘 채워 두므로 채널이 비어도 메시지 화면이 죽지 않습니다.
