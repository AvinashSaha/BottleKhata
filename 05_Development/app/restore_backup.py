#!/usr/bin/env python3
"""Turn a BottleKhata backup file into an SQL script that restores it.

Usage:   python3 restore_backup.py BottleKhata_backup_2026-10-22_1800.json > restore.sql
Then in Supabase: set up an EMPTY project with 01_schema.sql, 02_security.sql, 03_views.sql
(do NOT run 04_seed.sql), and run restore.sql in the SQL Editor.

WARNING: restore.sql replaces everything in the database with the contents of the backup.
"""
import json, sys, secrets

ORDER = ["licences", "pack_types", "categories", "excise_heads", "brands", "products", "mrp_history",
         "purchases", "purchase_lines", "stock_days", "banks", "bank_entries", "wallet_opening", "staff", "audit_log"]

def main(path):
    data = json.load(open(path, encoding="utf-8"))
    if data.get("app") != "BottleKhata" or "tables" not in data:
        sys.exit("This is not a BottleKhata backup file.")
    out = ["-- Restore generated from backup made " + data.get("created_at", "?"),
           "-- Replaces ALL data in these tables.",
           "begin;",
           "set local session_replication_role = replica;   -- do not re-run stock and audit triggers",
           "truncate " + ", ".join(ORDER) + " restart identity cascade;"]
    for t in ORDER:
        rows = data["tables"].get(t, [])
        if not rows:
            continue
        tag = "j" + secrets.token_hex(4)
        blob = json.dumps(rows, ensure_ascii=False)
        assert "$" + tag + "$" not in blob
        out.append(f"insert into {t} overriding system value select * from jsonb_populate_recordset(null::{t}, ${tag}${blob}${tag}$::jsonb);")
    out.append("""do $$ declare r record; begin
  for r in select table_name, column_name from information_schema.columns
           where table_schema = 'public' and is_identity = 'YES' loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), greatest(coalesce((select max(%I) from %I), 0), 1), (select count(*) > 0 from %I))',
                   r.table_name, r.column_name, r.column_name, r.table_name, r.table_name);
  end loop; end $$;""")
    out.append("commit;")
    out.append("-- Rows restored: " + json.dumps(data.get("counts", {})))
    print("\n".join(out))

if len(sys.argv) != 2:
    sys.exit(__doc__)
main(sys.argv[1])
