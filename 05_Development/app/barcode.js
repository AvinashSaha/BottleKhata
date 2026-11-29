"use strict";
// Barcodes: draws EAN-13 / EAN-8 codes, the Scan list (what to scan on the excise portal each day) and the Barcodes screen (assigning codes to sizes).

// ---------- EAN drawing ----------
const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const EAN_G = EAN_L.map((c) => [...c].reverse().map((b) => (b === "1" ? "0" : "1")).join(""));   // G = mirrored complement of L
const EAN_R = EAN_L.map((c) => [...c].map((b) => (b === "1" ? "0" : "1")).join(""));
const EAN_PAR = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function bcValid(code) {
  if (!/^(\d{8}|\d{13})$/.test(code || "")) return false;
  const d = [...code].map(Number), n = d.length - 1;
  let s = 0; for (let i = 0; i < n; i++) s += d[i] * ((n - i) % 2 === 1 ? 3 : 1);    // rightmost data digit weighs 3
  return (10 - (s % 10)) % 10 === d[n];
}

function bcModules(code) {
  const d = [...code].map(Number);
  if (code.length === 8) return "101" + d.slice(0, 4).map((x) => EAN_L[x]).join("") + "01010" + d.slice(4).map((x) => EAN_R[x]).join("") + "101";
  const par = EAN_PAR[d[0]];
  return "101" + d.slice(1, 7).map((x, i) => (par[i] === "L" ? EAN_L[x] : EAN_G[x])).join("") + "01010" + d.slice(7).map((x) => EAN_R[x]).join("") + "101";
}

// an SVG barcode with quiet zones, drawn as black bars on white so it scans from the screen
function bcSvg(code, width, height) {
  const bits = bcModules(code), q = 10, total = bits.length + q * 2;
  let path = "";
  for (let i = 0; i < bits.length;) { if (bits[i] === "1") { let j = i; while (j < bits.length && bits[j] === "1") j++; path += "M" + (q + i) + " 0h" + (j - i) + "v1H" + (q + i) + "z"; i = j; } else i++; }
  const s = document.createElement("span");
  s.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' 1" preserveAspectRatio="none" width="' + (width || 260) + '" height="' + (height || 70) +
    '" role="img" aria-label="Barcode ' + code + '" shape-rendering="crispEdges" style="background:#fff;display:block"><path d="' + path + '" fill="#000"/></svg>';
  return s.firstChild;
}

const bcToday = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); };
const bcPretty = (c) => (c.length === 13 ? c[0] + " " + c.slice(1, 7) + " " + c.slice(7) : c.slice(0, 4) + " " + c.slice(4));
const bcNorm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function bcSave(productId, code) {
  const { error } = await sb.from("products").update({ barcode: code || null }).eq("id", productId);
  if (error) throw error;
  const p = state.products.find((x) => x.product_id === productId); if (p) p.barcode = code || null;
}

function bcCopy(code) {
  try { navigator.clipboard.writeText(code).then(() => toast("Copied " + code), () => toast(code)); } catch (e) { toast(code); }
}

// ================= Scan list =================
const BS = { date: bcToday(), rows: [], marks: new Set(), loaded: false, msg: "", show: "todo", cat: "all", q: "", busy: new Set() };

async function bsLoad() {
  BS.loaded = false; BS.msg = ""; renderScan();
  const [a, b] = await Promise.all([
    sb.from("v_stock_day").select("product_id,category,brand,size_ml,sold_bottles").eq("business_date", BS.date).range(0, 4999),
    sb.from("scan_marks").select("product_id").eq("business_date", BS.date).range(0, 4999)]);
  const err = a.error || b.error;
  if (err) { BS.msg = friendly(err); BS.rows = []; BS.marks = new Set(); }
  else { BS.rows = a.data.filter((r) => Number(r.sold_bottles) !== 0); BS.marks = new Set(b.data.map((r) => r.product_id)); BS.counted = a.data.length; }
  BS.loaded = true; renderScan();
}

async function bsToggle(pid) {
  if (BS.busy.has(pid)) return; BS.busy.add(pid);
  const was = BS.marks.has(pid);
  if (was) BS.marks.delete(pid); else BS.marks.add(pid);
  renderScan();
  const r = was ? await sb.from("scan_marks").delete().eq("business_date", BS.date).eq("product_id", pid)
                : await sb.from("scan_marks").insert({ business_date: BS.date, product_id: pid });
  BS.busy.delete(pid);
  if (r.error && r.error.code !== "23505") {                      // 23505 = already marked: fine
    if (was) BS.marks.add(pid); else BS.marks.delete(pid);
    BS.msg = friendly(r.error);
  }
  renderScan();
}

