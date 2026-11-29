"""
BottleKhata prototype: read a BEVCO (West Bengal State Beverages Corporation) invoice
and its West Bengal Excise transport pass (TP), match their lines and cross-check them.

Usage:
    python bevco_reader.py INVOICE.pdf TP.pdf [more pairs...] --out result.xlsx

Tested on real BEVCO invoices and TPs (Form 5 for IML, Form 3 for foreign liquor),
October 2026. Text-based PDFs only (as downloaded from the portal); scans need OCR first.
"""
import re
import sys
from dataclasses import dataclass, field, asdict

import pdfplumber

NUM = r"-?\d[\d,]*\.\d{2}"


# ----------------------------------------------------------------------------- invoice
@dataclass
class InvoiceLine:
    description: str
    brand: str
    size_ml: int
    mrp: float
    mrp_value: float
    cases: int
    loose: int
    bottles: int
    amount: float


@dataclass
class Invoice:
    invoice_no: str = ""
    invoice_date: str = ""
    depot: str = ""
    order_no: str = ""          # = the TP requisition number
    order_date: str = ""
    buyer_licence_id: str = ""
    buyer_name: str = ""
    purchased_against: str = ""
    lines: list = field(default_factory=list)
    goods_total: float = 0.0
    rebate: float = 0.0
    special_purpose_fee: float = 0.0
    round_off_govt: float = 0.0
    tcs_percent: float = 0.0
    tcs: float = 0.0
    total_before_rounding: float = 0.0
    rounded_off: float = 0.0
    total_bottles: int = 0
    total_payable: float = 0.0


def _first_copy_text(path):
    """Text of the first copy only (each invoice repeats as Office, Buyer, Depot copies)."""
    with pdfplumber.open(path) as pdf:
        text = "\n".join((p.extract_text(layout=True) or "") for p in pdf.pages)
    end = text.find("Total:-")
    end = text.find("\n", end)
    return text[:end]


def _f(s):
    return float(s.replace(",", "")) if s else 0.0


def parse_invoice(path):
    t = _first_copy_text(path)
    inv = Invoice()
    m = re.search(r"Invoice No\s+(\S+)\s+Dated\s+(\d{2}/\d{2}/\d{4})", t)
    inv.invoice_no, inv.invoice_date = m.group(1), m.group(2)
    m = re.search(r"Limited - Warehouse\s+(.+?)(?:\s{2,}|\n)", t)
    inv.depot = m.group(1).strip().rstrip(",").strip() if m else ""
    m = re.search(r"Buyer'S Order No\s*:\s*(\S+)\s+Dated\s*:\s*(\d{2}/\d{2}/\d{4})", t)
    inv.order_no, inv.order_date = m.group(1), m.group(2)
    m = re.search(r"Buyer\s*\n\s*(\S+)\s*:\s*([^\[\n]+)", t)
    inv.buyer_licence_id, inv.buyer_name = m.group(1), m.group(2).strip()
    m = re.search(r"Purchased Against\s*-\s*(.+?)\n(.*?)\n", t)
    inv.purchased_against = (m.group(1).strip() + " " + m.group(2).strip()).strip()

    # line items: a line ending in MRP, MRP value, cases-bottles, bottles, amount;
    # following text-only lines continue the description (wrapped name or "Ml.")
    body = t[t.find("Description of Goods"):t.find("Less Rebate")]
    item_re = re.compile(rf"^(.*?)\s+({NUM})\s+({NUM})\s+(\d+)\s*-\s*(\d+)\s+(\d+)\s+({NUM})\s*$")
    cur = None
    for raw in body.splitlines():
        line = raw.strip()
        if not line or line.startswith(("Description", "(Rs.)", "Generated On", "Page No")) or "MRP/ Bot" in line:
            continue
        m = item_re.match(line)
        if m:
            cur = [m.group(1)] + list(m.groups()[1:])
            inv.lines.append(cur)
        elif re.fullmatch(NUM, line):
            inv.goods_total = _f(line)
        elif cur is not None and not re.search(r"\d+\.\d{2}", line):
            cur[0] += " " + line
    out = []
    for desc, mrp, mval, cs, lo, bt, amt in inv.lines:
        desc = re.sub(r"\s+", " ", desc).strip()
        m = re.search(r"^(.*?)\s*,\s*(\d+)\s*Ml\.?\s*$", desc)
        brand, size = (m.group(1).strip(), int(m.group(2))) if m else (desc, 0)
        out.append(InvoiceLine(desc, brand, size, _f(mrp), _f(mval), int(cs), int(lo), int(bt), _f(amt)))
    inv.lines = out

    def charge(label):
        m = re.search(label + r"[^\n]*?(" + NUM + r")\s*$", t, re.M)
        return _f(m.group(1)) if m else 0.0
    inv.rebate = charge(r"Less Rebate\s*:")
    inv.special_purpose_fee = charge(r"Special Purpose Fee\s*:")
    inv.round_off_govt = charge(r"Round Off value \(to be remitted to Govt\.\)")
    m = re.search(rf"T\.C\.S\.\s+(\d+(?:\.\d+)?)\s+%\s+({NUM})", t)
    if m:
        inv.tcs_percent, inv.tcs = float(m.group(1)), _f(m.group(2))
    after_tcs = t[t.find("T.C.S."):]
    m = re.search(rf"\n\s+({NUM})\s*\n", after_tcs)
    inv.total_before_rounding = _f(m.group(1)) if m else 0.0
    inv.rounded_off = charge(r"Rounded Off")
    m = re.search(r"Total:-\s+(\d+)\s+([\d,]+(?:\.\d+)?)", t)
    inv.total_bottles, inv.total_payable = int(m.group(1)), _f(m.group(2)) if "." in m.group(2) else float(m.group(2).replace(",", ""))
    if not inv.goods_total:
        inv.goods_total = round(sum(l.amount for l in inv.lines), 2)
    return inv


