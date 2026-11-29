-- Owner tools for purchases: delete a purchase (undoing its stock, MRP changes and wallet charge),
-- change its dates, and wipe all test data before go-live. Safe to run more than once.
-- Only the owner can use these (they check is_owner() themselves).

-- Delete one purchase and undo what it did.
create or replace function delete_purchase(pid bigint) returns jsonb
language plpgsql security invoker as $$
declare p purchases%rowtype; ln purchase_lines%rowtype; d date; prev numeric; restored int := 0; removed int := 0; counted int := 0;
begin
  if not is_owner() then raise exception 'Only the owner can delete a purchase'; end if;
  select * into p from purchases where id = pid;
  if not found then raise exception 'Purchase not found'; end if;
  d := coalesce(p.received_date, p.invoice_date);
  for ln in select * from purchase_lines where purchase_id = pid loop
    -- take the received bottles back out of that day's stock
    update stock_days set received_cases = greatest(0, received_cases - ln.cases),
                          received_loose = greatest(0, received_loose - ln.loose_bottles)
    where business_date = d and product_id = ln.product_id;
    if exists (select 1 from stock_days where business_date = d and product_id = ln.product_id and closing_cases is not null) then counted := counted + 1; end if;
    delete from stock_days where business_date = d and product_id = ln.product_id
      and opening_cases = 0 and opening_loose = 0 and received_cases = 0 and received_loose = 0
      and closing_cases is null and closing_loose is null;
    -- put the MRP back to what it was before this bill, if nobody has changed it since
    if ln.mrp_on_bill is not null then
      select mrp into prev from mrp_history where product_id = ln.product_id and changed_at < p.created_at order by changed_at desc, id desc limit 1;
      if prev is not null then
        update products set mrp = prev where id = ln.product_id and mrp = ln.mrp_on_bill and mrp is distinct from prev;
        if found then restored := restored + 1; end if;
      end if;
    end if;
    removed := removed + ln.bottles;
  end loop;
  delete from purchases where id = pid;   -- lines go with it
  return jsonb_build_object('invoice', p.invoice_no, 'bottles_removed', removed, 'mrps_restored', restored, 'days_with_counts', counted, 'wallet_back', p.total_payable);
end $$;

-- Change the invoice date and/or the date the stock was received (moves the received stock between days).
create or replace function change_purchase_dates(pid bigint, new_invoice date, new_received date, new_note text default null) returns void
language plpgsql security invoker as $$
declare p purchases%rowtype; ln purchase_lines%rowtype; od date; nd date;
begin
  if not is_owner() then raise exception 'Only the owner can change a purchase'; end if;
  select * into p from purchases where id = pid;
  if not found then raise exception 'Purchase not found'; end if;
  od := coalesce(p.received_date, p.invoice_date); nd := coalesce(new_received, new_invoice);
  if od is distinct from nd then
    for ln in select * from purchase_lines where purchase_id = pid loop
      update stock_days set received_cases = greatest(0, received_cases - ln.cases), received_loose = greatest(0, received_loose - ln.loose_bottles)
      where business_date = od and product_id = ln.product_id;
      delete from stock_days where business_date = od and product_id = ln.product_id
        and opening_cases = 0 and opening_loose = 0 and received_cases = 0 and received_loose = 0 and closing_cases is null and closing_loose is null;
      insert into stock_days(business_date, product_id, received_cases, received_loose) values (nd, ln.product_id, ln.cases, ln.loose_bottles)
      on conflict (business_date, product_id) do update
        set received_cases = stock_days.received_cases + excluded.received_cases, received_loose = stock_days.received_loose + excluded.received_loose;
    end loop;
  end if;
  update purchases set invoice_date = new_invoice, received_date = new_received, note = new_note where id = pid;
end $$;

-- Wipe ALL test data so the shop starts fresh: purchases (undoing MRP changes), every stock day, every bank entry.
-- Keeps the catalogue (brands, sizes, MRPs), banks, licences, staff and the wallet opening balance.
create or replace function reset_test_data(confirm text) returns jsonb
language plpgsql security invoker as $$
declare r record; n int := 0; s int; b int;
begin
  if not is_owner() then raise exception 'Only the owner can reset the data'; end if;
  if confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm'; end if;
  for r in select id from purchases order by id desc loop perform delete_purchase(r.id); n := n + 1; end loop;
  delete from stock_days where true; get diagnostics s = row_count;
  delete from bank_entries where true; get diagnostics b = row_count;
  return jsonb_build_object('purchases', n, 'stock_rows', s, 'bank_entries', b);
end $$;

revoke execute on function delete_purchase(bigint), change_purchase_dates(bigint, date, date, text), reset_test_data(text) from public, anon;
grant execute on function delete_purchase(bigint), change_purchase_dates(bigint, date, date, text), reset_test_data(text) to authenticated;
