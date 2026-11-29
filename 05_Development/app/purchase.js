"use strict";
// ---------- New purchase: upload the invoice + transport pass, check, confirm ----------
const P = { step: 1, busy: false, msg: "", files: {}, inv: null, tp: null, checks: [], rows: [], licences: [],
            licenceId: null, received: "", ack: false, dup: null, wallet: null, done: null };

function pReset() { Object.assign(P, { step: 1, busy: false, msg: "", files: {}, inv: null, tp: null, checks: [], rows: [], licenceId: null, ack: false, dup: null, wallet: null, done: null, received: new Date().toISOString().slice(0, 10) }); }
pReset();

const isoDate = (dmy) => { const m = (dmy || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? m[3] + "-" + m[2] + "-" + m[1] : null; };

async function pReadFiles(fileList) {
  P.busy = true; P.msg = "Reading..."; renderPurchase();
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
    for (const f of fileList) {
      if (!/\.pdf$/i.test(f.name)) throw new Error(f.name + " is not a PDF.");
      const pages = await BEVCO.readPdf(await f.arrayBuffer(), pdfjsLib), kind = BEVCO.kindOf(pages);
      if (kind === "invoice") { P.inv = BEVCO.parseInvoice(pages); P.files.invoice = f.name; }
      else if (kind === "tp") { P.tp = BEVCO.parseTP(pages); P.files.tp = f.name; }
      else throw new Error(f.name + " does not look like a BEVCO invoice or a transport pass. Scanned or photographed copies cannot be read.");
    }
    P.msg = "";
    if (P.inv && P.tp) await pCheck();
  } catch (e) { P.msg = "Could not read the file. " + (e.message || e); }
  P.busy = false; renderPurchase();
}

async function pCheck() {
  const { pairs, checks } = BEVCO.match(P.inv, P.tp);
  P.checks = checks;
  const lic = await sb.from("licences").select("id,code,name,tp_form").order("id");
  P.licences = lic.data || [];
  const hit = P.licences.find((l) => l.tp_form === P.tp.form);
  P.licenceId = hit ? hit.id : null;
  P.rows = pairs.map(({ inv: il, tp: t }) => {
    const r = { il, t, cat: t ? BEVCO.appCategory(t) : "", strength: null, product: null, status: "" };
    if (!t) { r.status = "notp"; return r; }
    const cat = state.categories.find((c) => c.name === r.cat);
    if (!cat) { r.status = "nocat"; return r; }
    r.strength = r.cat === "IML" ? BEVCO.imlStrength(t) : null;
    const names = (p) => [p.brand, p.bill_name].filter(Boolean).map(BEVCO.norm);
    r.product = state.products.find((p) => p.category === r.cat && p.size_ml === il.size_ml && p.active &&
      (names(p).includes(BEVCO.norm(il.brand)) || names(p).includes(BEVCO.norm(t.brand)))) || null;
    r.pack = state.packTypes.find((p) => p.grp === cat.grp && p.size_ml === il.size_ml);
    r.status = r.product ? "match" : r.pack ? "new" : "nosize";
    return r;
  });
  const d = await sb.from("purchases").select("id,invoice_date").eq("invoice_no", P.inv.invoice_no).limit(1);
  P.dup = d.data && d.data[0] ? d.data[0] : null;
  const w = await sb.rpc("wallet_now"); P.wallet = w.error ? null : w.data;
  P.ack = false; P.step = 2;
}

function pBlockers() {
  const b = [];
  if (P.dup) b.push("This invoice was already entered on " + P.dup.invoice_date + ".");
  if (!P.licenceId) b.push("Choose the licence.");
  if (!P.received) b.push("Enter the date received.");
  for (const r of P.rows) {
    if (r.status === "notp") b.push(r.il.brand + " " + r.il.size_ml + " ml is not on the transport pass.");
    if (r.status === "nocat") b.push("Category " + (r.t.category || r.t.kind) + " is not set up in the app.");
    if (r.status === "nosize") b.push(r.il.size_ml + " ml is not set up for " + r.cat + " (" + r.il.brand + ").");
  }
  const failed = P.checks.filter((c) => !c.ok);
  if (failed.length && !P.ack) b.push("Tick the box to confirm you have looked at the failed checks.");
  return b;
}