# ----------------------------------------------------------------------------- transport pass
# column x-ranges (PDF points) of table A.2, identical on Form 3 (FL) and Form 5 (IML)
COLS = [("kind", 0, 75), ("category", 75, 128), ("brand", 128, 230), ("measure", 230, 275),
        ("strength", 275, 318), ("batch", 318, 365), ("cases", 365, 410), ("bottles", 410, 455),
        ("bl", 455, 495), ("lpl", 495, 540), ("duty", 540, 700)]
KINDS = {"IML", "IMFL", "OSBI", "OS"}


@dataclass
class TPLine:
    kind: str
    category: str
    brand: str
    size_ml: int
    strength: str
    batch_no: str
    batch_month: str
    cases: int
    loose: int
    bottles: int
    bulk_litres: float
    lpl: float | None
    duty: float


@dataclass
class TransportPass:
    tp_no: str = ""
    form: str = ""
    date: str = ""
    requisition_no: str = ""
    invoice_no: str = ""
    consignor: str = ""
    vehicle_no: str = ""
    licence: str = ""
    valid_period: str = ""
    route: str = ""
    lines: list = field(default_factory=list)
    total_cases: int = 0
    total_bottles: int = 0
    total_bl: float = 0.0
    total_lpl: float = 0.0
    total_duty: float = 0.0


def _col(x):
    for name, a, b in COLS:
        if a <= x < b:
            return name
    return None


