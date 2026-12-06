// admin.js
// 관리자 페이지 — 학생회 관리자(role === "admin")만 열 수 있다.
import { db } from "./firebase.js";
import { requireAdmin } from "./auth-guard.js";
import {
  loadRoster,
  loadRosterMeta,
  parseRosterText,
  saveRoster,
  exportRosterJson,
} from "./students-service.js";
import {
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.9.1/firebase-firestore.js";

// 로그인 + role === "admin" 확인 (아니면 안내 화면/로그인 페이지로)
const { member: me } = await requireAdmin();

document.getElementById("adminWho").textContent = `${me.name} (${me.email}) · 관리자`;
document.getElementById("adminContent").classList.remove("hidden");

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

// value="..." 안에 넣을 때는 따옴표까지 막아야 한다.
function escapeAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/'/g, "&#39;");
}

function toDate(value) {
  if (!value) return null;
  const date = value.toDate ? value.toDate() : new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

function formatDateTime(date) {
  if (!date) return "-";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

let rosterMap = {};
try {
  rosterMap = await loadRoster({ force: true });
} catch (err) {
  console.error("명렬표를 불러오지 못했습니다:", err);
}

// =====================================================
// 1. 학생회·교사 계정 관리 (councilMembers)
// =====================================================
const membersCol = collection(db, "councilMembers");
const memberList = document.getElementById("memberList");
const newMemberEmail = document.getElementById("newMemberEmail");
const newMemberName = document.getElementById("newMemberName");
const newMemberRole = document.getElementById("newMemberRole");
const addMemberBtn = document.getElementById("addMemberBtn");

let membersById = new Map();

onSnapshot(
  membersCol,
  (snapshot) => {
    membersById = new Map(
      snapshot.docs.map((d) => [d.id, { id: d.id, ...d.data() }])
    );

    const members = [...membersById.values()].sort((a, b) => {
      const rank = (m) => (m.role === "admin" ? 0 : 1);
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      return String(a.email || a.id).localeCompare(String(b.email || b.id));
    });

    memberList.innerHTML = members.length
      ? members
          .map((m) => {
            const email = m.email || m.id;
            const isMe = m.id === me.email;
            return `
          <div class="adminRow memberRow">
            <div class="memberMain">
              <span class="memberEmail">${escapeHtml(email)}${isMe ? ' <span class="meTag">나</span>' : ""}</span>
              <span class="memberSub">${m.active === true ? "활성" : "비활성"} · ${
              m.role === "admin" ? "관리자" : "구성원"
            }</span>
            </div>
            <input type="text" value="${escapeAttr(m.name || "")}" data-field="name" data-id="${
              m.id
            }" placeholder="이름" style="flex:1; min-width:80px;">
            <select data-field="role" data-id="${m.id}" style="max-width:100px;">
              <option value="member" ${m.role !== "admin" ? "selected" : ""}>구성원</option>
              <option value="admin" ${m.role === "admin" ? "selected" : ""}>관리자</option>
            </select>
            <label class="activeToggle">
              <input type="checkbox" data-field="active" data-id="${m.id}" ${
              m.active === true ? "checked" : ""
            }> 활성
            </label>
            <div class="adminRowBtns">
              <button class="adminSaveBtn" data-save-member="${m.id}">저장</button>
              <button class="adminDeleteBtn" data-delete-member="${m.id}">삭제</button>
            </div>
          </div>
        `;
          })
          .join("")
      : `<p class="emptyMsg">등록된 계정이 없습니다. 아래에서 추가해 주세요.</p>`;
  },
  (err) => {
    console.error(err);
    memberList.innerHTML = `<p class="emptyMsg">계정 목록을 불러오지 못했습니다. Firestore 규칙을 확인해 주세요.</p>`;
  }
);

addMemberBtn.addEventListener("click", async () => {
  const email = newMemberEmail.value.trim().toLowerCase();
  const name = newMemberName.value.trim();
  const role = newMemberRole.value === "admin" ? "admin" : "member";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    alert("이메일 형식을 확인해주세요.");
    return;
  }
  if (!name) {
    alert("이름을 입력해주세요.");
    return;
  }
  if (membersById.has(email)) {
    alert("이미 등록된 계정입니다. 아래 목록에서 수정해주세요.");
    return;
  }

  addMemberBtn.disabled = true;
  try {
    await setDoc(doc(membersCol, email), {
      email,
      name,
      role,
      active: true,
      createdAt: serverTimestamp(),
      addedBy: me.email,
    });
    newMemberEmail.value = "";
    newMemberName.value = "";
    newMemberRole.value = "member";
    alert(`${name}(${email}) 계정을 ${role === "admin" ? "관리자" : "구성원"}으로 추가했습니다.`);
  } catch (err) {
    console.error(err);
    alert("계정 추가에 실패했습니다. Firestore 규칙을 확인해 주세요.");
  } finally {
    addMemberBtn.disabled = false;
  }
});

memberList.addEventListener("click", async (e) => {
  const saveId = e.target.dataset.saveMember;
  const deleteId = e.target.dataset.deleteMember;

  if (saveId) {
    const row = e.target.closest(".adminRow");
    const name = row.querySelector('[data-field="name"]').value.trim();
    const role = row.querySelector('[data-field="role"]').value === "admin" ? "admin" : "member";
    const active = row.querySelector('[data-field="active"]').checked;

    if (!name) {
      alert("이름은 비울 수 없어요.");
      return;
    }
    if (saveId === me.email && (!active || role !== "admin")) {
      alert("자기 계정의 관리자 권한이나 활성 상태는 바꿀 수 없습니다.");
      return;
    }

    try {
      await updateDoc(doc(membersCol, saveId), { name, role, active });
      alert("저장되었습니다.");
    } catch (err) {
      console.error(err);
      alert("저장에 실패했습니다.");
    }
  }

  if (deleteId) {
    if (deleteId === me.email) {
      alert("자기 계정은 삭제할 수 없습니다.");
      return;
    }
    const target = membersById.get(deleteId);
    const ok = confirm(`${target?.name || deleteId} 계정을 삭제하시겠습니까?`);
    if (!ok) return;

    try {
      await deleteDoc(doc(membersCol, deleteId));
    } catch (err) {
      console.error(err);
      alert("삭제에 실패했습니다.");
    }
  }
});

// =====================================================
// 2. 명렬표 관리 (app_data/students_roster + student_lookup)
// =====================================================
const rosterMeta = document.getElementById("rosterMeta");
const rosterFile = document.getElementById("rosterFile");
const rosterText = document.getElementById("rosterText");
const rosterPreview = document.getElementById("rosterPreview");
const rosterPreviewBtn = document.getElementById("rosterPreviewBtn");
const rosterSaveBtn = document.getElementById("rosterSaveBtn");
const rosterDownloadBtn = document.getElementById("rosterDownloadBtn");

let pendingRoster = null;

async function refreshRosterMeta() {
  try {
    const meta = await loadRosterMeta();
    rosterMeta.innerHTML = meta.exists
      ? `현재 <b>${meta.count}명</b> · 최종 수정 ${formatDateTime(
          meta.updatedAt
        )}${meta.updatedBy ? ` (${escapeHtml(meta.updatedBy)})` : ""}`
      : `아직 Firestore에 명렬표가 없습니다. 백업 JSON을 올려 주세요.`;
  } catch (err) {
    console.error(err);
    rosterMeta.textContent = "명렬표 정보를 불러오지 못했습니다. Firestore 규칙을 확인해 주세요.";
  }
}
refreshRosterMeta();

function showPreview(map) {
  const ids = Object.keys(map).sort();
  const sample = ids
    .slice(0, 3)
    .map((id) => `${escapeHtml(id)} ${escapeHtml(map[id])}`)
    .join(" · ");
  rosterPreview.innerHTML = `<b>${ids.length}명</b> 인식됨 (${escapeHtml(
    ids[0] || ""
  )} ~ ${escapeHtml(ids[ids.length - 1] || "")})<br>예: ${sample}${
    ids.length > 3 ? " …" : ""
  }`;
}

rosterPreviewBtn.addEventListener("click", () => {
  try {
    pendingRoster = parseRosterText(rosterText.value);
    showPreview(pendingRoster);
  } catch (err) {
    pendingRoster = null;
    rosterPreview.textContent = "⚠️ " + err.message;
  }
});

rosterFile.addEventListener("change", async () => {
  const file = rosterFile.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    rosterText.value = text;
    pendingRoster = parseRosterText(text);
    showPreview(pendingRoster);
  } catch (err) {
    pendingRoster = null;
    rosterPreview.textContent = "⚠️ " + err.message;
  }
});

