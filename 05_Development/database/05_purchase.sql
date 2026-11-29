-- Purchase entry support. Run after 01 to 04. Safe to run more than once.

-- Stock is received on the day the goods arrive, which can differ from the invoice date.
-- The wallet is charged on the invoice date.
alter table purchases add column if not exists received_date date;

create or replace function line_to_stock() returns trigger
language plpgsql as $$
declare d date;
begin
  select coalesce(received_date, invoice_date) into d from purchases where id = new.purchase_id;
  insert into stock_days(business_date, product_id, received_cases, received_loose)
  values (d, new.product_id, new.cases, new.loose_bottles)
  on conflict (business_date, product_id) do update
    set received_cases = stock_days.received_cases + excluded.received_cases,
        received_loose = stock_days.received_loose + excluded.received_loose;
  return new;
end $$;

-- Saves a whole purchase in one step: header, lines, stock received, MRP updates, cost share.
-- If anything fails, nothing is saved.
create or replace function confirm_purchase(p jsonb) returns bigint
language plpgsql security invoker as $$
declare pid bigint; ln jsonb; tot_amt numeric;
begin
  if jsonb_array_length(p->'lines') = 0 then raise exception 'A purchase needs at least one line'; end if;
  insert into purchases(licence_id, invoice_no, invoice_date, received_date, tp_no, tp_form, vehicle_no, route,
                        goods_amount, special_purpose_fee, round_off_govt, tcs, rounding, total_payable,
                        checks_passed, checks_total, status, note, created_by)
  values ((p->>'licence_id')::smallint, p->>'invoice_no', (p->>'invoice_date')::date, (p->>'received_date')::date,
          p->>'tp_no', p->>'tp_form', p->>'vehicle_no', p->>'route',
          (p->>'goods_amount')::numeric, coalesce((p->>'special_purpose_fee')::numeric, 0),
          coalesce((p->>'round_off_govt')::numeric, 0), coalesce((p->>'tcs')::numeric, 0),
          coalesce((p->>'rounding')::numeric, 0), (p->>'total_payable')::numeric,
          (p->>'checks_passed')::int, (p->>'checks_total')::int, 'confirmed', p->>'note', auth.uid())
  returning id into pid;

  for ln in select * from jsonb_array_elements(p->'lines') loop
    insert into purchase_lines(purchase_id, product_id, batch_no, cases, loose_bottles, bottles, bl, lpl, mrp_on_bill, amount)
    values (pid, (ln->>'product_id')::int, ln->>'batch_no', (ln->>'cases')::int, coalesce((ln->>'loose')::int, 0),
            (ln->>'bottles')::int, (ln->>'bl')::numeric, (ln->>'lpl')::numeric, (ln->>'mrp')::numeric, (ln->>'amount')::numeric);
  end loop;

  -- cost: each line's share of the full amount paid on the bill, by its purchase amount
  select sum(amount) into tot_amt from purchase_lines where purchase_id = pid;
  update purchase_lines set share_of_paid = round((p->>'total_payable')::numeric * amount / nullif(tot_amt, 0), 2)
  where purchase_id = pid;
  return pid;
end $$;

-- Wallet balance right now: opening + transfers - bills paid, from the opening date onward
create or replace function wallet_now() returns numeric
language sql stable security invoker as $$
  select w.amount
       + coalesce((select sum(amount) from bank_entries where kind = 'transfer_to_wallet' and entry_date >= w.as_of_date), 0)
       - coalesce((select sum(total_payable) from purchases where status = 'confirmed' and invoice_date >= w.as_of_date), 0)
  from wallet_opening w
$$;

revoke execute on function confirm_purchase(jsonb) from public, anon;
revoke execute on function wallet_now() from public, anon;
grant execute on function confirm_purchase(jsonb) to authenticated;
grant execute on function wallet_now() to authenticated;
