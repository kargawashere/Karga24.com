import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm";

const SUPABASE_URL = "https://rqoiwebhqpqbkkhmlehf.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_QtYIxL9HRhCnqII-bqEk5A_GlK2hrvo";
const AUTHOR = "Berkan Yeşilesma";
const MAX_FILE = 50 * 1024 * 1024;

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const CATEGORY_LABELS = {
  yazilar: "Yazılar",
  bulten: "Bülten",
  veri: "Veri Raporları",
  harita: "Harita",
  podcast: "Podcast"
};

const STATUS_LABELS = { draft: "taslak", review: "incelemede", published: "yayında", scheduled: "zamanlı" };

const $ = (id) => document.getElementById(id);
const editor = $("editor");

let articles = [];
let currentId = null;
let coverUrl = null;
let filter = "all";
let savedRange = null;
let dirty = false;
let pickerCallback = null;
let modalTrigger = null;

/* ---------- Yardımcılar ---------- */

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function setStatus(text, isError = false, node = $("status")) {
  node.textContent = text;
  node.classList.toggle("error", isError);
  if (!isError && text) setTimeout(() => { if (node.textContent === text) node.textContent = ""; }, 2500);
}

function openModal(modal) {
  modalTrigger = document.activeElement;
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
  const focusTarget = modal.querySelector("button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex='-1'])");
  if (focusTarget) focusTarget.focus();
}

function closeModal(modal) {
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
  if (modalTrigger && typeof modalTrigger.focus === "function") modalTrigger.focus();
}

/* Native confirm/prompt yerine erisilebilir dialoglar (Tur 18): promise doner, Escape=vazgec */
let confirmResolve = null;
let promptResolve = null;

function askConfirm(message, confirmText = "Onayla") {
  $("confirm-message").textContent = message;
  $("confirm-ok").textContent = confirmText;
  openModal($("confirm-dialog"));
  return new Promise((resolve) => { confirmResolve = resolve; });
}

function settleConfirm(value) {
  if (!confirmResolve) return;
  const resolve = confirmResolve;
  confirmResolve = null;
  closeModal($("confirm-dialog"));
  resolve(value);
}

function askPrompt(label, initial = "") {
  $("prompt-label").textContent = label;
  const input = $("prompt-input");
  input.value = initial;
  openModal($("prompt-dialog"));
  input.focus();
  input.select();
  return new Promise((resolve) => { promptResolve = resolve; });
}

function settlePrompt(value) {
  if (!promptResolve) return;
  const resolve = promptResolve;
  promptResolve = null;
  closeModal($("prompt-dialog"));
  resolve(value);
}

$("confirm-cancel").addEventListener("click", () => settleConfirm(false));
$("confirm-ok").addEventListener("click", () => settleConfirm(true));
$("prompt-cancel").addEventListener("click", () => settlePrompt(null));
$("prompt-form").addEventListener("submit", (e) => {
  e.preventDefault();
  settlePrompt($("prompt-input").value);
});

function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusOf(a) {
  return a.status || (a.published ? "published" : "draft");
}

const PURIFY_ATTR = ["data-type", "data-title", "data-labels", "data-values", "data-points"];

function sanitizeHtml(html) {
  const s = html || "";
  if (window.DOMPurify) {
    return window.DOMPurify.sanitize(s, { ADD_ATTR: PURIFY_ATTR, FORBID_TAGS: ["form", "base"], FORBID_ATTR: ["style"] });
  }
  // DOMPurify yuklenemezse eski temel temizlige dus (asagidaki sanitize yedegiyle ayni mantik)
  const t = document.createElement("template");
  t.innerHTML = s;
  t.content.querySelectorAll("script, style, iframe, object, embed, link, meta, form, base").forEach((n) => n.remove());
  t.content.querySelectorAll("*").forEach((node) => {
    [...node.attributes].forEach((a) => {
      if (a.name.startsWith("on") || /^\s*javascript:/i.test(a.value) || a.name === "style") node.removeAttribute(a.name);
    });
  });
  return t.innerHTML;
}

function sanitize(html) {
  const t = document.createElement("template");
  t.innerHTML = sanitizeHtml(html);
  return t.content;
}

/* ---------- Giriş ---------- */

let appShown = false;
let mfaFactorId = null;

function showLogin() {
  appShown = false;
  $("mfa-view").classList.add("hidden");
  $("login-view").classList.remove("hidden");
  $("app").classList.add("hidden");
}

function showMfaView(enroll) {
  $("login-view").classList.add("hidden");
  $("app").classList.add("hidden");
  $("mfa-view").classList.remove("hidden");
  $("mfa-enroll").classList.toggle("hidden", !enroll);
  $("mfa-hint").textContent = enroll
    ? "Kurulumu tamamlamak için uygulamadaki 6 haneli kodu gir."
    : "Uygulamadaki 6 haneli kodu gir.";
}

