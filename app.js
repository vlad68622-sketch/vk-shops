(() => {
  const SUPABASE_URL = "https://gfjxxuerehshiunveqnx.supabase.co";
  const SUPABASE_KEY = "sb_publishable_bnJI4x0bpn7_mIkfi9oirg_OyyAXzPy";
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const S = {
    session: null,
    me: null, // { user_id, email, display_name, role }
    shops: [],
    clips: [],
    products: [],
    notes: [],
    talk: [],
    meta: {},
    statsShops: [],
    statsSnaps: [],
    members: [],
    logs: [],
    tab: "shops",
    shopFilter: "all",
    shopSearch: "",
    clipFilter: "all",
    clipSearch: "",
    prodFilter: "all",
    statsFilter: "all",
    statsGroup: "all",
    statsSearch: "",
    statsMetric: "orders",
    rtChannel: null,
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => (n == null ? "—" : Number(n).toLocaleString("ru-RU"));
  const fmtDt = iso => {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " МСК";
  };
  const canEdit = () => S.me && (S.me.role === "admin" || S.me.role === "editor");
  const isAdmin = () => S.me && S.me.role === "admin";
  const roleLabel = r => r === "admin" ? "Админ" : r === "editor" ? "Редактор" : "Просмотр";

  let toastTimer = null;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function normalizeEmail(raw) {
    const s = String(raw || "").trim().toLowerCase();
    return s.includes("@") ? s : `${s}@vk-shops.local`;
  }

  // Лайтбокс для фото
  document.addEventListener("click", e => {
    if (e.target.matches("img[data-zoom]")) {
      $("lightbox-img").src = e.target.src;
      $("lightbox").hidden = false;
    }
  });
  $("lightbox").onclick = () => { $("lightbox").hidden = true; };

  // Вход
  $("login-form").onsubmit = async e => {
    e.preventDefault();
    $("login-err").hidden = true;
    $("login-btn").disabled = true;
    try {
      const email = normalizeEmail($("login-email").value);
      const password = $("login-pass").value;
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await initSession(data.session);
    } catch (err) {
      $("login-err").textContent = err.message === "Invalid login credentials" ? "Неверный логин или пароль" : err.message;
      $("login-err").hidden = false;
    } finally {
      $("login-btn").disabled = false;
    }
  };

  $("logout-btn").onclick = async () => {
    if (S.rtChannel) sb.removeChannel(S.rtChannel);
    await sb.auth.signOut();
    S.session = null; S.me = null;
    $("app-view").hidden = true;
    $("auth-view").hidden = false;
  };

  async function initSession(session) {
    if (!session) {
      $("app-view").hidden = true;
      $("auth-view").hidden = false;
      return;
    }
    S.session = session;
    const { data: member, error } = await sb.from("members").select("*").eq("user_id", session.user.id).single();
    if (error || !member) {
      $("login-err").textContent = "Ваш аккаунт не добавлен в список участников. Попросите Влада выдать доступ.";
      $("login-err").hidden = false;
      await sb.auth.signOut();
      return;
    }
    S.me = member;
    $("me-badge").textContent = `${member.display_name} · ${roleLabel(member.role)}`;
    $("tab-access-btn").hidden = !isAdmin();
    $("add-clip-btn").hidden = !canEdit();
    $("prod-done-btn").hidden = !canEdit();
    $("auth-view").hidden = true;
    $("app-view").hidden = false;

    await loadAll();
    setupRealtime();
  }

  async function loadAll() {
    const [sh, cl, pr, no, tk, me, ss, sn] = await Promise.all([
      sb.from("board_shops").select("*").order("sort_order", { ascending: true }),
      sb.from("board_clips").select("*").order("sort_order", { ascending: true }),
      sb.from("board_products").select("*").order("round", { ascending: false }).order("id", { ascending: true }),
      sb.from("board_notes").select("*").order("created_at", { ascending: true }),
      sb.from("board_talk").select("*").order("created_at", { ascending: true }),
      sb.from("board_meta").select("*"),
      sb.from("stats_shops").select("*").order("clicks", { ascending: false }),
      sb.from("stats_snapshots").select("*").order("at", { ascending: true }).limit(200),
    ]);
    S.shops = sh.data || [];
    S.clips = cl.data || [];
    S.products = pr.data || [];
    S.notes = no.data || [];
    S.talk = tk.data || [];
    S.meta = Object.fromEntries((me.data || []).map(x => [x.id, x.data || {}]));
    S.statsShops = ss.data || [];
    S.statsSnaps = sn.data || [];

    if (isAdmin()) await loadAdminData();
    renderHeader();
    renderCurrentTab();
  }

  async function loadAdminData() {
    const [mb, lg] = await Promise.all([
      sb.from("members").select("*").order("created_at", { ascending: true }),
      sb.from("activity_log").select("*").order("id", { ascending: false }).limit(50),
    ]);
    S.members = mb.data || [];
    S.logs = lg.data || [];
  }

  function setupRealtime() {
    if (S.rtChannel) sb.removeChannel(S.rtChannel);
    const reloadDebounced = (() => {
      let t = null;
      return () => { clearTimeout(t); t = setTimeout(loadAll, 500); };
    })();
    S.rtChannel = sb.channel("vk-shops-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "board_shops" }, reloadDebounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "board_clips" }, reloadDebounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "board_products" }, reloadDebounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "board_notes" }, reloadDebounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "board_talk" }, reloadDebounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "board_meta" }, reloadDebounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "activity_log" }, reloadDebounced)
      .subscribe();
  }

  function renderHeader() {
    $("cnt-shops").textContent = S.shops.length;
    $("cnt-clips").textContent = S.clips.length;
    $("cnt-products").textContent = S.products.length;
    $("cnt-talk").textContent = S.talk.length;

    const sl = S.meta.slots;
    if (sl && sl.groups) {
      const parts = Object.entries(sl.groups).map(([g, n]) => `${g} <b>${n}</b>`);
      $("slots-bar").innerHTML = `Свободные места: ${parts.join(" · ")}`;
    } else {
      $("slots-bar").textContent = "Свободные места: нет данных";
    }
  }

  // Навигация по вкладкам
  $("main-tabs").onclick = e => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    S.tab = btn.dataset.tab;
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".tab-sec").forEach(sec => { sec.hidden = sec.id !== `sec-${S.tab}`; });
    renderCurrentTab();
  };

  function renderCurrentTab() {
    if (S.tab === "shops") renderShops();
    else if (S.tab === "clips") renderClips();
    else if (S.tab === "products") renderProducts();
    else if (S.tab === "talk") renderTalk();
    else if (S.tab === "stats") renderStats();
    else if (S.tab === "access") renderAccess();
  }

  // Загрузка файла в Storage
  async function uploadMedia(file, prefix) {
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${prefix}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await sb.storage.from("board-media").upload(path, file, { upsert: true });
    if (error) throw error;
    const { data } = sb.storage.from("board-media").getPublicUrl(path);
    return data.publicUrl;
  }

  async function addNote(shopId, target, body, assetUrl = null) {
    const id = "n_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    const { error } = await sb.from("board_notes").insert({
      id, shop_id: shopId, target, body, asset_url: assetUrl,
      by_name: S.me.display_name, by_user: S.me.user_id, done: false,
    });
    if (error) throw error;
    toast("Пожелание сохранено");
  }

  // ==================== 1. ШОПСЫ ====================
  const SHOP_ST = { review: ["На проверке", "pill-mute"], changes: ["Нужны правки", "pill-warn"], approved: ["Да, подавать", "pill-ok"], submitted: ["Подано", "pill-ok"] };

  $("shop-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.shopFilter = c.dataset.f;
    $("shop-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderShops();
  };
  $("shop-search").oninput = e => { S.shopSearch = e.target.value.trim().toLowerCase(); renderShops(); };

  function renderShops() {
    const list = S.shops.filter(s => {
      if (S.shopFilter !== "all" && s.status !== S.shopFilter) return false;
      if (S.shopSearch && !`${s.n} ${s.product} ${s.group_name} ${s.text}`.toLowerCase().includes(S.shopSearch)) return false;
      return true;
    });
    const el = $("shops-list");
    if (!list.length) { el.innerHTML = `<div class="card muted">Шопсов по фильтру не найдено.</div>`; return; }

    el.innerHTML = list.map(s => {
      const [stLabel, stCls] = SHOP_ST[s.status] || [s.status, "pill-mute"];
      const notes = S.notes.filter(n => n.shop_id === s.id);
      const photos = Array.isArray(s.photos) ? s.photos : [];
      return `
        <article class="card" data-shop="${esc(s.id)}">
          <div class="row-between">
            <div class="row-gap">
              <strong>№${esc(s.n)} · ${esc(s.product)}</strong>
              <span class="pill pill-mute">${esc(s.group_name)}</span>
              ${s.price ? `<span class="muted">${esc(s.price)}</span>` : ""}
              ${s.batch ? `<span class="muted">${esc(s.batch)}</span>` : ""}
            </div>
            <span class="pill ${stCls}">${stLabel}</span>
          </div>
          ${s.hook ? `<div class="muted" style="margin-top:6px">Хук: ${esc(s.hook)}</div>` : ""}

          <div class="photos-row">
            ${photos.map((u, idx) => `
              <div class="photo-box">
                <img src="${esc(u)}" data-zoom="1" loading="lazy" alt="Фото ${idx + 1}" />
                <div class="row-between">
                  <span class="muted">Фото ${idx + 1}</span>
                  ${canEdit() ? `<label class="btn btn-ghost btn-sm" style="cursor:pointer">Заменить<input type="file" accept="image/*" hidden data-upload-photo="${esc(s.id)}" data-idx="${idx + 1}" /></label>` : ""}
                </div>
              </div>
            `).join("")}
          </div>

          <label class="field">
            <span>Текст шопса (${(s.text || "").length} зн.)</span>
            <textarea rows="5" data-shop-text="${esc(s.id)}" ${canEdit() ? "" : "readonly"}>${esc(s.text)}</textarea>
          </label>

          ${canEdit() ? `
            <div class="row-gap" style="margin-top:10px">
              <button class="btn btn-primary btn-sm" data-save-shop="${esc(s.id)}">Сохранить текст</button>
              <button class="btn btn-ok btn-sm" data-shop-st="${esc(s.id)}" data-val="approved">Да, подавать</button>
              <button class="btn btn-warn btn-sm" data-shop-st="${esc(s.id)}" data-val="changes">Нужны правки</button>
              <button class="btn btn-ghost btn-sm" data-shop-st="${esc(s.id)}" data-val="review">На проверке</button>
            </div>
          ` : ""}

          <div class="notes-box">
            ${notes.map(n => `
              <div class="note-item ${n.done ? "done" : ""} ${n.by_name === "AI-агент" ? "agent" : ""}">
                <div class="row-between">
                  <strong>${esc(n.by_name || "Участник")} · ${esc(n.target)}</strong>
                  <span class="muted">${fmtDt(n.created_at)} ${n.done ? "· учтено" : ""}</span>
                </div>
                <div>${esc(n.body)}</div>
                ${n.asset_url ? `<img src="${esc(n.asset_url)}" data-zoom="1" style="max-height:110px;border-radius:6px;margin-top:6px" />` : ""}
              </div>
            `).join("")}
            ${canEdit() ? `
              <div class="row-gap" style="margin-top:4px">
                <input type="text" placeholder="Написать пожелание или правку агенту…" data-note-in="${esc(s.id)}" style="flex:1" />
                <button class="btn btn-ghost btn-sm" data-note-send="${esc(s.id)}">Отправить правку</button>
              </div>
            ` : ""}
          </div>
        </article>`;
    }).join("");
  }

  $("shops-list").onclick = async e => {
    const saveBtn = e.target.closest("[data-save-shop]");
    if (saveBtn) {
      const id = saveBtn.dataset.saveShop;
      const text = document.querySelector(`[data-shop-text="${id}"]`).value.trim();
      saveBtn.disabled = true;
      const { error } = await sb.from("board_shops").update({ text, updated_by: S.me.display_name, updated_at: new Date().toISOString() }).eq("id", id);
      saveBtn.disabled = false;
      if (error) toast("Ошибка: " + error.message); else toast("Текст шопса сохранён");
      return;
    }
    const stBtn = e.target.closest("[data-shop-st]");
    if (stBtn) {
      const id = stBtn.dataset.shopSt, status = stBtn.dataset.val;
      const { error } = await sb.from("board_shops").update({ status, status_by: S.me.display_name, status_at: new Date().toISOString() }).eq("id", id);
      if (error) toast("Ошибка: " + error.message); else toast("Статус обновлён");
      return;
    }
    const noteBtn = e.target.closest("[data-note-send]");
    if (noteBtn) {
      const id = noteBtn.dataset.noteSend;
      const inp = document.querySelector(`[data-note-in="${id}"]`);
      const body = inp.value.trim();
      if (!body) return;
      noteBtn.disabled = true;
      try { await addNote(id, "text", body); inp.value = ""; } catch (err) { toast(err.message); }
      noteBtn.disabled = false;
    }
  };

  $("shops-list").onchange = async e => {
    const inp = e.target.closest("[data-upload-photo]");
    if (!inp || !inp.files?.[0]) return;
    const shopId = inp.dataset.uploadPhoto, idx = inp.dataset.idx;
    toast("Загружаю фото…");
    try {
      const url = await uploadMedia(inp.files[0], `user-photos/${shopId}`);
      await addNote(shopId, `photo${idx}`, `Предлагаю заменить фото ${idx} на это`, url);
    } catch (err) { toast("Ошибка загрузки: " + err.message); }
    inp.value = "";
  };

  // ==================== 2. РОЛИКИ ====================
  const CLIP_ST = { new: ["Новый", "pill-mute"], yes: ["Да, делаем ролик", "pill-ok"], changes: ["Нужны правки", "pill-warn"], no: ["Не берём", "pill-bad"] };
  const VID_ST = { review: ["Видео на проверке", "pill-warn"], approved: ["Ролик ОК, подавать", "pill-ok"], changes: ["Правки к видео", "pill-bad"], submitted: ["Подан в AdBlogger", "pill-ok"] };

  $("clip-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.clipFilter = c.dataset.f;
    $("clip-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderClips();
  };
  $("clip-search").oninput = e => { S.clipSearch = e.target.value.trim().toLowerCase(); renderClips(); };
  $("add-clip-btn").onclick = () => { $("new-clip-box").hidden = !$("new-clip-box").hidden; };
  $("nc-cancel").onclick = () => { $("new-clip-box").hidden = true; };
  $("nc-save").onclick = async () => {
    const title = $("nc-title").value.trim(), script = $("nc-script").value.trim(), group_name = $("nc-group").value;
    if (!title || !script) { toast("Заполни название и сценарий"); return; }
    const id = "u" + Date.now().toString().slice(-5);
    const { error } = await sb.from("board_clips").insert({
      id, n: "Свой", sort_order: 999, title, short_name: title, group_name, script, original: script,
      status: "yes", own: true, updated_by: S.me.display_name, status_by: S.me.display_name, status_at: new Date().toISOString(),
    });
    if (error) toast("Ошибка: " + error.message);
    else { $("nc-title").value = ""; $("nc-script").value = ""; $("new-clip-box").hidden = true; toast("Ролик добавлен!"); }
  };

  function renderClips() {
    const list = S.clips.filter(c => {
      if (S.clipFilter === "new" && c.status !== "new") return false;
      if (S.clipFilter === "yes" && c.status !== "yes") return false;
      if (S.clipFilter === "video_review" && c.video_status !== "review") return false;
      if (S.clipFilter === "video_ok" && c.video_status !== "approved" && c.video_status !== "submitted") return false;
      if (S.clipSearch && !`${c.n} ${c.title} ${c.short_name} ${c.group_name} ${c.script}`.toLowerCase().includes(S.clipSearch)) return false;
      return true;
    });
    const el = $("clips-list");
    if (!list.length) { el.innerHTML = `<div class="card muted">Роликов по фильтру нет.</div>`; return; }

    el.innerHTML = list.map(c => {
      const [stL, stC] = CLIP_ST[c.status] || [c.status, "pill-mute"];
      const vst = c.video_status ? (VID_ST[c.video_status] || [c.video_status, "pill-mute"]) : null;
      const notes = S.notes.filter(n => n.shop_id === `clip:${c.id}`);
      return `
        <article class="card">
          <div class="row-between">
            <div class="row-gap">
              <strong>${esc(c.n)} · ${esc(c.title || c.short_name)}</strong>
              <span class="pill pill-mute">${esc(c.group_name)}</span>
              ${c.price ? `<span class="muted">${c.price} ₽ · ${c.rate || "?"}% · ост. ${c.stock ?? "?"}</span>` : ""}
              ${c.sku ? `<a href="https://www.ozon.ru/product/${esc(c.sku)}/" target="_blank" class="muted">Ozon ${esc(c.sku)}</a>` : ""}
            </div>
            <div class="row-gap">
              <span class="pill ${stC}">${stL}</span>
              ${vst ? `<span class="pill ${vst[1]}">${vst[0]}</span>` : ""}
            </div>
          </div>

          <div class="clip-layout">
            <div class="stack">
              <label class="field">
                <span>Сценарий озвучки (${(c.script || "").length} зн.)</span>
                <textarea rows="7" data-clip-script="${esc(c.id)}" ${canEdit() ? "" : "readonly"}>${esc(c.script)}</textarea>
              </label>
              ${canEdit() ? `
                <div class="row-gap">
                  <button class="btn btn-primary btn-sm" data-save-clip="${esc(c.id)}">Сохранить текст</button>
                  <button class="btn btn-ok btn-sm" data-clip-st="${esc(c.id)}" data-val="yes">Да, делаем ролик</button>
                  <button class="btn btn-warn btn-sm" data-clip-st="${esc(c.id)}" data-val="changes">Нужны правки</button>
                  <button class="btn btn-bad btn-sm" data-clip-st="${esc(c.id)}" data-val="no">Убрать</button>
                </div>
              ` : ""}
            </div>

            <div class="stack">
              ${c.video ? `
                <video class="clip-video" controls preload="metadata" src="${esc(c.video)}"></video>
                <div class="muted">Версия ${c.video_ver || 1} ${c.video_len ? "· " + esc(c.video_len) : ""}</div>
                ${canEdit() ? `
                  <div class="row-gap">
                    <button class="btn btn-ok btn-sm" data-clip-vst="${esc(c.id)}" data-val="approved">Ролик ок, подавать</button>
                    <button class="btn btn-warn btn-sm" data-clip-vst="${esc(c.id)}" data-val="changes">Правки к видео</button>
                  </div>
                ` : ""}
              ` : (c.img ? `<img src="${esc(c.img)}" data-zoom="1" style="width:100%;max-height:260px;object-fit:contain;background:var(--bg);border-radius:10px" />` : `<div class="muted">Видео ещё не собрано</div>`)}
            </div>
          </div>

          <div class="notes-box">
            ${notes.map(n => `
              <div class="note-item ${n.done ? "done" : ""} ${n.by_name === "AI-агент" ? "agent" : ""}">
                <div class="row-between"><strong>${esc(n.by_name || "Участник")} · ${esc(n.target)}</strong><span class="muted">${fmtDt(n.created_at)}</span></div>
                <div>${esc(n.body)}</div>
              </div>
            `).join("")}
            ${canEdit() ? `
              <div class="row-gap">
                <input type="text" placeholder="Правка к сценарию или видео…" data-cnote-in="${esc(c.id)}" style="flex:1" />
                <button class="btn btn-ghost btn-sm" data-cnote-send="${esc(c.id)}" data-target="${c.video ? "video" : "script"}">Отправить</button>
              </div>
            ` : ""}
          </div>
        </article>`;
    }).join("");
  }

  $("clips-list").onclick = async e => {
    const sv = e.target.closest("[data-save-clip]");
    if (sv) {
      const id = sv.dataset.saveClip;
      const script = document.querySelector(`[data-clip-script="${id}"]`).value.trim();
      sv.disabled = true;
      const { error } = await sb.from("board_clips").update({ script, updated_by: S.me.display_name, updated_at: new Date().toISOString() }).eq("id", id);
      sv.disabled = false;
      toast(error ? error.message : "Сценарий сохранён");
      return;
    }
    const cst = e.target.closest("[data-clip-st]");
    if (cst) {
      const id = cst.dataset.clipSt, status = cst.dataset.val;
      const { error } = await sb.from("board_clips").update({ status, status_by: S.me.display_name, status_at: new Date().toISOString() }).eq("id", id);
      toast(error ? error.message : "Статус ролика обновлён");
      return;
    }
    const vst = e.target.closest("[data-clip-vst]");
    if (vst) {
      const id = vst.dataset.clipVst, video_status = vst.dataset.val;
      const { error } = await sb.from("board_clips").update({ video_status, video_status_by: S.me.display_name, video_status_at: new Date().toISOString() }).eq("id", id);
      toast(error ? error.message : "Статус видео обновлён");
      return;
    }
    const nb = e.target.closest("[data-cnote-send]");
    if (nb) {
      const id = nb.dataset.cnoteSend, target = nb.dataset.target;
      const inp = document.querySelector(`[data-cnote-in="${id}"]`);
      const body = inp.value.trim(); if (!body) return;
      nb.disabled = true;
      try { await addNote(`clip:${id}`, target, body); inp.value = ""; } catch (err) { toast(err.message); }
      nb.disabled = false;
    }
  };

  // ==================== 3. ТОВАРЫ НА ВЫБОР ====================
  $("prod-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.prodFilter = c.dataset.f;
    $("prod-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderProducts();
  };
  $("prod-done-btn").onclick = async () => {
    const prev = S.meta.products || {};
    const { error } = await sb.from("board_meta").upsert({
      id: "products",
      data: { ...prev, done: true, by: S.me.display_name, at: Date.now() },
      updated_by: S.me.display_name, updated_at: new Date().toISOString(),
    });
    toast(error ? error.message : "Отправлено агенту: выбранные товары уходят в работу!");
  };

  function renderProducts() {
    $("prod-dir").textContent = (S.meta.products && S.meta.products.direction) ? `Подборка: ${S.meta.products.direction}` : "";
    const list = S.products.filter(p => S.prodFilter === "all" || p.status === S.prodFilter);
    $("products-grid").innerHTML = list.map(p => `
      <div class="prod-card ${esc(p.status)}">
        ${p.img ? `<img class="prod-img" src="${esc(p.img)}" data-zoom="1" loading="lazy" />` : ""}
        <div>
          <strong>${esc(p.short_name || p.name)}</strong>
          <div class="muted">${p.price ?? "?"} ₽ · ставка ${p.rate ?? "?"}% · ост. ${p.stock ?? "?"}</div>
          ${p.group_name ? `<div class="muted">Группа: ${esc(p.group_name)}</div>` : ""}
          ${p.idea ? `<div style="font-size:12.5px;margin-top:4px">${esc(p.idea)}</div>` : ""}
        </div>
        ${canEdit() ? `
          <div class="row-gap" style="margin-top:auto">
            <button class="btn ${p.status === "yes" ? "btn-ok" : "btn-ghost"} btn-sm" data-prod-st="${esc(p.id)}" data-val="yes">Да</button>
            <button class="btn ${p.status === "no" ? "btn-bad" : "btn-ghost"} btn-sm" data-prod-st="${esc(p.id)}" data-val="no">Нет</button>
          </div>
          <input type="text" placeholder="Комментарий…" value="${esc(p.comment || "")}" data-prod-cm="${esc(p.id)}" />
        ` : `<span class="pill pill-mute">${esc(p.status)}</span>`}
      </div>
    `).join("") || `<div class="card muted">Товаров нет</div>`;
  }

  $("products-grid").onclick = async e => {
    const b = e.target.closest("[data-prod-st]"); if (!b) return;
    const id = b.dataset.prodSt, status = b.dataset.val;
    const { error } = await sb.from("board_products").update({ status, status_by: S.me.display_name, status_at: new Date().toISOString() }).eq("id", id);
    toast(error ? error.message : `Товар отмечен: ${status === "yes" ? "Да" : "Нет"}`);
  };
  $("products-grid").onchange = async e => {
    const inp = e.target.closest("[data-prod-cm]"); if (!inp) return;
    await sb.from("board_products").update({ comment: inp.value.trim(), comment_by: S.me.display_name }).eq("id", inp.dataset.prodCm);
    toast("Комментарий сохранён");
  };

  // ==================== 4. ТЕМЫ И ЧАТ ====================
  function renderTalk() {
    $("talk-list").innerHTML = S.talk.map(m => `
      <div class="talk-msg ${m.by_name === "AI-агент" ? "agent" : ""}">
        <div class="row-between" style="margin-bottom:4px">
          <strong>${esc(m.by_name || "Участник")}</strong>
          <span class="muted">${fmtDt(m.created_at)}</span>
        </div>
        <div>${esc(m.body)}</div>
      </div>
    `).join("") || `<div class="muted">Сообщений пока нет</div>`;
    $("talk-form").hidden = !canEdit();
  }
  $("talk-form").onsubmit = async e => {
    e.preventDefault();
    const body = $("talk-input").value.trim(); if (!body) return;
    const id = "m_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    const { error } = await sb.from("board_talk").insert({ id, body, by_name: S.me.display_name, by_user: S.me.user_id });
    if (error) toast(error.message); else { $("talk-input").value = ""; toast("Сообщение отправлено"); }
  };

  // ==================== 5. СТАТИСТИКА ШОПСОВ ====================
  $("stats-refresh-btn").onclick = loadAll;
  document.querySelectorAll("[data-metric]").forEach(b => {
    b.onclick = () => {
      S.statsMetric = b.dataset.metric;
      document.querySelectorAll("[data-metric]").forEach(x => x.classList.toggle("active", x === b));
      drawTrend();
    };
  });
  $("stats-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.statsFilter = c.dataset.sf;
    $("stats-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderStatsTable();
  };
  $("stats-group-sel").onchange = e => { S.statsGroup = e.target.value; renderStatsTable(); };
  $("stats-search").oninput = e => { S.statsSearch = e.target.value.trim().toLowerCase(); renderStatsTable(); };

  function renderStats() {
    const pub = S.statsShops.filter(r => r.status === "Опубликован" || r.status === "Завершён");
    const last = S.statsSnaps.at(-1);
    const prev = S.statsSnaps.length > 1 ? S.statsSnaps.at(-2) : null;
    const dayAgo = last ? [...S.statsSnaps].reverse().find(s => new Date(last.at) - new Date(s.at) >= 20 * 36e5) || S.statsSnaps[0] : null;

    $("stats-updated").textContent = last ? `Последний срез #${S.statsSnaps.length}: ${fmtDt(last.at)}` : "Нет срезов";

    const clicks = pub.reduce((a, r) => a + r.clicks, 0);
    const views = pub.reduce((a, r) => a + (r.views || 0), 0);
    const orders = pub.reduce((a, r) => a + r.orders, 0);
    const bought = pub.reduce((a, r) => a + r.bought, 0);
    const forecast = pub.reduce((a, r) => a + r.forecast, 0);
    const earned = pub.reduce((a, r) => a + r.earned, 0);
    const totalMoney = forecast + earned;
    const dClicksDay = dayAgo ? clicks - dayAgo.total_clicks : 0;
    const dOrdersDay = dayAgo ? orders - dayAgo.total_orders : 0;
    const dClicksPrev = prev ? clicks - prev.total_clicks : 0;

    $("stats-kpis").innerHTML = `
      <div class="kpi">
        <span class="muted">Общий потенциал (факт + прогноз)</span>
        <span class="kpi-val">${fmt(totalMoney)} ₽</span>
        <span class="muted">после 8% АУСН ≈ <b style="color:var(--ok)">${fmt(Math.round(totalMoney * 0.92))} ₽</b></span>
      </div>
      <div class="kpi">
        <span class="muted">Прогноз / Получено</span>
        <span class="kpi-val">${fmt(forecast)} ₽</span>
        <span class="muted">выкуплено: <b>${fmt(earned)} ₽</b> (${bought} шт.)</span>
      </div>
      <div class="kpi">
        <span class="muted">Заказы</span>
        <span class="kpi-val">${fmt(orders)}</span>
        <span class="muted" style="color:var(--ok)">+${fmt(dOrdersDay)} за сутки · CTR клик→зак. ${clicks ? ((orders / clicks) * 100).toFixed(2) : 0}%</span>
      </div>
      <div class="kpi">
        <span class="muted">Клики и просмотры ВК</span>
        <span class="kpi-val">${fmt(clicks)}</span>
        <span class="muted">+${fmt(dClicksPrev)} с прошлого · +${fmt(dClicksDay)}/сут · ${fmt(views)} просм.</span>
      </div>
    `;

    drawTrend();

    // Группы
    const gm = {};
    for (const r of pub) {
      const g = gm[r.group_name] || (gm[r.group_name] = { g: r.group_name, cnt: 0, hits: 0, orders: 0, fc: 0, ea: 0 });
      g.cnt++; if (r.clicks >= 30) g.hits++; g.orders += r.orders; g.fc += r.forecast; g.ea += r.earned;
    }
    const gArr = Object.values(gm).sort((a, b) => (b.fc + b.ea) - (a.fc + a.ea));
    const maxM = Math.max(1, ...gArr.map(x => x.fc + x.ea));
    $("stats-groups").innerHTML = gArr.map(x => `
      <div class="bar-row">
        <div class="row-between">
          <span><b>${esc(x.g)}</b> <span class="muted">(${x.cnt} шт · ${x.hits} залёт · ${x.orders} зак.)</span></span>
          <span><b>${fmt(x.fc + x.ea)} ₽</b> <span class="muted">(${fmt(x.ea)} вык.)</span></span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(3, Math.round(((x.fc + x.ea) / maxM) * 100))}%"></div></div>
      </div>
    `).join("");

    // Очередь
    const q = S.statsShops.filter(r => r.status !== "Опубликован" && r.status !== "Завершён");
    $("stats-queue").innerHTML = q.map(r => `
      <div class="q-item">
        <div class="row-between"><b>${esc(r.group_name)} · ${esc(r.format)}</b><span class="pill ${r.status === "AOInRework" || r.status === "Отказ" ? "pill-bad" : r.status === "Запланирован" ? "pill-ok" : "pill-warn"}">${esc(r.status)}</span></div>
        <div style="margin-top:4px">${esc(r.product)}</div>
        <div class="muted">№${esc(r.n)} · ${r.price} ₽ · ${r.rate}%</div>
      </div>
    `).join("") || `<div class="muted">Очередь пуста</div>`;

    renderStatsTable();
  }

  function drawTrend() {
    const pts = S.statsSnaps.slice(-30);
    if (pts.length < 2) { $("stats-chart").innerHTML = `<div class="muted">Недостаточно срезов</div>`; return; }
    const key = S.statsMetric === "orders" ? "total_orders" : S.statsMetric === "clicks" ? "total_clicks" : "total_views";
    const vals = pts.map(p => Number(p[key] || 0));
    const minV = Math.min(...vals), maxV = Math.max(...vals), span = Math.max(1, maxV - minV);
    const W = 520, H = 190, pL = 52, pR = 16, pT = 16, pB = 26;
    const x = i => pL + (i / (pts.length - 1)) * (W - pL - pR);
    const y = v => pT + (1 - (v - minV) / span) * (H - pT - pB);
    const path = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(vals[i]).toFixed(1)}`).join(" ");
    const area = `${path} L${x(pts.length - 1).toFixed(1)},${H - pB} L${x(0).toFixed(1)},${H - pB} Z`;
    const dLab = iso => new Date(iso).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit" });
    const ticks = [minV, Math.round((minV + maxV) / 2), maxV];
    $("trend-sub").textContent = `Прирост за период: +${fmt(vals.at(-1) - vals[0])}`;
    $("stats-chart").innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">
        ${ticks.map(t => `
          <line x1="${pL}" y1="${y(t).toFixed(1)}" x2="${W - pR}" y2="${y(t).toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" />
          <text x="${pL - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" fill="var(--muted)" font-size="12">${t >= 10000 ? Math.round(t / 1000) + "к" : fmt(t)}</text>
        `).join("")}
        <path d="${area}" fill="var(--primary)" opacity="0.14" />
        <path d="${path}" fill="none" stroke="var(--primary)" stroke-width="2.5" />
        <circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(vals.at(-1)).toFixed(1)}" r="4.5" fill="var(--primary)" />
        <text x="${x(0)}" y="${H - 6}" fill="var(--muted)" font-size="12">${dLab(pts[0].at)}</text>
        <text x="${x(pts.length - 1)}" y="${H - 6}" text-anchor="end" fill="var(--muted)" font-size="12">${dLab(pts.at(-1).at)}</text>
      </svg>`;
  }

  function renderStatsTable() {
    const last = S.statsSnaps.at(-1);
    const dayAgo = last ? [...S.statsSnaps].reverse().find(s => new Date(last.at) - new Date(s.at) >= 20 * 36e5) || S.statsSnaps[0] : null;
    const dayMap = Object.fromEntries((dayAgo?.rows || []).map(r => [String(r.n), r.clicks || 0]));

    const rows = S.statsShops.filter(r => {
      if (r.status !== "Опубликован" && r.status !== "Завершён") return false;
      if (S.statsGroup !== "all" && r.group_name !== S.statsGroup) return false;
      if (S.statsFilter === "orders" && r.orders <= 0) return false;
      if (S.statsFilter === "hit" && r.clicks < 30) return false;
      if (S.statsFilter === "warm" && (r.clicks < 5 || r.clicks >= 30)) return false;
      if (S.statsSearch && !`${r.n} ${r.product} ${r.group_name}`.toLowerCase().includes(S.statsSearch)) return false;
      return true;
    });

    $("stats-tbody").innerHTML = rows.map(r => {
      const d = r.clicks - (dayMap[String(r.n)] || 0);
      return `
        <tr>
          <td>${r.pic_url ? `<img src="${esc(r.pic_url)}" data-zoom="1" loading="lazy" />` : "—"}</td>
          <td style="max-width:260px">
            ${r.url ? `<a href="${esc(r.url)}" target="_blank"><b>${esc(r.product)}</b></a>` : `<b>${esc(r.product)}</b>`}
            <div class="muted">${(r.published || "").slice(0, 10)} · ${r.price} ₽ · ${r.rate}%${r.days_left != null ? ` · ост. ${r.days_left} дн.` : ""}</div>
          </td>
          <td>${esc(r.group_name)}</td>
          <td class="muted">${esc(r.format)}</td>
          <td class="r">${fmt(r.views)}</td>
          <td class="r"><b>${fmt(r.clicks)}</b></td>
          <td class="r">${d > 0 ? `<span style="color:var(--ok);font-weight:600">+${fmt(d)}</span>` : "—"}</td>
          <td class="r">${r.orders > 0 ? `<b>${r.orders}</b>${r.bought ? `<div class="muted">вык. ${r.bought}</div>` : ""}` : "0"}</td>
          <td class="r">${r.forecast ? fmt(r.forecast) + " ₽" : "—"}</td>
          <td class="r" style="${r.earned ? "color:var(--ok);font-weight:600" : ""}">${r.earned ? fmt(r.earned) + " ₽" : "—"}</td>
        </tr>`;
    }).join("") || `<tr><td colspan="10" class="muted" style="text-align:center;padding:20px">Ничего не найдено</td></tr>`;
  }

  // ==================== 6. ДОСТУП И КЛИКИ (АДМИН) ====================
  $("am-gen").onclick = () => {
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let p = "Sh-";
    for (let i = 0; i < 8; i++) p += chars[Math.floor(Math.random() * chars.length)];
    $("am-pass").value = p;
  };

  async function callManageMembers(payload) {
    const { data: s } = await sb.auth.getSession();
    const r = await fetch(`${SUPABASE_URL}/functions/v1/manage-members`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${s.session.access_token}`,
      },
      body: JSON.stringify(payload),
    });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || "Ошибка сервера");
    return j;
  }

  $("add-member-form").onsubmit = async e => {
    e.preventDefault();
    const display_name = $("am-name").value.trim();
    const rawLogin = $("am-login").value.trim();
    const password = $("am-pass").value.trim();
    const role = $("am-role").value;
    $("am-result").hidden = true;
    try {
      await callManageMembers({ action: "create", display_name, email: rawLogin, password, role });
      const msg = `Готово! Отправь человеку:\nСсылка: ${location.origin + location.pathname}\nЛогин: ${rawLogin}\nПароль: ${password}\nРоль: ${roleLabel(role)}`;
      $("am-result").textContent = msg;
      $("am-result").hidden = false;
      $("am-name").value = ""; $("am-login").value = ""; $("am-pass").value = "";
      await loadAdminData();
      renderAccess();
      toast("Участник добавлен");
    } catch (err) { toast("Ошибка: " + err.message); }
  };

  $("refresh-log-btn").onclick = async () => { await loadAdminData(); renderAccess(); };

  function renderAccess() {
    $("members-list").innerHTML = S.members.filter(m => !m.is_agent).map(m => {
      const shortLogin = m.email.endsWith("@vk-shops.local") ? m.email.replace("@vk-shops.local", "") : m.email;
      const isMe = m.user_id === S.me.user_id;
      return `
        <div class="member-row">
          <div>
            <strong>${esc(m.display_name)}</strong> ${isMe ? `<span class="muted">(вы)</span>` : ""}
            <div class="muted">Логин: ${esc(shortLogin)}</div>
          </div>
          <div class="row-gap">
            <select class="input-sm" style="min-width:120px" data-mrole="${esc(m.user_id)}" ${isMe ? "disabled" : ""}>
              <option value="admin" ${m.role === "admin" ? "selected" : ""}>Админ</option>
              <option value="editor" ${m.role === "editor" ? "selected" : ""}>Редактор</option>
              <option value="viewer" ${m.role === "viewer" ? "selected" : ""}>Просмотр</option>
            </select>
            ${!isMe ? `<button class="btn btn-ghost btn-sm" data-mreset="${esc(m.user_id)}">Пароль</button>` : ""}
            ${!isMe ? `<button class="btn btn-bad btn-sm" data-mdel="${esc(m.user_id)}">Удалить</button>` : ""}
          </div>
        </div>`;
    }).join("");

    $("activity-list").innerHTML = S.logs.map(l => `
      <div class="log-row">
        <div>
          <b>${esc(l.actor_name)}</b> <span class="pill pill-mute">${esc(l.action)}</span>
          <span>${esc(l.summary)}</span>
        </div>
        <div class="muted">${fmtDt(l.created_at)} · ${l.processed ? "обработано" : "ждёт агента"}</div>
      </div>
    `).join("") || `<div class="muted">Кликов пока нет — все новые действия Кости появятся здесь мгновенно.</div>`;
  }

  $("members-list").onchange = async e => {
    const sel = e.target.closest("[data-mrole]"); if (!sel) return;
    try {
      await callManageMembers({ action: "update_role", user_id: sel.dataset.mrole, role: sel.value });
      toast("Роль обновлена");
      await loadAdminData(); renderAccess();
    } catch (err) { toast(err.message); }
  };
  $("members-list").onclick = async e => {
    const del = e.target.closest("[data-mdel]");
    if (del) {
      if (!confirm("Удалить доступ этого участника?")) return;
      try {
        await callManageMembers({ action: "delete", user_id: del.dataset.mdel });
        toast("Участник удалён");
        await loadAdminData(); renderAccess();
      } catch (err) { toast(err.message); }
      return;
    }
    const rst = e.target.closest("[data-mreset]");
    if (rst) {
      const np = prompt("Введите новый пароль (минимум 6 символов):");
      if (!np || np.length < 6) return;
      try {
        await callManageMembers({ action: "reset_password", user_id: rst.dataset.mreset, password: np });
        toast("Пароль обновлён");
      } catch (err) { toast(err.message); }
    }
  };

  // Автостарт
  sb.auth.getSession().then(({ data }) => initSession(data.session));
})();
