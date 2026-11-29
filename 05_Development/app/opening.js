// Opening stock: enter cases + loose bottles for every product as the first day's opening, and print a count sheet.
const OPN = { date: new Date().toISOString().slice(0, 10), existing: new Map(), loaded: false, msg: "", busy: false, cat: "all", q: "", vals: new Map(), closedDay: false };

async function opLoad() {
  OPN.loaded = false; OPN.msg = ""; renderOpening();
  const [a, b] = await Promise.all([
    sb.from("stock_days").select("product_id,opening_cases,opening_loose,received_cases,closing_cases").eq("business_date", OPN.date),
    sb.from("stock_days").select("product_id").lt("business_date", OPN.date).limit(1)]);
  const err = a.error || b.error;
  if (err) { OPN.msg = friendly(err); OPN.existing = new Map(); }
  else {
    OPN.existing = new Map(a.data.map((r) => [r.product_id, r]));
    OPN.vals = new Map();
    for (const r of a.data) if (r.opening_cases || r.opening_loose) OPN.vals.set(r.product_id, { c: String(r.opening_cases), l: String(r.opening_loose) });
    OPN.closedDay = a.data.some((r) => r.closing_cases !== null);
    OPN.earlier = b.data.length > 0;
  }
  OPN.loaded = true; renderOpening();
}

const opRows = () => state.products.filter((p) => p.active)
  .filter((p) => (OPN.cat === "all" || p.category === OPN.cat) && (!OPN.q.trim() || p.brand.toLowerCase().includes(OPN.q.trim().toLowerCase())));

function opNum(v) { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; }

