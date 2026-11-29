BottleKhata app: sign in, Products, Backup, New purchase
=============================================
To try it: double-click index.html (opens in Chrome or Safari). Sign in with the email and
password you created in Supabase (Authentication > Users). Keep the password private.

What works now
  - Sign in / sign out. A login without a row in the staff table is refused.
  - Products: search, filter by category, show hidden, add a brand with its sizes and MRPs
    (sizes and bottles per case come from the database), edit MRP, rename a brand, hide a size.
  - Anyone signed in can edit; every change is logged by the database.

  - Backup (owner only): saves everything to one file. Choose a folder once (in Chrome or Edge)
    and the file goes straight there. Make that folder a Google Drive for desktop folder
    signed in to the backup Gmail and it uploads by itself.

  - New purchase: add the BEVCO invoice and the transport pass PDFs. The app reads both, runs 11
    checks (TP and invoice agree on every line, totals, TCS), shows every line, picks the licence
    from the TP form, and on Confirm saves the purchase in one step: stock received, MRPs updated
    from the bill, cost worked out from the full amount paid, wallet reduced. Brands or sizes not in
    Products yet are added automatically with the MRP from the bill. The same invoice cannot be
    entered twice. Needs database file 05_purchase.sql to be run first.
    Only the PDFs downloaded from the portal work, not photos or scans.

Restoring from a backup file
  1. Make an EMPTY Supabase project. Run 01_schema.sql, 02_security.sql, 03_views.sql
     (NOT 04_seed.sql) in the SQL Editor.
  2. On a computer with Python:  python3 restore_backup.py BottleKhata_backup_XXXX.json > restore.sql
  3. Paste restore.sql into the SQL Editor and Run. It replaces everything with the backup.
  4. Staff logins: the staff table stores each person's login id, so create the same users
     again in Authentication and update staff.auth_id if the ids differ.
  Tested: a backup restored into an empty database gave identical counts, reports and ids.

Coming next: Day closing, Record sale, Banks and wallet, Reports.

Files
  index.html, style.css, app.js, purchase.js, bevco.js   the app (bevco.js reads the bills)
  restore_backup.py               turns a backup file into a restore script
  config.js                       Supabase address and publishable key (public by design)
  vendor/, fonts/                 libraries and fonts, so it also loads without extra downloads
Never put the database password or the service_role key in any of these files.
