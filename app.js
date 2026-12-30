(() => {
  const SUPABASE_URL = "https://gfjxxuerehshiunveqnx.supabase.co";
  const SUPABASE_KEY = "sb_publishable_bnJI4x0bpn7_mIkfi9oirg_OyyAXzPy";
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const S = {
    session: null,
    me: null, // { user_id, email, display_name, role }
    shops: [],
    kshops: [],
    kFilter: "all",
    kSearch: "",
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
    statsMetric: "clicks",
    statsSortBy: "clicks",
    statsSortDir: "desc",
    liveOk: new Set(), // таблицы, изменения которых приходят сами
    drafts: {},        // то, что человек печатает и ещё не сохранил
    renderLater: false,
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isKostya = s => !!(s && s.extra && s.extra.owner === "kostya");
  // Метка «кто сейчас делает карточку»: extra.agent = claude | ag, extra.agent_task — что именно. Ставит tools/sb_agent.mjs
  const AGENTS = { claude: ["Claude", "pill-warn"], ag: ["Antigravity", "pill-ok"] };
  const agentPill = ex => {
    const a = AGENTS[ex && ex.agent];
    return a ? `<span class="pill ${a[1]}">Делает ${a[0]}${ex.agent_task ? `: ${esc(ex.agent_task)}` : ""}</span>` : "";
  };
  const fmt = n => (n == null ? "—" : Number(n).toLocaleString("ru-RU"));
  const fmtDt = iso => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " МСК";
  };
  const fmtDtShort = iso => {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  };
  const fmtDelta = (fromIso, toIso) => {
    if (!fromIso || !toIso) return "";
    const diffMin = Math.round((new Date(toIso) - new Date(fromIso)) / 60000);
    if (!isFinite(diffMin) || diffMin < 0) return "";
    if (diffMin < 60) return `+${diffMin}м`;
    const h = Math.floor(diffMin / 60), m = diffMin % 60;
    if (h < 48) return m ? `+${h}ч ${m}м` : `+${h}ч`;
    return `+${Math.round(h / 24)}д`;
  };
  const parseRuDate = str => {
    if (!str) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      const s = str.includes("T") ? str : str.replace(" ", "T") + (str.length <= 10 ? "T00:00:00+03:00" : ":00+03:00");
      const d = new Date(s);
      return isNaN(d.getTime()) ? null : d.toISOString();
    }
    return null;
  };
  const normGrp = g => {
    const s = String(g || "").toLowerCase();
    if (s.includes("дач")) return "Дача";
    if (s.includes("рит")) return "Рита";
    if (s.includes("там")) return "Тамара";
    if (s.includes("кух")) return "Кухня";
    if (s.includes("сов")) return "Советы";
    return s;
  };
  const findStatMatch = ({ appId, product, shortName, groupName, format }) => {
    if (appId) {
      const byId = S.statsShops.find(r => String(r.n) === String(appId));
      if (byId) return byId;
    }
    const g = normGrp(groupName);
    const needle = String(shortName || product || "").toLowerCase().replace(/[^а-яa-z0-9 ]/gi, " ").trim();
    const words = needle.split(/\s+/).filter(w => w.length >= 4).slice(0, 3);
    if (!words.length) return null;
    const cands = S.statsShops.filter(r => (!g || normGrp(r.group_name) === g) && (!format || r.format === format));
    let best = null, bestScore = 0;
    for (const r of cands) {
      const hay = String(r.product || "").toLowerCase();
      const score = words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
      if (score > bestScore && score >= Math.min(2, words.length)) { bestScore = score; best = r; }
    }
    return best;
  };
  const extractSubmissionFromNotes = notes => {
    for (let i = notes.length - 1; i >= 0; i--) {
      const b = String(notes[i].body || "");
      const m = b.match(/заявк[аеиу]?\s*№?\s*(\d{7,9})/i);
      if (m && /подал|подано|переподал|на модерации/i.test(b)) {
        return { appId: m[1], at: notes[i].created_at };
      }
    }
    return null;
  };
  const renderTimeline = steps => `
    <div class="tl-bar">
      ${steps.map(st => `
        <div class="tl-step ${st.cls || ""}">
          <div class="tl-lbl"><span>${esc(st.label)}</span>${st.delta ? `<span class="tl-delta">${esc(st.delta)}</span>` : ""}</div>
          <div class="tl-val">${st.val ? esc(st.val) : "—"}</div>
          ${st.sub ? `<div class="tl-sub">${esc(st.sub)}</div>` : ""}
        </div>
      `).join("")}
    </div>`;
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

  // ---- Связь: точка в шапке показывает, видит ли доска базу ----
  function setLive(ok, why = "") {
    const dot = $("rt-dot"); if (!dot) return;
    dot.classList.toggle("off", !ok);
    dot.title = !ok ? `Нет связи: ${why || "пробую ещё раз"}` : S.liveOk.size < LIVE_TABLES.length ? "Доска проверяет базу раз в 45 секунд" : "Доска обновляется сама";
  }

  // ---- Запись в базу. Если база ничего не изменила, это ошибка, а не «сохранено» ----
  async function writeRow(table, id, patch) {
    const { data, error } = await sb.from(table).update(patch).eq("id", id).select("id");
    if (error) throw new Error(/fetch/i.test(error.message) ? "нет связи, попробуй ещё раз" : error.message);
    if (!data || !data.length) throw new Error("запись не прошла, обнови страницу и войди заново");
  }

  // ---- Черновики: доска перерисовывается сама, а недописанное остаётся на месте ----
  const TEXT_FIELDS = {
    "data-k-text": { table: "board_shops", col: "text", list: () => S.kshops },
    "data-shop-text": { table: "board_shops", col: "text", list: () => S.shops },
    "data-clip-script": { table: "board_clips", col: "script", list: () => S.clips },
  };
  const DRAFT_ATTRS = ["data-tpl-in", ...Object.keys(TEXT_FIELDS), "data-k-note-in", "data-note-in", "data-cnote-in", "data-prod-cm"];
  const DRAFT_SEL = DRAFT_ATTRS.map(a => `[${a}]`).join(",");
  const DRAFT_STORE = "vk-shops-drafts";
  const lf = v => String(v ?? "").replace(/\r\n?/g, "\n");
  const draftKey = el => { const a = DRAFT_ATTRS.find(x => el.hasAttribute && el.hasAttribute(x)); return a ? `[${a}="${el.getAttribute(a)}"]` : ""; };
  const saveDrafts = () => { try { localStorage.setItem(DRAFT_STORE, JSON.stringify(S.drafts)); } catch (e) { /* память браузера закрыта */ } };
  function dropDraft(el) { const k = draftKey(el); if (k && k in S.drafts) { delete S.drafts[k]; saveDrafts(); } }
  document.addEventListener("input", e => {
    const k = draftKey(e.target); if (!k) return;
    if (lf(e.target.value) === lf(e.target.defaultValue)) delete S.drafts[k];
    else S.drafts[k] = { v: e.target.value, base: lf(e.target.defaultValue) };
    saveDrafts();
  });
  // После перезагрузки страницы возвращаем только то, что писалось поверх нынешнего текста
  function restoreStoredDrafts() {
    try { S.drafts = JSON.parse(localStorage.getItem(DRAFT_STORE) || "{}") || {}; } catch (e) { S.drafts = {}; }
    const txt = {};
    for (const [attr, f] of Object.entries(TEXT_FIELDS)) for (const r of f.list()) txt[`[${attr}="${r.id}"]`] = lf(r[f.col]);
    for (const k of Object.keys(S.drafts)) if (k in txt && txt[k] !== S.drafts[k].base) delete S.drafts[k];
    saveDrafts();
  }
  function keepDrafts(render) {
    const a = document.activeElement, ak = a && draftKey(a);
    const focus = ak ? { k: ak, s: a.selectionStart, e: a.selectionEnd, top: a.scrollTop } : null;
    const vids = [...document.querySelectorAll("video")].filter(v => v.currentTime > 0).map(v => [v.getAttribute("src"), v.currentTime]);
    render();
    for (const [k, d] of Object.entries(S.drafts)) { const el = document.querySelector(k); if (el) el.value = d.v; }
    if (focus) {
      const el = document.querySelector(focus.k);
      if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); try { el.setSelectionRange(focus.s, focus.e); } catch (e) { /* поле без курсора */ } el.scrollTop = focus.top; }
    }
    for (const [src, t] of vids) {
      const v = [...document.querySelectorAll("video")].find(x => x.getAttribute("src") === src);
      if (v && v.currentTime === 0) { if (v.readyState > 0) v.currentTime = t; else v.addEventListener("loadedmetadata", () => { v.currentTime = t; }, { once: true }); }
    }
  }
  // Пока человек печатает или смотрит ролик, доска у него под руками не перерисовывается
  const videoPlaying = () => [...document.querySelectorAll("video")].some(v => !v.paused && !v.ended);
  const typing = () => { const a = document.activeElement, k = a && draftKey(a); return !!k && (k in S.drafts || a.tagName === "TEXTAREA"); };
  const busy = () => videoPlaying() || typing();
  const renderPending = () => { if (S.renderLater && !busy()) { S.renderLater = false; renderHeader(); renderCurrentTab(); } };
  for (const ev of ["pause", "ended"]) document.addEventListener(ev, () => setTimeout(renderPending, 300), true);
  document.addEventListener("focusout", () => setTimeout(renderPending, 600)); // пауза, чтобы не съесть нажатие на кнопку

  // Сохранить текст карточки. loud = человек сам нажал «Сохранить»
  async function saveText(el, loud = false) {
    const attr = Object.keys(TEXT_FIELDS).find(a => el && el.hasAttribute(a));
    if (!attr || !canEdit()) return true;
    const f = TEXT_FIELDS[attr], id = el.getAttribute(attr), cur = f.list().find(x => x.id === id);
    if (!cur) return true;
    const text = el.value.trim();
    if (lf(text) === lf(cur[f.col]).trim()) { dropDraft(el); if (loud) toast("Текст уже сохранён"); return true; }
    if (!text && !loud) return true; // случайно стёртое само не сохраняется
    const was = cur[f.col];
    cur[f.col] = text;
    try { await writeRow(f.table, id, { [f.col]: text, updated_by: S.me.display_name, updated_at: new Date().toISOString() }); }
    catch (err) { cur[f.col] = was; toast(`Текст не сохранился: ${err.message}. Он остался на экране`); return false; }
    const now = document.querySelector(draftKey(el));
    if (!now || now.value.trim() === text) dropDraft(el);
    toast("Текст сохранён");
    return true;
  }
  // Ушёл из поля: текст сохраняется сам. Свернул браузер: тоже
  document.addEventListener("change", e => { if (e.target.matches && e.target.matches(Object.keys(TEXT_FIELDS).map(a => `[${a}]`).join(","))) saveText(e.target); });
  const saveAllTexts = () => { for (const k of Object.keys(S.drafts)) { const el = document.querySelector(k); if (el) saveText(el); } };
  // Перед любой кнопкой карточки: сохранить её текст и отправить дописанную, но не отправленную правку
  async function flushCard(id, textAttr, noteAttr, noteShop, noteTarget) {
    const ta = document.querySelector(`[${textAttr}="${id}"]`);
    if (ta && !(await saveText(ta))) throw new Error("сначала не сохранился текст, нажми ещё раз");
    const inp = document.querySelector(`[${noteAttr}="${id}"]`), body = inp ? inp.value.trim() : "";
    if (body) { await addNote(noteShop, noteTarget, body); inp.value = ""; dropDraft(inp); }
  }
  // Enter в строке правки отправляет её
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.isComposing || !e.target.matches || !e.target.matches("[data-k-note-in],[data-note-in],[data-cnote-in]")) return;
    e.preventDefault();
    const b = e.target.parentElement.querySelector("button"); if (b) b.click();
  });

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
    sb.removeAllChannels(); S.liveOk.clear();
    await sb.auth.signOut();
    S.session = null; S.me = null;
    $("app-view").hidden = true;
    $("auth-view").hidden = false;
  };

  async function initSession(session) {
    if (!session) {
      $("app-view").hidden = true;
      $("auth-view").hidden = false;
      $("login-err").hidden = true;
      return;
    }
    S.session = session;
    const { data: member, error } = await sb.from("members").select("*").eq("user_id", session.user.id).maybeSingle();
    if (error) { waitForNet(); return; }
    if (!member) {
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
    $("login-err").hidden = true;
    $("app-view").hidden = false;

    await loadAll(true);
    setupRealtime();
  }
  // Нет интернета при открытии: ждём и пробуем снова, пароль заново не спрашиваем
  function waitForNet() {
    $("app-view").hidden = true;
    $("auth-view").hidden = false;
    $("login-err").textContent = "Нет связи с доской, пробую ещё раз. Входить заново не нужно.";
    $("login-err").hidden = false;
    setTimeout(start, 4000);
  }

  // В старых карточках вместо имени остался код с прежней доски
  const OLD_IDS = { u_DfrTVxWCfJsCUlerM1UpPg: "Костя" };
  const noCodes = rows => rows.map(r => { ["status_by", "video_status_by"].forEach(k => { if (/^u_/.test(r[k] || "")) r[k] = OLD_IDS[r[k]] || ""; }); return r; });
  // Каждая таблица загружается отдельно: изменилась одна, её одну и перечитываем
  const LOADERS = {
    board_shops: [() => sb.from("board_shops").select("*").order("sort_order", { ascending: true }), d => { S.kshops = d.filter(isKostya); S.shops = d.filter(s => !isKostya(s)); }],
    board_clips: [() => sb.from("board_clips").select("*").order("sort_order", { ascending: true }), d => { S.clips = noCodes(d); }],
    board_products: [() => sb.from("board_products").select("*").order("round", { ascending: false }).order("id", { ascending: true }), d => { S.products = noCodes(d); }],
    board_notes: [() => sb.from("board_notes").select("*").order("created_at", { ascending: true }), d => { S.notes = d; }],
    board_talk: [() => sb.from("board_talk").select("*").order("created_at", { ascending: true }), d => { S.talk = d; }],
    board_meta: [() => sb.from("board_meta").select("*"), d => { S.meta = Object.fromEntries(d.map(x => [x.id, x.data || {}])); }],
    stats_shops: [() => sb.from("stats_shops").select("*").order("clicks", { ascending: false }), d => { S.statsShops = d; }],
    stats_snapshots: [() => sb.from("stats_snapshots").select("*").order("at", { ascending: false }).limit(200), d => { S.statsSnaps = d.reverse(); }], // последние 200, по порядку
  };
  let retryTimer = null;
  const turns = {}, seen = {}, retry = { tables: new Set(), first: false };
  async function loadAll(first = false, only = null) {
    const names = Object.keys(LOADERS).filter(t => !only || only.includes(t));
    const mine = names.map(t => (turns[t] = (turns[t] || 0) + 1));
    const res = await Promise.all(names.map(t => LOADERS[t][0]()));
    const bad = res.find(r => r.error), shops = res[names.indexOf("board_shops")];
    if (bad || (shops && !(shops.data || []).length)) { // связь пропала: оставляем то, что было на экране
      setLive(false, bad ? bad.error.message : "база не отдала карточки");
      (only || [...names, "activity_log"]).forEach(t => retry.tables.add(t));
      retry.first = retry.first || first;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        const tables = [...retry.tables], was = retry.first;
        retry.tables.clear(); retry.first = false;
        loadAll(was, tables);
      }, 5000);
      return;
    }
    setLive(true);
    let changed = first;
    names.forEach((t, k) => {
      if (turns[t] !== mine[k]) return; // опоздавший старый ответ не затирает новый
      const raw = JSON.stringify(res[k].data || []);
      if (raw === seen[t]) return; // в базе всё то же: экран не трогаем
      seen[t] = raw; changed = true;
      LOADERS[t][1](res[k].data || []);
    });
    if (first) restoreStoredDrafts();
    if (isAdmin() && (!only || only.includes("activity_log"))) { await loadAdminData(); changed = changed || S.tab === "access"; }
    if (!changed) return;
    renderHeader();
    if (!first && busy()) { S.renderLater = true; return; }
    renderCurrentTab();
  }

  async function loadAdminData() {
    const [mb, lg] = await Promise.all([
      sb.from("members").select("*").order("created_at", { ascending: true }),
      sb.from("activity_log").select("id,created_at,actor_name,action,summary,processed").order("id", { ascending: false }).limit(50),
    ]);
    if (mb.data) S.members = mb.data;
    if (lg.data) S.logs = lg.data;
  }

  // Живое обновление. У каждой таблицы свой канал: если одну база не отдаёт, остальные работают
  const LIVE_TABLES = ["board_shops", "board_clips", "board_products", "board_notes", "board_talk", "board_meta", "activity_log"];
  async function setupRealtime() {
    if (sb.getChannels().length) await sb.removeAllChannels(); // пустой вызов закрыл бы новое соединение
    let t = null;
    const dirty = new Set();
    const reload = tables => { tables.forEach(x => dirty.add(x)); clearTimeout(t); t = setTimeout(() => { const l = [...dirty]; dirty.clear(); loadAll(false, l); }, 500); };
    // Сразу после входа и раз в час база подписывает страницу заново. Что изменилось за эти секунды, она не присылает: догружаем сами
    let c = null;
    const catchUp = () => { clearTimeout(c); c = setTimeout(() => reload(LIVE_TABLES), 1500); };
    for (const table of LIVE_TABLES) {
      sb.channel(`live-${table}`)
        .on("postgres_changes", { event: "*", schema: "public", table }, () => reload([table]))
        .on("system", {}, m => { if (m.status === "ok") { S.liveOk.add(table); catchUp(); } else S.liveOk.delete(table); setLive(true); })
        .subscribe(st => {
          if (st === "SUBSCRIBED") return;
          S.liveOk.delete(table); setLive(false, "переподключаюсь");
        });
    }
  }
  // Если база не присылает изменения сама, раз в 45 секунд спрашиваем её
  setInterval(() => { if (S.me && !document.hidden && S.liveOk.size < LIVE_TABLES.length) loadAll(false, LIVE_TABLES); }, 45_000);
  // Статистику база вживую не отдаёт: раз в минуту смотрим, нет ли свежего снимка
  const lastSnap = () => (S.statsSnaps.length ? S.statsSnaps[S.statsSnaps.length - 1].at : "");
  async function checkStats() {
    if (!S.me || document.hidden) return;
    if (!S.statsSnaps.length) return loadAll(false, ["stats_shops", "stats_snapshots"]);
    const { data } = await sb.from("stats_snapshots").select("*").gt("at", lastSnap()).order("at", { ascending: true });
    const fresh = (data || []).filter(x => !S.statsSnaps.some(y => y.id === x.id));
    if (!fresh.length) return;
    S.statsSnaps = [...S.statsSnaps, ...fresh].slice(-200);
    delete seen.stats_shops; // снимок новый: показать в любом случае
    await loadAll(false, ["stats_shops"]);
  }
  setInterval(checkStats, 60_000);

  function renderHeader() {
    $("cnt-shops").textContent = S.shops.length;
    if ($("cnt-kostya")) $("cnt-kostya").textContent = S.kshops.filter(s => kState(s) === "review").length || ""; // только те, что ждут проверки Кости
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
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b === btn));
    openTab(btn.dataset.tab === "vlad" ? S.vlad || "shops" : btn.dataset.tab);
  };
  // «Влад» собирает посты и ролики: внутри те же разделы, сверху переключатель
  function openTab(tab) {
    S.tab = tab;
    const vlad = tab === "shops" || tab === "clips";
    if (vlad) S.vlad = tab;
    $("vlad-switch").hidden = !vlad;
    $("vlad-switch").querySelectorAll(".chip").forEach(b => b.classList.toggle("active", b.dataset.v === tab));
    document.querySelectorAll(".tab-sec").forEach(sec => { sec.hidden = sec.id !== `sec-${tab}`; });
    renderCurrentTab();
  }
  $("vlad-switch").onclick = e => { const b = e.target.closest(".chip"); if (b) openTab(b.dataset.v); };

  function renderCurrentTab() { keepDrafts(renderTab); }
  function renderTab() {
    if (S.tab === "shops") renderShops();
    else if (S.tab === "kostya") renderKostya();
    else if (S.tab === "clips") renderClips();
    else if (S.tab === "products") renderProducts();
    else if (S.tab === "talk") renderTalk();
    else if (S.tab === "stats") renderStats();
    else if (S.tab === "analytics") renderAnalytics();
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

  // ==================== АНАЛИТИКА ====================
  const MEDIA = "https://gfjxxuerehshiunveqnx.supabase.co/storage/v1/object/public/board-media/";
  const TEMPLATES = [
    ["course", "Формула курса", "История с конфликтом. Люди останавливаются ради странной ситуации, чужой ошибки или спора, а товар появляется как развязка. Крючок: первое фото и первые две строки.", []],
    ["calm", "Спокойный отзыв", "Чему курс учит с конца ноября, когда модерация стала строже. Пишем как подруге, без придуманной байки. Острые истории идут в обычные посты группы.", []],
    ["real", "Сколько на самом деле", "Живые сцены и цифра, которую человек не ждал. Подходит для авто, дачи и дома.", [["Присадка: ванна бензина", "clips_2712/c117.mp4"], ["Лопата: три тонны снега", "clips_2712/c119_v2.mp4"]]],
    ["eat", "Сколько нужно съесть", "Эталон: мандарины. Сколько еды надо на дневную норму витамина, сколько выйдет за месяц, потом баночка и цена за день.", [["Мандарины", "kostya/k10_v2.mp4"]]],
    ["carousel", "Карусель из ролика", "Те же картинки и тот же текст, что в ролике, только постом. Подаём после того, как одобрили ролик.", []],
    ["reviews", "Видеоотзывы", "Кадры покупателей, голос и крупные подписи. Хорошо для щёток, лопат и всего, что видно в деле.", [["Насос против колеса", "clips_2612/c104.mp4"], ["Калитку рано красить", "clips_rev2512/c69_v2.mp4"]]],
    ["info", "Инфографика", "Крупные цифры и неожиданное сравнение, которое двигается на экране.", [["Сугроб весит как корова", "clips_inf2612/c82_v1.mp4"], ["Стекло пятнадцать часов", "clips_inf2612/c83_v1.mp4"]]],
    ["stock", "Здоровье со стоков", "Красивые готовые кадры, один факт про здоровье и графика поверх.", [["25 граммов металла", "clips_stock2412/c62_v1.mp4"], ["Солнца меньше суток", "clips_stock2412/c61_v1.mp4"]]],
    ["cartoon", "Мультик", "Нарисованная история, товар появляется в развязке.", [["Подошва в сугробе", "clips_zima2512/c64_v1.mp4"], ["Кто украл Мону Лизу", "templates/mona.mp4"]]],
    ["poster", "Живой плакат", "Вырезанные фото и крупные слова ровно за голосом.", [["Продал башню", "templates/bashnya.mp4"]]],
    ["hero", "Ролик с персонажем", "Один герой на всю серию, например баба Нюра.", [["Баба Нюра и ледоступы", "clips_nyura/c37_v1.mp4"]]],
    ["three", "Три способа", "Два способа с ошибкой, третий правильный.", [["Пыль в решётках", "board/116777966d8691f7addb9f4d21d4f248.mp4"]]],
  ];
  // Формула по шагам. «Зачем это тебе» всегда стоит перед товаром (Влад и Костя, 28.12.2026)
  const FORMULA = {
      "course": ["Странная ситуация: первая строка и первое фото без товара", "Интрига: что тут происходит", "Боль, ошибка или конфликт", "Неожиданное решение, часто от другого человека", "Проверка: попробовали", "Понятный результат", "Зачем это тебе (добавили Влад и Костя 28.12)", "Товар и ссылка", "Финальная фраза с улыбкой, без вопроса"],
      "calm": ["Товар на первом фото: в руках или в деле", "Для чего купили, одной фразой", "Что понравилось, две или три детали", "Зачем это тебе (добавили Влад и Костя 28.12)", "Заказывала здесь: ссылка"],
      "real": [
          "Удивляем цифрой",
          "Переводим в понятное: ванна, ведро, грузовик",
          "Бесплатный совет",
          "Зачем это тебе: сколько теряешь в деньгах или силах",
          "Товар крупно",
          "Цена и ссылка"
      ],
      "eat": [
          "Цифра: сколько еды нужно на день",
          "Гора за месяц и шутка",
          "Где этого больше в обычной еде",
          "Зачем это тебе: для чего вещество нужно телу",
          "Баночка и на сколько её хватит",
          "Цена за день, пометка БАД, ссылка"
      ],
      "carousel": [
          "Цифра из ролика, она цепляет",
          "Гора еды или понятное сравнение",
          "Где взять без покупки",
          "Зачем это тебе",
          "Товар крупно, всегда последний"
      ],
      "reviews": [
          "Узнаваемая неприятность",
          "Почему так бывает",
          "Что помогает без покупки",
          "Зачем это тебе",
          "Товар в деле, кадры покупателей",
          "Цена и ссылка"
      ],
      "info": [
          "Неожиданное сравнение крупно",
          "Сравнение двигается и растёт",
          "Причина простыми словами",
          "Зачем это тебе",
          "Товар и цена",
          "Ссылка"
      ],
      "stock": [
          "Факт или загадка про тело",
          "Доказательство на предмете",
          "Сколько нужно в день",
          "Зачем это тебе",
          "Товар",
          "Возврат к началу и ссылка"
      ],
      "cartoon": [
          "Герой попал в историю",
          "Становится хуже и смешнее",
          "Неожиданный помощник",
          "Зачем это герою, а значит и тебе",
          "Товар в развязке",
          "Шутка и ссылка"
      ],
      "poster": [
          "Имя или дата, которая цепляет",
          "Кто и что натворил",
          "Поворот",
          "Развязка с шуткой"
      ],
      "hero": [
          "Герой ворчит на знакомую беду",
          "Пробует по-своему, не выходит",
          "Объясняет, почему",
          "Зачем это тебе",
          "Показывает товар",
          "Фирменная фраза и ссылка"
      ],
      "three": [
          "Первый способ и чем он вреден",
          "Второй способ и сколько он стоит",
          "Зачем делать правильно",
          "Третий способ, товар",
          "Цена и ссылка"
      ]
  };
  // Порядок важен: первое совпадение и есть тема
  const THEMES = [
    ["Питомцы", /кош|кота(?![а-яё])|собак|питомц|для лап|мататаби/i],
    ["Авто", /авто|машин(?!ы? для стир)|дворник|стекл[оа]? (?:и|автом)|стекол|стёкол|лобов|бескамерн|руль|антидождь|размораживатель|аккумулятора|буксиров|аварийн|жидкий ключ|стеклоомыв|ржавчин|ELM327|DETAIL|термоодеяло|багажн|удаление саморез|телефона в/i],
    ["Здоровье", /витамин|магни(?:й|ев)|омега|коллаген|глюкозамин|пластырь|спасатель|венотоник|мака перу|таблетниц|похмель|грелк[аи]|бишофит|маска для сна/i],
    ["Красота и уход", /крем|патчи|скраб|шампунь|духи|маск|волос|бальзам|дезодорант|алунит|косметик|зубная паста|lifting|локон|сорочка|украшен/i],
    ["Праздник и подарки", /новогод|новый год|подар|гирлянд|елка|ёлк|елочн|свеча|копилк|открыт|костюм|плакат|табличк|love is|прикол|ручка-шпион|очки с носом|игра|карта желаний|антистресс|ночник|книжка|шоколадн|праздничный/i],
    ["Обувь и одежда", /обув|ледоступ|носки|одежд|задник|моли|кожа/i],
    ["Дом и кухня", /./],
  ];
  const themeOf = p => {
    // «очиститель стиральных машин» и «силиконовая смазка» не авто, если нет слова «авто»
    if (/стиральн/i.test(p)) return "Дом и кухня";
    if (/магнит/i.test(p) && !/авто|стекл|телефон/i.test(p)) return "Дом и кухня";
    return THEMES.find(([, re]) => re.test(p))[0];
  };
  const tplNotes = k => S.notes.filter(n => n.shop_id === `tpl:${k}`).sort((a, b) => String(a.created_at || a.id).localeCompare(String(b.created_at || b.id)));

  // Примеры постов: текст и фото; крючки из базы курса
  const EXAMPLES = {"course": {"title": "Пример: пост про размораживатель замков", "text": "Сегодня мой сосед дядя Ваня за одно утро спас во дворе три машины, и все три хозяина уже собирались лить в замок кипяток.\n\nПосле оттепели ударил мороз, и личинки замков встали по всему двору. Кипяток помогает минут на пять. Потом вода замерзает внутри, и замок умирает совсем. Новая личинка с работой выходит тысячи на три.\n\nДядя Ваня достал из кармана маленький флакон: https://ozon.ru/product/292409225\n\nУ флакона тонкий носик. Дядя Ваня вставил его в скважину и нажал два раза. Через минуту ключ провернулся. Внутри остаётся силиконовая смазка, и вода туда больше не попадает.\n\nФлакон стоит 246 рублей. Он лежит у дяди Вани в кармане куртки, потому что в бардачке закрытой машины от него мало толку. Соседи теперь стучат к нему в гараж раньше, чем звонят жене.", "photos": ["board/afc49bcc8f38592b8ca482c64b110980.jpg", "board/1f8dd01c0d982b2cf9e14041eaa97880.jpg", "board/60af54ef4890b7cecc46471103818612.jpg"]}, "carousel": {"title": "Пример: гречка, К54", "photos": ["kostya/k54_1.jpg", "kostya/k54_2.jpg", "kostya/k54_3.jpg", "kostya/k54_4.jpg", "kostya/k54_5.jpg"]}};
  const HOOKS = [["Интрига", "Кент сел ко мне ночью и первым делом спросил, вижу ли я вообще что-нибудь через это стекло"], ["Конфликт", "Муж неделю доказывал, что фары нормальные. Потом мужик на светофоре спросил, включены ли они"], ["Удивление", "Ночью проснулся от странного шороха. Оказалось, свекровь повернулась ко мне пятками"], ["Спорное утверждение", "Не понимаю людей, которые до сих пор моют окна Азелитом"], ["Любопытство", "Сосед в дождь почти не включает дворники. Я думал, выпендривается"], ["Ошибка", "Я полгода ругал встречных за дальний. Потом понял, что половина проблемы прямо перед носом"], ["Выгода", "Маляр попросил 20 тысяч за пару рыжиков. Перекуп сказал сначала попробовать вариант за пару сотен"], ["Результат", "После обработки я впервые увидел ночью фары, а раньше были белые шары на полстекла"]];
  const anExample = k => {
    const e = EXAMPLES[k];
    return (k === "course" ? `<details class="an-ex"><summary>8 видов крючка из курса</summary><ul>${HOOKS.map(([t, x]) => `<li><b>${esc(t)}.</b> ${esc(x)}</li>`).join("")}</ul></details>` : "") +
      (e ? `<details class="an-ex"><summary>${esc(e.title)}</summary><div class="photos-row">${e.photos.map(u => `<img class="an-exi" src="${MEDIA + u}" data-zoom="1" loading="lazy" alt="" />`).join("")}</div>${e.text ? `<div class="an-ext">${esc(e.text)}</div>` : ""}</details>` : "");
  };

  function anTemplates() {
    return TEMPLATES.map(([k, name, about, vids]) => `
      <article class="card">
        <h3 class="an-h">${esc(name)}</h3>
        <p class="muted an-p">${esc(about)}</p>
        <ol class="an-steps">${(FORMULA[k] || []).map(x => `<li${/^Зачем/.test(x) ? ' class="key"' : ""}>${esc(x)}</li>`).join("")}</ol>
        <div class="an-vids">${vids.map(([t, src]) => `<figure><video src="${MEDIA + src}#t=0.1" controls playsinline preload="metadata"></video><figcaption class="muted">${esc(t)}</figcaption></figure>`).join("")}</div>
        ${anExample(k)}
        ${tplNotes(k).map(n => `<div class="an-note${n.done ? " done" : ""}"><b>${esc(n.by_name || "")}</b> ${esc(n.body)}${n.done ? ` <span class="muted">учтено</span>` : ""}</div>`).join("")}
        ${canEdit() ? `<label class="field"><span>Пожелания и замечания к этому шаблону</span><textarea rows="2" data-tpl-in="${k}" placeholder="Например: первая фраза длинная, цифру крупнее"></textarea></label>
        <button class="btn btn-primary btn-sm" data-tpl-send="${k}">Отправить</button>` : ""}
      </article>`).join("");
  }

  function anGroups() {
    const g = S.meta.groups;
    if (!g || !g.list) return `<div class="card muted">Список сообществ ещё не загружен.</div>`;
    const themes = [...new Set(g.list.map(x => x.theme))];
    const total = g.list.reduce((a, x) => a + (x.members || 0), 0);
    return `<div class="muted">${g.list.length} сообществ, вместе ${fmt(total)} подписчиков. Данные ВК: ${esc(fmtDtShort(g.at))}</div>` + themes.map(t => {
      const list = g.list.filter(x => x.theme === t).sort((a, b) => (b.members || 0) - (a.members || 0));
      return `<section class="card"><div class="row-between"><h3 class="an-h">${esc(t)}</h3><span class="muted">${fmt(list.reduce((a, x) => a + (x.members || 0), 0))} подписчиков</span></div>
        ${list.map(x => `<a class="an-group" href="${esc(x.url)}" target="_blank" rel="noopener">
          ${x.photo ? `<img src="${esc(x.photo)}" alt="" loading="lazy" />` : ""}
          <span class="an-gname"><b>${esc(x.name)}</b><span class="muted">${esc(x.owner)} · за неделю записей: ${x.week ?? 0}, просмотров: ${fmt(x.week_views || 0)} · в отложке: ${x.postponed ?? 0}</span></span>
          <span class="an-num"><b>${x.members == null ? "?" : fmt(x.members)}</b><span class="muted">подписчиков</span></span></a>`).join("")}</section>`;
    }).join("");
  }

  function anThemes() {
    const pub = S.statsShops.filter(r => r.status === "Опубликован" || r.status === "Завершён");
    if (!pub.length) return `<div class="card muted">Статистика ещё не загружена.</div>`;
    const n = v => Number(v) || 0;
    const sum = list => ({ n: list.length, views: list.reduce((a, r) => a + n(r.views), 0), clicks: list.reduce((a, r) => a + n(r.clicks), 0), orders: list.reduce((a, r) => a + n(r.orders), 0), money: list.reduce((a, r) => a + n(r.forecast) + n(r.earned), 0) });
    const rows = key => { const m = new Map(); pub.forEach(r => { const k = key(r); m.set(k, [...(m.get(k) || []), r]); }); return [...m].map(([k, list]) => ({ k, list, ...sum(list) })).sort((a, b) => b.money - a.money); };
    const block = (title, data, open) => {
      const max = Math.max(...data.map(x => x.money), 1);
      return `<section class="card"><h3 class="an-h">${title}</h3>${data.map(x => {
        const top = x.list.slice().sort((a, b) => n(b.forecast) + n(b.earned) - n(a.forecast) - n(a.earned) || n(b.clicks) - n(a.clicks));
        return `<details class="an-theme" data-k="${esc(title + x.k)}"${S.anOpen.has(title + x.k) ? " open" : ""}><summary>
          <span class="an-line"><b>${esc(x.k)}</b><b>${fmt(Math.round(x.money))} ₽</b></span>
          <span class="an-bar"><i style="width:${Math.max(x.money / max * 100, .5)}%"></i></span>
          <span class="muted">шопсов ${x.n} · просмотров ${fmt(x.views)} · кликов ${fmt(x.clicks)} · заказов ${fmt(x.orders)} · в среднем ${fmt(Math.round(x.money / x.n))} ₽ на шопс</span></summary>
          <div class="an-list">${top.map(r => `<div><span>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.product)}</a>` : esc(r.product)} <span class="muted">${esc(r.group_name)}, ${esc((r.format || "").toLowerCase())}</span></span><span class="muted">${fmt(n(r.clicks))} кл · ${n(r.orders)} зак · ${fmt(Math.round(n(r.forecast) + n(r.earned)))} ₽</span></div>`).join("")}</div>
        </details>`; }).join("")}</section>`;
    };
    return `<div class="muted">Все вышедшие шопсы Влада за всё время. Рубли: прогноз вместе с уже полученным. Нажми на строку, откроется список шопсов. Шопсы Кости выходят в его кабинете, их цифр здесь нет.</div>`
      + block("По темам", rows(r => themeOf(r.product || ""))) + block("По сообществам", rows(r => r.group_name === "Кухня" ? "Дима и машина (бывшая Кухня)" : r.group_name || "?")) + block("Посты и ролики", rows(r => r.format === "Клип" ? "Ролики" : "Посты"));
  }

  S.an = "tpl"; S.anOpen = new Set();
  function renderAnalytics() {
    $("an-body").innerHTML = S.an === "groups" ? anGroups() : S.an === "themes" ? anThemes() : anTemplates();
  }
  $("an-switch").onclick = e => {
    const b = e.target.closest(".chip"); if (!b) return;
    S.an = b.dataset.a;
    $("an-switch").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === b));
    renderCurrentTab();
  };
  $("an-body").addEventListener("toggle", e => { const k = e.target.dataset?.k; if (k) S.anOpen[e.target.open ? "add" : "delete"](k); }, true);
  $("an-body").onclick = async e => {
    const b = e.target.closest("[data-tpl-send]"); if (!b) return;
    const k = b.dataset.tplSend, inp = document.querySelector(`[data-tpl-in="${k}"]`), body = inp.value.trim();
    if (!body) return;
    b.disabled = true;
    try { await addNote(`tpl:${k}`, TEMPLATES.find(t => t[0] === k)[1], body); inp.value = ""; dropDraft(inp); } catch (err) { toast("Не отправилось: " + err.message); }
    b.disabled = false;
  };

  // ==================== 1. ШОПСЫ ====================
  const SHOP_ST = { review: ["На проверке", "pill-mute"], changes: ["Правки у агента…", "pill-warn"], approved: ["В работе · подаю в AdBlogger…", "pill-ok"], submitted: ["Подано в AdBlogger", "pill-ok"] };

  $("shop-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.shopFilter = c.dataset.f;
    $("shop-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderCurrentTab();
  };
  $("shop-search").oninput = e => { S.shopSearch = e.target.value.trim().toLowerCase(); renderCurrentTab(); };

  function renderShops() {
    const list = S.shops.filter(s => {
      if (S.shopFilter !== "all" && s.status !== S.shopFilter) return false;
      if (S.shopSearch && !`${s.n} ${s.product} ${s.group_name} ${s.text}`.toLowerCase().includes(S.shopSearch)) return false;
      return true;
    });
    // Полоса динамики по шопсам
    const dynEl = $("shops-dynamics");
    if (dynEl) {
      let cRev = 0, cApp = 0, cMod = 0, cPub = 0, c7d = 0;
      const weekAgo = Date.now() - 7 * 86400_000;
      for (const s of S.shops) {
        const ex = s.extra || {};
        const noteSub = extractSubmissionFromNotes(S.notes.filter(n => n.shop_id === s.id));
        const stM = findStatMatch({ appId: ex.appId || noteSub?.appId, product: s.product, groupName: s.group_name, format: "Пост" });
        const pubIso = ex.published_at || parseRuDate(stM?.published);
        const subIso = ex.submitted_at || noteSub?.at;
        if (stM && (stM.status === "Опубликован" || stM.status === "Завершён")) cPub++;
        else if (s.status === "submitted" || subIso) cMod++;
        else if (s.status === "approved") cApp++;
        else if (s.status === "review" || s.status === "changes") cRev++;
        const anyTs = new Date(pubIso || subIso || s.status_at || s.updated_at || 0).getTime();
        if (anyTs >= weekAgo) c7d++;
      }
      dynEl.innerHTML = `
        <div class="dyn-chip"><span class="dyn-k">На проверке</span><span class="dyn-v">${cRev}</span></div>
        <div class="dyn-chip info"><span class="dyn-k">Одобрено</span><span class="dyn-v">${cApp}</span></div>
        <div class="dyn-chip warn"><span class="dyn-k">На модерации</span><span class="dyn-v">${cMod}</span></div>
        <div class="dyn-chip ok"><span class="dyn-k">Выложено в AdBlogger</span><span class="dyn-v">${cPub}</span></div>
        <div class="dyn-chip"><span class="dyn-k">Активность за 7 дн.</span><span class="dyn-v">${c7d}</span></div>`;
    }
    const el = $("shops-list");
    if (!list.length) { el.innerHTML = `<div class="card muted">Шопсов по фильтру не найдено.</div>`; return; }

    el.innerHTML = list.map(s => {
      const [stLabel, stCls] = SHOP_ST[s.status] || [s.status, "pill-mute"];
      const notes = S.notes.filter(n => n.shop_id === s.id);
      const photos = Array.isArray(s.photos) ? s.photos : [];
      const ex = s.extra || {};
      const noteSub = extractSubmissionFromNotes(notes);
      const appId = ex.appId || noteSub?.appId || null;
      const stM = findStatMatch({ appId, product: s.product, groupName: s.group_name, format: "Пост" });
      const createdAt = ex.created_at || (s.batch ? s.batch.match(/\d{2}\.\d{2}/)?.[0] : null) || s.updated_at;
      const approvedAt = ex.approved_at || (["approved", "submitted"].includes(s.status) ? s.status_at : null);
      const submittedAt = ex.submitted_at || noteSub?.at || (s.status === "submitted" ? (s.updated_at || s.status_at) : null);
      const pubIso = ex.published_at || parseRuDate(stM?.published);
      const isPub = stM && (stM.status === "Опубликован" || stM.status === "Завершён");
      const isSched = stM && /Запланир/i.test(stM.status || "");
      const isRej = stM && /Отказ|Rework/i.test(stM.status || "");

      const tlHtml = renderTimeline([
        { label: "1. Создан", val: createdAt && createdAt.length > 6 ? fmtDtShort(createdAt) : (createdAt || "—"), sub: s.batch || "карточка", cls: "done" },
        { label: "2. Одобрен", val: approvedAt ? fmtDtShort(approvedAt) : "", sub: s.status_by ? `кто: ${s.status_by}` : (s.status === "changes" ? "на правках" : "ждёт клика"), cls: approvedAt ? "done" : (s.status === "changes" ? "warn" : "") },
        { label: "3. На модерацию", val: submittedAt ? fmtDtShort(submittedAt) : "", delta: fmtDelta(approvedAt, submittedAt), sub: appId ? `заявка №${appId}` : (s.status === "approved" ? "загружается…" : "не подан"), cls: isRej ? "bad" : (submittedAt ? "done" : (s.status === "approved" ? "active" : "")) },
        { label: "4. В AdBlogger", val: pubIso ? fmtDtShort(pubIso) : (stM?.status || ""), delta: fmtDelta(submittedAt, pubIso), sub: stM ? `${stM.status}${isPub ? ` · ${fmt(stM.views)} пр · ${fmt(stM.clicks)} кл · ${stM.orders} зак` : ""}` : "ещё не вышел", cls: isPub ? "done" : (isRej ? "bad" : (isSched ? "active" : "")) },
      ]);

      return `
        <article class="card" data-shop="${esc(s.id)}">
          <div class="row-between">
            <div class="row-gap">
              <strong>№${esc(s.n)} · ${esc(s.product)}</strong>
              <span class="pill pill-mute">${esc(s.group_name)}</span>
              ${agentPill(s.extra)}
              ${s.price ? `<span class="muted">${esc(s.price)}</span>` : ""}
              ${s.batch ? `<span class="muted">${esc(s.batch)}</span>` : ""}
            </div>
            <span class="pill ${stCls}">${stLabel}</span>
          </div>
          ${tlHtml}
          <div class="row-gap" style="margin-top:8px">${abLinks(s.extra, (s.extra || {}).sku, "post")}</div>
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
              <button class="btn btn-ok btn-sm ${s.status === "approved" ? "btn-active-ring" : ""}" data-shop-st="${esc(s.id)}" data-val="approved">${s.status === "approved" ? "✓ Одобрено" : "Да, подавать"}</button>
              <button class="btn btn-warn btn-sm ${s.status === "changes" ? "btn-active-ring" : ""}" data-shop-st="${esc(s.id)}" data-val="changes">${s.status === "changes" ? "✓ Нужны правки" : "Нужны правки"}</button>
              <button class="btn btn-ghost btn-sm" data-shop-st="${esc(s.id)}" data-val="review">На проверке</button>
            </div>
          ` : ""}

          ${s.status === "approved" ? `<div class="work-banner working"><span class="work-spin"></span><span>Задача принята (${esc(s.status_by || "команда")}) — агент загружает шопс в VK AdBlogger…</span></div>` : ""}
          ${s.status === "changes" ? `<div class="work-banner warn"><span class="work-spin"></span><span>Правки отправлены агенту — скоро обновит карточку…</span></div>` : ""}
          ${s.status === "submitted" ? `<div class="work-banner done"><span>✓ Подано в VK AdBlogger${s.extra?.appId ? ` · заявка №${esc(s.extra.appId)}` : ""} (на модерации)</span></div>` : ""}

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
      saveBtn.disabled = true;
      await saveText(document.querySelector(`[data-shop-text="${id}"]`), true);
      saveBtn.disabled = false;
      return;
    }
    const stBtn = e.target.closest("[data-shop-st]");
    if (stBtn) {
      const id = stBtn.dataset.shopSt, status = stBtn.dataset.val;
      stBtn.disabled = true;
      try {
        await flushCard(id, "data-shop-text", "data-note-in", id, "text");
        const cur = S.shops.find(x => x.id === id);
        const nowIso = new Date().toISOString();
        const nextExtra = { ...(cur?.extra || {}) };
        if (status === "approved") nextExtra.approved_at = nowIso;
        if (status === "submitted") nextExtra.submitted_at = nowIso;
        await writeRow("board_shops", id, { status, status_by: S.me.display_name, status_at: nowIso, extra: nextExtra });
        if (cur) { cur.status = status; cur.status_by = S.me.display_name; cur.status_at = nowIso; cur.extra = nextExtra; }
        renderCurrentTab();
        toast(`Статус изменён: ${SHOP_ST[status]?.[0] || status}`);
      } catch (err) { stBtn.disabled = false; toast("Не получилось: " + err.message); }
      return;
    }
    const noteBtn = e.target.closest("[data-note-send]");
    if (noteBtn) {
      const id = noteBtn.dataset.noteSend;
      const inp = document.querySelector(`[data-note-in="${id}"]`);
      const body = inp.value.trim();
      if (!body) return;
      noteBtn.disabled = true;
      try { await addNote(id, "text", body); inp.value = ""; dropDraft(inp); } catch (err) { toast("Не отправилось: " + err.message); }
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

  // ==================== 1б. ШОПСЫ КОСТИ ====================
  // Карточки для групп Кости: extra.owner = "kostya". В колонке status только review / changes:
  // «забрал» и «выложил» лежат в extra.k_status, чтобы никто не принял их за команду подавать в AdBlogger Димы.
  const K_ST = { review: ["На проверке у Кости", "pill-mute"], changes: ["Правки у агента…", "pill-warn"], taken: ["Нравится, Костя забрал", "pill-ok"], posted: ["Выложено в группу", "pill-ok"] };
  const kState = s => (s.status === "changes" ? "changes" : (s.extra?.k_status || "review"));

  async function downloadFile(url, name) {
    try {
      const r = await fetch(url, { mode: "cors" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (err) {
      window.open(url, "_blank", "noopener");
    }
  }
  function downloadTextFile(text, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  // Товар внутри AdBlogger. Адрес общий: открывается в кабинете того, кто нажал, а не в кабинете группы.
  const AB_ITEM = "https://adblogger.vk.ru/app/ad-products/catalog/";
  function abLinks(ex, sku, kind = "any") {
    ex = ex || {};
    const a = (id, label) => `<a class="btn btn-primary btn-sm" href="${AB_ITEM}${encodeURIComponent(id)}" target="_blank" rel="noopener">${label}</a>`;
    const post = ex.offerPost, clip = ex.offerClip, one = (kind === "clip" ? clip : kind === "post" ? post : "") || ex.offerId || post || clip;
    const link = kind === "any" && post && clip ? a(post, "AdBlogger: пост") + a(clip, "AdBlogger: клип")
      : one && !ex.ab_gone ? a(one, "Товар в AdBlogger") : `<span class="muted">Сейчас этого товара в AdBlogger нет</span>`;
    return link + (sku ? `<button class="btn btn-ghost btn-sm" data-copy-sku="${esc(sku)}" title="Скопировать артикул для поиска в AdBlogger">Артикул ${esc(sku)}</button>` : "");
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-copy-sku]"); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copySku); toast("Артикул скопирован. Вставь его в поиск AdBlogger"); }
    catch (err) { toast("Не получилось скопировать, артикул: " + b.dataset.copySku); }
  });

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast("Текст скопирован"); }
    catch (err) { toast("Не получилось скопировать, выдели текст вручную"); }
  }

  if ($("k-filters")) $("k-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.kFilter = c.dataset.f;
    $("k-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderCurrentTab();
  };
  if ($("k-search")) $("k-search").oninput = e => { S.kSearch = e.target.value.trim().toLowerCase(); renderCurrentTab(); };

  function renderKostya() {
    const el = $("k-list");
    if (!S.kshops.length) { el.innerHTML = `<div class="card muted">Шопсов для Кости пока нет. Агент добавит их сюда.</div>`; return; }
    const list = S.kshops.filter(s => {
      if (S.kFilter !== "all" && kState(s) !== S.kFilter) return false;
      if (S.kSearch && !`${s.n} ${s.product} ${s.group_name} ${s.text}`.toLowerCase().includes(S.kSearch)) return false;
      return true;
    });
    if (!list.length) { el.innerHTML = `<div class="card muted">По фильтру ничего не найдено.</div>`; return; }
    el.innerHTML = list.map(s => {
      const st = kState(s);
      const [stLabel, stCls] = K_ST[st] || [st, "pill-mute"];
      const ex = s.extra || {};
      const notes = S.notes.filter(n => n.shop_id === s.id);
      const photos = Array.isArray(s.photos) ? s.photos : [];
      const video = ex.video || "";
      const ozUrl = ex.sku ? `https://ozon.ru/product/${encodeURIComponent(ex.sku)}` : "";
      return `
        <article class="card" data-kshop="${esc(s.id)}">
          <div class="row-between">
            <div class="row-gap">
              <strong>№${esc(s.n)} · ${esc(s.product)}</strong>
              <span class="pill pill-mute">${esc(s.group_name)}</span>
              ${agentPill(s.extra)}
              ${s.price ? `<span class="muted">${esc(s.price)}</span>` : ""}
              ${s.batch ? `<span class="muted">${esc(s.batch)}</span>` : ""}
            </div>
            <span class="pill ${stCls}">${stLabel}</span>
          </div>
          <div class="row-gap" style="margin-top:8px">
            ${abLinks(ex, ex.sku, video ? "clip" : "post")}
            ${ozUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(ozUrl)}" target="_blank" rel="noopener">Товар на Озоне</a>` : ""}
            ${ex.group_url ? `<a class="btn btn-ghost btn-sm" href="${esc(ex.group_url)}" target="_blank" rel="noopener">Группа</a>` : ""}
          </div>
          ${s.hook ? `<div class="muted" style="margin-top:6px">Хук: ${esc(s.hook)}</div>` : ""}
          ${ex.k_tip ? `<div class="muted" style="margin-top:4px">${esc(ex.k_tip)}</div>` : ""}

          ${video ? `
            <video class="clip-video" style="margin-top:10px" controls playsinline preload="metadata" ${photos[0] ? `poster="${esc(photos[0])}"` : ""} src="${esc(video)}"></video>
            <div class="row-gap" style="margin-top:6px">
              <button class="btn btn-primary btn-sm" data-k-dlv="${esc(s.id)}">Скачать видео</button>
              ${ex.video_len ? `<span class="muted">${esc(ex.video_len)}</span>` : ""}
            </div>
          ` : ""}

          ${!video && photos.length > 1 ? `<div class="muted" style="margin-top:8px">Фото: ${photos.length}. Лента листается вбок, у каждого фото своя кнопка «Скачать».</div>` : ""}
          <div class="photos-row">
            ${photos.map((u, idx) => `
              <div class="photo-box">
                <img src="${esc(u)}" data-zoom="1" loading="lazy" alt="Фото ${idx + 1}" />
                <div class="row-between">
                  <span class="muted">${video ? "Обложка" : `Фото ${idx + 1}`}</span>
                  <button class="btn btn-ghost btn-sm" data-k-dl="${esc(s.id)}" data-idx="${idx}">Скачать</button>
                </div>
              </div>
            `).join("")}
          </div>

          <label class="field">
            <span>${video ? "Подпись к видео" : "Текст шопса"} (${(s.text || "").length} зн.)</span>
            <textarea rows="7" data-k-text="${esc(s.id)}" ${canEdit() ? "" : "readonly"}>${esc(s.text)}</textarea>
          </label>

          <div class="row-gap" style="margin-top:10px">
            <button class="btn btn-ghost btn-sm" data-k-copy="${esc(s.id)}">Скопировать текст</button>
            <button class="btn btn-ghost btn-sm" data-k-dlall="${esc(s.id)}">${video ? "Скачать видео и текст" : "Скачать всё разом"}</button>
            ${canEdit() ? `<button class="btn btn-ghost btn-sm" data-k-save="${esc(s.id)}">Сохранить текст</button>` : ""}
          </div>

          ${canEdit() ? `
            <div class="row-gap" style="margin-top:10px">
              <button class="btn btn-ok btn-sm ${st === "taken" ? "btn-active-ring" : ""}" data-k-st="${esc(s.id)}" data-val="taken">${st === "taken" ? "✓ Забрал" : "Нравится, забираю"}</button>
              <button class="btn btn-warn btn-sm ${st === "changes" ? "btn-active-ring" : ""}" data-k-st="${esc(s.id)}" data-val="changes">${st === "changes" ? "✓ Правки отправлены" : "Нужны правки"}</button>
              <button class="btn btn-ok btn-sm ${st === "posted" ? "btn-active-ring" : ""}" data-k-st="${esc(s.id)}" data-val="posted">${st === "posted" ? "✓ Выложено" : "Выложил"}</button>
              <button class="btn btn-ghost btn-sm" data-k-st="${esc(s.id)}" data-val="review">На проверке</button>
            </div>
          ` : ""}
          ${st === "changes" ? `<div class="work-banner warn"><span class="work-spin"></span><span>Правки у агента, скоро обновит карточку…</span></div>` : ""}
          ${st === "posted" ? `<div class="work-banner done"><span>✓ Выложено${ex.k_posted_at ? ` ${esc(fmtDt(ex.k_posted_at))}` : ""}${ex.k_status_by ? ` (${esc(ex.k_status_by)})` : ""}</span></div>` : ""}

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
                <input type="text" placeholder="Что поправить: текст, фото, товар…" data-k-note-in="${esc(s.id)}" style="flex:1" />
                <button class="btn btn-ghost btn-sm" data-k-note-send="${esc(s.id)}">Отправить правку</button>
              </div>
            ` : ""}
          </div>
        </article>`;
    }).join("");
  }

  if ($("k-list")) $("k-list").onclick = async e => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const d = btn.dataset;
    const id = d.kDl || d.kDlv || d.kDlall || d.kCopy || d.kSave || d.kSt || d.kNoteSend;
    const cur = S.kshops.find(x => x.id === id);
    if (!cur) return;
    const photos = Array.isArray(cur.photos) ? cur.photos : [];
    const base = `Шопс ${cur.n}`;
    const video = (cur.extra || {}).video || "";
    if (d.kDlv) { toast("Скачиваю видео…"); await downloadFile(video, `${base}.mp4`); return; }
    if (d.kDl) { const i = +d.idx; await downloadFile(photos[i], `${base} фото ${i + 1}.jpg`); return; }
    if (d.kDlall) {
      toast(video ? "Скачиваю видео и текст…" : "Скачиваю фото и текст…");
      if (video) { await downloadFile(video, `${base}.mp4`); await new Promise(r => setTimeout(r, 500)); }
      for (let i = 0; i < photos.length; i++) { await downloadFile(photos[i], video ? `${base} обложка.jpg` : `${base} фото ${i + 1}.jpg`); await new Promise(r => setTimeout(r, 500)); }
      const ta = document.querySelector(`[data-k-text="${id}"]`);
      downloadTextFile(ta ? ta.value : (cur.text || ""), `${base} текст.txt`);
      return;
    }
    if (d.kCopy) { const ta = document.querySelector(`[data-k-text="${id}"]`); await copyText(ta ? ta.value : (cur.text || "")); return; }
    if (d.kSave) {
      btn.disabled = true;
      await saveText(document.querySelector(`[data-k-text="${id}"]`), true);
      btn.disabled = false;
      return;
    }
    if (d.kNoteSend || d.kSt) {
      btn.disabled = true;
      try { await flushCard(id, "data-k-text", "data-k-note-in", id, "text"); }
      catch (err) { btn.disabled = false; toast("Не отправилось: " + err.message); return; }
      btn.disabled = false;
      if (d.kNoteSend) return;
    }
    if (d.kSt) {
      const val = d.val;
      const nowIso = new Date().toISOString();
      const extra = { ...((S.kshops.find(x => x.id === id) || cur).extra || {}) };
      const status = val === "changes" ? "changes" : "review";
      if (val === "taken" || val === "posted") { extra.k_status = val; extra[`k_${val}_at`] = nowIso; extra.k_status_by = S.me.display_name; }
      else delete extra.k_status;
      btn.disabled = true;
      try {
        await writeRow("board_shops", id, { status, status_by: S.me.display_name, status_at: nowIso, extra });
        const now = S.kshops.find(x => x.id === id) || cur;
        now.status = status; now.extra = extra;
        renderCurrentTab(); toast(`Статус: ${(K_ST[kState(now)] || [val])[0]}`);
      } catch (err) { btn.disabled = false; toast("Не получилось: " + err.message); }
    }
  };

  // ==================== 2. РОЛИКИ ====================
  const CLIP_ST = { new: ["Новый", "pill-mute"], yes: ["Да, делаем ролик", "pill-ok"], changes: ["Нужны правки", "pill-warn"], no: ["Не берём", "pill-bad"] };
  const VID_ST = { review: ["Видео на проверке", "pill-warn"], approved: ["Ролик ОК, подавать", "pill-ok"], changes: ["Правки к видео", "pill-bad"], submitted: ["Подан в AdBlogger", "pill-ok"] };

  $("clip-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.clipFilter = c.dataset.f;
    $("clip-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderCurrentTab();
  };
  $("clip-search").oninput = e => { S.clipSearch = e.target.value.trim().toLowerCase(); renderCurrentTab(); };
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
    // Полоса динамики по роликам
    const dynEl = $("clips-dynamics");
    if (dynEl) {
      let cMontage = 0, cVidRev = 0, cMod = 0, cPub = 0, c7d = 0;
      const weekAgo = Date.now() - 7 * 86400_000;
      for (const c of S.clips) {
        const ex = c.extra || {};
        const noteSub = extractSubmissionFromNotes(S.notes.filter(n => n.shop_id === `clip:${c.id}`));
        const stM = findStatMatch({ appId: ex.appId || noteSub?.appId, shortName: c.short_name, product: c.title, groupName: c.group_name, format: "Клип" });
        const pubIso = ex.published_at || parseRuDate(stM?.published);
        const subIso = ex.submitted_at || noteSub?.at;
        if (stM && (stM.status === "Опубликован" || stM.status === "Завершён")) cPub++;
        else if (c.video_status === "submitted" || subIso || (stM && /модерац|Запланир/i.test(stM.status || ""))) cMod++;
        else if (c.video && c.video_status === "review") cVidRev++;
        else if (c.status === "yes" && !c.video) cMontage++;
        const anyTs = new Date(pubIso || subIso || c.video_at || c.status_at || c.updated_at || 0).getTime();
        if (anyTs >= weekAgo) c7d++;
      }
      dynEl.innerHTML = `
        <div class="dyn-chip info"><span class="dyn-k">В монтаже</span><span class="dyn-v">${cMontage}</span></div>
        <div class="dyn-chip"><span class="dyn-k">Видео на проверке</span><span class="dyn-v">${cVidRev}</span></div>
        <div class="dyn-chip warn"><span class="dyn-k">На модерации</span><span class="dyn-v">${cMod}</span></div>
        <div class="dyn-chip ok"><span class="dyn-k">Выложено в AdBlogger</span><span class="dyn-v">${cPub}</span></div>
        <div class="dyn-chip"><span class="dyn-k">Активность за 7 дн.</span><span class="dyn-v">${c7d}</span></div>`;
    }
    const el = $("clips-list");
    if (!list.length) { el.innerHTML = `<div class="card muted">Роликов по фильтру нет.</div>`; return; }

    el.innerHTML = list.map(c => {
      const [stL, stC] = CLIP_ST[c.status] || [c.status, "pill-mute"];
      const vst = c.video_status ? (VID_ST[c.video_status] || [c.video_status, "pill-mute"]) : null;
      const notes = S.notes.filter(n => n.shop_id === `clip:${c.id}`);
      const ex = c.extra || {};
      const noteSub = extractSubmissionFromNotes(notes);
      const appId = ex.appId || noteSub?.appId || null;
      const stM = findStatMatch({ appId, shortName: c.short_name, product: c.title, groupName: c.group_name, format: "Клип" });

      const inMontageAt = ex.in_montage_at || (c.status === "yes" ? c.status_at : null);
      const renderedAt = c.video_at || ex.rendered_at || null;
      const approvedAt = ex.video_approved_at || (["approved", "submitted"].includes(c.video_status) ? c.video_status_at : null);
      const submittedAt = ex.submitted_at || noteSub?.at || (c.video_status === "submitted" ? c.video_status_at : null);
      const pubIso = ex.published_at || parseRuDate(stM?.published);
      const isPub = stM && (stM.status === "Опубликован" || stM.status === "Завершён");
      const isSched = stM && /Запланир/i.test(stM.status || "");
      const isRej = stM && /Отказ|Rework/i.test(stM.status || "");

      const tlHtml = renderTimeline([
        { label: "1. В монтаж", val: inMontageAt ? fmtDtShort(inMontageAt) : "", sub: c.status === "yes" ? (c.status_by ? `одобрил: ${c.status_by}` : "одобрено") : "ждёт одобрения", cls: inMontageAt ? "done" : (c.status === "changes" ? "warn" : "") },
        { label: "2. Смонтирован", val: renderedAt ? fmtDtShort(renderedAt) : "", delta: fmtDelta(inMontageAt, renderedAt), sub: c.video ? `v${c.video_ver || 1}${c.video_len ? ` · ${c.video_len}с` : ""}` : (c.status === "yes" ? "в процессе…" : "—"), cls: renderedAt ? "done" : (c.status === "yes" ? "active" : "") },
        { label: "3. Одобрен", val: approvedAt ? fmtDtShort(approvedAt) : "", delta: fmtDelta(renderedAt, approvedAt), sub: c.video_status_by ? `кто: ${c.video_status_by}` : (c.video_status === "review" ? "ждёт проверки" : "—"), cls: approvedAt ? "done" : (c.video_status === "changes" ? "warn" : "") },
        { label: "4. На модерацию", val: submittedAt ? fmtDtShort(submittedAt) : "", delta: fmtDelta(approvedAt || renderedAt, submittedAt), sub: appId ? `заявка №${appId}` : (c.video_status === "approved" ? "загружается…" : "не подан"), cls: isRej ? "bad" : (submittedAt ? "done" : (c.video_status === "approved" ? "active" : "")) },
        { label: "5. В AdBlogger", val: pubIso ? fmtDtShort(pubIso) : (stM?.status || ""), delta: fmtDelta(submittedAt, pubIso), sub: stM ? `${stM.status}${isPub ? ` · ${fmt(stM.views)} пр · ${fmt(stM.clicks)} кл · ${stM.orders} зак` : ""}` : "ещё не вышел", cls: isPub ? "done" : (isRej ? "bad" : (isSched ? "active" : "")) },
      ]);

      return `
        <article class="card">
          <div class="row-between">
            <div class="row-gap">
              <strong>${esc(c.n)} · ${esc(c.title || c.short_name)}</strong>
              <span class="pill pill-mute">${esc(c.group_name)}</span>
              ${agentPill(c.extra)}
              ${c.price ? `<span class="muted">${c.price} ₽ · ${c.rate || "?"}% · ост. ${c.stock ?? "?"}</span>` : ""}
              ${c.sku ? `<a href="https://www.ozon.ru/product/${esc(c.sku)}/" target="_blank" class="muted">Ozon ${esc(c.sku)}</a>` : ""}
            </div>
            <div class="row-gap">
              <span class="pill ${stC}">${stL}</span>
              ${vst ? `<span class="pill ${vst[1]}">${vst[0]}</span>` : ""}
            </div>
          </div>
          ${tlHtml}
          <div class="row-gap" style="margin-top:8px">${abLinks(c.extra, c.sku, "clip")}</div>
          ${c.status === "yes" && !c.video ? `<div class="work-banner working"><span class="work-spin"></span><span>В монтаже (${esc(c.status_by || "команда")}) — агент собирает ролик…</span></div>` : ""}
          ${c.video_status === "approved" ? `<div class="work-banner working"><span class="work-spin"></span><span>Видео одобрено (${esc(c.video_status_by || "команда")}) — загружаем в VK AdBlogger…</span></div>` : ""}
          ${(c.video_status === "submitted" || submittedAt) && !isPub ? `<div class="work-banner done"><span>✓ Подан в VK AdBlogger${appId ? ` · заявка №${esc(appId)}` : ""} (${esc(stM?.status || "на модерации")})</span></div>` : ""}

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
      sv.disabled = true;
      await saveText(document.querySelector(`[data-clip-script="${id}"]`), true);
      sv.disabled = false;
      return;
    }
    const cst = e.target.closest("[data-clip-st]");
    if (cst) {
      const id = cst.dataset.clipSt, status = cst.dataset.val;
      try {
        await flushCard(id, "data-clip-script", "data-cnote-in", `clip:${id}`, "script");
        const cur = S.clips.find(x => x.id === id);
        const nowIso = new Date().toISOString();
        const nextExtra = { ...(cur?.extra || {}) };
        if (status === "yes") nextExtra.in_montage_at = nowIso;
        await writeRow("board_clips", id, { status, status_by: S.me.display_name, status_at: nowIso, extra: nextExtra });
        if (cur) { cur.status = status; cur.status_by = S.me.display_name; cur.status_at = nowIso; cur.extra = nextExtra; }
        renderCurrentTab(); toast("Статус ролика обновлён");
      } catch (err) { toast("Не получилось: " + err.message); }
      return;
    }
    const vst = e.target.closest("[data-clip-vst]");
    if (vst) {
      const id = vst.dataset.clipVst, video_status = vst.dataset.val;
      try {
        await flushCard(id, "data-clip-script", "data-cnote-in", `clip:${id}`, "video");
        const cur = S.clips.find(x => x.id === id);
        const nowIso = new Date().toISOString();
        const nextExtra = { ...(cur?.extra || {}) };
        if (video_status === "approved") nextExtra.video_approved_at = nowIso;
        if (video_status === "submitted") nextExtra.submitted_at = nowIso;
        await writeRow("board_clips", id, { video_status, video_status_by: S.me.display_name, video_status_at: nowIso, extra: nextExtra });
        if (cur) { cur.video_status = video_status; cur.video_status_by = S.me.display_name; cur.video_status_at = nowIso; cur.extra = nextExtra; }
        renderCurrentTab(); toast("Статус видео обновлён");
      } catch (err) { toast("Не получилось: " + err.message); }
      return;
    }
    const nb = e.target.closest("[data-cnote-send]");
    if (nb) {
      const id = nb.dataset.cnoteSend, target = nb.dataset.target;
      const inp = document.querySelector(`[data-cnote-in="${id}"]`);
      const body = inp.value.trim(); if (!body) return;
      nb.disabled = true;
      try { await addNote(`clip:${id}`, target, body); inp.value = ""; dropDraft(inp); } catch (err) { toast("Не отправилось: " + err.message); }
      nb.disabled = false;
    }
  };

  // ==================== 3. ТОВАРЫ НА ВЫБОР ====================
  $("prod-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.prodFilter = c.dataset.f;
    $("prod-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderCurrentTab();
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
        <div class="row-gap">${abLinks(p.extra, p.sku)}</div>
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
    try {
      await writeRow("board_products", id, { status, status_by: S.me.display_name, status_at: new Date().toISOString() });
      const cur = S.products.find(x => x.id === id); if (cur) cur.status = status;
      renderCurrentTab(); toast(`Товар отмечен: ${status === "yes" ? "Да" : "Нет"}`);
    } catch (err) { toast("Не получилось: " + err.message); }
  };
  $("products-grid").onchange = async e => {
    const inp = e.target.closest("[data-prod-cm]"); if (!inp) return;
    try {
      const comment = inp.value.trim();
      await writeRow("board_products", inp.dataset.prodCm, { comment, comment_by: S.me.display_name });
      const cur = S.products.find(x => x.id === inp.dataset.prodCm); if (cur) cur.comment = comment;
      dropDraft(inp); toast("Комментарий сохранён");
    } catch (err) { toast("Комментарий не сохранился: " + err.message); }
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

  // ==================== 5. СТАТИСТИКА ШОПСОВ (1-в-1 + сортировка) ====================
  const plural = (n, f) => {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return f[2];
    if (b > 1 && b < 5) return f[1];
    if (b === 1) return f[0];
    return f[2];
  };
  const W_CLICK = ["клик", "клика", "кликов"];
  const W_ORDER = ["заказ", "заказа", "заказов"];
  const W_SHOP = ["шопс", "шопса", "шопсов"];
  const W_DAY = ["день", "дня", "дней"];
  const W_VIEW = ["просмотр", "просмотра", "просмотров"];
  const fmtDayShort = iso => iso ? new Date(iso).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "short" }) : "—";
  const fmtWhenNha = iso => iso ? new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Ho_Chi_Minh", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  const fmtWhenShort = iso => iso ? new Date(iso).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  const signed = v => (v > 0 ? "+" : "") + fmt(v);

  $("stats-refresh-btn").onclick = async () => {
    if (!canEdit()) { toast("Обновлять цифры может редактор"); return; }
    const btn = $("stats-refresh-btn");
    const prevTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Обновляю…";
    try {
      const { error } = await sb.from("board_meta").upsert({
        id: "stats_refresh_req",
        data: { requested_at: Date.now(), by: S.me.display_name },
        updated_by: S.me.display_name,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      toast("Запросил свежие цифры. Появятся сами, это до минуты");
      const was = lastSnap();
      (async () => {
        for (let i = 0; i < 22; i++) {
          await new Promise(r => setTimeout(r, 4000));
          if (document.hidden) { i--; continue; }
          await checkStats();
          if (lastSnap() !== was) { toast("Цифры обновились"); return; }
        }
        toast("Мак сейчас не отвечает. Цифры обновятся, когда он включится");
      })();
    } catch (err) {
      toast("Ошибка обновления: " + (err?.message || err));
    } finally {
      setTimeout(() => { btn.disabled = false; btn.textContent = prevTxt; }, 2500);
    }
  };
  document.querySelectorAll("[data-metric]").forEach(b => {
    b.onclick = () => {
      S.statsMetric = b.dataset.metric;
      document.querySelectorAll("[data-metric]").forEach(x => x.classList.toggle("active", x === b));
      drawTrend();
    };
  });
  $("stats-group-chips").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.statsGroup = c.dataset.sg;
    $("stats-group-chips").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderStatsTable();
  };
  $("stats-filters").onclick = e => {
    const c = e.target.closest(".chip"); if (!c) return;
    S.statsFilter = c.dataset.sf;
    $("stats-filters").querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === c));
    renderStatsTable();
  };
  $("stats-search").oninput = e => { S.statsSearch = e.target.value.trim().toLowerCase(); renderStatsTable(); };

  const SORT_LABELS = {
    clicks: "Клики", views: "Просмотры", day: "За сутки", orders: "Заказы",
    forecast: "Прогноз ₽", earned: "Заработано ₽", published: "Дата выхода", product: "Шопс",
  };
  const TH_LABELS = {
    product: "Шопс", published: "Вышел", views: "Просмотры", clicks: "Клики",
    day: "За сутки", orders: "Заказы", forecast: "Прогноз, ₽", earned: "Заработано, ₽",
  };

  function setStatsSort(field) {
    if (S.statsSortBy === field) S.statsSortDir = S.statsSortDir === "desc" ? "asc" : "desc";
    else { S.statsSortBy = field; S.statsSortDir = "desc"; }
    updateSortUI();
    renderStatsTable();
  }

  function updateSortUI() {
    const arrow = S.statsSortDir === "desc" ? " ↓" : " ↑";
    $("stats-sort-chips").querySelectorAll("button[data-sort]").forEach(b => {
      const f = b.dataset.sort;
      const active = f === S.statsSortBy;
      b.classList.toggle("active", active);
      b.textContent = SORT_LABELS[f] + (active ? arrow : "");
    });
    document.querySelectorAll("#sec-stats thead th[data-sort]").forEach(th => {
      const f = th.dataset.sort;
      const active = f === S.statsSortBy;
      th.classList.toggle("sort-active", active);
      th.textContent = TH_LABELS[f] + (active ? arrow : "");
    });
  }

  $("stats-sort-chips").onclick = e => {
    const b = e.target.closest("button[data-sort]");
    if (b) setStatsSort(b.dataset.sort);
  };
  document.querySelector("#sec-stats thead").onclick = e => {
    const th = e.target.closest("th[data-sort]");
    if (th) setStatsSort(th.dataset.sort);
  };

  function computeDayGrowth() {
    const last = S.statsSnaps.at(-1);
    const dayAgo = last ? [...S.statsSnaps].reverse().find(s => new Date(last.at) - new Date(s.at) >= 20 * 36e5) || S.statsSnaps[0] : null;
    const was = new Map((dayAgo?.rows || []).map(r => [String(r.n), Number(r.clicks) || 0]));
    const pub = S.statsShops.filter(r => r.status === "Опубликован" || r.status === "Завершён");
    const list = pub.map(r => ({
      n: String(r.n), product: r.product, group: r.group_name,
      clicks: Number(r.clicks) || 0, d: (Number(r.clicks) || 0) - (was.get(String(r.n)) ?? 0),
    })).sort((a, b) => b.d - a.d || b.clicks - a.clicks);
    const map = new Map(list.map(x => [x.n, x.d]));
    return { last, dayAgo, list, map };
  }

  // Блок «Деньги»: заработали + ещё ждём = всего. Выведено, к выплате и заморожено пишет tools/sb_money.mjs в board_meta «money».
  const TAX = 0.08;
  function renderMoney(forecast, earnedStats) {
    const el = $("stats-money"); if (!el) return;
    const m = S.meta?.money, rub = v => `${fmt(Math.round(v))} ₽`, net = v => v - Math.round(v * TAX);
    const MON = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    const msk = d => new Date(new Date(d).getTime() + 3 * 3600e3);
    const out = (m?.out || []).slice().sort((a, b) => a.at < b.at ? 1 : -1);
    const paid = Math.round(out.reduce((a, o) => a + o.sum, 0)), ready = Math.round(m?.ready || 0), frozen = Math.round(m?.frozen || 0);
    const total = m ? paid + ready + frozen : Math.round(earnedStats); forecast = Math.round(forecast);
    // налог с пришедшего за месяц платят до 25 числа следующего
    const now = msk(Date.now()), due = {};
    for (const o of out) { const d = msk(o.at), k = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 25); if (k + 864e5 > now.getTime()) due[k] = (due[k] || 0) + o.sum; }
    const taxes = Object.keys(due).map(Number).sort((a, b) => a - b);
    const row = (c, t, sub, v) => `<div class="mn-row"><span>${c ? `<i class="mn-dot ${c}"></i>` : ""}${t}${sub ? `<small>${sub}</small>` : ""}</span><b>${rub(v)}</b></div>`;
    el.innerHTML = `
      <div class="mn-card mn-main">
        <span class="mn-label">Заработали</span><span class="mn-value">${rub(total)}</span><span class="mn-net">после налога ${rub(net(total))}</span>
        ${m ? `<div class="mn-bar">${[["out", paid], ["ready", ready], ["frozen", frozen]].filter(x => x[1] > 0).map(x => `<i class="${x[0]}" style="flex:${x[1]}"></i>`).join("")}</div>
        ${row("out", "Выведено", "уже на счёте Димы", paid)}${row("ready", "Готово к выплате", "придёт в ближайшую выплату", ready)}${row("frozen", "Заморожено", "14 дней ждём, не вернут ли товар", frozen)}` : ""}
      </div>
      <div class="mn-side">
        <div class="mn-card mn-wait"><span class="mn-label">Ещё ждём по заказам</span><span class="mn-value">${rub(forecast)}</span><span class="mn-net">после налога ${rub(net(forecast))}</span><span class="mn-net">Заказали, но ещё не выкупили. Часть отменят.</span></div>
        <div class="mn-card"><span class="mn-label">Всего, если выкупят всё</span><span class="mn-value">${rub(total + forecast)}</span><span class="mn-net">после налога ${rub(net(total) + net(forecast))}</span></div>
      </div>
      ${m ? `<div class="mn-side">
        <div class="mn-card"><h4>Налог 8%</h4>${taxes.length ? taxes.map(k => row("", "Отложить с пришедших денег", `заплатить до 25 ${MON[new Date(k).getUTCMonth()]}`, due[k] * TAX)).join("") : `<span class="mn-net">Сейчас платить нечего</span>`}</div>
        <div class="mn-card"><h4>История выплат</h4>${out.length ? out.map(o => { const d = msk(o.at); return row("", `${d.getUTCDate()} ${MON[d.getUTCMonth()]}${d.getUTCFullYear() !== now.getUTCFullYear() ? " " + d.getUTCFullYear() : ""}`, "", o.sum); }).join("") : `<span class="mn-net">Выплат пока не было</span>`}</div>
      </div>` : ""}`;
  }

  function renderStats() {
    const pub = S.statsShops.filter(r => r.status === "Опубликован" || r.status === "Завершён");
    const { last, dayAgo, list: growthList, map: growthMap } = computeDayGrowth();

    const clicks = pub.reduce((a, r) => a + (Number(r.clicks) || 0), 0);
    const clicksD24 = growthList.reduce((a, g) => a + g.d, 0);
    const views = pub.reduce((a, r) => a + (r.views == null ? 0 : Number(r.views) || 0), 0);
    const withViews = pub.filter(r => r.views != null && Number(r.views) > 0);
    const vSum = withViews.reduce((a, r) => a + Number(r.views), 0);
    const cSum = withViews.reduce((a, r) => a + (Number(r.clicks) || 0), 0);
    const ctr = vSum ? (cSum / vSum * 100).toFixed(1).replace(".", ",") : "—";
    const orders = pub.reduce((a, r) => a + (Number(r.orders) || 0), 0);
    const bought = pub.reduce((a, r) => a + (Number(r.bought) || 0), 0);
    const forecast = pub.reduce((a, r) => a + (Number(r.forecast) || 0), 0);
    const earned = pub.reduce((a, r) => a + (Number(r.earned) || 0), 0);
    renderMoney(forecast, earned);
    const withClicks = pub.filter(r => (Number(r.clicks) || 0) > 0).length;

    // Живая вводная строка как на прошлом дашборде
    const topGrow = growthList.find(x => x.d > 0);
    $("stats-lead").innerHTML = `С ${esc(fmtWhenShort(dayAgo?.at))} прибавилось кликов: <b class="ss-up">${esc(signed(clicksD24))}</b>. ` +
      (topGrow
        ? `Быстрее всех растёт <b>${esc(topGrow.product)}</b> (${esc(topGrow.group)}): <b class="ss-up">${esc(signed(topGrow.d))}</b>.`
        : `Новых кликов за это время нет.`);
    $("stats-updated").textContent = last
      ? `Обновлено ${fmtWhenNha(last.at)} по Нячангу. Цифры обновляются сами каждые 3 часа, с 6:00 до 21:00.`
      : "Нет срезов";

    // 5 KPI 1-в-1
    $("stats-kpis").innerHTML = `
      <div class="ss-kpi">
        <span class="ss-kpi-label">Клики</span>
        <span class="ss-kpi-value">${fmt(clicks)}</span>
        <span class="ss-kpi-sub"><span class="ss-up">${signed(clicksD24)}</span> за сутки</span>
      </div>
      <div class="ss-kpi">
        <span class="ss-kpi-label">Просмотры</span>
        <span class="ss-kpi-value">${fmt(views)}</span>
        <span class="ss-kpi-sub">кликов на 100 просмотров: ${ctr}</span>
      </div>
      <div class="ss-kpi">
        <span class="ss-kpi-label">Заказы</span>
        <span class="ss-kpi-value">${fmt(orders)}</span>
        <span class="ss-kpi-sub">выкуплено ${fmt(bought)}</span>
      </div>
      <div class="ss-kpi">
        <span class="ss-kpi-label">Шопсов в ленте</span>
        <span class="ss-kpi-value">${fmt(pub.length)}</span>
        <span class="ss-kpi-sub">с кликами ${fmt(withClicks)}</span>
      </div>
    `;

    // Карточки «Залетели» (≥30 кликов) со спарклайнами из истории срезов
    const histByShop = new Map();
    for (const s of S.statsSnaps) {
      for (const r of (s.rows || [])) {
        const k = String(r.n);
        if (!histByShop.has(k)) histByShop.set(k, []);
        histByShop.get(k).push({ at: s.at, c: Number(r.clicks) || 0 });
      }
    }

    const hits = pub.filter(r => (Number(r.clicks) || 0) >= 30).sort((a, b) => b.clicks - a.clicks);
    const hitsEl = $("stats-hits");
    hitsEl.innerHTML = hits.map((r, i) => {
      const d = growthMap.get(String(r.n)) || 0;
      const pts = histByShop.get(String(r.n)) || [];
      let sparkHtml = "";
      if (pts.length > 1) {
        const minC = Math.min(...pts.map(p => p.c));
        const maxC = Math.max(...pts.map(p => p.c), minC + 1);
        const sx = k => (4 + (k / (pts.length - 1)) * 292).toFixed(1);
        const sy = v => (38 - ((v - minC) / (maxC - minC)) * 32).toFixed(1);
        const lp = pts.map((p, k) => `${k === 0 ? "M" : "L"}${sx(k)},${sy(p.c)}`).join(" ");
        const ap = `${lp} L${sx(pts.length - 1)},42 L${sx(0)},42 Z`;
        sparkHtml = `
          <div class="ss-spark" data-spark="${esc(r.n)}">
            <svg viewBox="0 0 300 44" preserveAspectRatio="none">
              <path d="${ap}" fill="var(--ss-accent)" opacity="0.13" />
              <path d="${lp}" fill="none" stroke="var(--ss-accent)" stroke-width="2" vector-effect="non-scaling-stroke" />
            </svg>
            <div class="ss-tip" hidden></div>
          </div>`;
      }
      const viewPart = r.views != null
        ? `${fmt(r.views)} ${plural(r.views, W_VIEW)}${r.views > 0 ? ` (${(r.clicks / r.views * 100).toFixed(1).replace(".", ",")} на 100)` : ""} · `
        : "";
      const daysPart = r.days_left != null ? ` · ещё ${r.days_left} ${plural(r.days_left, W_DAY)}` : "";
      const moneyPart = (r.forecast || r.earned) ? ` · ${fmt(r.forecast + r.earned)} ₽` : "";
      return `
        <article class="ss-hit">
          ${r.pic_url ? `<img class="ss-hit-img" src="${esc(r.pic_url)}" data-zoom="1" loading="lazy" alt="" />` : `<div class="ss-hit-img"></div>`}
          <div class="ss-hit-body">
            <div class="ss-hit-top">
              <span>№${i + 1}</span>
              <span class="pill pill-mute">${esc(r.group_name)}</span>
              <span>${esc(r.format)} · ${esc(fmtDayShort(r.published))}</span>
            </div>
            <div class="ss-hit-name">${r.url ? `<a href="${esc(r.url)}" target="_blank">${esc(r.product)}</a>` : esc(r.product)}</div>
            ${r.hook ? `<p class="ss-hit-hook">«${esc(r.hook)}»</p>` : ""}
            <div class="ss-hit-nums">
              <span class="ss-hit-clicks">${fmt(r.clicks)}</span>
              <span class="muted">${plural(r.clicks, W_CLICK)}</span>
              ${d > 0 ? `<span class="pill pill-ok">${signed(d)}</span>` : ""}
            </div>
            <div class="ss-hit-meta">${viewPart}${fmt(r.orders)} ${plural(r.orders, W_ORDER)}${moneyPart}${daysPart}</div>
          </div>
          ${sparkHtml}
        </article>`;
    }).join("") || `<div class="card muted">Пока нет шопсов с 30+ кликами</div>`;

    // Наведение на мини-графики карточек «Залетели»
    hitsEl.querySelectorAll(".ss-spark").forEach(sp => {
      const pts = histByShop.get(sp.dataset.spark) || [];
      const tip = sp.querySelector(".ss-tip");
      if (!pts.length || !tip) return;
      sp.onpointermove = ev => {
        const b = sp.getBoundingClientRect();
        const k = Math.max(0, Math.min(pts.length - 1, Math.round(((ev.clientX - b.left) / b.width) * (pts.length - 1))));
        const pt = pts[k];
        tip.textContent = `${fmtWhenShort(pt.at)}: ${fmt(pt.c)} ${plural(pt.c, W_CLICK)}`;
        tip.hidden = false;
        tip.style.left = Math.max(0, Math.min(ev.clientX - b.left - tip.offsetWidth / 2, b.width - tip.offsetWidth)) + "px";
        tip.style.top = "-32px";
      };
      sp.onpointerleave = () => { tip.hidden = true; };
    });

    // Главный график
    drawTrend();

    // Рост за сутки (топ-8)
    const growing = growthList.filter(x => x.d > 0).slice(0, 8);
    const maxG = Math.max(1, ...growing.map(x => x.d));
    $("stats-growth").innerHTML = growing.map(x => `
      <div class="bar-row">
        <div class="row-between" style="font-size:12.5px">
          <span><b>${esc(x.product)}</b> <span class="muted">· ${esc(x.group)}</span></span>
          <span class="ss-up">${signed(x.d)}</span>
        </div>
        <div class="ss-bar-track"><div class="ss-bar-fill" style="width:${Math.max(3, Math.round((x.d / maxG) * 100))}%;background:var(--ss-accent)"></div></div>
      </div>
    `).join("") || `<div class="muted">За последние сутки новых кликов нет.</div>`;

    // Группы
    const gm = {};
    for (const r of pub) {
      const g = gm[r.group_name] || (gm[r.group_name] = { g: r.group_name, cnt: 0, clicks: 0, orders: 0, fc: 0, ea: 0 });
      g.cnt++; g.clicks += Number(r.clicks) || 0; g.orders += Number(r.orders) || 0; g.fc += Number(r.forecast) || 0; g.ea += Number(r.earned) || 0;
    }
    const gArr = Object.values(gm).sort((a, b) => b.clicks - a.clicks);
    const maxC = Math.max(1, ...gArr.map(x => x.clicks));
    $("stats-groups").innerHTML = gArr.map(x => `
      <div class="bar-row">
        <div class="row-between" style="font-size:12.5px">
          <span><b>${esc(x.g)}</b> <span class="muted">· ${x.cnt} ${plural(x.cnt, W_SHOP)}${x.orders ? ` · ${x.orders} ${plural(x.orders, W_ORDER)}` : ""} · ${fmt(x.fc + x.ea)} ₽</span></span>
          <span><b>${fmt(x.clicks)}</b> <span class="muted">${plural(x.clicks, W_CLICK)}</span></span>
        </div>
        <div class="ss-bar-track"><div class="ss-bar-fill" style="width:${Math.max(3, Math.round((x.clicks / maxC) * 100))}%;background:var(--ss-accent2)"></div></div>
      </div>
    `).join("");

    // Распределение: Залетели / Теплятся / Тишина
    const cHit = pub.filter(r => r.clicks >= 30).length;
    const cWarm = pub.filter(r => r.clicks >= 5 && r.clicks < 30).length;
    const cSilent = pub.filter(r => r.clicks < 5).length;
    const tot = Math.max(1, pub.length);
    const spItems = [
      { label: "Залетели", cnt: cHit, color: "var(--ss-accent)" },
      { label: "Теплятся", cnt: cWarm, color: "var(--ss-accent2)" },
      { label: "Тишина", cnt: cSilent, color: "var(--ss-muted-bar)" },
    ];
    $("stats-spread").innerHTML = `
      <div class="ss-stack-bar">
        ${spItems.filter(x => x.cnt > 0).map(x => `<div class="ss-stack-seg" style="flex:${x.cnt};background:${x.color}" title="${x.label}: ${x.cnt} (${Math.round(x.cnt / tot * 100)}%)"></div>`).join("")}
      </div>
      <div class="ss-legend">
        ${spItems.map(x => `<span class="ss-legend-i"><i style="background:${x.color}"></i>${x.label} <b>${x.cnt}</b> <span class="muted">(${Math.round(x.cnt / tot * 100)}%)</span></span>`).join("")}
      </div>
    `;

    // Очередь (Ещё не вышли) 1-в-1
    const q = S.statsShops.filter(r => r.status !== "Опубликован" && r.status !== "Завершён");
    $("stats-queue").innerHTML = q.map(r => {
      const cls = /Отказ|Rework/i.test(r.status) ? "pill-bad" : /модерац/i.test(r.status) ? "pill-warn" : /Запланир|Одобрен/i.test(r.status) ? "pill-ok" : "pill-mute";
      const pubTime = /Запланир/i.test(r.status) && r.published ? ` · выйдет ${fmtWhenShort(r.published)} МСК` : "";
      return `
        <div class="ss-q-row">
          <span class="pill ${cls}">${esc(r.status)}</span>
          <b>${esc(r.product)}</b>
          <span class="muted">${esc(r.group_name)} · ${esc(r.format.toLowerCase())} · №${esc(r.n)}${pubTime}</span>
        </div>`;
    }).join("") || `<div class="muted">Все заявки уже вышли.</div>`;

    updateSortUI();
    renderStatsTable();
  }

  function drawTrend() {
    const pts = S.statsSnaps;
    const host = $("stats-chart");
    if (pts.length < 2) { host.innerHTML = `<div class="muted">Недостаточно срезов</div>`; return; }
    const key = S.statsMetric === "orders" ? "total_orders" : S.statsMetric === "clicks" ? "total_clicks" : "total_views";
    const unitW = S.statsMetric === "orders" ? W_ORDER : S.statsMetric === "clicks" ? W_CLICK : W_VIEW;
    const vals = pts.map(p => Number(p[key] || 0));
    const minV = 0;
    const maxV = Math.max(1, Math.max(...vals) * 1.1);
    const W = 760, H = 220, pL = 56, pR = 20, pT = 26, pB = 28;
    const x = i => pL + (i / (pts.length - 1)) * (W - pL - pR);
    const y = v => pT + (1 - (v - minV) / (maxV - minV)) * (H - pT - pB);
    const path = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(vals[i]).toFixed(1)}`).join(" ");
    const area = `${path} L${x(pts.length - 1).toFixed(1)},${H - pB} L${x(0).toFixed(1)},${H - pB} Z`;
    const ticks = [0, Math.round(maxV * 0.33), Math.round(maxV * 0.66), Math.round(maxV)];
    const xMarks = [0, Math.floor(pts.length / 3), Math.floor(pts.length * 2 / 3), pts.length - 1];

    $("trend-sub").textContent = `Все ${pts.length} срезов · сейчас ${fmt(vals.at(-1))} ${plural(vals.at(-1), unitW)}`;
    host.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
        <defs>
          <linearGradient id="ss-tr-grad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stop-color="var(--ss-accent)" stop-opacity="0.30" />
            <stop offset="100%" stop-color="var(--ss-accent)" stop-opacity="0" />
          </linearGradient>
        </defs>
        ${ticks.map(t => `
          <line x1="${pL}" y1="${y(t).toFixed(1)}" x2="${W - pR}" y2="${y(t).toFixed(1)}" stroke="var(--border)" />
          <text x="${pL - 8}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" fill="var(--muted)" font-size="12">${t >= 10000 ? Math.round(t / 1000) + "к" : fmt(t)}</text>
        `).join("")}
        <path d="${area}" fill="url(#ss-tr-grad)" />
        <path d="${path}" fill="none" stroke="var(--ss-accent)" stroke-width="2.2" stroke-linejoin="round" />
        <circle class="ss-pulse" cx="${x(pts.length - 1).toFixed(1)}" cy="${y(vals.at(-1)).toFixed(1)}" r="5" fill="var(--ss-accent)" />
        <circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(vals.at(-1)).toFixed(1)}" r="5" fill="var(--ss-accent)" />
        <text x="${x(pts.length - 1).toFixed(1)}" y="${(y(vals.at(-1)) - 12).toFixed(1)}" text-anchor="end" fill="var(--fg)" font-size="13" font-weight="500">${fmt(vals.at(-1))}</text>
        ${xMarks.map((idx, j) => `
          <text x="${x(idx).toFixed(1)}" y="${H - 7}" text-anchor="${j === 0 ? "start" : j === xMarks.length - 1 ? "end" : "middle"}" fill="var(--muted)" font-size="12">${fmtDayShort(pts[idx].at)}</text>
        `).join("")}
        <circle id="trend-hover" r="6" fill="none" stroke="var(--fg)" stroke-width="1.5" opacity="0" />
      </svg>
      <div class="ss-tip" id="trend-tip" hidden></div>`;

    const svg = host.querySelector("svg");
    const tip = $("trend-tip");
    const hov = $("trend-hover");
    svg.onpointermove = ev => {
      const b = svg.getBoundingClientRect();
      const relX = ((ev.clientX - b.left) / b.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pL) / (W - pL - pR)));
      const idx = Math.round(frac * (pts.length - 1));
      const p = pts[idx];
      hov.setAttribute("cx", x(idx).toFixed(1));
      hov.setAttribute("cy", y(vals[idx]).toFixed(1));
      hov.setAttribute("opacity", "1");
      tip.innerHTML = `<b>${fmtWhenNha(p.at)} по Нячангу</b><br>${fmt(p.total_clicks)} кл. · ${fmt(p.total_orders)} зак. · ${fmt(p.total_views)} просм.`;
      tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(ev.clientX - b.left - tip.offsetWidth / 2, b.width - tip.offsetWidth)) + "px";
      tip.style.top = "8px";
    };
    svg.onpointerleave = () => { hov.setAttribute("opacity", "0"); tip.hidden = true; };
  }

  function renderStatsTable() {
    const { map: growthMap } = computeDayGrowth();
    let rows = S.statsShops.filter(r => {
      if (r.status !== "Опубликован" && r.status !== "Завершён") return false;
      if (S.statsGroup !== "all" && r.group_name !== S.statsGroup) return false;
      if (S.statsFilter === "orders" && r.orders <= 0) return false;
      if (S.statsFilter === "hit" && r.clicks < 30) return false;
      if (S.statsFilter === "warm" && (r.clicks < 5 || r.clicks >= 30)) return false;
      if (S.statsFilter === "post" && r.format !== "Пост") return false;
      if (S.statsFilter === "clip" && r.format !== "Клип") return false;
      if (S.statsSearch && !`${r.n} ${r.product} ${r.group_name}`.toLowerCase().includes(S.statsSearch)) return false;
      return true;
    });

    const dir = S.statsSortDir === "desc" ? -1 : 1;
    const f = S.statsSortBy;
    rows.sort((a, b) => {
      if (f === "product") return dir * String(a.product || "").localeCompare(String(b.product || ""), "ru");
      if (f === "published") return dir * String(a.published || "").localeCompare(String(b.published || ""));
      if (f === "views") {
        // Шопсы без данных о просмотрах всегда внизу
        if (a.views == null && b.views == null) return b.clicks - a.clicks;
        if (a.views == null) return 1;
        if (b.views == null) return -1;
        return dir * (a.views - b.views) || (b.clicks - a.clicks);
      }
      const valOf = r => {
        if (f === "day") return growthMap.get(String(r.n)) || 0;
        if (f === "orders") return Number(r.orders) || 0;
        if (f === "forecast") return Number(r.forecast) || 0;
        if (f === "earned") return Number(r.earned) || 0;
        return Number(r.clicks) || 0;
      };
      return dir * (valOf(a) - valOf(b)) || (b.clicks - a.clicks);
    });

    const dirTxt = S.statsSortDir === "desc" ? "от большего к меньшему" : "от меньшего к большему";
    $("stats-table-sub").textContent = `Показано: ${rows.length} · Сортировка: ${SORT_LABELS[f]} (${dirTxt}). Название ведёт на пост в ВК.`;

    $("stats-tbody").innerHTML = rows.map(r => {
      const d = growthMap.get(String(r.n)) || 0;
      return `
        <tr>
          <td>${r.pic_url ? `<img src="${esc(r.pic_url)}" data-zoom="1" loading="lazy" />` : "—"}</td>
          <td style="max-width:290px">
            ${r.url ? `<a href="${esc(r.url)}" target="_blank"><b>${esc(r.product)}</b></a>` : `<b>${esc(r.product)}</b>`}
            <div class="muted">${esc(r.group_name)} · ${esc(r.format.toLowerCase())} · ${fmt(r.price)} ₽, ${r.rate}%${r.days_left != null ? ` · ост. ${r.days_left} дн.` : ""}</div>
          </td>
          <td class="muted" style="white-space:nowrap">${fmtDayShort(r.published)}</td>
          <td class="r ${r.views ? "" : "muted"}">${r.views == null ? "—" : fmt(r.views)}</td>
          <td class="r ${r.clicks ? "" : "muted"}"><b>${fmt(r.clicks)}</b></td>
          <td class="r">${d > 0 ? `<span class="ss-up">${signed(d)}</span>` : `<span class="muted">0</span>`}</td>
          <td class="r ${r.orders ? "" : "muted"}">${r.orders > 0 ? `<b>${r.orders}</b>${r.bought ? `<div class="muted">вык. ${r.bought}</div>` : ""}` : "0"}</td>
          <td class="r ${r.forecast ? "" : "muted"}">${r.forecast ? fmt(r.forecast) + " ₽" : "0"}</td>
          <td class="r" style="${r.earned ? "color:var(--ok);font-weight:600" : "color:var(--muted)"}">${r.earned ? fmt(r.earned) + " ₽" : "0"}</td>
        </tr>`;
    }).join("") || `<tr><td colspan="9" class="muted" style="text-align:center;padding:20px">По фильтру шопсов нет</td></tr>`;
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
  async function start() {
    const { data, error } = await sb.auth.getSession();
    if (!data.session && error) { waitForNet(); return; }
    await initSession(data.session);
  }
  start();

  // Вернулся на вкладку или появился интернет: сразу показать свежее
  let refreshedAt = 0;
  const refreshNow = () => {
    if (!S.me || document.hidden || Date.now() - refreshedAt < 3000) return;
    refreshedAt = Date.now();
    loadAll(false, LIVE_TABLES); checkStats(); checkVersion();
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveAllTexts(); else refreshNow(); });
  window.addEventListener("online", refreshNow);
  window.addEventListener("pagehide", saveAllTexts);

  // Вышла новая версия доски: открытая страница обновляется сама, если человек ничего не пишет и не смотрит
  const MY_V = +((document.querySelector('script[src*="app.js"]') || {}).src || "").replace(/^.*v=(\d+).*$/, "$1") || 0;
  async function checkVersion() {
    try {
      const t = await (await fetch(`index.html?t=${Date.now()}`, { cache: "no-store" })).text();
      const v = +((t.match(/app\.js\?v=(\d+)/) || [])[1] || 0), mark = `vk-shops-reload-${v}`;
      const unsent = ["talk-input", "nc-title", "nc-script"].some(id => $(id) && $(id).value.trim());
      if (!MY_V || v <= MY_V || busy() || unsent || sessionStorage.getItem(mark)) return;
      sessionStorage.setItem(mark, "1");
      location.reload();
    } catch (e) { /* проверим в следующий раз */ }
  }
  setInterval(checkVersion, 10 * 60_000);
})();
