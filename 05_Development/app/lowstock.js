"use strict";
// Low stock: sizes at or below a number of cases. The owner can change the number.
const LS = { loaded: false, rows: [], thr: 2, cat: "all", msg: "" };

async function lsLoad() {
  LS.loaded = false; LS.msg = ""; renderLowStock();
  const [s, c] = await Promise.all([sb.from("settings").select("value").eq("key", "low_stock_cases").maybeSingle(),
    sb.from("v_current_stock").select("product_id,bottles,bottles_per_case,mrp").range(0, 4999)]);
  if (s.error || c.error) { LS.msg = friendly(s.error || c.error); LS.loaded = true; return renderLowStock(); }
  LS.thr = s.data ? Number(s.data.value) || 2 : 2;
  const by = {}; for (const p of state.products) by[p.product_id] = p;
  LS.rows = c.data.filter((r) => by[r.product_id]).map((r) => ({ ...by[r.product_id], bottles: Number(r.bottles), per: r.bottles_per_case }));
  LS.loaded = true; renderLowStock();
}

function lsList() { return LS.rows.filter((r) => r.bottles < LS.thr * r.per && (LS.cat === "all" || r.category === LS.cat)).sort((a, b) => a.bottles / a.per - b.bottles / b.per || a.brand.localeCompare(b.brand)); }

function renderLowStock() {
  let body;
  if (!LS.loaded) body = h("div", { class: "sub" }, "Loading...");
  else {
    const list = lsList(), out = list.filter((r) => r.bottles <= 0).length;
    const thr = h("input", { class: "inp num", type: "number", min: "1", max: "50", style: "width:72px", value: LS.thr, "aria-label": "Low stock limit in cases" });
    const saveThr = async () => { const v = Math.max(1, parseInt(thr.value, 10) || 2);
      const { error } = await sb.from("settings").upsert({ key: "low_stock_cases", value: String(v) });
      if (error) { LS.msg = friendly(error); return renderLowStock(); } LS.thr = v; toast("Limit saved"); renderLowStock(); };
    const cat = h("select", { class: "inp", "aria-label": "Category", onchange: (e) => { LS.cat = e.target.value; renderLowStock(); } },
      h("option", { value: "all" }, "All categories"), state.categories.map((c) => h("option", { value: c.name, selected: LS.cat === c.name }, c.name)));
    const rows = list.map((r) => { const cs = Math.floor(r.bottles / r.per), lo = r.bottles - cs * r.per;
      return h("tr", null, h("td", null, r.brand, h("div", { class: "sub" }, r.category)), h("td", { class: "num" }, r.size_ml + " ml"),
        h("td", { class: "r num" }, r.bottles <= 0 ? "0" : cs + " cs" + (lo ? " + " + lo : "")), h("td", { class: "r num" }, r.bottles),
        h("td", null, r.bottles <= 0 ? h("span", { class: "bdg b-warn", style: "background:#FEF3F2;color:#B42318" }, "Out") : h("span", { class: "bdg b-warn" }, "Low"))); });
    body = h("div", { style: "display:flex;flex-direction:column;gap:12px" },
      h("div", { class: "card", style: "padding:14px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap" },
        h("span", null, "Show sizes below"), thr, h("span", null, "cases"),
        state.staff.role === "owner" ? h("button", { class: "btn sm", type: "button", onclick: saveThr }, "Save limit") : null,
        h("span", { class: "sub", style: "margin-left:auto" }, list.length + " sizes, " + out + " out of stock")),
      h("div", { class: "bar", style: "margin:0" }, cat),
      list.length ? h("div", { class: "card", style: "overflow:auto" }, h("table", { class: "t" },
        h("thead", null, h("tr", null, h("th", null, "Item"), h("th", null, "Size"), h("th", { class: "r" }, "In stock"), h("th", { class: "r" }, "Bottles"), h("th", null, ""))), h("tbody", null, rows)))
        : h("div", { class: "empty card" }, "Nothing is below " + LS.thr + " cases. Stock looks healthy."),
      h("div", { class: "sub" }, "Stock = last counted closing plus anything received since. Sizes never stocked are not listed."));
  }
  app.replaceChildren(shell("Low stock", null, h("div", { style: "display:flex;flex-direction:column;gap:12px" }, LS.msg ? h("div", { class: "err" }, LS.msg) : null, body), "lowstock"));
}