async function startEnroll() {
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "karga24" });
  if (error) {
    $("mfa-error").textContent = "Doğrulama kurulamadı: " + error.message;
    return showMfaView(false);
  }
  mfaFactorId = data.id;
  $("mfa-qr").src = data.totp.qr_code;
  $("mfa-secret").textContent = data.totp.secret;
  showMfaView(true);
}

async function gate(session) {
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.currentLevel === "aal2") {
    if (!appShown) {
      appShown = true;
      $("mfa-view").classList.add("hidden");
      showApp(session);
    }
    return;
  }
  const { data: factors } = await sb.auth.mfa.listFactors();
  const verified = factors && factors.totp ? factors.totp.find((f) => f.status === "verified") : null;
  if (verified) {
    mfaFactorId = verified.id;
    return showMfaView(false);
  }
  return startEnroll();
}

$("mfa-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code: $("mfa-code").value.trim() });
  if (error) {
    $("mfa-error").textContent = "Kod hatalı veya süresi dolmuş.";
    return;
  }
  $("mfa-error").textContent = "";
  $("mfa-code").value = "";
  const { data: s } = await sb.auth.getSession();
  if (s.session) gate(s.session);
});

$("mfa-cancel").addEventListener("click", () => sb.auth.signOut());

async function showApp(session) {
  if (!$("app").classList.contains("hidden")) return;
  $("login-view").classList.add("hidden");
  $("app").classList.remove("hidden");
  $("who").textContent = session.user.email;
  await loadArticles();
  if (currentId === null) {
    newArticle();
    restoreNewDraft();
  }
}

async function restoreNewDraft() {
  const raw = localStorage.getItem("karga24-draft-new");
  if (!raw) return;
  if (!(await askConfirm("Kaydedilmemiş bir yeni yazı taslağı var. Geri yüklensin mi?", "Geri yükle"))) return;
  fillForm(JSON.parse(raw).payload);
  setDirty(true);
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-btn").disabled = true;
  $("login-error").textContent = "";
  const { error } = await sb.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value
  });
  $("login-btn").disabled = false;
  if (error) $("login-error").textContent = "Giriş başarısız: " + error.message;
});

$("logout").addEventListener("click", () => sb.auth.signOut());

/* ---------- Sekmeler ---------- */

function showTab(name) {
  document.querySelectorAll(".tabs button").forEach((b) => {
    const active = b.dataset.tab === name;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  ["dashboard", "articles", "media", "news", "map"].forEach((t) => $("tab-" + t).classList.toggle("hidden", t !== name));
  if (name === "dashboard") renderDashboard();
  if (name === "media") loadMedia();
  if (name === "news") loadNews();
  if (name === "map") loadMapAdmin();
}

document.querySelectorAll(".tabs button").forEach((b, index, tabs) => {
  b.addEventListener("click", () => showTab(b.dataset.tab));
  b.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    let next;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else next = (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].focus();
    showTab(tabs[next].dataset.tab);
  });
});

/* ---------- Pano ---------- */

async function loadAnalytics() {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await sb.from("page_views").select("path").gte("created_at", since).limit(20000);
  if (error) return;
  $("views-total").textContent = data.length;
  const counts = {};
  data.forEach((v) => { counts[v.path] = (counts[v.path] || 0) + 1; });
  $("views-pages").textContent = Object.keys(counts).length;
  const list = $("views-list");
  list.replaceChildren();
  Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .forEach(([path, n]) => {
      const match = path.match(/^\/yazi\/(\d+)$/);
      const article = match ? articles.find((a) => String(a.id) === match[1]) : null;
      const label = article ? article.title : path;
      const row = el("div", "history-item");
      row.append(el("span", null, label), el("span", "mono", n + " görüntüleme"));
      list.append(row);
    });
}

function renderDashboard() {
  loadAnalytics();
  const count = (s) => articles.filter((a) => statusOf(a) === s).length;
  $("stat-total").textContent = articles.length;
  $("stat-published").textContent = count("published");
  $("stat-drafts").textContent = count("draft") + count("review");
  $("stat-scheduled").textContent = count("scheduled");

  const box = $("recent-list");
  box.replaceChildren();
  [...articles]
    .sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at))
    .slice(0, 8)
    .forEach((a) => {
      const row = el("button", "recent-item");
      row.type = "button";
      const info = el("span");
      info.append(el("span", "recent-title", a.title || "(başlıksız)"), el("span", "mono", STATUS_LABELS[statusOf(a)] + " · " + (CATEGORY_LABELS[a.category] || "")));
      row.append(info, el("span", "mono", new Date(a.updated_at || a.created_at).toLocaleDateString("tr-TR")));
      row.addEventListener("click", () => {
        showTab("articles");
        openArticle(a);
      });
      box.append(row);
    });
}

/* ---------- Yazı listesi ---------- */

