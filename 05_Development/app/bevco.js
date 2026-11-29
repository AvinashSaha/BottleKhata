/* BEVCO invoice + West Bengal Excise transport pass reader (runs in the browser).
   Ported from the tested Python reader. Text-based PDFs only (as downloaded from the portal). */
(function (root) {
  "use strict";
  const NUM = "-?\\d[\\d,]*\\.\\d{2}";
  const AMT = "-?\\d[\\d,]*(?:\\.\\d{1,2})?";                   // an amount that may be written without decimals (e.g. TCS 15907)
  const f = (s) => (s ? parseFloat(String(s).replace(/,/g, "")) : 0);

  // ---- PDF -> pages of positioned text (pdf.js) ----
  async function readPdf(data, pdfjsLib) {
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(data), useSystemFonts: true }).promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent();
      const items = [];
      for (const i of tc.items) {
        if (!i.str || !i.str.trim()) continue;
        const [a, b, c, d, e, g] = i.transform;
        if (Math.abs(b) > 0.1 || Math.abs(c) > 0.1) continue;          // rotated: the diagonal watermark
        if (Math.hypot(c, d) <= 6) continue;                            // tiny watermark letters
        items.push({ s: i.str.trim(), x: e, y: vp.height - g });
      }
      pages.push({ height: vp.height, items });
    }
    return pages;
  }

  // group items into visual lines (same baseline), left to right
  function toLines(page) {
    const its = page.items.slice().sort((p, q) => p.y - q.y || p.x - q.x);
    const lines = [];
    for (const it of its) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(it.y - last.y) <= 2) last.items.push(it);
      else lines.push({ y: it.y, items: [it] });
    }
    for (const l of lines) { l.items.sort((p, q) => p.x - q.x); l.text = l.items.map((i) => i.s).join(" "); }
    return lines;
  }

  function kindOf(pages) {
    const t = pages.slice(0, 2).map((p) => p.items.map((i) => i.s).join(" ")).join(" ");
    if (/Transport Pass No\./.test(t)) return "tp";
    if (/Description of Goods/.test(t) && /Invoice No/.test(t)) return "invoice";
    return "unknown";
  }

  // ---- invoice ----
  function parseInvoice(pages) {
    const all = [];
    for (const p of pages) for (const l of toLines(p)) {
      all.push(l.text);
      if (l.text.includes("Total:-")) break;                            // first copy only
    }
    if (!all.some((x) => x.includes("Total:-"))) throw new Error("Invoice: total line not found");
    const t = all.join("\n");
    const inv = { lines: [] };
    let m = t.match(/Invoice No\s+(\S+)\s+Dated\s+(\d{2}\/\d{2}\/\d{4})/);
    if (!m) throw new Error("Invoice: invoice number not found");
    inv.invoice_no = m[1]; inv.invoice_date = m[2];
    m = t.match(/Limited - Warehouse\s+(.+)/); inv.depot = m ? m[1].trim().replace(/,\s*$/, "") : "";
    m = t.match(/Buyer'S Order No\s*:\s*(\S+)\s+Dated\s*:\s*(\d{2}\/\d{2}\/\d{4})/);
    inv.order_no = m ? m[1] : ""; inv.order_date = m ? m[2] : "";
    m = t.match(/Buyer\s*\n\s*(\S+)\s*:\s*([^\[\n]+)/);
    inv.buyer_licence_id = m ? m[1] : ""; inv.buyer_name = m ? m[2].trim() : "";
    m = t.match(/Purchased Against\s*-\s*(.+)/); inv.purchased_against = m ? m[1].trim() : "";

    const a = t.indexOf("Description of Goods"), b = t.indexOf("Less Rebate");
    const body = t.slice(a, b);
    const itemRe = new RegExp("^(.*?)\\s+(" + NUM + ")\\s+(" + NUM + ")\\s+(\\d+)\\s*-\\s*(\\d+)\\s+(\\d+)\\s+(" + NUM + ")\\s*$");
    let cur = null, goods = 0;
    for (const raw of body.split("\n")) {
      const line = raw.trim();
      if (!line || /^(Description|\(Rs\.\)|Generated On|Page No)/.test(line) || line.includes("MRP/ Bot")) continue;
      const im = line.match(itemRe);
      if (im) { cur = im.slice(1); inv.lines.push(cur); }
      else if (new RegExp("^" + NUM + "$").test(line)) goods = f(line);
      else if (cur && !/\d+\.\d{2}/.test(line)) cur[0] += " " + line;
    }
    inv.goods_total = goods;
    inv.lines = inv.lines.map(([desc, mrp, mval, cs, lo, bt, amt]) => {
      desc = desc.replace(/\s+/g, " ").trim();
      const dm = desc.match(/^(.*?)\s*,\s*(\d+)\s*Ml\.?\s*$/);
      return { description: desc, brand: dm ? dm[1].trim() : desc, size_ml: dm ? parseInt(dm[2], 10) : 0,
               mrp: f(mrp), mrp_value: f(mval), cases: +cs, loose: +lo, bottles: +bt, amount: f(amt) };
    });
    if (!inv.goods_total) inv.goods_total = Math.round(inv.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
    const charge = (label) => { const r = t.match(new RegExp(label + "[^\\n]*?(" + NUM + ")\\s*$", "m")); return r ? f(r[1]) : 0; };
    inv.rebate = charge("Less Rebate\\s*:");
    inv.special_purpose_fee = charge("Special Purpose Fee\\s*:");
    inv.round_off_govt = charge("Round Off value \\(to be remitted to Govt\\.\\)");
    m = t.match(new RegExp("T\\.C\\.S\\.\\s+(\\d+(?:\\.\\d+)?)\\s+%\\s+(" + AMT + ")"));
    inv.tcs_percent = m ? parseFloat(m[1]) : 0; inv.tcs = m ? f(m[2]) : 0;
    const after = t.slice(Math.max(0, t.indexOf("T.C.S.")));
    m = after.match(new RegExp("^\\s*(" + NUM + ")\\s*$", "m"));
    inv.total_before_rounding = m ? f(m[1]) : 0;
    inv.rounded_off = charge("Rounded Off");
    m = t.match(/Total:-\s+(\d+)\s+([\d,]+(?:\.\d+)?)/);
    inv.total_bottles = m ? parseInt(m[1], 10) : 0; inv.total_payable = m ? f(m[2]) : 0;
    return inv;
  }

  // ---- transport pass ----
  const COLS = [["kind", 0, 75], ["category", 75, 128], ["brand", 128, 230], ["measure", 230, 275], ["strength", 275, 318],
                ["batch", 318, 365], ["cases", 365, 410], ["bottles", 410, 455], ["bl", 455, 495], ["lpl", 495, 540], ["duty", 540, 700]];
  const KINDS = ["IML", "IMFL", "OSBI", "OS"];
  const colOf = (x) => { for (const [n, a, b] of COLS) if (x >= a && x < b) return n; return null; };

  function parseTP(pages) {
    const tp = { lines: [], total_cases: 0, total_bottles: 0, total_bl: 0, total_lpl: 0, total_duty: 0 };
    const full = pages.slice(0, 3).map((p) => toLines(p).map((l) => l.text).join("\n")).join("\n");
    const rows = []; let done = false, headerItems = null;
    for (const page of pages) {
      if (done) break;
      const lines = toLines(page);
      const kind = lines.find((l) => l.items.some((i) => i.s === "Kind" || i.s.startsWith("Kind of")));
      if (!headerItems) headerItems = page.items.filter((i) => !kind || i.y < kind.y);
      if (!kind) continue;
      const y0 = kind.y + 58;                                          // skip the column-number row "(1) (2)"
      for (const l of lines) {
        if (l.y <= y0) continue;
        const ws = l.items;
        if (ws[0].s.startsWith("Generated") || ws.some((w) => w.s.startsWith("Page"))) break;
        if (ws[0].s === "Total" || ws.some((w) => w.s === "Total" && w.x > 300)) {
          const j = ws.filter((w) => w.x > 365).map((w) => w.s).join(" ");
          const m = j.match(new RegExp("^(\\d+)\\s*-\\s*(\\d+)\\s+(\\d+)\\s+(" + AMT + ")\\s+(" + AMT + "|N\\.A\\.)\\s+(" + AMT + ")"));
          if (m) { tp.total_cases = +m[1]; tp.total_bottles = +m[3]; tp.total_bl = f(m[4]); tp.total_lpl = m[5] === "N.A." ? 0 : f(m[5]); tp.total_duty = f(m[6]); }
          done = true; break;
        }
        if (ws[0].s.startsWith("A.")) { done = true; break; }
        const cells = {};
        for (const w of ws) { const c = colOf(w.x); if (c) (cells[c] ||= []).push(w.s); }
        if (cells.kind && KINDS.includes(cells.kind[0])) {
          const r = {}; for (const k in cells) r[k] = cells[k].join(" "); rows.push(r);
        } else if (rows.length) {
          const r = rows[rows.length - 1];
          for (const k in cells) r[k] = ((r[k] || "") + " " + cells[k].join(" ")).trim();
        }
      }
    }
    for (const r of rows) {
      const meas = (r.measure || "").match(/(\d+)\s*Ml/i), qty = (r.cases || "").match(/^(\d+)\s*-\s*(\d+)/);
      const batch = (r.batch || "").replace(/\s+/g, ""), amp = batch.indexOf("&");
      const bno = amp < 0 ? batch : batch.slice(0, amp);
      let bmonth = amp < 0 ? "" : batch.slice(amp + 1);
      bmonth = bmonth.replace(/([A-Za-z]+),?(\d{4})/, "$1 $2").replace(/,/g, " ").trim();
      const lpl = (r.lpl || "").trim();
      tp.lines.push({ kind: r.kind, category: (r.category || "").trim(), brand: (r.brand || "").replace(/\s+/g, " ").trim(),
        size_ml: meas ? +meas[1] : 0, strength: (r.strength || "").replace(/\s+/g, " ").trim(), batch_no: bno, batch_month: bmonth,
        cases: qty ? +qty[1] : 0, loose: qty ? +qty[2] : 0, bottles: parseInt(r.bottles || "0", 10) || 0, bulk_litres: f(r.bl),
        lpl: lpl === "" || lpl === "N.A." ? null : f(lpl), duty: f(r.duty) });
    }
    let m = full.match(/Transport Pass No\.\s*:\s*(\S+)/); tp.tp_no = m ? m[1] : "";
    m = full.match(/Form No (\d+)/); tp.form = m ? "Form " + m[1] : "";
    m = full.match(/Date\s*:\s*(\d{2}\/\d{2}\/\d{4})/); tp.date = m ? m[1] : "";
    m = full.match(/current for 24 hours from the date of issue,i\.e (.+)/); tp.valid_period = m ? m[1].trim() : "";
    m = full.match(/transported\s+(.+?\(\d+ KM \))/); tp.route = m ? m[1] : "";
    const a1 = {};
    for (const w of (headerItems || []).slice().sort((p, q) => p.y - q.y || p.x - q.x)) {
      if (w.y < 410 || w.y > 530) continue;
      const x = w.x;
      const key = x < 75 ? "req" : x < 140 ? "serial" : x < 185 ? "date" : x < 278 ? "consignee" : x < 338 ? "consignor" :
                  x < 400 ? "make" : x < 470 ? "model" : x < 530 ? "vehicle" : "invoice";
      (a1[key] ||= []).push(w.s);
    }
    tp.requisition_no = (a1.req || []).join("").split("&")[0];
    tp.invoice_no = (a1.invoice || []).join("").split("&")[0];
    tp.consignor = (a1.consignor || []).join(" ");
    tp.vehicle_no = (a1.vehicle || []).join(" ");
    m = (a1.consignee || []).join(" ").match(/\(\s*(.+?)\s*\)/); tp.licence = m ? m[1] : "";
    return tp;
  }

  // ---- matching and checks ----
  const norm = (s) => s.toLowerCase().replace(/\[(pet bottle|can|glass bottle)\]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const r2 = (n) => Math.round(n * 100) / 100;

  function match(inv, tp) {
    const left = tp.lines.slice(), pairs = [], checks = [];
    for (const il of inv.lines) {
      const same = (t) => t.size_ml === il.size_ml && norm(t.brand) === norm(il.brand);
      const near = (t) => t.size_ml === il.size_ml && (norm(t.brand).includes(norm(il.brand)) || norm(il.brand).includes(norm(t.brand)));
      let hit = left.filter(same); if (!hit.length) hit = left.filter(near);
      hit.forEach((t) => left.splice(left.indexOf(t), 1));
      let merged = null;                                                 // the same brand and size can appear on several batches of the TP
      if (hit.length === 1) merged = hit[0];
      else if (hit.length > 1) {
        const sum = (k) => hit.reduce((a, t) => a + (t[k] || 0), 0);
        merged = { ...hit[0], batch_no: hit.map((t) => t.batch_no).join(", "), cases: sum("cases"), loose: sum("loose"), bottles: sum("bottles"),
          bulk_litres: r2(sum("bulk_litres")), lpl: hit.every((t) => t.lpl === null) ? null : r2(sum("lpl")), duty: r2(sum("duty")), batches: hit.length };
      }
      pairs.push({ inv: il, tp: merged });
    }
    const add = (name, ok, detail) => checks.push({ check: name, ok, detail });
    add("TP requisition no. = invoice buyer's order no.", tp.requisition_no === inv.order_no, "TP " + tp.requisition_no + " / invoice " + inv.order_no);
    add("Invoice no. on TP = invoice", tp.invoice_no === inv.invoice_no, "TP " + tp.invoice_no + " / invoice " + inv.invoice_no);
    add("Every invoice line found on the TP", pairs.every((p) => p.tp), pairs.filter((p) => p.tp).length + " of " + pairs.length + " matched");
    add("No extra lines on the TP", left.length === 0, left.map((t) => t.brand).join(", ") || "none");
    const bad = pairs.filter((p) => p.tp && (p.inv.cases !== p.tp.cases || p.inv.loose !== p.tp.loose || p.inv.bottles !== p.tp.bottles)).map((p) => p.inv.brand + " " + p.inv.size_ml + " ml");
    add("Cases and bottles agree line by line", bad.length === 0, bad.join(", ") || "all lines agree");
    add("Total bottles: invoice = TP", inv.total_bottles === tp.total_bottles, inv.total_bottles + " / " + tp.total_bottles);
    const ic = inv.lines.reduce((s, l) => s + l.cases, 0);
    add("Total cases: invoice lines = TP", ic === tp.total_cases, ic + " / " + tp.total_cases);
    const calc = r2(inv.lines.reduce((s, l) => s + l.amount, 0));
    add("Line amounts add up to the goods total", Math.abs(calc - inv.goods_total) < 0.05, calc.toFixed(2) + " / " + inv.goods_total.toFixed(2));
    const base = inv.goods_total - inv.rebate + inv.special_purpose_fee + inv.round_off_govt;
    add("TCS = " + inv.tcs_percent + "% of goods + fees", Math.abs(r2(base * inv.tcs_percent / 100) - inv.tcs) < 0.05, (base * inv.tcs_percent / 100).toFixed(2) + " / " + inv.tcs.toFixed(2));
    add("Bill total adds up", Math.abs(base + inv.tcs - inv.total_before_rounding) < 0.05 && Math.abs(Math.round(inv.total_before_rounding) - inv.total_payable) < 0.6,
        (base + inv.tcs).toFixed(2) + " rounds to " + inv.total_payable.toFixed(0));
    const badCase = inv.lines.filter((l) => l.cases && l.bottles % l.cases && !l.loose).map((l) => l.brand + " " + l.size_ml + " ml");
    add("Bottles divide evenly into cases", badCase.length === 0, badCase.join(", ") || "all lines");
    return { pairs, checks };
  }

  function appCategory(t) {
    if (!t) return "";
    const k = t.kind.toUpperCase();
    if (k === "IML") return "IML";
    if (k === "OSBI") return "OSBI Whisky";
    if (k === "OS") return "OS Whisky";
    const name = t.category.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    return name === "Whisky" ? "IMFL Whisky" : name;
  }
  function imlStrength(t) {
    const m = ((t && t.strength) || "").match(/([\d.]+)\s*%v\/v/);
    if (!m) return "";
    return Math.round((1 - parseFloat(m[1]) / 57.1) * 100 / 10) * 10 + " UP";
  }

  root.BEVCO = { readPdf, kindOf, parseInvoice, parseTP, match, appCategory, imlStrength, norm };
  if (typeof module !== "undefined") module.exports = root.BEVCO;
})(typeof window !== "undefined" ? window : globalThis);
