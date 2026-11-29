// Reports: sales, purchases, stock value, banks and wallet, monthly excise return. All read from database views.
const monthStart = () => { const d = new Date(); return d.toISOString().slice(0, 8) + "01"; };
const RP = { tab: "sales", from: monthStart(), to: new Date().toISOString().slice(0, 10), group: "day", item: "", regCat: "", data: null, loaded: false, msg: "" };
const RP_TABS = [["sales", "Sales"], ["purchases", "Purchases"], ["stock", "Stock value"], ["wallet", "Banks and wallet"], ["register", "Stock register"], ["daily", "Daily excise"], ["excise", "Monthly excise"]];
const SHOP_NAME = "Mekliganj CS Shop";
const rpGroup = (cat) => (cat === "IML" ? "IML" : cat === "Beer" ? "BEER" : "FL");   // FL = whisky, rum, vodka, gin, OSBI, OS and wine
const rpD = (s) => { const [y, m, d] = String(s).split("-"); return d + "/" + m + "/" + y; };
const rpN = (v) => Number(v || 0);

async function rpLoad() {
  RP.loaded = false; RP.msg = ""; renderReports();
  let q;
  if (RP.tab === "sales") q = sb.from("v_sales_by_day").select("*").gte("business_date", RP.from).lte("business_date", RP.to).order("business_date");
  else if (RP.tab === "purchases") q = sb.from("v_purchase_summary").select("*").gte("invoice_date", RP.from).lte("invoice_date", RP.to).order("invoice_date");
  else if (RP.tab === "stock") q = sb.from("v_stock_value").select("*").eq("business_date", RP.to);
  else if (RP.tab === "wallet") q = sb.from("v_wallet_day").select("*").gte("day", RP.from).lte("day", RP.to).order("day");
  else if (RP.tab === "register") q = sb.from("stock_days").select("business_date,product_id,opening_cases,opening_loose,received_cases,received_loose,closing_cases,closing_loose").gte("business_date", RP.from).lte("business_date", RP.to).order("business_date");
  else if (RP.tab === "daily") q = sb.from("stock_days").select("product_id,opening_cases,opening_loose,received_cases,received_loose,closing_cases,closing_loose").eq("business_date", RP.to);
  else q = sb.from("v_excise_month").select("*").eq("month", RP.from.slice(0, 8) + "01").order("excise_head");
  if (RP.tab === "excise") { const h2 = await sb.from("excise_heads").select("code,label"); RP.heads = new Map((h2.data || []).map((x) => [x.code, x.label])); }
  const { data, error } = await q.range(0, 4999);
  if (error) { RP.msg = friendly(error); RP.data = []; } else RP.data = data;
  RP.loaded = true; renderReports();
}