function bsCard(r, prod) {
  const done = BS.marks.has(r.product_id), qty = Number(r.sold_bottles), code = prod && prod.barcode;
  const neg = qty < 0;
  let mid;
  if (code && bcValid(code)) mid = h("div", { class: "sc-code" }, bcSvg(code, 250, 64),
    h("button", { class: "sc-digits num", type: "button", title: "Tap to copy", onclick: () => bcCopy(code) }, bcPretty(code)));
  else {
    const inp = h("input", { class: "inp num", inputmode: "numeric", placeholder: "Scan or type the barcode", maxlength: "13", style: "width:200px", "aria-label": "Barcode for " + r.brand });
    const err = h("div", { class: "err", hidden: true });
    mid = h("div", { class: "sc-code" }, h("span", { class: "bdg b-warn" }, code ? "Barcode is not valid" : "No barcode yet"),
      h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, inp, h("button", { class: "btn sm", type: "button", onclick: async () => {
        const v = inp.value.replace(/\D/g, ""); if (!bcValid(v)) { err.hidden = false; err.textContent = "That is not a valid 8 or 13 digit barcode."; return; }
        try { await bcSave(r.product_id, v); renderScan(); } catch (e) { err.hidden = false; err.textContent = friendly(e); } } }, "Save")), err);
  }
  return h("div", { class: "sc-card" + (done ? " done" : "") },
    h("div", { class: "sc-name" }, h("div", { style: "font-weight:600;color:var(--ink);font-size:16px" }, r.brand), h("div", { class: "sub" }, r.size_ml + " ml · " + r.category)),
    mid,
    h("div", { class: "sc-qty" }, h("div", { class: "sc-n num" }, neg ? String(qty) : "× " + qty), h("div", { class: "sub" }, neg ? "negative: check the count" : qty === 1 ? "bottle to scan" : "bottles to scan")),
    h("button", { class: "sc-btn" + (done ? " on" : ""), type: "button", "aria-pressed": String(done), disabled: neg, onclick: () => bsToggle(r.product_id) }, done ? "✓ Scanned" : "Mark as scanned"));
}

