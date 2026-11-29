-- Home screen, day lock and low-stock list. Run once, after 01 to 09. Safe to run again.

-- 1. Day lock: a closed day cannot be changed until the owner reopens it.
create table if not exists day_locks (
  business_date date primary key,
  locked_at     timestamptz not null default now(),
  locked_by     uuid default auth.uid()
);
alter table day_locks enable row level security;
drop policy if exists "staff read" on day_locks;   create policy "staff read" on day_locks for select to authenticated using (is_staff());
drop policy if exists "staff lock" on day_locks;   create policy "staff lock" on day_locks for insert to authenticated with check (is_staff());
drop policy if exists "owner reopen" on day_locks; create policy "owner reopen" on day_locks for delete to authenticated using (is_owner());
drop trigger if exists audit_day_locks on day_locks;
create trigger audit_day_locks after insert or update or delete on day_locks for each row execute function audit_trigger();

-- AFTER triggers, so "insert ... on conflict do nothing" (start_day) still works on a locked day
create or replace function check_day_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare d date := coalesce(new.business_date, old.business_date);
begin
  if exists (select 1 from day_locks where business_date = d) then
    raise exception 'The day % is closed and locked. Ask the owner to reopen it first.', to_char(d, 'DD/MM/YYYY');
  end if;
  return null;
end $$;
drop trigger if exists stock_days_locked on stock_days;
create trigger stock_days_locked after insert or update or delete on stock_days for each row execute function check_day_lock();

-- Close a day: every size with stock must have both counts.
create or replace function lock_day(d date) returns void
language plpgsql security invoker as $$
declare n int;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select count(*) into n from stock_days
   where business_date = d and (opening_cases + opening_loose + received_cases + received_loose) > 0
     and (closing_cases is null or closing_loose is null);
  if n > 0 then raise exception '% sizes with stock still need their count (Step 1 and Step 2).', n; end if;
  if not exists (select 1 from stock_days where business_date = d) then raise exception 'There is nothing to close for this day.'; end if;
  insert into day_locks(business_date) values (d) on conflict do nothing;
end $$;

create or replace function unlock_day(d date) returns void
language plpgsql security invoker as $$
begin
  if not is_owner() then raise exception 'Only the owner can reopen a day'; end if;
  delete from day_locks where business_date = d;
end $$;

-- 2. Settings (low stock level)
create table if not exists settings (key text primary key, value text not null);
alter table settings enable row level security;
drop policy if exists "staff read" on settings;   create policy "staff read" on settings for select to authenticated using (is_staff());
drop policy if exists "staff write" on settings;  create policy "staff write" on settings for insert to authenticated with check (is_staff());
drop policy if exists "staff change" on settings; create policy "staff change" on settings for update to authenticated using (is_staff()) with check (is_staff());
insert into settings(key, value) values ('low_stock_cases', '2') on conflict (key) do nothing;

-- 3. Current stock of every size that has ever had stock: last counted closing (or the first opening if none yet) + anything received since
create or replace view v_current_stock with (security_invoker = true) as
with ever as (
  select product_id from stock_days group by product_id
  having sum(opening_cases + opening_loose + received_cases + received_loose) > 0
), last as (
  select distinct on (s.product_id) s.product_id, s.business_date, s.closing_cases, s.closing_loose
  from stock_days s where s.closing_cases is not null and s.closing_loose is not null
  order by s.product_id, s.business_date desc
)
select e.product_id, l.business_date as counted_on,
       case when l.business_date is not null then l.closing_cases * v.bottles_per_case + l.closing_loose
            else coalesce((select f.opening_cases * v.bottles_per_case + f.opening_loose from stock_days f
                           where f.product_id = e.product_id order by f.business_date limit 1), 0) end
       + coalesce((select sum(r.received_cases * v.bottles_per_case + r.received_loose) from stock_days r
                   where r.product_id = e.product_id and (l.business_date is null or r.business_date > l.business_date)), 0) as bottles,
       v.bottles_per_case, v.mrp
from ever e
join v_products v on v.product_id = e.product_id
left join last l on l.product_id = e.product_id
where v.active;

-- the reset must clear day locks too
create or replace function reset_test_data(confirm text) returns jsonb
language plpgsql security invoker as $$
declare r record; n int := 0; s int; b int;
begin
  if not is_owner() then raise exception 'Only the owner can reset the data'; end if;
  if confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm'; end if;
  delete from day_locks where true;
  for r in select id from purchases order by id desc loop perform delete_purchase(r.id); n := n + 1; end loop;
  delete from stock_days where true; get diagnostics s = row_count;
  delete from bank_entries where true; get diagnostics b = row_count;
  return jsonb_build_object('purchases', n, 'stock_rows', s, 'bank_entries', b);
end $$;

revoke execute on function lock_day(date), unlock_day(date) from public, anon;
grant execute on function lock_day(date), unlock_day(date) to authenticated;
