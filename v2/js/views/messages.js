/* ============================================================
   SGMS v2 — 메시지 (전체 · 부서 · 프로젝트 그룹 · 1:1)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});
  const U = S.util;
  const UI = S.ui;
  const store = S.store;
  const h = U.html;
  const icon = S.icon;

  /* ── 두 주소, 한 화면 (2026-12-16) ───────────────────
     「소통 → 선생님 메시지」(#/teacher-dm)는 학생·학생회 임원이 똑같이 쓰는
     선생님과의 1:1 화면이고, 학생회 워크스페이스의 메시지는 #/messages 그대로다.
     일반 학생의 기존 주소(#/messages)도 같은 화면을 연다 — 예전 알림·푸시 링크가 살아 있게. */
  const baseRoute = () => (S.router.current().name === "teacher-dm" ? "teacher-dm" : "messages");
  /* 선생님과의 1:1 만 보이는 화면인가 — 일반 학생은 늘 그렇고, 학생회 임원은 소통 탭에서. */
  const dmOnlyMode = () => store.isRegularStudent() || S.router.current().name === "teacher-dm";

  /* ── 메시지 첨부(사진·파일) 그리기 ────────────────────
     Firebase Storage 없이 Firestore 문서 안에 넣은 dataUrl 을 그대로 그린다.
     사진은 썸네일로 보이고 누르면 큰 미리보기, 파일은 내려받기 버튼이 된다. */
  function attachItems(m) {
    if (Array.isArray(m.attach)) return m.attach.filter((a) => a && a.dataUrl);
    /* 예전 메시지의 { name, size } 문자열 첨부 — 내려받기 없이 이름만 보여 준다. */
    if (m.attach && m.attach.name) return [{ legacy: true, name: m.attach.name, size: m.attach.size }];
    return [];
  }

  function fileKindLabel(type, name) {
    const t = String(type || "");
    const ext = (String(name || "").split(".").pop() || "").toUpperCase();
    if (/pdf/.test(t)) return "PDF";
    if (/wordprocessingml|\.docx?$/i.test(t + " " + name)) return "DOC";
    if (/presentationml|\.pptx?$/i.test(t + " " + name)) return "PPT";
    if (/spreadsheetml|\.xlsx?$/i.test(t + " " + name)) return "XLS";
    if (/hwp|haansoft/i.test(t)) return "HWP";
    if (/zip|compressed/.test(t)) return "ZIP";
    if (/^text\//.test(t)) return "TXT";
    return ext.length <= 4 ? ext : "파일";
  }

  function attachBlock(chanId, m) {
    const list = attachItems(m);
    if (!list.length) return "";
    const photos = list.filter((a) => a.kind === "image" && !a.legacy);
    const files = list.filter((a) => a.kind !== "image" && !a.legacy);
    const legacy = list.filter((a) => a.legacy);
    const arg = (a) => `${chanId}|${m.id}|${Array.isArray(m.attach) ? m.attach.indexOf(a) : list.indexOf(a)}`;
    return h`
      <div class="msg-atts">
        ${photos.length ? h`
          <div class="msg-imgs ${photos.length > 1 ? "is-multi" : ""}">
            ${photos.map((a) => h`
              <button type="button" class="msg-img" data-action="msg-image" data-arg="${arg(a)}" aria-label="${a.name || "사진"} 크게 보기">
                <img src="${a.dataUrl}" alt="${a.name || "사진"}" loading="lazy" decoding="async"${a.w && a.h ? h` width="${a.w}" height="${a.h}"` : ""}>
              </button>`)}
          </div>` : ""}
        ${files.map((a) => h`
          <button type="button" class="msg-file" data-action="msg-download" data-arg="${arg(a)}" aria-label="${a.name} 내려받기">
            <span class="mf-ic">${icon("file")}</span>
            <span class="mf-main"><b>${a.name}</b><em>${fileKindLabel(a.type, a.name)} · ${U.bytesLabel(a.size)}</em></span>
            <span class="mf-dl">${icon("download")}</span>
          </button>`)}
        ${legacy.map((a) => h`
          <div class="msg-attach">${icon("file")}<span>${a.name}</span><span class="faint">${a.size || ""}</span></div>`)}
      </div>`;
  }

  /* 입력창 위에 붙는 첨부 대기 칩 — 사진 썸네일 · 파일명/용량 · × 삭제. */
  S.views.msgAttachChips = function (channelId) {
    const items = (S.chatAttach && S.chatAttach.list(channelId)) || [];
    if (!items.length) return "";
    const encoded = items.reduce((s, a) => s + String(a.dataUrl || "").length, 0);
    const imgs = items.filter((a) => a.kind === "image").length;
    const files = items.length - imgs;
    const sum = [imgs ? `사진 ${imgs}장` : "", files ? `파일 ${files}개` : ""].filter(Boolean).join(" · ");
    return h`
      <div class="ca-wrap">
        ${items.map((a) => (a.kind === "image" ? h`
          <div class="ca-chip ca-photo">
            <img src="${a.dataUrl}" alt="${a.name || "사진"}">
            <button type="button" class="ca-x" data-action="msg-attach-remove" data-arg="${a.id}" aria-label="${a.name || "사진"} 빼기">${icon("x")}</button>
          </div>` : h`
          <div class="ca-chip ca-file">
            <span class="ca-ic">${icon("file")}</span>
            <span class="ca-main"><b>${a.name}</b><em>${fileKindLabel(a.type, a.name)} · ${U.bytesLabel(a.size)}</em></span>
            <button type="button" class="ca-x" data-action="msg-attach-remove" data-arg="${a.id}" aria-label="${a.name} 빼기">${icon("x")}</button>
          </div>`))}
      </div>
      <div class="ca-sum">${sum} · 전송 크기 ${U.bytesLabel(encoded)}</div>`;
  };

  function channelGroups(dmOnly) {
    /* 「선생님 메시지」 — 선생님과의 1:1 만. 학생끼리·학생회 방은 목록에도 없다.
       학생회 워크스페이스 메시지에서는 반대로 선생님과의 1:1을 빼 둔다 — 같은 대화가
       두 곳에 겹쳐 보이지 않게(2026-12-16). 선생님은 자기 메시지함 그대로 본다. */
    const isTeacherDm = (c) => c.type === "dm" && !!store.teacherOfDm(c);
    const all = store.channelsForMe();
    const list = dmOnly ? all.filter(isTeacherDm)
      : store.isTeacher() ? all : all.filter((c) => !isTeacherDm(c));
    /* 학생에게는 「학생만 톡」이 「전체 톡」보다 위에 온다. 선생님에게는 학생만 톡이
       아예 보이지 않는다(canSeeChannel). */
    const alls = list.filter((c) => c.type === "all")
      .slice()
      .sort((a, b) => (b.studentsOnly ? 1 : 0) - (a.studentsOnly ? 1 : 0));
    return [
      { label: "전체", items: alls },
      { label: "부서", items: list.filter((c) => c.type === "dept") },
      { label: "프로젝트 그룹", items: list.filter((c) => c.type === "group") },
      { label: "1:1 메시지", items: list.filter((c) => c.type === "dm") },
    ].filter((g) => g.items.length);
  }

  /* 채널 왼쪽 표식 — 부서 점 · 상대 아바타 · 그룹 아이콘 · # */
  function channelMark(c) {
    if (c.type === "dept") return h`<span class="dept-dot" style="background:${store.dept(c.deptId)?.color}"></span>`;
    if (c.type === "dm") return UI.avatar(store.dmPartner(c) || "?", "avatar-xs");
    if (c.type === "group") return h`<span class="grp-ic">${icon("users")}</span>`;
    return h`<span class="hash">#</span>`;
  }

  /* 채널 한 줄 — 직접 만든 1:1·그룹방은 왼쪽으로 밀면 “삭제”가 드러난다.
     전체·부서 기본 채널은 실수로 지워지지 않도록 스와이프 대상에서 뺀다. */
  function channelRow(c, active, base) {
    const unread = store.unread(c.id);
    const row = h`
      <a class="chan-item ${active ? "is-active" : ""}" href="#/${base}/${c.id}" draggable="false">
        ${channelMark(c)}
        <span class="nm">${store.channelTitle(c)}</span>
        ${unread ? h`<span class="badge">${unread}</span>` : ""}
      </a>`;
    if (!store.canDeleteChannel(c)) return row;
    return h`
      <div class="chan-swipe" data-swipe-id="${c.id}">
        <div class="chan-swipe-actions">
          <button type="button" class="chan-swipe-del" data-action="chat-delete" data-arg="${c.id}" aria-label="${store.channelTitle(c)} 대화 삭제">
            ${icon("trash")}<span>삭제</span>
          </button>
        </div>
        ${row}
      </div>`;
  }

  S.views.messages = function (channelId) {
    const me = store.me();
    if (!me || me.status !== "approved") return S.views.council();
    /* 선생님과의 1:1 대화만 — 방 목록에도 그 대화들만 담긴다(2026-12-16).
       일반 학생은 늘, 학생회 임원은 「소통 → 선생님 메시지」(#/teacher-dm)에서. */
    const dmOnly = dmOnlyMode();
    const base = baseRoute();
    const groups = channelGroups(dmOnly);
    const picked = store.channel(channelId);
    /* 볼 수 없는 방(다른 부서 채널·학생회 방)의 주소로 들어오면 볼 수 있는 곳으로 보낸다.
       일반 학생·선생님 메시지 화면은 목록으로 돌아간다(선생님과의 대화만 남아 있다).
       채널 목록이 아직 비어 있어도(초기화 직후 · 동기화 전) 화면이 멈추지 않도록 한다. */
    const ch = (picked && store.canSeeChannel(picked) && (!dmOnly || store.teacherOfDm(picked))
      ? picked : (dmOnly ? null : store.defaultChannel()));
    const listMode = !channelId || !ch;

    /* 방 목록 — 일반 학생·학생회·선생님이 같은 모양을 쓴다. */
    const side = h`
      <aside class="chan-side">
        <div class="chan-head">
          <span class="chan-title">${dmOnly ? "선생님 메시지" : "메시지"}</span>
          <span class="badge badge-neutral">${dmOnly ? store.teacherDmUnread() : store.isTeacher() ? store.totalUnread() : store.councilUnread()} 안읽음</span>
        </div>
        <div class="chan-actions">
          <button type="button" class="btn btn-secondary btn-sm btn-block chan-new" data-action="chat-new">
            ${icon("plus")} ${dmOnly ? "선생님께 새 메시지" : "새 대화 · 방 만들기"}
          </button>
          ${groups.some((g) => g.items.some((x) => store.canDeleteChannel(x))) ? h`
            <div class="chan-tip">${icon("info")} 1:1·그룹방은 왼쪽으로 밀면 삭제할 수 있어요</div>` : ""}
        </div>
        <div class="chan-scroll">
          ${groups.map((g) => h`
            <div class="chan-group">${g.label}</div>
            ${g.items.map((c) => channelRow(c, !listMode && c.id === ch?.id, base))}`)}
        </div>
        ${store.isTeacher() ? h`
          <div class="chan-setting">
            <span>학생 메시지 받기</span>
            <button type="button" class="switch ${store.acceptsStudentDm() ? "on" : ""}" role="switch"
              aria-checked="${store.acceptsStudentDm() ? "true" : "false"}"
              data-action="chat-student-dm" aria-label="학생 1:1 메시지 받기"></button>
          </div>` : ""}
      </aside>`;

    if (!ch) {
      /* 선생님 메시지 — 아직 대화가 없거나 볼 수 없는 방 주소로 들어온 경우. 목록만 보여 준다. */
      if (dmOnly) {
        return h`
          <div class="msg-layout">
            ${side}
            <section class="chat">
              <div class="chat-body">
                ${UI.empty("chat", "선생님께 메시지를 보내 보세요", "선생님을 고르면 1:1 대화가 열려요.",
                  `<button type="button" class="btn btn-secondary" data-action="chat-new">${icon("plus")} 선생님께 새 메시지</button>`)}
              </div>
            </section>
          </div>`;
      }
      return h`
        ${UI.pageHead({ eyebrow: "학생회", title: "메시지", sub: "학생회 임원끼리 나누는 대화" })}
        <div class="card card-pad">
          ${UI.empty("chat", "메시지방을 준비하고 있어요", "잠시 뒤 다시 열어 주세요. 계속 이러면 새로고침해 주세요.",
            `<button type="button" class="btn btn-secondary" data-action="reload-data">새로고침</button>`)}
        </div>`;
    }
    /* 첨부 대기 목록·치던 글은 방마다 하나 — 다른 방으로 옮기면 비운다. */
    if (S.chatAttach) S.chatAttach.bind(ch.id);
    if (S.chatDraft) S.chatDraft.bind(ch.id);
    const messages = store.state.messages[ch.id] || [];
    const members = store.channelMembers(ch);
    const title = store.channelTitle(ch);
    const partner = ch.type === "dm" ? store.dmPartner(ch) : null;
    const dept = store.dept(ch.deptId);
    const isDm = ch.type === "dm";
    const isGroup = ch.type === "group";

    /* 읽음 처리 (방을 실제로 열었을 때만) */
    if (!listMode) store.markRead(ch.id);

    let lastDay = "";
    let lastUser = "";
    let lastAt = 0;

    return h`
      <div class="msg-layout ${channelId ? "has-chat" : ""}">
        ${side}

        <section class="chat">
          <header class="chat-head">
            <a class="icon-btn mobile-chat-back" href="#/${base}" data-action="chat-back" aria-label="방 목록으로" style="display:none">${icon("chevronLeft")}</a>
            <div class="grow" style="min-width:0">
              <div class="chat-title">
                ${ch.type === "all" ? h`<span class="hash">#</span>` : ""}
                ${isDm && partner ? UI.avatar(partner, "avatar-xs") : ""}
                ${isGroup ? h`<span class="grp-ic">${icon("users")}</span>` : ""}
                ${title}
                ${dept ? UI.deptChip(dept) : ""}
              </div>
              <div class="chat-sub">${isDm
                ? "1:1 메시지 · 나와 " + title + " 님만 볼 수 있어요"
                : isGroup
                  ? `${members.length}명 참여 · 프로젝트 그룹방`
                  : `${members.length}명 참여 · ${ch.desc}`}</div>
            </div>
            <div class="avatar-stack">${members.slice(0, 3).map((u) => UI.avatar(u, "avatar-xs"))}</div>
            <button type="button" class="icon-btn mobile-chat-new" data-action="chat-new" aria-label="새 대화 · 방 만들기" style="display:none">${icon("plus")}</button>
            <button class="icon-btn" data-action="chat-info" data-arg="${ch.id}" aria-label="채널 정보">${icon("info")}</button>
            <button class="icon-btn" data-action="push-settings" aria-label="실시간 푸시 알림" title="알림 설정">${icon("bell")}</button>
          </header>

          <div class="chat-body" id="chatBody">
            <div class="chat-intro">
              <h3>${ch.type === "all" ? ch.name : title}</h3>
              <p>${ch.type === "all"
                ? ch.studentsOnly
                  ? "학생만 보는 방이에요. 선생님에게는 보이지 않아요."
                  : "학생과 선생님이 함께 보는 방이에요."
                : ch.type === "dept"
                  ? "부서 업무 논의와 파일 공유"
                  : isDm
                    ? `${partner?.position || "학생회"} · 둘만 보는 대화예요.`
                    : `프로젝트 그룹방 · ${members.map((u) => u.name).join(" · ")}`}</p>
            </div>
            ${messages.length ? messages.map((m) => {
              const u = store.user(m.userId);
              const d = new Date(m.at);
              const ymd = U.ymd(d);
              const showDay = ymd !== lastDay;
              const cont = !showDay && m.userId === lastUser && d.getTime() - lastAt < 5 * 60000;
              lastDay = ymd;
              lastUser = m.userId;
              lastAt = d.getTime();
              return h`
                ${showDay ? h`<div class="msg-day">${U.dateLabel(d)} ${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]}요일</div>` : ""}
                <div class="msg ${cont ? "cont" : ""}">
                  <div class="msg-avatar">${cont ? "" : UI.avatar(u, "avatar-sm")}</div>
                  <div class="msg-body">
                    ${cont ? "" : h`<div class="msg-head"><span class="msg-name">${u?.name || "알 수 없음"}</span><span class="msg-time">${U.timeLabel(d)}</span></div>`}
                    ${m.text ? h`<div class="msg-text">${m.text}</div>` : ""}
                    ${attachBlock(ch.id, m)}
                  </div>
                </div>`;
            }) : UI.empty("chat", "첫 메시지를 남겨보세요", isDm ? `${title} 님에게 먼저 인사를 건네 보세요.` : isGroup ? "함께할 사람에게 첫 메시지를 보내 보세요." : "부서원에게 인사해 보세요.")}
          </div>

          <div class="composer">
            <div class="composer-atts" id="msgAttachList">${S.views.msgAttachChips(ch.id)}</div>
            <div class="composer-box">
              <textarea id="msgInput" rows="1" placeholder="${title}에 메시지 보내기" aria-label="메시지 입력">${(S.chatDraft && S.chatDraft.value(ch.id)) || ""}</textarea>
              <div class="composer-tools">
                <button class="icon-btn" data-action="composer-attach" aria-label="사진·파일 첨부" title="사진·파일 첨부">${icon("paperclip")}</button>
                <button class="composer-send" data-action="msg-send" data-arg="${ch.id}" aria-label="보내기">${icon("send")}</button>
              </div>
            </div>
            <input type="file" id="msgFileInput" class="composer-file" multiple tabindex="-1" aria-hidden="true">
            <div class="composer-hint">사진은 붙여넣기나 끌어다 놓기로도 첨부돼요 · 사진은 자동으로 줄여서 보내요</div>
          </div>
        </section>
      </div>
    `;
  };

  /* ============================================================
     새 대화 — 1:1 메시지 · 프로젝트 그룹방
     ============================================================ */
  S.views.newChatModal = function (mode) {
    const me = store.me();
    if (!me) return;
    /* 선생님 메시지 화면(학생·학생회 임원)은 선생님과의 1:1 만 연다 — 그룹방 칸도,
       학생회 임원 목록도 두지 않는다. */
    const dmOnly = dmOnlyMode();
    const st = S.ui.chatNew || (S.ui.chatNew = { mode: "dm", name: "", picks: [] });
    if (mode) st.mode = mode;
    if (dmOnly) st.mode = "dm";
    const dmMode = st.mode !== "group";
    const picked = new Set(st.picks || []);

    const people = dmOnly
      ? store.approvedUsers().filter((u) => u.id !== me.id && u.role === "teacher")
      : store.chatCandidates();
    const teachers = people.filter((u) => u.role === "teacher");
    const deptGroups = store.state.departments
      .map((dept) => ({ dept, list: people.filter((u) => u.deptId === dept.id) }))
      .filter((g) => g.list.length);
    const noDept = people.filter((u) => u.role !== "teacher" && !u.deptId);
    const nobody = people.length === 0;

    /* 선생님이 ‘학생 메시지 받기’를 꺼 두었으면 이 학생은 새 대화를 열 수 없다.
       (이미 나눈 대화는 그대로 열린다) */
    const blocked = (u) => dmOnly && !store.acceptsStudentDm(u) && !store.dmWith(u.id);

    const personRow = (u) => (dmMode && blocked(u))
      ? h`<div class="dp-row is-busy">
          ${UI.avatar(u, "avatar-sm")}
          <span class="dp-name">${u.name}<em>지금은 메시지를 받지 않아요</em></span>
        </div>`
      : dmMode
      ? h`<button type="button" class="dp-row is-pick" data-action="chat-pick-dm" data-arg="${u.id}">
          ${UI.avatar(u, "avatar-sm")}
          <span class="dp-name">${u.name}<em>${u.position || store.roleLabel(u)}</em></span>
          ${store.dmWith(u.id) ? h`<span class="badge badge-neutral">대화 있음</span>` : h`<span class="pick-go">${icon("chevronRight")}</span>`}
        </button>`
      : h`<label class="dp-row ${picked.has(u.id) ? "is-on" : ""}">
          <input type="checkbox" name="chatPick" value="${u.id}" ${picked.has(u.id) ? "checked" : ""}>
          ${UI.avatar(u, "avatar-sm")}
          <span class="dp-name">${u.name}<em>${u.position || store.roleLabel(u)}</em></span>
        </label>`;

    const groupBlock = (label, list, deptId) => (list.length
      ? h`<div class="dp-group">
          <div class="dp-label" ${deptId ? h`data-dept="${deptId}"` : ""}><span class="dot"></span>${label}</div>
          ${list.map(personRow)}
        </div>`
      : "");

    UI.modal({
      title: dmOnly ? "선생님께 메시지" : "새 대화",
      desc: dmOnly
        ? "선생님을 고르면 1:1 대화가 열립니다."
        : dmMode
          ? "학생회 임원·선생님 중 한 명을 고르면 1:1 대화가 열립니다. 이미 나눈 대화가 있으면 그 방으로 이어집니다."
          : "방 이름을 정하고 함께할 사람을 고르면 프로젝트 그룹방이 만들어집니다.",
      size: "modal-lg",
      className: "chat-new-modal",
      body: h`
        ${dmOnly ? "" : h`
        <div class="seg chat-new-seg" role="tablist">
          <button type="button" class="${dmMode ? "is-active" : ""}" data-action="chat-new-mode" data-arg="dm">1:1 메시지</button>
          <button type="button" class="${dmMode ? "" : "is-active"}" data-action="chat-new-mode" data-arg="group">프로젝트 그룹방</button>
        </div>`}

        ${nobody ? h`
          <div class="callout mt-16">${icon("userPlus")}<div>
            <b>${dmOnly ? "아직 승인된 선생님이 없습니다." : "승인된 다른 학생회 임원이 아직 없습니다."}</b>
            <div class="faint" style="margin-top:4px">${dmOnly
              ? "선생님이 가입해 승인되면 여기에서 1:1 대화를 열 수 있어요."
              : "선생님이나 임원이 가입해 승인되면 여기에서 1:1 대화와 그룹방을 만들 수 있어요. 그전에는 부서 채널과 전체 톡을 쓰면 돼요."}</div>
          </div></div>
          ${dmMode || dmOnly ? "" : h`
          <div class="field mt-12">
            <label class="label" for="chatGroupName">방 이름</label>
            <input class="input" id="chatGroupName" maxlength="30" autocomplete="off" placeholder="예: 체육제 준비" value="${st.name || ""}">
          </div>`}` : h`
        ${dmMode ? h`
          <div class="duty-pick mt-12">
            ${deptGroups.map((g) => groupBlock(g.dept.name, g.list, g.dept.id))}
            ${groupBlock("회장단", noDept)}
            ${groupBlock("선생님", teachers)}
          </div>` : h`
          <div class="field mt-12">
            <label class="label" for="chatGroupName">방 이름</label>
            <input class="input" id="chatGroupName" maxlength="30" autocomplete="off" placeholder="예: 체육제 준비" value="${st.name || ""}">
          </div>
          <div class="chat-pick-head mt-12">
            <span class="label" style="margin:0">함께할 사람</span>
            <span class="grow"></span>
            <span class="badge badge-info" id="chatPickCount">${picked.size}명 선택</span>
          </div>
          <div class="duty-pick chat-pick mt-4">
            ${deptGroups.map((g) => groupBlock(g.dept.name, g.list, g.dept.id))}
            ${groupBlock("회장단", noDept)}
            ${groupBlock("선생님", teachers)}
          </div>`}`}`,
      footer: dmMode || nobody
        ? `<button class="btn btn-secondary" data-modal-close="1">닫기</button>`
        : h`<button class="btn btn-secondary" data-modal-close="1">취소</button>
            <button class="btn" data-action="chat-create-group">${icon("plus")} 방 만들기</button>`,
    });
  };

  S.views.chatInfoModal = function (channelId) {
    const ch = store.channel(channelId);
    if (!ch) return;
    const dept = store.dept(ch.deptId);
    const members = store.channelMembers(ch);
    const title = store.channelTitle(ch);
    UI.modal({
      title,
      desc: ch.type === "all" || ch.type === "dept" ? ch.desc : ch.type === "group" ? "프로젝트 그룹방" : "1:1 메시지",
      body: h`
        ${dept ? h`<div class="row gap-8">${UI.deptChip(dept)}<span class="faint" style="font-size:11.5px">${dept.desc}</span></div>` : ""}
        <div class="kicker mt-16">참여 인원 ${members.length}명</div>
        <div class="stack-16 mt-8">
          ${members.slice(0, 8).map((u) => h`
            <div class="row gap-10">${UI.avatar(u, "avatar-sm")}<div class="grow"><div style="font-size:12.5px;font-weight:600">${u.name}</div><div class="faint" style="font-size:10.5px">${u.position || store.roleLabel(u)}</div></div>${u.id === store.me()?.id ? h`<span class="badge badge-info">나</span>` : ""}</div>`)}
        </div>
        <div class="callout mt-16">${icon("lock")}<div>${ch.type === "dm" || ch.type === "group" ? "이 대화는 참여한 사람에게만 보입니다." : "채널 기록은 자동으로 아카이브에 보관되어 연도별로 검색할 수 있어요."}</div></div>
        <div class="row gap-10 mt-16">
          <span class="grow"><b style="font-size:12.5px">이 대화 알림</b><div class="faint" style="font-size:11px">끄면 새 메시지 배너가 뜨지 않아요</div></span>
          <button type="button" class="switch ${store.isChannelMuted(ch.id) ? "" : "on"}" role="switch" aria-checked="${store.isChannelMuted(ch.id) ? "false" : "true"}" data-action="chat-mute" data-arg="${ch.id}" aria-label="이 대화 알림"></button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm mt-12" data-action="enable-browser-notify">${icon("bell")} 브라우저 알림 켜기</button>`,
      footer: `<button class="btn btn-secondary" data-modal-close="1">닫기</button>`,
    });
  };
})();

