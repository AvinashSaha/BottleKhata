// Home: a calm one-screen summary. Four numbers, today's closing, and only the things that need attention.
const HM = { loaded: false, msg: "", d: null };

const hmToday = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); };
const hmAdd = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); const p = (x) => String(x).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); };
const hmDiff = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);
const hmFmt = (s) => { const [y, m, d] = s.split("-"); return d + "/" + m + "/" + y; };

async function hmLoad() {
  HM.loaded = false; HM.msg = ""; renderHome();
  const today = hmToday();
  const [w, cur, set, locks, td, first] = await Promise.all([
    sb.rpc("wallet_now"), sb.from("v_current_stock").select("product_id,bottles,bottles_per_case,mrp").range(0, 4999),
    sb.from("settings").select("value").eq("key", "low_stock_cases").maybeSingle(),
    sb.from("day_locks").select("business_date").order("business_date", { ascending: false }).limit(1),
    sb.from("stock_days").select("opening_cases,opening_loose,received_cases,received_loose,closing_cases,closing_loose").eq("business_date", today),
    sb.from("stock_days").select("business_date").order("business_date", { ascending: true }).limit(1)]);
  const err = w.error || cur.error || locks.error || td.error || first.error;
  if (err) { HM.msg = friendly(err); HM.loaded = true; return renderHome(); }
  const d = { today, wallet: w.data === null ? null : Number(w.data), lastLocked: locks.data[0] ? locks.data[0].business_date : null, firstStock: first.data[0] ? first.data[0].business_date : null };
  const thr = set.data ? Number(set.data.value) || 2 : 2; d.thr = thr;
  d.bottles = 0; d.value = 0; d.low = 0; d.out = 0;
  for (const r of cur.data) { const b = Number(r.bottles); d.bottles += b; d.value += b * Number(r.mrp || 0); if (b <= 0) d.out++; else if (b < thr * r.bottles_per_case) d.low++; }
  d.rows = td.data.filter((r) => r.opening_cases + r.opening_loose + r.received_cases + r.received_loose > 0);
  d.n = d.rows.length; d.step1 = d.rows.filter((r) => r.closing_cases !== null).length; d.step2 = d.rows.filter((r) => r.closing_cases !== null && r.closing_loose !== null).length;
  d.todayLocked = d.lastLocked === today;
  // sales of the latest closed day
  d.salesDay = d.lastLocked;
  if (d.salesDay) { const s = await sb.from("v_sales_by_day").select("bottles,value_mrp").eq("business_date", d.salesDay);
    d.salesBtl = (s.data || []).reduce((a, r) => a + Number(r.bottles || 0), 0); d.salesVal = (s.data || []).reduce((a, r) => a + Number(r.value_mrp || 0), 0); }
  // days that should have been closed
  const yest = hmAdd(today, -1), start = d.lastLocked ? hmAdd(d.lastLocked, 1) : d.firstStock;
  d.pendingFrom = start && start <= yest ? start : null; d.pendingDays = d.pendingFrom ? hmDiff(d.pendingFrom, yest) + 1 : 0;
  d.backup = state.staff.role === "owner" ? localStorage.getItem("bk_last_backup") : null;
  d.noMrp = state.products.filter((p) => p.active && p.mrp === null).length;
  HM.d = d; HM.loaded = true; renderHome();
}

