-- Views and helper functions used by the app and the reports

-- Excise head for a brand (by category and IML strength)
create or replace function head_for(cat text, strength text) returns text
language sql immutable as $$
  select case
    when cat = 'Whisky' then 'IF-01' when cat = 'Rum' then 'IF-02' when cat = 'Vodka' then 'IF-03'
    when cat = 'Gin' then 'IF-05' when cat = 'OSBI Whisky' then 'OI-06' when cat = 'OS Whisky' then 'OS-11'
    when cat = 'Wine' then 'SS-16' when cat = 'Beer' then 'BR-18'
    when cat = 'IML' then case strength when '50 UP' then 'IML-22' when '60 UP' then 'IML-23'
                               when '70 UP' then 'IML-24' when '80 UP' then 'IML-25' when '25 UP' then 'IML-26' end
  end
$$;

create or replace function set_product_head() returns trigger
language plpgsql as $$
begin
  if new.excise_head is null then
    select head_for(c.name, b.iml_strength) into new.excise_head
    from brands b join categories c on c.id = b.category_id where b.id = new.brand_id;
  end if;
  return new;
end $$;
create trigger products_head before insert on products
  for each row execute function set_product_head();

-- Product with everything attached, one row per sellable size
create view v_products with (security_invoker = true) as
select p.id as product_id, c.name as category, c.grp, b.id as brand_id, b.name as brand,
       b.iml_strength, pt.size_ml, coalesce(p.case_size, pt.bottles_per_case) as bottles_per_case, p.mrp, p.excise_head, p.is_extra, p.active, b.bill_name
from products p
join brands b on b.id = p.brand_id
join categories c on c.id = b.category_id
join pack_types pt on pt.id = p.pack_type_id;

-- Daily stock in bottles, sold, litres and value (the closing formulas)
--   sold = opening bottles + received bottles - closing bottles
--   cases opened = opening cases + received cases - full cases now (moved to loose in the background)
create view v_stock_day with (security_invoker = true) as
select s.business_date, v.product_id, v.category, v.brand, v.iml_strength, v.size_ml, v.bottles_per_case,
       v.excise_head, v.mrp,
       s.opening_cases, s.opening_loose, s.received_cases, s.received_loose, s.closing_cases, s.closing_loose,
       s.opening_cases * v.bottles_per_case + s.opening_loose                    as opening_bottles,
       s.received_cases * v.bottles_per_case + s.received_loose                  as received_bottles,
       s.closing_cases * v.bottles_per_case + s.closing_loose                    as closing_bottles,
       (s.opening_cases + s.received_cases - s.closing_cases)                    as cases_opened,
       (s.opening_cases + s.received_cases) * v.bottles_per_case + s.opening_loose + s.received_loose
         - (s.closing_cases * v.bottles_per_case + s.closing_loose)              as sold_bottles,
       (((s.opening_cases + s.received_cases) * v.bottles_per_case + s.opening_loose + s.received_loose
         - (s.closing_cases * v.bottles_per_case + s.closing_loose)) * v.size_ml / 1000.0) as sold_bl,
       (s.closing_cases * v.bottles_per_case + s.closing_loose) * v.mrp          as closing_value_mrp,
       (s.opening_cases * v.bottles_per_case + s.opening_loose) * v.mrp          as opening_value_mrp,
       (((s.opening_cases + s.received_cases) * v.bottles_per_case + s.opening_loose + s.received_loose
         - (s.closing_cases * v.bottles_per_case + s.closing_loose))) * v.mrp    as sales_value_mrp
from stock_days s join v_products v on v.product_id = s.product_id
where s.closing_cases is not null and s.closing_loose is not null;

-- Report 1: sales by date, category, brand and size
create view v_sales_by_day with (security_invoker = true) as
select business_date, category, brand, size_ml, sum(sold_bottles) as bottles, sum(sold_bl) as bl, sum(sales_value_mrp) as value_mrp
from v_stock_day group by 1,2,3,4;

-- Report 3: stock value at MRP and at purchase cost, by date
-- cost per bottle = latest purchase line share_of_paid / bottles on or before that date
create view v_product_cost with (security_invoker = true) as
select distinct on (pl.product_id, p.invoice_date) pl.product_id, p.invoice_date,
       pl.share_of_paid / nullif(pl.bottles, 0) as cost_per_bottle
from purchase_lines pl join purchases p on p.id = pl.purchase_id
where p.status = 'confirmed'
order by pl.product_id, p.invoice_date, pl.id desc;

create view v_stock_value with (security_invoker = true) as
select d.business_date, d.category, d.brand, d.size_ml, d.opening_bottles, d.closing_bottles,
       d.opening_value_mrp, d.closing_value_mrp,
       d.closing_bottles * c.cost_per_bottle as closing_value_cost
from v_stock_day d
left join lateral (
  select cost_per_bottle from v_product_cost pc
  where pc.product_id = d.product_id and pc.invoice_date <= d.business_date
  order by pc.invoice_date desc limit 1) c on true;

