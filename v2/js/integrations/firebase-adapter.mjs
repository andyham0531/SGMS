/* ============================================================
   SGMS v2 — Firebase 어댑터 골격 (아직 앱에 로드하지 않음)
   목표: js/store.js와 같은 이름의 함수를 제공해, 화면 코드를 고치지 않고
        localStorage 데모 → Firestore 실서비스로 바꾼다.

   시험 후 순서
     1. firebase.js (기존 프로젝트 설정 재사용)
     2. 이 파일에서 signIn / onAuthStateChanged 연결
     3. store의 각 함수 호출부를 adapter로 교체
     4. docs/firestore.rules.v2.draft 검토 후 게시

   주의: 이 파일은 프로토타입에 로드되지 않는다. 라이브 Firebase에 쓰지 않는다.
   ============================================================ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.9.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.9.1/firebase-firestore.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/11.9.1/firebase-auth.js";

/* 기존 프로젝트 설정 (work/sgms-refactor-2026-12-06/firebase.js와 동일) */
const firebaseConfig = {
  apiKey: "AIzaSyAY8lTf9ubAbSzjZ-iqlfFTaC7oAnRv8lg",
  authDomain: "sgms-cdd40.firebaseapp.com",
  projectId: "sgms-cdd40",
  storageBucket: "sgms-cdd40.firebasestorage.app",
  messagingSenderId: "414165913171",
  appId: "1:414165913171:web:d8f5e87538f6ab6b49c0a6",
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

/* ── 인증 ─────────────────────────────────────────────── */
export function watchAuth(callback) {
  return onAuthStateChanged(auth, callback);
}
export const signInGoogle = () => signInWithPopup(auth, googleProvider);
export const signInEmail = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const signUpEmail = (email, password) => createUserWithEmailAndPassword(auth, email, password);
export const signOutNow = () => signOut(auth);

/* ── 사용자 · 승인 ──────────────────────────────────────
   users/{uid} 문서와 verification/{uid} 문서를 함께 다룬다.
   승인 시 verification 문서의 photoData를 지우고 purged=true로 바꾼다. */
export const adapter = {
  async getUser(uid) {},
  async listPending() {},
  async applyUser(uid, payload) {},
  async approveUser(uid, { deptId, position, role, verifyOnly }) {},
  async rejectUser(uid, reason) {},
  async purgeVerification(uid) {},

  /* ── 학생 서비스 ─────────────────────────────────── */
  async listNotices() {},
  async listSchedule() {},
  async listMeals() {},          // NEIS는 js/integrations/neis.js 사용
  async createAsk(payload) {},
  async listAnsweredAsks() {},
  async listCommunityPosts() {}, // onSnapshot 권장
  async createCommunityPost(payload) {},
  async reportPost(postId, reason) {},
  async moderatePost(postId, action) {},

  /* ── 학생회 ─────────────────────────────────────── */
  async listChannels() {},
  subscribeMessages(channelId, onNext) {},   // onSnapshot
  async sendMessage(channelId, text) {},
  async listBudget(year) {},
  async saveBudget(year, budget) {},
  async listProposals() {},
  async saveProposal(id, data) {},
  async submitProposal(id) {},
  async reviewProposal(id, decision, text) {},
  async listArchive(filters) {},
};

/* ── 메모 ──────────────────────────────────────────────
   · 명렬표: app_data/students_roster (기존 students-service.js 재사용)
   · 인증 사진: users/{uid}.verification + verification/{uid}.photoData
     (Firestore 1MB 제한 안에서 200KB 이하로 압축)
   · 메시지·게시판은 onSnapshot으로 실시간 구독
   · 쓰기 실패·권한 오류는 화면에서 토스트로 안내
   · 오프라인 캐시는 Firestore persistence로 처리
*/
