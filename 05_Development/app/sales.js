// Record sale: the day's sales, worked out from the two-step closing count (opening + received - closing).
const SL = { date: new Date().toISOString().slice(0, 10), rows: [], loaded: false, msg: "", open: {}, counted: 0, total: 0 };

async function slLoad() {
  SL.loaded = false; SL.msg = ""; renderSales();
  const [a, b] = await Promise.all([
    sb.from("v_stock_day").select("category,brand,size_ml,sold_bottles,sold_bl,sales_value_mrp").eq("business_date", SL.date),
    sb.from("stock_days").select("product_id,closing_cases,closing_loose").eq("business_date", SL.date)]);
  const err = a.error || b.error;
  if (err) { SL.msg = friendly(err); SL.rows = []; }
  else {
    SL.rows = a.data;
    SL.total = b.data.length;
    SL.counted = a.data.length; // rows with both steps done
    SL.half = b.data.filter((r) => r.closing_cases !== null && r.closing_loose === null).length;
  }
  SL.loaded = true; renderSales();
}

function slBody() {
  if (!SL.loaded) return h("div", { class: "sub" }, "Loading sales...");
  const rows = SL.rows.filter((r) => Number(r.sold_bottles) !== 0);
  const sum = (k) => rows.reduce((s, r) => s + Number(r[k] || 0), 0);
  const noMrp = SL.rows.filter((r) => r.sales_value_mrp === null && Number(r.sold_bottles) !== 0).length;
  const stat = (k, v) => h("div", null, h("div", { class: "lbl" }, k), h("div", { class: "num", style: "font-size:20px;font-weight:600;color:var(--ink)" }, v));
  const top = h("div", { class: "card", style: "padding:14px 16px;display:flex;gap:28px;flex-wrap:wrap" },
    stat("Bottles sold", String(sum("sold_bottles"))), stat("Bulk litres", sum("sold_bl").toFixed(2)), stat("Sales at MRP", "₹" + inr(sum("sales_value_mrp"))));
  const notes = [];
  if (SL.half) notes.push(SL.half + (SL.half === 1 ? " size has" : " sizes have") + " full cases counted but no loose count yet (Step 2). They are not included.");
  if (noMrp) notes.push(noMrp + (noMrp === 1 ? " sold size has" : " sold sizes have") + " no MRP, so their value is missing.");
  if (rows.some((r) => Number(r.sold_bottles) < 0)) notes.push("Some rows show a negative sale. Check that day's count in Day closing.");
  const warn = notes.map((n) => h("div", { class: "bdg b-warn", style: "height:auto;padding:8px 12px;font-size:13px" }, n));
  if (!SL.rows.length) return h("div", { style: "display:flex;flex-direction:column;gap:12px" }, ...warn,
    h("div", { class: "empty card" }, "No closing count for this day yet. Sales appear here once Step 1 and Step 2 of Day closing are saved."),
    h("button", { class: "btn p", type: "button", style: "align-self:flex-start", onclick: () => { CL.date = SL.date; CL.loaded = false; CL.view = "home"; state.view = "closing"; render(); } }, "Go to Day closing"));
  const cats = state.categories.map((c) => ({ c, r: rows.filter((x) => x.category === c.name) })).filter((x) => x.r.length);
  const blocks = cats.map(({ c, r }) => {
    const open = SL.open[c.name] !== false;
    const head = h("button", { class: "card", type: "button", style: "width:100%;text-align:left;padding:12px 16px;display:flex;gap:16px;align-items:center;cursor:pointer", "aria-expanded": String(open),
      onclick: () => { SL.open[c.name] = !open; renderSales(); } },
      h("b", { style: "flex:1;color:var(--ink)" }, (open ? "▾ " : "▸ ") + c.name),
      h("span", { class: "sub num" }, r.reduce((s, x) => s + Number(x.sold_bottles), 0) + " btl"),
      h("span", { class: "num", style: "font-weight:600;color:var(--ink);min-width:110px;text-align:right" }, "₹" + inr(r.reduce((s, x) => s + Number(x.sales_value_mrp || 0), 0))));
    const tbl = open ? h("div", { class: "card", style: "padding:0;overflow:auto;margin-top:-6px" }, h("table", { class: "t" },
      h("thead", null, h("tr", null, h("th", null, "Brand"), h("th", null, "Size"), h("th", { class: "r" }, "Bottles"), h("th", { class: "r" }, "Litres"), h("th", { class: "r" }, "Value at MRP"))),
      h("tbody", null, r.map((x) => h("tr", null, h("td", null, x.brand), h("td", { class: "num" }, x.size_ml + " ml"), h("td", { class: "num r" }, String(x.sold_bottles)),
        h("td", { class: "num r" }, Number(x.sold_bl).toFixed(2)), h("td", { class: "num r" }, x.sales_value_mrp === null ? "no MRP" : "₹" + inr(x.sales_value_mrp))))))) : null;
    return h("div", { style: "display:flex;flex-direction:column;gap:8px" }, head, tbl);
  });
  return h("div", { style: "display:flex;flex-direction:column;gap:12px" }, top, ...warn, ...blocks,
    rows.length ? null : h("div", { class: "empty card" }, "Nothing sold on this day."));
}

function renderSales() {
  const date = h("input", { class: "inp", type: "date", style: "width:auto", "aria-label": "Sales date", value: SL.date, onchange: (e) => { SL.date = e.target.value; slLoad(); } });
  const scan = h("button", { class: "btn sm", type: "button", onclick: () => { BS.date = SL.date; BS.loaded = false; state.view = "scan"; render(); } }, "Scan list for this day");
  app.replaceChildren(shell("Record sale", h("div", { style: "display:flex;gap:10px;align-items:center;flex-wrap:wrap" }, date, scan), SL.msg ? h("div", { class: "err" }, SL.msg) : slBody(), "sales"));
}