const hmIcon = (svg) => { const s = document.createElement("span"); s.className = "ico"; s.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + svg + "</svg>"; return s; };
const ICO = { sales: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>', wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="14" r="1"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>', alert: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>' };
const hmGo = (key) => { state.view = key; if (key === "closing") CL.loaded = false; if (key === "banks") BW.loaded = false; if (key === "lowstock") LS.loaded = false; if (key === "sales") SL.loaded = false; render(); };

function hmTile(cls, icon, label, big, cap, key) {
  return h("button", { class: "tile " + cls, type: "button", onclick: () => hmGo(key), "aria-label": label + ": " + big },
    h("div", { style: "display:flex;align-items:center;gap:10px" }, hmIcon(ICO[icon]), h("span", { class: "lbl" }, label)), h("div", { class: "big num" }, big), h("div", { class: "cap" }, cap));
}

function hmBody() {
  if (!HM.loaded) return h("div", { class: "sub" }, "Loading...");
  const d = HM.d, inr0 = (n) => (n < 0 ? "-" : "") + "₹" + Math.abs(Number(n)).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  const hr = new Date().getHours(), greet = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const status = d.todayLocked ? "Today is closed" : d.n && d.step2 === d.n ? "Ready to close today" : d.n ? "Counting in progress" : "Today not started";
  const hero = h("div", { class: "hero" }, h("div", null, h("h2", null, greet + ", " + state.staff.name), h("div", { class: "hs" }, "Mekliganj CS Shop · " + new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }))),
    h("span", { class: "chip" }, status));
  const tiles = h("div", { class: "tiles" },
    hmTile("", "sales", d.salesDay ? (d.todayLocked ? "Sales today" : "Sales, last closed day") : "Sales", d.salesDay ? inr0(d.salesVal) : "No sales yet", d.salesDay ? d.salesBtl + " bottles · " + hmFmt(d.salesDay) : "Appears once a day is closed", "sales"),
    hmTile(d.wallet !== null && d.wallet < 0 ? "bad" : "blue", "wallet", "BEVCO wallet", d.wallet === null ? "Not set" : inr0(d.wallet), d.wallet === null ? "Set the opening balance" : d.wallet < 0 ? "Short. Transfer from a bank" : "Available for bills", "banks"),
    hmTile("gold", "box", "Stock value (MRP)", inr0(d.value), d.bottles.toLocaleString("en-IN") + " bottles in stock", "reports"),
    hmTile(d.low + d.out ? "warn" : "", "alert", "Low stock", d.low + d.out ? (d.low + d.out) + (d.low + d.out === 1 ? " size" : " sizes") : "All good", d.low + d.out ? d.out + " out, " + d.low + " below " + d.thr + " cases" : "Nothing below " + d.thr + " cases", "lowstock"));

  const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
  const stp = (n, done, title, sub, a, b) => h("div", { class: "step" + (done ? " done" : "") }, h("span", { class: "dot" }, done ? "✓" : String(n)),
    h("div", null, h("div", { style: "font-weight:600;color:var(--ink)" }, title), h("div", { class: "sub" }, sub), b ? h("div", { class: "meter" }, h("i", { style: "width:" + pct(a, b) + "%" })) : null),
    h("span", { class: "sub num" }, b ? a + " of " + b : ""));
  const allDone = d.n > 0 && d.step2 === d.n;
  const todayCard = h("div", { class: "panel" }, h("h3", null, "Today's closing"),
    d.n === 0 ? h("div", { class: "sub" }, "No stock on the book for today yet. Enter a purchase or the opening stock, then count at the end of the day.")
      : h("div", { style: "display:flex;flex-direction:column;gap:16px" },
        stp(1, d.step1 === d.n, "Count full cases", "Brand by brand", d.step1, d.n), stp(2, allDone, "Count loose bottles", "Leftover bottles outside full cases", d.step2, d.n),
        stp(3, d.todayLocked, "Close the day", d.todayLocked ? "Locked. The owner can reopen it." : "Locks the numbers so sales and excise cannot change by accident", d.todayLocked ? 1 : 0, 0)),
    h("div", { style: "display:flex;gap:10px;flex-wrap:wrap" }, h("button", { class: "btn p", type: "button", style: "height:48px", onclick: () => { CL.date = d.today; hmGo("closing"); } }, d.todayLocked ? "View today" : allDone ? "Review and close the day" : "Open Day closing")));

  const items = [];
  if (d.pendingDays) items.push(["bad", d.pendingDays === 1 ? "Yesterday (" + hmFmt(d.pendingFrom) + ") is not closed" : d.pendingDays + " days are not closed, from " + hmFmt(d.pendingFrom), "Open it", () => { CL.date = d.pendingFrom; hmGo("closing"); }]);
  if (d.wallet !== null && d.wallet < 0) items.push(["bad", "The wallet is short by " + inr0(-d.wallet), "Banks and wallet", () => hmGo("banks")]);
  if (d.low + d.out) items.push(["", (d.low + d.out) + " sizes are out or running low", "See list", () => hmGo("lowstock")]);
  if (d.noMrp) items.push(["", d.noMrp + " sizes have no MRP, so they are not valued", "Products", () => hmGo("products")]);
  if (state.staff.role === "owner") { const age = d.backup ? (Date.now() - new Date(d.backup).getTime()) / 36e5 : Infinity;
    if (age > 24) items.push(["", d.backup ? "Last backup was " + Math.floor(age / 24 || 1) + (age < 48 ? " day" : " days") + " ago" : "No backup has been taken yet", "Back up now", () => hmGo("backup")]); }
  const attn = h("div", { class: "panel" }, h("h3", null, "Needs attention"),
    items.length ? h("div", { style: "display:flex;flex-direction:column;gap:8px" }, items.slice(0, 4).map(([c, t, b, f]) => h("button", { class: "attn " + c, type: "button", onclick: f },
      h("span", { class: "pin" }), h("span", { style: "flex:1;color:var(--ink)" }, t), h("span", { class: "sub", style: "font-weight:600" }, b + " →"))))
      : h("div", { style: "display:flex;gap:10px;align-items:center" }, h("span", { class: "bdg b-ok" }, "All clear"), h("span", { class: "sub" }, "Nothing needs your attention right now.")));

  const q = (label, key) => h("button", { type: "button", onclick: () => hmGo(key) }, label);
  const quick = h("div", { class: "quick" }, q("New purchase", "purchase"), q("Day closing", "closing"), q("Banks and wallet", "banks"), q("Reports", "reports"));
  return h("div", { style: "display:flex;flex-direction:column;gap:16px" }, hero, tiles, h("div", { class: "two" }, todayCard, attn), quick);
}

function renderHome() { app.replaceChildren(shell("Home", null, h("div", { style: "display:flex;flex-direction:column;gap:12px" }, HM.msg ? h("div", { class: "err" }, HM.msg) : null, hmBody()), "home")); }
