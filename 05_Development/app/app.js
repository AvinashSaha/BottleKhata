"use strict";
const sb = window.supabase.createClient(BK_CONFIG.SUPABASE_URL, BK_CONFIG.SUPABASE_KEY);
const app = document.getElementById("app");

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const inr = (n) => n === null || n === undefined ? "" :
  Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2800);
}
function friendly(error) {
  const m = (error && error.message) || "Something went wrong";
  if (/purchases_invoice_no_key|purchases_tp_no_key/.test(m)) return "This invoice or transport pass was already entered.";
  if (/duplicate key/i.test(m)) return "That brand already exists in this category.";
  if (/row-level security/i.test(m)) return "Your login is not allowed to do that. Ask the owner to check your staff row.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "No internet connection. Try again.";
  return m;
}
const LOGO = () => h("div", { class: "logo" },
  h("div", { class: "mark", "aria-hidden": "true" }, "₹"),
  h("b", null, "Bottle", h("i", null, "Khata")));

const state = { view: "home", staff: null, categories: [], packTypes: [], products: [], q: "", cat: "all", showOff: false };

// ---------- login ----------
function showLogin(message) {
  const email = h("input", { class: "inp", type: "email", autocomplete: "username", required: true, id: "em" });
  const pass = h("input", { class: "inp", type: "password", autocomplete: "current-password", required: true, id: "pw" });
  const err = h("div", { class: "err", hidden: !message }, message || "");
  const btn = h("button", { class: "btn p", type: "submit", style: "height:48px" }, "Sign in");
  const form = h("form", { class: "card", onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; btn.textContent = "Signing in...";
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
    if (error) {
      err.hidden = false;
      err.textContent = /invalid login/i.test(error.message) ? "Wrong email or password." : friendly(error);
      btn.disabled = false; btn.textContent = "Sign in";
    } else start();
  } },
    LOGO(),
    h("div", null, h("h1", { style: "font-size:20px" }, "Sign in"), h("div", { class: "sub" }, "Mekhliganj C.S. ON Shop")),
    err,
    h("label", { class: "fld", for: "em" }, "Email", email),
    h("label", { class: "fld", for: "pw" }, "Password", pass),
    btn);
  app.replaceChildren(h("div", { class: "login" }, form));
}

// ---------- shell ----------
function shell(title, actions, body, active) {
  const nav = (label, key) => h("button", { class: "nv" + (key === active ? " on" : key ? "" : " dim"), type: "button",
    title: key ? "" : "Coming next", "aria-current": key === active ? "page" : null,
    onclick: key ? () => { state.view = key; if (key === "home") HM.loaded = false; if (key === "lowstock") LS.loaded = false; if (key === "scan") BS.loaded = false; if (key === "closing") CL.loaded = false; if (key === "sales") SL.loaded = false; if (key === "banks") BW.loaded = false; if (key === "reports") RP.loaded = false; if (key === "opening") OPN.loaded = false; if (key === "bills") PL.loaded = false; render(); } : null }, label);
  return h("div", { class: "shell" },
    h("nav", { class: "side", "aria-label": "Main" },
      LOGO(),
      nav("Home", "home"),
      h("div", { class: "grp" }, "Manage"),
      nav("Products", "products"), nav("Barcodes", "barcodes"),
      state.staff.role === "owner" ? nav("Opening stock", "opening") : null,
      state.staff.role === "owner" ? nav("Backup", "backup") : null,
      h("div", { class: "grp" }, "Daily work"),
      nav("New purchase", "purchase"), nav("Purchases", "bills"), nav("Day closing", "closing"), nav("Record sale", "sales"), nav("Scan list", "scan"),
      h("div", { class: "grp" }, "Insights"),
      nav("Low stock", "lowstock"), nav("Banks and wallet", "banks"), nav("Reports", "reports"),
      h("div", { class: "who" },
        h("div", { style: "font-weight:600;color:var(--ink)" }, state.staff.name),
        h("div", { class: "sub" }, state.staff.role === "owner" ? "Owner" : "Staff"),
        h("button", { class: "btn sm", type: "button", onclick: async () => { await sb.auth.signOut(); showLogin(); } }, "Sign out"))),
    h("div", { class: "main" },
      h("header", { class: "top" }, h("h1", { style: "flex:1" }, title), actions),
      h("div", { class: "content" }, body)));
}
function render() { if (state.view === "home") { if (!HM.loaded) hmLoad(); else renderHome(); } else if (state.view === "scan") { if (!BS.loaded) bsLoad(); else renderScan(); } else if (state.view === "barcodes") renderBarcodes(); else if (state.view === "lowstock") { if (!LS.loaded) lsLoad(); else renderLowStock(); } else if (state.view === "backup" && state.staff.role === "owner") renderBackup(); else if (state.view === "purchase") renderPurchase(); else if (state.view === "closing") { if (!CL.loaded || CL.stale) { CL.stale = false; clLoad(); } else renderClosing(); } else if (state.view === "sales") { if (!SL.loaded) slLoad(); else renderSales(); } else if (state.view === "banks") { if (!BW.loaded) bwLoad(); else renderBanks(); } else if (state.view === "reports") { if (!RP.loaded) rpLoad(); else renderReports(); } else if (state.view === "opening" && state.staff.role === "owner") { if (!OPN.loaded) opLoad(); else renderOpening(); } else if (state.view === "bills") { if (!PL.loaded) plLoad(); else renderBills(); } else renderProducts(); }