// each report returns { head: [labels], rows: [[cells]], total: [cells]|null, right: [indexes of right aligned columns], note }
function rpBuild() {
  const D = RP.data, money = (v) => "₹" + inr(v);
  if (RP.tab === "sales") {
    const key = { day: (r) => r.business_date, category: (r) => r.category, brand: (r) => r.brand + " " + r.size_ml + " ml" }[RP.group];
    const m = new Map();
    for (const r of D.filter((x) => !RP.item || (x.category + "|" + x.brand + "|" + x.size_ml) === RP.item)) { const k = key(r); const a = m.get(k) || { b: 0, l: 0, v: 0, noMrp: 0 }; a.b += rpN(r.bottles); a.l += rpN(r.bl); a.v += rpN(r.value_mrp); if (r.value_mrp === null && rpN(r.bottles)) a.noMrp++; m.set(k, a); }
    const keys = [...m.keys()].sort();
    const T = { b: 0, l: 0, v: 0 };
    const rows = keys.map((k) => { const a = m.get(k); T.b += a.b; T.l += a.l; T.v += a.v; return [RP.group === "day" ? rpD(k) : k, String(a.b), a.l.toFixed(2), money(a.v) + (a.noMrp ? " *" : "")]; });
    return { head: [{ day: "Day", category: "Category", brand: "Brand and size" }[RP.group], "Bottles", "Litres", "Value at MRP"], rows, total: ["Total", String(T.b), T.l.toFixed(2), money(T.v)], right: [1, 2, 3],
      note: (RP.item ? "Item: " + RP.item.split("|")[1] + " " + RP.item.split("|")[2] + " ml. " : "") + (D.some((r) => r.value_mrp === null && rpN(r.bottles)) ? "* includes sizes with no MRP, not valued." : "") };
  }
  if (RP.tab === "purchases") {
    const f = ["cases", "bottles", "goods_amount", "special_purpose_fee", "round_off_govt", "tcs", "rounding", "total_payable"];
    const T = Object.fromEntries(f.map((k) => [k, 0]));
    const rows = D.map((r) => { f.forEach((k) => (T[k] += rpN(r[k])));
      return [rpD(r.invoice_date), r.invoice_no, r.tp_no || "", r.licence, String(rpN(r.cases)), String(rpN(r.bottles)), money(r.goods_amount), money(r.special_purpose_fee), money(r.round_off_govt), money(r.tcs), money(r.rounding), money(r.total_payable)]; });
    return { head: ["Date", "Invoice", "TP no", "Licence", "Cases", "Bottles", "Goods", "Special purpose fee", "Round off (govt)", "TCS", "Rounding", "Total payable"], rows,
      total: ["Total", "", "", "", String(T.cases), String(T.bottles), money(T.goods_amount), money(T.special_purpose_fee), money(T.round_off_govt), money(T.tcs), money(T.rounding), money(T.total_payable)],
      right: [4, 5, 6, 7, 8, 9, 10, 11], note: "" };
  }
  if (RP.tab === "stock") {
    const m = new Map();
    for (const r of D) { const a = m.get(r.category) || { b: 0, mrp: 0, cost: 0, miss: 0 }; a.b += rpN(r.closing_bottles); a.mrp += rpN(r.closing_value_mrp);
      if (r.closing_value_cost === null) { if (rpN(r.closing_bottles)) a.miss++; } else a.cost += rpN(r.closing_value_cost); m.set(r.category, a); }
    const order = state.categories.map((c) => c.name).filter((n) => m.has(n));
    const T = { b: 0, mrp: 0, cost: 0 }; let miss = 0;
    const rows = order.map((k) => { const a = m.get(k); T.b += a.b; T.mrp += a.mrp; T.cost += a.cost; miss += a.miss; return [k, String(a.b), money(a.mrp), money(a.cost) + (a.miss ? " *" : ""), money(a.mrp - a.cost)]; });
    return { head: ["Category", "Bottles in stock", "Value at MRP", "Value at cost", "Margin on stock"], rows, total: ["Total", String(T.b), money(T.mrp), money(T.cost), money(T.mrp - T.cost)], right: [1, 2, 3, 4],
      note: "Stock as counted at the end of " + rpD(RP.to) + "." + (miss ? " * " + miss + " sizes have no purchase cost yet, so cost and margin are understated." : "") };
  }
  if (RP.tab === "wallet") {
    const T = { d: 0, t: 0, b: 0 };
    const rows = D.map((r) => { T.d += rpN(r.deposits); T.t += rpN(r.transfers); T.b += rpN(r.bills); return [rpD(r.day), money(r.deposits), money(r.transfers), money(r.bills), money(r.wallet_balance), r.short ? "Short " + money(r.short_by) : ""]; });
    return { head: ["Day", "Deposited", "To wallet", "Bills paid", "Wallet balance", ""], rows, total: ["Total", money(T.d), money(T.t), money(T.b), "", ""], right: [1, 2, 3, 4], note: "" };
  }
  if (RP.tab === "daily") return rpDaily(D);
  if (RP.tab === "register") return rpRegister(D);
  const T = { r: 0, s: 0, c: 0 };
  const catsOf = (code) => [...new Set(state.products.filter((p) => p.excise_head === code).map((p) => p.category))].join(", ");
  const rows = D.map((r) => { T.r += rpN(r.received_bl); T.s += rpN(r.sold_bl); T.c += rpN(r.closing_bl);
    return [r.excise_head + "  " + ((RP.heads && RP.heads.get(r.excise_head)) || ""), catsOf(r.excise_head), rpN(r.received_bl).toFixed(2), rpN(r.sold_bl).toFixed(2), r.closing_bl === null ? "not counted" : rpN(r.closing_bl).toFixed(2)]; });
  return { head: ["Excise head", "Your category", "Received (BL)", "Sold (BL)", "Closing stock (BL)"], rows, total: ["Total", "", T.r.toFixed(2), T.s.toFixed(2), T.c.toFixed(2)], right: [2, 3, 4],
    note: "Month of " + rpD(RP.from.slice(0, 8) + "01").slice(3) + ". An excise head is the line on the monthly excise return. 'Your category' shows which of your categories feeds it. Closing stock is the count on the last day of the month; 'not counted' means that day was not closed." };
}

