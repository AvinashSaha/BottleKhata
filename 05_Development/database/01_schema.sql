-- BottleKhata database schema for Supabase (PostgreSQL 15+)
-- Run files in order: 01_schema.sql, 02_security.sql, 03_views.sql, 04_seed.sql
-- Shop: Mekhliganj C.S. ON Shop, licence 08/2006/0041

create extension if not exists pgcrypto;

-- ---------- people ----------
create table staff (
  id          uuid primary key default gen_random_uuid(),
  auth_id     uuid unique,                    -- links to auth.users on Supabase
  name        text not null,
  role        text not null default 'staff' check (role in ('owner','staff')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- licences ----------
create table licences (
  id          smallint primary key,
  code        text not null unique,           -- 'CS_IML', 'FL_OFF'
  name        text not null,
  tp_form     text,                           -- 'Form 5', 'Form 3'
  tp_prefix   text,                           -- 'tCSDR', 'tFLDR'
  depot       text
);

-- ---------- catalogue ----------
create table pack_types (                     -- bottle size + bottles per case, by group
  id               smallint generated always as identity primary key,
  grp              text not null check (grp in ('IML','SPIRIT','WINE','BEER')),
  size_ml          int  not null check (size_ml > 0),
  bottles_per_case int  not null check (bottles_per_case > 0),
  unique (grp, size_ml)
);

create table categories (
  id          smallint generated always as identity primary key,
  name        text not null unique,           -- 'IML', 'Whisky', 'Beer' ...
  grp         text not null check (grp in ('IML','SPIRIT','WINE','BEER')),
  sort_order  smallint not null default 0
);

create table excise_heads (                   -- lines of the monthly excise return
  code        text primary key,               -- 'IF-01', 'IML-22' ...
  label       text not null,
  sort_order  smallint not null default 0
);

create table brands (
  id          int generated always as identity primary key,
  category_id smallint not null references categories(id),
  name        text not null,
  iml_strength text,                          -- '50 UP','60 UP','80 UP' for IML
  bill_name   text,                           -- the long name BEVCO prints on its bills (matching only)
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (category_id, name)
);

create table products (                       -- one brand in one size
  id           int generated always as identity primary key,
  brand_id     int not null references brands(id),
  pack_type_id smallint not null references pack_types(id),
  mrp          numeric(10,2),                 -- null until the owner supplies it
  excise_head  text references excise_heads(code),
  is_extra     boolean not null default false,-- the "extra" sizes (e.g. 500 ml spirits)
  case_size    int check (case_size > 0),     -- overrides the pack size's bottles per case (e.g. Rio Gold 500 ml = 24)
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (brand_id, pack_type_id)
);

create table mrp_history (                    -- every MRP change, kept
  id          bigint generated always as identity primary key,
  product_id  int not null references products(id),
  mrp         numeric(10,2) not null,
  source      text,                           -- 'invoice 2026-2027/W/...', 'owner'
  changed_at  timestamptz not null default now(),
  changed_by  uuid
);

-- ---------- purchases (from BEVCO invoice + transport pass) ----------
create table purchases (
  id              bigint generated always as identity primary key,
  licence_id      smallint not null references licences(id),
  invoice_no      text not null unique,
  invoice_date    date not null,
  tp_no           text not null unique,
  tp_form         text,
  tp_valid_from   timestamptz,
  tp_valid_to     timestamptz,
  vehicle_no      text,
  route           text,
  goods_amount    numeric(12,2) not null,
  special_purpose_fee numeric(12,2) not null default 0,
  round_off_govt  numeric(12,2) not null default 0,
  tcs             numeric(12,2) not null default 0,
  rounding        numeric(6,2)  not null default 0,
  total_payable   numeric(12,2) not null,     -- what was actually paid
  checks_passed   int,
  checks_total    int,
  status          text not null default 'confirmed' check (status in ('draft','confirmed')),
  note            text,
  created_at      timestamptz not null default now(),
  created_by      uuid
);

create table purchase_lines (
  id              bigint generated always as identity primary key,
  purchase_id     bigint not null references purchases(id) on delete cascade,
  product_id      int not null references products(id),
  batch_no        text,
  cases           int not null default 0,
  loose_bottles   int not null default 0,
  bottles         int not null,
  bl              numeric(10,2),
  lpl             numeric(10,2),
  mrp_on_bill     numeric(10,2),
  amount          numeric(12,2) not null,     -- purchase amount of the line
  share_of_paid   numeric(12,2)               -- line share of total_payable (cost)
);

-- ---------- daily stock and closing ----------
create table stock_days (                     -- one row per product per day
  business_date   date not null,
  product_id      int  not null references products(id),
  opening_cases   int  not null default 0,
  opening_loose   int  not null default 0,
  received_cases  int  not null default 0,    -- filled from purchases
  received_loose  int  not null default 0,
  closing_cases   int,                        -- step 1: full cases counted
  closing_loose   int,                        -- step 2: leftover loose counted
  counted_by      uuid,
  counted_at      timestamptz,
  primary key (business_date, product_id)
);

-- ---------- banks and BEVCO wallet ----------
create table banks (
  id    smallint generated always as identity primary key,
  name  text not null unique
);

create table bank_entries (
  id          bigint generated always as identity primary key,
  entry_date  date not null,
  bank_id     smallint not null references banks(id),
  kind        text not null check (kind in ('deposit','transfer_to_wallet')),
  amount      numeric(12,2) not null check (amount > 0),
  note        text,
  created_at  timestamptz not null default now(),
  created_by  uuid
);

create table wallet_opening (                 -- one row: where the wallet started
  id           smallint primary key default 1 check (id = 1),
  as_of_date   date not null,
  amount       numeric(12,2) not null
);

-- bill payments come from purchases.total_payable (wallet use = confirmed purchases)

-- ---------- audit log (anyone can edit, every change is recorded) ----------
create table audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  table_name  text not null,
  row_id      text,
  action      text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_row     jsonb,
  new_row     jsonb
);
create index on audit_log (table_name, at desc);

create or replace function audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor uuid;
begin
  begin actor := nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  exception when others then actor := null; end;
  if tg_op = 'INSERT' then
    insert into audit_log(actor, table_name, row_id, action, new_row)
    values (actor, tg_table_name, to_jsonb(new)->>'id', 'INSERT', to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    insert into audit_log(actor, table_name, row_id, action, old_row, new_row)
    values (actor, tg_table_name, to_jsonb(new)->>'id', 'UPDATE', to_jsonb(old), to_jsonb(new));
    return new;
  else
    insert into audit_log(actor, table_name, row_id, action, old_row)
    values (actor, tg_table_name, to_jsonb(old)->>'id', 'DELETE', to_jsonb(old));
    return old;
  end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['brands','products','purchases','purchase_lines','stock_days','bank_entries','wallet_opening']
  loop
    execute format('create trigger audit_%1$s after insert or update or delete on %1$s
                    for each row execute function audit_trigger()', t);
  end loop;
end $$;

-- keep MRP history automatically
create or replace function mrp_history_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.mrp is not null and (tg_op = 'INSERT' or new.mrp is distinct from old.mrp) then
    insert into mrp_history(product_id, mrp, source) values (new.id, new.mrp, 'app');
  end if;
  return new;
end $$;
create trigger products_mrp_history after insert or update of mrp on products
  for each row execute function mrp_history_trigger();
