// students-service.js
// 명렬표(학번 → 이름)를 Firestore에서 읽고 쓰는 모듈.
//
// 저장 구조
//   1) app_data/students_roster   { map: { "10101": "홍길동", ... }, count, updatedAt }
//      → 431명 전체를 문서 1개에 담는다. 읽기 1회로 끝나서 431개 문서를 읽는 것보다
//        읽기 횟수·속도 모두 유리하다(약 10KB, Firestore 1MB 제한의 1%).
//      → 학생회 계정만 읽을 수 있다.
//   2) student_lookup/{학번}      { studentId, name }
//      → 로그인하지 않는 학생용 페이지(내 벌점 조회 / 우산 조회)가 "한 명"의 이름만
//        확인할 때 쓰는 공개 조회용 사본. 목록(list) 조회는 막고, 문서 1건 get만 허용한다.
//        (rules: student_lookup — allow get: true / allow list: isCouncilMember())
//
// 명렬표를 수정하면 admin.html 의 "명렬표 업로드"가 두 곳을 한 번에 갱신한다.

import { db } from "./firebase.js";
import {
  doc,
  getDoc,
  collection,
  getDocs,
  writeBatch,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.9.1/firebase-firestore.js";

const ROSTER_DOC = doc(db, "app_data", "students_roster");
const LOOKUP_COL = collection(db, "student_lookup");

// 같은 탭에서 명렬표를 반복해서 읽지 않도록 메모리에 캐시
let rosterCache = null;

/** 전체 명렬표 (학생회 계정 전용). { "10101": "홍길동", ... } */
export async function loadRoster({ force = false } = {}) {
  if (rosterCache && !force) return rosterCache;

  try {
    const snap = await getDoc(ROSTER_DOC);
    const data = snap.exists() ? snap.data() : {};
    rosterCache = (data && data.map) || {};
  } catch (err) {
    // 규칙·네트워크 문제로 읽지 못해도 페이지 자체는 동작하도록 빈 명렬표로 계속한다.
    console.error("명렬표를 불러오지 못했습니다:", err);
    rosterCache = rosterCache || {};
  }
  return rosterCache;
}

/** 캐시된 명렬표에서 이름 찾기 (loadRoster 이후 사용) */
export function cachedName(studentId) {
  if (!rosterCache) return null;
  return rosterCache[studentId] || null;
}

/** 한 명의 이름만 조회 (로그인 불필요 · 문서 1건 읽기) */
export async function fetchStudentName(studentId) {
  const id = String(studentId || "").trim();
  if (!id) return null;

  const snap = await getDoc(doc(LOOKUP_COL, id));
  if (snap.exists()) return snap.data().name || null;

  // 명렬표에 없더라도 벌점 기록이 있으면 그 이름을 쓴다.
  const recordSnap = await getDoc(doc(db, "students", id));
  return recordSnap.exists() ? recordSnap.data().studentName || null : null;
}

/** 명렬표 문서의 메타 정보 (인원·최종 수정) */
export async function loadRosterMeta() {
  const snap = await getDoc(ROSTER_DOC);
  if (!snap.exists()) return { exists: false, count: 0, updatedAt: null };
  const data = snap.data();
  return {
    exists: true,
    count: data.count ?? Object.keys(data.map || {}).length,
    updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
    updatedBy: data.updatedBy || "",
  };
}

/**
 * 붙여넣기/업로드한 텍스트를 { 학번: 이름 } 으로 변환한다.
 * 아래 형식을 모두 받는다.
 *   - { "10101": "홍길동", ... }              (백업 JSON)
 *   - { "map": { ... } }                      (Firestore 문서 형태)
 *   - [{ "studentId": "10101", "studentName": "홍길동" }, ...]
 *   - "10101,홍길동" 줄바꿈 목록 (쉼표/탭/공백 구분, 머리글 줄은 자동 무시)
 */
export function parseRosterText(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("내용이 비어 있습니다.");

  // 1) JSON
  if (raw.startsWith("{") || raw.startsWith("[")) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error("JSON 형식이 올바르지 않습니다: " + err.message);
    }

    let source = parsed;
    if (!Array.isArray(parsed) && parsed && typeof parsed === "object") {
      source = parsed.map || parsed.students || parsed;
    }

    if (Array.isArray(source)) {
      const map = {};
      source.forEach((item) => {
        if (!item || typeof item !== "object") return;
        const id = String(item.studentId ?? item.id ?? item["학번"] ?? "").trim();
        const name = String(item.studentName ?? item.name ?? item["이름"] ?? "").trim();
        if (id && name) map[id] = name;
      });
      return validateRoster(map);
    }

    if (source && typeof source === "object") {
      const map = {};
      Object.entries(source).forEach(([id, name]) => {
        const key = String(id).trim();
        const value = String(name ?? "").trim();
        if (key && value) map[key] = value;
      });
      return validateRoster(map);
    }

    throw new Error("명렬표 형식을 알아볼 수 없습니다.");
  }

  // 2) CSV / TSV / 공백 구분
  const map = {};
  raw.split(/\r?\n/).forEach((line) => {
    // "10101, 홍길동" / "10101\t홍길동" / "10101 홍길동" 모두 허용
    const match = line.trim().match(/^(\d{4,6})[\s,\t]+(.+)$/);
    if (!match) return; // "학번,이름" 같은 머리글 줄은 건너뛴다.
    const id = match[1];
    const name = match[2].trim();
    if (!name) return;
    map[id] = name;
  });

  return validateRoster(map);
}