// Stock register: per category and brand, in bottles: opening (first counted day), issue (received in the period), sale, closing (last counted day)
function rpRegister(D) {
  const prod = new Map(state.products.map((p) => [p.product_id, p]));
  const per = new Map(); let uncounted = 0;
  for (const r of D) {
    const p = prod.get(r.product_id); if (!p) continue;
    if (r.closing_cases === null || r.closing_loose === null) { uncounted++; continue; }
    const ob = r.opening_cases * p.bottles_per_case + r.opening_loose, rb = r.received_cases * p.bottles_per_case + r.received_loose, cb = r.closing_cases * p.bottles_per_case + r.closing_loose;
    const a = per.get(r.product_id) || { o: ob, r: 0, c: 0 };      // rows are in date order: first row gives opening, last gives closing
    a.r += rb; a.c = cb; per.set(r.product_id, a);
  }
  const rows = [], kinds = [], T = { o: 0, r: 0, s: 0, c: 0 };
  const cats = state.categories.filter((c) => !RP.regCat || c.name === RP.regCat);
  for (const c of cats) {
    const list = [...per].map(([id, a]) => ({ p: prod.get(id), a })).filter((x) => x.p.category === c.name && (x.a.o || x.a.r || x.a.c))
      .sort((x, y) => x.p.brand.localeCompare(y.p.brand) || y.p.size_ml - x.p.size_ml);
    if (!list.length) continue;
    const S = { o: 0, r: 0, s: 0, c: 0 };
    for (const x of list) { S.o += x.a.o; S.r += x.a.r; S.c += x.a.c; S.s += x.a.o + x.a.r - x.a.c; }
    for (const k of Object.keys(T)) T[k] += S[k];
    kinds.push("g"); rows.push([c.name, "", String(S.o), String(S.r), String(S.s), String(S.c)]);
    let last = "";
    for (const x of list) { kinds.push("c"); rows.push([x.p.brand === last ? "" : x.p.brand, x.p.size_ml + " ml", String(x.a.o), String(x.a.r), String(x.a.s = x.a.o + x.a.r - x.a.c), String(x.a.c)]); last = x.p.brand; }
  }
  return { title: "Stock register", period: rpD(RP.from) + " to " + rpD(RP.to), head: ["Category / Brand", "Measure", "Opening", "Issue", "Sale", "Closing"], rows, kinds, total: ["Total bottles", "", String(T.o), String(T.r), String(T.s), String(T.c)], right: [2, 3, 4, 5], daily: true,
    note: "All figures in bottles. Opening = stock at the start of " + rpD(RP.from) + " (first counted day). Issue = bottles received in the period. Sale = opening + issue − closing. Closing = counted stock on the last closed day up to " + rpD(RP.to) + "." +
      (uncounted ? " " + uncounted + " day rows were not closed and are left out." : "") + (D.length ? "" : " No stock figures for this period.") };
}

