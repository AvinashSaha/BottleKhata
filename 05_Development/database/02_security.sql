-- Row level security: any signed-in staff member can read and edit; the public cannot.
-- Every edit is recorded by the audit log. Deletes are limited to the owner.

do $$
declare t text;
begin
  foreach t in array array['staff','licences','pack_types','categories','excise_heads','brands','products',
    'mrp_history','purchases','purchase_lines','stock_days','banks','bank_entries','wallet_opening','audit_log']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "signed in read" on %I for select to authenticated using (true)', t);
  end loop;

  foreach t in array array['brands','products','purchases','purchase_lines','stock_days','bank_entries','wallet_opening','banks']
  loop
    execute format('create policy "signed in insert" on %I for insert to authenticated with check (true)', t);
    execute format('create policy "signed in update" on %I for update to authenticated using (true) with check (true)', t);
  end loop;
end $$;

create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where auth_id = auth.uid() and role = 'owner' and active)
$$;

create policy "owner delete" on purchases        for delete to authenticated using (is_owner());
create policy "owner delete" on purchase_lines   for delete to authenticated using (is_owner());
create policy "owner delete" on bank_entries     for delete to authenticated using (is_owner());
create policy "owner delete" on stock_days       for delete to authenticated using (is_owner());
create policy "owner manage staff" on staff for all to authenticated using (is_owner()) with check (is_owner());
-- audit_log: read only for everyone (no insert/update/delete policies; the trigger writes as definer)