// ---------- data ----------
async function loadAll() {
  const [c, p, v] = await Promise.all([
    sb.from("categories").select("id,name,grp,sort_order").order("sort_order"),
    sb.from("pack_types").select("id,grp,size_ml,bottles_per_case").order("size_ml", { ascending: false }),
    sb.from("v_products").select("*").order("category").order("brand").order("size_ml", { ascending: false })]);
  const bad = c.error || p.error || v.error;
  if (bad) throw bad;
  state.categories = c.data; state.packTypes = p.data; state.products = v.data;
}

// ---------- products screen ----------
function renderProducts() {
  const q = state.q.trim().toLowerCase();
  const rows = state.products.filter((r) =>
    (state.showOff || r.active) &&
    (state.cat === "all" || r.category === state.cat) &&
    (!q || r.brand.toLowerCase().includes(q)));
  const noMrp = state.products.filter((r) => r.active && r.mrp === null).length;

  const search = h("input", { class: "inp", type: "search", placeholder: "Search brand", "aria-label": "Search brand", value: state.q,
    oninput: (e) => { state.q = e.target.value; renderProducts(); document.querySelector('input[type=search]').focus(); } });
  const cat = h("select", { class: "inp", "aria-label": "Category", onchange: (e) => { state.cat = e.target.value; renderProducts(); } },
    h("option", { value: "all" }, "All categories"),
    state.categories.map((c) => h("option", { value: c.name, selected: c.name === state.cat }, c.name)));
  const off = h("label", { class: "sub", style: "display:flex;align-items:center;gap:6px;min-height:44px" },
    h("input", { type: "checkbox", checked: state.showOff, onchange: (e) => { state.showOff = e.target.checked; renderProducts(); } }), "Show hidden");

  const table = rows.length ? h("table", { class: "t" },
    h("thead", null, h("tr", null,
      h("th", null, "Brand"), h("th", null, "Category"), h("th", null, "Size"),
      h("th", { class: "r hide-s" }, "Per case"), h("th", { class: "r" }, "MRP ₹"), h("th", { class: "hide-s" }, "Excise head"), h("th", null, ""))),
    h("tbody", null, rows.map((r) => h("tr", { class: r.active ? "" : "off" },
      h("td", null, r.brand, r.iml_strength ? h("span", { class: "bdg b-brand", style: "margin-left:8px" }, r.iml_strength) : null,
        r.is_extra ? h("span", { class: "bdg b-neu", style: "margin-left:8px" }, "extra") : null),
      h("td", null, r.category),
      h("td", { class: "num" }, r.size_ml + " ml"),
      h("td", { class: "r num hide-s" }, r.bottles_per_case),
      h("td", { class: "r num" }, r.mrp === null ? h("span", { class: "bdg b-warn" }, "Add MRP") : inr(r.mrp)),
      h("td", { class: "hide-s" }, r.excise_head || ""),
      h("td", { class: "r" }, h("button", { class: "btn sm", type: "button", onclick: () => editDialog(r) }, "Edit")))))) :
    h("div", { class: "empty" }, state.products.length ? "No products match." : "No products yet. Add your first brand.");

  const body = h("div", null,
    h("div", { class: "bar" }, search, cat, off,
      noMrp ? h("span", { class: "bdg b-warn" }, noMrp + " without MRP") : null),
    h("div", { class: "card", style: "overflow:auto" }, table),
    h("div", { class: "sub", style: "margin-top:8px" }, rows.length + " of " + state.products.length + " products"));
  app.replaceChildren(shell("Products", h("button", { class: "btn p", type: "button", onclick: addDialog }, "+ Add brand"), body, "products"));
}