// Daily excise report: opening, received, sale and closing in bulk litres, for IML, FL and BEER, with the categories under each.
function rpDaily(D) {
  const prod = new Map(state.products.map((p) => [p.product_id, p]));
  const agg = new Map(), inc = { n: 0 };
  for (const r of D) {
    const p = prod.get(r.product_id); if (!p) continue;
    const per = p.bottles_per_case, bl = (b) => b * p.size_ml / 1000;
    const ob = r.opening_cases * per + r.opening_loose, rb = r.received_cases * per + r.received_loose;
    const counted = r.closing_cases !== null && r.closing_loose !== null;
    const key = p.category === "IML" ? "IML " + (p.iml_strength || "") : p.category;
    const a = agg.get(key) || { o: 0, r: 0, s: 0, c: 0, amt: 0, g: rpGroup(p.category), ord: p.category === "IML" ? 0 : (state.categories.find((c) => c.name === p.category) || {}).sort_order || 99 };
    a.o += bl(ob); a.r += bl(rb);
    if (counted) { const cb = r.closing_cases * per + r.closing_loose, sold = ob + rb - cb; a.c += bl(cb); a.s += bl(sold); a.amt += sold * Number(p.mrp || 0); }
    else if (ob + rb > 0) inc.n++;
    agg.set(key, a);
  }
  const f = (v) => v.toFixed(2), kinds = [], rows = [], T = { o: 0, r: 0, s: 0, c: 0, amt: 0 };
  for (const g of ["IML", "FL", "BEER"]) {
    const subs = [...agg].filter(([, a]) => a.g === g).sort((x, y) => x[1].ord - y[1].ord || x[0].localeCompare(y[0]));
    const S = { o: 0, r: 0, s: 0, c: 0, amt: 0 };
    subs.forEach(([, a]) => { for (const k of Object.keys(S)) S[k] += a[k]; });
    for (const k of Object.keys(T)) T[k] += S[k];
    kinds.push("g"); rows.push([g, f(S.o), f(S.r), f(S.s), f(S.c), "₹" + inr(S.amt)]);
    subs.forEach(([name, a]) => { kinds.push("c"); rows.push([name, f(a.o), f(a.r), f(a.s), f(a.c), "₹" + inr(a.amt)]); });
  }
  return { head: ["Category", "Opening in BL", "Received in BL", "Sale in BL", "Closing in BL", "Sale amount at MRP"], rows, kinds, total: ["Total", f(T.o), f(T.r), f(T.s), f(T.c), "₹" + inr(T.amt)], right: [1, 2, 3, 4, 5],
    daily: true,
    note: (D.length ? "" : "No stock figures for this date yet. ") + (inc.n ? inc.n + (inc.n === 1 ? " size" : " sizes") + " with stock " + (inc.n === 1 ? "was" : "were") + " not counted (Step 1 and Step 2 of Day closing), so closing and sale are incomplete. " : "") +
      "FL = whisky, rum, vodka, gin, OSBI, OS and wine. BL = bulk litres (bottles x size in ml / 1000). Sale amount is at MRP." };
}

