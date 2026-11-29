# BottleKhata

**Every bottle counted. Every rupee tracked.**

A daily stock, value and sales management app for licensed liquor shops in West Bengal. It runs in the browser on
phones, tablets and computers and is in daily use at a shop in Mekliganj.

## Features

- **Purchases from BEVCO bills:** drop in the BEVCO invoice and transport pass PDFs; the app reads both, runs 11
  consistency checks (lines, totals, TCS), then records stock received, updates MRPs and reduces the BEVCO wallet in
  one step. The same invoice cannot be entered twice.
- **Day closing** counted the way shops count: full cases first, then loose bottles, with stock kept as cases + loose.
- **Sales, low stock alerts, barcode lookup** and a home dashboard.
- **Banks and BEVCO wallet:** daily entries for the shop's bank accounts and wallet, with a low-balance flag.
- **Reports**, including the monthly excise return (e-Report Return, Retail).
- **Products:** categories and strengths (IMFL, OSBI, OS, IML 50/60/70/80 UP, wine, beer), sizes and MRPs.
- **Backup and restore:** one-click backup file (saved to a Google Drive for desktop folder) and a tested restore script.
- Every change is logged by the database; access is controlled by login and row-level security.

## Tech stack

- Front end: HTML, CSS and vanilla JavaScript as an installable web app (PWA), PDF.js to read the bills
- Back end: Supabase (PostgreSQL, authentication, row-level security), SQL views and functions
- Tools: Python (backup restore, BEVCO bill reader), Google Apps Script (optional automatic backup)

## Project structure

```
01_Branding/          logo and brand guide
02_App_Icons/         Android and Play Store icons
03_App_Design/        phone and tablet screen designs
04_Product_Planning/  features, categories and sizes, price list template
05_Development/
    app/              the web app (index.html, *.js, style.css, config.js)
    database/         SQL files 01 to 14, run in order in the Supabase SQL editor
    auto_backup/      optional Google Apps Script nightly backup
    purchase_import/  BEVCO bill reader prototype
07_Marketing/         app preview video and narration script
```

## Run your own copy

1. Create a Supabase project and run the files in `05_Development/database/` in order (see its README).
2. Put your project's URL and **publishable** key in `05_Development/app/config.js` (the repo has placeholders).
3. Create your owner login in Supabase (Authentication > Users) and open `05_Development/app/index.html`.

Never put the database password or the `service_role` key in the app files.

## Status

Live at the shop since November 2026. Real bills, licences and shop data are not included in this repository.

## Author

**Avinash Saha** · [github.com/AvinashSaha](https://github.com/AvinashSaha)

Built with the help of Claude (Anthropic). All rights reserved.