def parse_tp(path):
    tp = TransportPass()
    rows, header_words = [], []
    with pdfplumber.open(path) as pdf:
        full = "\n".join((p.extract_text() or "") for p in pdf.pages[:3])
        done = False
        for page in pdf.pages:
            if done:
                break
            # drop the small diagonal "excise.wb.gov.in" watermark letters
            pg = page.filter(lambda o: o.get("object_type") != "char" or o.get("size", 9) > 6)
            words = pg.extract_words(x_tolerance=1.5)
            kind_hdr = [w for w in words if w["text"] == "Kind"]
            if not header_words:
                header_words = [w for w in words if not kind_hdr or w["top"] < kind_hdr[0]["top"]]
            if not kind_hdr:
                continue
            y0 = kind_hdr[0]["top"] + 55
            lines = {}
            for w in words:
                if w["top"] > y0:
                    lines.setdefault(round(w["top"]), []).append(w)
            for y in sorted(lines):
                ws = sorted(lines[y], key=lambda w: w["x0"])
                if ws[0]["text"].startswith("Generated") or any(w["text"].startswith("Page") for w in ws):
                    break  # page footer: the table continues on the next page
                if ws[0]["text"] == "Total" or any(w["text"] == "Total" and w["x0"] > 300 for w in ws):
                    nums = [w["text"] for w in ws if w["x0"] > 365]
                    j = " ".join(nums)
                    m = re.match(r"(\d+)\s*-\s*(\d+)\s+(\d+)\s+(" + NUM + r")\s+(" + NUM + r"|N\.A\.)\s+(" + NUM + ")", j)
                    if m:
                        tp.total_cases, tp.total_bottles = int(m.group(1)), int(m.group(3))
                        tp.total_bl = _f(m.group(4))
                        tp.total_lpl = 0.0 if m.group(5) == "N.A." else _f(m.group(5))
                        tp.total_duty = _f(m.group(6))
                    done = True
                    break
                if ws[0]["text"].startswith("A."):
                    done = True
                    break
                cells = {}
                for w in ws:
                    c = _col(w["x0"])
                    if c:
                        cells.setdefault(c, []).append(w["text"])
                if cells.get("kind", [""])[0] in KINDS:
                    rows.append({k: " ".join(v) for k, v in cells.items()})
                elif rows:
                    for k, v in cells.items():
                        rows[-1][k] = (rows[-1].get(k, "") + " " + " ".join(v)).strip()

    for r in rows:
        meas = re.search(r"(\d+)\s*Ml", r.get("measure", ""))
        qty = re.match(r"(\d+)\s*-\s*(\d+)", r.get("cases", ""))
        batch = r.get("batch", "").replace(" ", "")
        bno, _, bmonth = batch.partition("&")
        bmonth = re.sub(r"([A-Za-z]+),?(\d{4})", r"\1 \2", bmonth.replace(",", ","))
        lpl = r.get("lpl", "").strip()
        tp.lines.append(TPLine(
            kind=r["kind"], category=r.get("category", "").strip(),
            brand=re.sub(r"\s+", " ", r.get("brand", "")).strip(),
            size_ml=int(meas.group(1)) if meas else 0,
            strength=re.sub(r"\s+", " ", r.get("strength", "")).strip(),
            batch_no=bno, batch_month=bmonth.replace(",", " ").strip(),
            cases=int(qty.group(1)) if qty else 0, loose=int(qty.group(2)) if qty else 0,
            bottles=int(r.get("bottles", "0") or 0), bulk_litres=_f(r.get("bl", "")),
            lpl=None if lpl in ("", "N.A.") else _f(lpl), duty=_f(r.get("duty", ""))))

    m = re.search(r"Transport Pass No\.\s*:\s*(\S+)", full)
    tp.tp_no = m.group(1) if m else ""
    m = re.search(r"Form No (\d+)", full)
    tp.form = ("Form " + m.group(1)) if m else ""
    m = re.search(r"Date\s*:\s*(\d{2}/\d{2}/\d{4})", full)
    tp.date = m.group(1) if m else ""
    m = re.search(r"current for 24 hours from the date of issue,i\.e (.+)", full)
    tp.valid_period = m.group(1).strip() if m else ""
    m = re.search(r"transported\s+(.+?\(\d+ KM \))", full)
    tp.route = m.group(1) if m else ""

    # A.1 basic particulars, read by column
    a1 = {}
    for w in header_words:
        if w["top"] < 400 or w["top"] > 520:
            continue
        x = w["x0"]
        key = ("req" if x < 75 else "serial" if x < 140 else "date" if x < 185 else "consignee" if x < 278
               else "consignor" if x < 338 else "make" if x < 400 else "model" if x < 470
               else "vehicle" if x < 530 else "invoice")
        a1.setdefault(key, []).append(w["text"])
    tp.requisition_no = "".join(a1.get("req", [])).split("&")[0]
    inv = "".join(a1.get("invoice", []))
    tp.invoice_no = inv.split("&")[0]
    tp.consignor = " ".join(a1.get("consignor", []))
    tp.vehicle_no = " ".join(a1.get("vehicle", []))
    cons = " ".join(a1.get("consignee", []))
    m = re.search(r"\(\s*(.+?)\s*\)", cons)
    tp.licence = m.group(1) if m else ""
    return tp