function buildFilters() {
  const box = $("filters");
  box.replaceChildren();
  [["all", "Tümü"], ...Object.entries(CATEGORY_LABELS)].forEach(([key, label]) => {
    const b = el("button", "chip" + (filter === key ? " active" : ""), label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(filter === key));
    b.addEventListener("click", () => {
      filter = key;
      buildFilters();
      renderList();
    });
    box.append(b);
  });
}

async function loadArticles() {
  const { data, error } = await sb.from("articles").select("*").order("created_at", { ascending: false });
  if (error) return setStatus("Yazılar yüklenemedi: " + error.message, true);
  articles = data;
  buildFilters();
  renderList();
  renderDashboard();
}

function renderList() {
  const list = $("article-list");
  const items = articles.filter((a) => filter === "all" || a.category === filter);
  list.replaceChildren();
  if (!items.length) {
    list.append(el("p", "mono", "Bu kategoride yazı yok."));
    return;
  }
  items.forEach((a) => {
    const st = statusOf(a);
    const btn = el("button", "art" + (a.id === currentId ? " active" : ""));
    btn.type = "button";
    const pillClass = st === "published" ? " on" : st === "review" ? " review" : st === "scheduled" ? " sched" : "";
    const row = el("span", "row");
    row.append(el("span", "pill" + pillClass, STATUS_LABELS[st]), el("span", "mono", (CATEGORY_LABELS[a.category] || "") + " · " + new Date(a.created_at).toLocaleDateString("tr-TR")));
    if (a.featured) row.append(el("span", "pill on", "öne çıkan"));
    btn.append(el("span", "art-title", a.title || "(başlıksız)"), row);
    btn.addEventListener("click", () => openArticle(a));
    list.append(btn);
  });
}

/* ---------- Form ---------- */

function setCover(url) {
  coverUrl = url || null;
  const box = $("cover-preview");
  box.replaceChildren();
  if (coverUrl) {
    const img = el("img");
    img.src = coverUrl;
    img.alt = "";
    box.append(img);
  } else {
    box.append(el("span", null, "kapak yok"));
  }
  $("cover-remove").classList.toggle("hidden", !coverUrl);
}

function refreshDerived() {
  const text = editor.innerText.trim();
  const words = text ? text.split(/\s+/).length : 0;
  $("wordcount").textContent = `${words} kelime · ~${Math.max(1, Math.round(words / 200))} dk okuma`;
  $("excerpt-count").textContent = `${$("excerpt").value.length}/300`;
  $("meta-count").textContent = `${$("meta-desc").value.length}/160`;
  $("schedule-wrap").classList.toggle("hidden", $("status-select").value !== "scheduled");
}

function setDirty(value) {
  dirty = value;
  if (!value) $("draft-info").textContent = "";
}

function fillForm(x) {
  $("title").value = x.title || "";
  $("excerpt").value = x.excerpt || "";
  $("category").value = x.category || "yazilar";
  $("status-select").value = x.status || (x.published ? "published" : "draft");
  $("scheduled-at").value = x.scheduled_at ? toLocalInput(x.scheduled_at) : "";
  $("author").value = x.author || AUTHOR;
  $("featured").checked = !!x.featured;
  $("tags").value = (x.tags || []).join(", ");
  $("meta-desc").value = x.meta_description || "";
  editor.innerHTML = sanitizeHtml(x.body || "");
  setCover(x.cover_url);
  refreshDerived();
}

function buildPayload() {
  const status = $("status-select").value;
  const scheduledLocal = $("scheduled-at").value;
  return {
    title: $("title").value.trim(),
    excerpt: $("excerpt").value.trim(),
    category: $("category").value,
    status,
    published: status === "published",
    scheduled_at: status === "scheduled" && scheduledLocal ? new Date(scheduledLocal).toISOString() : null,
    featured: $("featured").checked,
    author: $("author").value.trim() || AUTHOR,
    tags: $("tags").value.split(",").map((t) => t.trim()).filter(Boolean),
    meta_description: $("meta-desc").value.trim(),
    body: sanitizeHtml(editor.innerHTML),
    cover_url: coverUrl,
    updated_at: new Date().toISOString()
  };
}

function openArticle(a) {
  currentId = a.id;
  fillForm(a);
  $("delete-btn").classList.remove("hidden");
  const link = $("view-link");
  link.classList.toggle("hidden", statusOf(a) !== "published");
  link.href = "/yazi/" + a.id;
  setDirty(false);
  restoreDraftIfNewer(a);
  renderList();
  loadVersions(a.id);
}

function newArticle() {
  currentId = null;
  fillForm({ author: AUTHOR, status: "draft" });
  $("delete-btn").classList.add("hidden");
  $("view-link").classList.add("hidden");
  setDirty(false);
  $("history-list").replaceChildren();
  renderList();
  $("title").focus();
}

$("new-btn").addEventListener("click", newArticle);

["input", "change"].forEach((evt) => {
  $("tab-articles").addEventListener(evt, () => {
    setDirty(true);
    refreshDerived();
  });
});

