// Banks and wallet: bank deposits, transfers to the BEVCO wallet, opening balance, daily wallet view.
const BW = { banks: [], entries: [], days: [], opening: null, now: null, loaded: false, msg: "", busy: false, kind: "deposit", confirmDel: null, editOpen: false,
             date: new Date().toISOString().slice(0, 10), bank: "", amount: "", note: "" };

async function bwLoad() {
  const [b, e, o, d, n] = await Promise.all([
    sb.from("banks").select("id,name").order("name"),
    sb.from("bank_entries").select("id,entry_date,bank_id,kind,amount,note").order("entry_date", { ascending: false }).order("id", { ascending: false }).limit(30),
    sb.from("wallet_opening").select("as_of_date,amount").eq("id", 1).maybeSingle(),
    sb.from("v_wallet_day").select("*").order("day", { ascending: false }).limit(60),
    sb.rpc("wallet_now")]);
  const err = b.error || e.error || o.error || d.error || n.error;
  if (err) { BW.msg = friendly(err); } else {
    BW.msg = ""; BW.banks = b.data; BW.entries = e.data; BW.opening = o.data; BW.days = d.data; BW.now = n.data;
    if (!BW.bank && BW.banks.length) BW.bank = String(BW.banks[0].id);
  }
  BW.loaded = true; renderBanks();
}

const bwName = (id) => (BW.banks.find((x) => x.id === id) || {}).name || "";
const bwDate = (s) => { const [y, m, d] = String(s).split("-"); return d + "/" + m + "/" + y; };

function bwForm() {
  const kindBtn = (k, label) => h("button", { class: "btn sm" + (BW.kind === k ? " p" : ""), type: "button", "aria-pressed": String(BW.kind === k), onclick: () => { BW.kind = k; renderBanks(); } }, label);
  const date = h("input", { class: "inp", type: "date", value: BW.date, onchange: (e) => { BW.date = e.target.value; } });
  const bank = h("select", { class: "inp", onchange: (e) => { BW.bank = e.target.value; } }, BW.banks.map((x) => h("option", { value: String(x.id), selected: String(x.id) === BW.bank }, x.name)));
  const amount = h("input", { class: "inp num", type: "number", min: "0", step: "0.01", inputmode: "decimal", placeholder: "0.00", value: BW.amount, oninput: (e) => { BW.amount = e.target.value; } });
  const note = h("input", { class: "inp", type: "text", maxlength: "120", placeholder: "Optional", value: BW.note, oninput: (e) => { BW.note = e.target.value; } });
  const save = h("button", { class: "btn p", type: "button", disabled: BW.busy, onclick: async () => {
    const amt = Number(BW.amount);
    if (!BW.date) { BW.msg = "Choose a date."; return renderBanks(); }
    if (!BW.bank) { BW.msg = "Choose a bank."; return renderBanks(); }
    if (!(amt > 0)) { BW.msg = "Enter an amount above zero."; return renderBanks(); }
    BW.busy = true; BW.msg = ""; renderBanks();
    const uid = (await sb.auth.getSession()).data.session.user.id;
    const { error } = await sb.from("bank_entries").insert({ entry_date: BW.date, bank_id: Number(BW.bank), kind: BW.kind, amount: amt, note: BW.note.trim() || null, created_by: uid });
    BW.busy = false;
    if (error) { BW.msg = friendly(error); return renderBanks(); }
    BW.amount = ""; BW.note = ""; toast("Saved"); bwLoad();
  } }, BW.busy ? "Saving..." : "Save entry");
  return h("div", { class: "card", style: "padding:16px;display:flex;flex-direction:column;gap:12px" },
    h("b", { style: "color:var(--ink)" }, "New entry"),
    h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, kindBtn("deposit", "Cash deposited to bank"), kindBtn("transfer_to_wallet", "Bank to BEVCO wallet")),
    h("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px" },
      h("label", { class: "fld" }, "Date", date), h("label", { class: "fld" }, "Bank", bank), h("label", { class: "fld" }, "Amount (₹)", amount), h("label", { class: "fld" }, "Note", note)),
    h("div", { class: "sub" }, BW.kind === "deposit" ? "Cash you paid into the bank. It does not change the wallet." : "Money moved from the bank into the BEVCO wallet. This raises the wallet balance."),
    h("div", null, save));
}

function bwOpening() {
  const o = BW.opening;
  if (state.staff.role !== "owner") return null;
  if (!BW.editOpen) return h("div", { class: "sub" }, o ? "Wallet opening: ₹" + inr(o.amount) + " as on " + bwDate(o.as_of_date) + ". " : "Wallet opening is not set. ",
    h("button", { class: "btn sm", type: "button", style: "margin-left:8px", onclick: () => { BW.editOpen = true; renderBanks(); } }, "Change opening balance"));
  const d = h("input", { class: "inp", type: "date", value: o ? o.as_of_date : BW.date });
  const a = h("input", { class: "inp num", type: "number", min: "0", step: "0.01", inputmode: "decimal", value: o ? o.amount : "0" });
  return h("div", { class: "card", style: "padding:16px;display:flex;flex-direction:column;gap:12px" },
    h("b", { style: "color:var(--ink)" }, "Wallet opening balance"),
    h("div", { class: "sub" }, "The wallet balance the day you start using BottleKhata. Bills and transfers before this date are ignored."),
    h("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;max-width:520px" }, h("label", { class: "fld" }, "As on date", d), h("label", { class: "fld" }, "Amount (₹)", a)),
    h("div", { style: "display:flex;gap:8px" },
      h("button", { class: "btn p", type: "button", onclick: async () => {
        const amt = Number(a.value);
        if (!d.value || !(amt >= 0)) { BW.msg = "Enter a date and an amount of zero or more."; return renderBanks(); }
        const { error } = await sb.from("wallet_opening").upsert({ id: 1, as_of_date: d.value, amount: amt });
        if (error) { BW.msg = friendly(error); return renderBanks(); }
        BW.editOpen = false; toast("Saved"); bwLoad(); } }, "Save"),
      h("button", { class: "btn", type: "button", onclick: () => { BW.editOpen = false; renderBanks(); } }, "Cancel")));
}