-- Report 2: purchases with duties and taxes shown separately
create view v_purchase_summary with (security_invoker = true) as
select p.id, p.invoice_date, p.invoice_no, p.tp_no, l.name as licence,
       sum(pl.cases) as cases, sum(pl.bottles) as bottles,
       p.goods_amount, p.special_purpose_fee, p.round_off_govt, p.tcs, p.rounding, p.total_payable
from purchases p join licences l on l.id = p.licence_id
left join purchase_lines pl on pl.purchase_id = p.id
where p.status = 'confirmed'
group by p.id, l.name;

-- Report 4: banks and BEVCO wallet, by day, with a shortage flag
create view v_wallet_day with (security_invoker = true) as
with days as (
  select entry_date as d from bank_entries
  union select invoice_date from purchases where status = 'confirmed'
),
agg as (
  select d.d,
    coalesce((select sum(amount) from bank_entries b where b.entry_date = d.d and kind = 'deposit'), 0)            as deposits,
    coalesce((select sum(amount) from bank_entries b where b.entry_date = d.d and kind = 'transfer_to_wallet'), 0)  as transfers,
    coalesce((select sum(total_payable) from purchases p where p.invoice_date = d.d and status = 'confirmed'), 0)   as bills
  from days d
)
select a.d as day, a.deposits, a.transfers, a.bills,
       w.amount + sum(a.transfers - a.bills) over (order by a.d) as wallet_balance,
       (w.amount + sum(a.transfers - a.bills) over (order by a.d)) < 0 as short,
       greatest(0, -(w.amount + sum(a.transfers - a.bills) over (order by a.d))) as short_by
from agg a cross join wallet_opening w
where a.d >= w.as_of_date;

create view v_bank_day with (security_invoker = true) as
select b.name as bank, e.entry_date, e.kind, sum(e.amount) as amount
from bank_entries e join banks b on b.id = e.bank_id group by 1,2,3;

-- Month excise return: issues/receipts, sales and closing by head, in bulk litres
create view v_excise_month with (security_invoker = true) as
select date_trunc('month', business_date)::date as month, excise_head,
       sum(received_bottles * size_ml / 1000.0) as received_bl,
       sum(sold_bl) as sold_bl,
       sum(closing_bottles * size_ml / 1000.0) filter (where business_date = (date_trunc('month', business_date) + interval '1 month - 1 day')::date) as closing_bl
from v_stock_day group by 1,2;

-- ---------- functions the app calls ----------

-- Start a business day: opening = last counted closing for each active product
create or replace function start_day(d date) returns int
language plpgsql security invoker as $$
declare n int;
begin
  insert into stock_days(business_date, product_id, opening_cases, opening_loose)
  select d, p.id, coalesce(prev.closing_cases, 0), coalesce(prev.closing_loose, 0)
  from products p
  left join lateral (
    select closing_cases, closing_loose from stock_days s
    where s.product_id = p.id and s.business_date < d and s.closing_cases is not null
    order by s.business_date desc limit 1) prev on true
  where p.active
  on conflict (business_date, product_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- A purchase line adds to that day's received stock
create or replace function line_to_stock() returns trigger
language plpgsql as $$
declare d date;
begin
  select invoice_date into d from purchases where id = new.purchase_id;
  insert into stock_days(business_date, product_id, received_cases, received_loose)
  values (d, new.product_id, new.cases, new.loose_bottles)
  on conflict (business_date, product_id) do update
    set received_cases = stock_days.received_cases + excluded.received_cases,
        received_loose = stock_days.received_loose + excluded.received_loose;
  return new;
end $$;
create trigger purchase_line_stock after insert on purchase_lines
  for each row execute function line_to_stock();

-- A purchase line also updates the brand MRP when the bill shows a new one
create or replace function line_to_mrp() returns trigger
language plpgsql as $$
begin
  if new.mrp_on_bill is not null then
    update products set mrp = new.mrp_on_bill where id = new.product_id and mrp is distinct from new.mrp_on_bill;
  end if;
  return new;
end $$;
create trigger purchase_line_mrp after insert on purchase_lines
  for each row execute function line_to_mrp();

-- If a day is counted or corrected after the next day was started, carry the closing forward
-- into the next day's opening, so a late correction never leaves a stale opening balance.
create or replace function carry_forward() returns trigger
language plpgsql as $$
begin
  if new.closing_cases is not null and new.closing_loose is not null
     and (new.closing_cases, new.closing_loose) is distinct from (old.closing_cases, old.closing_loose) then
    update stock_days nx set opening_cases = new.closing_cases, opening_loose = new.closing_loose
    where nx.product_id = new.product_id
      and nx.business_date = (select min(business_date) from stock_days
                              where product_id = new.product_id and business_date > new.business_date);
  end if;
  return new;
end $$;
create trigger stock_days_carry after update of closing_cases, closing_loose on stock_days
  for each row execute function carry_forward();
