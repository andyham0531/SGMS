// auth-guard.js
// 학생회 페이지 공용 로그인 · 권한 보호 모듈
//
// 사용법
//   import { requireCouncilMember, requireAdmin, getCurrentMember } from "./auth-guard.js";
//
//   await requireCouncilMember();  // 로그인 + councilMembers/{email}.active === true 필수
//   await requireAdmin();          // 위 조건 + role === "admin" 까지 확인
//   await getCurrentMember();      // 로그인하지 않았으면 null (페이지는 그대로 보여줌)
//
// 권한이 없으면 login.html 로 보내고, 뒤에 남은 코드는 실행되지 않는다.

import { auth, db, authReady } from "./firebase.js";
import {
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.9.1/firebase-auth.js";
import {
  doc,
  getDoc,
} from "https://www.gstatic.com/firebasejs/11.9.1/firebase-firestore.js";

// 권한 확인이 끝날 때까지 페이지 내용을 감춘다(깜빡임 방지). style.css 의 html.auth-pending 규칙 참고.
const NEVER = () => new Promise(() => {});

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function currentFile() {
  return location.pathname.split("/").pop() || "index.html";
}

// 로그인 후 돌아올 주소를 붙인 login.html 주소
export function loginUrl(reason) {
  const next = currentFile() + location.search;
  const params = new URLSearchParams();
  if (next && !next.startsWith("login.html")) params.set("next", next);
  if (reason) params.set("reason", reason);
  const qs = params.toString();
  return "login.html" + (qs ? "?" + qs : "");
}

function waitForUser() {
  return new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user);
    });
  });
}

// councilMembers/{email} 확인 결과
// { status: "ok", member } | { status: "not-member" } | { status: "error" }
async function readMember(user) {
  const email = (user?.email || "").trim().toLowerCase();
  if (!email) return { status: "not-member" };

  try {
    const snap = await getDoc(doc(db, "councilMembers", email));
    if (!snap.exists()) return { status: "not-member" };

    const data = snap.data();
    const docEmail = (data.email || email).trim().toLowerCase();

    // 문서 ID·이메일·활성 상태를 모두 확인 (비활성 계정은 즉시 차단)
    if (docEmail !== email || data.active !== true) return { status: "not-member" };

    return {
      status: "ok",
      member: {
        ...data,
        email,
        name: data.name || user.displayName || email,
        role: data.role === "admin" ? "admin" : "member",
      },
    };
  } catch (err) {
    console.error("학생회 계정 확인 실패:", err);
    return { status: "error" };
  }
}

// 로그인한 학생회 계정 정보 (없으면 null). 페이지를 막지 않는다.
export async function getCurrentMember() {
  await authReady;
  const user = await waitForUser();
  if (!user) return null;
  const result = await readMember(user);
  return result.status === "ok" ? { ...result.member, user } : null;
}

// 로그인 + 활성 학생회 계정 필요. 통과하면 { user, member } 반환.
export async function requireCouncilMember({ requireAdminRole = false } = {}) {
  document.documentElement.classList.add("auth-pending");

  await authReady;
  const user = await waitForUser();

  if (!user) {
    location.replace(loginUrl("login"));
    return NEVER();
  }

  const result = await readMember(user);

  if (result.status === "error") {
    location.replace(loginUrl("error"));
    return NEVER();
  }

  if (result.status !== "ok") {
    await signOut(auth).catch(() => {});
    location.replace(loginUrl("not-member"));
    return NEVER();
  }

  const member = result.member;

  if (requireAdminRole && member.role !== "admin") {
    document.documentElement.classList.remove("auth-pending");
    renderBlocked("이 페이지는 학생회 관리자만 열 수 있습니다.", member);
    return NEVER();
  }

  renderAuthBar(member);
  document.documentElement.classList.remove("auth-pending");

  return { user, member };
}

export function requireAdmin() {
  return requireCouncilMember({ requireAdminRole: true });
}

export async function signOutToHome() {
  await signOut(auth).catch(() => {});
  location.replace("index.html");
}

// 오른쪽 위에 "이름 · 로그아웃" 막대를 붙인다.
function renderAuthBar(member) {
  if (document.getElementById("authBar")) return;

  const bar = document.createElement("div");
  bar.id = "authBar";
  bar.className = "authBar";
  bar.innerHTML = `
    <span class="authBarName">${escapeHtml(member.name)}${
    member.role === "admin" ? " · 관리자" : ""
  }</span>
    <button type="button" class="authBarBtn">로그아웃</button>
  `;
  bar.querySelector(".authBarBtn").addEventListener("click", signOutToHome);
  document.body.appendChild(bar);
}

// 관리자 전용 페이지에 일반 구성원이 들어왔을 때 보여주는 안내 화면
function renderBlocked(text, member) {
  document.body.innerHTML = `
    <div class="container">
      <div class="adminGate">
        <h1>접근 권한 없음</h1>
        <p>${escapeHtml(text)}</p>
        <p class="authBarHelp">현재 로그인: ${escapeHtml(member.email)} (${escapeHtml(
    member.name
  )})</p>
        <a href="index.html" class="backLink">← 처음으로</a>
        <button type="button" class="authBlockSignOut" style="margin-top:12px;">로그아웃</button>
      </div>
    </div>
  `;
  document
    .querySelector(".authBlockSignOut")
    ?.addEventListener("click", signOutToHome);
}
