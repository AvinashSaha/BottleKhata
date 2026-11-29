"""Write the reader's results to an Excel workbook: what the app would fill in for each purchase."""
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

from bevco_reader import app_category, iml_strength

F = "Arial"
GREEN = "0F4D3A"
thin = Side(style="thin", color="DCCFAE")
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)


def _hdr(ws, row, headers):
    for j, h in enumerate(headers, 1):
        c = ws.cell(row=row, column=j, value=h)
        c.font = Font(name=F, bold=True, color="FFFFFF", size=10)
        c.fill = PatternFill("solid", fgColor=GREEN)
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = BOX
    ws.row_dimensions[row].height = 32


def _cell(ws, r, c, v, fmt=None, bold=False, color="000000"):
    x = ws.cell(row=r, column=c, value=v)
    x.font = Font(name=F, size=10, bold=bold, color=color)
    x.border = BOX
    if fmt:
        x.number_format = fmt
    return x


def write_report(results, out):
    wb = Workbook()

    # ---- Summary: one block per purchase
    s = wb.active
    s.title = "Purchases"
    s["A1"] = "BottleKhata purchase import test: real BEVCO invoices and transport passes"
    s["A1"].font = Font(name=F, bold=True, size=14, color=GREEN)
    s["A2"] = "What the app would fill in automatically from the two PDFs, and the checks it runs before staff confirm."
    s["A2"].font = Font(name=F, italic=True, size=10, color="55615B")
    r = 4
    for inv, tp, pairs, checks in results:
        _hdr(s, r, ["Field", "Value", "", "Check", "Result", "Detail"])
        info = [
            ("Licence", inv.purchased_against), ("Depot", inv.depot.strip()),
            ("Invoice no.", inv.invoice_no), ("Invoice date", inv.invoice_date),
            ("TP no.", tp.tp_no), ("TP form", tp.form), ("TP date", tp.date),
            ("TP valid", tp.valid_period), ("Vehicle", tp.vehicle_no), ("Route", tp.route),
            ("Lines", len(inv.lines)), ("Cases", tp.total_cases), ("Bottles", inv.total_bottles),
            ("Bulk litres (BL)", tp.total_bl), ("LPL", tp.total_lpl or "N.A."),
            ("Goods amount (Rs)", inv.goods_total),
            ("Special Purpose Fee (Rs)", inv.special_purpose_fee),
            ("Round off value to Govt (Rs)", inv.round_off_govt),
            (f"TCS {inv.tcs_percent:g}% (Rs)", inv.tcs), ("Rounded off (Rs)", inv.rounded_off),
            ("Total payable (Rs)", inv.total_payable),
        ]
        for i in range(max(len(info), len(checks))):
            rr = r + 1 + i
            if i < len(info):
                _cell(s, rr, 1, info[i][0], bold=True)
                v = info[i][1]
                _cell(s, rr, 2, v, "#,##0.00" if isinstance(v, float) else None)
            if i < len(checks):
                c = checks[i]
                _cell(s, rr, 4, c["check"])
                ok = c["result"] == "OK"
                x = _cell(s, rr, 5, c["result"], bold=True, color="0F4D3A" if ok else "A23B1F")
                x.fill = PatternFill("solid", fgColor="E3F0EA" if ok else "FDF1E7")
                _cell(s, rr, 6, c["detail"])
        r += max(len(info), len(checks)) + 3
    for col, w in zip("ABCDEF", (28, 44, 2, 42, 12, 60)):
        s.column_dimensions[col].width = w

    # ---- Lines: invoice + TP merged per item
    ws = wb.create_sheet("Lines")
    heads = ["Invoice no.", "Category (app)", "IML strength", "Brand", "Size (ml)", "Batch no.", "Batch month",
             "Cases", "Loose", "Bottles", "Bottles / case", "MRP / bottle (Rs)", "MRP value (Rs)",
             "Purchase amount (Rs)", "Rate / bottle (Rs)", "Line share of bill paid (Rs)", "Cost / bottle (Rs)",
             "Margin / bottle at MRP (Rs)", "Strength on TP"]
    _hdr(ws, 1, heads)
    r = 2
    for inv, tp, pairs, checks in results:
        paid = inv.total_payable
        for il, t in pairs:
            share = paid * il.amount / inv.goods_total if inv.goods_total else 0
            vals = [inv.invoice_no, app_category(t), iml_strength(t) if t and t.kind == "IML" else "",
                    il.brand, il.size_ml, t.batch_no if t else "", t.batch_month if t else "",
                    il.cases, il.loose, il.bottles, None, il.mrp, il.mrp_value, il.amount, None,
                    round(share, 2), None, None,
                    t.strength if t else ""]
            for j, v in enumerate(vals, 1):
                fmt = "#,##0.00" if j in (12, 13, 14, 15, 16, 17, 18) else None
                _cell(ws, r, j, v, fmt)
            # formulas so the sheet recalculates
            ws.cell(row=r, column=11).value = f"=IF(H{r}>0,J{r}/H{r},\"\")"
            ws.cell(row=r, column=15).value = f"=N{r}/J{r}"
            ws.cell(row=r, column=17).value = f"=P{r}/J{r}"
            ws.cell(row=r, column=18).value = f"=L{r}-Q{r}"
            for j in (11, 15, 17, 18):
                ws.cell(row=r, column=j).font = Font(name=F, size=10)
                ws.cell(row=r, column=j).border = BOX
                ws.cell(row=r, column=j).number_format = "0" if j == 11 else "#,##0.00"
            r += 1
    widths = [30, 14, 11, 52, 9, 13, 15, 7, 7, 9, 9, 11, 13, 14, 11, 13, 11, 12, 15]
    for j, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(j)].width = w
    ws.freeze_panes = "E2"
    n = r + 1
    ws.cell(row=n, column=1, value="Notes").font = Font(name=F, bold=True)
    notes = [
        "Cost uses the full amount paid on the bill (goods + Special Purpose Fee + round off to Govt + TCS), shared across lines by each line's purchase amount, as confirmed by the owner.",
        "Government duty on the transport pass is already inside the price and is not used for costing.",
        "Category comes from the TP: kind IML = IML; IMFL uses the TP category (Whisky, Rum, Vodka, Beer...); OSBI and OS map to OSBI Whisky and OS Whisky.",
        "IML strength is worked out from % v/v on the TP (28.5% v/v = 50 UP).",
    ]
    for i, t in enumerate(notes, 1):
        ws.cell(row=n + i, column=1, value=t).font = Font(name=F, size=9, italic=True, color="55615B")
    wb.save(out)