/* ---------- Kaydet, taslak, sürüm ---------- */

async function saveArticle() {
  const payload = buildPayload();
  if (!payload.title) return setStatus("Başlık gerekli.", true);
  if (payload.status === "scheduled" && !payload.scheduled_at) return setStatus("Zamanlanmış yayın için tarih seç.", true);

  $("save-btn").disabled = true;
  const query = currentId
    ? sb.from("articles").update(payload).eq("id", currentId).select().single()
    : sb.from("articles").insert(payload).select().single();
  const { data, error } = await query;
  $("save-btn").disabled = false;
  if (error) return setStatus("Kaydedilemedi: " + error.message, true);

  if (payload.featured) {
    await sb.from("articles").update({ featured: false }).eq("featured", true).neq("id", data.id);
  }
  await sb.from("article_versions").insert({ article_id: data.id, title: payload.title, excerpt: payload.excerpt, body: payload.body });
  localStorage.removeItem("karga24-draft-" + (currentId ?? "new"));
  setStatus("Kaydedildi ✓");
  await loadArticles();
  openArticle(data);
}

$("save-btn").addEventListener("click", saveArticle);

$("delete-btn").addEventListener("click", async () => {
  if (!currentId) return;
  if (!(await askConfirm("Bu yazı ve tüm sürümleri kalıcı olarak silinsin mi?", "Sil"))) return;
  const { error } = await sb.from("articles").delete().eq("id", currentId);
  if (error) return setStatus("Silinemedi: " + error.message, true);
  localStorage.removeItem("karga24-draft-" + currentId);
  newArticle();
  loadArticles();
});

setInterval(() => {
  if (!dirty || $("app").classList.contains("hidden")) return;
  localStorage.setItem("karga24-draft-" + (currentId ?? "new"), JSON.stringify({ savedAt: Date.now(), payload: buildPayload() }));
  $("draft-info").textContent = "Taslak yerel olarak kaydedildi · " + new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}, 4000);

async function restoreDraftIfNewer(a) {
  const key = "karga24-draft-" + a.id;
  const raw = localStorage.getItem(key);
  if (!raw) return;
  const draft = JSON.parse(raw);
  const serverTime = Date.parse(a.updated_at || a.created_at);
  if (draft.savedAt <= serverTime) return localStorage.removeItem(key);
  if (!(await askConfirm("Bu yazı için kaydedilmemiş bir taslak var. Geri yüklensin mi?", "Geri yükle"))) return;
  fillForm(draft.payload);
  setDirty(true);
}

async function loadVersions(id) {
  const box = $("history-list");
  box.replaceChildren();
  if (!id) return;
  const { data } = await sb
    .from("article_versions")
    .select("*")
    .eq("article_id", id)
    .order("created_at", { ascending: false })
    .limit(15);
  (data || []).forEach((v) => {
    const row = el("div", "history-item");
    row.append(el("span", "mono", new Date(v.created_at).toLocaleString("tr-TR") + " · " + (v.title || "")));
    const btn = el("button", "btn ghost small", "Geri yükle");
    btn.type = "button";
    btn.addEventListener("click", () => {
      $("title").value = v.title || "";
      $("excerpt").value = v.excerpt || "";
      editor.innerHTML = sanitizeHtml(v.body || "");
      setDirty(true);
      refreshDerived();
      setStatus("Sürüm yüklendi. Kalıcı olması için Kaydet'e bas.");
    });
    row.append(btn);
    box.append(row);
  });
}

/* ---------- Önizleme ve odak modu ---------- */

$("preview-btn").addEventListener("click", () => {
  const body = $("preview-body");
  body.replaceChildren();
  body.append(el("div", "mono", CATEGORY_LABELS[$("category").value]));
  body.append(el("h1", null, $("title").value || "(başlıksız)"));
  body.append(el("div", "byline", ($("author").value || AUTHOR) + " · " + new Date().toLocaleDateString("tr-TR")));
  if (coverUrl) {
    const img = el("img", "pcover");
    img.src = coverUrl;
    img.alt = "";
    body.append(img);
  }
  if ($("excerpt").value) body.append(el("div", "pexcerpt", $("excerpt").value));
  const content = el("div", "editor");
  content.append(sanitize(editor.innerHTML));
  body.append(content);
  openModal($("preview"));
});

$("preview-close").addEventListener("click", () => closeModal($("preview")));