// ---------- dialogs ----------
function dialog(title, content) {
  const back = h("div", { class: "back", role: "dialog", "aria-modal": "true", "aria-label": title,
    onclick: (e) => { if (e.target === back) back.remove(); } },
    h("div", { class: "card dlg" }, h("h2", { style: "font-size:18px" }, title), content));
  document.body.append(back);
  const first = back.querySelector("input,select"); if (first) first.focus();
  return back;
}

const IML_SIZES = { "60 UP": [600, 300], "80 UP": [600], "50 UP": [750, 375, 180] };
const EXTRA = (grp, ml) => (grp === "SPIRIT" && ml === 500) || (grp === "BEER" && ml === 330);

function addDialog() {
  const cat = h("select", { class: "inp", id: "ac" }, state.categories.map((c) => h("option", { value: c.id, "data-name": c.name, "data-grp": c.grp }, c.name)));
  const name = h("input", { class: "inp", id: "an", placeholder: "e.g. McDowells No.1 Luxury Blended Whisky", required: true });
  const str = h("select", { class: "inp", id: "as" }, ["50 UP", "60 UP", "70 UP", "80 UP"].map((s) => h("option", { value: s }, s)));
  const strWrap = h("label", { class: "fld", for: "as" }, "IML strength", str);
  const chips = h("div", { class: "chips" });
  const err = h("div", { class: "err", hidden: true });
  const save = h("button", { class: "btn p", type: "submit" }, "Save brand");

  function sync() {
    const opt = cat.selectedOptions[0], grp = opt.dataset.grp, isIml = opt.dataset.name === "IML";
    strWrap.hidden = !isIml;
    let sizes = state.packTypes.filter((p) => p.grp === grp);
    if (isIml && IML_SIZES[str.value]) sizes = sizes.filter((p) => IML_SIZES[str.value].includes(p.size_ml));
    chips.replaceChildren(...sizes.map((p) => h("label", { class: "chip" },
      h("input", { type: "checkbox", "data-pt": p.id, checked: !EXTRA(grp, p.size_ml) }),
      h("span", null, p.size_ml + " ml", h("span", { class: "sub" }, " · " + p.bottles_per_case + "/case", EXTRA(grp, p.size_ml) ? " · extra" : "")),
      h("input", { type: "number", step: "0.01", min: "0", placeholder: "MRP ₹", "aria-label": "MRP for " + p.size_ml + " ml", "data-mrp": p.id }))));
  }
  cat.addEventListener("change", sync); str.addEventListener("change", sync); sync();

  const form = h("form", { class: "fld", style: "gap:14px", onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true;
    const picked = [...chips.querySelectorAll("input[type=checkbox]:checked")].map((c) => Number(c.dataset.pt));
    if (!picked.length) { err.hidden = false; err.textContent = "Pick at least one size."; return; }
    save.disabled = true; save.textContent = "Saving...";
    const isIml = cat.selectedOptions[0].dataset.name === "IML";
    const b = await sb.from("brands").insert({ category_id: Number(cat.value), name: name.value.trim(), iml_strength: isIml ? str.value : null }).select("id").single();
    if (b.error) { err.hidden = false; err.textContent = friendly(b.error); save.disabled = false; save.textContent = "Save brand"; return; }
    const prods = picked.map((id) => {
      const v = chips.querySelector('input[data-mrp="' + id + '"]').value;
      return { brand_id: b.data.id, pack_type_id: id, mrp: v === "" ? null : Number(v) };
    });
    const p = await sb.from("products").insert(prods);
    if (p.error) { err.hidden = false; err.textContent = friendly(p.error); save.disabled = false; save.textContent = "Save brand"; return; }
    back.remove(); toast("Brand saved"); await refresh();
  } },
    h("label", { class: "fld", for: "ac" }, "Category", cat),
    strWrap,
    h("label", { class: "fld", for: "an" }, "Brand name", name),
    h("div", { class: "fld" }, "Sizes and MRP (leave MRP empty to add it later)", chips),
    err,
    h("div", { style: "display:flex;gap:10px;justify-content:flex-end" },
      h("button", { class: "btn", type: "button", onclick: () => back.remove() }, "Cancel"), save));
  const back = dialog("Add brand", form);
}

