// Purchases list: look at every saved bill; the owner can change its dates, delete it, or wipe all test data.
const PL = { rows: [], loaded: false, msg: "", open: null, edit: null, del: null, busy: false, resetWord: "" };

async function plLoad() {
  PL.loaded = false; PL.msg = ""; renderBills();
  const { data, error } = await sb.from("purchases").select("id,invoice_no,invoice_date,received_date,tp_no,total_payable,note,purchase_lines(product_id,cases,loose_bottles,bottles,mrp_on_bill,amount)")
    .order("invoice_date", { ascending: false }).order("id", { ascending: false }).limit(200);
  if (error) { PL.msg = friendly(error); PL.rows = []; } else PL.rows = data;
  PL.loaded = true; renderBills();
}
const plD = (s) => { if (!s) return ""; const [y, m, d] = String(s).split("-"); return d + "/" + m + "/" + y; };

async function plRun(fn, okMsg) {
  PL.busy = true; PL.msg = ""; renderBills();
  const { data, error } = await fn();
  PL.busy = false;
  if (error) { PL.msg = friendly(error); renderBills(); return null; }
  toast(okMsg(data)); PL.open = PL.edit = PL.del = null; PL.resetWord = "";
  await loadAll(); CL.loaded = false; SL.loaded = false; BW.loaded = false; RP.loaded = false;   // other screens read fresh data next time
  plLoad(); return data;
}

function plLines(r) {
  const pr = (id) => state.products.find((p) => p.product_id === id);
  return h("div", { class: "card", style: "padding:0;overflow:auto;margin:0 0 8px" }, h("table", { class: "t" },
    h("thead", null, h("tr", null, h("th", null, "Item"), h("th", null, "Size"), h("th", { class: "r" }, "Cases"), h("th", { class: "r" }, "Bottles"), h("th", { class: "r" }, "MRP"), h("th", { class: "r" }, "Amount"))),
    h("tbody", null, r.purchase_lines.map((l) => { const p = pr(l.product_id);
      return h("tr", null, h("td", null, p ? p.brand : "Product " + l.product_id), h("td", { class: "num" }, p ? p.size_ml + " ml" : ""), h("td", { class: "num r" }, l.cases + "-" + l.loose_bottles),
        h("td", { class: "num r" }, String(l.bottles)), h("td", { class: "num r" }, l.mrp_on_bill === null ? "" : inr(l.mrp_on_bill)), h("td", { class: "num r" }, "₹" + inr(l.amount))); }))));
}

function plActions(r) {
  if (state.staff.role !== "owner") return null;
  if (PL.edit === r.id) {
    const inv = h("input", { class: "inp", type: "date", value: r.invoice_date }), rec = h("input", { class: "inp", type: "date", value: r.received_date || r.invoice_date }), note = h("input", { class: "inp", type: "text", maxlength: "200", value: r.note || "" });
    return h("div", { class: "card", style: "padding:14px;display:flex;flex-direction:column;gap:12px;margin-bottom:8px" },
      h("div", { class: "sub" }, "The invoice date decides the day the wallet is charged. The received date decides the day the stock arrives. To fix items or quantities, delete the purchase and enter it again."),
      h("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px" }, h("label", { class: "fld" }, "Invoice date", inv), h("label", { class: "fld" }, "Date received", rec), h("label", { class: "fld" }, "Note", note)),
      h("div", { style: "display:flex;gap:8px" },
        h("button", { class: "btn p", type: "button", disabled: PL.busy, onclick: () => { if (!inv.value || !rec.value) { PL.msg = "Choose both dates."; return renderBills(); }
          plRun(() => sb.rpc("change_purchase_dates", { pid: r.id, new_invoice: inv.value, new_received: rec.value, new_note: note.value.trim() || null }), () => "Dates changed"); } }, "Save changes"),
        h("button", { class: "btn", type: "button", onclick: () => { PL.edit = null; renderBills(); } }, "Cancel")));
  }
  if (PL.del === r.id) {
    const btl = r.purchase_lines.reduce((s, l) => s + l.bottles, 0);
    return h("div", { class: "err", style: "margin-bottom:8px;display:flex;flex-direction:column;gap:10px" },
      h("div", null, h("b", null, "Delete invoice " + r.invoice_no + "? "), "This removes " + btl + " bottles from the stock received, puts the MRPs back to what they were before this bill, and gives ₹" + inr(r.total_payable) + " back to the wallet. Brands and sizes it added to Products stay. This cannot be undone."),
      h("div", { style: "display:flex;gap:8px" },
        h("button", { class: "btn d", type: "button", disabled: PL.busy, onclick: () => plRun(() => sb.rpc("delete_purchase", { pid: r.id }), (d) => "Deleted " + d.invoice + (d.days_with_counts ? ". Check that day's closing count." : "")) }, PL.busy ? "Deleting..." : "Yes, delete this purchase"),
        h("button", { class: "btn", type: "button", onclick: () => { PL.del = null; renderBills(); } }, "Keep it")));
  }
  return h("div", { style: "display:flex;gap:8px;margin-bottom:8px" },
    h("button", { class: "btn sm", type: "button", onclick: () => { PL.edit = r.id; renderBills(); } }, "Change dates"),
    h("button", { class: "btn sm d", type: "button", onclick: () => { PL.del = r.id; renderBills(); } }, "Delete purchase"));
}