$("focus-btn").addEventListener("click", () => {
  const on = document.body.classList.toggle("focus-mode");
  $("focus-btn").setAttribute("aria-pressed", String(on));
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.body.classList.remove("focus-mode");
    $("focus-btn").setAttribute("aria-pressed", "false");
    if (!$("preview").classList.contains("hidden")) closeModal($("preview"));
    if (!$("picker").classList.contains("hidden")) closeModal($("picker"));
    if (!$("confirm-dialog").classList.contains("hidden")) settleConfirm(false);
    if (!$("prompt-dialog").classList.contains("hidden")) settlePrompt(null);
  }

  const openModalEl = document.querySelector(".modal:not(.hidden)");
  if (openModalEl && e.key === "Tab") {
    const focusable = [...openModalEl.querySelectorAll("button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter((el) => el.offsetParent !== null);
    if (focusable.length) {
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    if (!$("app").classList.contains("hidden")) saveArticle();
  }
});

/* ---------- Editör araçları ---------- */

function saveRange() {
  const sel = window.getSelection();
  if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
}

function restoreRange() {
  if (!savedRange) return;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(savedRange);
}

function insertHtml(html) {
  editor.focus();
  restoreRange();
  const sel = window.getSelection();
  if (sel.rangeCount && editor.contains(sel.anchorNode)) {
    document.execCommand("insertHTML", false, html + "<p><br></p>");
  } else {
    editor.insertAdjacentHTML("beforeend", html + "<p><br></p>");
  }
  saveRange();
  refreshDerived();
  setDirty(true);
}

editor.addEventListener("keyup", saveRange);
editor.addEventListener("mouseup", saveRange);
editor.addEventListener("input", () => { saveRange(); refreshDerived(); });

$("toolbar").addEventListener("mousedown", (e) => {
  if (e.target.closest("button")) e.preventDefault();
});

document.querySelectorAll("#toolbar [data-cmd]").forEach((btn) => {
  btn.addEventListener("click", () => {
    editor.focus();
    document.execCommand(btn.dataset.cmd, false, null);
  });
});

document.querySelectorAll("#toolbar [data-block]").forEach((btn) => {
  btn.addEventListener("click", () => {
    editor.focus();
    const current = document.queryCommandValue("formatBlock").toLowerCase();
    const target = btn.dataset.block;
    document.execCommand("formatBlock", false, current === target ? "p" : target);
  });
});

document.querySelector('#toolbar [data-action="link"]').addEventListener("click", async () => {
  saveRange();
  const url = await askPrompt("Bağlantı adresi (https://...)");
  if (!url) return;
  editor.focus();
  restoreRange();
  document.execCommand("createLink", false, url);
});

document.querySelector('#toolbar [data-action="media"]').addEventListener("click", () => {
  saveRange();
  openPicker((m) => insertHtml(mediaHtml(m)));
});

/* ---------- Medya ---------- */

function kindOf(file) {
  if (file.type.startsWith("video")) return "video";
  if (file.type.startsWith("audio")) return "audio";
  if (file.type === "application/pdf") return "pdf";
  return "image";
}

const ALLOWED_MEDIA = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "video/mp4": ["mp4"],
  "video/webm": ["webm"],
  "audio/mpeg": ["mp3"],
  "audio/mp4": ["m4a"],
  "audio/ogg": ["ogg"],
  "audio/wav": ["wav"],
  "application/pdf": ["pdf"]
};

async function uploadMedia(file) {
  if (file.size > MAX_FILE) throw new Error("Dosya 50 MB'den büyük.");
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const allowedExts = ALLOWED_MEDIA[file.type];
  if (!allowedExts || !allowedExts.includes(ext)) throw new Error("Bu dosya türüne izin verilmiyor (yalnız görsel, video, ses ve PDF).");
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from("media").upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  if (error) throw error;
  const url = sb.storage.from("media").getPublicUrl(path).data.publicUrl;
  const { data, error: insertError } = await sb
    .from("media")
    .insert({ url, path, kind: kindOf(file), alt: "", credit: "" })
    .select()
    .single();
  if (insertError) throw insertError;
  return data;
}

function mediaThumb(m) {
  const box = el("div", "media-thumb");
  if (m.kind === "pdf") {
    box.append(el("div", "pdf-thumb", "PDF"));
    return box;
  }
  if (m.kind === "audio") {
    const a = el("audio");
    a.src = m.url;
    a.controls = true;
    a.preload = "metadata";
    a.style.width = "100%";
    box.append(a);
    return box;
  }
  if (m.kind === "video") {
    const v = el("video");
    v.src = m.url;
    v.controls = true;
    v.preload = "metadata";
    box.append(v);
  } else {
    const img = el("img");
    img.src = m.url;
    img.alt = m.alt || "";
    box.append(img);
  }
  return box;
}

function mediaHtml(m) {
  const caption = [m.alt, m.credit ? "Fotoğraf: " + m.credit : ""].filter(Boolean).join(" · ");
  if (m.kind === "pdf") {
    return `<p><a class="pdf-link" href="${esc(m.url)}" target="_blank" rel="noopener">📄 ${esc(caption || "PDF'i indir")}</a></p>`;
  }
  const fallback = { video: "Video", audio: "Ses kaydi", image: "Görsel" }[m.kind] || "Görsel";
  const media = m.kind === "video"
    ? `<video src="${esc(m.url)}" controls preload="metadata"></video>`
    : m.kind === "audio"
      ? `<audio src="${esc(m.url)}" controls preload="metadata"></audio>`
      : `<img src="${esc(m.url)}" alt="${esc(m.alt || "")}">`;
  return `<figure>${media}<figcaption>${esc(caption || fallback)}</figcaption></figure>`;
}

function chartHtml(title, type, labels, values) {
  return `<div class="chart-block" data-type="${esc(type)}" data-title="${esc(title)}" data-labels="${esc(labels)}" data-values="${esc(values)}">[Grafik: ${esc(title)}]</div>`;
}

function mapHtml(points) {
  return `<div class="map-block" data-points="${esc(JSON.stringify(points))}">[Harita: ${points.length} nokta]</div>`;
}

document.querySelector('#toolbar [data-action="chart"]').addEventListener("click", async () => {
  saveRange();
  const title = await askPrompt("Grafik başlığı");
  if (title === null) return;
  const typeRaw = await askPrompt("Grafik türü: bar (çubuk) ya da line (çizgi)", "bar");
  if (typeRaw === null) return;
  const type = typeRaw.trim().toLowerCase() === "line" ? "line" : "bar";
  const labels = await askPrompt("Etiketler (virgülle ayır) — örn: 2022, 2023, 2024");
  if (labels === null) return;
  const values = await askPrompt("Değerler (virgülle ayır, sayı) — örn: 12, 18, 25");
  if (values === null) return;
  if (!labels || !values) return;
  insertHtml(chartHtml(title, type, labels, values));
});

document.querySelector('#toolbar [data-action="map"]').addEventListener("click", async () => {
  saveRange();
  const raw = await askPrompt("Noktalar, her biri ayrı: enlem,boylam,açıklama — örn: 33.5,36.3,Şam; 31.9,35.2,Kudüs");
  if (raw === null) return;
  const points = raw.split(";").map((p) => p.split(",")).filter((p) => p.length >= 2 && !isNaN(parseFloat(p[0])) && !isNaN(parseFloat(p[1])))
    .map((p) => ({ lat: parseFloat(p[0]), lng: parseFloat(p[1]), label: (p.slice(2).join(",") || "").trim() }));
  if (!points.length) return setStatus("Geçerli nokta bulunamadı.", true);
  insertHtml(mapHtml(points));
});

$("media-doc").addEventListener("change", (e) => handleMediaUpload(e, "media-status"));

async function loadMedia() {
  const { data, error } = await sb.from("media").select("*").order("created_at", { ascending: false });
  if (error) return setStatus("Medya yüklenemedi: " + error.message, true, $("media-status"));
  renderMediaGrid(data || []);
}

function renderMediaGrid(items) {
  const grid = $("media-grid");
  grid.replaceChildren();
  if (!items.length) {
    grid.append(el("p", "mono", "Henüz medya yok. Yükle ya da depoyu tara."));
    return;
  }
  items.forEach((m) => {
    const card = el("div", "media-card");
    const body = el("div", "media-body");
    const kind = el("span", "kind", m.kind === "video" ? "video" : "görsel");
    const alt = el("input");
    alt.placeholder = "Açıklama (alt metin)";
    alt.setAttribute("aria-label", "Alternatif metin");
    alt.value = m.alt || "";
    const credit = el("input");
    credit.placeholder = "Fotoğraf kredisi / kaynak";
    credit.setAttribute("aria-label", "Açıklama (fotoğraf kredisi / kaynak)");
    credit.value = m.credit || "";

    const actions = el("div", "media-actions");
    const fileName = ((m.path || m.url || "dosya").split("/").pop()) || "dosya";
    const save = el("button", "btn ghost small", "Kaydet");
    save.type = "button";
    save.setAttribute("aria-label", "Kaydet: " + fileName);
    save.addEventListener("click", async () => {
      const { error } = await sb.from("media").update({ alt: alt.value.trim(), credit: credit.value.trim() }).eq("id", m.id);
      setStatus(error ? "Hata: " + error.message : "Kaydedildi ✓", !!error, $("media-status"));
    });
    const copy = el("button", "btn ghost small", "Bağlantıyı kopyala");
    copy.type = "button";
    copy.setAttribute("aria-label", "Bağlantıyı kopyala: " + fileName);
    copy.addEventListener("click", () => navigator.clipboard.writeText(m.url));
    const del = el("button", "btn danger small", "Sil");
    del.type = "button";
    del.setAttribute("aria-label", "Sil: " + fileName);
    del.addEventListener("click", async () => {
      if (!(await askConfirm("Bu dosya kalıcı olarak silinsin mi? Yazılarda kullanıldıysa görünmez olur.", "Sil"))) return;
      await sb.storage.from("media").remove([m.path]);
      const { error } = await sb.from("media").delete().eq("id", m.id);
      if (error) return setStatus("Silinemedi: " + error.message, true, $("media-status"));
      loadMedia();
    });
    actions.append(save, copy, del);

    body.append(kind, alt, credit, actions);
    card.append(mediaThumb(m), body);
    grid.append(card);
  });
}

$("media-img").addEventListener("change", (e) => handleMediaUpload(e, "media-status"));
$("media-vid").addEventListener("change", (e) => handleMediaUpload(e, "media-status"));

async function handleMediaUpload(e, statusId) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  setStatus("Yükleniyor…", false, $(statusId));
  try {
    await uploadMedia(file);
    setStatus("Yüklendi ✓", false, $(statusId));
    loadMedia();
  } catch (err) {
    setStatus("Yüklenemedi: " + err.message, true, $(statusId));
  }
}