rosterSaveBtn.addEventListener("click", async () => {
  let map = pendingRoster;
  if (!map) {
    try {
      map = parseRosterText(rosterText.value);
    } catch (err) {
      alert(err.message);
      return;
    }
  }

  const count = Object.keys(map).length;
  const currentCount = Object.keys(rosterMap).length;
  const ok = confirm(
    `명렬표를 ${count}명으로 저장합니다.\n현재 Firestore: ${currentCount}명\n\n기존 명렬표를 덮어씁니다. 계속할까요?`
  );
  if (!ok) return;

  rosterSaveBtn.disabled = true;
  try {
    const result = await saveRoster(map, { updatedBy: me.email });
    rosterMap = map;
    pendingRoster = null;
    rosterPreview.innerHTML = `✅ 저장 완료 — <b>${result.count}명</b> (쓴 문서 ${result.written}건, 정리한 문서 ${result.deleted}건)`;
    await refreshRosterMeta();
  } catch (err) {
    console.error(err);
    alert("명렬표 저장에 실패했습니다: " + err.message);
  } finally {
    rosterSaveBtn.disabled = false;
  }
});

rosterDownloadBtn.addEventListener("click", async () => {
  rosterDownloadBtn.disabled = true;
  try {
    const json = await exportRosterJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sgms-students-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error(err);
    alert("명렬표를 내려받지 못했습니다.");
  } finally {
    rosterDownloadBtn.disabled = false;
  }
});