function editDialog(r) {
  const mrp = h("input", { class: "inp", id: "em1", type: "number", step: "0.01", min: "0", value: r.mrp === null ? "" : r.mrp });
  const nm = h("input", { class: "inp", id: "en", value: r.brand, required: true });
  const act = h("input", { type: "checkbox", checked: r.active });
  const bc = h("input", { class: "inp num", id: "eb", inputmode: "numeric", maxlength: "13", placeholder: "13 or 8 digits (scan it here)", value: r.barcode || "" });
  const err = h("div", { class: "err", hidden: true });
  const save = h("button", { class: "btn p", type: "submit" }, "Save");
  const sameGrp = state.categories.filter((c) => c.grp === r.grp && c.name !== "IML");
  const catSel = sameGrp.length > 1 && r.category !== "IML" ? h("select", { class: "inp", id: "ec" }, sameGrp.map((c) => h("option", { value: c.id, selected: c.name === r.category }, c.name))) : null;
  const catId = (state.categories.find((c) => c.name === r.category) || {}).id;
  const form = h("form", { class: "fld", style: "gap:14px", onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true; save.disabled = true;
    if (catSel && Number(catSel.value) !== catId) {
      const mv = await sb.from("brands").update({ category_id: Number(catSel.value) }).eq("id", r.brand_id);
      if (mv.error) { err.hidden = false; err.textContent = friendly(mv.error); save.disabled = false; return; }
    }
    const m = mrp.value === "" ? null : Number(mrp.value);
    const code = bc.value.replace(/\D/g, "");
    if (code && !bcValid(code)) { err.hidden = false; err.textContent = "That barcode is not valid. It must be 13 digits (or 8) with the correct last digit."; save.disabled = false; return; }
    let res = await sb.from("products").update({ mrp: m, active: act.checked, barcode: code || null }).eq("id", r.product_id);
    if (!res.error && nm.value.trim() !== r.brand)
      res = await sb.from("brands").update({ name: nm.value.trim() }).eq("id", r.brand_id);
    if (res.error) { err.hidden = false; err.textContent = friendly(res.error); save.disabled = false; return; }
    back.remove(); toast("Saved"); await refresh();
  } },
    h("div", { class: "sub" }, r.category + " · " + r.size_ml + " ml · " + r.bottles_per_case + " per case"),
    h("label", { class: "fld", for: "en" }, "Brand name (changes all sizes)", nm),
    catSel ? h("label", { class: "fld", for: "ec" }, "Category (changes all sizes)", catSel) : null,
    h("label", { class: "fld", for: "em1" }, "MRP ₹ per bottle", mrp),
    h("label", { class: "fld", for: "eb" }, "Barcode", bc),
    h("label", { style: "display:flex;align-items:center;gap:8px;min-height:44px" }, act, "Active (untick to hide this size)"),
    err,
    h("div", { style: "display:flex;gap:10px;justify-content:flex-end" },
      h("button", { class: "btn", type: "button", onclick: () => back.remove() }, "Cancel"), save));
  const back = dialog("Edit " + r.brand, form);
}

async function refresh() {
  try { await loadAll(); render(); }
  catch (e) { toast(friendly(e)); }
}

// ---------- backup ----------
const BACKUP_TABLES = ["licences", "pack_types", "categories", "excise_heads", "brands", "products", "mrp_history",
  "purchases", "purchase_lines", "stock_days", "banks", "bank_entries", "wallet_opening", "staff", "audit_log"];

async function fetchAll(table) {
  const out = []; const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await sb.from(table).select("*").range(from, from + page - 1);
    if (error) throw new Error(table + ": " + error.message);
    out.push(...data);
    if (data.length < page) break;
  }
  return out;
}
async function buildBackup(onStep) {
  const tables = {}, counts = {};
  for (const t of BACKUP_TABLES) { onStep && onStep(t); tables[t] = await fetchAll(t); counts[t] = tables[t].length; }
  return { app: "BottleKhata", format: 1, created_at: new Date().toISOString(), counts, tables };
}
function stamp() { const d = new Date(), p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "_" + p(d.getHours()) + p(d.getMinutes()); }

// remember the chosen folder (Chrome / Edge) in the browser
const idb = {
  open: () => new Promise((res, rej) => { const r = indexedDB.open("bk", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }),
  async get(k) { const db = await this.open(); return new Promise((res) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); },
  async set(k, v) { const db = await this.open(); return new Promise((res) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(v, k); tx.oncomplete = res; tx.onerror = res; }); }
};
function download(name, text) {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name });
  document.body.append(a); a.click(); a.remove();
}

