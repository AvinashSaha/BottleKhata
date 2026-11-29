BottleKhata database (Supabase, Mumbai region)
===============================================

What is here
  01_schema.sql    Tables: catalogue, purchases, daily stock, banks, wallet, audit log
  02_security.sql  Access rules: signed-in staff can read and edit; the public sees nothing;
                   only the owner can delete; the audit log cannot be edited by anyone
  03_views.sql     Report views, closing formulas, and the functions the app calls
  05_purchase.sql  Purchase entry support (run after 04): save a whole purchase in one step, wallet balance
  04_seed.sql      Licences, sizes and bottles per case, 9 categories, excise heads,
                   3 banks, and 14 sample brands with 23 MRPs. Nothing else: all stock, purchases,
                   bank entries and the wallet balance start at zero

How to set it up (about 10 minutes, you do this part yourself)
  1. Sign up at supabase.com with the shop's Gmail. Never share the password with anyone.
  2. New project -> name BottleKhata -> Region: South Asia (Mumbai) -> set a database password
     and keep it in a password manager.
  3. Left menu: SQL Editor -> New query. Paste each file in order (01, 02, 03, 04) and press Run.
     Each one should end with "Success".
  4. Authentication -> Users -> Add user, one for each person who will use the app.
  5. Table Editor -> staff: add one row per person (name, role 'owner' for you, 'staff' for others,
     and auth_id = that user's id from step 4).

How it works (short)
  - Closing: stock_days holds one row per product per day. Staff enter full cases (step 1) then
    leftover loose bottles (step 2). The view v_stock_day works out cases opened, sold bottles,
    sold litres and value.  sold = opening + received - closing, in bottles.
  - start_day('2026-10-21') creates the day's rows with opening = last counted closing.
    If an earlier day is corrected later, the next day's opening is updated automatically.
  - A purchase line adds to that day's received stock and updates the product MRP from the bill.
  - Wallet: v_wallet_day = opening + transfers - bills paid, with a short flag and short_by amount.
  - Every insert, update and delete on the main tables is written to audit_log (who, when, old
    and new values), so anyone can edit and nothing is lost.
  - Cost of a bottle = its share of the full bill total (government duty not used for costing).

Tested
  Run on PostgreSQL 16 with sample numbers (not kept in the files): the wallet maths and the
  shortage flag work; staff can edit, the public cannot read, staff cannot delete, nobody can
  change the audit log.

Still to do later
  - On go-live day: set the wallet opening balance and date (see the note in 04_seed.sql),
    then enter opening stock for each product (cases + loose) as the first day's opening.

Product catalogue (07_catalogue.sql)
  Run once AFTER 01 to 05 are in. Loads the owner's final list (48 brands, 116 sizes with MRPs).
  Sample brands from the early bills are kept (same ids) and renamed to the short names; the long
  BEVCO bill name is stored in brands.bill_name so the purchase screen still matches the bills.
  Two sample items the final list replaces are hidden, not deleted. Safe to run again.
  Rio Gold is a Wine: 330 ml and 500 ml, 24 per case (wines now have a 500 ml pack size).
  (The nightly automatic backup was dropped; use the Backup button.)

Before the app goes on a public web address (08_staff_only.sql)
  Run it once, and switch off "Allow new users to sign up" in Supabase (Authentication > Sign In / Providers).
  After that only people with an active row in the staff table can read or change anything.
  To add a person: create their login in Authentication > Users (tick Auto Confirm User), then run:
    insert into staff (auth_id, name, role) select id, 'THEIR NAME', 'staff' from auth.users where email = 'THEIR EMAIL';
  To stop someone: update staff set active = false where name = 'THEIR NAME';

Owner tools for purchases (09_purchase_admin.sql)
  Run once. Adds delete_purchase (undoes stock received, MRP changes and the wallet charge), change_purchase_dates,
  and reset_test_data (wipes purchases, all stock days and bank entries; keeps products, MRPs, banks, staff,
  licences and the wallet opening balance). Used by the Purchases screen in the app. Owner only.

10_home_lock_lowstock.sql  (run after 09)
  Adds: day lock (a closed day cannot be edited; owner can reopen), the low-stock limit setting,
  and the stock-now view used by the Home screen and Low stock list. Safe to run twice.

11_categories.sql  (run after 10)
  IMFL Whisky / OSBI Whisky / OS Whisky categories, Wine 750 ml, IML strengths 50-80 UP only,
  and brands now move their excise head when the category changes. Safe to run twice.
  Do not re-run 07_catalogue.sql after 11 (it still uses the old "Whisky" name).

12_golive_lock.sql  (run once the shop is live)
  Deletes the reset function, so nothing can wipe the live data. Safe to run twice.

13_opening_repair.sql  (run after 10)
  Makes each day's opening stock equal the previous day's counted closing, now and every time Day closing is opened.

14_barcodes.sql   Adds a barcode to each product size and a table that remembers which items were scanned on the excise portal each day (Scan list screen). Run once, after 13.
