-- 11: category changes (run after 10). Safe to run twice.
--  * Whisky becomes "IMFL Whisky", next to "OSBI Whisky" and "OS Whisky". Rum, Vodka and Gin are IMFL only.
--  * Wine gets a 750 ml size. Wine and Beer are their own categories and never carry an IML strength.
--  * IML strengths are 50 UP, 60 UP, 70 UP, 80 UP only (25 UP is no longer offered).
--  * Moving a brand to another category now also moves its excise head automatically.

-- 1. Wine 750 ml (12 to a case: change below if your wine cases differ)
insert into pack_types(grp, size_ml, bottles_per_case) values ('WINE', 750, 12) on conflict (grp, size_ml) do nothing;

-- 2. category names and order
update categories set name = 'IMFL Whisky'
 where name = 'Whisky' and not exists (select 1 from categories where name = 'IMFL Whisky');
update categories set sort_order = case name
  when 'IML' then 1 when 'IMFL Whisky' then 2 when 'OSBI Whisky' then 3 when 'OS Whisky' then 4
  when 'Rum' then 5 when 'Vodka' then 6 when 'Gin' then 7 when 'Wine' then 8 when 'Beer' then 9 else sort_order end;

-- 3. excise head by category (IML by strength)
create or replace function head_for(cat text, strength text) returns text
language sql immutable as $$
  select case
    when cat in ('IMFL Whisky', 'Whisky') then 'IF-01' when cat = 'Rum' then 'IF-02' when cat = 'Vodka' then 'IF-03'
    when cat = 'Gin' then 'IF-05' when cat = 'OSBI Whisky' then 'OI-06' when cat = 'OS Whisky' then 'OS-11'
    when cat = 'Wine' then 'SS-16' when cat = 'Beer' then 'BR-18'
    when cat = 'IML' then case strength when '50 UP' then 'IML-22' when '60 UP' then 'IML-23'
                               when '70 UP' then 'IML-24' when '80 UP' then 'IML-25' when '25 UP' then 'IML-26' end
  end
$$;

-- 4. when a brand's category or strength changes, its sizes follow
create or replace function brand_head_follow() returns trigger
language plpgsql as $$
begin
  if new.category_id is distinct from old.category_id or new.iml_strength is distinct from old.iml_strength then
    update products set excise_head = head_for((select name from categories where id = new.category_id), new.iml_strength)
     where brand_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists brands_head_follow on brands;
create trigger brands_head_follow after update on brands for each row execute function brand_head_follow();

-- 5. make sure every size has the right head now
update products p set excise_head = head_for(c.name, b.iml_strength)
  from brands b join categories c on c.id = b.category_id
 where b.id = p.brand_id and p.excise_head is distinct from head_for(c.name, b.iml_strength);
