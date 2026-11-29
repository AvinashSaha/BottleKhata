"use strict";
// ---------- Day closing ----------
// Step 1: category > brand > full cases now (opened cases move to loose automatically).
// Step 2: a list where staff count only the leftover loose bottles.
//   cases opened = opening cases + received cases - full cases now
//   sold         = (opening + received) bottles - (full cases now x per case + loose now)
const CL = { date: new Date().toISOString().slice(0, 10), rows: [], loaded: false, view: "home", cat: null, brandId: null,
             showAll: false, fCat: "all", q: "", msg: "", busy: false };

const perOf = (r) => r.bottles_per_case;
const bookBottles = (r) => (r.open_c + r.recv_c) * perOf(r) + r.open_l + r.recv_l;
const relevant = (r) => CL.showAll || bookBottles(r) > 0 || r.close_c !== null;
const soldOf = (r, closeC, closeL) => bookBottles(r) - (closeC * perOf(r) + closeL);

async function clLoad() {
  CL.loaded = false; CL.msg = ""; renderClosing();
  const lk = await sb.from("day_locks").select("business_date,locked_at").eq("business_date", CL.date).maybeSingle();
  if (lk.error) { CL.msg = friendly(lk.error); CL.loaded = true; return renderClosing(); }
  CL.lock = lk.data; CL.confirm = false;
  const st = CL.lock ? { error: null } : await sb.rpc("start_day", { d: CL.date });
  if (!CL.lock && !st.error) await sb.rpc("refresh_openings", { d: CL.date });   // opening always = previous counted closing
  if (st.error) { CL.msg = friendly(st.error); CL.loaded = true; return renderClosing(); }
  const { data, error } = await sb.from("stock_days").select("*").eq("business_date", CL.date);
  if (error) { CL.msg = friendly(error); CL.loaded = true; return renderClosing(); }
  const by = {}; for (const s of data) by[s.product_id] = s;
  CL.rows = state.products.filter((p) => p.active && by[p.product_id]).map((p) => {
    const s = by[p.product_id];
    return { ...p, open_c: s.opening_cases, open_l: s.opening_loose, recv_c: s.received_cases, recv_l: s.received_loose, close_c: s.closing_cases, close_l: s.closing_loose };
  });
  CL.loaded = true; renderClosing();
}

function clBrands(catName) {
  const m = new Map();
  for (const r of CL.rows) if (r.category === catName) {
    if (!m.has(r.brand_id)) m.set(r.brand_id, { id: r.brand_id, name: r.brand, strength: r.iml_strength, rows: [] });
    m.get(r.brand_id).rows.push(r);
  }
  return [...m.values()].map((b) => { b.need = b.rows.filter(relevant); b.done = b.need.length > 0 && b.need.every((r) => r.close_c !== null); return b; })
    .filter((b) => b.need.length > 0).sort((a, b) => a.name.localeCompare(b.name));
}

function renderClosing() {
  let body;
  if (!CL.loaded) body = h("div", { class: "sub" }, "Loading the day...");
  else if (CL.lock) body = clLocked();
  else if (CL.view === "brands") body = clBrandList();
  else if (CL.view === "entry") body = clEntry();
  else if (CL.view === "loose") body = clLoose();
  else body = clHome();
  if (CL.loaded && !CL.lock && CL.rows.some((r) => r.close_c !== null)) {
    const clear = async () => { if (!CL.clr) { CL.clr = true; return renderClosing(); }
      CL.clr = false; const { error } = await sb.from("stock_days").update({ closing_cases: null, closing_loose: null }).eq("business_date", CL.date).not("closing_cases", "is", null);
      if (error) { CL.msg = friendly(error); return renderClosing(); }
      toast("Counts cleared for " + CL.date); HM.loaded = false; CL.view = "home"; clLoad(); };
    body = h("div", { style: "display:flex;flex-direction:column;gap:16px" }, body,
      h("div", { style: "border-top:1px solid var(--line);padding-top:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap" },
        h("button", { class: "btn sm", type: "button", style: "color:var(--err)", onclick: clear }, CL.clr ? "Tap again to clear all counts for this day" : "Clear this day's counts"),
        h("span", { class: "sub" }, "Removes the counts and the sale for " + CL.date + ". Purchases and opening stock stay.")));
  }
  const date = h("input", { class: "inp", type: "date", style: "width:auto", "aria-label": "Closing date", value: CL.date,
    onchange: (e) => { CL.date = e.target.value; CL.view = "home"; clLoad(); } });
  app.replaceChildren(shell("Day closing", date, body, "closing"));
}

