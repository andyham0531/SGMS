// umbrella_check.js
// 학생이 직접 쓰는 공개 페이지(우산 대여 · 반납). 로그인 없이 사용한다.
import { db } from "./firebase.js";
import { fetchStudentName } from "./students-service.js";
import {
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  getDocs,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.9.1/firebase-firestore.js";

const TOTAL_UMBRELLAS = 15;
const OVERDUE_DAYS = 3;
const BAN_DAYS = 30;

const umbrellaCol = collection(db, "umbrellas");
const recordCol = collection(db, "umbrella_records");
const managersCol = collection(db, "umbrella_managers");

// 담당자 목록: 관리자 페이지(admin.html)에서 추가/삭제한 내용을 불러와
// 우산 번호를 인원수만큼 균등하게 나눠 배정한다.
let managers = [];
async function loadManagers() {
  try {
    const snap = await getDocs(managersCol);
    managers = snap.docs.map((d) => d.data());
  } catch (err) {
    console.error("담당자 목록을 불러오지 못했습니다:", err);
  }
}
loadManagers();

function getManager(number) {
  if (!managers.length) return { name: "담당자", phone: "" };
  const bandSize = Math.ceil(TOTAL_UMBRELLAS / managers.length);
  const idx = Math.min(managers.length - 1, Math.floor((number - 1) / bandSize));
  return managers[idx];
}

function smsHref(phone) {
  return "sms:" + (phone || "").replace(/-/g, "");
}

function getPassedDays(time) {
  if (!time) return 0;
  const date = time.toDate ? time.toDate() : new Date(time);
  return Math.floor((Date.now() - date.getTime()) / 86400000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    alert("메시지가 복사되었습니다! 문자/카카오톡에 붙여넣어 보내주세요.");
  } catch (err) {
    alert("복사에 실패했어요. 아래 문구를 직접 선택해서 복사해주세요:\n\n" + text);
  }
}

function toDate(value) {
  if (!value) return null;
  const date = value.toDate ? value.toDate() : new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

// 학번-이름 확인은 공개 조회용 문서(student_lookup/{학번}) 1건만 읽는다.
const nameCache = new Map();
async function lookupRosterName(studentId) {
  if (nameCache.has(studentId)) return nameCache.get(studentId);
  const name = await fetchStudentName(studentId);
  nameCache.set(studentId, name);
  return name;
}

// ===== 모드 전환 =====
const modeRentBtn = document.getElementById("modeRentBtn");
const modeReturnBtn = document.getElementById("modeReturnBtn");
const rentFlow = document.getElementById("rentFlow");
const returnFlow = document.getElementById("returnFlow");

modeRentBtn.addEventListener("click", () => {
  modeRentBtn.classList.add("active");
  modeReturnBtn.classList.remove("active");
  rentFlow.classList.remove("hidden");
  returnFlow.classList.add("hidden");
});

modeReturnBtn.addEventListener("click", () => {
  modeReturnBtn.classList.add("active");
  modeRentBtn.classList.remove("active");
  returnFlow.classList.remove("hidden");
  rentFlow.classList.add("hidden");
});

// =====================================================
// 대여 플로우
// =====================================================
const rentStudentIdInput = document.getElementById("rentStudentId");
const rentStudentNameInput = document.getElementById("rentStudentName");
const rentUmbrellaSelect = document.getElementById("rentUmbrellaSelect");

const rentStep2 = document.getElementById("rentStep2");
const rentManagerInfo = document.getElementById("rentManagerInfo");
const rentMessageBox = document.getElementById("rentMessageBox");
const rentCopyBtn = document.getElementById("rentCopyBtn");
const rentSmsLink = document.getElementById("rentSmsLink");

const rentStep3 = document.getElementById("rentStep3");
const rentSignaturePad = document.getElementById("rentSignaturePad");
const clearRentSignatureBtn = document.getElementById("clearRentSignature");
const confirmRentBtn = document.getElementById("confirmRentBtn");
const rentSigCtx = rentSignaturePad.getContext("2d");
let hasRentSignature = false;
let hasCopiedRent = false;

rentStudentIdInput.addEventListener("input", scheduleRentValidate);
rentStudentNameInput.addEventListener("input", scheduleRentValidate);
rentUmbrellaSelect.addEventListener("change", scheduleRentValidate);

async function loadAvailableUmbrellas() {
  const snapshot = await getDocs(umbrellaCol);
  const umbrellaData = {};
  snapshot.forEach((docSnap) => {
    umbrellaData[docSnap.id] = docSnap.data();
  });

  rentUmbrellaSelect.innerHTML = '<option value="">우산 번호 선택</option>';
  for (let i = 1; i <= TOTAL_UMBRELLAS; i++) {
    const data = umbrellaData[i];
    const isAvailable = !data || !data.status || data.status === "대여가능";
    const opt = document.createElement("option");
    opt.value = i;
    opt.textContent = isAvailable ? `${i}번 (대여가능)` : `${i}번 (${data.status})`;
    if (!isAvailable) opt.disabled = true;
    rentUmbrellaSelect.appendChild(opt);
  }
}
loadAvailableUmbrellas();

// 입력할 때마다 조회하지 않도록 살짝 늦춰서 확인한다.
let rentValidateTimer = null;
let rentValidateToken = 0;
function scheduleRentValidate() {
  clearTimeout(rentValidateTimer);
  rentValidateTimer = setTimeout(() => validateRentStep1(), 250);
}

async function validateRentStep1() {
  const id = rentStudentIdInput.value.trim();
  const name = rentStudentNameInput.value.trim();
  const number = rentUmbrellaSelect.value;

  const rentIdError = document.getElementById("rentIdError");

  if (!id || !name || !number) {
    rentStep2.classList.add("hidden");
    rentStep3.classList.add("hidden");
    hasCopiedRent = false;
    if (rentIdError) rentIdError.classList.add("hidden");
    return;
  }

  const token = ++rentValidateToken;
  let rostered = null;
  try {
    rostered = await lookupRosterName(id);
  } catch (err) {
    console.error("명렬표 조회 실패:", err);
  }
  if (token !== rentValidateToken) return;

  // 학번+이름이 명렬표와 정확히 일치해야 다음 단계로 진행
  if (!rostered || rostered !== name) {
    rentStep2.classList.add("hidden");
    rentStep3.classList.add("hidden");
    hasCopiedRent = false;
    if (rentIdError) rentIdError.classList.remove("hidden");
    return;
  }

  if (rentIdError) rentIdError.classList.add("hidden");

  const manager = getManager(Number(number));
  rentManagerInfo.textContent = `${manager.name} 담당 · ${manager.phone}`;
  rentMessageBox.value = `${id} ${name} ${number}번 우산 대여합니다`;
  rentSmsLink.href = smsHref(manager.phone);
  rentStep2.classList.remove("hidden");

  // 학번/이름/번호가 바뀌면 복사 절차부터 다시
  hasCopiedRent = false;
  rentStep3.classList.add("hidden");
}

rentCopyBtn.addEventListener("click", async () => {
  await copyText(rentMessageBox.value);
  hasCopiedRent = true;
  rentSigCtx.clearRect(0, 0, rentSignaturePad.width, rentSignaturePad.height);
  hasRentSignature = false;
  rentStep3.classList.remove("hidden");
});

// 서명 캔버스
function setupSignaturePad(canvas, ctx, onDraw) {
  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  }
  let drawing = false;
  function startDraw(e) {
    drawing = true;
    onDraw(true);
    const pos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    e.preventDefault();
  }
  function draw(e) {
    if (!drawing) return;
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.strokeStyle = "#1b2a4a";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.stroke();
    e.preventDefault();
  }
  function endDraw() {
    drawing = false;
  }
  canvas.addEventListener("mousedown", startDraw);
  canvas.addEventListener("mousemove", draw);
  canvas.addEventListener("mouseup", endDraw);
  canvas.addEventListener("mouseleave", endDraw);
  canvas.addEventListener("touchstart", startDraw);
  canvas.addEventListener("touchmove", draw);
  canvas.addEventListener("touchend", endDraw);
}
setupSignaturePad(rentSignaturePad, rentSigCtx, (v) => (hasRentSignature = v));

clearRentSignatureBtn.addEventListener("click", () => {
  rentSigCtx.clearRect(0, 0, rentSignaturePad.width, rentSignaturePad.height);
  hasRentSignature = false;
});

async function checkBan(studentId) {
  // 대여 제한은 umbrella_bans/{학번} 문서 1건으로 확인한다. (대여 이력 목록은 비공개)
  try {
    const snap = await getDoc(doc(db, "umbrella_bans", studentId));
    if (!snap.exists()) return null;
    const until = toDate(snap.data().banUntil);
    return until && until.getTime() > Date.now() ? until : null;
  } catch (err) {
    console.error("대여 제한 확인 실패:", err);
    return null;
  }
}

confirmRentBtn.addEventListener("click", async () => {
  if (!hasCopiedRent) {
    alert("먼저 담당자에게 메시지를 복사해서 보내주세요.");
    return;
  }
  if (!hasRentSignature) {
    const skip = confirm("서명이 없습니다. 서명 없이 진행하시겠습니까?");
    if (!skip) return;
  }

  const id = rentStudentIdInput.value.trim();
  const name = rentStudentNameInput.value.trim();
  const number = Number(rentUmbrellaSelect.value);
  const manager = getManager(number);

  confirmRentBtn.disabled = true;
  try {
    const banUntil = await checkBan(id);
    if (banUntil) {
      alert(`연체 이력으로 인해 현재 대여가 제한된 상태입니다.\n(해제일: ${banUntil.toLocaleDateString("ko-KR")})`);
      return;
    }

    // 이미 다른 우산을 대여 중인지 확인
    const snapshot = await getDocs(umbrellaCol);
    let alreadyRentingNumber = null;
    snapshot.forEach((docSnap) => {
      const d = docSnap.data();
      if (d.status === "대여중" && d.studentId === id) {
        alreadyRentingNumber = docSnap.id;
      }
    });
    if (alreadyRentingNumber) {
      alert(`이미 ${alreadyRentingNumber}번 우산을 대여 중입니다. 한 번에 하나만 빌릴 수 있어요.`);
      return;
    }

    const rentDate = serverTimestamp();
    const signatureData = hasRentSignature ? rentSignaturePad.toDataURL("image/png") : "";

    const recordRef = await addDoc(recordCol, {
      umbrellaNumber: number,
      studentId: id,
      studentName: name,
      manager: manager.name,
      rentDate,
      returnDate: null,
      overdueDays: 0,
      isOverdue: false,
      banUntil: null,
      signature: signatureData,
      status: "대여중",
    });

    await setDoc(doc(db, "umbrellas", String(number)), {
      number,
      status: "대여중",
      studentId: id,
      studentName: name,
      manager: manager.name,
      rentDate,
      recordId: recordRef.id,
    });

    alert(`${number}번 우산 대여가 완료되었습니다! 잊지 말고 ${manager.name} 담당자에게 문자 보내는 것도 확인해주세요.`);

    rentStudentIdInput.value = "";
    rentStudentNameInput.value = "";
    rentUmbrellaSelect.value = "";
    rentStep2.classList.add("hidden");
    rentStep3.classList.add("hidden");
    hasCopiedRent = false;
    loadAvailableUmbrellas();
  } catch (err) {
    console.error(err);
    if (err?.code === "permission-denied") {
      alert("대여 처리가 거부되었습니다.\n학번·이름이 명렬표와 같은지, 이미 대여 중인 우산은 없는지 확인해 주세요.");
    } else {
      alert("대여 처리 중 오류가 발생했습니다. 담당자에게 알려주세요.");
    }
  } finally {
    confirmRentBtn.disabled = false;
  }
});

// =====================================================
// 반납 플로우
// =====================================================
const returnStudentIdInput = document.getElementById("returnStudentId");
const returnStudentNameInput = document.getElementById("returnStudentName");
const findReturnBtn = document.getElementById("findReturnBtn");

const returnStep2 = document.getElementById("returnStep2");
const returnFoundTitle = document.getElementById("returnFoundTitle");
const returnManagerInfo = document.getElementById("returnManagerInfo");
const returnMessageBox = document.getElementById("returnMessageBox");
const returnCopyBtn = document.getElementById("returnCopyBtn");
const returnSmsLink = document.getElementById("returnSmsLink");

const returnStep3 = document.getElementById("returnStep3");
const returnPhotoInput = document.getElementById("returnPhotoInput");
const copyPhotoBtn = document.getElementById("copyPhotoBtn");
const returnPhotoSmsLink = document.getElementById("returnPhotoSmsLink");
const pastePhotoHint = document.getElementById("pastePhotoHint");

const returnStep4 = document.getElementById("returnStep4");
const finalReturnBtn = document.getElementById("finalReturnBtn");

const returnBanMsg = document.getElementById("returnBanMsg");

let currentReturnNumber = null;
let currentReturnData = null;
let hasCopiedReturn = false;
let hasSentPhoto = false;

findReturnBtn.addEventListener("click", async () => {
  const id = returnStudentIdInput.value.trim();
  const name = returnStudentNameInput.value.trim();

  if (!id || !name) {
    alert("학번과 이름을 모두 입력해주세요.");
    return;
  }

  let rostered = null;
  try {
    rostered = await lookupRosterName(id);
  } catch (err) {
    console.error("명렬표 조회 실패:", err);
  }

  if (!rostered || rostered !== name) {
    alert("학번과 이름이 명렬표와 일치하지 않습니다. 다시 확인해주세요.");
    return;
  }

  returnStep2.classList.add("hidden");
  returnStep3.classList.add("hidden");
  returnStep4.classList.add("hidden");
  returnBanMsg.classList.add("hidden");
  returnPhotoSmsLink.classList.add("hidden");
  pastePhotoHint.classList.add("hidden");
  hasCopiedReturn = false;
  hasSentPhoto = false;

  findReturnBtn.disabled = true;
  try {
    const snapshot = await getDocs(umbrellaCol);
    let found = null;
    let foundNumber = null;

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data.studentId === id && data.status === "대여중") {
        found = data;
        foundNumber = docSnap.id;
      }
    });

    if (!found) {
      alert("현재 대여중인 우산이 없습니다.");
      return;
    }

    currentReturnNumber = foundNumber;
    currentReturnData = found;

    const manager = getManager(Number(foundNumber));
    const days = getPassedDays(found.rentDate);

    returnFoundTitle.textContent = `${foundNumber}번 우산 · ${days}일째 대여중`;
    returnManagerInfo.textContent = `${manager.name} 담당 · ${manager.phone}`;
    returnMessageBox.value = `${id} ${name} ${foundNumber}번 우산 반납합니다`;
    returnSmsLink.href = smsHref(manager.phone);
    returnPhotoSmsLink.href = smsHref(manager.phone);

    returnStep2.classList.remove("hidden");
  } finally {
    findReturnBtn.disabled = false;
  }
});