// =====================================================
// 3. 우산 담당자 관리
// =====================================================
const managersCol = collection(db, "umbrella_managers");
const managerList = document.getElementById("managerList");
const newManagerName = document.getElementById("newManagerName");
const newManagerPhone = document.getElementById("newManagerPhone");
const addManagerBtn = document.getElementById("addManagerBtn");

onSnapshot(managersCol, (snapshot) => {
  const managers = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  managerList.innerHTML = managers.length
    ? managers
        .map(
          (m) => `
          <div class="adminRow">
            <input type="text" value="${escapeHtml(m.name)}" data-field="name" data-id="${m.id}" data-type="manager" style="flex:1;">
            <input type="text" value="${escapeAttr(m.phone || "")}" data-field="phone" data-id="${m.id}" data-type="manager" style="flex:1;">
            <div class="adminRowBtns">
              <button class="adminSaveBtn" data-save-manager="${m.id}">저장</button>
              <button class="adminDeleteBtn" data-delete-manager="${m.id}">삭제</button>
            </div>
          </div>
        `
        )
        .join("")
    : `<p class="emptyMsg">등록된 담당자가 없어요</p>`;
});

addManagerBtn.addEventListener("click", async () => {
  const name = newManagerName.value.trim();
  const phone = newManagerPhone.value.trim();
  if (!name) {
    alert("이름을 입력해주세요.");
    return;
  }
  await addDoc(managersCol, { name, phone });
  newManagerName.value = "";
  newManagerPhone.value = "";
});