const bar = (done, total, color) => h("div", { style: "height:6px;border-radius:3px;background:var(--line);overflow:hidden" },
  h("div", { style: "height:100%;width:" + (total ? Math.round(done / total * 100) : 0) + "%;background:" + (color || "var(--green)") }));

function clLocked() {
  const ok = CL.rows.filter((r) => r.close_c !== null && r.close_l !== null);
  const by = new Map(); let bt = 0, val = 0;
  for (const r of ok) { const s = soldOf(r, r.close_c, r.close_l), v = r.mrp !== null ? s * Number(r.mrp) : 0; bt += s; val += v;
    const e = by.get(r.category) || { b: 0, v: 0 }; e.b += s; e.v += v; by.set(r.category, e); }
  const reopen = async () => { if (!CL.confirm) { CL.confirm = true; return renderClosing(); }
    const { error } = await sb.rpc("unlock_day", { d: CL.date }); if (error) { CL.msg = friendly(error); CL.confirm = false; return renderClosing(); }
    toast("Day reopened"); CL.view = "home"; clLoad(); };
  return h("div", { style: "display:flex;flex-direction:column;gap:12px" },
    CL.msg ? h("div", { class: "err" }, CL.msg) : null,
    h("div", { class: "card", style: "padding:16px 18px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;border-left:4px solid var(--green)" },
      h("span", { class: "bdg b-ok" }, "Closed and locked"),
      h("span", { style: "flex:1" }, "This day is final. Sales and excise for it cannot change."),
      state.staff.role === "owner" ? h("button", { class: "btn sm", type: "button", onclick: reopen }, CL.confirm ? "Tap again to reopen" : "Reopen day") : h("span", { class: "sub" }, "Only the owner can reopen it.")),
    h("div", { class: "card", style: "padding:14px 16px;display:flex;gap:24px;flex-wrap:wrap" },
      [["Bottles sold", String(bt)], ["Value at MRP", "₹" + inr(val)]].map(([k, v]) => h("div", null, h("div", { class: "lbl" }, k), h("div", { class: "num", style: "font-size:18px;font-weight:600;color:var(--ink)" }, v)))),
    by.size ? h("div", { class: "card", style: "overflow:auto" }, h("table", { class: "t" }, h("thead", null, h("tr", null, h("th", null, "Category"), h("th", { class: "r" }, "Bottles"), h("th", { class: "r" }, "Value"))),
      h("tbody", null, [...by].map(([k, e]) => h("tr", null, h("td", null, k), h("td", { class: "r num" }, e.b), h("td", { class: "r num" }, "₹" + inr(e.v))))))) : null);
}

function clSteps(active) {
  const s = (v, label) => h("button", { class: "btn sm" + (active === v ? " p" : ""), type: "button", onclick: () => { CL.view = v; CL.cat = null; renderClosing(); } }, label);
  return h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px" }, s("home", "Step 1 · Full cases"), s("loose", "Step 2 · Loose bottles"));
}