returnCopyBtn.addEventListener("click", async () => {
  await copyText(returnMessageBox.value);
  hasCopiedReturn = true;
  returnPhotoInput.value = "";
  returnPhotoSmsLink.classList.add("hidden");
  pastePhotoHint.classList.add("hidden");
  returnStep3.classList.remove("hidden");
});

copyPhotoBtn.addEventListener("click", async () => {
  const file = returnPhotoInput.files[0];
  if (!file) {
    alert("반납 사진을 먼저 첨부해주세요.");
    return;
  }

  try {
    await navigator.clipboard.write([new ClipboardItem({ [file.type]: file })]);
    alert("사진이 복사되었습니다! 문자 앱을 열고 붙여넣어 주세요.");
  } catch (err) {
    alert("이 기기/브라우저에서는 사진 복사가 지원되지 않아요.\n문자 앱을 연 뒤 사진을 직접 첨부해서 보내주세요.");
  }

  returnPhotoSmsLink.classList.remove("hidden");
  pastePhotoHint.classList.remove("hidden");
});

returnPhotoSmsLink.addEventListener("click", () => {
  hasSentPhoto = true;
  returnStep4.classList.remove("hidden");
});

finalReturnBtn.addEventListener("click", async () => {
  if (!hasCopiedReturn) {
    alert("먼저 담당자에게 메시지를 복사해서 보내주세요.");
    return;
  }
  if (!hasSentPhoto) {
    alert("먼저 반납 사진을 담당자에게 보내주세요.");
    return;
  }

  finalReturnBtn.disabled = true;
  try {
    const overdueDays = getPassedDays(currentReturnData.rentDate);
    const isOverdue = overdueDays >= OVERDUE_DAYS;

    await setDoc(doc(db, "umbrellas", String(currentReturnNumber)), {
      number: Number(currentReturnNumber),
      status: "대여가능",
    });

    if (currentReturnData.recordId) {
      await updateDoc(doc(db, "umbrella_records", currentReturnData.recordId), {
        returnDate: serverTimestamp(),
        overdueDays: isOverdue ? overdueDays : 0,
        isOverdue,
        banUntil: isOverdue ? new Date(Date.now() + BAN_DAYS * 86400000) : null,
        status: "반납완료",
      });
    }

    if (isOverdue) {
      alert(`반납 처리되었습니다.\n연체(${overdueDays}일)로 인해 ${BAN_DAYS}일간 대여가 제한됩니다.`);
    } else {
      alert("반납이 완료되었습니다. 감사합니다!");
    }

    returnStudentIdInput.value = "";
    returnStudentNameInput.value = "";
    returnStep2.classList.add("hidden");
    returnStep3.classList.add("hidden");
    returnStep4.classList.add("hidden");
    currentReturnNumber = null;
    currentReturnData = null;
    hasCopiedReturn = false;
    hasSentPhoto = false;
  } catch (err) {
    console.error(err);
    if (err?.code === "permission-denied") {
      alert("반납 처리가 거부되었습니다. 이미 반납 처리된 우산인지 확인해 주세요.");
    } else {
      alert("반납 처리 중 오류가 발생했습니다. 담당자에게 알려주세요.");
    }
  } finally {
    finalReturnBtn.disabled = false;
  }
});
