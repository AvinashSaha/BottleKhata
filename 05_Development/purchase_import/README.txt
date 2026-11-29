BOTTLEKHATA PURCHASE IMPORT (PROTOTYPE)

What it does
Reads a BEVCO invoice PDF and its West Bengal Excise transport pass (TP) PDF,
matches every line, runs 11 checks, and lists what the app would fill in.

Tested on the shop's real deliveries of 20 Oct 2026:
  IML bill   invoice XXXX-XXXX/W/XXXX/XXX/XX/XXXXXX  + TP tCSDR/XXXX-XXXX/XXXXXXXX/P (Form 5)
             2 lines, 10 cases, 300 bottles, payable Rs 31,553        all 11 checks OK
  FL bill    invoice XXXX-XXXX/W/XXXX/XXX/XX/XXXXXX  + TP tFLDR/XXXX-XXXX/XXXXXXXX/P (Form 3)
             21 lines, 153 cases, 3,468 bottles, payable Rs 10,04,335  all 11 checks OK

Files
  bevco_reader.py            the reader (Python, uses pdfplumber)
  make_report.py             writes the results to Excel
  Purchase_Import_Test.xlsx  results: bill details, checks, and every line with
                             category, batch, MRP, purchase rate, landed cost, margin

Run
  pip install pdfplumber openpyxl
  python bevco_reader.py INVOICE.pdf TP.pdf [INVOICE2.pdf TP2.pdf ...] --out result.xlsx

The 11 checks
  1  TP requisition no. = invoice buyer's order no.
  2  Invoice no. printed on the TP = the invoice
  3  Every invoice line found on the TP
  4  No extra lines on the TP
  5  Cases and bottles agree line by line
  6  Total bottles agree
  7  Total cases agree
  8  Line amounts add up to the goods total
  9  TCS = 2% of (goods + Special Purpose Fee + round off to Govt - rebate)
  10 Bill total and rounding add up
  11 Bottles divide evenly into cases

Limits
  Works on PDFs downloaded from the portal (real text). Scans or photos need
  text recognition (OCR) first. Fee split across lines for landed cost is an
  assumption to confirm with the owner.