function clHome() {
  const cats = state.categories.map((c) => ({ c, brands: clBrands(c.name) })).filter((x) => x.brands.length);
  const total = cats.reduce((s, x) => s + x.brands.length, 0), done = cats.reduce((s, x) => s + x.brands.filter((b) => b.done).length, 0);
  const grid = h("div", { style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px" },
    cats.map(({ c, brands }) => { const d = brands.filter((b) => b.done).length;
      return h("button", { class: "card", type: "button", style: "text-align:left;padding:14px 16px;cursor:pointer;display:flex;flex-direction:column;gap:8px;min-height:88px",
        onclick: () => { CL.cat = c.name; CL.view = "brands"; renderClosing(); } },
        h("div", { style: "display:flex;justify-content:space-between;align-items:center" }, h("b", { style: "color:var(--ink);font-size:16px" }, c.name),
          d === brands.length ? h("span", { class: "bdg b-ok" }, "Done") : h("span", { class: "bdg b-neu" }, d + " of " + brands.length)),
        bar(d, brands.length), h("span", { class: "sub" }, brands.length + " brands in stock")); }));
  return h("div", { style: "display:flex;flex-direction:column;gap:12px" }, clSteps("home"),
    CL.msg ? h("div", { class: "err" }, CL.msg) : null,
    h("div", { class: "card", style: "padding:14px 16px;display:flex;flex-direction:column;gap:8px" },
      h("div", { style: "display:flex;justify-content:space-between" }, h("b", { style: "color:var(--ink)" }, "Step 1 · Count full cases"), h("span", { class: "sub num" }, done + " of " + total + " brands")),
      bar(done, total), h("div", { class: "sub" }, "Pick a category, then a brand, and enter only the full cases on the shelf. Opened cases move to loose by themselves.")),
    cats.length ? grid : h("div", { class: "empty card" }, "Nothing in stock for this day. Enter a purchase or add opening stock first."),
    h("label", { class: "sub", style: "display:flex;align-items:center;gap:8px;min-height:44px" },
      h("input", { type: "checkbox", checked: CL.showAll, onchange: (e) => { CL.showAll = e.target.checked; renderClosing(); } }), "Also list sizes with nothing in the book (to count stock that was never entered)"));
}

function clBrandList() {
  const brands = clBrands(CL.cat);
  return h("div", { style: "display:flex;flex-direction:column;gap:12px;max-width:760px" }, clSteps("home"),
    h("div", { style: "display:flex;align-items:center;gap:10px" },
      h("button", { class: "btn sm", type: "button", onclick: () => { CL.view = "home"; renderClosing(); } }, "← Categories"), h("h2", { style: "font-size:18px" }, CL.cat)),
    h("div", { class: "card" }, brands.map((b, i) => h("button", { type: "button", style: "all:unset;box-sizing:border-box;display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:8px 16px;cursor:pointer;" + (i ? "border-top:1px solid var(--line)" : ""),
      onclick: () => { CL.brandId = b.id; CL.view = "entry"; renderClosing(); } },
      h("span", { style: "flex:1;min-width:0" }, h("span", { style: "display:block;color:var(--ink);font-weight:500" }, b.name, b.strength ? h("span", { class: "bdg b-brand", style: "margin-left:8px" }, b.strength) : null),
        h("span", { class: "sub" }, b.need.map((r) => r.size_ml + " ml").join(" · "))),
      b.done ? h("span", { class: "bdg b-ok" }, "Counted") : h("span", { class: "bdg b-warn" }, "Not counted"), h("span", { style: "color:var(--muted)" }, "›")))));
}

function caseStepper(input) {
  const adj = (d) => { input.value = Math.max(0, (parseInt(input.value, 10) || 0) + d); input.dispatchEvent(new Event("input")); };
  const sb2 = "width:48px;height:48px;border:0;background:#F9FAFB;font-size:22px;cursor:pointer;color:var(--body)";
  return h("div", { style: "display:flex;align-items:center;border:1px solid #D0D5DD;border-radius:10px;overflow:hidden;height:48px" },
    h("button", { type: "button", style: sb2, "aria-label": "One less case", onclick: () => adj(-1) }, "−"), input,
    h("button", { type: "button", style: sb2, "aria-label": "One more case", onclick: () => adj(1) }, "+"));
}

function clEntry() {
  const brand = clBrands(CL.cat).find((b) => b.id === CL.brandId);
  if (!brand) { CL.view = "brands"; return clBrandList(); }
  const inputs = {};
  const cards = brand.need.sort((a, b) => b.size_ml - a.size_ml).map((r) => {
    const book = r.open_c + r.recv_c;
    const inp = h("input", { type: "number", min: "0", inputmode: "numeric", class: "num", "aria-label": "Full cases now, " + r.size_ml + " ml",
      style: "width:64px;height:48px;border:0;border-left:1px solid #D0D5DD;border-right:1px solid #D0D5DD;text-align:center;font-size:20px;font-weight:600", value: r.close_c !== null ? r.close_c : book });
    inputs[r.product_id] = inp;
    const info = h("div", { class: "sub", style: "background:var(--green50);color:var(--green);border-radius:8px;padding:8px 12px" });
    const upd = () => {
      const n = parseInt(inp.value, 10) || 0, opened = book - n;
      info.style.background = opened < 0 ? "#FEF3F2" : "var(--green50)"; info.style.color = opened < 0 ? "var(--err)" : "var(--green)";
      info.textContent = opened < 0 ? "More cases than the book (" + book + "). Check the count, or enter the missing purchase."
        : opened + " case" + (opened === 1 ? "" : "s") + " opened · " + opened * perOf(r) + " bottles moved to loose. Loose in book: " + (r.open_l + r.recv_l + opened * perOf(r)) + ".";
    };
    inp.addEventListener("input", upd); upd();
    const box = (k, v) => h("div", { style: "background:#F9FAFB;border-radius:8px;padding:8px 12px" }, h("div", { class: "lbl" }, k), h("div", { class: "num", style: "font-weight:600;color:var(--ink)" }, v));
    return h("div", { class: "card", style: "padding:14px;display:flex;flex-direction:column;gap:10px" },
      h("div", { style: "display:flex;align-items:baseline" }, h("b", { style: "flex:1;color:var(--ink);font-size:17px" }, r.size_ml + " ml"), h("span", { class: "sub" }, perOf(r) + " per case")),
      h("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px" }, box("Yesterday", r.open_c + " cs + " + r.open_l), box("Received today", r.recv_c + " cs" + (r.recv_l ? " + " + r.recv_l : ""))),
      h("div", { style: "display:flex;align-items:center;gap:12px" }, h("span", { style: "flex:1;font-weight:500;color:var(--body)" }, "Full cases now"), caseStepper(inp)), info);
  });
  const list = clBrands(CL.cat), idx = list.findIndex((b) => b.id === brand.id), next = list[idx + 1];
  const save = async (goNext) => {
    CL.busy = true; renderClosing();
    const uid = (await sb.auth.getSession()).data.session.user.id, now = new Date().toISOString();
    const rows = brand.need.map((r) => ({ business_date: CL.date, product_id: r.product_id, closing_cases: Math.max(0, parseInt(inputs[r.product_id].value, 10) || 0), counted_by: uid, counted_at: now }));
    const { error } = await sb.from("stock_days").upsert(rows, { onConflict: "business_date,product_id" });
    CL.busy = false;
    if (error) { CL.msg = friendly(error); return renderClosing(); }
    CL.msg = ""; toast("Saved");
    await clLoad();
    if (goNext && next) { CL.brandId = next.id; CL.view = "entry"; } else CL.view = "brands";
    renderClosing();
  };
  return h("div", { style: "display:flex;flex-direction:column;gap:12px;max-width:560px" }, clSteps("home"),
    h("div", { style: "display:flex;align-items:center;gap:10px" },
      h("button", { class: "btn sm", type: "button", onclick: () => { CL.view = "brands"; renderClosing(); } }, "← " + CL.cat),
      h("div", null, h("h2", { style: "font-size:18px" }, brand.name), h("div", { class: "sub" }, "Brand " + (idx + 1) + " of " + list.length))),
    CL.msg ? h("div", { class: "err" }, CL.msg) : null, cards,
    h("div", { style: "display:flex;gap:10px;position:sticky;bottom:0;background:var(--page);padding:8px 0" },
      h("button", { class: "btn", type: "button", style: "height:48px;flex:1", disabled: CL.busy, onclick: () => save(false) }, "Save"),
      h("button", { class: "btn p", type: "button", style: "height:48px;flex:1.4", disabled: CL.busy || !next, onclick: () => save(true) }, "Save, next brand →")));
}