$("media-import").addEventListener("click", async () => {
  const { data: files, error } = await sb.storage.from("media").list("", { limit: 1000 });
  if (error) return setStatus("Depo okunamadı: " + error.message, true, $("media-status"));
  const { data: rows } = await sb.from("media").select("path");
  const known = new Set((rows || []).map((r) => r.path));
  const missing = files.filter((f) => f.id && !known.has(f.name));
  for (const f of missing) {
    const url = sb.storage.from("media").getPublicUrl(f.name).data.publicUrl;
    const kind = /\.(mp4|webm|mov)$/i.test(f.name) ? "video"
      : /\.(mp3|wav|m4a|aac|ogg)$/i.test(f.name) ? "audio"
      : /\.pdf$/i.test(f.name) ? "pdf" : "image";
    await sb.from("media").insert({ url, path: f.name, kind, alt: "", credit: "" });
  }
  setStatus(`${missing.length} dosya içe aktarıldı.`, false, $("media-status"));
  loadMedia();
});

$("cover-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  setStatus("Kapak yükleniyor…");
  try {
    const m = await uploadMedia(file);
    setCover(m.url);
    setDirty(true);
    setStatus("Kapak eklendi ✓");
  } catch (err) {
    setStatus("Yüklenemedi: " + err.message, true);
  }
});