function bsBody() {
  if (!BS.loaded) return h("div", { class: "sub" }, "Loading...");
  const prods = new Map(state.products.map((p) => [p.product_id, p]));
  const order = new Map(state.categories.map((c, i) => [c.name, i]));
  const all = BS.rows.slice().sort((a, b) => (order.get(a.category) - order.get(b.category)) || a.brand.localeCompare(b.brand) || b.size_ml - a.size_ml);
  const q = BS.q.trim().toLowerCase();
  const inScope = all.filter((r) => (BS.cat === "all" || r.category === BS.cat) && (!q || r.brand.toLowerCase().includes(q)));
  const nDone = all.filter((r) => BS.marks.has(r.product_id)).length, left = all.length - nDone;
  const btlLeft = all.filter((r) => !BS.marks.has(r.product_id)).reduce((s, r) => s + Math.max(0, Number(r.sold_bottles)), 0);
  const list = inScope.filter((r) => BS.show === "all" || (BS.show === "todo") === !BS.marks.has(r.product_id));
  if (!all.length) return h("div", { class: "empty card" }, BS.counted ? "Nothing was sold on this day." : "No closing count for this day yet. The scan list appears once Step 1 and Step 2 of Day closing are saved.");
  const pct = Math.round(nDone / all.length * 100);
  const chip = (k, l) => h("button", { class: "btn sm" + (BS.show === k ? " p" : ""), type: "button", "aria-pressed": String(BS.show === k), onclick: () => { BS.show = k; renderScan(); } }, l);
  const cat = h("select", { class: "inp", style: "width:auto", "aria-label": "Category", onchange: (e) => { BS.cat = e.target.value; renderScan(); } },
    h("option", { value: "all" }, "All categories"), state.categories.filter((c) => all.some((r) => r.category === c.name)).map((c) => h("option", { value: c.name, selected: BS.cat === c.name }, c.name)));
  const search = h("input", { class: "inp", type: "search", placeholder: "Find a brand", value: BS.q, style: "max-width:220px", "aria-label": "Find a brand",
    oninput: (e) => { BS.q = e.target.value; clearTimeout(BS.t); BS.t = setTimeout(() => { renderScan(); const el = document.querySelector('input[type=search]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 250); } });
  const missing = all.filter((r) => { const p = prods.get(r.product_id); return !(p && p.barcode && bcValid(p.barcode)); }).length;
  const top = h("div", { class: "panel" },
    h("div", { style: "display:flex;gap:24px;flex-wrap:wrap;align-items:flex-end" },
      h("div", null, h("div", { class: "lbl" }, "Items scanned"), h("div", { class: "num", style: "font-size:26px;font-weight:700;color:var(--ink)" }, nDone + " of " + all.length)),
      h("div", null, h("div", { class: "lbl" }, "Bottles still to scan"), h("div", { class: "num", style: "font-size:26px;font-weight:700;color:" + (left ? "var(--ink)" : "var(--ok)") }, left ? String(btlLeft) : "All done")),
      missing ? h("span", { class: "bdg b-warn" }, missing + (missing === 1 ? " item has" : " items have") + " no barcode") : null),
    h("div", { class: "meter" }, h("i", { style: "width:" + pct + "%" })));
  const tools = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, chip("todo", "To scan (" + left + ")"), chip("done", "Scanned (" + nDone + ")"), chip("all", "All (" + all.length + ")"), h("span", { style: "flex:1" }), cat, search);
  return h("div", { style: "display:flex;flex-direction:column;gap:12px" }, top, tools,
    list.length ? h("div", { class: "sc-list" }, list.map((r) => bsCard(r, prods.get(r.product_id))))
      : h("div", { class: "empty card" }, BS.show === "todo" ? (left ? "Nothing to scan with this filter." : "Everything for this day is scanned.") : "Nothing here."),
    h("div", { class: "sub" }, "Scan each item on the excise portal, then press Mark as scanned, so nothing is scanned twice. Marks are saved for this date and shared by everyone who signs in."));
}

function renderScan() {
  const date = h("input", { class: "inp", type: "date", style: "width:auto", "aria-label": "Scan date", value: BS.date, onchange: (e) => { if (e.target.value) { BS.date = e.target.value; bsLoad(); } } });
  app.replaceChildren(shell("Scan list", date, h("div", { style: "display:flex;flex-direction:column;gap:12px" }, BS.msg ? h("div", { class: "err" }, BS.msg) : null, bsBody()), "scan"));
}

// ================= Barcodes (assign codes to sizes) =================
const BA = { loaded: true, q: "", msg: "", busy: false, sel: new Map() };

// the one barcode from the sheet that clearly belongs to this size: same size, same MRP and the brand name appears in the sheet name
function baSure(p) {
  const nb = bcNorm(p.brand), bill = bcNorm(p.bill_name);
  const hit = BC_PDF.filter((r) => r.s === p.size_ml && Number(p.mrp) === r.m && (bcNorm(r.n).includes(nb) || (bill && bcNorm(r.n) === bill)));
  const codes = [...new Set(hit.map((r) => r.b))];
  return codes.length === 1 ? codes[0] : null;
}
// sheet rows of this size ranked by how well they fit: MRP equal first, then shared words
function baSuggest(p) {
  const words = (s) => new Set(String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const mine = words(p.brand + " " + (p.bill_name || ""));
  return BC_PDF.filter((r) => r.s === p.size_ml).map((r) => { const w = words(r.n); let o = 0; mine.forEach((x) => { if (w.has(x)) o++; }); return { r, score: (Number(p.mrp) === r.m ? 100 : 0) + o }; })
    .sort((a, b) => b.score - a.score).map((x) => x.r);
}

async function baApplySure() {
  const todo = state.products.filter((p) => p.active && !p.barcode).map((p) => ({ p, code: baSure(p) })).filter((x) => x.code);
  BA.busy = true; BA.msg = ""; renderBarcodes(); let ok = 0, bad = 0;
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map((x) => bcSave(x.p.product_id, x.code).then(() => ok++, () => bad++)));
  }
  BA.busy = false; BA.msg = ""; toast(ok + " barcodes assigned" + (bad ? ", " + bad + " failed" : "")); renderBarcodes();
}

function baRow(p) {
  const sug = baSuggest(p), inp = h("input", { class: "inp num", inputmode: "numeric", maxlength: "13", placeholder: "Barcode", style: "width:150px", "aria-label": "Barcode for " + p.brand + " " + p.size_ml + " ml", value: p.barcode || "" });
  const sel = h("select", { class: "inp", style: "max-width:300px", "aria-label": "Pick from your sheet", onchange: (e) => { if (e.target.value) inp.value = e.target.value; } },
    h("option", { value: "" }, sug.length ? "Pick from your sheet..." : "No sheet entry of this size"), sug.slice(0, 40).map((r) => h("option", { value: r.b }, r.n + " · ₹" + r.m + " · " + r.b)));
  const err = h("div", { class: "err", hidden: true, style: "flex-basis:100%" });
  const save = h("button", { class: "btn sm p", type: "button", onclick: async () => {
    const v = inp.value.replace(/\D/g, ""); if (v && !bcValid(v)) { err.hidden = false; err.textContent = "That is not a valid 8 or 13 digit barcode."; return; }
    save.disabled = true; try { await bcSave(p.product_id, v); renderBarcodes(); } catch (e) { err.hidden = false; err.textContent = friendly(e); save.disabled = false; } } }, "Save");
  return h("tr", null, h("td", null, p.brand, h("div", { class: "sub" }, p.category)), h("td", { class: "num" }, p.size_ml + " ml"), h("td", { class: "num r" }, p.mrp === null ? "" : "₹" + inr(p.mrp)),
    h("td", null, h("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" }, sel, inp, save, err)));
}

function baBody() {
  const act = state.products.filter((p) => p.active), withCode = act.filter((p) => p.barcode), without = act.filter((p) => !p.barcode);
  const sure = without.filter((p) => baSure(p)).length;
  const q = BA.q.trim().toLowerCase();
  const found = q ? act.filter((p) => p.barcode && (p.brand.toLowerCase().includes(q) || p.barcode.includes(q))).slice(0, 30) : [];
  const head = h("tr", null, h("th", null, "Item"), h("th", null, "Size"), h("th", { class: "r" }, "MRP"), h("th", null, "Barcode"));
  return h("div", { style: "display:flex;flex-direction:column;gap:14px" },
    h("div", { class: "panel" }, h("h3", null, withCode.length + " of " + act.length + " sizes have a barcode"), h("div", { class: "meter" }, h("i", { style: "width:" + Math.round(withCode.length / Math.max(1, act.length) * 100) + "%" })),
      h("div", { class: "sub" }, "Your stock sheet of 25/11/2026 holds " + BC_PDF.length + " barcodes. Each is matched only when the size, the MRP and the brand name all agree; the rest you choose below."),
      sure ? h("div", null, h("button", { class: "btn p", type: "button", disabled: BA.busy, onclick: baApplySure }, BA.busy ? "Assigning..." : "Assign " + sure + " sure matches")) : null),
    without.length ? h("div", { class: "panel" }, h("h3", null, "Sizes without a barcode (" + without.length + ")"),
      h("div", { class: "card", style: "padding:0;overflow:auto" }, h("table", { class: "t" }, h("thead", null, head), h("tbody", null, without.map(baRow)))))
      : h("div", { class: "panel" }, h("span", { class: "bdg b-ok" }, "All sizes have a barcode")),
    h("div", { class: "panel" }, h("h3", null, "Check or change a barcode"),
      h("input", { class: "inp", type: "search", placeholder: "Brand name or barcode", value: BA.q, style: "max-width:300px", "aria-label": "Search barcodes",
        oninput: (e) => { BA.q = e.target.value; clearTimeout(BA.t); BA.t = setTimeout(() => { renderBarcodes(); const el = document.querySelector("input[type=search]"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 250); } }),
      found.length ? h("div", { class: "card", style: "padding:0;overflow:auto" }, h("table", { class: "t" }, h("thead", null, head), h("tbody", null, found.map(baRow)))) : (q ? h("div", { class: "sub" }, "No match.") : null)));
}

function renderBarcodes() {
  app.replaceChildren(shell("Barcodes", null, h("div", { style: "display:flex;flex-direction:column;gap:12px" }, BA.msg ? h("div", { class: "err" }, BA.msg) : null, baBody()), "barcodes"));
}
