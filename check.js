// check.js
// "내 벌점 조회" — 학생이 직접 쓰는 공개 페이지. 로그인 없이 학번 1건만 조회한다.
import { db } from "./firebase.js";
import {
  doc,
  getDoc,
} from "https://www.gstatic.com/firebasejs/11.9.1/firebase-firestore.js";

const studentIdInput = document.getElementById("studentId");
const checkBtn = document.getElementById("checkBtn");
const resultBox = document.getElementById("resultBox");
const resultName = document.getElementById("resultName");
const resultCount = document.getElementById("resultCount");
const resultPenalty = document.getElementById("resultPenalty");

// 공개 조회용 사본(student_lookup)에서 이름을, 벌점 기록(students)에서 횟수를 읽는다.
// 전체 명렬표는 내려받지 않으므로 다른 학생의 명단은 조회되지 않는다.
async function loadStudent(studentId) {
  const [lookupSnap, recordSnap] = await Promise.all([
    getDoc(doc(db, "student_lookup", studentId)),
    getDoc(doc(db, "students", studentId)),
  ]);

  const record = recordSnap.exists() ? recordSnap.data() : null;
  const name =
    (lookupSnap.exists() ? lookupSnap.data().name : null) ||
    (record ? record.studentName : null);

  return { name: name || null, count: record ? record.count || 0 : 0 };
}

async function checkStudent() {
  const studentId = studentIdInput.value.trim();

  if (!studentId) {
    alert("학번을 입력해주세요.");
    return;
  }

  checkBtn.disabled = true;
  try {
    const { name, count } = await loadStudent(studentId);

    if (!name) {
      alert("명렬표에서 해당 학번을 찾을 수 없습니다. 학번을 다시 확인해주세요.");
      resultBox.classList.add("hidden");
      return;
    }

    // 2회당 1점
    const penalty = Math.floor(count / 2);

    resultName.textContent = `${name} (${studentId})`;
    resultCount.textContent = `${count}회`;
    resultPenalty.textContent = penalty > 0 ? `${penalty}점` : "0점 (양호)";
    resultBox.classList.remove("hidden");
  } catch (err) {
    console.error(err);
    alert("조회 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.");
  } finally {
    checkBtn.disabled = false;
  }
}

checkBtn.addEventListener("click", checkStudent);
studentIdInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") checkStudent();
});