function bwEntries() {
  const owner = state.staff.role === "owner";
  const rows = BW.entries.map((e) => h("tr", null, h("td", { class: "num" }, bwDate(e.entry_date)), h("td", null, bwName(e.bank_id)),
    h("td", null, e.kind === "deposit" ? h("span", { class: "bdg b-neu" }, "Deposit") : h("span", { class: "bdg b-ok" }, "To wallet")),
    h("td", { class: "num r" }, "₹" + inr(e.amount)), h("td", { class: "hide-s" }, e.note || ""),
    h("td", { class: "r" }, owner ? h("button", { class: "btn sm d", type: "button", onclick: async () => {
      if (BW.confirmDel !== e.id) { BW.confirmDel = e.id; return renderBanks(); }
      const { error } = await sb.from("bank_entries").delete().eq("id", e.id);
      BW.confirmDel = null; if (error) { BW.msg = friendly(error); return renderBanks(); } toast("Deleted"); bwLoad(); } }, BW.confirmDel === e.id ? "Sure? Delete" : "Delete") : null)));
  return h("div", { class: "card", style: "padding:0;overflow:auto" }, h("table", { class: "t" },
    h("thead", null, h("tr", null, h("th", null, "Date"), h("th", null, "Bank"), h("th", null, "Type"), h("th", { class: "r" }, "Amount"), h("th", { class: "hide-s" }, "Note"), h("th", null, ""))),
    h("tbody", null, rows.length ? rows : h("tr", null, h("td", { colspan: "6", class: "sub", style: "text-align:center" }, "No bank entries yet.")))));
}

function bwDays() {
  const rows = BW.days.map((d) => h("tr", { class: d.short ? "short" : "" }, h("td", { class: "num" }, bwDate(d.day)),
    h("td", { class: "num r" }, "₹" + inr(d.deposits)), h("td", { class: "num r" }, "₹" + inr(d.transfers)), h("td", { class: "num r" }, "₹" + inr(d.bills)),
    h("td", { class: "num r", style: d.short ? "color:var(--err);font-weight:600" : "" }, "₹" + inr(d.wallet_balance)),
    h("td", null, d.short ? h("span", { class: "bdg b-warn" }, "Short ₹" + inr(d.short_by)) : "")));
  return h("div", { class: "card", style: "padding:0;overflow:auto" }, h("table", { class: "t" },
    h("thead", null, h("tr", null, h("th", null, "Day"), h("th", { class: "r" }, "Deposited"), h("th", { class: "r" }, "To wallet"), h("th", { class: "r" }, "Bills paid"), h("th", { class: "r" }, "Wallet balance"), h("th", null, ""))),
    h("tbody", null, rows.length ? rows : h("tr", null, h("td", { colspan: "6", class: "sub", style: "text-align:center" }, "No days yet. Set the opening balance, then add entries or confirm a purchase.")))));
}

function bwBody() {
  if (!BW.loaded) return h("div", { class: "sub" }, "Loading...");
  const shortDays = BW.days.filter((d) => d.short).length;
  const stat = (k, v, bad) => h("div", null, h("div", { class: "lbl" }, k), h("div", { class: "num", style: "font-size:22px;font-weight:600;color:" + (bad ? "var(--err)" : "var(--ink)") }, v));
  const now = BW.now === null || BW.now === undefined ? null : Number(BW.now);
  const top = h("div", { class: "card", style: "padding:14px 16px;display:flex;gap:32px;flex-wrap:wrap" },
    stat("Wallet balance now", now === null ? "Not set" : "₹" + inr(now), now !== null && now < 0),
    stat("Opening balance", BW.opening ? "₹" + inr(BW.opening.amount) : "Not set"), stat("Days with a shortage", String(shortDays), shortDays > 0));
  const warn = (now !== null && now < 0) ? h("div", { class: "bdg b-warn", style: "height:auto;padding:8px 12px;font-size:13px" }, "Wallet is short by ₹" + inr(-now) + ". Transfer money from a bank before the next purchase.") : null;
  return h("div", { style: "display:flex;flex-direction:column;gap:16px" }, top, warn, bwOpening(), bwForm(),
    h("h2", { style: "font-size:16px" }, "Recent bank entries"), bwEntries(), h("h2", { style: "font-size:16px" }, "Wallet by day"), bwDays());
}

function renderBanks() { app.replaceChildren(shell("Banks and wallet", null, h("div", { style: "display:flex;flex-direction:column;gap:12px" }, BW.msg ? h("div", { class: "err" }, BW.msg) : null, bwBody()), "banks")); }