function clLoose() {
  const q = CL.q.trim().toLowerCase();
  const counted = CL.rows.filter((r) => r.close_c !== null && (CL.fCat === "all" || r.category === CL.fCat) && (!q || r.brand.toLowerCase().includes(q)));
  const pending = CL.rows.filter((r) => relevant(r) && r.close_c === null).length;
  const inputs = {};
  const totals = h("div", { class: "card", style: "padding:14px 16px;display:flex;gap:24px;flex-wrap:wrap" });
  const sumUp = () => {
    let bt = 0, bl = 0, val = 0, neg = 0, filled = 0;
    for (const r of counted) { const v = inputs[r.product_id].value; if (v === "") continue; filled++;
      const s = soldOf(r, r.close_c, parseInt(v, 10) || 0); bt += s; bl += s * r.size_ml / 1000; if (r.mrp !== null) val += s * Number(r.mrp); if (s < 0) neg++; }
    totals.replaceChildren(...[["Counted", filled + " of " + counted.length], ["Bottles sold", String(bt)], ["Bulk litres", bl.toFixed(2)], ["Value at MRP", "₹" + inr(val)]]
      .map(([k, v]) => h("div", null, h("div", { class: "lbl" }, k), h("div", { class: "num", style: "font-size:18px;font-weight:600;color:var(--ink)" }, v))),
      ...(neg ? [h("span", { class: "bdg b-warn", style: "align-self:center" }, neg + " row(s) sold below zero: check the count")] : []));
  };
  const rows = counted.map((r) => {
    const inp = h("input", { type: "number", min: "0", inputmode: "numeric", class: "inp num", style: "width:96px;text-align:right", "aria-label": "Loose bottles, " + r.brand + " " + r.size_ml + " ml", value: r.close_l === null ? "" : r.close_l });
    inputs[r.product_id] = inp;
    const sold = h("td", { class: "r num" });
    const u = () => { if (inp.value === "") { sold.textContent = ""; } else { const s = soldOf(r, r.close_c, parseInt(inp.value, 10) || 0); sold.textContent = s; sold.style.color = s < 0 ? "var(--err)" : ""; } sumUp(); };
    inp.addEventListener("input", u);
    queueMicrotask(u);
    return h("tr", null, h("td", null, r.brand, h("div", { class: "sub" }, r.category)), h("td", { class: "num", style: "white-space:nowrap" }, r.size_ml + " ml"),
      h("td", { class: "r num" }, r.close_c + " cs"), h("td", { class: "r" }, inp), sold);
  });
  const lockIt = async () => { if (!CL.confirm) { CL.confirm = true; return renderClosing(); }
    CL.busy = true; const { error } = await sb.rpc("lock_day", { d: CL.date }); CL.busy = false; CL.confirm = false;
    if (error) { CL.msg = friendly(error); return renderClosing(); }
    toast("Day closed and locked"); HM.loaded = false; CL.view = "home"; clLoad(); };
  const save = async () => {
    CL.busy = true; renderClosing();
    const uid = (await sb.auth.getSession()).data.session.user.id, now = new Date().toISOString();
    const up = counted.filter((r) => inputs[r.product_id].value !== "").map((r) => ({ business_date: CL.date, product_id: r.product_id, closing_loose: Math.max(0, parseInt(inputs[r.product_id].value, 10) || 0), counted_by: uid, counted_at: now }));
    if (!up.length) { CL.busy = false; CL.msg = "Enter at least one loose count."; return renderClosing(); }
    const { error } = await sb.from("stock_days").upsert(up, { onConflict: "business_date,product_id" });
    CL.busy = false; if (error) { CL.msg = friendly(error); return renderClosing(); }
    toast("Saved " + up.length + " counts"); await clLoad(); CL.view = "loose"; renderClosing();
  };
  const cat = h("select", { class: "inp", "aria-label": "Category", onchange: (e) => { CL.fCat = e.target.value; renderClosing(); } },
    h("option", { value: "all" }, "All categories"), state.categories.map((c) => h("option", { value: c.name, selected: c.name === CL.fCat }, c.name)));
  const search = h("input", { class: "inp", type: "search", placeholder: "Search brand", value: CL.q, "aria-label": "Search brand",
    oninput: (e) => { CL.q = e.target.value; const pos = e.target.selectionStart; renderClosing(); const s = document.querySelector("input[type=search]"); s.focus(); s.setSelectionRange(pos, pos); } });
  const el = h("div", { style: "display:flex;flex-direction:column;gap:12px" }, clSteps("loose"),
    CL.msg ? h("div", { class: "err" }, CL.msg) : null,
    pending ? h("div", { class: "bdg b-warn", style: "height:auto;padding:8px 12px;font-size:13px" }, pending + " sizes still need their full cases counted in Step 1. They are not in this list yet.") : null,
    totals,
    h("div", { class: "bar", style: "margin:0" }, search, cat),
    counted.length ? h("div", { class: "card", style: "overflow:auto" }, h("table", { class: "t" },
      h("thead", null, h("tr", null, h("th", null, "Item"), h("th", null, "Size"), h("th", { class: "r" }, "Full cases"), h("th", { class: "r" }, "Loose bottles"), h("th", { class: "r" }, "Sold"))), h("tbody", null, rows)))
      : h("div", { class: "empty card" }, "Count full cases in Step 1 first."),
    h("div", { style: "display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;position:sticky;bottom:0;background:var(--page);padding:8px 0" },
      h("button", { class: "btn", type: "button", style: "height:48px", disabled: CL.busy || pending > 0 || !counted.length, title: pending ? "Count every size first" : "", onclick: lockIt }, CL.confirm ? "Tap again to lock" : "Close this day"),
      h("button", { class: "btn p", type: "button", style: "height:48px", disabled: CL.busy || !counted.length, onclick: save }, CL.busy ? "Saving..." : "Save loose counts")));
  queueMicrotask(sumUp);
  return el;
}