$("cover-remove").addEventListener("click", () => {
  setCover(null);
  setDirty(true);
});

/* ---------- Medya seçici ---------- */

function openPicker(onPick) {
  pickerCallback = onPick;
  openModal($("picker"));
  renderPicker();
}

async function renderPicker() {
  const grid = $("picker-grid");
  grid.replaceChildren();
  const { data } = await sb.from("media").select("*").order("created_at", { ascending: false });
  (data || []).forEach((m) => {
    const b = el("button", "picker-item");
    b.type = "button";
    b.append(mediaThumb(m), el("span", null, m.alt || m.path));
    b.addEventListener("click", () => {
      closeModal($("picker"));
      if (pickerCallback) pickerCallback(m);
    });
    grid.append(b);
  });
  if (!data || !data.length) grid.append(el("p", "mono", "Henüz medya yok. Yeni yükle."));
}

$("picker-close").addEventListener("click", () => $("picker").classList.add("hidden"));

$("picker-upload").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  setStatus("Yükleniyor…", false, $("picker-status"));
  try {
    await uploadMedia(file);
    setStatus("Yüklendi, seçebilirsin.", false, $("picker-status"));
    renderPicker();
  } catch (err) {
    setStatus("Yüklenemedi: " + err.message, true, $("picker-status"));
  }
});

/* ---------- Son dakika ---------- */

async function loadNews() {
  const { data, error } = await sb.from("breaking_news").select("*").order("created_at", { ascending: false });
  const list = $("news-list");
  list.replaceChildren();
  if (error) return setStatus("Yüklenemedi: " + error.message, true, $("news-status"));
  data.forEach((n) => {
    const row = el("div", "item");
    const info = el("div");
    info.append(el("h3", null, n.source + ": " + (n.body_tr || n.body)), document.createElement("br"), el("span", "pill" + (n.active ? " on" : ""), n.active ? "yayında" : "gizli"));
    const actions = el("div", "row-actions");
    const toggle = el("button", "btn ghost", n.active ? "Gizle" : "Göster");
    toggle.type = "button";
    toggle.setAttribute("aria-label", (n.active ? "Gizle: " : "Göster: ") + (n.source || "son dakika"));
    toggle.addEventListener("click", async () => {
      const { error } = await sb.from("breaking_news").update({ active: !n.active }).eq("id", n.id);
      if (error) return setStatus("Hata: " + error.message, true, $("news-status"));
      loadNews();
    });
    const del = el("button", "btn danger", "Sil");
    del.type = "button";
    del.setAttribute("aria-label", "Sil: " + (n.source || "son dakika"));
    del.addEventListener("click", async () => {
      if (!(await askConfirm("Bu son dakika silinsin mi?", "Sil"))) return;
      const { error } = await sb.from("breaking_news").delete().eq("id", n.id);
      if (error) return setStatus("Silinemedi: " + error.message, true, $("news-status"));
      loadNews();
    });
    actions.append(toggle, del);
    row.append(info, actions);
    list.append(row);
  });
}