managerList.addEventListener("click", async (e) => {
  const saveId = e.target.dataset.saveManager;
  const delId = e.target.dataset.deleteManager;

  if (saveId) {
    const row = e.target.closest(".adminRow");
    const name = row.querySelector('[data-field="name"]').value.trim();
    const phone = row.querySelector('[data-field="phone"]').value.trim();
    if (!name) {
      alert("이름은 비울 수 없어요.");
      return;
    }
    await updateDoc(doc(db, "umbrella_managers", saveId), { name, phone });
    alert("저장되었습니다.");
  }

  if (delId) {
    const ok = confirm("이 담당자를 삭제하시겠습니까?");
    if (!ok) return;
    await deleteDoc(doc(db, "umbrella_managers", delId));
  }
});

// =====================================================
// 4. 급식선도 학생 데이터
// =====================================================
const studentsCol = collection(db, "students");
const studentList = document.getElementById("studentList");
const newStudentId = document.getElementById("newStudentId");
const newStudentName = document.getElementById("newStudentName");
const newStudentCount = document.getElementById("newStudentCount");
const addStudentBtn = document.getElementById("addStudentBtn");

onSnapshot(studentsCol, (snapshot) => {
  const students = snapshot.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => a.id.localeCompare(b.id));

  studentList.innerHTML = students.length
    ? students
        .map(
          (s) => `
          <div class="adminRow">
            <span class="studentIdTag">${escapeHtml(s.studentId || s.id)}</span>
            <input type="text" value="${escapeAttr(s.studentName || "")}" data-field="studentName" data-id="${s.id}" style="flex:1;">
            <input type="number" value="${s.count || 0}" data-field="count" data-id="${s.id}" style="width:60px; flex:none;">
            <div class="adminRowBtns">
              <button class="adminSaveBtn" data-save-student="${s.id}">저장</button>
              <button class="adminDeleteBtn" data-delete-student="${s.id}">삭제</button>
            </div>
          </div>
        `
        )
        .join("")
    : `<p class="emptyMsg">등록된 학생 데이터가 없어요</p>`;
});

addStudentBtn.addEventListener("click", async () => {
  const studentId = newStudentId.value.trim();
  const studentName = newStudentName.value.trim();
  const count = Number(newStudentCount.value) || 0;
  if (!studentId || !studentName) {
    alert("학번과 이름을 입력해주세요.");
    return;
  }
  if (rosterMap[studentId] && rosterMap[studentId] !== studentName) {
    const ok = confirm(`명렬표의 이름은 "${rosterMap[studentId]}"입니다. 그대로 저장할까요?`);
    if (!ok) return;
  }
  const studentRef = doc(db, "students", studentId);
  const existingSnap = await getDoc(studentRef);
  if (existingSnap.exists()) {
    await updateDoc(studentRef, { studentName, count });
  } else {
    await setDoc(studentRef, { studentId, studentName, count });
  }
  newStudentId.value = "";
  newStudentName.value = "";
  newStudentCount.value = "";
});

studentList.addEventListener("click", async (e) => {
  const saveId = e.target.dataset.saveStudent;
  const delId = e.target.dataset.deleteStudent;

  if (saveId) {
    const row = e.target.closest(".adminRow");
    const studentName = row.querySelector('[data-field="studentName"]').value.trim();
    const count = Number(row.querySelector('[data-field="count"]').value) || 0;
    if (!studentName) {
      alert("이름은 비울 수 없어요.");
      return;
    }
    await updateDoc(doc(db, "students", saveId), { studentName, count });
    alert("저장되었습니다.");
  }

  if (delId) {
    const ok = confirm("이 학생 데이터를 삭제하시겠습니까?");
    if (!ok) return;
    await deleteDoc(doc(db, "students", delId));
  }
});

// =====================================================
// 5. 우산 대여 제한 명단 (umbrella_bans)
// =====================================================
const bansCol = collection(db, "umbrella_bans");
const banList = document.getElementById("banList");
const syncBanBtn = document.getElementById("syncBanBtn");