async function pConfirm() {
  const blockers = pBlockers(); if (blockers.length) { P.msg = blockers[0]; return renderPurchase(); }
  P.busy = true; P.msg = "Saving..."; renderPurchase();
  try {
    // 1. add brands and sizes that are new to the catalogue (MRP from the bill)
    const brandIds = {};
    for (const r of P.rows) if (!r.product && !r.product_id) {
      const key = r.cat + "|" + BEVCO.norm(r.il.brand);
      const existing = r.linkBrand ? { brand_id: r.linkBrand } : state.products.find((p) => p.category === r.cat && [p.brand, p.bill_name].filter(Boolean).map(BEVCO.norm).includes(BEVCO.norm(r.il.brand)));
      if (existing) brandIds[key] = existing.brand_id;
      if (!brandIds[key]) {
        const cat = state.categories.find((c) => c.name === r.cat);
        const b = await sb.from("brands").insert({ category_id: cat.id, name: r.il.brand, iml_strength: r.strength || null }).select("id").single();
        if (b.error) throw b.error; brandIds[key] = b.data.id;
      }
      const pr = await sb.from("products").insert({ brand_id: brandIds[key], pack_type_id: r.pack.id, mrp: r.il.mrp }).select("id").single();
      if (pr.error) throw pr.error; r.product_id = pr.data.id;
    }
    // 1b. a brand linked to a bill name remembers that name, so the next bill matches by itself
    for (const id of new Set(P.rows.filter((r) => r.linkBrand).map((r) => r.linkBrand))) {
      const r = P.rows.find((x) => x.linkBrand === id);
      const u = await sb.from("brands").update({ bill_name: r.il.brand }).eq("id", id);
      if (u.error) throw u.error;
    }
    // 2. save the purchase in one step
    const payload = {
      licence_id: P.licenceId, invoice_no: P.inv.invoice_no, invoice_date: isoDate(P.inv.invoice_date), received_date: P.received,
      tp_no: P.tp.tp_no, tp_form: P.tp.form, vehicle_no: P.tp.vehicle_no, route: P.tp.route,
      goods_amount: P.inv.goods_total, special_purpose_fee: P.inv.special_purpose_fee, round_off_govt: P.inv.round_off_govt,
      tcs: P.inv.tcs, rounding: P.inv.rounded_off, total_payable: P.inv.total_payable,
      checks_passed: P.checks.filter((c) => c.ok).length, checks_total: P.checks.length,
      note: P.tp.valid_period ? "TP valid: " + P.tp.valid_period : null,
      lines: P.rows.map((r) => ({ product_id: r.product ? r.product.product_id : r.product_id, batch_no: r.t.batch_no, cases: r.il.cases, loose: r.il.loose,
        bottles: r.il.bottles, bl: r.t.bulk_litres, lpl: r.t.lpl, mrp: r.il.mrp, amount: r.il.amount })) };
    const res = await sb.rpc("confirm_purchase", { p: payload });
    if (res.error) throw res.error;
    P.done = { id: res.data, invoice: P.inv.invoice_no, bottles: P.inv.total_bottles, total: P.inv.total_payable, lines: P.rows.length,
               newItems: P.rows.filter((r) => !r.product).length };
    P.step = 3; P.msg = "";
    await loadAll();
  } catch (e) { P.msg = friendly(e); }
  P.busy = false; renderPurchase();
}

function renderPurchase() {
  const note = P.msg ? h("div", { class: P.busy ? "sub" : "err", role: "status" }, P.msg) : null;
  let body;
  if (P.step === 1) body = pStepUpload(note);
  else if (P.step === 2) body = pStepCheck(note);
  else body = pStepDone();
  app.replaceChildren(shell("New purchase", null, body, "purchase"));
}

const stepper = (n) => h("div", { class: "sub", style: "display:flex;gap:16px;margin-bottom:12px;flex-wrap:wrap" },
  ["1  Upload", "2  Check lines", "3  Done"].map((s, i) => h("span", { style: "font-weight:" + (i + 1 === n ? 600 : 400) + ";color:" + (i + 1 === n ? "var(--green)" : "var(--muted)") }, s)));

function pFileCard(label, name, ok, facts) {
  return h("div", { class: "card", style: "padding:14px 16px;flex:1;min-width:260px" },
    h("div", { style: "display:flex;justify-content:space-between;gap:8px" }, h("b", { style: "color:var(--ink)" }, label),
      ok ? h("span", { class: "bdg b-ok" }, "Read") : h("span", { class: "bdg b-neu" }, "Waiting")),
    h("div", { class: "sub", style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, name || "Not added yet"),
    facts ? h("div", { style: "margin-top:8px;font-size:13px" }, facts) : null);
}

function pStepUpload(note) {
  const input = h("input", { type: "file", accept: "application/pdf,.pdf", multiple: true, style: "display:none", id: "pf", onchange: (e) => { const fl = [...e.target.files]; e.target.value = ""; pReadFiles(fl); } });
  const drop = h("div", { class: "card", style: "padding:28px;text-align:center;border-style:dashed;cursor:pointer",
    onclick: () => input.click(),
    ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); pReadFiles([...e.dataTransfer.files]); } },
    h("div", { style: "font-weight:600;color:var(--ink);font-size:16px" }, "Add the BEVCO invoice and the transport pass"),
    h("div", { class: "sub", style: "margin:4px 0 12px" }, "Select both PDFs together, or one at a time. They are matched against each other."),
    h("button", { class: "btn p", type: "button", disabled: P.busy }, P.busy ? "Reading..." : "Choose PDF files"), input);
  return h("div", { style: "max-width:760px;display:flex;flex-direction:column;gap:12px" }, stepper(1), drop,
    h("div", { style: "display:flex;gap:12px;flex-wrap:wrap" },
      pFileCard("Invoice", P.files.invoice, !!P.inv, P.inv ? P.inv.invoice_no : null),
      pFileCard("Transport pass", P.files.tp, !!P.tp, P.tp ? P.tp.tp_no : null)),
    note,
    h("div", { class: "sub" }, "Only the PDFs downloaded from the portal can be read. Photos and scans cannot."));
}

