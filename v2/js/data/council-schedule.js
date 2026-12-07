/* ============================================================
   SGMS v2 — 학생회 일정 기본값 (기존 SGMS 일정 화면의 형식)

   원본 `andyham0531/SGMS`의 `schedule.html` · `schedule.js`에서 가져온 것은
   **일정의 형식과 사용 흐름**이다.
     · 월 달력(일~토 7열) + 날짜 칸의 일정 미리보기
     · 날짜를 누르면 그날 일정 목록 + 등록/수정/삭제
     · 항목: 날짜 · 제목 · 시간/메모 · 장소 · 담당
   원본 Firestore에 있던 8~11월 지난 일정 17건은 옮기지 않았다.
   대신 앱을 열었을 때 바로 써 볼 수 있도록 다가오는 일정 2건만 둔다.
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  const pad = (n) => String(n).padStart(2, "0");
  const offsetDay = (n) => {
    const x = new Date();
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() + n);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  };

  const ITEMS = [
    {
      id: "cs01",
      date: offsetDay(1),
      title: "학생회 정기회의",
      place: "도서관 세미나실",
      owner: "박소윤",
      time: "16:30",
      memo: "부서별 진행 상황 한 줄씩 준비",
    },
    {
      id: "cs02",
      date: offsetDay(7),
      title: "체육제 플러스",
      place: "운동장 · 체육관",
      owner: "고승우",
      time: "09:00~15:30",
      memo: "우천 시 체육관·강당으로 축소 운영",
    },
  ];

  S.councilSchedule = {
    year: new Date().getFullYear(),
    source: "기존 SGMS 일정 화면(schedule.html · schedule.js)의 형식",
    checkedAt: "2026-12-07",
    items: ITEMS,
  };
})();
