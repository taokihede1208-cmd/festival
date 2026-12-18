window.addEventListener("error", (e) => {
  const box = document.getElementById("configWarn");
  if (!box || !e.message) return;
  box.textContent = "網站載入出錯：" + e.message + "。請按 Ctrl + F5 重新整理；如果還是不行，請截圖給負責人。";
  box.classList.remove("hidden");
});
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rich = (v) => esc(v).replace(/https?:\/\/[^\s<，。、；！？）」』]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  const toast = (m) => { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2200 + m.length * 60); };

  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayGap = (d) => Math.round((midnight(d) - midnight(new Date())) / 864e5);
  const dateText = (d) => d.toLocaleDateString("zh-TW", { month: "numeric", day: "numeric", weekday: "short" });
  const dayName = (d) => ({ 0: "今天", "-1": "昨天" }[dayGap(d)] || dateText(d));
  const clock = (t) => new Date(t).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const when = (t) => `${dayName(new Date(t))} ${clock(t)}`;

  document.title = window.SITE_TITLE || document.title;
  $("#siteTitle").textContent = window.SITE_TITLE || "園遊會工作站";

  if (!window.SUPABASE_URL || window.SUPABASE_URL.includes("你的專案") || !window.supabase) {
    $("#configWarn").classList.remove("hidden");
    return;
  }
  const SB_URL = window.SUPABASE_URL.trim().replace(/\/(rest|auth)\/v1\/?.*$/, "").replace(/\/+$/, "");
  const sb = window.supabase.createClient(SB_URL, window.SUPABASE_ANON_KEY);

  const state = { user: null, me: null, people: {}, groups: [], joined: {}, groupsReady: false, view: "home", tick: 0, chatChannel: null, chatGroup: null };
  try { state.view = sessionStorage.getItem("view") || "home"; } catch { state.view = "home"; }

  const label = (p) => (p.is_teacher ? (/老師$/.test(p.name) ? p.name : `${p.name} 老師`) : p.seat ? `${p.seat} 號 ${p.name}` : p.name);
  const nameOf = (id) => (state.people[id] ? label(state.people[id]) : "（已離開）");
  const seatTag = (p) => (p?.is_teacher ? '<span class="seat teacher">師</span>' : p?.seat ? `<span class="seat">${p.seat}</span>` : "");
  const personTag = (id) => `<span class="person">${seatTag(state.people[id])}${esc(state.people[id]?.name || "（已離開）")}</span>`;
  const groupOf = (id) => state.groups.find((g) => g.id === id);
  const inGroup = (gid, uid = state.user.id) => !!state.joined[gid]?.includes(uid);
  const groupsOf = (uid) => state.groups.filter((g) => inGroup(g.id, uid));
  const isAdmin = () => !!state.me?.is_admin;

  const explain = (e) => {
    if (e?.code === "42501" || /row-level security/.test(e?.message || "")) return "你沒有權限執行這個動作";
    if (/Failed to fetch|NetworkError|Load failed/i.test(e?.message || "")) return "連線失敗，請檢查網路後再試";
    return e?.message || String(e);
  };
  const fail = (error) => { if (error) { console.error(error); toast("發生錯誤：" + explain(error)); return true; } return false; };
  const must = ({ data, error }) => { if (error) throw error; return data; };

  // ---------------- 登入（只用 Google 帳號） ----------------

  $("#logoutBtn")?.addEventListener("click", () => sb.auth.signOut());

  // Google 登入：跳到 Google 選帳號，完成後回到這個網頁
  $("#googleBtn")?.addEventListener("click", async () => {
    $("#googleMsg").textContent = "前往 Google…";
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } },
    });
    if (error) $("#googleMsg").textContent = "無法使用 Google 登入：" + error.message;
  });
  // 從 Google 回來時如果有錯誤，顯示出來
  (() => {
    const q = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
    const err = q.get("error_description");
    if (err) { $("#googleMsg").textContent = "登入失敗：" + decodeURIComponent(err.replace(/\+/g, " ")); history.replaceState(null, "", location.pathname); }
  })();

  // 第一次用 Google 登入：輸入邀請碼加入班級
  $("#joinLogout")?.addEventListener("click", () => sb.auth.signOut());
  $("#joinForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    $("#joinBtn").disabled = true; $("#joinMsg").textContent = "確認中…";
    const { error } = await sb.rpc("join_with_invite", { code: f.get("code").trim(), display_name: f.get("name").trim() });
    $("#joinBtn").disabled = false;
    if (error) return ($("#joinMsg").textContent = /邀請碼/.test(error.message) ? "邀請碼錯誤，請向負責人確認" : "加入失敗：" + error.message);
    $("#joinMsg").textContent = "";
    enterApp();
  });

  sb.auth.onAuthStateChange((_ev, session) => {
    const u = session?.user || null;
    if (state.started && u?.id === state.user?.id) return;
    state.started = true;
    state.user = u;
    setTimeout(() => (u ? enterApp() : showAuth()), 0);
  });

  function showAuth() {
    $("#appView").classList.add("hidden");
    $("#joinView").classList.add("hidden");
    $("#userBox").classList.add("hidden");
    $("#authView").classList.remove("hidden");
    if (state.chatChannel) { sb.removeChannel(state.chatChannel); state.chatChannel = null; }
  }

  async function loadPeople() {
    const { data, error } = await sb.from("profiles").select("*").order("created_at");
    if (fail(error)) return;
    const rank = (p) => (p.is_teacher ? 100 : p.seat || 200);
    data.sort((a, b) => rank(a) - rank(b));
    state.people = Object.fromEntries(data.map((p) => [p.id, p]));
    state.me = state.people[state.user.id];
  }

  async function loadGroups() {
    const [g, m] = await Promise.all([
      sb.from("groups").select("*").order("created_at"),
      sb.from("group_members").select("group_id,user_id").order("joined_at"),
    ]);
    const error = g.error || m.error;
    if (error) {
      if (!["42P01", "PGRST205"].includes(error.code)) throw error;
      Object.assign(state, { groupsReady: false, groups: [], joined: {} });
      return;
    }
    state.groupsReady = true;
    state.groups = g.data;
    state.joined = {};
    m.data.forEach((x) => (state.joined[x.group_id] ||= []).push(x.user_id));
  }

  async function enterApp() {
    await loadPeople();
    $("#authView").classList.add("hidden");
    if (!state.me) {
      const meta = state.user.user_metadata || {};
      $("#joinEmail").textContent = state.user.email || "";
      if (!$("#joinForm").name.value) $("#joinForm").name.value = meta.full_name || meta.name || "";
      $("#appView").classList.add("hidden");
      $("#joinView").classList.remove("hidden");
      return;
    }
    $("#joinView").classList.add("hidden");
    if ("seat" in state.me && !state.me.seat && !state.me.is_teacher) return showPick();
    $("#pickView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#userBox").classList.remove("hidden");
    $("#userName").textContent = label(state.me);
    $("#adminBadge").classList.toggle("hidden", !isAdmin());
    go(views[state.view] ? state.view : "home");
  }

  // ---------------- 選擇座號或老師 ----------------
  let choice = "";
  function showPick() {
    $("#appView").classList.add("hidden");
    $("#userBox").classList.add("hidden");
    $("#pickView").classList.remove("hidden");
    $("#pickMsg").textContent = "";
    $("#pickHello").textContent = `${state.me.name}，選擇你的座號`;
    drawSeats();
    window.scrollTo(0, 0);
  }
  function drawSeats() {
    const taken = Object.fromEntries(Object.values(state.people).filter((p) => p.seat).map((p) => [p.seat, p.name]));
    $("#seatGrid").innerHTML = Array.from({ length: 45 }, (_, i) => i + 1).map((n) => `<button type="button" data-seat="${n}" aria-pressed="false"
      ${taken[n] ? `aria-disabled="true" data-by="${esc(taken[n])}"` : ""} aria-label="${n} 號${taken[n] ? `，${esc(taken[n])}已選` : ""}"><b>${n}</b>${taken[n] ? `<small>${esc(taken[n])}</small>` : ""}</button>`).join("");
    $("#teacherPick").toggleAttribute("aria-disabled", false);
    if (isAdmin()) $("#teacherPick").setAttribute("aria-disabled", "true");
    choose("");
  }
  function choose(v) {
    choice = v;
    $$("#pickView [data-seat]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.seat === v));
    $("#pickText").textContent = !v ? "尚未選擇" : v === "teacher" ? "老師" : `${v} 號`;
    $("#pickOk").disabled = !v;
  }
  $("#pickView").addEventListener("click", (e) => {
    const b = e.target.closest("[data-seat]");
    if (!b) return;
    if (b.getAttribute("aria-disabled") === "true") {
      toast(b.dataset.by ? `${b.dataset.seat} 號已由「${b.dataset.by}」選走，選錯請找管理員重設` : "管理員不能選擇老師，請選自己的座號");
      return;
    }
    $("#pickMsg").textContent = "";
    choose(b.dataset.seat);
  });
  $("#pickOk").addEventListener("click", async () => {
    const v = choice, teacher = v === "teacher";
    if (!v || !(await ask(`確定選擇「${teacher ? "老師" : v + " 號"}」？選定後只有管理員能重設。`))) return;
    $("#pickOk").disabled = true;
    const { data, error } = await sb.from("profiles").update(teacher ? { is_teacher: true } : { seat: +v }).eq("id", state.user.id).select();
    if (!error && data.length) { toast("設定完成"); enterApp(); return; }
    await loadPeople();
    drawSeats();
    $("#pickMsg").textContent = error?.code === "23505" ? `${v} 號剛被選走了，請選其他號碼`
      : error?.code === "23514" ? "管理員不能選擇老師，請選自己的座號" : `設定失敗：${error ? explain(error) : "請重新整理後再試"}`;
  });
  $("#pickLogout").addEventListener("click", () => sb.auth.signOut());
  sb.auth.onAuthStateChange((_ev, session) => {
    if (session) return;
    $("#pickView").classList.add("hidden");
    $$("dialog[open]").forEach((d) => d.close());
  });

  // ---------------- 手機鍵盤彈出時調整版面 ----------------
  (() => {
    const v = window.visualViewport, css = document.documentElement.style;
    if (!v) return;
    let tall = 0, wide = 0;
    const fit = () => {
      if (v.scale > 1.05) return;
      if (window.innerWidth !== wide) { wide = window.innerWidth; tall = 0; }
      tall = Math.max(tall, v.height);
      const open = wide <= 820 && v.height < tall - 140;
      css.setProperty("--vh", `${v.height}px`);
      css.setProperty("--vt", `${v.offsetTop}px`);
      document.body.classList.toggle("kb", open);
      if (open && state.view === "chat" && !$("dialog[open]")) window.scrollTo(0, 0);
    };
    v.addEventListener("resize", fit);
    v.addEventListener("scroll", fit);
    fit();
  })();

  // ---------------- 導覽 ----------------
  const LABEL = { home: "總覽", announce: "公告", ideas: "想法投稿", chat: "聊天", tasks: "工作分配", reports: "工作匯報", files: "檔案存放", decisions: "最終定案", groups: "分組", members: "成員" };
  const main = () => $("#main");

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-view]");
    if (!b) return;
    $("#moreDialog").close();
    if (b.dataset.chat) state.chatGroup = +b.dataset.chat;
    go(b.dataset.view);
  });
  $("#moreBtn").addEventListener("click", () => $("#moreDialog").showModal());

  function moveMark() {
    const b = $("#nav [aria-current]");
    if (b) $("#navMark").style.transform = `translateY(${b.offsetTop + (b.offsetHeight - 22) / 2}px)`;
  }
  window.addEventListener("resize", moveMark);
  document.fonts?.ready.then(moveMark);

  function leaveChat() {
    if (state.chatChannel) { sb.removeChannel(state.chatChannel); state.chatChannel = null; }
  }

  async function go(view) {
    const tick = ++state.tick;
    state.view = view;
    try { sessionStorage.setItem("view", view); } catch (e) { console.warn(e); }
    document.title = `${LABEL[view]}｜${window.SITE_TITLE || "園遊會工作站"}`;
    $$("#nav [data-view], #tabbar [data-view], #moreDialog [data-view]").forEach((b) =>
      (b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    if ($(`#tabbar [data-view="${view}"]`)) $("#moreBtn").removeAttribute("aria-current");
    else $("#moreBtn").setAttribute("aria-current", "true");
    moveMark();
    leaveChat();
    window.scrollTo(0, 0);
    main().className = view === "chat" ? "enter is-chat" : "enter";
    main().innerHTML = '<div class="skeleton" role="status" aria-label="載入中"><i></i><i></i><i></i><i></i></div>';
    await refresh();
    setTimeout(() => { if (tick === state.tick) main().classList.remove("enter"); }, 700);
  }

  async function refresh() {
    const tick = state.tick;
    try {
      await views[state.view](() => tick !== state.tick);
    } catch (error) {
      if (tick !== state.tick) return;
      console.error(error);
      main().innerHTML = `${head(LABEL[state.view])}<div class="empty"><p>資料讀取失敗：${esc(explain(error))}</p><button class="ghost" data-view="${state.view}">重新讀取</button></div>`;
    }
  }

  // ---------------- 共用元件 ----------------
  const head = (title, actions = "") => `<header class="page-head no-print"><h1>${title}</h1><div class="actions">${actions}</div></header>`;
  const empty = (text) => `<p class="empty">${text}</p>`;
  const tabs = (id, items, current) => `<div class="tabs" id="${id}" role="group" aria-label="篩選">${items.map(([v, label, n]) =>
    `<button data-v="${esc(v)}" aria-pressed="${String(v) === String(current)}">${esc(label)}${n === undefined ? "" : `<small>${n}</small>`}</button>`).join("")}</div>`;
  const search = (label) => `<input type="search" class="field" id="search" placeholder="${label}" aria-label="${label}">`;
  const options = (list, current) => list.map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(current ?? "") ? "selected" : ""}>${esc(label)}</option>`).join("");
  const same = (list) => list.map((x) => [x, x]);
  const peopleList = () => Object.values(state.people).map((p) => [p.id, label(p)]);

  function onTabs(id, cb) {
    const box = $("#" + id);
    box?.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$("button", box).forEach((x) => x.setAttribute("aria-pressed", x === b));
      cb(b.dataset.v);
    });
  }
  function onAct(el, map) {
    el?.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-act]");
      if (!b || b.disabled || !map[b.dataset.act]) return;
      b.disabled = true;
      try { await map[b.dataset.act](b.dataset.id); } catch (error) { fail(error); } finally { b.disabled = false; }
    });
  }

  function ask(message, ok = "確定") {
    return new Promise((done) => {
      const d = $("#askDialog");
      $("#askText").textContent = message;
      $("#askOk").textContent = ok;
      d.returnValue = "";
      d.onclose = () => done(d.returnValue === "ok");
      d.showModal();
    });
  }
  async function remove(table, id, message) {
    if (!(await ask(message, "刪除"))) return;
    must(await sb.from(table).delete().eq("id", id));
    toast("已刪除");
    await refresh();
  }

  function openForm({ title, body, submit = "儲存", wide = false, ready, save }) {
    const d = $("#formDialog");
    d.className = "dialog" + (wide ? " wide" : "");
    d.innerHTML = `<form class="sheet-form"><header class="dlg-head"><h2 id="dlgTitle">${title}</h2><button type="button" class="text" data-close>關閉</button></header>
      <div class="dlg-body">${body}</div>
      <footer class="dlg-foot"><p class="form-error" role="alert"></p><button class="primary" data-submit>${submit}</button></footer></form>`;
    const form = $("form", d), button = $("[data-submit]", d), note = $(".form-error", d);
    let dirty = false, busy = false;
    form.addEventListener("input", () => { dirty = true; note.textContent = ""; });
    const close = async () => {
      if (busy) return;
      if (dirty && !(await ask("內容還沒送出，確定關閉？", "關閉"))) return;
      d.close();
    };
    $("[data-close]", d).addEventListener("click", close);
    d.oncancel = (e) => { if (e.target !== d) return; e.preventDefault(); close(); };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = button.disabled = true;
      note.textContent = "";
      let problem;
      try { problem = await save(new FormData(form), form, (text) => (note.textContent = text)); } catch (x) { console.error(x); problem = explain(x); }
      busy = button.disabled = false;
      if (problem) { note.textContent = problem; return; }
      d.close();
      refresh();
    });
    ready?.(form);
    d.showModal();
    $(".dlg-body input, .dlg-body select, .dlg-body textarea", d)?.focus();
  }

  // ---------------- 總覽 ----------------
  const TASK_STATUS = ["未開始", "進行中", "已完成"];
  const dueDate = (t) => new Date(t.due_date + "T00:00");
  const isMine = (t) => t.assignee === state.user.id || !!(t.group_id && inGroup(t.group_id));
  const ownerOf = (t) => [t.assignee && nameOf(t.assignee), t.group_id && groupOf(t.group_id)?.name].filter(Boolean).join("、") || "未指定";
  function dueText(t) {
    if (!t.due_date) return "";
    const date = dateText(dueDate(t)), gap = dayGap(dueDate(t));
    if (t.status === "已完成") return `${date} 截止`;
    if (gap < 0) return `<span class="late">逾期 ${-gap} 天，${date}</span>`;
    if (gap === 0) return '<span class="late">今天截止</span>';
    return gap === 1 ? "明天截止" : `${date} 截止`;
  }
  const taskMeta = (t) => [esc(ownerOf(t)), dueText(t)].filter(Boolean).join("・");

  function countUp(el, n) {
    if (!el || !n || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - start) / 400));
      el.textContent = Math.round(n * (1 - (1 - k) ** 3));
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  async function home(gone) {
    const [, , news, all] = await Promise.all([
      loadPeople(), loadGroups(),
      sb.from("announcements").select("*").order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(4).then(must),
      sb.from("tasks").select("*").order("due_date", { ascending: true, nullsFirst: false }).then(must),
    ]);
    if (gone()) return;
    const [todo, doing, done] = TASK_STATUS.map((s) => all.filter((t) => t.status === s).length);
    const share = (n) => (all.length ? (n / all.length) * 100 : 0);
    const open = all.filter((t) => t.status !== "已完成");
    const mine = open.filter(isMine);
    const soon = open.filter((t) => !isMine(t) && t.due_date && dayGap(dueDate(t)) <= 7);
    const brief = (t) => `<button class="brief" data-view="tasks"><b>${esc(t.title)}</b><span class="meta">${taskMeta(t)}</span></button>`;
    const hour = new Date().getHours();
    main().innerHTML = `<section class="hero">
        <div class="hello"><h1>${hour < 11 ? "早安" : hour < 18 ? "午安" : "晚安"}，${esc(state.me.name)}</h1>
          <p>${mine.length ? `你有 ${mine.length} 項待辦工作` : "目前沒有待辦工作"}</p></div>
        ${all.length ? `<p class="figure"><span id="doneNum">${done}</span><small>/ ${all.length} 項完成</small></p>
        <div class="track"><div class="bar" aria-hidden="true"><i style="width:${share(done)}%"></i><i style="width:${share(doing)}%"></i></div>
        <p class="legend"><span>已完成 ${done}</span><span>進行中 ${doing}</span><span>未開始 ${todo}</span></p></div>` : ""}
      </section>
      <div class="split">
        <section><div class="line"><h2>我的待辦</h2><button class="text" data-view="tasks">全部工作</button></div>
          ${mine.slice(0, 6).map(brief).join("") || empty("目前沒有待辦工作。")}</section>
        <section><div class="line"><h2>最新公告</h2><button class="text" data-view="announce">全部公告</button></div>
          ${news.map((a) => `<button class="brief" data-view="announce"><b>${esc(a.title)}</b><span class="meta">${a.pinned ? "置頂・" : ""}${when(a.created_at)}</span></button>`).join("") || empty("目前沒有公告。")}</section>
        ${soon.length ? `<section><h2>其他即將到期</h2>${soon.slice(0, 5).map(brief).join("")}</section>` : ""}
      </div>`;
    if (main().classList.contains("enter")) countUp($("#doneNum"), done);
  }

  // ---------------- 公告 ----------------
  function announceForm(a) {
    openForm({
      title: a ? "編輯公告" : "發布公告", submit: a ? "儲存" : "發布",
      body: `<label>標題<input name="title" required maxlength="80" value="${esc(a?.title)}"></label>
        <label>內容<textarea name="body" rows="7">${esc(a?.body)}</textarea></label>
        <label class="check"><input type="checkbox" name="pinned" ${a?.pinned ? "checked" : ""}>置頂</label>`,
      save: async (f) => {
        const row = { title: f.get("title").trim(), body: f.get("body"), pinned: !!f.get("pinned") };
        if (!row.title) return "請填寫標題";
        must(await (a ? sb.from("announcements").update(row).eq("id", a.id) : sb.from("announcements").insert(row)));
        toast(a ? "已更新" : "已發布");
      },
    });
  }
  async function announce(gone) {
    const data = must(await sb.from("announcements").select("*").order("pinned", { ascending: false }).order("created_at", { ascending: false }));
    if (gone()) return;
    main().innerHTML = `${head("公告", isAdmin() ? '<button class="primary" id="add">發布公告</button>' : "")}
      <div id="list">${data.map((a) => `<article class="item">
        <div class="line"><div><h2>${esc(a.title)}${a.pinned ? '<span class="mark hot">置頂</span>' : ""}</h2><p class="meta">${esc(nameOf(a.author))}・${when(a.created_at)}</p></div>
        ${isAdmin() ? `<div class="actions"><button class="text" data-act="edit" data-id="${a.id}">編輯</button><button class="text" data-act="del" data-id="${a.id}">刪除</button></div>` : ""}</div>
        ${a.body ? `<div class="pre">${rich(a.body)}</div>` : ""}</article>`).join("") || empty("目前沒有公告。")}</div>`;
    $("#add")?.addEventListener("click", () => announceForm());
    onAct($("#list"), {
      edit: (id) => announceForm(data.find((a) => a.id === +id)),
      del: (id) => remove("announcements", id, "確定刪除這則公告？"),
    });
  }

  // ---------------- 想法投稿（欄位依學校「園遊會活動表」） ----------------
  const CATEGORIES = ["餐飲販售", "益智遊樂", "舊愛新歡", "特色攤位"];
  const POWER = ["不需電源", "需租用 110 伏特電源 2 條（1000 元）"];
  const FIRE = ["否", "是：卡式爐", "是：瓦斯桶"];
  const IDEA_STATUS = ["討論中", "採用", "不採用"];
  const STATUS_TONE = { 採用: "good", 討論中: "warm" };

  const itemRow = () => `<div class="item-row"><input data-k="name" placeholder="品項" aria-label="品項">
    <input data-k="price" type="number" min="0" inputmode="numeric" placeholder="價格" aria-label="價格（元）">
    <input data-k="promo" placeholder="優惠（可空白）" aria-label="優惠活動"><button type="button" class="text" data-rm>移除</button></div>`;
  const radios = (name, list) => list.map((p, i) => `<label class="check"><input type="radio" name="${name}" value="${p}" ${i ? "" : "checked"}>${p}</label>`).join("");

  function ideaForm() {
    openForm({
      title: "投稿想法", submit: "送出投稿", wide: true,
      body: `<details class="rules"><summary>學校規定與評分</summary><ul>
          <li>攤位主題為「復古懷舊風」，鼓勵無塑與垃圾減量。</li>
          <li>攤位名稱嚴禁不雅名稱或諧音。</li>
          <li>評分：創意與主題 30%、服務 20%、整潔 30%、環保 20%。</li>
          <li>禁止賭博、惡作劇、射飛鏢、空氣槍、危險行為、拋潑水、擲水球，以及麵粉、奶油等難清理物品。</li>
          <li>禁止高電量機器、商家代售、炭火與任何塑膠容器（含飲料杯、碗、餐盒、吸管）。</li>
          <li>一條電線只能讓一台高功率電器插電（烤箱、氣炸鍋、微波爐等）。</li></ul></details>
        <div class="grid2"><label>攤位名稱<input name="booth_name" required maxlength="40" placeholder="激勵向上或富有詩意"></label>
        <label>攤位類型<select name="category">${options(same(CATEGORIES))}</select></label></div>
        <fieldset><legend>販售項目</legend><div id="itemRows">${itemRow()}${itemRow()}</div><button type="button" class="text" id="addItem">新增品項</button></fieldset>
        <label>遊戲內容說明（益智遊樂類必填）<textarea name="game_desc" placeholder="玩法、規則、獎品、安全考量"></textarea></label>
        <fieldset><legend>租用電源</legend>${radios("power", POWER)}</fieldset>
        <fieldset><legend>使用明火（禁止炭火）</legend>${radios("fire", FIRE)}</fieldset>
        <label>電器、卡式爐與容器<textarea name="equipment" placeholder="例：鬆餅機 1 台；容器使用紙盒"></textarea></label>
        <label>復古懷舊主題方案<textarea name="retro_plan" required placeholder="佈置、服裝與販售內容如何呈現主題"></textarea></label>
        <label>環保做法<textarea name="eco_plan" placeholder="例：自備餐具折 5 元"></textarea></label>
        <label>預估成本與補充<textarea name="notes"></textarea></label>`,
      ready: (form) => {
        const rows = $("#itemRows", form);
        $("#addItem", form).addEventListener("click", () => { rows.insertAdjacentHTML("beforeend", itemRow()); $("input", rows.lastElementChild).focus(); });
        rows.addEventListener("click", (e) => { if (e.target.matches("[data-rm]")) e.target.closest(".item-row").remove(); });
      },
      save: async (f, form) => {
        const items = $$(".item-row", form).map((r) => Object.fromEntries($$("input", r).map((i) => [i.dataset.k, i.value.trim()]))).filter((x) => x.name);
        const category = f.get("category");
        if (category !== "益智遊樂" && !items.length) return "請至少填一個販售品項";
        if (category === "益智遊樂" && !f.get("game_desc").trim()) return "益智遊樂類請填寫遊戲內容說明";
        const data = { items };
        ["game_desc", "power", "fire", "equipment", "retro_plan", "eco_plan", "notes"].forEach((k) => (data[k] = f.get(k)));
        must(await sb.from("ideas").insert({ booth_name: f.get("booth_name").trim(), category, data }));
        toast("投稿成功");
      },
    });
  }

  async function ideas(gone) {
    const [data, votes] = await Promise.all([
      sb.from("ideas").select("*").order("created_at", { ascending: false }).then(must),
      sb.from("idea_votes").select("*").then(must),
    ]);
    if (gone()) return;
    const count = {}, mine = new Set(), opened = new Set();
    votes.forEach((v) => { count[v.idea_id] = (count[v.idea_id] || 0) + 1; if (v.user_id === state.user.id) mine.add(v.idea_id); });
    let status = state.ideaStatus || "", sort = state.ideaSort || "new", word = "";
    const tally = (s) => data.filter((i) => i.status === s).length;

    main().innerHTML = `${head("想法投稿", `<select id="sort" aria-label="排序" style="width:auto">${options([["new", "最新投稿"], ["vote", "最多支持"]], sort)}</select><button class="primary" id="add">我要投稿</button>`)}
      <div class="toolbar">${tabs("statusTabs", [["", "全部", data.length], ...IDEA_STATUS.map((s) => [s, s, tally(s)])], status)}${search("搜尋攤位或投稿人")}</div><div id="list"></div>`;

    const list = () => {
      const rows = data.filter((i) => (!status || i.status === status) && `${i.booth_name} ${i.category} ${nameOf(i.author)}`.toLowerCase().includes(word));
      if (sort === "vote") rows.sort((a, b) => (count[b.id] || 0) - (count[a.id] || 0));
      $("#list").innerHTML = rows.map((i) => `<article class="item">
        <div class="line"><div><h2>${esc(i.booth_name)}<span class="mark ${STATUS_TONE[i.status] || ""}">${esc(i.status)}</span></h2>
          <p class="meta">${esc(i.category)}・${esc(nameOf(i.author))}・${when(i.created_at)}</p></div>
          <button class="vote" data-act="vote" data-id="${i.id}" aria-pressed="${mine.has(i.id)}">${mine.has(i.id) ? "已支持" : "支持"} ${count[i.id] || 0}</button></div>
        <details data-idea="${i.id}" ${opened.has(i.id) ? "open" : ""}><summary>完整內容</summary>${ideaDetail(i.data || {})}</details>
        ${isAdmin() || i.author === state.user.id ? `<div class="actions">
          ${isAdmin() ? `<select data-status="${i.id}" aria-label="投稿狀態">${options(same(IDEA_STATUS), i.status)}</select><button class="text" data-act="final" data-id="${i.id}">設為最終定案</button>` : ""}
          <button class="text" data-act="del" data-id="${i.id}">刪除</button></div>` : ""}</article>`).join("")
        || empty(data.length ? "沒有符合的投稿。" : "還沒有投稿，按「我要投稿」送出第一個想法。");
    };
    list();

    $("#add").addEventListener("click", ideaForm);
    $("#sort").addEventListener("change", (e) => { sort = state.ideaSort = e.target.value; list(); });
    $("#search").addEventListener("input", (e) => { word = e.target.value.trim().toLowerCase(); list(); });
    onTabs("statusTabs", (v) => { status = state.ideaStatus = v; list(); });
    $("#list").addEventListener("toggle", (e) => {
      const id = +e.target.dataset.idea;
      if (id) opened[e.target.open ? "add" : "delete"](id);
    }, true);
    $("#list").addEventListener("change", async (e) => {
      if (!e.target.dataset.status) return;
      const { error } = await sb.from("ideas").update({ status: e.target.value }).eq("id", e.target.dataset.status);
      if (!fail(error)) toast("已更新狀態");
      refresh();
    });
    onAct($("#list"), {
      vote: async (v) => {
        const id = +v, on = mine.has(id);
        must(await (on ? sb.from("idea_votes").delete().eq("idea_id", id).eq("user_id", state.user.id) : sb.from("idea_votes").insert({ idea_id: id })));
        mine[on ? "delete" : "add"](id);
        count[id] = (count[id] || 0) + (on ? -1 : 1);
        if (gone()) return;
        list();
        $(`[data-act="vote"][data-id="${id}"]`)?.focus();
      },
      final: async (id) => {
        const idea = data.find((x) => x.id === +id);
        if (!(await ask(`把「${idea.booth_name}」設為最終定案？`))) return;
        must(await sb.from("ideas").update({ status: "採用" }).eq("id", idea.id));
        must(await sb.from("decisions").insert({ title: `攤位定案：${idea.booth_name}`, body: "", idea_id: idea.id }));
        toast("已加入最終定案");
        go("decisions");
      },
      del: (id) => remove("ideas", id, "確定刪除這個投稿？"),
    });
  }

  function itemsTable(items = []) {
    if (!items.length) return '<span class="muted">（無）</span>';
    return `<table class="items-table"><tr><th>品項</th><th>價格</th><th>優惠活動</th></tr>${items.map((it) => `<tr><td>${esc(it.name)}</td><td>${esc(it.price)}${it.price ? " 元" : ""}</td><td>${esc(it.promo)}</td></tr>`).join("")}</table>`;
  }
  function ideaDetail(d) {
    const line = (k, v) => (v ? `<dt>${k}</dt><dd class="pre">${esc(v)}</dd>` : "");
    return `<dl class="facts">${d.items?.length ? `<dt>販售項目</dt><dd>${itemsTable(d.items)}</dd>` : ""}
      ${line("遊戲內容", d.game_desc)}${line("租用電源", d.power)}${line("使用明火", d.fire)}${line("電器與容器", d.equipment)}
      ${line("主題方案", d.retro_plan)}${line("環保做法", d.eco_plan)}${line("其他補充", d.notes)}</dl>`;
  }

  // ---------------- 聊天 ----------------
  async function chat(gone) {
    leaveChat();
    await Promise.all([loadPeople(), loadGroups()]);
    if (gone()) return;
    const rooms = isAdmin() ? state.groups : groupsOf(state.user.id);
    if (!rooms.some((g) => g.id === state.chatGroup)) state.chatGroup = null;
    main().innerHTML = `${head("聊天")}
      <div class="toolbar">${tabs("rooms", [["", "全班"], ...rooms.map((g) => [g.id, g.name])], state.chatGroup ?? "")}</div>
      <div class="chat-wrap"><div class="chat-list" id="chatList" tabindex="0" role="log" aria-label="聊天訊息"></div><button class="primary jump" id="jump" hidden>有新訊息</button></div>
      <form class="chat-form" id="chatForm"><input name="body" aria-label="訊息" placeholder="輸入訊息" autocomplete="off" maxlength="1000"><button class="primary">送出</button></form>`;
    const box = $("#chatList"), jump = $("#jump");
    let msgs = [], turn = 0, atEnd = true;
    const nearEnd = () => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const toEnd = () => { box.scrollTop = box.scrollHeight; atEnd = true; jump.hidden = true; };

    const draw = () => {
      let last = null;
      box.innerHTML = msgs.map((m) => {
        const me = m.author === state.user.id, d = new Date(m.created_at);
        const newDay = !last || +midnight(new Date(last.created_at)) !== +midnight(d);
        const first = newDay || last.author !== m.author || d - new Date(last.created_at) > 3e5;
        last = m;
        return `${newDay ? `<div class="day">${dayName(d)}</div>` : ""}<div class="msg-row ${me ? "me" : ""} ${first ? "first" : ""}">
          ${first ? `<div class="meta">${me ? "" : personTag(m.author)}<span>${clock(d)}</span></div>` : ""}
          <div class="msg-line"><div class="pre">${rich(m.body)}</div>${me || isAdmin() ? `<button class="text" data-act="del" data-id="${m.id}">刪除</button>` : ""}</div></div>`;
      }).join("") || empty("還沒有訊息。");
    };
    const drop = (id) => {
      if (!msgs.some((m) => m.id === id)) return;
      msgs = msgs.filter((m) => m.id !== id);
      const top = box.scrollTop;
      draw();
      box.scrollTop = top;
    };
    const add = (m, follow) => {
      if (msgs.some((x) => x.id === m.id)) return;
      const stick = follow || nearEnd();
      msgs.push(m);
      draw();
      if (stick) toEnd(); else jump.hidden = false;
    };
    const load = async () => {
      const mine = ++turn, room = state.chatGroup;
      msgs = [];
      let q = sb.from("messages").select("*").order("created_at", { ascending: false }).limit(200);
      if (state.groupsReady) q = room ? q.eq("group_id", room) : q.is("group_id", null);
      const data = must(await q);
      if (gone() || mine !== turn) return;
      const seen = new Set(data.map((m) => m.id));
      msgs = [...data.reverse(), ...msgs.filter((m) => !seen.has(m.id))];
      draw();
      toEnd();
    };

    state.chatChannel = sb.channel(`chat-${Date.now()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async ({ new: m }) => {
        if (!state.people[m.author]) await loadPeople();
        if (gone()) return;
        if ((m.group_id ?? null) === state.chatGroup) { add(m, m.author === state.user.id); return; }
        const tab = $(`#rooms [data-v="${m.group_id ?? ""}"]`);
        if (tab && !$(".unread", tab)) tab.insertAdjacentHTML("beforeend", '<span class="unread" role="img" aria-label="有新訊息"></span>');
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, ({ old }) => { if (!gone()) drop(old.id); })
      .subscribe();

    onTabs("rooms", (v) => {
      state.chatGroup = v ? +v : null;
      $(`#rooms [data-v="${v}"] .unread`)?.remove();
      jump.hidden = true;
      load().catch(fail);
    });
    jump.addEventListener("click", toEnd);
    box.addEventListener("scroll", () => { atEnd = nearEnd(); if (atEnd) jump.hidden = true; }, { passive: true });
    new ResizeObserver(() => { if (atEnd) toEnd(); }).observe(box);
    onAct(box, {
      del: async (id) => {
        if (!(await ask("確定刪除這則訊息？", "刪除"))) return;
        must(await sb.from("messages").delete().eq("id", id));
        drop(+id);
      },
    });
    $("#chatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = e.target.elements.body, body = input.value.trim(), room = state.chatGroup;
      if (!body) return;
      input.value = "";
      const { data, error } = await sb.from("messages").insert(room ? { body, group_id: room } : { body }).select().single();
      if (fail(error)) { if (!input.value) input.value = body; return; }
      if (!gone() && room === state.chatGroup) add(data, true);
    });
    await load();
  }

  // ---------------- 工作分配 ----------------
  function taskForm(t) {
    openForm({
      title: t ? "編輯工作" : "新增工作", submit: t ? "儲存" : "新增",
      body: `<label>工作名稱<input name="title" required maxlength="60" value="${esc(t?.title)}" placeholder="例：採購紙杯"></label>
        <div class="grid2"><label>負責人<select name="assignee"><option value="">未指定</option>${options(peopleList(), t?.assignee)}</select></label>
        ${state.groupsReady ? `<label>負責組別<select name="group_id"><option value="">未指定</option>${options(state.groups.map((g) => [g.id, g.name]), t?.group_id)}</select></label>` : ""}
        <label>截止日期<input type="date" name="due_date" value="${esc(t?.due_date)}"></label></div>
        <label>說明<textarea name="description">${esc(t?.description)}</textarea></label>`,
      save: async (f) => {
        const row = { title: f.get("title").trim(), description: f.get("description"), assignee: f.get("assignee") || null, due_date: f.get("due_date") || null };
        if (!row.title) return "請填寫工作名稱";
        if (state.groupsReady) row.group_id = f.get("group_id") ? +f.get("group_id") : null;
        must(await (t ? sb.from("tasks").update(row).eq("id", t.id) : sb.from("tasks").insert(row)));
        toast(t ? "已更新" : "已新增工作");
      },
    });
  }

  async function tasks(gone) {
    const [, , data] = await Promise.all([
      loadPeople(), loadGroups(),
      sb.from("tasks").select("*").order("due_date", { ascending: true, nullsFirst: false }).then(must),
    ]);
    if (gone()) return;
    const teams = state.groups.filter((g) => data.some((t) => t.group_id === g.id));
    let scope = state.taskScope || "all";
    if (!["all", "mine"].includes(scope) && !teams.some((g) => String(g.id) === scope)) scope = "all";
    main().innerHTML = `${head("工作分配", isAdmin() ? '<button class="primary" id="add">新增工作</button>' : "")}
      <div class="toolbar">${tabs("scope", [["all", "全部", data.length], ["mine", "我的工作", data.filter(isMine).length], ...teams.map((g) => [g.id, g.name, data.filter((t) => t.group_id === g.id).length])], scope)}</div>
      <div id="board"></div>`;
    const list = () => {
      const rows = data.filter((t) => scope === "all" || (scope === "mine" ? isMine(t) : String(t.group_id) === scope));
      const cols = TASK_STATUS.map((s) => rows.filter((t) => t.status === s));
      const show = state.taskShow ?? [1, 0, 2].find((i) => cols[i].length) ?? 0;
      $("#board").innerHTML = rows.length ? `<div class="steps" role="group" aria-label="工作狀態">${TASK_STATUS.map((s, i) => `<button data-show="${i}" aria-pressed="${i === show}">${s}<small>${cols[i].length}</small></button>`).join("")}</div>
        <div class="board" data-show="${show}">${TASK_STATUS.map((s, i) => `<section><h2><span>${s}</span><span>${cols[i].length}</span></h2>${cols[i].map(taskCard).join("") || empty("沒有工作")}</section>`).join("")}</div>`
        : empty(scope === "mine" ? "目前沒有指派給你的工作。" : "還沒有建立工作。");
    };
    list();
    $("#add")?.addEventListener("click", () => taskForm());
    onTabs("scope", (v) => { scope = state.taskScope = v; list(); });
    $("#board").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-show]");
      if (!b) return;
      state.taskShow = +b.dataset.show;
      $(".board").dataset.show = b.dataset.show;
      $$("#board button[data-show]").forEach((x) => x.setAttribute("aria-pressed", x === b));
    });
    $("#board").addEventListener("change", async (e) => {
      const id = e.target.dataset.tstatus;
      if (!id) return;
      const { error } = await sb.from("tasks").update({ status: e.target.value }).eq("id", id);
      if (!fail(error)) toast("已更新進度");
      if (gone()) return;
      await refresh();
      $(`[data-tstatus="${id}"]`)?.focus();
    });
    onAct($("#board"), {
      edit: (id) => taskForm(data.find((t) => t.id === +id)),
      del: (id) => remove("tasks", id, "確定刪除這項工作？"),
    });
  }
  function taskCard(t) {
    return `<article class="item"><h3>${esc(t.title)}</h3><p class="meta">${taskMeta(t)}</p>
      ${t.description ? `<div class="pre">${rich(t.description)}</div>` : ""}
      ${isAdmin() || isMine(t) ? `<div class="actions"><select data-tstatus="${t.id}" aria-label="「${esc(t.title)}」的進度">${options(same(TASK_STATUS), t.status)}</select>
        ${isAdmin() ? `<button class="text" data-act="edit" data-id="${t.id}">編輯</button><button class="text" data-act="del" data-id="${t.id}">刪除</button>` : ""}</div>` : ""}</article>`;
  }

  // ---------------- 工作匯報 ----------------
  function reportForm(all) {
    const pick = (label, list) => (list.length ? `<optgroup label="${label}">${options(list.map((t) => [t.id, t.title]))}</optgroup>` : "");
    openForm({
      title: "新增匯報", submit: "送出匯報",
      body: `<label>相關工作<select name="task_id"><option value="">一般匯報</option>${pick("我的工作", all.filter(isMine))}${pick("其他工作", all.filter((t) => !isMine(t)))}</select></label>
        <label>完成度 <span id="pv">50</span>%<input type="range" name="progress" min="0" max="100" step="10" value="50"></label>
        <label>完成了什麼<textarea name="content" required></textarea></label>
        <label>需要協助的地方（可空白）<textarea name="problems"></textarea></label>`,
      ready: (form) => form.elements.progress.addEventListener("input", (e) => ($("#pv", form).textContent = e.target.value)),
      save: async (f) => {
        if (!f.get("content").trim()) return "請填寫完成了什麼";
        must(await sb.from("reports").insert({ task_id: f.get("task_id") ? +f.get("task_id") : null, progress: +f.get("progress"), content: f.get("content").trim(), problems: f.get("problems").trim() }));
        toast("匯報已送出");
      },
    });
  }
  async function reports(gone) {
    const [, , data, all] = await Promise.all([
      loadPeople(), loadGroups(),
      sb.from("reports").select("*").order("created_at", { ascending: false }).limit(300).then(must),
      sb.from("tasks").select("*").then(must),
    ]);
    if (gone()) return;
    let who = state.reportWho || "", kind = state.reportKind || "";
    main().innerHTML = `${head("工作匯報", '<button class="primary" id="add">新增匯報</button>')}
      <div class="toolbar">${tabs("kind", [["", "全部", data.length], ["help", "需要協助", data.filter((r) => r.problems).length]], kind)}
        <select class="field" id="who" aria-label="匯報人"><option value="">所有人</option>${options(peopleList(), who)}</select></div><div id="list"></div>`;
    const list = () => {
      const rows = data.filter((r) => (!who || r.author === who) && (!kind || r.problems));
      $("#list").innerHTML = rows.map((r) => `<article class="item"><div class="line">
          <div><h2>${esc(all.find((t) => t.id === r.task_id)?.title || "一般匯報")}</h2><p class="meta">${esc(nameOf(r.author))}・${when(r.created_at)}</p></div>
          <div class="actions">${isAdmin() || r.author === state.user.id ? `<button class="text" data-act="del" data-id="${r.id}">刪除</button>` : ""}<span class="percent">${r.progress}%</span></div></div>
        <div class="bar" aria-hidden="true"><i style="width:${r.progress}%"></i></div>
        <div class="pre">${rich(r.content)}</div>${r.problems ? `<p class="problem pre">需要協助：${rich(r.problems)}</p>` : ""}</article>`).join("")
        || empty(data.length ? "沒有符合的匯報。" : "還沒有匯報。");
    };
    list();
    $("#add").addEventListener("click", () => reportForm(all));
    $("#who").addEventListener("change", (e) => { who = state.reportWho = e.target.value; list(); });
    onTabs("kind", (v) => { kind = state.reportKind = v; list(); });
    onAct($("#list"), { del: (id) => remove("reports", id, "確定刪除這則匯報？") });
  }

  // ---------------- 檔案存放 ----------------
  const FOLDERS = ["企劃", "設計海報", "採購收據", "照片", "報名文件", "其他"];
  const USE_DRIVE = !!(window.DRIVE_UPLOAD_URL && window.DRIVE_UPLOAD_URL.startsWith("https://script.google.com/"));
  const MAX_MB = USE_DRIVE ? 30 : 50;
  const toBase64 = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(file); });
  const sizeText = (n) => (!n ? "" : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
  async function driveCall(body) {
    const { data } = await sb.auth.getSession();
    const res = await fetch(window.DRIVE_UPLOAD_URL, { method: "POST", body: JSON.stringify({ ...body, token: data.session?.access_token }) });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || "雲端硬碟回應錯誤");
    return out;
  }
  async function uploadOne(file, folder) {
    let row;
    if (USE_DRIVE) {
      const out = await driveCall({ action: "upload", name: file.name, mimeType: file.type, folder, data: await toBase64(file) });
      row = { name: file.name, path: out.id, url: out.url, size: file.size, folder, storage: "drive" };
    } else {
      const ext = (file.name.match(/\.[A-Za-z0-9]+$/) || [""])[0];
      const path = `${state.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
      must(await sb.storage.from("files").upload(path, file, { contentType: file.type || undefined }));
      row = { name: file.name, path, size: file.size, folder, storage: "supabase" };
    }
    must(await sb.from("files").insert(row));
  }
  function uploadForm(folder) {
    openForm({
      title: "上傳檔案", submit: "上傳",
      body: `<label>選擇檔案（單檔 ${MAX_MB}MB 以內，可多選）<input type="file" name="file" multiple required></label>
        <label>分類<select name="folder">${options(same(FOLDERS), folder)}</select></label>`,
      save: async (f, form, say) => {
        const chosen = [...form.elements.file.files], bad = [];
        const big = chosen.filter((x) => x.size > MAX_MB * 1048576);
        if (big.length) return `超過 ${MAX_MB}MB：${big.map((x) => x.name).join("、")}`;
        for (const [n, file] of chosen.entries()) {
          say(`上傳中 ${n + 1}/${chosen.length}：${file.name}`);
          try { await uploadOne(file, f.get("folder")); } catch (error) { console.error(error); bad.push(`${file.name}（${explain(error)}）`); }
        }
        if (bad.length === chosen.length) return `上傳失敗：${bad.join("、")}`;
        toast(bad.length ? `完成 ${chosen.length - bad.length} 個，失敗：${bad.join("、")}` : `已上傳 ${chosen.length} 個檔案`);
      },
    });
  }

  async function files(gone) {
    const data = must(await sb.from("files").select("*").order("created_at", { ascending: false }));
    if (gone()) return;
    let folder = state.folder || "", word = "";
    const link = window.DRIVE_FOLDER_URL?.startsWith("https://drive.google.com/")
      ? `<a class="ghost" href="${esc(window.DRIVE_FOLDER_URL)}" target="_blank" rel="noopener">開啟雲端硬碟</a>` : "";
    main().innerHTML = `${head("檔案存放", `${link}<button class="primary" id="add">上傳檔案</button>`)}
      <div class="toolbar">${tabs("folders", [["", "全部", data.length], ...FOLDERS.map((f) => [f, f, data.filter((x) => x.folder === f).length])], folder)}${search("搜尋檔名或上傳者")}</div><div id="list"></div>`;
    const list = () => {
      const rows = data.filter((f) => (!folder || f.folder === folder) && `${f.name} ${nameOf(f.uploader)}`.toLowerCase().includes(word));
      $("#list").innerHTML = rows.map((f) => `<article class="item"><div class="line stack"><div><h3>${esc(f.name)}</h3>
          <p class="meta">${[esc(f.folder), esc(nameOf(f.uploader)), when(f.created_at), sizeText(f.size)].filter(Boolean).join("・")}</p></div>
        <div class="actions"><button class="ghost" data-act="open" data-id="${f.id}">${f.storage === "drive" ? "開啟" : "下載"}</button>
          ${isAdmin() || f.uploader === state.user.id ? `<button class="text" data-act="del" data-id="${f.id}">刪除</button>` : ""}</div></div></article>`).join("")
        || empty(data.length ? "沒有符合的檔案。" : "還沒有檔案。");
    };
    list();
    $("#add").addEventListener("click", () => uploadForm(folder));
    $("#search").addEventListener("input", (e) => { word = e.target.value.trim().toLowerCase(); list(); });
    onTabs("folders", (v) => { folder = state.folder = v; list(); });
    onAct($("#list"), {
      open: async (id) => {
        const f = data.find((x) => x.id === +id);
        if (f.storage === "drive") {
          if (f.url?.startsWith("https://drive.google.com/")) window.open(f.url, "_blank", "noopener");
          else toast("這個檔案沒有可開啟的連結");
          return;
        }
        const s = must(await sb.storage.from("files").createSignedUrl(f.path, 120, { download: f.name }));
        window.open(s.signedUrl, "_blank");
      },
      del: async (id) => {
        const f = data.find((x) => x.id === +id);
        if (!(await ask(`確定刪除「${f.name}」？`, "刪除"))) return;
        try {
          if (f.storage === "drive") await driveCall({ action: "delete", id: f.path });
          else must(await sb.storage.from("files").remove([f.path]));
        } catch (error) {
          if (!(await ask(`雲端檔案刪除失敗（${explain(error)}）。仍要從清單移除嗎？`, "移除"))) return;
        }
        must(await sb.from("files").delete().eq("id", f.id));
        toast("已刪除");
        await refresh();
      },
    });
  }

  // ---------------- 最終定案 ----------------
  function decisionForm() {
    openForm({
      title: "新增定案", submit: "新增",
      body: `<label>標題<input name="title" required maxlength="80" placeholder="例：價格定案、班服顏色"></label><label>內容<textarea name="body"></textarea></label>`,
      save: async (f) => {
        if (!f.get("title").trim()) return "請填寫標題";
        must(await sb.from("decisions").insert({ title: f.get("title").trim(), body: f.get("body") }));
        toast("已新增");
      },
    });
  }
  async function decisions(gone) {
    const data = must(await sb.from("decisions").select("*").order("created_at", { ascending: false }));
    const ids = data.map((d) => d.idea_id).filter(Boolean);
    const rows = ids.length ? must(await sb.from("ideas").select("*").in("id", ids)) : [];
    if (gone()) return;
    main().innerHTML = `${head("最終定案", isAdmin() ? '<button class="primary" id="add">新增定案</button>' : "")}
      <div id="list">${data.map((d) => {
        const idea = rows.find((i) => i.id === d.idea_id);
        return `<article class="item" data-dec="${d.id}">
          <div class="line stack no-print"><div><h2>${esc(d.title)}</h2><p class="meta">${when(d.created_at)}</p></div>
          <div class="actions">${idea ? `<button class="ghost" data-act="print" data-id="${d.id}">列印活動表</button>` : ""}${isAdmin() ? `<button class="text" data-act="del" data-id="${d.id}">刪除</button>` : ""}</div></div>
          ${d.body ? `<div class="pre no-print">${rich(d.body)}</div>` : ""}
          ${idea ? `<details><summary class="no-print">活動表草稿</summary>${activitySheet(idea)}</details>` : ""}</article>`;
      }).join("") || empty("還沒有定案事項。")}</div>`;
    $("#add")?.addEventListener("click", decisionForm);
    onAct($("#list"), {
      del: (id) => remove("decisions", id, "確定刪除這項定案？"),
      print: (id) => {
        const card = $(`[data-dec="${id}"]`), sheet = $("details", card), was = sheet.open;
        sheet.open = true;
        $$("[data-dec]").forEach((c) => c.classList.toggle("no-print", c !== card));
        window.addEventListener("afterprint", () => {
          $$("[data-dec]").forEach((c) => c.classList.remove("no-print"));
          sheet.open = was;
        }, { once: true });
        window.print();
      },
    });
  }
  function activitySheet(i) {
    const d = i.data || {};
    const box = (opts, val) => opts.map((o) => `${o === val ? "■" : "□"}${esc(o)}`).join("　");
    return `<div class="sheet-wrap"><h3>傳愛環保園遊會活動表（草稿）</h3>
      <table class="form-sheet">
        <tr><th>班級</th><td>□高中 □國中部　　年　　班</td><th>攤位名稱</th><td>${esc(i.booth_name)}</td></tr>
        <tr><th>攤位類型</th><td colspan="3">${box(["特色攤位", "餐飲販售", "益智遊樂", "舊愛新歡"], i.category)}</td></tr>
        <tr><th>販售項目<br>遊戲內容說明</th><td colspan="3">${itemsTable(d.items)}${d.game_desc ? `<p class="pre">${esc(d.game_desc)}</p>` : ""}</td></tr>
        <tr><th>租用電源</th><td colspan="3">${box(POWER, d.power)}</td></tr>
        <tr><th>是否使用明火</th><td colspan="3">${box(FIRE, d.fire)}　★禁止使用炭火</td></tr>
        <tr><th>用電用火容器<br>項目說明</th><td colspan="3" class="pre">${esc(d.equipment)}</td></tr>
        <tr><th>班級復古懷舊<br>主題方案</th><td colspan="3" class="pre">${esc(d.retro_plan)}${d.eco_plan ? `\n\n【環保做法】${esc(d.eco_plan)}` : ""}</td></tr>
      </table><p class="meta">※ 實際繳交請使用學校紙本活動表，簽名欄與收據請依學校規定填寫。</p></div>`;
  }

  // ---------------- 分組 ----------------
  function groupForm(g) {
    openForm({
      title: g ? "編輯組別" : "建立組別", submit: g ? "儲存" : "建立",
      body: `<label>組別名稱<input name="name" required maxlength="20" value="${esc(g?.name)}" placeholder="例：美宣組"></label>
        <label>負責內容（可空白）<textarea name="intro" maxlength="200">${esc(g?.intro)}</textarea></label>`,
      save: async (f) => {
        const row = { name: f.get("name").trim(), intro: f.get("intro").trim() };
        if (!row.name) return "請填寫組別名稱";
        const { error } = await (g ? sb.from("groups").update(row).eq("id", g.id) : sb.from("groups").insert(row));
        if (error?.code === "23505") return "已經有同名的組別";
        if (error) throw error;
        toast(g ? "已更新" : "組別已建立，你已加入");
      },
    });
  }
  function crewForm(g) {
    openForm({
      title: `安排「${esc(g.name)}」組員`,
      body: `<div class="checks">${peopleList().map(([id, name]) => `<label class="check"><input type="checkbox" name="who" value="${id}" ${inGroup(g.id, id) ? "checked" : ""}>${esc(name)}</label>`).join("")}</div>`,
      save: async (f) => {
        const want = f.getAll("who"), have = state.joined[g.id] || [];
        const plus = want.filter((id) => !have.includes(id)), minus = have.filter((id) => !want.includes(id));
        if (plus.length) must(await sb.from("group_members").upsert(plus.map((user_id) => ({ group_id: g.id, user_id })), { onConflict: "group_id,user_id", ignoreDuplicates: true }));
        if (minus.length) must(await sb.from("group_members").delete().eq("group_id", g.id).in("user_id", minus));
        toast("組員已更新");
      },
    });
  }
  async function groups(gone) {
    await Promise.all([loadPeople(), loadGroups()]);
    if (gone()) return;
    if (!state.groupsReady) {
      main().innerHTML = `${head("分組")}${empty("分組功能尚未啟用，請負責人先完成資料庫更新。")}`;
      return;
    }
    const jobs = must(await sb.from("tasks").select("group_id,status").not("group_id", "is", null));
    if (gone()) return;
    let scope = state.groupScope || "all";
    const free = Object.values(state.people).filter((p) => !groupsOf(p.id).length);
    main().innerHTML = `${head("分組", '<button class="primary" id="add">建立組別</button>')}
      <div class="toolbar">${tabs("scope", [["all", "全部", state.groups.length], ["mine", "我的組別", groupsOf(state.user.id).length]], scope)}</div>
      <div id="list"></div>${state.groups.length && free.length ? `<section class="aside"><h2>尚未分組 ${free.length} 人</h2><div class="people">${free.map((p) => personTag(p.id)).join("")}</div></section>` : ""}`;
    const list = () => {
      const rows = state.groups.filter((g) => scope === "all" || inGroup(g.id));
      $("#list").innerHTML = rows.map((g) => {
        const crew = state.joined[g.id] || [], me = inGroup(g.id), own = isAdmin() || g.created_by === state.user.id;
        const work = jobs.filter((t) => t.group_id === g.id), done = work.filter((t) => t.status === "已完成").length;
        return `<article class="item"><div class="line stack"><div><h2>${esc(g.name)}${me ? '<span class="mark good">已加入</span>' : ""}</h2>
            ${g.intro ? `<p class="pre">${esc(g.intro)}</p>` : ""}</div>
          <div class="actions">${me || isAdmin() ? `<button class="ghost" data-view="chat" data-chat="${g.id}">組別聊天</button>` : ""}
            ${me ? `<button class="text" data-act="leave" data-id="${g.id}">退出</button>` : `<button class="primary" data-act="join" data-id="${g.id}">加入</button>`}</div></div>
          <p class="names"><span class="muted">${crew.length} 人${work.length ? `・工作完成 ${done}/${work.length}` : ""}</span></p>${crew.length ? `<div class="people">${Object.keys(state.people).filter((id) => crew.includes(id)).map(personTag).join("")}</div>` : ""}
          ${own ? `<div class="actions">${isAdmin() ? `<button class="text" data-act="crew" data-id="${g.id}">安排組員</button>` : ""}<button class="text" data-act="edit" data-id="${g.id}">編輯</button><button class="text" data-act="del" data-id="${g.id}">刪除</button></div>` : ""}</article>`;
      }).join("") || empty(state.groups.length ? "你還沒有加入任何組別。" : "還沒有組別，按「建立組別」開始分組。");
    };
    list();
    $("#add").addEventListener("click", () => groupForm());
    onTabs("scope", (v) => { scope = state.groupScope = v; list(); });
    onAct($("#list"), {
      join: async (id) => {
        const { error } = await sb.from("group_members").insert({ group_id: +id });
        if (error && error.code !== "23505") throw error;
        toast(`已加入「${groupOf(+id).name}」`);
        await refresh();
      },
      leave: async (id) => {
        if (!(await ask(`退出「${groupOf(+id).name}」？${isAdmin() ? "" : "退出後看不到這組的聊天。"}`, "退出"))) return;
        must(await sb.from("group_members").delete().eq("group_id", id).eq("user_id", state.user.id));
        toast("已退出");
        await refresh();
      },
      crew: (id) => crewForm(groupOf(+id)),
      edit: (id) => groupForm(groupOf(+id)),
      del: (id) => remove("groups", id, `刪除「${groupOf(+id).name}」？這組的聊天紀錄會一併刪除，工作會保留。`),
    });
  }

  // ---------------- 成員 ----------------
  function renameForm() {
    openForm({
      title: "修改我的名字",
      body: `<label>名字<input name="name" required maxlength="20" value="${esc(state.me.name)}"></label>`,
      save: async (f) => {
        const name = f.get("name").trim();
        if (!name) return "請填寫名字";
        must(await sb.from("profiles").update({ name }).eq("id", state.user.id));
        $("#userName").textContent = label({ ...state.me, name });
        toast("已更新");
      },
    });
  }
  async function members(gone) {
    await Promise.all([loadPeople(), loadGroups()]);
    if (gone()) return;
    const all = Object.values(state.people);
    let word = "", role = "";
    const picks = "seat" in state.me, used = new Set(all.map((p) => p.seat));
    const missing = Array.from({ length: 45 }, (_, i) => i + 1).filter((n) => !used.has(n));
    main().innerHTML = `${head("成員", '<button class="ghost" id="rename">修改我的名字</button>')}
      <div class="toolbar">${tabs("role", [["", "全部", all.length], ["admin", "管理員", all.filter((p) => p.is_admin).length], ...(picks ? [["teacher", "老師", all.filter((p) => p.is_teacher).length]] : [])], role)}${search("搜尋座號、名字或組別")}</div><div id="list"></div>
      ${picks && isAdmin() && missing.length ? `<section class="aside"><h2>尚未加入的座號 ${missing.length} 個</h2><div class="people">${missing.map((n) => `<span class="seat off">${n}</span>`).join("")}</div></section>` : ""}`;
    const list = () => {
      const rows = all.filter((p) => (!role || (role === "admin" ? p.is_admin : p.is_teacher)) && `${label(p)} ${groupsOf(p.id).map((g) => g.name).join(" ")}`.toLowerCase().includes(word));
      $("#list").innerHTML = rows.map((p) => {
        const me = p.id === state.user.id, set = p.seat || p.is_teacher;
        const info = [p.is_teacher && "老師", picks && !set && "尚未選座號", state.groupsReady && (groupsOf(p.id).map((g) => esc(g.name)).join("、") || "尚未分組"), `${dateText(new Date(p.created_at))} 加入`];
        return `<article class="item member">${seatTag(p) || '<span class="seat off" aria-hidden="true"></span>'}
          <div><h3>${esc(p.name)}${me ? "（我）" : ""}${p.is_admin ? '<span class="mark hot">管理員</span>' : ""}</h3><p class="meta">${info.filter(Boolean).join("・")}</p></div>
          ${isAdmin() ? `<div class="actions">${set ? `<button class="text" data-act="seat" data-id="${p.id}">重設身分</button>` : ""}${!me && !p.is_teacher ? `<button class="text" data-act="role" data-id="${p.id}">${p.is_admin ? "取消管理員" : "設為管理員"}</button>` : ""}</div>` : ""}</article>`;
      }).join("")
        || empty("沒有符合的成員。");
    };
    list();
    $("#rename").addEventListener("click", renameForm);
    $("#search").addEventListener("input", (e) => { word = e.target.value.trim().toLowerCase(); list(); });
    onTabs("role", (v) => { role = v; list(); });
    onAct($("#list"), {
      seat: async (id) => {
        const me = id === state.user.id;
        if (!(await ask(me ? "重設自己的身分？接著要重新選擇座號。" : `重設「${nameOf(id)}」的身分？對方下次開啟網站時要重新選擇。`, "重設"))) return;
        must(await sb.from("profiles").update({ seat: null, is_teacher: false }).eq("id", id));
        toast("已重設");
        await (me ? enterApp() : refresh());
      },
      role: async (id) => {
        const p = state.people[id];
        if (!(await ask(p.is_admin ? `取消「${p.name}」的管理員身分？` : `把「${p.name}」設為管理員？`))) return;
        must(await sb.from("profiles").update({ is_admin: !p.is_admin }).eq("id", id));
        toast("已更新");
        await refresh();
      },
    });
  }

  const views = { home, announce, ideas, chat, tasks, reports, files, decisions, groups, members };
})();