/* ============================================================
   메시지 목록 — 1:1 · 그룹방 행 스와이프 삭제
   왼쪽으로 끌면 오른쪽에 빨간 “삭제”가 드러난다. 터치와 마우스(포인터)
   드래그를 같은 포인터 이벤트로 다루고, 세로로 움직이면 목록 스크롤에
   자리를 양보한다. 다른 행을 미는 순간이나 목록을 누르면 열린 행은 닫힌다.
   ============================================================ */
(function () {
  const S = window.SGMS;
  const U = S.util;
  const OPEN = 76;   /* 드러난 삭제 버튼 너비(px) — CSS 와 같게 둔다 */
  const SLOP = 8;    /* 이만큼 움직여야 스와이프로 본다 */
  const SNAP = 38;   /* 이만큼 넘기면 열린 채로 붙는다 */

  let drag = null;      /* 지금 끄는 중인 행 */
  let openWrap = null;  /* 열린 채로 남아 있는 행 */
  let suppressUntil = 0; /* 스와이프 직후의 클릭(이동) 막기 */

  function rowOf(wrap) {
    return wrap ? wrap.querySelector(".chan-item") : null;
  }

  function setReveal(wrap, px) {
    const row = rowOf(wrap);
    if (!row) return;
    const p = Math.max(0, Math.round(px));
    /* 행을 왼쪽으로 밀지 않고 오른쪽 끝을 줄여, 이름·아바타가 잘리지 않게 한다. */
    row.style.width = p ? `calc(100% - ${p}px)` : "";
  }

  function closeRow(wrap) {
    const w = wrap || openWrap;
    if (!w) return;
    w.classList.remove("is-open");
    setReveal(w, 0);
    if (openWrap === w) openWrap = null;
  }

  function openRow(wrap) {
    if (openWrap && openWrap !== wrap) closeRow(openWrap);
    wrap.classList.add("is-open");
    setReveal(wrap, OPEN);
    openWrap = wrap;
  }

  function wrapOf(target) {
    const w = target.closest ? target.closest(".chan-swipe") : null;
    return w && w.isConnected ? w : null;
  }

  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const wrap = wrapOf(e.target);
    if (!wrap) {
      /* 목록 밖을 눌러도 열린 스와이프는 닫는다 */
      if (openWrap) closeRow(openWrap);
      return;
    }
    drag = {
      wrap,
      pid: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      base: wrap.classList.contains("is-open") ? OPEN : 0,
      axis: null,
    };
  });

  document.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (!drag.axis) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      /* 가로로 더 움직였을 때만 스와이프 — 아니면 목록 스크롤에 맡긴다 */
      drag.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? "x" : "y";
      if (drag.axis === "y") {
        drag = null;
        return;
      }
      drag.wrap.classList.add("is-dragging");
      if (openWrap && openWrap !== drag.wrap) closeRow(openWrap);
    }
    let reveal = drag.base - dx;
    if (reveal < 0) reveal = 0;                                   /* 오른쪽으로는 늘어나지 않는다 */
    else if (reveal > OPEN) reveal = OPEN + Math.min((reveal - OPEN) * 0.18, 26);
    if (e.cancelable) e.preventDefault();
    setReveal(drag.wrap, reveal);
  });

  function finish(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.wrap.classList.remove("is-dragging");
    if (d.axis !== "x") return;   /* 제자리 탭 — 클릭 처리는 아래 capture 에서 */
    suppressUntil = Date.now() + 400;
    const reveal = d.base - (e.clientX - d.sx);
    if (reveal > SNAP) openRow(d.wrap);
    else closeRow(d.wrap);
  }
  document.addEventListener("pointerup", finish);
  document.addEventListener("pointercancel", () => {
    if (!drag) return;
    const w = drag.wrap;
    drag = null;
    w.classList.remove("is-dragging");
    setReveal(w, w.classList.contains("is-open") ? OPEN : 0);
  });

  /* 스와이프 다음에 따라오는 클릭은 이동으로 보지 않고, 열린 행을 누르면 닫기만 한다.
     삭제 버튼은 그대로 data-action="chat-delete" 로 넘긴다. */
  document.addEventListener("click", (e) => {
    const onAction = e.target.closest && e.target.closest(".chan-swipe-actions");
    if (onAction) return;   /* 드러난 삭제 버튼은 늘 그대로 동작한다 */
    if (Date.now() < suppressUntil) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const wrap = wrapOf(e.target);
    if (openWrap && (!wrap || wrap === openWrap)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeRow(openWrap);
      return;
    }
    if (wrap && openWrap) closeRow(openWrap);
  }, true);

  /* 키보드로 삭제 버튼에 닿으면 그 행을 펼쳐 준다 */
  document.addEventListener("focusin", (e) => {
    const btn = e.target.closest && e.target.closest(".chan-swipe-del");
    const wrap = btn ? wrapOf(btn) : null;
    if (wrap) openRow(wrap);
  });
})();