function renderBackup() {
  const last = localStorage.getItem("bk_last_backup");
  const status = h("div", { class: "sub", "aria-live": "polite" }, state.bkMsg || "");
  const folderLbl = h("span", { class: "sub" }, "No folder chosen yet. The file will go to your Downloads folder.");
  const canPick = "showDirectoryPicker" in window;
  idb.get("dir").then(async (d) => { if (d) { folderLbl.textContent = "Saving to folder: " + d.name; } }).catch(() => {});

  const pick = h("button", { class: "btn", type: "button", disabled: !canPick, onclick: async () => {
    try { const d = await window.showDirectoryPicker({ mode: "readwrite" }); await idb.set("dir", d); folderLbl.textContent = "Saving to folder: " + d.name; }
    catch (e) { /* cancelled */ } } }, "Choose backup folder");

  const go = h("button", { class: "btn p", type: "button", style: "height:48px", onclick: async () => {
    go.disabled = true; status.textContent = "Starting...";
    try {
      const data = await buildBackup((t) => { status.textContent = "Reading " + t + "..."; });
      const text = JSON.stringify(data), name = "BottleKhata_backup_" + stamp() + ".json";
      let where = "Downloads folder";
      const d = canPick ? await idb.get("dir") : null;
      let saved = false;
      if (d) {
        try {
          if ((await d.requestPermission({ mode: "readwrite" })) === "granted") {
            const f = await d.getFileHandle(name, { create: true }), w = await f.createWritable();
            await w.write(text); await w.close(); saved = true; where = "folder " + d.name;
          }
        } catch (e) { /* fall back to download */ }
      }
      if (!saved) download(name, text);
      localStorage.setItem("bk_last_backup", data.created_at);
      const total = Object.values(data.counts).reduce((a, b) => a + b, 0);
      status.textContent = "Saved " + name + " to " + where + " (" + total + " rows).";
      state.bkMsg = status.textContent; toast("Backup saved"); renderBackup(); return;
    } catch (e) { status.textContent = "Backup failed: " + friendly(e); }
    go.disabled = false;
  } }, "Back up now");

  const stale = !last || (Date.now() - new Date(last).getTime()) > 24 * 3600 * 1000;
  const body = h("div", { style: "max-width:640px;display:flex;flex-direction:column;gap:14px" },
    h("div", { class: "card", style: "padding:20px;display:flex;flex-direction:column;gap:14px" },
      h("div", null, h("h2", { style: "font-size:16px" }, "Back up to Google Drive"),
        h("div", { class: "sub" }, "Saves one file with everything in the app. Choose a folder that Google Drive for desktop syncs to the shop's backup Gmail, and it uploads by itself.")),
      h("div", null, h("span", { class: "lbl" }, "Last backup"), h("div", { id: "lastbk", class: "num", style: "font-weight:600;color:var(--ink)" }, last ? new Date(last).toLocaleString("en-IN") : "Never"),
        stale ? h("span", { class: "bdg b-warn", style: "margin-top:4px" }, last ? "More than a day ago" : "No backup yet") : h("span", { class: "bdg b-ok", style: "margin-top:4px" }, "Up to date")),
      h("div", { style: "display:flex;gap:10px;flex-wrap:wrap;align-items:center" }, pick, folderLbl),
      go, status),
    h("div", { class: "card", style: "padding:20px" },
      h("h2", { style: "font-size:16px" }, "Restoring"),
      h("div", { class: "sub" }, "The file can be turned back into a database with restore_backup.py (see the README). Keep several recent files, not only the latest.")));
  app.replaceChildren(shell("Backup", null, body, "backup"));
}

// ---------- start ----------
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  const s = await sb.from("staff").select("name,role,active").eq("auth_id", session.user.id).maybeSingle();
  if (s.error) { await sb.auth.signOut(); return showLogin(friendly(s.error)); }
  if (!s.data || !s.data.active) {
    await sb.auth.signOut();
    return showLogin("This login is not set up as staff yet. Ask the owner to add you.");
  }
  state.staff = s.data;
  app.replaceChildren(h("div", { class: "login" }, h("div", { class: "sub" }, "Loading...")));
  try { await loadAll(); render(); }
  catch (e) { app.replaceChildren(h("div", { class: "login" }, h("div", { class: "card", style: "padding:20px" }, h("div", { class: "err" }, friendly(e)), h("button", { class: "btn", style: "margin-top:12px", onclick: start }, "Try again")))); }
}
start();
