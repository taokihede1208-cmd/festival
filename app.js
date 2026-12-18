// 園遊會工作站 主程式（純 JavaScript，不需要安裝任何東西）
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (t) => new Date(t).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const toast = (m) => { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2600); };

  document.title = window.SITE_TITLE || document.title;
  $("#siteTitle").textContent = window.SITE_TITLE || "園遊會工作站";

  if (!window.SUPABASE_URL || window.SUPABASE_URL.includes("你的專案") || !window.supabase) {
    $("#configWarn").classList.remove("hidden");
    return;
  }
  const SB_URL = window.SUPABASE_URL.trim().replace(/\/(rest|auth)\/v1\/?.*$/, "").replace(/\/+$/, "");
  const sb = window.supabase.createClient(SB_URL, window.SUPABASE_ANON_KEY);

  const state = { user: null, me: null, people: {}, view: "announce", chatChannel: null };
  const nameOf = (id) => state.people[id]?.name || "（已離開）";
  const isAdmin = () => !!state.me?.is_admin;
  const fail = (error) => { if (error) { console.error(error); toast("發生錯誤：" + (error.message || error)); return true; } return false; };

  // ---------------- 登入 / 註冊 ----------------
  let authMode = "login";
  $$(".tabs-mini button").forEach((b) => b.addEventListener("click", () => {
    authMode = b.dataset.auth;
    $$(".tabs-mini button").forEach((x) => x.classList.toggle("active", x === b));
    $$(".signup-only").forEach((x) => x.classList.toggle("hidden", authMode !== "signup"));
    $("#authSubmit").textContent = authMode === "signup" ? "註冊" : "登入";
    $("#authMsg").textContent = "";
  }));

  $("#authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const email = f.get("email").trim(), password = f.get("password");
    $("#authMsg").textContent = "處理中…";
    if (authMode === "signup") {
      const name = f.get("name").trim();
      if (!name) return ($("#authMsg").textContent = "請填寫名字");
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name, invite: f.get("invite").trim() } } });
      if (error) return ($("#authMsg").textContent = /database error/i.test(error.message) ? "邀請碼錯誤，請向負責人確認" : "註冊失敗：" + error.message);
      if (!data.session) return ($("#authMsg").textContent = "註冊成功！請到信箱點確認信後再登入。");
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) return ($("#authMsg").textContent = "登入失敗：Email 或密碼錯誤");
    }
    $("#authMsg").textContent = "";
  });

  $("#logoutBtn").addEventListener("click", () => sb.auth.signOut());

  // Google 登入：跳到 Google 選帳號，完成後回到這個網頁
  $("#googleBtn").addEventListener("click", async () => {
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
  $("#joinLogout").addEventListener("click", () => sb.auth.signOut());
  $("#joinForm").addEventListener("submit", async (e) => {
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
    state.people = Object.fromEntries(data.map((p) => [p.id, p]));
    state.me = state.people[state.user.id];
  }

  async function enterApp() {
    await loadPeople();
    $("#authView").classList.add("hidden");
    if (!state.me) {               // 已登入 Google，但還沒輸入邀請碼
      const meta = state.user.user_metadata || {};
      $("#joinEmail").textContent = state.user.email || "";
      if (!$("#joinForm").name.value) $("#joinForm").name.value = meta.full_name || meta.name || "";
      $("#appView").classList.add("hidden");
      $("#joinView").classList.remove("hidden");
      return;
    }
    $("#joinView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#userBox").classList.remove("hidden");
    $("#userName").textContent = state.me.name;
    $("#adminBadge").classList.toggle("hidden", !isAdmin());
    go(state.view);
  }

  // ---------------- 導覽 ----------------
  $$("#nav button").forEach((b) => b.addEventListener("click", () => go(b.dataset.view)));
  function go(view) {
    state.view = view;
    $$("#nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    if (state.chatChannel && view !== "chat") { sb.removeChannel(state.chatChannel); state.chatChannel = null; }
    $("#main").innerHTML = '<p class="muted">載入中…</p>';
    views[view]();
  }
  const main = () => $("#main");

  // ---------------- 公告 ----------------
  async function announce() {
    const { data, error } = await sb.from("announcements").select("*").order("pinned", { ascending: false }).order("created_at", { ascending: false });
    if (fail(error)) return;
    main().innerHTML = `
      <div class="page-head"><div><h1>📢 公告</h1><p class="muted">重要事項、時程與提醒都在這裡。</p></div></div>
      ${isAdmin() ? `<form class="card" id="annForm"><h3>發布新公告</h3>
        <label>標題<input name="title" required maxlength="80"></label>
        <label>內容<textarea name="body"></textarea></label>
        <div class="spread"><label class="row" style="font-weight:400"><input type="checkbox" name="pinned" style="width:auto"> 置頂</label>
        <button class="primary">發布</button></div></form>` : ""}
      ${data.length ? data.map((a) => `<div class="card ${a.pinned ? "pinned" : ""}">
        <div class="spread"><h3>${a.pinned ? "📌 " : ""}${esc(a.title)}</h3>
        ${isAdmin() ? `<button class="danger" data-del="${a.id}">刪除</button>` : ""}</div>
        <div class="meta">${esc(nameOf(a.author))} · ${fmt(a.created_at)}</div>
        <div class="pre" style="margin-top:8px">${esc(a.body)}</div></div>`).join("") : '<div class="card muted">目前還沒有公告。</div>'}`;
    $("#annForm")?.addEventListener("submit", async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      const { error } = await sb.from("announcements").insert({ title: f.get("title"), body: f.get("body"), pinned: !!f.get("pinned") });
      if (!fail(error)) { toast("已發布"); announce(); }
    });
    $$("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("確定刪除這則公告？")) return;
      const { error } = await sb.from("announcements").delete().eq("id", b.dataset.del);
      if (!fail(error)) announce();
    }));
  }

  // ---------------- 想法投稿（依學校「園遊會活動表」格式） ----------------
  const CATEGORIES = ["餐飲販售", "益智遊樂", "舊愛新歡", "特色攤位"];
  const POWER = ["不需電源", "需租用 110 伏特電源 2 條（1000 元）"];
  const FIRE = ["否", "是：卡式爐", "是：瓦斯桶"];

  function ideaFormHtml() {
    return `<form class="card" id="ideaForm">
      <h2>投稿新想法</h2>
      <p class="muted small">欄位依照學校「傳愛環保園遊會活動表」設計，被採用的想法可以直接印成活動表草稿。</p>
      <div class="tip">📌 攤位主題「復古懷舊風」，並鼓勵「無塑與垃圾減量」(SDGs)。評分：創意與主題 30%、服務 20%、整潔 30%、環保 20%。</div>
      <div class="grid2">
        <label>攤位名稱<input name="booth_name" required maxlength="40" placeholder="需具激勵向上或富有詩意，嚴禁不雅名稱或諧音"></label>
        <label>攤位類型<select name="category">${CATEGORIES.map((c) => `<option>${c}</option>`).join("")}</select></label>
      </div>
      <label>販售項目（所有品項都要填；沒有優惠可空白）</label>
      <table class="items-table"><thead><tr><th>品項</th><th style="width:110px">價格(元)</th><th>優惠活動</th><th style="width:40px"></th></tr></thead>
      <tbody id="itemRows"></tbody></table>
      <button type="button" class="ghost small" id="addItem" style="margin-top:6px">＋ 新增品項</button>
      <label>遊戲內容說明（益智遊樂類必填）<textarea name="game_desc" placeholder="玩法、規則、獎品、安全考量"></textarea></label>
      <div class="tip red">🚫 禁止：賭博、惡作劇、射飛鏢、空氣槍、危險行為、拋潑水、擲水球、麵粉、奶油等難清理物品；禁止高電量機器與商家代售。</div>
      <label>租用電源</label><div class="choice">${POWER.map((p, i) => `<label><input type="radio" name="power" value="${p}" ${i ? "" : "checked"}>${p}</label>`).join("")}</div>
      <label>是否使用明火（★禁止使用炭火）</label><div class="choice">${FIRE.map((p, i) => `<label><input type="radio" name="fire" value="${p}" ${i ? "" : "checked"}>${p}</label>`).join("")}</div>
      <label>使用之電器、卡式爐、容器說明<textarea name="equipment" placeholder="例：鬆餅機 1 台、卡式爐 1 台；容器：紙盒、請客人自備餐具"></textarea></label>
      <div class="tip red">※ 禁用任何塑膠容器（含飲料杯、碗、餐盒、吸管…）　※ 一條電線只能讓一台高功率電器插電（烤箱、氣炸鍋、微波爐…）</div>
      <label>班級復古懷舊主題方案<textarea name="retro_plan" required placeholder="攤位佈置、服裝、販售內容如何融入復古懷舊風或衛道校園特色"></textarea></label>
      <label>環保做法（無塑與垃圾減量）<textarea name="eco_plan" placeholder="例：自備餐具折 5 元、使用可回收容器、兩個分類垃圾桶"></textarea></label>
      <label>預估成本 / 其他補充<textarea name="notes"></textarea></label>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="ghost" id="cancelIdea">取消</button><button class="primary">送出投稿</button></div>
    </form>`;
  }
  const itemRow = (it = {}) => `<tr><td><input data-k="name" value="${esc(it.name)}" placeholder="例：古早味紅茶"></td>
    <td><input data-k="price" type="number" min="0" value="${esc(it.price)}"></td>
    <td><input data-k="promo" value="${esc(it.promo)}" placeholder="例：自備杯折 5 元"></td>
    <td><button type="button" class="danger small" data-rm>✕</button></td></tr>`;

  async function ideas() {
    const [{ data, error }, { data: votes, error: e2 }] = await Promise.all([
      sb.from("ideas").select("*").order("created_at", { ascending: false }),
      sb.from("idea_votes").select("*"),
    ]);
    if (fail(error || e2)) return;
    const count = {}, mine = new Set();
    votes.forEach((v) => { count[v.idea_id] = (count[v.idea_id] || 0) + 1; if (v.user_id === state.user.id) mine.add(v.idea_id); });

    main().innerHTML = `
      <div class="page-head"><div><h1>💡 想法投稿</h1><p class="muted">每個人都可以投稿攤位想法，並幫喜歡的想法按讚。</p></div>
      <button class="primary" id="newIdea">＋ 我要投稿</button></div>
      <div id="ideaFormBox"></div>
      <div class="row" style="margin-bottom:10px"><span class="muted small">篩選：</span>
        <select id="ideaFilter" style="width:auto"><option value="">全部</option><option>討論中</option><option>採用</option><option>不採用</option></select></div>
      <div id="ideaList"></div>`;

    const renderList = () => {
      const fv = $("#ideaFilter").value;
      const list = data.filter((i) => !fv || i.status === fv);
      $("#ideaList").innerHTML = list.length ? list.map((i) => {
        const d = i.data || {};
        return `<div class="card">
          <div class="spread"><div><h3>${esc(i.booth_name)} <span class="pill">${esc(i.category)}</span> <span class="pill s-${esc(i.status)}">${esc(i.status)}</span></h3>
          <div class="meta">${esc(nameOf(i.author))} · ${fmt(i.created_at)}</div></div>
          <button class="vote ${mine.has(i.id) ? "on" : ""}" data-vote="${i.id}">👍 ${count[i.id] || 0}</button></div>
          <details style="margin-top:8px"><summary>查看內容</summary>${ideaDetail(d)}</details>
          <div class="row" style="margin-top:8px">
            ${isAdmin() ? `<select data-status="${i.id}" style="width:auto">${["討論中", "採用", "不採用"].map((s) => `<option ${s === i.status ? "selected" : ""}>${s}</option>`).join("")}</select>
            <button class="ghost small" data-final="${i.id}">設為最終定案</button>` : ""}
            ${isAdmin() || i.author === state.user.id ? `<button class="danger" data-del="${i.id}">刪除</button>` : ""}
          </div></div>`;
      }).join("") : '<div class="card muted">還沒有投稿，當第一個吧！</div>';

      $$("[data-vote]").forEach((b) => b.addEventListener("click", async () => {
        const id = +b.dataset.vote;
        const q = mine.has(id) ? sb.from("idea_votes").delete().eq("idea_id", id).eq("user_id", state.user.id) : sb.from("idea_votes").insert({ idea_id: id });
        const { error } = await q; if (!fail(error)) ideas();
      }));
      $$("[data-status]").forEach((s) => s.addEventListener("change", async () => {
        const { error } = await sb.from("ideas").update({ status: s.value }).eq("id", s.dataset.status);
        if (!fail(error)) { toast("已更新狀態"); ideas(); }
      }));
      $$("[data-final]").forEach((b) => b.addEventListener("click", async () => {
        const idea = data.find((x) => x.id === +b.dataset.final);
        if (!confirm(`把「${idea.booth_name}」設為最終定案？`)) return;
        await sb.from("ideas").update({ status: "採用" }).eq("id", idea.id);
        const { error } = await sb.from("decisions").insert({ title: `攤位定案：${idea.booth_name}`, body: "", idea_id: idea.id });
        if (!fail(error)) { toast("已加入最終定案"); go("decisions"); }
      }));
      $$("[data-del]").forEach((b) => b.addEventListener("click", async () => {
        if (!confirm("確定刪除這個投稿？")) return;
        const { error } = await sb.from("ideas").delete().eq("id", b.dataset.del);
        if (!fail(error)) ideas();
      }));
    };
    $("#ideaFilter").addEventListener("change", renderList);
    renderList();

    $("#newIdea").addEventListener("click", () => {
      $("#ideaFormBox").innerHTML = ideaFormHtml();
      const rows = $("#itemRows");
      const add = () => { rows.insertAdjacentHTML("beforeend", itemRow()); };
      add(); add();
      $("#addItem").addEventListener("click", add);
      rows.addEventListener("click", (e) => { if (e.target.matches("[data-rm]")) e.target.closest("tr").remove(); });
      $("#cancelIdea").addEventListener("click", () => ($("#ideaFormBox").innerHTML = ""));
      $("#ideaForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const items = $$("#itemRows tr").map((tr) => Object.fromEntries($$("input", tr).map((i) => [i.dataset.k, i.value.trim()]))).filter((x) => x.name);
        const category = f.get("category");
        if (category !== "益智遊樂" && !items.length) return toast("請至少填一個販售品項");
        if (category === "益智遊樂" && !f.get("game_desc").trim()) return toast("益智遊樂類請填寫遊戲內容說明");
        const d = { items, game_desc: f.get("game_desc"), power: f.get("power"), fire: f.get("fire"), equipment: f.get("equipment"), retro_plan: f.get("retro_plan"), eco_plan: f.get("eco_plan"), notes: f.get("notes") };
        const { error } = await sb.from("ideas").insert({ booth_name: f.get("booth_name").trim(), category, data: d });
        if (!fail(error)) { toast("投稿成功！"); ideas(); }
      });
      $("#ideaForm").scrollIntoView({ behavior: "smooth" });
    });
  }

  function itemsTable(items = []) {
    if (!items.length) return '<span class="muted">（無）</span>';
    return `<table class="items-table"><tr><th>品項</th><th>價格</th><th>優惠活動</th></tr>${items.map((it) => `<tr><td>${esc(it.name)}</td><td>${esc(it.price)}${it.price ? " 元" : ""}</td><td>${esc(it.promo)}</td></tr>`).join("")}</table>`;
  }
  function ideaDetail(d) {
    const line = (k, v) => (v ? `<p><b>${k}：</b><span class="pre">${esc(v)}</span></p>` : "");
    return `<div style="margin-top:8px"><b>販售項目</b>${itemsTable(d.items)}
      ${line("遊戲內容", d.game_desc)}${line("租用電源", d.power)}${line("使用明火", d.fire)}
      ${line("電器 / 卡式爐 / 容器", d.equipment)}${line("復古懷舊主題方案", d.retro_plan)}${line("環保做法", d.eco_plan)}${line("其他補充", d.notes)}</div>`;
  }

  // ---------------- 群組聊天 ----------------
  async function chat() {
    main().innerHTML = `<div class="page-head"><div><h1>💬 群組聊天</h1><p class="muted">訊息會即時同步給所有人。</p></div></div>
      <div class="card chat"><div class="chat-list" id="chatList"></div>
      <form class="chat-form" id="chatForm"><input name="body" placeholder="輸入訊息，按 Enter 送出" autocomplete="off" maxlength="1000"><button class="primary">送出</button></form></div>`;
    const list = $("#chatList");
    const bubble = (m) => `<div class="bubble ${m.author === state.user.id ? "me" : ""}" data-mid="${m.id}"><div class="who">${esc(nameOf(m.author))} · ${fmt(m.created_at)}</div>${esc(m.body)}</div>`;
    const { data, error } = await sb.from("messages").select("*").order("created_at", { ascending: false }).limit(200);
    if (fail(error)) return;
    list.innerHTML = data.reverse().map(bubble).join("") || '<p class="muted" id="chatEmpty">還沒有訊息，打聲招呼吧！</p>';
    list.scrollTop = list.scrollHeight;

    state.chatChannel = sb.channel("chat-room")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async (p) => {
        if (!state.people[p.new.author]) await loadPeople();
        $("#chatEmpty")?.remove();
        if ($(`[data-mid="${p.new.id}"]`)) return;
        list.insertAdjacentHTML("beforeend", bubble(p.new));
        list.scrollTop = list.scrollHeight;
      }).subscribe();

    $("#chatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = e.target.body; const body = input.value.trim();
      if (!body) return;
      input.value = "";
      const { error } = await sb.from("messages").insert({ body });
      if (fail(error)) input.value = body;
    });
  }

  // ---------------- 工作分配 ----------------
  const TASK_STATUS = ["未開始", "進行中", "已完成"];
  const peopleOptions = (sel) => `<option value="">（未指定）</option>` + Object.values(state.people).map((p) => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.name)}</option>`).join("");

  async function tasks() {
    await loadPeople();
    const { data, error } = await sb.from("tasks").select("*").order("due_date", { ascending: true, nullsFirst: false });
    if (fail(error)) return;
    const onlyMine = state.onlyMine || false;
    const list = data.filter((t) => !onlyMine || t.assignee === state.user.id);
    main().innerHTML = `
      <div class="page-head"><div><h1>📋 工作分配</h1><p class="muted">管理員分配工作；負責人可以自己更新進度。</p></div>
      <label class="row" style="font-weight:400"><input type="checkbox" id="onlyMine" style="width:auto" ${onlyMine ? "checked" : ""}> 只看我的工作</label></div>
      ${isAdmin() ? `<form class="card" id="taskForm"><h3>新增工作</h3>
        <div class="grid2"><label>工作名稱<input name="title" required maxlength="60" placeholder="例：採購紙杯、海報設計"></label>
        <label>負責人<select name="assignee">${peopleOptions()}</select></label></div>
        <div class="grid2"><label>截止日期<input type="date" name="due_date"></label><span></span></div>
        <label>說明<textarea name="description" placeholder="要做什麼、注意事項"></textarea></label>
        <div class="row" style="justify-content:flex-end"><button class="primary">新增</button></div></form>` : ""}
      <div class="board">${TASK_STATUS.map((s) => `<div class="col"><h3>${s}（${list.filter((t) => t.status === s).length}）</h3>
        ${list.filter((t) => t.status === s).map(taskCard).join("") || '<p class="muted small" style="margin:4px">（無）</p>'}</div>`).join("")}</div>`;

    $("#onlyMine").addEventListener("change", (e) => { state.onlyMine = e.target.checked; tasks(); });
    $("#taskForm")?.addEventListener("submit", async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      const { error } = await sb.from("tasks").insert({ title: f.get("title"), description: f.get("description"), assignee: f.get("assignee") || null, due_date: f.get("due_date") || null });
      if (!fail(error)) { toast("已新增工作"); tasks(); }
    });
    $$("[data-tstatus]").forEach((s) => s.addEventListener("change", async () => {
      const { error } = await sb.from("tasks").update({ status: s.value }).eq("id", s.dataset.tstatus);
      if (!fail(error)) tasks();
    }));
    $$("[data-tassign]").forEach((s) => s.addEventListener("change", async () => {
      const { error } = await sb.from("tasks").update({ assignee: s.value || null }).eq("id", s.dataset.tassign);
      if (!fail(error)) tasks();
    }));
    $$("[data-tdel]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("確定刪除這項工作？")) return;
      const { error } = await sb.from("tasks").delete().eq("id", b.dataset.tdel);
      if (!fail(error)) tasks();
    }));
  }
  function taskCard(t) {
    const canEdit = isAdmin() || t.assignee === state.user.id;
    const late = t.due_date && t.status !== "已完成" && new Date(t.due_date + "T23:59") < new Date();
    return `<div class="card"><b>${esc(t.title)}</b>
      <div class="meta">👤 ${t.assignee ? esc(nameOf(t.assignee)) : "未指定"}${t.due_date ? ` · ⏰ <span style="${late ? "color:var(--red-d);font-weight:700" : ""}">${esc(t.due_date)}${late ? "（逾期）" : ""}</span>` : ""}</div>
      ${t.description ? `<div class="pre small" style="margin-top:4px">${esc(t.description)}</div>` : ""}
      ${canEdit ? `<div class="row" style="margin-top:8px"><select data-tstatus="${t.id}" style="width:auto">${TASK_STATUS.map((s) => `<option ${s === t.status ? "selected" : ""}>${s}</option>`).join("")}</select>
        ${isAdmin() ? `<select data-tassign="${t.id}" style="width:auto">${peopleOptions(t.assignee)}</select><button class="danger" data-tdel="${t.id}">刪除</button>` : ""}</div>` : ""}</div>`;
  }

  // ---------------- 檔案存放 ----------------
  // 有設定 DRIVE_UPLOAD_URL 就上傳到 Google 雲端硬碟，否則存到 Supabase
  const FOLDERS = ["企劃", "設計海報", "採購收據", "照片", "報名文件", "其他"];
  const USE_DRIVE = !!(window.DRIVE_UPLOAD_URL && window.DRIVE_UPLOAD_URL.startsWith("https://script.google.com/"));
  const MAX_MB = USE_DRIVE ? 30 : 50;
  const toBase64 = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(file); });
  async function driveCall(body) {
    const { data } = await sb.auth.getSession();
    const res = await fetch(window.DRIVE_UPLOAD_URL, { method: "POST", body: JSON.stringify({ ...body, token: data.session?.access_token }) });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || "雲端硬碟回應錯誤");
    return out;
  }

  async function files() {
    const { data, error } = await sb.from("files").select("*").order("created_at", { ascending: false });
    if (fail(error)) return;
    const folder = state.folder || "";
    const list = data.filter((f) => !folder || f.folder === folder);
    const driveLink = window.DRIVE_FOLDER_URL && window.DRIVE_FOLDER_URL.startsWith("https://drive.google.com/")
      ? `<a class="linkbtn" href="${esc(window.DRIVE_FOLDER_URL)}" target="_blank" rel="noopener">在 Google 雲端硬碟開啟 ↗</a>` : "";
    main().innerHTML = `
      <div class="page-head"><div><h1>📁 檔案存放</h1><p class="muted">上傳企劃書、海報、收據照片等（單檔上限 ${MAX_MB}MB）。${USE_DRIVE ? "檔案會存到班級的 Google 雲端硬碟。" : ""}</p></div>${driveLink}</div>
      <form class="card" id="upForm"><div class="grid2">
        <label>選擇檔案（可多選）<input type="file" name="file" multiple required></label>
        <label>分類<select name="folder">${FOLDERS.map((f) => `<option>${f}</option>`).join("")}</select></label></div>
        <div class="row" style="justify-content:flex-end;margin-top:8px"><span id="upMsg" class="muted small"></span><button class="primary" id="upBtn">上傳</button></div></form>
      <div class="row" style="margin-bottom:10px"><span class="muted small">分類：</span>
        <select id="folderFilter" style="width:auto"><option value="">全部</option>${FOLDERS.map((f) => `<option ${f === folder ? "selected" : ""}>${f}</option>`).join("")}</select></div>
      <div class="card">${list.length ? `<table class="items-table"><tr><th>檔名</th><th>分類</th><th>上傳者</th><th>時間</th><th></th></tr>
        ${list.map((f) => `<tr><td>${f.storage === "drive" ? "🟢 " : ""}${esc(f.name)}<div class="meta">${f.size ? (f.size / 1024 / 1024).toFixed(2) + " MB" : ""}</div></td><td>${esc(f.folder)}</td><td>${esc(nameOf(f.uploader))}</td><td>${fmt(f.created_at)}</td>
        <td><div class="row"><button class="ghost small" data-dl="${f.id}">${f.storage === "drive" ? "開啟" : "下載"}</button>${isAdmin() || f.uploader === state.user.id ? `<button class="danger" data-fdel="${f.id}">刪除</button>` : ""}</div></td></tr>`).join("")}</table>` : '<p class="muted">這裡還沒有檔案。</p>'}
        ${USE_DRIVE ? '<p class="meta">🟢 = 存在 Google 雲端硬碟</p>' : ""}</div>`;

    $("#folderFilter").addEventListener("change", (e) => { state.folder = e.target.value; files(); });
    $("#upForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target); const chosen = [...e.target.file.files];
      $("#upBtn").disabled = true;
      let done = 0;
      for (const [n, file] of chosen.entries()) {
        if (file.size > MAX_MB * 1024 * 1024) { toast(`「${file.name}」超過 ${MAX_MB}MB，略過`); continue; }
        $("#upMsg").textContent = `上傳中（${n + 1}/${chosen.length}）：${file.name}…`;
        try {
          let row;
          if (USE_DRIVE) {
            const out = await driveCall({ action: "upload", name: file.name, mimeType: file.type, folder: fd.get("folder"), data: await toBase64(file) });
            row = { name: file.name, path: out.id, url: out.url, size: file.size, folder: fd.get("folder"), storage: "drive" };
          } else {
            const ext = (file.name.match(/\.[A-Za-z0-9]+$/) || [""])[0];
            const path = `${state.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
            const { error: upErr } = await sb.storage.from("files").upload(path, file, { contentType: file.type || undefined });
            if (upErr) throw upErr;
            row = { name: file.name, path, size: file.size, folder: fd.get("folder"), storage: "supabase" };
          }
          const { error } = await sb.from("files").insert(row);
          if (error) throw error;
          done++;
        } catch (err) { fail(err); }
      }
      toast(`上傳完成 ${done} 個檔案`); files();
    });
    $$("[data-dl]").forEach((b) => b.addEventListener("click", async () => {
      const f = data.find((x) => x.id === +b.dataset.dl);
      if (f.storage === "drive") {
        if (f.url && f.url.startsWith("https://drive.google.com/")) window.open(f.url, "_blank", "noopener");
        return;
      }
      const { data: s, error } = await sb.storage.from("files").createSignedUrl(f.path, 120, { download: f.name });
      if (!fail(error)) window.open(s.signedUrl, "_blank");
    }));
    $$("[data-fdel]").forEach((b) => b.addEventListener("click", async () => {
      const f = data.find((x) => x.id === +b.dataset.fdel);
      if (!confirm(`確定刪除「${f.name}」？`)) return;
      try {
        if (f.storage === "drive") await driveCall({ action: "delete", id: f.path });
        else { const { error } = await sb.storage.from("files").remove([f.path]); if (error) throw error; }
      } catch (err) {
        if (!confirm(`雲端檔案刪除失敗（${err.message}）。仍要從清單移除嗎？`)) return;
      }
      const { error } = await sb.from("files").delete().eq("id", f.id);
      if (!fail(error)) files();
    }));
  }

  // ---------------- 工作匯報 ----------------
  async function reports() {
    await loadPeople();
    const [{ data, error }, { data: tlist, error: e2 }] = await Promise.all([
      sb.from("reports").select("*").order("created_at", { ascending: false }).limit(300),
      sb.from("tasks").select("id,title,assignee"),
    ]);
    if (fail(error || e2)) return;
    const taskName = (id) => tlist.find((t) => t.id === id)?.title || "（一般匯報）";
    const myTasks = tlist.filter((t) => t.assignee === state.user.id);
    const otherTasks = tlist.filter((t) => t.assignee !== state.user.id);
    const who = state.reportWho || "";
    const list = data.filter((r) => !who || r.author === who);
    main().innerHTML = `
      <div class="page-head"><div><h1>📝 工作匯報</h1><p class="muted">回報你負責的工作做到哪裡、遇到什麼問題。</p></div></div>
      <form class="card" id="repForm"><h3>新增匯報</h3>
        <div class="grid2"><label>相關工作<select name="task_id"><option value="">（一般匯報）</option>
          ${myTasks.length ? `<optgroup label="我的工作">${myTasks.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join("")}</optgroup>` : ""}
          ${otherTasks.length ? `<optgroup label="其他工作">${otherTasks.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join("")}</optgroup>` : ""}</select></label>
        <label>完成度：<span id="pv">50</span>%<input type="range" name="progress" min="0" max="100" step="10" value="50"></label></div>
        <label>今天完成了什麼<textarea name="content" required></textarea></label>
        <label>遇到的問題 / 需要幫忙（可空白）<textarea name="problems"></textarea></label>
        <div class="row" style="justify-content:flex-end"><button class="primary">送出匯報</button></div></form>
      <div class="row" style="margin-bottom:10px"><span class="muted small">只看：</span>
        <select id="whoFilter" style="width:auto"><option value="">所有人</option>${Object.values(state.people).map((p) => `<option value="${p.id}" ${p.id === who ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
      ${list.map((r) => `<div class="card"><div class="spread"><div><b>${esc(nameOf(r.author))}</b> · ${esc(taskName(r.task_id))}<div class="meta">${fmt(r.created_at)}</div></div>
        <div class="row"><b>${r.progress}%</b>${isAdmin() || r.author === state.user.id ? `<button class="danger" data-rdel="${r.id}">刪除</button>` : ""}</div></div>
        <div class="progress"><i style="width:${r.progress}%"></i></div>
        <div class="pre" style="margin-top:8px">${esc(r.content)}</div>
        ${r.problems ? `<div class="tip red" style="margin-bottom:0">⚠️ ${esc(r.problems)}</div>` : ""}</div>`).join("") || '<div class="card muted">還沒有匯報。</div>'}`;

    const range = $("#repForm [name=progress]");
    range.addEventListener("input", () => ($("#pv").textContent = range.value));
    $("#whoFilter").addEventListener("change", (e) => { state.reportWho = e.target.value; reports(); });
    $("#repForm").addEventListener("submit", async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      const { error } = await sb.from("reports").insert({ task_id: f.get("task_id") ? +f.get("task_id") : null, progress: +f.get("progress"), content: f.get("content"), problems: f.get("problems") });
      if (!fail(error)) { toast("匯報已送出"); reports(); }
    });
    $$("[data-rdel]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("確定刪除這則匯報？")) return;
      const { error } = await sb.from("reports").delete().eq("id", b.dataset.rdel);
      if (!fail(error)) reports();
    }));
  }

  // ---------------- 最終定案 ----------------
  async function decisions() {
    const { data, error } = await sb.from("decisions").select("*").order("created_at", { ascending: false });
    if (fail(error)) return;
    const ids = data.map((d) => d.idea_id).filter(Boolean);
    const { data: ideaRows } = ids.length ? await sb.from("ideas").select("*").in("id", ids) : { data: [] };
    const ideaOf = (id) => (ideaRows || []).find((i) => i.id === id);
    main().innerHTML = `
      <div class="page-head no-print"><div><h1>✅ 最終定案</h1><p class="muted">班級正式決定的事項。攤位定案可直接列印成活動表草稿。</p></div></div>
      ${isAdmin() ? `<form class="card no-print" id="decForm"><h3>新增定案事項</h3>
        <label>標題<input name="title" required maxlength="80" placeholder="例：攤位分工、價格定案、班服顏色"></label>
        <label>內容<textarea name="body"></textarea></label>
        <div class="row" style="justify-content:flex-end"><button class="primary">新增</button></div></form>
        <p class="muted small no-print">💡 也可以到「想法投稿」對某個想法按「設為最終定案」。</p>` : ""}
      ${data.map((d) => { const idea = ideaOf(d.idea_id); return `<div class="card" data-dec="${d.id}">
        <div class="spread no-print"><div><h3>${esc(d.title)}</h3><div class="meta">${fmt(d.created_at)}</div></div>
        <div class="row">${idea ? `<button class="ghost small" data-print="${d.id}">🖨 列印活動表</button>` : ""}${isAdmin() ? `<button class="danger" data-ddel="${d.id}">刪除</button>` : ""}</div></div>
        ${d.body ? `<div class="pre no-print" style="margin-top:8px">${esc(d.body)}</div>` : ""}
        ${idea ? activitySheet(idea) : ""}</div>`; }).join("") || '<div class="card muted">還沒有定案事項。</div>'}`;

    $("#decForm")?.addEventListener("submit", async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      const { error } = await sb.from("decisions").insert({ title: f.get("title"), body: f.get("body") });
      if (!fail(error)) { toast("已新增"); decisions(); }
    });
    $$("[data-ddel]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("確定刪除這項定案？")) return;
      const { error } = await sb.from("decisions").delete().eq("id", b.dataset.ddel);
      if (!fail(error)) decisions();
    }));
    $$("[data-print]").forEach((b) => b.addEventListener("click", () => {
      const card = $(`[data-dec="${b.dataset.print}"]`);
      $$("[data-dec]").forEach((c) => c.classList.toggle("no-print", c !== card));
      window.print();
      $$("[data-dec]").forEach((c) => c.classList.remove("no-print"));
    }));
  }
  function activitySheet(i) {
    const d = i.data || {};
    const box = (opts, val) => opts.map((o) => `${o === val ? "■" : "□"}${esc(o)}`).join("　");
    return `<div style="margin-top:12px"><h3 style="text-align:center">傳愛環保園遊會活動表（草稿）</h3>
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

  // ---------------- 成員 ----------------
  async function members() {
    await loadPeople();
    const ps = Object.values(state.people);
    main().innerHTML = `
      <div class="page-head"><div><h1>👥 成員（${ps.length} 人）</h1><p class="muted">管理員可以發公告、分配工作、設定定案。</p></div></div>
      <form class="card" id="renameForm"><h3>修改我的名字</h3><div class="row"><input name="name" value="${esc(state.me.name)}" maxlength="20" style="max-width:260px"><button class="primary">儲存</button></div></form>
      <div class="card"><table class="items-table"><tr><th>名字</th><th>身分</th><th>加入時間</th>${isAdmin() ? "<th></th>" : ""}</tr>
      ${ps.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.is_admin ? '<span class="badge">管理員</span>' : "成員"}</td><td>${fmt(p.created_at)}</td>
        ${isAdmin() ? `<td>${p.id !== state.user.id ? `<button class="ghost small" data-admin="${p.id}" data-to="${!p.is_admin}">${p.is_admin ? "取消管理員" : "設為管理員"}</button>` : ""}</td>` : ""}</tr>`).join("")}</table></div>`;
    $("#renameForm").addEventListener("submit", async (e) => {
      e.preventDefault(); const name = e.target.name.value.trim(); if (!name) return;
      const { error } = await sb.from("profiles").update({ name }).eq("id", state.user.id);
      if (!fail(error)) { toast("已更新"); await loadPeople(); $("#userName").textContent = state.me.name; members(); }
    });
    $$("[data-admin]").forEach((b) => b.addEventListener("click", async () => {
      const { error } = await sb.from("profiles").update({ is_admin: b.dataset.to === "true" }).eq("id", b.dataset.admin);
      if (!fail(error)) members();
    }));
  }

  const views = { announce, ideas, chat, tasks, files, reports, decisions, members };
})();