// a bill brand that is not in the catalogue can be linked to a brand that is (same brand, different name)
function linkPick(r) {
  if (!r.cat || (r.status !== "new" && !r.linkBrand)) return null;
  const seen = new Map();
  state.products.filter((p) => p.category === r.cat && p.active).forEach((p) => seen.set(p.brand_id, p.brand));
  const opts = [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  return h("select", { class: "inp", style: "height:36px;margin-top:4px;font-size:13px;min-width:170px", "aria-label": "Same brand as, for " + r.il.brand,
    onchange: (e) => {
      const id = Number(e.target.value) || null;
      for (const x of P.rows.filter((y) => y.cat === r.cat && BEVCO.norm(y.il.brand) === BEVCO.norm(r.il.brand) && (y.status === "new" || y.linkBrand))) {   // every size of this bill brand
        x.linkBrand = id;
        x.product = id ? state.products.find((p) => p.brand_id === id && p.size_ml === x.il.size_ml && p.active) || null : null;
        x.status = x.product ? "match" : x.pack ? "new" : "nosize"; }
      renderPurchase(); } },
    h("option", { value: "" }, "New brand"), opts.map(([id, n]) => h("option", { value: id, selected: r.linkBrand === id }, "Same as: " + n)));
}
const STATUS = {
  match: () => h("span", { class: "bdg b-ok" }, "Matched"),
  new: () => h("span", { class: "bdg b-warn" }, "New item"),
  nosize: () => h("span", { class: "bdg b-warn" }, "Size not set up"),
  nocat: () => h("span", { class: "bdg b-warn" }, "Category not set up"),
  notp: () => h("span", { class: "bdg b-warn" }, "Not on TP") };

function pStepCheck(note) {
  const passed = P.checks.filter((c) => c.ok).length, failed = P.checks.filter((c) => !c.ok);
  const blockers = pBlockers(), inv = P.inv, wallet = P.wallet, after = wallet === null ? null : wallet - inv.total_payable;
  const lic = h("select", { class: "inp", style: "width:auto;min-width:220px", "aria-label": "Licence", onchange: (e) => { P.licenceId = Number(e.target.value) || null; renderPurchase(); } },
    h("option", { value: "" }, "Choose licence"), P.licences.map((l) => h("option", { value: l.id, selected: l.id === P.licenceId }, l.name)));
  const rec = h("input", { class: "inp", type: "date", style: "width:auto", "aria-label": "Date received", value: P.received, onchange: (e) => { P.received = e.target.value; renderPurchase(); } });

  const banner = failed.length
    ? h("div", { class: "err" }, h("b", null, failed.length + " of " + P.checks.length + " checks failed. "), failed.map((c) => h("div", null, c.check + ": " + c.detail)),
        h("label", { style: "display:flex;gap:8px;align-items:center;margin-top:8px;min-height:44px" },
          h("input", { type: "checkbox", checked: P.ack, onchange: (e) => { P.ack = e.target.checked; renderPurchase(); } }), "I have looked at these and still want to save"))
    : h("div", { class: "bdg b-ok", style: "height:auto;padding:8px 12px;font-size:13px" }, passed + " of " + P.checks.length + " checks passed. The transport pass and the invoice agree on every line.");

  const table = h("table", { class: "t" },
    h("thead", null, h("tr", null, h("th", null, "Item"), h("th", null, "Size"), h("th", { class: "hide-s" }, "Batch"), h("th", { class: "r" }, "Cases"),
      h("th", { class: "r hide-s" }, "Bottles"), h("th", { class: "r" }, "MRP ₹"), h("th", { class: "r" }, "Amount ₹"), h("th", null, "Status"))),
    h("tbody", null, P.rows.map((r) => {
      const old = r.product && r.product.mrp !== null && Number(r.product.mrp) !== r.il.mrp ? h("div", { class: "sub" }, "MRP " + inr(r.product.mrp) + " → " + inr(r.il.mrp)) : null;
      return h("tr", null,
        h("td", null, r.il.brand, h("div", { class: "sub" }, r.cat + (r.strength ? " · " + r.strength : ""))),
        h("td", { class: "num", style: "white-space:nowrap" }, r.il.size_ml + " ml"), h("td", { class: "hide-s num" }, r.t ? r.t.batch_no : ""),
        h("td", { class: "r num" }, r.il.cases + "-" + r.il.loose), h("td", { class: "r num hide-s" }, r.il.bottles),
        h("td", { class: "r num" }, inr(r.il.mrp), old), h("td", { class: "r num" }, inr(r.il.amount)),
        h("td", null, STATUS[r.status](), linkPick(r)));
    })));

  const kv = (k, v) => h("div", { style: "display:flex;justify-content:space-between;gap:16px" }, h("span", { class: "sub" }, k), h("span", { class: "num" }, v));
  const walletBox = wallet === null ? h("div", { class: "sub" }, "Wallet balance not set up yet.") :
    h("div", null, kv("Wallet now", "₹" + inr(wallet)), kv("After this bill", "₹" + inr(after)),
      after < 0 ? h("span", { class: "bdg b-warn", style: "margin-top:4px" }, "Short by ₹" + inr(-after) + ". Add a bank transfer.") : null);

  return h("div", { style: "display:flex;flex-direction:column;gap:12px;padding-bottom:16px" }, stepper(2),
    h("div", { style: "display:flex;gap:12px;flex-wrap:wrap" },
      pFileCard("Invoice", P.files.invoice, true, [inv.invoice_no, h("div", { class: "sub" }, "Dated " + inv.invoice_date + " · " + inv.depot)]),
      pFileCard("Transport pass", P.files.tp, true, [P.tp.tp_no, h("div", { class: "sub" }, P.tp.form + " · " + P.tp.vehicle_no + " · " + P.tp.route)])),
    banner,
    h("div", { class: "bar", style: "margin:0" }, h("label", { class: "fld" }, "Licence", lic), h("label", { class: "fld" }, "Date received", rec)),
    h("div", { class: "card", style: "overflow:auto" }, table),
    h("div", { class: "card", style: "padding:14px 16px;display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start" },
      h("div", { style: "flex:1;min-width:260px;display:flex;flex-direction:column;gap:2px" },
        kv("Goods", inr(inv.goods_total)), kv("Special purpose fee", inr(inv.special_purpose_fee)), kv("Round off to Govt", inr(inv.round_off_govt)),
        kv("TCS " + inv.tcs_percent + "%", inr(inv.tcs)), kv("Rounding", inr(inv.rounded_off)),
        h("div", { style: "display:flex;justify-content:space-between;border-top:1px solid var(--line);margin-top:6px;padding-top:6px;font-weight:700;color:var(--ink);font-size:16px" },
          h("span", null, "Total paid"), h("span", { class: "num" }, "₹" + inr(inv.total_payable)))),
      h("div", { style: "flex:1;min-width:260px" }, walletBox)),
    note,
    blockers.length ? h("div", { class: "sub" }, blockers[0]) : null,
    h("div", { style: "display:flex;gap:10px;justify-content:flex-end" },
      h("button", { class: "btn", type: "button", disabled: P.busy, onclick: () => { pReset(); renderPurchase(); } }, "Start over"),
      h("button", { class: "btn p", type: "button", style: "height:48px", disabled: P.busy || blockers.length > 0, onclick: pConfirm }, P.busy ? "Saving..." : "Confirm purchase")));
}

function pStepDone() {
  const d = P.done;
  return h("div", { style: "max-width:560px;display:flex;flex-direction:column;gap:12px" }, stepper(3),
    h("div", { class: "card", style: "padding:20px;display:flex;flex-direction:column;gap:8px" },
      h("div", { class: "bdg b-ok", style: "align-self:flex-start" }, "Saved"),
      h("h2", { style: "font-size:18px" }, "Purchase recorded"),
      h("div", { class: "sub" }, d.invoice),
      h("div", null, d.lines + " lines · " + d.bottles + " bottles · ₹" + inr(d.total) + " paid"),
      d.newItems ? h("div", { class: "sub" }, d.newItems + " new item(s) were added to Products with the MRP from the bill.") : null,
      h("div", { class: "sub" }, "Stock received, MRPs updated and the wallet reduced.")),
    h("div", { style: "display:flex;gap:10px" },
      h("button", { class: "btn p", type: "button", onclick: () => { pReset(); renderPurchase(); } }, "Enter another purchase"),
      h("button", { class: "btn", type: "button", onclick: () => { state.view = "products"; render(); } }, "Go to Products")));
}
