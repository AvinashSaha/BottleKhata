-- 13: every day's opening stock must equal the previous counted closing. Safe to run twice.
-- refresh_openings(d): fixes one day (or all days when d is null). Locked days are never touched.
create or replace function refresh_openings(d date default null) returns int
language plpgsql security invoker as $$
declare n int;
begin
  update stock_days s set opening_cases = prev.cc, opening_loose = prev.cl
  from (
    select s2.business_date, s2.product_id, p.closing_cases as cc, coalesce(p.closing_loose, 0) as cl
    from stock_days s2
    join lateral (select closing_cases, closing_loose from stock_days x
                  where x.product_id = s2.product_id and x.business_date < s2.business_date and x.closing_cases is not null
                  order by x.business_date desc limit 1) p on true) prev
  where prev.business_date = s.business_date and prev.product_id = s.product_id
    and (d is null or s.business_date = d)
    and (s.opening_cases, s.opening_loose) is distinct from (prev.cc, prev.cl)
    and not exists (select 1 from day_locks l where l.business_date = s.business_date);
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function refresh_openings(date) to authenticated;
select refresh_openings(null) as openings_fixed;