function rpCsv(R) {
  const esc = (v) => { v = String(v).replace(/₹/g, ""); if (/^-?[\d,]+\.\d\d( \*)?$/.test(v)) v = v.replace(/[, *]/g, ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const lines = [R.head, ...R.rows, R.total].filter(Boolean).map((r) => r.map(esc).join(","));
  const url = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" }));
  const a = h("a", { href: url, download: "BottleKhata_" + RP.tab + "_" + RP.from + "_" + RP.to + ".csv" }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function renderReports() {
  const tabs = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, RP_TABS.map(([k, l]) => h("button", { class: "btn sm" + (RP.tab === k ? " p" : ""), type: "button", "aria-pressed": String(RP.tab === k),
    onclick: () => { RP.tab = k; rpLoad(); } }, l)));
  const single = RP.tab === "stock" || RP.tab === "daily", month = RP.tab === "excise";
  const dateIn = (label, key) => h("label", { class: "fld", style: "min-width:150px" }, label, h("input", { class: "inp", type: "date", value: RP[key], onchange: (e) => { if (e.target.value) { RP[key] = e.target.value; rpLoad(); } } }));
  const monthIn = h("label", { class: "fld", style: "min-width:150px" }, "Month", h("input", { class: "inp", type: "month", value: RP.from.slice(0, 7), onchange: (e) => { if (e.target.value) { RP.from = e.target.value + "-01"; rpLoad(); } } }));
  const group = RP.tab === "sales" ? h("label", { class: "fld", style: "min-width:170px" }, "Group by", h("select", { class: "inp", onchange: (e) => { RP.group = e.target.value; renderReports(); } },
    [["day", "Day"], ["category", "Category"], ["brand", "Brand and size"]].map(([v, l]) => h("option", { value: v, selected: RP.group === v }, l)))) : null;
  const items = state.products.filter((p) => p.active).map((p) => ({ k: p.category + "|" + p.brand + "|" + p.size_ml, c: p.category, l: p.brand + " · " + p.size_ml + " ml" }));
  const item = RP.tab === "sales" ? h("label", { class: "fld", style: "min-width:250px" }, "Item (optional)", h("select", { class: "inp", onchange: (e) => { RP.item = e.target.value; if (RP.item) RP.group = "day"; renderReports(); } },
    h("option", { value: "" }, "All items"), state.categories.filter((c) => items.some((i) => i.c === c.name)).map((c) => h("optgroup", { label: c.name }, items.filter((i) => i.c === c.name).map((i) => h("option", { value: i.k, selected: RP.item === i.k }, i.l)))))) : null;
  const regCat = RP.tab === "register" ? h("label", { class: "fld", style: "min-width:200px" }, "Category", h("select", { class: "inp", onchange: (e) => { RP.regCat = e.target.value; renderReports(); } },
    h("option", { value: "" }, "All categories"), state.categories.map((c) => h("option", { value: c.name, selected: RP.regCat === c.name }, c.name)))) : null;
  const filters = h("div", { style: "display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end" }, month ? monthIn : single ? dateIn(RP.tab === "daily" ? "Date" : "As on", "to") : [dateIn("From", "from"), dateIn("To", "to")], group, item, regCat);
  let body;
  if (RP.msg) body = h("div", { class: "err" }, RP.msg);
  else if (!RP.loaded) body = h("div", { class: "sub" }, "Loading...");
  else {
    const R = rpBuild();
    const th = (l, i) => h("th", { class: R.right.includes(i) ? "r" : "" }, l);
    const td = (c, i, bold, kind) => h("td", { class: (R.right.includes(i) ? "r num" : ""), style: bold || kind === "g" ? "font-weight:600;background:#F9FAFB" : kind === "c" && i === 0 ? "padding-left:28px;color:var(--muted)" : "" }, c);
    body = h("div", { style: "display:flex;flex-direction:column;gap:8px" },
      h("div", { class: "card", style: "padding:0;overflow:auto" }, h("table", { class: "t" }, h("thead", null, h("tr", null, R.head.map(th))),
        h("tbody", null, R.rows.length ? [...R.rows.map((r, ri) => h("tr", null, r.map((c, i) => td(c, i, false, R.kinds && R.kinds[ri])))), h("tr", null, R.total.map((c, i) => td(c, i, true)))]
          : h("tr", null, h("td", { colspan: String(R.head.length), class: "sub", style: "text-align:center" }, "Nothing to show for this period."))))),
      R.note ? h("div", { class: "sub" }, R.note) : null,
      R.rows.length ? h("div", { style: "display:flex;gap:8px" }, h("button", { class: "btn sm", type: "button", onclick: () => rpCsv(R) }, "Download CSV"),
        R.daily ? h("button", { class: "btn sm p", type: "button", onclick: () => rpPrintDaily(R) }, "Print report") : null) : null);
  }
  app.replaceChildren(shell("Reports", null, h("div", { style: "display:flex;flex-direction:column;gap:14px" }, tabs, filters, body), "reports"));
}

function rpPrintDaily(R) {
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rows = R.rows.map((r, i) => `<tr class="${R.kinds[i]}">${r.map((c, j) => `<td class="${j ? "n" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("") + `<tr class="t">${R.total.map((c, j) => `<td class="${j ? "n" : ""}">${esc(c)}</td>`).join("")}</tr>`;
  const gen = new Date().toLocaleString("en-IN");
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(R.title || "Daily excise report")} ${esc(R.period || rpD(RP.to))}</title><style>
    body{font:13px/1.35 Arial,sans-serif;margin:24px;color:#101828}h1{font-size:18px;margin:0 0 6px}.m{margin:2px 0}table{border-collapse:collapse;width:100%;margin-top:14px}
    th,td{border:1px solid #98A2B3;padding:6px 8px;text-align:left}th{background:#F2F4F7}td.n,th.n{text-align:right}tr.g td{font-weight:700;background:#F9FAFB}tr.c td:first-child{padding-left:22px}tr.t td{font-weight:700;border-top:2px solid #101828}
    .note{margin-top:10px;font-size:12px;color:#475467}.sig{margin-top:42px;display:flex;justify-content:space-between}.no-print{margin:10px 0}@media print{.no-print{display:none}}</style>
    <h1>${esc(R.title || "Daily excise report")}</h1><div class="m"><b>Shop name:</b> ${esc(SHOP_NAME)}</div><div class="m"><b>${R.period ? "Period" : "Date"}:</b> ${esc(R.period || rpD(RP.to))}</div><div class="m"><b>Generated:</b> ${esc(gen)}</div>
    <div class="no-print"><button onclick="window.print()">Print</button></div>
    <table><thead><tr>${R.head.map((c, j) => `<th class="${j ? "n" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
    <div class="note">${esc(R.note)}</div><div class="sig"><div>Prepared by: ____________________</div><div>Signature: ____________________</div></div>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank"); if (!w) { RP.msg = "Your browser blocked the new tab. Allow pop-ups for this page and try again."; renderReports(); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