function validateRoster(map) {
  const entries = Object.entries(map);
  if (!entries.length) throw new Error("인식된 학생이 없습니다. 형식을 확인해주세요.");

  const cleaned = {};
  entries.forEach(([id, name]) => {
    const key = String(id).trim();
    const value = String(name).trim();
    if (!/^\d{4,6}$/.test(key)) return;
    if (!value || value.length > 20) return;
    cleaned[key] = value;
  });

  const count = Object.keys(cleaned).length;
  if (!count) throw new Error("유효한 학번·이름 쌍이 없습니다.");
  return cleaned;
}

/**
 * 명렬표를 Firestore에 저장한다. (관리자 계정 전용)
 *   - app_data/students_roster 1건
 *   - student_lookup/{학번} 문서들 (새로 생긴 학번은 만들고, 빠진 학번은 지운다)
 * Firestore 배치 쓰기 제한(500건)에 맞춰 400건씩 나눠 보낸다.
 */
export async function saveRoster(map, { updatedBy = "" } = {}) {
  const entries = Object.entries(map);
  if (!entries.length) throw new Error("저장할 명렬표가 비어 있습니다.");

  // 기존 student_lookup 문서 목록 (지워야 할 학번 계산용)
  const existingSnap = await getDocs(LOOKUP_COL);
  const existingIds = new Set(existingSnap.docs.map((d) => d.id));
  const nextIds = new Set(entries.map(([id]) => id));

  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let deleted = 0;

  async function flush(force = false) {
    if (pending === 0) return;
    if (!force && pending < 400) return;
    await batch.commit();
    batch = writeBatch(db);
    pending = 0;
  }

  // 1) 전체 명렬표 문서
  batch.set(ROSTER_DOC, {
    map,
    count: entries.length,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
  pending++;
  written++;

  // 2) 학생별 조회용 사본
  for (const [id, name] of entries) {
    batch.set(doc(LOOKUP_COL, id), {
      studentId: id,
      name,
      updatedAt: serverTimestamp(),
    });
    pending++;
    written++;
    if (pending >= 400) await flush(true);
  }

  // 3) 명렬표에서 빠진 학번의 사본 삭제
  for (const id of existingIds) {
    if (nextIds.has(id)) continue;
    batch.delete(doc(LOOKUP_COL, id));
    pending++;
    deleted++;
    if (pending >= 400) await flush(true);
  }

  await flush(true);

  rosterCache = map; // 저장 직후 캐시 갱신
  return { written, deleted, count: entries.length };
}

/** 현재 Firestore에 있는 명렬표를 JSON 문자열로 내려받기 */
export async function exportRosterJson() {
  const map = await loadRoster({ force: true });
  return JSON.stringify(map, null, 2) + "\n";
}

/** 저장된 명렬표의 학번 개수만 빠르게 확인 */
export async function rosterCount() {
  const map = await loadRoster();
  return Object.keys(map).length;
}