function opSheet() {   // printable blank count sheet, opens in a new tab
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const cats = state.categories.map((c) => ({ c, r: state.products.filter((p) => p.active && p.category === c.name) })).filter((x) => x.r.length);
  const body = cats.map(({ c, r }) => {
    const byBrand = new Map(); r.forEach((p) => { if (!byBrand.has(p.brand)) byBrand.set(p.brand, []); byBrand.get(p.brand).push(p); });
    const rows = [...byBrand].map(([brand, ps]) => ps.map((p, i) => `<tr><td>${i ? "" : esc(brand)}${i === 0 && p.iml_strength ? " (" + esc(p.iml_strength) + ")" : ""}</td><td class="n">${p.size_ml} ml</td><td class="n">${p.bottles_per_case}</td><td class="w"></td><td class="w"></td></tr>`).join("")).join("");
    return `<h2>${esc(c.name)}</h2><table><thead><tr><th>Brand</th><th>Size</th><th>Per case</th><th>Full cases</th><th>Loose bottles</th></tr></thead><tbody>${rows}</tbody></table>`;
  }).join("");
  const html = `<!doctype html><meta charset="utf-8"><title>BottleKhata opening stock count sheet</title><style>
    body{font:13px/1.3 Arial,sans-serif;margin:18px;color:#101828}h1{font-size:18px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px;page-break-after:avoid}
    table{border-collapse:collapse;width:100%;page-break-inside:auto}th,td{border:1px solid #98A2B3;padding:5px 8px;text-align:left}th{background:#F2F4F7}
    tr{page-break-inside:avoid}td.n{text-align:right;white-space:nowrap}td.w{width:110px;height:26px}.no-print{margin:10px 0}@media print{.no-print{display:none}}</style>
    <h1>BottleKhata: opening stock count sheet</h1><div>Date: ____ / ____ / ________ &nbsp; Counted by: ______________</div>
    <div>Count the FULL CASES on the shelf and the LOOSE bottles (bottles not in a full case) for each size.</div>
    <div class="no-print"><button onclick="window.print()">Print</button></div>${body}`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  if (!w) { OPN.msg = "Your browser blocked the new tab. Allow pop-ups for this page and try again."; renderOpening(); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function opBody() {
  if (!OPN.loaded) return h("div", { class: "sub" }, "Loading...");
  const all = state.products.filter((p) => p.active);
  const shown = opRows();
  const entered = () => all.filter((p) => { const v = OPN.vals.get(p.product_id); return v && (v.c !== "" || v.l !== ""); }).length;
  const totals = h("div", { class: "card", style: "padding:14px 16px;display:flex;gap:28px;flex-wrap:wrap;position:sticky;top:0;z-index:2" });
  const sum = () => {
    let btl = 0, val = 0, noMrp = 0;
    for (const p of all) { const v = OPN.vals.get(p.product_id); if (!v) continue; const b = opNum(v.c) * p.bottles_per_case + opNum(v.l); btl += b; if (b) { if (p.mrp === null) noMrp++; else val += b * Number(p.mrp); } }
    const stat = (k, v) => h("div", null, h("div", { class: "lbl" }, k), h("div", { class: "num", style: "font-size:18px;font-weight:600;color:var(--ink)" }, v));
    totals.replaceChildren(stat("Sizes entered", entered() + " of " + all.length), stat("Bottles", String(btl)), stat("Stock value at MRP", "₹" + inr(val)),
      ...(noMrp ? [h("span", { class: "bdg b-warn", style: "align-self:center" }, noMrp + " without MRP")] : []));
  };
  queueMicrotask(sum);
  const cats = state.categories.filter((c) => shown.some((p) => p.category === c.name));
  const tbl = h("table", { class: "t" }, h("thead", null, h("tr", null, h("th", null, "Brand"), h("th", null, "Size"), h("th", { class: "r hide-s" }, "Per case"), h("th", { class: "r" }, "Full cases"), h("th", { class: "r" }, "Loose bottles"), h("th", null, ""))),
    h("tbody", null, cats.flatMap((c) => [h("tr", null, h("td", { colspan: "6", style: "background:#F2F4F7;font-weight:600;color:var(--ink)" }, c.name)),
      ...shown.filter((p) => p.category === c.name).map((p) => {
        const v = OPN.vals.get(p.product_id) || { c: "", l: "" };
        const warn = h("td", null);
        const upd = () => { const cur = OPN.vals.get(p.product_id) || { c: "", l: "" }; OPN.vals.set(p.product_id, cur);
          warn.replaceChildren(...(opNum(cur.l) >= p.bottles_per_case ? [h("span", { class: "bdg b-warn" }, "Loose is a full case or more")] : [])); sum(); };
        const mk = (key, label) => h("input", { type: "number", min: "0", inputmode: "numeric", class: "inp num", style: "width:92px;text-align:right", "aria-label": label + ", " + p.brand + " " + p.size_ml + " ml",
          value: v[key], oninput: (e) => { const cur = OPN.vals.get(p.product_id) || { c: "", l: "" }; cur[key] = e.target.value; OPN.vals.set(p.product_id, cur); upd(); } });
        const cI = mk("c", "Full cases"), lI = mk("l", "Loose bottles");
        if (opNum(v.l) >= p.bottles_per_case) upd();
        return h("tr", null, h("td", null, p.brand, p.iml_strength ? h("span", { class: "bdg b-brand", style: "margin-left:8px" }, p.iml_strength) : null),
          h("td", { class: "num", style: "white-space:nowrap" }, p.size_ml + " ml"), h("td", { class: "r num hide-s" }, String(p.bottles_per_case)),
          h("td", { class: "r" }, cI), h("td", { class: "r" }, lI), warn);
      })])));
  const search = h("input", { class: "inp", type: "search", placeholder: "Search brand", "aria-label": "Search brand", value: OPN.q, style: "max-width:260px",
    oninput: (e) => { OPN.q = e.target.value; renderOpening(); const i = document.querySelector("input[type=search]"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
  const cat = h("select", { class: "inp", "aria-label": "Category", style: "width:auto;min-width:170px", onchange: (e) => { OPN.cat = e.target.value; renderOpening(); } },
    h("option", { value: "all" }, "All categories"), state.categories.map((c) => h("option", { value: c.name, selected: OPN.cat === c.name }, c.name)));
  const save = h("button", { class: "btn p", type: "button", style: "height:48px", disabled: OPN.busy, onclick: async () => {
    const rows = [];
    for (const p of all) { const v = OPN.vals.get(p.product_id), ex = OPN.existing.get(p.product_id);
      const filled = v && (v.c !== "" || v.l !== "");
      if (filled) rows.push({ business_date: OPN.date, product_id: p.product_id, opening_cases: opNum(v.c), opening_loose: opNum(v.l) });
      else if (ex && (ex.opening_cases || ex.opening_loose)) rows.push({ business_date: OPN.date, product_id: p.product_id, opening_cases: 0, opening_loose: 0 }); }
    if (!rows.length) { OPN.msg = "Nothing entered yet."; return renderOpening(); }
    OPN.busy = true; OPN.msg = ""; renderOpening();
    const { error } = await sb.from("stock_days").upsert(rows, { onConflict: "business_date,product_id" });
    OPN.busy = false;
    if (error) { OPN.msg = friendly(error); return renderOpening(); }
    toast("Opening stock saved (" + rows.length + " sizes)"); opLoad(); } }, OPN.busy ? "Saving..." : "Save opening stock");
  const notes = [];
  if (OPN.closedDay) notes.push("This day already has closing counts. Changing its opening stock changes that day's sales.");
  if (OPN.earlier) notes.push("There are earlier days in the database. Opening stock is normally entered for the very first day only.");
  return h("div", { style: "display:flex;flex-direction:column;gap:12px" },
    h("div", { class: "sub" }, "Enter what is on the shelves at the start of this day: full cases, and loose bottles that are not in a full case. Leave a size blank if you have none. Nothing needs to be saved all at once, you can save, come back and continue."),
    ...notes.map((n) => h("div", { class: "bdg b-warn", style: "height:auto;padding:8px 12px;font-size:13px" }, n)),
    totals, h("div", { class: "bar", style: "margin:0" }, search, cat, h("button", { class: "btn", type: "button", onclick: opSheet }, "Print count sheet")),
    h("div", { class: "card", style: "overflow:auto" }, shown.length ? tbl : h("div", { class: "empty" }, "No products match.")),
    h("div", { style: "display:flex;justify-content:flex-end" }, save));
}

function renderOpening() {
  const date = h("input", { class: "inp", type: "date", style: "width:auto", "aria-label": "Opening stock date", value: OPN.date, onchange: (e) => { if (e.target.value) { OPN.date = e.target.value; opLoad(); } } });
  app.replaceChildren(shell("Opening stock", date, h("div", { style: "display:flex;flex-direction:column;gap:12px" }, OPN.msg ? h("div", { class: "err" }, OPN.msg) : null, opBody()), "opening"));
}