$("news-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error } = await sb.from("breaking_news").insert({
    source: $("news-source").value.trim(),
    body: $("news-body").value.trim(),
    active: $("news-active").checked
  });
  if (error) return setStatus("Eklenemedi: " + error.message, true, $("news-status"));
  e.target.reset();
  $("news-active").checked = true;
  setStatus("Eklendi ✓", false, $("news-status"));
  loadNews();
});

/* ---------- Harita ---------- */

const MAP_GEOM_TYPES = ["Polygon", "MultiPolygon"];

function syncMapKindFields() {
  const region = $("map-kind").value === "region";
  $("map-coord-fields").style.display = region ? "none" : "";
  $("map-geom-field").style.display = region ? "" : "none";
}

function parseMapGeometry(raw) {
  let g;
  try {
    g = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!g || !MAP_GEOM_TYPES.includes(g.type) || !Array.isArray(g.coordinates)) return null;
  return g;
}

async function loadMapAdmin() {
  const { data, error } = await sb.from("map_features").select("*").order("created_at", { ascending: true });
  const list = $("map-list");
  list.replaceChildren();
  if (error) return setStatus("Yüklenemedi: " + error.message, true, $("map-status"));
  data.forEach((f) => {
    const row = el("div", "item");
    const info = el("div");
    const where = f.kind === "region" ? "bölge" : f.lat + ", " + f.lng;
    info.append(
      el("h3", null, f.name + " · " + (f.faction || "—")),
      document.createElement("br"),
      el("span", "pill" + (f.published ? " on" : ""), (f.published ? "yayında" : "gizli") + " · " + where)
    );
    const actions = el("div", "row-actions");
    const toggle = el("button", "btn ghost", f.published ? "Gizle" : "Göster");
    toggle.type = "button";
    toggle.setAttribute("aria-label", (f.published ? "Gizle: " : "Göster: ") + f.name);
    toggle.addEventListener("click", async () => {
      const { error } = await sb.from("map_features").update({ published: !f.published }).eq("id", f.id);
      if (error) return setStatus("Hata: " + error.message, true, $("map-status"));
      loadMapAdmin();
    });
    const del = el("button", "btn danger", "Sil");
    del.type = "button";
    del.setAttribute("aria-label", "Sil: " + f.name);
    del.addEventListener("click", async () => {
      if (!(await askConfirm("Bu harita kaydı silinsin mi?", "Sil"))) return;
      const { error } = await sb.from("map_features").delete().eq("id", f.id);
      if (error) return setStatus("Silinemedi: " + error.message, true, $("map-status"));
      loadMapAdmin();
    });
    actions.append(toggle, del);
    row.append(info, actions);
    list.append(row);
  });
}

$("map-kind").addEventListener("change", syncMapKindFields);
syncMapKindFields();

$("map-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const kind = $("map-kind").value;
  const payload = {
    name: $("map-name").value.trim(),
    kind,
    faction: $("map-faction").value.trim() || null,
    color: $("map-color").value,
    description: $("map-desc").value.trim() || null,
    published: $("map-published").checked,
    lat: null,
    lng: null,
    geometry: null
  };
  if (kind === "marker") {
    payload.lat = parseFloat($("map-lat").value);
    payload.lng = parseFloat($("map-lng").value);
    if (!Number.isFinite(payload.lat) || !Number.isFinite(payload.lng)) return setStatus("Enlem ve boylam girin.", true, $("map-status"));
    if (Math.abs(payload.lat) > 90 || Math.abs(payload.lng) > 180) return setStatus("Koordinat aralık dışında.", true, $("map-status"));
  } else {
    payload.geometry = parseMapGeometry($("map-geometry").value.trim());
    if (!payload.geometry) return setStatus("Geçerli bir Polygon veya MultiPolygon GeoJSON girin.", true, $("map-status"));
  }
  const { error } = await sb.from("map_features").insert(payload);
  if (error) return setStatus("Eklenemedi: " + error.message, true, $("map-status"));
  e.target.reset();
  $("map-published").checked = true;
  syncMapKindFields();
  setStatus("Eklendi ✓", false, $("map-status"));
  loadMapAdmin();
});

["excerpt", "meta-desc"].forEach((id) => $(id).addEventListener("input", refreshDerived));
$("status-select").addEventListener("change", refreshDerived);

$("export-btn").addEventListener("click", async () => {
  const [{ data: items }, { data: media }] = await Promise.all([
    sb.from("articles").select("*"),
    sb.from("media").select("*")
  ]);
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), articles: items, media }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "karga24-yedek-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------- Oturum ---------- */

sb.auth.onAuthStateChange((_event, session) => {
  if (session) showApp(session);
  else showLogin();
});

const { data } = await sb.auth.getSession();
if (data.session) showApp(data.session);
else showLogin();