# ----------------------------------------------------------------------------- matching
def norm(s):
    s = s.lower()
    s = re.sub(r"\[(pet bottle|can|glass bottle)\]", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def match(inv, tp):
    """Pair invoice lines with TP lines on brand + size; report every check."""
    checks = []
    tp_left = list(tp.lines)
    pairs = []
    for il in inv.lines:
        hit = next((t for t in tp_left if norm(t.brand) == norm(il.brand) and t.size_ml == il.size_ml), None)
        if hit is None:  # looser: one name contains the other
            hit = next((t for t in tp_left if t.size_ml == il.size_ml and
                        (norm(t.brand) in norm(il.brand) or norm(il.brand) in norm(t.brand))), None)
        if hit:
            tp_left.remove(hit)
        pairs.append((il, hit))

    def add(name, ok, detail):
        checks.append({"check": name, "result": "OK" if ok else "MISMATCH", "detail": detail})

    add("TP requisition no. = invoice buyer's order no.", tp.requisition_no == inv.order_no,
        f"TP {tp.requisition_no} / invoice {inv.order_no}")
    add("Invoice no. on TP = invoice", tp.invoice_no == inv.invoice_no, f"TP {tp.invoice_no} / invoice {inv.invoice_no}")
    add("Every invoice line found on the TP", all(t for _, t in pairs),
        f"{sum(1 for _, t in pairs if t)} of {len(pairs)} matched")
    add("No extra lines on the TP", not tp_left, ", ".join(t.brand for t in tp_left) or "none")
    qty_bad = [f"{i.brand} {i.size_ml} ml" for i, t in pairs if t and (i.cases, i.loose, i.bottles) != (t.cases, t.loose, t.bottles)]
    add("Cases and bottles agree line by line", not qty_bad, ", ".join(qty_bad) or "all lines agree")
    add("Total bottles: invoice = TP", inv.total_bottles == tp.total_bottles, f"{inv.total_bottles} / {tp.total_bottles}")
    add("Total cases: invoice lines = TP", sum(i.cases for i in inv.lines) == tp.total_cases,
        f"{sum(i.cases for i in inv.lines)} / {tp.total_cases}")
    calc_goods = round(sum(i.amount for i in inv.lines), 2)
    add("Line amounts add up to the goods total", abs(calc_goods - inv.goods_total) < 0.05, f"{calc_goods:.2f} / {inv.goods_total:.2f}")
    base = inv.goods_total - inv.rebate + inv.special_purpose_fee + inv.round_off_govt
    add(f"TCS = {inv.tcs_percent:g}% of goods + fees", abs(round(base * inv.tcs_percent / 100, 2) - inv.tcs) < 0.05,
        f"{base * inv.tcs_percent / 100:.2f} / {inv.tcs:.2f}")
    add("Bill total adds up", abs(base + inv.tcs - inv.total_before_rounding) < 0.05 and
        abs(round(inv.total_before_rounding) - inv.total_payable) < 0.6,
        f"{base + inv.tcs:.2f} rounds to {inv.total_payable:.0f}")
    bad_case = [f"{i.brand} {i.size_ml} ml" for i in inv.lines if i.cases and i.bottles % (i.cases or 1) and not i.loose]
    add("Bottles divide evenly into cases", not bad_case, ", ".join(bad_case) or "all lines")
    return pairs, checks


# ----------------------------------------------------------------------------- category mapping
def app_category(tpl):
    """Map TP 'kind' + 'category' to the 9 BottleKhata categories."""
    if tpl is None:
        return ""
    k = tpl.kind.upper()
    if k == "IML":
        return "IML"
    if k == "OSBI":
        return "OSBI Whisky"
    if k == "OS":
        return "OS Whisky"
    return tpl.category.title()  # IMFL: Whisky, Rum, Vodka, Gin, Wine, Beer


def iml_strength(tpl):
    """IML strength in UP from % v/v (proof spirit = 57.1% v/v)."""
    m = re.search(r"([\d.]+)\s*%v/v", tpl.strength or "")
    if not m:
        return ""
    up = round((1 - float(m.group(1)) / 57.1) * 100 / 10) * 10
    return f"{up} UP"


if __name__ == "__main__":
    import json
    args = sys.argv[1:]
    out = None
    if "--out" in args:
        out = args[args.index("--out") + 1]
        args = args[:args.index("--out")]
    results = []
    for inv_path, tp_path in zip(args[0::2], args[1::2]):
        inv, tp = parse_invoice(inv_path), parse_tp(tp_path)
        pairs, checks = match(inv, tp)
        results.append((inv, tp, pairs, checks))
        print(f"\n{inv.invoice_no}  /  {tp.tp_no}")
        for c in checks:
            print(f"  [{c['result']:8}] {c['check']}: {c['detail']}")
    if out:
        from make_report import write_report
        write_report(results, out)
        print("\nreport:", out)
