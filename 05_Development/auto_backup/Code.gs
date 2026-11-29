/**
 * BottleKhata nightly backup to Google Drive.
 * Runs inside the shop's backup Gmail account (the shop's backup Gmail account).
 * It signs in to the database with a READ-ONLY backup login, reads every table and saves one
 * file per night into the Drive folder "BottleKhata Backups". Same file format as the Backup
 * button in the app, so restore_backup.py restores either.
 *
 * The backup login's email and password are NOT in this file. You type them once into
 * Project Settings > Script properties (see SETUP_AUTO_BACKUP.txt).
 */
const SUPABASE_URL = "https://YOUR-PROJECT-REF.supabase.co";
const SUPABASE_KEY = "YOUR-SUPABASE-PUBLISHABLE-KEY";   // public key, safe to keep here
const FOLDER_NAME  = "BottleKhata Backups";
const FILE_PREFIX  = "BottleKhata_auto_";
const KEEP_DAILY   = 30;            // newest 30 nightly files; files dated the 1st of a month are kept for ever
const TZ           = "Asia/Kolkata";
const RUN_AT_HOUR  = 23;            // about 11 pm India time, after the shop closes

const TABLES = {   // table: sort order, so paging is stable
  licences: "id", pack_types: "id", categories: "id", excise_heads: "code", brands: "id", products: "id", mrp_history: "id",
  purchases: "id", purchase_lines: "id", stock_days: "business_date,product_id", banks: "id", bank_entries: "id",
  wallet_opening: "id", staff: "id", audit_log: "id"
};

function runBackup() {
  try {
    const token = signIn_();
    const tables = {}, counts = {};
    Object.keys(TABLES).forEach(function (t) { tables[t] = fetchAll_(t, token); counts[t] = tables[t].length; });
    if (!counts.products && !counts.licences) throw new Error("Database returned no data. Not saving an empty backup.");
    const payload = { app: "BottleKhata", format: 1, created_at: new Date().toISOString(), counts: counts, tables: tables };
    const name = FILE_PREFIX + Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd_HHmm") + ".json";
    const file = folder_().createFile(name, JSON.stringify(payload), "application/json");
    prune_();
    Logger.log("Saved " + name + " (" + Math.round(file.getSize() / 1024) + " KB) " + JSON.stringify(counts));
  } catch (e) {
    notify_("BottleKhata nightly backup FAILED", String(e && e.message || e) +
      "\n\nOpen script.google.com > BottleKhata backup > Executions to see details. Last good backups are still in Drive.");
    throw e;
  }
}

function signIn_() {
  const p = PropertiesService.getScriptProperties();
  const email = p.getProperty("BACKUP_EMAIL"), password = p.getProperty("BACKUP_PASSWORD");
  if (!email || !password) throw new Error("BACKUP_EMAIL or BACKUP_PASSWORD is not set in Script properties.");
  const r = UrlFetchApp.fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { apikey: SUPABASE_KEY }, payload: JSON.stringify({ email: email, password: password }) });
  if (r.getResponseCode() !== 200) throw new Error("Sign-in failed (" + r.getResponseCode() + "). Check the backup login email and password.");
  return JSON.parse(r.getContentText()).access_token;
}

function fetchAll_(table, token) {
  const out = [], page = 1000;
  for (let offset = 0; ; offset += page) {
    const url = SUPABASE_URL + "/rest/v1/" + table + "?select=*&order=" + TABLES[table] + "&limit=" + page + "&offset=" + offset;
    const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + token } });
    if (r.getResponseCode() !== 200) throw new Error(table + ": HTTP " + r.getResponseCode() + " " + r.getContentText().slice(0, 200));
    const rows = JSON.parse(r.getContentText());
    rows.forEach(function (x) { out.push(x); });
    if (rows.length < page) break;
  }
  return out;
}

function folder_() {
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}

function prune_() {
  const files = [], it = folder_().getFiles();
  while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf(FILE_PREFIX) === 0) files.push(f); }
  files.sort(function (a, b) { return b.getName() < a.getName() ? -1 : 1; });          // newest first (names hold the date)
  files.slice(KEEP_DAILY).forEach(function (f) {
    const m = f.getName().match(/_(\d{4}-\d{2}-\d{2})_/);
    if (m && m[1].slice(8) === "01") return;                                          // keep month starts
    f.setTrashed(true);                                                                // goes to Drive bin for 30 days
  });
}

function notify_(subject, body) {
  try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, body); } catch (e) { Logger.log("Could not send alert: " + e); }
}

/** Run this ONCE after typing the script properties. It sets the nightly timer and takes a first backup. */
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "runBackup") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("runBackup").timeBased().everyDays(1).inTimezone(TZ).atHour(RUN_AT_HOUR).create();
  runBackup();
}