onSnapshot(bansCol, (snapshot) => {
  const bans = snapshot.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((b) => {
      const until = toDate(b.banUntil);
      return until && until.getTime() > Date.now();
    })
    .sort((a, b) => (toDate(a.banUntil) || 0) - (toDate(b.banUntil) || 0));

  banList.innerHTML = bans.length
    ? bans
        .map(
          (b) => `
          <div class="adminRow">
            <span class="studentIdTag">${escapeHtml(b.studentId || b.id)}</span>
            <span style="flex:1;">${escapeHtml(b.studentName || "")} · 해제일 ${formatDateTime(
            toDate(b.banUntil)
          )}</span>
            <div class="adminRowBtns">
              <button class="adminDeleteBtn" data-clear-ban="${b.id}">해제</button>
            </div>
          </div>
        `
        )
        .join("")
    : `<p class="emptyMsg">현재 대여 제한 중인 학생이 없습니다.</p>`;
});

banList.addEventListener("click", async (e) => {
  const id = e.target.dataset.clearBan;
  if (!id) return;
  const ok = confirm("이 학생의 대여 제한을 해제하시겠습니까?");
  if (!ok) return;
  await deleteDoc(doc(bansCol, id));
});

syncBanBtn.addEventListener("click", async () => {
  syncBanBtn.disabled = true;
  try {
    const [recordsSnap, bansSnap] = await Promise.all([
      getDocs(collection(db, "umbrella_records")),
      getDocs(bansCol),
    ]);

    const wanted = new Map();
    recordsSnap.forEach((d) => {
      const r = d.data();
      const until = toDate(r.banUntil);
      if (!until || until.getTime() <= Date.now()) return;
      const prev = wanted.get(r.studentId);
      if (!prev || until > prev.banUntil) {
        wanted.set(r.studentId, {
          banUntil: until,
          studentName: r.studentName || "",
          reason: `연체 ${r.overdueDays || 0}일 반납`,
        });
      }
    });

    let written = 0;
    for (const [studentId, info] of wanted) {
      await setDoc(doc(db, "umbrella_bans", studentId), {
        studentId,
        studentName: info.studentName,
        banUntil: info.banUntil,
        reason: info.reason,
        updatedAt: serverTimestamp(),
      });
      written++;
    }

    let removed = 0;
    for (const d of bansSnap.docs) {
      if (wanted.has(d.id)) continue;
      await deleteDoc(doc(db, "umbrella_bans", d.id));
      removed++;
    }

    alert(`대여 제한 명단을 갱신했습니다.\n제한 ${written}명 · 해제 ${removed}명`);
  } catch (err) {
    console.error(err);
    alert("대여 제한 명단 갱신에 실패했습니다: " + err.message);
  } finally {
    syncBanBtn.disabled = false;
  }
});

// =====================================================
// 6. 마이너스 처리 로그
// =====================================================
const logsCol = collection(db, "admin_logs");
const logList = document.getElementById("logList");

onSnapshot(logsCol, (snapshot) => {
  const logs = snapshot.docs
    .map((d) => d.data())
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

  logList.innerHTML = logs.length
    ? logs
        .map((l) => {
          const date = l.createdAt?.toDate ? l.createdAt.toDate() : null;
          const dateStr = date
            ? `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(
                2,
                "0"
              )}:${String(date.getMinutes()).padStart(2, "0")}`
            : "";
          return `
            <div class="logItem">
              ${escapeHtml(l.studentName)} (${escapeHtml(l.studentId)}) — ${
            l.delta > 0 ? "+" : ""
          }${l.delta}회 처리
              <div class="logMeta">${escapeHtml(l.source || "")} · 처리 후 ${
            l.countAfter
          }회 · ${dateStr}</div>
            </div>
          `;
        })
        .join("")
    : `<p class="emptyMsg">기록된 로그가 없어요</p>`;
});
