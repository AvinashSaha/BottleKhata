-- Staff only. Run before the app goes on a public web address.
-- Until now, ANY signed-in user could read and edit. This limits everything to people who have an
-- active row in the staff table (you add staff yourself), so a stranger who signs up cannot see shop data.
-- ALSO switch off "Allow new users to sign up" in Supabase (Authentication > Sign In / Providers).

create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where auth_id = auth.uid() and active)
$$;

do $$
declare t text;
begin
  foreach t in array array['staff','licences','pack_types','categories','excise_heads','brands','products',
    'mrp_history','purchases','purchase_lines','stock_days','banks','bank_entries','wallet_opening','audit_log']
  loop
    execute format('drop policy if exists "signed in read" on %I', t);
    execute format('create policy "signed in read" on %I for select to authenticated using (is_staff())', t);
  end loop;

  foreach t in array array['brands','products','purchases','purchase_lines','stock_days','bank_entries','wallet_opening','banks']
  loop
    execute format('drop policy if exists "signed in insert" on %I', t);
    execute format('create policy "signed in insert" on %I for insert to authenticated with check (is_staff())', t);
    execute format('drop policy if exists "signed in update" on %I', t);
    execute format('create policy "signed in update" on %I for update to authenticated using (is_staff()) with check (is_staff())', t);
  end loop;
end $$;

revoke execute on function is_staff() from public, anon;
grant execute on function is_staff() to authenticated;