function plReset() {
  return null;   // removed at go-live: the shop is live, so there must be no way to wipe the data from the app
  if (state.staff.role !== "owner") return null;
  const word = h("input", { class: "inp", type: "text", placeholder: "Type RESET", value: PL.resetWord, style: "max-width:200px", "aria-label": "Type RESET to confirm",
    oninput: (e) => { PL.resetWord = e.target.value; btn.disabled = PL.busy || PL.resetWord !== "RESET"; } });
  const btn = h("button", { class: "btn d", type: "button", disabled: PL.busy || PL.resetWord !== "RESET",
    onclick: () => plRun(() => sb.rpc("reset_test_data", { confirm: PL.resetWord }), (d) => "Fresh start: " + d.purchases + " purchases, " + d.stock_rows + " stock rows, " + d.bank_entries + " bank entries removed") }, "Remove all test data");
  return h("div", { class: "card", style: "padding:16px;display:flex;flex-direction:column;gap:10px" },
    h("b", { style: "color:var(--ink)" }, "Start fresh before going live"),
    h("div", { class: "sub" }, "Removes every purchase (undoing its MRP changes), every stock day (opening, received and closing counts) and every bank entry. Keeps your products and MRPs, banks, staff, licences and the wallet opening balance. Do this once when you finish testing, then enter the real opening stock. It cannot be undone."),
    h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, word, btn));
}

function renderBills() {
  let body;
  if (!PL.loaded) body = h("div", { class: "sub" }, "Loading...");
  else {
    const list = PL.rows.map((r) => {
      const btl = r.purchase_lines.reduce((s, l) => s + l.bottles, 0), cs = r.purchase_lines.reduce((s, l) => s + l.cases, 0), open = PL.open === r.id;
      return h("div", { style: "display:flex;flex-direction:column" },
        h("button", { class: "card", type: "button", "aria-expanded": String(open), style: "width:100%;text-align:left;padding:12px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap;cursor:pointer",
          onclick: () => { PL.open = open ? null : r.id; PL.edit = PL.del = null; renderBills(); } },
          h("b", { style: "min-width:96px;color:var(--ink)" }, (open ? "▾ " : "▸ ") + plD(r.invoice_date)), h("span", { style: "flex:1;min-width:180px;color:var(--ink)" }, r.invoice_no, h("div", { class: "sub" }, "TP " + r.tp_no + (r.received_date && r.received_date !== r.invoice_date ? " · received " + plD(r.received_date) : ""))),
          h("span", { class: "sub num" }, cs + " cases · " + btl + " btl"), h("span", { class: "num", style: "font-weight:600;color:var(--ink);min-width:110px;text-align:right" }, "₹" + inr(r.total_payable))),
        open ? h("div", { style: "padding:8px 0 0" }, plLines(r), r.note ? h("div", { class: "sub", style: "margin-bottom:8px" }, r.note) : null, plActions(r)) : null);
    });
    body = h("div", { style: "display:flex;flex-direction:column;gap:10px" },
      list.length ? list : h("div", { class: "empty card" }, "No purchases yet. Add one from New purchase."), plReset());
  }
  app.replaceChildren(shell("Purchases", null, h("div", { style: "display:flex;flex-direction:column;gap:12px" }, PL.msg ? h("div", { class: "err" }, PL.msg) : null, body), "bills"));
}
