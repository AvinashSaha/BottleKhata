-- 14: barcodes, the scan list and "scanned" ticks. Run after 13. Safe to run twice.

-- 1. each product (brand and size) can carry the barcode printed on its bottles
alter table products add column if not exists barcode text check (barcode ~ '^[0-9]{8}$' or barcode ~ '^[0-9]{13}$');

create or replace view v_products with (security_invoker = true) as
select p.id as product_id, c.name as category, c.grp, b.id as brand_id, b.name as brand,
       b.iml_strength, pt.size_ml, coalesce(p.case_size, pt.bottles_per_case) as bottles_per_case, p.mrp, p.excise_head, p.is_extra, p.active, b.bill_name,
       p.barcode
from products p
join brands b on b.id = p.brand_id
join categories c on c.id = b.category_id
join pack_types pt on pt.id = p.pack_type_id;

-- 2. which items of a day have been scanned on the excise portal (a row = scanned)
create table if not exists scan_marks (
  business_date date not null,
  product_id    int  not null references products(id),
  scanned_at    timestamptz not null default now(),
  scanned_by    uuid default auth.uid(),
  primary key (business_date, product_id)
);
alter table scan_marks enable row level security;
drop policy if exists "staff read" on scan_marks;   create policy "staff read" on scan_marks for select to authenticated using (is_staff());
drop policy if exists "staff mark" on scan_marks;   create policy "staff mark" on scan_marks for insert to authenticated with check (is_staff());
drop policy if exists "staff unmark" on scan_marks; create policy "staff unmark" on scan_marks for delete to authenticated using (is_staff());
grant select, insert, delete on scan_marks to authenticated;
